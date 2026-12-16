// Chat: im laufenden Spiel (schwebendes Fenster mit Schnell-Nachrichten) und im Liga-Reiter „Chat“
import { db, auth, pname } from './store.js';
import { esc, $, $$, fail, fmtTime, fmtDateLong } from './ui.js';

export const QUICK_GAME = ['🎯 Gut Dart!', '👏 Schöner Wurf!', '🔥 Starke Aufnahme!', '😅 Pech gehabt', '🍀 Viel Glück!',
  '⏸ Kurze Pause – bin gleich zurück', '📷 Technik hakt – Moment bitte', '🤝 Gutes Spiel, danke!'];
export const QUICK_LEAGUE = ['👋 Hallo zusammen!', '📅 Wer hat diese Woche Zeit?', '🎯 Gut Dart allen!', '🤝 Danke für das faire Spiel!'];

const SYSTEM = /^(✅ Termin|❌ Termin|📅|⚖️|🏳️|⏱|🎯 Ergebnis)/; // automatische Hinweise der Seite optisch absetzen

function msgsHtml(list, me) {
  if (!list.length) return '<p class="muted gc-empty">Noch keine Nachrichten. Sag Hallo! 👋</p>';
  let lastDay = '';
  return list.map(x => {
    const day = fmtDateLong(x.created_at);
    const sep = day !== lastDay ? `<div class="gc-day">${esc(day)}</div>` : ''; lastDay = day;
    const mine = x.author === me;
    return `${sep}<div class="gc-msg ${mine ? 'mine' : ''} ${SYSTEM.test(x.text) ? 'sys' : ''}">${mine ? '' : `<b>${esc(pname(x.author))}</b>`}<span>${esc(x.text)}</span><small>${fmtTime(x.created_at)}</small></div>`;
  }).join('');
}

// Gemeinsame Chat-Fläche (Liste, Schnell-Knöpfe, Eingabe)
function panel(el, { load, send, canWrite, quick, hint, onNew }) {
  const me = auth.user?.id;
  let list = [], draft = '', firstLoad = true, busy = false;
  const render = () => {
    const box = $('.gc-list', el);
    const atBottom = !box || box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    el.innerHTML = `<div class="gc-list">${msgsHtml(list, me)}</div>
      ${canWrite ? `<div class="gc-quick">${quick.map((q, i) => `<button type="button" class="gc-q" data-q="${i}">${esc(q)}</button>`).join('')}</div>
        <form class="gc-form"><input name="t" maxlength="500" autocomplete="off" placeholder="Nachricht schreiben …" value="${esc(draft)}"><button class="btn primary small" aria-label="Senden">Senden</button></form>`
        : `<p class="muted gc-hint">${esc(hint || 'Nur Spieler können hier schreiben.')}</p>`}`;
    const nb = $('.gc-list', el); if (nb && (atBottom || firstLoad)) nb.scrollTop = nb.scrollHeight;
    const f = $('.gc-form', el);
    if (f) {
      f.t.oninput = () => { draft = f.t.value; };
      f.onsubmit = e => { e.preventDefault(); const t = f.t.value.trim(); if (t) go(t, true); };
    }
    $$('[data-q]', el).forEach(b => b.onclick = () => go(quick[+b.dataset.q], false));
  };
  const go = async (text, typed) => {
    if (busy) return; busy = true;
    try { await send(text); if (typed) draft = ''; await refresh(); const i = $('.gc-form input', el); if (i && typed) i.focus(); }
    catch (e) { fail(e); } finally { busy = false; }
  };
  const refresh = async () => {
    const before = list.length;
    list = (await load()).sort((a, b) => (a.created_at || '').localeCompare(b.created_at || '')).slice(-200);
    if (!firstLoad && list.length > before) onNew?.(list.slice(before).filter(x => x.author !== me));
    render(); firstLoad = false;
  };
  return { refresh };
}

/* ---------- Chat im laufenden Spiel ---------- */
export function mountGameChat({ matchId, canWrite }) {
  const wrap = document.createElement('div');
  wrap.className = 'gchat';
  wrap.innerHTML = `<button type="button" class="gchat-btn" aria-expanded="false">💬 Chat <span class="gchat-n" hidden></span></button>
    <div class="gchat-box" hidden><div class="gchat-head"><b>Chat</b><button type="button" class="btn small ghost gchat-x" aria-label="Chat schließen">✕</button></div><div class="gchat-body"></div></div>`;
  document.body.appendChild(wrap);
  const btn = $('.gchat-btn', wrap), box = $('.gchat-box', wrap), cnt = $('.gchat-n', wrap);
  let open = false, unread = 0, peekT;
  const setOpen = v => {
    open = v; box.hidden = !v; btn.setAttribute('aria-expanded', v);
    if (v) { unread = 0; cnt.hidden = true; $('.gchat-peek', wrap)?.remove(); const l = $('.gc-list', wrap); if (l) l.scrollTop = l.scrollHeight; }
  };
  btn.onclick = () => setOpen(!open);
  $('.gchat-x', wrap).onclick = () => setOpen(false);

  const p = panel($('.gchat-body', wrap), {
    canWrite, quick: QUICK_GAME, hint: 'Nur die Spieler dieses Spiels können schreiben.',
    load: () => db.list('messages', { match_id: matchId }),
    send: text => db.insert('messages', { match_id: matchId, author: auth.user.id, text }),
    onNew: fresh => {
      if (!fresh.length || open) return;
      unread += fresh.length; cnt.textContent = unread; cnt.hidden = false;
      // kurze Vorschau der neuen Nachricht
      const last = fresh[fresh.length - 1];
      let peek = $('.gchat-peek', wrap);
      if (!peek) { peek = document.createElement('div'); peek.className = 'gchat-peek'; wrap.appendChild(peek); peek.onclick = () => { peek.remove(); setOpen(true); }; }
      peek.innerHTML = `<b>${esc(pname(last.author))}:</b> ${esc(last.text)}`;
      clearTimeout(peekT); peekT = setTimeout(() => peek.remove(), 5000);
    },
  });
  p.refresh().catch(() => {});
  const unsub = db.subscribe('messages', () => p.refresh().catch(() => {}));
  const poll = setInterval(() => p.refresh().catch(() => {}), 15000); // falls Realtime hakt
  return () => { unsub(); clearInterval(poll); clearTimeout(peekT); wrap.remove(); };
}

/* ---------- Liga-Chat (Reiter in der Liga) ---------- */
export function mountLeagueChat(el, { league, isMember }) {
  const running = league.status === 'running';
  const canWrite = !!auth.user && running && (isMember || auth.isAdmin);
  el.innerHTML = `<div class="card lchat"><div class="row between" style="margin-bottom:8px"><h3 class="mb0">Liga-Chat</h3>
    <small class="muted">${running ? 'Nur für die Spieler dieser Liga sichtbar' : league.status === 'done' ? 'Liga beendet – nur noch lesen' : 'Startet, sobald die Liga läuft'}</small></div><div class="lchat-body"></div></div>`;
  const p = panel($('.lchat-body', el), {
    canWrite, quick: QUICK_LEAGUE,
    hint: !auth.user ? 'Zum Mitschreiben bitte anmelden.' : !running ? 'Schreiben geht, solange die Liga läuft.' : 'Nur die Spieler dieser Liga können schreiben.',
    load: () => db.list('league_messages', { league_id: league.id }),
    send: text => db.insert('league_messages', { league_id: league.id, author: auth.user.id, text }),
  });
  p.refresh().catch(err => { el.innerHTML = `<div class="card"><p class="muted">Der Liga-Chat ist noch nicht eingerichtet${auth.isAdmin ? ' (supabase/update-16-chat.sql ausführen)' : ''}.</p></div>`; console.warn(err); });
  const unsub = db.subscribe('league_messages', () => p.refresh().catch(() => {}));
  const poll = setInterval(() => p.refresh().catch(() => {}), 20000);
  return () => { unsub(); clearInterval(poll); };
}
