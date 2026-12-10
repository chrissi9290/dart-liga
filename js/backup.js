// Datensicherung: alles als JSON-Datei herunterladen und bei Bedarf wiederherstellen (nur Admin)
import { db, isOnline, getSupabase } from './store.js';

// Reihenfolge so, dass Verweise beim Wiederherstellen schon existieren
export const BACKUP_TABLES = ['profiles', 'seasons', 'leagues', 'tournaments', 'season_members', 'league_members', 'tournament_members',
  'matches', 'proposals', 'messages', 'player_stats', 'training_results', 'training_duels', 'friendships', 'ratings', 'sanctions'];

export async function createBackup(onProgress = () => {}) {
  const tables = {};
  for (const t of BACKUP_TABLES) {
    onProgress(t);
    try { tables[t] = await db.fresh(t); } catch { tables[t] = []; } // Tabelle evtl. noch nicht angelegt
  }
  return { app: 'dartpulse', version: 1, created_at: new Date().toISOString(), online: isOnline, tables };
}

export function downloadJson(obj, name) {
  const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export const backupName = () => `dartpulse-sicherung-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;

export function summarize(b) {
  return BACKUP_TABLES.filter(t => b.tables?.[t]?.length).map(t => `${t}: ${b.tables[t].length}`).join(', ');
}

export function validateBackup(b) {
  if (!b || !['dartpulse', 'steel-circuit', 'oche-arena'].includes(b.app) || typeof b.tables !== 'object') throw new Error('Das ist keine DartPulse-Sicherung');
  return b;
}

// Vorhandene Einträge mit gleicher ID werden überschrieben, fehlende ergänzt. Es wird nichts gelöscht.
export async function restoreBackup(b) {
  validateBackup(b);
  if (isOnline) {
    const { data, error } = await getSupabase().rpc('admin_restore', { payload: { tables: b.tables } });
    if (error) throw new Error(error.message);
    return data;
  }
  const res = {};
  for (const t of BACKUP_TABLES) {
    const rows = b.tables[t]; if (!rows?.length) continue;
    const cur = JSON.parse(localStorage.getItem('dartliga:' + t) || '[]');
    const byId = new Map(cur.map(r => [r.id, r]));
    rows.forEach(r => byId.set(r.id, r));
    localStorage.setItem('dartliga:' + t, JSON.stringify([...byId.values()]));
    res[t] = { ok: rows.length, skipped: 0 };
  }
  return res;
}
