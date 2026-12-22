/* Kamera-Zähler aus ArrowMind (arrowmind.de) – in DartPulse eingebunden. */
/* ArrowMind – Kamera-Zähler (Beta)
   Eine Kamera (Handy/Tablet auf Stativ) oder bis zu drei Kameras am Lichtring (USB-Kameras am PC).
   Jede Kamera kalibriert sich selbst (rote/grüne Ringe → Homographie), erkennt neue Pfeile per Bildvergleich und
   meldet die Spitze in Board-Millimetern. Der Koordinator führt die Meldungen aller Kameras zu einem Wurf zusammen.
   Läuft komplett im Browser, es wird nichts hochgeladen. */
(() => {
  const DT = window.DT = window.DT || {};
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEY = 'am-cam-cal';
  /* Manuelle Kalibrierpunkte in Board-mm (y nach oben): Bull-Mitte und Außenkante Doppel bei 20, 6, 3, 11 */
  const STEPS = [['Mitte des Bulls', [0, 0]], ['Außenkante Doppel oben – Mitte der 20', [0, 170]], ['Außenkante Doppel rechts – Mitte der 6', [170, 0]], ['Außenkante Doppel unten – Mitte der 3', [0, -170]], ['Außenkante Doppel links – Mitte der 11', [-170, 0]]];
  const W = 480; // Analysebreite je Kamera
  const MAXCAM = 3;

  const C = { on: false, cams: [], log: [], last: null, sens: 1, onEvent: null, status: 'aus', info: '', taps: [], calib: -1, view: false, busy: false, err: '', msg: '', wake: null, devs: null, align: false };

  /* ---------- Speicher ---------- */
  let store = { v: 2, sel: ['env'], cal: {} };
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.v === 2) store = Object.assign(store, s); else if (s && (s.H || s.pts)) store.cal.env = s } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)) } catch (e) {} };

  /* ---------- Mathe ---------- */
  function solve(A, b) { const n = b.length; A = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]];
      if (Math.abs(A[c][c]) < 1e-12) return null;
      for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k] } }
    return A.map((r, i) => r[n] / r[i]) }
  function homog(src, dst) { const M = [], v = [];
    src.forEach(([u, w], i) => { const [x, y] = dst[i]; M.push([u, w, 1, 0, 0, 0, -u * x, -w * x]); v.push(x); M.push([0, 0, 0, u, w, 1, -u * y, -w * y]); v.push(y) });
    const N = Array.from({ length: 8 }, (_, i) => Array.from({ length: 8 }, (_, j) => M.reduce((s, r) => s + r[i] * r[j], 0))), bb = Array.from({ length: 8 }, (_, i) => M.reduce((s, r, k) => s + r[i] * v[k], 0));
    const h = solve(N, bb); return h ? [...h, 1] : null }
  const ap = (H, u, w) => { const z = H[6] * u + H[7] * w + H[8]; return [(H[0] * u + H[1] * w + H[2]) / z, (H[3] * u + H[4] * w + H[5]) / z] };
  function inv3(m) { const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = -(d * i - f * g), Cc = d * h - e * g, det = a * A + b * B + c * Cc; if (Math.abs(det) < 1e-15) return null;
    const r = [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), Cc, -(a * h - b * g), a * e - b * d].map(v => v / det); return r.map(v => v / r[8]) }
  const mul = (A, B) => [0, 1, 2].flatMap(i => [0, 1, 2].map(j => A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]));
  const rotM = deg => { const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return [c, -s, 0, s, c, 0, 0, 0, 1] };
  const rotP = (p, deg) => { const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c] };
  C.score = (x, y) => { const d = DT.segmentAt(x, y); return Object.assign({}, d, { xy: [+x.toFixed(1), +y.toFixed(1)] }) };

  /* ---------- Kamera-Objekt ---------- */
  function mkCam(id, label) {
    const k = { id, label: label || (id === 'env' ? 'Handy-Kamera' : 'Kamera'), video: null, stream: null, H: null, Hi: null, cal: null,
      cv: null, cx: null, h: 0, ref: null, empty: null, prev: null, roi: null, roiN: 0, dartMask: null, moving: false, still: 0, tick: 0, busy: false, lean: null, blocked: 0, status: 'aus', info: '', last: null, trace: [], timer: null, health: { ring: [], ringBad: 0, resets: [], darts: 0, dupes: 0, black: 0, frozen: 0, hash: 0, sameSince: 0 } };
    const c = store.cal[id]; if (c) { if (c.H) useH(k, c.H); else if (c.pts) setPts(k, c.pts); k.cal = c }
    return k;
  }
  function useH(k, H) { k.H = H.map(Number); k.Hi = inv3(k.H) }
  function setPts(k, pts) { k.H = homog(pts, STEPS.map(s => s[1])); k.Hi = homog(STEPS.map(s => s[1]), pts) }
  const toBoard = (k, nx, ny) => k.H ? ap(k.H, nx, ny) : null;
  const toImage = (k, x, y) => k.Hi ? ap(k.Hi, x, y) : null;
  function saveCal(k, extra) { k.cal = Object.assign({ H: k.H, at: Date.now(), ar: k.video ? k.video.videoWidth / k.video.videoHeight : null }, extra || {}); store.cal[k.id] = k.cal; save() }
  function syncCams() {
    const sel = (store.sel && store.sel.length ? store.sel : ['env']).slice(0, MAXCAM);
    C.cams = sel.map(id => C.cams.find(k => k.id === id) || mkCam(id, (C.devs || []).find(d => d.deviceId === id)?.label));
  }
  syncCams();
  /* Kompatibilität (Einzelkamera-Aufrufe) */
  Object.defineProperty(C, 'H', { get: () => C.cams[0] && C.cams[0].H });
  Object.defineProperty(C, 'video', { get: () => C.cams[0] && C.cams[0].video });
  C.toBoard = (x, y) => toBoard(C.cams[0], x, y); C.toImage = (x, y) => toImage(C.cams[0], x, y);
  C.ready = () => C.cams.length && C.cams.every(k => k.H);

  /* ---------- Bildanalyse je Kamera ---------- */
  function grab(k) {
    const v = k.video; if (!v || !v.videoWidth) return null;
    const Hh = Math.round(W * v.videoHeight / v.videoWidth);
    if (!k.cv || k.h !== Hh) { k.cv = document.createElement('canvas'); k.cv.width = W; k.cv.height = Hh; k.h = Hh; k.cx = k.cv.getContext('2d', { willReadFrequently: true }); k.ref = k.prev = k.roi = k.dartMask = null }
    k.cx.drawImage(v, 0, 0, W, Hh); const px = k.cx.getImageData(0, 0, W, Hh).data, n = W * Hh, g = new Uint8Array(n * 3), t = new Uint8Array(n * 3);
    for (let i = 0, j = 0; i < n; i++, j += 4) { g[i * 3] = px[j]; g[i * 3 + 1] = px[j + 1]; g[i * 3 + 2] = px[j + 2] }
    for (let y = 0; y < Hh; y++) for (let x = 1; x < W - 1; x++) { const i = (y * W + x) * 3; for (let c = 0; c < 3; c++) t[i + c] = (g[i + c - 3] + g[i + c] + g[i + c + 3]) / 3 }
    const r3 = W * 3; for (let y = 1; y < Hh - 1; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; for (let c = 0; c < 3; c++) g[i + c] = (t[i + c - r3] + t[i + c] + t[i + c + r3]) / 3 }
    return g;
  }
  const df = (a, b, i) => { const k = i * 3; return Math.max(Math.abs(a[k] - b[k]), Math.abs(a[k + 1] - b[k + 1]), Math.abs(a[k + 2] - b[k + 2])) };
  function buildRoi(k) {
    k.roi = new Uint8Array(W * k.h); k.roiN = 0;
    for (let y = 0; y < k.h; y++) for (let x = 0; x < W; x++) { const b = toBoard(k, (x + .5) / W, (y + .5) / k.h); if (b && Math.hypot(b[0], b[1]) < 300) { k.roi[y * W + x] = 1; k.roiN++ } }
    k.dartMask = new Uint8Array(W * k.h);
  }
  function step(k) {
    if (k.busy || !C.on || C.calib >= 0 || !k.H) return; k.busy = true;
    try {
      const g = grab(k); if (!g) return;
      { /* Überwachung: schwarzes oder eingefrorenes Bild erkennen */
        let sum = 0, hash = 0; for (let i = 0; i < g.length; i += 997) { sum += g[i]; hash = (hash * 31 + g[i]) | 0 }
        const mean = sum / Math.ceil(g.length / 997), now = Date.now(), H = k.health;
        if (mean < 8) { if (!H.black) H.black = now; if (now - H.black > 3000) camStatus(k, 'aus', 'Bild schwarz – Linse verdeckt oder Licht aus?') }
        else H.black = 0;
        if (hash === H.hash) { if (!H.sameSince) H.sameSince = now; if (now - H.sameSince > 5000 && !H.frozen) { H.frozen = 1; camStatus(k, 'aus', 'Bild eingefroren – Kamera neu starten.') } }
        else { H.hash = hash; H.sameSince = 0; H.frozen = 0 } }
      if (!k.roi) buildRoi(k);
      if (!k.ref) { k.ref = g; k.empty = g; k.prev = g; camStatus(k, 'bereit', 'Bereit'); return }
      let mot = 0; const N = W * k.h; for (let i = 0; i < N; i++) if (k.roi[i] && df(g, k.prev, i) > 18) mot++;
      k.prev = g; k.tick++;
      if (mot > Math.max(10, k.roiN * 0.0004)) { if (!k.moving) camStatus(k, 'bewegung', 'Bewegung'); k.moving = true; k.still = 0; return }
      if (!k.moving && k.blocked && k.tick % 30 === 0) { analyze(k, g); return }
      if (!k.moving && (k.tick % 180 === 0 || k.needCheck) && !k.recal) { k.needCheck = false; recheck(k) }
      if (!k.moving) { if (k.tick % 15 === 0) for (let i = 0; i < g.length; i++) { if (Math.abs(g[i] - k.ref[i]) < 10) k.ref[i] = (k.ref[i] * 3 + g[i]) >> 2; if (k.empty && Math.abs(g[i] - k.empty[i]) < 10) k.empty[i] = (k.empty[i] * 3 + g[i]) >> 2 } return }
      if (++k.still < 3) return;
      k.moving = false; analyze(k, g);
    } finally { k.busy = false }
  }
  function analyze(k, g) {
    const Hh = k.h, n = W * Hh, diffs = [];
    for (let i = 0; i < n; i += 7) if (k.roi[i]) diffs.push(df(g, k.ref, i));
    diffs.sort((a, b) => a - b); const med = diffs[diffs.length >> 1] || 0, T = Math.max(24, med + 18) / C.sens;
    let m = new Uint8Array(n), A = 0;
    for (let i = 0; i < n; i++) if (k.roi[i] && df(g, k.ref, i) > T) m[i] = 1;
    m = morph(morph(m, 0, Hh), 1, Hh); for (let i = 0; i < n; i++) A += m[i];
    if (A < Math.max(10, k.roiN * 0.0004)) { k.ref = g; camStatus(k, 'bereit', 'Bereit'); return }
    if (A > k.roiN * 0.14) { k.needCheck = true; k.ref = g; k.empty = g; k.dartMask.fill(0); camStatus(k, 'bereit', 'Neu eingelesen'); event(k, { type: 'reset' }); return }
    const comps = components(m, Hh), news = [];
    let removed = 0;
    /* Entfernt = dort war ein Pfeil und jetzt sieht es wieder aus wie das leere Board */
    comps.forEach(c => { let back = 0; c.px.forEach(i => { if (df(k.ref, k.empty, i) > T && df(g, k.empty, i) <= T) back++ }); if (back / c.px.length > 0.5) removed++; else if (c.px.length >= 8) news.push(c) });
    if (removed) for (let j = news.length - 1; j >= 0; j--) if (news[j].px.length < 90) news.splice(j, 1);
    if (news.length && news.reduce((t, c) => t + c.px.length, 0) < 40) news.length = 0;
    k.trace = k.trace.slice(-20).concat([{ A, T: Math.round(T), comps: comps.map(c => c.px.length), news: news.map(c => c.px.length), removed }]);
    const newPx = news.reduce((t, c) => t + c.px.length, 0);
    if (newPx > Math.max(900, k.roiN * 0.03)) {
      if (++k.blocked >= 3) { k.blocked = 0; k.ref = g; k.empty = g; k.dartMask.fill(0); camStatus(k, 'bereit', 'Neu eingelesen'); event(k, { type: 'reset' }); return }
      camStatus(k, 'bewegung', 'Board verdeckt'); return }
    k.blocked = 0;
    k.ref = g;
    if (!news.length) { if (removed) { k.dartMask.fill(0); k.empty = g; camStatus(k, 'bereit', 'Darts gezogen'); event(k, { type: 'takeout' }) } else camStatus(k, 'bereit', 'Bereit'); return }
    /* Teile desselben Pfeils zusammenfassen */
    news.sort((a, b) => b.px.length - a.px.length);
    const box = c => { let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1; c.px.forEach(i => { const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }); return [x0, y0, x1, y1] };
    let grp = [news[0]], bb = box(news[0]), grew = true;
    while (grew) { grew = false; for (const c of news) { if (grp.includes(c)) continue; const b = box(c), gap = Math.max(b[0] - bb[2], bb[0] - b[2], b[1] - bb[3], bb[1] - b[3]);
      if (gap <= 14) { grp.push(c); bb = [Math.min(bb[0], b[0]), Math.min(bb[1], b[1]), Math.max(bb[2], b[2]), Math.max(bb[3], b[3])]; grew = true } } }
    /* Stücke auf derselben Linie dazunehmen (dünner Schaft verschwindet im Bildvergleich) */
    { const pa = [].concat(...grp.map(c => c.px)); let mx = 0, my = 0; pa.forEach(i => { mx += i % W; my += (i / W) | 0 }); mx /= pa.length; my /= pa.length;
      let sxx = 0, syy = 0, sxy = 0; pa.forEach(i => { const dx = i % W - mx, dy = ((i / W) | 0) - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy });
      const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), ex = Math.cos(th), ey = Math.sin(th), proj = i => { const dx = i % W - mx, dy = ((i / W) | 0) - my; return [dx * ex + dy * ey, -dx * ey + dy * ex] };
      let t0 = 1e9, t1 = -1e9; pa.forEach(i => { const q = proj(i)[0]; if (q < t0) t0 = q; if (q > t1) t1 = q }); const Lg = t1 - t0;
      if (Lg > 12) for (const c of news) { if (grp.includes(c)) continue; let u0 = 1e9, u1 = -1e9, perp = 0; c.px.forEach(i => { const q = proj(i); if (q[0] < u0) u0 = q[0]; if (q[0] > u1) u1 = q[0]; perp += Math.abs(q[1]) }); perp /= c.px.length;
        const gap = Math.max(u0 - t1, t0 - u1); if (perp <= Math.max(5, Lg * 0.12) && gap <= Lg * 0.9 + 15) grp.push(c) } }
    const px = [].concat(...grp.map(c => c.px));
    const t = tipOf(k, px); px.forEach(i => k.dartMask[i] = 1);
    const ni = [(t.p[0] + .5) / W, (t.p[1] + .5) / Hh], b = toBoard(k, ni[0], ni[1]); if (!b) return;
    const na = t.alt ? [(t.alt[0] + .5) / W, (t.alt[1] + .5) / Hh] : null, ba = na ? toBoard(k, na[0], na[1]) : null;
    k.last = { tip: ni, at: Date.now() };
    camStatus(k, 'treffer', 'Pfeil gesehen');
    k.lastAlt = na; event(k, { type: 'cand', xy: b, alt: ba, conf: t.conf, n: px.length });
  }
  function morph(m, grow, Hh) { const o = new Uint8Array(m.length);
    for (let y = 1; y < Hh - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, s = m[i - 1] + m[i + 1] + m[i - W] + m[i + W] + m[i];
      o[i] = grow ? (s >= 1 ? 1 : 0) : (m[i] && s >= 2 ? 1 : 0) } return o }
  function components(m) { const seen = new Uint8Array(m.length), out = [], st = [];
    for (let s = 0; s < m.length; s++) { if (!m[s] || seen[s]) continue; const px = []; st.push(s); seen[s] = 1;
      while (st.length) { const i = st.pop(); px.push(i); const x = i % W;
        for (const j of [i - 1, i + 1, i - W, i + W, i - W - 1, i - W + 1, i + W - 1, i + W + 1]) { if (j < 0 || j >= m.length || seen[j] || !m[j]) continue; if (Math.abs(j % W - x) > 1) continue; seen[j] = 1; st.push(j) } }
      out.push({ px }) } return out }
  /* Spitze: Hauptachse des Flecks, schmaleres Ende = Spitze; bei unklarem Bild die gelernte Neigung der Pfeile dieser Kamera */
  function tipOf(k, px) {
    let mx = 0, my = 0; px.forEach(i => { mx += i % W; my += (i / W) | 0 }); mx /= px.length; my /= px.length;
    let sxx = 0, syy = 0, sxy = 0; px.forEach(i => { const dx = i % W - mx, dy = ((i / W) | 0) - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy });
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), ex = Math.cos(th), ey = Math.sin(th);
    const P = px.map(i => { const dx = i % W - mx, dy = ((i / W) | 0) - my; return [dx * ex + dy * ey, -dx * ey + dy * ex] });
    let t0 = Infinity, t1 = -Infinity; P.forEach(p => { if (p[0] < t0) t0 = p[0]; if (p[0] > t1) t1 = p[0] });
    const L = t1 - t0; if (L < 8) return { p: [mx, my], conf: 0.3 };
    const spread = (a, b) => { const q = P.filter(p => p[0] >= a && p[0] <= b); if (q.length < 2) return 0; const m = q.reduce((s, p) => s + p[1], 0) / q.length; return Math.sqrt(q.reduce((s, p) => s + (p[1] - m) ** 2, 0) / q.length) };
    const lo = spread(t0, t0 + L * 0.25), hi = spread(t1 - L * 0.25, t1), ratio = (lo + .3) / (hi + .3), clear = ratio < 0.6 || ratio > 1.67;
    let atLo = lo <= hi; const D = k.lean;
    if (D && D.n >= 3) { const cosv = (ex * D.x + ey * D.y) / Math.hypot(D.x, D.y); if (Math.abs(cosv) > 0.5 && (!clear || D.n >= 6)) atLo = cosv > 0 }
    /* Kameralage bekannt: der Pfeil steht in Richtung Kamera vom Board ab – die Spitze ist das Ende auf der anderen Seite */
    if (!k.ndir || k.ndirH !== k.Hi) { k.ndir = normalDir(k, W, k.h); k.ndirH = k.Hi }
    const nd = k.ndir && k.ndir(toBoard(k, (mx + .5) / W, (my + .5) / k.h));
    let byPose = false;
    if (nd) { const cosn = ex * nd[0] + ey * nd[1]; if (Math.abs(cosn) > 0.45) { atLo = cosn > 0; byPose = true } }
    if (clear) { const sx = atLo ? ex : -ex, sy = atLo ? ey : -ey; k.lean = k.lean || { x: 0, y: 0, n: 0 }; k.lean.x += sx; k.lean.y += sy; k.lean.n++ }
    const edge = atLo ? t0 : t1, band = Math.max(1, L * 0.03);
    const endPt = (ed, lo2) => { const e = P.filter(p => Math.abs(p[0] - ed) <= band), u = e.reduce((s, p) => s + p[1], 0) / e.length; return [mx + (ed + (lo2 ? 0.5 : -0.5)) * ex - u * ey, my + (ed + (lo2 ? 0.5 : -0.5)) * ey + u * ex] };
    const conf = Math.min(1, L / 30) * (clear || byPose ? 1 : 0.55);
    return { p: endPt(edge, atLo), alt: endPt(atLo ? t1 : t0, !atLo), conf };
  }

  /* ---------- Koordinator: Meldungen aller Kameras zu einem Wurf zusammenführen ---------- */
  let pend = [], pendT = null, lastTake = 0;
  const votes = {};
  function event(k, ev) {
    if (ev.type === 'cand') { pend.push({ k, xy: ev.xy, alt: ev.alt, conf: ev.conf }); if (!pendT) pendT = setTimeout(fuse, C.cams.filter(c => c.H).length > 1 ? 550 : 0); return }
    if (ev.type === 'reset') { const H = k.health, now = Date.now(); H.resets = H.resets.filter(t => now - t < 600000); H.resets.push(now);
      if (H.resets.length >= 5) setStatus('bewegung', 'Überwachung: viele Bildwechsel – Licht oder Schatten prüfen.') }
    if ((ev.type === 'takeout' || ev.type === 'reset') && Date.now() - lastTake > 1500) { lastTake = Date.now(); if (ev.type === 'takeout') C.lastDart = null; setStatus('bereit', ev.type === 'takeout' ? 'Darts gezogen. Bereit.' : 'Neu eingelesen. Bereit.'); emit(ev) }
  }
  function fuse() {
    pendT = null; const L = pend; pend = []; if (!L.length) return;
    const one = new Map(); L.forEach(c => { const o = one.get(c.k); if (!o || c.conf > o.conf) one.set(c.k, c) }); const list = [...one.values()];
    C.lastList = list.map(c => ({ cam: c.k.id, xy: c.xy.map(v => +v.toFixed(1)), conf: +c.conf.toFixed(2) }));
    const ang = p => Math.atan2(p[1], p[0]) * 180 / Math.PI;
    /* Ausrichtung: ein Pfeil in die 20 – je Kamera Ende (Spitze/Flight) und 36°-Drehung so wählen, dass alle Punkte in der 20 liegen und übereinstimmen */
    if (C.align) {
      const opts = list.map(c => { const o = []; [[c.xy, 1], [c.alt, 0.6]].forEach(([p, w]) => { if (!p || Math.hypot(p[0], p[1]) > 175) return; for (let j = 0; j < 10; j++) { const q = rotP(p, 36 * j), d = Math.abs(((ang(q) - 90) % 360 + 540) % 360 - 180); if (d <= 10) o.push({ q, j, w, prim: w === 1 }) } }); return o.length ? o : [{ q: c.xy, j: 0, w: 0.1, prim: true }] });
      let best = null; const rec = (i, acc) => { if (i === opts.length) { let sp = 0; for (let a = 0; a < acc.length; a++) for (let b = a + 1; b < acc.length; b++) sp += Math.hypot(acc[a].q[0] - acc[b].q[0], acc[a].q[1] - acc[b].q[1]); const sc = sp - 15 * acc.reduce((s, x) => s + x.w, 0); if (!best || sc < best.sc) best = { sc, acc: acc.slice() }; return } for (const o of opts[i]) { acc.push(o); rec(i + 1, acc); acc.pop() } };
      rec(0, []);
      /* größte Gruppe von Kameras, deren Punkte zusammenpassen (≤ 20 mm um ihren Mittelpunkt) */
      let grp = [], n0 = best.acc.length;
      for (let m = 1; m < (1 << n0); m++) { const idx = [...Array(n0).keys()].filter(i => (m >> i) & 1); if (n0 > 1 && idx.length < 2) continue;
        const ct = [idx.reduce((s, i) => s + best.acc[i].q[0], 0) / idx.length, idx.reduce((s, i) => s + best.acc[i].q[1], 0) / idx.length];
        if (idx.every(i => Math.hypot(best.acc[i].q[0] - ct[0], best.acc[i].q[1] - ct[1]) <= 20) && idx.length > grp.length) grp = idx }
      C.aligned = C.aligned || new Set();
      best.acc.forEach((o, i) => { const c = list[i]; if (!grp.includes(i)) return; if (o.j) rotateCam(c.k, 36 * o.j); c.xy = o.q; c.alt = null; c.conf = Math.max(c.conf, 0.5); C.aligned.add(c.k.id) });
      const open = C.cams.filter(k => !C.aligned.has(k.id)); C.alignLeft = (C.alignLeft || 3) - 1;
      if (!open.length || C.alignLeft <= 0) { C.align = false; C.alignLeft = 0; C.aligned = null; C.msg = open.length ? `Ausgerichtet – ${open.map(k => k.label).join(', ')} hat die 20 nicht sicher gesehen und richtet sich beim Spielen über die anderen Kameras aus.` : 'Ausgerichtet: alle Kameras zeigen die 20 an derselben Stelle.' }
      else C.msg = `Noch nicht sicher bei ${open.map(k => k.label).join(', ')} – bitte noch einen Pfeil in die 20.`;
      const cc = document.getElementById('camCard'); cc && C.card(cc) }
    /* Spitze oder Flight? Nur die echte Spitze landet in allen Kameras auf demselben Board-Punkt */
    if (list.length >= 2) { let bestM = null; for (let m = 0; m < (1 << list.length); m++) { const pts = list.map((c, i) => (m >> i) & 1 ? c.alt : c.xy); if (pts.some(p => !p)) continue;
        let agree = 0; pts.forEach((p, i) => pts.forEach((q, j) => { if (i < j && Math.hypot(p[0] - q[0], p[1] - q[1]) <= 10) agree++ }));
        const sc = agree * 10 + list.reduce((s, c, i) => s + ((m >> i) & 1 ? 0.3 : 1) * c.conf, 0); if (!bestM || sc > bestM.sc) bestM = { sc, m } }
      if (bestM) list.forEach((c, i) => { if ((bestM.m >> i) & 1) { c.xy = c.alt; c.conf *= 0.8 } }) }
    /* Kameras mit verdrehter 20 erkennen: passt ihr Punkt nach Drehung um 36°-Schritte zu den anderen? */
    if (list.length >= 3) list.forEach(c => { const o = list.filter(x => x !== c), m = [o.reduce((s, x) => s + x.xy[0], 0) / o.length, o.reduce((s, x) => s + x.xy[1], 0) / o.length];
      if (Math.hypot(o[0].xy[0] - o[1].xy[0], o[0].xy[1] - o[1].xy[1]) > 12 || Math.hypot(c.xy[0] - m[0], c.xy[1] - m[1]) < 25) return;
      for (let j = 1; j < 10; j++) { const q = rotP(c.xy, 36 * j); if (Math.hypot(q[0] - m[0], q[1] - m[1]) < 10) { const v = votes[c.k.id] = votes[c.k.id] || {}; v[j] = (v[j] || 0) + 1; if (v[j] >= 2) { rotateCam(c.k, 36 * j); votes[c.k.id] = {} } break } } });
    /* größte Gruppe übereinstimmender Punkte (≤ 10 mm), gewichtet mitteln */
    let best = null;
    for (const tol of [10, 22]) { best = null;
      list.forEach(c => { const g = list.filter(x => Math.hypot(x.xy[0] - c.xy[0], x.xy[1] - c.xy[1]) <= tol), w = g.reduce((s, x) => s + x.conf, 0); if (!best || g.length > best.g.length || (g.length === best.g.length && w > best.w)) best = { g, w } });
      if (best.g.length > 1 || list.length < 2) break }
    const g = best.g, wsum = g.reduce((s, x) => s + x.conf, 0) || 1, xy = [g.reduce((s, x) => s + x.xy[0] * x.conf, 0) / wsum, g.reduce((s, x) => s + x.xy[1] * x.conf, 0) / wsum];
    const d = C.score(xy[0], xy[1]); d.cam = true; d.cams = list.length; d.agree = g.length;
    if (C.lastDart && Date.now() - C.lastDart.at < 1200 && Math.hypot(xy[0] - C.lastDart.xy[0], xy[1] - C.lastDart.xy[1]) <= 8) { list.forEach(c => c.k.health.dupes++); return }
    C.lastDart = { at: Date.now(), xy }; list.forEach(c => c.k.health.darts++);
    C.last = { d, at: Date.now() }; C.log.unshift(DT.nm(d)); C.log = C.log.slice(0, 9);
    setStatus('treffer', `Erkannt: ${DT.nm(d)}` + (C.cams.length > 1 ? ` (${g.length}/${list.length} Kameras)` : ''));
    emit({ type: 'dart', d });
  }
  function rotateCam(k, deg) { useH(k, mul(rotM(deg), k.H).map((v, i, a) => v / a[8])); saveCal(k, { auto: k.cal && k.cal.auto, q: k.cal && k.cal.q }); k.roi = null }
  function emit(ev) { if (C.relay) { C.relay(ev); return } if (ev.type === 'dart') DT.Auto && DT.Auto.external(ev.d); C.onEvent && C.onEvent(ev); panel() }
  function camStatus(k, s, txt) { k.status = s; k.info = txt; if (C.cams.length === 1) { C.status = s; C.info = txt === 'Bereit' ? 'Bereit.' : txt } panel() }
  function setStatus(s, txt) { C.status = s; C.info = txt; panel() }

  /* ---------- Automatische Kalibrierung je Kamera ---------- */
  const AW = 640;
  function frameRGB(k, w) { const v = k.video; if (!v || !v.videoWidth) return null; const h = Math.round(w * v.videoHeight / v.videoWidth), c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(v, 0, 0, w, h); return { w, h, d: x.getImageData(0, 0, w, h).data } }
  /* Rot/Grün der Ringe – auch blass unter LED-Licht (rosa, hellgrün); Braun/Holz (Grün deutlich über Blau) zählt nicht als Rot */
  const isRG = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx < 60) return 0; const sat = (mx - mn) / mx;
    if (r === mx && sat >= 0.22 && r > g * 1.3 && r > b * 1.2 && (g - b) < 0.5 * (r - g)) return 1;
    if (g === mx && sat >= 0.18 && g > r * 1.15 && g > b * 1.08 && Math.abs(r - b) < 0.6 * (g - Math.min(r, b))) return 2; return 0 };
  /* Weißabgleich (Gray-World): Farbstich von Kamera/Licht herausrechnen, damit Rot und Grün vergleichbar sind */
  function balance(src) { let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < src.length; i += 16) { r += src[i]; g += src[i + 1]; b += src[i + 2]; n++ }
    const m = (r + g + b) / 3 / n, fr = m / Math.max(1, r / n), fg = m / Math.max(1, g / n), fb = m / Math.max(1, b / n), o = new Uint8ClampedArray(src.length);
    for (let i = 0; i < src.length; i += 4) { o[i] = src[i] * fr; o[i + 1] = src[i + 1] * fg; o[i + 2] = src[i + 2] * fb; o[i + 3] = 255 } return o }
  /* Max-Filter (quadratisch, Radius rad) für eine 0/1-Maske */
  function dil(m, w, h, rad) { const t = new Uint8Array(m.length), o = new Uint8Array(m.length);
    for (let y = 0; y < h; y++) { let last = -1e9; for (let x = 0; x < w; x++) { if (m[y * w + x]) last = x; if (x - last <= rad) t[y * w + x] = 1 } last = 1e9; for (let x = w - 1; x >= 0; x--) { if (m[y * w + x]) last = x; if (last - x <= rad) t[y * w + x] = 1 } }
    for (let x = 0; x < w; x++) { let last = -1e9; for (let y = 0; y < h; y++) { if (t[y * w + x]) last = y; if (y - last <= rad) o[y * w + x] = 1 } last = 1e9; for (let y = h - 1; y >= 0; y--) { if (t[y * w + x]) last = y; if (last - y <= rad) o[y * w + x] = 1 } }
    return o }
  function pix(F, nx, ny) { const x = Math.round(nx * F.w - .5), y = Math.round(ny * F.h - .5); if (x < 0 || y < 0 || x >= F.w || y >= F.h) return null; const i = (y * F.w + x) * 4; return [F.d[i], F.d[i + 1], F.d[i + 2]] }
  function lm(H0, res, it = 25) { let H = H0.slice(0, 8), lam = 1e-3, r = res(H), E = r.reduce((s, v) => s + v * v, 0);
    for (let k = 0; k < it; k++) { const J = []; for (let j = 0; j < 8; j++) { const e = Math.max(1e-7, Math.abs(H[j]) * 1e-5), Hp = H.slice(); Hp[j] += e; const rp = res(Hp); J.push(rp.map((v, i) => (v - r[i]) / e)) }
      const A = Array.from({ length: 8 }, (_, a) => Array.from({ length: 8 }, (_, b) => J[a].reduce((s, v, i) => s + v * J[b][i], 0))), g = Array.from({ length: 8 }, (_, a) => -J[a].reduce((s, v, i) => s + v * r[i], 0));
      let ok = false;
      for (let t = 0; t < 8 && !ok; t++) { const Ad = A.map((row, i) => row.map((v, j) => i === j ? v * (1 + lam) + 1e-12 : v)), dx = solve(Ad, g); if (!dx) { lam *= 10; continue }
        const Hn = H.map((v, i) => v + dx[i]), rn = res(Hn), En = rn.reduce((s, v) => s + v * v, 0); if (En < E) { H = Hn; r = rn; E = En; lam = Math.max(1e-9, lam / 5); ok = true } else lam *= 10 }
      if (!ok) break }
    return { H: [...H, 1], rms: Math.sqrt(E / r.length) } }
  async function autoCal(k, hint) {
    const F = frameRGB(k, AW); if (!F) return { ok: false, msg: 'Kein Kamerabild.' };
    const { w, h } = F, d = balance(F.d), pts = []; F.d = d;
    /* Nur Rot, das neben Grün liegt (und umgekehrt): so sind die Ringe, Holz, Logos und Schrift fallen raus */
    const Rm = new Uint8Array(w * h), Gm = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < w * h; i++, j += 4) { const c = isRG(d[j], d[j + 1], d[j + 2]); if (c === 1) Rm[i] = 1; else if (c === 2) Gm[i] = 1 }
    const rad = Math.round(w * 0.035), Rd = dil(Rm, w, h, rad), Gd = dil(Gm, w, h, rad);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if ((Rm[i] && Gd[i]) || (Gm[i] && Rd[i])) pts.push(x, y) }
    const n = pts.length / 2; if (n < 400) return { ok: false, msg: 'Board nicht gefunden – keine roten und grünen Ringe im Bild. Mehr Licht oder näher heran.' };
    const med = a => { const s = a.slice().sort((p, q) => p - q); return s[s.length >> 1] };
    let cx0 = med(pts.filter((_, i) => i % 2 === 0)), cy0 = med(pts.filter((_, i) => i % 2 === 1));
    const BINS = 180; let outer = [], treb = [], dIn = [], tIn = [];
    for (let rep = 0; rep < 3; rep++) {
      const lists = Array.from({ length: BINS }, () => []);
      for (let j = 0; j < n; j++) { const dx = pts[2 * j] - cx0, dy = pts[2 * j + 1] - cy0, b = Math.floor((Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI) * BINS) % BINS; lists[b].push(Math.hypot(dx, dy)) }
      const allMax = med(lists.map(l => l.length ? Math.max(...l) : 0).filter(v => v > 0)) || 1;
      /* je Richtung: zusammenhängende Abschnitte (Ringe) bilden */
      const runs = lists.map(l => { if (l.length < 2) return []; const v = l.slice().sort((a, b) => a - b), gap = Math.max(3, allMax * 0.03), out = []; let a = v[0], p = v[0], c = 1;
        for (let i = 1; i < v.length; i++) { if (v[i] - p > gap) { if (c >= 2) out.push([a, p]); a = v[i]; c = 0 } p = v[i]; c++ } if (c >= 2) out.push([a, p]); return out.filter(r => r[1] > allMax * 0.2) });
      /* sichere Richtungen: zwei Ringe im Verhältnis Doppel/Triple ≈ 170/107 */
      /* Verhältnis schwankt bei schräger Kamera (Mitte des Bildflecks ≠ Bull), daher weiter Bereich */
      const confT = new Array(BINS).fill(0);
      const conf = runs.map((rs, b) => { for (let i = rs.length - 1; i > 0; i--) for (let j = i - 1; j >= 0; j--) { const q = rs[i][1] / rs[j][1]; if (q > 1.25 && q < 2.4) { confT[b] = rs[j][1]; return rs[i][1] } } return 0 });
      if (conf.filter(Boolean).length < 12) { /* Rückfall: äußerster Ring = Doppel */ runs.forEach((rs, b) => { if (rs.length) { conf[b] = rs[rs.length - 1][1]; confT[b] = 0 } }) }
      const expD = conf.map((_, b) => { const win = []; for (let k = -12; k <= 12; k++) { const v = conf[(b + k + BINS) % BINS]; if (v) win.push(v) } return win.length ? med(win) : 0 });
      const expT = confT.map((_, b) => { const win = []; for (let k = -12; k <= 12; k++) { const v = confT[(b + k + BINS) % BINS]; if (v) win.push(v) } return win.length ? med(win) : 0 });
      outer = []; treb = []; dIn = []; tIn = [];
      runs.forEach((rs, b) => { const e = expD[b]; if (!e || !rs.length) return; const a = (b + .5) / BINS * 2 * Math.PI - Math.PI, P = r => [cx0 + Math.cos(a) * r, cy0 + Math.sin(a) * r];
        const near = (t, tol) => rs.reduce((best, r) => { const d = Math.abs(r[1] - t) / t; return d < tol && (!best || d < best[0]) ? [d, r] : best }, null);
        const D = near(e, 0.15), T = near(expT[b] || e / 1.59, 0.18);
        if (D) { outer.push(P(D[1][1])); if (D[1][1] - D[1][0] > 1) dIn.push(P(D[1][0])) }
        if (T && (!D || T[1] !== D[1])) { treb.push(P(T[1][1])); if (T[1][1] - T[1][0] > 1) tIn.push(P(T[1][0])) } });
      if (outer.length < 40) return { ok: false, msg: 'Doppelring nicht vollständig im Bild – das ganze Board mit etwas Rand ins Bild nehmen.' };
      const nc = [outer.reduce((s, p) => s + p[0], 0) / outer.length, outer.reduce((s, p) => s + p[1], 0) / outer.length]; if (Math.hypot(nc[0] - cx0, nc[1] - cy0) < 0.5) break; cx0 = nc[0]; cy0 = nc[1] }
    const oR = outer.reduce((s, p) => s + Math.hypot(p[0] - cx0, p[1] - cy0), 0) / outer.length; let bx = 0, by = 0, bn = 0;
    for (let j = 0; j < n; j++) { const x = pts[2 * j], y = pts[2 * j + 1]; if (Math.hypot(x - cx0, y - cy0) < oR * 0.13) { bx += x; by += y; bn++ } }
    const bull = bn > 8 ? [bx / bn, by / bn] : [cx0, cy0];
    const N = p => [(p[0] + .5) / w, (p[1] + .5) / h];
    const pick = ang => outer.reduce((best, p) => { const a = Math.atan2(p[1] - cy0, p[0] - cx0), dd = Math.abs(Math.atan2(Math.sin(a - ang), Math.cos(a - ang))); return dd < best[0] ? [dd, p] : best }, [9, null])[1];
    const H0 = homog([bull, pick(-Math.PI / 2), pick(0), pick(Math.PI / 2), pick(Math.PI)].map(N), [[0, 0], [0, 170], [170, 0], [0, -170], [-170, 0]]); if (!H0) return { ok: false, msg: 'Kalibrierung fehlgeschlagen.' };
    const O = outer.map(N), Tr = treb.map(N), Di = dIn.map(N), Ti = tIn.map(N), Bn = N(bull);
    /* Erst nur die Ringe einpassen: zwei konzentrische Kreise legen auch bei schräger Kamera die Mitte fest */
    let useBull = null;
    const res = H => { H = [...H, 1]; const out = [], add = (arr, R, wt) => arr.forEach(p => { const q = ap(H, p[0], p[1]); out.push(wt * (Math.hypot(q[0], q[1]) - R)) });
      add(O, 170, 1); add(Di, 162, 1); add(Tr, 107, 0.6); add(Ti, 99, 0.6); if (useBull) { const q = ap(H, useBull[0], useBull[1]); out.push(3 * q[0], 3 * q[1]) } return out };
    let fit = lm(H0, res, 40);
    /* Ausreißer schrittweise entfernen (Logos, Spiegelungen) und neu einpassen */
    for (const lim of [30, 15, 8]) { const keep = (arr, R) => arr.filter(p => { const q = ap(fit.H, p[0], p[1]); return Math.abs(Math.hypot(q[0], q[1]) - R) < lim });
      const O2 = keep(O, 170), T2 = keep(Tr, 107), D2 = keep(Di, 162), I2 = keep(Ti, 99); if (O2.length < 30) break; [[O, O2], [Tr, T2], [Di, D2], [Ti, I2]].forEach(([a, b]) => { a.length = 0; a.push(...b) }); fit = lm(fit.H, res) }
    { /* Bull: rote/grüne Pixel nahe der berechneten Mitte (≤ 20 mm) */ const Hx = inv3(fit.H); if (Hx) { let sx = 0, sy = 0, sn = 0;
        for (let j = 0; j < n; j++) { const p = N([pts[2 * j], pts[2 * j + 1]]), q = ap(fit.H, p[0], p[1]); if (Math.hypot(q[0], q[1]) < 20) { sx += p[0]; sy += p[1]; sn++ } }
        if (sn > 6) { const bq = ap(fit.H, sx / sn, sy / sn); if (Math.hypot(bq[0], bq[1]) < 8) { useBull = [sx / sn, sy / sn]; fit = lm(fit.H, res) } } } }
    let H = fit.H, Hi = inv3(H); if (!Hi) return { ok: false, msg: 'Kalibrierung fehlgeschlagen.' };
    /* Drehung über das 36°-Muster der Einzelfelder (20, 18, 13 … schwarz) */
    const sample = (r, a) => { const p = ap(Hi, r * Math.cos(a * Math.PI / 180), r * Math.sin(a * Math.PI / 180)), c = pix(F, p[0], p[1]); return c ? (c[0] * 77 + c[1] * 150 + c[2] * 29) >> 8 : null };
    const br = []; for (let a = 0; a < 360; a += 0.5) { const v1 = sample(135, a), v2 = sample(60, a); br.push(v1 == null || v2 == null ? null : (v1 + v2) / 2) }
    const valid = br.filter(v => v != null); if (valid.length < 500) return { ok: false, msg: 'Board nur teilweise im Bild.' };
    const mean = valid.reduce((s, v) => s + v, 0) / valid.length;
    let best = -1e9, phi = 0; for (let f = -18; f < 18; f += 0.25) { let sc = 0; br.forEach((v, j) => { if (v == null) return; const t = ((j * 0.5 - 90 - f) % 36 + 36 + 18) % 36 - 18; sc += (mean - v) * (Math.abs(t) <= 9 ? 1 : -1) }); if (sc > best) { best = sc; phi = f } }
    if (best / valid.length < 8) return { ok: false, msg: 'Feldmuster nicht erkennbar – mehr Licht oder Kamera gerader ausrichten.', contrast: best / valid.length, rms: fit.rms, H, nOut: O.length, nTr: Tr.length };
    /* welches schwarze Feld ist die 20? Tipp, alte Lage oder „oben im Bild“ */
    const bc = ap(Hi, 0, 0), hp = hint || [bc[0], bc[1] - 0.25], hb = ap(H, hp[0], hp[1]), ha = Math.atan2(hb[1], hb[0]) * 180 / Math.PI;
    let cand = 90 + phi, bestD = 999; for (let j = 0; j < 10; j++) { const c = 90 + phi + 36 * j, dd = Math.abs(((ha - c) % 360 + 540) % 360 - 180); if (dd < bestD) { bestD = dd; cand = c } }
    H = mul(rotM(90 - cand), H); H = H.map(v => v / H[8]);
    const Hi2 = inv3(H); let hit = 0, tot = 0; for (let a = 0; a < 360; a += 5) { const p = ap(Hi2, 166 * Math.cos(a * Math.PI / 180), 166 * Math.sin(a * Math.PI / 180)), c = pix(F, p[0], p[1]); if (!c) continue; tot++; if (isRG(...c)) hit++ }
    const q = tot ? hit / tot : 0;
    if (q < 0.6 || fit.rms > 6) return { ok: false, msg: `Board nicht sicher erkannt (Ring ${Math.round(q * 100)} %, Abweichung ${fit.rms.toFixed(1)} mm). Kamera ausrichten oder manuell kalibrieren.` };
    useH(k, H);
    /* Wie schräg schaut die Kamera? Achsenverhältnis des Doppelrings im Bild (1 = frontal) */
    const ip = (x, y) => { const p = ap(Hi2, x, y); return [p[0] * F.w, p[1] * F.h] }, axis = (a1, a2) => Math.hypot(a1[0] - a2[0], a1[1] - a2[1]);
    const d1 = axis(ip(170, 0), ip(-170, 0)), d2 = axis(ip(0, 170), ip(0, -170)), d3 = axis(ip(120, 120), ip(-120, -120)), d4 = axis(ip(120, -120), ip(-120, 120));
    const flat = Math.min(d1, d2, d3, d4) / Math.max(d1, d2, d3, d4);
    saveCal(k, { auto: true, q, rms: fit.rms, flat, need20: !hint }); k.roi = null; k.ref = null; k.empty = null;
    k.calRef = frameRGB(k, 640);
    return { ok: true, q, rms: fit.rms, flat };
  }
  C.auto = hint => autoCal(C.cams[0], hint);
  function grayOf(F) { if (!F) return null; const g = new Uint8Array(F.w * F.h); for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (F.d[j] * 77 + F.d[j + 1] * 150 + F.d[j + 2] * 29) >> 8; return { w: F.w, h: F.h, g } }
  /* Steckt ein Pfeil in der 20? Bild jetzt gegen das Bild beim Kalibrieren (Board frei) vergleichen,
     größten neuen Fleck suchen, seine Spitze aufs Board rechnen und die Kamera so drehen, dass dieser Punkt in der 20 liegt.
     Die Feld-Drehung ist nur in 36°-Schritten offen (Muster schwarz/weiß), die 20 ist ±9° breit – das verträgt grobe Spitzen. */
  /* Kameralage aus der Homographie (Board-mm → Bildpixel), Brennweite ≈ 0,75 × Bildbreite (übliche Webcam/Handy ~65°).
     Liefert für einen Board-Punkt die Bildrichtung, in die ein senkrecht steckender Pfeil absteht. */
  function normalDir(k, w, h) {
    if (!k.Hi) return null;
    const Hp = [k.Hi[0] * w, k.Hi[1] * w, k.Hi[2] * w, k.Hi[3] * h, k.Hi[4] * h, k.Hi[5] * h, k.Hi[6], k.Hi[7], k.Hi[8]];
    const f = 0.75 * w, cx = w / 2, cy = h / 2;
    const col = j => [(Hp[j] - cx * Hp[6 + j]) / f, (Hp[3 + j] - cy * Hp[6 + j]) / f, Hp[6 + j]];
    let r1 = col(0), r2 = col(1), t = col(2); const l = (Math.hypot(...r1) + Math.hypot(...r2)) / 2; if (!l) return null;
    r1 = r1.map(v => v / l); r2 = r2.map(v => v / l); t = t.map(v => v / l);
    if (t[2] < 0) { r1 = r1.map(v => -v); r2 = r2.map(v => -v); t = t.map(v => -v) }
    const r3 = [r1[1] * r2[2] - r1[2] * r2[1], r1[2] * r2[0] - r1[0] * r2[2], r1[0] * r2[1] - r1[1] * r2[0]];
    const camZ = -(r3[0] * t[0] + r3[1] * t[1] + r3[2] * t[2]), sgn = camZ >= 0 ? 1 : -1;   // Kamera auf welcher Seite des Boards?
    const pr = X => { const c = [r1[0] * X[0] + r2[0] * X[1] + r3[0] * X[2] + t[0], r1[1] * X[0] + r2[1] * X[1] + r3[1] * X[2] + t[1], r1[2] * X[0] + r2[2] * X[1] + r3[2] * X[2] + t[2]]; return [f * c[0] / c[2] + cx, f * c[1] / c[2] + cy] };
    return b => { if (!b) return null; const p0 = pr([b[0], b[1], 0]), p1 = pr([b[0], b[1], 60 * sgn]), d = [p1[0] - p0[0], p1[1] - p0[1]], L = Math.hypot(...d); return L > 1e-6 ? [d[0] / L, d[1] / L] : null };
  }
  function find20(k) {
    if (!k.H || !k.calRef) return { ok: false, msg: 'Erst kalibrieren.' };
    const now = frameRGB(k, 640), R = k.calRef; if (!now || now.w !== R.w || now.h !== R.h) return { ok: false, msg: 'Kein Kamerabild.' };
    const { w, h } = now, n = w * h, diff = new Int16Array(n);
    /* Farbabstand je Pixel (größte Kanal-Änderung) – dunkler Pfeil auf schwarzem Feld fällt in Grau kaum auf, in Farbe schon eher */
    for (let i = 0, j = 0; i < n; i++, j += 4) diff[i] = Math.max(Math.abs(now.d[j] - R.d[j]), Math.abs(now.d[j + 1] - R.d[j + 1]), Math.abs(now.d[j + 2] - R.d[j + 2]));
    const sorted = Array.from(diff).sort((a, b) => a - b), med = sorted[n >> 1];   // gleichmäßige Helligkeitsänderung herausrechnen
    const m = new Uint8Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (diff[i] - med < 28) continue;
      const b = toBoard(k, (x + .5) / w, (y + .5) / h); if (b && Math.hypot(b[0], b[1]) < 260) m[i] = 1 }
    /* zusammenhängende Flecken (8er-Nachbarschaft); Teile desselben Pfeils (Spitze, Schaft, Flight) zusammennehmen */
    const seen = new Uint8Array(n), blobs = [];
    for (let i = 0; i < n; i++) { if (!m[i] || seen[i]) continue; const st = [i], px = []; seen[i] = 1;
      while (st.length) { const c = st.pop(); px.push(c); const cx = c % w, cy = (c / w) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const x2 = cx + dx, y2 = cy + dy; if (x2 < 0 || y2 < 0 || x2 >= w || y2 >= h) continue; const j = y2 * w + x2; if (m[j] && !seen[j]) { seen[j] = 1; st.push(j) } } }
      if (px.length >= 6) { let sx = 0, sy = 0; px.forEach(q => { sx += q % w; sy += (q / w) | 0 }); blobs.push({ px, c: [sx / px.length, sy / px.length] }) } }
    if (!blobs.length) return { ok: false, msg: 'Keinen Pfeil gefunden. Steckt er in der 20 und ist die Hand aus dem Bild?' };
    blobs.sort((p1, p2) => p2.px.length - p1.px.length);
    const big = blobs[0], nrm = normalDir(k, w, h);
    const bigDir = nrm ? nrm(toBoard(k, (big.c[0] + .5) / w, (big.c[1] + .5) / h)) : null;
    /* dazu: Flecken in der Nähe – und solche auf der Linie, in der der Pfeil absteht (Schaft und Flight sind oft getrennt) */
    const near = bl => { const dx = bl.c[0] - big.c[0], dy = bl.c[1] - big.c[1], d = Math.hypot(dx, dy); if (d < w * 0.06) return true;
      return !!bigDir && d < w * 0.3 && Math.abs(dx * bigDir[1] - dy * bigDir[0]) < w * 0.025 };
    const best = [].concat(...blobs.filter(near).map(bl => bl.px));
    if (best.length < 30) return { ok: false, msg: 'Keinen Pfeil gefunden. Steckt er in der 20 und ist die Hand aus dem Bild?' };
    if (best.length > n * 0.08) return { ok: false, msg: 'Zu viel hat sich im Bild verändert (Hand, Licht oder Kamera bewegt). Hand weg und nochmal „Bestätigen“ – sonst neu kalibrieren.' };
    /* Richtung, in die ein Pfeil im Bild vom Board absteht: Kameralage aus der Kalibrierung (Brennweite geschätzt) */
    let mx = 0, my = 0; best.forEach(i => { mx += i % w; my += (i / w) | 0 }); mx /= best.length; my /= best.length;
    let dir = nrm ? nrm(toBoard(k, (mx + .5) / w, (my + .5) / h)) : null;
    const proj = i => { const x = i % w, y = (i / w) | 0; return dir ? (x - mx) * dir[0] + (y - my) * dir[1] : 0 };
    let tipImg;
    if (dir) {   /* Spitze = das Ende des Flecks, das dem Board am nächsten liegt (entgegen der Abstehrichtung) */
      const ps = best.map(proj).sort((a1, a2) => a1 - a2), lim = ps[Math.max(0, Math.floor(ps.length * 0.04))];
      let sx = 0, sy = 0, c = 0; best.forEach(i => { if (proj(i) <= lim) { sx += i % w; sy += (i / w) | 0; c++ } });
      tipImg = [(sx / c + .5) / w, (sy / c + .5) / h];
    } else {     /* Rückfall: schmaleres Ende */
      let sxx = 0, syy = 0, sxy = 0; best.forEach(i => { const dx = i % w - mx, dy = ((i / w) | 0) - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy });
      const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), ex = Math.cos(th), ey = Math.sin(th);
      const P = best.map(i => { const dx = i % w - mx, dy = ((i / w) | 0) - my; return [dx * ex + dy * ey, -dx * ey + dy * ex] });
      let t0 = Infinity, t1 = -Infinity; P.forEach(q => { if (q[0] < t0) t0 = q[0]; if (q[0] > t1) t1 = q[0] });
      const L = t1 - t0, wid = (a1, b1) => { const q = P.filter(pp => pp[0] >= a1 && pp[0] <= b1); if (q.length < 2) return 0; const mm = q.reduce((s2, pp) => s2 + pp[1], 0) / q.length; return Math.sqrt(q.reduce((s2, pp) => s2 + (pp[1] - mm) ** 2, 0) / q.length) };
      const t = wid(t0, t0 + L * 0.25) <= wid(t1 - L * 0.25, t1) ? t0 : t1, e = P.filter(pp => Math.abs(pp[0] - t) <= Math.max(1, L * 0.04)), u = e.reduce((s2, pp) => s2 + pp[1], 0) / Math.max(1, e.length);
      tipImg = [(mx + t * ex - u * ey + .5) / w, (my + t * ey + u * ex + .5) / h];
    }
    const tb = toBoard(k, tipImg[0], tipImg[1]);
    if (!tb || Math.hypot(tb[0], tb[1]) > 178) return { ok: false, msg: 'Pfeil gefunden, aber die Spitze liegt nicht auf dem Board. Bitte in die 20 stecken und nochmal „Bestätigen“.' };
    const cands = [{ img: tipImg, b: tb }];
    const tip = cands[0], a = Math.atan2(tip.b[1], tip.b[0]) * 180 / Math.PI;
    let bj = 0, bd = 999; for (let j = -5; j < 5; j++) { const d = Math.abs(((a + 36 * j - 90) % 360 + 540) % 360 - 180); if (d < bd) { bd = d; bj = j } }
    if (bd > 24) return { ok: false, msg: 'Die Pfeilspitze war nicht eindeutig zu sehen. Pfeil etwas anders einstecken (mittig ins Feld) und nochmal „Bestätigen“.' };
    if (bj) rotateCam(k, 36 * bj);
    k.cal.need20 = false; saveCal(k, { auto: k.cal.auto, q: k.cal.q, rms: k.cal.rms, flat: k.cal.flat, need20: false });
    k.mark20 = { at: Date.now(), img: tip.img };
    return { ok: true, turned: bj !== 0, img: tip.img };
  }
  C.find20 = () => C.cams.map(k => Object.assign({ cam: k.label }, find20(k)));
  C.snapRef = () => C.cams.forEach(k => { k.calRef = frameRGB(k, 640) });
  C.need20 = () => C.cams.some(k => k.H && k.cal && k.cal.need20);
  C.frontal = () => C.cams.filter(k => k.cal && k.cal.flat > 0.86).map(k => k.label);
  function check(k) { if (!k.Hi) return 0; const F = frameRGB(k, 320); if (!F) return 1; F.d = balance(F.d); let hit = 0, tot = 0;
    for (let a = 0; a < 360; a += 5) { const p = toImage(k, 166 * Math.cos(a * Math.PI / 180), 166 * Math.sin(a * Math.PI / 180)), c = pix(F, p[0], p[1]); if (!c) continue; tot++; if (isRG(...c)) hit++ } return tot ? hit / tot : 0 }
  C.check = () => check(C.cams[0]);
  C.health = () => C.cams.map(k => { const H = k.health, ring = H.ring.length ? H.ring[H.ring.length - 1] : null;
    let score = 100; const warn = [];
    if (ring != null && ring < 0.5) { score -= 35; warn.push('Kalibrierung sitzt nicht mehr sicher') }
    else if (ring != null && ring < 0.7) { score -= 15; warn.push('Kalibrierung wird unsicher') }
    if (H.resets.length >= 5) { score -= 20; warn.push('Viele Bildwechsel – Licht/Schatten prüfen') }
    if (H.black) { score -= 30; warn.push('Bild schwarz') }
    if (H.frozen) { score -= 30; warn.push('Bild eingefroren') }
    return { cam: k.id, label: k.label, score: Math.max(0, score), warnings: warn, ring, darts: H.darts, dupes: H.dupes } });
  async function recheck(k) {
    if (!C.on || k.recal || !k.Hi) return;
    const q = check(k); k.health.ring = k.health.ring.slice(-11).concat([+q.toFixed(2)]);
    if (q >= 0.5) { k.health.ringBad = 0; return }
    if (++k.health.ringBad < 2) return;   /* Hand/Pfeile verdecken kurz – erst beim 2. Mal reagieren */
    k.health.ringBad = 0;
    k.recal = true; camStatus(k, 'bewegung', 'Kalibriere neu …');
    const r = await autoCal(k, toImage(k, 0, 135));
    k.recal = false; if (!C.on) return;
    camStatus(k, r.ok ? 'bereit' : 'aus', r.ok ? 'Neu kalibriert' : 'Board nicht erkannt');
    if (C.cams.length === 1) setStatus(r.ok ? 'bereit' : 'aus', r.ok ? 'Neu kalibriert. Bereit.' : 'Board nicht mehr erkannt – Kamera ausrichten oder „Board neu einlesen“.');
    const c = document.getElementById('camCard'); c && C.card(c);
  }

  /* ---------- Kameras öffnen ---------- */
  const camErr = e => {
    const n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'Kamera nicht erlaubt. Bitte oben im Browser auf „Erlauben“ tippen – falls du sie blockiert hast: Schloss-Symbol in der Adresszeile → Kamera → Zulassen, dann „Webcams suchen“ erneut tippen.';
    if (n === 'NotFoundError' || n === 'OverconstrainedError' || n === 'DevicesNotFoundError') return 'Keine Webcam gefunden. Ist sie per USB angeschlossen und eingeschaltet? Dann „Webcams suchen“ erneut tippen.';
    if (n === 'NotReadableError' || n === 'AbortError' || n === 'TrackStartError') return 'Die Webcam ist gerade belegt – nutzt ein anderes Programm (z. B. Zoom, Teams, Autodarts) die Kamera? Bitte dort schließen und erneut versuchen.';
    return 'Kamera konnte nicht geöffnet werden (' + ((e && (e.message || e.name)) || 'unbekannt') + ').';
  };
  C.findDevices = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices || !navigator.mediaDevices.getUserMedia) { C.devs = []; C.err = 'Dieser Browser erlaubt keinen Kamerazugriff. Am PC bitte Chrome oder Edge nutzen und die Seite über https://arrowmind.de öffnen.'; return [] }
    try { const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); s.getTracks().forEach(t => t.stop()) } catch (e) { C.devs = []; C.err = camErr(e); return [] }
    const list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
    C.devs = list.map((d, i) => ({ deviceId: d.deviceId, label: d.label || 'Kamera ' + (i + 1) }));
    C.err = C.devs.length ? '' : 'Keine Webcam gefunden. Ist sie per USB angeschlossen und eingeschaltet? Dann „Webcams suchen“ erneut tippen.';
    return C.devs;
  };
  async function openCam(k) {
    if (k.stream) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { C.err = 'Dieser Browser erlaubt keinen Kamerazugriff. Am PC bitte Chrome oder Edge nutzen und die Seite über https://arrowmind.de öffnen.'; return false }
    const multi = C.cams.length > 1;
    const v = k.id === 'env' ? { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } : { deviceId: { exact: k.id }, width: { ideal: multi ? 800 : 1280 }, height: { ideal: multi ? 600 : 720 } };
    try { k.stream = await navigator.mediaDevices.getUserMedia({ video: v, audio: false }) }
    catch (e) { C.err = `${k.label}: ` + camErr(e); return false }
    if (!k.video) { k.video = document.createElement('video'); k.video.setAttribute('playsinline', ''); k.video.muted = true; k.video.autoplay = true; k.video.style.cssText = 'width:100%;height:auto;display:block;border-radius:10px;background:#000' }
    k.video.srcObject = k.stream; try { await k.video.play() } catch (e) {}
    await new Promise(r => { if (k.video.videoWidth) r(); else k.video.onloadedmetadata = () => r() });
    return true;
  }
  async function openAll() { for (const k of C.cams) if (!await openCam(k)) return false; try { C.wake = C.wake || await navigator.wakeLock.request('screen') } catch (e) {} return true }
  function closeAll() { C.cams.forEach(k => { if (k.stream) k.stream.getTracks().forEach(t => t.stop()); k.stream = null; if (k.video) k.video.srcObject = null }); try { C.wake && C.wake.release() } catch (e) {} C.wake = null }
  C.open = () => openAll();
  C.setCams = ids => { closeAll(); store.sel = ids.length ? ids.slice(0, MAXCAM) : ['env']; save(); syncCams() };

  C.start = async () => {
    if (!await openAll()) return false;
    for (const k of C.cams) if (k.cal && k.cal.ar && Math.abs(k.cal.ar - k.video.videoWidth / k.video.videoHeight) > 0.05) { C.err = `${k.label}: Bildformat hat sich geändert – bitte neu kalibrieren.`; return false }
    if (!C.ready()) { C.err = 'Nicht alle Kameras sind kalibriert.'; return false }
    if (!C.relay) try { DT.ArrowCam && DT.ArrowCam.on && DT.ArrowCam.disconnect(true) } catch (e) {}
    C.on = true; pend = []; C.cams.forEach((k, i) => { k.lean = null; k.ref = k.prev = null; k.roi = null; k.moving = false; k.still = 0; clearInterval(k.timer); setTimeout(() => { k.timer = setInterval(() => step(k), 110) }, i * 37) });
    if (!C.relay) DT.Auto.setState('an', 'Kamera-Zähler aktiv (Beta)'); setStatus('bereit', C.cams.length > 1 ? `${C.cams.length} Kameras laufen …` : 'Kamera läuft …'); return true;
  };
  C.stop = () => { C.on = false; C.cams.forEach(k => { clearInterval(k.timer); k.timer = null }); closeAll(); if (!C.relay && DT.Auto.state === 'an' && !(DT.ArrowCam && DT.ArrowCam.on)) DT.Auto.setState('aus', 'Kamera-Zähler beendet'); setStatus('aus', '') };
  C.resetRef = () => { C.cams.forEach(k => { k.ref = null; k.empty = null; k.lean = null; if (k.dartMask) k.dartMask.fill(0) }); setStatus('bereit', 'Neu eingelesen. Bereit.') };

  /* ---------- schwebendes Feld während der Zählung ---------- */
  const DOT = { bereit: 'var(--grn)', bewegung: 'var(--amb)', treffer: 'var(--red)' };
  function panel() {
    let p = document.getElementById('camPanel');
    if (!C.on || C.headless) { if (p) p.remove(); return }
    const n = C.cams.length;
    if (!p) { p = document.createElement('div'); p.id = 'camPanel';
      p.style.cssText = 'position:fixed;right:12px;bottom:100px;z-index:40;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:8px;box-shadow:0 14px 40px rgba(0,0,0,.4);display:flex;flex-direction:column;gap:6px;font-size:13px';
      p.innerHTML = `<div style="display:flex;align-items:center;gap:6px;font-weight:600"><i id="camDot" style="width:8px;height:8px;border-radius:50%;flex:none"></i><span id="camMin" style="cursor:pointer" title="Ein-/ausklappen"></span><button id="camX" style="margin-left:auto;min-height:26px;padding:0 8px;font-size:12px">Stopp</button></div>
        <div id="camSlots" style="display:grid;gap:4px"></div><div id="camInfo" style="color:var(--mut);line-height:1.3"></div><div id="camLog" style="display:flex;flex-wrap:wrap;gap:4px"></div>
        <button id="camR" class="btn2 sm" style="min-height:32px">Board neu einlesen</button>`;
      document.body.appendChild(p);
      p.querySelector('#camX').onclick = () => { C.stop(); const c = document.getElementById('camCard'); c && C.card(c) }; p.querySelector('#camR').onclick = () => C.resetRef(); p.querySelector('#camMin').onclick = () => { C.mini = !C.mini; panel() } }
    const slots = p.querySelector('#camSlots'); slots.style.gridTemplateColumns = `repeat(${n},1fr)`;
    C.cams.forEach((k, i) => { let s = slots.children[i]; if (!s) { s = document.createElement('div'); s.style.cssText = 'position:relative'; slots.appendChild(s) }
      if (k.video && k.video.parentNode !== s) { s.prepend(k.video); k.video.play().catch(() => {}) }
      let dot = s.querySelector('i'); if (!dot) { dot = document.createElement('i'); dot.style.cssText = 'position:absolute;left:4px;top:4px;width:7px;height:7px;border-radius:50%;z-index:2'; s.appendChild(dot) } dot.style.background = DOT[k.status] || '#7d8494';
      const o = overlay(k, s, true); o && marks(k, o) });
    while (slots.children.length > n) slots.lastChild.remove();
    [['#camSlots', 'grid'], ['#camLog', 'flex'], ['#camR', '']].forEach(([q, d]) => p.querySelector(q).style.display = C.mini ? 'none' : d);
    p.querySelector('#camMin').textContent = (n > 1 ? `${n} Kameras` : 'Kamera') + ' (Beta) ' + (C.mini ? '▸' : '▾');
    p.style.width = C.mini ? 'auto' : n > 1 ? 'min(70vw,330px)' : 'min(46vw,210px)';
    p.querySelector('#camDot').style.background = DOT[C.status] || '#7d8494';
    p.querySelector('#camInfo').textContent = C.info || '';
    p.querySelector('#camLog').innerHTML = C.log.slice(0, 6).map(x => `<span style="background:var(--bg2);border-radius:8px;padding:2px 6px">${esc(x)}</span>`).join('');
  }
  function overlay(k, slot, small) { const v = k.video; if (!v) return null; let o = slot.querySelector('canvas');
    if (!o) { o = document.createElement('canvas'); o.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:' + (small ? 'none' : 'auto'); slot.appendChild(o) }
    const w = Math.round((slot.clientWidth || 200) * 2); if (o.width !== w) { o.width = w; o.height = Math.round(w * (v.videoHeight || 3) / (v.videoWidth || 4)) } return o }
  function marks(k, o) { const g = o.getContext('2d'); g.clearRect(0, 0, o.width, o.height); if (!k.Hi) return;
    const P = (x, y) => { const p = toImage(k, x, y); return [p[0] * o.width, p[1] * o.height] };
    g.lineWidth = Math.max(1, o.width / 220); g.strokeStyle = 'rgba(47,220,152,.85)';
    for (const r of [6.35, 15.9, 99, 107, 162, 170]) { g.beginPath(); for (let a = 0; a <= 360; a += 6) { const p = P(r * Math.cos(a * Math.PI / 180), r * Math.sin(a * Math.PI / 180)); a ? g.lineTo(...p) : g.moveTo(...p) } g.stroke() }
    g.strokeStyle = 'rgba(47,220,152,.5)'; for (let j = 0; j < 20; j++) { const a = (99 + j * 18) * Math.PI / 180; g.beginPath(); g.moveTo(...P(15.9 * Math.cos(a), 15.9 * Math.sin(a))); g.lineTo(...P(170 * Math.cos(a), 170 * Math.sin(a))); g.stroke() }
    g.fillStyle = '#fff'; g.font = `bold ${Math.round(o.width / 20)}px Inter,sans-serif`; g.textAlign = 'center'; g.fillText('20', ...P(0, 194));
    if (k.last && Date.now() - k.last.at < 8000) { g.fillStyle = '#ff4d5e'; g.beginPath(); g.arc(k.last.tip[0] * o.width, k.last.tip[1] * o.height, Math.max(3, o.width / 60), 0, 7); g.fill() }
    if (k.mark20 && Date.now() - k.mark20.at < 60000) { const m = k.mark20.img; g.strokeStyle = '#ffd34d'; g.lineWidth = Math.max(2, o.width / 160); g.beginPath(); g.arc(m[0] * o.width, m[1] * o.height, Math.max(6, o.width / 35), 0, 7); g.stroke() } }

  /* ---------- Einstellungen: Karte „Dieses Gerät filmt“ ---------- */
  C.card = el => {
    if (!el) return;
    if (C.relay) { el.hidden = false; el.innerHTML = '<h3>Kamera-Zähler auf diesem Gerät</h3><p class="note" style="margin-top:6px">Dieses Gerät läuft gerade als Kamera für ein anderes Gerät (<a href="#kamera">Handy als Kamera</a>).</p>'; return }
    el.hidden = false;
    const n = C.cams.length, cal = C.calib >= 0 ? C.cams[C.calib] : null, stp = cal ? STEPS[C.taps.length] : null;
    const devList = C.devs ? C.devs.map(d => `<label style="display:flex;gap:10px;align-items:center;font-weight:500;margin:8px 0;cursor:pointer"><input type="checkbox" data-dev="${esc(d.deviceId)}"${store.sel.includes(d.deviceId) ? ' checked' : ''} style="width:20px;height:20px;min-height:0;flex:none;margin:0"><span>${esc(d.label)}</span></label>`).join('') : '';
    el.innerHTML = `<div class="row" style="justify-content:space-between;gap:8px"><h3>Dieses Gerät filmt – Handy, Tablet oder Webcam</h3><span class="tag b">Beta</span></div>
      <p class="note" style="margin-top:4px">Kamera und Spiel auf einem Gerät, <b>ohne Installation</b> direkt im Browser:</p>
      <p class="note" style="margin-top:6px">📱 <b>Handy oder Tablet</b> quer aufs Stativ, etwa 1 m vor das Board, leicht seitlich.<br>
      💻 <b>Webcam am PC:</b> Webcam irgendwo anbringen, wo sie das <b>ganze Board mit Rand</b> sieht – über, unter oder neben dem Board, am besten <b>schräg</b> statt gerade von vorne. Dann unten <b>„Webcams suchen“</b> tippen, im Browser die Kamera <b>erlauben</b>, deine Webcam auswählen und <b>„Auswahl übernehmen“</b> – die Auswahl wird gemerkt. Danach <b>kalibrieren</b> (geht automatisch) und einmal einen <b>Pfeil in die 20 stecken</b> und bestätigen – fertig. Bis zu ${MAXCAM} USB-Kameras gehen auch. <a href="#zaehler">Anleitung</a></p>
      <div style="margin-top:12px"><b>Kamera wählen</b> <span class="note">(${n === 1 && C.cams[0].id === 'env' ? 'Handy-/Tablet-Kamera' : n + ' gewählt: ' + C.cams.map(k => esc(k.label)).join(', ')})</span>
        <div style="margin-top:8px">${devList || '<p class="note">Noch keine Kameras gesucht. „Webcams suchen“ zeigt alle angeschlossenen Kameras – der Browser fragt dabei einmal um Erlaubnis.</p>'}
        <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap"><button class="btn2 sm" id="camFind">🔍 Webcams suchen</button>${C.devs && C.devs.length ? '<button class="btn sm" id="camUse">Auswahl übernehmen</button><button class="btn2 sm" id="camEnv">Nur Handy-/Tablet-Kamera</button>' : ''}</div>
        <p class="note" style="margin-top:6px">Bis zu ${MAXCAM} Kameras. Bei mehreren Kameras zählt die Mehrheit – verdeckte Pfeile sieht meist eine andere Kamera.</p></div></div>
      ${C.err ? `<div class="msg e" style="margin-top:10px">${esc(C.err)}</div>` : ''}
      ${cal ? `<div class="msg" style="margin-top:10px"><b>${esc(cal.label)} – Punkt ${C.taps.length + 1} von 5:</b> Tippe auf ${esc(stp[0])}.</div>` : ''}
      ${C.busy ? '<div class="msg w" style="margin-top:10px">Suche das Board …</div>' : C.msg && !cal ? `<div class="msg" style="margin-top:10px">${esc(C.msg)}</div>` : ''}
      ${C.align ? '<div class="msg w" style="margin-top:10px"><b>Ausrichten:</b> Wirf jetzt einen Pfeil in die 20 (egal ob Single, Double oder Triple).</div>' : ''}
      ${C.step20 === 'frei' ? '<div class="msg w" style="margin-top:10px"><b>20 festlegen – Schritt 1:</b> Alle Pfeile aus dem Board ziehen, Hand aus dem Bild, dann „Board ist frei“ tippen.</div>' : ''}
      ${C.step20 === 'stecken' ? '<div class="msg w" style="margin-top:10px"><b>20 festlegen:</b> Steck einen Pfeil <b>in die 20</b> – egal ob Single, Double oder Triple, am besten mittig ins Feld. Hand aus dem Bild, dann <b>„Pfeil steckt – Bestätigen“</b>.</div>' : ''}
      <div id="camTiles" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(${n > 1 ? 200 : 240}px,1fr));gap:10px;margin-top:10px${C.view || cal ? '' : ';display:none'}"></div>
      <div class="row" style="margin-top:12px;flex-wrap:wrap;gap:8px">
        ${cal ? `<button class="btn2" id="camUndo"${C.taps.length ? '' : ' disabled'}>Punkt zurück</button><button class="btn2" id="camCancel">Abbrechen</button>`
          : `${C.on ? '<button class="btn2" id="camStop">Zählung stoppen</button>' : '<button class="btn" id="camGo">Zählung starten</button>'}<button class="btn2" id="camAuto"${C.busy ? ' disabled' : ''}>${C.ready() ? 'Neu kalibrieren' : 'Automatisch kalibrieren'}</button>${C.step20 === 'frei' ? '<button class="btn" id="camFree">Board ist frei</button><button class="btn2" id="camSkip20">Abbrechen</button>' : C.step20 === 'stecken' ? '<button class="btn" id="camConf20">Pfeil steckt – Bestätigen</button><button class="btn2" id="camSkip20">Überspringen</button>' : C.ready() ? '<button class="btn2" id="camSet20">20 festlegen (Pfeil stecken)</button>' : ''}${!C.on ? `<button class="btn2" id="camView">${C.view ? 'Live-Bild schließen' : '📷 Live-Bild ansehen'}</button>` : ''}`}
      </div>
      ${C.ready() ? `<label for="camSens" style="margin-top:12px">Empfindlichkeit</label><input id="camSens" type="range" min="0.6" max="1.6" step="0.1" value="${C.sens}" style="width:100%">` : ''}
      <p class="note" style="margin-top:8px">${C.ready() ? 'Kalibriert. Verrutscht eine Kamera, kalibriert sie sich während der Zählung von selbst neu.' : 'Noch nicht kalibriert. „Zählung starten“ kalibriert automatisch.'}${C.ready() ? ' Liegt die 20 falsch: „20 festlegen“ – einen Pfeil in die 20 stecken und bestätigen.' : ''}</p>`;
    const tiles = el.querySelector('#camTiles');
    if (C.view || cal) C.cams.forEach((k, i) => {
      if (cal && cal !== k) return;
      const t = document.createElement('div'), c = k.cal;
      t.innerHTML = `<div class="slot" style="position:relative"></div><div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:6px;font-size:13px"><span><b>${esc(k.label)}</b><br><span class="note">${k.H ? (c && c.auto ? `auto · Ring ${Math.round((c.q || 0) * 100)} %${c.rms != null ? ' · ' + c.rms.toFixed(1) + ' mm' : ''}` : 'manuell') : 'nicht kalibriert'}</span></span>${cal ? '' : `<span style="display:flex;gap:4px"><button class="btn2 sm" data-ca="${i}">Auto</button><button class="btn2 sm" data-cm="${i}">Manuell</button></span>`}</div>`;
      tiles.appendChild(t); const s = t.querySelector('.slot'); if (!k.video) return; s.appendChild(k.video); k.video.play().catch(() => {}); const o = overlay(k, s, false);
      if (cal) { const g = o.getContext('2d'); g.fillStyle = '#ff4d5e'; C.taps.forEach(([x, y], j) => { g.beginPath(); g.arc(x * o.width, y * o.height, o.width / 70, 0, 7); g.fill(); g.font = `bold ${o.width / 30}px Inter`; g.fillText(j + 1, x * o.width + 10, y * o.height - 10) });
        o.onclick = e => { const r = o.getBoundingClientRect(); C.taps.push([(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]);
          if (C.taps.length === STEPS.length) { setPts(k, C.taps.slice()); saveCal(k, { auto: false }); k.roi = null; C.calib = -1; C.view = true; C.taps = [] }
          C.card(el) } }
      else { marks(k, o); o.style.cursor = 'pointer'; o.onclick = async e => { const r = o.getBoundingClientRect(); await runAuto(el, [k], [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]) } } });
    const $ = id => el.querySelector('#' + id);
    $('camFind') && ($('camFind').onclick = async () => { C.err = ''; if (C.on) C.stop(); await C.findDevices(); C.card(el) });
    $('camUse') && ($('camUse').onclick = () => { const ids = [...el.querySelectorAll('[data-dev]:checked')].map(x => x.dataset.dev); if (ids.length > MAXCAM) { C.err = `Höchstens ${MAXCAM} Kameras.`; return C.card(el) } C.err = ''; C.view = false; C.setCams(ids); C.card(el) });
    $('camEnv') && ($('camEnv').onclick = () => { C.view = false; C.setCams([]); C.card(el) });
    el.querySelectorAll('[data-ca]').forEach(b => b.onclick = () => runAuto(el, [C.cams[+b.dataset.ca]], null));
    el.querySelectorAll('[data-cm]').forEach(b => b.onclick = async () => { C.err = ''; if (C.on) C.stop(); if (!await openAll()) return C.card(el); C.calib = +b.dataset.cm; C.taps = []; C.card(el) });
    $('camUndo') && ($('camUndo').onclick = () => { C.taps.pop(); C.card(el) });
    $('camCancel') && ($('camCancel').onclick = () => { C.calib = -1; C.taps = []; C.card(el) });
    $('camView') && ($('camView').onclick = async () => { C.err = ''; if (C.view) { C.view = false; closeAll() } else { if (!await openAll()) return C.card(el); C.view = true } C.card(el) });
    $('camAuto') && ($('camAuto').onclick = () => runAuto(el, C.cams, null));
    $('camAlign') && ($('camAlign').onclick = async () => { C.align = !C.align; C.alignLeft = 3; C.aligned = null; C.msg = ''; if (C.align && !C.on) { C.view = false; const ok = await C.start(); if (ok) panel() } C.card(el) });
    $('camGo') && ($('camGo').onclick = async () => { C.err = ''; C.step20 = null; if (!C.ready()) { await runAuto(el, C.cams.filter(k => !k.H), null); if (!C.ready() || C.step20) return } C.view = false; C.msg = ''; const ok = await C.start(); C.card(el); if (ok) panel() });
    $('camStop') && ($('camStop').onclick = () => { C.stop(); C.align = false; C.card(el) });
    $('camSet20') && ($('camSet20').onclick = () => C.start20(el));
    $('camFree') && ($('camFree').onclick = async () => { if (!await openAll()) return C.card(el); C.snapRef(); C.step20 = 'stecken'; C.err = ''; C.card(el) });
    $('camSkip20') && ($('camSkip20').onclick = () => { C.step20 = null; C.msg = ''; C.card(el) });
    $('camConf20') && ($('camConf20').onclick = async () => { C.err = ''; if (!await openAll()) return C.card(el); await new Promise(r => setTimeout(r, 300));
      const res = C.find20(), bad = res.filter(r => !r.ok);
      if (bad.length) { C.err = bad.map(r => (C.cams.length > 1 ? r.cam + ': ' : '') + r.msg).join(' '); return C.card(el) }
      C.step20 = null; C.view = true;
      C.msg = '✓ Die 20 ist festgelegt' + (res.some(r => r.turned) ? ' (Kamerabild gedreht)' : '') + '. Gelber Kreis = erkannte Pfeilspitze. Pfeil wieder herausziehen – dann „Zählung starten“.'; C.card(el) });
    $('camSens') && ($('camSens').oninput = e => { C.sens = +e.target.value });
  };

  /* 20 festlegen: Referenzbild vorhanden (gerade kalibriert)? Dann gleich Pfeil stecken, sonst erst „Board ist frei“ */
  C.start20 = async el => { C.err = ''; C.msg = ''; if (C.on) C.stop(); C.align = false; if (!await openAll()) return C.card(el); C.view = true;
    C.step20 = C.cams.every(k => k.calRef) ? 'stecken' : 'frei'; C.card(el) };
  async function runAuto(el, cams, hint) {
    C.err = ''; C.msg = ''; if (C.on) C.stop(); if (!await openAll()) return C.card(el);
    C.busy = true; C.view = true; C.card(el); await new Promise(r => setTimeout(r, hint ? 50 : 900));
    const fails = [];
    for (const k of cams) { let r = await autoCal(k, hint); if (!r.ok && !hint) { await new Promise(t => setTimeout(t, 600)); r = await autoCal(k, hint) } if (!r.ok) fails.push(`${k.label}: ${r.msg}`) }
    C.busy = false;
    if (fails.length) C.err = fails.join(' ');
    else {
      const fr = C.frontal();
      C.msg = (C.cams.length > 1 ? 'Alle Kameras kalibriert.' : `Board erkannt (Ring ${Math.round((C.cams[0].cal.q || 0) * 100)} %, Abweichung ${(C.cams[0].cal.rms || 0).toFixed(1)} mm).`)
        + (fr.length ? ` Tipp: ${C.cams.length > 1 ? fr.join(', ') + ' schaut' : 'Die Kamera schaut'} fast gerade aufs Board – von schräg unten oder von der Seite sieht sie die Pfeilspitzen besser.` : '');
      if (!hint) C.step20 = 'stecken';   // Lage der 20 ist ohne Hinweis nur geraten – mit einem gesteckten Pfeil festlegen
    }
    C.card(el);
  }
  C._internals = { homog, ap, inv3, normalDir }; C._cal = autoCal; C._rot = rotateCam;
  DT.Cam = C;
})();
