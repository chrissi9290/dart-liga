import { auth, isOnline, resetLocalData } from '../store.js';
import { esc, $, toast, fail, confirmBox, needLogin } from '../ui.js';

export async function render(main) {
  if (needLogin(main)) return;
  main.innerHTML = `<h1>Einstellungen</h1>
  <div class="grid c2">
    <div class="card"><h2>Profil</h2>
      <form id="fp" class="row"><input name="name" value="${esc(auth.user.name)}" maxlength="30" style="flex:1"><button class="btn">Speichern</button></form>
      ${auth.user.email ? `<p class="muted">${esc(auth.user.email)}</p>` : ''}
      <div class="row" style="margin-top:12px"><button class="btn" id="logout">Abmelden</button>
      ${!isOnline ? '<button class="btn danger" id="reset">Alle Demo-Daten löschen</button>' : ''}</div>
    </div>

    <div class="card"><h2>Autodarts</h2>
      <p class="muted">Verbindung, IP-Adresse und Live-Test findest du im Board-Check.</p>
      <a class="btn primary" href="#/board">Zum Board-Check</a>
    </div>
  </div>`;

  $('#fp').onsubmit = async e => { e.preventDefault(); try { await auth.updateName(e.target.name.value.trim()); toast('Gespeichert'); } catch (err) { fail(err); } };
  $('#logout').onclick = () => auth.signOut();
  const r = $('#reset'); if (r) r.onclick = async () => { if (await confirmBox('Wirklich alle Demo-Daten in diesem Browser löschen?')) { resetLocalData(); location.hash = '#/'; location.reload(); } };
}
