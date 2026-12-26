# Runs on a Windows build machine: the setup as a person has it, Beetle bringing itself up to date from a local
# Beetle that has a newer one, and Beetle taken off the PC while it is open.
param([Parameter(Mandatory)][string]$Setup, [Parameter(Mandatory)][string]$Newer, [Parameter(Mandatory)][string]$Out, [int]$Port = 4747)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Out | Out-Null
$Setup, $Newer, $Out = $Setup, $Newer, $Out | ForEach-Object { (Resolve-Path $_).Path }
$root = (Resolve-Path "$PSScriptRoot/../../..").Path
$at = "$env:LOCALAPPDATA\Programs\Beetle"
$exe = "$at\Beetle.exe"
function Open { @(Get-CimInstance Win32_Process -Filter "Name='Beetle.exe'" | Where-Object ExecutablePath -eq $exe) }
function Wait([string]$What, [scriptblock]$So, [int]$Seconds = 120) { foreach ($i in 1..($Seconds * 2)) { if (& $So) { "ok    $What"; return }; Start-Sleep -Milliseconds 500 }; throw "It never came: $What" }

$p = Start-Process $Setup -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=$Out\setup.txt" -PassThru -Wait
if ($p.ExitCode) { throw "The setup ended with $($p.ExitCode)." }
if (-not (Test-Path $exe)) { throw 'The setup put no Beetle.exe in its place.' }
$was = (Get-Item $exe).VersionInfo.FileVersion
"ok    set up: $was"

# As a release puts it there: the setup and what it is, in web/windows.
$v = Get-Content "$Newer\version.json" | ConvertFrom-Json
$web = "$root\web\windows"
New-Item -ItemType Directory -Force $web | Out-Null
Copy-Item "$Newer\$($v.url)", "$Newer\version.json" $web

$env:SILICON_BEETLE_BACKEND_URL = "http://127.0.0.1:$Port"
$env:BEETLE_LOOK = 'update'
$pictures = "$Out\pictures-update"
$old = Start-Process $exe -ArgumentList '--shots', "`"$pictures`"" -PassThru
$null = $old.Handle
$ended = $old.WaitForExit(300000)
Get-Content "$pictures\reached.txt", "$pictures\log.txt", "$env:LOCALAPPDATA\Beetle\Private\errors.txt" -ErrorAction SilentlyContinue
if (-not $ended) { Stop-Process -Id $old.Id -Force; throw 'Beetle did not end for its update.' }
if ($old.ExitCode) { throw "Beetle ended with $($old.ExitCode) instead of updating." }
Wait "Beetle $($v.versionName) is open" { (Open).Count -and (Get-Item $exe).VersionInfo.FileVersion -like "$($v.versionName)*" }
# It came back by itself, as the person who was signed in: their list was read by it.
Wait 'and signed in as before' { Select-String -Path "$Out\server*.err.txt" -SimpleMatch "BeetleWindows/$($v.versionName) GET /api/rail 200" -Quiet }
if ($was -like "$($v.versionName)*") { throw 'It was that one before.' }

# Taken off while it is open: it ends first, and nothing of it stays.
$u = Start-Process "$at\unins000.exe" -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', "/LOG=$Out\uninstall.txt" -PassThru -Wait
if ($u.ExitCode) { throw "Taking it off ended with $($u.ExitCode)." }
Wait 'the open Beetle has ended' { -not (Open).Count } 10
foreach ($left in $exe, "$env:LOCALAPPDATA\Beetle") { if (Test-Path $left) { Get-ChildItem $left -Recurse -Force | Select-Object -First 20 | Out-Host; throw "This stayed: $left" } }
if ((Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -ErrorAction SilentlyContinue).PSObject.Properties.Name -contains 'Beetle') { throw 'It would still open with Windows.' }
"ok    and nothing of it stayed"
