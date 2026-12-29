$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Output = Join-Path $Root 'packing\Windows'
New-Item -ItemType Directory -Force -Path $Output | Out-Null
$Installer = Get-ChildItem (Join-Path $Root 'target\release\bundle\nsis') -Filter '*.exe' | Select-Object -First 1
if (-not $Installer) { throw '未找到 NSIS 安装包' }
Copy-Item $Installer.FullName $Output -Force
$Stage = Join-Path $Root 'packing\.staging-windows\主机服务'
New-Item -ItemType Directory -Force -Path $Stage | Out-Null
Copy-Item (Join-Path $Root 'target\release\dewu-server.exe') $Stage -Force
Copy-Item (Join-Path $PSScriptRoot 'start-host.cmd') $Stage -Force
Copy-Item (Join-Path $PSScriptRoot 'start-host.ps1') $Stage -Force
Compress-Archive -Path $Stage -DestinationPath (Join-Path $Output '得物工作台-主机服务-Windows-x64.zip') -Force
