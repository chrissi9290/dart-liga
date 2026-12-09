// Wochen-Challenge: jede Kalenderwoche eine Übung für alle, mit gleichen Zufallszahlen
import { MODES, compare } from './training.js';

const ROTATION = [
  { mode: 'bob27', opts: {} },
  { mode: 'checkout', opts: { range: 'mid', rounds: 10, darts: 3 } },
  { mode: 'scoring', opts: { visits: 20 } },
  { mode: 'atc', opts: { variant: 'double' } },
  { mode: 'c121', opts: { rounds: 10 } },
  { mode: 'shanghai', opts: { rounds: 20 } },
  { mode: 'doubles', opts: { targets: 'all', darts: 60 } },
  { mode: 'checkout', opts: { range: 'hard', rounds: 10, darts: 6 } },
];

// ISO-Kalenderwoche, z. B. "2026-W50"
export function weekKey(d = new Date()) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear(), w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}
export function weekEnd(d = new Date()) {
  const e = new Date(d); const day = e.getDay() || 7; e.setDate(e.getDate() + (7 - day)); e.setHours(23, 59, 59, 0); return e;
}
const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

export function challengeFor(key = weekKey()) {
  const [y, w] = key.split('-W').map(Number);
  const c = ROTATION[(y * 53 + w) % ROTATION.length];
  return { key, week: w, mode: c.mode, opts: { ...MODES[c.mode].defaults, ...c.opts, week: key, seed: hash(key) % 2147483647 } };
}

// Bestes Ergebnis je Spieler in einer Woche
export function weekBoard(results, key) {
  const c = challengeFor(key);
  const best = new Map();
  results.filter(r => r.mode === c.mode && r.opts?.week === key).forEach(r => {
    const cur = best.get(r.player_id);
    if (!cur || compare(c.mode, +r.score, +cur.score) > 0) best.set(r.player_id, r);
  });
  return [...best.values()].sort((a, b) => compare(c.mode, +b.score, +a.score));
}

// Sieger aller vergangenen Wochen
export function weeklyWinners(results) {
  const keys = [...new Set(results.filter(r => r.opts?.week).map(r => r.opts.week))].filter(k => k < weekKey()).sort().reverse();
  return keys.map(k => { const b = weekBoard(results, k); return b[0] ? { key: k, player: b[0].player_id, score: b[0].score, mode: challengeFor(k).mode } : null; }).filter(Boolean);
}
