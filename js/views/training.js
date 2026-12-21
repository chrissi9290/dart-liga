import { db, auth, pname, players } from '../store.js';
import { placementCard, myPlacement } from '../placement.js';
import { esc, $, $$, toast, fail, openModal, fmtDT, num, autoRefresh, confirmBox, needLogin } from '../ui.js';
import { MODES, newTraining, replay, optsText, compare, DAILY_PLAN, newSeed } from '../training.js';
import { Counter, getBoardSettings, handInput } from '../counter.js';
import { dartLabel, dartValue } from '../x01.js';
import { LEVELS } from '../bot.js';
import { padHtml, bindPad } from '../pad.js';
import { boardStatusWidget } from './board.js';
import { analyze } from '../coach.js';
import { challengeFor, weekBoard, weekKey, weekEnd, weeklyWinners } from '../weekly.js';
import { countdownHtml } from '../ui.js';
import { loadFriends, opponentPickerHtml, resolveOpponent } from '../social.js';

const modeName = m => ({ bot: 'Gegen Computer', local: 'Spiel mit Gästen', placement: 'Einstufungsspiel', plan: '🧠 Trainingsplan', daily: '📅 Tagestraining' })[m] || MODES[m]?.name || m;
const enc = o => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
const dec = s => Object.fromEntries((s || '').split('&').filter(Boolean).map(p => { const [k, v] = p.split('='); const d = decodeURIComponent(v); return [k, isNaN(d) ? d : +d]; }));
const sameOpts = (a, b) => JSON.stringify(Object.entries(a || {}).sort()) === JSON.stringify(Object.entries(b || {}).sort());

/* =================== Übersicht =================== */
export async function renderHome(main) {
  if (needLogin(main)) return;
  const me = auth.user.id;
  let lbMode = 'atc', lbOpts = { ...MODES.atc.defaults }, plan = null;
  const draw = async () => {
    const [results, duels, fr] = await Promise.all([db.list('training_results'), db.list('training_duels'), loadFriends()]);
    const mine = results.filter(r => r.player_id === me).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    if (!plan) plan = await analyze(me).catch(() => null);
    const best = (mode, opts) => {
      const rs = mine.filter(r => r.mode === mode && (!opts || sameOpts(r.opts, opts)));
      return rs.length ? rs.reduce((a, r) => compare(mode, +r.score, +a.score) > 0 ? r : a) : null;
    };
    const myDuels = duels.filter(d => d.p1 === me || d.p2 === me);
    const invites = myDuels.filter(d => d.status === 'invited' && d.p2 === me);
    const pending = myDuels.filter(d => d.status === 'invited' && d.p1 === me);
    const running = myDuels.filter(d => d.status === 'running');
    const doneDuels = myDuels.filter(d => d.status === 'done').sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 5);
    const today = new Date().toDateString();
    const dailyDone = mine.some(r => r.mode === 'daily' && new Date(r.created_at).toDateString() === today);

    // Bestenliste: bestes Ergebnis je Spieler für gewählten Modus + Optionen
    const lbRows = new Map();
    results.filter(r => r.mode === lbMode && sameOpts(r.opts, lbOpts)).forEach(r => {
      const cur = lbRows.get(r.player_id);
      if (!cur || compare(lbMode, +r.score, +cur.score) > 0) lbRows.set(r.player_id, r);
    });
    const lb = [...lbRows.values()].sort((a, b) => compare(lbMode, +b.score, +a.score)).slice(0, 10);

    main.innerHTML = `<div class="pagehead"><h1>Training</h1><div class="row" id="bstat"></div></div>
    ${myPlacement() == null ? placementCard() : ''}
    ${invites.length ? `<div class="card" style="border-color:var(--gold)"><h2>⚔️ Duell-Einladungen</h2><ul class="list">${invites.map(d => `<li>
      <div><b>${esc(pname(d.p1))}</b> fordert dich heraus: <b>${esc(MODES[d.mode].name)}</b><br><small class="muted">${esc(optsText(d.mode, d.opts))}</small></div><span class="spacer"></span>
      <button class="btn primary small" data-acc="${d.id}">Annehmen</button><button class="btn small" data-dec="${d.id}">Ablehnen</button></li>`).join('')}</ul></div>` : ''}
    ${running.length ? `<div class="card"><h2>Laufende Duelle</h2><ul class="list">${running.map(d => `<li><div>${esc(MODES[d.mode].name)} gegen <b>${esc(pname(d.p1 === me ? d.p2 : d.p1))}</b></div><span class="spacer"></span><a class="btn primary small" href="#/training/duell/${d.id}">Weiterspielen</a></li>`).join('')}</ul></div>` : ''}

    <div class="grid c2">
      ${weeklyCard(results, me)}
      ${planCard(plan)}
    </div>
    <div class="grid c2">
      <div class="card"><h2>📅 Tagestraining</h2>
        <p class="muted">Automatisches Programm – die Übungen laufen nacheinander, am Ende gibt es eine Auswertung.</p>
        <ol style="margin:0 0 12px;padding-left:20px">${DAILY_PLAN.map(p => `<li>${esc(MODES[p.mode].name)} <small class="muted">${esc(optsText(p.mode, { ...MODES[p.mode].defaults, ...p.opts }))}</small></li>`).join('')}</ol>
        <div class="row"><a class="btn primary" href="#/training/tag">${dailyDone ? 'Nochmal trainieren' : 'Tagestraining starten'}</a>${dailyDone ? '<span class="badge green">heute erledigt ✔</span>' : ''}</div>
      </div>
      <div class="card"><h2>🤖 Gegen den Computer</h2>
        <form id="fbot">
          <div class="fields"><div><label>Stärke</label><select name="level">${LEVELS.map(l => `<option value="${l.level}" ${l.level === 4 ? 'selected' : ''}>Level ${l.level} – Ø ca. ${l.avg}</option>`).join('')}</select></div>
            <div><label>Spiel</label><select name="start"><option>501</option><option>301</option></select></div>
            <div><label>Legs</label><select name="legs">${[1, 2, 3, 4, 5].map(v => `<option value="${v}" ${v === 2 ? 'selected' : ''}>First to ${v}</option>`).join('')}</select></div></div>
          <div class="row" style="margin-top:12px"><button class="btn primary">Spiel starten</button></div>
        </form>
      </div>
    </div>

    <h2>Trainingsspiele</h2>
    <div class="grid c3">${Object.entries(MODES).map(([k, M]) => {
      const b = best(k);
      return `<div class="card" style="margin:0"><h3>${M.icon} ${esc(M.name)}</h3><p class="muted" style="min-height:4.2em">${esc(M.desc)}</p>
        <div class="row between"><small class="muted">${b ? `Rekord: <b style="color:var(--gold)">${esc(fmtScore(k, b.score))}</b>` : 'noch kein Ergebnis'}</small>
        <button class="btn primary small" data-start="${k}">Starten</button></div></div>`;
    }).join('')}</div>

    <div class="grid c2" style="margin-top:16px">
      <div class="card"><h2>⚔️ Online-Duell</h2>
        <p class="muted">Beide spielen dieselbe Übung (gleiche Zufallszahlen) an ihrem Board – ihr seht euch live.</p>
        <form id="fduel">
          ${opponentPickerHtml(fr.friends)}
          <div class="fields" style="margin-top:12px">
            <div><label>Übung</label><select name="mode">${Object.entries(MODES).map(([k, M]) => `<option value="${k}">${esc(M.name)}</option>`).join('')}</select></div></div>
          <div class="row" style="margin-top:12px"><button class="btn primary">Herausfordern</button></div>
        </form>
        ${pending.length ? `<p class="muted" style="margin-top:12px">Wartet auf Antwort: ${pending.map(d => `${esc(pname(d.p2))} (${esc(MODES[d.mode].name)}) <a href="javascript:void 0" data-cancel="${d.id}">zurückziehen</a>`).join(', ')}</p>` : ''}
        ${doneDuels.length ? `<h3 style="margin-top:14px">Letzte Duelle</h3><ul class="list">${doneDuels.map(d => {
          const opp = d.p1 === me ? d.p2 : d.p1, won = d.winner === me, draw = !d.winner;
          return `<li><span>${esc(MODES[d.mode].name)} vs ${esc(pname(opp))}</span><span class="spacer"></span><span class="badge ${draw ? '' : won ? 'green' : 'red'}">${draw ? 'Unentschieden' : won ? 'gewonnen' : 'verloren'}</span></li>`;
        }).join('')}</ul>` : ''}
      </div>
      <div class="card"><h2>🏆 Bestenliste</h2>
        <div class="fields"><div><select id="lbmode">${Object.entries(MODES).map(([k, M]) => `<option value="${k}" ${k === lbMode ? 'selected' : ''}>${esc(M.name)}</option>`).join('')}</select></div>
          ${(MODES[lbMode].options || []).map(o => `<div><select data-lbopt="${o.key}">${o.choices.map(([v, t]) => `<option value="${v}" ${String(v) === String(lbOpts[o.key]) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`).join('')}</div>
        ${lb.length ? `<table style="margin-top:10px"><tbody>${lb.map((r, i) => `<tr class="${r.player_id === me ? 'me' : ''}"><td>${['🥇', '🥈', '🥉'][i] || i + 1}</td><td><a href="#/statistik/${r.player_id}">${esc(pname(r.player_id))}</a></td><td class="num"><b>${esc(fmtScore(lbMode, r.score))}</b></td><td class="num"><small class="muted">${new Date(r.created_at).toLocaleDateString('de-DE')}</small></td></tr>`).join('')}</tbody></table>` : '<div class="empty" style="margin-top:10px">Noch keine Ergebnisse.</div>'}
      </div>
    </div>

    <div class="card"><h2>Meine letzten Trainings</h2>
      ${mine.length ? `<div class="tablewrap"><table><tbody>${mine.slice(0, 15).map(r => `<tr><td>${r.mode === 'daily' ? '📅 Tagestraining' : esc(modeName(r.mode))}<br><small class="muted">${esc(MODES[r.mode] ? optsText(r.mode, r.opts) : '')}</small></td>
        <td>${esc(r.summary || '')}${r.duel_id ? ' <span class="badge">Duell</span>' : ''}</td><td class="num"><small class="muted">${fmtDT(r.created_at)}</small></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Noch kein Training gespeichert.</div>'}
    </div>`;

    $$('[data-start]').forEach(b => b.onclick = () => optionsDialog(b.dataset.start, opts => { location.hash = `#/training/spiel/${b.dataset.start}/${enc(opts)}`; }));
    $('#fbot').onsubmit = e => { e.preventDefault(); const f = e.target; location.hash = `#/lokal/${enc({ bot: f.level.value, start: f.start.value, legs: f.legs.value })}`; };
    $('#fduel').onsubmit = e => {
      e.preventDefault(); const f = e.target;
      let opp; try { opp = resolveOpponent(f); } catch (err) { return fail(err); }
      optionsDialog(f.mode.value, async opts => {
        try {
          await db.insert('training_duels', { mode: f.mode.value, opts, seed: newSeed(), p1: me, p2: opp, status: 'invited' });
          toast(`Herausforderung an ${pname(opp)} gesendet`);
        } catch (err) { fail(err); }
      }, 'Herausfordern');
    };
    $$('[data-acc]').forEach(b => b.onclick = async () => { try { await db.update('training_duels', b.dataset.acc, { status: 'running' }); location.hash = `#/training/duell/${b.dataset.acc}`; } catch (e) { fail(e); } });
    $$('[data-dec]').forEach(b => b.onclick = () => db.update('training_duels', b.dataset.dec, { status: 'declined' }).catch(fail));
    $$('[data-cancel]').forEach(b => b.onclick = () => db.remove('training_duels', b.dataset.cancel).catch(fail));
    $('#lbmode').onchange = e => { lbMode = e.target.value; lbOpts = { ...MODES[lbMode].defaults }; draw(); };
    $$('[data-lbopt]').forEach(s => s.onchange = () => { lbOpts[s.dataset.lbopt] = isNaN(s.value) ? s.value : +s.value; draw(); });
    stopW(); stopW = boardStatusWidget($('#bstat'));
  };
  let stopW = () => {};
  await draw();
  const stopR = autoRefresh(['training_results', 'training_duels'], draw);
  return () => { stopR(); stopW(); };
}

function weeklyCard(results, me) {
  const c = challengeFor();
  const board = weekBoard(results, c.key);
  const myBest = board.find(r => r.player_id === me);
  const last = weeklyWinners(results)[0];
  const href = `#/training/spiel/${c.mode}/${enc(c.opts)}`;
  return `<div class="card" style="border-left:4px solid var(--gold)"><div class="row between"><h2 class="mb0">🗓️ Wochen-Challenge</h2>${countdownHtml(weekEnd(), 'endet: ')}</div>
    <p style="margin:8px 0 4px;font-family:var(--cond);font-size:1.5rem;font-weight:800;font-style:italic">${MODES[c.mode].icon} ${esc(MODES[c.mode].name)}</p>
    <p class="muted" style="margin-top:0">${esc(optsText(c.mode, c.opts))} · alle spielen mit denselben Zufallszahlen, dein bestes Ergebnis zählt.</p>
    ${board.length ? `<ol style="margin:0 0 10px;padding-left:22px">${board.slice(0, 5).map(r => `<li${r.player_id === me ? ' style="color:var(--gold)"' : ''}>${esc(pname(r.player_id))} – <b>${esc(fmtScore(c.mode, r.score))}</b></li>`).join('')}</ol>` : '<p class="muted">Noch niemand diese Woche – sei der Erste!</p>'}
    <div class="row"><a class="btn primary" href="${href}">${myBest ? 'Nochmal versuchen' : 'Jetzt mitmachen'}</a>${myBest ? `<span class="muted">dein Bestes: <b>${esc(fmtScore(c.mode, myBest.score))}</b></span>` : ''}</div>
    ${last ? `<p class="muted" style="margin-bottom:0"><small>Letzte Woche gewann ${esc(pname(last.player))} (${esc(MODES[last.mode]?.name || '')}: ${esc(fmtScore(last.mode, last.score))}).</small></p>` : ''}</div>`;
}

function planCard(plan) {
  if (!plan) return '<div class="card"><h2>🧠 Dein Trainingsplan</h2><p class="muted">Analyse nicht möglich.</p></div>';
  const m = plan.metrics;
  const kv = (l, v) => `<div class="kpi"><div class="v" style="font-size:1.4rem">${v}</div><div class="l">${l}</div></div>`;
  return `<div class="card"><h2>🧠 Dein Trainingsplan</h2>
    <p class="muted" style="margin-top:0">Aus deinen Spielen und Trainings zusammengestellt – genau dort, wo du am meisten Punkte liegen lässt.</p>
    <div class="grid c3" style="gap:8px;margin-bottom:10px">${kv('Average', m.avg != null ? num(m.avg) : '–')}${kv('Checkout', m.co != null ? num(m.co, 1) + ' %' : '–')}${kv('Schwächstes Doppel', m.weakDoubles[0] ? `${m.weakDoubles[0].t === 25 ? 'Bull' : 'D' + m.weakDoubles[0].t} ${Math.round(m.weakDoubles[0].rate * 100)} %` : '–')}</div>
    <ol style="margin:0 0 12px;padding-left:22px">${plan.recs.map(r => `<li style="margin-bottom:6px"><b>${MODES[r.mode].icon} ${esc(MODES[r.mode].name)}</b> <small class="muted">${esc(optsText(r.mode, { ...MODES[r.mode].defaults, ...r.opts }))}</small><br><small>${esc(r.why)}</small></li>`).join('')}</ol>
    <a class="btn primary" href="#/training/plan">Plan starten</a></div>`;
}

function fmtScore(mode, score) {
  const M = MODES[mode]; const v = +score;
  if (mode === 'scoring') return `Ø ${num(v)}`;
  if (mode === 'doubles') return `${num(v, 1)} %`;
  return `${Number.isInteger(v) ? v : num(v)} ${M?.unit || ''}`;
}

function optionsDialog(mode, onStart, btn = 'Los geht’s') {
  const M = MODES[mode];
  if (!M.options?.length) return onStart({ ...M.defaults });
  openModal(`<h2>${M.icon} ${esc(M.name)}</h2><p class="muted">${esc(M.desc)}</p><form id="fo">
    <div class="fields">${M.options.map(o => `<div><label>${esc(o.label)}</label><select name="${o.key}">${o.choices.map(([v, t]) => `<option value="${v}" ${String(v) === String(M.defaults[o.key]) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`).join('')}</div>
    <div class="row" style="margin-top:14px"><button class="btn primary">${esc(btn)}</button><button type="button" class="btn ghost" data-close>Abbrechen</button></div></form>`,
  (box, close) => {
    $('#fo', box).onsubmit = e => {
      e.preventDefault();
      const opts = Object.fromEntries(M.options.map(o => { const v = e.target[o.key].value; return [o.key, isNaN(v) ? v : +v]; }));
      close(); onStart({ ...M.defaults, ...opts });
    };
  });
}

/* =================== gemeinsamer Übungs-Ablauf =================== */
// Zeigt eine Übung an, nimmt Darts vom Zähler oder vom Tastenfeld an.
function runDrill(root, game, { title, onChange, onFinish, side, finishHtml }) {
  let mod = 1, board = null, bstate = ['off', 'nicht verbunden'], finished = false;

  const act = a => {
    if (finished) return;
    const before = replay(game).st;
    if (before.done) return;
    if (a.skip && before.visitPos === 0) return;
    game.log.push(a);
    after();
  };
  const undo = () => { if (finished || !game.log.length) return; game.log.pop(); after(); };
  const after = () => {
    const r = replay(game);
    draw(r);
    onChange && onChange(game, r);
    if (r.st.done && !finished) { finished = true; onFinish && onFinish(game, r); draw(r); }
  };

  const hand = handInput();
  const draw = (r = replay(game)) => {
    const { st, view: v } = r;
    const showVisit = st.visitPos > 0 ? st.visit : [];
    root.innerHTML = `<div class="pagehead"><div><a href="#/training" class="muted">← Training</a><h1 style="margin-top:4px">${esc(title)}</h1>
        <div class="muted">${esc(optsText(game.mode, game.opts))}</div></div>
      ${hand ? '<div class="row"><span class="badge">⌨ Eingabe per Hand</span> <a class="btn small ghost" href="#/board">Zählung</a></div></div>' : `<div class="row"><span class="dot ${bstate[0] === 'connected' ? 'on' : bstate[0] === 'error' ? 'err' : ''}"></span><small>${esc(bstate[1])}</small>
        ${board ? '<button class="btn small" id="bdis">Zähler aus</button>' : '<button class="btn small primary" id="bcon">Zähler starten</button>'}</div></div>`}
    <div class="grid c2">
      <div class="pboard active" style="text-align:center">
        <div class="name" style="justify-content:center">${esc(v.sub || '')}</div>
        <div class="rest" style="font-size:clamp(3.5rem,14vw,7rem)">${esc(v.main)}</div>
        <div class="co">${v.hint ? esc(v.hint) : '&nbsp;'}</div>
        <div style="height:8px;background:var(--bg2);border-radius:9px;margin:10px 0"><div style="height:100%;width:${Math.round((v.progress || 0) * 100)}%;background:var(--green);border-radius:9px"></div></div>
        <div style="font-size:1.3rem;font-weight:800;color:var(--gold)">${esc(v.scoreText)}</div>
        <div class="muted">${esc(v.extra || '')}</div>
      </div>
      <div>${side ? side() : ''}
        ${st.done ? '' : `<div class="visit">${[0, 1, 2].map(i => `<div class="d ${showVisit[i] ? 'filled' : ''}">${showVisit[i] ? dartLabel(showVisit[i]) : ''}</div>`).join('')}
          <div class="sum">${showVisit.reduce((a, d) => a + dartValue(d), 0) || ''}</div></div>`}
        ${st.done ? (finishHtml ? finishHtml(r) : '') : `<div class="card">${handInput() ? padHtml(mod) : `<details class="padfix"><summary>✎ Korrigieren – Dart ändern oder fehlenden Dart eintragen</summary>${padHtml(mod)}</details>`}
          <div class="row" style="margin-top:10px"><small class="muted">${hand ? 'Tippe jeden Dart ein.' : 'Der Kamera-Zähler trägt die Darts ein.'}</small><span class="spacer"></span><button class="btn small ghost" id="giveup">Beenden</button></div></div>`}
      </div>
    </div>`;
    bindPad(root, { mod: { get: () => mod, set: v2 => mod = v2 }, onDart: d => act({ d }), onUndo: undo, onSkip: () => act({ skip: 1 }), redraw: () => draw() });
    const gu = $('#giveup', root); if (gu) gu.onclick = async () => { if (await confirmBox('Übung beenden? Das Ergebnis wird nicht gespeichert.')) location.hash = '#/training'; };
    const bc = $('#bcon', root); if (bc) bc.onclick = connect;
    const bd = $('#bdis', root); if (bd) bd.onclick = () => { board.disconnect(); board = null; draw(); };
  };

  const connect = () => {
    if (board) return;
    board = new Counter({
      onDart: d => act({ d }),
      onTakeout: () => { if (getBoardSettings().takeoutMiss) act({ skip: 1 }); },
      onStatus: (s, text) => { bstate = [s, text]; draw(); },
    });
    board.connect(); draw();
  };

  draw();
  if (!hand && getBoardSettings().autoConnect) connect();
  return {
    redraw: () => draw(),
    stop: () => { finished = true; if (board) board.disconnect(); board = null; },
    isFinished: () => finished,
  };
}

async function saveResult(game, r, extra = {}) {
  const res = { player_id: auth.user.id, mode: game.mode, opts: game.opts, score: r.view.score, summary: [r.view.scoreText, r.view.extra].filter(Boolean).join(' · '), ...extra };
  const prev = (await db.list('training_results', { player_id: auth.user.id })).filter(x => x.mode === game.mode && sameOpts(x.opts, game.opts));
  const record = !prev.length || prev.every(p => compare(game.mode, r.view.score, +p.score) > 0);
  await db.insert('training_results', res);
  return { record: record && prev.length > 0, first: !prev.length };
}

/* =================== Einzelübung =================== */
export async function renderSolo(main, mode, optStr) {
  if (needLogin(main)) return;
  if (!MODES[mode]) { main.innerHTML = '<div class="card">Unbekannte Übung.</div>'; return; }
  let drill = null, note = '';
  const start = () => {
    note = '';
    const o = dec(optStr);
    const game = newTraining(mode, o, o.seed ? +o.seed : undefined);
    drill = runDrill(main, game, {
      title: `${MODES[mode].icon} ${MODES[mode].name}`,
      onFinish: async (g, r) => {
        try { const s = await saveResult(g, r); note = s.record ? '🎉 Neuer persönlicher Rekord!' : s.first ? 'Erstes Ergebnis gespeichert.' : 'Ergebnis gespeichert.'; } catch (e) { fail(e); }
        drill.redraw();
      },
      finishHtml: r => `<div class="card" style="text-align:center"><h2>Fertig!</h2><div style="font-size:1.6rem;font-weight:800;color:var(--gold)">${esc(r.view.scoreText)}</div>
        <p>${esc(note)}</p><div class="row" style="justify-content:center"><button class="btn primary" id="again">Nochmal</button><a class="btn" href="#/training">Zur Übersicht</a></div></div>`,
    });
  };
  const onClick = e => { if (e.target.id === 'again') { drill.stop(); start(); } };
  main.addEventListener('click', onClick);
  start();
  return () => { drill && drill.stop(); main.removeEventListener('click', onClick); };
}

/* =================== Tagestraining =================== */
export async function renderDaily(main) {
  if (needLogin(main)) return;
  return runPlan(main, DAILY_PLAN, { title: '📅 Tagestraining', resultMode: 'daily', doneTitle: 'Tagestraining geschafft!' });
}

// Persönlicher Trainingsplan nach Schwäche
export async function renderCoachPlan(main) {
  if (needLogin(main)) return;
  main.innerHTML = '<p class="muted">Analysiere deine Spiele …</p>';
  const { recs } = await analyze(auth.user.id);
  return runPlan(main, recs.map(r => ({ mode: r.mode, opts: r.opts })), { title: '🧠 Mein Trainingsplan', resultMode: 'plan', doneTitle: 'Trainingsplan geschafft!' });
}

function runPlan(main, PLAN, { title, resultMode, doneTitle }) {
  const DAILY_PLAN = PLAN;
  let i = 0, drill = null;
  const results = [];
  const start = () => {
    const p = DAILY_PLAN[i];
    const game = newTraining(p.mode, p.opts);
    drill = runDrill(main, game, {
      title: `${title} ${i + 1}/${DAILY_PLAN.length}: ${MODES[p.mode].name}`,
      side: () => `<div class="card"><ol style="margin:0;padding-left:20px">${DAILY_PLAN.map((x, k) => `<li style="${k === i ? 'font-weight:800;color:var(--text)' : k < i ? 'color:var(--muted);text-decoration:line-through' : 'color:var(--muted)'}">${esc(MODES[x.mode].name)}${results[k] ? ` – ${esc(results[k].view.scoreText)}` : ''}</li>`).join('')}</ol></div>`,
      onFinish: async (g, r) => { results[i] = r; try { await saveResult(g, r); } catch (e) { fail(e); } drill.redraw(); },
      finishHtml: r => `<div class="card" style="text-align:center"><h2>${esc(r.view.scoreText)}</h2>
        <button class="btn primary" id="next">${i + 1 < DAILY_PLAN.length ? `Weiter: ${esc(MODES[DAILY_PLAN[i + 1].mode].name)} →` : 'Auswertung ansehen'}</button></div>`,
    });
  };
  const summary = async () => {
    const text = results.map((r, k) => `${MODES[DAILY_PLAN[k].mode].name}: ${r.view.scoreText}`).join(' · ');
    try { await db.insert('training_results', { player_id: auth.user.id, mode: resultMode, opts: {}, score: results.length, summary: text }); } catch (e) { fail(e); }
    main.innerHTML = `<div class="hero" style="text-align:center"><div style="font-size:3rem">💪</div><h1>${esc(doneTitle)}</h1><p class="muted">Gut gemacht – bis morgen.</p></div>
      <div class="card"><table><tbody>${results.map((r, k) => `<tr><td>${MODES[DAILY_PLAN[k].mode].icon} ${esc(MODES[DAILY_PLAN[k].mode].name)}</td><td><b>${esc(r.view.scoreText)}</b></td><td class="muted">${esc(r.view.extra || '')}</td></tr>`).join('')}</tbody></table></div>
      <a class="btn" href="#/training">Zur Übersicht</a>`;
  };
  const onClick = e => {
    if (e.target.id !== 'next') return;
    drill.stop(); i++;
    if (i < DAILY_PLAN.length) start(); else summary();
  };
  main.addEventListener('click', onClick);
  start();
  return () => { drill && drill.stop(); main.removeEventListener('click', onClick); };
}

/* =================== Online-Duell =================== */
export async function renderDuel(main, id) {
  if (needLogin(main)) return;
  const me = auth.user.id;
  let duel = await db.get('training_duels', id);
  if (!duel) { main.innerHTML = '<div class="card">Duell nicht gefunden.</div>'; return; }
  if (duel.p1 !== me && duel.p2 !== me) { main.innerHTML = '<div class="card">Das ist nicht dein Duell.</div>'; return; }
  if (duel.status === 'invited' && duel.p2 === me) duel = await db.update('training_duels', id, { status: 'running' });
  const mine = duel.p1 === me ? 'p1' : 'p2', theirs = mine === 'p1' ? 'p2' : 'p1';
  const opp = duel[theirs];
  const game = newTraining(duel.mode, duel.opts, Number(duel.seed));
  if (duel[`${mine}_view`]?.log) game.log = duel[`${mine}_view`].log;
  let saved = false, pushT = null;

  const resultHtml = () => {
    if (duel.status !== 'done') return duel[`${mine}_done`] ? '<p class="muted">Warte auf deinen Gegner …</p>' : '';
    const won = duel.winner === me, draw = !duel.winner;
    return `<div class="badge ${draw ? '' : won ? 'green' : 'red'}" style="display:block;text-align:center;padding:10px;font-size:1.1rem">${draw ? 'Unentschieden' : won ? '🏆 Du hast gewonnen!' : 'Leider verloren'}</div>`;
  };
  const side = () => {
    const ov = duel[`${theirs}_view`] || {};
    return `<div class="card"><div class="row between"><b>⚔️ ${esc(pname(opp))}</b>${duel[`${theirs}_done`] ? '<span class="badge green">fertig</span>' : duel.status === 'invited' ? '<span class="badge">noch nicht angenommen</span>' : '<span class="badge red">spielt</span>'}</div>
      <div style="font-size:2rem;font-weight:900;font-family:var(--mono)">${esc(ov.main ?? '–')}</div>
      <div style="height:6px;background:var(--bg2);border-radius:9px;margin:6px 0"><div style="height:100%;width:${Math.round((ov.progress || 0) * 100)}%;background:var(--red);border-radius:9px"></div></div>
      <div style="color:var(--gold);font-weight:700">${esc(ov.scoreText || '')}</div>${replay(game).st.done ? '' : resultHtml()}</div>`;
  };
  const push = (g, r) => {
    clearTimeout(pushT);
    pushT = setTimeout(() => db.update('training_duels', id, {
      [`${mine}_view`]: { log: g.log, main: r.view.main, progress: r.view.progress, scoreText: r.view.scoreText },
      [`${mine}_score`]: r.view.score, [`${mine}_done`]: !!r.st.done,
    }).then(d => { duel = d; settle(); }).catch(fail), r.st.done ? 0 : 250);
  };
  const settle = async () => {
    if (duel.status === 'running' && duel.p1_done && duel.p2_done) {
      const c = compare(duel.mode, +duel.p1_score, +duel.p2_score);
      duel = await db.update('training_duels', id, { status: 'done', winner: c > 0 ? duel.p1 : c < 0 ? duel.p2 : null });
    }
    if (duel[`${mine}_done`] && !saved) {
      saved = true;
      const r = replay(game);
      await db.insert('training_results', { player_id: me, mode: game.mode, opts: game.opts, score: r.view.score, summary: `${r.view.scoreText} · Duell vs ${pname(opp)}`, duel_id: id }).catch(fail);
    }
    drill.redraw();
  };
  const drill = runDrill(main, game, {
    title: `⚔️ ${MODES[duel.mode].name} gegen ${pname(opp)}`,
    side, onChange: push,
    finishHtml: r => `<div class="card" style="text-align:center"><h2>Dein Ergebnis: ${esc(r.view.scoreText)}</h2>${resultHtml()}<a class="btn" href="#/training">Zur Übersicht</a></div>`,
  });
  if (duel[`${mine}_done`]) { saved = true; }
  const unsub = db.subscribe('training_duels', p => { if (p.new?.id === id) { duel = p.new; if (duel.status === 'running' && duel.p1_done && duel.p2_done) settle(); else drill.redraw(); } });
  return () => { unsub(); drill.stop(); clearTimeout(pushT); };
}
