@echo off
REM Stop starting MOZA Pit House with the game.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server\autostart-install.ps1" -Moza off
pause
