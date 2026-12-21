#!/usr/bin/env bash
set -euo pipefail

SCRIPT_PATH="$(readlink -f "${BASH_SOURCE[0]}")"
ROOT_DIR="$(cd "$(dirname "$SCRIPT_PATH")" && pwd)"
CONFIG_PATH="$ROOT_DIR/.phoenix.js"
BUILD_PROFILE="release"
FORCE_BUILD=0
ATTACH_DISPLAY=""
SCALE_FACTOR=""
RESOLUTION=""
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
  1x | 1.5x | 2x        Apply output scale via wlr-randr once River starts
  --res <res>            Output resolution: default, pbp (1920x2160), or <W>x<H>
  default | pbp | <W>x<H>  Output resolution via wlr-randr (default: monitor preferred; pbp: 1920x2160)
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
    --res)
      case "$2" in
        default) RESOLUTION="" ;;
        pbp) RESOLUTION="1920x2160" ;;
        *) RESOLUTION="$2" ;;
      esac
      shift 2
      ;;
    default)
      RESOLUTION=""
      shift
      ;;
    pbp)
      RESOLUTION="1920x2160"
      shift
      ;;
    [0-9]*x[0-9]*)
      if [[ "$1" =~ ^[0-9]+x[0-9]+$ ]]; then
        RESOLUTION="$1"
      else
        EXTRA_ARGS+=("$1")
      fi
      shift
      ;;
    [0-9]*x)
      if [[ "$1" =~ ^[0-9]+(\.[0-9]+)?x$ ]]; then
        SCALE_FACTOR="${1%x}"
      else
        EXTRA_ARGS+=("$1")
      fi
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

# 1. Ensure .phoenix.js exists and is newer than src/ (or rebuild on --build)
NEEDS_JS_BUILD=0
if [[ "$FORCE_BUILD" -eq 1 || ! -f "$CONFIG_PATH" ]]; then
  NEEDS_JS_BUILD=1
elif [[ "$CONFIG_PATH" == "$ROOT_DIR/.phoenix.js" ]] && [[ -n "$(find "$ROOT_DIR/src" -type f -newer "$CONFIG_PATH" -print -quit)" ]]; then
  NEEDS_JS_BUILD=1
fi
if [[ "$NEEDS_JS_BUILD" -eq 1 ]]; then
  echo "[run_river] Building .phoenix.js..."
  (cd "$ROOT_DIR" && npm run build)
fi

# 2. Build phoenix-river binary (release by default for low latency, auto-rebuilding if Rust sources changed)
BIN_PATH="$ROOT_DIR/linux/target/$BUILD_PROFILE/phoenix-river"
NEEDS_RUST_BUILD=0
if [[ "$FORCE_BUILD" -eq 1 || ! -x "$BIN_PATH" ]]; then
  NEEDS_RUST_BUILD=1
elif [[ "$ROOT_DIR/linux/Cargo.toml" -nt "$BIN_PATH" ]] || [[ -n "$(find "$ROOT_DIR/linux/src" "$ROOT_DIR/linux/protocols" -type f -newer "$BIN_PATH" -print -quit)" ]]; then
  NEEDS_RUST_BUILD=1
fi
if [[ "$NEEDS_RUST_BUILD" -eq 1 ]]; then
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
IS_TTY=0
if [[ -n "${WAYLAND_DISPLAY:-}" || -n "${DISPLAY:-}" ]]; then
  echo "[run_river] Detected active graphical session -> launching River NESTED..."
else
  IS_TTY=1
  echo "[run_river] Detected TTY -> launching River natively on DRM/KMS..."
  export XDG_SESSION_TYPE=wayland
  export XDG_CURRENT_DESKTOP=river
  export WLR_NO_HARDWARE_CURSORS=1
fi
# Force GTK/Qt/Electron/Firefox/SDL apps onto native Wayland with fractional HiDPI support
export GDK_BACKEND="${GDK_BACKEND:-wayland,x11,*}"
export QT_QPA_PLATFORM="${QT_QPA_PLATFORM:-wayland;xcb}"
export QT_AUTO_SCREEN_SCALE_FACTOR="${QT_AUTO_SCREEN_SCALE_FACTOR:-1}"
export QT_ENABLE_HIGHDPI_SCALING="${QT_ENABLE_HIGHDPI_SCALING:-1}"
export QT_SCALE_FACTOR_ROUNDING_POLICY="${QT_SCALE_FACTOR_ROUNDING_POLICY:-PassThrough}"
export QT_WAYLAND_DISABLE_WINDOWDECORATION="${QT_WAYLAND_DISABLE_WINDOWDECORATION:-1}"
export MOZ_ENABLE_WAYLAND="${MOZ_ENABLE_WAYLAND:-1}"
export NIXOS_OZONE_WL="${NIXOS_OZONE_WL:-1}"
export ELECTRON_OZONE_PLATFORM_HINT="${ELECTRON_OZONE_PLATFORM_HINT:-auto}"
export SDL_VIDEODRIVER="${SDL_VIDEODRIVER:-wayland}"
export _JAVA_AWT_WM_NONREPARENTING="${_JAVA_AWT_WM_NONREPARENTING:-1}"

export XKB_DEFAULT_LAYOUT="${XKB_DEFAULT_LAYOUT:-us}"
# Prevent XKB from turning Ctrl+Alt+F1..F12 into XF86Switch_VT_* so CTRL+META+F-keys reach phoenix-river
if [[ -n "${XKB_DEFAULT_OPTIONS:-}" ]]; then
  case ",$XKB_DEFAULT_OPTIONS," in
    *,srvrkeys:none,*) ;;
    *) export XKB_DEFAULT_OPTIONS="$XKB_DEFAULT_OPTIONS,srvrkeys:none" ;;
  esac
else
  export XKB_DEFAULT_OPTIONS="srvrkeys:none"
fi

SCALE_ARGS=()
if [[ -n "$SCALE_FACTOR" ]]; then
  SCALE_ARGS=(--scale "$SCALE_FACTOR")
fi
WM_CMD="$(printf '%q ' "$BIN_PATH" --debug --config "$CONFIG_PATH" "${SCALE_ARGS[@]}" "${EXTRA_ARGS[@]}")"
PRELUDE_CMDS=()
if [[ "$IS_TTY" -eq 1 ]] && command -v dbus-update-activation-environment >/dev/null 2>&1; then
  PRELUDE_CMDS+=("dbus-update-activation-environment --systemd WAYLAND_DISPLAY XDG_CURRENT_DESKTOP XDG_SESSION_TYPE >/dev/null 2>&1 || true")
fi
if [[ -n "$RESOLUTION" ]]; then
  WLR_CMD="wlr-randr --output DP-2 --mode $(printf '%q' "$RESOLUTION")"
  if [[ -n "$SCALE_FACTOR" ]]; then
    WLR_CMD="$WLR_CMD --scale $(printf '%q' "$SCALE_FACTOR")"
  fi
  PRELUDE_CMDS+=("$WLR_CMD || true")
fi
if [[ "${#PRELUDE_CMDS[@]}" -gt 0 ]]; then
  PRELUDE_STR="$(IFS='; '; echo "${PRELUDE_CMDS[*]}")"
  WM_CMD="$PRELUDE_STR; exec $WM_CMD"
fi

# Ensure river (and wlr-randr when --scale or resolution is requested) are available, falling back to nix-shell
find_real_river() {
  local candidate resolved
  while IFS= read -r candidate; do
    resolved="$(readlink -f "$candidate" 2>/dev/null || true)"
    if [[ -n "$resolved" && "$resolved" != "$SCRIPT_PATH" ]]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done < <(type -aP river 2>/dev/null || true)
  return 1
}

NEED_PKGS=()
RIVER_BIN="$(find_real_river || true)"
if [[ -z "$RIVER_BIN" ]]; then
  NEED_PKGS+=("river")
  RIVER_CMD="river"
else
  RIVER_CMD="$RIVER_BIN"
fi
if [[ -n "$SCALE_FACTOR" || -n "$RESOLUTION" ]] && ! command -v wlr-randr >/dev/null 2>&1; then
  NEED_PKGS+=("wlr-randr")
fi

if [[ "${#NEED_PKGS[@]}" -eq 0 ]]; then
  echo "[run_river] Launching River..."
  exec "$RIVER_BIN" -c "$WM_CMD"
elif command -v nix-shell >/dev/null 2>&1; then
  echo "[run_river] Missing (${NEED_PKGS[*]}); launching via nix-shell..."
  exec nix-shell -p "${NEED_PKGS[@]}" --run "$(printf '%q' "$RIVER_CMD") -c $(printf '%q' "$WM_CMD")"
else
  echo "[run_river] Error: missing required tools: ${NEED_PKGS[*]}" >&2
  exit 1
fi
