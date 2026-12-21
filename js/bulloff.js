// Ausbullen: Jeder wirft einen Dart auf das Bull, das System ermittelt, wer beginnt.
// Wertung: Wer näher an der Mitte ist (Abstand in mm vom Zählsystem), beginnt – auch innerhalb von Bull und Bullseye.
//   Ohne Koordinaten (per Hand): Bullseye (50) vor Bull (25) vor Treffer im Board. Daneben verliert immer.
//   Nicht zu unterscheiden: nochmal, in umgekehrter Reihenfolge.
import { Counter, getBoardSettings, handInput } from './counter.js';
import { boardSvg } from './boardsvg.js';
import { dartLabel } from './x01.js';
import { openModal, esc, $, $$ } from './ui.js';
import { say } from './caller.js';
import { db } from './store.js';

const MM = 170; // Koordinaten der Zählsysteme: 1 = Außenkante Doppelring (170 mm)

export function bullRank(d) {
  if (!d) return 9;
  if (d.s === 25 && d.m === 2) return 0;
  if (d.s === 25) return 1;
  if (d.s > 0) return 2;
  return 3;
}
export function bullDist(d) { return d && isFinite(d.x) && isFinite(d.y) ? Math.hypot(d.x, d.y) * MM : null; }

export function bullText(d) {
  if (!d) return '';
  const r = bullRank(d), mm = bullDist(d);
  const dist = mm != null ? ` · ${mm < 10 ? mm.toFixed(1).replace('.', ',') : Math.round(mm)} mm von der Mitte` : '';
  if (r === 0) return `Bullseye${dist}`;
  if (r === 1) return `Bull (25)${dist}`;
  if (r === 3) return 'daneben';
  return `${dartLabel(d)}${dist}`;
}

// throws: Map/obj idx → Dart, contenders: Indizes. → { winner } oder { retry: [Indizes] }
// Liefert das Zählsystem Koordinaten, entscheidet allein der Abstand zur Mitte in mm – auch zwischen
// zwei Darts im Bull oder im Bullseye. Nur ohne Koordinaten zählt das getroffene Feld (50 vor 25 vor Board).
export function decideBull(throws, contenders) {
  const list = contenders.map(i => ({ i, d: throws[i], r: bullRank(throws[i]), mm: bullDist(throws[i]) }));
  const inBoard = list.filter(x => x.r < 3);
  // daneben verliert immer
  const pool = inBoard.length ? inBoard : list;
  if (pool.length === 1) return { winner: pool[0].i };
  if (pool.every(x => x.mm != null)) {
    const min = Math.min(...pool.map(x => x.mm));
    const top = pool.filter(x => x.mm - min < 0.5);   // weniger als 0,5 mm Unterschied gilt als gleich
    return top.length === 1 ? { winner: top[0].i } : { retry: top.map(x => x.i) };
  }
  const best = Math.min(...pool.map(x => x.r));
  let top = pool.filter(x => x.r === best);
  if (top.length === 1) return { winner: top[0].i };
  if (top.every(x => x.mm != null)) {
    const min = Math.min(...top.map(x => x.mm));
    top = top.filter(x => x.mm - min < 0.5);
    if (top.length === 1) return { winner: top[0].i };
  }
  return { retry: top.map(x => x.i) };
}

// Zählt das Gerät per Hand (oder ist das Board ausdrücklich ohne Zählung), wird gleich eingetragen
const boardOpts = board => board === false || handInput() ? null : board || (getBoardSettings().autoConnect ? {} : null);

/* ---------- Am selben Board (vor Ort, Party, lokal) ---------- */
// names: Anzeigenamen in Spielerreihenfolge. Ergebnis: Index des Beginners oder null (abgebrochen).
export function bullOffLocal({ names, board = undefined, title = 'Ausbullen' }) {
  return new Promise(resolve => {
    let order = names.map((_, i) => i), ptr = 0, round = 1, throws = {}, history = [], result = null, bstate = ['off', 'nicht verbunden'];
    let ad = null, done = false, manualOpen = false;
    const finish = v => { if (done) return; done = true; ad?.disconnect(); close(); resolve(v); };
    let box = null;
    const close = openModal('<div id="bullbox"></div>', bx => { box = bx; });
    // Schließen über den Hintergrund/Escape gilt als Abbruch
    const modal = $('#modal'); if (modal) modal.onclick = e => { if (e.target === modal) finish(null); };

    const draw = () => {
      const cur = result ? null : order[ptr];
      const marks = order.filter(i => throws[i] && isFinite(throws[i].x)).map(i => throws[i]);
      const markNo = i => { const k = order.filter(j => throws[j] && isFinite(throws[j].x)).indexOf(i); return k >= 0 ? `<span class="bo-no">${k + 1}</span> ` : ''; };
      box.querySelector('#bullbox').innerHTML = `<h2 style="margin-top:0">${esc(title)}${round > 1 ? ` <small class="muted">– Runde ${round}</small>` : ''}</h2>
        <p class="bo-state"><span class="dot ${bstate[0]}"></span> ${esc(bstate[1])}</p>
        <div class="bo-grid">${order.map(i => `<div class="bo-p ${i === cur ? 'now' : ''} ${result?.winner === i ? 'win' : ''}">
          <div class="bo-name">${markNo(i)}${esc(names[i])}</div>
          <div class="bo-res">${throws[i] ? esc(bullText(throws[i])) : i === cur ? 'wirft jetzt auf das Bull' : 'wartet'}</div></div>`).join('')}</div>
        ${marks.length ? `<div class="bo-board">${boardSvg(marks, { size: 220 })}</div>` : ''}
        ${history.length ? `<p class="muted"><small>${history.map(h => esc(h)).join('<br>')}</small></p>` : ''}
        ${result ? `<div class="bo-win">🎯 ${esc(names[result.winner])} beginnt</div>
          <p class="muted" style="text-align:center">${ad ? 'Darts ziehen – das Spiel startet dann von selbst.' : 'Darts ziehen und „Spiel starten“ tippen.'}</p>
          <div class="row" style="justify-content:center"><button class="btn primary" id="bo-go">Spiel starten</button></div>`
        : `<details class="bo-manual" ${manualOpen ? 'open' : ''}><summary class="muted">${handInput() ? 'Per Hand eintragen' : 'Wer beginnt – direkt festlegen'}</summary>
            ${handInput() ? `<p><b>${esc(names[cur])}</b> hat getroffen:</p>
            <div class="row"><button class="btn small" data-hand="50">Bullseye 50</button><button class="btn small" data-hand="25">Bull 25</button>
              <button class="btn small" data-hand="in">im Board</button><button class="btn small" data-hand="out">daneben</button></div>
            <p style="margin-top:10px">Oder direkt festlegen:</p>` : ''}
            <div class="row">${names.map((n, i) => `<button class="btn small ghost" data-pick="${i}">${esc(n)} beginnt</button>`).join('')}
              <button class="btn small ghost" data-pick="r">Zufall</button></div></details>`}
        <div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn ghost small" id="bo-cancel">Abbrechen</button></div>`;
      const det = $('.bo-manual', box); if (det) det.ontoggle = () => { manualOpen = det.open; };
      $$('[data-hand]', box).forEach(b => b.onclick = () => onDart({ 50: { s: 25, m: 2 }, 25: { s: 25, m: 1 }, in: { s: 20, m: 1 }, out: { s: 0, m: 1 } }[b.dataset.hand], true));
      $$('[data-pick]', box).forEach(b => b.onclick = () => finish(b.dataset.pick === 'r' ? Math.floor(Math.random() * names.length) : +b.dataset.pick));
      const go = $('#bo-go', box); if (go) go.onclick = () => finish(result.winner);
      $('#bo-cancel', box).onclick = () => finish(null);
    };

    function onDart(d, manual = false) {
      if (result || !d) return;
      const i = order[ptr];
      throws[i] = manual ? { s: d.s, m: d.m } : d;
      if (bullRank(d) < 2) say(bullRank(d) === 0 ? 'Bullseye' : 'Bull');
      ptr++;
      if (ptr >= order.length) {
        const r = decideBull(throws, order);
        if (r.winner != null) { result = r; say(`${names[r.winner]} beginnt`); }
        else {
          history.push(`Runde ${round}: ${r.retry.map(i => `${names[i]} ${bullText(throws[i])}`).join(', ')} – unentschieden, nochmal`);
          round++; order = [...r.retry].reverse(); ptr = 0; throws = {};
        }
      }
      draw();
    }

    const bo = boardOpts(board);
    if (bo) {
      ad = new Counter({ onDart: d => onDart(d),
        onTakeout: () => { if (result) finish(result.winner); },
        onStatus: (s, text) => { bstate = [s, text]; draw(); } });
      try { ad.connect(); } catch { }
    } else if (handInput()) { bstate = ['off', 'Eingabe per Hand – bitte eintragen, was getroffen wurde']; manualOpen = true; }
    else bstate = ['error', 'Zähler aus – unter „Zählung“ einrichten oder direkt festlegen'];
    draw();
  });
}

/* ---------- Online: jeder an seinem Board ---------- */
// Der Stand liegt in matches.bulloff = { round, t: { '0': {r, d}, '1': {r, d} } }; jeder schreibt nur seinen eigenen Wurf.
export function onlineBullState(m) {
  const b = m.bulloff || { round: 1, t: {} };
  const t = b.t || {}, round = b.round || 1;
  // Runden mit Gleichstand überspringen
  let r = 1, res = null;
  const hist = [];
  for (; ;) {
    const a = t[`0-${r}`], c = t[`1-${r}`];
    if (!a || !c) break;
    const dec = decideBull({ 0: a, 1: c }, [0, 1]);
    if (dec.winner != null) { res = dec.winner; break; }
    hist.push({ round: r, a, c }); r++;
  }
  return { round: Math.max(r, round), mine: side => t[`${side}-${r}`] || null, winner: res, hist, t };
}

export async function writeOnlineBull(id, side, round, dart) {
  // Beide Spieler schreiben zur selben Zeit: frisch lesen, eigenen Wurf ergänzen, prüfen, ggf. wiederholen
  for (let k = 0; k < 5; k++) {
    const m = await db.freshOne('matches', id).catch(() => null) || await db.get('matches', id);
    const b = m?.bulloff || { round: 1, t: {} };
    const t = { ...(b.t || {}), [`${side}-${round}`]: { s: dart.s, m: dart.m, ...(isFinite(dart.x) ? { x: dart.x, y: dart.y } : {}) } };
    await db.update('matches', id, { bulloff: { round, t } });
    await new Promise(r => setTimeout(r, 400 + Math.random() * 400));
    const chk = await db.freshOne('matches', id).catch(() => null);
    if (chk?.bulloff?.t?.[`${side}-${round}`]) return;
  }
}
