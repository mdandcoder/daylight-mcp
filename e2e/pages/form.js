/* global window, document */
window.__keys = [];
document.addEventListener('keydown', (e) => window.__keys.push(e.key + ':' + e.keyCode + ':' + e.which), true);
