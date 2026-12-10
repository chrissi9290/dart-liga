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

"%NODE%" server.js --open
echo.
echo   Der Server wurde beendet.
pause
