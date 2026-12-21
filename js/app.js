// Start, Router und Kopfzeile
import { initStore, auth, isOnline, isLan, onLanStatus, lanState } from './store.js';
import { loadFeatures, featureForPath, isOn, applyNav, comingSoonHtml, adminOffBanner, onFeatures, previewOn } from './features.js';
import { $, $$, esc, fail } from './ui.js';
import { registerSW, startNotifications, onNotifyChange, unreadCount } from './notify.js';
import { sweepNoShows } from './fairplay.js';
import { bugDialog } from './bugreport.js';
import { loadMyBan, banBanner } from './sanctions.js';
import { db, refreshPlayers } from './store.js';

// Ansichten werden erst geladen, wenn man sie öffnet (schnellerer Start)
const lazy = (file, fn) => async (...a) => (await import(`./views/${file}.js`))[fn](...a);
const routes = [
  [/^\/turnier-live\/([\w-]+)$/, lazy('offlinelive', 'render'), 'ticker'],
  [/^\/newsletter-abmelden\/([\w-]+)$/, async (main, t) => (await import('./newsletter.js')).renderUnsubscribe(main, t), ''],
  [/^\/?$/, lazy('home', 'render'), 'home'],
  [/^\/login$/, lazy('login', 'render'), ''],
  [/^\/passwort-neu$/, lazy('login', 'renderNewPassword'), ''],
  [/^\/offline-modus$/, lazy('offlinereq', 'render'), ''],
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
  [/^\/handykamera$/, lazy('handycam', 'render'), ''],
  [/^\/zaehler-anleitung$/, lazy('zaehlerguide', 'render'), 'board'],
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
  [/^\/impressum$/, lazy('legal', 'renderImpressum'), ''],
  [/^\/datenschutz$/, lazy('legal', 'renderDatenschutz'), ''],
  [/^\/nutzungsbedingungen$/, lazy('legal', 'renderNutzung'), ''],
  [/^\/training$/, lazy('training', 'renderHome'), 'training'],
  [/^\/training\/spiel\/(\w+)(?:\/(.*))?$/, lazy('training', 'renderSolo'), 'training'],
  [/^\/training\/tag$/, lazy('training', 'renderDaily'), 'training'],
  [/^\/training\/plan$/, lazy('training', 'renderCoachPlan'), 'training'],
  [/^\/training\/duell\/([\w-]+)$/, lazy('training', 'renderDuel'), 'training'],
];

// Offline-Turnier: eigene Startseite, PIN statt Konto, Spielerliste
if (isLan) routes.unshift(
  [/^\/?$/, lazy('offline', 'renderHome'), 'home'],
  [/^\/login$/, lazy('offline', 'renderLogin'), ''],
  [/^\/spieler$/, lazy('offline', 'renderPlayers'), 'spieler'],
  [/^\/einrichtung$/, lazy('offline', 'renderSetup'), 'home'],
  [/^\/qr$/, lazy('offline', 'renderQr'), 'home'],
  [/^\/koppeln\/(\d+)$/, lazy('offline', 'renderPair'), ''],
  [/^\/brett\/(\d+)$/, lazy('offline', 'renderBrett'), ''],
);

import { introSeen, renderIntro } from './notice.js';
const INTRO_SKIP = /^\/(handykamera|zaehler-anleitung|impressum|datenschutz|nutzungsbedingungen|overlay\/|kamera\/|passwort-neu)/;
let cleanup = null;
let routeSeq = 0;
async function route() {
  const my = ++routeSeq;
  const path = (location.hash.replace(/^#/, '') || '/').split('?')[0];
  const main = $('#main');
  if (typeof cleanup === 'function') { try { cleanup(); } catch { } }
  cleanup = null;
  $('#mainnav').classList.remove('open');
  for (const [re, fn, nav] of routes) {
    const m = path.match(re);
    if (m) {
      $$('#mainnav a').forEach(a => a.classList.toggle('active', a.dataset.nav === nav));
      // Noch nicht freigeschaltete Bereiche: Spieler sehen „Kommt bald“, Admins einen Hinweis
      const feat = featureForPath(path);
      if (feat && !isOn(feat.key) && !previewOn()) { main.innerHTML = comingSoonHtml(feat); window.scrollTo(0, 0); return; }
      // Erste Seite (einmal je Gerät): Hinweis, dass Autodarts derzeit nicht möglich ist
      if (!isLan && !introSeen() && !INTRO_SKIP.test(path)) { renderIntro(main, () => route()); window.scrollTo(0, 0); return; }
      main.innerHTML = '<p class="muted">Lade …</p>';
      // Jede Seite zeigt frische Daten: Zwischenspeicher leeren, Spielerliste neu holen
      try { db.invalidateAll?.(); await refreshPlayers(); } catch { }
      if (my !== routeSeq) return;   // inzwischen wurde schon eine andere Seite aufgerufen
      try { cleanup = await fn(main, ...m.slice(1)); } catch (e) { fail(e); main.innerHTML = `<div class="card"><h2>Fehler</h2><p>${esc(e.message)}</p></div>`; }
      if (feat && !isOn(feat.key) && previewOn()) main.insertAdjacentHTML('afterbegin', adminOffBanner(feat));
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
  if (isLan) {
    box.innerHTML = auth.isAdmin ? '<span class="badge gold">Turnierleitung</span>' : '<a class="btn small primary" href="#/login">PIN eingeben</a>';
    return;
  }
  $('#navadmin').classList.toggle('hidden', !auth.isAdmin);
  if (auth.user) {
    box.innerHTML = `<button class="ub-icon ub-bug" id="bugbtn" title="Fehler melden" aria-label="Fehler melden">⚑<span class="ub-bugtxt"> Fehler?</span></button><a href="#/board" class="ub-icon" title="Zählung">🎯</a><a href="#/nachrichten" class="bell" title="Benachrichtigungen">🔔<span id="bellc" class="bellc hidden"></span></a><a href="#/einstellungen" title="Einstellungen">👤 <span class="ub-name">${esc(auth.user.name)}</span></a>${auth.isAdmin ? ' <span class="badge gold ub-admin">Admin</span>' : ''}`;
  } else {
    box.innerHTML = `<a class="btn small primary" href="#/login">Anmelden</a>`;
  }
  const bb = document.getElementById('bugbtn'); if (bb) bb.onclick = bugDialog;
}

import { CONFIG } from './config.js';
async function start() {
  document.title = CONFIG.siteName; const bn = document.getElementById('brandname'); if (bn) { const m = String(CONFIG.siteName || '').match(/^(.+?)([A-ZÄÖÜ][^A-ZÄÖÜ]*)$/); bn.textContent = m ? m[1] : CONFIG.siteName; if (m) { const b = document.createElement('b'); b.textContent = m[2]; bn.append(b); } }
  $('#navtoggle').onclick = () => $('#mainnav').classList.toggle('open');
  import('./views/legal.js').then(m => { const f = document.getElementById('sitefooter'); if (f) f.innerHTML = m.footerHtml(); }).catch(() => {});
  if (isLan) {
    document.body.classList.add('lan');
    $('#mainnav').innerHTML = `<a href="#/" data-nav="home">Zentrale</a><a href="#/turniere" data-nav="turniere">Turniere</a><a href="#/spieler" data-nav="spieler">Spieler</a>
      <a href="#/ticker" data-nav="ticker">Live</a><a href="#/admin" id="navadmin" class="hidden"></a>`;
  }
  const demoBanner = isOnline || isLan ? '' : `<div class="banner">Demo-Modus: Daten werden nur in diesem Browser gespeichert. Für echte Online-Ligen Supabase einrichten (siehe README).</div>`;
  const banners = async () => { await loadMyBan().catch(() => {}); $('#modebanner').innerHTML = demoBanner + banBanner(); };
  $('#modebanner').innerHTML = demoBanner;
  try { await initStore(); } catch (e) { fail(e); }
  if (isLan) {
    const lanBanner = ok => { $('#modebanner').innerHTML = ok ? '' : '<div class="banner" style="background:#7a1020;color:#fff">Keine Verbindung zum Turnier-PC – es wird automatisch neu verbunden. Läuft das schwarze Server-Fenster noch?</div>'; };
    onLanStatus(lanBanner); setTimeout(() => lanBanner(lanState.connected), 4000);
    renderUserbox();
    auth.onChange(() => { renderUserbox(); route(); });
    window.addEventListener('hashchange', route);
    document.addEventListener('click', e => {
      const a = e.target.closest?.('a[href^="#"]');
      if (a && !e.defaultPrevented && !e.ctrlKey && !e.metaKey && a.getAttribute('href') === location.hash) { e.preventDefault(); route(); }
    });
    route();
    return;
  }
  await loadFeatures();
  watchForUpdate();
  renderUserbox(); applyNav(); updateBell(); startNotifications(); banners();
  // Schalter geändert (hier oder auf einem anderen Gerät): Menü und aktuelle Seite sofort anpassen
  onFeatures(() => { applyNav(); if (!location.hash.startsWith('#/admin')) route(); });
  db.subscribe('sanctions', () => banners());
  setTimeout(() => sweepNoShows().catch(() => {}), 3000);
  setInterval(() => sweepNoShows().catch(() => {}), 60000);
  registerSW();
  onNotifyChange(updateBell);
  auth.onChange(() => { renderUserbox(); applyNav(); updateBell(); startNotifications(); banners(); route(); });
  window.addEventListener('hashchange', route);
// Klick auf einen Link zur Seite, auf der man schon ist: trotzdem neu laden
document.addEventListener('click', e => {
  const a = e.target.closest?.('a[href^="#"]');
  if (a && !e.defaultPrevented && !e.ctrlKey && !e.metaKey && a.getAttribute('href') === location.hash) { e.preventDefault(); route(); }
});
  route();
}
// Neue Version auf dem Server? Dann Hinweis zum Neuladen (sonst laufen bis zum Neuladen alte Seitenteile weiter)
function watchForUpdate() {
  let first = null;
  const sig = async () => {
    const r = await fetch('index.html', { method: 'HEAD', cache: 'no-store' });
    return `${r.headers.get('etag') || ''}|${r.headers.get('last-modified') || ''}`;
  };
  const check = async () => {
    try {
      const now = await sig();
      if (first === null) { first = now; return; }
      if (now !== first && !document.getElementById('updbar')) {
        document.body.insertAdjacentHTML('beforeend', `<div id="updbar" class="updbar">Es gibt eine neue Version von ${esc(CONFIG.siteName)}. <button class="btn small primary" id="updgo">Jetzt neu laden</button></div>`);
        document.getElementById('updgo').onclick = () => location.reload();
      }
    } catch { }
  };
  check(); setInterval(check, 3 * 60e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
}
start();
