// Daylight: the visible agent overlay.
// @ts-nocheck — most of this file is page code that builds its controller from dynamic properties.
// Before each page action a blue arrow glides to the target (80-260 ms, by distance) with a short
// label ("Click: CDC", "Type: 50"), corner brackets lock onto it, a status pill names the step (and the
// agent's optional `why`), a ring marks clicks, a box marks fields, keys show as keycaps, and a thin blue
// frame shows the page is being driven. After the action the pill shows ✓ / ✗, then "Thinking…" while
// the agent works out its next step (frame and pill stay ~25 s, the arrow fades); after that only a small
// Stop button stays at the top of the page.
// Control: the pill has a Stop button (Esc in the page does the same, except while the agent's own native
// key press runs), and so does the menu bar, outside the page. It holds every later page action, on any
// page, until the user resumes: with the menu bar item's "▶ Resume agent" at once, or on the page and then in
// a macOS dialog. A click on a Send /
// Pay / Delete style button (or a key press that sends) turns the arrow red and waits half a second
// (DAYLIGHT_RISK_MS); Stop is checked again after every wait, right before the action.
// Built to survive any site:
//  - closed shadow root on an aria-hidden, pointer-events:none host: page text, snapshots and clicks
//    never see it (only the Stop button takes clicks, also while an action runs); `all:initial` +
//    !important on the host so site CSS (fonts, RTL, resets) can't reach it
//  - shown as a manual popover, so it sits in the top layer above modal dialogs, popovers, fullscreen
//    and transformed ancestors (re-raised when the page opens one later); plain fixed overlay where
//    popovers are unsupported
//  - DOM calls only (no innerHTML) for Trusted Types pages like Gmail; inline CSSOM styles for CSP
//  - targets found in light DOM, open shadow roots and same-origin iframes, visible matches first;
//    the arrow stays anchored to its element every frame (scroll, reflow) and fades if it disappears;
//    while the action runs, the element that really gets the click / input / key takes the arrow
//  - typed text never reaches the page as it is: a preview of at most 28 characters once the page has
//    shown the field is an ordinary one, otherwise only its length (secret-looking fields, card- or
//    ID-like values, frames, typing with no target); reduced-motion respected; hidden for screenshots
//  - every cue failure is swallowed: only the user's Stop can hold an action. A cue the page could not run
//    (an error in the page) or answered with something that is not an answer (a broken overlay) is followed
//    by a bare Stop check that carries no agent text; a page that does not answer in time is not asked again.
// What a page can and cannot reach is described above agentInstall.
// index.js calls install(server, safari) right after `new McpServer(...)`, so it wraps every tool
// registered after it. DAYLIGHT_VISUAL=0 turns the overlay off, DAYLIGHT_SHOW_TAB=0 keeps agent tabs in
// the background.

import { randomBytes } from "node:crypto";
import { z } from "zod";

// Runs inside the page. Self-contained: it is serialised with toString(), so no outer references.
// The server's runJS flattens it to one line: semicolons everywhere, and comments only on their own lines.
// The arrow is anchored to an element, not to a screen point: a rAF loop keeps it on that element
// while the page scrolls or reflows, it fades out if the element goes away, and while the action
// runs, a capture listener moves it to whatever element actually receives the click / input / key,
// so a wrong guess about the target is corrected by the event itself.
// s: this call's spec (kind "gate" only checks Stop; s.held: the driver knows the user stopped the agent
// earlier). chan: the property of `document` that holds this driver's controller. k: what only the first
// build in a document reads (the driver's key, the extra words, test mode); never handed to a controller.
function agentCuePage(s, chan, k) {
  "use strict";
  var c = null;
  try { c = document[chan]; } catch (x) {}
  if (typeof c === "function") return c(s);
  // A Stop pressed just before the page went away lives on in this tab's sessionStorage (same site): "1", or "2" and the
  // number of the menu bar Resume let go last once an answer has reported it to the driver (stopped()); or "p" and the
  // proof of a Resume pressed here that the driver is confirming in its dialog (proofFor).
  var sv = "";
  try { sv = window.sessionStorage.getItem("__agentStop") || ""; } catch (x) {}
  var stored = sv === "1" || sv[0] === "2" || sv[0] === "p";
  // s.look: the session has no tab of its own, so this is the user's tab: answer, never draw.
  if (s.look || (s.kind === "gate" && !s.held && !stored)) return '{"stop":0}';
  try { return agentInstall(document, window)(s); } catch (err) { return "err"; }

  // Builds the overlay once per document and returns its controller. A page shares this JS world, so
  // this raises the bar for page scripts; it is not a wall.
  //  - The controller is reachable only as document[chan], a random name per driver, neither writable
  //    nor configurable. It answers strings and hands out no element, no state and no shadow root.
  //    window.__agentUI exists only in test mode (k.test).
  //  - The driver's specs and the objects here have no prototype, so getters a page puts on
  //    Object.prototype never see them; answers are put together as strings, not with JSON.stringify.
  //  - The driver's key comes once per document, as char codes in k, never in a spec, and the Resume
  //    proof is hashed with operators only (agentMix), so no built-in ever sees the key.
  //  - Built-ins and DOM methods are taken at this first install: the overlay's own nodes and its
  //    shadow root get private copies of their prototype chains (own), so DOM methods a page patches
  //    later never see them.
  // Left to a page: it can hide, cover or restyle the host, swallow the user's Stop click or Esc before
  // the overlay sees it, break the overlay so a Stop pressed there goes unseen, clear or change what is
  // stored of presses made just before the page changed, and find and call the controller (other words in
  // the pill, Stop set, a pending Resume used up, a Stop the driver has not read, or the wait that follows a
  // Resume of one, let go with s.release).
  // Built-ins it patched BEFORE this install see what they are given here, the Stop button's listener
  // included, and with that listener page code can fake the Resume click; page code can also answer in
  // place of the controller. Neither releases a Stop: the driver confirms every Resume outside the page,
  // also one of a Stop it has not read yet. The menu bar's Stop is out of the page's reach.
  function agentInstall(d, W) {
    var OP = Object.prototype, def = Object.defineProperty, gopd = Object.getOwnPropertyDescriptor, getProto = Object.getPrototypeOf,
      setProto = Object.setPrototypeOf, create = Object.create, ownKeys = Reflect.ownKeys, apply = Reflect.apply, now = Date.now,
      has = Object.hasOwn || function (o, n) { return apply(OP.hasOwnProperty, o, [n]); },
      mkEl = d.createElement, mkNS = d.createElementNS, EP = W.Event && W.Event.prototype,
      preventDef = EP && EP.preventDefault, stopProp = EP && EP.stopPropagation;
    var key = k.key || [], lax = !!k.lax, test = !!k.test, resumedOk = 0, reduce = false;
    // the overlay's own nodes get private copies of their prototype chains, one copy per original prototype
    var protos = { __proto__: null }, copies = { __proto__: null }, nProtos = 0;
    var own = function (o) {
      var p = getProto(o), i, j;
      for (i = 0; i < nProtos; i++) if (protos[i] === p) return setProto(o, copies[i]);
      var chain = { __proto__: null }, n = 0, q = p, copy = null;
      while (q && q !== OP) { chain[n++] = q; q = getProto(q); }
      for (i = n - 1; i >= 0; i--) {
        var level = create(copy), names = ownKeys(chain[i]);
        for (j = 0; j < names.length; j++) {
          // only the descriptor's own fields: a page's getter on Object.prototype ("get", "value") must not join in
          var dsc = gopd(chain[i], names[j]), nd = { __proto__: null, configurable: true };
          if (has(dsc, "get") || has(dsc, "set")) { nd.get = dsc.get; nd.set = dsc.set; } else { nd.value = dsc.value; nd.writable = true; }
          try { def(level, names[j], nd); } catch (x) {}
        }
        copy = level;
      }
      protos[nProtos] = p; copies[nProtos++] = copy;
      return setProto(o, copy);
    };
    // an overlay another driver built (or an earlier run left) goes; a Stop pressed on it is in sessionStorage
    try { var old = d.getElementById("__agentOverlay"); if (old) old.remove(); } catch (x) {}
    try { reduce = W.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}
    var host = apply(mkEl, d, ["div"]);
    host.id = "__agentOverlay";
    host.setAttribute("aria-hidden", "true");
    ("all:initial;position:fixed;inset:0;top:0;left:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:transparent;overflow:visible;" +
      "pointer-events:none;z-index:2147483647;display:block;max-width:none;max-height:none;direction:ltr;color-scheme:light;transform:none;filter:none;opacity:1;visibility:visible")
      .split(";").forEach(function (decl) {
        var i = decl.indexOf(":");
        if (i > 0) host.style.setProperty(decl.slice(0, i).trim(), decl.slice(i + 1).trim(), "important");
      });
    if (typeof host.showPopover === "function") host.setAttribute("popover", "manual");
    var root = host.attachShadow ? own(host.attachShadow({ __proto__: null, mode: "closed" })) : host;
    // told: the driver has been told of the Stop now set (an answer said so). left: leave() took the overlay off.
    // asking: "p" and the proof of a Resume the driver is confirming in its dialog (proofFor). rel: the menu bar Resume let go last;
    // relHere: let go in this document (rel can come from the last page of the site, under a server that has since restarted).
    var ui = { __proto__: null, host: host, n: 0, lastTop: null, anchor: null, watch: null, words: null, on: false, small: false, cx: null, cy: null,
      stop: 0, told: 0, asking: "", rel: 0, relHere: 0, left: 0, resumed: 0, busy: 0, busyFrom: 0, keyUntil: 0 };
    var mk = ui.mk = function (tag, css, parent) {
      var e = own(apply(mkEl, d, [tag]));
      if (css) e.style.cssText = css;
      (parent || root).appendChild(e);
      return e;
    };
    ui.cut = function (t, n) {
      t = String(t == null ? "" : t).replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").replace(/\s+/g, " ").trim();
      return t.length > n ? t.slice(0, n - 1) + "…" : t;
    };
    // the element's words in their own letter case ("Open dialog", not CSS text-transform's "OPEN DIALOG")
    ui.text = function (e, n) {
      var it0 = e.innerText || "", tc0 = e.textContent || "", it1 = it0, tc1 = tc0;
      // icon fonts (Material "trending_up", "home"): their ligature text is hidden from screen readers, so from the label too
      try {
        var hid = e.querySelectorAll ? e.querySelectorAll("[aria-hidden=true]") : [];
        for (var i = 0; i < hid.length && i < 20; i++) {
          var h = hid[i].textContent || "";
          if (h.trim()) { it1 = it1.replace(h.trim(), " "); tc1 = tc1.replace(h.trim(), " "); }
        }
      } catch (x) {}
      var it = ui.cut(it1, n) || ui.cut(it0, n), tc = ui.cut(tc1, n) || ui.cut(tc0, n);
      return it && it === it.toUpperCase() && it !== it.toLowerCase() && tc.toUpperCase() === it ? tc : it;
    };
    ui.visible = function (e) {
      if (!e || !e.getClientRects || !e.isConnected || e.getClientRects().length === 0) return false;
      var r = e.getBoundingClientRect();
      return r.width > 0 || r.height > 0;
    };
    ui.nameOf = function (e, max) {
      // the page itself (an x / y point on no element of its own) has no name, not all of its text
      if (!e || !e.getAttribute || e === d.body || e === d.documentElement) return "";
      var lab = "", by = "";
      try { lab = e.labels && e.labels[0] && e.labels[0].innerText; } catch (x) {}
      // aria-labelledby comes first: a custom dropdown is named by its field label ("Age"), plus its own value
      try {
        (e.getAttribute("aria-labelledby") || "").split(/\s+/).forEach(function (id) {
          var r = id && e.getRootNode().getElementById(id);
          if (r) by += " " + (r === e ? ui.text(e, 40) : r.innerText || r.textContent || "");
        });
      } catch (x) {}
      var own0 = ui.cut(by, 60) || e.getAttribute("aria-label") || lab || e.getAttribute("placeholder") || (e.tagName === "SELECT" ? "" : ui.text(e, 60)) || e.getAttribute("title") || e.getAttribute("alt");
      // an icon-only button or link is named by its icon
      var ic = own0 || !e.querySelector ? null : e.querySelector("[aria-label],[alt],[title]");
      if (ic) own0 = ic.getAttribute("aria-label") || ic.getAttribute("alt") || ic.getAttribute("title");
      return ui.cut(own0 || e.getAttribute("name") || (ui.isSecret(e) ? "" : e.value) || "", max || 30);
    };
    // The page's text and the driver's words go through one normalisation: lowercase, NFKD, combining
    // marks dropped, dotless i as i. more(): the driver's extra words (DAYLIGHT_RISKY_WORDS,
    // DAYLIGHT_SECRET_WORDS), normalised the same way and escaped, as "|word|word".
    var norm = function (t) { return String(t).toLowerCase().normalize("NFKD").replace(/\p{M}+/gu, "").replace(/\u0131/g, "i"); };
    var more = function (list) {
      var out = "";
      (Array.isArray(list) ? list : []).forEach(function (w) {
        w = norm(w).replace(/\s+/g, " ").trim();
        if (w) out += "|" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      });
      return out;
    };
    // A password field, or a field whose name, id, label, placeholder or autocomplete says secret
    // (k.secretField, the driver's SECRET_FIELD, plus DAYLIGHT_SECRET_WORDS, matched anywhere in them).
    var SECRET = new RegExp(String(k.secretField || "(?!)") + more(k.secretWords), "i");
    ui.isSecret = function (e) {
      if (!e || !e.getAttribute) return false;
      return e.type === "password" || SECRET.test(norm([e.autocomplete, e.name, e.id, e.getAttribute("aria-label"), e.getAttribute("placeholder")].join(" ")));
    };
    // Sends, pays, deletes, publishes: worth a red arrow and a short chance to press Stop. The built-in
    // words are English; k.riskyWords (DAYLIGHT_RISKY_WORDS) adds more, in any language, as whole words.
    var RISKY = new RegExp("(^|[^\\p{L}\\p{N}])(send|pay|buy|purchase|checkout|place order|complete order|delete|remove|confirm|" +
      "publish|post|transfer|unsubscribe|deactivate|close account|reset|submit" + more(k.riskyWords) + ")($|[^\\p{L}\\p{N}])", "u");
    ui.isRisky = function (t) { return !!t && RISKY.test(norm(t)); };
    try {
      var sh = new CSSStyleSheet();
      sh.replaceSync("@keyframes agR{0%{transform:scale(1);opacity:.75}100%{transform:scale(2.8);opacity:0}}.b:hover{background:rgba(255,255,255,.3)!important}");
      root.adoptedStyleSheets = [sh];
    } catch (e) {}
    var font = "-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif";
    // a thin line round the page, blue while the agent drives it and red while it is stopped (no glow)
    var FRAME = "inset 0 0 0 2px rgba(0,113,227,.9)";
    var FRAME_STOP = "inset 0 0 0 2px rgba(220,38,38,.9)";
    ui.frame = mk("div", "position:absolute;inset:0;opacity:0;transition:opacity .3s;box-shadow:" + FRAME);
    // Anchored by its right edge (the right end of a centred 600 px column, 3vw from the edge when narrower), with
    // Stop as its last child, at its top: no label, ✓ / ✗, small Stop or wrapped line moves Stop, so a click aimed
    // at it never lands on the page below the place it had; what does not fit spills out on the left (flex-end).
    // It slides only up and down (translateY).
    ui.pill = mk("div", "position:absolute;top:12px;right:max(3vw,calc(50vw - 300px));transform:translateY(-160%);opacity:0;transition:transform .38s cubic-bezier(.2,.9,.3,1.15),opacity .3s;" +
      "display:flex;align-items:center;justify-content:flex-end;gap:8px;max-width:min(600px,94vw);box-sizing:border-box;padding:6px 6px 6px 11px;border-radius:999px;background:rgba(22,22,24,.9);" +
      "-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);color:#fff;font:500 13px/1.25 " + font + ";letter-spacing:normal;text-align:left;" +
      "box-shadow:0 8px 28px rgba(0,0,0,.28),0 0 0 1px rgba(255,255,255,.1);white-space:nowrap");
    ui.dot = mk("span", "position:relative;width:8px;height:8px;border-radius:50%;background:#0a84ff;flex:none", ui.pill);
    // pulse on transform + opacity only (compositor), and only while the overlay is shown
    ui.pulse = mk("span", "position:absolute;inset:0;border-radius:50%;background:inherit;will-change:transform,opacity;animation:agR 1.2s ease-out infinite", ui.dot);
    // a long name is cut to what the pill leaves it: the rest needs 95 px plus the step's and Stop's text, about 7em
    // (more with Safari's minimum font size), so the name never makes the pill spill over
    ui.who = mk("b", "font-weight:700;flex:none;max-width:calc(min(600px,94vw) - 95px - 7em);overflow:hidden;text-overflow:ellipsis", ui.pill);
    ui.who.textContent = String(k.agent || "Agent");
    ui.act = mk("span", "color:rgba(255,255,255,.92);overflow:hidden;text-overflow:ellipsis;min-width:0", ui.pill);
    ui.step = mk("span", "flex:none;padding:2px 8px;border-radius:999px;background:rgba(10,132,255,.28);color:#9ccaff;font-weight:700;font-size:11px", ui.pill);
    ui.stopBtn = mk("span", "flex:none;align-self:flex-start;padding:4px 11px;border-radius:999px;background:rgba(255,255,255,.15);color:#fff;font-weight:600;font-size:12px;" +
      "cursor:pointer;pointer-events:auto;user-select:none;-webkit-user-select:none", ui.pill);
    ui.stopBtn.className = "b";
    ui.stopBtn.textContent = "■ Stop";
    ui.stopBtn.addEventListener("click", function (ev) {
      if (!ev.isTrusted) return;
      try { apply(preventDef, ev, []); apply(stopProp, ev, []); } catch (x) {}
      // The second click of a double click lands on "▶ Resume", where Stop just was: it never resumes (a Stop is
      // never ignored, so a double click on Resume ends stopped). Only a click of its own resumes.
      if (ui.stop && ev.detail > 1) return;
      // 2: a Resume of a Stop the driver has read, 1: of one it has not read yet
      if (ui.stop) resumedOk = ui.told ? 2 : 1;
      ui.setStop(ui.stop ? 0 : 1);
    });
    ui.cur = mk("div", "position:absolute;left:0;top:0;width:30px;height:30px;opacity:0;will-change:transform;filter:drop-shadow(0 3px 5px rgba(0,0,0,.35))");
    var NS = "http://www.w3.org/2000/svg", svg = own(apply(mkNS, d, [NS, "svg"]));
    svg.setAttribute("width", "30"); svg.setAttribute("height", "30"); svg.setAttribute("viewBox", "0 0 24 24");
    svg.style.cssText = "display:block;overflow:visible;transform-origin:3.75px 2.5px;transition:transform .13s ease-out";
    var p = own(apply(mkNS, d, [NS, "path"]));
    p.setAttribute("d", "M3 2l7.5 19 2.6-7.9L21 10.5z"); p.setAttribute("fill", "#0071e3");
    p.setAttribute("stroke", "#fff"); p.setAttribute("stroke-width", "1.7"); p.setAttribute("stroke-linejoin", "round");
    svg.appendChild(p);
    var hl = own(apply(mkNS, d, [NS, "path"]));
    hl.setAttribute("d", "M5.2 5.2l4.9 12.3 1-3.1"); hl.setAttribute("fill", "none");
    hl.setAttribute("stroke", "#7fbfff"); hl.setAttribute("stroke-width", "1.3"); hl.setAttribute("stroke-linecap", "round");
    svg.appendChild(hl);
    ui.cur.appendChild(svg);
    // white on #0071e3→#0052a8 is 4.7-7.6:1 (AA); the risky red #dc2626→#991b1b is 4.8-8.3:1
    var TAG = "linear-gradient(135deg,#0071e3,#0052a8)", TAG_RISK = "linear-gradient(135deg,#dc2626,#991b1b)";
    ui.tag = mk("div", "position:absolute;left:24px;top:24px;box-sizing:border-box;padding:4px 10px;border-radius:999px;background:" + TAG + ";color:#fff;" +
      "font:600 12px/1.25 " + font + ";letter-spacing:normal;white-space:nowrap;max-width:280px;overflow:hidden;text-overflow:ellipsis;" +
      "box-shadow:0 3px 10px rgba(0,40,100,.4),inset 0 0 0 1px rgba(255,255,255,.22)", ui.cur);
    ui.home = d.body && d.body.parentNode === d.documentElement ? d.documentElement : (d.body || d.documentElement);
    ui.home.appendChild(host);

    // Glide time grows with distance: short hops are quick, long ones stay readable. 0 = no glide.
    ui.glideFor = function (dist) { return reduce || dist < 4 ? 0 : Math.round(Math.min(260, 80 + dist * 0.3)); };
    // the arrow tip sits at (3,2) in the 30px box; returns how long the glide takes
    ui.moveTo = function (x, y, glide) {
      var dur = glide && ui.cx != null ? ui.glideFor(Math.hypot(x - ui.cx, y - ui.cy)) : 0;
      ui.cur.style.transition = dur ? "transform " + dur + "ms cubic-bezier(.22,.8,.3,1),opacity .2s" : "opacity .2s";
      ui.cur.style.transform = "translate(" + (x - 3) + "px," + (y - 2) + "px)";
      ui.cx = x; ui.cy = y;
      var tw = ui.tag.offsetWidth || 120;
      ui.tag.style.left = (x + 24 + tw > innerWidth - 8 ? -tw - 6 : 24) + "px";
      ui.tag.style.top = (y + 52 > innerHeight ? -26 : 24) + "px";
      return dur;
    };
    var sx = s.from && s.from.x != null ? Math.min(Math.max(s.from.x, 0), innerWidth) : innerWidth / 2;
    var sy = s.from && s.from.y != null ? Math.min(Math.max(s.from.y, 0), innerHeight) : innerHeight - 90;
    ui.moveTo(sx, sy, false);
    ui.cur.getBoundingClientRect();

    ui.boxOf = function (a) {
      var r = a.el.getBoundingClientRect(), ox = 0, oy = 0;
      for (var i = 0; i < a.frames.length; i++) {
        var f = a.frames[i], fr = f.getBoundingClientRect();
        ox += fr.left + f.clientLeft; oy += fr.top + f.clientTop;
      }
      return { __proto__: null, left: r.left + ox, top: r.top + oy, width: r.width, height: r.height };
    };
    ui.anchorPoint = function () {
      var a = ui.anchor;
      if (!a) return null;
      if (a.pt) return a.pt;
      var b = ui.boxOf(a);
      return { __proto__: null, x: b.left + Math.min(b.width / 2, Math.max(b.width - 6, 0)), y: b.top + b.height / 2, box: b };
    };
    var hue = function () { return ui.risky ? "#dc2626" : "#0071e3"; };
    ui.ring = function (q, size) {
      var c = hue();
      [0, 120].forEach(function (delay) {
        setTimeout(function () {
          var m = mk("div", "position:absolute;left:" + q.x + "px;top:" + q.y + "px;width:8px;height:8px;box-sizing:border-box;border:2px solid " + c + ";border-radius:50%;" +
            "transform:translate(-50%,-50%);opacity:.95;transition:all .55s cubic-bezier(.2,.8,.3,1)");
          m.getBoundingClientRect();
          m.style.width = size + "px"; m.style.height = size + "px"; m.style.opacity = "0";
          setTimeout(function () { m.remove(); }, 700);
        }, delay);
      });
    };
    ui.frameBox = function (b) {
      var m = mk("div", "position:absolute;left:" + (b.left - 4) + "px;top:" + (b.top - 4) + "px;width:" + (b.width + 8) + "px;height:" + (b.height + 8) + "px;box-sizing:border-box;" +
        "border:2px solid #0071e3;border-radius:9px;box-shadow:0 0 0 5px rgba(0,113,227,.16);opacity:1;transition:opacity .5s ease 1.1s");
      m.getBoundingClientRect();
      m.style.opacity = "0";
      setTimeout(function () { m.remove(); }, 1800);
    };
    // Corner brackets close in on the target while the arrow glides to it.
    ui.lock = function (b, dur) {
      if (ui.lockEl) ui.lockEl.remove();
      if (b.width < 1 || (b.width > innerWidth * 0.8 && b.height > innerHeight * 0.6)) return;
      var t = Math.max(dur, 140), c = hue();
      var m = ui.lockEl = mk("div", "position:absolute;left:" + (b.left - 6) + "px;top:" + (b.top - 6) + "px;width:" + (b.width + 12) + "px;height:" + (b.height + 12) + "px;" +
        (reduce ? "opacity:0;transition:opacity .15s" : "transform:scale(1.3);opacity:0;transition:transform " + t + "ms cubic-bezier(.2,.8,.3,1),opacity " + t + "ms"));
      ["left:0;top:0;border-width:2.5px 0 0 2.5px;border-radius:4px 0 0 0", "right:0;top:0;border-width:2.5px 2.5px 0 0;border-radius:0 4px 0 0",
        "left:0;bottom:0;border-width:0 0 2.5px 2.5px;border-radius:0 0 0 4px", "right:0;bottom:0;border-width:0 2.5px 2.5px 0;border-radius:0 0 4px 0"]
        .forEach(function (pos) { mk("div", "position:absolute;width:11px;height:11px;box-sizing:border-box;border-style:solid;border-color:" + c + ";" + pos, m); });
      m.getBoundingClientRect();
      m.style.transform = "scale(1)"; m.style.opacity = "1";
      setTimeout(function () { m.style.transition = "opacity .3s"; m.style.opacity = "0"; }, t + 420);
      setTimeout(function () { m.remove(); }, t + 800);
    };
    // the arrow presses in for a moment when it clicks
    ui.squeeze = function () {
      if (reduce) return;
      svg.style.transform = "scale(.8)";
      setTimeout(function () { svg.style.transform = ""; }, 130);
    };
    ui.mark = function (kind) { ui.markAt(ui.anchorPoint(), kind); };
    ui.markAt = function (q, kind) {
      if (!q || kind === "none") return;
      if (kind === "click" || kind === "dbl" || kind === "right" || kind === "upload" || kind === "drop") { ui.ring(q, 52); ui.squeeze(); }
      else if (kind === "hover" || kind === "drag") ui.ring(q, 34);
      else if (q.box && kind !== "scrollto") ui.frameBox(q.box);
    };
    // lead: the cue's own target (brackets lock on); returns the glide time
    ui.anchorTo = function (loc, kind, lead) {
      ui.anchor = loc;
      var q = ui.anchorPoint();
      if (!q) return 0;
      ui.cur.style.opacity = "1";
      var dur = ui.moveTo(q.x, q.y, true);
      ui.lostAt = 0;
      if (lead && q.box && /^(click|dbl|right|upload|drag)$/.test(kind)) ui.lock(q.box, dur);
      // A click often replaces its own button (submit, "Calculate"): ring where it was anyway.
      setTimeout(function () { if (ui.anchor === loc) ui.mark(kind); else ui.markAt(q, kind); }, dur);
      return dur;
    };
    ui.label = function (tagText, actText) {
      ui.tag.textContent = tagText;
      ui.tag.style.display = tagText ? "block" : "none";
      ui.act.style.whiteSpace = "";
      ui.act.textContent = actText;
    };
    ui.say = function (tagText, actText) {
      ui.label(tagText, actText);
      ui.step.textContent = String(++ui.n);
      ui.step.style.background = "rgba(10,132,255,.28)"; ui.step.style.color = "#9ccaff";
    };
    ui.tone = function (risky) {
      ui.risky = risky;
      p.setAttribute("fill", risky ? "#dc2626" : "#0071e3");
      hl.setAttribute("stroke", risky ? "#fca5a5" : "#7fbfff");
      ui.tag.style.background = risky ? TAG_RISK : TAG;
      ui.dot.style.background = risky ? "#ef4444" : "#0a84ff";
    };
    var KEYS = { __proto__: null, meta: "⌘", command: "⌘", cmd: "⌘", controlormeta: "⌘", control: "Ctrl", ctrl: "Ctrl", shift: "⇧", alt: "⌥", option: "⌥",
      enter: "↵ Enter", "return": "↵ Enter", escape: "Esc", esc: "Esc", backspace: "⌫", "delete": "Del", tab: "⇥ Tab", " ": "Space", space: "Space",
      arrowup: "↑", up: "↑", arrowdown: "↓", down: "↓", arrowleft: "←", left: "←", arrowright: "→", right: "→", pageup: "PgUp", pagedown: "PgDn" };
    // keycaps at the bottom of the screen for key presses
    ui.keycap = function (combo) {
      if (ui.keys) ui.keys.remove();
      var box = ui.keys = mk("div", "position:absolute;left:50%;bottom:28px;transform:translate(-50%,0);display:flex;gap:6px;opacity:1;transition:opacity .3s");
      combo.split(/\+(?=.)/).forEach(function (k1) {
        mk("span", "min-width:30px;box-sizing:border-box;padding:7px 10px;border-radius:8px;background:rgba(22,22,24,.92);color:#fff;text-align:center;" +
          "font:600 15px/1 " + font + ";letter-spacing:normal;box-shadow:0 3px 0 rgba(0,0,0,.45),0 6px 18px rgba(0,0,0,.25),inset 0 0 0 1px rgba(255,255,255,.18)", box)
          .textContent = KEYS[k1.toLowerCase()] || (k1.length === 1 ? k1.toUpperCase() : k1);
      });
      setTimeout(function () { box.style.opacity = "0"; }, 1300);
      setTimeout(function () { box.remove(); if (ui.keys === box) ui.keys = null; }, 1700);
    };
    ui.pulseRate = function (ms) {
      ui.pulse.style.animationName = ms && !reduce ? "agR" : "none";
      if (ms) ui.pulse.style.animationDuration = ms + "ms";
    };
    // The Stop button takes clicks all the time, except at a point an action of the agent's aims at (x / y):
    // a native press there would press Stop, and a synthetic click or hover would land on the overlay, not the
    // page. It lets that action through while it runs, and takes clicks through the glide and the risky wait:
    // a native press from `delay` ms on, a synthetic one from the driver's last Stop check on (the gate with
    // `through` it sends right before the action; its point lookup runs whatever this page's timers do, and a
    // background tab throttles them), or at once (delay 0) when no such check comes.
    ui.setBusy = function (on, delay) {
      ui.busyFrom = on ? now() + Math.max(0, (delay || 0) - 30) : 0;
      ui.busy = on ? ui.busyFrom + 15000 : 0;
      ui.busyPE();
      if (on && delay) setTimeout(ui.busyPE, delay);
    };
    ui.isBusy = function () { var t = now(); return !!ui.busy && t >= ui.busyFrom && t < ui.busy; };
    ui.busyPE = function () {
      var pe = ui.isBusy() ? "none" : "auto";
      if (pe !== ui.pe) { ui.pe = pe; ui.stopBtn.style.pointerEvents = pe; }
    };
    // Stop's resting place, from layout (the pill's slide left out): a pill still sliding in, or held at the start of
    // its slide in a tab WebKit does not show, gives the answer a settled one gives.
    ui.under = function (q) {
      var h = host.getBoundingClientRect(), b = ui.stopBtn, x = h.left + ui.pill.offsetLeft + b.offsetLeft, y = h.top + ui.pill.offsetTop + b.offsetTop;
      return q.x >= x - 4 && q.x <= x + b.offsetWidth + 4 && q.y >= y - 4 && q.y <= y + b.offsetHeight + 4;
    };

    // Stay in the top layer, and above anything that entered it after us (modal dialog, popover, fullscreen).
    // attach: a driver's call, which puts back a host the page removed; timers never do, so an overlay
    // another driver replaced stays gone.
    ui.raise = function (attach) {
      if (!host.isConnected && !attach) return;
      if (!ui.home || !ui.home.isConnected) ui.home = d.body && d.body.parentNode === d.documentElement ? d.documentElement : (d.body || d.documentElement);
      if (typeof host.showPopover !== "function") { if (!host.isConnected) ui.home.appendChild(host); return; }
      var open = false, top = null;
      try { open = host.matches(":popover-open"); } catch (e) {}
      ["dialog:modal", "[popover]:popover-open", ":fullscreen", ":-webkit-full-screen"].forEach(function (q) {
        if (top) return;
        try { var list = d.querySelectorAll(q); for (var i = list.length - 1; i >= 0 && !top; i--) if (list[i] !== host) top = list[i]; } catch (e) {}
      });
      // A modal dialog makes the rest of the page inert, the Stop button included: sit inside the dialog
      // while it is open (the top layer still draws it above), back home once it closes.
      var want = top && top.tagName === "DIALOG" ? top : ui.home;
      if (want && host.parentNode !== want) {
        try { want.appendChild(host); open = false; } catch (e) {}
        if (want !== ui.home) top.addEventListener("close", function () { ui.raise(false); }, { once: true });
      }
      try {
        if (!open) host.showPopover();
        else if (top && top !== ui.lastTop) { host.hidePopover(); host.showPopover(); }
      } catch (e) {}
      ui.lastTop = top;
    };

    // Every frame while shown: follow the anchor, drop it when it leaves the page; twice a second, re-raise.
    var tick = function () {
      if (!ui.on || !host.isConnected) { ui.ticking = false; return; }
      var t = now();
      if (t - (ui.lastRaise || 0) > 500) { ui.lastRaise = t; ui.raise(false); }
      if (ui.busy && t > ui.busy) ui.setBusy(false); else ui.busyPE();
      var a = ui.anchor;
      if (a && !a.pt) {
        if (!ui.visible(a.el)) {
          var again = null;
          if (ui.relocate && t - (ui.lastRelocate || 0) > 150) { ui.lastRelocate = t; again = ui.relocate(); }
          if (again) { ui.anchor = again; ui.lostAt = 0; }
          else {
            // Stay on the spot a moment so a click that removes its own element is still seen.
            if (!ui.lostAt) ui.lostAt = t;
            if (t - ui.lostAt > 700) { ui.anchor = null; ui.lostAt = 0; ui.cur.style.opacity = "0"; }
          }
        } else {
          ui.lostAt = 0;
          var q = ui.anchorPoint();
          if (ui.cx == null || Math.abs(q.x - ui.cx) > 1 || Math.abs(q.y - ui.cy) > 1) ui.moveTo(q.x, q.y, false);
        }
      }
      W.requestAnimationFrame(tick);
    };
    ui.startTick = function () { if (!ui.ticking) { ui.ticking = true; W.requestAnimationFrame(tick); } };

    // The element that really receives the action's event corrects the arrow.
    var CLICKY = /^(pointerdown|mousedown|click|contextmenu|dblclick)$/, HOVERY = /^(pointerover|mouseover)$/, KEYY = /^keydown$/, INPUTY = /^(focusin|beforeinput|input|change)$/;
    var onEvent = function (ev) {
      var w = ui.watch;
      if (!w || now() > w.until) return;
      var kd = w.kind, re = kd === "click" || kd === "dbl" || kd === "right" || kd === "upload" ? CLICKY : kd === "hover" ? HOVERY : kd === "key" ? KEYY :
        kd === "fill" || kd === "select" || kd === "type" || kd === "clear" ? INPUTY : null;
      if (!re || !re.test(ev.type)) return;
      // Safari's tools send synthetic events; a real (trusted) one is the person, unless the action itself is
      // trusted input (Playwright, safari_native_*)
      if (ev.isTrusted && !w.trusted) return;
      var t = ev.composedPath ? ev.composedPath()[0] : ev.target;
      if (t && t.nodeType === 3) t = t.parentElement;
      if (!t || t.nodeType !== 1 || t === host || !ui.visible(t)) return;
      // A text field fires "change" late, as focus leaves it for the next target: not this action's element.
      if (ev.type === "change" && (t.tagName === "TEXTAREA" || (t.tagName === "INPUT" && !/^(checkbox|radio|file|range|color)$/i.test(t.type)))) return;
      // one correction per action
      w.until = 0;
      var a = ui.anchor;
      // guess was right
      if (a && !a.frames.length && !a.pt && (a.el === t || a.el.contains(t) || t.contains(a.el))) return;
      ui.anchorTo({ __proto__: null, el: t, frames: [] }, kd);
    };
    ["pointerdown", "mousedown", "click", "contextmenu", "dblclick", "pointerover", "mouseover", "keydown", "focusin", "beforeinput", "input", "change"]
      .forEach(function (type) { d.addEventListener(type, onEvent, true); });
    // A real Esc from the user = Stop, as long as the overlay is on the page, except while the agent's own
    // trusted key press runs (safari_native_keyboard sending Escape).
    d.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && ev.isTrusted && host.isConnected && !ui.stop && !(now() < ui.keyUntil)) ui.setStop(1);
    }, true);

    // Stop / Resume. Stopped: red frame, no arrow, pill stays until the user presses Resume.
    ui.setStop = function (on) {
      ui.stop = on ? 1 : 0;
      ui.told = 0;
      ui.asking = "";
      if (on) resumedOk = 0;
      // Playwright: tell the driver at once (a dialog or a busy page can keep its next check from reading it)
      if (on) { try { if (typeof W.__agentStopped === "function") W.__agentStopped(1); } catch (x) {} }
      // survives the page being replaced right after the press (same site, this tab), and so does a Stop the user resumed
      // before the driver read it (resumedOk 1): the next page then shows it Stopped, so that Resume is not lost unconfirmed
      try { if (on) W.sessionStorage.setItem("__agentStop", "1"); else if (resumedOk !== 1) W.sessionStorage.removeItem("__agentStop"); } catch (x) {}
      if (on) {
        clearTimeout(ui.idleTimer); clearTimeout(ui.calmTimer);
        ui.watch = null; ui.anchor = null; ui.words = null; ui.keyUntil = 0;
        ui.shrink(false);
        ui.cur.style.opacity = "0";
        ui.act.textContent = "Stopped · no more actions will run";
        ui.step.style.display = "none";
        ui.stopBtn.textContent = "▶ Resume";
        ui.dot.style.background = "#ef4444";
        ui.pulseRate(0);
        ui.frame.style.boxShadow = FRAME_STOP;
        host.style.setProperty("display", "block", "important");
        ui.raise(false);
        ui.frame.style.opacity = "1"; ui.pill.style.opacity = "1"; ui.pill.style.transform = "translateY(0)";
        ui.on = true; ui.setBusy(false); ui.startTick();
      } else {
        ui.resumed = 1;
        // A Resume goes on only once the user confirms it outside the page, also one of a Stop the driver has not
        // read yet. One line, like every other state, so the pill keeps its height and Stop its place (the menu bar
        // item's Resume, which needs no dialog, is in the README and in STOP_MSG).
        ui.act.textContent = "Resumed · a macOS dialog will ask you to confirm";
        ui.step.style.display = "";
        ui.stopBtn.textContent = "■ Stop";
        ui.dot.style.background = "#0a84ff";
        ui.pulseRate(2400);
        ui.frame.style.boxShadow = FRAME;
        ui.idle(25000);
      }
    };
    // After the action: ✓ / ✗, then "Thinking…" with the arrow faded; after 25 s idle only a small Stop stays.
    ui.settle = function (ok, err) {
      ui.setBusy(false);
      var n = ui.n;
      if (ok === false) {
        ui.step.textContent = "✗"; ui.step.style.background = "rgba(239,68,68,.32)"; ui.step.style.color = "#fecaca";
        ui.act.textContent = "✗ " + ui.cut(err || "Failed", 60);
      } else if (ok) {
        ui.step.textContent = "✓ " + n; ui.step.style.background = "rgba(34,197,94,.26)"; ui.step.style.color = "#bbf7d0";
      }
      clearTimeout(ui.calmTimer);
      ui.calmTimer = setTimeout(function () {
        if (ui.n !== n || ui.stop) return;
        ui.cur.style.opacity = "0"; ui.anchor = null;
        ui.act.textContent = "Thinking…";
        ui.pulseRate(2400);
      }, ok === false ? 2600 : 1500);
      ui.idle(25000);
    };
    // The small Stop: only the dot and the Stop button, re-raised once a second above dialogs the page opens.
    ui.shrink = function (on) {
      ui.small = !!on;
      var disp = on ? "none" : "";
      ui.who.style.display = disp; ui.act.style.display = disp; ui.step.style.display = disp;
      // only the left padding: the top and right ones hold Stop where it was
      ui.pill.style.paddingLeft = on ? "9px" : "11px";
      clearInterval(ui.smallTimer);
      if (on) ui.smallTimer = setInterval(function () { if (!host.isConnected) clearInterval(ui.smallTimer); else ui.raise(false); }, 1000);
    };
    ui.hideAll = function () {
      if (ui.stop) return;
      ui.on = false; ui.watch = null; ui.anchor = null;
      ui.setBusy(false);
      ui.cur.style.opacity = "0"; ui.frame.style.opacity = "0";
      ui.shrink(true);
      ui.pill.style.opacity = "1"; ui.pill.style.transform = "translateY(0)";
      setTimeout(function () { if (!ui.on) ui.pulseRate(0); }, 400);
    };
    ui.idle = function (ms) {
      clearTimeout(ui.idleTimer);
      if (!ui.stop) ui.idleTimer = setTimeout(ui.hideAll, ms);
    };
    // The agent moves to another tab: the overlay goes, so no Stop stays here that the driver no longer
    // reads. The next cue in this document puts it back.
    ui.leave = function () {
      ui.on = false; ui.watch = null; ui.anchor = null; ui.words = null; ui.keyUntil = 0;
      ui.setBusy(false);
      clearTimeout(ui.idleTimer); clearTimeout(ui.calmTimer); clearInterval(ui.smallTimer);
      host.remove();
      ui.left = 1;
    };
    // This is the agent's tab after all (the move did not happen: no such tab, the tab it was on, a close
    // that failed) or again: what leave() took off comes back, with no arrow.
    ui.back = function () {
      if (!ui.left || host.isConnected) return;
      ui.left = 0;
      ui.cur.style.opacity = "0"; ui.anchor = null;
      if (ui.stop) { ui.raise(true); return; }
      ui.show();
      ui.act.textContent = "Thinking…";
      ui.pulseRate(2400);
    };
    ui.show = function () {
      ui.left = 0;
      host.style.setProperty("display", "block", "important");
      ui.shrink(false);
      ui.raise(true);
      ui.frame.style.opacity = "1";
      ui.pill.style.opacity = "1";
      ui.pill.style.transform = "translateY(0)";
      ui.step.style.display = "";
      ui.pulseRate(1200);
      ui.on = true;
      ui.startTick();
      ui.idle(30000);
    };

    // ---- the controller ----
    var num = function (v) { return typeof v === "number" && v > -1e6 && v < 1e6 ? "" + ((v + (v < 0 ? -0.5 : 0.5)) | 0) : "null"; };
    // The proof the user's real Resume click left, once: mix("p:" + nonce + ":" + key). From then until the user answers
    // the driver's dialog, every cue here (and on the next page of this site, through sessionStorage) is answered as
    // stopped, whatever order the driver reads the answers in; that proof in the driver's done, a menu bar Resume, or a
    // Stop ends that.
    var proofFor = function (n) {
      if (!resumedOk || ui.stop || !n || !n.length) return "";
      resumedOk = 0;
      var proof = agentMix([[112, 58], n, [58], key]);
      ui.asking = "p" + proof;
      try { W.sessionStorage.setItem("__agentStop", ui.asking); } catch (x) {}
      return proof;
    };
    var unask = function () {
      if (!ui.asking) return;
      ui.asking = "";
      try { W.sessionStorage.removeItem("__agentStop"); } catch (x) {}
    };
    // the answer that reports a Stop: from here on the driver knows of it, also on the next page of this site, where a
    // menu bar Resume then lets it go as it would here (and one this page let go already does not)
    var stopped = function () { ui.told = 1; try { W.sessionStorage.setItem("__agentStop", "2" + ui.rel); } catch (x) {} return '{"stop":1}'; };
    var agentCue = function (s) {
      // s.release: the user resumed in the menu bar, outside the page (it numbers that Resume, which goes here once). A Stop
      // this page has reported goes with it, and so does a Resume pressed here of such a Stop, which then needs no dialog. A
      // Stop pressed since then (not reported yet) stays and holds the agent again, and a Resume of one still needs the dialog.
      if (s.release && s.release !== ui.rel) {
        ui.rel = s.release; ui.relHere = 1; unask();
        if (resumedOk === 2) resumedOk = 0;
        if (ui.stop && ui.told) { ui.setStop(0); ui.act.textContent = "Resumed from the menu bar"; }
      }
      // s.done: the proofs of the Resumes pressed here that the driver is done with (the user answered its dialog, or
      // resumed in the menu bar meanwhile): the wait for one ends, also one this site kept while the tab was on another
      if (s.done) for (var di = 0; di < s.done.length; di++) if (ui.asking === "p" + s.done[di]) unask();
      // s.drop: the driver read a Stop in the menu bar, which may have come after a Resume pressed here: that Resume goes
      if (s.drop) { if (resumedOk === 1) { try { W.sessionStorage.removeItem("__agentStop"); } catch (x) {} } resumedOk = 0; }
      // Stop holds until the user resumes; the driver carries it across pages. The user's real Resume click
      // on the page, of a Stop the driver has read (s.held) or not yet, leaves a one-time proof for the
      // driver's nonce, keyed to the driver's key (proofFor); the driver checks it and then asks the user
      // outside the page before anything runs, since page code that caught the button's listener can fake
      // the click. Page code that flips the overlay back proves nothing. lax (k.lax, tests that stand in for
      // the user's click): the old flag is enough.
      var proof = proofFor(s.nonce);
      if (proof) return '{"stop":1,"proof":"' + proof + '"}';
      // a held check that left before the driver read a menu bar Resume this page has let go since (s.seen: the menu bar
      // clicks the driver had read then) is stale: it sets no Stop, and it draws and leaves nothing. Only a Resume let go in
      // this document counts: a number kept from the last page may be another server's, whose count started anew.
      var stale = s.held && ui.relHere && ui.rel > (s.seen || 0);
      if (s.held && !ui.stop && !stale) { if (lax && ui.resumed) ui.resumed = 0; else ui.setStop(1); }
      // not held: a lax Resume pressed before the driver read the Stop it answers releases nothing later
      else if (!s.held) ui.resumed = 0;
      // the Stop is answered whatever happens to the overlay: a page that makes raise() throw cannot lose it
      if (ui.stop) { try { ui.raise(true); } catch (x) {} return stopped(); }
      if (ui.asking) return '{"stop":1}';
      if (stale) return '{"stop":0}';
      // s.leave: the agent is about to change tabs; checked in the same step, so no Stop falls in between
      // s.through: the last check before an action of the agent's at a point under the Stop button, which now goes through it
      if (s.kind === "gate") { if (s.leave) ui.leave(); if (s.through && ui.through) { ui.through = 0; ui.setBusy(true, 0); } return '{"stop":0}'; }
      ui.show();

      // ---- locate the target (visible matches first; light DOM, open shadow roots, same-origin iframes) ----
      var visible = ui.visible;
      var esc = function (v) { return W.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, "\\$&"); };
      var deepQuery = function (rootNode, sel, depth) {
        var list, first = null;
        try { list = rootNode.querySelectorAll(sel); } catch (x) { return null; }
        for (var k1 = 0; k1 < list.length; k1++) { if (visible(list[k1])) return list[k1]; if (!first) first = list[k1]; }
        if (depth <= 6) {
          var all = rootNode.querySelectorAll("*");
          for (var i = 0; i < all.length; i++) {
            if (!all[i].shadowRoot) continue;
            var e = deepQuery(all[i].shadowRoot, sel, depth + 1);
            if (e && visible(e)) return e;
            if (e && !first) first = e;
          }
        }
        return first;
      };
      var findSel = function (doc, sel, depth) {
        var e = deepQuery(doc, sel, 0);
        if (e && visible(e)) return { __proto__: null, el: e, frames: [] };
        if (depth <= 3) {
          var frames = doc.querySelectorAll("iframe,frame");
          for (var i = 0; i < frames.length; i++) {
            try {
              var cd = frames[i].contentDocument;
              if (!cd) continue;
              var r = findSel(cd, sel, depth + 1);
              if (r) { r.frames.unshift(frames[i]); return r; }
            } catch (x) {}
          }
        }
        return e ? { __proto__: null, el: e, frames: [] } : null;
      };
      var byText = function (text) {
        var t = ui.cut(text, 400).toLowerCase();
        if (!t) return null;
        var best = null, bestScore = -1;
        var consider = function (list, interactive) {
          for (var i = 0; i < list.length; i++) {
            var e = list[i];
            if (!visible(e)) continue;
            var raw = interactive ? (e.innerText || e.value || e.getAttribute("aria-label") || "") : e.textContent;
            if (!raw || (!interactive && raw.length > t.length + 80)) continue;
            var txt = ui.cut(raw, 400).toLowerCase(), sc;
            if (txt === t) sc = 100; else if (txt.indexOf(t) === 0) sc = 60; else if (txt.indexOf(t) >= 0) sc = 40; else continue;
            if (interactive) sc += 20;
            sc -= Math.min(30, (txt.length - t.length) / 4);
            var r = e.getBoundingClientRect();
            if (r.bottom > 0 && r.top < innerHeight) sc += 5;
            if (sc > bestScore) { best = e; bestScore = sc; }
          }
        };
        consider(d.querySelectorAll("a,button,input[type=submit],input[type=button],summary,label,[role=button],[role=link],[role=menuitem],[role=tab],[role=option],[role=checkbox],[role=radio],[role=switch],[onclick]"), true);
        if (bestScore < 60) consider(d.querySelectorAll("li,td,th,span,div,p,h1,h2,h3,h4,h5,h6,dt,dd"), false);
        return best;
      };
      var framesOf = function (e) {
        var fr = [], w = e && e.ownerDocument && e.ownerDocument.defaultView;
        try { while (w && w !== W && w.frameElement) { fr.unshift(w.frameElement); w = w.parent; } } catch (x) {}
        return fr;
      };
      // A click goes where the server's own finders send it (text matching, ref fallbacks, label and overlay
      // resolution), so when its helpers are in the page the arrow uses them too and lands on that element.
      // still: re-finding a lost target, so no scrolling. undefined: not handled here.
      var toolFind = function (spec, still) {
        if (spec.kind !== "click" || spec.x != null || spec.submitOf != null || typeof W.mcpResolveTarget !== "function") return undefined;
        var e;
        try {
          e = spec.ref ? W.mcpFindRef(spec.ref) : spec.selector ? W.mcpQuerySelectorDeep(spec.selector) : spec.text ? W.mcpFindText(spec.text, true) || W.mcpFindText(spec.text, false) : null;
          // the click takes this very element (click() in safari.js): ranking again after the scroll below
          // could pick another same-text element that has just come on screen
          if (e && spec.text && !still) W.__mcpCueFound = { el: e, text: spec.text, t: now() };
          if (e && !still) {
            // the click centres its target first: do it now, instantly, so the arrow never lands mid-scroll
            try { e.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }); } catch (x) {}
            e = W.mcpResolveTarget(e) || e;
          }
        } catch (x) { return undefined; }
        return e ? { __proto__: null, el: e, frames: framesOf(e) } : null;
      };
      var locate = function (spec, still) {
        // Playwright passes the exact element.
        if (spec.__el) return { __proto__: null, el: spec.__el, frames: [] };
        var tf = toolFind(spec, still);
        if (tf !== undefined) return tf;
        // fill_and_submit with no submit selector: the first submit button of the filled field's form (as the tool picks it)
        if (spec.submitOf != null) {
          var fld = null;
          try { fld = typeof W.mcpQueryVisible === "function" ? W.mcpQueryVisible(spec.submitOf) : d.querySelector(spec.submitOf); } catch (x) {}
          var sb = (fld && fld.form && fld.form.querySelector("button:not([type]),button[type=submit],input[type=submit],input[type=image]")) || d.querySelector("[type=submit],button:not([type])");
          return sb ? { __proto__: null, el: sb, frames: [] } : null;
        }
        // the tool's own lookup when its helpers are in the page (first visible match), so both act on one element
        if ((spec.ref || spec.selector) && typeof W.mcpQueryVisible === "function") {
          var te = null;
          try { te = spec.ref ? W.mcpFindRef(spec.ref) : W.mcpQueryVisible(spec.selector); } catch (x) {}
          if (te) return { __proto__: null, el: te, frames: framesOf(te) };
        }
        if (spec.ref) return findSel(d, '[data-mcp-ref="' + esc(spec.ref) + '"]', 0);
        if (spec.selector) return findSel(d, spec.selector, 0);
        if (spec.text) { var e = byText(spec.text); return e ? { __proto__: null, el: e, frames: [] } : null; }
        // typing with no target goes to the focused field, also one inside a shadow root
        var ae = d.activeElement;
        while (ae && ae.shadowRoot && ae.shadowRoot.activeElement) ae = ae.shadowRoot.activeElement;
        if ((spec.kind === "key" || spec.kind === "type" || spec.kind === "fill") && ae && ae !== d.body && ae !== d.documentElement) return { __proto__: null, el: ae, frames: framesOf(ae) };
        if (spec.x != null && spec.y != null) {
          var hit = d.elementFromPoint(+spec.x, +spec.y);
          // the Stop button is at that point: the action gets the page's element below it, which names it and makes it risky
          if (hit === host) {
            ui.stopBtn.style.pointerEvents = "none";
            hit = d.elementFromPoint(+spec.x, +spec.y);
            ui.stopBtn.style.pointerEvents = ui.pe || "auto";
          }
          return hit ? { __proto__: null, el: hit, frames: [], pt: { __proto__: null, x: +spec.x, y: +spec.y } } : null;
        }
        return null;
      };

      var loc = locate(s);
      // If the page swaps the element out (common on search boxes), find the same target again.
      ui.relocate = function () { var l = locate(s, true); return l && visible(l.el) ? l : null; };
      if (loc && !loc.frames.length) {
        var r0 = loc.el.getBoundingClientRect();
        // s.center: the driver centres the element itself right before it acts (safari.js does). Do the
        // same scroll now, or the page jumps under the arrow, brackets and ring at the moment of the click.
        if (s.center && !loc.pt) { try { loc.el.scrollIntoView({ block: "center", behavior: "instant" }); } catch (x) {} }
        else if (r0.bottom < 0 || r0.top > innerHeight || r0.right < 0 || r0.left > innerWidth) {
          try { loc.el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }); } catch (x) { loc.el.scrollIntoView(); }
        }
      }

      // ---- words ----
      var V = { __proto__: null, click: "Click", dbl: "Double-click", right: "Right-click", hover: "Hover", fill: "Type", clear: "Clear", select: "Select", type: "Type",
        key: "Key", scrollto: "Scroll to", drag: "Drag", upload: "Upload", nav: "Opened", back: "Back", forward: "Forward", reload: "Reloaded",
        "eval": "Run JavaScript", evalfile: "Run script file", paste: "Paste image", dialog: "Dialog" };
      var verb = V[s.kind] || "Click";
      var el = loc && loc.el;
      // The driver never sends typed text as it is: s.show is its preview (at most 28 characters), s.len its
      // length. s.masked: the driver judged it secret already. s.ask: the preview waits until the page has
      // seen the field (sees, below; the driver then sends it with "say"). A secret field, or typing into
      // something the overlay cannot look inside (no target found, a frame, a shadow host), shows the length.
      var typing = s.kind === "fill" || s.kind === "type";
      var cannotSee = !el || /^(IFRAME|FRAME)$/.test(el.tagName) || !!el.shadowRoot;
      var masked = !!s.masked || (!!s.len && (ui.isSecret(el) || (typing && cannotSee)));
      var ask = !!s.ask && !masked;
      var val = masked ? "•••••• " + String(s.len || "") : ask ? "…" : String(s.show == null ? "" : s.show);
      // a dropdown shows the option's text ("Deletion log"), not its value ("delete")
      if (s.kind === "select" && el && el.tagName === "SELECT" && val && !masked) {
        var want = String(s.opt == null ? s.show : s.opt);
        for (var oi = 0; oi < el.options.length; oi++) {
          if (el.options[oi].value === want || el.options[oi].text === want) { val = ui.cut(el.options[oi].text, 28) || val; break; }
        }
      }
      var name = ui.nameOf(el);
      var nav = s.kind === "nav" || s.kind === "back" || s.kind === "forward" || s.kind === "reload";
      var line = nav || s.kind === "eval" || s.kind === "evalfile" || s.kind === "paste" || s.kind === "dialog";
      var input = s.kind === "fill" || s.kind === "select" || s.kind === "type" || s.kind === "upload" || s.kind === "clear";
      // a checkbox, radio, switch or field can be changed back, whatever its label says ("Send me a weekly summary")
      var lab = el && el.closest ? el.closest("label") : null, ctl0 = el && el.tagName === "LABEL" ? el.control : lab && lab.control;
      var role = el && el.getAttribute ? String(el.getAttribute("role") || "").toLowerCase() : "";
      var undoable = !!el && ((el.tagName === "INPUT" && !/^(submit|button|image|reset)$/i.test(el.type || "")) || el.tagName === "SELECT" || el.tagName === "TEXTAREA"
        || /^(checkbox|radio|switch|menuitemcheckbox|menuitemradio|tab|option|textbox|searchbox|combobox|slider|spinbutton)$/.test(role)
        || (!!ctl0 && ctl0.tagName === "INPUT" && /^(checkbox|radio)$/i.test(ctl0.type || "")));
      var risky = !!loc && (s.kind === "click" || s.kind === "dbl") && !undoable && ui.isRisky(ui.nameOf(el, 200));
      // A key press that may send: Enter or Space on a focused button; Enter in a form presses its first
      // submit button; Enter with a modifier, Enter in a textarea or an editable element, and Enter in a
      // field outside any form (chat composers) send through the nearest send-style button around it.
      var nearRisky = function (e) {
        for (var pa = e.parentElement, depth = 0; pa && pa !== d.body && pa !== d.documentElement && depth < 6; pa = pa.parentElement, depth++) {
          var bs = pa.querySelectorAll("button,[role=button],input[type=submit],input[type=button],input[type=image]");
          for (var i = 0; i < bs.length && i < 40; i++) if (bs[i] !== e && visible(bs[i]) && ui.isRisky(ui.nameOf(bs[i], 200) || bs[i].value)) return true;
        }
        return false;
      };
      var combo = s.kind === "key" ? String(s.show || "").split(/\+(?=.)/) : [];
      var keyName = combo.length ? combo[combo.length - 1].toLowerCase() : "";
      if (keyName === "return") keyName = "enter";
      if (el && (keyName === "enter" || keyName === " " || keyName === "space")) {
        var pressable = el.tagName === "BUTTON" || el.tagName === "A" || (el.tagName === "INPUT" && /^(submit|button|image)$/i.test(el.type || "")) || /^(button|link|menuitem)$/.test(role);
        if (pressable) { if (ui.isRisky(ui.nameOf(el, 200) || el.value)) risky = true; }
        else if (keyName === "enter") {
          var mods = combo.length > 1, field = el.tagName === "TEXTAREA" || !!el.isContentEditable;
          if (el.form && !mods && !field) {
            var db = el.form.querySelector("button:not([type]),button[type=submit],input[type=submit],input[type=image]");
            if (db && ui.isRisky(ui.nameOf(db, 200) || db.value)) risky = true;
          } else if (nearRisky(el)) risky = true;
        }
      }
      var why = s.why ? "  ·  " + ui.cut(s.why, 80) : "";
      var words = function (v) {
        var tagText, actText;
        if (line) { tagText = ""; actText = v ? verb + ": " + v : verb; }
        else if (s.kind === "key") { tagText = verb + ": " + v; actText = name ? name + "  ⌨  " + v : tagText; }
        else if (input) { tagText = v || s.kind === "clear" ? verb + (v ? ": " + v : "") : (name ? verb + ": " + name : verb); actText = name ? name + "  ←  " + (v || verb) : tagText; }
        else { tagText = name ? verb + ": " + name : verb; actText = tagText; }
        if (risky) { tagText = "⚠ " + tagText; actText += "  ·  may be irreversible"; }
        return [tagText, actText + why];
      };
      var wd = words(val);
      ui.say(wd[0], wd[1]);
      ui.words = ask ? function (v) { var w2 = words(ui.cut(v, 28)); ui.label(w2[0], w2[1]); } : null;
      ui.tone(risky);
      if (s.kind === "key" && s.show) ui.keycap(String(s.show));

      // ---- anchor, move, mark ----
      ui.kind = s.kind;
      var ms = 0;
      if (loc) {
        ms = ui.anchorTo(loc, s.kind, true);
        var p1 = ui.anchorPoint(), loc2 = s.kind === "drag" && s.to ? locate(s.to) : null;
        if (loc2 && p1) {
          var b2 = ui.boxOf(loc2), lead = ms + 80;
          setTimeout(function () { ui.anchorTo(loc2, "drop"); }, lead);
          ms = lead + ui.glideFor(Math.hypot(b2.left + b2.width / 2 - p1.x, b2.top + b2.height / 2 - p1.y));
        }
        // a beat so the label and brackets are seen before the click lands
        if (/^(click|dbl|right|upload)$/.test(s.kind)) ms = Math.max(ms, 60);
      } else {
        ui.anchor = null;
        // never point at a stale spot
        ui.cur.style.opacity = "0";
      }
      // While the action runs, the element that really gets the event wins.
      ui.watch = { __proto__: null, kind: s.kind, until: now() + 4000, trusted: !!s.trusted };
      ui.keyUntil = s.kind === "key" && s.trusted ? now() + 15000 : 0;
      // An action at a point under the Stop button goes through it once the glide and the risky wait are over (the
      // driver waits as long, then checks Stop again): a synthetic one from that check on (ui.through), or at once
      // when there is no wait; a native one from `wait` ms on.
      var under = !!loc && !!loc.pt && /^(click|dbl|right|hover|drag)$/.test(s.kind) && (ui.under(loc.pt) || !!(loc2 && loc2.pt && ui.under(loc2.pt)));
      var wait = ms + (risky ? (s.riskMs >= 0 ? s.riskMs : 500) : 0);
      ui.through = under && !s.trusted && wait > 0 ? 1 : 0;
      if (nav) ui.settle();
      else ui.setBusy(under && !ui.through, s.trusted ? wait : 0);
      var at = ui.anchorPoint();
      return '{"ok":1,"stop":0,"found":' + (loc ? 1 : 0) + ',"x":' + num(at && at.x) + ',"y":' + num(at && at.y) + ',"ms":' + num(ms) +
        ',"risky":' + (risky ? 1 : 0) + ',"sees":' + (ask ? 1 : 0) + "}";
    };
    // After the action: stop listening for corrections, show ✓ / ✗ (r.ok, r.err), snap to the focused field.
    // A Stop pressed meanwhile is reported first, also when the page removed the overlay.
    var agentSync = function (r) {
      ui.watch = null; ui.keyUntil = 0; ui.words = null;
      if (ui.stop) return stopped();
      // the driver syncs the agent's tab: one a run_script step was to leave is still (or again) that tab
      ui.back();
      if (!host.isConnected) return "none";
      var kd = ui.kind, ae = d.activeElement;
      if ((kd === "fill" || kd === "type" || kd === "select" || kd === "clear" || kd === "key") && ae && ae !== d.body && ae !== d.documentElement &&
          ui.visible(ae) && (!ui.anchor || ui.anchor.el !== ae)) ui.anchorTo({ __proto__: null, el: ae, frames: [] }, "none");
      if (ui.anchor && !ui.anchor.pt && !ui.visible(ui.anchor.el)) {
        var again = ui.relocate && ui.relocate();
        if (again) ui.anchor = again;
      }
      ui.settle(r.ok, r.err);
      var a = ui.anchorPoint();
      return '{"x":' + num(a && a.x) + ',"y":' + num(a && a.y) + "}";
    };
    var ctl = function (q) {
      if (test) { try { def(W, "__agentUI", { __proto__: null, value: ui, configurable: true, writable: true }); } catch (x) {} }
      try {
        if (!q || typeof q !== "object") return "err";
        if (q.kind === "sync") return agentSync(q);
        if (q.kind === "say") { if (ui.words && !ui.stop) ui.words(q.show); ui.words = null; return '{"ok":1}'; }
        if (q.kind === "hide") { host.style.setProperty("display", q.hidden ? "none" : "block", "important"); return "ok"; }
        if (q.kind === "back") { ui.back(); return "ok"; }
        if (q.look) return ui.stop ? stopped() : '{"stop":0}';
        return agentCue(q);
      } catch (err) { return ui.stop ? stopped() : "err"; }
    };
    try { def(d, chan, { __proto__: null, value: ctl }); } catch (x) {}
    if (sv[0] === "p") ui.asking = sv;
    else if (stored) { ui.setStop(1); if (sv[0] === "2") { ui.rel = +sv.slice(1) || 0; stopped(); } }
    return ctl;
  }

  // FNV-1a over char codes (parts: arrays of codes, hashed one after another), as mix() in the driver, with
  // operators only, so no built-in a page patched sees the key go by. The proof is
  // mix("p:" + nonce + ":" + key): FNV can be carried on from any state the page knows, so the key comes last.
  function agentMix(parts) {
    var h = 2166136261;
    for (var i = 0; i < parts.length; i++) {
      for (var j = 0; j < parts[i].length; j++) { h ^= parts[i][j]; h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0; }
    }
    return "" + h;
  }
}

// Every later call of the driver goes to the controller agentCuePage left in this document, or does nothing:
// after the action (✓ / ✗), "say" (the typed text's preview), "hide" (for screenshots).
function agentSyncPage(q, chan) {
  "use strict";
  var c = null;
  try { c = document[chan]; } catch (x) {}
  return typeof c === "function" ? c(q) : "none";
}

// agentMix in the page: FNV-1a 32-bit over UTF-16 code units, in decimal. The Resume proof is mix("p:" + nonce + ":" + key).
const mix = (t) => { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return String(h); };
const nonce = () => randomBytes(6).toString("hex");
const codes = (t) => { t = String(t ?? ""); const a = []; for (let i = 0; i < t.length; i++) a.push(t.charCodeAt(i)); return a; };
// A spec as page code: every object without a prototype (getters a page puts on Object.prototype never see
// it), and U+2028 / U+2029 escaped, which runJS's comment stripper once took for line breaks. An own
// "__proto__" key (JSON.parse makes one) is left out: a second __proto__ field is a SyntaxError.
const litOf = (v) => (v === null || typeof v !== "object" ? JSON.stringify(v) ?? "null"
  : Array.isArray(v) ? `[${v.map(litOf).join(",")}]`
  : `{"__proto__":null${Object.entries(v).filter(([n, x]) => x !== undefined && n !== "__proto__").map(([n, x]) => `,${JSON.stringify(n)}:${litOf(x)}`).join("")}}`);
const lit = (v) => litOf(v).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
// Field names, ids, labels, placeholders and autocomplete values that mark a secret: no preview of what is
// typed there reaches the page, only its length. English words; DAYLIGHT_SECRET_WORDS adds more.
const SECRET_FIELD = "pass(word|code|wd|phrase)?\\b|one-time-code|otp|\\bpin\\b|token|secret|cc-|card|cvc|cvv|csc|security.?code|iban|" +
  "account.?(number|num|no)\\b|routing.?number|sort.?code|(^|[^a-z])ssn|social.?security|national.?(id|identity|insurance|number)|" +
  "(^|[^a-z0-9])id.?(number|num|no|nr)\\b|identity.?(number|num|no|card|document)|tax.?(id|number|num|no)\\b|\\btin\\b|passport|driver.?s?.?licen[cs]e";
// What only the page's first build reads; everything else is the call's own spec. The driver's key never
// goes into a spec, and `value` / `preview` (typed text) never go to the page at all.
const BUILD = new Set(["key", "lax", "test", "agent", "menu", "riskyWords", "secretWords"]);
// the controller's name for a key (tests; the driver passes its own random `chan`)
const chanOf = (key) => "__dl_" + mix("c:" + String(key ?? ""));
const cueJS = (spec = {}) => {
  const s = {}, k = { secretField: SECRET_FIELD };
  for (const [n, v] of Object.entries(spec)) if (n !== "chan" && n !== "value" && n !== "preview") (BUILD.has(n) ? k : s)[n] = v;
  k.key = codes(k.key);
  s.nonce = codes(s.nonce);
  return `(${agentCuePage.toString()})(${lit(s)},${JSON.stringify(spec.chan || chanOf(spec.key))},${lit(k)})`;
};
const callJS = (q, chan) => `(${agentSyncPage.toString()})(${lit(q)},${JSON.stringify(chan || chanOf())})`;
const syncJS = (r, chan) => callJS({ kind: "sync", ok: r == null ? true : r.ok, err: r?.err }, chan);
const hideJS = (hidden, chan) => callJS({ kind: "hide", hidden: !!hidden }, chan);
const sayJS = (show, chan) => callJS({ kind: "say", show }, chan);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Exported below for tests and other drivers.
// extra wait before a risky click, then Stop is checked again. DAYLIGHT_RISK_MS sets it (0-10000 ms; unset or not a number: 500)
const RISK_MS = ((n) => (Number.isFinite(n) ? Math.min(Math.max(n, 0), 10000) : 500))(process.env.DAYLIGHT_RISK_MS ? Number(process.env.DAYLIGHT_RISK_MS) : 500);
// DAYLIGHT_RISKY_WORDS: more words or phrases that make a click risky, separated by "|" or "," (for example
// the words of another language). At most 50, each cut to 40 characters; they go to the page as JSON, and the
// page escapes them and matches them the way it matches the built-in words. DAYLIGHT_SECRET_WORDS: more
// words that mark a secret field (for example its name in another language), handled the same way and
// matched anywhere in the field's name, id, label, placeholder or autocomplete value.
const parseRiskyWords = (text) => String(text || "").split(/[|,]/).map((w) => w.trim().slice(0, 40).trim()).filter(Boolean).slice(0, 50);
const RISKY_WORDS = parseRiskyWords(process.env.DAYLIGHT_RISKY_WORDS);
const SECRET_WORDS = parseRiskyWords(process.env.DAYLIGHT_SECRET_WORDS);
const normText = (t) => String(t).toLowerCase().normalize("NFKD").replace(/\p{M}+/gu, "").replace(/\u0131/g, "i");
const SECRET_RE = new RegExp(SECRET_FIELD + SECRET_WORDS.map((w) => normText(w).replace(/\s+/g, " ").trim()).filter(Boolean)
  .map((w) => "|" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(""), "i");
// card, account or ID numbers (9 to 19 digits, spaces or dashes between) and IBAN-like values
const SECRET_VALUE = /^(?:\d[ -]?){9,19}$|^[a-z]{2}\d{2}(?: ?[a-z0-9]){11,30}$/i;
const cut = (t, n) => { const a = [...String(t ?? "").replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").replace(/\s+/g, " ").trim()]; return a.length > n ? a.slice(0, n - 1).join("") + "…" : a.join(""); };
const chars = (v) => { const n = [...v].length; return n === 1 ? "1 character" : `${n} characters`; };
// With DAYLIGHT_NO_HELPER=1 safari.js starts no menu bar item, so nothing points to one. In HTTP mode (decided
// as transport.js decides it) the server's one item offers Resume only while every session is held, and its
// Resume lets every session go on; the page's lets only its own.
const MENU = process.env.DAYLIGHT_NO_HELPER !== "1", HTTP = !!process.env.SAFARI_MCP_HTTP && process.env.SAFARI_MCP_HTTP !== "0";
const STOP_MSG = `STOPPED BY USER: the user pressed Stop (in the browser${MENU ? " or the menu bar" : ""}), so this action was not performed. Do not take any more browser actions; ask the user what they want. ` +
  `If they want you to go on, ask them to ${MENU ? `click the agent's item in the macOS menu bar, which reads "■ Agent stopped", and choose "▶ Resume agent" in its menu${HTTP ? ", which lets every session of this server go on" : ""}, or to ` : ""}` +
  `click "▶ Resume" in the bar at the top of the page${MENU && HTTP ? ", which lets only this session go on" : ""} (then, at your next step, a macOS dialog asks them to confirm).` +
  (MENU && HTTP ? " While another session of this server still runs, the item reads \"■ Stop agent\" instead and has no menu: a click there stops every session, and then \"▶ Resume agent\" in its menu lets them all go on." : "") +
  " No page action will run until they do.";
const reason = (e) => {
  const m = String(e?.message ?? e ?? "");
  return /timeout|timed out/i.test(m) ? "Timed out"
    : /not clicked/i.test(m) ? "Not clicked: hidden or disabled"
    : /not submitted/i.test(m) ? "Form has an invalid field"
    : /keyboard focus/i.test(m) ? "Refused: tab has no keyboard focus"
    : /not filled|not typed|^\s*partial/im.test(m) ? "Value not set"
    : /\(index -1\)/.test(m) ? "Option not found"
    : /no focused element|cannot take focus/i.test(m) ? "No field to type into"
    : /click refused|key refused/i.test(m) ? "Refused: window not in front"
    : /not found|no element|no node|resolved to 0/i.test(m) ? "Element not found"
    : "Failed";
};

const KIND = {
  safari_click: "click", safari_click_and_read: "click", safari_native_click: "click", safari_click_and_wait: "click",
  safari_double_click: "dbl", safari_right_click: "right",
  safari_hover: "hover", safari_native_hover: "hover",
  safari_fill: "fill", safari_native_type: "fill", safari_replace_editor: "fill", safari_clear_field: "clear",
  safari_select_option: "select", safari_react_select_set: "select",
  safari_type_text: "type",
  safari_press_key: "key", safari_native_keyboard: "key",
  safari_scroll_to_element: "scrollto",
  safari_upload_file: "upload",
  safari_drag: "drag",
};
// no target to point at, but a line in the pill while they run
const LINE = { safari_evaluate: "eval", safari_eval_file: "evalfile", safari_paste_image: "paste", safari_handle_dialog: "dialog" };
// run_script steps that show the arrow (or the pill line) as their tool does
const RS_KIND = {
  click: "click", clickAndWait: "click", nativeClick: "click", doubleClick: "dbl", rightClick: "right", hover: "hover", nativeHover: "hover",
  fill: "fill", nativeType: "fill", replaceEditorContent: "fill", clearField: "clear", selectOption: "select", reactSelectSet: "select",
  typeText: "type", pressKey: "key", nativeKeyboard: "key", scrollToElement: "scrollto", uploadFile: "upload", evaluate: "eval",
};
const AFTER = { safari_navigate: "nav", safari_navigate_and_read: "nav", safari_go_back: "back", safari_go_forward: "forward", safari_reload: "reload" };
const HIDE = new Set(["safari_screenshot", "safari_screenshot_element", "safari_save_pdf"]);
// They change the agent's tab: a Stop pressed on the page it leaves is read first, so it holds on the next one,
// and in the same step the overlay leaves that page, so no Stop stays there that nothing reads. It comes back
// when the move did not happen. RS_TAB: the run_script steps that do the same.
const TAB_MOVE = new Set(["safari_switch_tab", "safari_close_tab", "safari_wait_for_new_tab"]);
const RS_TAB = new Set(["switchTab", "newTab", "closeTab"]);
// Tools that only look: never held by Stop. Every other tool that is not cued (scroll, storage, …) checks
// Stop first.
const READ = /^safari_(read_page|get_|snapshot|verify_state|react_select_list_options|screenshot|list_|wait|start_|clear_console|clear_network|save_pdf|accessibility_snapshot|local_storage|session_storage|export_storage|clipboard_read|network|performance_metrics|console_filter|extract_|css_coverage|inspect_viewport|safe_area_insets|check_pwa|webkit_compat|doctor|detect_forms|analyze_page|query_all|reload_extension)/;
const WHY = z.string().optional().describe("Optional short purpose of this step, shown to the user in the cursor's status pill (e.g. 'to save the settings'). " +
  "The page can read it: never put passwords, codes, card numbers or other private data in it.");

// A failure word at the start of ANY line of the answer (fill_form reports one line per field), a failure
// phrase anywhere, or a JSON answer that says so ({"error": …}, {"ok": false}).
const FAILED = /^\s*(⚠️|element not found|no element|not found|error\b|err\b|failed|timeout|could not|cannot|partial\b|no focused element|source not found|target not found|text not found|element not visible|element is disabled)/im;
const FAILED_ANY = /no detectable effect|\(index -1\)|not handled|fallback failed/i;
const jsonFail = (t) => { try { const v = JSON.parse(t); return !!v && typeof v === "object" && (v.ok === false || v.success === false || (v.error != null && v.error !== false && v.error !== "")); } catch { return false; } };
const hostOf = (url) => { try { return new URL(url).host; } catch { return url ? String(url).slice(0, 40) : ""; } };
// where a back / forward / reload ended up (their answer is a JSON string, sometimes encoded twice)
const landed = (res) => { try { let v = res?.content?.[0]?.text; for (let i = 0; i < 2 && typeof v === "string"; i++) v = JSON.parse(v); return v?.url || ""; } catch { return ""; } };
// the window safari_new_tab opened its tab in
const windowOf = (res) => { try { const v = JSON.parse(res?.content?.[0]?.text); return Number.isInteger(v?.windowId) && v.windowId > 0 ? v.windowId : 0; } catch { return 0; } };
// "return" is Enter (both send a form)
const keyLabel = (a) => [...(a.modifiers || []), /^return$/i.test(String(a.key ?? "")) ? "Enter" : a.key].filter(Boolean).join("+");
const fileName = (path) => cut(String(path || "").split("/").pop(), 28);

// What the page is told about a step. Typed text goes only as specFor's `preview`, which act() sends once the
// page has seen an ordinary field, or as a length when it is a secret, a card- or ID-like value, a frame, or
// typing with no target (the focused element may sit in another site's frame).
function specFor(kind, a) {
  const spec = { kind, ref: a.ref, selector: a.selector, x: a.x, y: a.y, why: a.why == null ? undefined : cut(a.why, 80) };
  // the server scrolls the element to the middle of the screen before these (not for x/y clicks)
  if (/^(click|dbl|right|hover)$/.test(kind) && a.x == null) spec.center = true;
  if (kind === "click" || kind === "dbl" || kind === "right" || kind === "hover" || kind === "scrollto") spec.text = a.text;
  if (kind === "fill" || kind === "type" || kind === "select") {
    const v = String((kind === "type" ? a.text : a.value ?? a.text) ?? "");
    if (v) {
      spec.len = chars(v);
      const where = String(a.selector || "");
      if (SECRET_RE.test(normText(where)) || SECRET_VALUE.test(v.trim()) || (kind !== "select" && ((!where && !a.ref) || /(^|[^a-z])i?frame/i.test(where)))) spec.masked = 1;
      else if (kind === "select") { spec.show = cut(v, 28); spec.opt = v.slice(0, 200); }
      else { spec.ask = 1; spec.preview = cut(v, 28); }
    }
  }
  if (kind === "clear") spec.show = "";
  if (kind === "key") spec.show = keyLabel(a);
  if (kind === "upload" || kind === "paste") spec.show = fileName(a.filePath);
  if (kind === "evalfile") spec.show = fileName(a.path);
  if (kind === "dialog") spec.show = a.action === "dismiss" ? "dismiss" : "accept";
  if (kind === "drag") {
    Object.assign(spec, { selector: a.sourceSelector, x: a.sourceX, y: a.sourceY });
    spec.to = { selector: a.targetSelector, x: a.targetX, y: a.targetY };
  }
  return spec;
}

export function install(server, safari) {
  if (process.env.DAYLIGHT_VISUAL === "0") return;
  let last = null; // where the arrow was, so a new page picks it up from there
  // Outside the page, where page code cannot reach: the menu bar item (safari.stopButton shows it once the
  // agent acts, and again if it went away; safari.menuClicks says how many clicks it had, whether the last was
  // its Stop or its menu's Resume and whether it reads stopped now, read before every cue and after every
  // action), and the macOS dialog that confirms a Resume pressed on the page (safari.confirmResume).
  // safari.setHeld hears that this session acts and when it is held or let go, and safari.endSession that it
  // ended, so the item offers Resume only while every session of the server is held.
  const menu = () => (typeof safari.menuClicks === "function" ? safari.menuClicks() : null);
  // The user pressed Stop: page actions are refused until they press Resume. A session that starts while the
  // menu bar's Stop holds the agent (HTTP mode: another client, or this one reconnecting, also after every held
  // session ended) starts held.
  let held = !!(menu()?.stopped && menu().last === "stop");
  // This session's key (the Resume proof is keyed to it) and the name of its controller in the page; one
  // overlay per session, in HTTP mode too. DAYLIGHT_TEST_RESUME=1: tests stand in for the Resume click, and
  // the page exposes window.__agentUI for them; DAYLIGHT_TEST_UI=1: only the latter.
  const KEY = randomBytes(8).toString("hex"), CHAN = "__dl" + randomBytes(9).toString("hex"), LAX = process.env.DAYLIGHT_TEST_RESUME === "1";
  // What the page builds its overlay with; the pill shows DAYLIGHT_AGENT_NAME (trimmed and cut as safari.js's
  // agentName(), which the menu bar item and the dialog show), or "Agent", and points to the menu bar's Resume
  // only where that is this session's own (not in HTTP mode).
  const BUILT = { chan: CHAN, key: KEY, lax: LAX, test: LAX || process.env.DAYLIGHT_TEST_UI === "1", menu: MENU && !HTTP,
    agent: [...String(process.env.DAYLIGHT_AGENT_NAME || "").trim()].slice(0, 24).join(""), riskyWords: RISKY_WORDS, secretWords: SECRET_WORDS };
  // The page's answer. null: none in time (Safari timed out: an alert() open, a busy page), so the page is not
  // asked again; "": the script failed (it threw or did not parse, the tab is gone), which a Stop check follows.
  const run = (js) => safari.runJSQuick(js).then(String, (e) => (/time(d)?\s?out|too late/i.test(String(e?.message ?? e)) ? null : ""));
  const parse = (res) => { try { const o = JSON.parse(res); return o && typeof o === "object" ? o : {}; } catch { return {}; } };
  // What a page answers, it may have made up (page code can answer in place of the overlay): only finite
  // numbers are kept, and the glide the driver waits for is at most 1 s (the real one, 600 ms at most).
  const pointOf = (o) => (Number.isFinite(o.x) && Number.isFinite(o.y) ? { x: o.x, y: o.y } : null);
  const glideOf = (o) => (Number.isFinite(o.ms) ? Math.min(Math.max(o.ms, 0), 1000) : 0);
  // A session with no tab of its own would act on the user's tab, which its handler refuses: nothing is
  // drawn or injected there.
  const ownsTab = () => typeof safari.hasOwnedTab !== "function" || !!safari.hasOwnedTab() || !!safari.isActiveTabAdopted?.();
  const hold = (on) => { if (on === held) return; held = on; if (typeof safari.setHeld === "function") safari.setHeld(KEY, on); };
  // What the next cue that the page answers carries: release, the menu bar Resume read last (its click count, which the
  // page lets go once); drop, the menu bar Stop read last. Every cue carries seen, the menu bar clicks read so far, and
  // done, the proofs of the page's Resumes we are done with (the last 8): a page of a site the tab left while the dialog
  // asked still keeps the wait for one, and lets it go when the tab comes back.
  let seenMenu = menu()?.n ?? 0, live = false, release = 0, drop = 0, done = [];
  const answered = (proof) => { done = [proof, ...done].slice(0, 8); };
  const outside = () => {
    const m = menu();
    if (m && m.n !== seenMenu) {
      seenMenu = m.n;
      // The menu bar's Resume needs no dialog (no page reaches it), and the next cue takes the page's Stop away too. Its
      // Stop may have come after a Resume pressed on the page, which the next cue drops (the item cannot say which was first),
      // unless its Resume came after that Stop: a page Resume may have come after both, and then still needs the dialog.
      if (m.last === "resume") { hold(false); release = m.n; drop = 0; } else { hold(true); drop = m.n; }
    }
    // from its first page action on, this session counts for what the item offers; the item comes up then
    if (!live) { live = true; if (typeof safari.setHeld === "function") safari.setHeld(KEY, held); }
    if (typeof safari.stopButton === "function") safari.stopButton();
  };
  // HTTP mode: a session that ended no longer counts for what the menu bar item offers
  if (server.server && typeof safari.endSession === "function") {
    const closed = server.server.onclose;
    server.server.onclose = () => { closed?.(); safari.endSession(KEY); };
  }
  const confirmed = async () => {
    try {
      // the dialog names the host of this session's tab as Safari reports it, not as the page says
      const host = typeof safari.sessionTabHost === "function" ? await safari.sessionTabHost() : "";
      return typeof safari.confirmResume === "function" && (await safari.confirmResume(undefined, host)) === true;
    } catch { return false; }
  };
  // While held, one held check at a time (a call made meanwhile, as parallel tool calls are, waits for its answer
  // and then checks again: a held cue of its own would use up the Resume the user may be confirming), and at most
  // one dialog every 5 s: a page that fakes Resume clicks cannot make it pop up again and again. A held check the
  // page did not answer in time refuses the session's held calls for the next 2 s without asking again: such a
  // page cannot show a Resume, and each call would only wait out another timeout.
  let confirming = null, askedAt = 0, unanswered = 0;
  // Shows the cue (kind "gate": only checks Stop). Throws only when the user has stopped the agent;
  // a page that can't answer never blocks.
  const cue = async (spec) => {
    outside();
    // null, here and below: the user let the agent go meanwhile (in the dialog or the menu bar); the cue itself comes now
    if (!held) return (await ask(spec, false)) || cue(spec);
    if (confirming) { await confirming; return cue(spec); }
    if (Date.now() - unanswered < 2000) throw new Error(STOP_MSG);
    let free, o;
    confirming = new Promise((r) => { free = r; });
    try { o = await ask(spec, true); } finally { confirming = null; free(); }
    return o || cue(spec);
  };
  // One cue, with a nonce for the proof a Resume press on the page leaves. h: sent held, by the call that holds the
  // slot above (nothing here calls cue() then).
  const ask = async (spec, h) => {
    const n = nonce(), mine = !spec.look, rel = mine && release, drp = mine && drop;
    // a gate draws no arrow, so it carries no start point
    const res = await run(cueJS({ ...spec, from: spec.kind === "gate" ? undefined : last, held: h, release: rel || undefined, drop: drp || undefined,
      seen: mine ? seenMenu : undefined, done: mine && done.length ? done : undefined, riskMs: RISK_MS, nonce: n, ...BUILT }));
    if (h && res === null) unanswered = Date.now();
    let o = null;
    try { o = JSON.parse(res); } catch { /* not an answer */ }
    // A cue the page could not run, or answered with something else (a page that broke it, or an argument that
    // broke the script): check Stop again with a spec that carries no agent text, so no action goes ahead
    // unchecked (held, it is refused anyway). A page that did not answer in time is not asked again: that would
    // only wait out another timeout.
    if (!o || typeof o !== "object") {
      if (spec.kind !== "gate" && res !== null && !h) return gate();
      o = {};
    } else {
      if (rel && release === rel) release = 0;
      if (drp && drop === drp) drop = 0;
    }
    last = pointOf(o) || last;
    // let go in the menu bar while this held cue was out (another call read the click): its answer is stale
    if (h && !held) return null;
    // Only the user's Resume releases: in the menu bar (outside()), or on the page: a proof made with our key for
    // this nonce, of a Stop we have read (held) or not read yet, and then the user's yes in the dialog, in this
    // call (page code can fake the click that leaves the proof, never the dialog); then the cue runs. Until the
    // user answers, the agent is held, as if we had read that Stop, and this call holds the slot above; a held
    // check another call already has out would take this Resume away, so this call is refused as that one is.
    // The page answers every cue as stopped from the proof on, so a parallel call whose answer we read first is
    // refused too, until a cue tells it that we are done with this Resume (done), whatever the user answered.
    if (o.proof && o.proof === mix("p:" + n + ":" + KEY)) {
      let free = null;
      if (!h) {
        hold(true);
        if (confirming) { answered(o.proof); throw new Error(STOP_MSG); }
        confirming = new Promise((r) => { free = r; });
      }
      try {
        let yes = false;
        if (Date.now() - askedAt >= 5000) {
          askedAt = Date.now();
          yes = await confirmed();
          // A Resume in the menu bar meanwhile (it closes the dialog) lets the agent go on as well. A Stop there read
          // since this cue went out may have come after the page's Resume, so it holds, whatever the dialog said.
          outside();
        }
        answered(o.proof);
        if ((yes && !drop) || !held) { hold(false); return null; }
        // Kept stopped, no answer, an error (or asked too soon after the last dialog): the proof is used up, and a
        // held check with no nonce takes none, so the page's overlay shows Stopped again and only a new Resume
        // press asks again.
        await run(cueJS({ kind: "gate", held: true, seen: seenMenu, ...BUILT }));
        throw new Error(STOP_MSG);
      } finally { if (free) { confirming = null; free(); } }
    }
    // A bare "stop: 0" proves nothing (a stub overlay could send it); LAX: the tests' stand-in.
    if (held && !(LAX && o.stop === 0)) throw new Error(STOP_MSG);
    if ("stop" in o) hold(!!o.stop);
    // Fail closed while stopped: a page that cannot answer, or whose overlay was broken, never releases a
    // Stop; only the user's Resume does.
    else if (held) throw new Error(STOP_MSG);
    if (o.stop) throw new Error(STOP_MSG);
    return o;
  };
  // extra: { leave: 1 } before the agent changes tabs (the overlay leaves the tab once Stop is checked). With no
  // tab of its own a held session is refused before any script runs, once the menu bar has had its say.
  const gate = (extra) => {
    outside();
    return ownsTab() ? cue({ kind: "gate", ...extra }) : held ? Promise.reject(new Error(STOP_MSG)) : cue({ kind: "gate", look: 1 });
  };
  // The cue, then, once the page has seen an ordinary field, the typed text's preview.
  const show = async ({ preview, ...spec }) => {
    const o = await cue(spec);
    if (o.sees && preview) await run(sayJS(preview, CHAN));
    return o;
  };
  // Wait for the arrow to land (and through a risky click's wait), then check Stop again: a Stop pressed
  // meanwhile holds this very action. The cue uses the server's own finders (first visible match, text
  // ranking, refs), so their helpers go into the page first: the arrow and the tool pick the same element.
  const act = async (spec) => {
    if (!ownsTab()) return gate();
    if (safari.ensureHelpers) await safari.ensureHelpers().catch(() => {});
    const o = await show(spec);
    const wait = glideOf(o) + (o.risky ? RISK_MS : 0);
    // through: an action at a point under the page's Stop button goes through it from this check on, not before
    if (wait) { await sleep(wait); await gate({ through: 1 }); }
    return o;
  };
  // run_script asks before every step (passed with each call, so every session has its own): a step that
  // acts shows its arrow as its tool does, a step that changes tabs takes the overlay off the tab it leaves
  // as the tab tools do (the sync after the batch puts it back if the move did not happen); the rest that are
  // not reads check Stop.
  const RS_READ = /^(readPage|getPageSource|screenshot|listTabs|waitFor|getLocalStorage|getSessionStorage|getCookies|getElementInfo|querySelectorAll|extract|analyzePage|detectForms|getAccessibilityTree|getPerformanceMetrics|verifyState|reactSelectListOptions)/;
  const stepGate = async (action, args) => {
    if (Object.hasOwn(RS_KIND, action)) await act({ ...specFor(RS_KIND[action], args || {}), trusted: /^native/.test(action) });
    else if (RS_TAB.has(action)) await gate({ leave: 1 });
    else if (!RS_READ.test(String(action))) await gate();
  };
  // After the action: ✓ / ✗ in the pill, remember where the arrow ended up, and keep a Stop pressed while
  // it ran (the page may be gone before the next cue). The menu bar first, as in cue(): a menu bar Resume read
  // now never takes away a Stop the page reports in this same sync.
  const sync = async (ok, err) => {
    const o = parse(await run(syncJS({ ok, err }, CHAN)));
    last = pointOf(o) || last;
    outside();
    if (o.stop) hold(true);
  };
  // After a tab tool: the session's tab now gets back what leave() took off, so a move that did not happen
  // leaves the tab the agent is still on with its overlay and Stop. A tab leave() never touched is left alone.
  const back = () => (ownsTab() ? run(callJS({ kind: "back" }, CHAN)) : null);
  const finish = async (handler, a, extra) => {
    let ok = false, err = "";
    try {
      const res = await handler(a, extra);
      // the server reports many failures ("Element not found: …") as plain text, not as an error result
      // … and an empty answer means the page script never ran: not a success either
      const text = String(res?.content?.[0]?.text ?? "").trim(), empty = text === "" || text === '""';
      // … and "Clicked … no detectable effect": the page ignored the synthetic click
      const ignored = /no detectable effect/i.test(text);
      ok = !res?.isError && !empty && !FAILED.test(text) && !FAILED_ANY.test(text) && !jsonFail(text);
      if (!ok) err = empty ? "No response" : ignored ? "No visible effect" : reason(text);
      return res;
    } catch (e) { err = reason(e); throw e; } finally { if (ownsTab()) await sync(ok, err); }
  };
  const wrap = (rest, fn) => {
    const handler = rest[rest.length - 1];
    rest[rest.length - 1] = (args = {}, extra) => fn(args, extra, handler);
  };
  const register = server.tool.bind(server);
  server.tool = (name, ...rest) => {
    const h = rest.length - 1;
    if (typeof rest[h] !== "function") return register(name, ...rest);
    // the zod shape, to add the optional `why` (intent shown in the pill)
    const shape = rest.find((x, i) => i < h && x && typeof x === "object" && Object.values(x).some((v) => typeof v?.safeParse === "function"));
    const addWhy = () => { if (shape && !shape.why) shape.why = WHY; };
    if (KIND[name]) {
      const kind = KIND[name];
      addWhy();
      wrap(rest, async (a, extra, handler) => {
        // native tools send real (trusted) input: their events may correct the arrow
        await act({ ...specFor(kind, a), trusted: name.includes("native") });
        return finish(handler, a, extra);
      });
    } else if (name === "safari_fill_form" || name === "safari_fill_and_submit") {
      addWhy();
      wrap(rest, async (a, extra, handler) => {
        if (!ownsTab()) { await gate(); return finish(handler, a, extra); }
        const fields = a.fields || (a.selector ? [{ selector: a.selector, value: a.value }] : []), why = a.why == null ? undefined : cut(a.why, 80);
        if (safari.ensureHelpers) await safari.ensureHelpers().catch(() => {});
        for (const f of fields) { const o = await show(specFor("fill", { selector: f.selector, value: f.value, why })); if (glideOf(o)) await sleep(glideOf(o)); }
        if (a.submitSelector) await act({ kind: "click", selector: a.submitSelector, why });
        // with no submit selector the tool clicks the filled form's first submit button: show that click too
        else if (name === "safari_fill_and_submit") await act({ kind: "click", submitOf: (fields[fields.length - 1] || {}).selector || "", why });
        // a Stop pressed while the last field's arrow glided holds the form
        else await gate();
        return finish(handler, a, extra);
      });
    } else if (AFTER[name]) {
      wrap(rest, async (a, extra, handler) => {
        await gate();
        const res = await handler(a, extra);
        cue({ kind: AFTER[name], show: hostOf(a.url || landed(res)) }).catch(() => {});
        return res;
      });
    } else if (HIDE.has(name)) {
      wrap(rest, async (a, extra, handler) => {
        const mine = ownsTab();
        if (mine) await run(hideJS(true, CHAN));
        try { return await handler(a, extra); } finally { if (mine) await run(hideJS(false, CHAN)); }
      });
    } else if (name === "safari_new_tab") {
      // The server works in a background tab on purpose; select the agent's tab in its own window, found
      // by the session's marker, so the cursor can be watched (never activates Safari or steals keyboard
      // focus, never a tab of another window).
      wrap(rest, async (a, extra, handler) => {
        await gate({ leave: 1 });
        try {
          const res = await handler(a, extra);
          const win = process.env.DAYLIGHT_SHOW_TAB === "0" ? 0 : windowOf(res);
          if (win && typeof safari.showSessionTab === "function") await safari.showSessionTab(win).catch(() => false);
          return res;
        } finally { await back(); }
      });
    } else if (LINE[name]) {
      wrap(rest, async (a, extra, handler) => {
        await act(specFor(LINE[name], a));
        return finish(handler, a, extra);
      });
    } else if (TAB_MOVE.has(name)) {
      wrap(rest, async (a, extra, handler) => {
        await gate({ leave: 1 });
        try { return await handler(a, extra); } finally { await back(); }
      });
    } else if (name === "safari_run_script") {
      wrap(rest, async (a, extra, handler) => {
        await gate();
        return finish(handler, a, { ...extra, stepGate });
      });
    } else if (!READ.test(name)) {
      wrap(rest, async (a, extra, handler) => {
        await gate();
        return handler(a, extra);
      });
    }
    return register(name, ...rest);
  };
}

export { cueJS, syncJS, hideJS, sayJS, specFor, agentCuePage, agentSyncPage, RISK_MS, RISKY_WORDS, SECRET_WORDS, parseRiskyWords, STOP_MSG, reason, mix, nonce }; // for tests and other drivers
