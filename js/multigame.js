// Spiele für 1–8 Spieler: X01 (mit Double-In), Cricket (auch Cut-Throat) und Shanghai.
// Wie bei x01.js wird der Zustand aus dem Log neu berechnet (replayMulti). Aktionen:
//   {t:'d', d:{s,m}}  ein Dart      {t:'skip'}  Rest der Aufnahme = Miss      {t:'next'}  Darts gezogen
export const GAME_TYPES = {
  x01: 'X01', cricket: 'Cricket', cutthroat: 'Cricket Cut-Throat', shanghai: 'Shanghai',
};
export const CRICKET_NUMS = [20, 19, 18, 17, 16, 15, 25];
const SHANGHAI_ROUNDS = 7;

export function newMultiGame({ type = 'x01', players, start = 501, in: inMode = 'single', out = 'double', legsToWin = 1, firstStarter = 0, waitTakeout = true }) {
  return { kind: 'multi', cfg: { type, start, in: inMode, out, legsToWin, firstStarter, waitTakeout }, players, log: [] };
}
export const isMulti = game => game?.kind === 'multi';
export function multiLabel(cfg) {
  const base = cfg.type === 'x01' ? `${cfg.start}${cfg.in === 'double' ? ' Double-In' : ''}${cfg.out === 'double' ? ' Double-Out' : cfg.out === 'master' ? ' Master-Out' : ''}` : GAME_TYPES[cfg.type];
  return `${base} · First to ${cfg.legsToWin}`;
}
const val = d => d.s === 25 ? (d.m === 2 ? 50 : 25) : d.s * d.m;

function freshLeg(st) {
  const n = st.players.length;
  st.rest = Array(n).fill(st.cfg.start);
  st.opened = Array(n).fill(st.cfg.in !== 'double');
  st.marks = Array.from({ length: n }, () => Object.fromEntries(CRICKET_NUMS.map(x => [x, 0])));
  st.points = Array(n).fill(0);
  st.round = 1; st.turnInRound = 0;
}

export function replayMulti(game) {
  const n = game.players.length;
  const st = { cfg: game.cfg, players: game.players, legsWon: Array(n).fill(0), legNo: 0, starter: game.cfg.firstStarter || 0,
    current: game.cfg.firstStarter || 0, visits: [], legs: [], winner: null, legWinner: null, pendingNext: false, marksTotal: Array(n).fill(0), dartsTotal: Array(n).fill(0), pointsTotal: Array(n).fill(0) };
  freshLeg(st);
  game.log.forEach((a, i) => apply(st, a, i));
  return st;
}

const openVisit = st => { const v = st.visits[st.visits.length - 1]; return v && !v.done && v.leg === st.legNo ? v : null; };
function advance(st) {
  const n = st.players.length;
  st.current = (st.current + 1) % n;
  if (st.cfg.type === 'shanghai') {
    st.turnInRound++;
    if (st.turnInRound >= n) { st.turnInRound = 0; st.round++; if (st.round > SHANGHAI_ROUNDS) endShanghai(st); }
  }
}
function endTurn(st) { if (st.cfg.waitTakeout) st.pendingNext = true; else advance(st); }

function winLeg(st, p) {
  st.legsWon[p]++;
  st.legs.push({ no: st.legNo, winner: p });
  if (st.legsWon[p] >= st.cfg.legsToWin) { st.winner = p; return; }
  st.legNo++;
  st.starter = (st.starter + 1) % st.players.length;
  st.current = st.starter; st.pendingNext = false;
  freshLeg(st);
}
function endShanghai(st) {
  const best = Math.max(...st.points);
  const leaders = st.points.map((x, i) => x === best ? i : -1).filter(i => i >= 0);
  if (leaders.length === 1) winLeg(st, leaders[0]);
  else { st.round = SHANGHAI_ROUNDS; st.suddenDeath = true; } // Gleichstand: weiter auf der 7
}

function apply(st, a, idx) {
  if (st.winner != null) return;
  if (a.t === 'next') { if (st.pendingNext) { st.pendingNext = false; advance(st); } return; }
  if (st.pendingNext && a.t === 'd') { st.pendingNext = false; advance(st); }
  if (st.pendingNext && a.t === 'skip') { st.pendingNext = false; advance(st); return; }
  const p = st.current;
  let v = openVisit(st);
  if (a.t === 'skip') {
    if (!v) return;
    while (v.darts.length < 3) v.darts.push({ s: 0, m: 1 });
    v.done = true; v.logIdx.push(idx); endTurn(st); return;
  }
  if (a.t !== 'd') return;
  if (!v) { v = { leg: st.legNo, p, darts: [], score: 0, marks: 0, done: false, bust: false, logIdx: [], before: st.rest[p] }; st.visits.push(v); }
  const d = a.d; v.darts.push(d); v.logIdx.push(idx); st.dartsTotal[p]++;
  const T = st.cfg.type;
  if (T === 'x01') {
    let value = val(d);
    if (!st.opened[p]) { if (d.m === 2 && d.s > 0) st.opened[p] = true; else value = 0; }
    const rem = st.rest[p] - value;
    const outOk = st.cfg.out === 'single' || (st.cfg.out === 'double' ? d.m === 2 : d.m >= 2);
    if (rem < 0 || (st.cfg.out !== 'single' && rem === 1) || (rem === 0 && !outOk)) {
      st.pointsTotal[p] -= v.score; st.rest[p] = v.before; v.score = 0; v.bust = true; v.done = true; endTurn(st); return;
    }
    st.rest[p] = rem; v.score += value; st.pointsTotal[p] += value;
    if (rem === 0) { v.done = true; v.finish = true; winLeg(st, p); return; }
  } else if (T === 'cricket' || T === 'cutthroat') {
    if (CRICKET_NUMS.includes(d.s)) {
      const hits = d.m; const mine = st.marks[p][d.s];
      const toClose = Math.min(3 - mine, hits), extra = hits - toClose;
      st.marks[p][d.s] = mine + toClose;
      v.marks += hits; st.marksTotal[p] += hits;
      if (extra > 0) {
        const pts = extra * (d.s === 25 ? 25 : d.s);
        const open = st.players.map((_, i) => i).filter(i => i !== p && st.marks[i][d.s] < 3);
        if (open.length) {
          if (T === 'cricket') { st.points[p] += pts; v.score += pts; }
          else open.forEach(i => { st.points[i] += pts; });
        }
      }
      // Gewonnen: alles zu und Punkte vorne (Cut-Throat: am wenigsten Punkte)
      const allClosed = CRICKET_NUMS.every(x => st.marks[p][x] >= 3);
      const others = st.points.filter((_, i) => i !== p);
      if (allClosed && (T === 'cricket' ? st.points[p] >= Math.max(...others, 0) : st.points[p] <= Math.min(...others))) { v.done = true; winLeg(st, p); return; }
    }
  } else if (T === 'shanghai') {
    const target = st.round;
    if (d.s === target) { const pts = d.s * d.m; st.points[p] += pts; v.score += pts; st.pointsTotal[p] += pts; }
    const ms = new Set(v.darts.filter(x => x.s === target).map(x => x.m));
    if (ms.has(1) && ms.has(2) && ms.has(3)) { v.done = true; v.shanghai = true; winLeg(st, p); return; }
  }
  if (v.darts.length >= 3) { v.done = true; endTurn(st); }
}

export function multiStats(st) {
  return st.players.map((_, i) => ({
    darts: st.dartsTotal[i], legs_won: st.legsWon[i],
    avg: st.cfg.type === 'x01' && st.dartsTotal[i] ? st.pointsTotal[i] / st.dartsTotal[i] * 3 : 0,
    mpr: (st.cfg.type === 'cricket' || st.cfg.type === 'cutthroat') && st.dartsTotal[i] ? st.marksTotal[i] / st.dartsTotal[i] * 3 : 0,
  }));
}
export const shanghaiTarget = st => st.round;
export const SHANGHAI_MAX_ROUNDS = SHANGHAI_ROUNDS;
// Für Anzeige: Darts der laufenden Aufnahme
export const currentVisit = st => openVisit(st) || (st.pendingNext ? st.visits[st.visits.length - 1] : null);
export function cricketMarkSymbol(n) { return ['', '/', '✕', 'Ⓧ'][Math.min(3, n)] || ''; }
