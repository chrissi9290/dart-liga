import { CONFIG } from '../config.js';
import { db, auth, pname, players, isOnline } from '../store.js';
import { canSee } from '../features.js';
import { esc, $, $$, toast, fail, choose, matchCard, badge, num, autoRefresh, confirmBox, query } from '../ui.js';
import { sideBySide, boardDarts, announceFlash } from '../scoreboard.js';
import { Pip } from '../pip.js';
import { mountGameChat } from '../chat.js';
import { editVisit } from '../correct.js';
import { callVisit } from '../caller.js';
import { checkVisit, checkMatch, refereeHtml } from '../referee.js';
import { aiCheck, aiAvailable } from '../aicheck.js';
import { CamLink } from '../camera.js';
import { padHtml, bindPad } from '../pad.js';
import { newGame, replay, validateAction, currentRest, computeStats, dartLabel, dartValue, fixVisit, matchTarget, modeLabel, progressLabel, throwerOf } from '../x01.js';
import { visitFinal } from '../traindata.js';
import { bullOffLocal, onlineBullState, writeOnlineBull, bullText, decideBull, bullDist } from '../bulloff.js';
import { zoomView, spotFor, saveSpot, DEFAULT_SPOT, bullCloseup, rememberedSource, rememberSource } from '../bullcam.js';
import { Counter, getBoardSettings, counterStreams } from '../counter.js';
import { recordResult, legsToWinFor, sideOfUser, matchTeams } from '../competition.js';
import { checkinInfo } from '../fairplay.js';
import { banGuard } from '../sanctions.js';
import { FaceChat } from '../facechat.js';
import { captureSnap, saveSnap, listSnaps, snapsEnabled } from '../snapshots.js';
import { isMulti as isMultiGame } from '../multigame.js';
import { renderOnline as renderMultiOnline } from './party.js';
import { gameModeFields, readGameMode } from './leagues.js';
import { boardStatusWidget } from './board.js';
import { encOpts } from './local.js';
import { loadFriends, opponentPickerHtml, resolveOpponent } from '../social.js';

/* ---------------- Lobby ---------------- */
export async function renderLobby(main) {
  if (!auth.user) {
    main.innerHTML = '<div class="card"><h2>Spielen</h2><p>Bitte zuerst <a href="#/login">anmelden</a>.</p></div>';
    return;
  }
  const draw = async () => {
    const me = auth.user.id;
    const fr = await loadFriends();
    const ms = (await db.list('matches')).filter(m => sideOfUser(m, me) >= 0 && m.kind !== 'teammatch' && m.p1 && m.p2 && m.status !== 'done')
      .sort((a, b) => (b.status === 'live') - (a.status === 'live') || new Date(a.scheduled_at || a.deadline || 0) - new Date(b.scheduled_at || b.deadline || 0));
    main.innerHTML = `<div class="pagehead"><h1>Spielen</h1><div class="row" id="bstat"></div></div>
    <div class="grid c2">
      <div class="card"><h2>Meine offenen Spiele</h2>
        ${ms.length ? ms.map(m => matchCard(m, `<a class="btn small primary" href="#/live/${m.id}">${m.status === 'live' ? 'weiterspielen' : 'starten'}</a>`)).join('') : '<div class="empty">Keine offenen Liga- oder Turnierspiele.</div>'}
      </div>
      ${canSee('gastspiel') || canSee('party') ? `<div class="card"><h2>Zu Hause mit Gästen</h2>
        ${canSee('party') ? '<p class="muted" style="margin-top:0">Mehr als zwei Spieler oder Lust auf Cricket? <a href="#/party">Zum Partymodus (bis 8 Spieler)</a></p>' : ''}
        <p class="muted" style="margin-top:0">Turnier im Vereinsheim ohne Internet? <a href="#/offline-modus">Offline-Modus für Vereine</a></p>
        ${canSee('gastspiel') ? `<p class="muted">Für Mitspieler ohne Konto: Namen eintippen und am selben Board loslegen. Das Ergebnis zählt nicht für Ligen.</p>
        <form id="fl">
          <div class="fields"><div><label>Spieler 1</label><input name="p1" value="${esc(auth.user.name)}" maxlength="24" required list="plist"></div>
            <div><label>Spieler 2</label><input name="p2" placeholder="Name des Gastes" maxlength="24" required list="plist"></div></div>
          <datalist id="plist">${fr.friends.map(id => `<option value="${esc(pname(id))}">`).join('')}</datalist>
          <div style="margin-top:12px">${gameModeFields({ legs: 2 })}</div>
          <div class="row" style="margin-top:14px"><button class="btn primary">Spiel starten</button>${canSee('training') ? '<a class="btn ghost" href="#/training">Gegen den Computer</a>' : ''}</div>
        </form>` : ''}</div>` : ''}
      ${canSee('freundschaft') ? `<div class="card"><h2>Freundschaftsspiel online</h2>
        <form id="ff">
          ${opponentPickerHtml(fr.friends)}
          <div style="margin-top:12px"></div>
          ${gameModeFields()}
          <div class="row" style="margin-top:14px"><button class="btn primary">Spiel anlegen</button></div>
          <p class="muted"><small>${isOnline ? 'Dein Gegner sieht das Spiel sofort auf seiner Startseite und kann an seinem eigenen Board mitspielen.' : 'Demo-Modus: Online-Spiel funktioniert nur zwischen Tabs desselben Browsers.'}</small></p>
        </form></div>` : ''}</div>`;
    const pre = query().get('gegner'); if (pre) { const sel = $('#ff select[name=opp_friend]'); if (sel) sel.value = pre; }
    const flf = $('#fl'); if (flf) flf.onsubmit = e => {
      e.preventDefault(); const f = e.target;
      location.hash = `#/lokal/${encOpts({ p1: f.p1.value.trim(), p2: f.p2.value.trim(), start: f.start.value, legs: f.legs.value, out: f.out.value })}`;
    };
    const fff = $('#ff'); if (fff) fff.onsubmit = async e => {
      e.preventDefault(); const f = e.target;
      try {
        const opp = resolveOpponent(f);
        banGuard();
        const m = await db.insert('matches', { kind: 'friendly', p1: me, p2: opp, status: 'open', legs1: 0, legs2: 0, game_mode: readGameMode(f), created_by: me });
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
export async function renderGame(main, id, opts = {}) {
  let m = await db.get('matches', id);
  if (!m) { main.innerHTML = '<div class="card">Spiel nicht gefunden.</div>'; return; }
  const parent = m.league_id ? await db.get('leagues', m.league_id) : m.tournament_id ? await db.get('tournaments', m.tournament_id) : null;
  const me = auth.user?.id;
  const mySide = sideOfUser(m, me);
  const isPlayer = !!me && mySide >= 0;
  // Wer das Spiel zum Termin öffnet, gilt als eingecheckt
  { const ci = checkinInfo(m), f = mySide === 0 ? 'checkin1' : 'checkin2';
    if (isPlayer && ci?.phase === 'open' && !m[f]) m = await db.update('matches', id, { [f]: new Date().toISOString() }).catch(() => m); }
  const isOrga = auth.isAdmin || (me && m.created_by === me);
  let game = m.live_state || null;
  // Cricket & Co.: eigene Spielansicht
  { const gm0 = legsToWinFor(m.game_mode ? m : (parent || m));
    if (isMultiGame(game) || (!game && gm0.type !== 'x01')) {
      if (!game) { if (m.status === 'done') { location.hash = `#/spiel/${id}`; return; } try { banGuard(); } catch (e) { fail(e); location.hash = `#/spiel/${id}`; return; } }
      return renderMultiOnline(main, m, gm0, { me, mySide, isPlayer, isOrga });
    } }
  const handMode = !!opts.manualInput || getBoardSettings().mode === 'hand';   // per Hand gezählt: Eingabefeld von Anfang an offen
  let mod = 1, manual = handMode;
  let board = null, boardState = ['off', 'nicht verbunden'];
  let saving = Promise.resolve();
  let finished = m.status === 'done';
  let cam = null, camMsg = '';
  const remote = new Map(); // playerId -> MediaStream

  // Online-Ausbullen läuft noch (jeder an seinem Board)
  if (!game && m.bulloff && m.status !== 'done' && (isPlayer || isOrga)) return onlineBullPhase();

  if (!game) {
    if (!(isPlayer || isOrga)) { main.innerHTML = `<div class="card"><h2>Das Spiel hat noch nicht begonnen</h2><a href="#/spiel/${id}">Zurück zum Spiel</a></div>`; return; }
    if (m.status === 'done') { location.hash = `#/spiel/${id}`; return; }
    try { banGuard(); } catch (e) { fail(e); location.hash = `#/spiel/${id}`; return; }
    const gm = legsToWinFor(m.game_mode ? m : (parent || m));
    const mode = opts.forceMode || await choose('Wie wird gespielt?', [
      { label: 'Online – jeder an seinem Board', value: 'online' },
      { label: 'Beide am selben Board', value: 'local' }]);
    if (!mode) { location.hash = `#/spiel/${id}`; return; }
    let starter = opts.bullOff ? 'bull' : await choose('Wer beginnt?', [
      { label: '🎯 Ausbullen', value: 'bull' }, { label: pname(m.p1), value: 0 }, { label: pname(m.p2), value: 1 }, { label: 'Zufall', value: Math.random() < .5 ? 0 : 1 }]);
    if (starter === 'bull' && mode === 'online') {
      m = await db.update('matches', id, { bulloff: { round: 1, t: {} } });
      return onlineBullPhase();
    }
    if (starter === 'bull') starter = await bullOffLocal({ names: [pname(m.p1), pname(m.p2)], board: handMode ? false : undefined });
    if (starter == null) { if (opts.onCancel) return opts.onCancel(); location.hash = `#/spiel/${id}`; return; }
    game = newGame({ ...gm, players: [{ id: m.p1 }, { id: m.p2 }], firstStarter: starter, teams: matchTeams(m), ...(handMode ? { waitTakeout: false } : {}) });
    game.mode = mode;
    m = await db.update('matches', id, { live_state: game, status: 'live', legs1: 0, legs2: 0 });
  }
  function onlineBullPhase() {
    let ad = null, bstate = ['off', 'nicht verbunden'], inner = null, stopped = false, writing = false, handedOver = false, camMsg2 = '';
    const mine = mySide >= 0 ? mySide : null;
    const pidOf = side => side === 0 ? m.p1 : m.p2;
    // Kamera: beim Ausbullen sieht man beide Boards – nah aufs Bull gezoomt
    const bcam = opts.cam || (game?.mode !== 'local' ? new CamLink({ room: id, playerId: me || 'gast' }) : null);
    const views = {};
    main.innerHTML = `<div class="card bo-online" style="max-width:920px;margin:0 auto">
      <div id="bo-head"></div>
      <div class="bc-grid">${[0, 1].map(side => `<div class="bc-panel" id="bc-${side}"><div class="bc-top"><b>${esc(side === mine ? 'Dein Board' : `Board von ${pname(pidOf(side))}`)}</b><span class="bc-res"></span></div>
        <div class="bc-media"><div class="bc-empty"></div></div><div class="bc-ctl"></div></div>`).join('')}</div>
      <div id="bo-body"></div></div>`;
    for (const side of [0, 1]) {
      const media = $(`#bc-${side} .bc-media`, main);
      views[side] = zoomView(media);
      if (side === mine) media.addEventListener('click', e => {
        if (!bcam?.local) return;
        const pt = views[side].pointAt(e);
        const spot = { x: +pt.x.toFixed(4), y: +pt.y.toFixed(4), z: views[side].spot.z };
        saveSpot(bcam.source || 'web', spot); bcam.setSpot(spot); drawCams();
      });
    }
    const shareBull = async src => {
      if (!bcam) return;
      try {
        if (src === 'phone') {
          const url = `${location.href.split('#')[0]}#/kamera/${id}`;
          camMsg2 = `Öffne auf dem Handy (mit deinem Konto angemeldet): ${url}`;
          try { await navigator.clipboard.writeText(url); toast('Link kopiert'); } catch { }
        } else if (src === 'cnt') { const st = counterStreams()[0]; if (!st) throw new Error('Der Kamera-Zähler läuft gerade nicht.'); await bcam.shareStream(st); }
        else if (src === 'web') await bcam.shareWebcam();
        if (src !== 'phone') { bcam.source = src; bcam.setSpot(spotFor(src)); camMsg2 = ''; }
        rememberSource(src);
      } catch (e) { camMsg2 = e.message; }
      drawCams();
    };
    const drawCams = () => {
      if (stopped) return;
      const S = onlineBullState(m);
      for (const side of [0, 1]) {
        const pid = pidOf(side), own = side === mine, v = views[side];
        const stream = own ? bcam?.local : bcam?.streams.get(pid);
        const spot = own ? (bcam?.spot || DEFAULT_SPOT) : (bcam?.spots.get(pid) || DEFAULT_SPOT);
        v.setStream(stream || null); v.setSpot(spot);
        const panel = $(`#bc-${side}`, main);
        const d = S.t[`${side}-${S.round}`];
        panel.classList.toggle('thrown', !!d); panel.classList.toggle('win', S.winner === side);
        $('.bc-res', panel).textContent = d ? bullText(d) : 'wirft …';
        $('.bc-empty', panel).hidden = !!stream;
        $('.bc-empty', panel).innerHTML = stream ? '' : own
          ? 'Teile deine Kamera, dann sieht dein Gegner deinen Bull-Wurf aus der Nähe.'
          : `${esc(pname(pid))} teilt noch keine Kamera.`;
        if (own && bcam) {
          const src = bcam.source || '';
          $('.bc-ctl', panel).innerHTML = `<select class="btn small" data-bcsrc style="width:auto">
              <option value="">📷 ${bcam.local ? 'Kamera wechseln' : 'Kamera teilen'} …</option>
              ${counterStreams().length ? '<option value="cnt">Kamera vom Zähler</option>' : ''}
              <option value="web">Webcam</option><option value="phone">Handy als Kamera</option></select>
            ${bcam.local ? `<button class="btn small ghost" data-bz="-" title="weiter weg">−</button><button class="btn small ghost" data-bz="+" title="näher ran">+</button>
              <small class="muted">${spot.auto ? 'Bull aus der Kalibrierung' : 'Tipp aufs Bull, um es mittig zu setzen'}</small>` : ''}
            ${camMsg2 ? `<small class="muted bc-msg">${esc(camMsg2)}</small>` : ''}`;
          const sel = $('[data-bcsrc]', panel); sel.value = ''; sel.onchange = () => sel.value && shareBull(sel.value);
          panel.querySelectorAll('[data-bz]').forEach(btn => btn.onclick = () => {
            const cur = bcam.spot || DEFAULT_SPOT;
            const z = Math.min(8, Math.max(1, cur.z * (btn.dataset.bz === '+' ? 1.25 : 0.8)));
            const sp = { x: cur.x, y: cur.y, z: +z.toFixed(2) }; saveSpot(src || 'web', sp); bcam.setSpot(sp); drawCams();
          });
        }
      }
    };
    if (bcam) {
      bcam.onRemote = () => drawCams(); bcam.onRemoteGone = () => drawCams(); bcam.onSpot = () => drawCams();
      if (!opts.cam) bcam.join().then(() => { const r = rememberedSource(); if (mine != null && r && r !== 'phone' && !bcam.local) shareBull(r); }).catch(e => console.warn(e));
    }
    const draw = () => {
      if (stopped) return;
      const S = onlineBullState(m), names2 = [pname(m.p1), pname(m.p2)];
      const cur = [0, 1].map(side => ({ name: names2[side], d: S.t[`${side}-${S.round}`] || null }));
      const close = bullCloseup(cur.map(c => ({ ...c, mm: bullDist(c.d) })));
      $('#bo-head', main).innerHTML = `<h1 style="margin-top:0">Ausbullen${S.round > 1 ? ` <small class="muted">– Runde ${S.round}</small>` : ''}</h1>
        <p class="muted">Jeder wirft einen Dart auf das Bull an seinem Board. Gewertet wird der Abstand zur Mitte – auch außerhalb von Bull und 25. Wer näher dran ist, beginnt.</p>
        ${mine != null ? `<p class="bo-state"><span class="dot ${bstate[0]}"></span> Dein Board: ${esc(bstate[1])}</p>` : ''}`;
      $('#bo-body', main).innerHTML = `${close}
        ${S.hist.length ? `<p class="muted"><small>${S.hist.map(h => `Runde ${h.round}: ${esc(bullText(h.a))} gegen ${esc(bullText(h.c))} – unentschieden, nochmal`).join('<br>')}</small></p>` : ''}
        ${S.winner != null ? `<div class="bo-win">🎯 ${esc(names2[S.winner])} beginnt</div><p class="muted" style="text-align:center">Das Spiel startet …</p>`
          : mine != null && !S.mine(mine) ? `<div class="bo-hand"><p style="margin:0 0 6px">${bstate[0] === 'connected' ? 'Wird dein Wurf nicht erkannt? ' : ''}<b>Dein Bull-Wurf:</b></p>
              <div class="row"><button class="btn small" data-bh="50">Bullseye 50</button><button class="btn small" data-bh="25">Bull 25</button>
              <button class="btn small" data-bh="in">im Board</button><button class="btn small" data-bh="out">daneben</button></div>
              <p class="muted" style="margin:6px 0 0"><small>Per Hand zählt das getroffene Feld: Bullseye vor Bull vor Board. Gleichstand: nochmal.</small></p></div>` : ''}
        ${auth.isAdmin && S.winner == null ? `<details class="bo-manual"><summary class="muted">Turnierleitung: direkt festlegen</summary><div class="row" style="margin-top:8px">
            <button class="btn small ghost" data-pick="0">${esc(names2[0])} beginnt</button><button class="btn small ghost" data-pick="1">${esc(names2[1])} beginnt</button></div></details>` : ''}`;
      $$('[data-pick]', main).forEach(b => b.onclick = () => startWith(+b.dataset.pick));
      $$('[data-bh]', main).forEach(b => b.onclick = () => myDart({ 50: { s: 25, m: 2 }, 25: { s: 25, m: 1 }, in: { s: 20, m: 1 }, out: { s: 0, m: 1 } }[b.dataset.bh]));
      drawCams();
      if (S.winner != null) startWith(S.winner);
    };
    async function myDart(d) {
      if (mine == null || writing) return;
      const S = onlineBullState(m);
      if (S.winner != null || S.mine(mine)) return;
      writing = true;
      try { await writeOnlineBull(id, mine, S.round, d); m = await db.freshOne('matches', id) || m; } catch (e) { fail(e); } finally { writing = false; draw(); }
    }
    let starting = false;
    async function startWith(starter) {
      if (starting || stopped) return; starting = true;
      try {
        const cur = await db.freshOne('matches', id) || m;
        if (!cur.live_state) {
          const gm = legsToWinFor(cur.game_mode ? cur : (parent || cur));
          const g = newGame({ ...gm, players: [{ id: cur.p1 }, { id: cur.p2 }], firstStarter: starter, teams: matchTeams(cur) });
          g.mode = 'online';
          await db.update('matches', id, { live_state: g, status: 'live', legs1: 0, legs2: 0 });
        }
        await new Promise(r => setTimeout(r, 1500));
        if (stopped) return;
        // Darts stecken noch – kurz Zeit lassen, das Ergebnis zu sehen
        await new Promise(r => setTimeout(r, 2500));
        if (stopped) return;
        handedOver = true; stop(false);
        inner = await renderGame(main, id, { ...opts, cam: bcam });
      } catch (e) { starting = false; fail(e); }
    }
    function stop(all = true) {
      stopped = true; unsub(); ad?.disconnect(); ad = null;
      if (!handedOver) bcam?.close();
      if (all && typeof inner === 'function') inner();
    }
    const unsub = db.subscribe('matches', p => {
      const row = p.new; if (!row || row.id !== id) return;
      m = row;
      if (row.live_state && !starting) { starting = true; handedOver = true; stop(false); renderGame(main, id, { ...opts, cam: bcam }).then(c => { inner = c; }); return; }
      draw();
    });
    if (mine != null) {
      if (!handMode) ad = new Counter({ onDart: d => myDart(d), onTakeout: () => {},
        onStatus: (st, text) => { bstate = [st, text]; draw(); } });
      else bstate = ['off', 'Eingabe per Hand'];
      try { ad?.connect(); } catch { }
    }
    draw();
    return () => stop(true);
  }

  const names = () => [pname(m.p1), pname(m.p2)];
  const opp = isPlayer ? (mySide === 0 ? m.p2 : m.p1) : null;
  // Per Hand am selben Board: kein Bild-in-Bild, das Eingabefeld bleibt frei (online bleibt es für die Kamera des Gegners)
  const pip = handMode && game.mode !== 'online' ? { update() { }, destroy() { } } : new Pip({ remoteOption: game.mode === 'online' });
  main.classList.add('has-pip');
  // Chat mit dem Gegner (nur bei Online-Spielen)
  const chatOff = game.mode === 'online' ? mountGameChat({ matchId: id, canWrite: isPlayer || isOrga }) : null;

  const canInput = st => {
    if (finished || st.winner != null) return false;
    if (game.mode === 'local') return isPlayer || isOrga;
    const p = currentRest(st).p, t = throwerOf(st, p);
    return t ? me === t : (me === game.players[p].id || mySide === p);
  };

  async function act(a) {
    const st = replay(game);
    if (a.t === 'next') { // Darts gezogen → Gegner ist dran (darf jeder Spieler auslösen)
      if (!st.pendingNext || finished || !(isPlayer || isOrga)) return;
      a.by = me; game.log.push(a); draw(); persist(replay(game)); return;
    }
    if (!canInput(st)) return toast(game.mode === 'online' ? 'Du bist gerade nicht am Wurf' : 'Keine Berechtigung', true);
    const err = validateAction(st, a); if (err) return toast(err, true);
    if (a.t === 'v' && a.total === st.rest[st.current]) {
      const n = await choose('Mit wie vielen Darts ausgecheckt?', [{ label: '3', value: 3 }, { label: '2', value: 2 }, { label: '1', value: 1 }]);
      if (!n) return; a.n = n;
    }
    a.by = me;
    game.log.push(a);
    const after = replay(game);
    announceFlash(st, after); callVisit(st, after, names(), a);
    draw();
    persist(after);
    snapIfDone(st, after);
  }

  // ---- Aufnahme-Bild: kurz nach dem letzten Dart einer Aufnahme vom eigenen Board ----
  const snapped = new Set(), snapsByVisit = new Map();
  let snapWarned = false;
  function snapIfDone(before, after) {
    if (!snapsEnabled() || finished && after.winner == null) return;
    const vi = after.visits.length - 1, v = after.visits[vi];
    if (!v || !v.done || snapped.has(vi) || (before.visits[vi]?.done)) return;
    const owner = game.players[v.p].id;
    if (game.mode === 'online' && !(owner === me || sideOfUser(m, me) === v.p)) return;
    snapped.add(vi);
    setTimeout(async () => {
      try {
        const data = await captureSnap({ stream: cam?.local || null, cam: 0 });
        const row = await saveSnap({ matchId: id, playerId: v.by || owner, leg: v.leg, visitNo: vi, data });
        snapsByVisit.set(vi, row.data); draw();
      } catch (e) {
        if (!snapWarned) { snapWarned = true; console.info('Aufnahme-Bild nicht möglich:', e.message); }
      }
    }, 650);
  }

  function persist(st) {
    saving = saving.then(async () => {
      await db.update('matches', id, { live_state: game, legs1: st.score[0], legs2: st.score[1] });
      if (st.winner != null && !finished && !game.pendingFix) {
        finished = true;
        const row = (pid, s) => ({ player_id: pid, darts: s.darts, points: s.points, f9darts: s.f9darts, f9points: s.f9points,
          co_att: s.co_att, co_hit: s.co_hit, high_finish: s.high_finish, n180: s.n180, n140: s.n140, n100: s.n100, legs_won: s.legs_won,
          best_leg: s.best_leg, high_score: s.high_score, avg: +s.avg.toFixed(2), f9avg: +s.f9avg.toFixed(2) });
        // Doppel: Statistik pro Werfer, sonst pro Spieler
        const stats = game.cfg.teams
          ? game.cfg.teams.flatMap((team, i) => team.map(pid => row(pid, computeStats(st, pid)[i])))
          : computeStats(st).map((s, i) => row(game.players[i].id, s));
        const cur = await db.get('matches', id);
        if (cur.status !== 'done') await recordResult(cur, st.score[0], st.score[1], stats);
        draw();
      }
    }).catch(fail);
  }

  async function undo() {
    if (!game.log.length || finished || game.pendingFix) return;
    const last = game.log[game.log.length - 1];
    if (game.mode === 'online' && last.by !== me && !isOrga) return toast('Du kannst nur deine eigenen Würfe zurücknehmen', true);
    game.log.pop(); draw(); persist(replay(game));
  }

  // ---- Korrigieren: Aufnahme bearbeiten, online muss der Gegner bestätigen ----
  function correctableVisit(st) {
    const mine = v => game.mode === 'local' || isOrga || game.players[v.p].id === me;
    for (let i = st.visits.length - 1; i >= 0; i--) {
      const v = st.visits[i];
      if (!v.darts) continue;
      if (mine(v)) return i;
      if (game.mode === 'online') continue;
    }
    return -1;
  }
  async function correct() {
    if (finished) return;
    const st = replay(game);
    const vi = correctableVisit(st);
    if (vi < 0) return toast('Es gibt noch keine Aufnahme zum Korrigieren', true);
    const v = st.visits[vi];
    const nd = await editVisit(v.darts, `Aufnahme von ${pname(game.players[v.p].id)} korrigieren`);
    if (!nd) return;
    let newLog;
    try { newLog = fixVisit(game, vi, nd, me); } catch (e) { return fail(e); }
    const needConfirm = game.mode === 'online' && !isOrga;
    if (!needConfirm) {
      game.log = newLog; toast('Korrigiert'); draw(); persist(replay(game)); return;
    }
    game.pendingFix = { by: me, visit: vi, from: v.darts, to: nd, logLen: game.log.length };
    toast('Korrektur gesendet – dein Gegner muss sie bestätigen');
    draw(); persist(st);
  }
  function answerFix(ok) {
    const f = game.pendingFix; if (!f) return;
    if (ok) {
      if (game.log.length < f.logLen) { delete game.pendingFix; toast('Die Aufnahme hat sich inzwischen geändert – Korrektur verworfen', true); }
      else { game.log = fixVisit(game, f.visit, f.to, f.by); delete game.pendingFix; toast('Korrektur bestätigt'); }
    } else { delete game.pendingFix; toast('Korrektur abgelehnt'); }
    const st = replay(game);
    draw(); persist(st);
  }

  // ---- Abbrechen: wer abbricht, verliert 0 : (Legs zum Sieg) ----
  async function forfeit() {
    let loser = isPlayer ? (mySide === 0 ? m.p1 : m.p2) : await choose('Wer gibt das Spiel auf?', [{ label: pname(m.p1), value: m.p1 }, { label: pname(m.p2), value: m.p2 }]);
    if (!loser) return;
    const winner = loser === m.p1 ? m.p2 : m.p1;
    const L = matchTarget(game.cfg);
    if (!await confirmBox(`Spiel wirklich abbrechen? ${pname(loser)} gibt auf.`)) return;
    if (!await confirmBox(`Letzte Bestätigung: ${pname(winner)} gewinnt dann ${L} : 0. Das lässt sich nicht rückgängig machen.`)) return;
    try {
      finished = true; game.forfeit = loser; delete game.pendingFix;
      await db.update('matches', id, { live_state: game });
      const cur = await db.get('matches', id);
      await recordResult(cur, loser === m.p1 ? 0 : L, loser === m.p1 ? L : 0, [], cur.kind === 'friendly' ? {} : { decision: { type: 'forfeit', against: loser, at: new Date().toISOString() } });
      m = await db.get('matches', id);
      toast(`Spiel abgebrochen – ${pname(winner)} gewinnt ${L} : 0`);
      draw();
    } catch (e) { fail(e); }
  }

  // ---- Kamera teilen (für den Gegner) ----
  const startCamLink = async () => {
    if (game.mode === 'local' || cam) return;
    if (opts.cam) {                                  // läuft schon seit dem Ausbullen
      cam = opts.cam;
      cam.onRemote = (pid, stream) => { remote.set(pid, stream); draw(); };
      cam.onRemoteGone = pid => { remote.delete(pid); draw(); };
      cam.onSpot = () => {};
      for (const [pid, st] of cam.streams) remote.set(pid, st);
      draw(); return;
    }
    cam = new CamLink({
      room: id, playerId: me || 'gast',
      onRemote: (pid, stream) => { remote.set(pid, stream); draw(); },
      onRemoteGone: pid => { remote.delete(pid); draw(); },
    });
    try { await cam.join(); } catch (e) { console.warn(e); }
    const r = rememberedSource();
    if (isPlayer && !finished && r && r !== 'phone' && !cam.local) shareCam(r);
  };
  const shareCam = async src => {
    try {
      if (src === 'cnt') { const st = counterStreams()[0]; if (!st) throw new Error('Der Kamera-Zähler läuft gerade nicht.'); await cam.shareStream(st); camMsg = 'Die Kamera deines Zählers wird an deinen Gegner übertragen.'; }
      if (src === 'web') { await cam.shareWebcam(); camMsg = 'Deine Webcam wird übertragen.'; }
      if (src !== 'phone') { cam.source = src; cam.setSpot(spotFor(src)); }
      rememberSource(src);
      if (src === 'phone') {
        const url = `${location.href.split('#')[0]}#/kamera/${id}`;
        camMsg = `Öffne auf dem Handy (mit deinem Konto angemeldet): ${url}`;
        try { await navigator.clipboard.writeText(url); toast('Link kopiert'); } catch { }
      }
    } catch (e) { camMsg = e.message; }
    draw();
  };

  function lastDartVisit(st) { for (let i = st.visits.length - 1; i >= 0; i--) if (st.visits[i].darts?.length) return st.visits[i]; return null; }
  function refHtml(st) {
    const v = lastDartVisit(st); if (!v || v.leg !== st.legNo && !v.finish) return '';
    return refereeHtml([...checkVisit(v, { finishDart: v.finish }), ...checkMatch(game, pname)], { canAi: aiAvailable() });
  }

  function draw() {
    const st = replay(game);
    const allowed = canInput(st);
    const cr = currentRest(st);
    const forfeitBy = game.forfeit;
    const done = finished || st.winner != null;
    const winnerName = forfeitBy ? pname(forfeitBy === m.p1 ? m.p2 : m.p1) : st.winner != null ? pname(game.players[st.winner].id) : '';
    const f = game.pendingFix;
    const iMustConfirm = f && f.by !== me && (isPlayer || isOrga);
    const activeId = st.winner == null ? game.players[cr.p].id : null;
    const history = st.visits.map((v, vi) => ({ v, vi })).slice(-30).reverse().map(({ v, vi }) => `<div><span>${esc(pname(game.players[v.p].id))} · Leg ${v.leg + 1}${snapsByVisit.has(vi) ? ` <a href="${snapsByVisit.get(vi)}" target="_blank" rel="noopener" class="snapicon" aria-label="Board-Foto dieser Aufnahme">Foto</a>` : ''}</span><span>${v.darts ? v.darts.map(dartLabel).join(' ') : ''}</span><b>${v.bust ? 'Bust' : v.total}${v.finish ? ' ✔' : ''}</b></div>`).join('');

    main.innerHTML = `<div class="pagehead"><div>${opts.title ? `<div class="muted">${esc(opts.title)}</div>` : `<a href="#/spiel/${id}" class="muted">← Zum Spiel</a>`}
        <h1 style="margin-top:4px">${esc(names()[0])} gegen ${esc(names()[1])}</h1></div>
      ${handMode ? `<div class="row"><span class="badge">⌨ Eingabe per Hand</span>${opts.manualInput ? '' : ' <a class="btn small ghost" href="#/board">Zählung</a>'}</div></div>` : `<div class="row"><span class="dot ${boardState[0] === 'connected' ? 'on' : boardState[0] === 'error' ? 'err' : ''}"></span><small>${esc(boardState[1])}</small>
        ${board ? '<button class="btn small" id="bdis">Zähler aus</button>' : (isPlayer || isOrga) && !done ? '<button class="btn small primary" id="bcon">Zähler starten</button>' : ''}</div></div>`}
    ${done ? `<div class="hero" style="text-align:center"><h1>🏆 ${esc(winnerName)} gewinnt ${forfeitBy ? `${matchTarget(game.cfg)} : 0` : `${st.score[0]} : ${st.score[1]}`}</h1>
      ${forfeitBy ? `<p class="muted">${esc(pname(forfeitBy))} hat das Spiel abgebrochen.</p>` : ''}<a class="btn primary" href="#/spiel/${id}">Statistik ansehen</a></div>` : ''}
    ${f ? `<div class="fix-banner">${snapsByVisit.has(f.visit) ? `<img class="fix-snap" src="${snapsByVisit.get(f.visit)}" alt="Board-Foto der Aufnahme">` : ''}<b>${esc(pname(f.by))}</b> möchte eine Aufnahme korrigieren: <span>${esc(f.from.map(dartLabel).join(' '))}</span> → <b style="color:var(--gold)">${esc(f.to.map(dartLabel).join(' ') || 'keine Darts')}</b>
      <span class="spacer"></span>${iMustConfirm ? '<button class="btn primary small" id="fixok">Bestätigen</button><button class="btn small" id="fixno">Ablehnen</button>' : '<span class="muted">wartet auf Bestätigung …</span>'}</div>` : ''}
    ${sideBySide(st, names(), { caption: `${st.cfg.start} · ${modeLabel(st.cfg)} · ${progressLabel(st)}${game.mode === 'online' ? ' · online' : ''}` })}
    ${!done ? `<div class="visit big">${[0, 1, 2].map(i => `<div class="d ${cr.darts[i] ? 'filled' : ''}">${cr.darts[i] ? dartLabel(cr.darts[i]) : ''}</div>`).join('')}<div class="sum">${cr.darts.reduce((a, d) => a + dartValue(d), 0) || ''}</div></div>
      ${cr.pending ? `<div class="pull-banner"><span><b>${esc(pname(activeId))}</b>: Darts ziehen – vorher kannst du noch korrigieren. Danach ist ${esc(pname(game.players[1 - cr.p].id))} dran.</span>
          ${(isPlayer || isOrga) ? '<button class="btn primary" id="weiter">Weiter ➜</button>' : ''}</div>`
        : `<p style="text-align:center;margin:0 0 8px">${allowed ? `<b>${esc(pname(activeId))}</b> ist am Wurf${board && boardState[0] === 'connected' ? ' – der Zähler zählt mit' : ''}` : `<b>${esc(pname(activeId))}</b> ist am Wurf …`}</p>`}
      ${handMode ? '' : refHtml(st)}
      ${(isPlayer || isOrga) ? `<div class="actionbar">
        <button class="btn" id="corr" ${f ? 'disabled' : ''}>✎ Korrigieren</button>
        <button class="btn" id="undo" ${!game.log.length || f ? 'disabled' : ''}>↶ Rückgängig</button>
        ${allowed ? `<button class="btn ${manual ? 'primary' : ''}" id="man">⌨ ${handMode ? (manual ? 'Eingabe ausblenden' : 'Eingabe zeigen') : 'Per Hand eingeben'}</button>` : ''}
        ${game.mode === 'online' && isPlayer ? `<select id="camsrc" class="btn" style="width:auto"><option value="">📷 Kamera für Gegner …</option>${cam?.local ? '<option value="stop">Teilen beenden</option>' : ''}
          ${counterStreams().length ? '<option value="cnt">Kamera vom Zähler</option>' : ''}<option value="web">Webcam</option><option value="phone">Handy als Kamera …</option></select>` : ''}
        <button class="btn danger" id="forfeit">Spiel abbrechen</button></div>
        ${camMsg ? `<p class="muted" style="text-align:center"><small>${esc(camMsg)}</small></p>` : ''}
        ${allowed && manual ? `<div class="card">
          <form id="fsum" class="row sumform" style="margin-bottom:12px"><input name="v" type="number" min="0" max="180" inputmode="numeric" placeholder="Summe der Aufnahme, z. B. 60" style="flex:1" ${handMode ? 'autofocus' : ''}><button class="btn primary">Eintragen</button></form>
          <p class="muted" style="margin:0 0 8px"><small>Oder Dart für Dart:</small></p>${padHtml(mod)}</div>` : ''}
        ${allowed && !handMode && !manual && boardState[0] === 'error' ? `<div class="ad-need"><b>Der Zähler läuft gerade nicht.</b> ${esc(boardState[1])} Du kannst jederzeit per Hand eingeben.${board ? '' : ' <button class="btn small primary" id="bcon2">Zähler starten</button>'}</div>` : ''}` : ''}` : ''}
    <div class="card"><h3>Verlauf</h3><div class="history">${history || '<span class="muted">Noch keine Würfe.</span>'}</div></div>`;

    bindPad(main, { mod: { get: () => mod, set: v => mod = v }, onDart: d => act({ t: 'd', d }), onUndo: undo,
      onSkip: () => currentRest(replay(game)).darts.length && act({ t: 'skip' }), redraw: draw });
    const on = (sel, fn) => { const el = $(sel, main); if (el) el.onclick = fn; };
    on('#undo', undo); on('#corr', correct); on('#forfeit', forfeit); on('#bcon', connectBoard);
    on('#weiter', () => act({ t: 'next' }));
    on('#refcorr', correct);
    on('#aicheck', () => { const v = lastDartVisit(replay(game)); if (!v) return; const owner = game.players[v.p].id;
      aiCheck({ darts: v.darts, stream: owner === me ? cam?.local : remote.get(owner), cam: 0 }); });
    on('#bcon2', connectBoard);
    on('#man', () => { manual = !manual; draw(); });
    const fs = $('#fsum', main); if (fs) fs.onsubmit = e => { e.preventDefault(); const v = e.target.v.value; if (v === '') return; act({ t: 'v', total: +v }); };
    on('#bdis', () => { board.disconnect(); board = null; draw(); });
    on('#fixok', () => answerFix(true)); on('#fixno', () => answerFix(false));
    const cs = $('#camsrc', main); if (cs) cs.onchange = () => { const v = cs.value; if (v === 'stop') { cam.stopSharing(); camMsg = ''; draw(); } else if (v) shareCam(v); };

    // Bild-in-Bild: Board-Ansicht der laufenden Aufnahme, Gegner-Kamera wenn vorhanden
    const remoteId = activeId && activeId !== me ? activeId : opp;
    pip.update({ darts: boardDarts(st), remote: remoteId ? (remote.get(remoteId) || null) : null, remoteName: pname(remoteId) });
  }

  // Dart vom eigenen Board übernehmen. Online kommt der Wechsel vom Gegner oft erst 1–2 s später an –
  // ohne diese Logik ginge der erste Dart einer Aufnahme verloren.
  let pendingDarts = [];
  function takeDart(d) {
    const st = replay(game);
    if (canInput(st)) return act({ t: 'd', d });
    if (game.mode === 'local' || finished || st.winner != null) return;
    // Gegner fertig, hat aber noch nicht gezogen: unser Dart zeigt, dass wir dran sind → Wechsel auslösen
    if (st.pendingNext && (isPlayer || isOrga)) {
      const nx = replay({ ...game, log: [...game.log, { t: 'next' }] });
      if (canInput(nx)) { act({ t: 'next' }); return act({ t: 'd', d }); }
    }
    // Der Gegner ist bei uns noch nicht fertig angekommen: Dart kurz vormerken (höchstens eine Aufnahme)
    pendingDarts = [...pendingDarts, { d, at: Date.now() }].slice(-3);
  }
  function flushPending() {
    pendingDarts = pendingDarts.filter(p => Date.now() - p.at < 20000);
    if (!pendingDarts.length) return;
    const st = replay(game);
    const ready = canInput(st) || (st.pendingNext && canInput(replay({ ...game, log: [...game.log, { t: 'next' }] })));
    if (!ready) return;
    const list = pendingDarts; pendingDarts = [];
    list.forEach(p => takeDart(p.d));
  }

  function connectBoard() {
    if (board) return;
    board = new Counter({
      onDart: d => takeDart(d),
      onTakeout: () => {
        pendingDarts = [];   // gezogen: vorgemerkte Darts (z. B. Einwerfen) verwerfen
        const st = replay(game);
        visitFinal(currentRest(st).darts);
        if (st.pendingNext && canInput(st)) return act({ t: 'next' }); // Darts gezogen → Gegner ist dran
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
  if ((isPlayer || isOrga) && !finished && !handMode && getBoardSettings().autoConnect) connectBoard();
  startCamLink();
  listSnaps(id).then(list => { list.forEach(s => snapsByVisit.set(s.visit_no, s.data)); if (list.length) draw(); });
  const snapTimer = setInterval(() => { if (game.pendingFix && !snapsByVisit.has(game.pendingFix.visit)) listSnaps(id).then(list => { list.forEach(s => snapsByVisit.set(s.visit_no, s.data)); draw(); }); }, 4000);
  // Video- und Sprachchat mit dem Gegner (nur online und nur für die Spieler)
  const face = game.mode === 'online' && isPlayer && !finished && canSee('videochat') ? new FaceChat({ room: id, playerId: me, opponentId: opp }) : null;
  face?.watch();

  const unsub = db.subscribe('matches', p => {
    const row = p.new; if (!row || row.id !== id) return;
    m = row;
    if (row.status === 'done') { finished = true; if (opts.onDone) setTimeout(() => opts.onDone(row), 100); }
    if (row.live_state && JSON.stringify(row.live_state) !== JSON.stringify(game)) {
      const before = replay(game);
      game = row.live_state;
      const after = replay(game);
      announceFlash(before, after); callVisit(before, after, names());
      draw();
      flushPending();
    } else if (row.status === 'done') draw();
  });
  return () => { unsub(); document.removeEventListener('keydown', onKey); if (board) board.disconnect(); if (cam) cam.close(); face?.destroy(); clearInterval(snapTimer); pip.destroy(); chatOff?.(); main.classList.remove('has-pip'); };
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
  $('#pv').onclick = e => {           // Bull antippen: so zoomt der Gegner beim Ausbullen richtig
    if (!cam.local) return;
    const r = e.target.getBoundingClientRect(), v = e.target;
    // Bild steht mit object-fit: contain im Video-Element – Rand herausrechnen
    const k = Math.min(r.width / v.videoWidth, r.height / v.videoHeight), w = v.videoWidth * k, h = v.videoHeight * k;
    const x = (e.clientX - r.left - (r.width - w) / 2) / w, y = (e.clientY - r.top - (r.height - h) / 2) / h;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    const spot = { x: +x.toFixed(4), y: +y.toFixed(4), z: 2.5 }; saveSpot('phone', spot); cam.setSpot(spot);
    $('#pmsg').textContent = 'Bull gesetzt – dein Gegner sieht es beim Ausbullen nah heran.';
  };
  $('#go').onclick = async () => {
    try { const s = await cam.shareWebcam(); cam.setSpot(spotFor('phone')); $('#pv').srcObject = s; $('#pmsg').textContent = 'Wird übertragen. Tippe einmal aufs Bull im Bild. Lass diese Seite geöffnet.'; $('#go').remove(); }
    catch (e) { $('#pmsg').textContent = `Kamera nicht verfügbar: ${e.message}`; }
  };
  return () => cam.close();
}
