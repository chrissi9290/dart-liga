// Partymodus (bis 8 Spieler am selben Board) und Online-Spiele in Cricket/Shanghai
import { canSee } from '../features.js';
import { db, auth, pname } from '../store.js';
import { esc, $, $$, toast, fail, confirmBox, choose, num, needLogin } from '../ui.js';
import { newMultiGame, replayMulti, multiStats, multiLabel, GAME_TYPES, CRICKET_NUMS, currentVisit, cricketMarkSymbol, SHANGHAI_MAX_ROUNDS, isMulti } from '../multigame.js';
import { visitFinal } from '../traindata.js';
import { bullOffLocal } from '../bulloff.js';
import { Counter, getBoardSettings, handInput } from '../counter.js';
import { padHtml, bindPad } from '../pad.js';
import { say } from '../caller.js';
import { dartLabel } from '../x01.js';
import { recordResult } from '../competition.js';
import { FaceChat } from '../facechat.js';

const KEY = 'oche-party';
const loadSetup = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || null; } catch { return null; } };

/* ---------------- Einrichtung ---------------- */
export async function renderSetup(main) {
  if (needLogin(main)) return;
  const prev = loadSetup();
  let list = prev?.players || [{ id: auth.user.id, name: auth.user.name }];
  const draw = () => {
    main.innerHTML = `<div class="pagehead"><h1>Partymodus</h1></div>
    <p class="muted">Bis zu 8 Spieler am selben Board – der Kamera-Zähler zählt mit. Gäste brauchen kein Konto.</p>
    <div class="grid c2">
      <div class="card"><h2>Spieler (${list.length}/8)</h2>
        <ol class="list party-players">${list.map((p, i) => `<li><span class="pnum">${i + 1}</span><b>${esc(p.name)}</b>${p.id === auth.user.id ? ' <span class="badge">du</span>' : ''}<span class="spacer"></span>
          ${i > 0 ? `<button class="btn small ghost" data-up="${i}" aria-label="nach oben">▲</button>` : ''}<button class="btn small ghost" data-rm="${i}" aria-label="entfernen">✕</button></li>`).join('')}</ol>
        ${list.length < 8 ? '<form id="fadd" class="row" style="margin-top:10px"><input name="n" required maxlength="20" placeholder="Name eines Gasts" style="flex:1"><button class="btn">Hinzufügen</button></form>' : ''}
        <div class="row" style="margin-top:10px"><button class="btn small ghost" id="shuffle">Reihenfolge auslosen</button>${!list.some(p => p.id === auth.user.id) ? '<button class="btn small ghost" id="addme">Mich hinzufügen</button>' : ''}</div></div>
      <div class="card"><h2>Spiel</h2><form id="fset">
        <div class="fields"><div><label>Spiel</label><select name="type">${Object.entries(GAME_TYPES).map(([k, v]) => `<option value="${k}" ${prev?.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
          <div><label>Legs zum Sieg</label><select name="legs">${[1, 2, 3, 4, 5].map(v => `<option ${v === (prev?.legs || 1) ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
          <div><label>Wer beginnt</label><select name="first"><option value="bull">Ausbullen</option><option value="list" ${prev?.first === 'list' ? 'selected' : ''}>Erster der Liste</option></select></div></div>
        <div class="fields x01only"><div><label>Startpunkte</label><select name="start">${[101, 301, 501, 701].map(v => `<option ${v === (prev?.start || 301) ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
          <div><label>Einstieg</label><select name="in"><option value="single">Single-In</option><option value="double" ${prev?.in === 'double' ? 'selected' : ''}>Double-In</option></select></div>
          <div><label>Ausstieg</label><select name="out"><option value="double">Double-Out</option><option value="single" ${prev?.out === 'single' ? 'selected' : ''}>Single-Out</option><option value="master" ${prev?.out === 'master' ? 'selected' : ''}>Master-Out</option></select></div></div>
        <p class="muted rules"></p>
        <button class="btn primary" ${list.length < 1 ? 'disabled' : ''}>Spiel starten</button></form></div>
    </div>`;
    const f = $('#fset');
    const rules = { x01: 'Von den Startpunkten auf genau 0 – wer zuerst checkt, gewinnt das Leg.', cricket: 'Triff 15 bis 20 und Bull je dreimal, um sie zu schließen. Weitere Treffer auf geschlossene Zahlen bringen Punkte, solange ein Gegner sie noch offen hat. Gewonnen: alles zu und die meisten Punkte.', cutthroat: 'Wie Cricket, aber deine Punkte bekommen die Gegner, die die Zahl noch offen haben. Gewonnen: alles zu und die wenigsten Punkte.', shanghai: `Runde 1 zielt auf die 1, Runde 2 auf die 2 … bis ${SHANGHAI_MAX_ROUNDS}. Single, Double und Triple der Zielzahl in einer Aufnahme ist ein Shanghai und gewinnt sofort.` };
    const sync = () => { $$('.x01only').forEach(x => x.classList.toggle('hidden', f.type.value !== 'x01')); $('.rules').textContent = rules[f.type.value]; };
    f.type.onchange = sync; sync();
    f.onsubmit = e => {
      e.preventDefault();
      sessionStorage.setItem(KEY, JSON.stringify({ players: list, type: f.type.value, legs: +f.legs.value, first: f.first.value, start: +f.start.value, in: f.in.value, out: f.out.value }));
      location.hash = '#/party/spiel';
    };
    const fa = $('#fadd'); if (fa) fa.onsubmit = e => {
      e.preventDefault(); const n = fa.n.value.trim(); if (!n) return;
      if (list.some(p => p.name.toLowerCase() === n.toLowerCase())) return toast('Den Namen gibt es schon', true);
      list = [...list, { id: 'g' + Math.random().toString(36).slice(2, 8), name: n }]; draw(); $('#fadd')?.n.focus();
    };
    $$('[data-rm]').forEach(b => b.onclick = () => { list = list.filter((_, i) => i !== +b.dataset.rm); draw(); });
    $$('[data-up]').forEach(b => b.onclick = () => { const i = +b.dataset.up; [list[i - 1], list[i]] = [list[i], list[i - 1]]; draw(); });
    $('#shuffle').onclick = () => { list = [...list].sort(() => Math.random() - .5); draw(); };
    const am = $('#addme'); if (am) am.onclick = () => { list = [{ id: auth.user.id, name: auth.user.name }, ...list].slice(0, 8); draw(); };
  };
  draw();
}

/* ---------------- Anzeige (lokal und online gleich) ---------------- */
function boardHtml(st, names) {
  const T = st.cfg.type, active = st.winner == null ? st.current : -1;
  const cv = currentVisit(st);
  const dartsRow = cv && cv.p === st.current ? cv.darts : [];
  if (T === 'cricket' || T === 'cutthroat') {
    return `<div class="cricket card"><table><thead><tr><th></th>${names.map((n, i) => `<th class="${i === active ? 'on' : ''}">${esc(n)}<small>${st.legsWon[i]} Legs</small></th>`).join('')}</tr></thead><tbody>
      ${CRICKET_NUMS.map(x => { const closedAll = st.marks.every(mk => mk[x] >= 3);
        return `<tr class="${closedAll ? 'dead' : ''}"><th>${x === 25 ? 'Bull' : x}</th>${names.map((_, i) => `<td class="${i === active ? 'on' : ''}"><span class="mk m${Math.min(3, st.marks[i][x])}">${cricketMarkSymbol(st.marks[i][x])}</span></td>`).join('')}</tr>`; }).join('')}
      <tr class="pts"><th>Punkte</th>${names.map((_, i) => `<td class="${i === active ? 'on' : ''}">${st.points[i]}</td>`).join('')}</tr></tbody></table></div>
      ${dartsBar(dartsRow, st)}`;
  }
  return `<div class="multi-grid n${Math.min(names.length, 8)}">${names.map((n, i) => `<div class="mp ${i === active ? 'on' : ''} ${st.winner === i ? 'won' : ''}">
      <div class="mp-name">${esc(n)}<span class="mp-legs">${st.legsWon[i]}</span></div>
      <div class="mp-score">${T === 'x01' ? st.rest[i] : st.points[i]}</div>
      <div class="mp-sub">${T === 'x01' ? (!st.opened[i] ? 'braucht ein Doppel zum Einstieg' : `Ø ${num(multiStats(st)[i].avg)}`) : `Runde ${Math.min(st.round, SHANGHAI_MAX_ROUNDS)} · Ziel ${Math.min(st.round, SHANGHAI_MAX_ROUNDS)}`}</div></div>`).join('')}</div>
    ${dartsBar(dartsRow, st)}`;
}
const dartsBar = (darts, st) => `<div class="darts">${[0, 1, 2].map(k => `<span class="dart ${darts[k] ? 'set' : ''}">${darts[k] ? esc(dartLabel(darts[k])) : ''}</span>`).join('')}</div>
  ${st.pendingNext ? '<div class="pull-banner">Darts ziehen …</div>' : ''}`;

function finishHtml(st, names, extra = '') {
  const ms = multiStats(st);
  const order = names.map((n, i) => i).sort((a, b) => (b === st.winner) - (a === st.winner) || st.legsWon[b] - st.legsWon[a]);
  return `<div class="card finish"><h2>${esc(names[st.winner])} gewinnt!</h2>
    <ol class="list">${order.map(i => `<li><b>${esc(names[i])}</b><span class="spacer"></span>${st.legsWon[i]} Legs${ms[i].avg ? ` · Ø ${num(ms[i].avg)}` : ''}${ms[i].mpr ? ` · MPR ${num(ms[i].mpr)}` : ''}</li>`).join('')}</ol>${extra}</div>`;
}

/* ---------------- Lokales Spiel ---------------- */
export async function renderPlay(main) {
  if (needLogin(main)) return;
  const s = loadSetup();
  if (!s?.players?.length) { location.hash = '#/party'; return; }
  const names = s.players.map(p => p.name);
  let firstStarter = 0;
  if (s.first !== 'list' && names.length > 1) {
    firstStarter = await bullOffLocal({ names });
    if (firstStarter == null) { location.hash = '#/party'; return; }
  }
  const game = newMultiGame({ type: s.type, players: s.players, start: s.start, in: s.in, out: s.out, legsToWin: s.legs, waitTakeout: true, firstStarter });
  let mod = 1, board = null, bstate = ['off', 'nicht verbunden'], saved = false;

  const act = a => {
    const before = replayMulti(game);
    if (before.winner != null) return;
    if (a.t === 'next' && !before.pendingNext) return;
    game.log.push(a);
    const st = replayMulti(game);
    const lv = st.visits[st.visits.length - 1];
    if (a.t === 'd' && lv?.done && !lv.bust && s.type === 'x01' && lv.score) say(String(lv.score));
    if (lv?.shanghai) say('Shanghai!');
    if (st.legsWon.join() !== before.legsWon.join()) say(st.winner != null ? `Game shot and the match, ${names[st.winner]}` : `Game shot, ${names[st.legs[st.legs.length - 1].winner]}`);
    draw();
  };
  const draw = () => {
    const st = replayMulti(game);
    main.innerHTML = `<div class="pagehead"><h1>${esc(multiLabel(game.cfg))}</h1><a class="btn ghost" href="#/party">Einstellungen</a></div>
      <div class="row muted" style="margin-bottom:10px"><span class="dot ${bstate[0]}"></span> Zählsystem: ${esc(bstate[1])} ${board ? '<button class="btn small ghost" id="bdis">Trennen</button>' : '<button class="btn small" id="bcon">Verbinden</button>'}</div>
      ${st.winner != null ? finishHtml(st, names, '<div class="row"><button class="btn primary" id="again">Nochmal</button><a class="btn" href="#/party">Neues Spiel</a></div>') : `
      ${boardHtml(st, names)}
      <p class="center"><b>${esc(names[st.current])}</b> ist am Wurf${s.type === 'shanghai' ? ` – Ziel: ${Math.min(st.round, SHANGHAI_MAX_ROUNDS)}` : ''}</p>
      <div class="card">${handInput() ? padHtml(mod) : `<details class="padfix"><summary>✎ Korrigieren – Dart ändern oder fehlenden Dart eintragen</summary>${padHtml(mod)}</details>`}${st.pendingNext ? '<button class="btn primary" id="nextp" style="margin-top:10px;width:100%">Nächster Spieler</button>' : ''}</div>`}`;
    const pad = main.querySelector('.pad');
    if (pad) bindPad(pad, { mod: { get: () => mod, set: v => { mod = v; } }, onDart: d => act({ t: 'd', d }), onUndo: () => { game.log.pop(); draw(); }, onSkip: () => act({ t: 'skip' }), redraw: draw });
    const np = $('#nextp'); if (np) np.onclick = () => act({ t: 'next' });
    const ag = $('#again'); if (ag) ag.onclick = () => { game.log = []; game.cfg.firstStarter = (game.cfg.firstStarter + 1) % names.length; saved = false; draw(); };
    const bc = $('#bcon'); if (bc) bc.onclick = connect;
    const bd = $('#bdis'); if (bd) bd.onclick = () => { board?.disconnect(); board = null; bstate = ['off', 'nicht verbunden']; draw(); };
    if (st.winner != null && !saved) { saved = true; saveTraining(st).catch(() => {}); }
  };
  const connect = () => {
    board = new Counter({
      onDart: d => act({ t: 'd', d }),
      onTakeout: () => { const st = replayMulti(game); visitFinal(currentVisit(st)?.darts); if (st.pendingNext) act({ t: 'next' }); else if (getBoardSettings().takeoutMiss && currentVisit(st)?.darts.length) act({ t: 'skip' }); },
      onStatus: (x, t) => { bstate = [x, t]; draw(); },
    });
    board.connect();
  };
  // Eigenes Ergebnis im Trainingsverlauf merken
  async function saveTraining(st) {
    const i = s.players.findIndex(p => p.id === auth.user.id); if (i < 0) return;
    const ms = multiStats(st)[i];
    await db.insert('training_results', { player_id: auth.user.id, mode: `party_${s.type}`, score: Math.round((ms.avg || ms.mpr || st.points[i] || 0) * 100) / 100,
      opts: { players: names.length, won: st.winner === i, type: s.type }, summary: `${multiLabel(game.cfg)} · ${names.length} Spieler · ${st.winner === i ? 'gewonnen' : `Sieger: ${names[st.winner]}`}` });
  }
  if (getBoardSettings().autoConnect) connect();
  draw();
  return () => board?.disconnect();
}

/* ---------------- Online-Spiel (Cricket & Co. in Liga, Turnier, Freundschaftsspiel) ---------------- */
export async function renderOnline(main, m, gm, { me, mySide, isPlayer, isOrga, choose: chooseFn = choose }) {
  const id = m.id;
  let game = m.live_state;
  if (!isMulti(game)) {
    if (!(isPlayer || isOrga)) { main.innerHTML = `<div class="card"><h2>Das Spiel hat noch nicht begonnen</h2><a href="#/spiel/${id}">Zurück</a></div>`; return; }
    const starter = await chooseFn('Wer beginnt? (Ausbullen)', [{ label: pname(m.p1), value: 0 }, { label: pname(m.p2), value: 1 }, { label: 'Zufall', value: Math.random() < .5 ? 0 : 1 }]);
    if (starter == null) { location.hash = `#/spiel/${id}`; return; }
    game = newMultiGame({ type: gm.type, players: [{ id: m.p1 }, { id: m.p2 }], legsToWin: gm.legsToWin, firstStarter: starter, start: gm.start, in: gm.in, out: gm.out });
    game.mode = 'online';
    m = await db.update('matches', id, { live_state: game, status: 'live', legs1: 0, legs2: 0 });
  }
  const names = () => [pname(m.p1), pname(m.p2)];
  let mod = 1, board = null, bstate = ['off', 'nicht verbunden'], finished = m.status === 'done', saving = Promise.resolve();
  const canInput = st => !finished && st.winner == null && (game.mode === 'local' ? (isPlayer || isOrga) : mySide === st.current);
  const persist = st => { saving = saving.then(() => db.update('matches', id, { live_state: game, legs1: st.legsWon[0], legs2: st.legsWon[1] })).catch(fail); return saving; };
  const act = async a => {
    const st = replayMulti(game);
    if (a.t === 'next' ? !(st.pendingNext && canInput(st)) : !canInput(st)) return a.t === 'next' ? null : toast('Du bist gerade nicht am Wurf', true);
    game.log.push(a); const after = replayMulti(game);
    draw(); await persist(after);
    if (after.winner != null) finish(after);
  };
  async function finish(st) {
    if (finished) return; finished = true;
    const ms = multiStats(st);
    const stats = ms.map((x, i) => ({ player_id: game.players[i].id, darts: x.darts, legs_won: x.legs_won, mpr: +x.mpr.toFixed(2), avg: +x.avg.toFixed(2) }));
    await saving;
    const cur = await db.get('matches', id);
    if (cur.status !== 'done') await recordResult(cur, st.legsWon[0], st.legsWon[1], stats).catch(fail);
    draw();
  }
  const draw = () => {
    const st = replayMulti(game);
    main.innerHTML = `<p><a href="#/spiel/${id}">← Zum Spiel</a></p>
      <div class="pagehead"><h1>${esc(names()[0])} gegen ${esc(names()[1])}</h1></div>
      <div class="row muted" style="margin-bottom:10px"><span class="badge">${esc(multiLabel(game.cfg))}</span>${isPlayer ? `<span class="dot ${bstate[0]}"></span> Zählsystem: ${esc(bstate[1])}` : ''}</div>
      ${st.winner != null ? finishHtml(st, names(), `<a class="btn" href="#/spiel/${id}">Zum Spiel</a>`) : `${boardHtml(st, names())}
      <p class="center"><b>${esc(names()[st.current])}</b> ist am Wurf${canInput(st) ? ' – du bist dran' : ''}</p>
      ${canInput(st) ? `<div class="card">${handInput() ? padHtml(mod) : `<details class="padfix"><summary>✎ Korrigieren – Dart ändern oder fehlenden Dart eintragen</summary>${padHtml(mod)}</details>`}${st.pendingNext ? '<button class="btn primary" id="nextp" style="margin-top:10px;width:100%">Darts gezogen</button>' : ''}</div>` : ''}`}`;
    const pad = main.querySelector('.pad');
    if (pad) bindPad(pad, { mod: { get: () => mod, set: v => { mod = v; } }, onDart: d => act({ t: 'd', d }),
      onUndo: async () => { const cv = currentVisit(replayMulti(game)); if (!cv || cv.p !== mySide && game.mode !== 'local') return toast('Nur die eigene, laufende Aufnahme lässt sich zurücknehmen', true); game.log.pop(); draw(); persist(replayMulti(game)); },
      onSkip: () => act({ t: 'skip' }), redraw: draw });
    const np = $('#nextp'); if (np) np.onclick = () => act({ t: 'next' });
  };
  if (isPlayer && !finished) {
    board = new Counter({
      onDart: d => act({ t: 'd', d }),
      onTakeout: () => { const st = replayMulti(game); visitFinal(currentVisit(st)?.darts); if (st.pendingNext) act({ t: 'next' }); else if (getBoardSettings().takeoutMiss && currentVisit(st)?.darts.length && canInput(st)) act({ t: 'skip' }); },
      onStatus: (x, t) => { bstate = [x, t]; draw(); },
    });
    board.connect();
  }
  const face = game.mode === 'online' && isPlayer && !finished && canSee('videochat') ? new FaceChat({ room: id, playerId: me, opponentId: mySide === 0 ? m.p2 : m.p1 }) : null;
  face?.watch();
  const unsub = db.subscribe('matches', p => {
    if (p.new?.id !== id) return;
    m = { ...m, ...p.new };
    if (p.new.live_state && p.new.live_state.log?.length !== game.log.length) { game = p.new.live_state; draw(); const st = replayMulti(game); if (st.winner != null && !finished) finish(st); }
    if (p.new.status === 'done') { finished = true; draw(); }
  });
  draw();
  return () => { unsub(); board?.disconnect(); face?.destroy(); };
}
