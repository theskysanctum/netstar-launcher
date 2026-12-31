@echo off
rem Starts NetStar Launcher from this folder. Double-click this file, or run it from a terminal.
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo NetStar Launcher needs Node.js. Install it from https://nodejs.org and run this file again.
  pause
  exit /b 1
)
node "%~dp0netstar.js" %*
if errorlevel 1 (
  echo.
  echo NetStar Launcher stopped with an error.
  pause
)
