#!/bin/bash
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")" && pwd)"
export DEWU_DATA="${DEWU_DATA:-$HOME/Documents/得物工作台/data}"
export DEWU_LISTEN="${DEWU_LISTEN:-0.0.0.0:8787}"
mkdir -p "$DEWU_DATA"
TOKEN_FILE="$DEWU_DATA/.access-token"
if [[ ! -f "$TOKEN_FILE" ]]; then
  (umask 077; openssl rand -hex 24 > "$TOKEN_FILE")
fi
export DEWU_TOKEN="$(cat "$TOKEN_FILE")"
echo "数据目录：$DEWU_DATA"
echo "主机地址：http://$(ipconfig getifaddr en0 2>/dev/null || echo '主机局域网IP'):8787"
echo "访问凭据：$DEWU_TOKEN"
echo "保持此窗口打开。按 Control+C 停止服务。"
exec "$APP_DIR/dewu-server"
