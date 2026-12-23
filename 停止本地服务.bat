@echo off
rem Stop the local GKBS server. No learning data is deleted.
taskkill /IM gkbs-server.exe /F >nul 2>&1
if errorlevel 1 (
  echo No local GKBS service is running.
) else (
  echo Local GKBS service stopped. Your progress file was not deleted.
)
timeout /t 2 >nul
