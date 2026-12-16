# Installs the setup wizard silently on a Windows CI machine and checks it end
# to end: fresh install, the server running and answering, loopback-only by
# default, an update that keeps the data and login, and an uninstall that
# keeps the data. Run by .github/workflows/windows-installer.yml.
#
#   pwsh windows/ci/smoke-test.ps1 -Installer dist\FourthDiscipline-Setup.exe -Version 1.2.3
param(
    [Parameter(Mandatory)] [string] $Installer,
    [Parameter(Mandatory)] [string] $Version
)
$ErrorActionPreference = 'Stop'

$App = Join-Path $env:LOCALAPPDATA 'Programs\FourthDiscipline'
$Data = Join-Path $env:LOCALAPPDATA 'FourthDiscipline\data'
$ConfigPath = Join-Path $Data 'configs\config.json'
$LogPath = Join-Path $Data 'logs\server.log'
$Menu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Fourth Discipline'
$Startup = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\Fourth Discipline.lnk'
$Port = 8091
$Installer = (Resolve-Path $Installer).Path

function Fail([string] $Message) {
    # ::error:: lines become annotations, readable without the full log.
    Write-Host "::error::$Message"
    if (Test-Path $LogPath) {
        Get-Content $LogPath -Tail 30 | ForEach-Object { Write-Host "::error::server.log: $_" }
    }
    Get-ChildItem -Filter 'setup-*.log' -ErrorAction SilentlyContinue | ForEach-Object {
        Get-Content $_ -Tail 15 | ForEach-Object { Write-Host "::error::setup log: $_" }
    }
    exit 1
}
function Step([string] $Name) { Write-Host "`n=== $Name" }

function Install([string] $LogName) {
    $p = Start-Process $Installer -Wait -PassThru -ArgumentList @(
        '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=$LogName",
        "/PORT=$Port", '/NETWORK=0', '/USERNAME=ci')
    if ($p.ExitCode -ne 0) { Fail "installer exited with $($p.ExitCode)" }
}

function Config { Get-Content $ConfigPath -Raw | ConvertFrom-Json }

function Get-Url([string] $Path, [switch] $NoAuth) {
    $headers = @{}
    if (-not $NoAuth) {
        $c = Config
        $pair = [Text.Encoding]::UTF8.GetBytes("$($c.access_username):$($c.access_password)")
        $headers['Authorization'] = 'Basic ' + [Convert]::ToBase64String($pair)
    }
    Invoke-WebRequest "http://127.0.0.1:$Port$Path" -Headers $headers -SkipHttpErrorCheck -TimeoutSec 15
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

Step 'Fresh install'
Install 'setup-1.log'
foreach ($f in 'python\python.exe', 'python\pythonw.exe', 'launcher.py', 'app\index.html',
               'app\src\python\server.py', 'app\src\js\app.js', 'app\vendor\tzdata\__init__.py') {
    if (-not (Test-Path (Join-Path $App $f))) { Fail "missing after install: $f" }
}
$installed = (Get-Content (Join-Path $App 'version.txt') -Raw).Trim()
if ($installed -ne $Version) { Fail "version.txt is '$installed', expected '$Version'" }
$c = Config
if ($c.port -ne $Port) { Fail "config port is $($c.port), expected $Port" }
if ($c.bind_address -ne '127.0.0.1') { Fail "bind_address is '$($c.bind_address)', expected 127.0.0.1" }
if ($c.access_username -ne 'ci' -or $c.access_password.Length -lt 12) { Fail 'login not written to config.json' }
foreach ($l in (Join-Path $Menu 'Fourth Discipline.lnk'), (Join-Path $Menu 'Stop Fourth Discipline.lnk'), $Startup) {
    if (-not (Test-Path $l)) { Fail "missing shortcut: $l" }
}
Write-Host "installed $installed; config, shortcuts and files present"

Step 'Server starts and answers'
if ((Launcher 'start') -ne 0) { Fail 'launcher start failed' }
Wait-Listening $true
$r = Get-Url '/'
if ($r.StatusCode -ne 200) { Fail "GET / returned $($r.StatusCode)" }
$r = Get-Url '/app.js'
if ($r.StatusCode -ne 200) { Fail "GET /app.js returned $($r.StatusCode)" }
$r = Get-Url '/' -NoAuth
if ($r.StatusCode -ne 401) { Fail "GET / without a login returned $($r.StatusCode), expected 401" }
$u = (Get-Url '/api/update/status').Content | ConvertFrom-Json
if ($u.mode -ne 'windows' -or $u.version -ne $Version) { Fail "update status: mode '$($u.mode)', version '$($u.version)'" }
$conn = (Get-Url '/api/connectors').Content | ConvertFrom-Json
if ($conn.connectors.Count -ne 3) { Fail "expected 3 connectors, got $($conn.connectors.Count)" }
$listen = Get-NetTCPConnection -LocalPort $Port -State Listen
$exposed = @($listen | Where-Object { $_.LocalAddress -ne '127.0.0.1' })
if ($exposed.Count -gt 0) { Fail "listening beyond loopback: $($exposed.LocalAddress -join ', ')" }
$tz = & (Join-Path $App 'python\python.exe') -c "import sys; sys.path.insert(0, r'$App\app\vendor'); from zoneinfo import ZoneInfo; print(ZoneInfo('America/New_York'))"
if ($tz -ne 'America/New_York') { Fail "bundled tzdata not usable: $tz" }
Write-Host 'server answers, login required, loopback only, Windows update mode, tzdata OK'

Step 'Update (reinstall) keeps data and login, restarts the server'
$password = (Config).access_password
Set-Content (Join-Path $Data 'secrets\sentinel.txt') 'keep me'
Install 'setup-2.log'
if ((Config).access_password -ne $password) { Fail 'update changed the login' }
if (-not (Test-Path (Join-Path $Data 'secrets\sentinel.txt'))) { Fail 'update lost a data file' }
Wait-Listening $true
if ((Get-Url '/').StatusCode -ne 200) { Fail 'server not answering after the update' }
Write-Host 'data and login kept; server running again'

Step 'Stop'
if ((Launcher 'stop') -ne 0) { Fail 'launcher stop failed' }
Wait-Listening $false
Write-Host 'stopped'

Step 'Uninstall keeps the data'
if ((Launcher 'start') -ne 0) { Fail 'launcher start failed before uninstall' }
Wait-Listening $true
$p = Start-Process (Join-Path $App 'unins000.exe') -Wait -PassThru -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'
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
