@echo off
REM ============================================================
REM  TruckNav Pro step 2: build the navigation map from YOUR game files.
REM  Re-run this after a game update or after buying a new map DLC.
REM ============================================================
setlocal EnableDelayedExpansion
cd /d "%~dp0"
for /f "delims=" %%H in ('node "%~dp0tools\storage.mjs" home') do set "TNP_HOME=%%H"
if not defined TNP_HOME (echo [!] Could not set up the TruckNav Pro storage folder. & pause & exit /b 1)
if not exist "%TNP_HOME%\unpacker\packages\clis\parser\build" (echo [!] Run 1-setup-unpacker.bat first. & pause & exit /b 1)

echo Which game?
echo   1 = American Truck Simulator
echo   2 = Euro Truck Simulator 2
set /p CHOICE=Type 1 or 2 and press Enter: 
if "%CHOICE%"=="2" (set GAME=ets2& set MAP=europe& set FOLDER=Euro Truck Simulator 2) else (set GAME=ats& set MAP=usa& set FOLDER=American Truck Simulator)

set GAMEDIR=
for /f "delims=" %%G in ('powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server\find-game.ps1" -Game %GAME%') do set "GAMEDIR=%%G"
if not defined GAMEDIR (
  echo Could not find the game folder automatically.
  echo In Steam: right-click the game ^> Manage ^> Browse local files, then copy the folder path.
  set /p GAMEDIR=Paste the game folder path here: 
)
set GAMEDIR=%GAMEDIR:"=%
if not exist "%GAMEDIR%\base.scs" (echo [!] "%GAMEDIR%" does not look like the game folder ^(no base.scs^). & pause & exit /b 1)
echo Using: %GAMEDIR%

set WORK=%TNP_HOME%\work\%GAME%
set NODE_OPTIONS=--max-old-space-size=12000
cd /d "%TNP_HOME%\unpacker"

echo.
node "%~dp0tools\patch-unpacker.mjs" "%TNP_HOME%\unpacker"
echo [1/4] Unpacking the game map (a few minutes)...
call npx tsx packages\clis\parser\index.ts -i "%GAMEDIR%" -o "%WORK%\parsed" || goto :fail
echo.
echo [2/4] Building road shapes...
call npx tsx packages\clis\generator\index.ts map -m %MAP% -t geojson -i "%WORK%\parsed" -o "%WORK%\gen" || goto :fail
echo.
echo [3/4] Building the road network for routing...
call npx tsx packages\clis\generator\index.ts graph -m %MAP% -i "%WORK%\parsed" -o "%WORK%\gen" || goto :fail
echo.
echo [4/4] Converting to TruckNav Pro format...
cd /d "%~dp0"
node --max-old-space-size=12000 tools\build-mapdata.mjs --game %GAME% --parsed "%WORK%\parsed" --gen "%WORK%\gen" --out "%TNP_HOME%\data\%GAME%" || goto :fail
echo.
echo ============================================================
echo  Map ready for %GAME%. Start navigation with start-trucknav.bat
echo  Maps are kept in %TNP_HOME%\data
echo  (You can delete %TNP_HOME%\work to free disk space.)
echo ============================================================
pause
exit /b 0

:fail
echo.
echo [!] Something went wrong above. The most common causes:
echo     - not enough memory (close other programs and try again; 16 GB RAM recommended)
echo     - a very new game update the unpacker doesn't support yet:
echo       delete %TNP_HOME%\unpacker, run "1-setup-unpacker.bat latest", then try again
pause
exit /b 1
