@echo off
setlocal
cd /d "%~dp0"

rem Stop only Node/Vite servers listening on RentBack's local ports.
rem start.cmd uses 5173 (dev); the production preview uses 4173.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ports = @(5173, 4173); $stopped = @(); Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $ports -contains $_.LocalPort } | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { $proc = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $_) -ErrorAction SilentlyContinue; if ($proc -and $proc.Name -eq 'node.exe' -and $proc.CommandLine -match 'vite') { Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue; $stopped += $proc.ProcessId; Write-Host ('Stopped RentBack node.exe PID ' + $proc.ProcessId) } }; if ($stopped.Count -eq 0) { Write-Host 'No running RentBack server found on ports 5173 or 4173.' } else { Write-Host ('Stopped ' + $stopped.Count + ' server process(es).') }"

echo.
pause
