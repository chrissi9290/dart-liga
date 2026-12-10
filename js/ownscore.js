// Eigenes Zählsystem: bis zu 3 Webcams direkt im Browser. Gleiche Schnittstelle wie AutodartsBoard
// (onDart, onTakeout, onStatus), damit alle Spielansichten es ohne Änderung nutzen können.
import { getBoardSettings, saveBoardSettings } from './autodarts.js';
import { camModel, toGray, changedCount, detectDart } from './vision.js';
import { autoCalibrate, rotateCalibration } from './autocal.js';
import * as train from './traindata.js';

const PROC_W = 640;                 // Verarbeitungsbreite (Bilder werden verkleinert)
const TICK_MS = 90;                 // ~11 Bilder/s
const STILL_TICKS = 3;              // so viele ruhige Bilder hintereinander = „Darts stecken“
const CHECK_EVERY = 120000;         // Selbstkontrolle der Kameras alle 2 Minuten (nur bei leerem Board)
const MOVED_PX = 3;                 // ab so viel Pixel Abweichung gilt eine Kamera als verrutscht

export const ownDefaults = { cams: [], T: 28, minArea: 25, hand: 0.05, empty: 0.004, selfCheck: true, collect: false };
export function getOwn() { return { ...ownDefaults, ...(getBoardSettings().own || {}) }; }
export function saveOwn(patch) { const s = getBoardSettings(); s.own = { ...getOwn(), ...patch }; saveBoardSettings(s); }

let active = null; // laufende Instanz (für Board-Fotos und Bild im Bild)
export const ownStreams = () => active ? active.cams.map(c => c.stream).filter(Boolean) : [];

export async function listCameras() {
  try {
    // Ohne vorherige Freigabe liefern Browser keine Namen – einmal kurz fragen
    let devs = await navigator.mediaDevices.enumerateDevices();
    if (!devs.some(d => d.kind === 'videoinput' && d.label)) {
      const s = await navigator.mediaDevices.getUserMedia({ video: true }); s.getTracks().forEach(t => t.stop());
      devs = await navigator.mediaDevices.enumerateDevices();
    }
    return devs.filter(d => d.kind === 'videoinput');
  } catch { return []; }
}

export async function openCamera(deviceId) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { deviceId: deviceId ? { exact: deviceId } : undefined, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false });
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.srcObject = stream;
  await video.play();
  for (let i = 0; i < 40 && !video.videoWidth; i++) await new Promise(r => setTimeout(r, 50));
  return { stream, video };
}

export class OwnScorer {
  constructor({ onDart, onTakeout, onStatus, onDebug } = {}) {
    this.onDart = onDart || (() => {}); this.onTakeout = onTakeout || (() => {});
    this.onStatus = onStatus || (() => {}); this.onDebug = onDebug || (() => {});
    this.cams = []; this.timer = null; this.state = 'idle'; this.still = 0; this.inBoard = 0; this.paused = false;
  }

  async start() {
    const cfg = getOwn();
    const list = cfg.cams.map((c, slot) => ({ ...c, slot })).filter(c => c.pts?.length === 4);
    if (!list.length) { this.onStatus('error', 'Eigene Kameras: noch nicht eingerichtet (Board-Check → Eigene Kameras)'); return; }
    this.onStatus('connecting', `Starte ${list.length} Kamera${list.length > 1 ? 's' : ''} …`);
    for (const c of list) {
      try {
        const { stream, video } = await openCamera(c.deviceId);
        const w = PROC_W, h = Math.round(PROC_W * video.videoHeight / video.videoWidth) || 360;
        const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
        this.cams.push({ cfg: c, stream, video, canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }), model: camModel(c.pts, w, h), ref: null, empty: null, prev: null, cur: null });
      } catch (e) { console.warn('Kamera', c.label, e); }
    }
    if (!this.cams.length) { this.onStatus('error', 'Keine der eingerichteten Kameras ließ sich öffnen'); return; }
    active = this;
    this.grabAll();
    this.cams.forEach(c => { c.ref = c.cur.slice(); c.empty = c.cur.slice(); c.prev = c.cur.slice(); });
    this.onStatus('connected', `Eigene Kameras verbunden (${this.cams.length})`);
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.lastCheck = Date.now();
    // Kurz warten (Belichtung regelt sich ein), dann prüfen, ob eine Kamera verrutscht ist
    if (cfg.selfCheck !== false) this.checkTimer = setTimeout(() => this.selfCheck('start'), 1500);
  }

  // Selbstkontrolle: Board neu erkennen und mit der gespeicherten Kalibrierung vergleichen.
  // Weicht eine Kamera deutlich ab (angestoßen, verdreht), wird sie still neu kalibriert.
  selfCheck(reason = 'timer') {
    this.lastCheck = Date.now();
    if (!this.cams.length || this.inBoard > 0 || this.state === 'moving' || this.paused) return [];
    const fixed = [], cams = [...getOwn().cams];
    for (const c of this.cams) {
      const { width: w, height: h } = c.canvas;
      c.ctx.drawImage(c.video, 0, 0, w, h);
      let res; try { res = autoCalibrate(c.ctx.getImageData(0, 0, w, h).data, w, h); } catch { continue; }
      if (!(res.error < 2.5)) continue;                       // Erkennung nicht sicher genug → nichts anfassen
      const pts = matchRotation(res.pts, c.cfg.pts);          // eine von Hand gedrehte Zahlenlage beibehalten
      const dev = Math.max(...pts.map((p, i) => Math.hypot((p[0] - c.cfg.pts[i][0]) * w, (p[1] - c.cfg.pts[i][1]) * h)));
      c.lastCheck = { dev, error: res.error, at: Date.now() };
      if (dev < MOVED_PX) continue;
      c.cfg.pts = pts; c.model = camModel(pts, w, h);
      if (cams[c.cfg.slot]) cams[c.cfg.slot] = { ...cams[c.cfg.slot], pts, auto: { points: res.points, error: res.error, recal: new Date().toISOString() } };
      fixed.push({ slot: c.cfg.slot, dev });
    }
    if (fixed.length) {
      saveOwn({ cams });
      this.grabAll(); this.cams.forEach(c => { c.ref = c.cur.slice(); c.empty = c.cur.slice(); c.prev = c.cur.slice(); });
      this.onStatus('connected', `Kamera ${fixed.map(f => f.slot + 1).join(' und ')} war verrutscht – automatisch neu kalibriert`);
    }
    this.onDebug({ event: 'selfcheck', reason, fixed });
    return fixed;
  }

  grabAll() {
    for (const c of this.cams) {
      c.ctx.drawImage(c.video, 0, 0, c.canvas.width, c.canvas.height);
      const img = c.ctx.getImageData(0, 0, c.canvas.width, c.canvas.height);
      c.prev = c.cur; c.cur = toGray(img.data, c.canvas.width, c.canvas.height, new Uint8Array(c.canvas.width * c.canvas.height));
    }
  }

  // Board ist leer (z. B. nach dem Einrichten): Referenz neu setzen
  resetEmpty() { this.cams.forEach(c => { c.ref = c.cur.slice(); c.empty = c.cur.slice(); }); this.inBoard = 0; this.state = 'idle'; }

  tick() {
    if (this.paused) return;
    const cfg = getOwn();
    this.grabAll();
    const motionPx = this.cams.map(c => changedCount(c.cur, c.prev, c.model.mask, cfg.T));
    const motion = motionPx.map((n, k) => n / this.cams[k].model.area);
    const moving = motionPx.some(n => n > cfg.minArea); // schon ein halber Dart gilt als Bewegung
    if (moving) { if (this.state !== 'moving') this.peak = 0; this.state = 'moving'; this.still = 0; this.peak = Math.max(this.peak || 0, ...motion); }
    else if (this.state === 'moving') {
      if (++this.still >= STILL_TICKS) { this.state = 'idle'; this.evaluate(cfg); }
    } else {
      this.drift();
      if (cfg.selfCheck !== false && this.inBoard === 0 && Date.now() - (this.lastCheck || 0) > CHECK_EVERY) this.selfCheck('timer');
    }
    this.onDebug({ motion, state: this.state, inBoard: this.inBoard });
  }

  // langsame Lichtänderungen in die Referenz übernehmen
  drift() {
    for (const c of this.cams) for (let i = 0; i < c.cur.length; i += 7) {
      const d = c.cur[i] - c.ref[i]; if (d > -6 && d < 6) c.ref[i] += Math.sign(d);
    }
  }

  evaluate(cfg) {
    const half = Math.ceil(this.cams.length / 2);
    const frac = this.cams.map(c => changedCount(c.cur, c.ref, c.model.mask, cfg.T) / c.model.area);
    // Hand im Bild gewesen (große Bewegung) oder große bleibende Änderung
    const big = (this.peak || 0) > cfg.hand / 2 || frac.filter(f => f > cfg.hand).length >= half;
    // Board wieder wie leer? (absolute Pixelzahl: weniger als ein halber Dart)
    const emptyPx = this.cams.map(c => changedCount(c.cur, c.empty, c.model.mask, cfg.T));
    const isEmpty = emptyPx.filter(n => n < cfg.minArea).length >= half;
    // Darts wurden gezogen
    if (this.inBoard > 0 && isEmpty) {
      this.cams.forEach(c => { c.ref = c.cur.slice(); c.empty = c.cur.slice(); });
      this.inBoard = 0; this.onTakeout(); train.dropPending(); this.onDebug({ event: 'takeout' }); return;
    }
    if (big) { // Hand im Bild, Kamera bewegt o. Ä.: neu synchronisieren, nichts werten
      this.cams.forEach(c => { c.ref = c.cur.slice(); });
      // ohne Darts im Board kann eine große Änderung auch eine angestoßene Kamera sein → bald nachprüfen
      if (this.inBoard === 0 && cfg.selfCheck !== false) this.lastCheck = Date.now() - CHECK_EVERY + 1500;
      this.onDebug({ event: 'resync', frac }); return;
    }
    if (frac.every(f => f * this.cams[0].model.area < cfg.minArea)) return; // nur Rauschen
    if (this.inBoard >= 3) { this.cams.forEach(c => { c.ref = c.cur.slice(); }); return; } // mehr als 3 Darts? ignorieren
    const frames = this.cams.map(c => c.cur), refs = this.cams.map(c => c.ref), models = this.cams.map(c => c.model);
    let { dart, debug } = detectDart(frames, refs, models, { T: cfg.T, minArea: cfg.minArea });
    const model = train.getModel();                     // später: eigenes KI-Modell verfeinert die Erkennung
    if (model?.refine) try { dart = model.refine({ frames, refs, models, dart }) || dart; } catch (e) { console.warn('KI-Modell', e); }
    if (dart && cfg.collect) train.addSample(this.cams.map((c, k) => ({ canvas: c.canvas, ref: refs[k], pts: c.cfg.pts, w: c.canvas.width, h: c.canvas.height, slot: c.cfg.slot })), dart);
    this.cams.forEach(c => { c.ref = c.cur.slice(); });
    this.onDebug({ event: 'dart', dart, debug });
    if (!dart) return;
    this.inBoard++;
    this.onDart({ s: dart.s, m: dart.m, x: dart.x, y: dart.y, t: Date.now(), src: 'own', spread: dart.spread });
  }

  stop() {
    clearInterval(this.timer); this.timer = null; clearTimeout(this.checkTimer);
    this.cams.forEach(c => c.stream.getTracks().forEach(t => t.stop()));
    this.cams = [];
    if (active === this) active = null;
  }
}

// Die automatische Erkennung legt die 20 immer nach oben. Wurde die Kamera von Hand gedreht,
// die Drehung wählen, die am besten zur gespeicherten Kalibrierung passt.
function matchRotation(pts, old) {
  let best = pts, bd = Infinity;
  for (let st = -10; st < 10; st++) {
    const p = st ? rotateCalibration(pts, st) : pts;
    const d = p.reduce((a, q, i) => a + Math.hypot(q[0] - old[i][0], q[1] - old[i][1]), 0);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}
