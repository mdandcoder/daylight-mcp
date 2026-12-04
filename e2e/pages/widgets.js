/* global window, document */
var n = window.__n = { count: 0, toggle: 0, submit: 0, trap: 0, card: 0, wrap: 0, psubmit: 0, more1: 0, more2: 0 };
document.getElementById('pf').addEventListener('submit', function (e) { e.preventDefault(); n.psubmit++; });
// two buttons share the text "More": the arrow must be on the one the tool really clicks. Read where the
// cursor's own choice was at the first event of the click, before its event-based correction can act.
window.addEventListener('pointerdown', function (e) { var u = window.__agentUI; if (!e.isTrusted && u && u.anchor && u.anchor.el) n.arrowAt = u.anchor.el.id; }, true);
document.getElementById('more1').addEventListener('click', function () { n.more1++; });
document.getElementById('more2').addEventListener('click', function () { n.more2++; });
document.getElementById('count').addEventListener('click', function () { n.count++; });
var tg = document.getElementById('toggle');
tg.addEventListener('click', function () { n.toggle++; tg.setAttribute('aria-expanded', String(tg.getAttribute('aria-expanded') !== 'true')); });
document.getElementById('sf').addEventListener('submit', function (e) { e.preventDefault(); n.submit++; });
// sits in the middle of <main tabindex=-1>: it must never receive a click meant for something else
document.getElementById('trap').addEventListener('click', function () { n.trap++; });
// it changes the page too, so the tool sees that the click took effect
document.getElementById('card').addEventListener('click', function () { n.card++; document.body.dataset.card = n.card; });
// an open menu over a backdrop, and an always-visible list (now covered) with the same item text
var show = function (on) { ['mbackdrop', 'pmenu'].forEach(function (id) { document.getElementById(id).style.display = on ? 'block' : 'none'; }); };
document.getElementById('openmenu').addEventListener('click', function () { show(true); });
document.getElementById('menuprof').addEventListener('click', function () { n.menuprof = (n.menuprof || 0) + 1; show(false); });
document.getElementById('inlineprof').addEventListener('click', function () { n.inlineprof = (n.inlineprof || 0) + 1; document.body.dataset.inl = n.inlineprof; });
// "Beta" is also an option of the closed native <select> above it: the list item is the one on screen
document.getElementById('optbeta').addEventListener('click', function () { n.beta = (n.beta || 0) + 1; document.body.dataset.beta = n.beta; });
// clears what was typed when it loses focus, like MUI Autocomplete (clearOnBlur) and react-select
var combo = document.getElementById('combo');
combo.addEventListener('blur', function () { combo.value = ''; });
// React-style handler bags on ancestors (what the tool's React path looks for): they must not
// swallow the label's toggle or the submit button's form submission
document.getElementById('rwrap').__reactProps$t = { onMouseDown: function () { n.wrap++; } };
document.getElementById('rlabelwrap').__reactProps$t = { onClick: function () { n.wrap++; } };
