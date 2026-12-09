// Draufsicht: Die drei Autodarts-Kamerabilder werden perspektivisch entzerrt
// (Homographie → CSS matrix3d) und übereinandergelegt, als schaue man frontal aufs Board.
// Dafür braucht es keinen Pixelzugriff auf die Kamerabilder – der Browser verzerrt sie selbst.
import { getBoardSettings, saveBoardSettings } from './autodarts.js';
import { camUrls } from './camera.js';
import { boardSvg } from './boardsvg.js';

// Kalibrierpunkte auf dem Board (mm, Mitte = 0/0, y nach unten): Außenkante Doppelring über 20, 6, 3, 11
export const CAL_TARGETS = [
  { label: 'über der 20 (oben)', x: 0, y: -170 },
  { label: 'neben der 6 (rechts)', x: 170, y: 0 },
  { label: 'unter der 3 (unten)', x: 0, y: 170 },
  { label: 'neben der 11 (links)', x: -170, y: 0 },
];

// Löst H (3×3, h33 = 1) mit dst ~ H · src aus 4 Punktpaaren
export function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  // Gauß-Elimination
  const n = 8;
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    if (Math.abs(A[c][c]) < 1e-12) throw new Error('Punkte liegen ungünstig (z. B. auf einer Linie)');
    for (let r = c + 1; r < n; r++) { const f = A[r][c] / A[c][c]; for (let k = c; k < n; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
  }
  const h = new Array(n);
  for (let r = n - 1; r >= 0; r--) { let s = b[r]; for (let k = r + 1; k < n; k++) s -= A[r][k] * h[k]; h[r] = s / A[r][r]; }
  return [[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], 1]];
}
export const applyH = (H, x, y) => { const w = H[2][0] * x + H[2][1] * y + H[2][2]; return [(H[0][0] * x + H[0][1] * y + H[0][2]) / w, (H[1][0] * x + H[1][1] * y + H[1][2]) / w]; };

// CSS matrix3d (spaltenweise) aus einer 2D-Homographie
export function cssMatrix(H) {
  const m = [H[0][0], H[1][0], 0, H[2][0], H[0][1], H[1][1], 0, H[2][1], 0, 0, 1, 0, H[0][2], H[1][2], 0, H[2][2]];
  return `matrix3d(${m.map(v => +v.toFixed(10)).join(',')})`;
}

export function getCalibration() { return getBoardSettings().cal || {}; }
export function saveCalibration(cam, data) {
  const s = getBoardSettings(); s.cal = { ...(s.cal || {}), [cam]: data }; saveBoardSettings(s);
}
export function clearCalibration(cam) { const s = getBoardSettings(); if (s.cal) delete s.cal[cam]; saveBoardSettings(s); }

// Draufsicht aufbauen. size = Kantenlänge in px des Ausgabebereichs (Board ±205 mm)
export function topViewHtml(darts = [], size = 400) {
  const cal = getCalibration();
  const cams = [0, 1, 2].filter(i => cal[i]?.pts?.length === 4);
  if (!cams.length) return `<div class="cam-missing">Für die Draufsicht einmal im <a href="#/board">Board-Check</a> die Kameras kalibrieren.</div>`;
  const k = size / 410; // mm → px
  const toOut = ([x, y]) => [(x + 205) * k, (y + 205) * k];
  const layers = cams.map((i, n) => {
    const c = cal[i];
    const H = homography(c.pts, CAL_TARGETS.map(t => toOut([t.x, t.y])));
    const [src] = camUrls(i);
    return `<img class="tv-layer" src="${src}" style="width:${c.w}px;height:${c.h}px;transform:${cssMatrix(H)};opacity:${(1 / (n + 1)).toFixed(3)}" alt="">`;
  }).join('');
  return `<div class="topview" style="width:${size}px;height:${size}px">${layers}
    <div class="tv-overlay">${boardSvg(darts, { wire: true })}</div></div>`;
}
