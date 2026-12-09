// Freunde, Gegnersuche per Name und Bewertungen
import { db, auth, players, pname } from './store.js';
import { esc, num } from './ui.js';

export async function loadFriends() {
  const me = auth.user?.id;
  if (!me) return { friends: [], incoming: [], outgoing: [], rows: [] };
  let rows = [];
  try { rows = (await db.list('friendships')).filter(r => r.requester === me || r.addressee === me); } catch { rows = []; }
  const friends = rows.filter(r => r.status === 'accepted').map(r => r.requester === me ? r.addressee : r.requester);
  return {
    rows, friends: [...new Set(friends)],
    incoming: rows.filter(r => r.status === 'pending' && r.addressee === me),
    outgoing: rows.filter(r => r.status === 'pending' && r.requester === me),
  };
}

// Spieler über den genauen Namen finden (Groß-/Kleinschreibung egal)
export function findByName(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return null;
  return [...players.values()].find(p => !p.is_team && p.name.trim().toLowerCase() === n) || null;
}

// Auswahl: Freunde als Liste, alle anderen nur über den genauen Namen
export function opponentPickerHtml(friendIds, prefix = 'opp') {
  const me = auth.user?.id;
  const fr = friendIds.filter(id => id !== me && players.has(id)).sort((a, b) => pname(a).localeCompare(pname(b)));
  return `<div class="fields">
    <div><label>Freund</label><select name="${prefix}_friend"><option value="">${fr.length ? 'Freund auswählen …' : 'noch keine Freunde'}</option>${fr.map(id => `<option value="${id}">${esc(pname(id))}</option>`).join('')}</select></div>
    <div><label>oder genauen Spielernamen eingeben</label><input name="${prefix}_name" placeholder="z. B. Mike" autocomplete="off"></div></div>`;
}
export function resolveOpponent(form, prefix = 'opp') {
  const f = form[`${prefix}_friend`]?.value, n = form[`${prefix}_name`]?.value;
  if (n && n.trim()) {
    const p = findByName(n);
    if (!p) throw new Error(`Keinen Spieler mit dem Namen „${n.trim()}“ gefunden`);
    if (p.id === auth.user?.id) throw new Error('Du kannst nicht gegen dich selbst spielen');
    return p.id;
  }
  if (f) return f;
  throw new Error('Bitte einen Freund auswählen oder einen Namen eingeben');
}

// Bewertungen
export function ratingSummary(ratings, pid) {
  const rs = ratings.filter(r => r.rated === pid);
  if (!rs.length) return { n: 0, fair: 0, quality: 0, total: 0 };
  const fair = rs.reduce((a, r) => a + r.fairness, 0) / rs.length;
  const quality = rs.reduce((a, r) => a + r.quality, 0) / rs.length;
  return { n: rs.length, fair, quality, total: (fair + quality) / 2 };
}
export function stars(v, max = 5) {
  const full = Math.round(v * 2) / 2;
  let s = '';
  for (let i = 1; i <= max; i++) s += full >= i ? '★' : full >= i - .5 ? '⯪' : '☆';
  return `<span class="stars" title="${num(v, 1)} von ${max}">${s}</span>`;
}
export function ratingBadge(sum) {
  if (!sum.n) return '<span class="muted">noch keine Bewertung</span>';
  return `${stars(sum.total)} <b>${num(sum.total, 1)}</b> <small class="muted">(${sum.n} Bewertung${sum.n > 1 ? 'en' : ''})</small>`;
}
export function starInput(name, label) {
  return `<div><label>${esc(label)}</label><div class="star-input" data-name="${name}">${[1, 2, 3, 4, 5].map(i => `<button type="button" data-v="${i}" aria-label="${i} von 5">☆</button>`).join('')}<input type="hidden" name="${name}" value=""></div></div>`;
}
export function bindStarInputs(root) {
  root.querySelectorAll('.star-input').forEach(w => {
    const inp = w.querySelector('input');
    const paint = v => w.querySelectorAll('button').forEach(b => b.textContent = +b.dataset.v <= v ? '★' : '☆');
    w.querySelectorAll('button').forEach(b => b.onclick = () => { inp.value = b.dataset.v; paint(+b.dataset.v); });
  });
}
