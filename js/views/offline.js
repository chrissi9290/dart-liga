// Offline-Turnier: Startseite (Verbindung, Boards, Daten), Spielerliste und PIN-Anmeldung
import { db, auth, pname, players, lanApi, refreshPlayers, onTablets, onOnlineStatus } from '../store.js';
import { esc, $, $$, toast, fail, confirmBox, autoRefresh, badge, fmtDateLong } from '../ui.js';
import { CONFIG } from '../config.js';
const CONFIG_SITE = (CONFIG.siteUrl || 'DartPulse online').replace(/^https?:\/\//, '').replace(/\/$/, '');

const BOARD_KEY = 'dartpulse:mein-board';
export const myBoard = () => { try { return JSON.parse(localStorage.getItem(BOARD_KEY) || 'null'); } catch { return null; } };
const setMyBoard = v => v ? localStorage.setItem(BOARD_KEY, JSON.stringify(v)) : localStorage.removeItem(BOARD_KEY);

export async function renderLogin(main) {
  const info = await lanApi.info().catch(() => ({}));
  if (auth.isAdmin) { location.hash = '#/'; return; }
  main.innerHTML = `<div class="card" style="max-width:460px;margin:20px auto">
    <h1>Turnierleitung</h1>
    <p class="muted">Die PIN steht im schwarzen Fenster auf dem Turnier-PC. Mit PIN kann dieses Gerät Spiele starten, Ergebnisse eintragen und als Board-Bildschirm laufen.</p>
    <form id="fpin"><div class="field"><label for="pin">PIN</label><input id="pin" name="pin" inputmode="numeric" autocomplete="one-time-code" maxlength="8" required style="font-size:1.6rem;letter-spacing:.2em;text-align:center"></div>
      <button class="btn primary" style="width:100%">Anmelden</button></form>
    <p class="muted" style="margin-top:16px"><small>Ohne PIN kannst du Turniere und den <a href="#/ticker">Live-Ticker</a> ansehen.</small></p>
    ${info.version ? `<p class="muted"><small>Verbunden mit dem Turnier-PC (Version ${esc(info.version)}).</small></p>` : ''}</div>`;
  $('#pin').focus();
  $('#fpin').onsubmit = async e => {
    e.preventDefault();
    try { await lanApi.login(e.target.pin.value.trim()); toast('Angemeldet'); location.hash = '#/'; } catch (err) { fail(err); }
  };
}

const onlineLine = on => `<span class="dot ${on.lastError ? 'err' : on.lastOk ? 'on' : ''}"></span> ${on.lastError ? esc(on.lastError) : on.lastOk ? `Live – zuletzt gesendet ${new Date(on.lastOk).toLocaleTimeString('de-DE')}${on.tournament ? ` (${esc(on.tournament)})` : ''}` : 'Verbinde …'}`;

export async function renderHome(main) {
  if (!auth.isAdmin) {
    const ts = (await db.list('tournaments')).filter(t => t.status !== 'done');
    main.innerHTML = `<div class="hero"><h1>DartPulse Turnier</h1><p class="muted">Offline-Turnier im WLAN.</p>
      <div class="row"><a class="btn primary" href="#/login">Mit PIN anmelden</a><a class="btn" href="#/ticker">Live-Ticker</a><a class="btn" href="#/turniere">Turniere</a></div></div>
      ${ts.map(t => `<a class="card" href="#/turnier/${t.id}" style="display:block;color:inherit;text-decoration:none"><h2 class="mb0">${esc(t.name)}</h2><div class="muted">${fmtDateLong(t.date)}</div></a>`).join('')}`;
    return autoRefresh(['tournaments'], () => renderHome(main));
  }
  let pin = null; const info = await lanApi.info().catch(() => ({}));
  if (info.local) pin = await lanApi.pin().catch(() => null);
  const draw = async () => {
    const [ts, matches] = await Promise.all([db.list('tournaments'), db.list('matches')]);
    const active = ts.filter(t => t.status !== 'done').sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const done = ts.filter(t => t.status === 'done').sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const mb = myBoard();
    const gBoards = (await db.list('app_settings', { id: 'boards' }))[0]?.value || [];
    const st = await lanApi.status().catch(() => ({ boards: [], tablets: {} }));
    const on = await lanApi.online().catch(() => ({}));
    await loadQr();
    const hand = b => b.manual === true || !b.host;
    const adOk = b => st.boards.find(x => x.key === `${b.host}:${+b.port || 3180}`)?.status === 'connected';
    const tabOk = b => !!st.tablets?.[b.nr]?.online;
    const nPlayers = [...players.values()].filter(p => !p.is_team).length;
    const urls = (info.addresses || []).map(a => `http://${a.address}:${info.port}`);
    main.innerHTML = `<div class="pagehead"><h1>Turnier-Zentrale</h1><a class="btn primary" href="#/turniere">Turniere</a></div>
    ${mb?.nr && !info.local ? `<div class="hero" style="text-align:center"><div class="muted">Dieses Gerät ist</div><h1 style="margin:4px 0">Board ${mb.nr}</h1>
      <div class="row" style="justify-content:center"><a class="btn primary" style="font-size:1.3rem;padding:12px 28px" href="#/brett/${mb.nr}">Board-Bildschirm öffnen</a><button class="btn ghost" id="unboard">Zuordnung lösen</button></div></div>` : ''}
    <div class="card"><div class="row between"><h2 class="mb0">Boards</h2><div class="row"><a class="btn ${gBoards.length ? '' : 'primary'}" href="#/einrichtung">⚙ Einrichtung${gBoards.length ? '' : ' starten'}</a>${gBoards.length ? '<a class="btn" href="#/qr">QR-Codes für Tablets</a>' : ''}</div></div>
      ${gBoards.length ? `<table class="board-status"><thead><tr><th>Board</th><th>Autodarts</th><th>Tablet</th><th></th></tr></thead><tbody>${gBoards.map(b => `<tr>
        <td><b>${esc(b.name)}</b></td>
        <td>${hand(b) ? '⌨ ohne Autodarts <small class="muted">Eingabe am Tablet</small>' : `<span class="dot ${adOk(b) ? 'on' : 'err'}"></span> ${adOk(b) ? 'verbunden' : 'nicht erreichbar'} <small class="muted">${esc(b.host)}</small>`}</td>
        <td><span class="dot ${tabOk(b) ? 'on' : 'err'}"></span> ${tabOk(b) ? 'verbunden' : 'kein Tablet'}</td>
        <td><button class="btn small ghost" data-board="${b.nr}">Dieses Gerät</button></td></tr>`).join('')}</tbody></table>
        <p class="muted"><small>Tablets koppeln: QR-Code des Boards mit der Tablet-Kamera scannen. Grün = alles bereit.</small></p>`
      : '<p>Noch keine Boards eingerichtet. Der Assistent findet die Autodarts-Boards im Netzwerk und ordnet sie per Dart-Wurf zu – das dauert zwei Minuten. Ohne Autodarts geht es auch: Dann wird am Tablet gezählt.</p>'}</div>
    <div class="grid c2">
      <div class="card"><h2>Tablets verbinden</h2>
        ${info.local ? `<p>Tablets und Handys im selben WLAN öffnen im Browser:</p>
          ${urls.length ? urls.map(u => `<div class="bigurl">${esc(u)}</div>`).join('') : '<p class="fix-banner">Der PC ist mit keinem Netzwerk verbunden. Schließe ihn an den Router an oder verbinde ihn mit dem WLAN und starte den Server neu.</p>'}
          ${pin ? `<p style="margin-top:10px">PIN der Turnierleitung: <b class="bigpin">${esc(pin)}</b></p>` : ''}
          <p class="muted"><small>Ohne Internet: Router einfach einschalten, ein Internetanschluss ist nicht nötig. Am einfachsten koppelst du Tablets über die QR-Codes oben.</small></p>`
        : '<p>Dieses Gerät ist mit dem Turnier-PC verbunden und als Turnierleitung angemeldet.</p><button class="btn small ghost" id="logout">Abmelden</button>'}
      </div>
      <div class="card"><h2>Spieler</h2><p><b>${nPlayers}</b> Spieler in der Liste. Sie bleiben für weitere Turniere gespeichert.</p>
        <a class="btn" href="#/spieler">Spieler verwalten</a></div>
    </div>
    <h2>Laufende und geplante Turniere</h2>
    ${active.length ? active.map(t => {
      const boards = Array.isArray(t.boards) && t.boards.length ? t.boards : [{ nr: 1, name: 'Board 1' }];
      const open = matches.filter(m => m.tournament_id === t.id && !m.bye);
      return `<div class="card"><div class="row between"><h2 class="mb0"><a href="#/turnier/${t.id}">${esc(t.name)}</a></h2>${badge(t.status)}</div>
        <p class="muted">${fmtDateLong(t.date)} · ${open.filter(m => m.status === 'done').length} von ${open.length} Spielen beendet</p>
        <div class="row"><a class="btn" href="#/turnier/${t.id}">Turnierseite</a><a class="btn" href="#/vorort/${t.id}">📺 Leitstand</a><a class="btn" href="#/ticker/${t.id}?tv=1" target="_blank">Live-Ticker (Fernseher)</a></div>
        </div>`;
    }).join('') : '<div class="empty">Noch kein Turnier. <a href="#/turniere">Turnier anlegen</a></div>'}
    ${done.length ? `<details class="card"><summary>Beendete Turniere (${done.length})</summary><ul class="list" style="margin-top:8px">${done.map(t => `<li><a href="#/turnier/${t.id}">${esc(t.name)}</a><span class="spacer"></span><small class="muted">${fmtDateLong(t.date)}${t.winner ? ` · 🏆 ${esc(pname(t.winner))}` : ''}</small></li>`).join('')}</ul></details>` : ''}
    <div class="card"><h2>Live im Internet</h2>
      ${on.configured === false ? '<p class="muted">Keine Online-Adresse hinterlegt (js/config.js).</p>' : `
      <p class="muted">Spielstände, Gruppen und KO-Baum erscheinen live auf ${esc(CONFIG_SITE)} – für Zuschauer, Familie und alle, die nicht vor Ort sind. Dafür braucht <b>nur dieser PC</b> Internet, z. B. ein Handy per USB-Kabel („USB-Tethering“) oder einen Router mit Internet. Das Turnier selbst läuft auch ohne weiter; fehlt das Internet, wird später alles nachgeschickt.</p>
      ${on.paired ? `<p><span class="badge green">✓ Dieser PC ist mit DartPulse verbunden</span></p>
        <div class="row" style="margin:8px 0">${on.enabled ? '<button class="btn ghost" id="onstop">Übertragung stoppen</button>' : '<button class="btn primary" id="onstart">Übertragung starten</button>'}
          <button class="btn ghost small" id="unpair">Verbindung trennen</button></div>
        ${on.enabled ? `<p id="onstat">${onlineLine(on)}</p>` : ''}`
      : on.pairCode ? `<div class="pair-box"><p style="margin-top:0"><b>Jetzt bestätigen:</b> Auf <b>dartpulse.de → Offline-Modus</b> anmelden (mit dem freigegebenen Konto) und diesen Code eingeben – oder den QR-Code mit dem Handy scannen.</p>
          <div class="row" style="align-items:center;gap:20px"><div class="qr-card" style="max-width:170px;padding:8px">${qrMod.qrSvg(on.pairUrl, { size: 150 })}</div>
            <div><div class="pair-code">${esc(on.pairCode)}</div><small class="muted" id="pairleft">gültig bis ${new Date(on.pairExpires).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr · wartet auf Bestätigung …</small></div></div>
          <div class="row" style="margin-top:10px"><button class="btn ghost small" id="paircancel">Abbrechen</button></div></div>`
      : `<p>Einmalig diesen PC mit eurem DartPulse-Konto verbinden. Danach kann <b>nur dieser PC</b> euer Turnier übertragen – niemand sonst.</p>
        <div class="row" style="margin:8px 0"><button class="btn primary" id="pairstart">Mit DartPulse verbinden</button></div>
        ${on.lastError ? `<p class="fix-banner">${esc(on.lastError)}</p>` : ''}
        <p class="muted"><small>Dafür braucht der PC kurz Internet. Der Code, der dann erscheint, wird auf dartpulse.de bestätigt – angemeldet mit dem Konto, für das der Offline-Modus freigegeben ist. Ohne diese Bestätigung kann niemand etwas mit dem Code anfangen.</small></p>`}
      ${on.publicUrl ? `<div class="row" style="align-items:center;gap:16px"><div class="qr-card" style="max-width:170px;padding:8px">${qrMod.qrSvg(on.publicUrl, { size: 150 })}</div>
        <div><b>Link für Zuschauer:</b><br><span style="word-break:break-all">${esc(on.publicUrl)}</span><br><small class="muted">QR-Code auf den Fernseher oder ans Plakat – Zuschauer verfolgen alles am Handy.</small></div></div>` : ''}`}
    </div>
    <div class="card"><h2>Daten</h2>
      <p class="muted">Alles wird laufend auf dem Turnier-PC gespeichert (Ordner <code>daten</code>), dazu alle 10 Minuten eine Sicherung.</p>
      <div class="row"><a class="btn" href="/api/export" download>Sicherung herunterladen</a>
        <label class="btn ghost" style="cursor:pointer">Sicherung einspielen<input type="file" id="imp" accept=".json,application/json" hidden></label>
        <button class="btn ghost" id="wipe">Turniere löschen …</button></div></div>`;

    $$('[data-board]').forEach(b => b.onclick = () => { setMyBoard({ nr: +b.dataset.board }); location.hash = `#/brett/${b.dataset.board}`; });
    const ub = $('#unboard'); if (ub) ub.onclick = () => { setMyBoard(null); draw(); };
    const onBtn = (sel, body, msg) => { const b = $(sel); if (b) b.onclick = async () => { b.disabled = true; try { await lanApi.setOnline(body); if (msg) toast(msg); draw(); } catch (err) { fail(err); b.disabled = false; } }; };
    onBtn('#pairstart', { action: 'pair' });
    onBtn('#paircancel', { action: 'cancelPair' });
    onBtn('#onstart', { enabled: true }, 'Übertragung gestartet');
    onBtn('#onstop', { enabled: false });
    const up = $('#unpair'); if (up) up.onclick = async () => { if (await confirmBox('Verbindung trennen? Dieser PC kann dann nicht mehr übertragen, bis er neu gekoppelt ist.')) { try { await lanApi.setOnline({ action: 'unpair' }); draw(); } catch (err) { fail(err); } } };
    const lo = $('#logout'); if (lo) lo.onclick = () => { lanApi.logout(); location.hash = '#/'; };
    $('#imp').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (!data.tables) throw new Error('Das ist keine DartPulse-Sicherung');
        if (!await confirmBox('Sicherung einspielen? Alle jetzigen Daten werden ersetzt (vorher wird automatisch gesichert).')) return;
        await lanApi.import(data); toast('Sicherung eingespielt');
      } catch (err) { fail(err); }
    };
    $('#wipe').onclick = async () => {
      const keep = await confirmBox('Alle Turniere und Spiele löschen? (vorher wird automatisch gesichert)\n\nDie Spielerliste bleibt erhalten.');
      if (!keep) return;
      try { await lanApi.reset(true); toast('Gelöscht – Spieler sind noch da'); } catch (err) { fail(err); }
    };
  };
  await draw();
  const stopR = autoRefresh(['tournaments', 'matches', 'profiles', 'app_settings'], draw, 600);
  const offT = onTablets(() => draw());
  // Status der Übertragung nur in der Zeile aktualisieren (kommt alle paar Sekunden)
  const on0 = await lanApi.online().catch(() => ({}));
  let lastPaired = !!on0.paired, lastCode = on0.pairCode || null;
  const offO = onOnlineStatus(st => {
    // Kopplung bestätigt oder abgelaufen: Karte neu zeichnen
    if (!!st.paired !== lastPaired || (st.pairCode || null) !== lastCode) { lastPaired = st.paired; lastCode = st.pairCode; if (st.paired) toast('Verbunden – die Übertragung läuft'); return draw(); }
    lastPaired = st.paired; lastCode = st.pairCode;
    const el = $('#onstat'); if (el && st.enabled) el.innerHTML = onlineLine(st);
  });
  const poll = setInterval(draw, 15000);   // Ampeln aktuell halten
  return () => { stopR(); offT(); offO(); clearInterval(poll); };
}

// Spieler anlegen: mehrere Namen auf einmal, gegen Doppelte geschützt
export async function addPlayers(text) {
  const have = new Map([...players.values()].filter(p => !p.is_team).map(p => [p.name.trim().toLowerCase(), p]));
  const fresh = [];
  for (const raw of text.split(/[\n;,]+/)) {
    const name = raw.trim().replace(/\s+/g, ' ').slice(0, 40); if (!name) continue;
    const key = name.toLowerCase();
    if (have.has(key)) continue;
    const row = { name, managed: true }; fresh.push(row); have.set(key, row);
  }
  if (fresh.length) (await db.insert('profiles', fresh)).forEach(m => have.set(m.name.toLowerCase(), m));
  await refreshPlayers();
  // Reihenfolge wie eingegeben, ohne Doppelte
  const seen = new Set();
  return text.split(/[\n;,]+/).map(s => s.trim().replace(/\s+/g, ' ').toLowerCase()).filter(Boolean)
    .map(k => have.get(k)).filter(p => p?.id && !seen.has(p.id) && seen.add(p.id));
}

export async function renderPlayers(main) {
  if (!auth.isAdmin) { location.hash = '#/login'; return; }
  let filter = '';
  const draw = async () => {
    const [ms, tm] = await Promise.all([db.list('matches'), db.list('tournament_members')]);
    const list = [...players.values()].filter(p => !p.is_team).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    const used = new Set([...ms.flatMap(m => [m.p1, m.p2]), ...tm.map(x => x.player_id)]);
    const shown = list.filter(p => !filter || p.name.toLowerCase().includes(filter));
    main.innerHTML = `<div class="pagehead"><h1>Spieler (${list.length})</h1></div>
    <div class="grid c2">
      <div class="card"><h2>Neue Spieler</h2>
        <form id="fadd"><div class="field"><label for="names">Ein Name pro Zeile</label><textarea id="names" name="names" rows="8" placeholder="Max Mustermann&#10;Erika Musterfrau"></textarea></div>
        <button class="btn primary">Hinzufügen</button></form>
        <p class="muted"><small>Doppelte Namen werden erkannt und nicht neu angelegt.</small></p></div>
      <div class="card"><h2>Liste</h2>
        <input id="pfilter" placeholder="Suchen …" value="${esc(filter)}" style="margin-bottom:10px">
        <ul class="list">${shown.map(p => `<li><span>${esc(p.name)}</span><span class="spacer"></span>
          <button class="btn small ghost" data-ren="${p.id}">Umbenennen</button>
          ${used.has(p.id) ? '<small class="muted" title="hat schon gespielt">im Turnier</small>' : `<button class="btn small ghost" data-del="${p.id}">✕</button>`}</li>`).join('') || '<li class="muted">Keine Spieler.</li>'}</ul></div>
    </div>`;
    $('#fadd').onsubmit = async e => {
      e.preventDefault();
      try { const n = (await addPlayers(e.target.names.value)).length; toast(`${n} Spieler übernommen`); draw(); } catch (err) { fail(err); }
    };
    const pf = $('#pfilter'); pf.oninput = () => { filter = pf.value.trim().toLowerCase(); const pos = pf.selectionStart; draw().then(() => { const n = $('#pfilter'); n.focus(); n.setSelectionRange(pos, pos); }); };
    $$('[data-ren]').forEach(b => b.onclick = async () => {
      const p = players.get(b.dataset.ren); const name = prompt('Neuer Name', p.name);
      if (name && name.trim()) { try { await db.update('profiles', p.id, { name: name.trim().slice(0, 40) }); await refreshPlayers(); draw(); } catch (err) { fail(err); } }
    });
    $$('[data-del]').forEach(b => b.onclick = async () => {
      if (!await confirmBox(`${pname(b.dataset.del)} löschen?`)) return;
      try { await db.remove('profiles', b.dataset.del); await refreshPlayers(); draw(); } catch (err) { fail(err); }
    });
  };
  await draw();
}

/* ===================== Einrichtungs-Assistent ===================== */
// 1. Boards im Netz suchen  2. per Dart-Wurf zuordnen  3. speichern  4. QR-Codes für die Tablets
export async function renderSetup(main) {
  if (!auth.isAdmin) { location.hash = '#/login'; return; }
  await loadQr();
  const { AutodartsBoard } = await import('../autodarts.js');
  const saved = (await db.list('app_settings', { id: 'boards' }))[0]?.value || [];
  const HAND = 'hand';   // Board ohne Autodarts: Eingabe am Tablet
  const isHand = b => b.manual === true || !b.host;
  let found = saved.filter(b => !isHand(b)).map(b => ({ host: b.host, port: +b.port || 3180 }));   // bekannte zuerst
  let step = saved.length ? 2 : 1, scanning = false, scanMsg = '';
  let count = Math.max(1, saved.length || 1);
  let slots = saved.map(b => ({ key: isHand(b) ? HAND : `${b.host}:${+b.port || 3180}`, name: b.name }));
  let active = slots.findIndex(x => !x?.key); if (active < 0) active = slots.length < count ? slots.length : -1;
  const status = new Map(), conns = new Map();
  const key = f => `${f.host}:${f.port}`;

  const listen = () => {
    for (const f of found) {
      const k = key(f); if (conns.has(k)) continue;
      const ad = new AutodartsBoard({ host: f.host, port: f.port,
        onDart: () => onThrow(k), onTakeout: () => {},
        onStatus: (st, text) => { status.set(k, [st, text]); paintStatus(); } });
      ad.connect(); conns.set(k, ad);
    }
  };
  const stopAll = () => { conns.forEach(c => c.disconnect()); conns.clear(); };
  function onThrow(k) {
    if (step !== 2 || active < 0) { flash(k); return; }
    // Ein Board kann nur einmal vergeben werden – erneut geworfen: nur kurz aufleuchten lassen
    if (slots.some((s, i) => s?.key === k && i !== active)) { flash(k); return; }
    slots[active] = { key: k, name: slots[active]?.name || `Board ${active + 1}` };
    let next = -1; for (let i = 0; i < count; i++) if (!slots[i]?.key) { next = i; break; }
    active = next; draw();
  }
  function flash(k) { $$(`[data-fk="${k}"]`).forEach(el => { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }); }
  const dot = k => { const s = status.get(k)?.[0]; return `dot ${s === 'connected' ? 'on' : s === 'error' ? 'err' : ''}`; };
  const paintStatus = () => $$('[data-sk]').forEach(el => { el.className = dot(el.dataset.sk); });

  const draw = () => {
    const stepHead = (n, t) => `<div class="wz-step ${step === n ? 'on' : step > n ? 'done' : ''}"><span>${n}</span>${t}</div>`;
    main.innerHTML = `<div class="pagehead"><h1>Einrichtung</h1><a class="btn ghost" href="#/">Zur Zentrale</a></div>
      <div class="wz-steps">${stepHead(1, 'Boards suchen')}${stepHead(2, 'Per Dart zuordnen')}${stepHead(3, 'Tablets koppeln')}</div>
      ${step === 1 ? `<div class="card">
        <h2>Autodarts-Boards im Netzwerk suchen</h2>
        <p class="muted">Alle Autodarts-Rechner einschalten und mit dem Router verbinden. Dann suchen – das dauert ein paar Sekunden.</p>
        <button class="btn primary big" id="scan" ${scanning ? 'disabled' : ''}>${scanning ? 'Suche läuft …' : '🔍 Boards suchen'}</button>
        ${scanMsg ? `<p>${scanMsg}</p>` : ''}
        ${found.length ? `<ul class="list">${found.map(f => `<li data-fk="${key(f)}"><span class="${dot(key(f))}" data-sk="${key(f)}"></span> Autodarts <b>${esc(f.host)}</b><small class="muted">:${f.port}</small></li>`).join('')}</ul>
          <div class="row" style="margin-top:10px"><button class="btn primary" id="to2">Weiter: Boards zuordnen</button></div>` : ''}
        <div class="wz-hand"><b>Kein Autodarts?</b> Kein Problem: Die Boards werden dann am Tablet gezählt – Dart für Dart oder als Summe der Aufnahme.
          <div class="row" style="margin-top:8px"><label>Boards</label><select id="handcnt" style="width:auto">${[1, 2, 3, 4, 5, 6, 7, 8].map(n => `<option ${n === Math.max(count, 1) ? 'selected' : ''}>${n}</option>`).join('')}</select><button class="btn" id="tohand">⌨ Ohne Autodarts einrichten</button></div></div>
        <details style="margin-top:14px"><summary class="muted">Board nicht gefunden? IP von Hand eingeben</summary>
          <form id="fprobe" class="row" style="margin-top:8px"><input name="host" placeholder="192.168.178.51" style="max-width:200px" required><input name="port" type="number" value="3180" style="max-width:100px"><button class="btn">Prüfen und hinzufügen</button></form></details>
      </div>` : ''}
      ${step === 2 ? `<div class="card">
        <h2>${found.length ? 'Boards per Dart-Wurf zuordnen' : 'Boards ohne Autodarts'}</h2>
        <div class="row"><label>Wie viele Boards?</label><select id="cnt" style="width:auto">${[1, 2, 3, 4, 5, 6, 7, 8].map(n => `<option ${n === count ? 'selected' : ''}>${n}</option>`).join('')}</select>
          <span class="muted">${found.length ? `${found.length} Autodarts gefunden` : 'Gezählt wird am Tablet'}</span><span class="spacer"></span><button class="btn small ghost" id="allhand">⌨ Alle ohne Autodarts</button></div>
        ${active >= 0 ? `<div class="wz-call">🎯 Wirf jetzt einen Dart in das Board, das <b>${esc(slots[active]?.name || `Board ${active + 1}`)}</b> werden soll</div>`
          : '<div class="wz-call ok">✓ Alle Boards zugeordnet</div>'}
        <ul class="list wz-slots">${Array.from({ length: count }, (_, i) => {
          const sl = slots[i];
          return `<li class="${i === active ? 'now' : ''}"><input class="wz-name" data-name="${i}" value="${esc(sl?.name || `Board ${i + 1}`)}" maxlength="20">
            <span class="spacer"></span>${sl?.key === HAND ? '<span>⌨ Eingabe am Tablet</span>' : sl?.key ? `<span class="${dot(sl.key)}" data-sk="${sl.key}"></span> <span data-fk="${sl.key}">${esc(sl.key)}</span>` : '<span class="muted">noch nicht zugeordnet</span>'}
            <select data-pick="${i}" title="oder von Hand wählen"><option value="">von Hand …</option><option value="${HAND}" ${sl?.key === HAND ? 'selected' : ''}>ohne Autodarts (Eingabe am Tablet)</option>${found.map(f => `<option value="${key(f)}" ${sl?.key === key(f) ? 'selected' : ''}>${esc(key(f))}</option>`).join('')}</select>
            <button class="btn small ghost" data-redo="${i}" title="neu zuordnen">↺</button></li>`;
        }).join('')}</ul>
        <p class="muted"><small>${found.length ? 'Geh reihum und wirf in jedes Board einen Dart. Ein Board, das schon vergeben ist, leuchtet beim Wurf nur kurz auf. Danach die Darts wieder ziehen. ' : ''}Boards ohne Autodarts werden am Tablet gezählt – auch gemischt mit Autodarts-Boards.</small></p>
        <div class="row"><button class="btn ghost" id="back1">Zurück: neu suchen</button><button class="btn primary" id="save" ${slots.slice(0, count).every(s => s?.key) ? '' : 'disabled'}>Speichern und weiter</button></div>
      </div>` : ''}
      ${step === 3 ? qrSheetHtml(info, pin, savedBoards()) + `<div class="row noprint" style="margin-top:12px"><button class="btn primary" onclick="window.print()">🖨 QR-Codes drucken</button><a class="btn" href="#/">Fertig – zur Zentrale</a><button class="btn ghost" id="back2">Zurück</button></div>` : ''}`;

    const sc = $('#scan'); if (sc) sc.onclick = async () => {
      scanning = true; scanMsg = ''; draw();
      try {
        const res = await lanApi.scan();
        const known = new Set(found.map(key));
        res.forEach(f => { if (!known.has(key(f))) found.push(f); });
        scanMsg = res.length ? `<b>${res.length}</b> Autodarts gefunden.` : 'Kein Autodarts gefunden. Sind die Board-Rechner an und im selben Netzwerk? Sonst die IP von Hand eingeben.';
        if (res.length) count = Math.max(count, Math.min(8, res.length));
      } catch (e) { scanMsg = esc(e.message); } finally { scanning = false; draw(); listen(); }
    };
    const fp = $('#fprobe'); if (fp) fp.onsubmit = async e => {
      e.preventDefault();
      try {
        const r = await lanApi.probe(e.target.host.value.trim(), +e.target.port.value || 3180);
        if (!r.ok) return toast(`Unter ${r.host}:${r.port} antwortet kein Autodarts`, true);
        if (!found.some(f => key(f) === key(r))) found.push({ host: r.host, port: r.port });
        draw(); listen();
      } catch (err) { fail(err); }
    };
    const t2 = $('#to2'); if (t2) t2.onclick = () => { step = 2; if (active < 0) active = slots.findIndex((s, i) => i < count && !s?.key); if (active < 0 && slots.length < count) active = slots.length; draw(); };
    const cnt = $('#cnt'); if (cnt) cnt.onchange = () => { count = +cnt.value; slots = slots.slice(0, count); active = -1; for (let i = 0; i < count; i++) if (!slots[i]?.key) { active = i; break; } draw(); };
    $$('[data-name]').forEach(inp => inp.onchange = () => { const i = +inp.dataset.name; slots[i] = { ...(slots[i] || {}), name: inp.value.trim() || `Board ${i + 1}` }; });
    $$('[data-pick]').forEach(sel => sel.onchange = () => {
      const i = +sel.dataset.pick; if (!sel.value) return;
      if (sel.value !== HAND) slots = slots.map((s, j) => j !== i && s?.key === sel.value ? { ...s, key: null } : s);
      slots[i] = { ...(slots[i] || {}), key: sel.value, name: slots[i]?.name || `Board ${i + 1}` };
      active = -1; for (let j = 0; j < count; j++) if (!slots[j]?.key) { active = j; break; } draw();
    });
    $$('[data-redo]').forEach(b => b.onclick = () => { const i = +b.dataset.redo; slots[i] = { ...(slots[i] || {}), key: null }; active = i; draw(); });
    const toHand = n => { count = n; slots = Array.from({ length: n }, (_, i) => ({ key: HAND, name: slots[i]?.name || `Board ${i + 1}` })); active = -1; step = 2; draw(); };
    const th = $('#tohand'); if (th) th.onclick = () => toHand(+$('#handcnt').value || 1);
    const ah = $('#allhand'); if (ah) ah.onclick = () => toHand(count);
    const b1 = $('#back1'); if (b1) b1.onclick = () => { step = 1; draw(); };
    const b2 = $('#back2'); if (b2) b2.onclick = () => { step = 2; draw(); };
    const sv = $('#save'); if (sv) sv.onclick = async () => {
      const boards = slots.slice(0, count).map((s, i) => {
        if (s.key === HAND) return { nr: i + 1, name: s.name || `Board ${i + 1}`, host: '', port: 3180, manual: true };
        const [host, port] = s.key.split(':'); return { nr: i + 1, name: s.name || `Board ${i + 1}`, host, port: +port || 3180 }; });
      try {
        const row = (await db.list('app_settings', { id: 'boards' }))[0];
        if (row) await db.update('app_settings', 'boards', { value: boards, updated_at: new Date().toISOString() });
        else await db.insert('app_settings', { id: 'boards', value: boards, updated_at: new Date().toISOString() });
        // laufende und geplante Turniere übernehmen die neue Aufstellung
        for (const t of (await db.list('tournaments')).filter(t => t.status !== 'done' && Array.isArray(t.boards) && t.boards.length)) await db.update('tournaments', t.id, { boards });
        savedList = boards;
        if (!pin) pin = info.local ? await lanApi.pin().catch(() => null) : lanApi.storedPin();
        step = 3; draw(); toast('Boards gespeichert');
      } catch (err) { fail(err); }
    };
    paintStatus();
  };
  let savedList = saved;
  const savedBoards = () => savedList;
  const info = await lanApi.info().catch(() => ({}));
  let pin = info.local ? await lanApi.pin().catch(() => null) : lanApi.storedPin();
  draw();
  listen();
  return () => stopAll();
}

/* ===================== QR-Codes zum Koppeln ===================== */
let qrMod = null;
function qrSheetHtml(info, pin, boards) {
  const addr = (info.addresses || [])[0]?.address || location.hostname;
  const base = `http://${addr}:${info.port || location.port || 8080}`;
  if (!qrMod) return '<p class="muted">Lade QR-Codes …</p>';
  return `<div class="card qr-sheet"><h2 class="noprint">Tablets koppeln</h2>
    <p class="muted noprint">Kamera des Tablets auf den QR-Code des Boards halten und den Link öffnen – das Tablet meldet sich an und ist sofort der Board-Bildschirm. Am besten ausdrucken und an die Boards kleben.</p>
    <div class="qr-grid">${boards.map(b => {
      const url = `${base}/#/koppeln/${b.nr}${pin ? `?k=${encodeURIComponent(pin)}` : ''}`;
      return `<div class="qr-card"><div class="qr-title">${esc(b.name)}</div>${qrMod.qrSvg(url, { size: 220 })}<div class="qr-url">${esc(url.replace(/\?k=.*/, ''))}</div></div>`;
    }).join('')}</div>
    ${boards.length ? '' : '<div class="empty">Noch keine Boards eingerichtet.</div>'}</div>`;
}
export async function loadQr() { qrMod ||= await import('../vendor/qrcode.js'); }

export async function renderQr(main) {
  if (!auth.isAdmin) { location.hash = '#/login'; return; }
  await loadQr();
  const info = await lanApi.info().catch(() => ({}));
  const pin = info.local ? await lanApi.pin().catch(() => null) : lanApi.storedPin();
  const boards = (await db.list('app_settings', { id: 'boards' }))[0]?.value || [];
  main.innerHTML = `<div class="pagehead noprint"><h1>QR-Codes</h1><div class="row"><button class="btn primary" onclick="window.print()">🖨 Drucken</button><a class="btn ghost" href="#/einrichtung">Einrichtung</a></div></div>${qrSheetHtml(info, pin, boards)}`;
}

/* ===================== Tablet koppeln (aus dem QR-Code) ===================== */
export async function renderPair(main, nr) {
  const k = new URLSearchParams(location.hash.split('?')[1] || '').get('k');
  const here = () => location.hash.startsWith('#/koppeln/');
  main.innerHTML = '<div class="card" style="text-align:center"><h2>Tablet wird gekoppelt …</h2></div>';
  try {
    localStorage.setItem('dartpulse:mein-board', JSON.stringify({ nr: +nr }));
    if (!auth.isAdmin) {
      if (!k) throw new Error('Im QR-Code fehlt die Anmeldung. Bitte PIN eingeben.');
      await lanApi.login(k);          // löst selbst ein Neuzeichnen aus
    }
    if (here()) location.replace(`#/brett/${nr}`);
  } catch (e) {
    if (here()) main.innerHTML = `<div class="card" style="text-align:center"><h2>Koppeln hat nicht geklappt</h2><p>${esc(e.message)}</p><a class="btn primary" href="#/login">PIN eingeben</a></div>`;
  }
}

// Board-Bildschirm ohne Turnier-Auswahl: nimmt automatisch das laufende Turnier
export async function renderBrett(main, nr) {
  if (!auth.isAdmin) { location.hash = '#/login'; return; }
  localStorage.setItem('dartpulse:mein-board', JSON.stringify({ nr: +nr }));
  const { renderBoard } = await import('./onsite.js');
  let inner = null, tidNow;
  const pick = async () => {
    const ts = (await db.list('tournaments')).filter(t => t.status !== 'done');
    const t = ts.find(t => t.status === 'running') || ts.sort((a, b) => (a.date || '').localeCompare(b.date || ''))[0];
    if ((t?.id || null) === tidNow) return;
    tidNow = t?.id || null;
    if (typeof inner === 'function') { try { inner(); } catch { } } inner = null;
    if (!t) {
      main.innerHTML = `<div class="hero" style="text-align:center;padding:50px 20px"><div class="muted">Dieses Tablet ist</div><h1 style="font-size:clamp(2.6rem,8vw,5rem);margin:6px 0">Board ${esc(nr)}</h1>
        <p class="muted">Wartet auf ein Turnier. Sobald die Turnierleitung eins anlegt, geht es hier von selbst weiter.</p></div>`;
      lanApi.hello(+nr, 'wartet');
      return;
    }
    inner = await renderBoard(main, t.id, nr);
  };
  await pick();
  const stop = autoRefresh(['tournaments'], pick, 800);
  const helloT = setInterval(() => { if (!tidNow) lanApi.hello(+nr, 'wartet'); }, 10000);
  return () => { stop(); clearInterval(helloT); if (typeof inner === 'function') inner(); };
}
