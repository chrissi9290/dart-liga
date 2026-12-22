// Handy als Kamera (#/handykamera) – nach dem Vorbild von ArrowMind.
// Das Handy filmt das Board, erkennt die Darts selbst (Kamera-Zähler) und schickt jeden Treffer über einen
// Live-Kanal ("arrowcam-<CODE>") an das Spielgerät. Auf dem Spielgerät: Zählung → Handy → „Ein anderes Handy filmt“ → Code.
// Bilder verlassen das Handy nur, wenn das Spielgerät ausdrücklich ein Kamerabild anfordert (zum Prüfen der Ausrichtung).
import { esc } from '../ui.js';
import { loadCam, arrowmindClient } from '../counter.js';

const KEY = 'dartpulse:handykamera', ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const rnd = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(x => ABC[x % ABC.length]).join(''); };
let cfg = {}; try { cfg = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { }
if (!cfg.code) cfg.code = rnd(8); if (!cfg.name) cfg.name = 'Handy-Kamera';
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { } };
save();

const H = { on: false, state: 'aus', msg: '', peer: 0, last: [] };
let C = null, sb = null, ch = null, box = null, drawT = null, busy = false, wake = null;
const cam = () => C && C.cams[0];

/* ---------- Live-Kanal ---------- */
const send = (event, payload) => { try { ch && ch.send({ type: 'broadcast', event, payload: payload || {} }); } catch { } };
function status() {
  const k = cam(), c = k && k.cal;
  return { state: H.state, msg: H.msg, kind: 'handy', version: 'web', code: cfg.code, name: cfg.name, platform: 'Handy (Browser)',
    cams: k ? [{ id: 'env', label: 'Handy-Kamera', calibrated: !!k.H, q: c && c.q != null ? +(+c.q).toFixed(2) : null }] : [],
    calibrated: !!(k && k.H), t: Math.floor(Date.now() / 1000) };
}
const push = () => { send('status', status()); render(); };
function snapshot() {
  const k = cam(); if (!k || !k.video || !k.video.videoWidth) return;
  const w = 480, h = Math.round(w * k.video.videoHeight / k.video.videoWidth), c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(k.video, 0, 0, w, h); rings(g, w, h);
  send('snap', { cam: 'env', label: 'Handy-Kamera', jpg: c.toDataURL('image/jpeg', 0.7).split(',')[1] });
}
async function onCmd(p) {
  const a = (p || {}).a; H.peer = Date.now();
  if (a === 'hello') return push();
  if (a === 'snapshot') return snapshot();
  if (a === 'calibrate') return calibrate();
  if (a === 'set20') return begin20();
  if (a === 'reset') { C.resetRef(); H.msg = 'Board neu eingelesen. Bereit.'; return push(); }
  if (a === 'sens') { C.sens = Math.max(0.6, Math.min(1.8, +p.v || 1)); return push(); }
  if (a === 'rename') { cfg.name = String(p.v || '').trim().slice(0, 40) || 'Handy-Kamera'; save(); return push(); }
  if (a === 'rotate' && cam() && cam().H) { C._rot(cam(), +p.deg || 0); setTimeout(snapshot, 300); return push(); }
  H.msg = 'Das geht bei der Handy-Kamera nicht.'; push();
}
let hbT = null;
async function connect() {
  if (ch) return;
  sb = await arrowmindClient();
  ch = sb.channel('arrowcam-' + cfg.code, { config: { broadcast: { self: false }, private: false } })
    .on('broadcast', { event: 'cmd' }, m => onCmd(m.payload))
    .on('broadcast', { event: 'hello' }, () => { H.peer = Date.now(); push(); })
    .subscribe(st => { if (st === 'SUBSCRIBED') push(); else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') { H.msg = 'Verbindung wird wiederhergestellt …'; render(); } });
  clearInterval(hbT); hbT = setInterval(() => send('status', status()), 60000);
}
function disconnect() { clearInterval(hbT); hbT = null; try { ch && sb.removeChannel(ch); } catch { } ch = null; }

/* ---------- Kamera ---------- */
function relay(ev) {
  if (ev.type === 'dart') {
    const d = ev.d, name = window.DT.nm ? window.DT.nm(d) : '';
    H.last.unshift(name); H.last = H.last.slice(0, 6);
    send('dart', { n: d.n, m: d.m, name, xy: d.xy, t: Date.now() / 1000, conf: 0.8 });
    H.state = 'bereit'; H.msg = 'Erkannt: ' + name; push();
  } else if (ev.type === 'takeout') { send('takeout', {}); H.msg = 'Pfeile gezogen. Bereit.'; push(); }
}
async function keepAwake() { try { wake = await navigator.wakeLock?.request('screen'); } catch { } }
async function calibrate() {
  if (busy) return; busy = true; H.state = 'kalibriert'; H.msg = 'Suche das Board …'; push();
  if (C.on) C.stop();
  C.relay = relay; C.headless = true;
  if (!await C.open()) { busy = false; H.state = 'fehler'; H.msg = C.err || 'Kamera nicht verfügbar.'; return push(); }
  await new Promise(r => setTimeout(r, 900));
  let r = await C._cal(cam(), null); if (!r.ok) { await new Promise(t => setTimeout(t, 600)); r = await C._cal(cam(), null); }
  busy = false;
  if (!r.ok) { H.state = 'fehler'; H.msg = r.msg || 'Board nicht gefunden. Ganzes Board ins Bild, gutes Licht.'; push(); return false; }
  const fr = (cam().cal || {}).flat > 0.86 ? ' Tipp: Das Handy schaut fast gerade aufs Board – schräg von unten oder von der Seite sieht es die Spitzen besser.' : '';
  H.step20 = 'stecken'; H.state = 'ausrichten';
  H.msg = `Board erkannt (Ring ${Math.round(((cam().cal || {}).q || 0) * 100)} %). Jetzt einen Dart in die 20 stecken – egal ob Single, Double oder Triple –, Hand aus dem Bild und „Dart steckt – Bestätigen“.` + fr;
  keepAwake(); await connect().catch(() => { }); push(); draw(); return true;
}
async function start(keepMsg) {
  C.relay = relay; C.headless = true; C.err = '';
  if (!C.ready()) return calibrate();
  const ok = await C.start();
  if (!ok) { H.state = 'fehler'; H.msg = C.err || 'Kamera konnte nicht starten.'; return push(); }
  H.on = true; H.state = 'bereit'; if (!keepMsg) H.msg = 'Kamera läuft. Bereit.';
  keepAwake();
  await connect().catch(e => { H.msg = 'Keine Verbindung zum Server: ' + (e.message || e); });
  push(); draw();
}
// Lage der 20 festlegen: Dart in die 20 STECKEN und bestätigen (statt werfen)
async function begin20() {
  if (busy) return; if (C.on) C.stop(); H.on = false;
  C.relay = relay; C.headless = true;
  if (!await C.open()) { H.state = 'fehler'; H.msg = C.err || 'Kamera nicht verfügbar.'; return push(); }
  H.state = 'ausrichten';
  if (cam().calRef) { H.step20 = 'stecken'; H.msg = 'Steck einen Dart in die 20, Hand aus dem Bild, dann „Dart steckt – Bestätigen“.'; }
  else { H.step20 = 'frei'; H.msg = 'Erst alle Darts aus dem Board ziehen und „Board ist frei“ tippen.'; }
  push(); draw();
}
function free20() { C.snapRef(); H.step20 = 'stecken'; H.msg = 'Jetzt einen Dart in die 20 stecken, Hand aus dem Bild, dann „Dart steckt – Bestätigen“.'; push(); }
async function conf20() {
  const r = C.find20()[0];
  if (!r.ok) { H.msg = r.msg.replace(/Pfeil/g, 'Dart'); return push(); }
  H.step20 = null; H.msg = '✓ Die 20 ist festgelegt' + (r.turned ? ' (Bild gedreht)' : '') + '. Dart herausziehen – dann zählt das Handy.';
  await start(true); setTimeout(snapshot, 400);
}
function align() {
  if (!C.on) return; C.align = true; C.alignLeft = 3; C.aligned = null; H.state = 'ausrichten'; H.msg = 'Wirf einen Pfeil in die 20 (egal ob Single, Double oder Triple).'; push();
  const w = setInterval(() => { if (!C.align) { clearInterval(w); H.state = 'bereit'; H.msg = C.msg || 'Ausgerichtet.'; push(); setTimeout(snapshot, 300); } }, 500);
}
function stop() {
  H.on = false; H.step20 = null; H.state = 'aus'; H.msg = ''; push();
  if (C) { C.stop(); C.relay = null; C.headless = false; }
  disconnect(); clearInterval(drawT); drawT = null;
  try { wake?.release(); } catch { } wake = null;
}

/* ---------- Ringe einzeichnen ---------- */
function rings(g, w, h) {
  const k = cam(); if (!k || !k.Hi) return;
  const P = (x, y) => { const p = C.toImage(x, y); return [p[0] * w, p[1] * h]; };
  g.lineWidth = Math.max(1, w / 260); g.strokeStyle = 'rgba(47,220,152,.85)';
  for (const r of [6.35, 15.9, 99, 107, 162, 170]) { g.beginPath(); for (let a = 0; a <= 360; a += 6) { const p = P(r * Math.cos(a * Math.PI / 180), r * Math.sin(a * Math.PI / 180)); a ? g.lineTo(...p) : g.moveTo(...p); } g.stroke(); }
  g.fillStyle = '#fff'; g.font = `bold ${Math.round(w / 22)}px Inter,sans-serif`; g.textAlign = 'center'; g.fillText('20', ...P(0, 194));
  const L = C.last; if (L && Date.now() - L.at < 6000 && L.d.xy) { const p = P(L.d.xy[0], L.d.xy[1]); g.fillStyle = '#ff4d5e'; g.beginPath(); g.arc(p[0], p[1], Math.max(4, w / 60), 0, 7); g.fill(); }
}
function draw() {
  clearInterval(drawT);
  drawT = setInterval(() => {
    const k = cam(), slot = box && box.querySelector('#kmSlot'); if (!slot || !k || !k.video) return;
    if (k.video.parentNode !== slot) { slot.prepend(k.video); k.video.play().catch(() => { }); }
    let o = slot.querySelector('canvas'); if (!o) { o = document.createElement('canvas'); o.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'; slot.appendChild(o); }
    const w = Math.round(slot.clientWidth * 1.5) || 400, h = Math.round(w * (k.video.videoHeight || 3) / (k.video.videoWidth || 4));
    if (o.width !== w || o.height !== h) { o.width = w; o.height = h; }
    const g = o.getContext('2d'); g.clearRect(0, 0, w, h); rings(g, w, h);
  }, 250);
}

/* ---------- Seite ---------- */
const TXT = { aus: 'Aus', bereit: 'Zählt', kalibriert: 'Kalibriert …', ausrichten: 'Ausrichten', fehler: 'Problem' };
function render() {
  if (!box || !document.body.contains(box)) return;
  const code = cfg.code.slice(0, 4) + ' ' + cfg.code.slice(4), peer = H.peer && Date.now() - H.peer < 120000;
  const dot = H.state === 'bereit' ? 'on' : H.state === 'fehler' ? 'err' : '';
  box.innerHTML = `<div class="pagehead"><div><span class="badge">Beta</span><h1 style="margin-top:6px">Handy als Kamera</h1></div></div>
    ${!H.on && !busy && !H.step20 ? `<p class="muted" style="max-width:760px">Dieses Handy filmt das Board und erkennt jeden Dart selbst. Gespielt wird auf einem anderen Gerät – PC, Tablet oder zweites Handy.</p>
      <div class="card" style="max-width:760px"><h2>So stellst du es auf</h2><ol class="steps-list">
        <li>Handy <b>quer</b> auf ein Stativ, etwa <b>1 m vor dem Board</b>, leicht seitlich und etwas unterhalb der Bull-Höhe.</li>
        <li>Das <b>ganze Board mit Rand</b> muss im Bild sein. Gleichmäßiges Licht, möglichst ohne harte Schatten.</li>
        <li>Ladekabel anstecken – der Bildschirm bleibt an, solange diese Seite offen ist.</li></ol>
        <div class="row" style="margin-top:14px;gap:8px;flex-wrap:wrap"><button class="btn primary" id="kmGo">Kamera starten</button><a class="btn" href="#/zaehler-anleitung">Anleitung</a></div>
        ${H.msg ? `<p class="${H.state === 'fehler' ? 'fix-banner' : 'muted'}" style="margin-top:12px">${esc(H.msg)}</p>` : ''}</div>`
    : `<div class="km-wrap">
        <div class="km-cam"><div id="kmSlot" class="km-slot"></div></div>
        <div class="card km-side" style="margin:0">
          <div class="row" style="gap:10px;align-items:center;flex-wrap:wrap"><span class="dot ${dot}"></span><b>${esc(TXT[H.state] || H.state)}</b>${peer ? '<span class="badge green">Spielgerät verbunden</span>' : ''}</div>
          <p class="muted" style="margin:12px 0 0">Board-Code</p><div class="km-code">${esc(code)}</div>
          <p class="muted"><small>Auf dem Spielgerät: <b>Zählung → Handy → Ein anderes Handy filmt</b> → diesen Code eingeben.</small></p>
          ${H.msg ? `<p class="${H.state === 'fehler' ? 'fix-banner' : ''}" style="margin-top:8px">${esc(H.msg)}</p>` : ''}
          ${H.last.length ? `<p class="muted">Zuletzt: <b>${H.last.map(esc).join(' · ')}</b></p>` : ''}
          <div class="row" style="flex-wrap:wrap;gap:8px;margin-top:12px">
            ${H.step20 === 'frei' ? '<button class="btn small primary" id="kmFree">Board ist frei</button>' : H.step20 === 'stecken' ? '<button class="btn small primary" id="kmConf">Dart steckt – Bestätigen</button><button class="btn small ghost" id="kmSkip">Überspringen</button>' : `<button class="btn small" id="kmAlign"${busy ? ' disabled' : ''}>20 festlegen (Dart stecken)</button>`}
            <button class="btn small" id="kmCal"${busy ? ' disabled' : ''}>Neu kalibrieren</button>
            <button class="btn small" id="kmReset"${!H.on ? ' disabled' : ''}>Board neu einlesen</button>
            <button class="btn small ghost" id="kmStop">Beenden</button></div>
          <details style="margin-top:12px"><summary class="muted" style="cursor:pointer">Name und neuer Code</summary>
            <div class="row" style="flex-wrap:wrap;gap:8px;margin-top:8px"><input id="kmName" maxlength="40" value="${esc(cfg.name)}" style="flex:1 1 160px"><button class="btn small" id="kmRen">Speichern</button></div>
            <button class="btn small ghost" id="kmNew" style="margin-top:8px">Neuen Code erzeugen</button>
            <p class="muted"><small>Ein neuer Code trennt alle gekoppelten Spielgeräte.</small></p></details>
        </div></div>`}`;
  const q = s => box.querySelector(s);
  q('#kmGo') && (q('#kmGo').onclick = async () => { H.msg = ''; C.setCams([]); render(); if (C.ready()) await start(); else await calibrate(); });
  q('#kmCal') && (q('#kmCal').onclick = () => calibrate());
  q('#kmAlign') && (q('#kmAlign').onclick = () => begin20());
  q('#kmFree') && (q('#kmFree').onclick = () => free20());
  q('#kmConf') && (q('#kmConf').onclick = () => conf20());
  q('#kmSkip') && (q('#kmSkip').onclick = () => { H.step20 = null; start(); });
  q('#kmReset') && (q('#kmReset').onclick = () => onCmd({ a: 'reset' }));
  q('#kmStop') && (q('#kmStop').onclick = () => stop());
  q('#kmRen') && (q('#kmRen').onclick = () => onCmd({ a: 'rename', v: q('#kmName').value }));
  q('#kmNew') && (q('#kmNew').onclick = () => { const run = H.on; disconnect(); cfg.code = rnd(8); save(); if (run) connect().then(push); else render(); });
  if (H.on || busy || H.step20) draw();
}

export async function render_(main) {
  box = main;
  main.innerHTML = '<p class="muted">Kamera-Zähler wird geladen …</p>';
  try { C = await loadCam(); } catch (e) { main.innerHTML = `<div class="card"><h2>Kamera-Zähler nicht verfügbar</h2><p>${esc(e.message)}</p></div>`; return; }
  render();
  return () => { if (H.on || busy || H.step20) stop(); box = null; };
}
export { render_ as render };
