# 得物工作台

单主机局域网图片编辑工作台。桌面端使用 Tauri、React、Konva，服务端使用 Rust、Axum、SQLite。商品编码与条码分别存储。

## 主机启动

本机已具备 Node、pnpm、Rust 时，在项目根目录运行：

```sh
./scripts/start-host.sh
```

脚本编译并启动服务，默认数据目录为 `~/Documents/得物工作台/data`。可通过 `DEWU_DATA` 指定位置。服务运行期间保持主机开机。终端显示访问凭据，员工在 App 设置中填写主机局域网 IP、端口 8787 和凭据。主机防火墙需允许局域网访问该端口。HTTP 仅适用于可信局域网，跨不可信网络部署需要 HTTPS。

## 导入素材

把图片放到主机的 `data/assets/品牌名/`。文件名使用 `条码_素材名称.png`，也支持 JPG、WebP。服务每 30 秒扫描一次，App 可手动刷新。JPEG 会去除与边缘相连的近白色背景，白色主体请优先使用透明 PNG。原件保留，服务为素材保存内容副本以供历史模板引用。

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

模板保存使用版本检查。发生冲突时保留本地草稿，可以先记录草稿再加载最新版本。服务端将历史模板版本与成品关联。

## 验证

```sh
pnpm --dir apps/desktop build
cargo check --locked --workspace
cargo build --locked -p dewu-server
node tests/api.mjs
```

技术细节与验收范围见 [PRD.md](PRD.md)。字体采用 Noto Sans SC，许可见 [OFL.txt](resources/fonts/OFL.txt)。
