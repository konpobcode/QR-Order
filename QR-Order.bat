@echo off
rem QR Order - double-click this file to open the shop program
chcp 65001 >nul
title QR Order
cd /d "%~dp0"
if not defined OPEN_BROWSER set OPEN_BROWSER=1
if exist "runtime\bun.exe" (
  "runtime\bun.exe" src\server\main.ts
) else (
  bun src\server\main.ts
)
echo.
echo QR Order stopped. Press any key to close this window.
pause >nul
