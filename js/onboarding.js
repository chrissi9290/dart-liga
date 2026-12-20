// Startseite: „So kommst du in die Liga“ – Schritt für Schritt für neue Spieler,
// solange eine Saison zur Anmeldung offen ist und der Spieler noch nicht angemeldet ist.
import { db, auth, isOnline } from './store.js';
import { esc, fmtDate } from './ui.js';
import { myPlacement } from './placement.js';
import { canSee } from './features.js';

// Die Zählung wurde auf diesem Gerät schon einmal eingestellt (wird in counter.js gesetzt)
function boardReady() { try { return !!localStorage.getItem('dartliga:counter'); } catch { return false; } }

export async function mountOnboarding(el) {
  if (!el || !auth.user || !canSee('ligen')) return;
  const [seasons, smem] = await Promise.all([db.list('seasons'), db.list('season_members')]);
  const open = seasons.filter(s => s.status === 'signup' && (s.format || 'single') === 'single').sort((a, b) => (a.start_date || '').localeCompare(b.start_date || ''))[0];
  if (!open) return;
  const me = auth.user.id;
  const joined = smem.some(m => m.season_id === open.id && m.player_id === me);
  if (joined) return;                                   // alles erledigt – Karte verschwindet
  const ranked = open.ranked !== false;
  const placed = myPlacement() != null;
  const board = boardReady();
  const steps = [
    { done: true, t: 'Konto anlegen', d: 'Erledigt – willkommen!' },
    { done: board, t: 'Zählung wählen', d: 'Per Hand eintippen, mit Kamera oder mit der ArrowCam – einmal einstellen, fertig.', a: '#/board', b: 'Zählung öffnen' },
    ...(ranked ? [{ done: placed, t: 'Einstufungsspiel', d: 'Ein Spiel gegen den Computer. Dein Average entscheidet, in welche Liga du kommst.', a: '#/lokal/placement=1', b: 'Jetzt spielen' }] : []),
    { done: false, t: `Für „${open.name}“ anmelden`, d: `Start ${fmtDate(open.start_date)} – ein Klick auf der Ligen-Seite.`, a: '#/ligen', b: 'Zur Anmeldung' },
  ];
  const next = steps.find(s => !s.done);
  const doneN = steps.filter(s => s.done).length;
  el.innerHTML = `<div class="card onb">
    <div class="row between"><h2 class="mb0">So kommst du in die Liga</h2><span class="badge">${doneN} von ${steps.length} erledigt</span></div>
    <ol class="onb-list">${steps.map(s => `<li class="${s.done ? 'done' : s === next ? 'next' : ''}">
      <span class="onb-dot">${s.done ? '✓' : ''}</span>
      <div class="onb-txt"><b>${esc(s.t)}</b><small>${esc(s.d)}</small></div>
      ${!s.done && s.a ? `<a class="btn small ${s === next ? 'primary' : 'ghost'}" href="${s.a}">${esc(s.b)}</a>` : ''}</li>`).join('')}</ol></div>`;
}
