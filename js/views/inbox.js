import { db, auth } from '../store.js';
import { esc, $, $$, fmtDT, fail, autoRefresh, needLogin } from '../ui.js';

const ICON = { proposal: '📅', proposal_ok: '✅', message: '💬', friend: '🤝', friend_ok: '🤝', duel: '⚔️', friendly: '🎯', called: '📣', live: '🔴', league: '🏆', deadline: '⏰', soon: '⏰', test: '🔔' };

export async function render(main) {
  if (needLogin(main)) return;
  const draw = async () => {
    let list = [];
    try { list = (await db.list('notifications', { user_id: auth.user.id })).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)); }
    catch (e) { main.innerHTML = `<div class="card"><h2>Benachrichtigungen</h2><p>Die Datenbank kennt noch keine Benachrichtigungen. Bitte <code>supabase/update-5-notify.sql</code> ausführen.</p></div>`; return; }
    const unread = list.filter(n => !n.read).length;
    main.innerHTML = `<div class="pagehead"><h1>Benachrichtigungen</h1><div class="row">
      ${unread ? '<button class="btn" id="allread">Alle als gelesen markieren</button>' : ''}<a class="btn ghost" href="#/einstellungen">Einstellungen</a></div></div>
      <div class="card">${list.length ? `<ul class="list">${list.slice(0, 100).map(n => `<li style="${n.read ? 'opacity:.6' : ''}">
        <span style="font-size:1.4rem">${ICON[n.kind] || '🔔'}</span>
        <div><a href="${esc(n.url || '#/')}" data-open="${n.id}"><b>${esc(n.title)}</b></a>${n.body ? `<br><span>${esc(n.body)}</span>` : ''}<br><small class="muted">${fmtDT(n.created_at)}</small></div>
        <span class="spacer"></span>${n.read ? '' : '<span class="badge red">neu</span>'}<button class="btn small ghost" data-del="${n.id}" title="löschen">✕</button></li>`).join('')}</ul>`
        : '<div class="empty">Keine Benachrichtigungen. Hier erscheinen z. B. Terminvorschläge, Erinnerungen und Freundschaftsanfragen.</div>'}</div>`;
    const ar = $('#allread'); if (ar) ar.onclick = async () => { for (const n of list.filter(x => !x.read)) await db.update('notifications', n.id, { read: true }).catch(fail); };
    $$('[data-open]').forEach(a => a.onclick = () => { const n = list.find(x => x.id === a.dataset.open); if (n && !n.read) db.update('notifications', n.id, { read: true }).catch(() => {}); });
    $$('[data-del]').forEach(b => b.onclick = () => db.remove('notifications', b.dataset.del).catch(fail));
  };
  await draw();
  return autoRefresh(['notifications'], draw);
}
