// Zählung: Wie kommen die Darts ins Spiel? Kamera-Zähler von ArrowMind –
// Handy (dieses Gerät filmt oder ein anderes Handy filmt) oder 3 Kameras an einem Raspberry Pi.
import { esc, $, toast } from '../ui.js';
import { getBoardSettings, saveBoardSettings, Counter, MODES, loadCam, arrowcamCmd, normCode, usesCode, acEntry } from '../counter.js';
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
  const group = () => s.mode === 'pi' ? 'pi' : s.mode ? 'handy' : '';

  main.innerHTML = `<div class="pagehead"><h1>Zählung</h1><a class="btn" href="#/spielen">Zum Spielen →</a></div>
  ${autodartsNotice()}
  <p class="muted">Bei DartPulse zählt eine Kamera mit – der Kamera-Zähler von ArrowMind erkennt jeden Dart selbst. Erkennt er einen Dart falsch, korrigierst du die Aufnahme; im Spiel gegen andere bestätigt dein Gegner die Korrektur.</p>
  <div class="card"><h2>Womit filmst du dein Board?</h2>
    <div class="cnt-ways">
      <button type="button" class="cnt-way" data-group="handy"><b>📱 Handy</b><span>Ein Handy oder Tablet auf einem Stativ vor dem Board. Ohne Installation.</span></button>
      <button type="button" class="cnt-way" data-group="pi"><b>🎥 3 Kameras</b><span>Drei USB-Kameras rund ums Board an einem Raspberry Pi. Am genauesten, läuft fest am Board.</span></button>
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
  function drawSnaps() {
    const el = $('#csnaps'); if (!el || !usesCode(s.mode)) return;
    const e = acEntry(normCode(s.arrowcam)); const list = e ? Object.values(e.snaps) : [];
    el.innerHTML = list.map(x => `<figure style="margin:0"><img src="data:image/jpeg;base64,${x.jpg}" alt="Kamerabild" style="width:100%;max-width:320px;border-radius:10px"><figcaption class="muted"><small>${esc(x.label)}</small></figcaption></figure>`).join('');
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
      box.innerHTML = `<div class="card"><h2>${pi ? 'Zähler am Raspberry Pi koppeln' : 'Handy-Kamera koppeln'}</h2>
        ${pi ? `<ol class="steps-list"><li>Den ArrowMind-Zähler auf dem Raspberry Pi installieren – Schritt für Schritt in der <a href="#/zaehler-anleitung">Anleitung</a>.</li>
            <li>Am Ende der Installation steht ein <b>Board-Code</b> (auch auf der Statusseite <code>http://arrowcam.local:8080</code>).</li>
            <li>Den Code hier eintragen, dann <b>Alle kalibrieren</b> und <b>Ausrichten</b>.</li></ol>`
        : `<div class="row" style="gap:18px;align-items:center;flex-wrap:wrap">${qr ? `<div class="qr-card" style="max-width:170px;padding:8px">${qr}</div>` : ''}
            <ol class="steps-list" style="flex:1;min-width:240px"><li>Auf dem Kamera-Handy den QR-Code scannen oder <b>${esc(handyUrl().replace(/^https?:\/\//, ''))}</b> öffnen – ohne Anmeldung.</li>
            <li>Handy quer aufs Stativ, etwa 1 m vor das Board, <b>Kamera starten</b>.</li>
            <li>Den <b>Board-Code</b> vom Handy hier eintragen.</li></ol></div>`}
        <form id="facode" class="row" style="margin-top:12px"><input name="code" value="${esc(s.arrowcam || '')}" placeholder="Board-Code" maxlength="10" autocapitalize="characters" autocomplete="off" style="max-width:240px;text-transform:uppercase;letter-spacing:.12em"><button class="btn primary">Koppeln & testen</button></form>
        ${s.arrowcam ? `<div class="row" style="margin-top:12px;flex-wrap:wrap;gap:8px">
          <button class="btn small" data-ac="calibrate">${pi ? 'Alle kalibrieren' : 'Kalibrieren'}</button><button class="btn small" data-ac="set20">Ausrichten (Pfeil in die 20)</button>
          <button class="btn small" data-ac="reset">Board neu einlesen</button><button class="btn small" data-ac="snapshot">Kamerabild zeigen</button>
          ${pi ? '<button class="btn small ghost" data-ac="restart">Zähler neu starten</button>' : ''}</div>
          <p class="muted"><small>Die Befehle gehen an das gekoppelte Gerät, solange der Test läuft.</small></p><div id="csnaps" class="row" style="gap:10px;flex-wrap:wrap"></div>` : ''}</div>`;
      $('#facode').onsubmit = e => {
        e.preventDefault(); const c = normCode(e.target.code.value);
        if (c.length < 6) return toast('Der Board-Code hat 8 Zeichen', true);
        saveS({ arrowcam: c }); drawBox(); startTest();
      };
      box.querySelectorAll('[data-ac]').forEach(b => b.onclick = () => { if (!arrowcamCmd(normCode(s.arrowcam), b.dataset.ac)) return toast('Bitte zuerst den Test starten', true); toast('Befehl gesendet'); });
      drawSnaps();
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
  const label = { cam: '📱 Dieses Gerät filmt', handycam: '📱 Handy-Kamera', pi: '🎥 3 Kameras (Raspberry Pi)' }[s.mode];
  el.innerHTML = label ? `<span>${label}</span> <a class="btn small" href="#/board">Zählung ändern</a>` : '<span>Noch keine Zählung eingerichtet</span> <a class="btn small primary" href="#/board">Zählung einrichten</a>';
  return () => { };
}
