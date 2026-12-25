@echo off
REM Opens the gauges full screen on the second screen. Start TruckNav Pro first. Close them with Alt+F4.
REM Wrong screen? Run it with its number, for example:  open-gauges.bat -Screen 2
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server\open-gauges.ps1" %*
