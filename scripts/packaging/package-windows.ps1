$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Output = Join-Path $Root 'packing\Windows'
New-Item -ItemType Directory -Force -Path $Output | Out-Null
$Installer = Get-ChildItem (Join-Path $Root 'target\release\bundle\nsis') -Filter '*.exe' | Select-Object -First 1
if (-not $Installer) { throw '未找到 NSIS 安装包' }
Copy-Item $Installer.FullName $Output -Force
