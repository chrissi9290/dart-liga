import { auth, isOnline, db } from '../store.js';
import { $, esc, toast, fail } from '../ui.js';
import { loadDemo } from '../demo.js';

export async function render(main) {
  if (auth.user) { location.hash = '#/'; return; }
  if (!isOnline) return renderLocal(main);

  main.innerHTML = `<div class="grid c2">
    <div class="card"><h2>Anmelden</h2>
      <form id="fin"><div class="field"><label>E-Mail</label><input name="email" type="email" required autocomplete="email"></div>
      <div class="field"><label>Passwort</label><input name="pw" type="password" required autocomplete="current-password"></div>
      <button class="btn primary">Anmelden</button></form></div>
    <div class="card"><h2>Neu registrieren</h2>
      <form id="fup"><div class="field"><label>Spielername (wird in Tabellen angezeigt)</label><input name="name" required maxlength="30"></div>
      <div class="field"><label>E-Mail</label><input name="email" type="email" required autocomplete="email"></div>
      <div class="field"><label>Passwort (mind. 6 Zeichen)</label><input name="pw" type="password" minlength="6" required autocomplete="new-password"></div>
      <button class="btn primary">Konto anlegen</button></form></div></div>`;
  $('#fin').onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    try { await auth.signIn(f.email.value.trim(), f.pw.value); toast('Willkommen!'); } catch (err) { fail(err); }
  };
  $('#fup').onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    try {
      const res = await auth.signUp(f.email.value.trim(), f.pw.value, f.name.value.trim());
      if (res.session) toast('Willkommen bei DartPulse! 🎯');
      else toast('Fast fertig: Bitte bestätige die E-Mail, die du gerade bekommen hast.');
    } catch (err) {
      if (/rate limit/i.test(err?.message || '')) fail(new Error('Gerade melden sich sehr viele an. Bitte versuch es in ein paar Minuten noch einmal.'));
      else fail(err);
    }
  };
}

async function renderLocal(main) {
  const players = (await db.list('profiles')).filter(p => !p.is_team).sort((a, b) => a.name.localeCompare(b.name));
  main.innerHTML = `<div class="grid c2">
    <div class="card"><h2>Als Spieler auswählen</h2>
      <p class="muted">Im Demo-Modus gibt es keine Passwörter – such dir einfach einen Spieler aus.</p>
      ${players.length ? `<ul class="list">${players.map(p => `<li><span>${esc(p.name)}</span><span class="spacer"></span><button class="btn small" data-id="${p.id}">Weiter als ${esc(p.name)}</button></li>`).join('')}</ul>`
      : '<div class="empty">Noch keine Spieler angelegt.</div>'}
    </div>
    <div class="card"><h2>Neuer Spieler</h2>
      <form id="fnew" class="row"><input name="name" placeholder="Dein Name" required maxlength="30" style="flex:1"><button class="btn primary">Los</button></form>
      <hr style="border-color:var(--line);margin:18px 0">
      <h3>Zum Ausprobieren</h3>
      <p class="muted">Legt 8 Beispielspieler, eine laufende Liga mit Ergebnissen und ein Turnier an.</p>
      <button class="btn" id="demo">Demo-Daten laden</button>
    </div></div>`;
  main.querySelectorAll('[data-id]').forEach(b => b.onclick = () => auth.localLogin(b.dataset.id));
  $('#fnew').onsubmit = e => { e.preventDefault(); auth.localLogin(e.target.name.value.trim()); };
  $('#demo').onclick = async () => { try { const me = await loadDemo(); await auth.localLogin(me); toast('Demo-Daten geladen'); } catch (e) { fail(e); } };
}
