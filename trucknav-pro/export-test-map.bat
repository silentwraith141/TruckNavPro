@echo off
REM Makes a small copy of your TruckNav Pro map around Columbia, MO (100 miles) on your Desktop,
REM zipped, so you can send it to Claude for the browser test version. Includes buildings.
REM Other place or size:  export-test-map.bat -94.58,39.10 60     (longitude,latitude  miles)
cd /d "%~dp0"
for /f "delims=" %%D in ('powershell -NoProfile -Command "[Environment]::GetFolderPath('Desktop')"') do set "TNP_DESKTOP=%%D"
for /f "delims=" %%H in ('node "%~dp0tools\storage.mjs" home') do set "TNP_HOME=%%H"
if not exist "%TNP_HOME%\work\ats\gen\ats-footprints.geojson" if exist "%TNP_HOME%\unpacker\packages" (
  echo Finding the buildings in your map ^(a few minutes, one time^)...
  set NODE_OPTIONS=--max-old-space-size=12000
  pushd "%TNP_HOME%\unpacker"
  call npx tsx packages\clis\generator\index.ts footprints -m usa -t geojson -i "%TNP_HOME%\work\ats\parsed" -o "%TNP_HOME%\work\ats\gen" || echo [!] Could not find buildings - the test map will be made without them.
  popd
)
node tools\export-region.mjs %* || (echo [!] Could not make the test map. Build your map first with TruckNav Pro Setup. & pause & exit /b 1)
powershell -NoProfile -Command "Compress-Archive -Force -Path (Join-Path $env:TNP_DESKTOP 'TruckNav Pro test map ats\*') -DestinationPath (Join-Path $env:TNP_DESKTOP 'TruckNav Pro test map.zip')" && echo Zipped to your Desktop: TruckNav Pro test map.zip
pause
