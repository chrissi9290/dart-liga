// Erzeugt das Tampermonkey-Skript für die Autodarts-Cloud-Brücke (mit deinen Werten ausgefüllt)
export function bridgeUserscript({ url, key, code }) {
  return `// ==UserScript==
// @name         Steel Circuit – Autodarts-Brücke (${code})
// @namespace    oche-arena
// @version      1.0
// @description  Schickt die von Autodarts erkannten Darts an Steel Circuit (nur lesen, Code ${code})
// @match        https://play.autodarts.io/*
// @match        https://play.autodarts.com/*
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      supabase.co
// ==/UserScript==
(function () {
  'use strict';
  const SUPABASE_URL = ${JSON.stringify(url)};
  const SUPABASE_KEY = ${JSON.stringify(key)};
  const TOPIC = ${JSON.stringify('ad-' + code)};
  let last = '';

  function send(payload) {
    GM_xmlhttpRequest({
      method: 'POST', url: SUPABASE_URL + '/realtime/v1/api/broadcast',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY },
      data: JSON.stringify({ messages: [{ topic: TOPIC, event: 'state', payload, private: false }] }),
    });
  }

  // Board-Zustand aus den Autodarts-Nachrichten herausfiltern
  function handle(msg) {
    const d = msg && (msg.data || msg);
    if (!d || !Array.isArray(d.throws)) return;
    const throws = d.throws.map(t => {
      const seg = t.segment || t;
      return { segment: { name: seg.name || t.segmentName, number: seg.number ?? t.segmentNumber, multiplier: seg.multiplier ?? t.multiplier, bed: seg.bed || t.bed }, coords: t.coords || null };
    });
    const key = JSON.stringify(throws) + '|' + (d.event || d.status || '');
    if (key === last) return;
    last = key;
    send({ throws, event: d.event || d.status || '' });
  }

  const W = unsafeWindow.WebSocket;
  function Patched(url, protocols) {
    const ws = protocols !== undefined ? new W(url, protocols) : new W(url);
    ws.addEventListener('message', ev => {
      if (typeof ev.data !== 'string') return;
      try { const m = JSON.parse(ev.data); if (String(m.channel || '').includes('board') || Array.isArray((m.data || {}).throws)) handle(m); } catch (e) { /* ignorieren */ }
    });
    return ws;
  }
  Patched.prototype = W.prototype;
  ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(k => { Patched[k] = W[k]; });
  unsafeWindow.WebSocket = Patched;
  console.log('[Steel Circuit] Autodarts-Brücke aktiv, Code ${code}');
})();
`;
}

// Scolia-Brücke: liest in der Scolia-Web-App (läuft im Browser) die erkannten Darts mit.
// Scolia veröffentlicht das Format der Web-App nicht, daher sucht das Skript in allen
// Nachrichten nach Würfen ("sector" wie s20/d20/t20/25/50) und Takeout-Ereignissen.
// Zusätzlich gibt es einen Mitschnitt, mit dem man unbekannte Formate nachreichen kann.
export function scoliaUserscript({ url, key, code }) {
  return `// ==UserScript==
// @name         Steel Circuit – Scolia-Brücke (${code})
// @namespace    oche-arena
// @version      1.0
// @description  Schickt die von Scolia erkannten Darts an Steel Circuit (nur lesen, Code ${code})
// @match        https://*.scoliadarts.com/*
// @match        https://scoliadarts.com/*
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @grant        GM_setClipboard
// @grant        unsafeWindow
// @connect      supabase.co
// ==/UserScript==
(function () {
  'use strict';
  const SUPABASE_URL = ${JSON.stringify(url)};
  const SUPABASE_KEY = ${JSON.stringify(key)};
  const TOPIC = ${JSON.stringify('ad-' + code)};
  const visit = [];          // Darts, die gerade im Board stecken
  const seenIds = new Set(); // doppelte Meldungen ignorieren
  const recording = [];      // Mitschnitt der letzten Nachrichten
  let hits = 0;

  function send(event) {
    GM_xmlhttpRequest({
      method: 'POST', url: SUPABASE_URL + '/realtime/v1/api/broadcast',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY },
      data: JSON.stringify({ messages: [{ topic: TOPIC, event: 'state', payload: { source: 'scolia', throws: visit.slice(), event }, private: false }] }),
    });
  }

  // "s20" | "d16" | "t19" | "25" | "50" | "Bull" | "None" -> Segmentname für Steel Circuit
  function sectorName(v) {
    const s = String(v == null ? '' : v).trim().toUpperCase();
    if (!s || s === 'NONE' || s === 'NULL' || s.includes('MISS') || s.includes('OUT')) return 'Miss';
    if (s === '50' || s === 'BULL' || s === 'DB' || s === 'D25' || s === 'BULLSEYE') return 'Bull';
    if (s === '25' || s === 'SB' || s === 'S25' || s === 'OUTER BULL') return '25';
    let m = s.match(/^([SDT])\\s*(\\d{1,2})$/); if (m && +m[2] >= 1 && +m[2] <= 20) return m[1] + (+m[2]);
    m = s.match(/^(SINGLE|DOUBLE|TRIPLE)\\s*(\\d{1,2})$/); if (m) return m[1][0] + (+m[2]);
    return null;
  }

  function toThrow(o) {
    let name = null;
    for (const k of ['sector', 'Sector', 'segment', 'field', 'sectorName']) {
      if (o[k] !== undefined && typeof o[k] !== 'object') { name = sectorName(o[k]); if (name) break; }
    }
    if (!name && isFinite(o.number ?? o.score) && isFinite(o.multiplier)) {
      const n = +(o.number ?? o.score), mu = +o.multiplier;
      name = n === 0 ? 'Miss' : n === 25 ? (mu === 2 ? 'Bull' : '25') : (['', 'S', 'D', 'T'][mu] || 'S') + n;
    }
    if (!name) return null;
    let c = o.coordinates || o.coords || o.position || null, coords = null;
    if (Array.isArray(c) && c.length >= 2) c = { x: c[0], y: c[1] };
    if (c && isFinite(c.x) && isFinite(c.y)) {
      const big = Math.abs(c.x) > 2 || Math.abs(c.y) > 2; // vermutlich Millimeter -> auf Doppelring-Radius (170 mm) umrechnen
      coords = big ? { x: c.x / 170, y: c.y / 170 } : { x: +c.x, y: +c.y };
    }
    return { segment: { name }, coords };
  }

  // Nachricht rekursiv nach Wurf- und Takeout-Hinweisen durchsuchen
  function scan(node, depth, typeHint) {
    if (!node || typeof node !== 'object' || depth > 6) return;
    if (Array.isArray(node)) { node.forEach(n => scan(n, depth + 1, typeHint)); return; }
    const type = String(node.type || node.event || node.name || node.action || typeHint || '').toUpperCase();
    if (/TAKEOUT/.test(type) && /(FINISH|END|COMPLETE|DONE)/.test(type)) { takeout(); return; }
    const looksLikeThrow = /THROW|DART/.test(type) || 'sector' in node || 'Sector' in node;
    if (looksLikeThrow) {
      const t = toThrow(node.payload && typeof node.payload === 'object' ? { ...node, ...node.payload } : node);
      if (t) { addThrow(t, node.id || node.throwId || node.detectionTime || (node.payload || {}).id); return; }
    }
    for (const k in node) if (node[k] && typeof node[k] === 'object') scan(node[k], depth + 1, type);
  }

  function addThrow(t, id) {
    if (id != null) { if (seenIds.has(String(id))) return; seenIds.add(String(id)); if (seenIds.size > 200) seenIds.clear(); }
    if (visit.length >= 3) visit.length = 0; // Sicherheitsnetz, falls ein Takeout verpasst wurde
    visit.push(t); hits++;
    console.log('[Steel Circuit] Scolia-Wurf erkannt:', t.segment.name);
    send('throw');
  }
  function takeout() {
    visit.length = 0;
    console.log('[Steel Circuit] Takeout beendet');
    send('Takeout finished');
  }

  function onMessage(raw) {
    if (typeof raw !== 'string') return;
    recording.push(new Date().toISOString().slice(11, 23) + '  ' + raw.slice(0, 1500));
    if (recording.length > 300) recording.shift();
    let txt = raw.replace(/^\\d+/, ''); // socket.io-Präfix ("42[...]") entfernen
    let msg; try { msg = JSON.parse(txt); } catch (e) { return; }
    if (typeof msg === 'string') { try { msg = JSON.parse(msg); } catch (e) { return; } }
    if (Array.isArray(msg) && typeof msg[0] === 'string') { scan(msg[1], 0, msg[0]); return; }
    scan(msg, 0, '');
  }

  const W = unsafeWindow.WebSocket;
  function Patched(url, protocols) {
    const ws = protocols !== undefined ? new W(url, protocols) : new W(url);
    ws.addEventListener('message', ev => { try { onMessage(ev.data); } catch (e) { /* ignorieren */ } });
    return ws;
  }
  Patched.prototype = W.prototype;
  ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(k => { Patched[k] = W[k]; });
  unsafeWindow.WebSocket = Patched;

  GM_registerMenuCommand('Mitschnitt kopieren (für Steel Circuit)', () => {
    GM_setClipboard('Steel Circuit Scolia-Mitschnitt – erkannte Würfe: ' + hits + '\\n' + recording.join('\\n'));
    alert('Mitschnitt kopiert (' + recording.length + ' Nachrichten, ' + hits + ' Würfe erkannt).');
  });
  setTimeout(() => send('hello'), 1500);
  setInterval(() => send('hello'), 30000);
  console.log('[Steel Circuit] Scolia-Brücke aktiv, Code ${code}');
})();
`;
}
