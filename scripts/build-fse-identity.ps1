$ErrorActionPreference = "Stop"

$sdkBin = "C:\Program Files (x86)\Windows Kits\10\bin\10.0.26100.0\x64"
if (-not (Test-Path $sdkBin)) {
    $found = Get-ChildItem -Path "C:\Program Files (x86)\Windows Kits\10\bin" -Recurse -Filter "makepri.exe" -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -like "*\x64\makepri.exe" } |
        Select-Object -First 1
    if ($found) {
        $sdkBin = Split-Path $found.FullName -Parent
    }
}

$makePri = Join-Path $sdkBin "makepri.exe"

$rootDir = Split-Path $PSScriptRoot -Parent
$outDir = Join-Path $rootDir "fse-identity"
$assetsDir = Join-Path $outDir "Assets"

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

$publisherCn = "DDCC7751-898D-4BC9-B80C-4AA73E5D5762"
$identityName = "Antigravity.AllyDeck"
$pkgVersion = "1.16.18.0"

# 2. Write CustomCapability.SCCD (Authorizes Microsoft.appCategory.gamingHome_8wekyb3d8bbwe in Developer Mode)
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
[System.IO.File]::WriteAllText((Join-Path $outDir "CustomCapability.SCCD"), $sccdXml, (New-Object System.Text.UTF8Encoding($false)))

# 3. Write AppxManifest.xml for direct in-place Add-AppxPackage -Register (no external location or cert required)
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

[System.IO.File]::WriteAllText((Join-Path $outDir "AppxManifest.xml"), $manifestXml, (New-Object System.Text.UTF8Encoding($false)))

# 4. Generate resources.pri inside fse-identity
if (Test-Path $makePri) {
    Push-Location $outDir
    & $makePri createconfig /cf priconfig.xml /dq en-US /o | Out-Null
    & $makePri new /pr $outDir /cf (Join-Path $outDir "priconfig.xml") /o | Out-Null
    Remove-Item (Join-Path $outDir "priconfig.xml") -Force -ErrorAction SilentlyContinue
    Pop-Location
}

$aumid = "Antigravity.AllyDeck_by4wjhxmygwn4!App"
$meta = @{
    identityName = $identityName
    publisher = "CN=$publisherCn"
    packageFamilyName = "Antigravity.AllyDeck_by4wjhxmygwn4"
    appUserModelId = $aumid
    version = $pkgVersion
}
$meta | ConvertTo-Json | Set-Content -Path (Join-Path $outDir "fse-meta.json") -Encoding UTF8

Remove-Item (Join-Path $outDir "AllyDeck.identity.appx") -Force -ErrorAction SilentlyContinue
Remove-Item (Join-Path $outDir "AllyDeck.cer") -Force -ErrorAction SilentlyContinue
Write-Output "Generated in-place AppxManifest.xml + CustomCapability.SCCD + resources.pri ($aumid)"
