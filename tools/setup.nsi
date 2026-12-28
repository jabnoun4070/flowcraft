; The installer of FlowCraft. tools/installer.py calls it with VERSION, FROM, OUT, SIZE and ART.
Unicode true
!ifdef WIDE                                     ; the NSIS for Windows makes 32-bit installers only, which run on every Windows of 64 bits
Target amd64-unicode
!endif
SetCompressor /SOLID /FINAL lzma
SetCompressorDictSize 64
!include MUI2.nsh
!include LogicLib.nsh
!include x64.nsh

Name "FlowCraft"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\FlowCraft"
InstallDirRegKey HKCU "Software\FlowCraft" "Folder"
RequestExecutionLevel user
BrandingText "FlowCraft ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "FlowCraft"
VIAddVersionKey "FileDescription" "Installs FlowCraft"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Jihed Jabnoun, MIT licence"

!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\FlowCraft"
!define TYPE "Software\Classes\FlowCraft.Project"
!define START '"$INSTDIR\app\FlowCraft.pyw"'
!define MUI_ICON "${FROM}${SEP}flowcraft.ico"
!define MUI_UNICON "${FROM}${SEP}flowcraft.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "${ART}"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "${ART}"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "$(WTITLE)"
!define MUI_WELCOMEPAGE_TEXT "$(WTEXT)"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "${FROM}${SEP}LICENSE.txt"
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "$(FTITLE)"
!define MUI_FINISHPAGE_TEXT "$(FTEXT)"
!define MUI_FINISHPAGE_RUN "$INSTDIR\python\pythonw.exe"
!define MUI_FINISHPAGE_RUN_PARAMETERS "$\"$INSTDIR\app\FlowCraft.pyw$\""
!define MUI_FINISHPAGE_RUN_TEXT "$(FRUN)"
!define MUI_FINISHPAGE_SHOWREADME "https://github.com/jabnoun4070/papershelf"
!define MUI_FINISHPAGE_SHOWREADME_TEXT "$(FOTHER)"
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "French"

LangString WTITLE ${LANG_ENGLISH} "Install FlowCraft ${VERSION}"
LangString WTITLE ${LANG_FRENCH} "Installer FlowCraft ${VERSION}"
LangString WTEXT ${LANG_ENGLISH} "Diagrams, posters, app prototypes, database schemas and data, on your own computer.$\r$\n$\r$\nIt is installed for you only. Projects you already have are not touched, and an earlier FlowCraft is replaced.$\r$\n$\r$\nAn open FlowCraft is closed first. Your work is saved while you draw."
LangString WTEXT ${LANG_FRENCH} "Diagrammes, affiches, maquettes d'applications, schémas de bases et données, sur votre ordinateur.$\r$\n$\r$\nIl est installé pour vous seulement. Vos projets ne sont pas touchés, et un FlowCraft plus ancien est remplacé.$\r$\n$\r$\nUn FlowCraft ouvert est d'abord fermé. Votre travail est enregistré pendant que vous dessinez."
LangString FTITLE ${LANG_ENGLISH} "FlowCraft is ready"
LangString FTITLE ${LANG_FRENCH} "FlowCraft est prêt"
LangString FTEXT ${LANG_ENGLISH} "Its icon is on the desktop and in the Start menu. Your projects are kept in Documents\FlowCraft."
LangString FTEXT ${LANG_FRENCH} "Son icône est sur le bureau et dans le menu Démarrer. Vos projets sont gardés dans Documents\FlowCraft."
LangString FRUN ${LANG_ENGLISH} "Open FlowCraft"
LangString FRUN ${LANG_FRENCH} "Ouvrir FlowCraft"
LangString FOTHER ${LANG_ENGLISH} "Show me Papershelf, the free library that works with it"
LangString FOTHER ${LANG_FRENCH} "Me montrer Papershelf, la bibliothèque gratuite qui va avec"
LangString BUSY ${LANG_ENGLISH} "FlowCraft is still open. Close its windows, then press Retry."
LangString BUSY ${LANG_FRENCH} "FlowCraft est encore ouvert. Fermez ses fenêtres, puis cliquez sur Réessayer."
LangString MORE ${LANG_ENGLISH} "Also remove the settings and the model for pictures?$\r$\n$\r$\nYour projects stay in any case."
LangString MORE ${LANG_FRENCH} "Supprimer aussi les réglages et le modèle pour les images ?$\r$\n$\r$\nVos projets restent dans tous les cas."

; The files of a program that runs cannot be replaced.
!macro CLOSE UN
Function ${UN}CloseIt
  IfFileExists "$INSTDIR\python\pythonw.exe" 0 done
  ExecWait '"$INSTDIR\python\pythonw.exe" ${START} quit'
  again:
  StrCpy $1 0
  wait:
  ClearErrors
  Delete "$INSTDIR\python\python3.dll"
  IfErrors 0 done
  IntOp $1 $1 + 1
  Sleep 500
  IntCmp $1 40 0 wait 0
  IfSilent 0 +2
  Abort
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(BUSY)" IDRETRY again
  Abort
  done:
FunctionEnd
!macroend
!insertmacro CLOSE ""
!insertmacro CLOSE "un."

Section "FlowCraft"
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "FlowCraft needs Windows with 64 bits." /SD IDOK
    Abort
  ${EndIf}
  Call CloseIt
  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\python"
  RMDir /r "$INSTDIR\app"
  File /r "${FROM}${SEP}*.*"
  ; a FlowCraft that came with the zip is closed, and its program part is not needed any more. Its settings are kept
  ExecWait '"$INSTDIR\python\pythonw.exe" ${START} quit'
  IfFileExists "$LOCALAPPDATA\FlowCraftApp\app\FlowCraft.pyw" 0 +2
  RMDir /r "$LOCALAPPDATA\FlowCraftApp\app"
  SetOutPath "$PROFILE"
  CreateShortcut "$SMPROGRAMS\FlowCraft.lnk" "$INSTDIR\python\pythonw.exe" '${START}' "$INSTDIR\flowcraft.ico" 0
  CreateShortcut "$DESKTOP\FlowCraft.lnk" "$INSTDIR\python\pythonw.exe" '${START}' "$INSTDIR\flowcraft.ico" 0
  WriteRegStr HKCU "Software\Classes\.flowcraft" "" "FlowCraft.Project"
  WriteRegStr HKCU "${TYPE}" "" "FlowCraft project"
  WriteRegStr HKCU "${TYPE}\DefaultIcon" "" '"$INSTDIR\flowcraft.ico",0'
  WriteRegStr HKCU "${TYPE}\shell\open\command" "" '"$INSTDIR\python\pythonw.exe" ${START} "%1"'
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\FlowCraft" "Folder" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "DisplayName" "FlowCraft"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "Publisher" "Jihed Jabnoun"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\flowcraft.ico"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" ${SIZE}
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  Call un.CloseIt
  RMDir /r "$INSTDIR\python"
  RMDir /r "$INSTDIR\app"
  Delete "$INSTDIR\flowcraft.ico"
  Delete "$INSTDIR\LICENSE.txt"
  Delete "$INSTDIR\OTHER LICENSES.txt"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\FlowCraft.lnk"
  Delete "$DESKTOP\FlowCraft.lnk"
  DeleteRegKey HKCU "Software\Classes\.flowcraft"
  DeleteRegKey HKCU "${TYPE}"
  DeleteRegKey HKCU "${KEY}"
  DeleteRegKey HKCU "Software\FlowCraft"
  IfFileExists "$LOCALAPPDATA\FlowCraftApp\*.*" 0 keep
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "$(MORE)" /SD IDNO IDNO keep
  RMDir /r "$LOCALAPPDATA\FlowCraftApp\models"
  Delete "$LOCALAPPDATA\FlowCraftApp\settings.json"
  Delete "$LOCALAPPDATA\FlowCraftApp\flowcraft.log"
  RMDir "$LOCALAPPDATA\FlowCraftApp"
  keep:
SectionEnd
