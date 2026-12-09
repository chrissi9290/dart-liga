// KI-Schiedsrichter (Stufe 1): prüft jede Aufnahme direkt im Browser auf Auffälligkeiten.
// Grundlage sind die Autodarts-Daten (Feld, Koordinaten, Zeitpunkt) und der Spielverlauf.
import { dartMM, RINGS } from './boardsvg.js';
import { segmentAt } from './bot.js';
import { dartLabel } from './x01.js';

const WIRE_MM = 2.0;      // so nah am Draht gilt ein Dart als Grenzfall
const DUP_MM = 1.5;       // zwei Darts fast an derselben Stelle
const FAST_MS = 350;      // zwei Erkennungen unplausibel schnell hintereinander

// Abstand zum nächsten Draht + welches Feld auf der anderen Seite läge
function wireInfo(x, y) {
  const r = Math.hypot(x, y);
  const ang = Math.atan2(y, x); // SVG-Koordinaten (y nach unten)
  let best = { d: Infinity, alt: null };
  for (const rr of [RINGS.bull, RINGS.outer, RINGS.tIn, RINGS.tOut, RINGS.dIn, RINGS.dOut]) {
    const d = Math.abs(r - rr);
    if (d < best.d) { const k = (rr + (r < rr ? 1 : -1) * 0.6) / (r || 1); best = { d, px: x * k, py: y * k }; }
  }
  if (r > RINGS.outer) {
    const deg = (ang * 180 / Math.PI + 90 + 360) % 360;          // 0° = oben, im Uhrzeigersinn
    const off = ((deg + 9) % 18 + 18) % 18;                        // Abstand zur letzten Segmentgrenze in Grad
    const dDeg = Math.min(off, 18 - off);
    const d = r * dDeg * Math.PI / 180;
    if (d < best.d) {
      const dir = off < 9 ? -1 : 1; const nd = (deg + dir * (dDeg + 0.8)) * Math.PI / 180;
      best = { d, px: r * Math.sin(nd), py: -r * Math.cos(nd) };
    }
  }
  const altSeg = best.px != null ? segmentAt(best.px, -best.py) : null;
  return { d: best.d, alt: altSeg };
}

export function checkVisit(visit, { finishDart = false } = {}) {
  const flags = [];
  if (!visit || !visit.darts) return flags;
  const pos = visit.darts.map(d => dartMM(d));
  visit.darts.forEach((d, i) => {
    const p = pos[i];
    if (p && !p.match && d.s !== 0) flags.push({ level: 'warn', dart: i, text: `Dart ${i + 1} (${dartLabel(d)}): Die Koordinaten passen nicht zum gemeldeten Feld.` });
    if (p && d.s !== 0) {
      const w = wireInfo(p.x, p.y);
      if (w.d < WIRE_MM && w.alt && (w.alt.s !== d.s || w.alt.m !== d.m)) {
        const last = finishDart && i === visit.darts.length - 1;
        flags.push({ level: last ? 'alert' : 'warn', dart: i, text: `Dart ${i + 1} (${dartLabel(d)}) steckt nur ${w.d.toFixed(1).replace('.', ',')} mm am Draht – daneben wäre ${dartLabel(w.alt)}.${last ? ' Das ist der Checkout-Dart!' : ''}` });
      }
    }
    if (i > 0 && p && pos[i - 1] && Math.hypot(p.x - pos[i - 1].x, p.y - pos[i - 1].y) < DUP_MM)
      flags.push({ level: 'warn', dart: i, text: `Dart ${i} und ${i + 1} an fast derselben Stelle – evtl. doppelt erkannt (Robin Hood?).` });
    if (i > 0 && d.t && visit.darts[i - 1].t && d.t - visit.darts[i - 1].t > 0 && d.t - visit.darts[i - 1].t < FAST_MS)
      flags.push({ level: 'warn', dart: i, text: `Dart ${i + 1} kam nur ${((d.t - visit.darts[i - 1].t) / 1000).toFixed(2).replace('.', ',')} s nach Dart ${i} – evtl. Fehlerkennung.` });
  });
  const filled = visit.darts.filter(d => d.s === 0 && !d.t && !isFinite(d.x)).length;
  if (filled && visit.done) flags.push({ level: 'info', text: `Nur ${3 - filled} Dart${3 - filled === 1 ? '' : 's'} erkannt, Rest als Miss gewertet – Bounce-out oder nicht erkannt?` });
  return flags;
}

// Hinweise zum ganzen Spiel (z. B. viele Korrekturen)
export function checkMatch(game, nameOf) {
  const fixes = {};
  for (const a of game.log || []) if (a.fixed && a.t === 'd') fixes[a.by] = (fixes[a.by] || 0) + 1;
  // Korrekturen zählen wir je Vorgang (erste Dart-Zeile einer Korrektur), grob: Darts / 3 aufrunden
  return Object.entries(fixes).filter(([, n]) => Math.ceil(n / 3) >= 3).map(([by, n]) => ({ level: 'info', text: `${nameOf(by)} hat schon ${Math.ceil(n / 3)} Aufnahmen korrigiert.` }));
}

export function refereeHtml(flags, { canAi = false } = {}) {
  const icon = { alert: '🚨', warn: '⚠️', info: 'ℹ️' };
  if (!flags.length) return `<div class="ref ok">🤖 <b>KI-Schiedsrichter:</b> Aufnahme plausibel ✅${canAi ? ' <button class="btn small ghost" id="aicheck">📷 Bild prüfen</button>' : ''}</div>`;
  const worst = flags.some(f => f.level === 'alert') ? 'alert' : flags.some(f => f.level === 'warn') ? 'warn' : 'info';
  return `<div class="ref ${worst}">🤖 <b>KI-Schiedsrichter:</b><ul>${flags.map(f => `<li>${icon[f.level]} ${f.text}</li>`).join('')}</ul>
    <div class="row"><small class="muted">Bitte kurz aufs Board schauen.</small><span class="spacer"></span>${canAi ? '<button class="btn small" id="aicheck">📷 Mit KI-Bild prüfen</button>' : ''}<button class="btn small" id="refcorr">✎ Korrigieren</button></div></div>`;
}
