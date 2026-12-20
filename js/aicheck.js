// KI-Schiedsrichter (Stufe 2, optional): Ein Kamerabild + die erkannten Darts gehen an Claude
// (über die Supabase Edge Function "referee"). Claude prüft, ob das Bild zur Wertung passt.
import { CONFIG } from './config.js';
import { isOnline, getSupabase } from './store.js';
import { counterStreams } from './counter.js';
import { dartLabel } from './x01.js';
import { openModal, esc } from './ui.js';

export const aiAvailable = () => isOnline && !!CONFIG.aiReferee;

// Bild aus einem MediaStream holen (Gegner-Kamera, Kamera-Zähler, Webcam/Handy)
async function grab({ stream, cam = 0 }) {
  const canvas = document.createElement('canvas');
  stream = stream || counterStreams()[cam] || counterStreams()[0];
  if (!stream) throw new Error('Kein Kamerabild – für die KI-Prüfung bitte den Kamera-Zähler nutzen oder eine Kamera teilen.');
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.srcObject = stream;
  await v.play(); await new Promise(r => setTimeout(r, 200));
  canvas.width = v.videoWidth; canvas.height = v.videoHeight; canvas.getContext('2d').drawImage(v, 0, 0); v.pause();
  // verkleinern spart Kosten
  const max = 1024, k = Math.min(1, max / Math.max(canvas.width, canvas.height));
  const out = document.createElement('canvas'); out.width = Math.round(canvas.width * k); out.height = Math.round(canvas.height * k);
  out.getContext('2d').drawImage(canvas, 0, 0, out.width, out.height);
  return out.toDataURL('image/jpeg', 0.85).split(',')[1];
}

export async function aiCheck({ darts, stream, cam }) {
  const close = openModal(`<h2>📷 KI-Bildprüfung</h2><p class="muted">Bild wird aufgenommen und geprüft …</p>`);
  try {
    const image = await grab({ stream, cam });
    const { data } = await getSupabase().auth.getSession();
    const res = await fetch(`${CONFIG.supabaseUrl}/functions/v1/referee`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: CONFIG.supabaseAnonKey, Authorization: `Bearer ${data.session?.access_token || CONFIG.supabaseAnonKey}` },
      body: JSON.stringify({ image, darts: darts.map(dartLabel) }),
    });
    const r = await res.json();
    if (!res.ok || r.error) throw new Error(r.error || `Fehler ${res.status}`);
    close();
    const icon = { ok: '✅', mismatch: '⚠️', unclear: '❓' }[r.verdict] || '❓';
    openModal(`<h2>${icon} KI-Bildprüfung</h2>
      <p>Gemeldet: <b>${esc(darts.map(dartLabel).join(' · '))}</b></p>
      ${r.seen?.length ? `<p>Die KI sieht: <b>${esc(r.seen.join(' · '))}</b></p>` : ''}
      <p>${esc(r.comment || '')}</p>
      <p class="muted"><small>Die KI kann sich irren – im Zweifel entscheidet der Blick aufs Board.</small></p>
      <div class="row"><button class="btn primary" data-close>OK</button></div>`);
    return r;
  } catch (e) {
    close();
    openModal(`<h2>KI-Bildprüfung nicht möglich</h2><p>${esc(e.message)}</p><div class="row"><button class="btn" data-close>OK</button></div>`);
    return null;
  }
}
