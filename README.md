# 🎯 Dart-Liga

Webseite für Online-Dart mit **Autodarts**: Ligen über 3 Monate, Tagesturniere mit Gruppenphase und KO-Runde, Kalender, Terminabsprache, Live-Spiele und Statistik. Läuft komplett auf **GitHub Pages**. Die Daten liegen in einer kostenlosen **Supabase**-Datenbank.

## Funktionen

- **Ligen**: mehrere parallel, Standard-Laufzeit 3 Monate, jeder gegen jeden (optional mit Hin- und Rückrunde). Der Spielplan wird automatisch in Spieltage mit Frist aufgeteilt. Tabelle mit Punkten, Legs, Differenz und Average.
- **Turniere** (immer an einem Tag): Anmeldung, Auslosung, Gruppenphase mit Tabellen, danach KO-Baum (Freilose werden automatisch vergeben) bis zum Sieger. Alternativ nur KO.
- **Termine**: Auf jeder Spielseite können die beiden Spieler Termine vorschlagen, annehmen oder ablehnen und sich Nachrichten schreiben. Bestätigte Termine stehen sofort im **Kalender**.
- **Spielen mit Autodarts**: X01 (301/501/701, Double-, Single- oder Master-Out, First to X Legs). Die Darts kommen direkt vom Autodarts Board Manager. Online spielt jeder an seinem eigenen Board, der Gegner sieht den Spielstand live. Dazu gibt es Checkout-Vorschläge, ein Tastenfeld zum Korrigieren, Rückgängig und eine Sprachansage.
- **Statistik**: 3-Dart-Average, First 9, Checkout-Quote, höchstes Finish, 180er, 140+, bestes Leg, Average-Verlauf und eine Rangliste aller Spieler. Ergebnisse gehen automatisch in Tabelle und KO-Baum.
- **Demo-Modus**: Ohne Supabase läuft alles im Browser (localStorage) – gut zum Ausprobieren.

## Einrichtung

### 1. GitHub Pages einschalten
Repository → **Settings → Pages** → *Source*: **Deploy from a branch** → Branch **main**, Ordner **/ (root)** → Save.
Nach 1–2 Minuten läuft die Seite unter `https://chrissi9290.github.io/dart-liga/`.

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
5. **Authentication → URL Configuration**: als *Site URL* `https://chrissi9290.github.io/dart-liga/` eintragen.
   Optional unter *Authentication → Providers → Email* „Confirm email“ ausschalten, dann entfällt die Bestätigungs-Mail.

### 3. Autodarts verbinden
Unter **Einstellungen** die IP des Board Managers eintragen (Port 3180) und auf „Verbindung testen“ klicken.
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
js/views/*.js         Seiten (Start, Ligen, Turniere, Kalender, Spiel, Spielen, Statistik, Einstellungen)
supabase/schema.sql   Datenbank-Tabellen, Rechte, Echtzeit
```

Es gibt keinen Build-Schritt: Dateien ändern, committen, fertig.

## Rechte (kurz)
- Lesen darf jeder (Tabellen, Spielpläne und Statistik sind öffentlich).
- Ligen und Turniere verwaltet ihr Ersteller. Spieler melden sich selbst an und ab.
- Ergebnisse, Termine und Live-Stände dürfen die beiden Spieler, der Veranstalter und die Mitglieder der Liga bzw. des Turniers eintragen. Das ist für eine Runde unter Bekannten gedacht.
