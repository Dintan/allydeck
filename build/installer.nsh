!macro customInstall
  nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "$INSTDIR\resources\app.asar.unpacked\fse-identity\manage-fse.ps1" -Action register -InstallDir "$INSTDIR"'
!macroend

!macro customUnInstall
  nsExec::ExecToLog 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "Get-AppxPackage -Name Antigravity.AllyDeck -ErrorAction SilentlyContinue | Remove-AppxPackage -ErrorAction SilentlyContinue"'
!macroend
