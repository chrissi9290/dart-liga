import { db, auth, pname } from '../store.js';
import { esc, $, $$, toast, fail, openModal, fmtDT, fmtDateLong, badge, toLocalInput, num, autoRefresh, confirmBox } from '../ui.js';
import { recordResult, legsToWinFor, roundName } from '../competition.js';
import { modeText } from './leagues.js';
import { stars, starInput, bindStarInputs } from '../social.js';
import { checkinInfo, checkIn, resolveNoShow, proposeResult, canConfirm, confirmResult, disputeResult, withdrawResult, declineMatch, canAppeal, appeal, decideAppeal, resetMatch, GRACE_MIN } from '../fairplay.js';

export async function render(main, id) {
  let chatDraft = '';
  const draw = async () => {
    const m = await db.get('matches', id);
    if (!m) { main.innerHTML = '<div class="card">Spiel nicht gefunden.</div>'; return; }
    const parent = m.league_id ? await db.get('leagues', m.league_id) : m.tournament_id ? await db.get('tournaments', m.tournament_id) : null;
    const [proposals, messages, stats, ratings] = await Promise.all([
      db.list('proposals', { match_id: id }), db.list('messages', { match_id: id }), db.list('player_stats', { match_id: id }),
      db.list('ratings', { match_id: id }).catch(() => [])]);
    const me = auth.user?.id;
    const isPlayer = me && (m.p1 === me || m.p2 === me);
    const canEdit = isPlayer || auth.isAdmin || (me && m.created_by === me);
    const gm = legsToWinFor(parent || m);
    const ready = m.p1 && m.p2;
    let ctx = 'Freundschaftsspiel';
    if (m.league_id) ctx = `<a href="#/liga/${m.league_id}">${esc(parent?.name || 'Liga')}</a> · ${m.matchday}. Spieltag`;
    if (m.tournament_id) {
      const ko = m.stage === 'ko';
      let rn = '';
      if (ko) { const all = await db.list('matches', { tournament_id: m.tournament_id }); rn = roundName(m.round, Math.max(...all.filter(x => x.stage === 'ko').map(x => x.round))); }
      ctx = `<a href="#/turnier/${m.tournament_id}">${esc(parent?.name || 'Turnier')}</a> · ${ko ? rn : `Gruppe ${'ABCDEFGHIJKLMNOP'[m.group_no - 1]}`}`;
    }
    proposals.sort((a, b) => new Date(a.proposed_at) - new Date(b.proposed_at));
    messages.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

    main.innerHTML = `<div class="muted" style="margin-bottom:6px">${ctx}</div>
    <div class="card" style="text-align:center">
      <div class="row" style="justify-content:center;gap:24px;font-size:1.4rem;font-weight:800">
        <a href="#/statistik/${m.p1}" style="color:${m.winner && m.winner === m.p1 ? '#8fe0b2' : 'inherit'}">${esc(pname(m.p1))}</a>
        <span style="font-family:var(--mono);font-size:2rem">${m.status === 'done' || m.status === 'live' ? `${m.legs1} : ${m.legs2}` : 'vs'}</span>
        <a href="#/statistik/${m.p2}" style="color:${m.winner && m.winner === m.p2 ? '#8fe0b2' : 'inherit'}">${esc(pname(m.p2))}</a></div>
      <div class="row" style="justify-content:center;margin-top:8px">${badge(m.status)}<span class="muted">${esc(modeText({ start: gm.start, legs: gm.legsToWin, out: gm.out }))}</span></div>
      <p class="muted">${m.scheduled_at ? `Termin: <b style="color:var(--text)">${fmtDT(m.scheduled_at)}</b>` : 'Noch kein Termin'}${m.deadline ? ` · spätestens bis ${fmtDateLong(m.deadline)}` : ''}
        ${m.scheduled_at && m.status === 'scheduled' && canEdit ? ' <button class="btn small danger" id="cancelterm">Termin absagen</button>' : ''}</p>
      ${m.bye ? '<p>Freilos – kampflos weiter.</p>' : ''}
      <div class="row" style="justify-content:center">
        ${ready && m.status !== 'done' && canEdit ? `<a class="btn primary" href="#/live/${id}">🎯 Spiel starten (Autodarts)</a>${m.pending_result ? '' : `<button class="btn" id="manual">${auth.isAdmin ? 'Ergebnis eintragen' : 'Ergebnis melden'}</button>`}` : ''}
        ${ready && m.status !== 'done' && m.status !== 'live' && isPlayer && m.kind !== 'friendly' ? '<button class="btn ghost danger" id="decline">Spiel abgeben</button>' : ''}
        ${m.status === 'live' && !canEdit ? `<a class="btn primary" href="#/live/${id}">Live zuschauen</a>` : ''}
        ${m.status === 'done' && !m.bye && (auth.isAdmin || (m.kind === 'friendly' && isPlayer)) ? '<button class="btn ghost small" id="reset">Ergebnis zurücksetzen</button>' : ''}
      </div></div>
    ${fairPlayHtml(m, me, isPlayer)}

    ${stats.length ? statsCompare(m, stats) : ''}
    ${m.status === 'done' && !m.bye && isPlayer ? ratingHtml(m, ratings, me) : ''}

    ${m.status !== 'done' && ready ? `<div class="grid c2">
      <div class="card"><h2>Termin absprechen</h2>
        ${proposals.length ? `<ul class="list">${proposals.map(p => `<li>
          <div><b>${fmtDT(p.proposed_at)}</b><br><small class="muted">vorgeschlagen von ${esc(pname(p.proposer))}</small></div><span class="spacer"></span>
          ${p.status === 'accepted' ? '<span class="badge green">angenommen</span>' : p.status === 'declined' ? '<span class="badge red">abgelehnt</span>' : p.status === 'cancelled' ? '<span class="badge red">abgesagt</span>'
          : (isPlayer && p.proposer !== me ? `<button class="btn small primary" data-acc="${p.id}">Annehmen</button><button class="btn small" data-dec="${p.id}">Ablehnen</button>` : '<span class="badge">wartet auf Antwort</span>')}
          ${p.proposer === me && p.status === 'open' ? `<button class="btn small ghost" data-del="${p.id}">✕</button>` : ''}</li>`).join('')}</ul>` : '<p class="muted">Noch keine Vorschläge.</p>'}
        ${isPlayer ? `<form id="fprop" class="row" style="margin-top:10px"><input type="datetime-local" name="dt" required style="flex:1;min-width:200px" value="${toLocalInput(defaultSlot())}"><button class="btn primary">Vorschlagen</button></form>` : ''}
      </div>
      <div class="card"><h2>Nachrichten</h2>
        <div class="chat" id="chat">${messages.map(x => `<div class="msg ${x.author === me ? 'mine' : ''}"><div class="who">${esc(pname(x.author))} · ${fmtDT(x.created_at)}</div>${esc(x.text)}</div>`).join('') || '<p class="muted">Noch keine Nachrichten.</p>'}</div>
        ${me ? `<form id="fmsg" class="row" style="margin-top:8px"><input name="t" placeholder="Nachricht …" maxlength="500" style="flex:1" value="${esc(chatDraft)}"><button class="btn">Senden</button></form>` : ''}
      </div></div>` : ''}`;

    const chat = $('#chat'); if (chat) chat.scrollTop = chat.scrollHeight;
    const fp = $('#fprop'); if (fp) fp.onsubmit = async e => {
      e.preventDefault(); const d = new Date(e.target.dt.value);
      if (d < new Date()) return toast('Der Termin liegt in der Vergangenheit', true);
      try { await db.insert('proposals', { match_id: id, proposer: me, proposed_at: d.toISOString(), status: 'open' }); toast('Vorschlag gesendet'); } catch (err) { fail(err); }
    };
    $$('[data-acc]').forEach(b => b.onclick = async () => {
      try {
        const p = proposals.find(x => x.id === b.dataset.acc);
        await db.update('proposals', p.id, { status: 'accepted' });
        for (const o of proposals.filter(x => x.id !== p.id && x.status === 'open')) await db.update('proposals', o.id, { status: 'declined' });
        await db.update('matches', id, { scheduled_at: p.proposed_at, status: m.status === 'live' ? 'live' : 'scheduled' });
        await db.insert('messages', { match_id: id, author: me, text: `✅ Termin bestätigt: ${fmtDT(p.proposed_at)}` });
        toast('Termin steht – er erscheint jetzt im Kalender');
      } catch (e) { fail(e); }
    });
    $$('[data-dec]').forEach(b => b.onclick = () => db.update('proposals', b.dataset.dec, { status: 'declined' }).catch(fail));
    $$('[data-del]').forEach(b => b.onclick = () => db.remove('proposals', b.dataset.del).catch(fail));
    const fm = $('#fmsg'); if (fm) {
      fm.t.oninput = () => chatDraft = fm.t.value;
      fm.onsubmit = async e => {
        e.preventDefault(); const text = e.target.t.value.trim(); if (!text) return;
        chatDraft = '';
        try { await db.insert('messages', { match_id: id, author: me, text }); } catch (err) { fail(err); }
      };
    }
    const mb = $('#manual'); if (mb) mb.onclick = () => manualResult(m, gm);
    const ct = $('#cancelterm'); if (ct) ct.onclick = async () => {
      if (!await confirmBox(`Termin am ${fmtDT(m.scheduled_at)} absagen? Ihr könnt danach einen neuen Termin vorschlagen.`)) return;
      try {
        for (const p of proposals.filter(x => x.status === 'accepted')) await db.update('proposals', p.id, { status: 'cancelled' });
        await db.update('matches', id, { scheduled_at: null, status: 'open' });
        await db.insert('messages', { match_id: id, author: me, text: `❌ Termin abgesagt: ${fmtDT(m.scheduled_at)}` });
        toast('Termin abgesagt – er ist aus dem Kalender entfernt');
      } catch (e) { fail(e); }
    };
    const fr = $('#frate'); if (fr) {
      bindStarInputs(fr);
      fr.onsubmit = async e => {
        e.preventDefault(); const f = e.target;
        if (!f.fairness.value || !f.quality.value) return toast('Bitte beide Werte vergeben', true);
        try {
          await db.insert('ratings', { match_id: id, rater: me, rated: m.p1 === me ? m.p2 : m.p1, fairness: +f.fairness.value, quality: +f.quality.value, comment: f.comment.value.trim() || null });
          toast('Danke für deine Bewertung');
        } catch (err) { fail(err); }
      };
    }
    const rb = $('#reset'); if (rb) rb.onclick = async () => {
      if (!await confirmBox('Ergebnis und Statistik dieses Spiels löschen? Das Spiel ist danach wieder offen.')) return;
      try { await resetMatch(m); toast('Spiel zurückgesetzt'); } catch (e) { fail(e); }
    };
    bindFairPlay(m);
    current = m;
  };
  let current = null;
  await draw();
  // Wartezeit-Countdown und automatische Wertung bei Nichterscheinen
  const tick = setInterval(async () => {
    if (!current) return;
    const info = checkinInfo(current);
    const el = $('#cidl'); if (el && info) el.textContent = leftText(info.deadline);
    if (info?.phase === 'over' && (!!current.checkin1 !== !!current.checkin2)) { current = null; await resolveNoShow({ id }).catch(fail); }
    else if (info && info.phase !== ($('#fairplay')?.dataset.phase || info.phase)) draw().catch(fail);
  }, 5000);
  const unsub = autoRefresh(['matches', 'proposals', 'messages', 'player_stats', 'ratings'], draw);
  { const ci = current && checkinInfo(current);
    if (ci?.phase === 'over' && (!!current.checkin1 !== !!current.checkin2)) { current = null; await resolveNoShow({ id }).catch(fail); } }
  return () => { clearInterval(tick); unsub(); };
}

const hm = d => new Date(d).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

function leftText(d) {
  const ms = new Date(d) - Date.now(); if (ms <= 0) return 'abgelaufen';
  const mm = Math.floor(ms / 60000), ss = Math.floor(ms / 1000) % 60;
  return `${mm}:${String(ss).padStart(2, '0')} Min`;
}

const DECISION_TEXT = { noshow: 'nicht erschienen', declined: 'hat das Spiel abgegeben', forfeit: 'hat das Spiel abgebrochen' };

function fairPlayHtml(m, me, isPlayer) {
  const parts = [];
  const opp = me === m.p1 ? m.p2 : m.p1;
  // Check-in
  const ci = checkinInfo(m);
  if (ci && m.status !== 'live') {
    const who = (pid, at) => `<li><span>${esc(pname(pid))}</span><span class="spacer"></span>${at ? `<span class="badge green">da seit ${hm(at)}</span>` : '<span class="badge">noch nicht da</span>'}</li>`;
    const mine = me === m.p1 ? m.checkin1 : me === m.p2 ? m.checkin2 : null;
    parts.push(`<h3 style="margin-top:0">Check-in zum Termin</h3>
      ${ci.phase === 'before' ? `<p class="muted">Ab ${fmtDT(ci.opens)} könnt ihr hier einchecken. Wer nicht bis ${hm(ci.deadline)} Uhr (${GRACE_MIN} Min. nach Termin) eingecheckt hat, verliert kampflos.</p>`
      : ci.phase === 'open' ? `<p>Wartezeit läuft noch <b id="cidl">${leftText(ci.deadline)}</b>. Ist danach nur einer eingecheckt, gewinnt er automatisch.</p>`
      : '<p class="muted">Wartezeit abgelaufen. Hat keiner eingecheckt, entscheidet der Admin.</p>'}
      <ul class="list">${who(m.p1, m.checkin1)}${who(m.p2, m.checkin2)}</ul>
      ${isPlayer && ci.phase === 'open' && !mine ? '<button class="btn primary" id="checkin" style="margin-top:10px">📍 Ich bin da</button>' : ''}`);
  }
  // Gemeldetes Ergebnis
  const pr = m.pending_result;
  if (pr && m.status !== 'done') {
    const conf = canConfirm(m);
    parts.push(`<h3 style="margin-top:0">Gemeldetes Ergebnis</h3>
      <p><b>${esc(pname(m.p1))} ${pr.legs1} : ${pr.legs2} ${esc(pname(m.p2))}</b><br><small class="muted">gemeldet von ${esc(pname(pr.by))} am ${fmtDT(pr.at)}</small></p>
      ${pr.disputed ? `<p class="err-text">⚠️ ${esc(pname(pr.disputed.by))} widerspricht: „${esc(pr.disputed.reason)}“ – der Admin entscheidet.</p>` : conf && !auth.isAdmin ? '<p>Stimmt das Ergebnis? Erst mit deiner Bestätigung zählt es für die Tabelle.</p>' : `<p class="muted">Wartet auf die Bestätigung von ${esc(pname(pr.by === m.p1 ? m.p2 : m.p1))}.</p>`}
      <div class="row">
        ${conf && (!pr.disputed || auth.isAdmin) ? `<button class="btn primary" id="prok">${auth.isAdmin ? 'Ergebnis werten' : 'Bestätigen'}</button>` : ''}
        ${conf && !auth.isAdmin && !pr.disputed ? '<button class="btn danger" id="prno">Widersprechen</button>' : ''}
        ${pr.by === me || auth.isAdmin ? `<button class="btn ghost" id="prdel">${pr.by === me ? 'Zurückziehen' : 'Verwerfen'}</button>` : ''}
      </div>`);
  }
  // Kampflose Wertung und Einspruch
  const dc = m.decision;
  if (dc && m.status === 'done') {
    const ap = m.appeal && m.appeal.at >= dc.at ? m.appeal : null;
    parts.push(`<h3 style="margin-top:0">Kampflose Wertung</h3>
      <p>${esc(pname(dc.against))} ${DECISION_TEXT[dc.type] || ''} – gewertet ${m.legs1} : ${m.legs2}.</p>
      ${ap ? `<p>Einspruch von ${esc(pname(ap.by))}: „${esc(ap.reason)}“<br>${ap.status === 'open' ? '<span class="badge gold">wird vom Admin geprüft</span>' : ap.status === 'granted' ? '<span class="badge green">stattgegeben</span>' : `<span class="badge red">abgelehnt</span>${ap.note ? ` <small class="muted">${esc(ap.note)}</small>` : ''}`}</p>` : ''}
      ${canAppeal(m) ? '<form id="fappeal" class="row"><input name="r" required maxlength="300" placeholder="Begründung, z. B. Internet ausgefallen, Termin war anders abgesprochen …" style="flex:1;min-width:240px"><button class="btn">Einspruch einlegen</button></form>' : ''}
      ${auth.isAdmin && ap?.status === 'open' ? '<div class="row"><button class="btn primary" id="apyes">Stattgeben (Wertung aufheben)</button><button class="btn danger" id="apno">Ablehnen</button></div>' : ''}`);
  }
  if (!parts.length) return '';
  return `<div class="card" id="fairplay" data-phase="${ci?.phase || ''}"><h2>Fair Play</h2>${parts.join('<hr style="border:0;border-top:1px solid var(--line);margin:14px 0">')}</div>`;
}

function bindFairPlay(m) {
  const on = (sel, fn) => { const b = $(sel); if (b) b.onclick = async e => { e.preventDefault?.(); try { await fn(); } catch (err) { fail(err); } }; };
  on('#checkin', async () => { await checkIn(m); toast('Eingecheckt – dein Gegner sieht, dass du da bist'); });
  on('#prok', async () => { await confirmResult(m); toast('Ergebnis bestätigt'); });
  on('#prno', async () => {
    const r = prompt('Warum stimmt das Ergebnis nicht?'); if (!r || !r.trim()) return;
    await disputeResult(m, r.trim()); toast('Widerspruch gesendet – der Admin entscheidet');
  });
  on('#prdel', async () => { await withdrawResult(m); toast('Gemeldetes Ergebnis entfernt'); });
  on('#decline', async () => {
    if (!await confirmBox('Spiel wirklich abgeben? Es wird gegen dich gewertet.')) return;
    if (!await confirmBox('Letzte Bestätigung: Dein Gegner gewinnt kampflos. Danach kannst du nur noch Einspruch beim Admin einlegen.')) return;
    await declineMatch(m); toast('Spiel abgegeben');
  });
  on('#apyes', async () => { if (!await confirmBox('Einspruch stattgeben? Die Wertung wird gelöscht und das Spiel ist wieder offen.')) return; await decideAppeal(m, true); toast('Einspruch stattgegeben'); });
  on('#apno', async () => { const note = prompt('Begründung für die Ablehnung (optional):') || ''; await decideAppeal(m, false, note.trim()); toast('Einspruch abgelehnt'); });
  const fa = $('#fappeal'); if (fa) fa.onsubmit = async e => {
    e.preventDefault(); try { await appeal(m, e.target.r.value.trim()); toast('Einspruch eingelegt – der Admin prüft das'); } catch (err) { fail(err); }
  };
}

function ratingHtml(m, ratings, me) {
  const opp = m.p1 === me ? m.p2 : m.p1;
  const mine = ratings.find(r => r.rater === me);
  const got = ratings.find(r => r.rater === opp);
  return `<div class="card"><h2>Bewertung</h2>
    ${mine ? `<p>Du hast ${esc(pname(opp))} bewertet: Fairness ${stars(mine.fairness)} · Spielweise ${stars(mine.quality)}${mine.comment ? `<br><i>„${esc(mine.comment)}“</i>` : ''}</p>`
    : `<form id="frate"><p class="muted" style="margin-top:0">Wie war das Spiel gegen ${esc(pname(opp))}? Die Punkte erscheinen in seinem Profil.</p>
      <div class="fields">${starInput('fairness', 'Fairness')}${starInput('quality', 'Ordentlich gespielt')}</div>
      <div class="field" style="margin-top:10px"><label>Kommentar (optional)</label><input name="comment" maxlength="300"></div>
      <button class="btn primary">Bewertung abgeben</button></form>`}
    ${got ? `<p class="muted">${esc(pname(opp))} hat dich bewertet: Fairness ${stars(got.fairness)} · Spielweise ${stars(got.quality)}</p>` : ''}</div>`;
}

function defaultSlot() { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(19, 30, 0, 0); return d; }

function manualResult(m, gm) {
  const opts = n => Array.from({ length: gm.legsToWin + 1 }, (_, i) => `<option ${i === n ? 'selected' : ''}>${i}</option>`).join('');
  openModal(`<h2>${auth.isAdmin ? 'Ergebnis eintragen' : 'Ergebnis melden'}</h2><p class="muted">Z. B. wenn ihr auf play.autodarts.io gespielt habt. Gewinner braucht ${gm.legsToWin} Legs.${auth.isAdmin ? '' : ' Das Ergebnis zählt erst, wenn dein Gegner es bestätigt.'}</p>
    <form id="fres"><div class="fields"><div><label>${esc(pname(m.p1))}</label><select name="a">${opts(0)}</select></div><div><label>${esc(pname(m.p2))}</label><select name="b">${opts(0)}</select></div></div>
    <div class="fields" style="margin-top:12px"><div><label>Average ${esc(pname(m.p1))} (optional)</label><input name="avg1" type="number" step="0.01" min="0" max="180"></div>
      <div><label>Average ${esc(pname(m.p2))} (optional)</label><input name="avg2" type="number" step="0.01" min="0" max="180"></div></div>
    <div class="row" style="margin-top:14px"><button class="btn primary">Speichern</button><button type="button" class="btn ghost" data-close>Abbrechen</button></div></form>`,
  (box, close) => {
    $('#fres', box).onsubmit = async e => {
      e.preventDefault(); const f = e.target; const a = +f.a.value, b = +f.b.value;
      if (Math.max(a, b) !== gm.legsToWin || a === b) return toast(`Ein Spieler muss genau ${gm.legsToWin} Legs haben`, true);
      const st = (pid, avg, legs) => avg ? [{ player_id: pid, darts: 300, points: Math.round(avg * 100), legs_won: legs, co_att: 0, co_hit: legs, avg: +avg, f9avg: null }] : [];
      try { await proposeResult(m, a, b, [...st(m.p1, f.avg1.value, a), ...st(m.p2, f.avg2.value, b)]); close(); toast(auth.isAdmin ? 'Ergebnis gespeichert' : 'Ergebnis gemeldet – dein Gegner muss es bestätigen'); } catch (err) { fail(err); }
    };
  });
}

function statsCompare(m, stats) {
  const s1 = stats.find(s => s.player_id === m.p1), s2 = stats.find(s => s.player_id === m.p2);
  if (!s1 && !s2) return '';
  const avg = s => s ? (s.darts ? s.points / s.darts * 3 : s.avg) : null;
  const f9 = s => s && s.f9darts ? s.f9points / s.f9darts * 3 : null;
  const co = s => s && s.co_att ? `${num(s.co_hit / s.co_att * 100, 1)} % (${s.co_hit}/${s.co_att})` : '–';
  const rows = [['Average', s => num(avg(s))], ['First 9', s => num(f9(s))], ['Checkout', co], ['Höchstes Finish', s => s?.high_finish || '–'],
    ['180er', s => s?.n180 ?? '–'], ['140+', s => s?.n140 ?? '–'], ['100+', s => s?.n100 ?? '–'], ['Bestes Leg (Darts)', s => s?.best_leg || '–'], ['Darts gesamt', s => s?.darts ?? '–']];
  return `<div class="card tablewrap"><h2>Spielstatistik</h2><table><thead><tr><th class="num">${esc(pname(m.p1))}</th><th style="text-align:center"></th><th>${esc(pname(m.p2))}</th></tr></thead>
    <tbody>${rows.map(([l, f]) => `<tr><td class="num"><b>${f(s1)}</b></td><td style="text-align:center" class="muted">${l}</td><td><b>${f(s2)}</b></td></tr>`).join('')}</tbody></table></div>`;
}
