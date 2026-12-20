import { db, auth, rpc, refreshPlayers } from '../store.js';
import { FEATURES, isOn, featureState, saveFeatures, previewOn, setPreview } from '../features.js';
import { generateVapidKeys } from '../notify.js';
import { esc, $, $$, toast, fail, isoDate, fmtDate, fmtDateLong, fmtDT, badge, autoRefresh, confirmBox, openModal } from '../ui.js';
import { gameModeFields, readGameMode } from './leagues.js';
import { createDialog as createTournamentDialog } from './tournaments.js';
import { CONFIG } from '../config.js';
import { reviewQueue } from '../fairplay.js';
import { activeBan, warnings, noShowCounts, isActiveBan } from '../sanctions.js';
import { createBackup, downloadJson, backupName, restoreBackup, validateBackup, summarize } from '../backup.js';
import { pname } from '../store.js';
import { mountNewsletterAdmin } from '../newsletter.js';

export async function render(main) {
  if (!auth.isAdmin) {
    main.innerHTML = `<div class="card"><h2>Nur für Admins</h2><p class="muted">Ligen und Turniere legt der Admin an. Freundschaftsspiele kannst du unter <a href="#/spielen">Spielen</a> selbst erstellen.</p></div>`;
    return;
  }
  const draw = async () => {
    const [seasons, smem, ts, tmem] = await Promise.all([db.list('seasons'), db.list('season_members'), db.list('tournaments'), db.list('tournament_members')]);
    const s0 = new Date(); s0.setDate(s0.getDate() + 7);
    const e0 = new Date(s0); e0.setMonth(e0.getMonth() + CONFIG.defaultLeagueMonths);
    const openS = seasons.filter(x => x.status !== 'done').sort((a, b) => a.start_date.localeCompare(b.start_date));
    const openT = ts.filter(x => x.status !== 'done').sort((a, b) => a.date.localeCompare(b.date));
    const plist = (await db.list('profiles')).filter(p => !p.is_team).sort((a, b) => a.name.localeCompare(b.name));
    const allMatches = await db.list('matches');
    const sanctions = await db.list('sanctions').catch(() => []);
    const offEvents = (await db.list('offline_events').catch(() => [])).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    const offDevs = await db.list('offline_devices').catch(() => []);
    const devsOf = id => offDevs.filter(d => d.event_id === id);
    const bugs = (await db.list('bug_reports').catch(() => [])).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    const openBugs = bugs.filter(b => b.status !== 'done');
    const ns = noShowCounts(allMatches);
    const queue = reviewQueue(allMatches);
    // Auffällige Spieler: mind. 2 kampflose Niederlagen in 90 Tagen und nicht gesperrt
    for (const [pid, n] of ns) if (n >= 2 && !activeBan(sanctions, pid)) queue.push({ m: null, pid, kind: 'conduct', text: `${n}× kampflos verloren in den letzten 90 Tagen (${warnings(sanctions, pid).length} Verwarnungen)` });
    const QK = { appeal: ['Einspruch', 'red'], dispute: ['Widerspruch', 'red'], pending: ['unbestätigt', 'gold'], noshow: ['keiner da', ''], conduct: ['Fair Play', 'red'] };

    main.innerHTML = `<div class="pagehead"><h1>Admin</h1><button class="btn primary" id="newt">+ Neues Turnier</button></div>
    <div class="card"><h2>Zu prüfen ${queue.length ? `<span class="badge red">${queue.length}</span>` : ''}</h2>
      ${queue.length ? `<ul class="list">${queue.map(q => q.m ? `<li><span class="badge ${QK[q.kind][1]}">${QK[q.kind][0]}</span>
        <div><a href="#/spiel/${q.m.id}"><b>${esc(pname(q.m.p1))} – ${esc(pname(q.m.p2))}</b></a><br><small class="muted">${esc(q.text)}</small></div>
        <span class="spacer"></span><a class="btn small" href="#/spiel/${q.m.id}">Prüfen</a></li>`
        : `<li><span class="badge ${QK[q.kind][1]}">${QK[q.kind][0]}</span><div><b>${esc(pname(q.pid))}</b><br><small class="muted">${esc(q.text)}</small></div>
        <span class="spacer"></span><button class="btn small" data-sanc="${q.pid}">Maßnahme</button></li>`).join('')}</ul>`
        : '<div class="empty">Nichts offen. Einsprüche, strittige oder unbestätigte Ergebnisse und verpasste Termine erscheinen hier.</div>'}</div>
    <details class="card features-card" ${Object.values(featureState()).some(v => !v) ? '' : 'open'}><summary><h2 style="display:inline">Funktionen freischalten</h2>
      <small class="muted"> · ${FEATURES.filter(f => isOn(f.key)).length} von ${FEATURES.length} an</small></summary>
      <p class="muted">Was hier aus ist, verschwindet komplett – aus dem Menü, von der Startseite und von allen Seiten, auch für dich. Ein direkter Link zeigt nur „Kommt bald“. Spiele, Board-Check, Einstellungen und das Spielen eigener Liga-Spiele sind immer an.</p>
      <label class="row" style="color:var(--text);margin-bottom:10px"><input type="checkbox" id="preview" ${previewOn() ? 'checked' : ''}> Admin-Vorschau auf diesem Gerät: gesperrte Bereiche trotzdem anzeigen (mit 🔒, zum Testen)</label>
      <form id="ffeat"><div class="feat-grid">${FEATURES.map(f => `<label class="feat"><input type="checkbox" name="${f.key}" ${isOn(f.key) ? 'checked' : ''}>
        <span><b>${esc(f.label)}</b><br><small class="muted">${esc(f.desc)}</small></span></label>`).join('')}</div>
      <div class="row" style="margin-top:12px"><button class="btn primary">Speichern</button>
        <button type="button" class="btn ghost" id="feat-start">Nur Ligen + Training</button><button type="button" class="btn ghost" id="feat-all">Alles an</button></div></form></details>
    <div class="card"><h2>Offline-Turniere live übertragen</h2>
      <p class="muted">Für eigene Turniere mit dem Offline-Programm: Übertragung anlegen, dann in der Turnier-Zentrale „Mit DartPulse verbinden“ klicken und den angezeigten Code hier mit „PC verbinden“ bestätigen. Nur gekoppelte PCs können senden. (Vereine mit Freigabe verbinden ihren PC selbst unter „Offline-Modus“.)</p>
      ${offEvents.length ? `<ul class="list">${offEvents.map(e => `<li style="flex-wrap:wrap"><div style="flex:1;min-width:200px"><b>${esc(e.name)}</b><br>
        <small class="muted">${e.pushed_at ? `zuletzt gesendet ${fmtDT(e.pushed_at)}` : 'noch nichts empfangen'}</small></div>
        <span class="muted">${devsOf(e.id).length ? `${devsOf(e.id).length} PC${devsOf(e.id).length > 1 ? 's' : ''} verbunden` : 'kein PC verbunden'}</span>
        <button class="btn small" data-offpair="${e.id}">PC verbinden</button>${devsOf(e.id).length ? `<button class="btn small ghost" data-offunpair="${e.id}">PCs trennen</button>` : ''}
        <a class="btn small" href="#/turnier-live/${e.id}">Live-Seite</a><button class="btn small ghost" data-offdel="${e.id}" title="Löschen">✕</button></li>`).join('')}</ul>` : ''}
      <form id="foff" class="row" style="margin-top:10px"><input name="name" placeholder="Name, z. B. Musterstädter Winter-Cup" maxlength="60" style="max-width:300px"><button class="btn primary">Übertragung anlegen</button></form></div>
    <div class="card"><h2>Fehlermeldungen ${openBugs.length ? `<span class="badge red">${openBugs.length}</span>` : ''}</h2>
      ${bugs.length ? `<ul class="list buglist">${bugs.slice(0, 30).map(b => `<li class="${b.status === 'done' ? 'done' : ''}">
        <div style="min-width:0;flex:1"><b>${esc(pname(b.user_id))}</b> <small class="muted">${fmtDT(b.created_at)} · ${esc(b.page || '')}</small>
          <div class="bugtext">${esc(b.text)}</div>
          ${b.info && Object.keys(b.info).length ? `<details><summary class="muted"><small>Technische Angaben${b.info.errors?.length ? ` (${b.info.errors.length} Fehler)` : ''}</small></summary><pre class="techpre">${esc(JSON.stringify(b.info, null, 2))}</pre></details>` : ''}
          ${b.note ? `<small class="muted">Antwort: ${esc(b.note)}</small>` : ''}</div>
        ${b.status === 'done' ? '<span class="badge green">erledigt</span>' : `<button class="btn small" data-bugdone="${b.id}">Erledigt</button>`}
        <button class="btn small ghost" data-bugdel="${b.id}" title="Löschen">✕</button></li>`).join('')}</ul>`
        : '<div class="empty">Keine Meldungen. Spieler melden Fehler über das ⚑ oben rechts.</div>'}</div>
    <div class="grid c2">
      <div class="card"><h2>Neue Liga-Saison</h2>
        <p class="muted">Spieler melden sich selbst an. Beim Start verteilt die Seite alle zufällig auf Ligen mit höchstens <b>8 Spielern</b> – jeder gegen jeden mit Hin- und Rückspiel.</p>
        <form id="fs">
          <div class="field"><label>Name</label><input name="name" required maxlength="60" placeholder="z. B. Frühjahr 2027"></div>
          <div class="fields"><div><label>Start</label><input type="date" name="start_date" value="${isoDate(s0)}" required></div>
            <div><label>Ende (3 Monate)</label><input type="date" name="end_date" value="${isoDate(e0)}" required></div>
            <div><label>Max. Spieler je Liga</label><select name="max">${[4, 5, 6, 7, 8].map(v => `<option ${v === 8 ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
          <div class="fields" style="margin-top:12px">
            <div><label>Einteilung</label><select name="ranked"><option value="1">nach Stärke (Einstufung / Auf- und Abstieg)</option><option value="0">zufällig</option></select></div>
            <div><label>Vorsaison (für Auf- und Abstieg)</label><select name="prev"><option value="">keine</option>${seasons.filter(x => x.status !== 'signup').sort((a, b) => b.start_date.localeCompare(a.start_date)).map((x, i) => `<option value="${x.id}" ${i === 0 ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
            <div><label>Auf-/Absteiger je Liga</label><select name="promote">${[0, 1, 2, 3].map(v => `<option ${v === 2 ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
          <div class="fields" style="margin-top:12px">
            <div><label>Teilnehmer</label><select name="format" id="sformat"><option value="single">Einzel</option><option value="double">Doppel (2er-Teams)</option><option value="team">Mannschaften</option></select></div>
            <div class="tfmt hidden"><label>Einzel je Begegnung</label><select name="tsingles">${[2, 3, 4, 5, 6, 8].map(v => `<option ${v === 4 ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
            <div class="tfmt hidden"><label>Doppel je Begegnung</label><select name="tdoubles">${[0, 1, 2, 3].map(v => `<option ${v === 2 ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
          <div class="field" style="margin-top:12px">${gameModeFields()}</div>
${CONFIG.kostenlos ? '' : `          <fieldset class="feeset"><legend>Teilnahmegebühr (optional)</legend>
            <div class="fields"><div><label>Gebühr pro Spieler (€)</label><input name="fee" type="number" min="0" step="0.5" value="0"></div>
              <div><label>Dein PayPal.me-Name</label><input name="paypal" placeholder="z. B. chrissi9290"></div></div>
            <label class="row" style="color:var(--text)"><input type="checkbox" name="feeActive"> Gebühr ab sofort verlangen</label>
            <p class="muted" style="margin:4px 0 0"><small>Ohne Haken wird die Gebühr nur hinterlegt und ist für Spieler noch unsichtbar. Du kannst sie später bei der Saison einschalten.</small></p></fieldset>`}
          <div class="field"><label>Infos für die Spieler (optional)</label><textarea name="desc" rows="2"></textarea></div>
          <button class="btn primary">Saison anlegen & Anmeldung öffnen</button>
        </form></div>

      <div class="stack">
        <div class="card"><h2>Saisons</h2>
          ${openS.length ? `<ul class="list">${openS.map(x => `<li><div><a href="#/ligen">${esc(x.name)}</a><br><small class="muted">${fmtDate(x.start_date)} – ${fmtDate(x.end_date)}</small></div><span class="spacer"></span>
            ${CONFIG.kostenlos ? '' : `${+x.entry_fee > 0 ? `<span class="badge ${x.fee_active ? 'gold' : ''}">${x.fee_active ? 'Gebühr' : 'Gebühr geplant'} ${(+x.entry_fee).toLocaleString('de-DE')} €</span>` : ''}
            <button class="btn small ghost" data-fee="${x.id}">Gebühr</button>`}
            <span class="badge">${smem.filter(m => m.season_id === x.id).length} angemeldet</span>${badge(x.status)}</li>`).join('')}</ul>` : '<div class="empty">Keine offene Saison.</div>'}
          <p class="muted"><small>Starten (Auslosen) und Löschen geht auf der Seite <a href="#/ligen">Ligen</a>.</small></p></div>
        <div class="card"><h2>Turniere</h2>
          ${openT.length ? `<ul class="list">${openT.map(x => `<li><div><a href="#/turnier/${x.id}">${esc(x.name)}</a><br><small class="muted">${fmtDateLong(x.date)}</small></div><span class="spacer"></span>
            <a class="btn small" href="#/vorort/${x.id}" title="Vor-Ort-Leitstand mit bis zu 6 Boards">📺 Vor Ort</a>
            <span class="badge">${tmem.filter(m => m.tournament_id === x.id).length}${x.max_players ? '/' + x.max_players : ''} angemeldet</span>${badge(x.status)}</li>`).join('')}</ul>` : '<div class="empty">Kein Turnier geplant.</div>'}</div>
      </div>
    </div>

    <div class="card" id="nlcard"></div>
    <div class="card" id="certcard"></div>
    <div class="card" id="ofrcard"></div>

    <div class="card"><h2>Push & E-Mail einrichten</h2>
      <p class="muted" style="margin-top:0">Damit Push-Nachrichten auch bei geschlossener Seite aufs Handy kommen, braucht es ein Schlüsselpaar und die Edge Function „notify“ (Anleitung im README).</p>
      <button class="btn" id="vapid">Schlüsselpaar erzeugen</button><div id="vapidout"></div></div>

    <div class="card"><h2>Datensicherung</h2>
      <p class="muted" style="margin-top:0">Lädt alle Spieler, Teams, Saisons, Ligen, Turniere, Spiele, Statistiken, Nachrichten und Sperren als eine Datei herunter. Mach das am besten nach jedem Spieltag und vor jedem Saisonwechsel.</p>
      <div class="row"><button class="btn primary" id="bkdown">Sicherung herunterladen</button>
        <label class="btn ghost" style="cursor:pointer">Sicherung einspielen …<input type="file" id="bkup" accept=".json,application/json" hidden></label></div>
      <p class="muted"><small>Beim Einspielen werden Einträge mit gleicher Kennung überschrieben und fehlende ergänzt. Gelöscht wird nichts. Benachrichtigungen werden dabei nicht verschickt.</small></p>
      <div id="bkout"></div></div>

    <div class="card"><h2>Spieler & Admins</h2>
      <form id="fnewp" class="row" style="margin-bottom:12px"><input name="name" placeholder="Name eines neuen Spielers" maxlength="30" required style="flex:1;min-width:200px"><button class="btn primary">Spieler anlegen</button></form>
      <p class="muted" style="margin-top:-4px"><small>Angelegte Spieler haben kein eigenes Login. Du kannst sie in Saisons und Turniere eintragen und ihre Ergebnisse eintragen.</small></p>
      <div class="tablewrap"><table><thead><tr><th>Spieler</th><th>Rolle</th><th>Fair Play</th><th>Einstufung</th><th></th></tr></thead><tbody>
      ${plist.map(p => `<tr><td><a href="#/statistik/${p.id}">${esc(p.name)}</a></td><td>${p.is_admin ? '<span class="badge gold">Admin</span>' : p.managed ? '<span class="badge">ohne Login</span>' : '<span class="muted">Spieler</span>'}</td>
        <td>${activeBan(sanctions, p.id) ? '<span class="badge red">gesperrt</span> ' : ''}${warnings(sanctions, p.id).length ? `<span class="badge gold">${warnings(sanctions, p.id).length}× verwarnt</span> ` : ''}${ns.get(p.id) ? `<small class="muted">${ns.get(p.id)}× kampflos</small> ` : ''}<button class="btn small ghost" data-sanc="${p.id}">Maßnahme</button></td>
        <td><input type="number" step="0.1" min="0" max="180" value="${p.placement_avg ?? ''}" placeholder="Ø" data-plc="${p.id}" style="width:90px;padding:4px 8px" title="Einstufungs-Average (leer = keine)"></td>
        <td class="num">${p.id === auth.user.id ? '<small class="muted">du</small>' : `${p.managed ? '' : `<button class="btn small" data-adm="${p.id}" data-v="${p.is_admin ? 0 : 1}">${p.is_admin ? 'Admin entziehen' : 'zum Admin machen'}</button>`}
          <button class="btn small danger" data-delp="${p.id}">Löschen</button>`}</td></tr>`).join('')}
      </tbody></table></div></div>`;

    $('#newt').onclick = createTournamentDialog;
    $('#preview').onchange = e => { setPreview(e.target.checked); toast(e.target.checked ? 'Vorschau an – gesperrte Bereiche siehst nur du' : 'Vorschau aus – du siehst die Seite wie die Spieler'); };
    $('#foff').onsubmit = async e => {
      e.preventDefault();
      try {
        await db.insert('offline_events', { name: e.target.name.value.trim() || 'Offline-Turnier', created_by: auth.user.id });
        toast('Übertragung angelegt – jetzt den Turnier-PC verbinden'); draw();
      } catch (err) { fail(/offline_event/.test(err.message || '') ? new Error('Bitte zuerst das neue SQL (Update 13) in Supabase ausführen.') : err); }
    };
    $$('[data-offpair]').forEach(b => b.onclick = async () => {
      const code = (prompt('Code vom Turnier-PC (steht unter „Live im Internet“):') || '').trim(); if (!code) return;
      try { const r = await rpc('offline_pair_confirm', { p_code: code, p_event: b.dataset.offpair }); if (r?.error) throw new Error(r.error); toast(`${r?.label || 'Turnier-PC'} verbunden`); draw(); } catch (err) { fail(err); }
    });
    $$('[data-offunpair]').forEach(b => b.onclick = async () => {
      if (!await confirmBox('Alle PCs dieser Übertragung trennen? Sie können dann nichts mehr senden.')) return;
      try { for (const d of devsOf(b.dataset.offunpair)) await db.remove('offline_devices', d.id); draw(); } catch (err) { fail(err); }
    });
    $$('[data-offdel]').forEach(b => b.onclick = async () => { if (await confirmBox('Übertragung löschen? Die Live-Seite ist dann weg.')) { try { await db.remove('offline_events', b.dataset.offdel); draw(); } catch (e) { fail(e); } } });
    const ff = $('#ffeat');
    ff.onsubmit = async e => {
      e.preventDefault();
      try { await saveFeatures(Object.fromEntries(FEATURES.map(f => [f.key, ff.elements[f.key].checked]))); toast('Gespeichert – gilt sofort für alle'); draw(); }
      catch (err) { fail(err.message?.includes('app_settings') ? new Error('Bitte zuerst das neue SQL (Update 12) in Supabase ausführen.') : err); }
    };
    $('#feat-start').onclick = () => FEATURES.forEach(f => { ff.elements[f.key].checked = ['ligen', 'training'].includes(f.key); });
    $('#feat-all').onclick = () => FEATURES.forEach(f => { ff.elements[f.key].checked = true; });
    $$('[data-bugdone]').forEach(b => b.onclick = () => {
      const close = openModal(`<h2>Als erledigt markieren</h2><form id="fbd"><div class="field"><label>Kurze Antwort an den Melder (optional)</label><input name="note" maxlength="200" placeholder="z. B. Behoben – bitte Seite neu laden"></div>
        <div class="row"><button class="btn primary">Erledigt</button><button type="button" class="btn ghost" data-close>Abbrechen</button></div></form>`);
      document.getElementById('fbd').onsubmit = async e => { e.preventDefault(); try { await db.update('bug_reports', b.dataset.bugdone, { status: 'done', note: e.target.note.value.trim() || null }); close(); draw(); } catch (err) { fail(err); } };
    });
    $$('[data-bugdel]').forEach(b => b.onclick = async () => { if (await confirmBox('Meldung löschen?')) { try { await db.remove('bug_reports', b.dataset.bugdel); draw(); } catch (e) { fail(e); } } });
    $$('[data-fee]').forEach(b => b.onclick = () => {
      const se = openS.find(x => x.id === b.dataset.fee);
      const close = openModal(`<h2>Teilnahmegebühr: ${esc(se.name)}</h2><form id="ffee">
        <div class="fields"><div><label>Gebühr pro Spieler (€)</label><input name="fee" type="number" min="0" step="0.5" value="${+se.entry_fee || 0}"></div>
          <div><label>PayPal.me-Name</label><input name="paypal" value="${esc(se.paypal || '')}"></div></div>
        <label class="row" style="color:var(--text)"><input type="checkbox" name="active" ${se.fee_active ? 'checked' : ''}> Gebühr verlangen (für Spieler sichtbar, Anmeldung gilt erst nach Zahlung)</label>
        <div class="row" style="margin-top:12px"><button class="btn primary">Speichern</button><button type="button" class="btn ghost" data-close>Abbrechen</button></div></form>`);
      $('#ffee').onsubmit = async e => {
        e.preventDefault(); const f = e.target;
        if (f.active.checked && +f.fee.value > 0 && !f.paypal.value.trim()) return toast('Bitte deinen PayPal.me-Namen eintragen', true);
        try { await db.update('seasons', se.id, { entry_fee: +f.fee.value || 0, paypal: f.paypal.value.trim().replace(/^.*paypal\.me\//i, '') || null, fee_active: f.active.checked && +f.fee.value > 0 }); toast('Gebühr gespeichert'); close(); draw(); } catch (err) { fail(err); }
      };
    });
    $$('[data-sanc]').forEach(b => b.onclick = () => sanctionDialog(b.dataset.sanc, sanctions.filter(s => s.player_id === b.dataset.sanc), draw));
    $('#sformat').onchange = e => $$('.tfmt').forEach(x => x.classList.toggle('hidden', e.target.value !== 'team'));
    $('#bkdown').onclick = async e => {
      const btn = e.target; btn.disabled = true;
      try {
        const b = await createBackup(t => { btn.textContent = `Lade ${t} …`; });
        downloadJson(b, backupName());
        $('#bkout').innerHTML = `<p class="muted"><small>Gesichert: ${esc(summarize(b))}</small></p>`;
        toast('Sicherung heruntergeladen');
      } catch (err) { fail(err); } finally { btn.disabled = false; btn.textContent = 'Sicherung herunterladen'; }
    };
    $('#bkup').onchange = async e => {
      const file = e.target.files[0]; e.target.value = ''; if (!file) return;
      try {
        const b = validateBackup(JSON.parse(await file.text()));
        if (!await confirmBox(`Sicherung vom ${new Date(b.created_at).toLocaleString('de-DE')} einspielen? (${summarize(b)})`)) return;
        if (!await confirmBox('Letzte Bestätigung: Vorhandene Einträge mit gleicher Kennung werden überschrieben.')) return;
        const res = await restoreBackup(b);
        const skipped = Object.entries(res || {}).filter(([, v]) => v.skipped).map(([k, v]) => `${k}: ${v.skipped}`);
        $('#bkout').innerHTML = `<p>Eingespielt.${skipped.length ? ` <span class="muted">Übersprungen (z. B. gelöschte Konten): ${esc(skipped.join(', '))}</span>` : ''}</p>`;
        await refreshPlayers(); toast('Sicherung eingespielt');
      } catch (err) { fail(err); }
    };
    mountNewsletterAdmin($('#nlcard')).catch(fail);
    import('../certificates.js').then(m => m.mountCertificateAdmin($('#certcard'))).catch(fail);
    import('./offlinereq.js').then(m => m.mountOfflineAdmin($('#ofrcard'))).catch(fail);
    $('#vapid').onclick = async () => {
      const k = await generateVapidKeys();
      $('#vapidout').innerHTML = `<div class="field" style="margin-top:12px"><label>Öffentlicher Schlüssel → in js/config.js bei vapidPublicKey und als Secret VAPID_PUBLIC_KEY</label><input readonly value="${k.publicKey}" onclick="this.select()"></div>
        <div class="field"><label>Privater Schlüssel → nur als Secret VAPID_PRIVATE_KEY in Supabase (nicht weitergeben!)</label><input readonly value="${k.privateKey}" onclick="this.select()"></div>
        <p class="muted"><small>Die Schlüssel werden nur hier in deinem Browser erzeugt und nirgends gespeichert. Kopiere beide jetzt.</small></p>`;
    };
    $('#fs').onsubmit = async e => {
      e.preventDefault(); const f = e.target;
      if (f.end_date.value <= f.start_date.value) return toast('Ende muss nach dem Start liegen', true);
      try {
        await db.insert('seasons', { name: f.name.value.trim(), description: f.desc.value.trim(), start_date: f.start_date.value, end_date: f.end_date.value,
          max_per_league: +f.max.value, game_mode: readGameMode(f), owner_id: auth.user.id, status: 'signup',
          ranked: f.ranked.value === '1', prev_season_id: f.prev.value || null, promote: +f.promote.value,
          ...(f.fee && +f.fee.value > 0 ? { entry_fee: +f.fee.value, paypal: f.paypal.value.trim().replace(/^.*paypal\.me\//i, '') || null, fee_active: f.feeActive.checked } : {}),
          ...(f.format.value !== 'single' ? { format: f.format.value } : {}),
          ...(f.format.value === 'team' ? { team_format: { singles: +f.tsingles.value, doubles: +f.tdoubles.value } } : {}) });
        toast('Saison angelegt – Spieler können sich jetzt anmelden'); location.hash = '#/ligen';
      } catch (err) { fail(err); }
    };
    $('#fnewp').onsubmit = async e => {
      e.preventDefault(); const name = e.target.name.value.trim();
      if (plist.some(p => p.name.toLowerCase() === name.toLowerCase())) return toast('Diesen Namen gibt es schon', true);
      try { await db.insert('profiles', { name, managed: true }); await refreshPlayers(); toast(`${name} angelegt`); } catch (err) { fail(err); }
    };
    $$('[data-plc]').forEach(inp => inp.onchange = async () => {
      const v = inp.value === '' ? null : +inp.value;
      try { await db.update('profiles', inp.dataset.plc, { placement_avg: v, placement_at: v == null ? null : new Date().toISOString() }); await refreshPlayers(); toast('Einstufung gespeichert'); } catch (err) { fail(err); }
    });
    $$('[data-delp]').forEach(b => b.onclick = async () => {
      const p = plist.find(x => x.id === b.dataset.delp);
      if (!await confirmBox(`${p.name} wirklich löschen? Das Konto und die Anmeldungen werden entfernt.`)) return;
      if (!await confirmBox(`Letzte Bestätigung: ${p.name} endgültig löschen?`)) return;
      try { await rpc('admin_delete_player', { pid: p.id }); await refreshPlayers(); toast(`${p.name} gelöscht`); draw(); } catch (err) { fail(err); }
    });
    $$('[data-adm]').forEach(b => b.onclick = async () => {
      const on = b.dataset.v === '1';
      if (!await confirmBox(on ? 'Diesem Spieler Admin-Rechte geben?' : 'Admin-Rechte entziehen?')) return;
      try { await db.update('profiles', b.dataset.adm, { is_admin: on }); } catch (err) { fail(err); }
    });
  };
  await draw();
  return autoRefresh(['seasons', 'season_members', 'tournaments', 'tournament_members', 'profiles', 'matches', 'sanctions', 'bug_reports'], draw);
}

// Verwarnen, sperren, Sperre aufheben
function sanctionDialog(pid, history, redraw) {
  const hist = history.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const close = openModal(`<h2>Fair Play: ${esc(pname(pid))}</h2>
    <form id="fsanc">
      <div class="fields"><div><label>Maßnahme</label><select name="type"><option value="warning">Verwarnung</option><option value="ban">Sperre</option></select></div>
        <div id="banlen" class="hidden"><label>Dauer</label><select name="days"><option value="7">1 Woche</option><option value="30">1 Monat</option><option value="90" selected>3 Monate (eine Saison)</option><option value="0">unbefristet</option></select></div></div>
      <div class="field"><label>Grund (sieht der Spieler)</label><input name="reason" required maxlength="200" placeholder="z. B. zum dritten Mal nicht zum Termin erschienen"></div>
      <div class="row"><button class="btn primary">Speichern</button><button type="button" class="btn ghost" data-close>Abbrechen</button></div>
    </form>
    ${hist.length ? `<h3>Verlauf</h3><ul class="list">${hist.map(s => `<li><span class="badge ${s.type === 'ban' ? 'red' : 'gold'}">${s.type === 'ban' ? 'Sperre' : 'Verwarnung'}</span>
      <div>${esc(s.reason || '–')}<br><small class="muted">${fmtDate(s.created_at)}${s.type === 'ban' ? ` · ${s.until ? `bis ${fmtDate(s.until)}` : 'unbefristet'}` : ''}${s.lifted_at ? ` · aufgehoben am ${fmtDate(s.lifted_at)}` : ''}</small></div>
      <span class="spacer"></span>${!s.lifted_at && (s.type === 'warning' || isActiveBan(s)) ? `<button class="btn small ghost" data-lift="${s.id}">aufheben</button>` : ''}</li>`).join('')}</ul>` : '<p class="muted">Bisher keine Maßnahmen.</p>'}`);
  const f = $('#fsanc');
  f.type.onchange = () => $('#banlen').classList.toggle('hidden', f.type.value !== 'ban');
  f.onsubmit = async e => {
    e.preventDefault();
    const ban = f.type.value === 'ban', days = +f.days.value;
    if (ban && !await confirmBox(`${pname(pid)} ${days ? `für ${days} Tage` : 'unbefristet'} sperren? Anmeldungen und neue Spiele sind dann nicht möglich.`)) return;
    try {
      await db.insert('sanctions', { player_id: pid, type: f.type.value, reason: f.reason.value.trim(), until: ban && days ? new Date(Date.now() + days * 864e5).toISOString() : null, created_by: auth.user.id });
      toast(ban ? 'Spieler gesperrt' : 'Verwarnung ausgesprochen'); close(); redraw();
    } catch (err) { fail(err); }
  };
  $$('[data-lift]').forEach(b => b.onclick = async () => {
    try { await db.update('sanctions', b.dataset.lift, { lifted_at: new Date().toISOString() }); toast('Aufgehoben'); close(); redraw(); } catch (err) { fail(err); }
  });
}
