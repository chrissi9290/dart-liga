import { db, auth, pname, players } from '../store.js';
import { esc, $, $$, toast, fail, openModal, confirmBox, choose, fmtDateLong, badge, matchCard, isoDate, autoRefresh } from '../ui.js';
import { startTournament, startKOFromGroups, standings, groupsOf, roundName, fitsFormat, FORMAT_LABEL, myTeamsFor } from '../competition.js';
import { aggregate } from '../statsagg.js';
import { banGuard } from '../sanctions.js';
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
        <div class="row"><span class="badge">${n}${t.max_players ? ' / ' + t.max_players : ''} Teilnehmer</span>${+t.entry_fee > 0 ? `<span class="badge gold">Startgeld ${money(t.entry_fee)}</span>` : '<span class="badge green">kostenlos</span>'}${t.winner ? `<span class="badge gold">🏆 ${esc(pname(t.winner))}</span>` : ''}</div></a>`;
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
      <div><label>Teilnehmer</label><select name="format"><option value="single">Einzel</option><option value="double">Doppel (2er-Teams)</option></select></div>
      <div><label>Spieler je Gruppe</label><select name="group_size">${[3, 4, 5, 6].map(v => `<option ${v === 4 ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div><label>Weiter je Gruppe</label><select name="advance">${[1, 2, 3, 4].map(v => `<option ${v === 2 ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
    <div class="field" style="margin-top:12px">${gameModeFields({ legs: 2 })}</div>
    <div class="field"><label>Beschreibung / Ort / Regeln</label><textarea name="desc" rows="2"></textarea></div>
    <details style="margin-bottom:12px"><summary>Startgeld & Preisgeld</summary>
      <div class="fields" style="margin-top:10px"><div><label>Startgeld in € (0 = kostenlos)</label><input type="number" name="fee" min="0" step="0.5" value="0"></div>
        <div><label>Dein PayPal.me-Name</label><input name="paypal" placeholder="z. B. chrissi9290"></div>
        <div><label>Ausschüttung</label><select name="prize_mode"><option value="percent">in % vom Topf</option><option value="fixed">feste Beträge in €</option></select></div></div>
      <div class="fields" style="margin-top:10px">${['1. Platz', '2. Platz', '3. Platz', '4. Platz'].map((l, i) => `<div><label>${l}</label><input type="number" name="prize${i}" min="0" step="0.5" value="${[50, 30, 10, 10][i]}"></div>`).join('')}</div>
      <p class="muted"><small>Bei Prozent: Anteil vom Topf (Startgeld × bezahlte Teilnehmer). Was nicht ausgeschüttet wird, bleibt beim Veranstalter. Platz 3 und 4 sind die Verlierer der Halbfinals.</small></p>
    </details>
    <label class="row" style="color:var(--text)"><input type="checkbox" name="join" checked> Ich spiele selbst mit</label>
    <div class="row" style="margin-top:14px"><button class="btn primary">Turnier anlegen</button><button type="button" class="btn ghost" data-close>Abbrechen</button></div></form>`,
  (box, close) => {
    $('#ft', box).onsubmit = async ev => {
      ev.preventDefault(); const f = ev.target;
      try {
        const t = await db.insert('tournaments', { name: f.name.value.trim(), date: f.date.value, start_time: f.start_time.value, mode: f.mode.value,
          group_size: +f.group_size.value, advance: +f.advance.value, max_players: f.max.value ? +f.max.value : null,
          description: f.desc.value.trim(), game_mode: readGameMode(f), owner_id: auth.user.id, status: 'signup', ...(f.format.value !== 'single' ? { format: f.format.value } : {}),
          entry_fee: +f.fee.value || 0, paypal: f.paypal.value.trim().replace(/^.*paypal\.me\//i, '') || null, prize_mode: f.prize_mode.value,
          prizes: [0, 1, 2, 3].map(i => +f[`prize${i}`].value || 0) });
        if (+f.fee.value > 0 && !f.paypal.value.trim()) { toast('Bitte deinen PayPal.me-Namen eintragen', true); return; }
        if (f.join.checked) await db.insert('tournament_members', { tournament_id: t.id, player_id: auth.user.id, paid: +f.fee.value > 0 });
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
    const me = auth.user?.id, isOwner = auth.isAdmin, teamFmt = (t.format || 'single') !== 'single';
    const myEntries = me ? ids.filter(x => x === me || (teamFmt && players.get(x)?.members?.includes(me))) : [];
    const joined = myEntries.length > 0;
    const teamsFree = teamFmt && me ? myTeamsFor(me, t.format).filter(x => !ids.includes(x.id)) : [];
    const groupM = matches.filter(m => m.stage === 'group'), koM = matches.filter(m => m.stage === 'ko');
    const groupsDone = groupM.length && groupM.every(m => m.status === 'done');
    const full = t.max_players && ids.length >= t.max_players;
    const statRows = (await db.list('player_stats')).filter(r => matches.some(m => m.id === r.match_id));
    const agg = new Map(aggregate(statRows).map(a => [a.id, a]));

    main.innerHTML = `<div class="pagehead"><div><h1>${esc(t.name)}</h1>
      <div class="muted">${fmtDateLong(t.date)}${t.start_time ? `, ab ${esc(t.start_time)} Uhr` : ''} · ${teamFmt ? `<b style="color:var(--gold)">${FORMAT_LABEL[t.format]}</b> · ` : ''}${MODE[t.mode]}${t.mode === 'groups_ko' ? ` (${t.group_size}er-Gruppen, ${t.advance} weiter)` : ''} · ${esc(modeText(t.game_mode))}</div></div>
      <div class="row">${badge(t.status)}
        ${t.status === 'signup' && !me ? '<a class="btn primary" href="#/login">Zum Anmelden einloggen</a>' : ''}
        ${t.status === 'signup' && me ? (joined ? `<button class="btn" id="leave">${teamFmt ? `${esc(pname(myEntries[0]))} abmelden` : 'Abmelden'}</button>` : full ? '<span class="badge red">voll</span>'
          : teamFmt ? (teamsFree.length ? '<button class="btn primary" id="join">Team anmelden</button>' : '<a class="btn primary" href="#/teams">Doppel gründen</a>') : '<button class="btn primary" id="join">Anmelden</button>') : ''}
        ${isOwner && t.status === 'signup' ? '<button class="btn primary" id="startt">Turnier starten</button>' : ''}
        ${isOwner && t.status === 'running' && t.mode === 'groups_ko' && groupsDone && !koM.length ? '<button class="btn primary" id="startko">KO-Runde starten</button>' : ''}
        ${isOwner && t.status !== 'done' ? `<a class="btn" href="#/vorort/${t.id}">📺 Vor-Ort-Leitstand</a>` : ''}
        ${isOwner ? '<button class="btn ghost" id="delt" title="Turnier löschen">🗑</button>' : ''}</div></div>
      ${t.description ? `<p>${esc(t.description)}</p>` : ''}
      ${t.winner ? `<div class="hero" style="text-align:center"><div style="font-size:3rem">🏆</div><h1>${esc(pname(t.winner))}</h1><p class="muted mb0">gewinnt ${esc(t.name)}</p></div>` : ''}
      ${+t.entry_fee > 0 ? feeHtml(t, members, matches, me, isOwner) : ''}
      ${t.status === 'signup' ? signupHtml(ids, isOwner, +t.entry_fee > 0 ? members : null) : ''}
      ${koM.length ? `<h2>KO-Runde</h2><div class="card">${bracketHtml(koM)}</div>` : ''}
      ${groupM.length ? `<h2>Gruppenphase ${groupsDone ? '<span class="badge green">abgeschlossen</span>' : ''}</h2>${groupsHtml(groupM, agg, me, t.advance)}` : ''}`;

    const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = () => fn().catch(fail); };
    on('#join', async () => {
      banGuard();
      let pid = me;
      if (teamFmt) pid = teamsFree.length === 1 ? teamsFree[0].id : await choose('Welches Team meldest du an?', teamsFree.map(x => ({ label: x.name, value: x.id })));
      if (pid) await db.insert('tournament_members', { tournament_id: id, player_id: pid });
    });
    on('#leave', () => db.remove('tournament_members', { tournament_id: id, player_id: myEntries[0] }));
    on('#startt', async () => {
      let startIds = ids;
      if (+t.entry_fee > 0) {
        startIds = members.filter(x => x.paid).map(x => x.player_id);
        const unpaid = ids.length - startIds.length;
        if (unpaid && !await confirmBox(`${unpaid} Spieler haben noch nicht bezahlt und werden nicht ausgelost. Trotzdem starten?`)) return;
      }
      if (startIds.length < 2) return toast('Mindestens 2 (bezahlte) Teilnehmer nötig', true);
      if (!await confirmBox(`Turnier mit ${startIds.length} Spielern starten? ${t.mode === 'ko' ? 'Der KO-Baum wird ausgelost.' : 'Die Gruppen werden ausgelost.'}`)) return;
      await startTournament(t, startIds); toast('Los geht’s!');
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
    $$('[data-paid]').forEach(b => b.onclick = () => { const mem = members.find(x => x.player_id === b.dataset.paid); db.update('tournament_members', mem.id, { paid: !mem.paid }).catch(fail); });
  };
  await draw();
  return autoRefresh(['tournaments', 'tournament_members', 'matches'], draw);
}

const money = v => `${(+v).toLocaleString('de-DE', { minimumFractionDigits: (+v % 1) ? 2 : 0, maximumFractionDigits: 2 })} €`;

// Preisgeld berechnen: Topf = Startgeld × bezahlte Teilnehmer
function prizeTable(t, members) {
  const paid = members.filter(x => x.paid).length;
  const pot = +t.entry_fee * paid;
  const prizes = (Array.isArray(t.prizes) ? t.prizes : []).map(v => +v || 0);
  return { paid, pot, rows: prizes.map((v, i) => ({ place: i + 1, amount: t.prize_mode === 'fixed' ? v : pot * v / 100, value: v })).filter(r => r.value > 0) };
}
// Platzierungen aus dem KO-Baum: 1 Sieger, 2 Finalverlierer, 3/4 Halbfinalverlierer
function placements(matches) {
  const ko = matches.filter(m => m.stage === 'ko' && m.status === 'done' && !m.bye);
  if (!ko.length) return [];
  const R = Math.max(...matches.filter(m => m.stage === 'ko').map(m => m.round));
  const fin = ko.find(m => m.round === R); if (!fin) return [];
  const loser = m => m.winner === m.p1 ? m.p2 : m.p1;
  const semis = ko.filter(m => m.round === R - 1).map(loser);
  return [fin.winner, loser(fin), ...semis];
}

function feeHtml(t, members, matches, me, isOwner) {
  const { paid, pot, rows } = prizeTable(t, members);
  const mine = members.find(x => x.player_id === me);
  const link = t.paypal ? `https://www.paypal.com/paypalme/${encodeURIComponent(t.paypal)}/${(+t.entry_fee).toFixed(2)}EUR` : null;
  const places = placements(matches);
  return `<div class="card" style="border-left:4px solid var(--gold)"><div class="row between"><h2 class="mb0">Startgeld ${money(t.entry_fee)}</h2>
      <span class="muted">${paid} bezahlt · Topf <b style="color:var(--gold)">${money(pot)}</b></span></div>
    ${mine && !mine.paid && t.status === 'signup' ? `<p>Deine Anmeldung ist erst gültig, wenn das Startgeld bezahlt ist.</p>${link ? `<a class="btn primary" href="${link}" target="_blank" rel="noopener">Mit PayPal ${money(t.entry_fee)} bezahlen</a>` : ''}
      <p class="muted"><small>Bitte als Verwendungszweck „${esc(t.name)} – ${esc(pname(me))}“ angeben. Der Veranstalter bestätigt die Zahlung hier auf der Seite.</small></p>` : ''}
    ${mine && mine.paid ? '<p><span class="badge green">✔ bezahlt</span> Du bist dabei.</p>' : ''}
    ${rows.length ? `<h3>Preisgeld</h3><table><tbody>${rows.map(r => `<tr><td>${r.place}. Platz${r.place >= 3 ? ' (Halbfinale)' : ''}</td><td>${places[r.place - 1] ? esc(pname(places[r.place - 1])) : ''}</td>
      <td class="num"><b>${money(r.amount)}</b>${t.prize_mode === 'percent' ? ` <small class="muted">(${r.value} %)</small>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}
  </div>`;
}

function signupHtml(ids, isOwner, feeMembers = null) {
  const paidOf = pid => feeMembers ? (feeMembers.find(x => x.player_id === pid)?.paid) : null;
  return `<div class="card"><h2>Teilnehmer (${ids.length})</h2>
    ${ids.length ? `<div class="row">${ids.map(pid => `<span class="badge ${paidOf(pid) === true ? 'green' : ''}">${esc(pname(pid))}${feeMembers ? (paidOf(pid) ? ' ✔' : ' · offen') : ''}
      ${isOwner && feeMembers ? ` <a href="javascript:void 0" data-paid="${pid}" title="bezahlt umschalten">€</a>` : ''}${isOwner ? ` <a href="javascript:void 0" data-rm="${pid}" title="entfernen">✕</a>` : ''}</span>`).join('')}</div>` : '<div class="empty">Noch keine Anmeldungen.</div>'}
    ${isOwner && feeMembers ? '<p class="muted"><small>Tippe auf € bei einem Spieler, um die Zahlung zu bestätigen. Beim Start werden nur bezahlte Spieler ausgelost.</small></p>' : ''}
    ${isOwner ? `<div class="row" style="margin-top:12px"><select id="addp" style="max-width:260px"><option value="">Spieler hinzufügen …</option>${[...players.values()].filter(p => !ids.includes(p.id) && fitsFormat(p, t.format)).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>` : ''}</div>`;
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
