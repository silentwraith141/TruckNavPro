@echo off
REM Start MOZA Pit House automatically when ATS or ETS2 starts, and close it after you quit.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server\autostart-install.ps1" -Moza on
pause
