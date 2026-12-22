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
      <a class="cnt-way" href="#zg-pi"><b>🎥 3 Kameras am Raspberry Pi</b><span>Feste Anlage am Board. Am genauesten, läuft immer.</span></a>
      <a class="cnt-way" href="#zg-ad"><b>🔁 Pi mit Autodarts drauf</b><span>Vorhandene Autodarts-Anlage – Zähler zusätzlich installieren, Kameras weiter nutzen.</span></a>
      <a class="cnt-way" href="#zg-win"><b>💻 Windows-PC mit USB-Kameras</b><span>1–3 USB-Kameras am PC neben dem Board – mit Installationsdatei.</span></a></div>

    <div class="card legal" id="zg-handy" style="margin-top:18px"><h2>Handy</h2>
      <p><b>Du brauchst:</b> ein Handy oder Tablet mit Kamera, ein Stativ (oder eine Halterung an der Wand) und ein Ladekabel.</p>
      <p><b>Aufstellen:</b> Handy <b>quer</b>, etwa <b>1 m vor dem Board</b>, leicht seitlich (z. B. links unten) und etwas unterhalb des Bulls. Im Bild muss das <b>ganze Board mit Rand</b> sein. Gleichmäßiges Licht hilft am meisten – ein Lichtring ist ideal.</p>
      <h3>Variante 1 – Kamera und Spiel auf einem Gerät</h3>
      <ol><li>DartPulse öffnen → <b>Zählung → Handy → Dieses Gerät filmt</b>.</li>
        <li><b>Zählung starten</b> und die Kamera erlauben. Das Gerät kalibriert sich selbst.</li>
        <li><b>20 festlegen:</b> einen Dart <b>in die 20 stecken</b> (Single, Double oder Triple), Hand aus dem Bild, <b>„Dart steckt – Bestätigen“</b>. Das Bild dreht sich dann selbst richtig – egal, ob die Kamera unten, seitlich oder über dem Board steht.</li></ol>
      <h3>Variante 2 – Ein Handy filmt, gespielt wird auf einem anderen Gerät</h3>
      <ol><li>Auf dem Kamera-Handy <b>${esc(handy)}</b> öffnen – eine Anmeldung ist dort nicht nötig.</li>
        <li><b>Kamera starten</b> und die Kamera erlauben. Das Handy sucht das Board und zeichnet grüne Ringe ein – sie müssen auf den Ringen des Boards liegen.</li>
        <li><b>20 festlegen:</b> einen Dart in die 20 stecken und bestätigen.</li>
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
        <li><b>Alle kalibrieren</b>, dann <b>20 festlegen</b> (einen Dart in die 20 stecken – der Zähler erkennt ihn, sobald die Hand aus dem Bild ist). Mit „Kamerabild zeigen“ siehst du, ob die grünen Ringe passen.</li></ol>
      <p class="muted">Der Zähler startet ab jetzt bei jedem Einschalten des Pi von selbst und holt sich Updates automatisch. Eine Kamera kann immer nur ein Programm gleichzeitig nutzen – läuft schon Autodarts auf dem Pi, siehe <a href="#zg-ad">Pi mit Autodarts drauf</a>; ein anderes Kameraprogramm muss beendet werden.</p></div>

    <div class="card legal" id="zg-ad" style="margin-top:16px"><h2>Raspberry Pi, auf dem schon Autodarts läuft</h2>
      <p>Der Zähler wird <b>zusätzlich</b> installiert und nutzt dieselben USB-Kameras. Autodarts bleibt auf dem Pi und läuft erst einmal ganz normal weiter. Eine Kamera kann immer nur <b>ein</b> Programm gleichzeitig nutzen – <b>wer zählt, wählst du danach bequem in DartPulse</b>.</p>
      <p style="margin-top:12px"><b>Installations-Assistent:</b> Trage die IP-Adresse deines Pi ein (die Adresse, mit der du den Autodarts Board-Manager öffnest, z. B. <code>192.168.178.53</code>) und den Benutzernamen vom Pi. Daraus entsteht <b>ein einziger Befehl</b> für deinen PC.</p>
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:10px">
        <label style="flex:2;min-width:180px">IP-Adresse des Pi<input id="zgIp" inputmode="decimal" placeholder="192.168.178.53" autocomplete="off" style="width:100%;margin-top:4px"></label>
        <label style="flex:1;min-width:120px">Benutzername<input id="zgUser" value="pi" autocomplete="off" style="width:100%;margin-top:4px"></label></div>
      <div id="zgCmd" style="margin-top:10px"></div>
      <p class="muted" id="zgLinks" style="margin-top:8px"></p>
      <ol style="margin-top:12px"><li>Am PC eine Eingabeaufforderung öffnen (Windows: Startmenü → „cmd“, Mac: Terminal), den Befehl oben einfügen und Enter drücken.</li>
        <li>Beim ersten Mal fragt der PC, ob er dem Pi vertrauen soll: <b>yes</b> eingeben. Danach das <b>Passwort vom Pi</b> eingeben (die Eingabe bleibt unsichtbar, das ist normal).</li>
        <li>Die Installation läuft von selbst (ca. 5 Minuten). Am Ende stehen <b>„Autodarts gefunden“</b> und der <b>Board-Code</b>.</li>
        <li>In DartPulse: <b>Zählung → 3 Kameras</b> → Board-Code eingeben → <b>Koppeln &amp; testen</b>.</li>
        <li>Unter <b>„Wer nutzt die Kameras?“</b> auswählen:<br><b>Kamera-Zähler zählt</b> – Autodarts wird angehalten, der Zähler übernimmt die Kameras.<br><b>Autodarts zählt</b> – der Zähler gibt die Kameras frei und startet Autodarts wieder.</li>
        <li>Beim ersten Mal mit „Kamera-Zähler zählt“: <b>Alle kalibrieren</b>, dann <b>20 festlegen</b> (einen Dart in die 20 stecken – der Zähler erkennt ihn, sobald die Hand aus dem Bild ist). Die Kalibrierung bleibt gespeichert.</li></ol>
      <p class="muted">Die Wahl bleibt auch nach einem Neustart des Pi erhalten. Der Zähler liest bei Autodarts nichts mit und ändert dort nichts – er schaltet nur den Autodarts-Dienst an oder aus. IP und Benutzername bleiben nur in deinem Browser gespeichert.</p>
      <details style="margin-top:10px"><summary class="muted" style="cursor:pointer">Ohne Webseite umschalten (per SSH)</summary>
        <p style="margin-top:8px">Zu Autodarts:</p>${cmd('sudo systemctl disable --now arrowcam; sudo systemctl enable --now autodarts')}
        <p style="margin-top:8px">Zurück zum Kamera-Zähler (danach geht das Umschalten auch wieder in DartPulse):</p>${cmd('sudo systemctl enable --now arrowcam')}
        <p class="muted">Heißt der Autodarts-Dienst anders, zeigt ihn <code>systemctl list-unit-files | grep -i autodarts</code> an.</p></details></div>

    <div class="card legal" id="zg-win" style="margin-top:16px"><h2>Windows-PC mit USB-Kameras</h2>
      <p>Am einfachsten mit der Installationsdatei. Python oder andere Programme musst du nicht installieren.</p>
      <p style="margin:14px 0"><a class="btn primary" href="https://github.com/chrissi9290/dart-training/releases/latest/download/ArrowMind-Zaehler-Setup.exe">⬇ Zähler für Windows herunterladen</a></p>
      <ol><li>Kameras am PC anschließen. Programme, die die Kameras benutzen, schließen.</li>
        <li><b>ArrowMind-Zaehler-Setup.exe</b> herunterladen und installieren (kein Administrator nötig). Zeigt Windows eine blaue Warnung: <b>Weitere Informationen → Trotzdem ausführen</b> – die Datei ist nur nicht kostenpflichtig signiert.</li>
        <li>Nach der Installation öffnet sich die <b>Statusseite</b> (<code>http://localhost:8080</code>) mit deinem <b>Board-Code</b>.</li>
        <li>In DartPulse: <b>Zählung → 3 Kameras</b> → Code eingeben → <b>Koppeln &amp; testen</b>, dann <b>Alle kalibrieren</b> und <b>20 festlegen</b>.</li>
        <li>Der Zähler startet ab jetzt automatisch mit Windows (abschaltbar im Installer).</li></ol>
      <details style="margin-top:10px"><summary class="muted" style="cursor:pointer">Alternative ohne Installer (PowerShell)</summary>
        <p style="margin-top:8px">Startmenü → <b>PowerShell</b> öffnen (kein Administrator nötig) und einfügen. Python und alles Nötige werden automatisch installiert (einmalig, einige Minuten), am Ende steht der Board-Code:</p>
        ${cmd('irm https://arrowmind.de/arrowcam/install.ps1 | iex')}</details></div>

    <div class="card legal" style="margin-top:16px"><h2>Tipps &amp; Hilfe</h2>
      <ul><li><b>Board nicht erkannt?</b> Mehr Licht, ganzes Board mit Rand ins Bild, Kamera nicht zu flach von der Seite.</li>
        <li><b>Feld daneben?</b> „20 festlegen“ (Dart in die 20 stecken) oder unter „Zählung“ je Kamera ↻/↺ um ein Feld drehen.</li>
        <li><b>Wo die Kamera hin soll:</b> Überall, wo sie das ganze Board sieht – unten, seitlich oder oben. Am besten <b>schräg</b> (etwa 30–60° zur Wand); gerade von vorne sieht sie die Spitzen schlechter. Mit einer Kamera stimmen in Tests rund 9 von 10 Darts, mit 2–3 Kameras deutlich mehr.</li>
        <li><b>Falsch erkannt?</b> Im Spiel mit „Korrigieren“ berichtigen. Im Spiel gegen andere bestätigt dein Gegner die Korrektur. Häufen sich Fehler: neu kalibrieren.</li>
        <li><b>Pi meldet sich nicht?</b> Steht er im selben WLAN, und leuchtet die grüne LED? Statusseite <code>http://arrowcam.local:8080</code> aufrufen.</li>
        <li><b>Protokoll</b> auf dem Pi ansehen:</li></ul>
      ${cmd('journalctl -u arrowcam -f')}
      <ul><li><b>Pi meldet Probleme?</b> Der Zähler überwacht sich selbst (Bild, Kalibrierung, Verbindung), startet eine hängende Kamera neu und zeigt eine Gesundheitsnote auf der Statusseite.</li>
        <li><b>Kein Pi?</b> Der Zähler läuft auch auf einem Windows-PC mit USB-Kameras neben dem Board – mit Installationsdatei, ohne Python. Zeigt Windows eine blaue Warnung: <b>Weitere Informationen → Trotzdem ausführen</b>. Die Statusseite mit dem Board-Code ist dann <code>http://localhost:8080</code>.</li></ul>
      <p style="margin:10px 0 14px"><a class="btn" href="https://github.com/chrissi9290/dart-training/releases/latest/download/ArrowMind-Zaehler-Setup.exe">⬇ Zähler für Windows herunterladen</a></p>
      <p class="muted"><small>Der Kamera-Zähler stammt aus ArrowMind und wird über arrowmind.de installiert und aktualisiert. Das Offline-Turnier (ohne Internet) zählt am Tablet per Eingabe.</small></p></div>`;
  main.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Kopiert ✓'; setTimeout(() => b.textContent = 'Kopieren', 1500); } catch { } });
  // Installations-Assistent (Pi mit Autodarts): ein Befehl aus IP und Benutzername
  const ipEl = main.querySelector('#zgIp'), userEl = main.querySelector('#zgUser');
  if (ipEl && userEl) {
    try { ipEl.value = localStorage.getItem('dartpulse:pi-ip') || ''; userEl.value = localStorage.getItem('dartpulse:pi-user') || 'pi'; } catch { }
    const renderZg = () => {
      const ip = ipEl.value.trim().replace(/[^0-9a-zA-Z.\-]/g, ''), user = userEl.value.trim().replace(/[^0-9a-zA-Z._\-]/g, '') || 'pi';
      try { localStorage.setItem('dartpulse:pi-ip', ip); localStorage.setItem('dartpulse:pi-user', user); } catch { }
      const host = ip || '192.168.178.53';
      const command = `ssh -t ${user}@${host} "curl -sSL https://arrowmind.de/arrowcam/install.sh | sudo bash"`;
      main.querySelector('#zgCmd').innerHTML = cmd(command);
      main.querySelector('#zgLinks').innerHTML = ip
        ? `Prüfen, ob die IP stimmt: <a href="http://${esc(host)}:3180" target="_blank" rel="noopener">Autodarts Board-Manager öffnen</a> · nach der Installation: <a href="http://${esc(host)}:8080" target="_blank" rel="noopener">Statusseite des Zählers mit Board-Code</a>`
        : 'Tipp: Die IP steht auch in deinem Router bei den verbundenen Geräten (z. B. Fritz!Box → Heimnetz → Netzwerk).';
      const b = main.querySelector('#zgCmd [data-copy]');
      if (b) b.onclick = async () => { try { await navigator.clipboard.writeText(command); b.textContent = 'Kopiert ✓'; setTimeout(() => b.textContent = 'Kopieren', 1500); } catch { } };
    };
    ipEl.oninput = userEl.oninput = renderZg; renderZg();
  }
  main.querySelectorAll('a[href^="#zg-"]').forEach(a => a.onclick = e => { e.preventDefault(); main.querySelector(a.getAttribute('href'))?.scrollIntoView({ behavior: 'smooth' }); });
}
