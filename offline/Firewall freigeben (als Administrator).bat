@echo off
chcp 65001 >nul
title DartPulse Turnier - Firewall
REM Nur nötig, wenn die Tablets den Turnier-PC nicht erreichen.
REM Rechtsklick auf diese Datei -> "Als Administrator ausführen".
net session >nul 2>&1
if errorlevel 1 (
  echo.
  echo   Bitte mit Rechtsklick "Als Administrator ausführen" starten.
  echo.
  pause
  exit /b 1
)
netsh advfirewall firewall delete rule name="DartPulse Turnier" >nul 2>&1
netsh advfirewall firewall add rule name="DartPulse Turnier" dir=in action=allow protocol=TCP localport=8080-8090 profile=private,domain
echo.
echo   Freigegeben: Port 8080 bis 8090 im privaten Netzwerk.
echo   Wichtig: Das WLAN/Netzwerk muss in Windows als "Privates Netzwerk" eingestellt sein.
echo.
pause
