// Erfolge & Abzeichen – werden aus den vorhandenen Daten berechnet (keine eigene Tabelle nötig)
import { db } from './store.js';
import { standings } from './competition.js';

// tier: 1 Bronze, 2 Silber, 3 Gold
export const ACHIEVEMENTS = [
  { id: 'win1', icon: '🎯', name: 'Erster Sieg', desc: 'Ein Spiel gewonnen', tier: 1, test: d => d.wins >= 1 },
  { id: 'win10', icon: '🥈', name: 'Zehnfach', desc: '10 Spiele gewonnen', tier: 2, test: d => d.wins >= 10 },
  { id: 'win50', icon: '🏅', name: 'Halbe Hundert', desc: '50 Spiele gewonnen', tier: 3, test: d => d.wins >= 50 },
  { id: 'play25', icon: '📋', name: 'Stammspieler', desc: '25 Spiele bestritten', tier: 1, test: d => d.played >= 25 },
  { id: 'streak5', icon: '🔥', name: 'Siegesserie', desc: '5 Siege in Folge', tier: 2, test: d => d.bestStreak >= 5 },
  { id: 'max1', icon: '💯', name: 'Maximum!', desc: 'Die erste 180', tier: 1, test: d => d.n180 >= 1 },
  { id: 'max10', icon: '🚀', name: '180er-Sammler', desc: '10× 180 geworfen', tier: 2, test: d => d.n180 >= 10 },
  { id: 'max50', icon: '👑', name: '180er-König', desc: '50× 180 geworfen', tier: 3, test: d => d.n180 >= 50 },
  { id: 'ton', icon: '💥', name: 'Ton-Plus-Finish', desc: 'Ein Finish von 100 oder mehr', tier: 2, test: d => d.highFinish >= 100 },
  { id: 'fish', icon: '🐟', name: 'Big Fish', desc: '170 ausgecheckt', tier: 3, test: d => d.highFinish >= 170 },
  { id: 'leg15', icon: '⚡', name: 'Flottes Leg', desc: 'Leg mit höchstens 15 Darts', tier: 1, test: d => d.bestLeg && d.bestLeg <= 15 },
  { id: 'leg12', icon: '⚡', name: '12-Darter', desc: 'Leg mit höchstens 12 Darts', tier: 2, test: d => d.bestLeg && d.bestLeg <= 12 },
  { id: 'leg9', icon: '🌟', name: 'Neun-Darter', desc: 'Das perfekte Leg', tier: 3, test: d => d.bestLeg && d.bestLeg <= 9 },
  { id: 'avg60', icon: '📈', name: 'Ø 60', desc: 'Average von 60+ in einem Spiel', tier: 1, test: d => d.bestAvg >= 60 },
  { id: 'avg80', icon: '📈', name: 'Ø 80', desc: 'Average von 80+ in einem Spiel', tier: 2, test: d => d.bestAvg >= 80 },
  { id: 'avg100', icon: '🏆', name: 'Ø 100', desc: 'Average von 100+ in einem Spiel', tier: 3, test: d => d.bestAvg >= 100 },
  { id: 'champ', icon: '🏆', name: 'Liga-Meister', desc: 'Eine Liga gewonnen', tier: 3, test: d => d.leagueTitles >= 1 },
  { id: 'cup', icon: '🏆', name: 'Turniersieger', desc: 'Ein Turnier gewonnen', tier: 3, test: d => d.cups >= 1 },
  { id: 'placed', icon: '🧭', name: 'Eingestuft', desc: 'Einstufungsspiel gespielt', tier: 1, test: d => d.placed },
  { id: 'daily7', icon: '📅', name: 'Trainingsfleiß', desc: '7 Tagestrainings', tier: 2, test: d => d.dailyDays >= 7 },
  { id: 'train50', icon: '🏋️', name: 'Trainingsweltmeister', desc: '50 Trainingseinheiten', tier: 3, test: d => d.trainings >= 50 },
  { id: 'bob500', icon: '🎯', name: 'Doppel-Profi', desc: "Bob's 27 mit 500+ Punkten", tier: 3, test: d => d.bob >= 500 },
  { id: 'shanghai', icon: '🀄', name: 'Shanghai!', desc: 'Single, Double, Triple in einer Aufnahme', tier: 2, test: d => d.shanghai },
  { id: 'atc', icon: '🕐', name: 'Rund um die Uhr', desc: 'Around the Clock in höchstens 30 Darts', tier: 2, test: d => d.atc && d.atc <= 30 },
  { id: 'weekly', icon: '🗓️', name: 'Wochen-Champion', desc: 'Eine Wochen-Challenge gewonnen', tier: 3, test: d => d.weeklyWins >= 1 },
  { id: 'fair', icon: '🤝', name: 'Fair Play', desc: 'Fairness-Schnitt ab 4,5 (mind. 5 Bewertungen)', tier: 2, test: d => d.ratingN >= 5 && d.fair >= 4.5 },
  { id: 'social', icon: '👥', name: 'Gesellig', desc: '5 Freunde', tier: 1, test: d => d.friends >= 5 },
];

// Alles laden, was für die Berechnung gebraucht wird (einmal pro Seite)
export async function loadAchievementData() {
  const safe = p => p.catch(() => []);
  const [stats, matches, training, ratings, tournaments, seasons, leagues, lmem, profiles, friendships] = await Promise.all([
    safe(db.list('player_stats')), safe(db.list('matches')), safe(db.list('training_results')), safe(db.list('ratings')),
    safe(db.list('tournaments')), safe(db.list('seasons')), safe(db.list('leagues')), safe(db.list('league_members')),
    safe(db.list('profiles')), safe(db.list('friendships'))]);
  return { stats, matches, training, ratings, tournaments, seasons, leagues, lmem, profiles, friendships };
}

// Liga-Meister: Platz 1 jeder Liga einer abgeschlossenen Saison bzw. abgeschlossenen Liga
export function leagueChampions(D) {
  const out = [];
  for (const l of D.leagues) {
    const se = D.seasons.find(s => s.id === l.season_id);
    if (l.status !== 'done' && se?.status !== 'done') continue;
    const ids = D.lmem.filter(m => m.league_id === l.id).map(m => m.player_id);
    const tab = standings(D.matches.filter(m => m.league_id === l.id), ids);
    if (tab[0] && tab[0].sp > 0) out.push({ league: l, season: se, player: tab[0].id });
  }
  return out;
}

export function playerFacts(pid, D, weeklyWinners = []) {
  const st = D.stats.filter(r => r.player_id === pid);
  const done = D.matches.filter(m => m.status === 'done' && !m.bye && (m.p1 === pid || m.p2 === pid))
    .sort((a, b) => new Date(a.finished_at || 0) - new Date(b.finished_at || 0));
  let streak = 0, bestStreak = 0;
  for (const m of done) { if (m.winner === pid) { streak++; bestStreak = Math.max(bestStreak, streak); } else streak = 0; }
  const tr = D.training.filter(r => r.player_id === pid);
  const best = mode => { const xs = tr.filter(r => r.mode === mode).map(r => +r.score); return xs.length ? xs : null; };
  const rs = D.ratings.filter(r => r.rated === pid);
  const avgOf = r => r.darts ? r.points / r.darts * 3 : (+r.avg || 0);
  return {
    wins: done.filter(m => m.winner === pid).length, played: done.length, bestStreak,
    n180: st.reduce((a, r) => a + (+r.n180 || 0), 0),
    highFinish: Math.max(0, ...st.map(r => +r.high_finish || 0)),
    bestLeg: Math.min(...st.map(r => +r.best_leg || 999)) === 999 ? null : Math.min(...st.map(r => +r.best_leg || 999)),
    bestAvg: Math.max(0, ...st.filter(r => (r.darts || 0) >= 9 || r.avg).map(avgOf)),
    leagueTitles: leagueChampions(D).filter(c => c.player === pid).length,
    cups: D.tournaments.filter(t => t.status === 'done' && t.winner === pid).length,
    placed: D.profiles.find(p => p.id === pid)?.placement_avg != null,
    dailyDays: new Set(tr.filter(r => r.mode === 'daily').map(r => new Date(r.created_at).toDateString())).size,
    trainings: tr.length,
    bob: Math.max(0, ...(best('bob27') || [0])),
    shanghai: tr.some(r => r.mode === 'shanghai' && /Shanghai/.test(r.summary || '')),
    atc: (best('atc') || []).length ? Math.min(...best('atc')) : null,
    weeklyWins: weeklyWinners.filter(w => w.player === pid).length,
    ratingN: rs.length, fair: rs.length ? rs.reduce((a, r) => a + r.fairness, 0) / rs.length : 0,
    friends: D.friendships.filter(f => f.status === 'accepted' && (f.requester === pid || f.addressee === pid)).length,
  };
}

export function earned(pid, D, weeklyWinners) {
  const f = playerFacts(pid, D, weeklyWinners);
  return ACHIEVEMENTS.map(a => ({ ...a, ok: !!a.test(f) }));
}

export function badgesHtml(list, { compact = false } = {}) {
  const got = list.filter(a => a.ok).length;
  return `<div class="ach-head muted">${got} von ${list.length} Abzeichen</div>
    <div class="ach-grid">${list.filter(a => !compact || a.ok).map(a => `<div class="ach t${a.tier} ${a.ok ? 'ok' : ''}" title="${a.desc}">
      <span class="ach-i">${a.ok ? a.icon : '🔒'}</span><b>${a.name}</b><small>${a.desc}</small></div>`).join('')}</div>`;
}

// Neue Abzeichen einmalig melden (pro Gerät)
export function newlyEarned(pid, list) {
  const key = `dartliga:ach:${pid}`;
  let seen = []; try { seen = JSON.parse(localStorage.getItem(key) || '[]'); } catch { }
  const ok = list.filter(a => a.ok).map(a => a.id);
  const fresh = list.filter(a => a.ok && !seen.includes(a.id));
  localStorage.setItem(key, JSON.stringify(ok));
  return seen.length || ok.length === 0 ? fresh : []; // beim allerersten Aufruf nicht alles auf einmal melden
}
