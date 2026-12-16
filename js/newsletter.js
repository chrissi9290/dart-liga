// Newsletter per E-Mail: Admin-Karte, Einwilligung der Spieler, Abmelde-Seite
import { db, auth, rpc, isOnline, getSupabase } from './store.js';
import { CONFIG } from './config.js';
import { esc, $, $$, toast, fail, confirmBox, openModal, fmtDT } from './ui.js';

const STATUS = { draft: ['Entwurf', ''], scheduled: ['geplant', 'blue'], sending: ['wird gesendet', 'gold'], sent: ['verschickt', 'green'], error: ['Fehler', 'red'] };
// Meldungen des Mail-Dienstes verständlich machen
function niceError(t) {
  t = String(t || '');
  if (/Adresse\(n\) hat/.test(t)) return t.replace(/:.*$/, '.') + ' Alle anderen haben den Newsletter bekommen.';
  if (/verify a domain|not verified|own email address/i.test(t)) return 'Die Absender-Domain ist bei Resend noch nicht bestätigt. In Resend unter „Domains“ auf „Verify“ tippen und danach erneut senden.';
  if (/testing email address/i.test(t)) return 'Resend hat Empfänger-Adressen abgelehnt. Bitte erneut senden – ungültige Adressen werden jetzt übersprungen.';
  if (/Invalid `from`/i.test(t)) return 'Der Absender (MAIL_FROM) hat ein ungültiges Format.';
  return t;
}
const AUD = { newsletter: 'Newsletter-Abonnenten', all: 'Alle Spieler (nur wichtige Liga-Infos)' };

async function callFn(body) {
  if (!isOnline) throw new Error('Im Demo-Modus werden keine E-Mails verschickt.');
  const { data } = await getSupabase().auth.getSession();
  const res = await fetch(`${CONFIG.supabaseUrl}/functions/v1/newsletter`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: CONFIG.supabaseAnonKey, Authorization: `Bearer ${data.session?.access_token || ''}` },
    body: JSON.stringify(body),
  });
  let r = {}; try { r = await res.json(); } catch { }
  if (res.status === 404 && !r.error) throw new Error('Die Edge Function „newsletter“ ist noch nicht eingerichtet (Anleitung im README).');
  if (!res.ok || r.error) throw new Error(r.error || `Fehler ${res.status}`);
  return r;
}

// Vorschau so, wie sie ungefähr in der E-Mail aussieht
function previewHtml(nl) {
  const p = String(nl.body || '').replace(/\{name\}/g, auth.user?.name || 'Spieler').split(/\n{2,}/).map(x =>
    `<p>${esc(x.trim()).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>').replace(/\n/g, '<br>')}</p>`).join('');
  return `<div class="nl-mail"><div class="nl-mail-h">Dart<b>Pulse</b></div><div class="nl-mail-b"><h3>${esc(nl.subject || '(ohne Betreff)')}</h3>${p}
    ${nl.cta_label && nl.cta_url ? `<p><span class="nl-mail-btn">${esc(nl.cta_label)}</span></p>` : ''}</div>
    <p class="nl-mail-f">${nl.audience === 'all' ? 'Hinweis in der Mail: wichtige Informationen zum Liga-Betrieb.' : 'Unten in der Mail steht der Link „Newsletter abbestellen“.'}</p></div>`;
}

/* ---------------- Admin ---------------- */
export async function mountNewsletterAdmin(el) {
  if (!el) return;
  const draw = async () => {
    let list = [], counts = null, err = '';
    try { list = await db.list('newsletters'); } catch (e) { err = e.message; }
    try { counts = await rpc('newsletter_counts'); } catch { }
    list.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    const missing = /newsletters|relation|schema cache/i.test(err);
    el.innerHTML = `<h2>Newsletter per E-Mail</h2>
      ${missing ? '<p class="fix-banner" style="padding:10px 14px">Zuerst <b>supabase/update-14-newsletter.sql</b> im SQL Editor ausführen.</p>' : ''}
      <p class="muted" style="margin-top:0">${counts ? `<b style="color:var(--white)">${counts.newsletter}</b> von ${counts.all} Spielern haben den Newsletter abonniert.` : 'Abonnenten werden nach dem Datenbank-Update angezeigt.'}
        Neue Spieler werden beim ersten Besuch gefragt, ob sie ihn möchten.</p>
      <div class="row"><button class="btn primary" id="nlnew">Neuer Newsletter</button></div>
      ${list.length ? `<div class="nl-list">${list.map(n => {
        const [st, col] = STATUS[n.status] || [n.status, ''];
        const when = n.status === 'sent' ? fmtDT(n.sent_at) : n.status === 'scheduled' ? `am ${fmtDT(n.send_at)}` : fmtDT(n.created_at);
        return `<div class="nl-item"><div class="row between" style="align-items:flex-start;gap:10px"><b>${esc(n.subject)}</b><span class="badge ${col}">${st}${n.status === 'sent' || n.status === 'sending' ? ` · ${n.sent_count || 0}${n.total != null ? `/${n.total}` : ''}` : ''}</span></div>
          <small class="muted">${esc(AUD[n.audience] || '')} · ${when}</small>
          ${n.last_error ? `<div class="nl-err ${n.status === 'error' ? '' : 'warn'}">${esc(niceError(n.last_error))}</div>` : ''}
          <div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap">${['draft', 'scheduled', 'error'].includes(n.status) ? `<button class="btn small" data-nled="${n.id}">${n.status === 'error' ? 'Bearbeiten / erneut senden' : 'Bearbeiten'}</button>` : `<button class="btn small ghost" data-nlview="${n.id}">Ansehen</button>`}
            ${n.status !== 'sending' ? `<button class="btn small ghost" data-nlcopy="${n.id}">Kopie</button>` : ''}
            ${n.status !== 'sending' && n.status !== 'sent' ? `<button class="btn small ghost" data-nldel="${n.id}" title="Löschen">🗑 Löschen</button>` : ''}</div></div>`;
      }).join('')}</div>` : ''}`;
    $('#nlnew', el).onclick = () => editor(null, draw, counts);
    $$('[data-nled]', el).forEach(b => b.onclick = () => editor(list.find(n => n.id === b.dataset.nled), draw, counts));
    $$('[data-nlcopy]', el).forEach(b => b.onclick = () => { const n = list.find(x => x.id === b.dataset.nlcopy); editor({ subject: n.subject, body: n.body, cta_label: n.cta_label, cta_url: n.cta_url, audience: n.audience }, draw, counts); });
    $$('[data-nlview]', el).forEach(b => b.onclick = () => { const n = list.find(x => x.id === b.dataset.nlview); openModal(`<h2>${esc(n.subject)}</h2>${previewHtml(n)}<div class="row" style="margin-top:14px"><button class="btn" data-close>Schließen</button></div>`); });
    $$('[data-nldel]', el).forEach(b => b.onclick = async () => { if (await confirmBox('Newsletter löschen?')) { try { await db.remove('newsletters', b.dataset.nldel); draw(); } catch (e) { fail(e); } } });
  };
  await draw();
}

function localInput(iso) {
  const d = iso ? new Date(iso) : new Date(Date.now() + 864e5);
  if (!iso) d.setHours(18, 0, 0, 0);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function editor(nl, redraw, counts) {
  const n = { subject: '', body: 'Hallo {name},\n\n', cta_label: 'Zu DartPulse', cta_url: CONFIG.siteUrl || '', audience: 'newsletter', ...(nl || {}) };
  const close = openModal(`<h2>${n.id ? 'Newsletter bearbeiten' : 'Neuer Newsletter'}</h2>
    <form id="fnl">
      <div class="field"><label>Betreff</label><input name="subject" required maxlength="140" value="${esc(n.subject)}" placeholder="z. B. Die erste Saison startet am 4. Januar"></div>
      <div class="field"><label>Text</label><textarea name="body" rows="10" required>${esc(n.body)}</textarea>
        <small class="muted">Leerzeile = neuer Absatz · <b>**fett**</b> · Links werden automatisch klickbar · <b>{name}</b> wird durch den Spielernamen ersetzt</small></div>
      <div class="fields"><div class="field"><label>Knopf-Text (optional)</label><input name="cta_label" maxlength="40" value="${esc(n.cta_label || '')}"></div>
        <div class="field"><label>Knopf-Link</label><input name="cta_url" type="url" value="${esc(n.cta_url || '')}" placeholder="https://dartpulse.de/"></div></div>
      <div class="field"><label>Empfänger</label><select name="audience">
        <option value="newsletter" ${n.audience !== 'all' ? 'selected' : ''}>Newsletter-Abonnenten${counts ? ` (${counts.newsletter})` : ''}</option>
        <option value="all" ${n.audience === 'all' ? 'selected' : ''}>Alle Spieler${counts ? ` (${counts.all})` : ''} – nur für wichtige Liga-Infos, keine Werbung</option></select>
        <small class="muted" id="audhint"></small></div>
      <div class="field"><label>Versand</label><select name="when"><option value="now">Sofort senden</option><option value="later" ${n.status === 'scheduled' ? 'selected' : ''}>Zu einem Zeitpunkt senden</option></select></div>
      <div class="field" id="whenbox"><label>Datum und Uhrzeit</label><input name="send_at" type="datetime-local" value="${localInput(n.send_at)}"></div>
      <div id="nlprev"></div>
      <div class="row" style="margin-top:14px;flex-wrap:wrap">
        <button class="btn primary" type="submit" id="nlgo">Senden</button>
        <button class="btn" type="button" id="nltest">Test an mich</button>
        <button class="btn" type="button" id="nlsave">Als Entwurf speichern</button>
        <button class="btn ghost" type="button" data-close>Abbrechen</button>
      </div>
    </form>`);
  const f = $('#fnl');
  const read = () => ({ subject: f.subject.value.trim(), body: f.body.value.trim(), cta_label: f.cta_label.value.trim() || null, cta_url: f.cta_url.value.trim() || null, audience: f.audience.value });
  const sync = () => {
    const later = f.when.value === 'later';
    $('#whenbox').style.display = later ? '' : 'none';
    $('#nlgo').textContent = later ? 'Versand planen' : 'Jetzt senden';
    $('#audhint').textContent = f.audience.value === 'all'
      ? 'Geht auch an Spieler ohne Newsletter-Abo. Nur für Infos zum Liga-Betrieb nutzen (Saisonstart, Regeln, Ausfälle) – keine Werbung.'
      : 'Nur Spieler, die zugestimmt haben. Jede Mail enthält einen Abmelde-Link.';
    $('#nlprev').innerHTML = `<label style="display:block;margin:10px 0 6px">Vorschau</label>${previewHtml(read())}`;
  };
  ['input', 'change'].forEach(ev => f.addEventListener(ev, sync)); sync();

  let saved = n.id ? n : null;
  const save = async extra => {
    const v = { ...read(), ...extra };
    if (!v.subject || !v.body) throw new Error('Betreff und Text fehlen.');
    if (saved?.id) saved = await db.update('newsletters', saved.id, v);
    else saved = await db.insert('newsletters', { ...v, created_by: auth.user.id });
    return saved;
  };
  $('#nlsave').onclick = async () => { try { await save({ status: 'draft', send_at: null }); toast('Entwurf gespeichert'); close(); redraw(); } catch (e) { fail(e); } };
  $('#nltest').onclick = async () => {
    try { const s = await save(saved?.status === 'scheduled' ? {} : { status: 'draft' }); const r = await callFn({ action: 'test', id: s.id }); toast(r.note ? `Test-Mail an ${r.to} geschickt. Hinweis: ${r.note}` : `Test-Mail an ${r.to} geschickt (Absender: ${r.from})`); }
    catch (e) { fail(e); }
  };
  f.onsubmit = async e => {
    e.preventDefault();
    try {
      if (f.when.value === 'later') {
        const at = new Date(f.send_at.value);
        if (!(at > new Date())) throw new Error('Der Zeitpunkt muss in der Zukunft liegen.');
        await save({ status: 'scheduled', send_at: at.toISOString() });
        toast(`Geplant für ${fmtDT(at.toISOString())}`); close(); redraw(); return;
      }
      // Erst speichern (das Bestätigungsfenster ersetzt das Bearbeitungsfenster), dann fragen, dann senden
      const cnt = counts ? (f.audience.value === 'all' ? counts.all : counts.newsletter) : null;
      const s = await save({ status: 'draft' });
      if (!await confirmBox(`Newsletter „${s.subject}“ jetzt${cnt != null ? ` an ${cnt} Spieler` : ''} senden? Das lässt sich nicht rückgängig machen.`)) { redraw(); return; }
      toast('Newsletter wird gesendet …');
      const r = await callFn({ action: 'send', id: s.id });
      toast(r.stopped === 'limit' ? `${r.sent} von ${r.total} verschickt – der Rest folgt automatisch` : r.stopped === 'error' ? 'Versand abgebrochen – Fehler steht in der Liste' : `An ${r.sent} Spieler verschickt${r.failed ? ` (${r.failed} Adresse(n) abgelehnt)` : ''}`, r.stopped === 'error');
      close(); redraw();
    } catch (err) { fail(err); redraw(); }
  };
}

/* ---------------- Einwilligung der Spieler ---------------- */
export function newsletterSettingHtml(me) {
  return `<label class="row" style="color:var(--white);padding:6px 0;align-items:flex-start"><input type="checkbox" id="nlopt" ${me.newsletter ? 'checked' : ''} ${isOnline ? '' : 'disabled'} style="margin-top:4px">
    <span>Newsletter per E-Mail<br><small class="muted">Neuigkeiten zu Saisons, Turnieren und neuen Funktionen. Jederzeit abbestellbar.</small></span></label>`;
}
export function bindNewsletterSetting(after) {
  const c = $('#nlopt'); if (!c) return;
  c.onchange = async () => {
    try { await db.update('profiles', auth.user.id, { newsletter: c.checked, newsletter_at: new Date().toISOString() }); toast(c.checked ? 'Newsletter abonniert' : 'Newsletter abbestellt'); }
    catch (e) { fail(e); }
    after && after();
  };
}

// Einmalige Frage auf der Startseite (für neue und bestehende Spieler)
export async function newsletterAsk(el) {
  if (!el || !auth.user || !isOnline || !auth.user.email) return;
  let me; try { me = await db.get('profiles', auth.user.id); } catch { return; }
  if (!me || me.newsletter || me.newsletter_at || !('newsletter' in me)) return;
  el.innerHTML = `<div class="card nl-ask"><div class="plc-ico">✉️</div><div style="flex:1;min-width:220px"><b>Newsletter von DartPulse?</b>
    <div class="muted">Ab und zu eine E-Mail zu neuen Saisons, Turnieren und Funktionen. Jederzeit abbestellbar.</div></div>
    <div class="row"><button class="btn primary small" id="nlyes">Ja, gerne</button><button class="btn small ghost" id="nlno">Nein, danke</button></div></div>`;
  const answer = async yes => {
    try { await db.update('profiles', auth.user.id, { newsletter: yes, newsletter_at: new Date().toISOString() }); el.innerHTML = ''; toast(yes ? 'Danke! Newsletter abonniert' : 'Alles klar – kein Newsletter'); }
    catch (e) { fail(e); }
  };
  $('#nlyes').onclick = () => answer(true);
  $('#nlno').onclick = () => answer(false);
}

/* ---------------- Abmelden über den Link in der Mail ---------------- */
export async function renderUnsubscribe(main, token) {
  main.innerHTML = `<div class="card" style="max-width:560px;margin:40px auto;text-align:center"><h1>Newsletter abbestellen</h1><p class="muted">Einen Moment …</p></div>`;
  let ok = false, msg = '';
  try { ok = token !== 'test' && await rpc('newsletter_unsubscribe', { p_token: token }); }
  catch (e) { msg = e.message; }
  main.innerHTML = `<div class="card" style="max-width:560px;margin:40px auto;text-align:center">
    <h1>${ok ? 'Abgemeldet' : token === 'test' ? 'Test-Link' : 'Link ungültig'}</h1>
    <p class="muted">${ok ? 'Du bekommst keinen Newsletter mehr. Wichtige Nachrichten zu deinen Spielen kommen weiter wie eingestellt.'
      : token === 'test' ? 'So sieht der Abmelde-Link aus. In echten Mails meldet er den Empfänger ab.'
        : `Dieser Abmelde-Link funktioniert nicht (mehr).${msg ? ' ' + esc(msg) : ''} Du kannst den Newsletter auch in den Einstellungen abbestellen.`}</p>
    <a class="btn primary" href="#/">Zur Startseite</a></div>`;
}
