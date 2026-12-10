import { db, players, isOnline } from './store.js';
import { CONFIG } from './config.js';

export function shuffle(a) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// Jeder gegen jeden (Kreis-Verfahren). Liefert Runden mit Paarungen [heim, gast].
export function roundRobin(ids) {
  let a = [...ids]; if (a.length % 2) a.push(null);
  const n = a.length, rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      const x = a[i], y = a[n - 1 - i];
      if (x && y) pairs.push(r % 2 ? [y, x] : [x, y]);
    }
    rounds.push(pairs);
    a = [a[0], a[n - 1], ...a.slice(1, n - 1)];
  }
  return rounds;
}

/* ---------------- Liga ---------------- */
export async function createLeagueSchedule(league, memberIds) {
  let rounds = roundRobin(shuffle(memberIds));
  if (league.double_round) rounds = rounds.concat(rounds.map(r => r.map(([a, b]) => [b, a])));
  const start = new Date(league.start_date + 'T00:00:00'), end = new Date(league.end_date + 'T23:59:00');
  const span = end - start, R = rounds.length;
  const rows = [];
  rounds.forEach((pairs, i) => {
    const deadline = new Date(start.getTime() + span * (i + 1) / R);
    pairs.forEach(([p1, p2]) => rows.push({
      kind: league.format === 'team' ? 'teammatch' : 'league', league_id: league.id, matchday: i + 1, p1, p2,
      deadline: deadline.toISOString(), status: 'open', legs1: 0, legs2: 0,
    }));
  });
  if (rows.length) {
    const created = await db.insert('matches', rows);
    if (league.format === 'team') for (const tm of created) await createRubbers(tm, league);
  }
  await db.update('leagues', league.id, { status: 'running' });
}

// Saison starten.
// ranked = true: Einteilung nach Stärke. Spieler der Vorsaison werden nach Liga und Tabellenplatz
// geordnet, zwischen benachbarten Ligen steigen die besten `promote` auf und die schlechtesten ab.
// Neue Spieler werden nach ihrem Einstufungs-Average einsortiert.
// ranked = false: zufällige Verteilung. Jede Liga hat höchstens max_per_league Spieler, Hin- und Rückrunde.
export async function startSeason(season, memberIds) {
  const max = Math.max(2, season.max_per_league || 8);
  if (memberIds.length < 2) throw new Error('Mindestens 2 Anmeldungen nötig');
  const count = Math.ceil(memberIds.length / max);
  const ordered = season.ranked === false ? shuffle(memberIds) : await rankedOrder(season, memberIds);
  // Ligagrößen möglichst gleich, die oberen Ligen bekommen bei Rest einen Spieler mehr
  const sizes = Array.from({ length: count }, (_, i) => Math.floor(ordered.length / count) + (i < ordered.length % count ? 1 : 0));
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let pos = 0;
  for (let i = 0; i < count; i++) {
    const group = ordered.slice(pos, pos + sizes[i]); pos += sizes[i];
    const league = await db.insert('leagues', {
      name: count > 1 ? `Liga ${letters[i]}` : 'Liga', season_id: season.id, tier: i + 1, description: season.description || '',
      start_date: season.start_date, end_date: season.end_date, double_round: true,
      game_mode: season.game_mode, owner_id: season.owner_id, status: 'signup',
      ...(season.format && season.format !== 'single' ? { format: season.format, team_format: season.team_format || null } : {}),
    });
    await db.insert('league_members', group.map(player_id => ({ league_id: league.id, player_id })));
    await createLeagueSchedule(league, group);
  }
  await db.update('seasons', season.id, { status: 'running' });
}

// Reihenfolge nach Stärke (Index 0 = stärkster Spieler)
export async function rankedOrder(season, memberIds) {
  const profiles = new Map((await db.list('profiles')).map(p => [p.id, p]));
  // Teams: Durchschnitt der Einstufung ihrer Spieler
  const placement = id => {
    const p = profiles.get(id);
    if (p?.members?.length) { const v = p.members.map(x => Number(profiles.get(x)?.placement_avg) || 0).filter(Boolean); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; }
    return Number(p?.placement_avg) || 0;
  };
  let returning = [], seasonAvg = new Map();
  if (season.prev_season_id) {
    const leagues = (await db.list('leagues', { season_id: season.prev_season_id })).sort((a, b) => (a.tier || 0) - (b.tier || 0) || a.name.localeCompare(b.name));
    const allMatches = await db.list('matches');
    const stats = await db.list('player_stats');
    const tiers = [];
    for (const l of leagues) {
      const ids = (await db.list('league_members', { league_id: l.id })).map(m => m.player_id);
      const ms = allMatches.filter(m => m.league_id === l.id);
      tiers.push(standings(ms, ids).map(r => r.id));
      const mids = new Set(ms.map(m => m.id));
      for (const r of stats.filter(x => mids.has(x.match_id))) {
        const a = seasonAvg.get(r.player_id) || { p: 0, d: 0 }; a.p += +r.points || 0; a.d += +r.darts || 0; seasonAvg.set(r.player_id, a);
      }
    }
    // Auf- und Abstieg zwischen benachbarten Ligen
    const k = Math.max(0, season.promote ?? 2);
    for (let i = 0; i < tiers.length - 1 && k > 0; i++) {
      const up = tiers[i + 1].slice(0, k), down = tiers[i].slice(-k);
      if (!up.length || !down.length || tiers[i].length <= k) continue;
      tiers[i] = tiers[i].slice(0, -k).concat(up);
      tiers[i + 1] = down.concat(tiers[i + 1].slice(k));
    }
    returning = tiers.flat().filter(id => memberIds.includes(id));
  }
  const avgOf = id => { const a = seasonAvg.get(id); return a && a.d ? a.p / a.d * 3 : placement(id); };
  const newcomers = memberIds.filter(id => !returning.includes(id)).sort((a, b) => placement(b) - placement(a));
  const list = [...returning];
  for (const id of newcomers) {
    const val = placement(id);
    let idx = list.findIndex(other => avgOf(other) < val);
    if (idx < 0) idx = list.length;
    list.splice(idx, 0, id);
  }
  return list;
}

// opts: { points: {win, draw, loss}, tiebreak: ['diff','h2h','lf','wins','avg'], avg: Map(id → Average) }
export function standings(matchList, memberIds, opts = {}) {
  const PW = opts.points?.win ?? CONFIG.pointsWin, PL = opts.points?.loss ?? CONFIG.pointsLoss, PD = opts.points?.draw ?? CONFIG.pointsDraw ?? 1;
  const t = new Map(memberIds.map(id => [id, { id, sp: 0, s: 0, n: 0, lf: 0, la: 0, pts: 0 }]));
  for (const m of matchList) {
    if (m.status !== 'done' || !m.p1 || !m.p2) continue;
    const a = t.get(m.p1), b = t.get(m.p2); if (!a || !b) continue;
    a.sp++; b.sp++; a.lf += m.legs1; a.la += m.legs2; b.lf += m.legs2; b.la += m.legs1;
    if (!m.winner) { a.u = (a.u || 0) + 1; b.u = (b.u || 0) + 1; a.pts += PD; b.pts += PD; }
    else if (m.winner === m.p1) { a.s++; b.n++; a.pts += PW; b.pts += PL; }
    else { b.s++; a.n++; b.pts += PW; a.pts += PL; }
  }
  const arr = [...t.values()].map(r => ({ u: 0, ...r, diff: r.lf - r.la }));
  // direkter Vergleich (bei Hin- und Rückspiel: Summe beider Spiele)
  const h2h = (x, y) => {
    let px = 0, py = 0, lx = 0, ly = 0;
    for (const m of matchList) {
      if (m.status !== 'done' || !((m.p1 === x.id && m.p2 === y.id) || (m.p1 === y.id && m.p2 === x.id))) continue;
      if (m.winner === x.id) px++; else if (m.winner === y.id) py++;
      lx += m.p1 === x.id ? m.legs1 : m.legs2; ly += m.p1 === x.id ? m.legs2 : m.legs1;
    }
    return (py - px) || (ly - lx);
  };
  const avg = id => +opts.avg?.get(id) || 0;
  const CRIT = { diff: (x, y) => y.diff - x.diff, lf: (x, y) => y.lf - x.lf, h2h, wins: (x, y) => y.s - x.s, avg: (x, y) => avg(y.id) - avg(x.id) };
  const order = (opts.tiebreak?.length ? opts.tiebreak : ['diff', 'lf', 'h2h']).filter(k => CRIT[k]);
  arr.sort((x, y) => { if (y.pts !== x.pts) return y.pts - x.pts; for (const k of order) { const v = CRIT[k](x, y); if (v) return v; } return 0; });
  return arr;
}

/* ---------------- Turnier ---------------- */
export function seedOrder(size) {
  let o = [1];
  while (o.length < size) { const n = o.length * 2 + 1; o = o.flatMap(s => [s, n - s]); }
  return o;
}
export const nextPow2 = n => { let p = 1; while (p < n) p *= 2; return Math.max(2, p); };
export function roundName(round, totalRounds) {
  const left = totalRounds - round;
  return ['Finale', 'Halbfinale', 'Viertelfinale', 'Achtelfinale'][left] || `Runde ${round} (letzte ${2 ** (left + 1)})`;
}

/* ---------- Turnier-Regeln ---------- */
// Alles, was der Admin einstellen kann. Fehlende Werte → Standard (so verhalten sich alte Turniere wie bisher).
export const TIEBREAK_LABEL = { diff: 'Leg-Differenz', h2h: 'Direkter Vergleich', lf: 'Gewonnene Legs', wins: 'Siege', avg: '3-Dart-Average' };
export const KO_ROUND_KEYS = [['early', 'Frühe Runden'], ['r16', 'Achtelfinale'], ['qf', 'Viertelfinale'], ['sf', 'Halbfinale'], ['final', 'Finale'], ['third', 'Spiel um Platz 3']];
export function rulesOf(t = {}) {
  const r = t.rules || {}, g = r.groups || {}, k = r.ko || {};
  return {
    groups: {
      by: g.by || 'size', size: Math.max(3, +(g.size ?? t.group_size ?? 4)), count: Math.max(1, +(g.count || 2)),
      seeding: g.seeding || 'random', double: !!g.double,
      points: { win: +(g.points?.win ?? CONFIG.pointsWin ?? 2), draw: 0, loss: +(g.points?.loss ?? CONFIG.pointsLoss ?? 0) },
      tiebreak: g.tiebreak?.length ? g.tiebreak : ['diff', 'lf', 'h2h'],
      advance: Math.max(1, +(g.advance ?? t.advance ?? 2)), lucky: Math.max(0, +(g.lucky || 0)),
      mode: g.mode || t.game_mode || { start: 501, legs: 2, out: 'double' },
    },
    ko: {
      seeding: k.seeding || (t.mode === 'ko' ? 'random' : 'cross'),
      mode: k.mode || t.game_mode || { start: 501, legs: 2, out: 'double' },
      rounds: k.rounds || {},            // { qf: {legs, sets}, sf: …, final: … } – fehlt = wie Grundeinstellung
      third: !!k.third,
    },
  };
}
export function koRoundKey(round, total) { const left = total - round; return ['final', 'sf', 'qf', 'r16'][left] || 'early'; }
export function koModeFor(t, round, total, third = false) {
  const R = rulesOf(t).ko, base = R.mode, o = R.rounds[third ? 'third' : koRoundKey(round, total)];
  if (!o || !(+o.legs)) return { ...base };
  const gm = { ...base, legs: +o.legs }; delete gm.sets;
  if (+o.sets && (base.type || 'x01') === 'x01') gm.sets = +o.sets;
  return gm;
}
export const standingsOpts = (t, avgMap) => { const g = rulesOf(t).groups; return { points: g.points, tiebreak: g.tiebreak, avg: avgMap }; };

// Bezeichnung eines Turnierspiels (Gruppe A, Viertelfinale, Spiel um Platz 3)
export function stageLabel(m, all = []) {
  if (m.stage === 'ko3') return 'Spiel um Platz 3';
  if (m.stage === 'ko') return roundName(m.round, Math.max(m.round, ...all.filter(x => x.stage === 'ko').map(x => x.round)));
  return m.group_no ? `Gruppe ${'ABCDEFGHIJKLMNOP'[m.group_no - 1] || m.group_no}` : '';
}

// Stärke für die Setzliste: Order of Merit (12 Monate), dann Average, dann Einstufung
export async function seedRating(ids) {
  const { loadMerit } = await import('./merit.js');
  const merit = new Map((await loadMerit({ from: new Date(Date.now() - 365 * 864e5), to: new Date() }).catch(() => [])).map(r => [r.id, r.pts]));
  const stats = await db.list('player_stats').catch(() => []);
  const av = new Map();
  for (const r of stats) { const a = av.get(r.player_id) || { p: 0, d: 0 }; a.p += +r.points || 0; a.d += +r.darts || 0; av.set(r.player_id, a); }
  const one = id => { const a = av.get(id); return a?.d ? a.p / a.d * 3 : +players.get(id)?.placement_avg || 0; };
  const val = id => { const mem = players.get(id)?.members; return mem?.length ? mem.reduce((s, x) => s + one(x), 0) / mem.length : one(id); };
  const mval = id => { const mem = players.get(id)?.members; return mem?.length ? mem.reduce((s, x) => s + (merit.get(x) || 0), 0) : merit.get(id) || 0; };
  return [...ids].sort((a, b) => mval(b) - mval(a) || val(b) - val(a) || Math.random() - .5);
}

export async function startTournament(t, memberIds) {
  if (memberIds.length < 2) throw new Error('Mindestens 2 Teilnehmer nötig');
  const R = rulesOf(t);
  if (t.mode === 'ko') {
    await createKO(t, R.ko.seeding === 'ranked' ? await seedRating(memberIds) : shuffle(memberIds));
  } else {
    const G = R.groups;
    const ids = G.seeding === 'ranked' ? await seedRating(memberIds) : shuffle(memberIds);
    const groupCount = Math.max(1, Math.min(Math.floor(ids.length / 2), G.by === 'count' ? G.count : Math.round(ids.length / G.size)));
    const groups = Array.from({ length: groupCount }, () => []);
    // Schlangenlinie: Topf 1 auf A, B, C …, Topf 2 zurück – bei Setzliste landen die Stärksten in verschiedenen Gruppen
    ids.forEach((id, i) => { const r = Math.floor(i / groupCount), c = i % groupCount; groups[r % 2 ? groupCount - 1 - c : c].push(id); });
    const at = t.date ? `${t.date}T${t.start_time || '12:00'}:00` : null, rows = [];
    groups.forEach((g, gi) => {
      const rr = roundRobin(g), rounds = G.double ? [...rr, ...rr.map(ps => ps.map(([a, b]) => [b, a]))] : rr;
      rounds.forEach((pairs, ri) => pairs.forEach(([p1, p2]) => rows.push({
        kind: 'tournament', tournament_id: t.id, stage: 'group', group_no: gi + 1, round: ri + 1,
        p1, p2, status: 'open', legs1: 0, legs2: 0, scheduled_at: at, game_mode: G.mode })));
    });
    await db.insert('matches', rows);
  }
  await db.update('tournaments', t.id, { status: 'running' });
}

export function groupsOf(matchList) {
  const g = new Map();
  matchList.filter(m => m.stage === 'group').forEach(m => {
    if (!g.has(m.group_no)) g.set(m.group_no, new Set());
    g.get(m.group_no).add(m.p1); g.get(m.group_no).add(m.p2);
  });
  return [...g.entries()].sort((a, b) => a[0] - b[0]).map(([no, set]) => ({ no, members: [...set] }));
}

// Wer kommt weiter? Pro Gruppe die ersten N, dazu die besten Nächstplatzierten (Lucky Loser)
export function qualifiers(t, matchList, avgMap) {
  const G = rulesOf(t).groups, opts = standingsOpts(t, avgMap);
  const tables = groupsOf(matchList).map(g => ({ no: g.no, rows: standings(matchList.filter(m => m.stage === 'group' && m.group_no === g.no), g.members, opts) }));
  const list = [];
  for (let place = 0; place < G.advance; place++) tables.forEach(tb => tb.rows[place] && list.push({ ...tb.rows[place], group: tb.no, place }));
  const lucky = [];
  if (G.lucky) {
    // Vergleich über Punkte und Legs je Spiel, weil Gruppen verschieden groß sein können
    const cand = tables.map(tb => tb.rows[G.advance] && { ...tb.rows[G.advance], group: tb.no, place: G.advance }).filter(Boolean);
    const q = r => r.sp || 1;
    cand.sort((a, b) => b.pts / q(b) - a.pts / q(a) || b.diff / q(b) - a.diff / q(a) || b.lf / q(b) - a.lf / q(a) || (+avgMap?.get(b.id) || 0) - (+avgMap?.get(a.id) || 0));
    lucky.push(...cand.slice(0, G.lucky));
  }
  return { tables, list: [...list, ...lucky], lucky: new Set(lucky.map(r => r.id)) };
}

export async function startKOFromGroups(t, matchList, avgMap) {
  const K = rulesOf(t).ko;
  const { list } = qualifiers(t, matchList, avgMap);
  let seeds;
  if (K.seeding === 'random') seeds = shuffle(list).map(r => r.id);
  else {
    // nach Platz, innerhalb des Platzes nach Leistung → 1. Setzplatz bekommt den schwächsten Gegner
    const q = r => r.sp || 1;
    const byPlace = [...list].sort((a, b) => a.place - b.place || (K.seeding === 'ranked' ? (b.pts / q(b) - a.pts / q(a) || b.diff / q(b) - a.diff / q(a) || b.lf / q(b) - a.lf / q(a)) : a.group - b.group));
    seeds = avoidSameGroup(byPlace, nextPow2(byPlace.length)).map(r => r.id);
  }
  await createKO(t, seeds);
}

// Spieler aus derselben Gruppe sollen sich im KO-Baum möglichst spät begegnen (erste Runde nie, wenn vermeidbar;
// bei zwei Weiterkommenden je Gruppe landen sie in verschiedenen Hälften). Getauscht wird nur innerhalb gleicher Platzierung.
export function avoidSameGroup(seeds, size) {
  const order = seedOrder(size), pos = new Array(size); order.forEach((seed, idx) => { pos[seed - 1] = idx; });
  const R = Math.log2(size), s = [...seeds];
  const meet = (a, b) => Math.floor(Math.log2(pos[a] ^ pos[b])) + 1;   // Runde, in der sich die Plätze a und b treffen können
  const cost = () => { let c = 0; for (let a = 0; a < s.length; a++) for (let b = a + 1; b < s.length; b++) if (s[a] && s[b] && s[a].group === s[b].group) c += 4 ** (R - meet(a, b)); return c; };
  let best = cost(), improved = true;
  for (let guard = 0; improved && guard < 40; guard++) {
    improved = false;
    for (let a = 0; a < s.length; a++) for (let b = a + 1; b < s.length; b++) {
      if (!s[a] || !s[b] || s[a].place !== s[b].place || s[a].group === s[b].group) continue;
      [s[a], s[b]] = [s[b], s[a]];
      const c = cost();
      if (c < best) { best = c; improved = true; } else [s[a], s[b]] = [s[b], s[a]];
    }
  }
  return s;
}

export async function createKO(t, seeds) {
  const K = rulesOf(t).ko;
  const size = nextPow2(seeds.length), rounds = Math.log2(size), order = seedOrder(size);
  const at = t.date ? `${t.date}T${t.start_time || '12:00'}:00` : null, rows = [];
  for (let r = 1; r <= rounds; r++) {
    const count = size / 2 ** r;
    for (let s = 0; s < count; s++) {
      let p1 = null, p2 = null;
      if (r === 1) { p1 = seeds[order[2 * s] - 1] || null; p2 = seeds[order[2 * s + 1] - 1] || null; }
      rows.push({ kind: 'tournament', tournament_id: t.id, stage: 'ko', round: r, slot: s, p1, p2, status: 'open', legs1: 0, legs2: 0,
        scheduled_at: at, game_mode: koModeFor(t, r, rounds) });
    }
  }
  if (K.third && rounds >= 2) rows.push({ kind: 'tournament', tournament_id: t.id, stage: 'ko3', round: rounds, slot: 0, p1: null, p2: null,
    status: 'open', legs1: 0, legs2: 0, scheduled_at: at, game_mode: koModeFor(t, rounds, rounds, true) });
  const inserted = await db.insert('matches', rows);
  // Freilose sofort weitergeben
  for (const m of inserted.filter(m => m.stage === 'ko' && m.round === 1 && (!m.p1 || !m.p2))) {
    const w = m.p1 || m.p2;
    const upd = await db.update('matches', m.id, { status: 'done', winner: w, bye: true });
    await advanceKO(upd, true);
  }
}

// KO-Baum fortschreiben. Online erledigt das die Datenbank (Trigger), damit es auch klappt,
// wenn ein Spieler das Ergebnis bestätigt, der das nächste Spiel nicht bearbeiten darf.
export async function advanceKO(m, force = false) {
  if (!['ko', 'ko3'].includes(m.stage) || m.status !== 'done') return;
  if (isOnline && !force) return;
  const all = await db.list('matches', { tournament_id: m.tournament_id });
  const ko = all.filter(x => x.stage === 'ko'), third = all.find(x => x.stage === 'ko3');
  const maxRound = Math.max(...ko.map(x => x.round));
  if (m.stage === 'ko' && m.round < maxRound) {
    const next = ko.find(x => x.round === m.round + 1 && x.slot === Math.floor(m.slot / 2));
    if (next) await db.update('matches', next.id, m.slot % 2 === 0 ? { p1: m.winner } : { p2: m.winner });
    if (third && m.round === maxRound - 1 && !m.bye) {
      const loser = m.winner === m.p1 ? m.p2 : m.p1;
      await db.update('matches', third.id, m.slot % 2 === 0 ? { p1: loser } : { p2: loser });
    }
    return;
  }
  // Finale (und ggf. Spiel um Platz 3) gespielt → Turnier beendet
  const fin = m.stage === 'ko' ? m : ko.find(x => x.round === maxRound);
  const thirdNow = m.stage === 'ko3' ? m : third;
  if (fin?.status === 'done' && (!thirdNow || thirdNow.status === 'done')) await db.update('tournaments', m.tournament_id, { status: 'done', winner: fin.winner });
  else if (fin?.status === 'done' && m.stage === 'ko') await db.update('tournaments', m.tournament_id, { winner: fin.winner });
}

/* ---------------- Ergebnis eintragen ---------------- */
/* ---------------- Team-Begegnungen ---------------- */
// Standard: 4 Einzel + 2 Doppel (wie im Vereinsdart). Pro Spiel gibt es einen Punkt für die Mannschaft.
export const teamFormatOf = l => ({ singles: l?.team_format?.singles ?? 4, doubles: l?.team_format?.doubles ?? 2 });
export async function createRubbers(tm, league) {
  const tf = teamFormatOf(league);
  const types = [...Array(tf.singles).fill('single'), ...Array(tf.doubles).fill('double')];
  if (!types.length) return;
  await db.insert('matches', types.map((rtype, i) => ({
    kind: 'rubber', parent_id: tm.id, rubber: i + 1, rtype, p1: rtype === 'double' ? tm.p1 : null, p2: rtype === 'double' ? tm.p2 : null,
    status: 'open', legs1: 0, legs2: 0, game_mode: league.game_mode, deadline: tm.deadline,
  })));
}
// Nach jedem Einzelspiel den Stand der Begegnung neu berechnen
export async function rollupTeamMatch(parentId) {
  const parent = await db.get('matches', parentId); if (!parent || parent.status === 'done') return;
  const rubbers = await db.list('matches', { parent_id: parentId });
  const won = s => rubbers.filter(r => r.status === 'done' && (s === 0 ? r.legs1 > r.legs2 : r.legs2 > r.legs1)).length;
  const a = won(0), b = won(1);
  if (rubbers.length && rubbers.every(r => r.status === 'done')) return recordResult(parent, a, b, []);
  if (a !== parent.legs1 || b !== parent.legs2 || parent.status !== 'live') await db.update('matches', parentId, { legs1: a, legs2: b, status: a + b ? 'live' : parent.status });
}

export async function recordResult(match, legs1, legs2, statRows = [], extra = {}) {
  const allowDraw = match.kind === 'teammatch' && match.stage !== 'ko';
  if (legs1 === legs2 && !allowDraw) throw new Error('Unentschieden ist nicht möglich');
  const winner = legs1 > legs2 ? match.p1 : legs2 > legs1 ? match.p2 : null;
  const upd = await db.update('matches', match.id, { status: 'done', legs1, legs2, winner, finished_at: new Date().toISOString(), pending_result: null, ...extra });
  if (statRows.length) await db.insert('player_stats', statRows.map(r => ({ ...r, match_id: match.id })));
  await advanceKO(upd);
  if (upd.kind === 'rubber' && upd.parent_id) await rollupTeamMatch(upd.parent_id);
  return upd;
}

export function legsToWinFor(entity) {
  const gm = entity?.game_mode || {};
  const setsToWin = +gm.sets || 0;
  const type = gm.type || 'x01';
  if (type !== 'x01') return { type, start: 501, legsToWin: gm.legs || 3, setsToWin: 0, out: 'double', target: gm.legs || 3, unit: 'Legs' };
  return { type, start: gm.start || 501, legsToWin: gm.legs || 3, setsToWin, out: gm.out || 'double', in: gm.in || 'single', target: setsToWin || gm.legs || 3, unit: setsToWin ? 'Sets' : 'Legs' };
}

/* ---------------- Teams / Doppel ---------------- */
// Spieler-Einträge können Teams sein (Profil mit members). Gehört uid zu dieser Seite?
export function onSide(m, side, uid) {
  if (!uid) return false;
  const pid = side === 0 ? m.p1 : m.p2, arr = side === 0 ? m.side1 : m.side2;
  if (pid === uid || arr?.includes(uid)) return true;
  return !!players.get(pid)?.members?.includes(uid);
}
export const sideOfUser = (m, uid) => onSide(m, 0, uid) ? 0 : onSide(m, 1, uid) ? 1 : -1;
// Werfer-Reihenfolge fürs Doppel: [[a1, a2], [b1, b2]] oder null
export function matchTeams(m) {
  if (m.side1?.length > 1 && m.side2?.length > 1) return [m.side1, m.side2];
  const a = players.get(m.p1)?.members, b = players.get(m.p2)?.members;
  if (m.kind !== 'teammatch' && a?.length === 2 && b?.length === 2) return [a, b];
  return null;
}

// Passt ein Eintrag (Spieler oder Team) zum Format einer Saison/eines Turniers?
export function fitsFormat(p, format = 'single') {
  if (!p) return false;
  if (format === 'double') return !!p.is_team && p.members?.length === 2;
  if (format === 'team') return !!p.is_team && p.team_type === 'team';
  return !p.is_team;
}
export const FORMAT_LABEL = { single: 'Einzel', double: 'Doppel', team: 'Mannschaft' };
// Teams, in denen uid spielt und die zum Format passen
export const myTeamsFor = (uid, format) => [...players.values()].filter(p => fitsFormat(p, format) && p.members?.includes(uid));
