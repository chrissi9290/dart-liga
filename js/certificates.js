// Urkunden für Platz 1–3 (nach Turnier- bzw. Liga-Ende). Erstellt und verschickt werden sie
// von der Edge Function „certificates“; hier: Anzeige, Download und für Admins „erneut senden“.
import { CONFIG } from './config.js';
import { db, auth, isOnline, getSupabase } from './store.js';
import { esc, $, toast, fail, confirmBox } from './ui.js';

const FN = () => `${CONFIG.supabaseUrl}/functions/v1/certificates`;
const MEDAL = ['', '🥇', '🥈', '🥉'];
export const certLink = id => `${FN()}?id=${id}`;

async function callFn(body) {
  const { data } = await getSupabase().auth.getSession();
  const r = await fetch(FN(), { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: CONFIG.supabaseAnonKey, Authorization: `Bearer ${data.session?.access_token || ''}` }, body: JSON.stringify(body) });
  if ((r.headers.get('content-type') || '').includes('pdf')) return r.blob();
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Fehler ${r.status}`);
  return j;
}

// Bereich „Urkunden“ in Turnier- bzw. Liga-Ansicht (nur wenn beendet)
export function certificatesHtml() { return '<div id="certs"></div>'; }
export async function mountCertificates(kind, refId) {
  const el = $('#certs'); if (!el) return;
  if (!CONFIG.supabaseUrl || !isOnline) return;
  let list = [];
  try { list = await db.list('certificates', { kind, ref_id: refId }); } catch { return; }   // Update 17 noch nicht eingespielt
  const me = auth.user?.id;
  // pro Spieler/Team eine Zeile; die eigene Urkunde bevorzugen
  const byPlayer = new Map();
  for (const c of list.sort((a, b) => a.place - b.place)) {
    const cur = byPlayer.get(c.player_id);
    if (!cur || c.recipient === me) byPlayer.set(c.player_id, c);
  }
  const rows = [...byPlayer.values()].sort((a, b) => a.place - b.place);
  if (!rows.length && !auth.isAdmin) return;
  const sentAll = list.length && list.every(c => c.emailed_at);
  el.innerHTML = `<div class="card certs"><div class="row between"><h2 class="mb0">🏅 Urkunden</h2>
      ${auth.isAdmin ? `<button class="btn small ghost" id="certrun">${rows.length ? '✉ Erneut senden' : '✉ Jetzt erstellen & senden'}</button>` : ''}</div>
    ${rows.length ? `<div class="cert-list">${rows.map(c => `<a class="cert-item p${c.place}" href="${certLink(c.id)}" target="_blank" rel="noopener">
        <span class="cert-medal">${MEDAL[c.place]}</span><span class="cert-who"><b>${esc(c.name)}</b><small>${c.place}. Platz${c.recipient === me ? ' · deine Urkunde' : ''}</small></span><span class="cert-dl">PDF ↓</span></a>`).join('')}</div>
      <p class="muted cert-note">${sentAll ? 'Die Urkunden wurden per E-Mail an die Platzierten verschickt.' : auth.isAdmin && list.some(c => c.email_error) ? `Nicht zugestellt: ${list.filter(c => c.email_error).map(c => esc(c.name)).join(', ')}` : 'Die Urkunden werden gerade per E-Mail verschickt.'}</p>`
      : '<p class="muted">Die Urkunden werden nach dem Ende automatisch erstellt und per E-Mail verschickt.</p>'}</div>`;
  const b = $('#certrun', el);
  if (b) b.onclick = async () => {
    if (rows.length && !await confirmBox('Urkunden noch einmal an alle Platzierten senden?')) return;
    b.disabled = true; b.textContent = 'Sende …';
    try { const r = await callFn({ action: 'run', kind, ref_id: refId, force: true }); toast(r.total ? `${r.sent} von ${r.total} Urkunden verschickt` : 'Noch keine Platzierungen vorhanden'); mountCertificates(kind, refId); }
    catch (e) { fail(e); b.disabled = false; b.textContent = '✉ Erneut senden'; }
  };
}

// Admin: Beispiel-Urkunden ansehen
export function mountCertificateAdmin(el) {
  if (!el) return;
  el.innerHTML = `<h2>🏅 Urkunden</h2>
    <p class="muted">Nach dem Ende eines Turniers oder einer Liga bekommen Platz 1–3 automatisch ihre Urkunde als PDF per E-Mail. Hier kannst du dir das Aussehen ansehen.</p>
    <div class="row">${[1, 2, 3].map(p => `<button class="btn small" data-cs="${p}">${MEDAL[p]} ${p}. Platz</button>`).join('')}
      <button class="btn small ghost" data-cs="1" data-kind="league">Beispiel Liga</button></div>`;
  el.querySelectorAll('[data-cs]').forEach(b => b.onclick = async () => {
    if (!CONFIG.supabaseUrl) return toast('Im Demo-Modus nicht verfügbar');
    const w = window.open('', '_blank');
    try { const blob = await callFn({ action: 'sample', place: +b.dataset.cs, kind: b.dataset.kind || 'tournament' }); const u = URL.createObjectURL(blob); if (w) w.location = u; else location.href = u; }
    catch (e) { w?.close(); fail(e); }
  });
}
