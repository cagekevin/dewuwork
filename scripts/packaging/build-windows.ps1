#requires -Version 5.1
<#
.SYNOPSIS
  得物工作台 Windows 一键出包脚本。

.DESCRIPTION
  依次完成：环境检查（缺少 Node.js / pnpm / Rust / MSVC 生成工具时自动安装）、
  安装依赖、构建主机服务 dewu-server.exe 并放入桌面端资源目录、构建桌面端 NSIS 安装包、
  汇总产物到 packing\Windows。成功后同一目录下即为可分发的一键安装包，安装包内含主机服务。

.PARAMETER NoToolInstall
  只检查环境，不自动安装缺失的工具链（CI 或已手工配好环境的机器使用）。
#>
[CmdletBinding()]
param(
    [switch]$NoToolInstall
)

$ErrorActionPreference = 'Stop'

$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$OutputDir = Join-Path $Root 'packing\Windows'
$StageDir = Join-Path $Root 'packing\.staging-windows'
$LogFile = Join-Path $StageDir 'build-windows.log'
New-Item -ItemType Directory -Force -Path $StageDir, $OutputDir | Out-Null

$script:MinNode = [version]'22.12.0'
$script:MinRust = [version]'1.92.0'
$script:TranscriptStarted = $false

try {
    Start-Transcript -Path $LogFile -Force | Out-Null
    $script:TranscriptStarted = $true
} catch {
    # 日志仅用于排查，失败不影响打包
}

function Write-Step([string]$Message) {
    Write-Host ''
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Write-Info([string]$Message) {
    Write-Host "    $Message"
}

function Write-Ok([string]$Message) {
    Write-Host "    [完成] $Message" -ForegroundColor Green
}

function Write-Warn([string]$Message) {
    Write-Host "    [提示] $Message" -ForegroundColor Yellow
}

# 把用户级、系统级 PATH 合并进当前进程，确保刚安装的工具能被找到
function Update-ProcessPath {
    $seen = @{}
    $parts = New-Object System.Collections.Generic.List[string]
    $sources = @()
    $sources += $env:Path
    $sources += [Environment]::GetEnvironmentVariable('Path', 'User')
    $sources += [Environment]::GetEnvironmentVariable('Path', 'Machine')
    $extra = @(
        (Join-Path $env:APPDATA 'npm'),
        (Join-Path $env:USERPROFILE '.cargo\bin'),
        'C:\Program Files\nodejs'
    )
    $sources += ($extra -join ';')
    foreach ($raw in $sources) {
        if (-not $raw) { continue }
        foreach ($item in ($raw -split ';')) {
            $p = $item.Trim()
            if (-not $p) { continue }
            $key = $p.TrimEnd('\').ToLowerInvariant()
            if ($seen.ContainsKey($key)) { continue }
            $seen[$key] = $true
            $parts.Add($p)
        }
    }
    $env:Path = ($parts -join ';')
}

function Find-Tool {
    param([string[]]$Names)
    foreach ($name in $Names) {
        $cmd = Get-Command $name -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($cmd) { return $cmd.Source }
    }
    return $null
}

function Invoke-Checked {
    param(
        [string]$FilePath,
        [string[]]$Arguments,
        [string]$WorkingDirectory = $Root
    )
    Write-Host "    > $FilePath $($Arguments -join ' ')" -ForegroundColor DarkGray
    Push-Location $WorkingDirectory
    try {
        & $FilePath @Arguments
        $code = $LASTEXITCODE
    } finally {
        Pop-Location
    }
    if ($code -ne 0) {
        throw "命令执行失败（退出码 $code）：$FilePath $($Arguments -join ' ')"
    }
}

function Install-WithWinget {
    param(
        [string]$Id,
        [string]$DisplayName,
        [string[]]$ExtraArguments = @()
    )
    $winget = Find-Tool @('winget.exe', 'winget')
    if (-not $winget) {
        throw "缺少 $DisplayName，且系统没有 winget，无法自动安装。请手动安装后重试。"
    }
    Write-Warn "缺少 $DisplayName，正在通过 winget 自动安装（可能需要数分钟）..."
    $wingetArgs = @(
        'install', '--id', $Id, '-e', '--silent',
        '--accept-package-agreements', '--accept-source-agreements'
    ) + $ExtraArguments
    & $winget @wingetArgs
    $code = $LASTEXITCODE
    # winget 常见非零但可继续的返回码：已安装/无需更新、需要重启
    if ($code -ne 0 -and $code -ne -1978335189 -and $code -ne 3010) {
        throw "winget 安装 $DisplayName 失败（退出码 $code）。可手动安装后重试。"
    }
    Update-ProcessPath
}

function Get-NodeVersion {
    $node = Find-Tool @('node.exe', 'node')
    if (-not $node) { return $null }
    try {
        $raw = (& $node -v 2>$null | Select-Object -First 1)
        return [version]("$raw".Trim().TrimStart('v'))
    } catch {
        return $null
    }
}

function Ensure-Node {
    $v = Get-NodeVersion
    if (-not $v) {
        if ($NoToolInstall) {
            throw "未找到 Node.js（需要 $($script:MinNode) 或更高版本）。"
        }
        Install-WithWinget -Id 'OpenJS.NodeJS.LTS' -DisplayName 'Node.js LTS'
        $v = Get-NodeVersion
    }
    if (-not $v) {
        throw "Node.js 安装后仍不可用，请重新打开终端后重试。"
    }
    if ($v -lt $script:MinNode) {
        throw "Node.js 版本过低：$v（需要 $($script:MinNode) 或更高版本）。"
    }
    Write-Ok "Node.js $v"
}

function Get-PnpmPath {
    $cmd = Get-Command 'pnpm.cmd' -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $cmd) {
        $cmd = Get-Command 'pnpm' -ErrorAction SilentlyContinue | Select-Object -First 1
    }
    if ($cmd) { return $cmd.Source }
    return $null
}

function Get-PnpmVersion {
    $pnpm = Get-PnpmPath
    if (-not $pnpm) { return $null }
    try {
        $raw = (& $pnpm -v 2>$null | Select-Object -Last 1)
        return [version]("$raw".Trim())
    } catch {
        return $null
    }
}

function Ensure-Pnpm {
    $manifest = Get-Content (Join-Path $Root 'package.json') -Raw | ConvertFrom-Json
    $manager = "$($manifest.packageManager)"
    if ($manager -notmatch '^pnpm@(.+)$') {
        throw "根目录 package.json 未声明 packageManager=pnpm@版本，无法确定 pnpm 版本。"
    }
    $want = [version]$Matches[1]
    $v = Get-PnpmVersion
    if (-not $v -or $v.Major -ne $want.Major) {
        if ($NoToolInstall) {
            throw "pnpm 不可用或大版本不匹配（需要 $want，当前 $v）。"
        }
        $npm = Find-Tool @('npm.cmd', 'npm')
        if (-not $npm) { throw '未找到 npm，无法自动安装 pnpm。请重新安装 Node.js。' }
        Write-Warn "正在安装 pnpm $want（当前：$v）..."
        & $npm install -g "pnpm@$want"
        if ($LASTEXITCODE -ne 0) { throw "安装 pnpm 失败（退出码 $LASTEXITCODE）。" }
        Update-ProcessPath
        $v = Get-PnpmVersion
    }
    if (-not $v -or $v.Major -ne $want.Major) {
        throw "pnpm 安装后仍不可用（需要 $want 的大版本，当前 $v）。"
    }
    Write-Ok "pnpm $v"
}

function Get-RustVersion {
    $cargo = Find-Tool @('cargo.exe', 'cargo')
    if (-not $cargo) { return $null }
    try {
        $raw = (& $cargo --version 2>$null | Select-Object -First 1)
        if ("$raw" -match 'cargo\s+(\d+\.\d+\.\d+)') {
            return [version]$Matches[1]
        }
    } catch {
        return $null
    }
    return $null
}

function Ensure-Rust {
    $v = Get-RustVersion
    if (-not $v) {
        if ($NoToolInstall) {
            throw "未找到 Rust 工具链（需要 $($script:MinRust) 或更高版本）。"
        }
        Install-WithWinget -Id 'Rustlang.Rustup' -DisplayName 'Rust (rustup)'
        Update-ProcessPath
        $rustup = Find-Tool @('rustup.exe', 'rustup')
        if ($rustup) {
            Write-Info '初始化 Rust stable-x86_64-pc-windows-msvc 工具链...'
            & $rustup default stable-x86_64-pc-windows-msvc
            if ($LASTEXITCODE -ne 0) { throw "rustup 初始化工具链失败（退出码 $LASTEXITCODE）。" }
            Update-ProcessPath
        }
        $v = Get-RustVersion
    }
    if (-not $v) {
        throw 'Rust 工具链不可用。请关闭窗口后重新双击一键出包，或手动安装 rustup 后重试。'
    }
    if ($v -lt $script:MinRust) {
        throw "Rust 版本过低：$v（项目要求 $($script:MinRust) 或更高版本）。"
    }
    Write-Ok "Rust / Cargo $v"
}

function Test-MsvcToolchain {
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    if (Test-Path $vswhere) {
        $out = & $vswhere -all -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null
        if ($LASTEXITCODE -eq 0 -and $out) { return $true }
    }
    if (Find-Tool @('cl.exe', 'link.exe')) { return $true }
    return $false
}

function Ensure-Msvc {
    if (Test-MsvcToolchain) {
        Write-Ok 'MSVC C++ 生成工具'
        return
    }
    if ($NoToolInstall) {
        throw '未找到 MSVC C++ 生成工具（Visual Studio Build Tools）。'
    }
    Install-WithWinget -Id 'Microsoft.VisualStudio.2022.BuildTools' `
        -DisplayName 'Visual Studio Build Tools（C++ 桌面生成工具）' `
        -ExtraArguments @('--override', '--quiet --wait --norestart --nocache --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended')
    if (-not (Test-MsvcToolchain)) {
        throw 'MSVC C++ 生成工具安装后仍不可用。请打开 https://visualstudio.microsoft.com/visual-cpp-build-tools/ 手动安装「使用 C++ 的桌面开发」工作负载后重试。'
    }
    Write-Ok 'MSVC C++ 生成工具'
}

function Get-Artifact([string]$Filter) {
    return Get-ChildItem -Path $OutputDir -Filter $Filter -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
}

$pipeline = {
    Write-Step '1/5 检查构建环境'
    Update-ProcessPath
    Ensure-Node
    Ensure-Pnpm
    Ensure-Rust
    Ensure-Msvc

    $pnpm = Get-PnpmPath
    if (-not $pnpm) { throw '未找到 pnpm。' }

    Write-Step '2/5 安装前端依赖（pnpm install --frozen-lockfile）'
    Invoke-Checked -FilePath $pnpm -Arguments @('install', '--frozen-lockfile')

    Write-Step '3/5 构建主机服务 dewu-server.exe 并放入桌面端资源目录'
    $cargo = Find-Tool @('cargo.exe', 'cargo')
    if (-not $cargo) { throw '未找到 cargo。' }
    Invoke-Checked -FilePath $cargo -Arguments @('build', '--locked', '--release', '-p', 'dewu-server')
    $HostResourceDir = Join-Path $Root 'apps\desktop\src-tauri\resources\host'
    New-Item -ItemType Directory -Force -Path $HostResourceDir | Out-Null
    Copy-Item (Join-Path $Root 'target\release\dewu-server.exe') $HostResourceDir -Force
    if (-not (Test-Path (Join-Path $HostResourceDir 'dewu-server.exe'))) { throw '未找到目标主机服务程序 dewu-server.exe。' }

    Write-Step '4/5 构建桌面端并生成 NSIS 安装包（内含主机服务）'
    Invoke-Checked -FilePath $pnpm -Arguments @('--dir', 'apps/desktop', 'exec', 'tauri', 'build', '--bundles', 'nsis')

    Write-Step '5/5 汇总 Windows 产物到 packing\Windows'
    & (Join-Path $PSScriptRoot 'package-windows.ps1')
}

$exitCode = 0
try {
    & $pipeline

    $setup = Get-Artifact '*-setup.exe'
    if (-not $setup -or $setup.Length -le 0) { throw '未找到桌面端安装程序（*-setup.exe）。' }

    Write-Host ''
    Write-Host '========== 打包完成 ==========' -ForegroundColor Green
    $mb = [Math]::Round($setup.Length / 1MB, 2)
    Write-Host ("  {0}  ({1} MB)" -f $setup.Name, $mb)
    Write-Host ("    {0}" -f $setup.FullName) -ForegroundColor DarkGray
    Write-Host ''
    Write-Host '分发 packing\Windows 整个文件夹即可：所有电脑运行「一键安装.cmd」安装同一个桌面端；主机在连接设置里打开「主机模式」开关即可共享。' -ForegroundColor Green
    Write-Host "构建日志：$LogFile" -ForegroundColor DarkGray
} catch {
    $exitCode = 1
    Write-Host ''
    Write-Host "[失败] $($_.Exception.Message)" -ForegroundColor Red
    Write-Host "构建日志：$LogFile" -ForegroundColor DarkGray
} finally {
    if ($script:TranscriptStarted) {
        try { Stop-Transcript | Out-Null } catch {}
    }
}

exit $exitCode