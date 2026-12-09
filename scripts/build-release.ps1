param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^\d+\.\d+\.\d+$')]
    [string]$Version
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
function Write-Utf8NoBom([string]$relPath, [string]$content) {
    $full = Join-Path $root $relPath
    [System.IO.File]::WriteAllText($full, $content, $utf8NoBom)
}

try {
    Write-Host "=== Stamping AllyDeck v$Version across all manifests ===" -ForegroundColor Cyan

    # 1. src/version.ts
    Write-Utf8NoBom "src\version.ts" "export const APP_VERSION = '$Version';`n"

    # 2. package.json
    $pkg = (Get-Content "package.json" -Raw).TrimStart([char]0xFEFF)
    $pkg = $pkg -replace '"version":\s*"[^"]+"', "`"version`": `"$Version`""
    Write-Utf8NoBom "package.json" $pkg

    # 3. crates/allydeck-core/Cargo.toml & src-tauri/Cargo.toml
    foreach ($toml in @("crates\allydeck-core\Cargo.toml", "src-tauri\Cargo.toml")) {
        $c = (Get-Content $toml -Raw).TrimStart([char]0xFEFF)
        $c = [regex]::Replace($c, '(?m)^version\s*=\s*"[^"]+"', "version = `"$Version`"", 1)
        Write-Utf8NoBom $toml $c
    }

    # 4. src-tauri/tauri.conf.json
    $tconf = (Get-Content "src-tauri\tauri.conf.json" -Raw).TrimStart([char]0xFEFF)
    $tconf = $tconf -replace '"version":\s*"[^"]+"', "`"version`": `"$Version`""
    Write-Utf8NoBom "src-tauri\tauri.conf.json" $tconf

    # 5. fse-identity/AppxManifest.xml & fse-meta.json
    $manifest = (Get-Content "fse-identity\AppxManifest.xml" -Raw).TrimStart([char]0xFEFF)
    $manifest = $manifest -replace 'Version="[^"]+"', "Version=`"$Version.0`""
    Write-Utf8NoBom "fse-identity\AppxManifest.xml" $manifest

    $fseMeta = (Get-Content "fse-identity\fse-meta.json" -Raw).TrimStart([char]0xFEFF)
    $fseMeta = $fseMeta -replace '"version":\s*"[^"]+"', "`"version`": `"$Version.0`""
    Write-Utf8NoBom "fse-identity\fse-meta.json" $fseMeta

    # 6. src-tauri/nsis/allydeck-installer.nsi
    $nsi = (Get-Content "src-tauri\nsis\allydeck-installer.nsi" -Raw).TrimStart([char]0xFEFF)
    $nsi = $nsi -replace 'Name "AllyDeck [^"]+"', "Name `"AllyDeck $Version`""
    $nsi = $nsi -replace 'OutFile "\.\.\\\.\.\\release\\AllyDeck_[^"]+_x64-setup\.exe"', "OutFile `"..\..\release\AllyDeck_${Version}_x64-setup.exe`""
    $nsi = $nsi -replace '"DisplayVersion" "[^"]+"', "`"DisplayVersion`" `"$Version`""
    Write-Utf8NoBom "src-tauri\nsis\allydeck-installer.nsi" $nsi

    Write-Host "=== Typechecking & Building Frontend ===" -ForegroundColor Cyan
    npx tsc --noEmit
    if ($LASTEXITCODE -ne 0) { throw "TypeScript check failed" }
    npx vite build
    if ($LASTEXITCODE -ne 0) { throw "Vite build failed" }

    Write-Host "=== Building Release AllyDeck.exe ===" -ForegroundColor Cyan
    $vcvars = "C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
    if (Test-Path $vcvars) {
        cmd /c "`"$vcvars`" && cargo build --release --bin AllyDeck"
    } else {
        cargo build --release --bin AllyDeck
    }
    if ($LASTEXITCODE -ne 0) { throw "Cargo release build failed" }

    Write-Host "=== Packaging NSIS Installer (v$Version) ===" -ForegroundColor Cyan
    New-Item -ItemType Directory -Path "release" -Force | Out-Null
    $makensis = Join-Path $env:LOCALAPPDATA "tauri\NSIS\makensis.exe"
    if (-not (Test-Path $makensis)) { throw "makensis.exe not found at $makensis" }
    & $makensis /V2 "src-tauri\nsis\allydeck-installer.nsi"
    if ($LASTEXITCODE -ne 0) { throw "NSIS build failed" }

    Get-Item "target\release\AllyDeck.exe", "release\AllyDeck_${Version}_x64-setup.exe" |
        Select-Object FullName, @{N='SizeMB';E={[math]::Round($_.Length/1MB,2)}} |
        Format-Table -AutoSize
}
finally {
    Pop-Location
}
