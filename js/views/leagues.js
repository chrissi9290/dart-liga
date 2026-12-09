import { db, auth, pname, players } from '../store.js';
import { esc, $, $$, toast, fail, openModal, confirmBox, fmtDate, fmtDateLong, badge, matchCard, isoDate, num, autoRefresh } from '../ui.js';
import { createLeagueSchedule, standings } from '../competition.js';
import { aggregate } from '../statsagg.js';
import { CONFIG } from '../config.js';

export const modeText = gm => `${gm?.start || 501} · ${({ double: 'Double-Out', single: 'Single-Out', master: 'Master-Out' })[gm?.out || 'double']} · First to ${gm?.legs || 3} Legs`;

/* ---------------- Übersicht ---------------- */
export async function renderList(main) {
  const draw = async () => {
    const [leagues, members] = await Promise.all([db.list('leagues'), db.list('league_members')]);
    leagues.sort((a, b) => (b.start_date || '').localeCompare(a.start_date || ''));
    main.innerHTML = `<div class="pagehead"><h1>Ligen</h1>${auth.user ? '<button class="btn primary" id="newl">+ Neue Liga</button>' : ''}</div>
    ${leagues.length ? `<div class="grid c3">${leagues.map(l => {
      const n = members.filter(m => m.league_id === l.id).length;
      const joined = auth.user && members.some(m => m.league_id === l.id && m.player_id === auth.user.id);
      return `<a class="card" href="#/liga/${l.id}" style="color:inherit;text-decoration:none;display:block">
        <div class="row between"><h2 class="mb0">${esc(l.name)}</h2>${badge(l.status)}</div>
        <p class="muted">${fmtDate(l.start_date)} – ${fmtDate(l.end_date)}<br>${esc(modeText(l.game_mode))}</p>
        <div class="row"><span class="badge">${n} Spieler</span>${joined ? '<span class="badge green">dabei</span>' : ''}</div></a>`;
    }).join('')}</div>` : '<div class="empty">Noch keine Liga angelegt.</div>'}`;
    const b = $('#newl'); if (b) b.onclick = createLeagueDialog;
  };
  await draw();
  return autoRefresh(['leagues', 'league_members'], draw);
}

function gameModeFields(gm = {}) {
  return `<div class="fields">
    <div><label>Startpunkte</label><select name="start">${[501, 301, 701].map(v => `<option ${v === (gm.start || 501) ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div><label>Gewonnene Legs zum Sieg</label><select name="legs">${[1, 2, 3, 4, 5, 6, 7].map(v => `<option value="${v}" ${v === (gm.legs || 3) ? 'selected' : ''}>First to ${v} (Best of ${v * 2 - 1})</option>`).join('')}</select></div>
    <div><label>Check-out</label><select name="out"><option value="double">Double-Out</option><option value="single">Single-Out</option><option value="master">Master-Out</option></select></div>
  </div>`;
}
export const readGameMode = f => ({ start: +f.start.value, legs: +f.legs.value, out: f.out.value });
export { gameModeFields };

function createLeagueDialog() {
  const s = new Date(); const e = new Date(); e.setMonth(e.getMonth() + CONFIG.defaultLeagueMonths);
  openModal(`<h2>Neue Liga</h2><form id="fl">
    <div class="field"><label>Name</label><input name="name" required maxlength="60" placeholder="z. B. Frühjahrsliga 2027"></div>
    <div class="field"><label>Beschreibung</label><textarea name="desc" rows="2"></textarea></div>
    <div class="fields"><div><label>Start</label><input type="date" name="start_date" value="${isoDate(s)}" required></div>
      <div><label>Ende (Standard: 3 Monate)</label><input type="date" name="end_date" value="${isoDate(e)}" required></div></div>
    <div class="field" style="margin-top:12px">${gameModeFields()}</div>
    <label class="row" style="color:var(--text)"><input type="checkbox" name="double_round"> Hin- und Rückrunde</label>
    <label class="row" style="color:var(--text)"><input type="checkbox" name="join" checked> Ich spiele selbst mit</label>
    <div class="row" style="margin-top:14px"><button class="btn primary">Liga anlegen</button><button type="button" class="btn ghost" data-close>Abbrechen</button></div></form>`,
  (box, close) => {
    $('#fl', box).onsubmit = async ev => {
      ev.preventDefault(); const f = ev.target;
      if (f.end_date.value <= f.start_date.value) return toast('Ende muss nach dem Start liegen', true);
      try {
        const l = await db.insert('leagues', { name: f.name.value.trim(), description: f.desc.value.trim(), start_date: f.start_date.value, end_date: f.end_date.value,
          double_round: f.double_round.checked, game_mode: readGameMode(f), owner_id: auth.user.id, status: 'signup' });
        if (f.join.checked) await db.insert('league_members', { league_id: l.id, player_id: auth.user.id });
        close(); location.hash = `#/liga/${l.id}`;
      } catch (e) { fail(e); }
    };
  });
}

/* ---------------- Detail ---------------- */
export async function renderDetail(main, id) {
  let tab = 'tabelle';
  const draw = async () => {
    const league = await db.get('leagues', id);
    if (!league) { main.innerHTML = '<div class="card">Liga nicht gefunden.</div>'; return; }
    const [members, matches] = await Promise.all([db.list('league_members', { league_id: id }), db.list('matches', { league_id: id })]);
    const ids = members.map(m => m.player_id);
    const me = auth.user?.id, isOwner = me && league.owner_id === me, joined = me && ids.includes(me);
    const statRows = (await db.list('player_stats')).filter(r => matches.some(m => m.id === r.match_id));
    const agg = new Map(aggregate(statRows).map(a => [a.id, a]));
    const done = matches.filter(m => m.status === 'done').length;

    main.innerHTML = `<div class="pagehead"><div><h1>${esc(league.name)}</h1>
        <div class="muted">${fmtDateLong(league.start_date)} – ${fmtDateLong(league.end_date)} · ${esc(modeText(league.game_mode))}${league.double_round ? ' · Hin- & Rückrunde' : ''}</div></div>
      <div class="row">${badge(league.status)}
        ${league.status === 'signup' && me ? (joined ? '<button class="btn" id="leave">Abmelden</button>' : '<button class="btn primary" id="join">Mitspielen</button>') : ''}
        ${isOwner && league.status === 'signup' ? '<button class="btn primary" id="startl">Liga starten</button>' : ''}
        ${isOwner && league.status === 'running' ? '<button class="btn" id="endl">Liga abschließen</button>' : ''}
        ${isOwner ? '<button class="btn ghost" id="dell" title="Liga löschen">🗑</button>' : ''}
      </div></div>
      ${league.description ? `<p>${esc(league.description)}</p>` : ''}
      ${matches.length ? `<div class="card"><div class="row between"><span>Fortschritt: ${done} von ${matches.length} Spielen</span><small class="muted">${Math.round(done / matches.length * 100)} %</small></div>
        <div style="height:8px;background:var(--bg2);border-radius:9px;margin-top:6px"><div style="height:100%;width:${done / matches.length * 100}%;background:var(--green);border-radius:9px"></div></div></div>` : ''}
      <div class="tabs">${[['tabelle', 'Tabelle'], ['plan', 'Spielplan'], ['spieler', `Teilnehmer (${ids.length})`], ['stats', 'Statistik']].map(([k, t]) => `<button data-tab="${k}" class="${tab === k ? 'active' : ''}">${t}</button>`).join('')}</div>
      <div id="tabc"></div>`;

    const tc = $('#tabc');
    if (tab === 'tabelle') tc.innerHTML = tableHtml(standings(matches, ids), agg, me);
    if (tab === 'plan') tc.innerHTML = planHtml(matches, me);
    if (tab === 'spieler') {
      tc.innerHTML = `<div class="card"><ul class="list">${ids.map(pid => `<li><a href="#/statistik/${pid}">${esc(pname(pid))}</a><span class="spacer"></span>
        ${isOwner && league.status === 'signup' ? `<button class="btn small ghost" data-rm="${pid}">entfernen</button>` : ''}</li>`).join('') || '<li class="muted">Noch niemand angemeldet.</li>'}</ul>
        ${isOwner && league.status === 'signup' ? `<div class="row" style="margin-top:10px"><select id="addp" style="max-width:260px"><option value="">Spieler hinzufügen …</option>${[...players.values()].filter(p => !ids.includes(p.id)).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>` : ''}</div>`;
      $$('[data-rm]', tc).forEach(b => b.onclick = async () => { await db.remove('league_members', { league_id: id, player_id: b.dataset.rm }); });
      const sel = $('#addp'); if (sel) sel.onchange = async () => { if (sel.value) await db.insert('league_members', { league_id: id, player_id: sel.value }); };
    }
    if (tab === 'stats') tc.innerHTML = leagueStatsHtml(aggregate(statRows));

    $$('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; draw(); });
    const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = () => fn().catch(fail); };
    on('#join', () => db.insert('league_members', { league_id: id, player_id: me }));
    on('#leave', () => db.remove('league_members', { league_id: id, player_id: me }));
    on('#startl', async () => {
      if (ids.length < 2) return toast('Mindestens 2 Spieler nötig', true);
      if (!await confirmBox(`Liga mit ${ids.length} Spielern starten? Der Spielplan wird über den Zeitraum verteilt erstellt.`)) return;
      await createLeagueSchedule(league, ids); tab = 'plan'; toast('Spielplan erstellt');
    });
    on('#endl', async () => { if (await confirmBox('Liga abschließen? Danach werden keine Ergebnisse mehr erwartet.')) await db.update('leagues', id, { status: 'done' }); });
    on('#dell', async () => {
      if (!await confirmBox('Liga mit allen Spielen wirklich löschen?')) return;
      await db.remove('matches', { league_id: id }); await db.remove('league_members', { league_id: id }); await db.remove('leagues', id);
      location.hash = '#/ligen';
    });
  };
  await draw();
  return autoRefresh(['leagues', 'league_members', 'matches', 'player_stats'], draw);
}

export function tableHtml(rows, agg, me, advance = 0) {
  if (!rows.length) return '<div class="empty">Noch keine Teilnehmer.</div>';
  return `<div class="card tablewrap"><table><thead><tr><th>#</th><th>Spieler</th><th class="num">Sp</th><th class="num">S</th><th class="num">N</th><th class="num">Legs</th><th class="num">Diff</th><th class="num">Pkt</th><th class="num">Ø</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr class="${r.id === me ? 'me' : ''} ${advance && i < advance ? 'adv' : ''}"><td>${i + 1}</td><td><a href="#/statistik/${r.id}">${esc(pname(r.id))}</a></td>
      <td class="num">${r.sp}</td><td class="num">${r.s}</td><td class="num">${r.n}</td><td class="num">${r.lf}:${r.la}</td><td class="num">${r.diff > 0 ? '+' : ''}${r.diff}</td>
      <td class="num"><b>${r.pts}</b></td><td class="num">${agg?.get(r.id) ? num(agg.get(r.id).avg) : '–'}</td></tr>`).join('')}
  </tbody></table></div>`;
}

function planHtml(matches, me) {
  if (!matches.length) return '<div class="empty">Der Spielplan wird erstellt, sobald die Liga gestartet ist.</div>';
  const days = new Map();
  matches.forEach(m => { if (!days.has(m.matchday)) days.set(m.matchday, []); days.get(m.matchday).push(m); });
  return [...days.entries()].sort((a, b) => a[0] - b[0]).map(([d, ms]) => `<div class="card"><div class="row between"><h3 class="mb0">${d}. Spieltag</h3>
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
