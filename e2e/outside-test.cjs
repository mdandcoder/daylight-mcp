// Stop and Resume outside the page, through the real server, the real menu bar and a real macOS dialog:
//  - the menu bar item, clicked through System Events while an action runs, holds the next action, and reads
//    "■ Agent stopped" then; a second click on it only opens its menu (closed with Esc, the agent stays held),
//    and the menu's one entry, "▶ Resume agent", lets the agent go on with no dialog;
//  - a Stop pressed on the page holds the agent and turns the item to "■ Agent stopped";
//  - a Resume pressed on the page (a real mouse click, posted at the button) brings the macOS dialog at the
//    agent's next step, naming the agent and the tab's host, with "Keep stopped" as its default button;
//    dismissing it through System Events keeps the Stop (the page reads Stopped again), and the next step
//    brings no new dialog;
//  - a Stop and then a Resume pressed on the page before the server reads the Stop (two real clicks, no tool call
//    between) bring the dialog in the agent's next call, and "Keep stopped" refuses that call.
// Opens its own Safari window (marked MCP_), brings it to the front, and closes it at the end; every click
// lands in that window or on this server's own menu bar item and dialog. Serve e2e/pages on 8792 first
// (sh e2e/run.sh does). The runner app needs Automation access to Safari and System Events, and Accessibility
// (System Events clicks and the posted mouse events). DAYLIGHT_TEST_UI=1 only so the checks can find the
// overlay's button (window.__agentUI); Stop and Resume work as they do for users (not DAYLIGHT_TEST_RESUME's).
const { spawn, execFileSync } = require("child_process");
const path = require("path");
// This checkout's server, or an installed copy (DAYLIGHT_SERVER=/path/to/daylight-mcp/index.js).
const SERVER = process.env.DAYLIGHT_SERVER || path.join(__dirname, "..", "index.js");
const URL0 = "http://127.0.0.1:8792/index.html?outside";
const AGENT = "e2e outside";
const osa = (lines, ...argv) => execFileSync("osascript", [...lines.flatMap((l) => ["-e", l]), ...argv], { encoding: "utf8", timeout: 20000 }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pids = (args) => { try { return execFileSync("pgrep", args, { encoding: "utf8" }).trim().split("\n").filter(Boolean); } catch { return []; } };

const FRONT = osa(['tell application "System Events" to get name of first application process whose frontmost is true']);
// Our own window, in front: the posted click on the page's button lands on whatever is on top at that point.
const W = osa(['tell application "Safari"', "activate", 'make new document with properties {URL:"about:blank"}', "delay 0.5", "set w to front window",
  'do JavaScript "window.name=\'MCP_outside_blank\';1" in current tab of w', "return id of w", "end tell"]);
const toFront = () => osa(['tell application "Safari"', "activate", `set index of window id ${W} to 1`, "end tell"]);
// page JavaScript in the agent's tab, which sits in our window
const page = (js) => osa(["on run argv", 'tell application "Safari"', `set w to window id ${W}`, "repeat with t in (tabs of w)",
  `if (URL of t) starts with "${URL0}" then return do JavaScript (item 1 of argv) in t`, "end repeat", "end tell", "end run"], js);
// The pill's Stop / Resume button: its middle in the page (cx, cy) and, as a first guess, on screen (x, y: all of
// the window's chrome taken as above the page), and what it reads.
const button = () => JSON.parse(page("(function(){var u=window.__agentUI,r=u.stopBtn.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;" +
  "return JSON.stringify({cx:cx,cy:cy,x:Math.round(window.screenX+cx),y:Math.round(window.screenY+window.outerHeight-window.innerHeight+cy),label:u.stopBtn.textContent,act:u.act.textContent,stop:u.stop});})()"));
// A real click at a screen point (mouse moved there, pressed, released, moved back), as a person's: page code cannot
// make one. With "move", only a move there and back.
const CLICK = `ObjC.import("CoreGraphics");
function run(argv) {
  var p = { x: Number(argv[0]), y: Number(argv[1]) }, back = $.CGEventGetLocation($.CGEventCreate(null));
  var post = function (type, at) { $.CGEventPost(0, $.CGEventCreateMouseEvent(null, type, at, 0)); delay(0.08); };
  if (argv[2] === "move") { post(5, p); post(5, back); return "moved"; }
  [5, 1, 2].forEach(function (type) { post(type, p); });
  post(5, back);
  return "clicked";
}`;
const mouse = (x, y, ...more) => execFileSync("osascript", ["-l", "JavaScript", "-e", CLICK, String(x), String(y), ...more], { encoding: "utf8", timeout: 20000 });
// The guess counts Safari's status bar, which sits below the page, as above it: a move to the guess goes first, and
// where the page saw it corrects the aim.
const realClick = (b) => {
  toFront();
  page("window.__dlMove=null;document.addEventListener('mousemove',function(e){window.__dlMove={x:e.clientX,y:e.clientY};},{capture:true,once:true});1");
  mouse(b.x, b.y, "move");
  const seen = JSON.parse(page("JSON.stringify(window.__dlMove)"));
  mouse(seen ? Math.round(b.x + b.cx - seen.x) : b.x, seen ? Math.round(b.y + b.cy - seen.y) : b.y);
};
// This server's menu bar item (its own process, found by pid): its title. how "click": a click on it (its Stop
// while the agent runs). "menu" and "resume", only while it reads stopped: a click that opens its menu, then the
// menu's entry is read and the menu closed with Esc ("menu"), or the entry chosen ("resume"); both return the
// entry. A click that opens a status item's menu can keep System Events waiting a few seconds.
const item = (pid, how) => osa(["on run argv", 'tell application "System Events"', "set p to first process whose unix id is ((item 1 of argv) as integer)",
  "repeat with b in menu bars of p", "repeat with i in menu bar items of b", 'set t to ""',
  ...["title", "name", "description"].flatMap((k) => ['if t is "" or t is "missing value" then', "try", `set t to (${k} of i) as text`, "end try", "end if"]),
  'if t contains "agent" then',
  ...(how === "click" ? ["click i"] : []),
  ...(how === "menu" || how === "resume" ? ["try", "click i", "end try", "delay 0.3", 'set e to ""', "try", "set m to menu item 1 of menu 1 of i",
    "set e to (name of m) as text", how === "resume" ? "click m" : "key code 53", "end try", "set t to e"] : []),
  "return t", "end if", "end repeat", "end repeat", "end tell", 'return ""', "end run"], String(pid));
// The Resume dialog: an osascript child of the server. Its default button and its text, or "" while none is up.
const dialogPid = (server) => pids(["-P", String(server), "-x", "osascript"])[0];
const dialog = (pid) => osa(["on run argv", 'tell application "System Events"', "set p to first process whose unix id is ((item 1 of argv) as integer)",
  'if (count of windows of p) is 0 then return ""', "set w to window 1 of p", 'set d to "?"',
  "try", 'set d to name of (value of attribute "AXDefaultButton" of w)', "end try",
  'set AppleScript\'s text item delimiters to " | "', "set t to (value of every static text of w) as text", "return d & linefeed & t", "end tell", "end run"], String(pid));
const keepStopped = (pid) => osa(["on run argv", 'tell application "System Events" to click button "Keep stopped" of window 1 of (first process whose unix id is ((item 1 of argv) as integer))', "end run"], String(pid));

// The server's defaults, plus: the overlay's handle for the checks (see above), a name to find on the item and in
// the dialog, and a long risky wait to click the menu bar item in.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(DAYLIGHT_|SAFARI_MCP_|MCP_|SAFARI_PROFILE$)/.test(k)));
const p = spawn(process.execPath, [SERVER], { stdio: ["pipe", "pipe", "pipe"], env: { ...env, DAYLIGHT_TEST_UI: "1", DAYLIGHT_AGENT_NAME: AGENT, DAYLIGHT_RISK_MS: "4000" } });
let errTail = "";
p.stderr.on("data", (d) => { errTail = (errTail + d).slice(-1500); });
let id = 1, buf = "";
const pending = {};
const send = (o) => p.stdin.write(JSON.stringify(o) + "\n");
const call = (method, params) => new Promise((r) => { const i = ++id; pending[i] = r; send({ jsonrpc: "2.0", id: i, method, params }); });
p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); if (pending[m.id]) { pending[m.id](m); delete pending[m.id]; } } catch { /* not a reply line */ } } });
const tool = async (name, args) => { const r = await call("tools/call", { name, arguments: args }); return { err: !!(r.error || r.result?.isError), text: (r.result?.content || []).map((c) => c.text || "").join(" ") || JSON.stringify(r.error) }; };
const stopped = (r) => r.err && /STOPPED BY USER/.test(r.text);
let pass = 0, fail = 0;
const check = (name, ok, detail) => { ok ? pass++ : fail++; console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : "  " + JSON.stringify(detail).slice(0, 300))); };
// Whatever happens: close our window (only while every tab in it carries an MCP_ marker), stop the server (its menu
// bar item and any dialog go with it), and give the front back.
const done = (code) => {
  try { osa(['tell application "Safari"', `set w to window id ${W}`, "set ok to true", "repeat with t in (tabs of w)",
    'if not ((do JavaScript "window.name" in t) starts with "MCP_") then set ok to false', "end repeat", "if ok then close w", "end tell"]); } catch { /* window already gone */ }
  p.kill();
  try { osa(["on run argv", 'tell application "System Events" to set frontmost of process (item 1 of argv) to true', "end run"], FRONT); } catch { /* best effort */ }
  console.log(`${pass}/${pass + fail} passed`);
  process.exit(code);
};
p.on("exit", (code) => { fail++; console.log(`FAIL the server exited early (code ${code})\n${errTail}`); done(4); });
setTimeout(() => { fail++; console.log("FAIL timeout"); done(3); }, 180000);

(async () => {
  try {
    await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    await tool("safari_new_tab", { url: URL0 });
    await sleep(1000);
    let r = await tool("safari_click", { selector: "#darkbtn" });
    const sb = pids(["-P", String(p.pid), "-f", "stop-button"])[0];
    check("the menu bar item runs once the agent acts", !!sb && !r.err, { sb, r: r.text });
    await sleep(500);
    check("it reads \"■ Stop agent\" and names the agent", item(sb) === `■ Stop agent · ${AGENT}`, item(sb));

    // the menu bar Stop, clicked while an action runs (the risky click's 4 s wait): the next action is held
    const during = tool("safari_click", { selector: "#buy" });
    await sleep(1500);
    item(sb, "click");
    r = await during;
    const next = await tool("safari_click", { selector: "#darkbtn" });
    check("a menu bar Stop clicked while an action runs holds the next action (the clicked-on one too, before it acts)", stopped(r) && stopped(next), { r: r.text.slice(0, 80), next: next.text.slice(0, 80) });
    check("the item then reads \"■ Agent stopped\"", item(sb) === `■ Agent stopped · ${AGENT}`, item(sb));
    // a second click on it (a double click, or one to be safe) only opens its menu, whose one entry is its Resume
    const entry = item(sb, "menu");
    await sleep(300);
    r = await tool("safari_click", { selector: "#darkbtn" });
    check("a second click on the item only opens its menu, with \"▶ Resume agent\" its one entry; closed with Esc, the agent stays held", entry === `▶ Resume agent · ${AGENT}` && stopped(r) && item(sb) === `■ Agent stopped · ${AGENT}`, { entry, r: r.text.slice(0, 80), item: item(sb) });
    // that entry: the agent goes on, with no dialog
    item(sb, "resume");
    await sleep(300);
    r = await tool("safari_click", { selector: "#darkbtn" });
    check("the menu's \"▶ Resume agent\" lets the next action run, with no dialog", !r.err && !dialogPid(p.pid) && item(sb) === `■ Stop agent · ${AGENT}`, { r: r.text.slice(0, 80), item: item(sb) });

    // a Stop pressed on the page (a real click on the pill's button): held, and the item offers Resume
    realClick(button());
    await sleep(300);
    check("a real click on the page's ■ Stop reaches it", button().stop === 1, button());
    r = await tool("safari_click", { selector: "#darkbtn" });
    check("the page's Stop holds the next action, and the item then reads \"■ Agent stopped\"", stopped(r) && item(sb) === `■ Agent stopped · ${AGENT}`, { r: r.text.slice(0, 80), item: item(sb) });
    // Resume pressed on the page: the dialog comes at the agent's next step
    realClick(button());
    await sleep(300);
    const after = button();
    check("after Resume on the page, the pill says in one line that a macOS dialog will ask", /dialog will ask you to confirm/.test(after.act) && !/menu bar/.test(after.act), after);
    const asked = tool("safari_click", { selector: "#darkbtn" });
    let dp = null, seen = "";
    for (let i = 0; i < 40 && !seen; i++) { await sleep(250); dp = dialogPid(p.pid); if (dp) { try { seen = dialog(dp); } catch { /* not drawn yet */ } } }
    const dialogAt = Date.now();
    const [defaultButton, words = ""] = seen.split("\n");
    check("at the next step the macOS dialog appears, with \"Keep stopped\" as its default button", defaultButton === "Keep stopped", seen);
    check("it names the agent and the host of its tab", words.includes(`“${AGENT}”`) && words.includes("127.0.0.1:8792"), words);
    if (dp) keepStopped(dp);
    r = await asked;
    check("dismissed with \"Keep stopped\" through System Events, the agent stays stopped", stopped(r), r.text.slice(0, 80));
    const kept = button();
    check("…and its page reads Stopped again, with Resume", kept.stop === 1 && /^Stopped/.test(kept.act) && kept.label === "▶ Resume", kept);
    // no new dialog until a new Resume press (and none within 5 s anyway)
    const again = tool("safari_click", { selector: "#darkbtn" });
    let extra = null;
    for (let i = 0; i < 8 && !extra; i++) { await sleep(250); extra = dialogPid(p.pid); }
    if (extra) { await sleep(500); try { keepStopped(extra); } catch { /* gone */ } }
    r = await again;
    check("the next step is held with no new dialog", stopped(r) && !extra, { r: r.text.slice(0, 80), extra });
    // let it go from the menu bar item's menu, which takes the page's Stop along
    item(sb, "resume");
    await sleep(300);
    r = await tool("safari_click", { selector: "#darkbtn" });
    check("the menu bar's Resume releases it, and the page's Stop goes with it", !r.err && button().stop === 0, { r: r.text.slice(0, 80), b: button() });

    // Stop and then Resume on the page (a second click to be sure), both before the server reads the Stop: the dialog comes
    // in the agent's next call, and "Keep stopped" refuses that call. The server shows at most one dialog every 5 s.
    await sleep(Math.max(0, dialogAt + 5500 - Date.now()));
    realClick(button());
    await sleep(1000);
    const st = button();
    realClick(button());
    await sleep(300);
    const rs = button();
    check("two separate real clicks on the page's button, Stop then Resume, with no tool call between: the pill names the dialog and no menu bar Resume",
      st.stop === 1 && rs.stop === 0 && /dialog will ask you to confirm/.test(rs.act) && !/menu bar/.test(rs.act), { st, rs });
    const pending = tool("safari_click", { selector: "#darkbtn" });
    dp = null; seen = "";
    for (let i = 0; i < 40 && !seen; i++) { await sleep(250); dp = dialogPid(p.pid); if (dp) { try { seen = dialog(dp); } catch { /* not drawn yet */ } } }
    check("the dialog comes during that next call, with \"Keep stopped\" as its default button", seen.split("\n")[0] === "Keep stopped", seen);
    if (dp) keepStopped(dp);
    r = await pending;
    const kept2 = button();
    check("\"Keep stopped\" refuses the call: the page reads Stopped with ▶ Resume, and the item \"■ Agent stopped\"",
      stopped(r) && kept2.stop === 1 && /^Stopped/.test(kept2.act) && kept2.label === "▶ Resume" && item(sb) === `■ Agent stopped · ${AGENT}`, { r: r.text.slice(0, 80), kept2, item: item(sb) });
    item(sb, "resume");
    await sleep(300);
    r = await tool("safari_click", { selector: "#darkbtn" });
    check("then the menu bar's Resume lets the next click run", !r.err && button().stop === 0, { r: r.text.slice(0, 80), b: button() });
    await tool("safari_close_tab", {});
    done(fail ? 1 : 0);
  } catch (e) { fail++; console.log("FAIL " + (e.message || e)); done(2); }
})();
