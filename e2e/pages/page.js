/* global customElements, HTMLElement, document */
customElements.define('x-widget', class extends HTMLElement { constructor(){ super(); const r=this.attachShadow({mode:'open'}); const b=document.createElement('button'); b.id='shadowbtn'; b.textContent='Shadow button'; r.appendChild(b);} });
document.getElementById('openDlg').addEventListener('click', ()=>document.getElementById('dlg').showModal());
