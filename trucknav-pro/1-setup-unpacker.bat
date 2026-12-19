@echo off
REM ============================================================
REM  TruckNav Pro step 1 (one time): download and build the map unpacker
REM  (open-source "TruckSim Maps" by truckermudgeon, GPL-3.0)
REM ============================================================
setlocal
cd /d "%~dp0"

where git >nul 2>nul || (echo [!] Git is not installed. Run 0-install-prerequisites.bat first. & pause & exit /b 1)
where node >nul 2>nul || (echo [!] Node.js is not installed. Run 0-install-prerequisites.bat first. & pause & exit /b 1)

for /f "tokens=1 delims=." %%v in ('node -v') do set NODEV=%%v
set NODEV=%NODEV:v=%
if %NODEV% LSS 20 (echo [!] Node.js 20 or newer is needed. Run 0-install-prerequisites.bat to update it. & pause & exit /b 1)

REM the Visual Studio C++ build tools are needed to build the unpacker's native part
set VSOK=
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if exist "%VSWHERE%" for /f "usebackq delims=" %%i in (`"%VSWHERE%" -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set VSOK=1
if not defined VSOK (echo [!] The Visual Studio C++ build tools are not installed. Run 0-install-prerequisites.bat first. & pause & exit /b 1)

REM Pinned version that TruckNav Pro was written against. To try the newest version
REM (e.g. after a big game update), delete %LOCALAPPDATA%\TruckNavPro\unpacker and run:  1-setup-unpacker.bat latest
set /p PIN=<"%~dp0tools\unpacker-pin.txt"

REM The unpacker lives outside the app folder (see README), so you can replace TruckNav Pro freely.
for /f "delims=" %%H in ('node "%~dp0tools\storage.mjs" home') do set "TNP_HOME=%%H"
if not defined TNP_HOME (echo [!] Could not set up the TruckNav Pro storage folder. & pause & exit /b 1)
echo Unpacker folder: %TNP_HOME%\unpacker
cd /d "%TNP_HOME%"

if not exist unpacker (
  echo Downloading the map unpacker...
  git clone --recurse-submodules https://github.com/truckermudgeon/maps.git unpacker || (echo [!] Download failed & pause & exit /b 1)
)
cd unpacker
if /i not "%~1"=="latest" (
  git checkout -q %PIN% || (echo [!] Could not switch to the pinned version & pause & exit /b 1)
)
git submodule update --init --recursive

echo.
echo Installing packages (this can take a few minutes)...
REM --ignore-scripts skips two helper scripts that create symlinks, which Windows
REM blocks without admin rights. TruckNav Pro runs the tools directly, so they are not needed.
call npm install --ignore-scripts --no-audit --no-fund || (echo [!] npm install failed & pause & exit /b 1)

echo.
echo Checking for Python (needed to build the unpacker's native part)...
set PYOK=
py -3 --version >nul 2>nul && set PYOK=1
if not defined PYOK python --version >nul 2>nul && set PYOK=1
if not defined PYOK (
  echo.
  echo [!] Python 3 is not installed, or Windows can't find it.
  echo     Fix: run 0-install-prerequisites.bat, then close this window and run 1-setup-unpacker.bat again.
  pause & exit /b 1
)
echo.
echo Building the unpacker's native part (needs the C++ build tools)...
cd packages\clis\parser
call npx --yes node-gyp rebuild
if errorlevel 1 (
  echo.
  echo [!] The native build failed. Look above for "find Python" or "find VS":
  echo     Fix: run 0-install-prerequisites.bat ^(it installs Python and the Visual Studio C++ tools^),
  echo     then close this window and run this script again.
  pause & exit /b 1
)
cd /d "%~dp0"
echo.
echo ============================================================
echo  Done. Next: run 2-build-map.bat
echo ============================================================
pause
