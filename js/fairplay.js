// Fair Play: Ergebnisse bestätigen, Check-in mit 30 Minuten Wartezeit, Spiel abgeben, Einspruch.
import { db, auth, pname, players } from './store.js';
import { recordResult, legsToWinFor } from './competition.js';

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

async function legsFor(m) {
  const parent = m.league_id ? await db.get('leagues', m.league_id) : m.tournament_id ? await db.get('tournaments', m.tournament_id) : null;
  return legsToWinFor(parent || m).legsToWin;
}

export async function checkIn(m) {
  const me = auth.user?.id;
  const field = m.p1 === me ? 'checkin1' : m.p2 === me ? 'checkin2' : null;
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
  const opp = pr.by === m.p1 ? m.p2 : m.p1;
  return me === opp;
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
  const me = auth.user.id;
  const L = await legsFor(m);
  await recordResult(m, m.p1 === me ? 0 : L, m.p1 === me ? L : 0, [], { decision: { type: 'declined', against: me, at: iso() } });
  await say(m, `🏳️ ${pname(me)} hat das Spiel abgegeben – Wertung ${L} : 0 für ${pname(m.p1 === me ? m.p2 : m.p1)}. Einspruch beim Admin ist möglich.`);
}

/* ---- Einspruch ---- */
export const canAppeal = m => m.status === 'done' && m.decision && m.decision.against === auth.user?.id && (!m.appeal || m.appeal.at < m.decision.at);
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
export async function resetMatch(m, extra = {}) {
  if (m.stage === 'ko' && m.winner) {
    const all = await db.list('matches', { tournament_id: m.tournament_id });
    const next = all.find(x => x.stage === 'ko' && x.round === m.round + 1 && x.slot === Math.floor(m.slot / 2));
    if (next) {
      if (next.status === 'live' || next.status === 'done') throw new Error('Das nächste KO-Spiel läuft schon oder ist beendet – zuerst dieses zurücksetzen.');
      await db.update('matches', next.id, m.slot % 2 === 0 ? { p1: null } : { p2: null });
    } else if (m.tournament_id) await db.update('tournaments', m.tournament_id, { status: 'running', winner: null });
  }
  await db.remove('player_stats', { match_id: m.id });
  await db.update('matches', m.id, { status: 'open', scheduled_at: null, legs1: 0, legs2: 0, winner: null, live_state: null, finished_at: null,
    checkin1: null, checkin2: null, decision: null, pending_result: null, ...extra });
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
