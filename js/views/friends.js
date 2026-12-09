import { db, auth, pname } from '../store.js';
import { esc, $, $$, toast, fail, autoRefresh, needLogin, confirmBox } from '../ui.js';
import { loadFriends, findByName, ratingSummary, ratingBadge } from '../social.js';

export async function render(main) {
  if (needLogin(main)) return;
  const me = auth.user.id;
  let found = null, searchText = '';
  const draw = async () => {
    const [{ friends, incoming, outgoing, rows }, ratings] = await Promise.all([loadFriends(), db.list('ratings').catch(() => [])]);
    const card = (pid, actions) => `<li><div><a href="#/statistik/${pid}"><b>${esc(pname(pid))}</b></a><br><small>${ratingBadge(ratingSummary(ratings, pid))}</small></div><span class="spacer"></span>${actions}</li>`;
    const rel = pid => rows.find(r => (r.requester === me && r.addressee === pid) || (r.addressee === me && r.requester === pid));
    main.innerHTML = `<div class="pagehead"><h1>Freunde</h1></div>
    <div class="grid c2">
      <div>
        ${incoming.length ? `<div class="card" style="border-color:var(--gold)"><h2>Freundschaftsanfragen</h2><ul class="list">${incoming.map(r => card(r.requester,
          `<button class="btn small primary" data-acc="${r.id}">Annehmen</button><button class="btn small" data-dec="${r.id}">Ablehnen</button>`)).join('')}</ul></div>` : ''}
        <div class="card"><h2>Meine Freunde (${friends.length})</h2>
          ${friends.length ? `<ul class="list">${friends.map(pid => card(pid, `<a class="btn small primary" href="#/spielen?gegner=${pid}">Spielen</a><button class="btn small ghost" data-rm="${pid}" title="Freundschaft beenden">✕</button>`)).join('')}</ul>`
          : '<div class="empty">Noch keine Freunde. Such rechts nach einem Spielernamen und schick eine Anfrage.</div>'}
          ${outgoing.length ? `<p class="muted" style="margin-top:12px">Gesendet, wartet auf Antwort: ${outgoing.map(r => `${esc(pname(r.addressee))} <a href="javascript:void 0" data-cancel="${r.id}">zurückziehen</a>`).join(', ')}</p>` : ''}
        </div>
      </div>
      <div class="card"><h2>Spieler finden</h2>
        <p class="muted">Gib den genauen Spielernamen ein. Eine Liste aller Spieler gibt es bewusst nicht.</p>
        <form id="fs" class="row"><input name="q" placeholder="Spielername" value="${esc(searchText)}" style="flex:1" autocomplete="off"><button class="btn">Suchen</button></form>
        ${found === false ? '<p class="muted">Kein Spieler mit diesem Namen gefunden.</p>' : ''}
        ${found ? `<ul class="list" style="margin-top:10px">${card(found.id, found.id === me ? '<span class="muted">das bist du</span>'
          : (() => { const r = rel(found.id); if (!r) return `<button class="btn small primary" data-req="${found.id}">Freundschaftsanfrage senden</button>`;
            return r.status === 'accepted' ? '<span class="badge green">befreundet</span>' : r.status === 'pending' ? '<span class="badge">Anfrage offen</span>' : `<button class="btn small" data-req="${found.id}">Erneut anfragen</button>`; })())}</ul>` : ''}
      </div>
    </div>`;
    $('#fs').onsubmit = e => { e.preventDefault(); searchText = e.target.q.value; const p = findByName(searchText); found = p || false; draw(); };
    const run = fn => () => fn().catch(fail);
    $$('[data-acc]').forEach(b => b.onclick = run(() => db.update('friendships', b.dataset.acc, { status: 'accepted' })));
    $$('[data-dec]').forEach(b => b.onclick = run(() => db.update('friendships', b.dataset.dec, { status: 'declined' })));
    $$('[data-cancel]').forEach(b => b.onclick = run(() => db.remove('friendships', b.dataset.cancel)));
    $$('[data-rm]').forEach(b => b.onclick = run(async () => { if (!await confirmBox(`Freundschaft mit ${pname(b.dataset.rm)} beenden?`)) return; const r = rel(b.dataset.rm); if (r) await db.remove('friendships', r.id); }));
    $$('[data-req]').forEach(b => b.onclick = run(async () => {
      const old = rel(b.dataset.req); if (old) await db.remove('friendships', old.id);
      await db.insert('friendships', { requester: me, addressee: b.dataset.req, status: 'pending' });
      toast(`Anfrage an ${pname(b.dataset.req)} gesendet`);
    }));
  };
  await draw();
  return autoRefresh(['friendships', 'ratings', 'profiles'], draw);
}
