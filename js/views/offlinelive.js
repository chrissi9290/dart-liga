// Öffentliche Live-Seite eines Offline-Turniers: Der Turnier-PC schickt den Stand, hier sieht ihn jeder – ohne Anmeldung.
import { db, players } from '../store.js';
import { esc, fmtTime, fmtDateLong } from '../ui.js';
import { replay, currentRest, checkout, computeStats, dartLabel, modeLabel, progressLabel } from '../x01.js';
import { standings, groupsOf, qualifiers, standingsOpts, stageLabel } from '../competition.js';
import { tableHtml } from './leagues.js';
import { bracketHtml } from './tournaments.js';

const letters = 'ABCDEFGHIJKLMNOP';

export async function render(main, id) {
  let ev = null, timer = null;
  const load = async () => { ev = await (db.freshOne ? db.freshOne('offline_events', id) : db.get('offline_events', id)).catch(() => null); };
  const draw = () => {
    if (!ev) { main.innerHTML = '<div class="card" style="text-align:center"><h1>Turnier nicht gefunden</h1><p class="muted">Der Link ist falsch oder die Übertragung wurde gelöscht.</p></div>'; return; }
    const d = ev.data;
    if (!d?.tournament) { main.innerHTML = `<div class="card" style="text-align:center"><h1>${esc(ev.name)}</h1><p class="muted">Die Übertragung ist eingerichtet. Sobald der Turnier-PC Daten schickt, erscheinen sie hier.</p></div>`; return; }
    // Namen der Offline-Spieler für die gemeinsamen Anzeige-Bausteine bereitstellen
    for (const [pid, name] of Object.entries(d.players || {})) if (!players.has(pid)) players.set(pid, { id: pid, name, managed: true, external: true });
    const nm = pid => d.players?.[pid] || '–';
    const t = d.tournament, ms = d.matches || [];
    const age = ev.pushed_at ? (Date.now() - new Date(ev.pushed_at)) / 1000 : Infinity;
    const stale = age > 120 && t.status !== 'done';
    const live = ms.filter(m => m.status === 'live' && m.live_state);
    const groupM = ms.filter(m => m.stage === 'group'), koM = ms.filter(m => m.stage === 'ko' || m.stage === 'ko3');
    const recent = ms.filter(m => m.status === 'done' && !m.bye && m.finished_at).sort((a, b) => new Date(b.finished_at) - new Date(a.finished_at)).slice(0, 8);
    const boardName = nr => (t.boards || []).find(b => b.nr === nr)?.name || (nr ? `Board ${nr}` : '');
    const opts = standingsOpts(t, new Map());
    const advance = t.rules?.groups?.advance ?? t.advance ?? 2;

    const tile = m => {
      let st; try { st = replay(m.live_state); } catch { return ''; }
      const cr = currentRest(st), stats = computeStats(st), names = [nm(m.p1), nm(m.p2)];
      const row = i => {
        const on = st.winner == null && cr.p === i, rest = on ? cr.rest : st.rest[i];
        return `<div class="tk-row ${on ? 'on' : ''}"><span class="tk-name">${on ? '▶ ' : ''}${esc(names[i])}</span><span class="tk-avg">Ø ${stats[i].avg.toFixed(1).replace('.', ',')}</span><span class="tk-legs">${st.cfg.setsToWin ? `${st.setsWon[i]}<small>S</small> ${st.setLegs[i]}` : st.legsWon[i]}</span><span class="tk-rest">${rest}</span></div>`;
      };
      const co = st.winner == null ? checkout(cr.rest, cr.dartsLeft, st.cfg.out) : null;
      return `<div class="tk"><div class="tk-head"><span>${esc(boardName(m.board))} · ${esc(stageLabel(m, ms))}</span><span>${modeLabel(st.cfg)} · ${progressLabel(st)}</span></div>
        ${row(0)}${row(1)}<div class="tk-foot">${cr.darts.length ? cr.darts.map(dartLabel).join(' · ') : '&nbsp;'}${co ? `<b>${esc(co)}</b>` : ''}</div></div>`;
    };

    const groupsHtml = () => {
      const { lucky } = qualifiers(t, groupM, new Map());
      return `<div class="grid c2">${groupsOf(groupM).map(g => `<div><h3>Gruppe ${letters[g.no - 1] || g.no}</h3>${tableHtml(standings(groupM.filter(m => m.group_no === g.no), g.members, opts), null, null, advance)}</div>`).join('')}</div>
        ${lucky.size && groupM.every(m => m.status === 'done') ? `<p class="muted">Weiter als Lucky Loser: ${[...lucky].map(i => esc(nm(i))).join(', ')}</p>` : ''}`;
    };

    main.innerHTML = `<div class="hero" style="padding:24px 22px">
        <div class="muted">${esc(fmtDateLong(t.date))}${t.start_time ? ` · ${esc(t.start_time)} Uhr` : ''} · ${Object.keys(d.players || {}).length} Spieler</div>
        <h1 style="margin:4px 0">${esc(t.name)}</h1>
        <div class="row">${t.status === 'done' ? '<span class="badge green">beendet</span>' : t.status === 'running' ? '<span class="badge red">🔴 live</span>' : '<span class="badge">Anmeldung</span>'}
          <small class="muted">${stale ? '⚠ Verbindung zum Turnier-PC unterbrochen – letzter Stand von ' + esc(fmtTime(ev.pushed_at)) : `aktualisiert ${esc(fmtTime(ev.pushed_at))} · läuft automatisch weiter`}</small></div>
        ${t.winner ? `<h2 style="margin-top:14px">🏆 ${esc(nm(t.winner))}</h2>` : ''}</div>
      ${live.length ? `<h2>Läuft gerade</h2><div class="tk-grid">${live.map(tile).join('')}</div>` : t.status === 'running' ? '<div class="empty">Gerade läuft kein Spiel.</div>' : ''}
      ${koM.length ? `<h2>KO-Runde</h2><div class="card" style="overflow-x:auto">${bracketHtml(koM)}</div>` : ''}
      ${groupM.length ? `<h2>Gruppenphase</h2>${groupsHtml()}` : ''}
      ${recent.length ? `<div class="card"><h2>Letzte Ergebnisse</h2><ul class="list">${recent.map(m => `<li><span class="muted" style="min-width:50px">${esc(fmtTime(m.finished_at))}</span>
        <b style="${m.winner === m.p1 ? 'color:#7fe0aa' : ''}">${esc(nm(m.p1))}</b><span class="score-pill">${m.legs1} : ${m.legs2}</span><b style="${m.winner === m.p2 ? 'color:#7fe0aa' : ''}">${esc(nm(m.p2))}</b>
        <span class="spacer"></span><small class="muted">${esc(stageLabel(m, ms))}</small></li>`).join('')}</ul></div>` : ''}
      ${!ms.length ? `<div class="card"><h2>Teilnehmer</h2><p>${(d.members || []).map(i => esc(nm(i))).join(', ') || 'Noch keine Anmeldungen.'}</p></div>` : ''}`;
  };
  await load(); draw();
  const unsub = db.subscribe('offline_events', p => { if ((p.new || p.old)?.id === id || p.eventType === 'REFRESH') { clearTimeout(timer); timer = setTimeout(async () => { await load(); draw(); }, 300); } });
  const tick = setInterval(async () => { await load(); draw(); }, 30000);   // falls Echtzeit hakt, und für die „unterbrochen“-Anzeige
  return () => { unsub(); clearTimeout(timer); clearInterval(tick); };
}

// Liste der übertragenen Offline-Turniere (für die Live-Seite)
export async function listOfflineEvents() {
  const evs = await db.list('offline_events').catch(() => []);
  return evs.filter(e => e.data?.tournament && e.pushed_at && Date.now() - new Date(e.pushed_at) < 24 * 3600e3)
    .sort((a, b) => new Date(b.pushed_at) - new Date(a.pushed_at));
}
