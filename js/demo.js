// Beispieldaten für den Demo-Modus
import { db, refreshPlayers } from './store.js';
import { createLeagueSchedule, recordResult } from './competition.js';
import { isoDate } from './ui.js';

const NAMES = ['Christoph', 'Mike', 'Sandra', 'Jens', 'Kevin', 'Anja', 'Tobi', 'Ralf'];

export async function loadDemo() {
  const existing = await db.list('profiles');
  const ps = [];
  for (const n of NAMES) ps.push(existing.find(p => p.name === n) || await db.insert('profiles', { name: n }));
  await refreshPlayers();
  const ids = ps.map(p => p.id);

  const start = new Date(); start.setDate(start.getDate() - 35);
  const end = new Date(start); end.setMonth(end.getMonth() + 3);
  const league = await db.insert('leagues', {
    name: 'Winterliga 2026/27', description: 'Jeder gegen jeden, 501 Double-Out, Best of 5',
    start_date: isoDate(start), end_date: isoDate(end), double_round: false,
    game_mode: { start: 501, legs: 3, out: 'double' }, owner_id: ids[0], status: 'signup',
  });
  await db.insert('league_members', ids.map(player_id => ({ league_id: league.id, player_id })));
  await createLeagueSchedule(league, ids);

  const ms = (await db.list('matches', { league_id: league.id })).sort((a, b) => a.matchday - b.matchday);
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
