// Datenschicht: Supabase (online) oder localStorage (Demo-Modus) mit gleicher Schnittstelle.
import { CONFIG } from './config.js';

export const isOnline = !!(CONFIG.supabaseUrl && CONFIG.supabaseAnonKey);
let sb = null;
export const getSupabase = () => sb;

const TABLES = ['profiles', 'seasons', 'season_members', 'leagues', 'league_members', 'tournaments', 'tournament_members',
  'matches', 'proposals', 'messages', 'player_stats', 'training_results', 'training_duels', 'friendships', 'ratings', 'notifications', 'push_subscriptions'];

/* ---------------- lokales Backend ---------------- */
const LS = 'dartliga:';
const bc = ('BroadcastChannel' in window) ? new BroadcastChannel('dartliga') : null;
const localListeners = new Map(); // table -> Set(cb)

function lsRead(t) { try { return JSON.parse(localStorage.getItem(LS + t) || '[]'); } catch { return []; } }
function lsWrite(t, rows) { localStorage.setItem(LS + t, JSON.stringify(rows)); }
function uid() { return (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2)); }
function emitLocal(table, payload, fromRemote = false) {
  (localListeners.get(table) || new Set()).forEach(cb => { try { cb(payload); } catch (e) { console.error(e); } });
  if (!fromRemote && bc) bc.postMessage({ table, payload });
}
if (bc) bc.onmessage = ev => emitLocal(ev.data.table, ev.data.payload, true);

function matches(row, m) { return Object.entries(m).every(([k, v]) => row[k] === v); }

const local = {
  async list(table, m = {}) { return lsRead(table).filter(r => matches(r, m)); },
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
    rows[i] = { ...rows[i], ...patch }; lsWrite(table, rows);
    emitLocal(table, { eventType: 'UPDATE', new: rows[i] });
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
function check({ data, error }) { if (error) throw new Error(error.message); return data; }
const remote = {
  async list(table, m = {}) { return check(await sb.from(table).select('*').match(m).limit(5000)); },
  async get(table, id) { return check(await sb.from(table).select('*').eq('id', id).maybeSingle()); },
  async insert(table, data) {
    const res = check(await sb.from(table).insert(data).select());
    return Array.isArray(data) ? res : res[0];
  },
  async update(table, id, patch) { return check(await sb.from(table).update(patch).eq('id', id).select().single()); },
  async remove(table, m) {
    const crit = typeof m === 'string' ? { id: m } : m;
    check(await sb.from(table).delete().match(crit));
  },
  subscribe(table, cb) {
    const ch = sb.channel(`rt-${table}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table }, p => cb(p))
      .subscribe();
    return () => sb.removeChannel(ch);
  },
};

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
  async signUp(email, password, name) {
    const data = check(await sb.auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: location.href.split('#')[0] } }));
    return data;
  },
  async signOut() {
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
}

export async function initStore() {
  if (isOnline) {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    sb = createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey);
    db = remote;
    const { data } = await sb.auth.getSession();
    await loadOnlineProfile(data.session);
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
  if (name === 'admin_delete_player') { await local.remove('profiles', args.pid); return null; }
  throw new Error('Unbekannte Funktion ' + name);
}
