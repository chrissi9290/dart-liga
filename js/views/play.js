import { db, auth, pname, players, isOnline } from '../store.js';
import { esc, $, $$, toast, fail, choose, matchCard, badge, num, autoRefresh, confirmBox } from '../ui.js';
import { tvScoreboard, visitBoxes, announceFlash } from '../scoreboard.js';
import { CamLink, camImgHtml } from '../camera.js';
import { padHtml, bindPad } from '../pad.js';
import { newGame, replay, validateAction, currentRest, checkout, computeStats, dartLabel, dartValue } from '../x01.js';
import { AutodartsBoard, getBoardSettings } from '../autodarts.js';
import { recordResult, legsToWinFor } from '../competition.js';
import { gameModeFields, readGameMode } from './leagues.js';
import { boardStatusWidget } from './board.js';
import { encOpts } from './local.js';

/* ---------------- Lobby ---------------- */
export async function renderLobby(main) {
  if (!auth.user) {
    main.innerHTML = '<div class="card"><h2>Spielen</h2><p>Bitte zuerst <a href="#/login">anmelden</a>.</p></div>';
    return;
  }
  const draw = async () => {
    const me = auth.user.id;
    const ms = (await db.list('matches')).filter(m => (m.p1 === me || m.p2 === me) && m.p1 && m.p2 && m.status !== 'done')
      .sort((a, b) => (b.status === 'live') - (a.status === 'live') || new Date(a.scheduled_at || a.deadline || 0) - new Date(b.scheduled_at || b.deadline || 0));
    const bs = getBoardSettings();
    main.innerHTML = `<div class="pagehead"><h1>Spielen</h1><div class="row" id="bstat"><span class="dot"></span> Prüfe Autodarts (${esc(bs.host)}:${bs.port}) …</div></div>
    <div class="grid c2">
      <div class="card"><h2>Meine offenen Spiele</h2>
        ${ms.length ? ms.map(m => matchCard(m, `<a class="btn small primary" href="#/live/${m.id}">${m.status === 'live' ? 'weiterspielen' : 'starten'}</a>`)).join('') : '<div class="empty">Keine offenen Liga- oder Turnierspiele.</div>'}
      </div>
      <div class="card"><h2>Zu Hause mit Gästen</h2>
        <p class="muted">Für Mitspieler ohne Konto: Namen eintippen und am selben Board loslegen. Das Ergebnis zählt nicht für Ligen.</p>
        <form id="fl">
          <div class="fields"><div><label>Spieler 1</label><input name="p1" value="${esc(auth.user.name)}" maxlength="24" required list="plist"></div>
            <div><label>Spieler 2</label><input name="p2" placeholder="Name des Gastes" maxlength="24" required list="plist"></div></div>
          <datalist id="plist">${[...players.values()].map(p => `<option value="${esc(p.name)}">`).join('')}</datalist>
          <div style="margin-top:12px">${gameModeFields({ legs: 2 })}</div>
          <div class="row" style="margin-top:14px"><button class="btn primary">Spiel starten</button><a class="btn ghost" href="#/training">Gegen den Computer</a></div>
        </form></div>
      <div class="card"><h2>Freundschaftsspiel online</h2>
        <form id="ff">
          <div class="field"><label>Gegner</label><select name="opp" required><option value="">auswählen …</option>
            ${[...players.values()].filter(p => p.id !== me).sort((a, b) => a.name.localeCompare(b.name)).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>
          ${gameModeFields()}
          <div class="row" style="margin-top:14px"><button class="btn primary">Spiel anlegen</button></div>
          <p class="muted"><small>${isOnline ? 'Dein Gegner sieht das Spiel sofort auf seiner Startseite und kann an seinem eigenen Board mitspielen.' : 'Demo-Modus: Online-Spiel funktioniert nur zwischen Tabs desselben Browsers.'}</small></p>
        </form></div></div>`;
    $('#fl').onsubmit = e => {
      e.preventDefault(); const f = e.target;
      location.hash = `#/lokal/${encOpts({ p1: f.p1.value.trim(), p2: f.p2.value.trim(), start: f.start.value, legs: f.legs.value, out: f.out.value })}`;
    };
    $('#ff').onsubmit = async e => {
      e.preventDefault(); const f = e.target;
      try {
        const m = await db.insert('matches', { kind: 'friendly', p1: me, p2: f.opp.value, status: 'open', legs1: 0, legs2: 0, game_mode: readGameMode(f), created_by: me });
        location.hash = `#/live/${m.id}`;
      } catch (err) { fail(err); }
    };
  };
  await draw();
  const stopWidget = boardStatusWidget($('#bstat'));
  const stopRefresh = autoRefresh(['matches'], async () => { const keep = $('#bstat').innerHTML; await draw(); $('#bstat').innerHTML = keep; });
  return () => { stopWidget(); stopRefresh(); };
}

/* ---------------- Spiel ---------------- */
export async function renderGame(main, id) {
  let m = await db.get('matches', id);
  if (!m) { main.innerHTML = '<div class="card">Spiel nicht gefunden.</div>'; return; }
  const parent = m.league_id ? await db.get('leagues', m.league_id) : m.tournament_id ? await db.get('tournaments', m.tournament_id) : null;
  const me = auth.user?.id;
  const isPlayer = me && (m.p1 === me || m.p2 === me);
  const isOrga = auth.isAdmin || (me && m.created_by === me);
  let game = m.live_state || null;
  let mod = 1;
  let board = null, boardState = ['off', 'nicht verbunden'];
  let saving = Promise.resolve();
  let finished = m.status === 'done';
  // Kamera
  let cam = null, camMsg = '', myCam = 0, camKey = '';
  const remote = new Map(); // playerId -> MediaStream

  if (!game) {
    if (!(isPlayer || isOrga)) { main.innerHTML = `<div class="card"><h2>Das Spiel hat noch nicht begonnen</h2><a href="#/spiel/${id}">Zurück zum Spiel</a></div>`; return; }
    if (m.status === 'done') { location.hash = `#/spiel/${id}`; return; }
    const gm = legsToWinFor(parent || m);
    const mode = await choose('Wie wird gespielt?', [
      { label: 'Online – jeder an seinem Board', value: 'online' },
      { label: 'Beide am selben Board', value: 'local' }]);
    if (!mode) { location.hash = `#/spiel/${id}`; return; }
    const starter = await choose('Wer beginnt? (Ausbullen)', [
      { label: pname(m.p1), value: 0 }, { label: pname(m.p2), value: 1 }, { label: 'Zufall', value: Math.random() < .5 ? 0 : 1 }]);
    if (starter == null) { location.hash = `#/spiel/${id}`; return; }
    game = newGame({ ...gm, players: [{ id: m.p1 }, { id: m.p2 }], firstStarter: starter });
    game.mode = mode;
    m = await db.update('matches', id, { live_state: game, status: 'live', legs1: 0, legs2: 0 });
  }

  const canInput = st => {
    if (finished || st.winner != null) return false;
    if (game.mode === 'local') return isPlayer || isOrga;
    return me === game.players[currentRest(st).p].id;
  };

  async function act(a) {
    const st = replay(game);
    if (!canInput(st)) return toast(game.mode === 'online' ? 'Du bist gerade nicht am Wurf' : 'Keine Berechtigung', true);
    const err = validateAction(st, a); if (err) return toast(err, true);
    if (a.t === 'v' && a.total === st.rest[st.current]) {
      const n = await choose('Mit wie vielen Darts ausgecheckt?', [{ label: '3', value: 3 }, { label: '2', value: 2 }, { label: '1', value: 1 }]);
      if (!n) return; a.n = n;
    }
    a.by = me;
    game.log.push(a);
    const after = replay(game);
    announce(st, after, a);
    draw();
    persist(after);
  }

  function persist(st) {
    saving = saving.then(async () => {
      await db.update('matches', id, { live_state: game, legs1: st.legsWon[0], legs2: st.legsWon[1] });
      if (st.winner != null && !finished) {
        finished = true;
        const stats = computeStats(st).map((s, i) => ({ player_id: game.players[i].id, darts: s.darts, points: s.points, f9darts: s.f9darts, f9points: s.f9points,
          co_att: s.co_att, co_hit: s.co_hit, high_finish: s.high_finish, n180: s.n180, n140: s.n140, n100: s.n100, legs_won: s.legs_won,
          best_leg: s.best_leg, high_score: s.high_score, avg: +s.avg.toFixed(2), f9avg: +s.f9avg.toFixed(2) }));
        const cur = await db.get('matches', id);
        if (cur.status !== 'done') await recordResult(cur, st.legsWon[0], st.legsWon[1], stats);
        draw();
      }
    }).catch(fail);
  }

  async function undo() {
    if (!game.log.length || finished) return;
    const last = game.log[game.log.length - 1];
    if (game.mode === 'online' && last.by !== me && !isOrga) return toast('Du kannst nur deine eigenen Würfe zurücknehmen', true);
    game.log.pop(); draw(); persist(replay(game));
  }

  // Spiel abbrechen: wer abbricht, verliert 0 : (Legs zum Sieg)
  async function forfeit() {
    let loser;
    if (isPlayer) loser = me;
    else loser = await choose('Wer gibt das Spiel auf?', [{ label: pname(m.p1), value: m.p1 }, { label: pname(m.p2), value: m.p2 }]);
    if (!loser) return;
    const winner = loser === m.p1 ? m.p2 : m.p1;
    const L = game.cfg.legsToWin;
    if (!await confirmBox(`Spiel wirklich abbrechen? ${pname(loser)} gibt auf.`)) return;
    if (!await confirmBox(`Letzte Bestätigung: ${pname(winner)} gewinnt dann ${L} : 0. Das lässt sich nicht rückgängig machen.`)) return;
    try {
      finished = true;
      game.forfeit = loser;
      await db.update('matches', id, { live_state: game });
      const cur = await db.get('matches', id);
      await recordResult(cur, loser === m.p1 ? 0 : L, loser === m.p1 ? L : 0, []);
      m = await db.get('matches', id);
      toast(`Spiel abgebrochen – ${pname(winner)} gewinnt ${L} : 0`);
      draw();
    } catch (e) { fail(e); }
  }

  function announce(before, after, a) {
    announceFlash(before, after);
    const s = getBoardSettings();
    const legEnded = after.legNo !== before.legNo || after.winner != null;
    const v = after.visits[after.visits.length - 1];
    if (!s.caller || !('speechSynthesis' in window)) return;
    let text = null;
    if (legEnded) text = after.winner != null ? 'Game shot, and the match!' : 'Game shot!';
    else if (v && v.done && v.bust && a.t !== 'skip') text = 'No score';
    else if (v && v.done && a.t !== 'skip') text = v.total === 180 ? 'One hundred and eighty!' : String(v.total);
    if (text) { const u = new SpeechSynthesisUtterance(text); u.lang = /^\d+$/.test(text) ? 'de-DE' : 'en-GB'; speechSynthesis.cancel(); speechSynthesis.speak(u); }
  }

  /* ---- Kamera-Bereich ---- */
  const camView = st => {
    if (game.mode === 'local') {
      return `<div class="cam-stage">${camImgHtml(myCam, 'cam-big')}<div class="cam-label">Board · Kamera ${myCam + 1}</div></div>
        <div class="row cam-tools">${[0, 1, 2].map(i => `<button class="btn small ${i === myCam ? 'primary' : ''}" data-cam="${i}">Kamera ${i + 1}</button>`).join('')}</div>`;
    }
    const active = st.winner == null ? game.players[currentRest(st).p].id : null;
    const showMine = active === me && isPlayer;
    const opp = isPlayer ? (m.p1 === me ? m.p2 : m.p1) : null;
    const viewPid = active || opp || m.p1;
    let stage;
    if (showMine) stage = `${camImgHtml(myCam, 'cam-big')}<div class="cam-label">Dein Board · Kamera ${myCam + 1}</div>`;
    else if (remote.has(viewPid)) stage = `<video class="cam-big" autoplay playsinline muted data-remote="${viewPid}"></video><div class="cam-label">${esc(pname(viewPid))}</div>`;
    else stage = `<div class="cam-missing">Keine Kamera von ${esc(pname(viewPid))}${viewPid === me ? '' : ' – sie erscheint, sobald dein Gegner seine Kamera teilt.'}</div>`;
    return `<div class="cam-stage">${stage}</div>
      ${isPlayer ? `<div class="row cam-tools">
        <span class="muted">Mein Board:</span>${[0, 1, 2].map(i => `<button class="btn small ${i === myCam ? 'primary' : ''}" data-cam="${i}">Kamera ${i + 1}</button>`).join('')}
        <span class="spacer"></span>
        ${cam?.local ? '<button class="btn small" id="camstop">Teilen beenden</button>' : `<select id="camsrc" style="width:auto"><option value="">Kamera für Gegner teilen …</option>
          <option value="ad">Autodarts-Kamera ${myCam + 1}</option><option value="web">Webcam dieses Geräts</option><option value="phone">Handy als Kamera …</option></select>`}
      </div>${camMsg ? `<p class="muted"><small>${esc(camMsg)}</small></p>` : ''}` : ''}`;
  };
  const attachVideos = () => {
    $$('video[data-remote]', main).forEach(v => { const s = remote.get(v.dataset.remote); if (s && v.srcObject !== s) v.srcObject = s; });
  };
  const startCamLink = async () => {
    if (game.mode === 'local' || cam) return;
    cam = new CamLink({
      room: id, playerId: me || 'gast',
      onRemote: (pid, stream) => { remote.set(pid, stream); draw(); },
      onRemoteGone: pid => { remote.delete(pid); draw(); },
    });
    try { await cam.join(); } catch (e) { console.warn(e); }
  };
  const shareCam = async src => {
    try {
      if (src === 'ad') { await cam.shareAutodarts(myCam); camMsg = 'Deine Autodarts-Kamera wird übertragen.'; }
      if (src === 'web') { await cam.shareWebcam(); camMsg = 'Deine Webcam wird übertragen.'; }
      if (src === 'phone') {
        const url = `${location.href.split('#')[0]}#/kamera/${id}`;
        camMsg = `Öffne auf dem Handy (mit deinem Konto angemeldet): ${url}`;
        try { await navigator.clipboard.writeText(url); toast('Link kopiert'); } catch { }
      }
    } catch (e) { camMsg = e.message; }
    draw();
  };

  function draw() {
    const st = replay(game);
    const allowed = canInput(st);
    const cr = currentRest(st);
    const history = st.visits.slice(-30).reverse().map(v => `<div><span>${esc(pname(game.players[v.p].id))} · Leg ${v.leg + 1}</span><span>${v.darts ? v.darts.map(dartLabel).join(' ') : ''}</span><b>${v.bust ? 'Bust' : v.total}${v.finish ? ' ✔' : ''}</b></div>`).join('');
    const forfeitBy = game.forfeit;
    const done = finished || st.winner != null;
    const winnerName = forfeitBy ? pname(forfeitBy === m.p1 ? m.p2 : m.p1) : st.winner != null ? pname(game.players[st.winner].id) : '';

    if (!$('#gm-root', main)) {
      main.innerHTML = `<div id="gm-root"><div id="gm-head"></div><div id="gm-banner"></div>
        <div class="game-grid"><div class="game-main" id="gm-main"></div>
        <div class="game-side"><div class="card cam-card" id="gm-cam"></div><div class="card"><h3>Verlauf</h3><div class="history" id="gm-hist"></div></div></div></div></div>`;
      camKey = '';
    }
    $('#gm-head', main).innerHTML = `<div class="pagehead"><div><a href="#/spiel/${id}" class="muted">← Zum Spiel</a>
        <h1 style="margin-top:4px">${esc(pname(m.p1))} gegen ${esc(pname(m.p2))}</h1>
        <div class="muted">${game.mode === 'online' ? 'Online, jeder an seinem Board' : 'Am selben Board'}</div></div>
      <div class="row"><span class="dot ${boardState[0] === 'connected' ? 'on' : boardState[0] === 'error' ? 'err' : ''}"></span><small>${esc(boardState[1])}</small>
        ${board ? '<button class="btn small" id="bdis">Trennen</button>' : (isPlayer || isOrga) && !done ? '<button class="btn small primary" id="bcon">Autodarts verbinden</button>' : ''}
        ${(isPlayer || isOrga) && !done ? '<button class="btn small danger" id="forfeit">Spiel abbrechen</button>' : ''}</div></div>`;
    $('#gm-banner', main).innerHTML = done ? `<div class="hero" style="text-align:center"><h1>🏆 ${esc(winnerName)} gewinnt ${forfeitBy ? `${game.cfg.legsToWin} : 0` : `${st.legsWon[0]} : ${st.legsWon[1]}`}</h1>
      ${forfeitBy ? `<p class="muted">${esc(pname(forfeitBy))} hat das Spiel abgebrochen.</p>` : ''}<a class="btn primary" href="#/spiel/${id}">Statistik ansehen</a></div>` : '';
    $('#gm-main', main).innerHTML = `
        ${tvScoreboard(st, [pname(m.p1), pname(m.p2)], { caption: `${st.cfg.start} · First to ${st.cfg.legsToWin} · Leg ${st.legNo + 1}` })}
        ${!done ? visitBoxes(st) : ''}
        ${allowed ? `<div class="card">${padHtml(mod)}
          <form id="fsum" class="row" style="margin-top:10px"><input name="v" type="number" min="0" max="180" inputmode="numeric" placeholder="Ganze Aufnahme als Summe, z. B. 60" style="flex:1"><button class="btn">Eintragen</button></form>
          <p class="muted mb0"><small>Mit Autodarts kommen die Darts automatisch. Das Tastenfeld ist zum Korrigieren da.</small></p></div>`
        : !done ? `<div class="card" style="text-align:center"><b>${esc(pname(game.players[cr.p].id))}</b> ist am Wurf …
          ${isPlayer && game.log.length && game.log[game.log.length - 1].by === me ? '<br><button class="btn small" data-undo style="margin-top:8px">↶ Meinen letzten Wurf zurücknehmen</button>' : ''}</div>` : ''}`;
    $('#gm-hist', main).innerHTML = history || '<span class="muted">Noch keine Würfe.</span>';
    // Kamera nur neu zeichnen, wenn sich etwas Relevantes geändert hat (sonst flackert der Stream)
    const active = st.winner == null ? game.players[cr.p].id : null;
    const key = JSON.stringify([game.mode, active, myCam, [...remote.keys()], !!cam?.local, camMsg]);
    if (key !== camKey) { camKey = key; $('#gm-cam', main).innerHTML = camView(st); }

    bindPad(main, { mod: { get: () => mod, set: v => mod = v }, onDart: d => act({ t: 'd', d }), onUndo: undo,
      onSkip: () => currentRest(replay(game)).darts.length && act({ t: 'skip' }), redraw: draw });
    $$('[data-undo]', main).forEach(b => b.onclick = undo);
    const fs = $('#fsum'); if (fs) fs.onsubmit = e => { e.preventDefault(); const v = e.target.v.value; if (v === '') return; act({ t: 'v', total: +v }); };
    const bc = $('#bcon'); if (bc) bc.onclick = connectBoard;
    const bd = $('#bdis'); if (bd) bd.onclick = () => { board.disconnect(); board = null; draw(); };
    const ff = $('#forfeit'); if (ff) ff.onclick = forfeit;
    $$('[data-cam]', main).forEach(b => b.onclick = () => { myCam = +b.dataset.cam; draw(); });
    const cs = $('#camsrc'); if (cs) cs.onchange = () => cs.value && shareCam(cs.value);
    const cst = $('#camstop'); if (cst) cst.onclick = () => { cam.stopSharing(); camMsg = ''; draw(); };
    attachVideos();
  }

  function connectBoard() {
    if (board) return;
    board = new AutodartsBoard({
      onDart: d => { const st = replay(game); if (canInput(st)) act({ t: 'd', d }); },
      onTakeout: () => {
        const st = replay(game);
        if (getBoardSettings().takeoutMiss && canInput(st) && currentRest(st).darts.length) act({ t: 'skip' });
      },
      onStatus: (s, text) => { boardState = [s, text]; draw(); },
    });
    board.connect();
    draw();
  }

  const onKey = e => { if (e.key === 'Escape' && !e.target.closest('input')) undo(); };
  document.addEventListener('keydown', onKey);

  draw();
  if ((isPlayer || isOrga) && !finished && getBoardSettings().autoConnect) connectBoard();
  startCamLink();

  const unsub = db.subscribe('matches', p => {
    const row = p.new; if (!row || row.id !== id) return;
    m = row;
    if (row.status === 'done') finished = true;
    if (row.live_state && JSON.stringify(row.live_state) !== JSON.stringify(game)) {
      const before = replay(game);
      game = row.live_state;
      announceFlash(before, replay(game));
      draw();
    } else if (row.status === 'done') draw();
  });
  return () => { unsub(); document.removeEventListener('keydown', onKey); if (board) board.disconnect(); if (cam) cam.close(); };
}

/* ---------------- Handy als Board-Kamera ---------------- */
export async function renderPhoneCam(main, id) {
  if (!auth.user) { main.innerHTML = '<div class="card"><h2>Bitte anmelden</h2><p>Melde dich mit demselben Konto an wie am Board.</p><a class="btn primary" href="#/login">Anmelden</a></div>'; return; }
  const m = await db.get('matches', id);
  if (!m) { main.innerHTML = '<div class="card">Spiel nicht gefunden.</div>'; return; }
  const cam = new CamLink({ room: id, playerId: auth.user.id });
  await cam.join();
  main.innerHTML = `<div class="card" style="text-align:center"><h1>Handy-Kamera</h1>
    <p class="muted">${esc(pname(m.p1))} gegen ${esc(pname(m.p2))}. Stell das Handy so auf, dass das ganze Board zu sehen ist.</p>
    <video id="pv" autoplay playsinline muted style="width:100%;max-height:60vh;background:#000;border-radius:8px"></video>
    <div class="row" style="justify-content:center;margin-top:12px"><button class="btn primary" id="go">Kamera starten</button></div>
    <p class="muted" id="pmsg"></p></div>`;
  $('#go').onclick = async () => {
    try { const s = await cam.shareWebcam(); $('#pv').srcObject = s; $('#pmsg').textContent = 'Wird übertragen. Lass diese Seite geöffnet.'; $('#go').remove(); }
    catch (e) { $('#pmsg').textContent = `Kamera nicht verfügbar: ${e.message}`; }
  };
  return () => cam.close();
}
