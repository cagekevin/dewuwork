$ErrorActionPreference = 'Stop'
$Root = $env:DEWU_DATA
if (-not $Root) { $Root = Join-Path ([Environment]::GetFolderPath('MyDocuments')) '得物工作台\data' }
New-Item -ItemType Directory -Path $Root -Force | Out-Null
$TokenFile = Join-Path $Root '.access-token'
if (-not (Test-Path $TokenFile)) {
    $Bytes = New-Object byte[] 24
    $Rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $Rng.GetBytes($Bytes) } finally { $Rng.Dispose() }
    $Value = ([BitConverter]::ToString($Bytes)).Replace('-', '').ToLowerInvariant()
    [System.IO.File]::WriteAllText($TokenFile, $Value)
}
$env:DEWU_TOKEN = [System.IO.File]::ReadAllText($TokenFile).Trim()
$env:DEWU_DATA = $Root
if (-not $env:DEWU_LISTEN) { $env:DEWU_LISTEN = '0.0.0.0:8787' }
Write-Host "数据目录：$Root"
Write-Host "主机端口：8787"
Write-Host "访问凭据：$env:DEWU_TOKEN"
Write-Host '保持此窗口打开。按 Ctrl+C 停止服务。'
& (Join-Path $PSScriptRoot 'dewu-server.exe')
