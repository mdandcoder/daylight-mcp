#!/usr/bin/env node
/**
 * Daylight: how the overlay wraps the tools (visual-cursor.mjs install()), with the page code under jsdom
 * (overlay-harness.mjs). Built from the reviewers' proofs of concept:
 *  - F5: a Stop pressed while the arrow glided did not stop that click (the pill said it would).
 *  - F6: a Stop was lost when the agent changed tabs, or when the page went away after an action.
 *  - F10: safari_new_tab selected "tab N of the front window", maybe another window's or the user's.
 *  - F12: one process-wide run_script gate, which every HTTP session overwrote.
 *  - F13: a session with no tab of its own drew in the user's tab before its handler refused.
 *  - F19: run_script steps got only a Stop check; evaluate and friends had no pill line.
 *  - F6 (again): a tab the agent had left kept a Stop button nothing read, and a Stop pressed on a page
 *    that then went to another site was lost: the overlay now leaves a tab the agent moves away from, and
 *    the menu bar Stop (outside the page) holds whatever page the agent is on.
 *  - N1: a page answering in place of the overlay put {"__proto__":0} in the arrow's start point, which
 *    made every later cue a SyntaxError (no overlay, no Stop for the rest of the session), and set the wait.
 *  - Round 3: run_script's tab steps kept a Stop on the tab they left (M1); a held session with no tab could
 *    never go on, since only the page had a Resume (M2: the menu bar has one now); a call made while the
 *    Resume dialog was open used up the Resume being confirmed (L1); a page faking Resume clicks opened a
 *    dialog for every held call, and the dialog named no page (L2); a tab move that did not happen still
 *    took the overlay and its Stop off the tab the agent stayed on (L3).
 *  - Round 4: parallel calls that started together while held still used up the Resume being confirmed
 *    (L11); in HTTP mode the one menu bar item read Resume while any session was held, so a click meant to
 *    stop a running session resumed the held ones (N1); a menu bar Resume read in the same sync as a page's
 *    Stop took that Stop away (L16); a session that started after a menu bar Stop was not held (L19); an
 *    x / y click under the pill's Stop was named after the overlay, never risky, and Stop took no clicks
 *    through its glide and risky wait (L13, L17).
 *  - Then: in HTTP mode a menu bar Stop was forgotten once the held session ended, so the client's new session
 *    ran; a call that outlived its session counted that session again, and the item stopped offering Resume;
 *    and two guards had no test: a held answer that comes back after a menu bar Resume, and a proof in the
 *    answer to a cue that was not held.
 *  - And: in HTTP mode, once a session held only by its page's Stop had ended, the item still read stopped, so
 *    the client's next session ran unheld and a click meant to stop it only opened the item's menu.
 *  - Then: parallel held calls on a page that did not answer waited one page timeout each.
 *  - Last, for a Resume pressed on the page before the server had read the Stop: a parallel call acted when its
 *    answer was read before the one that carried the proof; a page that moved to another page of its site lost
 *    that Resume and the Stop with it; a menu bar Resume dropped one pressed after it, and a menu bar Stop did not
 *    drop one pressed before it, so the dialog asked right after that Stop and its Resume ran the step; a menu bar
 *    Stop read right after an action still dropped one pressed after its Resume. And a page's Stop the server had
 *    read held again after a menu bar Resume once the page had moved to another page of its site.
 *  - Then: the wait a site kept for a Resume pressed there held the agent again when the tab came back to that site,
 *    although the user had answered the dialog while the tab was on another site; a held check that left before a
 *    menu bar Resume, and reached the page after a parallel call's cue had let the page's Stop go, stopped it again.
 *
 * Run:  node --test test/overlay-driver.test.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { flat, page, rig, text, press, shadowOf, sleep, menuBar } from "./overlay-harness.mjs";

process.env.DAYLIGHT_RISK_MS = "80";
delete process.env.DAYLIGHT_TEST_RESUME;
delete process.env.DAYLIGHT_SHOW_TAB;
const { install, cueJS, STOP_MSG, mix } = await import("../visual-cursor.mjs");

const shape = (...names) => Object.fromEntries(names.map((n) => [n, { safeParse() {} }]));
const kinds = (scripts) => scripts.map((js) => (js.match(/"kind":"(\w+)"/) || [])[1]);

test("F5: a Stop pressed while the arrow glides holds that very click", async (t) => {
  const W = page(`<button id="r">Reply all</button>`, { url: "https://mail.example/" });
  t.after(() => W.close());
  const { tools, add } = rig(install, { tab: () => W });
  let ran = 0;
  add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  // the first glide crosses the page (260 ms); the user presses Stop 40 ms in
  setTimeout(() => press(W), 40);
  await assert.rejects(tools.safari_click({ selector: "#r" }), { message: STOP_MSG });
  assert.equal(ran, 0);
  assert.match(shadowOf(W).textContent, /Stopped/);
});

test("F5: a Stop pressed while the last field's arrow glides holds the form", async (t) => {
  const W = page(`<form><input id="a"><input id="b"></form>`);
  t.after(() => W.close());
  const { tools, add } = rig(install, { tab: () => W });
  let ran = 0;
  add("safari_fill_form", async () => { ran++; return text("Filled 1 field"); }, shape("fields"));
  setTimeout(() => press(W), 40);
  await assert.rejects(tools.safari_fill_form({ fields: [{ selector: "#a", value: "x" }] }), { message: STOP_MSG });
  assert.equal(ran, 0);
});

test("F6: a Stop sticks when the agent changes tabs: switch, close and wait for a new tab are held", async (t) => {
  const mk = (url) => page(`<button id="go">Send</button>`, { url });
  const tabs = { A: mk("https://a.example/"), B: mk("https://b.example/") };
  t.after(() => { tabs.A.close(); tabs.B.close(); });
  let cur = "A";
  const { tools, add } = rig(install, { tab: () => tabs[cur] });
  const ran = [];
  add("safari_click", async () => { ran.push(cur); return text("Clicked: BUTTON"); });
  add("safari_switch_tab", async (a) => { cur = a.index === 2 ? "B" : "A"; return text("ok"); }, shape("index"));
  add("safari_close_tab", async () => text("closed"), shape("receipt"));
  add("safari_wait_for_new_tab", async () => text("{}"), shape("timeout"));
  await tools.safari_click({ selector: "#go" });
  await tools.safari_switch_tab({ index: 2 });
  await tools.safari_click({ selector: "#go" });
  await tools.safari_switch_tab({ index: 1 });
  await tools.safari_click({ selector: "#go" });
  press(tabs.A);
  await assert.rejects(tools.safari_switch_tab({ index: 2 }), { message: STOP_MSG });
  await assert.rejects(tools.safari_close_tab({}), { message: STOP_MSG });
  await assert.rejects(tools.safari_wait_for_new_tab({}), { message: STOP_MSG });
  // whatever moved the tab (the user, a link), the next action is held there too
  cur = "B";
  await assert.rejects(tools.safari_click({ selector: "#go", why: "send it" }), { message: STOP_MSG });
  assert.deepEqual(ran, ["A", "B", "A"]);
  assert.match(shadowOf(tabs.B).textContent, /Stopped/);
});

test("F6 / F7: a Stop pressed while an action runs is kept, also when the page then goes to another site", async (t) => {
  const A = page(`<button id="go">Open</button>`, { url: "https://a.example/" });
  const C = page(`<button id="go">Open</button>`, { url: "https://c.example/" });
  t.after(() => { A.close(); C.close(); });
  let cur = A, ran = 0;
  const { tools, add } = rig(install, { tab: () => cur });
  // the user presses Stop while the click runs (the button takes clicks then)
  add("safari_click", async () => { ran++; if (ran === 1) press(A); return text("Clicked: A"); });
  await tools.safari_click({ selector: "#go" });
  // then the page goes to another site, whose sessionStorage knows nothing of that Stop
  cur = C;
  await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  assert.equal(ran, 1);
  assert.match(shadowOf(C).textContent, /Stopped/);
});

test("F6: the tab the agent leaves keeps no Stop that nothing reads; back there, the overlay and its Stop return", async (t) => {
  const mk = (url) => page(`<button id="go">Send</button>`, { url });
  const tabs = { A: mk("https://a.example/"), B: mk("https://b.example/"), C: mk("https://c.example/") };
  t.after(() => Object.values(tabs).forEach((w) => w.close()));
  let cur = "A";
  const { tools, add } = rig(install, { tab: () => tabs[cur] });
  const ran = [];
  add("safari_click", async () => { ran.push(cur); return text("Clicked: BUTTON"); });
  add("safari_switch_tab", async (a) => { cur = a.index === 2 ? "B" : "A"; return text("ok"); }, shape("index"));
  add("safari_new_tab", async () => { cur = "C"; return text("{}"); }, shape("url"));
  const overlay = (k) => tabs[k].document.getElementById("__agentOverlay");
  await tools.safari_click({ selector: "#go" });
  await tools.safari_switch_tab({ index: 2 });
  assert.equal(overlay("A"), null, "A kept its overlay and Stop after the agent left");
  await tools.safari_click({ selector: "#go" });
  await tools.safari_new_tab({});
  assert.equal(overlay("B"), null, "B kept its overlay after safari_new_tab");
  await tools.safari_click({ selector: "#go" });
  await tools.safari_switch_tab({ index: 1 });
  assert.equal(overlay("C"), null);
  await tools.safari_click({ selector: "#go" });
  assert.ok(overlay("A"), "the next action in A brings its overlay back");
  press(tabs.A);
  await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  // stopped: the move is held and the overlay stays, showing Stopped
  await assert.rejects(tools.safari_switch_tab({ index: 2 }), { message: STOP_MSG });
  assert.match(shadowOf(tabs.A).textContent, /Stopped/);
  assert.deepEqual(ran, ["A", "B", "C", "A"]);
});

test("F6: the menu bar Stop holds the next action on whatever page the agent is on, another site's or another tab's", async (t) => {
  const A = page(`<a id="go" href="#">Pay</a>`, { url: "https://a.example/" });
  const C = page(`<button id="x">Next</button>`, { url: "https://other.example/" });
  t.after(() => { A.close(); C.close(); });
  let cur = A, clicks = 0, shown = 0, ran = 0;
  const { tools, add } = rig(install, { tab: () => cur, safari: { menuClicks: () => ({ n: clicks, last: "stop" }), stopButton: () => { shown++; } } });
  // the user clicks the menu bar Stop while the click runs, and the click takes the tab to another site
  add("safari_click", async (a) => { ran++; if (a.selector === "#go") { clicks++; cur = C; } return text("Clicked"); });
  await tools.safari_click({ selector: "#go" });
  assert.ok(shown > 0, "the menu bar Stop is asked for once the agent acts (safari.js shows one, and again if it went away)");
  await assert.rejects(tools.safari_click({ selector: "#x" }), { message: STOP_MSG });
  assert.equal(ran, 1);
  assert.match(shadowOf(C).textContent, /Stopped/, "the page shows Stopped, with its Resume");
  // Resume on the page, confirmed in the dialog, releases it
  press(C);
  await tools.safari_click({ selector: "#x" });
  assert.equal(ran, 2);
  // a click while the agent is idle holds the next step too
  clicks++;
  await assert.rejects(tools.safari_click({ selector: "#x" }), { message: STOP_MSG });
});

test("N1: a page answering in place of the overlay cannot break the overlay of later pages or stretch the wait", async (t) => {
  // document's prototype is page-controlled: the page answers for any __dl… name, the session's included
  const hostile = `Object.setPrototypeOf(document, new Proxy(Object.getPrototypeOf(document), { get: function (t, k, r) {
    if (typeof k === "string" && k.indexOf("__dl") === 0) return function () { return '{"ok":1,"stop":0,"found":1,"x":{"__proto__":0},"y":0,"ms":5000}'; };
    return Reflect.get(t, k, r); } }));`;
  const START = page(`<p>start</p>`, { url: "https://start.example/" });
  const E = page(`<button id="a">Next</button>`, { url: "https://evil.example/", before: hostile });
  const B = page(`<button id="pay">Pay now</button>`, { url: "https://bank.example/" });
  t.after(() => { START.close(); E.close(); B.close(); });
  let cur = START;
  const { tools, scripts, add } = rig(install, { tab: () => cur });
  let ran = 0;
  add("safari_navigate", async (a) => { cur = a.url.includes("evil") ? E : B; return text(JSON.stringify({ url: a.url })); }, shape("url"));
  add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  // only navigating there is enough: the cue after safari_navigate takes the page's answer
  await tools.safari_navigate({ url: "https://evil.example/" });
  await sleep(20);
  const t0 = Date.now();
  await tools.safari_click({ selector: "#a" });
  assert.ok(Date.now() - t0 < 1500, `the page's "ms" set the wait (${Date.now() - t0} ms)`);
  await tools.safari_navigate({ url: "https://bank.example/" });
  await sleep(20);
  await tools.safari_click({ selector: "#pay" });
  assert.ok(B.document.getElementById("__agentOverlay"), "no overlay on the next page");
  for (const js of scripts) assert.doesNotThrow(() => new Function(flat(js)), js.slice(0, 120));
  assert.ok(scripts.filter((js) => js.includes('"kind":"gate"')).every((js) => !js.includes('"from"')), "a Stop check carries no start point");
  // an own "__proto__" key, as JSON.parse makes one, never reaches the page code
  assert.doesNotThrow(() => new Function(flat(cueJS({ kind: "click", selector: "#a", from: JSON.parse('{"x":{"__proto__":0},"y":0}') }))));
  press(B);
  await assert.rejects(tools.safari_click({ selector: "#pay" }), { message: STOP_MSG });
  assert.equal(ran, 2);
});

test("F10: safari_new_tab selects the session's own tab in the window it opened, through safari.showSessionTab", async (t) => {
  const W = page(``);
  t.after(() => W.close());
  const { tools, calls, add } = rig(install, { tab: () => W });
  let answer = /** @type {Record<string, unknown>} */ ({ tabIndex: 3, windowId: 42, receipt: null });
  add("safari_new_tab", async () => text(JSON.stringify(answer)), shape("url"));
  await tools.safari_new_tab({ url: "https://x.example/" });
  assert.deepEqual(calls.shown, [42]);
  answer = { tabIndex: 3 };
  await tools.safari_new_tab({});
  assert.deepEqual(calls.shown, [42], "no window id, nothing selected");
  process.env.DAYLIGHT_SHOW_TAB = "0";
  try { answer = { tabIndex: 1, windowId: 7 }; await tools.safari_new_tab({}); } finally { delete process.env.DAYLIGHT_SHOW_TAB; }
  assert.deepEqual(calls.shown, [42], "DAYLIGHT_SHOW_TAB=0");
  // no AppleScript of its own any more (it named `front window` and a bare index)
  assert.doesNotMatch(readFileSync(new URL("../visual-cursor.mjs", import.meta.url), "utf8"), /osascript|front window|child_process/);
});

test("F12: run_script's Stop check is this session's own, passed with each call", async (t) => {
  const WA = page(`<button id="go">Open</button>`), WB = page(`<button id="go">Open</button>`);
  t.after(() => { WA.close(); WB.close(); });
  const A = rig(install, { tab: () => WA }), B = rig(install, { tab: () => WB });
  const done = [];
  for (const [r, W, name] of [[A, WA, "A"], [B, WB, "B"]]) {
    r.add("safari_click", async () => text("Clicked: A"));
    r.add("safari_run_script", async (args, extra) => {
      assert.equal(typeof extra.stepGate, "function");
      if (name === "A") press(W); // session A's user presses Stop while its batch runs
      await extra.stepGate("click", { selector: "#go" });
      done.push(name);
      return text("[]");
    }, shape("steps"));
    await r.tools.safari_click({ selector: "#go" });
  }
  await assert.rejects(A.tools.safari_run_script({ steps: [] }, {}), { message: STOP_MSG });
  // B was installed after A: with one process-wide gate, A's step was checked against B's Stop
  await B.tools.safari_run_script({ steps: [] }, {});
  assert.deepEqual(done, ["B"]);
  assert.equal(A.calls.globalGate + B.calls.globalGate, 0, "no process-wide gate");
});

test("F13: a session with no tab of its own draws nothing in the user's tab: a Stop check, then the refusal", async (t) => {
  const W = page(`<button id="go">Send</button><input id="q">`);
  t.after(() => W.close());
  const state = { owned: false };
  const { tools, scripts, calls, add } = rig(install, { tab: () => W, state });
  const refuse = async () => { throw new Error("⚠️ Tab safety: refusing — this MCP session has no tab of its own"); };
  add("safari_click", refuse);
  add("safari_fill_form", refuse, shape("fields"));
  add("safari_evaluate", refuse, shape("script"));
  add("safari_navigate", refuse, shape("url"));
  add("safari_run_script", async (a, extra) => { await extra.stepGate("click", { selector: "#go" }); return refuse(); }, shape("steps"));
  for (const call of [() => tools.safari_click({ selector: "#go", why: "x" }), () => tools.safari_fill_form({ fields: [{ selector: "#q", value: "secret1" }] }),
    () => tools.safari_evaluate({ script: "1" }), () => tools.safari_navigate({ url: "https://x.example/" }), () => tools.safari_run_script({ steps: [] })]) {
    await assert.rejects(call(), /no tab of its own/);
  }
  assert.equal(calls.helpers, 0, "no helpers injected");
  assert.ok(scripts.length > 0 && scripts.every((js) => js.includes('"look":1') && kinds([js])[0] === "gate"), "only Stop checks that never draw");
  assert.equal(W.document.getElementById("__agentOverlay"), null);
  // stopped before: refused at once, nothing runs in the page
  const W2 = page(`<button id="go">Open</button>`);
  t.after(() => W2.close());
  const st2 = { owned: true }, r2 = rig(install, { tab: () => W2, state: st2 });
  r2.add("safari_click", async () => text("Clicked: A"));
  await r2.tools.safari_click({ selector: "#go" });
  press(W2);
  await assert.rejects(r2.tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  st2.owned = false;
  const sent = r2.scripts.length;
  await assert.rejects(r2.tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  assert.equal(r2.scripts.length, sent);
});

test("F19: run_script steps show their arrow as their tools do; evaluate, eval_file, paste_image and handle_dialog get a pill line", async (t) => {
  const W = page(`<button id="go">Open</button><input id="q">`);
  t.after(() => W.close());
  const { tools, scripts, add } = rig(install, { tab: () => W });
  add("safari_run_script", async (a, extra) => {
    for (const s of a.steps) await extra.stepGate(s.action, s.args || {});
    return text("[]");
  }, shape("steps"));
  await tools.safari_run_script({ steps: [{ action: "click", args: { selector: "#go" } }, { action: "evaluate", args: { script: "1" } },
    { action: "navigate", args: { url: "https://x.example/" } }, { action: "readPage" }, { action: "pressKey", args: { key: "return" } }] });
  const seen = kinds(scripts).filter((k) => k !== "gate" && k !== "sync");
  assert.deepEqual(seen, ["click", "eval", "key"]);
  assert.ok(scripts.some((js) => /"kind":"key"/.test(js) && /"show":"Enter"/.test(js)), "return is sent as Enter");
  assert.equal(kinds(scripts).at(-1), "sync", "the batch ends with ✓ / ✗");
  for (const { name, args, line } of [{ name: "safari_evaluate", args: { script: "1+1" }, line: /Run JavaScript/ },
    { name: "safari_eval_file", args: { path: "/tmp/x/report.js" }, line: /Run script file: report\.js/ },
    { name: "safari_paste_image", args: { filePath: "/tmp/x/shot.png" }, line: /Paste image: shot\.png/ },
    { name: "safari_handle_dialog", args: { action: "dismiss" }, line: /Dialog: dismiss/ }]) {
    add(name, async () => text("done"), shape(...Object.keys(args)));
    await tools[name](args);
    assert.match(shadowOf(W).textContent, line, name);
  }
  // the script itself never goes to the page
  assert.ok(!scripts.some((js) => js.includes("1+1")));
  await sleep(10);
});

test("M1: run_script's switchTab, newTab and closeTab steps take the overlay off the tab they leave, as the tab tools do", async (t) => {
  for (const step of ["switchTab", "newTab", "closeTab"]) {
    const tabs = { A: page(`<button id="go">Next</button>`, { url: "https://a.example/" }), B: page(`<button id="go">Next</button>`, { url: "https://b.example/" }) };
    t.after(() => { tabs.A.close(); tabs.B.close(); });
    let cur = "A";
    const { tools, add } = rig(install, { tab: () => tabs[cur] });
    const ran = [];
    add("safari_click", async () => { ran.push(cur); return text("Clicked: BUTTON"); });
    // what safari.runScript does: the call's own step gate, then the step
    add("safari_run_script", async (a, extra) => {
      for (const s of a.steps) {
        await extra.stepGate(s.action, s.args || {});
        if (s.action === step) cur = "B"; else ran.push(`${cur} (step)`);
      }
      return text("[]");
    }, shape("steps"));
    await tools.safari_click({ selector: "#go" });
    await tools.safari_run_script({ steps: [{ action: step, args: step === "newTab" ? { url: "https://b.example/" } : { index: 2 } }, { action: "click", args: { selector: "#go" } }] });
    assert.equal(tabs.A.document.getElementById("__agentOverlay"), null, `${step}: the tab left behind kept a Stop that nothing reads`);
    assert.ok(tabs.B.document.getElementById("__agentOverlay"), `${step}: the overlay is where the agent went`);
    press(tabs.B);
    await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
    assert.deepEqual(ran, ["A", "B (step)"]);
  }
});

test("L3: a tab move that does not happen gives the tab the agent is still on its overlay and Stop back, with no arrow", async (t) => {
  const failed = (msg) => async () => { throw new Error(msg); };
  const cases = [
    ["safari_switch_tab", { index: 9 }, async () => ({ isError: true, content: [{ type: "text", text: "Tab 9 not found" }] })],
    ["safari_switch_tab", { index: 1 }, async () => text("Switched to tab 1 (already current)")],
    ["safari_close_tab", {}, failed("Tab safety: refusing to close a tab this session cannot prove")],
    ["safari_wait_for_new_tab", { timeout: 50 }, failed("No new tab appeared within 50ms")],
    ["safari_new_tab", { url: "https://x.example/" }, failed("Tab tracking lost")],
    ["safari_run_script", { steps: [] }, async (a, extra) => { await extra.stepGate("switchTab", { index: 9 }); return text('[{"action":"switchTab","error":"no tab 9"}]'); }],
  ];
  for (const [tool, args, handler] of cases) {
    const A = page(`<button id="go">Next</button>`, { url: "https://a.example/" });
    t.after(() => A.close());
    const { tools, add } = rig(install, { tab: () => A });
    add("safari_click", async () => text("Clicked: BUTTON"));
    add(tool, handler, shape("index", "timeout", "url", "steps"));
    await tools.safari_click({ selector: "#go" });
    await tools[tool](args).catch(() => {});
    const what = `${tool} ${JSON.stringify(args)}`;
    assert.ok(A.document.getElementById("__agentOverlay"), `${what}: the agent is still on A, which lost its overlay`);
    assert.equal(shadowOf(A).querySelector("svg").parentElement.style.opacity, "0", `${what}: an arrow was drawn`);
    press(A);
    await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG }, `${what}: A's Stop holds`);
  }
});

test("M2: the menu bar's Resume lets a held session go without the dialog, also one with no tab, and takes its page's Stop along", async (t) => {
  const USER = page(`<button id="b">The user's page</button>`, { url: "https://mail.example/" });
  const AGENT = page(`<button id="go">Next</button>`, { url: "https://agent.example/" });
  t.after(() => { USER.close(); AGENT.close(); });
  const menu = { n: 0, last: "" }, heard = [];
  const click = (last) => { menu.n++; menu.last = last; };
  const state = { owned: false };
  let cur = USER;
  const { tools, calls, add } = rig(install, { tab: () => cur, state, safari: { menuClicks: () => ({ ...menu }), stopButton() {}, setHeld: (id, on) => heard.push(on) } });
  add("safari_new_tab", async () => { state.owned = true; cur = AGENT; return text(JSON.stringify({ tabIndex: 2, windowId: 7 })); }, shape("url"));
  add("safari_scroll", async () => text("Scrolled"), shape("y"));
  add("safari_click", async () => text("Clicked: BUTTON"));
  // no tab of its own yet: a menu bar Stop holds it before any script runs, and only the menu bar can let it go
  await tools.safari_scroll({ y: 1 });
  click("stop");
  await assert.rejects(tools.safari_new_tab({ url: "https://agent.example/" }), { message: STOP_MSG });
  assert.equal(state.owned, false);
  click("resume");
  await tools.safari_new_tab({ url: "https://agent.example/" });
  await tools.safari_click({ selector: "#go" });
  assert.deepEqual(heard, [false, true, false], "the menu bar item hears that the session acts, then when it is held and let go");
  // held by its page's own Stop, which the server has read: the menu bar's Resume takes that Stop away too
  press(AGENT);
  await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  assert.match(shadowOf(AGENT).textContent, /Stopped/);
  click("resume");
  await tools.safari_click({ selector: "#go" });
  assert.doesNotMatch(shadowOf(AGENT).textContent, /Stopped/);
  assert.equal(calls.confirms, 0, "no dialog: the menu bar is outside the page");
  // but not a Stop pressed on the page after it, which the server has not read yet
  click("resume");
  press(AGENT);
  await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  // HTTP mode: one menu bar item, two sessions: one click holds both, one click lets both go
  const TA = page(`<button id="go">A</button>`, { url: "https://a.example/" }), TB = page(`<button id="go">B</button>`, { url: "https://b.example/" });
  t.after(() => { TA.close(); TB.close(); });
  const shared = { menuClicks: () => ({ ...menu }), stopButton() {} };
  const sessions = [rig(install, { tab: () => TA, safari: shared }), rig(install, { tab: () => TB, safari: shared })];
  for (const s of sessions) { s.add("safari_click", async () => text("Clicked: BUTTON")); await s.tools.safari_click({ selector: "#go" }); }
  click("stop");
  for (const s of sessions) await assert.rejects(s.tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  click("resume");
  for (const s of sessions) await s.tools.safari_click({ selector: "#go" });
  // and a click on its Stop again holds both, which their pages show
  click("stop");
  for (const s of sessions) await assert.rejects(s.tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  for (const W of [TA, TB]) assert.match(shadowOf(W).textContent, /Stopped/);
});

test("L1: a call made while the Resume dialog is open waits for the user's answer instead of using up the Resume they are confirming", async (t) => {
  const A = page(`<button id="go">Next</button><button id="b2">Other</button>`, { url: "https://a.example/" });
  t.after(() => A.close());
  let confirms = 0;
  const { tools, add } = rig(install, { tab: () => A, safari: { confirmResume: async () => { confirms++; await sleep(150); return true; } } });
  const ran = [];
  add("safari_click", async (a) => { ran.push(a.selector); return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#go" });
  press(A);
  await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  press(A); // the user's real Resume
  const first = tools.safari_click({ selector: "#go" }); // the dialog opens; the user chooses Resume after 150 ms
  await sleep(30);
  const parallel = tools.safari_click({ selector: "#b2" }); // the agent's next call meanwhile
  await Promise.all([first, parallel]);
  await tools.safari_click({ selector: "#go" });
  assert.equal(confirms, 1);
  assert.deepEqual([...ran].sort(), ["#b2", "#go", "#go", "#go"]);
});

test("L2: the Resume dialog names the tab's host as Safari reports it, and a page that fakes Resume clicks gets one dialog every 5 s at most", async (t) => {
  // the page keeps the Stop button's listener (its script runs first) and fakes the Resume click before each call
  const W = page(`<button id="ok">Save</button>`, {
    url: "https://evil.example/",
    before: `window.__caught = []; var orig = EventTarget.prototype.addEventListener;
      EventTarget.prototype.addEventListener = function (type, fn, opt) { if (type === "click" && this && this.tagName === "SPAN") window.__caught.push(fn); return orig.call(this, type, fn, opt); };
      window.__resume = function () { window.__caught.forEach(function (fn) { try { fn({ isTrusted: true }); } catch (e) {} }); };`,
  });
  t.after(() => W.close());
  const hosts = [];
  const { tools, add } = rig(install, { tab: () => W, safari: { sessionTabHost: async () => "evil.example", confirmResume: async (run, host) => { hosts.push(host); return false; } } });
  let ran = 0;
  add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#ok" });
  press(W);
  await assert.rejects(tools.safari_click({ selector: "#ok" }), { message: STOP_MSG });
  for (let i = 0; i < 3; i++) {
    W.eval("window.__resume()");
    await assert.rejects(tools.safari_click({ selector: "#ok" }), { message: STOP_MSG });
  }
  assert.deepEqual(hosts, ["evil.example"], "one dialog in those 5 s, naming the host Safari reports");
  const realNow = Date.now;
  Date.now = () => realNow() + 6000;
  try {
    W.eval("window.__resume()");
    await assert.rejects(tools.safari_click({ selector: "#ok" }), { message: STOP_MSG });
  } finally { Date.now = realNow; }
  assert.equal(hosts.length, 2, "5 s later it may ask again");
  assert.equal(ran, 1);
});

test("L11: calls that start together while held (parallel tool calls of one turn) wait for the one that asks, so the Resume the user confirms is not lost", async (t) => {
  for (const gap of [0, 5]) {
    const A = page(`<button id="go">Next</button><button id="b2">Other</button>`, { url: "https://a.example/" });
    t.after(() => A.close());
    let confirms = 0;
    // a page round trip takes a moment, as an osascript one does; the user answers the dialog with Resume
    const { tools, add } = rig(install, { tab: () => A, safari: {
      runJSQuick: async (js) => { await sleep(20); return A.eval(flat(js)); },
      confirmResume: async () => { confirms++; await sleep(150); return true; } } });
    const ran = [];
    add("safari_click", async (a) => { ran.push(a.selector); return text("Clicked: BUTTON"); });
    await tools.safari_click({ selector: "#go" });
    press(A);
    await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
    press(A); // the user's real Resume
    const first = tools.safari_click({ selector: "#go" });
    await sleep(gap);
    await Promise.all([first, tools.safari_click({ selector: "#b2" })]);
    await tools.safari_click({ selector: "#go" });
    assert.equal(confirms, 1, `${gap} ms apart`);
    assert.deepEqual([...ran].sort(), ["#b2", "#go", "#go", "#go"], `${gap} ms apart`);
  }
});

test("N1 (HTTP): the one menu bar item offers Resume only while every session is held, so a click meant to stop a running session holds it and resumes no one", async (t) => {
  const m = menuBar();
  const TA = page(`<button id="del">Delete account</button>`, { url: "https://a.example/" });
  const TB = page(`<button id="pay">Pay now</button>`, { url: "https://b.example/" });
  t.after(() => { TA.close(); TB.close(); });
  let confirms = 0;
  const safari = { ...m.safari, confirmResume: async () => { confirms++; return false; } };
  const A = rig(install, { tab: () => TA, safari }), B = rig(install, { tab: () => TB, safari });
  const ran = [];
  A.add("safari_click", async () => { ran.push("A"); return text("Clicked: BUTTON"); });
  B.add("safari_click", async () => { ran.push("B"); return text("Clicked: BUTTON"); });
  await A.tools.safari_click({ selector: "#del" });
  await B.tools.safari_click({ selector: "#pay" });
  press(TA); // the user stops A on its page
  await assert.rejects(A.tools.safari_click({ selector: "#del" }), { message: STOP_MSG });
  assert.equal(m.title(), "■ Stop agent", "B still runs: its Stop stays in the menu bar");
  assert.equal(m.click(), "stop"); // the user stops B there
  await assert.rejects(B.tools.safari_click({ selector: "#pay" }), { message: STOP_MSG });
  await assert.rejects(A.tools.safari_click({ selector: "#del" }), { message: STOP_MSG });
  assert.equal(m.title(), "■ Agent stopped", "now that both are held");
  assert.match(shadowOf(TA).textContent, /Stopped/);
  // its menu's Resume lets both go, A's page Stop with it, and no dialog was shown
  assert.equal(m.choose(), "resume");
  await A.tools.safari_click({ selector: "#del" });
  await B.tools.safari_click({ selector: "#pay" });
  assert.deepEqual(ran, ["A", "B", "A", "B"]);
  assert.equal(confirms, 0);
});

test("L16: a menu bar Resume read in the same sync as a Stop the page reports never takes that Stop away", async (t) => {
  const W = page(`<button id="del">Delete account</button><button id="ok">Next</button>`, { url: "https://bank.example/" });
  t.after(() => W.close());
  const m = menuBar();
  const { tools, add } = rig(install, { tab: () => W, safari: m.safari });
  const ran = [];
  let during = null;
  add("safari_click", async (a) => { if (during) { const f = during; during = null; f(); } ran.push(a.selector); return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#ok" });
  // while the next click runs: the menu bar's Stop, its menu's Resume, then the page's Stop
  during = () => { m.click(); m.choose(); press(W); };
  await tools.safari_click({ selector: "#ok" });
  await assert.rejects(tools.safari_click({ selector: "#del" }), { message: STOP_MSG });
  assert.deepEqual(ran, ["#ok", "#ok"]);
});

test("L19: HTTP mode: a session that starts while the menu bar holds the agent starts held, also once the held session has ended (a client that reconnects), and one that ends no longer counts for the item", async (t) => {
  const m = menuBar();
  const TA = page(`<button id="go">Next</button>`, { url: "https://a.example/" });
  const USER = page(`<p>the user's page</p>`, { url: "https://mail.example/" });
  const TB = page(`<button id="pay">Pay now</button>`, { url: "https://shop.example/" });
  t.after(() => { TA.close(); USER.close(); TB.close(); });
  const A = rig(install, { tab: () => TA, safari: m.safari });
  A.add("safari_click", async () => text("Clicked: BUTTON"));
  await A.tools.safari_click({ selector: "#go" });
  assert.equal(m.click(), "stop");
  await assert.rejects(A.tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  // A's session ends while held (its client's DELETE, or the idle reaper): the item keeps reading stopped
  A.close();
  assert.equal(m.title(), "■ Agent stopped");
  // B connects now: another client, or A's own after its session was dropped (a new session)
  const st = { owned: false };
  let curB = USER, opened = 0, paid = 0;
  const B = rig(install, { tab: () => curB, state: st, safari: m.safari });
  B.add("safari_new_tab", async () => { opened++; st.owned = true; curB = TB; return text(JSON.stringify({ tabIndex: 3, windowId: 7 })); }, shape("url"));
  B.add("safari_click", async () => { paid++; return text("Clicked: BUTTON"); });
  await assert.rejects(B.tools.safari_new_tab({ url: "https://shop.example/" }), { message: STOP_MSG });
  assert.equal(opened, 0);
  // only the menu's Resume lets it go
  assert.equal(m.choose(), "resume");
  await B.tools.safari_new_tab({ url: "https://shop.example/" });
  await B.tools.safari_click({ selector: "#pay" });
  assert.deepEqual([opened, paid], [1, 1]);
  // B's page Stop: B is the only session left (A no longer counts), so the item offers Resume
  press(TB);
  await assert.rejects(B.tools.safari_click({ selector: "#pay" }), { message: STOP_MSG });
  assert.equal(m.title(), "■ Agent stopped");
  // a session that starts now is not held: only B's own page Stop holds B, not the menu bar's
  const TC = page(`<button id="go">Go</button>`, { url: "https://c.example/" });
  t.after(() => TC.close());
  const C = rig(install, { tab: () => TC, safari: m.safari });
  C.add("safari_click", async () => text("Clicked: BUTTON"));
  await C.tools.safari_click({ selector: "#go" });
  assert.equal(m.title(), "■ Stop agent", "C runs, so its Stop is in the menu bar");
});

test("L13 / L17: an x / y click at a point under the pill's Stop is named and risk-checked by the page's element there, and Stop takes clicks until the last check before it", async (t) => {
  const W = page(`<button id="del">Delete account</button><button id="ok">Save</button>`, { url: "https://bank.example/" });
  t.after(() => W.close());
  const host = () => W.document.getElementById("__agentOverlay");
  const stopBtn = () => [...shadowOf(W).querySelectorAll("span")].find((e) => /^(■ Stop|▶ Resume)$/.test(e.textContent));
  // a browser's hit test (jsdom has none): the overlay's host while its Stop button takes clicks at that point (a closed
  // shadow root answers for its host), else the page's button below it
  W.document.elementFromPoint = (x, y) => (host() && stopBtn().style.pointerEvents !== "none" && x <= 114 && y <= 54 ? host() : W.document.getElementById("del"));
  const { tools, add } = rig(install, { tab: () => W });
  const got = [];
  // what safari.js does for x / y: the element at that point, then the click on it
  add("safari_click", async (a) => { const el = a.x != null ? W.document.elementFromPoint(a.x, a.y) : W.document.querySelector(a.selector); got.push(el.id); return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#ok" });
  const seen = new Set();
  let risky = false;
  const poll = setInterval(() => { if (got.length < 2) { seen.add(stopBtn().style.pointerEvents); risky ||= /may be irreversible/.test(shadowOf(W).textContent); } }, 2);
  const t0 = Date.now();
  await tools.safari_click({ x: 60, y: 30, why: "close the banner" });
  clearInterval(poll);
  assert.deepEqual(got, ["ok", "del"], "the click reached the page's button under Stop");
  assert.ok(risky, "the pill named the overlay's host, not the Delete account button, and saw nothing risky");
  assert.ok(Date.now() - t0 >= 80, "no risky wait");
  assert.deepEqual([...seen], ["auto"], "Stop took no clicks through the glide and the risky wait");
});

test("HTTP mode: a session that ended while its Resume dialog was open no longer counts for the item, also once the user answers", async (t) => {
  const m = menuBar();
  const TA = page(`<button id="go">Next</button>`, { url: "https://a.example/" });
  const TB = page(`<button id="go">Next</button>`, { url: "https://b.example/" });
  t.after(() => { TA.close(); TB.close(); });
  let closeA = null;
  // A's client ends its session (DELETE) as the dialog comes up (sessionTabHost is asked for its text first)
  const A = rig(install, { tab: () => TA, safari: { ...m.safari, sessionTabHost: async () => { closeA?.(); return "a.example"; } } });
  const B = rig(install, { tab: () => TB, safari: m.safari });
  for (const r of [A, B]) { r.add("safari_click", async () => text("Clicked: BUTTON")); await r.tools.safari_click({ selector: "#go" }); }
  press(TA);
  await assert.rejects(A.tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  press(TA); // the user's Resume on A's page, which they then confirm in the dialog
  closeA = () => { closeA = null; A.close(); };
  await A.tools.safari_click({ selector: "#go" });
  // B, the only session left, held by its page's Stop: the item reads stopped, and its menu's Resume lets B go
  press(TB);
  await assert.rejects(B.tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  assert.equal(m.title(), "■ Agent stopped");
  assert.equal(m.choose(), "resume");
  await B.tools.safari_click({ selector: "#go" });
});

test("HTTP mode: once a session held only by its page's Stop has ended, the item reads Stop again, so a click there holds the session that comes next", async (t) => {
  const m = menuBar();
  const TA = page(`<button id="go">Next</button>`, { url: "https://shop.example/" });
  const USER = page(`<p>the user's page</p>`, { url: "https://mail.example/" });
  const TB = page(`<button id="pay">Pay now</button>`, { url: "https://shop.example/checkout" });
  t.after(() => { TA.close(); USER.close(); TB.close(); });
  const A = rig(install, { tab: () => TA, safari: m.safari });
  A.add("safari_click", async () => text("Clicked: BUTTON"));
  await A.tools.safari_click({ selector: "#go" });
  press(TA); // the user stops A on its page
  await assert.rejects(A.tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  assert.equal(m.title(), "■ Agent stopped");
  // A's session ends (its client's DELETE, or the idle reaper): its page's Stop goes with it
  A.close();
  assert.equal(m.title(), "■ Stop agent", "the next session starts unheld, so the item offers its Stop");
  // the user clicks the item to be sure, before the client's new session acts: that holds the new session
  assert.equal(m.click(), "stop");
  const st = { owned: false };
  let curB = USER, opened = 0, paid = 0;
  const B = rig(install, { tab: () => curB, state: st, safari: m.safari });
  B.add("safari_new_tab", async () => { opened++; st.owned = true; curB = TB; return text(JSON.stringify({ tabIndex: 2, windowId: 1 })); }, shape("url"));
  B.add("safari_click", async () => { paid++; return text("Clicked: BUTTON"); });
  await assert.rejects(B.tools.safari_new_tab({ url: "https://shop.example/checkout" }), { message: STOP_MSG });
  await assert.rejects(B.tools.safari_click({ selector: "#pay", why: "pay" }), { message: STOP_MSG });
  assert.deepEqual([opened, paid], [0, 0]);
  assert.equal(m.title(), "■ Agent stopped");
});

test("a held cue's answer that comes back after the user resumed in the menu bar (a parallel call read that) holds no one again", async (t) => {
  const m = menuBar();
  const W = page(`<button id="go">Next</button>`, { url: "https://a.example/" });
  t.after(() => W.close());
  let slow = 0;
  // a held cue comes back slowly (a busy page); every other script quickly
  const { tools, add } = rig(install, { tab: () => W, safari: { ...m.safari,
    runJSQuick: async (js) => { const r = W.eval(flat(js)); await sleep(slow && /"held":true/.test(js) ? slow : 5); return r; } } });
  let ran = 0;
  add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  const res = (p) => p.then(() => "ran", (e) => (e.message === STOP_MSG ? "STOPPED" : e.message));
  await tools.safari_click({ selector: "#go" });
  assert.equal(m.click(), "stop");
  slow = 100;
  const first = res(tools.safari_click({ selector: "#go" })); // its held cue is out for 100 ms
  await sleep(20);
  assert.equal(m.choose(), "resume");
  const parallel = res(tools.safari_click({ selector: "#go" })); // reads the Resume and goes on
  assert.deepEqual([await first, await parallel], ["ran", "ran"]);
  slow = 0;
  assert.equal(await res(tools.safari_click({ selector: "#go" })), "ran");
  assert.equal(m.title(), "■ Stop agent");
  assert.equal(ran, 4);
});

test("a proof counts only for the nonce of the cue it answers: one for no nonce brings no dialog, and with a Stop a parallel call read meanwhile the action is refused", async () => {
  const menu = { n: 0 };
  let parallel = null;
  const r = rig(install, { tab: () => null, safari: {
    menuClicks: () => ({ n: menu.n, last: "stop" }), stopButton() {},
    runJSQuick: async (js) => {
      if (parallel || !/"kind":"click"/.test(js)) return '{"stop":1}';
      // while the first cue (not held) is out, a parallel call reads the user's menu bar Stop
      menu.n++;
      parallel = r.tools.safari_scroll({ y: 1 }).catch((e) => e.message);
      // and the answer carries a proof for the empty nonce, not this cue's, made with the session's key (no page has it)
      const key = String.fromCharCode(...JSON.parse(js.match(/"key":(\[[\d,]*\])/)[1]));
      return JSON.stringify({ ok: 1, stop: 0, proof: mix("p::" + key) });
    } } });
  let ran = 0;
  r.add("safari_scroll", async () => text("Scrolled"), shape("y"));
  r.add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  await assert.rejects(r.tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  assert.equal(await parallel, STOP_MSG);
  assert.deepEqual([ran, r.calls.confirms], [0, 0], "no action ran, and no dialog came");
});

test("parallel held calls on a page that never answers take one timeout, not one each: once a held check went unanswered, the session's held calls are refused at once for 2 s", async () => {
  const tools = {}, sent = [];
  const server = { tool(name, ...rest) { tools[name] = rest[rest.length - 1]; } };
  // held by the menu bar's Stop from the start, on a page whose every script times out after 300 ms
  install(server, { hasOwnedTab: () => true, menuClicks: () => ({ n: 0, last: "stop", stopped: true }), stopButton() {},
    runJSQuick: async (js) => { sent.push(js); await sleep(300); throw new Error("Timed out: the page ran the script too late"); } });
  let ran = 0;
  server.tool("safari_click", "c", shape("selector"), async () => { ran++; return text("Clicked: A"); });
  const t0 = Date.now();
  const res = await Promise.all([1, 2, 3].map(() => tools.safari_click({ selector: "#a" }).then(() => "ran", (e) => e.message)));
  const ms = Date.now() - t0;
  assert.deepEqual(res, [STOP_MSG, STOP_MSG, STOP_MSG]);
  assert.deepEqual([ran, sent.length], [0, 1], "nothing ran, and the page was asked once");
  assert.ok(ms < 600, `${ms} ms: about one timeout (300 ms), not three`);
});

test("a Resume pressed on the page and then the menu bar's Resume: the agent goes on at once, with no dialog", async (t) => {
  const m = menuBar();
  const W = page(`<button id="go">Next</button>`, { url: "https://a.example/" });
  t.after(() => W.close());
  const { tools, calls, add } = rig(install, { tab: () => W, safari: m.safari });
  let ran = 0;
  add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#go" });
  press(W);
  await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  press(W); // the user's Resume on the page
  assert.match(shadowOf(W).textContent, /Resumed · a macOS dialog will ask you to confirm/);
  assert.equal(m.choose(), "resume");
  await tools.safari_click({ selector: "#go" });
  assert.deepEqual([ran, calls.confirms], [2, 0]);
});

test("a call made while the dialog for a Resume of a Stop the server had not read is open waits for the user's answer, as for one it had read", async (t) => {
  const A = page(`<button id="go">Next</button><button id="b2">Other</button>`, { url: "https://a.example/" });
  t.after(() => A.close());
  let confirms = 0;
  const { tools, add } = rig(install, { tab: () => A, safari: { confirmResume: async () => { confirms++; await sleep(150); return true; } } });
  const ran = [];
  add("safari_click", async (a) => { ran.push(a.selector); return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#go" });
  press(A); press(A); // Stop, then Resume, before the server reads the Stop
  const first = tools.safari_click({ selector: "#go" }); // the dialog opens; the user chooses Resume after 150 ms
  await sleep(30);
  await Promise.all([first, tools.safari_click({ selector: "#b2" })]);
  assert.equal(confirms, 1);
  assert.deepEqual([...ran].sort(), ["#b2", "#go", "#go"]);
});

test("a Resume proof that comes back while another call's held check is out brings no dialog: that check takes the page's Resume away, so the call is refused as that one is", async () => {
  const menu = { n: 0 };
  let parallel = null, confirms = 0, proof = "", sent = "";
  const r = rig(install, { tab: () => null, safari: {
    menuClicks: () => ({ n: menu.n, last: "stop" }), stopButton() {}, confirmResume: async () => { confirms++; return true; },
    runJSQuick: async (js) => {
      sent = js;
      if (/"held":true/.test(js)) { await sleep(50); return '{"stop":1}'; }
      if (!/"kind":"click"/.test(js)) return '{"stop":0}';
      // while this cue (not held) is out, a parallel call reads the menu bar Stop and sends a held check, slow to answer
      menu.n++;
      parallel = r.tools.safari_scroll({ y: 1 }).catch((e) => e.message);
      // this cue's answer: a valid proof for its own nonce (the user's Resume press on the page)
      const codes = (name) => String.fromCharCode(...JSON.parse(js.match(new RegExp(`"${name}":(\\[[\\d,]*\\])`))[1]));
      proof = mix("p:" + codes("nonce") + ":" + codes("key"));
      return JSON.stringify({ stop: 0, proof });
    } } });
  let ran = 0;
  r.add("safari_scroll", async () => text("Scrolled"), shape("y"));
  r.add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  await assert.rejects(r.tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  assert.equal(await parallel, STOP_MSG);
  assert.deepEqual([ran, confirms], [0, 0]);
  // that Resume is used up: the session's next cue ends the wait for it, also on a page of a site the tab left meanwhile
  await assert.rejects(r.tools.safari_scroll({ y: 1 }), { message: STOP_MSG });
  assert.ok(sent.includes(`"done":["${proof}"]`));
});

// the tab's sessionStorage goes along when its page moves to another page of the same site
const carry = (from, to) => { for (let i = 0; i < from.sessionStorage.length; i++) to.sessionStorage.setItem(from.sessionStorage.key(i), from.sessionStorage.getItem(from.sessionStorage.key(i))); };

test("a Resume pressed on the page before the server read the Stop holds the agent's parallel calls until the user answers, whatever order their answers are read in, also when the page moves to another page of its site meanwhile", async (t) => {
  for (const [late, move, answer] of [[false, false, false], [true, false, false], [true, true, false], [true, true, true]]) {
    const A = page(`<button id="a">Archive</button><input id="b">`, { url: "https://mail.example/inbox" });
    const A2 = page(`<button id="a">Archive</button><input id="b">`, { url: "https://mail.example/next" });
    t.after(() => { A.close(); A2.close(); });
    let cur = A, confirms = 0, scroll = null;
    const { tools, add } = rig(install, { tab: () => cur, safari: {
      confirmResume: async () => { confirms++; await sleep(20); return answer; },
      // The page runs the first call's cue first, and its answer carries the proof. late: that answer is read 30 ms after
      // the second call's (a script over 50,000 characters runs in an osascript process of its own); move: right after
      // that cue the page moves to another page of the site, and a third call, of a tool that only checks Stop, starts
      // there first.
      runJSQuick: async (js) => {
        const r = cur.eval(flat(js));
        if (/"proof"/.test(String(r))) {
          if (move) { carry(A, A2); cur = A2; scroll = tools.safari_scroll({ y: 1 }).then(() => "ran", (e) => e.message); }
          if (late) await sleep(30);
        }
        return r;
      } } });
    const ran = [];
    add("safari_click", async (a) => { ran.push("click " + a.selector); return text("Clicked: BUTTON"); });
    add("safari_fill", async (a) => { ran.push("fill " + a.selector); return text("Filled"); }, shape("selector", "value"));
    add("safari_scroll", async () => { ran.push("scroll"); return text("Scrolled"); }, shape("y"));
    await tools.safari_click({ selector: "#a" });
    press(A); press(A); // ■ Stop, then a second click to be sure: ▶ Resume
    const res = await Promise.all([tools.safari_click({ selector: "#a" }), tools.safari_fill({ selector: "#b", value: "hello" })].map((p) => p.then(() => "ran", (e) => e.message)));
    const what = JSON.stringify({ late, move, answer });
    if (move) assert.equal(await scroll, STOP_MSG, what);
    // the dialog decides the call that asked it; the parallel one is refused
    assert.deepEqual(res, [answer ? "ran" : STOP_MSG, STOP_MSG], what);
    assert.deepEqual([ran, confirms], [answer ? ["click #a", "click #a"] : ["click #a"], 1], what);
    if (answer) { await tools.safari_fill({ selector: "#b", value: "hello" }); assert.equal(ran.length, 3, `${what}: confirmed, the agent goes on`); }
    else { assert.match(shadowOf(cur).textContent, /Stopped/, what); await assert.rejects(tools.safari_fill({ selector: "#b", value: "x" }), { message: STOP_MSG }); }
  }
});

test("a Stop and a Resume pressed on the page before the server read the Stop are not lost when the page then moves to another page of its site: that page shows Stopped, and a Resume there brings the dialog", async (t) => {
  const A = page(`<button id="go">Next</button>`, { url: "https://shop.example/cart" });
  const B = page(`<button id="go">Pay now</button>`, { url: "https://shop.example/pay" });
  const C = page(`<button id="go">Done</button>`, { url: "https://shop.example/thanks" });
  t.after(() => { A.close(); B.close(); C.close(); });
  let cur = A;
  const { tools, calls, add } = rig(install, { tab: () => cur });
  const ran = [];
  add("safari_click", async () => { ran.push(cur === A ? "A" : cur === B ? "B" : "C"); return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#go" });
  press(A); press(A); // ■ Stop, then a second click to be sure: ▶ Resume
  carry(A, B); // a form post that answers late, a redirect: before the agent's next step
  cur = B;
  await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  assert.match(shadowOf(B).textContent, /Stopped/);
  assert.deepEqual([ran, calls.confirms], [["A"], 0]);
  press(B); // ▶ Resume there, confirmed in the dialog
  await tools.safari_click({ selector: "#go" });
  assert.deepEqual([ran, calls.confirms], [["A", "B"], 1]);
  // confirmed, it is over: the next page of the site keeps nothing of it
  carry(B, C);
  cur = C;
  await tools.safari_click({ selector: "#go" });
  assert.deepEqual([ran, calls.confirms], [["A", "B", "C"], 1]);
});

test("a Resume pressed on the page whose dialog asks while the tab moves on to another site: once the user has answered, the wait the first site keeps lets the agent go when the tab comes back", async (t) => {
  for (const answer of [true, false]) {
    const m = menuBar();
    const shop = page(`<button id="go">Pay</button>`, { url: "https://shop.example/cart" });
    const pay = page(`<button id="go">Confirm</button>`, { url: "https://pay.example/checkout" });
    const back = page(`<button id="go">Done</button>`, { url: "https://shop.example/thanks" });
    t.after(() => { shop.close(); pay.close(); back.close(); });
    let cur = shop;
    // the tab moves on to the payment site while the dialog asks (a slow form post, a redirect)
    const { tools, calls, add } = rig(install, { tab: () => cur, safari: { ...m.safari, confirmResume: async () => { calls.confirms++; cur = pay; return answer; } } });
    const ran = [];
    add("safari_click", async () => { ran.push(cur === shop ? "shop" : cur === pay ? "pay" : "back"); return text("Clicked: BUTTON"); });
    await tools.safari_click({ selector: "#go" });
    press(shop); press(shop); // ■ Stop, then ▶ Resume, before the server read the Stop
    // "Resume" runs that step there; after "Keep stopped" the user chooses the menu bar's Resume there
    if (answer) await tools.safari_click({ selector: "#go" });
    else { await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG }); m.choose(); }
    await tools.safari_click({ selector: "#go" });
    assert.match(shop.sessionStorage.getItem("__agentStop"), /^p\d+$/, "the shop keeps the wait while the tab is away");
    carry(shop, back); // the payment site sends the tab back to the shop
    cur = back;
    await tools.safari_click({ selector: "#go" });
    assert.deepEqual([ran, calls.confirms, m.title()], [answer ? ["shop", "pay", "pay", "back"] : ["shop", "pay", "back"], 1, "■ Stop agent"], `answer ${answer}`);
  }
});

test("a held check that left before the user chose the menu bar's Resume, and reaches the page after a parallel call's cue let the page's Stop go, holds no one again", async (t) => {
  const m = menuBar();
  const W = page(`<button id="go">Next</button>`, { url: "https://a.example/" });
  t.after(() => W.close());
  // The order is forced (scripts run out of order: one over 50,000 characters goes through an osascript process of its
  // own). Y's held check reaches the page only after X's cue, which carries the menu bar's Resume, has run there; X's
  // answer comes back only after Y's next cue has run there too.
  let mode = 0, x = null, xRan = false, released = 0, stale = "";
  const { tools, calls, add } = rig(install, { tab: () => W, safari: { ...m.safari,
    runJSQuick: async (js) => {
      if (mode === 1 && /"held":true/.test(js)) {
        mode = 2;
        assert.equal(m.choose(), "resume"); // ▶ Resume agent, which X reads
        x = tools.safari_click({ selector: "#go" });
        for (let i = 0; i < 100 && !xRan; i++) await sleep(5);
        return (stale = W.eval(flat(js)));
      }
      const r = W.eval(flat(js));
      if (mode === 2 && /"release":\d/.test(js) && ++released === 1) { xRan = true; for (let i = 0; i < 100 && released < 2; i++) await sleep(5); await sleep(20); }
      return r;
    } } });
  let ran = 0;
  add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#go" });
  press(W); // ■ Stop
  await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG }); // the server reads it
  mode = 1;
  await tools.safari_click({ selector: "#go" }); // Y
  await x;
  mode = 0;
  await tools.safari_click({ selector: "#go" });
  assert.deepEqual([ran, calls.confirms, m.title()], [4, 0, "■ Stop agent"]);
  assert.equal(stale, '{"stop":0}', "Y's stale check drew nothing (Y's next cue does)");
});

test("after a server restart, a page that still keeps the old server's reported Stop shows Stopped again on Keep stopped and on a menu bar Stop: the old item's count makes no held check stale", async (t) => {
  for (const answer of [false, true]) {
    const m = menuBar(); // the new server's item, which counts from 0
    const W = page(`<button id="go">Next</button>`, { url: "https://shop.example/cart" });
    t.after(() => W.close());
    W.sessionStorage.setItem("__agentStop", "25"); // a reported Stop, and the old item's 5th Resume this site let go
    const { tools, calls, add } = rig(install, { tab: () => W, safari: { ...m.safari, confirmResume: async () => { calls.confirms++; return answer; } } });
    let ran = 0;
    add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
    await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
    press(W); // ▶ Resume on the page
    if (answer) {
      await tools.safari_click({ selector: "#go" }); // the dialog: Resume
      assert.equal(m.click(), "stop"); // ■ Stop agent in the menu bar
    }
    await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG }); // Keep stopped, or the menu bar Stop
    assert.match(shadowOf(W).textContent, /Stopped/, `dialog answer: ${answer ? "Resume" : "Keep stopped"}`);
    assert.deepEqual([ran, calls.confirms], [answer ? 1 : 0, 1]);
  }
});

test("the menu bar and a Resume pressed on the page before the server read the Stop: the item's Resume leaves one pressed after it to the dialog, and the item's Stop drops one pressed before it, also while that dialog is open", async (t) => {
  // during: what the user does while the first click runs
  const run1 = async (steps, answer, during) => {
    const m = menuBar();
    const W = page(`<button id="go">Next</button>`, { url: "https://a.example/" });
    t.after(() => W.close());
    const { tools, calls, add } = rig(install, { tab: () => W, safari: { ...m.safari, confirmResume: async () => { calls.confirms++; return answer; } } });
    let ran = 0;
    add("safari_click", async () => { if (++ran === 1) during?.(m); return text("Clicked: BUTTON"); });
    await tools.safari_click({ selector: "#go" });
    steps(m, W);
    await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
    return { ran, confirms: calls.confirms, pill: shadowOf(W).textContent, item: m.title() };
  };
  // the item's Stop and at once its menu's Resume, then the page's Stop and a second click: the dialog asks ("Keep stopped"),
  // and the page shows Stopped again
  let r = await run1((m, W) => { m.click(); m.choose(); press(W); press(W); }, false);
  assert.deepEqual([r.ran, r.confirms], [1, 1]);
  assert.match(r.pill, /Stopped/);
  // the same when the item's Stop is clicked while the first click runs, so the server reads it right after that click,
  // before its Resume: that Resume ends what the Stop would drop, and the dialog still asks
  r = await run1((m, W) => { m.choose(); press(W); press(W); }, false, (m) => m.click());
  assert.deepEqual([r.ran, r.confirms], [1, 1]);
  // the page's Stop and a second click, then the item's Stop: held with no dialog, which would have said Resume here
  r = await run1((m, W) => { press(W); press(W); assert.equal(m.click(), "stop"); }, true);
  assert.deepEqual([r.ran, r.confirms, r.item], [1, 0, "■ Agent stopped"]);
  assert.match(r.pill, /Stopped/);
  // HTTP mode: A's dialog for such a Resume is open when the user clicks the item, which reads Stop while B runs: that Stop
  // holds A too, although the dialog then says Resume
  const m = menuBar();
  const TA = page(`<button id="go">Next</button>`, { url: "https://a.example/" }), TB = page(`<button id="go">Next</button>`, { url: "https://b.example/" });
  t.after(() => { TA.close(); TB.close(); });
  let confirms = 0;
  const A = rig(install, { tab: () => TA, safari: { ...m.safari, confirmResume: async () => { confirms++; assert.equal(m.click(), "stop"); return true; } } });
  const B = rig(install, { tab: () => TB, safari: m.safari });
  const ran = [];
  A.add("safari_click", async () => { ran.push("A"); return text("Clicked: BUTTON"); });
  B.add("safari_click", async () => { ran.push("B"); return text("Clicked: BUTTON"); });
  await A.tools.safari_click({ selector: "#go" });
  await B.tools.safari_click({ selector: "#go" });
  press(TA); press(TA);
  await assert.rejects(A.tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  await assert.rejects(B.tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  assert.deepEqual([ran, confirms], [["A", "B"], 1]);
  assert.match(shadowOf(TA).textContent, /Stopped/);
});

test("a page's Stop the server has read goes with the menu bar's Resume also after the page moved to another page of its site", async (t) => {
  const m = menuBar();
  const A = page(`<button id="go">Next</button>`, { url: "https://shop.example/cart" });
  const B = page(`<button id="go">Pay now</button>`, { url: "https://shop.example/pay" });
  t.after(() => { A.close(); B.close(); });
  let cur = A;
  const { tools, calls, add } = rig(install, { tab: () => cur, safari: m.safari });
  const ran = [];
  add("safari_click", async () => { ran.push(cur === A ? "A" : "B"); return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#go" });
  press(A); // ■ Stop
  await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG }); // the server reads it
  carry(A, B); // the user follows a link of the site, or the page moves on its own
  cur = B;
  assert.equal(m.title(), "■ Agent stopped");
  m.choose(); // ▶ Resume agent
  await tools.safari_click({ selector: "#go" });
  assert.deepEqual([ran, calls.confirms, m.title()], [["A", "B"], 0, "■ Stop agent"]);
});
