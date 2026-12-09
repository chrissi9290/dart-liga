// Statistik aus player_stats-Zeilen zusammenfassen
export function aggregate(rows) {
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.player_id)) by.set(r.player_id, { id: r.player_id, matches: 0, darts: 0, points: 0, f9darts: 0, f9points: 0, co_att: 0, co_hit: 0, high_finish: 0, n180: 0, n140: 0, n100: 0, legs_won: 0, best_leg: null, high_score: 0 });
    const a = by.get(r.player_id);
    a.matches++;
    for (const k of ['darts', 'points', 'f9darts', 'f9points', 'co_att', 'co_hit', 'n180', 'n140', 'n100', 'legs_won']) a[k] += Number(r[k] || 0);
    a.high_finish = Math.max(a.high_finish, r.high_finish || 0);
    a.high_score = Math.max(a.high_score, r.high_score || 0);
    if (r.best_leg) a.best_leg = a.best_leg == null ? r.best_leg : Math.min(a.best_leg, r.best_leg);
  }
  return [...by.values()].map(a => ({
    ...a,
    avg: a.darts ? a.points / a.darts * 3 : 0,
    f9avg: a.f9darts ? a.f9points / a.f9darts * 3 : 0,
    co_pct: a.co_att ? a.co_hit / a.co_att * 100 : 0,
  }));
}
