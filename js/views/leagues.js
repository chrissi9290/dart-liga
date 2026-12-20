import { db, auth, pname, players } from '../store.js';
import { certificatesHtml, mountCertificates } from '../certificates.js';
import { mountLeagueChat } from '../chat.js';
import { esc, $, $$, toast, fail, openModal, confirmBox, choose, fmtDate, fmtDateLong, badge, matchCard, num, autoRefresh } from '../ui.js';
import { standings, startSeason, fitsFormat, FORMAT_LABEL, myTeamsFor } from '../competition.js';
import { aggregate } from '../statsagg.js';
import { banGuard } from '../sanctions.js';
import { placementCard } from '../placement.js';
import { CONFIG } from '../config.js';

export const modeText = gm => gm?.type && gm.type !== 'x01' ? `${({ cricket: 'Cricket', cutthroat: 'Cricket Cut-Throat' })[gm.type] || gm.type} · First to ${gm.legs || 3} Legs`
  : `${gm?.start || 501}${gm?.in === 'double' ? ' · Double-In' : ''} · ${({ double: 'Double-Out', single: 'Single-Out', master: 'Master-Out' })[gm?.out || 'double']} · ${+gm?.sets ? `First to ${gm.sets} Sets (je ${gm?.legs || 3} Legs)` : `First to ${gm?.legs || 3} Legs`}`;

/* ---------------- Übersicht: Saisons mit ihren Ligen ---------------- */
export async function renderList(main) {
  const draw = async () => {
    const [seasons, smem, leagues, lmem] = await Promise.all([db.list('seasons'), db.list('season_members'), db.list('leagues'), db.list('league_members')]);
    const me = auth.user?.id;
    const myPlacement = me && players.get(me)?.placement_avg != null ? +players.get(me).placement_avg : null;
    seasons.sort((a, b) => (b.start_date || '').localeCompare(a.start_date || ''));
    const leagueCard = l => {
      const ids = lmem.filter(m => m.league_id === l.id).map(m => m.player_id);
      return `<a class="card" href="#/liga/${l.id}" style="color:inherit;text-decoration:none;display:block;margin:0">
        <div class="row between"><h3 class="mb0">${esc(l.name)}</h3>${badge(l.status)}</div>
        <p class="muted" style="margin:6px 0">${ids.map(pname).map(esc).join(', ')}</p>
        <div class="row"><span class="badge">${ids.length} Spieler</span>${me && ids.includes(me) ? '<span class="badge green">meine Liga</span>' : ''}</div></a>`;
    };
    const seasonHtml = se => {
      const ids = smem.filter(m => m.season_id === se.id).map(m => m.player_id);
      const fmt = se.format || 'single', teamFmt = fmt !== 'single';
      const myEntries = me ? (teamFmt ? ids.filter(x => players.get(x)?.members?.includes(me)) : ids.filter(x => x === me)) : [];
      const joined = myEntries.length > 0;
      const teamsFree = teamFmt && me ? myTeamsFor(me, fmt).filter(t => !ids.includes(t.id)) : [];
      const ls = leagues.filter(l => l.season_id === se.id).sort((a, b) => a.name.localeCompare(b.name));
      const leaguesNeeded = Math.max(1, Math.ceil(ids.length / (se.max_per_league || 8)));
      return `<div class="card">
        <div class="pagehead" style="margin-bottom:6px"><div><h2 class="mb0">${esc(se.name)}</h2>
          <div class="muted">${fmtDate(se.start_date)} – ${fmtDate(se.end_date)} · ${teamFmt ? `<b style="color:var(--gold)">${FORMAT_LABEL[fmt]}</b> · ` : ''}${esc(modeText(se.game_mode))} · Hin- und Rückrunde</div></div>
          <div class="row">${badge(se.status)}
            ${se.status === 'signup' && !me ? '<a class="btn primary" href="#/login">Zum Anmelden einloggen</a>' : ''}
            ${se.status === 'signup' && me ? (teamFmt
              ? `${myEntries.map(t => `<button class="btn" data-leave="${se.id}" data-entry="${t}">${esc(pname(t))} abmelden</button>`).join('')}
                 ${teamsFree.length ? `<button class="btn primary" data-jointeam="${se.id}">Team anmelden</button>` : !joined ? `<a class="btn primary" href="#/teams">${fmt === 'double' ? 'Doppel' : 'Mannschaft'} gründen</a>` : ''}`
              : joined ? `<button class="btn" data-leave="${se.id}" data-entry="${me}">Abmelden</button>`
              : se.ranked !== false && myPlacement == null ? `<a class="btn primary" href="#/lokal/placement=1">Einstufungsspiel spielen</a>` : `<button class="btn primary" data-join="${se.id}">Anmelden</button>`) : ''}
            ${se.status === 'signup' && auth.isAdmin ? `<button class="btn primary" data-start="${se.id}">Auslosen & starten</button>` : ''}
            ${auth.isAdmin ? `<button class="btn ghost" data-del="${se.id}" title="Saison löschen">🗑</button>` : ''}</div></div>
        ${se.description ? `<p>${esc(se.description)}</p>` : ''}
        ${feeBlock(se, smem, myEntries)}
        ${se.status === 'signup' ? `<p class="muted">Angemeldet: <b style="color:var(--text)">${ids.length}</b> ${teamFmt ? 'Teams' : 'Spieler'}${ids.length ? ` – ${ids.map(pname).map(esc).join(', ')}` : ''}.<br>
          ${se.ranked !== false
            ? `Beim Start teilt die Seite ${ids.length >= 2 ? `<b style="color:var(--text)">${leaguesNeeded} Liga${leaguesNeeded > 1 ? 'en' : ''}</b>` : 'die Ligen'} nach Stärke ein (höchstens ${se.max_per_league || 8} Spieler je Liga)${se.prev_season_id ? `, mit ${se.promote ?? 2} Auf- und Absteigern aus der Vorsaison` : ''}. Neue Spieler brauchen vorher ein Einstufungsspiel (Best of 5 gegen einen Bot mit Ø 65).`
            : `Beim Start lost die Seite zufällig ${ids.length >= 2 ? `<b style="color:var(--text)">${leaguesNeeded} Liga${leaguesNeeded > 1 ? 'en' : ''}</b>` : 'Ligen'} mit höchstens ${se.max_per_league || 8} Spielern aus.`}
          ${se.ranked !== false && me && !joined && myPlacement != null ? `<br>Deine Einstufung: <b style="color:var(--gold)">Ø ${num(myPlacement)}</b>` : ''}</p>
          ${auth.isAdmin && se.ranked !== false && ids.length ? `<details><summary>Einstufungen der Angemeldeten</summary><ul class="list">${ids.map(pid => `<li>${esc(pname(pid))}<span class="spacer"></span>${players.get(pid)?.placement_avg != null ? `Ø ${num(players.get(pid).placement_avg)}` : '<span class="badge red">keine Einstufung</span>'}</li>`).join('')}</ul></details>` : ''}
          ${auth.isAdmin ? `<div class="row"><select data-add="${se.id}" style="max-width:260px"><option value="">Spieler nachtragen …</option>${[...players.values()].filter(p => !ids.includes(p.id) && fitsFormat(p, se.format)).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>` : ''}`
        : `<div class="grid c3">${ls.map(leagueCard).join('')}</div>`}
      </div>`;
    };
    const loose = leagues.filter(l => !l.season_id);
    main.innerHTML = `<div class="pagehead"><h1>Ligen</h1>${auth.isAdmin ? '<a class="btn primary" href="#/admin">+ Neue Saison (Admin)</a>' : ''}</div>
    ${placementCard()}
      <p class="muted">Melde dich für eine Saison an. Beim Start teilt die Seite alle Angemeldeten nach Stärke auf Ligen auf (Einstufungsspiel bzw. Ergebnis der Vorsaison) – jeder gegen jeden, mit Rückspiel.</p>
      ${seasons.length ? seasons.map(seasonHtml).join('') : '<div class="empty">Noch keine Saison angelegt.</div>'}
      ${loose.length ? `<h2>Weitere Ligen</h2><div class="grid c3">${loose.map(leagueCard).join('')}</div>` : ''}`;

    const run = fn => () => fn().catch(fail);
    $$('[data-join]').forEach(b => b.onclick = run(async () => { banGuard(); await db.insert('season_members', { season_id: b.dataset.join, player_id: me }); }));
    $$('[data-leave]').forEach(b => b.onclick = run(() => db.remove('season_members', { season_id: b.dataset.leave, player_id: b.dataset.entry })));
    $$('[data-jointeam]').forEach(b => b.onclick = run(async () => {
      banGuard();
      const se = seasons.find(x => x.id === b.dataset.jointeam);
      const ids = smem.filter(m => m.season_id === se.id).map(m => m.player_id);
      const free = myTeamsFor(me, se.format).filter(t => !ids.includes(t.id));
      const tid = free.length === 1 ? free[0].id : await choose('Welches Team meldest du an?', free.map(t => ({ label: t.name, value: t.id })));
      if (tid) { await db.insert('season_members', { season_id: se.id, player_id: tid }); toast(`${pname(tid)} angemeldet`); }
    }));
    $$('[data-add]').forEach(sel => sel.onchange = run(async () => { if (sel.value) await db.insert('season_members', { season_id: sel.dataset.add, player_id: sel.value }); }));
    $$('[data-paid]').forEach(b => b.onclick = run(async () => { const row = smem.find(x => x.id === b.dataset.paid); await db.update('season_members', row.id, { paid: !row.paid, paid_at: row.paid ? null : new Date().toISOString() }); }));
    $$('[data-start]').forEach(b => b.onclick = run(async () => {
      const se = seasons.find(x => x.id === b.dataset.start);
      let ids = smem.filter(m => m.season_id === se.id).map(m => m.player_id);
      if (feeOn(se)) {
        const unpaid = smem.filter(m => m.season_id === se.id && !m.paid);
        if (unpaid.length && !await confirmBox(`${unpaid.length} Anmeldung(en) ohne bezahlte Gebühr werden nicht ausgelost: ${unpaid.map(m => pname(m.player_id)).join(', ')}. Weiter?`)) return;
        ids = smem.filter(m => m.season_id === se.id && m.paid).map(m => m.player_id);
      }
      if (ids.length < 2) return toast('Mindestens 2 Anmeldungen nötig', true);
      const n = Math.ceil(ids.length / (se.max_per_league || 8));
      if (!await confirmBox(`${ids.length} Spieler ${se.ranked !== false ? 'nach Stärke' : 'zufällig'} auf ${n} Liga${n > 1 ? 'en' : ''} verteilen und Spielpläne (mit Rückspielen) erstellen?`)) return;
      await startSeason(se, ids); toast('Ligen ausgelost – viel Erfolg!');
    }));
    $$('[data-del]').forEach(b => b.onclick = run(async () => {
      if (!await confirmBox('Saison mit allen Ligen und Spielen löschen?')) return;
      const sid = b.dataset.del;
      for (const l of leagues.filter(x => x.season_id === sid)) {
        for (const tm of await db.list('matches', { league_id: l.id, kind: 'teammatch' })) await db.remove('matches', { parent_id: tm.id });
        await db.remove('matches', { league_id: l.id }); await db.remove('league_members', { league_id: l.id }); await db.remove('leagues', l.id);
      }
      await db.remove('season_members', { season_id: sid }); await db.remove('seasons', sid);
    }));
  };
  await draw();
  return autoRefresh(['seasons', 'season_members', 'leagues', 'league_members'], draw);
}

export function gameModeFields(gm = {}, p = '') {
  const out = gm.out || 'double';
  return `<div class="fields gmf">
    <div><label>Spiel</label><select name="${p}type" onchange="this.closest('.gmf').querySelectorAll('.x01f').forEach(x=>x.classList.toggle('hidden',this.value!=='x01'))">${[['x01', 'X01'], ['cricket', 'Cricket'], ['cutthroat', 'Cricket Cut-Throat']].map(([v, t]) => `<option value="${v}" ${v === (gm.type || 'x01') ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div class="x01f ${gm.type && gm.type !== 'x01' ? 'hidden' : ''}"><label>Einstieg</label><select name="${p}in"><option value="single">Single-In</option><option value="double" ${gm.in === 'double' ? 'selected' : ''}>Double-In</option></select></div>
    <div class="x01f ${gm.type && gm.type !== 'x01' ? 'hidden' : ''}"><label>Startpunkte</label><select name="${p}start">${[501, 301, 701].map(v => `<option ${v === (gm.start || 501) ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="x01f ${gm.type && gm.type !== 'x01' ? 'hidden' : ''}"><label>Format</label><select name="${p}sets">${[0, 2, 3, 4, 5, 6, 7].map(v => `<option value="${v}" ${v === (+gm.sets || 0) ? 'selected' : ''}>${v ? `Sets: First to ${v} (Best of ${v * 2 - 1})` : 'nur Legs'}</option>`).join('')}</select></div>
    <div><label>Legs zum Sieg (bei Sets: je Satz)</label><select name="${p}legs">${[1, 2, 3, 4, 5, 6, 7].map(v => `<option value="${v}" ${v === (gm.legs || 3) ? 'selected' : ''}>First to ${v} (Best of ${v * 2 - 1})</option>`).join('')}</select></div>
    <div class="x01f ${gm.type && gm.type !== 'x01' ? 'hidden' : ''}"><label>Check-out</label><select name="${p}out">${[['double', 'Double-Out'], ['single', 'Single-Out'], ['master', 'Master-Out']].map(([v, t]) => `<option value="${v}" ${v === out ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
  </div>`;
}
export const readGameMode = (f, p = '') => {
  const v = n => f.elements[p + n]?.value;
  const type = v('type') || 'x01';
  if (type !== 'x01') return { type, legs: +v('legs') };
  return { start: +v('start'), legs: +v('legs'), out: v('out'), ...(v('in') === 'double' ? { in: 'double' } : {}), ...(+v('sets') ? { sets: +v('sets') } : {}) };
};

/* ---------------- Detail ---------------- */
export async function renderDetail(main, id) {
  let tab = 'tabelle', chatOff = null;
  const draw = async () => {
    const league = await db.get('leagues', id);
    if (!league) { main.innerHTML = '<div class="card">Liga nicht gefunden.</div>'; return; }
    const [members, matches] = await Promise.all([db.list('league_members', { league_id: id }), db.list('matches', { league_id: id })]);
    const ids = members.map(m => m.player_id);
    const me = auth.user?.id;
    const season = league.season_id ? await db.get('seasons', league.season_id) : null;
    const statRows = (await db.list('player_stats')).filter(r => matches.some(m => m.id === r.match_id));
    const agg = new Map(aggregate(statRows).map(a => [a.id, a]));
    const done = matches.filter(m => m.status === 'done').length;

    main.innerHTML = `<div class="pagehead"><div><h1>${esc(league.name)}</h1>
        <div class="muted">${fmtDateLong(league.start_date)} – ${fmtDateLong(league.end_date)} · ${esc(modeText(league.game_mode))}${league.double_round ? ' · Hin- & Rückrunde' : ''}</div></div>
      <div class="row">${badge(league.status)}
        ${auth.isAdmin && league.status === 'running' ? '<button class="btn" id="endl">Liga abschließen</button>' : ''}
      </div></div>
      ${league.season_id ? `<p><a href="#/ligen">← Saison: ${esc(season?.name || '')}</a></p>` : ''}
      ${league.description ? `<p>${esc(league.description)}</p>` : ''}
      ${league.status === 'done' ? certificatesHtml() : ''}
      ${matches.length ? `<div class="card"><div class="row between"><span>Fortschritt: ${done} von ${matches.length} Spielen</span><small class="muted">${Math.round(done / matches.length * 100)} %</small></div>
        <div style="height:8px;background:var(--bg2);border-radius:9px;margin-top:6px"><div style="height:100%;width:${done / matches.length * 100}%;background:var(--green);border-radius:9px"></div></div></div>` : ''}
      <div class="tabs">${[['tabelle', 'Tabelle'], ['plan', 'Spielplan'], ['berichte', 'Spieltag-Berichte'], ['spieler', `Teilnehmer (${ids.length})`], ['stats', 'Statistik'], ...(league.status !== 'signup' && (ids.includes(me) || auth.isAdmin) ? [['chat', '💬 Chat']] : [])].map(([k, t]) => `<button data-tab="${k}" class="${tab === k ? 'active' : ''}">${t}</button>`).join('')}</div>
      <div id="tabc"></div>`;

    if (league.status === 'done') mountCertificates('league', league.id);
    const tc = $('#tabc');
    chatOff?.(); chatOff = null;
    if (tab === 'chat') chatOff = mountLeagueChat(tc, { league, isMember: ids.includes(me) });
    if (tab === 'tabelle') tc.innerHTML = tableHtml(standings(matches, ids), agg, me);
    if (tab === 'plan') tc.innerHTML = planHtml(matches, me, league.double_round);
    if (tab === 'spieler') tc.innerHTML = `<div class="card"><ul class="list">${ids.map(pid => `<li><a href="#/statistik/${pid}">${esc(pname(pid))}</a></li>`).join('')}</ul></div>`;
    if (tab === 'stats') tc.innerHTML = leagueStatsHtml(aggregate(statRows));
    if (tab === 'berichte') {
      const reps = matchdayReports(league, matches, ids, statRows);
      tc.innerHTML = reps.length ? reps.map((r, i) => `<div class="card"><div class="row between"><h3 class="mb0">${r.day}. Spieltag</h3>
          <div class="row"><button class="btn small" data-share="${i}">Teilen</button><a class="btn small" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(r.text)}">WhatsApp</a></div></div>
          <pre class="report">${esc(r.text)}</pre></div>`).join('') : '<div class="empty">Sobald Spiele eines Spieltags gespielt sind, erscheint hier der Bericht.</div>';
      $$('[data-share]', tc).forEach(b => b.onclick = async () => {
        const t = reps[+b.dataset.share].text;
        try { if (navigator.share) await navigator.share({ text: t }); else { await navigator.clipboard.writeText(t); toast('Bericht kopiert – jetzt z. B. in WhatsApp einfügen'); } } catch { }
      });
    }

    $$('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; draw(); });
    const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = () => fn().catch(fail); };
    on('#endl', async () => { if (await confirmBox('Liga abschließen? Danach werden keine Ergebnisse mehr erwartet.')) await db.update('leagues', id, { status: 'done' }); });
  };
  await draw();
  // Im Chat-Reiter nicht neu zeichnen (sonst ginge ein angefangener Text verloren); der Chat aktualisiert sich selbst
  const stopRefresh = autoRefresh(['leagues', 'league_members', 'matches', 'player_stats'], () => tab === 'chat' ? Promise.resolve() : draw());
  return () => { stopRefresh(); chatOff?.(); };
}

// Spieltag-Bericht als Text zum Teilen
function matchdayReports(league, matches, ids, statRows) {
  const days = [...new Set(matches.filter(m => m.status === 'done').map(m => m.matchday))].sort((a, b) => b - a);
  const avgOf = r => r.darts ? r.points / r.darts * 3 : +r.avg || 0;
  return days.map(d => {
    const ms = matches.filter(m => m.matchday === d);
    const done = ms.filter(m => m.status === 'done');
    const st = statRows.filter(r => done.some(m => m.id === r.match_id));
    const bestAvg = st.filter(r => (r.darts || 0) >= 9 || r.avg).sort((a, b) => avgOf(b) - avgOf(a))[0];
    const n180 = new Map(); st.forEach(r => { if (+r.n180) n180.set(r.player_id, (n180.get(r.player_id) || 0) + +r.n180); });
    const hf = st.filter(r => +r.high_finish).sort((a, b) => b.high_finish - a.high_finish)[0];
    const bl = st.filter(r => +r.best_leg).sort((a, b) => a.best_leg - b.best_leg)[0];
    const table = standings(matches.filter(m => m.matchday <= d), ids);
    const lines = [`🎯 ${league.name} – ${d}. Spieltag`, '', 'Ergebnisse:',
      ...done.map(m => `${pname(m.p1)} ${m.legs1}:${m.legs2} ${pname(m.p2)}`),
      ...(ms.length > done.length ? [`(noch offen: ${ms.length - done.length})`] : []), ''];
    if (bestAvg) lines.push(`⭐ Bester Average: ${pname(bestAvg.player_id)} Ø ${num(avgOf(bestAvg))}`);
    if (n180.size) lines.push(`💯 180er: ${[...n180.entries()].map(([p, n]) => `${pname(p)}${n > 1 ? ` (${n})` : ''}`).join(', ')}`);
    if (hf) lines.push(`💥 Höchstes Finish: ${pname(hf.player_id)} ${hf.high_finish}`);
    if (bl) lines.push(`⚡ Kürzestes Leg: ${pname(bl.player_id)} mit ${bl.best_leg} Darts`);
    if (table[0]?.sp) lines.push('', 'Tabelle:', ...table.slice(0, 3).map((r, i) => `${['🥇', '🥈', '🥉'][i]} ${pname(r.id)} – ${r.pts} Pkt (${r.lf}:${r.la})`));
    return { day: d, text: lines.join('\n') };
  });
}

export function tableHtml(rows, agg, me, advance = 0) {
  if (!rows.length) return '<div class="empty">Noch keine Teilnehmer.</div>';
  const team = players.get(rows[0].id)?.is_team, draws = rows.some(r => r.u);
  const mine = id => id === me || players.get(id)?.members?.includes(me);
  return `<div class="card tablewrap"><table><thead><tr><th>#</th><th>${team ? 'Team' : 'Spieler'}</th><th class="num">Sp</th><th class="num">S</th>${draws ? '<th class="num">U</th>' : ''}<th class="num">N</th><th class="num">${players.get(rows[0].id)?.team_type === 'team' ? 'Spiele' : 'Legs'}</th><th class="num">Diff</th><th class="num">Pkt</th><th class="num">Ø</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr class="${mine(r.id) ? 'me' : ''} ${advance && i < advance ? 'adv' : ''}"><td>${i + 1}</td><td><a href="${team ? '#/teams' : `#/statistik/${r.id}`}">${esc(pname(r.id))}</a>${team ? `<small class="muted" style="display:block">${(players.get(r.id)?.members || []).map(pname).map(esc).join(', ')}</small>` : ''}</td>
      <td class="num">${r.sp}</td><td class="num">${r.s}</td>${draws ? `<td class="num">${r.u || 0}</td>` : ''}<td class="num">${r.n}</td><td class="num">${r.lf}:${r.la}</td><td class="num">${r.diff > 0 ? '+' : ''}${r.diff}</td>
      <td class="num"><b>${r.pts}</b></td><td class="num">${agg?.get(r.id) ? num(agg.get(r.id).avg) : '–'}</td></tr>`).join('')}
  </tbody></table></div>`;
}

function planHtml(matches, me, doubleRound) {
  const total = Math.max(0, ...matches.map(m => m.matchday || 0));
  if (!matches.length) return '<div class="empty">Der Spielplan wird erstellt, sobald die Liga gestartet ist.</div>';
  const days = new Map();
  matches.forEach(m => { if (!days.has(m.matchday)) days.set(m.matchday, []); days.get(m.matchday).push(m); });
  return [...days.entries()].sort((a, b) => a[0] - b[0]).map(([d, ms]) => `<div class="card"><div class="row between"><h3 class="mb0">${d}. Spieltag ${doubleRound ? `<span class="badge">${d > total / 2 ? 'Rückrunde' : 'Hinrunde'}</span>` : ''}</h3>
    <small class="muted">spielen bis ${fmtDateLong(ms[0].deadline)}</small></div><div style="margin-top:10px">
    ${ms.sort((a, b) => ((b.p1 === me || b.p2 === me) - (a.p1 === me || a.p2 === me))).map(m => matchCard(m)).join('')}</div></div>`).join('');
}

function leagueStatsHtml(list) {
  if (!list.length) return '<div class="empty">Noch keine Statistik – sie entsteht, sobald Spiele gespielt sind.</div>';
  const top = (key, label, fmt = v => v, filter = () => true) => {
    const s = list.filter(filter).sort((a, b) => b[key] - a[key]).slice(0, 5).filter(a => a[key] > 0);
    return `<div class="card"><h3>${label}</h3>${s.length ? `<ol style="margin:0;padding-left:20px">${s.map(a => `<li><a href="#/statistik/${a.id}">${esc(pname(a.id))}</a> – <b>${fmt(a[key])}</b></li>`).join('')}</ol>` : '<span class="muted">–</span>'}</div>`;
  };
  return `<div class="grid c3">${top('avg', 'Bester Average', v => num(v))}${top('f9avg', 'Bester First-9', v => num(v))}${top('co_pct', 'Checkout-Quote', v => num(v, 1) + ' %', a => a.co_att >= 5)}
    ${top('n180', 'Meiste 180er')}${top('high_finish', 'Höchstes Finish')}${top('n140', 'Meiste 140+')}</div>`;
}

/* ---------------- Teilnahmegebühr (Liga) ---------------- */
const feeOn = se => !CONFIG.kostenlos && !!se.fee_active && +se.entry_fee > 0;
const euro = v => `${(+v).toLocaleString('de-DE', { minimumFractionDigits: (+v % 1) ? 2 : 0, maximumFractionDigits: 2 })} €`;
function feeBlock(se, smem, myEntries) {
  if (CONFIG.kostenlos || !(+se.entry_fee > 0)) return '';
  if (!feeOn(se)) return auth.isAdmin ? `<p class="muted"><small>Teilnahmegebühr hinterlegt: ${euro(se.entry_fee)} – noch nicht aktiv, Spieler sehen sie nicht (Admin → Saisons → Gebühr).</small></p>` : '';
  const rows = smem.filter(m => m.season_id === se.id);
  const mine = rows.filter(m => myEntries.includes(m.player_id));
  const link = se.paypal ? `https://www.paypal.com/paypalme/${encodeURIComponent(se.paypal)}/${(+se.entry_fee).toFixed(2)}EUR` : null;
  return `<div class="feebox"><b>Teilnahmegebühr ${euro(se.entry_fee)}</b> · ${rows.filter(r => r.paid).length} von ${rows.length} bezahlt
    ${mine.map(m => m.paid ? '<span class="badge green">bezahlt</span>' : `<span class="badge gold">noch offen</span>${link && se.status === 'signup' ? ` <a class="btn small primary" href="${link}" target="_blank" rel="noopener">Mit PayPal bezahlen</a>` : ''}`).join(' ')}
    ${mine.some(m => !m.paid) ? '<br><small class="muted">Deine Anmeldung zählt erst, wenn die Gebühr bezahlt ist. Schreib bei PayPal deinen Spielernamen dazu.</small>' : ''}
    ${auth.isAdmin && se.status === 'signup' && rows.length ? `<ul class="list" style="margin-top:8px">${rows.map(r => `<li>${esc(pname(r.player_id))}<span class="spacer"></span><button class="btn small ${r.paid ? 'ghost' : ''}" data-paid="${r.id}">${r.paid ? 'bezahlt ✓' : 'als bezahlt markieren'}</button></li>`).join('')}</ul>` : ''}</div>`;
}
