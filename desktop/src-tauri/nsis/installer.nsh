; The installer's own look and pages.
;
; Tauri includes this before it declares its pages, so the macros it uses for them are
; replaced here. Nothing of Tauri's script is copied, and it can be updated freely.
; What is seen: setup (folder and choices), progress, finish. Silent, passive and update
; runs show none of this and behave as Tauri made them.

!define AURA_BACK 0F0B18
!define AURA_TEXT F4F0FA
!define AURA_QUIET B3AAC4
!define AURA_FIELD 251E33
; Sizes at 100% display scaling
!define AURA_WIDTH 680
!define AURA_HEIGHT 420
!define AURA_ART 236

!define AURA_RUN "Software\Microsoft\Windows\CurrentVersion\Run"

SetFont "Segoe UI" 9
VIAddVersionKey "CompanyName" "Manjadikuru Studio"

Var AuraFolder      ; the folder field
Var AuraDesktopBox
Var AuraLoginBox
Var AuraOpenBox
Var AuraDesktop     ; 1 when a desktop shortcut is wanted
Var AuraLogin       ; 1 when the app should open at sign-in
Var AuraFreshBox
Var AuraFresh       ; 1 when the app should start as new
Var AuraThere       ; the version that was installed before, or nothing
Var AuraAsked       ; 1 once the setup page was answered
Var AuraTitleFont
Var AuraDpi

!define MUI_CUSTOMFUNCTION_GUIINIT AuraWindow

!macro AuraScale value out
  IntOp ${out} ${value} * $AuraDpi
  IntOp ${out} ${out} / 96
!macroend

; Moves a control of the outer window. Everything is in 96 DPI pixels.
!macro AuraPlace id x y w h
  GetDlgItem $0 $HWNDPARENT ${id}
  !insertmacro AuraScale ${x} $1
  !insertmacro AuraScale ${y} $2
  !insertmacro AuraScale ${w} $3
  !insertmacro AuraScale ${h} $4
  System::Call 'user32::MoveWindow(p r0, i r1, i r2, i r3, i r4, i 1)'
!macroend

!macro AuraDark control
  System::Call 'uxtheme::SetWindowTheme(p ${control}, w "DarkMode_Explorer", p 0)'
!macroend

; A dark button without its hard outline, which is cut away
!macro AuraButton control
  !insertmacro AuraDark ${control}
  System::Call '*(i, i, i, i) p .r5'
  System::Call 'user32::GetClientRect(p ${control}, p r5)'
  System::Call '*$5(i, i, i .r6, i .r7)'
  System::Free $5
  !insertmacro AuraScale 3 $5
  IntOp $6 $6 - $5
  IntOp $6 $6 + 1
  IntOp $7 $7 - $5
  IntOp $7 $7 + 1
  !insertmacro AuraScale 10 $4
  System::Call 'gdi32::CreateRoundRectRgn(i r5, i r5, i r6, i r7, i r4, i r4) p .r5'
  System::Call 'user32::SetWindowRgn(p ${control}, p r5, i 1)'
!macroend

; A label that also ticks its box, because Windows can't colour a box's own words.
!macro AuraCheck y text out click
  ${NSD_CreateCheckbox} 0 ${y} 9u 9u "${text}"
  Pop ${out}
  SetCtlColors ${out} ${AURA_TEXT} ${AURA_BACK}
  !insertmacro AuraDark ${out}
  ${NSD_CreateLabel} 13u ${y} -13u 10u "${text}"
  Pop $0
  SetCtlColors $0 ${AURA_TEXT} ${AURA_BACK}
  ${NSD_AddStyle} $0 ${SS_NOTIFY}
  ${NSD_OnClick} $0 ${click}
!macroend

; The buttons at the bottom. Windows forgets their shape while the window is made ready,
; so every page gives it again.
!macro AuraButtons
  GetDlgItem $0 $HWNDPARENT 1
  !insertmacro AuraButton $0
  GetDlgItem $0 $HWNDPARENT 2
  !insertmacro AuraButton $0
!macroend

!macro AuraFlip name box
  Function ${name}
    Pop $0
    ${NSD_GetState} ${box} $1
    ${If} $1 = ${BST_CHECKED}
      ${NSD_Uncheck} ${box}
    ${Else}
      ${NSD_Check} ${box}
    ${EndIf}
  FunctionEnd
!macroend

!macro AuraHeading title text
  ${NSD_CreateLabel} 0 0 100% 20u "${title}"
  Pop $0
  SetCtlColors $0 ${AURA_TEXT} ${AURA_BACK}
  SendMessage $0 ${WM_SETFONT} $AuraTitleFont 1
  ${NSD_CreateLabel} 0 23u 100% 20u "${text}"
  Pop $0
  SetCtlColors $0 ${AURA_QUIET} ${AURA_BACK}
!macroend

; ---------------------------------------------------------------- 1. Setup
!macroundef MUI_PAGE_WELCOME
!macro MUI_PAGE_WELCOME
  !undef MUI_PAGE_CUSTOMFUNCTION_PRE
  Page custom AuraSetup AuraSetupLeave

  Function AuraWindow
    System::Call 'user32::GetDpiForWindow(p $HWNDPARENT) i .r0'
    ${If} $0 = 0
    ${OrIf} $0 == "error"
      StrCpy $0 96
    ${EndIf}
    StrCpy $AuraDpi $0
    CreateFont $AuraTitleFont "Segoe UI Semibold" 19 600

    ; Dark title bar, buttons and scroll bars. Versions of Windows without them ignore this.
    System::Call 'uxtheme::#135(i 2)'
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)'
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 35, *i 0x180B0F, i 4)'
    SetCtlColors $HWNDPARENT ${AURA_TEXT} ${AURA_BACK}

    ; Larger than usual, and still in the middle of the screen
    System::Call '*(i, i, i, i) p .r5'
    System::Call 'user32::GetWindowRect(p $HWNDPARENT, p r5)'
    System::Call '*$5(i .r1, i .r2, i .r3, i .r4)'
    System::Call 'user32::GetClientRect(p $HWNDPARENT, p r5)'
    System::Call '*$5(i, i, i .r6, i .r7)'
    System::Free $5
    IntOp $3 $3 - $1
    IntOp $4 $4 - $2
    !insertmacro AuraScale ${AURA_WIDTH} $8
    !insertmacro AuraScale ${AURA_HEIGHT} $9
    IntOp $8 $8 + $3
    IntOp $8 $8 - $6
    IntOp $9 $9 + $4
    IntOp $9 $9 - $7
    IntOp $3 $8 - $3
    IntOp $3 $3 / 2
    IntOp $1 $1 - $3
    IntOp $4 $9 - $4
    IntOp $4 $4 / 2
    IntOp $2 $2 - $4
    System::Call 'user32::MoveWindow(p $HWNDPARENT, i r1, i r2, i r8, i r9, i 1)'

    ; The usual header, lines and branding
    !insertmacro AuraHide 1028
    !insertmacro AuraHide 1256
    !insertmacro AuraHide 1034
    !insertmacro AuraHide 1035
    !insertmacro AuraHide 1036
    !insertmacro AuraHide 1037
    !insertmacro AuraHide 1038
    !insertmacro AuraHide 1039
    !insertmacro AuraHide 1045
    !insertmacro AuraHide 1046
    ; NSIS keeps showing Back, which leads nowhere here.
    !insertmacro AuraPlace 3 -400 0 80 24

    !insertmacro AuraPlace 1018 268 36 380 306
    !insertmacro AuraPlace 1 540 364 108 34
    !insertmacro AuraPlace 2 426 364 108 34

    InitPluginsDir
    File "/oname=$PLUGINSDIR\side.bmp" "${TAURIDIR}\nsis\side.bmp"
    !insertmacro AuraScale ${AURA_ART} $1
    !insertmacro AuraScale ${AURA_HEIGHT} $2
    System::Call 'user32::LoadImage(p 0, t "$PLUGINSDIR\side.bmp", i 0, i r1, i r2, i 0x10) p .r3'
    ; WS_CHILD, WS_VISIBLE, WS_CLIPSIBLINGS and SS_BITMAP
    System::Call 'user32::CreateWindowEx(i 0, t "STATIC", t "", i 0x5400000E, i 0, i 0, i r1, i r2, p $HWNDPARENT, p 0, p 0, p 0) p .r4'
    SendMessage $4 0x0172 0 $3
  FunctionEnd

  Function AuraSetup
    ${If} $PassiveMode = 1
      Abort
    ${EndIf}
    nsDialogs::Create 1018
    Pop $0
    SetCtlColors $0 ${AURA_TEXT} ${AURA_BACK}

    ReadRegStr $1 SHCTX "${UNINSTKEY}" "DisplayVersion"
    ${If} $1 == ""
      !insertmacro AuraHeading "Install ${PRODUCTNAME}" "All your music. Nothing in the way."
    ${Else}
      !insertmacro AuraHeading "Update ${PRODUCTNAME}" "Version ${VERSION} replaces $1. Your library stays unless you choose otherwise."
    ${EndIf}

    ${NSD_CreateLabel} 0 53u 100% 10u "Install in"
    Pop $0
    SetCtlColors $0 ${AURA_QUIET} ${AURA_BACK}
    ${NSD_CreateText} 0 65u 72% 14u "$INSTDIR"
    Pop $AuraFolder
    SetCtlColors $AuraFolder ${AURA_TEXT} ${AURA_FIELD}
    System::Call 'uxtheme::SetWindowTheme(p $AuraFolder, w "DarkMode_CFD", p 0)'
    ${NSD_CreateBrowseButton} 75% 65u 25% 14u "Change…"
    Pop $0
    !insertmacro AuraButton $0
    ${NSD_OnClick} $0 AuraBrowse

    !insertmacro AuraCheck 91u "Add a shortcut to the desktop" $AuraDesktopBox AuraFlipDesktop
    !insertmacro AuraCheck 106u "Open ${PRODUCTNAME} when I sign in to Windows" $AuraLoginBox AuraFlipLogin
    StrCpy $AuraFreshBox ""
    ${If} $1 == ""
      ${NSD_Check} $AuraDesktopBox
      ${NSD_Check} $AuraLoginBox
    ${Else}
      ; An update keeps what was chosen before.
      ${If} ${FileExists} "$DESKTOP\${PRODUCTNAME}.lnk"
        ${NSD_Check} $AuraDesktopBox
      ${EndIf}
      ReadRegStr $2 HKCU "${AURA_RUN}" "${PRODUCTNAME}"
      ${If} $2 != ""
        ${NSD_Check} $AuraLoginBox
      ${EndIf}
      !insertmacro AuraCheck 121u "Start as new. A backup of the old library is kept" $AuraFreshBox AuraFlipFresh
    ${EndIf}

    ${NSD_CreateLabel} 0 142u 90u 10u "By installing, you agree to the"
    Pop $0
    SetCtlColors $0 ${AURA_QUIET} ${AURA_BACK}
    ${NSD_CreateLink} 92u 142u 70u 10u "Terms of Service"
    Pop $0
    SetCtlColors $0 DFA6FF ${AURA_BACK}
    ${NSD_OnClick} $0 AuraTerms

    !insertmacro AuraButtons
    GetDlgItem $0 $HWNDPARENT 1
    ${If} $1 == ""
      SendMessage $0 ${WM_SETTEXT} 0 "STR:Install"
    ${Else}
      SendMessage $0 ${WM_SETTEXT} 0 "STR:Update"
    ${EndIf}
    nsDialogs::Show
  FunctionEnd

  Function AuraTerms
    Pop $0
    ExecShell "open" "${HOMEPAGE}/terms"
  FunctionEnd

  Function AuraBrowse
    Pop $0
    nsDialogs::SelectFolderDialog "Choose where to install ${PRODUCTNAME}" "$INSTDIR"
    Pop $0
    ${If} $0 != error
      ; A folder of its own, so removing the app removes nothing else
      ${GetFileName} $0 $1
      ${If} $1 != "${PRODUCTNAME}"
        StrCpy $0 "$0\${PRODUCTNAME}"
      ${EndIf}
      ${NSD_SetText} $AuraFolder $0
    ${EndIf}
  FunctionEnd

  !insertmacro AuraFlip AuraFlipDesktop $AuraDesktopBox
  !insertmacro AuraFlip AuraFlipLogin $AuraLoginBox
  !insertmacro AuraFlip AuraFlipFresh $AuraFreshBox

  Function AuraSetupLeave
    ${NSD_GetText} $AuraFolder $0
    StrCpy $1 $INSTDIR
    StrCpy $INSTDIR $0
    ; NSIS tidies the path, and leaves it empty when it can't be used.
    ${If} $INSTDIR == ""
      StrCpy $INSTDIR $1
      MessageBox MB_ICONEXCLAMATION "${PRODUCTNAME} can't be installed in that folder. Please choose another one."
      Abort
    ${EndIf}
    ${NSD_GetState} $AuraDesktopBox $AuraDesktop
    ${NSD_GetState} $AuraLoginBox $AuraLogin
    StrCpy $AuraFresh 0
    ${If} $AuraFreshBox != ""
      ${NSD_GetState} $AuraFreshBox $AuraFresh
    ${EndIf}
    StrCpy $AuraAsked 1
    ; On to the progress page. That passes the Start menu page, which is never shown, and
    ; Tauri’s question about the version that is there, because this one replaces it.
    SendMessage $HWNDPARENT 0x408 3 0
    Abort
  FunctionEnd
!macroend

!macro AuraHide id
  GetDlgItem $0 $HWNDPARENT ${id}
  ShowWindow $0 ${SW_HIDE}
!macroend

; The folder is asked on the setup page.
!macroundef MUI_PAGE_DIRECTORY
!macro MUI_PAGE_DIRECTORY
  !undef MUI_PAGE_CUSTOMFUNCTION_PRE
!macroend

; ---------------------------------------------------------------- 2. Progress
!macroundef MUI_PAGE_INSTFILES
!macro MUI_PAGE_INSTFILES
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW AuraProgress
  !insertmacro MUI_PAGE_INIT
  !insertmacro MUI_PAGEDECLARATION_INSTFILES

  Function AuraProgress
    FindWindow $5 "#32770" "" $HWNDPARENT
    SetCtlColors $5 ${AURA_TEXT} ${AURA_BACK}
    ; The list of files says little to most people.
    GetDlgItem $0 $5 1016
    ShowWindow $0 ${SW_HIDE}
    GetDlgItem $0 $5 1027
    ShowWindow $0 ${SW_HIDE}

    !insertmacro AuraScale 380 $3
    !insertmacro AuraScale 34 $4
    System::Call 'user32::CreateWindowEx(i 0, t "STATIC", t "Installing ${PRODUCTNAME}", i 0x50000000, i 0, i 0, i r3, i r4, p r5, p 0, p 0, p 0) p .r0'
    SetCtlColors $0 ${AURA_TEXT} ${AURA_BACK}
    SendMessage $0 ${WM_SETFONT} $AuraTitleFont 1

    GetDlgItem $0 $5 1006
    SetCtlColors $0 ${AURA_QUIET} ${AURA_BACK}
    !insertmacro AuraScale 142 $2
    !insertmacro AuraScale 20 $4
    System::Call 'user32::MoveWindow(p r0, i 0, i r2, i r3, i r4, i 1)'

    ; A thin flat bar in the app's colour
    GetDlgItem $0 $5 1004
    System::Call 'uxtheme::SetWindowTheme(p r0, w " ", w " ")'
    System::Call 'user32::SetWindowLong(p r0, i -20, i 0)'
    SendMessage $0 0x409 0 0xE05CB4
    SendMessage $0 0x2001 0 0x3D2E34
    !insertmacro AuraScale 126 $2
    !insertmacro AuraScale 6 $4
    ; SWP_NOZORDER and SWP_FRAMECHANGED
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i r2, i r3, i r4, i 0x24)'
    !insertmacro AuraButtons
  FunctionEnd
!macroend

; ---------------------------------------------------------------- 3. Finish
!macroundef MUI_PAGE_FINISH
!macro MUI_PAGE_FINISH
  !undef MUI_PAGE_CUSTOMFUNCTION_PRE
  ; Straight on when the files are in place. A failure still stops and says why.
  AutoCloseWindow true
  Page custom AuraFinish AuraFinishLeave

  Function AuraFinish
    ${If} $PassiveMode = 1
      Abort
    ${EndIf}
    nsDialogs::Create 1018
    Pop $0
    SetCtlColors $0 ${AURA_TEXT} ${AURA_BACK}
    !insertmacro AuraHeading "You’re all set" "${PRODUCTNAME} is installed. You’ll find it in the Start menu."
    !insertmacro AuraCheck 60u "Open ${PRODUCTNAME} now" $AuraOpenBox AuraFlipOpen
    ${NSD_Check} $AuraOpenBox
    !insertmacro AuraButtons
    !insertmacro AuraHide 2
    GetDlgItem $0 $HWNDPARENT 1
    SendMessage $0 ${WM_SETTEXT} 0 "STR:Finish"
    nsDialogs::Show
  FunctionEnd

  !insertmacro AuraFlip AuraFlipOpen $AuraOpenBox

  Function AuraFinishLeave
    ${NSD_GetState} $AuraOpenBox $0
    ${If} $0 = ${BST_CHECKED}
      Call RunMainBinary
    ${EndIf}
  FunctionEnd
!macroend

; ---------------------------------------------------------------- Explorer
; "Play with AuraMusic" in the menu of every sound file and folder, and a place in
; "Open with" and in Windows' default apps. Nothing here takes a file type over: which
; app opens it stays the listener's choice. The endings are those in library.rs.
!define AURA_TYPE "${MAINBINARYNAME}.Audio"
!define AURA_VERB "${MAINBINARYNAME}.Play"
!define AURA_ABOUT "Software\${MAINBINARYNAME}\Capabilities"

!macro AuraEachEnding do
  !insertmacro ${do} mp3
  !insertmacro ${do} mp2
  !insertmacro ${do} mp1
  !insertmacro ${do} mpa
  !insertmacro ${do} mpga
  !insertmacro ${do} m4a
  !insertmacro ${do} m4b
  !insertmacro ${do} m4r
  !insertmacro ${do} aac
  !insertmacro ${do} adts
  !insertmacro ${do} flac
  !insertmacro ${do} ogg
  !insertmacro ${do} oga
  !insertmacro ${do} opus
  !insertmacro ${do} spx
  !insertmacro ${do} wav
  !insertmacro ${do} wave
  !insertmacro ${do} wma
  !insertmacro ${do} aif
  !insertmacro ${do} aiff
  !insertmacro ${do} aifc
  !insertmacro ${do} ape
  !insertmacro ${do} wv
  !insertmacro ${do} tta
  !insertmacro ${do} tak
  !insertmacro ${do} mpc
  !insertmacro ${do} mpp
  !insertmacro ${do} dsf
  !insertmacro ${do} dff
  !insertmacro ${do} ac3
  !insertmacro ${do} eac3
  !insertmacro ${do} ec3
  !insertmacro ${do} dts
  !insertmacro ${do} dtshd
  !insertmacro ${do} thd
  !insertmacro ${do} mlp
  !insertmacro ${do} mka
  !insertmacro ${do} weba
  !insertmacro ${do} amr
  !insertmacro ${do} awb
  !insertmacro ${do} 3ga
  !insertmacro ${do} au
  !insertmacro ${do} snd
  !insertmacro ${do} caf
  !insertmacro ${do} w64
  !insertmacro ${do} rf64
  !insertmacro ${do} voc
  !insertmacro ${do} ra
  !insertmacro ${do} oma
  !insertmacro ${do} aa3
  !insertmacro ${do} at3
  !insertmacro ${do} shn
  !insertmacro ${do} adx
  !insertmacro ${do} gsm
  !insertmacro ${do} ast
  !insertmacro ${do} brstm
  !insertmacro ${do} vqf
!macroend

!macro AuraVerb place
  WriteRegStr HKCU "Software\Classes\${place}\shell\${AURA_VERB}" "" "Play with ${PRODUCTNAME}"
  WriteRegStr HKCU "Software\Classes\${place}\shell\${AURA_VERB}" "Icon" '"$INSTDIR\${MAINBINARYNAME}.exe",0'
  WriteRegStr HKCU "Software\Classes\${place}\shell\${AURA_VERB}" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\${place}\shell\${AURA_VERB}\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
!macroend

!macro AuraJoin ending
  !insertmacro AuraVerb "SystemFileAssociations\.${ending}"
  WriteRegStr HKCU "Software\Classes\.${ending}\OpenWithProgids" "${AURA_TYPE}" ""
  WriteRegStr HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe\SupportedTypes" ".${ending}" ""
  WriteRegStr HKCU "${AURA_ABOUT}\FileAssociations" ".${ending}" "${AURA_TYPE}"
!macroend

!macro AuraLeave ending
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.${ending}\shell\${AURA_VERB}"
  DeleteRegValue HKCU "Software\Classes\.${ending}\OpenWithProgids" "${AURA_TYPE}"
!macroend

; Tells Explorer that file types changed
!macro AuraTellExplorer
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

; ---------------------------------------------------------------- Files
!macro NSIS_HOOK_PREINSTALL
  ; Asked now, because the installer is about to write it.
  ReadRegStr $AuraThere SHCTX "${UNINSTKEY}" "DisplayVersion"
  ; Until 1.0.0 the program had another name, and would hold on to its files.
  !insertmacro CheckIfAppIsRunning "$INSTDIR\auramusic-desktop.exe" "${PRODUCTNAME}"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Where AuraMusic is not installed, a library that is still there is from an earlier time.
  ; The app sets it aside when it opens (fresh.rs). An update by the app never comes here.
  ${If} $UpdateMode <> 1
    ${If} $AuraThere == ""
    ${OrIf} $AuraFresh = 1
      ${If} ${FileExists} "$LOCALAPPDATA\${BUNDLEID}\library.db"
        FileOpen $0 "$LOCALAPPDATA\${BUNDLEID}\start-fresh" w
        FileClose $0
      ${EndIf}
    ${EndIf}
  ${EndIf}
  WriteRegStr HKCU "Software\Classes\${AURA_TYPE}" "" "Audio file"
  WriteRegStr HKCU "Software\Classes\${AURA_TYPE}\DefaultIcon" "" '"$INSTDIR\${MAINBINARYNAME}.exe",0'
  WriteRegStr HKCU "Software\Classes\${AURA_TYPE}\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe\shell\open\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  WriteRegStr HKCU "${AURA_ABOUT}" "ApplicationName" "${PRODUCTNAME}"
  WriteRegStr HKCU "${AURA_ABOUT}" "ApplicationDescription" "Plays your music, online and from this PC."
  WriteRegStr HKCU "Software\RegisteredApplications" "${PRODUCTNAME}" "${AURA_ABOUT}"
  !insertmacro AuraEachEnding AuraJoin
  !insertmacro AuraVerb "Directory"
  !insertmacro AuraTellExplorer
  ${If} $AuraAsked = 1
    ${If} $AuraDesktop = 1
      Call CreateOrUpdateDesktopShortcut
    ${EndIf}
    ; The same entry the app's own switch uses
    ${If} $AuraLogin = 1
      WriteRegStr HKCU "${AURA_RUN}" "${PRODUCTNAME}" '"$INSTDIR\${MAINBINARYNAME}.exe" --at-login'
    ${Else}
      DeleteRegValue HKCU "${AURA_RUN}" "${PRODUCTNAME}"
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; An update only replaces the files.
  ${If} $UpdateMode <> 1
    !insertmacro AuraEachEnding AuraLeave
    DeleteRegKey HKCU "Software\Classes\Directory\shell\${AURA_VERB}"
    DeleteRegKey HKCU "Software\Classes\${AURA_TYPE}"
    DeleteRegKey HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe"
    DeleteRegValue HKCU "Software\RegisteredApplications" "${PRODUCTNAME}"
    DeleteRegKey HKCU "Software\${MAINBINARYNAME}"
    !insertmacro AuraTellExplorer
  ${EndIf}
!macroend
