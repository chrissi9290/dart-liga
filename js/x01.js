// X01-Spiel-Engine (501/301 …). Reine Logik, ohne DOM.
// Ein Spiel wird als { cfg, players, log } gespeichert; der Spielstand wird aus dem Log berechnet.
// Dadurch sind Rückgängig, Online-Synchronisation und Statistik ganz einfach.

export const IMPOSSIBLE_VISITS = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);
const BOGEY_FINISH = new Set([159, 162, 163, 165, 166, 168, 169]);

// waitTakeout: Nach einer vollen Aufnahme bleibt der Spieler am Wurf, bis die Darts gezogen sind
// (Darts gezogen laut Zähler oder Knopf „Weiter“). So kann er vorher noch korrigieren.
// setsToWin > 0: Satz-Modus wie bei der PDC – legsToWin gilt dann pro Satz.
// teams: [[idA1, idA2], [idB1, idB2]] für Doppel – die Werfer einer Seite wechseln sich ab.
export function newGame({ start = 501, legsToWin = 3, setsToWin = 0, out = 'double', in: inMode = 'single', players, firstStarter = 0, waitTakeout = true, teams = null }) {
  const cfg = { start, legsToWin, out, firstStarter, waitTakeout };
  if (inMode === 'double') cfg.in = 'double';
  if (setsToWin) cfg.setsToWin = setsToWin;
  if (teams) cfg.teams = teams;
  return { cfg, players, log: [] };
}
// Ziel und Beschriftung des Spiels
export const matchTarget = cfg => cfg.setsToWin || cfg.legsToWin;
export const modeLabel = cfg => (cfg.in === 'double' ? 'Double-In · ' : '') + (cfg.setsToWin ? `First to ${cfg.setsToWin} Sets · ${cfg.legsToWin} Legs je Set` : `First to ${cfg.legsToWin}`);
export function progressLabel(st) {
  return st.cfg.setsToWin ? `Set ${st.setNo + 1} · Leg ${st.setLegs[0] + st.setLegs[1] + 1}` : `Leg ${st.legNo + 1}`;
}
// Wer wirft bei Seite p gerade (Doppel)? Sonst null.
export function throwerOf(st, p) {
  const t = st.cfg.teams?.[p]; if (!t?.length) return null;
  return t[(st.sideVisits[p] + Math.floor(st.legNo / 2)) % t.length];
}

export const dartValue = d => d.s === 25 ? (d.m === 2 ? 50 : 25) : d.s * d.m;
export const dartLabel = d => {
  if (!d || d.s === 0) return 'Miss';
  if (d.s === 25) return d.m === 2 ? 'BULL' : '25';
  return (d.m === 3 ? 'T' : d.m === 2 ? 'D' : '') + d.s;
};
function isFinisher(d, out) {
  if (out === 'single') return true;
  if (out === 'master') return d.m >= 2;
  return d.m === 2; // double out (Bull = D25)
}

export function canCheckoutVisit(total, out = 'double') {
  if (out === 'single') return total <= 180;
  return total <= 170 && !BOGEY_FINISH.has(total);
}

// Spielstand aus Log berechnen
export function replay(game) {
  const { cfg, players } = game;
  const st = {
    cfg, players, legsWon: [0, 0], legNo: 0, starter: cfg.firstStarter || 0,
    current: cfg.firstStarter || 0, rest: [cfg.start, cfg.start], visits: [], legs: [], winner: null,
    setsWon: [0, 0], setLegs: [0, 0], setNo: 0, setStarter: cfg.firstStarter || 0, sideVisits: [0, 0], opened: [false, false],
  };
  Object.defineProperty(st, 'score', { get() { return this.cfg.setsToWin ? this.setsWon : this.legsWon; } });
  game.log.forEach((a, i) => applyAction(st, a, i));
  return st;
}

function openVisit(st) {
  const v = st.visits[st.visits.length - 1];
  return v && !v.done ? v : null;
}

function finishLeg(st, p) {
  st.legsWon[p]++;
  st.legs.push({ no: st.legNo, winner: p, starter: st.starter, set: st.setNo });
  st.sideVisits = [0, 0]; st.opened = [false, false];
  if (st.cfg.setsToWin) {
    st.setLegs[p]++;
    if (st.setLegs[p] >= st.cfg.legsToWin) {
      st.setsWon[p]++;
      if (st.setsWon[p] >= st.cfg.setsToWin) { st.winner = p; return; }
      // neuer Satz: der andere Spieler beginnt den Satz
      st.setNo++; st.setLegs = [0, 0];
      st.setStarter = 1 - st.setStarter;
      st.starter = st.setStarter;
    } else st.starter = 1 - st.starter;
  } else {
    if (st.legsWon[p] >= st.cfg.legsToWin) { st.winner = p; return; }
    st.starter = 1 - st.starter;
  }
  st.legNo++;
  st.current = st.starter;
  st.rest = [st.cfg.start, st.cfg.start];
}
function closeVisit(st, v) { if (v.p != null && st.winner == null && !v.finish) st.sideVisits[v.p]++; }

function endTurn(st, p) {
  if (st.cfg.waitTakeout) st.pendingNext = true; else st.current = 1 - p;
}
function applyAction(st, a, idx = -1) {
  if (st.winner != null) return;
  if (a.t === 'next') { if (st.pendingNext) { st.pendingNext = false; st.current = 1 - st.current; } return; }
  // Kommt ein neuer Dart/eine Summe, ohne dass gezogen wurde: Wechsel automatisch nachholen
  if (st.pendingNext && (a.t === 'd' || a.t === 'v')) { st.pendingNext = false; st.current = 1 - st.current; }
  if (st.pendingNext && a.t === 'skip') { st.pendingNext = false; st.current = 1 - st.current; return; }
  const p = st.current;
  if (a.t === 'd') {
    let v = openVisit(st);
    if (!v) { v = { leg: st.legNo, set: st.setNo, p, by: throwerOf(st, p), before: st.rest[p], darts: [], total: 0, bust: false, done: false, finish: false, logIdx: [] }; st.visits.push(v); }
    v.darts.push(a.d); v.logIdx.push(idx);
    // Double-In: Punkte zählen erst ab dem ersten Doppel (oder Bull) der Leg
    if (st.cfg.in === 'double' && !st.opened[p]) {
      if (a.d.m === 2 && a.d.s > 0) st.opened[p] = true;
      else v.darts[v.darts.length - 1] = { ...a.d, dead: true };
    }
    const sum = v.darts.reduce((s, d) => s + (d.dead ? 0 : dartValue(d)), 0);
    const remaining = v.before - sum;
    if (remaining < 0 || (st.cfg.out !== 'single' && remaining === 1) || (remaining === 0 && !isFinisher(a.d, st.cfg.out))) {
      v.bust = true; v.total = 0; v.done = true; closeVisit(st, v); endTurn(st, p);
    } else if (remaining === 0) {
      v.total = sum; v.done = true; v.finish = true; st.rest[p] = 0; finishLeg(st, p);
    } else if (v.darts.length >= 3) {
      v.total = sum; v.done = true; st.rest[p] = remaining; closeVisit(st, v); endTurn(st, p);
    } else {
      v.total = sum;
    }
  } else if (a.t === 'v') { // Aufnahme als Summe (Handeingabe)
    const before = st.rest[p];
    const remaining = before - a.total;
    if (a.total > 0) st.opened[p] = true;
    const v = { leg: st.legNo, set: st.setNo, p, by: throwerOf(st, p), before, darts: null, n: 3, total: a.total, bust: false, done: true, finish: false, logIdx: [idx] };
    if (remaining < 0 || (st.cfg.out !== 'single' && remaining === 1)) { v.bust = true; v.total = 0; st.visits.push(v); closeVisit(st, v); st.current = 1 - p; }
    else if (remaining === 0) { v.finish = true; v.n = a.n || 3; st.visits.push(v); st.rest[p] = 0; finishLeg(st, p); }
    else { st.visits.push(v); st.rest[p] = remaining; closeVisit(st, v); st.current = 1 - p; }
  } else if (a.t === 'skip') { // Rest der Aufnahme = Miss (z. B. nach Takeout)
    const v = openVisit(st);
    if (v) { v.logIdx.push(idx); while (v.darts.length < 3) v.darts.push({ s: 0, m: 1 }); v.done = true; st.rest[p] = v.before - v.total; closeVisit(st, v); st.current = 1 - p; }
  }
}

// Gültigkeit prüfen, bevor eine Aktion ins Log geht
export function validateAction(st, a) {
  if (st.winner != null) return 'Spiel ist beendet';
  if (a.t === 'v') {
    if (openVisit(st)) return 'Erst die angefangene Aufnahme beenden';
    if (!(a.total >= 0 && a.total <= 180) || IMPOSSIBLE_VISITS.has(a.total)) return 'Diese Punktzahl ist mit 3 Darts nicht möglich';
    const rest = st.rest[st.current];
    if (a.total === rest && !canCheckoutVisit(a.total, st.cfg.out)) return `${a.total} kann man nicht auschecken`;
  }
  if (a.t === 'd') {
    const d = a.d;
    if (d.s === 25 && d.m === 3) return 'Triple-Bull gibt es nicht';
  }
  return null;
}

// Eine Aufnahme nachträglich korrigieren: ersetzt ihre Einträge im Log durch neue Darts
export function fixVisit(game, visitIndex, newDarts, by) {
  const st = replay(game);
  const v = st.visits[visitIndex];
  if (!v || !v.logIdx?.length) throw new Error('Diese Aufnahme kann nicht korrigiert werden');
  const first = Math.min(...v.logIdx), last = Math.max(...v.logIdx);
  const entries = newDarts.map(d => ({ t: 'd', d: { s: d.s, m: d.m }, by, fixed: true }));
  const sum = newDarts.reduce((a, d) => a + dartValue(d), 0);
  const finishes = sum === v.before;
  if (newDarts.length < 3 && v.done && !finishes) entries.push({ t: 'skip', by, fixed: true });
  return [...game.log.slice(0, first), ...entries, ...game.log.slice(last + 1)];
}

export function currentRest(st) {
  if (st.pendingNext) {
    const v = st.visits[st.visits.length - 1];
    return { p: st.current, rest: st.rest[st.current], darts: v?.darts || [], dartsLeft: 0, pending: true };
  }
  const v = openVisit(st);
  if (v) return { p: v.p, rest: v.before - v.total, darts: v.darts, dartsLeft: 3 - v.darts.length };
  return { p: st.current, rest: st.rest[st.current], darts: [], dartsLeft: 3 };
}

/* ---------- Checkout-Vorschläge ---------- */
const ALL = [];
for (let s = 20; s >= 1; s--) ALL.push({ s, m: 3 });
ALL.push({ s: 25, m: 2 }, { s: 25, m: 1 });
for (let s = 20; s >= 1; s--) ALL.push({ s, m: 1 });
for (let s = 20; s >= 1; s--) ALL.push({ s, m: 2 });
const DOUBLES = [20, 16, 18, 12, 10, 8, 14, 6, 4, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1].map(s => ({ s, m: 2 })).concat([{ s: 25, m: 2 }]);
const FINISHERS = { double: DOUBLES, master: DOUBLES.concat(ALL.filter(d => d.m === 3)), single: ALL };

// genau einen "Stelldart" mit Wert n finden (Singles bevorzugt)
function setup(n, allowDouble = true) {
  if (n >= 1 && n <= 20) return { s: n, m: 1 };
  if (n === 25) return { s: 25, m: 1 };
  if (n % 3 === 0 && n <= 60 && n > 0) return { s: n / 3, m: 3 };
  if (n === 50) return { s: 25, m: 2 };
  if (allowDouble && n % 2 === 0 && n <= 40 && n > 0) return { s: n / 2, m: 2 };
  return null;
}
const coCache = {};
export function checkout(rest, dartsLeft = 3, out = 'double') {
  const r = checkoutDarts(rest, dartsLeft, out);
  return r ? r.map(dartLabel).join(' ') : null;
}
export function checkoutDarts(rest, dartsLeft = 3, out = 'double') {
  const key = `${rest}|${dartsLeft}|${out}`;
  if (key in coCache) return coCache[key];
  const fin = FINISHERS[out] || DOUBLES;
  const one = r => fin.find(d => dartValue(d) === r);
  const two = r => {
    for (const allowD of [false, true]) for (const f of fin) { const a = setup(r - dartValue(f), allowD); if (a) return [a, f]; }
    return null;
  };
  let res = null;
  if (rest > 0 && rest <= 180) {
    const o = one(rest);
    if (o) res = [o];
    if (!res && dartsLeft >= 2) res = two(rest);
    if (!res && dartsLeft >= 3) {
      for (const a of ALL) { const t = two(rest - dartValue(a)); if (t) { res = [a, ...t]; break; } }
    }
  }
  coCache[key] = res;
  return res;
}

/* ---------- Statistik ---------- */
const singleDartOut = (r, out) => out === 'single' ? r <= 60 : (r === 50 || (r <= 40 && r % 2 === 0 && r > 0));

// byPlayer: im Doppel die Werte eines einzelnen Werfers (Visits mit v.by === byPlayer)
export function computeStats(st, byPlayer = null) {
  const out = st.cfg.out;
  const res = [0, 1].map(() => ({
    darts: 0, points: 0, f9points: 0, f9darts: 0, co_hit: 0, co_att: 0,
    high_finish: 0, n180: 0, n140: 0, n100: 0, n60: 0, legs_won: 0, best_leg: null, high_score: 0,
  }));
  const legDarts = {}; // `${leg}|${p}` -> darts
  const visitNo = {};
  for (const v of st.visits) {
    if (byPlayer && v.by !== byPlayer) continue;
    const r = res[v.p];
    const nd = v.darts ? v.darts.length : (v.finish ? v.n : 3);
    r.darts += nd; r.points += v.total;
    const k = `${v.leg}|${v.p}`;
    visitNo[k] = (visitNo[k] || 0) + 1;
    legDarts[k] = (legDarts[k] || 0) + nd;
    if (visitNo[k] <= 3) { r.f9points += v.total; r.f9darts += nd; }
    if (v.done && !v.bust) {
      if (v.total === 180) r.n180++; else if (v.total >= 140) r.n140++; else if (v.total >= 100) r.n100++; else if (v.total >= 60) r.n60++;
      r.high_score = Math.max(r.high_score, v.total);
    }
    // Checkout-Versuche
    if (v.darts) {
      let rem = v.before;
      for (const d of v.darts) { if (singleDartOut(rem, out)) r.co_att++; rem -= dartValue(d); if (rem < 0) break; }
    } else if (v.finish || singleDartOut(v.before, out)) {
      r.co_att += 1; // bei Summen-Eingabe unbekannt: 1 Versuch je Aufnahme
    }
    if (v.finish) {
      r.co_hit++; r.legs_won++;
      r.high_finish = Math.max(r.high_finish, v.before);
      r.best_leg = r.best_leg == null ? legDarts[k] : Math.min(r.best_leg, legDarts[k]);
    }
  }
  return res.map(r => ({ ...r, avg: r.darts ? r.points / r.darts * 3 : 0, f9avg: r.f9darts ? r.f9points / r.f9darts * 3 : 0 }));
}
