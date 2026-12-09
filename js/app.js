// Start, Router und Kopfzeile
import { initStore, auth, isOnline } from './store.js';
import { $, $$, esc, fail } from './ui.js';
import * as home from './views/home.js';
import * as login from './views/login.js';
import * as leagues from './views/leagues.js';
import * as tournaments from './views/tournaments.js';
import * as calendar from './views/calendar.js';
import * as match from './views/match.js';
import * as play from './views/play.js';
import * as stats from './views/stats.js';
import * as settings from './views/settings.js';
import * as admin from './views/admin.js';
import * as boardview from './views/board.js';
import * as training from './views/training.js';
import * as local from './views/local.js';
import * as friendsView from './views/friends.js';
import * as onsite from './views/onsite.js';
import * as inbox from './views/inbox.js';
import * as hof from './views/halloffame.js';
import * as ticker from './views/ticker.js';
import { registerSW, startNotifications, onNotifyChange, unreadCount } from './notify.js';
import { sweepNoShows } from './fairplay.js';

const routes = [
  [/^\/?$/, home.render, 'home'],
  [/^\/login$/, login.render, ''],
  [/^\/ligen$/, leagues.renderList, 'ligen'],
  [/^\/liga\/([\w-]+)$/, leagues.renderDetail, 'ligen'],
  [/^\/turniere$/, tournaments.renderList, 'turniere'],
  [/^\/turnier\/([\w-]+)$/, tournaments.renderDetail, 'turniere'],
  [/^\/kalender$/, calendar.render, 'kalender'],
  [/^\/spiel\/([\w-]+)$/, match.render, ''],
  [/^\/spielen$/, play.renderLobby, 'spielen'],
  [/^\/live\/([\w-]+)$/, play.renderGame, 'spielen'],
  [/^\/kamera\/([\w-]+)$/, play.renderPhoneCam, 'spielen'],
  [/^\/lokal(?:\/(.*))?$/, local.render, 'spielen'],
  [/^\/statistik$/, stats.render, 'statistik'],
  [/^\/statistik\/([\w-]+)$/, stats.render, 'statistik'],
  [/^\/einstellungen$/, settings.render, ''],
  [/^\/admin$/, admin.render, 'admin'],
  [/^\/board$/, boardview.render, 'board'],
  [/^\/freunde$/, friendsView.render, 'freunde'],
  [/^\/nachrichten$/, inbox.render, ''],
  [/^\/ehrenhalle$/, hof.render, 'statistik'],
  [/^\/ticker$/, ticker.render, 'ticker'],
  [/^\/ticker\/([\w-]+)$/, ticker.render, 'ticker'],
  [/^\/vorort\/([\w-]+)$/, onsite.renderControl, 'admin'],
  [/^\/vorort\/([\w-]+)\/(\d+)$/, onsite.renderBoard, 'admin'],
  [/^\/training$/, training.renderHome, 'training'],
  [/^\/training\/spiel\/(\w+)(?:\/(.*))?$/, training.renderSolo, 'training'],
  [/^\/training\/tag$/, training.renderDaily, 'training'],
  [/^\/training\/plan$/, training.renderCoachPlan, 'training'],
  [/^\/training\/duell\/([\w-]+)$/, training.renderDuel, 'training'],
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
    box.innerHTML = `<a href="#/nachrichten" class="bell" title="Benachrichtigungen">🔔<span id="bellc" class="bellc hidden"></span></a><a href="#/einstellungen" title="Einstellungen">👤 ${esc(auth.user.name)}</a>${auth.isAdmin ? ' <span class="badge gold">Admin</span>' : ''}`;
  } else {
    box.innerHTML = `<a class="btn small primary" href="#/login">Anmelden</a>`;
  }
}

import { CONFIG } from './config.js';
async function start() {
  document.title = CONFIG.siteName; const bn = document.getElementById('brandname'); if (bn) bn.textContent = CONFIG.siteName;
  $('#navtoggle').onclick = () => $('#mainnav').classList.toggle('open');
  if (!isOnline) $('#modebanner').innerHTML = `<div class="banner">Demo-Modus: Daten werden nur in diesem Browser gespeichert. Für echte Online-Ligen Supabase einrichten (siehe README).</div>`;
  try { await initStore(); } catch (e) { fail(e); }
  renderUserbox(); updateBell(); startNotifications();
  setTimeout(() => sweepNoShows().catch(() => {}), 3000);
  setInterval(() => sweepNoShows().catch(() => {}), 60000);
  registerSW();
  onNotifyChange(updateBell);
  auth.onChange(() => { renderUserbox(); updateBell(); startNotifications(); route(); });
  window.addEventListener('hashchange', route);
  route();
}
start();
