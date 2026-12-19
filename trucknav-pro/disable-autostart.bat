@echo off
REM Stop starting TruckNav Pro automatically with the game.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server\autostart-install.ps1" -TruckNav off
pause
