import { db, auth } from '../store.js';
import { esc, $, $$, toast, fail, isoDate, fmtDate, fmtDateLong, badge, autoRefresh, confirmBox } from '../ui.js';
import { gameModeFields, readGameMode } from './leagues.js';
import { createDialog as createTournamentDialog } from './tournaments.js';
import { CONFIG } from '../config.js';

export async function render(main) {
  if (!auth.isAdmin) {
    main.innerHTML = `<div class="card"><h2>Nur für Admins</h2><p class="muted">Ligen und Turniere legt der Admin an. Freundschaftsspiele kannst du unter <a href="#/spielen">Spielen</a> selbst erstellen.</p></div>`;
    return;
  }
  const draw = async () => {
    const [seasons, smem, ts, tmem] = await Promise.all([db.list('seasons'), db.list('season_members'), db.list('tournaments'), db.list('tournament_members')]);
    const s0 = new Date(); s0.setDate(s0.getDate() + 7);
    const e0 = new Date(s0); e0.setMonth(e0.getMonth() + CONFIG.defaultLeagueMonths);
    const openS = seasons.filter(x => x.status !== 'done').sort((a, b) => a.start_date.localeCompare(b.start_date));
    const openT = ts.filter(x => x.status !== 'done').sort((a, b) => a.date.localeCompare(b.date));
    const plist = (await db.list('profiles')).sort((a, b) => a.name.localeCompare(b.name));

    main.innerHTML = `<div class="pagehead"><h1>Admin</h1><button class="btn primary" id="newt">+ Neues Turnier</button></div>
    <div class="grid c2">
      <div class="card"><h2>Neue Liga-Saison</h2>
        <p class="muted">Spieler melden sich selbst an. Beim Start verteilt die Seite alle zufällig auf Ligen mit höchstens <b>8 Spielern</b> – jeder gegen jeden mit Hin- und Rückspiel.</p>
        <form id="fs">
          <div class="field"><label>Name</label><input name="name" required maxlength="60" placeholder="z. B. Frühjahr 2027"></div>
          <div class="fields"><div><label>Start</label><input type="date" name="start_date" value="${isoDate(s0)}" required></div>
            <div><label>Ende (3 Monate)</label><input type="date" name="end_date" value="${isoDate(e0)}" required></div>
            <div><label>Max. Spieler je Liga</label><select name="max">${[4, 5, 6, 7, 8].map(v => `<option ${v === 8 ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
          <div class="field" style="margin-top:12px">${gameModeFields()}</div>
          <div class="field"><label>Infos für die Spieler (optional)</label><textarea name="desc" rows="2"></textarea></div>
          <button class="btn primary">Saison anlegen & Anmeldung öffnen</button>
        </form></div>

      <div class="stack">
        <div class="card"><h2>Saisons</h2>
          ${openS.length ? `<ul class="list">${openS.map(x => `<li><div><a href="#/ligen">${esc(x.name)}</a><br><small class="muted">${fmtDate(x.start_date)} – ${fmtDate(x.end_date)}</small></div><span class="spacer"></span>
            <span class="badge">${smem.filter(m => m.season_id === x.id).length} angemeldet</span>${badge(x.status)}</li>`).join('')}</ul>` : '<div class="empty">Keine offene Saison.</div>'}
          <p class="muted"><small>Starten (Auslosen) und Löschen geht auf der Seite <a href="#/ligen">Ligen</a>.</small></p></div>
        <div class="card"><h2>Turniere</h2>
          ${openT.length ? `<ul class="list">${openT.map(x => `<li><div><a href="#/turnier/${x.id}">${esc(x.name)}</a><br><small class="muted">${fmtDateLong(x.date)}</small></div><span class="spacer"></span>
            <span class="badge">${tmem.filter(m => m.tournament_id === x.id).length}${x.max_players ? '/' + x.max_players : ''} angemeldet</span>${badge(x.status)}</li>`).join('')}</ul>` : '<div class="empty">Kein Turnier geplant.</div>'}</div>
      </div>
    </div>

    <div class="card"><h2>Spieler & Admins</h2>
      <div class="tablewrap"><table><thead><tr><th>Spieler</th><th>Rolle</th><th></th></tr></thead><tbody>
      ${plist.map(p => `<tr><td><a href="#/statistik/${p.id}">${esc(p.name)}</a></td><td>${p.is_admin ? '<span class="badge gold">Admin</span>' : '<span class="muted">Spieler</span>'}</td>
        <td class="num">${p.id === auth.user.id ? '<small class="muted">du</small>' : `<button class="btn small" data-adm="${p.id}" data-v="${p.is_admin ? 0 : 1}">${p.is_admin ? 'Admin entziehen' : 'zum Admin machen'}</button>`}</td></tr>`).join('')}
      </tbody></table></div></div>`;

    $('#newt').onclick = createTournamentDialog;
    $('#fs').onsubmit = async e => {
      e.preventDefault(); const f = e.target;
      if (f.end_date.value <= f.start_date.value) return toast('Ende muss nach dem Start liegen', true);
      try {
        await db.insert('seasons', { name: f.name.value.trim(), description: f.desc.value.trim(), start_date: f.start_date.value, end_date: f.end_date.value,
          max_per_league: +f.max.value, game_mode: readGameMode(f), owner_id: auth.user.id, status: 'signup' });
        toast('Saison angelegt – Spieler können sich jetzt anmelden'); location.hash = '#/ligen';
      } catch (err) { fail(err); }
    };
    $$('[data-adm]').forEach(b => b.onclick = async () => {
      const on = b.dataset.v === '1';
      if (!await confirmBox(on ? 'Diesem Spieler Admin-Rechte geben?' : 'Admin-Rechte entziehen?')) return;
      try { await db.update('profiles', b.dataset.adm, { is_admin: on }); } catch (err) { fail(err); }
    });
  };
  await draw();
  return autoRefresh(['seasons', 'season_members', 'tournaments', 'tournament_members', 'profiles'], draw);
}
