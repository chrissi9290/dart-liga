// ==UserScript==
// @name         DartPulse – Autodarts-Brücke (__CODE__)
// @namespace    dartpulse
// @version      2.1.1
// @description  Schickt die von Autodarts erkannten Darts an DartPulse (nur lesen, Code __CODE__)
// @match        https://play.autodarts.io/*
// @match        https://play.autodarts.com/*
// @include      http://*:3180/*
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      supabase.co
// @updateURL    __SELF__
// @downloadURL  __SELF__
// ==/UserScript==
(function () {
  'use strict';
  const SUPABASE_URL = '__URL__';
  const SUPABASE_KEY = '__KEY__';
  const TOPIC = 'ad-__CODE__';
  const BOOT = Math.random().toString(36).slice(2, 10);   // neu bei jedem Laden des Tabs
  const W = unsafeWindow;
  let seq = 0, lastState = null, lastActive = 0;
  const lastKey = {};                                     // je Board: zuletzt gesendeter Stand

  /* ---------- Senden: der Reihe nach, mit Wiederholung ---------- */
  const queue = []; let busy = false;
  function send(payload) {
    payload.v = 2; payload.seq = ++seq; payload.boot = BOOT;
    queue.push(payload); if (queue.length > 100) queue.splice(0, queue.length - 100);
    pump();
  }
  function pump() {
    if (busy || !queue.length) return;
    busy = true;
    const p = queue[0]; let tries = 0;
    const done = () => { queue.shift(); busy = false; pump(); };
    const retry = () => { if (++tries > 4) return done(); setTimeout(go, 300 * tries); };
    const go = () => GM_xmlhttpRequest({
      method: 'POST', url: SUPABASE_URL + '/realtime/v1/api/broadcast', timeout: 8000,
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY },
      data: JSON.stringify({ messages: [{ topic: TOPIC, event: 'state', payload: p, private: false }] }),
      onload: r => (r.status >= 200 && r.status < 300) ? done() : retry(),
      onerror: retry, ontimeout: retry,
    });
    go();
  }

  /* ---------- Board-Zustand aus den Autodarts-Nachrichten ---------- */
  function handle(m) {
    const d = m && (m.data || m);
    if (!d || !Array.isArray(d.throws)) return;
    const board = String(m.topic || d.id || d.boardId || '').split('.')[0];
    const throws = d.throws.map(t => {
      const seg = t.segment || t;
      const coords = t.coords || seg.coords || (t.coordsX != null && t.coordsY != null ? { x: t.coordsX, y: t.coordsY } : null);   // 2.0: coords, 2.1: coordsX/coordsY
      return { segment: { name: seg.name || t.segmentName, number: seg.number ?? t.segmentNumber, multiplier: seg.multiplier ?? t.multiplier, bed: seg.bed || t.bed }, coords };
    });
    const event = d.event || d.status || '';
    const key = JSON.stringify(throws) + '|' + event;
    if (lastKey[board] === key) return;
    lastKey[board] = key;
    lastState = { throws, event: '', board }; lastActive = Date.now();
    send({ throws, event, board });
  }
  function onRaw(txt) {
    if (typeof txt !== 'string' || (txt.indexOf('throws') < 0 && txt.indexOf('board') < 0)) return;
    try {
      const m = JSON.parse(txt);
      if (String(m.channel || '').includes('board') || Array.isArray((m.data || {}).throws) || Array.isArray(m.throws)) handle(m);
    } catch (e) { /* ignorieren */ }
  }

  /* ---------- Mitlesen ----------
     1) Jede WebSocket-Nachricht, die die Seite liest, läuft über MessageEvent.data –
        das klappt auch für Verbindungen, die Autodarts schon vor diesem Skript geöffnet hat.
     2) Zusätzlich hängen wir uns an neue WebSockets, damit wirklich jede Nachricht gelesen wird. */
  const handled = new WeakSet();
  try {
    const P = W.MessageEvent.prototype;
    const desc = Object.getOwnPropertyDescriptor(P, 'data');
    Object.defineProperty(P, 'data', {
      configurable: true, enumerable: desc.enumerable,
      get() {
        const v = desc.get.call(this);
        try {
          const t = this.target;
          if (t && typeof t.url === 'string' && /^wss?:/.test(t.url) && !handled.has(this)) { handled.add(this); onRaw(v); }
        } catch (e) { /* ignorieren */ }
        return v;
      },
    });
  } catch (e) { console.warn('[DartPulse] MessageEvent-Hook nicht möglich', e); }
  try {
    const Orig = W.WebSocket;
    const Patched = function (url, protocols) {
      const ws = protocols !== undefined ? new Orig(url, protocols) : new Orig(url);
      ws.addEventListener('message', ev => { void ev.data; });   // löst das Mitlesen oben aus
      return ws;
    };
    Patched.prototype = Orig.prototype;
    ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(k => { Patched[k] = Orig[k]; });
    W.WebSocket = Patched;
  } catch (e) { console.warn('[DartPulse] WebSocket-Hook nicht möglich', e); }

  /* ---------- Board-Manager-Seite (http://IP:3180) ----------
     Läuft das Skript direkt auf der Seite des Board Managers, verbinden wir uns selbst mit
     dessen Schnittstelle – ganz ohne play.autodarts.io und ohne Browser-Sperre fürs Heimnetz. */
  if (location.port === '3180') {
    const own = () => {
      let ws;
      try { ws = new W.WebSocket(`ws://${location.host}/api/events`); } catch (e) { return setTimeout(own, 3000); }
      ws.addEventListener('message', ev => { void ev.data; });
      ws.addEventListener('close', () => setTimeout(own, 2000));
    };
    own();
    console.log('[DartPulse] Brücke liest direkt am Board Manager mit');
  }

  /* ---------- Lebenszeichen alle 15 s ----------
     DartPulse merkt so, ob der Autodarts-Tab noch offen ist, und holt verpasste Darts nach. */
  setInterval(() => {
    if (lastState && Date.now() - lastActive < 3 * 3600 * 1000) send({ ...lastState, hb: true });
  }, 15000);

  console.log('[DartPulse] Autodarts-Brücke 2.0 aktiv, Code __CODE__');
})();
