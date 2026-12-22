// Zählung: Wie kommen die Darts ins Spiel? Kamera-Zähler von ArrowMind –
// Handy (dieses Gerät filmt oder ein anderes Handy filmt) oder 3 Kameras an einem Raspberry Pi.
import { esc, $, toast } from '../ui.js';
import { getBoardSettings, saveBoardSettings, Counter, MODES, loadCam, arrowcamCmd, normCode, usesCode, acEntry, findAutodarts, lanBlockHint } from '../counter.js';
import { dartLabel } from '../x01.js';
import { getCaller, saveCaller, voices, say, words, SOUND_SLOTS, saveSound, hasSound } from '../caller.js';
import { boardSvg } from '../boardsvg.js';
import { captureSnap } from '../snapshots.js';
import { autodartsNotice } from '../notice.js';

const handyUrl = () => `${location.origin}${location.pathname}#/handykamera`;

export async function render(main) {
  let s = getBoardSettings();
  let test = null;
  const live = { status: 'off', text: '', darts: [], log: [] };
  const group = () => s.mode === 'pi' ? 'pi' : s.mode === 'autodarts' ? 'autodarts' : s.mode ? 'handy' : '';

  main.innerHTML = `<div class="pagehead"><h1>Zählung</h1><a class="btn" href="#/spielen">Zum Spielen →</a></div>
  ${autodartsNotice()}
  <p class="muted">Bei DartPulse zählt eine Kamera mit – der Kamera-Zähler von ArrowMind erkennt jeden Dart selbst. Erkennt er einen Dart falsch, korrigierst du die Aufnahme; im Spiel gegen andere bestätigt dein Gegner die Korrektur.</p>
  <div class="card"><h2>Womit filmst du dein Board?</h2>
    <div class="cnt-ways">
      <button type="button" class="cnt-way" data-group="handy"><b>📱 Handy</b><span>Ein Handy oder Tablet auf einem Stativ vor dem Board. Ohne Installation.</span></button>
      <button type="button" class="cnt-way" data-group="pi"><b>🎥 3 Kameras</b><span>1–3 USB-Kameras rund ums Board an einem Raspberry Pi oder Windows-PC – auch an einer vorhandenen Autodarts-Anlage. Am genauesten.</span></button>
      <button type="button" class="cnt-way" data-group="autodarts"><b>🎯 Autodarts-Board (lokal)</b><span>Deine vorhandene Autodarts-Anlage zählt: Board automatisch suchen oder IP eintragen, DartPulse übernimmt die Pfeile im eigenen Netz.</span></button>
    </div>
    <div id="csub"></div>
  </div>
  <div id="cbox"></div>
  <div class="card" id="clive"></div>
  <div class="card"><h2>Optionen</h2>
    <label class="row" style="color:var(--text)"><input type="checkbox" id="otake" ${s.takeoutMiss ? 'checked' : ''}> Beim Herausziehen fehlende Darts als daneben werten</label>
    <label class="row" style="color:var(--text)"><input type="checkbox" id="osnap" ${s.snapshots !== false ? 'checked' : ''}> Nach jeder Aufnahme ein Board-Foto speichern (für Korrekturen, 30 Tage – wenn dieses Gerät filmt)</label>
    <div class="row" style="margin-top:8px"><button type="button" class="btn small ghost" id="snaptest">Foto testen</button></div><div id="snapout"></div>
  </div>
  <div class="card" id="callercard"></div>`;

  const saveS = patch => { s = { ...getBoardSettings(), ...patch }; saveBoardSettings(s); };
  $('#otake').onchange = e => saveS({ takeoutMiss: e.target.checked });
  $('#osnap').onchange = e => saveS({ snapshots: e.target.checked });
  $('#snaptest').onclick = async () => {
    try { const img = await captureSnap({}); $('#snapout').innerHTML = `<img src="${img}" alt="Testfoto" style="max-width:260px;border-radius:10px;margin-top:8px">`; }
    catch (e) { $('#snapout').innerHTML = `<p class="muted">${esc(e.message)} – Fotos gibt es nur, während dieses Gerät filmt.</p>`; }
  };

  const stopTest = () => { if (test) { test.disconnect(); test = null; } };
  const startTest = () => {
    stopTest(); live.darts = []; live.log = [];
    test = new Counter({
      onDart: d => { live.darts.push(d); if (live.darts.length > 3) live.darts = [d]; live.log.unshift(dartLabel(d)); live.log = live.log.slice(0, 12); drawLive(); },
      onTakeout: () => { live.darts = []; live.log.unshift('— gezogen —'); drawLive(); },
      onStatus: (st, text) => { live.status = st; live.text = text; drawLive(); drawSnaps(); },
    });
    test.connect(); drawLive();
  };
  function drawLive() {
    const el = $('#clive'); if (!el) return;
    if (!s.mode) { el.innerHTML = '<h2>Test</h2><p class="muted">Wähle oben zuerst, womit du filmst.</p>'; return; }
    el.innerHTML = `<h2>Test</h2>
      <p class="row"><span class="dot ${live.status === 'connected' ? 'on' : live.status === 'error' ? 'err' : ''}"></span><span>${esc(live.text || 'nicht gestartet')}</span></p>
      <div class="row" style="gap:16px;align-items:flex-start;flex-wrap:wrap"><div style="width:220px">${boardSvg(live.darts)}</div>
        <div><b>Erkannt:</b><p>${live.log.map(esc).join(' · ') || '<span class="muted">Wirf ein paar Darts.</span>'}</p></div></div>
      <div class="row">${test ? '<button class="btn" id="tstop">Test beenden</button>' : '<button class="btn primary" id="tgo">Test starten</button>'}</div>`;
    const go = $('#tgo'); if (go) go.onclick = startTest;
    const st = $('#tstop'); if (st) st.onclick = () => { stopTest(); live.status = 'off'; live.text = ''; drawLive(); };
  }
  // Steuerung des gekoppelten Zählers (wie in ArrowMind): Gerät, wer zählt, Kameras einzeln, Gerät-Einstellungen
  const TXT = { aus: 'Nicht verbunden', verbinde: 'Verbinde …', online: 'Verbunden', bereit: 'Zählt', kalibriert: 'Kalibriert …', ausrichten: 'Ausrichten', verdeckt: 'Board verdeckt', fehler: 'Problem', offline: 'Antwortet nicht', pause: 'Autodarts zählt' };
  const cmd = (a, x = {}) => { if (!arrowcamCmd(normCode(s.arrowcam), a, x)) { toast('Gerät noch nicht verbunden – kurz warten', true); return false; } return true; };
  function drawSnaps() {
    const el = $('#cdev'); if (!el || !usesCode(s.mode)) return;
    const e = acEntry(normCode(s.arrowcam)), info = (e && e.info) || {}, handy = info.kind === 'handy' || s.mode === 'handycam';
    const st = e ? e.state : 'verbinde', cams = info.cams || [], snaps = (e && e.snaps) || {};
    const pause = info.state === 'pause';
    const tiles = cams.length ? cams.map(c => { const sn = snaps[c.id]; return `<div class="cnt-cam">${sn ? `<img src="data:image/jpeg;base64,${sn.jpg}" alt="Kamerabild ${esc(c.label)}">` : '<div class="cnt-noimg">kein Bild</div>'}
        <div class="row" style="justify-content:space-between;gap:6px;margin-top:6px"><b>${esc(c.label)}</b><span class="badge ${c.calibrated ? 'green' : ''}">${c.calibrated ? 'Ring ' + Math.round((c.q || 0) * 100) + ' %' : 'nicht kalibriert'}</span></div>
        ${c.msg && !c.calibrated ? `<p class="muted" style="margin:4px 0 0"><small>${esc(c.msg)}</small></p>` : ''}
        ${pause ? '' : `<div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><button class="btn small" data-ac="calibrate" data-cam="${esc(c.id)}">Kalibrieren</button><button class="btn small ghost" data-rot="18" data-cam="${esc(c.id)}" title="20 liegt ein Feld daneben">↻</button><button class="btn small ghost" data-rot="-18" data-cam="${esc(c.id)}">↺</button></div>`}</div>`; }).join('')
      : Object.entries(snaps).map(([k, x]) => `<div class="cnt-cam"><img src="data:image/jpeg;base64,${x.jpg}" alt="Kamerabild"><b>${esc(x.label || k)}</b></div>`).join('');
    el.innerHTML = `<div class="row" style="gap:10px;margin-top:14px;align-items:center;flex-wrap:wrap"><span class="dot ${['bereit', 'online'].includes(st) ? 'on' : ['fehler', 'offline'].includes(st) ? 'err' : ''}"></span><b>${esc(TXT[st] || st)}</b>
        ${info.name ? `<span class="muted">${esc(info.name)} · ${handy ? 'Handy als Kamera' : esc(info.platform || '') + ' · v' + esc(info.version || '')}</span>` : ''}</div>
      ${info.msg ? `<p class="muted" style="margin:6px 0 0">${esc(info.msg)}</p>` : ''}
      ${info.autodarts ? `<h3 style="margin-top:14px">Wer nutzt die Kameras?</h3><div class="cnt-ways" style="margin-top:6px">
          <button type="button" class="cnt-way${info.mode !== 'autodarts' ? ' on' : ''}" data-zmode="arrowmind"><b>Kamera-Zähler zählt</b><span>Autodarts ist angehalten</span></button>
          <button type="button" class="cnt-way${info.mode === 'autodarts' ? ' on' : ''}" data-zmode="autodarts"><b>Autodarts zählt</b><span>Der Zähler gibt die Kameras frei</span></button></div>
        <p class="muted"><small>Auf diesem Pi ist auch Autodarts installiert. Eine Kamera kann nur ein Programm gleichzeitig nutzen – hier wählst du, wer zählt. Die Wahl bleibt nach einem Neustart erhalten. Spielen in DartPulse geht nur mit „Kamera-Zähler zählt“.</small></p>` : ''}
      ${pause ? '' : `<div class="row" style="margin-top:12px;flex-wrap:wrap;gap:8px">
        <button class="btn small primary" data-ac="calibrate">${handy ? 'Kalibrieren' : 'Alle kalibrieren'}</button><button class="btn small" data-ac="set20">20 festlegen (Dart stecken)</button>
        <button class="btn small" data-ac="reset">Board neu einlesen</button><button class="btn small" data-ac="snapshot">${handy ? 'Kamerabild zeigen' : 'Kamerabilder zeigen'}</button>
        ${handy ? '' : '<button class="btn small ghost" data-ac="rescan">Kameras neu suchen</button>'}</div>`}
      ${tiles ? `<div class="cnt-cams">${tiles}</div>` : ''}
      <details style="margin-top:12px"><summary class="muted" style="cursor:pointer">Gerät</summary>
        <div class="row" style="flex-wrap:wrap;gap:8px;margin-top:8px"><input id="zcName" maxlength="40" placeholder="Name, z. B. Board 1 Vereinsheim" value="${esc(info.name || '')}" style="flex:1 1 200px"><button class="btn small" id="zcRen">Umbenennen</button></div>
        <div class="row" style="flex-wrap:wrap;gap:8px;margin-top:8px"><label class="muted" style="margin:0">Empfindlichkeit</label><input type="range" id="zcSens" min="0.6" max="1.8" step="0.1" value="1" style="flex:1 1 140px">
          ${handy ? '' : '<button class="btn small ghost" data-ac="update">Update prüfen</button><button class="btn small ghost" data-ac="restart">Neu starten</button>'}</div></details>`;
    el.querySelectorAll('[data-ac]').forEach(b => b.onclick = () => { const a = b.dataset.ac; if (!cmd(a, b.dataset.cam ? { cam: b.dataset.cam } : {})) return; toast('Befehl gesendet'); if (!['snapshot', 'restart', 'update'].includes(a)) setTimeout(() => cmd('snapshot'), 3000); });
    el.querySelectorAll('[data-rot]').forEach(b => b.onclick = () => cmd('rotate', { deg: +b.dataset.rot, cam: b.dataset.cam }) && toast('Gedreht'));
    el.querySelectorAll('[data-zmode]').forEach(b => b.onclick = () => {
      const m = b.dataset.zmode; if (m === info.mode || (m === 'arrowmind' && info.mode !== 'autodarts')) return;
      if (!cmd('mode', { v: m })) return;
      toast(m === 'autodarts' ? 'Gebe die Kameras frei und starte Autodarts …' : 'Halte Autodarts an und übernehme die Kameras …');
      if (e) { e.info = { ...info, mode: m }; drawSnaps(); } setTimeout(() => cmd('snapshot'), 6000);
    });
    const ren = el.querySelector('#zcRen'); if (ren) ren.onclick = () => cmd('rename', { v: el.querySelector('#zcName').value.trim() }) && toast('Name gesendet');
    const sens = el.querySelector('#zcSens'); if (sens) sens.onchange = ev => cmd('sens', { v: +ev.target.value });
  }

  function drawSub() {
    main.querySelectorAll('[data-group]').forEach(b => b.classList.toggle('on', b.dataset.group === group()));
    const sub = $('#csub');
    sub.innerHTML = group() === 'handy' ? `<div class="cnt-modes" style="margin-top:14px">
        ${['cam', 'handycam'].map(k => `<label class="cnt-mode"><input type="radio" name="cmode" value="${k}" ${s.mode === k ? 'checked' : ''}><span><b>${k === 'cam' ? 'Dieses Gerät filmt' : 'Ein anderes Handy filmt'}</b><br><small class="muted">${k === 'cam' ? 'Kamera und Spiel auf einem Gerät – z. B. Tablet aufs Stativ, Bildschirm zu dir.' : 'Ein Handy filmt das Board, gespielt wird hier auf PC, Tablet oder einem zweiten Handy.'}</small></span></label>`).join('')}</div>` : '';
    sub.querySelectorAll('[name=cmode]').forEach(r => r.onchange = () => setMode(r.value));
  }
  function setMode(m) { stopTest(); saveS({ mode: m }); live.status = 'off'; live.text = ''; drawSub(); drawBox(); }
  main.querySelectorAll('[data-group]').forEach(b => b.onclick = () => {
    if (b.dataset.group === 'pi') setMode('pi');
    else if (b.dataset.group === 'autodarts') setMode('autodarts');
    else if (group() !== 'handy') setMode('cam');
  });

  async function drawBox() {
    const box = $('#cbox');
    if (s.mode === 'cam') {
      box.innerHTML = '<div class="card amcam" id="camCard"><p class="muted">Kamera-Zähler wird geladen …</p></div>';
      try { const C = await loadCam(); C.card($('#camCard')); }
      catch (e) { $('#camCard').innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
    } else if (usesCode(s.mode)) {
      const pi = s.mode === 'pi';
      let qr = '';
      if (!pi) { try { const q = await import('../vendor/qrcode.js'); qr = q.qrSvg(handyUrl(), { size: 150 }); } catch { } }
      box.innerHTML = `<div class="card"><h2>${pi ? 'Zähler (Raspberry Pi / PC) koppeln' : 'Handy-Kamera koppeln'}</h2>
        ${pi ? `<ol class="steps-list"><li>Den Zähler auf dem Raspberry Pi (auch neben Autodarts) oder einem Windows-PC installieren – Schritt für Schritt in der <a href="#/zaehler-anleitung">Anleitung</a>.</li>
            <li>Am Ende der Installation steht ein <b>Board-Code</b> (auch auf der Statusseite <code>http://arrowcam.local:8080</code>).</li>
            <li>Den Code hier eintragen, dann <b>Alle kalibrieren</b> und <b>20 festlegen</b> (einen Dart in die 20 stecken).</li></ol>`
        : `<div class="row" style="gap:18px;align-items:center;flex-wrap:wrap">${qr ? `<div class="qr-card" style="max-width:170px;padding:8px">${qr}</div>` : ''}
            <ol class="steps-list" style="flex:1;min-width:240px"><li>Auf dem Kamera-Handy den QR-Code scannen oder <b>${esc(handyUrl().replace(/^https?:\/\//, ''))}</b> öffnen – ohne Anmeldung.</li>
            <li>Handy quer aufs Stativ, etwa 1 m vor das Board, <b>Kamera starten</b>.</li>
            <li>Den <b>Board-Code</b> vom Handy hier eintragen.</li></ol></div>`}
        <form id="facode" class="row" style="margin-top:12px"><input name="code" value="${esc(s.arrowcam || '')}" placeholder="Board-Code" maxlength="10" autocapitalize="characters" autocomplete="off" style="max-width:240px;text-transform:uppercase;letter-spacing:.12em"><button class="btn primary">Koppeln & testen</button></form>
        ${s.arrowcam ? '<div id="cdev"></div>' : ''}</div>`;
      $('#facode').onsubmit = e => {
        e.preventDefault(); const c = normCode(e.target.code.value);
        if (c.length < 6) return toast('Der Board-Code hat 8 Zeichen', true);
        saveS({ arrowcam: c }); drawBox(); startTest();
      };
      drawSnaps();
      if (s.arrowcam && !test) startTest();   // Gerät gleich verbinden, damit die Steuerung funktioniert
    } else if (s.mode === 'autodarts') {
      const where = s.autodartsWhere === 'local' ? 'local' : 'other';
      box.innerHTML = `<div class="card"><h2>Autodarts-Board verbinden (lokal)</h2>
        <p class="muted">DartPulse verbindet sich nur in deinem Netz mit deinem eigenen Autodarts-Board (Board Manager, Port 3180) und übernimmt die erkannten Pfeile – ohne Cloud, ohne Zugangsdaten.</p>
        <h3 style="margin-top:14px">Wo läuft Autodarts?</h3>
        <div class="cnt-ways" style="margin-top:6px">
          <button type="button" class="cnt-way${where === 'local' ? ' on' : ''}" data-adwhere="local"><b>💻 Autodarts läuft auf diesem PC</b><span>Autodarts und diese Webseite sind auf demselben Gerät offen – Adresse ist automatisch 127.0.0.1, du musst nichts eintragen.</span></button>
          <button type="button" class="cnt-way${where === 'other' ? ' on' : ''}" data-adwhere="other"><b>🎯 Autodarts läuft auf einem anderen Gerät</b><span>Zum Beispiel Raspberry Pi oder ein anderer PC im selben WLAN/Netz – dann hat das Board eine eigene IP, z. B. 192.168.178.53.</span></button>
        </div>
        ${where === 'local' ? `
        <ol class="steps-list"><li>Autodarts auf diesem PC starten und das Board dort bereit machen.</li>
        <li>Hier <b>Verbinden & testen</b> drücken, dann einen Pfeil werfen.</li></ol>
        <div class="row" style="margin-top:12px"><button type="button" class="btn primary" id="adlocal">Verbinden & testen (127.0.0.1)</button></div>`
        : `
        <div class="row" style="margin-top:14px;flex-wrap:wrap;gap:8px">
          <button type="button" class="btn primary" id="adsearch">🔍 Autodarts automatisch suchen</button>
          <button type="button" class="btn" id="adcancel" hidden>Suche abbrechen</button>
        </div>
        <div id="adprog" class="muted" style="margin-top:8px"></div>
        <p class="muted"><small>Die Suche prüft zuerst diesen PC und dann die üblichen Heimnetz-Adressen. Je nach Browser und Netz findet sie nicht immer alles – dann einfach die IP unten selbst eintragen (z. B. im Router unter Heimnetz → Netzwerk).</small></p>
        <form id="fadip" class="row" style="margin-top:12px"><input name="ip" value="${esc(s.autodartsIp || '')}" placeholder="192.168.178.53" inputmode="decimal" autocomplete="off" style="max-width:240px"><button class="btn primary">Verbinden & testen</button></form>`}
        ${lanBlockHint() ? `<p class="muted" style="color:var(--red)"><small>${esc(lanBlockHint())}</small></p>` : '<p class="muted"><small>Funktioniert mit Chrome und Edge (PC und Android). Fragt der Browser nach „Geräte im lokalen Netzwerk“: <b>Zulassen</b>.</small></p>'}</div>`;
      let searchToken = null;
      box.querySelectorAll('[data-adwhere]').forEach(b => b.onclick = () => {
        if (searchToken) searchToken.cancelled = true;
        saveS({ autodartsWhere: b.dataset.adwhere }); stopTest(); drawBox();
      });
      const localBtn = $('#adlocal');
      if (localBtn) localBtn.onclick = () => startTest();
      const form = $('#fadip');
      if (form) form.onsubmit = e => { e.preventDefault(); saveS({ autodartsIp: e.target.ip.value.trim(), autodartsWhere: 'other' }); startTest(); };
      const searchBtn = $('#adsearch'), cancelBtn = $('#adcancel'), prog = $('#adprog');
      if (searchBtn) searchBtn.onclick = async () => {
        stopTest();
        searchToken = { cancelled: false };
        searchBtn.disabled = true; cancelBtn.hidden = false;
        prog.textContent = 'Suche läuft … zuerst dieser PC, dann dein Heimnetz.';
        const found = await findAutodarts({
          saved: s.autodartsIp, token: searchToken,
          onProgress: (done, total, host) => { if (prog.isConnected) prog.textContent = host === 'Freigabe' ? 'Fragt der Browser nach „Geräte im lokalen Netzwerk“? Bitte „Zulassen“ tippen …' : `Suche läuft … ${done} von ${total} Adressen geprüft.`; },
        });
        if (!prog.isConnected) return;
        searchBtn.disabled = false; cancelBtn.hidden = true;
        if (searchToken.cancelled) { prog.textContent = 'Suche abgebrochen. Du kannst die IP unten selbst eintragen.'; return; }
        if (!found && searchToken.error) { prog.innerHTML = `<b>${esc(searchToken.error)}</b>`; return; }
        if (!found) { prog.innerHTML = '<b>Nichts gefunden.</b> Läuft Autodarts und ist das Board im selben Netz? Sonst IP unten selbst eintragen.'; return; }
        if (found === '127.0.0.1') {
          prog.innerHTML = '<b>Gefunden: Autodarts läuft auf diesem PC.</b> Verbinde …';
          saveS({ autodartsWhere: 'local' }); drawBox(); startTest();
        } else {
          prog.innerHTML = `<b>Gefunden: ${esc(found)}</b> – IP übernommen, verbinde …`;
          saveS({ autodartsIp: found, autodartsWhere: 'other' });
          const inp = form && form.querySelector('[name=ip]'); if (inp) inp.value = found;
          startTest();
        }
      };
      if (cancelBtn) cancelBtn.onclick = () => { if (searchToken) searchToken.cancelled = true; };
      if ((where === 'local' || s.autodartsIp) && !test) startTest();
    } else box.innerHTML = '';
    drawLive();
  }

  drawSub();
  await drawBox();
  drawCaller();
  return () => stopTest();
}

// Ansager-Einstellungen
function drawCaller() {
  const el = $('#callercard'); if (!el) return;
  const c = getCaller();
  const vs = voices();
  el.innerHTML = `<h2>Ansager</h2>
    <p class="muted" style="margin-top:0">Sagt die Punkte wie im Fernsehen an – „One hundred and eighty!“, „Game shot“, „you require …“. Die Stimme kommt von deinem Gerät; englische Stimmen klingen am besten.</p>
    <div class="fields">
      <div><label class="row" style="color:var(--white)"><input type="checkbox" id="con" ${c.on ? 'checked' : ''}> Ansager an</label>
        <label class="row" style="color:var(--white)"><input type="checkbox" id="creq" ${c.require !== false ? 'checked' : ''}> Restpunkte ansagen („you require …“)</label></div>
      <div><label>Stimme</label><select id="cvoice"><option value="">automatisch (britisch)</option>${vs.map(v => `<option ${v.name === c.voice ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></div>
      <div><label>Tempo</label><input id="crate" type="range" min="0.7" max="1.2" step="0.02" value="${c.rate || .92}"></div>
    </div>
    <div class="row" style="margin-top:10px"><button class="btn" id="ctest">Probe hören</button></div>
    <h3 style="margin-top:16px">Eigene Sounds (optional)</h3>
    <p class="muted" style="margin-top:0">Hast du eigene Aufnahmen, die du verwenden darfst? Lade sie hier hoch (MP3/WAV, kurz halten). Sie ersetzen dann die Computerstimme an dieser Stelle.</p>
    <div class="fields">${SOUND_SLOTS.map(([k, t]) => `<div><label>${esc(t)} ${hasSound(k) ? '<span class="badge green">eigener Sound</span>' : ''}</label>
      <input type="file" accept="audio/*" data-sound="${k}">${hasSound(k) ? `<button class="btn small ghost" data-sdel="${k}">entfernen</button>` : ''}</div>`).join('')}</div>`;
  const save = () => saveCaller({ ...getCaller(), on: $('#con').checked, require: $('#creq').checked, voice: $('#cvoice').value, rate: +$('#crate').value });
  ['#con', '#creq', '#cvoice', '#crate'].forEach(sel => $(sel).onchange = save);
  $('#ctest').onclick = () => { save(); say('Game on! One hundred and eighty!', true); setTimeout(() => say(`You require ${words(121)}.`, true), 2600); };
  el.querySelectorAll('[data-sound]').forEach(inp => inp.onchange = () => {
    const file = inp.files[0]; if (!file) return;
    if (file.size > 900000) return toast('Die Datei ist zu groß (max. ca. 900 KB)', true);
    const r = new FileReader(); r.onload = () => { try { saveSound(inp.dataset.sound, r.result); toast('Sound gespeichert'); drawCaller(); } catch { toast('Speicher voll – bitte kleinere Datei', true); } }; r.readAsDataURL(file);
  });
  el.querySelectorAll('[data-sdel]').forEach(b => b.onclick = () => { saveSound(b.dataset.sdel, null); drawCaller(); });
}
if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => drawCaller();


// Kleine Statusanzeige für andere Seiten (z. B. Spielen-Übersicht, Training)
export function boardStatusWidget(el) {
  if (!el) return () => { };
  const s = getBoardSettings();
  const label = { cam: '📱 Dieses Gerät filmt', handycam: '📱 Handy-Kamera', pi: '🎥 3 Kameras (Raspberry Pi)', autodarts: '🎯 Autodarts-Board (lokal)' }[s.mode];
  el.innerHTML = label ? `<span>${label}</span> <a class="btn small" href="#/board">Zählung ändern</a>` : '<span>Noch keine Zählung eingerichtet</span> <a class="btn small primary" href="#/board">Zählung einrichten</a>';
  return () => { };
}
