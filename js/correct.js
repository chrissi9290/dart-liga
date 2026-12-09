// Korrektur einer Aufnahme: die drei Darts antippen und neu setzen
import { openModal, esc, $, $$ } from './ui.js';
import { dartLabel, dartValue } from './x01.js';
import { padHtml, bindPad } from './pad.js';

export function editVisit(oldDarts, title = 'Aufnahme korrigieren') {
  return new Promise(resolve => {
    let darts = (oldDarts || []).map(d => ({ s: d.s, m: d.m }));
    let slot = Math.min(darts.length, 2), mod = 1, done = false;
    openModal(`<h2>${esc(title)}</h2><p class="muted" style="margin-top:0">Tippe einen Dart an und wähle den richtigen Wert. Vorher: <b>${esc((oldDarts || []).map(dartLabel).join(' ') || '–')}</b></p>
      <div id="cv"></div>
      <div class="row" style="margin-top:14px"><button class="btn primary" id="csave">Korrektur speichern</button><button class="btn ghost" data-close>Abbrechen</button></div>`,
    (box, close) => {
      const draw = () => {
        $('#cv', box).innerHTML = `<div class="visit">${[0, 1, 2].map(i => `<button type="button" class="d ${darts[i] ? 'filled' : ''} ${i === slot ? 'sel' : ''}" data-slot="${i}">${darts[i] ? dartLabel(darts[i]) : '–'}</button>`).join('')}
          <div class="sum">${darts.reduce((a, d) => a + dartValue(d), 0)}</div></div>
          ${padHtml(mod, { skip: false })}
          <div class="row" style="margin-top:8px"><button class="btn small" id="cdel">Dart ${slot + 1} entfernen</button><small class="muted">z. B. wenn mit weniger Darts ausgecheckt wurde</small></div>`;
        $$('[data-slot]', box).forEach(b => b.onclick = () => { slot = Math.min(+b.dataset.slot, darts.length); draw(); });
        bindPad(box, { mod: { get: () => mod, set: v => mod = v }, redraw: draw,
          onDart: d => { darts[slot] = d; darts = darts.filter(Boolean); slot = Math.min(slot + 1, 2, darts.length); draw(); },
          onUndo: () => { darts.splice(slot, 1); slot = Math.max(0, Math.min(slot, darts.length)); draw(); }, onSkip: () => {} });
        $('#cdel', box).onclick = () => { darts.splice(slot, 1); slot = Math.max(0, Math.min(slot, darts.length)); draw(); };
      };
      draw();
      $('#csave', box).onclick = () => { done = true; close(); resolve(darts); };
      $$('[data-close]', box).forEach(b => b.addEventListener('click', () => { if (!done) resolve(null); }));
      const m = $('#modal'); m.onclick = e => { if (e.target === m) { close(); if (!done) resolve(null); } };
    });
  });
}
