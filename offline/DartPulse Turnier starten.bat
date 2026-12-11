@echo off
chcp 65001 >nul
title DartPulse Turnier
cd /d "%~dp0"

set "NODE="
if exist "%~dp0node\node.exe" set "NODE=%~dp0node\node.exe"
if not defined NODE (
  where node >nul 2>nul && set "NODE=node"
)
if not defined NODE (
  echo.
  echo   Node.js ist auf diesem PC noch nicht installiert.
  echo.
  echo   Bitte einmalig mit Internet installieren:
  echo   https://nodejs.org  -  Version "LTS" herunterladen und mit "Weiter" durchklicken.
  echo   Danach diese Datei noch einmal doppelt anklicken.
  echo.
  start "" "https://nodejs.org/de/download"
  pause
  exit /b 1
)

REM Einmalig: Tablets ins Netz lassen (Windows fragt dafuer nach Administratorrechten)
netsh advfirewall firewall show rule name="DartPulse-Turnier" >nul 2>&1
if errorlevel 1 (
  echo.
  echo   Einmalig: Windows fragt gleich nach Administratorrechten,
  echo   damit die Tablets den Turnier-PC erreichen. Bitte mit "Ja" bestaetigen.
  echo.
  powershell -NoProfile -Command "try { Start-Process -FilePath netsh -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList 'advfirewall firewall add rule name=DartPulse-Turnier dir=in action=allow protocol=TCP localport=8080-8090 profile=any' } catch { exit 1 }"
  if errorlevel 1 echo   Freigabe uebersprungen - Tablets erreichen den PC evtl. nicht. Spaeter "Firewall freigeben (als Administrator).bat" starten.
)

"%NODE%" server.js --open
echo.
echo   Der Server wurde beendet.
pause
