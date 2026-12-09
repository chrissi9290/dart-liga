// TV-Scoreboard im Stil der Dart-Übertragungen + Einblendungen (180, Game shot)
import { esc, num } from './ui.js';
import { currentRest, checkout, computeStats, dartLabel, dartValue, throwerOf } from './x01.js';
import { pname } from './store.js';

// Sets/Legs-Anzeige und aktueller Werfer im Doppel
const setsOn = st => !!st.cfg.setsToWin;
const legsNow = (st, i) => setsOn(st) ? st.setLegs[i] : st.legsWon[i];
const throwerLine = (st, i) => { const t = throwerOf(st, i); return t ? `<span class="thrower">🎯 ${esc(pname(t))}</span>` : ''; };

export function tvScoreboard(st, names, { caption = '' } = {}) {
  const cr = currentRest(st);
  const stats = computeStats(st);
  const legDarts = p => st.visits.filter(v => v.leg === st.legNo && v.p === p).reduce((s, v) => s + (v.darts ? v.darts.length : 3), 0);
  const lastVisit = p => [...st.visits].reverse().find(v => v.p === p && v.done && v.leg === st.legNo);
  const activeP = st.winner == null ? cr.p : -1;
  const co = st.winner == null ? checkout(cr.rest, cr.dartsLeft, st.cfg.out) : null;
  const row = i => {
    const rest = i === activeP ? cr.rest : st.rest[i];
    const lv = lastVisit(i);
    return `<div class="tv-row ${i === activeP ? 'on' : ''} ${st.winner === i ? 'won' : ''}">
      <div class="tv-throw" aria-hidden="true">${i === activeP ? '◀' : ''}</div>
      <div class="tv-name"><span>${esc(names[i])}</span>${st.starter === i && st.winner == null ? '<i class="tv-start" title="hat das Leg begonnen"></i>' : ''}${throwerLine(st, i)}
        <small>Ø ${num(stats[i].avg)} &nbsp; ${legDarts(i)} Darts &nbsp; zuletzt ${lv ? (lv.bust ? 'Bust' : lv.total) : '–'}</small></div>
      ${setsOn(st) ? `<div class="tv-legs tv-sets" title="Sets">${st.setsWon[i]}</div>` : ''}<div class="tv-legs" title="Legs">${legsNow(st, i)}</div>
      <div class="tv-score">${st.winner === i ? '🏆' : rest}</div>
    </div>`;
  };
  return `<div class="tv ${setsOn(st) ? 'with-sets' : ''}">
    <div class="tv-head"><span>${esc(caption)}</span>${setsOn(st) ? '<span>Sets</span>' : ''}<span>Legs</span><span></span></div>
    ${row(0)}${row(1)}
    <div class="tv-co ${co ? 'show' : ''}">${co ? `<b>Checkout</b> ${esc(co)}` : '&nbsp;'}</div>
  </div>`;
}

export function visitBoxes(st) {
  const cr = currentRest(st);
  const vd = cr.darts || [];
  return `<div class="visit">${[0, 1, 2].map(i => `<div class="d ${vd[i] ? 'filled' : ''}">${vd[i] ? dartLabel(vd[i]) : ''}</div>`).join('')}
    <div class="sum">${vd.reduce((s, d) => s + dartValue(d), 0) || ''}</div></div>`;
}

// Einblendung bei 180 / Game shot (eine bewusste Animation)
export function flash(text, kind = '') {
  const el = document.createElement('div');
  el.className = `tv-flash ${kind}`;
  el.innerHTML = `<span>${esc(text)}</span>`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

// Nach einer Aktion prüfen, ob es etwas einzublenden gibt
export function announceFlash(before, after) {
  const legEnded = after.legNo !== before.legNo || (after.winner != null && before.winner == null);
  if (legEnded) return flash(after.winner != null ? 'Game shot and the match' : 'Game shot', 'gs');
  const n180 = st => st.visits.filter(v => v.done && !v.bust && v.total === 180).length;
  if (n180(after) > n180(before)) flash('180', 'max');
}

// Ansicht wie bei Autodarts: beide Spieler nebeneinander
export function sideBySide(st, names, { caption = '', extra = [] } = {}) {
  const cr = currentRest(st);
  const stats = computeStats(st);
  const activeP = st.winner == null ? cr.p : -1;
  const legVisits = p => st.visits.filter(v => v.leg === st.legNo && v.p === p);
  const panel = i => {
    const rest = i === activeP ? cr.rest : st.rest[i];
    const co = st.winner == null && !(i === activeP && cr.pending) ? checkout(rest, i === activeP ? cr.dartsLeft : 3, st.cfg.out) : null;
    const lv = legVisits(i).filter(v => v.done).slice(-3).reverse();
    const darts = legVisits(i).reduce((s, v) => s + (v.darts ? v.darts.length : 3), 0);
    return `<div class="dp ${i === activeP ? 'on' : ''} ${st.winner === i ? 'won' : ''}">
      <div class="dp-top"><span class="dp-name">${esc(names[i])}</span>${st.starter === i && st.winner == null ? '<i class="tv-start" title="hat das Leg begonnen"></i>' : ''}<span class="spacer"></span>${setsOn(st) ? `<span class="dp-legs dp-sets" title="Sets">${st.setsWon[i]}<small>S</small></span>` : ''}<span class="dp-legs" title="Legs${setsOn(st) ? ' im Satz' : ''}">${legsNow(st, i)}${setsOn(st) ? '<small>L</small>' : ''}</span></div>
      ${throwerLine(st, i)}
      <div class="dp-rest">${st.winner === i ? '🏆' : rest}</div>
      <div class="dp-co">${i === activeP && cr.pending ? '<span class="pull">Darts ziehen …</span>' : co ? esc(co) : '&nbsp;'}</div>
      <div class="dp-stats"><span>Ø <b>${num(stats[i].avg)}</b></span><span>Darts <b>${darts}</b></span>${extra[i] ? `<span>${extra[i]}</span>` : ''}</div>
      <div class="dp-last">${lv.map(v => `<span>${v.bust ? 'Bust' : v.total}</span>`).join('') || '<span class="muted">–</span>'}</div>
    </div>`;
  };
  return `<div class="duel-cap">${esc(caption)}</div><div class="duel">${panel(0)}${panel(1)}</div>`;
}

// Darts für die Board-Ansicht: laufende Aufnahme, sonst die zuletzt beendete
export function boardDarts(st) {
  const cr = currentRest(st);
  if (cr.darts?.length) return cr.darts;
  const last = [...st.visits].reverse().find(v => v.darts);
  return last ? last.darts : [];
}
