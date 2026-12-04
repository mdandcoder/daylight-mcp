/* global window, document */
var n = window.__n = { login: 0, hdr: 0, two: 0, cb: 0, space: 0, danger: 0, deleted: [] };
// a login button that does the work in its own click handler (preventDefault + login()), no onsubmit
document.getElementById('signin').addEventListener('click', function (e) { e.preventDefault(); n.login++; });
document.getElementById('hdr').addEventListener('submit', function (e) { e.preventDefault(); n.hdr++; });
document.getElementById('two').addEventListener('submit', function (e) { e.preventDefault(); n.two++; });
document.getElementById('cb1').addEventListener('change', function () { n.cb++; });
document.getElementById('spaceBtn').addEventListener('click', function () { n.space++; });
document.getElementById('danger').addEventListener('click', function () { n.danger++; });
// twelve rows with the same "Delete" button; drawn again (new nodes) by render()
var rows = document.getElementById('rows');
window.render = function (prefix) {
  rows.textContent = '';
  for (var i = 1; i <= 12; i++) {
    var li = document.createElement('li'); li.id = 'row' + i;
    li.appendChild(document.createTextNode((prefix || 'Item ') + i + ' '));
    var b = document.createElement('button'); b.textContent = 'Delete'; b.dataset.row = i;
    b.addEventListener('click', function (e) { n.deleted.push(+e.currentTarget.dataset.row); });
    li.appendChild(b); rows.appendChild(li);
  }
};
window.render();
// where the cursor's arrow was at the first (synthetic) event of a click, before any correction
window.addEventListener('pointerdown', function (e) { var u = window.__agentUI; if (!e.isTrusted && u && u.anchor && u.anchor.el) n.arrowRow = u.anchor.el.dataset ? +u.anchor.el.dataset.row || null : null; }, true);
