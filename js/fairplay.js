// Fair Play: Ergebnisse bestätigen, Check-in mit 30 Minuten Wartezeit, Spiel abgeben, Einspruch.
import { db, auth, pname, players } from './store.js';
import { recordResult, legsToWinFor, sideOfUser, teamFormatOf, rollupTeamMatch } from './competition.js';

export const CHECKIN_BEFORE_MIN = 15; // Check-in öffnet 15 Minuten vor dem Termin
export const GRACE_MIN = 30;          // so lange wird auf den Gegner gewartet

const now = () => new Date();
const iso = () => new Date().toISOString();
const say = (m, text) => db.insert('messages', { match_id: m.id, author: auth.user?.id || m.p1, text }).catch(() => {});
export const isManaged = pid => !!players.get?.(pid)?.managed;

export function checkinInfo(m) {
  if (!m.scheduled_at || m.status === 'done' || m.decision) return null;
  const t = new Date(m.scheduled_at);
  const opens = new Date(t - CHECKIN_BEFORE_MIN * 60e3), deadline = new Date(+t + GRACE_MIN * 60e3);
  const n = now();
  return { opens, deadline, phase: n < opens ? 'before' : n <= deadline ? 'open' : 'over', c1: m.checkin1, c2: m.checkin2 };
}

const entityOf = (m, side) => side === 0 ? m.p1 : m.p2;
const sideOfEntity = (m, id) => id === m.p1 ? 0 : id === m.p2 ? 1 : sideOfUser(m, id);
async function legsFor(m) {
  if (m.kind === 'teammatch') { const l = m.league_id && await db.get('leagues', m.league_id); const tf = teamFormatOf(l); return tf.singles + tf.doubles; }
  const parent = m.league_id ? await db.get('leagues', m.league_id) : m.tournament_id ? await db.get('tournaments', m.tournament_id) : null;
  return legsToWinFor(m.game_mode ? m : (parent || m)).target;
}

export async function checkIn(m) {
  const me = auth.user?.id, side = sideOfUser(m, me);
  const field = side === 0 ? 'checkin1' : side === 1 ? 'checkin2' : null;
  if (!field) throw new Error('Nur die beiden Spieler können einchecken');
  const info = checkinInfo(m);
  if (!info || info.phase !== 'open') throw new Error('Einchecken geht nur ab 15 Minuten vor dem Termin bis 30 Minuten danach');
  await db.update('matches', m.id, { [field]: iso() });
  await say(m, `📍 ${pname(me)} ist da und wartet auf das Spiel.`);
}

// Nach Ablauf der Wartezeit: wer eingecheckt hat, gewinnt kampflos
export async function resolveNoShow(mIn) {
  const m = await db.get('matches', mIn.id);
  const info = m && checkinInfo(m);
  if (!info || info.phase !== 'over' || m.status === 'done') return false;
  const c1 = !!m.checkin1, c2 = !!m.checkin2;
  if (c1 === c2) return false; // beide da (spielen gerade) oder beide nicht da (Admin entscheidet)
  const absent = c1 ? m.p2 : m.p1;
  const L = await legsFor(m);
  await recordResult(m, c1 ? L : 0, c1 ? 0 : L, [], { decision: { type: 'noshow', against: absent, at: iso() } });
  await say(m, `⏱ ${pname(absent)} ist nicht innerhalb von ${GRACE_MIN} Minuten erschienen. Das Spiel wird mit ${L} : 0 für ${pname(c1 ? m.p1 : m.p2)} gewertet. Einspruch ist möglich.`);
  return true;
}

// Läuft im Hintergrund: offene Wartezeiten der eigenen Spiele (Admin: aller Spiele) prüfen
export async function sweepNoShows() {
  const me = auth.user?.id; if (!me) return;
  const all = await db.list('matches').catch(() => []);
  const due = all.filter(m => (auth.isAdmin || m.p1 === me || m.p2 === me) && checkinInfo(m)?.phase === 'over' && (!!m.checkin1 !== !!m.checkin2));
  for (const m of due) await resolveNoShow(m).catch(() => {});
}

/* ---- Ergebnis melden und bestätigen ---- */
export async function proposeResult(m, legs1, legs2, stats) {
  if (legs1 === legs2) throw new Error('Unentschieden ist nicht möglich');
  if (auth.isAdmin) return recordResult(m, legs1, legs2, stats); // Admin trägt direkt ein
  await db.update('matches', m.id, { pending_result: { legs1, legs2, stats, by: auth.user.id, at: iso() } });
  await say(m, `📝 ${pname(auth.user.id)} meldet das Ergebnis ${legs1} : ${legs2}. Der Gegner muss es bestätigen.`);
}
export const canConfirm = m => {
  const pr = m.pending_result; if (!pr) return false;
  const me = auth.user?.id;
  if (auth.isAdmin) return true;
  const mine = sideOfUser(m, me);
  return mine >= 0 && mine !== sideOfUser(m, pr.by);
};
export async function confirmResult(m) {
  const pr = m.pending_result;
  if (!canConfirm(m)) throw new Error('Bestätigen kann nur der Gegner (oder der Admin)');
  await recordResult(m, pr.legs1, pr.legs2, pr.stats || []);
  await say(m, `✅ Ergebnis ${pr.legs1} : ${pr.legs2} bestätigt${auth.isAdmin && ![m.p1, m.p2].includes(auth.user.id) ? ' (Admin)' : ''}.`);
}
export async function disputeResult(m, reason) {
  await db.update('matches', m.id, { pending_result: { ...m.pending_result, disputed: { by: auth.user.id, reason, at: iso() } } });
  await say(m, `⚠️ ${pname(auth.user.id)} widerspricht dem gemeldeten Ergebnis: „${reason}“. Der Admin entscheidet.`);
}
export async function withdrawResult(m) {
  await db.update('matches', m.id, { pending_result: null });
  await say(m, `↩️ Gemeldetes Ergebnis ${auth.isAdmin && m.pending_result?.by !== auth.user.id ? 'vom Admin verworfen' : 'zurückgezogen'}.`);
}

/* ---- Spiel abgeben (wird gegen mich gewertet) ---- */
export async function declineMatch(m) {
  const side = sideOfUser(m, auth.user.id); if (side < 0) throw new Error('Nur Spieler dieses Spiels können es abgeben');
  const L = await legsFor(m), loser = entityOf(m, side);
  await recordResult(m, side === 0 ? 0 : L, side === 0 ? L : 0, [], { decision: { type: 'declined', against: loser, at: iso() } });
  await say(m, `🏳️ ${pname(loser)} hat das Spiel abgegeben – Wertung ${L} : 0 für ${pname(entityOf(m, 1 - side))}. Einspruch beim Admin ist möglich.`);
}

/* ---- Einspruch ---- */
export const canAppeal = m => m.status === 'done' && !!m.decision && sideOfUser(m, auth.user?.id) >= 0 && sideOfUser(m, auth.user?.id) === sideOfEntity(m, m.decision.against) && (!m.appeal || m.appeal.at < m.decision.at);
export async function appeal(m, reason) {
  await db.update('matches', m.id, { appeal: { by: auth.user.id, reason, at: iso(), status: 'open' } });
  await say(m, `📣 ${pname(auth.user.id)} legt Einspruch ein: „${reason}“. Der Admin prüft das.`);
}
export async function decideAppeal(m, grant, note = '') {
  if (!auth.isAdmin) throw new Error('Nur der Admin entscheidet über Einsprüche');
  const ap = { ...m.appeal, status: grant ? 'granted' : 'rejected', decided_at: iso(), note };
  if (grant) await resetMatch(m, { appeal: ap });
  else await db.update('matches', m.id, { appeal: ap });
  await say(m, grant ? '⚖️ Einspruch stattgegeben: Die Wertung ist aufgehoben, das Spiel wird neu angesetzt.' : `⚖️ Einspruch abgelehnt${note ? `: ${note}` : ''}. Die Wertung bleibt.`);
}

// Spiel wieder auf "offen" setzen (Admin). Im KO-System nur, solange das Folgespiel noch nicht begonnen hat.
export async function resetMatch(m, extra = {}, fromParent = false) {
  if (m.stage === 'ko' && m.winner) {
    const all = await db.list('matches', { tournament_id: m.tournament_id });
    const next = all.find(x => x.stage === 'ko' && x.round === m.round + 1 && x.slot === Math.floor(m.slot / 2));
    const third = all.find(x => x.stage === 'ko3'), maxRound = Math.max(...all.filter(x => x.stage === 'ko').map(x => x.round));
    const thirdHit = third && m.round === maxRound - 1;
    if ((next && (next.status === 'live' || next.status === 'done')) || (thirdHit && (third.status === 'live' || third.status === 'done')))
      throw new Error('Das nächste KO-Spiel läuft schon oder ist beendet – zuerst dieses zurücksetzen.');
    if (next) await db.update('matches', next.id, m.slot % 2 === 0 ? { p1: null } : { p2: null });
    else if (m.tournament_id) await db.update('tournaments', m.tournament_id, { status: 'running', winner: null });
    if (thirdHit) await db.update('matches', third.id, m.slot % 2 === 0 ? { p1: null } : { p2: null });
  }
  if (m.stage === 'ko3' && m.winner && m.tournament_id) await db.update('tournaments', m.tournament_id, { status: 'running' });
  if (m.kind === 'teammatch') for (const r of await db.list('matches', { parent_id: m.id })) if (r.status === 'done' || r.status === 'live') await resetMatch(r, {}, true);
  await db.remove('player_stats', { match_id: m.id });
  await db.update('matches', m.id, { status: 'open', scheduled_at: null, legs1: 0, legs2: 0, winner: null, live_state: null, finished_at: null,
    checkin1: null, checkin2: null, decision: null, pending_result: null, ...extra });
  // Einzelspiel einer Begegnung zurückgesetzt: Begegnung wieder öffnen und neu zählen
  if (m.kind === 'rubber' && m.parent_id && !fromParent) {
    const p = await db.get('matches', m.parent_id);
    if (p?.status === 'done') await db.update('matches', p.id, { status: 'live', winner: null, finished_at: null });
    await rollupTeamMatch(m.parent_id);
  }
}

// Was der Admin prüfen sollte
export function reviewQueue(matches) {
  const n = now(), out = [];
  for (const m of matches) {
    if (m.appeal?.status === 'open') out.push({ m, kind: 'appeal', text: `Einspruch von ${pname(m.appeal.by)}: „${m.appeal.reason}“` });
    else if (m.pending_result?.disputed) out.push({ m, kind: 'dispute', text: `Ergebnis ${m.pending_result.legs1} : ${m.pending_result.legs2} – ${pname(m.pending_result.disputed.by)} widerspricht: „${m.pending_result.disputed.reason}“` });
    else if (m.pending_result) {
      const opp = m.pending_result.by === m.p1 ? m.p2 : m.p1;
      if (isManaged(opp) || n - new Date(m.pending_result.at) > 24 * 3600e3)
        out.push({ m, kind: 'pending', text: `Ergebnis ${m.pending_result.legs1} : ${m.pending_result.legs2} von ${pname(m.pending_result.by)} – ${isManaged(opp) ? 'Gegner hat kein Login' : 'seit über 24 Std. unbestätigt'}` });
    } else {
      const ci = checkinInfo(m);
      if (ci?.phase === 'over' && !m.checkin1 && !m.checkin2 && m.status !== 'live') out.push({ m, kind: 'noshow', text: 'Termin verstrichen – keiner hat eingecheckt' });
    }
  }
  return out;
}
