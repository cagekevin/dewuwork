#!/bin/bash
set -euo pipefail
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DATA_DIR="${DEWU_DATA:-$HOME/Documents/得物工作台/data}"
mkdir -p "$DATA_DIR"
TOKEN_FILE="$DATA_DIR/.access-token"
if [[ ! -f "$TOKEN_FILE" ]]; then
  (umask 077; openssl rand -hex 24 > "$TOKEN_FILE")
fi
export DEWU_TOKEN="$(cat "$TOKEN_FILE")"
export DEWU_DATA="$DATA_DIR"
export DEWU_LISTEN="${DEWU_LISTEN:-0.0.0.0:8787}"
cd "$PROJECT_DIR"
cargo build --locked --release -p dewu-server
echo "数据目录：$DEWU_DATA"
echo "监听地址：$DEWU_LISTEN"
echo "访问凭据：$DEWU_TOKEN"
echo "员工在 App 设置中填写主机局域网 IP、端口和访问凭据。"
echo "素材放入 $DEWU_DATA/assets/品牌名/，文件名使用 条码_素材名称.png"
exec "$PROJECT_DIR/target/release/dewu-server"
