// Bild-in-Bild rechts unten: Board-Ansicht, Autodarts-Kameras oder Kamera des Gegners
import { esc } from './ui.js';
import { camImgHtml } from './camera.js';
import { boardSvg } from './boardsvg.js';
import { topViewHtml } from './topview.js';

const PREF = 'dartliga:pip';

export class Pip {
  constructor({ remoteOption = false } = {}) {
    let p = {}; try { p = JSON.parse(localStorage.getItem(PREF) || '{}'); } catch { }
    this.src = p.src || 'board'; this.big = !!p.big; this.hidden = !!p.hidden;
    this.remoteOption = remoteOption; this.darts = []; this.remote = null; this.remoteName = ''; this.key = '';
    this.el = document.createElement('div'); this.el.className = 'pip';
    document.body.appendChild(this.el);
    this.el.addEventListener('click', e => {
      const b = e.target.closest('[data-pip]'); if (!b) return;
      const v = b.dataset.pip;
      if (v === 'size') this.big = !this.big;
      else if (v === 'hide') this.hidden = !this.hidden;
      else this.src = v;
      localStorage.setItem(PREF, JSON.stringify({ src: this.src, big: this.big, hidden: this.hidden }));
      this.key = ''; this.render();
    });
    this.render();
  }
  update({ darts, remote, remoteName, autoRemote } = {}) {
    if (darts) this.darts = darts;
    if (remote !== undefined) this.remote = remote;
    if (remoteName !== undefined) this.remoteName = remoteName;
    this.autoRemote = autoRemote; // wenn der Gegner wirft, automatisch seine Kamera zeigen
    this.render();
  }
  render() {
    const src = this.autoRemote && this.remote && this.src === 'auto' ? 'remote' : this.src;
    const opts = [['board', 'Board'], ['top', 'Draufsicht'], ['cam0', 'Kamera 1'], ['cam1', 'Kamera 2'], ['cam2', 'Kamera 3']];
    if (this.remoteOption) opts.push(['remote', 'Gegner']);
    const key = JSON.stringify([src, this.big, this.hidden, !!this.remote, this.remoteName, this.remoteOption]);
    this.el.classList.toggle('big', this.big);
    this.el.classList.toggle('min', this.hidden);
    if (key !== this.key) {
      this.key = key;
      this.el.innerHTML = `<div class="pip-bar">${opts.map(([k, t]) => `<button data-pip="${k}" class="${k === src ? 'on' : ''}">${t}</button>`).join('')}
        <span class="spacer"></span><button data-pip="size" title="Größe ändern">${this.big ? '▢' : '⬚'}</button><button data-pip="hide" title="Ein-/ausklappen">${this.hidden ? '▴' : '▾'}</button></div>
        <div class="pip-body"></div>`;
      const body = this.el.querySelector('.pip-body');
      if (src.startsWith('cam')) body.innerHTML = camImgHtml(+src.slice(3), 'pip-media');
      else if (src === 'remote') {
        if (this.remote) { const v = document.createElement('video'); v.className = 'pip-media'; v.autoplay = true; v.playsInline = true; v.muted = true; v.srcObject = this.remote; body.appendChild(v); }
        else body.innerHTML = `<div class="cam-missing">Dein Gegner teilt noch keine Kamera.</div>`;
      }
    }
    if (src === 'board') this.el.querySelector('.pip-body').innerHTML = boardSvg(this.darts);
    if (src === 'top') {
      const body = this.el.querySelector('.pip-body');
      const w = body.clientWidth || 340;
      const ov = body.querySelector('.tv-overlay');
      if (ov && body.dataset.w == w) ov.innerHTML = boardSvg(this.darts, { wire: true }); // Kamerabilder nicht neu laden
      else { body.innerHTML = topViewHtml(this.darts, w); body.dataset.w = w; }
    }
    if (src === 'remote' && this.remote) { const v = this.el.querySelector('video'); if (v && v.srcObject !== this.remote) v.srcObject = this.remote; }
  }
  destroy() { this.el.remove(); }
}
export { esc };
