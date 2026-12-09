param(
    [Parameter(Mandatory=$true)]
    [ValidateSet("register", "unregister")]
    [string]$Action,

    [Parameter(Mandatory=$false)]
    [string]$InstallDir = ""
)

$ErrorActionPreference = "Continue"

$here = $PSScriptRoot
$aumid   = "Antigravity.AllyDeck_by4wjhxmygwn4!App"
$pkgName = "Antigravity.AllyDeck"

if ([string]::IsNullOrWhiteSpace($InstallDir)) {
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA "AllyDeck"),
        (Join-Path $env:LOCALAPPDATA "Programs\allydeck"),
        (Split-Path (Split-Path (Split-Path $here -Parent) -Parent) -Parent),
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

switch ($Action) {
    "register" {
        if ([string]::IsNullOrWhiteSpace($InstallDir) -or -not (Test-Path $InstallDir)) {
            Write-Error "Could not locate AllyDeck installation directory."
            exit 1
        }

        # 1. Copy AppxManifest.xml, CustomCapability.SCCD, resources.pri, and Assets into InstallDir next to AllyDeck.exe
        foreach ($file in @("AppxManifest.xml", "CustomCapability.SCCD", "resources.pri")) {
            $src = Join-Path $here $file
            $dst = Join-Path $InstallDir $file
            if ((Test-Path $src) -and ($src -ne $dst)) {
                Copy-Item -Path $src -Destination $dst -Force -ErrorAction SilentlyContinue
            }
        }
        $srcAssets = Join-Path $here "Assets"
        $dstAssets = Join-Path $InstallDir "Assets"
        if ((Test-Path $srcAssets) -and ($srcAssets -ne $dstAssets)) {
            Copy-Item -Path $srcAssets -Destination $dstAssets -Recurse -Force -ErrorAction SilentlyContinue
        }

        # 2. Check if HKLM DeveloperMode (AllowDevelopmentWithoutDevLicense=1) and Handheld DeviceForm (46) are set
        $devMode = (Get-ItemProperty -Path "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock" -Name "AllowDevelopmentWithoutDevLicense" -ErrorAction SilentlyContinue).AllowDevelopmentWithoutDevLicense
        $devForm = (Get-ItemProperty -Path "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\OEM" -Name "DeviceForm" -ErrorAction SilentlyContinue).DeviceForm

        if ($devMode -ne 1 -or $devForm -ne 46) {
            $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
            $elevCmd = 'reg add "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock" /v AllowDevelopmentWithoutDevLicense /t REG_DWORD /d 1 /f & reg add "HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock" /v AllowAllTrustedApps /t REG_DWORD /d 1 /f & reg add "HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\OEM" /v DeviceForm /t REG_DWORD /d 46 /f'
            if ($isAdmin) {
                cmd.exe /c $elevCmd | Out-Null
            } else {
                try {
                    Start-Process "cmd.exe" -ArgumentList "/c $elevCmd" -Verb RunAs -Wait -ErrorAction SilentlyContinue
                } catch {}
            }
        }

        # 3. Clean up any legacy Winlogon\Shell override
        Remove-ItemProperty -Path "HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Winlogon" -Name "Shell" -ErrorAction SilentlyContinue

        # 4. Register loose AppxManifest.xml directly in the current user session
        $manifestPath = Join-Path $InstallDir "AppxManifest.xml"
        if (-not (Test-Path $manifestPath)) {
            Write-Error "AppxManifest.xml not found at $manifestPath"
            exit 1
        }

        try {
            Add-AppxPackage -Register $manifestPath -ForceApplicationShutdown:$false -ErrorAction Stop
        } catch {
            try {
                [Windows.Management.Deployment.PackageManager,Windows.Management.Deployment,ContentType=WindowsRuntime] | Out-Null
                $pm = New-Object Windows.Management.Deployment.PackageManager
                $opts = New-Object Windows.Management.Deployment.RegisterPackageOptions
                $opts.DeveloperMode = $true
                $opts.ForceUpdateFromAnyVersion = $true
                $op = $pm.RegisterPackageByUriAsync((New-Object System.Uri($manifestPath)), $opts)
                while ($op.Status -eq 0) { Start-Sleep -Milliseconds 50 }
            } catch {}
        }

        $installedPkg = Get-AppxPackage -Name $pkgName -ErrorAction SilentlyContinue
        if (-not $installedPkg) {
            Write-Error "Windows failed to register Antigravity.AllyDeck. Ensure Developer Mode is enabled in Windows Settings -> System -> For developers."
            exit 1
        }

        $actualAumid = "$($installedPkg.PackageFamilyName)!App"

        # 5. Set AllyDeck as the active Windows 11 FSE GamingHomeApp + StartupToGamingHome
        $gamingKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\GamingConfiguration"
        if (-not (Test-Path $gamingKey)) { New-Item -Path $gamingKey -Force | Out-Null }
        Set-ItemProperty -Path $gamingKey -Name "GamingHomeApp" -Value $actualAumid -Type String -Force
        Set-ItemProperty -Path $gamingKey -Name "StartupToGamingHome" -Value 1 -Type DWord -Force

        $dialogKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\GamingConfiguration\SystemDialogResults"
        if (-not (Test-Path $dialogKey)) { New-Item -Path $dialogKey -Force | Out-Null }
        Set-ItemProperty -Path $dialogKey -Name "EnterGamingPostureConfirmation" -Value 2 -Type DWord -Force
        Set-ItemProperty -Path $dialogKey -Name "EnterGamingPostureConfirmation_Config" -Value 2 -Type DWord -Force

        Write-Output "FSE_REGISTERED_OK:$actualAumid"
        exit 0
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
        exit 0
    }
}
