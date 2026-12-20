// Rechtliches: Impressum, Datenschutzerklärung, Nutzungsbedingungen und Markenhinweis.
// Die Angaben zum Betreiber stehen in js/config.js unter CONFIG.legal.
import { CONFIG } from '../config.js';
import { esc } from '../ui.js';

const L = CONFIG.legal || {};
const STAND = '20. Dezember 2026';
const missing = '<span class="legal-missing">[wird ergänzt]</span>';
const v = x => (x ? esc(x) : missing);
const anschrift = () => `${v(L.name)}<br>${v(L.street)}<br>${v(L.city)}`;
const mail = () => (L.email ? `<a href="mailto:${esc(L.email)}">${esc(L.email)}</a>` : missing);

// Kurzer Hinweis, der auch in der Fußzeile und im Offline-Paket steht
export const MARKEN_HINWEIS = 'DartPulse ist ein unabhängiges, kostenloses Projekt und steht in keiner Verbindung zu Autodarts GmbH, Winmau, Nodor, Scolia oder anderen Herstellern. Genannte Marken gehören ihren Inhabern und werden nur verwendet, um zu beschreiben, mit welchen Geräten DartPulse zusammenarbeiten kann.';

const page = (title, body) => `<article class="card legal"><h1>${title}</h1>${body}<p class="muted"><small>Stand: ${STAND}</small></p></article>`;

export function renderImpressum(main) {
  main.innerHTML = page('Impressum', `
    <h2>Angaben gemäß § 5 DDG</h2>
    <p>${anschrift()}</p>
    <h2>Kontakt</h2>
    <p>E-Mail: ${mail()}</p>
    <h2>Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV</h2>
    <p>${anschrift()}</p>
    <h2>Kostenloses Angebot</h2>
    <p>DartPulse ist ein privat betriebenes, kostenloses Hobby-Projekt für Dartspieler. Es werden keine Gebühren erhoben, es gibt keine Werbung und keine bezahlten Funktionen.</p>
    <h2>Markenhinweis</h2>
    <p>${esc(MARKEN_HINWEIS)}</p>
    <h2>Haftung für Inhalte und Links</h2>
    <p>Die Inhalte dieser Seite werden mit Sorgfalt erstellt. Für Inhalte, die Spieler selbst einstellen (zum Beispiel Spielernamen, Chat-Nachrichten, Bewertungen), sind die jeweiligen Spieler verantwortlich. Werden uns Rechtsverletzungen bekannt, entfernen wir die betreffenden Inhalte umgehend. Für Inhalte verlinkter fremder Seiten sind ausschließlich deren Betreiber verantwortlich; zum Zeitpunkt der Verlinkung waren keine Rechtsverstöße erkennbar.</p>
    <h2>Streitschlichtung</h2>
    <p>Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.</p>
    <p><a href="#/datenschutz">Datenschutzerklärung</a> · <a href="#/nutzungsbedingungen">Nutzungsbedingungen</a></p>`);
}

export function renderDatenschutz(main) {
  main.innerHTML = page('Datenschutzerklärung', `
    <h2>1. Verantwortlicher</h2>
    <p>${anschrift()}<br>E-Mail: ${mail()}</p>
    <h2>2. Das Wichtigste in Kürze</h2>
    <ul>
      <li>DartPulse ist kostenlos. Es gibt <b>keine Werbung, kein Tracking und keine Analyse-Werkzeuge</b>.</li>
      <li>Schriften und Programmbibliotheken werden von dartpulse.de selbst geladen, nicht von Google oder anderen fremden Servern.</li>
      <li>Wir speichern nur, was für Ligen, Turniere, Training und Statistiken nötig ist.</li>
      <li>Du kannst dein Konto jederzeit selbst löschen (Einstellungen → Konto löschen).</li>
    </ul>
    <h2>3. Aufruf der Webseite (Hosting)</h2>
    <p>Die Webseite wird über GitHub Pages ausgeliefert (GitHub Inc., 88 Colin P. Kelly Jr. St, San Francisco, CA 94107, USA). Beim Aufruf verarbeitet GitHub technisch notwendige Daten wie deine IP-Adresse, Datum und Uhrzeit sowie die aufgerufene Datei, um die Seite auszuliefern und vor Angriffen zu schützen. Rechtsgrundlage ist unser berechtigtes Interesse an einer sicheren und funktionierenden Webseite (Art. 6 Abs. 1 lit. f DSGVO). GitHub ist unter dem EU-US Data Privacy Framework zertifiziert.</p>
    <h2>4. Konto und Spielbetrieb</h2>
    <p>Für ein Konto speichern wir deine E-Mail-Adresse, deinen Spielernamen und dein Passwort (nur verschlüsselt als Prüfwert). Bei der Nutzung entstehen Spieldaten: Ergebnisse, Würfe und Statistiken, Anmeldungen zu Ligen und Turnieren, Termine, Freundschaften, Bewertungen nach Spielen, Chat-Nachrichten, Benachrichtigungen und Urkunden. Spielername, Ergebnisse, Tabellen und Statistiken sind für andere Spieler sichtbar – das ist der Zweck einer Liga. Rechtsgrundlage ist die Nutzung des Angebots (Art. 6 Abs. 1 lit. b DSGVO).</p>
    <p>Datenbank und Anmeldung laufen über Supabase (Supabase Inc., USA). Die Daten liegen auf Servern in der EU (Irland). Mit Supabase besteht ein Vertrag zur Auftragsverarbeitung mit EU-Standardvertragsklauseln.</p>
    <h2>5. E-Mails und Newsletter</h2>
    <p>Für Anmelde-Links, „Passwort vergessen“, Urkunden und – nur wenn du ihn in den Einstellungen bestellst – den Newsletter versenden wir E-Mails über Resend (Resend Inc., USA). Dabei werden deine E-Mail-Adresse und der Inhalt der Mail verarbeitet. Den Newsletter erhältst du nur mit deiner Einwilligung (Art. 6 Abs. 1 lit. a DSGVO); du kannst ihn jederzeit in den Einstellungen oder über den Link in jeder Mail abbestellen. Für die Übermittlung in die USA gelten EU-Standardvertragsklauseln.</p>
    <h2>6. Kamera, Video und Board-Anbindung</h2>
    <p><b>Kamera und Video-Chat:</b> Kamerabilder werden nur übertragen, wenn du die Kamera selbst einschaltest. Die Verbindung läuft direkt zwischen den Geräten der Spieler (WebRTC). Damit sich zwei Geräte finden, wird kurz ein öffentlicher Vermittlungsdienst von Google (STUN) angefragt; dabei wird deine IP-Adresse übermittelt, aber kein Bild und kein Ton. Wenn Aufnahme-Bilder je Aufnahme aktiviert sind, werden kleine Standbilder des Boards zur Spielkontrolle gespeichert und nach kurzer Zeit automatisch gelöscht.</p>
    <p><b>Autodarts, Scolia und andere Zählsysteme:</b> Wenn du ein Zählsystem verbindest, holt dein eigener Browser die erkannten Würfe von deinem eigenen Gerät und überträgt sie in dein Spiel bei DartPulse. Für die Nutzung des Zählsystems selbst gelten die Bedingungen und Datenschutzhinweise des jeweiligen Herstellers.</p>
    <p><b>KI-Schiedsrichter (nur falls eingeschaltet):</b> Ist die Bildprüfung eingeschaltet, kann bei strittigen Würfen ein Board-Bild ohne Personen an Anthropic (Anthropic PBC, USA) zur Auswertung geschickt werden. Diese Funktion ist standardmäßig aus.</p>
    <h2>7. Benachrichtigungen</h2>
    <p>Wenn du Benachrichtigungen erlaubst, wird über den Push-Dienst deines Browsers (zum Beispiel Google, Mozilla oder Apple) eine Kennung deines Geräts gespeichert, damit wir dir Erinnerungen schicken können. Das kannst du jederzeit in den Einstellungen oder im Browser abschalten (Art. 6 Abs. 1 lit. a DSGVO).</p>
    <h2>8. Speicherung im Browser</h2>
    <p>DartPulse speichert Einstellungen und die Anmeldung im Speicher deines Browsers (Local Storage). Das ist für die Funktion technisch notwendig (§ 25 Abs. 2 Nr. 2 TDDDG). Es gibt keine Werbe- oder Tracking-Cookies.</p>
    <h2>9. Speicherdauer</h2>
    <p>Wir speichern deine Daten, solange du ein Konto hast. Löschst du dein Konto, werden dein Profil und die daran hängenden Daten gelöscht. Spiele gegen andere Spieler können in deren Statistik ohne deinen Namen erhalten bleiben.</p>
    <h2>10. Deine Rechte</h2>
    <p>Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch (Art. 15–21 DSGVO) sowie das Recht, eine Einwilligung jederzeit zu widerrufen. Schreib uns dazu einfach eine E-Mail. Du kannst dich außerdem bei einer Datenschutz-Aufsichtsbehörde beschweren, zum Beispiel bei der Landesbeauftragten für den Datenschutz und für das Recht auf Akteneinsicht Brandenburg.</p>
    <p><a href="#/impressum">Impressum</a> · <a href="#/nutzungsbedingungen">Nutzungsbedingungen</a></p>`);
}

export function renderNutzung(main) {
  main.innerHTML = page('Nutzungsbedingungen', `
    <h2>1. Das Angebot</h2>
    <p>DartPulse ist ein kostenloses Hobby-Projekt für Ligen, Turniere, Training und Statistiken im Dartsport. Es gibt keinen Anspruch auf eine bestimmte Verfügbarkeit oder auf einzelne Funktionen. Funktionen können geändert oder eingestellt werden.</p>
    <h2>2. Kostenlos</h2>
    <p>Die Nutzung ist vollständig kostenlos. Über DartPulse werden keine Gebühren, kein Startgeld und kein Preisgeld abgewickelt.</p>
    <h2>3. Fair Play und Inhalte</h2>
    <p>Bitte spiele fair, trage Ergebnisse ehrlich ein und gehe respektvoll mit anderen um. Beleidigende, rechtswidrige oder fremde Rechte verletzende Inhalte (Spielernamen, Chat, Bewertungen) sind nicht erlaubt. Wir können solche Inhalte entfernen und Konten verwarnen oder sperren.</p>
    <h2>4. Zählsysteme anderer Hersteller</h2>
    <p>DartPulse kann mit Zählsystemen anderer Hersteller zusammenarbeiten, zum Beispiel Autodarts oder Scolia. Diese Systeme sind nicht Teil von DartPulse. Wer ein solches System verbindet, nutzt es in eigener Verantwortung und ist selbst dafür verantwortlich, die Nutzungsbedingungen des jeweiligen Herstellers einzuhalten. Jedes Spiel kann auch ohne Zählsystem gespielt werden, mit Eingabe per Hand.</p>
    <p>${esc(MARKEN_HINWEIS)}</p>
    <h2>5. Haftung</h2>
    <p>DartPulse wird kostenlos und ohne Gewähr bereitgestellt. Wir haften unbeschränkt bei Vorsatz und grober Fahrlässigkeit sowie bei Verletzung von Leben, Körper oder Gesundheit. Im Übrigen ist die Haftung ausgeschlossen, soweit gesetzlich zulässig.</p>
    <h2>6. Konto</h2>
    <p>Du kannst dein Konto jederzeit selbst löschen (Einstellungen → Konto löschen).</p>
    <p><a href="#/impressum">Impressum</a> · <a href="#/datenschutz">Datenschutzerklärung</a></p>`);
}

// Fußzeile auf jeder Seite
export function footerHtml() {
  return `<p>${esc(MARKEN_HINWEIS)}</p>
    <p><a href="#/impressum">Impressum</a> · <a href="#/datenschutz">Datenschutz</a> · <a href="#/nutzungsbedingungen">Nutzungsbedingungen</a></p>`;
}
