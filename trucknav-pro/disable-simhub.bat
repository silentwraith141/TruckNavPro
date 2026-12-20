@echo off
REM Stop starting SimHub with the game.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server\autostart-install.ps1" -SimHub off
pause
