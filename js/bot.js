// Computer-Gegner: simuliert Würfe auf einer echten Scheibengeometrie.
// Der Bot zielt auf ein Feld, die Treffer streuen normalverteilt um den Zielpunkt.
// Je kleiner die Streuung (sigma in mm), desto stärker der Bot.
import { checkoutDarts } from './x01.js';

const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const R = { bull: 6.35, outer: 15.9, tIn: 99, tOut: 107, dIn: 162, dOut: 170 };

// Stufen: ungefährer 3-Dart-Average (kalibriert per Simulation, siehe tests)
export const LEVELS = [
  { level: 1, avg: 30, sigma: 27.4 }, { level: 2, avg: 40, sigma: 20.7 }, { level: 3, avg: 50, sigma: 16.5 },
  { level: 4, avg: 60, sigma: 13.2 }, { level: 5, avg: 70, sigma: 11.1 }, { level: 6, avg: 80, sigma: 9.1 },
  { level: 7, avg: 90, sigma: 7.8 }, { level: 8, avg: 100, sigma: 6.3 }, { level: 9, avg: 110, sigma: 5.2 },
];

function gauss() { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

export function segmentAt(x, y) {
  const r = Math.hypot(x, y);
  if (r <= R.bull) return { s: 25, m: 2 };
  if (r <= R.outer) return { s: 25, m: 1 };
  if (r > R.dOut) return { s: 0, m: 1 };
  const ang = Math.atan2(y, x) * 180 / Math.PI;               // 0° = rechts, gegen Uhrzeigersinn
  const k = ((Math.round((90 - ang) / 18) % 20) + 20) % 20;   // 20 oben, im Uhrzeigersinn
  const s = ORDER[k];
  if (r >= R.tIn && r <= R.tOut) return { s, m: 3 };
  if (r >= R.dIn) return { s, m: 2 };
  return { s, m: 1 };
}

export function aimPoint(d) {
  if (d.s === 25) return [0, 0];
  const k = ORDER.indexOf(d.s);
  const a = (90 - k * 18) * Math.PI / 180;
  const r = d.m === 3 ? 103 : d.m === 2 ? 166 : 135;
  return [r * Math.cos(a), r * Math.sin(a)];
}

export function throwAt(target, sigma) {
  const [x, y] = aimPoint(target);
  return segmentAt(x + gauss() * sigma, y + gauss() * sigma);
}

const GOOD_DOUBLES = [32, 40, 16, 24, 36, 20, 8, 12, 28, 4, 2];
// Ziel für den nächsten Dart bei X01 wählen
export function chooseTarget(rest, dartsLeft, out = 'double') {
  const route = rest <= 170 ? checkoutDarts(rest, dartsLeft, out) : null;
  if (route) return route[0];
  if (rest > 70) return { s: 20, m: 3 };
  for (const g of GOOD_DOUBLES) { const s = rest - g; if (s >= 1 && s <= 20) return { s, m: 1 }; }
  if (rest > 40) return { s: 20, m: 1 };
  return { s: Math.max(1, Math.floor(rest / 2)), m: 2 };
}

export function botDart(rest, dartsLeft, level, out = 'double') {
  const L = LEVELS.find(l => l.level === level) || LEVELS[4];
  return throwAt(chooseTarget(rest, dartsLeft, out), L.sigma);
}

// Einstufungsspiel: Bot mit Ø 65, Best of 5
export const PLACEMENT = { avg: 65, sigma: 12.15, legs: 3 };
export function botDartSigma(rest, dartsLeft, sigma, out = 'double') {
  return throwAt(chooseTarget(rest, dartsLeft, out), sigma);
}
