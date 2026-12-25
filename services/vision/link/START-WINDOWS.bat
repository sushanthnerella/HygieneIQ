@echo off
title HygieneIQ camera link
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "setup-windows.ps1"
if errorlevel 1 ( pause & exit /b 1 )
:run
".venv\Scripts\python.exe" -m app.link
if errorlevel 4 goto again
if errorlevel 2 ( pause & exit /b )
if errorlevel 1 goto again
exit /b
:again
echo Stopped unexpectedly. Starting again in 10 seconds.
timeout /t 10 /nobreak >nul
goto run
