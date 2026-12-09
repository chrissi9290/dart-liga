// Ansager im TV-Stil: britische Stimme, Zahlen ausgeschrieben ("one hundred and forty"),
// "Game shot", "you require …". Optional eigene Sounddateien für 180 / Game shot / No score.
const KEY = 'dartliga:caller';
const SOUND_KEY = k => `dartliga:sound:${k}`;
export const SOUND_SLOTS = [['180', '180'], ['gameshot', 'Game shot'], ['bust', 'No score']];

export function getCaller() {
  try { return { on: false, voice: '', rate: .92, pitch: .9, require: true, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { on: false }; }
}
export function saveCaller(c) { localStorage.setItem(KEY, JSON.stringify(c)); }

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
export function words(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
  const h = Math.floor(n / 100), r = n % 100;
  return `${ONES[h]} hundred${r ? ' and ' + words(r) : ''}`;
}

export function voices() {
  if (!('speechSynthesis' in window)) return [];
  return speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang));
}
function pickVoice(pref) {
  const vs = voices();
  return vs.find(v => v.name === pref)
    || vs.find(v => /UK English Male|Daniel|George|Arthur|Ryan|Oliver/i.test(v.name))
    || vs.find(v => /en-GB/i.test(v.lang)) || vs[0] || null;
}

function playSound(slot) {
  const data = localStorage.getItem(SOUND_KEY(slot));
  if (!data) return false;
  try { new Audio(data).play(); return true; } catch { return false; }
}
export function saveSound(slot, dataUrl) { if (dataUrl) localStorage.setItem(SOUND_KEY(slot), dataUrl); else localStorage.removeItem(SOUND_KEY(slot)); }
export const hasSound = slot => !!localStorage.getItem(SOUND_KEY(slot));

export function say(text, force = false) {
  const c = getCaller();
  if ((!c.on && !force) || !('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  const v = pickVoice(c.voice); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-GB';
  u.rate = c.rate || .92; u.pitch = c.pitch || .9;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}

// Nach einer Aufnahme ansagen. names[i] = Spielername
export function callVisit(before, after, names, action = {}) {
  const c = getCaller();
  if (!c.on) return;
  const legEnded = after.legNo !== before.legNo || (after.winner != null && before.winner == null);
  if (legEnded) {
    if (!playSound('gameshot')) say(after.winner != null ? 'Game shot, and the match!' : `Game shot, and the ${ordinal(after.legs.length)} leg!`);
    return;
  }
  const v = after.visits[after.visits.length - 1];
  const prevCount = before.visits.filter(x => x.done).length, nowCount = after.visits.filter(x => x.done).length;
  if (!v || !v.done || nowCount === prevCount) return;
  if (v.bust) { if (!playSound('bust')) say('No score!'); return; }
  if (v.total === 180) { if (!playSound('180')) say('One hundred and eighty!'); }
  else say(v.total === 0 ? 'No score!' : words(v.total));
  // "… you require 81"
  if (c.require !== false) {
    const next = after.pendingNext ? 1 - after.current : after.current, rest = after.rest[next];
    if (rest <= 170 && rest > 1 && ![169, 168, 166, 165, 163, 162, 159].includes(rest)) {
      setTimeout(() => say(`${names[next]}, you require ${words(rest)}.`), 1600);
    }
  }
}
const ordinal = n => ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth'][n - 1] || 'next';
