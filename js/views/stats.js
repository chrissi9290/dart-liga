import { db, auth, pname, players } from '../store.js';
import { esc, $, $$, num, fmtDate, matchCard, autoRefresh, fail } from '../ui.js';
import { loadFriends, ratingSummary, ratingBadge, stars } from '../social.js';
import { aggregate } from '../statsagg.js';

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
      return drawPlayer(main, pid, rows, done, ratings, fr);
    }

    const agg = aggregate(rows).map(a => ({ ...a, name: pname(a.id), wins: done.filter(m => m.winner === a.id).length }));
    agg.sort((a, b) => {
      let x = a[sortKey], y = b[sortKey];
      if (sortKey === 'best_leg') { x = x || 999; y = y || 999; return asc ? y - x : x - y; }
      if (typeof x === 'string') return asc ? y.localeCompare(x) : x.localeCompare(y);
      return asc ? x - y : y - x;
    });
    const fmt = (k, a) => ['avg', 'f9avg'].includes(k) ? num(a[k]) : k === 'co_pct' ? (a.co_att ? num(a[k], 1) + ' %' : '–') : k === 'best_leg' ? (a[k] || '–') : a[k];
    main.innerHTML = `<div class="pagehead"><h1>Statistik</h1>${auth.user ? `<a class="btn" href="#/statistik/${auth.user.id}">Meine Statistik</a>` : ''}</div>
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

function drawPlayer(main, pid, rows, done, ratings, fr) {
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
    <div class="card" style="margin-top:16px"><h2>Average-Verlauf</h2>${chart(series)}</div>`}
    <div class="card"><h2>Letzte Spiele</h2>${myMatches.slice(0, 15).map(m => matchCard(m)).join('') || '<div class="empty">Keine Spiele.</div>'}</div>`;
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

function friendButton(pid, fr) {
  const me = auth.user?.id;
  if (!me || pid === me) return '';
  if (fr.friends.includes(pid)) return `<span class="badge green">befreundet</span><a class="btn small primary" href="#/spielen?gegner=${pid}">Spielen</a>`;
  if (fr.outgoing.some(r => r.addressee === pid)) return '<span class="badge">Anfrage gesendet</span>';
  return `<button class="btn small primary" data-friend="${pid}">Als Freund hinzufügen</button>`;
}

function chart(pts) {
  if (pts.length < 2) return '<p class="muted">Ab zwei Spielen erscheint hier eine Kurve.</p>';
  const W = 700, H = 180, P = 28;
  const vs = pts.map(p => p.v), min = Math.floor(Math.min(...vs) / 10) * 10, max = Math.ceil(Math.max(...vs) / 10) * 10 || 10;
  const x = i => P + i * (W - 2 * P) / (pts.length - 1), y = v => H - P - (v - min) / Math.max(1, max - min) * (H - 2 * P);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const grid = [min, (min + max) / 2, max].map(v => `<line x1="${P}" x2="${W - P}" y1="${y(v)}" y2="${y(v)}" stroke="#2b3b33"/><text x="2" y="${y(v) + 3}">${Math.round(v)}</text>`).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${grid}
    <path d="${d}" fill="none" stroke="#1f9d57" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
    ${pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="3.5" fill="#1f9d57"><title>${fmtDate(p.t)}: ${num(p.v)}</title></circle>`).join('')}
    <text x="${P}" y="${H - 6}">${fmtDate(pts[0].t)}</text><text x="${W - P}" y="${H - 6}" text-anchor="end">${fmtDate(pts[pts.length - 1].t)}</text></svg>`;
}
