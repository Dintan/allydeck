param(
    [Parameter(Mandatory=$true)]
    [ValidateSet("register", "unregister", "enter-fse", "exit-fse")]
    [string]$Action,

    [Parameter(Mandatory=$false)]
    [string]$InstallDir = ""
)

$ErrorActionPreference = "Continue"

$here = $PSScriptRoot
$appxPath = Join-Path $here "AllyDeck.identity.appx"
$cerPath  = Join-Path $here "AllyDeck.cer"
$aumid    = "Antigravity.AllyDeck_6fh2s4ghfgx4g!App"
$pkgName  = "Antigravity.AllyDeck"

if ([string]::IsNullOrWhiteSpace($InstallDir)) {
    # Default to parent directory of resources/app.asar.unpacked or LocalAppData\Programs\allydeck
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA "Programs\allydeck"),
        (Split-Path (Split-Path $here -Parent) -Parent),
        (Split-Path $here -Parent)
    )
    foreach ($c in $candidates) {
        if ($c -and (Test-Path (Join-Path $c "AllyDeck.exe"))) {
            $InstallDir = $c
            break
        }
    }
}

function Ensure-AdminAndRun([string]$act, [string]$dir) {
    $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if (-not $isAdmin) {
        $argList = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`" -Action $act -InstallDir `"$dir`""
        $p = Start-Process powershell -ArgumentList $argList -Verb RunAs -PassThru -Wait
        exit $p.ExitCode
    }
}

switch ($Action) {
    "register" {
        Ensure-AdminAndRun "register" $InstallDir

        # 1. Clean up any legacy Winlogon\Shell replacement so Windows 11 FSE works natively
        Remove-ItemProperty -Path "HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Winlogon" -Name "Shell" -ErrorAction SilentlyContinue

        # 2. Ensure Windows 11 Gaming Handheld DeviceForm (46 / 0x2E) is enabled
        $oemKey = "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\OEM"
        if (-not (Test-Path $oemKey)) { New-Item -Path $oemKey -Force | Out-Null }
        $curForm = (Get-ItemProperty -Path $oemKey -Name "DeviceForm" -ErrorAction SilentlyContinue).DeviceForm
        if ($curForm -ne 46) {
            if ($null -ne $curForm) {
                Set-ItemProperty -Path $oemKey -Name "DeviceForm_AllyDeckBackup" -Value $curForm -Type DWord -Force
            }
            Set-ItemProperty -Path $oemKey -Name "DeviceForm" -Value 46 -Type DWord -Force
        }

        # 3. Enable AppModelUnlock for Sparse Package + CustomCapability.SCCD registration
        $unlockKey = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock"
        if (-not (Test-Path $unlockKey)) { New-Item -Path $unlockKey -Force | Out-Null }
        Set-ItemProperty -Path $unlockKey -Name "AllowDevelopmentWithoutDevLicense" -Value 1 -Type DWord -Force
        Set-ItemProperty -Path $unlockKey -Name "AllowAllTrustedApps" -Value 1 -Type DWord -Force

        # 4. Trust AllyDeck signing certificate in LocalMachine\TrustedPeople & Root
        if (Test-Path $cerPath) {
            Import-Certificate -FilePath $cerPath -CertStoreLocation "Cert:\LocalMachine\TrustedPeople" -ErrorAction SilentlyContinue | Out-Null
            Import-Certificate -FilePath $cerPath -CertStoreLocation "Cert:\LocalMachine\Root" -ErrorAction SilentlyContinue | Out-Null
        }

        # 5. Remove any previous version of Antigravity.AllyDeck identity package
        Get-AppxPackage -Name $pkgName -ErrorAction SilentlyContinue | Remove-AppxPackage -ErrorAction SilentlyContinue

        # 6. Register Sparse Identity Package pointing directly to AllyDeck's install directory
        if ((Test-Path $appxPath) -and (Test-Path $InstallDir)) {
            try {
                Add-AppxPackage -Path $appxPath -ExternalLocation $InstallDir -ErrorAction Stop
            } catch {
                # WinRT PackageManager fallback with ForceUpdateFromAnyVersion
                try {
                    [Windows.Management.Deployment.PackageManager,Windows.Management.Deployment,ContentType=WindowsRuntime] | Out-Null
                    $pm = New-Object Windows.Management.Deployment.PackageManager
                    $opts = New-Object Windows.Management.Deployment.AddPackageOptions
                    $opts.ExternalLocationUri = New-Object System.Uri($InstallDir)
                    $opts.ForceUpdateFromAnyVersion = $true
                    $opts.DeveloperMode = $true
                    $op = $pm.AddPackageByUriAsync((New-Object System.Uri($appxPath)), $opts)
                    while ($op.Status -eq [Windows.Foundation.AsyncStatus]::Started) { Start-Sleep -Milliseconds 100 }
                } catch {}
            }
        }

        # 7. Set AllyDeck as the active Windows 11 FSE GamingHomeApp + StartupToGamingHome
        $gamingKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\GamingConfiguration"
        if (-not (Test-Path $gamingKey)) { New-Item -Path $gamingKey -Force | Out-Null }
        Set-ItemProperty -Path $gamingKey -Name "GamingHomeApp" -Value $aumid -Type String -Force
        Set-ItemProperty -Path $gamingKey -Name "StartupToGamingHome" -Value 1 -Type DWord -Force

        $dialogKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\GamingConfiguration\SystemDialogResults"
        if (-not (Test-Path $dialogKey)) { New-Item -Path $dialogKey -Force | Out-Null }
        Set-ItemProperty -Path $dialogKey -Name "EnterGamingPostureConfirmation" -Value 2 -Type DWord -Force
        Set-ItemProperty -Path $dialogKey -Name "EnterGamingPostureConfirmation_Config" -Value 2 -Type DWord -Force

        Write-Output "FSE_REGISTERED_OK"
    }

    "unregister" {
        Remove-ItemProperty -Path "HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Winlogon" -Name "Shell" -ErrorAction SilentlyContinue
        $gamingKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\GamingConfiguration"
        if (Test-Path $gamingKey) {
            Set-ItemProperty -Path $gamingKey -Name "StartupToGamingHome" -Value 0 -Type DWord -Force -ErrorAction SilentlyContinue
            Set-ItemProperty -Path $gamingKey -Name "GamingHomeApp" -Value "Microsoft.GamingApp_8wekyb3d8bbwe!Microsoft.Xbox.App" -Type String -Force -ErrorAction SilentlyContinue
        }
        Get-AppxPackage -Name $pkgName -ErrorAction SilentlyContinue | Remove-AppxPackage -ErrorAction SilentlyContinue
        Write-Output "FSE_UNREGISTERED_OK"
    }
}
