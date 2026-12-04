#!/usr/bin/env node
/**
 * What safari.js gives the overlay (visual-cursor.mjs) to hook into:
 *
 *  - runScript's `stepGate` option, the Stop check asked before every run_script step. The one
 *    process-wide gate (setRunScriptStepGate) held whichever session installed its overlay last: in
 *    HTTP mode (one server per session) session A's steps were checked against session B's Stop.
 *  - showSessionTab(windowId), which selects the session's own tab in its own window after
 *    safari_new_tab. A bare `tell front window to set current tab to tab N` could select a tab of
 *    another window, or one the user opened meanwhile.
 *  - confirmResume(), the macOS dialog that confirms a Resume the page reports (page code could fake
 *    the overlay's Resume click), and stopButton() / menuClicks() / setHeld(), the menu bar item, which no
 *    page reaches and which is not lost when the page moves to another site. It had no Resume, so a held
 *    session with no tab could never go on, and the dialog named neither the agent nor the page. Then it
 *    offered Resume while any session was held (in HTTP mode the running ones lost their Stop there), was
 *    never started again once its process had died, and the dialog cut the agent's name another way. And
 *    once every session had ended it turned back to Stop, so a Stop there no longer held the next one; then,
 *    the other way round, it kept reading stopped for a page's Stop whose session had ended.
 *
 * Run:  node --test test/overlay-hooks.test.mjs
 */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// No helper process: nothing here talks to Safari.
process.env.DAYLIGHT_NO_HELPER = "1";
const safari = await import("../safari.js");
const SAFARI = readFileSync(new URL("../safari.js", import.meta.url), "utf8");
const INDEX = readFileSync(new URL("../index.js", import.meta.url), "utf8");
const fnSource = (source, name) => {
  const at = source.search(new RegExp(`\\n(?:export )?(?:async )?function ${name}\\(`));
  assert.ok(at >= 0, `no function ${name}`);
  return source.slice(at + 1, source.indexOf("\n}\n", at) + 2).replace(/^export /, "");
};
const compile = (source, name, deps) => new Function(...Object.keys(deps), `${source}\nreturn ${name};`)(...Object.values(deps));

// Steps no action table knows: runScript answers "Unknown action" for each, touching nothing.
const STEPS = [{ action: "noSuchStepA", args: { x: 1 } }, { action: "noSuchStepB" }];

test("runScript asks the call's own step gate before every step, not the process-wide one", async () => {
  const global = [], own = [];
  safari.setRunScriptStepGate(async (action) => { global.push(action); });
  try {
    const out = JSON.parse(await safari.runScript({ steps: STEPS, onStep: null, stepGate: async (action, args) => { own.push([action, args]); } }));
    assert.deepEqual(own, [["noSuchStepA", { x: 1 }], ["noSuchStepB", {}]]);
    assert.deepEqual(global, [], "the process-wide gate was asked too");
    assert.deepEqual(out.map((r) => r.error), ["Unknown action: noSuchStepA", "Unknown action: noSuchStepB"]);

    // Until the overlay passes its own, the process-wide gate still holds every step.
    await safari.runScript({ steps: STEPS, onStep: null, stepGate: undefined });
    assert.deepEqual(global, ["noSuchStepA", "noSuchStepB"]);
  } finally {
    safari.setRunScriptStepGate(null);
  }
});

test("a step gate that refuses stops the batch before that step", async () => {
  const ran = [];
  await assert.rejects(
    safari.runScript({
      steps: STEPS,
      onStep: (action) => ran.push(action),
      stepGate: async (action) => { if (action === "noSuchStepB") throw new Error("Stopped by the user"); },
    }),
    /Stopped by the user/
  );
  assert.deepEqual(ran, ["noSuchStepA"]);
});

test("safari_run_script hands runScript the step gate its caller passed", () => {
  const tool = INDEX.slice(INDEX.indexOf('server.tool(\n  "safari_run_script"'), INDEX.indexOf("\n// ========== CONSOLE =========="));
  assert.match(tool, /async \(\{ steps \}, extra\) => \{/);
  assert.match(tool, /safari\.runScript\(\{ steps, onStep, actions: \{ switchTab, newTab, closeTab, getReceipt \}, stepGate: (?:\/\*\* @type \{any\} \*\/ )?\(?extra\)?\?\.stepGate \}\)/);
});

// ---------- showSessionTab ----------

function loadShow(marker, answer = "1") {
  const scripts = [];
  const show = compile(fnSource(SAFARI, "showSessionTab"), "showSessionTab", {
    _st: () => ({ activeTabMarker: marker }),
    _windowById: compile(fnSource(SAFARI, "_windowById"), "_windowById", {}),
    _markerCheckJS: compile(fnSource(SAFARI, "_markerCheckJS"), "_markerCheckJS", {}),
    _doJSLiteral: compile(fnSource(SAFARI, "_doJSLiteral"), "_doJSLiteral", {}),
    osascriptFast: async (script, opts) => { scripts.push({ script, opts }); return answer; },
  });
  return { show, scripts };
}

test("showSessionTab selects the tab carrying the session's marker in the window it names, in one script", async () => {
  const { show, scripts } = loadShow("MCP_sess0001_abc_def");
  assert.equal(await show(7), true);
  assert.equal(scripts.length, 1);
  const { script } = scripts[0];
  assert.match(script, /^tell application "Safari"\n {2}set w to window id 7\n/);
  assert.doesNotMatch(script, /front window/, "it must not name whichever window is in front");
  assert.match(script, /if \(do JavaScript "\(function\(\)\{try\{return \(window\.name==='MCP_sess0001_abc_def'\|\|window\.__mcpTabMarker==='MCP_sess0001_abc_def'\)\?'1':'0'\}catch\(e\)\{return '0'\}\}\)\(\)" in tab i of w\) is "1" then\n\s+tell w to set current tab to tab i\n/);
  assert.equal(scripts[0].opts?.noFocusGuard, undefined, "the focus guard must stay on");
});

test("showSessionTab answers false when no tab carries the marker, and runs nothing without a window or a marker", async () => {
  assert.equal(await loadShow("MCP_sess0001_abc_def", "0").show(7), false);
  for (const [marker, windowId] of [[null, 7], ["MCP_sess0001_abc_def", 0], ["MCP_sess0001_abc_def", "front window"], ["MCP_sess0001_abc_def", undefined]]) {
    const { show, scripts } = loadShow(marker);
    assert.equal(await show(windowId), false);
    assert.deepEqual(scripts, []);
  }
});

test("safari_new_tab's result keeps the window id the overlay needs", () => {
  const sanitize = compile(fnSource(INDEX, "_sanitizeTabResult"), "_sanitizeTabResult", {
    _safeUrlForOutput: (url) => url, _receiptToken: () => "", _noteReceiptOrigin() {},
  });
  assert.deepEqual(sanitize(JSON.stringify({ title: "Docs", url: "https://docs.example/", tabIndex: 2, windowId: 7 })),
    { tabIndex: 2, windowId: 7, title: "Docs", safeUrl: "https://docs.example/" });
  assert.equal(sanitize({ tabIndex: 2, windowId: "7; do shell script" }).windowId, undefined);
});

// ---------- outside the page: the Resume dialog and the menu bar Stop ----------

test("confirmResume: only the dialog's Resume button releases; Keep stopped, Esc, no answer and a dialog that fails keep the Stop", async () => {
  const seen = [];
  const run = (stdout, fail) => async (file, args, opts) => { seen.push({ file, args, opts }); if (fail) throw fail; return { stdout }; };
  assert.equal(await safari.confirmResume(run("button returned:Resume, gave up:false\n"), "bank.example"), true);
  assert.equal(await safari.confirmResume(run("button returned:Keep stopped, gave up:false\n")), false);
  assert.equal(await safari.confirmResume(run("button returned:, gave up:true\n")), false, "no answer within 45 s");
  assert.equal(await safari.confirmResume(run("", new Error("execution error: User canceled. (-128)"))), false, "the cancel button, or Esc");
  assert.equal(await safari.confirmResume(run("", new Error("No user interaction allowed. (-1713)"))), false, "no dialog could be shown");
  const { file, args, opts } = seen[0];
  assert.equal(file, "/usr/bin/osascript", "its own osascript process, by its full path");
  const script = args.filter((_, i) => args[i - 1] === "-e").join("\n");
  assert.match(script, /display dialog/);
  assert.match(script, /default button "Keep stopped" cancel button "Keep stopped"/, "Return and Esc keep the Stop");
  assert.match(script, /giving up after 45/);
  assert.ok(opts.timeout > 45000 && opts.timeout <= 60000, "within the 60 s an MCP client may give a call");
});

test("confirmResume names the agent and the tab's host, as arguments, never in the script, and the server's exit closes the dialog", async () => {
  const before = process.env.DAYLIGHT_AGENT_NAME;
  process.env.DAYLIGHT_AGENT_NAME = 'Claude "x" & return';
  try {
    let got = null;
    await safari.confirmResume(async (file, args) => { got = args; return { stdout: "button returned:Resume, gave up:false" }; }, 'evil.example" & (do shell script "id")');
    const script = got.filter((_, i) => got[i - 1] === "-e").join("\n"), text = got.at(-1);
    assert.equal(got.at(-2), "end run", "the text comes after the script, as its argument");
    assert.match(script, /^on run argv\nactivate\ndisplay dialog \(item 1 of argv\)/);
    assert.ok(text.startsWith('Let “Claude "x" & return” continue on evil.example" & (do shell script "id")?\n\nResume was pressed on the page.'), text);
    assert.ok(!script.includes("Claude") && !script.includes("evil.example"), "agent and host stay out of the script");
    // no name and no host: still a sentence
    process.env.DAYLIGHT_AGENT_NAME = "";
    await safari.confirmResume(async (file, args) => { got = args; return { stdout: "" }; });
    assert.match(got.at(-1), /^Let the agent continue in Safari\?\n\nResume was pressed on the page\./);
    // the name as the pill and the menu bar item show it: trimmed, cut at 24 characters (not 24 UTF-16 units)
    for (const [name, shown] of [["  Research bot  ", "Research bot"], ["🙂".repeat(30), "🙂".repeat(24)]]) {
      process.env.DAYLIGHT_AGENT_NAME = name;
      await safari.confirmResume(async (file, args) => { got = args; return { stdout: "" }; });
      assert.ok(got.at(-1).startsWith(`Let “${shown}” continue in Safari?`), got.at(-1));
    }
  } finally {
    if (before === undefined) delete process.env.DAYLIGHT_AGENT_NAME; else process.env.DAYLIGHT_AGENT_NAME = before;
  }
  // the server goes away while the dialog is up: the dialog goes too
  const killed = [];
  let answer;
  const pending = Object.assign(new Promise((r) => { answer = r; }), { child: { kill: (sig) => killed.push(sig) } });
  const asked = safari.confirmResume(() => pending, "a.example");
  safari.cleanupHelper();
  assert.deepEqual(killed, ["SIGTERM"]);
  answer({ stdout: "" });
  assert.equal(await asked, false);
});

// safari.js's menu bar glue with a stand-in spawn: what it writes to the item, what it reads from it
function menuGlue(env) {
  const src = SAFARI.slice(SAFARI.indexOf("let _menu = "), SAFARI.indexOf("// A Resume pressed on the page"));
  const spawned = [], killed = [];
  const spawn = (file, args, opts) => {
    const p = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stdin: Object.assign(new EventEmitter(), { sent: "", write(t) { this.sent += t; } }) });
    spawned.push({ file, args, opts, p });
    return p;
  };
  const dialogs = new Set([{ kill: (sig) => killed.push(sig) }]);
  const api = new Function("spawn", "join", "__dirname", "process", "_dialogs",
    `let _stopButtonProc = null;\n${src.replace(/^export /gm, "")}\nreturn { stopButton, menuClicks, setHeld, endSession };`)(spawn, (...a) => a.join("/"), "/pkg", { env }, dialogs);
  return { ...api, spawned, killed };
}

test("the menu bar item: started once (not with DAYLIGHT_NO_HELPER), its Stop and Resume clicks counted in order, Resume offered only while every session that acts is held, and a Resume click closes an open dialog", () => {
  const off = menuGlue({ DAYLIGHT_NO_HELPER: "1" });
  off.stopButton();
  assert.equal(off.spawned.length, 0);
  const on = menuGlue({ DAYLIGHT_AGENT_NAME: "  Research bot  " });
  on.stopButton();
  on.stopButton();
  assert.equal(on.spawned.length, 1, "one menu bar item per server");
  assert.deepEqual([on.spawned[0].file, on.spawned[0].args], ["/pkg/daylight-helper", ["--stop-button"]]);
  assert.equal(on.spawned[0].opts.env.DAYLIGHT_AGENT_NAME, "Research bot", "the name as the pill and the dialog show it");
  const { stdin, stdout } = on.spawned[0].p;
  assert.equal(stdin.sent, "show\n");
  // HTTP mode, two sessions act: the item offers Resume only while both are held, so the one that runs keeps its Stop
  on.setHeld("A", false); on.setHeld("B", false); on.setHeld("A", true);
  assert.equal(stdin.sent, "show\n", "B still runs");
  on.setHeld("B", true);
  assert.equal(stdin.sent, "show\nstopped\n");
  on.setHeld("A", false);
  assert.equal(stdin.sent, "show\nstopped\nrunning\n");
  // a Stop click (split across chunks) holds every session that acts: the item turned to stopped on that click itself
  for (const chunk of ["st", "op\n"]) stdout.emit("data", Buffer.from(chunk));
  assert.deepEqual(on.menuClicks(), { n: 1, last: "stop", stopped: true });
  on.setHeld("A", true);
  assert.equal(stdin.sent, "show\nstopped\nrunning\n");
  // a Resume click lets every session go and closes the dialog
  for (const chunk of ["res", "ume\n", "noise\n"]) stdout.emit("data", Buffer.from(chunk));
  assert.deepEqual(on.menuClicks(), { n: 2, last: "resume", stopped: false });
  assert.deepEqual(on.killed, ["SIGTERM"], "a Resume in the menu bar answers the dialog still open");
  on.setHeld("A", false);
  assert.equal(stdin.sent, "show\nstopped\nrunning\n", "A was let go by the Resume click already");
  // a session that ended counts no more
  on.setHeld("A", true);
  assert.equal(stdin.sent, "show\nstopped\nrunning\n", "B runs");
  on.endSession("B");
  assert.equal(stdin.sent, "show\nstopped\nrunning\nstopped\n");
  // with every session ended, a hold its Stop did not make goes with them (a page's Stop belongs to its session)
  on.endSession("A");
  assert.equal(stdin.sent, "show\nstopped\nrunning\nstopped\nrunning\n");
  // and a Stop click then sticks, for the session that comes next
  stdout.emit("data", Buffer.from("stop\n"));
  on.endSession("Z");
  assert.equal(stdin.sent, "show\nstopped\nrunning\nstopped\nrunning\n", "nothing turned it back");
  assert.deepEqual(on.menuClicks(), { n: 3, last: "stop", stopped: true });
});

test("L21: the menu bar item is started again at the next page action when its process went away, reading stopped if it did", () => {
  const g = menuGlue({});
  g.stopButton();
  g.setHeld("A", true);
  assert.equal(g.spawned[0].p.stdin.sent, "show\nstopped\n");
  g.spawned[0].p.emit("exit", null, "SIGKILL");
  g.stopButton();
  assert.equal(g.spawned.length, 2, "a new item");
  assert.equal(g.spawned[1].p.stdin.sent, "stopped\nshow\n", "it reads stopped, with its Resume menu, as the old one did");
  g.spawned[1].p.stdout.emit("data", Buffer.from("resume\n"));
  assert.deepEqual(g.menuClicks(), { n: 1, last: "resume", stopped: false }, "its clicks count");
  // a late event of the old process changes nothing
  g.spawned[0].p.emit("exit", 0);
  g.stopButton();
  assert.equal(g.spawned.length, 2);
});

test("sessionTabHost reads the host from Safari's URL of the session's own tab, never from the page", async () => {
  const scripts = [];
  const load = (resolved, url) => compile(fnSource(SAFARI, "sessionTabHost"), "sessionTabHost", {
    refreshTargetWindow: async () => {},
    _resolveSessionTab: async () => resolved,
    getTargetWindowRef: () => "window id 3",
    osascriptFast: async (script) => { scripts.push(script); return url; },
  });
  assert.equal(await load({ idx: 2, win: "window id 7" }, "https://bank.example:8443/account?x=1\n")(), "bank.example:8443");
  assert.deepEqual(scripts, ['tell application "Safari" to return URL of tab 2 of window id 7']);
  assert.equal(await load({ idx: 4, win: null }, "about:blank")(), "");
  assert.equal(scripts.at(-1), 'tell application "Safari" to return URL of tab 4 of window id 3');
  assert.equal(await load({ idx: null, win: null }, "https://x.example/")(), "", "no proven tab, no host");
  assert.equal(scripts.length, 2);
});
