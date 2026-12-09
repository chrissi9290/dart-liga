// Verwarnungen und Sperren
import { db, auth } from './store.js';
import { esc, fmtDateLong } from './ui.js';

export const isActiveBan = s => s.type === 'ban' && !s.lifted_at && (!s.until || new Date(s.until) > new Date());
export const activeBan = (list, pid) => list.filter(s => s.player_id === pid && isActiveBan(s)).sort((a, b) => (b.until || '9') > (a.until || '9') ? 1 : -1)[0] || null;
export const warnings = (list, pid) => list.filter(s => s.player_id === pid && s.type === 'warning' && !s.lifted_at);

// Eigene Sperre (für Hinweise und gesperrte Knöpfe); wird beim Start und bei Änderungen geladen
let myBan = null;
export async function loadMyBan() {
  myBan = null;
  if (!auth.user) return null;
  const list = await db.list('sanctions', { player_id: auth.user.id }).catch(() => []);
  myBan = activeBan(list, auth.user.id);
  return myBan;
}
export const getMyBan = () => myBan;
export const banText = b => `Du bist ${b.until ? `bis ${fmtDateLong(b.until)}` : 'auf unbestimmte Zeit'} gesperrt${b.reason ? `: ${b.reason}` : ''}.`;
export function banGuard() { if (myBan && !auth.isAdmin) throw new Error(banText(myBan) + ' Anmeldungen und neue Spiele sind solange nicht möglich.'); }
export const banBanner = () => myBan ? `<div class="banner ban">⛔ ${esc(banText(myBan))} Fragen dazu bitte an den Admin.</div>` : '';

// Wer fällt auf? Kampflose Niederlagen (nicht erschienen / abgegeben / abgebrochen) der letzten 90 Tage
export function noShowCounts(matches) {
  const since = Date.now() - 90 * 864e5, out = new Map();
  for (const m of matches) {
    const d = m.decision; if (!d?.against || !d.at || new Date(d.at) < since || m.appeal?.status === 'granted') continue;
    out.set(d.against, (out.get(d.against) || 0) + 1);
  }
  return out;
}
