!include nsDialogs.nsh
Var MDKitPathCheck
Var MDKitPathEnabled
Var MDKitPathOwned

; These MUI callbacks apply only to the first page (Welcome).
!define MUI_PAGE_CUSTOMFUNCTION_SHOW MDKitShowPath
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE MDKitReadPath
LangString MDKitAddPath 1033 "Add mdkit-cli to the user PATH"
LangString MDKitAddPath 2052 "将 mdkit-cli 添加到用户 PATH"
LangString MDKitAddPath 1028 "將 mdkit-cli 加入使用者 PATH"
LangString MDKitPathError 1033 "Could not update the user PATH. Check the mdkit-cli entry manually."
LangString MDKitPathError 2052 "无法更新用户 PATH，请手动检查 mdkit-cli 路径。"
LangString MDKitPathError 1028 "無法更新使用者 PATH，請手動檢查 mdkit-cli 路徑。"

Function MDKitLoadPath
  ${If} $MDKitPathEnabled == ""
    ReadRegStr $MDKitPathEnabled HKCU "Software\acegain\MD Kit" "CliPathEnabled"
    ${If} $MDKitPathEnabled != "0"
      StrCpy $MDKitPathEnabled "1"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function MDKitShowPath
  Call MDKitLoadPath
  ${NSD_CreateCheckbox} 120u 175u 195u 14u "$(MDKitAddPath)"
  Pop $MDKitPathCheck
  SetCtlColors $MDKitPathCheck "" "FFFFFF"
  ${NSD_SetState} $MDKitPathCheck $MDKitPathEnabled
FunctionEnd

Function MDKitReadPath
  ${NSD_GetState} $MDKitPathCheck $MDKitPathEnabled
FunctionEnd

!macro MDKitApplyPath
  InitPluginsDir
  File "/oname=$PLUGINSDIR\cli-path.ps1" "${TAURIDIR}\windows\cli-path.ps1"
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "$PLUGINSDIR\cli-path.ps1" -Directory "$INSTDIR\cli" -Enabled $MDKitPathEnabled -Owned "$MDKitPathOwned"'
  Pop $0
  ${If} $0 == 10
    WriteRegStr HKCU "${MANUPRODUCTKEY}" "CliPathOwned" "$INSTDIR\cli"
  ${ElseIf} $0 == 0
    DeleteRegValue HKCU "${MANUPRODUCTKEY}" "CliPathOwned"
  ${Else}
    DetailPrint "$(MDKitPathError)"
    ${If} $PassiveMode != 1
      MessageBox MB_ICONEXCLAMATION "$(MDKitPathError)" /SD IDOK
    ${EndIf}
  ${EndIf}
  SendMessage ${HWND_BROADCAST} ${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=3000
!macroend
