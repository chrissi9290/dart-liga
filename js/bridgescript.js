// Erzeugt das Tampermonkey-Skript für die Autodarts-Cloud-Brücke (mit deinen Werten ausgefüllt)
export function bridgeUserscript({ url, key, code }) {
  return `// ==UserScript==
// @name         Oche Arena – Autodarts-Brücke (${code})
// @namespace    oche-arena
// @version      1.0
// @description  Schickt die von Autodarts erkannten Darts an Oche Arena (nur lesen, Code ${code})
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
  console.log('[Oche Arena] Autodarts-Brücke aktiv, Code ${code}');
})();
`;
}
