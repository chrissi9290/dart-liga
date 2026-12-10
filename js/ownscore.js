// Eigenes Zählsystem: bis zu 3 Webcams direkt im Browser. Gleiche Schnittstelle wie AutodartsBoard
// (onDart, onTakeout, onStatus), damit alle Spielansichten es ohne Änderung nutzen können.
import { getBoardSettings, saveBoardSettings } from './autodarts.js';
import { camModel, toGray, changedCount, detectDart } from './vision.js';

const PROC_W = 640;                 // Verarbeitungsbreite (Bilder werden verkleinert)
const TICK_MS = 90;                 // ~11 Bilder/s
const STILL_TICKS = 3;              // so viele ruhige Bilder hintereinander = „Darts stecken“

export const ownDefaults = { cams: [], T: 28, minArea: 25, hand: 0.05, empty: 0.004 };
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
    const list = cfg.cams.filter(c => c.pts?.length === 4);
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
    } else this.drift();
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
      this.inBoard = 0; this.onTakeout(); this.onDebug({ event: 'takeout' }); return;
    }
    if (big) { // Hand im Bild, Kamera bewegt o. Ä.: neu synchronisieren, nichts werten
      this.cams.forEach(c => { c.ref = c.cur.slice(); });
      this.onDebug({ event: 'resync', frac }); return;
    }
    if (frac.every(f => f * this.cams[0].model.area < cfg.minArea)) return; // nur Rauschen
    if (this.inBoard >= 3) { this.cams.forEach(c => { c.ref = c.cur.slice(); }); return; } // mehr als 3 Darts? ignorieren
    const { dart, debug } = detectDart(this.cams.map(c => c.cur), this.cams.map(c => c.ref), this.cams.map(c => c.model), { T: cfg.T, minArea: cfg.minArea });
    this.cams.forEach(c => { c.ref = c.cur.slice(); });
    this.onDebug({ event: 'dart', dart, debug });
    if (!dart) return;
    this.inBoard++;
    this.onDart({ s: dart.s, m: dart.m, x: dart.x, y: dart.y, t: Date.now(), src: 'own', spread: dart.spread });
  }

  stop() {
    clearInterval(this.timer); this.timer = null;
    this.cams.forEach(c => c.stream.getTracks().forEach(t => t.stop()));
    this.cams = [];
    if (active === this) active = null;
  }
}
