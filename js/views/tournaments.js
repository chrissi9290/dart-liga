import { db, auth, pname, players, isLan } from '../store.js';
import { certificatesHtml, mountCertificates } from '../certificates.js';
import { esc, $, $$, toast, fail, openModal, confirmBox, choose, fmtDateLong, badge, matchCard, isoDate, autoRefresh } from '../ui.js';
import { startTournament, startKOFromGroups, standings, groupsOf, roundName, fitsFormat, FORMAT_LABEL, myTeamsFor, rulesOf, koModeFor, standingsOpts, qualifiers, TIEBREAK_LABEL, KO_ROUND_KEYS } from '../competition.js';
import { aggregate } from '../statsagg.js';
import { banGuard } from '../sanctions.js';
import { modeText, gameModeFields, readGameMode, tableHtml } from './leagues.js';
import { CONFIG } from '../config.js';
// Startgeld nur, wenn die Seite nicht auf „kostenlos“ steht
const feeOf = t => CONFIG.kostenlos ? 0 : +t.entry_fee || 0;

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
        <div class="row"><span class="badge">${n}${t.max_players ? ' / ' + t.max_players : ''} Teilnehmer</span>${feeOf(t) > 0 ? `<span class="badge gold">Startgeld ${money(t.entry_fee)}</span>` : '<span class="badge green">kostenlos</span>'}${t.winner ? `<span class="badge gold">🏆 ${esc(pname(t.winner))}</span>` : ''}</div></a>`;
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
    ${isLan ? '<input type="hidden" name="format" value="single">' : `<div class="fields" style="margin-top:12px"><div><label>Teilnehmer</label><select name="format"><option value="single">Einzel</option><option value="double">Doppel (2er-Teams)</option></select></div></div>`}
    ${rulesFields({ mode: 'groups_ko' })}
    <div class="field"><label>Beschreibung / Ort / Regeln</label><textarea name="desc" rows="2"></textarea></div>
    ${CONFIG.kostenlos ? '' : `<details style="margin-bottom:12px"><summary>Startgeld & Preisgeld</summary>
      <div class="fields" style="margin-top:10px"><div><label>Startgeld in € (0 = kostenlos)</label><input type="number" name="fee" min="0" step="0.5" value="0"></div>
        <div><label>Dein PayPal.me-Name</label><input name="paypal" placeholder="z. B. chrissi9290"></div>
        <div><label>Ausschüttung</label><select name="prize_mode"><option value="percent">in % vom Topf</option><option value="fixed">feste Beträge in €</option></select></div></div>
      <div class="fields" style="margin-top:10px">${['1. Platz', '2. Platz', '3. Platz', '4. Platz'].map((l, i) => `<div><label>${l}</label><input type="number" name="prize${i}" min="0" step="0.5" value="${[50, 30, 10, 10][i]}"></div>`).join('')}</div>
      <p class="muted"><small>Bei Prozent: Anteil vom Topf (Startgeld × bezahlte Teilnehmer). Was nicht ausgeschüttet wird, bleibt beim Veranstalter. Platz 3 und 4: aus dem Spiel um Platz 3, sonst die beiden Halbfinal-Verlierer.</small></p>
    </details>`}
    ${isLan ? '' : '<label class="row" style="color:var(--text)"><input type="checkbox" name="join" checked> Ich spiele selbst mit</label>'}
    <div class="row" style="margin-top:14px"><button class="btn primary">Turnier anlegen</button><button type="button" class="btn ghost" data-close>Abbrechen</button></div></form>`,
  (box, close) => {
    bindRules(box);
    $('#ft', box).onsubmit = async ev => {
      ev.preventDefault(); const f = ev.target;
      try {
        const t = await db.insert('tournaments', { name: f.name.value.trim(), date: f.date.value, start_time: f.start_time.value, ...readRules(f),
          max_players: f.max.value ? +f.max.value : null,
          description: f.desc.value.trim(), owner_id: auth.user.id, status: 'signup', ...(f.format.value !== 'single' ? { format: f.format.value } : {}),
          ...(f.fee ? { entry_fee: +f.fee.value || 0, paypal: f.paypal.value.trim().replace(/^.*paypal\.me\//i, '') || null, prize_mode: f.prize_mode.value,
            prizes: [0, 1, 2, 3].map(i => +f[`prize${i}`].value || 0) } : { entry_fee: 0 }) });
        if (f.fee && +f.fee.value > 0 && !f.paypal.value.trim()) { toast('Bitte deinen PayPal.me-Namen eintragen', true); return; }
        if (f.join?.checked) await db.insert('tournament_members', { tournament_id: t.id, player_id: auth.user.id, paid: !!f.fee && +f.fee.value > 0 });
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
    const me = isLan ? null : auth.user?.id, isOwner = auth.isAdmin, teamFmt = (t.format || 'single') !== 'single';
    const myEntries = me ? ids.filter(x => x === me || (teamFmt && players.get(x)?.members?.includes(me))) : [];
    const joined = myEntries.length > 0;
    const teamsFree = teamFmt && me ? myTeamsFor(me, t.format).filter(x => !ids.includes(x.id)) : [];
    const groupM = matches.filter(m => m.stage === 'group'), koM = matches.filter(m => m.stage === 'ko' || m.stage === 'ko3');
    const groupsDone = groupM.length && groupM.every(m => m.status === 'done');
    const full = t.max_players && ids.length >= t.max_players;
    const statRows = (await db.list('player_stats')).filter(r => matches.some(m => m.id === r.match_id));
    const agg = new Map(aggregate(statRows).map(a => [a.id, a]));
    const avgMap = new Map([...agg].map(([k, a]) => [k, a.avg]));
    const G = rulesOf(t).groups;

    main.innerHTML = `<div class="pagehead"><div><h1>${esc(t.name)}</h1>
      <div class="muted">${fmtDateLong(t.date)}${t.start_time ? `, ab ${esc(t.start_time)} Uhr` : ''} · ${teamFmt ? `<b style="color:var(--gold)">${FORMAT_LABEL[t.format]}</b> · ` : ''}${MODE[t.mode]} · ${esc(modeText(t.mode === 'ko' ? rulesOf(t).ko.mode : G.mode))}</div></div>
      <div class="row">${badge(t.status)}
        ${t.status === 'signup' && !me && !isLan ? '<a class="btn primary" href="#/login">Zum Anmelden einloggen</a>' : ''}
        ${t.status === 'signup' && me ? (joined ? `<button class="btn" id="leave">${teamFmt ? `${esc(pname(myEntries[0]))} abmelden` : 'Abmelden'}</button>` : full ? '<span class="badge red">voll</span>'
          : teamFmt ? (teamsFree.length ? '<button class="btn primary" id="join">Team anmelden</button>' : '<a class="btn primary" href="#/teams">Doppel gründen</a>') : '<button class="btn primary" id="join">Anmelden</button>') : ''}
        ${isOwner && t.status === 'signup' ? '<button class="btn primary" id="startt">Turnier starten</button>' : ''}
        ${isOwner && t.status === 'running' && t.mode === 'groups_ko' && groupsDone && !koM.length ? '<button class="btn primary" id="startko">KO-Runde starten</button>' : ''}
        ${isOwner && t.status !== 'done' ? '<button class="btn" id="rulest">⚙ Regeln</button>' : ''}
        ${isOwner && t.status !== 'done' ? `<a class="btn" href="#/vorort/${t.id}">📺 Vor-Ort-Leitstand</a>` : ''}
        ${isOwner ? '<button class="btn ghost" id="delt" title="Turnier löschen">🗑</button>' : ''}</div></div>
      ${t.description ? `<p>${esc(t.description)}</p>` : ''}
      ${rulesSummary(t)}
      ${t.winner ? `<div class="hero" style="text-align:center"><div style="font-size:3rem">🏆</div><h1>${esc(pname(t.winner))}</h1><p class="muted mb0">gewinnt ${esc(t.name)}</p></div>` : ''}
      ${t.status === 'done' ? certificatesHtml() : ''}
      ${feeOf(t) > 0 ? feeHtml(t, members, matches, me, isOwner) : ''}
      ${t.status === 'signup' ? signupHtml(t, ids, isOwner, feeOf(t) > 0 ? members : null) : ''}
      ${koM.length ? `<h2>KO-Runde</h2><div class="card">${bracketHtml(koM)}</div>` : ''}
      ${groupM.length ? `<h2>Gruppenphase ${groupsDone ? '<span class="badge green">abgeschlossen</span>' : ''}</h2>${groupsHtml(t, groupM, agg, avgMap, me)}` : ''}`;

    if (t.status === 'done') mountCertificates('tournament', t.id);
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
      if (feeOf(t) > 0) {
        startIds = members.filter(x => x.paid).map(x => x.player_id);
        const unpaid = ids.length - startIds.length;
        if (unpaid && !await confirmBox(`${unpaid} Spieler haben noch nicht bezahlt und werden nicht ausgelost. Trotzdem starten?`)) return;
      }
      if (startIds.length < 2) return toast('Mindestens 2 (bezahlte) Teilnehmer nötig', true);
      if (!await confirmBox(`Turnier mit ${startIds.length} Spielern starten? ${t.mode === 'ko' ? 'Der KO-Baum wird ausgelost.' : 'Die Gruppen werden ausgelost.'}`)) return;
      await startTournament(t, startIds); toast('Los geht’s!');
    });
    on('#startko', async () => { await startKOFromGroups(t, matches, avgMap); toast('KO-Runde ausgelost'); });
    on('#rulest', async () => editRulesDialog(t, matches));
    on('#delt', async () => {
      if (!await confirmBox('Turnier mit allen Spielen löschen?')) return;
      await db.remove('matches', { tournament_id: id }); await db.remove('tournament_members', { tournament_id: id }); await db.remove('tournaments', id);
      location.hash = '#/turniere';
    });
    $$('[data-rm]').forEach(b => b.onclick = () => db.remove('tournament_members', { tournament_id: id, player_id: b.dataset.rm }).catch(fail));
    const fb = $('#fbulk'); if (fb) fb.onsubmit = async e => {
      e.preventDefault();
      try {
        const { addPlayers } = await import('./offline.js');
        const list = (await addPlayers(e.target.bulk.value)).filter(p => !ids.includes(p.id) && fitsFormat(p, t.format));
        const room = t.max_players ? Math.max(0, t.max_players - ids.length) : list.length;
        if (list.length) await db.insert('tournament_members', list.slice(0, room).map(p => ({ tournament_id: id, player_id: p.id })));
        toast(list.length > room ? `${room} eingetragen – Turnier ist voll` : `${list.length} Spieler eingetragen`);
      } catch (err) { fail(err); }
    };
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
  const third = matches.find(m => m.stage === 'ko3');
  if (third) return [fin.winner, loser(fin), ...(third.status === 'done' ? [third.winner, loser(third)] : [])];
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
    ${rows.length ? `<h3>Preisgeld</h3><table><tbody>${rows.map(r => `<tr><td>${r.place}. Platz${r.place >= 3 && !rulesOf(t).ko.third ? ' (Halbfinale)' : ''}</td><td>${places[r.place - 1] ? esc(pname(places[r.place - 1])) : ''}</td>
      <td class="num"><b>${money(r.amount)}</b>${t.prize_mode === 'percent' ? ` <small class="muted">(${r.value} %)</small>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}
  </div>`;
}

function signupHtml(t, ids, isOwner, feeMembers = null) {
  const paidOf = pid => feeMembers ? (feeMembers.find(x => x.player_id === pid)?.paid) : null;
  return `<div class="card"><h2>Teilnehmer (${ids.length})</h2>
    ${ids.length ? `<div class="row">${ids.map(pid => `<span class="badge ${paidOf(pid) === true ? 'green' : ''}">${esc(pname(pid))}${feeMembers ? (paidOf(pid) ? ' ✔' : ' · offen') : ''}
      ${isOwner && feeMembers ? ` <a href="javascript:void 0" data-paid="${pid}" title="bezahlt umschalten">€</a>` : ''}${isOwner ? ` <a href="javascript:void 0" data-rm="${pid}" title="entfernen">✕</a>` : ''}</span>`).join('')}</div>` : '<div class="empty">Noch keine Anmeldungen.</div>'}
    ${isOwner && feeMembers ? '<p class="muted"><small>Tippe auf € bei einem Spieler, um die Zahlung zu bestätigen. Beim Start werden nur bezahlte Spieler ausgelost.</small></p>' : ''}
    ${isOwner && isLan ? `<form id="fbulk" style="margin-top:12px"><div class="field"><label for="bulk">Spieler eintragen – ein Name pro Zeile (neue werden angelegt, bekannte übernommen)</label><textarea id="bulk" name="bulk" rows="4"></textarea></div><button class="btn primary small">Eintragen</button></form>` : ''}
    ${isOwner ? `<div class="row" style="margin-top:12px"><select id="addp" style="max-width:260px"><option value="">Spieler hinzufügen …</option>${[...players.values()].filter(p => !ids.includes(p.id) && fitsFormat(p, t.format)).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>` : ''}</div>`;
}

function groupsHtml(t, groupM, agg, avgMap, me) {
  const letters = 'ABCDEFGHIJKLMNOP', G = rulesOf(t).groups, opts = standingsOpts(t, avgMap);
  const { lucky } = qualifiers(t, groupM, avgMap);
  const done = groupM.every(m => m.status === 'done');
  return `${G.lucky ? `<p class="muted">Grün markiert: direkt weiter. Dazu die ${G.lucky} besten Gruppen-${G.advance + 1}.${done && lucky.size ? ` Weiter als Lucky Loser: <b>${[...lucky].map(id => esc(pname(id))).join(', ')}</b>` : ''}</p>` : ''}
  <div class="grid c2">${groupsOf(groupM).map(g => {
    const gm = groupM.filter(m => m.group_no === g.no).sort((a, b) => a.round - b.round);
    return `<div><h3>Gruppe ${letters[g.no - 1] || g.no}</h3>${tableHtml(standings(gm, g.members, opts), agg, me, G.advance)}
      <details class="card"><summary>Spiele (${gm.filter(m => m.status === 'done').length}/${gm.length})</summary><div style="margin-top:10px">${gm.map(m => matchCard(m)).join('')}</div></details></div>`;
  }).join('')}</div>`;
}

export function bracketHtml(all) {
  const koM = all.filter(m => m.stage !== 'ko3'), third = all.find(m => m.stage === 'ko3');
  const rounds = Math.max(...koM.map(m => m.round));
  let html = '<div class="bracket">';
  for (let r = 1; r <= rounds; r++) {
    const ms = koM.filter(m => m.round === r).sort((a, b) => a.slot - b.slot);
    if (r === rounds && third) ms.push(third);
    html += `<div class="round"><h4>${roundName(r, rounds)}</h4>${ms.map(m => {
      const lab = m.stage === 'ko3' ? '<div class="b3">Spiel um Platz 3</div>' : '';
      const p = (pid, legs, isWin) => `<div class="bp ${isWin ? 'win' : ''}"><span>${pid ? esc(pname(pid)) : (r === 1 ? '<i class="muted">Freilos</i>' : '<i class="muted">wartet …</i>')}</span><span class="s">${m.status === 'done' && !m.bye ? legs : m.status === 'live' ? legs : ''}</span></div>`;
      return `${lab}<div class="bmatch ${m.status === 'live' ? 'live' : ''}" data-m="${m.id}">${p(m.p1, m.legs1, m.status === 'done' && m.winner === m.p1 && m.p1)}${p(m.p2, m.legs2, m.status === 'done' && m.winner === m.p2 && m.p2)}</div>`;
    }).join('')}</div>`;
  }
  return html + '</div>';
}

/* ---------------- Turnier-Regeln: Formular, Anzeige, Bearbeiten ---------------- */
const SEED_G = { random: 'zufällig ausgelost', ranked: 'nach Setzliste (Order of Merit, dann Average) – Starke in verschiedene Gruppen' };
const SEED_KO_G = { cross: 'Kreuz: Gruppensieger gegen Zweite anderer Gruppen', ranked: 'nach Gruppenergebnis gesetzt (Bester gegen Schwächsten)', random: 'frei ausgelost' };
const SEED_KO = { random: 'zufällig ausgelost', ranked: 'nach Setzliste (Order of Merit, dann Average)' };
const opt = (obj, cur) => Object.entries(obj).map(([v, t]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(t)}</option>`).join('');
const legsOpt = (cur, none = 'wie Grundeinstellung') => `<option value="">${none}</option>` + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(v => `<option value="${v}" ${+cur === v ? 'selected' : ''}>First to ${v} (Best of ${v * 2 - 1})</option>`).join('');
const setsOpt = cur => `<option value="">ohne Sets</option>` + [2, 3, 4, 5, 6, 7].map(v => `<option value="${v}" ${+cur === v ? 'selected' : ''}>First to ${v} Sets</option>`).join('');

export function rulesFields(t = {}) {
  const R = rulesOf(t), G = R.groups, K = R.ko, mode = t.mode || 'groups_ko', tb = [...G.tiebreak, '', '', ''].slice(0, 4);
  return `<div class="rules-form">
    <div class="fields" style="margin-top:12px"><div><label>Ablauf</label><select name="mode"><option value="groups_ko" ${mode === 'groups_ko' ? 'selected' : ''}>Gruppenphase, danach KO</option><option value="ko" ${mode === 'ko' ? 'selected' : ''}>Nur KO</option></select></div></div>
    <fieldset class="rulebox grp ${mode === 'ko' ? 'hidden' : ''}"><legend>Gruppenphase</legend>
      <div class="fields">
        <div><label>Gruppen bilden nach</label><select name="g_by"><option value="size" ${G.by === 'size' ? 'selected' : ''}>Spieler je Gruppe</option><option value="count" ${G.by === 'count' ? 'selected' : ''}>Anzahl Gruppen</option></select></div>
        <div class="gby-size ${G.by === 'count' ? 'hidden' : ''}"><label>Spieler je Gruppe (ca.)</label><select name="g_size">${[3, 4, 5, 6, 7, 8].map(v => `<option ${v === G.size ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="gby-count ${G.by === 'count' ? '' : 'hidden'}"><label>Anzahl Gruppen</label><select name="g_count">${[1, 2, 3, 4, 6, 8, 12, 16].map(v => `<option ${v === G.count ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div><label>Einteilung</label><select name="g_seeding">${opt(SEED_G, G.seeding)}</select></div>
        <div><label>Spiele in der Gruppe</label><select name="g_double"><option value="0">jeder gegen jeden einmal</option><option value="1" ${G.double ? 'selected' : ''}>Hin- und Rückspiel</option></select></div></div>
      <h4>Spielmodus Gruppe</h4>${gameModeFields(G.mode, 'g_')}
      <h4>Wertung</h4>
      <div class="fields">
        <div><label>Punkte für einen Sieg</label><input type="number" name="g_pwin" min="1" max="5" value="${G.points.win}"></div>
        <div><label>Punkte für eine Niederlage</label><input type="number" name="g_ploss" min="0" max="2" value="${G.points.loss}"></div></div>
      <div class="fields" style="margin-top:8px">${tb.map((k, i) => `<div><label>Bei Punktgleichheit ${i + 1}.</label><select name="g_tb${i}"><option value="">–</option>${opt(TIEBREAK_LABEL, k)}</select></div>`).join('')}</div>
      <div class="fields" style="margin-top:8px">
        <div><label>Weiter je Gruppe</label><select name="g_advance">${[1, 2, 3, 4].map(v => `<option ${v === G.advance ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div><label>Zusätzlich die besten Nächstplatzierten</label><select name="g_lucky">${[0, 1, 2, 3, 4, 6, 8].map(v => `<option value="${v}" ${v === G.lucky ? 'selected' : ''}>${v ? `${v} Lucky Loser` : 'keine'}</option>`).join('')}</select></div></div>
      <p class="muted"><small>Lucky Loser: Von den Gruppen-Nächstplatzierten kommen die besten weiter – verglichen nach Punkten und Legs je Spiel, damit unterschiedlich große Gruppen fair bleiben.</small></p>
    </fieldset>
    <fieldset class="rulebox"><legend>KO-Phase</legend>
      <div class="fields"><div><label>Setzung</label><select name="k_seeding" class="seed-g ${mode === 'ko' ? 'hidden' : ''}">${opt(SEED_KO_G, mode === 'ko' ? 'cross' : K.seeding)}</select>
        <select name="k_seeding_ko" class="seed-ko ${mode === 'ko' ? '' : 'hidden'}">${opt(SEED_KO, mode === 'ko' ? K.seeding : 'random')}</select></div>
        <div><label>Spiel um Platz 3</label><select name="k_third"><option value="0">nein – zwei 3. Plätze</option><option value="1" ${K.third ? 'selected' : ''}>ja</option></select></div></div>
      <p class="muted"><small>Fehlen Spieler zur vollen Baumgröße, bekommen die Bestgesetzten Freilose. Spieler aus derselben Gruppe treffen in der ersten Runde nicht aufeinander, wenn es sich vermeiden lässt.</small></p>
      <h4>Spielmodus KO (Grundeinstellung)</h4>${gameModeFields(K.mode, 'k_')}
      <h4>Je Runde anders</h4>
      <div class="tablewrap"><table class="roundtab"><tbody>${KO_ROUND_KEYS.map(([k, l]) => `<tr><td>${l}</td>
        <td><select name="kr_${k}_legs">${legsOpt(K.rounds[k]?.legs)}</select></td>
        <td class="x01r"><select name="kr_${k}_sets">${setsOpt(K.rounds[k]?.sets)}</select></td></tr>`).join('')}</tbody></table></div>
      <p class="muted"><small>Bei Sets gilt „First to …“ links für die Legs je Satz. Beispiel wie bei großen Profi-Turnieren: Viertelfinale First to 3 Sets, Finale First to 4 Sets, jeweils mit First to 3 Legs.</small></p>
    </fieldset></div>`;
}

export function bindRules(box) {
  const f = box.querySelector('form'), el = n => f.elements[n];
  const sync = () => {
    const ko = el('mode').value === 'ko';
    box.querySelector('.grp')?.classList.toggle('hidden', ko);
    box.querySelector('.seed-g')?.classList.toggle('hidden', ko); box.querySelector('.seed-ko')?.classList.toggle('hidden', !ko);
    box.querySelector('.gby-size')?.classList.toggle('hidden', el('g_by').value !== 'size');
    box.querySelector('.gby-count')?.classList.toggle('hidden', el('g_by').value !== 'count');
    box.querySelectorAll('.x01r').forEach(x => x.classList.toggle('hidden', el('k_type').value !== 'x01'));
  };
  ['mode', 'g_by', 'k_type'].forEach(n => el(n)?.addEventListener('change', sync)); sync();
}

export function readRules(f) {
  const v = n => f.elements[n]?.value;
  const mode = v('mode'), gmode = readGameMode(f, 'g_'), kmode = readGameMode(f, 'k_');
  const tiebreak = [0, 1, 2, 3].map(i => v(`g_tb${i}`)).filter((k, i, a) => k && a.indexOf(k) === i);
  const rounds = {};
  for (const [k] of KO_ROUND_KEYS) { const legs = +v(`kr_${k}_legs`), sets = +v(`kr_${k}_sets`); if (legs) rounds[k] = { legs, ...(sets && kmode.type !== 'cricket' && kmode.type !== 'cutthroat' ? { sets } : {}) }; }
  const groups = { by: v('g_by'), size: +v('g_size'), count: +v('g_count'), seeding: v('g_seeding'), double: v('g_double') === '1',
    points: { win: Math.max(1, +v('g_pwin') || 2), loss: Math.max(0, +v('g_ploss') || 0) }, tiebreak, advance: +v('g_advance'), lucky: +v('g_lucky'), mode: gmode };
  const ko = { seeding: mode === 'ko' ? v('k_seeding_ko') : v('k_seeding'), third: v('k_third') === '1', mode: kmode, rounds };
  // alte Spalten mitpflegen (Listen, Datenbank-Funktionen)
  return { mode, group_size: groups.size, advance: groups.advance, game_mode: mode === 'ko' ? kmode : gmode, rules: { groups, ko } };
}

// Für Spieler: so wird gespielt
export function rulesSummary(t) {
  const R = rulesOf(t), G = R.groups, K = R.ko, rows = [];
  if (t.mode !== 'ko') {
    rows.push(['Gruppen', `${G.by === 'count' ? `${G.count} Gruppen` : `Gruppen mit etwa ${G.size} Spielern`}, ${G.seeding === 'ranked' ? 'nach Setzliste eingeteilt' : 'ausgelost'}, ${G.double ? 'Hin- und Rückspiel' : 'jeder gegen jeden'}`]);
    rows.push(['Spielmodus Gruppe', modeText(G.mode)]);
    rows.push(['Wertung', `Sieg ${G.points.win} Punkte, Niederlage ${G.points.loss}. Bei Gleichstand: ${G.tiebreak.map(k => TIEBREAK_LABEL[k]).join(', ')}`]);
    rows.push(['Weiter', `die ersten ${G.advance} jeder Gruppe${G.lucky ? ` und die ${G.lucky} besten Gruppen-${G.advance + 1}.` : ''}`]);
  }
  rows.push(['KO-Setzung', (t.mode === 'ko' ? SEED_KO : SEED_KO_G)[K.seeding] || '']);
  const special = KO_ROUND_KEYS.filter(([k]) => K.rounds[k]?.legs && (k !== 'third' || K.third));
  rows.push(['Spielmodus KO', modeText(K.mode) + (special.length ? '; ' + special.map(([k, l]) => `${l}: ${modeText({ ...K.mode, legs: K.rounds[k].legs, sets: K.rounds[k].sets || 0 }).split(' · ').slice(-1)[0]}`).join('; ') : '')]);
  rows.push(['Platz 3', K.third ? 'wird ausgespielt' : 'zwei dritte Plätze']);
  return `<details class="card rules-sum" ${t.status === 'signup' ? 'open' : ''}><summary><b>So wird gespielt</b></summary>
    <table style="margin-top:8px"><tbody>${rows.map(([a, b]) => `<tr><td class="muted" style="white-space:nowrap;vertical-align:top">${a}</td><td>${esc(b)}</td></tr>`).join('')}</tbody></table></details>`;
}

export function editRulesDialog(t, matches) {
  const running = t.status !== 'signup';
  openModal(`<h2>Regeln: ${esc(t.name)}</h2>
    ${running ? '<p class="muted">Das Turnier läuft schon. Ablauf und Gruppen bleiben, geänderte Spielmodi gelten für alle Spiele, die noch nicht begonnen haben. KO-Einstellungen gelten voll, solange die KO-Runde noch nicht ausgelost ist.</p>' : ''}
    <form id="frules">${rulesFields(t)}
    <div class="row" style="margin-top:14px"><button class="btn primary">Speichern</button><button type="button" class="btn ghost" data-close>Abbrechen</button></div></form>`,
  (box, close) => {
    bindRules(box);
    if (running) box.querySelector('select[name=mode]').disabled = true;
    $('#frules', box).onsubmit = async ev => {
      ev.preventDefault();
      try {
        const patch = readRules(ev.target);
        if (running) { patch.mode = t.mode; patch.game_mode = t.mode === 'ko' ? patch.rules.ko.mode : patch.rules.groups.mode; }
        const nt = await db.update('tournaments', t.id, patch);
        let n = 0;
        if (running) {
          const total = Math.max(0, ...matches.filter(m => m.stage === 'ko').map(m => m.round));
          for (const m of matches.filter(m => m.status === 'open' && !m.live_state && !m.bye)) {
            const gm = m.stage === 'group' ? nt.rules.groups.mode : m.stage === 'ko3' ? koModeFor(nt, total, total, true) : koModeFor(nt, m.round, total);
            if (JSON.stringify(gm) !== JSON.stringify(m.game_mode)) { await db.update('matches', m.id, { game_mode: gm }); n++; }
          }
        }
        toast(n ? `Regeln gespeichert – ${n} offene Spiele angepasst` : 'Regeln gespeichert'); close();
      } catch (e) { fail(e); }
    };
  });
}
