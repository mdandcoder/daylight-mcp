// The overlay's page code in real Safari, without the server: node e2e/cursor-test.mjs (serve e2e/pages on 8792 first).
// The Safari window must stay VISIBLE: a hidden tab stops requestAnimationFrame and throttles timers.
// Test mode: every spec carries `test: true`, so the overlay exposes window.__agentUI for the checks below
// (outside test mode the page has no handle on it), and the main overlay is built with `lax: true`, which
// stands in for the user's real Resume click.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
// This checkout's overlay, or the one next to an installed server entry (DAYLIGHT_SERVER).
const overlay = process.env.DAYLIGHT_SERVER ? pathToFileURL(join(dirname(realpathSync(process.env.DAYLIGHT_SERVER)), 'visual-cursor.mjs')) : new URL('../visual-cursor.mjs', import.meta.url);
const { cueJS, syncJS } = await import(overlay.href);
const osa = (lines, ...argv) => execFileSync('osascript', [...lines.flatMap(l => ['-e', l]), ...argv], { encoding: 'utf8', timeout: 20000 }).trim();
// Flatten exactly like the server's runJS (comment-only lines dropped, only a real newline starts a line; newlines -> spaces),
// so an inline // comment breaks the test too.
const flat = (c) => c.replace(/(^|\n)[ \t]*\/\/[^\n]*/g, '$1').replace(/\n/g, ' ').replace(/\r/g, '').replace(/\t/g, ' ');
// the main overlay, in test mode (see above)
const cue = (spec) => cueJS({ test: true, lax: true, ...spec });
const js = (code) => osa(['on run argv', 'tell application "Safari"', 'set t to current tab of window id ' + WIN, 'if (URL of t) does not start with "http://127.0.0.1:879" then error "not the test tab"', 'return do JavaScript (item 1 of argv) in t', 'end tell', 'end run'], flat(code));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// Own window, so the user's window and its current tab are never touched; every script goes to that
// window by id, and only while it still shows the test page. Safari comes to the front for the run
// (a hidden window stops requestAnimationFrame); afterwards the app that was in front gets it back.
const FRONT = osa(['tell application "System Events" to get name of first application process whose frontmost is true']);
const cleanup = () => {
  try { osa(['tell application "Safari"', 'set w to window id ' + WIN, 'repeat with i from (count of tabs of w) to 1 by -1', 'if (URL of tab i of w) starts with "http://127.0.0.1:8792/" then close tab i of w', 'end repeat', 'end tell']); } catch {}
  try { osa(['on run argv', 'tell application "System Events" to set frontmost of process (item 1 of argv) to true', 'end run'], FRONT); } catch {}
};
const WIN = osa(['tell application "Safari"', 'activate', 'make new document with properties {URL:"http://127.0.0.1:8792/"}', 'return id of front window', 'end tell']);
try {
for (let i = 0; i < 40; i++) { await sleep(250); try { if (js("document.readyState==='complete'&&!!document.getElementById('far')&&!!(document.getElementById('fr').contentDocument||{}).body&&!!document.getElementById('fr').contentDocument.getElementById('frbtn')") === 'true') break; } catch {} }
const center = (expr, frame) => `(function(){var e=${expr};var r=e.getBoundingClientRect();var ox=0,oy=0;${frame ? "var f=document.getElementById('fr');var fr=f.getBoundingClientRect();ox=fr.left+f.clientLeft;oy=fr.top+f.clientTop;" : ""}return JSON.stringify({x:Math.round(r.left+ox+Math.min(r.width/2,Math.max(r.width-6,0))),y:Math.round(r.top+oy+r.height/2),id:e.id})})()`;
const cases = [
  ['selector click', { kind: 'click', selector: '#buy' }, "document.getElementById('buy')"],
  ['text click picks the button, not the promo span', { kind: 'click', text: 'Buy now' }, "document.getElementById('buy')"],
  // what the driver sends for a field it cannot judge by its selector: the length, and a preview only if the page asks
  ['password fill is masked', { kind: 'fill', selector: '#pw', len: '7 characters', ask: 1 }, "document.getElementById('pw')"],
  ['far target scrolls into view (smooth-scroll page)', { kind: 'click', selector: '#far' }, "document.getElementById('far')"],
  ['open shadow root target', { kind: 'click', selector: '#shadowbtn' }, "document.getElementById('wid').shadowRoot.getElementById('shadowbtn')"],
  ['same-origin iframe target', { kind: 'click', selector: '#frbtn' }, "document.getElementById('fr').contentDocument.getElementById('frbtn')", true],
];
const out = [];
let ok = 0;
for (const [label, spec, expr, frame] of cases) {
  const res = js(cue(spec));
  await sleep(450);
  let r; try { r = JSON.parse(res); } catch { r = { raw: res }; }
  const exp = JSON.parse(js(center(expr, frame)));
  const extra = JSON.parse(js(`JSON.stringify({tag:window.__agentUI.tag.textContent, act:window.__agentUI.act.textContent})`));
  const pass = r.found && Math.abs(r.x - exp.x) <= 2 && Math.abs(r.y - exp.y) <= 2 && (spec.kind !== 'fill' || (extra.tag.includes('••••••') && !extra.act.includes('hunter2')));
  ok += pass; out.push(`${pass ? 'PASS' : 'FAIL'}  ${label}  got=${r.x},${r.y} want=${exp.x},${exp.y}  tag="${extra.tag}"${r.raw ? ' RAW=' + r.raw : ''}`);
}
// key on focused field
js("document.getElementById('email').focus(); 'ok'");
const rk = JSON.parse(js(cue({ kind: 'key', show: 'Enter' })));
const ek = JSON.parse(js(center("document.getElementById('email')")));
const kp = rk.found && Math.abs(rk.x - ek.x) <= 2; ok += kp; out.push(`${kp ? 'PASS' : 'FAIL'}  key cue lands on the focused field`);
// modal dialog: overlay must re-enter the top layer after it
js("document.getElementById('openDlg').click(); 'ok'"); await sleep(300);
const rd = JSON.parse(js(cue({ kind: 'click', selector: '#inDlg' })));
const top = js("JSON.stringify({open: window.__agentUI.host.matches(':popover-open'), dialog: document.getElementById('dlg').open, lastTopIsDialog: window.__agentUI.lastTop===document.getElementById('dlg')})");
const t = JSON.parse(top); const dp = rd.found && t.open && t.dialog && t.lastTopIsDialog; ok += dp; out.push(`${dp ? 'PASS' : 'FAIL'}  overlay re-shown above the modal dialog ${top}`);
// a person must still be able to press Stop while the page shows a modal dialog (the rest of the page is inert)
js(syncJS({ ok: true })); await sleep(450);
const hitStop = js("(function(){var r=window.__agentUI.stopBtn.getBoundingClientRect();var h=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return h?(h.id||h.tagName):'none';})()");
const sp = hitStop === '__agentOverlay'; ok += sp; out.push(`${sp ? 'PASS' : 'FAIL'}  Stop can be clicked while a modal dialog is open (hit: ${hitStop})`);
js("document.getElementById('dlg').close(); 'ok'"); await sleep(150);
const back = js("JSON.stringify({home: window.__agentUI.host.parentNode === document.documentElement, shown: window.__agentUI.host.matches(':popover-open')})");
const bp = JSON.parse(back).home && JSON.parse(back).shown; ok += bp; out.push(`${bp ? 'PASS' : 'FAIL'}  after the dialog closes the overlay is back home and shown ${back}`);
// isolation checks ("Agent" is the pill's default name)
const iso = JSON.parse(js(`JSON.stringify({text: /Click: |Agent|Type: /.test(document.documentElement.innerText), shadowHidden: !document.getElementById('__agentOverlay').shadowRoot, pos: getComputedStyle(document.getElementById('__agentOverlay')).position, pe: getComputedStyle(document.getElementById('__agentOverlay')).pointerEvents, pillDir: getComputedStyle(window.__agentUI.pill).direction, pillFont: getComputedStyle(window.__agentUI.pill).fontFamily.slice(0,30), hit: document.elementFromPoint(${ek.x}, ${ek.y}) && document.elementFromPoint(${ek.x}, ${ek.y}).id})`));
const ip = !iso.text && iso.shadowHidden && iso.pos === 'fixed' && iso.pe === 'none' && iso.pillDir === 'ltr' && !/Comic/.test(iso.pillFont);
ok += ip; out.push(`${ip ? 'PASS' : 'FAIL'}  isolation (page text clean, closed shadow, fixed, click-through, LTR, own font) ${JSON.stringify(iso)}`);

// ---- tracking: the arrow follows its element, corrects to the real target, and never points at a stale spot ----
const cur = () => JSON.parse(js("JSON.stringify({x:window.__agentUI.cx, y:window.__agentUI.cy, op:window.__agentUI.cur.style.opacity, anchor: window.__agentUI.anchor && window.__agentUI.anchor.el && window.__agentUI.anchor.el.id})"));
const near = (a, b) => Math.abs(a.x - b.x) <= 2 && Math.abs(a.y - b.y) <= 2;
const track = [];
js("window.scrollTo({top:0,behavior:'instant'}); 'ok'"); await sleep(100);
js(cue({ kind: 'click', selector: '#buy' })); await sleep(350);
js("window.scrollBy({top:120,behavior:'instant'}); 'ok'"); await sleep(150);
track.push(['follows the element when the page scrolls', near(cur(), JSON.parse(js(center("document.getElementById('buy')"))))]);
js("var b=document.createElement('div'); b.id='shift'; b.textContent='inserted'; b.className='spacer-small'; document.body.insertBefore(b, document.body.firstChild); b.style.setProperty('height','90px'); 'ok'"); await sleep(150);
track.push(['follows the element after a layout shift', near(cur(), JSON.parse(js(center("document.getElementById('buy')"))))]);
js(cue({ kind: 'click', text: 'Buy now' })); await sleep(120);
js("document.getElementById('darkbtn').dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); 'ok'"); await sleep(350);
const c1 = cur(); track.push(['moves to the element that really got the click', c1.anchor === 'darkbtn' && near(c1, JSON.parse(js(center("document.getElementById('darkbtn')"))))]);
js(cue({ kind: 'click', selector: '#does-not-exist' })); await sleep(250);
track.push(['hides when the target is not found', cur().op === '0']);
js(cue({ kind: 'fill', selector: 'input[name=dup]' })); await sleep(300);
track.push(['picks the visible match over a hidden one', cur().anchor === 'dupv']);
js(cue({ kind: 'click', selector: '#tmp' })); await sleep(300);
js("document.getElementById('tmp').remove(); 'ok'"); await sleep(250);
const lingering = cur().op === '1'; await sleep(900);
track.push(['a clicked element that vanishes keeps the arrow ~0.7 s, then it fades', lingering && cur().op === '0']);

js(cue({ kind: 'fill', selector: '#email' })); await sleep(300);
js("var o=document.getElementById('email'), n=document.createElement('input'); n.id='email'; n.type='email'; o.replaceWith(n); 'ok'"); await sleep(250);
track.push(['re-finds a target the page swapped out', cur().anchor === 'email' && cur().op === '1']);
js(cue({ kind: 'fill', selector: '#dupv' })); await sleep(250);
js("document.getElementById('email').focus(); 'ok'"); js(syncJS()); await sleep(300);
track.push(['after typing, snaps to the field that has focus', cur().anchor === 'email']);
for (const [label, pass] of track) { ok += pass; out.push(`${pass ? 'PASS' : 'FAIL'}  ${label}`); }

// ---- control, result, risk, keys, speed (needs the Safari window visible: rAF and timers) ----
const ui = (expr) => JSON.parse(js(`JSON.stringify(${expr})`));
const v6 = [];
js("window.scrollTo({top:0,behavior:'instant'}); 'ok'"); await sleep(100);
// the cue and the read of the Stop button in ONE page call, so the check does not depend on round-trip time
const both = JSON.parse(js("(function(){var r=JSON.parse(" + cue({ kind: 'click', selector: '#buy' }) + ");var u=window.__agentUI;"
  + "return JSON.stringify({r:r,pe:u.stopBtn.style.pointerEvents,busy:u.isBusy()});})()"));
let r6 = both.r;
v6.push(['risky click: ⚠ label, red arrow, driver told to wait', r6.risky === 1 && ui('window.__agentUI.tag.textContent').startsWith('⚠') && ui('window.__agentUI.risky') === true]);
v6.push(['Stop takes clicks while the arrow glides and through the risky wait ' + JSON.stringify({ pe: both.pe, busy: both.busy, ms: r6.ms }), both.pe === 'auto' && both.busy === false]);
await sleep(r6.ms + 540);
v6.push(['…and while the action itself runs (the press holds the next step)', ui('window.__agentUI.stopBtn.style.pointerEvents') === 'auto' && ui('window.__agentUI.isBusy()') === false]);
js(syncJS({ ok: true }));
v6.push(['✓ in the pill after success; Stop clickable', ui('window.__agentUI.step.textContent').startsWith('✓') && ui('window.__agentUI.stopBtn.style.pointerEvents') === 'auto']);
// A native press at a point (x / y) presses whatever is there: under the Stop button, Stop lets it through while it runs.
const sb = ui("(function(){var r=window.__agentUI.stopBtn.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()");
// Where Stop is, here and in the states below (its right edge and top: "▶ Resume" is wider than "■ Stop").
const stopAt = () => ui("(function(){var r=window.__agentUI.stopBtn.getBoundingClientRect();return {r:Math.round(r.right),t:Math.round(r.top)};})()");
const at = [['✓', stopAt()]];
const rt = JSON.parse(js(cue({ kind: 'click', x: sb.x, y: sb.y, trusted: true })));
await sleep(rt.ms + 80);
const thr = ui('{pe: window.__agentUI.stopBtn.style.pointerEvents, busy: window.__agentUI.isBusy()}');
at.push(['a new label', stopAt()]);
js(syncJS({ ok: true }));
v6.push(['a trusted press at a point under Stop goes through it, only while that action runs ' + JSON.stringify(thr), thr.pe === 'none' && thr.busy === true && ui('window.__agentUI.stopBtn.style.pointerEvents') === 'auto']);
await sleep(1800);
const calm = ui('{act: window.__agentUI.act.textContent, cur: getComputedStyle(window.__agentUI.cur).opacity, pill: getComputedStyle(window.__agentUI.pill).opacity}');
v6.push(['then Thinking…, arrow faded, pill stays', calm.act === 'Thinking…' && +calm.cur < 0.1 && +calm.pill > 0.9]);
r6 = JSON.parse(js(cue({ kind: 'click', selector: '#far' }))); await sleep(350);
v6.push(['plain click: not risky; glide 60-260 ms by distance', r6.risky === 0 && r6.ms >= 60 && r6.ms <= 260]);
const rs = [JSON.parse(js(cue({ kind: 'click', selector: '#sendcb' }))).risky, JSON.parse(js(cue({ kind: 'click', selector: '#sendlab' }))).risky];
v6.push(['a checkbox (or its label) that says Send is not risky: it can be unticked ' + JSON.stringify(rs), rs[0] === 0 && rs[1] === 0]);
await sleep(350);
JSON.parse(js(cue({ kind: 'click', selector: '#far' }))); await sleep(350);
const r7 = JSON.parse(js(cue({ kind: 'click', selector: '#far' })));
v6.push(['same target again: only the 60 ms beat', r7.ms === 60]);
js(syncJS({ ok: false, err: 'Timed out' }));
at.push(['✗', stopAt()]);
v6.push(['✗ and the reason after a failure', ui('window.__agentUI.step.textContent') === '✗' && ui('window.__agentUI.act.textContent') === '✗ Timed out']);
js(cue({ kind: 'key', show: 'cmd+Enter' }));
v6.push(['keycaps for a key press', ui('window.__agentUI.keys && window.__agentUI.keys.textContent') === '⌘↵ Enter']);
js(syncJS());
js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); 'ok'");
v6.push(['a synthetic Esc (page or agent script) does not stop', ui('window.__agentUI.stop') === 0]);
// after 25 s idle (hideAll) the pill shrinks to a small Stop that still takes clicks
js("window.__agentUI.hideAll(); 'ok'"); await sleep(450);
const sm = ui("{act: getComputedStyle(window.__agentUI.act).display, who: getComputedStyle(window.__agentUI.who).display, pill: getComputedStyle(window.__agentUI.pill).opacity, frame: getComputedStyle(window.__agentUI.frame).opacity, btn: window.__agentUI.stopBtn.textContent,"
  + " hit: (function(){var r=window.__agentUI.stopBtn.getBoundingClientRect();var h=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return h?(h.id||h.tagName):'none';})()}");
v6.push(['after idle a small Stop stays, clickable (the rest of the pill and the frame go) ' + JSON.stringify(sm), sm.act === 'none' && sm.who === 'none' && +sm.pill > 0.9 && +sm.frame < 0.1 && sm.btn === '■ Stop' && sm.hit === '__agentOverlay']);
at.push(['the small Stop', stopAt()]);
// what the Stop button and a real Esc do
js("window.__agentUI.setStop(1); 'ok'");
const s1 = JSON.parse(js(cue({ kind: 'click', selector: '#buy' })));
v6.push(['stopped: cue refuses; pill says Stopped with Resume', s1.stop === 1 && /Stopped/.test(ui('window.__agentUI.act.textContent')) && /Resume/.test(ui('window.__agentUI.stopBtn.textContent'))]);
at.push(['Stopped', stopAt()]);
js("window.__agentUI.setStop(0); 'ok'");
at.push(['Resumed', stopAt()]);
v6.push(['Stop keeps its place on the right-to-left test page: a new label, ✗, the small Stop, Stopped and Resumed ' + JSON.stringify(at), at.every(([, q]) => Math.abs(q.r - at[0][1].r) <= 1 && Math.abs(q.t - at[0][1].t) <= 1)]);
// lax (built in): the test stands in for the user's real Resume click (a script cannot make a trusted one)
const s2 = JSON.parse(js(cue({ kind: 'click', selector: '#buy', held: true })));
v6.push(['Resume: the held driver goes on', s2.stop === 0 && s2.found]);
js(syncJS());
// the page removes the overlay: a gate puts nothing back, a held one shows Stopped again
js("window.__agentUI.host.remove(); delete window.__agentUI; 'ok'");
const g0 = JSON.parse(js(cue({ kind: 'gate' })));
v6.push(['a gate after the page removed the overlay draws nothing', g0.stop === 0 && js("String(!document.getElementById('__agentOverlay'))") === 'true']);
const g1 = JSON.parse(js(cue({ kind: 'gate', held: true })));
v6.push(['while held, a gate puts the overlay back, Stopped, and refuses', g1.stop === 1 && /Stopped/.test(ui('window.__agentUI.act.textContent'))]);
js("window.__agentUI.setStop(0); 'ok'");
v6.push(['…until Resume is pressed there', JSON.parse(js(cue({ kind: 'gate', held: true }))).stop === 0]);
// Without lax (a new driver, key k1) only the proof of a real Resume click releases a held Stop.
js(cueJS({ test: true, kind: 'gate', held: true, key: 'k1', nonce: 'a' }));
js("window.__agentUI.setStop(0); window.__agentUI.resumed = 1; 'ok'");
const s3 = JSON.parse(js(cueJS({ test: true, kind: 'click', selector: '#buy', held: true, key: 'k1', nonce: 'b' })));
v6.push(['page code cannot release a Stop (setStop(0), resumed = 1)', s3.stop === 1 && !s3.proof && ui('window.__agentUI.stop') === 1]);
js("window.__agentUI.setStop(0); window.__agentUI.proof = function () { return 'forged'; }; 'ok'");
const s4 = JSON.parse(js(cueJS({ test: true, kind: 'gate', held: true, key: 'k1', nonce: 'c' })));
// the page finds the controller (a property of document) but cannot replace it, and calling it gives no proof
const ctl = JSON.parse(js("(function(){var n=Object.getOwnPropertyNames(document).filter(function(x){return x.indexOf('__dl')===0;}),k=n[n.length-1],c=document[k];"
  + "try{document[k]=function(){return '{\"stop\":0}';};}catch(e){}try{delete document[k];}catch(e){}"
  + "return JSON.stringify({n:n.length,same:document[k]===c,answer:c({kind:'gate',held:true,nonce:[1,2]})});})()"));
v6.push(['no page-made proof, and the controller cannot be replaced ' + JSON.stringify({ s4, ctl }), s4.stop === 1 && !s4.proof && ctl.n === 2 && ctl.same && ctl.answer === '{"stop":1}']);
js("window.__agentUI.setStop(0); 'ok'");
js(cue({ kind: 'click', selector: '#iconbtn' }));
v6.push(['icon-font text stays out of the label', ui('window.__agentUI.tag.textContent') === 'Click: Performance']);
js(syncJS());
js("document.getElementById('openDlg').click(); 'ok'"); await sleep(700);
v6.push(['re-raised above a dialog opened after the cue', ui("window.__agentUI.lastTop === document.getElementById('dlg') && window.__agentUI.host.matches(':popover-open')") === true]);
js("document.getElementById('dlg').close(); 'ok'");
// Risky words: the built-in ones are English action words; riskyWords (DAYLIGHT_RISKY_WORDS in the server) adds
// more. Whole words, any letter case, accents ignored, a dotted capital I and a dotless i read as i. The overlay
// takes the words when it is built, and a new key stands for a new driver, so each case builds it again.
let wordKey = 0;
const riskyOf = (label, words) => {
  js("document.getElementById('archive').textContent = " + JSON.stringify(label) + "; 'ok'");
  return JSON.parse(js(cueJS({ test: true, kind: 'click', selector: '#archive', key: 'w' + ++wordKey, riskyWords: words }))).risky;
};
const rw = [riskyOf('Archive all'), riskyOf('Archive all', ['ARCHIVE']), riskyOf('Archived', ['archive'])];
v6.push(['a word that is not built in is risky only through riskyWords, and only as a whole word ' + JSON.stringify(rw), rw.join() === '0,1,0']);
const rn = [riskyOf('Résumé builder', ['resume']), riskyOf('SUBM\u0130T'), riskyOf('subm\u0131t')];
v6.push(['risky words ignore accents; a dotted capital I and a dotless i read as i ' + JSON.stringify(rn), rn.join() === '1,1,1']);
js(syncJS());
for (const [label, pass] of v6) { ok += pass; out.push(`${pass ? 'PASS' : 'FAIL'}  ${label}`); }
const total = cases.length + 5 + track.length + v6.length;
console.log(out.join('\n')); console.log(`${ok}/${total} passed`);
process.exitCode = ok === total ? 0 : 1;
} finally { cleanup(); }
