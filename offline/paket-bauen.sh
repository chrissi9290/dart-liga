#!/bin/sh
# Baut das Windows-Paket DartPulse-Turnier.zip (Offline-Turniere)
set -e
REPO="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$REPO/offline/dist}"
DIR="$OUT/DartPulse-Turnier"
rm -rf "$DIR" "$OUT/DartPulse-Turnier.zip"
mkdir -p "$DIR/app"
cp -r "$REPO/index.html" "$REPO/css" "$REPO/js" "$REPO/icons" "$REPO/manifest.webmanifest" "$DIR/app/"
mkdir -p "$DIR/app/fonts" && cp -r "$REPO/fonts/web" "$DIR/app/fonts/"
cp "$REPO/offline/server.js" "$REPO/offline/ANLEITUNG.txt" "$REPO/offline/DartPulse Turnier starten.bat" "$REPO/offline/Firewall freigeben (als Administrator).bat" "$DIR/"
# Windows-Zeilenenden für die Textdateien
for f in "$DIR"/*.bat "$DIR/ANLEITUNG.txt"; do sed -i 's/\r$//; s/$/\r/' "$f"; done
(cd "$OUT" && zip -qr DartPulse-Turnier.zip DartPulse-Turnier)
echo "$OUT/DartPulse-Turnier.zip"
