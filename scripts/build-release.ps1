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
    Write-Host "=== Stamping Pure-Rust AllyDeck v$Version across all manifests ===" -ForegroundColor Cyan

    # 1. Cargo.toml files
    foreach ($toml in @("crates\allydeck-core\Cargo.toml", "crates\allydeck-app\Cargo.toml")) {
        $c = (Get-Content $toml -Raw).TrimStart([char]0xFEFF)
        $c = [regex]::Replace($c, '(?m)^version\s*=\s*"[^"]+"', "version = `"$Version`"", 1)
        Write-Utf8NoBom $toml $c
    }

    # 2. crates/allydeck-app/src/state.rs APP_VERSION
    $st = (Get-Content "crates\allydeck-app\src\state.rs" -Raw).TrimStart([char]0xFEFF)
    $st = $st -replace 'pub const APP_VERSION: &str = "[^"]+";', "pub const APP_VERSION: &str = `"$Version`";"
    Write-Utf8NoBom "crates\allydeck-app\src\state.rs" $st

    # 3. fse-identity/AppxManifest.xml & fse-meta.json (ONLY update <Identity Version="..."/>)
    $manifest = (Get-Content "fse-identity\AppxManifest.xml" -Raw).TrimStart([char]0xFEFF)
    $manifest = [regex]::Replace($manifest, '(<Identity\b[^>]*?\bVersion=)"[^"]+"', "`${1}`"$Version.0`"")
    Write-Utf8NoBom "fse-identity\AppxManifest.xml" $manifest
    # Verify AppxManifest.xml parses cleanly as valid XML
    $null = [xml](Get-Content "fse-identity\AppxManifest.xml" -Raw)

    $fseMeta = (Get-Content "fse-identity\fse-meta.json" -Raw).TrimStart([char]0xFEFF)
    $fseMeta = $fseMeta -replace '"version":\s*"[^"]+"', "`"version`": `"$Version.0`""
    Write-Utf8NoBom "fse-identity\fse-meta.json" $fseMeta

    # 4. installer/allydeck-installer.nsi
    $nsi = (Get-Content "installer\allydeck-installer.nsi" -Raw).TrimStart([char]0xFEFF)
    $nsi = $nsi -replace 'Name "AllyDeck [^"]+"', "Name `"AllyDeck $Version`""
    $nsi = $nsi -replace 'OutFile "\.\.\\release\\AllyDeck_[^"]+_x64-setup\.exe"', "OutFile `"..\release\AllyDeck_${Version}_x64-setup.exe`""
    $nsi = $nsi -replace '"DisplayVersion" "[^"]+"', "`"DisplayVersion`" `"$Version`""
    Write-Utf8NoBom "installer\allydeck-installer.nsi" $nsi

    Write-Host "=== Building Pure-Rust Release AllyDeck.exe ===" -ForegroundColor Cyan
    $vcvars = "C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
    if (Test-Path $vcvars) {
        cmd /c "`"$vcvars`" && set `"CARGO_HTTP_CAINFO=%SSL_CERT_FILE%`" && set `"CARGO_HTTP_CHECK_REVOKE=false`" && cargo build --release --bin AllyDeck"
    } else {
        $env:CARGO_HTTP_CAINFO = $env:SSL_CERT_FILE
        $env:CARGO_HTTP_CHECK_REVOKE = "false"
        cargo build --release --bin AllyDeck
    }
    if ($LASTEXITCODE -ne 0) { throw "Cargo release build failed" }

    Write-Host "=== Packaging NSIS Installer (v$Version) ===" -ForegroundColor Cyan
    New-Item -ItemType Directory -Path "release" -Force | Out-Null
    $makensis = Join-Path $env:LOCALAPPDATA "tauri\NSIS\makensis.exe"
    if (-not (Test-Path $makensis)) { throw "makensis.exe not found at $makensis" }
    & $makensis /V2 "installer\allydeck-installer.nsi"
    if ($LASTEXITCODE -ne 0) { throw "NSIS build failed" }

    Get-Item "target\release\AllyDeck.exe", "release\AllyDeck_${Version}_x64-setup.exe" |
        Select-Object FullName, @{N='SizeMB';E={[math]::Round($_.Length/1MB,2)}} |
        Format-Table -AutoSize
}
finally {
    Pop-Location
}
