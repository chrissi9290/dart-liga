// Ehrenhalle: Meister, Turniersieger, Rekorde und die ewige Tabelle
import { pname, auth } from '../store.js';
import { esc, $$, num, fmtDate, autoRefresh, query } from '../ui.js';
import { loadMerit, meritPeriods, TOURNAMENT_POINTS, LEAGUE_POINTS, LEAGUE_WIN } from '../merit.js';
import { loadAchievementData, leagueChampions } from '../achievements.js';
import { weeklyWinners } from '../weekly.js';
import { MODES, compare } from '../training.js';

export async function render(main) {
  let tab = query().get('tab') || 'merit', period = '12m';
  const draw = async () => {
    const D = await loadAchievementData();
    const champs = leagueChampions(D).sort((a, b) => (b.season?.start_date || b.league.start_date).localeCompare(a.season?.start_date || a.league.start_date));
    const cups = D.tournaments.filter(t => t.status === 'done' && t.winner).sort((a, b) => b.date.localeCompare(a.date));
    const weeks = weeklyWinners(D.training);

    main.innerHTML = `<div class="pagehead"><div><a href="#/statistik" class="muted">← Statistik</a><h1 style="margin-top:4px">Ehrenhalle</h1></div></div>
      <div class="tabs">${[['merit', 'Order of Merit'], ['ewig', 'Ewige Tabelle'], ['titel', 'Titel'], ['rekorde', 'Rekorde']].map(([k, t]) => `<button data-tab="${k}" class="${tab === k ? 'active' : ''}">${t}</button>`).join('')}</div>
      <div id="hof"></div>`;
    const el = main.querySelector('#hof');
    if (tab === 'merit') {
      const per = meritPeriods().find(x => x.key === period) || meritPeriods()[0];
      const rows = await loadMerit(per);
      el.innerHTML = meritHtml(rows, per);
      const sel = el.querySelector('#meritper'); if (sel) sel.onchange = () => { period = sel.value; draw(); };
      el.querySelectorAll('[data-mx]').forEach(b => b.onclick = () => b.closest('tr').nextElementSibling.classList.toggle('hidden'));
    }
    if (tab === 'ewig') el.innerHTML = eternal(D);
    if (tab === 'titel') el.innerHTML = titles(champs, cups, weeks);
    if (tab === 'rekorde') el.innerHTML = records(D);
    $$('[data-tab]', main).forEach(b => b.onclick = () => { tab = b.dataset.tab; draw(); });
  };
  await draw();
  return autoRefresh(['matches', 'player_stats', 'tournaments', 'seasons', 'training_results', 'leagues'], draw, 800);
}

function eternal(D) {
  const rows = new Map();
  const get = id => { if (!rows.has(id)) rows.set(id, { id, sp: 0, s: 0, lf: 0, la: 0, pts: 0, darts: 0, titles: 0 }); return rows.get(id); };
  for (const m of D.matches) {
    if (m.status !== 'done' || m.bye || !m.p1 || !m.p2 || m.kind === 'friendly') continue;
    const a = get(m.p1), b = get(m.p2);
    a.sp++; b.sp++; a.lf += m.legs1; a.la += m.legs2; b.lf += m.legs2; b.la += m.legs1;
    (m.winner === m.p1 ? a : b).s++;
  }
  for (const r of D.stats) { const x = rows.get(r.player_id); if (x) { x.pts += +r.points || 0; x.darts += +r.darts || 0; } }
  leagueChampions(D).forEach(c => { if (rows.has(c.player)) rows.get(c.player).titles++; });
  D.tournaments.filter(t => t.status === 'done' && t.winner).forEach(t => { if (rows.has(t.winner)) rows.get(t.winner).titles++; });
  const list = [...rows.values()].sort((a, b) => b.s - a.s || (b.s / b.sp) - (a.s / a.sp) || (b.lf - b.la) - (a.lf - a.la));
  if (!list.length) return '<div class="empty">Noch keine Liga- oder Turnierspiele.</div>';
  return `<div class="card tablewrap"><p class="muted" style="margin-top:0">Alle Liga- und Turnierspiele seit Beginn (ohne Freundschaftsspiele).</p>
    <table><thead><tr><th>#</th><th>Spieler</th><th class="num">Sp</th><th class="num">S</th><th class="num">N</th><th class="num">Quote</th><th class="num">Legs</th><th class="num">Ø</th><th class="num">Titel</th></tr></thead><tbody>
    ${list.map((r, i) => `<tr><td>${i + 1}</td><td><a href="#/statistik/${r.id}">${esc(pname(r.id))}</a></td><td class="num">${r.sp}</td><td class="num">${r.s}</td><td class="num">${r.sp - r.s}</td>
      <td class="num">${num(r.s / r.sp * 100, 0)} %</td><td class="num">${r.lf}:${r.la}</td><td class="num">${r.darts ? num(r.pts / r.darts * 3) : '–'}</td><td class="num">${r.titles ? '🏆'.repeat(Math.min(r.titles, 5)) : ''}</td></tr>`).join('')}
    </tbody></table></div>`;
}

function titles(champs, cups, weeks) {
  const box = (title, items, empty) => `<div class="card"><h2>${title}</h2>${items.length ? `<ul class="list">${items.join('')}</ul>` : `<div class="empty">${empty}</div>`}</div>`;
  return `<div class="grid c2">
    ${box('🏆 Liga-Meister', champs.map(c => `<li><span style="font-size:1.3rem">🏆</span><div><b><a href="#/statistik/${c.player}">${esc(pname(c.player))}</a></b><br><small class="muted">${esc(c.season?.name || '')} · <a href="#/liga/${c.league.id}">${esc(c.league.name)}</a></small></div></li>`), 'Noch keine abgeschlossene Saison.')}
    ${box('🥇 Turniersieger', cups.map(t => `<li><span style="font-size:1.3rem">🥇</span><div><b><a href="#/statistik/${t.winner}">${esc(pname(t.winner))}</a></b><br><small class="muted"><a href="#/turnier/${t.id}">${esc(t.name)}</a> · ${fmtDate(t.date)}</small></div></li>`), 'Noch kein Turnier beendet.')}
    ${box('🗓️ Wochen-Champions', weeks.slice(0, 20).map(w => `<li><span style="font-size:1.3rem">🗓️</span><div><b>${esc(pname(w.player))}</b><br><small class="muted">${w.key.split('-W')[1]}. KW ${w.key.slice(0, 4)} · ${esc(MODES[w.mode]?.name || '')}</small></div></li>`), 'Noch keine abgeschlossene Wochen-Challenge.')}
  </div>`;
}

function records(D) {
  const avg = r => r.darts ? r.points / r.darts * 3 : (+r.avg || 0);
  const stats = D.stats.filter(r => (r.darts || 0) >= 9);
  const top = (arr, val, fmt, low = false) => {
    const xs = arr.map(r => ({ r, v: val(r) })).filter(x => x.v && isFinite(x.v)).sort((a, b) => low ? a.v - b.v : b.v - a.v).slice(0, 5);
    return xs.length ? `<ol style="margin:0;padding-left:22px">${xs.map(x => `<li><a href="#/statistik/${x.r.player_id}">${esc(pname(x.r.player_id))}</a> – <b>${fmt(x.v)}</b></li>`).join('')}</ol>` : '<span class="muted">–</span>';
  };
  const card = (t, body) => `<div class="card" style="margin:0"><h3>${t}</h3>${body}</div>`;
  const trainingRecords = Object.entries(MODES).map(([k, M]) => {
    const rs = D.training.filter(r => r.mode === k);
    if (!rs.length) return '';
    const best = rs.reduce((a, r) => compare(k, +r.score, +a.score) > 0 ? r : a);
    return `<li>${M.icon} ${esc(M.name)}: <b>${esc(String(+best.score))}</b> ${esc(M.unit || '')} – ${esc(pname(best.player_id))}</li>`;
  }).join('');
  return `<div class="grid c3">
    ${card('Höchster Average in einem Spiel', top(stats, avg, v => num(v)))}
    ${card('Höchstes Finish', top(D.stats, r => +r.high_finish, v => v))}
    ${card('Meiste 180er in einem Spiel', top(D.stats, r => +r.n180, v => `${v}×`))}
    ${card('Kürzestes Leg', top(D.stats, r => +r.best_leg || 0, v => `${v} Darts`, true))}
    ${card('Bester First-9-Average', top(stats.filter(r => r.f9darts), r => r.f9points / r.f9darts * 3, v => num(v)))}
    ${card('Trainingsrekorde', trainingRecords ? `<ul style="margin:0;padding-left:18px">${trainingRecords}</ul>` : '<span class="muted">–</span>')}
  </div>`;
}

function meritHtml(rows, per) {
  const me = auth.user?.id;
  return `<div class="card"><div class="row between"><h2 class="mb0">Order of Merit</h2>
    <select id="meritper" style="width:auto">${meritPeriods().map(x => `<option value="${x.key}" ${x.key === per.key ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></div>
    <p class="muted">Ranglistenpunkte aus Turnieren und Ligen im Einzel. Klick auf einen Spieler zeigt, woher seine Punkte kommen.</p>
    ${rows.length ? `<div class="tablewrap"><table class="merit"><thead><tr><th>#</th><th>Spieler</th><th class="num">Punkte</th><th></th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr class="${r.id === me ? 'me' : ''} ${i < 3 ? `top top${i + 1}` : ''}"><td>${i + 1}</td><td><a href="#/statistik/${r.id}">${esc(pname(r.id))}</a></td><td class="num"><b>${r.pts}</b></td>
        <td class="num"><button class="btn small ghost" data-mx aria-label="Punkte von ${esc(pname(r.id))} anzeigen">Details</button></td></tr>
        <tr class="hidden"><td></td><td colspan="3"><ul class="list">${r.items.sort((a, b) => b.pts - a.pts).map(x => `<li><span>${esc(x.what)}</span><span class="spacer"></span><b>${x.pts}</b></li>`).join('')}</ul></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty">In diesem Zeitraum wurden noch keine Punkte vergeben.</div>'}</div>
    <div class="card"><h2>So gibt es Punkte</h2><div class="grid c2">
      <div><h3>Turniere</h3><ul class="list">${TOURNAMENT_POINTS.map(([l, p]) => `<li>${l}<span class="spacer"></span><b>${p}</b></li>`).join('')}</ul></div>
      <div><h3>Ligen</h3><ul class="list"><li>Jedes gewonnene Ligaspiel<span class="spacer"></span><b>${LEAGUE_WIN}</b></li>${LEAGUE_POINTS.map((p, i) => `<li>${i + 1}. Platz am Saisonende<span class="spacer"></span><b>${p}</b></li>`).join('')}</ul>
      <p class="muted"><small>Liga A zählt das 1,5-fache, Liga B normal, tiefere Ligen das 0,75-fache.</small></p></div></div></div>`;
}
