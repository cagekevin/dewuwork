# 得物工作台

单主机局域网图片编辑工作台。桌面端使用 Tauri、React、Konva，服务端使用 Rust、Axum、SQLite。商品编码与条码分别存储。

## 主机启动

### Windows：在桌面端里打开「主机模式」

所有电脑安装同一个桌面端（`packing/Windows/` 下的 `-setup.exe`，安装包已内置主机服务 `dewu-server.exe`）。

在主机上打开工作台，点击左下角设置齿轮（或顶部「未连接主机」）打开「连接设置」，打开「主机模式」开关：

- 本机自动以 `http://127.0.0.1:8787` 连接共享主机；
- 弹窗显示局域网主机地址、访问凭据和“同事怎么连这台主机”的说明，可一键复制发给同事；
- 关闭窗口会最小化到系统托盘继续共享，托盘菜单点「退出（停止共享）」或关闭主机模式开关才停止；
- 首次开启若弹出 Windows 防火墙提示，请点「允许访问」。

默认数据目录为用户「文档」下的 `得物工作台\data`，可通过 `DEWU_DATA` 指定；日志在数据目录的 `host.log`，访问凭据保存在 `.access-token`。主机需保持开机、登录并运行工作台。

### macOS 主机 / 源码目录启动

macOS 主机解压 `packing/macOS/得物工作台-主机服务-macOS-arm64.zip`，双击 `start-host.command` 前台运行（窗口显示主机地址和凭据）。源码目录启动：

```sh
./scripts/start-host.sh
```

员工在 App 设置中填写主机局域网 IP、端口 8787 和凭据，可先点击「测试连接」。HTTP 仅适用于可信局域网，跨不可信网络部署需要 HTTPS。

完整操作、双机自检和常见问题见 [用户使用说明](docs/用户使用说明.md)。

## 导入素材

把图片放到主机的 `data/assets/品牌名/`。文件名使用 `条码_素材名称.png`，没有条码时用 `_素材名称.png`，也支持 JPG、WebP。服务每 30 秒扫描一次，App 可手动刷新。JPEG 会去除与边缘相连的近白色背景，白色主体请优先使用透明 PNG。原件保留，服务为素材保存内容副本以供历史模板引用。

演示素材在 `examples/assets/`，按需复制到主机的 assets 目录。

## 桌面端

开发运行

```sh
pnpm install --frozen-lockfile
pnpm --dir apps/desktop exec tauri dev
```

构建 macOS 应用

```sh
pnpm --dir apps/desktop exec tauri build --bundles app
```

产物在 `target/release/bundle/macos/得物工作台.app`。Windows 需要在 Windows 环境构建。未签名应用的系统首次打开提示由操作系统决定。

## 使用

连接主机后点击素材添加主产品及赠品，选择组合模式并调整图层。填写商品编码、条码、产品明细后保存，服务器自动保存该商品的模板。导出会先保存模板，再由服务端渲染白底 JPG 或透明 PNG。成品库可搜索并打开对应版本。

模板保存使用版本检查。发生冲突时保留本地草稿，可以先记录草稿再加载最新版本。服务端将历史模板版本与成品关联。没有修改时保存按钮会禁用，导出也不会新增空版本。

## 验证

```sh
pnpm --dir apps/desktop build
cargo check --locked --workspace
cargo build --locked -p dewu-server
node tests/api.mjs
```

技术细节与验收范围见 [PRD.md](PRD.md)。字体采用 Noto Sans SC，许可见 [OFL.txt](resources/fonts/OFL.txt)。
