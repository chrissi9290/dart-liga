// Zählung in DartPulse – ohne Fremdsysteme.
// Drei Wege, wie Darts ins Spiel kommen:
//   hand      – Eingabe per Hand (Summe der Aufnahme oder Dart für Dart)
//   cam       – ArrowMind-Kamera-Zähler: Handy/Tablet oder bis zu 3 USB-Kameras, läuft komplett im Browser
//   arrowcam  – ArrowCam: eigenes Zählgerät (Raspberry Pi am Board), meldet Würfe per Board-Code
// Die Klasse Counter hat die Schnittstelle, die alle Spielansichten erwarten:
//   new Counter({ onDart, onTakeout, onStatus }).connect() / .disconnect()
// Ein Dart ist { s, m, x?, y? } – s = Feld (0 = daneben, 25 = Bull), m = 1/2/3, x/y normiert (1 = 170 mm, Mitte 0/0).

const KEY = 'dartliga:counter';
const OLD = 'dartliga:autodarts';   // frühere Einstellungen (werden einmalig übernommen und gelöscht)

// ArrowCam-Geräte melden sich im Live-Kanal von ArrowMind (öffentlicher Schlüssel, nur Realtime)
const ARROWMIND = { url: 'https://hlhcbsytlbouzmdwcyse.supabase.co', key: 'sb_publishable_XgzatFR2iwgNXU0OBlhGDw_0rEjWKpu' };

export const MODES = {
  hand: 'Eingabe per Hand',
  cam: 'Kamera-Zähler (Handy, Tablet oder USB-Kameras)',
  arrowcam: 'ArrowCam (Zählgerät am Board)',
};

export function getBoardSettings() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { }
  if (!s) {
    let o = {}; try { o = JSON.parse(localStorage.getItem(OLD) || '{}'); } catch { }
    s = {};
    if (o.snapshots === false) s.snapshots = false;
    if (o.takeoutMiss === false) s.takeoutMiss = false;
    try { localStorage.setItem(KEY, JSON.stringify(s)); localStorage.removeItem(OLD); } catch { }
  }
  s = { mode: 'hand', autoConnect: true, takeoutMiss: true, arrowcam: '', ...s };
  if (!MODES[s.mode]) s.mode = 'hand';
  return s;
}
export function saveBoardSettings(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { } }
export const countMode = () => getBoardSettings().mode;

// ---------- Hilfen ----------
const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const RB = { bull: 6.35, outer: 15.9, tIn: 99, tOut: 107, dIn: 162, dOut: 170 };
function segmentAt(x, y) {
  const r = Math.hypot(x, y);
  if (r <= RB.bull) return { n: 25, m: 2 }; if (r <= RB.outer) return { n: 25, m: 1 }; if (r > RB.dOut) return { n: 0, m: 0 };
  const ang = Math.atan2(y, x) * 180 / Math.PI, k = ((Math.round((90 - ang) / 18) % 20) + 20) % 20, n = ORDER[k];
  if (r >= RB.tIn && r <= RB.tOut) return { n, m: 3 }; if (r >= RB.dIn) return { n, m: 2 };
  return { n, m: 1, b: r > RB.tOut ? 'o' : 'i' };
}
const amName = d => !d || !d.n ? 'Miss' : d.n === 25 ? (d.m === 2 ? 'Bull' : '25') : (['', '', 'D', 'T'][d.m] + d.n);
// ArrowMind-Format {n, m, xy} → DartPulse {s, m, x, y}
function toDart(d) {
  if (!d || typeof d.n !== 'number') return null;
  const out = d.n === 0 || d.m === 0 ? { s: 0, m: 1 } : { s: d.n, m: d.n === 25 ? Math.min(2, d.m || 1) : d.m || 1 };
  const xy = d.xy || d.raw;
  // DartPulse rechnet normiert: 1 = Außenkante Doppelring (170 mm), y nach oben
  if (Array.isArray(xy) && isFinite(xy[0]) && isFinite(xy[1])) { out.x = +xy[0] / 170; out.y = +xy[1] / 170; }
  out.t = Date.now();
  return out;
}

// ---------- ArrowMind-Kamera-Zähler laden ----------
let camLoad = null;
export function loadCam() {
  if (window.DT?.Cam) return Promise.resolve(window.DT.Cam);
  if (camLoad) return camLoad;
  const DT = window.DT = window.DT || {};
  DT.segmentAt = segmentAt;
  DT.nm = amName;
  DT.Store = DT.Store || { isAdmin: true };   // in DartPulse dürfen alle Spieler den Zähler nutzen
  DT.AD = DT.AD || { state: 'aus', info: '', ws: null, timer: null, setState(s, t) { this.state = s; this.info = t; }, external() { }, disconnect() { } };
  camLoad = new Promise((ok, no) => {
    const sc = document.createElement('script');
    sc.src = new URL('./vendor/arrowmind-cam.js', import.meta.url).href;
    sc.onload = () => window.DT.Cam ? ok(window.DT.Cam) : no(new Error('Kamera-Zähler nicht geladen'));
    sc.onerror = () => { camLoad = null; no(new Error('Kamera-Zähler nicht ladbar')); };
    document.head.appendChild(sc);
  });
  return camLoad;
}

// Mehrere Spielansichten nacheinander (Ausbullen → Spiel) teilen sich die laufende Kamera
const camUsers = new Set();
let camStopTimer = null;
function camDispatch(ev) {
  for (const u of camUsers) {
    if (ev.type === 'dart') { const d = toDart(ev.d); if (d) u.onDart(d); }
    else if (ev.type === 'takeout') u.onTakeout();
  }
}

// Kamerabilder des laufenden Zählers (für Bild-in-Bild, Aufnahme-Bilder, Kamera teilen)
export function counterStreams() {
  const C = window.DT?.Cam;
  if (!C?.on) return [];
  return C.cams.map(k => k.stream).filter(Boolean);
}

// ---------- ArrowCam ----------
let amClient = null;
async function arrowmindClient() {
  if (amClient) return amClient;
  if (!window.supabase?.createClient) await new Promise((ok, no) => {
    const sc = document.createElement('script'); sc.src = new URL('./vendor/supabase.js', import.meta.url).href;
    sc.onload = ok; sc.onerror = () => no(new Error('Bibliothek nicht ladbar')); document.head.appendChild(sc);
  });
  amClient = window.supabase.createClient(ARROWMIND.url, ARROWMIND.key, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'dartpulse-arrowcam' } });
  return amClient;
}
const acChannels = new Map();   // code → { ch, users:Set, seen, info, lastId }
function acNotify(entry) { for (const u of entry.users) u._acStatus(entry); }
async function acJoin(code, user) {
  let e = acChannels.get(code);
  if (!e) {
    const sb = await arrowmindClient();
    e = { users: new Set(), seen: 0, info: null, lastId: '', state: 'verbinde' };
    acChannels.set(code, e);
    e.ch = sb.channel('arrowcam-' + code, { config: { broadcast: { self: false }, private: false } })
      .on('broadcast', { event: 'dart' }, m => {
        const p = m.payload || {}; const id = `${p.t}:${p.n}:${p.m}`;
        if (id === e.lastId) return; e.lastId = id; e.seen = Date.now();
        const d = toDart(p); if (d) for (const u of e.users) u.onDart(d);
      })
      .on('broadcast', { event: 'takeout' }, () => { e.seen = Date.now(); for (const u of e.users) u.onTakeout(); })
      .on('broadcast', { event: 'status' }, m => { e.seen = Date.now(); e.info = m.payload || {}; e.state = e.info.state || 'online'; acNotify(e); })
      .subscribe(st => {
        if (st === 'SUBSCRIBED') {
          e.ch.send({ type: 'broadcast', event: 'hello', payload: {} });
          setTimeout(() => { if (!e.seen) { e.state = 'offline'; acNotify(e); } }, 7000);
        } else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') { e.state = 'verbinde'; }
        acNotify(e);
      });
    e.watch = setInterval(() => { if (e.seen && Date.now() - e.seen > 90000 && e.state !== 'offline') { e.state = 'offline'; acNotify(e); e.ch.send({ type: 'broadcast', event: 'hello', payload: {} }); } }, 15000);
  }
  e.users.add(user);
  acNotify(e);
  return e;
}
function acLeave(code, user) {
  const e = acChannels.get(code); if (!e) return;
  e.users.delete(user);
  if (!e.users.size) setTimeout(() => {
    if (e.users.size) return;
    clearInterval(e.watch);
    try { amClient?.removeChannel(e.ch); } catch { }
    acChannels.delete(code);
  }, 3000);
}
// Befehl an das Gerät (kalibrieren, ausrichten, neu einlesen …)
export function arrowcamCmd(code, a, extra = {}) {
  const e = acChannels.get(code); if (!e) return false;
  e.ch.send({ type: 'broadcast', event: 'cmd', payload: { a, ...extra } });
  return true;
}
export const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// ---------- die Zählquelle fürs Spiel ----------
export class Counter {
  constructor({ onDart, onTakeout, onStatus } = {}) {
    this.onDart = onDart || (() => { }); this.onTakeout = onTakeout || (() => { }); this.onStatus = onStatus || (() => { });
    this.mode = null; this.closed = false;
  }
  get manual() { return this.mode === 'hand'; }

  async connect() {
    const s = getBoardSettings();
    this.closed = false; this.mode = s.mode;
    if (s.mode === 'cam') return this.connectCam();
    if (s.mode === 'arrowcam') return this.connectArrowCam(normCode(s.arrowcam));
    this.onStatus('off', 'Eingabe per Hand');
  }

  async connectCam() {
    this.onStatus('connecting', 'Kamera-Zähler startet …');
    let C;
    try { C = await loadCam(); } catch (e) { return this.onStatus('error', e.message); }
    if (this.closed) return;
    if (!C.ready()) return this.onStatus('error', 'Der Kamera-Zähler ist noch nicht eingerichtet. Unter „Zählung“ einmal kalibrieren – oder per Hand eingeben.');
    clearTimeout(camStopTimer);
    camUsers.add(this);
    C.onEvent = camDispatch;
    if (!C.on) {
      C.err = '';
      const ok = await C.start();
      if (this.closed) return;
      if (!ok) { camUsers.delete(this); return this.onStatus('error', C.err || 'Kamera konnte nicht starten – bitte per Hand eingeben.'); }
    }
    this.onStatus('connected', C.cams.length > 1 ? `Kamera-Zähler läuft (${C.cams.length} Kameras)` : 'Kamera-Zähler läuft');
  }

  async connectArrowCam(code) {
    if (code.length < 6) return this.onStatus('error', 'Bitte unter „Zählung“ den Board-Code deiner ArrowCam eintragen.');
    this.code = code;
    this.onStatus('connecting', `Verbinde mit ArrowCam ${code} …`);
    try { await acJoin(code, this); } catch (e) { this.onStatus('error', `ArrowCam nicht erreichbar: ${e.message}`); }
  }
  _acStatus(e) {
    if (this.closed) return;
    if (e.state === 'offline') this.onStatus('error', `ArrowCam ${this.code} antwortet nicht. Ist sie eingeschaltet und im WLAN?`);
    else if (e.state === 'verbinde') this.onStatus('connecting', `Verbinde mit ArrowCam ${this.code} …`);
    else if (e.state === 'fehler') this.onStatus('error', `ArrowCam meldet ein Problem: ${e.info?.msg || 'bitte unter „Zählung“ prüfen'}`);
    else if (e.state === 'verdeckt') this.onStatus('connected', 'ArrowCam: Board verdeckt');
    else this.onStatus('connected', `ArrowCam ${this.code} zählt`);
  }

  disconnect() {
    this.closed = true;
    if (this.mode === 'cam') {
      camUsers.delete(this);
      if (!camUsers.size) { clearTimeout(camStopTimer); camStopTimer = setTimeout(() => { if (!camUsers.size) window.DT?.Cam?.stop(); }, 4000); }
    }
    if (this.mode === 'arrowcam' && this.code) acLeave(this.code, this);
  }
}
