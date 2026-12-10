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

const TABLES = ['profiles', 'tournaments', 'tournament_members', 'matches', 'player_stats', 'messages', 'proposals', 'notifications',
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
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf' };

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
    index.clear(); save(true); broadcast({ reload: true });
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
      save(); gone.forEach(r => broadcast({ table: t, eventType: 'DELETE', old: r }));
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
      save(); out.forEach(r => broadcast({ table: t, eventType: 'INSERT', new: r }));
      return send(res, 200, out);
    }
    if (method === 'PATCH' && parts[3]) {
      const id = decodeURIComponent(parts[3]), row = idx.get(id);
      if (!row) throw httpError(404, 'Nicht gefunden');
      const patch = await readBody(req), old = { ...row };
      delete patch.id; Object.assign(row, patch);
      save(); broadcast({ table: t, eventType: 'UPDATE', new: row, old, keys: Object.keys(patch) });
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

function shutdown() { console.log('\n  Speichere und beende …'); save(true); backup('beendet'); process.exit(0); }
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
process.on('uncaughtException', e => { console.error('  ! Fehler:', e); save(true); });
