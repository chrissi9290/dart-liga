// Lokales X01-Spiel am eigenen Board: mit Gästen (ohne Konto) oder gegen den Computer.
// Läuft nur in diesem Browser; wenn du selbst mitspielst, landet das Ergebnis in deinem Trainingsverlauf.
import { CONFIG } from '../config.js';
import { db, auth, refreshPlayers } from '../store.js';
import { esc, $, $$, toast, fail, confirmBox, num, needLogin, choose } from '../ui.js';
import { newGame, replay, validateAction, currentRest, computeStats, dartLabel, dartValue, fixVisit, matchTarget, modeLabel, progressLabel } from '../x01.js';
import { visitFinal } from '../traindata.js';
import { bullOffLocal } from '../bulloff.js';
import { Counter, getBoardSettings } from '../counter.js';
import { LEVELS, PLACEMENT, botDartSigma } from '../bot.js';
import { padHtml, bindPad } from '../pad.js';
import { sideBySide, boardDarts, announceFlash } from '../scoreboard.js';
import { Pip } from '../pip.js';
import { editVisit } from '../correct.js';
import { callVisit } from '../caller.js';
import { checkVisit, refereeHtml } from '../referee.js';
import { aiCheck, aiAvailable } from '../aicheck.js';

export const encOpts = o => Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
const dec = s => Object.fromEntries((s || '').split('&').filter(Boolean).map(p => { const [k, v] = p.split('='); return [k, decodeURIComponent(v || '')]; }));

export async function render(main, optStr) {
  if (needLogin(main)) return;
  const o = dec(optStr);
  const placement = o.placement === '1';
  const level = placement ? 0 : (+o.bot || 0);
  const L = level ? (LEVELS.find(l => l.level === level) || LEVELS[3]) : null;
  const botSigma = placement ? PLACEMENT.sigma : L ? L.sigma : null;
  if (placement) { o.start = 501; o.legs = PLACEMENT.legs; o.out = 'double'; o.p1 = ''; }
  const names = [o.p1 || auth.user.name, placement ? `Einstufungs-Bot (Ø ${PLACEMENT.avg})` : level ? `Computer (Level ${level})` : (o.p2 || 'Gast')];
  const meIdx = !o.p1 || o.p1 === auth.user.name ? 0 : -1;
  let first = o.first === '1' ? 1 : o.first === '0' ? 0 : null;
  if (first == null && botSigma == null) {           // zwei Menschen am Board: ausbullen
    first = await bullOffLocal({ names });
    if (first == null) { location.hash = '#/spielen'; return; }
  }
  if (first == null) first = Math.random() < .5 ? 0 : 1;
  const game = newGame({ start: +o.start || 501, legsToWin: +o.legs || 2, setsToWin: +o.sets || 0, out: o.out || 'double', players: [{ id: 'a' }, { id: 'b' }],
    firstStarter: first, ...(getBoardSettings().mode === 'hand' ? { waitTakeout: false } : {}) });
  let placementResult = null;
  const hand = getBoardSettings().mode === 'hand';
  let mod = 1, manual = hand, board = null, bstate = ['off', 'nicht verbunden'], timer = null, saved = false, stopped = false, forfeit = null;
  const pip = new Pip();
  main.classList.add('has-pip');

  const isBotTurn = st => botSigma != null && st.winner == null && currentRest(st).p === 1;
  const canInput = st => st.winner == null && forfeit == null && !isBotTurn(st);

  const act = async a => {
    const st = replay(game);
    if (a.t === 'next') { if (st.pendingNext && forfeit == null) { game.log.push(a); step(); } return; }
    if (!canInput(st)) return;
    const err = validateAction(st, a); if (err) return toast(err, true);
    if (a.t === 'v' && a.total === st.rest[st.current]) {
      const n = await choose('Mit wie vielen Darts ausgecheckt?', [{ label: '3', value: 3 }, { label: '2', value: 2 }, { label: '1', value: 1 }]);
      if (!n) return; a.n = n;
    }
    game.log.push(a);
    const after = replay(game);
    announceFlash(st, after); callVisit(st, after, names, a);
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
        if (cr.pending) { game.log.push({ t: 'next' }); return step(); } // Bot zieht seine Darts
        game.log.push({ t: 'd', d: botDartSigma(cr.rest, cr.dartsLeft, botSigma, game.cfg.out) });
        const after = replay(game);
        announceFlash(s2, after); callVisit(s2, after, names);
        step();
      }, 900);
    }
  };
  const finish = async (st, forfeitIdx = null) => {
    if (saved || meIdx < 0) return; saved = true;
    const s = computeStats(st)[meIdx];
    const won = forfeitIdx != null ? forfeitIdx !== meIdx : st.winner === meIdx;
    const score = forfeitIdx != null ? (forfeitIdx === 0 ? `0:${matchTarget(game.cfg)}` : `${matchTarget(game.cfg)}:0`) : `${st.score[0]}:${st.score[1]}`;
    if (placement && forfeitIdx == null) {
      try {
        await db.update('profiles', auth.user.id, { placement_avg: +s.avg.toFixed(2), placement_at: new Date().toISOString() });
        await refreshPlayers();
        placementResult = s.avg; draw(st);
      } catch (e) { fail(e); }
    }
    try {
      const myDarts = st.visits.filter(v => v.p === meIdx && v.darts).flatMap(v => v.darts).slice(-300);
      await db.insert('training_results', { player_id: auth.user.id, mode: placement ? 'placement' : level ? 'bot' : 'local', opts: { level, start: game.cfg.start, legs: game.cfg.legsToWin, darts: myDarts }, score: +s.avg.toFixed(2),
        summary: `${won ? 'Sieg' : 'Niederlage'} ${score} gegen ${names[1]}${forfeitIdx != null ? ' (abgebrochen)' : ''} · Ø ${num(s.avg)}` });
    } catch (e) { fail(e); }
  };
  const undo = () => {
    clearTimeout(timer);
    const st = replay(game); if (st.winner != null || forfeit != null || !game.log.length) return;
    if (botSigma == null) { game.log.pop(); return step(); }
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
    if (botSigma == null) {
      const { choose } = await import('../ui.js');
      loser = await choose('Wer gibt auf?', [{ label: names[0], value: 0 }, { label: names[1], value: 1 }]);
      if (loser == null) return;
    }
    if (!await confirmBox(`Spiel abbrechen? ${names[loser]} gibt auf.`)) return;
    if (!await confirmBox(`Letzte Bestätigung: ${names[1 - loser]} gewinnt ${matchTarget(game.cfg)} : 0.`)) return;
    forfeit = loser; clearTimeout(timer);
    finish(st, loser); draw(st);
  };

  const correct = async () => {
    const st = replay(game);
    let vi = -1; for (let i = st.visits.length - 1; i >= 0; i--) { const v = st.visits[i]; if (v.darts && (botSigma == null || v.p === 0)) { vi = i; break; } }
    if (vi < 0) return toast('Es gibt noch keine Aufnahme zum Korrigieren', true);
    clearTimeout(timer);
    const v = st.visits[vi];
    const nd = await editVisit(v.darts, `Aufnahme von ${names[v.p]} korrigieren`);
    if (nd) { game.log = fixVisit(game, vi, nd, 'local'); toast('Korrigiert'); }
    step();
  };
  const draw = st => {
    const done = st.winner != null || forfeit != null;
    const winIdx = forfeit != null ? 1 - forfeit : st.winner;
    const cr = currentRest(st);
    const allowed = canInput(st);
    main.innerHTML = `<div class="pagehead"><div><a href="#/spielen" class="muted">← Spielen</a>
      <h1 style="margin-top:4px">${botSigma != null ? '🤖 ' : ''}${esc(names[0])} gegen ${esc(names[1])}</h1>
      <div class="muted">${placement ? 'Einstufungsspiel: Best of 5 gegen einen Bot mit Ø 65 – dein Average bestimmt deine Liga' : level ? `Computer-Gegner mit Ø ca. ${L.avg}` : 'Lokales Spiel am selben Board'}</div></div>
      ${hand ? '<div class="row"><span class="badge">⌨ Eingabe per Hand</span> <a class="btn small ghost" href="#/board">Zählung</a></div></div>' : `<div class="row"><span class="dot ${bstate[0] === 'connected' ? 'on' : bstate[0] === 'error' ? 'err' : ''}"></span><small>${esc(bstate[1])}</small>
      ${board ? '' : '<button class="btn small primary" id="bcon">Zähler starten</button>'}</div></div>`}
    ${done ? `<div class="hero" style="text-align:center"><h1>🏆 ${esc(names[winIdx])} gewinnt ${forfeit != null ? `${matchTarget(game.cfg)} : 0` : `${st.score[0]} : ${st.score[1]}`}</h1>
      ${forfeit != null ? `<p class="muted">${esc(names[forfeit])} hat aufgegeben.${placement ? ' Ohne fertiges Spiel gibt es keine Einstufung.' : ''}</p>` : ''}
      ${placementResult != null ? `<p style="font-size:1.3rem">Deine Einstufung: <b style="color:var(--gold)">Ø ${num(placementResult)}</b> – damit kannst du dich jetzt für eine Saison anmelden.</p>` : ''}
      <div class="row" style="justify-content:center"><button class="btn primary" id="again">Revanche</button><a class="btn" href="#/spielen">Zurück</a></div></div>` : ''}
    ${sideBySide(st, names, { caption: `${game.cfg.start} · ${modeLabel(game.cfg)} · ${progressLabel(st)}` })}
    ${!done ? `<div class="visit big">${[0, 1, 2].map(i => `<div class="d ${cr.darts[i] ? 'filled' : ''}">${cr.darts[i] ? dartLabel(cr.darts[i]) : ''}</div>`).join('')}<div class="sum">${cr.darts.reduce((a, d) => a + dartValue(d), 0) || ''}</div></div>
      ${cr.pending && !isBotTurn(st) ? `<div class="pull-banner"><span><b>${esc(names[cr.p])}</b>: Darts ziehen – vorher kannst du noch korrigieren.</span><button class="btn primary" id="weiter">Weiter ➜</button></div>`
        : `<p style="text-align:center;margin:0 0 8px">${isBotTurn(st) ? '🤖 Der Computer wirft …' : `<b>${esc(names[cr.p])}</b> ist am Wurf`}</p>`}
      ${(() => { let v = null; for (let i = st.visits.length - 1; i >= 0; i--) if (st.visits[i].darts?.length) { v = st.visits[i]; break; }
        return v && (v.leg === st.legNo || v.finish) ? refereeHtml(checkVisit(v, { finishDart: v.finish }), { canAi: aiAvailable() }) : ''; })()}
      <div class="actionbar"><button class="btn" id="corr">✎ Korrigieren</button><button class="btn" id="undo">↶ Rückgängig</button>
        ${allowed ? `<button class="btn ${manual ? 'primary' : ''}" id="man">⌨ ${hand ? (manual ? 'Eingabe ausblenden' : 'Eingabe zeigen') : 'Per Hand eingeben'}</button>` : ''}<button class="btn danger" id="abort">Spiel abbrechen</button></div>
      ${allowed && manual ? `<div class="card"><form id="fsum" class="row sumform" style="margin-bottom:12px"><input name="v" type="number" min="0" max="180" inputmode="numeric" placeholder="Summe der Aufnahme, z. B. 60" style="flex:1"><button class="btn primary">Eintragen</button></form>
        <p class="muted" style="margin:0 0 8px"><small>Oder Dart für Dart:</small></p>${padHtml(mod)}</div>` : ''}
      ${allowed && !hand && !manual && bstate[0] === 'error' && !isBotTurn(st) ? `<div class="ad-need"><b>Der Zähler läuft gerade nicht.</b> ${esc(bstate[1])} Du kannst jederzeit per Hand eingeben.${board ? '' : ' <button class="btn small primary" id="bcon2">Zähler starten</button>'}</div>` : ''}` : ''}
    <div class="card"><h3>Verlauf</h3><div class="history">${st.visits.slice(-20).reverse().map(v => `<div><span>${esc(names[v.p])} · Leg ${v.leg + 1}</span><span>${v.darts ? v.darts.map(dartLabel).join(' ') : ''}</span><b>${v.bust ? 'Bust' : v.total}</b></div>`).join('') || '<span class="muted">Noch keine Würfe.</span>'}</div></div>`;
    bindPad(main, { mod: { get: () => mod, set: v => mod = v }, onDart: d => act({ t: 'd', d }), onUndo: undo,
      onSkip: () => { const s = replay(game); if (canInput(s) && currentRest(s).darts.length) act({ t: 'skip' }); }, redraw: () => draw(replay(game)) });
    const on = (sel, fn) => { const el = $(sel, main); if (el) el.onclick = fn; };
    on('#bcon', connect); on('#abort', abort); on('#corr', correct); on('#undo', undo);
    on('#weiter', () => act({ t: 'next' }));
    on('#refcorr', correct);
    on('#aicheck', () => { let v = null; const s2 = replay(game); for (let i = s2.visits.length - 1; i >= 0; i--) if (s2.visits[i].darts?.length) { v = s2.visits[i]; break; } if (v) aiCheck({ darts: v.darts, cam: 0 }); });
    on('#bcon2', connect);
    on('#man', () => { manual = !manual; draw(replay(game)); });
    const fs = $('#fsum', main); if (fs) fs.onsubmit = e => { e.preventDefault(); const v = e.target.v.value; if (v === '') return; act({ t: 'v', total: +v }); };
    on('#again', () => { stop(); render(main, optStr).then(fn => { inner = fn; }); });
    pip.update({ darts: boardDarts(st) });
  };
  const connect = () => {
    if (board) return;
    board = new Counter({
      onDart: d => { if (canInput(replay(game))) act({ t: 'd', d }); },
      onTakeout: () => {
        const s = replay(game);
        visitFinal(currentRest(s).darts);
        if (s.pendingNext && canInput(s)) return act({ t: 'next' }); // Darts gezogen → Gegner ist dran
        if (getBoardSettings().takeoutMiss && canInput(s) && currentRest(s).darts.length) act({ t: 'skip' });
      },
      onStatus: (s, text) => { bstate = [s, text]; draw(replay(game)); },
    });
    board.connect();
  };
  let inner = null;
  const stop = () => { stopped = true; clearTimeout(timer); if (board) board.disconnect(); board = null; pip.destroy(); main.classList.remove('has-pip'); };
  step();
  if (!hand && getBoardSettings().autoConnect) connect();
  return () => { stop(); inner && inner(); };
}
