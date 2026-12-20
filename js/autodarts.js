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
  const c = t.coords || seg.coords || (isFinite(t.coordsX) && isFinite(t.coordsY) ? { x: t.coordsX, y: t.coordsY } : null);
  const pos = c && isFinite(c.x) && isFinite(c.y) ? { x: +(+c.x).toFixed(4), y: +(+c.y).toFixed(4) } : {};
  if (number === 0) return { s: 0, m: 1, ...pos };
  if (isNaN(mult) || mult < 1 || mult > 3) mult = 1;
  if (number === 25 && mult > 2) mult = 2;
  return { s: number, m: mult, ...pos };
}

// Kennung eines Darts im Board: Feld und Position. Damit erkennen wir eine neue Aufnahme auch dann,
// wenn die Nachricht „Board leer“ dazwischen fehlt (kommt bei Board Manager 2.1 vor).
function dartSig(t) {
  if (!t || typeof t !== 'object') return '?';
  const seg = t.segment && typeof t.segment === 'object' ? t.segment : t;
  const c = t.coords || seg.coords || { x: t.coordsX, y: t.coordsY };
  const name = seg.name ?? t.segmentName ?? '';
  return isFinite(c?.x) && isFinite(c?.y) ? `${name}@${(+c.x).toFixed(3)},${(+c.y).toFixed(3)}` : null;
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
    this.connectLocal();
  }

  // Lokal: direkt zum Board Manager im Heimnetz (ws://IP:3180)
  async connectLocal() {
    const problem = await this.localCheck();
    if (this.closedByUser) return;
    if (problem) { this.onStatus('error', problem); return; }
    try { this.ws = new WebSocket(this.url); }
    catch (e) { this.onStatus('error', this.explain()); return; }
    this.onStatus('connecting', `Verbinde mit ${this.url} …${this.needsLna() ? ' Fragt der Browser nach „Geräte im lokalen Netzwerk“: bitte Zulassen.' : ''}`);
    this.ws.onopen = () => { this.openedAt = Date.now(); this.retry = 0; this.seen = null; this.lastSeq = -1; this.boardId = null; this.lens = {}; try { localStorage.setItem('dartliga:ad-ok', '1'); } catch { } this.onStatus('connected', 'Autodarts verbunden'); };
    this.ws.onerror = () => this.onStatus('error', this.explain());
    this.ws.onclose = () => {
      if (this.closedByUser) return;
      this.onStatus('error', 'Verbindung getrennt – neuer Versuch …');
      clearTimeout(this.t); this.t = setTimeout(() => { if (!this.closedByUser) this.connectLocal(); }, Math.min(10000, 1500 * (++this.retry)));
    };
    this.ws.onmessage = ev => { try { this.handle(JSON.parse(ev.data)); } catch (e) { /* ignorieren */ } };
  }

  get hostName() { return String(this.host || getBoardSettings().host || '').trim(); }
  isLoopback() { return /^(127\.\d+\.\d+\.\d+|localhost|\[?::1\]?)$/i.test(this.hostName); }
  // braucht die Freigabe „Geräte im lokalen Netzwerk“ (https-Seite → Heimnetz)
  needsLna() { return location.protocol === 'https:' && !this.isLoopback(); }

  // Vorab prüfen, was eine lokale Verbindung sicher verhindern würde – mit genauer Anleitung
  async localCheck() {
    if (location.protocol !== 'https:') return null;
    const h = this.hostName;
    const ip = /^(10|127|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+(\.\d+)?$/.test(h) || /^\d+\.\d+\.\d+\.\d+$/.test(h);
    const loop = this.isLoopback();
    const chromium = !!navigator.userAgentData?.brands?.some(b => /Chromium|Google Chrome|Microsoft Edge|Opera|Brave/i.test(b.brand));
    if (!loop && !ip && !/\.local$/i.test(h)) {
      return `Bitte als Adresse die IP-Adresse des Board Managers eintragen (z. B. 192.168.178.40), nicht „${h}“. Nur mit einer IP lässt der Browser die Verbindung von dartpulse.de ins Heimnetz zu.`;
    }
    if (!loop && !chromium) {
      return 'Dieser Browser (z. B. Firefox oder Safari) lässt von einer https-Seite keine Verbindung zum Board Manager im Heimnetz zu. Nimm Chrome oder Edge – oder die Cloud-Brücke, die auch direkt über die Board-Manager-Seite läuft (Board-Check → Cloud-Brücke).';
    }
    const st = await this.lnaPermission(loop);
    if (st === 'denied') {
      return 'Der Browser hat den Zugriff aufs lokale Netzwerk für dartpulse.de gesperrt. So erlaubst du ihn: auf das Symbol links neben der Adresse (dartpulse.de) klicken → Website-Einstellungen → „Lokales Netzwerk“ bzw. „Geräte im lokalen Netzwerk“ auf Zulassen → Seite neu laden.';
    }
    return null;
  }
  async lnaPermission(loop) {
    if (!navigator.permissions?.query) return null;
    for (const name of loop ? ['loopback-network', 'local-network-access'] : ['local-network', 'local-network-access']) {
      try { return (await navigator.permissions.query({ name })).state; } catch { /* Name unbekannt */ }
    }
    return null;
  }

  explain() {
    if (this.needsLna()) {
      return `Keine Verbindung zu ${this.hostName}. Prüfe: Läuft der Board Manager (im Browser http://${this.hostName}:${this.port || getBoardSettings().port} öffnen)? Hast du „Geräte im lokalen Netzwerk“ zugelassen? Sonst: Symbol links neben der Adresse → Website-Einstellungen → „Lokales Netzwerk“ → Zulassen.`;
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
          this.sigs = throws.map(dartSig).slice(0, this.seen);
        } else if (grew && this.seen !== null) this.boardId = b;
      }
    }
    const sigs = throws.map(dartSig);
    if (this.seen === null) {
      // Ausgangslage. Ist die erste Nachricht selbst ein neuer Wurf („Throw detected“/„throwDetected“),
      // gehört der letzte Dart schon dazu – sonst ginge der erste Dart nach dem Verbinden verloren.
      const snapshot = this.openedAt && Date.now() - this.openedAt < 1500;   // Stand direkt nach dem Verbinden
      if (!d.hb && !snapshot && /throw/.test(ev) && !/takeout/.test(ev) && throws.length > 0) { this.seen = throws.length - 1; this.sigs = sigs.slice(0, -1); }
      else { this.seen = throws.length; this.sigs = sigs; return; }
    }
    // Neue Darts bestimmen. Mit Positionen: Vergleich Dart für Dart (sicher, auch wenn Nachrichten fehlen).
    // Ohne Positionen (ältere Formate): wie bisher über die Anzahl.
    const prev = this.sigs || [];
    const withPos = sigs.length > 0 && sigs.every(Boolean) && prev.every(Boolean);
    let from = this.seen;
    if (withPos && prev.length) {
      let same = 0;
      while (same < prev.length && same < sigs.length && sigs[same] === prev[same]) same++;
      if (same < prev.length) {
        if (same === 0) { this.takeout(); from = 0; }     // ganz andere Darts → neue Aufnahme
        else from = Math.max(same, Math.min(prev.length, sigs.length)); // ein Dart wurde nachträglich umgewertet: nicht doppelt zählen
      } else from = prev.length;
    } else if (throws.length < this.seen) { this.takeout(); from = 0; }
    for (let i = from; i < throws.length; i++) {
      // nicht erkannter Dart („failed“): als 0 zählen, damit die Anzahl stimmt – lässt sich korrigieren
      const dart = parseThrow(throws[i]) || { s: 0, m: 1, unsure: true };
      dart.t = Date.now(); this.onDart(dart);
    }
    this.seen = throws.length; this.sigs = sigs;
    if (throws.length === 0 && ev.includes('takeout') && ev.includes('finish')) { this.seen = 0; this.sigs = []; }
  }
  takeout() { this.seen = 0; this.sigs = []; this.onTakeout && this.onTakeout(); }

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
