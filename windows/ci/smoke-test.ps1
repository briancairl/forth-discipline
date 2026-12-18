# Installs the setup wizard silently on a Windows CI machine and checks it end
# to end: fresh install of an older build (no account yet), creating the
# account in the app the way a user does on this computer (no setup code),
# the server running and answering, loopback-only by default, password reset,
# the app's one-click update to this build (from a local stand-in for GitHub),
# a reinstall that keeps the data and account, and an uninstall that keeps
# the data. Run by .github/workflows/windows-installer.yml.
#
#   pwsh windows/ci/smoke-test.ps1 -Installer dist\FourthDiscipline-Setup.exe -Version 1.2.3 `
#        -OldInstaller dist-old\FourthDiscipline-Setup.exe -OldVersion 0.0.0-ci
param(
    [Parameter(Mandatory)] [string] $Installer,
    [Parameter(Mandatory)] [string] $Version,
    [Parameter(Mandatory)] [string] $OldInstaller,
    [Parameter(Mandatory)] [string] $OldVersion
)
$ErrorActionPreference = 'Stop'

$App = Join-Path $env:LOCALAPPDATA 'Programs\FourthDiscipline'
$Data = Join-Path $env:LOCALAPPDATA 'FourthDiscipline\data'
$ConfigPath = Join-Path $Data 'configs\config.json'
$AuthPath = Join-Path $Data 'secrets\auth.json'
$LogPath = Join-Path $Data 'logs\server.log'
$Menu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Fourth Discipline'
$Startup = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\Fourth Discipline.lnk'
$Port = 8091
$Installer = (Resolve-Path $Installer).Path
$OldInstaller = (Resolve-Path $OldInstaller).Path
$ProgressPath = Join-Path $Data 'caches\update_progress.json'
$UpdateLog = Join-Path $Data 'logs\update-install.log'

function Fail([string] $Message) {
    # ::error:: lines become annotations, readable without the full log.
    Write-Host "::error::$Message"
    if (Test-Path $LogPath) {
        Get-Content $LogPath -Tail 30 | ForEach-Object { Write-Host "::error::server.log: $_" }
    }
    if (Test-Path $ProgressPath) { Write-Host "::error::update progress: $(Get-Content $ProgressPath -Raw)" }
    if (Test-Path $UpdateLog) {
        Get-Content $UpdateLog -Tail 15 | ForEach-Object { Write-Host "::error::update-install.log: $_" }
    }
    Get-ChildItem -Filter 'setup-*.log' -ErrorAction SilentlyContinue | ForEach-Object {
        Get-Content $_ -Tail 15 | ForEach-Object { Write-Host "::error::setup log: $_" }
    }
    exit 1
}
function Step([string] $Name) { Write-Host "`n=== $Name" }

# Waits for the process itself only. (Start-Process -Wait would also wait for
# its descendants, and an update restarts the server, which never exits.)
function Run-And-Wait([string] $Exe, [string[]] $Arguments, [int] $Seconds = 300) {
    $p = Start-Process $Exe -ArgumentList $Arguments -PassThru
    if (-not $p.WaitForExit($Seconds * 1000)) { Fail "$(Split-Path $Exe -Leaf) still running after $Seconds s" }
    return $p.ExitCode
}

function Install([string] $Exe, [string] $LogName) {
    $code = Run-And-Wait $Exe @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=$LogName",
                                "/PORT=$Port", '/NETWORK=0')
    if ($code -ne 0) { Fail "installer exited with $code" }
}

function Config { Get-Content $ConfigPath -Raw | ConvertFrom-Json }
function Account { (Get-Content $AuthPath -Raw | ConvertFrom-Json).account }

# The app's own sign-in (cookie session). $script:Web holds the session.
$script:Web = $null
function Sign-In([string] $User, [string] $Password) {
    $body = @{ username = $User; password = $Password } | ConvertTo-Json
    $r = Invoke-WebRequest "http://127.0.0.1:$Port/api/auth/signin" -Method Post -Body $body `
        -ContentType 'application/json' -SessionVariable session -SkipHttpErrorCheck -TimeoutSec 30
    if ($r.StatusCode -eq 200) { $script:Web = $session }
    return $r.StatusCode
}

function Get-Url([string] $Path, [switch] $NoAuth) {
    # MaximumRedirection 0 returns a redirect as is (to check it), and also
    # reports "maximum redirection exceeded": ignore that, keep the response.
    $params = @{ Uri = "http://127.0.0.1:$Port$Path"; SkipHttpErrorCheck = $true; TimeoutSec = 15
                 MaximumRedirection = 0; ErrorAction = 'SilentlyContinue' }
    if (-not $NoAuth) { $params['WebSession'] = $script:Web }
    Invoke-WebRequest @params
}

function Wait-Listening([bool] $Up, [int] $Seconds = 30) {
    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
        $open = [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
        if ($open -eq $Up) { return }
        Start-Sleep -Milliseconds 500
    }
    Fail "port ${Port}: expected $(if ($Up) {'listening'} else {'closed'}) after $Seconds s"
}

function Launcher([string] $Command) {
    # Out-Host: whatever it prints must not become part of the return value.
    & (Join-Path $App 'python\python.exe') (Join-Path $App 'launcher.py') $Command | Out-Host
    return $LASTEXITCODE
}

Step "Fresh install (older build $OldVersion)"
Install $OldInstaller 'setup-1.log'
foreach ($f in 'python\python.exe', 'python\pythonw.exe', 'launcher.py', 'app\index.html',
               'app\src\python\server.py', 'app\src\js\app.js', 'app\vendor\tzdata\__init__.py') {
    if (-not (Test-Path (Join-Path $App $f))) { Fail "missing after install: $f" }
}
$installed = (Get-Content (Join-Path $App 'version.txt') -Raw).Trim()
if ($installed -ne $OldVersion) { Fail "version.txt is '$installed', expected '$OldVersion'" }
$c = Config
if ($c.port -ne $Port) { Fail "config port is $($c.port), expected $Port" }
if ($c.bind_address -ne '127.0.0.1') { Fail "bind_address is '$($c.bind_address)', expected 127.0.0.1" }
if ($c.PSObject.Properties.Name -contains 'access_password') { Fail 'config.json holds a plain-text password' }
if ((Test-Path $AuthPath) -and (Account)) { Fail 'an account exists before the user created one' }
foreach ($l in (Join-Path $Menu 'Fourth Discipline.lnk'), (Join-Path $Menu 'Stop Fourth Discipline.lnk'),
               (Join-Path $Menu 'Reset Fourth Discipline password.lnk'), $Startup) {
    if (-not (Test-Path $l)) { Fail "missing shortcut: $l" }
}
Write-Host "installed $installed; config, shortcuts and files present"

Step 'Server starts; sign-in required'
if ((Launcher 'start') -ne 0) { Fail 'launcher start failed' }
Wait-Listening $true
$r = Get-Url '/' -NoAuth
if ($r.StatusCode -ne 302 -or "$($r.Headers.Location)" -notmatch '/signin') { Fail "GET / signed out: $($r.StatusCode) $($r.Headers.Location), expected a redirect to /signin" }
$r = Get-Url '/signin' -NoAuth
if ($r.StatusCode -ne 200) { Fail "GET /signin returned $($r.StatusCode) (sign-in page not bundled?)" }
$r = Get-Url '/api/connectors' -NoAuth
if ($r.StatusCode -ne 401) { Fail "GET /api/connectors signed out returned $($r.StatusCode), expected 401" }

Step 'Create the account in the app, on this computer (no setup code)'
$out = & (Join-Path $App 'python\python.exe') (Join-Path $App 'launcher.py') 'reset-password'
if ($LASTEXITCODE -eq 0) { Fail "reset-password with no account should refuse, said: $out" }
$state = (Get-Url '/api/auth/state' -NoAuth).Content | ConvertFrom-Json
if ($state.mode -ne 'setup' -or $state.codeRequired -ne $false) { Fail "auth state on this computer: mode '$($state.mode)', codeRequired '$($state.codeRequired)'" }
# Through a proxy it isn't "this computer": the setup code is still required.
$proxied = Invoke-WebRequest "http://127.0.0.1:$Port/api/auth/state" -Headers @{ 'X-Forwarded-For' = '203.0.113.9' } -SkipHttpErrorCheck
if (($proxied.Content | ConvertFrom-Json).codeRequired -ne $true) { Fail 'a proxied request was treated as this computer' }
$body = @{ username = 'ci'; password = 'first-password-1' } | ConvertTo-Json
$r = Invoke-WebRequest "http://127.0.0.1:$Port/api/auth/setup" -Method Post -Body $body -ContentType 'application/json' `
    -SessionVariable created -SkipHttpErrorCheck
if ($r.StatusCode -ne 200) { Fail "creating the account returned $($r.StatusCode): $($r.Content)" }
$script:Web = $created
if ((Get-Url '/').StatusCode -ne 200) { Fail 'not signed in after creating the account' }
$a = Account
if ($a.username -ne 'ci' -or -not $a.password_hash) { Fail "account: user '$($a.username)', hash present: $([bool]$a.password_hash)" }
$state = (Get-Url '/api/auth/state' -NoAuth).Content | ConvertFrom-Json
if ($state.mode -ne 'signin') { Fail "after setup the state is '$($state.mode)', expected signin" }

Step 'Reset password (what the Start menu shortcut runs), then sign in'
$out = & (Join-Path $App 'python\python.exe') (Join-Path $App 'launcher.py') 'reset-password'
if ($LASTEXITCODE -ne 0) { Fail "reset-password failed: $out" }
$reset = $out | ConvertFrom-Json
if ($reset.username -ne 'ci' -or $reset.password.Length -lt 12) { Fail "reset-password answered: $out" }
if (Get-ChildItem $Data -Recurse -File | Select-String -Pattern $reset.password -SimpleMatch -List) { Fail 'the password is stored in plain text' }
if ((Sign-In 'ci' 'wrong-password') -ne 401) { Fail 'a wrong password was accepted' }
if ((Sign-In 'ci' $reset.password) -ne 200) { Fail 'sign-in with the new password failed' }
$r = Get-Url '/'
if ($r.StatusCode -ne 200) { Fail "GET / signed in returned $($r.StatusCode)" }
$r = Get-Url '/app.js'
if ($r.StatusCode -ne 200) { Fail "GET /app.js returned $($r.StatusCode)" }
$u = (Get-Url '/api/update/status').Content | ConvertFrom-Json
if ($u.mode -ne 'windows' -or $u.version -ne $OldVersion) { Fail "update status: mode '$($u.mode)', version '$($u.version)'" }
$conn = (Get-Url '/api/connectors').Content | ConvertFrom-Json
$connIds = ($conn.connectors | ForEach-Object { $_.id } | Sort-Object) -join ','
$wantIds = 'anthropic,intervals,macrosfirst,strava'
if ($connIds -ne $wantIds) { Fail "expected connectors $wantIds, got $connIds" }
$listen = Get-NetTCPConnection -LocalPort $Port -State Listen
$exposed = @($listen | Where-Object { $_.LocalAddress -ne '127.0.0.1' })
if ($exposed.Count -gt 0) { Fail "listening beyond loopback: $($exposed.LocalAddress -join ', ')" }
$tz = & (Join-Path $App 'python\python.exe') -c "import sys; sys.path.insert(0, r'$App\app\vendor'); from zoneinfo import ZoneInfo; print(ZoneInfo('America/New_York'))"
if ($tz -ne 'America/New_York') { Fail "bundled tzdata not usable: $tz" }
Write-Host 'account created in the app, reset and sign-in work, password hashed, loopback only, Windows update mode, tzdata OK'

Step "One-click update in the app: $OldVersion -> $Version"
# A stand-in for GitHub's API and release downloads, offering this build.
$fake = Join-Path ([IO.Path]::GetTempPath()) 'fake-github'
$rel = Join-Path $fake 'repos\ci\test\releases'
New-Item -ItemType Directory -Force $rel, (Join-Path $fake 'dl') | Out-Null
Copy-Item $Installer (Join-Path $fake 'dl\FourthDiscipline-Setup.exe')
$sha = (Get-FileHash $Installer -Algorithm SHA256).Hash.ToLower()
"$sha  FourthDiscipline-Setup.exe" | Set-Content -NoNewline (Join-Path $fake 'dl\FourthDiscipline-Setup.exe.sha256')
$ghPort = 8770
$gh = "http://127.0.0.1:$ghPort"
@{ tag_name = "v$Version"; html_url = "$gh/notes"; body = 'CI build'; published_at = '2026-01-01T00:00:00Z'
   assets = @(
     @{ name = 'FourthDiscipline-Setup.exe'; size = (Get-Item $Installer).Length; browser_download_url = "$gh/dl/FourthDiscipline-Setup.exe" },
     @{ name = 'FourthDiscipline-Setup.exe.sha256'; browser_download_url = "$gh/dl/FourthDiscipline-Setup.exe.sha256" }) } |
    ConvertTo-Json -Depth 5 | Set-Content (Join-Path $rel 'latest')
$ghProc = Start-Process python -ArgumentList '-m', 'http.server', $ghPort, '--bind', '127.0.0.1', '--directory', $fake -PassThru
$deadline = (Get-Date).AddSeconds(20)
while ((Get-Date) -lt $deadline) {
    try { if ((Invoke-WebRequest "$gh/repos/ci/test/releases/latest" -TimeoutSec 2).StatusCode -eq 200) { break } } catch { }
    Start-Sleep -Milliseconds 300
}
# The server (and the updater and installer it starts) use the stand-in.
$env:EB_UPDATE_REPO = 'ci/test'
$env:EB_UPDATE_API = $gh
$env:EB_UPDATE_DOWNLOAD_PREFIX = "$gh/dl/"
if ((Launcher 'stop') -ne 0) { Fail 'launcher stop failed before the update' }
Wait-Listening $false
if ((Launcher 'start') -ne 0) { Fail 'launcher start failed before the update' }
Wait-Listening $true

$hash = (Account).password_hash
Set-Content (Join-Path $Data 'secrets\one-click.txt') 'keep me'
$post = @{ Method = 'Post'; WebSession = $script:Web; SkipHttpErrorCheck = $true; ContentType = 'application/json'; Body = '{}'; TimeoutSec = 60 }
$check = (Invoke-WebRequest "http://127.0.0.1:$Port/api/update/check" @post).Content | ConvertFrom-Json
if (-not $check.check.available -or $check.check.latest -ne $Version) { Fail "update check: $($check | ConvertTo-Json -Depth 4 -Compress)" }
$r = Invoke-WebRequest "http://127.0.0.1:$Port/api/update" @post
if ($r.StatusCode -ne 200) { Fail "Update now returned $($r.StatusCode): $($r.Content)" }
# The server stops for the install and the new version starts.
$deadline = (Get-Date).AddSeconds(300)
$st = $null
while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 2
    try { $st = (Invoke-WebRequest "http://127.0.0.1:$Port/api/update/status" -WebSession $script:Web -TimeoutSec 5).Content | ConvertFrom-Json } catch { $st = $null; continue }
    if ($st.version -eq $Version) { break }
    if ($st.progress.state -eq 'failed') { Fail "the update failed: $($st.progress.error)" }
}
if (-not $st -or $st.version -ne $Version) { Fail "still on '$($st.version)' after the one-click update, expected '$Version'" }
if ($st.progress.state -ne 'updated') { Fail "update progress is '$($st.progress.state)', expected 'updated'" }
if ((Get-Content (Join-Path $App 'version.txt') -Raw).Trim() -ne $Version) { Fail 'version.txt not updated' }
if (-not (Test-Path $UpdateLog)) { Fail 'no update-install.log' }
if ((Account).password_hash -ne $hash) { Fail 'the update changed the account' }
if (-not (Test-Path (Join-Path $Data 'secrets\one-click.txt'))) { Fail 'the update lost a data file' }
if ((Get-Url '/').StatusCode -ne 200) { Fail 'session not accepted after the one-click update' }
Stop-Process -Id $ghProc.Id -ErrorAction SilentlyContinue
Remove-Item Env:EB_UPDATE_REPO, Env:EB_UPDATE_API, Env:EB_UPDATE_DOWNLOAD_PREFIX
Write-Host "updated in the app to $Version; server back, data, account and session kept"

Step 'Update (reinstall) keeps data and account, restarts the server'
$hash = (Account).password_hash
Set-Content (Join-Path $Data 'secrets\sentinel.txt') 'keep me'
Install $Installer 'setup-2.log'
if ((Account).password_hash -ne $hash) { Fail 'update changed the account' }
if (-not (Test-Path (Join-Path $Data 'secrets\sentinel.txt'))) { Fail 'update lost a data file' }
Wait-Listening $true
if ((Get-Url '/').StatusCode -ne 200) { Fail 'still-signed-in session not accepted after the update' }
if ((Sign-In 'ci' $reset.password) -ne 200) { Fail 'sign-in failed after the update' }
Write-Host 'data and account kept; server running again; still signed in'

Step 'Stop'
if ((Launcher 'stop') -ne 0) { Fail 'launcher stop failed' }
Wait-Listening $false
Write-Host 'stopped'

Step 'Uninstall keeps the data'
if ((Launcher 'start') -ne 0) { Fail 'launcher start failed before uninstall' }
Wait-Listening $true
Run-And-Wait (Join-Path $App 'unins000.exe') @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART') | Out-Null
# The uninstaller re-launches itself from a temp copy and returns at once: wait for it.
$deadline = (Get-Date).AddSeconds(90)
while ((Test-Path $App) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
if (Test-Path $App) { Fail "app folder still there after uninstall: $(Get-ChildItem $App -Recurse | Select-Object -First 5)" }
if (Test-Path $Menu) { Fail 'Start menu folder still there after uninstall' }
if (Test-Path $Startup) { Fail 'startup shortcut still there after uninstall' }
if (-not (Test-Path $ConfigPath)) { Fail 'uninstall deleted the data (a silent uninstall must keep it)' }
Wait-Listening $false
Write-Host 'app, shortcuts and server gone; data kept'

Write-Host "`nAll checks passed."
