// Offline-Turnier: Startseite (Verbindung, Boards, Daten), Spielerliste und PIN-Anmeldung
import { db, auth, pname, players, lanApi, refreshPlayers } from '../store.js';
import { esc, $, $$, toast, fail, confirmBox, autoRefresh, badge, fmtDateLong } from '../ui.js';

const BOARD_KEY = 'dartpulse:mein-board';
export const myBoard = () => { try { return JSON.parse(localStorage.getItem(BOARD_KEY) || 'null'); } catch { return null; } };
const setMyBoard = v => v ? localStorage.setItem(BOARD_KEY, JSON.stringify(v)) : localStorage.removeItem(BOARD_KEY);

export async function renderLogin(main) {
  const info = await lanApi.info().catch(() => ({}));
  if (auth.isAdmin) { location.hash = '#/'; return; }
  main.innerHTML = `<div class="card" style="max-width:460px;margin:20px auto">
    <h1>Turnierleitung</h1>
    <p class="muted">Die PIN steht im schwarzen Fenster auf dem Turnier-PC. Mit PIN kann dieses Gerät Spiele starten, Ergebnisse eintragen und als Board-Bildschirm laufen.</p>
    <form id="fpin"><div class="field"><label for="pin">PIN</label><input id="pin" name="pin" inputmode="numeric" autocomplete="one-time-code" maxlength="8" required style="font-size:1.6rem;letter-spacing:.2em;text-align:center"></div>
      <button class="btn primary" style="width:100%">Anmelden</button></form>
    <p class="muted" style="margin-top:16px"><small>Ohne PIN kannst du Turniere und den <a href="#/ticker">Live-Ticker</a> ansehen.</small></p>
    ${info.version ? `<p class="muted"><small>Verbunden mit dem Turnier-PC (Version ${esc(info.version)}).</small></p>` : ''}</div>`;
  $('#pin').focus();
  $('#fpin').onsubmit = async e => {
    e.preventDefault();
    try { await lanApi.login(e.target.pin.value.trim()); toast('Angemeldet'); location.hash = '#/'; } catch (err) { fail(err); }
  };
}

export async function renderHome(main) {
  if (!auth.isAdmin) {
    const ts = (await db.list('tournaments')).filter(t => t.status !== 'done');
    main.innerHTML = `<div class="hero"><h1>DartPulse Turnier</h1><p class="muted">Offline-Turnier im WLAN.</p>
      <div class="row"><a class="btn primary" href="#/login">Mit PIN anmelden</a><a class="btn" href="#/ticker">Live-Ticker</a><a class="btn" href="#/turniere">Turniere</a></div></div>
      ${ts.map(t => `<a class="card" href="#/turnier/${t.id}" style="display:block;color:inherit;text-decoration:none"><h2 class="mb0">${esc(t.name)}</h2><div class="muted">${fmtDateLong(t.date)}</div></a>`).join('')}`;
    return autoRefresh(['tournaments'], () => renderHome(main));
  }
  let pin = null; const info = await lanApi.info().catch(() => ({}));
  if (info.local) pin = await lanApi.pin().catch(() => null);
  const draw = async () => {
    const [ts, matches] = await Promise.all([db.list('tournaments'), db.list('matches')]);
    const active = ts.filter(t => t.status !== 'done').sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const done = ts.filter(t => t.status === 'done').sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const mb = myBoard(), mbT = mb && ts.find(t => t.id === mb.tid && t.status !== 'done');
    const nPlayers = [...players.values()].filter(p => !p.is_team).length;
    const urls = (info.addresses || []).map(a => `http://${a.address}:${info.port}`);
    main.innerHTML = `<div class="pagehead"><h1>Turnier-Zentrale</h1><a class="btn primary" href="#/turniere">Turniere</a></div>
    ${mbT ? `<div class="hero" style="text-align:center"><div class="muted">Dieses Gerät ist</div><h1 style="margin:4px 0">Board ${mb.nr}</h1><p class="muted">${esc(mbT.name)}</p>
      <div class="row" style="justify-content:center"><a class="btn primary" style="font-size:1.3rem;padding:12px 28px" href="#/vorort/${mbT.id}/${mb.nr}">Board-Bildschirm öffnen</a><button class="btn ghost" id="unboard">Zuordnung lösen</button></div></div>` : ''}
    <div class="grid c2">
      <div class="card"><h2>Tablets verbinden</h2>
        ${info.local ? `<p>Tablets und Handys im selben WLAN öffnen im Browser:</p>
          ${urls.length ? urls.map(u => `<div class="bigurl">${esc(u)}</div>`).join('') : '<p class="fix-banner">Der PC ist mit keinem Netzwerk verbunden. Schließe ihn an den Router an oder verbinde ihn mit dem WLAN und starte den Server neu.</p>'}
          ${pin ? `<p style="margin-top:10px">PIN der Turnierleitung: <b class="bigpin">${esc(pin)}</b></p>` : ''}
          <p class="muted"><small>Ohne Internet: Router einfach einschalten, ein Internetanschluss ist nicht nötig. Fragt Windows beim ersten Start nach der Firewall, „Zugriff zulassen“ für private Netzwerke wählen.</small></p>`
        : '<p>Dieses Gerät ist mit dem Turnier-PC verbunden und als Turnierleitung angemeldet.</p><button class="btn small ghost" id="logout">Abmelden</button>'}
      </div>
      <div class="card"><h2>Spieler</h2><p><b>${nPlayers}</b> Spieler in der Liste. Sie bleiben für weitere Turniere gespeichert.</p>
        <a class="btn" href="#/spieler">Spieler verwalten</a></div>
    </div>
    <h2>Laufende und geplante Turniere</h2>
    ${active.length ? active.map(t => {
      const boards = Array.isArray(t.boards) && t.boards.length ? t.boards : [{ nr: 1, name: 'Board 1' }];
      const open = matches.filter(m => m.tournament_id === t.id && !m.bye);
      return `<div class="card"><div class="row between"><h2 class="mb0"><a href="#/turnier/${t.id}">${esc(t.name)}</a></h2>${badge(t.status)}</div>
        <p class="muted">${fmtDateLong(t.date)} · ${open.filter(m => m.status === 'done').length} von ${open.length} Spielen beendet</p>
        <div class="row"><a class="btn" href="#/turnier/${t.id}">Turnierseite</a><a class="btn" href="#/vorort/${t.id}">📺 Leitstand</a><a class="btn" href="#/ticker/${t.id}?tv=1" target="_blank">Live-Ticker (Fernseher)</a></div>
        <h3>Dieses Gerät als Board-Bildschirm</h3>
        <div class="row">${boards.map(b => `<button class="btn ${mb?.tid === t.id && mb?.nr === b.nr ? 'primary' : ''}" data-board="${b.nr}" data-tid="${t.id}">${esc(b.name)}</button>`).join('')}</div>
        <p class="muted"><small>Am Tablet neben dem Board einmal antippen – danach öffnet sich der Board-Bildschirm hier mit einem Klick. Boards und Autodarts-IPs legst du im Leitstand fest.</small></p></div>`;
    }).join('') : '<div class="empty">Noch kein Turnier. <a href="#/turniere">Turnier anlegen</a></div>'}
    ${done.length ? `<details class="card"><summary>Beendete Turniere (${done.length})</summary><ul class="list" style="margin-top:8px">${done.map(t => `<li><a href="#/turnier/${t.id}">${esc(t.name)}</a><span class="spacer"></span><small class="muted">${fmtDateLong(t.date)}${t.winner ? ` · 🏆 ${esc(pname(t.winner))}` : ''}</small></li>`).join('')}</ul></details>` : ''}
    <div class="card"><h2>Daten</h2>
      <p class="muted">Alles wird laufend auf dem Turnier-PC gespeichert (Ordner <code>daten</code>), dazu alle 10 Minuten eine Sicherung.</p>
      <div class="row"><a class="btn" href="/api/export" download>Sicherung herunterladen</a>
        <label class="btn ghost" style="cursor:pointer">Sicherung einspielen<input type="file" id="imp" accept=".json,application/json" hidden></label>
        <button class="btn ghost" id="wipe">Turniere löschen …</button></div></div>`;

    $$('[data-board]').forEach(b => b.onclick = () => { setMyBoard({ tid: b.dataset.tid, nr: +b.dataset.board }); location.hash = `#/vorort/${b.dataset.tid}/${b.dataset.board}`; });
    const ub = $('#unboard'); if (ub) ub.onclick = () => { setMyBoard(null); draw(); };
    const lo = $('#logout'); if (lo) lo.onclick = () => { lanApi.logout(); location.hash = '#/'; };
    $('#imp').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (!data.tables) throw new Error('Das ist keine DartPulse-Sicherung');
        if (!await confirmBox('Sicherung einspielen? Alle jetzigen Daten werden ersetzt (vorher wird automatisch gesichert).')) return;
        await lanApi.import(data); toast('Sicherung eingespielt');
      } catch (err) { fail(err); }
    };
    $('#wipe').onclick = async () => {
      const keep = await confirmBox('Alle Turniere und Spiele löschen? (vorher wird automatisch gesichert)\n\nDie Spielerliste bleibt erhalten.');
      if (!keep) return;
      try { await lanApi.reset(true); toast('Gelöscht – Spieler sind noch da'); } catch (err) { fail(err); }
    };
  };
  await draw();
  return autoRefresh(['tournaments', 'matches', 'profiles'], draw, 600);
}

// Spieler anlegen: mehrere Namen auf einmal, gegen Doppelte geschützt
export async function addPlayers(text) {
  const have = new Map([...players.values()].filter(p => !p.is_team).map(p => [p.name.trim().toLowerCase(), p]));
  const fresh = [];
  for (const raw of text.split(/[\n;,]+/)) {
    const name = raw.trim().replace(/\s+/g, ' ').slice(0, 40); if (!name) continue;
    const key = name.toLowerCase();
    if (have.has(key)) continue;
    const row = { name, managed: true }; fresh.push(row); have.set(key, row);
  }
  if (fresh.length) (await db.insert('profiles', fresh)).forEach(m => have.set(m.name.toLowerCase(), m));
  await refreshPlayers();
  // Reihenfolge wie eingegeben, ohne Doppelte
  const seen = new Set();
  return text.split(/[\n;,]+/).map(s => s.trim().replace(/\s+/g, ' ').toLowerCase()).filter(Boolean)
    .map(k => have.get(k)).filter(p => p?.id && !seen.has(p.id) && seen.add(p.id));
}

export async function renderPlayers(main) {
  if (!auth.isAdmin) { location.hash = '#/login'; return; }
  let filter = '';
  const draw = async () => {
    const [ms, tm] = await Promise.all([db.list('matches'), db.list('tournament_members')]);
    const list = [...players.values()].filter(p => !p.is_team).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    const used = new Set([...ms.flatMap(m => [m.p1, m.p2]), ...tm.map(x => x.player_id)]);
    const shown = list.filter(p => !filter || p.name.toLowerCase().includes(filter));
    main.innerHTML = `<div class="pagehead"><h1>Spieler (${list.length})</h1></div>
    <div class="grid c2">
      <div class="card"><h2>Neue Spieler</h2>
        <form id="fadd"><div class="field"><label for="names">Ein Name pro Zeile</label><textarea id="names" name="names" rows="8" placeholder="Max Mustermann&#10;Erika Musterfrau"></textarea></div>
        <button class="btn primary">Hinzufügen</button></form>
        <p class="muted"><small>Doppelte Namen werden erkannt und nicht neu angelegt.</small></p></div>
      <div class="card"><h2>Liste</h2>
        <input id="pfilter" placeholder="Suchen …" value="${esc(filter)}" style="margin-bottom:10px">
        <ul class="list">${shown.map(p => `<li><span>${esc(p.name)}</span><span class="spacer"></span>
          <button class="btn small ghost" data-ren="${p.id}">Umbenennen</button>
          ${used.has(p.id) ? '<small class="muted" title="hat schon gespielt">im Turnier</small>' : `<button class="btn small ghost" data-del="${p.id}">✕</button>`}</li>`).join('') || '<li class="muted">Keine Spieler.</li>'}</ul></div>
    </div>`;
    $('#fadd').onsubmit = async e => {
      e.preventDefault();
      try { const n = (await addPlayers(e.target.names.value)).length; toast(`${n} Spieler übernommen`); draw(); } catch (err) { fail(err); }
    };
    const pf = $('#pfilter'); pf.oninput = () => { filter = pf.value.trim().toLowerCase(); const pos = pf.selectionStart; draw().then(() => { const n = $('#pfilter'); n.focus(); n.setSelectionRange(pos, pos); }); };
    $$('[data-ren]').forEach(b => b.onclick = async () => {
      const p = players.get(b.dataset.ren); const name = prompt('Neuer Name', p.name);
      if (name && name.trim()) { try { await db.update('profiles', p.id, { name: name.trim().slice(0, 40) }); await refreshPlayers(); draw(); } catch (err) { fail(err); } }
    });
    $$('[data-del]').forEach(b => b.onclick = async () => {
      if (!await confirmBox(`${pname(b.dataset.del)} löschen?`)) return;
      try { await db.remove('profiles', b.dataset.del); await refreshPlayers(); draw(); } catch (err) { fail(err); }
    });
  };
  await draw();
}
