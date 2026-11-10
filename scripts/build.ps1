# Gera dist/x-video-downloader-v<versão>.zip pronto para publicar
# (Release do GitHub, Chrome Web Store ou Edge Add-ons).
# Uso: powershell -ExecutionPolicy Bypass -File scripts/build.ps1

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

$root = Split-Path -Parent $PSScriptRoot
$manifest = Get-Content (Join-Path $root 'manifest.json') -Raw | ConvertFrom-Json
$version = $manifest.version

$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
$zipPath = Join-Path $dist "x-video-downloader-v$version.zip"
if (Test-Path $zipPath) { Remove-Item -Force $zipPath }

$files = @()
foreach ($item in 'manifest.json', 'LICENSE', 'src', 'icons') {
  $full = Join-Path $root $item
  if (Test-Path $full -PathType Container) { $files += Get-ChildItem $full -Recurse -File }
  else { $files += Get-Item $full }
}

$zip = [System.IO.Compression.ZipFile]::Open($zipPath, 'Create')
try {
  foreach ($f in $files) {
    # Caminhos com "/" para o zip funcionar em qualquer sistema e nas lojas
    $entry = $f.FullName.Substring($root.Length + 1) -replace '\\', '/'
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.FullName, $entry, 'Optimal') | Out-Null
  }
} finally {
  $zip.Dispose()
}
Write-Host "Pacote gerado: $zipPath"
