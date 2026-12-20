// Zählung: Wie kommen die Darts ins Spiel? Eingabe per Hand, ArrowMind-Kamera-Zähler oder ArrowCam.
import { esc, $, toast } from '../ui.js';
import { getBoardSettings, saveBoardSettings, Counter, MODES, loadCam, arrowcamCmd, normCode } from '../counter.js';
import { dartLabel } from '../x01.js';
import { getCaller, saveCaller, voices, say, words, SOUND_SLOTS, saveSound, hasSound } from '../caller.js';
import { boardSvg } from '../boardsvg.js';
import { captureSnap } from '../snapshots.js';

const INFO = {
  hand: 'Im Spiel tippst du die <b>Summe jeder Aufnahme</b> ein (z. B. 60) oder gibst <b>Dart für Dart</b> ein. Bei Online-Spielen sieht dein Gegner jede Eingabe sofort; Korrekturen muss er bestätigen.',
  cam: 'Der <b>Kamera-Zähler</b> von ArrowMind erkennt deine Darts selbst – mit dem Handy oder Tablet auf einem Stativ vor dem Board, oder mit bis zu drei USB-Kameras am Lichtring. Alles läuft in deinem Browser, es werden keine Bilder hochgeladen. <b>Beta:</b> Erkannte Darts kannst du jederzeit korrigieren.',
  arrowcam: 'Die <b>ArrowCam</b> ist ein kleines Zählgerät (Raspberry Pi mit Kamera) am Board. Sie erkennt die Darts selbst und schickt sie übers Internet. Hier nur den <b>Board-Code</b> eintragen, der nach der Installation auf dem Gerät steht. <b>Beta.</b>',
};

export async function render(main) {
  let s = getBoardSettings();
  let test = null;
  const live = { status: 'off', text: '', darts: [], log: [] };

  main.innerHTML = `<div class="pagehead"><h1>Zählung</h1><a class="btn" href="#/spielen">Zum Spielen →</a></div>
  <p class="muted">Lege fest, wie deine Darts ins Spiel kommen. Du kannst das jederzeit ändern – und im Spiel immer auch per Hand eingeben oder korrigieren.</p>
  <div class="card"><h2>So wird gezählt</h2>
    <div class="cnt-modes">${Object.entries(MODES).map(([k, t]) => `<label class="cnt-mode"><input type="radio" name="cmode" value="${k}" ${s.mode === k ? 'checked' : ''}><span><b>${esc(t)}</b></span></label>`).join('')}</div>
    <p class="muted" id="cinfo" style="margin-bottom:0"></p>
  </div>
  <div id="cbox"></div>
  <div class="card" id="clive"></div>
  <div class="card"><h2>Optionen</h2>
    <label class="row" style="color:var(--text)"><input type="checkbox" id="otake" ${s.takeoutMiss ? 'checked' : ''}> Beim Herausziehen fehlende Darts als daneben werten (Kamera/ArrowCam)</label>
    <label class="row" style="color:var(--text)"><input type="checkbox" id="osnap" ${s.snapshots !== false ? 'checked' : ''}> Nach jeder Aufnahme ein Board-Foto speichern (für Korrekturen, 30 Tage – nur mit Kamera-Zähler)</label>
    <div class="row" style="margin-top:8px"><button type="button" class="btn small ghost" id="snaptest">Foto testen</button></div><div id="snapout"></div>
  </div>
  <div class="card" id="callercard"></div>`;

  const saveS = patch => { s = { ...getBoardSettings(), ...patch }; saveBoardSettings(s); };
  $('#otake').onchange = e => saveS({ takeoutMiss: e.target.checked });
  $('#osnap').onchange = e => saveS({ snapshots: e.target.checked });
  $('#snaptest').onclick = async () => {
    try { const img = await captureSnap({}); $('#snapout').innerHTML = `<img src="${img}" alt="Testfoto" style="max-width:260px;border-radius:10px;margin-top:8px">`; }
    catch (e) { $('#snapout').innerHTML = `<p class="muted">${esc(e.message)} – Fotos gibt es nur, während der Kamera-Zähler läuft.</p>`; }
  };

  const stopTest = () => { if (test) { test.disconnect(); test = null; } };
  const startTest = () => {
    stopTest(); live.darts = []; live.log = [];
    test = new Counter({
      onDart: d => { live.darts.push(d); if (live.darts.length > 3) live.darts = [d]; live.log.unshift(dartLabel(d)); live.log = live.log.slice(0, 12); drawLive(); },
      onTakeout: () => { live.darts = []; live.log.unshift('— gezogen —'); drawLive(); },
      onStatus: (st, text) => { live.status = st; live.text = text; drawLive(); },
    });
    test.connect();
  };
  function drawLive() {
    const el = $('#clive'); if (!el) return;
    if (s.mode === 'hand') { el.innerHTML = `<h2>Test</h2><p class="muted">Bei Eingabe per Hand gibt es nichts zu verbinden. Im Spiel erscheint das Eingabefeld automatisch.</p>`; return; }
    el.innerHTML = `<h2>Test</h2>
      <p class="row"><span class="dot ${live.status === 'connected' ? 'on' : live.status === 'error' ? 'err' : ''}"></span><span>${esc(live.text || 'nicht gestartet')}</span></p>
      <div class="row" style="gap:16px;align-items:flex-start;flex-wrap:wrap"><div style="width:220px">${boardSvg(live.darts)}</div>
        <div><b>Erkannt:</b><p>${live.log.map(esc).join(' · ') || '<span class="muted">Wirf ein paar Darts.</span>'}</p></div></div>
      <div class="row">${test ? '<button class="btn" id="tstop">Test beenden</button>' : '<button class="btn primary" id="tgo">Test starten</button>'}</div>`;
    const go = $('#tgo'); if (go) go.onclick = startTest;
    const st = $('#tstop'); if (st) st.onclick = () => { stopTest(); live.status = 'off'; live.text = ''; drawLive(); };
  }

  async function drawBox() {
    $('#cinfo').innerHTML = INFO[s.mode];
    const box = $('#cbox');
    if (s.mode === 'cam') {
      box.innerHTML = '<div class="card amcam" id="camCard"><p class="muted">Kamera-Zähler wird geladen …</p></div>';
      try { const C = await loadCam(); C.card($('#camCard')); }
      catch (e) { $('#camCard').innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
    } else if (s.mode === 'arrowcam') {
      box.innerHTML = `<div class="card"><h2>ArrowCam koppeln</h2>
        <form id="facode" class="row"><input name="code" value="${esc(s.arrowcam || '')}" placeholder="Board-Code" maxlength="10" autocapitalize="characters" autocomplete="off" style="max-width:240px;text-transform:uppercase;letter-spacing:.12em"><button class="btn primary">Speichern & testen</button></form>
        ${s.arrowcam ? `<div class="row" style="margin-top:12px;flex-wrap:wrap;gap:8px">
          <button class="btn small" data-ac="calibrate">Kalibrieren</button><button class="btn small" data-ac="set20">Ausrichten (Pfeil in die 20)</button>
          <button class="btn small" data-ac="reset">Board neu einlesen</button><button class="btn small ghost" data-ac="restart">Gerät neu starten</button></div>
          <p class="muted"><small>Die Befehle gehen an die gekoppelte ArrowCam, solange der Test läuft.</small></p>` : ''}</div>`;
      $('#facode').onsubmit = e => {
        e.preventDefault(); const c = normCode(e.target.code.value);
        if (c.length < 6) return toast('Der Board-Code hat 8 Zeichen', true);
        saveS({ arrowcam: c }); drawBox(); startTest();
      };
      box.querySelectorAll('[data-ac]').forEach(b => b.onclick = () => { if (!arrowcamCmd(normCode(s.arrowcam), b.dataset.ac)) return toast('Bitte zuerst den Test starten', true); toast('Befehl gesendet'); });
    } else box.innerHTML = '';
    drawLive();
  }

  main.querySelectorAll('[name=cmode]').forEach(r => r.onchange = () => { stopTest(); saveS({ mode: r.value }); live.status = 'off'; live.text = ''; drawBox(); });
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
  const label = { hand: '⌨ Eingabe per Hand', cam: '📷 Kamera-Zähler', arrowcam: '🎯 ArrowCam' }[s.mode] || '⌨ Eingabe per Hand';
  el.innerHTML = `<span>${label}</span> <a class="btn small" href="#/board">Zählung ändern</a>`;
  return () => { };
}
