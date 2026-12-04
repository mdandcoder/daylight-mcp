// Native keys through the real Daylight server (macOS 26: Safari in the background, the user's app in
// front). Opens its own Safari window (marked MCP_), closes it at the end. Serve e2e/pages on 8792.
// Checks: a native key and native typing (accented letters, emoji, a line break) reach the focused field of
// the agent's tab without bringing Safari forward; with nothing focused and no target, native typing refuses
// instead of sending keys to the page; with another Safari window in front, the agent's tab
// does not get native keys, and neither does that window (refused); a JS double click
// fires dblclick; a native click is refused unless that Safari window is on top at the point.
const { spawn, execFileSync } = require("child_process");
const path = require("path");
// This checkout's server, or an installed copy (DAYLIGHT_SERVER=/path/to/daylight-mcp/index.js).
const SERVER = process.env.DAYLIGHT_SERVER || path.join(__dirname, "..", "index.js");
const osa = (...l) => execFileSync("osascript", l.flatMap((x) => ["-e", x]), { encoding: "utf8" }).trim();
const URL0 = "http://127.0.0.1:8792/alert.html?native";
const TEXT = "Café résumé, jalapeño, über, Straße 😀";
const ownWindow = (tag) => osa('tell application "Safari"', 'make new document with properties {URL:"about:blank"}', "delay 0.5", "set w to front window",
  `do JavaScript "window.name='MCP_${tag}';1" in current tab of w`, "return id of w", "end tell");
const closeOwn = (w) => { try { osa('tell application "Safari"', `set w to window id ${w}`, "set ok to true", "repeat with t in (tabs of w)",
  'if not ((do JavaScript "window.name" in t) starts with "MCP_") then set ok to false', "end repeat", "if ok then close w", "end tell"); } catch { /* window already gone */ } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = ownWindow("native_blank");
let W2 = null;
// The checks expect the server's defaults, so none of the caller's settings reach it (with SAFARI_PROFILE
// it would not even start; with DAYLIGHT_SHOW_TAB=0 the agent's tab would stay behind the blank one).
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(DAYLIGHT_|SAFARI_MCP_|MCP_|SAFARI_PROFILE$)/.test(k)));
const p = spawn(process.execPath, [SERVER], { stdio: ["pipe", "pipe", "pipe"], env });
let errTail = "";
p.stderr.on("data", (d) => { errTail = (errTail + d).slice(-1500); });
let id = 1, buf = ""; const pending = {};
const send = (o) => p.stdin.write(JSON.stringify(o) + "\n");
const call = (m, params) => new Promise((r) => { const i = ++id; pending[i] = r; send({ jsonrpc: "2.0", id: i, method: m, params }); });
p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); if (pending[m.id]) { pending[m.id](m); delete pending[m.id]; } } catch { /* not a reply line */ } } });
const tool = async (name, args) => { const r = await call("tools/call", { name, arguments: args }); return { err: !!(r.error || r.result?.isError), text: (r.result?.content || []).map((c) => c.text || "").join(" ") || JSON.stringify(r.error) }; };
// page JavaScript (single quotes only) in the agent's tab, which sits in our own window
const inTab = (js) => osa('tell application "Safari"', `set w to window id ${W}`, "repeat with t in (tabs of w)", `if (URL of t) starts with "${URL0}" then return do JavaScript "${js}" in t`, "end repeat", "end tell");
const state = () => JSON.parse(inTab("JSON.stringify({txt:document.getElementById('txt').value,ta:document.getElementById('ta').value,kd:+document.getElementById('kd').textContent,dn:document.getElementById('dn').textContent,n:window.__n})"));
let pass = 0, fail = 0;
const check = (name, ok, detail) => { ok ? pass++ : fail++; console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : "  " + JSON.stringify(detail).slice(0, 300))); };
// Whatever happens: close our own windows (only while every tab in them carries an MCP_ marker) and stop the server.
const done = (code) => {
  if (W2) closeOwn(W2);
  closeOwn(W);
  console.log(`${pass}/${pass + fail} passed`);
  p.kill(); process.exit(code);
};
p.on("exit", (code) => { fail++; console.log(`FAIL the server exited early (code ${code})\n${errTail}`); done(4); });
setTimeout(() => { fail++; console.log("FAIL timeout"); done(3); }, 120000);
(async () => {
  try {
    await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    await tool("safari_new_tab", { url: URL0 });
    await sleep(1200);
    const front = osa('tell application "System Events" to return name of first process whose frontmost is true');
    await tool("safari_click", { selector: "#txt" });
    let r = await tool("safari_native_keyboard", { key: "a" });
    await sleep(300);
    let s = state();
    check(`native key reaches the focused field with ${front} in front`, !r.err && s.txt === "a" && s.kd >= 1, { r, s });
    r = await tool("safari_native_type", { selector: "#txt", value: TEXT });
    await sleep(300);
    s = state();
    check("native typing: accented letters and emoji", !r.err && /^Typed/.test(r.text) && s.txt === "a" + TEXT, { r, s });
    r = await tool("safari_native_type", { selector: "#ta", value: "line one\nline two" });
    await sleep(300);
    s = state();
    check("native typing: a line break in a textarea", !r.err && s.ta === "line one\nline two", { r, s });
    r = await tool("safari_double_click", { selector: "#dbl" });
    s = state();
    check("double click fires dblclick", !r.err && /^1/.test(s.dn), { r, s });
    r = await tool("safari_native_click", { selector: "#inc" });
    await sleep(300);
    s = state();
    check("native click: lands on our page, or is refused", (/refused/i.test(r.text) && s.n === 0) || (!r.err && s.n === 1), { r, s });
    // Nothing focused and no target: the keys would reach the page as its keyboard shortcuts, so nothing is sent.
    inTab("if (document.activeElement) document.activeElement.blur(); 'ok'");
    r = await tool("safari_native_type", { value: "zz" });
    await sleep(300);
    const s0 = s;
    s = state();
    check("native typing with nothing focused and no target is refused, nothing typed", r.err && /No focused element to type into/.test(r.text) && s.txt === s0.txt && s.ta === s0.ta, { r, s });
    // Another Safari window in front: the agent's tab loses the keyboard focus.
    W2 = ownWindow("native_front");
    await sleep(600);
    const before = osa('tell application "Safari"', `return do JavaScript "document.title+'|'+String(document.activeElement&&document.activeElement.tagName)" in current tab of window id ${W2}`, "end tell");
    r = await tool("safari_native_keyboard", { key: "b" });
    const r2 = await tool("safari_native_type", { selector: "#txt", value: "zz" });
    await sleep(300);
    s = state();
    // Refused either way: the session finds no tab of its own in the front window, or (when it does) the tab
    // lacks the keyboard focus. Nothing reaches our field, and the front window got no keys either.
    const after = osa('tell application "Safari"', `return do JavaScript "document.title+'|'+String(document.activeElement&&document.activeElement.tagName)" in current tab of window id ${W2}`, "end tell");
    const refused = (x) => x.err && /keyboard focus|Tab tracking lost/.test(x.text);
    check("another Safari window in front: native keys refused, nothing typed anywhere", refused(r) && refused(r2) && s.txt === "a" + TEXT && after === before, { r, r2, s, before, after });
  } catch (e) { fail++; console.log("FAIL exception", e.message); }
  finally { done(fail ? 1 : 0); }
})();
