@echo off
REM Start SimHub automatically when ATS or ETS2 starts, and close it after you quit.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server\autostart-install.ps1" -SimHub on
pause
