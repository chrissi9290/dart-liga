// Streaming-Overlay für OBS (Browserquelle): durchsichtiger Hintergrund, Scoreboard im TV-Stil.
// URL: #/overlay/<spiel-id>?pos=bl|br|bc|tl|tr&scale=1&stats=1&chroma=0
import { db, pname } from '../store.js';
import { esc, query, num } from '../ui.js';
import { replay, currentRest, checkout, computeStats, throwerOf, modeLabel, progressLabel } from '../x01.js';
import { roundName } from '../competition.js';
import { replayMulti, multiLabel, CRICKET_NUMS } from '../multigame.js';

export async function render(main, id) {
  const q = query();
  const pos = q.get('pos') || 'bl', scale = Math.min(3, Math.max(.5, +q.get('scale') || 1));
  const showStats = q.get('stats') !== '0';
  document.body.classList.add('overlay-mode');
  document.body.classList.toggle('chroma', q.get('chroma') === '1');
  main.innerHTML = `<div class="ov ov-${esc(pos)}" style="--ovs:${scale}"><div id="ovbox"></div></div><div class="ov-flash" id="ovflash"></div>`;

  let m = await db.get('matches', id), ctx = '', lastKey = '';
  if (!m) { main.innerHTML = '<div class="ov ov-bl"><div class="ov-card">Spiel nicht gefunden</div></div>'; return; }
  const parent = m.league_id ? await db.get('leagues', m.league_id) : m.tournament_id ? await db.get('tournaments', m.tournament_id) : null;
  if (parent && m.league_id) ctx = `${parent.name} · ${m.matchday}. Spieltag`;
  if (parent && m.tournament_id) {
    if (m.stage === 'ko') { const all = await db.list('matches', { tournament_id: m.tournament_id }); ctx = `${parent.name} · ${roundName(m.round, Math.max(...all.filter(x => x.stage === 'ko').map(x => x.round)))}`; }
    else ctx = `${parent.name} · Gruppe ${'ABCDEFGHIJKLMNOP'[m.group_no - 1] || ''}`;
  }
  if (!ctx) ctx = m.kind === 'friendly' ? 'Freundschaftsspiel' : 'Steel Circuit';

  const flash = (text, cls) => {
    const el = document.getElementById('ovflash'); if (!el) return;
    el.className = `ov-flash show ${cls}`; el.innerHTML = `<span>${esc(text)}</span>`;
    clearTimeout(flash.t); flash.t = setTimeout(() => { el.className = 'ov-flash'; }, 2600);
  };

  const draw = () => {
    const box = document.getElementById('ovbox'); if (!box) return;
    const game = m.live_state;
    if (!game) {
      box.innerHTML = `<div class="ov-card ov-next"><div class="ov-ctx">${esc(ctx)}</div>
        <div class="ov-vs"><b>${esc(pname(m.p1))}</b><i>gegen</i><b>${esc(pname(m.p2))}</b></div>
        <div class="ov-sub">${m.status === 'done' ? `Endstand ${m.legs1} : ${m.legs2}` : m.scheduled_at ? `Beginn ${new Date(m.scheduled_at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr` : 'Gleich geht es los'}</div></div>`;
      return;
    }
    if (game.kind === 'multi') {
      const ms = replayMulti(game);
      box.innerHTML = `<div class="ov-card"><div class="ov-head"><span class="ov-ctx">${esc(ctx)}</span><span>${esc(multiLabel(game.cfg))}</span></div>
        ${[0, 1].map(i => `<div class="ov-row ${ms.winner == null && ms.current === i ? 'on' : ''} ${ms.winner === i ? 'won' : ''}"><div class="ov-arrow"></div><div class="ov-name"><b>${esc(pname(i ? m.p2 : m.p1))}</b>${game.cfg.type !== 'x01' ? `<small>${CRICKET_NUMS.map(x => `${x === 25 ? 'B' : x}${'·/✕Ⓧ'[Math.min(3, ms.marks[i][x])]}`).join(' ')}</small>` : ''}</div><div class="ov-num ov-legs">${ms.legsWon[i]}</div><div class="ov-score">${ms.winner === i ? '🏆' : game.cfg.type === 'x01' ? ms.rest[i] : ms.points[i]}</div></div>`).join('')}</div>`;
      return;
    }
    const st = replay(game);
    const cr = currentRest(st), stats = computeStats(st);
    const active = st.winner == null ? cr.p : -1;
    const sets = !!st.cfg.setsToWin;
    const names = [pname(m.p1), pname(m.p2)];
    const last = p => [...st.visits].reverse().find(v => v.p === p && v.done);
    const row = i => {
      const rest = i === active ? cr.rest : st.rest[i];
      const t = throwerOf(st, i);
      return `<div class="ov-row ${i === active ? 'on' : ''} ${st.winner === i ? 'won' : ''}">
        <div class="ov-arrow"></div>
        <div class="ov-name"><b>${esc(names[i])}</b>${t ? `<small>🎯 ${esc(pname(t))}</small>` : ''}${showStats ? `<small>Ø ${num(stats[i].avg)}${last(i) ? ` · zuletzt ${last(i).bust ? 'Bust' : last(i).total}` : ''}</small>` : ''}</div>
        ${sets ? `<div class="ov-num ov-sets">${st.setsWon[i]}</div>` : ''}
        <div class="ov-num ov-legs">${sets ? st.setLegs[i] : st.legsWon[i]}</div>
        <div class="ov-score">${st.winner === i ? '🏆' : rest}</div></div>`;
    };
    const co = st.winner == null && !cr.pending ? checkout(cr.rest, cr.dartsLeft, st.cfg.out) : null;
    box.innerHTML = `<div class="ov-card">
      <div class="ov-head"><span class="ov-ctx">${esc(ctx)}</span><span>${esc(modeLabel(st.cfg))} · ${esc(progressLabel(st))}</span></div>
      <div class="ov-cols"><span></span><span></span>${sets ? '<span>S</span>' : ''}<span>L</span><span></span></div>
      ${row(0)}${row(1)}
      <div class="ov-co ${co || cr.pending ? 'show' : ''}">${cr.pending ? 'Darts ziehen …' : co ? `<b>Checkout</b> ${esc(co)}` : ''}</div>
    </div>`;
    // Einblendungen für 180, Game shot und Matchgewinn
    const lv = st.visits[st.visits.length - 1];
    const key = `${st.visits.length}|${st.winner}`;
    if (lastKey && key !== lastKey && lv?.done) {
      if (st.winner != null) flash(`Game shot and the match – ${names[st.winner]}`, 'match');
      else if (lv.finish) flash(`Game shot – ${lv.before}`, 'leg');
      else if (lv.total === 180) flash('180', 'max');
    }
    lastKey = key;
  };
  draw();
  const unsub = db.subscribe('matches', p => { if (p.new?.id === id) { m = { ...m, ...p.new }; draw(); } });
  return () => { unsub(); document.body.classList.remove('overlay-mode', 'chroma'); };
}

// Dialog auf der Spielseite: Link für OBS zusammenstellen
export function overlayLink(id, opts = {}) {
  const base = location.href.split('#')[0];
  const qs = Object.entries(opts).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return `${base}#/overlay/${id}${qs ? `?${qs}` : ''}`;
}
