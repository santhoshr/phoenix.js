#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC_DIR="$SCRIPT_DIR/phoenix-hlwm-bg"
OUT_DIR="$SCRIPT_DIR/build"
OUT_BIN="$OUT_DIR/phoenix-hlwm-bg"

mkdir -p "$OUT_DIR"

echo "Building phoenix-hlwm-bg..."
swiftc -O \
  -framework AppKit \
  -framework CoreGraphics \
  -framework Foundation \
  "$SRC_DIR/HudModel.swift" \
  "$SRC_DIR/HudTransport.swift" \
  "$SRC_DIR/DesktopBgWindow.swift" \
  "$SRC_DIR/TopBarWindow.swift" \
  "$SRC_DIR/main.swift" \
  -o "$OUT_BIN"

chmod +x "$OUT_BIN"
echo "Built: $OUT_BIN"

if [[ "${1:-}" == "--install" ]]; then
  INSTALL_DIR="${HOME}/.local/bin"
  mkdir -p "$INSTALL_DIR"
  cp "$OUT_BIN" "$INSTALL_DIR/phoenix-hlwm-bg"
  chmod +x "$INSTALL_DIR/phoenix-hlwm-bg"
  echo "Installed: $INSTALL_DIR/phoenix-hlwm-bg"
fi
