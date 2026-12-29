$ErrorActionPreference = 'Stop'
$Here = $PSScriptRoot
$Root = (Resolve-Path (Join-Path $Here '..\..')).Path
$Installer = Get-ChildItem -Path $Here -Filter '*-setup.exe' -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $Installer) {
    $Config = Join-Path $Root 'apps\desktop\src-tauri\tauri.conf.json'
    if ((Test-Path $Config) -and (Get-Command pnpm -ErrorAction SilentlyContinue) -and (Get-Command cargo -ErrorAction SilentlyContinue)) {
        Write-Host '未找到安装包，开始从源码构建。'
        Push-Location $Root
        try {
            & pnpm install --frozen-lockfile
            if ($LASTEXITCODE -ne 0) { throw '安装项目依赖失败' }
            & pnpm --dir apps/desktop exec tauri build --bundles nsis
            if ($LASTEXITCODE -ne 0) { throw '构建安装包失败' }
        } finally { Pop-Location }
        $Installer = Get-ChildItem -Path (Join-Path $Root 'target\release\bundle\nsis') -Filter '*-setup.exe' -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    }
}
if (-not $Installer) { throw '请将 NSIS 安装程序放到脚本旁，或在具备 Windows 构建环境的源码目录运行。' }
Write-Host "正在启动安装程序：$($Installer.FullName)"
$Process = Start-Process -FilePath $Installer.FullName -ArgumentList '/S' -Wait -PassThru
if ($Process.ExitCode -ne 0) { throw "安装程序退出码 $($Process.ExitCode)" }
Write-Host '安装程序已完成。'
