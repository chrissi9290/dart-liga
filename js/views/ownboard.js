// Einrichtung des eigenen Zählsystems: Webcams wählen, kalibrieren, live testen
import { esc, $, $$, toast, fail, confirmBox } from '../ui.js';
import { getBoardSettings, saveBoardSettings } from '../autodarts.js';
import { getOwn, saveOwn, listCameras, openCamera, OwnScorer } from '../ownscore.js';
import { camModel } from '../vision.js';
import { CAL_TARGETS } from '../topview.js';
import { boardSvg } from '../boardsvg.js';
import { dartLabel } from '../x01.js';
import { autoCalibrate, rotateCalibration } from '../autocal.js';
import * as train from '../traindata.js';

const RINGS = [6.35, 16, 99, 107, 162, 170];

export async function render(main) {
  let devices = [], previews = [null, null, null], scorer = null, testDarts = [], calib = null, dbg = null;
  const cleanup = () => { previews.forEach(p => p?.stream.getTracks().forEach(t => t.stop())); previews = [null, null, null]; scorer?.stop(); scorer = null; };

  const draw = () => {
    const cfg = getOwn(), s = getBoardSettings();
    const slot = i => cfg.cams[i] || {};
    main.innerHTML = `<p><a href="#/board" class="muted">← Board-Check</a></p>
    <div class="pagehead"><h1>Eigenes Zählsystem <span class="badge gold">Beta</span></h1>
      ${s.mode === 'own' ? '<span class="badge green">aktiv</span>' : `<button class="btn primary" id="useown" ${cfg.cams.some(c => c.pts?.length === 4) ? '' : 'disabled'}>Als Zählsystem verwenden</button>`}</div>
    <div class="card"><h2>So funktioniert es</h2>
      <p>Bis zu drei normale Webcams schauen von der Seite aufs Board. Die Seite vergleicht die Bilder vor und nach jedem Wurf, findet den neuen Dart und rechnet aus allen Kameras aus, wo die Spitze steckt. Das läuft komplett in deinem Browser – ohne Autodarts, ohne Scolia, ohne Abo.</p>
      <ul class="list">
        <li><b>Kameras:</b> 3 Webcams mit mindestens 720p, am besten gleiche Modelle. Jede an einen eigenen USB-Anschluss am PC – über einen gemeinsamen Hub reicht die Bandbreite oft nicht.</li>
        <li><b>Position:</b> rund ums Board bei etwa 12, 4 und 8 Uhr, 25–40 cm vor der Scheibe, flach von der Seite. Kameras eines Autodarts-Rings funktionieren auch, wenn sie per USB am PC hängen.</li>
        <li><b>Licht:</b> ein LED-Ring ums Board, gleichmäßig und ohne Flackern. Tageslicht und wechselnde Schatten stören die Erkennung.</li>
        <li><b>Fest montieren:</b> Wenn eine Kamera verrutscht, musst du sie neu kalibrieren.</li>
      </ul></div>
    <div class="grid c3">${[0, 1, 2].map(i => `<div class="card owncam">
      <h3 class="mb0">Kamera ${i + 1} ${slot(i).pts?.length === 4 ? '<span class="badge green">kalibriert</span>' : ''}</h3>
      <select data-dev="${i}" aria-label="Kamera ${i + 1} auswählen"><option value="">– keine –</option>${devices.map(d => `<option value="${esc(d.deviceId)}" ${d.deviceId === slot(i).deviceId ? 'selected' : ''}>${esc(d.label || `Kamera ${d.deviceId.slice(0, 6)}`)}</option>`).join('')}</select>
      <div class="ocv" data-view="${i}">${slot(i).deviceId ? `<div class="cam-missing">${scorer ? 'Kamera läuft im Live-Test' : 'Vorschau startet …'}</div>` : '<div class="cam-missing">Kamera auswählen</div>'}</div>
      ${slot(i).deviceId ? `<div class="row"><button class="btn small primary" data-auto="${i}">Automatisch kalibrieren</button><button class="btn small" data-cal="${i}">Von Hand</button>
        ${slot(i).pts?.length === 4 ? `<button class="btn small ghost" data-rot="${i}" data-dir="-1" aria-label="Zahlen eine Position gegen den Uhrzeigersinn drehen">⟲</button><button class="btn small ghost" data-rot="${i}" data-dir="1" aria-label="Zahlen eine Position im Uhrzeigersinn drehen">⟳</button><button class="btn small ghost" data-uncal="${i}">Löschen</button>` : ''}</div>
        ${slot(i).auto ? `<p class="muted"><small>Automatisch erkannt (${slot(i).auto.points} Punkte, Genauigkeit ca. ${slot(i).auto.error.toFixed(1)} mm). Liegen die grünen Linien neben den Drähten, mit ⟲ ⟳ drehen.</small></p>` : ''}` : ''}
      ${calib?.cam === i ? `<p class="calhint">Klicke im Bild genau auf die <b>Außenkante des Doppelrings ${esc(CAL_TARGETS[calib.pts.length].label)}</b> (${calib.pts.length + 1} von 4). <button class="btn small ghost" data-calcancel>Abbrechen</button></p>` : ''}
    </div>`).join('')}</div>
    <div class="grid c2">
      <div class="card"><h2>Live-Test</h2>
        <p class="muted" style="margin-top:0">Board leer machen, Test starten, dann werfen. Erkannte Darts erscheinen rechts. Nach dem Ziehen sollte „Darts gezogen“ kommen.</p>
        <div class="row">${scorer ? '<button class="btn" id="stoptest">Test beenden</button><button class="btn ghost" id="empty">Board ist jetzt leer</button>' : '<button class="btn primary" id="starttest">Test starten</button>'}</div>
        <div id="dbg" class="muted" style="margin-top:10px">${dbg ? esc(dbg) : ''}</div>
        <ol class="list" id="tdarts">${testDarts.slice().reverse().map(d => `<li>${d.takeout ? '<i>Darts gezogen</i>' : `<b>${esc(dartLabel(d))}</b><span class="spacer"></span><small class="muted">${d.spread != null ? `Kameras einig auf ${d.spread.toFixed(1)} mm` : 'eine Kamera'}</small>`}</li>`).join('')}</ol></div>
      <div class="card"><h2>Treffer</h2><div style="max-width:360px;margin:0 auto">${boardSvg(testDarts.slice(testDarts.map(d => !!d.takeout).lastIndexOf(true) + 1).slice(-3), { wire: true })}</div>
        <h3>Empfindlichkeit</h3>
        <label class="muted">Helligkeits-Schwelle: <b id="tv">${cfg.T}</b></label><input type="range" min="12" max="60" value="${cfg.T}" id="sensT">
        <label class="muted">Mindestgröße eines Darts (Pixel): <b id="av">${cfg.minArea}</b></label><input type="range" min="8" max="120" value="${cfg.minArea}" id="sensA">
        <p class="muted"><small>Werden Darts übersehen: Schwelle und Mindestgröße senken. Erkennt es Würfe, die keine sind (Licht, Schatten): beide erhöhen.</small></p></div>
    </div>
    <div class="grid c2">
      <div class="card"><h2>Selbstkontrolle</h2>
        <label class="row" style="color:var(--text)"><input type="checkbox" id="selfchk" ${cfg.selfCheck !== false ? 'checked' : ''}> Kameras selbst überwachen</label>
        <p class="muted"><small>Beim Start und alle 2 Minuten bei leerem Board sucht DartPulse das Board neu. Ist eine Kamera angestoßen oder verdreht worden (mehr als 3 Pixel), wird sie still neu kalibriert und du bekommst einen Hinweis.</small></p>
        ${scorer ? '<button class="btn small" id="chknow">Jetzt prüfen</button>' : '<p class="muted"><small>„Jetzt prüfen“ geht während des Live-Tests.</small></p>'}
        <ul class="list" id="chkres">${scorer ? scorer.cams.filter(c => c.lastCheck).map(c => `<li>Kamera ${c.cfg.slot + 1}<span class="spacer"></span><small class="muted">Abweichung ${c.lastCheck.dev.toFixed(1)} px · Genauigkeit ${c.lastCheck.error.toFixed(1)} mm</small></li>`).join('') : ''}</ul></div>
      <div class="card"><h2>Trainingsdaten für die KI</h2>
        <label class="row" style="color:var(--text)"><input type="checkbox" id="collect" ${cfg.collect ? 'checked' : ''}> Beim Spielen Trainingsdaten sammeln</label>
        <p class="muted"><small>Zu jedem erkannten Dart werden die Kamerabilder vorher/nachher und das endgültige Ergebnis (mit deinen Korrekturen) gespeichert – nur hier im Browser, höchstens 5000 Darts. Daraus kann später eine eigene KI-Erkennung trainiert werden.</small></p>
        <p id="tstats" class="muted">Zähle …</p>
        <div class="row"><button class="btn small" id="texport">Als ZIP exportieren</button><button class="btn small ghost" id="tclear">Alle löschen</button></div></div>
    </div>`;
    bind();
    attachPreviews();
  };

  const attachPreviews = () => {
    const cfg = getOwn();
    [0, 1, 2].forEach(async i => {
      const box = main.querySelector(`[data-view="${i}"]`); if (!box) return;
      const dev = cfg.cams[i]?.deviceId; if (!dev || scorer) return;
      try {
        if (!previews[i] || previews[i].dev !== dev) { previews[i]?.stream.getTracks().forEach(t => t.stop()); previews[i] = { ...(await openCamera(dev)), dev }; }
        const { video } = previews[i];
        box.innerHTML = ''; video.className = 'ocv-video'; box.appendChild(video);
        const cv = document.createElement('canvas'); cv.className = 'ocv-overlay'; box.appendChild(cv);
        drawOverlay(i, cv, video);
        box.onclick = e => { if (calib?.cam !== i) return; const r = video.getBoundingClientRect(); calib.pts.push([(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]); if (calib.pts.length === 4) finishCal(); else draw(); };
      } catch (e) { box.innerHTML = `<div class="cam-missing">Kamera lässt sich nicht öffnen: ${esc(e.message)}</div>`; }
    });
  };

  // Ringe und Segmentlinien der Kalibrierung über das Livebild legen
  const drawOverlay = (i, cv, video) => {
    const cfg = getOwn(), pts = calib?.cam === i ? null : cfg.cams[i]?.pts;
    const W = video.clientWidth || 320, H = video.clientHeight || 180;
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, W, H);
    if (calib?.cam === i) { g.fillStyle = '#f2c230'; calib.pts.forEach(([x, y]) => { g.beginPath(); g.arc(x * W, y * H, 5, 0, 7); g.fill(); }); return; }
    if (pts?.length !== 4) return;
    const m = camModel(pts, 64, 36);
    const P = (mx, my) => { const [u, v] = m.toPx(mx, my); return [(u + .5) / 64 * W, (v + .5) / 36 * H]; };
    g.strokeStyle = 'rgba(19,168,92,.9)'; g.lineWidth = 1.2;
    for (const r of RINGS) { g.beginPath(); for (let a = 0; a <= 360; a += 6) { const [x, y] = P(r * Math.cos(a * Math.PI / 180), r * Math.sin(a * Math.PI / 180)); a ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
    for (let k = 0; k < 20; k++) { const a = (k * 18 - 99) * Math.PI / 180; const [x1, y1] = P(16 * Math.cos(a), 16 * Math.sin(a)), [x2, y2] = P(170 * Math.cos(a), 170 * Math.sin(a)); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
  };

  const finishCal = () => {
    const cfg = getOwn(), cams = [...cfg.cams];
    try { camModel(calib.pts, 64, 36); } catch (e) { toast('Die Punkte passen nicht zusammen – bitte noch einmal', true); calib = null; draw(); return; }
    cams[calib.cam] = { ...cams[calib.cam], pts: calib.pts, auto: null };
    saveOwn({ cams }); calib = null; toast('Kamera kalibriert – die grünen Linien sollten jetzt auf den Drähten liegen'); draw();
  };

  const bind = () => {
    $$('[data-dev]', main).forEach(sel => sel.onchange = () => {
      const i = +sel.dataset.dev, cams = [...getOwn().cams];
      const d = devices.find(x => x.deviceId === sel.value);
      cams[i] = sel.value ? { deviceId: sel.value, label: d?.label || '' } : {};
      saveOwn({ cams }); draw();
    });
    $$('[data-cal]', main).forEach(b => b.onclick = () => { calib = { cam: +b.dataset.cal, pts: [] }; draw(); });
    $$('[data-auto]', main).forEach(b => b.onclick = async () => {
      const i = +b.dataset.auto, pv = previews[i];
      if (!pv) return toast('Kamera-Vorschau läuft noch nicht', true);
      b.disabled = true; b.textContent = 'Suche Board …';
      try {
        const v = pv.video, w = 640, h = Math.round(640 * v.videoHeight / v.videoWidth) || 360;
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(v, 0, 0, w, h);
        const res = autoCalibrate(g.getImageData(0, 0, w, h).data, w, h);
        if (res.error > 6) throw new Error(`Das Board wurde nur ungenau gefunden (${res.error.toFixed(1)} mm). Licht verbessern oder von Hand kalibrieren.`);
        const cams = [...getOwn().cams]; cams[i] = { ...cams[i], pts: res.pts, auto: { points: res.points, error: res.error } };
        saveOwn({ cams }); toast('Board gefunden und kalibriert'); draw();
      } catch (e) { toast(e.message, true); b.disabled = false; b.textContent = 'Automatisch kalibrieren'; }
    });
    $$('[data-rot]', main).forEach(b => b.onclick = () => {
      const i = +b.dataset.rot, cams = [...getOwn().cams];
      cams[i] = { ...cams[i], pts: rotateCalibration(cams[i].pts, +b.dataset.dir) }; saveOwn({ cams }); draw();
    });
    $$('[data-uncal]', main).forEach(b => b.onclick = () => { const cams = [...getOwn().cams]; delete cams[+b.dataset.uncal].pts; saveOwn({ cams }); draw(); });
    const cc = $('[data-calcancel]'); if (cc) cc.onclick = e => { e.stopPropagation(); calib = null; draw(); };
    const uo = $('#useown'); if (uo) uo.onclick = () => { saveBoardSettings({ ...getBoardSettings(), mode: 'own' }); toast('Eigene Kameras sind jetzt dein Zählsystem'); draw(); };
    $('#selfchk').onchange = e => saveOwn({ selfCheck: e.target.checked });
    $('#collect').onchange = e => { saveOwn({ collect: e.target.checked }); toast(e.target.checked ? 'Trainingsdaten werden gesammelt' : 'Sammeln aus'); };
    const cn = $('#chknow'); if (cn) cn.onclick = () => {
      if (scorer.inBoard > 0) return toast('Erst die Darts ziehen – die Prüfung braucht ein leeres Board', true);
      const fixed = scorer.selfCheck('manual');
      toast(fixed.length ? `Kamera ${fixed.map(f => f.slot + 1).join(', ')} neu kalibriert` : 'Alles in Ordnung – keine Kamera verrutscht'); draw();
    };
    train.stats().then(st => {
      const el = $('#tstats'); if (!el) return;
      el.innerHTML = st.total ? `<b>${st.total}</b> Darts gespeichert (${(st.bytes / 1048576).toFixed(1)} MB): ${st.ok} bestätigt, ${st.fixed} korrigiert${st.unclear ? `, ${st.unclear} unklar` : ''}${st.open ? `, ${st.open} ohne Ergebnis` : ''}` : 'Noch keine Daten.';
    });
    $('#texport').onclick = async e => {
      const b = e.target; b.disabled = true; b.textContent = 'Packe …';
      try {
        const { blob, n } = await train.exportZip();
        if (!n) { toast('Noch keine Trainingsdaten', true); return; }
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `dartpulse-trainingsdaten-${new Date().toISOString().slice(0, 10)}.zip`; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      } catch (err) { fail(err); } finally { b.disabled = false; b.textContent = 'Als ZIP exportieren'; }
    };
    $('#tclear').onclick = async () => { if (!(await confirmBox('Alle gespeicherten Trainingsdaten löschen?'))) return; await train.clearAll(); toast('Gelöscht'); draw(); };
    $('#sensT').oninput = e => { saveOwn({ T: +e.target.value }); $('#tv').textContent = e.target.value; };
    $('#sensA').oninput = e => { saveOwn({ minArea: +e.target.value }); $('#av').textContent = e.target.value; };
    const st = $('#starttest'); if (st) st.onclick = async () => {
      previews.forEach(p => p?.stream.getTracks().forEach(t => t.stop())); previews = [null, null, null];
      testDarts = [];
      scorer = new OwnScorer({
        onDart: d => { testDarts.push(d); draw(); },
        onTakeout: () => { testDarts.push({ takeout: true }); draw(); },
        onStatus: (s, t) => { dbg = t; const el = $('#dbg'); if (el) el.textContent = t; },
        onDebug: info => { if (info.state) { const el = $('#dbg'); if (el) el.textContent = `${info.state === 'moving' ? 'Bewegung …' : 'ruhig'} · Darts im Board: ${info.inBoard}`; } },
      });
      draw(); await scorer.start();
    };
    const sp = $('#stoptest'); if (sp) sp.onclick = () => { scorer.stop(); scorer = null; dbg = null; draw(); };
    const em = $('#empty'); if (em) em.onclick = () => { scorer.resetEmpty(); toast('Referenz gesetzt: Board leer'); };
  };

  main.innerHTML = '<div class="card">Kameras werden gesucht …</div>';
  devices = await listCameras();
  if (!devices.length) main.innerHTML = '<div class="card"><h2>Keine Kamera gefunden</h2><p>Schließe eine Webcam an und erlaube den Kamerazugriff in der Adresszeile des Browsers. Dann die Seite neu laden.</p></div>';
  else draw();
  return cleanup;
}
