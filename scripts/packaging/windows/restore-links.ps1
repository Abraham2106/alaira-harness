param([Parameter(Mandatory=$true)][string]$Root)
$ErrorActionPreference = 'Stop'
try {
    $runtimeRoot = [IO.Path]::GetFullPath($Root).TrimEnd('\')
    $runtimePrefix = $runtimeRoot + '\'
    $links = Get-Content -LiteralPath (Join-Path $runtimeRoot 'install-links.json') -Raw | ConvertFrom-Json
    foreach ($item in $links) {
        $linkPath = [IO.Path]::GetFullPath((Join-Path $runtimeRoot $item.link))
        $targetPath = [IO.Path]::GetFullPath((Join-Path $runtimeRoot $item.target))
        if (-not $linkPath.StartsWith($runtimePrefix, [StringComparison]::OrdinalIgnoreCase) -or
            -not $targetPath.StartsWith($runtimePrefix, [StringComparison]::OrdinalIgnoreCase)) { throw 'Enlace fuera de la instalacion.' }
        if (-not (Test-Path -LiteralPath $targetPath -PathType Container)) { throw "Dependencia ausente: $($item.target)" }
        $existing = Get-Item -LiteralPath $linkPath -Force -ErrorAction SilentlyContinue
        if ($null -ne $existing) {
            if (-not ($existing.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "Se esperaba un enlace: $($item.link)" }
            # El destino se valido dentro del runtime; quitar solo el enlace, nunca su contenido.
            [IO.Directory]::Delete($linkPath)
        }
        $parentPath = [IO.Path]::GetDirectoryName($linkPath)
        New-Item -ItemType Directory -Path $parentPath -Force | Out-Null
        New-Item -ItemType Junction -Path $linkPath -Target $targetPath | Out-Null
    }
    exit 0
} catch {
    $_ | Out-String | Set-Content -LiteralPath (Join-Path (Split-Path $Root -Parent) 'install-error.txt')
    exit 1
}
