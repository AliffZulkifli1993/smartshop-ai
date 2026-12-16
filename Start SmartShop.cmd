@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Ask IT for the Node.js LTS installer, version 24 or later, then try again.
  pause
  exit /b 1
)
start "SmartShop AI" /min node app\server.mjs --open
