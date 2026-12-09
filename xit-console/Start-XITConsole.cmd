@echo off
title XIT Console App
REM Double-click this file to start XIT Console App. The real work is in Start-XITConsole.ps1.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-XITConsole.ps1"
if errorlevel 1 (
  echo.
  echo Press any key to close this window.
  pause >nul
)
