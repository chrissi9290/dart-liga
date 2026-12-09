import { auth, isOnline, resetLocalData } from '../store.js';
import { esc, $, toast, fail, confirmBox, needLogin } from '../ui.js';
import { getBoardSettings, saveBoardSettings, AutodartsBoard } from '../autodarts.js';
import { dartLabel } from '../x01.js';

export async function render(main) {
  if (needLogin(main)) return;
  const s = getBoardSettings();
  let test = null;
  main.innerHTML = `<h1>Einstellungen</h1>
  <div class="grid c2">
    <div class="card"><h2>Profil</h2>
      <form id="fp" class="row"><input name="name" value="${esc(auth.user.name)}" maxlength="30" style="flex:1"><button class="btn">Speichern</button></form>
      ${auth.user.email ? `<p class="muted">${esc(auth.user.email)}</p>` : ''}
      <div class="row" style="margin-top:12px"><button class="btn" id="logout">Abmelden</button>
      ${!isOnline ? '<button class="btn danger" id="reset">Alle Demo-Daten löschen</button>' : ''}</div>
    </div>

    <div class="card"><h2>Autodarts</h2>
      <form id="fa">
        <div class="fields"><div><label>IP-Adresse des Board Managers</label><input name="host" value="${esc(s.host)}" placeholder="127.0.0.1 oder 192.168.x.x"></div>
          <div><label>Port</label><input name="port" type="number" value="${s.port}"></div></div>
        <label class="row" style="color:var(--text);margin-top:10px"><input type="checkbox" name="autoConnect" ${s.autoConnect ? 'checked' : ''}> Beim Spielstart automatisch verbinden</label>
        <label class="row" style="color:var(--text)"><input type="checkbox" name="takeoutMiss" ${s.takeoutMiss ? 'checked' : ''}> Beim Herausziehen fehlende Darts als Miss werten</label>
        <label class="row" style="color:var(--text)"><input type="checkbox" name="caller" ${s.caller ? 'checked' : ''}> Punkte ansagen (Sprachausgabe)</label>
        <div class="row" style="margin-top:12px"><button class="btn primary">Speichern</button><button type="button" class="btn" id="test">Verbindung testen</button></div>
      </form>
      <div id="testout" class="muted" style="margin-top:10px"></div>
    </div>
  </div>

  <div class="card"><h2>Hilfe: Autodarts verbinden</h2>
    <ol>
      <li><b>Autodarts läuft auf demselben PC</b> wie der Browser (Autodarts Desktop): IP <code>127.0.0.1</code>, Port <code>3180</code> – fertig.</li>
      <li><b>Board Manager läuft auf einem eigenen Rechner</b> (z. B. Raspberry Pi / Mini-PC): dessen IP im Heimnetz eintragen, z. B. <code>192.168.178.50</code>. Die IP siehst du in der Autodarts-Oberfläche oder im Router.</li>
      <li>Diese Seite läuft über <b>https</b>, der Board Manager über unverschlüsseltes <code>ws://</code>. Bei einer IP im Heimnetz blockiert der Browser das evtl. Dann in Chrome/Edge auf das Schloss links neben der Adresse → <i>Website-Einstellungen</i> → <b>„Unsicherer Inhalt“ auf „Zulassen“</b> stellen und neu laden. Fragt der Browser nach „Zugriff auf Geräte im lokalen Netzwerk“: <b>Zulassen</b>.</li>
      <li>Auf der Autodarts-Seite muss die Erkennung laufen (Board „Started“). Ein gleichzeitig offenes Spiel auf play.autodarts.io ist nicht nötig.</li>
    </ol>
    <p class="muted">Die Seite liest nur mit – sie startet, stoppt oder kalibriert dein Board nicht.</p>
  </div>`;

  $('#fp').onsubmit = async e => { e.preventDefault(); try { await auth.updateName(e.target.name.value.trim()); toast('Gespeichert'); } catch (err) { fail(err); } };
  $('#logout').onclick = () => auth.signOut();
  const r = $('#reset'); if (r) r.onclick = async () => { if (await confirmBox('Wirklich alle Demo-Daten in diesem Browser löschen?')) { resetLocalData(); location.hash = '#/'; location.reload(); } };
  const readForm = () => { const f = $('#fa'); return { host: f.host.value.trim() || '127.0.0.1', port: +f.port.value || 3180, autoConnect: f.autoConnect.checked, takeoutMiss: f.takeoutMiss.checked, caller: f.caller.checked }; };
  $('#fa').onsubmit = e => { e.preventDefault(); saveBoardSettings(readForm()); toast('Gespeichert'); };
  $('#test').onclick = () => {
    saveBoardSettings(readForm());
    if (test) test.disconnect();
    const out = $('#testout'); const darts = [];
    test = new AutodartsBoard({
      onStatus: (st, text) => out.innerHTML = `<span class="dot ${st === 'connected' ? 'on' : st === 'error' ? 'err' : ''}"></span> ${esc(text)}${st === 'connected' ? ' – wirf jetzt einen Dart!' : ''}`,
      onDart: d => { darts.push(dartLabel(d)); out.innerHTML = `<span class="dot on"></span> Erkannt: <b>${darts.slice(-6).join(' · ')}</b>`; },
      onTakeout: () => { darts.length = 0; out.innerHTML += ' <span class="badge">Takeout</span>'; },
    });
    test.connect();
  };
  return () => test && test.disconnect();
}
