// A page that cannot run scripts (alert()/confirm() open, or a long task) must not get clicks later that the
// caller already gave up on. Drives the helper directly, the way safari.js does: one script per request with
// the caller's `timeoutMs`, page JavaScript behind safari.js's stale guard. Background tab of the front window,
// marked MCP_stall_test, closed at the end. Serve e2e/pages on 8792 first.
// node e2e/stall-test.cjs [helper path]   default: DAYLIGHT_HELPER, else the daylight-helper next to the server
// entry (this checkout's, or DAYLIGHT_SERVER's)
const { spawn, execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const SERVER = process.env.DAYLIGHT_SERVER ? fs.realpathSync(process.env.DAYLIGHT_SERVER) : path.join(__dirname, "..", "index.js");
const HELPER = process.argv[2] || process.env.DAYLIGHT_HELPER || path.join(path.dirname(SERVER), "daylight-helper");
fs.accessSync(HELPER, fs.constants.X_OK); // before any tab is opened
const URL0 = "http://127.0.0.1:8792/alert.html?stall";
const osa = (...lines) => execFileSync("osascript", lines.flatMap((l) => ["-e", l]), { encoding: "utf8" }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = osa('tell application "Safari"', "set w to front window", `set t to make new tab at end of tabs of w with properties {URL:"${URL0}"}`, "return id of w", "end tell");
const where = () => {
  const n = Number(osa('tell application "Safari"', `set w to window id ${W}`, "repeat with i from 1 to count of tabs of w",
    `if (URL of tab i of w) is "${URL0}" then return i`, "end repeat", "return 0", "end tell"));
  if (!n) throw new Error("test tab gone");
  return n;
};
const close = () => { try { osa('tell application "Safari"', `set w to window id ${W}`, "repeat with t in (tabs of w)",
  `if (URL of t) is "${URL0}" then if (do JavaScript "window.name" in t) is "MCP_stall_test" then close t`, "end repeat", "end tell"); } catch { /* tab already gone */ } };
const h = spawn(HELPER, [], { stdio: ["pipe", "pipe", "ignore"] });
let buf = "", seq = 0;
const replies = {};
h.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { try { const m = JSON.parse(buf.slice(0, i)); replies[m.id] = { ...m, at: Date.now() }; } catch { /* not a reply line */ } buf = buf.slice(i + 1); } });
const MARK = "if(window.name!=='MCP_stall_test'){throw new Error('WRONG_TAB')};";
const guard = (ms) => `if(Date.now()>${Date.now() + ms}){throw new Error('MCP_STALE')};`;
const send = (js, ms) => { const id = "q" + ++seq; h.stdin.write(JSON.stringify({ id, timeoutMs: ms,
  script: `tell application "Safari" to do JavaScript "${(guard(ms) + MARK + js).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}" in tab ${where()} of window id ${W}` }) + "\n"); return id; };
(async () => {
  try {
    await sleep(1500);
    osa('tell application "Safari"', `do JavaScript "window.name='MCP_stall_test';1" in tab ${where()} of window id ${W}`, "end tell");
    const t0 = Date.now();
    send("setTimeout(function(){var t=Date.now()+6000;while(Date.now()<t){}},50);1", 3000); // the page stops answering for 6 s
    await sleep(400);
    const a = send("document.getElementById('inc').click();'A'", 2000); // reaches the page, which runs it only at ~6 s
    const b = send("document.getElementById('inc').click();'B'", 3000); // still queued in the helper when its caller gives up
    const c = send("document.getElementById('inc').click();'C'", 15000); // its caller is still waiting when the page answers
    await sleep(9000);
    const n = osa('tell application "Safari"', `return do JavaScript "String(window.__n)" in tab ${where()} of window id ${W}`, "end tell");
    const r = (id) => (replies[id] ? ((replies[id].at - t0) / 1000).toFixed(1) + "s " + (replies[id].error || replies[id].result) : "no reply");
    console.log("A:", r(a)); console.log("B:", r(b)); console.log("C:", r(c));
    const ok = n === "1" && replies[a]?.error && replies[b]?.error && replies[c]?.result === "C";
    console.log((ok ? "PASS" : "FAIL") + " clicks the page received: " + n + " (only C's caller was still waiting, so 1 is right)");
    process.exitCode = ok ? 0 : 1;
  } finally { close(); h.stdin.end(); }
})();
