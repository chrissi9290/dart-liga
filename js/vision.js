// Eigene Dart-Erkennung: reine Bildverarbeitung auf Graustufen-Bildern (ohne Bibliotheken, testbar in Node).
// Idee: Jede Kamera ist auf die Board-Ebene kalibriert (Homographie Bild → mm). Ein neuer Dart erscheint im
// Differenzbild als länglicher Fleck. Seine Spitze steckt in der Board-Ebene – nur sie landet bei allen
// Kameras auf demselben Punkt, das Flight-Ende dagegen je nach Blickwinkel woanders. So wird die Spitze gefunden.
import { homography, applyH, CAL_TARGETS } from './topview.js';
import { segmentAt } from './bot.js';

export const BOARD_R = 170;   // Außenkante Doppelring (mm)
const ROI_R = 228;            // inkl. Zahlenring

// Kalibrierung: 4 Punkte (normiert 0..1) auf der Außenkante des Doppelrings bei 20, 6, 3, 11
export function camModel(pts, w, h) {
  const H = homography(pts, CAL_TARGETS.map(t => [t.x, t.y]));          // Bild (normiert) → mm
  const Hi = homography(CAL_TARGETS.map(t => [t.x, t.y]), pts);         // mm → Bild (normiert)
  const mask = new Uint8Array(w * h);
  let area = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [mx, my] = applyH(H, (x + .5) / w, (y + .5) / h);
    if (Math.hypot(mx, my) <= ROI_R) { mask[y * w + x] = 1; area++; }
  }
  return { H, Hi, w, h, mask, area, toMM: (px, py) => applyH(H, (px + .5) / w, (py + .5) / h), toPx: (mx, my) => { const [u, v] = applyH(Hi, mx, my); return [u * w - .5, v * h - .5]; } };
}

// RGBA → Graustufen (Luminanz), optional schon verkleinert vom Canvas
export function toGray(rgba, w, h, out = new Uint8Array(w * h)) {
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return out;
}

// Anzahl geänderter Pixel innerhalb der Board-Maske
export function changedCount(a, b, mask, T) {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (mask[i] && Math.abs(a[i] - b[i]) > T) n++;
  return n;
}

// Binäres Differenzbild, leicht entrauscht (Pixel bleibt nur, wenn ≥ 3 Nachbarn auch geändert sind)
export function diffMask(cur, ref, model, T) {
  const { w, h, mask } = model;
  const raw = new Uint8Array(w * h);
  for (let i = 0; i < raw.length; i++) if (mask[i] && Math.abs(cur[i] - ref[i]) > T) raw[i] = 1;
  const out = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; if (!raw[i]) continue;
    const n = raw[i - 1] + raw[i + 1] + raw[i - w] + raw[i + w] + raw[i - w - 1] + raw[i - w + 1] + raw[i + w - 1] + raw[i + w + 1];
    if (n >= 3) out[i] = 1;
  }
  return out;
}

// Größter zusammenhängender Fleck (8er-Nachbarschaft)
export function largestBlob(bin, w, h, minSize = 12) {
  const seen = new Uint8Array(bin.length);
  let best = null;
  const stack = new Int32Array(bin.length);
  for (let s = 0; s < bin.length; s++) {
    if (!bin[s] || seen[s]) continue;
    let top = 0; stack[top++] = s; seen[s] = 1;
    const pts = [];
    while (top) {
      const i = stack[--top]; const x = i % w, y = (i / w) | 0; pts.push(x, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx; if (bin[j] && !seen[j]) { seen[j] = 1; stack[top++] = j; }
      }
    }
    if (pts.length / 2 >= minSize && (!best || pts.length > best.length)) best = pts;
  }
  return best; // [x0, y0, x1, y1, …]
}

// Hauptachse des Flecks und seine beiden Enden (robust über 3 %/97 %-Quantile)
export function blobAxis(pts) {
  const n = pts.length / 2;
  let mx = 0, my = 0; for (let i = 0; i < pts.length; i += 2) { mx += pts[i]; my += pts[i + 1]; } mx /= n; my /= n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < pts.length; i += 2) { const dx = pts[i] - mx, dy = pts[i + 1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  const ang = .5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(ang), uy = Math.sin(ang);
  const proj = []; for (let i = 0; i < pts.length; i += 2) proj.push((pts[i] - mx) * ux + (pts[i + 1] - my) * uy);
  proj.sort((a, b) => a - b);
  const lo = proj[Math.floor(n * .03)], hi = proj[Math.min(n - 1, Math.floor(n * .97))];
  const elong = Math.sqrt(Math.max(sxx, syy) / Math.max(1, Math.min(sxx, syy)));
  return { cx: mx, cy: my, ends: [[mx + ux * lo, my + uy * lo], [mx + ux * hi, my + uy * hi]], length: hi - lo, elong, size: n };
}

// Spitze aus mehreren Kameras: je Kamera ein Ende wählen, sodass alle möglichst übereinstimmen
export function fuseTips(cands) {
  // cands: [{ ends: [[mmx,mmy],[mmx,mmy]], weight }]
  const n = cands.length;
  if (!n) return null;
  if (n === 1) { // nur eine Kamera: das Ende näher an der Board-Mitte (Darts stehen meist schräg nach außen)
    const e = cands[0].ends; const pick = Math.hypot(...e[0]) <= Math.hypot(...e[1]) ? e[0] : e[1];
    return { x: pick[0], y: pick[1], spread: null, cams: 1 };
  }
  let best = null;
  for (let mask = 0; mask < (1 << n); mask++) {
    const pts = cands.map((c, i) => c.ends[(mask >> i) & 1]);
    let spread = 0, pairs = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { spread += Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]); pairs++; }
    spread /= pairs;
    if (!best || spread < best.spread) best = { spread, pts };
  }
  const W = cands.reduce((a, c) => a + c.weight, 0);
  const x = best.pts.reduce((a, p, i) => a + p[0] * cands[i].weight, 0) / W;
  const y = best.pts.reduce((a, p, i) => a + p[1] * cands[i].weight, 0) / W;
  return { x, y, spread: best.spread, cams: n };
}

// mm (y nach unten) → Dart im Format der Spiele: {s, m, x, y} mit x/y normiert auf den Doppelring (y nach oben)
export function mmToDart(x, y) {
  const seg = segmentAt(x, -y);
  return { s: seg.s, m: seg.m, x: x / BOARD_R, y: -y / BOARD_R };
}

// Einen neuen Dart aus den Kamerabildern bestimmen. frames/refs: Graustufen je Kamera
export function detectDart(frames, refs, models, { T = 28, minArea = 25 } = {}) {
  const cands = [], debug = [];
  frames.forEach((cur, k) => {
    const model = models[k]; if (!model || !cur || !refs[k]) return;
    const bin = diffMask(cur, refs[k], model, T);
    const blob = largestBlob(bin, model.w, model.h, minArea);
    if (!blob) { debug.push({ cam: k, ok: false }); return; }
    const ax = blobAxis(blob);
    if (ax.length < 6) { debug.push({ cam: k, ok: false, reason: 'zu klein' }); return; }
    const ends = ax.ends.map(([px, py]) => model.toMM(px, py));
    cands.push({ ends, weight: Math.min(4, ax.elong) * Math.sqrt(ax.size), cam: k, img: ax.ends });
    debug.push({ cam: k, ok: true, ends, img: ax.ends, size: ax.size });
  });
  const tip = fuseTips(cands);
  if (!tip) return { dart: null, debug };
  // Zu große Uneinigkeit der Kameras: unsicher, aber trotzdem melden (Korrigieren ist ja möglich)
  return { dart: { ...mmToDart(tip.x, tip.y), mm: [tip.x, tip.y], spread: tip.spread, cams: tip.cams }, debug };
}
