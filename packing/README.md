# 安装包

## 当前产物

- `macOS/` 包含一键安装脚本。Apple Silicon DMG 和主机服务 ZIP 在本地构建后生成，已加入 Git 忽略规则。
- `Windows/` 等待 Windows 原生构建。当前 macOS 环境没有 Windows 构建工具链，目录内没有可用的 Windows 安装程序。

## 一键安装

将对应系统的安装包放到脚本旁。macOS 双击 `一键安装.command`，Windows 双击 `一键安装.cmd`。缺包时脚本可在源码目录内调用现有构建工具生成安装包。详细步骤见 [用户使用说明](../docs/用户使用说明.md)。

安装包和主机服务 ZIP 不提交 Git。Windows 工作流产物可从 Actions 下载，macOS 可本地构建。

## 生成 Windows 包

在 Windows x64 构建机安装项目要求的 Node、pnpm、Rust 和 Tauri Windows 构建依赖后，在项目根目录执行：

```powershell
pnpm install --frozen-lockfile
pnpm --dir apps/desktop exec tauri build --bundles nsis
cargo build --locked --release -p dewu-server
./scripts/packaging/package-windows.ps1
```

也可将项目放入 GitHub 仓库后，在 Actions 中手动运行「Windows 安装包」工作流。工作流产物名为 `dewu-windows-x64`，下载并解压后即可获得安装程序和主机服务 ZIP。此工作流尚未在远程 Windows 执行。

## 重新打包 macOS

```sh
pnpm --dir apps/desktop exec tauri build --bundles dmg
cargo build --locked --release -p dewu-server
./scripts/packaging/package-macos.sh
```

当前为 Apple Silicon 版本。Intel 或通用包需要对应 Rust 编译目标。所有安装包均未进行商业代码签名。

用户操作步骤见 [用户使用说明](../docs/用户使用说明.md)。
