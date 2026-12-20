// DartPulse Turnier – Offline-Server
// Läuft auf dem Turnier-PC ohne Internet. Liefert die Seite an alle Geräte im WLAN,
// speichert alle Daten in daten/dartpulse-daten.json und verteilt Änderungen sofort (Server-Sent Events).
// Keine Zusatzpakete nötig – nur Node.js.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const VERSION = '1.0';
const ROOT = __dirname;
const APP = fs.existsSync(path.join(ROOT, 'app', 'index.html')) ? path.join(ROOT, 'app') : path.join(ROOT, '..');
const DATA_DIR = process.env.DARTPULSE_DATA || path.join(ROOT, 'daten');
const DATA_FILE = path.join(DATA_DIR, 'dartpulse-daten.json');
const BACKUP_DIR = path.join(DATA_DIR, 'sicherungen');
const START_PORT = +process.env.PORT || 8080;
const BACKUP_EVERY = 10 * 60 * 1000, BACKUP_KEEP = 40;

const TABLES = ['app_settings', 'profiles', 'tournaments', 'tournament_members', 'matches', 'player_stats', 'messages', 'proposals', 'notifications',
  'sanctions', 'visit_snaps', 'bug_reports', 'seasons', 'season_members', 'leagues', 'league_members', 'friendships', 'ratings',
  'training_results', 'training_duels', 'push_subscriptions'];

/* ---------------- Daten ---------------- */
fs.mkdirSync(BACKUP_DIR, { recursive: true });
let store = { meta: {}, tables: {} };
try {
  if (fs.existsSync(DATA_FILE)) store = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
} catch (e) {
  // Datei beschädigt (z. B. Strom weg beim Schreiben): beiseitelegen und aus der neuesten Sicherung laden
  const bad = DATA_FILE.replace(/\.json$/, `-defekt-${Date.now()}.json`);
  try { fs.renameSync(DATA_FILE, bad); } catch { }
  const last = fs.readdirSync(BACKUP_DIR).filter(f => f.endsWith('.json')).sort().pop();
  console.log(`\n  ! Datendatei war beschädigt (${e.message}). Beiseitegelegt als ${path.basename(bad)}.`);
  if (last) { store = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, last), 'utf8')); console.log(`  Geladen aus Sicherung ${last}.`); }
}
store.meta ||= {}; store.tables ||= {};
TABLES.forEach(t => { store.tables[t] ||= []; });
if (!store.meta.pin) store.meta.pin = String(crypto.randomInt(1000, 10000));
if (!store.meta.created) store.meta.created = new Date().toISOString();
const index = new Map(); // table -> Map(id -> row)
const tableOf = t => {
  if (!/^[a-z_]{2,40}$/.test(t)) throw httpError(400, 'Ungültige Tabelle');
  if (!store.tables[t]) store.tables[t] = [];
  if (!index.has(t)) index.set(t, new Map(store.tables[t].map(r => [r.id, r])));
  return t;
};

let saveTimer = null, dirty = false;
function save(now = false) {
  dirty = true;
  if (saveTimer && !now) return;
  const run = () => {
    saveTimer = null; if (!dirty) return; dirty = false;
    const tmp = DATA_FILE + '.tmp';
    try {
      fs.writeFileSync(tmp, JSON.stringify(store));
      fs.renameSync(tmp, DATA_FILE);
    } catch (e) { console.error('  ! Speichern fehlgeschlagen:', e.message); dirty = true; saveTimer = setTimeout(run, 2000); }
  };
  if (now) { clearTimeout(saveTimer); run(); } else saveTimer = setTimeout(run, 400);
}
function backup(reason = 'auto') {
  try {
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    fs.writeFileSync(path.join(BACKUP_DIR, `sicherung-${stamp}-${reason}.json`), JSON.stringify(store));
    const files = fs.readdirSync(BACKUP_DIR).filter(f => f.startsWith('sicherung-')).sort();
    files.slice(0, Math.max(0, files.length - BACKUP_KEEP)).forEach(f => fs.unlinkSync(path.join(BACKUP_DIR, f)));
  } catch (e) { console.error('  ! Sicherung fehlgeschlagen:', e.message); }
}
let lastBackupHash = '';
setInterval(() => {
  const h = crypto.createHash('md5').update(JSON.stringify(store.tables)).digest('hex');
  if (h !== lastBackupHash) { lastBackupHash = h; backup(); }
}, BACKUP_EVERY);

const uid = () => crypto.randomUUID();
const matchCrit = (row, crit) => Object.entries(crit).every(([k, v]) => row[k] === v);

/* ---------------- Echtzeit (Server-Sent Events) ---------------- */
const clients = new Set();
let seq = 0;
function broadcast(ev) {
  ev.seq = ++seq;
  const msg = `data: ${JSON.stringify(ev)}\n\n`;
  for (const res of clients) { try { res.write(msg); } catch { clients.delete(res); } }
}
setInterval(() => { for (const res of clients) { try { res.write(': ping\n\n'); } catch { clients.delete(res); } } }, 15000);

/* ---------------- Autodarts: der PC verbindet sich mit allen Boards ---------------- */
// Die Tablets verbinden sich nicht selbst mit Autodarts: Der Server hält je Board eine Verbindung
// zum Board Manager und reicht Würfe und Status per Server-Sent Events weiter.
const boardConns = new Map(); // "host:port" -> { ws, status, text, last, retry, timer, wanted }
const scanned = new Map();    // beim Suchen gefundene Boards: "host:port" -> { host, port, until }
const globalBoards = () => (store.tables.app_settings || []).find(r => r.id === 'boards')?.value || [];
const boardsOf = t => Array.isArray(t.boards) && t.boards.length ? t.boards : globalBoards().length ? globalBoards() : [{ nr: 1, name: 'Board 1' }];
function wantedBoards() {
  const out = new Map();
  for (const b of globalBoards()) if (b && b.host) out.set(`${b.host}:${+b.port || 3180}`, { host: b.host, port: +b.port || 3180 });
  for (const [key, b] of scanned) if (b.until > Date.now()) out.set(key, b); else scanned.delete(key);
  for (const t of store.tables.tournaments || []) {
    if (t.status === 'done' || !Array.isArray(t.boards)) continue;
    for (const b of t.boards) if (b && b.host) out.set(`${b.host}:${+b.port || 3180}`, { host: b.host, port: +b.port || 3180 });
  }
  return out;
}
function boardStatus(key, status, text) {
  const c = boardConns.get(key); if (!c) return;
  if (c.status === status && c.text === text) return;
  c.status = status; c.text = text;
  broadcast({ board: key, status, text });
}
function connectBoard(key, { host, port }) {
  if (typeof WebSocket === 'undefined') { console.error('  ! Diese Node.js-Version kann keine WebSocket-Verbindungen. Bitte Node.js 22 oder neuer installieren.'); return; }
  const c = boardConns.get(key) || { status: 'connecting', text: 'Verbinde …', last: null, retry: 0, wanted: true };
  boardConns.set(key, c);
  let ws;
  try { ws = new WebSocket(`ws://${host}:${port}/api/events`); } catch (e) { boardStatus(key, 'error', `Autodarts ${host} nicht erreichbar`); return retryBoard(key, host, port); }
  c.ws = ws;
  boardStatus(key, 'connecting', `Verbinde mit Autodarts ${host} …`);
  ws.onopen = () => { c.retry = 0; boardStatus(key, 'connected', 'Autodarts verbunden (über den Turnier-PC)'); console.log(`  Autodarts verbunden: ${key}`); };
  ws.onmessage = ev => {
    let msg; try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8')); } catch { return; }
    const d = msg && typeof msg.data === 'object' && msg.data ? msg.data : msg;
    if (!d || (!Array.isArray(d.throws) && !d.event && !d.status)) return;   // nur Würfe und Ereignisse weitergeben
    if (Array.isArray(d.throws)) c.last = msg;
    broadcast({ board: key, msg });
  };
  ws.onerror = () => {};
  ws.onclose = () => {
    if (c.ws !== ws) return;
    c.ws = null;
    if (!c.wanted) return;
    boardStatus(key, 'error', `Keine Verbindung zu Autodarts ${host} – neuer Versuch …`);
    retryBoard(key, host, port);
  };
}
function retryBoard(key, host, port) {
  const c = boardConns.get(key); if (!c || !c.wanted) return;
  clearTimeout(c.timer);
  c.timer = setTimeout(() => connectBoard(key, { host, port }), Math.min(10000, 1500 * (++c.retry)));
}
function syncBoards() {
  const want = wantedBoards();
  for (const [key, b] of want) if (!boardConns.has(key)) connectBoard(key, b);
  for (const [key, c] of boardConns) if (!want.has(key)) {
    c.wanted = false; clearTimeout(c.timer); try { c.ws?.close(); } catch { } boardConns.delete(key);
  }
}

/* ---------------- Boards automatisch belegen ---------------- */
// Wird ein Board frei, ruft der Server das nächste passende Spiel auf. Vor Ort drückt man nur noch „Spiel starten“.
let fillTimer = null;
const scheduleFill = () => { clearTimeout(fillTimer); fillTimer = setTimeout(autoFill, 400); };
function autoFill() {
  const matches = store.tables.matches || [], idx = tableOf('matches') && index.get('matches');
  for (const t of store.tables.tournaments || []) {
    if (t.status !== 'running' || t.auto_boards === false) continue;
    const boards = boardsOf(t);
    const ms = matches.filter(m => m.tournament_id === t.id);
    const busy = new Set(ms.filter(m => m.board && m.status !== 'done').flatMap(m => [m.p1, m.p2]));
    const queue = ms.filter(m => m.p1 && m.p2 && m.status !== 'done' && !m.board && !m.bye)
      .sort((a, b) => (a.stage !== 'group') - (b.stage !== 'group') || (a.stage === 'ko3') - (b.stage === 'ko3') || (a.round || 0) - (b.round || 0) || (a.group_no || 0) - (b.group_no || 0) || (a.slot || 0) - (b.slot || 0));
    for (const b of boards) {
      if (ms.some(m => m.board === b.nr && m.status !== 'done')) continue;
      const next = queue.find(m => !m.board && !busy.has(m.p1) && !busy.has(m.p2));
      if (!next) break;
      const row = idx.get(next.id), old = { ...row };
      row.board = b.nr; row.called_at = new Date().toISOString();
      busy.add(next.p1); busy.add(next.p2);
      broadcast({ table: 'matches', eventType: 'UPDATE', new: row, old, keys: ['board', 'called_at'] });
      save();
    }
  }
}
function afterWrite(table) {
  if (['tournaments', 'matches', 'profiles', 'tournament_members'].includes(table)) scheduleOnline();
  if (table === 'tournaments' || table === 'app_settings') syncBoards();
  if (table === 'tournaments' || table === 'matches') scheduleFill();
}

/* ---------------- Boards im Netzwerk suchen ---------------- */
// Probiert im eigenen Netz (x.x.x.1–254) Port 3180 und prüft, ob dort ein Autodarts Board Manager antwortet.
const net = require('net');
function tcpOpen(host, port, ms = 700) {
  return new Promise(res => {
    const sock = net.connect({ host, port }); let done = false;
    const end = ok => { if (done) return; done = true; sock.destroy(); res(ok); };
    sock.setTimeout(ms, () => end(false)); sock.once('connect', () => end(true)); sock.once('error', () => end(false));
  });
}
function isAutodarts(host, port, ms = 2500) {
  if (typeof WebSocket === 'undefined') return Promise.resolve(true);
  return new Promise(res => {
    let ws, done = false;
    const end = ok => { if (done) return; done = true; try { ws.close(); } catch { } res(ok); };
    try { ws = new WebSocket(`ws://${host}:${port}/api/events`); } catch { return res(false); }
    ws.onopen = () => end(true); ws.onerror = () => end(false); setTimeout(() => end(false), ms);
  });
}
let scanning = null;
async function scanNetwork(port = 3180) {
  if (scanning) return scanning;
  scanning = (async () => {
    const hosts = new Set(['127.0.0.1']);
    for (const a of lanAddresses()) { const base = a.address.split('.').slice(0, 3).join('.'); for (let i = 1; i < 255; i++) hosts.add(`${base}.${i}`); }
    const list = [...hosts], open = [];
    let k = 0;
    await Promise.all(Array.from({ length: 64 }, async () => { while (k < list.length) { const h = list[k++]; if (await tcpOpen(h, port)) open.push(h); } }));
    const found = [];
    for (const h of open) if (await isAutodarts(h, port)) found.push({ host: h, port });
    // Der eigene PC taucht unter 127.0.0.1 und seiner LAN-Adresse auf – nur einmal zeigen
    const mine = new Set(lanAddresses().map(a => a.address));
    const out = found.filter(f => !(f.host === '127.0.0.1' && found.some(g => g.port === f.port && mine.has(g.host))));
    for (const f of out) scanned.set(`${f.host}:${f.port}`, { ...f, until: Date.now() + 60 * 60e3 });
    syncBoards();
    return out;
  })();
  try { return await scanning; } finally { scanning = null; }
}

/* ---------------- Tablets: wer ist gerade verbunden ---------------- */
const tablets = new Map(); // Board-Nr -> { at, name }
const TABLET_TTL = 25000;
function tabletHello(nr, name) {
  const was = tablets.get(nr), online = was && Date.now() - was.at < TABLET_TTL;
  tablets.set(nr, { at: Date.now(), name: String(name || '').slice(0, 60) });
  if (!online) broadcast({ tablets: tabletStatus() });
}
const tabletStatus = () => Object.fromEntries([...tablets].map(([nr, t]) => [nr, { online: Date.now() - t.at < TABLET_TTL, at: t.at, name: t.name }]));
setInterval(() => {
  let changed = false;
  for (const [, t] of tablets) { const on = Date.now() - t.at < TABLET_TTL; if (t.on !== on) { t.on = on; changed = true; } }
  if (changed) broadcast({ tablets: tabletStatus() });
}, 5000);

/* ---------------- Live ins Internet (DartPulse online) ---------------- */
// Hat der Turnier-PC Internet (z. B. Handy per USB), schickt er den Turnierstand alle paar Sekunden an
// DartPulse online. Fällt das Internet weg, läuft das Turnier offline weiter und holt später alles nach.
function onlineConfig() {
  let src = ''; try { src = fs.readFileSync(path.join(APP, 'js', 'config.js'), 'utf8'); } catch { }
  const pick = k => (src.match(new RegExp(`${k}\\s*:\\s*['"]([^'"]*)['"]`)) || [])[1] || '';
  return { url: process.env.DARTPULSE_ONLINE_URL || pick('supabaseUrl'), key: process.env.DARTPULSE_ONLINE_KEY || pick('supabaseAnonKey'),
    site: process.env.DARTPULSE_SITE_URL || pick('siteUrl') || 'https://dartpulse.de/' };
}
const onlineState = { lastOk: null, lastError: null, eventId: store.meta.online?.eventId || null, sending: false };
let onlineTimer = null, onlineDirty = true, lastPush = 0;
function liveTournament() {
  const ts = store.tables.tournaments || [], want = store.meta.online?.tournamentId;
  return ts.find(t => t.id === want) || ts.find(t => t.status === 'running') || [...ts].filter(t => t.status === 'signup').sort((a, b) => (a.date || '').localeCompare(b.date || ''))[0]
    || [...ts].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))[0] || null;
}
function snapshot() {
  const t = liveTournament(); if (!t) return null;
  const ms = (store.tables.matches || []).filter(m => m.tournament_id === t.id);
  const members = (store.tables.tournament_members || []).filter(x => x.tournament_id === t.id).map(x => x.player_id);
  const ids = new Set([...members, ...ms.flatMap(m => [m.p1, m.p2]).filter(Boolean)]);
  const players = {}; for (const p of store.tables.profiles || []) if (ids.has(p.id)) players[p.id] = p.name;
  const boards = (Array.isArray(t.boards) && t.boards.length ? t.boards : globalBoards()).map(b => ({ nr: b.nr, name: b.name }));
  return { v: 1, sent_at: new Date().toISOString(),
    tournament: { id: t.id, name: t.name, date: t.date, start_time: t.start_time, mode: t.mode, status: t.status, winner: t.winner, rules: t.rules, group_size: t.group_size, advance: t.advance, game_mode: t.game_mode, boards },
    members, players,
    matches: ms.map(m => ({ id: m.id, stage: m.stage, group_no: m.group_no, round: m.round, slot: m.slot, p1: m.p1, p2: m.p2, legs1: m.legs1, legs2: m.legs2,
      winner: m.winner, status: m.status, board: m.board, bye: m.bye, game_mode: m.game_mode, finished_at: m.finished_at, live_state: m.status === 'live' ? m.live_state : null })),
  };
}
// Sicherheit: Senden darf nur ein gekoppelter PC. Er hat einen geheimen Schlüssel, der den PC nie verlässt;
// online liegt nur dessen Prüfsumme. Gekoppelt wird mit einem kurzen Code, den der freigegebene Verein
// auf dartpulse.de bestätigt – angemeldet mit seinem Konto. Der Code allein nützt niemandem.
if (store.meta.online?.code) { delete store.meta.online.code; store.meta.online.enabled = false; }   // alter Live-Code: abgeschafft
const sha256 = t => crypto.createHash('sha256').update(String(t), 'utf8').digest('hex');
async function onlineRpc(name, body) {
  const cfg = onlineConfig();
  if (!cfg.url || !cfg.key) throw new Error('Keine Online-Adresse in js/config.js');
  if (typeof fetch !== 'function') throw new Error('Node.js zu alt (fetch fehlt)');
  let r;
  try {
    r = await fetch(`${cfg.url.replace(/\/$/, '')}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.key },
      body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  } catch (e) { const err = new Error('Kein Internet – bitte Internet für diesen PC einschalten'); err.offline = true; throw err; }
  const txt = await r.text();
  if (!r.ok) { let m = txt; try { m = JSON.parse(txt).message || txt; } catch { } throw new Error(String(m).slice(0, 200)); }
  return txt ? JSON.parse(txt) : null;
}
const isPaired = () => !!(store.meta.online?.paired && store.meta.online?.secret);
function scheduleOnline() {
  onlineDirty = true;
  if (!store.meta.online?.enabled || !isPaired() || onlineTimer) return;
  const wait = Math.max(500, 3000 - (Date.now() - lastPush));
  onlineTimer = setTimeout(pushOnline, wait);
}
async function pushOnline() {
  onlineTimer = null;
  const o = store.meta.online;
  if (!o?.enabled || !isPaired()) return;
  const data = snapshot(); if (!data) { onlineState.lastError = 'Noch kein Turnier zum Übertragen'; return; }
  onlineDirty = false; onlineState.sending = true; lastPush = Date.now();
  try {
    const id = await onlineRpc('offline_push_device', { p_secret: o.secret, p_data: data });
    if (id && id !== onlineState.eventId) { onlineState.eventId = id; store.meta.online.eventId = id; save(); }
    onlineState.lastOk = Date.now(); onlineState.lastError = null;
  } catch (e) {
    if (/nicht \(mehr\) verbunden|nicht verbunden/i.test(e.message)) {
      // Kopplung online entfernt (vom Verein oder weil die Freigabe beendet wurde): nicht weiter versuchen
      Object.assign(store.meta.online, { paired: false, enabled: false }); save();
      onlineState.lastError = 'Dieser PC ist nicht mehr verbunden – bitte neu koppeln';
    } else {
      onlineDirty = true;
      onlineState.lastError = e.offline ? 'Kein Internet – neuer Versuch …' : e.message;
    }
  } finally { onlineState.sending = false; }
  broadcast({ online: onlineStatus() });
  if (onlineDirty && isPaired() && store.meta.online.enabled) { clearTimeout(onlineTimer); onlineTimer = setTimeout(pushOnline, onlineState.lastError ? 10000 : 1000); }
}
setInterval(() => { if (store.meta.online?.enabled && isPaired() && Date.now() - lastPush > 60000) scheduleOnline(); }, 15000);   // Lebenszeichen

// Koppeln: Code holen, dann warten, bis er auf dartpulse.de bestätigt ist
let pairTimer = null;
async function startPairing() {
  store.meta.online ||= {};
  if (!store.meta.online.secret) store.meta.online.secret = crypto.randomBytes(32).toString('hex');
  const label = `Turnier-PC ${os.hostname()}`.slice(0, 80);
  const r = await onlineRpc('offline_pair_start', { p_secret_hash: sha256(store.meta.online.secret), p_label: label });
  store.meta.online.pair = { code: r.code, expires: Date.parse(r.expires_at) || Date.now() + 10 * 60e3 };
  save(); onlineState.lastError = null; pollPairing();
}
function pollPairing() {
  clearTimeout(pairTimer);
  const o = store.meta.online, pr = o?.pair;
  if (!pr) return;
  if (Date.now() > pr.expires) { o.pair = null; save(); broadcast({ online: onlineStatus() }); return; }
  pairTimer = setTimeout(async () => {
    try {
      const r = await onlineRpc('offline_device_check', { p_secret: o.secret });
      if (r?.paired) {
        Object.assign(o, { paired: true, pair: null, eventId: r.event_id, enabled: true });
        onlineState.eventId = r.event_id; onlineState.lastError = null; save();
        broadcast({ online: onlineStatus() });
        lastPush = 0; return pushOnline();
      }
    } catch { }
    pollPairing();
  }, 3000);
}
if (store.meta.online?.pair) pollPairing();
function onlineStatus() {
  const o = store.meta.online || {}, cfg = onlineConfig(), site = cfg.site.replace(/\/?$/, '/');
  const pr = o.pair && Date.now() < o.pair.expires ? o.pair : null;
  return { configured: !!(cfg.url && cfg.key), enabled: !!o.enabled && isPaired(), paired: isPaired(),
    pairCode: pr?.code || null, pairExpires: pr?.expires || null, pairUrl: pr ? `${site}#/offline-modus?koppeln=${encodeURIComponent(pr.code)}` : null,
    lastOk: onlineState.lastOk, lastError: onlineState.lastError, eventId: onlineState.eventId,
    publicUrl: onlineState.eventId && isPaired() ? `${site}#/turnier-live/${onlineState.eventId}` : null,
    tournament: liveTournament()?.name || null };
}

/* ---------------- HTTP ---------------- */
function httpError(code, msg) { const e = new Error(msg); e.code = code; return e; }
const isLocal = req => { const a = req.socket.remoteAddress || ''; return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1'; };
const canWrite = req => isLocal(req) || req.headers['x-pin'] === store.meta.pin;
function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req, limit = 50 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(httpError(413, 'Zu groß')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(httpError(400, 'Ungültiges JSON')); } });
    req.on('error', reject);
  });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.jpg': 'image/jpeg',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf' };

function serveStatic(req, res, urlPath) {
  let p = decodeURIComponent(urlPath.split('?')[0]);
  if (p === '/') p = '/index.html';
  if (p === '/js/config.js') return serveConfig(res);
  if (p === '/sw.js') return send(res, 200, "self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.registration.unregister()));", MIME['.js']);
  const file = path.normalize(path.join(APP, p));
  if (!file.startsWith(APP) || /[\\/](supabase|tools|offline|\.git)[\\/]/.test(file.slice(APP.length))) return send(res, 404, 'Nicht gefunden', 'text/plain');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Nicht gefunden', 'text/plain; charset=utf-8');
    let body = buf;
    // Schriften aus dem Internet weglassen: Offline nimmt der Browser Windows-Schriften
    if (p === '/index.html') body = buf.toString('utf8').replace(/<link[^>]+fonts\.(googleapis|gstatic)\.com[^>]*>\s*/g, '');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(body);
  });
}
function serveConfig(res) {
  let src = '';
  try { src = fs.readFileSync(path.join(APP, 'js', 'config.js'), 'utf8'); } catch { src = 'export const CONFIG = {};'; }
  src += `\n// Offline-Turnier: keine Verbindung ins Internet\nCONFIG.offline = true; CONFIG.supabaseUrl = ''; CONFIG.supabaseAnonKey = ''; CONFIG.vapidPublicKey = ''; CONFIG.aiReferee = false;\nCONFIG.siteName = 'DartPulse Turnier';\n`;
  send(res, 200, src, MIME['.js']);
}

async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const method = req.method;
  if (parts[1] === 'info') return send(res, 200, { app: 'DartPulse Turnier', version: VERSION, local: isLocal(req), write: canWrite(req), addresses: lanAddresses(), port: PORT, started: STARTED });
  if (parts[1] === 'login' && method === 'POST') {
    const { pin } = await readBody(req);
    if (String(pin) !== store.meta.pin) { await new Promise(r => setTimeout(r, 800)); throw httpError(403, 'Falsche PIN'); }
    return send(res, 200, { ok: true, pin: store.meta.pin });
  }
  if (parts[1] === 'pin' && isLocal(req)) return send(res, 200, { pin: store.meta.pin });
  if (parts[1] === 'events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(`retry: 2000\ndata: ${JSON.stringify({ hello: true, seq })}\n\n`);
    clients.add(res); req.on('close', () => clients.delete(res));
    return;
  }
  if (parts[1] === 'data' && method === 'GET') return send(res, 200, { seq, tables: store.tables });
  if (parts[1] === 'boards' && method === 'GET') return send(res, 200, [...boardConns].map(([key, c]) => ({ key, status: c.status, text: c.text, last: c.last })));
  if (parts[1] === 'online' && method === 'GET') return send(res, 200, onlineStatus());
  if (parts[1] === 'online' && method === 'POST') {
    if (!canWrite(req)) throw httpError(403, 'Nur mit PIN der Turnierleitung');
    const bb = await readBody(req);
    store.meta.online ||= {};
    if (bb.action === 'pair') await startPairing();
    if (bb.action === 'cancelPair') { store.meta.online.pair = null; clearTimeout(pairTimer); }
    if (bb.action === 'unpair') {   // Verbindung trennen: neuer Schlüssel, der alte ist damit wertlos
      Object.assign(store.meta.online, { secret: crypto.randomBytes(32).toString('hex'), paired: false, enabled: false, eventId: null, pair: null });
      onlineState.eventId = null; onlineState.lastOk = null; clearTimeout(pairTimer);
    }
    if (typeof bb.enabled === 'boolean') store.meta.online.enabled = bb.enabled && isPaired();
    if ('tournamentId' in bb) store.meta.online.tournamentId = bb.tournamentId || null;
    save(); onlineState.lastError = null;
    if (store.meta.online.enabled) { clearTimeout(onlineTimer); onlineTimer = null; lastPush = 0; await pushOnline(); }
    return send(res, 200, onlineStatus());
  }
  if (parts[1] === 'status' && method === 'GET') return send(res, 200, { boards: [...boardConns].map(([key, c]) => ({ key, status: c.status, text: c.text })), tablets: tabletStatus() });
  if (parts[1] === 'hello' && method === 'POST') { const b = await readBody(req); if (+b.nr > 0) tabletHello(+b.nr, b.name); return send(res, 200, { ok: true }); }
  if (parts[1] === 'probe' && method === 'POST') {
    if (!canWrite(req)) throw httpError(403, 'Nur mit PIN der Turnierleitung');
    const bb = await readBody(req), host = String(bb.host || '').trim(), port = +bb.port || 3180;
    if (!/^[\w.-]{1,100}$/.test(host)) throw httpError(400, 'Ungültige Adresse');
    const ok = await tcpOpen(host, port, 1500) && await isAutodarts(host, port);
    if (ok) { scanned.set(`${host}:${port}`, { host, port, until: Date.now() + 60 * 60e3 }); syncBoards(); }
    return send(res, 200, { ok, host, port });
  }
  if (parts[1] === 'scan' && method === 'POST') {
    if (!canWrite(req)) throw httpError(403, 'Nur mit PIN der Turnierleitung');
    return send(res, 200, { found: await scanNetwork(+(await readBody(req)).port || 3180) });
  }
  if (parts[1] === 'export' && method === 'GET') {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="dartpulse-turnier-${stamp}.json"` });
    return res.end(JSON.stringify({ app: 'dartpulse', version: 1, offline: true, created_at: new Date().toISOString(), tables: store.tables }));
  }
  if (!canWrite(req) && method !== 'GET') throw httpError(403, 'Nur mit PIN der Turnierleitung');
  if (parts[1] === 'import' && method === 'POST') {
    const b = await readBody(req);
    if (!b || typeof b.tables !== 'object') throw httpError(400, 'Keine gültige Sicherung');
    backup('vor-import');
    store.tables = {}; TABLES.forEach(t => { store.tables[t] = Array.isArray(b.tables[t]) ? b.tables[t] : []; });
    Object.keys(b.tables).forEach(t => { if (/^[a-z_]{2,40}$/.test(t) && Array.isArray(b.tables[t])) store.tables[t] = b.tables[t]; });
    index.clear(); save(true); broadcast({ reload: true }); syncBoards();
    return send(res, 200, { ok: true });
  }
  if (parts[1] === 'reset' && method === 'POST') {
    backup('vor-loeschen');
    const keepPlayers = (await readBody(req)).keepPlayers;
    const prof = store.tables.profiles;
    store.tables = {}; TABLES.forEach(t => { store.tables[t] = []; });
    if (keepPlayers) store.tables.profiles = prof;
    index.clear(); save(true); broadcast({ reload: true });
    return send(res, 200, { ok: true });
  }
  if (parts[1] === 't' && parts[2]) {
    const t = tableOf(parts[2]), idx = index.get(t), rows = store.tables[t];
    if (method === 'GET') return send(res, 200, rows);
    if (method === 'POST' && parts[3] === 'delete') {
      const crit = (await readBody(req)).match || {};
      if (!Object.keys(crit).length) throw httpError(400, 'Löschen ohne Bedingung ist nicht erlaubt');
      const gone = rows.filter(r => matchCrit(r, crit));
      store.tables[t] = rows.filter(r => !matchCrit(r, crit)); gone.forEach(r => idx.delete(r.id));
      save(); gone.forEach(r => broadcast({ table: t, eventType: 'DELETE', old: r })); afterWrite(t);
      return send(res, 200, gone);
    }
    if (method === 'POST') {
      const b = await readBody(req), list = Array.isArray(b.rows) ? b.rows : [b.rows];
      const out = [];
      for (const r of list) {
        if (!r || typeof r !== 'object') continue;
        const row = { id: uid(), created_at: new Date().toISOString(), ...r };
        if (idx.has(row.id)) throw httpError(409, 'Eintrag gibt es schon');
        rows.push(row); idx.set(row.id, row); out.push(row);
      }
      save(); out.forEach(r => broadcast({ table: t, eventType: 'INSERT', new: r })); afterWrite(t);
      return send(res, 200, out);
    }
    if (method === 'PATCH' && parts[3]) {
      const id = decodeURIComponent(parts[3]), row = idx.get(id);
      if (!row) throw httpError(404, 'Nicht gefunden');
      const patch = await readBody(req), old = { ...row };
      delete patch.id; Object.assign(row, patch);
      save(); broadcast({ table: t, eventType: 'UPDATE', new: row, old, keys: Object.keys(patch) });
      if (!(t === 'matches' && Object.keys(patch).every(k => k === 'live_state' || k === 'updated_at'))) afterWrite(t);
      else scheduleOnline();   // Live-Spielstand: nur ins Internet, höchstens alle 3 Sekunden
      return send(res, 200, row);
    }
  }
  throw httpError(404, 'Unbekannte Anfrage');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') throw httpError(405, 'Nicht erlaubt');
    serveStatic(req, res, url.pathname);
  } catch (e) {
    if (!res.headersSent) send(res, e.code && e.code >= 400 && e.code < 600 ? e.code : 500, { error: e.message });
    if (!e.code) console.error(e);
  }
});
server.keepAliveTimeout = 65000;

function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) for (const a of list || []) {
    if (a.family === 'IPv4' && !a.internal && !/^169\.254\./.test(a.address)) out.push({ name, address: a.address });
  }
  return out;
}

let PORT = START_PORT; const STARTED = new Date().toISOString();
function listen() {
  server.once('error', e => {
    if (e.code === 'EADDRINUSE' && PORT < START_PORT + 10) { PORT++; listen(); }
    else { console.error('\n  ! Server konnte nicht starten:', e.message); process.exit(1); }
  });
  server.listen(PORT, '0.0.0.0', () => {
    const addrs = lanAddresses();
    console.log('\n  ==============================================');
    console.log('   DartPulse Turnier läuft (ohne Internet)');
    console.log('  ==============================================\n');
    console.log(`   Auf diesem PC:      http://localhost:${PORT}`);
    if (addrs.length) addrs.forEach(a => console.log(`   Tablets im WLAN:    http://${a.address}:${PORT}    (${a.name})`));
    else console.log('   Kein Netzwerk gefunden – Tablets können sich erst verbinden, wenn der PC im WLAN ist.');
    console.log(`\n   PIN der Turnierleitung für die Tablets:  ${store.meta.pin}`);
    console.log(`\n   Daten:  ${DATA_FILE}`);
    console.log('   Dieses Fenster offen lassen. Beenden mit Strg+C.\n');
    if (process.argv.includes('--open')) {
      const u = `http://localhost:${PORT}`;
      const cmd = process.platform === 'win32' ? `start "" "${u}"` : process.platform === 'darwin' ? `open "${u}"` : `xdg-open "${u}"`;
      require('child_process').exec(cmd);
    }
  });
}
listen();
save(true);
syncBoards();
setTimeout(autoFill, 1500);
setTimeout(scheduleOnline, 2000);

function shutdown() { console.log('\n  Speichere und beende …'); save(true); backup('beendet'); process.exit(0); }
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
process.on('uncaughtException', e => { console.error('  ! Fehler:', e); save(true); });
