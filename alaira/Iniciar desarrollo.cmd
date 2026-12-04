@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Iniciar Harness.ps1" -Desarrollo
if errorlevel 1 pause
