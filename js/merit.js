// Order of Merit: Jahresrangliste wie bei der PDC. Punkte aus Turnieren und Ligen, nur Einzel.
import { db, players } from './store.js';
import { standings } from './competition.js';

export const TOURNAMENT_POINTS = [['Sieg', 100], ['Finale', 60], ['Halbfinale', 40], ['Viertelfinale', 25], ['Achtelfinale', 15], ['Teilnahme', 5]];
export const LEAGUE_POINTS = [80, 55, 40, 30, 22, 16, 12, 8];   // Platz 1–8 einer abgeschlossenen Liga
export const LEAGUE_WIN = 3;                                     // je gewonnenem Ligaspiel
export const tierFactor = tier => tier === 1 ? 1.5 : tier === 2 ? 1 : tier ? .75 : 1;

const single = id => id && !players.get(id)?.is_team;

export async function loadMerit({ from, to }) {
  const [matches, leagues, lmem, tournaments, tmem] = await Promise.all([db.list('matches'), db.list('leagues'), db.list('league_members'), db.list('tournaments'), db.list('tournament_members')]);
  const inRange = d => { const t = new Date(d); return t >= from && t <= to; };
  const rows = new Map();
  const add = (pid, pts, what, when) => {
    if (!single(pid) || !pts) return;
    if (!rows.has(pid)) rows.set(pid, { id: pid, pts: 0, items: [] });
    const r = rows.get(pid); r.pts += pts; r.items.push({ pts, what, when });
  };
  // Ligen: Siege laufend, Platzierung bei Abschluss
  for (const l of leagues) {
    if ((l.format || 'single') !== 'single') continue;
    const f = tierFactor(l.tier);
    const lm = matches.filter(m => m.league_id === l.id && m.status === 'done' && !m.bye);
    for (const m of lm) if (m.winner && m.finished_at && inRange(m.finished_at)) add(m.winner, Math.round(LEAGUE_WIN * f), `Ligasieg (${l.name})`, m.finished_at);
    if (l.status === 'done' && inRange(l.end_date || lm.at(-1)?.finished_at || l.start_date)) {
      const ids = lmem.filter(x => x.league_id === l.id).map(x => x.player_id);
      standings(lm, ids).forEach((r, i) => add(r.id, Math.round((LEAGUE_POINTS[i] || 4) * f), `${i + 1}. Platz ${l.name}`, l.end_date));
    }
  }
  // Turniere: KO-Runde bestimmt die Punkte
  for (const t of tournaments) {
    if (t.status !== 'done' || (t.format || 'single') !== 'single' || !inRange(t.date)) continue;
    const ko = matches.filter(m => m.tournament_id === t.id && m.stage === 'ko');
    const R = Math.max(0, ...ko.map(m => m.round));
    const best = new Map(); // Spieler -> höchste erreichte Runde
    ko.forEach(m => [m.p1, m.p2].forEach(p => { if (p) best.set(p, Math.max(best.get(p) || 0, m.round)); }));
    for (const x of tmem.filter(x => x.tournament_id === t.id)) {
      const pid = x.player_id, r = best.get(pid) || 0, left = R - r; // 0 = Finale erreicht
      let label = 'Teilnahme', pts = 5;
      if (pid === t.winner) [label, pts] = TOURNAMENT_POINTS[0];
      else if (r && left === 0) [label, pts] = TOURNAMENT_POINTS[1];
      else if (r && left === 1) [label, pts] = TOURNAMENT_POINTS[2];
      else if (r && left === 2) [label, pts] = TOURNAMENT_POINTS[3];
      else if (r && left === 3) [label, pts] = TOURNAMENT_POINTS[4];
      add(pid, pts, `${label} · ${t.name}`, t.date);
    }
  }
  return [...rows.values()].sort((a, b) => b.pts - a.pts || a.id.localeCompare(b.id));
}

export function meritPeriods() {
  const now = new Date(), y = now.getFullYear();
  return [
    { key: '12m', label: 'Letzte 12 Monate', from: new Date(now - 365 * 864e5), to: now },
    { key: String(y), label: String(y), from: new Date(y, 0, 1), to: new Date(y, 11, 31, 23, 59) },
    { key: String(y - 1), label: String(y - 1), from: new Date(y - 1, 0, 1), to: new Date(y - 1, 11, 31, 23, 59) },
  ];
}
