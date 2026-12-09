// Trainingsspiele – reine Logik. Ein Training wird als { mode, opts, seed, log } gespeichert,
// der Stand wird aus dem Log berechnet (Rückgängig und Online-Duell werden dadurch einfach).
import { dartValue, dartLabel, checkout } from './x01.js';

export function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
export const newSeed = () => Math.floor(Math.random() * 2 ** 31);
const BOGEY = new Set([159, 162, 163, 165, 166, 168, 169]);
const tLabel = (n, m) => n === 25 ? (m === 2 ? 'BULL' : '25') : (m === 3 ? 'T' : m === 2 ? 'D' : '') + n;

// gemeinsamer Aufnahme-Zähler (3 Darts)
function pushDart(st, d) {
  if (st.visitPos === 0) st.visit = [];
  st.visit.push(d); st.visitPos = (st.visitPos + 1) % 3;
}
function closeVisit(st) { st.visitPos = 0; }

export const CHECKOUT_RANGES = {
  easy: { label: 'Leicht (2–40)', min: 2, max: 40 },
  mid: { label: 'Mittel (41–80)', min: 41, max: 80 },
  hard: { label: 'Schwer (81–120)', min: 81, max: 120 },
  pro: { label: 'Profi (121–170)', min: 121, max: 170 },
  mix: { label: 'Gemischt (2–170)', min: 2, max: 170 },
};

export const MODES = {
  atc: {
    name: 'Around the Clock', icon: '🕐', better: 'low', unit: 'Darts',
    desc: 'Triff nacheinander 1 bis 20 und zum Schluss Bull. Gewertet wird, wie viele Darts du brauchst.',
    options: [{ key: 'variant', label: 'Felder', choices: [['single', 'Beliebiges Segment'], ['double', 'Nur Doppel'], ['triple', 'Nur Triple']] }],
    defaults: { variant: 'single' },
    init(o) { return { targets: [...Array.from({ length: 20 }, (_, i) => i + 1), 25], idx: 0, darts: 0, visit: [], visitPos: 0, hits: 0 }; },
    dart(st, d, o) {
      pushDart(st, d); st.darts++;
      const t = st.targets[st.idx];
      const need = o.variant === 'double' ? 2 : o.variant === 'triple' ? (t === 25 ? 2 : 3) : 0;
      if (d.s === t && (need === 0 || d.m === need)) { st.idx++; st.hits++; }
      if (st.idx >= st.targets.length) { st.done = true; closeVisit(st); }
    },
    view(st, o) {
      const t = st.targets[Math.min(st.idx, st.targets.length - 1)];
      const m = o.variant === 'double' ? 2 : o.variant === 'triple' ? (t === 25 ? 2 : 3) : 1;
      return { main: st.done ? '✔' : tLabel(t, m), sub: `Ziel ${Math.min(st.idx + 1, 21)} von 21`, progress: st.idx / st.targets.length,
        score: st.darts, scoreText: `${st.darts} Darts`, extra: st.darts ? `Trefferquote ${Math.round(st.hits / st.darts * 100)} %` : '' };
    },
  },

  bob27: {
    name: "Bob's 27", icon: '🎯', better: 'high', unit: 'Punkte',
    desc: 'Doppel-Training: Du startest mit 27 Punkten und wirfst 3 Darts auf jedes Doppel von D1 bis Bull. Jeder Treffer bringt den Wert des Doppels, kein Treffer kostet ihn. Unter 0 ist das Spiel vorbei.',
    options: [], defaults: {},
    init() { return { pts: 27, idx: 0, hits: 0, visit: [], visitPos: 0, rows: [], doublesHit: 0, darts: 0 }; },
    dart(st, d) {
      const t = st.idx < 20 ? st.idx + 1 : 25;
      pushDart(st, d); st.darts++;
      if (d.s === t && d.m === 2) { st.hits++; st.doublesHit++; }
      if (st.visitPos === 0) {
        const val = t === 25 ? 50 : t * 2;
        const delta = st.hits ? st.hits * val : -val;
        st.pts += delta; st.rows.push({ t, hits: st.hits, delta }); st.hits = 0; st.idx++;
        if (st.pts <= 0) { st.done = true; st.failed = true; }
        if (st.idx >= 21) st.done = true;
      }
    },
    view(st) {
      const t = st.idx < 20 ? st.idx + 1 : 25;
      return { main: st.done ? (st.failed ? '✖' : '✔') : tLabel(t, 2), sub: st.failed ? `Ausgeschieden bei ${tLabel(st.rows[st.rows.length - 1].t, 2)}` : `Punkte: ${st.pts}`,
        progress: st.idx / 21, score: st.pts, scoreText: `${st.pts} Punkte`, extra: st.darts ? `Doppelquote ${Math.round(st.doublesHit / st.darts * 100)} %` : '' };
    },
  },

  checkout: {
    name: 'Checkout-Training', icon: '✅', better: 'high', unit: 'Checkouts',
    desc: 'Zufällige Finishes aus dem gewählten Bereich – du hast pro Finish 3 (oder 6/9) Darts, Double-Out. Gezählt werden die getroffenen Checkouts.',
    options: [
      { key: 'range', label: 'Bereich', choices: Object.entries(CHECKOUT_RANGES).map(([k, v]) => [k, v.label]) },
      { key: 'rounds', label: 'Anzahl', choices: [[5, '5 Finishes'], [10, '10 Finishes'], [20, '20 Finishes']] },
      { key: 'darts', label: 'Darts pro Finish', choices: [[3, '3 Darts'], [6, '6 Darts'], [9, '9 Darts']] },
    ],
    defaults: { range: 'mid', rounds: 10, darts: 3 },
    init(o, rand) {
      const R = CHECKOUT_RANGES[o.range] || CHECKOUT_RANGES.mid;
      const pool = []; for (let v = R.min; v <= R.max; v++) if (v !== 1 && !BOGEY.has(v)) pool.push(v);
      const targets = Array.from({ length: +o.rounds }, () => pool[Math.floor(rand() * pool.length)]);
      return { targets, round: 0, rest: targets[0], aDarts: 0, hit: 0, visit: [], visitPos: 0, rows: [], visitStart: targets[0] };
    },
    dart(st, d, o) {
      pushDart(st, d); st.aDarts++;
      const r = st.rest - dartValue(d);
      let end = null;
      if (r < 0 || r === 1 || (r === 0 && d.m !== 2)) { // Bust: Aufnahme vorbei, zurück auf den Stand davor
        st.rest = st.visitStart; st.aDarts = Math.ceil(st.aDarts / 3) * 3; closeVisit(st); st.busts = (st.busts || 0) + 1;
      } else if (r === 0) end = true;
      else st.rest = r;
      if (st.visitPos === 0) st.visitStart = st.rest;
      if (end === null && st.aDarts >= +o.darts) end = false;
      if (end !== null) {
        st.rows.push({ t: st.targets[st.round], ok: end, darts: st.aDarts });
        if (end) st.hit++;
        st.round++; st.aDarts = 0; closeVisit(st);
        if (st.round >= st.targets.length) { st.done = true; return; }
        st.rest = st.visitStart = st.targets[st.round];
      }
    },
    view(st, o) {
      const left = Math.min(3 - st.visitPos, +o.darts - st.aDarts);
      return { main: st.done ? '✔' : String(st.rest), sub: st.done ? '' : `Finish ${st.round + 1} von ${st.targets.length} · noch ${+o.darts - st.aDarts} Darts`,
        hint: st.done ? '' : (checkout(st.rest, left) || (st.rest > 1 ? 'kein Finish mit ' + left + ' Dart' + (left > 1 ? 's' : '') : '')),
        progress: st.round / st.targets.length, score: st.hit, scoreText: `${st.hit} / ${st.targets.length} Checkouts`,
        extra: st.round ? `Quote ${Math.round(st.hit / st.round * 100)} %` : '' };
    },
  },

  scoring: {
    name: 'Scoring (T20)', icon: '💯', better: 'high', unit: 'Average',
    desc: 'Wirf auf die Triple 20 und hol so viele Punkte wie möglich. Am Ende zählt dein 3-Dart-Average.',
    options: [{ key: 'visits', label: 'Aufnahmen', choices: [[10, '10 Aufnahmen (30 Darts)'], [20, '20 Aufnahmen'], [33, '33 Aufnahmen (99 Darts)']] }],
    defaults: { visits: 10 },
    init() { return { pts: 0, darts: 0, vis: 0, cur: 0, visit: [], visitPos: 0, n180: 0, n140: 0, n100: 0, best: 0 }; },
    dart(st, d, o) {
      pushDart(st, d); st.darts++; const v = dartValue(d); st.pts += v; st.cur += v;
      if (st.visitPos === 0) {
        st.vis++; if (st.cur === 180) st.n180++; else if (st.cur >= 140) st.n140++; else if (st.cur >= 100) st.n100++;
        st.best = Math.max(st.best, st.cur); st.cur = 0;
        if (st.vis >= +o.visits) st.done = true;
      }
    },
    view(st, o) {
      const avg = st.darts ? st.pts / st.darts * 3 : 0;
      return { main: avg.toFixed(1).replace('.', ','), sub: `Aufnahme ${Math.min(st.vis + 1, +o.visits)} von ${o.visits} · Ziel: T20`, progress: st.vis / o.visits,
        score: +avg.toFixed(2), scoreText: `Ø ${avg.toFixed(2).replace('.', ',')}`, extra: `180: ${st.n180} · 140+: ${st.n140} · 100+: ${st.n100} · Beste: ${st.best}` };
    },
  },

  shanghai: {
    name: 'Shanghai', icon: '🀄', better: 'high', unit: 'Punkte',
    desc: 'Runde 1 zählt nur die 1, Runde 2 nur die 2 usw. – je 3 Darts. Single, Double und Triple derselben Zahl in einer Aufnahme ist ein „Shanghai“ (+100 Bonus).',
    options: [{ key: 'rounds', label: 'Runden', choices: [[7, '1–7'], [10, '1–10'], [20, '1–20']] }],
    defaults: { rounds: 7 },
    init() { return { r: 1, pts: 0, visit: [], visitPos: 0, mults: new Set(), shanghais: 0, rows: [], cur: 0 }; },
    dart(st, d, o) {
      pushDart(st, d);
      if (d.s === st.r) { st.pts += d.s * d.m; st.cur += d.s * d.m; st.mults.add(d.m); }
      if (st.visitPos === 0) {
        if (st.mults.size === 3) { st.pts += 100; st.shanghais++; }
        st.rows.push({ r: st.r, pts: st.cur, sh: st.mults.size === 3 }); st.cur = 0; st.mults = new Set(); st.r++;
        if (st.r > +o.rounds) st.done = true;
      }
    },
    view(st, o) {
      return { main: st.done ? '✔' : String(st.r), sub: `Runde ${Math.min(st.r, o.rounds)} von ${o.rounds}`, progress: (st.r - 1) / o.rounds,
        score: st.pts, scoreText: `${st.pts} Punkte`, extra: st.shanghais ? `Shanghai × ${st.shanghais} 🎉` : '' };
    },
  },

  c121: {
    name: '121-Challenge', icon: '🏁', better: 'high', unit: 'höchstes Finish',
    desc: 'Checke 121 mit maximal 9 Darts aus. Geschafft: Das Ziel steigt um 1. Nicht geschafft: Es sinkt um 1 (nie unter 121). Gewertet wird dein höchstes geschafftes Finish.',
    options: [{ key: 'rounds', label: 'Versuche', choices: [[5, '5'], [10, '10'], [15, '15']] }],
    defaults: { rounds: 10 },
    init() { return { target: 121, rest: 121, aDarts: 0, round: 0, best: 0, ok: 0, visit: [], visitPos: 0, visitStart: 121 }; },
    dart(st, d, o) {
      pushDart(st, d); st.aDarts++;
      const r = st.rest - dartValue(d); let end = null;
      if (r < 0 || r === 1 || (r === 0 && d.m !== 2)) { st.rest = st.visitStart; st.aDarts = Math.ceil(st.aDarts / 3) * 3; closeVisit(st); }
      else if (r === 0) end = true; else st.rest = r;
      if (st.visitPos === 0) st.visitStart = st.rest;
      if (end === null && st.aDarts >= 9) end = false;
      if (end !== null) {
        if (end) { st.best = Math.max(st.best, st.target); st.ok++; st.target++; } else st.target = Math.max(121, st.target - 1);
        st.round++; st.aDarts = 0; closeVisit(st); st.rest = st.visitStart = st.target;
        if (st.round >= +o.rounds) st.done = true;
      }
    },
    view(st, o) {
      const left = Math.min(3 - st.visitPos, 9 - st.aDarts);
      return { main: st.done ? '✔' : String(st.rest), sub: st.done ? '' : `Ziel ${st.target} · Versuch ${st.round + 1} von ${o.rounds} · noch ${9 - st.aDarts} Darts`,
        hint: st.done ? '' : (checkout(st.rest, left) || ''), progress: st.round / o.rounds,
        score: st.best, scoreText: st.best ? `bestes Finish ${st.best}` : 'noch kein Finish', extra: `${st.ok} von ${st.round} geschafft` };
    },
  },
};

MODES.doubles = {
  name: 'Doppel-Fokus', icon: '🎯', better: 'high', unit: '% Treffer',
  desc: 'Gezielt Doppel üben: Pro Aufnahme ist ein Doppel dran, danach das nächste. Gewertet wird deine Trefferquote.',
  options: [
    { key: 'targets', label: 'Doppel', choices: [['20,16,8', 'D20 · D16 · D8'], ['10,5,18', 'D10 · D5 · D18'], ['12,6,3', 'D12 · D6 · D3'], ['all', 'alle Doppel + Bull']] },
    { key: 'darts', label: 'Darts', choices: [[30, '30 Darts'], [60, '60 Darts'], [90, '90 Darts']] },
  ],
  defaults: { targets: '20,16,8', darts: 30 },
  init(o) {
    const list = o.targets === 'all' ? [...Array.from({ length: 20 }, (_, i) => i + 1), 25] : String(o.targets).split(',').map(Number).filter(n => n >= 1 && (n <= 20 || n === 25));
    return { list: list.length ? list : [20, 16, 8], vis: 0, darts: 0, hits: 0, per: {}, visit: [], visitPos: 0 };
  },
  dart(st, d, o) {
    const t = st.list[st.vis % st.list.length];
    pushDart(st, d); st.darts++;
    const p = st.per[t] || (st.per[t] = { a: 0, h: 0 }); p.a++;
    if (d.s === t && d.m === 2) { st.hits++; p.h++; }
    if (st.visitPos === 0) st.vis++;
    if (st.darts >= +o.darts) { st.done = true; closeVisit(st); }
  },
  view(st, o) {
    const t = st.list[st.vis % st.list.length];
    const pct = st.darts ? st.hits / st.darts * 100 : 0;
    const worst = Object.entries(st.per).filter(([, v]) => v.a >= 3).sort((a, b) => a[1].h / a[1].a - b[1].h / b[1].a)[0];
    return { main: st.done ? '✔' : tLabel(t, 2), sub: `Dart ${Math.min(st.darts + 1, o.darts)} von ${o.darts}`, progress: st.darts / o.darts,
      score: +pct.toFixed(1), scoreText: `${pct.toFixed(1).replace('.', ',')} % Treffer`, extra: `${st.hits} Treffer${worst ? ` · schwächstes: ${tLabel(+worst[0], 2)}` : ''}` };
  },
};

export function newTraining(mode, opts = {}, seed = newSeed()) {
  const M = MODES[mode];
  return { mode, opts: { ...M.defaults, ...opts }, seed, log: [] };
}

export function replay(game) {
  const M = MODES[game.mode];
  const st = M.init(game.opts, rng(game.seed));
  st.done = st.done || false; st.dartsTotal = 0;
  for (const a of game.log) {
    if (st.done) break;
    if (a.skip) { const before = st.visitPos; if (before > 0) for (let i = before; i < 3 && !st.done && st.visitPos !== 0; i++) { M.dart(st, { s: 0, m: 1 }, game.opts); st.dartsTotal++; } }
    else { M.dart(st, a.d, game.opts); st.dartsTotal++; }
  }
  return { st, view: M.view(st, game.opts) };
}

export const optsText = (mode, opts) => (MODES[mode].options || []).map(o => {
  const c = o.choices.find(c => String(c[0]) === String(opts[o.key]));
  if (c) return c[1];
  if (mode === 'doubles' && o.key === 'targets') return String(opts.targets).split(',').map(n => n === '25' ? 'Bull' : 'D' + n).join(' · ');
  return opts[o.key];
}).join(' · ') + (opts.week ? ` · Wochen-Challenge ${opts.week.split('-W')[1]}. KW` : '');

// Vergleich zweier Ergebnisse (für Rekorde und Duelle): >0 wenn a besser ist
export const compare = (mode, a, b) => MODES[mode].better === 'low' ? b - a : a - b;

// Automatisches Tagestraining: mehrere Übungen nacheinander
export const DAILY_PLAN = [
  { mode: 'atc', opts: { variant: 'single' } },
  { mode: 'scoring', opts: { visits: 10 } },
  { mode: 'bob27', opts: {} },
  { mode: 'checkout', opts: { range: 'mid', rounds: 5, darts: 3 } },
];
export { dartLabel };
