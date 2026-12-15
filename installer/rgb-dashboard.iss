; Inno Setup script for RGB Dashboard (Windows installer).
; Build: node tools/build.js   then   iscc /DAppVersion=0.1.0 installer\rgb-dashboard.iss
; Per-user install, no admin rights needed. User settings live in %APPDATA%\RGB Dashboard and are kept on uninstall.

#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif
#define AppName "RGB Dashboard"
#define SrcDir "..\dist\RGB Dashboard"

[Setup]
AppId={{6F1B7C2E-4A8D-4E5B-9C3A-5D2E8B1F0A47}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=RGB Dashboard contributors
AppPublisherURL=https://github.com/SrCidm/rgb-dashboard
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
OutputDir=..\dist
OutputBaseFilename=RGB-Dashboard-{#AppVersion}-setup
SetupIconFile={#SrcDir}\assets\icon.ico
UninstallDisplayIcon={app}\assets\icon.ico
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
LicenseFile={#SrcDir}\LICENSE
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
es.StartupTask=Aplicar mis luces al iniciar Windows
en.StartupTask=Apply my lighting when Windows starts
es.OpenApp=Abrir RGB Dashboard
en.OpenApp=Open RGB Dashboard
es.OpenRGBNote=RGB Dashboard necesita OpenRGB (gratis). Si no lo tienes, el asistente de la app puede instalarlo por ti.
en.OpenRGBNote=RGB Dashboard needs OpenRGB (free). If you don't have it, the app's welcome wizard can install it for you.

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"
Name: "startup"; Description: "{cm:StartupTask}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "{#SrcDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#AppName}"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\tools\launch.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\assets\icon.ico"
Name: "{group}\{cm:UninstallProgram,{#AppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\tools\launch.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\assets\icon.ico"; Tasks: desktopicon
Name: "{userstartup}\{#AppName}"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\tools\launch.vbs"" background"; WorkingDir: "{app}"; IconFilename: "{app}\assets\icon.ico"; Tasks: startup

[Run]
Filename: "{sys}\wscript.exe"; Parameters: """{app}\tools\launch.vbs"""; Description: "{cm:OpenApp}"; Flags: postinstall nowait skipifsilent

[UninstallRun]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\tools\stop.ps1"""; Flags: runhidden waituntilterminated; RunOnceId: "StopServer"

[Code]
// Stop a running server before files are replaced on upgrade.
procedure CurStepChanged(CurStep: TSetupStep);
var
  ResultCode: Integer;
begin
  if (CurStep = ssInstall) and FileExists(ExpandConstant('{app}\tools\stop.ps1')) then
    Exec('powershell.exe', '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + ExpandConstant('{app}\tools\stop.ps1') + '"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID = wpFinished then
    WizardForm.FinishedLabel.Caption := WizardForm.FinishedLabel.Caption + #13#10#13#10 + CustomMessage('OpenRGBNote');
end;
