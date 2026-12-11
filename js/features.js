// Funktionen freischalten: Der Admin legt fest, was Spieler schon sehen.
// Ausgeschaltete Bereiche verschwinden aus dem Menü und zeigen „Kommt bald“. Admins sehen alles (zum Testen).
// Solange nichts gespeichert ist, ist alles an.
import { db, auth, isLan } from './store.js';

export const FEATURES = [
  { key: 'ligen', label: 'Ligen', desc: 'Ligen, Saisons, Spieltage, Tabellen, Liga-Anmeldung', nav: ['ligen'], routes: [/^\/ligen$/, /^\/liga\//] },
  { key: 'training', label: 'Training', desc: 'Trainingsspiele, Tagesaufgabe, Trainingsplan, Duelle, Computer-Gegner', nav: ['training'], routes: [/^\/training/] },
  { key: 'turniere', label: 'Turniere', desc: 'Turniere mit Gruppen- und KO-Phase, Vor-Ort-Leitstand', nav: ['turniere'], routes: [/^\/turniere$/, /^\/turnier\//, /^\/vorort\//] },
  { key: 'kalender', label: 'Kalender', desc: 'Alle Termine von Ligen und Turnieren', nav: ['kalender'], routes: [/^\/kalender$/] },
  { key: 'live', label: 'Live-Ticker', desc: 'Laufende Spiele zum Zuschauen', nav: ['ticker'], routes: [/^\/ticker/] },
  { key: 'statistik', label: 'Statistik', desc: 'Statistik-Seite mit Verlauf, direktem Vergleich und Export', nav: ['statistik'], routes: [/^\/statistik/] },
  { key: 'rangliste', label: 'Rangliste', desc: 'Order of Merit und Ehrenhalle', nav: ['ehrenhalle'], routes: [/^\/ehrenhalle$/] },
  { key: 'freundschaft', label: 'Freundschaftsspiele online', desc: 'Freie Spiele gegen andere Spieler über das Internet', routes: [] },
  { key: 'gastspiel', label: 'Spiele mit Gästen', desc: 'Am eigenen Board gegen Gäste ohne Konto', routes: [/^\/lokal/] },
  { key: 'party', label: 'Partymodus', desc: 'Bis 8 Spieler, Cricket, Shanghai', routes: [/^\/party/] },
  { key: 'freunde', label: 'Freunde', desc: 'Freundesliste und Einladungen', nav: ['freunde'], routes: [/^\/freunde$/] },
  { key: 'teams', label: 'Doppel & Mannschaften', desc: 'Teams gründen, Doppel- und Team-Ligen', nav: ['teams'], routes: [/^\/teams$/] },
  { key: 'videochat', label: 'Video-Chat', desc: 'Webcam-Bild und Ton bei Online-Spielen', routes: [] },
  { key: 'overlay', label: 'Stream-Overlay', desc: 'Einblendung für OBS / Streams', routes: [/^\/overlay\//] },
  { key: 'eigenekameras', label: 'Eigenes Kamerasystem', desc: 'Zählen mit eigenen Webcams (Beta)', routes: [/^\/board\/eigen$/] },
  { key: 'scolia', label: 'Scolia-Brücke', desc: 'Scolia über die Web-App (Test)', routes: [] },
];

let state = null; // { key: bool }
const listeners = new Set();
export const onFeatures = cb => { listeners.add(cb); return () => listeners.delete(cb); };

export async function loadFeatures() {
  if (isLan) { state = {}; return; }
  try {
    const row = (await db.list('app_settings', { id: 'features' }))[0];
    state = row?.value || {};
  } catch { state = {}; }   // Tabelle fehlt noch (SQL nicht ausgeführt) → alles an
  if (!loadFeatures.sub) loadFeatures.sub = db.subscribe('app_settings', p => {
    if ((p.new || p.old)?.id !== 'features' && p.eventType !== 'REFRESH') return;
    loadFeatures().then(() => listeners.forEach(cb => { try { cb(); } catch { } }));
  });
}

// Für alle freigeschaltet?
export const isOn = key => isLan || !state || state[key] !== false;
// Darf der aktuelle Nutzer es sehen? (Admins immer)
export const canSee = key => isOn(key) || !!auth.isAdmin;
export const featureState = () => Object.fromEntries(FEATURES.map(f => [f.key, isOn(f.key)]));

export function featureForPath(path) {
  return FEATURES.find(f => f.routes.some(re => re.test(path))) || null;
}

export async function saveFeatures(values) {
  const value = Object.fromEntries(FEATURES.map(f => [f.key, !!values[f.key]]));
  const row = (await db.list('app_settings', { id: 'features' }))[0];
  if (row) await db.update('app_settings', 'features', { value, updated_at: new Date().toISOString() });
  else await db.insert('app_settings', { id: 'features', value, updated_at: new Date().toISOString() });
  state = value; listeners.forEach(cb => { try { cb(); } catch { } });
}

// Menüpunkte für Spieler ausblenden, für Admins abgeschwächt mit Schloss
export function applyNav() {
  if (isLan) return;
  for (const f of FEATURES) for (const n of f.nav || []) {
    document.querySelectorAll(`#mainnav a[data-nav="${n}"]`).forEach(a => {
      const on = isOn(f.key);
      a.classList.toggle('hidden', !on && !auth.isAdmin);
      a.classList.toggle('nav-off', !on && !!auth.isAdmin);
      a.title = !on && auth.isAdmin ? 'Für Spieler noch ausgeschaltet' : '';
    });
  }
}

export function comingSoonHtml(f) {
  return `<div class="card" style="max-width:640px;margin:30px auto;text-align:center">
    <h1>${f.label} – kommt bald</h1>
    <p class="muted">Dieser Bereich ist noch in Vorbereitung und wird bald freigeschaltet.</p>
    <a class="btn primary" href="#/">Zur Startseite</a></div>`;
}
export function adminOffBanner(f) {
  return `<div class="banner" style="background:rgba(242,194,48,.15);border:1px solid rgba(242,194,48,.5);color:var(--text);margin-bottom:12px">
    🔒 <b>${f.label}</b> ist für Spieler noch ausgeschaltet – nur du als Admin siehst das. <a href="#/admin">Freischalten</a></div>`;
}
