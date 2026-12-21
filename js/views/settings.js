import { auth, isOnline, resetLocalData, db, rpc } from '../store.js';
import { isActiveBan } from '../sanctions.js';
import { CONFIG } from '../config.js';
import { enablePush, disablePush, hasPushSubscription, pushSupported } from '../notify.js';
import { esc, $, toast, fail, confirmBox, needLogin, fmtDate } from '../ui.js';
import { newsletterSettingHtml, bindNewsletterSetting } from '../newsletter.js';

export async function render(main) {
  if (needLogin(main)) return;
  const mySanctions = (await db.list('sanctions', { player_id: auth.user.id }).catch(() => [])).filter(x => !x.lifted_at).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  main.innerHTML = `<h1>Einstellungen</h1>
  ${mySanctions.length ? `<div class="card"><h2>Fair Play</h2><ul class="list">${mySanctions.map(x => `<li><span class="badge ${x.type === 'ban' ? 'red' : 'gold'}">${x.type === 'ban' ? (isActiveBan(x) ? 'Sperre' : 'Sperre (abgelaufen)') : 'Verwarnung'}</span>
    <div>${esc(x.reason || '–')}<br><small class="muted">${fmtDate(x.created_at)}${x.type === 'ban' ? ` · ${x.until ? `bis ${fmtDate(x.until)}` : 'unbefristet'}` : ''}</small></div></li>`).join('')}</ul>
    <p class="muted"><small>Bei Fragen wende dich an den Admin.</small></p></div>` : ''}
  <div class="grid c2">
    <div class="card"><h2>Profil</h2>
      <form id="fp" class="row"><input name="name" value="${esc(auth.user.name)}" maxlength="30" style="flex:1"><button class="btn">Speichern</button></form>
      ${auth.user.email ? `<p class="muted">${esc(auth.user.email)}</p>` : ''}
      <div class="row" style="margin-top:12px">${isOnline ? '<a class="btn" href="#/passwort-neu">Passwort ändern</a>' : ''}<button class="btn" id="logout">Abmelden</button>
      ${!isOnline ? '<button class="btn danger" id="reset">Alle Demo-Daten löschen</button>' : ''}</div>
      ${isOnline ? `<details style="margin-top:14px"><summary class="muted">Konto löschen</summary>
        <p class="muted">Löscht dein Profil, deine Anmeldungen, Statistiken, Nachrichten und deinen Zugang endgültig. Gespielte Spiele bleiben für die Tabellen der anderen ohne deinen Namen erhalten.</p>
        <form id="fdel" class="row"><input name="c" placeholder="Zur Bestätigung LÖSCHEN eintippen" autocomplete="off" style="max-width:280px"><button class="btn danger">Konto endgültig löschen</button></form></details>` : ''}
    </div>

    <div class="card" id="ncard"></div>
    <div class="card"><h2>Für Vereine: Offline-Modus</h2><p class="muted" style="margin-top:0">Turniere im Vereinsheim, auch ohne Internet – mit bis zu 8 Boards. Auf Anfrage nach Freigabe.</p><a class="btn" href="#/offline-modus">Offline-Modus ansehen und anfragen</a></div>
    <div class="card"><h2>Zählung</h2>
      <p class="muted">Handy oder 3 Kameras am Raspberry Pi – Auswahl, Anleitung und Live-Test findest du unter „Zählung“.</p>
      <a class="btn primary" href="#/board">Zur Zählung</a>
    </div>
  </div>`;

  drawNotify();
  $('#fp').onsubmit = async e => { e.preventDefault(); try { await auth.updateName(e.target.name.value.trim()); toast('Gespeichert'); } catch (err) { fail(err); } };
  $('#logout').onclick = () => auth.signOut();
  const fdel = $('#fdel');
  if (fdel) fdel.onsubmit = async e => {
    e.preventDefault();
    if (fdel.c.value.trim() !== 'LÖSCHEN') return toast('Bitte LÖSCHEN (in Großbuchstaben) eintippen', true);
    if (!await confirmBox('Konto wirklich endgültig löschen? Das kann nicht rückgängig gemacht werden.')) return;
    try { await rpc('delete_my_account', { p_confirm: 'LÖSCHEN' }); toast('Dein Konto wurde gelöscht'); await auth.signOut().catch(() => {}); location.hash = '#/'; }
    catch (err) { fail(err); }
  };
  const r = $('#reset'); if (r) r.onclick = async () => { if (await confirmBox('Wirklich alle Demo-Daten in diesem Browser löschen?')) { resetLocalData(); location.hash = '#/'; location.reload(); } };
}

async function drawNotify() {
  const el = $('#ncard'); if (!el) return;
  const me = (await db.get('profiles', auth.user.id)) || {};
  const pushOn = await hasPushSubscription();
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  el.innerHTML = `<h2>Benachrichtigungen</h2>
    <p class="muted" style="margin-top:0">Terminvorschläge, „Du bist dran“, Erinnerungen vor Spieltag-Ende, Freundschaftsanfragen und Duelle.</p>
    <div class="list">
      <div class="row" style="padding:8px 0"><div style="flex:1"><b>Push auf diesem Gerät</b><br><small class="muted">${pushOn ? 'aktiv' : perm === 'denied' ? 'im Browser blockiert – in den Website-Einstellungen erlauben' : !pushSupported() ? 'auf dem iPhone: Seite „Zum Home-Bildschirm“ hinzufügen und dort öffnen' : 'aus'}</small></div>
        ${pushOn ? '<button class="btn small" id="poff">Ausschalten</button>' : '<button class="btn small primary" id="pon">Einschalten</button>'}</div>
      <label class="row" style="color:var(--white);padding:6px 0"><input type="checkbox" id="np" ${me.notify_push !== false ? 'checked' : ''}> Push-Nachrichten senden (alle meine Geräte)</label>
      <label class="row" style="color:var(--white);padding:6px 0"><input type="checkbox" id="ne" ${me.notify_email ? 'checked' : ''} ${isOnline ? '' : 'disabled'}> Zusätzlich per E-Mail${auth.user.email ? ` an ${esc(auth.user.email)}` : ''}</label>
      ${newsletterSettingHtml(me)}
    </div>
    <div class="row" style="margin-top:10px"><button class="btn small" id="ntest">Test-Benachrichtigung</button><a class="btn small ghost" href="#/nachrichten">Alle Benachrichtigungen</a></div>
    ${isOnline && !CONFIG.vapidPublicKey ? '<p class="muted"><small>Hinweis: Push aufs Handy bei geschlossener Seite ist noch nicht eingerichtet (Admin-Bereich → Push & E-Mail). Bis dahin kommen Hinweise, solange die Seite offen ist.</small></p>' : ''}`;
  const run = fn => async () => { try { await fn(); } catch (e) { fail(e); } drawNotify(); };
  const pon = $('#pon'); if (pon) pon.onclick = run(async () => { const r = await enablePush(); toast(r === 'push' ? 'Push eingeschaltet' : 'Hinweise eingeschaltet (solange die Seite offen ist)'); });
  const poff = $('#poff'); if (poff) poff.onclick = run(async () => { await disablePush(); toast('Push ausgeschaltet'); });
  $('#np').onchange = run(() => db.update('profiles', auth.user.id, { notify_push: $('#np').checked }));
  $('#ne').onchange = run(() => db.update('profiles', auth.user.id, { notify_email: $('#ne').checked }));
  bindNewsletterSetting(drawNotify);
  $('#ntest').onclick = run(() => db.insert('notifications', { user_id: auth.user.id, kind: 'test', title: 'Test-Benachrichtigung', body: 'So sieht eine Benachrichtigung aus 🎯', url: '#/nachrichten' }));
}
