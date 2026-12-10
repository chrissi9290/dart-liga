// Automatische Kalibrierung: findet das Board im Kamerabild anhand der roten und grünen Doppel- und
// Triple-Felder, bestimmt die Segmentgrenzen und berechnet daraus die Perspektive (Homographie).
// Die 20 wird als oberstes rotes Doppelfeld erkannt (Kamera aufrecht montiert); mit „drehen“ lässt sich das korrigieren.
import { applyH, CAL_TARGETS } from './topview.js';

// Homographie aus beliebig vielen Punktpaaren (kleinste Quadrate, h33 = 1)
export function homographyLS(src, dst) {
  const N = new Array(8).fill(0).map(() => new Array(8).fill(0)), r = new Array(8).fill(0);
  const add = (row, b) => { for (let i = 0; i < 8; i++) { r[i] += row[i] * b; for (let j = 0; j < 8; j++) N[i][j] += row[i] * row[j]; } };
  src.forEach(([x, y], k) => { const [u, v] = dst[k]; add([x, y, 1, 0, 0, 0, -u * x, -u * y], u); add([0, 0, 0, x, y, 1, -v * x, -v * y], v); });
  for (let c = 0; c < 8; c++) {
    let p = c; for (let q = c + 1; q < 8; q++) if (Math.abs(N[q][c]) > Math.abs(N[p][c])) p = q;
    [N[c], N[p]] = [N[p], N[c]]; [r[c], r[p]] = [r[p], r[c]];
    if (Math.abs(N[c][c]) < 1e-14) throw new Error('Punkte reichen nicht');
    for (let q = c + 1; q < 8; q++) { const f = N[q][c] / N[c][c]; for (let k = c; k < 8; k++) N[q][k] -= f * N[c][k]; r[q] -= f * r[c]; }
  }
  const h = new Array(8);
  for (let q = 7; q >= 0; q--) { let s = r[q]; for (let k = q + 1; k < 8; k++) s -= N[q][k] * h[k]; h[q] = s / N[q][q]; }
  return [[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], 1]];
}

// Pixel einordnen: 1 = rot, 2 = grün, 0 = sonstiges
export function classify(rgba, w, h) {
  const out = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) {
    const r = rgba[j], g = rgba[j + 1], b = rgba[j + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (mx < 45 || d < 0.3 * mx) continue; // zu dunkel oder zu grau
    let hue;
    if (mx === r) hue = 60 * (((g - b) / d) % 6); else if (mx === g) hue = 60 * ((b - r) / d + 2); else hue = 60 * ((r - g) / d + 4);
    if (hue < 0) hue += 360;
    if (hue <= 22 || hue >= 335) out[i] = 1;
    else if (hue >= 85 && hue <= 175) out[i] = 2;
  }
  return out;
}

const BOUND = k => -81 + 18 * k; // Winkel (Grad, y nach unten) der Grenze im Uhrzeigersinn nach der 20 (+k Segmente)
const P = (r, deg) => [r * Math.cos(deg * Math.PI / 180), r * Math.sin(deg * Math.PI / 180)];

// Farbwechsel entlang eines Rings finden. samples: [{x, y, c}] im Uhrzeigersinn, c: 0/1/2
function transitions(samples) {
  const n = samples.length;
  // kleine Aussetzer glätten (Mehrheit in einem Fenster von 5)
  const c = samples.map((_, i) => { const cnt = [0, 0, 0]; for (let k = -2; k <= 2; k++) cnt[samples[(i + k + n) % n].c]++; return cnt[1] >= 3 ? 1 : cnt[2] >= 3 ? 2 : cnt[1] > cnt[2] && cnt[1] ? 1 : cnt[2] > cnt[1] ? 2 : 0; });
  const start = c.findIndex(v => v); if (start < 0) return [];
  const out = []; let last = c[start], lastStep = 0;
  for (let step = 1; step <= n; step++) {
    const i = (start + step) % n, v = c[i]; if (!v) continue;
    if (v !== last && step - lastStep < n / 10) {
      const a = samples[(start + lastStep) % n], b = samples[i];
      out.push({ i, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }
    last = v; lastStep = step;
  }
  return out.sort((p, q) => p.i - q.i);
}

export function autoCalibrate(rgba, w, h) {
  const cls = classify(rgba, w, h);
  // 1) Mittelpunkt der farbigen Felder als Startpunkt
  let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (cls[y * w + x]) { sx += x; sy += y; n++; }
  if (n < w * h * 0.004) throw new Error('Kein Board gefunden – sind die roten und grünen Felder gut zu sehen?');
  let cx = sx / n, cy = sy / n;
  // 2) Strahlen nach außen: äußerster farbiger Abschnitt = Doppelring
  const RAYS = 360, dbl = [];
  const maxR = Math.hypot(w, h);
  for (let k = 0; k < RAYS; k++) {
    const a = k / RAYS * Math.PI * 2, ux = Math.cos(a), uy = Math.sin(a);
    // äußersten farbigen Abschnitt suchen; kleine Lücken (Drähte) werden überbrückt
    let best = null, gap = 0;
    for (let r = maxR; r > 2; r -= 0.75) {
      const x = Math.round(cx + ux * r), y = Math.round(cy + uy * r);
      if (x < 0 || y < 0 || x >= w || y >= h) { if (best) break; continue; }
      const v = cls[y * w + x];
      if (v) { if (!best) best = { r0: r, r1: r, c: [0, 0, 0] }; best.r1 = r; best.c[v]++; gap = 0; }
      else if (best && (gap += 0.75) > 2.5) break;
    }
    if (best && best.c[1] + best.c[2] >= 2) { const rm = (best.r0 + best.r1) / 2; dbl.push({ x: cx + ux * rm, y: cy + uy * rm, c: best.c[1] >= best.c[2] ? 1 : 2, rad: rm }); }
    else dbl.push({ x: NaN, y: NaN, c: 0 });
  }
  // Ausreißer (viel weiter innen als die Nachbarn, z. B. Triple-Ring erwischt) verwerfen
  dbl.forEach((d, k) => {
    if (!d.c) return;
    const nb = []; for (let j = -6; j <= 6; j++) { const e = dbl[(k + j + RAYS) % RAYS]; if (j && e.c) nb.push(e.rad); }
    nb.sort((a, b) => a - b); const med = nb[nb.length >> 1];
    if (med && d.rad < med * 0.88) d.c = 0;
  });
  const valid = dbl.filter(d => d.c);
  if (valid.length < RAYS * 0.6) throw new Error('Doppelring nur teilweise sichtbar – Kamera etwas weiter weg oder Board ganz ins Bild');
  const tr = transitions(dbl.map(d => (d.c ? d : { ...d, c: 0 })));
  if (tr.length !== 20) throw new Error(`Segmente nicht sauber erkannt (${tr.length} statt 20 Grenzen) – Licht verbessern oder Kamera gerader ausrichten`);
  // 3) Welches Segment ist die 20? Das oberste rote Doppelfeld
  const segs = tr.map((t, k) => {
    const nxt = tr[(k + 1) % 20];
    let i = t.i, ys = 0, cnt = 0, cr = [0, 0, 0];
    while (i !== nxt.i) { const d = dbl[i]; if (d.c) { ys += d.y; cnt++; cr[d.c]++; } i = (i + 1) % RAYS; }
    return { k, y: cnt ? ys / cnt : Infinity, red: cr[1] > cr[2] };
  });
  const top = segs.filter(s => s.red).sort((a, b) => a.y - b.y)[0];
  if (!top) throw new Error('Kein rotes Doppelfeld gefunden');
  // Grenze am Ende (im Uhrzeigersinn) des 20er-Segments = BOUND(0)
  const start = (top.k + 1) % 20;
  const src = [], dst = [];
  for (let j = 0; j < 20; j++) { const t = tr[(start + j) % 20]; src.push([t.x / w, t.y / h]); dst.push(P(166, BOUND(j))); }
  let H = homographyLS(src, dst);           // Bild (normiert) → mm
  let Hi = homographyLS(dst, src);          // mm → Bild (normiert)
  // 4) Verfeinern mit dem Triple-Ring (r = 103 mm): Farbwechsel entlang des vorhergesagten Rings suchen
  const ring = [];
  for (let k = 0; k < 720; k++) {
    const deg = k / 2 - 90, [mx, my] = P(103, deg), [u, v] = applyH(Hi, mx, my);
    const x = Math.round(u * w), y = Math.round(v * h);
    ring.push({ x: u * w, y: v * h, c: x >= 0 && y >= 0 && x < w && y < h ? cls[y * w + x] : 0, deg });
  }
  const tt = transitions(ring);
  if (tt.length === 20) {
    tt.forEach(t => {
      const deg = ring[t.i].deg, j = Math.round((deg - BOUND(0)) / 18);
      src.push([t.x / w, t.y / h]); dst.push(P(103, BOUND(j)));
    });
    H = homographyLS(src, dst); Hi = homographyLS(dst, src);
  }
  // 5) Kontrolle: mittlerer Abstand der Punkte nach Umrechnung (mm)
  const err = src.reduce((a, s, i) => { const [x, y] = applyH(H, s[0], s[1]); return a + Math.hypot(x - dst[i][0], y - dst[i][1]); }, 0) / src.length;
  const pts = CAL_TARGETS.map(t => applyH(Hi, t.x, t.y));
  return { pts, error: err, points: src.length, refined: tt.length === 20, debug: { src: src.slice(0, 20).map(([x, y]) => [x * w, y * h]), center: [cx, cy] } };
}

// Kalibrierung um ganze Segmente drehen (falls die Kamera gedreht montiert ist): Punkte auf dem Board weiterschieben
export function rotateCalibration(pts, steps) {
  const Hi = homographyLS(CAL_TARGETS.map(t => [t.x, t.y]), pts);
  const a = steps * 18 * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return CAL_TARGETS.map(t => applyH(Hi, t.x * c - t.y * s, t.x * s + t.y * c));
}
