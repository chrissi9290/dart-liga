import { CONFIG } from '../config.js';
import { db, auth, isOnline, pname } from '../store.js';
import { esc, matchCard, fmtDateLong, badge, autoRefresh, countdownHtml } from '../ui.js';

export async function render(main) {
  const draw = () => draw_(main);
  await draw();
  return autoRefresh(['matches', 'leagues', 'tournaments', 'training_duels'], draw);
}

async function draw_(main) {
  const [matches, leagues, tournaments, duels] = await Promise.all([db.list('matches'), db.list('leagues'), db.list('tournaments'), db.list('training_duels')]);
  const me = auth.user?.id;
  const mine = me ? matches.filter(m => (m.p1 === me || m.p2 === me) && m.status !== 'done' && m.p1 && m.p2)
    .sort((a, b) => new Date(a.scheduled_at || a.deadline || 0) - new Date(b.scheduled_at || b.deadline || 0)) : [];
  const live = matches.filter(m => m.status === 'live');
  const recent = matches.filter(m => m.status === 'done' && !m.bye).sort((a, b) => new Date(b.finished_at || 0) - new Date(a.finished_at || 0)).slice(0, 8);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const upcomingT = tournaments.filter(t => t.status !== 'done' && new Date(t.date) >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
  const runningL = leagues.filter(l => l.status !== 'done');

  main.innerHTML = `
  <div class="hero">
    <h1>${auth.user ? `Hallo ${esc(auth.user.name)} 🎯` : `Willkommen in der ${esc(CONFIG.siteName)} 🎯`}</h1>
    <p class="muted mb0">Ligen über drei Monate, Turniere an einem Tag, Training und Online-Spiele mit Autodarts – deine Bühne für Darts.</p>
    <div class="row" style="margin-top:14px">
      <a class="btn primary" href="#/spielen">Spiel starten</a>
      <a class="btn" href="#/training">Training</a><a class="btn" href="#/ligen">Ligen</a><a class="btn" href="#/turniere">Turniere</a>
      ${!auth.user ? '<a class="btn" href="#/login">Anmelden</a>' : ''}
    </div>
  </div>
  ${mine.length ? (() => { const n = mine[0]; const t = n.scheduled_at || n.deadline; const opp = n.p1 === me ? n.p2 : n.p1;
    return `<a class="next-banner" href="#/spiel/${n.id}" style="color:inherit;text-decoration:none"><div><div class="muted">Dein nächstes Spiel</div><div class="big">gegen ${esc(pname(opp))}</div></div>
      <div><div class="muted">${n.scheduled_at ? 'Termin' : 'Spieltag endet'}</div><div class="big">${t ? countdownHtml(t) : '–'}</div></div>
      <span class="spacer"></span><span class="btn primary">${n.scheduled_at ? 'Zum Spiel' : 'Termin ausmachen'}</span></a>`; })() : ''}
  <div class="grid c2">
    <div class="card"><h2>Meine nächsten Spiele</h2>
      ${me ? duels.filter(d => d.p2 === me && d.status === 'invited').map(d => `<a class="match" href="#/training" style="color:inherit;text-decoration:none;border-color:var(--gold)"><div class="p" style="grid-column:1/-1">⚔️ ${esc(pname(d.p1))} fordert dich zum Trainings-Duell heraus</div></a>`).join('') : ''}
      ${!me ? '<div class="empty">Melde dich an, um deine Spiele zu sehen.</div>'
      : mine.length ? mine.slice(0, 6).map(m => matchCard(m)).join('') : '<div class="empty">Keine offenen Spiele.</div>'}
    </div>
    <div class="card"><h2>Live</h2>
      ${live.length ? live.map(m => matchCard(m, `<a href="#/live/${m.id}">zuschauen →</a>`)).join('') : '<div class="empty">Gerade läuft kein Spiel.</div>'}
      <h2 style="margin-top:18px">Kommende Turniere</h2>
      ${upcomingT.length ? `<ul class="list">${upcomingT.map(t => `<li><a href="#/turnier/${t.id}">${esc(t.name)}</a><span class="spacer"></span><small>${fmtDateLong(t.date)}</small> ${badge(t.status)}</li>`).join('')}</ul>` : '<div class="empty">Keine Turniere geplant.</div>'}
    </div>
    <div class="card"><h2>Laufende Ligen</h2>
      ${runningL.length ? `<ul class="list">${runningL.map(l => `<li><a href="#/liga/${l.id}">${esc(l.name)}</a><span class="spacer"></span><small>bis ${fmtDateLong(l.end_date)}</small></li>`).join('')}</ul>` : '<div class="empty">Noch keine Liga.</div>'}
    </div>
    <div class="card"><h2>Letzte Ergebnisse</h2>
      ${recent.length ? recent.map(m => matchCard(m)).join('') : '<div class="empty">Noch keine Ergebnisse.</div>'}
    </div>
  </div>
  ${!isOnline && !auth.user ? '<p class="muted">Tipp: Unter „Anmelden“ kannst du Demo-Daten laden.</p>' : ''}`;

}
