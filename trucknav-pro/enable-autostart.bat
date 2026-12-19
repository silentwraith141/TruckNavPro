@echo off
REM Start TruckNav Pro automatically whenever ATS or ETS2 is running.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server\autostart-install.ps1" -TruckNav on
pause
