; Beetle for this Windows account: no administrator, nothing in the system's own folders.
; iscc /DVersion=1.0.0 /DSource=<published folder> /DOut=<folder> /DArch=x64 /DWeb=<MicrosoftEdgeWebview2Setup.exe> beetle.iss
#ifndef Arch
  #define Arch "x64"
#endif

[Setup]
AppId={{6C0E2C1B-5B0E-4B56-9C2E-7D0F6A1D5B31}
AppName=Beetle
AppVersion={#Version}
AppPublisher=Team of Silicons
AppPublisherURL=https://beetle.teamofsilicons.com
DefaultDirName={localappdata}\Programs\Beetle
DefaultGroupName=Beetle
DisableProgramGroupPage=yes
DisableDirPage=yes
DisableReadyPage=yes
DisableWelcomePage=no
PrivilegesRequired=lowest
MinVersion=10.0.19041
#if Arch == "arm64"
ArchitecturesAllowed=arm64
ArchitecturesInstallIn64BitMode=arm64
#else
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
#endif
OutputDir={#Out}
OutputBaseFilename=Beetle-Setup-{#Version}-{#Arch}
SetupIconFile=..\Beetle.App\Assets\beetle.ico
UninstallDisplayIcon={app}\Beetle.exe
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
; An open Beetle is closed first.
CloseApplications=yes
RestartApplications=no

[Files]
Source: "{#Source}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Web}"; DestDir: "{tmp}"; DestName: "webview2.exe"; Flags: deleteafterinstall; Check: NeedsWeb

[InstallDelete]
; What an older version left behind.
Type: files; Name: "{app}\*.dll"

[Icons]
Name: "{userprograms}\Beetle"; Filename: "{app}\Beetle.exe"

[Run]
Filename: "{app}\Beetle.exe"; Description: "Open Beetle"; Flags: nowait postinstall skipifsilent
; Beetle updating itself: /SILENT /update=1
Filename: "{app}\Beetle.exe"; Flags: nowait; Check: Updating
; WebView2 shows documents inside Beetle. It fetches itself from Microsoft, for this account only and without asking for an
; administrator. Without the internet nothing comes, and Beetle works all the same: documents open in other programs.
Filename: "{tmp}\webview2.exe"; Parameters: "/silent /install"; StatusMsg: "Getting WebView2 from Microsoft, to show documents..."; Check: NeedsWeb

[UninstallRun]
Filename: "{app}\Beetle.exe"; Parameters: "--goodbye"; RunOnceId: "goodbye"; Flags: runhidden waituntilterminated

[UninstallDelete]
Type: filesandordirs; Name: "{localappdata}\Beetle"
Type: filesandordirs; Name: "{localappdata}\Beetle web view"
Type: filesandordirs; Name: "{%USERPROFILE}\AppData\LocalLow\Beetle"

[Code]
function Updating: Boolean;
begin
  Result := ExpandConstant('{param:update|0}') = '1';
end;

{ Where Microsoft says to look: its version, for the whole PC or for this account. }
function HasWeb(Root: Integer): Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(Root, 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version)
    and (Version <> '') and (Version <> '0.0.0.0');
end;

function NeedsWeb: Boolean;
begin
  Result := not HasWeb(HKLM32) and not HasWeb(HKCU);
end;
