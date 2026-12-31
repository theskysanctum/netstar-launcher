; NetStar Launcher's installer.
;
;   "C:\Users\<you>\AppData\Local\Programs\Inno Setup 6\ISCC.exe" windows\installer\netstar-launcher.iss
;
; It lays the launcher down as the repository has it — the app folders plus the Electron runtime in
; node_modules — because the programs beside it are started with that same runtime (electron.exe and
; an app folder), which is also what makes their tiles appear on the Apps tab. Alongside them it runs
; one Ninite installer, so a fresh PC also gets the usual Windows programs in the same sitting: the
; bundle carries Brave, which NetStar Launcher needs, so that part is not a tick box. It also offers
; RecompLauncher's own setup, so its launcher tile on the Games tab is live from the start.

#define AppName "Launcher"
#define AppVersion "0.1.0"
#define AppPublisher "theskysanctum"
#define ElectronExe "node_modules\electron\dist\electron.exe"
; The Ninite bundle the installer downloads and runs silently. It is required, so no task turns it off.
; The file the bundle is downloaded as, named once so the run entry and the download cannot disagree.
#define NiniteExe "ninite-essentials.exe"
#define NiniteUrl "https://ninite.com/.net10-.net4.8.1-.net8-.net9-.netx10-.netx8-.netx9-7zip-adoptjava8-adoptjavax11-adoptjavax17-adoptjavax21-adoptjavax25-adoptjavax8-adoptjdk8-adoptjdkx11-adoptjdkx17-adoptjdkx21-adoptjdkx25-adoptjdkx8-aspnet10-aspnet8-aspnet9-aspnetx10-aspnetx8-aspnetx9-audacity-bitwarden-brave-correttojdk8-correttojdkx11-correttojdkx17-correttojdkx21-correttojdkx25-correttojdkx8-correttojre8-correttojrex8-discord-dockerdesktop-edgewebview2-epic-gimp-git-githubdesktop-greenshot-handbrake-libreoffice-node.js22-node.js24-node.js26-obsstudio-putty-python-python3-pythonx3-steam-telegram-thunderbird-vcredist05-vcredist08-vcredist10-vcredist12-vcredist13-vcredist15-vcredistx05-vcredistx08-vcredistx10-vcredistx12-vcredistx13-vcredistx15-vlc-vscode-vstoruntime-whatsapp-winscp/"
; RecompLauncher's Windows setup, the one its releases page carries for x64. It only publishes
; prereleases, which carry their version in the file name, so the address is written out in full and
; both halves of it are bumped together when a newer beta is wanted.
#define RecompExe "recomplauncher-setup.exe"
#define RecompUrl "https://github.com/elripalda/RecompLauncher/releases/download/v0.90.0-beta.70/RecompLauncher_0.90.0-beta.70_x64-setup.exe"

[Setup]
AppId={{5F0B1C7E-9A24-4A6E-8F31-2B3D4C5E6A71}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
OutputDir=..\dist
OutputBaseFilename=NetStar-Launcher-Setup-{#AppVersion}
Compression=lzma2/max
SolidCompression=yes
; The wizard is dark to match the launcher it installs.
WizardStyle=modern dark
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
; The Ninite run installs for every user and the app goes under Program Files, so this is an
; all-users install.
PrivilegesRequired=admin
UninstallDisplayIcon={app}\{#ElectronExe}
SetupLogging=yes
CloseApplications=yes

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"; Flags: checkedonce
Name: "recomps"; Description: "Install RecompLauncher (it gets a launcher tile on the Games tab)"; GroupDescription: "Extra programs:"; Flags: checkedonce

[Files]
; The launcher itself.
Source: "..\package.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\build-info.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\electron\*"; DestDir: "{app}\electron"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\src\*"; DestDir: "{app}\src"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\assets\*"; DestDir: "{app}\assets"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\vendor\*"; DestDir: "{app}\vendor"; Flags: ignoreversion recursesubdirs createallsubdirs
; Runtime dependencies and the Electron runtime the launcher and its programs both run on.
Source: "..\node_modules\*"; DestDir: "{app}\node_modules"; Flags: ignoreversion recursesubdirs createallsubdirs

; The helpers the launcher starts while it runs. electron\windows.js, winkey.js and desktop-click.js
; find them through app.getAppPath(), which is this folder, so the window list, the Windows-key hook
; and the desktop right-click hook are dead in an install that leaves the folder out. Only the .ps1
; files ship: the harvest and build scripts beside them are for a working machine and never run from
; an install, so a new helper is picked up here without naming it.
Source: "..\scripts\*.ps1"; DestDir: "{app}\scripts"; Flags: ignoreversion

; NetStar Remote on its own, run with node when the shell is not up. It loads the server from
; electron\netstar-remote.js, so it sits at the top of the app folder beside package.json.
Source: "..\netstar-remote.js"; DestDir: "{app}"; Flags: ignoreversion

; The programs that live beside the launcher, each its own app folder started with that runtime.
; A program's own node_modules is left out: it holds a copy of Electron that this installer already
; ships at the top level, which is what those programs find when they start. createallsubdirs is not
; used, so skipping it leaves no empty node_modules folder behind.
; Only the Store is laid down beside the launcher: every other program — Play, Downloads and
; Escapes — is installed from it, into this same folder, and started with this same runtime. NetStar Launcher
; ROMs and NetStar Setup are gone altogether: their library, folders and wiring are screens inside
; Play now.
Source: "..\..\netstar-store\*"; DestDir: "{app}\netstar-store"; Excludes: "node_modules\*,*.log,.git\*"; Flags: ignoreversion recursesubdirs

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#ElectronExe}"; Parameters: "."; WorkingDir: "{app}"; Comment: "Launcher"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#ElectronExe}"; Parameters: "."; WorkingDir: "{app}"; Tasks: desktopicon

[InstallDelete]
; Remove the old name's shortcuts after the rename, so only NetStar Launcher stays in the menus.
Type: files; Name: "{autoprograms}\NetStar Launcher.lnk"
Type: files; Name: "{autodesktop}\NetStar Launcher.lnk"
Type: files; Name: "{autoprograms}\NetStar Shell.lnk"
Type: files; Name: "{autodesktop}\NetStar Shell.lnk"

[Run]
; The bundle from ninite.com is the free installer: /silent, /allusers and /disableautoupdate are
; Ninite Pro switches, and handed to the free one it fetches its app list and then quits without
; installing anything. Started plainly it shows its own progress window and installs the bundle,
; and this entry waits for it, so the installer's page stays up until the programs are in.
; skipifdoesntexist covers the silent install and the failed download: there is nothing to run and
; nothing to complain about, so no message box stops the install for a file that was never fetched.
Filename: "{tmp}\{#NiniteExe}"; StatusMsg: "Installing the usual programs — this part takes a few minutes…"; Flags: waituntilterminated skipifdoesntexist; Check: NiniteDownloaded
; RecompLauncher's setup is a quiet NSIS installer: /S takes it without a window and installs for
; the current user, which is %LOCALAPPDATA%\RecompLauncher — where the Games tab's RecompLauncher
; tile looks for it. Bumping its RecompLauncher without this installer is fine too: it updates itself.
Filename: "{tmp}\{#RecompExe}"; Parameters: "/S"; StatusMsg: "Installing RecompLauncher…"; Flags: waituntilterminated skipifdoesntexist; Tasks: recomps; Check: RecompDownloaded
Filename: "{app}\{#ElectronExe}"; Parameters: "."; WorkingDir: "{app}"; Description: "Start {#AppName}"; Flags: nowait postinstall skipifsilent

[Code]
var
  ExtrasPage: TDownloadWizardPage;

{ Is a launcher from this folder still running? The question is asked by the process's own path, not
  by its image name: every Electron app shares electron.exe, and only the copy in this app folder
  holds the files this setup is about to replace. A PowerShell that cannot answer says no, so an
  install on a
  machine where the query fails goes ahead the way it did before rather than being blocked. }
function LauncherRunning: Boolean;
var
  ResultCode: Integer;
  Params: String;
begin
  Result := False;
  Params := '-NoProfile -WindowStyle Hidden -Command "if (Get-Process -Name electron -ErrorAction'
    + ' SilentlyContinue | Where-Object { $_.Path -eq ''' + ExpandConstant('{app}\{#ElectronExe}')
    + ''' }) { exit 1 } else { exit 0 }"';
  if not Exec('powershell.exe', Params, '', SW_HIDE, ewWaitUntilTerminated, ResultCode) then
    Exit;
  Result := ResultCode = 1;
end;

{ A running launcher holds the Electron files this setup is about to replace. Starting the installed
  copy with --quit reaches the running instance through Electron's single-instance channel and asks
  it to stop cleanly, which also puts Windows' taskbar back. That second process exits as soon as it
  has passed the request on — the launcher itself spends a moment stopping its helpers and handing
  the taskbar back — so Setup then waits for the launcher to really go instead of trusting the
  forwarding process and overwriting files the launcher still has open. The wait is bounded: a
  launcher that will not stop is said so here, before anything is replaced, rather than half way
  through a copy. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
  Waited: Integer;
  PollMs: Integer;
  WaitMs: Integer;
begin
  Result := '';
  if not FileExists(ExpandConstant('{app}\{#ElectronExe}')) then
    Exit;
  Exec(ExpandConstant('{app}\{#ElectronExe}'), '. --quit', ExpandConstant('{app}'), SW_HIDE,
    ewWaitUntilTerminated, ResultCode);
  PollMs := 250;
  WaitMs := 30000;
  Waited := 0;
  while LauncherRunning and (Waited < WaitMs) do
  begin
    Sleep(PollMs);
    Waited := Waited + PollMs;
  end;
  if LauncherRunning then
    Result := 'The launcher did not close, so its files cannot be replaced yet. Close the launcher and run'
      + ' this installer again.';
end;

procedure InitializeWizard;
begin
  ExtrasPage := CreateDownloadPage(
    'Getting the usual programs ready',
    'The launcher downloads the Ninite bundle, and RecompLauncher''s setup when it is ticked, and then'
    + ' installs what arrived.',
    nil);
  ExtrasPage.ShowBaseNameInsteadOfUrl := True;
end;

{ Where a download lands: the wizard's own temp folder, which is emptied after the install. }
function ExtrasFile(const Name: String): String;
begin
  Result := ExpandConstant('{tmp}\' + Name);
end;

{ A file is only treated as an installer when it really is one. These addresses answer with a web
  page as well as with the program, and starting the page would fail with a "corrupted and
  unreadable" message box after everything else had already installed. Every Windows program starts
  with MZ and such a page starts with "<!DOCTYPE", so the first two bytes tell them apart. }
function LooksLikeProgram(const Path: String): Boolean;
var
  Head: AnsiString;
begin
  Result := False;
  if not FileExists(Path) then
    Exit;
  if not LoadStringFromFile(Path, Head) then
    Exit;
  Result := (Length(Head) >= 2) and (Head[1] = 'M') and (Head[2] = 'Z');
end;

{ The extras are for a fresh PC, and a launcher updating itself runs this setup with /SILENT and no
  pages: it is already set up, so Ninite and RecompLauncher are never fetched or run again by an
  update. Their downloads happen only in the wizard, and this keeps their run entries quiet even if
  one of the files is left in the temp folder. }
function ExtrasAllowed: Boolean;
begin
  Result := not WizardSilent;
end;

{ Is there a Ninite installer to run? The download can fail, and then the usual programs simply do
  not install: the setup goes on rather than stopping for a PC that is offline. }
function NiniteDownloaded: Boolean;
begin
  Result := ExtrasAllowed and LooksLikeProgram(ExtrasFile('{#NiniteExe}'));
end;

{ The same for RecompLauncher's setup, which gives the Games tab's RecompLauncher tile its program. }
function RecompDownloaded: Boolean;
begin
  Result := ExtrasAllowed and LooksLikeProgram(ExtrasFile('{#RecompExe}'));
end;

{ A download that came back as a page instead of a program is thrown away, so the run entry below
  finds nothing to start, and the wizard says which one did not arrive. }
procedure DropBadDownload(const Name, What: String);
begin
  if LooksLikeProgram(ExtrasFile(Name)) then
    Exit;
  DeleteFile(ExtrasFile(Name));
  SuppressibleMsgBox(
    What + ' answered with a web page instead of its installer, so it was not downloaded.'
    + ' The launcher will install without it.' + #13#10 + #13#10
    + 'Run this installer again later to add it.', mbError, MB_OK, IDOK);
end;

{ The programs are fetched on the way from Ready to Install, so the wizard's own download page carries
  the progress bar. The Ninite bundle always comes, since it carries Brave; RecompLauncher's setup
  comes when its box is ticked. False means the wizard should not go on — the download was cancelled. }
function DownloadExtras: Boolean;
begin
  Result := True;
  if not ExtrasAllowed then
    Exit;

  ExtrasPage.Clear;
  { The bundle address shows the bundle; ninite.exe behind it is the installer that carries it.
    Ninite builds that installer per address, so its hash is not known here and the page verifies
    only that the whole file arrived — LooksLikeProgram then checks that it is a program at all. }
  ExtrasPage.Add('{#NiniteUrl}ninite.exe', '{#NiniteExe}', '');
  if WizardIsTaskSelected('recomps') then
    ExtrasPage.Add('{#RecompUrl}', '{#RecompExe}', '');

  ExtrasPage.Show;
  try
    try
      ExtrasPage.Download;
      DropBadDownload('{#NiniteExe}', 'Ninite');
      if WizardIsTaskSelected('recomps') then
        DropBadDownload('{#RecompExe}', 'RecompLauncher''s releases page');
    except
      if ExtrasPage.AbortedByUser then
        Result := False
      else
        SuppressibleMsgBox(
          'The programs could not be downloaded (' + GetExceptionMessage + '), so the launcher will install'
          + ' without them.' + #13#10 + #13#10
          + 'Run this installer again on a PC with a connection to add them.',
          mbError, MB_OK, IDOK);
    end;
  finally
    ExtrasPage.Hide;
  end;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if CurPageID = wpReady then
    Result := DownloadExtras;
end;
