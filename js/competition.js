import { db, players } from './store.js';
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

export function standings(matchList, memberIds) {
  const t = new Map(memberIds.map(id => [id, { id, sp: 0, s: 0, n: 0, lf: 0, la: 0, pts: 0 }]));
  for (const m of matchList) {
    if (m.status !== 'done' || !m.p1 || !m.p2) continue;
    const a = t.get(m.p1), b = t.get(m.p2); if (!a || !b) continue;
    a.sp++; b.sp++; a.lf += m.legs1; a.la += m.legs2; b.lf += m.legs2; b.la += m.legs1;
    if (!m.winner) { a.u = (a.u || 0) + 1; b.u = (b.u || 0) + 1; a.pts += CONFIG.pointsDraw ?? 1; b.pts += CONFIG.pointsDraw ?? 1; }
    else if (m.winner === m.p1) { a.s++; b.n++; a.pts += CONFIG.pointsWin; b.pts += CONFIG.pointsLoss; }
    else { b.s++; a.n++; b.pts += CONFIG.pointsWin; a.pts += CONFIG.pointsLoss; }
  }
  const arr = [...t.values()].map(r => ({ u: 0, ...r, diff: r.lf - r.la }));
  // direkter Vergleich als letztes Kriterium
  const h2h = (x, y) => {
    const m = matchList.find(m => m.status === 'done' && ((m.p1 === x.id && m.p2 === y.id) || (m.p1 === y.id && m.p2 === x.id)));
    return m ? (m.winner === x.id ? -1 : 1) : 0;
  };
  arr.sort((x, y) => y.pts - x.pts || y.diff - x.diff || y.lf - x.lf || h2h(x, y));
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

export async function startTournament(t, memberIds) {
  const ids = shuffle(memberIds);
  if (ids.length < 2) throw new Error('Mindestens 2 Teilnehmer nötig');
  if (t.mode === 'ko') {
    await createKO(t, ids);
  } else {
    const gs = Math.max(3, t.group_size || 4);
    const groupCount = Math.max(1, Math.round(ids.length / gs));
    const groups = Array.from({ length: groupCount }, () => []);
    ids.forEach((id, i) => { const r = Math.floor(i / groupCount), c = i % groupCount; groups[r % 2 ? groupCount - 1 - c : c].push(id); });
    const rows = [];
    groups.forEach((g, gi) => roundRobin(g).forEach((pairs, ri) => pairs.forEach(([p1, p2]) => rows.push({
      kind: 'tournament', tournament_id: t.id, stage: 'group', group_no: gi + 1, round: ri + 1,
      p1, p2, status: 'open', legs1: 0, legs2: 0, scheduled_at: t.date ? `${t.date}T${t.start_time || '12:00'}:00` : null,
    }))));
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

export async function startKOFromGroups(t, matchList) {
  const groups = groupsOf(matchList);
  const adv = Math.max(1, t.advance || 2);
  const tables = groups.map(g => standings(matchList.filter(m => m.stage === 'group' && m.group_no === g.no), g.members));
  const seeds = [];
  for (let place = 0; place < adv; place++) {
    const row = tables.map(tb => tb[place]?.id).filter(Boolean);
    seeds.push(...(place % 2 ? row.reverse() : row)); // Gruppenzweite kreuzen
  }
  await createKO(t, seeds);
}

export async function createKO(t, seeds) {
  const size = nextPow2(seeds.length), rounds = Math.log2(size), order = seedOrder(size);
  const rows = [];
  for (let r = 1; r <= rounds; r++) {
    const count = size / 2 ** r;
    for (let s = 0; s < count; s++) {
      let p1 = null, p2 = null;
      if (r === 1) { p1 = seeds[order[2 * s] - 1] || null; p2 = seeds[order[2 * s + 1] - 1] || null; }
      rows.push({ kind: 'tournament', tournament_id: t.id, stage: 'ko', round: r, slot: s, p1, p2, status: 'open', legs1: 0, legs2: 0,
        scheduled_at: t.date ? `${t.date}T${t.start_time || '12:00'}:00` : null });
    }
  }
  const inserted = await db.insert('matches', rows);
  // Freilose sofort weitergeben
  for (const m of inserted.filter(m => m.round === 1 && (!m.p1 || !m.p2))) {
    const w = m.p1 || m.p2;
    const upd = await db.update('matches', m.id, { status: 'done', winner: w, bye: true });
    await advanceKO(upd);
  }
}

export async function advanceKO(m) {
  if (m.stage !== 'ko' || m.status !== 'done') return;
  const all = await db.list('matches', { tournament_id: m.tournament_id });
  const ko = all.filter(x => x.stage === 'ko');
  const maxRound = Math.max(...ko.map(x => x.round));
  if (m.round === maxRound) {
    await db.update('tournaments', m.tournament_id, { status: 'done', winner: m.winner });
    return;
  }
  const next = ko.find(x => x.round === m.round + 1 && x.slot === Math.floor(m.slot / 2));
  if (next) await db.update('matches', next.id, m.slot % 2 === 0 ? { p1: m.winner } : { p2: m.winner });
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
