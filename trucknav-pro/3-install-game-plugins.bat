@echo off
REM TruckNav Pro step 3: installs the game plugins (telemetry + in-game route) into ATS / ETS2.
REM Close the game before running this.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server\gps-plugin-install.ps1"
pause
