param([string]$MakeNsis = 'makensis.exe')
$ErrorActionPreference = 'Stop'
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$payload = Join-Path $PSScriptRoot 'payload-final'
if (Test-Path -LiteralPath $payload) {
    throw 'Use a fresh payload-final directory. Preserve or move the previous build before packaging.'
}
foreach ($name in @('ALAIRA_NODE_DIRECTORY', 'ALAIRA_QVAC_NODE_MODULES')) {
    if (-not [Environment]::GetEnvironmentVariable($name)) { throw "Missing $name; see README.md." }
}
$compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw 'The .NET Framework C# compiler is required.' }
$nsisPath = (Get-Command $MakeNsis -ErrorAction Stop).Source
Push-Location $repo
try {
    & node (Join-Path $PSScriptRoot 'prepare-manifest.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Manifest generation failed.' }
    & pnpm --config.virtual-store-dir-max-length=32 --filter dsh-local-installer-runtime deploy --legacy --prod --ignore-scripts (Join-Path $payload 'runtime')
    if ($LASTEXITCODE -ne 0) { throw 'Runtime deployment failed.' }
    & node (Join-Path $PSScriptRoot 'setup-payload.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Payload preparation failed.' }
    $icon = Join-Path $repo 'apps/desktop/resources/tray-windows.ico'
    & $compiler /nologo /target:winexe /platform:x64 /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll "/win32icon:$icon" "/out:$payload/Alaira Harness.exe" (Join-Path $PSScriptRoot 'Launcher.cs')
    if ($LASTEXITCODE -ne 0) { throw 'Launcher compilation failed.' }
    & node (Join-Path $PSScriptRoot 'stage-payload.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Payload staging failed.' }
    New-Item -ItemType Directory -Path (Join-Path $repo 'dist') -Force | Out-Null
    Push-Location $PSScriptRoot
    try {
        & $nsisPath /V3 installer.nsi
        if ($LASTEXITCODE -ne 0) { throw 'NSIS compilation failed.' }
    } finally { Pop-Location }
} finally { Pop-Location }
