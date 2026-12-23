@echo off
setlocal
cd /d "%~dp0.."
set "CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" (
  echo .NET Framework csc.exe not found.
  exit /b 1
)
"%CSC%" /nologo /target:winexe /optimize+ /out:"gkbs-server.exe" ^
  /r:System.Web.Extensions.dll /r:System.Windows.Forms.dll ^
  "tools\GkbsServer.cs"
if errorlevel 1 exit /b 1
echo Built gkbs-server.exe
endlocal
