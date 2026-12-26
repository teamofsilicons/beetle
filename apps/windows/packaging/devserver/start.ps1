# The dev server on the build machine, with stand-in models: started once, and left running for the steps after.
param([Parameter(Mandatory)][string]$Out, [int]$Port = 4747)
$ErrorActionPreference = 'Stop'
function Up { try { Invoke-RestMethod "http://127.0.0.1:$Port/api/me" -TimeoutSec 5 | Out-Null; $true } catch { $false } }
if (Up) { return }
$root = (Resolve-Path "$PSScriptRoot/../../../..").Path
New-Item -ItemType Directory -Force $Out | Out-Null
$Out = (Resolve-Path $Out).Path
# The server is written for Linux and macOS: what little Windows lacks is filled in for this run only.
Copy-Item "$PSScriptRoot/sitecustomize.py" (python -c "import sysconfig; print(sysconfig.get_paths()['purelib'])")
$env:BEETLE_DEV = '1'; $env:BEETLE_FAKE_OMNI = '1'; $env:BEETLE_PORT = "$Port"; $env:BEETLE_DATA = "$env:RUNNER_TEMP\beetle-data"; $env:BEETLE_PYTHON = 'python'; $env:BEETLE_INTERPRETER = "$PSScriptRoot\check.py"
$log = Join-Path $Out "server$(if (Test-Path "$Out/server.txt") { '-again' })"
Start-Process node -WorkingDirectory $root -ArgumentList '-r', './apps/windows/packaging/devserver/windows.cjs', 'server/index.js' -RedirectStandardOutput "$log.txt" -RedirectStandardError "$log.err.txt"
# Its pages, on the port after it: the viewer in a document's window is one.
Start-Process node -WorkingDirectory $root -ArgumentList 'pages/index.js' -RedirectStandardOutput "$log-pages.txt" -RedirectStandardError "$log-pages.err.txt"
foreach ($i in 1..60) { if (Up) { return }; Start-Sleep 1 }
Get-Content "$log.txt", "$log.err.txt"
throw 'The dev server did not start.'
