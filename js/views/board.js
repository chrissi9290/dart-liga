// Board-Check: Autodarts-Verbindung prüfen, bevor man ein Spiel startet
import { canSee } from '../features.js';
import { esc, $, toast, openModal } from '../ui.js';
import { topViewHtml, getCalibration, saveCalibration, clearCalibration, CAL_TARGETS, homography } from '../topview.js';
import { camUrls } from '../camera.js';
import { getBoardSettings, saveBoardSettings, AutodartsBoard } from '../autodarts.js';
import { dartLabel, dartValue } from '../x01.js';
import { getCaller, saveCaller, voices, say, words, SOUND_SLOTS, saveSound, hasSound } from '../caller.js';
import { boardSvg } from '../boardsvg.js';
import { scoliaUserscript } from '../bridgescript.js';
import { captureSnap } from '../snapshots.js';
import { CONFIG } from '../config.js';
import { isOnline, auth, syncBridgeCode } from '../store.js';

export async function render(main) {
  const s = getBoardSettings();
  let board = null;
  const state = { status: 'off', text: 'nicht verbunden', darts: [], visits: [], takeouts: 0, log: [] };

  main.innerHTML = `<div class="pagehead"><h1>Board-Check</h1><a class="btn" href="#/spielen">Zum Spielen →</a></div>
  <p class="muted">Hier prüfst du, ob die Seite dein Autodarts-Board erreicht und die Darts richtig erkennt – am besten vor jedem Spiel.</p>
  <div class="grid c2">
    <div class="card"><h2>Verbindung</h2>
      <form id="fa">
        <div class="field"><label>Verbindungsart</label><select name="mode">
          <option value="local" ${s.mode !== 'cloud' ? 'selected' : ''}>Lokal – Board Manager im Heimnetz</option>
          <option value="cloud" ${s.mode === 'cloud' ? 'selected' : ''}>Cloud-Brücke – über play.autodarts.io</option>
          ${canSee('scolia') || s.mode === 'scolia' ? `<option value="scolia" ${s.mode === 'scolia' ? 'selected' : ''}>Scolia-Brücke – über die Scolia-Web-App (Test)</option>` : ''}
          ${canSee('eigenekameras') || s.mode === 'own' ? `<option value="own" ${s.mode === 'own' ? 'selected' : ''}>Eigene Kameras – eigenes Zählsystem (Beta)</option>` : ''}</select></div>
        <div id="cloudbox" class="${s.mode === 'local' ? 'hidden' : ''}"></div>
        <div class="fields ${s.mode === 'local' ? '' : 'hidden'}" id="localfields"><div><label>IP-Adresse des Board Managers</label><input name="host" value="${esc(s.host)}" placeholder="127.0.0.1 oder 192.168.x.x"></div>
          <div><label>Port</label><input name="port" type="number" value="${s.port}"></div></div>
        <label class="row" style="color:var(--text);margin-top:10px"><input type="checkbox" name="autoConnect" ${s.autoConnect ? 'checked' : ''}> Beim Spielstart automatisch verbinden</label>
        <label class="row" style="color:var(--text)"><input type="checkbox" name="takeoutMiss" ${s.takeoutMiss ? 'checked' : ''}> Beim Herausziehen fehlende Darts als Miss werten</label>
        <label class="row" style="color:var(--text)"><input type="checkbox" name="snapshots" ${s.snapshots !== false ? 'checked' : ''}> Nach jeder Aufnahme ein Board-Foto speichern (für Korrekturen, 30 Tage)</label>
        <p class="muted" style="margin:0 0 0 26px"><small>Braucht eine Kamera, deren Bilder der Browser lesen darf: eine geteilte Webcam oder Handy-Kamera klappt immer, die Autodarts-Kamera nur, wenn der Board Manager das erlaubt. <button type="button" class="btn small ghost" id="snaptest">Foto testen</button></small></p><div id="snapout"></div>
        <div class="row" style="margin-top:12px"><button class="btn primary" id="conn">Speichern & verbinden</button><button type="button" class="btn" id="disc">Trennen</button></div>
      </form>
    </div>
    <div class="card" id="live"></div>
  </div>
  <div class="card" id="topcard"></div>
  <div class="card" id="callercard"></div>
  <div class="card"><h2>Hilfe</h2>
    <ol>
      <li><b>Autodarts läuft auf demselben PC</b> wie der Browser (Autodarts Desktop): IP <code>127.0.0.1</code>, Port <code>3180</code>.</li>
      <li><b>Board Manager auf eigenem Gerät</b> (z. B. Raspberry Pi / Mini-PC): dessen IP im Heimnetz eintragen, z. B. <code>192.168.178.50</code> (steht in der Autodarts-Oberfläche oder im Router).</li>
      <li><b>Lokal verbinden</b> klappt mit <b>Chrome oder Edge</b>. Als Adresse die <b>IP</b> des Board Managers eintragen (z. B. 192.168.178.40), keinen Gerätenamen. Beim ersten Verbinden fragt der Browser nach <b>„Geräte im lokalen Netzwerk“ → Zulassen</b>. Aus Versehen blockiert? Symbol links neben der Adresse → <i>Website-Einstellungen</i> → <i>Lokales Netzwerk</i> → Zulassen, Seite neu laden.</li>
      <li><b>Firefox, Safari oder es klappt trotzdem nicht?</b> Dann die <b>Cloud-Brücke</b> nehmen: Sie läuft auch direkt auf der Seite des Board Managers (<code>http://IP:3180</code>) – ohne play.autodarts.io und ohne Browser-Sperre.</li>
      <li>In Autodarts muss die Erkennung laufen (Board „Started“).</li>
    </ol>
    <p class="muted">Die Seite liest nur mit – sie startet, stoppt oder kalibriert dein Board nicht.</p>
  </div>`;

  const check = (ok, text) => `<li style="display:flex;gap:8px;align-items:center;padding:4px 0"><span style="font-size:1.1rem">${ok ? '✅' : '⬜'}</span>${text}</li>`;
  const drawLive = () => {
    const vd = state.darts;
    $('#live').innerHTML = `<h2>Live-Test</h2>
      <div class="row"><span class="dot ${state.status === 'connected' ? 'on' : state.status === 'error' ? 'err' : ''}"></span><b>${esc(state.text)}</b></div>
      <ul class="list" style="margin:10px 0">
        ${check(state.status === 'connected', 'Board Manager erreichbar')}
        ${check(state.visits.length > 0 || vd.length > 0, 'Darts werden erkannt – wirf einen Dart')}
        ${check(state.takeouts > 0, 'Herausziehen (Takeout) wird erkannt')}
      </ul>
      <div style="max-width:320px;margin:0 auto">${boardSvg(vd.length ? vd : (state.visits[state.visits.length - 1] || []))}</div>
      ${state.status === 'connected' && state.visits.length + vd.length > 0 && state.takeouts > 0
        ? '<div class="badge green" style="display:block;text-align:center;padding:8px;font-size:.95rem">Alles bereit – du kannst spielen! 🎯</div>' : ''}
      <h3 style="margin-top:14px">Letzte Aufnahmen</h3>
      <div class="history">${state.visits.slice(-8).reverse().map(v => `<div><span>${v.map(dartLabel).join(' ')}</span><b>${v.reduce((a, d) => a + dartValue(d), 0)}</b></div>`).join('') || '<span class="muted">–</span>'}</div>`;
  };

  const connect = () => {
    if (board) board.disconnect();
    board = new AutodartsBoard({
      onStatus: (st, text) => { state.status = st; state.text = text; drawLive(); },
      onDart: d => { if (state.darts.length >= 3) { state.visits.push(state.darts); state.darts = []; } state.darts.push(d); lastDarts = state.darts; drawLive(); const tw = document.querySelector('#topcard .topwrap'); if (tw) tw.innerHTML = topViewHtml(lastDarts, 380); },
      onTakeout: () => { if (state.darts.length) state.visits.push(state.darts); state.darts = []; state.takeouts++; drawLive(); },
    });
    board.connect();
  };
  const readForm = () => { const f = $('#fa'); return { ...getBoardSettings(), mode: f.mode.value, host: f.host.value.trim() || '127.0.0.1', port: +f.port.value || 3180, autoConnect: f.autoConnect.checked, takeoutMiss: f.takeoutMiss.checked, snapshots: f.snapshots.checked }; };
  const drawCloud = () => {
    const cs = getBoardSettings();
    if (cs.mode === 'own') {
      $('#cloudbox').innerHTML = `<p class="muted" style="margin-top:0">Bis zu drei Webcams zählen direkt im Browser – ohne Autodarts und ohne Scolia.</p><a class="btn primary" href="#/board/eigen">Kameras einrichten und testen</a>`;
      return;
    }
    const scolia = cs.mode === 'scolia';
    const script = scolia ? scoliaUserscript({ url: CONFIG.supabaseUrl, key: CONFIG.supabaseAnonKey, code: cs.code }) : null;
    const installUrl = `${CONFIG.supabaseUrl}/functions/v1/bridge/${cs.code}.user.js`;
    $('#cloudbox').innerHTML = !isOnline ? '<p class="muted">Die Brücke funktioniert nur mit der Online-Version (Supabase).</p>' : (scolia ? `
      <p class="muted" style="margin-top:0">Du spielst in der <b>Scolia-App im Browser</b> (angemeldet, Gerät verbunden). Ein kleines Browser-Skript liest die von Scolia erkannten Darts mit und schickt sie hierher. Kein Scolia-API-Zugang nötig.</p>
      <p class="muted"><b>Testphase:</b> Scolia veröffentlicht das Datenformat der Web-App nicht. Das Skript sucht nach typischen Wurf- und Takeout-Meldungen. Klappt es nicht, wirf ein paar Darts, ziehe sie, und nimm dann im Tampermonkey-Menü <i>Mitschnitt kopieren</i>. Mit dem Mitschnitt kann das Format genau angepasst werden.</p>` : `
      <p class="muted" style="margin-top:0">Für Autodarts-Versionen ohne lokale Schnittstelle. Du spielst ganz normal auf <b>play.autodarts.io</b> (dort angemeldet, Board gestartet). Ein kleines Browser-Skript liest die erkannten Darts mit und schickt sie hierher. Dein Autodarts-Passwort bleibt bei Autodarts.</p>`) + `
      <div class="kpi" style="margin-bottom:10px"><div class="v">${esc(cs.code)}</div><div class="l">dein Brücken-Code</div></div>
      ${scolia ? `<ol style="padding-left:20px;margin:0 0 10px">
        <li>Im Browser, in dem du die Scolia-App öffnest, die Erweiterung <b>Tampermonkey</b> installieren.</li>
        <li><button type="button" class="btn small" id="copyscript">Skript kopieren</button> → Tampermonkey-Symbol → <i>Neues Skript erstellen</i> → alles ersetzen → speichern.</li>
        <li>Die Scolia-App im Browser öffnen (neu laden), Gerät verbinden und ein Spiel oder Training starten. Diese Seite kann in einem anderen Tab oder auf einem anderen Gerät offen sein.</li>
        <li>Hier auf <i>Verbinden</i> klicken und einen Dart werfen.</li>
      </ol>` : `<ol class="bridge-steps">
        <li>Auf dem PC, an dem play.autodarts.io läuft: die Erweiterung <b>Tampermonkey</b> installieren
          (<a href="https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo" target="_blank" rel="noopener">Chrome/Edge</a> ·
          <a href="https://addons.mozilla.org/de/firefox/addon/tampermonkey/" target="_blank" rel="noopener">Firefox</a>).
          <div class="hint">Chrome/Edge: Erweiterungen → Tampermonkey → <b>Details</b> → <b>„Nutzerskripts zulassen“</b> einschalten. Ohne diesen Schalter läuft das Skript nicht.</div></li>
        <li><a class="btn small primary" href="${installUrl}" target="_blank" rel="noopener">Brücke installieren</a> → im Tampermonkey-Fenster auf <i>Installieren</i> (bzw. <i>Aktualisieren</i>).
          <div class="hint">Klappt das nicht: <button type="button" class="btn small ghost" id="copyscript">Skript kopieren</button> → Tampermonkey → <i>Neues Skript</i> → alles ersetzen → speichern. Updates kommen danach automatisch.</div></li>
        <li><b>play.autodarts.io neu laden</b> und das Board starten – <i>oder</i> die Seite deines Board Managers öffnen (<code>http://IP:3180</code>). Den Tab offen lassen – er darf im Hintergrund sein.
          <div class="hint">Chrome: Einstellungen → Leistung → „Diese Websites immer aktiv lassen“ → <code>play.autodarts.io</code> hinzufügen. Sonst legt Chrome den Tab nach einiger Zeit schlafen.</div></li>
        <li>Hier auf <i>Verbinden</i> klicken und einen Dart werfen. Dein Code gilt auf allen deinen Geräten.</li>
      </ol>`}
      <button type="button" class="btn small ghost" id="newcode">Neuen Code erzeugen</button>`;
    const cp = $('#copyscript'); if (cp) cp.onclick = async () => { try { const txt = script || await fetch(installUrl).then(r => { if (!r.ok) throw 0; return r.text(); }); await navigator.clipboard.writeText(txt); toast('Skript kopiert'); } catch { toast('Kopieren nicht möglich', true); } };
    const nc = $('#newcode'); if (nc) nc.onclick = async () => { const x = getBoardSettings(); x.code = Math.random().toString(36).slice(2, 8).toUpperCase(); x.extra = []; saveBoardSettings(x); if (auth.user && isOnline) await syncBridgeCode(auth.user.id, x.code); drawCloud(); toast('Neuer Code – Brücke bitte neu installieren'); };
  };
  $('#fa').mode.onchange = () => {
    const cloud = $('#fa').mode.value !== 'local';
    $('#cloudbox').classList.toggle('hidden', !cloud); $('#localfields').classList.toggle('hidden', cloud);
    if (board) { board.disconnect(); board = null; }
    saveBoardSettings(readForm()); drawCloud();
  };
  drawCloud();
  drawCaller();
  drawTop();
  $('#snaptest').onclick = async () => {
    saveBoardSettings(readForm());
    $('#snapout').innerHTML = '<p class="muted">Foto wird aufgenommen …</p>';
    try { const d = await captureSnap({ cam: 0 }); $('#snapout').innerHTML = `<p>Klappt mit der Autodarts-Kamera:</p><img src="${d}" alt="Testfoto vom Board" style="max-width:280px;border:1px solid var(--line)">`; }
    catch (e) { $('#snapout').innerHTML = `<p class="muted">Die Autodarts-Kamera gibt ihre Bilder nicht frei (${esc(e.message)}). Im Spiel wird dann die geteilte Webcam oder Handy-Kamera fotografiert.</p>`; }
  };
  $('#fa').onsubmit = e => { e.preventDefault(); saveBoardSettings(readForm()); toast('Gespeichert'); connect(); };
  $('#fa').onchange = e => { if (e.target.type === 'checkbox') saveBoardSettings(readForm()); };
  $('#disc').onclick = () => { if (board) board.disconnect(); board = null; };
  drawLive();
  connect();
  return () => board && board.disconnect();
}

// Draufsicht: Kameras kalibrieren
function drawTop() {
  const el = $('#topcard'); if (!el) return;
  const cal = getCalibration();
  el.innerHTML = `<h2>Draufsicht aus den Kameras</h2>
    <p class="muted" style="margin-top:0">Die Seite rechnet die Kamerabilder so um, als schaue man frontal aufs Board, und legt sie übereinander. Dafür einmal pro Kamera 4 Punkte am äußeren Doppelring anklicken. Danach gibt es im Spiel im Bild-in-Bild die Quelle „Draufsicht“.</p>
    <div class="grid c2" style="align-items:start">
      <div class="topwrap">${topViewHtml(lastDarts, 380)}</div>
      <div><ul class="list">${[0, 1, 2].map(i => `<li><span>Kamera ${i + 1}</span><span class="spacer"></span>${cal[i] ? '<span class="badge green">kalibriert</span>' : '<span class="badge">nicht kalibriert</span>'}
        <button class="btn small ${cal[i] ? '' : 'primary'}" data-cal="${i}">${cal[i] ? 'Neu' : 'Kalibrieren'}</button>${cal[i] ? `<button class="btn small ghost" data-uncal="${i}" title="Kalibrierung entfernen">✕</button>` : ''}</li>`).join('')}</ul>
        <p class="muted"><small>Tipp: Erst wenn alle drei Kameras kalibriert sind, wird die Draufsicht gleichmäßig. Ändert sich die Kameraposition, einfach neu kalibrieren.</small></p></div></div>`;
  el.querySelectorAll('[data-cal]').forEach(b => b.onclick = () => calibrate(+b.dataset.cal));
  el.querySelectorAll('[data-uncal]').forEach(b => b.onclick = () => { clearCalibration(+b.dataset.uncal); drawTop(); });
}
let lastDarts = [];
function calibrate(cam) {
  const pts = [];
  const [a, b] = camUrls(cam);
  openModal(`<h2>Kamera ${cam + 1} kalibrieren</h2>
    <p id="calhint" style="font-size:1.1rem"></p>
    <div class="calwrap"><img id="calimg" src="${a}" data-alt="${b}" alt="Kamera ${cam + 1}"><div id="calmarks"></div></div>
    <p class="muted" id="calerr"></p>
    <div class="row" style="margin-top:10px"><button class="btn" id="calundo">Letzten Punkt zurück</button><span class="spacer"></span><button class="btn ghost" data-close>Abbrechen</button></div>`,
  (box, close) => {
    const img = $('#calimg', box);
    const hint = () => { $('#calhint', box).innerHTML = pts.length < 4 ? `Punkt ${pts.length + 1} von 4: Klicke auf die <b>Außenkante des Doppelrings ${CAL_TARGETS[pts.length].label}</b>.` : 'Fertig – wird gespeichert …'; };
    const marks = () => { $('#calmarks', box).innerHTML = pts.map((p, i) => `<span class="calmark" style="left:${p[0] / img.naturalWidth * 100}%;top:${p[1] / img.naturalHeight * 100}%">${i + 1}</span>`).join(''); };
    img.onerror = () => { if (img.dataset.alt) { img.src = img.dataset.alt; img.dataset.alt = ''; } else $('#calerr', box).textContent = 'Kamera nicht erreichbar. Läuft der Board Manager, und ist die IP richtig? (Bei Heimnetz-IP „Unsicherer Inhalt: Zulassen“.)'; };
    img.onclick = e => {
      if (pts.length >= 4 || !img.naturalWidth) return;
      const r = img.getBoundingClientRect();
      pts.push([(e.clientX - r.left) / r.width * img.naturalWidth, (e.clientY - r.top) / r.height * img.naturalHeight]);
      marks(); hint();
      if (pts.length === 4) {
        try { homography(pts, CAL_TARGETS.map(t => [t.x, t.y])); saveCalibration(cam, { pts, w: img.naturalWidth, h: img.naturalHeight }); toast(`Kamera ${cam + 1} kalibriert`); close(); drawTop(); }
        catch (err) { $('#calerr', box).textContent = err.message; pts.length = 0; marks(); hint(); }
      }
    };
    $('#calundo', box).onclick = () => { pts.pop(); marks(); hint(); };
    hint();
  });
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

// Kleine Statusanzeige für andere Seiten (z. B. Spielen-Übersicht)
export function boardStatusWidget(el) {
  let b = new AutodartsBoard({
    onStatus: (st, text) => {
      if (!b && st === 'off') return;
      el.innerHTML = `<span class="dot ${st === 'connected' ? 'on' : st === 'error' ? 'err' : ''}"></span>
        <span>${st === 'connected' ? 'Autodarts bereit' : st === 'error' ? 'Autodarts nicht erreichbar' : esc(text)}</span>
        <a class="btn small" href="#/board">Board-Check</a>`;
      if (st === 'error' && b) { const x = b; b = null; x.disconnect(); }
    },
    onDart: () => {}, onTakeout: () => {},
  });
  b.connect();
  return () => b && b.disconnect();
}
