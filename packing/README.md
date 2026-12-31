# 安装包

## 当前产物

- `macOS/` 包含一键安装脚本。Apple Silicon DMG 和主机服务 ZIP 在本地构建后生成，已加入 Git 忽略规则。
- `Windows/` 包含一键安装脚本和一键出包脚本 `一键出包.cmd`。NSIS 安装程序在 Windows 构建后生成，已加入 Git 忽略规则。**主机服务 `dewu-server.exe` 已内置在安装程序里**，安装后在桌面端「连接设置 → 主机模式」打开开关即可共享，无需单独安装主机服务。

## 一键安装

将对应系统的安装包放到脚本旁。macOS 双击 `一键安装.command`，Windows 双击 `一键安装.cmd`。缺包时脚本可在源码目录内调用现有构建工具生成安装包。详细步骤见 [用户使用说明](../docs/用户使用说明.md)。

安装包不提交 Git。Windows 工作流产物可从 Actions 下载，macOS 可本地构建。

## 一键出 Windows 包

在 Windows x64 机器上双击 `packing/Windows/一键出包.cmd`，或在项目根目录执行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\packaging\build-windows.ps1
```

脚本依次完成：

1. 检查 Node.js（≥ 22.12）、pnpm（与 `package.json` 的 `packageManager` 同大版本，当前 12.x）、Rust（≥ 1.92）、MSVC C++ 生成工具；缺失项通过 winget 自动安装。
2. `pnpm install --frozen-lockfile`。
3. 编译 `dewu-server.exe`（release），复制到 `apps/desktop/src-tauri/resources/host/`（构建产物，Git 忽略）。
4. 构建桌面端并生成 NSIS 安装包（内含上述主机服务）。
5. 调用 `package-windows.ps1`，把 `*-setup.exe` 汇总到 `packing/Windows/`，并校验产物非空。

首次构建需要联网下载依赖、Rust crate 和 Tauri 打包工具（NSIS 等）。自动安装 MSVC 生成工具体积较大、耗时较长。构建日志写入 `packing/.staging-windows/build-windows.log`。只需检查环境、不自动安装工具链时，追加 `-NoToolInstall`。

已配好工具链的机器也可以手动分步执行：

```powershell
pnpm install --frozen-lockfile
cargo build --locked --release -p dewu-server
New-Item -ItemType Directory -Force -Path apps\desktop\src-tauri\resources\host | Out-Null
Copy-Item target\release\dewu-server.exe apps\desktop\src-tauri\resources\host -Force
pnpm --dir apps/desktop exec tauri build --bundles nsis
./scripts/packaging/package-windows.ps1
```

也可将项目放入 GitHub 仓库后，在 Actions 中手动运行「Windows 安装包」工作流（内部调用同一份 `build-windows.ps1 -NoToolInstall`）。工作流产物名为 `dewu-windows-x64`，下载并解压后即可获得安装程序。

## 重新打包 macOS

```sh
pnpm --dir apps/desktop exec tauri build --bundles dmg
cargo build --locked --release -p dewu-server
./scripts/packaging/package-macos.sh
```

当前为 Apple Silicon 版本。Intel 或通用包需要对应 Rust 编译目标。所有安装包均未进行商业代码签名。

用户操作步骤见 [用户使用说明](../docs/用户使用说明.md)。
