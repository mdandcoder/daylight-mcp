#!/usr/bin/env node
/**
 * Native key input reaches the window's SELECTED tab, so every native key path has to run with the
 * session's tab selected (_withTargetTabFronted) and measure the session's window. The fill() and
 * type_text() fallbacks called _nativeTypeKeys outside that section: the geometry measured 'front
 * window', _assertKeysReachWindow compared that window with itself, and the keys went to whatever tab
 * the user had selected, in whichever window was in front.
 *
 * Also safari_replace_editor's Monaco fallback: it posted Cmd+A and a clipboard Cmd+V to a background
 * window (which macOS 26 does not process) and reported success without reading the editor back.
 *
 * safari.js is compiled here with a fake Safari (two windows) and a stub helper; nothing reaches the
 * real browser.
 *
 * Run:  node --test test/native-keys-fronted.test.mjs
 */
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { escJsSingleQuote } from "../injected-escape.js";

const src = readFileSync(new URL("../safari.js", import.meta.url), "utf8");
function between(start, end) {
  const from = src.indexOf(start);
  const to = src.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, `could not extract ${start}`);
  return src.slice(from, to);
}
const fnSource = (start) => {
  const from = src.indexOf(start);
  assert.ok(from >= 0, `could not extract ${start}`);
  return src.slice(from, src.indexOf("\n}\n", from) + 2);
};
const parts = [
  between("const NATIVE_TAB_SETTLE_MS", "\n// Atomic tab-identity guard"),
  between("async function _getSafariWindowGeometry()", "\n// ========== NATIVE-EVENT TAB GUARD"),
  between("async function _assertKeysReachWindow(", "\n// ========== EDITOR SUPPORT"),
  between("function _helperNativeKeyboard(", "\nasync function _helperNativeKeyboardRaw("),
  fnSource("export async function replaceEditorContent("),
  fnSource("export async function pressKey("),
].join("\n").replace(/^export /gm, "");

// The user's window 3, and window 7 where the session's tab is tab 2 next to the user's tab 1.
const SESSION_WIN = 7, USER_WIN = 3, SESSION_TAB = 2, USER_TAB = 1;

// sess: an AsyncLocalStorage naming the session that calls ("B": session B, whose tab is tab 3 of the same window).
function load({ front = SESSION_WIN, runJS, sess = null }) {
  const safari = { front, selected: { [USER_WIN]: 1, [SESSION_WIN]: USER_TAB } };
  const sent = []; // what reached the helper, with the tab selected in the session's window at that moment
  const at = () => safari.selected[SESSION_WIN];
  const osascriptFast = async (script) => {
    let m;
    if ((m = /^tell application "Safari" to tell window id (\d+) to return \(index of current tab\) as text$/.exec(script))) return String(safari.selected[m[1]]);
    if ((m = /^tell application "Safari" to tell window id (\d+) to set current tab to tab (\d+)$/.exec(script))) { safari.selected[m[1]] = Number(m[2]); return ""; }
    if (script === 'tell application "Safari" to return (id of front window) as text') return String(safari.front);
    if ((m = /set b to bounds of (window id (\d+)|front window)\n/.exec(script))) return `0, 25, 1200, 800, ${m[2] || safari.front}`;
    throw new Error(`the fake Safari does not answer:\n${script}`);
  };
  const helper = {
    stdin: {
      writable: true,
      write(line) {
        const cmd = JSON.parse(line);
        sent.push({ cmd, selected: at() });
        queue.shift()(JSON.stringify({ result: "ok" }));
      },
    },
  };
  const queue = [];
  const clipboard = () => { throw new Error("the clipboard was used"); };
  const deps = {
    _st: () => ({ hasOwnedTab: true, activeTabIndex: sess?.getStore() === "B" ? 3 : SESSION_TAB }),
    _resolveSessionTab: async () => ({ idx: sess?.getStore() === "B" ? 3 : SESSION_TAB, win: `window id ${SESSION_WIN}` }),
    getTargetWindowRef: () => "front window",
    refreshTargetWindow: async () => {},
    osascriptFast,
    runJS: async (js) => (/outerHeight - window\.innerHeight/.test(js) ? "90" : runJS(js)),
    assertScreenUnlocked: async () => {},
    PAGE_FIELD_JS: "",
    escJsSingleQuote,
    refSelector: (ref) => ref,
    _withHelperLock: (make) => make(),
    _helperProc: helper,
    startHelper() {},
    _helperQueue: queue,
    _helperLine: (cmd) => JSON.stringify(cmd) + "\n",
    _replaceHelperCb() {},
    _dropHelperCb() {},
    _helperNativeKeyboardRaw: async (keyCode, flags, windowId) => { sent.push({ cmd: { keyboard: { keyCode, flags, windowId } }, selected: at() }); return "ok"; },
    _acquireClipboardLock: clipboard, _saveClipboard: clipboard, _pbcopy: clipboard, _restoreClipboard: clipboard,
    // the settle waits (120 ms, 100 ms) need no real time here
    setTimeout: (fn) => setImmediate(fn),
    clearTimeout: (t) => clearImmediate(t),
    console: { error() {} },
    AsyncLocalStorage,
  };
  const api = new Function(...Object.keys(deps), `${parts}\nreturn { typeText, replaceEditorContent, pressKey, _withTargetTabFronted };`)(...Object.values(deps));
  return { ...api, safari, sent };
}

// type_text's two ways into native keys: a cross-origin frame has the focus, or the page's own insert failed.
const PATHS = [
  ["into a cross-origin frame", (js) => (/document\.activeElement \? document\.activeElement\.tagName/.test(js) ? "IFRAME" : "")],
  ["after the page could not insert the text", (js) => (/return 'Could not type'/.test(js) ? "Could not type" : "")],
];

for (const [how, runJS] of PATHS) {
  test(`type_text's native keys ${how} go to the session's tab, and the user's tab is selected again after`, async () => {
    const s = load({ runJS });
    assert.match(await s.typeText({ text: "hello" }), /^Typed 5 chars \(native keys\)/);
    const typed = s.sent.filter((x) => x.cmd.typeText);
    assert.equal(typed.length, 1);
    assert.equal(typed[0].cmd.typeText.windowId, SESSION_WIN, "the keys were aimed at another window");
    assert.equal(typed[0].selected, SESSION_TAB, "the keys went to the tab the user had selected");
    assert.equal(s.safari.selected[SESSION_WIN], USER_TAB, "the user's tab was not selected again");
  });

  test(`type_text's native keys ${how} are refused while another Safari window is in front`, async () => {
    const s = load({ front: USER_WIN, runJS });
    await assert.rejects(s.typeText({ text: "hello" }), /Not typed: Safari's keyboard focus is in another Safari window \(#3\) in front of the agent's \(#7\)/);
    assert.deepEqual(s.sent, [], "keys reached the helper");
    assert.equal(s.safari.selected[SESSION_WIN], USER_TAB);
  });
}

// HTTP mode: one process serves sessions A and B, whose tabs sit in the same window (A's tab 2, B's tab 3).
// The depth counter was process-wide: B's keys, sent while A's step held the window, skipped selecting B's tab
// and went to A's.
test("two sessions' native steps take turns: B's keys reach B's tab, also while A's step is still running", async () => {
  const sess = new AsyncLocalStorage();
  const s = load({ runJS: PATHS[0][1], sess });
  let duringA = null;
  const a = sess.run("A", () => s._withTargetTabFronted(async () => { await new Promise((r) => setTimeout(r, 30)); duringA = s.safari.selected[SESSION_WIN]; return "A done"; }));
  await new Promise((r) => setTimeout(r, 5));
  const b = await sess.run("B", () => s.typeText({ text: "for B" }));
  assert.equal(await a, "A done");
  assert.equal(duringA, SESSION_TAB, "A's tab stayed selected for the whole of A's step");
  const typed = s.sent.filter((x) => x.cmd.typeText);
  assert.equal(typed.length, 1);
  assert.equal(typed[0].selected, 3, "B's keys went to the tab selected for A");
  assert.match(b, /^Typed 5 chars \(native keys\)/);
  assert.equal(s.safari.selected[SESSION_WIN], USER_TAB, "the user's tab is selected again");
});

// safari_press_key's Cmd+V into a cross-origin frame is a native key too.
test("press_key's Cmd+V into a cross-origin frame goes to the session's tab, and is refused with another window in front", async () => {
  const s = load({ runJS: PATHS[0][1] });
  assert.match(await s.pressKey({ key: "v", modifiers: ["cmd"] }), /^Pressed: cmd\+v \(CGEvent Cmd\+V into iframe/);
  assert.deepEqual(s.sent, [{ cmd: { keyboard: { keyCode: 9, flags: ["cmd"], windowId: SESSION_WIN } }, selected: SESSION_TAB }]);
  assert.equal(s.safari.selected[SESSION_WIN], USER_TAB);

  const behind = load({ front: USER_WIN, runJS: PATHS[0][1] });
  await assert.rejects(behind.pressKey({ key: "v", modifiers: ["cmd"] }), /Not pressed: Safari's keyboard focus is in another Safari window \(#3\)/);
  assert.deepEqual(behind.sent, []);
});

// ---------- safari_replace_editor, Monaco behind a React wrapper whose onChange is a no-op ----------

const PREFLIGHT = JSON.stringify({ kind: "monaco", domOk: true, reactSynced: false, reactGuarded: true, hasWrapper: true, editable: true, hasTextarea: true, models: 1 });
function monacoPage(readBack) {
  const asked = [];
  const runJS = (js) => {
    if (/kind:'not-monaco'/.test(js)) return PREFLIGHT;
    if (/__mcpEditorHook/.test(js)) return "hook-installed";
    if (/textarea\.inputarea'\);if\(t\)\{t\.focus\(\)/.test(js)) return "focused";
    if (/getValue\(\)/.test(js)) { asked.push(js); return readBack; }
    if (/CodeMirror6/.test(js)) return "Monaco(model): replaced 2 lines";
    throw new Error(`unexpected page script: ${js.slice(0, 120)}`);
  };
  return { runJS, asked };
}
const CODE = "const a = 1;\nconst b = 'x';";

test("the Monaco fallback selects all and types in the session's tab, and says so only once the model reads back the text", async () => {
  const page = monacoPage("1");
  const s = load({ runJS: page.runJS });
  assert.equal(await s.replaceEditorContent({ text: CODE }), "Monaco(native-keys): replaced 2 lines");
  assert.deepEqual(s.sent.map((x) => [Object.keys(x.cmd)[0], x.selected]), [["keyboard", SESSION_TAB], ["typeText", SESSION_TAB]]);
  assert.deepEqual(s.sent[0].cmd.keyboard, { keyCode: 0, flags: ["cmd"], windowId: SESSION_WIN }, "select-all is Cmd+A to the session's window");
  assert.equal(s.sent[1].cmd.typeText.text, CODE);
  assert.equal(page.asked.length, 1, "the model was not read back");
  assert.ok(page.asked[0].includes(`'${escJsSingleQuote(CODE)}'`), "the read-back compares with another text");
  assert.equal(s.safari.selected[SESSION_WIN], USER_TAB);
});

test("a Monaco model that reads back different text falls through to the next strategy", async () => {
  const page = monacoPage("0");
  const s = load({ runJS: page.runJS });
  assert.equal(await s.replaceEditorContent({ text: CODE }), "Monaco(model): replaced 2 lines");
  assert.equal(page.asked.length, 1);
});

test("with another Safari window in front the Monaco fallback sends no key and falls through", async () => {
  const page = monacoPage("1");
  const s = load({ front: USER_WIN, runJS: page.runJS });
  assert.equal(await s.replaceEditorContent({ text: CODE }), "Monaco(model): replaced 2 lines");
  assert.deepEqual(s.sent, []);
  assert.equal(page.asked.length, 0);
});
