import { db, auth, pname, players } from '../store.js';
import { esc, $, $$, toast, fail, openModal, confirmBox, fmtDateLong, badge, matchCard, isoDate, autoRefresh } from '../ui.js';
import { startTournament, startKOFromGroups, standings, groupsOf, roundName } from '../competition.js';
import { aggregate } from '../statsagg.js';
import { modeText, gameModeFields, readGameMode, tableHtml } from './leagues.js';

const MODE = { groups_ko: 'Gruppenphase + KO', ko: 'Nur KO' };

export async function renderList(main) {
  const draw = async () => {
    const [ts, members] = await Promise.all([db.list('tournaments'), db.list('tournament_members')]);
    const today = isoDate(new Date());
    const up = ts.filter(t => t.date >= today || t.status === 'running').sort((a, b) => a.date.localeCompare(b.date));
    const past = ts.filter(t => !up.includes(t)).sort((a, b) => b.date.localeCompare(a.date));
    const card = t => {
      const n = members.filter(m => m.tournament_id === t.id).length;
      return `<a class="card" href="#/turnier/${t.id}" style="color:inherit;text-decoration:none;display:block">
        <div class="row between"><h2 class="mb0">${esc(t.name)}</h2>${badge(t.status)}</div>
        <p class="muted">${fmtDateLong(t.date)}${t.start_time ? `, ${esc(t.start_time)} Uhr` : ''}<br>${MODE[t.mode]} · ${esc(modeText(t.game_mode))}</p>
        <div class="row"><span class="badge">${n}${t.max_players ? ' / ' + t.max_players : ''} Teilnehmer</span>${t.winner ? `<span class="badge gold">🏆 ${esc(pname(t.winner))}</span>` : ''}</div></a>`;
    };
    main.innerHTML = `<div class="pagehead"><h1>Turniere</h1>${auth.isAdmin ? '<button class="btn primary" id="newt">+ Neues Turnier</button>' : ''}</div>
      <p class="muted">Ein Turnier läuft immer an einem Tag: Anmeldung hier auf der Seite, Auslosung, Gruppenphase, KO-Runde, Sieger.</p>
      <h2>Kommende & laufende</h2>${up.length ? `<div class="grid c3">${up.map(card).join('')}</div>` : '<div class="empty">Keine Turniere geplant.</div>'}
      ${past.length ? `<h2 style="margin-top:20px">Vergangene</h2><div class="grid c3">${past.map(card).join('')}</div>` : ''}`;
    const b = $('#newt'); if (b) b.onclick = createDialog;
  };
  await draw();
  return autoRefresh(['tournaments', 'tournament_members'], draw);
}

export function createDialog() {
  const sat = new Date(); sat.setDate(sat.getDate() + ((6 - sat.getDay() + 7) % 7 || 7));
  openModal(`<h2>Neues Turnier</h2><form id="ft">
    <div class="field"><label>Name</label><input name="name" required maxlength="60" placeholder="z. B. Samstags-Cup"></div>
    <div class="fields"><div><label>Datum</label><input type="date" name="date" value="${isoDate(sat)}" required></div>
      <div><label>Beginn</label><input type="time" name="start_time" value="14:00"></div>
      <div><label>Max. Teilnehmer (leer = offen)</label><input type="number" name="max" min="2" max="128"></div></div>
    <div class="fields" style="margin-top:12px"><div><label>Modus</label><select name="mode"><option value="groups_ko">Gruppenphase + KO</option><option value="ko">Nur KO</option></select></div>
      <div><label>Spieler je Gruppe</label><select name="group_size">${[3, 4, 5, 6].map(v => `<option ${v === 4 ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div><label>Weiter je Gruppe</label><select name="advance">${[1, 2, 3, 4].map(v => `<option ${v === 2 ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
    <div class="field" style="margin-top:12px">${gameModeFields({ legs: 2 })}</div>
    <div class="field"><label>Beschreibung / Ort / Regeln</label><textarea name="desc" rows="2"></textarea></div>
    <label class="row" style="color:var(--text)"><input type="checkbox" name="join" checked> Ich spiele selbst mit</label>
    <div class="row" style="margin-top:14px"><button class="btn primary">Turnier anlegen</button><button type="button" class="btn ghost" data-close>Abbrechen</button></div></form>`,
  (box, close) => {
    $('#ft', box).onsubmit = async ev => {
      ev.preventDefault(); const f = ev.target;
      try {
        const t = await db.insert('tournaments', { name: f.name.value.trim(), date: f.date.value, start_time: f.start_time.value, mode: f.mode.value,
          group_size: +f.group_size.value, advance: +f.advance.value, max_players: f.max.value ? +f.max.value : null,
          description: f.desc.value.trim(), game_mode: readGameMode(f), owner_id: auth.user.id, status: 'signup' });
        if (f.join.checked) await db.insert('tournament_members', { tournament_id: t.id, player_id: auth.user.id });
        close(); location.hash = `#/turnier/${t.id}`;
      } catch (e) { fail(e); }
    };
  });
}

export async function renderDetail(main, id) {
  const draw = async () => {
    const t = await db.get('tournaments', id);
    if (!t) { main.innerHTML = '<div class="card">Turnier nicht gefunden.</div>'; return; }
    const [members, matches] = await Promise.all([db.list('tournament_members', { tournament_id: id }), db.list('matches', { tournament_id: id })]);
    const ids = members.map(m => m.player_id);
    const me = auth.user?.id, isOwner = auth.isAdmin, joined = me && ids.includes(me);
    const groupM = matches.filter(m => m.stage === 'group'), koM = matches.filter(m => m.stage === 'ko');
    const groupsDone = groupM.length && groupM.every(m => m.status === 'done');
    const full = t.max_players && ids.length >= t.max_players;
    const statRows = (await db.list('player_stats')).filter(r => matches.some(m => m.id === r.match_id));
    const agg = new Map(aggregate(statRows).map(a => [a.id, a]));

    main.innerHTML = `<div class="pagehead"><div><h1>${esc(t.name)}</h1>
      <div class="muted">${fmtDateLong(t.date)}${t.start_time ? `, ab ${esc(t.start_time)} Uhr` : ''} · ${MODE[t.mode]}${t.mode === 'groups_ko' ? ` (${t.group_size}er-Gruppen, ${t.advance} weiter)` : ''} · ${esc(modeText(t.game_mode))}</div></div>
      <div class="row">${badge(t.status)}
        ${t.status === 'signup' && !me ? '<a class="btn primary" href="#/login">Zum Anmelden einloggen</a>' : ''}
        ${t.status === 'signup' && me ? (joined ? '<button class="btn" id="leave">Abmelden</button>' : full ? '<span class="badge red">voll</span>' : '<button class="btn primary" id="join">Anmelden</button>') : ''}
        ${isOwner && t.status === 'signup' ? '<button class="btn primary" id="startt">Turnier starten</button>' : ''}
        ${isOwner && t.status === 'running' && t.mode === 'groups_ko' && groupsDone && !koM.length ? '<button class="btn primary" id="startko">KO-Runde starten</button>' : ''}
        ${isOwner ? '<button class="btn ghost" id="delt" title="Turnier löschen">🗑</button>' : ''}</div></div>
      ${t.description ? `<p>${esc(t.description)}</p>` : ''}
      ${t.winner ? `<div class="hero" style="text-align:center"><div style="font-size:3rem">🏆</div><h1>${esc(pname(t.winner))}</h1><p class="muted mb0">gewinnt ${esc(t.name)}</p></div>` : ''}
      ${t.status === 'signup' ? signupHtml(ids, isOwner) : ''}
      ${koM.length ? `<h2>KO-Runde</h2><div class="card">${bracketHtml(koM)}</div>` : ''}
      ${groupM.length ? `<h2>Gruppenphase ${groupsDone ? '<span class="badge green">abgeschlossen</span>' : ''}</h2>${groupsHtml(groupM, agg, me, t.advance)}` : ''}`;

    const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = () => fn().catch(fail); };
    on('#join', () => db.insert('tournament_members', { tournament_id: id, player_id: me }));
    on('#leave', () => db.remove('tournament_members', { tournament_id: id, player_id: me }));
    on('#startt', async () => {
      if (ids.length < 2) return toast('Mindestens 2 Teilnehmer nötig', true);
      if (!await confirmBox(`Turnier mit ${ids.length} Spielern starten? ${t.mode === 'ko' ? 'Der KO-Baum wird ausgelost.' : 'Die Gruppen werden ausgelost.'}`)) return;
      await startTournament(t, ids); toast('Los geht’s!');
    });
    on('#startko', async () => { await startKOFromGroups(t, matches); toast('KO-Runde ausgelost'); });
    on('#delt', async () => {
      if (!await confirmBox('Turnier mit allen Spielen löschen?')) return;
      await db.remove('matches', { tournament_id: id }); await db.remove('tournament_members', { tournament_id: id }); await db.remove('tournaments', id);
      location.hash = '#/turniere';
    });
    $$('[data-rm]').forEach(b => b.onclick = () => db.remove('tournament_members', { tournament_id: id, player_id: b.dataset.rm }).catch(fail));
    const sel = $('#addp'); if (sel) sel.onchange = () => sel.value && db.insert('tournament_members', { tournament_id: id, player_id: sel.value }).catch(fail);
    $$('[data-m]').forEach(el => el.onclick = () => { location.hash = `#/spiel/${el.dataset.m}`; });
  };
  await draw();
  return autoRefresh(['tournaments', 'tournament_members', 'matches'], draw);
}

function signupHtml(ids, isOwner) {
  return `<div class="card"><h2>Teilnehmer (${ids.length})</h2>
    ${ids.length ? `<div class="row">${ids.map(pid => `<span class="badge">${esc(pname(pid))}${isOwner ? ` <a href="javascript:void 0" data-rm="${pid}" title="entfernen">✕</a>` : ''}</span>`).join('')}</div>` : '<div class="empty">Noch keine Anmeldungen.</div>'}
    ${isOwner ? `<div class="row" style="margin-top:12px"><select id="addp" style="max-width:260px"><option value="">Spieler hinzufügen …</option>${[...players.values()].filter(p => !ids.includes(p.id)).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>` : ''}</div>`;
}

function groupsHtml(groupM, agg, me, advance) {
  const letters = 'ABCDEFGHIJKLMNOP';
  return `<div class="grid c2">${groupsOf(groupM).map(g => {
    const gm = groupM.filter(m => m.group_no === g.no).sort((a, b) => a.round - b.round);
    return `<div><h3>Gruppe ${letters[g.no - 1] || g.no}</h3>${tableHtml(standings(gm, g.members), agg, me, advance)}
      <details class="card"><summary>Spiele (${gm.filter(m => m.status === 'done').length}/${gm.length})</summary><div style="margin-top:10px">${gm.map(m => matchCard(m)).join('')}</div></details></div>`;
  }).join('')}</div>`;
}

export function bracketHtml(koM) {
  const rounds = Math.max(...koM.map(m => m.round));
  let html = '<div class="bracket">';
  for (let r = 1; r <= rounds; r++) {
    const ms = koM.filter(m => m.round === r).sort((a, b) => a.slot - b.slot);
    html += `<div class="round"><h4>${roundName(r, rounds)}</h4>${ms.map(m => {
      const p = (pid, legs, isWin) => `<div class="bp ${isWin ? 'win' : ''}"><span>${pid ? esc(pname(pid)) : (r === 1 ? '<i class="muted">Freilos</i>' : '<i class="muted">wartet …</i>')}</span><span class="s">${m.status === 'done' && !m.bye ? legs : m.status === 'live' ? legs : ''}</span></div>`;
      return `<div class="bmatch ${m.status === 'live' ? 'live' : ''}" data-m="${m.id}">${p(m.p1, m.legs1, m.status === 'done' && m.winner === m.p1 && m.p1)}${p(m.p2, m.legs2, m.status === 'done' && m.winner === m.p2 && m.p2)}</div>`;
    }).join('')}</div>`;
  }
  return html + '</div>';
}
