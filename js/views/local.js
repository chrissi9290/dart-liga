// Lokales X01-Spiel am eigenen Board: mit Gästen (ohne Konto) oder gegen den Computer.
// Läuft nur in diesem Browser; wenn du selbst mitspielst, landet das Ergebnis in deinem Trainingsverlauf.
import { db, auth } from '../store.js';
import { esc, $, $$, toast, fail, confirmBox, num, needLogin } from '../ui.js';
import { newGame, replay, validateAction, currentRest, computeStats, dartLabel } from '../x01.js';
import { AutodartsBoard, getBoardSettings } from '../autodarts.js';
import { LEVELS, botDart } from '../bot.js';
import { padHtml, bindPad } from '../pad.js';
import { tvScoreboard, visitBoxes, announceFlash } from '../scoreboard.js';
import { camImgHtml } from '../camera.js';

export const encOpts = o => Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
const dec = s => Object.fromEntries((s || '').split('&').filter(Boolean).map(p => { const [k, v] = p.split('='); return [k, decodeURIComponent(v || '')]; }));

export async function render(main, optStr) {
  if (needLogin(main)) return;
  const o = dec(optStr);
  const level = +o.bot || 0;
  const L = level ? (LEVELS.find(l => l.level === level) || LEVELS[3]) : null;
  const names = [o.p1 || auth.user.name, level ? `Computer (Level ${level})` : (o.p2 || 'Gast')];
  const meIdx = !o.p1 || o.p1 === auth.user.name ? 0 : -1;
  const game = newGame({ start: +o.start || 501, legsToWin: +o.legs || 2, out: o.out || 'double', players: [{ id: 'a' }, { id: 'b' }],
    firstStarter: o.first === '1' ? 1 : o.first === '0' ? 0 : (Math.random() < .5 ? 0 : 1) });
  let mod = 1, board = null, bstate = ['off', 'nicht verbunden'], timer = null, saved = false, stopped = false, forfeit = null, myCam = 0, built = false;

  const isBotTurn = st => level && st.winner == null && currentRest(st).p === 1;
  const canInput = st => st.winner == null && forfeit == null && !isBotTurn(st);

  const act = a => {
    const st = replay(game);
    if (!canInput(st)) return;
    const err = validateAction(st, a); if (err) return toast(err, true);
    game.log.push(a);
    announceFlash(st, replay(game));
    step();
  };
  const step = () => {
    const st = replay(game);
    draw(st);
    if (st.winner != null) return finish(st);
    if (isBotTurn(st) && forfeit == null) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (stopped) return;
        const s2 = replay(game); if (!isBotTurn(s2) || forfeit != null) return;
        const cr = currentRest(s2);
        game.log.push({ t: 'd', d: botDart(cr.rest, cr.dartsLeft, level, game.cfg.out) });
        announceFlash(s2, replay(game));
        step();
      }, 900);
    }
  };
  const finish = async (st, forfeitIdx = null) => {
    if (saved || meIdx < 0) return; saved = true;
    const s = computeStats(st)[meIdx];
    const won = forfeitIdx != null ? forfeitIdx !== meIdx : st.winner === meIdx;
    const score = forfeitIdx != null ? (forfeitIdx === 0 ? `0:${game.cfg.legsToWin}` : `${game.cfg.legsToWin}:0`) : `${st.legsWon[0]}:${st.legsWon[1]}`;
    try {
      await db.insert('training_results', { player_id: auth.user.id, mode: level ? 'bot' : 'local', opts: { level, start: game.cfg.start, legs: game.cfg.legsToWin }, score: +s.avg.toFixed(2),
        summary: `${won ? 'Sieg' : 'Niederlage'} ${score} gegen ${names[1]}${forfeitIdx != null ? ' (abgebrochen)' : ''} · Ø ${num(s.avg)}` });
    } catch (e) { fail(e); }
  };
  const undo = () => {
    clearTimeout(timer);
    const st = replay(game); if (st.winner != null || forfeit != null || !game.log.length) return;
    if (!level) { game.log.pop(); return step(); }
    let removedMine = false; // Bot-Würfe nach dem letzten eigenen Dart fallen mit weg
    while (game.log.length && !removedMine) {
      const before = replay({ ...game, log: game.log.slice(0, -1) });
      const wasMine = currentRest(before).p === 0;
      game.log.pop(); if (wasMine) removedMine = true;
    }
    step();
  };
  const abort = async () => {
    const st = replay(game);
    let loser = 0;
    if (!level) {
      const { choose } = await import('../ui.js');
      loser = await choose('Wer gibt auf?', [{ label: names[0], value: 0 }, { label: names[1], value: 1 }]);
      if (loser == null) return;
    }
    if (!await confirmBox(`Spiel abbrechen? ${names[loser]} gibt auf.`)) return;
    if (!await confirmBox(`Letzte Bestätigung: ${names[1 - loser]} gewinnt ${game.cfg.legsToWin} : 0.`)) return;
    forfeit = loser; clearTimeout(timer);
    finish(st, loser); draw(st);
  };

  const draw = st => {
    if (!built) {
      main.innerHTML = `<div id="lg-head"></div><div id="lg-banner"></div><div class="game-grid"><div class="game-main" id="lg-main"></div>
        <div class="game-side"><div class="card cam-card" id="lg-cam"></div></div></div>`;
      built = true; drawCam();
    }
    const done = st.winner != null || forfeit != null;
    const winIdx = forfeit != null ? 1 - forfeit : st.winner;
    $('#lg-head', main).innerHTML = `<div class="pagehead"><div><a href="#/spielen" class="muted">← Spielen</a>
      <h1 style="margin-top:4px">${level ? '🤖 ' : ''}${esc(names[0])} gegen ${esc(names[1])}</h1>
      <div class="muted">${level ? `Computer-Gegner mit Ø ca. ${L.avg}` : 'Lokales Spiel am selben Board'}</div></div>
      <div class="row"><span class="dot ${bstate[0] === 'connected' ? 'on' : bstate[0] === 'error' ? 'err' : ''}"></span><small>${esc(bstate[1])}</small>
      ${board ? '' : '<button class="btn small primary" id="bcon">Autodarts verbinden</button>'}
      ${!done ? '<button class="btn small danger" id="abort">Spiel abbrechen</button>' : ''}</div></div>`;
    $('#lg-banner', main).innerHTML = done ? `<div class="hero" style="text-align:center"><h1>🏆 ${esc(names[winIdx])} gewinnt ${forfeit != null ? `${game.cfg.legsToWin} : 0` : `${st.legsWon[0]} : ${st.legsWon[1]}`}</h1>
      ${forfeit != null ? `<p class="muted">${esc(names[forfeit])} hat aufgegeben.</p>` : ''}
      <div class="row" style="justify-content:center"><button class="btn primary" id="again">Revanche</button><a class="btn" href="#/spielen">Zurück</a></div></div>` : '';
    const cr = currentRest(st);
    $('#lg-main', main).innerHTML = `${tvScoreboard(st, names, { caption: `${game.cfg.start} · First to ${game.cfg.legsToWin} · Leg ${st.legNo + 1}` })}
      ${!done ? visitBoxes(st) : ''}
      ${!done ? (canInput(st) ? `<div class="card"><p class="muted" style="margin-top:0">Am Wurf: <b style="color:var(--white)">${esc(names[cr.p])}</b></p>${padHtml(mod)}</div>` : '<div class="card" style="text-align:center">🤖 Der Computer wirft …</div>') : ''}
      <div class="card"><h3>Verlauf</h3><div class="history">${st.visits.slice(-20).reverse().map(v => `<div><span>${esc(names[v.p])} · Leg ${v.leg + 1}</span><span>${v.darts ? v.darts.map(dartLabel).join(' ') : ''}</span><b>${v.bust ? 'Bust' : v.total}</b></div>`).join('') || '<span class="muted">Noch keine Würfe.</span>'}</div></div>`;
    bindPad(main, { mod: { get: () => mod, set: v => mod = v }, onDart: d => act({ t: 'd', d }), onUndo: undo,
      onSkip: () => { const s = replay(game); if (canInput(s) && currentRest(s).darts.length) act({ t: 'skip' }); }, redraw: () => draw(replay(game)) });
    const bc = $('#bcon', main); if (bc) bc.onclick = connect;
    const ab = $('#abort', main); if (ab) ab.onclick = abort;
    const ag = $('#again', main); if (ag) ag.onclick = () => { stop(); render(main, optStr).then(fn => { inner = fn; }); };
  };
  const drawCam = () => {
    $('#lg-cam', main).innerHTML = `<div class="cam-stage">${camImgHtml(myCam, 'cam-big')}<div class="cam-label">Board · Kamera ${myCam + 1}</div></div>
      <div class="row cam-tools">${[0, 1, 2].map(i => `<button class="btn small ${i === myCam ? 'primary' : ''}" data-cam="${i}">Kamera ${i + 1}</button>`).join('')}</div>`;
    $$('[data-cam]', main).forEach(b => b.onclick = () => { myCam = +b.dataset.cam; drawCam(); });
  };
  const connect = () => {
    if (board) return;
    board = new AutodartsBoard({
      onDart: d => { if (canInput(replay(game))) act({ t: 'd', d }); },
      onTakeout: () => { const s = replay(game); if (getBoardSettings().takeoutMiss && canInput(s) && currentRest(s).darts.length) act({ t: 'skip' }); },
      onStatus: (s, text) => { bstate = [s, text]; draw(replay(game)); },
    });
    board.connect();
  };
  let inner = null;
  const stop = () => { stopped = true; clearTimeout(timer); if (board) board.disconnect(); board = null; };
  step();
  if (getBoardSettings().autoConnect) connect();
  return () => { stop(); inner && inner(); };
}
