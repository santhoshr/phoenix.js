#!/usr/bin/env bash
# ============================================================================
# restore.sh -- Restore all window sizes and positions (macOS & Linux)
# Works even when Phoenix.app / phoenix-river is not running.
# ============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DO_STOP=0
DRY_RUN=0
VERBOSE=0
CUSTOM_STORAGE=""

show_help() {
  cat <<'EOF'
Usage: ./restore.sh [options]

Restores all windows to their pre-WM size and position using the persisted
window restore ledger, and rescues any off-screen parked or shaded windows
onto visible monitor bounds. Works even if Phoenix is not running.

Options:
  --stop, --kill       Stop running Phoenix / phoenix-hlwm-bg / phoenix-river first
  --dry-run, -n        Print planned window restorations without moving windows
  --storage <path>     Override path to Phoenix storage.json
  --verbose, -v        Print per-window restore details
  -h, --help, help     Show this help
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    -h|--help|help)
      show_help
      exit 0
      ;;
    --stop|--kill)
      DO_STOP=1
      shift
      ;;
    --dry-run|-n)
      DRY_RUN=1
      shift
      ;;
    --verbose|-v)
      VERBOSE=1
      shift
      ;;
    --storage)
      if [ $# -lt 2 ]; then
        echo "[ERROR] --storage requires a file path" >&2
        exit 1
      fi
      CUSTOM_STORAGE="$2"
      shift 2
      ;;
    *)
      echo "[ERROR] Unknown argument: $1" >&2
      echo "Run './restore.sh --help' for usage." >&2
      exit 1
      ;;
  esac
done

OS_NAME="$(uname -s)"

stop_mac_bg_daemon() {
  local pidfile="/tmp/phoenix-hlwm-bg.pid"
  if [ -f "$pidfile" ]; then
    local bg_pid
    bg_pid="$(cat "$pidfile" 2>/dev/null || true)"
    if [ -n "$bg_pid" ] && kill -0 "$bg_pid" 2>/dev/null; then
      kill -TERM "$bg_pid" 2>/dev/null || true
    fi
    rm -f "$pidfile" 2>/dev/null || true
  fi
  pkill -TERM -x phoenix-hlwm-bg 2>/dev/null || true
}

run_macos_restore() {
  local phoenix_running=0
  if pgrep -x "Phoenix" >/dev/null 2>&1; then
    phoenix_running=1
  fi

  if [ "$DO_STOP" -eq 1 ]; then
    if [ "$DRY_RUN" -eq 1 ]; then
      echo "[DRY-RUN] Would stop Phoenix.app and phoenix-hlwm-bg"
    else
      stop_mac_bg_daemon
      if [ "$phoenix_running" -eq 1 ]; then
        echo "[STOP] Quitting Phoenix.app..."
        /usr/bin/osascript -e 'tell application "Phoenix" to quit' >/dev/null 2>&1 || true
        local waited=0
        while pgrep -x "Phoenix" >/dev/null 2>&1 && [ "$waited" -lt 15 ]; do
          sleep 0.1
          waited=$((waited + 1))
        done
        if pgrep -x "Phoenix" >/dev/null 2>&1; then
          killall Phoenix >/dev/null 2>&1 || true
          sleep 0.2
        fi
        phoenix_running=0
      fi
    fi
  else
    if [ "$phoenix_running" -eq 1 ]; then
      echo "[WARN] Phoenix.app is currently running. Pass --stop to quit it first so it does not re-tile windows."
    elif [ "$DRY_RUN" -eq 0 ]; then
      # Clean up orphaned background frame daemon if Phoenix.app crashed
      stop_mac_bg_daemon
    fi
  fi

  local storage_rel="$HOME/Library/Application Support/Phoenix/storage.json"
  local storage_dbg="$HOME/Library/Application Support/Phoenix/storage.debug.json"

  RESTORE_STORAGE_CUSTOM="$CUSTOM_STORAGE" \
  RESTORE_STORAGE_REL="$storage_rel" \
  RESTORE_STORAGE_DBG="$storage_dbg" \
  RESTORE_DRY_RUN="$DRY_RUN" \
  RESTORE_VERBOSE="$VERBOSE" \
  /usr/bin/osascript -l JavaScript <<'JXA_EOF'
ObjC.import('Foundation');
ObjC.import('AppKit');

function envStr(name) {
  var v = $.NSProcessInfo.processInfo.environment.objectForKey(name);
  return v && !v.isNil() ? ObjC.unwrap(v) : '';
}

var customPath = envStr('RESTORE_STORAGE_CUSTOM');
var relPath = envStr('RESTORE_STORAGE_REL');
var dbgPath = envStr('RESTORE_STORAGE_DBG');
var dryRun = envStr('RESTORE_DRY_RUN') === '1';
var verbose = envStr('RESTORE_VERBOSE') === '1';

function readJsonFile(path) {
  if (!path) return null;
  var fm = $.NSFileManager.defaultManager;
  if (!fm.fileExistsAtPath(path)) return null;
  var data = $.NSData.dataWithContentsOfFile(path);
  if (!data || data.isNil()) return null;
  var str = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding);
  if (!str || str.isNil()) return null;
  try {
    return JSON.parse(ObjC.unwrap(str));
  } catch (e) {
    return null;
  }
}

function writeJsonFile(path, obj) {
  if (!path || dryRun) return;
  try {
    var text = JSON.stringify(obj, null, 2);
    var nsStr = $(text);
    var tmp = path + '.tmp';
    var ok = nsStr.writeToFileAtomicallyEncodingError(tmp, true, $.NSUTF8StringEncoding, null);
    if (ok) {
      var fm = $.NSFileManager.defaultManager;
      fm.removeItemAtPathError(path, null);
      fm.moveItemAtPathToPathError(tmp, path, null);
    }
  } catch (e) {}
}

var chosenPath = '';
var storageObj = null;
var ledger = null;

if (customPath) {
  chosenPath = customPath;
  storageObj = readJsonFile(customPath);
  ledger = storageObj ? storageObj.hlwm_window_restore_ledger_v1 : null;
} else {
  var relObj = readJsonFile(relPath);
  var dbgObj = readJsonFile(dbgPath);
  var relLedger = relObj ? relObj.hlwm_window_restore_ledger_v1 : null;
  var dbgLedger = dbgObj ? dbgObj.hlwm_window_restore_ledger_v1 : null;
  var relTs = relLedger && typeof relLedger.updatedAt === 'number' ? relLedger.updatedAt : -1;
  var dbgTs = dbgLedger && typeof dbgLedger.updatedAt === 'number' ? dbgLedger.updatedAt : -1;
  if (dbgLedger && dbgTs > relTs) {
    chosenPath = dbgPath;
    storageObj = dbgObj;
    ledger = dbgLedger;
  } else if (relObj) {
    chosenPath = relPath;
    storageObj = relObj;
    ledger = relLedger;
  } else if (dbgObj) {
    chosenPath = dbgPath;
    storageObj = dbgObj;
    ledger = dbgLedger;
  }
}

var entries = (ledger && Array.isArray(ledger.entries)) ? ledger.entries : [];

// Enumerate connected NSScreens in flipped top-left coordinates (matching Phoenix Window.frame())
var nsScreens = $.NSScreen.screens;
var screenCount = nsScreens ? Number(nsScreens.count) : 0;
var primaryFullH = 900;
if (screenCount > 0) {
  primaryFullH = Number(nsScreens.objectAtIndex(0).frame.size.height) || 900;
}

var screens = [];
for (var si = 0; si < screenCount; si++) {
  var s = nsScreens.objectAtIndex(si);
  var f = s.frame;
  var vf = s.visibleFrame;
  var fullX = Math.round(Number(f.origin.x));
  var fullY = Math.round(primaryFullH - (Number(f.origin.y) + Number(f.size.height)));
  var fullW = Math.round(Number(f.size.width));
  var fullH = Math.round(Number(f.size.height));

  var visX = Math.round(Number(vf.origin.x));
  var visY = Math.round(primaryFullH - (Number(vf.origin.y) + Number(vf.size.height)));
  var visW = Math.round(Number(vf.size.width));
  var visH = Math.round(Number(vf.size.height));

  screens.push({
    full: { x: fullX, y: fullY, width: fullW, height: fullH },
    vis: { x: visX, y: visY, width: visW, height: visH }
  });
}
if (screens.length === 0) {
  screens.push({
    full: { x: 0, y: 0, width: 1440, height: 900 },
    vis: { x: 0, y: 25, width: 1440, height: 875 }
  });
}

var primaryVis = screens[0].vis;

function isValidRect(r) {
  return Boolean(
    r &&
    isFinite(r.x) && isFinite(r.y) &&
    isFinite(r.width) && isFinite(r.height) &&
    r.width >= 60 && r.height > 44 &&
    r.x > -10000 && r.y > -10000
  );
}

function isParkedOrShaded(r) {
  if (!r || r.width < 60 || r.height <= 44 || r.x <= -10000 || r.y <= -10000) return true;
  var onAny = false;
  for (var i = 0; i < screens.length; i++) {
    var sf = screens[i].full;
    var sv = screens[i].vis;
    if (r.x >= sv.x + sv.width - 16 && r.y >= sv.y + sv.height - 16) return true;
    if (r.x >= sf.x + sf.width - 16 && r.y >= sf.y + sf.height - 16) return true;
    var ix1 = Math.max(r.x, sf.x);
    var iy1 = Math.max(r.y, sf.y);
    var ix2 = Math.min(r.x + r.width, sf.x + sf.width);
    var iy2 = Math.min(r.y + r.height, sf.y + sf.height);
    if (ix2 - ix1 >= 24 && iy2 - iy1 >= 24) onAny = true;
  }
  return !onAny;
}

function clampToScreens(r) {
  var rx = Math.round(r.x);
  var ry = Math.round(r.y);
  var rw = Math.max(120, Math.round(r.width));
  var rh = Math.max(80, Math.round(r.height));

  for (var i = 0; i < screens.length; i++) {
    var sf = screens[i].full;
    var sv = screens[i].vis;
    if (rx >= sv.x + sv.width - 16 && ry >= sv.y + sv.height - 16) continue;
    var ix1 = Math.max(rx, sf.x);
    var iy1 = Math.max(ry, sf.y);
    var ix2 = Math.min(rx + rw, sf.x + sf.width);
    var iy2 = Math.min(ry + rh, sf.y + sf.height);
    var topOk = ry >= sf.y - 12 && ry <= sv.y + sv.height - 28;
    if (ix2 - ix1 >= 60 && iy2 - iy1 >= 32 && topOk) {
      return { x: rx, y: ry, width: rw, height: rh };
    }
  }

  var w = Math.min(Math.max(200, rw), Math.max(200, primaryVis.width));
  var h = Math.min(Math.max(150, rh), Math.max(150, primaryVis.height));
  var x = Math.max(primaryVis.x, Math.min(primaryVis.x + primaryVis.width - w, rx));
  var y = Math.max(primaryVis.y, Math.min(primaryVis.y + primaryVis.height - h, ry));
  return { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) };
}

function fallbackCenteredRect(cur, idx) {
  var w = (cur && cur.width >= 200)
    ? Math.min(Math.round(cur.width), primaryVis.width)
    : Math.max(240, Math.round(primaryVis.width * 0.7));
  var h = (cur && cur.height > 48)
    ? Math.min(Math.round(cur.height), primaryVis.height)
    : Math.max(180, Math.round(primaryVis.height * 0.72));
  var off = (idx % 6) * 24;
  var x = Math.min(primaryVis.x + primaryVis.width - w, primaryVis.x + Math.max(0, Math.round((primaryVis.width - w) / 2)) + off);
  var y = Math.min(primaryVis.y + primaryVis.height - h, primaryVis.y + Math.max(0, Math.round((primaryVis.height - h) / 2)) + off);
  return { x: Math.max(primaryVis.x, x), y: Math.max(primaryVis.y, y), width: w, height: h };
}

var ignoredBundles = {
  'org.khirviko.Phoenix': true,
  'com.apple.notificationcenterui': true,
  'com.apple.controlcenter': true,
  'com.apple.Spotlight': true,
  'com.apple.systemuiserver': true,
  'com.apple.WindowManager': true,
  'com.apple.dock': true,
  'com.apple.loginwindow': true,
  'com.apple.UserNotificationCenter': true
};

var ignoredNames = {
  'Phoenix': true,
  'phoenix-hlwm-bg': true
};

var se = Application('System Events');
var procs = [];
try {
  procs = se.applicationProcesses.whose({ backgroundOnly: false })();
} catch (e) {
  console.log('[ERROR] System Events Accessibility query failed: ' + e);
  $.exit(1);
}

var claimed = {};
var restoredFromLedger = 0;
var rescuedOffscreen = 0;
var unchangedCount = 0;
var rescueIdx = 0;

function appMatchesEntry(entry, pid, appName, bundleId) {
  if (pid && entry.pid && Number(entry.pid) === pid) return true;
  if (bundleId && entry.bundleId && String(entry.bundleId) === bundleId) return true;
  if (appName && entry.appName && String(entry.appName).toLowerCase() === appName.toLowerCase()) return true;
  return false;
}

for (var pi = 0; pi < procs.length; pi++) {
  var proc = procs[pi];
  var procName = '';
  var procBundle = '';
  var procPid = 0;
  try { procName = String(proc.name() || ''); } catch (e) {}
  try { procBundle = String(proc.bundleIdentifier() || ''); } catch (e) {}
  try { procPid = Number(proc.unixId() || 0); } catch (e) {}

  if (ignoredNames[procName] || (procBundle && ignoredBundles[procBundle])) continue;

  var hasAnyEntryForProc = false;
  for (var ei = 0; ei < entries.length; ei++) {
    if (!claimed[ei] && appMatchesEntry(entries[ei], procPid, procName, procBundle)) {
      hasAnyEntryForProc = true;
      break;
    }
  }

  if (hasAnyEntryForProc && !dryRun) {
    try {
      if (!proc.visible()) proc.visible = true;
    } catch (e) {}
  }

  var wins = [];
  try { wins = proc.windows() || []; } catch (e) { continue; }
  if (!wins || wins.length === 0) continue;

  var winInfos = [];
  for (var wi = 0; wi < wins.length; wi++) {
    var w = wins[wi];
    var pos = null;
    var sz = null;
    var wTitle = '';
    var subrole = '';
    try { pos = w.position(); sz = w.size(); } catch (e) { continue; }
    if (!pos || !sz || sz[0] < 60 || sz[1] < 20) continue;
    try { wTitle = String(w.name() || '').trim(); } catch (e) {}
    try { subrole = String(w.subrole() || ''); } catch (e) {}
    if (subrole && subrole !== 'AXStandardWindow' && subrole !== 'AXDialog' && !hasAnyEntryForProc) {
      continue;
    }
    winInfos.push({
      win: w,
      title: wTitle,
      cur: { x: Number(pos[0]), y: Number(pos[1]), width: Number(sz[0]), height: Number(sz[1]) }
    });
  }

  for (var k = 0; k < winInfos.length; k++) {
    var info = winInfos[k];
    var matchIdx = -1;

    // 1. Exact PID + Title
    if (procPid > 0 && info.title) {
      for (var i1 = 0; i1 < entries.length; i1++) {
        if (claimed[i1]) continue;
        var e1 = entries[i1];
        if (Number(e1.pid) === procPid && isValidRect(e1.rect)) {
          if (e1.rawTitle === info.title || e1.title === info.title) {
            matchIdx = i1;
            break;
          }
        }
      }
    }

    // 2. App/Bundle + Title
    if (matchIdx < 0 && info.title) {
      for (var i2 = 0; i2 < entries.length; i2++) {
        if (claimed[i2]) continue;
        var e2 = entries[i2];
        if (appMatchesEntry(e2, 0, procName, procBundle) && isValidRect(e2.rect)) {
          if (e2.rawTitle === info.title || e2.title === info.title) {
            matchIdx = i2;
            break;
          }
        }
      }
    }

    // 3. Single-window PID match
    if (matchIdx < 0 && procPid > 0 && winInfos.length === 1) {
      var pidMatches = [];
      for (var i3 = 0; i3 < entries.length; i3++) {
        if (!claimed[i3] && Number(entries[i3].pid) === procPid && isValidRect(entries[i3].rect)) {
          pidMatches.push(i3);
        }
      }
      if (pidMatches.length === 1) matchIdx = pidMatches[0];
    }

    // 4. Single-window App/Bundle match
    if (matchIdx < 0 && winInfos.length === 1) {
      var appMatches = [];
      for (var i4 = 0; i4 < entries.length; i4++) {
        if (!claimed[i4] && appMatchesEntry(entries[i4], 0, procName, procBundle) && isValidRect(entries[i4].rect)) {
          appMatches.push(i4);
        }
      }
      if (appMatches.length === 1) matchIdx = appMatches[0];
    }

    // 5. Remaining unclaimed entry for exact same PID (multi-window title changed)
    if (matchIdx < 0 && procPid > 0) {
      for (var i5 = 0; i5 < entries.length; i5++) {
        if (!claimed[i5] && Number(entries[i5].pid) === procPid && isValidRect(entries[i5].rect)) {
          matchIdx = i5;
          break;
        }
      }
    }

    var target = null;
    var fromLedger = false;
    if (matchIdx >= 0) {
      claimed[matchIdx] = true;
      target = clampToScreens(entries[matchIdx].rect);
      fromLedger = true;
    } else if (isParkedOrShaded(info.cur)) {
      target = fallbackCenteredRect(info.cur, rescueIdx++);
      fromLedger = false;
    }

    if (!target) continue;

    var isMinimized = false;
    try {
      var minCheck = info.win.attributes.byName('AXMinimized');
      isMinimized = Boolean(minCheck && minCheck.value() === true);
    } catch (e) {}

    var alreadyThere =
      !isMinimized &&
      Math.abs(info.cur.x - target.x) <= 2 &&
      Math.abs(info.cur.y - target.y) <= 2 &&
      Math.abs(info.cur.width - target.width) <= 2 &&
      Math.abs(info.cur.height - target.height) <= 2;

    if (alreadyThere) {
      unchangedCount++;
      continue;
    }

    if (verbose || dryRun) {
      var tag = dryRun ? '[DRY-RUN]' : (fromLedger ? '[LEDGER]' : '[RESCUE]');
      console.log(
        tag + ' ' + procName + (info.title ? ' ("' + info.title + '")' : '') +
        ': (' + info.cur.x + ',' + info.cur.y + ' ' + info.cur.width + 'x' + info.cur.height + ')' +
        ' -> (' + target.x + ',' + target.y + ' ' + target.width + 'x' + target.height + ')' +
        (isMinimized ? ' [unminimize]' : '')
      );
    }

    if (!dryRun) {
      if (isMinimized) {
        try {
          var minAttr = info.win.attributes.byName('AXMinimized');
          if (minAttr) minAttr.value = false;
        } catch (e) {}
      }
      } catch (e) {}
      try { info.win.size = [target.width, target.height]; } catch (e) {}
      try { info.win.position = [target.x, target.y]; } catch (e) {}
      try { info.win.size = [target.width, target.height]; } catch (e) {}
    }

    if (fromLedger) restoredFromLedger++;
    else rescuedOffscreen++;
  }
}

if (!dryRun && storageObj && ledger && ledger.active === true && chosenPath) {
  ledger.active = false;
  storageObj.hlwm_window_restore_ledger_v1 = ledger;
  writeJsonFile(chosenPath, storageObj);
}

var ledgerInfo = chosenPath ? (' (ledger: ' + chosenPath + ', entries: ' + entries.length + ')') : ' (no ledger file found; ran rescue scan)';
if (dryRun) {
  console.log('[DRY-RUN] Would restore ' + restoredFromLedger + ' window(s) from ledger and rescue ' + rescuedOffscreen + ' parked/shaded window(s)' + ledgerInfo);
} else {
  console.log('[RESTORE] Restored ' + restoredFromLedger + ' window(s) from ledger, rescued ' + rescuedOffscreen + ' parked/shaded window(s), ' + unchangedCount + ' already in place' + ledgerInfo);
}
JXA_EOF
}

find_phoenix_river_bin() {
  if [ -x "$SCRIPT_DIR/linux/target/release/phoenix-river" ]; then
    printf '%s\n' "$SCRIPT_DIR/linux/target/release/phoenix-river"
    return 0
  fi
  if [ -x "$SCRIPT_DIR/linux/target/debug/phoenix-river" ]; then
    printf '%s\n' "$SCRIPT_DIR/linux/target/debug/phoenix-river"
    return 0
  fi
  if command -v phoenix-river >/dev/null 2>&1; then
    command -v phoenix-river
    return 0
  fi
  return 1
}

run_linux_restore() {
  local storage_path="$CUSTOM_STORAGE"
  if [ -z "$storage_path" ]; then
    local xdg="${XDG_CONFIG_HOME:-$HOME/.config}"
    storage_path="$xdg/phoenix-river/storage.json"
  fi

  local river_running=0
  if pgrep -x "phoenix-river" >/dev/null 2>&1; then
    river_running=1
  fi

  if [ "$DO_STOP" -eq 1 ] && [ "$river_running" -eq 1 ]; then
    if [ "$DRY_RUN" -eq 1 ]; then
      echo "[DRY-RUN] Would stop phoenix-river (SIGTERM triggers built-in window restore)"
    else
      echo "[STOP] Stopping phoenix-river (restoring windows on exit)..."
      pkill -TERM -x phoenix-river 2>/dev/null || true
      local waited=0
      while pgrep -x "phoenix-river" >/dev/null 2>&1 && [ "$waited" -lt 20 ]; do
        sleep 0.1
        waited=$((waited + 1))
      done
      if pgrep -x "phoenix-river" >/dev/null 2>&1; then
        pkill -KILL -x phoenix-river 2>/dev/null || true
        sleep 0.1
      else
        echo "[RESTORE] phoenix-river exited cleanly and restored session windows."
        return 0
      fi
      river_running=0
    fi
  elif [ "$river_running" -eq 1 ]; then
    echo "[WARN] phoenix-river is currently running. Pass --stop to stop it and restore windows."
    return 0
  fi

  # 1. Wayland / River standalone restore via `phoenix-river --restore`
  if [ -n "${WAYLAND_DISPLAY:-}" ]; then
    local pr_bin=""
    if pr_bin="$(find_phoenix_river_bin)"; then
      if [ "$DRY_RUN" -eq 1 ]; then
        echo "[DRY-RUN] Would run: $pr_bin --restore (ledger: $storage_path)"
        return 0
      fi
      if "$pr_bin" --restore; then
        echo "[RESTORE] Restored Wayland/River windows via phoenix-river --restore (ledger: $storage_path)"
        return 0
      fi
    fi
  fi

  # 2. X11 fallback via python3 + wmctrl/xdotool if running on X11
  if [ -n "${DISPLAY:-}" ] && command -v python3 >/dev/null 2>&1 && command -v wmctrl >/dev/null 2>&1; then
    RESTORE_STORAGE_PATH="$storage_path" \
    RESTORE_DRY_RUN="$DRY_RUN" \
    RESTORE_VERBOSE="$VERBOSE" \
    python3 - <<'PY_EOF'
import json
import os
import subprocess
import sys

storage_path = os.environ.get("RESTORE_STORAGE_PATH", "")
dry_run = os.environ.get("RESTORE_DRY_RUN") == "1"
verbose = os.environ.get("RESTORE_VERBOSE") == "1"

entries = []
storage_obj = None
if storage_path and os.path.isfile(storage_path):
    try:
        with open(storage_path, "r", encoding="utf-8") as fh:
            storage_obj = json.load(fh)
            ledger = storage_obj.get("hlwm_window_restore_ledger_v1") or {}
            entries = ledger.get("entries") or []
    except Exception:
        entries = []

out = subprocess.check_output(["wmctrl", "-lGpx"], text=True, errors="replace")
claimed = set()
restored = 0
rescued = 0

for line in out.splitlines():
    parts = line.split(None, 8)
    if len(parts) < 8:
        continue
    wid, desk, pid_s, x_s, y_s, w_s, h_s, wm_class = parts[:8]
    title = parts[8].strip() if len(parts) > 8 else ""
    if desk == "-1":
        continue
    pid = int(pid_s) if pid_s.isdigit() else 0
    cx, cy, cw, ch = int(x_s), int(y_s), int(w_s), int(h_s)
    app_part = wm_class.split(".")[-1].lower()

    match_idx = None
    for idx, e in enumerate(entries):
        if idx in claimed:
            continue
        r = e.get("rect") or {}
        if not (r.get("width", 0) >= 60 and r.get("height", 0) > 44):
            continue
        e_pid = int(e.get("pid") or 0)
        e_app = str(e.get("appName") or "").lower()
        e_rt = str(e.get("rawTitle") or "")
        e_t = str(e.get("title") or "")
        if (pid and e_pid == pid and title and title in (e_rt, e_t)) or (
            e_app and e_app == app_part and title and title in (e_rt, e_t)
        ):
            match_idx = idx
            break

    if match_idx is None and pid > 0:
        cands = [
            i for i, e in enumerate(entries)
            if i not in claimed and int(e.get("pid") or 0) == pid
        ]
        if len(cands) == 1:
            match_idx = cands[0]

    target = None
    from_ledger = False
    if match_idx is not None:
        claimed.add(match_idx)
        r = entries[match_idx]["rect"]
        target = (int(round(r["x"])), int(round(r["y"])), int(round(r["width"])), int(round(r["height"])))
        from_ledger = True
    elif cx <= -5000 or cy <= -5000 or ch <= 44:
        target = (120, 90, max(640, cw), max(480, ch if ch > 48 else 600))

    if not target:
        continue
    tx, ty, tw, th = target
    if verbose or dry_run:
        tag = "[DRY-RUN]" if dry_run else ("[LEDGER]" if from_ledger else "[RESCUE]")
        print(f"{tag} {wm_class} ({title}): ({cx},{cy} {cw}x{ch}) -> ({tx},{ty} {tw}x{th})")
    if not dry_run:
        subprocess.run(["wmctrl", "-i", "-r", wid, "-b", "remove,maximized_vert,maximized_horz,shaded,hidden"], check=False)
        subprocess.run(["wmctrl", "-i", "-r", wid, "-e", f"0,{tx},{ty},{tw},{th}"], check=False)
    if from_ledger:
        restored += 1
    else:
        rescued += 1

print(f"[RESTORE] X11 restored {restored} window(s) from ledger, rescued {rescued} parked/shaded window(s).")
PY_EOF
    return 0
  fi

  echo "[ERROR] Could not connect to River (phoenix-river binary not built or WAYLAND_DISPLAY unset) and wmctrl X11 fallback unavailable." >&2
  exit 1
}

case "$OS_NAME" in
  Darwin)
    run_macos_restore
    ;;
  Linux)
    run_linux_restore
    ;;
  *)
    echo "[ERROR] Unsupported OS '$OS_NAME'. On Windows, run restore.cmd." >&2
    exit 1
    ;;
esac
