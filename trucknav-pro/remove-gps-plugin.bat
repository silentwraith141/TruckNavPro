@echo off
REM Removes the GPS plugin (rignav_gps.dll) from ATS / ETS2.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server\gps-plugin-install.ps1" -Remove
pause
