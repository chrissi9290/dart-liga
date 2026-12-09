// Einfache Board-Ansicht wie bei Autodarts: zeigt, wo die Darts der Aufnahme stecken.
import { segmentAt, aimPoint } from './bot.js';
import { dartLabel } from './x01.js';

const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const R = { bull: 6.35, outer: 15.9, tIn: 99, tOut: 107, dIn: 162, dOut: 170 };

function arc(r1, r2, a1, a2) {
  // Winkel in Grad, 0 = oben, im Uhrzeigersinn; SVG: y nach unten
  const p = (r, a) => { const t = (a - 90) * Math.PI / 180; return [(r * Math.cos(t)).toFixed(2), (r * Math.sin(t)).toFixed(2)]; };
  const [x1, y1] = p(r2, a1), [x2, y2] = p(r2, a2), [x3, y3] = p(r1, a2), [x4, y4] = p(r1, a1);
  return `M${x1},${y1}A${r2},${r2} 0 0 1 ${x2},${y2}L${x3},${y3}A${r1},${r1} 0 0 0 ${x4},${y4}Z`;
}

let cached = null;
function boardBase() {
  if (cached) return cached;
  let s = `<circle r="200" fill="#0b0d12"/><circle r="${R.dOut}" fill="#1b1b1b"/>`;
  ORDER.forEach((n, k) => {
    const a1 = k * 18 - 9, a2 = k * 18 + 9, dark = k % 2 === 0;
    const single = dark ? '#1c1c1c' : '#efe3c8', ring = dark ? '#c8102e' : '#0f7a3f';
    s += `<path d="${arc(R.outer, R.tIn, a1, a2)}" fill="${single}"/><path d="${arc(R.tIn, R.tOut, a1, a2)}" fill="${ring}"/>`;
    s += `<path d="${arc(R.tOut, R.dIn, a1, a2)}" fill="${single}"/><path d="${arc(R.dIn, R.dOut, a1, a2)}" fill="${ring}"/>`;
    const t = (k * 18 - 90) * Math.PI / 180;
    s += `<text x="${(186 * Math.cos(t)).toFixed(1)}" y="${(186 * Math.sin(t)).toFixed(1)}" fill="#fff" font-size="17" font-weight="700" text-anchor="middle" dominant-baseline="central" font-family="Barlow Condensed,Arial Narrow,sans-serif">${n}</text>`;
  });
  s += `<circle r="${R.outer}" fill="#0f7a3f"/><circle r="${R.bull}" fill="#c8102e"/>`;
  s += `<g stroke="#9aa3b5" stroke-width=".6" fill="none" opacity=".55">${[R.outer, R.tIn, R.tOut, R.dIn, R.dOut].map(r => `<circle r="${r}"/>`).join('')}</g>`;
  cached = s; return s;
}

// Position eines Darts auf dem Board (mm, SVG-Koordinaten: y nach unten)
function dartPos(d, i) {
  if (d.s === 0 && !(isFinite(d.x) && isFinite(d.y))) return null; // Miss ohne Koordinaten
  if (isFinite(d.x) && isFinite(d.y)) {
    // Autodarts liefert normierte Koordinaten; Vorzeichen der y-Achse prüfen wir am gemeldeten Feld
    for (const [sx, sy] of [[1, 1], [1, -1]]) {
      const x = d.x * R.dOut * sx, yMath = d.y * R.dOut * sy;
      const seg = segmentAt(x, yMath);
      if (seg.s === d.s && (seg.m === d.m || d.s === 0)) return [x, -yMath];
    }
  }
  // Fallback: Mitte des Feldes, leicht versetzt, damit sich Darts nicht verdecken
  const [x, y] = aimPoint(d);
  const off = [[0, 0], [7, 5], [-6, 6]][i % 3];
  const k = d.m === 1 && d.s !== 25 ? 1 : .4;
  return [x + off[0] * k, -(y) + off[1] * k];
}

// Nur Drahtgitter (für die Draufsicht über den Kamerabildern)
function wireBase() {
  let s = `<g fill="none" stroke="rgba(255,255,255,.75)" stroke-width="1.2">${[R.bull, R.outer, R.tIn, R.tOut, R.dIn, R.dOut].map(r => `<circle r="${r}"/>`).join('')}`;
  ORDER.forEach((n, k) => {
    const t = (k * 18 - 9 - 90) * Math.PI / 180;
    s += `<line x1="${(R.outer * Math.cos(t)).toFixed(1)}" y1="${(R.outer * Math.sin(t)).toFixed(1)}" x2="${(R.dOut * Math.cos(t)).toFixed(1)}" y2="${(R.dOut * Math.sin(t)).toFixed(1)}"/>`;
  });
  s += '</g>';
  ORDER.forEach((n, k) => {
    const t = (k * 18 - 90) * Math.PI / 180;
    s += `<text x="${(188 * Math.cos(t)).toFixed(1)}" y="${(188 * Math.sin(t)).toFixed(1)}" fill="#fff" stroke="#000" stroke-width=".6" font-size="15" font-weight="800" text-anchor="middle" dominant-baseline="central" font-family="Barlow Condensed,sans-serif">${n}</text>`;
  });
  return s;
}

// Position in mm (y nach unten) aus Autodarts-Koordinaten, falls sie zum gemeldeten Feld passen
export function dartMM(d) {
  if (!(isFinite(d?.x) && isFinite(d?.y))) return null;
  for (const [sx, sy] of [[1, 1], [1, -1]]) {
    const x = d.x * R.dOut * sx, yMath = d.y * R.dOut * sy;
    const seg = segmentAt(x, yMath);
    if (seg.s === d.s && (seg.m === d.m || d.s === 0)) return { x, y: -yMath, match: true };
  }
  return { x: d.x * R.dOut, y: -d.y * R.dOut, match: false };
}
export const RINGS = R;
export const SEG_ORDER = ORDER;

export function boardSvg(darts = [], { size = '100%', wire = false } = {}) {
  const marks = darts.map((d, i) => {
    const p = dartPos(d, i);
    if (!p) return '';
    return `<g transform="translate(${p[0].toFixed(1)},${p[1].toFixed(1)})"><circle r="9" fill="#f2c230" stroke="#0a1431" stroke-width="3"/><text y="1" fill="#0a1431" font-size="11" font-weight="800" text-anchor="middle" dominant-baseline="central" font-family="Barlow Condensed,sans-serif">${i + 1}</text></g>`;
  }).join('');
  const legend = darts.length ? darts.map((d, i) => `${i + 1}: ${dartLabel(d)}`).join('   ') : 'Noch keine Darts in dieser Aufnahme';
  if (wire) return `<svg class="board-svg" viewBox="-205 -205 410 410" width="100%" height="100%" role="img" aria-label="Draufsicht: ${legend}">${wireBase()}${marks}</svg>`;
  return `<svg class="board-svg" viewBox="-205 -205 410 440" width="${size}" role="img" aria-label="Board mit Treffern: ${legend}">
    ${boardBase()}${marks}
    <text x="0" y="222" fill="#c9d1e6" font-size="15" text-anchor="middle" font-family="Barlow Condensed,sans-serif">${legend}</text></svg>`;
}

// Trefferbild: Felder nach Häufigkeit einfärben, Punkte für Darts mit Koordinaten
export function heatmapSvg(darts) {
  const counts = new Map(); let max = 0, miss = 0;
  for (const d of darts) {
    if (!d || d.s === 0) { miss++; continue; }
    const k = `${d.s}|${d.m}`; const c = (counts.get(k) || 0) + 1; counts.set(k, c); max = Math.max(max, c);
  }
  const heat = c => { const t = c / max; return `rgba(242,${Math.round(194 - 150 * t)},48,${(0.25 + 0.7 * t).toFixed(2)})`; };
  let over = '';
  ORDER.forEach((n, k) => {
    const a1 = k * 18 - 9, a2 = k * 18 + 9;
    const s = counts.get(`${n}|1`), t = counts.get(`${n}|3`), d = counts.get(`${n}|2`);
    if (s) over += `<path d="${arc(R.outer, R.tIn, a1, a2)}" fill="${heat(s)}"/><path d="${arc(R.tOut, R.dIn, a1, a2)}" fill="${heat(s)}"/>`;
    if (t) over += `<path d="${arc(R.tIn, R.tOut, a1, a2)}" fill="${heat(t)}"/>`;
    if (d) over += `<path d="${arc(R.dIn, R.dOut, a1, a2)}" fill="${heat(d)}"/>`;
  });
  const ob = counts.get('25|1'), bu = counts.get('25|2');
  if (ob) over += `<circle r="${R.outer}" fill="${heat(ob)}"/>`;
  if (bu) over += `<circle r="${R.bull}" fill="${heat(bu)}"/>`;
  const dots = darts.filter(d => d && isFinite(d.x) && isFinite(d.y)).slice(-600).map((d, i) => {
    const p = dartPos(d, i); return p ? `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3" fill="#fff" opacity=".55"/>` : '';
  }).join('');
  const total = darts.length;
  return `<svg class="board-svg" viewBox="-205 -205 410 440" role="img" aria-label="Trefferbild aus ${total} Darts">
    ${boardBase()}<g opacity=".95">${over}</g>${dots}
    <text x="0" y="222" fill="#c9d1e6" font-size="15" text-anchor="middle" font-family="Barlow Condensed,sans-serif">${total} Darts · ${miss} daneben</text></svg>`;
}
