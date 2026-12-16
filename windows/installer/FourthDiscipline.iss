; Fourth Discipline: Windows setup wizard (Inno Setup 6.3 or later).
;
; Built by .github/workflows/windows-installer.yml, which stages the files and runs:
;   ISCC /DAppVersion=1.2.3 /DStageDir=<staged dir> /O<output dir> windows\installer\FourthDiscipline.iss
; The staged dir holds python\ (bundled Python), app\ (the app) and launcher.py.
;
; Installs per user, without admin rights:
;   app   %LOCALAPPDATA%\Programs\FourthDiscipline   (replaced on every update)
;   data  %LOCALAPPDATA%\FourthDiscipline\data       (never touched by an update)
;
; Silent install, as CI does it:
;   FourthDiscipline-Setup.exe /VERYSILENT /SUPPRESSMSGBOXES /PORT=8081 /NETWORK=0 /USERNAME=athlete
; A silent uninstall keeps the data.

#ifndef AppVersion
  #define AppVersion "0.0.0-dev"
#endif
#ifndef StageDir
  #define StageDir "..\..\build\windows"
#endif
#define AppName "Fourth Discipline"
#define RepoUrl "https://github.com/briancairl/forth-discipline"

[Setup]
AppId={{9F3B2E61-5C2A-4E57-9B0B-6C1E9E4A7D21}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#AppName}
AppPublisherURL={#RepoUrl}
AppSupportURL={#RepoUrl}/issues
AppUpdatesURL={#RepoUrl}/releases/latest
DefaultDirName={localappdata}\Programs\FourthDiscipline
DisableDirPage=yes
DisableProgramGroupPage=yes
UsePreviousAppDir=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=FourthDiscipline-Setup
SetupIconFile=..\..\assets\app.ico
UninstallDisplayIcon={app}\app\assets\app.ico
UninstallDisplayName={#AppName}
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
; The wizard stops the running server itself (see PrepareToInstall).
CloseApplications=no

[Messages]
WelcomeLabel2=This will install [name/ver] on your computer.%n%nFourth Discipline plans your training and sets the nutrition targets to fuel it. It runs privately on this computer and opens in your web browser; your data stays here.%n%nNo administrator rights are needed.

[Tasks]
Name: "autostart"; Description: "Start Fourth Discipline automatically when I sign in to Windows"; GroupDescription: "Starting:"
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"; Flags: unchecked

[InstallDelete]
; Updates replace the app and the bundled Python wholesale, so nothing stale
; from an older version is left behind. The data folder isn't in here.
Type: filesandordirs; Name: "{app}\app"
Type: filesandordirs; Name: "{app}\python"

[Files]
Source: "{#StageDir}\python\*"; DestDir: "{app}\python"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#StageDir}\app\*"; DestDir: "{app}\app"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#StageDir}\launcher.py"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\{#AppName}\{#AppName}"; Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\launcher.py"" open"; WorkingDir: "{app}"; IconFilename: "{app}\app\assets\app.ico"; Comment: "Open Fourth Discipline in your browser"
Name: "{autoprograms}\{#AppName}\Stop {#AppName}"; Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\launcher.py"" stop"; WorkingDir: "{app}"; IconFilename: "{app}\app\assets\app.ico"; Comment: "Stop the Fourth Discipline server"
Name: "{autoprograms}\{#AppName}\Reset {#AppName} password"; Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\launcher.py"" reset-password"; WorkingDir: "{app}"; IconFilename: "{app}\app\assets\app.ico"; Comment: "Forgot your password? Sets a new one and shows it"
Name: "{autoprograms}\{#AppName}\{#AppName} data folder"; Filename: "{localappdata}\FourthDiscipline\data"; Comment: "Your settings, connections and logs"
Name: "{autoprograms}\{#AppName}\Uninstall {#AppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\launcher.py"" open"; WorkingDir: "{app}"; IconFilename: "{app}\app\assets\app.ico"; Tasks: desktopicon
Name: "{userstartup}\{#AppName}"; Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\launcher.py"" start"; WorkingDir: "{app}"; IconFilename: "{app}\app\assets\app.ico"; Tasks: autostart

[Run]
Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\launcher.py"" open"; WorkingDir: "{app}"; Description: "Open Fourth Discipline now"; Flags: postinstall nowait skipifsilent

[UninstallRun]
Filename: "{app}\python\python.exe"; Parameters: """{app}\launcher.py"" stop"; WorkingDir: "{app}"; Flags: runhidden waituntilterminated; RunOnceId: "StopServer"

[UninstallDelete]
; Python's __pycache__ folders, written at run time.
Type: filesandordirs; Name: "{app}"

[Code]
var
  AccessPage: TInputOptionWizardPage;
  LoginPage: TInputQueryWizardPage;
  WasRunning: Boolean;
  NewLogin: Boolean;
  LoginUser, LoginPassword, LoginPort: String;

function DataDir(): String;
begin
  Result := ExpandConstant('{localappdata}\FourthDiscipline\data');
end;

function ConfigFile(): String;
begin
  Result := DataDir() + '\configs\config.json';
end;

{ An update keeps its config and account: the access and sign-in pages are only for a new install. }
function IsUpdate(): Boolean;
begin
  Result := FileExists(ConfigFile());
end;

{ Runs the launcher with the bundled python.exe, hidden, and waits for it. }
function RunLauncher(const Args: String; var ResultCode: Integer): Boolean;
begin
  Result := Exec(ExpandConstant('{app}\python\python.exe'),
                 '"' + ExpandConstant('{app}\launcher.py') + '" ' + Args,
                 ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode);
end;

{ The value of "key" in the launcher's one-line JSON answer (strings and numbers). }
function JsonValue(const Json, Key: String): String;
var
  P: Integer;
  S: String;
begin
  Result := '';
  P := Pos('"' + Key + '": ', Json);
  if P = 0 then Exit;
  S := Copy(Json, P + Length(Key) + 4, MaxInt);
  if (Length(S) > 0) and (S[1] = '"') then
  begin
    S := Copy(S, 2, MaxInt);
    Result := Copy(S, 1, Pos('"', S) - 1);
  end
  else
  begin
    P := 1;
    while (P <= Length(S)) and (S[P] <> ',') and (S[P] <> '}') do P := P + 1;
    Result := Trim(Copy(S, 1, P - 1));
  end;
end;

function ValidUsername(const S: String): Boolean;
var
  I: Integer;
begin
  Result := (Length(S) >= 1) and (Length(S) <= 32);
  for I := 1 to Length(S) do
    if not (((S[I] >= 'a') and (S[I] <= 'z')) or ((S[I] >= 'A') and (S[I] <= 'Z')) or
            ((S[I] >= '0') and (S[I] <= '9')) or (S[I] = '.') or (S[I] = '_') or (S[I] = '-')) then
      Result := False;
end;

procedure InitializeWizard();
begin
  AccessPage := CreateInputOptionPage(wpSelectTasks,
    'Who can open it', 'Choose which devices can use Fourth Discipline.',
    'Fourth Discipline runs a small web server on this computer and opens in your browser.',
    True, False);
  AccessPage.Add('Only this computer (recommended)');
  AccessPage.Add('This computer and my other devices on the same network, such as my phone. ' +
                 'Windows may ask you to allow it through the firewall.');
  if ExpandConstant('{param:NETWORK|0}') = '1' then
    AccessPage.SelectedValueIndex := 1
  else
    AccessPage.SelectedValueIndex := 0;

  LoginPage := CreateInputQueryPage(AccessPage.ID,
    'Sign-in', 'Fourth Discipline asks you to sign in, so other people and programs can''t open it.',
    'A password is generated for you and shown at the end. Your browser can remember it, and you can change it in the app.');
  LoginPage.Add('Username:', False);
  LoginPage.Add('Port (leave as is unless another program already uses it):', False);
  LoginPage.Values[0] := ExpandConstant('{param:USERNAME|athlete}');
  LoginPage.Values[1] := ExpandConstant('{param:PORT|8081}');
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := ((PageID = AccessPage.ID) or (PageID = LoginPage.ID)) and IsUpdate();
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  Port: Integer;
begin
  Result := True;
  if CurPageID = LoginPage.ID then
  begin
    if not ValidUsername(Trim(LoginPage.Values[0])) then
    begin
      MsgBox('Use 1 to 32 letters, digits, dots, dashes or underscores for the username.', mbError, MB_OK);
      Result := False;
      Exit;
    end;
    Port := StrToIntDef(Trim(LoginPage.Values[1]), 0);
    if (Port < 1024) or (Port > 65535) then
    begin
      MsgBox('The port must be a number from 1024 to 65535.', mbError, MB_OK);
      Result := False;
    end;
  end;
end;

{ Before files are replaced: stop the running server, and remember whether
  it was running so an update can start it again. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
begin
  Result := '';
  WasRunning := False;
  if FileExists(ExpandConstant('{app}\launcher.py')) and FileExists(ExpandConstant('{app}\python\python.exe')) then
  begin
    if RunLauncher('status', ResultCode) then
      WasRunning := (ResultCode = 0);
    RunLauncher('stop', ResultCode);
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ResultCode: Integer;
  Output: TExecOutput;
  Args, Json: String;
begin
  if CurStep <> ssPostInstall then Exit;
  SaveStringToFile(ExpandConstant('{app}\version.txt'), '{#AppVersion}', False);

  Args := 'init-config --port ' + IntToStr(StrToIntDef(Trim(LoginPage.Values[1]), 8081)) +
          ' --username ' + Trim(LoginPage.Values[0]);
  if AccessPage.SelectedValueIndex = 1 then Args := Args + ' --network';
  Json := '';
  if ExecAndCaptureOutput(ExpandConstant('{app}\python\python.exe'),
       '"' + ExpandConstant('{app}\launcher.py') + '" ' + Args, ExpandConstant('{app}'),
       SW_HIDE, ewWaitUntilTerminated, ResultCode, Output) and (GetArrayLength(Output.StdOut) > 0) then
    Json := Output.StdOut[0];
  NewLogin := (JsonValue(Json, 'created') = 'true');
  LoginUser := JsonValue(Json, 'username');
  LoginPassword := JsonValue(Json, 'password');
  LoginPort := JsonValue(Json, 'port');
  if (ResultCode <> 0) or (LoginUser = '') then
    Log('init-config failed (' + IntToStr(ResultCode) + '): ' + Json);

  { An update restarts a server that was running before it. }
  if WasRunning then
    Exec(ExpandConstant('{app}\python\pythonw.exe'), '"' + ExpandConstant('{app}\launcher.py') + '" start',
         ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode);
end;

procedure CurPageChanged(CurPageID: Integer);
var
  Text: String;
begin
  if CurPageID <> wpFinished then Exit;
  Text := 'Fourth Discipline is installed. It opens in your browser at http://localhost:' + LoginPort + '/';
  if NewLogin then
    Text := Text + #13#10#13#10 + 'Your sign-in (write it down, or let your browser remember it):' + #13#10 +
            '    Username:  ' + LoginUser + #13#10 +
            '    Password:  ' + LoginPassword + #13#10#13#10 +
            'Change it any time in Setup > Account. Forgot it? Start menu > Reset Fourth Discipline password.' + #13#10#13#10 +
            'Next, connect your apps in Setup > Connected Apps.'
  else if LoginUser <> '' then
    Text := Text + #13#10#13#10 + 'Your data, sign-in (' + LoginUser + ') and connections were kept.';
  WizardForm.FinishedLabel.Caption := Text;
  WizardForm.FinishedLabel.AutoSize := True;
end;

{ Uninstalling keeps the data unless the user asks to delete it too. }
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if (CurUninstallStep = usPostUninstall) and DirExists(DataDir()) and not UninstallSilent() then
    if MsgBox('Also delete your Fourth Discipline data (settings, logins, connected apps, logs)?' + #13#10#13#10 +
              DataDir() + #13#10#13#10 + 'Choose No to keep it for a later reinstall.',
              mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      DelTree(ExpandConstant('{localappdata}\FourthDiscipline'), True, True, True);
end;
