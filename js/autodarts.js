import { CONFIG } from './config.js';
// Anbindung an den lokalen Autodarts Board Manager (bzw. Autodarts Desktop).
// Der Board Manager sendet über ws://<host>:3180/api/events Status-Nachrichten
// mit der Liste der aktuell im Board steckenden Darts ("throws").
// Wir merken uns, wie viele Darts schon verarbeitet wurden, und melden neue Darts
// sowie das Herausziehen (Takeout).
// Getestet gegen die bekannten Nachrichtenformen von Board Manager 2.0 und 2.1.

const KEY = 'dartliga:autodarts';

export function getBoardSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { }
  s = { host: '127.0.0.1', port: 3180, autoConnect: true, takeoutMiss: true, mode: 'local', ...s };
  if (!s.code) { s.code = Math.random().toString(36).slice(2, 8).toUpperCase(); localStorage.setItem(KEY, JSON.stringify(s)); }
  return s;
}
export function saveBoardSettings(s) { localStorage.setItem(KEY, JSON.stringify(s)); }

// Einen Wurf aus einer Board-Manager-Nachricht in {s, m} übersetzen
export function parseThrow(t) {
  if (!t || typeof t !== 'object') return null;
  const seg = t.segment && typeof t.segment === 'object' ? t.segment : t;
  const name = String(seg.name ?? t.segmentName ?? seg.segmentName ?? '').trim();
  let number = Number(seg.number ?? t.segmentNumber ?? seg.segmentNumber ?? NaN);
  let mult = Number(seg.multiplier ?? t.multiplier ?? NaN);
  const bed = String(seg.bed ?? t.bed ?? '').toLowerCase();

  // aus dem Namen ableiten, falls Felder fehlen (z. B. "T20", "D16", "S5", "25", "Bull", "Miss")
  const n = name.toUpperCase();
  if (isNaN(number) || isNaN(mult)) {
    let m;
    if (/^M|MISS|OUTSIDE/.test(n)) { number = 0; mult = 1; }
    else if (n === 'BULL' || n === 'DB' || n === 'D25' || n === '50') { number = 25; mult = 2; }
    else if (n === '25' || n === 'SB' || n === 'S25' || n === 'OUTER BULL') { number = 25; mult = 1; }
    else if ((m = n.match(/^([SDT])(\d{1,2})$/))) { number = +m[2]; mult = { S: 1, D: 2, T: 3 }[m[1]]; }
    else if ((m = n.match(/^(\d{1,2})$/))) { number = +m[1]; mult = 1; }
  }
  if (bed.includes('outside') || bed.includes('miss')) { number = 0; mult = 1; }
  if (number === 50) { number = 25; mult = 2; }
  if (isNaN(number) || number < 0 || number > 25 || (number > 20 && number !== 25)) return null;
  const c = t.coords || seg.coords || null;
  const pos = c && isFinite(c.x) && isFinite(c.y) ? { x: +(+c.x).toFixed(4), y: +(+c.y).toFixed(4) } : {};
  if (number === 0) return { s: 0, m: 1, ...pos };
  if (isNaN(mult) || mult < 1 || mult > 3) mult = 1;
  if (number === 25 && mult > 2) mult = 2;
  return { s: number, m: mult, ...pos };
}

export class AutodartsBoard {
  constructor({ onDart, onTakeout, onStatus, host, port }) {
    this.host = host; this.port = port;
    this.onDart = onDart; this.onTakeout = onTakeout; this.onStatus = onStatus || (() => {});
    this.ws = null; this.seen = null; this.closedByUser = false; this.retry = 0;
    this.lastSeq = -1; this.lastMsg = 0; this.hbBridge = false; this.stale = false;
  }
  get url() { const s = getBoardSettings(); return `ws://${this.host || s.host}:${this.port || s.port}/api/events`; }

  connect() {
    if (this.host && CONFIG.offline) return this.connectRelay();   // Offline-Turnier: der Turnier-PC hält die Verbindung
    if (!this.host && getBoardSettings().mode === 'own') return this.connectOwn();
    if (!this.host && ['cloud', 'scolia'].includes(getBoardSettings().mode)) return this.connectCloud();
    this.closedByUser = false;
    try { this.ws = new WebSocket(this.url); }
    catch (e) { this.onStatus('error', this.explain(e)); return; }
    this.onStatus('connecting', `Verbinde mit ${this.url} …`);
    this.ws.onopen = () => { this.retry = 0; this.seen = null; this.lastSeq = -1; this.boardId = null; this.lens = {}; try { localStorage.setItem('dartliga:ad-ok', '1'); } catch { } this.onStatus('connected', 'Autodarts verbunden'); };
    this.ws.onerror = () => this.onStatus('error', this.explain());
    this.ws.onclose = () => {
      if (this.closedByUser) return;
      this.onStatus('error', 'Verbindung getrennt – neuer Versuch …');
      clearTimeout(this.t); this.t = setTimeout(() => this.connect(), Math.min(10000, 1500 * (++this.retry)));
    };
    this.ws.onmessage = ev => { try { this.handle(JSON.parse(ev.data)); } catch (e) { /* ignorieren */ } };
  }

  explain() {
    if (location.protocol === 'https:' && !/^(127\.0\.0\.1|localhost)$/.test(this.host || getBoardSettings().host)) {
      return 'Keine Verbindung. Die Seite läuft über https, der Board Manager über ws:// im Heimnetz – der Browser blockt das ggf. (siehe Einstellungen → Hilfe).';
    }
    return 'Keine Verbindung zum Board Manager. Läuft er, und stimmen IP und Port?';
  }

  handle(msg) {
    // mögliche Formen: {type:'state', data:{throws:[…]}}  |  {throws:[…]}  |  {data:{…}}
    const d = msg?.data && typeof msg.data === 'object' ? msg.data : msg;
    // Brücke ab v2: fortlaufende Nummer – verspätete/doppelte Nachrichten verwerfen.
    // (Kommt eine ältere Nachricht nach einer neueren an, sähe das sonst wie „Darts gezogen“ aus.)
    if (d && Number.isFinite(d.seq)) {
      if (d.boot && d.boot !== this.boot) { this.boot = d.boot; this.lastSeq = -1; }   // Autodarts-Tab neu geladen
      if (d.seq <= this.lastSeq) return;
      this.lastSeq = d.seq;
    }
    const ev = String(d?.event || d?.status || '').toLowerCase();
    if (!d || !Array.isArray(d.throws)) {
      if (ev.includes('takeout') && ev.includes('finish')) this.takeout();
      return;
    }
    const throws = d.throws;
    // Mehrere Boards (z. B. Autodarts-Lobby mit Gegner-Board): auf das eigene Board festlegen –
    // das erste, auf dem ein neuer Dart landet. Solange nur ein Board auftaucht, ändert sich nichts.
    const b = d.board || '';
    if (b) {
      this.lens = this.lens || {};
      const prev = this.lens[b]; this.lens[b] = throws.length;
      if (this.boardId && b !== this.boardId) return;
      if (!this.boardId) {
        const isThrow = /throw/.test(ev) && !/takeout/.test(ev);
        const grew = !d.hb && throws.length > 0 && throws.length > (prev !== undefined ? prev : isThrow ? throws.length - 1 : throws.length);
        if (Object.keys(this.lens).length > 1) {
          if (!grew) return;
          this.boardId = b; this.seen = prev !== undefined && prev < throws.length ? prev : Math.max(0, throws.length - 1);
        } else if (grew && this.seen !== null) this.boardId = b;
      }
    }
    if (this.seen === null) {
      // Ausgangslage. Ist die erste Nachricht selbst ein neuer Wurf („Throw detected“),
      // gehört der letzte Dart schon dazu – sonst ginge der erste Dart nach dem Verbinden verloren.
      if (!d.hb && /throw/.test(ev) && !/takeout/.test(ev) && throws.length > 0) this.seen = throws.length - 1;
      else { this.seen = throws.length; return; }
    }
    if (throws.length < this.seen) this.takeout();
    for (let i = this.seen; i < throws.length; i++) {
      const dart = parseThrow(throws[i]);
      if (dart) { dart.t = Date.now(); this.onDart(dart); }
    }
    this.seen = throws.length;
    if (throws.length === 0 && ev.includes('takeout') && ev.includes('finish')) this.seen = 0;
  }
  takeout() { this.seen = 0; this.onTakeout && this.onTakeout(); }

  // Offline-Turnier: Würfe kommen vom Turnier-PC, der mit dem Board Manager verbunden ist
  async connectRelay() {
    this.closedByUser = false;
    const { lanBoards } = await import('./store.js');
    if (this.closedByUser) return;
    this.onStatus('connecting', 'Warte auf den Turnier-PC …');
    this.relayOff = lanBoards.subscribe(`${this.host}:${+this.port || 3180}`, ev => {
      if (this.closedByUser) return;
      if (ev.status) this.onStatus(ev.status, ev.text);
      if (ev.msg) this.handle(ev.msg);
    });
  }

  // Cloud-Brücke: Ein Browser-Skript auf play.autodarts.io schickt die Board-Daten über Supabase Realtime
  async connectCloud() {
    const { getSupabase, isOnline } = await import('./store.js');
    if (!isOnline) { this.onStatus('error', 'Die Cloud-Brücke braucht die Online-Version (Supabase).'); return; }
    const code = getBoardSettings().code;
    const src = getBoardSettings().mode === 'scolia' ? 'Scolia' : 'Autodarts';
    this.onStatus('connecting', 'Verbinde mit der Cloud-Brücke …');
    // eigener Code plus früher auf diesem Gerät benutzte Codes (falls dort noch ein älteres Skript läuft)
    const codes = [...new Set([code, ...(getBoardSettings().extra || [])])].slice(0, 3);
    const onState = ({ payload }) => {
      this.lastMsg = Date.now();
      if ((payload?.v || 0) >= 2) this.hbBridge = true;
      if (!this.gotCloud || this.stale) { this.gotCloud = true; this.stale = false; try { localStorage.setItem('dartliga:ad-ok', '1'); } catch { } this.onStatus('connected', `${src} (Brücke) verbunden`); }
      this.handle(payload);
    };
    this.clouds = codes.map((c, i) => getSupabase().channel(`ad-${c}`, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'state' }, onState)
      .subscribe(st => {
        if (i) return;
        if (st === 'SUBSCRIBED' && !this.gotCloud) this.onStatus('connected', `Cloud-Brücke bereit (Code ${code}) – warte auf den ${src}-Tab`);
        if ((st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') && !this.closedByUser) this.onStatus('connecting', 'Verbindung zur Cloud-Brücke wird wiederhergestellt …');
      }));
    // Neue Brücke (v2) meldet sich alle 15 s. Bleibt sie stumm, ist der Autodarts-Tab zu oder schläft.
    clearInterval(this.watch);
    this.watch = setInterval(() => {
      if (!this.hbBridge || this.stale || !this.lastMsg) return;
      if (Date.now() - this.lastMsg > 150000) {   // Chrome bremst Hintergrund-Tabs auf ~1×/Minute
        this.stale = true;
        this.onStatus('error', `Keine Daten vom ${src}-Tab. Ist play.autodarts.io noch offen? Tab nicht schließen und nicht schlafen lassen (Chrome: Einstellungen → Leistung → „Diese Websites immer aktiv lassen“).`);
      }
    }, 5000);
  }

  // Eigenes Zählsystem mit Webcams
  async connectOwn() {
    this.closedByUser = false;
    const { OwnScorer } = await import('./ownscore.js');
    if (this.closedByUser) return;
    this.own = new OwnScorer({ onDart: d => this.onDart && this.onDart(d), onTakeout: () => this.onTakeout && this.onTakeout(), onStatus: (s, t) => this.onStatus(s, t) });
    await this.own.start();
  }

  disconnect() {
    if (this.own) { this.own.stop(); this.own = null; }
    if (this.relayOff) { this.relayOff(); this.relayOff = null; }
    clearInterval(this.watch);
    if (this.clouds) { const cs = this.clouds; import('./store.js').then(({ getSupabase }) => cs.forEach(c => getSupabase()?.removeChannel(c))); this.clouds = null; this.gotCloud = false; }
    this.closedByUser = true; clearTimeout(this.t); if (this.ws) this.ws.close(); this.ws = null; this.onStatus('off', 'nicht verbunden'); }
}
