import { CONFIG } from '../config.js';
import { canSee } from '../features.js';
import { db, auth, isOnline, pname } from '../store.js';
import { esc, $, matchCard, fmtDateLong, fmtDT, badge, autoRefresh, countdownHtml } from '../ui.js';
import { boardArt } from '../boardart.js';
import { sideOfUser } from '../competition.js';
import { replay } from '../x01.js';
import { autodartsNotice } from '../notice.js';

let boardSvg = null; // einmal erzeugen, die Einblend-Animation läuft nur beim ersten Laden

export async function render(main) {
  const draw = () => draw_(main);
  await draw();
  return autoRefresh(['matches', 'leagues', 'tournaments', 'training_duels'], draw);
}

async function draw_(main) {
  const [matches, leagues, tournaments, duels] = await Promise.all([db.list('matches'), db.list('leagues'), db.list('tournaments'), db.list('training_duels')]);
  const me = auth.user?.id;
  const mine = me ? matches.filter(m => sideOfUser(m, me) >= 0 && m.kind !== 'rubber' && m.status !== 'done' && m.p1 && m.p2)
    .sort((a, b) => new Date(a.scheduled_at || a.deadline || 0) - new Date(b.scheduled_at || b.deadline || 0)) : [];
  const live = matches.filter(m => m.status === 'live');
  const recent = matches.filter(m => m.status === 'done' && !m.bye).sort((a, b) => new Date(b.finished_at || 0) - new Date(a.finished_at || 0)).slice(0, 8);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const upcomingT = tournaments.filter(t => t.status !== 'done' && new Date(t.date) >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
  const runningL = leagues.filter(l => l.status !== 'done');

  const next = mine[0];
  const liveNow = live.find(m => m.live_state && m.live_state.kind !== 'multi') || null;
  const nextHtml = next ? (() => {
    const t = next.scheduled_at || next.deadline, side = sideOfUser(next, me), opp = side === 0 ? next.p2 : next.p1;
    const where = next.league_id ? leagues.find(l => l.id === next.league_id)?.name : next.tournament_id ? tournaments.find(x => x.id === next.tournament_id)?.name : 'Freundschaftsspiel';
    return `<a class="walkon" href="#/spiel/${next.id}">
      <span class="walkon-label">Dein nächstes Spiel${where ? ` · ${esc(where)}` : ''}</span>
      <span class="walkon-opp">gegen ${esc(pname(opp))}</span>
      <span class="walkon-time">${next.scheduled_at ? `${fmtDT(next.scheduled_at)} · ${countdownHtml(t)}` : t ? `Termin ausmachen · Spieltag endet ${countdownHtml(t)}` : 'Termin ausmachen'}</span>
    </a>`; })() : '';
  const liveHtml = liveNow ? (() => {
    const st = replay(liveNow.live_state);
    return `<a class="stage-live" href="#/live/${liveNow.id}"><span class="badge red">LIVE</span>
      <b>${esc(pname(liveNow.p1))}</b><span class="sl-score">${st.score[0]} : ${st.score[1]}</span><b>${esc(pname(liveNow.p2))}</b>
      <span class="muted">Rest ${st.rest[0]} / ${st.rest[1]}${live.length > 1 ? ` · ${live.length - 1} weitere live` : ''}</span></a>`; })() : '';
  if (!boardSvg) boardSvg = boardArt();

  main.innerHTML = `
  <section class="stage">
    <div class="stage-board">${boardSvg}</div>
    <div class="stage-copy">
      <h1 class="stage-title">${auth.user ? `Hallo <em>${esc(auth.user.name)}</em>.` : `Willkommen bei <em>${esc(CONFIG.siteName)}</em>.`}</h1>
      <p class="stage-lead">Ligen über eine Saison, Turniere an einem Abend, Training und Online-Spiele – gezählt mit der Kamera: Handy oder 3 Kameras am Raspberry Pi. Dein Board ist die Bühne.</p>
      ${nextHtml}
      ${liveHtml}
      <div class="row stage-actions">
        <a class="btn primary" href="#/spielen">Spiel starten</a>
        ${canSee('training') ? '<a class="btn" href="#/training">Training</a>' : ''}${canSee('ligen') ? '<a class="btn" href="#/ligen">Ligen</a>' : ''}${canSee('turniere') ? '<a class="btn" href="#/turniere">Turniere</a>' : ''}
        ${!auth.user ? '<a class="btn" href="#/login">Anmelden</a>' : ''}
      </div>
    </div>
    <div class="oche" aria-hidden="true"></div>
  </section>
  ${autodartsNotice()}
  <div id="onb"></div>
  <div id="nlask"></div>
  <div id="polls"></div>
  <div class="grid c2">
    <div class="card"><h2>Meine nächsten Spiele</h2>
      ${me && canSee('training') ? duels.filter(d => d.p2 === me && d.status === 'invited').map(d => `<a class="match" href="#/training" style="color:inherit;text-decoration:none;border-color:var(--gold)"><div class="p" style="grid-column:1/-1">⚔️ ${esc(pname(d.p1))} fordert dich zum Trainings-Duell heraus</div></a>`).join('') : ''}
      ${!me ? '<div class="empty">Melde dich an, um deine Spiele zu sehen.</div>'
      : mine.length ? mine.slice(0, 6).map(m => matchCard(m)).join('') : '<div class="empty">Keine offenen Spiele.</div>'}
    </div>
    <div class="card"><h2>Live</h2>
      ${live.length ? live.map(m => matchCard(m, `<a href="#/live/${m.id}">zuschauen</a>`)).join('') : '<div class="empty">Gerade läuft kein Spiel.</div>'}
      ${canSee('turniere') ? `<h2 style="margin-top:18px">Kommende Turniere</h2>
      ${upcomingT.length ? `<ul class="list">${upcomingT.map(t => `<li><a href="#/turnier/${t.id}">${esc(t.name)}</a><span class="spacer"></span><small>${fmtDateLong(t.date)}</small> ${badge(t.status)}</li>`).join('')}</ul>` : '<div class="empty">Keine Turniere geplant.</div>'}` : ''}
    </div>
    ${canSee('ligen') ? `<div class="card"><h2>Laufende Ligen</h2>
      ${runningL.length ? `<ul class="list">${runningL.map(l => `<li><a href="#/liga/${l.id}">${esc(l.name)}</a><span class="spacer"></span><small>bis ${fmtDateLong(l.end_date)}</small></li>`).join('')}</ul>` : '<div class="empty">Noch keine Liga.</div>'}
    </div>` : ''}
    <div class="card"><h2>Letzte Ergebnisse</h2>
      ${recent.length ? recent.map(m => matchCard(m)).join('') : '<div class="empty">Noch keine Ergebnisse.</div>'}
    </div>
  </div>
  ${!isOnline && !auth.user ? '<p class="muted">Tipp: Unter „Anmelden“ kannst du Demo-Daten laden.</p>' : ''}`;
  import('../onboarding.js').then(m => m.mountOnboarding($('#onb'))).catch(() => {});
  import('../newsletter.js').then(m => m.newsletterAsk($('#nlask'))).catch(() => {});
  import('../polls.js').then(m => m.mountPolls($('#polls'))).catch(() => {});

}
