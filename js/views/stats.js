import { db, auth, pname, players } from '../store.js';
import { esc, $, $$, num, fmtDate, matchCard, autoRefresh, fail, toast } from '../ui.js';
import { loadAchievementData, earned, badgesHtml, newlyEarned } from '../achievements.js';
import { weeklyWinners } from '../weekly.js';
import { loadFriends, ratingSummary, ratingBadge, stars } from '../social.js';
import { aggregate } from '../statsagg.js';
import { replay, dartLabel } from '../x01.js';
import { heatmapSvg } from '../boardsvg.js';

const COLS = [
  ['name', 'Spieler', false], ['matches', 'Spiele', true], ['wins', 'Siege', true], ['avg', 'Ø', true], ['f9avg', 'First 9', true],
  ['co_pct', 'Checkout %', true], ['high_finish', 'High Finish', true], ['n180', '180er', true], ['n140', '140+', true], ['best_leg', 'Bestes Leg', true],
];

export async function render(main, pid) {
  let sortKey = 'avg', asc = false;
  const draw = async () => {
    const [rows, matches] = await Promise.all([db.list('player_stats'), db.list('matches')]);
    const done = matches.filter(m => m.status === 'done' && !m.bye);
    if (pid) {
      const [ratings, fr] = await Promise.all([db.list('ratings').catch(() => []), loadFriends()]);
      const tr = (await db.list('training_results', { player_id: pid }).catch(() => [])).filter(r => Array.isArray(r.opts?.darts));
      const D = await loadAchievementData();
      const ach = earned(pid, D, weeklyWinners(D.training));
      if (pid === auth.user?.id) newlyEarned(pid, ach).forEach((a, i) => setTimeout(() => toast(`${a.icon} Neues Abzeichen: ${a.name}`), 400 + i * 2500));
      drawPlayer(main, pid, rows, done, ratings, fr, matches, tr);
      main.querySelector('#achcard').innerHTML = `<h2>Abzeichen</h2>${badgesHtml(ach)}`;
      return;
    }

    const agg = aggregate(rows).map(a => ({ ...a, name: pname(a.id), wins: done.filter(m => m.winner === a.id).length }));
    agg.sort((a, b) => {
      let x = a[sortKey], y = b[sortKey];
      if (sortKey === 'best_leg') { x = x || 999; y = y || 999; return asc ? y - x : x - y; }
      if (typeof x === 'string') return asc ? y.localeCompare(x) : x.localeCompare(y);
      return asc ? x - y : y - x;
    });
    const fmt = (k, a) => ['avg', 'f9avg'].includes(k) ? num(a[k]) : k === 'co_pct' ? (a.co_att ? num(a[k], 1) + ' %' : '–') : k === 'best_leg' ? (a[k] || '–') : a[k];
    main.innerHTML = `<div class="pagehead"><h1>Statistik</h1><div class="row"><a class="btn primary" href="#/ehrenhalle">🏛️ Ehrenhalle</a>${auth.user ? `<a class="btn" href="#/statistik/${auth.user.id}">Meine Statistik</a>` : ''}</div></div>
      <div class="card tablewrap"><h2>Rangliste aller Spieler</h2>
      ${agg.length ? `<table><thead><tr><th>#</th>${COLS.map(([k, l, n]) => `<th class="${n ? 'num' : ''}" style="cursor:pointer" data-sort="${k}">${l}${sortKey === k ? (asc ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead>
        <tbody>${agg.map((a, i) => `<tr class="${a.id === auth.user?.id ? 'me' : ''}"><td>${i + 1}</td><td><a href="#/statistik/${a.id}">${esc(a.name)}</a></td>
          ${COLS.slice(1).map(([k]) => `<td class="num">${fmt(k, a)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<div class="empty">Noch keine gespielten Spiele.</div>'}
      </div><p class="muted"><small>Spalten anklicken zum Sortieren. Statistiken entstehen automatisch bei Spielen über die Seite; bei Handeingabe nur der Average.</small></p>`;
    $$('[data-sort]').forEach(th => th.onclick = () => { const k = th.dataset.sort; if (k === sortKey) asc = !asc; else { sortKey = k; asc = false; } draw(); });
  };
  await draw();
  return autoRefresh(['player_stats', 'matches'], draw);
}

function drawPlayer(main, pid, rows, done, ratings, fr, allMatches, trainingDarts = []) {
  const mine = rows.filter(r => r.player_id === pid);
  const a = aggregate(mine)[0];
  const myMatches = done.filter(m => m.p1 === pid || m.p2 === pid).sort((x, y) => new Date(y.finished_at || 0) - new Date(x.finished_at || 0));
  const wins = myMatches.filter(m => m.winner === pid).length;
  const kpi = (v, l) => `<div class="kpi"><div class="v">${v}</div><div class="l">${l}</div></div>`;
  // Verlauf des Averages pro Spiel
  const series = mine.map(r => {
    const m = done.find(x => x.id === r.match_id);
    return { t: new Date(m?.finished_at || r.created_at).getTime(), v: r.darts ? r.points / r.darts * 3 : (r.avg || 0) };
  }).filter(p => p.v > 0).sort((x, y) => x.t - y.t);

  main.innerHTML = `<a href="#/statistik" class="muted">← Rangliste</a>
    <div class="pagehead" style="margin-top:6px"><div><h1>${esc(pname(pid))}</h1><div>${ratingBadge(ratingSummary(ratings, pid))}</div></div>
      <div class="row">${friendButton(pid, fr)}</div></div>
    ${(() => { const r = ratingSummary(ratings, pid); return r.n ? `<div class="card"><div class="row" style="gap:28px"><span>Fairness ${stars(r.fair)} <b>${num(r.fair, 1)}</b></span><span>Ordentlich gespielt ${stars(r.quality)} <b>${num(r.quality, 1)}</b></span></div></div>` : ''; })()}
    ${!a ? '<div class="empty">Noch keine Statistik vorhanden.</div>' : `
    <div class="grid c4">
      ${kpi(num(a.avg), '3-Dart-Average')}${kpi(num(a.f9avg), 'First-9-Average')}${kpi(a.co_att ? num(a.co_pct, 1) + ' %' : '–', `Checkout (${a.co_hit}/${a.co_att})`)}
      ${kpi(`${wins} / ${myMatches.length}`, 'Siege / Spiele')}${kpi(a.high_finish || '–', 'Höchstes Finish')}${kpi(a.n180, '180er')}${kpi(a.n140, '140+')}${kpi(a.best_leg || '–', 'Bestes Leg (Darts)')}
    </div>
    <div class="card dash" id="dash" style="margin-top:16px"></div>`}
    <div class="card" id="achcard"></div>
    ${heatCard(pid, allMatches, trainingDarts)}
    <div class="card"><h2>Letzte Spiele</h2>${myMatches.slice(0, 15).map(m => matchCard(m)).join('') || '<div class="empty">Keine Spiele.</div>'}</div>`;
  if (a) mountDashboard(main.querySelector('#dash'), pid, mine, done);
  const fb = main.querySelector('[data-friend]');
  if (fb) fb.onclick = async () => {
    try {
      const old = fr.rows.find(r => (r.requester === auth.user.id && r.addressee === pid) || (r.addressee === auth.user.id && r.requester === pid));
      if (old) await db.remove('friendships', old.id);
      await db.insert('friendships', { requester: auth.user.id, addressee: pid, status: 'pending' });
      fb.outerHTML = '<span class="badge">Anfrage gesendet</span>';
    } catch (e) { fail(e); }
  };
}

// Alle Darts eines Spielers aus gespeicherten Spielverläufen
function dartsOf(pid, matches) {
  const out = [];
  for (const m of matches) {
    const g = m.live_state; if (!g || !g.players || g.kind === 'multi') continue;
    const idx = g.players.findIndex(p => p.id === pid); if (idx < 0) continue;
    try { for (const v of replay(g).visits) if (v.p === idx && v.darts) out.push(...v.darts); } catch { }
  }
  return out;
}
function heatCard(pid, matches, trainingRows = []) {
  const darts = trainingRows.slice(-20).flatMap(r => r.opts.darts).concat(dartsOf(pid, matches.filter(m => m.p1 === pid || m.p2 === pid).sort((a, b) => new Date(b.finished_at || b.created_at || 0) - new Date(a.finished_at || a.created_at || 0)).slice(0, 60)));
  if (darts.length < 9) return `<div class="card"><h2>Trefferbild</h2><p class="muted">Das Trefferbild entsteht aus Spielen, die über die Seite gezählt wurden (online, mit Gästen, gegen den Computer). Bisher sind es zu wenige Darts.</p></div>`;
  const cnt = new Map(); darts.forEach(d => { const k = dartLabel(d); cnt.set(k, (cnt.get(k) || 0) + 1); });
  const top = [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const z20 = darts.filter(d => d.s === 20).length, t20 = darts.filter(d => d.s === 20 && d.m === 3).length;
  const dbl = darts.filter(d => d.m === 2).length;
  return `<div class="card"><h2>Trefferbild</h2><div class="grid c2" style="align-items:center">
    <div style="max-width:420px;margin:0 auto;width:100%">${heatmapSvg(darts)}</div>
    <div><p class="muted" style="margin-top:0">Aus den letzten Spielen und Computer-/Gastspielen (${darts.length} Darts). Je gelber, desto häufiger getroffen.</p>
      <div class="grid c3" style="gap:10px;margin-bottom:12px">
        <div class="kpi"><div class="v">${num(z20 / darts.length * 100, 0)} %</div><div class="l">Darts in der 20</div></div>
        <div class="kpi"><div class="v">${num(t20 / darts.length * 100, 1)} %</div><div class="l">Triple 20</div></div>
        <div class="kpi"><div class="v">${num(dbl / darts.length * 100, 1)} %</div><div class="l">Doppelfelder</div></div></div>
      <table><tbody>${top.map(([k, c]) => `<tr><td><b>${esc(k)}</b></td><td style="width:60%"><div style="height:8px;border-radius:4px;background:var(--gold);width:${Math.round(c / top[0][1] * 100)}%"></div></td><td class="num">${c}×</td></tr>`).join('')}</tbody></table>
    </div></div></div>`;
}

function friendButton(pid, fr) {
  const me = auth.user?.id;
  if (!me || pid === me) return '';
  if (fr.friends.includes(pid)) return `<span class="badge green">befreundet</span><a class="btn small primary" href="#/spielen?gegner=${pid}">Spielen</a>`;
  if (fr.outgoing.some(r => r.addressee === pid)) return '<span class="badge">Anfrage gesendet</span>';
  return `<button class="btn small primary" data-friend="${pid}">Als Freund hinzufügen</button>`;
}

/* ---------- Statistik-Dashboard: Verlauf, Vergleich mit Gegnern, Export ---------- */
const PERIODS = [['30', '30 Tage'], ['90', '90 Tage'], ['365', '1 Jahr'], ['all', 'Alles']];
const METRICS = { avg: ['3-Dart-Average', r => r.darts ? r.points / r.darts * 3 : +r.avg || 0], f9: ['First-9-Average', r => r.f9darts ? r.f9points / r.f9darts * 3 : +r.f9avg || 0], co: ['Checkout-Quote %', r => r.co_att ? r.co_hit / r.co_att * 100 : null] };
let dashState = { period: '90', metric: 'avg', opp: '' };

function mountDashboard(el, pid, mine, done) {
  const byMatch = new Map(done.map(m => [m.id, m]));
  const rows = mine.map(r => ({ r, m: byMatch.get(r.match_id) })).filter(x => x.m).map(x => ({ ...x, t: new Date(x.m.finished_at || x.r.created_at).getTime() })).sort((a, b) => a.t - b.t);
  const opps = [...new Set(rows.map(x => x.m.p1 === pid ? x.m.p2 : x.m.p1))].filter(Boolean).sort((a, b) => pname(a).localeCompare(pname(b)));
  const draw = () => {
    const { period, metric } = dashState;
    const since = period === 'all' ? 0 : Date.now() - +period * 864e5;
    const [mLabel, mFn] = METRICS[metric];
    const inP = rows.filter(x => x.t >= since);
    const prev = period === 'all' ? [] : rows.filter(x => x.t >= since - +period * 864e5 && x.t < since);
    const pts = inP.map(x => ({ t: x.t, v: mFn(x.r), m: x.m })).filter(p => p.v != null && p.v > 0);
    const mean = list => { const v = list.map(x => mFn(x.r)).filter(v => v != null && v > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const cur = mean(inP), before = mean(prev);
    const delta = cur != null && before != null ? cur - before : null;
    const opp = dashState.opp && opps.includes(dashState.opp) ? dashState.opp : opps[0];
    el.innerHTML = `<div class="row between"><h2 class="mb0">Entwicklung</h2>
        <div class="row"><div class="seg" role="group" aria-label="Zeitraum">${PERIODS.map(([k, l]) => `<button class="${k === period ? 'on' : ''}" data-per="${k}">${l}</button>`).join('')}</div>
        <select id="dmetric" style="width:auto" aria-label="Kennzahl">${Object.entries(METRICS).map(([k, [l]]) => `<option value="${k}" ${k === metric ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <button class="btn small ghost" id="dcsv">Als Tabelle exportieren</button></div></div>
      <div class="grid c3" style="margin:14px 0">
        <div class="kpi"><div class="v">${cur != null ? num(cur) : '–'}</div><div class="l">${mLabel} im Zeitraum</div></div>
        <div class="kpi"><div class="v ${delta > 0 ? 'up' : delta < 0 ? 'down' : ''}">${delta != null ? `${delta > 0 ? '+' : ''}${num(delta)}` : '–'}</div><div class="l">${delta != null ? 'gegenüber dem Zeitraum davor' : 'kein Vergleichszeitraum'}</div></div>
        <div class="kpi"><div class="v">${inP.length}</div><div class="l">Spiele im Zeitraum</div></div></div>
      <figure class="trend"><figcaption>${mLabel} je Spiel${pts.length >= 2 ? ', Linie = Schnitt der letzten 5 Spiele' : ''}</figcaption>${trendSvg(pts)}<div class="ttip hidden" role="status"></div>
        ${pts.length >= 2 ? '<div class="legend"><span><i class="lg-dot"></i>Einzelspiel</span><span><i class="lg-line"></i>Schnitt der letzten 5</span></div>' : ''}</figure>
      ${opps.length ? `<h3>Direkter Vergleich</h3>
        <div class="row"><label for="dopp" class="muted">Gegner</label><select id="dopp" style="width:auto">${opps.map(o => `<option value="${o}" ${o === opp ? 'selected' : ''}>${esc(pname(o))}</option>`).join('')}</select></div>
        ${h2hHtml(pid, opp, done, mine)}` : ''}`;
    $$('[data-per]', el).forEach(b => b.onclick = () => { dashState.period = b.dataset.per; draw(); });
    el.querySelector('#dmetric').onchange = e => { dashState.metric = e.target.value; draw(); };
    const so = el.querySelector('#dopp'); if (so) so.onchange = e => { dashState.opp = e.target.value; draw(); };
    el.querySelector('#dcsv').onclick = () => exportCsv(pid, rows);
    bindTrend(el, pts, mLabel, pid);
  };
  draw();
}

function trendSvg(pts) {
  if (pts.length < 2) return '<p class="muted">Ab zwei Spielen im Zeitraum erscheint hier eine Kurve.</p>';
  const W = 720, H = 220, L = 34, R = 12, T = 12, B = 26;
  const vs = pts.map(p => p.v), min = Math.max(0, Math.floor(Math.min(...vs) / 10) * 10), max = Math.ceil(Math.max(...vs) / 10) * 10 || 10;
  const x = i => L + i * (W - L - R) / (pts.length - 1), y = v => H - B - (v - min) / Math.max(1, max - min) * (H - T - B);
  const roll = pts.map((_, i) => { const w = pts.slice(Math.max(0, i - 4), i + 1); return w.reduce((a, p) => a + p.v, 0) / w.length; });
  const line = roll.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const ticks = [min, (min + max) / 2, max];
  return `<svg class="trendsvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Verlauf über ${pts.length} Spiele">
    ${ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${Math.round(v)}</text>`).join('')}
    <line class="cross hidden" x1="0" x2="0" y1="${T}" y2="${H - B}"/>
    ${pts.map((p, i) => `<circle class="pt" cx="${x(i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="4.5"/>`).join('')}
    <path d="${line}" class="roll"/>
    <text x="${L}" y="${H - 6}">${fmtDate(pts[0].t)}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${fmtDate(pts.at(-1).t)}</text>
    <rect class="hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/></svg>`;
}

function bindTrend(el, pts, label, pid) {
  const svg = el.querySelector('.trendsvg'); if (!svg) return;
  const tip = el.querySelector('.ttip'), cross = svg.querySelector('.cross'), dots = [...svg.querySelectorAll('.pt')];
  const move = ev => {
    const r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal;
    const px = (ev.clientX - r.left) / r.width * vb.width;
    let best = 0; dots.forEach((d, i) => { if (Math.abs(+d.getAttribute('cx') - px) < Math.abs(+dots[best].getAttribute('cx') - px)) best = i; });
    const d = dots[best], p = pts[best], cx = +d.getAttribute('cx');
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.classList.remove('hidden');
    dots.forEach((x, i) => x.classList.toggle('on', i === best));
    tip.innerHTML = `<b>${num(p.v)}</b> ${esc(label)}<br>${fmtDate(p.t)} · gegen ${esc(pname(p.m.p1 === pid ? p.m.p2 : p.m.p1))}`;
    tip.classList.remove('hidden');
    const left = cx / vb.width * r.width;
    tip.style.left = `${Math.min(r.width - 170, Math.max(0, left - 85))}px`;
  };
  const hit = svg.querySelector('.hit');
  hit.addEventListener('pointermove', move);
  hit.addEventListener('pointerleave', () => { tip.classList.add('hidden'); cross.classList.add('hidden'); dots.forEach(x => x.classList.remove('on')); });
}

function h2hHtml(pid, opp, done, mine) {
  const ms = done.filter(m => !m.bye && ((m.p1 === pid && m.p2 === opp) || (m.p2 === pid && m.p1 === opp))).sort((a, b) => new Date(b.finished_at || 0) - new Date(a.finished_at || 0));
  if (!ms.length) return '';
  const w = ms.filter(m => m.winner === pid).length, l = ms.filter(m => m.winner === opp).length;
  const legs = ms.reduce((a, m) => { const mineL = m.p1 === pid ? m.legs1 : m.legs2, theirs = m.p1 === pid ? m.legs2 : m.legs1; return [a[0] + mineL, a[1] + theirs]; }, [0, 0]);
  const avgIn = (who, rowsFor) => { const r = rowsFor.filter(x => x.player_id === who && ms.some(m => m.id === x.match_id)); const d = r.reduce((a, x) => a + (+x.darts || 0), 0), p = r.reduce((a, x) => a + (+x.points || 0), 0); return d ? p / d * 3 : null; };
  const myAvg = avgIn(pid, mine);
  return `<div class="h2h"><div class="h2h-side"><b>${esc(pname(pid))}</b><span class="h2h-big">${w}</span><small>Ø ${myAvg ? num(myAvg) : '–'}</small></div>
    <div class="h2h-mid">Siege<br><small>Legs ${legs[0]} : ${legs[1]} · ${ms.length} Spiele</small></div>
    <div class="h2h-side"><b>${esc(pname(opp))}</b><span class="h2h-big">${l}</span><small>&nbsp;</small></div></div>
    <ul class="list">${ms.slice(0, 5).map(m => `<li><a href="#/spiel/${m.id}">${fmtDate(m.finished_at)}</a><span class="spacer"></span><b>${m.p1 === pid ? m.legs1 : m.legs2} : ${m.p1 === pid ? m.legs2 : m.legs1}</b> <span class="badge ${m.winner === pid ? 'green' : 'red'}">${m.winner === pid ? 'S' : m.winner ? 'N' : 'U'}</span></li>`).join('')}</ul>`;
}

function exportCsv(pid, rows) {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const kind = m => m.league_id ? 'Liga' : m.tournament_id ? 'Turnier' : m.kind === 'friendly' ? 'Freundschaftsspiel' : m.kind;
  const head = ['Datum', 'Gegner', 'Wettbewerb', 'Eigene Legs', 'Gegner Legs', 'Ergebnis', 'Average', 'First 9', 'Checkout %', 'Höchstes Finish', '180er', '140+', '100+', 'Darts'];
  const lines = rows.map(({ r, m }) => {
    const me1 = m.p1 === pid;
    return [new Date(m.finished_at || r.created_at).toLocaleDateString('de-DE'), pname(me1 ? m.p2 : m.p1), kind(m), me1 ? m.legs1 : m.legs2, me1 ? m.legs2 : m.legs1, m.winner === pid ? 'Sieg' : m.winner ? 'Niederlage' : 'Unentschieden',
      num(METRICS.avg[1](r)), num(METRICS.f9[1](r)), r.co_att ? num(r.co_hit / r.co_att * 100, 1) : '', r.high_finish || '', r.n180 || 0, r.n140 || 0, r.n100 || 0, r.darts || ''].map(q).join(';');
  });
  const blob = new Blob(['\ufeff' + [head.map(q).join(';'), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `statistik-${pname(pid).replace(/[^\w-]+/g, '_')}.csv`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
