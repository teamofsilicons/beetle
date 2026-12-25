# Builds what people download: the app with everything it needs, a zip of it, its setup, their
# sha256 and version.json (what GET /api/get needs to say). Nothing is signed or sent anywhere.
# With -Version and -Code it is made as that one, with its setup only: a newer Beetle to update to (update.ps1).
param([string]$Out = "$PSScriptRoot/../artifacts", [string]$Arch = 'x64', [string]$Version, [int]$Code)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path "$PSScriptRoot/.."
[xml]$props = Get-Content "$root/Directory.Build.props"
$as = [bool]$Version
if (-not $as) {
  $Version = "$($props.Project.PropertyGroup.Version)".Trim()
  $Code = [int]"$($props.Project.PropertyGroup.BeetleVersionCode)".Trim()
}
New-Item -ItemType Directory -Force $Out | Out-Null
$Out = (Resolve-Path $Out).Path
$app = Join-Path $Out "Beetle-$version-$Arch"
if (Test-Path $app) { Remove-Item -Recurse -Force $app }

dotnet publish "$root/Beetle.App/Beetle.App.csproj" -c Release -r "win-$Arch" --self-contained true "-p:Version=$version" "-p:BeetleVersionCode=$code" "-p:PublishReadyToRun=$(-not $as)" -p:DebugType=embedded -o $app -nologo
if ($LASTEXITCODE) { throw 'It did not build.' }

$zip = Join-Path $Out "Beetle-$version-$Arch.zip"
if (Test-Path $zip) { Remove-Item $zip }
if (-not $as) { Compress-Archive "$app/*" $zip }

# What puts WebView2 on a PC that lacks it (Windows 11 has it, and nearly every Windows 10): Microsoft's own small
# installer, from Microsoft's own address, and taken only with Microsoft's signature on it.
$web = Join-Path $Out 'MicrosoftEdgeWebview2Setup.exe'
Invoke-WebRequest 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $web -UseBasicParsing
$signed = Get-AuthenticodeSignature $web
if ($signed.Status -ne 'Valid' -or $signed.SignerCertificate.Subject -notmatch '(^|, )O=Microsoft Corporation(,|$)') { Remove-Item $web; throw "What came is not signed by Microsoft: $($signed.Status)" }

$iscc = @("${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw 'Inno Setup 6 is needed for the setup: choco install innosetup' }
& $iscc /Qp "/DVersion=$version" "/DSource=$app" "/DOut=$Out" "/DArch=$Arch" "/DWeb=$web" "$PSScriptRoot/beetle.iss"
if ($LASTEXITCODE) { throw 'The setup was not made.' }

$setup = Join-Path $Out "Beetle-Setup-$version-$Arch.exe"
$sha = (Get-FileHash $setup -Algorithm SHA256).Hash.ToLowerInvariant()
foreach ($f in @($setup) + @(if (-not $as) { $zip })) { "$((Get-FileHash $f -Algorithm SHA256).Hash.ToLowerInvariant())  $(Split-Path $f -Leaf)" | Set-Content -Encoding ascii "$f.sha256" }
# As the server reads it (server/versions.js): the setup and this file go to web/windows together.
[ordered]@{ versionName = $version; versionCode = $code; url = (Split-Path $setup -Leaf); sha256 = $sha; size = (Get-Item $setup).Length; minOS = '10.0.19041'; arch = $Arch } | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $Out 'version.json')
Get-Content (Join-Path $Out 'version.json')
