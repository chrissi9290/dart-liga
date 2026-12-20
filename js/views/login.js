import { auth, isOnline, db } from '../store.js';
import { $, esc, toast, fail } from '../ui.js';
import { loadDemo } from '../demo.js';

// Fehlermeldungen von Supabase auf Deutsch
function german(err) {
  const m = err?.message || String(err);
  if (/rate limit/i.test(m)) return new Error('Gerade werden sehr viele E-Mails verschickt. Bitte versuch es in ein paar Minuten noch einmal.');
  if (/invalid login credentials/i.test(m)) return new Error('E-Mail oder Passwort stimmt nicht. Passwort vergessen? Dann klick unten auf „Passwort vergessen?“.');
  if (/already registered|already exists/i.test(m)) return new Error('Mit dieser E-Mail gibt es schon ein Konto. Bitte melde dich an – oder nutze „Passwort vergessen?“.');
  if (/email not confirmed/i.test(m)) return new Error('Deine E-Mail ist noch nicht bestätigt. Schau in dein Postfach (auch im Spam-Ordner).');
  if (/password should be at least|weak password/i.test(m)) return new Error('Das Passwort ist zu kurz oder zu einfach (mindestens 6 Zeichen).');
  if (/invalid.*email|email address .* invalid/i.test(m)) return new Error('Diese E-Mail-Adresse ist ungültig.');
  return err;
}

export async function render(main) {
  if (auth.user) { location.hash = '#/'; return; }
  if (!isOnline) return renderLocal(main);

  main.innerHTML = `<div class="grid c2">
    <div class="card"><h2>Anmelden</h2>
      <form id="fin"><div class="field"><label>E-Mail</label><input name="email" type="email" required autocomplete="email"></div>
      <div class="field"><label>Passwort</label><input name="pw" type="password" required autocomplete="current-password"></div>
      <button class="btn primary">Anmelden</button></form>
      <p style="margin:14px 0 0"><a href="#" id="forgot">Passwort vergessen?</a></p>
      <form id="fpw" hidden style="margin-top:12px"><p class="muted">Gib deine E-Mail ein. Du bekommst einen Link, mit dem du ein neues Passwort festlegst.</p>
        <div class="field"><label>E-Mail</label><input name="email" type="email" required autocomplete="email"></div>
        <button class="btn">Link schicken</button></form></div>
    <div class="card"><h2>Neu registrieren</h2>
      <form id="fup"><div class="field"><label>Spielername (wird in Tabellen angezeigt)</label><input name="name" required maxlength="30"></div>
      <div class="field"><label>E-Mail</label><input name="email" type="email" required autocomplete="email"></div>
      <div class="field"><label>Passwort (mind. 6 Zeichen)</label><input name="pw" type="password" minlength="6" required autocomplete="new-password"></div>
      <p class="muted" style="margin:0 0 12px"><small>Mit der Registrierung akzeptierst du die <a href="#/nutzungsbedingungen">Nutzungsbedingungen</a>. Wie wir deine Daten verarbeiten, steht in der <a href="#/datenschutz">Datenschutzerklärung</a>. DartPulse ist kostenlos.</small></p>
      <button class="btn primary">Konto anlegen</button></form></div></div>`;
  $('#fin').onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    try { await auth.signIn(f.email.value.trim(), f.pw.value); toast('Willkommen!'); } catch (err) { fail(german(err)); }
  };
  $('#forgot').onclick = e => { e.preventDefault(); const p = $('#fpw'); p.hidden = !p.hidden; if (!p.hidden) { p.email.value = $('#fin').email.value; p.email.focus(); } };
  $('#fpw').onsubmit = async e => {
    e.preventDefault(); const f = e.target, b = f.querySelector('button'); b.disabled = true;
    try { await auth.resetPassword(f.email.value.trim()); toast('Wenn es ein Konto mit dieser E-Mail gibt, kommt gleich ein Link. Schau auch im Spam-Ordner nach.'); f.hidden = true; }
    catch (err) { fail(german(err)); } finally { b.disabled = false; }
  };
  $('#fup').onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    try {
      const res = await auth.signUp(f.email.value.trim(), f.pw.value, f.name.value.trim());
      if (res.session) toast('Willkommen bei DartPulse! 🎯');
      else toast('Fast fertig: Bitte bestätige die E-Mail, die du gerade bekommen hast.');
    } catch (err) {
      fail(german(err));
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

// Neues Passwort festlegen (nach Klick auf den Link aus der „Passwort vergessen“-Mail)
export async function renderNewPassword(main) {
  if (!auth.user) {
    main.innerHTML = `<div class="card" style="max-width:520px"><h2>Link abgelaufen</h2><p class="muted">Dieser Link ist nicht mehr gültig. Fordere auf der Anmeldeseite unter „Passwort vergessen?“ einfach einen neuen an.</p><a class="btn primary" href="#/login">Zur Anmeldung</a></div>`;
    return;
  }
  main.innerHTML = `<div class="card" style="max-width:520px"><h2>Neues Passwort festlegen</h2>
    <form id="fnp"><div class="field"><label>Neues Passwort (mind. 6 Zeichen)</label><input name="pw" type="password" minlength="6" required autocomplete="new-password"></div>
    <div class="field"><label>Noch einmal</label><input name="pw2" type="password" minlength="6" required autocomplete="new-password"></div>
    <button class="btn primary">Passwort speichern</button></form></div>`;
  $('#fnp').onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    if (f.pw.value !== f.pw2.value) return fail(new Error('Die beiden Passwörter sind nicht gleich.'));
    try { await auth.setPassword(f.pw.value); toast('Passwort gespeichert. Gut Dart! 🎯'); location.hash = '#/'; } catch (err) { fail(german(err)); }
  };
}
