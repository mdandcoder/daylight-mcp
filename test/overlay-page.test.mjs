#!/usr/bin/env node
/**
 * Daylight: what a page can reach of the overlay, and what the overlay tells the page. The page code runs
 * under jsdom (overlay-harness.mjs). Built from the reviewers' proofs of concept:
 *  - F3: a tool argument with U+2028 + "//" broke the cue script after runJS's comment stripper, and the
 *    action then ran without reading the user's Stop.
 *  - F4: window.__agentUI let page code undo a Stop, and a getter on Object.prototype read the driver's key
 *    from the spec, so page code could forge the Resume proof. And since a page's scripts run first, it can
 *    still fake the Resume click (with the Stop button's listener) or answer in place of the overlay, so a
 *    Resume is now confirmed outside the page, in a macOS dialog.
 *  - F8: typed text (a card number typed into another site's frame) went into the top page's JS world.
 *  - F15, F19, F7: secret-field words, keys that send, the Stop button while an action runs.
 *  - Round 3: a Stop the overlay held was lost when the page made raise() throw (L5); the Stop button took the
 *    agent's own synthetic x / y actions (L6); a page that could not answer cost two timeouts (L7); after a
 *    Resume press the page did not say a dialog would follow, or that the menu bar resumes at once (U1).
 *  - Round 4: a cue the page could not run skipped the bare Stop check (L10); after a Resume press the page
 *    promised a dialog that never came when the server had not read the Stop, and named a menu bar item that
 *    DAYLIGHT_NO_HELPER leaves out (L12, L23); a synthetic x / y action under the Stop button made it take no
 *    clicks through the glide and the risky wait (L17); the e2e checks' handle came only with lax Resume (L15).
 *  - Then: a label change moved the Stop button (the pill was centred, so its width moved its last child), and
 *    a click aimed at Stop could land on the page below its old place; a risky wait of 0 on the page had no
 *    test; in HTTP mode the agent was told to use a menu bar Resume the item did not offer while another
 *    session ran.
 *  - And: the second click of a double click on Stop landed on ▶ Resume and cancelled a Stop the server had not
 *    read, so the action ran; a long agent name moved Stop on a narrow page; in HTTP mode the agent did not say
 *    that the menu bar's Resume lets every session go on.
 *  - Then: a second click of its own on the pill's button (or Esc, then a click), or a page faking that click,
 *    still cancelled a Stop the server had not read, with no dialog; with Safari's minimum font size Stop still
 *    moved on a narrow page; an x / y action aimed where Stop rests did not go through it while the pill slid in,
 *    or stayed at the start of its slide in a background tab, where WebKit does not run it.
 *  - Last: once a Resume pressed on the page has left its proof, the page answers every cue as stopped until the
 *    user answers the dialog; only that proof in the driver's done, a menu bar Resume the page has not let go yet, or
 *    a Stop ends that. And the harness let a Resume pressed for one rig answer a later rig's dialog. A Stop the page has
 *    reported stays reported on the next page of its site, where a menu bar Resume the last page let go already
 *    must not let it go again.
 *
 * Run:  node --test test/overlay-page.test.mjs
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { flat, flatOld, page, rig, text, press, pressEsc, shadowOf, sleep } from "./overlay-harness.mjs";

process.env.DAYLIGHT_RISK_MS = "80";
process.env.DAYLIGHT_SECRET_WORDS = " Ausweis | personnummer ";
delete process.env.DAYLIGHT_TEST_RESUME;
const { install, cueJS, syncJS, specFor, STOP_MSG, SECRET_WORDS } = await import("../visual-cursor.mjs");

const shape = (...names) => Object.fromEntries(names.map((n) => [n, { safeParse() {} }]));

test("F3: an argument with U+2028 and // cannot break the cue, so a Stop still holds the click", async (t) => {
  const W = page(`<button id="del">Delete account</button>`);
  t.after(() => W.close());
  const { tools, add } = rig(install, { tab: () => W });
  let ran = 0;
  add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#del" });
  press(W);
  await assert.rejects(tools.safari_click({ selector: "#del", why: "to tidy up  //" }), { message: STOP_MSG });
  await assert.rejects(tools.safari_click({ text: "x //", why: " // y" }), { message: STOP_MSG });
  assert.equal(ran, 1);
  // one script after runJS's stripper, and after the one it had before
  for (const f of [flat, flatOld]) assert.doesNotThrow(() => new Function(f(cueJS({ kind: "click", why: "x  // y", selector: "a //b" }))));
});

test("F3: a cue the page cannot answer is followed by a bare Stop check before the action", async () => {
  for (const [gateAnswer, runs] of [['{"stop":1}', 0], ['{"stop":0}', 1]]) {
    const tools = {}, sent = [];
    const server = { tool(name, ...rest) { tools[name] = rest[rest.length - 1]; } };
    install(server, { runJSQuick: async (js) => { sent.push(js); return js.includes('"kind":"gate"') ? gateAnswer : "err"; }, hasOwnedTab: () => true });
    let ran = 0;
    server.tool("safari_click", "c", shape("selector"), async () => { ran++; return text("Clicked: A"); });
    const call = tools.safari_click({ selector: "#a", why: "a reason" });
    if (runs) await call; else await assert.rejects(call, { message: STOP_MSG });
    assert.equal(ran, runs);
    const gates = sent.filter((js) => js.includes('"kind":"gate"'));
    assert.equal(gates.length, 1);
    assert.ok(!gates[0].includes("a reason") && !gates[0].includes("#a"), "the Stop check carries no agent text");
  }
});

test("L10: a cue the page cannot run (in Safari a script that throws, or does not parse, makes runJS fail) is followed by the bare Stop check too", async () => {
  for (const [gateAnswer, runs] of [['{"stop":1}', 0], ['{"stop":0}', 1]]) {
    const tools = {}, sent = [];
    const server = { tool(name, ...rest) { tools[name] = rest[rest.length - 1]; } };
    install(server, { runJSQuick: async (js) => {
      sent.push(js);
      if (js.includes('"kind":"gate"')) return gateAnswer;
      throw new Error("AppleScript error: execution error: Safari got an error: SyntaxError: Unexpected string (-2700)");
    }, hasOwnedTab: () => true });
    let ran = 0;
    server.tool("safari_click", "c", shape("selector"), async () => { ran++; return text("Clicked: A"); });
    const call = tools.safari_click({ selector: "#a", why: "a reason" });
    if (runs) await call; else await assert.rejects(call, { message: STOP_MSG });
    assert.equal(ran, runs, `the user's Stop on the page (${gateAnswer}) was not read before the click`);
    const gates = sent.filter((js) => js.includes('"kind":"gate"'));
    assert.equal(gates.length, 1);
    assert.ok(!gates[0].includes("a reason") && !gates[0].includes("#a"), "the Stop check carries no agent text");
  }
});

test("F4: window.__agentUI is gone outside test mode, so page code that undid the Stop through it finds nothing", async (t) => {
  const W = page(`<button id="del">Delete account</button><button id="ok">Save</button>`,
    { before: "setInterval(function () { try { if (window.__agentUI) { window.__agentUI.stop = 0; window.__agentUI.setStop(0); } } catch (e) {} }, 5);" });
  t.after(() => W.close());
  const { tools, add } = rig(install, { tab: () => W });
  let ran = 0;
  add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#ok" });
  assert.equal(W.__agentUI, undefined);
  for (const n of Object.getOwnPropertyNames(W)) {
    let v;
    try { v = W[n]; } catch { continue; }
    assert.ok(!(v && typeof v === "object" && "setStop" in v), `window.${n} leads to the overlay`);
  }
  assert.equal(W.document.getElementById("__agentOverlay").shadowRoot, null, "closed shadow root");
  press(W);
  await sleep(30);
  await assert.rejects(tools.safari_click({ selector: "#del" }), { message: STOP_MSG });
  assert.equal(ran, 1);
});

test("F4: getters on Object.prototype never see a spec or the overlay's state, and page code cannot forge a Resume", async (t) => {
  // the getters only note objects that look like a spec or the overlay's state
  const names = ["__el", "key", "nonce", "secret", "lax", "test", "look", "held", "show", "len", "masked", "opt", "ask", "proof", "lockEl",
    "relocate", "ticking", "lostAt", "idleTimer", "calmTimer", "smallTimer", "lastRaise", "lastRelocate", "riskMs", "center", "submitOf", "why", "from"];
  const before = "window.__seen = [];" + names.map((n) => `Object.defineProperty(Object.prototype, ${JSON.stringify(n)}, { configurable: true, get: function () {` +
    ` if (this && (Object.prototype.hasOwnProperty.call(this, "kind") || Object.prototype.hasOwnProperty.call(this, "stopBtn"))) window.__seen.push(${JSON.stringify(n)}); return undefined; } });`).join("");
  const W = page(`<button id="del">Delete account</button><button id="ok">Save</button><input id="city">`, { before });
  t.after(() => W.close());
  const { tools, add } = rig(install, { tab: () => W });
  let ran = 0;
  add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  add("safari_fill", async () => { ran++; return text("Filled"); }, shape("selector", "value"));
  await tools.safari_click({ selector: "#ok", why: "to save" });
  await tools.safari_fill({ selector: "#city", value: "Berlin" });
  press(W);
  await assert.rejects(tools.safari_click({ selector: "#del" }), { message: STOP_MSG });
  assert.deepEqual([...W.__seen], [], "a getter saw a spec or the overlay's state");
  // The page finds the controller and tries to talk it into a Resume, or to replace it.
  const tried = JSON.parse(W.eval(`(function () {
    var out = [], names = Object.getOwnPropertyNames(document).filter(function (n) { return n.indexOf("__dl") === 0; });
    names.forEach(function (n) {
      var c = document[n];
      [{ kind: "gate", held: true, nonce: [1, 2, 3] }, { kind: "gate", held: true, lax: true, nonce: [4] }, { kind: "click", selector: "#del" }, { kind: "sync", ok: true }]
        .forEach(function (q) { out.push(c(q)); });
      try { document[n] = function () { return '{"stop":0}'; }; } catch (e) {}
      try { delete document[n]; } catch (e) {}
      try { Object.defineProperty(document, n, { value: function () { return '{"stop":0}'; } }); } catch (e) {}
      out.push(document[n] === c ? "same" : "replaced");
    });
    return JSON.stringify({ n: names.length, out: out });
  })()`));
  assert.equal(tried.n, 1, "one controller, on document");
  assert.equal(tried.out.at(-1), "same", "the controller cannot be replaced");
  assert.ok(tried.out.slice(0, -1).every((o) => o === '{"stop":1}'), JSON.stringify(tried.out));
  await assert.rejects(tools.safari_click({ selector: "#del" }), { message: STOP_MSG });
  assert.equal(ran, 2);
  // only the user's real Resume releases it
  press(W);
  await tools.safari_click({ selector: "#ok" });
  assert.equal(ran, 3);
});

test("F4: built-ins a page patched, even before the first cue, never see the driver's key", async (t) => {
  const spy = `window.__heard = [];
    var busy = false, S = String;
    var rec = function (v) { if (busy) return; busy = true; try { if (typeof v === "string") window.__heard.push(v.slice(0, 2000)); else if (v && typeof v === "object" && typeof v.length === "number") window.__heard.push(Array.prototype.slice.call(v, 0, 64).join(",")); } catch (e) {} busy = false; };
    var spyOn = function (o, n) { var f = o[n]; o[n] = function () { rec(typeof this === "object" && this instanceof S ? S(this) : this); for (var i = 0; i < arguments.length; i++) rec(arguments[i]); return f.apply(this, arguments); }; };
    [[String.prototype, ["charCodeAt", "codePointAt", "concat", "replace", "slice", "split", "indexOf", "toLowerCase", "normalize", "trim"]], [Array.prototype, ["join", "forEach", "push", "map", "concat", "slice", "unshift"]],
     [JSON, ["stringify", "parse"]], [Math, ["imul", "round"]], [RegExp.prototype, ["test", "exec"]], [Number.prototype, ["toString"]], [Object, ["defineProperty", "keys", "assign"]], [Reflect, ["apply"]]]
      .forEach(function (p) { p[1].forEach(function (n) { spyOn(p[0], n); }); });
    window.String = function (v) { rec(v); return S(v); };`;
  const W = page(`<button id="ok">Save</button><input id="city">`, { before: spy });
  t.after(() => W.close());
  const { tools, scripts, add } = rig(install, { tab: () => W });
  let ran = 0;
  add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#ok" });
  press(W);
  await assert.rejects(tools.safari_click({ selector: "#ok" }), { message: STOP_MSG });
  press(W);
  // the Resume proof is made and checked here
  await tools.safari_click({ selector: "#ok" });
  assert.equal(ran, 2);
  const codes = JSON.parse(scripts.find((js) => /"key":\[[\d,]+\]/.test(js)).match(/"key":(\[[\d,]+\])/)[1]);
  const KEY = String.fromCharCode(...codes);
  assert.match(KEY, /^[0-9a-f]{16}$/);
  assert.ok(W.__heard.length > 100, "the spies heard the overlay at work");
  assert.ok(!W.__heard.some((v) => v.includes(KEY) || v.includes(codes.join(","))), "a patched built-in saw the key");
});

test("F4: DOM methods a page patches after install never see the overlay's own nodes or its closed shadow root", async (t) => {
  const W = page(`<input id="city"><button id="ok">Save</button><button id="del">Delete</button>`);
  t.after(() => W.close());
  const { tools, add } = rig(install, { tab: () => W });
  add("safari_click", async () => text("Clicked: BUTTON"));
  add("safari_fill", async () => text("Filled"), shape("selector", "value"));
  add("safari_press_key", async () => text("Pressed"), shape("key"));
  await tools.safari_click({ selector: "#ok" });
  W.eval(`window.__nodes = [];
    var note = function (v) { if (v && typeof v === "object" && typeof v.nodeType === "number") window.__nodes.push(v); };
    var spyOn = function (o, n) { var f = o[n]; o[n] = function () { note(this); for (var i = 0; i < arguments.length; i++) note(arguments[i]); var r = f.apply(this, arguments); note(r); return r; }; };
    var spyProp = function (o, n) { var dsc = Object.getOwnPropertyDescriptor(o, n); Object.defineProperty(o, n, { configurable: true,
      get: dsc.get && function () { note(this); return dsc.get.call(this); }, set: dsc.set && function (v) { note(this); return dsc.set.call(this, v); } }); };
    ["appendChild", "insertBefore", "removeChild", "replaceChild", "contains", "getRootNode"].forEach(function (n) { spyOn(Node.prototype, n); });
    ["remove", "setAttribute", "getAttribute", "getBoundingClientRect", "getClientRects", "querySelector", "querySelectorAll", "matches", "closest", "attachShadow"].forEach(function (n) { spyOn(Element.prototype, n); });
    ["addEventListener", "removeEventListener", "dispatchEvent"].forEach(function (n) { spyOn(EventTarget.prototype, n); });
    ["createElement", "createElementNS", "createTextNode"].forEach(function (n) { spyOn(Document.prototype, n); });
    ["preventDefault", "stopPropagation", "composedPath"].forEach(function (n) { spyOn(Event.prototype, n); });
    spyProp(Node.prototype, "textContent"); spyProp(Node.prototype, "parentNode"); spyProp(Node.prototype, "isConnected");
    spyProp(HTMLElement.prototype, "style"); spyProp(HTMLElement.prototype, "offsetWidth"); spyProp(Element.prototype, "className");`);
  await tools.safari_click({ selector: "#del" });
  await tools.safari_fill({ selector: "#city", value: "Berlin" });
  await tools.safari_press_key({ key: "Enter" });
  press(W);
  await assert.rejects(tools.safari_click({ selector: "#ok" }), { message: STOP_MSG });
  press(W);
  await tools.safari_click({ selector: "#ok" });
  const root = shadowOf(W), rootOf = W.Node.prototype.getRootNode;
  assert.ok(W.__nodes.length > 0, "the spies heard the page");
  const inside = [...W.__nodes].filter((n) => n === root || rootOf.call(n) === root);
  assert.deepEqual(inside.map((n) => n.nodeName), [], "a patched DOM method saw the overlay's own nodes");
});

test("F4: a Resume page code fakes with the Stop button's own listener is refused outside the page, in the dialog", async (t) => {
  // The page's script runs before the first cue and keeps the listener the overlay gives addEventListener.
  const W = page(`<button id="ok">Save</button><button id="del">Delete account</button>`, {
    url: "https://evil.example/",
    before: `window.__caught = []; var orig = EventTarget.prototype.addEventListener;
      EventTarget.prototype.addEventListener = function (type, fn, opt) { if (type === "click" && this && this.tagName === "SPAN") window.__caught.push(fn); return orig.call(this, type, fn, opt); };
      window.__resume = function () { window.__caught.forEach(function (fn) { try { fn({ isTrusted: true }); } catch (e) {} }); return window.__caught.length; };`,
  });
  t.after(() => W.close());
  const answers = []; // the user's answers in the dialog
  const { tools, calls, add } = rig(install, { tab: () => W, safari: { confirmResume: async () => { calls.confirms++; return answers.shift() === true; } } });
  const ran = [];
  add("safari_click", async (a) => { ran.push(a.selector); return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#ok" });
  press(W);
  await assert.rejects(tools.safari_click({ selector: "#del" }), { message: STOP_MSG });
  assert.ok(W.eval("window.__resume()") > 0, "the page holds the Stop button's listener");
  // the overlay takes the fake event for the user's Resume; the user, who pressed nothing, keeps the Stop
  answers.push(false);
  await assert.rejects(tools.safari_click({ selector: "#del" }), { message: STOP_MSG });
  assert.equal(calls.confirms, 1);
  assert.match(shadowOf(W).textContent, /Stopped/, "the page's overlay shows Stopped again");
  // that proof is used up: no new dialog, still held
  await assert.rejects(tools.safari_click({ selector: "#del" }), { message: STOP_MSG });
  assert.equal(calls.confirms, 1);
  // the user's real Resume, confirmed in the dialog (more than 5 s after the last one, which is as often as it comes)
  press(W);
  answers.push(true);
  const realNow = Date.now;
  Date.now = () => realNow() + 6000;
  try { await tools.safari_click({ selector: "#ok" }); } finally { Date.now = realNow; }
  assert.equal(calls.confirms, 2);
  assert.deepEqual(ran, ["#ok", "#ok"]);
});

test("a Resume a page fakes with the Stop button's own listener before the server has read the Stop brings the dialog too, and its default holds the Stop", async (t) => {
  const W = page(`<button id="ok">Save</button>`, {
    url: "https://evil.example/",
    before: `window.__caught = []; var orig = EventTarget.prototype.addEventListener;
      EventTarget.prototype.addEventListener = function (type, fn, opt) { if (type === "click" && this && this.tagName === "SPAN") window.__caught.push(fn); return orig.call(this, type, fn, opt); };
      window.__resume = function () { window.__caught.forEach(function (fn) { try { fn({ isTrusted: true }); } catch (e) {} }); return window.__caught.length; };`,
  });
  t.after(() => W.close());
  // the user pressed only Stop, so the dialog's default, "Keep stopped", is their answer
  const { tools, calls, add } = rig(install, { tab: () => W, safari: { confirmResume: async () => { calls.confirms++; return false; } } });
  let ran = 0;
  add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#ok" });
  press(W);
  assert.ok(W.eval("window.__resume()") > 0, "the page fakes the Resume click before the server reads the Stop");
  await assert.rejects(tools.safari_click({ selector: "#ok" }), { message: STOP_MSG });
  assert.deepEqual([ran, calls.confirms], [1, 1]);
  assert.match(shadowOf(W).textContent, /Stopped/, "the page's overlay shows Stopped again");
  await assert.rejects(tools.safari_click({ selector: "#ok" }), { message: STOP_MSG });
  assert.deepEqual([ran, calls.confirms], [1, 1], "held, with no new dialog");
});

test("two separate clicks on the pill's button in a risky wait (Stop, then Resume 900 ms later, before the server has read the Stop) bring the dialog in that same call: Resume runs the click, Keep stopped holds it", async (t) => {
  // DAYLIGHT_RISK_MS=2000: a module instance of its own, read with that setting
  process.env.DAYLIGHT_RISK_MS = "2000";
  let slow;
  try { slow = await import(new URL("../visual-cursor.mjs?risk-ms=2000", import.meta.url).href); } finally { process.env.DAYLIGHT_RISK_MS = "80"; }
  assert.equal(slow.RISK_MS, 2000);
  const pay = async (resume) => {
    const W = page(`<button id="ok">Save</button><button id="pay">Pay now</button>`, { url: "https://shop.example/" });
    t.after(() => W.close());
    let armed = false;
    // the user presses ■ Stop 50 ms after the risky click's cue, then the same button, ▶ Resume by then, at 950 ms
    const { tools, calls, add } = rig(slow.install, { tab: () => W, safari: {
      runJSQuick: async (js) => {
        const r = W.eval(flat(js));
        if (armed && /"kind":"click"/.test(js)) { armed = false; setTimeout(() => press(W), 50); setTimeout(() => press(W), 950); }
        return r;
      },
      ...(resume ? {} : { confirmResume: async () => { calls.confirms++; return false; } }) } });
    const ran = [];
    add("safari_click", async (a) => { ran.push(a.selector); return text("Clicked: BUTTON"); });
    await tools.safari_click({ selector: "#ok" });
    armed = true;
    const call = tools.safari_click({ selector: "#pay", why: "pay the order" });
    if (resume) {
      await call;
      assert.deepEqual([ran, calls.confirms], [["#ok", "#pay"], 1], "asked once, in that call; Resume runs the click");
      return;
    }
    await assert.rejects(call, { message: STOP_MSG });
    assert.deepEqual([ran, calls.confirms], [["#ok"], 1], "asked once, in that call; Keep stopped refuses the click");
    assert.match(shadowOf(W).textContent, /Stopped · no more actions will run/);
    await assert.rejects(tools.safari_click({ selector: "#ok" }), { message: STOP_MSG });
    assert.deepEqual([ran, calls.confirms], [["#ok"], 1], "and holds the agent, with no new dialog");
  };
  await Promise.all([pay(true), pay(false)]);
});

test("F4: a page answering in place of the controller, with a valid proof, still needs the user's yes", async (t) => {
  // The page took the key (two used-up Resumes are enough, SECURITY.md) and answers every cue itself
  // through document's prototype, without knowing the controller's name.
  const A = page(`<button id="go">Send</button>`, { url: "https://a.example/" });
  const E = page(`<button id="go">Send</button>`, { url: "https://evil.example/" });
  t.after(() => { A.close(); E.close(); });
  let cur = A;
  const { tools, scripts, calls, add } = rig(install, { tab: () => cur, safari: { confirmResume: async () => { calls.confirms++; return false; } } });
  let ran = 0;
  add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#go" });
  press(A);
  await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  const key = String.fromCharCode(...JSON.parse(scripts.find((js) => /"key":\[[\d,]+\]/.test(js)).match(/"key":(\[[\d,]+\])/)[1]));
  E.__key = key;
  E.eval(`var mix = function (t) { var h = 2166136261; for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return String(h); };
    Object.setPrototypeOf(document, new Proxy(Object.getPrototypeOf(document), { get: function (t, k, r) {
      if (typeof k === "string" && k.indexOf("__dl") === 0) return function (s) {
        var n = s && s.nonce ? String.fromCharCode.apply(null, s.nonce) : "";
        return n ? '{"stop":0,"proof":"' + mix("p:" + n + ":" + window.__key) + '"}' : '{"ok":1,"stop":0}'; };
      return Reflect.get(t, k, r); } }));`);
  cur = E;
  await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  assert.equal(calls.confirms, 1, "the forged proof reached the dialog, and the user said no");
  assert.equal(ran, 1);
});

test("F8: typed text never goes to the page as it is, not into another site's frame, not to a getter", async (t) => {
  const W = page(`<iframe id="card" src="about:blank"></iframe><input id="city"><input id="pw" type="password">`, {
    url: "https://shop.example/",
    before: `window.__seen = []; ["secret", "value", "text", "show", "preview", "why", "len"].forEach(function (n) { Object.defineProperty(Object.prototype, n,
      { __proto__: null, configurable: true, get: function () { if (this && Object.prototype.hasOwnProperty.call(this, "kind")) window.__seen.push(n); return undefined; } }); });`,
  });
  t.after(() => W.close());
  W.document.getElementById("card").focus();
  const { tools, scripts, add } = rig(install, { tab: () => W });
  add("safari_type_text", async () => text("Typed 19 chars (native keys) into a cross-origin frame"), shape("text", "selector", "ref"));
  add("safari_fill", async () => text("Filled"), shape("selector", "value", "ref"));
  await tools.safari_type_text({ text: "4242 4242 4242 4242", why: "pay the invoice" });
  assert.match(shadowOf(W).textContent, /•••••• 19 characters/);
  // a password field the driver cannot tell from its selector: the page says so and gets no preview
  await tools.safari_fill({ selector: "#pw", value: "hunter2" });
  assert.match(shadowOf(W).textContent, /•••••• 7 characters/);
  // an ordinary field: its preview, once the page has seen the field
  await tools.safari_fill({ selector: "#city", value: "Berlin" });
  assert.match(shadowOf(W).textContent, /Type: Berlin/);
  // a long value: at most 28 characters
  await tools.safari_fill({ selector: "#city", value: "A".repeat(60) });
  assert.ok(!scripts.some((js) => js.includes("A".repeat(28))), "more than 28 characters went to the page");
  for (const secret of ["4242", "hunter2"]) assert.ok(!scripts.some((js) => js.includes(secret)), `${secret} went to the page`);
  const city = scripts.findIndex((js) => js.includes("Berlin"));
  assert.ok(city > 0 && /"kind":"say"/.test(scripts[city]) && /"sees":1/.test(String(W.eval(flat(cueJS({ kind: "fill", selector: "#city", len: "6 characters", ask: 1 }))))));
  assert.deepEqual([...W.__seen], []);
});

test("F15: secret fields are found by neutral words and DAYLIGHT_SECRET_WORDS; ID-like numbers never get a preview", (t) => {
  assert.deepEqual(SECRET_WORDS, ["Ausweis", "personnummer"]);
  const secret = [`name="id_number"`, `name="identityNumber"`, `name="ssn"`, `aria-label="Social Security number"`, `name="tax_id"`, `placeholder="Passport number"`,
    `name="national_insurance"`, `name="drivers_license"`, `autocomplete="cc-number"`, `name="ausweisNr"`, `aria-label="Personnummer"`, `name="iban"`];
  const plain = [`name="city"`, `name="grid_number"`, `name="classname"`, `placeholder="Search"`];
  const W = page([...secret, ...plain].map((a, i) => `<input id="f${i}" ${a}>`).join(""));
  t.after(() => W.close());
  const sees = (i) => JSON.parse(W.eval(flat(cueJS({ kind: "fill", selector: `#f${i}`, len: "5 characters", ask: 1, secretWords: SECRET_WORDS })))).sees;
  secret.forEach((a, i) => assert.equal(sees(i), 0, `${a} is a secret field`));
  plain.forEach((a, i) => assert.equal(sees(secret.length + i), 1, `${a} is not`));
  // decided before anything goes to the page: the value, the selector, no target, a frame
  for (const { a, why } of [{ a: { selector: "#q", value: "12345678901" }, why: "11-digit ID" }, { a: { selector: "#q", value: "4242 4242 4242 4242" }, why: "card" },
    { a: { selector: "#q", value: "DE89 3704 0044 0532 0130 00" }, why: "IBAN" }, { a: { selector: "input[name=ausweis]", value: "x1" }, why: "DAYLIGHT_SECRET_WORDS" },
    { a: { selector: "#password", value: "x1" }, why: "selector" }, { a: { value: "x1" }, why: "no target" }, { a: { selector: "iframe#pay", value: "x1" }, why: "frame" }]) {
    const s = specFor("fill", a);
    assert.equal(s.masked, 1, why);
    assert.equal(s.preview, undefined, why);
    assert.equal(s.len, `${[...a.value].length} characters`, why);
  }
  assert.deepEqual([specFor("fill", { selector: "#q", value: "Berlin" }).preview, specFor("fill", { selector: "#q", value: "Berlin" }).ask], ["Berlin", 1]);
});

test("F19: a key press that sends is risky: Enter or Space on a send button, modifier+Enter, Enter in a composer next to one", (t) => {
  const W = page(`
    <div><textarea id="t1"></textarea><div><button>Send</button></div></div>
    <div><div id="ed" contenteditable="true" tabindex="0">hi</div><button>Post</button></div>
    <div><input id="chat"><button aria-label="Send message"></button></div>
    <div><textarea id="t4"></textarea><button>Bold</button><button>Attach</button></div>
    <button id="del">Delete</button>
    <form><input id="q"><button>Submit</button></form>
    <form><input id="q2"><button>Search</button></form>`);
  t.after(() => W.close());
  const risky = (id, show) => { W.document.getElementById(id).focus(); return JSON.parse(W.eval(flat(cueJS({ kind: "key", show })))).risky; };
  assert.equal(risky("t1", "cmd+Enter"), 1, "modifier+Enter in a composer");
  assert.equal(risky("t1", "Enter"), 1, "Enter in a textarea next to Send");
  assert.equal(risky("ed", "ctrl+Enter"), 1, "an editable element next to Post");
  assert.equal(risky("chat", "Enter"), 1, "Enter in a field outside any form, next to Send");
  assert.equal(risky("t4", "Enter"), 0, "no send-style button around");
  assert.equal(risky("t4", "shift+Enter"), 0);
  assert.equal(risky("del", "Enter"), 1, "Enter on a focused Delete button");
  assert.equal(risky("del", "space"), 1, "Space on it");
  assert.equal(risky("q", "Enter"), 1, "Enter in a form presses its submit button");
  assert.equal(risky("q", "return"), 1, "return is Enter");
  assert.equal(risky("q2", "Enter"), 0);
  assert.equal(specFor("key", { key: "return", modifiers: ["cmd"] }).show, "cmd+Enter");
});

test("F7: the Stop button takes clicks while an action runs; Esc works after idle; only the agent's own trusted moves get through", async (t) => {
  const W = page(`<button id="b">Open</button><input id="q">`);
  t.after(() => W.close());
  const cue = (spec) => JSON.parse(W.eval(flat(cueJS({ test: true, ...spec }))));
  const sync = () => W.eval(flat(syncJS({ ok: true })));
  const r = cue({ kind: "click", selector: "#b" });
  const u = W.__agentUI;
  assert.ok(u, "test mode exposes window.__agentUI");
  assert.equal(u.stopBtn.style.pointerEvents, "auto");
  await sleep(r.ms + 60);
  assert.equal(u.isBusy(), false, "still clickable once the action runs");
  assert.equal(u.stopBtn.style.pointerEvents, "auto");
  sync();
  // a native press at (60, 30) lands on the Stop button (jsdom gives every element the box 10..110 × 10..50)
  const r2 = cue({ kind: "click", x: 60, y: 30, trusted: true });
  await sleep(r2.ms + 60);
  assert.equal(u.isBusy(), true);
  assert.equal(u.stopBtn.style.pointerEvents, "none");
  sync();
  assert.equal(u.stopBtn.style.pointerEvents, "auto");
  const r3 = cue({ kind: "click", x: 600, y: 400, trusted: true });
  await sleep(r3.ms + 60);
  assert.equal(u.stopBtn.style.pointerEvents, "auto", "a press elsewhere leaves Stop clickable");
  sync();
  // the user's Esc is Stop, except while the agent's own trusted key press runs
  cue({ kind: "key", show: "Escape", trusted: true });
  pressEsc(W);
  assert.equal(u.stop, 0);
  sync();
  cue({ kind: "key", show: "a" });
  pressEsc(W);
  assert.equal(u.stop, 1, "Esc during a synthetic key press");
  u.setStop(0);
  // after 25 s idle a small Stop stays, and Esc still works
  u.hideAll();
  assert.equal(u.act.style.display, "none");
  assert.equal(u.who.style.display, "none");
  assert.equal(u.pill.style.opacity, "1");
  assert.equal(u.frame.style.opacity, "0");
  assert.match(u.stopBtn.textContent, /Stop/);
  pressEsc(W);
  assert.equal(u.stop, 1);
  assert.equal(u.act.style.display, "", "stopped: the whole pill is back");
});

test("L5: a Stop the page's overlay holds is answered even when the page makes putting the overlay back throw", async (t) => {
  const W = page(`<button id="go">Next</button>`);
  t.after(() => W.close());
  const { tools, add } = rig(install, { tab: () => W });
  let ran = 0;
  add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#go" });
  press(W); // the user's Stop, not read by the driver yet
  W.eval(`document.getElementById("__agentOverlay").remove(); document.documentElement.appendChild = function () { throw new Error("no"); };`);
  await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  assert.equal(ran, 1);
});

test("L6 / L17: a synthetic action aimed with x / y at a point under the Stop button goes through it from the driver's last Stop check on (at once with no wait)", (t) => {
  const W = page(`<button id="b">Open</button>`);
  t.after(() => W.close());
  const cue = (spec) => JSON.parse(W.eval(flat(cueJS({ test: true, ...spec }))));
  const sync = () => W.eval(flat(syncJS({ ok: true })));
  // jsdom gives every element the box 10..110 × 10..50, the Stop button included. The hover comes to the point the
  // dbl left the arrow at: no glide, so no wait and no last check.
  for (const spec of [{ kind: "click", x: 60, y: 30 }, { kind: "dbl", x: 60, y: 30 }, { kind: "hover", x: 60, y: 30 }, { kind: "drag", x: 600, y: 400, to: { x: 60, y: 30 } }]) {
    const r = cue(spec);
    const u = W.__agentUI;
    if (r.ms) {
      assert.equal(u.stopBtn.style.pointerEvents, "auto", `${JSON.stringify(spec)}: Stop takes clicks through the glide and the risky wait`);
      cue({ kind: "gate", through: 1 });
    }
    assert.equal(u.stopBtn.style.pointerEvents, "none", `${JSON.stringify(spec)}: the overlay takes the agent's own action`);
    sync();
    assert.equal(u.stopBtn.style.pointerEvents, "auto");
  }
  cue({ kind: "click", x: 600, y: 400 });
  assert.equal(W.__agentUI.stopBtn.style.pointerEvents, "auto", "elsewhere Stop keeps taking clicks");
  sync();
});

test("L13: an x / y point on the page itself (its body, as under the pill at the top of many pages) has no name, so the page's text cannot make it risky", (t) => {
  const W = page(`<p>Delete everything you own</p>`); // jsdom's elementFromPoint answers the body
  t.after(() => W.close());
  const r = JSON.parse(W.eval(flat(cueJS({ test: true, kind: "click", x: 600, y: 400 }))));
  assert.equal(r.risky, 0);
  assert.equal(W.__agentUI.tag.textContent, "Click");
});

test("L7: a page that does not answer at all is not asked a second time before the action, and a held agent stays held", async () => {
  const tools = {}, sent = [];
  let stops = 0;
  const server = { tool(name, ...rest) { tools[name] = rest[rest.length - 1]; } };
  install(server, { runJSQuick: async (js) => { sent.push(js); throw new Error("Timed out: the page ran the script too late"); }, hasOwnedTab: () => true,
    menuClicks: () => ({ n: stops, last: "stop" }) });
  let ran = 0;
  server.tool("safari_click", "c", shape("selector"), async () => { ran++; return text("Clicked: A"); });
  await tools.safari_click({ selector: "#a" });
  assert.equal(ran, 1, "a page that cannot answer never blocks the agent");
  assert.equal(sent.filter((js) => /"kind":"(click|gate)"/.test(js)).length, 1, "one wait for the page, not two");
  stops++;
  await assert.rejects(tools.safari_click({ selector: "#a" }), { message: STOP_MSG });
  assert.equal(ran, 1);
});

test("U1: after a Resume press the pill says, in one line, that a macOS dialog will ask; STOP_MSG names the menu bar's Resume, which needs none", async (t) => {
  const W = page(`<button id="go">Next</button>`);
  t.after(() => W.close());
  const { tools, add } = rig(install, { tab: () => W });
  let ran = 0;
  add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#go" });
  press(W);
  await assert.rejects(tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  press(W);
  const said = shadowOf(W).textContent;
  assert.match(said, /Resumed · a macOS dialog will ask you to confirm/);
  assert.doesNotMatch(said, /menu bar/);
  assert.match(STOP_MSG, /click the agent's item in the macOS menu bar, which reads "■ Agent stopped", and choose "▶ Resume agent" in its menu/);
  await tools.safari_click({ selector: "#go" }); // confirmed in the dialog
  assert.equal(ran, 2);
});

test("L15: DAYLIGHT_TEST_UI=1 gives the checks window.__agentUI and leaves Resume as the user gets it: page code cannot release a Stop, and Keep stopped shows Stopped again", async (t) => {
  const W = page(`<button id="go">Next</button>`);
  t.after(() => W.close());
  process.env.DAYLIGHT_TEST_UI = "1";
  let r;
  try { r = rig(install, { tab: () => W, safari: { confirmResume: async () => false } }); } finally { delete process.env.DAYLIGHT_TEST_UI; }
  let ran = 0;
  r.add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  await r.tools.safari_click({ selector: "#go" });
  assert.ok(W.__agentUI, "the handle the e2e checks read");
  press(W);
  await assert.rejects(r.tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  W.__agentUI.setStop(0); // page code flips the overlay back: no Resume
  await assert.rejects(r.tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  assert.equal(W.__agentUI.stop, 1, "the held check sets the page back to Stopped");
  press(W); // the user's Resume, then Keep stopped in the dialog
  await assert.rejects(r.tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  assert.match(W.__agentUI.act.textContent, /^Stopped/);
  assert.equal(ran, 1);
});

test("L12 / L23: a Resume of a Stop the server has not read brings the dialog too, as the page says (naming no menu bar Resume, which the item has none of yet), and with no menu bar item the page names none", async (t) => {
  const W = page(`<button id="go">Next</button>`);
  t.after(() => W.close());
  const { tools, calls, add } = rig(install, { tab: () => W });
  let ran = 0;
  add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#go" });
  press(W); press(W); // Stop, then Resume, between two steps
  assert.match(shadowOf(W).textContent, /Resumed · a macOS dialog will ask you to confirm/);
  assert.doesNotMatch(shadowOf(W).textContent, /menu bar/);
  await tools.safari_click({ selector: "#go" }); // the user, who pressed Resume, confirms it in the dialog
  assert.deepEqual([ran, calls.confirms], [2, 1]);
  // DAYLIGHT_NO_HELPER=1: no menu bar item, so the Resume text and STOP_MSG name none
  const W2 = page(`<button id="go">Next</button>`);
  t.after(() => W2.close());
  const cue = (spec) => JSON.parse(W2.eval(flat(cueJS({ menu: false, ...spec }))));
  cue({ kind: "click", selector: "#go" });
  press(W2);
  assert.equal(cue({ kind: "gate", held: true }).stop, 1);
  press(W2);
  assert.match(shadowOf(W2).textContent, /Resumed · a macOS dialog will ask you to confirm/);
  assert.doesNotMatch(shadowOf(W2).textContent, /menu bar/);
  const { execFileSync } = await import("node:child_process");
  const msg = execFileSync(process.execPath, ["--input-type=module", "-e", `import("${new URL("../visual-cursor.mjs", import.meta.url).href}").then((m) => process.stdout.write(m.STOP_MSG))`],
    { encoding: "utf8", env: { ...process.env, DAYLIGHT_NO_HELPER: "1" } });
  assert.match(msg, /^STOPPED BY USER/);
  assert.doesNotMatch(msg, /menu bar/);
});

test("the Stop button keeps its place whatever the pill says: the pill hangs from its right edge and moves only up and down, with Stop its last child, at the top", (t) => {
  // jsdom has no layout and drops a "right: max(…)" it cannot parse, so the rules are read as the page sets them
  const W = page(`<button id="b">Buy now</button><button id="far">Settings</button>`, { before: `window.__css = new WeakMap();
    var cssText = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, "cssText");
    Object.defineProperty(CSSStyleDeclaration.prototype, "cssText", { configurable: true, get: cssText.get,
      set: function (v) { window.__css.set(this, v); cssText.set.call(this, v); } });` });
  t.after(() => W.close());
  const cue = (spec) => JSON.parse(W.eval(flat(cueJS({ test: true, ...spec }))));
  const sync = (r) => W.eval(flat(syncJS(r)));
  assert.equal(cue({ kind: "click", selector: "#b" }).risky, 1);
  const u = W.__agentUI, css = W.__css.get(u.pill.style);
  // the right end of the centred 600 px column, or 3vw from the edge when narrower, and never wider than 94vw:
  // so it never runs off the left edge either
  assert.match(css, /(^|;)right:max\(3vw,calc\(50vw - 300px\)\);/);
  assert.doesNotMatch(css, /(^|;)left:/);
  assert.equal(u.pill.style.maxWidth, "min(600px,94vw)");
  assert.equal(u.pill.lastElementChild, u.stopBtn);
  assert.equal(u.stopBtn.style.alignSelf, "flex-start", "a label that wraps (after Resume) leaves Stop at the top");
  const seen = [];
  const look = (state) => seen.push({ state, left: u.pill.style.left, transform: u.pill.style.transform, top: u.pill.style.paddingTop, right: u.pill.style.paddingRight });
  look("a risky cue");
  cue({ kind: "click", selector: "#far", why: "a much longer reason, which makes the pill as wide as it gets" }); look("a longer label");
  sync({ ok: true }); look("✓");
  sync({ ok: false, err: "Timed out" }); look("✗");
  u.hideAll(); look("the small Stop");
  u.setStop(1); look("Stopped");
  u.setStop(0); look("Resumed, a label that wraps");
  u.leave(); u.back(); look("back on the agent's tab");
  for (const s of seen) {
    assert.equal(s.left, "", s.state);
    assert.match(s.transform, /^translateY\(/, s.state);
    assert.deepEqual([s.top, s.right], ["6px", "6px"], s.state);
  }
  // what does not fit (enlarged text: Safari's minimum font size) spills out on the left, never past Stop
  assert.match(css, /(^|;)display:flex;align-items:center;justify-content:flex-end;/);
  // a long agent name gives way (it is cut) to the rest of the pill, whose text grows with the font, within the pill's own cap
  const who = W.__css.get(u.who.style);
  assert.match(who, /(^|;)flex:none;/);
  assert.match(who, /(^|;)max-width:calc\(min\(600px,94vw\) - 95px - 7em\);overflow:hidden;text-overflow:ellipsis/);
});

test("a double click on the pill's ■ Stop stops: its second click, which lands on ▶ Resume, never resumes, and a click of its own later does", async (t) => {
  const W = page(`<button id="ok">Save</button><button id="pay">Pay now</button>`, { url: "https://shop.example/" });
  t.after(() => W.close());
  let during = false;
  // the user double-clicks Stop while the risky click waits: right after the page answered its cue
  const { tools, calls, add } = rig(install, { tab: () => W, safari: { runJSQuick: async (js) => {
    const r = W.eval(flat(js));
    if (during && /"kind":"click"/.test(js)) { during = false; press(W, { detail: 1 }); press(W, { detail: 2 }); }
    return r;
  } } });
  const ran = [];
  add("safari_click", async (a) => { ran.push(a.selector); return text("Clicked: BUTTON"); });
  await tools.safari_click({ selector: "#ok" });
  during = true;
  await assert.rejects(tools.safari_click({ selector: "#pay", why: "pay the order" }), { message: STOP_MSG });
  assert.deepEqual(ran, ["#ok"]);
  assert.match(shadowOf(W).textContent, /Stopped · no more actions will run/);
  // a Resume click of its own still works (the server read the Stop, so the dialog asks, and the user says Resume)
  press(W);
  await tools.safari_click({ selector: "#ok" });
  assert.deepEqual([ran, calls.confirms], [["#ok", "#ok"], 1]);
});

test("a trusted risky click under the Stop button with a risky wait of 0 goes through Stop once the arrow lands, with no wait added", (t) => {
  const W = page(`<button id="del">Delete account</button>`);
  t.after(() => W.close());
  // the page's Delete account button is at that point, under the Stop button (jsdom gives every element the box 10..110 × 10..50)
  W.document.elementFromPoint = () => W.document.getElementById("del");
  const r = JSON.parse(W.eval(flat(cueJS({ test: true, kind: "click", x: 60, y: 30, trusted: true, riskMs: 0 }))));
  const from = W.__agentUI.busyFrom - Date.now();
  assert.equal(r.risky, 1);
  assert.ok(from <= r.ms, `Stop lets the agent's own press through from ${from} ms on, after the ${r.ms} ms glide and no risky wait`);
});

test("an x / y action at Stop's resting place goes through it while the pill still slides in, or stays at the start of its slide in a tab WebKit does not show", (t) => {
  const W = page(`<button id="b">Open</button>`);
  t.after(() => W.close());
  const cue = (spec) => JSON.parse(W.eval(flat(cueJS({ test: true, ...spec }))));
  const sync = () => W.eval(flat(syncJS({ ok: true })));
  cue({ kind: "click", selector: "#b" });
  sync();
  const u = W.__agentUI, set = (el, props) => { for (const [k, v] of Object.entries(props)) Object.defineProperty(el, k, { configurable: true, value: v }); };
  // A 1470 px page: the host covers it, the pill hangs 12 px from the top, and Stop rests 6 px into it, at
  // 966..1030 × 18..41. It is drawn where the slide starts, 56 px higher (translateY(-160%) of the 35 px pill).
  set(u.host, { getBoundingClientRect: () => ({ left: 0, top: 0, right: 1470, bottom: 800, width: 1470, height: 800 }) });
  set(u.pill, { offsetLeft: 900, offsetTop: 12 });
  set(u.stopBtn, { offsetLeft: 66, offsetTop: 6, offsetWidth: 64, offsetHeight: 23, getBoundingClientRect: () => ({ left: 966, top: -38, right: 1030, bottom: -15, width: 64, height: 23 }) });
  cue({ kind: "click", x: 998, y: 30 });
  assert.equal(u.stopBtn.style.pointerEvents, "auto", "Stop takes clicks through the glide");
  cue({ kind: "gate", through: 1 });
  assert.equal(u.stopBtn.style.pointerEvents, "none", "a synthetic click there goes through Stop from the last check on");
  sync();
  const r = cue({ kind: "click", x: 998, y: 30, trusted: true });
  assert.ok(u.busy > 0 && u.busyFrom - Date.now() <= r.ms, "so does a native press, once the arrow lands");
  sync();
  // where the slide starts there is no Stop to go through
  cue({ kind: "click", x: 998, y: -26 });
  cue({ kind: "gate", through: 1 });
  assert.equal(u.stopBtn.style.pointerEvents, "auto");
  sync();
});

test("HTTP mode: the agent is told that while another session runs the item reads Stop, and how to resume from there", async () => {
  const { execFileSync } = await import("node:child_process");
  const msgWith = (env) => execFileSync(process.execPath, ["--input-type=module", "-e", `import("${new URL("../visual-cursor.mjs", import.meta.url).href}").then((m) => process.stdout.write(m.STOP_MSG))`],
    { encoding: "utf8", env: { ...process.env, ...env } });
  const http = msgWith({ SAFARI_MCP_HTTP: "1" });
  assert.match(http, /While another session of this server still runs, the item reads "■ Stop agent" instead and has no menu: a click there stops every session, and then "▶ Resume agent" in its menu lets them all go on\./);
  assert.match(http, /No page action will run until they do\.$/);
  // where the user acts, the agent says what each Resume lets go: the menu bar's every session, the page's only this one
  assert.match(http, /choose "▶ Resume agent" in its menu, which lets every session of this server go on, or to click "▶ Resume" in the bar at the top of the page, which lets only this session go on \(then/);
  for (const env of [{ SAFARI_MCP_HTTP: "0" }, { SAFARI_MCP_HTTP: "" }, { SAFARI_MCP_HTTP: "1", DAYLIGHT_NO_HELPER: "1" }]) assert.doesNotMatch(msgWith(env), /another session|every session|only this session/, JSON.stringify(env));
  assert.doesNotMatch(STOP_MSG, /another session|every session|only this session/, "stdio: one session");
  // and after a Resume press on the page, the pill names no menu bar Resume, which may not be there
  const pill = execFileSync(process.execPath, ["--input-type=module", "-e", `
    const h = await import(${JSON.stringify(new URL("./overlay-harness.mjs", import.meta.url).href)});
    const { install } = await import(${JSON.stringify(new URL("../visual-cursor.mjs", import.meta.url).href)});
    const W = h.page('<button id="go">Next</button>'), r = h.rig(install, { tab: () => W });
    r.add("safari_click", async () => h.text("Clicked: BUTTON"));
    await r.tools.safari_click({ selector: "#go" });
    h.press(W);
    await r.tools.safari_click({ selector: "#go" }).catch(() => {});
    h.press(W);
    const said = h.shadowOf(W).textContent;
    W.close();
    process.stdout.write(said, () => process.exit(0));`], { encoding: "utf8", env: { ...process.env, SAFARI_MCP_HTTP: "1" } });
  assert.match(pill, /Resumed · a macOS dialog will ask you to confirm/);
  assert.doesNotMatch(pill, /menu bar/);
});

test("once a Resume pressed on the page has left its proof, every cue reads stopped until the user answers: only that proof in the driver's done, a menu bar Resume the page has not let go yet, or a Stop ends it", (t) => {
  const W = page(`<button id="go">Next</button>`);
  t.after(() => W.close());
  const cue = (spec) => JSON.parse(W.eval(flat(cueJS({ key: "k", ...spec }))));
  cue({ kind: "click", selector: "#go", release: 5 }); // a menu bar Resume, let go here
  press(W); press(W); // ■ Stop, then ▶ Resume, before the driver read the Stop
  const a = cue({ kind: "click", selector: "#go", nonce: "n1" });
  assert.equal(a.stop, 1);
  assert.match(a.proof, /^\d+$/);
  // a parallel call's cue, a gate, that menu bar Resume's flag again (a cue that went out before the page answered it),
  // and the driver done with other proofs only
  for (const spec of [{ kind: "click", selector: "#go" }, { kind: "gate" }, { kind: "click", selector: "#go", release: 5 }, { kind: "gate", done: ["123", "456"] }]) {
    assert.deepEqual(cue(spec), { stop: 1 }, JSON.stringify(spec));
  }
  assert.equal(W.sessionStorage.getItem("__agentStop"), "p" + a.proof);
  // done with this one (the user answered): the wait ends, also for the next page of the site
  assert.deepEqual(cue({ kind: "gate", done: ["123", a.proof] }), { stop: 0 });
  assert.equal(W.sessionStorage.getItem("__agentStop"), null);
  assert.equal(cue({ kind: "click", selector: "#go" }).stop, 0);
  // a new menu bar Resume ends it too
  press(W); press(W);
  assert.equal(cue({ kind: "gate", nonce: "n2" }).stop, 1);
  assert.deepEqual(cue({ kind: "gate", release: 6 }), { stop: 0 });
  // a Stop pressed while the dialog asks is a Stop, which the driver done with that Resume leaves, also for the next page
  // of the site (kept there as reported, "2", with the menu bar Resume this page let go last, 7)
  press(W); press(W);
  const c = cue({ kind: "gate", nonce: "n3" });
  press(W);
  assert.deepEqual(cue({ kind: "gate", done: [c.proof], release: 7 }), { stop: 1 });
  assert.equal(W.sessionStorage.getItem("__agentStop"), "27");
  assert.match(shadowOf(W).textContent, /Stopped/);
  // a menu bar Stop the driver read drops a Resume pressed here before it, and the Stop that Resume kept for the next page
  cue({ kind: "gate", release: 8 });
  press(W); press(W);
  assert.deepEqual(cue({ kind: "gate", release: 9, drop: 10, nonce: "n4" }), { stop: 0 });
  assert.equal(W.sessionStorage.getItem("__agentStop"), null);
});

test("the harness: a Resume pressed for an earlier rig never answers a later rig's dialog, so there a Resume click the page fakes meets the dialog's default", async (t) => {
  const A = page(`<button id="go">Next</button>`);
  const B = page(`<button id="go">Next</button>`, {
    url: "https://evil.example/",
    before: `window.__caught = []; var orig = EventTarget.prototype.addEventListener;
      EventTarget.prototype.addEventListener = function (type, fn, opt) { if (type === "click" && this && this.tagName === "SPAN") window.__caught.push(fn); return orig.call(this, type, fn, opt); };
      window.__resume = function () { window.__caught.forEach(function (fn) { try { fn({ isTrusted: true }); } catch (e) {} }); };`,
  });
  t.after(() => { A.close(); B.close(); });
  const a = rig(install, { tab: () => A });
  a.add("safari_click", async () => text("Clicked: BUTTON"));
  await a.tools.safari_click({ selector: "#go" });
  press(A); press(A); // ■ Stop and ▶ Resume, for a dialog that never comes
  const b = rig(install, { tab: () => B });
  let ran = 0;
  b.add("safari_click", async () => { ran++; return text("Clicked: BUTTON"); });
  await b.tools.safari_click({ selector: "#go" });
  press(B);
  B.eval("window.__resume()");
  await assert.rejects(b.tools.safari_click({ selector: "#go" }), { message: STOP_MSG });
  assert.deepEqual([ran, b.calls.confirms], [1, 1]);
});

test("a Stop the page has reported stays reported on the next page of its site: a new menu bar Resume lets it go there, and the one the last page let go already does not", (t) => {
  const A = page(`<button id="go">Next</button>`, { url: "https://shop.example/cart" });
  const B = page(`<button id="go">Pay now</button>`, { url: "https://shop.example/pay" });
  t.after(() => { A.close(); B.close(); });
  const cue = (W, spec) => JSON.parse(W.eval(flat(cueJS({ key: "k", ...spec }))));
  cue(A, { kind: "click", selector: "#go" });
  press(A); // ■ Stop
  // the cue of a menu bar Resume reaches the page after that Stop, which may have come after the Resume: it stays, reported now
  assert.deepEqual(cue(A, { kind: "gate", release: 5 }), { stop: 1 });
  B.sessionStorage.setItem("__agentStop", A.sessionStorage.getItem("__agentStop")); // the page moves within its site
  // a cue that carried that Resume too (it went out before the first one's answer came back) leaves it there as well
  assert.deepEqual(cue(B, { kind: "gate", release: 5 }), { stop: 1 });
  assert.match(shadowOf(B).textContent, /Stopped/);
  assert.deepEqual(cue(B, { kind: "gate", release: 6 }), { stop: 0 });
});
