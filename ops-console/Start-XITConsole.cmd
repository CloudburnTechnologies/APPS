@echo off
title XIT Console App
REM One-click launcher for XIT Console App (Windows). Double-click it.
REM First run: creates .env with a new vault key, sets up the Microsoft sign-in, installs packages.
REM Every run: starts the app and opens http://localhost:8787
cd /d "%~dp0"
where node >nul 2>nul || (
  echo Node.js 22 LTS is required. Opening the download page: install it, then double-click this file again.
  start "" https://nodejs.org/en/download
  pause
  exit /b 1
)
if not exist ".env" (
  copy /y ".env.example" ".env" >nul
  for /f %%k in ('node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"') do (
    powershell -NoProfile -Command "(Get-Content .env) -replace '^OPS_VAULT_KEY=$','OPS_VAULT_KEY=%%k' | Set-Content .env"
  )
  echo Created .env with a new vault key. Save OPS_VAULT_KEY from .env in your password manager.
)
findstr /r /c:"^ENTRA_CLIENT_ID=." ".env" >nul || (
  echo.
  echo Setting up the Microsoft sign-in for XIT Console App.
  echo A Microsoft window will open: sign in with a Global Administrator account, then type Y.
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Register-XITConsoleApp.ps1"
  if errorlevel 1 (
    echo.
    echo Microsoft sign-in setup did not finish. Nothing else was started.
    echo Read the message above, then double-click this file again. Manual steps: docs\SETUP.md section 2B.
    pause
    exit /b 1
  )
)
if not exist "node_modules" call npm install --no-fund --no-audit
start "" http://localhost:8787
call npm start
