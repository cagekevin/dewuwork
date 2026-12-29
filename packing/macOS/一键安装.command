#!/bin/bash
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
pause_on_exit() { if [[ -t 0 ]]; then read -r -p "按回车关闭窗口…" _ || true; fi; }
trap pause_on_exit EXIT
DMG="$(find "$HERE" -maxdepth 1 -name '*.dmg' -print | head -1)"
if [[ -z "$DMG" ]]; then
  if [[ -f "$ROOT/apps/desktop/src-tauri/tauri.conf.json" ]] && command -v pnpm >/dev/null && command -v cargo >/dev/null; then
    echo "未找到 DMG，开始从源码构建。"
    cd "$ROOT"
    pnpm install --frozen-lockfile
    pnpm --dir apps/desktop exec tauri build --bundles dmg
    DMG="$(find "$ROOT/target/release/bundle/dmg" -maxdepth 1 -name '*.dmg' -print | head -1)"
  else
    echo "请将 Apple Silicon DMG 放到本脚本旁，或在具备 pnpm、Rust、Xcode 命令行工具的源码目录运行。"
    exit 1
  fi
fi
[[ -n "$DMG" && -f "$DMG" ]] || { echo "没有找到 DMG。"; exit 1; }
MOUNT="$(mktemp -d "${TMPDIR:-/tmp}/dewu-install.XXXXXX")"
ATTACHED=0
cleanup_mount() {
  if [[ "$ATTACHED" == 1 ]]; then hdiutil detach "$MOUNT" >/dev/null 2>&1 || true; fi
  rmdir "$MOUNT" 2>/dev/null || true
  pause_on_exit
}
trap cleanup_mount EXIT
hdiutil attach -readonly -nobrowse -mountpoint "$MOUNT" "$DMG" >/dev/null
ATTACHED=1
SOURCE="$MOUNT/得物工作台.app"
[[ -d "$SOURCE" ]] || { echo "安装包中没有得物工作台.app。"; exit 1; }
DEST_DIR="$HOME/Applications"
mkdir -p "$DEST_DIR"
DEST="$DEST_DIR/得物工作台.app"
if [[ -e "$DEST" ]]; then
  echo "$DEST 已存在。请先退出应用。"
  read -r -p "输入 y 替换现有应用，其他输入取消： " ANSWER
  [[ "$ANSWER" == "y" ]] || { echo "已取消。"; exit 0; }
  rm -rf "$DEST"
fi
ditto "$SOURCE" "$DEST"
echo "安装完成：$DEST"
