@echo off
rem QR Order - stops the program from starting by itself
powershell -NoProfile -ExecutionPolicy Bypass -Command "$f = Join-Path ([Environment]::GetFolderPath('Startup')) 'QR-Order.lnk'; if (Test-Path $f) { Remove-Item $f }"
echo OK. QR Order will no longer start by itself.
echo.
pause
