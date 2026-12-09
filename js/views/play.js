import { db, auth, pname, players, isOnline } from '../store.js';
import { esc, $, $$, toast, fail, choose, matchCard, badge, num, autoRefresh, confirmBox } from '../ui.js';
import { newGame, replay, validateAction, currentRest, checkout, computeStats, dartLabel, dartValue } from '../x01.js';
import { AutodartsBoard, getBoardSettings } from '../autodarts.js';
import { recordResult, legsToWinFor } from '../competition.js';
import { gameModeFields, readGameMode } from './leagues.js';
import { boardStatusWidget } from './board.js';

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
      <div class="card"><h2>Freundschaftsspiel</h2>
        <form id="ff">
          <div class="field"><label>Gegner</label><select name="opp" required><option value="">auswählen …</option>
            ${[...players.values()].filter(p => p.id !== me).sort((a, b) => a.name.localeCompare(b.name)).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>
          ${gameModeFields()}
          <div class="row" style="margin-top:14px"><button class="btn primary">Spiel anlegen</button></div>
          <p class="muted"><small>${isOnline ? 'Dein Gegner sieht das Spiel sofort auf seiner Startseite und kann an seinem eigenen Board mitspielen.' : 'Demo-Modus: Online-Spiel funktioniert nur zwischen Tabs desselben Browsers.'}</small></p>
        </form></div></div>`;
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
  let mod = 1; // 1 Single, 2 Double, 3 Triple
  let board = null, boardState = ['off', 'nicht verbunden'];
  let saving = Promise.resolve();
  let finished = m.status === 'done';

  if (!game) {
    if (!(isPlayer || isOrga)) { main.innerHTML = `<div class="card"><h2>Spiel hat noch nicht begonnen</h2><a href="#/spiel/${id}">zurück</a></div>`; return; }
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
    const pid = game.players[currentRest(st).p].id;
    return me === pid;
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

  function announce(before, after, a) {
    const s = getBoardSettings();
    const legEnded = after.legNo !== before.legNo || after.winner != null;
    const v = after.visits[after.visits.length - 1];
    if (legEnded) {
      const w = after.winner != null ? after.winner : after.legs[after.legs.length - 1].winner;
      toast(after.winner != null ? `🏆 Spiel, Satz und Sieg: ${pname(game.players[w].id)}!` : `Leg an ${pname(game.players[w].id)} – Stand ${after.legsWon[0]}:${after.legsWon[1]}`);
    }
    if (!s.caller || !('speechSynthesis' in window)) return;
    let text = null;
    if (legEnded) text = after.winner != null ? 'Game shot, and the match!' : 'Game shot!';
    else if (v && v.done && v.bust && (a.t !== 'skip')) text = 'No score';
    else if (v && v.done && a.t !== 'skip') text = v.total === 180 ? 'One hundred and eighty!' : String(v.total);
    if (text) { const u = new SpeechSynthesisUtterance(text); u.lang = /^\d+$/.test(text) ? 'de-DE' : 'en-GB'; speechSynthesis.cancel(); speechSynthesis.speak(u); }
  }

  function draw() {
    const st = replay(game);
    const cr = currentRest(st);
    const stats = computeStats(st);
    const allowed = canInput(st);
    const legDarts = p => st.visits.filter(v => v.leg === st.legNo && v.p === p).reduce((s, v) => s + (v.darts ? v.darts.length : 3), 0);
    const lastVisit = p => [...st.visits].reverse().find(v => v.p === p && v.done && v.leg === st.legNo);
    const pb = i => {
      const active = st.winner == null && cr.p === i;
      const rest = active ? cr.rest : st.rest[i];
      const co = active ? checkout(rest, cr.dartsLeft, st.cfg.out) : checkout(rest, 3, st.cfg.out);
      const lv = lastVisit(i);
      return `<div class="pboard ${active ? 'active' : ''}">
        <div class="name"><span>${st.starter === i && st.winner == null ? '● ' : ''}${esc(pname(game.players[i].id))}</span><span class="legs">${st.legsWon[i]}</span></div>
        <div class="rest">${st.winner === i ? '🏆' : rest}</div>
        <div class="co">${st.winner == null && co ? co : '&nbsp;'}</div>
        <div class="sub"><span>Ø ${num(stats[i].avg)}</span><span>Darts im Leg: ${legDarts(i)}</span><span>Letzte: ${lv ? (lv.bust ? 'Bust' : lv.total) : '–'}</span></div></div>`;
    };
    const vd = cr.darts || [];
    const history = st.visits.slice(-30).reverse().map(v => `<div><span>${esc(pname(game.players[v.p].id))} · Leg ${v.leg + 1}</span><span>${v.darts ? v.darts.map(dartLabel).join(' ') : ''}</span><b>${v.bust ? 'BUST' : v.total}${v.finish ? ' ✔' : ''}</b></div>`).join('');

    main.innerHTML = `<div class="pagehead"><div><a href="#/spiel/${id}" class="muted">← zum Spiel</a>
        <h1 style="margin-top:4px">${esc(pname(m.p1))} vs ${esc(pname(m.p2))}</h1>
        <div class="muted">${st.cfg.start} · First to ${st.cfg.legsToWin} · ${game.mode === 'online' ? 'Online (jeder an seinem Board)' : 'Am selben Board'} · Leg ${st.legNo + 1}</div></div>
      <div class="row"><span class="dot ${boardState[0] === 'connected' ? 'on' : boardState[0] === 'error' ? 'err' : ''}"></span><small>${esc(boardState[1])}</small>
        ${board ? '<button class="btn small" id="bdis">Trennen</button>' : (isPlayer || isOrga) && !finished ? '<button class="btn small primary" id="bcon">Autodarts verbinden</button>' : ''}</div></div>
    ${st.winner != null ? `<div class="hero" style="text-align:center"><h1>🏆 ${esc(pname(game.players[st.winner].id))} gewinnt ${st.legsWon[0]} : ${st.legsWon[1]}</h1><a class="btn primary" href="#/spiel/${id}">Statistik ansehen</a></div>` : ''}
    <div class="scoreboard">${pb(0)}${pb(1)}</div>
    ${st.winner == null ? `<div class="visit">${[0, 1, 2].map(i => `<div class="d ${vd[i] ? 'filled' : ''}">${vd[i] ? dartLabel(vd[i]) : ''}</div>`).join('')}
      <div class="sum">${vd.reduce((s, d) => s + dartValue(d), 0) || ''}</div></div>` : ''}
    ${allowed ? `<div class="card">
      <div class="pad">
        <button class="mod ${mod === 2 ? 'on' : ''}" data-mod="2">DOUBLE</button><button class="mod ${mod === 3 ? 'on' : ''}" data-mod="3">TRIPLE</button>
        <button data-s="25">25</button><button data-s="0">MISS</button><button class="wide" id="undo">↶ Zurück</button><button id="skip" title="Rest der Aufnahme als Miss">⏭</button>
        ${Array.from({ length: 20 }, (_, i) => `<button data-s="${i + 1}">${i + 1}</button>`).join('')}
      </div>
      <form id="fsum" class="row" style="margin-top:10px"><input name="v" type="number" min="0" max="180" inputmode="numeric" placeholder="oder ganze Aufnahme als Summe eingeben, z. B. 60" style="flex:1"><button class="btn">OK</button></form>
      <p class="muted mb0"><small>Mit Autodarts verbunden werden die Darts automatisch eingetragen. Das Tastenfeld ist zum Korrigieren da.</small></p>
    </div>` : st.winner == null ? `<div class="card" style="text-align:center"><b>${esc(pname(game.players[cr.p].id))}</b> ist am Wurf …${game.mode === 'online' && isPlayer ? ' <span class="muted">(deine Darts werden übernommen, sobald du dran bist)</span>' : ''}
      ${isPlayer && game.log.length && game.log[game.log.length - 1].by === me ? '<br><button class="btn small" id="undo" style="margin-top:8px">↶ Meinen letzten Wurf zurück</button>' : ''}</div>` : ''}
    <div class="card"><h3>Verlauf</h3><div class="history">${history || '<span class="muted">Noch keine Würfe.</span>'}</div></div>`;

    $$('[data-mod]').forEach(b => b.onclick = () => { mod = mod === +b.dataset.mod ? 1 : +b.dataset.mod; draw(); });
    $$('[data-s]').forEach(b => b.onclick = () => {
      const s = +b.dataset.s; let mm = s === 0 ? 1 : mod; if (s === 25 && mm === 3) mm = 2;
      mod = 1; act({ t: 'd', d: { s, m: mm } });
    });
    const u = $('#undo'); if (u) u.onclick = undo;
    const sk = $('#skip'); if (sk) sk.onclick = () => currentRest(replay(game)).darts.length && act({ t: 'skip' });
    const fs = $('#fsum'); if (fs) fs.onsubmit = e => { e.preventDefault(); const v = e.target.v.value; if (v === '') return; act({ t: 'v', total: +v }); };
    const bc = $('#bcon'); if (bc) bc.onclick = connectBoard;
    const bd = $('#bdis'); if (bd) bd.onclick = () => { board.disconnect(); board = null; draw(); };
  }

  function connectBoard() {
    if (board) return;
    board = new AutodartsBoard({
      onDart: d => { const st = replay(game); if (canInput(st)) act({ t: 'd', d }); },
      onTakeout: () => {
        const st = replay(game);
        if (getBoardSettings().takeoutMiss && canInput(st) && currentRest(st).darts.length) act({ t: 'skip' });
      },
      onStatus: (s, text) => { boardState = [s, text]; const dot = $('.dot'); if (dot) draw(); },
    });
    board.connect();
    draw();
  }

  // Tastatur: Esc = letzten Dart zurücknehmen
  const onKey = e => { if (e.key === 'Escape') undo(); };
  document.addEventListener('keydown', onKey);

  draw();
  if ((isPlayer || isOrga) && !finished && getBoardSettings().autoConnect) connectBoard();

  // Gegner-Würfe live übernehmen
  const unsub = db.subscribe('matches', p => {
    const row = p.new; if (!row || row.id !== id) return;
    m = row;
    if (row.status === 'done') finished = true;
    if (row.live_state && JSON.stringify(row.live_state.log) !== JSON.stringify(game.log)) { game = row.live_state; draw(); }
    else if (row.status === 'done') draw();
  });
  return () => { unsub(); document.removeEventListener('keydown', onKey); if (board) board.disconnect(); };
}
