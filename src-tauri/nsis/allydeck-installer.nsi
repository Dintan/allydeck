!include "MUI2.nsh"

Unicode True
Name "AllyDeck 2.0.0"
OutFile "..\..\release\AllyDeck_2.0.0_x64-setup.exe"
InstallDir "$LOCALAPPDATA\AllyDeck"
InstallDirRegKey HKCU "Software\AllyDeck" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma

!define MUI_ICON "..\icons\icon.ico"
!define MUI_UNICON "..\icons\icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\AllyDeck.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch AllyDeck"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Section "AllyDeck" SecMain
  SectionIn RO

  ; Terminate any running instance before replacing binary
  nsExec::ExecToLog 'taskkill /F /IM AllyDeck.exe'

  SetOutPath "$INSTDIR"
  File "..\..\target\release\AllyDeck.exe"
  File "..\..\fse-identity\AppxManifest.xml"
  File "..\..\fse-identity\CustomCapability.SCCD"
  File "..\..\fse-identity\resources.pri"

  SetOutPath "$INSTDIR\Assets"
  File "..\..\fse-identity\Assets\Square150x150Logo.png"
  File "..\..\fse-identity\Assets\Square44x44Logo.png"
  File "..\..\fse-identity\Assets\StoreLogo.png"

  SetOutPath "$INSTDIR\fse-identity"
  File "..\..\fse-identity\manage-fse.ps1"

  ; Shortcuts
  CreateShortCut "$DESKTOP\AllyDeck.lnk" "$INSTDIR\AllyDeck.exe" "" "$INSTDIR\AllyDeck.exe" 0
  CreateDirectory "$SMPROGRAMS\AllyDeck"
  CreateShortCut "$SMPROGRAMS\AllyDeck\AllyDeck.lnk" "$INSTDIR\AllyDeck.exe" "" "$INSTDIR\AllyDeck.exe" 0
  CreateShortCut "$SMPROGRAMS\AllyDeck\Uninstall AllyDeck.lnk" "$INSTDIR\Uninstall.exe"

  ; Uninstall registry & binary
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\AllyDeck" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AllyDeck" "DisplayName" "AllyDeck"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AllyDeck" "DisplayVersion" "2.0.0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AllyDeck" "Publisher" "Antigravity"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AllyDeck" "DisplayIcon" "$INSTDIR\AllyDeck.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AllyDeck" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AllyDeck" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AllyDeck" "NoRepair" 1

  ; Register Windows 11 FSE Home Shell identity
  nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "$INSTDIR\fse-identity\manage-fse.ps1" -Action register -InstallDir "$INSTDIR"'
SectionEnd

Section "Uninstall"
  nsExec::ExecToLog 'taskkill /F /IM AllyDeck.exe'
  nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "Get-AppxPackage -Name Antigravity.AllyDeck -ErrorAction SilentlyContinue | Remove-AppxPackage -ErrorAction SilentlyContinue"'

  Delete "$DESKTOP\AllyDeck.lnk"
  RMDir /r "$SMPROGRAMS\AllyDeck"
  RMDir /r "$INSTDIR\Assets"
  RMDir /r "$INSTDIR\fse-identity"
  Delete "$INSTDIR\AllyDeck.exe"
  Delete "$INSTDIR\AppxManifest.xml"
  Delete "$INSTDIR\CustomCapability.SCCD"
  Delete "$INSTDIR\resources.pri"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"

  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\AllyDeck"
  DeleteRegKey HKCU "Software\AllyDeck"
SectionEnd
