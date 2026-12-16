; Windows-Installer für „4 Gundis 1 Scheeberg“
Unicode true
SetCompressor /SOLID lzma
!include "MUI2.nsh"

!ifndef VERSION
  !define VERSION "0.0.0"
!endif
!define APPNAME "4 Gundis 1 Scheeberg"
!define EXE "scheeberg.exe"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Scheeberg"

Name "${APPNAME}"
OutFile "..\release\Scheeberg-${VERSION}-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Scheeberg"
InstallDirRegKey HKCU "Software\Scheeberg" "InstallDir"
RequestExecutionLevel user
BrandingText "${APPNAME} ${VERSION}"

!define MUI_ICON "..\build\icon.ico"
!define MUI_UNICON "..\build\icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Willkommen bei ${APPNAME}"
!define MUI_WELCOMEPAGE_TEXT "Dieser Assistent installiert ${APPNAME} ${VERSION} auf deinem PC.$\r$\n$\r$\nZusammen mit bis zu drei Freunden schmelzt ihr einen riesigen Eisberg – und findet heraus, was darin steckt.$\r$\n$\r$\nKlicke auf Weiter."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "${APPNAME} jetzt starten"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "German"

Section "Spiel" SecMain
  ; laufendes Spiel vorher beenden (sonst sind Dateien gesperrt)
  nsExec::Exec 'taskkill /F /IM ${EXE}'
  Sleep 500
  SetOutPath "$INSTDIR"
  File /r "..\release\win-unpacked\*.*"
  WriteUninstaller "$INSTDIR\Deinstallieren.exe"

  CreateShortCut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  CreateDirectory "$SMPROGRAMS\${APPNAME}"
  CreateShortCut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  CreateShortCut "$SMPROGRAMS\${APPNAME}\Deinstallieren.lnk" "$INSTDIR\Deinstallieren.exe"

  WriteRegStr HKCU "Software\Scheeberg" "InstallDir" "$INSTDIR"
  ; Einladungslinks scheeberg://join/CODE
  WriteRegStr HKCU "Software\Classes\scheeberg" "" "URL:Scheeberg-Einladung"
  WriteRegStr HKCU "Software\Classes\scheeberg" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\scheeberg\DefaultIcon" "" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "Software\Classes\scheeberg\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  ; Eintrag in „Apps & Features“
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "Gundis"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Deinstallieren.exe"'
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM ${EXE}'
  Sleep 500
  ; Spielstände (im Benutzerordner %APPDATA%) bleiben erhalten
  RMDir /r "$INSTDIR"
  Delete "$DESKTOP\${APPNAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APPNAME}"
  DeleteRegKey HKCU "Software\Classes\scheeberg"
  DeleteRegKey HKCU "${UNINSTKEY}"
  DeleteRegKey HKCU "Software\Scheeberg"
SectionEnd
