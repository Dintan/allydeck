$ErrorActionPreference = "Stop"

$sdkBin = "C:\Program Files (x86)\Windows Kits\10\bin\10.0.26100.0\x64"
if (-not (Test-Path $sdkBin)) {
    $found = Get-ChildItem -Path "C:\Program Files (x86)\Windows Kits\10\bin" -Recurse -Filter "makeappx.exe" -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -like "*\x64\makeappx.exe" } |
        Select-Object -First 1
    if ($found) {
        $sdkBin = Split-Path $found.FullName -Parent
    }
}

$makeAppx = Join-Path $sdkBin "makeappx.exe"
$makePri  = Join-Path $sdkBin "makepri.exe"
$signTool = Join-Path $sdkBin "signtool.exe"

$rootDir = Split-Path $PSScriptRoot -Parent
$outDir = Join-Path $rootDir "fse-identity"
$stageDir = Join-Path $outDir "stage"
$assetsDir = Join-Path $stageDir "Assets"

if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force }
New-Item -ItemType Directory -Path $assetsDir -Force | Out-Null

# 1. Create clean PNG logos required by AppxManifest VisualElements
Add-Type -AssemblyName System.Drawing
function New-LogoPng([string]$filePath, [int]$size) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.Clear([System.Drawing.Color]::FromArgb(255, 12, 14, 20))
    $brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 225, 29, 72))
    $pad = [int]($size * 0.22)
    $g.FillEllipse($brush, $pad, $pad, $size - ($pad * 2), $size - ($pad * 2))
    $g.Dispose()
    $bmp.Save($filePath, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
}

New-LogoPng (Join-Path $assetsDir "StoreLogo.png") 50
New-LogoPng (Join-Path $assetsDir "Square150x150Logo.png") 150
New-LogoPng (Join-Path $assetsDir "Square44x44Logo.png") 44

$publisherCn = "Antigravity-AllyDeck"
$identityName = "Antigravity.AllyDeck"
$pkgVersion = "1.16.18.0"

# 2. Write CustomCapability.SCCD (Required by Windows 11 to authorize Microsoft.appCategory.gamingHome_8wekyb3d8bbwe)
$sccdXml = @"
<?xml version="1.0" encoding="utf-8"?>
<CustomCapabilityDescriptor xmlns="http://schemas.microsoft.com/appx/2018/sccd" xmlns:s="http://schemas.microsoft.com/appx/2018/sccd">
  <CustomCapabilities>
    <CustomCapability Name="Microsoft.appCategory.gamingHome_8wekyb3d8bbwe" />
  </CustomCapabilities>
  <AuthorizedEntities AllowAny="true"/>
  <Catalog>FFFF</Catalog>
</CustomCapabilityDescriptor>
"@
[System.IO.File]::WriteAllText((Join-Path $stageDir "CustomCapability.SCCD"), $sccdXml, (New-Object System.Text.UTF8Encoding($false)))

# 3. Write Sparse Identity AppxManifest.xml with windows.gamingApp + gamingHome capability
$manifestXml = @"
<?xml version="1.0" encoding="utf-8"?>
<Package
  xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
  xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
  xmlns:uap2="http://schemas.microsoft.com/appx/manifest/uap/windows10/2"
  xmlns:uap3="http://schemas.microsoft.com/appx/manifest/uap/windows10/3"
  xmlns:uap4="http://schemas.microsoft.com/appx/manifest/uap/windows10/4"
  xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
  xmlns:uap5="http://schemas.microsoft.com/appx/manifest/uap/windows10/5"
  xmlns:uap10="http://schemas.microsoft.com/appx/manifest/uap/windows10/10"
  xmlns:uap18="http://schemas.microsoft.com/appx/manifest/uap/windows10/18"
  xmlns:desktop="http://schemas.microsoft.com/appx/manifest/desktop/windows10"
  xmlns:desktop6="http://schemas.microsoft.com/appx/manifest/desktop/windows10/6"
  IgnorableNamespaces="uap uap3 uap4 rescap uap10 uap18 desktop desktop6">

  <Identity
    Name="$identityName"
    Publisher="CN=$publisherCn"
    Version="$pkgVersion"
    ProcessorArchitecture="x64" />

  <Properties>
    <DisplayName>AllyDeck</DisplayName>
    <PublisherDisplayName>Antigravity</PublisherDisplayName>
    <Logo>Assets\StoreLogo.png</Logo>
    <uap10:AllowExternalContent>true</uap10:AllowExternalContent>
    <desktop6:RegistryWriteVirtualization>disabled</desktop6:RegistryWriteVirtualization>
  </Properties>

  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.26100.0" MaxVersionTested="10.0.26200.7653" />
  </Dependencies>

  <Resources>
    <Resource Language="en-US"/>
  </Resources>

  <Applications>
    <Application Id="App" Executable="AllyDeck.exe" EntryPoint="Windows.FullTrustApplication" uap18:RuntimeBehavior="win32App">
      <uap:VisualElements
        DisplayName="AllyDeck"
        Description="AllyDeck Handheld Console OS Shell"
        BackgroundColor="transparent"
        Square150x150Logo="Assets\Square150x150Logo.png"
        Square44x44Logo="Assets\Square44x44Logo.png" />
      <Extensions>
        <uap3:Extension Category="windows.appExtension">
          <uap3:AppExtension Name="windows.gamingApp" Id="App" DisplayName="AllyDeck" Description="AllyDeck Handheld Console OS Shell" PublicFolder="Public" />
        </uap3:Extension>
        <uap:Extension Category="windows.protocol">
          <uap:Protocol Name="allydeck">
            <uap:DisplayName>AllyDeck Console Protocol</uap:DisplayName>
          </uap:Protocol>
        </uap:Extension>
      </Extensions>
    </Application>
  </Applications>

  <Capabilities>
    <rescap:Capability Name="runFullTrust" />
    <rescap:Capability Name="unvirtualizedResources"/>
    <uap4:CustomCapability Name="Microsoft.appCategory.gamingHome_8wekyb3d8bbwe" />
  </Capabilities>
</Package>
"@

[System.IO.File]::WriteAllText((Join-Path $stageDir "AppxManifest.xml"), $manifestXml, (New-Object System.Text.UTF8Encoding($false)))

# 4. Generate resources.pri if makepri.exe is available
if (Test-Path $makePri) {
    Push-Location $stageDir
    & $makePri createconfig /cf priconfig.xml /dq en-US /o | Out-Null
    & $makePri new /pr $stageDir /cf (Join-Path $stageDir "priconfig.xml") /o | Out-Null
    Remove-Item (Join-Path $stageDir "priconfig.xml") -Force -ErrorAction SilentlyContinue
    Pop-Location
}

# 5. Pack Sparse Identity .appx with /nv (no validation required for external executable)
$appxPath = Join-Path $outDir "AllyDeck.identity.appx"
if (Test-Path $appxPath) { Remove-Item $appxPath -Force }
& $makeAppx pack /overwrite /nv /d $stageDir /p $appxPath | Out-Null

# 6. Ensure code-signing certificate exists in CurrentUser\My and sign the .appx
$cert = Get-ChildItem Cert:\CurrentUser\My |
    Where-Object { $_.Subject -eq "CN=$publisherCn" -and $_.HasPrivateKey } |
    Sort-Object NotAfter -Descending |
    Select-Object -First 1

if (-not $cert) {
    $cert = New-SelfSignedCertificate `
        -Type CodeSigningCert `
        -Subject "CN=$publisherCn" `
        -FriendlyName "AllyDeck FSE Home Identity Signing" `
        -CertStoreLocation "Cert:\CurrentUser\My" `
        -KeyAlgorithm RSA `
        -KeyLength 2048 `
        -HashAlgorithm SHA256 `
        -KeyExportPolicy Exportable `
        -KeyUsage DigitalSignature `
        -NotAfter (Get-Date).AddYears(10)
}

$cerPath = Join-Path $outDir "AllyDeck.cer"
Export-Certificate -Cert $cert -FilePath $cerPath -Force | Out-Null

& $signTool sign /sha1 $cert.Thumbprint /fd SHA256 $appxPath | Out-Null

# 7. Compute exact Windows PublisherId (Crockford Base32 of SHA256("CN=Antigravity-AllyDeck" in UTF-16LE))
$pubBytes = [System.Text.Encoding]::Unicode.GetBytes("CN=$publisherCn")
$sha = [System.Security.Cryptography.SHA256]::Create().ComputeHash($pubBytes)
$alphabet = "0123456789abcdefghjkmnpqrstvwxyz"
$bits = 0
$bitsCount = 0
$pubIdChars = New-Object System.Text.StringBuilder
for ($i = 0; $i -lt 8; $i++) {
    $bits = ($bits -shl 8) -bor $sha[$i]
    $bitsCount += 8
    while ($bitsCount -ge 5) {
        $bitsCount -= 5
        $idx = ($bits -shr $bitsCount) -band 0x1F
        [void]$pubIdChars.Append($alphabet[$idx])
    }
}
if ($bitsCount -gt 0) {
    $idx = ($bits -shl (5 - $bitsCount)) -band 0x1F
    [void]$pubIdChars.Append($alphabet[$idx])
}
$publisherId = $pubIdChars.ToString().Substring(0, 13)
$pfn = "${identityName}_${publisherId}"
$aumid = "${pfn}!App"

$meta = @{
    identityName = $identityName
    publisher = "CN=$publisherCn"
    publisherId = $publisherId
    packageFamilyName = $pfn
    appUserModelId = $aumid
    version = $pkgVersion
}
$meta | ConvertTo-Json | Set-Content -Path (Join-Path $outDir "fse-meta.json") -Encoding UTF8

Remove-Item $stageDir -Recurse -Force -ErrorAction SilentlyContinue
Write-Output "Built Sparse Identity Package (with CustomCapability.SCCD): $appxPath"
Write-Output "AUMID: $aumid"
