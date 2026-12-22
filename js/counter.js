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
  s = { mode: '', autoConnect: true, takeoutMiss: true, arrowcam: '', autodartsIp: '', autodartsWhere: 'other', ...s };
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


// ---------- Autodarts im lokalen Netz suchen ----------
// Prüft zuerst diesen PC (127.0.0.1), dann die gespeicherte IP und danach
// die üblichen Heimnetz-Bereiche. Begrenzt und abbrechbar, damit Handy-Akku
// und Netz geschont werden. token = { cancelled: false } zum Abbrechen.
export function autodartsCandidates(saved = '') {
  const out = [];
  const add = h => { h = String(h || '').trim(); if (h && !out.includes(h)) out.push(h); };
  add('127.0.0.1');
  const sv = String(saved || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:3180$/, '');
  if (/^[a-zA-Z0-9.-]+$/.test(sv)) add(sv);
  const subnets = ['192.168.178', '192.168.2', '192.168.0', '192.168.1', '192.168.188', '10.0.0'];
  const m = sv.match(/^(\d+\.\d+\.\d+)\.\d+$/);
  if (m && !subnets.includes(m[1])) subnets.unshift(m[1]);
  else if (m) { subnets.splice(subnets.indexOf(m[1]), 1); subnets.unshift(m[1]); }
  // Typische DHCP-Adressen zuerst, dann der Rest des Bereichs
  const hosts = [];
  for (let i = 20; i <= 200; i++) hosts.push(i);
  for (let i = 2; i < 20; i++) hosts.push(i);
  for (let i = 201; i <= 254; i++) hosts.push(i);
  for (const sn of subnets) for (const h of hosts) add(`${sn}.${h}`);
  return out;
}
// Zugriff aufs Heimnetz von einer https-Seite: Ein unverschlüsseltes ws:// zu einem ANDEREN Gerät blockiert jeder
// Browser. Erlaubt ist nur fetch mit targetAddressSpace (Chrome/Edge, nach der Frage „Geräte im lokalen Netzwerk“).
// Auf demselben PC (127.0.0.1) geht auch der WebSocket. Firefox und Safari/iPhone erlauben andere Geräte nicht.
export const isLoop = h => /^(127\.|localhost$|\[?::1)/i.test(String(h || ''));
let tasMode = 0;
export async function lfetch(url, opt = {}) {
  const host = url.replace(/^https?:\/\//, '').split(/[:/]/)[0];
  const vals = [isLoop(host) ? 'loopback' : 'local', 'private', null];
  for (let i = tasMode; i < vals.length; i++) {
    try { const o = { ...opt }; if (vals[i]) o.targetAddressSpace = vals[i]; const r = await fetch(url, o); tasMode = i; return r; }
    catch (e) { if (!(e instanceof TypeError) || !/targetAddressSpace|enum|member/i.test(e.message) || i === vals.length - 1) throw e; }
  }
}
export function lanBlockHint() {
  const u = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1);
  const firefox = /Firefox\/|FxiOS/.test(u), safari = /Safari\//.test(u) && !/Chrome|CriOS|Edg|OPR|SamsungBrowser/.test(u);
  if (ios) return 'Auf iPhone und iPad lässt Apple keine Verbindung zu Geräten im Heimnetz zu. Bitte DartPulse am PC (Chrome oder Edge) oder auf einem Android-Gerät mit Chrome öffnen – oder direkt auf dem Gerät, auf dem Autodarts läuft.';
  if (firefox) return 'Firefox lässt keine Verbindung von einer https-Seite zu einem anderen Gerät im Heimnetz zu. Bitte Chrome oder Edge nutzen – oder DartPulse direkt auf dem Gerät öffnen, auf dem Autodarts läuft („auf diesem PC“).';
  if (safari) return 'Safari lässt keine Verbindung zu einem anderen Gerät im Heimnetz zu. Bitte Chrome oder Edge nutzen.';
  return '';
}
async function probeAutodarts(host, token, timeout = 1500) {
  if (token?.cancelled) return false;
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), timeout);
  token?.ctrls?.add(ac);
  try { await lfetch(`http://${host}:3180/api/state`, { mode: 'no-cors', cache: 'no-store', signal: ac.signal }); return true; }
  catch { return false; } finally { clearTimeout(t); token?.ctrls?.delete(ac); }
}
export async function findAutodarts({ saved = '', onProgress, token = { cancelled: false } } = {}) {
  token.ctrls = new Set();
  const list = autodartsCandidates(saved);
  const hint = lanBlockHint();
  if (hint) { token.error = hint; if (await probeAutodarts('127.0.0.1', token)) return '127.0.0.1'; return null; }
  // erste Anfrage mit langer Wartezeit: Chrome fragt „Geräte im lokalen Netzwerk“ – Antwort abwarten
  onProgress && onProgress(0, list.length, 'Freigabe');
  await probeAutodarts(list[1] && !isLoop(list[1]) ? list[1] : '192.168.178.1', token, 15000);
  try { const st = await navigator.permissions.query({ name: 'local-network-access' }); if (st.state === 'denied') { token.error = 'Der Zugriff aufs lokale Netzwerk ist für diese Seite gesperrt. Schloss-Symbol links neben der Adresse → Website-Einstellungen → „Lokales Netzwerk“ auf Zulassen, Seite neu laden.'; return null; } } catch { }
  let idx = 0, checked = 0, found = null;
  const worker = async () => {
    while (!found && !token.cancelled && idx < list.length) {
      const host = list[idx++];
      const ok = await probeAutodarts(host, token);
      checked++;
      if (onProgress && (checked % 8 === 0 || ok)) onProgress(checked, list.length, host);
      if (ok && !token.cancelled) found = host;
    }
  };
  await Promise.all(Array.from({ length: 48 }, worker));
  for (const ac of token.ctrls) { try { ac.abort(); } catch { } }
  token.ctrls.clear();
  return token.cancelled ? null : found;
}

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
    if (s.mode === 'autodarts') return this.connectAutodarts(s.autodartsWhere === 'local' ? '127.0.0.1' : s.autodartsIp);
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
    const connected = () => { this.tries = 0; this.fails = 0; this.onStatus('connected', `Autodarts-Board ${ip} zählt`); };
    // Abfrage /api/state (anderes Gerät, oder Ersatz, wenn der WebSocket auf diesem PC nicht aufgeht)
    const poll = () => {
      clearInterval(this.pollT); this.fails = 0; let on = false;
      const tick = async () => {
        if (this.closed) return clearInterval(this.pollT);
        try {
          const r = await lfetch(`http://${ip}:3180/api/state`, { cache: 'no-store' });
          const j = await r.json(); if (!on) { on = true; connected(); } this.fails = 0;
          const t = j && Array.isArray(j.throws) ? j.throws : [];
          if (!t.length) { if (this.prev.length) { this.prev = []; this.onTakeout(); } return; }
          this._adState({ ...j, status: 'Throw' });
        } catch { if (++this.fails === 5) { clearInterval(this.pollT); fail(); } }
      };
      this.pollT = setInterval(tick, 500); tick();
    };
    const open = () => {
      if (this.closed) return;
      this.onStatus('connecting', `Verbinde mit Autodarts-Board ${ip}:3180 …`);
      if (!isLoop(ip)) {
        const h = lanBlockHint(); if (h) return this.onStatus('error', h);
        return poll();
      }
      let ws; try { ws = new WebSocket(`ws://${ip}:3180/api/events`); } catch { return poll(); }
      this.ws = ws; let opened = false;
      const to = setTimeout(() => { try { ws.close(); } catch { } }, 8000);
      ws.onopen = () => { clearTimeout(to); opened = true; connected(); };
      ws.onmessage = e => { try { const m = JSON.parse(e.data); this._adState(m.data || m); } catch { } };
      ws.onerror = () => { };
      ws.onclose = () => { clearTimeout(to); this.ws = null; if (!this.closed) { if (opened) fail(); else poll(); } };
    };
    const fail = () => {
      if (this.closed) return;
      this.tries = (this.tries || 0) + 1;
      this.onStatus('error', isLoop(ip)
        ? 'Keine Verbindung zu Autodarts auf diesem PC – läuft der Board-Manager hier? Neuer Versuch läuft …'
        : `Keine Verbindung zu ${ip}:3180 – läuft Autodarts dort, gleiches WLAN/Netz? Fragt der Browser nach „Geräte im lokalen Netzwerk“: Zulassen. Schon abgelehnt? Schloss-Symbol → Website-Einstellungen → „Lokales Netzwerk“ auf Zulassen, Seite neu laden. Neuer Versuch läuft …`);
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
    clearTimeout(this.retry); clearInterval(this.pollT); if (this.ws) { const w = this.ws; this.ws = null; w.onclose = null; try { w.close(); } catch { } }
    if (this.mode === 'cam') {
      camUsers.delete(this);
      if (!camUsers.size) { clearTimeout(camStopTimer); camStopTimer = setTimeout(() => { if (!camUsers.size) window.DT?.Cam?.stop(); }, 4000); }
    }
    if (usesCode(this.mode) && this.code) acLeave(this.code, this);
  }
}
