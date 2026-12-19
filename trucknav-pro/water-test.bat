@echo off
REM ============================================================
REM  TruckNav Pro water and bridge test (one time, changes nothing).
REM  Looks inside your game's map files for water and bridges and saves
REM  two files on your Desktop to send back:
REM    TruckNav map probe.txt  and  TruckNav map probe spots.csv
REM  Close the game first. Takes a few minutes.
REM ============================================================
setlocal EnableDelayedExpansion
cd /d "%~dp0"
for /f "delims=" %%D in ('powershell -NoProfile -Command "[Environment]::GetFolderPath('Desktop')"') do set "TNP_DESKTOP=%%D"
for /f "delims=" %%H in ('node "%~dp0tools\storage.mjs" home') do set "TNP_HOME=%%H"
if not defined TNP_HOME (echo [!] Could not find the TruckNav Pro storage folder. & pause & exit /b 1)
if not exist "%TNP_HOME%\unpacker\packages\clis\parser" (echo [!] The map unpacker is not set up. Run TruckNav Pro Setup first. & pause & exit /b 1)

echo Which game?
echo   1 = American Truck Simulator
echo   2 = Euro Truck Simulator 2
set /p CHOICE=Type 1 or 2 and press Enter: 
if "%CHOICE%"=="2" (set GAME=ets2) else (set GAME=ats)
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

node "%~dp0tools\patch-unpacker.mjs" "%TNP_HOME%\unpacker"
copy /y "%~dp0tools\map-probe.ts" "%TNP_HOME%\unpacker\packages\clis\parser\trucknav-probe.ts" >nul || (echo [!] Could not copy the test into the unpacker folder. & pause & exit /b 1)
set NODE_OPTIONS=--max-old-space-size=12000
pushd "%TNP_HOME%\unpacker"
call npx tsx packages\clis\parser\trucknav-probe.ts "%GAMEDIR%" "%TNP_DESKTOP%"
set RESULT=%ERRORLEVEL%
popd
echo.
if not "%RESULT%"=="0" (echo [!] The test stopped with an error. Please send a photo or copy of the text above. & pause & exit /b 1)
echo Done. Please send the two "TruckNav map probe" files from your Desktop.
pause
