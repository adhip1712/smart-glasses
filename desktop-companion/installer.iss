#ifndef AppVersion
  #define AppVersion "3.9.1"
#endif

[Setup]
AppId={{B8BFEA31-2D7E-4F4B-AF72-0D3A9C8D72A1}
AppName=Visionary Nexus Windows Companion
AppVersion={#AppVersion}
AppPublisher=Visionary Nexus
DefaultDirName={localappdata}\Programs\Visionary Nexus Companion
DefaultGroupName=Visionary Nexus
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesInstallIn64BitMode=x64
OutputDir=release
OutputBaseFilename=VisionaryNexusCompanion-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=force
RestartApplications=no
UninstallDisplayIcon={app}\VisionaryNexusCompanion.exe
SetupLogging=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional shortcuts:"; Flags: unchecked

[Files]
Source: "dist\VisionaryNexusCompanion\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Windows Companion"; Filename: "{app}\VisionaryNexusCompanion.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\Visionary Nexus Windows Companion"; Filename: "{app}\VisionaryNexusCompanion.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "VisionaryNexusCompanion"; ValueData: """{app}\VisionaryNexusCompanion.exe"""; Flags: uninsdeletevalue

[Run]
Filename: "{app}\VisionaryNexusCompanion.exe"; Description: "Launch Visionary Nexus Windows Companion"; Flags: nowait postinstall
