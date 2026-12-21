// Hinweis: Autodarts ist derzeit nicht möglich – die Anfrage wird bearbeitet.
// Erscheint einmal pro Gerät als erste Seite und dauerhaft als Karte auf „Zählung“ und der Startseite.
const KEY = 'dartpulse:hinweis-autodarts';

export const introSeen = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return true; } };
const markSeen = () => { try { localStorage.setItem(KEY, '1'); } catch { } };

const TEXT = `DartPulse kann im Moment <b>nicht mit Autodarts</b> zählen. Wir haben bei Autodarts angefragt, ob wir das System anbinden dürfen – <b>die Anfrage wird derzeit bearbeitet</b>. Sobald es eine Antwort gibt, erfährst du es hier.`;

export function autodartsNotice() {
  return `<div class="notice-ad"><b>Autodarts: derzeit nicht möglich</b><p>${TEXT} Bis dahin zählt DartPulse mit dem Kamera-Zähler von ArrowMind. <b>Hast du schon eine Autodarts-Anlage?</b> Dann kannst du den Kamera-Zähler zusätzlich auf deinem Pi installieren und die vorhandenen Kameras nutzen – <a href="#/zaehler-anleitung">so geht’s</a>.</p></div>`;
}

// Erste Seite (einmal je Gerät). Ruft weiter() auf, sobald „Weiter“ gedrückt wurde.
export function renderIntro(main, weiter) {
  main.innerHTML = `<section class="intro-ad">
    <div class="intro-ad-in">
      <p class="intro-ad-kicker">Wichtiger Hinweis</p>
      <h1>Autodarts ist erstmal nicht möglich</h1>
      <p class="intro-ad-lead">${TEXT}</p>
      <div class="intro-ad-ways">
        <div><b>📱 Handy</b><span>Ein Handy oder Tablet filmt das Board – ohne Installation.</span></div>
        <div><b>🎥 3 Kameras</b><span>USB-Kameras an einem Raspberry Pi oder Windows-PC – auch an deiner vorhandenen Autodarts-Anlage.</span></div>
      </div>
      <p class="muted">Gezählt wird bis dahin mit dem Kamera-Zähler von ArrowMind. Erkannte Darts lassen sich jederzeit korrigieren.</p>
      <div class="row" style="justify-content:center;gap:10px;margin-top:18px">
        <button class="btn primary" id="introgo">Verstanden – weiter</button>
        <a class="btn" href="#/board" id="introcnt">Zählung einrichten</a>
      </div>
    </div></section>`;
  main.querySelector('#introgo').onclick = () => { markSeen(); weiter(); };
  main.querySelector('#introcnt').onclick = () => markSeen();
}
