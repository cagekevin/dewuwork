#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
DMG="$(find target/release/bundle/dmg -maxdepth 1 -name '*.dmg' -print -quit)"
[[ -n "$DMG" && -f target/release/dewu-server ]]
mkdir -p packing/macOS packing/.staging-macos/主机服务
cp "$DMG" packing/macOS/
cp target/release/dewu-server packing/.staging-macos/主机服务/
cp scripts/packaging/start-host.command packing/.staging-macos/主机服务/
chmod +x packing/.staging-macos/主机服务/start-host.command packing/.staging-macos/主机服务/dewu-server
ditto -c -k --sequesterRsrc --keepParent packing/.staging-macos/主机服务 packing/macOS/得物工作台-主机服务-macOS-arm64.zip
