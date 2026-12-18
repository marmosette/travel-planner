@echo off
setlocal
cd /d "%~dp0"
set "NODE_EXTRA_CA_CERTS="
set "NODE_TLS_REJECT_UNAUTHORIZED=1"
where node >nul 2>nul || (
  echo Please install Node.js LTS and restart the terminal.
  pause
  exit /b 1
)
node connect-sber.mjs
if errorlevel 1 pause
