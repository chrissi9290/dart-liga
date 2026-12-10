// Trainingsdaten für eine spätere KI-Erkennung: Zu jedem erkannten Dart werden die Kamerabilder
// (vorher/nachher), die Kalibrierung und die Vorhersage lokal im Browser gespeichert. Sobald die
// Aufnahme gezogen wird, kommt das endgültige Ergebnis (inkl. Korrekturen) als Beschriftung dazu.
// Nichts davon verlässt den Rechner, bis du es selbst als ZIP exportierst.

const DB_NAME = 'dartpulse-training', STORE = 'samples', MAX = 5000;
let dbp = null;
const open = () => dbp ||= new Promise((res, rej) => {
  const r = indexedDB.open(DB_NAME, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const tx = async (mode, fn) => {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode), st = t.objectStore(STORE); let out;
    Promise.resolve(fn(st)).then(v => { out = v; });
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error);
  });
};
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

// ---- Spätere KI: hier kann ein Modell eingehängt werden, das die Erkennung verfeinert ----
let model = null;
export function registerModel(m) { model = m; }      // m.refine({ frames, refs, models, dart }) → dart
export const getModel = () => model;

// ---- Aufnehmen ----
let pending = [];                                     // Darts der laufenden Aufnahme (Promises auf IDs)

const blobOf = canvas => new Promise(r => canvas.toBlob(b => r(b), 'image/jpeg', 0.85));
function grayCanvas(gray, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), img = g.createImageData(w, h);
  for (let i = 0; i < gray.length; i++) { const v = gray[i]; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
  g.putImageData(img, 0, 0); return c;
}

// cams: [{ canvas (aktuelles Farbbild), ref (Graustufen vorher), pts, w, h, slot }]
export function addSample(cams, pred) {
  const p = (async () => {
    const shots = await Promise.all(cams.map(async c => ({
      slot: c.slot, w: c.w, h: c.h, pts: c.pts,
      after: await blobOf(c.canvas), before: await blobOf(grayCanvas(c.ref, c.w, c.h)),
    })));
    const rec = { t: Date.now(), cams: shots, pred: { s: pred.s, m: pred.m, x: pred.x, y: pred.y, spread: pred.spread ?? null }, label: null, final: null };
    const id = await tx('readwrite', st => req(st.add(rec)));
    prune();
    return id;
  })().catch(e => { console.warn('Trainingsdaten', e); return null; });
  pending.push(p);
  return p;
}

const same = (a, b) => a && b && a.s === b.s && a.m === b.m;

// Endgültige Darts der Aufnahme (nach Korrekturen) – von der Spielansicht beim Ziehen gemeldet
export async function visitFinal(darts) {
  const mine = pending; pending = [];
  const ids = (await Promise.all(mine)).filter(Boolean);
  const final = (Array.isArray(darts) ? darts : []).filter(d => d && d.s != null).map(d => ({ s: d.s, m: d.m }));
  if (!ids.length || !final.length) return;          // nichts Verlässliches → unbeschriftet lassen
  await tx('readwrite', async st => {
    const recs = await Promise.all(ids.map(id => req(st.get(id))));
    const used = new Set();
    recs.forEach((r, k) => {
      if (!r) return;
      r.final = final;
      if (final.length === recs.length) { r.label = final[k]; r.sure = same(final[k], r.pred) ? 'bestätigt' : 'korrigiert'; }
      else {
        const j = final.findIndex((f, i) => !used.has(i) && same(f, r.pred));
        if (j >= 0) { used.add(j); r.label = final[j]; r.sure = 'bestätigt'; } else r.sure = 'unklar';
      }
      st.put(r);
    });
  });
}
// Board leer, aber keine Spielansicht hat etwas gemeldet (z. B. Live-Test): unbeschriftet lassen
export function dropPending() { pending = []; }

async function prune() {
  const n = await count();
  if (n <= MAX) return;
  await tx('readwrite', st => new Promise(res => {
    let left = n - MAX; const c = st.openCursor();
    c.onsuccess = () => { const cur = c.result; if (!cur || left-- <= 0) return res(); cur.delete(); cur.continue(); };
  }));
}

export async function count() { try { return await tx('readonly', st => req(st.count())); } catch { return 0; } }
export async function stats() {
  const all = await tx('readonly', st => req(st.getAll())).catch(() => []);
  const by = k => all.filter(r => r.sure === k).length;
  return { total: all.length, ok: by('bestätigt'), fixed: by('korrigiert'), unclear: by('unklar'), open: all.filter(r => !r.sure).length,
    bytes: all.reduce((a, r) => a + r.cams.reduce((b, c) => b + (c.after?.size || 0) + (c.before?.size || 0), 0), 0) };
}
export async function clearAll() { await tx('readwrite', st => req(st.clear())); }

// ---- Export als ZIP (ohne Komprimierung, JPEGs sind schon klein) ----
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

export function makeZip(files) { // files: [{ name, data: Uint8Array }]
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  const d = new Date(), dosT = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dosD = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, dosT, true); h.setUint16(12, dosD, true); h.setUint32(14, crc, true); h.setUint32(18, size, true); h.setUint32(22, size, true);
    h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, dosT, true); c.setUint16(14, dosD, true); c.setUint32(16, crc, true); c.setUint32(20, size, true); c.setUint32(24, size, true);
    c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + size;
  }
  const cSize = central.reduce((a, p) => a + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, cSize, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
}

export async function exportZip({ onlyLabeled = false } = {}) {
  const all = (await tx('readonly', st => req(st.getAll()))).filter(r => !onlyLabeled || r.label);
  const files = [], meta = [], enc = new TextEncoder();
  const csv = ['id;zeit;kamera;vorher;nachher;vorhersage_s;vorhersage_m;x;y;label_s;label_m;status;kalibrierung'];
  for (const r of all) {
    const id = String(r.id).padStart(6, '0'), cams = [];
    for (const c of r.cams) {
      const b = `bilder/${id}_kam${c.slot + 1}_vorher.jpg`, a = `bilder/${id}_kam${c.slot + 1}_nachher.jpg`;
      files.push({ name: b, data: new Uint8Array(await c.before.arrayBuffer()) }, { name: a, data: new Uint8Array(await c.after.arrayBuffer()) });
      cams.push({ kamera: c.slot + 1, vorher: b, nachher: a, breite: c.w, hoehe: c.h, kalibrierung: c.pts });
      csv.push([r.id, new Date(r.t).toISOString(), c.slot + 1, b, a, r.pred.s, r.pred.m, r.pred.x?.toFixed(4), r.pred.y?.toFixed(4), r.label?.s ?? '', r.label?.m ?? '', r.sure || 'offen', JSON.stringify(c.pts)].join(';'));
    }
    meta.push({ id: r.id, zeit: new Date(r.t).toISOString(), kameras: cams, vorhersage: r.pred, label: r.label, status: r.sure || 'offen', aufnahme: r.final });
  }
  files.push({ name: 'labels.json', data: enc.encode(JSON.stringify({
    format: 'dartpulse-training-1',
    hinweis: 'Kalibrierung: 4 Punkte (Bildkoordinaten 0–1) auf der Außenkante des Doppelrings über der 20, rechts neben der 6, unter der 3, links neben der 11. x/y: Board-Koordinaten, 1 = Doppelring außen, y nach oben. s = Segment (25 = Bull, 0 = daneben), m = Faktor (1/2/3).',
    samples: meta }, null, 1)) });
  files.push({ name: 'labels.csv', data: enc.encode('﻿' + csv.join('\n')) });
  return { blob: makeZip(files), n: all.length };
}
