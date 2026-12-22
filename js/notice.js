// Hinweis: Autodarts funktioniert jetzt mit DartPulse (eigenes Board, lokales Netz).
// Erscheint einmal pro Gerät als erste Seite und als wegklickbare Karte auf Startseite und „Zählung“.
const KEY = 'dartpulse:hinweis-autodarts-funktioniert';

export const introSeen = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return true; } };
const markSeen = () => { try { localStorage.setItem(KEY, '1'); } catch { } };

const TEXT = `Verbinde dein eigenes Autodarts-Board lokal unter „Zählung“ und spiele direkt los – die Pfeile werden im Training und im Match übernommen, nur in deinem Netz, ohne Cloud.`;

export function autodartsNotice() {
  if (introSeen()) return '';
  return `<div class="notice-ad" data-notice><button type="button" class="notice-x" data-notice-x aria-label="Hinweis schließen">×</button><b>🎯 Autodarts funktioniert jetzt mit DartPulse</b><p>${TEXT} <a href="#/board">Jetzt Board verbinden</a>. Alternativ zählt weiter der Kamera-Zähler von ArrowMind.</p></div>`;
}
document.addEventListener('click', e => { if (e.target.closest('[data-notice-x]')) { markSeen(); document.querySelectorAll('[data-notice]').forEach(n => n.remove()); } });

// Erste Seite (einmal je Gerät). Ruft weiter() auf, sobald „Weiter“ gedrückt wurde.
export function renderIntro(main, weiter) {
  main.innerHTML = `<section class="intro-ad">
    <div class="intro-ad-in">
      <p class="intro-ad-kicker">Wichtiger Hinweis</p>
      <h1>🎯 Autodarts funktioniert jetzt mit DartPulse</h1>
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
