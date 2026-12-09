import { db, auth, pname, players } from '../store.js';
import { esc, $, $$, toast, fail, openModal, fmtDT, num, autoRefresh, confirmBox, needLogin } from '../ui.js';
import { MODES, newTraining, replay, optsText, compare, DAILY_PLAN, newSeed } from '../training.js';
import { AutodartsBoard, getBoardSettings } from '../autodarts.js';
import { dartLabel, dartValue, newGame, replay as x01replay, validateAction, currentRest, checkout, computeStats } from '../x01.js';
import { LEVELS, botDart } from '../bot.js';
import { padHtml, bindPad } from '../pad.js';
import { boardStatusWidget } from './board.js';

const modeName = m => m === 'bot' ? 'Gegen Computer' : (MODES[m]?.name || m);
const enc = o => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
const dec = s => Object.fromEntries((s || '').split('&').filter(Boolean).map(p => { const [k, v] = p.split('='); const d = decodeURIComponent(v); return [k, isNaN(d) ? d : +d]; }));
const sameOpts = (a, b) => JSON.stringify(Object.entries(a || {}).sort()) === JSON.stringify(Object.entries(b || {}).sort());

/* =================== Übersicht =================== */
export async function renderHome(main) {
  if (needLogin(main)) return;
  const me = auth.user.id;
  let lbMode = 'atc', lbOpts = { ...MODES.atc.defaults };
  const draw = async () => {
    const [results, duels] = await Promise.all([db.list('training_results'), db.list('training_duels')]);
    const mine = results.filter(r => r.player_id === me).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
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

    main.innerHTML = `<div class="pagehead"><h1>Training</h1><div class="row" id="bstat"><span class="dot"></span> Prüfe Autodarts …</div></div>
    ${invites.length ? `<div class="card" style="border-color:var(--gold)"><h2>⚔️ Duell-Einladungen</h2><ul class="list">${invites.map(d => `<li>
      <div><b>${esc(pname(d.p1))}</b> fordert dich heraus: <b>${esc(MODES[d.mode].name)}</b><br><small class="muted">${esc(optsText(d.mode, d.opts))}</small></div><span class="spacer"></span>
      <button class="btn primary small" data-acc="${d.id}">Annehmen</button><button class="btn small" data-dec="${d.id}">Ablehnen</button></li>`).join('')}</ul></div>` : ''}
    ${running.length ? `<div class="card"><h2>Laufende Duelle</h2><ul class="list">${running.map(d => `<li><div>${esc(MODES[d.mode].name)} gegen <b>${esc(pname(d.p1 === me ? d.p2 : d.p1))}</b></div><span class="spacer"></span><a class="btn primary small" href="#/training/duell/${d.id}">Weiterspielen</a></li>`).join('')}</ul></div>` : ''}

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
          <div class="fields"><div><label>Gegner</label><select name="opp" required><option value="">auswählen …</option>${[...players.values()].filter(p => p.id !== me).sort((a, b) => a.name.localeCompare(b.name)).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>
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
      ${mine.length ? `<div class="tablewrap"><table><tbody>${mine.slice(0, 15).map(r => `<tr><td>${r.mode === 'daily' ? '📅 Tagestraining' : esc(modeName(r.mode))}<br><small class="muted">${esc(r.mode === 'bot' || r.mode === 'daily' ? '' : optsText(r.mode, r.opts))}</small></td>
        <td>${esc(r.summary || '')}${r.duel_id ? ' <span class="badge">Duell</span>' : ''}</td><td class="num"><small class="muted">${fmtDT(r.created_at)}</small></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Noch kein Training gespeichert.</div>'}
    </div>`;

    $$('[data-start]').forEach(b => b.onclick = () => optionsDialog(b.dataset.start, opts => { location.hash = `#/training/spiel/${b.dataset.start}/${enc(opts)}`; }));
    $('#fbot').onsubmit = e => { e.preventDefault(); const f = e.target; location.hash = `#/training/bot/${enc({ level: f.level.value, start: f.start.value, legs: f.legs.value })}`; };
    $('#fduel').onsubmit = e => {
      e.preventDefault(); const f = e.target;
      optionsDialog(f.mode.value, async opts => {
        try {
          await db.insert('training_duels', { mode: f.mode.value, opts, seed: newSeed(), p1: me, p2: f.opp.value, status: 'invited' });
          toast(`Herausforderung an ${pname(f.opp.value)} gesendet`);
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

function fmtScore(mode, score) {
  const M = MODES[mode]; const v = +score;
  if (mode === 'scoring') return `Ø ${num(v)}`;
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
// Zeigt eine Übung an, nimmt Darts von Autodarts oder vom Tastenfeld an.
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

  const draw = (r = replay(game)) => {
    const { st, view: v } = r;
    const showVisit = st.visitPos > 0 ? st.visit : [];
    root.innerHTML = `<div class="pagehead"><div><a href="#/training" class="muted">← Training</a><h1 style="margin-top:4px">${esc(title)}</h1>
        <div class="muted">${esc(optsText(game.mode, game.opts))}</div></div>
      <div class="row"><span class="dot ${bstate[0] === 'connected' ? 'on' : bstate[0] === 'error' ? 'err' : ''}"></span><small>${esc(bstate[1])}</small>
        ${board ? '<button class="btn small" id="bdis">Trennen</button>' : '<button class="btn small primary" id="bcon">Autodarts verbinden</button>'}</div></div>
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
        ${st.done ? (finishHtml ? finishHtml(r) : '') : `<div class="card">${padHtml(mod)}
          <div class="row" style="margin-top:10px"><small class="muted">Mit Autodarts kommen die Darts automatisch – das Tastenfeld ist zum Korrigieren.</small><span class="spacer"></span><button class="btn small ghost" id="giveup">Beenden</button></div></div>`}
      </div>
    </div>`;
    bindPad(root, { mod: { get: () => mod, set: v2 => mod = v2 }, onDart: d => act({ d }), onUndo: undo, onSkip: () => act({ skip: 1 }), redraw: () => draw() });
    const gu = $('#giveup', root); if (gu) gu.onclick = async () => { if (await confirmBox('Übung beenden? Das Ergebnis wird nicht gespeichert.')) location.hash = '#/training'; };
    const bc = $('#bcon', root); if (bc) bc.onclick = connect;
    const bd = $('#bdis', root); if (bd) bd.onclick = () => { board.disconnect(); board = null; draw(); };
  };

  const connect = () => {
    if (board) return;
    board = new AutodartsBoard({
      onDart: d => act({ d }),
      onTakeout: () => { if (getBoardSettings().takeoutMiss) act({ skip: 1 }); },
      onStatus: (s, text) => { bstate = [s, text]; draw(); },
    });
    board.connect(); draw();
  };

  draw();
  if (getBoardSettings().autoConnect) connect();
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
    const game = newTraining(mode, dec(optStr));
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
  let i = 0, drill = null;
  const results = [];
  const start = () => {
    const p = DAILY_PLAN[i];
    const game = newTraining(p.mode, p.opts);
    drill = runDrill(main, game, {
      title: `📅 Tagestraining ${i + 1}/${DAILY_PLAN.length}: ${MODES[p.mode].name}`,
      side: () => `<div class="card"><ol style="margin:0;padding-left:20px">${DAILY_PLAN.map((x, k) => `<li style="${k === i ? 'font-weight:800;color:var(--text)' : k < i ? 'color:var(--muted);text-decoration:line-through' : 'color:var(--muted)'}">${esc(MODES[x.mode].name)}${results[k] ? ` – ${esc(results[k].view.scoreText)}` : ''}</li>`).join('')}</ol></div>`,
      onFinish: async (g, r) => { results[i] = r; try { await saveResult(g, r); } catch (e) { fail(e); } drill.redraw(); },
      finishHtml: r => `<div class="card" style="text-align:center"><h2>${esc(r.view.scoreText)}</h2>
        <button class="btn primary" id="next">${i + 1 < DAILY_PLAN.length ? `Weiter: ${esc(MODES[DAILY_PLAN[i + 1].mode].name)} →` : 'Auswertung ansehen'}</button></div>`,
    });
  };
  const summary = async () => {
    const text = results.map((r, k) => `${MODES[DAILY_PLAN[k].mode].name}: ${r.view.scoreText}`).join(' · ');
    try { await db.insert('training_results', { player_id: auth.user.id, mode: 'daily', opts: {}, score: results.length, summary: text }); } catch (e) { fail(e); }
    main.innerHTML = `<div class="hero" style="text-align:center"><div style="font-size:3rem">💪</div><h1>Tagestraining geschafft!</h1><p class="muted">Gut gemacht – bis morgen.</p></div>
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

/* =================== Gegen den Computer =================== */
export async function renderBot(main, optStr) {
  if (needLogin(main)) return;
  const o = dec(optStr);
  const level = +o.level || 4, L = LEVELS.find(l => l.level === level) || LEVELS[3];
  const me = auth.user.id;
  const game = newGame({ start: +o.start || 501, legsToWin: +o.legs || 2, out: 'double', players: [{ id: me }, { id: 'bot' }], firstStarter: Math.random() < .5 ? 0 : 1 });
  const nm = i => i === 0 ? auth.user.name : `Computer (Level ${level})`;
  let mod = 1, board = null, bstate = ['off', 'nicht verbunden'], timer = null, saved = false, stopped = false;

  const act = a => {
    const st = x01replay(game);
    if (st.winner != null) return;
    const err = validateAction(st, a); if (err) return toast(err, true);
    game.log.push(a); step();
  };
  const myTurn = st => st.winner == null && currentRest(st).p === 0;
  const step = () => {
    const st = x01replay(game);
    draw(st);
    if (st.winner != null) return finish(st);
    if (!myTurn(st)) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (stopped) return;
        const s2 = x01replay(game); if (myTurn(s2) || s2.winner != null) return;
        const cr = currentRest(s2);
        game.log.push({ t: 'd', d: botDart(cr.rest, cr.dartsLeft, level, 'double') });
        step();
      }, 900);
    }
  };
  const finish = async st => {
    if (saved) return; saved = true;
    const s = computeStats(st)[0];
    const won = st.winner === 0;
    try {
      await db.insert('training_results', { player_id: me, mode: 'bot', opts: { level, start: game.cfg.start, legs: game.cfg.legsToWin }, score: +s.avg.toFixed(2),
        summary: `${won ? 'Sieg' : 'Niederlage'} ${st.legsWon[0]}:${st.legsWon[1]} gegen Level ${level} · Ø ${num(s.avg)}` });
    } catch (e) { fail(e); }
  };
  const undo = () => {
    // eigene letzte Aktion inkl. danach folgender Bot-Würfe zurücknehmen
    clearTimeout(timer);
    const st = x01replay(game); if (st.winner != null) return;
    // zurücknehmen, bis ein eigener Dart entfernt wurde (Bot-Würfe danach fallen mit weg)
    let removedMine = false;
    while (game.log.length && !removedMine) {
      const before = x01replay({ ...game, log: game.log.slice(0, -1) });
      const wasMine = currentRest(before).p === 0;
      game.log.pop(); if (wasMine) removedMine = true;
    }
    step();
  };

  const draw = st => {
    const cr = currentRest(st); const stats = computeStats(st);
    const pb = i => {
      const active = st.winner == null && cr.p === i; const rest = active ? cr.rest : st.rest[i];
      const co = checkout(rest, active ? cr.dartsLeft : 3);
      return `<div class="pboard ${active ? 'active' : ''}"><div class="name"><span>${i === 1 ? '🤖 ' : ''}${esc(nm(i))}</span><span class="legs">${st.legsWon[i]}</span></div>
        <div class="rest">${st.winner === i ? '🏆' : rest}</div><div class="co">${st.winner == null && co ? co : '&nbsp;'}</div>
        <div class="sub"><span>Ø ${num(stats[i].avg)}</span></div></div>`;
    };
    const vd = cr.darts || [];
    main.innerHTML = `<div class="pagehead"><div><a href="#/training" class="muted">← Training</a><h1 style="margin-top:4px">🤖 Gegen den Computer</h1>
      <div class="muted">${game.cfg.start} · First to ${game.cfg.legsToWin} · Level ${level} (Ø ca. ${L.avg})</div></div>
      <div class="row"><span class="dot ${bstate[0] === 'connected' ? 'on' : bstate[0] === 'error' ? 'err' : ''}"></span><small>${esc(bstate[1])}</small>
      ${board ? '' : '<button class="btn small primary" id="bcon">Autodarts verbinden</button>'}</div></div>
      ${st.winner != null ? `<div class="hero" style="text-align:center"><h1>${st.winner === 0 ? '🏆 Gewonnen' : '🤖 Der Computer gewinnt'} ${st.legsWon[0]} : ${st.legsWon[1]}</h1>
        <div class="row" style="justify-content:center"><a class="btn primary" href="#/training/bot/${enc(o)}" id="again">Revanche</a><a class="btn" href="#/training">Zur Übersicht</a></div></div>` : ''}
      <div class="scoreboard">${pb(0)}${pb(1)}</div>
      ${st.winner == null ? `<div class="visit">${[0, 1, 2].map(i => `<div class="d ${vd[i] ? 'filled' : ''}">${vd[i] ? dartLabel(vd[i]) : ''}</div>`).join('')}<div class="sum">${vd.reduce((a, d) => a + dartValue(d), 0) || ''}</div></div>` : ''}
      ${st.winner == null ? (myTurn(st) ? `<div class="card">${padHtml(mod)}</div>` : '<div class="card" style="text-align:center">🤖 Der Computer wirft …</div>') : ''}`;
    bindPad(main, { mod: { get: () => mod, set: v => mod = v }, onDart: d => myTurn(x01replay(game)) && act({ t: 'd', d }), onUndo: undo,
      onSkip: () => { const s = x01replay(game); if (myTurn(s) && currentRest(s).darts.length) act({ t: 'skip' }); }, redraw: () => draw(x01replay(game)) });
    const bc = $('#bcon', main); if (bc) bc.onclick = connect;
    const ag = $('#again', main); if (ag) ag.onclick = e => { e.preventDefault(); stop(); renderBot(main, optStr).then(fn => { inner = fn; }); };
  };
  const connect = () => {
    if (board) return;
    board = new AutodartsBoard({
      onDart: d => { if (myTurn(x01replay(game))) act({ t: 'd', d }); },
      onTakeout: () => { const s = x01replay(game); if (getBoardSettings().takeoutMiss && myTurn(s) && currentRest(s).darts.length) act({ t: 'skip' }); },
      onStatus: (s, text) => { bstate = [s, text]; draw(x01replay(game)); },
    });
    board.connect();
  };
  let inner = null;
  const stop = () => { stopped = true; clearTimeout(timer); if (board) board.disconnect(); board = null; };
  step();
  if (getBoardSettings().autoConnect) connect();
  return () => { stop(); inner && inner(); };
}
