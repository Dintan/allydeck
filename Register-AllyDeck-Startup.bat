@echo off
:: AllyDeck - One-Click Permanent Elevated Startup Task Registrar
:: Automatically requests Administrator privileges if not elevated

setlocal EnableDelayedExpansion

:: Check for Administrator privileges
net session >nul 2>&1
if %errorLevel% neq 0 (
    echo [AllyDeck] Requesting Administrator Privileges...
    powershell -Command "Start-Process '%~f0' -Verb RunAs"
    exit /b
)

echo =======================================================
echo   AllyDeck - Permanent Elevated Startup Task Registrar
echo =======================================================
echo.
echo Registering elevated startup task in Windows Task Scheduler...

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
    "$exe = Join-Path $env:LOCALAPPDATA 'Programs\allydeck\AllyDeck.exe';" ^
    "if (-not (Test-Path $exe)) { Write-Host '[WARNING] AllyDeck.exe not found at standard path: ' $exe -ForegroundColor Yellow; }" ^
    "$action = New-ScheduledTaskAction -Execute $exe;" ^
    "$trigger = New-ScheduledTaskTrigger -AtLogOn;" ^
    "$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Highest;" ^
    "$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit 0;" ^
    "Register-ScheduledTask -TaskName 'AllyDeck' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null;" ^
    "Write-Host '[SUCCESS] Permanent Elevated Startup Task Registered Successfully!' -ForegroundColor Green;"

echo.
echo =======================================================
echo   Done! AllyDeck will now launch elevated with 0 UAC popups.
echo =======================================================
echo.
pause
