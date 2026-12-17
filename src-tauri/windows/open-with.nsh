!include "${TAURIDIR}\windows\cli-path.nsh"

; Offer MD Kit in Explorer without changing the extension default or UserChoice.
!define MDKIT_CLASS "Software\Classes\MDKit.Markdown"
!define MDKIT_APP "Software\Classes\Applications\md-kit.exe"
LangString MDKitRemoveCliError 1033 "Could not remove the old CLI. Close MD Kit command-line and MCP processes, then retry."
LangString MDKitRemoveCliError 2052 "无法移除旧版命令行程序。请关闭 MD Kit 命令行和 MCP 进程后重试。"
LangString MDKitRemoveCliError 1028 "無法移除舊版命令列程式。請關閉 MD Kit 命令列和 MCP 處理程序後重試。"

!macro MDKitExtension EXT
  WriteRegStr SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "MDKit.Markdown" ""
  WriteRegStr SHCTX "${MDKIT_APP}\SupportedTypes" ".${EXT}" ""
  WriteRegStr SHCTX "${MANUPRODUCTKEY}\Capabilities\FileAssociations" ".${EXT}" "MDKit.Markdown"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Retire the old standalone command or its hard link after installing the new CLI.
  RemoveOldCli:
  Delete "$INSTDIR\cli\mdkit.exe"
  Delete "$INSTDIR\cli\mdkit-fs.exe"
  ${If} ${FileExists} "$INSTDIR\cli\mdkit.exe"
  ${OrIf} ${FileExists} "$INSTDIR\cli\mdkit-fs.exe"
    MessageBox MB_RETRYCANCEL|MB_ICONSTOP "$(MDKitRemoveCliError)" /SD IDCANCEL IDRETRY RemoveOldCli
    Abort
  ${EndIf}
  DeleteRegValue HKCU "${MANUPRODUCTKEY}" "CliLayout"
  ClearErrors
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
