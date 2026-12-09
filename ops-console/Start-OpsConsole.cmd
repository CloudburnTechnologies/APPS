@echo off
REM One-click launcher for the CloudBurn Ops Console (Windows).
REM First run: creates .env with a new vault key, installs packages. Then starts the app and opens the browser.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22 LTS is required: https://nodejs.org/ & pause & exit /b 1)
if not exist ".env" (
  copy /y ".env.example" ".env" >nul
  for /f %%k in ('node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"') do (
    powershell -NoProfile -Command "(Get-Content .env) -replace '^OPS_VAULT_KEY=$','OPS_VAULT_KEY=%%k' | Set-Content .env"
  )
  echo Created .env with a new vault key. Save OPS_VAULT_KEY from .env in your password manager.
  echo Fill in ENTRA_TENANT_ID and ENTRA_CLIENT_ID in .env (see docs\SETUP.md), then run this again.
  notepad .env
  exit /b 0
)
if not exist "node_modules" call npm install --no-fund --no-audit
start "" http://localhost:8787
call npm start
