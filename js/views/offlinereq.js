// Offline-Modus für Vereine: Anfrage stellen → Freigabe durch den Admin → Paket herunterladen
import { db, auth, isOnline, getSupabase, rpc } from '../store.js';
import { esc, $, $$, toast, fail, confirmBox, fmtDate, openModal } from '../ui.js';
import { CONFIG } from '../config.js';

export const PKG = 'DartPulse-Turnier.zip';

const intro = `<div class="card ofr-intro">
  <p class="eyebrow-s">Für Vereine</p>
  <h1 class="mb0">Offline-Modus</h1>
  <p class="lead-s">Turniere im Vereinsheim – auch ganz ohne Internet. Ein Windows-PC startet das Turnierprogramm, die Tablets an den Boards werden per QR-Code verbunden.</p>
  <ul class="ofr-list">
    <li><b>Bis zu 8 Boards</b> – gezählt mit Autodarts oder per Hand</li>
    <li><b>Turnierleitung per PIN</b> – freie Boards werden automatisch mit dem nächsten Spiel belegt</li>
    <li><b>Alles bleibt vor Ort</b> im eigenen WLAN, mit automatischen Sicherungen</li>
    <li><b>Live ins Netz</b> – sobald Internet da ist, steht der Stand auf dartpulse.de (nur von eurem gekoppelten PC)</li>
  </ul>
  <p class="muted" style="margin-bottom:0">Den Offline-Modus gibt es auf Anfrage. Nach der Freigabe kannst du das Paket hier herunterladen und euren Turnier-PC für die Live-Übertragung verbinden.</p>
</div>`;

// Code aus dem QR-Code des Turnier-PCs: #/offline-modus?koppeln=K7QM-4XPA
const pairParam = () => { const q = location.hash.split('?')[1] || ''; return (new URLSearchParams(q).get('koppeln') || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12); };

const statusBadge = s => ({ pending: '<span class="badge gold">wartet auf Freigabe</span>', approved: '<span class="badge green">freigegeben</span>',
  rejected: '<span class="badge red">abgelehnt</span>', revoked: '<span class="badge">Freigabe beendet</span>' }[s] || '');

export async function render(main) {
  const draw = async () => {
    if (!auth.user) {
      main.innerHTML = `${intro}<div class="card"><h2>Anfrage stellen</h2><p>Bitte melde dich an, um den Offline-Modus anzufragen.</p><a class="btn primary" href="#/login">Anmelden</a></div>`;
      return;
    }
    let list = [];
    try { list = (await db.list('offline_requests', { user_id: auth.user.id })).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '')); }
    catch { main.innerHTML = `${intro}<div class="card"><p class="muted">Die Anfrage ist gleich verfügbar.${auth.isAdmin ? ' (Admin: supabase/update-20-offline-freigabe.sql ausführen.)' : ''}</p></div>`; return; }
    const cur = list.find(r => r.status === 'pending' || r.status === 'approved');
    const devices = cur?.status === 'approved' && cur.event_id ? await db.list('offline_devices', { event_id: cur.event_id }).catch(() => []) : [];
    const last = list[0];
    let box = '';
    if (cur?.status === 'approved') {
      box = `<div class="card ofr-ok"><div class="row between"><h2 class="mb0">Freigegeben für ${esc(cur.club)}</h2>${statusBadge(cur.status)}</div>
        ${cur.admin_note ? `<p class="ofr-note">„${esc(cur.admin_note)}“</p>` : ''}
        <div class="ofr-steps">
          <div><b>1. Paket herunterladen</b><p class="muted">Das Turnierprogramm für Windows (ZIP).</p>
            <button class="btn primary" id="ofdl" ${isOnline ? '' : 'disabled'}>⬇ DartPulse-Turnier herunterladen</button></div>
          <div><b>2. Loslegen</b><p class="muted">ZIP entpacken, „DartPulse Turnier starten“ doppelklicken. Die genaue Anleitung liegt im Paket (ANLEITUNG.txt).</p></div>
          <div><b>3. Live im Internet (optional)</b><p class="muted">Im Turnierprogramm unter „Live im Internet“ auf „Mit DartPulse verbinden“ klicken und den angezeigten Code hier bestätigen.</p>
            ${cur.event_id ? `<a href="#/turnier-live/${cur.event_id}">Zur Live-Seite</a>` : ''}</div>
        </div></div>
      <div class="card" id="ofpair"><h2>Turnier-PC verbinden</h2>
        <p class="muted" style="margin-top:0">Senden darf nur ein PC, den du hier bestätigt hast. Der Code vom Turnier-PC gilt 10 Minuten und funktioniert nur zusammen mit deinem Konto – mit dem Code allein kann niemand etwas anfangen.</p>
        <form id="fpair" class="row"><input name="code" value="${esc(pairParam())}" placeholder="z. B. K7QM-4XPA" maxlength="12" autocomplete="off" style="max-width:280px;text-transform:uppercase;letter-spacing:.06em">
          <button class="btn primary">Verbinden</button></form>
        ${devices.length ? `<h3 style="margin-top:16px">Verbundene PCs</h3><ul class="list">${devices.map(d => `<li><div><b>${esc(d.label || 'Turnier-PC')}</b><br>
          <small class="muted">verbunden am ${fmtDate(d.created_at)}${d.last_push_at ? ` · zuletzt gesendet ${fmtDate(d.last_push_at)}` : ''}</small></div>
          <span class="spacer"></span><button class="btn small ghost" data-devdel="${d.id}">Entfernen</button></li>`).join('')}</ul>`
        : '<p class="muted"><small>Noch kein PC verbunden.</small></p>'}
        <p class="muted" style="margin-bottom:0"><small>Einen PC, den du nicht kennst, sofort entfernen – er kann dann nichts mehr senden.</small></p></div>`;
    } else if (cur?.status === 'pending') {
      box = `<div class="card"><div class="row between"><h2 class="mb0">Deine Anfrage</h2>${statusBadge(cur.status)}</div>
        <p><b>${esc(cur.club)}</b>${cur.place ? ` · ${esc(cur.place)}` : ''}${cur.boards ? ` · ${cur.boards} Boards` : ''}<br><small class="muted">gestellt am ${fmtDate(cur.created_at)}</small></p>
        <p class="muted">Du bekommst eine Nachricht in der Glocke, sobald entschieden ist.</p>
        <button class="btn small ghost" id="ofdel">Anfrage zurückziehen</button></div>`;
    } else {
      box = `<div class="card"><h2>Anfrage stellen</h2>
        ${last && (last.status === 'rejected' || last.status === 'revoked') ? `<p class="ofr-note">${statusBadge(last.status)} ${last.admin_note ? esc(last.admin_note) : ''}</p>` : ''}
        <form id="ofr" class="ofr-form">
          <div class="field"><label>Verein oder Veranstalter</label><input name="club" required minlength="2" maxlength="100" placeholder="z. B. DC Musterstadt"></div>
          <div class="field"><label>Ort</label><input name="place" maxlength="100" placeholder="z. B. Vereinsheim, Stadt"></div>
          <div class="field"><label>Anzahl Boards</label><input name="boards" type="number" min="1" max="8" value="4"></div>
          <div class="field" style="grid-column:1/-1"><label>Nachricht (optional)</label><textarea name="message" maxlength="1000" rows="3" placeholder="Wofür möchtet ihr den Offline-Modus nutzen?"></textarea></div>
          <div style="grid-column:1/-1"><button class="btn primary">Anfrage senden</button></div>
        </form></div>`;
    }
    main.innerHTML = intro + box;
    const f = $('#ofr');
    if (f) f.onsubmit = async e => {
      e.preventDefault();
      const btn = f.querySelector('button'); btn.disabled = true;
      try {
        await db.insert('offline_requests', { user_id: auth.user.id, status: 'pending', downloads: 0, club: f.club.value.trim(), place: f.place.value.trim() || null,
          boards: +f.boards.value || null, message: f.message.value.trim() || null });
        toast('Anfrage gesendet – du bekommst Bescheid'); draw();
      } catch (err) { btn.disabled = false; fail(/row-level|policy/i.test(err.message || '') ? new Error('Du hast schon eine offene oder freigegebene Anfrage.') : err); }
    };
    const del = $('#ofdel');
    if (del) del.onclick = async () => { if (await confirmBox('Anfrage zurückziehen?')) { try { await db.remove('offline_requests', cur.id); draw(); } catch (e) { fail(e); } } };
    const fp = $('#fpair');
    if (fp) fp.onsubmit = async e => {
      e.preventDefault();
      const code = fp.code.value.trim(); if (!code) return toast('Bitte den Code vom Turnier-PC eingeben', true);
      const btn = fp.querySelector('button'); btn.disabled = true;
      try {
        const r = await rpc('offline_pair_confirm', { p_code: code });
        if (r?.error) throw new Error(r.error);
        toast(`${r?.label || 'Turnier-PC'} ist verbunden`);
        if (pairParam()) history.replaceState(null, '', '#/offline-modus');
        draw();
      } catch (err) { btn.disabled = false; fail(err); }
    };
    $$('[data-devdel]').forEach(b => b.onclick = async () => {
      if (!await confirmBox('Diesen PC entfernen? Er kann dann nichts mehr senden, bis er neu verbunden wird.')) return;
      try { await db.remove('offline_devices', b.dataset.devdel); toast('PC entfernt'); draw(); } catch (err) { fail(err); }
    });
    if (pairParam() && fp) fp.scrollIntoView({ block: 'center' });
    const dl = $('#ofdl');
    if (dl) dl.onclick = async () => {
      dl.disabled = true;
      try {
        const { data, error } = await getSupabase().storage.from('offline').createSignedUrl(PKG, 300, { download: PKG });
        if (error || !data?.signedUrl) throw new Error(/not.?found|object/i.test(error?.message || '') ? 'Das Paket wird gerade aktualisiert. Bitte versuch es später noch einmal.' : (error?.message || 'Download nicht möglich'));
        rpc('offline_mark_download').catch(() => {});
        location.href = data.signedUrl;
      } catch (e) { fail(e); } finally { dl.disabled = false; }
    };
  };
  await draw();
  const unsub = db.subscribe('offline_requests', () => draw().catch(() => {}));
  return () => unsub();
}

/* ---------- Admin: Anfragen und Paket ---------- */
// Kurze Nachricht an den Spieler (optional). null = abgebrochen
function askNote(title) {
  return new Promise(res => {
    let done = false;
    openModal(`<h3>${esc(title)}</h3><form id="ofnote"><textarea name="t" maxlength="500" rows="3" style="width:100%" placeholder="optional"></textarea>
      <div class="row" style="margin-top:10px"><button class="btn primary">OK</button><span class="spacer"></span><button type="button" class="btn ghost" data-close>Abbrechen</button></div></form>`,
    (box, close) => {
      const f = $('#ofnote', box); f.t.focus();
      f.onsubmit = e => { e.preventDefault(); done = true; close(); res(f.t.value.trim() || ''); };
      $('[data-close]', box).addEventListener('click', () => { if (!done) res(null); });
      const m = $('#modal'); m.onclick = e => { if (e.target === m) { close(); if (!done) res(null); } };
    });
  });
}
export async function mountOfflineAdmin(el) {
  if (!el) return;
  const draw = async () => {
    let list = [], profs = new Map();
    try { list = (await db.list('offline_requests')).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '')); }
    catch { el.innerHTML = '<h2>Offline-Modus – Freigaben</h2><p class="muted">Bitte zuerst supabase/update-20-offline-freigabe.sql ausführen.</p>'; return; }
    try { (await db.list('profiles')).forEach(p => profs.set(p.id, p.name)); } catch { }
    let pkg = null;
    if (isOnline) {
      try { const { data } = await getSupabase().storage.from('offline').list('', { search: PKG }); pkg = (data || []).find(o => o.name === PKG) || null; } catch { }
    }
    const open = list.filter(r => r.status === 'pending'), done = list.filter(r => r.status !== 'pending');
    const row = r => `<li class="ofr-item">
      <div><b>${esc(r.club)}</b>${r.place ? ` · ${esc(r.place)}` : ''}${r.boards ? ` · ${r.boards} Boards` : ''} ${statusBadge(r.status)}<br>
        <small class="muted">${esc(profs.get(r.user_id) || 'Spieler')} · ${fmtDate(r.created_at)}${r.downloads ? ` · ${r.downloads}× heruntergeladen` : ''}</small>
        ${r.message ? `<p class="ofr-msg">${esc(r.message)}</p>` : ''}</div>
      <div class="row">${r.status === 'pending' ? `<button class="btn small primary" data-ofa="${r.id}">Freigeben</button><button class="btn small ghost" data-ofr="${r.id}">Ablehnen</button>`
        : r.status === 'approved' ? `<button class="btn small ghost" data-ofx="${r.id}">Freigabe entziehen</button>`
        : `<button class="btn small ghost" data-ofa="${r.id}">Doch freigeben</button>`}</div></li>`;
    el.innerHTML = `<h2>Offline-Modus – Freigaben</h2>
      <p class="muted" style="margin-top:0">Spieler fragen unter <a href="#/offline-modus">Offline-Modus</a> an. Nach deiner Freigabe können sie das Paket herunterladen und ihren Turnier-PC für die Live-Übertragung verbinden.</p>
      <div class="ofr-pkg"><div><b>Paket:</b> ${pkg ? `${esc(PKG)} · ${(pkg.metadata?.size / 1048576 || 0).toFixed(1).replace('.', ',')} MB · hochgeladen ${fmtDate(pkg.updated_at || pkg.created_at)}` : '<span class="badge red">noch nicht hochgeladen</span>'}</div>
        ${isOnline ? `<span class="row" style="gap:6px;flex-wrap:wrap"><button class="btn small ${pkg ? 'ghost' : 'primary'}" id="ofbuild" title="Baut das Paket aus dem aktuellen Stand der Webseite">${pkg ? 'Paket neu bauen' : 'Paket bauen'}</button><label class="btn small ghost" style="cursor:pointer">Eigene ZIP hochladen …<input type="file" id="ofpkg" accept=".zip,application/zip" hidden></label></span>` : '<small class="muted">nur online</small>'}</div>
      <h3>Offene Anfragen (${open.length})</h3>${open.length ? `<ul class="ofr-ul">${open.map(row).join('')}</ul>` : '<p class="muted">Keine offenen Anfragen.</p>'}
      ${done.length ? `<details><summary class="muted">Entschiedene Anfragen (${done.length})</summary><ul class="ofr-ul">${done.map(row).join('')}</ul></details>` : ''}`;
    const act = async (id, action, ask) => {
      let note = null;
      if (ask) { note = await askNote(ask); if (note === null) return; }
      try { await rpc('offline_decide', { p_id: id, p_action: action, p_note: note || null }); toast(action === 'approve' ? 'Freigegeben – der Spieler wird benachrichtigt' : action === 'reject' ? 'Abgelehnt' : 'Freigabe entzogen'); draw(); }
      catch (e) { fail(e); }
    };
    el.querySelectorAll('[data-ofa]').forEach(b => b.onclick = () => act(b.dataset.ofa, 'approve', 'Freigeben – Nachricht an den Spieler (optional)'));
    el.querySelectorAll('[data-ofr]').forEach(b => b.onclick = () => act(b.dataset.ofr, 'reject', 'Ablehnen – Grund für den Spieler (optional)'));
    el.querySelectorAll('[data-ofx]').forEach(b => b.onclick = async () => { if (await confirmBox('Freigabe entziehen? Der Download wird gesperrt und alle verbundenen Turnier-PCs werden getrennt.')) act(b.dataset.ofx, 'revoke'); });
    const bb = $('#ofbuild', el);
    if (bb) bb.onclick = async () => {
      bb.disabled = true; bb.textContent = 'Wird gebaut …';
      try {
        const { data } = await getSupabase().auth.getSession();
        const r = await fetch(`${CONFIG.supabaseUrl}/functions/v1/offline-package`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: CONFIG.supabaseAnonKey, Authorization: `Bearer ${data.session?.access_token || ''}` }, body: '{}' });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.error || `Paket konnte nicht gebaut werden (${r.status})`);
        toast(`Paket fertig – ${j.files} Dateien`); draw();
      } catch (e) { fail(e); bb.disabled = false; bb.textContent = 'Paket neu bauen'; }
    };
    const up = $('#ofpkg', el);
    if (up) up.onchange = async () => {
      const file = up.files[0]; if (!file) return;
      if (!/\.zip$/i.test(file.name)) return fail(new Error('Bitte die ZIP-Datei DartPulse-Turnier.zip wählen.'));
      toast('Paket wird hochgeladen …');
      try {
        const { error } = await getSupabase().storage.from('offline').upload(PKG, file, { upsert: true, contentType: 'application/zip' });
        if (error) throw new Error(error.message);
        toast('Paket hochgeladen'); draw();
      } catch (e) { fail(e); }
    };
  };
  await draw();
}
