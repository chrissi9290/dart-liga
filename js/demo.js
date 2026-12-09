// Beispieldaten für den Demo-Modus
import { db, refreshPlayers } from './store.js';
import { startSeason, recordResult } from './competition.js';
import { isoDate } from './ui.js';

const NAMES = ['Christoph', 'Mike', 'Sandra', 'Jens', 'Kevin', 'Anja', 'Tobi', 'Ralf', 'Lena', 'Marco', 'Steffi', 'Dennis'];

export async function loadDemo() {
  const existing = await db.list('profiles');
  const ps = [];
  for (const n of NAMES) ps.push(existing.find(p => p.name === n) || await db.insert('profiles', { name: n }));
  const ids = ps.map(p => p.id);
  await db.update('profiles', ids[0], { is_admin: true });
  for (const id of ids) await db.update('profiles', id, { placement_avg: Math.round((38 + Math.random() * 45) * 10) / 10, placement_at: new Date().toISOString() });
  await refreshPlayers();

  const start = new Date(); start.setDate(start.getDate() - 35);
  const end = new Date(start); end.setMonth(end.getMonth() + 3);
  const season = await db.insert('seasons', {
    name: 'Winter 2026/27', description: 'Jeder gegen jeden mit Rückspiel, 501 Double-Out, Best of 5',
    start_date: isoDate(start), end_date: isoDate(end), max_per_league: 8,
    game_mode: { start: 501, legs: 3, out: 'double' }, owner_id: ids[0], status: 'signup', ranked: true, promote: 2,
  });
  await db.insert('season_members', ids.map(player_id => ({ season_id: season.id, player_id })));
  await startSeason(season, ids);
  const leagueIds = (await db.list('leagues', { season_id: season.id })).map(l => l.id);

  // nächste Saison mit offener Anmeldung
  const ns = new Date(end); ns.setDate(ns.getDate() + 7); const ne = new Date(ns); ne.setMonth(ne.getMonth() + 3);
  const next = await db.insert('seasons', { name: 'Frühjahr 2027', start_date: isoDate(ns), end_date: isoDate(ne), max_per_league: 8,
    game_mode: { start: 501, legs: 3, out: 'double' }, owner_id: ids[0], status: 'signup', description: 'Anmeldung offen!', ranked: true, prev_season_id: season.id, promote: 2 });
  await db.insert('season_members', ids.slice(1, 6).map(player_id => ({ season_id: next.id, player_id })));

  const ms = (await db.list('matches')).filter(m => leagueIds.includes(m.league_id)).sort((a, b) => a.matchday - b.matchday);
  const now = Date.now();
  for (const m of ms) {
    if (new Date(m.deadline).getTime() < now) {
      const w = Math.random() < .5;
      const l = Math.floor(Math.random() * 3);
      const legs1 = w ? 3 : l, legs2 = w ? l : 3;
      const st = p => {
        const darts = (legs1 + legs2) * (15 + Math.floor(Math.random() * 9));
        const avg = 45 + Math.random() * 35;
        return { player_id: p, darts, points: Math.round(avg * darts / 3), f9darts: (legs1 + legs2) * 9,
          f9points: Math.round((avg + 6) * (legs1 + legs2) * 3), co_att: 4 + Math.floor(Math.random() * 10),
          co_hit: (p === m.p1 ? legs1 : legs2), high_finish: 40 + Math.floor(Math.random() * 80),
          n180: Math.random() < .2 ? 1 : 0, n140: Math.floor(Math.random() * 3), n100: Math.floor(Math.random() * 5),
          legs_won: p === m.p1 ? legs1 : legs2, best_leg: 15 + Math.floor(Math.random() * 10), avg, f9avg: avg + 6 };
      };
      await recordResult(m, legs1, legs2, [st(m.p1), st(m.p2)]);
    } else if (Math.random() < .3) {
      const d = new Date(now + Math.random() * 14 * 864e5); d.setHours(19, 30, 0, 0);
      await db.update('matches', m.id, { scheduled_at: d.toISOString(), status: 'scheduled' });
    }
  }

  const sat = new Date(); sat.setDate(sat.getDate() + ((6 - sat.getDay() + 7) % 7 || 7));
  const t = await db.insert('tournaments', {
    name: 'Samstags-Cup', date: isoDate(sat), start_time: '14:00', mode: 'groups_ko', group_size: 4, advance: 2,
    game_mode: { start: 501, legs: 2, out: 'double' }, owner_id: ids[0], status: 'signup', description: 'Gruppenphase + KO an einem Tag',
  });
  await db.insert('tournament_members', ids.map(player_id => ({ tournament_id: t.id, player_id })));
  return ids[0];
}
