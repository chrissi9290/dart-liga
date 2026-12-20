// Ausbullen online: Kamera nah aufs Bull und Nahansicht mit Abständen
//
// „Spot“ = wo das Bull im Kamerabild liegt (0…1 relativ zur Bildbreite/-höhe) und wie stark gezoomt wird.
// - Autodarts-Kamera mit Kalibrierung: automatisch aus den 4 Kalibrierpunkten berechnet.
// - Webcam/Handy: einmal aufs Bull tippen, wird pro Kamera gemerkt.
// Der Sender schickt seinen Spot mit, damit auch der Gegner richtig gezoomt sieht.
import { getCalibration, homography, applyH, CAL_TARGETS } from './topview.js';
import { RINGS, dartMM } from './boardsvg.js';
import { esc } from './ui.js';

const KEY = 'dartliga:bullspot';
const SRC_KEY = 'dartliga:camsrc';
export const DEFAULT_SPOT = { x: 0.5, y: 0.5, z: 2.5 };

export const rememberedSource = () => { try { return localStorage.getItem(SRC_KEY) || ''; } catch { return ''; } };
export const rememberSource = v => { try { v ? localStorage.setItem(SRC_KEY, v) : localStorage.removeItem(SRC_KEY); } catch { } };

function saved() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } }
export function saveSpot(src, spot) { const s = saved(); s[src] = spot; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { } }

// Bull-Position einer kalibrierten Autodarts-Kamera: Board-Mitte (0/0 mm) ins Kamerabild abbilden
export function calibratedSpot(i) {
  const c = getCalibration()[i];
  if (!c?.pts || c.pts.length !== 4 || !c.w || !c.h) return null;
  try {
    const H = homography(CAL_TARGETS.map(t => [t.x, t.y]), c.pts);       // mm → Bildpunkte
    const [bx, by] = applyH(H, 0, 0);
    // Zoom so, dass etwa ±60 mm um das Bull sichtbar sind
    const [ux, uy] = applyH(H, 0, -60), [rx, ry] = applyH(H, 60, 0);
    const r = Math.max(Math.hypot(ux - bx, uy - by), Math.hypot(rx - bx, ry - by));
    const z = Math.min(8, Math.max(1.5, (Math.min(c.w, c.h) / 2) / r));
    return { x: bx / c.w, y: by / c.h, z: +z.toFixed(2), auto: true };
  } catch { return null; }
}

export function spotFor(src) {
  const m = saved()[src];
  if (m) return m;
  if (/^ad\d$/.test(src)) return calibratedSpot(+src.slice(2)) || DEFAULT_SPOT;
  return DEFAULT_SPOT;
}

// Video gezoomt auf den Spot anzeigen. Gibt Funktionen zum Aktualisieren zurück.
export function zoomView(box, { muted = true } = {}) {
  box.classList.add('bc-view');
  const v = document.createElement('video');
  v.autoplay = true; v.playsInline = true; v.muted = muted;
  box.appendChild(v);
  let spot = DEFAULT_SPOT;
  const apply = () => {
    const z = Math.max(1, spot.z || 1);
    const clamp = (p) => Math.min(0, Math.max(1 - z, 0.5 - p * z));
    v.style.width = v.style.height = `${z * 100}%`;
    v.style.left = `${clamp(spot.x) * 100}%`;
    v.style.top = `${clamp(spot.y) * 100}%`;
  };
  v.addEventListener('loadedmetadata', () => { if (v.videoWidth) box.style.aspectRatio = `${v.videoWidth} / ${v.videoHeight}`; });
  apply();
  return {
    video: v,
    setStream(s) { if (v.srcObject !== s) v.srcObject = s || null; },
    setSpot(s) { spot = { ...DEFAULT_SPOT, ...(s || {}) }; apply(); },
    get spot() { return spot; },
    // Klick ins Bild → Position im Kamerabild (0…1)
    pointAt(e) { const r = v.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; },
  };
}

// Nahansicht des Bulls mit den Darts beider Spieler, Abstandskreisen und mm-Werten
const COLORS = ['#ff4d5e', '#5b8cff'];
export function bullCloseup(entries) {
  // entries: [{ name, d, mm }] – d mit x/y (Autodarts-Koordinaten)
  const pts = entries.map((e, i) => ({ ...e, i, p: e.d ? dartMM(e.d) : null })).filter(e => e.p);
  if (!pts.length) return '';
  const far = Math.max(...pts.map(e => Math.hypot(e.p.x, e.p.y)));
  const V = Math.min(185, Math.max(24, far * 1.35));        // sichtbarer Radius in mm
  const R = RINGS;
  const ring = (r, fill) => r < V * 1.5 ? `<circle r="${r}" fill="${fill}"/>` : '';
  const line = r => r < V * 1.5 ? `<circle r="${r}" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="${V / 160}"/>` : '';
  const sw = V / 90;
  const marks = pts.map(e => {
    const dist = Math.hypot(e.p.x, e.p.y);
    return `<circle r="${dist.toFixed(2)}" fill="none" stroke="${COLORS[e.i]}" stroke-width="${sw}" stroke-dasharray="${sw * 3} ${sw * 2}" opacity=".8"/>
      <circle cx="${e.p.x.toFixed(2)}" cy="${e.p.y.toFixed(2)}" r="${(V / 22).toFixed(2)}" fill="${COLORS[e.i]}" stroke="#fff" stroke-width="${sw * .8}"/>`;
  }).join('');
  const svg = `<svg viewBox="${-V} ${-V} ${2 * V} ${2 * V}" class="bc-svg" role="img" aria-label="Nahansicht Bull mit beiden Darts">
    <rect x="${-V}" y="${-V}" width="${2 * V}" height="${2 * V}" fill="#0f1117"/>
    ${ring(R.dOut, '#1d222c')}${ring(R.tOut, '#2a2f3a')}${ring(R.tIn, '#1d222c')}${ring(R.outer, '#1d6b4f')}${ring(R.bull, '#c63b48')}
    ${[R.bull, R.outer, R.tIn, R.tOut, R.dIn, R.dOut].map(line).join('')}
    <circle r="${V / 120}" fill="#fff"/>${marks}</svg>`;
  const legend = pts.map(e => `<div class="bc-leg"><i style="background:${COLORS[e.i]}"></i><b>${esc(e.name)}</b><span>${e.mm != null ? `${e.mm < 10 ? e.mm.toFixed(1).replace('.', ',') : Math.round(e.mm)} mm` : ''}</span></div>`).join('');
  return `<div class="bc-close">${svg}<div class="bc-legend">${legend}</div></div>`;
}
