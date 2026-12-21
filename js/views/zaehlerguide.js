// Anleitung: Kamera-Zähler einrichten – Handy oder 3 Kameras an einem Raspberry Pi (öffentlich, ohne Anmeldung).
// Der Zähler für den Raspberry Pi ist der ArrowMind-Zähler; Installation und Updates kommen von arrowmind.de.
import { esc } from '../ui.js';

const cmd = t => `<div class="zc-cmd"><code>${esc(t)}</code><button class="btn small" type="button" data-copy="${esc(t)}">Kopieren</button></div>`;

export async function render(main) {
  const handy = `${location.origin}${location.pathname}#/handykamera`.replace(/^https?:\/\//, '');
  main.innerHTML = `<div class="pagehead"><div><span class="badge">Beta</span><h1 style="margin-top:6px">Kamera-Zähler einrichten</h1></div><a class="btn" href="#/board">Zur Zählung</a></div>
    <p class="muted" style="max-width:820px">DartPulse erkennt deine Darts mit dem Kamera-Zähler von ArrowMind und trägt sie im Spiel, im Training und im Turnier ein. Die Bilder werden nur auf dem Gerät ausgewertet, das filmt – übertragen wird nur das Ergebnis, z. B. „T20“.</p>
    <div class="cnt-ways" style="margin-top:14px">
      <a class="cnt-way" href="#zg-handy"><b>📱 Handy</b><span>Ohne Installation. Ein Handy aufs Stativ – fertig.</span></a>
      <a class="cnt-way" href="#zg-pi"><b>🎥 3 Kameras am Raspberry Pi</b><span>Feste Anlage am Board. Am genauesten, läuft immer.</span></a></div>

    <div class="card legal" id="zg-handy" style="margin-top:18px"><h2>Handy</h2>
      <p><b>Du brauchst:</b> ein Handy oder Tablet mit Kamera, ein Stativ (oder eine Halterung an der Wand) und ein Ladekabel.</p>
      <p><b>Aufstellen:</b> Handy <b>quer</b>, etwa <b>1 m vor dem Board</b>, leicht seitlich (z. B. links unten) und etwas unterhalb des Bulls. Im Bild muss das <b>ganze Board mit Rand</b> sein. Gleichmäßiges Licht hilft am meisten – ein Lichtring ist ideal.</p>
      <h3>Variante 1 – Kamera und Spiel auf einem Gerät</h3>
      <ol><li>DartPulse öffnen → <b>Zählung → Handy → Dieses Gerät filmt</b>.</li>
        <li><b>Zählung starten</b> und die Kamera erlauben. Das Gerät kalibriert sich selbst.</li>
        <li><b>Ausrichten</b> und einen Pfeil in die 20 werfen (Single, Double oder Triple).</li></ol>
      <h3>Variante 2 – Ein Handy filmt, gespielt wird auf einem anderen Gerät</h3>
      <ol><li>Auf dem Kamera-Handy <b>${esc(handy)}</b> öffnen – eine Anmeldung ist dort nicht nötig.</li>
        <li><b>Kamera starten</b> und die Kamera erlauben. Das Handy sucht das Board und zeichnet grüne Ringe ein – sie müssen auf den Ringen des Boards liegen.</li>
        <li><b>Ausrichten:</b> einen Pfeil in die 20 werfen.</li>
        <li>Auf dem Handy steht ein <b>Board-Code</b>. Auf dem Spielgerät: <b>Zählung → Handy → Ein anderes Handy filmt</b> → Code eingeben → <b>Koppeln &amp; testen</b>.</li>
        <li>Spiel starten – die Darts werden eingetragen. Auf dem Kamera-Handy muss die Seite offen und der Bildschirm an bleiben (Ladekabel).</li></ol>
      <p class="muted">Der Code bleibt auf dem Handy gespeichert – beim nächsten Mal nur „Kamera starten“, das Spielgerät koppelt sich von selbst wieder.</p></div>

    <div class="card legal" id="zg-pi" style="margin-top:16px"><h2>3 Kameras am Raspberry Pi</h2>
      <p><b>Du brauchst:</b></p>
      <ul><li><b>Raspberry Pi 4 oder 5</b> (für drei Kameras; der Pi Zero 2 W ist zu schwach)</li>
        <li>microSD-Karte ab 16 GB und das passende Netzteil</li>
        <li><b>3 USB-Kameras</b> (720p reicht), am besten mit Halterungen an einem <b>Lichtring</b> ums Board</li>
        <li>WLAN oder Netzwerkkabel am Board</li></ul>
      <h3>1. Raspberry Pi vorbereiten</h3>
      <ol><li>Am PC den <b>Raspberry Pi Imager</b> öffnen (kostenlos auf raspberrypi.com) → dein Pi-Modell → <i>Raspberry Pi OS Lite (64-bit)</i> → deine microSD-Karte.</li>
        <li>Bei „Einstellungen bearbeiten“: Hostname <code>arrowcam</code>, Benutzername und Passwort, <b>WLAN</b> eintragen und <b>SSH aktivieren</b>. Dann auf die Karte schreiben.</li>
        <li>Die drei Kameras an den Pi stecken, Karte rein, Strom an und etwa 2 Minuten warten.</li></ol>
      <h3>2. Zähler installieren</h3>
      <ol start="4"><li>Am PC eine Eingabeaufforderung (Windows: Startmenü → „cmd“) öffnen und auf den Pi verbinden – Benutzername wie eingestellt:</li></ol>
      ${cmd('ssh benutzer@arrowcam.local')}
      <ol start="5"><li>Den Zähler installieren (dauert ca. 5 Minuten):</li></ol>
      ${cmd('curl -sSL https://arrowmind.de/arrowcam/install.sh | sudo bash')}
      <ol start="6"><li>Am Ende steht der <b>Board-Code</b>. Du findest ihn jederzeit auch auf der Statusseite <code>http://arrowcam.local:8080</code>.</li></ol>
      <h3>3. Kameras ausrichten und koppeln</h3>
      <ol start="7"><li>Die Kameras schräg aufs Board richten, rundherum etwa <b>120° versetzt</b>, bis jede das <b>ganze Board</b> sieht. Die Statusseite zeigt alle drei Bilder.</li>
        <li>In DartPulse: <b>Zählung → 3 Kameras</b> → Board-Code eingeben → <b>Koppeln &amp; testen</b>.</li>
        <li><b>Alle kalibrieren</b>, dann <b>Ausrichten</b> (einen Pfeil in die 20). Mit „Kamerabild zeigen“ siehst du, ob die grünen Ringe passen.</li></ol>
      <p class="muted">Der Zähler startet ab jetzt bei jedem Einschalten des Pi von selbst und holt sich Updates automatisch. Eine Kamera kann immer nur ein Programm gleichzeitig nutzen – läuft schon ein anderes Kameraprogramm auf dem Pi, muss es beendet werden.</p></div>

    <div class="card legal" style="margin-top:16px"><h2>Tipps &amp; Hilfe</h2>
      <ul><li><b>Board nicht erkannt?</b> Mehr Licht, ganzes Board mit Rand ins Bild, Kamera nicht zu flach von der Seite.</li>
        <li><b>Feld daneben?</b> Ausrichten (Pfeil in die 20) wiederholen.</li>
        <li><b>Falsch erkannt?</b> Im Spiel mit „Korrigieren“ berichtigen. Im Spiel gegen andere bestätigt dein Gegner die Korrektur. Häufen sich Fehler: neu kalibrieren.</li>
        <li><b>Pi meldet sich nicht?</b> Steht er im selben WLAN, und leuchtet die grüne LED? Statusseite <code>http://arrowcam.local:8080</code> aufrufen.</li>
        <li><b>Protokoll</b> auf dem Pi ansehen:</li></ul>
      ${cmd('journalctl -u arrowcam -f')}
      <ul><li><b>Pi meldet Probleme?</b> Der Zähler überwacht sich selbst (Bild, Kalibrierung, Verbindung), startet eine hängende Kamera neu und zeigt eine Gesundheitsnote auf der Statusseite.</li>
        <li><b>Kein Pi?</b> Der Zähler läuft auch auf einem Windows-PC mit USB-Kameras neben dem Board – mit Installationsdatei, ohne Python. Zeigt Windows eine blaue Warnung: <b>Weitere Informationen → Trotzdem ausführen</b>. Die Statusseite mit dem Board-Code ist dann <code>http://localhost:8080</code>.</li></ul>
      <p style="margin:10px 0 14px"><a class="btn" href="https://github.com/chrissi9290/dart-training/releases/latest/download/ArrowMind-Zaehler-Setup.exe">⬇ Zähler für Windows herunterladen</a></p>
      <p class="muted"><small>Der Kamera-Zähler stammt aus ArrowMind und wird über arrowmind.de installiert und aktualisiert. Das Offline-Turnier (ohne Internet) zählt am Tablet per Eingabe.</small></p></div>`;
  main.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Kopiert ✓'; setTimeout(() => b.textContent = 'Kopieren', 1500); } catch { } });
  main.querySelectorAll('a[href^="#zg-"]').forEach(a => a.onclick = e => { e.preventDefault(); main.querySelector(a.getAttribute('href'))?.scrollIntoView({ behavior: 'smooth' }); });
}
