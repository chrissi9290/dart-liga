// Trainingsplan nach Schwäche: wertet Spiele und Trainings aus und schlägt passende Übungen vor
import { db } from './store.js';
import { replay, dartValue } from './x01.js';
import { aggregate } from './statsagg.js';
import { num } from './ui.js';

const singleOut = r => r === 50 || (r > 0 && r <= 40 && r % 2 === 0);

export async function analyze(pid) {
  const [stats, matches, training] = await Promise.all([
    db.list('player_stats').catch(() => []), db.list('matches').catch(() => []), db.list('training_results', { player_id: pid }).catch(() => [])]);
  const agg = aggregate(stats.filter(r => r.player_id === pid))[0] || null;

  // Doppelquote je Doppel aus gespeicherten Spielverläufen (Dart auf ein Finish mit einem Dart)
  const per = {};
  let scoringVisits = 0, scoringPts = 0;
  for (const m of matches.filter(x => x.live_state && x.live_state.kind !== 'multi' && (x.p1 === pid || x.p2 === pid)).slice(-60)) {
    const g = m.live_state; const idx = g.players?.findIndex(p => p.id === pid); if (idx == null || idx < 0) continue;
    let st; try { st = replay(g); } catch { continue; }
    for (const v of st.visits) {
      if (v.p !== idx || !v.darts) continue;
      if (v.before > 170 && v.darts.length === 3 && !v.bust) { scoringVisits++; scoringPts += v.total; }
      let rem = v.before;
      for (const d of v.darts) {
        if (singleOut(rem)) {
          const t = rem === 50 ? 25 : rem / 2;
          const p = per[t] || (per[t] = { a: 0, h: 0 }); p.a++;
          if (d.s === t && d.m === 2) p.h++;
        }
        rem -= dartValue(d); if (rem <= 1) break;
      }
    }
  }
  const doubles = Object.entries(per).map(([t, v]) => ({ t: +t, a: v.a, h: v.h, rate: v.h / v.a })).filter(x => x.a >= 3).sort((a, b) => a.rate - b.rate);
  const trainBest = mode => { const xs = training.filter(r => r.mode === mode).slice(-5).map(r => +r.score); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; };
  const lastTrained = mode => { const xs = training.filter(r => r.mode === mode).map(r => new Date(r.created_at)); return xs.length ? Math.max(...xs) : 0; };

  const m = {
    avg: agg?.avg || null, f9: agg?.f9avg || null, co: agg && agg.co_att ? agg.co_pct : null, matches: agg?.matches || 0,
    highFinish: agg?.high_finish || 0, scoringAvg: scoringVisits ? scoringPts / scoringVisits : null,
    weakDoubles: doubles.slice(0, 3), bob: trainBest('bob27'), coTrain: trainBest('checkout'),
  };

  const recs = [];
  // 1) Checkout-Schwäche
  if (m.co != null && m.co < 30) recs.push({ mode: 'checkout', opts: { range: 'mid', rounds: 10, darts: 6 }, why: `Deine Checkout-Quote liegt bei ${num(m.co, 1)} %. Mit 6 Darts pro Finish übst du ruhige Checkout-Wege.` });
  // 2) Schwache Doppel gezielt
  if (m.weakDoubles.length) {
    const ts = m.weakDoubles.map(d => d.t);
    recs.push({ mode: 'doubles', opts: { targets: ts.join(','), darts: 30 }, why: `Schwächste Doppel: ${m.weakDoubles.map(d => `${d.t === 25 ? 'Bull' : 'D' + d.t} ${Math.round(d.rate * 100)} %`).join(', ')}.` });
  } else if (m.bob == null || m.bob < 150) {
    recs.push({ mode: 'bob27', opts: {}, why: m.bob == null ? 'Noch keine Doppel-Werte – Bob\'s 27 zeigt, wo du stehst.' : `Bob's 27 im Schnitt ${Math.round(m.bob)} Punkte – Doppel sind ausbaufähig.` });
  }
  // 3) Scoring
  const sc = m.scoringAvg ?? m.avg;
  if (sc == null || sc < 70) recs.push({ mode: 'scoring', opts: { visits: 20 }, why: sc == null ? 'Noch keine Scoring-Werte – 20 Aufnahmen auf die T20 als Grundlage.' : `Im Scoring-Bereich (Rest über 170) wirfst du Ø ${num(sc)} pro Aufnahme – mehr Treffer im 20er-Bereich bringen am schnellsten Punkte.` });
  // 4) Hohe Finishes
  if (m.avg != null && m.avg >= 55 && m.highFinish < 100) recs.push({ mode: 'c121', opts: { rounds: 10 }, why: `Dein höchstes Finish ist ${m.highFinish || '–'}. Die 121-Challenge trainiert Finishes über 100.` });
  // 5) Aufwärmen, falls lange nichts gemacht
  if (Date.now() - lastTrained('atc') > 14 * 864e5) recs.push({ mode: 'atc', opts: { variant: 'single' }, why: 'Zum Aufwärmen und für saubere Gruppierung.' });
  if (recs.length < 3) recs.push({ mode: 'shanghai', opts: { rounds: 7 }, why: 'Abwechslung und Treffsicherheit auf alle Felder.' });

  return { metrics: m, recs: recs.slice(0, 4) };
}
