@echo off
REM TruckNav Pro step 0: checks for (and installs) Git, Node.js, Python and the Visual Studio C++ tools.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server\prereqs.ps1"
pause
