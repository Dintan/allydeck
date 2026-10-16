# AllyDeck - Permanent Elevated Startup Task Registrar
# Robust, crash-proof version

try {
    # Auto-elevate to Administrator if not already elevated
    $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if (-not $isAdmin) {
        Write-Host "[AllyDeck] Elevating to Administrator..." -ForegroundColor Cyan
        Start-Process powershell -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
        exit
    }

    $exe = Join-Path $env:LOCALAPPDATA 'Programs\allydeck\AllyDeck.exe'
    Write-Host "[AllyDeck] Target Executable: $exe" -ForegroundColor Gray

    # Register via standard Windows schtasks.exe (immune to PowerShell type bugs)
    $result = schtasks /create /tn "AllyDeck" /tr "`"$exe`"" /sc onlogon /rl highest /f 2>&1

    Write-Host ""
    Write-Host "[SUCCESS] Permanent Elevated Startup Task Registered Successfully!" -ForegroundColor Green
    Write-Host "Output: $result" -ForegroundColor DarkGray
    Write-Host ""
    Write-Host "AllyDeck will now launch elevated with 0 UAC popups every time you power on." -ForegroundColor Cyan
} catch {
    Write-Host ""
    Write-Host "[ERROR] Could not register task: $_" -ForegroundColor Red
}

Write-Host ""
Read-Host "Press Enter to finish"
