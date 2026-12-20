# 🎯 DartPulse

Webseite für Online-Dart mit **Autodarts**: Ligen über 3 Monate, Tagesturniere mit Gruppenphase und KO-Runde, Kalender, Terminabsprache, Live-Spiele und Statistik. Läuft komplett auf **GitHub Pages**. Die Daten liegen in einer kostenlosen **Supabase**-Datenbank.

## Funktionen

- **Admin**: Nur Admins legen Saisons (Ligen) und Turniere an. Freundschaftsspiele darf jeder erstellen. Auf der Admin-Seite kann man weitere Admins ernennen.
- **Ligen über Saisons**: Der Admin legt eine Saison an (Standard: 3 Monate), die Spieler melden sich selbst an. Beim Start lost die Seite alle zufällig auf Ligen mit **höchstens 8 Spielern** aus (bei 12 Anmeldungen z. B. 2 × 6). Jede Liga spielt jeder gegen jeden **mit Rückspiel**. Der Spielplan wird automatisch in Spieltage mit Frist aufgeteilt. Tabelle mit Punkten, Legs, Differenz und Average.
- **Turniere** (immer an einem Tag): Der Admin legt sie an, die Spieler melden sich selbst auf der Seite an. Dann folgen Auslosung, Gruppenphase mit Tabellen, danach KO-Baum (Freilose werden automatisch vergeben) bis zum Sieger. Alternativ nur KO.
- **Termine**: Auf jeder Spielseite können die beiden Spieler Termine vorschlagen, annehmen oder ablehnen und sich Nachrichten schreiben. Bestätigte Termine stehen sofort im **Kalender**.
- **Spiel abbrechen**: Im laufenden Spiel mit doppelter Bestätigung. Wer abbricht, verliert 0 : (Legs zum Sieg); das Ergebnis geht normal in Tabelle bzw. KO-Baum.
- **Zu Hause mit Gästen**: Lokales Spiel am selben Board mit frei eingetippten Namen (ohne Konto). Zählt nicht für Ligen.
- **Kamera im Spiel**: Das eigene Board kommt direkt als Kamerabild vom Autodarts Board Manager. Für den Gegner überträgt die Seite eine Kamera live per WebRTC: die Autodarts-Kamera (falls der Board Manager das zulässt), eine Webcam oder ein Handy (Link „Handy als Kamera“). Groß angezeigt wird immer das Board des Spielers, der gerade wirft.
- **Vor-Ort-Turniere (Admin)**: Im Turnier gibt es den „Vor-Ort-Leitstand“ für bis zu 6 Boards. Jedes Board bekommt Name und Autodarts-Adresse. Spiele werden einzeln oder per „Freie Boards belegen“ aufgerufen. Der Board-Bildschirm (`#/vorort/<Turnier>/<Board>`) läuft am jeweiligen Board, startet das aufgerufene Spiel, trägt das Ergebnis ein und wartet aufs nächste.
- **Benachrichtigungen**: Glocke mit Terminvorschlägen, „Du bist dran“ (vor Ort), Erinnerungen 48 Std. vor Spieltag-Ende und 1–2 Std. vor einem Termin, Freundschaftsanfragen, Duelle. Optional Push aufs Handy (Seite als App installierbar) und E-Mail.
- **Einstufung & Auf-/Abstieg**: Neue Spieler spielen ein Einstufungsspiel (Best of 5 gegen einen Bot mit Ø 65). Die Ligen werden nach Stärke eingeteilt; ab der zweiten Saison steigen die besten 2 je Liga auf und die schlechtesten 2 ab (einstellbar).
- **Countdown & Trefferbild**: Countdown bis Spieltag-Ende bzw. Termin auf der Startseite und an jedem Spiel; Trefferbild-Heatmap im Spielerprofil.
- **Live-Ticker** (`#/ticker`, Menü „Live“): alle laufenden Spiele mit Stand, Rest und Checkout, 180er-Einblendung, „Gerade beendet“. Mit TV-Modus für den Fernseher; pro Turnier unter `#/ticker/<Turnier>`.
- **Spieltag-Berichte**: In jeder Liga ein Bericht je Spieltag (Ergebnisse, bester Average, 180er, höchstes Finish, Tabellenspitze) zum Teilen per WhatsApp.
- **Ehrenhalle** (Statistik → Ehrenhalle): ewige Tabelle, Liga-Meister, Turniersieger, Wochen-Champions und Rekorde.
- **Erfolge & Abzeichen**: 27 Abzeichen in Bronze, Silber und Gold im Spielerprofil, neue werden gemeldet.
- **Trainingsplan nach Schwäche**: wertet Checkout-Quote, Doppel-Trefferquoten je Doppel, Scoring und Trainingswerte aus und stellt einen persönlichen Plan zusammen (neue Übung „Doppel-Fokus“).
- **Wochen-Challenge**: jede Kalenderwoche eine Übung für alle mit gleichen Zufallszahlen und eigener Bestenliste.
- **Autodarts-Cloud-Brücke**: Für Autodarts-Versionen ohne lokale Schnittstelle. Ein Tampermonkey-Skript auf play.autodarts.io liest die erkannten Darts mit und schickt sie über Supabase Realtime an DartPulse (Board-Check → Verbindungsart „Cloud-Brücke“). Vorlage: [`tools/dartpulse-bridge.user.js`](tools/dartpulse-bridge.user.js); das fertig ausgefüllte Skript kopiert man im Board-Check.
- **Eigenes Zählsystem (Beta)**: Bis zu drei normale Webcams zählen direkt im Browser, ohne Autodarts und ohne Scolia (Board-Check → Verbindungsart „Eigene Kameras“ → einrichten). Jede Kamera kalibriert sich auf Knopfdruck selbst (die Seite findet die roten und grünen Felder, die 40 Segmentgrenzen von Doppel- und Triple-Ring und berechnet daraus die Perspektive; die 20 ist das oberste rote Doppelfeld, mit ⟲ ⟳ lässt sich drehen) oder von Hand mit vier Klicks auf den Doppelring; die Seite vergleicht die Bilder vor und nach jedem Wurf, findet den neuen Dart und bestimmt die Spitze aus der Übereinstimmung aller Kameras (die Spitze steckt in der Board-Ebene, das Flight-Ende erscheint je Kamera woanders). Takeout wird erkannt, wenn das Board wieder wie leer aussieht. Live-Test mit Trefferbild und Empfindlichkeits-Reglern; im Spiel funktioniert es überall, wo sonst Autodarts zählt, inklusive Korrigieren und Board-Fotos.
- **Cricket, Double-In und Partymodus**: Freundschaftsspiele, Turniere und Ligen gehen auch als Cricket oder Cricket Cut-Throat (online mit Autodarts, Statistik in MPR) und als X01 mit Double-In. Der Partymodus (Spielen → Partymodus) spielt X01, Cricket, Cut-Throat und Shanghai mit bis zu 8 Leuten am selben Board.
- **Order of Merit**: Rangliste (Menü „Rangliste“) mit Punkten aus Turnieren (Sieg 100 … Teilnahme 5) und Ligen (3 je Sieg plus Platzierung, Liga A ×1,5), wählbar für die letzten 12 Monate oder ein Kalenderjahr.
- **Statistik-Dashboard**: Auf jeder Spielerseite der Verlauf von Average, First 9 oder Checkout-Quote für 30/90/365 Tage oder alles, der Vergleich mit dem Zeitraum davor, der direkte Vergleich mit jedem Gegner und ein Export als Tabelle (CSV für Excel).
- **Video- und Sprachchat**: Im Online-Spiel öffnet sich unten links ein Video-Chat; mit „Kamera und Mikro einschalten“ sehen und hören sich die Spieler über ihre Webcam. Mikro, Kamera und der Ton des Gegners lassen sich einzeln abschalten.
- **Board-Fotos je Aufnahme**: Nach jeder Aufnahme wird ein kleines Foto vom eigenen Board gespeichert (geteilte Webcam/Handy-Kamera, oder die Autodarts-Kamera, falls sie ihre Bilder freigibt). Die Fotos erscheinen im Verlauf, bei Korrekturwünschen und auf der Spielseite für Spieler und Admin und werden nach 30 Tagen gelöscht. Abschaltbar im Board-Check.
- **Sets wie bei der PDC**: Bei Saisons, Turnieren und Freundschaftsspielen lässt sich „First to X Sets“ mit Legs je Satz einstellen. Scoreboard, Live-Ticker, Overlay und Tabellen zählen dann Sätze.
- **Doppel und Mannschaften**: Unter „Teams“ gründen Spieler ein Doppel (2) oder eine Mannschaft (bis 10) – Mitspieler werden nur über den genauen Namen gefunden. Saisons können als Einzel, Doppel oder Mannschaft laufen, Turniere als Einzel oder Doppel. Im Doppel wechseln sich die Werfer automatisch ab (A1, B1, A2, B2), die Statistik zählt pro Werfer. Eine Mannschaftsbegegnung besteht aus mehreren Einzeln und Doppeln (Anzahl beim Anlegen der Saison); jede Mannschaft stellt ihre Spieler selbst auf, jedes gewonnene Spiel ist ein Punkt, Unentschieden gibt 1 Tabellenpunkt.
- **Verwarnungen und Sperren**: Der Admin kann Spieler verwarnen oder für eine Zeit sperren (mit Grund, den der Spieler sieht). Gesperrte Spieler können sich nicht für Saisons oder Turniere anmelden und keine neuen Spiele starten. Wer in 90 Tagen mindestens zweimal kampflos verloren hat, taucht unter „Zu prüfen“ auf.
- **Stream-Overlay**: Auf jeder Spielseite gibt es einen Link für OBS (Browserquelle, 1920 × 1080, durchsichtig oder Greenscreen). Das Scoreboard aktualisiert sich bei jedem Dart, 180er und Game shots werden groß eingeblendet.
- **Datensicherung**: Im Admin-Bereich lädt ein Knopf alles als JSON-Datei herunter; eine Sicherung lässt sich wieder einspielen (überschreibt gleiche Einträge, löscht nichts, verschickt keine Benachrichtigungen).
- **Immer aktuell**: Bei jedem Seitenwechsel (auch beim erneuten Klick auf die aktuelle Seite) werden die Daten frisch geladen, und der Service Worker holt bei jedem Aufruf die neueste Fassung der Seite vom Server – kein Strg+F5 mehr nötig.
- **Schneller**: Häufig gebrauchte Daten werden einmal geladen und per Echtzeit aktuell gehalten, pro Tabelle gibt es nur noch eine Echtzeit-Verbindung, Ansichten werden erst beim Öffnen geladen und Live-Würfe lösen kein Neuzeichnen fremder Seiten mehr aus. Auch mehr als 1000 Einträge je Tabelle werden vollständig geladen.
- **Fair Play**: Ein von einem Spieler gemeldetes Ergebnis zählt erst, wenn der Gegner es bestätigt (oder der Admin). Zum vereinbarten Termin checken beide ein („Ich bin da“, ab 15 Min. vorher; wer das Live-Spiel öffnet, ist automatisch eingecheckt). Ist nach 30 Minuten nur einer da, gewinnt er kampflos – per pg_cron alle 5 Minuten und sofort, sobald einer der Spieler die Seite offen hat. Spieler können ein Spiel abgeben (wird gegen sie gewertet) und gegen jede kampflose Wertung Einspruch einlegen; der Admin entscheidet im Admin-Bereich unter „Zu prüfen“. Ein Datenbank-Trigger verhindert, dass Spieler an der Bestätigung vorbei Ergebnisse eintragen oder Wertungen ändern.
- **Scolia-Brücke (Test)**: Für Scolia ohne kostenpflichtigen API-Zugang. Ein Tampermonkey-Skript in der Scolia-Web-App liest die erkannten Darts und Takeouts mit und schickt sie wie die Autodarts-Brücke an DartPulse (Board-Check → Verbindungsart „Scolia-Brücke“). Das Datenformat der Scolia-Web-App ist nicht veröffentlicht; das Skript erkennt typische Meldungen und bietet im Tampermonkey-Menü einen Mitschnitt zum Anpassen. Vorlage: [`tools/dartpulse-scolia.user.js`](tools/dartpulse-scolia.user.js).
- **Draufsicht aus 3 Kameras**: Im Board-Check pro Kamera 4 Punkte am Doppelring anklicken; die Seite entzerrt die Bilder (Homographie) und legt sie zu einer frontalen Ansicht mit eingezeichneten Treffern übereinander. Im Spiel als Quelle „Draufsicht“ im Bild-in-Bild.
- **KI-Schiedsrichter**: Prüft jede Aufnahme automatisch (Dart am Draht mit Nachbarfeld, doppelte Erkennung, unplausibel schnelle Erkennung, nicht erkannte Darts, viele Korrekturen). Optional KI-Bildprüfung mit Claude: Kamerabild + gemeldete Darts → Urteil (siehe unten).
- **Board-Check**: Eigene Seite, auf der man vor dem Spiel prüft, ob Autodarts verbunden ist und Darts und Takeout erkannt werden. Die Spielen-Seite zeigt den Status ebenfalls an.
- **Spielen mit Autodarts**: X01 (301/501/701, Double-, Single- oder Master-Out, First to X Legs). Die Darts kommen direkt vom Autodarts Board Manager. Online spielt jeder an seinem eigenen Board, der Gegner sieht den Spielstand live. Dazu gibt es Checkout-Vorschläge, ein Tastenfeld zum Korrigieren, Rückgängig und eine Sprachansage.
- **Training**: Around the Clock, Bob's 27, Checkout-Training, Scoring (T20), Shanghai und 121-Challenge – alles mit Autodarts. Dazu ein automatisches **Tagestraining** (mehrere Übungen nacheinander mit Auswertung), ein **Computer-Gegner** in 9 Stärken (Ø 30 bis 110, die Würfe werden auf einer echten Scheibengeometrie simuliert), **Online-Duelle** (beide spielen dieselbe Übung live gegeneinander), persönliche Rekorde und Bestenlisten.
- **Freunde & Bewertungen**: Gegner findet man über Freunde oder den genauen Spielernamen (keine öffentliche Spielerliste). Liga- und Turniergegner erscheinen automatisch. Nach jedem Spiel kann man den Gegner für Fairness und Spielweise mit 1–5 Punkten bewerten.
- **Korrigieren statt Tippen**: Autodarts zählt, bei einem Erkennungsfehler öffnet „Korrigieren“ die Aufnahme. Im Online-Spiel muss der Gegner die Korrektur bestätigen.
- **Board-Ansicht**: Bild-in-Bild rechts unten mit Board-Grafik (wo die Darts stecken), den drei Autodarts-Kameras oder der Kamera des Gegners.
- **Turniere mit Startgeld**: Startgeld per PayPal.me, der Admin hakt Zahlungen ab, Preisgeld in % vom Topf oder als feste Beträge.
- **Ansager**: britische TV-Ansage per Sprachausgabe, optional eigene Sounddateien.
- **Statistik**: 3-Dart-Average, First 9, Checkout-Quote, höchstes Finish, 180er, 140+, bestes Leg, Average-Verlauf und eine Rangliste aller Spieler. Ergebnisse gehen automatisch in Tabelle und KO-Baum.
- **Funktionen freischalten**: Unter Admin → „Funktionen freischalten“ legst du fest, was Spieler schon sehen (z. B. erst nur Ligen und Training). Ausgeschaltete Bereiche verschwinden aus dem Menü und zeigen „Kommt bald“; Admins sehen alles mit 🔒-Hinweis.
- **Ausbullen**: Vor jedem Spiel wirft jeder einen Dart auf das Bull, das Zählsystem ermittelt, wer beginnt (wer näher an der Mitte ist, in mm – auch innerhalb von Bull und Bullseye; ohne Koordinaten 50 vor 25 vor Board; Gleichstand → nochmal in umgekehrter Reihenfolge). Am selben Board, online (jeder an seinem Board), im Partymodus mit bis zu 8 Spielern und am Board-Bildschirm vor Ort. Per Hand eintragen geht immer.
- **Turnier-Regeln frei einstellbar** (beim Anlegen oder später über „⚙ Regeln“):
  - *Gruppenphase*: Gruppen nach Größe oder Anzahl, Einteilung zufällig oder nach Setzliste (Order of Merit, dann Average, Schlangenlinie), einfach oder Hin- und Rückspiel, eigener Spielmodus, Punkte für Sieg/Niederlage, Reihenfolge bei Punktgleichheit (Leg-Differenz, direkter Vergleich, gewonnene Legs, Siege, Average), Weiterkommende je Gruppe plus Lucky Loser.
  - *KO-Phase*: Setzung (Kreuz, nach Gruppenergebnis, zufällig; bei reinem KO zufällig oder nach Setzliste), eigener Spielmodus mit abweichenden Legs/Sets für frühe Runden, Achtel-, Viertel-, Halbfinale, Finale und Spiel um Platz 3. Spieler derselben Gruppe treffen möglichst spät aufeinander.
  - Für Spieler steht auf der Turnierseite unter „So wird gespielt“, wie gespielt wird. Den KO-Baum schreibt die Datenbank fort, auch wenn ein Spieler das Ergebnis bestätigt.
- **Liga-Teilnahmegebühr (vorbereitet)**: Pro Saison lassen sich Gebühr und PayPal.me-Name hinterlegen (Admin → Neue Saison oder „Gebühr“ bei einer offenen Saison). Solange „Gebühr verlangen“ nicht angehakt ist, sehen Spieler davon nichts. Ist sie aktiv, sehen Spieler Betrag und Bezahl-Link, der Admin hakt Zahlungen ab, und beim Start der Saison werden nur bezahlte Anmeldungen ausgelost. Den Bezahlt-Status kann nur der Admin setzen (auch in der Datenbank geschützt).
- **Fehler melden**: Das ⚑ oben rechts öffnet ein kurzes Formular. Mitgeschickt werden auf Wunsch Seite, Browser und die letzten Fehlermeldungen der Seite. Der Admin bekommt eine Benachrichtigung und sieht alle Meldungen unter Admin → Fehlermeldungen; „Erledigt“ benachrichtigt den Melder.
- **Selbstkontrolle der eigenen Kameras**: Beim Start und alle 2 Minuten bei leerem Board sucht die Seite das Board neu. Ist eine Kamera verrutscht (mehr als 3 Pixel), wird sie still neu kalibriert; eine von Hand gedrehte Zahlenlage bleibt erhalten.
- **Trainingsdaten für eine eigene KI**: Optional (Board-Check → Eigene Kameras) speichert die Seite zu jedem erkannten Dart die Kamerabilder vorher/nachher, die Kalibrierung und das endgültige Ergebnis nach deinen Korrekturen – nur lokal im Browser, höchstens 5000 Darts. Export als ZIP mit `labels.json` und `labels.csv`. Ein späteres Modell lässt sich über `registerModel()` in `js/traindata.js` einhängen.
- **Demo-Modus**: Ohne Supabase läuft alles im Browser (localStorage) – gut zum Ausprobieren.

## Offline-Turniere (ohne Internet)
Im Ordner [`offline/`](offline/) liegt ein kleiner Server für den Turnier-PC (Windows, braucht nur Node.js). Er liefert die Seite an alle Tablets im WLAN, speichert alles in `daten/` (mit automatischen Sicherungen) und verteilt Änderungen sofort. Turnierleitung per PIN, bis zu 8 Boards mit Autodarts – der Turnier-PC verbindet sich selbst mit allen Board Managern und reicht die Würfe an die Tablets weiter; freie Boards werden automatisch mit dem nächsten Spiel belegt. Einrichtungs-Assistent: Boards im Netzwerk suchen, per Dart-Wurf zuordnen, Tablets per QR-Code koppeln, Ampeln für Autodarts und Tablets. Board-Bildschirm je Tablet, Live-Ticker für den Fernseher. Live ins Internet sendet nur ein **gekoppelter Turnier-PC** (Update 21): Der PC erzeugt einen geheimen Schlüssel (online liegt nur dessen SHA-256) und zeigt einen Kopplungscode, den der freigegebene Verein auf dartpulse.de unter „Offline-Modus“ bestätigt (Admins für eigene Übertragungen unter „Offline-Turniere live übertragen“). Der Code gilt 10 Minuten und nützt ohne das Konto nichts. Öffentlich zu sehen unter `#/turnier-live/<id>` und unter Live. **Ohne Autodarts** geht es auch: In der Einrichtung „Ohne Autodarts einrichten“ (oder je Board „ohne Autodarts (Eingabe am Tablet)“, auch gemischt) – dann wird am Tablet gezählt, als Summe der Aufnahme oder Dart für Dart; Ausbullen per Eintippen. Das fertige Paket baut `sh offline/paket-bauen.sh`; die Bedienung steht in [`offline/ANLEITUNG.txt`](offline/ANLEITUNG.txt).

## Einrichtung

### 1. GitHub Pages einschalten
Repository → **Settings → Pages** → *Source*: **Deploy from a branch** → Branch **main**, Ordner **/ (root)** → Save.
Nach 1–2 Minuten läuft die Seite unter `https://dartpulse.de/`.

### 2. Supabase anlegen (für echte Online-Ligen)
1. Auf [supabase.com](https://supabase.com) kostenlos registrieren → **New project** (Region z. B. Frankfurt).
2. Links **SQL Editor** → *New query* → den kompletten Inhalt von [`supabase/schema.sql`](supabase/schema.sql) einfügen → **Run**.
3. **Project Settings → API**: die *Project URL* und den *anon public* Key kopieren.
4. In [`js/config.js`](js/config.js) eintragen:
   ```js
   supabaseUrl: 'https://DEINPROJEKT.supabase.co',
   supabaseAnonKey: 'eyJ...',
   ```
   Der anon-Key darf öffentlich sein, denn die Zugriffsrechte regeln die Regeln (Row Level Security) in der Datenbank.
5. **Authentication → URL Configuration**: als *Site URL* `https://dartpulse.de/` eintragen.
   Optional unter *Authentication → Providers → Email* „Confirm email“ ausschalten, dann entfällt die Bestätigungs-Mail.

### Updates der Datenbank
Wer die Datenbank schon früher angelegt hat, führt die neuen Update-Dateien einmal im SQL Editor aus: [`update-2-training.sql`](supabase/update-2-training.sql), [`update-3-social.sql`](supabase/update-3-social.sql), [`update-4-onsite.sql`](supabase/update-4-onsite.sql), [`update-5-notify.sql`](supabase/update-5-notify.sql), [`update-6-fairplay.sql`](supabase/update-6-fairplay.sql), [`update-7-teams.sql`](supabase/update-7-teams.sql), [`update-8-cricket-fotos.sql`](supabase/update-8-cricket-fotos.sql), [`update-9-gebuehr-fehler.sql`](supabase/update-9-gebuehr-fehler.sql), [`update-10-turnier-regeln.sql`](supabase/update-10-turnier-regeln.sql), [`update-11-ausbullen.sql`](supabase/update-11-ausbullen.sql), [`update-12-funktionen.sql`](supabase/update-12-funktionen.sql), [`update-13-offline-live.sql`](supabase/update-13-offline-live.sql), [`update-14-newsletter.sql`](supabase/update-14-newsletter.sql), [`update-15-umfragen.sql`](supabase/update-15-umfragen.sql). Einfacher: die komplette `schema.sql` erneut ausführen – sie ist so geschrieben, dass das jederzeit geht – und für die stündlichen Erinnerungen zusätzlich den pg_cron-Teil am Ende von `update-5-notify.sql` und `update-6-fairplay.sql`.

### Update: Training
Wer die Datenbank schon vor dem Training-Update angelegt hat, führt einmal [`supabase/update-2-training.sql`](supabase/update-2-training.sql) im SQL Editor aus.

### Push & E-Mail einrichten (optional)
Ohne diesen Schritt gibt es die Glocke und Hinweise, solange die Seite offen ist. Für Push aufs Handy bei geschlossener Seite und für E-Mails:
1. **Schlüssel erzeugen:** Auf der Seite unter *Admin → Push & E-Mail einrichten → Schlüsselpaar erzeugen*. Den öffentlichen Schlüssel in `js/config.js` bei `vapidPublicKey` eintragen.
2. **Edge Function anlegen:** Supabase → *Edge Functions → Deploy a new function → Via Editor*, Name `notify`, Inhalt von [`supabase/functions/notify/index.ts`](supabase/functions/notify/index.ts) einfügen, *Deploy*.
3. **Secrets setzen** (*Edge Functions → Secrets*): `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (z. B. `mailto:deine@email.de`), `SITE_URL` (`https://dartpulse.de/`). Für E-Mails zusätzlich `RESEND_API_KEY` und `MAIL_FROM` (kostenloses Konto bei resend.com; ohne eigene Domain gehen Test-Mails nur an die eigene Adresse).
4. **Webhook:** *Database → Webhooks → Create a new hook*: Tabelle `notifications`, Ereignis *Insert*, Typ *Supabase Edge Functions*, Funktion `notify`.
5. Auf dem Handy die Seite öffnen, *Einstellungen → Push einschalten*. Auf dem iPhone vorher *Teilen → Zum Home-Bildschirm* und die Seite von dort öffnen.

### Umfragen
Als Admin auf der Startseite *+ Umfrage erstellen*: Frage, Antworten (eine pro Zeile), Einfach- oder Mehrfachauswahl, Ende und wann das Ergebnis sichtbar ist. Spieler stimmen auf der Startseite ab und können ihre Stimme bis zum Ende ändern. Vorher einmal [`supabase/update-15-umfragen.sql`](supabase/update-15-umfragen.sql) ausführen.

### Newsletter per E-Mail einrichten (optional)
Unter *Admin → Newsletter per E-Mail* schreibst du Newsletter, schickst dir eine Test-Mail und versendest sofort oder zu einem festen Zeitpunkt. Spieler werden beim ersten Besuch einmal gefragt, ob sie den Newsletter möchten, und können ihn in den Einstellungen oder über den Link in jeder Mail abbestellen.
1. [`supabase/update-14-newsletter.sql`](supabase/update-14-newsletter.sql) im SQL Editor ausführen. Kommt beim letzten Teil ein Fehler: *Database → Extensions* „pg_cron“ und „pg_net“ einschalten und erneut ausführen.
2. Bei [resend.com](https://resend.com) ein Konto anlegen, unter *Domains* `dartpulse.de` hinzufügen und die angezeigten DNS-Einträge beim Domain-Anbieter eintragen. Unter *API Keys* einen Schlüssel erzeugen.
3. Supabase → *Edge Functions → Secrets*: `RESEND_API_KEY` (Schlüssel), `MAIL_FROM` (z. B. `DartPulse <news@dartpulse.de>`), `SITE_URL` (`https://dartpulse.de/`).
4. Supabase → *Edge Functions → Deploy a new function → Via Editor*, Name `newsletter`, Inhalt von [`supabase/functions/newsletter/index.ts`](supabase/functions/newsletter/index.ts), *Deploy*. Danach in den Einstellungen der Funktion **„Verify JWT“ ausschalten** (die Funktion prüft selbst, ob ein Admin oder der Zeitplan sie aufruft).
Resend kostenlos: 100 Mails pro Tag. Bei mehr Empfängern geht der Versand automatisch am nächsten Tag weiter, niemand bekommt eine Mail doppelt.

### KI-Bildprüfung einrichten (optional)
1. Bei [console.anthropic.com](https://console.anthropic.com) einen API-Schlüssel anlegen (jede Prüfung kostet etwa 1–2 Cent).
2. Supabase → *Edge Functions → Deploy a new function → Via Editor*, Name `referee`, Inhalt von [`supabase/functions/referee/index.ts`](supabase/functions/referee/index.ts), *Deploy*. „Verify JWT“ eingeschaltet lassen.
3. Secret `ANTHROPIC_API_KEY` setzen.
4. In `js/config.js` `aiReferee: true` setzen.
Für das Bild braucht es eine Kamera, deren Bild der Browser lesen darf: geteilte Webcam/Handy oder die Kamera des Gegners im Online-Spiel. Ob die Autodarts-Kameras direkt gehen, hängt vom Board Manager ab.

### 3. Dich zum Admin machen
Registriere dich auf der Seite. Danach in Supabase im **SQL Editor** einmal ausführen (E-Mail anpassen):
```sql
update public.profiles set is_admin = true
where id = (select id from auth.users where email = 'DEINE@EMAIL.de');
```
Danach neu laden: Oben erscheint der Menüpunkt **Admin**. Weitere Admins kannst du dort per Klick ernennen.
(Im Demo-Modus ist automatisch der erste Spieler Admin.)

### 4. Autodarts verbinden
Unter **Board-Check** die IP des Board Managers eintragen (Port 3180) und auf „Verbindung testen“ klicken.
- Läuft Autodarts (Desktop) auf **demselben PC** wie der Browser: `127.0.0.1` – das klappt ohne weitere Schritte.
- Läuft der Board Manager auf einem **anderen Gerät** im Heimnetz (z. B. Raspberry Pi): dessen IP eintragen. Die Seite läuft über https, der Board Manager über `ws://`. Der Browser blockiert das deshalb oft. Abhilfe in Chrome/Edge: Schloss-Symbol → *Website-Einstellungen* → **Unsicherer Inhalt: Zulassen**. Fragt der Browser nach dem Zugriff auf das lokale Netzwerk: zulassen.

Die Seite liest nur die erkannten Darts mit (`ws://<ip>:3180/api/events`). Sie startet, stoppt oder kalibriert das Board nicht. Getestet ist das gegen die Nachrichtenformate von Board Manager 2.0 und 2.1.

## Aufbau

```
index.html            Einstieg
css/style.css         Design
js/config.js          Supabase-Zugang + Einstellungen
js/store.js           Datenschicht (Supabase oder Demo/localStorage) + Login
js/x01.js             Spiel-Engine, Checkout-Wege, Statistik
js/autodarts.js       Autodarts-Board-Manager-Anbindung
js/competition.js     Spielpläne, Tabellen, Gruppen, KO-Baum
js/training.js        Trainingsspiele (Logik)
js/bot.js             Computer-Gegner (Wurf-Simulation)
js/views/*.js         Seiten (Start, Ligen, Turniere, Kalender, Spiel, Spielen, Statistik, Board-Check, Admin, Einstellungen)
supabase/schema.sql   Datenbank-Tabellen, Rechte, Echtzeit
```

Es gibt keinen Build-Schritt: Dateien ändern, committen, fertig.

## Rechte (kurz)
- Lesen darf jeder (Tabellen, Spielpläne und Statistik sind öffentlich).
- Saisons, Ligen und Turniere legen nur Admins an und verwalten sie. Spieler melden sich selbst an und ab, solange die Anmeldung offen ist.
- Das Admin-Recht kann sich niemand selbst geben; das prüft die Datenbank.
- Ergebnisse, Termine und Live-Stände dürfen die beiden Spieler, der Veranstalter und die Mitglieder der Liga bzw. des Turniers eintragen. Das ist für eine Runde unter Bekannten gedacht.

## Chat (Update 16)
- **Im Spiel** (nur Online-Spiele): Knopf „💬 Chat“ unten links, mit Schnell-Nachrichten und eigenem Text. Neue Nachrichten zeigen einen Zähler und eine kurze Vorschau. Schreiben dürfen beide Spieler und die Orga, Zuschauer lesen nur mit.
- **Liga-Chat**: Reiter „💬 Chat“ in jeder Liga, sobald sie gestartet ist. Nur Mitglieder der Liga und Admins sehen ihn. Geschrieben werden kann, solange die Liga läuft; danach ist er nur noch lesbar.
- Einrichtung: `supabase/update-16-chat.sql` im SQL-Editor ausführen.

## Urkunden (Update 17)
Nach dem Ende eines Turniers (Finale gespielt) oder einer Liga („Liga abschließen“) bekommen **Platz 1–3** automatisch eine PDF-Urkunde per E-Mail (Gold, Silber, Bronze).
- Turnier: Sieger, Finalverlierer, Spiel um Platz 3 bzw. beide Halbfinal-Verlierer.
- Liga: die ersten drei der Tabelle. Bei Teams bekommt jedes Mitglied eine Urkunde.
- Auf der Turnier- bzw. Liga-Seite gibt es danach den Bereich „🏅 Urkunden“ zum Herunterladen; Admins können dort erneut senden.
- Im Admin-Bereich: Beispiel-Urkunden ansehen.
- Einrichtung: `supabase/update-17-urkunden.sql` ausführen und die Edge Function `supabase/functions/certificates` (index.ts + cert.js) anlegen, „Verify JWT“ aus. Sie nutzt dieselben Secrets wie der Newsletter. Die Schrift liegt in `fonts/cert-glyphs.json`.

## Offline-Modus für Vereine (Update 20)
Andere Vereine können den Offline-Modus nutzen – nach Freigabe durch den Admin.
- Spieler fragen unter **#/offline-modus** an (Link in Einstellungen und auf „Spielen“): Verein, Ort, Boards, Nachricht.
- Der Admin bekommt eine Benachrichtigung und entscheidet unter Admin → „Offline-Modus – Freigaben“ (Freigeben / Ablehnen / Freigabe entziehen).
- Bei der Freigabe wird automatisch eine Live-Übertragung angelegt. Der Spieler lädt das Paket herunter und koppelt seinen Turnier-PC mit dem Code, den der PC anzeigt (nur mit seinem Konto möglich). Verbundene PCs sieht und entfernt er auf derselben Seite.
- Das Paket liegt im **privaten Speicher „offline“** (Supabase Storage). Herunterladen können es nur Admins und freigegebene Spieler (zeitlich begrenzter Link). Bauen: Admin → **„Paket neu bauen“** – die Edge Function `offline-package` (Verify JWT aus) stellt das Paket aus dem aktuellen Stand des Repositorys zusammen und legt es im Speicher ab. Nach Änderungen an der Seite einfach erneut klicken. Alternativ eine eigene ZIP aus `sh offline/paket-bauen.sh` hochladen.
- „Freigabe entziehen“ sperrt den Download und trennt alle gekoppelten PCs.
- Einrichtung der Kopplung: `supabase/update-21-geraete-kopplung.sql` ausführen.
- Einrichtung: `supabase/update-20-offline-freigabe.sql` ausführen.


## Rechtliches (Stand Update 22/23)

- **Komplett kostenlos:** `CONFIG.kostenlos = true` blendet Startgeld, Preisgeld, Liga-Gebühr und PayPal aus; `supabase/update-22-kostenlos.sql` setzt Gebühren per Trigger immer auf 0.
- **Impressum, Datenschutzerklärung, Nutzungsbedingungen:** `#/impressum`, `#/datenschutz`, `#/nutzungsbedingungen` (js/views/legal.js). Betreiberangaben in `js/config.js` unter `legal`.
- **Unabhängigkeits- und Markenhinweis** in der Fußzeile jeder Seite und im Offline-Paket.
- **Keine fremden Server beim Seitenaufruf:** Schriften (fonts/web, OFL) und die Supabase-Bibliothek (js/vendor/supabase.js, MIT) werden lokal ausgeliefert.
- **Konto selbst löschen:** Einstellungen → Konto löschen (`supabase/update-23-konto-loeschen.sql`).
