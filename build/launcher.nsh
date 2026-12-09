!macro customInstall
  CreateShortCut "$DESKTOP\GPI ERCON GPS.lnk" "$INSTDIR\GPI-Updater.exe"
  CreateShortCut "$SMPROGRAMS\GPI ERCON GPS.lnk" "$INSTDIR\GPI-Updater.exe"
!macroend

!macro customUnInstall
  Delete "$DESKTOP\GPI ERCON GPS.lnk"
  Delete "$SMPROGRAMS\GPI ERCON GPS.lnk"
!macroend
