# Runs on a Windows build machine, as an ordinary account made for it: the tests that need Windows,
# and a walk through the whole app against a local dev server, with a picture of each page.
# The machine's own account is an administrator, and for one of those Beetle rightly runs nothing.
param([Parameter(Mandatory)][string]$Tests, [Parameter(Mandatory)][string]$App, [Parameter(Mandatory)][string]$Out, [int]$Port = 4747)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Out | Out-Null
$Tests, $App, $Out = $Tests, $App, $Out | ForEach-Object { (Resolve-Path $_).Path }

$name = 'beetle-ci'
$bytes = [byte[]]::new(18); [Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
$word = [Convert]::ToBase64String($bytes) + 'a1!'
# `net user`, as PowerShell 7's own commands for local accounts do not load in every version of it.
net user $name /delete 2>$null | Out-Null
net user $name $word /add /Y | Out-Null
if ($LASTEXITCODE) { throw 'No ordinary account could be made.' }
$who = [pscredential]::new("$env:COMPUTERNAME\$name", (ConvertTo-SecureString $word -AsPlainText -Force))
icacls $Out /grant "${name}:(OI)(CI)F" /T /Q | Out-Null
icacls $Tests /grant "${name}:(OI)(CI)RX" /T /Q | Out-Null
icacls $App /grant "${name}:(OI)(CI)RX" /T /Q | Out-Null
# LiveKit's server, for the calls (BEETLE_LIVEKIT): without it those tests are left out, which a build machine must not do.
if (-not (Test-Path "$env:BEETLE_LIVEKIT")) { throw 'BEETLE_LIVEKIT names no livekit-server.' }
icacls (Split-Path $env:BEETLE_LIVEKIT) /grant "${name}:(OI)(CI)RX" /T /Q | Out-Null

# Its own folders, whatever was handed down from this account, and nothing of the build's.
$own = @'
$ErrorActionPreference = 'Continue'
$env:PSModulePath = "$env:ProgramFiles\WindowsPowerShell\Modules;$env:SystemRoot\system32\WindowsPowerShell\v1.0\Modules"
$me = [Security.Principal.WindowsIdentity]::GetCurrent()
Get-ChildItem Env: | Where-Object Name -match '^(GITHUB|ACTIONS|RUNNER|INPUT)_' | ForEach-Object { Remove-Item "Env:$($_.Name)" -ErrorAction SilentlyContinue }
$env:USERPROFILE = (Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\$($me.User.Value)").ProfileImagePath
$env:USERNAME = $me.Name.Split('\')[-1]
$env:HOMEDRIVE = $env:USERPROFILE.Substring(0, 2); $env:HOMEPATH = $env:USERPROFILE.Substring(2)
$env:APPDATA = "$env:USERPROFILE\AppData\Roaming"; $env:LOCALAPPDATA = "$env:USERPROFILE\AppData\Local"
$env:TEMP = $env:TMP = "$env:LOCALAPPDATA\Temp"
New-Item -ItemType Directory -Force $env:TEMP | Out-Null
'@

function As-Person([string]$Label, [string]$Script, [int]$Minutes) {
  $file = Join-Path $Out "$Label.ps1"
  "$own`n$Script" | Set-Content -Encoding utf8 $file
  $p = Start-Process powershell.exe -Credential $who -LoadUserProfile -WorkingDirectory $Out -WindowStyle Hidden -PassThru `
    -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$file`"" -RedirectStandardOutput "$Out\$Label.txt" -RedirectStandardError "$Out\$Label.err.txt"
  $null = $p.Handle
  $ended = $p.WaitForExit($Minutes * 60000)
  if (-not $ended) { taskkill /T /F /PID $p.Id | Out-Null }
  Get-Content "$Out\$Label.txt", "$Out\$Label.err.txt" -ErrorAction SilentlyContinue | Write-Host
  Remove-Item $file
  if (-not $ended) { Write-Host "::error::$Label took longer than $Minutes minutes"; return 99 }
  return $p.ExitCode
}

$dotnet = (Get-Command dotnet).Source
$null = As-Person 'lab' "`$env:BEETLE_LAB = '$Out\seen.txt'; & '$dotnet' vstest '$Tests\Beetle.App.Tests.dll' --TestCaseFilter:'FullyQualifiedName~LabTests'" 12; Get-Content "$Out\seen.txt"
$tested = As-Person 'windows-tests' "`$env:BEETLE_LIVEKIT = '$env:BEETLE_LIVEKIT'; `$env:BEETLE_PROOF = '$Out\pictures'; & '$dotnet' vstest '$Tests\Beetle.App.Tests.dll' --logger:'console;verbosity=normal' --logger:'trx;LogFileName=$Out\windows-tests.trx' --ResultsDirectory:'$Out'; exit `$LASTEXITCODE" 20
$looked = As-Person 'look' @"
`$env:BEETLE_SERVER = 'http://127.0.0.1:$Port'
`$env:BEETLE_HOME = Join-Path `$env:LOCALAPPDATA 'BeetleLook'
`$p = Start-Process '$App\Beetle.exe' -ArgumentList '--shots', '"$Out\pictures"' -PassThru
`$null = `$p.Handle
`$ended = `$p.WaitForExit(300000)
if (-not `$ended) { Stop-Process -Id `$p.Id -Force; 'It did not finish.' }
# What went wrong, as Beetle wrote it for itself, and how far it came.
Get-Content '$Out\pictures\reached.txt', "`$env:BEETLE_HOME\Private\errors.txt", '$Out\pictures\log.txt' -ErrorAction SilentlyContinue
if (-not `$ended) { exit 98 }
exit `$p.ExitCode
"@ 7
net user $name /delete | Out-Null
Write-Host "Windows tests: $tested. The walk through the app: $looked."
if ($tested -or $looked) { exit 1 }
