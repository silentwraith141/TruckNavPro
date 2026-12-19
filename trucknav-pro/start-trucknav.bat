@echo off
REM Starts TruckNav Pro. Leave this window open while you drive.
cd /d "%~dp0"
where node >nul 2>nul || (echo [!] Node.js is not installed. & pause & exit /b 1)
for /f "delims=" %%A in ('node "%~dp0tools\storage.mjs" hasmaps') do set "HASMAPS=%%A"
if not "%HASMAPS%"=="yes" (echo [!] No map yet. Run 2-build-map.bat first. & pause & exit /b 1)
title TruckNav Pro
node server\server.mjs %*
pause
