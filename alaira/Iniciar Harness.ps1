param([switch]$Desarrollo, [switch]$SinNavegador)

$ErrorActionPreference = 'Stop'
$installRoot = Split-Path -Parent $PSScriptRoot
$nodeDir = Join-Path $installRoot '.runtime\node-v24.22.1-win-x64'
$entryPoint = Join-Path $installRoot 'apps\cli\lib\bin.js'
$workspace = Join-Path $installRoot 'workspace'

if (-not (Test-Path -LiteralPath $entryPoint)) {
    throw 'Falta compilar DeepSeek Harness. Consulta LEEME.md.'
}

$env:PATH = "$nodeDir;$installRoot\.runtime\tools\node_modules\.bin;$env:PATH"
$homeFolder = if ($Desarrollo) { '.dsh-home-dev' } else { '.dsh-home' }
$env:DSH_HOME = Join-Path $installRoot $homeFolder
$env:DSH_WORKSPACE_ROOT = $workspace
$kernelIntegrityRoot = $installRoot
$kernelIntegrityMarker = Join-Path $kernelIntegrityRoot 'packages\alaira\gate\lib\index.js'
if (-not (Test-Path -LiteralPath $kernelIntegrityMarker)) {
    throw 'Falta el artefacto compilado del kernel de Alaira; no se puede verificar su integridad.'
}
$env:ALAIRA_KERNEL_INTEGRITY_ROOT = $kernelIntegrityRoot
$evaluationDockerImageId = 'sha256:d2815da25ecf999b4562d2b66e96ebc1fb0e1ceb037d97fa265f9c6c3f489875'
$dockerCommand = Get-Command docker -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
$evaluationDockerReady = $false
if ($dockerCommand -and -not [string]::IsNullOrWhiteSpace($dockerCommand.Source)) {
    try {
        $localImageId = (& $dockerCommand.Source --host 'npipe:////./pipe/dockerDesktopLinuxEngine' image inspect --format '{{.Id}}' $evaluationDockerImageId 2>$null | Out-String).Trim()
        $dockerExitCode = $LASTEXITCODE
        if ($dockerExitCode -eq 0 -and $localImageId -eq $evaluationDockerImageId) {
            $env:ALAIRA_EVAL_DOCKER = $dockerCommand.Source
            $env:ALAIRA_EVAL_IMAGE = $evaluationDockerImageId
            $evaluationDockerReady = $true
        }
    } catch {
        $evaluationDockerReady = $false
    }
}
if (-not $evaluationDockerReady) {
    Remove-Item Env:ALAIRA_EVAL_DOCKER -ErrorAction SilentlyContinue
    Remove-Item Env:ALAIRA_EVAL_IMAGE -ErrorAction SilentlyContinue
    Write-Host 'Docker evaluation runner no disponible; Alaira continuara apagado por defecto.'
} else {
    Write-Host 'Docker evaluation runner listo con la imagen local fijada por digest; Alaira continuara apagado por defecto.'
}
$env:DSH_PERMISSION_MODE = 'danger-full-access'
$env:DSH_TELEMETRY_MODE = 'DISABLED'
$env:DSH_TELEMETRY_DISABLED = '1'
$env:QVAC_SDK_PATH = Join-Path $installRoot '.runtime\qvac\node_modules\@qvac\sdk'
$env:PNPM_HOME = Join-Path $installRoot '.runtime\pnpm-home'
$env:npm_config_cache = Join-Path $installRoot '.runtime\npm-cache'

# No heredar claves o tokens de otras herramientas en este proceso.
Get-ChildItem Env: | Where-Object {
    $_.Name -match '(?i)(API_?KEY|AUTH_?TOKEN|ACCESS_?TOKEN|SECRET|PASSWORD|CREDENTIAL)'
} | ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }

New-Item -ItemType Directory -Path $workspace -Force | Out-Null
Write-Host 'Iniciando DeepSeek Harness. El servidor mostrara su direccion local al terminar de arrancar.'
Write-Host 'Para detenerlo: Ctrl+C en esta ventana. Sin modelo configurado no ejecutara tareas de IA.'
$port = if ($Desarrollo) { '3081' } else { '3080' }
$webArgs = @('--host', '127.0.0.1', '--port', $port)
if ($SinNavegador) { $webArgs += '--no-open' }
if ($Desarrollo) {
    Set-Location -LiteralPath $installRoot
    & "$nodeDir\node.exe" "$installRoot\.runtime\tools\node_modules\pnpm\bin\pnpm.cjs" run dev:web --skip-build @webArgs
} else {
    Set-Location -LiteralPath $workspace
    & "$nodeDir\node.exe" $entryPoint web @webArgs
}
exit $LASTEXITCODE
