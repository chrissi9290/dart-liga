import { db, auth, pname } from '../store.js';
import { esc, $, $$, isoDate, fmtDateLong, fmtTime, autoRefresh } from '../ui.js';

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

export async function render(main) {
  const now = new Date();
  let y = now.getFullYear(), mo = now.getMonth(), onlyMine = false;

  const draw = async () => {
    const [matches, tournaments, leagues] = await Promise.all([db.list('matches'), db.list('tournaments'), db.list('leagues')]);
    const me = auth.user?.id;
    const lname = new Map(leagues.map(l => [l.id, l.name]));
    const events = [];
    tournaments.forEach(t => events.push({ date: t.date, time: t.start_time || '', cls: 't', text: `🏆 ${t.name}`, href: `#/turnier/${t.id}`, mine: true }));
    const deadlines = new Map();
    matches.forEach(m => {
      if (m.tournament_id) return; // Turnierspiele stehen im Turnier
      const mine = me && (m.p1 === me || m.p2 === me);
      if (m.scheduled_at) {
        events.push({ date: isoDate(m.scheduled_at), time: fmtTime(m.scheduled_at), cls: m.kind === 'friendly' ? 'f' : 'l',
          text: `${fmtTime(m.scheduled_at)} ${pname(m.p1)} – ${pname(m.p2)}${m.status === 'done' ? ` (${m.legs1}:${m.legs2})` : ''}`, href: `#/spiel/${m.id}`, mine });
      }
      if (m.league_id && m.deadline) {
        const k = `${m.league_id}|${m.matchday}`;
        if (!deadlines.has(k)) deadlines.set(k, { date: isoDate(m.deadline), time: '23:59', cls: 'd', text: `⏰ ${lname.get(m.league_id) || 'Liga'}: Ende ${m.matchday}. Spieltag`, href: `#/liga/${m.league_id}`, mine: false, lid: m.league_id });
        if (mine) deadlines.get(k).mine = true;
      }
    });
    events.push(...deadlines.values());
    const ev = events.filter(e => !onlyMine || e.mine).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

    const first = new Date(y, mo, 1);
    const startOffset = (first.getDay() + 6) % 7; // Montag zuerst
    const gridStart = new Date(y, mo, 1 - startOffset);
    const today = isoDate(new Date());
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart); d.setDate(gridStart.getDate() + i);
      const ds = isoDate(d);
      const dayEv = ev.filter(e => e.date === ds);
      cells += `<div class="day ${d.getMonth() !== mo ? 'other' : ''} ${ds === today ? 'today' : ''}"><div class="n">${d.getDate()}</div>
        ${dayEv.slice(0, 4).map(e => `<a class="ev ${e.cls}" href="${e.href}" title="${esc(e.text)}">${esc(e.text)}</a>`).join('')}${dayEv.length > 4 ? `<small class="muted">+${dayEv.length - 4} weitere</small>` : ''}</div>`;
      if (i === 34) { const nx = new Date(gridStart); nx.setDate(gridStart.getDate() + 35); if (nx.getMonth() !== mo) break; }
    }
    const monthStr = `${y}-${String(mo + 1).padStart(2, '0')}`;
    const list = ev.filter(e => e.date.startsWith(monthStr) && e.date >= (monthStr === today.slice(0, 7) ? today : '0'));

    main.innerHTML = `<div class="pagehead"><h1>Kalender</h1>
      <div class="row"><button class="btn" id="prev">‹</button><b style="min-width:140px;text-align:center">${MONTHS[mo]} ${y}</b><button class="btn" id="next">›</button>
      <button class="btn ghost" id="today">Heute</button>
      ${me ? `<label class="row" style="color:var(--text);margin:0"><input type="checkbox" id="mine" ${onlyMine ? 'checked' : ''}> nur meine</label>` : ''}</div></div>
      <div class="cal-legend"><span class="ev t">Turnier</span><span class="ev l">Ligaspiel</span><span class="ev f">Freundschaftsspiel</span><span class="ev d">Spieltag-Ende</span></div>
      <div class="cal">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(d => `<div class="dow">${d}</div>`).join('')}${cells}</div>
      <div class="card" style="margin-top:16px"><h2>Termine im ${MONTHS[mo]}</h2>
        ${list.length ? `<ul class="list">${list.map(e => `<li><span style="min-width:150px">${fmtDateLong(e.date)}</span><a href="${e.href}">${esc(e.text)}</a></li>`).join('')}</ul>` : '<div class="empty">Keine Termine.</div>'}
        <p class="muted"><small>Ligaspiele erscheinen hier, sobald beide Spieler einen Termin bestätigt haben (auf der Spielseite „Termin absprechen“).</small></p></div>`;
    $('#prev').onclick = () => { mo--; if (mo < 0) { mo = 11; y--; } draw(); };
    $('#next').onclick = () => { mo++; if (mo > 11) { mo = 0; y++; } draw(); };
    $('#today').onclick = () => { y = now.getFullYear(); mo = now.getMonth(); draw(); };
    const cb = $('#mine'); if (cb) cb.onchange = () => { onlyMine = cb.checked; draw(); };
  };
  await draw();
  return autoRefresh(['matches', 'tournaments'], draw);
}
