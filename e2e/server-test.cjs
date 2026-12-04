// Stop through the real Daylight server: a stopped page refuses actions and non-read tools,
// reads still work, Resume lets the agent go on; `why` reaches the pill. Opens and closes its own tab.
// Serve e2e/pages on 8792 first (sh e2e/run.sh does). The Stop / Resume presses are simulated with
// setStop() through osascript, on our tab found by URL.
const { spawn, execFileSync } = require("child_process");
const path = require("path");
// This checkout's server, or an installed copy (DAYLIGHT_SERVER=/path/to/daylight-mcp/index.js).
const SERVER = process.env.DAYLIGHT_SERVER || path.join(__dirname, "..", "index.js");
// Not the site root: a tab opened on "/" owns every path of the origin, which would hide the back bug.
const BASE = "http://127.0.0.1:8792/", URL0 = BASE + "index.html?ctl";
// The checks expect the server's defaults, so none of the caller's settings reach it (with SAFARI_PROFILE it
// would not even start). DAYLIGHT_SHOW_TAB=0: the test tab stays in the background, so the user's visible tab
// is left alone. DAYLIGHT_TEST_RESUME=1 (test only): the overlay runs in test mode, exposing window.__agentUI
// for the checks, and Resume is pressed through page code, which a real driver refuses. DAYLIGHT_RISKY_WORDS:
// an extra risky word, for the check that it reaches the page.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(DAYLIGHT_|SAFARI_MCP_|MCP_|SAFARI_PROFILE$)/.test(k)));
const p = spawn(process.execPath, [SERVER], { stdio: ["pipe", "pipe", "pipe"], env: { ...env, DAYLIGHT_SHOW_TAB: "0", DAYLIGHT_TEST_RESUME: "1", DAYLIGHT_RISKY_WORDS: "wipe | ARCHIVE" } });
let errTail = "";
p.stderr.on("data", (d) => { errTail = (errTail + d).slice(-1500); });
// A page that answers after 2.5 s: a link to it must count as clicked while it loads.
require("http").createServer((q, s) => setTimeout(() => s.end("<p>slow</p>"), 2500)).listen(8793, "127.0.0.1");
// Whatever happens: close our own tab (on 8792 or the slow 8793, carrying the server's MCP_ marker) and stop the server.
const finish = (code) => {
  try { execFileSync("osascript", ["-e", "tell application \"Safari\"", "-e", "repeat with w in windows", "-e", "repeat with i from (count of tabs of w) to 1 by -1", "-e", "set t to tab i of w", "-e", "try",
    "-e", "if (URL of t) starts with \"http://127.0.0.1:879\" and ((do JavaScript \"window.name\" in t) starts with \"MCP_\") then close t", "-e", "end try", "-e", "end repeat", "-e", "end repeat", "-e", "end tell"]); } catch { /* best effort */ }
  p.kill();
  process.exit(code);
};
p.on("exit", (code) => { console.log(`FAIL the server exited early (code ${code})\n${errTail}`); finish(4); });
let id = 1, buf = "";
const pending = {};
const send = (o) => p.stdin.write(JSON.stringify(o) + "\n");
const call = (method, params) => new Promise((r) => { const i = ++id; pending[i] = r; send({ jsonrpc: "2.0", id: i, method, params }); });
p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); if (pending[m.id]) { pending[m.id](m); delete pending[m.id]; } } catch { /* not a reply line */ } } });
const tool = async (name, args) => {
  const t0 = Date.now(), r = await call("tools/call", { name, arguments: args });
  return { ms: Date.now() - t0, err: !!(r.error || r.result?.isError), text: (r.result?.content || []).map((c) => c.text || "").join("\n") || JSON.stringify(r.error || "") };
};
const page = (js) => execFileSync("osascript", ["-e", "on run argv", "-e", "tell application \"Safari\"", "-e", "repeat with w in windows", "-e", "repeat with t in (tabs of w)",
  "-e", "if (URL of t) starts with \"" + BASE + "\" then return do JavaScript (item 1 of argv) in t", "-e", "end repeat", "-e", "end repeat", "-e", "end tell", "-e", "end run", js], { encoding: "utf8" }).trim();
let pass = 0, fail = 0;
const check = (name, ok, detail) => { ok ? pass++ : fail++; console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : "  " + JSON.stringify(detail).slice(0, 300))); };

(async () => {
  const init = await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  const list = await call("tools/list", {});
  const tools = list.result.tools;
  const schema = (n) => tools.find((t) => t.name === n)?.inputSchema?.properties || {};
  check("click and fill_form take an optional `why`", !!schema("safari_click").why && !!schema("safari_fill_form").why && !schema("safari_snapshot").why);
  const info = { name: init.result?.serverInfo?.name, tools: tools.length, why: tools.filter((t) => t.inputSchema?.properties?.why).length };
  check("the server is daylight-mcp with 98 tools, 22 of them with `why`", info.name === "daylight-mcp" && info.tools === 98 && info.why === 22, info);

  // The extension bridge is off: tabs open through AppleScript (no receipt), and the server listens on no port.
  let r = await tool("safari_new_tab", { url: URL0 });
  let tab = {};
  try { tab = JSON.parse(r.text); } catch { /* not JSON: the check below fails */ }
  check("bridge off: safari_new_tab answers receipt null, via applescript, with a note", !r.err && tab.receipt === null && tab.via === "applescript" && /no receipt/.test(tab.note || ""), r.text);
  await new Promise((r) => setTimeout(r, 800));
  r = await tool("safari_doctor", {});
  check("bridge off: safari_doctor says so", /Extension bridge\s+off in Daylight/.test(r.text), r.text.slice(-300));
  let socks;
  try { socks = execFileSync("lsof", ["-a", "-p", String(p.pid), "-iTCP", "-sTCP:LISTEN", "-Fn"], { encoding: "utf8" }); } catch (e) { socks = String(e.stdout || ""); }
  check("bridge off: the server listens on no TCP port", !/^n/m.test(socks), socks);
  const ev0 = await tool("safari_evaluate", { script: "1+1" });
  r = await tool("safari_click", { selector: "#darkbtn", why: "test purpose" });
  const act = page("window.__agentUI.act.textContent");
  check("why shows in the pill", !r.err && /test purpose/.test(act), act);
  // The menu bar Stop: a second helper process the server starts once the overlay has acted.
  let kids;
  try { kids = execFileSync("pgrep", ["-lf", "-P", String(p.pid), "stop-button"], { encoding: "utf8" }); } catch (e) { kids = String(e.stdout || ""); }
  check("the menu bar Stop runs once the overlay has acted (daylight-helper --stop-button)", /daylight-helper --stop-button/.test(kids), kids);
  const who = page("window.__agentUI.pill.querySelector('b').textContent");
  check("the pill names the agent \"Agent\" when DAYLIGHT_AGENT_NAME is unset", who === "Agent", who);
  await tool("safari_click", { selector: "#archive" });
  const arch = page("window.__agentUI.tag.textContent");
  check("a word from DAYLIGHT_RISKY_WORDS makes a click risky (built-in words are English)", /^⚠/.test(arch), arch);

  page("window.__agentUI.setStop(1); 'ok'");
  r = await tool("safari_click", { selector: "#buy" });
  check("stopped: click refused with STOPPED BY USER", r.err && /STOPPED BY USER/.test(r.text), r);
  r = await tool("safari_evaluate", { script: "document.title" });
  check("stopped: evaluate held too", r.err && /STOPPED BY USER/.test(r.text), r);
  r = await tool("safari_navigate", { url: URL0 + "2" });
  check("stopped: navigate held", r.err && /STOPPED BY USER/.test(r.text), r);
  r = await tool("safari_switch_tab", { index: 1 });
  check("stopped: switch_tab held (a Stop sticks across tab changes)", r.err && /STOPPED BY USER/.test(r.text), r);
  r = await tool("safari_snapshot", {});
  check("stopped: snapshot (read) still works", !r.err, r);

  page("window.__agentUI.setStop(0); 'ok'");
  r = await tool("safari_click", { selector: "#buy" });
  check("Resume: next click runs (risky one waits 0.5 s)", !r.err && r.ms >= 500, r);
  // The page navigates on its own (as after a link click or a form submit); the next click must still work.
  await tool("safari_click", { selector: "#darkbtn" });
  page("location.href = location.href + '&again=1'; 'ok'");
  await new Promise((r) => setTimeout(r, 1500));
  r = await tool("safari_click", { selector: "#darkbtn" });
  check("click right after the page navigated on its own", /^Clicked/.test(r.text), r);
  await tool("safari_click", { selector: "#no-such-button" });
  const failed = page("window.__agentUI.act.textContent");
  check("a tool that answers 'Element not found' shows ✗ in the pill", /^✗ Element not found/.test(failed), failed);
  // Back to a page the session reached without navigating there itself; later steps must still work.
  page("location.href = '/frame.html?b'; 'ok'");
  await new Promise((r) => setTimeout(r, 1200));
  page("location.href = '/index.html?c'; 'ok'");
  await new Promise((r) => setTimeout(r, 1200));
  r = await tool("safari_go_back", {});
  const back = r.text;
  r = await tool("safari_click", { selector: "#frbtn" });
  check("click after safari_go_back", /frame\.html\?b/.test(back) && /^Clicked/.test(r.text), { back, r });
  // ---- keys and forms (pages/form.html) ----
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const F = BASE + "form.html";
  await tool("safari_navigate", { url: F });
  await tool("safari_fill", { selector: "#q1", value: "abc" });
  await tool("safari_press_key", { key: "Enter" });
  await sleep(1200);
  check("Enter in a text field submits its form", /q1=abc/.test(page("location.href")), page("location.href"));
  await tool("safari_navigate", { url: F });
  await tool("safari_fill", { selector: "#q2", value: "xyz" });
  await tool("safari_press_key", { key: "Enter" });
  await sleep(1200);
  check("Enter in a search box built on a textarea submits too", /q2=xyz/.test(page("location.href")), page("location.href"));
  await tool("safari_navigate", { url: F });
  await tool("safari_fill", { selector: "#note", value: "line" });
  await tool("safari_press_key", { key: "Enter" });
  await sleep(600);
  const note = JSON.parse(page("JSON.stringify({v: document.getElementById('note').value, href: location.href, keys: window.__keys})"));
  check("Enter in a plain textarea still makes a new line", /line\n/.test(note.v) && !/note=/.test(note.href), note);
  check("key events carry the legacy keyCode", note.keys.includes("Enter:13:13"), note.keys);
  await tool("safari_select_option", { selector: "#pick", value: "b2" });
  const picked = page("window.__agentUI.tag.textContent");
  check("a dropdown label shows the option's text", picked === "Select: Beta", picked);
  await tool("safari_click", { selector: "#icon" });
  const icon = page("window.__agentUI.tag.textContent");
  check("an icon-only button is named after its icon", icon === "Click: Close panel", icon);
  // ---- dashboard widgets (pages/widgets.html): each must react exactly once, nothing else clicked ----
  await tool("safari_navigate", { url: BASE + "widgets.html" });
  const W = (js) => JSON.parse(page("JSON.stringify(" + js + ")"));
  await tool("safari_click", { selector: "#count" });
  await tool("safari_click", { selector: "#toggle" });
  await tool("safari_click", { selector: "#sum" });
  let w = W("{n: window.__n, x: document.getElementById('toggle').getAttribute('aria-expanded'), det: document.getElementById('det').open}");
  check("one click runs a click handler once (a toggle and <details> stay open)", w.n.count === 1 && w.x === "true" && w.det, w);
  await tool("safari_click", { selector: "#go2" });
  check("a submit button sends its form once", W("window.__n.psubmit") === 1, W("window.__n"));
  await tool("safari_click", { selector: "#sw" });
  await tool("safari_click", { selector: "#cc" });
  await tool("safari_click", { selector: "#card" });
  w = W("{n: window.__n, sw: document.getElementById('sw').checked, cc: document.getElementById('cc').checked}");
  check("invisible switch / checkbox inputs and a plain clickable div get the click, nothing else does", w.sw && w.cc && w.n.card === 1 && w.n.trap === 0, w);
  await tool("safari_click", { selector: "#apply" });
  await tool("safari_click", { text: "Notify me" });
  w = W("{n: window.__n, rcb: document.getElementById('rcb').checked}");
  check("a React handler higher up does not swallow a submit button or a label", w.n.submit === 1 && w.rcb, w);
  await tool("safari_fill", { selector: "#combo", value: "Germany" });
  check("typing into a combobox keeps the text (no blur)", W("document.getElementById('combo').value") === "Germany", W("document.getElementById('combo').value"));
  await tool("safari_click", { text: "More" });
  w = W("window.__n");
  check("text shared by two buttons: the arrow was already on the one the tool clicks", w.more1 + w.more2 === 1 && w.arrowAt === (w.more1 ? "more1" : "more2"), w);
  await tool("safari_click", { selector: "#openmenu" });
  await tool("safari_click", { text: "My profile" });
  w = W("window.__n");
  check("same text in an open menu and in a list behind its backdrop: the menu item is clicked", w.menuprof === 1 && !w.inlineprof, w);
  r = await tool("safari_click", { text: "Beta" });
  check("text that is also a closed <select>'s option clicks the list item on screen", W("window.__n.beta") === 1 && !/native <select>/.test(r.text), { r: r.text, n: W("window.__n") });
  await tool("safari_click", { selector: "#agebox" });
  const age = page("window.__agentUI.tag.textContent");
  check("a custom dropdown is named by aria-labelledby, zero-width text dropped", age === "Click: Age", age);
  // ---- no OS-level click on its own: on macOS 26 it is an Accessibility press at a screen point, whatever window is there ----
  page("document.getElementById('main').insertAdjacentHTML('beforeend', '<div id=\"dead\" style=\"padding:20px\">Nothing here</div><a id=\"slowlink\" href=\"http://127.0.0.1:8793/slow\">Slow page</a><button id=\"off\" disabled>Save</button>'); window.__trusted = 0; document.addEventListener('click', function (e) { if (e.isTrusted) window.__trusted++; }, true); 'ok'");
  r = await tool("safari_click", { selector: "#dead" });
  const dead = page("window.__agentUI.act.textContent");
  check("a click with no effect is reported (✗) and never re-fired as a real click", /no detectable effect/.test(r.text) && !/native fallback|native clicked/i.test(r.text) && W("window.__trusted") === 0 && /^✗ No visible effect/.test(dead), { r: r.text, dead, trusted: W("window.__trusted") });
  r = await tool("safari_click", { selector: "#off" });
  const off = page("window.__agentUI.act.textContent");
  check("a disabled button is not reported as clicked (✗, nothing sent)", /^⚠️ Not clicked/.test(r.text) && /^✗/.test(off) && W("window.__trusted") === 0, { r: r.text, off });
  r = await tool("safari_native_click", { selector: "#count" });
  const t1 = W("window.__trusted");
  console.log("  native click: " + r.text.slice(0, 200));
  check("a real click lands on our page or is refused, never anywhere else", (/Native click refused/.test(r.text) && t1 === 0) || (/Native clicked/.test(r.text) && t1 === 1), { r: r.text, trusted: t1 });
  r = await tool("safari_click", { selector: "#slowlink" });
  check("a link to a slow page counts as clicked at once", /^Clicked/.test(r.text) && !/no detectable/.test(r.text) && r.ms < 1500, r);
  // ---- v11 (pages/v11.html): typing, keys, forms, refs, Stop, masking ----
  await tool("safari_navigate", { url: BASE + "v11.html" });
  await sleep(500);
  const V = (js) => JSON.parse(page("JSON.stringify(" + js + ")"));
  await tool("safari_fill", { selector: "#sam", value: "I have reviewed Sam's notes, see C:\\temp" });
  r = await tool("safari_fill_form", { fields: [{ selector: "#last", value: "O'Brien" }, { selector: "#note1", value: "Today's first line\nsecond line" }] });
  let v = V("{sam: document.getElementById('sam').value, last: document.getElementById('last').value, note: document.getElementById('note1').value}");
  check("fill and fill_form keep apostrophes, backslashes and new lines", v.sam === "I have reviewed Sam's notes, see C:\\temp" && v.last === "O'Brien" && v.note === "Today's first line\nsecond line", { v, r: r.text });
  await tool("safari_fill", { selector: "input[name=dupq]", value: "abc" });
  v = V("{h: document.getElementById('dupHidden').value, s: document.getElementById('dupVisible').value}");
  check("a selector acts on its first visible match, not a hidden copy before it", v.h === "" && v.s === "abc", v);
  await tool("safari_fill", { selector: "#em", value: "a@b.co" });
  await tool("safari_fill", { selector: "#pw", value: "hunter2" });
  const tagPw = page("window.__agentUI.tag.textContent");
  check("a password never shows in the cursor", /•/.test(tagPw) && !/hunter2/.test(tagPw), tagPw);
  await tool("safari_click", { selector: "#em" });
  await tool("safari_press_key", { key: "Tab" });
  check("Tab skips a hidden input and a disabled field", page("document.activeElement.id") === "pw", page("document.activeElement.id"));
  await tool("safari_click", { selector: "#em" });
  await tool("safari_press_key", { key: "Enter" });
  await sleep(700);
  v = V("{n: window.__n.login, href: location.href}");
  check("Enter presses the form's first submit button (its click handler runs), no GET with the password", v.n === 1 && !/pw=/.test(v.href), v);
  await tool("safari_click", { selector: "#t1" });
  await tool("safari_press_key", { key: "Enter" });
  await sleep(500);
  v = V("{n: window.__n.two, href: location.href}");
  check("Enter in a form with two fields and no submit button submits nothing", v.n === 0 && !/t1=/.test(v.href), v);
  await tool("safari_click", { selector: "#spaceBtn" });
  await tool("safari_press_key", { key: "space" });
  await tool("safari_press_key", { key: "Enter" });
  check("Space and Enter press a focused button", V("window.__n.space") === 3, V("window.__n.space"));
  await tool("safari_click", { selector: "#cb1" });
  check("a checkbox click fires change once", V("window.__n.cb") === 1 && V("document.getElementById('cb1').checked") === true, V("window.__n.cb"));
  await tool("safari_click", { selector: "#t2" });
  r = await tool("safari_type_text", { selector: "#nope", text: "SAVE10" });
  check("type_text with a missing selector fails and types nothing into the focused field", r.err && /not found/i.test(r.text) && V("document.getElementById('t2').value") === "", r);
  r = await tool("safari_click", { selector: "#send" });
  const inv = page("window.__agentUI.act.textContent");
  check("a submit stopped by an empty required field is reported (✗), not 'Clicked'", /^⚠️ Not submitted/.test(r.text) && /^✗ Form has an invalid field/.test(inv), { r: r.text, inv });
  r = await tool("safari_select_option", { selector: "#sel1", value: "zzz" });
  const so = page("window.__agentUI.act.textContent");
  check("a dropdown value that is not there shows ✗", /^✗/.test(so), { r: r.text, so });
  await tool("safari_fill", { selector: "#otp", value: "123456" });
  const tOtp = page("window.__agentUI.tag.textContent");
  await tool("safari_fill", { selector: "#plain", value: "4242 4242 4242 4242" });
  const tCard = page("window.__agentUI.tag.textContent");
  check("one-time codes and card-like numbers are masked in the cursor", /•/.test(tOtp) && !/123456/.test(tOtp) && /•/.test(tCard) && !/4242/.test(tCard), { tOtp, tCard });
  await tool("safari_fill", { selector: "#natid", value: "AB123456C" });
  const tNat = page("window.__agentUI.tag.textContent");
  check("a national ID field (name national_id) is masked in the cursor", /•/.test(tNat) && !/AB123456C/.test(tNat), tNat);
  r = await tool("safari_fill_and_submit", { fields: [{ selector: "#em", value: "x@y.zz" }, { selector: "#pw", value: "s3cret!" }] });
  v = V("{login: window.__n.login, hdr: window.__n.hdr}");
  check("fill_and_submit without a submit selector clicks the filled form's button, not the header search", v.login === 2 && v.hdr === 0, { v, r: r.text.slice(0, 120) });
  const pend = tool("safari_click", { selector: "#danger" });
  await sleep(300);
  const during = V("{pe: window.__agentUI.stopBtn.style.pointerEvents, busy: window.__agentUI.isBusy(), tag: window.__agentUI.tag.textContent}");
  r = await pend;
  check("a person can press Stop during a risky click's wait (button takes clicks, Esc counts)", during.pe !== "none" && !during.busy && /^⚠/.test(during.tag) && V("window.__n.danger") === 1, { during, r: r.text });
  // a click the agent aims with x / y at a point under the Stop button reaches the page, not the overlay. This tab
  // stays in the background, where WebKit does not run the pill's slide-in: the pill can still be at its start, 56 px
  // up. So the slide is finished first, Stop's place is read from layout (as the overlay reads it), and the element
  // at that point must be the overlay. vis: the tab's real visibility (safari.js makes document.visibilityState read
  // "visible" in the agent's tab); tf: the pill's transform before the slide was finished (inline, then computed).
  page("document.body.insertAdjacentHTML('beforeend', '<div id=\"bar\" style=\"position:fixed;top:0;left:0;right:0;height:80px;z-index:9;background:#eee\"></div>'); window.__bar = 0; document.getElementById('bar').addEventListener('click', function () { window.__bar++; }); 'ok'");
  const underStop = () => V("(function(){var u=window.__agentUI,p=u.pill,b=u.stopBtn,tf=p.style.transform+' '+getComputedStyle(p).transform;" +
    "try{p.getAnimations().forEach(function(a){a.finish();});}catch(e){}var h=u.host.getBoundingClientRect()," +
    "x=Math.round(h.left+p.offsetLeft+b.offsetLeft+b.offsetWidth/2),y=Math.round(h.top+p.offsetTop+b.offsetTop+b.offsetHeight/2),e=document.elementFromPoint(x,y);" +
    "return {x:x,y:y,hit:e?e.id||e.tagName:'none',vis:Object.getOwnPropertyDescriptor(Document.prototype,'visibilityState').get.call(document),tf:tf};})()");
  const pt0 = underStop();
  await tool("safari_click", { x: pt0.x, y: pt0.y });
  const pt = underStop(); // where the button is with this click's label, which the next click shows too
  const bar0 = V("window.__bar");
  r = await tool("safari_click", { x: pt.x, y: pt.y });
  check("a click aimed with x / y at a point under the Stop button reaches the page, not the overlay", pt.hit === "__agentOverlay" && V("window.__bar") === bar0 + 1, { r: r.text.slice(0, 80), pt, tf0: pt0.tf, bar: V("window.__bar") });
  page("document.getElementById('bar').remove(); 'ok'");
  page("window.__agentUI.setStop(1); location.href = location.pathname + '?nav2'; 'ok'");
  await sleep(1000);
  r = await tool("safari_click", { selector: "#cb1" });
  page("window.__agentUI.setStop(0); 'ok'");
  check("a Stop pressed just before the page changed still holds on the new page", r.err && /STOPPED BY USER/.test(r.text) && V("window.__n.cb") === 0, r);
  await tool("safari_click", { selector: "#cb1" });
  page("window.__agentUI.setStop(1); 'ok'");
  const r1 = await tool("safari_click", { selector: "#cb1" });
  page("document.getElementById('__agentOverlay').remove(); 'ok'");
  const r2 = await tool("safari_click", { selector: "#cb1" });
  page("delete window.__agentUI; 'ok'");
  const r3 = await tool("safari_click", { selector: "#cb1" });
  page("window.__agentUI.setStop(0); 'ok'");
  check("while stopped, a page that breaks the overlay cannot release the Stop", r1.err && r2.err && /STOPPED BY USER/.test(r2.text) && r3.err && V("window.__n.cb") === 1, { r2: r2.text.slice(0, 80), r3: r3.text.slice(0, 80), cb: V("window.__n.cb") });
  page("document.getElementById('row1').scrollIntoView(); 'ok'");
  const snap = await tool("safari_snapshot", {});
  const refs = (snap.text.match(/ref=\S+[^\n]*Delete/g) || []).map((l) => l.match(/ref=(\S+)/)[1]);
  page("window.render('Row '); 'ok'");
  r = await tool("safari_click", { ref: refs[4] });
  check("a stale ref (the list was drawn again) is refused, no other row is clicked", refs.length >= 5 && /not found/i.test(r.text) && V("window.__n.deleted.length") === 0, { refs: refs.length, r: r.text.slice(0, 100), del: V("window.__n.deleted") });
  page("document.getElementById('row5').scrollIntoView({block: 'start'}); 'ok'");
  await sleep(200);
  await tool("safari_click", { text: "Delete" });
  v = V("{d: window.__n.deleted, a: window.__n.arrowRow}");
  check("text shared by many rows: the row clicked is the row the arrow showed", v.d.length === 1 && v.d[0] === v.a && v.d[0] === 5, v);
  // run_script: a Stop pressed while a batch runs holds the steps after it (the batch was checked only once)
  r = await tool("safari_run_script", { steps: [{ action: "evaluate", args: { script: "window.__agentUI.setStop(1); 'stopped'" } }, { action: "click", args: { selector: "#cb1" } }] });
  page("window.__agentUI.setStop(0); 'ok'");
  check("a Stop pressed during a run_script batch holds the steps after it", /STOPPED BY USER/.test(r.text) && V("window.__n.cb") === 1, { r: r.text.slice(0, 160), cb: V("window.__n.cb") });
  const ev1 = await tool("safari_evaluate", { script: "1+1" });
  console.log(`evaluate: ${ev0.ms} ms before any cue, ${ev1.ms} ms with the Stop check`);

  await tool("safari_close_tab", {});
  console.log(`\n${pass} pass, ${fail} fail`);
  finish(fail ? 1 : 0);
})().catch((e) => { console.log("ERROR", e.message); finish(2); });
setTimeout(() => { console.log("TIMEOUT"); finish(3); }, 300000);
