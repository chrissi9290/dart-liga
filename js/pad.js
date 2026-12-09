// Tastenfeld zur Dart-Eingabe/Korrektur (wird im Training verwendet)
import { $$ } from './ui.js';

export function padHtml(mod, { skip = true, undo = true } = {}) {
  return `<div class="pad">
    <button class="mod ${mod === 2 ? 'on' : ''}" data-mod="2">DOUBLE</button><button class="mod ${mod === 3 ? 'on' : ''}" data-mod="3">TRIPLE</button>
    <button data-s="25">25</button><button data-s="0">MISS</button>
    ${undo ? '<button class="wide" data-undo>↶ Zurück</button>' : '<span class="wide"></span>'}${skip ? '<button data-skip title="Rest der Aufnahme als Miss">⏭</button>' : '<span></span>'}
    ${Array.from({ length: 20 }, (_, i) => `<button data-s="${i + 1}">${i + 1}</button>`).join('')}
  </div>`;
}

// mod: { get(), set(v) }  – Double/Triple-Umschalter, gilt für einen Dart
export function bindPad(root, { mod, onDart, onUndo, onSkip, redraw }) {
  $$('[data-mod]', root).forEach(b => b.onclick = () => { mod.set(mod.get() === +b.dataset.mod ? 1 : +b.dataset.mod); redraw(); });
  $$('[data-s]', root).forEach(b => b.onclick = () => {
    const s = +b.dataset.s; let m = s === 0 ? 1 : mod.get(); if (s === 25 && m === 3) m = 2;
    mod.set(1); onDart({ s, m });
  });
  $$('[data-undo]', root).forEach(b => b.onclick = onUndo);
  $$('[data-skip]', root).forEach(b => b.onclick = onSkip);
}
