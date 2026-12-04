// Shared by the overlay tests (not a test file itself): a page under jsdom, runJS's preparation of page
// code, a fake MCP server and Safari module around visual-cursor.mjs, and the user's hand (a trusted click on
// the overlay's Stop / Resume button, a trusted Esc), which page code cannot produce.
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { JSDOM } from "jsdom";

// jsdom's internals, the only way to make a trusted event (a path built at run time, so the type check
// does not pull jsdom's generated files in)
const internal = ((require) => (path) => require("jsdom/lib/" + path))(createRequire(import.meta.url));
const { fireAnEvent } = internal("jsdom/living/helpers/events.js");
const idl = internal("generated/idl/utils.js");
const MouseEventIdl = internal("generated/idl/MouseEvent.js");
const KeyboardEventIdl = internal("generated/idl/KeyboardEvent.js");

// What runJS (safari.js) does to page code before AppleScript: comment-only lines dropped (only a real
// newline starts a line), one line. Its \\ and \" escaping is undone by AppleScript itself.
export const flat = (js) => js.replace(/(^|\n)[ \t]*\/\/[^\n]*/g, "$1").replace(/\n/g, " ").replace(/\r/g, "").replace(/\t/g, " ");
// the stripper runJS had before, which took U+2028 / U+2029 for line starts
export const flatOld = (js) => js.replace(/^\s*\/\/[^\n]*$/gm, "").replace(/\n/g, " ").replace(/\r/g, "").replace(/\t/g, " ");

// A page. jsdom has no layout: every element gets the same box, so it counts as visible, and
// elementFromPoint answers the body. Read from layout (offsets 0 within a box at 10, 10), it is that box too.
// `before` runs as the page's own script, before any cue.
export function page(html, { url = "https://site.example/", before = "" } = {}) {
  const W = new JSDOM(`<!doctype html><body>${html}</body>`, { url, runScripts: "outside-only", pretendToBeVisual: true }).window;
  W.Element.prototype.getBoundingClientRect = function () { return { left: 10, top: 10, right: 110, bottom: 50, width: 100, height: 40, x: 10, y: 10 }; };
  W.Element.prototype.getClientRects = function () { return [this.getBoundingClientRect()]; };
  for (const [name, v] of Object.entries({ offsetLeft: 0, offsetTop: 0, offsetWidth: 100, offsetHeight: 40 })) Object.defineProperty(W.HTMLElement.prototype, name, { configurable: true, get: () => v });
  Object.defineProperty(W.HTMLElement.prototype, "innerText", { configurable: true, get() { return this.textContent; } });
  W.document.elementFromPoint = () => W.document.body;
  if (before) W.eval(before);
  return W;
}

// The user's own Resume presses (press() on a "▶ Resume" button) not yet confirmed in the macOS dialog.
let resumesPressed = 0;

// install() around a fake server and Safari module. tab(): the window page code runs in now. state.owned:
// whether the session has a tab of its own. In the macOS dialog that confirms a Resume, the user answers
// Resume only after pressing Resume themselves (calls.confirms counts the dialogs); `safari` replaces any
// of these. Returns the wrapped tools, every script sent to the page, what the overlay asked of the Safari
// module, and close(): the session ends (the MCP SDK's server.onclose).
export function rig(install, { tab, state = { owned: true }, safari = {} }) {
  // a press made for an earlier rig never answers this one's dialog
  resumesPressed = 0;
  const tools = {}, scripts = [], calls = { helpers: 0, shown: [], globalGate: 0, confirms: 0 };
  const server = { server: {}, tool(name, ...rest) { tools[name] = rest[rest.length - 1]; } };
  install(server, {
    runJSQuick: async (js) => { scripts.push(js); return tab().eval(flat(js)); },
    hasOwnedTab: () => state.owned,
    isActiveTabAdopted: () => false,
    ensureHelpers: async () => { calls.helpers++; },
    showSessionTab: async (id) => { calls.shown.push(id); return true; },
    setRunScriptStepGate: () => { calls.globalGate++; },
    confirmResume: async () => { calls.confirms++; if (!resumesPressed) return false; resumesPressed--; return true; },
    ...safari,
  });
  // registers a tool the way index.js does: (name, description, zod shape, handler)
  const add = (name, handler, shape = { selector: { safeParse() {} } }) => server.tool(name, name, shape, handler);
  return { tools, scripts, calls, add, close: () => server.server.onclose?.() };
}

export const text = (t) => ({ content: [{ type: "text", text: t }] });

// The menu bar item: safari.js's own glue (stopButton, menuClicks, setHeld, endSession) around a stand-in for
// `daylight-helper --stop-button` (daylight-helper.swift's StopButton), so nothing is spawned. "stopped" and
// "running" set what the stand-in reads. click(): a click on the item, which prints "stop" and reads stopped;
// while stopped it only opens the item's menu ("", nothing printed). choose(): that menu's "▶ Resume agent",
// there only while stopped, which prints "resume" and turns it back. exit(): the item's process goes away.
const SAFARI = readFileSync(new URL("../safari.js", import.meta.url), "utf8");
export function menuBar() {
  const glue = SAFARI.slice(SAFARI.indexOf("let _menu = "), SAFARI.indexOf("// A Resume pressed on the page"));
  const item = { stopped: false, spawned: 0, sent: "" };
  let proc = null;
  const spawn = () => {
    item.spawned++;
    const stdin = Object.assign(new EventEmitter(), { write(t) {
      item.sent += t;
      for (const l of String(t).split("\n")) { if (l === "stopped") item.stopped = true; if (l === "running") item.stopped = false; }
    } });
    return (proc = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stdin, kill() {} }));
  };
  const safari = new Function("spawn", "join", "__dirname", "process", "_dialogs",
    `let _stopButtonProc = null;\n${glue.replace(/^export /gm, "")}\nreturn { stopButton, menuClicks, setHeld, endSession };`)(spawn, (...a) => a.join("/"), "/pkg", { env: {} }, new Set());
  const say = (stopped, said) => {
    if (item.stopped === stopped) return "";
    item.stopped = stopped;
    proc.stdout.emit("data", Buffer.from(said + "\n"));
    return said;
  };
  return { safari, item, click: () => say(true, "stop"), choose: () => say(false, "resume"),
    title: () => (item.stopped ? "■ Agent stopped" : "■ Stop agent"), exit: () => proc.emit("exit", 0) };
}

// The overlay's closed shadow root, reached the way only a test can (jsdom's internals).
export const shadowOf = (W) => idl.wrapperForImpl(idl.implForWrapper(W.document.getElementById("__agentOverlay"))._shadowRoot);
// The user clicks the Stop / Resume button: a trusted click. detail: the click count a browser gives it (2 for the
// second click of a double click, which is not a Resume the user meant).
export function press(W, { detail = 1 } = {}) {
  const btn = [...shadowOf(W).querySelectorAll("span")].find((e) => /^(■ Stop|▶ Resume)$/.test(e.textContent));
  if (btn.textContent === "▶ Resume" && detail === 1) resumesPressed++;
  fireAnEvent("click", idl.implForWrapper(btn), MouseEventIdl, { bubbles: true, cancelable: true, composed: true, detail });
}
// The user presses Esc in the page: a trusted keydown.
export function pressEsc(W) {
  fireAnEvent("keydown", idl.implForWrapper(W.document.body), KeyboardEventIdl, { key: "Escape", bubbles: true, cancelable: true, composed: true });
}
export const pillText = (W) => [...shadowOf(W).querySelectorAll("span")].map((e) => e.textContent).join(" | ");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
