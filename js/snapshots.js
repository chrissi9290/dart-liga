// Aufnahme-Bilder: nach jeder Aufnahme ein kleines Foto vom Board speichern (für Korrekturen und Widersprüche).
import { db } from './store.js';
import { camUrls } from './camera.js';
import { getBoardSettings } from './autodarts.js';
import { ownStreams } from './ownscore.js';

export const snapsEnabled = () => getBoardSettings().snapshots !== false;

// Bild aus einem MediaStream (Webcam, Handy) oder der Autodarts-Kamera als kleines JPEG
export async function captureSnap({ stream = null, cam = 0, width = 360 } = {}) {
  const canvas = document.createElement('canvas');
  let src, w, h;
  if (!stream && getBoardSettings().mode === 'own') stream = ownStreams()[0] || null; // eigenes Zählsystem: erste Kamera
  if (stream && stream.getVideoTracks().length) {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.srcObject = stream;
    await v.play(); await new Promise(r => setTimeout(r, 120));
    src = v; w = v.videoWidth; h = v.videoHeight;
  } else {
    const img = new Image(); img.crossOrigin = 'anonymous';
    const [a, b] = camUrls(cam);
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => { if (img.src !== b) img.src = b; else rej(new Error('Kamera nicht erreichbar')); }; img.src = a; setTimeout(() => rej(new Error('Kamera antwortet nicht')), 4000); });
    src = img; w = img.naturalWidth; h = img.naturalHeight;
  }
  if (!w || !h) throw new Error('Kein Kamerabild');
  const k = Math.min(1, width / w);
  canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
  canvas.getContext('2d').drawImage(src, 0, 0, canvas.width, canvas.height);
  if (src.srcObject) src.pause?.();
  return canvas.toDataURL('image/jpeg', 0.6); // wirft, wenn die Kamera keine Freigabe (CORS) gibt
}

export async function saveSnap({ matchId, playerId, leg, visitNo, data }) {
  return db.insert('visit_snaps', { match_id: matchId, player_id: playerId, leg, visit_no: visitNo, data });
}
export async function listSnaps(matchId) {
  try { return (await db.list('visit_snaps', { match_id: matchId })).sort((a, b) => a.visit_no - b.visit_no); } catch { return []; }
}

// Galerie für Spielseite und Admin
export function snapsHtml(snaps, nameOf) {
  if (!snaps.length) return '';
  return `<div class="snaps">${snaps.map(s => `<figure><a href="${s.data}" target="_blank" rel="noopener"><img src="${s.data}" alt="Board nach Aufnahme ${s.visit_no + 1}" loading="lazy"></a>
    <figcaption>${nameOf(s.player_id)} · Leg ${s.leg + 1} · Aufnahme ${s.visit_no + 1}</figcaption></figure>`).join('')}</div>`;
}
