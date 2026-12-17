!include "${TAURIDIR}\windows\cli-path.nsh"

; Offer MD Kit in Explorer without changing the extension default or UserChoice.
!define MDKIT_CLASS "Software\Classes\MDKit.Markdown"
!define MDKIT_APP "Software\Classes\Applications\md-kit.exe"
Var MDKitOldCommand

; Preserve an existing MCP client's absolute command on upgrades only. The
; previous updater removes the two files but keeps the PATH preference.
!macro NSIS_HOOK_PREINSTALL
  ReadRegStr $MDKitOldCommand HKCU "${MANUPRODUCTKEY}" "CliLayout"
  ${If} $MDKitOldCommand == ""
    ReadRegStr $0 HKCU "${MANUPRODUCTKEY}" "CliPathEnabled"
    ReadRegStr $1 HKCU "${MANUPRODUCTKEY}" ""
    ${If} $0 != ""
    ${AndIf} $1 == "$INSTDIR"
      ${If} ${FileExists} "$INSTDIR\cli\mdkit-fs.exe"
      ${AndIf} ${FileExists} "$INSTDIR\cli\mdkit.exe"
        StrCpy $MDKitOldCommand "replace"
      ${ElseIf} $UpdateMode == 1
        StrCpy $MDKitOldCommand "legacy"
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

!macro MDKitExtension EXT
  WriteRegStr SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "MDKit.Markdown" ""
  WriteRegStr SHCTX "${MDKIT_APP}\SupportedTypes" ".${EXT}" ""
  WriteRegStr SHCTX "${MANUPRODUCTKEY}\Capabilities\FileAssociations" ".${EXT}" "MDKit.Markdown"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Retire the former pair only after the new payload has been copied.
  ${If} $MDKitOldCommand == "replace"
    Delete "$INSTDIR\cli\mdkit.exe"
    Delete "$INSTDIR\cli\mdkit-fs.exe"
    StrCpy $MDKitOldCommand "legacy"
  ${EndIf}
  ${If} $MDKitOldCommand == "legacy"
    System::Call 'kernel32::CreateHardLinkW(w "$INSTDIR\cli\mdkit.exe", w "$INSTDIR\cli\mdkit-cli.exe", p 0)i.r0'
    ${If} $0 == 1
      WriteRegStr HKCU "${MANUPRODUCTKEY}" "CliLayout" "legacy"
    ${Else}
      DetailPrint "Could not create the legacy mdkit.exe link. Use mdkit-cli.exe."
    ${EndIf}
  ${Else}
    WriteRegStr HKCU "${MANUPRODUCTKEY}" "CliLayout" "single"
  ${EndIf}
  Call MDKitLoadPath
  ReadRegStr $MDKitPathOwned HKCU "${MANUPRODUCTKEY}" "CliPathOwned"
  WriteRegStr HKCU "${MANUPRODUCTKEY}" "CliPathEnabled" "$MDKitPathEnabled"
  !insertmacro MDKitApplyPath
  WriteRegStr SHCTX "${MDKIT_CLASS}" "" "Markdown Document"
  WriteRegStr SHCTX "${MDKIT_CLASS}\Application" "ApplicationName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "${MDKIT_CLASS}\DefaultIcon" "" '"$INSTDIR\${MAINBINARYNAME}.exe",0'
  WriteRegStr SHCTX "${MDKIT_CLASS}\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr SHCTX "${MDKIT_APP}" "FriendlyAppName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "${MDKIT_APP}\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr SHCTX "${MANUPRODUCTKEY}\Capabilities" "ApplicationName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "${MANUPRODUCTKEY}\Capabilities" "ApplicationDescription" "Markdown editor"
  WriteRegStr SHCTX "${MANUPRODUCTKEY}\Capabilities" "ApplicationIcon" '"$INSTDIR\${MAINBINARYNAME}.exe",0'
  WriteRegStr SHCTX "Software\RegisteredApplications" "${PRODUCTNAME}" "${MANUPRODUCTKEY}\Capabilities"
  !insertmacro MDKitExtension "md"
  !insertmacro MDKitExtension "markdown"
  !insertmacro MDKitExtension "mdown"
  !insertmacro MDKitExtension "mkd"
  !insertmacro MDKitExtension "mdx"
  !insertmacro UPDATEFILEASSOC

  ; Only retire the pre-release product name if replacing that exact installation.
  ReadRegStr $0 SHCTX "${WINDOWSUNINSTKEY}\md-kit" "InstallLocation"
  ReadRegStr $1 SHCTX "${WINDOWSUNINSTKEY}\md-kit" "MainBinaryName"
  ReadRegStr $2 SHCTX "${MANUKEY}\md-kit" ""
  ${If} $0 == '"$INSTDIR"'
  ${AndIf} $1 == "md-kit.exe"
  ${AndIf} $2 == "$INSTDIR"
    DeleteRegKey SHCTX "${WINDOWSUNINSTKEY}\md-kit"
    DeleteRegValue SHCTX "${MANUKEY}\md-kit" ""
    DeleteRegValue SHCTX "${MANUKEY}\md-kit" "Installer Language"
    DeleteRegKey /ifempty SHCTX "${MANUKEY}\md-kit"
    !insertmacro IsShortcutTarget "$SMPROGRAMS\md-kit.lnk" "$INSTDIR\md-kit.exe"
    Pop $0
    ${If} $0 = 1
      Delete "$SMPROGRAMS\md-kit.lnk"
    ${EndIf}
    !insertmacro IsShortcutTarget "$DESKTOP\md-kit.lnk" "$INSTDIR\md-kit.exe"
    Pop $0
    ${If} $0 = 1
      Delete "$DESKTOP\md-kit.lnk"
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ReadRegStr $0 HKCU "${MANUPRODUCTKEY}" "CliLayout"
  ${If} $0 == "legacy"
    Delete "$INSTDIR\cli\mdkit.exe"
  ${EndIf}
  ${If} $UpdateMode != 1
    DeleteRegValue HKCU "${MANUPRODUCTKEY}" "CliLayout"
  ${EndIf}
  ; The optional app-data cleanup can delete the product key before POSTUNINSTALL.
  ReadRegStr $MDKitPathOwned HKCU "${MANUPRODUCTKEY}" "CliPathOwned"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode != 1
    DeleteRegValue HKCU "${MANUPRODUCTKEY}" "CliPathEnabled"
    ${If} $MDKitPathOwned == "$INSTDIR\cli"
      StrCpy $MDKitPathEnabled "0"
      !insertmacro MDKitApplyPath
    ${EndIf}
  ${EndIf}
  ReadRegStr $0 SHCTX "${MDKIT_CLASS}\shell\open\command" ""
  ${If} $0 == '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
    DeleteRegValue SHCTX "Software\Classes\.md\OpenWithProgids" "MDKit.Markdown"
    DeleteRegValue SHCTX "Software\Classes\.markdown\OpenWithProgids" "MDKit.Markdown"
    DeleteRegValue SHCTX "Software\Classes\.mdown\OpenWithProgids" "MDKit.Markdown"
    DeleteRegValue SHCTX "Software\Classes\.mkd\OpenWithProgids" "MDKit.Markdown"
    DeleteRegValue SHCTX "Software\Classes\.mdx\OpenWithProgids" "MDKit.Markdown"
    DeleteRegKey SHCTX "${MDKIT_CLASS}"
    DeleteRegKey SHCTX "${MDKIT_APP}"
    DeleteRegKey SHCTX "${MANUPRODUCTKEY}\Capabilities"
    DeleteRegValue SHCTX "Software\RegisteredApplications" "${PRODUCTNAME}"
    !insertmacro UPDATEFILEASSOC
  ${EndIf}
!macroend
