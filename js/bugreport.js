// „Fehler melden“: Beschreibung + Seite + technische Angaben landen beim Admin
import { db, auth, isOnline } from './store.js';
import { openModal, toast, fail, esc } from './ui.js';
import { getBoardSettings } from './autodarts.js';

const errors = [];
const note = msg => { errors.push(`${new Date().toLocaleTimeString('de-DE')} ${String(msg).slice(0, 300)}`); if (errors.length > 12) errors.shift(); };
window.addEventListener('error', e => note(`${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})`));
window.addEventListener('unhandledrejection', e => note(e.reason?.message || e.reason));
const origErr = console.error;
console.error = (...a) => { note(a.map(x => x?.message || x).join(' ')); origErr.apply(console, a); };

export function techInfo() {
  const bs = getBoardSettings();
  return {
    page: location.hash || '#/', browser: navigator.userAgent, screen: `${screen.width}×${screen.height} (Fenster ${innerWidth}×${innerHeight})`,
    online: isOnline, board: bs.mode, time: new Date().toISOString(), errors: errors.slice(),
  };
}

export function bugDialog() {
  if (!auth.user) return toast('Bitte zuerst anmelden', true);
  const close = openModal(`<h2>Fehler melden</h2>
    <p class="muted" style="margin-top:0">Was ist passiert, und was hast du erwartet? Je genauer, desto schneller ist es behoben.</p>
    <form id="fbug">
      <div class="field"><label for="bugtext">Beschreibung</label><textarea id="bugtext" name="text" required maxlength="2000" rows="5" placeholder="z. B. Beim Klick auf „Bestätigen“ passiert nichts, das Ergebnis bleibt offen."></textarea></div>
      <label class="row" style="color:var(--text)"><input type="checkbox" name="tech" checked> Technische Angaben mitsenden (Seite, Browser, letzte Fehlermeldungen)</label>
      <details style="margin:6px 0 12px"><summary class="muted"><small>Was wird mitgesendet?</small></summary><pre class="techpre">${esc(JSON.stringify(techInfo(), null, 2))}</pre></details>
      <div class="row"><button class="btn primary">Senden</button><button type="button" class="btn ghost" data-close>Abbrechen</button></div></form>`);
  document.getElementById('fbug').onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    try {
      await db.insert('bug_reports', { user_id: auth.user.id, text: f.text.value.trim(), page: location.hash || '#/', info: f.tech.checked ? techInfo() : {}, status: 'open' });
      close(); toast('Danke! Die Meldung ist beim Admin angekommen.');
    } catch (err) { fail(err); }
  };
}
