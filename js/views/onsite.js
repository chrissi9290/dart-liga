// Vor-Ort-Turniere: Leitstand für bis zu 6 Boards + Bildschirm je Board (nur Admin)
import { db, auth, pname, isLan, lanBoards, lanApi } from '../store.js';
import { esc, $, $$, toast, fail, autoRefresh, confirmBox } from '../ui.js';
import { replay } from '../x01.js';
import { roundName, stageLabel } from '../competition.js';
import { AutodartsBoard } from '../autodarts.js';
import { renderGame } from './play.js';
import { setCamHost } from '../camera.js';

const MAX_BOARDS = 8;
const adminOnly = main => {
  if (auth.isAdmin) return false;
  main.innerHTML = '<div class="card"><h2>Nur für Admins</h2><p class="muted">Vor-Ort-Turniere werden über den Adminbereich gesteuert.</p></div>';
  return true;
};
const defaultBoards = () => [{ nr: 1, name: 'Board 1', host: '127.0.0.1', port: 3180 }];
// Offline: Boards aus der Einrichtung (Assistent) gelten für alle Turniere ohne eigene Board-Liste
export async function globalBoards() {
  if (!isLan) return [];
  return (await db.list('app_settings', { id: 'boards' }))[0]?.value || [];
}
// Board ohne Autodarts: gezählt wird per Eingabe am Tablet
export const isManualBoard = b => !!b && (b.manual === true || !b.host);

export async function boardsOf(t) {
  if (Array.isArray(t.boards) && t.boards.length) return t.boards;
  const g = await globalBoards();
  return g.length ? g : defaultBoards();
}

// Reihenfolge der wartenden Spiele: Gruppenphase nach Runde, dann KO nach Runde/Slot
function queue(matches) {
  const busy = new Set(matches.filter(m => m.board && m.status !== 'done').flatMap(m => [m.p1, m.p2]));
  return matches.filter(m => m.p1 && m.p2 && m.status !== 'done' && !m.board && !m.bye)
    .sort((a, b) => (a.stage !== 'group') - (b.stage !== 'group') || (a.stage === 'ko3') - (b.stage === 'ko3') || (a.round || 0) - (b.round || 0) || (a.group_no || 0) - (b.group_no || 0) || (a.slot || 0) - (b.slot || 0))
    .map(m => ({ ...m, blocked: busy.has(m.p1) || busy.has(m.p2) }));
}
function matchLabel(m, matches) {
  return stageLabel(m, matches);
}
function liveScore(m) {
  if (!m.live_state) return '<span class="badge blue">aufgerufen – wartet auf Start</span>';
  try {
    if (m.live_state.kind === 'multi') return `<span class="muted">läuft (${esc(m.live_state.cfg.type)})</span>`;
    const st = replay(m.live_state);
    return `<span class="badge red">LIVE</span> ${st.cfg.setsToWin ? 'Sets' : 'Legs'} <b>${st.score[0]} : ${st.score[1]}</b> · Rest ${st.rest[0]} / ${st.rest[1]}`;
  } catch { return ''; }
}

/* ===================== Leitstand ===================== */
export async function renderControl(main, tid) {
  if (adminOnly(main)) return;
  let editBoards = null;
  const boardSubs = new Map(), boardStat = new Map();
  const draw = async () => {
    const t = await db.get('tournaments', tid);
    if (!t) { main.innerHTML = '<div class="card">Turnier nicht gefunden.</div>'; return; }
    const matches = await db.list('matches', { tournament_id: tid });
    const boards = await boardsOf(t);
    const eb = editBoards || boards;
    const q = queue(matches);
    const onBoard = nr => matches.filter(m => m.board === nr && m.status !== 'done').sort((a, b) => new Date(b.called_at || 0) - new Date(a.called_at || 0))[0];
    const done = matches.filter(m => m.status === 'done' && !m.bye).length;
    const base = location.href.split('#')[0];

    main.innerHTML = `<div class="pagehead"><div><a href="#/turnier/${tid}" class="muted">← ${esc(t.name)}</a><h1 style="margin-top:4px">Vor-Ort-Leitstand</h1>
      <div class="muted">${boards.length} Board${boards.length > 1 ? 's' : ''} · ${done} von ${matches.filter(m => !m.bye).length} Spielen beendet</div></div>
      <div class="row"><a class="btn" href="#/ticker/${tid}?tv=1" target="_blank" rel="noopener">📺 Live-Ticker für den Fernseher</a>${t.status === 'running' ? '<button class="btn primary" id="autofill">Freie Boards belegen</button>' : ''}</div></div>
    ${t.status === 'signup' ? '<div class="fix-banner">Das Turnier ist noch in der Anmeldung. Starte es auf der Turnierseite, dann erscheinen hier die Spiele.</div>' : ''}
    ${t.status === 'done' ? `<div class="hero" style="text-align:center"><h1>🏆 ${esc(pname(t.winner))}</h1><p class="muted">Turnier beendet</p></div>` : ''}

    <div class="grid c3">${boards.map(b => {
      const m = onBoard(b.nr);
      return `<div class="card" style="margin:0;border-top:4px solid ${m ? 'var(--red)' : 'var(--green2)'}">
        <div class="row between"><h2 class="mb0">${esc(b.name)}</h2>${m ? '<span class="badge red">belegt</span>' : '<span class="badge green">frei</span>'}</div>
        <p class="muted" style="margin:4px 0 10px"><small>${isManualBoard(b) ? '⌨ ohne Autodarts – Eingabe am Tablet' : `${isLan ? `<span class="dot" data-bdot="${esc(b.host)}:${b.port}"></span> ` : ''}Autodarts ${esc(b.host)}:${b.port}<span data-btext="${esc(b.host)}:${b.port}"></span>`}</small> · <a href="${base}#/vorort/${tid}/${b.nr}" target="_blank" rel="noopener">Board-Bildschirm öffnen ↗</a></p>
        ${m ? `<div style="font-family:var(--cond);font-size:1.4rem;font-weight:800">${esc(pname(m.p1))} <span class="muted">gegen</span> ${esc(pname(m.p2))}</div>
            <div class="muted">${esc(matchLabel(m, matches))}</div><p>${liveScore(m)}</p>
            ${!m.live_state ? `<button class="btn small" data-unassign="${m.id}">Zurückziehen</button>` : `<a class="btn small" href="#/live/${m.id}">Ansehen</a>`}`
        : t.status === 'running' ? `<select data-assign="${b.nr}"><option value="">Spiel aufrufen …</option>${q.filter(x => !x.blocked).map(x => `<option value="${x.id}">${esc(pname(x.p1))} – ${esc(pname(x.p2))} (${esc(matchLabel(x, matches))})</option>`).join('')}</select>`
        : '<p class="muted">wartet auf Turnierstart</p>'}
      </div>`;
    }).join('')}</div>

    <div class="grid c2" style="margin-top:16px">
      <div class="card"><h2>Warteschlange (${q.length})</h2>
        ${q.length ? `<ul class="list">${q.map(x => `<li><div><b>${esc(pname(x.p1))}</b> gegen <b>${esc(pname(x.p2))}</b><br><small class="muted">${esc(matchLabel(x, matches))}${x.blocked ? ' · ein Spieler steht gerade am Board' : ''}</small></div></li>`).join('')}</ul>`
        : '<div class="empty">Keine wartenden Spiele.</div>'}
        <p class="muted"><small>Die KO-Runde startest du nach der Gruppenphase auf der Turnierseite.</small></p>
      </div>
      <div class="card"><h2>Boards einrichten</h2>
        <form id="fb">
          <div class="field"><label>Anzahl Boards</label><select name="count">${[1, 2, 3, 4, 5, 6, 7, 8].map(n => `<option ${n === eb.length ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
          ${eb.map((b, i) => `<div class="fields" style="margin-bottom:8px;grid-template-columns:1.2fr 1.4fr .7fr">
            <div><label>Name</label><input name="name${i}" value="${esc(b.name)}" maxlength="20"></div>
            <div><label>Autodarts-IP</label><input name="host${i}" value="${esc(isManualBoard(b) && isLan ? '' : b.host)}" placeholder="${isLan ? 'leer = ohne Autodarts' : '192.168.178.x'}"></div>
            <div><label>Port</label><input name="port${i}" type="number" value="${b.port}"></div></div>`).join('')}
          <label class="row" style="color:var(--text);margin:6px 0 12px"><input type="checkbox" name="auto" ${t.auto_boards !== false ? 'checked' : ''}> Freie Boards automatisch mit dem nächsten Spiel belegen</label>
          <button class="btn primary">Boards speichern</button>
        </form>
        <p class="muted"><small>${isLan ? 'Dieser PC verbindet sich selbst mit allen Autodarts-Boards und schickt die Würfe an die Tablets. Die Tablets brauchen nur die Turnier-Adresse – keine Verbindung zu Autodarts.'
          : 'Öffne für jedes Board den Board-Bildschirm auf dem Rechner/Tablet am Board – oder alle als Tabs auf deinem Laptop. Für Heimnetz-IPs im Browser „Unsicherer Inhalt: Zulassen“ einstellen (siehe Board-Check).'}
          ${t.auto_boards !== false ? ' Ist ein Board frei, wird das nächste Spiel automatisch aufgerufen – am Board nur noch „Spiel starten“ drücken.' : ''}</small></p>
      </div>
    </div>`;

    $('#fb').count.onchange = e => {
      const n = +e.target.value; const f = $('#fb');
      const cur = eb.map((b, i) => ({ nr: i + 1, name: f[`name${i}`].value, host: f[`host${i}`].value, port: +f[`port${i}`].value || 3180 }));
      editBoards = Array.from({ length: n }, (_, i) => cur[i] || { nr: i + 1, name: `Board ${i + 1}`, host: '', port: 3180 });
      draw();
    };
    $('#fb').onsubmit = async e => {
      e.preventDefault(); const f = e.target;
      const list = eb.map((b, i) => ({ nr: i + 1, name: f[`name${i}`].value.trim() || `Board ${i + 1}`, host: f[`host${i}`].value.trim() || (isLan ? '' : '127.0.0.1'), port: +f[`port${i}`].value || 3180, ...(isLan && !f[`host${i}`].value.trim() ? { manual: true } : {}) })).slice(0, MAX_BOARDS);
      try { await db.update('tournaments', tid, { boards: list, auto_boards: f.auto.checked }); editBoards = null; toast('Boards gespeichert'); } catch (err) { fail(err); }
    };
    $$('[data-assign]').forEach(sel => sel.onchange = async () => {
      if (!sel.value) return;
      try { await db.update('matches', sel.value, { board: +sel.dataset.assign, called_at: new Date().toISOString() }); toast('Spiel aufgerufen'); } catch (err) { fail(err); }
    });
    $$('[data-unassign]').forEach(b => b.onclick = async () => {
      if (!await confirmBox('Spiel vom Board zurückziehen?')) return;
      try { await db.update('matches', b.dataset.unassign, { board: null, called_at: null }); } catch (err) { fail(err); }
    });
    const fillBoards = async (silent = false) => {
      const used = new Set(); let n = 0;
      const busy = new Set(matches.filter(m => m.board && m.status !== 'done').flatMap(m => [m.p1, m.p2]));
      for (const b of boards) {
        if (onBoard(b.nr)) continue;
        const next = q.find(x => !used.has(x.id) && !busy.has(x.p1) && !busy.has(x.p2));
        if (!next) break;
        used.add(next.id); busy.add(next.p1); busy.add(next.p2);
        try { await db.update('matches', next.id, { board: b.nr, called_at: new Date().toISOString() }); n++; } catch (err) { if (!silent) fail(err); }
      }
      if (!silent) toast(n ? `${n} Spiel${n > 1 ? 'e' : ''} aufgerufen` : 'Kein freies Board oder kein passendes Spiel');
    };
    const af = $('#autofill'); if (af) af.onclick = () => fillBoards();
    // Online belegt die geöffnete Leitstand-Seite freie Boards selbst; offline macht das der Turnier-PC
    if (!isLan && t.status === 'running' && t.auto_boards !== false && boards.some(b => !onBoard(b.nr)) && q.some(x => !x.blocked)) setTimeout(() => fillBoards(true), 300);
    // Offline: Verbindungsstatus der Boards vom Turnier-PC
    if (isLan) $$('[data-bdot]').forEach(el => {
      const key = el.dataset.bdot;
      const off = boardSubs.get(key); if (off) return;
      boardSubs.set(key, lanBoards.subscribe(key, ev => {
        if (!ev.status) return;
        boardStat.set(key, ev);
        document.querySelectorAll(`[data-bdot="${key}"]`).forEach(d => { d.className = `dot ${ev.status === 'connected' ? 'on' : ev.status === 'error' ? 'err' : ''}`; });
        document.querySelectorAll(`[data-btext="${key}"]`).forEach(d => { d.textContent = ev.status === 'connected' ? ' · verbunden' : ` · ${ev.text}`; });
      }));
    });
    boardStat.forEach((ev, key) => {
      document.querySelectorAll(`[data-bdot="${key}"]`).forEach(d => { d.className = `dot ${ev.status === 'connected' ? 'on' : ev.status === 'error' ? 'err' : ''}`; });
      document.querySelectorAll(`[data-btext="${key}"]`).forEach(d => { d.textContent = ev.status === 'connected' ? ' · verbunden' : ` · ${ev.text}`; });
    });
  };
  await draw();
  const stopRefresh = autoRefresh(['matches', 'tournaments'], draw, 400, { live: true });
  return () => { stopRefresh(); boardSubs.forEach(off => off()); };
}

/* ===================== Board-Bildschirm ===================== */
export async function renderBoard(main, tid, nrStr) {
  if (adminOnly(main)) return;
  const nr = +nrStr;
  if (isLan) localStorage.setItem('dartpulse:mein-board', JSON.stringify({ tid, nr }));
  let gameCleanup = null, currentId = null, showResult = null, idleBoard = null, idleStatus = ['', ''];

  const stopGame = () => { if (gameCleanup) { try { gameCleanup(); } catch { } } gameCleanup = null; currentId = null; setCamHost(null); };
  const stopIdle = () => { if (idleBoard) idleBoard.disconnect(); idleBoard = null; };

  const check = async () => {
    const t = await db.get('tournaments', tid);
    if (!t) { main.innerHTML = '<div class="card">Turnier nicht gefunden.</div>'; return; }
    const b = (await boardsOf(t)).find(x => x.nr === nr) || null;
    if (!b) { main.innerHTML = `<div class="card"><h2>Board ${nr} ist nicht eingerichtet</h2><p>Lege es im <a href="#/vorort/${tid}">Leitstand</a> an.</p></div>`; return; }
    if (showResult) return; // Ergebnis wird gerade angezeigt
    const matches = await db.list('matches', { tournament_id: tid });
    const m = matches.filter(x => x.board === nr && x.status !== 'done').sort((a, c) => new Date(c.called_at || 0) - new Date(a.called_at || 0))[0];
    if (m && m.id === currentId) return; // läuft bereits
    if (!m) { stopGame(); return idle(t, b, matches); }
    stopIdle(); stopGame();
    currentId = m.id;
    if (!m.live_state) {
      main.innerHTML = `<div class="hero" style="text-align:center;padding:40px 20px"><div class="muted">${esc(b.name)} · ${esc(t.name)} · ${esc(matchLabel(m, matches))}</div>
        <h1 style="font-size:clamp(2.4rem,7vw,4.5rem)">${esc(pname(m.p1))} <span class="muted">gegen</span> ${esc(pname(m.p2))}</h1>
        <p>Bitte ans Board. Nach dem Start wird ausgebullt – das System ermittelt, wer beginnt.</p><button class="btn primary" id="go" style="font-size:1.5rem;padding:12px 30px">Spiel starten</button></div>`;
      $('#go').onclick = () => startGame(t, b, m);
    } else startGame(t, b, m);
  };

  const startGame = async (t, b, m) => {
    const box = document.createElement('div'); main.innerHTML = ''; main.appendChild(box);
    currentId = m.id;
    const hand = isManualBoard(b);
    setCamHost(hand ? null : b.host, b.port);
    gameCleanup = await renderGame(box, m.id, {
      forceMode: 'local', bullOff: true, board: hand ? null : { host: b.host, port: b.port }, manualInput: hand, title: `${b.name} · ${t.name}`,
      onCancel: () => { currentId = null; check(); },
      onDone: row => {
        if (showResult) return;
        showResult = row;
        setTimeout(() => { showResult = null; stopGame(); check(); }, 9000);
      },
    }) || null;
  };

  const idle = (t, b, matches) => {
    const next = queue(matches).filter(x => !x.blocked).slice(0, 4);
    main.innerHTML = `<div class="hero" style="text-align:center;padding:40px 20px">
      <div class="muted">${esc(t.name)}</div><h1 style="font-size:clamp(3rem,9vw,6rem);margin:6px 0">${esc(b.name)}</h1>
      <p style="font-size:1.4rem"><span class="badge green" style="font-size:1.2rem">frei</span> – wartet auf das nächste Spiel</p>
      ${isManualBoard(b) ? '<p class="muted">⌨ Ohne Autodarts – gezählt wird hier am Tablet</p></div>'
        : `<p class="muted"><span class="dot ${idleStatus[0] === 'connected' ? 'on' : idleStatus[0] === 'error' ? 'err' : ''}" id="idot"></span> <span id="itext">${esc(idleStatus[1] || `Prüfe Autodarts ${b.host}:${b.port} …`)}</span></p></div>`}
      ${t.status === 'done' ? `<div class="card" style="text-align:center"><h2>🏆 ${esc(pname(t.winner))} gewinnt das Turnier</h2></div>` : ''}
      ${document.fullscreenElement || !document.documentElement.requestFullscreen ? '' : '<p style="text-align:center"><button class="btn ghost" id="fs">⛶ Vollbild</button></p>'}
      ${next.length ? `<div class="card"><h3>Als Nächstes in der Warteschlange</h3><ul class="list">${next.map(x => `<li>${esc(pname(x.p1))} gegen ${esc(pname(x.p2))}<span class="spacer"></span><small class="muted">${esc(matchLabel(x, matches))}</small></li>`).join('')}</ul></div>` : ''}`;
    const fs = $('#fs'); if (fs) fs.onclick = () => document.documentElement.requestFullscreen().catch(() => {});
    if (!idleBoard && !isManualBoard(b)) {
      idleBoard = new AutodartsBoard({ host: b.host, port: b.port, onDart: () => {}, onTakeout: () => {},
        onStatus: (s, text) => { idleStatus = [s, s === 'connected' ? 'Autodarts verbunden' : text]; const d = $('#idot'), tx = $('#itext'); if (d) d.className = `dot ${s === 'connected' ? 'on' : s === 'error' ? 'err' : ''}`; if (tx) tx.textContent = s === 'connected' ? 'Autodarts verbunden' : text; } });
      idleBoard.connect();
    }
  };

  await check();
  const stop = autoRefresh(['matches', 'tournaments', 'app_settings'], check, 500, { live: true });
  // Offline: dem Turnier-PC melden, dass an diesem Board ein Tablet läuft
  const hello = () => { if (isLan) lanApi.hello(nr, navigator.userAgent.match(/\(([^;)]+)/)?.[1] || ''); };
  hello(); const helloT = setInterval(hello, 10000);
  return () => { stop(); stopGame(); stopIdle(); clearInterval(helloT); };
}
