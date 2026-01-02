#!/usr/bin/env bash
set -e

### ===== 基础变量 =====
ARGS="$@"
UUID=$(cat /proc/sys/kernel/random/uuid)
SB_VER="1.8.6"
ARCH=$(uname -m)
SB_BIN="/usr/local/bin/sing-box"
CFG="/etc/sing-box/config.json"

mkdir -p /etc/sing-box

### ===== 架构判断 =====
case "$ARCH" in
  x86_64) SB_ARCH="amd64" ;;
  aarch64) SB_ARCH="arm64" ;;
  *) echo "unsupported arch"; exit 1 ;;
esac

### ===== 安装 sing-box =====
if [ ! -f "$SB_BIN" ]; then
  curl -L -o /tmp/sb.tar.gz \
  https://github.com/SagerNet/sing-box/releases/download/v${SB_VER}/sing-box-${SB_VER}-linux-${SB_ARCH}.tar.gz
  tar -xzf /tmp/sb.tar.gz -C /tmp
  mv /tmp/sing-box-${SB_VER}-linux-${SB_ARCH}/sing-box $SB_BIN
  chmod +x $SB_BIN
fi

### ===== 入站配置拼装 =====
INBOUNDS=()

has() { echo "$ARGS" | grep -qw "$1"; }

### ---- TUIC v5 ----
if has tuic; then
INBOUNDS+=("{
  \"type\":\"tuic\",
  \"tag\":\"tuic\",
  \"listen\":\"::\",
  \"listen_port\":$(shuf -i20000-40000 -n1),
  \"users\":[{\"uuid\":\"$UUID\",\"password\":\"$UUID\"}],
  \"congestion_control\":\"bbr\",
  \"zero_rtt_handshake\":true,
  \"log_level\":\"panic\"
}")
fi

### ---- AnyTLS ----
if has any; then
INBOUNDS+=("{
  \"type\":\"anytls\",
  \"tag\":\"anytls\",
  \"listen\":\"::\",
  \"listen_port\":$(shuf -i40001-50000 -n1),
  \"users\":[\"$UUID\"]
}")
fi

### ---- Argo VLESS WS TLS ----
if has argo; then
INBOUNDS+=("{
  \"type\":\"vless\",
  \"tag\":\"argo-ws\",
  \"listen\":\"127.0.0.1\",
  \"listen_port\":3000,
  \"users\":[{\"uuid\":\"$UUID\"}],
  \"transport\":{
    \"type\":\"ws\",
    \"path\":\"/ray\"
  }
}")
fi

### ===== 生成 config.json =====
cat > $CFG <<EOF
{
  "log": {
    "level": "panic",
    "timestamp": false
  },
  "inbounds": [
    $(IFS=,; echo "${INBOUNDS[*]}")
  ],
  "outbounds": [
    { "type": "direct" }
  ]
}
EOF

### ===== Argo 隧道 =====
if has argo; then
  if [ $# -ge 2 ] && [[ "$ARGS" =~ argo\  ]]; then
    DOMAIN="${@: -1}"
    cloudflared tunnel run --url http://127.0.0.1:3000 --hostname "$DOMAIN" &
  else
    cloudflared tunnel --no-autoupdate --url http://127.0.0.1:3000 &
  fi
fi

### ===== 启动 =====
pkill sing-box || true
nohup $SB_BIN run -c $CFG >/dev/null 2>&1 &

echo "UUID: $UUID"
