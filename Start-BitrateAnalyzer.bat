@echo off
rem Bitrate Analyzer launcher.
rem If the packaged app exists it is started directly (no Node.js needed);
rem otherwise falls back to the Electron dev runtime in this folder.
rem Files can be dropped onto this .bat or passed as arguments.

setlocal
set "ELECTRON_RUN_AS_NODE="
set "ROOT=%~dp0"
set "EXE=%ROOT%dist\BitrateAnalyzer-win32-x64\BitrateAnalyzer.exe"

if exist "%EXE%" (
  start "" "%EXE%" %*
  exit /b 0
)

where node >nul 2>nul
if errorlevel 1 (
  echo [Bitrate Analyzer] Packaged app not found: dist\BitrateAnalyzer-win32-x64\BitrateAnalyzer.exe
  echo [Bitrate Analyzer] Run "npm run package" first, or install Node.js and run "npm start".
  pause
  exit /b 1
)

node "%ROOT%scripts\run-electron.js" "%ROOT%" %*
