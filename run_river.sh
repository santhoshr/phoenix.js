#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_PATH="$ROOT_DIR/.phoenix.js"
BUILD_PROFILE="release"
FORCE_BUILD=0
ATTACH_DISPLAY=""
SCALE_FACTOR=""
EXTRA_ARGS=()

usage() {
  cat <<'EOF'
Usage: ./run_river.sh [options] [-- <extra phoenix-river args>]

Builds (if needed) and launches phoenix-river (release build by default) inside
River 0.4+/0.5+ (nested if WAYLAND_DISPLAY/DISPLAY is set, or native DRM/KMS from TTY).

Options:
  --debug-build          Build & run the unoptimized debug binary (slower)
  --release              Build & run the optimized release binary (default)
  --build                Force rebuilding .phoenix.js and phoenix-river
  --scale <factor>       Apply output scale via wlr-randr once River starts (e.g. --scale 2)
  --config <path>        Path to .phoenix.js (default: ./.phoenix.js)
  --attach <display>     Attach to an existing River WAYLAND_DISPLAY instead of spawning river
  -h, --help             Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --debug-build)
      BUILD_PROFILE="debug"
      shift
      ;;
    --release)
      BUILD_PROFILE="release"
      shift
      ;;
    --build)
      FORCE_BUILD=1
      shift
      ;;
    --scale)
      SCALE_FACTOR="$2"
      shift 2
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

# 2. Build phoenix-river binary (release by default for low latency)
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

# 4. Detect nested vs. TTY mode
if [[ -n "${WAYLAND_DISPLAY:-}" || -n "${DISPLAY:-}" ]]; then
  echo "[run_river] Detected active graphical session -> launching River NESTED..."
else
  echo "[run_river] Detected TTY -> launching River natively on DRM/KMS..."
  export XDG_SESSION_TYPE=wayland
  export XDG_CURRENT_DESKTOP=river
  export WLR_NO_HARDWARE_CURSORS=1
fi
export XKB_DEFAULT_LAYOUT="${XKB_DEFAULT_LAYOUT:-us}"

WM_CMD="$(printf '%q ' "$BIN_PATH" --debug --config "$CONFIG_PATH" "${EXTRA_ARGS[@]}")"

# Ensure river (and wlr-randr when --scale is requested) are available, falling back to nix-shell
NEED_PKGS=()
command -v river >/dev/null 2>&1 || NEED_PKGS+=("river")
if [[ -n "$SCALE_FACTOR" ]] && ! command -v wlr-randr >/dev/null 2>&1; then
  NEED_PKGS+=("wlr-randr")
fi

if [[ -n "$SCALE_FACTOR" ]]; then
  INIT_WRAPPER="$(mktemp /tmp/phoenix-river-init.XXXXXX.sh)"
  cat >"$INIT_WRAPPER" <<EOF
#!/usr/bin/env sh
(
  i=0
  while [ "\$i" -lt 30 ]; do
    OUTS=\$(wlr-randr 2>/dev/null | sed -n 's/^\([^ ][^ ]*\) .*/\1/p')
    if [ -n "\$OUTS" ]; then
      for o in \$OUTS; do
        echo "[run_river] Scaling output \$o -> $SCALE_FACTOR" >&2
        wlr-randr --output "\$o" --scale "$SCALE_FACTOR" >&2 || true
      done
      break
    fi
    sleep 0.1
    i=\$((i + 1))
  done
) &
exec $WM_CMD
EOF
  chmod +x "$INIT_WRAPPER"
  INIT_CMD="$INIT_WRAPPER"
else
  INIT_CMD="$WM_CMD"
fi

if [[ "${#NEED_PKGS[@]}" -eq 0 ]]; then
  echo "[run_river] Launching River..."
  exec river -c "$INIT_CMD"
elif command -v nix-shell >/dev/null 2>&1; then
  echo "[run_river] Missing (${NEED_PKGS[*]}); launching via nix-shell..."
  exec nix-shell -p "${NEED_PKGS[@]}" --run "river -c $(printf '%q' "$INIT_CMD")"
else
  echo "[run_river] Error: missing required tools: ${NEED_PKGS[*]}" >&2
  exit 1
fi
