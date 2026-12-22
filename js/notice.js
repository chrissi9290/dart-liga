// Hinweis: Autodarts-Board lokal verbinden (eigene Anlage, eigenes Netz).
// Erscheint einmal pro Gerät als erste Seite und dauerhaft als Karte auf „Zählung“ und der Startseite.
const KEY = 'dartpulse:hinweis-autodarts-lokal';

export const introSeen = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return true; } };
const markSeen = () => { try { localStorage.setItem(KEY, '1'); } catch { } };

const TEXT = `Du hast eine <b>Autodarts-Anlage</b>? Verbinde dein eigenes Board lokal mit DartPulse: IP eintragen, Pfeile werden im Training und im Match übernommen – nur in deinem Netz, ohne Cloud.`;

export function autodartsNotice() {
  return `<div class="notice-ad"><b>🎯 Autodarts-Board verbinden (lokal)</b><p>${TEXT} Einrichten unter <a href="#/board">„Zählung“</a>. Alternativ zählt weiter der Kamera-Zähler von ArrowMind.</p></div>`;
}

// Erste Seite (einmal je Gerät). Ruft weiter() auf, sobald „Weiter“ gedrückt wurde.
export function renderIntro(main, weiter) {
  main.innerHTML = `<section class="intro-ad">
    <div class="intro-ad-in">
      <p class="intro-ad-kicker">Wichtiger Hinweis</p>
      <h1>Neu: Autodarts-Board lokal verbinden</h1>
      <p class="intro-ad-lead">${TEXT}</p>
      <div class="intro-ad-ways">
        <div><b>📱 Handy</b><span>Ein Handy oder Tablet filmt das Board – ohne Installation.</span></div>
        <div><b>🎥 3 Kameras</b><span>USB-Kameras an einem Raspberry Pi oder Windows-PC – auch an deiner vorhandenen Autodarts-Anlage.</span></div>
        <div><b>🎯 Autodarts-Board</b><span>Lokale IP deines eigenen Boards eintragen – DartPulse übernimmt die Pfeile.</span></div>
      </div>
      <p class="muted">Erkannte Darts lassen sich jederzeit korrigieren.</p>
      <div class="row" style="justify-content:center;gap:10px;margin-top:18px">
        <button class="btn primary" id="introgo">Verstanden – weiter</button>
        <a class="btn" href="#/board" id="introcnt">Zählung einrichten</a>
      </div>
    </div></section>`;
  main.querySelector('#introgo').onclick = () => { markSeen(); weiter(); };
  main.querySelector('#introcnt').onclick = () => markSeen();
}
