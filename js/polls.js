// Umfragen auf der Startseite: Admin stellt Fragen, Spieler stimmen ab, Ergebnis als Balken
import { db, auth, rpc, isOnline } from './store.js';
import { esc, $, $$, toast, fail, confirmBox, openModal, fmtDT } from './ui.js';

const isOpen = p => !p.closed && (!p.ends_at || new Date(p.ends_at) > new Date());
const opts = p => Array.isArray(p.options) ? p.options : (() => { try { return JSON.parse(p.options || '[]'); } catch { return []; } })();

export async function mountPolls(el) {
  if (!el) return;
  let polls;
  try { polls = await db.list('polls'); } catch { el.innerHTML = auth.isAdmin ? adminMissing() : ''; return; }
  const week = 7 * 864e5;
  const visible = polls.filter(p => isOpen(p) || (Date.now() - new Date(p.closed_at || p.ends_at || p.created_at)) < week)
    .sort((a, b) => (isOpen(b) - isOpen(a)) || (b.created_at || '').localeCompare(a.created_at || ''));
  const me = auth.user?.id;
  const mine = me ? await db.list('poll_votes', { user_id: me }).catch(() => []) : [];
  const results = Object.fromEntries(await Promise.all(visible.map(async p => [p.id, await rpc('poll_results', { p_poll: p.id }).catch(() => null)])));

  el.innerHTML = (visible.length ? visible.map(p => pollHtml(p, mine.find(v => v.poll_id === p.id), results[p.id])).join('') : '')
    + (auth.isAdmin ? `<div class="row poll-admin"><button class="btn small" id="pollnew">+ Umfrage erstellen</button>${polls.length > visible.length ? `<button class="btn small ghost" id="pollold">Ältere Umfragen (${polls.length - visible.length})</button>` : ''}</div>` : '');

  const redraw = () => mountPolls(el);
  $$('[data-pollform]', el).forEach(f => {
    const p = visible.find(x => x.id === f.dataset.pollform);
    f.onsubmit = async e => {
      e.preventDefault();
      const choices = [...f.querySelectorAll('input:checked')].map(i => +i.value);
      if (!choices.length) return toast('Bitte eine Antwort wählen', 'err');
      try {
        const old = mine.find(v => v.poll_id === p.id);
        if (old) await db.update('poll_votes', old.id, { choices });
        else await db.insert('poll_votes', { poll_id: p.id, user_id: me, choices });
        toast('Danke für deine Stimme!'); redraw();
      } catch (err) { fail(err); }
    };
  });
  $$('[data-pollchange]', el).forEach(b => b.onclick = () => { el.querySelector(`[data-pollbox="${b.dataset.pollchange}"]`)?.classList.add('editing'); });
  $$('[data-pollend]', el).forEach(b => b.onclick = async () => { if (await confirmBox('Umfrage jetzt beenden? Danach kann niemand mehr abstimmen.')) { try { await db.update('polls', b.dataset.pollend, { closed: true, closed_at: new Date().toISOString() }); redraw(); } catch (e) { fail(e); } } });
  $$('[data-polldel]', el).forEach(b => b.onclick = async () => { if (await confirmBox('Umfrage mit allen Stimmen löschen?')) { try { await db.remove('polls', b.dataset.polldel); redraw(); } catch (e) { fail(e); } } });
  const nb = $('#pollnew', el); if (nb) nb.onclick = () => pollDialog(redraw);
  const ob = $('#pollold', el); if (ob) ob.onclick = () => oldPolls(polls.filter(p => !visible.includes(p)));
}

function adminMissing() {
  return `<div class="card"><h2>Umfragen</h2><p class="muted">Für Umfragen zuerst <b>supabase/update-15-umfragen.sql</b> im SQL Editor ausführen.</p></div>`;
}

function bars(p, r, mineChoices = []) {
  const o = opts(p), voters = r?.voters || 0, counts = r?.counts || {};
  const max = Math.max(1, ...o.map((_, i) => +counts[i] || 0));
  return `<div class="poll-res">${o.map((t, i) => {
    const n = +counts[i] || 0, pct = voters ? Math.round(n / voters * 100) : 0;
    return `<div class="poll-bar${n === max && n > 0 ? ' top' : ''}${mineChoices.includes(i) ? ' mine' : ''}"><div class="poll-fill" style="width:${pct}%"></div>
      <span class="poll-t">${esc(t)}${mineChoices.includes(i) ? ' <small>· deine Wahl</small>' : ''}</span><span class="poll-n">${pct} % <small>(${n})</small></span></div>`;
  }).join('')}</div>
  <p class="muted poll-meta">${voters} ${voters === 1 ? 'Stimme' : 'Stimmen'}${p.multi ? ' · Mehrfachauswahl möglich' : ''}</p>`;
}

function pollHtml(p, vote, r) {
  const open = isOpen(p), o = opts(p), me = auth.user?.id;
  const ends = open && p.ends_at ? `Abstimmung bis ${fmtDT(p.ends_at)}` : open ? 'Abstimmung läuft' : 'Abstimmung beendet';
  const canSee = auth.isAdmin || p.show_results === 'always' || (p.show_results === 'after_vote' && vote) || !open;
  const form = `<form data-pollform="${p.id}" class="poll-form">${o.map((t, i) => `<label class="poll-opt"><input type="${p.multi ? 'checkbox' : 'radio'}" name="c" value="${i}" ${vote?.choices?.includes(i) ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}
    <div class="row"><button class="btn primary small">${vote ? 'Stimme ändern' : 'Abstimmen'}</button>${p.multi ? '<small class="muted">Mehrere Antworten möglich</small>' : ''}</div></form>`;
  let body;
  if (!open) body = bars(p, r, vote?.choices);
  else if (!me) body = (canSee ? bars(p, r) : '') + `<p><a class="btn small primary" href="#/login">Zum Abstimmen anmelden</a></p>`;
  else if (!vote) body = form + (canSee && auth.isAdmin ? `<details class="poll-adm-res"><summary>Zwischenstand (nur Admin)</summary>${bars(p, r)}</details>` : '');
  else body = `<div class="poll-view">${canSee ? bars(p, r, vote.choices) : '<p class="muted">Danke für deine Stimme! Das Ergebnis gibt es nach dem Ende der Umfrage.</p>'}
      <button class="btn small ghost" data-pollchange="${p.id}">Stimme ändern</button></div><div class="poll-edit">${form}</div>`;
  return `<div class="card poll" data-pollbox="${p.id}">
    <div class="row between" style="align-items:flex-start;gap:10px"><div><span class="badge ${open ? 'green' : ''}">Umfrage</span> <small class="muted">${ends}</small>
      <h2 class="poll-q">${esc(p.question)}</h2></div>
      ${auth.isAdmin ? `<div class="row" style="gap:6px">${open ? `<button class="btn small ghost" data-pollend="${p.id}">Beenden</button>` : ''}<button class="btn small ghost" data-polldel="${p.id}" title="Löschen">🗑</button></div>` : ''}</div>
    ${p.description ? `<p class="muted" style="margin:4px 0 12px">${esc(p.description).replace(/\n/g, '<br>')}</p>` : ''}
    ${body}</div>`;
}

function oldPolls(list) {
  list.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  openModal(`<h2>Ältere Umfragen</h2><ul class="list">${list.map(p => `<li><div><b>${esc(p.question)}</b><br><small class="muted">${fmtDT(p.created_at)}</small></div><span class="spacer"></span><button class="btn small" data-oldres="${p.id}">Ergebnis</button></li>`).join('')}</ul>
    <div id="oldres"></div><div class="row" style="margin-top:12px"><button class="btn" data-close>Schließen</button></div>`);
  $$('[data-oldres]').forEach(b => b.onclick = async () => { const p = list.find(x => x.id === b.dataset.oldres); const r = await rpc('poll_results', { p_poll: p.id }).catch(() => null); $('#oldres').innerHTML = `<h3 style="margin-top:14px">${esc(p.question)}</h3>${bars(p, r)}`; });
}

function localInput(d) { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; }

function pollDialog(done) {
  const end = new Date(Date.now() + 7 * 864e5); end.setHours(20, 0, 0, 0);
  const close = openModal(`<h2>Neue Umfrage</h2><form id="fpoll">
    <div class="field"><label>Frage</label><input name="question" required maxlength="160" placeholder="z. B. Wann soll das erste Online-Turnier stattfinden?"></div>
    <div class="field"><label>Beschreibung (optional)</label><textarea name="description" rows="3" placeholder="z. B. 501 Double-Out, K.-o.-System, Teilnahme kostenlos"></textarea></div>
    <div class="field"><label>Antworten – eine pro Zeile</label><textarea name="options" rows="5" required placeholder="Samstag, 23.01. ab 18 Uhr&#10;Sonntag, 24.01. ab 14 Uhr&#10;Samstag, 30.01. ab 18 Uhr&#10;Ich bin nicht dabei"></textarea></div>
    <label class="row" style="color:var(--white);padding:4px 0"><input type="checkbox" name="multi"> Mehrere Antworten erlauben</label>
    <div class="fields"><div class="field"><label>Ergebnis zeigen</label><select name="show_results"><option value="after_vote">nach der eigenen Stimme</option><option value="always">immer</option><option value="after_end">erst nach dem Ende</option></select></div>
      <div class="field"><label>Abstimmung bis (optional)</label><input name="ends_at" type="datetime-local" value="${localInput(end)}"></div></div>
    <label class="row" style="color:var(--white);padding:4px 0"><input type="checkbox" name="notify" ${isOnline ? 'checked' : ''}> Alle Spieler benachrichtigen (Glocke und Push)</label>
    <div class="row" style="margin-top:12px"><button class="btn primary">Umfrage starten</button><button type="button" class="btn ghost" data-close>Abbrechen</button></div></form>`);
  $('#fpoll').onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    const options = f.options.value.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 12);
    if (options.length < 2) return toast('Mindestens zwei Antworten eintragen', 'err');
    const ends = f.ends_at.value ? new Date(f.ends_at.value) : null;
    if (ends && ends <= new Date()) return toast('Das Ende muss in der Zukunft liegen', 'err');
    try {
      const p = await db.insert('polls', { question: f.question.value.trim(), description: f.description.value.trim() || null, options, multi: f.multi.checked, show_results: f.show_results.value, ends_at: ends ? ends.toISOString() : null, created_by: auth.user.id });
      let n = 0; if (f.notify.checked) n = await rpc('poll_notify', { p_poll: p.id }).catch(() => 0);
      toast(n ? `Umfrage gestartet – ${n} Spieler benachrichtigt` : 'Umfrage gestartet'); close(); done();
    } catch (err) { fail(err); }
  };
}
