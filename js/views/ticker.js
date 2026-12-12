// Live-Ticker: alle laufenden Spiele, ideal auf einem Fernseher (TV-Modus)
import { db, pname } from '../store.js';
import { esc, $, query, fmtTime } from '../ui.js';
import { replay, currentRest, checkout, computeStats, dartLabel, modeLabel, progressLabel } from '../x01.js';
import { flash } from '../scoreboard.js';

export async function render(main, tid) {
  const tv = query().get('tv') === '1';
  document.body.classList.toggle('tvmode', tv);
  const seen180 = new Map(); let first = true;
  let tournaments = new Map(), leagues = new Map();

  const draw = async () => {
    const all = await db.list('matches');
    if (!tournaments.size) { (await db.list('tournaments')).forEach(t => tournaments.set(t.id, t)); (await db.list('leagues')).forEach(l => leagues.set(l.id, l)); }
    const scope = all.filter(m => !tid || m.tournament_id === tid);
    const live = scope.filter(m => m.status === 'live' && m.live_state);
    const recent = scope.filter(m => m.status === 'done' && !m.bye && m.finished_at && Date.now() - new Date(m.finished_at) < 3 * 3600e3)
      .sort((a, b) => new Date(b.finished_at) - new Date(a.finished_at)).slice(0, 10);
    const t = tid ? tournaments.get(tid) : null;

    // 180er erkennen und einblenden
    for (const m of live) {
      let n = 0, who = null;
      try { const st = replay(m.live_state); st.visits.forEach(v => { if (v.done && !v.bust && v.total === 180) { n++; who = m.live_state.players[v.p].id; } }); } catch { }
      if (!first && n > (seen180.get(m.id) || 0)) flash(`180 · ${pname(who)}`, 'max');
      seen180.set(m.id, n);
    }
    first = false;

    const where = m => {
      if (m.tournament_id) { const tt = tournaments.get(m.tournament_id); const b = m.board && (tt?.boards || []).find(x => x.nr === m.board); return `${tt?.name || 'Turnier'}${b ? ' · ' + b.name : ''}`; }
      if (m.league_id) return leagues.get(m.league_id)?.name || 'Liga';
      return 'Freundschaftsspiel';
    };
    const tile = m => {
      if (m.live_state?.kind === 'multi') return '';
      let st; try { st = replay(m.live_state); } catch { return ''; }
      const cr = currentRest(st); const stats = computeStats(st);
      const names = [pname(m.p1), pname(m.p2)];
      const row = i => {
        const on = st.winner == null && cr.p === i;
        const rest = on ? cr.rest : st.rest[i];
        const last = [...st.visits].reverse().find(v => v.p === i && v.done);
        return `<div class="tk-row ${on ? 'on' : ''}"><span class="tk-name">${on ? '▶ ' : ''}${esc(names[i])}</span><span class="tk-avg">Ø ${stats[i].avg.toFixed(1).replace('.', ',')}${last ? ` · ${last.bust ? 'Bust' : last.total}` : ''}</span><span class="tk-legs">${st.cfg.setsToWin ? `${st.setsWon[i]}<small>S</small> ${st.setLegs[i]}` : st.legsWon[i]}</span><span class="tk-rest">${rest}</span></div>`;
      };
      const co = st.winner == null ? checkout(cr.rest, cr.dartsLeft, st.cfg.out) : null;
      return `<a class="tk" href="#/live/${m.id}"><div class="tk-head"><span>${esc(where(m))}</span><span>${modeLabel(st.cfg)} · ${progressLabel(st)}</span></div>
        ${row(0)}${row(1)}<div class="tk-foot">${cr.darts.length ? cr.darts.map(dartLabel).join(' · ') : '&nbsp;'}${co ? `<b>${esc(co)}</b>` : ''}</div></a>`;
    };

    const offl = tid ? [] : await import('./offlinelive.js').then(m => m.listOfflineEvents()).catch(() => []);
    const offHtml = offl.length ? `<div class="card" style="margin-bottom:16px"><h2>Turniere vor Ort – live</h2><ul class="list">${offl.map(e => `<li><a href="#/turnier-live/${e.id}"><b>${esc(e.data.tournament.name)}</b></a>
      <span class="spacer"></span><small class="muted">${(e.data.matches || []).filter(m => m.status === 'live').length} Spiele laufen · ${esc(fmtTime(e.pushed_at))}</small></li>`).join('')}</ul></div>` : '';
    main.innerHTML = `<div class="pagehead"><div><h1>🔴 Live${t ? ` · ${esc(t.name)}` : ''}</h1><div class="muted">${live.length} Spiel${live.length === 1 ? ' läuft' : 'e laufen'} gerade · aktualisiert sich automatisch</div></div>
      <div class="row"><a class="btn" href="#/ticker${tid ? '/' + tid : ''}${tv ? '' : '?tv=1'}" id="tvbtn">${tv ? 'TV-Modus beenden' : '📺 TV-Modus'}</a></div></div>
      ${offHtml}${live.length ? `<div class="tk-grid">${live.map(tile).join('')}</div>` : '<div class="empty" style="padding:40px">Gerade läuft kein Spiel. Sobald jemand startet, erscheint es hier.</div>'}
      ${recent.length ? `<div class="card" style="margin-top:16px"><h2>Gerade beendet</h2><ul class="list">${recent.map(m => `<li><span class="muted" style="min-width:50px">${fmtTime(m.finished_at)}</span>
        <b style="${m.winner === m.p1 ? 'color:#7fe0aa' : ''}">${esc(pname(m.p1))}</b><span class="score-pill">${m.legs1} : ${m.legs2}</span><b style="${m.winner === m.p2 ? 'color:#7fe0aa' : ''}">${esc(pname(m.p2))}</b>
        <span class="spacer"></span><small class="muted">${esc(where(m))}</small></li>`).join('')}</ul></div>` : ''}`;
    const tb = $('#tvbtn'); if (tb && !tv) tb.addEventListener('click', () => { try { document.documentElement.requestFullscreen?.(); } catch { } });
  };
  await draw();
  let timer;
  const unsub = db.subscribe('matches', () => { clearTimeout(timer); timer = setTimeout(draw, 250); });
  return () => { unsub(); clearTimeout(timer); document.body.classList.remove('tvmode'); };
}
