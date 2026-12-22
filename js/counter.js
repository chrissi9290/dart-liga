// Zählung in DartPulse – mit dem Kamera-Zähler von ArrowMind.
// Online wird immer mit Kamera gezählt:
//   cam       – Handy: dieses Gerät filmt das Board und spielt zugleich (Zähler läuft im Browser)
//   handycam  – Handy: ein anderes Handy filmt (Seite #/handykamera) und meldet die Würfe per Board-Code
//   pi        – 3 Kameras: ArrowMind-Zähler auf einem Raspberry Pi am Board, meldet die Würfe per Board-Code
// Nur im Offline-Turnier (ohne Internet) wird am Tablet per Hand gezählt.
// Die Klasse Counter hat die Schnittstelle, die alle Spielansichten erwarten:
//   new Counter({ onDart, onTakeout, onStatus }).connect() / .disconnect()
// Ein Dart ist { s, m, x?, y? } – s = Feld (0 = daneben, 25 = Bull), m = 1/2/3, x/y normiert (1 = 170 mm, Mitte 0/0).

import { CONFIG } from './config.js';
const KEY = 'dartliga:counter';
const OLD = 'dartliga:autodarts';   // frühere Einstellungen (werden einmalig übernommen und gelöscht)

// Handy-Kamera und Pi-Zähler melden sich im Live-Kanal von ArrowMind (öffentlicher Schlüssel, nur Realtime)
const ARROWMIND = { url: 'https://hlhcbsytlbouzmdwcyse.supabase.co', key: 'sb_publishable_XgzatFR2iwgNXU0OBlhGDw_0rEjWKpu' };

export const MODES = {
  cam: 'Handy – dieses Gerät filmt',
  handycam: 'Handy – ein anderes Handy filmt',
  pi: '3 Kameras am Raspberry Pi',
  autodarts: 'Autodarts-Board (lokal)',
};
// Handeingabe gibt es nur noch im Offline-Turnier
export const handInput = () => !!CONFIG.offline;
// braucht einen Board-Code (Handy-Kamera oder Raspberry Pi)
export const usesCode = mode => mode === 'handycam' || mode === 'pi';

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
  s = { mode: '', autoConnect: true, takeoutMiss: true, arrowcam: '', autodartsIp: '', ...s };
  if (s.mode === 'arrowcam') s.mode = 'pi';          // frühere Einstellung
  if (!MODES[s.mode]) s.mode = '';                    // '' = noch nicht eingerichtet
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
  DT.Auto = DT.Auto || { state: 'aus', info: '', setState(s, t) { this.state = s; this.info = t; }, external() { }, onStatus: null };
  DT.Store.ensure = DT.Store.ensure || arrowmindClient;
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
export async function arrowmindClient() {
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
    e = { users: new Set(), seen: 0, info: null, lastId: '', state: 'verbinde', snaps: {} };
    acChannels.set(code, e);
    e.ch = sb.channel('arrowcam-' + code, { config: { broadcast: { self: false }, private: false } })
      .on('broadcast', { event: 'dart' }, m => {
        const p = m.payload || {}; const id = `${p.t}:${p.n}:${p.m}`;
        if (id === e.lastId) return; e.lastId = id; e.seen = Date.now();
        const d = toDart(p); if (d) for (const u of e.users) u.onDart(d);
      })
      .on('broadcast', { event: 'takeout' }, () => { e.seen = Date.now(); for (const u of e.users) u.onTakeout(); })
      .on('broadcast', { event: 'status' }, m => { e.seen = Date.now(); e.info = m.payload || {}; e.state = e.info.state || 'online'; acNotify(e); })
      .on('broadcast', { event: 'snap' }, m => { const p = m.payload || {}; if (p.jpg) { e.snaps[p.cam || 0] = { jpg: p.jpg, label: p.label || '' }; acNotify(e); } })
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
export const acEntry = code => acChannels.get(code);
export const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// ---------- die Zählquelle fürs Spiel ----------
export class Counter {
  constructor({ onDart, onTakeout, onStatus } = {}) {
    this.onDart = onDart || (() => { }); this.onTakeout = onTakeout || (() => { }); this.onStatus = onStatus || (() => { });
    this.mode = null; this.closed = false;
  }
  async connect() {
    const s = getBoardSettings();
    this.closed = false; this.mode = s.mode;
    if (s.mode === 'cam') return this.connectCam();
    if (s.mode === 'autodarts') return this.connectAutodarts(s.autodartsIp);
    if (usesCode(s.mode)) return this.connectArrowCam(normCode(s.arrowcam));
    this.onStatus('error', 'Noch keine Zählung eingerichtet – unter „Zählung“ Handy oder 3 Kameras wählen.');
  }

  async connectCam() {
    this.onStatus('connecting', 'Kamera-Zähler startet …');
    let C;
    try { C = await loadCam(); } catch (e) { return this.onStatus('error', e.message); }
    if (this.closed) return;
    if (!C.ready()) return this.onStatus('error', 'Die Kamera ist noch nicht eingerichtet. Unter „Zählung“ einmal kalibrieren.');
    clearTimeout(camStopTimer);
    camUsers.add(this);
    C.onEvent = camDispatch;
    if (!C.on) {
      C.err = '';
      const ok = await C.start();
      if (this.closed) return;
      if (!ok) { camUsers.delete(this); return this.onStatus('error', C.err || 'Kamera konnte nicht starten – unter „Zählung“ prüfen.'); }
    }
    this.onStatus('connected', C.cams.length > 1 ? `Kamera-Zähler läuft (${C.cams.length} Kameras)` : 'Kamera-Zähler läuft');
  }

  async connectArrowCam(code) {
    const what = this.mode === 'pi' ? 'Zähler (Raspberry Pi)' : 'Handy-Kamera';
    if (code.length < 6) return this.onStatus('error', `Bitte unter „Zählung“ den Board-Code der ${what === 'Handy-Kamera' ? 'Handy-Kamera' : 'Zähler-Installation'} eintragen.`);
    this.code = code; this.what = what;
    this.onStatus('connecting', `Verbinde mit ${what} ${code} …`);
    try { await acJoin(code, this); } catch (e) { this.onStatus('error', `${what} nicht erreichbar: ${e.message}`); }
  }
  _acStatus(e) {
    if (this.closed) return;
    const w = this.what || 'Zähler';
    if (e.state === 'offline') this.onStatus('error', this.mode === 'pi' ? `${w} ${this.code} antwortet nicht. Ist der Pi eingeschaltet und im WLAN?` : `${w} ${this.code} antwortet nicht. Ist auf dem Kamera-Handy die Seite „Handy als Kamera“ offen?`);
    else if (e.state === 'verbinde') this.onStatus('connecting', `Verbinde mit ${w} ${this.code} …`);
    else if (e.state === 'fehler') this.onStatus('error', `${w} meldet ein Problem: ${e.info?.msg || 'bitte unter „Zählung“ prüfen'}`);
    else if (e.state === 'verdeckt') this.onStatus('connected', `${w}: Board verdeckt`);
    else this.onStatus('connected', `${w} zählt`);
  }

  // Autodarts-Board verbinden (lokal): Nutzer trägt IP seines eigenen Boards ein (Board Manager :3180),
  // WebSocket /api/events meldet Würfe kumulativ je Aufnahme – nur neue Pfeile weitergeben.
  connectAutodarts(ip) {
    ip = String(ip || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:3180$/, '');
    if (!/^[a-zA-Z0-9.-]+$/.test(ip)) return this.onStatus('error', 'Bitte unter „Zählung“ die lokale IP deines Autodarts-Boards eintragen, z. B. 192.168.178.53.');
    this.ip = ip; this.prev = []; this.tries = 0;
    const open = () => {
      if (this.closed) return;
      this.onStatus('connecting', `Verbinde mit Autodarts-Board ${ip}:3180 …`);
      let ws; try { ws = new WebSocket(`ws://${ip}:3180/api/events`); } catch { return fail(); }
      this.ws = ws;
      const to = setTimeout(() => { try { ws.close(); } catch { } }, 8000);
      ws.onopen = () => { clearTimeout(to); this.tries = 0; this.onStatus('connected', `Autodarts-Board ${ip} zählt`); };
      ws.onmessage = e => { try { const m = JSON.parse(e.data); this._adState(m.data || m); } catch { } };
      ws.onerror = () => { };
      ws.onclose = () => { clearTimeout(to); if (!this.closed) fail(); };
    };
    const fail = () => {
      if (this.closed) return;
      this.tries = (this.tries || 0) + 1;
      this.onStatus('error', `Keine Verbindung zu ${ip}:3180 – läuft Autodarts, IP richtig, gleiches Netz? Manche Browser blockieren lokale Verbindungen von HTTPS-Seiten. Neuer Versuch läuft …`);
      this.retry = setTimeout(open, Math.min(30000, 3000 * this.tries));
    };
    open();
  }
  _adState(data) {
    if (!data || this.closed) return;
    const ev = String(data.event || '');
    if (/takeout finished|takeoutFinished/i.test(ev) && !(data.throws && data.throws.length)) { this.prev = []; this.onTakeout(); return; }
    if (!/throw detected|throwDetected/i.test(ev) && data.status !== 'Throw' && data.status !== 'Takeout') return;
    const visit = (data.throws || []).map(t => {
      const seg = t.segment || {}; const n = typeof seg.number === 'number' ? seg.number : t.segmentNumber;
      if (typeof n !== 'number') return null;
      if (n === 0 || seg.bed === 'Outside' || t.bed === 'Outside') return { s: 0, m: 1, t: Date.now() };
      let m = seg.multiplier || t.multiplier || 1; m = n === 25 ? Math.min(2, Math.max(1, m)) : Math.min(3, Math.max(1, m));
      const d = { s: n, m, t: Date.now() };
      const c = t.coords; if (c && isFinite(c.x) && isFinite(c.y)) { d.x = c.x; d.y = c.y; }
      return d;
    }).filter(Boolean);
    if (!visit.length) return;
    const sig = d => d.s + 'x' + d.m;
    const same = this.prev.length <= visit.length && this.prev.every((p, i) => sig(p) === sig(visit[i]));
    const fresh = same ? visit.slice(this.prev.length) : visit.length < this.prev.length ? [] : visit.slice(-1);
    this.prev = visit;
    fresh.forEach(d => this.onDart(d));
  }
  disconnect() {
    this.closed = true;
    clearTimeout(this.retry); if (this.ws) { const w = this.ws; this.ws = null; w.onclose = null; try { w.close(); } catch { } }
    if (this.mode === 'cam') {
      camUsers.delete(this);
      if (!camUsers.size) { clearTimeout(camStopTimer); camStopTimer = setTimeout(() => { if (!camUsers.size) window.DT?.Cam?.stop(); }, 4000); }
    }
    if (usesCode(this.mode) && this.code) acLeave(this.code, this);
  }
}
