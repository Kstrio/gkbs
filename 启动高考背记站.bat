@echo off
rem 高考背记站 local launcher
cd /d "%~dp0"
if not exist "gkbs-server.exe" (
  echo gkbs-server.exe not found. Please keep this file in the gkbs folder.
  pause
  exit /b 1
)
start "" "gkbs-server.exe"
exit /b 0
