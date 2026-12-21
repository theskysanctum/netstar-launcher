; NetStar Launcher's Wails v3 installer.
;
;   ISCC.exe /DAppVersion=0.1.0 installer\netstar-launcher-wails.iss
;
; The Wails binary embeds the page and the tray icon. The controller DLLs stay
; beside it under vendor\, where the pad layer finds them. The setup uses the
; existing NetStar Launcher AppId so an older install is replaced instead of
; sitting beside it with a second uninstall entry.

#ifndef AppVersion
#define AppVersion "0.1.0"
#endif

#define AppName "NetStar Launcher"
#define AppPublisher "theskysanctum"
#define AppExe "netstar-launcher.exe"

[Setup]
AppId={{5F0B1C7E-9A24-4A6E-8F31-2B3D4C5E6A71}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
OutputDir=..\dist
OutputBaseFilename=NetStar-Launcher-Wails-Setup-{#AppVersion}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern dark
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
UninstallDisplayIcon={app}\{#AppExe}
SetupLogging=yes
CloseApplications=yes

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"; Flags: checkedonce

[Files]
Source: "..\bin\netstar-launcher.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\vendor\SDL3.dll"; DestDir: "{app}\vendor"; Flags: ignoreversion
Source: "..\vendor\ViGEmClient.dll"; DestDir: "{app}\vendor"; Flags: ignoreversion
Source: "..\vendor\hidapi.dll"; DestDir: "{app}\vendor"; Flags: ignoreversion
Source: "..\vendor\libusb-1.0.dll"; DestDir: "{app}\vendor"; Flags: ignoreversion
Source: "..\vendor\LICENSE-*.txt"; DestDir: "{app}\vendor"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"; WorkingDir: "{app}"; Comment: "NetStar Launcher"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExe}"; Description: "Start NetStar Launcher"; Flags: nowait postinstall skipifsilent
