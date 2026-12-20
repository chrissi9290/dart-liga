// Datenschicht: Supabase (online) oder localStorage (Demo-Modus) mit gleicher Schnittstelle.
import { CONFIG } from './config.js';

export const isLan = !!CONFIG.offline;          // Offline-Turnier: Daten liegen auf dem Turnier-PC im WLAN
export const isOnline = !isLan && !!(CONFIG.supabaseUrl && CONFIG.supabaseAnonKey);
let sb = null;
export const getSupabase = () => sb;

const TABLES = ['app_settings', 'bug_reports', 'visit_snaps', 'sanctions', 'profiles', 'seasons', 'season_members', 'leagues', 'league_members', 'tournaments', 'tournament_members',
  'matches', 'proposals', 'messages', 'player_stats', 'training_results', 'training_duels', 'friendships', 'ratings', 'notifications', 'push_subscriptions', 'newsletters', 'polls', 'poll_votes', 'league_messages', 'certificates', 'offline_requests', 'offline_devices'];

/* ---------------- lokales Backend ---------------- */
const LS = 'dartliga:';
const bc = ('BroadcastChannel' in window) ? new BroadcastChannel('dartliga') : null;
const localListeners = new Map(); // table -> Set(cb)

function lsRead(t) { try { return JSON.parse(localStorage.getItem(LS + t) || '[]'); } catch { return []; } }
function lsWrite(t, rows) { localStorage.setItem(LS + t, JSON.stringify(rows)); }
function uid() { return (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2)); }
function emitLocal(table, payload, fromRemote = false) {
  if (table === 'matches' && payload.eventType === 'UPDATE' && payload.old) payload.liveOnly = Object.keys(payload.new).every(k => k === 'live_state' || JSON.stringify(payload.new[k]) === JSON.stringify(payload.old[k]));
  (localListeners.get(table) || new Set()).forEach(cb => { try { cb(payload); } catch (e) { console.error(e); } });
  if (!fromRemote && bc) bc.postMessage({ table, payload });
}
if (bc) bc.onmessage = ev => emitLocal(ev.data.table, ev.data.payload, true);

function matches(row, m) { return Object.entries(m).every(([k, v]) => row[k] === v); }

const local = {
  async list(table, m = {}) { return lsRead(table).filter(r => matches(r, m)); },
  async fresh(table) { return lsRead(table); },
  async freshOne(table, id) { return lsRead(table).find(r => r.id === id) || null; },
  invalidateAll() { },
  async get(table, id) { return lsRead(table).find(r => r.id === id) || null; },
  async insert(table, data) {
    const rows = lsRead(table);
    const arr = (Array.isArray(data) ? data : [data]).map(r => ({ id: uid(), created_at: new Date().toISOString(), ...r }));
    rows.push(...arr); lsWrite(table, rows);
    arr.forEach(r => emitLocal(table, { eventType: 'INSERT', new: r }));
    return Array.isArray(data) ? arr : arr[0];
  },
  async update(table, id, patch) {
    const rows = lsRead(table); const i = rows.findIndex(r => r.id === id);
    if (i < 0) throw new Error('Nicht gefunden');
    const old = rows[i];
    rows[i] = { ...rows[i], ...patch }; lsWrite(table, rows);
    emitLocal(table, { eventType: 'UPDATE', new: rows[i], old });
    return rows[i];
  },
  async remove(table, m) {
    const crit = typeof m === 'string' ? { id: m } : m;
    const rows = lsRead(table); const keep = [], gone = [];
    rows.forEach(r => (matches(r, crit) ? gone : keep).push(r));
    lsWrite(table, keep);
    gone.forEach(r => emitLocal(table, { eventType: 'DELETE', old: r }));
  },
  subscribe(table, cb) {
    if (!localListeners.has(table)) localListeners.set(table, new Set());
    localListeners.get(table).add(cb);
    return () => localListeners.get(table).delete(cb);
  },
};

/* ---------------- Supabase-Backend ---------------- */
// Schnell: Häufig gebrauchte Tabellen werden einmal komplett geladen (seitenweise, auch über 1000 Zeilen)
// und danach per Realtime aktuell gehalten. Pro Tabelle gibt es nur noch EINE Realtime-Verbindung.
function check({ data, error }) { if (error) throw new Error(error.message); return data; }
const CACHED = new Set(['profiles', 'seasons', 'season_members', 'leagues', 'league_members', 'tournaments', 'tournament_members',
  'matches', 'proposals', 'player_stats', 'training_results', 'friendships', 'ratings', 'sanctions']);
const cache = new Map();   // table -> { rows: Map, ready: Promise }
const chans = new Map();   // table -> { ch, subs: Set }
const PAGE = 1000;

async function fetchAll(table, m = {}) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const rows = check(await sb.from(table).select('*').match(m).range(from, from + PAGE - 1));
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}
function ensureCache(table) {
  let c = cache.get(table);
  if (!c) {
    c = { rows: new Map(), ready: null };
    cache.set(table, c);
    channel(table); // Änderungen ab jetzt mitschreiben
    c.ready = fetchAll(table).then(rows => { rows.forEach(r => { if (!c.rows.has(r.id)) c.rows.set(r.id, r); }); return c; })
      .catch(e => { cache.delete(table); throw e; });
  }
  return c.ready;
}
const LIVE_KEYS = new Set(['live_state', 'updated_at']);
function applyChange(table, p) {
  const c = cache.get(table);
  if (p.eventType === 'DELETE') { c?.rows.delete(p.old?.id); return; }
  const row = p.new; if (!row?.id) return;
  if (table === 'matches' && p.eventType === 'UPDATE') {
    const old = c?.rows.get(row.id);
    if (old) p.liveOnly = Object.keys(row).every(k => LIVE_KEYS.has(k) || JSON.stringify(row[k]) === JSON.stringify(old[k]));
  }
  c?.rows.set(row.id, { ...(c.rows.get(row.id) || {}), ...row });
}
function channel(table) {
  let e = chans.get(table);
  if (e) return e;
  e = { subs: new Set(), ch: null };
  chans.set(table, e);
  e.ch = sb.channel(`rt-${table}`)
    .on('postgres_changes', { event: '*', schema: 'public', table }, p => {
      applyChange(table, p);
      e.subs.forEach(cb => { try { cb(p); } catch (err) { console.error(err); } });
    })
    .subscribe(status => {
      // Verbindung war weg: Zwischenspeicher verwerfen, damit nichts veraltet angezeigt wird
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') invalidate(table);
    });
  return e;
}
function invalidate(table) {
  if (!cache.has(table)) return;
  cache.delete(table);
  chans.get(table)?.subs.forEach(cb => { try { cb({ eventType: 'REFRESH' }); } catch { } });
}
// Nach längerer Pause (Handy gesperrt, Tab im Hintergrund) neu laden
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (isOnline && hiddenAt && Date.now() - hiddenAt > 60e3) [...cache.keys()].forEach(invalidate);
});
const filterRows = (rows, m) => { const e = Object.entries(m); return rows.filter(r => e.every(([k, v]) => r[k] === v)); };
const remember = (table, row) => { const c = cache.get(table); if (c && row?.id) c.rows.set(row.id, row); return row; };

const remote = {
  async list(table, m = {}) {
    if (CACHED.has(table)) return filterRows([...(await ensureCache(table)).rows.values()], m);
    return fetchAll(table, m);
  },
  async get(table, id) {
    if (CACHED.has(table) && cache.has(table)) { const c = await ensureCache(table); if (c.rows.has(id)) return c.rows.get(id); }
    return remember(table, check(await sb.from(table).select('*').eq('id', id).maybeSingle()));
  },
  async insert(table, data) {
    const res = check(await sb.from(table).insert(data).select());
    res.forEach(r => remember(table, r));
    return Array.isArray(data) ? res : res[0];
  },
  async update(table, id, patch) { return remember(table, check(await sb.from(table).update(patch).eq('id', id).select().single())); },
  async remove(table, m) {
    const crit = typeof m === 'string' ? { id: m } : m;
    check(await sb.from(table).delete().match(crit));
    const c = cache.get(table); if (c) filterRows([...c.rows.values()], crit).forEach(r => c.rows.delete(r.id));
  },
  subscribe(table, cb) {
    const e = channel(table);
    e.subs.add(cb);
    return () => e.subs.delete(cb);
  },
  // für Datensicherung und Admin: an der Zwischenablage vorbei frisch laden
  async fresh(table) { return fetchAll(table); },
  async freshOne(table, id) { const { data, error } = await sb.from(table).select('*').eq('id', id).maybeSingle(); if (error) throw error; return data; },
  // Beim Seitenwechsel: alles neu laden (die Echtzeit-Verbindungen bleiben bestehen)
  invalidateAll() { cache.clear(); },
};

/* ---------------- Offline-Turnier: Turnier-PC im WLAN ---------------- */
// Alle Tabellen liegen im Speicher und werden per Server-Sent Events aktuell gehalten.
const LANPIN = 'dartpulse:pin';
const lanCache = new Map();          // table -> Map(id -> row)
const lanListeners = new Map();      // table -> Set(cb)
const lanStatusListeners = new Set();
let lanReady = null, lanSource = null, lanConnected = false, lanSeenHello = false;
export const lanState = { connected: false };
export const onLanStatus = cb => { lanStatusListeners.add(cb); return () => lanStatusListeners.delete(cb); };
const setLanStatus = ok => { if (lanState.connected === ok) return; lanState.connected = ok; lanStatusListeners.forEach(cb => { try { cb(ok); } catch { } }); };

async function lanFetch(url, opts = {}) {
  let r;
  try {
    r = await fetch(url, { ...opts, cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-Pin': localStorage.getItem(LANPIN) || '', ...(opts.headers || {}) } });
  } catch { setLanStatus(false); throw new Error('Keine Verbindung zum Turnier-PC – läuft der Server, und ist dieses Gerät im selben WLAN?'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Fehler ${r.status}`);
  return j;
}
const lanTable = t => { if (!lanCache.has(t)) lanCache.set(t, new Map()); return lanCache.get(t); };
function lanLoad(force = false) {
  if (force) lanReady = null;
  return lanReady ||= lanFetch('/api/data').then(d => {
    lanCache.clear();
    for (const [t, rows] of Object.entries(d.tables || {})) lanCache.set(t, new Map(rows.map(r => [r.id, r])));
  }).catch(e => { lanReady = null; throw e; });
}
function lanEmit(table, p) { (lanListeners.get(table) || new Set()).forEach(cb => { try { cb(p); } catch (e) { console.error(e); } }); }
function lanApply(ev) {
  const c = lanTable(ev.table);
  if (ev.eventType === 'DELETE') c.delete(ev.old?.id);
  else if (ev.new?.id) c.set(ev.new.id, ev.new);
  const p = { eventType: ev.eventType, new: ev.new, old: ev.old };
  if (ev.table === 'matches' && ev.eventType === 'UPDATE') p.liveOnly = (ev.keys || []).length > 0 && ev.keys.every(k => k === 'live_state' || k === 'updated_at');
  lanEmit(ev.table, p);
}
function lanConnect() {
  if (lanSource) return;
  lanSource = new EventSource('/api/events');
  lanSource.onmessage = async e => {
    let ev; try { ev = JSON.parse(e.data); } catch { return; }
    if (ev.reload) { location.reload(); return; }
    if (ev.tablets) { tabletListeners.forEach(cb => { try { cb(ev.tablets); } catch { } }); return; }
    if (ev.online) { onlineListeners.forEach(cb => { try { cb(ev.online); } catch { } }); return; }
    if (ev.board) { (boardListeners.get(ev.board) || new Set()).forEach(cb => { try { cb(ev); } catch (err) { console.error(err); } }); return; }
    if (ev.hello) {
      setLanStatus(true);
      // nach einer Unterbrechung: alles neu holen, Ansichten neu zeichnen
      if (lanSeenHello) { await lanLoad(true).catch(() => {}); [...lanListeners.keys()].forEach(t => lanEmit(t, { eventType: 'REFRESH' })); }
      lanSeenHello = true; return;
    }
    lanApply(ev);
  };
  lanSource.onerror = () => setLanStatus(false);
}
const lan = {
  async list(table, m = {}) { await lanLoad(); return filterRows([...lanTable(table).values()], m); },
  async fresh(table) { return lanFetch(`/api/t/${table}`); },
  async freshOne(table, id) { await lanLoad(); return lanTable(table).get(id) || null; },
  invalidateAll() { },
  async get(table, id) { await lanLoad(); return lanTable(table).get(id) || null; },
  async insert(table, data) {
    const rows = await lanFetch(`/api/t/${table}`, { method: 'POST', body: JSON.stringify({ rows: Array.isArray(data) ? data : [data] }) });
    rows.forEach(r => lanTable(table).set(r.id, r));
    return Array.isArray(data) ? rows : rows[0];
  },
  async update(table, id, patch) {
    const row = await lanFetch(`/api/t/${table}/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) });
    lanTable(table).set(row.id, row); return row;
  },
  async remove(table, m) {
    const crit = typeof m === 'string' ? { id: m } : m;
    const gone = await lanFetch(`/api/t/${table}/delete`, { method: 'POST', body: JSON.stringify({ match: crit }) });
    gone.forEach(r => lanTable(table).delete(r.id));
  },
  subscribe(table, cb) {
    if (!lanListeners.has(table)) lanListeners.set(table, new Set());
    lanListeners.get(table).add(cb);
    return () => lanListeners.get(table).delete(cb);
  },
};
export const lanApi = {
  info: () => lanFetch('/api/info'),
  async login(pin) { await lanFetch('/api/login', { method: 'POST', body: JSON.stringify({ pin }) }); localStorage.setItem(LANPIN, String(pin)); auth._set(LAN_ADMIN()); },
  logout() { localStorage.removeItem(LANPIN); auth._set(null); },
  pin: () => lanFetch('/api/pin').then(r => r.pin),
  storedPin: () => localStorage.getItem(LANPIN),
  scan: () => lanFetch('/api/scan', { method: 'POST', body: '{}' }).then(r => r.found),
  probe: (host, port) => lanFetch('/api/probe', { method: 'POST', body: JSON.stringify({ host, port }) }),
  status: () => lanFetch('/api/status'),
  online: () => lanFetch('/api/online'),
  setOnline: body => lanFetch('/api/online', { method: 'POST', body: JSON.stringify(body) }),
  hello: (nr, name) => lanFetch('/api/hello', { method: 'POST', body: JSON.stringify({ nr, name }) }).catch(() => {}),
  reset: keepPlayers => lanFetch('/api/reset', { method: 'POST', body: JSON.stringify({ keepPlayers }) }),
  import: data => lanFetch('/api/import', { method: 'POST', body: JSON.stringify(data) }),
};
// Autodarts über den Turnier-PC: Würfe je Board ("host:port") kommen per Server-Sent Events
const boardListeners = new Map();
const tabletListeners = new Set();
export const onTablets = cb => { tabletListeners.add(cb); return () => tabletListeners.delete(cb); };
const onlineListeners = new Set();
export const onOnlineStatus = cb => { onlineListeners.add(cb); return () => onlineListeners.delete(cb); };
export const lanBoards = {
  subscribe(key, cb) {
    if (!boardListeners.has(key)) boardListeners.set(key, new Set());
    boardListeners.get(key).add(cb);
    lanConnect();
    // aktuellen Stand holen: Status und letzte Würfe (damit schon steckende Darts nicht doppelt zählen)
    lanFetch('/api/boards').then(list => {
      const b = list.find(x => x.key === key);
      if (!b) cb({ board: key, status: 'error', text: 'Der Turnier-PC kennt dieses Board noch nicht – im Leitstand IP und Port speichern.' });
      else { cb({ board: key, status: b.status, text: b.text }); if (b.last) cb({ board: key, msg: b.last }); }
    }).catch(() => cb({ board: key, status: 'error', text: 'Keine Verbindung zum Turnier-PC' }));
    return () => boardListeners.get(key)?.delete(cb);
  },
};
const LAN_ADMIN = () => ({ id: 'leitung', name: 'Turnierleitung', isAdmin: true });

export let db = local;

/* ---------------- Auth ---------------- */
const authListeners = new Set();
export const auth = {
  user: null,     // { id, name, email?, isAdmin }
  get isAdmin() { return !!this.user?.isAdmin; },
  onChange(cb) { authListeners.add(cb); return () => authListeners.delete(cb); },
  _set(u) { this.user = u; authListeners.forEach(cb => cb(u)); },

  async signIn(email, password) {
    check(await sb.auth.signInWithPassword({ email, password }));
  },
  async resetPassword(email) {
    check(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }));
  },
  async setPassword(password) {
    check(await sb.auth.updateUser({ password }));
  },
  async signUp(email, password, name) {
    const data = check(await sb.auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: location.href.split('#')[0] } }));
    return data;
  },
  async signOut() {
    if (isLan) return lanApi.logout();
    if (isOnline) await sb.auth.signOut(); else { localStorage.removeItem(LS + 'me'); this._set(null); }
  },
  // Demo-Modus: als vorhandener oder neuer Spieler "einloggen"
  async localLogin(nameOrId) {
    let p = await local.get('profiles', nameOrId);
    if (!p) {
      const all = await local.list('profiles');
      p = all.find(x => x.name.toLowerCase() === String(nameOrId).toLowerCase())
        || await local.insert('profiles', { name: String(nameOrId).trim() });
    }
    // Demo-Modus: der erste Spieler wird Admin
    if (!(await local.list('profiles')).some(x => x.is_admin)) p = await local.update('profiles', p.id, { is_admin: true });
    localStorage.setItem(LS + 'me', p.id);
    this._set({ id: p.id, name: p.name, isAdmin: !!p.is_admin });
  },
  async updateName(name) {
    await db.update('profiles', this.user.id, { name });
    this._set({ ...this.user, name });
  },
};

async function loadOnlineProfile(session) {
  if (!session) { auth._set(null); return; }
  const u = session.user;
  let p = await remote.get('profiles', u.id).catch(() => null);
  if (!p) {
    const name = u.user_metadata?.name || u.email.split('@')[0];
    p = await remote.insert('profiles', { id: u.id, name }).catch(() => ({ id: u.id, name }));
  }
  auth._set({ id: u.id, name: p.name, email: u.email, isAdmin: !!p.is_admin });
  syncBridgeCode(u.id);
}

// Brücken-Code fürs Autodarts-Skript: pro Spieler gleich auf allen Geräten (privat gespeichert).
// Ein auf diesem Gerät früher benutzter Code wird weiter mitgehört, damit ein installiertes Skript nicht ausfällt.
export async function syncBridgeCode(uid, newCode) {
  const KEY = 'dartliga:autodarts';
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (newCode) {
      s.code = newCode; s.extra = [];
      localStorage.setItem(KEY, JSON.stringify(s));
      await sb.from('user_settings').upsert({ user_id: uid, bridge_code: newCode, updated_at: new Date().toISOString() });
      return;
    }
    const { data } = await sb.from('user_settings').select('bridge_code').eq('user_id', uid).maybeSingle();
    if (data?.bridge_code) {
      if (s.code && s.code !== data.bridge_code) s.extra = [...new Set([s.code, ...(s.extra || [])])].slice(0, 2);
      s.code = data.bridge_code;
      localStorage.setItem(KEY, JSON.stringify(s));
    } else if (s.code) {
      await sb.from('user_settings').upsert({ user_id: uid, bridge_code: s.code });
    }
  } catch { /* Update 19 noch nicht eingespielt oder offline */ }
}

export async function initStore() {
  if (isLan) {
    db = lan;
    await lanLoad();
    lanConnect();
    const info = await lanFetch('/api/info').catch(() => ({}));
    auth.user = info.write ? LAN_ADMIN() : null;
  } else if (isOnline) {
    // Bibliothek von dartpulse.de selbst (kein fremder Server, Datenschutz) – js/vendor/supabase.js
    if (!window.supabase?.createClient) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = new URL('./vendor/supabase.js', import.meta.url).href; s.onload = ok; s.onerror = () => no(new Error('Supabase-Bibliothek nicht ladbar')); document.head.appendChild(s); });
    const { createClient } = window.supabase;
    const recovery = /type=recovery/.test(location.hash);   // Link aus „Passwort vergessen“-Mail
    sb = createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey);
    db = remote;
    const { data } = await sb.auth.getSession();
    await loadOnlineProfile(data.session);
    if (recovery && data.session) setTimeout(() => { location.hash = '#/passwort-neu'; }, 0);
    sb.auth.onAuthStateChange((_e, session) => {
      if ((session?.user?.id || null) !== (auth.user?.id || null)) loadOnlineProfile(session);
    });
  } else {
    const me = localStorage.getItem(LS + 'me');
    if (me) { const p = await local.get('profiles', me); if (p) auth.user = { id: p.id, name: p.name, isAdmin: !!p.is_admin }; }
  }
  // Spielernamen-Cache aktuell halten
  await refreshPlayers();
  db.subscribe('profiles', () => refreshPlayers());
}

/* ---------------- Spieler-Cache ---------------- */
export const players = new Map();
export async function refreshPlayers() {
  const rows = await db.list('profiles');
  players.clear(); rows.forEach(r => players.set(r.id, r));
  const meRow = auth.user && players.get(auth.user.id);
  if (meRow) auth.user.isAdmin = !!meRow.is_admin;
}
export const pname = id => (id && players.get(id)?.name) || (id ? '?' : 'Freilos');

export function resetLocalData() {
  TABLES.forEach(t => localStorage.removeItem(LS + t));
  localStorage.removeItem(LS + 'me');
}

// Server-Funktionen (Supabase RPC); im Demo-Modus nachgebildet
export async function rpc(name, args) {
  if (isOnline) { const { data, error } = await sb.rpc(name, args); if (error) throw new Error(error.message); return data; }
  if (name === 'admin_delete_player') { await db.remove('profiles', args.pid); return null; }
  if (name === 'newsletter_counts') { const ps = (await db.list('profiles')).filter(p => !p.managed && !p.is_team); return { newsletter: ps.filter(p => p.newsletter).length, all: ps.length }; }
  if (name === 'newsletter_unsubscribe') return false;
  if (name === 'poll_results') { const vs = await db.list('poll_votes', { poll_id: args.p_poll }); const counts = {}; vs.forEach(v => (v.choices || []).forEach(c => { counts[c] = (counts[c] || 0) + 1; })); return { voters: vs.length, counts }; }
  if (name === 'poll_notify') return 0;
  if (name === 'offline_mark_download') return null;
  if (name === 'offline_decide') {
    const st = { approve: 'approved', reject: 'rejected', revoke: 'revoked' }[args.p_action];
    const r = await db.get('offline_requests', args.p_id);
    const event_id = args.p_action === 'approve' ? (r?.event_id || crypto.randomUUID()) : r?.event_id;
    if (args.p_action === 'revoke') for (const d of await db.list('offline_devices', { event_id })) await db.remove('offline_devices', d.id);
    return db.update('offline_requests', args.p_id, { status: st, admin_note: args.p_note || null, decided_at: new Date().toISOString(), event_id });
  }
  if (name === 'offline_pair_confirm') {   // Demo: jeder 8-stellige Code koppelt einen Beispiel-PC
    const c = String(args.p_code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (c.length !== 8) return { error: 'Code unbekannt oder abgelaufen – am Turnier-PC einen neuen Code anzeigen lassen' };
    const r = (await db.list('offline_requests', { user_id: auth.user?.id })).find(x => x.status === 'approved');
    if (!r && !args.p_event) throw new Error('Für dein Konto ist der Offline-Modus nicht freigegeben');
    const event_id = args.p_event || r.event_id;
    await db.insert('offline_devices', { event_id, label: 'Turnier-PC (Demo)', secret_hash: '0'.repeat(64) });
    return { event_id, label: 'Turnier-PC (Demo)' };
  }
  throw new Error('Unbekannte Funktion ' + name);
}
