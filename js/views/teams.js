// Teams: Doppel-Paare und Mannschaften gründen und verwalten
import { db, auth, pname, players, refreshPlayers } from '../store.js';
import { esc, $, $$, toast, fail, confirmBox, autoRefresh, needLogin } from '../ui.js';
import { findByName } from '../social.js';

const TYPE = { double: 'Doppel', team: 'Mannschaft' };
const MAX = { double: 2, team: 10 };

export async function render(main) {
  if (needLogin(main)) return;
  const draw = async () => {
    await refreshPlayers();
    const me = auth.user.id;
    const teams = [...players.values()].filter(p => p.is_team).sort((a, b) => a.name.localeCompare(b.name));
    const mine = teams.filter(t => t.members?.includes(me));
    const canManage = t => auth.isAdmin || t.captain === me;
    const [smem, tmem] = await Promise.all([db.list('season_members'), db.list('tournament_members')]);
    const busy = t => smem.some(x => x.player_id === t.id) || tmem.some(x => x.player_id === t.id);

    const teamCard = t => `<div class="card team-card">
      <div class="row between"><div><h3 class="mb0">${esc(t.name)}</h3><span class="badge ${t.team_type === 'team' ? 'gold' : ''}">${TYPE[t.team_type] || 'Doppel'}</span></div>
        ${canManage(t) ? `<div class="row"><button class="btn small ghost" data-ren="${t.id}">Umbenennen</button>${busy(t) ? '' : `<button class="btn small danger" data-delt="${t.id}">Auflösen</button>`}</div>` : ''}</div>
      <ul class="list" style="margin-top:10px">${(t.members || []).map(pid => `<li><a href="#/statistik/${pid}">${esc(pname(pid))}</a>${pid === t.captain ? ' <span class="badge gold">Kapitän</span>' : ''}<span class="spacer"></span>
        ${canManage(t) && pid !== t.captain ? `<button class="btn small ghost" data-rmm="${t.id}" data-pid="${pid}">entfernen</button>` : ''}
        ${pid === me && pid !== t.captain ? `<button class="btn small ghost" data-leave="${t.id}">verlassen</button>` : ''}</li>`).join('')}</ul>
      ${canManage(t) && (t.members?.length || 0) < (MAX[t.team_type] || 2) ? `<form class="row" data-addm="${t.id}" style="margin-top:8px"><input name="n" placeholder="Genauer Name des Spielers" required style="flex:1;min-width:180px"><button class="btn small">Hinzufügen</button></form>` : ''}
    </div>`;

    main.innerHTML = `<div class="pagehead"><h1>Teams</h1></div>
      <p class="muted">Für Doppel-Turniere und Doppel-Ligen brauchst du einen festen Partner, für Mannschaftsligen eine Mannschaft. Wer das Team gründet, ist Kapitän und meldet es an.</p>
      <div class="grid c2">
        <div class="card"><h2>Neues Team</h2>
          <form id="fteam">
            <div class="fields"><div><label>Art</label><select name="type"><option value="double">Doppel (2 Spieler)</option><option value="team">Mannschaft (bis 10 Spieler)</option></select></div>
              <div><label>Teamname</label><input name="name" required maxlength="30" placeholder="z. B. Die Doppel-Sechzehner"></div></div>
            <div class="field"><label>Mitspieler (genaue Namen, mit Komma getrennt)</label><input name="mates" placeholder="z. B. Anja" required></div>
            <p class="muted" style="margin-top:0"><small>Du bist automatisch dabei. Gesucht wird nur der exakte Name – so sieht niemand die komplette Spielerliste.</small></p>
            <button class="btn primary">Team gründen</button></form></div>
        <div>${mine.length ? `<h2 style="margin-top:0">Meine Teams</h2>${mine.map(teamCard).join('')}` : '<div class="empty">Du bist noch in keinem Team.</div>'}</div>
      </div>
      ${teams.length > mine.length ? `<h2>Alle Teams</h2><div class="grid c3">${teams.filter(t => !mine.includes(t)).map(t => auth.isAdmin ? teamCard(t) : `<div class="card"><h3 class="mb0">${esc(t.name)}</h3><span class="badge">${TYPE[t.team_type] || 'Doppel'}</span><p class="muted">${(t.members || []).map(pname).map(esc).join(', ')}</p></div>`).join('')}</div>` : ''}`;

    $('#fteam').onsubmit = async e => {
      e.preventDefault(); const f = e.target;
      const type = f.type.value, name = f.name.value.trim();
      if ([...players.values()].some(p => p.name.toLowerCase() === name.toLowerCase())) return toast('Diesen Namen gibt es schon', true);
      const mates = f.mates.value.split(',').map(x => x.trim()).filter(Boolean);
      const ids = [me];
      for (const n of mates) {
        const p = findByName(n);
        if (!p) return toast(`„${n}“ nicht gefunden – bitte den genauen Namen eingeben`, true);
        if (!ids.includes(p.id)) ids.push(p.id);
      }
      if (type === 'double' && ids.length !== 2) return toast('Ein Doppel besteht aus genau 2 Spielern', true);
      if (ids.length > MAX[type]) return toast(`Höchstens ${MAX[type]} Spieler`, true);
      if (type === 'double' && teams.some(t => t.team_type !== 'team' && t.members?.length === 2 && ids.every(x => t.members.includes(x)))) return toast('Dieses Doppel gibt es schon', true);
      try {
        await db.insert('profiles', { name, managed: true, is_team: true, team_type: type, members: ids, captain: me });
        toast(`${name} gegründet`); draw();
      } catch (err) { fail(err); }
    };
    const team = id => teams.find(t => t.id === id);
    const save = async (t, patch, msg) => { try { await db.update('profiles', t.id, patch); toast(msg); draw(); } catch (err) { fail(err); } };
    $$('[data-addm]').forEach(form => form.onsubmit = e => {
      e.preventDefault(); const t = team(form.dataset.addm);
      const p = findByName(form.n.value); if (!p) return toast('Spieler nicht gefunden – genauen Namen eingeben', true);
      if (t.members.includes(p.id)) return toast('Ist schon im Team', true);
      save(t, { members: [...t.members, p.id] }, `${p.name} ist jetzt im Team`);
    });
    $$('[data-rmm]').forEach(b => b.onclick = async () => {
      const t = team(b.dataset.rmm);
      if (busy(t) && t.team_type !== 'team') return toast('Das Doppel ist angemeldet – erst abmelden', true);
      if (await confirmBox(`${pname(b.dataset.pid)} aus ${t.name} entfernen?`)) save(t, { members: t.members.filter(x => x !== b.dataset.pid) }, 'Entfernt');
    });
    $$('[data-leave]').forEach(b => b.onclick = async () => {
      const t = team(b.dataset.leave);
      if (await confirmBox(`${t.name} verlassen?`)) save(t, { members: t.members.filter(x => x !== me) }, 'Team verlassen');
    });
    $$('[data-ren]').forEach(b => b.onclick = async () => {
      const t = team(b.dataset.ren), n = (prompt('Neuer Teamname:', t.name) || '').trim();
      if (n && n !== t.name) save(t, { name: n }, 'Umbenannt');
    });
    $$('[data-delt]').forEach(b => b.onclick = async () => {
      const t = team(b.dataset.delt);
      if (!await confirmBox(`${t.name} auflösen?`)) return;
      try { await db.remove('profiles', t.id); await refreshPlayers(); toast('Team aufgelöst'); draw(); } catch (err) { fail(err); }
    });
  };
  await draw();
  return autoRefresh(['profiles'], draw);
}
