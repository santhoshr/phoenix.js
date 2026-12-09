#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_PATH="$ROOT_DIR/.phoenix.js"
BUILD_PROFILE="debug"
FORCE_BUILD=0
ATTACH_DISPLAY=""
EXTRA_ARGS=()

usage() {
  cat <<'EOF'
Usage: ./run_river.sh [options] [-- <extra phoenix-river args>]

Builds (if needed) and launches phoenix-river inside a nested River 0.4+ session.

Options:
  --release              Build & run the release binary (cargo --release)
  --build                Force rebuilding .phoenix.js and phoenix-river
  --config <path>        Path to .phoenix.js (default: ./.phoenix.js)
  --attach <display>     Attach to an existing River WAYLAND_DISPLAY instead of spawning nested river
  -h, --help             Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --release)
      BUILD_PROFILE="release"
      shift
      ;;
    --build)
      FORCE_BUILD=1
      shift
      ;;
    --config)
      CONFIG_PATH="$2"
      shift 2
      ;;
    --attach)
      ATTACH_DISPLAY="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    --)
      shift
      EXTRA_ARGS+=("$@")
      break
      ;;
    *)
      EXTRA_ARGS+=("$1")
      shift
      ;;
  esac
done

# 1. Ensure .phoenix.js exists (or rebuild on --build)
if [[ "$FORCE_BUILD" -eq 1 || ! -f "$CONFIG_PATH" ]]; then
  echo "[run_river] Building .phoenix.js..."
  (cd "$ROOT_DIR" && npm run build)
fi

# 2. Build phoenix-river binary
BIN_PATH="$ROOT_DIR/linux/target/$BUILD_PROFILE/phoenix-river"
if [[ "$FORCE_BUILD" -eq 1 || ! -x "$BIN_PATH" ]]; then
  echo "[run_river] Building phoenix-river ($BUILD_PROFILE)..."
  if [[ "$BUILD_PROFILE" == "release" ]]; then
    cargo build --manifest-path "$ROOT_DIR/linux/Cargo.toml" --release
  else
    cargo build --manifest-path "$ROOT_DIR/linux/Cargo.toml"
  fi
fi

# 3. Attach mode (connect to an already-running River socket)
if [[ -n "$ATTACH_DISPLAY" ]]; then
  echo "[run_river] Attaching phoenix-river to WAYLAND_DISPLAY=$ATTACH_DISPLAY"
  exec env WAYLAND_DISPLAY="$ATTACH_DISPLAY" \
    "$BIN_PATH" --debug --config "$CONFIG_PATH" "${EXTRA_ARGS[@]}"
fi

# 4. Nested River mode
if ! command -v river >/dev/null 2>&1; then
  echo "[run_river] Error: 'river' not found in PATH." >&2
  echo "[run_river] Install River 0.4+ (e.g. on NixOS: 'nix shell nixpkgs#river -c ./run_river.sh')." >&2
  exit 1
fi

CMD_STR="$(printf '%q ' "$BIN_PATH" --debug --config "$CONFIG_PATH" "${EXTRA_ARGS[@]}")"
echo "[run_river] Launching nested River with: $CMD_STR"
exec river -c "$CMD_STR"
