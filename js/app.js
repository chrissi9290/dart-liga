// Start, Router und Kopfzeile
import { initStore, auth, isOnline } from './store.js';
import { $, $$, esc, fail } from './ui.js';
import { registerSW, startNotifications, onNotifyChange, unreadCount } from './notify.js';
import { sweepNoShows } from './fairplay.js';
import { bugDialog } from './bugreport.js';
import { loadMyBan, banBanner } from './sanctions.js';
import { db, refreshPlayers } from './store.js';

// Ansichten werden erst geladen, wenn man sie öffnet (schnellerer Start)
const lazy = (file, fn) => async (...a) => (await import(`./views/${file}.js`))[fn](...a);
const routes = [
  [/^\/?$/, lazy('home', 'render'), 'home'],
  [/^\/login$/, lazy('login', 'render'), ''],
  [/^\/ligen$/, lazy('leagues', 'renderList'), 'ligen'],
  [/^\/liga\/([\w-]+)$/, lazy('leagues', 'renderDetail'), 'ligen'],
  [/^\/turniere$/, lazy('tournaments', 'renderList'), 'turniere'],
  [/^\/turnier\/([\w-]+)$/, lazy('tournaments', 'renderDetail'), 'turniere'],
  [/^\/kalender$/, lazy('calendar', 'render'), 'kalender'],
  [/^\/spiel\/([\w-]+)$/, lazy('match', 'render'), ''],
  [/^\/spielen$/, lazy('play', 'renderLobby'), 'spielen'],
  [/^\/live\/([\w-]+)$/, lazy('play', 'renderGame'), 'spielen'],
  [/^\/kamera\/([\w-]+)$/, lazy('play', 'renderPhoneCam'), 'spielen'],
  [/^\/lokal(?:\/(.*))?$/, lazy('local', 'render'), 'spielen'],
  [/^\/statistik$/, lazy('stats', 'render'), 'statistik'],
  [/^\/statistik\/([\w-]+)$/, lazy('stats', 'render'), 'statistik'],
  [/^\/einstellungen$/, lazy('settings', 'render'), ''],
  [/^\/admin$/, lazy('admin', 'render'), 'admin'],
  [/^\/board$/, lazy('board', 'render'), 'board'],
  [/^\/board\/eigen$/, lazy('ownboard', 'render'), 'board'],
  [/^\/freunde$/, lazy('friends', 'render'), 'freunde'],
  [/^\/teams$/, lazy('teams', 'render'), 'teams'],
  [/^\/party$/, lazy('party', 'renderSetup'), 'spielen'],
  [/^\/party\/spiel$/, lazy('party', 'renderPlay'), 'spielen'],
  [/^\/overlay\/([\w-]+)$/, lazy('overlay', 'render'), ''],
  [/^\/nachrichten$/, lazy('inbox', 'render'), ''],
  [/^\/ehrenhalle$/, lazy('halloffame', 'render'), 'ehrenhalle'],
  [/^\/ticker$/, lazy('ticker', 'render'), 'ticker'],
  [/^\/ticker\/([\w-]+)$/, lazy('ticker', 'render'), 'ticker'],
  [/^\/vorort\/([\w-]+)$/, lazy('onsite', 'renderControl'), 'admin'],
  [/^\/vorort\/([\w-]+)\/(\d+)$/, lazy('onsite', 'renderBoard'), 'admin'],
  [/^\/training$/, lazy('training', 'renderHome'), 'training'],
  [/^\/training\/spiel\/(\w+)(?:\/(.*))?$/, lazy('training', 'renderSolo'), 'training'],
  [/^\/training\/tag$/, lazy('training', 'renderDaily'), 'training'],
  [/^\/training\/plan$/, lazy('training', 'renderCoachPlan'), 'training'],
  [/^\/training\/duell\/([\w-]+)$/, lazy('training', 'renderDuel'), 'training'],
];

let cleanup = null;
async function route() {
  const path = (location.hash.replace(/^#/, '') || '/').split('?')[0];
  const main = $('#main');
  if (typeof cleanup === 'function') { try { cleanup(); } catch { } }
  cleanup = null;
  $('#mainnav').classList.remove('open');
  for (const [re, fn, nav] of routes) {
    const m = path.match(re);
    if (m) {
      $$('#mainnav a').forEach(a => a.classList.toggle('active', a.dataset.nav === nav));
      main.innerHTML = '<p class="muted">Lade …</p>';
      // Jede Seite zeigt frische Daten: Zwischenspeicher leeren, Spielerliste neu holen
      try { db.invalidateAll?.(); await refreshPlayers(); } catch { }
      try { cleanup = await fn(main, ...m.slice(1)); } catch (e) { fail(e); main.innerHTML = `<div class="card"><h2>Fehler</h2><p>${esc(e.message)}</p></div>`; }
      window.scrollTo(0, 0);
      return;
    }
  }
  main.innerHTML = '<div class="card"><h2>Seite nicht gefunden</h2><a href="#/">Zur Startseite</a></div>';
}

async function updateBell() {
  const n = await unreadCount();
  const el = document.getElementById('bellc'); if (!el) return;
  el.textContent = n > 9 ? '9+' : n; el.classList.toggle('hidden', !n);
}

function renderUserbox() {
  const box = $('#userbox');
  $('#navadmin').classList.toggle('hidden', !auth.isAdmin);
  if (auth.user) {
    box.innerHTML = `<button class="ub-icon ub-bug" id="bugbtn" title="Fehler melden" aria-label="Fehler melden">⚑<span class="ub-bugtxt"> Fehler?</span></button><a href="#/board" class="ub-icon" title="Board-Check">🎯</a><a href="#/nachrichten" class="bell" title="Benachrichtigungen">🔔<span id="bellc" class="bellc hidden"></span></a><a href="#/einstellungen" title="Einstellungen">👤 <span class="ub-name">${esc(auth.user.name)}</span></a>${auth.isAdmin ? ' <span class="badge gold ub-admin">Admin</span>' : ''}`;
  } else {
    box.innerHTML = `<a class="btn small primary" href="#/login">Anmelden</a>`;
  }
  const bb = document.getElementById('bugbtn'); if (bb) bb.onclick = bugDialog;
}

import { CONFIG } from './config.js';
async function start() {
  document.title = CONFIG.siteName; const bn = document.getElementById('brandname'); if (bn) bn.textContent = CONFIG.siteName;
  $('#navtoggle').onclick = () => $('#mainnav').classList.toggle('open');
  const demoBanner = isOnline ? '' : `<div class="banner">Demo-Modus: Daten werden nur in diesem Browser gespeichert. Für echte Online-Ligen Supabase einrichten (siehe README).</div>`;
  const banners = async () => { await loadMyBan().catch(() => {}); $('#modebanner').innerHTML = demoBanner + banBanner(); };
  $('#modebanner').innerHTML = demoBanner;
  try { await initStore(); } catch (e) { fail(e); }
  renderUserbox(); updateBell(); startNotifications(); banners();
  db.subscribe('sanctions', () => banners());
  setTimeout(() => sweepNoShows().catch(() => {}), 3000);
  setInterval(() => sweepNoShows().catch(() => {}), 60000);
  registerSW();
  onNotifyChange(updateBell);
  auth.onChange(() => { renderUserbox(); updateBell(); startNotifications(); banners(); route(); });
  window.addEventListener('hashchange', route);
// Klick auf einen Link zur Seite, auf der man schon ist: trotzdem neu laden
document.addEventListener('click', e => {
  const a = e.target.closest?.('a[href^="#"]');
  if (a && !e.defaultPrevented && !e.ctrlKey && !e.metaKey && a.getAttribute('href') === location.hash) { e.preventDefault(); route(); }
});
  route();
}
start();
