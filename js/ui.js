// Kleine UI-Helfer
import { pname, auth, db } from './store.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let toastTimer;
export function toast(msg, isErr = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (isErr ? ' err' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.className = 'toast', 3200);
}
export function fail(e) { console.error(e); toast(e?.message || String(e), true); }

export function openModal(html, onMount) {
  const m = $('#modal'), box = $('#modalbox');
  box.innerHTML = html; m.classList.remove('hidden');
  const close = () => { m.classList.add('hidden'); box.innerHTML = ''; m.onclick = null; };
  m.onclick = e => { if (e.target === m) close(); };
  $$('[data-close]', box).forEach(b => b.onclick = close);
  onMount && onMount(box, close);
  return close;
}
export function choose(title, options) {
  return new Promise(res => {
    openModal(`<h3>${esc(title)}</h3><div class="row">${options.map((o, i) =>
      `<button class="btn ${i === 0 ? 'primary' : ''}" data-i="${i}">${esc(o.label)}</button>`).join('')}
      <span class="spacer"></span><button class="btn ghost" data-close>Abbrechen</button></div>`,
    (box, close) => {
      $$('[data-i]', box).forEach(b => b.onclick = () => { close(); res(options[+b.dataset.i].value); });
      $('[data-close]', box).addEventListener('click', () => res(null));
      const m = $('#modal'); m.onclick = e => { if (e.target === m) { close(); res(null); } };
    });
  });
}
export function confirmBox(text) {
  return choose(text, [{ label: 'Ja', value: true }, { label: 'Nein', value: false }]).then(v => !!v);
}

const DOW = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const fmtDate = d => d ? new Date(d).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–';
export const fmtDateLong = d => d ? `${DOW[new Date(d).getDay()]}, ${fmtDate(d)}` : '–';
export const fmtTime = d => d ? new Date(d).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '';
export const fmtDT = d => d ? `${fmtDateLong(d)} ${fmtTime(d)} Uhr` : '–';
export const isoDate = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
export const toLocalInput = d => { const x = new Date(d); return `${isoDate(x)}T${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`; };
export const num = (v, d = 2) => (v == null || isNaN(v)) ? '–' : Number(v).toFixed(d).replace('.', ',');

export const STATUS = {
  open: ['offen', ''], scheduled: ['Termin steht', 'blue'], live: ['LIVE', 'red'], done: ['beendet', 'green'],
  signup: ['Anmeldung offen', 'gold'], running: ['läuft', 'red'], planned: ['geplant', 'blue'],
};
export const badge = s => { const [t, c] = STATUS[s] || [s, '']; return `<span class="badge ${c}">${esc(t)}</span>`; };

export function matchCard(m, extra = '') {
  const done = m.status === 'done';
  const w1 = done && m.winner === m.p1, w2 = done && m.winner === m.p2;
  const me = auth.user && (m.p1 === auth.user.id || m.p2 === auth.user.id);
  const score = (done || m.status === 'live') ? `${m.legs1 ?? 0} : ${m.legs2 ?? 0}` : 'vs';
  const when = m.scheduled_at ? fmtDT(m.scheduled_at) : (m.deadline ? `bis ${fmtDate(m.deadline)}` : '');
  return `<a class="match" href="#/spiel/${m.id}" style="color:inherit;text-decoration:none${me ? ';border-color:#1f6a43' : ''}">
    <div class="p ${w1 ? 'win' : ''}">${esc(pname(m.p1))}</div>
    <div class="score">${score}</div>
    <div class="p r ${w2 ? 'win' : ''}">${esc(pname(m.p2))}</div>
    <div class="meta">${badge(m.status)} ${when ? `<span>${esc(when)}</span>` : ''} ${extra}</div>
  </a>`;
}

export function needLogin(main) {
  if (auth.user) return false;
  main.innerHTML = `<div class="card"><h2>Bitte anmelden</h2><p class="muted">Für diesen Bereich musst du angemeldet sein.</p>
    <a class="btn primary" href="#/login">Zur Anmeldung</a></div>`;
  return true;
}

// Bei Datenänderungen (auch von anderen Spielern) neu zeichnen
export function autoRefresh(tables, draw, wait = 300) {
  let t;
  const fn = () => { clearTimeout(t); t = setTimeout(() => draw().catch(fail), wait); };
  const unsubs = tables.map(tb => db.subscribe(tb, fn));
  return () => { clearTimeout(t); unsubs.forEach(u => u()); };
}

// Parameter hinter ? im Hash, z. B. #/spielen?gegner=…
export const query = () => new URLSearchParams((location.hash.split('?')[1]) || '');
