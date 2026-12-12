@echo off
rem QR Order - makes the program start by itself when this PC is turned on (run once)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$w = New-Object -ComObject WScript.Shell; $s = $w.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) 'QR-Order.lnk')); $s.TargetPath = (Join-Path (Get-Location) 'QR-Order.bat'); $s.WorkingDirectory = (Get-Location).Path; $s.WindowStyle = 7; $s.Save()"
if errorlevel 1 (
  echo FAILED. QR Order will NOT start by itself.
) else (
  echo OK. QR Order will now start by itself every time this PC is turned on.
  echo To undo: double-click QR-Order-autostart-off.bat
)
echo.
pause
