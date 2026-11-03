Unicode true
ManifestLongPathAware true
!include "MUI2.nsh"
!include "LogicLib.nsh"
Name "Alaira Harness"
OutFile "..\..\..\dist\Alaira-Harness-0.2.1-rc.3-local.4-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Alaira Harness"
InstallDirRegKey HKCU "Software\DeepSeekHarnessLocal" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID zlib
VIProductVersion "0.2.1.5"
VIAddVersionKey "ProductName" "Alaira Harness"
VIAddVersionKey "FileDescription" "Instalador local de Alaira Harness"
VIAddVersionKey "FileVersion" "0.2.1-rc.3-local.4"
VIAddVersionKey "LegalCopyright" "DeepSeek Harness contributors; MIT"
!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Alaira Harness.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir Alaira Harness"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"

Function EnsureStopped
  System::Call 'kernel32::OpenMutexW(i 0x100000, i 0, w "Local\DeepSeekHarnessLocal.App") p.r0'
  ${If} $0 != 0
    System::Call 'kernel32::CloseHandle(p r0)'
    MessageBox MB_OK|MB_ICONEXCLAMATION "Cierra Harness desde su icono de la bandeja (Detener y salir) antes de instalar o actualizar."
    Abort
  ${EndIf}
FunctionEnd

Section "Aplicacion" SEC_APP
  Call EnsureStopped
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  !include "payload-files.nsh"
  SetOutPath "$INSTDIR"
  ExecWait '$\"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe$\" -NoProfile -ExecutionPolicy Bypass -File $\"$INSTDIR\restore-links.ps1$\" -Root $\"$INSTDIR\runtime$\"' $0
  ${If} $0 != 0
    MessageBox MB_OK|MB_ICONSTOP "No se pudieron preparar las dependencias. Consulta install-error.txt en la carpeta de instalacion."
    Abort
  ${EndIf}
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  CreateDirectory "$SMPROGRAMS\Alaira Harness"
  CreateShortcut "$SMPROGRAMS\Alaira Harness\Alaira Harness.lnk" "$INSTDIR\Alaira Harness.exe"
  CreateShortcut "$SMPROGRAMS\Alaira Harness\Desinstalar.lnk" "$INSTDIR\Desinstalar.exe"
  CreateShortcut "$DESKTOP\Alaira Harness.lnk" "$INSTDIR\Alaira Harness.exe"
  WriteRegStr HKCU "Software\DeepSeekHarnessLocal" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\DeepSeekHarnessLocal" "DisplayName" "Alaira Harness"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\DeepSeekHarnessLocal" "DisplayVersion" "0.2.1-rc.3-local.4"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\DeepSeekHarnessLocal" "UninstallString" '$\"$INSTDIR\Desinstalar.exe$\"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\DeepSeekHarnessLocal" "DisplayIcon" "$INSTDIR\Alaira Harness.exe"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\DeepSeekHarnessLocal" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\DeepSeekHarnessLocal" "NoRepair" 1
SectionEnd

Function un.onInit
  System::Call 'kernel32::OpenMutexW(i 0x100000, i 0, w "Local\DeepSeekHarnessLocal.App") p.r0'
  ${If} $0 != 0
    System::Call 'kernel32::CloseHandle(p r0)'
    MessageBox MB_OK|MB_ICONEXCLAMATION "Cierra Harness desde la bandeja antes de desinstalar."
    Abort
  ${EndIf}
FunctionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$DESKTOP\Alaira Harness.lnk"
  Delete "$SMPROGRAMS\Alaira Harness\Alaira Harness.lnk"
  Delete "$SMPROGRAMS\Alaira Harness\Desinstalar.lnk"
  RMDir "$SMPROGRAMS\Alaira Harness"
  RMDir /r "$INSTDIR\runtime"
  RMDir /r "$INSTDIR\node"
  RMDir /r "$INSTDIR\qvac"
  RMDir /r "$INSTDIR\defaults"
  Delete "$INSTDIR\Alaira Harness.exe"
  Delete "$INSTDIR\LEEME.txt"
  Delete "$INSTDIR\LICENSE.txt"
  Delete "$INSTDIR\THIRD_PARTY_NOTICES.txt"
  Delete "$INSTDIR\restore-links.ps1"
  Delete "$INSTDIR\install-error.txt"
  Delete "$INSTDIR\Desinstalar.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\DeepSeekHarnessLocal"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\DeepSeekHarnessLocal"
  ; Datos del usuario en LOCALAPPDATA\DeepSeekHarnessLocal se conservan.
SectionEnd
