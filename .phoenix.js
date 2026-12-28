// Generated from src/ by scripts/build.mjs — edit TypeScript files in src/ and rebuild.

"use strict";
(() => {
  // src/platform.ts
  function isWindows() {
    try {
      return typeof Phoenix !== "undefined" && Phoenix.platform === "windows";
    } catch (e) {
      return false;
    }
  }
  function isLinux() {
    try {
      return typeof Phoenix !== "undefined" && Phoenix.platform === "linux";
    } catch (e) {
      return false;
    }
  }
  function isNonMac() {
    return isWindows() || isLinux();
  }
  function getScreenScale(scr) {
    if (!isWindows() || !scr) return 1;
    try {
      if (typeof scr.scale === "function") {
        const s = Number(scr.scale());
        if (s > 1 && isFinite(s)) return s;
      }
    } catch (e) {
    }
    return 1;
  }
  function getScreenScaleById(screenId) {
    if (!isWindows() || !screenId) return 1;
    try {
      const all = Screen.all();
      for (let i = 0; i < all.length; i++) {
        if (all[i].identifier() === screenId) {
          return getScreenScale(all[i]);
        }
      }
    } catch (e) {
    }
    return 1;
  }
  function defaultTerminalApps() {
    if (isWindows()) {
      return ["WindowsTerminal", "wezterm-gui", "alacritty", "pwsh", "cmd"];
    }
    if (isLinux()) {
      return ["foot", "kitty", "alacritty", "wezterm", "ghostty"];
    }
    return ["Ghostty", "iTerm", "Alacritty", "kitty", "WezTerm", "Terminal"];
  }
  function defaultHudFont() {
    if (isWindows()) return "Cascadia Mono";
    if (isLinux()) return "JetBrains Mono";
    return "Menlo";
  }
  function desktopFallbackAppName() {
    if (isWindows()) return "explorer";
    if (isLinux()) return "desktop";
    return "Finder";
  }
  function shellPromptTitle() {
    if (isWindows()) return "Run command (cmd /c):";
    if (isLinux()) return "Run command (sh -c):";
    return "Run command (/bin/zsh -c):";
  }
  function parkPoint(scr) {
    if (isNonMac()) {
      return { x: -25e3, y: -25e3 };
    }
    const svf = scr.flippedVisibleFrame();
    return {
      x: Math.round(svf.x + svf.width - 2),
      y: Math.round(svf.y + svf.height - 2)
    };
  }
  function runShell(cmd, cb) {
    if (isWindows()) {
      Task.run("cmd.exe", ["/d", "/c", cmd], cb);
      return;
    }
    if (isLinux()) {
      Task.run("/bin/sh", ["-c", cmd], cb);
      return;
    }
    Task.run("/bin/zsh", ["-c", cmd], cb);
  }
  function runLoginShell(cmd, cb) {
    if (isWindows()) {
      Task.run("cmd.exe", ["/d", "/c", cmd], cb);
      return;
    }
    if (isLinux()) {
      Task.run("/bin/sh", ["-c", 'exec "${SHELL:-/bin/sh}" -lc "$1"', "_", cmd], cb);
      return;
    }
    Task.run("/bin/zsh", ["-lc", cmd], cb);
  }
  function launchNewTerminal() {
    if (isWindows()) {
      const candidates = [
        { exe: "wt.exe", args: ["-w", "new"] },
        { exe: "wezterm-gui.exe", args: [] },
        { exe: "alacritty.exe", args: [] },
        { exe: "pwsh.exe", args: [] },
        { exe: "cmd.exe", args: [] }
      ];
      const tryNext = (idx) => {
        if (idx >= candidates.length) return;
        const { exe, args } = candidates[idx];
        Task.run(exe, args, (task) => {
          if (task.status !== 0 && task.error) {
            tryNext(idx + 1);
          }
        });
      };
      tryNext(0);
      return true;
    }
    if (isLinux()) {
      Task.run(
        "/bin/sh",
        [
          "-c",
          'for t in "$TERMINAL" foot kitty alacritty wezterm ghostty x-terminal-emulator; do [ -n "$t" ] && command -v "$t" >/dev/null 2>&1 && exec "$t"; done; exit 1'
        ],
        void 0
      );
      return true;
    }
    return false;
  }
  function openApp(appName, bundleId, onDone) {
    if (isNonMac()) {
      const target = appName || bundleId || "";
      if (!target) {
        if (onDone) onDone(false);
        return;
      }
      try {
        App.launch(target, { focus: false }, (launched) => {
          if (launched) {
            if (onDone) onDone(true);
            return;
          }
          if (bundleId && bundleId !== target) {
            try {
              App.launch(bundleId, { focus: false }, (byId) => {
                if (onDone) onDone(Boolean(byId));
              });
            } catch (e) {
              if (onDone) onDone(false);
            }
            return;
          }
          if (onDone) onDone(false);
        });
      } catch (e) {
        if (onDone) onDone(false);
      }
      return;
    }
    const tryOpenByName = () => {
      if (!appName) {
        if (onDone) onDone(false);
        return;
      }
      try {
        Task.run("/usr/bin/open", ["-a", appName], (task) => {
          if (onDone) onDone(task.status === 0);
        });
      } catch (e) {
        if (onDone) onDone(false);
      }
    };
    if (bundleId) {
      try {
        Task.run("/usr/bin/open", ["-b", bundleId], (task) => {
          if (task.status === 0) {
            if (onDone) onDone(true);
          } else {
            tryOpenByName();
          }
        });
        return;
      } catch (e) {
        tryOpenByName();
        return;
      }
    }
    tryOpenByName();
  }
  function copyText(text) {
    if (isNonMac() && typeof Phoenix.copy === "function") {
      try {
        Phoenix.copy(text);
      } catch (e) {
      }
      return;
    }
    try {
      Task.run("/bin/zsh", ["-c", 'printf %s "$1" | /usr/bin/pbcopy', "_", text]);
    } catch (e) {
    }
  }
  function sleepDisplays() {
    if (isNonMac() && typeof Phoenix.sleepDisplays === "function") {
      try {
        Phoenix.sleepDisplays();
      } catch (e) {
      }
      return;
    }
    try {
      Task.run("/usr/bin/pmset", ["displaysleepnow"]);
    } catch (e) {
    }
  }
  function lockScreen() {
    if (isNonMac() && typeof Phoenix.lockScreen === "function") {
      try {
        Phoenix.lockScreen();
      } catch (e) {
      }
      return;
    }
    if (isWindows()) {
      try {
        Task.run("rundll32.exe", ["user32.dll,LockWorkStation"]);
      } catch (e) {
      }
      return;
    }
    if (isLinux()) {
      try {
        Task.run("/bin/sh", [
          "-c",
          "command -v loginctl >/dev/null 2>&1 && loginctl lock-session || (command -v swaylock >/dev/null 2>&1 && swaylock) || (command -v xdg-screensaver >/dev/null 2>&1 && xdg-screensaver lock)"
        ]);
      } catch (e) {
      }
      return;
    }
    try {
      Task.run("/usr/bin/open", ["-a", "ScreenSaverEngine"]);
    } catch (e) {
    }
  }
  var beforeQuitHook = null;
  function registerBeforeQuitHook(fn) {
    beforeQuitHook = fn;
  }
  function quitHost() {
    if (beforeQuitHook) {
      try {
        beforeQuitHook();
      } catch (e) {
      }
    }
    if (isWindows()) {
      try {
        const app = App.get("phoenix-win") || App.get("PhoenixWin");
        if (app) {
          app.terminate({ force: false });
          return;
        }
      } catch (e) {
      }
      return;
    }
    if (isLinux()) {
      try {
        const app = App.get("phoenix-river");
        if (app) {
          app.terminate({ force: false });
          return;
        }
      } catch (e) {
      }
      return;
    }
    try {
      const app = App.get("Phoenix");
      if (app) {
        app.terminate({ force: false });
        return;
      }
    } catch (e) {
    }
    try {
      Task.run("/usr/bin/killall", ["Phoenix"]);
    } catch (e) {
    }
  }
  function setSystemTheme(mode, onDone) {
    if (isLinux()) {
      const script = [
        'target="$1"',
        "if command -v dconf >/dev/null 2>&1; then",
        '  if [ "$target" = "toggle" ]; then',
        '    cur="$(dconf read /org/gnome/desktop/interface/color-scheme 2>/dev/null || true)"',
        `    if [ "$cur" = "'prefer-dark'" ]; then target="light"; else target="dark"; fi`,
        "  fi",
        '  if [ "$target" = "dark" ]; then',
        `    dconf write /org/gnome/desktop/interface/color-scheme "'prefer-dark'" && dconf write /org/gnome/desktop/interface/gtk-theme "'Adwaita-dark'"`,
        "  else",
        `    dconf write /org/gnome/desktop/interface/color-scheme "'prefer-light'" && dconf write /org/gnome/desktop/interface/gtk-theme "'Adwaita'"`,
        "  fi",
        '  printf "%s\\n" "$target"',
        "elif command -v gsettings >/dev/null 2>&1; then",
        '  if [ "$target" = "toggle" ]; then',
        '    cur="$(gsettings get org.gnome.desktop.interface color-scheme 2>/dev/null || true)"',
        `    if [ "$cur" = "'prefer-dark'" ]; then target="light"; else target="dark"; fi`,
        "  fi",
        '  if [ "$target" = "dark" ]; then',
        "    gsettings set org.gnome.desktop.interface color-scheme prefer-dark && gsettings set org.gnome.desktop.interface gtk-theme Adwaita-dark",
        "  else",
        "    gsettings set org.gnome.desktop.interface color-scheme prefer-light && gsettings set org.gnome.desktop.interface gtk-theme Adwaita",
        "  fi",
        '  printf "%s\\n" "$target"',
        "else",
        '  echo "Neither dconf nor gsettings found" >&2',
        "  exit 1",
        "fi"
      ].join("\n");
      Task.run("/bin/sh", ["-c", script, "_", mode], (task) => {
        if (!onDone) return;
        if (task.status === 0) {
          const out = String(task.output || "").trim();
          const applied = out === "light" ? "light" : "dark";
          onDone({ ok: true, mode: applied, message: `Theme: ${applied}` });
        } else {
          const err = String(task.error || task.output || "failed").trim();
          onDone({ ok: false, message: `Theme error: ${err}` });
        }
      });
      return;
    }
    if (isWindows()) {
      const ps = [
        `$t = '${mode}'`,
        `$p = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize'`,
        `if (!(Test-Path $p)) { New-Item -Path $p -Force | Out-Null }`,
        `if ($t -eq 'toggle') { $cur = (Get-ItemProperty -Path $p -Name AppsUseLightTheme -ErrorAction SilentlyContinue).AppsUseLightTheme; if ($cur -eq 0) { $t = 'light' } else { $t = 'dark' } }`,
        `$v = if ($t -eq 'dark') { 0 } else { 1 }`,
        `Set-ItemProperty -Path $p -Name AppsUseLightTheme -Value $v -Type DWord`,
        `Set-ItemProperty -Path $p -Name SystemUsesLightTheme -Value $v -Type DWord`,
        `Add-Type -Namespace Win32 -Name ThemeBroadcast -MemberDefinition '[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);' -ErrorAction SilentlyContinue`,
        `$res = [UIntPtr]::Zero`,
        `[Win32.ThemeBroadcast]::SendMessageTimeout([IntPtr]0xffff, 0x001A, [UIntPtr]::Zero, 'ImmersiveColorSet', 0x0002, 1000, [ref]$res) | Out-Null`,
        `Write-Output $t`
      ].join("; ");
      Task.run(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", ps],
        (task) => {
          if (!onDone) return;
          if (task.status === 0) {
            const out = String(task.output || "").trim().toLowerCase();
            const applied = out === "light" ? "light" : "dark";
            onDone({ ok: true, mode: applied, message: `Theme: ${applied}` });
          } else {
            const err = String(task.error || task.output || "failed").trim();
            onDone({ ok: false, message: `Theme error: ${err}` });
          }
        }
      );
      return;
    }
    const osa = mode === "toggle" ? 'tell application "System Events" to tell appearance preferences to set dark mode to not dark mode\ntell application "System Events" to tell appearance preferences to get dark mode' : `tell application "System Events" to tell appearance preferences to set dark mode to ${mode === "dark" ? "true" : "false"}
tell application "System Events" to tell appearance preferences to get dark mode`;
    Task.run("/usr/bin/osascript", ["-e", osa], (task) => {
      if (!onDone) return;
      if (task.status === 0) {
        const out = String(task.output || "").trim().toLowerCase();
        const applied = out === "true" ? "dark" : "light";
        onDone({ ok: true, mode: applied, message: `Theme: ${applied}` });
      } else {
        const err = String(task.error || task.output || "failed").trim();
        onDone({ ok: false, message: `Theme error: ${err}` });
      }
    });
  }

  // src/config.ts
  var DEFAULT_META = ["alt"];
  var DEFAULT_ALTMETA = ["alt", "shift"];
  var KEY_CONFIG = {
    META: [...DEFAULT_META],
    ALTMETA: [...DEFAULT_ALTMETA]
  };
  function formatModName(mods) {
    const cmdLabel = isWindows() ? "Win" : isLinux() ? "Super" : "Cmd";
    const map = {
      ctrl: "Ctrl",
      control: "Ctrl",
      alt: "Alt",
      option: "Alt",
      cmd: cmdLabel,
      command: cmdLabel,
      shift: "Shift"
    };
    return (mods || []).map((m) => map[String(m).toLowerCase()] || m).join("+");
  }
  function formatModSymbols(mods) {
    const map = {
      ctrl: "⌃",
      control: "⌃",
      alt: "⌥",
      option: "⌥",
      cmd: "⌘",
      command: "⌘",
      shift: "⇧"
    };
    return (mods || []).map((m) => map[String(m).toLowerCase()] || m).join("");
  }
  var META_LABEL = formatModName(KEY_CONFIG.META);
  var ALTMETA_LABEL = formatModName(KEY_CONFIG.ALTMETA);
  var META_SYM = formatModSymbols(KEY_CONFIG.META);
  var ALTMETA_SYM = formatModSymbols(KEY_CONFIG.ALTMETA);
  function setMetaModifiers(metaMods, altMetaMods) {
    const nextMeta = [...metaMods];
    const nextAltMeta = altMetaMods ? [...altMetaMods] : nextMeta.includes("shift") ? [...nextMeta] : [...nextMeta, "shift"];
    KEY_CONFIG.META = nextMeta;
    KEY_CONFIG.ALTMETA = nextAltMeta;
    CONFIG.META = nextMeta;
    CONFIG.ALTMETA = nextAltMeta;
    CONFIG.MOD = nextMeta;
    CONFIG.ALTMOD = nextAltMeta;
    META_LABEL = formatModName(nextMeta);
    ALTMETA_LABEL = formatModName(nextAltMeta);
    META_SYM = formatModSymbols(nextMeta);
    ALTMETA_SYM = formatModSymbols(nextAltMeta);
  }
  var CONFIG = {
    META: KEY_CONFIG.META,
    ALTMETA: KEY_CONFIG.ALTMETA,
    MOD: KEY_CONFIG.META,
    ALTMOD: KEY_CONFIG.ALTMETA,
    NUM_WORKSPACES: 10,
    GAP: 4,
    // Pixel gap between splits and screen edges
    RESIZE_STEP: 0.05,
    // 5% split ratio increment
    TERMINAL_APPS: defaultTerminalApps(),
    // 'park' moves hidden workspace/scratchpad windows off-screen
    // (instant, no minimize animation). 'minimize' uses OS minimize().
    HIDE_STRATEGY: "park",
    HUD_FONT: defaultHudFont(),
    HUD_WEIGHT: 11,
    HUD_CORNER: "top-right",
    SHOW_FRAME_TAB_BARS: false,
    // Optional per-split top tab bar overlays (Alt+B)
    // Fixed-size tab formatting & vim-style horizontal scrolling in HUD
    TAB_NAME_WIDTH: 11,
    // Fixed inner character width for each tab label (total cell width = 13 with [ ])
    HUD_VISIBLE_TABS: 2,
    // Number of fixed-size tabs shown at once per frame row between < and >
    BAR_VISIBLE_TABS: 3,
    // Number of fixed-size tabs shown at once in per-frame top tab bar
    SHADE_HEIGHT: 36
    // Collapsed height when a window is shaded (Alt+Z)
  };
  var OFFSCREEN_ORIGIN = { x: -3e4, y: -3e4 };
  var STORAGE_LAYOUT_KEY = "hlwm_saved_layout_v1";
  var STORAGE_WINDOWS_KEY = "hlwm_saved_windows_v1";
  var STORAGE_FAKENOTION_LAYOUT_KEY = "fakenotion_saved_layout_v1";
  var STORAGE_FAKENOTION_WINDOWS_KEY = "fakenotion_saved_windows_v1";
  var STORAGE_USER_PREFS_KEY = "hlwm_user_prefs_v1";
  var STORAGE_RESTORE_LEDGER_KEY = "hlwm_window_restore_ledger_v1";
  function getActiveLayoutStorageKey(isFakeNotion) {
    return isFakeNotion ? STORAGE_FAKENOTION_LAYOUT_KEY : STORAGE_LAYOUT_KEY;
  }
  function getActiveWindowsStorageKey(isFakeNotion) {
    return isFakeNotion ? STORAGE_FAKENOTION_WINDOWS_KEY : STORAGE_WINDOWS_KEY;
  }

  // src/state.ts
  var nodeIdCounter = 1;
  function nextNodeId(prefix) {
    return `${prefix || "F"}${nodeIdCounter++}`;
  }
  function createFrameNode(prefix) {
    return {
      id: nextNodeId(prefix || "F"),
      type: "frame",
      tabs: [],
      activeTab: 0,
      tabScrollOffset: 0,
      maxH: false,
      maxV: false,
      layout: STATE && STATE.fakeNotionWM ? "max" : "vertical"
    };
  }
  function createDefaultWorkspaceTree() {
    if (!STATE || !STATE.fakeNotionWM) {
      const single = createFrameNode("F");
      single.layout = "vertical";
      return single;
    }
    const left = createFrameNode("F");
    const right = createFrameNode("F");
    left.layout = "max";
    right.layout = "max";
    return {
      id: nextNodeId("S"),
      type: "split",
      dir: "v",
      // Default NotionWM workspace layout: 1/2 Left | Right split on screen
      ratio: 0.5,
      first: left,
      second: right
    };
  }
  function createDefaultScratchpadTree() {
    return createFrameNode("SP");
  }
  var STATE = {
    screens: {},
    windows: {},
    floating: /* @__PURE__ */ new Set(),
    tagged: /* @__PURE__ */ new Set(),
    parked: /* @__PURE__ */ new Set(),
    shaded: /* @__PURE__ */ new Set(),
    pseudotiled: /* @__PURE__ */ new Set(),
    pinnedWindows: /* @__PURE__ */ new Set(),
    minimized: [],
    fullScreenSpaces: /* @__PURE__ */ new Map(),
    fullScreenWinHashes: /* @__PURE__ */ new Set(),
    fullScreenScanAt: 0,
    pendingCycleTarget: null,
    scratchpadReturnFs: null,
    armedEmptyFrame: null,
    resizeMode: false,
    resizeKeys: [],
    monitorLayoutMode: false,
    monitorLayoutKeys: [],
    wmPaused: false,
    fakeNotionWM: false,
    hotkeysPassthrough: false,
    managedKeys: [],
    masterKeys: [],
    hudVisible: true,
    desktopBg: isLinux(),
    bgWallpaper: false,
    hlwmTheme: "default",
    fnwmTheme: "newviolet",
    headerType: isLinux() ? "top_bar_active" : "hud_bar",
    headerTypeExplicit: false,
    titleWhen: "always",
    floatPlacement: "client",
    savedPhysicalPads: {},
    hudModal: null,
    hudShown: false,
    frameBarPool: [],
    toastModal: null,
    toastShown: false,
    toastTimer: null,
    promptModal: null,
    promptKeys: [],
    focusHistory: [],
    helpOpen: false,
    helpSearching: false,
    helpFilter: "",
    helpModal: null,
    helpShown: false,
    helpSearchModal: null,
    helpKeys: [],
    helpReturnFs: null,
    isApplyingLayout: false,
    ignoreEventsUntil: 0,
    lastWindowCloseAt: 0,
    lastWorkspaceSwitchAt: 0,
    urgent: /* @__PURE__ */ new Map(),
    demandAutoJump: /* @__PURE__ */ new Set(["activate"]),
    debugTopics: /* @__PURE__ */ new Set(),
    restoreProgress: null,
    windowKeybinds: [],
    windowRules: [],
    workspaceRules: [],
    rulesAutoApply: true,
    ruleAppliedSnapshots: {},
    wsRuleAppliedSnapshots: {},
    pendingSpawnOnTag: null,
    keyOverrides: [],
    commandHistory: [],
    shellHistory: [],
    lastActionLabel: "",
    lastNavLabel: "",
    startupDebugLog: ""
  };
  function nowMs() {
    return Date.now();
  }
  function setEventGuard(ms) {
    STATE.ignoreEventsUntil = Math.max(STATE.ignoreEventsUntil, nowMs() + (ms || 220));
  }
  function isEventGuarded() {
    return STATE.isApplyingLayout || nowMs() < STATE.ignoreEventsUntil;
  }
  function recordWindowFocus(winHash) {
    if (winHash === null || winHash === void 0) return;
    const h = Number(winHash);
    const meta = STATE.windows[h];
    if (!h || !meta || !meta.win) return;
    if (STATE.urgent.has(h)) {
      STATE.urgent.delete(h);
    }
    try {
      const t = (meta.win.title() || "").trim();
      if (t) meta.lastObservedTitle = t;
    } catch (e) {
    }
    const idx = STATE.focusHistory.indexOf(h);
    if (idx === 0) return;
    if (idx > 0) STATE.focusHistory.splice(idx, 1);
    STATE.focusHistory.unshift(h);
    if (STATE.focusHistory.length > 100) {
      STATE.focusHistory.length = 100;
    }
  }
  function currentScreen() {
    try {
      const fw = Window.focused();
      if (fw) {
        const s = fw.screen();
        if (s) return s;
      }
    } catch (e) {
    }
    return Screen.main() || Screen.all()[0];
  }
  function getScreenState(screen) {
    const scr = screen || currentScreen();
    if (!scr) return null;
    const id = scr.identifier();
    if (!STATE.screens[id]) {
      const workspaces = [];
      for (let i = 0; i < CONFIG.NUM_WORKSPACES; i++) {
        const root = createDefaultWorkspaceTree();
        workspaces.push({
          index: i,
          name: `WS ${i + 1}`,
          root,
          activeFrameId: root.type === "frame" ? root.id : root.first.id
        });
      }
      const spRoot = createDefaultScratchpadTree();
      STATE.screens[id] = {
        screenId: id,
        workspaces,
        activeWsIndex: 0,
        prevWsIndex: null,
        prevSpaceTarget: null,
        lastSpaceTarget: { type: "workspace", wsIndex: 0 },
        scratchpad: {
          visible: false,
          focused: false,
          root: spRoot,
          activeFrameId: spRoot.id,
          box: { x: 0.14, y: 0.14, w: 0.72, h: 0.72 }
        },
        virtualMonitors: [],
        activeVirtualMonitorId: null,
        lastVirtualMonitorId: null,
        physicalBox: null,
        physicalPad: STATE.savedPhysicalPads[id] ? { ...STATE.savedPhysicalPads[id] } : { top: 0, right: 0, bottom: 0, left: 0 },
        monitorTree: null
      };
    }
    return STATE.screens[id];
  }
  function boxToRect(svf, box) {
    return {
      x: Math.round(svf.x + svf.width * box.x),
      y: Math.round(svf.y + svf.height * box.y),
      width: Math.max(160, Math.round(svf.width * box.w)),
      height: Math.max(120, Math.round(svf.height * box.h))
    };
  }
  function applyMonitorPadding(rect, pad) {
    if (!pad) return rect;
    const top = Math.max(0, Math.round(pad.top || 0));
    const right = Math.max(0, Math.round(pad.right || 0));
    const bottom = Math.max(0, Math.round(pad.bottom || 0));
    const left = Math.max(0, Math.round(pad.left || 0));
    if (top === 0 && right === 0 && bottom === 0 && left === 0) return rect;
    const maxHoriz = Math.max(0, rect.width - 200);
    const maxVert = Math.max(0, rect.height - 140);
    const scaleX = left + right > maxHoriz && left + right > 0 ? maxHoriz / (left + right) : 1;
    const scaleY = top + bottom > maxVert && top + bottom > 0 ? maxVert / (top + bottom) : 1;
    const effLeft = Math.round(left * scaleX);
    const effRight = Math.round(right * scaleX);
    const effTop = Math.round(top * scaleY);
    const effBottom = Math.round(bottom * scaleY);
    return {
      x: rect.x + effLeft,
      y: rect.y + effTop,
      width: Math.max(200, rect.width - effLeft - effRight),
      height: Math.max(140, rect.height - effTop - effBottom)
    };
  }
  function isVirtualMonitorActiveForCurrentWs(vm, screenState) {
    if (!vm.visible) return false;
    if (vm.boundWsIndex !== void 0 && vm.boundWsIndex !== null) {
      return vm.boundWsIndex === screenState.activeWsIndex;
    }
    return true;
  }
  function pruneMonitorTreeForActive(node, activeVmIds) {
    if (!node) return null;
    if (node.type === "frame") {
      return node.id === "physical" || activeVmIds.has(node.id) ? node : null;
    }
    const first = pruneMonitorTreeForActive(node.first, activeVmIds);
    const second = pruneMonitorTreeForActive(node.second, activeVmIds);
    if (!first && !second) return null;
    if (!first) return second;
    if (!second) return first;
    return { ...node, first, second };
  }
  function computeMonitorTreeUnitBoxes(node, box, out) {
    if (node.type === "frame") {
      out[node.id] = box;
      return;
    }
    const ratio = Math.min(0.85, Math.max(0.15, node.ratio || 0.5));
    if (node.dir === "v") {
      const w1 = box.w * ratio;
      computeMonitorTreeUnitBoxes(node.first, { x: box.x, y: box.y, w: w1, h: box.h }, out);
      computeMonitorTreeUnitBoxes(node.second, { x: box.x + w1, y: box.y, w: box.w - w1, h: box.h }, out);
    } else {
      const h1 = box.h * ratio;
      computeMonitorTreeUnitBoxes(node.first, { x: box.x, y: box.y, w: box.w, h: h1 }, out);
      computeMonitorTreeUnitBoxes(node.second, { x: box.x, y: box.y + h1, w: box.w, h: box.h - h1 }, out);
    }
  }
  function getEffectiveMonitorBoxes(screenState) {
    if (!screenState.monitorTree) {
      return { physicalBox: screenState.physicalBox, vmBoxes: {} };
    }
    const activeVmIds = new Set(
      screenState.virtualMonitors.filter((v) => isVirtualMonitorActiveForCurrentWs(v, screenState)).map((v) => v.id)
    );
    const pruned = pruneMonitorTreeForActive(screenState.monitorTree, activeVmIds);
    if (!pruned || pruned.type === "frame" && pruned.id === "physical") {
      return { physicalBox: null, vmBoxes: {} };
    }
    const boxes = {};
    computeMonitorTreeUnitBoxes(pruned, { x: 0, y: 0, w: 1, h: 1 }, boxes);
    const physBox = boxes["physical"] || null;
    delete boxes["physical"];
    return { physicalBox: physBox, vmBoxes: boxes };
  }
  function isMsplitHeaderType(ht) {
    return ht.endsWith("_msplit");
  }
  function baseHeaderType(ht) {
    return ht.endsWith("_msplit") ? ht.slice(0, -"_msplit".length) : ht;
  }
  function isFloatingBandHeaderType(ht) {
    const base = baseHeaderType(ht);
    return base === "top_bar_floating_above" || base === "top_bar_floating_below";
  }
  function isLayeredTopBarHeaderType(ht) {
    const base = baseHeaderType(ht);
    return base === "top_bar_overwrite" || isFloatingBandHeaderType(base);
  }
  function getTopChromeHeight(screenState, svf, scr) {
    if (isWindows()) return 0;
    let chromeH = 24;
    try {
      const full = scr ? scr.flippedFrame() : Screen.all().find((s) => s.identifier() === screenState.screenId)?.flippedFrame();
      if (full) chromeH = Math.max(0, svf.y - full.y);
    } catch (e) {
    }
    return chromeH;
  }
  function computeNotionTopReservation(screenState, svf, scale, scr) {
    if (!STATE.fakeNotionWM) return 0;
    const rawPad = screenState.physicalPad;
    const headerTop = Math.max(0, Math.round(rawPad?.headerTop || 0));
    const headerBottom = Math.max(0, Math.round(rawPad?.headerBottom || 0));
    const headerTopScaled = headerTop > 0 ? Math.ceil(headerTop * scale) : 0;
    let topBandOverlap = 0;
    if (STATE.desktopBg && isLayeredTopBarHeaderType(STATE.headerType)) {
      const rows = isFloatingBandHeaderType(STATE.headerType) ? 2 : 1;
      const rowH = Math.max(16, Math.ceil(18 * scale));
      const headerBottomScaled = headerBottom > 0 ? Math.ceil(headerBottom * scale) : 0;
      const bandH = rows * rowH + headerTopScaled + headerBottomScaled;
      const chromeH = getTopChromeHeight(screenState, svf, scr);
      topBandOverlap = Math.max(0, bandH - chromeH);
    }
    return Math.max(topBandOverlap, headerTopScaled);
  }
  function computeHlwmTopBarReservation(screenState, svf, scale, scr) {
    if (STATE.fakeNotionWM || !STATE.desktopBg) return 0;
    const rawPad = screenState.physicalPad;
    const barTop = Math.max(0, Math.round(rawPad?.barTop || 0));
    const barBottom = Math.max(0, Math.round(rawPad?.barBottom || 0));
    const rowH = Math.max(16, Math.ceil(18 * scale));
    const barExtra = (barTop > 0 ? Math.ceil(barTop * scale) : 0) + (barBottom > 0 ? Math.ceil(barBottom * scale) : 0);
    const chromeH = getTopChromeHeight(screenState, svf, scr);
    return Math.max(0, rowH + barExtra - chromeH);
  }
  function getEffectivePhysicalBounds(screenState, svf, scr) {
    const { physicalBox } = getEffectiveMonitorBoxes(screenState);
    const rawPad = screenState.physicalPad;
    const scale = scr ? getScreenScale(scr) : getScreenScaleById(screenState.screenId);
    const barTop = Math.max(0, Math.round(rawPad?.barTop || 0));
    const barBottom = Math.max(0, Math.round(rawPad?.barBottom || 0));
    const barExtra = (barTop > 0 ? Math.ceil(barTop * scale) : 0) + (barBottom > 0 ? Math.ceil(barBottom * scale) : 0);
    const bottomBarH = STATE.fakeNotionWM && STATE.desktopBg ? Math.max(16, Math.ceil(18 * scale)) : 0;
    const notionTop = computeNotionTopReservation(screenState, svf, scale, scr);
    const hlwmTopBar = computeHlwmTopBarReservation(screenState, svf, scale, scr);
    const hlwmTop = Math.max(hlwmTopBar, (rawPad?.top || 0) + barExtra);
    const effectivePad = STATE.fakeNotionWM && STATE.desktopBg ? {
      top: notionTop,
      right: rawPad?.right || 0,
      bottom: Math.max(bottomBarH, rawPad?.bottom || 0) + barExtra,
      left: rawPad?.left || 0
    } : STATE.fakeNotionWM && notionTop > (rawPad?.top || 0) ? {
      top: notionTop,
      right: rawPad?.right || 0,
      bottom: rawPad?.bottom || 0,
      left: rawPad?.left || 0
    } : !STATE.fakeNotionWM && hlwmTop > (rawPad?.top || 0) ? {
      top: hlwmTop,
      right: rawPad?.right || 0,
      bottom: rawPad?.bottom || 0,
      left: rawPad?.left || 0
    } : rawPad;
    return applyMonitorPadding(physicalBox ? boxToRect(svf, physicalBox) : svf, effectivePad);
  }
  function getEffectiveVmBounds(screenState, vm, svf) {
    const { vmBoxes } = getEffectiveMonitorBoxes(screenState);
    const box = vmBoxes[vm.id] || vm.box;
    let pad = vm.pad;
    if (box.y <= 1e-3) {
      const scale = getScreenScaleById(screenState.screenId);
      const minTop = STATE.fakeNotionWM ? computeNotionTopReservation(screenState, svf, scale) : computeHlwmTopBarReservation(screenState, svf, scale);
      if (minTop > (pad?.top || 0)) {
        pad = {
          top: minTop,
          right: pad?.right || 0,
          bottom: pad?.bottom || 0,
          left: pad?.left || 0
        };
      }
    }
    return applyMonitorPadding(boxToRect(svf, box), pad);
  }
  function getFocusedVirtualMonitor(screenState) {
    if (!screenState.activeVirtualMonitorId) return null;
    const vm = screenState.virtualMonitors.find(
      (v) => v.id === screenState.activeVirtualMonitorId && isVirtualMonitorActiveForCurrentWs(v, screenState)
    );
    if (!vm) {
      screenState.activeVirtualMonitorId = null;
      return null;
    }
    return vm;
  }
  function getActiveWorkspace(screenState) {
    const vm = getFocusedVirtualMonitor(screenState);
    if (vm && screenState.workspaces[vm.wsIndex]) {
      return screenState.workspaces[vm.wsIndex];
    }
    return screenState.workspaces[screenState.activeWsIndex];
  }
  function getVisibleWorkspaceIndices(screenState) {
    const set = /* @__PURE__ */ new Set([screenState.activeWsIndex]);
    for (const vm of screenState.virtualMonitors) {
      if (isVirtualMonitorActiveForCurrentWs(vm, screenState)) set.add(vm.wsIndex);
    }
    return set;
  }
  function getEffectiveFocusedHash() {
    if (STATE.armedEmptyFrame) return null;
    let osFocusedHash = null;
    try {
      const fw = Window.focused();
      if (fw) osFocusedHash = Number(fw.hash()) || null;
    } catch (e) {
    }
    const historyTop = STATE.focusHistory.length > 0 ? STATE.focusHistory[0] : null;
    if (isEventGuarded() && historyTop && STATE.windows[historyTop]?.win && !STATE.parked.has(historyTop)) {
      return historyTop;
    }
    return osFocusedHash;
  }
  function getWindowLiveOrLastRect(winHash) {
    if (winHash === null || winHash === void 0) return null;
    const meta = STATE.windows[winHash];
    if (!meta) return null;
    if (meta.lastAppliedRect && meta.lastAppliedRect.width >= 40 && meta.lastAppliedRect.height >= 40) {
      return meta.lastAppliedRect;
    }
    if (meta.floatRect && meta.floatRect.width >= 40 && meta.floatRect.height >= 40) {
      return meta.floatRect;
    }
    if (meta.win) {
      try {
        const f = meta.win.frame();
        if (f && f.width >= 40 && f.height >= 40) return f;
      } catch (e) {
      }
    }
    return null;
  }
  function isRectSignificantlyOccludedBy(inner, occluder) {
    if (!inner || !occluder || inner.width <= 0 || inner.height <= 0) return false;
    const ix0 = Math.max(inner.x, occluder.x);
    const iy0 = Math.max(inner.y, occluder.y);
    const ix1 = Math.min(inner.x + inner.width, occluder.x + occluder.width);
    const iy1 = Math.min(inner.y + inner.height, occluder.y + occluder.height);
    if (ix1 <= ix0 || iy1 <= iy0) return false;
    const overlapArea = (ix1 - ix0) * (iy1 - iy0);
    const innerArea = inner.width * inner.height;
    return overlapArea / Math.max(1, innerArea) >= 0.45;
  }
  function isFocusedOverlayActiveOnScreen(screenState, visWs, focusedHash) {
    if (screenState.scratchpad.visible) return true;
    const activeWs = getActiveWorkspace(screenState);
    const activeFloatId = activeWs ? activeWs.activeFloatingFrameId || null : null;
    const activeFfValid = Boolean(
      activeWs && activeFloatId && getContainerFloatingFrames(activeWs).some((ff) => ff.id === activeFloatId && ff.tabs.length > 0)
    );
    const findLeaf = (node, id) => {
      if (!node) return null;
      if (node.type === "frame") return node.id === id ? node : null;
      return findLeaf(node.first, id) || findLeaf(node.second, id);
    };
    const activeTiledFrame = activeWs ? findLeaf(activeWs.root, activeWs.activeFrameId) : null;
    const tiledEmptyActive = Boolean(
      !activeFfValid && (STATE.armedEmptyFrame || activeTiledFrame && activeTiledFrame.tabs.length === 0)
    );
    if (tiledEmptyActive) return false;
    if (activeFfValid) return true;
    if (focusedHash === null) return false;
    if (STATE.floating.has(focusedHash)) return true;
    for (const wsIdx of visWs) {
      const w = screenState.workspaces[wsIdx];
      if (w && getContainerFloatingFrames(w).some((ff) => ff.tabs.includes(focusedHash))) {
        return true;
      }
    }
    return false;
  }
  function ensureContainerFloatingFrames(container) {
    if (!container) return [];
    if (!container.floatingFrames) container.floatingFrames = [];
    return container.floatingFrames;
  }
  function getContainerFloatingFrames(container) {
    return container && Array.isArray(container.floatingFrames) ? container.floatingFrames : [];
  }
  function getContextFloatingFrames(ctx) {
    return ctx.isScratchpad ? getContainerFloatingFrames(ctx.screenState.scratchpad) : getContainerFloatingFrames(ctx.workspace);
  }
  function ensureContextFloatingFrames(ctx) {
    return ctx.isScratchpad ? ensureContainerFloatingFrames(ctx.screenState.scratchpad) : ensureContainerFloatingFrames(ctx.workspace);
  }
  function createFloatingFrameNode(rect, initialHash) {
    return {
      id: nextNodeId("FF"),
      type: "frame",
      tabs: initialHash !== void 0 ? [initialHash] : [],
      activeTab: 0,
      tabScrollOffset: 0,
      maxH: false,
      maxV: false,
      layout: "max",
      isFloating: true,
      floatRect: { ...rect }
    };
  }
  function getActiveTreeContext(screen) {
    const scr = screen || currentScreen();
    const ss = getScreenState(scr);
    const svf = scr.flippedVisibleFrame();
    if (ss.scratchpad.visible && ss.scratchpad.focused) {
      return {
        isScratchpad: true,
        screen: scr,
        screenState: ss,
        bounds: boxToRect(svf, ss.scratchpad.box),
        get root() {
          return ss.scratchpad.root;
        },
        set root(val) {
          ss.scratchpad.root = val;
        },
        get activeFrameId() {
          return ss.scratchpad.activeFrameId;
        },
        set activeFrameId(val) {
          ss.scratchpad.activeFrameId = val;
        },
        get activeFloatingFrameId() {
          return ss.scratchpad.activeFloatingFrameId || null;
        },
        set activeFloatingFrameId(val) {
          ss.scratchpad.activeFloatingFrameId = val;
        }
      };
    }
    const vm = getFocusedVirtualMonitor(ss);
    if (vm && ss.workspaces[vm.wsIndex]) {
      const ws2 = ss.workspaces[vm.wsIndex];
      return {
        isScratchpad: false,
        virtualMonitor: vm,
        screen: scr,
        screenState: ss,
        workspace: ws2,
        bounds: getEffectiveVmBounds(ss, vm, svf),
        get root() {
          return ws2.root;
        },
        set root(val) {
          ws2.root = val;
        },
        get activeFrameId() {
          return ws2.activeFrameId;
        },
        set activeFrameId(val) {
          ws2.activeFrameId = val;
        },
        get activeFloatingFrameId() {
          return ws2.activeFloatingFrameId || null;
        },
        set activeFloatingFrameId(val) {
          ws2.activeFloatingFrameId = val;
        }
      };
    }
    const ws = ss.workspaces[ss.activeWsIndex];
    const bounds = getEffectivePhysicalBounds(ss, svf);
    return {
      isScratchpad: false,
      screen: scr,
      screenState: ss,
      workspace: ws,
      bounds,
      get root() {
        return ws.root;
      },
      set root(val) {
        ws.root = val;
      },
      get activeFrameId() {
        return ws.activeFrameId;
      },
      set activeFrameId(val) {
        ws.activeFrameId = val;
      },
      get activeFloatingFrameId() {
        return ws.activeFloatingFrameId || null;
      },
      set activeFloatingFrameId(val) {
        ws.activeFloatingFrameId = val;
      }
    };
  }

  // src/themes.ts
  var HLWM_THEMES = {
    default: {
      name: "default",
      origin: "official",
      desc: "Official herbstluftwm autostart green (#5A8E3A / #345F0C)",
      palette: {
        name: "default",
        desktopBg: "#5a8e3aff",
        barBg: "#101010ff",
        tagActiveBg: "#345f0cff",
        tagActiveFg: "#ffffffff",
        tagUrgentBg: "#d6156cff",
        tagVisibleBg: "#9ca668ff",
        tagVisibleFg: "#141414ff",
        tagOccupiedFg: "#ffffffff",
        tagEmptyFg: "#abababff",
        sepFg: "#345f0cff",
        titleFg: "#efefefff",
        dateMidFg: "#909090ff",
        outerActive: "#222222cc",
        innerActive: "#345f0caa",
        outerNormal: "#101010cc",
        innerNormal: "#565656aa",
        outerUrgent: "#9a65b0ee",
        innerUrgent: "#7811a1dd",
        decActiveBg: "#345f0cff",
        decActiveOuter: "#789161ff",
        decActiveFg: "#ffffffff",
        decActTabBg: "#2b4f0aff",
        decActTabOuter: "#6c8257ff",
        decActTabFg: "#abababff",
        decNormalBg: "#323232ff",
        decNormalOuter: "#606060ff",
        decNormalFg: "#898989ff",
        decNormTabBg: "#1f1f1fff",
        decUrgentBg: "#7811a1ff",
        decUrgentOuter: "#9a65b0ff",
        decMarkDim: "#9ca668ff"
      }
    },
    nord: {
      name: "nord",
      origin: "synthesized",
      desc: "Synthesized Nord polar night & frost blue (#2E3440 / #5E81AC)",
      palette: {
        name: "nord",
        desktopBg: "#2e3440ff",
        barBg: "#242933ff",
        tagActiveBg: "#5e81acff",
        tagActiveFg: "#eceff4ff",
        tagUrgentBg: "#bf616aff",
        tagVisibleBg: "#81a1c1ff",
        tagVisibleFg: "#2e3440ff",
        tagOccupiedFg: "#e5e9f0ff",
        tagEmptyFg: "#7b88a1ff",
        sepFg: "#5e81acff",
        titleFg: "#eceff4ff",
        dateMidFg: "#81a1c1ff",
        outerActive: "#88c0d0cc",
        innerActive: "#5e81acaa",
        outerNormal: "#1d222bcc",
        innerNormal: "#434c5eaa",
        outerUrgent: "#d08770ee",
        innerUrgent: "#bf616add",
        decActiveBg: "#5e81acff",
        decActiveOuter: "#88c0d0ff",
        decActiveFg: "#eceff4ff",
        decActTabBg: "#4c6a92ff",
        decActTabOuter: "#7ba3bdff",
        decActTabFg: "#d8dee9ff",
        decNormalBg: "#3b4252ff",
        decNormalOuter: "#4c566aff",
        decNormalFg: "#9aa5baff",
        decNormTabBg: "#2e3440ff",
        decUrgentBg: "#bf616aff",
        decUrgentOuter: "#d08770ff",
        decMarkDim: "#88c0d0ff"
      }
    },
    gruvbox: {
      name: "gruvbox",
      origin: "synthesized",
      desc: "Synthesized Gruvbox dark olive & warm charcoal (#282828 / #98971A)",
      palette: {
        name: "gruvbox",
        desktopBg: "#282828ff",
        barBg: "#1d2021ff",
        tagActiveBg: "#79740eff",
        tagActiveFg: "#fbf1c7ff",
        tagUrgentBg: "#cc241dff",
        tagVisibleBg: "#b8bb26ff",
        tagVisibleFg: "#1d2021ff",
        tagOccupiedFg: "#ebdbb2ff",
        tagEmptyFg: "#928374ff",
        sepFg: "#98971aff",
        titleFg: "#ebdbb2ff",
        dateMidFg: "#a89984ff",
        outerActive: "#b8bb26cc",
        innerActive: "#79740eaa",
        outerNormal: "#1d2021cc",
        innerNormal: "#504945aa",
        outerUrgent: "#fb4934ee",
        innerUrgent: "#cc241ddd",
        decActiveBg: "#79740eff",
        decActiveOuter: "#b8bb26ff",
        decActiveFg: "#fbf1c7ff",
        decActTabBg: "#5e5a0bff",
        decActTabOuter: "#98971aff",
        decActTabFg: "#d5c4a1ff",
        decNormalBg: "#3c3836ff",
        decNormalOuter: "#665c54ff",
        decNormalFg: "#a89984ff",
        decNormTabBg: "#282828ff",
        decUrgentBg: "#cc241dff",
        decUrgentOuter: "#fb4934ff",
        decMarkDim: "#fabd2fff"
      }
    },
    dracula: {
      name: "dracula",
      origin: "synthesized",
      desc: "Synthesized Dracula dark purple (#282A36 / #6272A4)",
      palette: {
        name: "dracula",
        desktopBg: "#282a36ff",
        barBg: "#1e1f29ff",
        tagActiveBg: "#6272a4ff",
        tagActiveFg: "#f8f8f2ff",
        tagUrgentBg: "#ff5555ff",
        tagVisibleBg: "#bd93f9ff",
        tagVisibleFg: "#1e1f29ff",
        tagOccupiedFg: "#f8f8f2ff",
        tagEmptyFg: "#6272a4ff",
        sepFg: "#bd93f9ff",
        titleFg: "#f8f8f2ff",
        dateMidFg: "#8be9fdff",
        outerActive: "#bd93f9cc",
        innerActive: "#6272a4aa",
        outerNormal: "#191a21cc",
        innerNormal: "#44475aaa",
        outerUrgent: "#ff79c6ee",
        innerUrgent: "#ff5555dd",
        decActiveBg: "#6272a4ff",
        decActiveOuter: "#bd93f9ff",
        decActiveFg: "#f8f8f2ff",
        decActTabBg: "#4d5b86ff",
        decActTabOuter: "#9580d8ff",
        decActTabFg: "#d4d4e0ff",
        decNormalBg: "#383a4cff",
        decNormalOuter: "#565a72ff",
        decNormalFg: "#a6adc8ff",
        decNormTabBg: "#282a36ff",
        decUrgentBg: "#cc3344ff",
        decUrgentOuter: "#ff79c6ff",
        decMarkDim: "#50fa7bff"
      }
    },
    solarized: {
      name: "solarized",
      origin: "synthesized",
      desc: "Synthesized Solarized Dark teal & blue (#002B36 / #268BD2)",
      palette: {
        name: "solarized",
        desktopBg: "#002b36ff",
        barBg: "#00212bff",
        tagActiveBg: "#1c6ea4ff",
        tagActiveFg: "#fdf6e3ff",
        tagUrgentBg: "#dc322fff",
        tagVisibleBg: "#2aa198ff",
        tagVisibleFg: "#002b36ff",
        tagOccupiedFg: "#eee8d5ff",
        tagEmptyFg: "#586e75ff",
        sepFg: "#2aa198ff",
        titleFg: "#eee8d5ff",
        dateMidFg: "#839496ff",
        outerActive: "#2aa198cc",
        innerActive: "#1c6ea4aa",
        outerNormal: "#001c24cc",
        innerNormal: "#073642aa",
        outerUrgent: "#d33682ee",
        innerUrgent: "#dc322fdd",
        decActiveBg: "#1c6ea4ff",
        decActiveOuter: "#2aa198ff",
        decActiveFg: "#fdf6e3ff",
        decActTabBg: "#14527aff",
        decActTabOuter: "#268bd2ff",
        decActTabFg: "#93a1a1ff",
        decNormalBg: "#073642ff",
        decNormalOuter: "#586e75ff",
        decNormalFg: "#839496ff",
        decNormTabBg: "#002b36ff",
        decUrgentBg: "#cb4b16ff",
        decUrgentOuter: "#dc322fff",
        decMarkDim: "#b58900ff"
      }
    },
    amber: {
      name: "amber",
      origin: "synthesized",
      desc: "Synthesized warm dark amber (#1C1917 / #B45309)",
      palette: {
        name: "amber",
        desktopBg: "#1c1917ff",
        barBg: "#141210ff",
        tagActiveBg: "#b45309ff",
        tagActiveFg: "#fffbebff",
        tagUrgentBg: "#dc2626ff",
        tagVisibleBg: "#d97706ff",
        tagVisibleFg: "#1c1917ff",
        tagOccupiedFg: "#f5f5f4ff",
        tagEmptyFg: "#78716cff",
        sepFg: "#d97706ff",
        titleFg: "#f5f5f4ff",
        dateMidFg: "#a8a29eff",
        outerActive: "#f59e0bcc",
        innerActive: "#b45309aa",
        outerNormal: "#141210cc",
        innerNormal: "#44403caa",
        outerUrgent: "#f87171ee",
        innerUrgent: "#dc2626dd",
        decActiveBg: "#b45309ff",
        decActiveOuter: "#f59e0bff",
        decActiveFg: "#fffbebff",
        decActTabBg: "#8c3f08ff",
        decActTabOuter: "#d97706ff",
        decActTabFg: "#e7e5e4ff",
        decNormalBg: "#292524ff",
        decNormalOuter: "#57534eff",
        decNormalFg: "#a8a29eff",
        decNormTabBg: "#1c1917ff",
        decUrgentBg: "#b91c1cff",
        decUrgentOuter: "#f87171ff",
        decMarkDim: "#fbbf24ff"
      }
    },
    monochrome: {
      name: "monochrome",
      origin: "synthesized",
      desc: "Synthesized neutral monochrome (#181818 / #525252)",
      palette: {
        name: "monochrome",
        desktopBg: "#181818ff",
        barBg: "#0f0f0fff",
        tagActiveBg: "#525252ff",
        tagActiveFg: "#ffffffff",
        tagUrgentBg: "#b91c1cff",
        tagVisibleBg: "#a3a3a3ff",
        tagVisibleFg: "#121212ff",
        tagOccupiedFg: "#e5e5e5ff",
        tagEmptyFg: "#737373ff",
        sepFg: "#737373ff",
        titleFg: "#f5f5f5ff",
        dateMidFg: "#8a8a8aff",
        outerActive: "#a3a3a3cc",
        innerActive: "#525252aa",
        outerNormal: "#0a0a0acc",
        innerNormal: "#333333aa",
        outerUrgent: "#ef4444ee",
        innerUrgent: "#b91c1cdd",
        decActiveBg: "#525252ff",
        decActiveOuter: "#a3a3a3ff",
        decActiveFg: "#ffffffff",
        decActTabBg: "#3d3d3dff",
        decActTabOuter: "#737373ff",
        decActTabFg: "#d4d4d4ff",
        decNormalBg: "#262626ff",
        decNormalOuter: "#4a4a4aff",
        decNormalFg: "#8a8a8aff",
        decNormTabBg: "#171717ff",
        decUrgentBg: "#991b1bff",
        decUrgentOuter: "#ef4444ff",
        decMarkDim: "#d4d4d4ff"
      }
    }
  };
  var FNWM_THEMES = {
    newviolet: {
      name: "newviolet",
      origin: "official",
      desc: "Official NotionWM look_newviolet (#666699 violet / #1C1C22 dark)",
      palette: {
        name: "newviolet",
        desktopBg: "#1c1c22ff",
        frameBg: "#14141aff",
        barBg: "#1c1c22ff",
        tagActiveBg: "#666699ff",
        tagActiveFg: "#ffffffff",
        tagUrgentBg: "#901010ff",
        tagVisibleBg: "#484868ff",
        tagVisibleFg: "#e0e0f0ff",
        tagOccupiedFg: "#ffffffff",
        tagEmptyFg: "#7a7a8cff",
        sepFg: "#666699ff",
        titleFg: "#e8e8f4ff",
        dateMidFg: "#8888a0ff",
        activeHi: "#9999ccff",
        activeMid: "#666699ff",
        activeLo: "#333366ff",
        activeFg: "#ffffffff",
        normalHi: "#555566ff",
        normalMid: "#363644ff",
        normalLo: "#1e1e26ff",
        tabActInactBg: "#3f3f52ff",
        tabActInactHi: "#5c5c78ff",
        tabActInactLo: "#262633ff",
        tabActInactFg: "#d6d6e6ff",
        tabUnfActBg: "#46465cff",
        tabUnfActHi: "#666680ff",
        tabUnfActLo: "#2a2a38ff",
        tabUnfActFg: "#c2c2d4ff",
        tabUnfInactBg: "#282832ff",
        tabUnfInactHi: "#3e3e4eff",
        tabUnfInactLo: "#181820ff",
        tabUnfInactFg: "#8e8ea4ff",
        tabEmptyActBg: "#48486cff",
        urgentTabSelBg: "#b03030ff",
        urgentTabUnselBg: "#901010ff",
        urgentTabBorder: "#c04040ff"
      }
    },
    brownsteel: {
      name: "brownsteel",
      origin: "official",
      desc: "Official NotionWM look_brownsteel (#506070 steel blue / #505050 charcoal)",
      palette: {
        name: "brownsteel",
        desktopBg: "#262626ff",
        frameBg: "#101010ff",
        barBg: "#2a2a2aff",
        tagActiveBg: "#506070ff",
        tagActiveFg: "#ffffffff",
        tagUrgentBg: "#901010ff",
        tagVisibleBg: "#405060ff",
        tagVisibleFg: "#e0e6ecff",
        tagOccupiedFg: "#e0e0e0ff",
        tagEmptyFg: "#808080ff",
        sepFg: "#708090ff",
        titleFg: "#ffffffff",
        dateMidFg: "#a0a0a0ff",
        activeHi: "#708090ff",
        activeMid: "#506070ff",
        activeLo: "#304050ff",
        activeFg: "#ffffffff",
        normalHi: "#707070ff",
        normalMid: "#505050ff",
        normalLo: "#404040ff",
        tabActInactBg: "#405060ff",
        tabActInactHi: "#607080ff",
        tabActInactLo: "#203040ff",
        tabActInactFg: "#c8d0d8ff",
        tabUnfActBg: "#606060ff",
        tabUnfActHi: "#909090ff",
        tabUnfActLo: "#404040ff",
        tabUnfActFg: "#d0d0d0ff",
        tabUnfInactBg: "#505050ff",
        tabUnfInactHi: "#707070ff",
        tabUnfInactLo: "#404040ff",
        tabUnfInactFg: "#a0a0a0ff",
        tabEmptyActBg: "#405060ff",
        urgentTabSelBg: "#b03030ff",
        urgentTabUnselBg: "#901010ff",
        urgentTabBorder: "#c04040ff"
      }
    },
    clean: {
      name: "clean",
      origin: "official",
      desc: "Official NotionWM look_clean (#8A999E slate / #545D75)",
      palette: {
        name: "clean",
        desktopBg: "#363d4fff",
        frameBg: "#252a36ff",
        barBg: "#3e465aff",
        tagActiveBg: "#8a999eff",
        tagActiveFg: "#ffffffff",
        tagUrgentBg: "#a02020ff",
        tagVisibleBg: "#68768eff",
        tagVisibleFg: "#ffffffff",
        tagOccupiedFg: "#e6ebf0ff",
        tagEmptyFg: "#9aa4b4ff",
        sepFg: "#8a999eff",
        titleFg: "#ffffffff",
        dateMidFg: "#c0c8d2ff",
        activeHi: "#ffffffff",
        activeMid: "#8a999eff",
        activeLo: "#5f6d72ff",
        activeFg: "#ffffffff",
        normalHi: "#8a92a4ff",
        normalMid: "#545d75ff",
        normalLo: "#3a4154ff",
        tabActInactBg: "#545d75ff",
        tabActInactHi: "#80889aff",
        tabActInactLo: "#3a4154ff",
        tabActInactFg: "#d0d6e0ff",
        tabUnfActBg: "#66718cff",
        tabUnfActHi: "#9098aaff",
        tabUnfActLo: "#434b5eff",
        tabUnfActFg: "#dfe4ecff",
        tabUnfInactBg: "#485066ff",
        tabUnfInactHi: "#6b7388ff",
        tabUnfInactLo: "#323848ff",
        tabUnfInactFg: "#b0b8c6ff",
        tabEmptyActBg: "#6c7a84ff",
        urgentTabSelBg: "#b03030ff",
        urgentTabUnselBg: "#901010ff",
        urgentTabBorder: "#d04040ff"
      }
    },
    cleanios: {
      name: "cleanios",
      origin: "official",
      desc: "Official NotionWM look_cleanios (#F0C000 gold / #D8D8D8 light)",
      palette: {
        name: "cleanios",
        desktopBg: "#c8c8c8ff",
        frameBg: "#202020ff",
        barBg: "#d8d8d8ff",
        tagActiveBg: "#f0c000ff",
        tagActiveFg: "#000000ff",
        tagUrgentBg: "#c02020ff",
        tagVisibleBg: "#a8a8a8ff",
        tagVisibleFg: "#000000ff",
        tagOccupiedFg: "#141414ff",
        tagEmptyFg: "#686868ff",
        sepFg: "#808080ff",
        titleFg: "#000000ff",
        dateMidFg: "#505050ff",
        activeHi: "#ffffffff",
        activeMid: "#f0c000ff",
        activeLo: "#c09800ff",
        activeFg: "#000000ff",
        normalHi: "#ffffffff",
        normalMid: "#d8d8d8ff",
        normalLo: "#909090ff",
        tabActInactBg: "#d8d8d8ff",
        tabActInactHi: "#ffffffff",
        tabActInactLo: "#a0a0a0ff",
        tabActInactFg: "#181818ff",
        tabUnfActBg: "#a8a8a8ff",
        tabUnfActHi: "#e0e0e0ff",
        tabUnfActLo: "#787878ff",
        tabUnfActFg: "#000000ff",
        tabUnfInactBg: "#ccccccff",
        tabUnfInactHi: "#f0f0f0ff",
        tabUnfInactLo: "#989898ff",
        tabUnfInactFg: "#404040ff",
        tabEmptyActBg: "#e0b820ff",
        urgentTabSelBg: "#d03030ff",
        urgentTabUnselBg: "#a01818ff",
        urgentTabBorder: "#e04040ff"
      }
    },
    cleanviolet: {
      name: "cleanviolet",
      origin: "official",
      desc: "Official NotionWM look_cleanviolet (#666699 violet / #AAAAAA light grey)",
      palette: {
        name: "cleanviolet",
        desktopBg: "#8e8e96ff",
        frameBg: "#1c1c20ff",
        barBg: "#9999aaff",
        tagActiveBg: "#666699ff",
        tagActiveFg: "#eeeeeeff",
        tagUrgentBg: "#a02020ff",
        tagVisibleBg: "#777799ff",
        tagVisibleFg: "#ffffffff",
        tagOccupiedFg: "#141414ff",
        tagEmptyFg: "#484854ff",
        sepFg: "#666699ff",
        titleFg: "#000000ff",
        dateMidFg: "#3a3a48ff",
        activeHi: "#aaaaccff",
        activeMid: "#666699ff",
        activeLo: "#444477ff",
        activeFg: "#eeeeeeff",
        normalHi: "#eeeeeeff",
        normalMid: "#aaaaaaff",
        normalLo: "#777777ff",
        tabActInactBg: "#9999aaff",
        tabActInactHi: "#eeeeffff",
        tabActInactLo: "#6e6e82ff",
        tabActInactFg: "#101018ff",
        tabUnfActBg: "#9999aaff",
        tabUnfActHi: "#eeeeffff",
        tabUnfActLo: "#6e6e82ff",
        tabUnfActFg: "#000000ff",
        tabUnfInactBg: "#aaaaaaff",
        tabUnfInactHi: "#eeeeeeff",
        tabUnfInactLo: "#777777ff",
        tabUnfInactFg: "#333333ff",
        tabEmptyActBg: "#7777a8ff",
        urgentTabSelBg: "#b03030ff",
        urgentTabUnselBg: "#901010ff",
        urgentTabBorder: "#c04040ff"
      }
    },
    dusky: {
      name: "dusky",
      origin: "official",
      desc: "Official NotionWM look_dusky (#664848 maroon / #505050 charcoal)",
      palette: {
        name: "dusky",
        desktopBg: "#262222ff",
        frameBg: "#121010ff",
        barBg: "#2a2626ff",
        tagActiveBg: "#664848ff",
        tagActiveFg: "#ffffffff",
        tagUrgentBg: "#a02020ff",
        tagVisibleBg: "#563838ff",
        tagVisibleFg: "#e8dcdcff",
        tagOccupiedFg: "#e8e0e0ff",
        tagEmptyFg: "#887c7cff",
        sepFg: "#866868ff",
        titleFg: "#ffffffff",
        dateMidFg: "#a89a9aff",
        activeHi: "#866868ff",
        activeMid: "#664848ff",
        activeLo: "#452727ff",
        activeFg: "#ffffffff",
        normalHi: "#707070ff",
        normalMid: "#505050ff",
        normalLo: "#404040ff",
        tabActInactBg: "#563838ff",
        tabActInactHi: "#765858ff",
        tabActInactLo: "#351818ff",
        tabActInactFg: "#d0c0c0ff",
        tabUnfActBg: "#606060ff",
        tabUnfActHi: "#909090ff",
        tabUnfActLo: "#404040ff",
        tabUnfActFg: "#d0d0d0ff",
        tabUnfInactBg: "#505050ff",
        tabUnfInactHi: "#707070ff",
        tabUnfInactLo: "#404040ff",
        tabUnfInactFg: "#a0a0a0ff",
        tabEmptyActBg: "#563838ff",
        urgentTabSelBg: "#b83030ff",
        urgentTabUnselBg: "#901010ff",
        urgentTabBorder: "#d04848ff"
      }
    },
    greenlight: {
      name: "greenlight",
      origin: "official",
      desc: "Official NotionWM look_greenlight (#354743 forest / #8AC267 green)",
      palette: {
        name: "greenlight",
        desktopBg: "#222624ff",
        frameBg: "#101210ff",
        barBg: "#262928ff",
        tagActiveBg: "#354743ff",
        tagActiveFg: "#e8f5e2ff",
        tagUrgentBg: "#a02020ff",
        tagVisibleBg: "#6aa247ff",
        tagVisibleFg: "#141a14ff",
        tagOccupiedFg: "#d4dcd4ff",
        tagEmptyFg: "#7c8880ff",
        sepFg: "#8ac267ff",
        titleFg: "#e0e8e0ff",
        dateMidFg: "#96a89cff",
        activeHi: "#8ac267ff",
        activeMid: "#354743ff",
        activeLo: "#22302cff",
        activeFg: "#e8f5e2ff",
        normalHi: "#666666ff",
        normalMid: "#333333ff",
        normalLo: "#1c1c1cff",
        tabActInactBg: "#2c3a36ff",
        tabActInactHi: "#6aa247ff",
        tabActInactLo: "#1c2623ff",
        tabActInactFg: "#b8ccb8ff",
        tabUnfActBg: "#3f4744ff",
        tabUnfActHi: "#6aa247ff",
        tabUnfActLo: "#252a28ff",
        tabUnfActFg: "#ccccccff",
        tabUnfInactBg: "#333333ff",
        tabUnfInactHi: "#555555ff",
        tabUnfInactLo: "#1c1c1cff",
        tabUnfInactFg: "#999999ff",
        tabEmptyActBg: "#2f403cff",
        urgentTabSelBg: "#b03030ff",
        urgentTabUnselBg: "#901010ff",
        urgentTabBorder: "#c04040ff"
      }
    },
    greyviolet: {
      name: "greyviolet",
      origin: "official",
      desc: "Official NotionWM look_greyviolet (#666699 violet / #AAAAAA embossed grey)",
      palette: {
        name: "greyviolet",
        desktopBg: "#7c7c84ff",
        frameBg: "#18181cff",
        barBg: "#aaaaaaff",
        tagActiveBg: "#666699ff",
        tagActiveFg: "#eeeeeeff",
        tagUrgentBg: "#a02020ff",
        tagVisibleBg: "#9999aaff",
        tagVisibleFg: "#000000ff",
        tagOccupiedFg: "#000000ff",
        tagEmptyFg: "#4c4c56ff",
        sepFg: "#666699ff",
        titleFg: "#000000ff",
        dateMidFg: "#3e3e48ff",
        activeHi: "#aaaaccff",
        activeMid: "#666699ff",
        activeLo: "#333366ff",
        activeFg: "#eeeeeeff",
        normalHi: "#eeeeeeff",
        normalMid: "#aaaaaaff",
        normalLo: "#777777ff",
        tabActInactBg: "#9999aaff",
        tabActInactHi: "#eeeeffff",
        tabActInactLo: "#777788ff",
        tabActInactFg: "#000000ff",
        tabUnfActBg: "#9999aaff",
        tabUnfActHi: "#eeeeffff",
        tabUnfActLo: "#777788ff",
        tabUnfActFg: "#000000ff",
        tabUnfInactBg: "#aaaaaaff",
        tabUnfInactHi: "#eeeeeeff",
        tabUnfInactLo: "#777777ff",
        tabUnfInactFg: "#333333ff",
        tabEmptyActBg: "#7474a4ff",
        urgentTabSelBg: "#b03030ff",
        urgentTabUnselBg: "#901010ff",
        urgentTabBorder: "#c04040ff"
      }
    },
    ios: {
      name: "ios",
      origin: "official",
      desc: "Official NotionWM look_ios (#F0C000 embossed gold / #D8D8D8 grey)",
      palette: {
        name: "ios",
        desktopBg: "#c0c0c0ff",
        frameBg: "#181818ff",
        barBg: "#d8d8d8ff",
        tagActiveBg: "#f0c000ff",
        tagActiveFg: "#000000ff",
        tagUrgentBg: "#c02020ff",
        tagVisibleBg: "#a8a8a8ff",
        tagVisibleFg: "#000000ff",
        tagOccupiedFg: "#000000ff",
        tagEmptyFg: "#606060ff",
        sepFg: "#606060ff",
        titleFg: "#000000ff",
        dateMidFg: "#4c4c4cff",
        activeHi: "#f0f066ff",
        activeMid: "#f0c000ff",
        activeLo: "#f09000ff",
        activeFg: "#000000ff",
        normalHi: "#ffffffff",
        normalMid: "#d8d8d8ff",
        normalLo: "#606060ff",
        tabActInactBg: "#d8d8d8ff",
        tabActInactHi: "#ffffffff",
        tabActInactLo: "#606060ff",
        tabActInactFg: "#000000ff",
        tabUnfActBg: "#a8a8a8ff",
        tabUnfActHi: "#efefefff",
        tabUnfActLo: "#606060ff",
        tabUnfActFg: "#000000ff",
        tabUnfInactBg: "#d8d8d8ff",
        tabUnfInactHi: "#ffffffff",
        tabUnfInactLo: "#606060ff",
        tabUnfInactFg: "#383838ff",
        tabEmptyActBg: "#e0b400ff",
        urgentTabSelBg: "#d03030ff",
        urgentTabUnselBg: "#a01818ff",
        urgentTabBorder: "#e04040ff"
      }
    },
    paper: {
      name: "paper",
      origin: "official",
      desc: "Official NotionWM look_paper (#5D4D7A plum / #212026 dark flat)",
      palette: {
        name: "paper",
        desktopBg: "#212026ff",
        frameBg: "#19181dff",
        barBg: "#212026ff",
        tagActiveBg: "#5d4d7aff",
        tagActiveFg: "#ffffffff",
        tagUrgentBg: "#b03030ff",
        tagVisibleBg: "#4e4b59ff",
        tagVisibleFg: "#ffffffff",
        tagOccupiedFg: "#eeeeeeff",
        tagEmptyFg: "#6c7260ff",
        sepFg: "#5d4d7aff",
        titleFg: "#eeeeeeff",
        dateMidFg: "#9aa28bff",
        activeHi: "#7b689eff",
        activeMid: "#5d4d7aff",
        activeLo: "#3e3354ff",
        activeFg: "#ffffffff",
        normalHi: "#3d3c47ff",
        normalMid: "#212026ff",
        normalLo: "#16151aff",
        tabActInactBg: "#4e4b59ff",
        tabActInactHi: "#6b677aff",
        tabActInactLo: "#35323dff",
        tabActInactFg: "#d0d0d8ff",
        tabUnfActBg: "#36343fff",
        tabUnfActHi: "#4e4b59ff",
        tabUnfActLo: "#212026ff",
        tabUnfActFg: "#eeeeeeff",
        tabUnfInactBg: "#212026ff",
        tabUnfInactHi: "#36343fff",
        tabUnfInactLo: "#16151aff",
        tabUnfInactFg: "#9aa28bff",
        tabEmptyActBg: "#4e4b59ff",
        urgentTabSelBg: "#fe0f0fff",
        urgentTabUnselBg: "#b03030ff",
        urgentTabBorder: "#fe0f0fff"
      }
    },
    simpleblue: {
      name: "simpleblue",
      origin: "official",
      desc: "Official NotionWM look_simpleblue (#3F3F3F active / #0F1F4F navy)",
      palette: {
        name: "simpleblue",
        desktopBg: "#0a1433ff",
        frameBg: "#060c20ff",
        barBg: "#0f1f4fff",
        tagActiveBg: "#3f3f3fff",
        tagActiveFg: "#e0e0e0ff",
        tagUrgentBg: "#901818ff",
        tagVisibleBg: "#1f2f4fff",
        tagVisibleFg: "#bfbfbfff",
        tagOccupiedFg: "#d0d8e8ff",
        tagEmptyFg: "#6c7c9cff",
        sepFg: "#4c5c8cff",
        titleFg: "#d8e0f0ff",
        dateMidFg: "#9f9f9fff",
        activeHi: "#666666ff",
        activeMid: "#3f3f3fff",
        activeLo: "#1a1a1aff",
        activeFg: "#e0e0e0ff",
        normalHi: "#2a3c6eff",
        normalMid: "#0f1f4fff",
        normalLo: "#08102aff",
        tabActInactBg: "#1f2f4fff",
        tabActInactHi: "#344874ff",
        tabActInactLo: "#0c1632ff",
        tabActInactFg: "#bfbfbfff",
        tabUnfActBg: "#1f2f4fff",
        tabUnfActHi: "#344874ff",
        tabUnfActLo: "#0c1632ff",
        tabUnfActFg: "#bfbfbfff",
        tabUnfInactBg: "#0f1f4fff",
        tabUnfInactHi: "#203468ff",
        tabUnfInactLo: "#08102aff",
        tabUnfInactFg: "#9f9f9fff",
        tabEmptyActBg: "#2c3c5cff",
        urgentTabSelBg: "#b03030ff",
        urgentTabUnselBg: "#901010ff",
        urgentTabBorder: "#c04040ff"
      }
    }
  };
  var HLWM_THEME_NAMES = Object.keys(HLWM_THEMES);
  var FNWM_THEME_NAMES = Object.keys(FNWM_THEMES);
  function isValidHlwmTheme(v) {
    return typeof v === "string" && Object.prototype.hasOwnProperty.call(HLWM_THEMES, v);
  }
  function isValidFnwmTheme(v) {
    return typeof v === "string" && Object.prototype.hasOwnProperty.call(FNWM_THEMES, v);
  }
  function resolveActiveThemePalette(isNotion, hlwmName, fnwmName) {
    if (isNotion) {
      return (FNWM_THEMES[fnwmName] || FNWM_THEMES.newviolet).palette;
    }
    return (HLWM_THEMES[hlwmName] || HLWM_THEMES.default).palette;
  }

  // src/userPrefs.ts
  var VALID_MODS = /* @__PURE__ */ new Set(["ctrl", "control", "alt", "option", "cmd", "command", "shift"]);
  function sanitizeModList(raw) {
    if (!Array.isArray(raw) || raw.length === 0) return null;
    const cleaned = raw.filter((m) => typeof m === "string" && VALID_MODS.has(m));
    return cleaned.length > 0 ? cleaned : null;
  }
  function sanitizeWindowKeybinds(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (kb) => kb && typeof kb.spec === "string" && typeof kb.key === "string" && Array.isArray(kb.mods) && typeof kb.appName === "string"
    ).map((kb) => ({
      spec: kb.spec,
      key: kb.key,
      mods: [...kb.mods],
      appName: kb.appName,
      bundleId: typeof kb.bundleId === "string" ? kb.bundleId : null,
      title: typeof kb.title === "string" ? kb.title : "",
      winHash: null,
      matchClass: Boolean(kb.matchClass)
    }));
  }
  function sanitizeKeyOverrides(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (ov) => ov && (ov.op === "rebind" || ov.op === "add" || ov.op === "remove") && typeof ov.fromSpec === "string" && (ov.op === "remove" || typeof ov.toSpec === "string" && typeof ov.toKey === "string" && Array.isArray(ov.toMods))
    ).map((ov) => ({
      op: ov.op,
      fromSpec: ov.fromSpec,
      toSpec: typeof ov.toSpec === "string" ? ov.toSpec : void 0,
      toKey: typeof ov.toKey === "string" ? ov.toKey : void 0,
      toMods: Array.isArray(ov.toMods) ? [...ov.toMods] : void 0,
      fromRaw: typeof ov.fromRaw === "string" ? ov.fromRaw : void 0,
      toRaw: typeof ov.toRaw === "string" ? ov.toRaw : void 0,
      action: typeof ov.action === "string" ? ov.action : void 0,
      actionArg: typeof ov.actionArg === "string" ? ov.actionArg : void 0
    }));
  }
  function sanitizeWindowRules(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const r = raw[i];
      if (!r || typeof r !== "object" || !r.match || typeof r.match !== "object" || !r.actions || typeof r.actions !== "object") {
        continue;
      }
      const match = {};
      if (typeof r.match.class === "string" && r.match.class.trim()) match.class = r.match.class.trim();
      if (typeof r.match.bundleId === "string" && r.match.bundleId.trim()) match.bundleId = r.match.bundleId.trim();
      if (typeof r.match.title === "string" && r.match.title.trim()) match.title = r.match.title.trim();
      if (!match.class && !match.bundleId && !match.title) continue;
      const actions = {};
      if (typeof r.actions.tag === "string" && r.actions.tag.trim()) actions.tag = r.actions.tag.trim();
      if (typeof r.actions.floating === "boolean") actions.floating = r.actions.floating;
      if (typeof r.actions.pseudotile === "boolean") actions.pseudotile = r.actions.pseudotile;
      if (r.actions.floatplacement === "center" || r.actions.floatplacement === "none") {
        actions.floatplacement = r.actions.floatplacement;
      }
      if (typeof r.actions.size === "string" && r.actions.size.trim()) actions.size = r.actions.size.trim();
      if (typeof r.actions.sizeF === "string" && r.actions.sizeF.trim()) actions.sizeF = r.actions.sizeF.trim();
      if (typeof r.actions.sizeP === "string" && r.actions.sizeP.trim()) actions.sizeP = r.actions.sizeP.trim();
      if (typeof r.actions.pos === "string" && r.actions.pos.trim()) actions.pos = r.actions.pos.trim();
      if (typeof r.actions.posF === "string" && r.actions.posF.trim()) actions.posF = r.actions.posF.trim();
      if (typeof r.actions.posP === "string" && r.actions.posP.trim()) actions.posP = r.actions.posP.trim();
      if (typeof r.actions.pin === "boolean") actions.pin = r.actions.pin;
      if (typeof r.actions.scratchpad === "boolean") actions.scratchpad = r.actions.scratchpad;
      if (typeof r.actions.shade === "boolean") actions.shade = r.actions.shade;
      if (typeof r.actions.focus === "boolean") actions.focus = r.actions.focus;
      if (typeof r.actions.switchtag === "boolean") actions.switchtag = r.actions.switchtag;
      if (typeof r.actions.manage === "boolean") actions.manage = r.actions.manage;
      if (typeof r.actions.once === "boolean") actions.once = r.actions.once;
      if (typeof r.actions.keysInactive === "boolean") {
        actions.keysInactive = r.actions.keysInactive;
      } else if (Array.isArray(r.actions.keysInactive)) {
        const cleanedKeys = r.actions.keysInactive.filter(
          (k) => typeof k === "string" && k.trim().length > 0
        );
        if (cleanedKeys.length > 0) actions.keysInactive = cleanedKeys;
      }
      if (r.actions.keysPanelEnable === "all" || typeof r.actions.keysPanelEnable === "boolean") {
        actions.keysPanelEnable = r.actions.keysPanelEnable;
      } else if (Array.isArray(r.actions.keysPanelEnable)) {
        const cleanedPanels = r.actions.keysPanelEnable.filter(
          (k) => typeof k === "string" && k.trim().length > 0
        );
        if (cleanedPanels.length > 0) actions.keysPanelEnable = cleanedPanels;
      }
      if (Object.keys(actions).length === 0) continue;
      out.push({
        id: typeof r.id === "string" && r.id ? r.id : `R_loaded_${i + 1}`,
        match,
        actions
      });
    }
    return out;
  }
  function sanitizeWorkspaceRules(raw) {
    if (!Array.isArray(raw)) return [];
    const validLayouts = /* @__PURE__ */ new Set(["max", "vertical", "horizontal", "grid"]);
    const validPresets = /* @__PURE__ */ new Set(["full", "half", "third", "middle", "3col"]);
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const r = raw[i];
      if (!r || typeof r !== "object" || typeof r.target !== "string" || !r.target.trim() || !r.actions || typeof r.actions !== "object") {
        continue;
      }
      const actions = {};
      if (typeof r.actions.layout === "string" && validLayouts.has(r.actions.layout)) {
        actions.layout = r.actions.layout;
      }
      if (typeof r.actions.preset === "string" && validPresets.has(r.actions.preset)) {
        actions.preset = r.actions.preset;
      }
      if (typeof r.actions.ratio === "number" && !isNaN(r.actions.ratio)) {
        actions.ratio = Math.min(90, Math.max(10, Math.round(r.actions.ratio)));
      }
      if (typeof r.actions.floating === "boolean") {
        actions.floating = r.actions.floating;
      }
      if (Object.keys(actions).length === 0) continue;
      out.push({
        id: typeof r.id === "string" && r.id ? r.id : `WR_loaded_${i + 1}`,
        target: r.target.trim(),
        actions
      });
    }
    return out;
  }
  function saveUserPrefs() {
    if (typeof Storage === "undefined") return;
    const payload = {
      version: 1,
      meta: [...KEY_CONFIG.META],
      altMeta: [...KEY_CONFIG.ALTMETA],
      windowKeybinds: STATE.windowKeybinds.map((kb) => ({
        spec: kb.spec,
        key: kb.key,
        mods: [...kb.mods],
        appName: kb.appName,
        bundleId: kb.bundleId,
        title: kb.title,
        winHash: null,
        matchClass: Boolean(kb.matchClass)
      })),
      windowRules: STATE.windowRules.map((r) => ({
        id: r.id,
        match: { ...r.match },
        actions: { ...r.actions }
      })),
      workspaceRules: STATE.workspaceRules.map((r) => ({
        id: r.id,
        target: r.target,
        actions: { ...r.actions }
      })),
      rulesAutoApply: STATE.rulesAutoApply,
      keyOverrides: STATE.keyOverrides.map((ov) => ({
        op: ov.op,
        fromSpec: ov.fromSpec,
        toSpec: ov.toSpec,
        toKey: ov.toKey,
        toMods: ov.toMods ? [...ov.toMods] : void 0,
        fromRaw: ov.fromRaw,
        toRaw: ov.toRaw,
        action: ov.action,
        actionArg: ov.actionArg
      })),
      hudVisible: STATE.hudVisible,
      desktopBg: STATE.desktopBg,
      bgWallpaper: STATE.bgWallpaper,
      hlwmTheme: STATE.hlwmTheme,
      fnwmTheme: STATE.fnwmTheme,
      headerType: STATE.headerType,
      headerTypeExplicit: STATE.headerTypeExplicit,
      titleWhen: STATE.titleWhen,
      floatPlacement: STATE.floatPlacement,
      demandAutoJump: Array.from(STATE.demandAutoJump),
      physicalPads: { ...STATE.savedPhysicalPads },
      showFrameTabBars: CONFIG.SHOW_FRAME_TAB_BARS,
      gap: CONFIG.GAP,
      fakeNotionWM: STATE.fakeNotionWM,
      commandHistory: STATE.commandHistory.slice(0, 40),
      shellHistory: STATE.shellHistory.slice(0, 80),
      debugTopics: Array.from(STATE.debugTopics)
    };
    try {
      Storage.set(STORAGE_USER_PREFS_KEY, payload);
    } catch (e) {
    }
  }
  function loadUserPrefs() {
    if (typeof Storage === "undefined") return;
    try {
      const stored = Storage.get(STORAGE_USER_PREFS_KEY);
      if (!stored || typeof stored !== "object") return;
      const savedMeta = sanitizeModList(stored.meta);
      const savedAltMeta = sanitizeModList(stored.altMeta);
      if (savedMeta) {
        setMetaModifiers(savedMeta, savedAltMeta || void 0);
      }
      STATE.windowKeybinds = sanitizeWindowKeybinds(stored.windowKeybinds);
      STATE.windowRules = sanitizeWindowRules(stored.windowRules);
      STATE.workspaceRules = sanitizeWorkspaceRules(stored.workspaceRules);
      if (typeof stored.rulesAutoApply === "boolean") {
        STATE.rulesAutoApply = stored.rulesAutoApply;
      }
      STATE.keyOverrides = sanitizeKeyOverrides(stored.keyOverrides);
      if (typeof stored.hudVisible === "boolean") {
        STATE.hudVisible = stored.hudVisible;
      }
      if (typeof stored.desktopBg === "boolean") {
        STATE.desktopBg = stored.desktopBg;
      }
      if (typeof stored.bgWallpaper === "boolean") {
        STATE.bgWallpaper = stored.bgWallpaper;
      }
      if (isValidHlwmTheme(stored.hlwmTheme)) {
        STATE.hlwmTheme = stored.hlwmTheme;
      }
      if (isValidFnwmTheme(stored.fnwmTheme)) {
        STATE.fnwmTheme = stored.fnwmTheme;
      }
      if (typeof stored.headerTypeExplicit === "boolean") {
        STATE.headerTypeExplicit = stored.headerTypeExplicit;
      }
      if (stored.headerType === "top_bar_active" || stored.headerType === "top_bar_active_msplit" || stored.headerType === "top_bar_floating_above" || stored.headerType === "top_bar_floating_above_msplit" || stored.headerType === "top_bar_floating_below" || stored.headerType === "top_bar_floating_below_msplit" || stored.headerType === "top_bar_overwrite" || stored.headerType === "top_bar_overwrite_msplit" || stored.headerType === "ws_bar" || stored.headerType === "hud_bar") {
        STATE.headerType = stored.headerType;
      } else if (stored.headerType === "msplit") {
        STATE.headerType = "top_bar_overwrite_msplit";
      } else if (stored.headerType === "top_bar") {
        STATE.headerType = "top_bar_active";
      } else if (stored.headerType === "top_bar_floating") {
        STATE.headerType = "top_bar_floating_above";
      } else if (!STATE.headerTypeExplicit) {
        STATE.headerType = STATE.desktopBg ? "top_bar_active" : "hud_bar";
      }
      if (stored.titleWhen === "always" || stored.titleWhen === "multiple_tabs" || stored.titleWhen === "one_tab" || stored.titleWhen === "never") {
        STATE.titleWhen = stored.titleWhen;
      }
      if (stored.floatPlacement === "client" || stored.floatPlacement === "cascade") {
        STATE.floatPlacement = stored.floatPlacement;
      }
      if (Array.isArray(stored.demandAutoJump)) {
        const nextFlags = /* @__PURE__ */ new Set();
        for (const f of stored.demandAutoJump) {
          if (f === "activate" || f === "spawn" || f === "title") {
            nextFlags.add(f);
          }
        }
        STATE.demandAutoJump = nextFlags;
      }
      if (stored.physicalPads && typeof stored.physicalPads === "object") {
        const pads = {};
        for (const [sid, p] of Object.entries(stored.physicalPads)) {
          if (!sid || !p || typeof p !== "object") continue;
          const barTop = Math.max(0, Math.min(200, Math.round(Number(p.barTop) || 0)));
          const barBottom = Math.max(0, Math.min(200, Math.round(Number(p.barBottom) || 0)));
          const headerTop = Math.max(0, Math.min(200, Math.round(Number(p.headerTop) || 0)));
          const headerBottom = Math.max(0, Math.min(200, Math.round(Number(p.headerBottom) || 0)));
          pads[sid] = {
            top: Math.max(0, Math.min(800, Math.round(Number(p.top) || 0))),
            right: Math.max(0, Math.min(800, Math.round(Number(p.right) || 0))),
            bottom: Math.max(0, Math.min(800, Math.round(Number(p.bottom) || 0))),
            left: Math.max(0, Math.min(800, Math.round(Number(p.left) || 0))),
            ...barTop > 0 ? { barTop } : {},
            ...barBottom > 0 ? { barBottom } : {},
            ...headerTop > 0 ? { headerTop } : {},
            ...headerBottom > 0 ? { headerBottom } : {}
          };
        }
        STATE.savedPhysicalPads = pads;
      }
      if (typeof stored.showFrameTabBars === "boolean") {
        CONFIG.SHOW_FRAME_TAB_BARS = stored.showFrameTabBars;
      }
      if (typeof stored.gap === "number" && !isNaN(stored.gap)) {
        CONFIG.GAP = Math.min(40, Math.max(0, Math.round(stored.gap)));
      }
      if (typeof stored.fakeNotionWM === "boolean") {
        STATE.fakeNotionWM = stored.fakeNotionWM;
      }
      if (Array.isArray(stored.commandHistory)) {
        STATE.commandHistory = stored.commandHistory.filter((s) => typeof s === "string" && s.trim().length > 0).slice(0, 40);
      }
      if (Array.isArray(stored.shellHistory)) {
        STATE.shellHistory = stored.shellHistory.filter((s) => typeof s === "string" && s.trim().length > 0).slice(0, 80);
      }
      if (Array.isArray(stored.debugTopics)) {
        const valid = /* @__PURE__ */ new Set(["route", "focus", "cycle", "float", "close", "layout"]);
        STATE.debugTopics = new Set(stored.debugTopics.filter((t) => typeof t === "string" && valid.has(t)));
      }
    } catch (e) {
    }
  }
  function resetUserPrefs() {
    setMetaModifiers(DEFAULT_META, DEFAULT_ALTMETA);
    STATE.windowKeybinds = [];
    STATE.windowRules = [];
    STATE.workspaceRules = [];
    STATE.rulesAutoApply = true;
    STATE.ruleAppliedSnapshots = {};
    STATE.wsRuleAppliedSnapshots = {};
    STATE.keyOverrides = [];
    STATE.commandHistory = [];
    STATE.shellHistory = [];
    STATE.hudVisible = true;
    STATE.desktopBg = isLinux();
    STATE.headerTypeExplicit = false;
    STATE.headerType = STATE.desktopBg ? "top_bar_active" : "hud_bar";
    STATE.titleWhen = "always";
    STATE.demandAutoJump = /* @__PURE__ */ new Set(["activate"]);
    STATE.debugTopics = /* @__PURE__ */ new Set();
    STATE.savedPhysicalPads = {};
    STATE.fakeNotionWM = false;
    CONFIG.SHOW_FRAME_TAB_BARS = false;
    CONFIG.GAP = 4;
    if (typeof Storage !== "undefined") {
      try {
        Storage.remove(STORAGE_USER_PREFS_KEY);
      } catch (e) {
      }
    }
  }

  // src/restoreLedger.ts
  var inheritedEntriesLoaded = false;
  var inheritedEntries = [];
  var claimedInheritedIndices = /* @__PURE__ */ new Set();
  var persistLedgerTimer = null;
  function roundRect(r) {
    return {
      x: Math.round(r.x),
      y: Math.round(r.y),
      width: Math.max(1, Math.round(r.width)),
      height: Math.max(1, Math.round(r.height))
    };
  }
  function isValidFiniteRect(r) {
    return Boolean(
      r && Number.isFinite(r.x) && Number.isFinite(r.y) && Number.isFinite(r.width) && Number.isFinite(r.height) && r.width >= 60 && r.height >= 24
    );
  }
  function isParkedOrShadedRect(r, screens) {
    if (!isValidFiniteRect(r)) return true;
    if (r.x <= -1e4 || r.y <= -1e4) return true;
    if (r.height <= CONFIG.SHADE_HEIGHT + 8) return true;
    const allScreens = screens && screens.length > 0 ? screens : safeAllScreens();
    if (allScreens.length === 0) return false;
    let overlapsAnyScreen = false;
    for (const scr of allScreens) {
      let sf = null;
      let svf = null;
      try {
        sf = scr.flippedFrame();
        svf = scr.flippedVisibleFrame();
      } catch (e) {
        continue;
      }
      if (!sf || !svf) continue;
      if (!isNonMac()) {
        if (r.x >= svf.x + svf.width - 16 && r.y >= svf.y + svf.height - 16) {
          return true;
        }
      }
      const ix1 = Math.max(r.x, sf.x);
      const iy1 = Math.max(r.y, sf.y);
      const ix2 = Math.min(r.x + r.width, sf.x + sf.width);
      const iy2 = Math.min(r.y + r.height, sf.y + sf.height);
      if (ix2 - ix1 >= 24 && iy2 - iy1 >= 24) {
        overlapsAnyScreen = true;
      }
    }
    return !overlapsAnyScreen;
  }
  function safeAllScreens() {
    try {
      return Screen.all() || [];
    } catch (e) {
      return [];
    }
  }
  function buildFallbackCenteredRect(existingRect, preferredScreen) {
    const scr = preferredScreen || currentScreen() || safeAllScreens()[0];
    let svf = { x: 0, y: 0, width: 1440, height: 900 };
    if (scr) {
      try {
        const f = scr.flippedVisibleFrame();
        if (f && f.width > 0 && f.height > 0) svf = f;
      } catch (e) {
      }
    }
    const keepW = existingRect && Number.isFinite(existingRect.width) && existingRect.width >= 160 ? Math.min(Math.round(existingRect.width), Math.max(200, Math.round(svf.width))) : Math.max(200, Math.round(svf.width * 0.7));
    const keepH = existingRect && Number.isFinite(existingRect.height) && existingRect.height > CONFIG.SHADE_HEIGHT + 24 ? Math.min(Math.round(existingRect.height), Math.max(150, Math.round(svf.height))) : Math.max(150, Math.round(svf.height * 0.72));
    return {
      x: Math.round(svf.x + Math.max(0, (svf.width - keepW) / 2)),
      y: Math.round(svf.y + Math.max(0, (svf.height - keepH) / 2)),
      width: keepW,
      height: keepH
    };
  }
  function clampRestoreRectToConnectedScreens(rect, preferredScreenId, fallbackScreen) {
    const allScreens = safeAllScreens();
    if (!isValidFiniteRect(rect)) {
      const pref = (preferredScreenId ? allScreens.find((s) => s.identifier() === preferredScreenId) : null) || fallbackScreen || null;
      return buildFallbackCenteredRect(rect, pref);
    }
    const rounded = roundRect(rect);
    if (allScreens.length === 0) return rounded;
    for (const scr of allScreens) {
      let svf2 = null;
      let sf = null;
      try {
        svf2 = scr.flippedVisibleFrame();
        sf = scr.flippedFrame();
      } catch (e) {
        continue;
      }
      if (!svf2 || !sf) continue;
      if (!isNonMac() && rounded.x >= svf2.x + svf2.width - 16 && rounded.y >= svf2.y + svf2.height - 16) {
        continue;
      }
      const ix1 = Math.max(rounded.x, sf.x);
      const iy1 = Math.max(rounded.y, sf.y);
      const ix2 = Math.min(rounded.x + rounded.width, sf.x + sf.width);
      const iy2 = Math.min(rounded.y + rounded.height, sf.y + sf.height);
      const topReachable = rounded.y >= sf.y - 12 && rounded.y <= svf2.y + svf2.height - 28;
      if (ix2 - ix1 >= 60 && iy2 - iy1 >= 32 && topReachable) {
        return rounded;
      }
    }
    const targetScr = (preferredScreenId ? allScreens.find((s) => s.identifier() === preferredScreenId) : null) || fallbackScreen || currentScreen() || allScreens[0];
    let svf = { x: 0, y: 0, width: 1440, height: 900 };
    if (targetScr) {
      try {
        const f = targetScr.flippedVisibleFrame();
        if (f && f.width > 0 && f.height > 0) svf = f;
      } catch (e) {
      }
    }
    const width = Math.min(Math.max(160, rounded.width), Math.max(160, Math.round(svf.width)));
    const height = Math.min(Math.max(120, rounded.height), Math.max(120, Math.round(svf.height)));
    const x = Math.max(
      Math.round(svf.x),
      Math.min(Math.round(svf.x + svf.width - width), rounded.x)
    );
    const y = Math.max(
      Math.round(svf.y),
      Math.min(Math.round(svf.y + svf.height - height), rounded.y)
    );
    return { x, y, width, height };
  }
  function ensureInheritedLedgerLoaded() {
    if (inheritedEntriesLoaded) return;
    inheritedEntriesLoaded = true;
    try {
      const saved = Storage.get(STORAGE_RESTORE_LEDGER_KEY);
      if (saved && saved.active === true && Array.isArray(saved.entries)) {
        inheritedEntries = saved.entries.filter((e) => e && isValidFiniteRect(e.rect));
      }
    } catch (e) {
      inheritedEntries = [];
    }
  }
  function findInheritedRestoreRect(hash, pid, appName, rawTitle, safeTitle) {
    ensureInheritedLedgerLoaded();
    if (inheritedEntries.length === 0) return null;
    for (let i = 0; i < inheritedEntries.length; i++) {
      if (claimedInheritedIndices.has(i)) continue;
      const e = inheritedEntries[i];
      if (Number(e.hash) !== hash) continue;
      if (pid && e.pid && e.pid !== pid) continue;
      if (appName && e.appName && e.appName !== appName) continue;
      if (!isParkedOrShadedRect(e.rect)) {
        claimedInheritedIndices.add(i);
        return roundRect(e.rect);
      }
    }
    if (pid && pid > 0) {
      for (let i = 0; i < inheritedEntries.length; i++) {
        if (claimedInheritedIndices.has(i)) continue;
        const e = inheritedEntries[i];
        if (e.pid !== pid) continue;
        const titleMatch = rawTitle && e.rawTitle && e.rawTitle === rawTitle || safeTitle && e.title && e.title === safeTitle;
        if (titleMatch && !isParkedOrShadedRect(e.rect)) {
          claimedInheritedIndices.add(i);
          return roundRect(e.rect);
        }
      }
      let singleIdx = -1;
      let countForPid = 0;
      for (let i = 0; i < inheritedEntries.length; i++) {
        if (claimedInheritedIndices.has(i)) continue;
        const e = inheritedEntries[i];
        if (e.pid === pid && !isParkedOrShadedRect(e.rect)) {
          singleIdx = i;
          countForPid += 1;
        }
      }
      if (countForPid === 1 && singleIdx >= 0) {
        claimedInheritedIndices.add(singleIdx);
        return roundRect(inheritedEntries[singleIdx].rect);
      }
    }
    return null;
  }
  function captureInitialWindowRect(win, hash, pid, appName, rawTitle, safeTitle) {
    const inherited = findInheritedRestoreRect(hash, pid, appName, rawTitle, safeTitle);
    if (inherited) {
      dlog("layout", () => `INITIAL-RECT(inherited) #${hash} ${appName} ${fmtRect(inherited)}`);
      return inherited;
    }
    let liveRect2 = null;
    let winScr = null;
    try {
      liveRect2 = win.frame();
    } catch (e) {
    }
    try {
      winScr = win.screen() || null;
    } catch (e) {
    }
    if (liveRect2 && !isParkedOrShadedRect(liveRect2)) {
      const clean = roundRect(liveRect2);
      dlog("layout", () => `INITIAL-RECT(live) #${hash} ${appName} ${fmtRect(clean)}`);
      return clean;
    }
    const fallback = buildFallbackCenteredRect(liveRect2, winScr);
    dlog("layout", () => `INITIAL-RECT(fallback) #${hash} ${appName} ${fmtRect(fallback)}`);
    return fallback;
  }
  function cancelPendingRestoreLedgerTimer() {
    if (persistLedgerTimer !== null) {
      try {
        Timer.off(persistLedgerTimer);
      } catch (e) {
      }
      persistLedgerTimer = null;
    }
  }
  function persistWindowRestoreLedger(active = true) {
    cancelPendingRestoreLedgerTimer();
    try {
      const now = Date.now();
      const entries = [];
      const seenHashes = /* @__PURE__ */ new Set();
      for (const hStr of Object.keys(STATE.windows)) {
        const h = Number(hStr);
        const meta = STATE.windows[h];
        if (!meta || !isValidFiniteRect(meta.initialRect)) continue;
        seenHashes.add(h);
        let screenId = meta.lastPlacement?.screenId || null;
        if (!screenId && meta.win) {
          try {
            screenId = meta.win.screen()?.identifier() || null;
          } catch (e) {
          }
        }
        entries.push({
          hash: h,
          pid: meta.pid,
          appName: meta.appName || "App",
          bundleId: meta.bundleId || null,
          title: meta.title || "",
          rawTitle: meta.rawTitle || "",
          screenId,
          rect: roundRect(meta.initialRect),
          updatedAt: now
        });
      }
      if (inheritedEntries.length > 0) {
        const livePids = /* @__PURE__ */ new Set();
        try {
          for (const a of App.all() || []) {
            try {
              const p = a.processIdentifier();
              if (p > 0) livePids.add(p);
            } catch (e) {
            }
          }
        } catch (e) {
        }
        for (let i = 0; i < inheritedEntries.length; i++) {
          if (claimedInheritedIndices.has(i)) continue;
          const e = inheritedEntries[i];
          if (!e || seenHashes.has(Number(e.hash))) continue;
          if (e.pid && livePids.size > 0 && !livePids.has(e.pid)) continue;
          entries.push({ ...e, rect: roundRect(e.rect) });
        }
      }
      const payload = {
        version: 1,
        active,
        updatedAt: now,
        entries
      };
      Storage.set(STORAGE_RESTORE_LEDGER_KEY, payload);
    } catch (e) {
    }
  }
  function schedulePersistWindowRestoreLedger() {
    if (STATE.wmPaused) return;
    if (persistLedgerTimer !== null) return;
    try {
      persistLedgerTimer = Timer.after(0.25, () => {
        persistLedgerTimer = null;
        if (!STATE.wmPaused) {
          persistWindowRestoreLedger(true);
        }
      });
    } catch (e) {
      persistLedgerTimer = null;
    }
  }
  function getUnclaimedInheritedEntries() {
    ensureInheritedLedgerLoaded();
    const out = [];
    for (let i = 0; i < inheritedEntries.length; i++) {
      if (!claimedInheritedIndices.has(i)) {
        out.push(inheritedEntries[i]);
      }
    }
    return out;
  }

  // src/tree.ts
  function getLeafFrames(node, list) {
    const out = list || [];
    if (!node) return out;
    if (node.type === "frame") {
      out.push(node);
    } else if (node.type === "split") {
      getLeafFrames(node.first, out);
      getLeafFrames(node.second, out);
    }
    return out;
  }
  function findNodeById(root, id) {
    if (!root || !id) return null;
    if (root.id === id) return root;
    if (root.type === "split") {
      return findNodeById(root.first, id) || findNodeById(root.second, id);
    }
    return null;
  }
  function findFrameById(root, id) {
    const node = findNodeById(root, id);
    return node && node.type === "frame" ? node : null;
  }
  function findParentOfNode(root, targetId, parent) {
    if (!root || !targetId) return null;
    if (root.id === targetId) return parent || null;
    if (root.type === "split") {
      return findParentOfNode(root.first, targetId, root) || findParentOfNode(root.second, targetId, root);
    }
    return null;
  }
  function findNearestAncestorSplit(root, frameId, dirFilter) {
    let currId = frameId;
    let lastMatch = null;
    while (currId) {
      const parent = findParentOfNode(root, currId, null);
      if (!parent) break;
      if (!dirFilter || parent.dir === dirFilter) {
        return { split: parent, childId: currId };
      }
      lastMatch = { split: parent, childId: currId };
      currId = parent.id;
    }
    return lastMatch;
  }
  function normalizeFrameTabsAndScroll(frame, visibleCount, keepActiveVisible = true) {
    if (!frame) return;
    const preLen = frame.tabs.length;
    const pruned = frame.tabs.filter((h) => !(STATE.windows[h] && STATE.windows[h].win));
    frame.tabs = frame.tabs.filter((h) => Boolean(STATE.windows[h] && STATE.windows[h].win));
    if (pruned.length > 0) {
      dlog("route", () => `tabs-pruned ${frame.id}: dropped [${pruned.join(",")}] (${preLen}→${frame.tabs.length})`);
    }
    const len = frame.tabs.length;
    if (len === 0) {
      frame.activeTab = 0;
      frame.tabScrollOffset = 0;
      return;
    }
    let active = Number(frame.activeTab);
    if (isNaN(active) || active < 0) active = 0;
    if (active >= len) active = len - 1;
    frame.activeTab = active;
    const vis = visibleCount || CONFIG.HUD_VISIBLE_TABS;
    let offset = Number(frame.tabScrollOffset) || 0;
    if (keepActiveVisible) {
      if (active < offset) {
        offset = active;
      } else if (active >= offset + vis) {
        offset = active - vis + 1;
      }
    }
    const maxOffset = Math.max(0, len - vis);
    frame.tabScrollOffset = Math.max(0, Math.min(maxOffset, offset));
  }
  function computeFrameRects(node, bounds, gap, outMap) {
    const map = outMap || {};
    if (!node) return map;
    const g = gap !== void 0 ? gap : CONFIG.GAP;
    if (node.type === "frame") {
      map[node.id] = {
        x: Math.round(bounds.x + g),
        y: Math.round(bounds.y + g),
        width: Math.max(120, Math.round(bounds.width - g * 2)),
        height: Math.max(80, Math.round(bounds.height - g * 2))
      };
      return map;
    }
    const ratio = Math.min(0.9, Math.max(0.1, node.ratio || 0.5));
    if (node.dir === "v") {
      const firstW = Math.round(bounds.width * ratio);
      const secondW = bounds.width - firstW;
      computeFrameRects(
        node.first,
        { x: bounds.x, y: bounds.y, width: firstW, height: bounds.height },
        g,
        map
      );
      computeFrameRects(
        node.second,
        { x: bounds.x + firstW, y: bounds.y, width: secondW, height: bounds.height },
        g,
        map
      );
    } else {
      const firstH = Math.round(bounds.height * ratio);
      const secondH = bounds.height - firstH;
      computeFrameRects(
        node.first,
        { x: bounds.x, y: bounds.y, width: bounds.width, height: firstH },
        g,
        map
      );
      computeFrameRects(
        node.second,
        { x: bounds.x, y: bounds.y + firstH, width: bounds.width, height: secondH },
        g,
        map
      );
    }
    return map;
  }
  function getEffectiveFrameRect(frame, baseRect, containerBounds, gap) {
    if (!frame || !baseRect) return baseRect;
    const g = gap !== void 0 ? gap : CONFIG.GAP;
    const r = { ...baseRect };
    if (frame.maxH && containerBounds) {
      r.x = Math.round(containerBounds.x + g);
      r.width = Math.max(120, Math.round(containerBounds.width - g * 2));
    }
    if (frame.maxV && containerBounds) {
      r.y = Math.round(containerBounds.y + g);
      r.height = Math.max(80, Math.round(containerBounds.height - g * 2));
    }
    return r;
  }
  function rectAlmostEqual(a, b, tol) {
    if (!a || !b) return false;
    const t = tol !== void 0 ? tol : 6;
    return Math.abs(a.x - b.x) <= t && Math.abs(a.y - b.y) <= t && Math.abs(a.width - b.width) <= t && Math.abs(a.height - b.height) <= t;
  }

  // src/windows.ts
  var IGNORED_BUNDLE_IDS = /* @__PURE__ */ new Set([
    "org.khirviko.Phoenix",
    "com.apple.notificationcenterui",
    "com.apple.controlcenter",
    "com.apple.Spotlight",
    "com.apple.systemuiserver",
    "com.apple.WindowManager",
    "com.apple.dock",
    "com.apple.loginwindow",
    "com.apple.UserNotificationCenter",
    "com.apple.accessibility.universalAccessAuthWarn",
    "com.apple.SecurityAgent"
  ]);
  var IGNORED_APP_NAMES = /* @__PURE__ */ new Set([
    "phoenix-hlwm-bg",
    "universalaccessauthwarn"
  ]);
  function isManageableWindow(win, allowUntitled) {
    if (!win) return false;
    try {
      const h = Number(win.hash());
      if (!h || h === 0) return false;
      if (!win.isNormal() || win.isFullScreen() || win.isMinimized()) return false;
      const app = win.app();
      if (!app || app.isHidden() || app.isTerminated()) return false;
      const bid = app.bundleIdentifier();
      if (bid && IGNORED_BUNDLE_IDS.has(bid)) return false;
      const appName = app.name();
      if (appName && IGNORED_APP_NAMES.has(appName.trim().toLowerCase())) return false;
      const sz = win.size();
      if (!sz || sz.width < 100 || sz.height < 60) return false;
      if (!allowUntitled) {
        const t = win.title();
        if (!t || t.trim().length === 0) {
          const mw = app.mainWindow();
          if (!mw || !win.isEqual(mw)) return false;
        }
      }
      return true;
    } catch (e) {
      return false;
    }
  }
  function safeWindowTitle(win) {
    try {
      const t = win.title();
      if (t && t.trim().length > 0) return t.trim();
      const app = win.app();
      return app ? app.name() : "Window";
    } catch (e) {
      return "Window";
    }
  }
  function findExistingRegisteredHash(win) {
    if (!win) return null;
    try {
      const rawHash = Number(win.hash());
      if (rawHash && STATE.windows[rawHash]) {
        return rawHash;
      }
      for (const hStr of Object.keys(STATE.windows)) {
        const h = Number(hStr);
        const meta = STATE.windows[h];
        if (!meta || !meta.win) continue;
        try {
          if (win.isEqual(meta.win)) {
            return h;
          }
        } catch (e) {
        }
      }
    } catch (e) {
    }
    return null;
  }
  var NON_NATIVE_TAB_BUNDLE_PREFIXES = [
    "org.mozilla.",
    "app.zen-browser.",
    "com.google.chrome",
    "org.chromium.",
    "com.brave.",
    "com.microsoft.edgemac",
    "company.thebrowser.",
    "com.vivaldi.",
    "com.operasoftware.",
    "com.microsoft.vscode",
    "com.todesktop.",
    "com.tinyspeck.slackmacgap",
    "com.hnc.discord",
    "md.obsidian",
    "com.electron."
  ];
  function appUsesNativeMacOSTabs(app) {
    if (isNonMac() || !app) return false;
    try {
      const bid = (app.bundleIdentifier() || "").toLowerCase();
      if (bid && NON_NATIVE_TAB_BUNDLE_PREFIXES.some((p) => bid.startsWith(p))) {
        return false;
      }
      const name = (app.name() || "").toLowerCase();
      if (name.includes("firefox") || name.includes("chrome") || name.includes("chromium") || name.includes("brave") || name.includes("vivaldi") || name.includes("electron") || name.includes("cursor")) {
        return false;
      }
    } catch (e) {
    }
    return true;
  }
  var adoptExemptHashes = /* @__PURE__ */ new Set();
  function clearAdoptExemption(hash) {
    if (!hash) return;
    adoptExemptHashes.delete(Number(hash));
  }
  function findNativeTabGroupOwnerHash(win) {
    if (!win) return null;
    try {
      const rawHash = Number(win.hash());
      if (rawHash && adoptExemptHashes.has(rawHash)) return null;
    } catch (e) {
    }
    try {
      const app = win.app();
      if (!appUsesNativeMacOSTabs(app)) return null;
      const pid = app ? app.processIdentifier() : null;
      const newRect = win.frame();
      if (!pid || !newRect || newRect.width < 80 || newRect.height < 40) return null;
      let visibleAppWins = null;
      try {
        visibleAppWins = app.windows({ visible: true }) || null;
      } catch (e) {
      }
      for (const hStr of Object.keys(STATE.windows)) {
        const h = Number(hStr);
        if (STATE.parked.has(h) || STATE.fullScreenWinHashes.has(h)) continue;
        const meta = STATE.windows[h];
        if (!meta || !meta.win || meta.pid !== pid) continue;
        if (!findWindowLocation(h)) continue;
        try {
          if (win.isEqual(meta.win)) return h;
          const oldLive = meta.win.frame();
          const oldApplied = meta.lastAppliedRect;
          const sameLive = Boolean(oldLive && rectAlmostEqual(oldLive, newRect, 6));
          const sameApplied = Boolean(oldApplied && rectAlmostEqual(oldApplied, newRect, 6));
          if (sameLive || sameApplied) {
            return h;
          }
          const oldHiddenFromVisible = visibleAppWins && !visibleAppWins.some((vw) => {
            try {
              return vw.isEqual(meta.win);
            } catch (e) {
              return false;
            }
          });
          if (oldHiddenFromVisible) {
            const sameSize = (ref) => Boolean(
              ref && Math.abs(ref.width - newRect.width) <= 14 && Math.abs(ref.height - newRect.height) <= 14
            );
            if (oldLive && rectAlmostEqual(oldLive, newRect, 14) || oldApplied && rectAlmostEqual(oldApplied, newRect, 14) || newRect.x === 0 && newRect.y === 0 && (sameSize(oldLive) || sameSize(oldApplied))) {
              return h;
            }
          }
        } catch (e) {
        }
      }
    } catch (e) {
    }
    return null;
  }
  function adoptNativeTabIntoExistingEntry(existingHash, win) {
    const meta = STATE.windows[existingHash];
    if (!meta || !win) return false;
    try {
      const oldWin = meta.win;
      dlog("focus", () => {
        let oldRect = "<no-rect>";
        try {
          const f = meta.win.frame();
          if (f) oldRect = fmtRect(f);
        } catch (e) {
        }
        return `HANDLE-SWAP #${existingHash} "${meta.title || "?"}" ${oldRect} → ${fmtWin(win)}`;
      });
      meta.win = win;
      meta.rawTitle = (win.title() || "").trim();
      meta.title = safeWindowTitle(win);
      armAdoptVerify(existingHash, oldWin, win);
      return true;
    } catch (e) {
      return false;
    }
  }
  var pendingAdoptVerify = /* @__PURE__ */ new Map();
  var adoptVerifySeq = 0;
  function armAdoptVerify(existingHash, oldWin, newWin) {
    if (!oldWin || !newWin) return;
    adoptVerifySeq += 1;
    const mySeq = adoptVerifySeq;
    pendingAdoptVerify.set(existingHash, { oldWin, newWin, seq: mySeq });
    try {
      Timer.after(0.5, () => verifyAdoptedTabEntry(existingHash, mySeq));
    } catch (e) {
    }
  }
  function winTestsVisible(win) {
    if (!win) return false;
    try {
      if (!win.isVisible()) return false;
    } catch (e) {
      return false;
    }
    try {
      const f = win.frame();
      if (!f || f.width < 20 || f.height < 20) return false;
    } catch (e) {
      return false;
    }
    return true;
  }
  function areBothWindowsOnScreen(a, b) {
    let onScreen = [];
    try {
      onScreen = Window.recent() || [];
    } catch (e) {
      return false;
    }
    if (onScreen.length === 0) return false;
    let aOnScreen = false;
    let bOnScreen = false;
    for (const w of onScreen) {
      try {
        if (!aOnScreen && w.isEqual(a)) aOnScreen = true;
        else if (!bOnScreen && w.isEqual(b)) bOnScreen = true;
        if (aOnScreen && bOnScreen) return true;
      } catch (e) {
      }
    }
    return false;
  }
  function verifyAdoptedTabEntry(existingHash, mySeq) {
    const rec = pendingAdoptVerify.get(existingHash);
    if (!rec || rec.seq !== mySeq) return;
    pendingAdoptVerify.delete(existingHash);
    if (STATE.wmPaused) return;
    const meta = STATE.windows[existingHash];
    if (!meta || !meta.win) return;
    const liveNew = meta.win;
    let stillOurs = false;
    try {
      stillOurs = liveNew.isEqual(rec.newWin);
    } catch (e) {
    }
    if (!stillOurs) return;
    let distinct = false;
    try {
      distinct = !liveNew.isEqual(rec.oldWin);
    } catch (e) {
      return;
    }
    if (!distinct) return;
    if (!winTestsVisible(rec.oldWin) || !winTestsVisible(liveNew)) return;
    if (!areBothWindowsOnScreen(rec.oldWin, liveNew)) return;
    dlog("focus", () => `ADOPT-SPLIT #${existingHash}: two visible windows, restoring old + tiling ${fmtWin(liveNew)}`);
    try {
      const rawHash = Number(liveNew.hash());
      if (rawHash) adoptExemptHashes.add(rawHash);
    } catch (e) {
    }
    meta.win = rec.oldWin;
    try {
      meta.rawTitle = (rec.oldWin.title() || "").trim();
      meta.title = safeWindowTitle(rec.oldWin);
    } catch (e) {
    }
    try {
      routeWindowToActiveSplit(liveNew, { allowUntitled: true, allowMoveExisting: false, src: "split" });
    } catch (e) {
    }
  }
  function auditManagedWindows() {
    const lines = [];
    const perApp = /* @__PURE__ */ new Map();
    let osCount = 0;
    let managedCount = 0;
    let orphanCount = 0;
    let focusedHash = 0;
    try {
      const fw = Window.focused();
      if (fw) focusedHash = Number(fw.hash()) || 0;
    } catch (e) {
    }
    const bump = (app, field) => {
      const cur = perApp.get(app) || { os: 0, managed: 0, orphan: 0 };
      cur[field] += 1;
      perApp.set(app, cur);
    };
    try {
      const apps = App.all() || [];
      for (const app of apps) {
        let wins = [];
        try {
          wins = app.windows() || [];
        } catch (e) {
          continue;
        }
        if (wins.length === 0) continue;
        let appName = "?";
        try {
          appName = app.name() || "?";
        } catch (e) {
        }
        for (const w of wins) {
          let rawHash = 0;
          try {
            rawHash = Number(w.hash()) || 0;
          } catch (e) {
          }
          const reg = findExistingRegisteredHash(w);
          const loc = reg !== null ? findWindowLocation(reg) : null;
          const manageable = isManageableWindow(w, true);
          const parked = reg !== null && STATE.parked.has(reg);
          const focusMark = rawHash !== 0 && rawHash === focusedHash ? "[FOCUSED] " : "";
          osCount += 1;
          bump(appName, "os");
          let status;
          if (loc) {
            managedCount += 1;
            bump(appName, "managed");
            status = describeWindowLocation(loc) + (parked ? " PARKED" : "");
          } else if (manageable) {
            orphanCount += 1;
            bump(appName, "orphan");
            status = `ORPHAN (registered=${reg === null ? "no" : "#" + reg})`;
          } else {
            status = "unmanaged";
          }
          if (lines.length < 150) {
            lines.push(`${focusMark}${fmtWin(w)} → ${status}`);
          }
        }
      }
    } catch (e) {
    }
    if (lines.length >= 150) lines.push("(... truncated ...)");
    const summary = [];
    for (const [app, c] of perApp) {
      if (c.orphan > 0 || c.managed > 0) summary.push(`${app}: os=${c.os} managed=${c.managed} orphans=${c.orphan}`);
    }
    const staleLines = [];
    const seenTabs = /* @__PURE__ */ new Set();
    const checkTab = (h, where) => {
      if (seenTabs.has(h)) return;
      seenTabs.add(h);
      const meta = STATE.windows[h];
      if (!meta || !meta.win) {
        staleLines.push(`#${h} ${where} → STALE (no handle)`);
        return;
      }
      try {
        if (!meta.win.frame()) staleLines.push(`#${h} ${where} → STALE (no rect)`);
      } catch (e) {
        staleLines.push(`#${h} ${where} → STALE (dead handle)`);
      }
    };
    try {
      for (const sid of Object.keys(STATE.screens)) {
        const ss = STATE.screens[sid];
        for (const ws of ss.workspaces) {
          for (const f of getLeafFrames(ws.root)) f.tabs.forEach((h, i) => checkTab(h, `ws${ws.index}/${f.id}/tab${i}`));
          for (const ff of getContainerFloatingFrames(ws)) {
            ff.tabs.forEach((h, i) => checkTab(h, `ws${ws.index}/FF/${ff.id}/tab${i}`));
          }
        }
        const sp = ss.scratchpad;
        for (const f of getLeafFrames(sp.root)) f.tabs.forEach((h, i) => checkTab(h, `sp/${f.id}/tab${i}`));
        for (const ff of getContainerFloatingFrames(sp)) {
          ff.tabs.forEach((h, i) => checkTab(h, `sp/FF/${ff.id}/tab${i}`));
        }
      }
      for (const h of STATE.floating) checkTab(h, "float");
    } catch (e) {
    }
    const modelSection = staleLines.length > 0 ? staleLines.slice(0, 30) : [`model tabs: ${seenTabs.size} checked, all handles live`];
    return { lines: [...summary, ...modelSection, ...lines], osCount, managedCount, orphanCount };
  }
  function describeWindowLocation(loc) {
    try {
      if (loc.type === "floating") return "float";
      if (loc.type === "scratchpad") return `sp/${loc.frame.id}/tab${loc.tabIndex}`;
      if (loc.type === "floating_frame") {
        const owner = loc.isScratchpad ? "sp" : `ws${loc.workspace ? loc.workspace.index : "?"}`;
        return `${owner}/FF/${loc.frame.id}/tab${loc.tabIndex}`;
      }
      return `ws${loc.workspace ? loc.workspace.index : "?"}/${loc.frame.id}/tab${loc.tabIndex}`;
    } catch (e) {
      return loc.type;
    }
  }
  function registerWindow(win) {
    if (!win) return null;
    try {
      const existingHash = findExistingRegisteredHash(win);
      const h = existingHash || Number(win.hash());
      if (!h || h === 0) return null;
      const app = win.app();
      const bid = app ? app.bundleIdentifier() : null;
      if (bid && IGNORED_BUNDLE_IDS.has(bid)) return null;
      const appName = app ? app.name() : "";
      if (appName && appName.trim().toLowerCase() === "phoenix-hlwm-bg") return null;
      const rawTitle = (win.title() || "").trim();
      if (!STATE.windows[h]) {
        const safeT = safeWindowTitle(win);
        const pid = app ? app.processIdentifier() : null;
        const resolvedAppName = app ? app.name() : "App";
        const initialRect = captureInitialWindowRect(win, h, pid, resolvedAppName, rawTitle, safeT);
        const now = Date.now();
        STATE.windows[h] = {
          win,
          hash: h,
          pid,
          rawTitle,
          title: safeT,
          lastObservedTitle: safeT,
          titleRefreshedAt: now,
          registeredAt: now,
          appName: resolvedAppName,
          bundleId: app ? app.bundleIdentifier() || null : null,
          floatRect: null,
          initialRect,
          lastAppliedRect: null,
          lastPlacement: null
        };
        schedulePersistWindowRestoreLedger();
      } else {
        const safeT = safeWindowTitle(win);
        const prevRawTitle = STATE.windows[h].rawTitle;
        STATE.windows[h].win = win;
        STATE.windows[h].rawTitle = rawTitle;
        STATE.windows[h].title = safeT;
        STATE.windows[h].titleRefreshedAt = Date.now();
        if (STATE.windows[h].lastObservedTitle === void 0) {
          STATE.windows[h].lastObservedTitle = safeT;
        }
        if (!STATE.windows[h].initialRect) {
          STATE.windows[h].initialRect = captureInitialWindowRect(
            win,
            h,
            app ? app.processIdentifier() : STATE.windows[h].pid,
            app ? app.name() : STATE.windows[h].appName,
            rawTitle,
            safeT
          );
        }
        if (app) {
          STATE.windows[h].appName = app.name();
          STATE.windows[h].bundleId = app.bundleIdentifier() || STATE.windows[h].bundleId;
          STATE.windows[h].pid = app.processIdentifier();
        }
        if (!prevRawTitle && rawTitle) {
          schedulePersistWindowRestoreLedger();
        }
      }
      return h;
    } catch (e) {
      return null;
    }
  }
  var WINDOW_TITLE_CACHE_TTL_MS = 150;
  function getWindowShortName(winHash) {
    const meta = STATE.windows[winHash];
    if (!meta) return `#${winHash}`;
    if (meta.win) {
      const now = Date.now();
      if (!meta.titleRefreshedAt || now - meta.titleRefreshedAt >= WINDOW_TITLE_CACHE_TTL_MS) {
        meta.title = safeWindowTitle(meta.win);
        meta.titleRefreshedAt = now;
      }
    }
    const appPart = meta.appName || "App";
    const titlePart = meta.title && meta.title !== appPart ? `:${meta.title}` : "";
    return `${appPart}${titlePart}`;
  }
  function formatFixedWidthTabs(frame, visibleCount) {
    const vis = visibleCount || CONFIG.HUD_VISIBLE_TABS;
    const innerW = CONFIG.TAB_NAME_WIDTH;
    const cellW = innerW + 2;
    normalizeFrameTabsAndScroll(frame, vis, false);
    if (frame.tabs.length === 0) {
      const emptyLabel = "empty".padEnd(innerW, " ");
      const cells2 = [` ${emptyLabel} `];
      for (let i = 1; i < vis; i++) {
        cells2.push(" ".repeat(cellW));
      }
      return `  ${cells2.join(" ")}  `;
    }
    const start = frame.tabScrollOffset;
    const end = Math.min(frame.tabs.length, start + vis);
    const hasLeft = start > 0;
    const hasRight = end < frame.tabs.length;
    const cells = [];
    for (let idx = start; idx < end; idx++) {
      const h = frame.tabs[idx];
      const isActive = idx === frame.activeTab;
      const isTagged = STATE.tagged.has(h);
      const isShaded = STATE.shaded.has(h);
      const prefix = `${idx + 1}:${isActive ? "*" : ""}${STATE.urgent.has(h) ? "!" : ""}${isTagged ? "+" : ""}${isShaded ? "=" : ""}`;
      const name = getWindowShortName(h);
      const combined = `${prefix}${name}`;
      const fixedInner = combined.length > innerW ? combined.slice(0, innerW - 1) + "…" : combined.padEnd(innerW, " ");
      if (isActive) {
        cells.push(`[${fixedInner}]`);
      } else {
        cells.push(` ${fixedInner} `);
      }
    }
    while (cells.length < vis) {
      cells.push(" ".repeat(cellW));
    }
    const leftArrow = hasLeft ? "<" : " ";
    const rightArrow = hasRight ? ">" : " ";
    return `${leftArrow} ${cells.join(" ")} ${rightArrow}`;
  }
  function findWindowLocation(winHash) {
    if (!winHash) return null;
    const target = Number(winHash);
    for (const screenId of Object.keys(STATE.screens)) {
      const ss = STATE.screens[screenId];
      const spFrames = getLeafFrames(ss.scratchpad.root);
      for (const frame of spFrames) {
        const idx = frame.tabs.indexOf(target);
        if (idx !== -1) {
          return {
            type: "scratchpad",
            screenState: ss,
            frame,
            tabIndex: idx
          };
        }
      }
      for (const frame of getContainerFloatingFrames(ss.scratchpad)) {
        const idx = frame.tabs.indexOf(target);
        if (idx !== -1) {
          return {
            type: "floating_frame",
            screenState: ss,
            isScratchpad: true,
            workspace: null,
            frame,
            tabIndex: idx
          };
        }
      }
      for (const ws of ss.workspaces) {
        const frames = getLeafFrames(ws.root);
        for (const frame of frames) {
          const idx = frame.tabs.indexOf(target);
          if (idx !== -1) {
            return {
              type: "workspace",
              screenState: ss,
              workspace: ws,
              frame,
              tabIndex: idx
            };
          }
        }
        for (const frame of getContainerFloatingFrames(ws)) {
          const idx = frame.tabs.indexOf(target);
          if (idx !== -1) {
            return {
              type: "floating_frame",
              screenState: ss,
              isScratchpad: false,
              workspace: ws,
              frame,
              tabIndex: idx
            };
          }
        }
      }
    }
    if (STATE.floating.has(target)) {
      return { type: "floating" };
    }
    return null;
  }
  function detachHashFromFloatingFrames(container, h, screenId, isScratchpad, wsIndex, preserveFrameId) {
    if (!container || !Array.isArray(container.floatingFrames) || container.floatingFrames.length === 0) {
      return;
    }
    for (let fi = container.floatingFrames.length - 1; fi >= 0; fi--) {
      const frame = container.floatingFrames[fi];
      let idx = frame.tabs.indexOf(h);
      let removed = false;
      while (idx !== -1) {
        removed = true;
        if (STATE.windows[h]) {
          STATE.windows[h].lastPlacement = {
            screenId,
            isScratchpad,
            wsIndex,
            frameId: frame.id
          };
        }
        frame.tabs.splice(idx, 1);
        normalizeFrameTabsAndScroll(frame);
        idx = frame.tabs.indexOf(h);
      }
      if (removed && frame.tabs.length === 0 && frame.id !== preserveFrameId) {
        if (container.activeFloatingFrameId === frame.id) {
          container.activeFloatingFrameId = null;
        }
        container.floatingFrames.splice(fi, 1);
      }
    }
  }
  function detachWindowEverywhere(winHash, preserveFrameId) {
    const h = Number(winHash);
    const prevLoc = findWindowLocation(h);
    if (prevLoc) {
      dlog("route", () => {
        const m = STATE.windows[h];
        const where = prevLoc.type === "floating" ? "float" : prevLoc.type === "scratchpad" ? `sp/${prevLoc.frame.id}` : prevLoc.type === "floating_frame" ? `${prevLoc.isScratchpad ? "sp" : `ws${prevLoc.workspace?.index ?? "?"}`}/FF/${prevLoc.frame.id}` : `ws${prevLoc.workspace?.index ?? "?"}/${prevLoc.frame.id}`;
        return `DETACH-EVERYWHERE #${h} from=${where} ${m ? `${m.appName || "?"}:${(m.title || "?").slice(0, 24)}` : "?"}`;
      });
    }
    for (const screenId of Object.keys(STATE.screens)) {
      const ss = STATE.screens[screenId];
      for (const frame of getLeafFrames(ss.scratchpad.root)) {
        let idx = frame.tabs.indexOf(h);
        while (idx !== -1) {
          if (STATE.windows[h]) {
            STATE.windows[h].lastPlacement = {
              screenId: ss.screenId,
              isScratchpad: true,
              wsIndex: ss.activeWsIndex,
              frameId: frame.id
            };
          }
          frame.tabs.splice(idx, 1);
          normalizeFrameTabsAndScroll(frame);
          idx = frame.tabs.indexOf(h);
        }
      }
      detachHashFromFloatingFrames(ss.scratchpad, h, ss.screenId, true, ss.activeWsIndex, preserveFrameId);
      for (const ws of ss.workspaces) {
        for (const frame of getLeafFrames(ws.root)) {
          let idx = frame.tabs.indexOf(h);
          while (idx !== -1) {
            if (STATE.windows[h]) {
              STATE.windows[h].lastPlacement = {
                screenId: ss.screenId,
                isScratchpad: false,
                wsIndex: ws.index,
                frameId: frame.id
              };
            }
            frame.tabs.splice(idx, 1);
            normalizeFrameTabsAndScroll(frame);
            idx = frame.tabs.indexOf(h);
          }
        }
        detachHashFromFloatingFrames(ws, h, ss.screenId, false, ws.index, preserveFrameId);
      }
    }
    STATE.floating.delete(h);
    STATE.tagged.delete(h);
  }
  function syncNativeTabsInFrames(frames) {
    const checkedPids = /* @__PURE__ */ new Set();
    for (const frame of frames) {
      const activeHash = frame.tabs.length > 0 ? frame.tabs[Math.min(frame.activeTab, frame.tabs.length - 1)] : null;
      const activePid = activeHash && STATE.windows[activeHash] ? STATE.windows[activeHash].pid : null;
      for (let i = 0; i < frame.tabs.length; i++) {
        const h = frame.tabs[i];
        const meta = STATE.windows[h];
        if (!meta || !meta.win || !meta.pid) continue;
        if (checkedPids.has(meta.pid)) continue;
        checkedPids.add(meta.pid);
        try {
          const app = meta.win.app();
          if (!app || !appUsesNativeMacOSTabs(app)) continue;
          const mw = app.mainWindow();
          if (!mw) continue;
          const curRect = meta.win.frame();
          const mwRect = mw.frame();
          if (!curRect || !mwRect || !rectAlmostEqual(curRect, mwRect, 12)) continue;
          const mwHash = findExistingRegisteredHash(mw);
          if (mwHash && mwHash !== h && frame.tabs.includes(mwHash)) {
            if (activePid && meta.pid === activePid) {
              const mwIdx = frame.tabs.indexOf(mwHash);
              if (frame.activeTab !== mwIdx) {
                frame.activeTab = mwIdx;
                normalizeFrameTabsAndScroll(frame);
              }
            }
          } else if ((!mwHash || mwHash === h) && !mw.isEqual(meta.win)) {
            meta.win = mw;
            meta.rawTitle = (mw.title() || "").trim();
            meta.title = safeWindowTitle(mw);
          }
        } catch (e) {
        }
      }
    }
  }
  function syncActiveTabFromFocusedWindow() {
    try {
      const fw = Window.focused();
      if (!fw) return;
      const h = findExistingRegisteredHash(fw);
      if (h) {
        const loc = findWindowLocation(h);
        if (loc && loc.type === "floating") {
          recordWindowFocus(h);
          return;
        }
        if (loc) {
          if (loc.type === "scratchpad") {
            if (loc.screenState.scratchpad.visible) {
              loc.screenState.scratchpad.activeFrameId = loc.frame.id;
              loc.screenState.scratchpad.activeFloatingFrameId = null;
              loc.frame.activeTab = loc.tabIndex;
              normalizeFrameTabsAndScroll(loc.frame);
              recordWindowFocus(h);
            }
          } else if (loc.type === "floating_frame") {
            if (loc.isScratchpad ? loc.screenState.scratchpad.visible : loc.workspace && getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index)) {
              if (loc.isScratchpad) {
                loc.screenState.scratchpad.activeFloatingFrameId = loc.frame.id;
              } else if (loc.workspace) {
                loc.workspace.activeFloatingFrameId = loc.frame.id;
              }
              loc.frame.activeTab = loc.tabIndex;
              normalizeFrameTabsAndScroll(loc.frame);
              recordWindowFocus(h);
            }
          } else if (getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index)) {
            loc.workspace.activeFrameId = loc.frame.id;
            loc.workspace.activeFloatingFrameId = null;
            loc.frame.activeTab = loc.tabIndex;
            normalizeFrameTabsAndScroll(loc.frame);
            recordWindowFocus(h);
          }
          return;
        }
      }
      const app = fw.app();
      const pid = app ? app.processIdentifier() : null;
      const fwRect = fw.frame();
      if (!pid || !fwRect) return;
      for (const hStr of Object.keys(STATE.windows)) {
        const existingHash = Number(hStr);
        const meta = STATE.windows[existingHash];
        if (!meta || !meta.win || meta.pid !== pid) continue;
        try {
          if (rectAlmostEqual(fwRect, meta.win.frame(), 12)) {
            meta.win = fw;
            meta.rawTitle = (fw.title() || "").trim();
            meta.title = safeWindowTitle(fw);
            const loc = findWindowLocation(existingHash);
            if (loc && loc.type === "scratchpad" && loc.screenState.scratchpad.visible) {
              loc.screenState.scratchpad.activeFrameId = loc.frame.id;
              loc.screenState.scratchpad.activeFloatingFrameId = null;
              loc.frame.activeTab = loc.tabIndex;
              normalizeFrameTabsAndScroll(loc.frame);
            } else if (loc && loc.type === "floating_frame" && (loc.isScratchpad ? loc.screenState.scratchpad.visible : loc.workspace && getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index))) {
              if (loc.isScratchpad) {
                loc.screenState.scratchpad.activeFloatingFrameId = loc.frame.id;
              } else if (loc.workspace) {
                loc.workspace.activeFloatingFrameId = loc.frame.id;
              }
              loc.frame.activeTab = loc.tabIndex;
              normalizeFrameTabsAndScroll(loc.frame);
            } else if (loc && loc.type === "workspace" && getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index)) {
              loc.workspace.activeFrameId = loc.frame.id;
              loc.workspace.activeFloatingFrameId = null;
              loc.frame.activeTab = loc.tabIndex;
              normalizeFrameTabsAndScroll(loc.frame);
            }
            return;
          }
        } catch (e) {
        }
      }
    } catch (e) {
    }
  }
  function ensureFloatingClientPseudotileDefault(win, h, frame, initRect) {
    if (!STATE.fakeNotionWM) return;
    STATE.pseudotiled.add(h);
    const meta = STATE.windows[h];
    if (!meta) return;
    if (initRect && initRect.width >= 100 && initRect.height >= 60) {
      meta.pseudoFloatRect = { ...initRect };
      return;
    }
    if (meta.pseudoFloatRect && meta.pseudoFloatRect.width >= 100 && meta.pseudoFloatRect.height >= 60) {
      return;
    }
    if (win && !STATE.parked.has(h)) {
      try {
        const live = win.frame();
        if (live && live.width >= 100 && live.height >= 60) {
          meta.pseudoFloatRect = { ...live };
          return;
        }
      } catch (e) {
      }
    }
    if (meta.floatRect && meta.floatRect.width >= 100 && meta.floatRect.height >= 60) {
      meta.pseudoFloatRect = { ...meta.floatRect };
    } else if (frame.floatRect && frame.floatRect.width >= 100 && frame.floatRect.height >= 60) {
      meta.pseudoFloatRect = { ...frame.floatRect };
    }
  }
  function attachWindowToFrame(win, frame) {
    if (!win || !frame) return null;
    const h = registerWindow(win);
    if (!h) return null;
    let capturedPreAttachRect = null;
    if (frame.isFloating && !STATE.parked.has(h)) {
      try {
        const live = win.frame();
        if (live && live.width >= 100 && live.height >= 60) {
          capturedPreAttachRect = { ...live };
        }
      } catch (e) {
      }
    }
    detachWindowEverywhere(h, frame.id);
    frame.tabs.push(h);
    frame.activeTab = frame.tabs.length - 1;
    frame.pseudoCycle = null;
    normalizeFrameTabsAndScroll(frame);
    if (frame.isFloating) {
      STATE.floating.add(h);
      const attachedLoc = findWindowLocation(h);
      if (attachedLoc && attachedLoc.type === "floating_frame" && STATE.windows[h]) {
        STATE.windows[h].lastPlacement = {
          screenId: attachedLoc.screenState.screenId,
          isScratchpad: attachedLoc.isScratchpad,
          wsIndex: attachedLoc.workspace ? attachedLoc.workspace.index : attachedLoc.screenState.activeWsIndex,
          frameId: frame.id
        };
        ensureFloatingClientPseudotileDefault(win, h, frame, capturedPreAttachRect);
        if (frame.floatRect) {
          STATE.windows[h].floatRect = { ...frame.floatRect };
        }
      } else {
        ensureFloatingClientPseudotileDefault(win, h, frame, capturedPreAttachRect);
      }
    } else {
      STATE.floating.delete(h);
      STATE.pseudotiled.delete(h);
      if (STATE.windows[h]) {
        STATE.windows[h].returnPlacement = null;
        STATE.windows[h].pseudoFloatRect = null;
      }
    }
    if (STATE.windows[h]) {
      STATE.windows[h].lastAppliedRect = null;
    }
    if (STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === frame.id) {
      STATE.armedEmptyFrame = null;
    }
    return h;
  }
  function computeReducedFloatRect(sourceRect) {
    const floatW = Math.max(160, Math.round(sourceRect.width * 0.9));
    const floatH = Math.max(120, Math.round(sourceRect.height * 0.9));
    const headerPad = Math.max(24, Math.round((sourceRect.height - floatH) / 2));
    const floatX = Math.round(sourceRect.x + (sourceRect.width - floatW) / 2);
    const floatY = Math.round(
      Math.min(sourceRect.y + sourceRect.height - floatH, sourceRect.y + headerPad)
    );
    return { x: floatX, y: floatY, width: floatW, height: floatH };
  }
  function resolveFloatingContainerDefaultRect(win, h, bounds, containerFloatCount, preferredRect) {
    if (preferredRect && preferredRect.width >= 100 && preferredRect.height >= 60) {
      return { ...preferredRect };
    }
    const meta = STATE.windows[h];
    if (meta?.pseudoFloatRect && meta.pseudoFloatRect.width >= 100 && meta.pseudoFloatRect.height >= 60) {
      return { ...meta.pseudoFloatRect };
    }
    if (meta?.floatRect && meta.floatRect.width >= 100 && meta.floatRect.height >= 60) {
      return { ...meta.floatRect };
    }
    if (win && !STATE.parked.has(h)) {
      try {
        const live = win.frame();
        if (live && live.width >= 80 && live.height >= 60) {
          if (STATE.floatPlacement === "client") {
            return {
              x: Math.round(live.x),
              y: Math.round(live.y),
              width: Math.round(live.width),
              height: Math.round(live.height)
            };
          }
          if (live.width >= bounds.width * 0.92 || live.height >= bounds.height * 0.92) {
            return computeReducedFloatRect(live);
          }
          const headerPad = 26;
          const y = Math.max(bounds.y + headerPad, Math.min(bounds.y + bounds.height - live.height, live.y));
          const x = Math.max(bounds.x, Math.min(bounds.x + bounds.width - live.width, live.x));
          return {
            x: Math.round(x),
            y: Math.round(y),
            width: Math.round(live.width),
            height: Math.round(live.height)
          };
        }
      } catch (e) {
      }
    }
    if (STATE.floatPlacement === "client" && meta?.initialRect && meta.initialRect.width >= 80 && meta.initialRect.height >= 60) {
      return { ...meta.initialRect };
    }
    const off = containerFloatCount % 6 * 28;
    const w = Math.max(240, Math.round(bounds.width * 0.64));
    const hPx = Math.max(180, Math.round(bounds.height * 0.68));
    return {
      x: Math.round(bounds.x + Math.max(8, (bounds.width - w) / 2) + off),
      y: Math.round(bounds.y + Math.max(26, (bounds.height - hPx) / 2) + off),
      width: Math.min(w, Math.max(160, bounds.width - 16)),
      height: Math.min(hPx, Math.max(120, bounds.height - 32))
    };
  }
  function attachWindowToTargetContainer(win, container, bounds, options) {
    if (!win || !container) return null;
    const h = registerWindow(win);
    if (!h) return null;
    const opts = options || {};
    if (STATE.fakeNotionWM && container.floating && !opts.forceTiled) {
      const ffList = ensureContainerFloatingFrames(container);
      const floatRect = resolveFloatingContainerDefaultRect(win, h, bounds, ffList.length, opts.preferredRect);
      const ff = createFloatingFrameNode(floatRect);
      ffList.push(ff);
      attachWindowToFrame(win, ff);
      if (STATE.windows[h] && STATE.pseudotiled.has(h)) {
        STATE.windows[h].pseudoFloatRect = { ...floatRect };
      }
      if (opts.focusWindow !== false) {
        container.activeFloatingFrameId = ff.id;
        recordWindowFocus(h);
      }
      return ff;
    }
    const dest = opts.targetTiledFrame || findFrameById(container.root, container.activeFrameId) || getLeafFrames(container.root)[0];
    if (!dest) return null;
    attachWindowToFrame(win, dest);
    container.activeFrameId = dest.id;
    container.activeFloatingFrameId = null;
    return dest;
  }
  function convertFloatingContainerTabsToFrames(container, bounds) {
    if (!STATE.fakeNotionWM || !container.floating) return 0;
    let moved = 0;
    const ffList = ensureContainerFloatingFrames(container);
    for (const f of getLeafFrames(container.root)) {
      const hashes = [...f.tabs];
      for (const h of hashes) {
        const meta = STATE.windows[h];
        if (!meta || !meta.win) continue;
        const rect = resolveFloatingContainerDefaultRect(meta.win, h, bounds, ffList.length);
        const ff = createFloatingFrameNode(rect);
        ffList.push(ff);
        attachWindowToFrame(meta.win, ff);
        moved++;
      }
      f.tabs = [];
      f.activeTab = 0;
      normalizeFrameTabsAndScroll(f);
    }
    return moved;
  }

  // src/debug.ts
  var DEBUG_TOPICS = ["route", "focus", "cycle", "float", "close", "layout"];
  var DEBUG_LOG_PATH = "/tmp/phoenix-hlwm-debug.log";
  var MEM_CAP = 400;
  var FLUSH_DEBOUNCE_S = 0.4;
  var MAX_CHUNK_CHARS = 6e4;
  var MAX_FILE_BYTES = 2e6;
  var memLines = [];
  var pendingChunk = "";
  var flushScheduled = false;
  var sessionHeaderQueued = false;
  var tBoot = Date.now();
  function isValidDebugTopic(t) {
    return DEBUG_TOPICS.includes(t);
  }
  function stamp() {
    let mode = "H";
    try {
      mode = STATE.fakeNotionWM ? "F" : "H";
    } catch (e) {
    }
    return `+${((Date.now() - tBoot) / 1e3).toFixed(2)}s[${mode}]`;
  }
  function fmtWin(win) {
    if (!win) return "<null>";
    try {
      let app = "?";
      let title = "";
      let hash = 0;
      try {
        const a = win.app();
        if (a) app = a.name() || "?";
      } catch (e) {
      }
      try {
        title = (win.title() || "").trim().slice(0, 40);
      } catch (e) {
      }
      try {
        hash = Number(win.hash()) || 0;
      } catch (e) {
      }
      return `${app}:${title || "<untitled>"}#${hash} ${fmtRect(liveRect(win))}`;
    } catch (e) {
      return "<err>";
    }
  }
  function liveRect(win) {
    try {
      return win.frame() || null;
    } catch (e) {
      return null;
    }
  }
  function fmtRect(r) {
    if (!r) return "<no-rect>";
    try {
      return `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`;
    } catch (e) {
      return "<bad-rect>";
    }
  }
  function fmtCtx(ctx) {
    if (!ctx) return "ctx?";
    try {
      if (ctx.isScratchpad) return "sp";
      const ws = ctx.workspace;
      return ws ? `ws${ws.index}` : "ws?";
    } catch (e) {
      return "ctx?";
    }
  }
  function writeLine(line) {
    memLines.push(line);
    if (memLines.length > MEM_CAP) memLines.splice(0, memLines.length - MEM_CAP);
    if (isWindows()) return;
    pendingChunk += line + "\n";
    scheduleFlush();
  }
  function dlog(topic, msg) {
    let on = false;
    try {
      on = STATE.debugTopics.has(topic);
    } catch (e) {
      return;
    }
    if (!on) return;
    try {
      writeLine(`${stamp()} [${topic}] ${msg()}`);
    } catch (e) {
    }
  }
  function dlogForce(topic, msg) {
    try {
      writeLine(`${stamp()} [${topic}] ${msg()}`);
    } catch (e) {
    }
  }
  function scheduleFlush() {
    if (flushScheduled) return;
    flushScheduled = true;
    try {
      Timer.after(FLUSH_DEBOUNCE_S, () => {
        flushScheduled = false;
        flushDebugLog();
      });
    } catch (e) {
      flushScheduled = false;
    }
  }
  function shellExe() {
    return isLinux() ? "/bin/sh" : "/bin/zsh";
  }
  function flushDebugLog() {
    if (isWindows()) return;
    if (!pendingChunk) return;
    let chunk = pendingChunk;
    pendingChunk = "";
    if (chunk.length > MAX_CHUNK_CHARS) {
      pendingChunk = chunk.slice(MAX_CHUNK_CHARS) + pendingChunk;
      chunk = chunk.slice(0, MAX_CHUNK_CHARS);
      scheduleFlush();
    }
    if (!sessionHeaderQueued) {
      sessionHeaderQueued = true;
      const mode = STATE.fakeNotionWM ? "fakeNotionWM" : "herbstluftwm";
      chunk = `
===== session ${mode} ${(/* @__PURE__ */ new Date()).toString()} build=${"2026-12-28 17:45"} =====
` + chunk;
    }
    const script = [
      'p="$1"; d="$2"',
      '[ -e "$p" ] || : > "$p"',
      `if [ "$(wc -c < "$p" 2>/dev/null || echo 0)" -gt ${MAX_FILE_BYTES} ]; then mv -f "$p" "$p.prev"; : > "$p"; fi`,
      `printf '%s' "$d" >> "$p"`
    ].join("; ");
    try {
      Task.run(shellExe(), ["-c", script, "_", DEBUG_LOG_PATH, chunk], void 0);
    } catch (e) {
    }
  }
  function clearDebugLog() {
    memLines.length = 0;
    pendingChunk = "";
    if (isWindows()) return;
    try {
      Task.run(shellExe(), ["-c", ': > "$1"', "_", DEBUG_LOG_PATH], void 0);
    } catch (e) {
    }
  }
  function debugTopicsStatus() {
    const parts = [];
    try {
      for (const t of DEBUG_TOPICS) {
        parts.push(`${t}=${STATE.debugTopics.has(t) ? "ON" : "off"}`);
      }
    } catch (e) {
    }
    return parts.join(" ");
  }
  function buildDebugReport() {
    const head = STATE.startupDebugLog || "(No startup debug log captured yet)";
    const fileNote = isWindows() ? "(file logging N/A on Windows)" : DEBUG_LOG_PATH;
    const lines = [
      head,
      "",
      `─── Debug topics: ${debugTopicsStatus()} │ log: ${fileNote} ───`,
      ...memLines
    ];
    if (memLines.length === 0) {
      lines.push("(trace empty — enable topics with: debug on route focus cycle float close)");
    }
    return lines.join("\n");
  }
  function applyDebugCommand(rawArgs) {
    const usage = "Usage: debug on|off [topic ...] | status | clear | flush | audit (topics: route focus cycle float close layout all)";
    const parts = (rawArgs || "").split(/\s+/).filter(Boolean);
    if (parts.length === 0) return { ok: false, message: usage };
    const verb = parts[0].toLowerCase();
    const rest = parts.slice(1).map((t) => t.toLowerCase());
    if (verb === "status") {
      return { ok: true, message: `Debug ${debugTopicsStatus()} │ log ${isWindows() ? "memory-only" : DEBUG_LOG_PATH}` };
    }
    if (verb === "clear") {
      clearDebugLog();
      return { ok: true, message: "Debug trace cleared (memory + log file)" };
    }
    if (verb === "flush") {
      flushDebugLog();
      return { ok: true, message: `Debug log flushed to ${DEBUG_LOG_PATH}` };
    }
    if (verb === "audit") {
      let res = { lines: [], osCount: 0, managedCount: 0, orphanCount: 0 };
      try {
        res = auditManagedWindows();
      } catch (e) {
      }
      dlogForce("audit", () => `=== AUDIT os=${res.osCount} managed=${res.managedCount} orphans=${res.orphanCount} ===`);
      for (const ln of res.lines) dlogForce("audit", () => ln);
      dlogForce("audit", () => "=== END AUDIT ===");
      flushDebugLog();
      return {
        ok: true,
        message: `Audit: ${res.osCount} os-windows, ${res.managedCount} managed, ${res.orphanCount} ORPHANS (see debug/log)`
      };
    }
    if (verb === "on" || verb === "off") {
      const enable = verb === "on";
      let topics = rest.length === 0 ? [...DEBUG_TOPICS] : rest;
      if (topics.includes("all")) topics = [...DEBUG_TOPICS];
      for (const t of topics) {
        if (!isValidDebugTopic(t)) return { ok: false, message: `Unknown topic "${t}". ${usage}` };
      }
      try {
        for (const t of topics) {
          if (enable) STATE.debugTopics.add(t);
          else STATE.debugTopics.delete(t);
        }
        saveUserPrefs();
      } catch (e) {
      }
      if (enable) {
        for (const t of topics) {
          dlog(t, () => `debug topic enabled (persisted; file ${isWindows() ? "N/A" : DEBUG_LOG_PATH})`);
        }
      }
      return { ok: true, message: `Debug ${verb.toUpperCase()}: ${topics.join(", ")}` };
    }
    return { ok: false, message: usage };
  }

  // src/urgent.ts
  var lastUrgentToastAt = 0;
  var urgentAutoJumpHandler = null;
  function registerUrgentAutoJumpHandler(handler) {
    urgentAutoJumpHandler = handler;
  }
  function isWindowCurrentlyFocusedInView(winHash) {
    const h = Number(winHash);
    const meta = STATE.windows[h];
    if (!meta || !meta.win || STATE.parked.has(h)) return false;
    try {
      const fw = Window.focused();
      if (fw && Number(fw.hash()) === h) return true;
    } catch (e) {
    }
    const loc = findWindowLocation(h);
    if (!loc) return false;
    if (loc.type === "floating") {
      const lp = meta.lastPlacement;
      if (!lp) return false;
      const ss2 = STATE.screens[lp.screenId];
      if (!ss2) return false;
      if (lp.isScratchpad) return Boolean(ss2.scratchpad.visible);
      return getVisibleWorkspaceIndices(ss2).has(lp.wsIndex);
    }
    if (loc.type === "scratchpad") {
      const sp = loc.screenState.scratchpad;
      if (!sp.visible || !sp.focused) return false;
      if (loc.frame.id !== sp.activeFrameId) return false;
      return loc.frame.tabs[loc.frame.activeTab] === h;
    }
    if (loc.type === "floating_frame") {
      if (loc.frame.tabs[loc.frame.activeTab] !== h) return false;
      if (loc.isScratchpad) return Boolean(loc.screenState.scratchpad.visible);
      return loc.workspace ? getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index) : false;
    }
    const ss = loc.screenState;
    if (!getVisibleWorkspaceIndices(ss).has(loc.workspace.index)) {
      return false;
    }
    const algo = loc.frame.layout || "vertical";
    if (algo === "max" && loc.frame.tabs[loc.frame.activeTab] !== h) {
      return false;
    }
    const focusedVm = getFocusedVirtualMonitor(ss);
    const spFocused = Boolean(ss.scratchpad.visible && ss.scratchpad.focused);
    if (spFocused) return false;
    if (focusedVm) {
      return focusedVm.wsIndex === loc.workspace.index && loc.frame.id === loc.workspace.activeFrameId;
    }
    return loc.workspace.index === ss.activeWsIndex && loc.frame.id === loc.workspace.activeFrameId;
  }
  function clearWindowUrgent(winHash, skipHudRefresh) {
    if (!winHash) return false;
    const h = Number(winHash);
    if (!STATE.urgent.delete(h)) return false;
    if (!skipHudRefresh) {
      renderPersistentHUD();
      renderFrameTabBars();
    }
    return true;
  }
  function pruneStaleUrgentWindows() {
    for (const h of Array.from(STATE.urgent.keys())) {
      const meta = STATE.windows[h];
      const inMinimized = STATE.minimized.some((m) => m.hash === h);
      if (!meta || !meta.win || !findWindowLocation(h) && !inMinimized) {
        STATE.urgent.delete(h);
      }
    }
  }
  function markWindowUrgent(winHash, reason, options) {
    if (!winHash || STATE.wmPaused) return false;
    const h = Number(winHash);
    const meta = STATE.windows[h];
    if (!meta || !meta.win) return false;
    if (isWindowCurrentlyFocusedInView(h)) return false;
    if (STATE.demandAutoJump.has(reason) && urgentAutoJumpHandler) {
      STATE.urgent.delete(h);
      urgentAutoJumpHandler(h, reason);
      return true;
    }
    const isNew = !STATE.urgent.has(h);
    const t = nowMs();
    STATE.urgent.set(h, { hash: h, reason, at: t });
    dlog("focus", () => `URGENT #${h} reason=${reason} ${meta.appName || "?"}:${meta.title || "?"}`);
    const loc = findWindowLocation(h);
    const scr = (loc && loc.type !== "floating" ? Screen.all().find((s) => s.identifier() === loc.screenState.screenId) : null) || void 0;
    renderPersistentHUD(scr);
    renderFrameTabBars(scr);
    if (isNew && reason !== "activate" && !options?.silent && t - lastUrgentToastAt > 400) {
      lastUrgentToastAt = t;
      const locLabel = loc && loc.type === "workspace" ? loc.workspace.name : loc && loc.type === "scratchpad" ? "Scratchpad" : "Float";
      const keyHint = STATE.fakeNotionWM ? "META+O" : "META+I";
      const reasonTag = reason === "spawn" ? "Spawn" : "Title";
      notifyToast(`! [${reasonTag}] ${getWindowShortName(h).slice(0, 22)} (${locLabel}) · ${keyHint}`, 1.3);
    }
    return isNew;
  }
  function collectLocatedWindowHashes() {
    const located = new Set(STATE.floating);
    for (const sid of Object.keys(STATE.screens)) {
      const ss = STATE.screens[sid];
      for (const f of getLeafFrames(ss.scratchpad.root)) {
        for (const h of f.tabs) located.add(h);
      }
      for (const ff of getContainerFloatingFrames(ss.scratchpad)) {
        for (const h of ff.tabs) located.add(h);
      }
      for (const ws of ss.workspaces) {
        for (const f of getLeafFrames(ws.root)) {
          for (const h of f.tabs) located.add(h);
        }
        for (const ff of getContainerFloatingFrames(ws)) {
          for (const h of ff.tabs) located.add(h);
        }
      }
    }
    return located;
  }
  function pollHiddenWindowTitles() {
    if (STATE.wmPaused || STATE.isApplyingLayout || STATE.helpOpen || STATE.promptModal) return;
    const now = nowMs();
    const locatedHashes = collectLocatedWindowHashes();
    for (const key of Object.keys(STATE.windows)) {
      const h = Number(key);
      const meta = STATE.windows[h];
      if (!meta || !meta.win) continue;
      if (!locatedHashes.has(h)) continue;
      let rawTitle = "";
      try {
        rawTitle = (meta.win.title() || "").trim();
      } catch (e) {
        continue;
      }
      if (!rawTitle) continue;
      const curTitle = rawTitle;
      if (curTitle === "Window") continue;
      meta.titleRefreshedAt = now;
      const prev = meta.lastObservedTitle;
      if (prev === void 0) {
        meta.lastObservedTitle = curTitle;
        continue;
      }
      if (curTitle === prev) continue;
      meta.lastObservedTitle = curTitle;
      meta.title = curTitle;
      meta.rawTitle = rawTitle;
      if (meta.registeredAt && now - meta.registeredAt < 2500) continue;
      if (isWindowCurrentlyFocusedInView(h)) continue;
      markWindowUrgent(h, "title");
    }
  }

  // src/virtualMonitors.ts
  var PHYSICAL_MONITOR_NODE_ID = "physical";
  function createMonitorLeaf(monitorId) {
    return {
      id: monitorId,
      type: "frame",
      tabs: [],
      activeTab: 0,
      tabScrollOffset: 0,
      maxH: false,
      maxV: false,
      layout: "max"
    };
  }
  function replaceNodeInTree(node, targetId, replacement) {
    if (node.id === targetId) return replacement;
    if (node.type === "frame") return node;
    return {
      ...node,
      first: replaceNodeInTree(node.first, targetId, replacement),
      second: replaceNodeInTree(node.second, targetId, replacement)
    };
  }
  function removeLeafIdFromTree(node, targetId) {
    if (!node) return null;
    if (node.type === "frame") {
      return node.id === targetId ? null : node;
    }
    const left = removeLeafIdFromTree(node.first, targetId);
    const right = removeLeafIdFromTree(node.second, targetId);
    if (!left && !right) return null;
    if (!left) return right;
    if (!right) return left;
    return { ...node, first: left, second: right };
  }
  function getActiveMonitorNodeId(ss) {
    const vm = getFocusedVirtualMonitor(ss);
    return vm ? vm.id : PHYSICAL_MONITOR_NODE_ID;
  }
  function syncMonitorBoxesFromTree(ss) {
    if (!ss.monitorTree) return;
    const existingVmIds = new Set(ss.virtualMonitors.map((v) => v.id));
    let tree = ss.monitorTree;
    for (const leaf of getLeafFrames(tree)) {
      if (leaf.id !== PHYSICAL_MONITOR_NODE_ID && !existingVmIds.has(leaf.id)) {
        tree = removeLeafIdFromTree(tree, leaf.id);
      }
    }
    if (!tree || tree.type === "frame" && tree.id === PHYSICAL_MONITOR_NODE_ID) {
      ss.monitorTree = null;
      ss.physicalBox = null;
      return;
    }
    ss.monitorTree = tree;
    const unitBounds = { x: 0, y: 0, width: 1e3, height: 1e3 };
    const rects = computeFrameRects(tree, unitBounds, 0);
    const physRect = rects[PHYSICAL_MONITOR_NODE_ID];
    if (physRect) {
      ss.physicalBox = {
        x: physRect.x / 1e3,
        y: physRect.y / 1e3,
        w: physRect.width / 1e3,
        h: physRect.height / 1e3
      };
    }
    for (const vm of ss.virtualMonitors) {
      const r = rects[vm.id];
      if (r) {
        vm.box = {
          x: r.x / 1e3,
          y: r.y / 1e3,
          w: r.width / 1e3,
          h: r.height / 1e3
        };
      }
    }
  }
  function clampBox(box) {
    const w = Math.min(1, Math.max(0.2, box.w));
    const h = Math.min(1, Math.max(0.2, box.h));
    const x = Math.min(1 - w, Math.max(0, box.x));
    const y = Math.min(1 - h, Math.max(0, box.y));
    return { x, y, w, h };
  }
  function invalidateAllWindowRects(ss) {
    for (const ws of ss.workspaces) {
      for (const f of getLeafFrames(ws.root)) {
        for (const h of f.tabs) {
          if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
        }
      }
    }
  }
  function findFirstFreeWorkspaceIndex(ss, excludeWsIndex) {
    const visible = getVisibleWorkspaceIndices(ss);
    if (excludeWsIndex !== void 0) visible.add(excludeWsIndex);
    if (ss.prevWsIndex !== null && !visible.has(ss.prevWsIndex)) {
      return ss.prevWsIndex;
    }
    for (let i = 0; i < ss.workspaces.length; i++) {
      if (!visible.has(i)) return i;
    }
    return null;
  }
  function nextDefaultVmBox(count) {
    const off = count * 0.04 % 0.16;
    return clampBox({ x: 0.12 + off, y: 0.12 + off, w: 0.68, h: 0.72 });
  }
  function cleanupPhysicalBoxIfNoVisibleVMs(ss) {
    if (ss.virtualMonitors.length === 0) {
      ss.physicalBox = null;
      ss.monitorTree = null;
      ss.activeVirtualMonitorId = null;
      return;
    }
    const hasVisible = ss.virtualMonitors.some((v) => v.visible);
    if (!hasVisible) {
      ss.activeVirtualMonitorId = null;
    }
    if (ss.monitorTree) {
      syncMonitorBoxesFromTree(ss);
    }
  }
  function createVirtualMonitor(requestedWsIndex, customName) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return null;
    const visible = getVisibleWorkspaceIndices(ss);
    let wsIndex = requestedWsIndex !== void 0 && requestedWsIndex >= 0 && requestedWsIndex < ss.workspaces.length ? requestedWsIndex : null;
    if (wsIndex !== null && visible.has(wsIndex)) {
      notifyToast(`Workspace ${ss.workspaces[wsIndex].name} is already visible (no mirroring)`, 1.6);
      return null;
    }
    if (wsIndex === null) {
      wsIndex = findFirstFreeWorkspaceIndex(ss);
    }
    if (wsIndex === null) {
      notifyToast("All workspaces are already visible on monitors", 1.6);
      return null;
    }
    const num = ss.virtualMonitors.length + 1;
    const id = nextNodeId("VM");
    const vm = {
      id,
      name: customName && customName.trim() || `VM${num}`,
      wsIndex,
      visible: true,
      box: nextDefaultVmBox(ss.virtualMonitors.length)
    };
    ss.virtualMonitors.push(vm);
    ss.activeVirtualMonitorId = vm.id;
    ss.lastVirtualMonitorId = vm.id;
    ss.scratchpad.focused = false;
    invalidateAllWindowRects(ss);
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Created ${vm.name} → ${ss.workspaces[vm.wsIndex].name}`, 1.3);
    return vm;
  }
  function virtualizeOrDockCurrentWorkspace() {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    const focusedVm = getFocusedVirtualMonitor(ss);
    if (focusedVm) {
      const dockedWs = focusedVm.wsIndex;
      const vmName = focusedVm.name;
      ss.virtualMonitors = ss.virtualMonitors.filter((v) => v.id !== focusedVm.id);
      if (ss.lastVirtualMonitorId === focusedVm.id) {
        ss.lastVirtualMonitorId = ss.virtualMonitors[0] ? ss.virtualMonitors[0].id : null;
      }
      ss.activeVirtualMonitorId = null;
      ss.prevWsIndex = ss.activeWsIndex;
      ss.activeWsIndex = dockedWs;
      ss.scratchpad.focused = false;
      cleanupPhysicalBoxIfNoVisibleVMs(ss);
      invalidateAllWindowRects(ss);
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast(`Docked ${vmName} (${ss.workspaces[dockedWs].name}) back to physical monitor`, 1.4);
      return;
    }
    const currentWs = ss.activeWsIndex;
    const freeWsForPhysical = findFirstFreeWorkspaceIndex(ss, currentWs);
    if (freeWsForPhysical === null) {
      notifyToast("No free workspace available to leave on physical monitor", 1.6);
      return;
    }
    const num = ss.virtualMonitors.length + 1;
    const vm = {
      id: nextNodeId("VM"),
      name: `VM${num}`,
      wsIndex: currentWs,
      visible: true,
      box: nextDefaultVmBox(ss.virtualMonitors.length)
    };
    ss.virtualMonitors.push(vm);
    ss.prevWsIndex = currentWs;
    ss.activeWsIndex = freeWsForPhysical;
    ss.activeVirtualMonitorId = vm.id;
    ss.lastVirtualMonitorId = vm.id;
    ss.scratchpad.focused = false;
    invalidateAllWindowRects(ss);
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(
      `Virtualized ${ss.workspaces[currentWs].name} → ${vm.name} (physical: ${ss.workspaces[freeWsForPhysical].name})`,
      1.6
    );
  }
  function findVirtualMonitorByQuery(ss, query) {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    if (/^\d+$/.test(q)) {
      const idx = parseInt(q, 10) - 1;
      if (idx >= 0 && idx < ss.virtualMonitors.length) {
        return ss.virtualMonitors[idx];
      }
    }
    return ss.virtualMonitors.find((v) => v.name.toLowerCase() === q || v.id.toLowerCase() === q) || ss.virtualMonitors.find((v) => v.name.toLowerCase().startsWith(q)) || ss.virtualMonitors.find((v) => v.name.toLowerCase().includes(q)) || ss.virtualMonitors.find((v) => ss.workspaces[v.wsIndex]?.name.toLowerCase().includes(q)) || null;
  }
  function focusVirtualMonitor(vm, scr) {
    const targetScr = scr || currentScreen();
    const ss = getScreenState(targetScr);
    if (!targetScr || !ss) return;
    if (!vm.visible) {
      const visible = getVisibleWorkspaceIndices(ss);
      if (visible.has(vm.wsIndex)) {
        const free = findFirstFreeWorkspaceIndex(ss);
        if (free === null) {
          notifyToast(`Cannot show ${vm.name}: ${ss.workspaces[vm.wsIndex].name} already in view`, 1.5);
          return;
        }
        vm.wsIndex = free;
      }
      vm.visible = true;
    }
    ss.activeVirtualMonitorId = vm.id;
    ss.lastVirtualMonitorId = vm.id;
    ss.scratchpad.focused = false;
    invalidateAllWindowRects(ss);
    syncVirtualMonitorKeybindings();
    applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  }
  function focusPhysicalMonitor(scr) {
    const targetScr = scr || currentScreen();
    const ss = getScreenState(targetScr);
    if (!targetScr || !ss) return;
    ss.activeVirtualMonitorId = null;
    ss.scratchpad.focused = false;
    applyLayout(targetScr, { forceResize: false, raiseAll: true, raiseActive: true, focusActive: true });
  }
  function toggleFocusBetweenPhysicalAndLastVM() {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    if (ss.virtualMonitors.length === 0) {
      notifyToast('No Virtual Monitors (press META+F8 and type "cr" to create one)', 1.5);
      return;
    }
    if (getFocusedVirtualMonitor(ss)) {
      focusPhysicalMonitor(scr);
      return;
    }
    const target = ss.virtualMonitors.find((v) => v.id === ss.lastVirtualMonitorId) || ss.virtualMonitors.find((v) => v.visible) || ss.virtualMonitors[0];
    if (target) {
      focusVirtualMonitor(target, scr);
    }
  }
  function hideVirtualMonitor(vm, scr) {
    const targetScr = scr || currentScreen();
    const ss = getScreenState(targetScr);
    if (!targetScr || !ss) return;
    vm.visible = false;
    if (ss.activeVirtualMonitorId === vm.id) {
      const otherVisible = ss.virtualMonitors.find(
        (v) => isVirtualMonitorActiveForCurrentWs(v, ss) && v.id !== vm.id
      );
      ss.activeVirtualMonitorId = otherVisible ? otherVisible.id : null;
    }
    invalidateAllWindowRects(ss);
    applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Hidden ${vm.name}`, 1.2);
  }
  function removeVirtualMonitor(vm, scr) {
    const targetScr = scr || currentScreen();
    const ss = getScreenState(targetScr);
    if (!targetScr || !ss) return;
    const name = vm.name;
    ss.virtualMonitors = ss.virtualMonitors.filter((v) => v.id !== vm.id);
    if (ss.activeVirtualMonitorId === vm.id) {
      const otherVisible = ss.virtualMonitors.find((v) => v.visible);
      ss.activeVirtualMonitorId = otherVisible ? otherVisible.id : null;
    }
    if (ss.lastVirtualMonitorId === vm.id) {
      ss.lastVirtualMonitorId = ss.virtualMonitors[0] ? ss.virtualMonitors[0].id : null;
    }
    syncVirtualMonitorKeybindings();
    cleanupPhysicalBoxIfNoVisibleVMs(ss);
    invalidateAllWindowRects(ss);
    syncVirtualMonitorKeybindings();
    applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Removed ${name}`, 1.2);
  }
  function renameVirtualMonitor(vm, newName, scr) {
    const targetScr = scr || currentScreen();
    const ss = getScreenState(targetScr);
    if (!targetScr || !ss) return;
    const idx = ss.virtualMonitors.indexOf(vm);
    const trimmed = newName.trim();
    vm.name = trimmed.length > 0 ? trimmed : `VM${idx + 1}`;
    applyLayout(targetScr, { forceResize: false, raiseActive: false, focusActive: false });
    notifyToast(`Renamed virtual monitor → ${vm.name}`, 1.2);
  }
  function setVirtualMonitorSize(vm, wPct, hPct) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    const w = Math.min(1, Math.max(0.2, wPct / 100));
    const h = hPct !== void 0 ? Math.min(1, Math.max(0.2, hPct / 100)) : vm.box.h;
    vm.box = clampBox({ x: vm.box.x, y: vm.box.y, w, h });
    invalidateAllWindowRects(ss);
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Resized ${vm.name} → ${Math.round(vm.box.w * 100)}×${Math.round(vm.box.h * 100)}%`, 1.2);
  }
  function setVirtualMonitorPosition(vm, xPct, yPct) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    const x = Math.min(0.8, Math.max(0, xPct / 100));
    const y = Math.min(0.8, Math.max(0, yPct / 100));
    vm.box = clampBox({ x, y, w: vm.box.w, h: vm.box.h });
    invalidateAllWindowRects(ss);
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Moved ${vm.name} → (${Math.round(vm.box.x * 100)}%, ${Math.round(vm.box.y * 100)}%)`, 1.2);
  }
  function snapFocusedVirtualMonitorBox(dir) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return false;
    const vm = getFocusedVirtualMonitor(ss);
    if (!vm) return false;
    const b = { ...vm.box };
    if (dir === "left") b.x = 0;
    else if (dir === "right") b.x = Math.max(0, 1 - b.w);
    else if (dir === "up") b.y = 0;
    else b.y = Math.max(0, 1 - b.h);
    vm.box = clampBox(b);
    invalidateAllWindowRects(ss);
    applyLayout(scr, { forceResize: true, focusActive: false });
    return true;
  }
  function resizeFocusedVirtualMonitorBox(dir, step = 0.05) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return false;
    const vm = getFocusedVirtualMonitor(ss);
    if (!vm) return false;
    const b = { ...vm.box };
    if (dir === "right") b.w = Math.min(1 - b.x, b.w + step);
    else if (dir === "left") b.w = Math.max(0.2, b.w - step);
    else if (dir === "down") b.h = Math.min(1 - b.y, b.h + step);
    else b.h = Math.max(0.2, b.h - step);
    vm.box = clampBox(b);
    invalidateAllWindowRects(ss);
    applyLayout(scr, { forceResize: true, focusActive: false });
    return true;
  }
  function togglePinVirtualMonitor(vm, forceState, scr) {
    const targetScr = scr || currentScreen();
    const ss = getScreenState(targetScr);
    if (!targetScr || !ss) return;
    vm.pinned = forceState !== void 0 ? forceState : !vm.pinned;
    applyLayout(targetScr, { forceResize: false, raiseActive: false, focusActive: false });
    const wsName = ss.workspaces[vm.wsIndex]?.name || `WS ${vm.wsIndex + 1}`;
    notifyToast(vm.pinned ? `📌 Pinned ${vm.name} (${wsName})` : `Unpinned ${vm.name}`, 1.2);
  }
  function bindVirtualMonitorToWorkspace(vm, boundWsIndex, scr) {
    const targetScr = scr || currentScreen();
    const ss = getScreenState(targetScr);
    if (!targetScr || !ss) return;
    if (boundWsIndex !== null) {
      if (boundWsIndex < 0 || boundWsIndex >= ss.workspaces.length) {
        notifyToast(`Workspace ${boundWsIndex + 1} does not exist`, 1.4);
        return;
      }
      if (boundWsIndex === vm.wsIndex) {
        notifyToast(`Cannot bind ${vm.name} to its own displayed workspace (${ss.workspaces[vm.wsIndex]?.name || `WS ${vm.wsIndex + 1}`})`, 1.6);
        return;
      }
      vm.boundWsIndex = boundWsIndex;
      if (ss.activeVirtualMonitorId === vm.id && ss.activeWsIndex !== boundWsIndex) {
        ss.activeVirtualMonitorId = null;
      }
      invalidateAllWindowRects(ss);
      applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      const hostName = ss.workspaces[boundWsIndex]?.name || `WS ${boundWsIndex + 1}`;
      notifyToast(`Bound ${vm.name} → ${hostName}`, 1.3);
    } else {
      vm.boundWsIndex = null;
      invalidateAllWindowRects(ss);
      applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast(`Unbound ${vm.name} (now Global)`, 1.2);
    }
  }
  function cycleVirtualMonitorsOnScreen(delta) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return false;
    const visibleVms = ss.virtualMonitors.filter((v) => isVirtualMonitorActiveForCurrentWs(v, ss));
    if (visibleVms.length === 0) return false;
    const ring = [null, ...visibleVms.map((v) => v.id)];
    const focusedVm = getFocusedVirtualMonitor(ss);
    const curId = focusedVm ? focusedVm.id : null;
    const curIdx = ring.indexOf(curId);
    const nextIdx = (curIdx + (delta >= 0 ? 1 : -1) + ring.length) % ring.length;
    const nextId = ring[nextIdx];
    if (nextId === null) {
      focusPhysicalMonitor(scr);
      notifyToast(`Monitor: Physical (${ss.workspaces[ss.activeWsIndex].name})`, 1);
    } else {
      const nextVm = visibleVms.find((v) => v.id === nextId);
      if (nextVm) {
        focusVirtualMonitor(nextVm, scr);
        notifyToast(`Monitor: ${nextVm.name} (${ss.workspaces[nextVm.wsIndex].name})`, 1);
      }
    }
    return true;
  }
  function findNeighborMonitorLeaf(root, currentId, dir) {
    const unitBounds = { x: 0, y: 0, width: 1e3, height: 1e3 };
    const rects = computeFrameRects(root, unitBounds, 0);
    const curRect = rects[currentId];
    if (!curRect) return null;
    const curCx = curRect.x + curRect.width / 2;
    const curCy = curRect.y + curRect.height / 2;
    const leaves = getLeafFrames(root);
    let best = null;
    let bestScore = Infinity;
    for (const leaf of leaves) {
      if (leaf.id === currentId) continue;
      const r = rects[leaf.id];
      if (!r) continue;
      const rCx = r.x + r.width / 2;
      const rCy = r.y + r.height / 2;
      let primaryDist = -1;
      let overlap = 0;
      if (dir === "left" && rCx < curCx - 1) {
        primaryDist = Math.max(0, curRect.x - (r.x + r.width));
        overlap = Math.min(curRect.y + curRect.height, r.y + r.height) - Math.max(curRect.y, r.y);
      } else if (dir === "right" && rCx > curCx + 1) {
        primaryDist = Math.max(0, r.x - (curRect.x + curRect.width));
        overlap = Math.min(curRect.y + curRect.height, r.y + r.height) - Math.max(curRect.y, r.y);
      } else if (dir === "up" && rCy < curCy - 1) {
        primaryDist = Math.max(0, curRect.y - (r.y + r.height));
        overlap = Math.min(curRect.x + curRect.width, r.x + r.width) - Math.max(curRect.x, r.x);
      } else if (dir === "down" && rCy > curCy + 1) {
        primaryDist = Math.max(0, r.y - (curRect.y + curRect.height));
        overlap = Math.min(curRect.x + curRect.width, r.x + r.width) - Math.max(curRect.x, r.x);
      }
      if (primaryDist < 0) continue;
      const perpPenalty = overlap > 0 ? 0 : 1e4;
      const centerDist = Math.hypot(rCx - curCx, rCy - curCy);
      const score = perpPenalty + primaryDist * 10 + centerDist;
      if (score < bestScore) {
        bestScore = score;
        best = leaf;
      }
    }
    return best;
  }
  function cloneLayoutNode(node) {
    if (node.type === "frame") {
      return {
        ...node,
        tabs: [...node.tabs]
      };
    }
    return {
      ...node,
      first: cloneLayoutNode(node.first),
      second: cloneLayoutNode(node.second)
    };
  }
  function equalizeSplitsInTree(node) {
    if (node.type === "frame") return;
    node.ratio = 0.5;
    equalizeSplitsInTree(node.first);
    equalizeSplitsInTree(node.second);
  }
  function isDraftNewId(id) {
    return id.startsWith("NEW");
  }
  function createMonitorDraft(ss) {
    let root;
    if (ss.monitorTree) {
      let cloned = cloneLayoutNode(ss.monitorTree);
      const existingVmIds = new Set(ss.virtualMonitors.map((v) => v.id));
      for (const leaf of getLeafFrames(cloned)) {
        if (leaf.id !== PHYSICAL_MONITOR_NODE_ID && !existingVmIds.has(leaf.id)) {
          cloned = removeLeafIdFromTree(cloned, leaf.id);
        }
      }
      root = cloned || createMonitorLeaf(PHYSICAL_MONITOR_NODE_ID);
    } else {
      root = createMonitorLeaf(PHYSICAL_MONITOR_NODE_ID);
    }
    const activeId = getActiveMonitorNodeId(ss);
    const selectedId = findFrameById(root, activeId) ? activeId : PHYSICAL_MONITOR_NODE_ID;
    const pinnedIds = new Set(
      ss.virtualMonitors.filter((v) => v.pinned).map((v) => v.id)
    );
    const boundWsById = {};
    for (const vm of ss.virtualMonitors) {
      boundWsById[vm.id] = vm.boundWsIndex !== void 0 && vm.boundWsIndex !== null ? vm.boundWsIndex : null;
    }
    const pads = {
      [PHYSICAL_MONITOR_NODE_ID]: {
        top: ss.physicalPad?.top || 0,
        right: ss.physicalPad?.right || 0,
        bottom: ss.physicalPad?.bottom || 0,
        left: ss.physicalPad?.left || 0,
        ...ss.physicalPad?.barTop ? { barTop: ss.physicalPad.barTop } : {},
        ...ss.physicalPad?.barBottom ? { barBottom: ss.physicalPad.barBottom } : {},
        ...ss.physicalPad?.headerTop ? { headerTop: ss.physicalPad.headerTop } : {},
        ...ss.physicalPad?.headerBottom ? { headerBottom: ss.physicalPad.headerBottom } : {}
      }
    };
    for (const vm of ss.virtualMonitors) {
      pads[vm.id] = {
        top: vm.pad?.top || 0,
        right: vm.pad?.right || 0,
        bottom: vm.pad?.bottom || 0,
        left: vm.pad?.left || 0
      };
    }
    return {
      root,
      selectedId,
      removedVmIds: /* @__PURE__ */ new Set(),
      floatedVmIds: /* @__PURE__ */ new Set(),
      pinnedIds,
      boundWsById,
      pads,
      gap: CONFIG.GAP,
      newCounter: 0
    };
  }
  function draftFocusDirection(draft, dir) {
    const neighbor = findNeighborMonitorLeaf(draft.root, draft.selectedId, dir);
    if (!neighbor) return false;
    draft.selectedId = neighbor.id;
    return true;
  }
  function draftCycleSelection(draft, delta) {
    const leaves = getLeafFrames(draft.root);
    if (leaves.length <= 1) return false;
    const idx = leaves.findIndex((l) => l.id === draft.selectedId);
    const nextIdx = (idx + (delta >= 0 ? 1 : -1) + leaves.length) % leaves.length;
    draft.selectedId = leaves[nextIdx].id;
    return true;
  }
  function draftSwapDirection(draft, dir) {
    const curLeaf = findFrameById(draft.root, draft.selectedId);
    const neighbor = findNeighborMonitorLeaf(draft.root, draft.selectedId, dir);
    if (!curLeaf || !neighbor) return false;
    const tmp = curLeaf.id;
    curLeaf.id = neighbor.id;
    neighbor.id = tmp;
    return true;
  }
  function draftSplit(draft, dir) {
    const targetLeaf = findFrameById(draft.root, draft.selectedId) || getLeafFrames(draft.root)[0];
    if (!targetLeaf) return false;
    const newId = `NEW${++draft.newCounter}`;
    const newSplit = {
      id: nextNodeId("MS"),
      type: "split",
      dir,
      ratio: 0.5,
      first: targetLeaf,
      second: createMonitorLeaf(newId)
    };
    draft.root = replaceNodeInTree(draft.root, targetLeaf.id, newSplit);
    draft.selectedId = newId;
    return true;
  }
  function draftExplode(draft) {
    const unitBounds = { x: 0, y: 0, width: 1e3, height: 1e3 };
    const rects = computeFrameRects(draft.root, unitBounds, 0);
    const curRect = rects[draft.selectedId];
    const dir = !curRect || curRect.width >= curRect.height ? "v" : "h";
    return draftSplit(draft, dir);
  }
  function draftResize(draft, dir) {
    const axis = dir === "left" || dir === "right" ? "v" : "h";
    const delta = dir === "left" || dir === "up" ? -CONFIG.RESIZE_STEP : CONFIG.RESIZE_STEP;
    const match = findNearestAncestorSplit(draft.root, draft.selectedId, axis);
    if (!match) return false;
    match.split.ratio = Math.min(0.85, Math.max(0.15, (match.split.ratio || 0.5) + delta));
    return true;
  }
  function draftResetSplit(draft) {
    const match = findNearestAncestorSplit(draft.root, draft.selectedId, null);
    if (!match) return false;
    match.split.ratio = 0.5;
    return true;
  }
  function draftEqualizeAll(draft) {
    equalizeSplitsInTree(draft.root);
  }
  function draftRemoveSelected(draft) {
    if (draft.selectedId === PHYSICAL_MONITOR_NODE_ID) {
      return "Cannot remove Physical Monitor";
    }
    const removedId = draft.selectedId;
    const nextRoot = removeLeafIdFromTree(draft.root, removedId);
    if (!nextRoot) return "Cannot remove last tile";
    draft.root = nextRoot;
    if (!isDraftNewId(removedId)) {
      draft.removedVmIds.add(removedId);
      draft.floatedVmIds.delete(removedId);
    }
    const leaves = getLeafFrames(draft.root);
    draft.selectedId = leaves[0] ? leaves[0].id : PHYSICAL_MONITOR_NODE_ID;
    return null;
  }
  function draftFloatSelected(draft) {
    if (draft.selectedId === PHYSICAL_MONITOR_NODE_ID) {
      return "Physical Monitor cannot be floated";
    }
    if (isDraftNewId(draft.selectedId)) {
      return "Press Enter to create VM first, or r to remove draft slot";
    }
    const floatedId = draft.selectedId;
    const nextRoot = removeLeafIdFromTree(draft.root, floatedId);
    if (!nextRoot) return "Cannot float last tile";
    draft.root = nextRoot;
    draft.floatedVmIds.add(floatedId);
    draft.removedVmIds.delete(floatedId);
    const leaves = getLeafFrames(draft.root);
    draft.selectedId = leaves[0] ? leaves[0].id : PHYSICAL_MONITOR_NODE_ID;
    return null;
  }
  function draftTogglePinSelected(draft) {
    if (draft.selectedId === PHYSICAL_MONITOR_NODE_ID) {
      return "Physical Monitor cannot be pinned (select a VM tile)";
    }
    if (draft.pinnedIds.has(draft.selectedId)) {
      draft.pinnedIds.delete(draft.selectedId);
    } else {
      draft.pinnedIds.add(draft.selectedId);
    }
    return null;
  }
  function draftToggleBindTagSelected(draft, hostWsIndex, ss) {
    if (draft.selectedId === PHYSICAL_MONITOR_NODE_ID) {
      return "Physical Monitor cannot be bound to a workspace (select a VM tile)";
    }
    const cur = draft.boundWsById[draft.selectedId];
    if (cur !== void 0 && cur !== null) {
      draft.boundWsById[draft.selectedId] = null;
      return null;
    }
    if (!isDraftNewId(draft.selectedId)) {
      const vm = ss.virtualMonitors.find((v) => v.id === draft.selectedId);
      if (vm && vm.wsIndex === hostWsIndex) {
        return "Cannot bind VM to its own displayed workspace";
      }
    }
    draft.boundWsById[draft.selectedId] = hostWsIndex;
    return null;
  }
  var GAP_PRESETS = [0, 6, 12, 24];
  function draftCycleGapPreset(draft) {
    const nextVal = GAP_PRESETS.find((g) => g > draft.gap) ?? GAP_PRESETS[0];
    draft.gap = nextVal;
  }
  var PAD_PRESETS = [
    { top: 40, right: 0, bottom: 0, left: 0 },
    { top: 52, right: 12, bottom: 12, left: 12 },
    { top: 64, right: 24, bottom: 24, left: 24 },
    { top: 80, right: 40, bottom: 40, left: 40 }
  ];
  function draftCyclePadPreset(draft) {
    const cur = draft.pads[draft.selectedId] || { top: 0, right: 0, bottom: 0, left: 0 };
    const idx = PAD_PRESETS.findIndex(
      (p) => p.top === cur.top && p.right === cur.right && p.bottom === cur.bottom && p.left === cur.left
    );
    const next = PAD_PRESETS[(idx + 1) % PAD_PRESETS.length];
    draft.pads[draft.selectedId] = { ...next };
  }
  function draftClearPad(draft) {
    draft.pads[draft.selectedId] = { top: 0, right: 0, bottom: 0, left: 0 };
  }
  function draftResetToPhysicalOnly(draft) {
    for (const leaf of getLeafFrames(draft.root)) {
      if (leaf.id !== PHYSICAL_MONITOR_NODE_ID && !isDraftNewId(leaf.id)) {
        draft.floatedVmIds.add(leaf.id);
      }
    }
    draft.root = createMonitorLeaf(PHYSICAL_MONITOR_NODE_ID);
    draft.selectedId = PHYSICAL_MONITOR_NODE_ID;
  }
  function commitMonitorDraft(draft, scr) {
    const targetScr = scr || currentScreen();
    const ss = getScreenState(targetScr);
    if (!targetScr || !ss) return;
    if (draft.removedVmIds.size > 0) {
      ss.virtualMonitors = ss.virtualMonitors.filter((v) => !draft.removedVmIds.has(v.id));
      if (ss.activeVirtualMonitorId && draft.removedVmIds.has(ss.activeVirtualMonitorId)) {
        ss.activeVirtualMonitorId = null;
      }
      if (ss.lastVirtualMonitorId && draft.removedVmIds.has(ss.lastVirtualMonitorId)) {
        ss.lastVirtualMonitorId = ss.virtualMonitors[0] ? ss.virtualMonitors[0].id : null;
      }
    }
    let floatIdx = 0;
    for (const fid of draft.floatedVmIds) {
      const vm = ss.virtualMonitors.find((v) => v.id === fid);
      if (vm) {
        vm.box = nextDefaultVmBox(floatIdx++);
      }
    }
    let finalRoot = draft.root;
    let createdCount = 0;
    let skippedCount = 0;
    let resolvedSelectedId = draft.selectedId;
    const draftLeaves = getLeafFrames(finalRoot);
    for (const leaf of draftLeaves) {
      if (!isDraftNewId(leaf.id)) continue;
      const freeWs = findFirstFreeWorkspaceIndex(ss);
      if (freeWs === null) {
        finalRoot = removeLeafIdFromTree(finalRoot, leaf.id);
        skippedCount++;
        continue;
      }
      const oldDraftId = leaf.id;
      const isPinned = draft.pinnedIds.has(oldDraftId);
      const rawBoundWs = draft.boundWsById[oldDraftId];
      const boundWs = rawBoundWs !== void 0 && rawBoundWs !== null && rawBoundWs !== freeWs ? rawBoundWs : null;
      const draftPad = draft.pads[oldDraftId];
      const num = ss.virtualMonitors.length + 1;
      const vm = {
        id: nextNodeId("VM"),
        name: `VM${num}`,
        wsIndex: freeWs,
        visible: true,
        box: nextDefaultVmBox(ss.virtualMonitors.length),
        pinned: isPinned,
        boundWsIndex: boundWs,
        pad: draftPad ? { ...draftPad } : { top: 0, right: 0, bottom: 0, left: 0 }
      };
      if (isPinned) {
        draft.pinnedIds.delete(oldDraftId);
        draft.pinnedIds.add(vm.id);
      }
      if (boundWs !== null) {
        draft.boundWsById[vm.id] = boundWs;
        delete draft.boundWsById[oldDraftId];
      }
      if (draftPad) {
        draft.pads[vm.id] = { ...draftPad };
        delete draft.pads[oldDraftId];
      }
      ss.virtualMonitors.push(vm);
      if (resolvedSelectedId === oldDraftId) {
        resolvedSelectedId = vm.id;
      }
      leaf.id = vm.id;
      createdCount++;
    }
    if (CONFIG.GAP !== draft.gap) {
      CONFIG.GAP = draft.gap;
      saveUserPrefs();
    }
    const physPad = draft.pads[PHYSICAL_MONITOR_NODE_ID];
    if (physPad) {
      ss.physicalPad = { ...physPad };
      STATE.savedPhysicalPads[ss.screenId] = { ...physPad };
      saveUserPrefs();
    }
    for (const vm of ss.virtualMonitors) {
      if (findFrameById(finalRoot, vm.id)) {
        vm.pinned = draft.pinnedIds.has(vm.id);
        const bws = draft.boundWsById[vm.id];
        vm.boundWsIndex = bws !== void 0 && bws !== null && bws !== vm.wsIndex ? bws : null;
      }
      if (draft.pads[vm.id]) {
        vm.pad = { ...draft.pads[vm.id] };
      }
    }
    if (!finalRoot || finalRoot.type === "frame" && finalRoot.id === PHYSICAL_MONITOR_NODE_ID) {
      ss.monitorTree = null;
      ss.physicalBox = null;
    } else {
      ss.monitorTree = finalRoot;
      syncMonitorBoxesFromTree(ss);
    }
    if (resolvedSelectedId === PHYSICAL_MONITOR_NODE_ID) {
      ss.activeVirtualMonitorId = null;
    } else {
      const selVm = ss.virtualMonitors.find((v) => v.id === resolvedSelectedId && v.visible);
      if (selVm) {
        ss.activeVirtualMonitorId = selVm.id;
        ss.lastVirtualMonitorId = selVm.id;
      } else {
        ss.activeVirtualMonitorId = null;
      }
    }
    ss.scratchpad.focused = false;
    invalidateAllWindowRects(ss);
    syncVirtualMonitorKeybindings();
    applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    const parts = ["Applied monitor layout"];
    if (createdCount > 0) parts.push(`+${createdCount} VM`);
    if (draft.removedVmIds.size > 0) parts.push(`-${draft.removedVmIds.size} VM`);
    if (skippedCount > 0) parts.push(`${skippedCount} skipped (no free WS)`);
    notifyToast(parts.join(" │ "), 1.6);
  }
  var registeredVmHotkeys = [];
  var VIM_MOD_ALIASES = {
    c: "ctrl",
    ctrl: "ctrl",
    control: "ctrl",
    a: "alt",
    alt: "alt",
    opt: "alt",
    option: "alt",
    s: "shift",
    shift: "shift",
    m: "cmd",
    cmd: "cmd",
    command: "cmd",
    super: "cmd"
  };
  var MOD_ORDER = ["ctrl", "alt", "shift", "cmd"];
  var MOD_TO_VIM_SHORT = {
    ctrl: "c",
    alt: "a",
    shift: "s",
    cmd: "m"
  };
  function canonicalKeySpec(key, mods) {
    const normSet = /* @__PURE__ */ new Set();
    for (const m of mods) {
      if (m === "control") normSet.add("ctrl");
      else if (m === "option") normSet.add("alt");
      else if (m === "command") normSet.add("cmd");
      else normSet.add(m);
    }
    const ordered = MOD_ORDER.filter((m) => normSet.has(m));
    return [...ordered.map((m) => MOD_TO_VIM_SHORT[m]), key.toLowerCase()].join("-");
  }
  var VIM_KEY_ALIASES = {
    cr: "return",
    enter: "return",
    ret: "return",
    return: "return",
    esc: "escape",
    escape: "escape",
    bs: "delete",
    backspace: "delete",
    del: "forwardDelete",
    spc: "space",
    space: "space",
    tab: "tab",
    left: "left",
    right: "right",
    up: "up",
    down: "down",
    home: "home",
    end: "end",
    pageup: "pageUp",
    pgup: "pageUp",
    pagedown: "pageDown",
    pgdn: "pageDown",
    help: "help",
    insert: "help",
    grave: "`",
    backtick: "`",
    minus: "-",
    dash: "-",
    equal: "=",
    plus: "=",
    comma: ",",
    period: ".",
    dot: ".",
    slash: "/",
    backslash: "\\"
  };
  function parseVimKeySpec(rawSpec) {
    const cleaned = (rawSpec || "").trim().replace(/^<|>$/g, "").toLowerCase();
    if (!cleaned) return null;
    let tokens;
    if (cleaned === "-") {
      tokens = ["-"];
    } else if (cleaned.endsWith("--")) {
      tokens = cleaned.slice(0, -2).split(/[-+]+/).filter(Boolean);
      tokens.push("-");
    } else {
      tokens = cleaned.split(/[-+]+/).filter(Boolean);
    }
    if (tokens.length === 0) return null;
    const rawKey = tokens[tokens.length - 1];
    const modTokens = tokens.slice(0, -1);
    const modSet = /* @__PURE__ */ new Set();
    for (const mt of modTokens) {
      if (mt === "meta" || mt === "mod") {
        for (const m of CONFIG.MOD) modSet.add(m);
        continue;
      }
      if (mt === "altmeta" || mt === "altmod") {
        for (const m of CONFIG.ALTMOD) modSet.add(m);
        continue;
      }
      const mapped = VIM_MOD_ALIASES[mt];
      if (!mapped) return null;
      modSet.add(mapped);
    }
    const key = VIM_KEY_ALIASES[rawKey] || rawKey;
    const isFunctionKey = /^f([1-9]|1[0-9])$/.test(key);
    const isKeypadKey = /^keypad([0-9]|enter|clear|equals|divide|multiply|minus|plus|decimal)$/.test(rawKey);
    const isSingleChar = key.length === 1;
    const isNamedKey = Object.values(VIM_KEY_ALIASES).includes(key);
    if (!isFunctionKey && !isKeypadKey && !isSingleChar && !isNamedKey) {
      return null;
    }
    const finalKey = isKeypadKey ? "keypad" + rawKey.slice(6).replace(/^[a-z]/, (ch) => ch.toUpperCase()) : key;
    const mods = MOD_ORDER.filter((m) => modSet.has(m));
    const spec = canonicalKeySpec(finalKey, mods);
    return { key: finalKey, mods, spec };
  }
  function formatVmKeybindsSummary(vm) {
    if (!vm.keybinds || vm.keybinds.length === 0) return "";
    return vm.keybinds.map((kb) => `${kb.action}:${kb.spec}`).join(", ");
  }
  function executeVirtualMonitorKeybind(screenId, vmId, action) {
    if (STATE.wmPaused || STATE.hotkeysPassthrough || STATE.promptModal || STATE.helpSearchModal) return;
    const scr = Screen.all().find((s) => s.identifier() === screenId) || currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    const vm = ss.virtualMonitors.find((v) => v.id === vmId);
    if (!vm) return;
    const isActiveHere = isVirtualMonitorActiveForCurrentWs(vm, ss);
    if (action === "hide") {
      if (isActiveHere) {
        hideVirtualMonitor(vm, scr);
      }
      return;
    }
    if (action === "show") {
      if (vm.boundWsIndex !== void 0 && vm.boundWsIndex !== null && vm.boundWsIndex !== ss.activeWsIndex) {
        ss.prevWsIndex = ss.activeWsIndex;
        ss.activeWsIndex = vm.boundWsIndex;
      }
      focusVirtualMonitor(vm, scr);
      return;
    }
    if (isActiveHere) {
      hideVirtualMonitor(vm, scr);
    } else {
      if (vm.boundWsIndex !== void 0 && vm.boundWsIndex !== null && vm.boundWsIndex !== ss.activeWsIndex) {
        ss.prevWsIndex = ss.activeWsIndex;
        ss.activeWsIndex = vm.boundWsIndex;
      }
      focusVirtualMonitor(vm, scr);
    }
  }
  function syncVirtualMonitorKeybindings(restoreDefaultKeys = true) {
    const hadPrevVmKeys = registeredVmHotkeys.length > 0;
    while (registeredVmHotkeys.length > 0) {
      const kh = registeredVmHotkeys.pop();
      if (kh) {
        try {
          Key.off(kh);
        } catch (e) {
        }
      }
    }
    if (STATE.wmPaused || STATE.hotkeysPassthrough || STATE.promptModal || STATE.helpSearchModal) return;
    if (restoreDefaultKeys && hadPrevVmKeys) {
      for (const kh of STATE.managedKeys) {
        try {
          kh.disable();
          kh.enable();
        } catch (e) {
        }
      }
    }
    for (const sid of Object.keys(STATE.screens)) {
      const ss = STATE.screens[sid];
      if (!ss) continue;
      for (const vm of ss.virtualMonitors) {
        if (!vm.keybinds || vm.keybinds.length === 0) continue;
        for (const kb of vm.keybinds) {
          try {
            const kh = Key.on(kb.key, kb.mods, () => {
              if (STATE.wmPaused || STATE.hotkeysPassthrough || STATE.promptModal || STATE.helpSearchModal) return;
              executeVirtualMonitorKeybind(sid, vm.id, kb.action);
            });
            if (kh) registeredVmHotkeys.push(kh);
          } catch (e) {
          }
        }
      }
    }
  }
  function setVirtualMonitorKeybind(vm, action, rawSpec, scr) {
    const parsed = parseVimKeySpec(rawSpec);
    if (!parsed) {
      notifyToast(`Invalid key spec "${rawSpec}" (e.g. c-s-f8, a-a, m-m)`, 1.8);
      return false;
    }
    const targetScr = scr || currentScreen();
    const ss = getScreenState(targetScr);
    if (!targetScr || !ss) return false;
    for (const other of ss.virtualMonitors) {
      if (!other.keybinds) continue;
      other.keybinds = other.keybinds.filter((kb) => kb.spec !== parsed.spec);
    }
    if (!vm.keybinds) vm.keybinds = [];
    const entry = {
      action,
      key: parsed.key,
      mods: parsed.mods,
      spec: parsed.spec
    };
    vm.keybinds.push(entry);
    syncVirtualMonitorKeybindings();
    applyLayout(targetScr, { forceResize: false, raiseActive: false, focusActive: false });
    notifyToast(`Bound ${parsed.spec} → ${action} ${vm.name}`, 1.4);
    return true;
  }
  function clearVirtualMonitorKeybinds(vm, rawSpec, scr) {
    const targetScr = scr || currentScreen();
    if (!targetScr) return false;
    if (!vm.keybinds || vm.keybinds.length === 0) {
      notifyToast(`${vm.name} has no keybinds`, 1.2);
      return false;
    }
    if (rawSpec) {
      const parsed = parseVimKeySpec(rawSpec);
      const targetSpec = parsed ? parsed.spec : rawSpec.trim().toLowerCase();
      const before = vm.keybinds.length;
      vm.keybinds = vm.keybinds.filter((kb) => kb.spec !== targetSpec);
      if (vm.keybinds.length === before) {
        notifyToast(`No keybind "${targetSpec}" on ${vm.name}`, 1.3);
        return false;
      }
      syncVirtualMonitorKeybindings();
      applyLayout(targetScr, { forceResize: false, raiseActive: false, focusActive: false });
      notifyToast(`Removed keybind ${targetSpec} from ${vm.name}`, 1.3);
      return true;
    }
    const count = vm.keybinds.length;
    vm.keybinds = [];
    syncVirtualMonitorKeybindings();
    applyLayout(targetScr, { forceResize: false, raiseActive: false, focusActive: false });
    notifyToast(`Cleared ${count} keybind${count === 1 ? "" : "s"} on ${vm.name}`, 1.3);
    return true;
  }
  function toggleVirtualDualHead() {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    const existing = ss.virtualMonitors.find((v) => v.name === "DualHead");
    if (existing && existing.visible) {
      removeVirtualMonitor(existing, scr);
      notifyToast("Dual-Head OFF (100% Physical)", 1.2);
      return;
    }
    const vm = existing || createVirtualMonitor(void 0, "DualHead");
    if (!vm) return;
    vm.visible = true;
    ss.monitorTree = {
      id: nextNodeId("MS"),
      type: "split",
      dir: "v",
      ratio: 0.5,
      first: createMonitorLeaf(PHYSICAL_MONITOR_NODE_ID),
      second: createMonitorLeaf(vm.id)
    };
    syncMonitorBoxesFromTree(ss);
    ss.activeVirtualMonitorId = vm.id;
    ss.lastVirtualMonitorId = vm.id;
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    const wsName = ss.workspaces[vm.wsIndex]?.name || `WS ${vm.wsIndex + 1}`;
    notifyToast(`Dual-Head ON (50/50 | ${wsName})`, 1.3);
  }
  function toggleFloatMon() {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    const existing = ss.virtualMonitors.find((v) => v.name === "FloatMon");
    if (existing) {
      if (existing.visible) {
        hideVirtualMonitor(existing, scr);
        notifyToast("FloatMon hidden", 1.1);
      } else {
        existing.visible = true;
        focusVirtualMonitor(existing, scr);
        notifyToast(`FloatMon shown (${ss.workspaces[existing.wsIndex]?.name || "WS"})`, 1.1);
      }
      return;
    }
    const vm = createVirtualMonitor(void 0, "FloatMon");
    if (!vm) return;
    vm.box = { x: 0, y: 0, w: 1, h: 1 };
    vm.pinned = true;
    vm.visible = true;
    const ws = ss.workspaces[vm.wsIndex];
    if (ws) ws.floating = true;
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`FloatMon ON (sticky floating layer on ${ws ? ws.name : "WS"})`, 1.4);
  }
  function shiftWindowToMonitor(target) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    const win = getActiveContextWindow();
    if (!win) return;
    const h = registerWindow(win);
    if (!h) return;
    const visibleVms = ss.virtualMonitors.filter((v) => isVirtualMonitorActiveForCurrentWs(v, ss));
    const monitors = [
      {
        label: `Physical (${ss.workspaces[ss.activeWsIndex]?.name || "WS"})`,
        screen: scr,
        screenState: ss,
        wsIndex: ss.activeWsIndex,
        vmId: null
      },
      ...visibleVms.map((vm) => ({
        label: `${vm.name} (${ss.workspaces[vm.wsIndex]?.name || "WS"})`,
        screen: scr,
        screenState: ss,
        wsIndex: vm.wsIndex,
        vmId: vm.id
      }))
    ];
    if (monitors.length === 1) {
      for (const s of Screen.all()) {
        if (s.identifier() === scr.identifier()) continue;
        const oss = getScreenState(s);
        if (!oss) continue;
        monitors.push({
          label: `Display ${monitors.length + 1}`,
          screen: s,
          screenState: oss,
          wsIndex: oss.activeWsIndex,
          vmId: null
        });
      }
    }
    if (monitors.length <= 1) {
      notifyToast("No other monitor available to shift window", 1.3);
      return;
    }
    const focusedVm = getFocusedVirtualMonitor(ss);
    const curIdx = focusedVm ? Math.max(0, monitors.findIndex((m) => m.vmId === focusedVm.id)) : 0;
    let dstIdx;
    if (typeof target === "number") {
      if (target < 0 || target >= monitors.length) {
        notifyToast(`Monitor #${target} not found (0..${monitors.length - 1})`, 1.3);
        return;
      }
      dstIdx = target;
    } else {
      const step = target === "next" ? 1 : -1;
      dstIdx = (curIdx + step + monitors.length) % monitors.length;
    }
    if (dstIdx === curIdx) return;
    const dst = monitors[dstIdx];
    const dstWs = dst.screenState.workspaces[dst.wsIndex];
    if (!dstWs) return;
    if (STATE.floating.has(h)) {
      if (STATE.windows[h]) {
        STATE.windows[h].lastPlacement = {
          screenId: dst.screenState.screenId,
          isScratchpad: false,
          wsIndex: dstWs.index,
          frameId: dstWs.activeFrameId
        };
      }
    } else {
      const dstFrame = findFrameById(dstWs.root, dstWs.activeFrameId) || getLeafFrames(dstWs.root)[0];
      if (!dstFrame) return;
      attachWindowToFrame(win, dstFrame);
    }
    dst.screenState.activeVirtualMonitorId = dst.vmId;
    if (dst.vmId) dst.screenState.lastVirtualMonitorId = dst.vmId;
    dst.screenState.scratchpad.focused = false;
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: dst.screen.identifier() === scr.identifier() });
    if (dst.screen.identifier() !== scr.identifier()) {
      applyLayout(dst.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    }
    notifyToast(`Shifted ${getWindowShortName(h).slice(0, 18)} → ${dst.label}`, 1.2);
  }
  function applyVmLayoutPreset(mode) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    const p1 = ss.virtualMonitors.find((v) => v.name === "Preset1") || null;
    const p2 = ss.virtualMonitors.find((v) => v.name === "Preset2") || null;
    const currentPreset = p1 && p1.visible && p2 && p2.visible ? 3 : p1 && p1.visible ? 2 : 1;
    const target = mode === "cycle" ? currentPreset === 1 ? 2 : currentPreset === 2 ? 3 : 1 : mode;
    if (target === 1) {
      if (p2) removeVirtualMonitor(p2, scr);
      if (p1) removeVirtualMonitor(p1, scr);
      ss.monitorTree = createMonitorLeaf(PHYSICAL_MONITOR_NODE_ID);
      syncMonitorBoxesFromTree(ss);
      ss.activeVirtualMonitorId = null;
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast("VM Preset 1: 100% Physical", 1.2);
      return;
    }
    if (target === 2) {
      if (p2) removeVirtualMonitor(p2, scr);
      const vm12 = p1 || createVirtualMonitor(void 0, "Preset1");
      if (!vm12) return;
      vm12.visible = true;
      ss.monitorTree = {
        id: nextNodeId("MS"),
        type: "split",
        dir: "v",
        ratio: 0.25,
        first: createMonitorLeaf(PHYSICAL_MONITOR_NODE_ID),
        second: createMonitorLeaf(vm12.id)
      };
      syncMonitorBoxesFromTree(ss);
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast("VM Preset 2: 25% Physical | 75% Preset1", 1.2);
      return;
    }
    const vm1 = p1 || createVirtualMonitor(void 0, "Preset1");
    if (!vm1) return;
    vm1.visible = true;
    const vm2 = p2 || createVirtualMonitor(void 0, "Preset2");
    if (!vm2) return;
    vm2.visible = true;
    ss.monitorTree = {
      id: nextNodeId("MS"),
      type: "split",
      dir: "v",
      ratio: 0.24,
      first: createMonitorLeaf(vm1.id),
      second: {
        id: nextNodeId("MS"),
        type: "split",
        dir: "v",
        ratio: 0.684,
        // 0.52 / 0.76 ≈ 0.684 -> 24% | 52% | 24%
        first: createMonitorLeaf(PHYSICAL_MONITOR_NODE_ID),
        second: createMonitorLeaf(vm2.id)
      }
    };
    syncMonitorBoxesFromTree(ss);
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast("VM Preset 3: 24% Preset1 | 52% Physical | 24% Preset2", 1.3);
  }

  // src/workspaces.ts
  var USER_IGNORED_APP_NAMES = [
    "Wi-Fi",
    "com.apple.PressAndHold",
    "Karabiner-Console-User-Server"
  ];
  var USER_IGNORED_BUNDLE_IDS = [
    "com.apple.PressAndHold",
    "com.apple.wifi.WiFiAgent",
    "org.pqrs.Karabiner-Console-User-Server"
  ];
  var IGNORED_BUNDLE_PREFIXES = [
    "com.apple.WebKit",
    "com.apple.Core",
    "com.apple.AppKit",
    "com.apple.Siri",
    "com.apple.accessibility",
    "com.apple.security",
    "com.apple.TextInput",
    "com.apple.ViewBridge",
    "com.apple.Cloud",
    "com.apple.AirPlay",
    "com.apple.InputMethodKit",
    "com.apple.AmbientDisplay",
    "com.apple.OSDUIHelper",
    "com.apple.universalcontrol",
    "com.apple.dock.",
    "com.apple.QuickLook",
    "com.apple.PassKit",
    "com.apple.LocalAuthentication",
    "com.apple.AuthenticationServices",
    "com.apple.StoreKit",
    "com.apple.RemoteManagement",
    "com.apple.ScreenTime",
    "com.apple.FamilyControls",
    "com.apple.Notification",
    "com.apple.UserNotification",
    "com.apple.Safari.SafeBrowsing",
    "com.apple.controlcenter",
    "com.apple.wifi"
  ];
  var USER_IGNORED_APP_NAMES_SET = new Set(USER_IGNORED_APP_NAMES.map((n) => n.toLowerCase()));
  var USER_IGNORED_BUNDLE_IDS_SET = new Set(USER_IGNORED_BUNDLE_IDS);
  function sameSpaceTarget(a, b) {
    if (!a || !b || a.type !== b.type) return false;
    return a.type === "workspace" ? b.type === "workspace" && a.wsIndex === b.wsIndex : b.type === "fullscreen" && a.spaceHash === b.spaceHash;
  }
  function recordSpaceTransition(ss, from, to) {
    if (!ss) return;
    if (from && !sameSpaceTarget(from, to)) {
      ss.prevSpaceTarget = from;
    }
    ss.lastSpaceTarget = to;
  }
  function isWorkspaceNonEmpty(ws, screenId) {
    if (!ws || !ws.root) return false;
    const frames = getLeafFrames(ws.root);
    for (const f of frames) {
      for (const h of f.tabs) {
        if (STATE.fullScreenWinHashes.has(h)) continue;
        const meta = STATE.windows[h];
        if (meta && meta.win) return true;
      }
    }
    for (const h of STATE.floating) {
      if (STATE.fullScreenWinHashes.has(h)) continue;
      const meta = STATE.windows[h];
      if (!meta || !meta.win || !meta.lastPlacement) continue;
      if (meta.lastPlacement.isScratchpad) continue;
      if (screenId && meta.lastPlacement.screenId && meta.lastPlacement.screenId !== screenId) continue;
      if (meta.lastPlacement.wsIndex === ws.index) return true;
    }
    return false;
  }
  function recordFullScreenSpace(space, win, screen) {
    if (!space || !win) return null;
    let spaceHash = null;
    try {
      spaceHash = Number(space.hash());
    } catch (e) {
      return null;
    }
    if (!spaceHash) return null;
    let winHash = null;
    let app = null;
    let appName = "App";
    let title = "";
    try {
      winHash = findExistingRegisteredHash(win) || Number(win.hash()) || null;
      app = win.app();
      if (app) {
        const bid = app.bundleIdentifier();
        if (bid && IGNORED_BUNDLE_IDS.has(bid)) return null;
        appName = app.name() || "App";
      }
      title = safeWindowTitle(win);
    } catch (e) {
      return null;
    }
    if (winHash) {
      if (STATE.windows[winHash]) {
        detachWindowEverywhere(winHash);
        STATE.parked.delete(winHash);
      }
      STATE.fullScreenWinHashes.add(winHash);
    }
    const scr = screen || currentScreen();
    const entry = {
      spaceHash,
      screenId: scr ? scr.identifier() : null,
      win,
      winHash,
      pid: app ? app.processIdentifier() : null,
      app,
      appName,
      title
    };
    STATE.fullScreenSpaces.set(spaceHash, entry);
    return entry;
  }
  function pruneFullScreenSpaces(scr, activeFsHashSet) {
    const screenId = scr ? scr.identifier() : null;
    const removed = [];
    for (const [sHash, entry] of STATE.fullScreenSpaces.entries()) {
      if (screenId && entry.screenId && entry.screenId !== screenId) continue;
      let isDead = !activeFsHashSet.has(sHash);
      if (!isDead && entry.app) {
        try {
          if (entry.app.isTerminated()) isDead = true;
        } catch (e) {
          isDead = true;
        }
      }
      if (isDead) {
        STATE.fullScreenSpaces.delete(sHash);
        if (entry.winHash) STATE.fullScreenWinHashes.delete(entry.winHash);
        removed.push(entry);
      }
    }
    return removed;
  }
  function isLikelyGuiApp(app) {
    if (!app) return false;
    try {
      if (app.isTerminated() || app.isHidden()) return false;
      if (isNonMac()) return true;
      const bid = app.bundleIdentifier();
      if (!bid || IGNORED_BUNDLE_IDS.has(bid) || USER_IGNORED_BUNDLE_IDS_SET.has(bid)) return false;
      const lowerBid = bid.toLowerCase();
      if (lowerBid.includes(".helper") || lowerBid.includes(".agent") || lowerBid.includes(".xpc") || lowerBid.includes("renderer") || lowerBid.includes("plugin") || lowerBid.includes("daemon") || lowerBid.includes("updater") || lowerBid.includes("crashpad") || lowerBid.includes("notifier") || lowerBid.includes("service")) {
        return false;
      }
      for (const prefix of IGNORED_BUNDLE_PREFIXES) {
        if (bid.startsWith(prefix)) return false;
      }
      const name = app.name();
      if (!name || name.trim().length === 0) return false;
      const lowerName = name.trim().toLowerCase();
      if (lowerName === "phoenix-hlwm-bg" || USER_IGNORED_APP_NAMES_SET.has(lowerName)) return false;
      return true;
    } catch (e) {
      return false;
    }
  }
  function discoverUncachedFullScreenSpaces(scr, missingHashes, asyncChunked) {
    if (isNonMac() || !scr || !missingHashes || missingHashes.size === 0) return;
    const now = nowMs();
    if (!asyncChunked && now - STATE.fullScreenScanAt < 5e3) return;
    STATE.fullScreenScanAt = now;
    const remaining = new Set(missingHashes);
    const tryMatchWindow = (w) => {
      if (!w || remaining.size === 0) return;
      try {
        const wSpaces = w.spaces();
        if (!wSpaces || wSpaces.length === 0) return;
        for (const sp of wSpaces) {
          const sh = Number(sp.hash());
          if (remaining.has(sh)) {
            recordFullScreenSpace(sp, w, scr);
            remaining.delete(sh);
          }
        }
      } catch (e) {
      }
    };
    try {
      tryMatchWindow(Window.focused());
    } catch (e) {
    }
    if (remaining.size === 0) return;
    for (const hStr of Object.keys(STATE.windows)) {
      if (remaining.size === 0) return;
      const meta = STATE.windows[Number(hStr)];
      if (meta && meta.win) tryMatchWindow(meta.win);
    }
    if (remaining.size === 0) return;
    let guiApps = [];
    try {
      guiApps = App.all().filter(isLikelyGuiApp);
    } catch (e) {
      return;
    }
    if (guiApps.length === 0) return;
    const scanApp = (app) => {
      try {
        const wins = app.windows();
        if (!wins || wins.length === 0) return;
        for (const w of wins) {
          if (remaining.size === 0) break;
          tryMatchWindow(w);
        }
      } catch (e) {
      }
    };
    if (asyncChunked) {
      const chunkSize = 5;
      let idx = 0;
      const runChunk = () => {
        if (remaining.size === 0 || idx >= guiApps.length) return;
        const end = Math.min(guiApps.length, idx + chunkSize);
        for (; idx < end && remaining.size > 0; idx++) {
          scanApp(guiApps[idx]);
        }
        if (remaining.size > 0 && idx < guiApps.length) {
          Timer.after(0.02, runChunk);
        }
      };
      Timer.after(0.02, runChunk);
      return;
    }
    for (const app of guiApps) {
      if (remaining.size === 0) break;
      scanApp(app);
    }
  }
  function getFullScreenTargetsForScreen(scr) {
    if (!scr) return [];
    let spaces = [];
    try {
      spaces = scr.spaces() || [];
    } catch (e) {
      return [];
    }
    const fsSpaces = [];
    const activeFsHashes = /* @__PURE__ */ new Set();
    for (const sp of spaces) {
      try {
        if (sp.isFullScreen()) {
          const sh = Number(sp.hash());
          fsSpaces.push({ space: sp, spaceHash: sh });
          activeFsHashes.add(sh);
        }
      } catch (e) {
      }
    }
    pruneFullScreenSpaces(scr, activeFsHashes);
    if (fsSpaces.length === 0) return [];
    const missing = /* @__PURE__ */ new Set();
    for (const item of fsSpaces) {
      if (!STATE.fullScreenSpaces.has(item.spaceHash)) {
        missing.add(item.spaceHash);
      }
    }
    if (missing.size > 0) {
      discoverUncachedFullScreenSpaces(scr, missing);
    }
    const targets = [];
    for (const item of fsSpaces) {
      const entry = STATE.fullScreenSpaces.get(item.spaceHash);
      if (entry && (entry.win || entry.app)) {
        targets.push({
          type: "fullscreen",
          spaceHash: item.spaceHash,
          space: item.space,
          entry
        });
      }
    }
    targets.sort((a, b) => a.spaceHash - b.spaceHash);
    return targets;
  }
  function focusFullScreenTarget(target, scr) {
    const entry = target && target.entry;
    if (!entry) return false;
    const targetScr = scr || currentScreen();
    const ss = getScreenState(targetScr);
    let fromTarget = null;
    if (targetScr && ss) {
      try {
        const curSpace = targetScr.currentSpace();
        if (curSpace && curSpace.isFullScreen()) {
          const curHash = Number(curSpace.hash());
          if (curHash) fromTarget = { type: "fullscreen", spaceHash: curHash };
        } else {
          fromTarget = { type: "workspace", wsIndex: ss.activeWsIndex };
        }
      } catch (e) {
        fromTarget = { type: "workspace", wsIndex: ss.activeWsIndex };
      }
    }
    STATE.lastWorkspaceSwitchAt = nowMs();
    setEventGuard(350);
    let focused = false;
    if (entry.win) {
      try {
        focused = Boolean(entry.win.focus());
        if (focused) entry.win.raise();
      } catch (e) {
      }
    }
    if (!focused && entry.app) {
      try {
        focused = Boolean(entry.app.focus()) || Boolean(entry.app.activate());
        if (focused && entry.win) {
          entry.win.focus();
          entry.win.raise();
        }
      } catch (e) {
      }
    }
    if (focused && targetScr) {
      if (ss) {
        recordSpaceTransition(ss, fromTarget, { type: "fullscreen", spaceHash: target.spaceHash });
        ss.scratchpad.focused = false;
      }
      renderPersistentHUD(targetScr);
      renderFrameTabBars(targetScr);
    }
    return focused;
  }
  function switchToWorkspace(index) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    if (index < 0 || index >= ss.workspaces.length) return;
    STATE.lastWorkspaceSwitchAt = nowMs();
    STATE.armedEmptyFrame = null;
    dlog("cycle", () => `ws switch → ${index} (from ${ss.activeWsIndex})`);
    let fromFullScreen = false;
    let fromFsSpaceHash = null;
    try {
      const curSpace = scr.currentSpace();
      fromFullScreen = Boolean(curSpace && curSpace.isFullScreen());
      if (fromFullScreen && curSpace) {
        fromFsSpaceHash = Number(curSpace.hash()) || null;
      }
    } catch (e) {
    }
    if (!fromFullScreen) {
      syncActiveTabFromFocusedWindow();
      const oldWs = getActiveWorkspace(ss);
      if (oldWs) syncNativeTabsInFrames(getLeafFrames(oldWs.root));
      const oldFrame = oldWs ? findFrameById(oldWs.root, oldWs.activeFrameId) : null;
      if (oldFrame && oldFrame.tabs.length > 0) {
        const oldHash = oldFrame.tabs[oldFrame.activeTab];
        if (oldHash) recordWindowFocus(oldHash);
      }
    }
    const focusedVm = !fromFullScreen ? getFocusedVirtualMonitor(ss) : null;
    if (focusedVm) {
      if (index === focusedVm.wsIndex) return;
      const oldVmWs = focusedVm.wsIndex;
      const otherPinnedVm = ss.virtualMonitors.find(
        (v) => v.pinned && v.id !== focusedVm.id && v.wsIndex === index
      );
      if (otherPinnedVm) {
        const wasHidden = !otherPinnedVm.visible;
        otherPinnedVm.visible = true;
        const needsHostSwitch = otherPinnedVm.boundWsIndex !== void 0 && otherPinnedVm.boundWsIndex !== null && otherPinnedVm.boundWsIndex !== ss.activeWsIndex;
        if (needsHostSwitch) {
          ss.prevWsIndex = ss.activeWsIndex;
          ss.activeWsIndex = otherPinnedVm.boundWsIndex;
        }
        ss.activeVirtualMonitorId = otherPinnedVm.id;
        ss.lastVirtualMonitorId = otherPinnedVm.id;
        ss.scratchpad.focused = false;
        STATE.scratchpadReturnFs = null;
        STATE.helpReturnFs = null;
        applyLayout(scr, { forceResize: wasHidden || needsHostSwitch, raiseAll: true, raiseActive: true, focusActive: true });
        return;
      }
      const otherVm = ss.virtualMonitors.find(
        (v) => isVirtualMonitorActiveForCurrentWs(v, ss) && v.id !== focusedVm.id && v.wsIndex === index
      );
      if (focusedVm.pinned) {
        if (otherVm) {
          ss.activeVirtualMonitorId = otherVm.id;
          ss.lastVirtualMonitorId = otherVm.id;
        } else if (ss.activeWsIndex === index) {
          ss.activeVirtualMonitorId = null;
        } else {
          ss.prevWsIndex = ss.activeWsIndex;
          ss.activeWsIndex = index;
          ss.activeVirtualMonitorId = null;
        }
        ss.scratchpad.focused = false;
        STATE.scratchpadReturnFs = null;
        STATE.helpReturnFs = null;
        applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
        return;
      }
      if (focusedVm.boundWsIndex !== void 0 && focusedVm.boundWsIndex !== null && focusedVm.boundWsIndex === index) {
        ss.activeVirtualMonitorId = null;
        ss.scratchpad.focused = false;
        STATE.scratchpadReturnFs = null;
        STATE.helpReturnFs = null;
        applyLayout(scr, { forceResize: false, raiseAll: true, raiseActive: true, focusActive: true });
        return;
      }
      if (ss.activeWsIndex === index) {
        ss.activeWsIndex = oldVmWs;
        focusedVm.wsIndex = index;
      } else if (otherVm) {
        otherVm.wsIndex = oldVmWs;
        focusedVm.wsIndex = index;
      } else {
        focusedVm.wsIndex = index;
      }
      ss.scratchpad.focused = false;
      STATE.scratchpadReturnFs = null;
      STATE.helpReturnFs = null;
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      return;
    }
    let targetIndex = index;
    if (!fromFullScreen && targetIndex === ss.activeWsIndex) {
      if (ss.prevWsIndex !== null && ss.prevWsIndex !== ss.activeWsIndex && (index >= 10 || ss.prevWsIndex >= 10)) {
        targetIndex = ss.prevWsIndex;
      }
    }
    const pinnedOwnerVm = ss.virtualMonitors.find(
      (v) => v.pinned && v.wsIndex === targetIndex
    );
    if (pinnedOwnerVm && targetIndex !== ss.activeWsIndex) {
      const wasHidden = !pinnedOwnerVm.visible;
      pinnedOwnerVm.visible = true;
      const needsHostSwitch = pinnedOwnerVm.boundWsIndex !== void 0 && pinnedOwnerVm.boundWsIndex !== null && pinnedOwnerVm.boundWsIndex !== ss.activeWsIndex;
      if (needsHostSwitch) {
        ss.prevWsIndex = ss.activeWsIndex;
        ss.activeWsIndex = pinnedOwnerVm.boundWsIndex;
      }
      ss.activeVirtualMonitorId = pinnedOwnerVm.id;
      ss.lastVirtualMonitorId = pinnedOwnerVm.id;
      ss.scratchpad.focused = false;
      STATE.scratchpadReturnFs = null;
      STATE.helpReturnFs = null;
      applyLayout(scr, { forceResize: wasHidden || needsHostSwitch, raiseAll: true, raiseActive: true, focusActive: true });
      return;
    }
    const conflictVm = ss.virtualMonitors.find(
      (v) => isVirtualMonitorActiveForCurrentWs(v, ss) && v.wsIndex === targetIndex
    );
    if (conflictVm && targetIndex !== ss.activeWsIndex) {
      const willAutoHide = conflictVm.boundWsIndex !== void 0 && conflictVm.boundWsIndex !== null && conflictVm.boundWsIndex !== targetIndex;
      if (!willAutoHide) {
        conflictVm.wsIndex = ss.activeWsIndex;
      }
    }
    const fromTarget = fromFullScreen && fromFsSpaceHash ? { type: "fullscreen", spaceHash: fromFsSpaceHash } : { type: "workspace", wsIndex: ss.activeWsIndex };
    const changedWs = ss.activeWsIndex !== targetIndex;
    if (changedWs) {
      ss.prevWsIndex = ss.activeWsIndex;
    }
    ss.activeWsIndex = targetIndex;
    ss.scratchpad.focused = false;
    STATE.scratchpadReturnFs = null;
    STATE.helpReturnFs = null;
    recordSpaceTransition(ss, fromTarget, { type: "workspace", wsIndex: targetIndex });
    let hasTargetWindow = false;
    if (fromFullScreen) {
      const ws = getActiveWorkspace(ss);
      const activeFrame = findFrameById(ws.root, ws.activeFrameId);
      const frameHasWin = (f) => Boolean(
        f && f.tabs.some((h) => !STATE.fullScreenWinHashes.has(h) && STATE.windows[h] && STATE.windows[h].win)
      );
      if (frameHasWin(activeFrame)) {
        hasTargetWindow = true;
      } else {
        const nonEmptyFrame = getLeafFrames(ws.root).find(frameHasWin);
        if (nonEmptyFrame) {
          ws.activeFrameId = nonEmptyFrame.id;
          hasTargetWindow = true;
        }
      }
    }
    const prevWsIdxForTransition = fromTarget.type === "workspace" ? fromTarget.wsIndex : -1;
    const hasTagBoundTransition = changedWs && ss.virtualMonitors.some(
      (v) => v.visible && v.boundWsIndex !== void 0 && v.boundWsIndex !== null && (v.boundWsIndex === prevWsIdxForTransition || v.boundWsIndex === targetIndex)
    );
    applyLayout(scr, {
      forceResize: changedWs && !fromFullScreen,
      raiseAll: hasTagBoundTransition && !fromFullScreen,
      raiseActive: true,
      focusActive: true
    });
    if (fromFullScreen && !hasTargetWindow) {
      setEventGuard(350);
      let leftFullScreen = false;
      try {
        for (const hStr of Object.keys(STATE.windows)) {
          const h = Number(hStr);
          if (STATE.fullScreenWinHashes.has(h)) continue;
          const meta = STATE.windows[h];
          if (!meta || !meta.win) continue;
          const wScr = meta.win.screen();
          if (wScr && wScr.identifier() !== scr.identifier()) continue;
          if (meta.win.isFullScreen()) continue;
          let ok = Boolean(meta.win.focus());
          if (!ok) {
            const app = meta.win.app();
            if (app) ok = Boolean(app.focus()) || Boolean(app.activate());
          }
          if (ok) {
            leftFullScreen = true;
            break;
          }
        }
      } catch (e) {
      }
      if (!leftFullScreen) {
        try {
          const desktop = App.get(desktopFallbackAppName());
          if (desktop) desktop.activate();
        } catch (e) {
        }
      }
      renderPersistentHUD(scr);
      renderFrameTabBars(scr);
    }
  }
  function cycleWorkspace(delta) {
    const scr = currentScreen();
    if (!scr) return;
    const ss = getScreenState(scr);
    if (!ss) return;
    const step = delta >= 0 ? 1 : -1;
    dlog("cycle", () => `ws cycle ${step > 0 ? "+1" : "-1"} (from ${ss.activeWsIndex})`);
    const pinnedVmWsIndices = new Set(
      ss.virtualMonitors.filter((v) => v.pinned).map((v) => v.wsIndex)
    );
    const targets = [];
    for (let i = 0; i < ss.workspaces.length; i++) {
      if (pinnedVmWsIndices.has(i)) continue;
      if (isWorkspaceNonEmpty(ss.workspaces[i])) {
        targets.push({ type: "workspace", wsIndex: i });
      }
    }
    const fsTargets = getFullScreenTargetsForScreen(scr);
    for (const ft of fsTargets) {
      targets.push(ft);
    }
    if (targets.length === 0) return;
    const sid = scr.identifier();
    let curSpace;
    let onFullScreen = false;
    let curSpaceHash = null;
    try {
      curSpace = scr.currentSpace();
      onFullScreen = Boolean(curSpace && curSpace.isFullScreen());
      curSpaceHash = curSpace ? Number(curSpace.hash()) : null;
    } catch (e) {
    }
    let curTargetIdx = -1;
    const pending = STATE.pendingCycleTarget;
    if (pending && pending.screenId === sid && nowMs() - pending.timestamp < 450) {
      if (pending.type === "fullscreen") {
        curTargetIdx = targets.findIndex((t) => t.type === "fullscreen" && t.spaceHash === pending.spaceHash);
      } else if (pending.type === "workspace") {
        curTargetIdx = targets.findIndex((t) => t.type === "workspace" && t.wsIndex === pending.wsIndex);
      }
    }
    const focusedVm = !onFullScreen ? getFocusedVirtualMonitor(ss) : null;
    const curWsIdx = focusedVm && !focusedVm.pinned ? focusedVm.wsIndex : ss.activeWsIndex;
    if (curTargetIdx === -1) {
      if (onFullScreen && curSpaceHash !== null) {
        curTargetIdx = targets.findIndex((t) => t.type === "fullscreen" && t.spaceHash === curSpaceHash);
      } else {
        curTargetIdx = targets.findIndex((t) => t.type === "workspace" && t.wsIndex === curWsIdx);
      }
    }
    let nextTarget = null;
    if (curTargetIdx !== -1) {
      if (targets.length === 1) return;
      const nextIdx = (curTargetIdx + step + targets.length) % targets.length;
      nextTarget = targets[nextIdx];
    } else if (!onFullScreen) {
      if (step > 0) {
        nextTarget = targets.find((t) => t.type === "workspace" && t.wsIndex > curWsIdx) || targets.find((t) => t.type === "fullscreen") || targets[0];
      } else {
        for (let i = targets.length - 1; i >= 0; i--) {
          const t = targets[i];
          if (t.type === "workspace" && t.wsIndex < curWsIdx) {
            nextTarget = t;
            break;
          }
        }
        if (!nextTarget) {
          nextTarget = targets[targets.length - 1];
        }
      }
    } else {
      nextTarget = step > 0 ? targets[0] : targets[targets.length - 1];
    }
    if (!nextTarget) return;
    STATE.pendingCycleTarget = {
      screenId: sid,
      type: nextTarget.type,
      wsIndex: nextTarget.type === "workspace" ? nextTarget.wsIndex : void 0,
      spaceHash: nextTarget.type === "fullscreen" ? nextTarget.spaceHash : void 0,
      timestamp: nowMs()
    };
    if (nextTarget.type === "workspace") {
      switchToWorkspace(nextTarget.wsIndex);
    } else {
      focusFullScreenTarget(nextTarget, scr);
    }
  }
  function switchToPreviousWorkspaceOrFullScreen() {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return false;
    let onFullScreen = false;
    let curSpaceHash = null;
    try {
      const curSpace = scr.currentSpace();
      onFullScreen = Boolean(curSpace && curSpace.isFullScreen());
      curSpaceHash = curSpace ? Number(curSpace.hash()) : null;
    } catch (e) {
    }
    const curTarget = onFullScreen && curSpaceHash ? { type: "fullscreen", spaceHash: curSpaceHash } : { type: "workspace", wsIndex: ss.activeWsIndex };
    const prev = ss.prevSpaceTarget;
    if (prev && !sameSpaceTarget(prev, curTarget)) {
      if (prev.type === "fullscreen") {
        const fsTarget = getFullScreenTargetsForScreen(scr).find((t) => t.spaceHash === prev.spaceHash);
        if (fsTarget) {
          return focusFullScreenTarget(fsTarget, scr);
        }
      } else {
        switchToWorkspace(prev.wsIndex);
        return true;
      }
    }
    if (onFullScreen) {
      switchToWorkspace(ss.activeWsIndex);
      return true;
    }
    if (ss.prevWsIndex !== null && ss.prevWsIndex !== ss.activeWsIndex) {
      switchToWorkspace(ss.prevWsIndex);
      return true;
    }
    const fsTargets = getFullScreenTargetsForScreen(scr);
    if (fsTargets.length > 0) {
      return focusFullScreenTarget(fsTargets[0], scr);
    }
    for (let i = 0; i < ss.workspaces.length; i++) {
      if (i !== ss.activeWsIndex && isWorkspaceNonEmpty(ss.workspaces[i])) {
        switchToWorkspace(i);
        return true;
      }
    }
    notifyToast("No previous workspace or full-screen app", 1.4);
    return false;
  }
  function formatWorkspaceDisplayName(num, rawName) {
    const trimmed = (rawName || "").trim();
    if (!trimmed) return `WS ${num}`;
    if (num <= CONFIG.NUM_WORKSPACES) {
      const stripped = trimmed.replace(new RegExp(`^WS\\s*${num}\\s*[:\\-]?\\s*`, "i"), "").trim();
      return stripped ? `WS ${num}: ${stripped}` : `WS ${num}`;
    }
    return trimmed;
  }
  function createDynamicWorkspace(customName) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return null;
    const newIdx = ss.workspaces.length;
    const num = newIdx + 1;
    const root = createDefaultWorkspaceTree();
    const leaves = getLeafFrames(root);
    const ws = {
      index: newIdx,
      name: formatWorkspaceDisplayName(num, customName),
      root,
      activeFrameId: leaves[0].id,
      floating: false
    };
    ss.workspaces.push(ws);
    if (STATE.rulesAutoApply && STATE.workspaceRules.length > 0) {
      applyWorkspaceRulesForWorkspace(scr, ws);
    }
    switchToWorkspace(newIdx);
    notifyToast(`Created workspace ${num}: ${ws.name}`, 1.3);
    return ws;
  }
  function removeDynamicWorkspace(targetIndex) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return false;
    if (targetIndex < CONFIG.NUM_WORKSPACES) {
      notifyToast(`Cannot remove base workspaces 1-${CONFIG.NUM_WORKSPACES}`, 1.5);
      return false;
    }
    if (targetIndex < 0 || targetIndex >= ss.workspaces.length) {
      notifyToast("Workspace not found", 1.3);
      return false;
    }
    const removedWs = ss.workspaces[targetIndex];
    const removedName = removedWs.name;
    const fallbackWs = ss.workspaces[0];
    const fallbackFrame = findFrameById(fallbackWs.root, fallbackWs.activeFrameId) || getLeafFrames(fallbackWs.root)[0];
    const rescuedHashes = getLeafFrames(removedWs.root).reduce((acc, f) => acc.concat(f.tabs), []);
    if (fallbackFrame && rescuedHashes.length > 0) {
      for (const h of rescuedHashes) {
        if (!fallbackFrame.tabs.includes(h)) fallbackFrame.tabs.push(h);
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
      normalizeFrameTabsAndScroll(fallbackFrame);
    }
    const removedFfs = getContainerFloatingFrames(removedWs);
    if (removedFfs.length > 0) {
      const dstFfs = ensureContainerFloatingFrames(fallbackWs);
      for (const ff of removedFfs) {
        dstFfs.push(ff);
        for (const h of ff.tabs) {
          if (STATE.windows[h]?.lastPlacement) {
            STATE.windows[h].lastPlacement.wsIndex = fallbackWs.index;
          }
        }
      }
    }
    ss.workspaces.splice(targetIndex, 1);
    for (let i = targetIndex; i < ss.workspaces.length; i++) {
      const oldNum = ss.workspaces[i].index + 1;
      const newNum = i + 1;
      ss.workspaces[i].index = i;
      if (ss.workspaces[i].name === `WS ${oldNum}`) {
        ss.workspaces[i].name = `WS ${newNum}`;
      }
    }
    if (ss.activeWsIndex === targetIndex) {
      ss.activeWsIndex = Math.max(0, targetIndex - 1);
    } else if (ss.activeWsIndex > targetIndex) {
      ss.activeWsIndex -= 1;
    }
    if (ss.prevWsIndex === targetIndex) {
      ss.prevWsIndex = null;
    } else if (ss.prevWsIndex !== null && ss.prevWsIndex > targetIndex) {
      ss.prevWsIndex -= 1;
    }
    for (const vm of ss.virtualMonitors) {
      if (vm.wsIndex === targetIndex) {
        const used = /* @__PURE__ */ new Set([ss.activeWsIndex]);
        for (const other of ss.virtualMonitors) {
          if (other.id !== vm.id && other.visible) used.add(other.wsIndex);
        }
        let freeIdx = -1;
        for (let i = 0; i < ss.workspaces.length; i++) {
          if (!used.has(i)) {
            freeIdx = i;
            break;
          }
        }
        if (freeIdx >= 0) {
          vm.wsIndex = freeIdx;
        } else {
          vm.wsIndex = 0;
          vm.visible = false;
          if (ss.activeVirtualMonitorId === vm.id) ss.activeVirtualMonitorId = null;
        }
      } else if (vm.wsIndex > targetIndex) {
        vm.wsIndex -= 1;
      }
      if (vm.boundWsIndex !== void 0 && vm.boundWsIndex !== null) {
        if (vm.boundWsIndex === targetIndex) {
          vm.boundWsIndex = null;
        } else if (vm.boundWsIndex > targetIndex) {
          vm.boundWsIndex -= 1;
        }
      }
    }
    for (const hStr of Object.keys(STATE.windows)) {
      const meta = STATE.windows[Number(hStr)];
      if (meta?.lastPlacement && meta.lastPlacement.screenId === ss.screenId && !meta.lastPlacement.isScratchpad) {
        if (meta.lastPlacement.wsIndex === targetIndex) {
          meta.lastPlacement.wsIndex = 0;
        } else if (meta.lastPlacement.wsIndex > targetIndex) {
          meta.lastPlacement.wsIndex -= 1;
        }
      }
    }
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(
      rescuedHashes.length > 0 ? `Removed "${removedName}" (moved ${rescuedHashes.length} win → ${fallbackWs.name})` : `Removed workspace "${removedName}"`,
      1.5
    );
    return true;
  }
  function focusScreen(targetScreen) {
    if (!targetScreen) return;
    const ctx = getActiveTreeContext(targetScreen);
    const frame = findFrameById(ctx.root, ctx.activeFrameId);
    if (frame && frame.tabs.length > 0) {
      normalizeFrameTabsAndScroll(frame);
      const meta = STATE.windows[frame.tabs[frame.activeTab]];
      if (meta && meta.win) {
        setEventGuard(200);
        meta.win.focus();
        meta.win.raise();
        renderPersistentHUD(targetScreen);
        return;
      }
    }
    renderPersistentHUD(targetScreen);
  }

  // src/rules.ts
  var ALL_RULE_ACTION_KEYS = [
    "tag",
    "floating",
    "pseudotile",
    "size",
    "sizeF",
    "sizeP",
    "pos",
    "posF",
    "posP",
    "floatplacement",
    "pin",
    "scratchpad",
    "shade",
    "focus",
    "switchtag",
    "manage",
    "once",
    "keysInactive",
    "keysPanelEnable"
  ];
  var ALL_INPUT_PANEL_ACTIONS = [
    "help",
    "command_panel",
    "rules_panel",
    "goto",
    "pull",
    "send_ws",
    "vm_menu",
    "ws_menu",
    "window_keybind",
    "shell"
  ];
  var INPUT_PANEL_ALIASES = {
    help: "help",
    command: "command_panel",
    cmd: "command_panel",
    command_panel: "command_panel",
    rules: "rules_panel",
    rule: "rules_panel",
    rules_panel: "rules_panel",
    goto: "goto",
    pull: "pull",
    send_ws: "send_ws",
    send: "send_ws",
    vm: "vm_menu",
    vm_menu: "vm_menu",
    ws: "ws_menu",
    ws_menu: "ws_menu",
    keybind: "window_keybind",
    kb: "window_keybind",
    window_keybind: "window_keybind",
    shell: "shell"
  };
  var KEY_GROUP_ALIASES = {
    nav: "nav",
    focus: "nav",
    split: "split",
    move: "move",
    shift: "move",
    resize: "resize"
  };
  var KEY_GROUP_ACTIONS = {
    nav: [
      "focus",
      "cycle_all",
      "cycle",
      "cycle_ws",
      "cycle_tab",
      "notion_tab",
      "notion_sub",
      "focus_tab",
      "scroll_tabs",
      "cycle_monitor",
      "jump_urgent",
      "use_ws"
    ],
    split: ["split", "explode", "remove", "create_frame"],
    move: ["shift", "move_tab", "move_ws", "scratchpad_move", "send_ws", "pull", "attach_tags", "tag"],
    resize: ["resize", "resize_mode", "max_frame"]
  };
  var RULE_ACTION_CLI_NAMES = {
    tag: "tag",
    floating: "floating",
    pseudotile: "pseudotile",
    size: "size",
    sizeF: "size-f",
    sizeP: "size-p",
    pos: "pos",
    posF: "pos-f",
    posP: "pos-p",
    floatplacement: "floatplacement",
    pin: "pin",
    scratchpad: "scratchpad",
    shade: "shade",
    focus: "focus",
    switchtag: "switchtag",
    manage: "manage",
    once: "once",
    keysInactive: "keys_inactive",
    keysPanelEnable: "keys_panel_enable"
  };
  var ACTION_KEY_ALIASES = {
    tag: "tag",
    ws: "tag",
    workspace: "tag",
    floating: "floating",
    float: "floating",
    pseudotile: "pseudotile",
    pseudo: "pseudotile",
    size: "size",
    "size-f": "sizeF",
    sizef: "sizeF",
    "size-p": "sizeP",
    sizep: "sizeP",
    pos: "pos",
    position: "pos",
    "pos-f": "posF",
    posf: "posF",
    "pos-p": "posP",
    posp: "posP",
    floatplacement: "floatplacement",
    placement: "floatplacement",
    pin: "pin",
    sticky: "pin",
    scratchpad: "scratchpad",
    sp: "scratchpad",
    shade: "shade",
    focus: "focus",
    switchtag: "switchtag",
    manage: "manage",
    once: "once",
    keys_inactive: "keysInactive",
    "keys-inactive": "keysInactive",
    keysinactive: "keysInactive",
    passthrough: "keysInactive",
    keys_panel_enable: "keysPanelEnable",
    "keys-panel-enable": "keysPanelEnable",
    keyspanelenable: "keysPanelEnable",
    panel_enable: "keysPanelEnable",
    "panel-enable": "keysPanelEnable",
    keys_enable: "keysPanelEnable",
    "keys-enable": "keysPanelEnable"
  };
  var MATCH_KEYWORD_MAP = {
    class: "class",
    app: "class",
    bundle_id: "bundleId",
    bundle: "bundleId",
    bundleid: "bundleId",
    title: "title"
  };
  var ruleIdCounter = 1;
  function nextRuleId() {
    return `R${Date.now().toString(36)}_${ruleIdCounter++}`;
  }
  function getCurrentWindowInfo(explicitWin) {
    let win = explicitWin || null;
    if (!win) {
      try {
        const scr = currentScreen();
        const ctx = getActiveTreeContext(scr);
        const frame = findFrameById(ctx.root, ctx.activeFrameId);
        if (frame && frame.tabs.length > 0) {
          const h = frame.tabs[Math.min(frame.activeTab, frame.tabs.length - 1)];
          if (h && STATE.windows[h] && STATE.windows[h].win) {
            win = STATE.windows[h].win;
          }
        }
      } catch (e) {
      }
      if (!win) {
        try {
          win = Window.focused() || null;
        } catch (e) {
        }
      }
    }
    if (!win) {
      return {
        win: null,
        hash: null,
        appName: "",
        className: "",
        bundleId: null,
        title: "",
        pid: null,
        locLabel: "none",
        stateLabel: "none",
        frameLabel: "none",
        liveFrame: null
      };
    }
    let hash = null;
    let appName = "";
    let bundleId = null;
    let title = "";
    let pid = null;
    let frameLabel = "unknown";
    let liveFrame = null;
    try {
      hash = Number(win.hash()) || null;
    } catch (e) {
    }
    const meta = hash ? STATE.windows[hash] : null;
    if (meta) {
      appName = meta.appName || "";
      bundleId = meta.bundleId || null;
      title = meta.rawTitle || meta.title || "";
      pid = meta.pid || null;
    }
    try {
      const app = win.app();
      if (app) {
        if (!appName) appName = app.name() || "";
        if (!bundleId) bundleId = app.bundleIdentifier() || null;
        if (!pid) pid = app.processIdentifier() || null;
      }
    } catch (e) {
    }
    try {
      const liveTitle = safeWindowTitle(win);
      if (liveTitle) title = liveTitle;
    } catch (e) {
    }
    try {
      const f = win.frame();
      if (f) {
        liveFrame = { x: Math.round(f.x), y: Math.round(f.y), width: Math.round(f.width), height: Math.round(f.height) };
        frameLabel = `${liveFrame.x},${liveFrame.y} ${liveFrame.width}x${liveFrame.height}`;
      }
    } catch (e) {
    }
    let locLabel = "untracked";
    if (hash) {
      const loc = findWindowLocation(hash);
      if (loc) {
        if (loc.type === "workspace") {
          locLabel = `WS ${loc.workspace.index + 1} (${loc.frame.id})`;
        } else if (loc.type === "scratchpad") {
          locLabel = `Scratchpad (${loc.frame.id})`;
        } else if (loc.type === "floating") {
          const lp = meta && meta.lastPlacement;
          locLabel = lp ? lp.isScratchpad ? "Floating (Scratchpad)" : `Floating (WS ${lp.wsIndex + 1})` : "Floating";
        }
      }
    }
    const states = [];
    if (hash) {
      if (STATE.floating.has(hash)) states.push("floating");
      else states.push("tiled");
      if (STATE.pseudotiled.has(hash)) states.push("pseudotile");
      if (STATE.pinnedWindows.has(hash)) states.push("pinned");
      if (STATE.shaded.has(hash)) states.push("shaded");
      if (STATE.tagged.has(hash)) states.push("tagged");
      if (STATE.parked.has(hash)) states.push("parked");
    }
    return {
      win,
      hash,
      appName,
      className: appName,
      bundleId,
      title,
      pid,
      locLabel,
      stateLabel: states.length > 0 ? states.join(", ") : "normal",
      frameLabel,
      liveFrame
    };
  }
  function tokenizeRuleArgs(input) {
    const tokens = [];
    let cur = "";
    let quote = null;
    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if (quote) {
        if (ch === quote) {
          quote = null;
        } else if (ch === "\\" && i + 1 < input.length && input[i + 1] === quote) {
          cur += input[++i];
        } else {
          cur += ch;
        }
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (/\s/.test(ch)) {
        if (cur.length > 0) {
          tokens.push(cur);
          cur = "";
        }
      } else {
        cur += ch;
      }
    }
    if (cur.length > 0) tokens.push(cur);
    return tokens;
  }
  function quoteIfNeeded(val) {
    return /\s/.test(val) ? `"${val.replace(/"/g, '\\"')}"` : val;
  }
  function formatRuleMatch(match) {
    const parts = [];
    if (match.class) parts.push(`class=${quoteIfNeeded(match.class)}`);
    if (match.bundleId) parts.push(`bundle_id=${quoteIfNeeded(match.bundleId)}`);
    if (match.title) parts.push(`title=${quoteIfNeeded(match.title)}`);
    return parts.length > 0 ? parts.join(" ") : "*";
  }
  function formatRuleActions(actions) {
    const parts = [];
    if (actions.tag !== void 0) parts.push(`tag=${quoteIfNeeded(actions.tag)}`);
    if (actions.floating !== void 0) parts.push(`floating=${actions.floating ? "on" : "off"}`);
    if (actions.pseudotile !== void 0) parts.push(`pseudotile=${actions.pseudotile ? "on" : "off"}`);
    if (actions.size !== void 0) parts.push(`size=${actions.size}`);
    if (actions.sizeF !== void 0) parts.push(`size-f=${actions.sizeF}`);
    if (actions.sizeP !== void 0) parts.push(`size-p=${actions.sizeP}`);
    if (actions.pos !== void 0) parts.push(`pos=${actions.pos}`);
    if (actions.posF !== void 0) parts.push(`pos-f=${actions.posF}`);
    if (actions.posP !== void 0) parts.push(`pos-p=${actions.posP}`);
    if (actions.floatplacement !== void 0) parts.push(`floatplacement=${actions.floatplacement}`);
    if (actions.pin !== void 0) parts.push(`pin=${actions.pin ? "on" : "off"}`);
    if (actions.scratchpad !== void 0) parts.push(`scratchpad=${actions.scratchpad ? "on" : "off"}`);
    if (actions.shade !== void 0) parts.push(`shade=${actions.shade ? "on" : "off"}`);
    if (actions.focus !== void 0) parts.push(`focus=${actions.focus ? "on" : "off"}`);
    if (actions.switchtag !== void 0) parts.push(`switchtag=${actions.switchtag ? "on" : "off"}`);
    if (actions.manage !== void 0) parts.push(`manage=${actions.manage ? "on" : "off"}`);
    if (actions.once !== void 0) parts.push(`once=${actions.once ? "on" : "off"}`);
    if (actions.keysInactive !== void 0) {
      if (Array.isArray(actions.keysInactive)) {
        parts.push(`keys_inactive=${actions.keysInactive.join(",")}`);
      } else {
        parts.push(`keys_inactive=${actions.keysInactive ? "on" : "off"}`);
      }
    }
    if (actions.keysPanelEnable !== void 0) {
      if (actions.keysPanelEnable === "all" || actions.keysPanelEnable === true) {
        parts.push("keys_panel_enable=all");
      } else if (actions.keysPanelEnable === false) {
        parts.push("keys_panel_enable=off");
      } else if (Array.isArray(actions.keysPanelEnable)) {
        parts.push(`keys_panel_enable=${actions.keysPanelEnable.join(",")}`);
      }
    }
    return parts.join(" ");
  }
  function formatRuleSummary(rule) {
    return `${formatRuleMatch(rule.match)}  →  ${formatRuleActions(rule.actions)}`;
  }
  function normalizeMatchKey(match) {
    return JSON.stringify({
      c: (match.class || "").trim().toLowerCase(),
      b: (match.bundleId || "").trim().toLowerCase(),
      t: (match.title || "").trim().toLowerCase()
    });
  }
  function hasAnyMatchField(match) {
    return Boolean(match.class || match.bundleId || match.title);
  }
  function hasAnyAction(actions) {
    return ALL_RULE_ACTION_KEYS.some((k) => actions[k] !== void 0);
  }
  function parseBoolVal(raw) {
    const v = raw.trim().toLowerCase();
    if (v === "on" || v === "true" || v === "1" || v === "yes") return true;
    if (v === "off" || v === "false" || v === "0" || v === "no") return false;
    return null;
  }
  function matchFieldValue(actual, pattern, fuzzy = false) {
    const a = (actual || "").trim();
    const p = pattern.trim();
    if (!p) return true;
    if (p.length >= 2 && p.startsWith("/")) {
      const lastSlash = p.lastIndexOf("/");
      if (lastSlash > 0) {
        const body = p.slice(1, lastSlash);
        const flags = p.slice(lastSlash + 1) || "i";
        try {
          return new RegExp(body, flags).test(a);
        } catch (e) {
        }
      }
    }
    if (fuzzy) {
      return a.toLowerCase().includes(p.toLowerCase());
    }
    return a.toLowerCase() === p.toLowerCase();
  }
  function doesRuleMatchInfo(rule, info) {
    const m = rule.match;
    if (!hasAnyMatchField(m)) return false;
    if (m.class && !matchFieldValue(info.appName, m.class, false)) return false;
    if (m.bundleId && !matchFieldValue(info.bundleId || "", m.bundleId, false)) return false;
    if (m.title && !matchFieldValue(info.title, m.title, true)) return false;
    return true;
  }
  function findMatchingRulesForInfo(info) {
    return STATE.windowRules.filter((r) => doesRuleMatchInfo(r, info));
  }
  function tryConsumeBareMatcher(token, match, curInfo) {
    const low = token.toLowerCase();
    const segs = low.split("/").filter(Boolean);
    if (segs.length === 0) return { consumed: false };
    if (!segs.every((s) => Boolean(MATCH_KEYWORD_MAP[s]))) {
      return { consumed: false };
    }
    for (const s of segs) {
      const field = MATCH_KEYWORD_MAP[s];
      if (field === "class") {
        if (!curInfo.appName) return { consumed: true, error: "No active window class/app to match" };
        match.class = curInfo.appName;
      } else if (field === "bundleId") {
        if (!curInfo.bundleId) return { consumed: true, error: "Current window has no bundle_id" };
        match.bundleId = curInfo.bundleId;
      } else if (field === "title") {
        if (!curInfo.title) return { consumed: true, error: "Current window has no title to match" };
        match.title = curInfo.title;
      }
    }
    return { consumed: true };
  }
  var POS_PRESETS = /* @__PURE__ */ new Set([
    "center",
    "top-left",
    "top-right",
    "bottom-left",
    "bottom-right",
    "top",
    "bottom",
    "left",
    "right"
  ]);
  function isValidSizeSpec(raw) {
    const s = raw.trim().toLowerCase();
    if (/^\d+(?:\.\d+)?%$/.test(s)) return true;
    if (/^\d+(?:\.\d+)?%?x\d+(?:\.\d+)?%?$/.test(s)) return true;
    return false;
  }
  function isValidPosSpec(raw) {
    const s = raw.trim().toLowerCase();
    if (POS_PRESETS.has(s)) return true;
    if (/^-?\d+(?:\.\d+)?%?,-?\d+(?:\.\d+)?%?$/.test(s)) return true;
    return false;
  }
  function parseSizeSpec(spec, container) {
    const s = spec.trim().toLowerCase();
    const singlePct = s.match(/^(\d+(?:\.\d+)?)%$/);
    if (singlePct) {
      const p = Math.min(100, Math.max(5, parseFloat(singlePct[1]))) / 100;
      return {
        width: Math.max(120, Math.min(container.width, Math.round(container.width * p))),
        height: Math.max(80, Math.min(container.height, Math.round(container.height * p)))
      };
    }
    const m = s.match(/^(\d+(?:\.\d+)?)(%?)x(\d+(?:\.\d+)?)(%?)$/);
    if (!m) return null;
    const wNum = parseFloat(m[1]);
    const wPct = m[2] === "%";
    const hNum = parseFloat(m[3]);
    const hPct = m[4] === "%";
    const width = wPct ? Math.round(container.width * (Math.min(100, Math.max(5, wNum)) / 100)) : Math.round(wNum);
    const height = hPct ? Math.round(container.height * (Math.min(100, Math.max(5, hNum)) / 100)) : Math.round(hNum);
    return {
      width: Math.max(120, Math.min(container.width, width)),
      height: Math.max(80, Math.min(container.height, height))
    };
  }
  function parsePosSpec(spec, container, winW, winH, margin) {
    const s = spec.trim().toLowerCase();
    const maxX = Math.max(container.x, container.x + container.width - winW);
    const maxY = Math.max(container.y, container.y + container.height - winH);
    const clampX = (x2) => Math.max(container.x, Math.min(maxX, Math.round(x2)));
    const clampY = (y2) => Math.max(container.y, Math.min(maxY, Math.round(y2)));
    const cx = container.x + (container.width - winW) / 2;
    const cy = container.y + (container.height - winH) / 2;
    if (s === "center") return { x: clampX(cx), y: clampY(cy) };
    if (s === "top-left") return { x: clampX(container.x + margin), y: clampY(container.y + margin) };
    if (s === "top-right") {
      return { x: clampX(container.x + container.width - winW - margin), y: clampY(container.y + margin) };
    }
    if (s === "bottom-left") {
      return { x: clampX(container.x + margin), y: clampY(container.y + container.height - winH - margin) };
    }
    if (s === "bottom-right") {
      return {
        x: clampX(container.x + container.width - winW - margin),
        y: clampY(container.y + container.height - winH - margin)
      };
    }
    if (s === "top") return { x: clampX(cx), y: clampY(container.y + margin) };
    if (s === "bottom") return { x: clampX(cx), y: clampY(container.y + container.height - winH - margin) };
    if (s === "left") return { x: clampX(container.x + margin), y: clampY(cy) };
    if (s === "right") return { x: clampX(container.x + container.width - winW - margin), y: clampY(cy) };
    const m = s.match(/^(-?\d+(?:\.\d+)?)(%?),(-?\d+(?:\.\d+)?)(%?)$/);
    if (!m) return null;
    const xNum = parseFloat(m[1]);
    const xPct = m[2] === "%";
    const yNum = parseFloat(m[3]);
    const yPct = m[4] === "%";
    const x = xPct ? container.x + container.width * (xNum / 100) : xNum;
    const y = yPct ? container.y + container.height * (yNum / 100) : yNum;
    return { x: clampX(x), y: clampY(y) };
  }
  function parseRuleArgs(rawArgs, curInfo) {
    const info = curInfo || getCurrentWindowInfo();
    const tokens = tokenizeRuleArgs(rawArgs);
    const match = {};
    const actions = {};
    for (const tok of tokens) {
      const eqIdx = tok.indexOf("=");
      if (eqIdx > 0) {
        const kRaw = tok.slice(0, eqIdx).trim().toLowerCase();
        const vRaw = tok.slice(eqIdx + 1).trim();
        if (!vRaw) {
          return { ok: false, match, actions, defaultedToCurrentClass: false, error: `Missing value for "${kRaw}="` };
        }
        const matchField = MATCH_KEYWORD_MAP[kRaw];
        if (matchField) {
          match[matchField] = vRaw;
          continue;
        }
        const actKey = ACTION_KEY_ALIASES[kRaw];
        if (!actKey) {
          return { ok: false, match, actions, defaultedToCurrentClass: false, error: `Unknown rule key "${kRaw}"` };
        }
        if (actKey === "tag") {
          const tagLow = vRaw.toLowerCase();
          if (tagLow === "sp" || tagLow === "scratchpad") {
            actions.scratchpad = true;
          } else {
            actions.tag = vRaw;
          }
        } else if (actKey === "keysPanelEnable") {
          const pv = vRaw.toLowerCase();
          if (pv === "all" || pv === "on" || pv === "true" || pv === "1") {
            actions.keysPanelEnable = "all";
          } else if (pv === "off" || pv === "none" || pv === "false" || pv === "0") {
            actions.keysPanelEnable = false;
          } else {
            const items = pv.split(",").map((s) => s.trim()).filter(Boolean);
            const mapped = [];
            for (const it of items) {
              if (it === "all") {
                if (!mapped.includes("all")) mapped.push("all");
                continue;
              }
              const resolvedPanel = INPUT_PANEL_ALIASES[it];
              if (resolvedPanel) {
                if (!mapped.includes(resolvedPanel)) mapped.push(resolvedPanel);
                continue;
              }
              const resolvedGroup = KEY_GROUP_ALIASES[it];
              if (resolvedGroup) {
                if (!mapped.includes(resolvedGroup)) mapped.push(resolvedGroup);
                continue;
              }
              const parsedKey = parseVimKeySpec(it);
              if (parsedKey) {
                const storedSpec = /^(?:meta|altmeta|mod|altmod)[-+]/i.test(it) ? it : parsedKey.spec;
                if (!mapped.includes(storedSpec)) mapped.push(storedSpec);
                continue;
              }
              return {
                ok: false,
                match,
                actions,
                defaultedToCurrentClass: false,
                error: `Invalid keys_panel_enable item "${it}" (use all, panel/group name like help/nav/split/move/resize, or key spec like meta-h)`
              };
            }
            if (mapped.length === 0) {
              return {
                ok: false,
                match,
                actions,
                defaultedToCurrentClass: false,
                error: "keys_panel_enable requires all, off, panel names, or key specs (e.g. help,meta-h,a-l)"
              };
            }
            actions.keysPanelEnable = mapped;
          }
        } else if (actKey === "size" || actKey === "sizeF" || actKey === "sizeP") {
          if (!isValidSizeSpec(vRaw)) {
            return {
              ok: false,
              match,
              actions,
              defaultedToCurrentClass: false,
              error: `Invalid ${RULE_ACTION_CLI_NAMES[actKey]} "${vRaw}" (e.g. 900x600, 60%x70%, 50%)`
            };
          }
          actions[actKey] = vRaw.toLowerCase();
        } else if (actKey === "pos" || actKey === "posF" || actKey === "posP") {
          if (!isValidPosSpec(vRaw)) {
            return {
              ok: false,
              match,
              actions,
              defaultedToCurrentClass: false,
              error: `Invalid ${RULE_ACTION_CLI_NAMES[actKey]} "${vRaw}" (e.g. center, top-right, 20%,15%, 100,80)`
            };
          }
          actions[actKey] = vRaw.toLowerCase();
        } else if (actKey === "keysInactive") {
          const b = parseBoolVal(vRaw);
          if (b !== null) {
            actions.keysInactive = b;
          } else {
            const rawSpecs = vRaw.split(",").map((s) => s.trim()).filter(Boolean);
            const parsedSpecs = [];
            for (const rs of rawSpecs) {
              const low2 = rs.toLowerCase();
              const resolvedGroup = KEY_GROUP_ALIASES[low2];
              if (resolvedGroup) {
                if (!parsedSpecs.includes(resolvedGroup)) parsedSpecs.push(resolvedGroup);
                continue;
              }
              const p = parseVimKeySpec(rs);
              if (!p) {
                return {
                  ok: false,
                  match,
                  actions,
                  defaultedToCurrentClass: false,
                  error: `Invalid key spec "${rs}" in keys_inactive (use on, off, groups nav/split/move/resize, or key specs like a-h,a-j)`
                };
              }
              const storedSpec = /^(?:meta|altmeta|mod|altmod)[-+]/i.test(rs) ? low2 : p.spec;
              if (!parsedSpecs.includes(storedSpec)) parsedSpecs.push(storedSpec);
            }
            if (parsedSpecs.length === 0) {
              return {
                ok: false,
                match,
                actions,
                defaultedToCurrentClass: false,
                error: "keys_inactive requires on, off, groups (nav/split/move/resize), or key specs (e.g. a-h,a-j)"
              };
            }
            actions.keysInactive = parsedSpecs;
          }
        } else if (actKey === "floatplacement") {
          const pv = vRaw.toLowerCase();
          if (pv !== "center" && pv !== "none") {
            return {
              ok: false,
              match,
              actions,
              defaultedToCurrentClass: false,
              error: `Invalid floatplacement "${vRaw}" (use center or none)`
            };
          }
          actions.floatplacement = pv;
        } else {
          const b = parseBoolVal(vRaw);
          if (b === null) {
            return {
              ok: false,
              match,
              actions,
              defaultedToCurrentClass: false,
              error: `Invalid boolean for ${actKey}="${vRaw}" (use on/off)`
            };
          }
          actions[actKey] = b;
        }
        continue;
      }
      const bareMatch = tryConsumeBareMatcher(tok, match, info);
      if (bareMatch.consumed) {
        if (bareMatch.error) {
          return { ok: false, match, actions, defaultedToCurrentClass: false, error: bareMatch.error };
        }
        continue;
      }
      const low = tok.toLowerCase();
      if (low === "center") {
        actions.pos = "center";
        continue;
      }
      if (low === "geom" || low === "geometry") {
        if (!info.liveFrame) {
          return { ok: false, match, actions, defaultedToCurrentClass: false, error: "No active window frame to capture" };
        }
        actions.size = `${info.liveFrame.width}x${info.liveFrame.height}`;
        actions.pos = `${info.liveFrame.x},${info.liveFrame.y}`;
        continue;
      }
      const bareActKey = ACTION_KEY_ALIASES[low];
      if (bareActKey === "size" || bareActKey === "sizeF" || bareActKey === "sizeP") {
        if (!info.liveFrame) {
          return {
            ok: false,
            match,
            actions,
            defaultedToCurrentClass: false,
            error: `No active window frame to capture ${RULE_ACTION_CLI_NAMES[bareActKey]}`
          };
        }
        actions[bareActKey] = `${info.liveFrame.width}x${info.liveFrame.height}`;
        continue;
      }
      if (bareActKey === "pos" || bareActKey === "posF" || bareActKey === "posP") {
        if (!info.liveFrame) {
          return {
            ok: false,
            match,
            actions,
            defaultedToCurrentClass: false,
            error: `No active window frame to capture ${RULE_ACTION_CLI_NAMES[bareActKey]}`
          };
        }
        actions[bareActKey] = `${info.liveFrame.x},${info.liveFrame.y}`;
        continue;
      }
      if (bareActKey === "keysPanelEnable") {
        actions.keysPanelEnable = "all";
        continue;
      }
      if (bareActKey && bareActKey !== "tag" && bareActKey !== "floatplacement") {
        actions[bareActKey] = true;
        continue;
      }
      return {
        ok: false,
        match,
        actions,
        defaultedToCurrentClass: false,
        error: `Unknown token "${tok}" (use class/title/bundle_id or key=val)`
      };
    }
    let defaultedToCurrentClass = false;
    if (!hasAnyMatchField(match)) {
      if (info.appName) {
        match.class = info.appName;
        defaultedToCurrentClass = true;
      } else {
        return {
          ok: false,
          match,
          actions,
          defaultedToCurrentClass: false,
          error: "Specify a matcher (class, title, bundle_id, or class=<name>)"
        };
      }
    }
    if (!hasAnyAction(actions)) {
      return {
        ok: false,
        match,
        actions,
        defaultedToCurrentClass,
        error: "Specify at least one attribute (e.g. tag=2, floating=on, pseudotile=on, pin=on)"
      };
    }
    return { ok: true, match, actions, defaultedToCurrentClass };
  }
  function executeRuleCommand(rawArgs, curInfo) {
    if (isWorkspaceRuleInput(rawArgs)) {
      return executeWorkspaceRuleCommand(rawArgs);
    }
    const parsed = parseRuleArgs(rawArgs, curInfo);
    if (!parsed.ok) {
      return { ok: false, message: parsed.error || "Invalid rule syntax" };
    }
    const key = normalizeMatchKey(parsed.match);
    const existingIdx = STATE.windowRules.findIndex((r) => normalizeMatchKey(r.match) === key);
    if (existingIdx >= 0) {
      const existing = STATE.windowRules[existingIdx];
      existing.actions = { ...existing.actions, ...parsed.actions };
      saveUserPrefs();
      return {
        ok: true,
        message: `Updated rule #${existingIdx + 1}: ${formatRuleSummary(existing)}`
      };
    }
    const newRule = {
      id: nextRuleId(),
      match: parsed.match,
      actions: parsed.actions
    };
    STATE.windowRules.push(newRule);
    saveUserPrefs();
    return {
      ok: true,
      message: `Added rule #${STATE.windowRules.length}: ${formatRuleSummary(newRule)}`
    };
  }
  function parseUnruleArgs(rawArgs, curInfo) {
    const info = curInfo || getCurrentWindowInfo();
    const tokens = tokenizeRuleArgs(rawArgs);
    const match = {};
    const attrKeys = [];
    const ruleIndices = [];
    let clearFlag = false;
    if (tokens.length === 0) {
      return {
        ok: false,
        clearAll: false,
        clearRule: false,
        ruleIndices,
        match,
        attrKeys,
        error: "Usage: unrule <#|class/title|match> [attr...|clear]  or  unrule clear"
      };
    }
    for (const tok of tokens) {
      const low = tok.toLowerCase();
      if (low === "clear" || low === "all") {
        clearFlag = true;
        continue;
      }
      if (/^\d+$/.test(tok)) {
        ruleIndices.push(parseInt(tok, 10));
        continue;
      }
      const eqIdx = tok.indexOf("=");
      if (eqIdx > 0) {
        const kRaw = tok.slice(0, eqIdx).trim().toLowerCase();
        const vRaw = tok.slice(eqIdx + 1).trim();
        const matchField = MATCH_KEYWORD_MAP[kRaw];
        if (matchField && vRaw) {
          match[matchField] = vRaw;
          continue;
        }
        const actKey2 = ACTION_KEY_ALIASES[kRaw];
        if (actKey2) {
          if (!attrKeys.includes(actKey2)) attrKeys.push(actKey2);
          continue;
        }
        return {
          ok: false,
          clearAll: false,
          clearRule: false,
          ruleIndices,
          match,
          attrKeys,
          error: `Unknown token "${tok}"`
        };
      }
      const bareMatch = tryConsumeBareMatcher(tok, match, info);
      if (bareMatch.consumed) {
        if (bareMatch.error) {
          return {
            ok: false,
            clearAll: false,
            clearRule: false,
            ruleIndices,
            match,
            attrKeys,
            error: bareMatch.error
          };
        }
        continue;
      }
      const actKey = ACTION_KEY_ALIASES[low];
      if (actKey) {
        if (!attrKeys.includes(actKey)) attrKeys.push(actKey);
        continue;
      }
      return {
        ok: false,
        clearAll: false,
        clearRule: false,
        ruleIndices,
        match,
        attrKeys,
        error: `Unknown token "${tok}"`
      };
    }
    const hasTarget = ruleIndices.length > 0 || hasAnyMatchField(match);
    if (clearFlag && !hasTarget) {
      return {
        ok: true,
        clearAll: true,
        clearRule: true,
        ruleIndices,
        match,
        attrKeys
      };
    }
    if (!hasTarget) {
      return {
        ok: false,
        clearAll: false,
        clearRule: false,
        ruleIndices,
        match,
        attrKeys,
        error: "Specify a rule # or matcher (e.g. unrule class/title pin, unrule 1 clear)"
      };
    }
    return {
      ok: true,
      clearAll: false,
      clearRule: clearFlag || attrKeys.length === 0,
      ruleIndices,
      match,
      attrKeys
    };
  }
  function resolveTargetRuleIndices(ruleIndices, match) {
    const out = /* @__PURE__ */ new Set();
    for (const num of ruleIndices) {
      if (num >= 1 && num <= STATE.windowRules.length) {
        out.add(num - 1);
      }
    }
    if (hasAnyMatchField(match)) {
      const exactKey = normalizeMatchKey(match);
      let exactFound = false;
      STATE.windowRules.forEach((r, idx) => {
        if (normalizeMatchKey(r.match) === exactKey) {
          out.add(idx);
          exactFound = true;
        }
      });
      if (!exactFound) {
        STATE.windowRules.forEach((r, idx) => {
          const classOk = !match.class || r.match.class && matchFieldValue(r.match.class, match.class, false);
          const bundleOk = !match.bundleId || r.match.bundleId && matchFieldValue(r.match.bundleId, match.bundleId, false);
          const titleOk = !match.title || r.match.title && matchFieldValue(r.match.title, match.title, true);
          if (classOk && bundleOk && titleOk) {
            out.add(idx);
          }
        });
      }
    }
    return Array.from(out).sort((a, b) => a - b);
  }
  function executeUnruleCommand(rawArgs, curInfo) {
    const trimmedLow = rawArgs.trim().toLowerCase();
    if (trimmedLow === "clear" || trimmedLow === "all") {
      const winCount = STATE.windowRules.length;
      const wsCount = STATE.workspaceRules.length;
      STATE.windowRules = [];
      STATE.workspaceRules = [];
      saveUserPrefs();
      return {
        ok: true,
        message: `Cleared all rules (${winCount} window, ${wsCount} workspace)`
      };
    }
    if (isWorkspaceUnruleInput(rawArgs)) {
      return executeWorkspaceUnruleCommand(rawArgs);
    }
    const parsed = parseUnruleArgs(rawArgs, curInfo);
    if (!parsed.ok) {
      return { ok: false, message: parsed.error || "Invalid unrule syntax" };
    }
    if (parsed.clearAll) {
      const count = STATE.windowRules.length;
      STATE.windowRules = [];
      saveUserPrefs();
      return {
        ok: true,
        message: `Cleared all ${count} window rule${count === 1 ? "" : "s"}`
      };
    }
    const targetIdxs = resolveTargetRuleIndices(parsed.ruleIndices, parsed.match);
    if (targetIdxs.length === 0) {
      return { ok: false, message: "No matching rule found" };
    }
    if (parsed.clearRule) {
      const targetSet = new Set(targetIdxs);
      STATE.windowRules = STATE.windowRules.filter((_, idx) => !targetSet.has(idx));
      saveUserPrefs();
      return {
        ok: true,
        message: `Removed ${targetIdxs.length} rule${targetIdxs.length === 1 ? "" : "s"}`
      };
    }
    let attrsRemoved = 0;
    let rulesRemoved = 0;
    const toDelete = /* @__PURE__ */ new Set();
    for (const idx of targetIdxs) {
      const rule = STATE.windowRules[idx];
      for (const k of parsed.attrKeys) {
        if (rule.actions[k] !== void 0) {
          delete rule.actions[k];
          attrsRemoved++;
        }
      }
      if (!hasAnyAction(rule.actions)) {
        toDelete.add(idx);
        rulesRemoved++;
      }
    }
    if (toDelete.size > 0) {
      STATE.windowRules = STATE.windowRules.filter((_, idx) => !toDelete.has(idx));
    }
    const attrLabels = parsed.attrKeys.map((k) => RULE_ACTION_CLI_NAMES[k]).join(", ");
    if (attrsRemoved === 0) {
      return {
        ok: false,
        message: `Matched rule(s) did not have attribute(s): ${attrLabels}`
      };
    }
    saveUserPrefs();
    return {
      ok: true,
      message: rulesRemoved > 0 ? `Removed ${attrLabels} (deleted ${rulesRemoved} empty rule${rulesRemoved === 1 ? "" : "s"})` : `Removed ${attrLabels} from ${targetIdxs.length} rule${targetIdxs.length === 1 ? "" : "s"}`
    };
  }
  function resolveWorkspaceByTag(workspaces, tag) {
    const t = tag.trim();
    if (!t) return null;
    if (/^\d+$/.test(t)) {
      const idx = parseInt(t, 10) - 1;
      if (idx >= 0 && idx < workspaces.length) return workspaces[idx];
      return null;
    }
    const low = t.toLowerCase();
    return workspaces.find((w) => w.name.toLowerCase() === low) || workspaces.find((w) => w.name.toLowerCase().includes(low)) || null;
  }
  function mergeRuleActions(rules) {
    const combined = {};
    for (const r of rules) {
      Object.assign(combined, r.actions);
    }
    return combined;
  }
  function captureWindowSnapshotIfNeeded(hash) {
    if (STATE.ruleAppliedSnapshots[hash]) return;
    const meta = STATE.windows[hash];
    const loc = findWindowLocation(hash);
    const snap = {
      wasFloating: STATE.floating.has(hash),
      wasPseudotiled: STATE.pseudotiled.has(hash),
      wasShaded: STATE.shaded.has(hash),
      wasPinned: STATE.pinnedWindows.has(hash),
      wasScratchpad: loc?.type === "scratchpad",
      wsIndex: loc?.type === "workspace" ? loc.workspace.index : meta?.lastPlacement?.wsIndex ?? null,
      frameId: loc && loc.type !== "floating" ? loc.frame.id : meta?.lastPlacement?.frameId ?? null,
      screenId: loc && loc.type !== "floating" ? loc.screenState.screenId : meta?.lastPlacement?.screenId ?? null,
      floatRect: meta?.floatRect ? { ...meta.floatRect } : null
    };
    STATE.ruleAppliedSnapshots[hash] = snap;
  }
  function resolveRuleFloatRectFromActions(actions, scr, fallbackRect) {
    const sizeSpec = actions.sizeF || actions.size;
    const posSpec = actions.posF || actions.pos || (actions.floatplacement === "center" ? "center" : void 0);
    if (!sizeSpec && !posSpec) return null;
    const svf = scr.flippedVisibleFrame();
    let width = fallbackRect && fallbackRect.width >= 100 ? Math.round(fallbackRect.width) : Math.round(svf.width * 0.64);
    let height = fallbackRect && fallbackRect.height >= 60 ? Math.round(fallbackRect.height) : Math.round(svf.height * 0.68);
    if (sizeSpec) {
      const parsedSize = parseSizeSpec(sizeSpec, svf);
      if (parsedSize) {
        width = parsedSize.width;
        height = parsedSize.height;
      }
    }
    let x = fallbackRect ? Math.round(fallbackRect.x) : Math.round(svf.x + (svf.width - width) / 2);
    let y = fallbackRect ? Math.round(fallbackRect.y) : Math.round(svf.y + (svf.height - height) / 2);
    if (posSpec) {
      const parsedPos = parsePosSpec(posSpec, svf, width, height, Math.max(8, CONFIG.GAP));
      if (parsedPos) {
        x = parsedPos.x;
        y = parsedPos.y;
      }
    } else {
      x = Math.max(svf.x, Math.min(svf.x + svf.width - width, x));
      y = Math.max(svf.y, Math.min(svf.y + svf.height - height, y));
    }
    return { x, y, width, height };
  }
  function resolveRuleFloatRectForHash(hash, scr, fallbackRect) {
    if (STATE.windowRules.length === 0) return null;
    const meta = STATE.windows[hash];
    if (!meta) return null;
    const info = {
      appName: meta.appName || "",
      bundleId: meta.bundleId || null,
      title: meta.rawTitle || meta.title || (meta.win ? safeWindowTitle(meta.win) : "")
    };
    const matched = findMatchingRulesForInfo(info);
    if (matched.length === 0) return null;
    const combined = mergeRuleActions(matched);
    return resolveRuleFloatRectFromActions(combined, scr, fallbackRect);
  }
  function resolveRulePseudotileRectForHash(hash, frameRect) {
    if (STATE.windowRules.length === 0) return null;
    const meta = STATE.windows[hash];
    if (!meta) return null;
    const info = {
      appName: meta.appName || "",
      bundleId: meta.bundleId || null,
      title: meta.rawTitle || meta.title || (meta.win ? safeWindowTitle(meta.win) : "")
    };
    const matched = findMatchingRulesForInfo(info);
    if (matched.length === 0) return null;
    const combined = mergeRuleActions(matched);
    const sizeSpec = combined.sizeP || combined.size;
    const posSpec = combined.posP || combined.pos;
    if (!sizeSpec && !posSpec) return null;
    let width = meta.floatRect && meta.floatRect.width >= 100 ? Math.min(meta.floatRect.width, frameRect.width) : Math.round(frameRect.width * 0.65);
    let height = meta.floatRect && meta.floatRect.height >= 60 ? Math.min(meta.floatRect.height, frameRect.height) : Math.round(frameRect.height * 0.65);
    if (sizeSpec) {
      const parsedSize = parseSizeSpec(sizeSpec, frameRect);
      if (parsedSize) {
        width = parsedSize.width;
        height = parsedSize.height;
      }
    }
    let x = frameRect.x + Math.max(0, Math.round((frameRect.width - width) / 2));
    let y = frameRect.y + Math.max(0, Math.round((frameRect.height - height) / 2));
    if (posSpec) {
      const parsedPos = parsePosSpec(posSpec, frameRect, width, height, Math.max(0, CONFIG.GAP));
      if (parsedPos) {
        x = parsedPos.x;
        y = parsedPos.y;
      }
    }
    return {
      rect: { x, y, width, height },
      hasSize: Boolean(sizeSpec),
      hasPos: Boolean(posSpec)
    };
  }
  function applyCombinedActionsToWindow(win, hash, actions, isNewWindow) {
    if (actions.manage === false) {
      detachWindowEverywhere(hash);
      STATE.floating.delete(hash);
      STATE.pseudotiled.delete(hash);
      STATE.pinnedWindows.delete(hash);
      return "unmanaged";
    }
    captureWindowSnapshotIfNeeded(hash);
    const scr = win.screen() || currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return "applied";
    const meta = STATE.windows[hash];
    const wantFloating = actions.floating === true || actions.pin === true;
    const wantTiled = actions.floating === false && actions.pin !== true;
    let targetWs = null;
    if (actions.tag) {
      targetWs = resolveWorkspaceByTag(ss.workspaces, actions.tag);
    }
    if (actions.scratchpad === true) {
      detachWindowEverywhere(hash);
      STATE.floating.delete(hash);
      const spFrame = findFrameById(ss.scratchpad.root, ss.scratchpad.activeFrameId) || getLeafFrames(ss.scratchpad.root)[0];
      attachWindowToTargetContainer(
        win,
        ss.scratchpad,
        boxToRect(scr.flippedVisibleFrame(), ss.scratchpad.box),
        {
          targetTiledFrame: spFrame,
          forceTiled: wantTiled,
          focusWindow: actions.focus === true
        }
      );
      if (actions.focus === true) {
        ss.scratchpad.visible = true;
        ss.scratchpad.focused = true;
      }
    } else if (wantFloating) {
      const destWs = targetWs || ss.workspaces[ss.activeWsIndex];
      const wsIdx = destWs ? destWs.index : ss.activeWsIndex;
      let initRect = meta?.floatRect || null;
      if (!initRect) {
        try {
          const live = win.frame();
          if (live && live.width >= 100 && live.height >= 60) {
            initRect = { ...live };
          }
        } catch (e) {
        }
      }
      const resolvedRuleRect = resolveRuleFloatRectFromActions(actions, scr, initRect);
      const finalRect = resolvedRuleRect || initRect || {
        x: Math.round(scr.flippedVisibleFrame().x + scr.flippedVisibleFrame().width * 0.18),
        y: Math.round(scr.flippedVisibleFrame().y + scr.flippedVisibleFrame().height * 0.15),
        width: Math.round(scr.flippedVisibleFrame().width * 0.64),
        height: Math.round(scr.flippedVisibleFrame().height * 0.68)
      };
      if (STATE.fakeNotionWM && destWs) {
        const floatFrames = ensureContainerFloatingFrames(destWs);
        const ff = createFloatingFrameNode(finalRect);
        floatFrames.push(ff);
        attachWindowToFrame(win, ff);
        if (actions.focus !== false) {
          destWs.activeFloatingFrameId = ff.id;
          recordWindowFocus(hash);
        }
      } else {
        detachWindowEverywhere(hash);
        STATE.floating.add(hash);
      }
      if (meta) {
        meta.floatRect = { ...finalRect };
        meta.pseudoFloatRect = { ...finalRect };
        if (!meta.lastPlacement) {
          meta.lastPlacement = {
            screenId: ss.screenId,
            isScratchpad: false,
            wsIndex: wsIdx,
            frameId: ""
          };
        }
        if (resolvedRuleRect) {
          try {
            win.setFrame(resolvedRuleRect);
            meta.lastAppliedRect = { ...resolvedRuleRect };
          } catch (e) {
          }
        }
      }
    } else if (targetWs) {
      detachWindowEverywhere(hash);
      STATE.floating.delete(hash);
      const targetFrame = findFrameById(targetWs.root, targetWs.activeFrameId) || getLeafFrames(targetWs.root)[0];
      const wsBounds = getEffectivePhysicalBounds(ss, scr.flippedVisibleFrame(), scr);
      attachWindowToTargetContainer(win, targetWs, wsBounds, {
        targetTiledFrame: targetFrame,
        forceTiled: wantTiled,
        focusWindow: actions.focus !== false
      });
    } else if (wantTiled || isNewWindow && !findWindowLocation(hash)) {
      const loc = findWindowLocation(hash);
      if (!loc || loc.type === "floating" || loc.type === "floating_frame") {
        detachWindowEverywhere(hash);
        STATE.floating.delete(hash);
        const ctx = getActiveTreeContext(scr);
        const container = ctx.isScratchpad ? ctx.screenState.scratchpad : ctx.workspace;
        const targetFrame = findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root)[0] || null;
        attachWindowToTargetContainer(win, container, ctx.bounds, {
          targetTiledFrame: targetFrame,
          forceTiled: wantTiled,
          focusWindow: actions.focus !== false
        });
      }
    }
    if (actions.pseudotile === true) {
      STATE.pseudotiled.add(hash);
      if (meta) meta.lastAppliedRect = null;
    } else if (actions.pseudotile === false) {
      STATE.pseudotiled.delete(hash);
      if (meta) meta.lastAppliedRect = null;
    }
    const curLoc = findWindowLocation(hash);
    const isInFloatingContainer = Boolean(
      curLoc && curLoc.type === "floating_frame" || curLoc && curLoc.type === "workspace" && curLoc.workspace.floating || curLoc && curLoc.type === "scratchpad" && curLoc.screenState.scratchpad.floating
    );
    if (!wantFloating && (STATE.floating.has(hash) || isInFloatingContainer)) {
      const fallbackRect = meta?.floatRect || (() => {
        try {
          return win.frame();
        } catch (e) {
          return null;
        }
      })();
      const ruleFloatRect = resolveRuleFloatRectFromActions(actions, scr, fallbackRect);
      if (ruleFloatRect) {
        try {
          win.setFrame(ruleFloatRect);
          if (meta) {
            if (curLoc && curLoc.type === "floating_frame") {
              if (STATE.pseudotiled.has(hash)) {
                meta.pseudoFloatRect = { ...ruleFloatRect };
              } else {
                curLoc.frame.floatRect = { ...ruleFloatRect };
                meta.floatRect = { ...ruleFloatRect };
              }
            } else {
              meta.floatRect = { ...ruleFloatRect };
            }
            meta.lastAppliedRect = { ...ruleFloatRect };
          }
        } catch (e) {
        }
      }
    } else if (STATE.pseudotiled.has(hash) && (actions.sizeP || actions.size || actions.posP || actions.pos)) {
      if (meta) {
        if (actions.sizeP || actions.size) meta.floatRect = null;
        meta.lastAppliedRect = null;
      }
    }
    if (actions.pin === true) {
      STATE.pinnedWindows.add(hash);
    } else if (actions.pin === false) {
      STATE.pinnedWindows.delete(hash);
    }
    if (actions.shade === true) {
      STATE.shaded.add(hash);
    } else if (actions.shade === false) {
      STATE.shaded.delete(hash);
    }
    if (targetWs && actions.switchtag === true && ss.activeWsIndex !== targetWs.index) {
      switchToWorkspace(targetWs.index);
    }
    if (actions.focus === true && !isNewWindow) {
      try {
        setEventGuard(180);
        win.focus();
        win.raise();
      } catch (e) {
      }
    }
    return "applied";
  }
  function consumeOnceRules(matchedRules) {
    const onceIds = new Set(matchedRules.filter((r) => r.actions.once === true).map((r) => r.id));
    if (onceIds.size === 0) return;
    STATE.windowRules = STATE.windowRules.filter((r) => !onceIds.has(r.id));
    saveUserPrefs();
  }
  function applyRulesToNewWindow(win, hash) {
    if (!STATE.rulesAutoApply || STATE.windowRules.length === 0) return "none";
    const meta = STATE.windows[hash];
    const info = {
      appName: meta?.appName || "",
      bundleId: meta?.bundleId || null,
      title: meta?.rawTitle || meta?.title || safeWindowTitle(win)
    };
    const matched = findMatchingRulesForInfo(info);
    if (matched.length === 0) return "none";
    const combined = mergeRuleActions(matched);
    const res = applyCombinedActionsToWindow(win, hash, combined, true);
    consumeOnceRules(matched);
    if (res === "unmanaged") {
      return "unmanaged";
    }
    const scr = win.screen() || currentScreen();
    const shouldFocus = combined.focus !== false;
    applyLayout(scr, {
      forceResize: true,
      raiseAll: true,
      raiseActive: shouldFocus,
      focusActive: shouldFocus
    });
    const postLoc = findWindowLocation(hash);
    if (STATE.parked.has(hash) || postLoc && postLoc.type === "workspace" && !getVisibleWorkspaceIndices(postLoc.screenState).has(postLoc.workspace.index) || postLoc && postLoc.type === "floating_frame" && (postLoc.isScratchpad ? !postLoc.screenState.scratchpad.visible : !postLoc.workspace || !getVisibleWorkspaceIndices(postLoc.screenState).has(postLoc.workspace.index)) || postLoc && postLoc.type === "scratchpad" && !postLoc.screenState.scratchpad.visible) {
      markWindowUrgent(hash, "spawn");
    }
    return "handled";
  }
  function selectRulesByFilter(filterArg, curInfo) {
    const trimmed = (filterArg || "").trim();
    if (!trimmed) {
      return { ok: true, rules: [...STATE.windowRules] };
    }
    const info = curInfo || getCurrentWindowInfo();
    const tokens = tokenizeRuleArgs(trimmed);
    const ruleIndices = [];
    const match = {};
    for (const tok of tokens) {
      if (/^\d+$/.test(tok)) {
        ruleIndices.push(parseInt(tok, 10));
        continue;
      }
      const eqIdx = tok.indexOf("=");
      if (eqIdx > 0) {
        const kRaw = tok.slice(0, eqIdx).trim().toLowerCase();
        const vRaw = tok.slice(eqIdx + 1).trim();
        const mf = MATCH_KEYWORD_MAP[kRaw];
        if (mf && vRaw) {
          match[mf] = vRaw;
          continue;
        }
        return { ok: false, rules: [], error: `Unknown filter token "${tok}"` };
      }
      const bare = tryConsumeBareMatcher(tok, match, info);
      if (bare.consumed) {
        if (bare.error) return { ok: false, rules: [], error: bare.error };
        continue;
      }
      return { ok: false, rules: [], error: `Unknown filter token "${tok}"` };
    }
    const idxs = resolveTargetRuleIndices(ruleIndices, match);
    return { ok: true, rules: idxs.map((i) => STATE.windowRules[i]) };
  }
  function applyRulesToOpenWindows(filterArg, curInfo) {
    const trimmed = (filterArg || "").trim();
    if (trimmed && isWorkspaceUnruleInput(trimmed)) {
      return applyWorkspaceRulesFiltered(trimmed);
    }
    if (STATE.windowRules.length === 0 && STATE.workspaceRules.length === 0) {
      return { ok: false, message: "No window or workspace rules defined" };
    }
    let wsAppliedCount = 0;
    if (!trimmed && STATE.workspaceRules.length > 0) {
      wsAppliedCount = applyAllWorkspaceRulesAcrossScreens();
    }
    if (STATE.windowRules.length === 0) {
      return {
        ok: true,
        message: wsAppliedCount > 0 ? `Applied workspace rules to ${wsAppliedCount} workspace${wsAppliedCount === 1 ? "" : "s"}` : "No workspaces matched the workspace rules"
      };
    }
    const sel = selectRulesByFilter(filterArg, curInfo);
    if (!sel.ok) return { ok: false, message: sel.error || "Invalid filter" };
    if (sel.rules.length === 0 && wsAppliedCount === 0) {
      return { ok: false, message: "No matching rules to apply" };
    }
    const affectedScreens = /* @__PURE__ */ new Set();
    let appliedCount = 0;
    const firedRules = [];
    for (const key of Object.keys(STATE.windows)) {
      const hash = Number(key);
      const meta = STATE.windows[hash];
      if (!meta || !meta.win) continue;
      let liveWin = meta.win;
      try {
        if (!liveWin.isVisible() && !STATE.parked.has(hash)) continue;
      } catch (e) {
        continue;
      }
      const info = {
        appName: meta.appName || "",
        bundleId: meta.bundleId || null,
        title: meta.rawTitle || meta.title || safeWindowTitle(liveWin)
      };
      const matched = sel.rules.filter((r) => doesRuleMatchInfo(r, info));
      if (matched.length === 0) continue;
      const combined = mergeRuleActions(matched);
      applyCombinedActionsToWindow(liveWin, hash, combined, false);
      firedRules.push(...matched);
      appliedCount++;
      try {
        const scr = liveWin.screen() || currentScreen();
        if (scr) affectedScreens.add(scr);
      } catch (e) {
      }
    }
    consumeOnceRules(firedRules);
    for (const scr of affectedScreens) {
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: false });
    }
    return {
      ok: true,
      message: appliedCount > 0 || wsAppliedCount > 0 ? [
        appliedCount > 0 ? `${appliedCount} window${appliedCount === 1 ? "" : "s"}` : "",
        wsAppliedCount > 0 ? `${wsAppliedCount} workspace${wsAppliedCount === 1 ? "" : "s"}` : ""
      ].filter(Boolean).join(" + ").replace(/^/, "Applied rules to ") : "No open windows matched the selected rule(s)"
    };
  }
  function unapplyRulesFromOpenWindows(filterArg, curInfo) {
    const trimmed = (filterArg || "").trim();
    if (trimmed && isWorkspaceUnruleInput(trimmed)) {
      return unapplyWorkspaceRulesFiltered(trimmed);
    }
    let wsRevertedCount = 0;
    if (!trimmed) {
      wsRevertedCount = unapplyAllWorkspaceRulesAcrossScreens();
    }
    let filterRules = null;
    if (trimmed) {
      const sel = selectRulesByFilter(trimmed, curInfo);
      if (!sel.ok) return { ok: false, message: sel.error || "Invalid filter" };
      if (sel.rules.length === 0) return { ok: false, message: "No matching rules to unapply" };
      filterRules = sel.rules;
    }
    const affectedScreens = /* @__PURE__ */ new Set();
    let revertedCount = 0;
    for (const key of Object.keys(STATE.windows)) {
      const hash = Number(key);
      const meta = STATE.windows[hash];
      if (!meta || !meta.win) continue;
      const info = {
        appName: meta.appName || "",
        bundleId: meta.bundleId || null,
        title: meta.rawTitle || meta.title || safeWindowTitle(meta.win)
      };
      const snap = STATE.ruleAppliedSnapshots[hash];
      const matchingRules = (filterRules || STATE.windowRules).filter(
        (r) => doesRuleMatchInfo(r, info)
      );
      if (!snap && matchingRules.length === 0) continue;
      if (filterRules && matchingRules.length === 0) continue;
      const scr = meta.win.screen() || currentScreen();
      const ss = getScreenState(scr);
      if (!scr || !ss) continue;
      if (snap) {
        if (snap.wasPseudotiled) STATE.pseudotiled.add(hash);
        else STATE.pseudotiled.delete(hash);
        if (snap.wasShaded) STATE.shaded.add(hash);
        else STATE.shaded.delete(hash);
        if (snap.wasPinned) STATE.pinnedWindows.add(hash);
        else STATE.pinnedWindows.delete(hash);
        if (snap.wasFloating) {
          detachWindowEverywhere(hash);
          STATE.floating.add(hash);
          if (snap.floatRect) meta.floatRect = { ...snap.floatRect };
        } else if (snap.wasScratchpad) {
          detachWindowEverywhere(hash);
          STATE.floating.delete(hash);
          const spFrame = snap.frameId && findFrameById(ss.scratchpad.root, snap.frameId) || getLeafFrames(ss.scratchpad.root)[0];
          if (spFrame) attachWindowToFrame(meta.win, spFrame);
        } else {
          detachWindowEverywhere(hash);
          STATE.floating.delete(hash);
          const targetWs = snap.wsIndex !== null && ss.workspaces[snap.wsIndex] || getActiveWorkspace(ss);
          const targetFrame = snap.frameId && findFrameById(targetWs.root, snap.frameId) || findFrameById(targetWs.root, targetWs.activeFrameId) || getLeafFrames(targetWs.root)[0];
          if (targetFrame) {
            attachWindowToFrame(meta.win, targetFrame);
            normalizeFrameTabsAndScroll(targetFrame);
          }
        }
        delete STATE.ruleAppliedSnapshots[hash];
      } else {
        const combined = mergeRuleActions(matchingRules);
        if (combined.pseudotile) STATE.pseudotiled.delete(hash);
        if (combined.shade) STATE.shaded.delete(hash);
        if (combined.pin) STATE.pinnedWindows.delete(hash);
        if (combined.floating || combined.pin || combined.scratchpad) {
          detachWindowEverywhere(hash);
          STATE.floating.delete(hash);
          const ws = getActiveWorkspace(ss);
          const targetFrame = findFrameById(ws.root, ws.activeFrameId) || getLeafFrames(ws.root)[0];
          if (targetFrame) {
            attachWindowToFrame(meta.win, targetFrame);
            normalizeFrameTabsAndScroll(targetFrame);
          }
        }
      }
      affectedScreens.add(scr);
      revertedCount++;
    }
    for (const scr of affectedScreens) {
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: false });
    }
    return {
      ok: true,
      message: revertedCount > 0 || wsRevertedCount > 0 ? [
        revertedCount > 0 ? `${revertedCount} window${revertedCount === 1 ? "" : "s"}` : "",
        wsRevertedCount > 0 ? `${wsRevertedCount} workspace${wsRevertedCount === 1 ? "" : "s"}` : ""
      ].filter(Boolean).join(" + ").replace(/^/, "Unapplied rules from ") : "No open windows or workspaces had applied rules to revert"
    };
  }
  var ALL_WS_RULE_ACTION_KEYS = [
    "preset",
    "layout",
    "ratio",
    "floating"
  ];
  var WS_ACTION_ALIASES = {
    preset: "preset",
    split: "preset",
    layout: "layout",
    ratio: "ratio",
    floating: "floating",
    float: "floating",
    "ws-float": "floating",
    wsfloat: "floating"
  };
  var VALID_LAYOUT_MAP = {
    v: "vertical",
    vertical: "vertical",
    h: "horizontal",
    horizontal: "horizontal",
    m: "max",
    max: "max",
    g: "grid",
    grid: "grid"
  };
  var VALID_PRESETS = /* @__PURE__ */ new Set(["full", "half", "third", "middle", "3col"]);
  function getCurrentWorkspaceRuleInfo() {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) {
      return { target: "1", label: "WS 1", layout: "vertical", frameCount: 1, isFloating: false };
    }
    if (ss.scratchpad.visible && ss.scratchpad.focused) {
      const frames2 = getLeafFrames(ss.scratchpad.root);
      const af2 = findFrameById(ss.scratchpad.root, ss.scratchpad.activeFrameId) || frames2[0];
      return {
        target: "sp",
        label: "Scratchpad",
        layout: af2 && af2.layout || "vertical",
        frameCount: frames2.length,
        isFloating: Boolean(ss.scratchpad.floating)
      };
    }
    const ws = getActiveWorkspace(ss);
    const frames = getLeafFrames(ws.root);
    const af = findFrameById(ws.root, ws.activeFrameId) || frames[0];
    return {
      target: String(ws.index + 1),
      label: ws.name,
      layout: af && af.layout || "vertical",
      frameCount: frames.length,
      isFloating: Boolean(ws.floating)
    };
  }
  function normalizeWsTarget(raw) {
    const t = raw.trim().toLowerCase();
    if (t === "all" || t === "*") return "*";
    if (t === "sp" || t === "scratchpad") return "sp";
    return raw.trim();
  }
  function formatWorkspaceRuleActions(actions) {
    const parts = [];
    if (actions.preset !== void 0) parts.push(`preset=${actions.preset}`);
    if (actions.layout !== void 0) parts.push(`layout=${actions.layout}`);
    if (actions.ratio !== void 0) parts.push(`ratio=${actions.ratio}`);
    if (actions.floating !== void 0) parts.push(`floating=${actions.floating ? "on" : "off"}`);
    return parts.join(" ");
  }
  function formatWorkspaceRuleSummary(rule) {
    return `ws=${quoteIfNeeded(rule.target)}  →  ${formatWorkspaceRuleActions(rule.actions)}`;
  }
  function isWorkspaceRuleInput(rawArgs) {
    const tokens = tokenizeRuleArgs(rawArgs);
    if (tokens.length === 0) return false;
    let hasWindowMatcher = false;
    let hasWsSignal = false;
    for (const tok of tokens) {
      const low = tok.toLowerCase();
      const eq = low.indexOf("=");
      const k = eq > 0 ? low.slice(0, eq) : low;
      if (k === "class" || k === "app" || k === "bundle_id" || k === "bundle" || k === "title" || k.includes("/")) {
        hasWindowMatcher = true;
      }
      if (k === "ws" || k === "workspace" || k === "preset" || k === "split" || k === "layout" || k === "ratio" || k === "ws-float" || k === "wsfloat" || eq < 0 && (low === "sp" || low === "scratchpad")) {
        hasWsSignal = true;
      }
    }
    return hasWsSignal && !hasWindowMatcher;
  }
  function isWorkspaceUnruleInput(rawArgs) {
    const tokens = tokenizeRuleArgs(rawArgs);
    if (tokens.length === 0) return false;
    let hasWindowMatcher = false;
    let hasWsTarget = false;
    for (const tok of tokens) {
      const low = tok.toLowerCase();
      const eq = low.indexOf("=");
      const k = eq > 0 ? low.slice(0, eq) : low;
      if (k === "class" || k === "app" || k === "bundle_id" || k === "bundle" || k === "title" || k.includes("/")) {
        hasWindowMatcher = true;
      }
      if (/^w\d+$/i.test(low) || k === "ws" || k === "workspace" || k === "preset" || k === "split" || k === "layout" || k === "ratio" || k === "ws-float" || k === "wsfloat" || eq < 0 && (low === "sp" || low === "scratchpad")) {
        hasWsTarget = true;
      }
    }
    return hasWsTarget && !hasWindowMatcher;
  }
  function parseWorkspaceRuleArgs(rawArgs) {
    const curWs = getCurrentWorkspaceRuleInfo();
    const tokens = tokenizeRuleArgs(rawArgs);
    let target = "";
    const actions = {};
    for (const tok of tokens) {
      const low = tok.toLowerCase();
      const eqIdx = tok.indexOf("=");
      if (eqIdx > 0) {
        const kRaw = tok.slice(0, eqIdx).trim().toLowerCase();
        const vRaw = tok.slice(eqIdx + 1).trim();
        if (!vRaw) {
          return { ok: false, target, actions, error: `Missing value for "${kRaw}="` };
        }
        if (kRaw === "ws" || kRaw === "workspace" || kRaw === "tag") {
          target = normalizeWsTarget(vRaw);
          continue;
        }
        const actKey = WS_ACTION_ALIASES[kRaw];
        if (!actKey) {
          return { ok: false, target, actions, error: `Unknown workspace rule key "${kRaw}"` };
        }
        if (actKey === "layout") {
          const mapped = VALID_LAYOUT_MAP[vRaw.toLowerCase()];
          if (!mapped) {
            return { ok: false, target, actions, error: `Invalid layout "${vRaw}" (vertical|horizontal|max|grid)` };
          }
          actions.layout = mapped;
        } else if (actKey === "preset") {
          const pv = vRaw.toLowerCase();
          if (!VALID_PRESETS.has(pv)) {
            return { ok: false, target, actions, error: `Invalid preset "${vRaw}" (full|half|third|middle|3col)` };
          }
          actions.preset = pv;
        } else if (actKey === "ratio") {
          const n = parseInt(vRaw.replace(/%$/, ""), 10);
          if (isNaN(n) || n < 10 || n > 90) {
            return { ok: false, target, actions, error: `Invalid ratio "${vRaw}" (use 10..90)` };
          }
          actions.ratio = n;
        } else if (actKey === "floating") {
          const b = parseBoolVal(vRaw);
          if (b === null) {
            return { ok: false, target, actions, error: `Invalid boolean for ${kRaw}="${vRaw}" (use on/off)` };
          }
          actions.floating = b;
        }
        continue;
      }
      if (low === "ws" || low === "workspace") {
        target = curWs.target;
        continue;
      }
      if (low === "sp" || low === "scratchpad") {
        target = "sp";
        continue;
      }
      if (low === "floating" || low === "float" || low === "ws-float" || low === "wsfloat") {
        actions.floating = true;
        continue;
      }
      return {
        ok: false,
        target,
        actions,
        error: `Unknown workspace rule token "${tok}" (use ws[=<#|sp|*>], preset=, layout=, ratio=, floating=on|off)`
      };
    }
    if (!target) {
      target = curWs.target;
    }
    if (Object.keys(actions).length === 0) {
      return {
        ok: false,
        target,
        actions,
        error: "Specify at least one workspace attribute (preset=, layout=, ratio=, floating=on|off)"
      };
    }
    return { ok: true, target, actions };
  }
  function executeWorkspaceRuleCommand(rawArgs) {
    const parsed = parseWorkspaceRuleArgs(rawArgs);
    if (!parsed.ok) {
      return { ok: false, message: parsed.error || "Invalid workspace rule" };
    }
    const normTarget = parsed.target.toLowerCase();
    const existingIdx = STATE.workspaceRules.findIndex((r) => r.target.toLowerCase() === normTarget);
    if (existingIdx >= 0) {
      const existing = STATE.workspaceRules[existingIdx];
      existing.actions = { ...existing.actions, ...parsed.actions };
      saveUserPrefs();
      return {
        ok: true,
        message: `Updated workspace rule W${existingIdx + 1}: ${formatWorkspaceRuleSummary(existing)}`
      };
    }
    const newRule = {
      id: `WR${Date.now().toString(36)}_${ruleIdCounter++}`,
      target: parsed.target,
      actions: parsed.actions
    };
    STATE.workspaceRules.push(newRule);
    saveUserPrefs();
    return {
      ok: true,
      message: `Added workspace rule W${STATE.workspaceRules.length}: ${formatWorkspaceRuleSummary(newRule)}`
    };
  }
  function parseWorkspaceUnruleArgs(rawArgs) {
    const curWs = getCurrentWorkspaceRuleInfo();
    const tokens = tokenizeRuleArgs(rawArgs);
    const ruleIndices = [];
    let target = null;
    const attrKeys = [];
    let clearFlag = false;
    for (const tok of tokens) {
      const low = tok.toLowerCase();
      if (low === "clear" || low === "all") {
        clearFlag = true;
        continue;
      }
      const wNum = low.match(/^w(\d+)$/);
      if (wNum) {
        ruleIndices.push(parseInt(wNum[1], 10));
        continue;
      }
      const eqIdx = tok.indexOf("=");
      if (eqIdx > 0) {
        const k = tok.slice(0, eqIdx).trim().toLowerCase();
        const v = tok.slice(eqIdx + 1).trim();
        if ((k === "ws" || k === "workspace" || k === "tag") && v) {
          target = normalizeWsTarget(v);
          continue;
        }
        const ak2 = WS_ACTION_ALIASES[k];
        if (ak2) {
          if (!attrKeys.includes(ak2)) attrKeys.push(ak2);
          continue;
        }
        return { ok: false, clearAllWs: false, clearRule: false, ruleIndices, target, attrKeys, error: `Unknown token "${tok}"` };
      }
      if (low === "ws" || low === "workspace") {
        target = curWs.target;
        continue;
      }
      if (low === "sp" || low === "scratchpad") {
        target = "sp";
        continue;
      }
      const ak = WS_ACTION_ALIASES[low];
      if (ak) {
        if (!attrKeys.includes(ak)) attrKeys.push(ak);
        continue;
      }
      return { ok: false, clearAllWs: false, clearRule: false, ruleIndices, target, attrKeys, error: `Unknown token "${tok}"` };
    }
    if (ruleIndices.length === 0 && !target) {
      if (clearFlag) {
        return { ok: true, clearAllWs: true, clearRule: true, ruleIndices, target, attrKeys };
      }
      return {
        ok: false,
        clearAllWs: false,
        clearRule: false,
        ruleIndices,
        target,
        attrKeys,
        error: "Specify w#, ws, or ws=<#> (e.g. unrule w1 layout, unrule ws=2 clear)"
      };
    }
    return {
      ok: true,
      clearAllWs: false,
      clearRule: clearFlag || attrKeys.length === 0,
      ruleIndices,
      target,
      attrKeys
    };
  }
  function resolveTargetWorkspaceRuleIndices(ruleIndices, target) {
    const out = /* @__PURE__ */ new Set();
    for (const num of ruleIndices) {
      if (num >= 1 && num <= STATE.workspaceRules.length) out.add(num - 1);
    }
    if (target) {
      const tLow = target.toLowerCase();
      STATE.workspaceRules.forEach((r, idx) => {
        if (r.target.toLowerCase() === tLow) out.add(idx);
      });
    }
    return Array.from(out).sort((a, b) => a - b);
  }
  function executeWorkspaceUnruleCommand(rawArgs) {
    const parsed = parseWorkspaceUnruleArgs(rawArgs);
    if (!parsed.ok) return { ok: false, message: parsed.error || "Invalid workspace unrule syntax" };
    if (parsed.clearAllWs) {
      const c = STATE.workspaceRules.length;
      STATE.workspaceRules = [];
      saveUserPrefs();
      return { ok: true, message: `Cleared all ${c} workspace rule${c === 1 ? "" : "s"}` };
    }
    const targetIdxs = resolveTargetWorkspaceRuleIndices(parsed.ruleIndices, parsed.target);
    if (targetIdxs.length === 0) return { ok: false, message: "No matching workspace rule found" };
    if (parsed.clearRule) {
      const del = new Set(targetIdxs);
      STATE.workspaceRules = STATE.workspaceRules.filter((_, idx) => !del.has(idx));
      saveUserPrefs();
      return { ok: true, message: `Removed ${targetIdxs.length} workspace rule${targetIdxs.length === 1 ? "" : "s"}` };
    }
    let removedAttrs = 0;
    let removedRules = 0;
    const toDelete = /* @__PURE__ */ new Set();
    for (const idx of targetIdxs) {
      const r = STATE.workspaceRules[idx];
      for (const k of parsed.attrKeys) {
        if (r.actions[k] !== void 0) {
          delete r.actions[k];
          removedAttrs++;
        }
      }
      if (Object.keys(r.actions).length === 0) {
        toDelete.add(idx);
        removedRules++;
      }
    }
    if (toDelete.size > 0) {
      STATE.workspaceRules = STATE.workspaceRules.filter((_, idx) => !toDelete.has(idx));
    }
    if (removedAttrs === 0) {
      return { ok: false, message: `Matched workspace rule(s) did not have: ${parsed.attrKeys.join(", ")}` };
    }
    saveUserPrefs();
    return {
      ok: true,
      message: removedRules > 0 ? `Removed ${parsed.attrKeys.join(", ")} (deleted ${removedRules} empty workspace rule${removedRules === 1 ? "" : "s"})` : `Removed ${parsed.attrKeys.join(", ")} from ${targetIdxs.length} workspace rule${targetIdxs.length === 1 ? "" : "s"}`
    };
  }
  function buildPresetTree(preset, prefix, defaultLayout) {
    const mkFrame = () => {
      const f = createFrameNode(prefix);
      if (defaultLayout) f.layout = defaultLayout;
      return f;
    };
    if (preset === "full") {
      return mkFrame();
    }
    if (preset === "half") {
      return {
        id: nextNodeId("S"),
        type: "split",
        dir: "v",
        ratio: 0.5,
        first: mkFrame(),
        second: mkFrame()
      };
    }
    if (preset === "third") {
      return {
        id: nextNodeId("S"),
        type: "split",
        dir: "v",
        ratio: 0.25,
        first: mkFrame(),
        second: mkFrame()
      };
    }
    if (preset === "middle") {
      return {
        id: nextNodeId("S"),
        type: "split",
        dir: "v",
        ratio: 0.2,
        first: mkFrame(),
        second: {
          id: nextNodeId("S"),
          type: "split",
          dir: "v",
          ratio: 0.75,
          first: mkFrame(),
          second: mkFrame()
        }
      };
    }
    return {
      id: nextNodeId("S"),
      type: "split",
      dir: "v",
      ratio: 0.33,
      first: mkFrame(),
      second: {
        id: nextNodeId("S"),
        type: "split",
        dir: "v",
        ratio: 0.5,
        first: mkFrame(),
        second: mkFrame()
      }
    };
  }
  function doesWsRuleMatchWorkspace(rule, ws) {
    const t = rule.target.toLowerCase();
    if (t === "*") return true;
    if (t === "sp" || t === "scratchpad") return false;
    if (/^\d+$/.test(t)) return parseInt(t, 10) - 1 === ws.index;
    return ws.name.toLowerCase() === t || ws.name.toLowerCase().includes(t);
  }
  function mergeWsActions(rules) {
    const combined = {};
    for (const r of rules) {
      if (r.target === "*") Object.assign(combined, r.actions);
    }
    for (const r of rules) {
      if (r.target !== "*") Object.assign(combined, r.actions);
    }
    return combined;
  }
  function applyActionsToContainer(container, snapKey, prefix, actions) {
    if (!STATE.wsRuleAppliedSnapshots[snapKey]) {
      const frameLayouts = {};
      for (const f of getLeafFrames(container.root)) {
        frameLayouts[f.id] = f.layout;
      }
      STATE.wsRuleAppliedSnapshots[snapKey] = {
        wasFloating: Boolean(container.floating),
        frameLayouts,
        rootRatio: container.root.type === "split" ? container.root.ratio : null
      };
    }
    if (actions.preset) {
      const existingHashes = [];
      for (const f of getLeafFrames(container.root)) {
        for (const h of f.tabs) {
          if (!existingHashes.includes(h)) existingHashes.push(h);
        }
      }
      const newRoot = buildPresetTree(actions.preset, prefix, actions.layout);
      const leaves = getLeafFrames(newRoot);
      if (leaves.length > 0) {
        existingHashes.forEach((h, idx) => {
          const dest = leaves[Math.min(idx, leaves.length - 1)];
          dest.tabs.push(h);
          if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
        });
        for (const l of leaves) normalizeFrameTabsAndScroll(l);
        container.activeFrameId = leaves[0].id;
      }
      container.root = newRoot;
      container.zoomed = false;
    }
    if (actions.layout) {
      for (const f of getLeafFrames(container.root)) {
        f.layout = actions.layout;
        for (const h of f.tabs) {
          if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
        }
      }
    }
    if (actions.ratio !== void 0 && container.root.type === "split") {
      container.root.ratio = Math.min(0.9, Math.max(0.1, actions.ratio / 100));
      for (const f of getLeafFrames(container.root)) {
        for (const h of f.tabs) {
          if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
        }
      }
    }
    if (actions.floating !== void 0) {
      container.floating = actions.floating;
      for (const f of getLeafFrames(container.root)) {
        for (const h of f.tabs) {
          if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
        }
      }
    }
  }
  function applyWorkspaceRulesForWorkspace(scr, ws) {
    if (STATE.workspaceRules.length === 0) return false;
    const matched = STATE.workspaceRules.filter((r) => doesWsRuleMatchWorkspace(r, ws));
    if (matched.length === 0) return false;
    const ss = getScreenState(scr);
    if (!ss) return false;
    const combined = mergeWsActions(matched);
    applyActionsToContainer(ws, `${ss.screenId}:ws:${ws.index}`, "F", combined);
    return true;
  }
  function applyWorkspaceRulesForScratchpad(scr) {
    if (STATE.workspaceRules.length === 0) return false;
    const matched = STATE.workspaceRules.filter((r) => r.target.toLowerCase() === "sp");
    if (matched.length === 0) return false;
    const ss = getScreenState(scr);
    if (!ss) return false;
    const combined = mergeWsActions(matched);
    applyActionsToContainer(ss.scratchpad, `${ss.screenId}:sp`, "SP", combined);
    return true;
  }
  function applyAllWorkspaceRulesAcrossScreens(filterRules) {
    const rules = filterRules || STATE.workspaceRules;
    if (rules.length === 0) return 0;
    let count = 0;
    for (const scr of Screen.all()) {
      const ss = getScreenState(scr);
      if (!ss) continue;
      let screenChanged = false;
      for (const ws of ss.workspaces) {
        const matched = rules.filter((r) => doesWsRuleMatchWorkspace(r, ws));
        if (matched.length > 0) {
          applyActionsToContainer(ws, `${ss.screenId}:ws:${ws.index}`, "F", mergeWsActions(matched));
          count++;
          screenChanged = true;
        }
      }
      const spMatched = rules.filter((r) => r.target.toLowerCase() === "sp");
      if (spMatched.length > 0) {
        applyActionsToContainer(ss.scratchpad, `${ss.screenId}:sp`, "SP", mergeWsActions(spMatched));
        count++;
        screenChanged = true;
      }
      if (screenChanged) {
        applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: false });
      }
    }
    return count;
  }
  function applyWorkspaceRulesFiltered(filterArg) {
    const parsed = parseWorkspaceUnruleArgs(filterArg);
    if (!parsed.ok) return { ok: false, message: parsed.error || "Invalid workspace filter" };
    const idxs = resolveTargetWorkspaceRuleIndices(parsed.ruleIndices, parsed.target);
    if (idxs.length === 0) return { ok: false, message: "No matching workspace rule to apply" };
    const selected = idxs.map((i) => STATE.workspaceRules[i]);
    const count = applyAllWorkspaceRulesAcrossScreens(selected);
    return {
      ok: true,
      message: count > 0 ? `Applied workspace rules to ${count} workspace${count === 1 ? "" : "s"}` : "No workspaces matched"
    };
  }
  function unapplyAllWorkspaceRulesAcrossScreens(filterRules) {
    let count = 0;
    for (const scr of Screen.all()) {
      const ss = getScreenState(scr);
      if (!ss) continue;
      let screenChanged = false;
      for (const ws of ss.workspaces) {
        const key = `${ss.screenId}:ws:${ws.index}`;
        const snap = STATE.wsRuleAppliedSnapshots[key];
        if (!snap) continue;
        if (filterRules && !filterRules.some((r) => doesWsRuleMatchWorkspace(r, ws))) continue;
        ws.floating = snap.wasFloating;
        for (const f of getLeafFrames(ws.root)) {
          if (snap.frameLayouts[f.id] !== void 0) f.layout = snap.frameLayouts[f.id];
          for (const h of f.tabs) {
            if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
          }
        }
        if (snap.rootRatio !== null && ws.root.type === "split") {
          ws.root.ratio = snap.rootRatio;
        }
        delete STATE.wsRuleAppliedSnapshots[key];
        count++;
        screenChanged = true;
      }
      const spKey = `${ss.screenId}:sp`;
      const spSnap = STATE.wsRuleAppliedSnapshots[spKey];
      if (spSnap && (!filterRules || filterRules.some((r) => r.target.toLowerCase() === "sp"))) {
        ss.scratchpad.floating = spSnap.wasFloating;
        for (const f of getLeafFrames(ss.scratchpad.root)) {
          if (spSnap.frameLayouts[f.id] !== void 0) f.layout = spSnap.frameLayouts[f.id];
        }
        if (spSnap.rootRatio !== null && ss.scratchpad.root.type === "split") {
          ss.scratchpad.root.ratio = spSnap.rootRatio;
        }
        delete STATE.wsRuleAppliedSnapshots[spKey];
        count++;
        screenChanged = true;
      }
      if (screenChanged) {
        applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: false });
      }
    }
    return count;
  }
  function unapplyWorkspaceRulesFiltered(filterArg) {
    const parsed = parseWorkspaceUnruleArgs(filterArg);
    if (!parsed.ok) return { ok: false, message: parsed.error || "Invalid workspace filter" };
    const idxs = resolveTargetWorkspaceRuleIndices(parsed.ruleIndices, parsed.target);
    if (idxs.length === 0) return { ok: false, message: "No matching workspace rule to unapply" };
    const selected = idxs.map((i) => STATE.workspaceRules[i]);
    const count = unapplyAllWorkspaceRulesAcrossScreens(selected);
    return {
      ok: true,
      message: count > 0 ? `Unapplied workspace rules from ${count} workspace${count === 1 ? "" : "s"}` : "No workspaces had applied rules to revert"
    };
  }
  function setRulesAutoApply(mode) {
    const m = (mode || "toggle").trim().toLowerCase();
    if (m === "on" || m === "true" || m === "1") {
      STATE.rulesAutoApply = true;
    } else if (m === "off" || m === "false" || m === "0") {
      STATE.rulesAutoApply = false;
    } else if (m === "toggle" || m === "") {
      STATE.rulesAutoApply = !STATE.rulesAutoApply;
    } else {
      return { ok: false, message: `Invalid autoapply option "${mode}" (use on, off, or toggle)` };
    }
    saveUserPrefs();
    return {
      ok: true,
      message: `Rule auto-apply: ${STATE.rulesAutoApply ? "ON (new windows match rules automatically)" : "OFF (manual apply only)"}`
    };
  }
  function getActiveKeysInactiveForFocusedWindow() {
    const empty = {
      mode: "none",
      disabledSpecs: /* @__PURE__ */ new Set(),
      disabledActions: /* @__PURE__ */ new Set(),
      exemptActions: /* @__PURE__ */ new Set(),
      exemptSpecs: /* @__PURE__ */ new Set()
    };
    if (STATE.windowRules.length === 0) return empty;
    const rulesWithKi = STATE.windowRules.filter(
      (r) => r.actions.keysInactive !== void 0 || r.actions.keysPanelEnable !== void 0
    );
    if (rulesWithKi.length === 0) return empty;
    let fw;
    try {
      fw = Window.focused();
    } catch (e) {
    }
    if (!fw) return empty;
    let appName = "";
    let bundleId = null;
    let title = "";
    try {
      const app = fw.app();
      if (app) {
        appName = app.name() || "";
        bundleId = app.bundleIdentifier() || null;
      }
      title = safeWindowTitle(fw);
    } catch (e) {
    }
    const matched = rulesWithKi.filter((r) => doesRuleMatchInfo(r, { appName, bundleId, title }));
    if (matched.length === 0) return empty;
    let disableAll = false;
    const disabledSpecs = /* @__PURE__ */ new Set();
    const disabledActions = /* @__PURE__ */ new Set();
    const exemptActions = /* @__PURE__ */ new Set();
    const exemptSpecs = /* @__PURE__ */ new Set();
    for (const r of matched) {
      const ki = r.actions.keysInactive;
      if (ki === true) {
        disableAll = true;
      } else if (ki === false) {
        disableAll = false;
        disabledSpecs.clear();
        disabledActions.clear();
      } else if (Array.isArray(ki)) {
        for (const s of ki) {
          const low = s.toLowerCase();
          const grp = KEY_GROUP_ALIASES[low];
          if (grp && KEY_GROUP_ACTIONS[grp]) {
            for (const act of KEY_GROUP_ACTIONS[grp]) disabledActions.add(act);
          } else {
            const parsed = parseVimKeySpec(s);
            disabledSpecs.add(parsed ? parsed.spec : low);
          }
        }
      }
      const kpe = r.actions.keysPanelEnable;
      if (kpe === "all" || kpe === true) {
        for (const p of ALL_INPUT_PANEL_ACTIONS) exemptActions.add(p);
      } else if (kpe === false) {
        exemptActions.clear();
        exemptSpecs.clear();
      } else if (Array.isArray(kpe)) {
        for (const item of kpe) {
          const low = item.toLowerCase();
          if (low === "all") {
            for (const p of ALL_INPUT_PANEL_ACTIONS) exemptActions.add(p);
          } else if (INPUT_PANEL_ALIASES[low]) {
            exemptActions.add(INPUT_PANEL_ALIASES[low]);
          } else if (KEY_GROUP_ALIASES[low] && KEY_GROUP_ACTIONS[KEY_GROUP_ALIASES[low]]) {
            for (const act of KEY_GROUP_ACTIONS[KEY_GROUP_ALIASES[low]]) exemptActions.add(act);
          } else {
            const parsed = parseVimKeySpec(item);
            if (parsed) exemptSpecs.add(parsed.spec);
          }
        }
      }
    }
    if (disableAll) {
      return { mode: "all", disabledSpecs, disabledActions, exemptActions, exemptSpecs };
    }
    if (disabledSpecs.size > 0 || disabledActions.size > 0) {
      return { mode: "specs", disabledSpecs, disabledActions, exemptActions, exemptSpecs };
    }
    return empty;
  }
  function execOnTagCommand(rawArgs) {
    const trimmed = (rawArgs || "").trim();
    const spaceIdx = trimmed.search(/\s/);
    if (spaceIdx <= 0) {
      return { ok: false, message: "Usage: exec_on_tag <ws|sp> <app_or_cmd> (e.g. exec_on_tag 2 Firefox | exec_on_tag sp Ghostty)" };
    }
    const wsToken = trimmed.slice(0, spaceIdx).trim();
    const cmdText = trimmed.slice(spaceIdx + 1).trim();
    if (!cmdText) {
      return { ok: false, message: "Usage: exec_on_tag <ws|sp> <app_or_cmd>" };
    }
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return { ok: false, message: "No active screen" };
    const wsLow = wsToken.toLowerCase();
    const isSp = wsLow === "sp" || wsLow === "scratchpad";
    let targetName = "Scratchpad";
    if (isSp) {
      STATE.pendingSpawnOnTag = {
        wsIndex: -1,
        isScratchpad: true,
        expiresAt: Date.now() + 8e3
      };
    } else {
      const targetWs = resolveWorkspaceByTag(ss.workspaces, wsToken);
      if (!targetWs) {
        return { ok: false, message: `Workspace "${wsToken}" not found (use 1..N, name, or sp)` };
      }
      targetName = targetWs.name;
      STATE.pendingSpawnOnTag = {
        wsIndex: targetWs.index,
        isScratchpad: false,
        expiresAt: Date.now() + 8e3
      };
    }
    const looksLikeShellCmd = /[\/|;&><$`~]|\s-/.test(cmdText) || /^open\s+/i.test(cmdText);
    try {
      if (looksLikeShellCmd) {
        runLoginShell(cmdText);
      } else {
        const appName = cmdText.replace(/^["']|["']$/g, "");
        openApp(appName);
      }
    } catch (e) {
      STATE.pendingSpawnOnTag = null;
      return { ok: false, message: `Failed to launch "${cmdText}"` };
    }
    return {
      ok: true,
      message: `Spawning "${cmdText}" → ${targetName}`
    };
  }

  // src/layout.ts
  var pendingFocusAssertTimer = null;
  var pendingFocusAssertHash = null;
  function refreshActiveNativeTabHandle(meta) {
    let win = meta.win;
    try {
      const app = win.app();
      if (!appUsesNativeMacOSTabs(app)) return win;
      const mainWin = app ? app.mainWindow() : null;
      if (mainWin && Number(mainWin.hash()) !== Number(win.hash())) {
        const mwHash = findExistingRegisteredHash(mainWin);
        if (!mwHash || mwHash === meta.hash) {
          const wf = win.frame();
          const mf = mainWin.frame();
          if (wf && mf && rectAlmostEqual(wf, mf, 12)) {
            dlog("focus", () => `HANDLE-SWAP(refresh) #${meta.hash} → mainWin ${fmtWin(mainWin)}`);
            meta.win = mainWin;
            win = mainWin;
          }
        }
      }
    } catch (e) {
    }
    return win;
  }
  function focusWindowReliably(win) {
    try {
      const app = win.app();
      if (app) {
        try {
          if (app.isHidden()) {
            app.show();
          }
        } catch (e) {
        }
        let curPid = 0;
        let targetPid = 0;
        try {
          const curApp = App.focused();
          curPid = curApp ? curApp.processIdentifier() : 0;
          targetPid = app.processIdentifier();
        } catch (e) {
        }
        if (!curPid || !targetPid || curPid !== targetPid) {
          try {
            app.activate();
          } catch (e) {
          }
          try {
            app.focus();
          } catch (e) {
          }
        }
      }
      win.focus();
      win.raise();
    } catch (e) {
    }
  }
  function cancelPendingFocusAssert() {
    if (pendingFocusAssertTimer !== null) {
      Timer.off(pendingFocusAssertTimer);
      pendingFocusAssertTimer = null;
    }
    pendingFocusAssertHash = null;
  }
  function scheduleFinalFocusAssert(winHash) {
    cancelPendingFocusAssert();
    if (isNonMac()) return;
    pendingFocusAssertHash = winHash;
    if (!winHash) return;
    pendingFocusAssertTimer = Timer.after(0.065, () => {
      pendingFocusAssertTimer = null;
      const h = pendingFocusAssertHash;
      pendingFocusAssertHash = null;
      if (!h || STATE.wmPaused || STATE.isApplyingLayout || STATE.promptModal || STATE.helpOpen || STATE.monitorLayoutMode) {
        return;
      }
      if (STATE.parked.has(h)) return;
      const meta = STATE.windows[h];
      if (!meta || !meta.win) return;
      setEventGuard(180);
      focusWindowReliably(meta.win);
    });
  }
  function getWorkspacePreferredFocusHash(ws, screenId) {
    const activeFrame = findFrameById(ws.root, ws.activeFrameId);
    const isArmedEmpty = Boolean(
      activeFrame && activeFrame.tabs.length === 0 && STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === activeFrame.id
    );
    let tiledHash = null;
    if (activeFrame && activeFrame.tabs.length > 0) {
      normalizeFrameTabsAndScroll(activeFrame);
      const candidate = activeFrame.tabs[activeFrame.activeTab];
      if (candidate && STATE.windows[candidate]?.win) {
        tiledHash = candidate;
      }
    }
    if (isArmedEmpty) {
      return null;
    }
    if (!tiledHash) {
      for (const f of getLeafFrames(ws.root)) {
        normalizeFrameTabsAndScroll(f);
        if (f.tabs.length > 0 && STATE.windows[f.tabs[f.activeTab]]?.win) {
          ws.activeFrameId = f.id;
          tiledHash = f.tabs[f.activeTab];
          break;
        }
      }
    }
    let bestFloatHash = null;
    let bestFloatRank = Infinity;
    for (const ff of getContainerFloatingFrames(ws)) {
      normalizeFrameTabsAndScroll(ff);
      if (ff.tabs.length === 0) continue;
      const ah = ff.tabs[ff.activeTab];
      if (!ah || !STATE.windows[ah]?.win) continue;
      const rank = STATE.focusHistory.indexOf(ah);
      if (rank !== -1 && rank < bestFloatRank) {
        bestFloatRank = rank;
        bestFloatHash = ah;
      }
    }
    for (const fh of STATE.floating) {
      const meta = STATE.windows[fh];
      if (!meta || !meta.win) continue;
      if (getContainerFloatingFrames(ws).some((ff) => ff.tabs.includes(fh))) continue;
      const lp = meta.lastPlacement;
      if (lp && !lp.isScratchpad && (!lp.screenId || lp.screenId === screenId) && lp.wsIndex === ws.index) {
        const rank = STATE.focusHistory.indexOf(fh);
        if (rank !== -1 && rank < bestFloatRank) {
          bestFloatRank = rank;
          bestFloatHash = fh;
        }
      }
    }
    if (bestFloatHash !== null) {
      if (tiledHash === null) return bestFloatHash;
      const tiledRank = STATE.focusHistory.indexOf(tiledHash);
      if (tiledRank === -1 || bestFloatRank < tiledRank) {
        return bestFloatHash;
      }
    }
    return tiledHash;
  }
  var parkedAuxPanels = /* @__PURE__ */ new Map();
  var newlyParkedPids = /* @__PURE__ */ new Set();
  function syncAuxiliaryPanelsForScreen(scr) {
    if (isNonMac()) {
      newlyParkedPids.clear();
      return;
    }
    if (newlyParkedPids.size === 0 && parkedAuxPanels.size === 0) return;
    const pidsToCheck = new Set(newlyParkedPids);
    newlyParkedPids.clear();
    const screenId = scr.identifier();
    const visiblePids = /* @__PURE__ */ new Set();
    for (const hStr of Object.keys(STATE.windows)) {
      const h = Number(hStr);
      const meta = STATE.windows[h];
      if (!meta || !meta.pid) continue;
      if (!STATE.parked.has(h)) {
        visiblePids.add(meta.pid);
      }
    }
    for (const [panelHash, entry] of Array.from(parkedAuxPanels.entries())) {
      if (entry.screenId !== screenId) continue;
      if (!visiblePids.has(entry.pid)) continue;
      parkedAuxPanels.delete(panelHash);
      try {
        const f = entry.win.frame();
        if (f) {
          entry.win.setTopLeft({ x: entry.rect.x, y: entry.rect.y });
        }
      } catch (e) {
      }
    }
    if (pidsToCheck.size === 0) return;
    let scrFrame = null;
    try {
      scrFrame = scr.flippedFrame();
    } catch (e) {
    }
    if (!scrFrame) return;
    const targetPids = /* @__PURE__ */ new Set();
    for (const pid of pidsToCheck) {
      if (!visiblePids.has(pid)) targetPids.add(pid);
    }
    if (targetPids.size === 0) return;
    const apps = App.all() || [];
    const offscreen = parkPoint(scr);
    for (const app of apps) {
      let pid = 0;
      try {
        pid = app.processIdentifier();
      } catch (e) {
        continue;
      }
      if (!targetPids.has(pid)) continue;
      let wins = [];
      try {
        wins = app.windows() || [];
      } catch (e) {
        continue;
      }
      for (const w of wins) {
        try {
          if (w.isNormal() || w.isMinimized() || w.isFullScreen()) continue;
          const f = w.frame();
          if (!f || f.width < 100 || f.height < 60) continue;
          const onScreen = f.x + f.width > scrFrame.x + 10 && f.x < scrFrame.x + scrFrame.width - 10 && f.y + f.height > scrFrame.y + 10 && f.y < scrFrame.y + scrFrame.height - 10;
          if (!onScreen) continue;
          const panelHash = Number(w.hash()) || 0;
          if (!panelHash) continue;
          parkedAuxPanels.set(panelHash, {
            win: w,
            pid,
            screenId,
            rect: { x: f.x, y: f.y, width: f.width, height: f.height }
          });
          w.setTopLeft(offscreen);
        } catch (e) {
        }
      }
    }
  }
  function parkWindow(winHash, screen) {
    const h = Number(winHash);
    if (STATE.parked.has(h)) return;
    const meta = STATE.windows[h];
    if (!meta || !meta.win) return;
    let win = meta.win;
    try {
      const app = win.app();
      if (appUsesNativeMacOSTabs(app)) {
        const mw = app ? app.mainWindow() : null;
        if (mw && !mw.isEqual(win)) {
          const mwHash = findExistingRegisteredHash(mw);
          if (!mwHash || mwHash === h) {
            const curRect = meta.lastAppliedRect || win.frame();
            const mwRect = mw.frame();
            if (curRect && mwRect && rectAlmostEqual(curRect, mwRect, 12)) {
              dlog("focus", () => `HANDLE-SWAP(park) #${h} → mainWin ${fmtWin(mw)}`);
              meta.win = mw;
              win = mw;
            }
          }
        }
      }
      if (CONFIG.HIDE_STRATEGY === "minimize") {
        if (!win.isMinimized()) win.minimize();
        if (!STATE.parked.has(h)) {
          STATE.lastWorkspaceSwitchAt = nowMs();
          if (meta.pid) newlyParkedPids.add(meta.pid);
          dlog("layout", () => `PARK(min) #${h} ${meta.appName || "?"}:${meta.title || "?"}`);
        }
        STATE.parked.add(h);
        meta.lastAppliedRect = null;
        return;
      }
      const scr = screen || win.screen() || Screen.main();
      if (!scr) return;
      win.setTopLeft(parkPoint(scr));
      if (!STATE.parked.has(h)) {
        STATE.lastWorkspaceSwitchAt = nowMs();
        if (meta.pid) newlyParkedPids.add(meta.pid);
        dlog("layout", () => `PARK #${h} ${meta.appName || "?"}:${meta.title || "?"}`);
      }
      STATE.parked.add(h);
      meta.lastAppliedRect = null;
    } catch (e) {
    }
  }
  function unparkWindow(winHash) {
    const h = Number(winHash);
    if (!STATE.parked.has(h)) return false;
    const meta = STATE.windows[h];
    if (meta) {
      meta.lastAppliedRect = null;
      if (meta.win) {
        try {
          const app = meta.win.app();
          if (app && app.isHidden()) app.show();
        } catch (e) {
        }
        if (CONFIG.HIDE_STRATEGY === "minimize") {
          try {
            if (meta.win.isMinimized()) meta.win.unminimize();
          } catch (e) {
          }
        }
      }
    }
    STATE.parked.delete(h);
    dlog("layout", () => `UNPARK #${h} ${meta ? `${meta.appName || "?"}:${meta.title || "?"}` : "?"}`);
    return true;
  }
  var hasRestoredOnExit = false;
  function restoreAllWindowsOnExit() {
    if (hasRestoredOnExit) return 0;
    hasRestoredOnExit = true;
    cancelPendingFocusAssert();
    cancelPendingRestoreLedgerTimer();
    STATE.wmPaused = true;
    setEventGuard(5e3);
    try {
      hideAllPooledFrameBars(0);
    } catch (e) {
    }
    const modalsToClose = [
      STATE.hudModal,
      STATE.toastModal,
      STATE.promptModal,
      STATE.helpModal,
      STATE.helpSearchModal
    ];
    for (const m of modalsToClose) {
      if (!m) continue;
      try {
        m.close();
      } catch (e) {
      }
    }
    STATE.hudShown = false;
    STATE.toastShown = false;
    STATE.helpShown = false;
    if (typeof Phoenix !== "undefined" && typeof Phoenix.publishHud === "function") {
      try {
        Phoenix.publishHud(null);
      } catch (e) {
      }
    }
    if (!isNonMac()) {
      try {
        syncMacDesktopBgDaemon(false);
      } catch (e) {
      }
    }
    newlyParkedPids.clear();
    for (const [, entry] of Array.from(parkedAuxPanels.entries())) {
      try {
        entry.win.setTopLeft({ x: entry.rect.x, y: entry.rect.y });
      } catch (e) {
      }
    }
    parkedAuxPanels.clear();
    const wmMinimizedHashes = /* @__PURE__ */ new Set();
    for (const m of STATE.minimized) {
      wmMinimizedHashes.add(Number(m.hash));
    }
    STATE.minimized = [];
    let restoredCount = 0;
    const restoredHashes = /* @__PURE__ */ new Set();
    for (const hStr of Object.keys(STATE.windows)) {
      const h = Number(hStr);
      const meta = STATE.windows[h];
      if (!meta || !meta.win) continue;
      const wasParked = STATE.parked.has(h);
      const wasWmMinimized = wmMinimizedHashes.has(h) || wasParked && CONFIG.HIDE_STRATEGY === "minimize";
      try {
        const win = refreshActiveNativeTabHandle(meta);
        const app = win.app();
        if (wasParked && app) {
          try {
            if (app.isHidden()) app.show();
          } catch (e) {
          }
        }
        if (wasWmMinimized) {
          try {
            if (win.isMinimized()) win.unminimize();
          } catch (e) {
          }
        } else {
          let userMinimized = false;
          try {
            userMinimized = Boolean(!wasParked && win.isMinimized());
          } catch (e) {
          }
          if (userMinimized) {
            STATE.parked.delete(h);
            STATE.shaded.delete(h);
            restoredHashes.add(h);
            continue;
          }
        }
        let winScr = null;
        try {
          winScr = win.screen() || null;
        } catch (e) {
        }
        const preferredScreenId = meta.lastPlacement?.screenId || (winScr ? winScr.identifier() : null);
        const targetRect = clampRestoreRectToConnectedScreens(
          meta.initialRect || meta.floatRect,
          preferredScreenId,
          winScr
        );
        win.setFrame(targetRect);
        meta.lastAppliedRect = { ...targetRect };
        STATE.parked.delete(h);
        STATE.shaded.delete(h);
        restoredHashes.add(h);
        restoredCount += 1;
        dlog("layout", () => `EXIT-RESTORE #${h} ${meta.appName || "?"}:${meta.title || "?"} -> ${fmtRect(targetRect)}`);
      } catch (e) {
      }
    }
    const unclaimed = getUnclaimedInheritedEntries();
    if (unclaimed.length > 0) {
      try {
        for (const app of App.all() || []) {
          let pid = 0;
          try {
            pid = app.processIdentifier();
          } catch (e) {
            continue;
          }
          const matching = unclaimed.filter((e) => !restoredHashes.has(Number(e.hash)) && (!e.pid || e.pid === pid));
          if (matching.length === 0) continue;
          let wins = [];
          try {
            wins = app.windows() || [];
          } catch (e) {
            continue;
          }
          for (const w of wins) {
            let wh = 0;
            try {
              wh = Number(w.hash()) || 0;
            } catch (e) {
              continue;
            }
            if (!wh || restoredHashes.has(wh)) continue;
            const entry = matching.find((e) => Number(e.hash) === wh);
            if (!entry) continue;
            try {
              const live = w.frame();
              if (live && isParkedOrShadedRect(live)) {
                const target = clampRestoreRectToConnectedScreens(entry.rect, entry.screenId, w.screen() || null);
                w.setFrame(target);
                restoredHashes.add(wh);
                restoredCount += 1;
              }
            } catch (e) {
            }
          }
        }
      } catch (e) {
      }
    }
    persistWindowRestoreLedger(false);
    return restoredCount;
  }
  function getWindowTargetRect(winHash, frameRect) {
    const h = Number(winHash);
    let target = frameRect;
    if (STATE.pseudotiled.has(h)) {
      const meta = STATE.windows[h];
      const rulePt = resolveRulePseudotileRectForHash(h, frameRect);
      const hasManualFloatSize = Boolean(
        meta && meta.floatRect && meta.floatRect.width >= 100 && meta.floatRect.height >= 60
      );
      const prefW = hasManualFloatSize ? meta.floatRect.width : rulePt && rulePt.hasSize ? rulePt.rect.width : Math.round(frameRect.width * 0.65);
      const prefH = hasManualFloatSize ? meta.floatRect.height : rulePt && rulePt.hasSize ? rulePt.rect.height : Math.round(frameRect.height * 0.65);
      const width = Math.min(prefW, frameRect.width);
      const height = Math.min(prefH, frameRect.height);
      let x = frameRect.x + Math.max(0, Math.round((frameRect.width - width) / 2));
      let y = frameRect.y + Math.max(0, Math.round((frameRect.height - height) / 2));
      if (rulePt && rulePt.hasPos) {
        x = rulePt.rect.x;
        y = rulePt.rect.y;
        x = Math.max(frameRect.x, Math.min(frameRect.x + frameRect.width - width, x));
        y = Math.max(frameRect.y, Math.min(frameRect.y + frameRect.height - height, y));
      }
      target = { x, y, width, height };
    }
    if (STATE.shaded.has(h)) {
      return {
        x: target.x,
        y: target.y,
        width: target.width,
        height: CONFIG.SHADE_HEIGHT
      };
    }
    return target;
  }
  function getFloatingFrameTabTargetRect(winHash, ff, bounds) {
    const h = Number(winHash);
    const baseFrameRect = ff.floatRect || bounds;
    const effFrameRect = getEffectiveFrameRect(ff, baseFrameRect, bounds, CONFIG.GAP);
    let target = effFrameRect;
    if (STATE.pseudotiled.has(h)) {
      const meta = STATE.windows[h];
      if (meta && meta.pseudoFloatRect && meta.pseudoFloatRect.width >= 100 && meta.pseudoFloatRect.height >= 60) {
        target = { ...meta.pseudoFloatRect };
      } else if (meta && meta.floatRect && meta.floatRect.width >= 100 && meta.floatRect.height >= 60) {
        target = { ...meta.floatRect };
      }
    }
    if (STATE.shaded.has(h)) {
      return {
        x: target.x,
        y: target.y,
        width: target.width,
        height: CONFIG.SHADE_HEIGHT
      };
    }
    return target;
  }
  var NOTION_TAB_STRIP_HEIGHT = 20;
  var HLWM_TITLE_BAR_HEIGHT = 20;
  function shouldShowHlwmTitleBar(frame, isScratchpad = false) {
    if (STATE.fakeNotionWM || !STATE.desktopBg || isScratchpad || frame.isFloating) return false;
    const n = frame.tabs.length;
    if (n === 0) return false;
    const algo = frame.layout || "vertical";
    switch (STATE.titleWhen) {
      case "never":
        return false;
      case "multiple_tabs":
        return algo === "max" && n >= 2;
      case "one_tab":
        return algo === "max" && n >= 1;
      case "always":
      default:
        return true;
    }
  }
  function getHlwmTitleBarVisualHeight(scr) {
    const s = getScreenScale(scr);
    return s > 1 ? Math.max(16, Math.round(HLWM_TITLE_BAR_HEIGHT * s)) : HLWM_TITLE_BAR_HEIGHT;
  }
  function getHlwmTitleBarHeight(scr) {
    const ss = scr ? getScreenState(scr) : null;
    const s = getScreenScale(scr);
    const headerBottom = Math.max(0, Math.round(ss?.physicalPad?.headerBottom || 0));
    if (s > 1) {
      return Math.max(16, Math.round(HLWM_TITLE_BAR_HEIGHT * s)) + (headerBottom > 0 ? Math.ceil(headerBottom * s) : 0);
    }
    return HLWM_TITLE_BAR_HEIGHT + headerBottom;
  }
  function getNotionTabStripHeight(scr, frameRect) {
    const ss = scr ? getScreenState(scr) : null;
    const s = getScreenScale(scr);
    const headerTop = Math.max(0, Math.round(ss?.physicalPad?.headerTop || 0));
    const headerBottom = Math.max(0, Math.round(ss?.physicalPad?.headerBottom || 0));
    const topRowThreshold = Math.max(0, Number(CONFIG.GAP) || 0) + 4;
    const msplitStripHeight = () => {
      if (s > 1) {
        return Math.max(16, Math.ceil(18 * s)) + (headerTop > 0 ? Math.ceil(headerTop * s) : 0) + (headerBottom > 0 ? Math.ceil(headerBottom * s) : 0);
      }
      return 18 + headerTop + headerBottom;
    };
    if (STATE.desktopBg && isLayeredTopBarHeaderType(STATE.headerType)) {
      if (!isMsplitHeaderType(STATE.headerType) || !frameRect || !scr || !ss) {
        return 0;
      }
      const physBounds = getEffectivePhysicalBounds(ss, scr.flippedVisibleFrame(), scr);
      if (frameRect.y <= physBounds.y + topRowThreshold) {
        return 0;
      }
      return msplitStripHeight();
    }
    if (STATE.desktopBg && isMsplitHeaderType(STATE.headerType) && frameRect && scr && ss) {
      const physBounds = getEffectivePhysicalBounds(ss, scr.flippedVisibleFrame(), scr);
      if (frameRect.y > physBounds.y + topRowThreshold) {
        return msplitStripHeight();
      }
    }
    if (s > 1) {
      return Math.max(16, Math.round(NOTION_TAB_STRIP_HEIGHT * s)) + (headerBottom > 0 ? Math.ceil(headerBottom * s) : 0);
    }
    return NOTION_TAB_STRIP_HEIGHT + headerBottom;
  }
  function computeRawFrameTileRects(frame, rect) {
    const n = frame.tabs.length;
    if (n === 0) return [];
    const algo = frame.layout || "vertical";
    if (n === 1 || algo === "max") {
      return frame.tabs.map(() => ({ ...rect }));
    }
    const g = CONFIG.GAP;
    const out = [];
    if (algo === "vertical") {
      const totalGap = g * (n - 1);
      const usableH2 = Math.max(80, rect.height - totalGap);
      let y2 = rect.y;
      for (let i = 0; i < n; i++) {
        const h = i === n - 1 ? Math.max(60, rect.y + rect.height - y2) : Math.max(60, Math.round(usableH2 / n));
        out.push({ x: rect.x, y: y2, width: rect.width, height: h });
        y2 += h + g;
      }
      return out;
    }
    if (algo === "horizontal") {
      const totalGap = g * (n - 1);
      const usableW = Math.max(120, rect.width - totalGap);
      let x = rect.x;
      for (let i = 0; i < n; i++) {
        const w = i === n - 1 ? Math.max(100, rect.x + rect.width - x) : Math.max(100, Math.round(usableW / n));
        out.push({ x, y: rect.y, width: w, height: rect.height });
        x += w + g;
      }
      return out;
    }
    const cols = Math.ceil(Math.sqrt(n));
    const rows = Math.ceil(n / cols);
    const totalGapY = g * (rows - 1);
    const usableH = Math.max(80, rect.height - totalGapY);
    const baseRowH = Math.max(60, Math.round(usableH / rows));
    let idx = 0;
    let y = rect.y;
    for (let r = 0; r < rows; r++) {
      const itemsInRow = r === rows - 1 ? n - idx : cols;
      const rowH = r === rows - 1 ? Math.max(60, rect.y + rect.height - y) : baseRowH;
      const totalGapX = g * (itemsInRow - 1);
      const usableW = Math.max(120, rect.width - totalGapX);
      let x = rect.x;
      for (let c = 0; c < itemsInRow; c++) {
        const colW = c === itemsInRow - 1 ? Math.max(100, rect.x + rect.width - x) : Math.max(100, Math.round(usableW / itemsInRow));
        out.push({ x, y, width: colW, height: rowH });
        x += colW + g;
        idx++;
      }
      y += rowH + g;
    }
    return out;
  }
  function computeFrameClientRects(frame, rawRect, scr, isScratchpad) {
    const n = frame.tabs.length;
    if (n === 0) return [];
    if (STATE.fakeNotionWM) {
      const stripH2 = getNotionTabStripHeight(scr, rawRect);
      const rect = STATE.desktopBg && !frame.isFloating && stripH2 > 0 && rawRect.height > stripH2 + 40 ? {
        x: rawRect.x,
        y: rawRect.y + stripH2,
        width: rawRect.width,
        height: rawRect.height - stripH2
      } : rawRect;
      return computeRawFrameTileRects(frame, rect);
    }
    const rawTiles = computeRawFrameTileRects(frame, rawRect);
    if (!shouldShowHlwmTitleBar(frame, Boolean(isScratchpad))) {
      return rawTiles;
    }
    const stripH = getHlwmTitleBarHeight(scr);
    if (stripH <= 0) return rawTiles;
    return rawTiles.map(
      (t) => t.height > stripH + 40 ? {
        x: t.x,
        y: t.y + stripH,
        width: t.width,
        height: t.height - stripH
      } : t
    );
  }
  function applyWindowFrameIfNeeded(meta, targetRect, forceResize, wasParked) {
    const needsCheck = forceResize || wasParked || !meta.lastAppliedRect || !rectAlmostEqual(meta.lastAppliedRect, targetRect, 3);
    if (!needsCheck) return false;
    if (!wasParked) {
      try {
        const live = meta.win.frame();
        if (live && rectAlmostEqual(live, targetRect, 3)) {
          meta.lastAppliedRect = { ...targetRect };
          return false;
        }
      } catch (e) {
        dlog("route", () => `STALE-HANDLE frame-read failed ${fmtWin(meta.win)}`);
      }
    }
    try {
      meta.win.setFrame(targetRect);
      meta.lastAppliedRect = { ...targetRect };
      dlog("layout", () => `SETFRAME ${fmtWin(meta.win)} → ${fmtRect(targetRect)}`);
      return true;
    } catch (e) {
      dlog("route", () => `STALE-HANDLE setFrame failed ${fmtWin(meta.win)} → ${fmtRect(targetRect)}`);
      return false;
    }
  }
  function applyFrameTabsGeometry(frame, rect, options) {
    if (!frame || !rect) return;
    const opts = options || {};
    normalizeFrameTabsAndScroll(frame);
    if (frame.tabs.length === 0) return;
    const clientRects = computeFrameClientRects(frame, rect, opts.screen, opts.isScratchpad);
    const effectiveAlgo = frame.layout || "vertical";
    const isMultiTiled = frame.tabs.length > 1 && effectiveAlgo !== "max";
    const activeHashPre = frame.tabs[frame.activeTab];
    const activePidPre = activeHashPre && STATE.windows[activeHashPre] ? STATE.windows[activeHashPre].pid : null;
    let anyMovedOrUnparked = false;
    for (let i = 0; i < frame.tabs.length; i++) {
      if (i === frame.activeTab) continue;
      const h = frame.tabs[i];
      const meta = STATE.windows[h];
      if (!meta || !meta.win) continue;
      if (effectiveAlgo === "max") {
        parkWindow(h);
        continue;
      }
      const targetRect = getWindowTargetRect(h, clientRects[i] || rect);
      const wasParked = unparkWindow(h);
      if (applyWindowFrameIfNeeded(meta, targetRect, Boolean(opts.forceResize), wasParked)) {
        anyMovedOrUnparked = true;
      }
      if (isMultiTiled && (opts.focusActive || opts.bringToFront)) {
        const samePid = Boolean(activePidPre && meta.pid === activePidPre);
        if (!samePid) {
          focusWindowReliably(meta.win);
        } else {
          let usesNativeTabs = false;
          try {
            usesNativeTabs = appUsesNativeMacOSTabs(meta.win.app());
          } catch (e) {
          }
          if (!usesNativeTabs) {
            try {
              meta.win.raise();
            } catch (e) {
            }
          }
        }
      }
    }
    const activeHash = frame.tabs[frame.activeTab];
    const activeMeta = STATE.windows[activeHash];
    if (!activeMeta || !activeMeta.win) return;
    const activeTargetRect = getWindowTargetRect(activeHash, clientRects[frame.activeTab] || rect);
    const activeWasParked = unparkWindow(activeHash);
    if (applyWindowFrameIfNeeded(activeMeta, activeTargetRect, Boolean(opts.forceResize), activeWasParked)) {
      anyMovedOrUnparked = true;
    }
    if (opts.focusActive || opts.bringToFront) {
      if (opts.focusActive) {
        recordWindowFocus(activeHash);
      }
      focusWindowReliably(activeMeta.win);
    } else if (opts.raiseActive || anyMovedOrUnparked) {
      try {
        activeMeta.win.raise();
      } catch (e) {
      }
    }
  }
  function workspaceHasAnyWindow(ws) {
    if (!ws) return false;
    if (getLeafFrames(ws.root).some((f) => f.tabs.some((h) => Boolean(STATE.windows[h]?.win)))) {
      return true;
    }
    return getContainerFloatingFrames(ws).some((f) => f.tabs.some((h) => Boolean(STATE.windows[h]?.win)));
  }
  function snapshotAndParkFloatingFrames(floatingFrames, scr) {
    for (const ff of floatingFrames) {
      for (let i = 0; i < ff.tabs.length; i++) {
        const h = ff.tabs[i];
        if (i === ff.activeTab && !STATE.parked.has(h) && !STATE.shaded.has(h)) {
          const meta = STATE.windows[h];
          if (meta && meta.win) {
            try {
              const live = meta.win.frame();
              if (live && live.width >= 100 && live.height >= 60) {
                if (STATE.pseudotiled.has(h)) {
                  meta.pseudoFloatRect = { ...live };
                } else if (!ff.maxH && !ff.maxV) {
                  ff.floatRect = { ...live };
                  meta.floatRect = { ...live };
                }
              }
            } catch (e) {
            }
          }
        }
        parkWindow(h, scr);
      }
    }
  }
  function pickMostRecentFloatingFrameHash(floatingFrames) {
    let bestHash = null;
    let bestRank = Infinity;
    for (const ff of floatingFrames) {
      normalizeFrameTabsAndScroll(ff);
      if (ff.tabs.length === 0) continue;
      const ah = ff.tabs[ff.activeTab];
      if (!ah || !STATE.windows[ah]?.win) continue;
      const rank = STATE.focusHistory.indexOf(ah);
      if (rank !== -1 && rank < bestRank) {
        bestRank = rank;
        bestHash = ah;
      } else if (bestHash === null) {
        bestHash = ah;
      }
    }
    return bestHash;
  }
  function layoutFloatingFramesList(container, bounds, scr, shouldFocusContainer, bringLayerToFront, opts, preferredHash) {
    if (!container.floatingFrames || container.floatingFrames.length === 0) return;
    for (let i = container.floatingFrames.length - 1; i >= 0; i--) {
      const ff = container.floatingFrames[i];
      ff.tabs = ff.tabs.filter((h) => Boolean(STATE.windows[h] && STATE.windows[h].win));
      if (ff.tabs.length === 0) {
        container.floatingFrames.splice(i, 1);
        continue;
      }
      normalizeFrameTabsAndScroll(ff);
    }
    if (container.floatingFrames.length === 0) return;
    const order = [...container.floatingFrames].sort((a, b) => {
      const aPref = preferredHash !== null && a.tabs[a.activeTab] === preferredHash ? 1 : 0;
      const bPref = preferredHash !== null && b.tabs[b.activeTab] === preferredHash ? 1 : 0;
      return aPref - bPref;
    });
    for (const ff of order) {
      for (let i = 0; i < ff.tabs.length; i++) {
        if (i !== ff.activeTab) {
          parkWindow(ff.tabs[i], scr);
        }
      }
      const activeHash = ff.tabs[ff.activeTab];
      const meta = STATE.windows[activeHash];
      if (!meta || !meta.win) continue;
      const win = refreshActiveNativeTabHandle(meta);
      const wasParked = unparkWindow(activeHash);
      if (!ff.floatRect || ff.floatRect.width < 100 || ff.floatRect.height < 60) {
        if (meta.floatRect && meta.floatRect.width >= 100 && meta.floatRect.height >= 60) {
          ff.floatRect = { ...meta.floatRect };
        } else if (STATE.floatPlacement === "client" && meta.initialRect && meta.initialRect.width >= 80 && meta.initialRect.height >= 60) {
          ff.floatRect = { ...meta.initialRect };
        } else {
          let clientLive = null;
          if (STATE.floatPlacement === "client" && !wasParked) {
            try {
              const live = win.frame();
              if (live && live.width >= 80 && live.height >= 60) clientLive = { ...live };
            } catch (e) {
            }
          }
          if (clientLive) {
            ff.floatRect = clientLive;
          } else {
            const w = Math.max(240, Math.round(bounds.width * 0.64));
            const h = Math.max(180, Math.round(bounds.height * 0.68));
            ff.floatRect = {
              x: Math.round(bounds.x + (bounds.width - w) / 2),
              y: Math.round(bounds.y + (bounds.height - h) / 2),
              width: w,
              height: h
            };
          }
        }
      } else if (!wasParked && !STATE.shaded.has(activeHash)) {
        try {
          const live = win.frame();
          if (live && live.width >= 100 && live.height >= 60) {
            if (STATE.pseudotiled.has(activeHash)) {
              if (!meta.pseudoFloatRect || !opts.forceResize && (!meta.lastAppliedRect || rectAlmostEqual(meta.lastAppliedRect, meta.pseudoFloatRect, 3) && !rectAlmostEqual(live, meta.lastAppliedRect, 3))) {
                meta.pseudoFloatRect = { ...live };
              }
            } else if (!ff.maxH && !ff.maxV && (!opts.forceResize || meta.lastAppliedRect && rectAlmostEqual(meta.lastAppliedRect, ff.floatRect, 3) && !rectAlmostEqual(live, meta.lastAppliedRect, 3))) {
              if (!rectAlmostEqual(live, ff.floatRect, 3)) {
                for (const th of ff.tabs) {
                  if (th !== activeHash && !STATE.pseudotiled.has(th) && STATE.windows[th]) {
                    STATE.windows[th].lastAppliedRect = null;
                  }
                }
              }
              ff.floatRect = { ...live };
            }
          }
        } catch (e) {
        }
      }
      if (STATE.pseudotiled.has(activeHash) && (!meta.pseudoFloatRect || meta.pseudoFloatRect.width < 100 || meta.pseudoFloatRect.height < 60)) {
        meta.pseudoFloatRect = { ...ff.floatRect };
      }
      meta.floatRect = { ...ff.floatRect };
      const targetRect = getFloatingFrameTabTargetRect(activeHash, ff, bounds);
      const moved = applyWindowFrameIfNeeded(meta, targetRect, Boolean(opts.forceResize), wasParked);
      const isPref = preferredHash !== null && activeHash === preferredHash;
      const activeTabRank = STATE.focusHistory.indexOf(activeHash);
      const tiledCoveredNewer = getLeafFrames(container.root).some((tf) => {
        if (tf.tabs.length === 0) return false;
        const th = tf.tabs[Math.max(0, Math.min(tf.activeTab, tf.tabs.length - 1))];
        const tr = th ? STATE.focusHistory.indexOf(th) : -1;
        if (tr === -1 || activeTabRank !== -1 && tr >= activeTabRank) return false;
        return isRectSignificantlyOccludedBy(ff.floatRect, getWindowLiveOrLastRect(th));
      });
      if (isPref && shouldFocusContainer) {
        container.activeFloatingFrameId = ff.id;
        recordWindowFocus(activeHash);
        focusWindowReliably(win);
      } else if (!tiledCoveredNewer && (bringLayerToFront || wasParked || isPref)) {
        try {
          win.raise();
        } catch (e) {
        }
      }
    }
  }
  function computeZoomRect(bounds) {
    const gap = CONFIG.GAP;
    return {
      x: Math.round(bounds.x + gap),
      y: Math.round(bounds.y + gap),
      width: Math.max(200, Math.round(bounds.width - gap * 2)),
      height: Math.max(140, Math.round(bounds.height - gap * 2))
    };
  }
  function layoutZoomedContainer(root, activeFrameId, bounds, scr, shouldFocus, bringLayerToFront, opts, isScratchpad) {
    const activeFrame = findFrameById(root, activeFrameId);
    if (!activeFrame) return false;
    normalizeFrameTabsAndScroll(activeFrame);
    if (activeFrame.tabs.length === 0) return false;
    const activeHash = activeFrame.tabs[activeFrame.activeTab];
    const activeMeta = STATE.windows[activeHash];
    if (!activeMeta || !activeMeta.win) return false;
    const allFrames = getLeafFrames(root);
    for (const f of allFrames) {
      for (const h of f.tabs) {
        if (h === activeHash) continue;
        parkWindow(h, scr);
      }
    }
    const rawZoomRect = computeZoomRect(bounds);
    const stripH = STATE.fakeNotionWM ? getNotionTabStripHeight(scr, rawZoomRect) : shouldShowHlwmTitleBar(activeFrame, Boolean(isScratchpad)) ? getHlwmTitleBarHeight(scr) : 0;
    const zoomRect = !isScratchpad && STATE.desktopBg && stripH > 0 && rawZoomRect.height > stripH + 40 ? {
      x: rawZoomRect.x,
      y: rawZoomRect.y + stripH,
      width: rawZoomRect.width,
      height: rawZoomRect.height - stripH
    } : rawZoomRect;
    const targetRect = STATE.shaded.has(activeHash) ? {
      x: zoomRect.x,
      y: zoomRect.y,
      width: zoomRect.width,
      height: CONFIG.SHADE_HEIGHT
    } : zoomRect;
    const wasParked = unparkWindow(activeHash);
    const moved = applyWindowFrameIfNeeded(activeMeta, targetRect, Boolean(opts.forceResize), wasParked);
    if (shouldFocus || bringLayerToFront) {
      if (shouldFocus) {
        recordWindowFocus(activeHash);
      }
      focusWindowReliably(activeMeta.win);
    } else if (opts.raiseActive || moved) {
      try {
        activeMeta.win.raise();
      } catch (e) {
      }
    }
    return true;
  }
  function layoutWorkspaceInBounds(ws, bounds, scr, shouldFocusWs, bringLayerToFront, opts) {
    const wsFrames = getLeafFrames(ws.root);
    if (!findNodeById(ws.root, ws.activeFrameId) && wsFrames.length > 0) {
      ws.activeFrameId = wsFrames[0].id;
    }
    if (!workspaceHasAnyWindow(ws)) {
      if (ws.zoomed) ws.zoomed = false;
      return;
    }
    if (ws.floating) {
      let cascadeIdx = 0;
      const allWsHashes = [];
      for (const f of wsFrames) {
        normalizeFrameTabsAndScroll(f);
        for (const h of f.tabs) {
          if (!allWsHashes.includes(h)) allWsHashes.push(h);
        }
      }
      const activeWsFrame2 = findFrameById(ws.root, ws.activeFrameId);
      let activeWinHash = activeWsFrame2 && activeWsFrame2.tabs.length > 0 ? activeWsFrame2.tabs[activeWsFrame2.activeTab] : null;
      if (!activeWinHash || !STATE.windows[activeWinHash]?.win) {
        activeWinHash = STATE.focusHistory.find((h) => allWsHashes.includes(h) && Boolean(STATE.windows[h]?.win)) || allWsHashes[0] || null;
      }
      if (ws.zoomed && activeWinHash !== null && STATE.windows[activeWinHash]?.win) {
        for (const h of allWsHashes) {
          if (h === activeWinHash) continue;
          parkWindow(h, scr);
        }
        const meta = STATE.windows[activeWinHash];
        const zoomRect = computeZoomRect(bounds);
        const targetRect = STATE.shaded.has(activeWinHash) ? { x: zoomRect.x, y: zoomRect.y, width: zoomRect.width, height: CONFIG.SHADE_HEIGHT } : zoomRect;
        const wasParked = unparkWindow(activeWinHash);
        const moved = applyWindowFrameIfNeeded(meta, targetRect, Boolean(opts.forceResize), wasParked);
        if (shouldFocusWs || bringLayerToFront) {
          if (shouldFocusWs) recordWindowFocus(activeWinHash);
          focusWindowReliably(meta.win);
        } else if (opts.raiseActive || moved) {
          try {
            meta.win.raise();
          } catch (e) {
          }
        }
        return;
      } else if (ws.zoomed) {
        ws.zoomed = false;
      }
      const activePidPre = activeWinHash !== null && STATE.windows[activeWinHash] ? STATE.windows[activeWinHash].pid : null;
      const placeFloatingWsWin = (h, isActive) => {
        const meta = STATE.windows[h];
        if (!meta || !meta.win) return;
        const win = refreshActiveNativeTabHandle(meta);
        const wasParked = unparkWindow(h);
        if (!meta.floatRect) {
          if (STATE.floatPlacement === "client") {
            if (meta.initialRect && meta.initialRect.width >= 80 && meta.initialRect.height >= 60) {
              meta.floatRect = { ...meta.initialRect };
            } else if (!wasParked) {
              try {
                const live = win.frame();
                if (live && live.width >= 80 && live.height >= 60) {
                  meta.floatRect = { ...live };
                }
              } catch (e) {
              }
            }
          }
          if (!meta.floatRect) {
            const off = cascadeIdx * 28 % 140;
            meta.floatRect = {
              x: Math.round(bounds.x + bounds.width * 0.14 + off),
              y: Math.round(bounds.y + bounds.height * 0.12 + off),
              width: Math.round(bounds.width * 0.62),
              height: Math.round(bounds.height * 0.66)
            };
          }
        } else if (!wasParked && !opts.forceResize) {
          try {
            const live = win.frame();
            if (live && live.width >= 100 && live.height >= 60) {
              meta.floatRect = { ...live };
            }
          } catch (e) {
          }
        }
        cascadeIdx++;
        const targetRect = getWindowTargetRect(h, meta.floatRect);
        applyWindowFrameIfNeeded(meta, targetRect, Boolean(opts.forceResize), wasParked);
        if (isActive && shouldFocusWs) {
          recordWindowFocus(h);
          focusWindowReliably(win);
        } else if (bringLayerToFront) {
          if (!activePidPre || meta.pid !== activePidPre) {
            focusWindowReliably(win);
          } else {
            try {
              win.raise();
            } catch (e) {
            }
          }
        } else if (isActive && opts.raiseActive) {
          try {
            win.raise();
          } catch (e) {
          }
        }
      };
      for (const h of allWsHashes) {
        if (h === activeWinHash) continue;
        placeFloatingWsWin(h, false);
      }
      if (activeWinHash !== null) {
        placeFloatingWsWin(activeWinHash, true);
      }
      layoutFloatingFramesList(
        ws,
        bounds,
        scr,
        shouldFocusWs,
        bringLayerToFront,
        opts,
        getWorkspacePreferredFocusHash(ws, scr.identifier())
      );
      return;
    }
    if (ws.zoomed) {
      if (layoutZoomedContainer(ws.root, ws.activeFrameId, bounds, scr, shouldFocusWs, bringLayerToFront, opts)) {
        return;
      }
      ws.zoomed = false;
    }
    const wsRects = computeFrameRects(ws.root, bounds, CONFIG.GAP);
    for (const f of wsFrames) {
      if (f.id === ws.activeFrameId) continue;
      const effRect = getEffectiveFrameRect(f, wsRects[f.id], bounds, CONFIG.GAP);
      applyFrameTabsGeometry(f, effRect, {
        forceResize: opts.forceResize,
        raiseActive: bringLayerToFront,
        bringToFront: bringLayerToFront,
        focusActive: false,
        screen: scr
      });
    }
    const activeWsFrame = findFrameById(ws.root, ws.activeFrameId);
    const preferredFocus = getWorkspacePreferredFocusHash(ws, scr.identifier());
    if (activeWsFrame) {
      const effRect = getEffectiveFrameRect(activeWsFrame, wsRects[activeWsFrame.id], bounds, CONFIG.GAP);
      applyFrameTabsGeometry(activeWsFrame, effRect, {
        forceResize: opts.forceResize,
        raiseActive: shouldFocusWs || bringLayerToFront || Boolean(opts.raiseActive) || activeWsFrame.maxH || activeWsFrame.maxV,
        bringToFront: bringLayerToFront,
        focusActive: shouldFocusWs && (!preferredFocus || activeWsFrame.tabs.includes(preferredFocus)),
        screen: scr
      });
    }
    layoutFloatingFramesList(
      ws,
      bounds,
      scr,
      shouldFocusWs,
      bringLayerToFront,
      opts,
      preferredFocus
    );
  }
  function applyLayout(screen, options) {
    if (STATE.isApplyingLayout) return;
    const opts = options || {};
    const scr = screen || currentScreen();
    if (!scr) return;
    if (STATE.wmPaused && !opts.ignorePause) {
      renderPersistentHUD(scr);
      renderFrameTabBars(scr);
      return;
    }
    const ss = getScreenState(scr);
    if (!ss) return;
    dlog("layout", () => {
      const ws = ss.workspaces[ss.activeWsIndex];
      const af = ws ? findFrameById(ws.root, ws.activeFrameId) : null;
      const afDesc = af ? `${af.id}[${af.layout || "vertical"}](${af.tabs.length}t)` : "none";
      const vms = ss.virtualMonitors.filter((v) => isVirtualMonitorActiveForCurrentWs(v, ss)).map((v) => `${v.name}:ws${v.wsIndex}`).join(",");
      return `layout> ws${ss.activeWsIndex}/${afDesc}${vms ? ` vms=[${vms}]` : ""}${ss.scratchpad.visible ? " sp=vis" : ""} force=${Boolean(opts.forceResize)} raise=${Boolean(opts.raiseActive || opts.raiseAll)} focus=${Boolean(opts.focusActive)}`;
    });
    const svf = scr.flippedVisibleFrame();
    STATE.isApplyingLayout = true;
    newlyParkedPids.clear();
    setEventGuard(220);
    let didRestackLayers = false;
    try {
      const visibleWsIndices = getVisibleWorkspaceIndices(ss);
      const focusedVm = getFocusedVirtualMonitor(ss);
      const sp = ss.scratchpad;
      const spFrames = getLeafFrames(sp.root);
      const spFocused = Boolean(sp.visible && sp.focused);
      const spHasWindow = spFrames.some((f) => f.tabs.some((h) => Boolean(STATE.windows[h]?.win))) || getContainerFloatingFrames(sp).some((f) => f.tabs.some((h) => Boolean(STATE.windows[h]?.win)));
      for (let i = 0; i < ss.workspaces.length; i++) {
        if (visibleWsIndices.has(i)) continue;
        const wsFrames = getLeafFrames(ss.workspaces[i].root);
        for (const f of wsFrames) {
          for (const h of f.tabs) {
            parkWindow(h, scr);
          }
        }
        snapshotAndParkFloatingFrames(getContainerFloatingFrames(ss.workspaces[i]), scr);
      }
      const physWs = ss.workspaces[ss.activeWsIndex];
      const physBounds = getEffectivePhysicalBounds(ss, svf, scr);
      const visibleVms = ss.virtualMonitors.filter((v) => isVirtualMonitorActiveForCurrentWs(v, ss));
      const activeMonitorHasWindow = spFocused ? spHasWindow : focusedVm ? workspaceHasAnyWindow(ss.workspaces[focusedVm.wsIndex]) : workspaceHasAnyWindow(physWs);
      const shouldRestackAll = Boolean(opts.raiseAll) && Boolean(opts.focusActive) && activeMonitorHasWindow;
      const shouldRaiseFocusedLayer = Boolean(opts.focusActive) && activeMonitorHasWindow && (visibleVms.length > 0 || sp.visible || Boolean(opts.raiseAll));
      didRestackLayers = shouldRestackAll || shouldRaiseFocusedLayer;
      if (focusedVm) {
        if (physWs) {
          layoutWorkspaceInBounds(physWs, physBounds, scr, false, shouldRestackAll, {
            ...opts,
            raiseActive: false
          });
        }
        for (const vm of visibleVms) {
          if (vm.id === focusedVm.id) continue;
          const vmWs = ss.workspaces[vm.wsIndex];
          if (!vmWs) continue;
          layoutWorkspaceInBounds(vmWs, getEffectiveVmBounds(ss, vm, svf), scr, false, shouldRestackAll, {
            ...opts,
            raiseActive: false
          });
        }
        const focusedVmWs = ss.workspaces[focusedVm.wsIndex];
        if (focusedVmWs) {
          layoutWorkspaceInBounds(
            focusedVmWs,
            getEffectiveVmBounds(ss, focusedVm, svf),
            scr,
            Boolean(opts.focusActive) && !spFocused,
            shouldRaiseFocusedLayer && !spFocused,
            opts
          );
        }
      } else {
        for (const vm of visibleVms) {
          const vmWs = ss.workspaces[vm.wsIndex];
          if (!vmWs) continue;
          layoutWorkspaceInBounds(vmWs, getEffectiveVmBounds(ss, vm, svf), scr, false, shouldRestackAll, {
            ...opts,
            raiseActive: false
          });
        }
        if (physWs) {
          layoutWorkspaceInBounds(
            physWs,
            physBounds,
            scr,
            Boolean(opts.focusActive) && !spFocused,
            shouldRaiseFocusedLayer && !spFocused,
            opts
          );
        }
      }
      const armedSpFrameId = STATE.armedEmptyFrame ? STATE.armedEmptyFrame.frameId : null;
      const curSpActiveFrame = findFrameById(sp.root, sp.activeFrameId);
      if (!curSpActiveFrame && spFrames.length > 0) {
        const firstNonEmpty = spFrames.find((f) => f.tabs.some((h) => Boolean(STATE.windows[h]?.win)));
        sp.activeFrameId = (firstNonEmpty || spFrames[0]).id;
      } else if (curSpActiveFrame && curSpActiveFrame.tabs.length === 0 && spHasWindow && armedSpFrameId !== curSpActiveFrame.id) {
        const firstNonEmpty = spFrames.find((f) => f.tabs.some((h) => Boolean(STATE.windows[h]?.win)));
        if (firstNonEmpty) sp.activeFrameId = firstNonEmpty.id;
      }
      if (sp.visible) {
        const spBounds = boxToRect(svf, sp.box);
        const bringSpToFront = spFocused && spHasWindow && Boolean(opts.focusActive || opts.raiseActive || opts.raiseAll);
        const spZoomHandled = Boolean(sp.zoomed) && layoutZoomedContainer(
          sp.root,
          sp.activeFrameId,
          spBounds,
          scr,
          Boolean(opts.focusActive) && spFocused,
          bringSpToFront,
          opts,
          true
        );
        if (!spZoomHandled) {
          if (sp.zoomed) sp.zoomed = false;
          if (sp.floating) {
            const allSpHashes = [];
            for (const f of spFrames) {
              normalizeFrameTabsAndScroll(f);
              for (const h of f.tabs) {
                if (!allSpHashes.includes(h)) allSpHashes.push(h);
              }
            }
            const activeSpFrame = findFrameById(sp.root, sp.activeFrameId);
            const preferredSpHash = activeSpFrame && activeSpFrame.tabs.length > 0 ? activeSpFrame.tabs[activeSpFrame.activeTab] : allSpHashes[0] || null;
            let fallbackIdx = 0;
            const ensureSpFloatRect = (meta, wasParked, centered) => {
              if (meta.floatRect && meta.floatRect.width >= 100 && meta.floatRect.height >= 60) return;
              if (STATE.floatPlacement === "client") {
                if (meta.initialRect && meta.initialRect.width >= 80 && meta.initialRect.height >= 60) {
                  meta.floatRect = { ...meta.initialRect };
                  return;
                }
                if (!wasParked && meta.win) {
                  try {
                    const live = meta.win.frame();
                    if (live && live.width >= 80 && live.height >= 60) {
                      meta.floatRect = { ...live };
                      return;
                    }
                  } catch (e) {
                  }
                }
              }
              const fw = Math.max(320, Math.round(spBounds.width * 0.72));
              const fh = Math.max(220, Math.round(spBounds.height * 0.72));
              if (centered) {
                meta.floatRect = {
                  x: Math.round(spBounds.x + (spBounds.width - fw) / 2),
                  y: Math.round(spBounds.y + (spBounds.height - fh) / 2),
                  width: fw,
                  height: fh
                };
              } else {
                const offset = fallbackIdx++ % 6 * 28;
                meta.floatRect = {
                  x: Math.round(spBounds.x + Math.min(spBounds.width - fw, 20 + offset)),
                  y: Math.round(spBounds.y + Math.min(spBounds.height - fh, 20 + offset)),
                  width: fw,
                  height: fh
                };
              }
            };
            for (const h of allSpHashes) {
              if (h === preferredSpHash) continue;
              const meta = STATE.windows[h];
              if (!meta || !meta.win) continue;
              const wasParked = unparkWindow(h);
              ensureSpFloatRect(meta, wasParked, false);
              const targetRect = getWindowTargetRect(h, meta.floatRect);
              if (wasParked || opts.forceResize || !meta.lastAppliedRect) {
                applyWindowFrameIfNeeded(meta, targetRect, Boolean(opts.forceResize), wasParked);
              }
              if (bringSpToFront) {
                focusWindowReliably(meta.win);
              }
            }
            if (preferredSpHash !== null) {
              const meta = STATE.windows[preferredSpHash];
              if (meta && meta.win) {
                const wasParked = unparkWindow(preferredSpHash);
                ensureSpFloatRect(meta, wasParked, true);
                const targetRect = getWindowTargetRect(preferredSpHash, meta.floatRect);
                if (wasParked || opts.forceResize || !meta.lastAppliedRect) {
                  applyWindowFrameIfNeeded(meta, targetRect, Boolean(opts.forceResize), wasParked);
                }
                if (Boolean(opts.focusActive) && spFocused) {
                  recordWindowFocus(preferredSpHash);
                  focusWindowReliably(meta.win);
                } else if (bringSpToFront || spFocused) {
                  try {
                    meta.win.raise();
                  } catch (e) {
                  }
                }
              }
            }
          } else {
            const spRects = computeFrameRects(sp.root, spBounds, CONFIG.GAP);
            for (const f of spFrames) {
              if (f.id === sp.activeFrameId) continue;
              const effRect = getEffectiveFrameRect(f, spRects[f.id], spBounds, CONFIG.GAP);
              applyFrameTabsGeometry(f, effRect, {
                forceResize: opts.forceResize,
                raiseActive: bringSpToFront,
                bringToFront: bringSpToFront,
                focusActive: false,
                screen: scr,
                isScratchpad: true
              });
            }
            const activeSpFrame = findFrameById(sp.root, sp.activeFrameId);
            const spPreferredFloat = pickMostRecentFloatingFrameHash(getContainerFloatingFrames(sp));
            const activeSpTiledHash = activeSpFrame && activeSpFrame.tabs.length > 0 ? activeSpFrame.tabs[activeSpFrame.activeTab] : null;
            const spFloatIsNewer = Boolean(
              spPreferredFloat !== null && (activeSpTiledHash === null || STATE.focusHistory.indexOf(spPreferredFloat) !== -1 && (STATE.focusHistory.indexOf(activeSpTiledHash) === -1 || STATE.focusHistory.indexOf(spPreferredFloat) < STATE.focusHistory.indexOf(activeSpTiledHash)))
            );
            if (activeSpFrame) {
              const effRect = getEffectiveFrameRect(activeSpFrame, spRects[activeSpFrame.id], spBounds, CONFIG.GAP);
              applyFrameTabsGeometry(activeSpFrame, effRect, {
                forceResize: opts.forceResize,
                raiseActive: bringSpToFront || spFocused,
                bringToFront: bringSpToFront,
                focusActive: Boolean(opts.focusActive) && spFocused && !spFloatIsNewer,
                screen: scr,
                isScratchpad: true
              });
            }
            layoutFloatingFramesList(
              sp,
              spBounds,
              scr,
              Boolean(opts.focusActive) && spFocused,
              bringSpToFront || spFocused,
              opts,
              spFloatIsNewer ? spPreferredFloat : null
            );
          }
        }
      } else {
        for (const f of spFrames) {
          for (const h of f.tabs) {
            if (sp.floating && !STATE.parked.has(h)) {
              const meta = STATE.windows[h];
              if (meta && meta.win) {
                try {
                  const live = meta.win.frame();
                  if (live && live.width >= 100 && live.height >= 60) {
                    meta.floatRect = { ...live };
                  }
                } catch (e) {
                }
              }
            }
            parkWindow(h, scr);
          }
        }
        snapshotAndParkFloatingFrames(getContainerFloatingFrames(sp), scr);
      }
      const groupedFloatingHashes = /* @__PURE__ */ new Set();
      for (const ff of getContainerFloatingFrames(sp)) {
        for (const gh of ff.tabs) groupedFloatingHashes.add(gh);
      }
      for (const w of ss.workspaces) {
        for (const ff of getContainerFloatingFrames(w)) {
          for (const gh of ff.tabs) groupedFloatingHashes.add(gh);
        }
      }
      for (const h of STATE.floating) {
        if (groupedFloatingHashes.has(h)) continue;
        const meta = STATE.windows[h];
        if (!meta || !meta.win) continue;
        const lp = meta.lastPlacement;
        if (lp && lp.screenId && lp.screenId !== ss.screenId) continue;
        const isPinned = STATE.pinnedWindows.has(h);
        const shouldBeVisible = isPinned ? true : lp ? lp.isScratchpad ? sp.visible : visibleWsIndices.has(lp.wsIndex) : true;
        if (!shouldBeVisible) {
          if (!STATE.parked.has(h)) {
            try {
              const live = meta.win.frame();
              if (live && live.width >= 100 && live.height >= 60) {
                meta.floatRect = { ...live };
              }
            } catch (e) {
            }
          }
          parkWindow(h, scr);
        } else if (STATE.parked.has(h)) {
          unparkWindow(h);
          if (meta.floatRect) {
            const targetRect = getWindowTargetRect(h, meta.floatRect);
            try {
              meta.win.setFrame(targetRect);
              meta.lastAppliedRect = { ...targetRect };
              meta.win.raise();
            } catch (e) {
            }
          }
        } else if (isPinned) {
          try {
            meta.win.raise();
          } catch (e) {
          }
        }
      }
      if (opts.focusActive) {
        let finalFocusHash = null;
        if (spFocused) {
          let spFrame = findFrameById(sp.root, sp.activeFrameId);
          if (!spFrame || spFrame.tabs.length === 0) {
            spFrame = spFrames.find((f) => f.tabs.some((h) => Boolean(STATE.windows[h]?.win))) || spFrame;
          }
          if (spFrame && spFrame.tabs.length > 0) {
            normalizeFrameTabsAndScroll(spFrame);
            finalFocusHash = spFrame.tabs[spFrame.activeTab] || null;
          }
          const spPreferredFloat = pickMostRecentFloatingFrameHash(getContainerFloatingFrames(sp));
          if (spPreferredFloat !== null) {
            const ffRank = STATE.focusHistory.indexOf(spPreferredFloat);
            const tiledRank = finalFocusHash !== null ? STATE.focusHistory.indexOf(finalFocusHash) : -1;
            if (finalFocusHash === null || ffRank !== -1 && (tiledRank === -1 || ffRank < tiledRank)) {
              finalFocusHash = spPreferredFloat;
            }
          }
        } else {
          const activeWs = focusedVm ? ss.workspaces[focusedVm.wsIndex] : physWs;
          if (activeWs) {
            finalFocusHash = getWorkspacePreferredFocusHash(activeWs, ss.screenId);
          }
        }
        if (finalFocusHash && STATE.windows[finalFocusHash]?.win && !STATE.parked.has(finalFocusHash)) {
          const focusFf = spFocused ? getContainerFloatingFrames(sp).find((f) => f.tabs.includes(finalFocusHash)) : (() => {
            const aws = focusedVm ? ss.workspaces[focusedVm.wsIndex] : physWs;
            return aws ? getContainerFloatingFrames(aws).find((f) => f.tabs.includes(finalFocusHash)) : void 0;
          })();
          if (spFocused) {
            sp.activeFloatingFrameId = focusFf ? focusFf.id : null;
          } else {
            const aws = focusedVm ? ss.workspaces[focusedVm.wsIndex] : physWs;
            if (aws) aws.activeFloatingFrameId = focusFf ? focusFf.id : null;
          }
          recordWindowFocus(finalFocusHash);
          focusWindowReliably(STATE.windows[finalFocusHash].win);
          scheduleFinalFocusAssert(finalFocusHash);
        } else {
          scheduleFinalFocusAssert(null);
        }
      }
      syncAuxiliaryPanelsForScreen(scr);
      dlog("layout", () => `layout< done restack=${didRestackLayers}`);
    } catch (e) {
      dlog("layout", () => `layout THREW ${e instanceof Error ? e.message : String(e)}`);
      throw e;
    } finally {
      STATE.isApplyingLayout = false;
      setEventGuard(didRestackLayers ? 350 : 180);
    }
    renderPersistentHUD(scr);
    renderFrameTabBars(scr);
  }

  // src/hud.ts
  function buildFrameHeaderTabsPayload(f, label, active) {
    const safeActive = f.tabs.length > 0 ? Math.max(0, Math.min(f.activeTab, f.tabs.length - 1)) : 0;
    return {
      label,
      active,
      activeTab: safeActive,
      tabs: f.tabs.map((h) => getWindowShortName(h) || "Window"),
      taggedTabs: f.tabs.map((h) => STATE.tagged.has(h)),
      urgentTabs: f.tabs.map((h) => STATE.urgent.has(h)),
      pseudoTabs: f.tabs.map((h) => STATE.pseudotiled.has(h)),
      frameId: f.id,
      layer: f.isFloating ? "float" : "tile"
    };
  }
  function getVisibleFloatingOverlayInfo(ss, visibleWsIndices) {
    const sp = ss.scratchpad;
    const physWs = ss.workspaces[ss.activeWsIndex];
    const focusedVm = getFocusedVirtualMonitor(ss);
    const spFocused = Boolean(sp.visible && sp.focused);
    const focusedHash = getEffectiveFocusedHash();
    const visWsAll = getVisibleWorkspaceIndices(ss);
    if (!isFocusedOverlayActiveOnScreen(ss, visWsAll, focusedHash)) {
      return { hasVisibleOverlayHeader: false, headerTabs: null };
    }
    const groupedHashes = /* @__PURE__ */ new Set();
    const visibleFloatingFrames = [];
    const collectContainerFloats = (c, isContainerFocused, isScratchpad) => {
      if (!c) return;
      for (const ff of getContainerFloatingFrames(c)) {
        for (const h of ff.tabs) groupedHashes.add(h);
        if (ff.tabs.length > 0) {
          visibleFloatingFrames.push({
            ff,
            isContainerFocused,
            activeFloatId: c.activeFloatingFrameId,
            isScratchpad
          });
        }
      }
    };
    if (physWs) {
      collectContainerFloats(physWs, !focusedVm && !spFocused, false);
    }
    for (const vm of ss.virtualMonitors) {
      if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
      const vmWs = ss.workspaces[vm.wsIndex];
      if (vmWs) {
        collectContainerFloats(vmWs, Boolean(focusedVm && focusedVm.id === vm.id && !spFocused), false);
      }
    }
    if (sp.visible) {
      collectContainerFloats(sp, spFocused, true);
    }
    const visibleUngroupedFloats = [];
    for (const h of STATE.floating) {
      if (groupedHashes.has(h)) continue;
      const meta = STATE.windows[h];
      if (!meta || !meta.win) continue;
      const lp = meta.lastPlacement;
      if (lp && lp.screenId && lp.screenId !== ss.screenId) continue;
      const isPinned = STATE.pinnedWindows.has(h);
      const isVis = isPinned ? true : lp ? lp.isScratchpad ? sp.visible : lp.wsIndex === ss.activeWsIndex || visibleWsIndices.has(lp.wsIndex) : true;
      if (!isVis || STATE.parked.has(h)) continue;
      const rank = STATE.focusHistory.indexOf(h);
      visibleUngroupedFloats.push({
        hash: h,
        isScratchpad: Boolean(lp && lp.isScratchpad),
        rank: rank === -1 ? 999999 : rank
      });
    }
    visibleUngroupedFloats.sort((a, b) => a.rank - b.rank);
    const hasVisibleOverlayHeader = Boolean(sp.visible) || visibleFloatingFrames.length > 0 || visibleUngroupedFloats.length > 0;
    if (!hasVisibleOverlayHeader) {
      return { hasVisibleOverlayHeader: false, headerTabs: null };
    }
    const formatFfLabel = (ff) => {
      const ah = ff.tabs[Math.min(ff.activeTab, Math.max(0, ff.tabs.length - 1))];
      const pseudoBadge = ah && STATE.pseudotiled.has(ah) ? "◰" : "";
      return `⧉${ff.id}${pseudoBadge}`;
    };
    if (focusedHash !== null) {
      for (const item of visibleFloatingFrames) {
        if (item.ff.tabs.includes(focusedHash)) {
          return {
            hasVisibleOverlayHeader: true,
            headerTabs: buildFrameHeaderTabsPayload(item.ff, formatFfLabel(item.ff), true)
          };
        }
      }
      if (sp.visible && !sp.floating) {
        for (const sf of getLeafFrames(sp.root)) {
          if (sf.tabs.includes(focusedHash)) {
            return {
              hasVisibleOverlayHeader: true,
              headerTabs: buildFrameHeaderTabsPayload(sf, sf.id, true)
            };
          }
        }
      }
      const focusedUngrouped = visibleUngroupedFloats.find((u) => u.hash === focusedHash);
      if (focusedUngrouped) {
        const h = focusedUngrouped.hash;
        return {
          hasVisibleOverlayHeader: true,
          headerTabs: {
            label: focusedUngrouped.isScratchpad ? "SP☁" : "⧉Float",
            active: true,
            activeTab: 0,
            tabs: [getWindowShortName(h) || "Window"],
            taggedTabs: [STATE.tagged.has(h)],
            urgentTabs: [STATE.urgent.has(h)],
            pseudoTabs: [STATE.pseudotiled.has(h)],
            windowHash: h,
            layer: "float"
          }
        };
      }
    }
    if (sp.visible) {
      if (sp.activeFloatingFrameId) {
        const spFf = visibleFloatingFrames.find((x) => x.isScratchpad && x.ff.id === sp.activeFloatingFrameId);
        if (spFf) {
          return {
            hasVisibleOverlayHeader: true,
            headerTabs: buildFrameHeaderTabsPayload(spFf.ff, formatFfLabel(spFf.ff), spFocused)
          };
        }
      }
      if (!sp.floating) {
        const spFrame = findFrameById(sp.root, sp.activeFrameId) || getLeafFrames(sp.root)[0];
        if (spFrame) {
          const spHasNonEmptyFloat = visibleFloatingFrames.some((x) => x.isScratchpad);
          if (spFrame.tabs.length > 0 || !spHasNonEmptyFloat) {
            return {
              hasVisibleOverlayHeader: true,
              headerTabs: buildFrameHeaderTabsPayload(
                spFrame,
                sp.zoomed ? `⤢ ${spFrame.id}` : spFrame.id,
                spFocused && !sp.activeFloatingFrameId
              )
            };
          }
        }
      }
      const firstSpFf = visibleFloatingFrames.find((x) => x.isScratchpad);
      if (firstSpFf) {
        return {
          hasVisibleOverlayHeader: true,
          headerTabs: buildFrameHeaderTabsPayload(firstSpFf.ff, formatFfLabel(firstSpFf.ff), spFocused)
        };
      }
    }
    if (visibleFloatingFrames.length > 0) {
      let best = visibleFloatingFrames[0];
      let bestScore = Infinity;
      for (const item of visibleFloatingFrames) {
        const isActiveInContainer = item.isContainerFocused && item.activeFloatId === item.ff.id && !STATE.armedEmptyFrame;
        const ah = item.ff.tabs[Math.min(item.ff.activeTab, item.ff.tabs.length - 1)];
        const r = ah ? STATE.focusHistory.indexOf(ah) : -1;
        const score = isActiveInContainer ? -1 : r === -1 ? 999999 : r;
        if (score < bestScore) {
          bestScore = score;
          best = item;
        }
      }
      const isFocusedFf = best.isContainerFocused && best.activeFloatId === best.ff.id && !STATE.armedEmptyFrame && (focusedHash === null || best.ff.tabs.includes(focusedHash));
      return {
        hasVisibleOverlayHeader: true,
        headerTabs: buildFrameHeaderTabsPayload(best.ff, formatFfLabel(best.ff), isFocusedFf)
      };
    }
    if (visibleUngroupedFloats.length > 0) {
      const u = visibleUngroupedFloats[0];
      const h = u.hash;
      return {
        hasVisibleOverlayHeader: true,
        headerTabs: {
          label: u.isScratchpad ? "SP☁" : "⧉Float",
          active: focusedHash === h,
          activeTab: 0,
          tabs: [getWindowShortName(h) || "Window"],
          taggedTabs: [STATE.tagged.has(h)],
          urgentTabs: [STATE.urgent.has(h)],
          pseudoTabs: [STATE.pseudotiled.has(h)]
        }
      };
    }
    return { hasVisibleOverlayHeader: true, headerTabs: null };
  }
  function formatFloatingBarLabel(ff) {
    const ah = ff.tabs[Math.min(ff.activeTab, Math.max(0, ff.tabs.length - 1))];
    const pseudoBadge = ah && STATE.pseudotiled.has(ah) ? "◰" : "";
    return `⧉${ff.id}${pseudoBadge}`;
  }
  function buildFloatingBarsPayload(ss, visibleWsIndices, svf) {
    const bars = [];
    const grouped = /* @__PURE__ */ new Set();
    const focusedHash = getEffectiveFocusedHash();
    const normX = (r) => Math.max(0, Math.min(1, (r.x - svf.x) / svf.width));
    const normW = (r) => Math.max(0, Math.min(1, r.width / svf.width));
    const pushFf = (ff, activeFloatId) => {
      if (ff.tabs.length === 0) return;
      const r = ff.floatRect;
      if (!r || r.width < 100 || r.height < 60) return;
      for (const h of ff.tabs) grouped.add(h);
      bars.push({
        ...buildFrameHeaderTabsPayload(
          ff,
          formatFloatingBarLabel(ff),
          ff.id === activeFloatId || focusedHash !== null && ff.tabs.includes(focusedHash)
        ),
        x: normX(r),
        w: normW(r),
        frameId: ff.id
      });
    };
    const physWs = ss.workspaces[ss.activeWsIndex];
    if (physWs) {
      for (const ff of getContainerFloatingFrames(physWs)) pushFf(ff, physWs.activeFloatingFrameId);
    }
    for (const vm of ss.virtualMonitors) {
      if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
      const vmWs = ss.workspaces[vm.wsIndex];
      if (!vmWs || vmWs === physWs) continue;
      for (const ff of getContainerFloatingFrames(vmWs)) pushFf(ff, vmWs.activeFloatingFrameId);
    }
    const sp = ss.scratchpad;
    if (sp.visible) {
      for (const ff of getContainerFloatingFrames(sp)) pushFf(ff, sp.activeFloatingFrameId);
    }
    for (const h of STATE.floating) {
      if (grouped.has(h)) continue;
      const meta = STATE.windows[h];
      if (!meta || !meta.win || STATE.parked.has(h)) continue;
      const lp = meta.lastPlacement;
      if (lp && lp.screenId && lp.screenId !== ss.screenId) continue;
      const isVis = STATE.pinnedWindows.has(h) ? true : lp ? lp.isScratchpad ? sp.visible : lp.wsIndex === ss.activeWsIndex || visibleWsIndices.has(lp.wsIndex) : true;
      if (!isVis) continue;
      const r = meta.lastAppliedRect || meta.floatRect || null;
      if (!r || r.width < 100 || r.height < 60) continue;
      const nm = getWindowShortName(h) || "Window";
      bars.push({
        label: nm,
        active: focusedHash === h,
        activeTab: 0,
        tabs: [nm],
        taggedTabs: [STATE.tagged.has(h)],
        urgentTabs: [STATE.urgent.has(h)],
        pseudoTabs: [STATE.pseudotiled.has(h)],
        x: normX(r),
        w: normW(r),
        windowHash: h
      });
    }
    return bars;
  }
  function formatTreeDiagram(node, activeFrameId, indent) {
    const pad = indent || "";
    if (!node) return "";
    if (node.type === "frame") {
      const isActive = node.id === activeFrameId;
      const marker = isActive ? "▶" : " ";
      const bracketOpen = isActive ? "[" : "(";
      const bracketClose = isActive ? "]" : ")";
      const maxBadge = node.maxH && node.maxV ? "⤢" : node.maxH ? "↔" : node.maxV ? "↕" : "";
      const layoutCode = ":" + (node.layout === "horizontal" ? "H" : node.layout === "max" ? "M" : node.layout === "grid" ? "G" : "V");
      const frameTag = `${node.id}${layoutCode}${maxBadge}`.padEnd(5, " ");
      const tabsViewport = formatFixedWidthTabs(node, CONFIG.HUD_VISIBLE_TABS);
      return `${pad}${marker}${bracketOpen}${frameTag}${bracketClose} ${tabsViewport}`;
    }
    const pct = Math.round((node.ratio || 0.5) * 100);
    const dirLabel = node.dir === "v" ? `⫿ V-Split ${pct}/${100 - pct}` : `⫾ H-Split ${pct}/${100 - pct}`;
    return [
      `${pad}${dirLabel}`,
      formatTreeDiagram(node.first, activeFrameId, pad + " ├─"),
      formatTreeDiagram(node.second, activeFrameId, pad + " └─")
    ].join("\n");
  }
  function buildAsciiSplitMap(root, activeFrameId, bounds, labelForFrame, cols = 30, rows = 7) {
    const grid = Array.from({ length: rows }, () => Array(cols).fill(" "));
    const rects = computeFrameRects(root, bounds, 0);
    const frames = getLeafFrames(root);
    const orderedFrames = frames.filter((f) => f.id !== activeFrameId).concat(frames.filter((f) => f.id === activeFrameId));
    for (const f of orderedFrames) {
      const baseRect = rects[f.id];
      if (!baseRect) continue;
      const isFocused = f.id === activeFrameId;
      const r = isFocused ? getEffectiveFrameRect(f, baseRect, bounds, 0) : baseRect;
      const c0 = Math.max(0, Math.min(cols - 1, Math.floor((r.x - bounds.x) / bounds.width * cols)));
      const c1 = Math.max(
        c0 + 1,
        Math.min(cols - 1, Math.round((r.x - bounds.x + r.width) / bounds.width * (cols - 1)))
      );
      const r0 = Math.max(0, Math.min(rows - 1, Math.floor((r.y - bounds.y) / bounds.height * rows)));
      const r1 = Math.max(
        r0 + 1,
        Math.min(rows - 1, Math.round((r.y - bounds.y + r.height) / bounds.height * (rows - 1)))
      );
      const hChar = isFocused ? "═" : "─";
      const vChar = isFocused ? "║" : "│";
      const fillChar = isFocused ? "░" : " ";
      for (let rr = r0 + 1; rr < r1; rr++) {
        for (let cc = c0 + 1; cc < c1; cc++) {
          grid[rr][cc] = fillChar;
        }
      }
      for (let c = c0; c <= c1; c++) {
        grid[r0][c] = hChar;
        grid[r1][c] = hChar;
      }
      for (let rr = r0; rr <= r1; rr++) {
        grid[rr][c0] = vChar;
        grid[rr][c1] = vChar;
      }
      grid[r0][c0] = isFocused ? "╔" : "┌";
      grid[r0][c1] = isFocused ? "╗" : "┐";
      grid[r1][c0] = isFocused ? "╚" : "└";
      grid[r1][c1] = isFocused ? "╝" : "┘";
      const rawLabel = labelForFrame ? labelForFrame(f, isFocused, r) : `${isFocused ? "*" : ""}${f.id}(${f.tabs.length})`;
      const labelLines = rawLabel.split("\n");
      const boxInnerH = Math.max(1, r1 - r0 - 1);
      const linesToDraw = labelLines.slice(0, boxInnerH);
      const startR = Math.max(r0 + 1, Math.floor((r0 + r1 - linesToDraw.length) / 2) + 1);
      for (let li = 0; li < linesToDraw.length; li++) {
        const rowIdx = startR + li;
        if (rowIdx <= r0 || rowIdx >= r1) continue;
        const lineText = linesToDraw[li];
        const maxChars = Math.max(0, c1 - c0 - 1);
        const clipped = lineText.length > maxChars ? lineText.slice(0, maxChars) : lineText;
        const startC = Math.max(c0 + 1, Math.floor((c0 + c1 - clipped.length) / 2) + 1);
        for (let i = 0; i < clipped.length && startC + i < c1; i++) {
          grid[rowIdx][startC + i] = clipped[i];
        }
      }
    }
    return grid.map((row) => row.join("")).join("\n");
  }
  function computeHudOrigin(modalFrame, screen) {
    const vf = screen.visibleFrame();
    const margin = 10;
    switch (CONFIG.HUD_CORNER) {
      case "bottom-right":
        return {
          x: Math.round(vf.x + vf.width - modalFrame.width - margin),
          y: Math.round(vf.y + margin)
        };
      case "bottom-left":
        return {
          x: Math.round(vf.x + margin),
          y: Math.round(vf.y + margin)
        };
      case "top-left":
        return {
          x: Math.round(vf.x + margin),
          y: Math.round(vf.y + vf.height - modalFrame.height - margin)
        };
      case "top-right":
      default:
        return {
          x: Math.round(vf.x + vf.width - modalFrame.width - margin),
          y: Math.round(vf.y + vf.height - modalFrame.height - margin)
        };
    }
  }
  var lastLiveHudJson = "";
  var macHudSendTimer = null;
  var pendingMacHudJson = null;
  var macHudSendInFlight = false;
  var macHudQueuedJson = null;
  var macDesktopBgBinPath = null;
  var macDesktopBgResolving = false;
  function resolveMacDesktopBgBin(onResolved) {
    if (macDesktopBgBinPath) {
      if (onResolved) onResolved(macDesktopBgBinPath);
      return;
    }
    if (macDesktopBgResolving) return;
    macDesktopBgResolving = true;
    try {
      runShell(
        'for BIN in "$HOME/.local/bin/phoenix-hlwm-bg" /opt/homebrew/bin/phoenix-hlwm-bg /usr/local/bin/phoenix-hlwm-bg; do   if [ -x "$BIN" ]; then printf "%s" "$BIN"; exit 0; fi; done; command -v phoenix-hlwm-bg 2>/dev/null || true',
        (task) => {
          macDesktopBgResolving = false;
          const found = (task.output || "").trim();
          if (found) {
            macDesktopBgBinPath = found;
            if (onResolved) onResolved(found);
          }
        }
      );
    } catch (e) {
      macDesktopBgResolving = false;
    }
  }
  function sendMacLiveHudOverSocket(jsonPayload) {
    if (macHudSendInFlight) {
      macHudQueuedJson = jsonPayload;
      return;
    }
    const sendNow = (bin) => {
      macHudSendInFlight = true;
      try {
        Task.run(bin, ["--send", jsonPayload], () => {
          macHudSendInFlight = false;
          const next = macHudQueuedJson;
          macHudQueuedJson = null;
          if (next !== null) {
            sendMacLiveHudOverSocket(next);
          }
        });
      } catch (e) {
        macHudSendInFlight = false;
      }
    };
    if (macDesktopBgBinPath) {
      sendNow(macDesktopBgBinPath);
    } else {
      resolveMacDesktopBgBin(sendNow);
    }
  }
  function cancelPendingMacHudSend() {
    if (macHudSendTimer !== null) {
      try {
        Timer.off(macHudSendTimer);
      } catch (e) {
      }
      macHudSendTimer = null;
    }
    pendingMacHudJson = null;
    macHudQueuedJson = null;
  }
  function syncMacDesktopBgDaemon(enabled) {
    if (isNonMac()) return;
    if (typeof Phoenix !== "undefined" && typeof Phoenix.publishHud === "function") return;
    if (enabled) {
      const startDaemon = (bin) => {
        try {
          runShell(
            `PIDFILE=/tmp/phoenix-hlwm-bg.pid; if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE" 2>/dev/null)" 2>/dev/null; then exit 0; fi; nohup "${bin}" >/dev/null 2>&1 &`,
            () => {
              if (STATE.desktopBg && lastLiveHudJson) {
                Timer.after(0.15, () => {
                  if (STATE.desktopBg && lastLiveHudJson) {
                    sendMacLiveHudOverSocket(lastLiveHudJson);
                  }
                });
              }
            }
          );
        } catch (e) {
        }
      };
      resolveMacDesktopBgBin(startDaemon);
    } else {
      lastLiveHudJson = "";
      cancelPendingMacHudSend();
      if (macDesktopBgBinPath) {
        sendMacLiveHudOverSocket("null");
      }
      try {
        runShell(
          'PIDFILE=/tmp/phoenix-hlwm-bg.pid; if [ -f "$PIDFILE" ]; then   PID=$(cat "$PIDFILE" 2>/dev/null);   if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then kill -TERM "$PID" 2>/dev/null || true; fi; fi'
        );
      } catch (e) {
      }
    }
  }
  function reloadDesktopBg() {
    const scr = currentScreen();
    const hasNativePublish = typeof Phoenix !== "undefined" && typeof Phoenix.publishHud === "function";
    lastLiveHudJson = "";
    if (hasNativePublish) {
      try {
        Phoenix.publishHud(null);
      } catch (e) {
      }
      Timer.after(0.05, () => {
        lastLiveHudJson = "";
        renderPersistentHUD(scr);
        renderFrameTabBars(scr);
      });
      notifyToast("Desktop BG reloaded", 1);
      return;
    }
    if (!isNonMac()) {
      cancelPendingMacHudSend();
      resolveMacDesktopBgBin((bin) => {
        try {
          runShell(
            `PIDFILE=/tmp/phoenix-hlwm-bg.pid; if [ -f "$PIDFILE" ]; then PID=$(cat "$PIDFILE" 2>/dev/null); [ -n "$PID" ] && kill -TERM "$PID" 2>/dev/null || true; fi; pkill -x phoenix-hlwm-bg 2>/dev/null || true; rm -f "$PIDFILE" /tmp/phoenix-hlwm-hud.sock; sleep 0.1; nohup "${bin}" >/dev/null 2>&1 &`,
            () => {
              Timer.after(0.25, () => {
                if (!STATE.desktopBg) return;
                lastLiveHudJson = "";
                renderPersistentHUD(currentScreen());
              });
            }
          );
        } catch (e) {
        }
      });
      notifyToast("Desktop BG reloading...", 1);
    }
  }
  function publishLiveHudSnapshot(scr, ss) {
    const hasNativePublish = typeof Phoenix !== "undefined" && typeof Phoenix.publishHud === "function";
    const useMacSocket = !hasNativePublish && !isNonMac();
    if (!hasNativePublish && !useMacSocket) return;
    if (!STATE.desktopBg) {
      if (lastLiveHudJson !== "" || macHudSendTimer !== null) {
        lastLiveHudJson = "";
        if (hasNativePublish) {
          try {
            Phoenix.publishHud(null);
          } catch (e) {
          }
        } else if (useMacSocket) {
          cancelPendingMacHudSend();
          if (macDesktopBgBinPath) {
            sendMacLiveHudOverSocket("null");
          }
        }
      }
      return;
    }
    if (!scr || !ss) return;
    try {
      const ws = getActiveWorkspace(ss);
      if (!ws) return;
      const svf = scr.flippedVisibleFrame();
      if (!svf || svf.width <= 0 || svf.height <= 0) return;
      const physBounds = getEffectivePhysicalBounds(ss, svf, scr);
      if (!physBounds || physBounds.width <= 0 || physBounds.height <= 0) return;
      const gap = Math.max(0, Number(CONFIG.GAP) || 0);
      const isNotion = Boolean(STATE.fakeNotionWM);
      const focusedVm = getFocusedVirtualMonitor(ss);
      const sp = ss.scratchpad;
      const spFocused = Boolean(sp.visible && sp.focused);
      const overlayState = getVisibleFloatingOverlayInfo(ss, getVisibleWorkspaceIndices(ss));
      const normX = (px) => Math.max(0, Math.min(1, (px - svf.x) / svf.width));
      const normY = (py) => Math.max(0, Math.min(1, (py - svf.y) / svf.height));
      const normW = (pw) => Math.max(0, Math.min(1, pw / svf.width));
      const normH = (ph) => Math.max(0, Math.min(1, ph / svf.height));
      let activeTitle = "";
      const frames = [];
      const titleBars = [];
      const hlwmStripH = !isNotion ? getHlwmTitleBarHeight(scr) : 0;
      const hlwmVisualBarH = !isNotion ? getHlwmTitleBarVisualHeight(scr) : 0;
      const appendHlwmTitleBars = (f, r, isFocusedFrame, isZoomed) => {
        if (isNotion || !shouldShowHlwmTitleBar(f, false)) return;
        if (hlwmStripH <= 0 || hlwmVisualBarH <= 0 || r.height <= hlwmStripH + 40) return;
        const safeActive = Math.max(0, Math.min(f.activeTab, Math.max(0, f.tabs.length - 1)));
        const algo = f.layout || "vertical";
        const clientCanBeActive = isFocusedFrame && !overlayState.hasVisibleOverlayHeader && !STATE.armedEmptyFrame;
        const pushMaxTitleBar = () => {
          titleBars.push({
            frameId: f.id,
            x: normX(r.x),
            y: normY(r.y),
            w: normW(r.width),
            h: normH(hlwmVisualBarH),
            tileX: normX(r.x),
            tileY: normY(r.y),
            tileW: normW(r.width),
            tileH: normH(r.height),
            active: clientCanBeActive,
            activeTab: safeActive,
            tabIndices: f.tabs.map((_, idx) => idx),
            tabs: f.tabs.map((h) => getWindowShortName(h) || "Window"),
            taggedTabs: f.tabs.map((h) => STATE.tagged.has(h)),
            urgentTabs: f.tabs.map((h) => STATE.urgent.has(h)),
            pseudoTabs: f.tabs.map((h) => STATE.pseudotiled.has(h))
          });
        };
        if (isZoomed) {
          if (algo === "max") {
            pushMaxTitleBar();
          } else {
            const ah = f.tabs[safeActive];
            titleBars.push({
              frameId: f.id,
              x: normX(r.x),
              y: normY(r.y),
              w: normW(r.width),
              h: normH(hlwmVisualBarH),
              tileX: normX(r.x),
              tileY: normY(r.y),
              tileW: normW(r.width),
              tileH: normH(r.height),
              active: clientCanBeActive,
              activeTab: 0,
              tabIndices: [safeActive],
              tabs: [getWindowShortName(ah) || "Window"],
              taggedTabs: [STATE.tagged.has(ah)],
              urgentTabs: [STATE.urgent.has(ah)],
              pseudoTabs: [STATE.pseudotiled.has(ah)]
            });
          }
          return;
        }
        if (algo === "max" && f.tabs.length >= 2) {
          pushMaxTitleBar();
          return;
        }
        const rawTiles = computeRawFrameTileRects(f, r);
        const clientRects = computeFrameClientRects(f, r, scr, false);
        for (let i = 0; i < f.tabs.length; i++) {
          const rawTile = rawTiles[i] || r;
          if (rawTile.height <= hlwmStripH + 40) continue;
          const h = f.tabs[i];
          const clientArea = clientRects[i] || rawTile;
          const winRect = getWindowTargetRect(h, clientArea);
          const barX = winRect.x;
          const barW = winRect.width;
          const barY = Math.max(rawTile.y, winRect.y - hlwmStripH);
          titleBars.push({
            frameId: f.id,
            x: normX(barX),
            y: normY(barY),
            w: normW(barW),
            h: normH(hlwmVisualBarH),
            tileX: normX(rawTile.x),
            tileY: normY(rawTile.y),
            tileW: normW(rawTile.width),
            tileH: normH(rawTile.height),
            active: clientCanBeActive && i === safeActive,
            activeTab: 0,
            tabIndices: [i],
            tabs: [getWindowShortName(h) || "Window"],
            taggedTabs: [STATE.tagged.has(h)],
            urgentTabs: [STATE.urgent.has(h)],
            pseudoTabs: [STATE.pseudotiled.has(h)]
          });
        }
      };
      const appendFrameEntry = (f, r, isFocused, isZoomed = false) => {
        const safeActive = Math.max(0, Math.min(f.activeTab, Math.max(0, f.tabs.length - 1)));
        const activeHash = f.tabs[safeActive];
        const title = activeHash ? getWindowShortName(activeHash) : "";
        if (isFocused && title) activeTitle = title;
        const hasUrgent = f.tabs.some((h) => STATE.urgent.has(h));
        frames.push({
          id: f.id,
          x: normX(r.x),
          y: normY(r.y),
          w: normW(r.width),
          h: normH(r.height),
          active: isFocused,
          layout: f.layout || "vertical",
          count: f.tabs.length,
          title,
          urgent: hasUrgent,
          topRow: r.y <= physBounds.y + gap + 4,
          activeTab: safeActive,
          tabs: f.tabs.map((h) => getWindowShortName(h) || "Window"),
          taggedTabs: f.tabs.map((h) => STATE.tagged.has(h)),
          urgentTabs: f.tabs.map((h) => STATE.urgent.has(h))
        });
        appendHlwmTitleBars(f, r, isFocused, isZoomed);
      };
      const collectContainerFrames = (cWs, cBounds, isContainerFocused) => {
        if (!cWs || cWs.floating || cBounds.width <= 0 || cBounds.height <= 0) return;
        if (cWs.zoomed) {
          const zf = findFrameById(cWs.root, cWs.activeFrameId);
          if (zf && zf.tabs.length > 0) {
            appendFrameEntry(zf, computeZoomRect(cBounds), isContainerFocused, true);
            return;
          }
        }
        const rects = computeFrameRects(cWs.root, cBounds, gap);
        for (const f of getLeafFrames(cWs.root)) {
          const base = rects[f.id] || cBounds;
          const isFocused = isContainerFocused && f.id === cWs.activeFrameId;
          const r = getEffectiveFrameRect(f, base, cBounds, gap);
          appendFrameEntry(f, r, isFocused, false);
        }
      };
      const physWs = ss.workspaces[ss.activeWsIndex];
      collectContainerFrames(physWs, physBounds, !focusedVm && !spFocused);
      for (const vm of ss.virtualMonitors) {
        if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
        const vmWs = ss.workspaces[vm.wsIndex];
        const isVmFocused = Boolean(focusedVm && focusedVm.id === vm.id && !spFocused);
        collectContainerFrames(vmWs, getEffectiveVmBounds(ss, vm, svf), isVmFocused);
      }
      if (spFocused) {
        let spFocusFrame;
        if (sp.activeFloatingFrameId) {
          spFocusFrame = getContainerFloatingFrames(sp).find((f) => f.id === sp.activeFloatingFrameId);
        }
        if (!spFocusFrame) {
          spFocusFrame = findFrameById(sp.root, sp.activeFrameId) || getLeafFrames(sp.root)[0];
        }
        const spHash = spFocusFrame ? spFocusFrame.tabs[spFocusFrame.activeTab] : void 0;
        if (spHash) {
          const spTitle = getWindowShortName(spHash);
          if (spTitle) activeTitle = spTitle;
        }
      } else {
        const effFocused = getEffectiveFocusedHash();
        if (effFocused !== null && STATE.windows[effFocused]?.win && !STATE.parked.has(effFocused)) {
          const effTitle = getWindowShortName(effFocused);
          if (effTitle) activeTitle = effTitle;
        } else if (!STATE.armedEmptyFrame) {
          const activeWs = focusedVm ? ss.workspaces[focusedVm.wsIndex] : physWs;
          const activeFf = activeWs?.activeFloatingFrameId ? getContainerFloatingFrames(activeWs).find((f) => f.id === activeWs.activeFloatingFrameId) : void 0;
          const ffHash = activeFf && activeFf.tabs.length > 0 ? activeFf.tabs[Math.max(0, Math.min(activeFf.activeTab, activeFf.tabs.length - 1))] : void 0;
          if (ffHash) {
            const ffTitle = getWindowShortName(ffHash);
            if (ffTitle) activeTitle = ffTitle;
          }
        }
      }
      const visibleWsIndices = /* @__PURE__ */ new Set();
      for (const vm of ss.virtualMonitors) {
        if (isVirtualMonitorActiveForCurrentWs(vm, ss)) {
          visibleWsIndices.add(vm.wsIndex);
        }
      }
      const urgentWsIndices = /* @__PURE__ */ new Set();
      if (STATE.urgent.size > 0) {
        for (const h of STATE.urgent.keys()) {
          const lp = STATE.windows[h]?.lastPlacement;
          if (lp && !lp.isScratchpad && lp.screenId === ss.screenId) {
            urgentWsIndices.add(lp.wsIndex);
          }
        }
        for (const w of ss.workspaces) {
          if (urgentWsIndices.has(w.index)) continue;
          if (getLeafFrames(w.root).some((f) => f.tabs.some((h) => STATE.urgent.has(h))) || getContainerFloatingFrames(w).some((f) => f.tabs.some((h) => STATE.urgent.has(h)))) {
            urgentWsIndices.add(w.index);
          }
        }
      }
      const workspaces = ss.workspaces.map((w) => {
        const count = getLeafFrames(w.root).reduce((acc, f) => acc + f.tabs.length, 0) + getContainerFloatingFrames(w).reduce((acc, f) => acc + f.tabs.length, 0);
        const active = w.index === ss.activeWsIndex;
        return {
          index: w.index,
          name: w.name,
          count,
          active,
          visible: !active && visibleWsIndices.has(w.index),
          urgent: urgentWsIndices.has(w.index)
        };
      });
      const statusParts = [];
      if (STATE.lastNavLabel) statusParts.push(STATE.lastNavLabel);
      if (STATE.lastActionLabel) statusParts.push(STATE.lastActionLabel);
      const floatingBars = buildFloatingBarsPayload(ss, visibleWsIndices, svf);
      let floatCount = floatingBars.reduce((acc, b) => acc + b.tabs.length, 0);
      const countFloatingWsTabs = (w) => {
        if (!w || !w.floating) return;
        for (const f of getLeafFrames(w.root)) {
          for (const h of f.tabs) {
            if (STATE.windows[h] && STATE.windows[h].win) floatCount++;
          }
        }
      };
      countFloatingWsTabs(ss.workspaces[ss.activeWsIndex]);
      for (const vm of ss.virtualMonitors) {
        if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
        countFloatingWsTabs(ss.workspaces[vm.wsIndex]);
      }
      if (sp.visible && sp.floating) {
        for (const f of getLeafFrames(sp.root)) {
          for (const h of f.tabs) {
            if (STATE.windows[h] && STATE.windows[h].win) floatCount++;
          }
        }
      }
      let spCount = 0;
      for (const f of getLeafFrames(sp.root)) {
        for (const h of f.tabs) {
          if (STATE.windows[h] && STATE.windows[h].win) spCount++;
        }
      }
      for (const ff of getContainerFloatingFrames(sp)) {
        for (const h of ff.tabs) {
          if (STATE.windows[h] && STATE.windows[h].win) spCount++;
        }
      }
      const vmCount = ss.virtualMonitors.length;
      const vmActive = Boolean(focusedVm && !spFocused);
      const activeTheme = resolveActiveThemePalette(isNotion, STATE.hlwmTheme, STATE.fnwmTheme);
      const payload = {
        screen: scr.identifier(),
        mode: isNotion ? "notion" : "hlwm",
        bgWallpaper: Boolean(STATE.bgWallpaper),
        themeName: activeTheme.name,
        theme: activeTheme,
        tabBarHeight: isNotion ? NOTION_TAB_STRIP_HEIGHT : HLWM_TITLE_BAR_HEIGHT,
        titleWhen: STATE.titleWhen,
        headerType: STATE.headerType,
        hideTilingHeaders: isNotion ? isLayeredTopBarHeaderType(STATE.headerType) || baseHeaderType(STATE.headerType) === "top_bar_active" && overlayState.hasVisibleOverlayHeader : false,
        headerTabs: STATE.headerType !== "hud_bar" ? overlayState.headerTabs : null,
        floatingBars,
        titleBars,
        floatCount,
        spCount,
        spVisible: Boolean(sp.visible),
        spFocused: Boolean(spFocused),
        vmCount,
        vmActive,
        activeWsIndex: ss.activeWsIndex,
        activeWsName: ws.name,
        activeTitle,
        gap,
        pad: ss.physicalPad || { top: 0, right: 0, bottom: 0, left: 0 },
        floating: Boolean(ws.floating),
        paused: Boolean(STATE.wmPaused),
        hudVisible: Boolean(STATE.hudVisible),
        workspaces,
        frames,
        status: statusParts.join(" | ")
      };
      const serialized = JSON.stringify(payload);
      if (serialized !== lastLiveHudJson) {
        lastLiveHudJson = serialized;
        if (hasNativePublish) {
          Phoenix.publishHud(payload);
        } else if (useMacSocket) {
          pendingMacHudJson = serialized;
          if (macHudSendTimer !== null) {
            try {
              Timer.off(macHudSendTimer);
            } catch (e) {
            }
          }
          macHudSendTimer = Timer.after(0.025, () => {
            macHudSendTimer = null;
            if (!STATE.desktopBg) return;
            const toSend = pendingMacHudJson;
            pendingMacHudJson = null;
            if (toSend) {
              sendMacLiveHudOverSocket(toSend);
            }
          });
        }
      }
    } catch (e) {
    }
  }
  function renderPersistentHUD(screen) {
    const scr = screen || currentScreen();
    if (!scr) return;
    const ss = getScreenState(scr);
    if (ss) {
      publishLiveHudSnapshot(scr, ss);
    }
    if (!STATE.hudVisible) {
      if (STATE.hudModal && STATE.hudShown) {
        STATE.hudModal.origin = OFFSCREEN_ORIGIN;
      }
      return;
    }
    if (!ss) return;
    const physWs = ss.workspaces[ss.activeWsIndex] || ss.workspaces[0];
    const focusedVm = getFocusedVirtualMonitor(ss);
    const ws = getActiveWorkspace(ss);
    const sp = ss.scratchpad;
    const svf = scr.flippedVisibleFrame();
    const modeBadges = [];
    if (STATE.wmPaused) modeBadges.push(`⏸ PAUSED(${META_SYM}F12)`);
    if (STATE.hotkeysPassthrough) modeBadges.push(`⌨ PASSTHRU(${ALTMETA_SYM}F12)`);
    if (STATE.resizeMode) modeBadges.push("⇄ RESIZE");
    if (STATE.monitorLayoutMode) modeBadges.push("◫ MONITOR-MODE");
    if (!STATE.fakeNotionWM && ws.floating) modeBadges.push("☁ FLOAT-WS");
    if (sp.visible && sp.focused ? sp.zoomed : ws.zoomed) modeBadges.push("⤢ ZOOM");
    if (sp.visible) modeBadges.push(sp.focused ? "▣ SCRATCH*" : "▢ SCRATCH");
    if (focusedVm && (!sp.visible || !sp.focused)) {
      const pin = focusedVm.pinned ? "📌" : "";
      const tagBind = focusedVm.boundWsIndex !== void 0 && focusedVm.boundWsIndex !== null ? `@W${focusedVm.boundWsIndex + 1}` : "";
      modeBadges.push(`▣ ${pin}${focusedVm.name}${tagBind}`);
    }
    if (STATE.urgent.size > 0) {
      modeBadges.push(`! ${STATE.urgent.size} URG(${META_SYM}${STATE.fakeNotionWM ? "O" : "I"})`);
    }
    if (STATE.tagged.size > 0) modeBadges.push(`🏷 ${STATE.tagged.size}`);
    if (STATE.shaded.size > 0) modeBadges.push(`▬ ${STATE.shaded.size}`);
    if (STATE.pseudotiled.size > 0) modeBadges.push(`◰ ${STATE.pseudotiled.size}`);
    if (!STATE.fakeNotionWM && STATE.floating.size > 0) modeBadges.push(`⧉ ${STATE.floating.size}`);
    const wsMinimizedCount = STATE.minimized.filter(
      (m) => m.screenId === ss.screenId && (sp.visible && sp.focused ? m.isScratchpad : !m.isScratchpad && m.wsIndex === ws.index)
    ).length;
    if (wsMinimizedCount > 0) modeBadges.push(`⊟ ${wsMinimizedCount}`);
    if (STATE.fullScreenSpaces.size > 0) {
      try {
        const curSpace = scr.currentSpace();
        if (curSpace && curSpace.isFullScreen()) {
          const fsEntry = STATE.fullScreenSpaces.get(Number(curSpace.hash()));
          modeBadges.push(`⛶ FS${fsEntry && fsEntry.appName ? ":" + fsEntry.appName.slice(0, 12) : ""}`);
        }
      } catch (e) {
      }
    }
    const wmTitle = STATE.fakeNotionWM ? "herbstluftwm (fakeNotion)" : "herbstluftwm";
    const activeWsLabel = focusedVm && (!sp.visible || !sp.focused) ? `${focusedVm.name}:${ws.name}` : physWs.name;
    const header = `${wmTitle} │ ${activeWsLabel}/${ss.workspaces.length}${modeBadges.length ? " │ " + modeBadges.join(" ") : ""}`;
    const activeTreeRoot = sp.visible && sp.focused ? sp.root : ws.root;
    const activeId = sp.visible && sp.focused ? sp.activeFrameId : ws.activeFrameId;
    const activeMonitorNodeId = focusedVm ? focusedVm.id : "physical";
    const asciiMap = STATE.monitorLayoutMode && ss.monitorTree ? buildAsciiSplitMap(ss.monitorTree, activeMonitorNodeId, svf, (f, isFocused) => {
      const prefix = isFocused ? "*" : "";
      if (f.id === "physical") return `${prefix}Phys`;
      const vm = ss.virtualMonitors.find((v) => v.id === f.id);
      return `${prefix}${vm ? vm.name.slice(0, 7) : f.id}`;
    }) : buildAsciiSplitMap(activeTreeRoot, activeId, svf);
    const isPhysicalFocused = (!sp.visible || !sp.focused) && !focusedVm && !physWs.activeFloatingFrameId;
    const wsDiagram = formatTreeDiagram(
      physWs.root,
      isPhysicalFocused ? physWs.activeFrameId : null,
      ""
    );
    const lines = [header];
    if (STATE.restoreProgress) {
      const p = STATE.restoreProgress;
      const verb = p.action === "opening" ? "opening…" : "restoring";
      lines.push(
        `⟳ [${p.current}/${p.total}] [${p.wsLabel}:${p.appLabel}] ${verb} (✓${p.restored} ↗${p.opened}${p.skipped ? ` ⊘${p.skipped}` : ""})`
      );
    }
    lines.push(asciiMap, "─── Desktop Splits (< >) ───", wsDiagram);
    const physFloatFrames = getContainerFloatingFrames(physWs);
    if (physFloatFrames.length > 0) {
      lines.push("─── Floating Groups ───");
      for (const ff of physFloatFrames) {
        const isFocused = (!sp.visible || !sp.focused) && !focusedVm && physWs.activeFloatingFrameId === ff.id;
        lines.push(formatTreeDiagram(ff, isFocused ? ff.id : null, ""));
      }
    }
    if (ss.virtualMonitors.length > 0) {
      lines.push("─── Virtual Monitors ───");
      for (const vm of ss.virtualMonitors) {
        const vmWs = ss.workspaces[vm.wsIndex];
        const vmWsLabel = vmWs ? vmWs.name : `WS ${vm.wsIndex + 1}`;
        const pin = vm.pinned ? "📌" : "";
        const tagBind = vm.boundWsIndex !== void 0 && vm.boundWsIndex !== null ? ` @WS${vm.boundWsIndex + 1}` : "";
        const kbStr = vm.keybinds && vm.keybinds.length > 0 ? ` ⌨ ${vm.keybinds.map((k) => `${k.action}:${k.spec}`).join(", ")}` : "";
        const isActiveHere = isVirtualMonitorActiveForCurrentWs(vm, ss);
        const isVmFocused = Boolean(focusedVm && focusedVm.id === vm.id && (!sp.visible || !sp.focused));
        if (!vm.visible) {
          lines.push(` ▫ ${pin}${vm.name}${tagBind} (${vmWsLabel}) [hidden]${kbStr}`);
        } else if (!isActiveHere) {
          lines.push(` ▫ ${pin}${vm.name}${tagBind} (${vmWsLabel}) [bound]${kbStr}`);
        } else {
          lines.push(`${isVmFocused ? "▶" : " "}▣ ${pin}${vm.name}${tagBind} (${vmWsLabel})${kbStr}`);
          if (vmWs) {
            lines.push(formatTreeDiagram(vmWs.root, isVmFocused ? vmWs.activeFrameId : null, "  "));
          }
        }
      }
    }
    if (sp.visible) {
      const spFloatBadge = sp.floating ? " ☁ FLOAT" : "";
      lines.push(`─── Scratchpad Splits${spFloatBadge} ───`);
      lines.push(formatTreeDiagram(sp.root, sp.focused ? sp.activeFrameId : null, ""));
    }
    if (STATE.lastNavLabel || STATE.lastActionLabel) {
      const parts = [];
      if (STATE.lastNavLabel) parts.push(STATE.lastNavLabel);
      if (STATE.lastActionLabel) parts.push(STATE.lastActionLabel);
      lines.push(parts.join(" | "));
    }
    const text = lines.join("\n");
    if (!STATE.hudModal) {
      const m = new Modal();
      m.appearance = "dark";
      m.font = CONFIG.HUD_FONT;
      m.weight = CONFIG.HUD_WEIGHT;
      m.duration = 0;
      m.animationDuration = 0;
      m.hasShadow = true;
      m.textAlignment = "left";
      STATE.hudModal = m;
      STATE.hudShown = false;
    }
    STATE.hudModal.text = text;
    const mf = STATE.hudModal.frame();
    STATE.hudModal.origin = computeHudOrigin(mf, scr);
    if (!STATE.hudShown) {
      STATE.hudModal.show();
      STATE.hudShown = true;
    }
  }
  function getPooledFrameBarModal(index) {
    while (STATE.frameBarPool.length <= index) {
      const m = new Modal();
      m.appearance = "dark";
      m.font = CONFIG.HUD_FONT;
      m.weight = 10;
      m.duration = 0;
      m.animationDuration = 0;
      m.hasShadow = false;
      m.textAlignment = "left";
      m.text = " ";
      m.origin = OFFSCREEN_ORIGIN;
      m.show();
      STATE.frameBarPool.push(m);
    }
    return STATE.frameBarPool[index];
  }
  function hideAllPooledFrameBars(fromIndex) {
    const start = fromIndex || 0;
    for (let i = start; i < STATE.frameBarPool.length; i++) {
      try {
        STATE.frameBarPool[i].origin = OFFSCREEN_ORIGIN;
      } catch (e) {
      }
    }
  }
  function renderFrameTabBars(screen) {
    const scr = screen || currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    const svf = scr.flippedVisibleFrame();
    const primaryScreen = Screen.all()[0] || scr;
    const primaryH = primaryScreen.frame().height;
    const focusedVm = getFocusedVirtualMonitor(ss);
    const sp = ss.scratchpad;
    const spFocused = Boolean(sp.visible && sp.focused);
    const physWs = ss.workspaces[ss.activeWsIndex];
    if (STATE.desktopBg && STATE.headerType !== "hud_bar") {
      hideAllPooledFrameBars(0);
      return;
    }
    const visibleWsIndices = /* @__PURE__ */ new Set();
    for (const vm of ss.virtualMonitors) {
      if (isVirtualMonitorActiveForCurrentWs(vm, ss)) {
        visibleWsIndices.add(vm.wsIndex);
      }
    }
    const overlayState = getVisibleFloatingOverlayInfo(ss, visibleWsIndices);
    const hasMultiTabFloat = getContainerFloatingFrames(physWs).some((f) => f.tabs.length > 1) || ss.virtualMonitors.some(
      (vm) => isVirtualMonitorActiveForCurrentWs(vm, ss) && getContainerFloatingFrames(ss.workspaces[vm.wsIndex]).some((f) => f.tabs.length > 1)
    ) || sp.visible && getContainerFloatingFrames(sp).some((f) => f.tabs.length > 1);
    const hudBarExplicitOverlay = STATE.desktopBg && STATE.headerType === "hud_bar" && overlayState.hasVisibleOverlayHeader;
    const floatOrScratchOnly = !CONFIG.SHOW_FRAME_TAB_BARS && (STATE.fakeNotionWM || hasMultiTabFloat || hudBarExplicitOverlay);
    if (!CONFIG.SHOW_FRAME_TAB_BARS && !floatOrScratchOnly) {
      hideAllPooledFrameBars(0);
      return;
    }
    let slotIdx = 0;
    let focusedWinHash = null;
    let focusedWinRect = null;
    try {
      const fw = Window.focused();
      if (fw) {
        focusedWinHash = Number(fw.hash()) || null;
        const fr = fw.frame();
        if (fr && fr.width > 0 && fr.height > 0) focusedWinRect = fr;
      }
    } catch (e) {
    }
    const rectsOverlap = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
    const floatingOcclusionRects = [];
    const placeBar = (text, rect, isActive, aboveRect, skipIfOccludedBy) => {
      const bar = getPooledFrameBarModal(slotIdx);
      if (isNonMac()) {
        bar.appearance = STATE.fakeNotionWM ? isActive ? "notion-tab-active" : "notion-tab-normal" : isActive ? "hlwm-tab-active" : "hlwm-tab-normal";
      }
      bar.text = text;
      const bf = bar.frame();
      const notionHeaderTop = STATE.fakeNotionWM ? Math.max(0, Math.round(ss.physicalPad?.headerTop || 0)) : 0;
      const barTop = aboveRect ? Math.max(svf.y + notionHeaderTop, Math.round(rect.y - bf.height - 2)) : Math.round(rect.y + 2);
      const rawX = STATE.desktopBg ? Math.round(rect.x + (rect.width - bf.width) / 2) : Math.round(rect.x + 4);
      const barX = STATE.desktopBg ? Math.max(Math.round(svf.x + 2), Math.min(Math.round(svf.x + svf.width - bf.width - 2), rawX)) : rawX;
      const barRect = {
        x: barX,
        y: barTop,
        width: bf.width,
        height: bf.height
      };
      if (!isActive && skipIfOccludedBy && skipIfOccludedBy.some((occ) => rectsOverlap(barRect, occ))) {
        return null;
      }
      const unflippedY = primaryH - barTop - bf.height;
      bar.origin = {
        x: barRect.x,
        y: Math.round(unflippedY)
      };
      slotIdx++;
      return barRect;
    };
    const renderFloatingGroupBars = (floatingFrames, activeFloatId, bounds, isContainerFocused) => {
      const armedEmptyInContainer = Boolean(isContainerFocused && !activeFloatId && STATE.armedEmptyFrame);
      for (const ff of floatingFrames) {
        if (ff.tabs.length === 0) continue;
        if (!CONFIG.SHOW_FRAME_TAB_BARS && !STATE.fakeNotionWM && ff.tabs.length < 2) continue;
        const baseRect = ff.floatRect;
        if (!baseRect || baseRect.width < 80 || baseRect.height < 40) continue;
        let anchorRect = getEffectiveFrameRect(ff, baseRect, bounds, CONFIG.GAP);
        const activeHash = ff.tabs[Math.min(ff.activeTab, ff.tabs.length - 1)];
        const activeMeta = activeHash ? STATE.windows[activeHash] : null;
        if (activeHash && STATE.pseudotiled.has(activeHash) && activeMeta?.pseudoFloatRect) {
          anchorRect = { ...activeMeta.pseudoFloatRect };
        }
        if (activeMeta && activeMeta.win && !STATE.parked.has(activeHash)) {
          try {
            const live = activeMeta.win.frame();
            if (live && live.width >= 80 && live.height >= 40) {
              anchorRect = live;
            }
          } catch (e) {
          }
        }
        const osFocusedElsewhere = focusedWinHash !== null && !ff.tabs.includes(focusedWinHash);
        const isFocused = !osFocusedElsewhere && !armedEmptyInContainer && isContainerFocused && (Boolean(activeFloatId) && activeFloatId === ff.id || focusedWinHash !== null && ff.tabs.includes(focusedWinHash));
        if ((osFocusedElsewhere || !isFocused) && focusedWinRect) {
          const barBand = {
            x: anchorRect.x,
            y: Math.max(svf.y, anchorRect.y - 26),
            width: anchorRect.width,
            height: 28
          };
          if (rectsOverlap(barBand, focusedWinRect)) continue;
        }
        const tabsViewport = formatFixedWidthTabs(ff, CONFIG.BAR_VISIBLE_TABS);
        const pseudoBadge = activeHash && STATE.pseudotiled.has(activeHash) ? "◰" : "";
        const placed = placeBar(
          `${isFocused ? "▶▓" : " ░"} ⧉${ff.id}${pseudoBadge} │ ${tabsViewport}`,
          anchorRect,
          isFocused,
          true
        );
        if (placed) {
          floatingOcclusionRects.push(anchorRect);
          floatingOcclusionRects.push({
            x: placed.x,
            y: placed.y - 4,
            width: placed.width,
            height: placed.height + 8
          });
        }
      }
    };
    const renderTreeBars = (root, activeFrameId, bounds, isContainerFocused, isZoomed) => {
      if (isZoomed) {
        const activeFrame = findFrameById(root, activeFrameId);
        if (activeFrame && activeFrame.tabs.length > 0) {
          const gap = CONFIG.GAP;
          const zoomRect = {
            x: Math.round(bounds.x + gap),
            y: Math.round(bounds.y + gap),
            width: Math.max(200, Math.round(bounds.width - gap * 2)),
            height: Math.max(140, Math.round(bounds.height - gap * 2))
          };
          const tabsViewport = formatFixedWidthTabs(activeFrame, CONFIG.BAR_VISIBLE_TABS);
          placeBar(
            `${isContainerFocused ? "▶▓" : " ░"} ⤢ ${activeFrame.id} │ ${tabsViewport}`,
            zoomRect,
            isContainerFocused
          );
          return;
        }
      }
      const rects = computeFrameRects(root, bounds, CONFIG.GAP);
      const frames = getLeafFrames(root);
      for (const f of frames) {
        const baseRect = rects[f.id];
        if (!baseRect) continue;
        const isFocusedFrame = isContainerFocused && f.id === activeFrameId;
        const effRect = isFocusedFrame ? getEffectiveFrameRect(f, baseRect, bounds, CONFIG.GAP) : baseRect;
        const effectiveAlgo = f.layout || "vertical";
        const isMultiTiled = f.tabs.length > 1 && effectiveAlgo !== "max";
        if (isMultiTiled) {
          for (let i = 0; i < f.tabs.length; i++) {
            const h = f.tabs[i];
            const meta = STATE.windows[h];
            if (!meta || !meta.win || STATE.parked.has(h)) continue;
            let winRect = meta.lastAppliedRect ? meta.lastAppliedRect : null;
            if (!winRect) {
              try {
                winRect = meta.win.frame();
              } catch (e) {
              }
            }
            if (!winRect || winRect.width < 80 || winRect.height < 40) continue;
            const isWinFocused = isFocusedFrame && i === f.activeTab;
            const pinBadge = STATE.pseudotiled.has(h) ? "◰" : "";
            const tagBadge = STATE.tagged.has(h) ? "+" : "";
            const name = getWindowShortName(h).slice(0, CONFIG.TAB_NAME_WIDTH || 14);
            placeBar(
              `${isWinFocused ? "▶▓" : " ░"} ${f.id} │ ${i + 1}:${tagBadge}${pinBadge}${name}`,
              winRect,
              isWinFocused,
              false,
              floatingOcclusionRects
            );
          }
        } else {
          let r = effRect;
          const activeHash = f.tabs.length > 0 ? f.tabs[Math.min(f.activeTab, f.tabs.length - 1)] : null;
          if (activeHash !== null && STATE.pseudotiled.has(activeHash)) {
            const meta = STATE.windows[activeHash];
            let pseudoRect = meta && meta.lastAppliedRect ? meta.lastAppliedRect : null;
            if (!pseudoRect && meta && meta.win) {
              try {
                pseudoRect = meta.win.frame();
              } catch (e) {
              }
            }
            if (pseudoRect && pseudoRect.width >= 100 && pseudoRect.height >= 60) {
              r = pseudoRect;
            }
          }
          const tabsViewport = formatFixedWidthTabs(f, CONFIG.BAR_VISIBLE_TABS);
          placeBar(
            `${isFocusedFrame ? "▶▓" : " ░"} ${f.id} │ ${tabsViewport}`,
            r,
            isFocusedFrame,
            false,
            floatingOcclusionRects
          );
        }
      }
    };
    const physBounds = getEffectivePhysicalBounds(ss, svf, scr);
    if (physWs) {
      renderFloatingGroupBars(
        getContainerFloatingFrames(physWs),
        physWs.activeFloatingFrameId,
        physBounds,
        !focusedVm && !spFocused
      );
    }
    for (const vm of ss.virtualMonitors) {
      if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
      const vmWs = ss.workspaces[vm.wsIndex];
      if (!vmWs) continue;
      renderFloatingGroupBars(
        getContainerFloatingFrames(vmWs),
        vmWs.activeFloatingFrameId,
        getEffectiveVmBounds(ss, vm, svf),
        Boolean(focusedVm && focusedVm.id === vm.id && !spFocused)
      );
    }
    const spFloatingFrames = sp.visible ? getContainerFloatingFrames(sp) : [];
    if (sp.visible) {
      const spBounds = boxToRect(svf, sp.box);
      renderFloatingGroupBars(spFloatingFrames, sp.activeFloatingFrameId, spBounds, spFocused);
    }
    if (!floatOrScratchOnly && !overlayState.hasVisibleOverlayHeader) {
      if (physWs && !physWs.floating) {
        renderTreeBars(
          physWs.root,
          physWs.activeFrameId,
          physBounds,
          !focusedVm && !spFocused && !physWs.activeFloatingFrameId,
          physWs.zoomed
        );
      }
      for (const vm of ss.virtualMonitors) {
        if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
        const vmWs = ss.workspaces[vm.wsIndex];
        if (!vmWs || vmWs.floating) continue;
        const isVmFocused = Boolean(
          focusedVm && focusedVm.id === vm.id && !spFocused && !vmWs.activeFloatingFrameId
        );
        renderTreeBars(
          vmWs.root,
          vmWs.activeFrameId,
          getEffectiveVmBounds(ss, vm, svf),
          isVmFocused,
          vmWs.zoomed
        );
      }
    }
    if (sp.visible && !sp.floating) {
      const spBounds = boxToRect(svf, sp.box);
      const spIsSingleEmptyRootBehindFloat = Boolean(
        spFloatingFrames.length > 0 && sp.activeFloatingFrameId && sp.root.type === "frame" && sp.root.tabs.length === 0
      );
      if (!spIsSingleEmptyRootBehindFloat) {
        renderTreeBars(sp.root, sp.activeFrameId, spBounds, spFocused && !sp.activeFloatingFrameId, sp.zoomed);
      }
    }
    hideAllPooledFrameBars(slotIdx);
  }
  function notifyToast(msg, durationSec) {
    const scr = currentScreen();
    if (!scr) return;
    if (STATE.toastTimer) {
      Timer.off(STATE.toastTimer);
      STATE.toastTimer = null;
    }
    if (!STATE.toastModal) {
      const m = new Modal();
      m.appearance = "dark";
      m.font = CONFIG.HUD_FONT;
      m.weight = 13;
      m.duration = 0;
      m.animationDuration = 0;
      m.hasShadow = true;
      m.textAlignment = "left";
      STATE.toastModal = m;
      STATE.toastShown = false;
    }
    STATE.toastModal.text = msg;
    const mf = STATE.toastModal.frame();
    const vf = scr.visibleFrame();
    STATE.toastModal.origin = {
      x: Math.round(vf.x + (vf.width - mf.width) / 2),
      y: Math.round(vf.y + (vf.height - mf.height) / 2)
    };
    if (!STATE.toastShown) {
      STATE.toastModal.show();
      STATE.toastShown = true;
    }
    STATE.toastTimer = Timer.after(durationSec || 1.3, () => {
      if (STATE.toastModal) {
        STATE.toastModal.origin = OFFSCREEN_ORIGIN;
      }
      STATE.toastTimer = null;
    });
  }

  // src/herbstluftwm.ts
  var HLWM_LAYOUT_CYCLE = ["vertical", "horizontal", "max", "grid"];
  function hlwmCycleLayout() {
    const ctx = getActiveTreeContext();
    const frame = findFrameById(ctx.root, ctx.activeFrameId);
    if (!frame) return;
    const current = frame.layout || "vertical";
    const order = frame.tabs.length === 2 ? ["vertical", "horizontal", "max"] : HLWM_LAYOUT_CYCLE;
    const idx = order.indexOf(current);
    const next = order[(idx + 1) % order.length];
    frame.layout = next;
    for (const h of frame.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
    applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Frame ${frame.id} layout: ${next}`, 1);
  }
  function clearContextZoom(ctx) {
    if (ctx.isScratchpad) {
      if (ctx.screenState.scratchpad.zoomed) ctx.screenState.scratchpad.zoomed = false;
    } else if (ctx.workspace && ctx.workspace.zoomed) {
      ctx.workspace.zoomed = false;
    }
  }
  function hlwmSplitExplode() {
    const ctx = getActiveTreeContext();
    clearContextZoom(ctx);
    const target = findFrameById(ctx.root, ctx.activeFrameId);
    if (!target) return;
    normalizeFrameTabsAndScroll(target);
    const windowCount = target.tabs.length;
    const layout = target.layout || "vertical";
    const rects = computeFrameRects(ctx.root, ctx.bounds, CONFIG.GAP);
    const baseRect = rects[target.id] || ctx.bounds;
    const alignAuto = baseRect.width > baseRect.height ? "v" : "h";
    let dir;
    if (windowCount <= 1 || layout === "max") {
      dir = alignAuto;
    } else if (layout === "grid" && windowCount === 2) {
      dir = "v";
    } else if (layout === "horizontal") {
      dir = "v";
    } else {
      dir = "h";
    }
    const nc1 = Math.ceil(windowCount / 2);
    let ratio = 0.5;
    if ((layout === "horizontal" || layout === "vertical") && windowCount > 1) {
      ratio = Math.min(0.9, Math.max(0.1, nc1 / windowCount));
    }
    const firstFrame = createFrameNode(ctx.isScratchpad ? "SP" : "F");
    const secondFrame = createFrameNode(ctx.isScratchpad ? "SP" : "F");
    firstFrame.layout = layout;
    secondFrame.layout = layout;
    firstFrame.tabs = target.tabs.slice(0, nc1);
    secondFrame.tabs = target.tabs.slice(nc1);
    const focusedInSecond = windowCount > 1 && target.activeTab >= nc1;
    if (focusedInSecond) {
      firstFrame.activeTab = Math.max(0, firstFrame.tabs.length - 1);
      secondFrame.activeTab = Math.min(target.activeTab - nc1, Math.max(0, secondFrame.tabs.length - 1));
    } else {
      firstFrame.activeTab = Math.min(target.activeTab, Math.max(0, firstFrame.tabs.length - 1));
      secondFrame.activeTab = 0;
    }
    for (const h of target.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
    const splitNode = {
      id: nextNodeId("S"),
      type: "split",
      dir,
      ratio,
      first: firstFrame,
      second: secondFrame
    };
    const parent = findParentOfNode(ctx.root, target.id, null);
    if (!parent) {
      ctx.root = splitNode;
    } else if (parent.first.id === target.id) {
      parent.first = splitNode;
    } else {
      parent.second = splitNode;
    }
    ctx.activeFrameId = focusedInSecond ? secondFrame.id : firstFrame.id;
    applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  }
  function findNeighborTabIndexInFrame(frame, dir) {
    const n = frame.tabs.length;
    if (n <= 1) return null;
    const algo = frame.layout || "max";
    const cur = frame.activeTab;
    if (algo === "vertical") {
      if (dir === "up" && cur > 0) return cur - 1;
      if (dir === "down" && cur < n - 1) return cur + 1;
      return null;
    }
    if (algo === "horizontal") {
      if (dir === "left" && cur > 0) return cur - 1;
      if (dir === "right" && cur < n - 1) return cur + 1;
      return null;
    }
    if (algo === "grid") {
      const cols = Math.ceil(Math.sqrt(n));
      const row = Math.floor(cur / cols);
      const col = cur % cols;
      if (dir === "left" && col > 0) return cur - 1;
      if (dir === "right" && col + 1 < cols && cur + 1 < n) return cur + 1;
      if (dir === "up" && row > 0) return cur - cols;
      if (dir === "down" && cur + cols < n) return cur + cols;
      return null;
    }
    return null;
  }
  function findNeighborFrameInDirection(frames, rects, currentFrameId, dir) {
    const curRect = rects[currentFrameId];
    if (!curRect) return null;
    const curCx = curRect.x + curRect.width / 2;
    const curCy = curRect.y + curRect.height / 2;
    let best = null;
    for (const f of frames) {
      if (f.id === currentFrameId) continue;
      const r = rects[f.id];
      if (!r) continue;
      const cx = r.x + r.width / 2;
      const cy = r.y + r.height / 2;
      let primaryDist = 0;
      let secondaryDist = 0;
      let overlap = 0;
      if (dir === "left") {
        if (cx >= curCx - 4) continue;
        primaryDist = Math.max(0, curRect.x - (r.x + r.width));
        secondaryDist = Math.abs(cy - curCy);
        overlap = Math.max(0, Math.min(curRect.y + curRect.height, r.y + r.height) - Math.max(curRect.y, r.y));
      } else if (dir === "right") {
        if (cx <= curCx + 4) continue;
        primaryDist = Math.max(0, r.x - (curRect.x + curRect.width));
        secondaryDist = Math.abs(cy - curCy);
        overlap = Math.max(0, Math.min(curRect.y + curRect.height, r.y + r.height) - Math.max(curRect.y, r.y));
      } else if (dir === "up") {
        if (cy >= curCy - 4) continue;
        primaryDist = Math.max(0, curRect.y - (r.y + r.height));
        secondaryDist = Math.abs(cx - curCx);
        overlap = Math.max(0, Math.min(curRect.x + curRect.width, r.x + r.width) - Math.max(curRect.x, r.x));
      } else {
        if (cy <= curCy + 4) continue;
        primaryDist = Math.max(0, r.y - (curRect.y + curRect.height));
        secondaryDist = Math.abs(cx - curCx);
        overlap = Math.max(0, Math.min(curRect.x + curRect.width, r.x + r.width) - Math.max(curRect.x, r.x));
      }
      const score = primaryDist * 4 + secondaryDist - (overlap > 0 ? 5e3 : 0);
      if (!best || score < best.score) {
        best = { frame: f, score };
      }
    }
    return best ? best.frame : null;
  }
  function hlwmToggleWorkspaceFloating() {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    if (ss.scratchpad.visible && ss.scratchpad.focused) {
      const sp = ss.scratchpad;
      const spFrames = getLeafFrames(sp.root);
      if (sp.floating) {
        for (const f of spFrames) {
          for (const h of f.tabs) {
            const meta = STATE.windows[h];
            if (!meta || !meta.win) continue;
            try {
              const live = meta.win.frame();
              if (live && live.width >= 100 && live.height >= 60) {
                meta.floatRect = { ...live };
              }
            } catch (e) {
            }
            meta.lastAppliedRect = null;
          }
        }
        sp.floating = false;
        dlog("float", () => "FLOAT-SP off (→tiling)");
        applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
        notifyToast("Scratchpad: Tiling mode", 1.2);
      } else {
        sp.floating = true;
        dlog("float", () => "FLOAT-SP on");
        for (const f of spFrames) {
          for (const h of f.tabs) {
            const meta = STATE.windows[h];
            if (!meta) continue;
            const ruleRect = resolveRuleFloatRectForHash(h, scr, meta.floatRect);
            if (ruleRect) {
              meta.floatRect = ruleRect;
            }
            meta.lastAppliedRect = null;
          }
        }
        applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
        notifyToast("Scratchpad: Floating mode (☁ FLOAT-SP)", 1.2);
      }
      return;
    }
    const ws = getActiveWorkspace(ss);
    const frames = getLeafFrames(ws.root);
    if (ws.floating) {
      for (const f of frames) {
        for (const h of f.tabs) {
          const meta = STATE.windows[h];
          if (!meta || !meta.win) continue;
          try {
            const live = meta.win.frame();
            if (live && live.width >= 100 && live.height >= 60) {
              meta.floatRect = { ...live };
            }
          } catch (e) {
          }
          meta.lastAppliedRect = null;
        }
      }
      ws.floating = false;
      dlog("float", () => `FLOAT-WS off (→tiling) ${ws.name}`);
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast(`${ws.name}: Tiling mode`, 1.2);
    } else {
      ws.floating = true;
      dlog("float", () => `FLOAT-WS on ${ws.name}`);
      for (const f of frames) {
        for (const h of f.tabs) {
          const meta = STATE.windows[h];
          if (!meta) continue;
          const ruleRect = resolveRuleFloatRectForHash(h, scr, meta.floatRect);
          if (ruleRect) {
            meta.floatRect = ruleRect;
          }
          meta.lastAppliedRect = null;
        }
      }
      if (STATE.fakeNotionWM) {
        convertFloatingContainerTabsToFrames(ws, getEffectivePhysicalBounds(ss, scr.flippedVisibleFrame(), scr));
      }
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast(`${ws.name}: Floating mode (tag floating)`, 1.2);
    }
  }
  function getFocusedFloatingWindow() {
    try {
      if (STATE.armedEmptyFrame) return null;
      const fw = Window.focused();
      if (!fw) return null;
      const h = registerWindow(fw);
      if (!h || STATE.parked.has(h)) return null;
      const scr = fw.screen() || currentScreen();
      if (!scr) return null;
      const ss = getScreenState(scr);
      const spFocused = Boolean(ss && ss.scratchpad.visible && ss.scratchpad.focused);
      const visibleWsIndices = ss ? getVisibleWorkspaceIndices(ss) : null;
      if (STATE.floating.has(h)) {
        if (spFocused) {
          const lp = STATE.windows[h]?.lastPlacement;
          if (!lp || !lp.isScratchpad) return null;
        } else if (ss && visibleWsIndices && !STATE.pinnedWindows.has(h)) {
          const lp = STATE.windows[h]?.lastPlacement;
          if (lp && !lp.isScratchpad && lp.wsIndex !== ss.activeWsIndex && !visibleWsIndices.has(lp.wsIndex)) {
            return null;
          }
        }
        return { win: fw, hash: h, screen: scr };
      }
      if (spFocused) {
        if (ss && ss.scratchpad.floating) {
          const loc2 = findWindowLocation(h);
          if (loc2 && loc2.type === "scratchpad") {
            return { win: fw, hash: h, screen: scr };
          }
        }
        return null;
      }
      const loc = findWindowLocation(h);
      if (loc && loc.type === "workspace" && loc.workspace.floating && (!ss || !visibleWsIndices || loc.workspace.index === ss.activeWsIndex || visibleWsIndices.has(loc.workspace.index))) {
        return { win: fw, hash: h, screen: scr };
      }
      return null;
    } catch (e) {
      return null;
    }
  }
  function getAllFloatingHashesOnScreen(scr) {
    const out = /* @__PURE__ */ new Set();
    const sid = scr.identifier();
    for (const h of STATE.floating) {
      if (STATE.parked.has(h)) continue;
      out.add(h);
    }
    const ss = getScreenState(scr);
    if (ss) {
      const ws = getActiveWorkspace(ss);
      if (ss.scratchpad.visible && ss.scratchpad.floating) {
        for (const f of getLeafFrames(ss.scratchpad.root)) {
          for (const h of f.tabs) {
            if (STATE.windows[h] && STATE.windows[h].win) {
              out.add(h);
            }
          }
        }
      }
      if (ws && ws.floating) {
        for (const f of getLeafFrames(ws.root)) {
          for (const h of f.tabs) {
            if (STATE.windows[h] && STATE.windows[h].win) {
              try {
                const wScr = STATE.windows[h].win.screen();
                if (!wScr || wScr.identifier() === sid) out.add(h);
              } catch (e) {
              }
            }
          }
        }
      }
    }
    return Array.from(out);
  }
  function intervalsIntersect(aLow, aHigh, bLow, bHigh) {
    return aLow < bHigh && bLow < aHigh;
  }
  function findFloatingCollisionDelta(scr, selfHash, focusRect, dir) {
    const svf = scr.flippedVisibleFrame();
    const gap = CONFIG.GAP;
    const sid = scr.identifier();
    const obstacles = [
      // Artificial 0-thickness screen edge barriers
      { x: svf.x, y: svf.y, width: svf.width, height: 0 },
      // top
      { x: svf.x, y: svf.y, width: 0, height: svf.height },
      // left
      { x: svf.x + svf.width, y: svf.y, width: 0, height: svf.height },
      // right
      { x: svf.x, y: svf.y + svf.height, width: svf.width, height: 0 }
      // bottom
    ];
    for (const h of getAllFloatingHashesOnScreen(scr)) {
      if (h === selfHash) continue;
      const meta = STATE.windows[h];
      if (!meta || !meta.win) continue;
      try {
        const wScr = meta.win.screen();
        if (wScr && wScr.identifier() !== sid) continue;
        if (meta.win.isMinimized() || meta.win.isFullScreen()) continue;
        const r = meta.win.frame();
        if (r && r.width > 0 && r.height > 0) {
          obstacles.push(r);
        }
      } catch (e) {
      }
    }
    const padded = obstacles.map((r) => ({
      x: r.x - gap,
      y: r.y - gap,
      width: r.width + 2 * gap,
      height: r.height + 2 * gap
    }));
    const fLeft = focusRect.x;
    const fRight = focusRect.x + focusRect.width;
    const fTop = focusRect.y;
    const fBottom = focusRect.y + focusRect.height;
    let bestDist = Infinity;
    let dx = 0;
    let dy = 0;
    for (const r of padded) {
      const rLeft = r.x;
      const rRight = r.x + r.width;
      const rTop = r.y;
      const rBottom = r.y + r.height;
      if (dir === "right") {
        if (rLeft <= fRight + 1) continue;
        if (!intervalsIntersect(fTop, fBottom, rTop, rBottom)) continue;
        const d = rLeft - fRight;
        if (d < bestDist) {
          bestDist = d;
          dx = d;
          dy = 0;
        }
      } else if (dir === "left") {
        if (rRight >= fLeft - 1) continue;
        if (!intervalsIntersect(fTop, fBottom, rTop, rBottom)) continue;
        const d = fLeft - rRight;
        if (d < bestDist) {
          bestDist = d;
          dx = -d;
          dy = 0;
        }
      } else if (dir === "down") {
        if (rTop <= fBottom + 1) continue;
        if (!intervalsIntersect(fLeft, fRight, rLeft, rRight)) continue;
        const d = rTop - fBottom;
        if (d < bestDist) {
          bestDist = d;
          dx = 0;
          dy = d;
        }
      } else {
        if (rBottom >= fTop - 1) continue;
        if (!intervalsIntersect(fLeft, fRight, rLeft, rRight)) continue;
        const d = fTop - rBottom;
        if (d < bestDist) {
          bestDist = d;
          dx = 0;
          dy = -d;
        }
      }
    }
    return { dx: Math.round(dx), dy: Math.round(dy) };
  }
  function applyFloatingRect(win, hash, rect, options) {
    setEventGuard(180);
    const mode = options?.mode || "resize";
    const loc = findWindowLocation(hash);
    const isPseudo = STATE.pseudotiled.has(hash);
    if (loc && loc.type === "floating_frame") {
      if (mode === "move") {
        const prevBase = (isPseudo ? STATE.windows[hash]?.pseudoFloatRect : null) || loc.frame.floatRect || rect;
        const dx = Math.round(rect.x - prevBase.x);
        const dy = Math.round(rect.y - prevBase.y);
        if (loc.frame.floatRect) {
          loc.frame.floatRect = {
            x: Math.round(loc.frame.floatRect.x + dx),
            y: Math.round(loc.frame.floatRect.y + dy),
            width: isPseudo ? loc.frame.floatRect.width : rect.width,
            height: isPseudo ? loc.frame.floatRect.height : rect.height
          };
        } else {
          loc.frame.floatRect = { ...rect };
        }
        for (const th of loc.frame.tabs) {
          const tMeta = STATE.windows[th];
          if (!tMeta) continue;
          if (th === hash && isPseudo) {
            tMeta.pseudoFloatRect = { ...rect };
          } else if (tMeta.pseudoFloatRect) {
            tMeta.pseudoFloatRect = {
              x: Math.round(tMeta.pseudoFloatRect.x + dx),
              y: Math.round(tMeta.pseudoFloatRect.y + dy),
              width: tMeta.pseudoFloatRect.width,
              height: tMeta.pseudoFloatRect.height
            };
          }
          tMeta.floatRect = { ...loc.frame.floatRect };
          tMeta.lastAppliedRect = th === hash ? { ...rect } : null;
        }
      } else if (isPseudo) {
        if (STATE.windows[hash]) {
          STATE.windows[hash].pseudoFloatRect = { ...rect };
          STATE.windows[hash].lastAppliedRect = { ...rect };
        }
      } else {
        loc.frame.floatRect = { ...rect };
        for (const th of loc.frame.tabs) {
          const tMeta = STATE.windows[th];
          if (!tMeta || STATE.pseudotiled.has(th)) continue;
          tMeta.floatRect = { ...rect };
          tMeta.lastAppliedRect = th === hash ? { ...rect } : null;
        }
      }
    } else if (STATE.windows[hash]) {
      if (isPseudo) STATE.windows[hash].pseudoFloatRect = { ...rect };
      STATE.windows[hash].floatRect = { ...rect };
      STATE.windows[hash].lastAppliedRect = { ...rect };
    }
    try {
      win.setFrame(rect);
      win.raise();
    } catch (e) {
    }
    try {
      const scr = win.screen() || currentScreen();
      if (scr) {
        renderFrameTabBars(scr);
        renderPersistentHUD(scr);
      }
    } catch (e) {
    }
  }
  function hlwmShiftFloatingWindow(dir) {
    const fl = getFocusedFloatingWindow();
    if (!fl) return false;
    let curRect;
    try {
      curRect = fl.win.frame();
    } catch (e) {
      return false;
    }
    const { dx, dy } = findFloatingCollisionDelta(fl.screen, fl.hash, curRect, dir);
    if (dx === 0 && dy === 0) return false;
    const nextRect = {
      x: Math.round(curRect.x + dx),
      y: Math.round(curRect.y + dy),
      width: Math.round(curRect.width),
      height: Math.round(curRect.height)
    };
    applyFloatingRect(fl.win, fl.hash, nextRect, { mode: "move" });
    return true;
  }
  function hlwmResizeFloatingWindow(dir) {
    const fl = getFocusedFloatingWindow();
    if (!fl) return false;
    let curRect;
    try {
      curRect = fl.win.frame();
    } catch (e) {
      return false;
    }
    const clearAxisMax = (horizontal) => {
      const loc = findWindowLocation(fl.hash);
      const meta = STATE.windows[fl.hash];
      if (loc && loc.type === "floating_frame" && !STATE.pseudotiled.has(fl.hash)) {
        if (horizontal) {
          loc.frame.maxH = false;
          loc.frame.floatMaxH = null;
        } else {
          loc.frame.maxV = false;
          loc.frame.floatMaxV = null;
        }
      }
      if (meta) {
        if (horizontal) meta.floatMaxH = null;
        else meta.floatMaxV = null;
      }
    };
    const isHoriz = dir === "left" || dir === "right";
    const { dx, dy } = findFloatingCollisionDelta(fl.screen, fl.hash, curRect, dir);
    if (dx !== 0 || dy !== 0) {
      const growRect = { ...curRect };
      if (dir === "right") {
        growRect.width = Math.round(curRect.width + dx);
      } else if (dir === "left") {
        growRect.x = Math.round(curRect.x + dx);
        growRect.width = Math.round(curRect.width - dx);
      } else if (dir === "down") {
        growRect.height = Math.round(curRect.height + dy);
      } else {
        growRect.y = Math.round(curRect.y + dy);
        growRect.height = Math.round(curRect.height - dy);
      }
      clearAxisMax(isHoriz);
      applyFloatingRect(fl.win, fl.hash, growRect, { mode: "resize" });
      return true;
    }
    const MIN_W = 160;
    const MIN_H = 120;
    const shrinkRect = { ...curRect };
    if (dir === "right") {
      if (curRect.width <= MIN_W) return false;
      const newW = Math.max(MIN_W, Math.round(curRect.width / 2));
      shrinkRect.x = Math.round(curRect.x + (curRect.width - newW));
      shrinkRect.width = newW;
    } else if (dir === "left") {
      if (curRect.width <= MIN_W) return false;
      shrinkRect.width = Math.max(MIN_W, Math.round(curRect.width / 2));
    } else if (dir === "down") {
      if (curRect.height <= MIN_H) return false;
      const newH = Math.max(MIN_H, Math.round(curRect.height / 2));
      shrinkRect.y = Math.round(curRect.y + (curRect.height - newH));
      shrinkRect.height = newH;
    } else {
      if (curRect.height <= MIN_H) return false;
      shrinkRect.height = Math.max(MIN_H, Math.round(curRect.height / 2));
    }
    clearAxisMax(isHoriz);
    applyFloatingRect(fl.win, fl.hash, shrinkRect, { mode: "resize" });
    return true;
  }
  function resetFocusedFloatingWindow() {
    const fl = getFocusedFloatingWindow();
    if (!fl) return false;
    const svf = fl.screen.flippedVisibleFrame();
    const rect = {
      x: Math.round(svf.x + svf.width * 0.18),
      y: Math.round(svf.y + svf.height * 0.15),
      width: Math.round(svf.width * 0.64),
      height: Math.round(svf.height * 0.68)
    };
    applyFloatingRect(fl.win, fl.hash, rect, { mode: "resize" });
    if (STATE.windows[fl.hash]) {
      STATE.windows[fl.hash].floatMaxH = null;
      STATE.windows[fl.hash].floatMaxV = null;
    }
    return true;
  }
  function centerFocusedFloatingWindow() {
    const fl = getFocusedFloatingWindow();
    if (!fl) return false;
    let curRect;
    try {
      curRect = fl.win.frame();
    } catch (e) {
      return false;
    }
    const svf = fl.screen.flippedVisibleFrame();
    const w = Math.min(svf.width, Math.max(160, Math.round(curRect.width)));
    const h = Math.min(svf.height, Math.max(120, Math.round(curRect.height)));
    const rect = {
      x: Math.round(svf.x + (svf.width - w) / 2),
      y: Math.round(svf.y + (svf.height - h) / 2),
      width: w,
      height: h
    };
    applyFloatingRect(fl.win, fl.hash, rect, { mode: "move" });
    if (STATE.windows[fl.hash]) {
      STATE.windows[fl.hash].floatMaxH = null;
      STATE.windows[fl.hash].floatMaxV = null;
    }
    return true;
  }
  function centerFocusedWindow() {
    if (centerFocusedFloatingWindow()) return true;
    const pt = getFocusedPseudotiledWindow();
    if (pt) {
      const meta = STATE.windows[pt.hash];
      if (meta) {
        const ctx2 = getActiveTreeContext();
        const cur = meta.floatRect || {
          x: ctx2.bounds.x,
          y: ctx2.bounds.y,
          width: Math.round(ctx2.bounds.width * 0.65),
          height: Math.round(ctx2.bounds.height * 0.65)
        };
        meta.floatRect = {
          x: Math.round(ctx2.bounds.x + (ctx2.bounds.width - cur.width) / 2),
          y: Math.round(ctx2.bounds.y + (ctx2.bounds.height - cur.height) / 2),
          width: cur.width,
          height: cur.height
        };
        meta.lastAppliedRect = null;
        applyLayout(ctx2.screen, { forceResize: true, focusActive: false });
        return true;
      }
    }
    const ctx = getActiveTreeContext();
    if (ctx.isScratchpad) {
      const box = ctx.screenState.scratchpad.box;
      box.x = Math.max(0, (1 - box.w) / 2);
      box.y = Math.max(0, (1 - box.h) / 2);
      applyLayout(ctx.screen, { forceResize: true, focusActive: false });
      return true;
    }
    if (ctx.virtualMonitor) {
      const box = ctx.virtualMonitor.box;
      box.x = Math.max(0, (1 - box.w) / 2);
      box.y = Math.max(0, (1 - box.h) / 2);
      applyLayout(ctx.screen, { forceResize: true, focusActive: false });
      return true;
    }
    return false;
  }
  function resetFocusedSizeOrSplit() {
    if (resetFocusedFloatingWindow()) return true;
    if (resetFocusedPseudotileWindow()) return true;
    const ctx = getActiveTreeContext();
    let changed = false;
    const match = findNearestAncestorSplit(ctx.root, ctx.activeFrameId, null);
    if (match) {
      match.split.ratio = 0.5;
      changed = true;
    }
    if (ctx.isScratchpad) {
      ctx.screenState.scratchpad.box = { x: 0.14, y: 0.14, w: 0.72, h: 0.72 };
      changed = true;
    }
    if (ctx.virtualMonitor) {
      ctx.virtualMonitor.box = { x: 0.14, y: 0.14, w: 0.72, h: 0.72 };
      changed = true;
    }
    if (changed) {
      applyLayout(ctx.screen, { forceResize: true, focusActive: false });
    }
    return changed;
  }
  function hlwmNudgeFloatingWindow(dir) {
    const fl = getFocusedFloatingWindow();
    if (!fl) return false;
    let curRect;
    try {
      curRect = fl.win.frame();
    } catch (e) {
      return false;
    }
    const svf = fl.screen.flippedVisibleFrame();
    const stepX = Math.max(32, Math.round(svf.width * CONFIG.RESIZE_STEP));
    const stepY = Math.max(24, Math.round(svf.height * CONFIG.RESIZE_STEP));
    const w = Math.round(curRect.width);
    const h = Math.round(curRect.height);
    let x = Math.round(curRect.x);
    let y = Math.round(curRect.y);
    if (dir === "left") x -= stepX;
    else if (dir === "right") x += stepX;
    else if (dir === "up") y -= stepY;
    else y += stepY;
    x = Math.max(svf.x, Math.min(svf.x + svf.width - w, x));
    y = Math.max(svf.y, Math.min(svf.y + svf.height - h, y));
    applyFloatingRect(fl.win, fl.hash, { x, y, width: w, height: h }, { mode: "move" });
    return true;
  }
  function hlwmFocusFromFloating(dir) {
    const fl = getFocusedFloatingWindow();
    if (!fl) return false;
    let curRect;
    try {
      curRect = fl.win.frame();
    } catch (e) {
      return false;
    }
    const curCx = curRect.x + curRect.width / 2;
    const curCy = curRect.y + curRect.height / 2;
    const sid = fl.screen.identifier();
    let best = null;
    for (const h of getAllFloatingHashesOnScreen(fl.screen)) {
      if (h === fl.hash) continue;
      const meta = STATE.windows[h];
      if (!meta || !meta.win) continue;
      try {
        const wScr = meta.win.screen();
        if (wScr && wScr.identifier() !== sid) continue;
        if (meta.win.isMinimized() || meta.win.isFullScreen()) continue;
        const r = meta.win.frame();
        const cx = r.x + r.width / 2;
        const cy = r.y + r.height / 2;
        let primary = 0;
        let secondary = 0;
        if (dir === "left") {
          if (cx >= curCx - 4) continue;
          primary = curCx - cx;
          secondary = Math.abs(cy - curCy);
        } else if (dir === "right") {
          if (cx <= curCx + 4) continue;
          primary = cx - curCx;
          secondary = Math.abs(cy - curCy);
        } else if (dir === "up") {
          if (cy >= curCy - 4) continue;
          primary = curCy - cy;
          secondary = Math.abs(cx - curCx);
        } else {
          if (cy <= curCy + 4) continue;
          primary = cy - curCy;
          secondary = Math.abs(cx - curCx);
        }
        const score = primary + secondary * 2;
        if (!best || score < best.score) {
          best = { win: meta.win, hash: h, score };
        }
      } catch (e) {
      }
    }
    if (best) {
      recordWindowFocus(fl.hash);
      recordWindowFocus(best.hash);
      const loc = findWindowLocation(best.hash);
      if (loc && loc.type === "workspace") {
        loc.workspace.activeFrameId = loc.frame.id;
        loc.workspace.activeFloatingFrameId = null;
        loc.frame.activeTab = loc.tabIndex;
        normalizeFrameTabsAndScroll(loc.frame);
      } else if (loc && loc.type === "floating_frame") {
        if (loc.isScratchpad) {
          loc.screenState.scratchpad.activeFloatingFrameId = loc.frame.id;
        } else if (loc.workspace) {
          loc.workspace.activeFloatingFrameId = loc.frame.id;
        }
        loc.frame.activeTab = loc.tabIndex;
        normalizeFrameTabsAndScroll(loc.frame);
      } else if (loc && loc.type === "scratchpad") {
        loc.screenState.scratchpad.activeFrameId = loc.frame.id;
        loc.screenState.scratchpad.activeFloatingFrameId = null;
        loc.frame.activeTab = loc.tabIndex;
        normalizeFrameTabsAndScroll(loc.frame);
      }
      setEventGuard(220);
      try {
        const app = best.win.app();
        const activeApp = App.focused();
        if (app && (!activeApp || activeApp.processIdentifier() !== app.processIdentifier())) {
          app.activate();
        }
        best.win.focus();
        best.win.raise();
      } catch (e) {
      }
      if (STATE.fakeNotionWM && STATE.desktopBg) {
        applyLayout(fl.screen, { forceResize: false, raiseActive: false, focusActive: false });
      } else {
        renderPersistentHUD(fl.screen);
        renderFrameTabBars(fl.screen);
      }
      return true;
    }
    if (!STATE.fakeNotionWM) {
      const ctx = getActiveTreeContext(fl.screen);
      const frames = getLeafFrames(ctx.root);
      if (frames.length > 0) {
        const rects = computeFrameRects(ctx.root, ctx.bounds, CONFIG.GAP);
        const scoreFrame = (r) => {
          const cx = r.x + r.width / 2;
          const cy = r.y + r.height / 2;
          let primary = 0;
          let secondary = 0;
          if (dir === "left") {
            if (cx >= curCx - 4) return null;
            primary = curCx - cx;
            secondary = Math.abs(cy - curCy);
          } else if (dir === "right") {
            if (cx <= curCx + 4) return null;
            primary = cx - curCx;
            secondary = Math.abs(cy - curCy);
          } else if (dir === "up") {
            if (cy >= curCy - 4) return null;
            primary = curCy - cy;
            secondary = Math.abs(cx - curCx);
          } else {
            if (cy <= curCy + 4) return null;
            primary = cy - curCy;
            secondary = Math.abs(cx - curCx);
          }
          return primary + secondary * 2;
        };
        let bestFrame = null;
        let bestScore = Infinity;
        for (const f of frames) {
          const r = rects[f.id];
          if (!r) continue;
          const s = scoreFrame(r);
          if (s !== null && s < bestScore) {
            bestScore = s;
            bestFrame = f;
          }
        }
        if (!bestFrame) {
          let nearest = null;
          let nearestDist = Infinity;
          for (const f of frames) {
            const r = rects[f.id];
            if (!r) continue;
            if (curCx >= r.x && curCx <= r.x + r.width && curCy >= r.y && curCy <= r.y + r.height) {
              bestFrame = f;
              break;
            }
            const dx = r.x + r.width / 2 - curCx;
            const dy = r.y + r.height / 2 - curCy;
            const d = dx * dx + dy * dy;
            if (d < nearestDist) {
              nearestDist = d;
              nearest = f;
            }
          }
          if (!bestFrame) bestFrame = nearest;
        }
        if (bestFrame) {
          clearContextZoom(ctx);
          recordWindowFocus(fl.hash);
          ctx.activeFrameId = bestFrame.id;
          ctx.activeFloatingFrameId = null;
          normalizeFrameTabsAndScroll(bestFrame);
          if (bestFrame.tabs.length === 0) {
            STATE.armedEmptyFrame = {
              frameId: bestFrame.id,
              originWinHash: fl.hash,
              timestamp: nowMs()
            };
            applyLayout(ctx.screen, { forceResize: false, raiseActive: false, focusActive: false });
            return true;
          }
          const nextTabHash = bestFrame.tabs[bestFrame.activeTab];
          if (nextTabHash) recordWindowFocus(nextTabHash);
          applyLayout(ctx.screen, { forceResize: false, raiseActive: true, focusActive: true });
          const tm = nextTabHash ? STATE.windows[nextTabHash] : null;
          if (tm && tm.win) {
            try {
              tm.win.raise();
            } catch (e) {
            }
          }
          return true;
        }
      }
    }
    return false;
  }
  function tryFocusAdjacentMonitorInDirection(ctx, dir) {
    if (ctx.isScratchpad) return false;
    const targets = [];
    const curScreenId = ctx.screen.identifier();
    const curVmId = ctx.virtualMonitor ? ctx.virtualMonitor.id : null;
    for (const s of Screen.all()) {
      const ss = getScreenState(s);
      if (!ss) continue;
      const svf = s.flippedVisibleFrame();
      targets.push({
        screen: s,
        ss,
        vmId: null,
        wsIndex: ss.activeWsIndex,
        bounds: getEffectivePhysicalBounds(ss, svf),
        isCurrent: s.identifier() === curScreenId && curVmId === null
      });
      for (const vm of ss.virtualMonitors) {
        if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
        targets.push({
          screen: s,
          ss,
          vmId: vm.id,
          wsIndex: vm.wsIndex,
          bounds: getEffectiveVmBounds(ss, vm, svf),
          isCurrent: s.identifier() === curScreenId && curVmId === vm.id
        });
      }
    }
    if (targets.length <= 1) return false;
    const cur = ctx.bounds;
    const curCx = cur.x + cur.width / 2;
    const curCy = cur.y + cur.height / 2;
    let best = null;
    for (const t of targets) {
      if (t.isCurrent) continue;
      const b = t.bounds;
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      let primary = -1;
      let secondary = 0;
      if (dir === "right") {
        if (cx <= curCx + 8) continue;
        primary = Math.max(0, b.x - (cur.x + cur.width)) + (cx - curCx) * 0.2;
        secondary = Math.abs(cy - curCy);
      } else if (dir === "left") {
        if (cx >= curCx - 8) continue;
        primary = Math.max(0, cur.x - (b.x + b.width)) + (curCx - cx) * 0.2;
        secondary = Math.abs(cy - curCy);
      } else if (dir === "down") {
        if (cy <= curCy + 8) continue;
        primary = Math.max(0, b.y - (cur.y + cur.height)) + (cy - curCy) * 0.2;
        secondary = Math.abs(cx - curCx);
      } else {
        if (cy >= curCy - 8) continue;
        primary = Math.max(0, cur.y - (b.y + b.height)) + (curCy - cy) * 0.2;
        secondary = Math.abs(cx - curCx);
      }
      const score = primary + secondary * 1.5;
      if (!best || score < best.score) {
        best = { target: t, score };
      }
    }
    if (!best) return false;
    const dest = best.target;
    const destWs = dest.ss.workspaces[dest.wsIndex];
    if (!destWs) return false;
    dest.ss.scratchpad.focused = false;
    dest.ss.activeVirtualMonitorId = dest.vmId;
    if (dest.vmId) dest.ss.lastVirtualMonitorId = dest.vmId;
    const oppositeDir = dir === "left" ? "right" : dir === "right" ? "left" : dir === "up" ? "down" : "up";
    const destFrames = getLeafFrames(destWs.root);
    if (destFrames.length > 0) {
      const destRects = computeFrameRects(destWs.root, dest.bounds, CONFIG.GAP);
      let edgeFrame = destFrames[0];
      let bestMetric = oppositeDir === "left" || oppositeDir === "up" ? Infinity : -Infinity;
      for (const f of destFrames) {
        const r = destRects[f.id];
        if (!r) continue;
        const metric = oppositeDir === "left" ? r.x : oppositeDir === "right" ? r.x + r.width : oppositeDir === "up" ? r.y : r.y + r.height;
        const isBetter = oppositeDir === "left" || oppositeDir === "up" ? metric < bestMetric : metric > bestMetric;
        if (isBetter) {
          bestMetric = metric;
          edgeFrame = f;
        }
      }
      destWs.activeFrameId = edgeFrame.id;
      normalizeFrameTabsAndScroll(edgeFrame);
    }
    STATE.armedEmptyFrame = null;
    applyLayout(dest.screen, { forceResize: false, raiseAll: false, raiseActive: true, focusActive: true });
    return true;
  }
  function hlwmFocusDirection(dir) {
    if (hlwmFocusFromFloating(dir)) return;
    const ctx = getActiveTreeContext();
    const frame = findFrameById(ctx.root, ctx.activeFrameId);
    if (!frame) return;
    const innerIdx = findNeighborTabIndexInFrame(frame, dir);
    if (innerIdx !== null) {
      clearContextZoom(ctx);
      switchTabInActiveFrame(innerIdx, false);
      return;
    }
    const frames = getLeafFrames(ctx.root);
    const rects = computeFrameRects(ctx.root, ctx.bounds, CONFIG.GAP);
    const neighbor = findNeighborFrameInDirection(frames, rects, frame.id, dir);
    if (!neighbor) {
      tryFocusAdjacentMonitorInDirection(ctx, dir);
      return;
    }
    clearContextZoom(ctx);
    const currentWin = Window.focused() || getActiveContextWindow();
    const originWinHash = currentWin ? registerWindow(currentWin) : null;
    if (originWinHash) recordWindowFocus(originWinHash);
    ctx.activeFrameId = neighbor.id;
    ctx.activeFloatingFrameId = null;
    normalizeFrameTabsAndScroll(neighbor);
    if (neighbor.tabs.length === 0) {
      STATE.armedEmptyFrame = {
        frameId: neighbor.id,
        originWinHash,
        timestamp: nowMs()
      };
      applyLayout(ctx.screen, { forceResize: false, raiseActive: false, focusActive: false });
    } else {
      STATE.armedEmptyFrame = null;
      const nextTabHash = neighbor.tabs[neighbor.activeTab];
      if (nextTabHash) recordWindowFocus(nextTabHash);
      applyLayout(ctx.screen, { forceResize: false, raiseActive: true, focusActive: true });
    }
  }
  function hlwmShiftDirection(dir) {
    if (hlwmShiftFloatingWindow(dir)) return;
    const ctx = getActiveTreeContext();
    const frame = findFrameById(ctx.root, ctx.activeFrameId);
    if (!frame || frame.tabs.length === 0) return;
    const innerIdx = findNeighborTabIndexInFrame(frame, dir);
    if (innerIdx !== null) {
      clearContextZoom(ctx);
      const cur = frame.activeTab;
      const tmp = frame.tabs[cur];
      frame.tabs[cur] = frame.tabs[innerIdx];
      frame.tabs[innerIdx] = tmp;
      frame.activeTab = innerIdx;
      for (const h of frame.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
      normalizeFrameTabsAndScroll(frame);
      applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      return;
    }
    const frames = getLeafFrames(ctx.root);
    const rects = computeFrameRects(ctx.root, ctx.bounds, CONFIG.GAP);
    const neighbor = findNeighborFrameInDirection(frames, rects, frame.id, dir);
    if (!neighbor) return;
    const activeHash = frame.tabs[frame.activeTab];
    const meta = STATE.windows[activeHash];
    if (!meta || !meta.win) return;
    clearContextZoom(ctx);
    attachWindowToFrame(meta.win, neighbor);
    ctx.activeFrameId = neighbor.id;
    normalizeFrameTabsAndScroll(frame);
    normalizeFrameTabsAndScroll(neighbor);
    for (const h of frame.tabs.concat(neighbor.tabs)) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
    applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  }
  function hlwmResizeDirection(dir, step) {
    if (hlwmResizeFloatingWindow(dir)) return;
    if (hlwmResizePseudotileWindow(dir)) return;
    const ctx = getActiveTreeContext();
    const inc = step || CONFIG.RESIZE_STEP;
    const axis = dir === "left" || dir === "right" ? "v" : "h";
    const delta = dir === "left" || dir === "up" ? -inc : inc;
    const match = findNearestAncestorSplit(ctx.root, ctx.activeFrameId, axis);
    if (match) {
      match.split.ratio = Math.min(0.9, Math.max(0.1, (match.split.ratio || 0.5) + delta));
      applyLayout(ctx.screen, { forceResize: true, focusActive: false });
      return;
    }
    if (ctx.isScratchpad) {
      const box = ctx.screenState.scratchpad.box;
      if (axis === "v") {
        box.w = Math.min(0.96, Math.max(0.3, box.w + delta));
        box.x = Math.max(0.02, (1 - box.w) / 2);
      } else {
        box.h = Math.min(0.96, Math.max(0.3, box.h + delta));
        box.y = Math.max(0.02, (1 - box.h) / 2);
      }
      applyLayout(ctx.screen, { forceResize: true, focusActive: false });
    }
  }
  function hlwmCycle(delta) {
    let ctx = getActiveTreeContext();
    let h = null;
    try {
      const fw = Window.focused();
      if (fw) {
        h = findExistingRegisteredHash(fw);
        const fscr = fw.screen();
        if (fscr) ctx = getActiveTreeContext(fscr);
      }
    } catch (e) {
    }
    const loc = h !== null ? findWindowLocation(h) : null;
    if (loc && (loc.type === "floating_frame" || loc.type === "floating")) {
      const list = getContextFloatingHashes(ctx);
      if (list.length === 0) return;
      const at = list.indexOf(h);
      const pick = at < 0 ? delta > 0 ? 0 : list.length - 1 : ((at + delta) % list.length + list.length) % list.length;
      dlog("cycle", () => `cycle ${fmtCtx(ctx)} float #${h} → #${list[pick]} (${at}→${pick}/${list.length})`);
      focusResolvedFloatingWindow(ctx, list[pick]);
      return;
    }
    switchTabInActiveFrame(delta, true);
  }
  function hlwmCycleAllWindows(delta) {
    const ctx = getActiveTreeContext();
    const frames = getLeafFrames(ctx.root);
    const allEntries = [];
    for (const f of frames) {
      normalizeFrameTabsAndScroll(f, void 0, false);
      for (let i = 0; i < f.tabs.length; i++) {
        allEntries.push({ frame: f, tabIdx: i, hash: f.tabs[i] });
      }
    }
    if (!STATE.fakeNotionWM) {
      for (const h of getContextFloatingHashes(ctx)) {
        if (!allEntries.some((e) => e.hash === h)) {
          allEntries.push({ frame: null, tabIdx: 0, hash: h });
        }
      }
      for (const h of STATE.pinnedWindows) {
        const meta = STATE.windows[h];
        if (!meta || !meta.win || STATE.parked.has(h)) continue;
        try {
          const wscr = meta.win.screen();
          if (!wscr || wscr.identifier() !== ctx.screenState.screenId) continue;
        } catch (e) {
          continue;
        }
        if (!allEntries.some((e) => e.hash === h)) {
          allEntries.push({ frame: null, tabIdx: 0, hash: h });
        }
      }
    }
    if (allEntries.length <= 1) return;
    let curIdx;
    let curHash = null;
    let originWasFloat = false;
    if (!STATE.fakeNotionWM) {
      try {
        const fw = Window.focused();
        if (fw) curHash = registerWindow(fw);
      } catch (e) {
      }
      curIdx = curHash === null ? -1 : allEntries.findIndex((e) => e.hash === curHash);
      if (curHash !== null) {
        const oloc = findWindowLocation(curHash);
        originWasFloat = STATE.floating.has(curHash) || oloc !== null && oloc.type === "floating_frame";
      }
    } else {
      const curFrame = findFrameById(ctx.root, ctx.activeFrameId);
      curIdx = curFrame ? allEntries.findIndex(
        (e) => e.frame !== null && e.frame.id === curFrame.id && e.tabIdx === curFrame.activeTab
      ) : -1;
    }
    let nextIdx;
    if (!STATE.fakeNotionWM) {
      nextIdx = curIdx === -1 ? delta > 0 ? 0 : allEntries.length - 1 : (curIdx + delta + allEntries.length) % allEntries.length;
      if (curHash !== null) {
        for (let guard = 0; guard < allEntries.length; guard++) {
          if (allEntries[nextIdx].hash !== curHash) break;
          nextIdx = (nextIdx + delta + allEntries.length) % allEntries.length;
        }
      }
    } else {
      nextIdx = curIdx === -1 ? 0 : (curIdx + delta + allEntries.length) % allEntries.length;
    }
    const target = allEntries[nextIdx];
    dlog(
      "cycle",
      () => `cycle_all ${fmtCtx(ctx)} ${curHash === null ? "origin?" : "#" + curHash}(idx ${curIdx}) → #${target.hash} ${target.frame ? `tile ${target.frame.id}[${target.tabIdx}]` : "float"} (${allEntries.length} entries)`
    );
    if (!STATE.fakeNotionWM) {
      recordWindowFocus(target.hash);
    } else if (curIdx !== -1) {
      recordWindowFocus(allEntries[curIdx].hash);
    }
    if (!target.frame) {
      focusResolvedFloatingWindow(ctx, target.hash);
      return;
    }
    ctx.activeFrameId = target.frame.id;
    target.frame.activeTab = target.tabIdx;
    normalizeFrameTabsAndScroll(target.frame);
    STATE.armedEmptyFrame = null;
    applyLayout(ctx.screen, { forceResize: false, raiseActive: true, focusActive: true });
    if (!STATE.fakeNotionWM && originWasFloat) {
      const tm = STATE.windows[target.hash];
      if (tm && tm.win) {
        try {
          tm.win.raise();
        } catch (e) {
        }
      }
    }
  }
  function hlwmMoveFocusedWindowToWorkspace(wsIndex) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss || wsIndex < 0 || wsIndex >= ss.workspaces.length) return;
    const win = getActiveContextWindow();
    if (!win) return;
    const h = registerWindow(win);
    if (!h) return;
    const targetWs = ss.workspaces[wsIndex];
    if (STATE.floating.has(h)) {
      if (STATE.windows[h]) {
        STATE.windows[h].lastPlacement = {
          screenId: ss.screenId,
          isScratchpad: false,
          wsIndex: targetWs.index,
          frameId: targetWs.activeFrameId
        };
      }
      applyLayout(scr, { forceResize: false, raiseAll: true, raiseActive: true, focusActive: true });
      renderPersistentHUD(scr);
      renderFrameTabBars(scr);
      notifyToast(`Moved floating ${getWindowShortName(h).slice(0, 18)} → ${targetWs.name}`, 1.1);
      return;
    }
    const targetFrame = findFrameById(targetWs.root, targetWs.activeFrameId) || getLeafFrames(targetWs.root)[0];
    if (!targetFrame && !(STATE.fakeNotionWM && targetWs.floating)) return;
    const wsBounds = getEffectivePhysicalBounds(ss, scr.flippedVisibleFrame(), scr);
    attachWindowToTargetContainer(win, targetWs, wsBounds, { targetTiledFrame: targetFrame });
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    renderPersistentHUD(scr);
    renderFrameTabBars(scr);
    notifyToast(`Moved ${getWindowShortName(h).slice(0, 18)} → ${targetWs.name}`, 1.1);
  }
  function initTiledPseudotileSizeForHash(h, bounds) {
    const meta = STATE.windows[h];
    if (!meta) return;
    let curW = 0;
    let curH = 0;
    if (meta.win && !STATE.parked.has(h)) {
      try {
        const live = meta.win.frame();
        if (live) {
          curW = live.width;
          curH = live.height;
        }
      } catch (e) {
      }
    }
    const rulePt = resolveRulePseudotileRectForHash(h, bounds);
    if (rulePt && rulePt.hasSize) {
      meta.floatRect = { ...rulePt.rect };
    } else if (!meta.floatRect || meta.floatRect.width < 100 || meta.floatRect.height < 60) {
      const targetW = curW >= 240 ? Math.round(curW * 0.68) : Math.round(bounds.width * 0.55);
      const targetH = curH >= 180 ? Math.round(curH * 0.68) : Math.round(bounds.height * 0.6);
      meta.floatRect = {
        x: Math.round(bounds.x + (bounds.width - targetW) / 2),
        y: Math.round(bounds.y + (bounds.height - targetH) / 2),
        width: Math.max(200, targetW),
        height: Math.max(140, targetH)
      };
    }
  }
  function setFloatingClientPseudotile(h, enable, frame) {
    const meta = STATE.windows[h];
    if (enable) {
      STATE.pseudotiled.add(h);
      if (meta) {
        if (!meta.pseudoFloatRect || meta.pseudoFloatRect.width < 100 || meta.pseudoFloatRect.height < 60) {
          let captured = null;
          if (meta.win && !STATE.parked.has(h)) {
            try {
              const live = meta.win.frame();
              if (live && live.width >= 100 && live.height >= 60) captured = { ...live };
            } catch (e) {
            }
          }
          meta.pseudoFloatRect = captured || (frame?.floatRect ? { ...frame.floatRect } : null) || (meta.floatRect ? { ...meta.floatRect } : null);
        }
        meta.lastAppliedRect = null;
      }
    } else {
      if (STATE.pseudotiled.has(h) && meta && meta.win && !STATE.parked.has(h)) {
        try {
          const live = meta.win.frame();
          if (live && live.width >= 100 && live.height >= 60) {
            meta.pseudoFloatRect = { ...live };
          }
        } catch (e) {
        }
      }
      STATE.pseudotiled.delete(h);
      if (meta) meta.lastAppliedRect = null;
    }
  }
  function hlwmTogglePseudotile() {
    const ctx = getActiveTreeContext();
    const win = getActiveContextWindow();
    if (!win) return;
    const h = registerWindow(win);
    if (!h) return;
    const loc = findWindowLocation(h);
    if (!STATE.fakeNotionWM && (STATE.floating.has(h) || loc && loc.type === "floating_frame")) {
      notifyToast("Window is floating (tile it first to pseudotile)", 1.3);
      return;
    }
    if (loc && loc.type === "floating_frame") {
      if (loc.isScratchpad) {
        loc.screenState.scratchpad.focused = true;
        loc.screenState.scratchpad.activeFloatingFrameId = loc.frame.id;
      } else if (loc.workspace) {
        const vm = loc.screenState.virtualMonitors.find((v) => v.visible && v.wsIndex === loc.workspace.index);
        loc.screenState.scratchpad.focused = false;
        if (vm) {
          loc.screenState.activeVirtualMonitorId = vm.id;
          loc.screenState.lastVirtualMonitorId = vm.id;
        } else if (loc.workspace.index === loc.screenState.activeWsIndex) {
          loc.screenState.activeVirtualMonitorId = null;
        }
        loc.workspace.activeFloatingFrameId = loc.frame.id;
      }
      loc.frame.activeTab = loc.tabIndex;
      loc.frame.pseudoCycle = null;
      normalizeFrameTabsAndScroll(loc.frame);
      const nextEnable = !STATE.pseudotiled.has(h);
      setFloatingClientPseudotile(h, nextEnable, loc.frame);
      applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
      notifyToast(
        nextEnable ? `◰ Pseudotile ON: ${getWindowShortName(h).slice(0, 18)}` : `Frame-tiled (◰ OFF): ${getWindowShortName(h).slice(0, 18)}`,
        1.1
      );
      return;
    }
    if (STATE.floating.has(h)) {
      const nextEnable = !STATE.pseudotiled.has(h);
      setFloatingClientPseudotile(h, nextEnable, null);
      applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
      notifyToast(
        nextEnable ? `◰ Pseudotile ON: ${getWindowShortName(h).slice(0, 18)}` : `Frame-tiled (◰ OFF): ${getWindowShortName(h).slice(0, 18)}`,
        1.1
      );
      return;
    }
    if (loc && loc.type === "scratchpad") {
      loc.screenState.scratchpad.focused = true;
      loc.screenState.scratchpad.activeFrameId = loc.frame.id;
      loc.frame.activeTab = loc.tabIndex;
      loc.frame.pseudoCycle = null;
      normalizeFrameTabsAndScroll(loc.frame);
    } else if (loc && loc.type === "workspace") {
      const vm = loc.screenState.virtualMonitors.find((v) => v.visible && v.wsIndex === loc.workspace.index);
      loc.screenState.scratchpad.focused = false;
      if (vm) {
        loc.screenState.activeVirtualMonitorId = vm.id;
        loc.screenState.lastVirtualMonitorId = vm.id;
      } else if (loc.workspace.index === loc.screenState.activeWsIndex) {
        loc.screenState.activeVirtualMonitorId = null;
      }
      loc.workspace.activeFrameId = loc.frame.id;
      loc.frame.activeTab = loc.tabIndex;
      loc.frame.pseudoCycle = null;
      normalizeFrameTabsAndScroll(loc.frame);
    }
    const meta = STATE.windows[h];
    const siblingTabHashes = [h];
    if (meta && meta.pid) {
      let baseRect = null;
      try {
        baseRect = win.frame();
      } catch (e) {
      }
      if (baseRect) {
        for (const hStr of Object.keys(STATE.windows)) {
          const oh = Number(hStr);
          if (oh === h) continue;
          const ometa = STATE.windows[oh];
          if (!ometa || !ometa.win || ometa.pid !== meta.pid) continue;
          try {
            const or = ometa.win.frame();
            if (or && rectAlmostEqual(baseRect, or, 12)) {
              siblingTabHashes.push(oh);
            }
          } catch (e) {
          }
        }
      }
    }
    if (STATE.pseudotiled.has(h)) {
      for (const sh of siblingTabHashes) {
        STATE.pseudotiled.delete(sh);
        if (STATE.windows[sh]) STATE.windows[sh].lastAppliedRect = null;
      }
      applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
      notifyToast(`Pseudotile OFF: ${getWindowShortName(h).slice(0, 18)}`, 1.1);
      return;
    }
    if (meta) {
      initTiledPseudotileSizeForHash(h, ctx.bounds);
      for (const sh of siblingTabHashes) {
        STATE.pseudotiled.add(sh);
        if (STATE.windows[sh]) {
          STATE.windows[sh].floatRect = { ...meta.floatRect };
          STATE.windows[sh].lastAppliedRect = null;
        }
      }
    } else {
      STATE.pseudotiled.add(h);
    }
    applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
    notifyToast(`◰ Pseudotile ON: ${getWindowShortName(h).slice(0, 18)}`, 1.1);
  }
  function hlwmCycleFramePseudotile() {
    const ctx = getActiveTreeContext();
    const resolved = resolveActiveActionFrame(ctx);
    const frame = resolved ? resolved.frame : null;
    if (!frame || frame.tabs.length === 0) {
      notifyToast("Frame is empty", 1.1);
      return;
    }
    if (!STATE.fakeNotionWM && resolved?.isFloating) {
      notifyToast("Window is floating (tile it first to pseudotile)", 1.3);
      return;
    }
    const isFloatingFrame = Boolean(frame.isFloating);
    if (!frame.pseudoCycle || frame.pseudoCycle.step === "toggle") {
      const baseStates2 = {};
      for (const th of frame.tabs) {
        baseStates2[th] = STATE.pseudotiled.has(th);
      }
      frame.pseudoCycle = { step: "on", baseStates: baseStates2 };
      for (const th of frame.tabs) {
        if (isFloatingFrame) {
          setFloatingClientPseudotile(th, true, frame);
        } else {
          initTiledPseudotileSizeForHash(th, ctx.bounds);
          STATE.pseudotiled.add(th);
          if (STATE.windows[th]) STATE.windows[th].lastAppliedRect = null;
        }
      }
      applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
      notifyToast(`${frame.id}: ◰ Pseudotile ALL ON (1/3: on→off→toggle)`, 1.2);
      return;
    }
    if (frame.pseudoCycle.step === "on") {
      frame.pseudoCycle.step = "off";
      for (const th of frame.tabs) {
        if (isFloatingFrame) {
          setFloatingClientPseudotile(th, false, frame);
        } else {
          STATE.pseudotiled.delete(th);
          if (STATE.windows[th]) STATE.windows[th].lastAppliedRect = null;
        }
      }
      applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
      notifyToast(`${frame.id}: Frame-tiled ALL OFF (2/3: on→off→toggle)`, 1.2);
      return;
    }
    frame.pseudoCycle.step = "toggle";
    const baseStates = frame.pseudoCycle.baseStates || {};
    for (const th of frame.tabs) {
      const orig = baseStates[th] !== void 0 ? baseStates[th] : isFloatingFrame;
      const nextEnable = !orig;
      if (isFloatingFrame) {
        setFloatingClientPseudotile(th, nextEnable, frame);
      } else if (nextEnable) {
        initTiledPseudotileSizeForHash(th, ctx.bounds);
        STATE.pseudotiled.add(th);
        if (STATE.windows[th]) STATE.windows[th].lastAppliedRect = null;
      } else {
        STATE.pseudotiled.delete(th);
        if (STATE.windows[th]) STATE.windows[th].lastAppliedRect = null;
      }
    }
    applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
    notifyToast(`${frame.id}: ◰ Pseudotile INVERTED (3/3: on→off→toggle)`, 1.2);
  }
  function getFocusedPseudotiledWindow() {
    const win = getActiveContextWindow();
    if (!win) return null;
    const h = registerWindow(win);
    if (!h || !STATE.pseudotiled.has(h)) return null;
    return { hash: h, win };
  }
  function hlwmResizePseudotileWindow(dir) {
    const target = getFocusedPseudotiledWindow();
    if (!target) return false;
    const meta = STATE.windows[target.hash];
    if (!meta) return false;
    const ctx = getActiveTreeContext();
    const stepX = Math.max(28, Math.round(ctx.bounds.width * CONFIG.RESIZE_STEP));
    const stepY = Math.max(24, Math.round(ctx.bounds.height * CONFIG.RESIZE_STEP));
    const cur = meta.floatRect || {
      x: ctx.bounds.x,
      y: ctx.bounds.y,
      width: Math.round(ctx.bounds.width * 0.65),
      height: Math.round(ctx.bounds.height * 0.65)
    };
    const next = { ...cur };
    if (dir === "right") next.width = Math.min(ctx.bounds.width, next.width + stepX);
    else if (dir === "left") next.width = Math.max(160, next.width - stepX);
    else if (dir === "down") next.height = Math.min(ctx.bounds.height, next.height + stepY);
    else next.height = Math.max(100, next.height - stepY);
    meta.floatRect = next;
    meta.lastAppliedRect = null;
    applyLayout(ctx.screen, { forceResize: true, focusActive: false });
    return true;
  }
  function resetFocusedPseudotileWindow() {
    const target = getFocusedPseudotiledWindow();
    if (!target) return false;
    const meta = STATE.windows[target.hash];
    if (!meta) return false;
    const ctx = getActiveTreeContext();
    meta.floatRect = {
      x: Math.round(ctx.bounds.x + ctx.bounds.width * 0.175),
      y: Math.round(ctx.bounds.y + ctx.bounds.height * 0.175),
      width: Math.round(ctx.bounds.width * 0.65),
      height: Math.round(ctx.bounds.height * 0.65)
    };
    meta.lastAppliedRect = null;
    applyLayout(ctx.screen, { forceResize: true, focusActive: false });
    return true;
  }
  function hlwmMinimizeFocusedWindow() {
    const ctx = getActiveTreeContext();
    const win = getActiveContextWindow();
    if (!win) return;
    const h = registerWindow(win);
    if (!h) return;
    const wasFloating = STATE.floating.has(h);
    const loc = findWindowLocation(h);
    const screenId = ctx.screenState.screenId;
    const isScratchpad = loc && loc.type === "scratchpad" ? true : loc && loc.type === "floating_frame" ? loc.isScratchpad : loc && loc.type === "workspace" ? false : ctx.isScratchpad;
    const wsIndex = loc && loc.type === "workspace" ? loc.workspace.index : loc && loc.type === "floating_frame" && loc.workspace ? loc.workspace.index : ctx.workspace ? ctx.workspace.index : ctx.screenState.activeWsIndex;
    const frameId = loc && loc.type !== "floating" ? loc.frame.id : ctx.activeFrameId;
    const meta = STATE.windows[h];
    if (meta && (wasFloating || ctx.isScratchpad && ctx.screenState.scratchpad.floating || ctx.workspace && ctx.workspace.floating)) {
      try {
        const live = win.frame();
        if (live && live.width >= 100 && live.height >= 60) {
          meta.floatRect = { ...live };
        }
      } catch (e) {
      }
    }
    detachWindowEverywhere(h);
    STATE.minimized = STATE.minimized.filter((m) => m.hash !== h);
    STATE.minimized.push({
      hash: h,
      screenId,
      isScratchpad,
      wsIndex,
      frameId,
      wasFloating,
      minimizedAt: nowMs()
    });
    parkWindow(h, ctx.screen);
    applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
    notifyToast(`⊟ Minimized: ${getWindowShortName(h).slice(0, 20)}`, 1.1);
  }
  function unminimizeWindowByHash(h) {
    const idx = STATE.minimized.findIndex((m) => m.hash === h);
    if (idx === -1) return false;
    const entry = STATE.minimized.splice(idx, 1)[0];
    const meta = STATE.windows[h];
    if (!meta || !meta.win) return false;
    const targetScr = Screen.all().find((s) => s.identifier() === entry.screenId) || currentScreen();
    const ss = getScreenState(targetScr);
    if (!targetScr || !ss) return false;
    unparkWindow(h);
    if (entry.wasFloating) {
      const targetContainer = entry.isScratchpad ? ss.scratchpad : ss.workspaces[entry.wsIndex] || ss.workspaces[ss.activeWsIndex];
      if (STATE.fakeNotionWM && targetContainer) {
        const floatFrames = ensureContainerFloatingFrames(targetContainer);
        let ff = floatFrames.find((f) => f.id === entry.frameId) || null;
        if (!ff) {
          const svf = targetScr.flippedVisibleFrame();
          const fallbackRect = meta.floatRect || {
            x: Math.round(svf.x + svf.width * 0.18),
            y: Math.round(svf.y + svf.height * 0.15),
            width: Math.round(svf.width * 0.64),
            height: Math.round(svf.height * 0.68)
          };
          ff = createFloatingFrameNode(fallbackRect);
          floatFrames.push(ff);
        }
        attachWindowToFrame(meta.win, ff);
      } else {
        STATE.floating.add(h);
        meta.lastPlacement = {
          screenId: ss.screenId,
          isScratchpad: entry.isScratchpad,
          wsIndex: entry.wsIndex,
          frameId: entry.frameId
        };
        meta.lastAppliedRect = null;
      }
    } else {
      let targetFrame = null;
      if (entry.isScratchpad) {
        ss.scratchpad.visible = true;
        ss.scratchpad.focused = true;
        targetFrame = findFrameById(ss.scratchpad.root, entry.frameId) || findFrameById(ss.scratchpad.root, ss.scratchpad.activeFrameId) || getLeafFrames(ss.scratchpad.root)[0] || null;
        if (targetFrame) ss.scratchpad.activeFrameId = targetFrame.id;
      } else {
        const ws = ss.workspaces[entry.wsIndex] || ss.workspaces[ss.activeWsIndex];
        if (ws) {
          const vm = ss.virtualMonitors.find((v) => v.visible && v.wsIndex === ws.index);
          if (vm) {
            ss.activeVirtualMonitorId = vm.id;
            ss.lastVirtualMonitorId = vm.id;
          } else {
            ss.activeWsIndex = ws.index;
            ss.activeVirtualMonitorId = null;
          }
          ss.scratchpad.focused = false;
          targetFrame = findFrameById(ws.root, entry.frameId) || findFrameById(ws.root, ws.activeFrameId) || getLeafFrames(ws.root)[0] || null;
          if (targetFrame) ws.activeFrameId = targetFrame.id;
        }
      }
      if (targetFrame) {
        if (STATE.fakeNotionWM && entry.isScratchpad && ss.scratchpad.floating) {
          attachWindowToTargetContainer(
            meta.win,
            ss.scratchpad,
            boxToRect(targetScr.flippedVisibleFrame(), ss.scratchpad.box),
            { targetTiledFrame: targetFrame }
          );
        } else if (STATE.fakeNotionWM && !entry.isScratchpad && ss.workspaces[entry.wsIndex]?.floating) {
          const ws = ss.workspaces[entry.wsIndex];
          attachWindowToTargetContainer(
            meta.win,
            ws,
            getEffectivePhysicalBounds(ss, targetScr.flippedVisibleFrame(), targetScr),
            { targetTiledFrame: targetFrame }
          );
        } else {
          attachWindowToFrame(meta.win, targetFrame);
        }
      }
    }
    applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    return true;
  }
  function hlwmUnminimizeLastWindow() {
    const ctx = getActiveTreeContext();
    const sid = ctx.screenState.screenId;
    const curWsIdx = ctx.workspace ? ctx.workspace.index : ctx.screenState.activeWsIndex;
    for (let i = STATE.minimized.length - 1; i >= 0; i--) {
      const entry = STATE.minimized[i];
      if (entry.screenId !== sid) continue;
      if (ctx.isScratchpad ? !entry.isScratchpad : entry.isScratchpad || entry.wsIndex !== curWsIdx) {
        continue;
      }
      const meta = STATE.windows[entry.hash];
      if (!meta || !meta.win) {
        STATE.minimized.splice(i, 1);
        continue;
      }
      if (unminimizeWindowByHash(entry.hash)) {
        notifyToast(`⊞ Restored: ${getWindowShortName(entry.hash).slice(0, 20)}`, 1.1);
        return;
      }
    }
    notifyToast("No minimized windows in current workspace", 1.3);
  }
  function hlwmToggleWorkspaceZoom() {
    const ctx = getActiveTreeContext();
    const focused = Window.focused();
    const focusedHash = focused ? registerWindow(focused) : null;
    if (focusedHash && STATE.floating.has(focusedHash)) {
      notifyToast("Window is floating (unfloat with Ctrl+META+F to zoom)", 1.4);
      return;
    }
    const targetContainer = ctx.isScratchpad ? ctx.screenState.scratchpad : ctx.workspace;
    if (!targetContainer) return;
    const containerLabel = ctx.isScratchpad ? "Scratchpad" : ctx.workspace.name;
    if (targetContainer.zoomed) {
      targetContainer.zoomed = false;
      for (const f of getLeafFrames(ctx.root)) {
        for (const h of f.tabs) {
          if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
        }
      }
      applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast(`⤢ Zoom OFF: ${containerLabel}`, 1.1);
      return;
    }
    const activeFrame = findFrameById(ctx.root, ctx.activeFrameId);
    if (activeFrame) normalizeFrameTabsAndScroll(activeFrame);
    let activeHash = activeFrame && activeFrame.tabs.length > 0 ? activeFrame.tabs[activeFrame.activeTab] : null;
    if (!activeHash && !ctx.isScratchpad && ctx.workspace?.floating) {
      const allWsHashes = getLeafFrames(ctx.root).reduce((acc, f) => acc.concat(f.tabs), []);
      activeHash = STATE.focusHistory.find((h) => allWsHashes.includes(h) && Boolean(STATE.windows[h]?.win)) || allWsHashes[0] || null;
    }
    if (!activeHash || !STATE.windows[activeHash]?.win) {
      notifyToast("No active window to zoom", 1.1);
      return;
    }
    if (!ctx.isScratchpad && ctx.workspace?.floating || ctx.isScratchpad && ctx.screenState.scratchpad.floating) {
      const meta = STATE.windows[activeHash];
      if (meta && meta.win && !STATE.parked.has(activeHash)) {
        try {
          const live = meta.win.frame();
          if (live && live.width >= 100 && live.height >= 60) {
            meta.floatRect = { ...live };
          }
        } catch (e) {
        }
      }
    }
    targetContainer.zoomed = true;
    if (STATE.windows[activeHash]) STATE.windows[activeHash].lastAppliedRect = null;
    applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`⤢ Zoom ON: ${getWindowShortName(activeHash).slice(0, 22)}`, 1.1);
  }
  function hlwmCloseOrRemove() {
    const focusedFloat = getFocusedFloatingWindow();
    if (focusedFloat) {
      try {
        focusedFloat.win.close();
      } catch (e) {
      }
      return;
    }
    const ctx = getActiveTreeContext();
    const frame = findFrameById(ctx.root, ctx.activeFrameId);
    if (frame) {
      frame.tabs = frame.tabs.filter((h) => Boolean(STATE.windows[h] && STATE.windows[h].win));
    }
    if (!frame || frame.tabs.length === 0) {
      destroyActiveFrame();
      return;
    }
    const w = getActiveContextWindow();
    if (w) {
      try {
        w.close();
      } catch (e) {
      }
    }
  }
  function hlwmCloseAndRemove() {
    const focusedFloat = getFocusedFloatingWindow();
    if (focusedFloat) {
      try {
        focusedFloat.win.close();
      } catch (e) {
      }
      return;
    }
    const ctx = getActiveTreeContext();
    const frame = findFrameById(ctx.root, ctx.activeFrameId);
    if (frame) {
      frame.tabs = frame.tabs.filter((h2) => Boolean(STATE.windows[h2] && STATE.windows[h2].win));
    }
    if (!frame || frame.tabs.length === 0) {
      destroyActiveFrame();
      return;
    }
    const wasLastInFrame = frame.tabs.length === 1;
    const hasParent = Boolean(findParentOfNode(ctx.root, frame.id, null));
    const w = getActiveContextWindow();
    const h = w ? registerWindow(w) : null;
    if (w) {
      try {
        w.close();
      } catch (e) {
      }
    }
    if (wasLastInFrame && hasParent) {
      if (h) detachWindowEverywhere(h);
      destroyActiveFrame();
    }
  }
  function rotateLayoutTreeClockwise(node) {
    if (node.type !== "split") return;
    rotateLayoutTreeClockwise(node.first);
    rotateLayoutTreeClockwise(node.second);
    if (node.dir === "v") {
      node.dir = "h";
    } else {
      node.dir = "v";
      const tmp = node.first;
      node.first = node.second;
      node.second = tmp;
      node.ratio = Math.min(0.9, Math.max(0.1, Number((1 - (node.ratio || 0.5)).toFixed(4))));
    }
  }
  function hlwmRotateTree() {
    const ctx = getActiveTreeContext();
    if (ctx.root.type !== "split") {
      notifyToast("Nothing to rotate (single frame)", 1.1);
      return;
    }
    rotateLayoutTreeClockwise(ctx.root);
    for (const f of getLeafFrames(ctx.root)) {
      for (const h of f.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }
    applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast("↻ Rotated split tree 90° CW", 1);
  }
  function hlwmToggleFloatingFocused() {
    const ctx = getActiveTreeContext();
    const targetScreenId = ctx.screenState.screenId;
    const targetWsIndex = ctx.workspace ? ctx.workspace.index : ctx.screenState.activeWsIndex;
    const floatingHashes = [];
    for (const h of STATE.floating) {
      const meta = STATE.windows[h];
      if (!meta || !meta.win || STATE.parked.has(h)) continue;
      const lp = meta.lastPlacement;
      if (lp) {
        if (lp.screenId && lp.screenId !== targetScreenId) continue;
        if (ctx.isScratchpad ? !lp.isScratchpad : lp.isScratchpad || lp.wsIndex !== targetWsIndex) {
          continue;
        }
      }
      floatingHashes.push(h);
    }
    let focusedHash = null;
    try {
      const fw = Window.focused();
      if (fw) focusedHash = registerWindow(fw);
    } catch (e) {
    }
    const isCurrentlyFloating = focusedHash !== null && floatingHashes.includes(focusedHash);
    if (isCurrentlyFloating) {
      ctx.activeFloatingFrameId = null;
      const activeFrame = findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root).find((f) => f.tabs.length > 0) || null;
      if (!activeFrame || activeFrame.tabs.length === 0) {
        notifyToast("No tiled windows in current workspace", 1.2);
        return;
      }
      normalizeFrameTabsAndScroll(activeFrame);
      const targetHash = activeFrame.tabs[activeFrame.activeTab];
      const targetMeta = STATE.windows[targetHash];
      if (!targetMeta || !targetMeta.win) return;
      ctx.activeFrameId = activeFrame.id;
      recordWindowFocus(targetHash);
      cancelPendingFocusAssert();
      setEventGuard(220);
      focusWindowReliably(targetMeta.win);
      if (STATE.fakeNotionWM && STATE.desktopBg) {
        applyLayout(ctx.screen, { forceResize: false, raiseActive: false, focusActive: false });
      } else {
        renderPersistentHUD(ctx.screen);
        renderFrameTabBars(ctx.screen);
      }
      notifyToast(`Tiled layer: ${getWindowShortName(targetHash).slice(0, 20)}`, 1);
    } else {
      if (floatingHashes.length === 0) {
        notifyToast("No floating windows in current workspace", 1.2);
        return;
      }
      const targetHash = STATE.focusHistory.find((h) => floatingHashes.includes(h)) || floatingHashes[0];
      const targetMeta = STATE.windows[targetHash];
      if (!targetMeta || !targetMeta.win) return;
      const targetLoc = findWindowLocation(targetHash);
      if (targetLoc && targetLoc.type === "floating_frame") {
        ctx.activeFloatingFrameId = targetLoc.frame.id;
      }
      recordWindowFocus(targetHash);
      cancelPendingFocusAssert();
      setEventGuard(220);
      focusWindowReliably(targetMeta.win);
      if (STATE.fakeNotionWM && STATE.desktopBg) {
        applyLayout(ctx.screen, { forceResize: false, raiseActive: false, focusActive: false });
      } else {
        renderPersistentHUD(ctx.screen);
        renderFrameTabBars(ctx.screen);
      }
      notifyToast(`Floating layer: ${getWindowShortName(targetHash).slice(0, 20)}`, 1);
    }
  }
  function hlwmUnminimizeFifo() {
    const ctx = getActiveTreeContext();
    const sid = ctx.screenState.screenId;
    const curWsIdx = ctx.workspace ? ctx.workspace.index : ctx.screenState.activeWsIndex;
    for (let i = 0; i < STATE.minimized.length; i++) {
      const entry = STATE.minimized[i];
      if (entry.screenId !== sid) continue;
      if (ctx.isScratchpad ? !entry.isScratchpad : entry.isScratchpad || entry.wsIndex !== curWsIdx) {
        continue;
      }
      const meta = STATE.windows[entry.hash];
      if (!meta || !meta.win) {
        STATE.minimized.splice(i, 1);
        i--;
        continue;
      }
      if (unminimizeWindowByHash(entry.hash)) {
        notifyToast(`⊞ Restored (FIFO): ${getWindowShortName(entry.hash).slice(0, 20)}`, 1.1);
        return;
      }
    }
    notifyToast("No minimized windows in current workspace", 1.3);
  }
  var lastCloseAttempt = null;
  function hlwmCloseOrKill() {
    const w = getActiveContextWindow();
    if (!w) return;
    const h = registerWindow(w);
    const now = nowMs();
    if (h && lastCloseAttempt && lastCloseAttempt.hash === h && now - lastCloseAttempt.at < 3e3) {
      lastCloseAttempt.count += 1;
      lastCloseAttempt.at = now;
    } else {
      lastCloseAttempt = { hash: h || 0, count: 1, at: now };
    }
    if (lastCloseAttempt.count >= 3) {
      lastCloseAttempt = null;
      try {
        const app = w.app();
        if (app) {
          const name = app.name() || "App";
          app.terminate({ force: true });
          notifyToast(`☠ Force-killed ${name}`, 1.4);
          return;
        }
      } catch (e) {
      }
    }
    try {
      w.close();
    } catch (e) {
    }
    if (lastCloseAttempt && lastCloseAttempt.count === 2) {
      notifyToast("Press again to force-kill app", 1.2);
    }
  }
  var savedZenState = null;
  function hlwmToggleZenMode() {
    const scr = currentScreen();
    if (savedZenState) {
      STATE.hudVisible = savedZenState.hudVisible;
      CONFIG.SHOW_FRAME_TAB_BARS = savedZenState.showFrameTabBars;
      STATE.titleWhen = savedZenState.titleWhen;
      CONFIG.GAP = savedZenState.gap;
      savedZenState = null;
      if (scr) {
        applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
        renderPersistentHUD(scr);
        renderFrameTabBars(scr);
      }
      notifyToast("Zen Mode OFF (HUD, tab bars & gaps restored)", 1.2);
    } else {
      savedZenState = {
        hudVisible: STATE.hudVisible,
        showFrameTabBars: CONFIG.SHOW_FRAME_TAB_BARS,
        titleWhen: STATE.titleWhen,
        gap: CONFIG.GAP
      };
      STATE.hudVisible = false;
      CONFIG.SHOW_FRAME_TAB_BARS = false;
      STATE.titleWhen = "never";
      CONFIG.GAP = 0;
      if (scr) {
        applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
        renderPersistentHUD(scr);
        renderFrameTabBars(scr);
      }
      notifyToast("Zen Mode ON (distraction-free)", 1.2);
    }
  }
  var exposeSnapshots = /* @__PURE__ */ new Map();
  function hlwmToggleExpose() {
    const ctx = getActiveTreeContext();
    if (ctx.isScratchpad || !ctx.workspace) {
      notifyToast("Exposé works on workspaces", 1.2);
      return;
    }
    const ws = ctx.workspace;
    const key = `${ctx.screenState.screenId}:${ws.index}`;
    const existing = exposeSnapshots.get(key);
    if (existing) {
      let chosenHash = null;
      try {
        const fw = Window.focused();
        if (fw) chosenHash = registerWindow(fw);
      } catch (e) {
      }
      exposeSnapshots.delete(key);
      ws.root = existing.root;
      ws.activeFrameId = existing.activeFrameId;
      ws.floating = existing.floating;
      ws.zoomed = existing.zoomed;
      const leaves = getLeafFrames(ws.root);
      for (const f of leaves) {
        f.tabs = f.tabs.filter((h) => Boolean(STATE.windows[h] && STATE.windows[h].win));
        for (const h of f.tabs) {
          if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
        }
        if (chosenHash !== null) {
          const idx = f.tabs.indexOf(chosenHash);
          if (idx >= 0) {
            ws.activeFrameId = f.id;
            f.activeTab = idx;
            normalizeFrameTabsAndScroll(f);
          }
        }
      }
      applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast(`Exposé OFF: ${ws.name}`, 1.1);
      return;
    }
    const allHashes = [];
    for (const f of getLeafFrames(ws.root)) {
      for (const h of f.tabs) {
        if (STATE.windows[h]?.win && !allHashes.includes(h)) allHashes.push(h);
      }
    }
    if (allHashes.length <= 1) {
      notifyToast("Need 2+ windows in workspace for Exposé", 1.2);
      return;
    }
    let focusedHash = null;
    try {
      const fw = Window.focused();
      if (fw) focusedHash = registerWindow(fw);
    } catch (e) {
    }
    exposeSnapshots.set(key, {
      root: ws.root,
      activeFrameId: ws.activeFrameId,
      floating: Boolean(ws.floating),
      zoomed: Boolean(ws.zoomed)
    });
    const gridFrame = createFrameNode("F");
    gridFrame.layout = "grid";
    gridFrame.tabs = allHashes;
    if (focusedHash !== null) {
      const idx = allHashes.indexOf(focusedHash);
      if (idx >= 0) gridFrame.activeTab = idx;
    }
    normalizeFrameTabsAndScroll(gridFrame);
    ws.root = gridFrame;
    ws.activeFrameId = gridFrame.id;
    ws.floating = false;
    ws.zoomed = false;
    for (const h of allHashes) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
    applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Exposé ON: ${allHashes.length} windows in grid`, 1.2);
  }
  function mirrorLayoutTree(node, flipH, flipV) {
    if (node.type !== "split") return;
    mirrorLayoutTree(node.first, flipH, flipV);
    mirrorLayoutTree(node.second, flipH, flipV);
    if (flipH && node.dir === "v" || flipV && node.dir === "h") {
      const tmp = node.first;
      node.first = node.second;
      node.second = tmp;
      node.ratio = Math.min(0.9, Math.max(0.1, Number((1 - (node.ratio || 0.5)).toFixed(4))));
    }
  }
  function hlwmMirrorTree(axis) {
    const ctx = getActiveTreeContext();
    if (ctx.root.type !== "split") {
      notifyToast("Nothing to mirror (single frame)", 1.1);
      return;
    }
    mirrorLayoutTree(ctx.root, axis === "h" || axis === "both", axis === "v" || axis === "both");
    for (const f of getLeafFrames(ctx.root)) {
      for (const h of f.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }
    applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    const label = axis === "h" ? "horizontal" : axis === "v" ? "vertical" : "both";
    notifyToast(`⇄ Mirrored split tree (${label})`, 1);
  }
  function hlwmSetLayout(algo) {
    const ctx = getActiveTreeContext();
    const frame = findFrameById(ctx.root, ctx.activeFrameId);
    if (!frame) return;
    frame.layout = algo;
    for (const h of frame.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
    applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Frame ${frame.id} layout: ${algo}`, 1);
  }
  function hlwmSplitAndFocus(dir) {
    const ctx = getActiveTreeContext();
    clearContextZoom(ctx);
    const target = findFrameById(ctx.root, ctx.activeFrameId);
    if (!target) return;
    const currentWin = Window.focused() || getActiveContextWindow();
    const originWinHash = currentWin ? registerWindow(currentWin) : null;
    const existingFrame = createFrameNode(ctx.isScratchpad ? "SP" : "F");
    const newFrame = createFrameNode(ctx.isScratchpad ? "SP" : "F");
    existingFrame.tabs = target.tabs.slice();
    existingFrame.activeTab = target.activeTab;
    existingFrame.tabScrollOffset = target.tabScrollOffset || 0;
    existingFrame.layout = target.layout;
    newFrame.layout = target.layout;
    for (const h of existingFrame.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
    const splitDir = dir === "left" || dir === "right" ? "v" : "h";
    const newFirst = dir === "left" || dir === "top";
    const splitNode = {
      id: nextNodeId("S"),
      type: "split",
      dir: splitDir,
      ratio: 0.5,
      first: newFirst ? newFrame : existingFrame,
      second: newFirst ? existingFrame : newFrame
    };
    const parent = findParentOfNode(ctx.root, target.id, null);
    if (!parent) {
      ctx.root = splitNode;
    } else if (parent.first.id === target.id) {
      parent.first = splitNode;
    } else {
      parent.second = splitNode;
    }
    ctx.activeFrameId = newFrame.id;
    STATE.armedEmptyFrame = {
      frameId: newFrame.id,
      originWinHash,
      timestamp: nowMs()
    };
    applyLayout(ctx.screen, { forceResize: true, raiseActive: false, focusActive: false });
    notifyToast(`Split ${dir} → focused empty ${newFrame.id}`, 1.1);
  }
  function findEdgeFrame(root, bounds, dir) {
    const frames = getLeafFrames(root);
    if (frames.length === 0) return null;
    const rects = computeFrameRects(root, bounds, CONFIG.GAP);
    let best = null;
    let bestScore = -Infinity;
    for (const f of frames) {
      const r = rects[f.id];
      if (!r) continue;
      let score = 0;
      if (dir === "left") score = -r.x;
      else if (dir === "right") score = r.x + r.width;
      else if (dir === "up") score = -r.y;
      else score = r.y + r.height;
      if (score > bestScore) {
        bestScore = score;
        best = f;
      }
    }
    return best;
  }
  function hlwmFocusEdge(dir) {
    const ctx = getActiveTreeContext();
    const edgeFrame = findEdgeFrame(ctx.root, ctx.bounds, dir);
    if (!edgeFrame) return;
    const currentWin = Window.focused() || getActiveContextWindow();
    const originWinHash = currentWin ? registerWindow(currentWin) : null;
    if (originWinHash) recordWindowFocus(originWinHash);
    ctx.activeFrameId = edgeFrame.id;
    normalizeFrameTabsAndScroll(edgeFrame);
    if (edgeFrame.tabs.length === 0) {
      STATE.armedEmptyFrame = {
        frameId: edgeFrame.id,
        originWinHash,
        timestamp: nowMs()
      };
      applyLayout(ctx.screen, { forceResize: false, raiseActive: false, focusActive: false });
    } else {
      STATE.armedEmptyFrame = null;
      const h = edgeFrame.tabs[edgeFrame.activeTab];
      if (h) recordWindowFocus(h);
      applyLayout(ctx.screen, { forceResize: false, raiseActive: true, focusActive: true });
    }
  }
  function hlwmShiftEdge(dir) {
    if (getFocusedFloatingWindow()) {
      hlwmShiftFloatingWindow(dir);
      return;
    }
    const ctx = getActiveTreeContext();
    const srcFrame = findFrameById(ctx.root, ctx.activeFrameId);
    const dstFrame = findEdgeFrame(ctx.root, ctx.bounds, dir);
    if (!srcFrame || !dstFrame || srcFrame.tabs.length === 0) return;
    normalizeFrameTabsAndScroll(srcFrame);
    const winHash = srcFrame.tabs[srcFrame.activeTab];
    if (!winHash || !STATE.windows[winHash]?.win) return;
    if (srcFrame.id === dstFrame.id) return;
    srcFrame.tabs.splice(srcFrame.activeTab, 1);
    normalizeFrameTabsAndScroll(srcFrame);
    if (!dstFrame.tabs.includes(winHash)) {
      dstFrame.tabs.push(winHash);
    }
    dstFrame.activeTab = dstFrame.tabs.indexOf(winHash);
    normalizeFrameTabsAndScroll(dstFrame);
    ctx.activeFrameId = dstFrame.id;
    STATE.windows[winHash].lastAppliedRect = null;
    STATE.armedEmptyFrame = null;
    applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  }
  function hlwmMoveWindowToWorkspaceAndFollow(target) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    let targetWsIdx;
    if (typeof target === "number") {
      if (target < 0 || target >= ss.workspaces.length) return;
      targetWsIdx = target;
    } else {
      const step = target === "next" ? 1 : -1;
      const vmVisibleWs = new Set(
        ss.virtualMonitors.filter((v) => v.pinned || isVirtualMonitorActiveForCurrentWs(v, ss)).map((v) => v.wsIndex)
      );
      const total = ss.workspaces.length;
      let candidate = ss.activeWsIndex;
      for (let tries = 0; tries < total; tries++) {
        candidate = (candidate + step + total) % total;
        if (candidate !== ss.activeWsIndex && !vmVisibleWs.has(candidate)) break;
      }
      targetWsIdx = candidate;
    }
    hlwmMoveFocusedWindowToWorkspace(targetWsIdx);
    switchToWorkspace(targetWsIdx);
  }
  function hlwmMergeWorkspace(srcIdx, dstIdx) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    const targetDstIdx = dstIdx !== void 0 ? dstIdx : ss.activeWsIndex;
    if (srcIdx < 0 || srcIdx >= ss.workspaces.length || targetDstIdx < 0 || targetDstIdx >= ss.workspaces.length) {
      notifyToast("Invalid workspace index for merge_tag", 1.4);
      return;
    }
    if (srcIdx === targetDstIdx) {
      notifyToast("Source and destination workspaces are the same", 1.3);
      return;
    }
    const srcWs = ss.workspaces[srcIdx];
    const dstWs = ss.workspaces[targetDstIdx];
    const dstFrame = findFrameById(dstWs.root, dstWs.activeFrameId) || getLeafFrames(dstWs.root)[0];
    if (!dstFrame) return;
    let moved = 0;
    for (const f of getLeafFrames(srcWs.root)) {
      const tabsCopy = f.tabs.slice();
      for (const h of tabsCopy) {
        if (!STATE.windows[h]?.win) continue;
        if (!dstFrame.tabs.includes(h)) dstFrame.tabs.push(h);
        STATE.windows[h].lastAppliedRect = null;
        moved++;
      }
      f.tabs = [];
      f.activeTab = 0;
      f.tabScrollOffset = 0;
    }
    for (const h of STATE.floating) {
      const meta = STATE.windows[h];
      if (meta && meta.lastPlacement && !meta.lastPlacement.isScratchpad && meta.lastPlacement.wsIndex === srcWs.index) {
        meta.lastPlacement.wsIndex = dstWs.index;
        moved++;
      }
    }
    normalizeFrameTabsAndScroll(dstFrame);
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Merged ${moved} window${moved === 1 ? "" : "s"}: ${srcWs.name} → ${dstWs.name}`, 1.5);
  }
  function hlwmSetRootRatio(mode) {
    const ctx = getActiveTreeContext();
    if (ctx.root.type !== "split") {
      notifyToast("Root is a single frame (split first)", 1.2);
      return;
    }
    let nextRatio;
    if (mode === "cycle") {
      const cur = ctx.root.ratio || 0.5;
      if (cur < 0.58 && cur > 0.42) nextRatio = 0.67;
      else if (cur >= 0.58) nextRatio = 0.33;
      else nextRatio = 0.5;
    } else {
      nextRatio = Math.min(0.9, Math.max(0.1, mode / 100));
    }
    ctx.root.ratio = nextRatio;
    for (const f of getLeafFrames(ctx.root)) {
      for (const h of f.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }
    applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
    const pct = Math.round(nextRatio * 100);
    notifyToast(`Root split ratio: ${pct}/${100 - pct}`, 1.1);
  }
  function hlwmApplyLayoutPreset(preset) {
    const ctx = getActiveTreeContext();
    if (ctx.isScratchpad || !ctx.workspace) return;
    const ws = ctx.workspace;
    const allHashes = [];
    for (const f of getLeafFrames(ws.root)) {
      for (const h of f.tabs) {
        if (STATE.windows[h]?.win && !allHashes.includes(h)) allHashes.push(h);
      }
    }
    const makeFrame = () => {
      const f = createFrameNode("F");
      f.layout = STATE.fakeNotionWM ? "max" : "vertical";
      return f;
    };
    let newRoot;
    let focusFrame;
    if (preset === "full") {
      const f1 = makeFrame();
      newRoot = f1;
      focusFrame = f1;
    } else if (preset === "half" || preset === "third") {
      const f1 = makeFrame();
      const f2 = makeFrame();
      newRoot = {
        id: nextNodeId("S"),
        type: "split",
        dir: "v",
        ratio: preset === "half" ? 0.5 : 0.25,
        first: f1,
        second: f2
      };
      focusFrame = f1;
    } else {
      const fLeft = makeFrame();
      const fCenter = makeFrame();
      const fRight = makeFrame();
      const leftRatio = preset === "middle" ? 0.2 : 0.33;
      const innerRatio = preset === "middle" ? 0.75 : 0.5;
      newRoot = {
        id: nextNodeId("S"),
        type: "split",
        dir: "v",
        ratio: leftRatio,
        first: fLeft,
        second: {
          id: nextNodeId("S"),
          type: "split",
          dir: "v",
          ratio: innerRatio,
          first: fCenter,
          second: fRight
        }
      };
      focusFrame = preset === "middle" ? fCenter : fLeft;
    }
    const leaves = getLeafFrames(newRoot);
    allHashes.forEach((h, i) => {
      const dst = leaves[i % leaves.length];
      dst.tabs.push(h);
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    });
    for (const f of leaves) normalizeFrameTabsAndScroll(f);
    ws.root = newRoot;
    ws.activeFrameId = focusFrame.id;
    ws.floating = false;
    ws.zoomed = false;
    applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`${ws.name}: Applied "${preset}" preset`, 1.2);
  }
  function hlwmFastStrip(side) {
    const ctx = getActiveTreeContext();
    clearContextZoom(ctx);
    const currentWin = Window.focused() || getActiveContextWindow();
    const originWinHash = currentWin ? registerWindow(currentWin) : null;
    const stripFrame = createFrameNode(ctx.isScratchpad ? "SP" : "F");
    stripFrame.layout = STATE.fakeNotionWM ? "max" : "horizontal";
    const oldRoot = ctx.root;
    const newRoot = {
      id: nextNodeId("S"),
      type: "split",
      dir: "h",
      ratio: side === "top" ? 0.22 : 0.78,
      first: side === "top" ? stripFrame : oldRoot,
      second: side === "top" ? oldRoot : stripFrame
    };
    ctx.root = newRoot;
    ctx.activeFrameId = stripFrame.id;
    for (const f of getLeafFrames(oldRoot)) {
      for (const h of f.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }
    STATE.armedEmptyFrame = {
      frameId: stripFrame.id,
      originWinHash,
      timestamp: nowMs()
    };
    applyLayout(ctx.screen, { forceResize: true, raiseActive: false, focusActive: false });
    notifyToast(`Added 22% ${side} strip (${stripFrame.id})`, 1.1);
  }
  var lastNonZeroGap = 4;
  function hlwmAdjustGap(mode) {
    if (mode === "toggle") {
      if (CONFIG.GAP > 0) {
        lastNonZeroGap = CONFIG.GAP;
        CONFIG.GAP = 0;
      } else {
        CONFIG.GAP = lastNonZeroGap > 0 ? lastNonZeroGap : 4;
      }
    } else if (mode === "+") {
      CONFIG.GAP = Math.min(40, CONFIG.GAP + 2);
      if (CONFIG.GAP > 0) lastNonZeroGap = CONFIG.GAP;
    } else if (mode === "-") {
      CONFIG.GAP = Math.max(0, CONFIG.GAP - 2);
      if (CONFIG.GAP > 0) lastNonZeroGap = CONFIG.GAP;
    } else {
      CONFIG.GAP = Math.min(40, Math.max(0, Math.round(mode)));
      if (CONFIG.GAP > 0) lastNonZeroGap = CONFIG.GAP;
    }
    const scr = currentScreen();
    if (scr) {
      applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
      renderPersistentHUD(scr);
      renderFrameTabBars(scr);
    }
    notifyToast(`Gap: ${CONFIG.GAP}px`, 1);
  }
  function hlwmSetMonitorPadding(rawArg) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return false;
    const focusedVm = getFocusedVirtualMonitor(ss);
    const current = focusedVm ? {
      top: focusedVm.pad?.top || 0,
      right: focusedVm.pad?.right || 0,
      bottom: focusedVm.pad?.bottom || 0,
      left: focusedVm.pad?.left || 0,
      barTop: focusedVm.pad?.barTop || 0,
      barBottom: focusedVm.pad?.barBottom || 0,
      headerTop: focusedVm.pad?.headerTop || 0,
      headerBottom: focusedVm.pad?.headerBottom || 0
    } : {
      top: ss.physicalPad?.top || 0,
      right: ss.physicalPad?.right || 0,
      bottom: ss.physicalPad?.bottom || 0,
      left: ss.physicalPad?.left || 0,
      barTop: ss.physicalPad?.barTop || 0,
      barBottom: ss.physicalPad?.barBottom || 0,
      headerTop: ss.physicalPad?.headerTop || 0,
      headerBottom: ss.physicalPad?.headerBottom || 0
    };
    const clampPad = (v) => Math.max(0, Math.min(800, Math.round(v)));
    const clampBarPad = (v) => Math.max(0, Math.min(200, Math.round(v)));
    const tokens = (rawArg || "").trim().split(/\s+/).filter(Boolean);
    const next = { ...current };
    if (tokens.length === 0 || tokens[0].toLowerCase() === "clear" || tokens[0].toLowerCase() === "none") {
      next.top = 0;
      next.right = 0;
      next.bottom = 0;
      next.left = 0;
      next.barTop = 0;
      next.barBottom = 0;
      next.headerTop = 0;
      next.headerBottom = 0;
    } else if (tokens[0].toLowerCase() === "focus") {
      const svf = scr.flippedVisibleFrame();
      const side = clampPad(svf.width * 0.16);
      if (current.left > 0 || current.right > 0) {
        next.left = 0;
        next.right = 0;
        next.bottom = 0;
      } else {
        next.left = side;
        next.right = side;
        next.top = Math.max(current.top, 24);
        next.bottom = Math.max(current.bottom, 24);
      }
    } else if (tokens.length === 2 && [
      "top",
      "up",
      "right",
      "bottom",
      "down",
      "left",
      "bar_top",
      "bartop",
      "bar-top",
      "bar_bottom",
      "barbottom",
      "bar-bottom",
      "header_top",
      "headertop",
      "header-top",
      "header_bottom",
      "headerbottom",
      "header-bottom"
    ].includes(tokens[0].toLowerCase())) {
      const edgeRaw = tokens[0].toLowerCase();
      const valStr = tokens[1];
      const isDelta = valStr.startsWith("+") || valStr.startsWith("-");
      const num = parseInt(valStr, 10);
      if (isNaN(num)) return false;
      if (edgeRaw === "bar_top" || edgeRaw === "bartop" || edgeRaw === "bar-top") {
        next.barTop = clampBarPad(isDelta ? current.barTop + num : num);
      } else if (edgeRaw === "bar_bottom" || edgeRaw === "barbottom" || edgeRaw === "bar-bottom") {
        next.barBottom = clampBarPad(isDelta ? current.barBottom + num : num);
      } else if (edgeRaw === "header_top" || edgeRaw === "headertop" || edgeRaw === "header-top") {
        next.headerTop = clampBarPad(isDelta ? current.headerTop + num : num);
      } else if (edgeRaw === "header_bottom" || edgeRaw === "headerbottom" || edgeRaw === "header-bottom") {
        next.headerBottom = clampBarPad(isDelta ? current.headerBottom + num : num);
      } else {
        const edge = edgeRaw === "up" ? "top" : edgeRaw === "down" ? "bottom" : edgeRaw;
        next[edge] = clampPad(isDelta ? current[edge] + num : num);
      }
    } else {
      const nums = tokens.map((t) => parseInt(t, 10));
      if (nums.some((n) => isNaN(n))) return false;
      if (nums.length === 1) {
        const v = clampPad(nums[0]);
        next.top = v;
        next.right = v;
        next.bottom = v;
        next.left = v;
        next.barTop = 0;
        next.barBottom = 0;
      } else if (nums.length === 2) {
        next.top = clampPad(nums[0]);
        next.bottom = clampPad(nums[0]);
        next.right = clampPad(nums[1]);
        next.left = clampPad(nums[1]);
        next.barTop = 0;
        next.barBottom = 0;
      } else if (nums.length === 3) {
        next.top = clampPad(nums[0]);
        next.right = clampPad(nums[1]);
        next.left = clampPad(nums[1]);
        next.bottom = clampPad(nums[2]);
        next.barTop = 0;
        next.barBottom = 0;
      } else if (nums.length === 4) {
        next.top = clampPad(nums[0]);
        next.right = clampPad(nums[1]);
        next.bottom = clampPad(nums[2]);
        next.left = clampPad(nums[3]);
        next.barTop = 0;
        next.barBottom = 0;
      } else if (nums.length === 5) {
        next.top = clampPad(nums[0]);
        next.right = clampPad(nums[1]);
        next.bottom = clampPad(nums[2]);
        next.left = clampPad(nums[3]);
        next.barTop = clampBarPad(nums[4]);
        next.barBottom = 0;
      } else if (nums.length === 6) {
        next.top = clampPad(nums[0]);
        next.right = clampPad(nums[1]);
        next.bottom = clampPad(nums[2]);
        next.left = clampPad(nums[3]);
        next.barTop = clampBarPad(nums[4]);
        next.barBottom = clampBarPad(nums[5]);
      } else {
        return false;
      }
    }
    if (focusedVm) {
      focusedVm.pad = next;
    } else {
      ss.physicalPad = next;
      STATE.savedPhysicalPads[ss.screenId] = { ...next };
      saveUserPrefs();
    }
    applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
    renderPersistentHUD(scr);
    renderFrameTabBars(scr);
    const monLabel = focusedVm ? focusedVm.name : "Monitor";
    const barSuffix = next.barTop > 0 || next.barBottom > 0 ? ` BT:${next.barTop} BB:${next.barBottom}` : "";
    const hdrSuffix = next.headerTop > 0 || next.headerBottom > 0 ? ` HT:${next.headerTop} HB:${next.headerBottom}` : "";
    notifyToast(
      `${monLabel} pad: T:${next.top} R:${next.right} B:${next.bottom} L:${next.left}${barSuffix}${hdrSuffix}`,
      1.4
    );
    return true;
  }
  function fnwmSetHeaderPadding(rawArg) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return false;
    const current = {
      top: ss.physicalPad?.top || 0,
      right: ss.physicalPad?.right || 0,
      bottom: ss.physicalPad?.bottom || 0,
      left: ss.physicalPad?.left || 0,
      barTop: ss.physicalPad?.barTop || 0,
      barBottom: ss.physicalPad?.barBottom || 0,
      headerTop: ss.physicalPad?.headerTop || 0,
      headerBottom: ss.physicalPad?.headerBottom || 0
    };
    const clampHdrPad = (v) => Math.max(0, Math.min(200, Math.round(v)));
    const tokens = (rawArg || "").trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) {
      notifyToast(`Header pad: HT:${current.headerTop} HB:${current.headerBottom}`, 1.2);
      return true;
    }
    const next = { ...current };
    const first = tokens[0].toLowerCase();
    if (first === "clear" || first === "none") {
      next.headerTop = 0;
      next.headerBottom = 0;
    } else if (tokens.length === 2 && ["top", "up", "bottom", "down"].includes(first)) {
      const valStr = tokens[1];
      const isDelta = valStr.startsWith("+") || valStr.startsWith("-");
      const num = parseInt(valStr, 10);
      if (isNaN(num)) return false;
      if (first === "top" || first === "up") {
        next.headerTop = clampHdrPad(isDelta ? current.headerTop + num : num);
      } else {
        next.headerBottom = clampHdrPad(isDelta ? current.headerBottom + num : num);
      }
    } else {
      const nums = tokens.map((t) => parseInt(t, 10));
      if (nums.some((n) => isNaN(n))) return false;
      if (nums.length === 1) {
        next.headerTop = clampHdrPad(nums[0]);
        next.headerBottom = 0;
      } else if (nums.length === 2) {
        next.headerTop = clampHdrPad(nums[0]);
        next.headerBottom = clampHdrPad(nums[1]);
      } else {
        return false;
      }
    }
    ss.physicalPad = next;
    STATE.savedPhysicalPads[ss.screenId] = { ...next };
    saveUserPrefs();
    applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
    renderPersistentHUD(scr);
    renderFrameTabBars(scr);
    notifyToast(`Header pad: HT:${next.headerTop} HB:${next.headerBottom}`, 1.4);
    return true;
  }
  function focusSiblingOfSplit(ctx, split) {
    const firstLeaves = getLeafFrames(split.first);
    const inFirst = firstLeaves.some((f) => f.id === ctx.activeFrameId);
    const siblingBranch = inFirst ? split.second : split.first;
    const siblingLeaves = getLeafFrames(siblingBranch);
    const targetFrame = siblingLeaves.find((f) => f.tabs.length > 0) || siblingLeaves[0];
    if (!targetFrame) return;
    ctx.activeFrameId = targetFrame.id;
    normalizeFrameTabsAndScroll(targetFrame);
    if (targetFrame.tabs.length > 0) {
      const h = targetFrame.tabs[targetFrame.activeTab];
      if (h) recordWindowFocus(h);
    }
  }
  function hlwmFlipRatio(jumpFocus = false) {
    const ctx = getActiveTreeContext();
    const match = findNearestAncestorSplit(ctx.root, ctx.activeFrameId, null);
    const split = match ? match.split : ctx.root.type === "split" ? ctx.root : null;
    if (!split) {
      notifyToast("No split to flip ratio (single frame)", 1.2);
      return;
    }
    const cur = split.ratio || 0.5;
    const next = Math.min(0.9, Math.max(0.1, Number((1 - cur).toFixed(4))));
    if (Math.abs(next - cur) < 5e-3 && !jumpFocus) {
      notifyToast("Split ratio is already 50/50", 1.1);
      return;
    }
    split.ratio = next;
    if (jumpFocus) {
      focusSiblingOfSplit(ctx, split);
    }
    for (const f of getLeafFrames(ctx.root)) {
      for (const h of f.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }
    applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
    const pct = Math.round(next * 100);
    notifyToast(`Flipped ratio: ${pct}/${100 - pct}${jumpFocus ? " → sibling" : ""}`, 1.1);
  }
  function hlwmSwapSides(jumpFocus = false) {
    const ctx = getActiveTreeContext();
    const match = findNearestAncestorSplit(ctx.root, ctx.activeFrameId, null);
    const split = match ? match.split : ctx.root.type === "split" ? ctx.root : null;
    if (!split) {
      notifyToast("No split to swap sides (single frame)", 1.2);
      return;
    }
    const tmp = split.first;
    split.first = split.second;
    split.second = tmp;
    if (jumpFocus) {
      focusSiblingOfSplit(ctx, split);
    }
    for (const f of getLeafFrames(ctx.root)) {
      for (const h of f.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }
    applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`⇄ Swapped split sides${jumpFocus ? " → sibling" : ""}`, 1);
  }
  function transposeLayoutTree(node) {
    if (node.type === "frame") {
      if (node.layout === "vertical") {
        node.layout = "horizontal";
        return true;
      }
      if (node.layout === "horizontal") {
        node.layout = "vertical";
        return true;
      }
      return false;
    }
    node.dir = node.dir === "v" ? "h" : "v";
    transposeLayoutTree(node.first);
    transposeLayoutTree(node.second);
    return true;
  }
  function hlwmTransposeTree() {
    const ctx = getActiveTreeContext();
    const changed = transposeLayoutTree(ctx.root);
    if (!changed) {
      notifyToast("Nothing to transpose (single max/grid frame)", 1.1);
      return;
    }
    for (const f of getLeafFrames(ctx.root)) {
      for (const h of f.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }
    applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast("⤢ Transposed layout (H ↔ V)", 1);
  }

  // src/actions.ts
  function splitActiveFrame(dir) {
    const ctx = getActiveTreeContext();
    if (ctx.isScratchpad) {
      ctx.screenState.scratchpad.zoomed = false;
    } else if (ctx.workspace) {
      ctx.workspace.zoomed = false;
    }
    const target = findFrameById(ctx.root, ctx.activeFrameId);
    if (!target) return;
    const firstFrame = createFrameNode(ctx.isScratchpad ? "SP" : "F");
    const secondFrame = createFrameNode(ctx.isScratchpad ? "SP" : "F");
    if (STATE.fakeNotionWM) {
      const activeIdx = target.tabs.length > 0 ? Math.max(0, Math.min(target.activeTab, target.tabs.length - 1)) : -1;
      if (activeIdx >= 0) {
        const movedHash = target.tabs[activeIdx];
        firstFrame.tabs = target.tabs.filter((_, i) => i !== activeIdx);
        firstFrame.activeTab = Math.max(0, Math.min(activeIdx, firstFrame.tabs.length - 1));
        firstFrame.tabScrollOffset = 0;
        normalizeFrameTabsAndScroll(firstFrame);
        secondFrame.tabs = [movedHash];
        secondFrame.activeTab = 0;
      }
      for (const h of [...firstFrame.tabs, ...secondFrame.tabs]) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    } else {
      firstFrame.tabs = target.tabs.slice();
      firstFrame.activeTab = target.activeTab;
      firstFrame.tabScrollOffset = target.tabScrollOffset || 0;
      for (const h of firstFrame.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }
    const splitNode = {
      id: nextNodeId("S"),
      type: "split",
      dir,
      ratio: 0.5,
      first: firstFrame,
      second: secondFrame
    };
    const parent = findParentOfNode(ctx.root, target.id, null);
    if (!parent) {
      ctx.root = splitNode;
    } else if (parent.first.id === target.id) {
      parent.first = splitNode;
    } else {
      parent.second = splitNode;
    }
    if (STATE.fakeNotionWM) {
      ctx.activeFrameId = secondFrame.id;
      ctx.activeFloatingFrameId = null;
      if (secondFrame.tabs.length === 0) {
        let originWinHash = null;
        try {
          const fw = Window.focused();
          if (fw) originWinHash = registerWindow(fw);
        } catch (e) {
        }
        STATE.armedEmptyFrame = {
          frameId: secondFrame.id,
          originWinHash,
          timestamp: nowMs()
        };
        applyLayout(ctx.screen, { forceResize: true, raiseActive: false, focusActive: false });
      } else {
        STATE.armedEmptyFrame = null;
        applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
      }
    } else {
      ctx.activeFrameId = firstFrame.id;
      ctx.activeFloatingFrameId = null;
      applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
    }
  }
  function findFocusedFloatingFrameInContext(ctx) {
    if (!ctx) return null;
    const floatFrames = getContextFloatingFrames(ctx);
    if (floatFrames.length === 0) return null;
    const activeFloatId = ctx.isScratchpad ? ctx.screenState.scratchpad.activeFloatingFrameId : ctx.workspace?.activeFloatingFrameId;
    if (activeFloatId) {
      const byId = floatFrames.find((ff) => ff.id === activeFloatId && ff.tabs.length > 0);
      if (byId) return byId;
    }
    const activeTiled = findFrameById(ctx.root, ctx.activeFrameId);
    const isArmed = Boolean(STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === ctx.activeFrameId);
    const isFloatingContainer = ctx.isScratchpad ? Boolean(ctx.screenState.scratchpad.floating) : Boolean(ctx.workspace && ctx.workspace.floating);
    if (!isArmed && (activeTiled && activeTiled.tabs.length > 0 || isFloatingContainer || !activeTiled)) {
      try {
        const fw = Window.focused();
        if (fw) {
          const fh = registerWindow(fw);
          if (fh) {
            const match = floatFrames.find((ff) => ff.tabs.includes(fh));
            if (match) {
              if (ctx.isScratchpad) {
                ctx.screenState.scratchpad.activeFloatingFrameId = match.id;
              } else if (ctx.workspace) {
                ctx.workspace.activeFloatingFrameId = match.id;
              }
              return match;
            }
          }
        }
      } catch (e) {
      }
    }
    return null;
  }
  function resolveActiveActionFrame(ctx) {
    if (!ctx) return null;
    const ff = findFocusedFloatingFrameInContext(ctx);
    if (ff) {
      return { frame: ff, isFloating: true };
    }
    const tiled = findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root)[0];
    return tiled ? { frame: tiled, isFloating: false } : null;
  }
  function destroyActiveFrame() {
    const ctx = getActiveTreeContext();
    const focusedFloatFrame = STATE.fakeNotionWM ? findFocusedFloatingFrameInContext(ctx) : null;
    if (focusedFloatFrame) {
      const container = ctx.isScratchpad ? ctx.screenState.scratchpad : ctx.workspace;
      const recipient = findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root)[0];
      if (recipient) {
        const tabsToMove = [...focusedFloatFrame.tabs];
        for (const h of tabsToMove) {
          STATE.floating.delete(h);
          STATE.pseudotiled.delete(h);
          if (!recipient.tabs.includes(h)) recipient.tabs.push(h);
          if (STATE.windows[h]) {
            STATE.windows[h].floatMaxH = null;
            STATE.windows[h].floatMaxV = null;
            STATE.windows[h].pseudoFloatRect = null;
            STATE.windows[h].returnPlacement = null;
            STATE.windows[h].lastAppliedRect = null;
          }
          STATE.tagged.delete(h);
        }
        recipient.activeTab = Math.max(0, recipient.tabs.length - 1);
        normalizeFrameTabsAndScroll(recipient);
        ctx.activeFrameId = recipient.id;
      }
      ctx.activeFloatingFrameId = null;
      if (container && container.floatingFrames) {
        container.floatingFrames = container.floatingFrames.filter((f) => f.id !== focusedFloatFrame.id);
      }
      applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
      notifyToast(`Merged floating group ${focusedFloatFrame.id} → ${recipient ? recipient.id : "tiled"}`, 1.2);
      return;
    }
    if (ctx.isScratchpad) {
      ctx.screenState.scratchpad.zoomed = false;
    } else if (ctx.workspace) {
      ctx.workspace.zoomed = false;
    }
    const targetId = ctx.activeFrameId;
    const parent = findParentOfNode(ctx.root, targetId, null);
    if (!parent) {
      if (STATE.fakeNotionWM && !ctx.isScratchpad && ctx.workspace) {
        if (ctx.workspace.floating) {
          notifyToast(`${ctx.workspace.name}: Already floating (no tiling frames)`, 1.2);
          return;
        }
        ctx.workspace.floating = true;
        const targetNode2 = findFrameById(ctx.root, targetId);
        if (targetNode2 && targetNode2.tabs.length > 0) {
          const rects = computeFrameRects(ctx.root, ctx.bounds, CONFIG.GAP);
          const sourceRect = getEffectiveFrameRect(
            targetNode2,
            rects[targetNode2.id] || ctx.bounds,
            ctx.bounds,
            CONFIG.GAP
          );
          const reducedRect = computeReducedFloatRect(sourceRect);
          const ff = createFloatingFrameNode(reducedRect);
          ff.tabs = [...targetNode2.tabs];
          ff.activeTab = targetNode2.activeTab;
          normalizeFrameTabsAndScroll(ff);
          targetNode2.tabs = [];
          targetNode2.activeTab = 0;
          normalizeFrameTabsAndScroll(targetNode2);
          ensureContainerFloatingFrames(ctx.workspace).push(ff);
          for (const h of ff.tabs) {
            STATE.floating.add(h);
            if (STATE.windows[h]) {
              let customPseudoRect = null;
              if (STATE.pseudotiled.has(h) && STATE.windows[h].floatRect && STATE.windows[h].floatRect.width >= 100 && STATE.windows[h].floatRect.height >= 60 && (STATE.windows[h].floatRect.width < sourceRect.width * 0.95 || STATE.windows[h].floatRect.height < sourceRect.height * 0.95)) {
                customPseudoRect = { ...STATE.windows[h].floatRect };
              }
              ensureFloatingClientPseudotileDefault(
                STATE.windows[h].win,
                h,
                ff,
                customPseudoRect || reducedRect
              );
              STATE.windows[h].floatRect = { ...ff.floatRect };
              STATE.windows[h].lastAppliedRect = null;
              STATE.windows[h].lastPlacement = {
                screenId: ctx.screenState.screenId,
                isScratchpad: false,
                wsIndex: ctx.workspace.index,
                frameId: ff.id
              };
            } else {
              STATE.pseudotiled.add(h);
            }
          }
          ctx.workspace.activeFloatingFrameId = ff.id;
          applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
          notifyToast(
            `${ctx.workspace.name}: Last frame → Floating group ${ff.id} (${ff.tabs.length} tab${ff.tabs.length === 1 ? "" : "s"})`,
            1.4
          );
          return;
        }
        ctx.workspace.activeFloatingFrameId = null;
        applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
        notifyToast(`${ctx.workspace.name}: Last frame closed → Floating mode`, 1.4);
        return;
      }
      notifyToast("Cannot close the last remaining frame");
      return;
    }
    const targetNode = findFrameById(ctx.root, targetId);
    const siblingNode = parent.first.id === targetId ? parent.second : parent.first;
    const siblingLeaves = getLeafFrames(siblingNode);
    const recipientFrame = siblingLeaves[0];
    if (targetNode && targetNode.tabs.length > 0 && recipientFrame) {
      for (const h of targetNode.tabs) {
        if (!recipientFrame.tabs.includes(h)) {
          recipientFrame.tabs.push(h);
        }
        STATE.tagged.delete(h);
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
      recipientFrame.activeTab = recipientFrame.tabs.length - 1;
    }
    if (recipientFrame) {
      normalizeFrameTabsAndScroll(recipientFrame);
      for (const h of recipientFrame.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }
    const grandParent = findParentOfNode(ctx.root, parent.id, null);
    if (!grandParent) {
      ctx.root = siblingNode;
    } else if (grandParent.first.id === parent.id) {
      grandParent.first = siblingNode;
    } else {
      grandParent.second = siblingNode;
    }
    ctx.activeFrameId = recipientFrame ? recipientFrame.id : getLeafFrames(ctx.root)[0].id;
    ctx.activeFloatingFrameId = null;
    applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
  }
  function createRootFrame() {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    const ws = getActiveWorkspace(ss);
    if (!ws.floating) {
      notifyToast(`${ws.name}: Tiling already active`, 1.1);
      return;
    }
    const frames = getLeafFrames(ws.root);
    const allHashes = [];
    let focusedHash = null;
    try {
      const fw = Window.focused();
      if (fw) focusedHash = registerWindow(fw);
    } catch (e) {
    }
    for (const f of frames) {
      for (const h of f.tabs) {
        if (!allHashes.includes(h)) allHashes.push(h);
        const meta = STATE.windows[h];
        if (!meta || !meta.win) continue;
        try {
          const live = meta.win.frame();
          if (live && live.width >= 100 && live.height >= 60) {
            meta.floatRect = { ...live };
          }
        } catch (e) {
        }
        meta.lastAppliedRect = null;
      }
    }
    const rootFrame = createFrameNode("F");
    rootFrame.layout = STATE.fakeNotionWM ? "max" : "vertical";
    if (STATE.fakeNotionWM) {
      const ffList = ensureContainerFloatingFrames(ws);
      for (const h of allHashes) {
        const meta = STATE.windows[h];
        const fRect = meta?.floatRect || {
          x: Math.round(scr.flippedVisibleFrame().x + scr.flippedVisibleFrame().width * 0.18),
          y: Math.round(scr.flippedVisibleFrame().y + scr.flippedVisibleFrame().height * 0.15),
          width: Math.round(scr.flippedVisibleFrame().width * 0.64),
          height: Math.round(scr.flippedVisibleFrame().height * 0.68)
        };
        const ff = createFloatingFrameNode(fRect, h);
        ffList.push(ff);
        STATE.floating.add(h);
        ensureFloatingClientPseudotileDefault(meta?.win, h, ff, fRect);
        if (meta) {
          meta.floatRect = { ...fRect };
          meta.lastPlacement = {
            screenId: ss.screenId,
            isScratchpad: false,
            wsIndex: ws.index,
            frameId: ff.id
          };
        }
      }
      rootFrame.tabs = [];
      ws.root = rootFrame;
      ws.activeFrameId = rootFrame.id;
      ws.activeFloatingFrameId = null;
      ws.zoomed = false;
      ws.floating = false;
      STATE.armedEmptyFrame = {
        frameId: rootFrame.id,
        originWinHash: focusedHash,
        timestamp: nowMs()
      };
      applyLayout(scr, { forceResize: false, raiseAll: false, raiseActive: false, focusActive: false });
      const existingFloatCount = getContainerFloatingFrames(ws).length;
      notifyToast(
        existingFloatCount > 0 ? `${ws.name}: Created frame ${rootFrame.id} (${existingFloatCount} floating group${existingFloatCount > 1 ? "s" : ""})` : `${ws.name}: Created root frame ${rootFrame.id}`,
        1.3
      );
      return;
    }
    rootFrame.tabs = allHashes;
    if (focusedHash !== null) {
      const idx = rootFrame.tabs.indexOf(focusedHash);
      if (idx >= 0) rootFrame.activeTab = idx;
    }
    normalizeFrameTabsAndScroll(rootFrame);
    ws.root = rootFrame;
    ws.activeFrameId = rootFrame.id;
    ws.activeFloatingFrameId = null;
    ws.zoomed = false;
    ws.floating = false;
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`${ws.name}: Created root frame (Tiling mode)`, 1.2);
  }
  function getCurrentActiveTabHash(ctx) {
    if (!ctx) return null;
    const frame = findFrameById(ctx.root, ctx.activeFrameId);
    if (!frame || frame.tabs.length === 0) return null;
    const h = frame.tabs[frame.activeTab];
    return h !== void 0 ? h : null;
  }
  function findPreviousTabInCurrentContext(ctx, excludeHash) {
    if (!ctx) return null;
    const targetScreenId = ctx.screenState.screenId;
    const targetWsIndex = ctx.workspace ? ctx.workspace.index : ctx.screenState.activeWsIndex;
    for (const h of STATE.focusHistory) {
      if (excludeHash !== null && excludeHash !== void 0 && h === excludeHash) continue;
      if (!STATE.windows[h] || !STATE.windows[h].win) continue;
      const loc = findWindowLocation(h);
      if (!loc) continue;
      if (ctx.isScratchpad) {
        if ((loc.type === "scratchpad" || loc.type === "floating_frame" && loc.isScratchpad) && loc.screenState.screenId === targetScreenId) {
          return loc;
        }
      } else {
        if ((loc.type === "workspace" || loc.type === "floating_frame" && !loc.isScratchpad) && loc.screenState.screenId === targetScreenId && loc.workspace && loc.workspace.index === targetWsIndex) {
          return loc;
        }
      }
    }
    return null;
  }
  function isLiveFocusedWindowEligible(fw) {
    if (!fw) return false;
    try {
      if (!fw.isVisible() || fw.isMinimized()) return false;
      const app = fw.app();
      if (!app || app.isHidden() || app.isTerminated()) return false;
      const bid = app.bundleIdentifier();
      if (bid && IGNORED_BUNDLE_IDS.has(bid)) return false;
      const appName = app.name();
      if (appName && appName.trim().toLowerCase() === "phoenix-hlwm-bg") return false;
      if (fw.isFullScreen()) return true;
      const fh = findExistingRegisteredHash(fw);
      if (fh !== null) {
        if (STATE.parked.has(fh)) return false;
        const loc = findWindowLocation(fh);
        if (loc) {
          if (loc.type === "workspace") {
            return getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index);
          }
          if (loc.type === "scratchpad") {
            return Boolean(loc.screenState.scratchpad.visible);
          }
          if (loc.type === "floating_frame") {
            if (loc.isScratchpad) return Boolean(loc.screenState.scratchpad.visible);
            return Boolean(
              loc.workspace && getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index)
            );
          }
          return true;
        }
        if (STATE.floating.has(fh)) return true;
      }
      return Boolean(fw.isNormal());
    } catch (e) {
      return false;
    }
  }
  function getActiveContextWindow() {
    const ctx = getActiveTreeContext();
    const isArmedEmpty = Boolean(
      STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === ctx.activeFrameId
    );
    const guarded = isEventGuarded();
    if (!isArmedEmpty && !guarded) {
      try {
        const fw = Window.focused();
        if (fw && isLiveFocusedWindowEligible(fw)) {
          return fw;
        }
      } catch (e) {
      }
    }
    if (!isArmedEmpty && guarded) {
      const historyTop = STATE.focusHistory.length > 0 ? STATE.focusHistory[0] : null;
      if (historyTop && STATE.floating.has(historyTop) && !STATE.parked.has(historyTop) && STATE.windows[historyTop]?.win) {
        return STATE.windows[historyTop].win;
      }
    }
    const ff = findFocusedFloatingFrameInContext(ctx);
    if (ff && ff.tabs.length > 0) {
      normalizeFrameTabsAndScroll(ff);
      const h = ff.tabs[ff.activeTab];
      if (STATE.windows[h] && STATE.windows[h].win) {
        return STATE.windows[h].win;
      }
    }
    if (!isArmedEmpty) {
      try {
        const fw = Window.focused();
        if (fw) {
          const fh = findExistingRegisteredHash(fw) ?? registerWindow(fw);
          if (fh && STATE.floating.has(fh) && !STATE.parked.has(fh)) {
            return fw;
          }
        }
      } catch (e) {
      }
    }
    const frame = findFrameById(ctx.root, ctx.activeFrameId);
    if (frame && frame.tabs.length > 0) {
      normalizeFrameTabsAndScroll(frame);
      const h = frame.tabs[frame.activeTab];
      if (STATE.windows[h] && STATE.windows[h].win) {
        return STATE.windows[h].win;
      }
    }
    try {
      const fw = Window.focused();
      if (fw && isLiveFocusedWindowEligible(fw)) {
        return fw;
      }
    } catch (e) {
    }
    return void 0;
  }
  function getContextFloatingHashes(ctx) {
    const out = [];
    const groupedHashes = /* @__PURE__ */ new Set();
    for (const ff of getContextFloatingFrames(ctx)) {
      normalizeFrameTabsAndScroll(ff);
      for (const gh of ff.tabs) groupedHashes.add(gh);
      if (ff.tabs.length > 0) {
        const ah = ff.tabs[ff.activeTab];
        if (ah && STATE.windows[ah]?.win && !STATE.parked.has(ah)) {
          out.push(ah);
        }
      }
    }
    const targetScreenId = ctx.screenState.screenId;
    const targetWsIndex = ctx.workspace ? ctx.workspace.index : ctx.screenState.activeWsIndex;
    for (const h of STATE.floating) {
      if (groupedHashes.has(h)) continue;
      const meta = STATE.windows[h];
      if (!meta || !meta.win || STATE.parked.has(h)) continue;
      const lp = meta.lastPlacement;
      if (lp) {
        if (lp.screenId && lp.screenId !== targetScreenId) continue;
        if (ctx.isScratchpad ? !lp.isScratchpad : lp.isScratchpad || lp.wsIndex !== targetWsIndex) {
          continue;
        }
      } else if (ctx.isScratchpad) {
        continue;
      }
      out.push(h);
    }
    return out;
  }
  function focusResolvedFrame(ctx, nextFrame, originWinHash) {
    ctx.activeFrameId = nextFrame.id;
    ctx.activeFloatingFrameId = null;
    normalizeFrameTabsAndScroll(nextFrame);
    if (nextFrame.tabs.length === 0) {
      STATE.armedEmptyFrame = {
        frameId: nextFrame.id,
        originWinHash,
        timestamp: nowMs()
      };
      applyLayout(ctx.screen, {
        forceResize: false,
        raiseActive: false,
        focusActive: false
      });
    } else {
      STATE.armedEmptyFrame = null;
      const nextTabHash = nextFrame.tabs[nextFrame.activeTab];
      if (nextTabHash) recordWindowFocus(nextTabHash);
      applyLayout(ctx.screen, {
        forceResize: false,
        raiseActive: true,
        focusActive: true
      });
    }
  }
  function focusResolvedFloatingWindow(ctx, targetHash) {
    const meta = STATE.windows[targetHash];
    if (!meta || !meta.win) return;
    const loc = findWindowLocation(targetHash);
    ctx.activeFloatingFrameId = loc && loc.type === "floating_frame" ? loc.frame.id : null;
    STATE.armedEmptyFrame = null;
    cancelPendingFocusAssert();
    recordWindowFocus(targetHash);
    setEventGuard(220);
    focusWindowReliably(meta.win);
    if (STATE.fakeNotionWM && STATE.desktopBg) {
      applyLayout(ctx.screen, { forceResize: false, raiseActive: false, focusActive: false });
    } else {
      renderPersistentHUD(ctx.screen);
      renderFrameTabBars(ctx.screen);
    }
  }
  function getNodeRecencyRank(node, activeFrameId) {
    if (node.type === "frame") {
      if (node.id === activeFrameId) return -1;
      let best = Infinity;
      for (const h of node.tabs) {
        const idx = STATE.focusHistory.indexOf(h);
        if (idx >= 0 && idx < best) best = idx;
      }
      return best;
    }
    return Math.min(
      getNodeRecencyRank(node.first, activeFrameId),
      getNodeRecencyRank(node.second, activeFrameId)
    );
  }
  function pickTodirInSubtree(node, hDir, vDir, activeFrameId) {
    if (node.type === "frame") return node;
    if (node.dir === "v") {
      if (hDir === "left") return pickTodirInSubtree(node.first, hDir, vDir, activeFrameId);
      if (hDir === "right") return pickTodirInSubtree(node.second, hDir, vDir, activeFrameId);
    } else {
      if (vDir === "up") return pickTodirInSubtree(node.first, hDir, vDir, activeFrameId);
      if (vDir === "down") return pickTodirInSubtree(node.second, hDir, vDir, activeFrameId);
    }
    const rankFirst = getNodeRecencyRank(node.first, activeFrameId);
    const rankSecond = getNodeRecencyRank(node.second, activeFrameId);
    const branch = rankSecond < rankFirst ? node.second : node.first;
    return pickTodirInSubtree(branch, hDir, vDir, activeFrameId);
  }
  function findFramePath(node, targetId, path) {
    if (node.type === "frame") return node.id === targetId;
    if (findFramePath(node.first, targetId, path)) {
      path.push({ parent: node, side: "first" });
      return true;
    }
    if (findFramePath(node.second, targetId, path)) {
      path.push({ parent: node, side: "second" });
      return true;
    }
    return false;
  }
  function findSplitNeighbor(root, frameId, axis, forward, activeFrameId) {
    const path = [];
    if (!findFramePath(root, frameId, path)) return null;
    for (const step of path) {
      if (step.parent.dir !== axis) continue;
      if (forward && step.side === "first") {
        return axis === "v" ? pickTodirInSubtree(step.parent.second, "left", "any", activeFrameId) : pickTodirInSubtree(step.parent.second, "any", "up", activeFrameId);
      }
      if (!forward && step.side === "second") {
        return axis === "v" ? pickTodirInSubtree(step.parent.first, "right", "any", activeFrameId) : pickTodirInSubtree(step.parent.first, "any", "down", activeFrameId);
      }
    }
    return null;
  }
  function notionCycleHorizontalOrTopLevel(delta) {
    const ctx = getActiveTreeContext();
    const floatingHashes = getContextFloatingHashes(ctx);
    const forward = delta >= 0;
    const activeFf = findFocusedFloatingFrameInContext(ctx);
    if (!ctx.isScratchpad && ctx.workspace && ctx.workspace.floating || ctx.isScratchpad && ctx.screenState.scratchpad.floating) {
      if (floatingHashes.length > 1 && activeFf) {
        const activeFfHash = activeFf.tabs[activeFf.activeTab];
        const idx = floatingHashes.indexOf(activeFfHash);
        if (idx >= 0) {
          const nextHash = floatingHashes[(idx + (forward ? 1 : -1) + floatingHashes.length) % floatingHashes.length];
          focusResolvedFloatingWindow(ctx, nextHash);
          return;
        }
      }
      switchTabInActiveFrame(delta, true);
      return;
    }
    const currentWin = Window.focused() || getActiveContextWindow();
    const originWinHash = currentWin ? registerWindow(currentWin) : null;
    if (originWinHash) recordWindowFocus(originWinHash);
    const isArmedEmpty = Boolean(
      STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === ctx.activeFrameId
    );
    let curFloatIdx = -1;
    if (activeFf && activeFf.tabs.length > 0) {
      curFloatIdx = floatingHashes.indexOf(activeFf.tabs[activeFf.activeTab]);
    } else if (!isArmedEmpty && originWinHash !== null && floatingHashes.includes(originWinHash)) {
      const loc = findWindowLocation(originWinHash);
      if (!loc || loc.type === "floating") {
        curFloatIdx = floatingHashes.indexOf(originWinHash);
      }
    }
    if (curFloatIdx >= 0) {
      if (forward) {
        if (curFloatIdx + 1 < floatingHashes.length) {
          focusResolvedFloatingWindow(ctx, floatingHashes[curFloatIdx + 1]);
          return;
        }
        const leftFrame = pickTodirInSubtree(ctx.root, "left", "any", ctx.activeFrameId);
        focusResolvedFrame(ctx, leftFrame, originWinHash);
        return;
      }
      if (curFloatIdx - 1 >= 0) {
        focusResolvedFloatingWindow(ctx, floatingHashes[curFloatIdx - 1]);
        return;
      }
      const rightFrame = pickTodirInSubtree(ctx.root, "right", "any", ctx.activeFrameId);
      focusResolvedFrame(ctx, rightFrame, originWinHash);
      return;
    }
    const curFrame = findFrameById(ctx.root, ctx.activeFrameId);
    if (!curFrame) {
      if (floatingHashes.length > 0) {
        focusResolvedFloatingWindow(ctx, forward ? floatingHashes[0] : floatingHashes[floatingHashes.length - 1]);
      }
      return;
    }
    const neighbor = findSplitNeighbor(ctx.root, curFrame.id, "v", forward, ctx.activeFrameId);
    if (neighbor && neighbor.id !== curFrame.id) {
      focusResolvedFrame(ctx, neighbor, originWinHash);
      return;
    }
    if (floatingHashes.length > 0) {
      focusResolvedFloatingWindow(ctx, forward ? floatingHashes[0] : floatingHashes[floatingHashes.length - 1]);
      return;
    }
    const wrapped = pickTodirInSubtree(ctx.root, forward ? "left" : "right", "any", ctx.activeFrameId);
    if (wrapped && wrapped.id !== curFrame.id) {
      focusResolvedFrame(ctx, wrapped, originWinHash);
    }
  }
  function notionCycleVerticalSubLevel(delta) {
    const ctx = getActiveTreeContext();
    if (!ctx.isScratchpad && ctx.workspace && ctx.workspace.floating || ctx.isScratchpad && ctx.screenState.scratchpad.floating) {
      return;
    }
    const currentWin = Window.focused() || getActiveContextWindow();
    const originWinHash = currentWin ? registerWindow(currentWin) : null;
    if (originWinHash) recordWindowFocus(originWinHash);
    if (findFocusedFloatingFrameInContext(ctx)) {
      return;
    }
    const curFrame = findFrameById(ctx.root, ctx.activeFrameId);
    if (!curFrame) return;
    const forward = delta >= 0;
    const neighbor = findSplitNeighbor(ctx.root, curFrame.id, "h", forward, ctx.activeFrameId);
    const target = neighbor || pickTodirInSubtree(ctx.root, "any", forward ? "up" : "down", ctx.activeFrameId);
    if (target && target.id !== curFrame.id) {
      focusResolvedFrame(ctx, target, originWinHash);
    }
  }
  function cycleFrameFocus(delta) {
    let ctx = getActiveTreeContext();
    try {
      const fw = Window.focused();
      const fscr = fw ? fw.screen() : null;
      if (fscr) ctx = getActiveTreeContext(fscr);
    } catch (e) {
    }
    const frames = getLeafFrames(ctx.root);
    if (frames.length === 0) return;
    let curIdx = frames.findIndex((f) => f.id === ctx.activeFrameId);
    try {
      const fw = Window.focused();
      const fh = fw ? findExistingRegisteredHash(fw) : null;
      const floc = fh !== null ? findWindowLocation(fh) : null;
      if (floc && (floc.type === "workspace" || floc.type === "scratchpad") && floc.screenState === ctx.screenState) {
        const oi = frames.findIndex((f) => f.id === floc.frame.id);
        if (oi >= 0) curIdx = oi;
      }
    } catch (e) {
    }
    if (curIdx < 0) curIdx = 0;
    const next = frames[((curIdx + delta) % frames.length + frames.length) % frames.length];
    let originWinHash = null;
    try {
      const fw = Window.focused();
      if (fw) originWinHash = findExistingRegisteredHash(fw);
    } catch (e) {
    }
    dlog("cycle", () => `cycle_frame ${fmtCtx(ctx)} ${frames[curIdx].id} → ${next.id} (${curIdx}→${frames.findIndex((f) => f.id === next.id)}/${frames.length})`);
    focusResolvedFrame(ctx, next, originWinHash);
  }
  function switchTabInActiveFrame(indexOrDelta, isRelative) {
    const ctx = getActiveTreeContext();
    const focusedFloatFrame = findFocusedFloatingFrameInContext(ctx);
    const isFloatingContainer = ctx.isScratchpad ? Boolean(ctx.screenState.scratchpad.floating) : Boolean(ctx.workspace && ctx.workspace.floating);
    if (isFloatingContainer && !focusedFloatFrame) {
      const entries = [];
      const seen = /* @__PURE__ */ new Set();
      for (const f of getLeafFrames(ctx.root)) {
        f.tabs = f.tabs.filter((h) => Boolean(STATE.windows[h] && STATE.windows[h].win));
        for (let i = 0; i < f.tabs.length; i++) {
          if (!seen.has(f.tabs[i])) {
            seen.add(f.tabs[i]);
            entries.push({ frame: f, tabIndex: i, hash: f.tabs[i] });
          }
        }
      }
      for (const fh of getContextFloatingHashes(ctx)) {
        if (!seen.has(fh)) {
          seen.add(fh);
          entries.push({ frame: null, tabIndex: -1, hash: fh });
        }
      }
      if (entries.length === 0) return;
      let currentHash2 = null;
      try {
        const fw = Window.focused();
        if (fw) {
          const fh = registerWindow(fw);
          if (fh !== null && entries.some((e) => e.hash === fh)) currentHash2 = fh;
        }
      } catch (e) {
      }
      if (currentHash2 === null) {
        const af = findFrameById(ctx.root, ctx.activeFrameId);
        if (af && af.tabs.length > 0) {
          normalizeFrameTabsAndScroll(af);
          currentHash2 = af.tabs[af.activeTab];
        }
      }
      if (currentHash2 !== null) recordWindowFocus(currentHash2);
      const curIdx = Math.max(0, entries.findIndex((e) => e.hash === currentHash2));
      let nextIdx = curIdx;
      if (isRelative) {
        nextIdx = (curIdx + indexOrDelta + entries.length) % entries.length;
      } else {
        if (indexOrDelta < 0 || indexOrDelta >= entries.length) return;
        nextIdx = indexOrDelta;
      }
      const target = entries[nextIdx];
      dlog("cycle", () => `cycle_tab ${fmtCtx(ctx)} float-ws #${currentHash2} → #${target.hash} (${curIdx}→${nextIdx}/${entries.length})`);
      STATE.armedEmptyFrame = null;
      if (target.frame) {
        ctx.activeFrameId = target.frame.id;
        target.frame.activeTab = target.tabIndex;
        normalizeFrameTabsAndScroll(target.frame);
      }
      const activeMeta2 = STATE.windows[target.hash];
      if (activeMeta2 && activeMeta2.win) {
        cancelPendingFocusAssert();
        recordWindowFocus(target.hash);
        setEventGuard(220);
        const wasParked = unparkWindow(target.hash);
        if (wasParked && activeMeta2.floatRect) {
          try {
            activeMeta2.win.setFrame(getWindowTargetRect(target.hash, activeMeta2.floatRect));
            activeMeta2.lastAppliedRect = { ...activeMeta2.floatRect };
          } catch (e) {
          }
        }
        focusWindowReliably(activeMeta2.win);
      }
      const isZoomedContainer = ctx.isScratchpad ? Boolean(ctx.screenState.scratchpad.zoomed) : Boolean(ctx.workspace && ctx.workspace.zoomed);
      if (isZoomedContainer) {
        applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
      } else {
        renderPersistentHUD(ctx.screen);
        renderFrameTabBars(ctx.screen);
      }
      return;
    }
    const frame = focusedFloatFrame || findFrameById(ctx.root, ctx.activeFrameId);
    if (!frame) return;
    frame.tabs = frame.tabs.filter((h) => Boolean(STATE.windows[h] && STATE.windows[h].win));
    if (frame.isFloating && frame.tabs.length > 0) {
      normalizeFrameTabsAndScroll(frame);
      const outHash = frame.tabs[frame.activeTab];
      const outMeta = outHash ? STATE.windows[outHash] : null;
      if (outMeta && outMeta.win && !STATE.shaded.has(outHash)) {
        try {
          const live = outMeta.win.frame();
          if (live && live.width >= 100 && live.height >= 60) {
            if (STATE.pseudotiled.has(outHash)) {
              if (!outMeta.pseudoFloatRect || !rectAlmostEqual(live, outMeta.pseudoFloatRect, 2)) {
                outMeta.pseudoFloatRect = { ...live };
                outMeta.lastAppliedRect = { ...live };
              }
            } else if (!frame.maxH && !frame.maxV && (!frame.floatRect || !rectAlmostEqual(live, frame.floatRect, 2))) {
              frame.floatRect = { ...live };
              for (const th of frame.tabs) {
                if (STATE.windows[th] && !STATE.pseudotiled.has(th)) {
                  STATE.windows[th].floatRect = { ...live };
                  STATE.windows[th].lastAppliedRect = th === outHash ? { ...live } : null;
                }
              }
            }
          }
        } catch (e) {
        }
      }
    }
    const floatingHashes = getContextFloatingHashes(ctx);
    let focusedFloatHash = null;
    if (!focusedFloatFrame && frame.tabs.length === 0) {
      try {
        const fw = Window.focused();
        if (fw) {
          const fh = registerWindow(fw);
          if (fh !== null && floatingHashes.includes(fh)) {
            const loc = findWindowLocation(fh);
            if (!loc || loc.type === "floating") focusedFloatHash = fh;
          }
        }
      } catch (e) {
      }
    }
    if (focusedFloatHash !== null && floatingHashes.length > 0) {
      if (focusedFloatHash !== null) recordWindowFocus(focusedFloatHash);
      const curIdx = focusedFloatHash !== null ? floatingHashes.indexOf(focusedFloatHash) : -1;
      let nextIdx = 0;
      if (isRelative) {
        nextIdx = curIdx >= 0 ? (curIdx + indexOrDelta + floatingHashes.length) % floatingHashes.length : indexOrDelta < 0 ? floatingHashes.length - 1 : 0;
      } else {
        if (indexOrDelta < 0 || indexOrDelta >= floatingHashes.length) return;
        nextIdx = indexOrDelta;
      }
      const targetHash = floatingHashes[nextIdx];
      dlog("cycle", () => `cycle_tab ${fmtCtx(ctx)} float #${focusedFloatHash} → #${targetHash} (${curIdx}→${nextIdx}/${floatingHashes.length})`);
      const targetMeta = STATE.windows[targetHash];
      if (targetMeta && targetMeta.win) {
        STATE.armedEmptyFrame = null;
        cancelPendingFocusAssert();
        recordWindowFocus(targetHash);
        setEventGuard(220);
        focusWindowReliably(targetMeta.win);
        renderPersistentHUD(ctx.screen);
        renderFrameTabBars(ctx.screen);
      }
      return;
    }
    if (frame.tabs.length === 0) return;
    const currentHash = frame.tabs[frame.activeTab];
    if (currentHash) recordWindowFocus(currentHash);
    let targetIdx = frame.activeTab;
    if (isRelative) {
      targetIdx = (frame.activeTab + indexOrDelta + frame.tabs.length) % frame.tabs.length;
    } else {
      if (indexOrDelta < 0 || indexOrDelta >= frame.tabs.length) return;
      targetIdx = indexOrDelta;
    }
    let targetFrame = frame;
    let targetTabIdx = targetIdx;
    if (targetIdx === frame.activeTab) {
      const prevLoc = findPreviousTabInCurrentContext(ctx, currentHash);
      if (!prevLoc) return;
      const isDirectASDF = !isRelative && indexOrDelta >= 0 && indexOrDelta <= 3;
      const prevIsAlsoASDFInSameFrame = prevLoc.frame.id === frame.id && prevLoc.tabIndex >= 0 && prevLoc.tabIndex <= 3;
      if (isDirectASDF && prevIsAlsoASDFInSameFrame) return;
      targetFrame = prevLoc.frame;
      targetTabIdx = prevLoc.tabIndex;
      if (!targetFrame.isFloating) {
        ctx.activeFrameId = targetFrame.id;
        ctx.activeFloatingFrameId = null;
      } else {
        ctx.activeFloatingFrameId = targetFrame.id;
      }
    } else {
      ctx.activeFloatingFrameId = targetFrame.isFloating ? targetFrame.id : null;
    }
    STATE.armedEmptyFrame = null;
    targetFrame.activeTab = targetTabIdx;
    normalizeFrameTabsAndScroll(targetFrame);
    dlog("cycle", () => `cycle_tab ${fmtCtx(ctx)}/${targetFrame.id} #${currentHash} → tab${targetTabIdx} (#${targetFrame.tabs[targetTabIdx]})`);
    const isZoomed = ctx.isScratchpad ? Boolean(ctx.screenState.scratchpad.zoomed) : Boolean(ctx.workspace && ctx.workspace.zoomed);
    if (isZoomed) {
      applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
      return;
    }
    const activeHash = targetFrame.tabs[targetFrame.activeTab];
    const activeMeta = STATE.windows[activeHash];
    if (activeMeta && activeMeta.win) {
      cancelPendingFocusAssert();
      recordWindowFocus(activeHash);
      setEventGuard(220);
      if (targetFrame.isFloating) {
        unparkWindow(activeHash);
        const baseFloatRect = targetFrame.floatRect || activeMeta.floatRect;
        if (baseFloatRect) {
          targetFrame.floatRect = { ...baseFloatRect };
          if (STATE.pseudotiled.has(activeHash) && (!activeMeta.pseudoFloatRect || activeMeta.pseudoFloatRect.width < 100 || activeMeta.pseudoFloatRect.height < 60)) {
            activeMeta.pseudoFloatRect = { ...baseFloatRect };
          }
          const targetRect = getFloatingFrameTabTargetRect(activeHash, targetFrame, ctx.bounds);
          activeMeta.floatRect = { ...baseFloatRect };
          if (!activeMeta.lastAppliedRect || !rectAlmostEqual(activeMeta.lastAppliedRect, targetRect, 3)) {
            try {
              activeMeta.win.setFrame(targetRect);
              activeMeta.lastAppliedRect = { ...targetRect };
            } catch (e) {
            }
          }
        }
      } else if (!STATE.floating.has(activeHash)) {
        const rects = computeFrameRects(ctx.root, ctx.bounds, CONFIG.GAP);
        const baseRect = rects[targetFrame.id];
        if (baseRect) {
          const effRect = getEffectiveFrameRect(targetFrame, baseRect, ctx.bounds, CONFIG.GAP);
          const clientRects = computeFrameClientRects(targetFrame, effRect, ctx.screen, ctx.isScratchpad);
          const targetRect = getWindowTargetRect(activeHash, clientRects[targetFrame.activeTab] || effRect);
          unparkWindow(activeHash);
          if (!activeMeta.lastAppliedRect || !rectAlmostEqual(activeMeta.lastAppliedRect, targetRect, 3)) {
            try {
              activeMeta.win.setFrame(targetRect);
              activeMeta.lastAppliedRect = { ...targetRect };
            } catch (e) {
            }
          }
        }
      } else {
        unparkWindow(activeHash);
      }
      focusWindowReliably(activeMeta.win);
    }
    if (targetFrame.isFloating || (targetFrame.layout || "vertical") === "max") {
      for (let i = 0; i < targetFrame.tabs.length; i++) {
        if (i === targetFrame.activeTab) continue;
        parkWindow(targetFrame.tabs[i], ctx.screen);
      }
    }
    renderPersistentHUD(ctx.screen);
    renderFrameTabBars(ctx.screen);
  }
  function scrollActiveFrameTabs(delta) {
    const ctx = getActiveTreeContext();
    const resolved = resolveActiveActionFrame(ctx);
    if (!resolved || resolved.frame.tabs.length === 0) return;
    const frame = resolved.frame;
    const maxOffset = Math.max(0, frame.tabs.length - CONFIG.HUD_VISIBLE_TABS);
    frame.tabScrollOffset = Math.max(0, Math.min(maxOffset, (frame.tabScrollOffset || 0) + delta));
    renderPersistentHUD(ctx.screen);
    renderFrameTabBars(ctx.screen);
  }
  function moveTabInActiveFrame(delta) {
    const ctx = getActiveTreeContext();
    const resolved = resolveActiveActionFrame(ctx);
    if (!resolved || resolved.frame.tabs.length < 2) return;
    const frame = resolved.frame;
    const from = frame.activeTab;
    const to = (from + delta + frame.tabs.length) % frame.tabs.length;
    const item = frame.tabs.splice(from, 1)[0];
    frame.tabs.splice(to, 0, item);
    frame.activeTab = to;
    normalizeFrameTabsAndScroll(frame);
    renderPersistentHUD(ctx.screen);
    renderFrameTabBars(ctx.screen);
  }
  function toggleShadeFocusedWindow() {
    const win = getActiveContextWindow();
    if (!win) return;
    const h = registerWindow(win);
    if (!h) return;
    if (STATE.shaded.has(h)) {
      STATE.shaded.delete(h);
    } else {
      STATE.shaded.add(h);
    }
    if (STATE.windows[h]) {
      STATE.windows[h].lastAppliedRect = null;
    }
    applyLayout(currentScreen(), { forceResize: true, raiseActive: true, focusActive: true });
  }
  function toggleMaximizeFrameDirection(dir) {
    const fl = getFocusedFloatingWindow();
    if (fl && STATE.windows[fl.hash]) {
      const meta = STATE.windows[fl.hash];
      const loc = findWindowLocation(fl.hash);
      const floatFrame = loc && loc.type === "floating_frame" ? loc.frame : null;
      const isPseudo = STATE.pseudotiled.has(fl.hash);
      const maxHolder = floatFrame && !isPseudo ? floatFrame : meta;
      let liveRect2 = null;
      try {
        liveRect2 = fl.win.frame();
      } catch (e) {
      }
      const storedRect = isPseudo ? meta.pseudoFloatRect || floatFrame?.floatRect || meta.floatRect : floatFrame?.floatRect || meta.floatRect;
      const baseRect = STATE.shaded.has(fl.hash) && storedRect ? storedRect : liveRect2 || storedRect;
      if (!baseRect) return;
      const ss = getScreenState(fl.screen);
      const svf = fl.screen.flippedVisibleFrame();
      const bounds = ss ? getEffectivePhysicalBounds(ss, svf, fl.screen) : svf;
      const g = CONFIG.GAP;
      const nextRect = {
        x: Math.round(baseRect.x),
        y: Math.round(baseRect.y),
        width: Math.round(baseRect.width),
        height: Math.round(baseRect.height)
      };
      if (dir === "v") {
        if (maxHolder.floatMaxH) {
          nextRect.x = maxHolder.floatMaxH.x;
          nextRect.width = maxHolder.floatMaxH.width;
          maxHolder.floatMaxH = null;
          if (floatFrame && !isPseudo) floatFrame.maxH = false;
        } else {
          maxHolder.floatMaxH = { x: nextRect.x, width: nextRect.width };
          nextRect.x = Math.round(bounds.x + g);
          nextRect.width = Math.max(120, Math.round(bounds.width - g * 2));
          if (floatFrame && !isPseudo) floatFrame.maxH = true;
        }
      } else {
        if (STATE.shaded.has(fl.hash)) {
          STATE.shaded.delete(fl.hash);
        }
        if (maxHolder.floatMaxV) {
          nextRect.y = maxHolder.floatMaxV.y;
          nextRect.height = maxHolder.floatMaxV.height;
          maxHolder.floatMaxV = null;
          if (floatFrame && !isPseudo) floatFrame.maxV = false;
        } else {
          maxHolder.floatMaxV = { y: nextRect.y, height: nextRect.height };
          nextRect.y = Math.round(bounds.y + g);
          nextRect.height = Math.max(80, Math.round(bounds.height - g * 2));
          if (floatFrame && !isPseudo) floatFrame.maxV = true;
        }
      }
      applyFloatingRect(fl.win, fl.hash, nextRect, { mode: "resize" });
      renderPersistentHUD(fl.screen);
      renderFrameTabBars(fl.screen);
      return;
    }
    const ctx = getActiveTreeContext();
    const frame = findFrameById(ctx.root, ctx.activeFrameId);
    if (!frame) return;
    if (dir === "v") {
      frame.maxH = !frame.maxH;
    } else {
      frame.maxV = !frame.maxV;
    }
    for (const h of frame.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
    applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
  }
  function toggleTagFocusedWindow() {
    let win = Window.focused();
    if (!isManageableWindow(win)) {
      win = getActiveContextWindow();
    }
    if (!win) return;
    const h = registerWindow(win);
    if (!h) return;
    const loc = findWindowLocation(h);
    if (loc && loc.type !== "floating") {
      loc.frame.activeTab = loc.tabIndex;
      normalizeFrameTabsAndScroll(loc.frame);
      if (loc.type === "scratchpad") {
        loc.screenState.scratchpad.activeFrameId = loc.frame.id;
      } else if (loc.type === "workspace") {
        loc.workspace.activeFrameId = loc.frame.id;
      }
    }
    const isNowTagged = !STATE.tagged.has(h);
    if (isNowTagged) {
      STATE.tagged.add(h);
    } else {
      STATE.tagged.delete(h);
    }
    renderPersistentHUD();
    renderFrameTabBars();
    notifyToast(
      `${isNowTagged ? "🏷 Tagged" : "Untagged"} ${getWindowShortName(h).slice(0, 18)} (${STATE.tagged.size} tagged)`,
      1.1
    );
  }
  function clearAllTags() {
    STATE.tagged.clear();
    renderPersistentHUD();
    renderFrameTabBars();
    notifyToast("Cleared all window tags", 1);
  }
  function attachTaggedWindowsToActiveFrame() {
    if (STATE.tagged.size === 0) {
      notifyToast(`No tagged windows to attach (press ${META_LABEL}+T to tag)`, 1.3);
      return;
    }
    const ctx = getActiveTreeContext();
    const resolvedTarget = resolveActiveActionFrame(ctx);
    if (!resolvedTarget) return;
    const targetFrame = resolvedTarget.frame;
    const taggedList = Array.from(STATE.tagged);
    const affectedSourceFrames = /* @__PURE__ */ new Set();
    let attachedCount = 0;
    for (const rawHash of taggedList) {
      const h = Number(rawHash);
      const meta = STATE.windows[h];
      if (meta && meta.win) {
        const prevLoc = findWindowLocation(h);
        if (prevLoc && prevLoc.type !== "floating" && prevLoc.frame.id !== targetFrame.id) {
          affectedSourceFrames.add(prevLoc.frame);
        }
        let capturedLive = null;
        if (targetFrame.isFloating && !STATE.parked.has(h)) {
          try {
            const live = meta.win.frame();
            if (live && live.width >= 100 && live.height >= 60) capturedLive = { ...live };
          } catch (e) {
          }
        }
        detachWindowEverywhere(h, targetFrame.id);
        if (!targetFrame.tabs.includes(h)) {
          targetFrame.tabs.push(h);
        }
        targetFrame.pseudoCycle = null;
        if (targetFrame.isFloating) {
          STATE.floating.add(h);
          ensureFloatingClientPseudotileDefault(meta.win, h, targetFrame, capturedLive);
          if (targetFrame.floatRect) meta.floatRect = { ...targetFrame.floatRect };
          meta.lastPlacement = {
            screenId: ctx.screenState.screenId,
            isScratchpad: ctx.isScratchpad,
            wsIndex: ctx.workspace ? ctx.workspace.index : ctx.screenState.activeWsIndex,
            frameId: targetFrame.id
          };
        } else {
          STATE.floating.delete(h);
          STATE.pseudotiled.delete(h);
          meta.pseudoFloatRect = null;
          meta.returnPlacement = null;
        }
        meta.lastAppliedRect = null;
        attachedCount++;
      }
      STATE.tagged.delete(rawHash);
      STATE.tagged.delete(h);
    }
    STATE.tagged.clear();
    if (attachedCount > 0) {
      targetFrame.activeTab = targetFrame.tabs.length - 1;
      normalizeFrameTabsAndScroll(targetFrame);
      if (!targetFrame.isFloating) {
        ctx.activeFrameId = targetFrame.id;
        ctx.activeFloatingFrameId = null;
      } else {
        ctx.activeFloatingFrameId = targetFrame.id;
        const newActive = targetFrame.tabs[targetFrame.activeTab];
        if (newActive) recordWindowFocus(newActive);
      }
    }
    for (const h of targetFrame.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
    for (const sf of affectedSourceFrames) {
      normalizeFrameTabsAndScroll(sf);
      for (const h of sf.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }
    applyLayout(ctx.screen, {
      forceResize: true,
      raiseAll: true,
      raiseActive: true,
      focusActive: true
    });
    notifyToast(
      `Attached ${attachedCount} tagged window${attachedCount > 1 ? "s" : ""} → ${targetFrame.id}`,
      1.2
    );
  }
  function toggleScratchpad() {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    const sp = ss.scratchpad;
    if (!sp.visible || !sp.focused) {
      let openedFromFs = null;
      try {
        const curSpace = scr.currentSpace();
        if (curSpace && curSpace.isFullScreen()) {
          const spaceHash = Number(curSpace.hash()) || 0;
          if (spaceHash) {
            if (!STATE.fullScreenSpaces.has(spaceHash)) {
              const app = App.focused();
              const fw = Window.focused() || (app ? app.mainWindow() : null);
              if (fw) recordFullScreenSpace(curSpace, fw, scr);
            }
            openedFromFs = { screenId: scr.identifier(), spaceHash };
          }
        }
      } catch (e) {
      }
      STATE.scratchpadReturnFs = openedFromFs;
      sp.visible = true;
      sp.focused = true;
      applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
      return;
    }
    syncActiveTabFromFocusedWindow();
    syncNativeTabsInFrames(getLeafFrames(sp.root));
    const returnFs = STATE.scratchpadReturnFs;
    STATE.scratchpadReturnFs = null;
    sp.visible = false;
    sp.focused = false;
    if (returnFs && returnFs.screenId === scr.identifier()) {
      const fsTarget = getFullScreenTargetsForScreen(scr).find((t) => t.spaceHash === returnFs.spaceHash);
      if (fsTarget) {
        applyLayout(scr, { forceResize: true, raiseActive: false, focusActive: false });
        if (focusFullScreenTarget(fsTarget, scr)) {
          return;
        }
      }
    }
    applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
  }
  function moveFocusedWindowToOrFromScratchpad() {
    const win = getActiveContextWindow();
    if (!win) return;
    const h = registerWindow(win);
    if (!h) return;
    const scr = win.screen() || currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    const loc = findWindowLocation(h);
    if (loc && (loc.type === "scratchpad" || loc.type === "floating_frame" && loc.isScratchpad)) {
      const ws = getActiveWorkspace(ss);
      const targetFrame = findFrameById(ws.root, ws.activeFrameId) || getLeafFrames(ws.root)[0];
      const wsBounds = getEffectivePhysicalBounds(ss, scr.flippedVisibleFrame(), scr);
      const dest = attachWindowToTargetContainer(win, ws, wsBounds, { targetTiledFrame: targetFrame });
      if (dest) {
        notifyToast(`Moved ${getWindowShortName(h).slice(0, 18)} → ${ws.name} (${dest.id})`, 1.2);
      }
    } else {
      const sp = ss.scratchpad;
      const spFrame = findFrameById(sp.root, sp.activeFrameId) || getLeafFrames(sp.root)[0];
      const spBounds = boxToRect(scr.flippedVisibleFrame(), sp.box);
      const dest = attachWindowToTargetContainer(win, sp, spBounds, { targetTiledFrame: spFrame });
      if (dest) {
        notifyToast(`Moved ${getWindowShortName(h).slice(0, 18)} → Scratchpad (${dest.id})`, 1.2);
      }
    }
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  }
  function toggleFloatFocusedWindow() {
    const win = getActiveContextWindow();
    if (!win) return;
    const h = registerWindow(win);
    if (!h) return;
    dlog("float", () => `float toggle #${h} (${STATE.floating.has(h) ? "floating→tile" : "tiled→float"}) ${fmtWin(win)}`);
    const scr = win.screen() || currentScreen();
    if (!scr) return;
    if (STATE.floating.has(h)) {
      const ctx = getActiveTreeContext(scr);
      if (STATE.fakeNotionWM) {
        const ffLoc = findWindowLocation(h);
        if (ffLoc && ffLoc.type === "floating_frame" && ffLoc.frame.tabs.length > 1) {
          const owner = ffLoc.isScratchpad ? ffLoc.screenState.scratchpad : ffLoc.workspace;
          if (owner) {
            let newRect = null;
            try {
              const live = win.frame();
              if (live && live.width >= 100 && live.height >= 60) newRect = { ...live };
            } catch (e) {
            }
            if (!newRect && ffLoc.frame.floatRect) newRect = { ...ffLoc.frame.floatRect };
            if (!newRect) newRect = { ...ctx.bounds };
            const ffList = ensureContainerFloatingFrames(owner);
            const ff = createFloatingFrameNode(newRect);
            ffList.push(ff);
            attachWindowToFrame(win, ff);
            owner.activeFloatingFrameId = ff.id;
            recordWindowFocus(h);
            applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
            notifyToast(`Detached ${getWindowShortName(h).slice(0, 18)} → ${ff.id}`, 1.1);
            return;
          }
        }
      }
      const isFloatingCtx = ctx.isScratchpad ? Boolean(ctx.screenState.scratchpad.floating) : Boolean(ctx.workspace && ctx.workspace.floating);
      if (STATE.fakeNotionWM && isFloatingCtx) {
        notifyToast("No tiling frame (create one with ALTMETA+X / ALTMETA+B)", 1.3);
        return;
      }
      if (STATE.windows[h]) {
        STATE.windows[h].floatMaxH = null;
        STATE.windows[h].floatMaxV = null;
        STATE.windows[h].pseudoFloatRect = null;
      }
      const ret = STATE.fakeNotionWM ? STATE.windows[h]?.returnPlacement : null;
      let returnFrame = null;
      if (ret && ret.frameId && (!ret.screenId || ret.screenId === ctx.screenState.screenId) && (ctx.isScratchpad ? ret.isScratchpad : !ret.isScratchpad && Boolean(ctx.workspace && ret.wsIndex === ctx.workspace.index))) {
        returnFrame = findFrameById(ctx.root, ret.frameId);
      }
      const frame = returnFrame || findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root)[0];
      if (frame) {
        attachWindowToFrame(win, frame);
        ctx.activeFrameId = frame.id;
        ctx.activeFloatingFrameId = null;
        recordWindowFocus(h);
        notifyToast(`Tiled ${getWindowShortName(h).slice(0, 18)} → ${frame.id}`, 1.1);
      }
      applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
    } else {
      const ctx = getActiveTreeContext(scr);
      const preLoc = findWindowLocation(h);
      if (STATE.fakeNotionWM && (ctx.isScratchpad || preLoc && preLoc.type === "scratchpad")) {
        notifyToast("Scratchpad clients stay tiled in fakeNotionWM", 1.2);
        return;
      }
      const returnPlacement = preLoc && preLoc.type === "workspace" ? {
        screenId: preLoc.screenState.screenId,
        isScratchpad: false,
        wsIndex: preLoc.workspace.index,
        frameId: preLoc.frame.id
      } : preLoc && preLoc.type === "scratchpad" ? {
        screenId: preLoc.screenState.screenId,
        isScratchpad: true,
        wsIndex: preLoc.screenState.activeWsIndex,
        frameId: preLoc.frame.id
      } : null;
      let sourceRect = null;
      if (preLoc && (preLoc.type === "workspace" || preLoc.type === "scratchpad")) {
        const containerBounds = preLoc.type === "scratchpad" ? boxToRect(scr.flippedVisibleFrame(), preLoc.screenState.scratchpad.box) : ctx.bounds;
        const containerRoot = preLoc.type === "scratchpad" ? preLoc.screenState.scratchpad.root : preLoc.workspace.root;
        const rects = computeFrameRects(containerRoot, containerBounds, CONFIG.GAP);
        const rawRect = rects[preLoc.frame.id];
        if (rawRect) {
          sourceRect = getEffectiveFrameRect(preLoc.frame, rawRect, containerBounds, CONFIG.GAP);
        }
      }
      if (!sourceRect) {
        try {
          const live = win.frame();
          if (live && live.width >= 100 && live.height >= 60) sourceRect = live;
        } catch (e) {
        }
      }
      if (!sourceRect) {
        sourceRect = ctx.bounds;
      }
      if (!STATE.fakeNotionWM) {
        detachWindowEverywhere(h);
        STATE.floating.add(h);
        const ss = getScreenState(scr);
        const vm = ss ? getFocusedVirtualMonitor(ss) : null;
        const isSp = Boolean(ss && ss.scratchpad.visible && ss.scratchpad.focused);
        const wsIndex = vm ? vm.wsIndex : ss ? ss.activeWsIndex : 0;
        if (ss && STATE.windows[h]) {
          STATE.windows[h].lastPlacement = {
            screenId: ss.screenId,
            isScratchpad: isSp,
            wsIndex,
            frameId: ""
          };
        }
        const svf = scr.flippedVisibleFrame();
        const defaultFloatRect2 = {
          x: Math.round(svf.x + svf.width * 0.18),
          y: Math.round(svf.y + svf.height * 0.15),
          width: Math.round(svf.width * 0.64),
          height: Math.round(svf.height * 0.68)
        };
        const metaWin = STATE.windows[h];
        let liveRect2 = null;
        try {
          const live = win.frame();
          if (live && live.width >= 80 && live.height >= 60) liveRect2 = { ...live };
        } catch (e) {
        }
        const existingFloat = metaWin?.floatRect && metaWin.floatRect.width >= 100 && metaWin.floatRect.height >= 60 ? metaWin.floatRect : STATE.floatPlacement === "client" ? metaWin?.initialRect && metaWin.initialRect.width >= 80 && metaWin.initialRect.height >= 60 ? { ...metaWin.initialRect } : liveRect2 || defaultFloatRect2 : defaultFloatRect2;
        const floatRect2 = resolveRuleFloatRectForHash(h, scr, existingFloat) || existingFloat;
        if (metaWin) {
          metaWin.floatRect = floatRect2;
          metaWin.pseudoFloatRect = null;
          metaWin.returnPlacement = null;
          metaWin.lastAppliedRect = { ...floatRect2 };
        }
        recordWindowFocus(h);
        try {
          if (!liveRect2 || !rectAlmostEqual(liveRect2, floatRect2, 3)) {
            win.setFrame(floatRect2);
          }
          win.raise();
        } catch (e) {
        }
        applyLayout(scr, { forceResize: false, raiseActive: true, focusActive: true });
        notifyToast(`Floating ${getWindowShortName(h).slice(0, 18)}`, 1.1);
        return;
      }
      const metaFn = STATE.windows[h];
      const clientBaseRect = STATE.floatPlacement === "client" ? metaFn?.floatRect && metaFn.floatRect.width >= 100 && metaFn.floatRect.height >= 60 ? { ...metaFn.floatRect } : metaFn?.initialRect && metaFn.initialRect.width >= 80 && metaFn.initialRect.height >= 60 ? { ...metaFn.initialRect } : null : null;
      const defaultFloatRect = clientBaseRect || computeReducedFloatRect(sourceRect);
      const floatRect = resolveRuleFloatRectForHash(h, scr, defaultFloatRect) || defaultFloatRect;
      const floatFrames = ensureContextFloatingFrames(ctx);
      const ff = createFloatingFrameNode(floatRect);
      floatFrames.push(ff);
      attachWindowToFrame(win, ff);
      ctx.activeFloatingFrameId = ff.id;
      recordWindowFocus(h);
      if (STATE.windows[h]) {
        STATE.windows[h].floatRect = floatRect;
        STATE.windows[h].pseudoFloatRect = STATE.fakeNotionWM ? { ...floatRect } : null;
        STATE.windows[h].returnPlacement = STATE.fakeNotionWM ? returnPlacement : null;
      }
      applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
      notifyToast(`Floating ${getWindowShortName(h).slice(0, 18)} (${ff.id})`, 1.1);
    }
  }
  function jumpToUrgentWindow(targetHash, reason, remaining, isAutoJump) {
    STATE.urgent.delete(targetHash);
    const meta = STATE.windows[targetHash];
    if (!meta || !meta.win) {
      if (!isAutoJump && remaining > 0) jumpToNextUrgent();
      return;
    }
    const minIdx = STATE.minimized.findIndex((m) => m.hash === targetHash);
    if (minIdx >= 0) {
      STATE.minimized.splice(minIdx, 1);
      try {
        meta.win.unminimize();
      } catch (e) {
      }
    }
    const loc = findWindowLocation(targetHash);
    let targetScr = currentScreen();
    if (loc && loc.type !== "floating") {
      targetScr = Screen.all().find((s) => s.identifier() === loc.screenState.screenId) || targetScr;
    } else if (meta.lastPlacement?.screenId) {
      targetScr = Screen.all().find((s) => s.identifier() === meta.lastPlacement.screenId) || targetScr;
    }
    if (!targetScr) return;
    const ss = getScreenState(targetScr);
    if (!ss) return;
    cancelPendingFocusAssert();
    setEventGuard(260);
    if (loc && (loc.type === "scratchpad" || loc.type === "floating_frame" && loc.isScratchpad)) {
      ss.scratchpad.visible = true;
      ss.scratchpad.focused = true;
      if (loc.type === "scratchpad") {
        ss.scratchpad.activeFrameId = loc.frame.id;
        ss.scratchpad.activeFloatingFrameId = null;
      } else {
        ss.scratchpad.activeFloatingFrameId = loc.frame.id;
      }
      loc.frame.activeTab = loc.tabIndex;
      normalizeFrameTabsAndScroll(loc.frame);
      recordWindowFocus(targetHash);
      applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    } else if (loc && (loc.type === "workspace" || loc.type === "floating_frame" && !loc.isScratchpad) && loc.workspace) {
      ss.scratchpad.focused = false;
      const matchingVm = ss.virtualMonitors.find(
        (v) => v.visible && v.wsIndex === loc.workspace.index
      );
      if (matchingVm) {
        ss.activeVirtualMonitorId = matchingVm.id;
        ss.lastVirtualMonitorId = matchingVm.id;
      } else {
        ss.activeVirtualMonitorId = null;
        if (ss.activeWsIndex !== loc.workspace.index) {
          ss.prevWsIndex = ss.activeWsIndex;
          ss.activeWsIndex = loc.workspace.index;
        }
      }
      if (loc.type === "workspace") {
        loc.workspace.activeFrameId = loc.frame.id;
        loc.workspace.activeFloatingFrameId = null;
      } else {
        loc.workspace.activeFloatingFrameId = loc.frame.id;
      }
      loc.frame.activeTab = loc.tabIndex;
      normalizeFrameTabsAndScroll(loc.frame);
      recordWindowFocus(targetHash);
      applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      if (loc.workspace.floating) {
        focusWindowReliably(meta.win);
      }
    } else {
      const lp = meta.lastPlacement;
      if (lp && !lp.isScratchpad && ss.workspaces[lp.wsIndex]) {
        ss.scratchpad.focused = false;
        ss.activeVirtualMonitorId = null;
        ss.activeWsIndex = lp.wsIndex;
      }
      unparkWindow(targetHash);
      recordWindowFocus(targetHash);
      applyLayout(targetScr, { forceResize: false, raiseAll: false, raiseActive: false, focusActive: false });
      focusWindowReliably(meta.win);
    }
    if (!(isAutoJump && reason === "activate")) {
      const reasonTag = reason === "activate" ? "Demand" : reason === "spawn" ? "Spawn" : "Title";
      const prefix = isAutoJump ? "⚡ Auto" : "⚡";
      const moreTag = remaining > 0 ? ` (+${remaining} more)` : "";
      notifyToast(`${prefix} [${reasonTag}] ${getWindowShortName(targetHash).slice(0, 22)}${moreTag}`, 1.2);
    }
  }
  registerUrgentAutoJumpHandler((hash, reason) => {
    jumpToUrgentWindow(hash, reason, STATE.urgent.size, true);
  });
  function jumpToNextUrgent() {
    pruneStaleUrgentWindows();
    if (STATE.urgent.size === 0) {
      notifyToast("No urgent / demanding windows", 1.1);
      return;
    }
    const first = STATE.urgent.entries().next();
    if (first.done || !first.value) return;
    const [targetHash, entry] = first.value;
    STATE.urgent.delete(targetHash);
    jumpToUrgentWindow(targetHash, entry.reason, STATE.urgent.size, false);
  }

  // src/persistence.ts
  function serializeLayoutNode(node) {
    if (!node) return null;
    if (node.type === "frame") {
      const out = {
        type: "frame",
        id: node.id,
        maxH: Boolean(node.maxH),
        maxV: Boolean(node.maxV),
        layout: node.layout
      };
      if (node.isFloating) out.isFloating = true;
      if (node.floatRect) out.floatRect = { ...node.floatRect };
      return out;
    }
    return {
      type: "split",
      id: node.id,
      dir: node.dir === "h" ? "h" : "v",
      ratio: Math.min(0.9, Math.max(0.1, Number(node.ratio) || 0.5)),
      first: serializeLayoutNode(node.first),
      second: serializeLayoutNode(node.second)
    };
  }
  function deserializeLayoutNode(savedNode, prefix, idMap) {
    if (!savedNode || typeof savedNode !== "object") return null;
    if (savedNode.type === "frame") {
      const frame = createFrameNode(prefix);
      frame.maxH = Boolean(savedNode.maxH);
      frame.maxV = Boolean(savedNode.maxV);
      const validLayouts = ["max", "vertical", "horizontal", "grid"];
      if (savedNode.layout && validLayouts.includes(savedNode.layout)) {
        frame.layout = savedNode.layout;
      } else {
        frame.layout = STATE.fakeNotionWM ? "max" : "vertical";
      }
      if (savedNode.isFloating) frame.isFloating = true;
      if (savedNode.floatRect) frame.floatRect = { ...savedNode.floatRect };
      if (savedNode.id) idMap[savedNode.id] = frame.id;
      return frame;
    }
    if (savedNode.type === "split") {
      const first = deserializeLayoutNode(savedNode.first, prefix, idMap);
      const second = deserializeLayoutNode(savedNode.second, prefix, idMap);
      if (!first && !second) return null;
      if (!first) return second;
      if (!second) return first;
      const split = {
        id: nextNodeId("S"),
        type: "split",
        dir: savedNode.dir === "h" ? "h" : "v",
        ratio: Math.min(0.9, Math.max(0.1, Number(savedNode.ratio) || 0.5)),
        first,
        second
      };
      if (savedNode.id) idMap[savedNode.id] = split.id;
      return split;
    }
    return null;
  }
  function deserializeMonitorTreeNode(savedNode) {
    if (!savedNode || typeof savedNode !== "object") return null;
    if (savedNode.type === "frame") {
      return {
        id: savedNode.id || "physical",
        type: "frame",
        tabs: [],
        activeTab: 0,
        tabScrollOffset: 0,
        maxH: false,
        maxV: false,
        layout: "max"
      };
    }
    if (savedNode.type === "split") {
      const first = deserializeMonitorTreeNode(savedNode.first);
      const second = deserializeMonitorTreeNode(savedNode.second);
      if (!first && !second) return null;
      if (!first) return second;
      if (!second) return first;
      return {
        id: nextNodeId("MS"),
        type: "split",
        dir: savedNode.dir === "h" ? "h" : "v",
        ratio: Math.min(0.85, Math.max(0.15, Number(savedNode.ratio) || 0.5)),
        first,
        second
      };
    }
    return null;
  }
  function clampSavedBox(box) {
    if (!box || typeof box !== "object") return null;
    const w = Math.min(1, Math.max(0.1, Number(box.w) || 0.72));
    const h = Math.min(1, Math.max(0.1, Number(box.h) || 0.72));
    const x = Math.min(1 - w, Math.max(0, Number(box.x) || 0));
    const y = Math.min(1 - h, Math.max(0, Number(box.y) || 0));
    return { x, y, w, h };
  }
  function applySavedVirtualMonitorsToScreenState(ss, savedScreen) {
    if (!Array.isArray(savedScreen.virtualMonitors)) return 0;
    let maxNeededWsIdx = ss.workspaces.length - 1;
    for (const svm of savedScreen.virtualMonitors) {
      if (typeof svm.wsIndex === "number" && svm.wsIndex > maxNeededWsIdx) {
        maxNeededWsIdx = svm.wsIndex;
      }
    }
    while (ss.workspaces.length <= maxNeededWsIdx) {
      const idx = ss.workspaces.length;
      const root = createDefaultWorkspaceTree();
      const leaves = getLeafFrames(root);
      const savedWsMeta = Array.isArray(savedScreen.workspaces) ? savedScreen.workspaces[idx] : void 0;
      ss.workspaces.push({
        index: idx,
        name: savedWsMeta && typeof savedWsMeta.name === "string" && savedWsMeta.name.trim() ? savedWsMeta.name.trim() : `WS ${idx + 1}`,
        root,
        activeFrameId: leaves[0].id,
        floating: Boolean(savedWsMeta && savedWsMeta.floating)
      });
    }
    const restoredVms = [];
    for (let i = 0; i < savedScreen.virtualMonitors.length; i++) {
      const svm = savedScreen.virtualMonitors[i];
      if (!svm || typeof svm.wsIndex !== "number") continue;
      const wsIdx = Math.max(0, Math.min(ss.workspaces.length - 1, svm.wsIndex));
      const box = clampSavedBox(svm.box) || { x: 0.14, y: 0.14, w: 0.72, h: 0.72 };
      const rawBound = typeof svm.boundWsIndex === "number" && svm.boundWsIndex >= 0 && svm.boundWsIndex < ss.workspaces.length && svm.boundWsIndex !== wsIdx ? svm.boundWsIndex : null;
      const restoredKeybinds = Array.isArray(svm.keybinds) ? svm.keybinds.filter(
        (kb) => kb && (kb.action === "toggle" || kb.action === "show" || kb.action === "hide") && typeof kb.key === "string" && Array.isArray(kb.mods) && typeof kb.spec === "string"
      ).map((kb) => ({
        action: kb.action,
        key: kb.key,
        mods: [...kb.mods],
        spec: kb.spec
      })) : [];
      restoredVms.push({
        id: svm.id || nextNodeId("VM"),
        name: svm.name && svm.name.trim() || `VM${i + 1}`,
        wsIndex: wsIdx,
        visible: Boolean(svm.visible),
        box,
        pinned: Boolean(svm.pinned),
        boundWsIndex: rawBound,
        pad: svm.pad ? {
          top: Math.max(0, Number(svm.pad.top) || 0),
          right: Math.max(0, Number(svm.pad.right) || 0),
          bottom: Math.max(0, Number(svm.pad.bottom) || 0),
          left: Math.max(0, Number(svm.pad.left) || 0)
        } : { top: 0, right: 0, bottom: 0, left: 0 },
        keybinds: restoredKeybinds
      });
    }
    ss.virtualMonitors = restoredVms;
    syncVirtualMonitorKeybindings();
    ss.physicalBox = clampSavedBox(savedScreen.physicalBox);
    if (savedScreen.physicalPad && typeof savedScreen.physicalPad === "object") {
      const barTop = Math.max(0, Math.min(200, Math.round(Number(savedScreen.physicalPad.barTop) || 0)));
      const barBottom = Math.max(0, Math.min(200, Math.round(Number(savedScreen.physicalPad.barBottom) || 0)));
      const headerTop = Math.max(0, Math.min(200, Math.round(Number(savedScreen.physicalPad.headerTop) || 0)));
      const headerBottom = Math.max(0, Math.min(200, Math.round(Number(savedScreen.physicalPad.headerBottom) || 0)));
      ss.physicalPad = {
        top: Math.max(0, Number(savedScreen.physicalPad.top) || 0),
        right: Math.max(0, Number(savedScreen.physicalPad.right) || 0),
        bottom: Math.max(0, Number(savedScreen.physicalPad.bottom) || 0),
        left: Math.max(0, Number(savedScreen.physicalPad.left) || 0),
        ...barTop > 0 ? { barTop } : {},
        ...barBottom > 0 ? { barBottom } : {},
        ...headerTop > 0 ? { headerTop } : {},
        ...headerBottom > 0 ? { headerBottom } : {}
      };
    }
    ss.monitorTree = deserializeMonitorTreeNode(savedScreen.monitorTree);
    const activeVmExists = savedScreen.activeVirtualMonitorId && restoredVms.some((v) => v.id === savedScreen.activeVirtualMonitorId && v.visible);
    ss.activeVirtualMonitorId = activeVmExists ? savedScreen.activeVirtualMonitorId || null : null;
    ss.lastVirtualMonitorId = ss.activeVirtualMonitorId || (restoredVms[0] ? restoredVms[0].id : null);
    for (const ws of ss.workspaces) {
      for (const f of getLeafFrames(ws.root)) {
        for (const h of f.tabs) {
          if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
        }
      }
    }
    return restoredVms.length;
  }
  function applySavedLayoutToScreen(scr, savedScreen) {
    if (!scr || !savedScreen) return false;
    const ss = getScreenState(scr);
    if (!ss) return false;
    if (Array.isArray(savedScreen.workspaces)) {
      while (ss.workspaces.length < savedScreen.workspaces.length) {
        const idx = ss.workspaces.length;
        const root = createDefaultWorkspaceTree();
        const leaves = getLeafFrames(root);
        ss.workspaces.push({
          index: idx,
          name: `WS ${idx + 1}`,
          root,
          activeFrameId: leaves[0].id,
          floating: false
        });
      }
      for (let i = 0; i < savedScreen.workspaces.length; i++) {
        const sws = savedScreen.workspaces[i];
        if (!sws || !sws.root) continue;
        const ws = ss.workspaces[i];
        if (!ws) continue;
        const existingTabs = getLeafFrames(ws.root).reduce((acc, f) => acc.concat(f.tabs), []);
        const idMap = {};
        const rebuilt = deserializeLayoutNode(sws.root, "F", idMap);
        if (rebuilt) {
          ws.root = rebuilt;
          ws.floating = Boolean(sws.floating);
          if (typeof sws.name === "string" && sws.name.trim().length > 0) {
            ws.name = sws.name.trim();
          }
          const leaves = getLeafFrames(rebuilt);
          if (leaves.length > 0 && existingTabs.length > 0) {
            for (const h of existingTabs) {
              if (!leaves[0].tabs.includes(h)) leaves[0].tabs.push(h);
              if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
            }
            normalizeFrameTabsAndScroll(leaves[0]);
          }
          const mappedActive = sws.activeFrameId ? idMap[sws.activeFrameId] : null;
          ws.activeFrameId = mappedActive && findNodeById(rebuilt, mappedActive) ? mappedActive : leaves[0] ? leaves[0].id : ws.activeFrameId;
        }
        if (Array.isArray(sws.floatingFrames)) {
          const ffIdMap = {};
          const rebuiltFfs = [];
          for (const sff of sws.floatingFrames) {
            const rf = deserializeLayoutNode(sff, "FF", ffIdMap);
            if (rf && rf.type === "frame") {
              rf.isFloating = true;
              rebuiltFfs.push(rf);
            }
          }
          ws.floatingFrames = rebuiltFfs;
        }
      }
    }
    if (typeof savedScreen.activeWsIndex === "number" && savedScreen.activeWsIndex >= 0 && savedScreen.activeWsIndex < ss.workspaces.length) {
      ss.activeWsIndex = savedScreen.activeWsIndex;
    }
    if (savedScreen.scratchpad) {
      const ssp = savedScreen.scratchpad;
      ss.scratchpad.floating = Boolean(ssp.floating);
      if (ssp.box && typeof ssp.box === "object") {
        const w = Math.min(0.96, Math.max(0.3, Number(ssp.box.w) || 0.72));
        const h = Math.min(0.96, Math.max(0.3, Number(ssp.box.h) || 0.72));
        const x = Math.min(0.98 - w, Math.max(0.02, Number(ssp.box.x) || (1 - w) / 2));
        const y = Math.min(0.98 - h, Math.max(0.02, Number(ssp.box.y) || (1 - h) / 2));
        ss.scratchpad.box = { x, y, w, h };
      }
      if (ssp.root) {
        const existingSpTabs = getLeafFrames(ss.scratchpad.root).reduce(
          (acc, f) => acc.concat(f.tabs),
          []
        );
        const spIdMap = {};
        const rebuiltSp = deserializeLayoutNode(ssp.root, "SP", spIdMap);
        if (rebuiltSp) {
          ss.scratchpad.root = rebuiltSp;
          const spLeaves = getLeafFrames(rebuiltSp);
          if (spLeaves.length > 0 && existingSpTabs.length > 0) {
            for (const h of existingSpTabs) {
              if (!spLeaves[0].tabs.includes(h)) spLeaves[0].tabs.push(h);
              if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
            }
            normalizeFrameTabsAndScroll(spLeaves[0]);
          }
          const mappedSpActive = ssp.activeFrameId ? spIdMap[ssp.activeFrameId] : null;
          ss.scratchpad.activeFrameId = mappedSpActive && findNodeById(rebuiltSp, mappedSpActive) ? mappedSpActive : spLeaves[0] ? spLeaves[0].id : ss.scratchpad.activeFrameId;
        }
      }
      if (Array.isArray(ssp.floatingFrames)) {
        const spFfIdMap = {};
        const rebuiltSpFfs = [];
        for (const sff of ssp.floatingFrames) {
          const rf = deserializeLayoutNode(sff, "FF", spFfIdMap);
          if (rf && rf.type === "frame") {
            rf.isFloating = true;
            rebuiltSpFfs.push(rf);
          }
        }
        ss.scratchpad.floatingFrames = rebuiltSpFfs;
      }
    }
    applySavedVirtualMonitorsToScreenState(ss, savedScreen);
    return true;
  }
  function findSavedScreenEntry(savedPayload, scr, screenIdx) {
    if (!savedPayload || !savedPayload.screens) return null;
    const sid = scr.identifier();
    if (savedPayload.screens[sid]) return savedPayload.screens[sid];
    const keys = Object.keys(savedPayload.screens);
    if (keys.length === 1) return savedPayload.screens[keys[0]];
    if (typeof screenIdx === "number" && keys[screenIdx]) {
      return savedPayload.screens[keys[screenIdx]];
    }
    return null;
  }
  function saveCurrentLayout() {
    if (typeof Storage === "undefined") {
      notifyToast("Storage API unavailable", 1.4);
      return false;
    }
    const scr = currentScreen();
    if (scr) getScreenState(scr);
    const serializedScreens = {};
    let totalVms = 0;
    for (const sid of Object.keys(STATE.screens)) {
      const ss2 = STATE.screens[sid];
      const savedVms = ss2.virtualMonitors.map((vm) => ({
        id: vm.id,
        name: vm.name,
        wsIndex: vm.wsIndex,
        visible: vm.visible,
        box: { ...vm.box },
        pinned: Boolean(vm.pinned),
        boundWsIndex: vm.boundWsIndex !== void 0 && vm.boundWsIndex !== null ? vm.boundWsIndex : null,
        pad: vm.pad ? { ...vm.pad } : { top: 0, right: 0, bottom: 0, left: 0 },
        keybinds: vm.keybinds ? vm.keybinds.map((kb) => ({ ...kb, mods: [...kb.mods] })) : []
      }));
      totalVms += savedVms.length;
      serializedScreens[sid] = {
        screenId: sid,
        activeWsIndex: ss2.activeWsIndex,
        workspaces: ss2.workspaces.map((ws2) => ({
          index: ws2.index,
          name: ws2.name,
          activeFrameId: ws2.activeFrameId,
          floating: Boolean(ws2.floating),
          root: serializeLayoutNode(ws2.root),
          floatingFrames: getContainerFloatingFrames(ws2).map((ff) => serializeLayoutNode(ff)).filter((n) => Boolean(n && n.type === "frame"))
        })),
        scratchpad: {
          box: { ...ss2.scratchpad.box },
          activeFrameId: ss2.scratchpad.activeFrameId,
          floating: Boolean(ss2.scratchpad.floating),
          root: serializeLayoutNode(ss2.scratchpad.root),
          floatingFrames: getContainerFloatingFrames(ss2.scratchpad).map((ff) => serializeLayoutNode(ff)).filter((n) => Boolean(n && n.type === "frame"))
        },
        virtualMonitors: savedVms,
        activeVirtualMonitorId: ss2.activeVirtualMonitorId,
        physicalBox: ss2.physicalBox ? { ...ss2.physicalBox } : null,
        physicalPad: { ...ss2.physicalPad },
        monitorTree: serializeLayoutNode(ss2.monitorTree)
      };
    }
    const payload = {
      version: 2,
      savedAt: nowMs(),
      gap: CONFIG.GAP,
      screens: serializedScreens
    };
    const layoutKey = getActiveLayoutStorageKey(STATE.fakeNotionWM);
    const modeTag = STATE.fakeNotionWM ? "fakeNotion" : "hlwm";
    try {
      Storage.set(layoutKey, payload);
    } catch (e) {
      notifyToast("Failed to save layout", 1.5);
      return false;
    }
    const capturedFakeNotion = STATE.fakeNotionWM;
    Timer.after(0.25, () => {
      saveWindowAssignments(true, capturedFakeNotion);
    });
    const ss = scr ? getScreenState(scr) : null;
    const ws = ss ? getActiveWorkspace(ss) : null;
    const wsSplits = ws ? getLeafFrames(ws.root).length : 1;
    const vmSuffix = totalVms > 0 ? `, ${totalVms} VM${totalVms > 1 ? "s" : ""}` : "";
    notifyToast(
      `💾 [${modeTag}] Saved all layouts (${ws ? ws.name : "WS"} ${wsSplits} split${wsSplits > 1 ? "s" : ""}${vmSuffix}) & window map`,
      1.7
    );
    return true;
  }
  function restoreSavedVirtualMonitors() {
    if (typeof Storage === "undefined") return false;
    dlog("cycle", () => "restore VMs start");
    const modeTag = STATE.fakeNotionWM ? "fakeNotion" : "hlwm";
    let saved;
    try {
      saved = Storage.get(getActiveLayoutStorageKey(STATE.fakeNotionWM));
    } catch (e) {
      saved = void 0;
    }
    if (!saved || !saved.screens) {
      notifyToast(`No saved ${modeTag} Virtual Monitors found (press ${ALTMETA_LABEL}+F5 to save)`, 1.5);
      return false;
    }
    if (typeof saved.gap === "number" && !isNaN(saved.gap)) {
      CONFIG.GAP = Math.min(40, Math.max(0, Math.round(saved.gap)));
    }
    const screens = Screen.all();
    let restoredVmsTotal = 0;
    let restoredAnyScreen = false;
    for (let i = 0; i < screens.length; i++) {
      const scr = screens[i];
      const savedScr = findSavedScreenEntry(saved, scr, i);
      if (!savedScr || !Array.isArray(savedScr.virtualMonitors)) continue;
      const ss = getScreenState(scr);
      if (!ss) continue;
      restoredVmsTotal += applySavedVirtualMonitorsToScreenState(ss, savedScr);
      restoredAnyScreen = true;
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    }
    if (!restoredAnyScreen) {
      notifyToast("No Virtual Monitors in saved snapshot", 1.4);
      return false;
    }
    notifyToast(
      restoredVmsTotal > 0 ? `📂 Restored ${restoredVmsTotal} Virtual Monitor${restoredVmsTotal > 1 ? "s" : ""} & monitor layout` : "📂 Restored monitor layout (0 Virtual Monitors)",
      1.5
    );
    return true;
  }
  function restoreSavedLayout(silent) {
    if (typeof Storage === "undefined") return false;
    dlog("cycle", () => "restore layout start");
    const modeTag = STATE.fakeNotionWM ? "fakeNotion" : "hlwm";
    let saved;
    try {
      saved = Storage.get(getActiveLayoutStorageKey(STATE.fakeNotionWM));
    } catch (e) {
      saved = void 0;
    }
    if (!saved || !saved.screens) {
      if (!silent) {
        notifyToast(`No saved ${modeTag} layout found (press ${ALTMETA_LABEL}+F5 to save)`, 1.5);
      }
      return false;
    }
    if (typeof saved.gap === "number" && !isNaN(saved.gap)) {
      CONFIG.GAP = Math.min(40, Math.max(0, Math.round(saved.gap)));
    }
    const screens = Screen.all();
    let savedWinPayload;
    try {
      savedWinPayload = Storage.get(getActiveWindowsStorageKey(STATE.fakeNotionWM));
    } catch (e) {
    }
    let restoredAny = false;
    for (let i = 0; i < screens.length; i++) {
      const scr = screens[i];
      const savedScr = findSavedScreenEntry(saved, scr, i);
      if (!savedScr) continue;
      if (applySavedLayoutToScreen(scr, savedScr)) {
        const savedWinScr = findSavedScreenWindowsEntry(savedWinPayload, scr, i);
        if (savedWinScr && Array.isArray(savedWinScr.frames)) {
          const allEntries = [];
          for (const sf of savedWinScr.frames) {
            if (sf && Array.isArray(sf.windows)) allEntries.push(...sf.windows);
          }
          for (const hStr of Object.keys(STATE.windows)) {
            const h = Number(hStr);
            const meta = STATE.windows[h];
            if (!meta || !meta.win) continue;
            const titleLower = safeWindowTitle(meta.win).toLowerCase();
            const appLower = (meta.appName || "").toLowerCase();
            const bundleId = meta.bundleId || getWindowBundleId(meta.win);
            const match = allEntries.find((e) => e.floatRect && e.hash === h) || allEntries.find(
              (e) => e.floatRect && (e.bundleId && bundleId && e.bundleId === bundleId || e.appName && e.appName.toLowerCase() === appLower) && e.title && e.title.toLowerCase() === titleLower
            ) || allEntries.find(
              (e) => e.floatRect && (e.bundleId && bundleId && e.bundleId === bundleId || e.appName && e.appName.toLowerCase() === appLower)
            );
            if (match && match.floatRect && match.floatRect.width >= 100 && match.floatRect.height >= 60) {
              meta.floatRect = { ...match.floatRect };
              meta.lastAppliedRect = null;
            }
            if (match && match.pseudotiled) {
              STATE.pseudotiled.add(h);
              meta.lastAppliedRect = null;
            }
          }
        }
        restoredAny = true;
        applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: !silent });
      }
    }
    if (!silent) {
      notifyToast(
        restoredAny ? "📂 Restored saved Workspace & Scratchpad layout" : "No matching screen layout found",
        1.4
      );
    }
    return restoredAny;
  }
  function collectFramesWithPaths(node, path, out) {
    if (!node) return;
    if (node.type === "frame") {
      out.push({ frame: node, path });
      return;
    }
    collectFramesWithPaths(node.first, path ? `${path}.0` : "0", out);
    collectFramesWithPaths(node.second, path ? `${path}.1` : "1", out);
  }
  function findFrameByTreePath(root, path) {
    if (!root) return null;
    if (!path) {
      return root.type === "frame" ? root : null;
    }
    const steps = path.split(".");
    let cur = root;
    for (const step of steps) {
      if (cur.type !== "split") return null;
      if (step === "0") cur = cur.first;
      else if (step === "1") cur = cur.second;
      else return null;
    }
    return cur.type === "frame" ? cur : null;
  }
  function getWindowBundleId(win) {
    try {
      const app = win.app();
      return app ? app.bundleIdentifier() || null : null;
    } catch (e) {
      return null;
    }
  }
  function saveWindowAssignments(silent, forceFakeNotion) {
    if (typeof Storage === "undefined") {
      notifyToast("Storage API unavailable", 1.4);
      return false;
    }
    const scr = currentScreen();
    if (scr) getScreenState(scr);
    const screensPayload = {};
    let totalWindows = 0;
    for (const sid of Object.keys(STATE.screens)) {
      const ss = STATE.screens[sid];
      const framesOut = [];
      const serializeFrame = (frame, framePath, isScratchpad, wsIndex, wsName, isFloatingWs) => {
        normalizeFrameTabsAndScroll(frame, void 0, false);
        const winEntries = [];
        for (let i = 0; i < frame.tabs.length; i++) {
          const h = frame.tabs[i];
          if (STATE.fullScreenWinHashes.has(h)) continue;
          const meta = STATE.windows[h];
          if (!meta || !meta.win) continue;
          const title = safeWindowTitle(meta.win);
          let floatRect = frame.isFloating && STATE.pseudotiled.has(h) ? meta.pseudoFloatRect ? { ...meta.pseudoFloatRect } : meta.floatRect ? { ...meta.floatRect } : null : meta.floatRect ? { ...meta.floatRect } : null;
          if ((isFloatingWs || frame.isFloating) && !STATE.parked.has(h)) {
            try {
              const live = meta.win.frame();
              if (live && live.width >= 100 && live.height >= 60) {
                floatRect = { x: live.x, y: live.y, width: live.width, height: live.height };
                if (frame.isFloating && STATE.pseudotiled.has(h)) {
                  meta.pseudoFloatRect = { ...floatRect };
                } else {
                  meta.floatRect = { ...floatRect };
                }
              }
            } catch (e) {
            }
          }
          winEntries.push({
            hash: h,
            bundleId: meta.bundleId || getWindowBundleId(meta.win),
            appName: meta.appName || "App",
            title,
            rawTitle: meta.rawTitle || "",
            isActive: i === frame.activeTab,
            floatRect,
            pseudotiled: STATE.pseudotiled.has(h) || void 0
          });
          totalWindows++;
        }
        if (winEntries.length > 0) {
          framesOut.push({
            isScratchpad,
            wsIndex,
            wsName,
            frameId: frame.id,
            framePath,
            windows: winEntries
          });
        }
      };
      for (const ws of ss.workspaces) {
        const wsFrames = [];
        collectFramesWithPaths(ws.root, "", wsFrames);
        for (const item of wsFrames) {
          serializeFrame(item.frame, item.path, false, ws.index, ws.name, Boolean(ws.floating));
        }
        const wsFloatFrames = getContainerFloatingFrames(ws);
        for (let fi = 0; fi < wsFloatFrames.length; fi++) {
          serializeFrame(wsFloatFrames[fi], `FF:${fi}`, false, ws.index, ws.name, true);
        }
      }
      const spFrames = [];
      collectFramesWithPaths(ss.scratchpad.root, "", spFrames);
      for (const item of spFrames) {
        serializeFrame(item.frame, item.path, true, -1, "Scratchpad", false);
      }
      const spFloatFrames = getContainerFloatingFrames(ss.scratchpad);
      for (let fi = 0; fi < spFloatFrames.length; fi++) {
        serializeFrame(spFloatFrames[fi], `FF:${fi}`, true, -1, "Scratchpad", true);
      }
      screensPayload[sid] = { screenId: sid, frames: framesOut };
    }
    const payload = {
      version: 1,
      savedAt: nowMs(),
      screens: screensPayload
    };
    const useFakeNotion = forceFakeNotion !== void 0 ? forceFakeNotion : STATE.fakeNotionWM;
    const modeTag = useFakeNotion ? "fakeNotion" : "hlwm";
    try {
      Storage.set(getActiveWindowsStorageKey(useFakeNotion), payload);
    } catch (e) {
      notifyToast("Failed to save window assignments", 1.5);
      return false;
    }
    if (!silent) {
      notifyToast(`💾 [${modeTag}] Saved ${totalWindows} window-to-frame assignment${totalWindows === 1 ? "" : "s"}`, 1.5);
    }
    return true;
  }
  function findSavedScreenWindowsEntry(savedPayload, scr, screenIdx) {
    if (!savedPayload || !savedPayload.screens) return null;
    const sid = scr.identifier();
    if (savedPayload.screens[sid]) return savedPayload.screens[sid];
    const keys = Object.keys(savedPayload.screens);
    if (keys.length === 1) return savedPayload.screens[keys[0]];
    if (typeof screenIdx === "number" && keys[screenIdx]) {
      return savedPayload.screens[keys[screenIdx]];
    }
    return null;
  }
  function restoreWindowAssignments(silent) {
    if (typeof Storage === "undefined") return false;
    dlog("cycle", () => "restore window-assignments start");
    const modeTag = STATE.fakeNotionWM ? "fakeNotion" : "hlwm";
    let saved;
    try {
      saved = Storage.get(getActiveWindowsStorageKey(STATE.fakeNotionWM));
    } catch (e) {
      saved = void 0;
    }
    if (!saved || !saved.screens) {
      if (!silent) {
        notifyToast(`No saved ${modeTag} window map found (press ${ALTMETA_LABEL}+F5 to save)`, 1.5);
      }
      return false;
    }
    const screens = Screen.all();
    let totalRestored = 0;
    for (let sIdx = 0; sIdx < screens.length; sIdx++) {
      const scr = screens[sIdx];
      const ss = getScreenState(scr);
      if (!ss) continue;
      const savedScr = findSavedScreenWindowsEntry(saved, scr, sIdx);
      if (!savedScr || !Array.isArray(savedScr.frames) || savedScr.frames.length === 0) continue;
      const resolvedTargets = [];
      for (const sf of savedScr.frames) {
        if (!sf || !Array.isArray(sf.windows) || sf.windows.length === 0) continue;
        let targetFrame = null;
        if (sf.framePath.startsWith("FF:")) {
          const ffIdx = parseInt(sf.framePath.slice(3), 10);
          const container = sf.isScratchpad ? ss.scratchpad : ss.workspaces[sf.wsIndex];
          if (container && !isNaN(ffIdx) && ffIdx >= 0) {
            const ffList = ensureContainerFloatingFrames(container);
            while (ffList.length <= ffIdx) {
              const sampleRect = sf.windows.find((w) => w.floatRect)?.floatRect || {
                x: 200,
                y: 140,
                width: 800,
                height: 560
              };
              ffList.push(createFloatingFrameNode(sampleRect));
            }
            targetFrame = ffList[ffIdx];
          }
        } else if (sf.isScratchpad) {
          targetFrame = findFrameByTreePath(ss.scratchpad.root, sf.framePath);
        } else {
          const ws = ss.workspaces[sf.wsIndex];
          if (ws) {
            targetFrame = findFrameByTreePath(ws.root, sf.framePath);
          }
        }
        if (targetFrame) {
          resolvedTargets.push({
            savedFrame: sf,
            targetFrame,
            matchedBySlot: sf.windows.map(() => null)
          });
        }
      }
      if (resolvedTargets.length === 0) continue;
      const candidates = [];
      const sid = scr.identifier();
      for (const hStr of Object.keys(STATE.windows)) {
        const h = Number(hStr);
        if (STATE.fullScreenWinHashes.has(h)) continue;
        const meta = STATE.windows[h];
        if (!meta || !meta.win) continue;
        try {
          const wScr = meta.win.screen();
          if (wScr && wScr.identifier() !== sid) continue;
          if (meta.win.isFullScreen()) continue;
        } catch (e) {
          continue;
        }
        candidates.push({
          hash: h,
          bundleId: getWindowBundleId(meta.win),
          appNameLower: (meta.appName || "").toLowerCase(),
          titleLower: safeWindowTitle(meta.win).toLowerCase(),
          rawTitleLower: (meta.rawTitle || "").toLowerCase()
        });
      }
      const usedHashes = /* @__PURE__ */ new Set();
      const sameApp = (entry, cand) => {
        if (entry.bundleId && cand.bundleId) return entry.bundleId === cand.bundleId;
        return Boolean(entry.appName) && entry.appName.toLowerCase() === cand.appNameLower;
      };
      const matchPasses = [
        (entry, cand) => cand.hash === entry.hash,
        (entry, cand) => {
          if (!sameApp(entry, cand)) return false;
          const et = (entry.title || "").toLowerCase();
          const er = (entry.rawTitle || "").toLowerCase();
          return et.length > 0 && cand.titleLower === et || er.length > 0 && cand.rawTitleLower === er;
        },
        (entry, cand) => {
          if (!sameApp(entry, cand)) return false;
          const et = (entry.title || "").toLowerCase();
          if (et.length < 3 || cand.titleLower.length < 3) return false;
          return cand.titleLower.includes(et) || et.includes(cand.titleLower);
        },
        (entry, cand) => sameApp(entry, cand)
      ];
      for (const predicate of matchPasses) {
        for (const rt of resolvedTargets) {
          for (let i = 0; i < rt.savedFrame.windows.length; i++) {
            if (rt.matchedBySlot[i] !== null) continue;
            const entry = rt.savedFrame.windows[i];
            const match = candidates.find((c) => !usedHashes.has(c.hash) && predicate(entry, c));
            if (match) {
              rt.matchedBySlot[i] = match.hash;
              usedHashes.add(match.hash);
            }
          }
        }
      }
      const affectedFrames = /* @__PURE__ */ new Set();
      let restoredOnScreen = 0;
      for (const rt of resolvedTargets) {
        let desiredActiveHash = null;
        for (let i = 0; i < rt.matchedBySlot.length; i++) {
          const h = rt.matchedBySlot[i];
          if (h === null) continue;
          const prevLoc = findWindowLocation(h);
          if (prevLoc && prevLoc.type !== "floating") {
            affectedFrames.add(prevLoc.frame);
          }
          detachWindowEverywhere(h, rt.targetFrame.id);
          if (!rt.targetFrame.tabs.includes(h)) {
            rt.targetFrame.tabs.push(h);
          }
          if (rt.targetFrame.isFloating) {
            STATE.floating.add(h);
          }
          if (STATE.windows[h]) {
            STATE.windows[h].lastAppliedRect = null;
            if (rt.targetFrame.isFloating) {
              STATE.windows[h].lastPlacement = {
                screenId: ss.screenId,
                isScratchpad: rt.savedFrame.isScratchpad,
                wsIndex: rt.savedFrame.isScratchpad ? ss.activeWsIndex : rt.savedFrame.wsIndex,
                frameId: rt.targetFrame.id
              };
            }
            const savedFloat = rt.savedFrame.windows[i].floatRect;
            if (savedFloat && savedFloat.width >= 100 && savedFloat.height >= 60) {
              if (rt.targetFrame.isFloating && rt.savedFrame.windows[i].pseudotiled) {
                STATE.windows[h].pseudoFloatRect = { ...savedFloat };
              } else {
                STATE.windows[h].floatRect = { ...savedFloat };
                if (rt.targetFrame.isFloating) {
                  rt.targetFrame.floatRect = { ...savedFloat };
                }
              }
            }
            if (rt.savedFrame.windows[i].pseudotiled) {
              STATE.pseudotiled.add(h);
            } else {
              STATE.pseudotiled.delete(h);
            }
          }
          if (rt.savedFrame.windows[i].isActive) {
            desiredActiveHash = h;
          }
          affectedFrames.add(rt.targetFrame);
          restoredOnScreen++;
        }
        if (desiredActiveHash !== null) {
          const idx = rt.targetFrame.tabs.indexOf(desiredActiveHash);
          if (idx !== -1) {
            rt.targetFrame.activeTab = idx;
          }
        }
        normalizeFrameTabsAndScroll(rt.targetFrame);
      }
      for (const f of affectedFrames) {
        normalizeFrameTabsAndScroll(f);
        for (const h of f.tabs) {
          if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
        }
      }
      if (restoredOnScreen > 0) {
        totalRestored += restoredOnScreen;
        applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: !silent });
      }
    }
    if (!silent) {
      notifyToast(
        totalRestored > 0 ? `📂 Restored ${totalRestored} window${totalRestored === 1 ? "" : "s"} to matching frames` : "No matching workspace/frame windows to restore",
        1.4
      );
    }
    return totalRestored > 0;
  }
  var restoreLaunchRunId = 0;
  function findRunningAppForEntry(entry) {
    try {
      const allApps = App.all();
      if (entry.bundleId) {
        const byBid = allApps.find((a) => {
          try {
            return !a.isTerminated() && a.bundleIdentifier() === entry.bundleId;
          } catch (e) {
            return false;
          }
        });
        if (byBid) return byBid;
      }
      if (entry.appName) {
        const byName = App.get(entry.appName);
        if (byName && !byName.isTerminated()) return byName;
        const lower = entry.appName.toLowerCase();
        return allApps.find((a) => {
          try {
            return !a.isTerminated() && (a.name() || "").toLowerCase() === lower;
          } catch (e) {
            return false;
          }
        });
      }
    } catch (e) {
    }
    return void 0;
  }
  function getAppWindowHashSet(app) {
    const out = /* @__PURE__ */ new Set();
    if (!app) return out;
    try {
      const wins = app.windows() || [];
      for (const w of wins) {
        const h = Number(w.hash()) || 0;
        if (h) out.add(h);
      }
    } catch (e) {
    }
    return out;
  }
  function launchAppForEntry(entry, onLaunchDone) {
    openApp(entry.appName, entry.bundleId, onLaunchDone);
  }
  function restoreAndLaunchWindowAssignments(silent) {
    if (typeof Storage === "undefined") return false;
    dlog("cycle", () => "restore+launch window-assignments start");
    const modeTag = STATE.fakeNotionWM ? "fakeNotion" : "hlwm";
    let saved;
    try {
      saved = Storage.get(getActiveWindowsStorageKey(STATE.fakeNotionWM));
    } catch (e) {
      saved = void 0;
    }
    if (!saved || !saved.screens) {
      if (!silent) {
        notifyToast(`No saved ${modeTag} window map found (press ${ALTMETA_LABEL}+F5 to save)`, 1.5);
      }
      return false;
    }
    const runId = ++restoreLaunchRunId;
    const screens = Screen.all();
    const resolvedTargets = [];
    const usedHashes = /* @__PURE__ */ new Set();
    const touchedScreens = /* @__PURE__ */ new Set();
    const allCandidates = [];
    for (const hStr of Object.keys(STATE.windows)) {
      const h = Number(hStr);
      if (STATE.fullScreenWinHashes.has(h)) continue;
      const meta = STATE.windows[h];
      if (!meta || !meta.win) continue;
      let wSid = "";
      try {
        if (meta.win.isFullScreen()) continue;
        const wScr = meta.win.screen() || Screen.main();
        wSid = wScr ? wScr.identifier() : "";
      } catch (e) {
        continue;
      }
      allCandidates.push({
        hash: h,
        screenId: wSid,
        bundleId: meta.bundleId || getWindowBundleId(meta.win),
        appNameLower: (meta.appName || "").toLowerCase(),
        titleLower: safeWindowTitle(meta.win).toLowerCase(),
        rawTitleLower: (meta.rawTitle || "").toLowerCase()
      });
    }
    for (let sIdx = 0; sIdx < screens.length; sIdx++) {
      const scr = screens[sIdx];
      const ss = getScreenState(scr);
      if (!ss) continue;
      const savedScr = findSavedScreenWindowsEntry(saved, scr, sIdx);
      if (!savedScr || !Array.isArray(savedScr.frames) || savedScr.frames.length === 0) continue;
      for (const sf of savedScr.frames) {
        if (!sf || !Array.isArray(sf.windows) || sf.windows.length === 0) continue;
        let targetFrame = null;
        let wsLabel = "SP";
        if (sf.framePath.startsWith("FF:")) {
          const ffIdx = parseInt(sf.framePath.slice(3), 10);
          const container = sf.isScratchpad ? ss.scratchpad : ss.workspaces[sf.wsIndex];
          if (!sf.isScratchpad && ss.workspaces[sf.wsIndex]) {
            wsLabel = String(ss.workspaces[sf.wsIndex].index + 1);
          }
          if (container && !isNaN(ffIdx) && ffIdx >= 0) {
            const ffList = ensureContainerFloatingFrames(container);
            while (ffList.length <= ffIdx) {
              const sampleRect = sf.windows.find((w) => w.floatRect)?.floatRect || {
                x: 200,
                y: 140,
                width: 800,
                height: 560
              };
              ffList.push(createFloatingFrameNode(sampleRect));
            }
            targetFrame = ffList[ffIdx];
          }
        } else if (sf.isScratchpad) {
          targetFrame = findFrameByTreePath(ss.scratchpad.root, sf.framePath);
        } else {
          const ws = ss.workspaces[sf.wsIndex];
          if (ws) {
            targetFrame = findFrameByTreePath(ws.root, sf.framePath);
            wsLabel = String(ws.index + 1);
          }
        }
        if (targetFrame) {
          resolvedTargets.push({
            screen: scr,
            savedFrame: sf,
            targetFrame,
            wsLabel,
            matchedBySlot: sf.windows.map(() => null)
          });
        }
      }
    }
    const totalCount = resolvedTargets.reduce((sum, rt) => sum + rt.savedFrame.windows.length, 0);
    if (totalCount === 0) {
      if (!silent) notifyToast("No matching workspaces/frames to restore", 1.4);
      return false;
    }
    const sameApp = (entry, cand) => {
      if (entry.bundleId && cand.bundleId) return entry.bundleId === cand.bundleId;
      return Boolean(entry.appName) && entry.appName.toLowerCase() === cand.appNameLower;
    };
    const matchPasses = [
      (entry, cand) => cand.hash === entry.hash,
      (entry, cand) => {
        if (!sameApp(entry, cand)) return false;
        const et = (entry.title || "").toLowerCase();
        const er = (entry.rawTitle || "").toLowerCase();
        return et.length > 0 && cand.titleLower === et || er.length > 0 && cand.rawTitleLower === er;
      },
      (entry, cand) => {
        if (!sameApp(entry, cand)) return false;
        const et = (entry.title || "").toLowerCase();
        if (et.length < 3 || cand.titleLower.length < 3) return false;
        return cand.titleLower.includes(et) || et.includes(cand.titleLower);
      },
      (entry, cand) => sameApp(entry, cand)
    ];
    for (const predicate of matchPasses) {
      for (const rt of resolvedTargets) {
        const sid = rt.screen.identifier();
        for (let i = 0; i < rt.savedFrame.windows.length; i++) {
          if (rt.matchedBySlot[i] !== null) continue;
          const entry = rt.savedFrame.windows[i];
          const match = allCandidates.find(
            (c) => !usedHashes.has(c.hash) && (!c.screenId || c.screenId === sid) && predicate(entry, c)
          );
          if (match) {
            rt.matchedBySlot[i] = match.hash;
            usedHashes.add(match.hash);
          }
        }
      }
    }
    let processed = 0;
    let restored = 0;
    let opened = 0;
    let skipped = 0;
    const updateProgress = (scr, wsLabel, entry, action) => {
      const rawLabel = entry.appName || entry.title || "App";
      const appLabel = rawLabel.length > 18 ? rawLabel.slice(0, 17) + "…" : rawLabel;
      STATE.restoreProgress = {
        current: processed,
        total: totalCount,
        wsLabel,
        appLabel,
        action,
        restored,
        opened,
        skipped
      };
      renderPersistentHUD(scr);
      if (!STATE.hudVisible && !silent) {
        notifyToast(`[${processed}/${totalCount}] [${wsLabel}:${appLabel}] ${action === "opening" ? "opening…" : "restored"}`, 1.2);
      }
    };
    const affectedFrames = /* @__PURE__ */ new Set();
    const launchQueue = [];
    for (const rt of resolvedTargets) {
      let desiredActiveHash = null;
      for (let i = 0; i < rt.savedFrame.windows.length; i++) {
        const entry = rt.savedFrame.windows[i];
        const h = rt.matchedBySlot[i];
        if (h !== null) {
          const prevLoc = findWindowLocation(h);
          if (prevLoc && prevLoc.type !== "floating") {
            affectedFrames.add(prevLoc.frame);
          }
          detachWindowEverywhere(h, rt.targetFrame.id);
          if (!rt.targetFrame.tabs.includes(h)) {
            rt.targetFrame.tabs.push(h);
          }
          if (rt.targetFrame.isFloating) {
            STATE.floating.add(h);
          }
          if (STATE.windows[h]) {
            STATE.windows[h].lastAppliedRect = null;
            if (rt.targetFrame.isFloating) {
              const rtSs = getScreenState(rt.screen);
              STATE.windows[h].lastPlacement = {
                screenId: rt.screen.identifier(),
                isScratchpad: rt.savedFrame.isScratchpad,
                wsIndex: rt.savedFrame.isScratchpad ? rtSs ? rtSs.activeWsIndex : 0 : rt.savedFrame.wsIndex,
                frameId: rt.targetFrame.id
              };
            }
            if (entry.floatRect && entry.floatRect.width >= 100 && entry.floatRect.height >= 60) {
              if (rt.targetFrame.isFloating && entry.pseudotiled) {
                STATE.windows[h].pseudoFloatRect = { ...entry.floatRect };
              } else {
                STATE.windows[h].floatRect = { ...entry.floatRect };
                if (rt.targetFrame.isFloating) {
                  rt.targetFrame.floatRect = { ...entry.floatRect };
                }
              }
            }
            if (entry.pseudotiled) {
              STATE.pseudotiled.add(h);
            } else {
              STATE.pseudotiled.delete(h);
            }
          }
          if (entry.isActive) {
            desiredActiveHash = h;
          }
          affectedFrames.add(rt.targetFrame);
          touchedScreens.add(rt.screen);
          processed++;
          restored++;
          updateProgress(rt.screen, rt.wsLabel, entry, "restoring");
        } else {
          launchQueue.push({
            screen: rt.screen,
            targetFrame: rt.targetFrame,
            wsLabel: rt.wsLabel,
            entry
          });
        }
      }
      if (desiredActiveHash !== null) {
        const idx = rt.targetFrame.tabs.indexOf(desiredActiveHash);
        if (idx !== -1) rt.targetFrame.activeTab = idx;
      }
    }
    for (const f of affectedFrames) {
      normalizeFrameTabsAndScroll(f);
      for (const h of f.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }
    for (const scr of touchedScreens) {
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: false });
    }
    const finishAll = () => {
      if (runId !== restoreLaunchRunId) return;
      STATE.restoreProgress = null;
      for (const scr of touchedScreens) {
        applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: !silent });
      }
      renderPersistentHUD();
      renderFrameTabBars();
      if (!silent) {
        const parts = [`✓${restored} restored`, `↗${opened} opened`];
        if (skipped > 0) parts.push(`⊘${skipped} skipped`);
        notifyToast(`📂 [${totalCount}/${totalCount}] ${parts.join(" · ")}`, 2.2);
      }
    };
    if (launchQueue.length === 0) {
      finishAll();
      return restored > 0;
    }
    let queueIdx = 0;
    const processNextLaunch = () => {
      if (runId !== restoreLaunchRunId) return;
      if (queueIdx >= launchQueue.length) {
        finishAll();
        return;
      }
      const item = launchQueue[queueIdx++];
      processed++;
      updateProgress(item.screen, item.wsLabel, item.entry, "opening");
      const beforeApp = findRunningAppForEntry(item.entry);
      const beforeWinHashes = getAppWindowHashSet(beforeApp);
      launchAppForEntry(item.entry, (ok) => {
        if (runId !== restoreLaunchRunId) return;
        if (!ok) {
          skipped++;
          Timer.after(0.05, processNextLaunch);
          return;
        }
        let attempts = 0;
        const maxAttempts = 16;
        const pollForWindow = () => {
          if (runId !== restoreLaunchRunId) return;
          attempts++;
          let foundWin = null;
          try {
            const app = findRunningAppForEntry(item.entry);
            if (app) {
              const wins = app.windows() || [];
              for (const w of wins) {
                if (!isManageableWindow(w, true)) continue;
                const h = registerWindow(w);
                if (!h || usedHashes.has(h)) continue;
                if (!beforeWinHashes.has(h)) {
                  foundWin = w;
                  break;
                }
              }
              if (!foundWin) {
                for (const w of wins) {
                  if (!isManageableWindow(w, true)) continue;
                  const h = registerWindow(w);
                  if (h && !usedHashes.has(h)) {
                    foundWin = w;
                    break;
                  }
                }
              }
            }
          } catch (e) {
          }
          if (foundWin) {
            const h = attachWindowToFrame(foundWin, item.targetFrame);
            if (h) {
              usedHashes.add(h);
              if (STATE.windows[h] && item.entry.floatRect && item.entry.floatRect.width >= 100 && item.entry.floatRect.height >= 60) {
                if (item.targetFrame.isFloating && item.entry.pseudotiled) {
                  STATE.windows[h].pseudoFloatRect = { ...item.entry.floatRect };
                } else {
                  STATE.windows[h].floatRect = { ...item.entry.floatRect };
                }
                STATE.windows[h].lastAppliedRect = null;
              }
              if (item.entry.pseudotiled) {
                STATE.pseudotiled.add(h);
                if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
              } else if (item.targetFrame.isFloating) {
                STATE.pseudotiled.delete(h);
                if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
              }
              if (!item.entry.isActive && item.targetFrame.tabs.length > 1) {
                normalizeFrameTabsAndScroll(item.targetFrame);
              }
              touchedScreens.add(item.screen);
              opened++;
              applyLayout(item.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: false });
            } else {
              skipped++;
            }
            Timer.after(0.08, processNextLaunch);
            return;
          }
          if (attempts < maxAttempts) {
            Timer.after(0.25, pollForWindow);
          } else {
            skipped++;
            Timer.after(0.05, processNextLaunch);
          }
        };
        Timer.after(0.25, pollForWindow);
      });
    };
    Timer.after(0.05, processNextLaunch);
    return true;
  }

  // src/keybindings.ts
  var lastNonNeverTitleWhen = "always";
  function toggleTabBarsOrHlwmTitles() {
    if (STATE.desktopBg && !STATE.fakeNotionWM && STATE.headerType !== "hud_bar") {
      if (STATE.titleWhen !== "never") {
        lastNonNeverTitleWhen = STATE.titleWhen;
        STATE.titleWhen = "never";
      } else {
        STATE.titleWhen = lastNonNeverTitleWhen || "always";
      }
      saveUserPrefs();
      const scr = currentScreen();
      if (scr) {
        applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
        renderPersistentHUD(scr);
        renderFrameTabBars(scr);
      } else {
        renderPersistentHUD();
        renderFrameTabBars();
      }
      notifyToast(`Title bars: ${STATE.titleWhen}`, 1.1);
      return;
    }
    CONFIG.SHOW_FRAME_TAB_BARS = !CONFIG.SHOW_FRAME_TAB_BARS;
    saveUserPrefs();
    renderFrameTabBars();
    notifyToast(`Per-frame tab bars: ${CONFIG.SHOW_FRAME_TAB_BARS ? "ON" : "OFF"}`, 1.1);
  }
  var MOD = CONFIG.MOD;
  var ALTMOD = CONFIG.ALTMOD;
  var CTRLMOD = MOD.includes("ctrl") || MOD.includes("control") ? MOD : ["ctrl", ...MOD];
  var CTRLALTMOD = ALTMOD.includes("ctrl") || ALTMOD.includes("control") ? ALTMOD : ["ctrl", ...ALTMOD];
  function refreshModifierArrays() {
    MOD = CONFIG.MOD;
    ALTMOD = CONFIG.ALTMOD;
    CTRLMOD = MOD.includes("ctrl") || MOD.includes("control") ? MOD : ["ctrl", ...MOD];
    CTRLALTMOD = ALTMOD.includes("ctrl") || ALTMOD.includes("control") ? ALTMOD : ["ctrl", ...ALTMOD];
  }
  function clearMasterKeys() {
    for (const kh of STATE.masterKeys) {
      try {
        kh.disable();
      } catch (e) {
      }
    }
    STATE.masterKeys = [];
  }
  var pendingDefaultBindings = null;
  var lastDefaultBindingsMap = /* @__PURE__ */ new Map();
  var lastExecutedAction = null;
  var lastNavAction = null;
  var isRepeatingAction = false;
  var NAV_CALLBACKS = /* @__PURE__ */ new WeakSet();
  var NEVER_RECORDED_CALLBACKS = /* @__PURE__ */ new WeakSet();
  var NAV_ACTION_NAMES = /* @__PURE__ */ new Set([
    "focus",
    "focus_edge",
    "floating_focused",
    "cycle_all",
    "cycle_tab",
    "cycle_frame",
    "cycle",
    "jump_urgent",
    "notion_tab",
    "notion_sub",
    "focus_tab",
    "scroll_tabs",
    "last_win",
    "use_ws",
    "cycle_ws",
    "prev_ws",
    "cycle_monitor",
    "focus_screen",
    "toggle_vm"
  ]);
  var NON_REPEATABLE_ACTION_NAMES = /* @__PURE__ */ new Set([
    ...NAV_ACTION_NAMES,
    "goto",
    "help",
    "command_panel",
    "rules_panel",
    "repeat_last",
    "repeat_nav",
    "vm_menu",
    "ws_menu",
    "window_keybind",
    "pause",
    "passthrough"
  ]);
  function recordLastNavAction(label, run) {
    if (isRepeatingAction || NEVER_RECORDED_CALLBACKS.has(run)) return;
    lastNavAction = { label, run };
    STATE.lastNavLabel = label;
  }
  function recordLastExecutedAction(label, run) {
    if (isRepeatingAction || NEVER_RECORDED_CALLBACKS.has(run)) return;
    if (NAV_CALLBACKS.has(run)) {
      lastNavAction = { label, run };
      STATE.lastNavLabel = label;
      return;
    }
    lastExecutedAction = { label, run };
    STATE.lastActionLabel = label;
  }
  function repeatLastExecutedAction() {
    if (!lastExecutedAction) {
      notifyToast("No previous action to repeat", 1.2);
      return;
    }
    isRepeatingAction = true;
    try {
      lastExecutedAction.run();
    } finally {
      isRepeatingAction = false;
    }
  }
  NEVER_RECORDED_CALLBACKS.add(repeatLastExecutedAction);
  function repeatLastNavAction() {
    if (!lastNavAction) {
      notifyToast("No previous navigation command to repeat", 1.2);
      return;
    }
    isRepeatingAction = true;
    try {
      lastNavAction.run();
    } finally {
      isRepeatingAction = false;
    }
  }
  NEVER_RECORDED_CALLBACKS.add(repeatLastNavAction);
  var openHelpHandler = () => showKeybindingsHelp(false);
  NEVER_RECORDED_CALLBACKS.add(openHelpHandler);
  var openCommandPanelHandler = () => showCommandPanel();
  NEVER_RECORDED_CALLBACKS.add(openCommandPanelHandler);
  var openRulesPanelHandler = () => showRulesPanel();
  NEVER_RECORDED_CALLBACKS.add(openRulesPanelHandler);
  function bindNavKey(key, modifiers, callback, label) {
    NAV_CALLBACKS.add(callback);
    bindKey(key, modifiers, callback, label);
  }
  function bindMetaMenuKey(key, modifiers, callback, label) {
    NEVER_RECORDED_CALLBACKS.add(callback);
    bindKey(key, modifiers, callback, label);
  }
  function bindKey(key, modifiers, callback, label) {
    const spec = canonicalKeySpec(key, modifiers);
    if (pendingDefaultBindings) {
      pendingDefaultBindings.push({ spec, key, mods: [...modifiers], callback, label });
      return;
    }
    const actionName = (label || "").split(/\s+/)[0] || "";
    const kh = new Key(key, modifiers, () => {
      if (STATE.wmPaused || STATE.hotkeysPassthrough || STATE.promptModal || STATE.helpSearchModal) return;
      if (isManagedKeyInactive(spec, actionName, getActiveKeysInactiveForFocusedWindow())) return;
      callback();
    });
    kh.__spec = spec;
    kh.__label = label || "";
    STATE.managedKeys.push(kh);
  }
  function bindMasterKey(key, modifiers, callback) {
    const kh = new Key(key, modifiers, callback);
    STATE.masterKeys.push(kh);
    return kh;
  }
  function clearManagedKeys() {
    for (const kh of STATE.managedKeys) {
      try {
        kh.disable();
      } catch (e) {
      }
    }
    STATE.managedKeys = [];
  }
  function closeActiveWindow() {
    const w = getActiveContextWindow();
    dlog("close", () => {
      let osFocused;
      try {
        osFocused = Window.focused();
      } catch (e) {
      }
      return `close-cmd target=${fmtWin(w)} osFocused=${fmtWin(osFocused)}`;
    });
    if (w) w.close();
  }
  function toggleNativeFullScreen() {
    let w;
    try {
      const scr = currentScreen();
      const curSpace = scr ? scr.currentSpace() : void 0;
      if (curSpace && curSpace.isFullScreen()) {
        w = Window.focused();
      }
    } catch (e) {
    }
    if (!w) w = getActiveContextWindow();
    if (w) w.setFullScreen(!w.isFullScreen());
  }
  function resetCurrentWorkspaceOrScratchpad() {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    if (ss.scratchpad.visible) {
      const sp = ss.scratchpad;
      const allSpHashes = getLeafFrames(sp.root).reduce((acc, f) => acc.concat(f.tabs), []);
      const newSpRoot = createDefaultScratchpadTree();
      sp.root = newSpRoot;
      sp.activeFrameId = newSpRoot.id;
      sp.zoomed = false;
      sp.floating = false;
      sp.box = { x: 0.14, y: 0.14, w: 0.72, h: 0.72 };
      allSpHashes.forEach((h) => {
        if (!newSpRoot.tabs.includes(h)) newSpRoot.tabs.push(h);
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      });
      normalizeFrameTabsAndScroll(newSpRoot);
      if (STATE.rulesAutoApply && STATE.workspaceRules.length > 0) {
        applyWorkspaceRulesForScratchpad(scr);
      }
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: sp.focused });
      notifyToast("Reset Scratchpad to default layout", 1.2);
      return;
    }
    const ws = getActiveWorkspace(ss);
    ws.zoomed = false;
    ws.floating = false;
    const allHashes = getLeafFrames(ws.root).reduce((acc, f) => {
      for (const h of f.tabs) {
        if (!acc.includes(h)) acc.push(h);
      }
      return acc;
    }, []);
    if (!STATE.fakeNotionWM) {
      const singleFrame = createFrameNode("F");
      singleFrame.layout = "vertical";
      ws.root = singleFrame;
      ws.activeFrameId = singleFrame.id;
      allHashes.forEach((h) => {
        if (!singleFrame.tabs.includes(h)) singleFrame.tabs.push(h);
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      });
      normalizeFrameTabsAndScroll(singleFrame);
      if (STATE.rulesAutoApply && STATE.workspaceRules.length > 0) {
        applyWorkspaceRulesForWorkspace(scr, ws);
      }
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast(`Reset ${ws.name} to hlwm single vertical frame`, 1.2);
      return;
    }
    const newWsRoot = createDefaultWorkspaceTree();
    ws.root = newWsRoot;
    const leaves = getLeafFrames(newWsRoot);
    const firstFrame = leaves[0];
    const secondFrame = leaves[1] || firstFrame;
    ws.activeFrameId = firstFrame.id;
    firstFrame.layout = "max";
    secondFrame.layout = "max";
    allHashes.forEach((h, i) => {
      const target = i % 2 === 0 ? firstFrame : secondFrame;
      if (!target.tabs.includes(h)) target.tabs.push(h);
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    });
    normalizeFrameTabsAndScroll(firstFrame);
    if (secondFrame !== firstFrame) normalizeFrameTabsAndScroll(secondFrame);
    if (STATE.rulesAutoApply && STATE.workspaceRules.length > 0) {
      applyWorkspaceRulesForWorkspace(scr, ws);
    }
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Reset ${ws.name} to default 1/2 split`, 1.2);
  }
  function registerSharedKeybindings() {
    bindNavKey(
      "escape",
      MOD,
      () => {
        if (cycleVirtualMonitorsOnScreen(1)) return;
        const scr = currentScreen();
        if (scr) focusScreen(scr.next());
      },
      "cycle_monitor next"
    );
    bindNavKey(
      "escape",
      ALTMOD,
      () => {
        if (cycleVirtualMonitorsOnScreen(-1)) return;
        const scr = currentScreen();
        if (scr) focusScreen(scr.previous());
      },
      "cycle_monitor prev"
    );
    for (let i = 1; i <= 9; i++) {
      const wsIdx = i - 1;
      bindNavKey(String(i), MOD, () => switchToWorkspace(wsIdx), `use_ws ${i}`);
    }
    bindNavKey("0", MOD, () => switchToWorkspace(9), "use_ws 10");
    bindNavKey(
      "f1",
      MOD,
      () => {
        const s = Screen.all()[0];
        if (s) focusScreen(s);
      },
      "focus_screen 1"
    );
    bindNavKey(
      "f2",
      MOD,
      () => {
        const s = Screen.all()[1];
        if (s) focusScreen(s);
      },
      "focus_screen 2"
    );
    bindNavKey(
      "f3",
      MOD,
      () => {
        const s = Screen.all()[2];
        if (s) focusScreen(s);
      },
      "focus_screen 3"
    );
    bindNavKey("`", MOD, () => cycleWorkspace(1), "cycle_ws next");
    bindNavKey("`", ALTMOD, () => cycleWorkspace(-1), "cycle_ws prev");
    bindKey("f5", MOD, () => restoreSavedLayout(false), "restore_layout");
    bindKey("f5", ALTMOD, () => saveCurrentLayout(), "save_all");
    bindKey("f6", MOD, () => restoreWindowAssignments(false), "restore_windows");
    bindKey(
      "f6",
      ALTMOD,
      () => {
        saveUserPrefs();
        notifyToast(
          `💾 Saved common prefs (META=${META_LABEL}, ${STATE.keyOverrides.length} overrides, ${STATE.windowKeybinds.length} shortcuts, gap ${CONFIG.GAP}px)`,
          1.6
        );
      },
      "save_prefs"
    );
    bindKey("f7", MOD, () => restoreAndLaunchWindowAssignments(false), "launch_windows");
    bindMetaMenuKey("f8", MOD, () => queryVirtualMonitor(), "vm_menu");
    bindKey("f8", ALTMOD, () => virtualizeOrDockCurrentWorkspace(), "virtualize");
    bindKey("f8", CTRLMOD, () => enterMonitorLayoutMode(), "monitor_layout");
    bindMetaMenuKey("f9", MOD, () => queryWorkspace(), "ws_menu");
    bindKey("f9", ALTMOD, () => resetCurrentWorkspaceOrScratchpad(), "reset_ws");
    bindKey("return", MOD, () => launchTerminal(), "terminal");
    bindMetaMenuKey("g", MOD, () => queryGoToWindow(), "goto");
    bindKey("g", ALTMOD, () => queryPullWindowToActiveFrame(), "pull");
    bindKey("g", CTRLMOD, () => querySendWindowToWorkspace(), "send_ws");
    bindMetaMenuKey("k", CTRLALTMOD, () => queryBindWindowKeybind(), "window_keybind");
    bindKey("m", MOD, () => queryShellCommand(), "shell");
    bindKey("/", MOD, openHelpHandler, "help");
    bindKey("/", ALTMOD, openCommandPanelHandler, "command_panel");
    bindKey("/", CTRLMOD, openRulesPanelHandler, "rules_panel");
    bindKey(".", ALTMOD, repeatLastExecutedAction, "repeat_last");
    bindKey(".", CTRLMOD, repeatLastNavAction, "repeat_nav");
    bindKey(
      "u",
      ALTMOD,
      () => {
        STATE.hudVisible = !STATE.hudVisible;
        saveUserPrefs();
        renderPersistentHUD();
      },
      "hud"
    );
    bindKey(
      "b",
      MOD,
      () => {
        toggleTabBarsOrHlwmTitles();
      },
      "tab_bars"
    );
    bindKey("t", MOD, () => toggleTagFocusedWindow(), "tag");
    bindKey("t", ALTMOD, () => clearAllTags(), "clear_tags");
    bindKey("n", MOD, () => attachTaggedWindowsToActiveFrame(), "attach_tags");
  }
  function registerNotionWMKeybindings() {
    for (let i = 1; i <= 9; i++) {
      const idx = i - 1;
      bindNavKey(
        String(i),
        ALTMOD,
        () => {
          const screens = Screen.all();
          if (screens[idx]) focusScreen(screens[idx]);
        },
        `focus_screen ${i}`
      );
    }
    bindNavKey("tab", MOD, () => notionCycleHorizontalOrTopLevel(1), "notion_tab next");
    bindNavKey("tab", ALTMOD, () => notionCycleHorizontalOrTopLevel(-1), "notion_tab prev");
    bindKey(
      "r",
      ALTMOD,
      () => {
        const w = getActiveContextWindow();
        if (w) w.raise();
      },
      "raise"
    );
    bindKey("space", MOD, () => toggleScratchpad(), "scratchpad");
    bindKey("space", ALTMOD, () => moveFocusedWindowToOrFromScratchpad(), "scratchpad_move");
    bindKey(
      "l",
      ALTMOD,
      () => applyLayout(currentScreen(), { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true }),
      "nudge"
    );
    bindKey(
      "c",
      ALTMOD,
      () => {
        const w = getActiveContextWindow();
        if (w && w.app()) w.app().terminate({ force: false });
      },
      "terminate"
    );
    bindKey("c", MOD, () => closeActiveWindow(), "close");
    bindKey("q", MOD, () => toggleNativeFullScreen(), "fullscreen");
    bindKey("z", MOD, () => toggleShadeFocusedWindow(), "shade");
    bindKey("s", ALTMOD, () => toggleShadeFocusedWindow(), "shade");
    bindKey("r", MOD, () => enterResizeMode(), "resize_mode");
    bindKey("h", MOD, () => toggleMaximizeFrameDirection("v"), "max_frame h");
    bindKey("v", MOD, () => toggleMaximizeFrameDirection("h"), "max_frame v");
    bindNavKey("a", MOD, () => switchTabInActiveFrame(0, false), "focus_tab 1");
    bindNavKey("s", MOD, () => switchTabInActiveFrame(1, false), "focus_tab 2");
    bindNavKey("d", MOD, () => switchTabInActiveFrame(2, false), "focus_tab 3");
    bindNavKey("f", MOD, () => switchTabInActiveFrame(3, false), "focus_tab 4");
    bindNavKey(".", MOD, () => switchTabInActiveFrame(1, true), "cycle_tab next");
    bindNavKey(",", MOD, () => switchTabInActiveFrame(-1, true), "cycle_tab prev");
    bindNavKey("]", ALTMOD, () => scrollActiveFrameTabs(1), "scroll_tabs next");
    bindNavKey("[", ALTMOD, () => scrollActiveFrameTabs(-1), "scroll_tabs prev");
    bindKey("]", MOD, () => moveTabInActiveFrame(1), "move_tab next");
    bindKey("[", MOD, () => moveTabInActiveFrame(-1), "move_tab prev");
    bindNavKey("w", MOD, () => notionCycleVerticalSubLevel(1), "notion_sub next");
    bindNavKey("w", ALTMOD, () => notionCycleVerticalSubLevel(-1), "notion_sub prev");
    bindKey("i", MOD, () => splitActiveFrame("v"), "split v");
    bindKey("i", ALTMOD, () => splitActiveFrame("h"), "split h");
    bindKey("x", MOD, () => destroyActiveFrame(), "remove");
    bindKey("x", ALTMOD, () => createRootFrame(), "create_frame");
    bindKey("b", ALTMOD, () => createRootFrame(), "create_frame");
    bindKey("n", ALTMOD, () => queryPullWindowToActiveFrame(), "pull");
    bindNavKey("o", MOD, () => jumpToNextUrgent(), "jump_urgent");
    bindKey("j", MOD, () => queryShellCommand(), "shell");
    bindKey(
      "l",
      MOD,
      () => {
        lockScreen();
      },
      "lock_screen"
    );
    bindKey("d", ALTMOD, () => toggleFloatFocusedWindow(), "float");
  }
  function registerHerbstluftWMKeybindings() {
    for (let i = 1; i <= 9; i++) {
      const wsIdx = i - 1;
      bindKey(String(i), ALTMOD, () => hlwmMoveFocusedWindowToWorkspace(wsIdx), `move_ws ${i}`);
    }
    bindKey("0", ALTMOD, () => hlwmMoveFocusedWindowToWorkspace(9), "move_ws 10");
    bindNavKey("h", MOD, () => hlwmFocusDirection("left"), "focus left");
    bindNavKey("j", MOD, () => hlwmFocusDirection("down"), "focus down");
    bindNavKey("k", MOD, () => hlwmFocusDirection("up"), "focus up");
    bindNavKey("l", MOD, () => hlwmFocusDirection("right"), "focus right");
    bindNavKey("left", MOD, () => hlwmFocusDirection("left"), "focus left");
    bindNavKey("down", MOD, () => hlwmFocusDirection("down"), "focus down");
    bindNavKey("up", MOD, () => hlwmFocusDirection("up"), "focus up");
    bindNavKey("right", MOD, () => hlwmFocusDirection("right"), "focus right");
    bindKey("h", ALTMOD, () => hlwmShiftDirection("left"), "shift left");
    bindKey("j", ALTMOD, () => hlwmShiftDirection("down"), "shift down");
    bindKey("k", ALTMOD, () => hlwmShiftDirection("up"), "shift up");
    bindKey("l", ALTMOD, () => hlwmShiftDirection("right"), "shift right");
    bindKey("left", ALTMOD, () => hlwmShiftDirection("left"), "shift left");
    bindKey("down", ALTMOD, () => hlwmShiftDirection("down"), "shift down");
    bindKey("up", ALTMOD, () => hlwmShiftDirection("up"), "shift up");
    bindKey("right", ALTMOD, () => hlwmShiftDirection("right"), "shift right");
    bindKey("h", CTRLMOD, () => hlwmResizeDirection("left"), "resize left");
    bindKey("j", CTRLMOD, () => hlwmResizeDirection("down"), "resize down");
    bindKey("k", CTRLMOD, () => hlwmResizeDirection("up"), "resize up");
    bindKey("l", CTRLMOD, () => hlwmResizeDirection("right"), "resize right");
    bindKey("left", CTRLMOD, () => hlwmResizeDirection("left"), "resize left");
    bindKey("down", CTRLMOD, () => hlwmResizeDirection("down"), "resize down");
    bindKey("up", CTRLMOD, () => hlwmResizeDirection("up"), "resize up");
    bindKey("right", CTRLMOD, () => hlwmResizeDirection("right"), "resize right");
    bindKey("u", MOD, () => splitActiveFrame("h"), "split h");
    bindKey("o", MOD, () => splitActiveFrame("v"), "split v");
    bindKey("o", ALTMOD, () => hlwmSplitExplode(), "explode");
    bindKey("space", CTRLMOD, () => hlwmSplitExplode(), "explode");
    bindKey("r", MOD, () => destroyActiveFrame(), "remove");
    bindKey("r", ALTMOD, () => enterResizeMode(), "resize_mode");
    bindKey("space", MOD, () => hlwmCycleLayout(), "cycle_layout");
    bindKey("s", MOD, () => toggleScratchpad(), "scratchpad");
    bindKey("space", ALTMOD, () => moveFocusedWindowToOrFromScratchpad(), "scratchpad_move");
    bindKey("s", ALTMOD, () => hlwmToggleWorkspaceFloating(), "workspace_float");
    bindKey("f", MOD, () => hlwmToggleWorkspaceZoom(), "zoom");
    bindKey("f", ALTMOD, () => toggleNativeFullScreen(), "fullscreen");
    bindKey("f", CTRLMOD, () => toggleFloatFocusedWindow(), "float");
    bindKey("p", MOD, () => hlwmTogglePseudotile(), "pseudotile");
    bindKey("p", ALTMOD, () => hlwmCycleFramePseudotile(), "cycle_frame_pseudotile");
    bindKey("m", ALTMOD, () => hlwmMinimizeFocusedWindow(), "minimize");
    bindKey("m", CTRLMOD, () => hlwmUnminimizeLastWindow(), "unminimize");
    bindNavKey("tab", MOD, () => hlwmCycleAllWindows(1), "cycle_all next");
    bindNavKey("tab", ALTMOD, () => hlwmCycleAllWindows(-1), "cycle_all prev");
    bindNavKey("c", MOD, () => hlwmCycle(1), "cycle next");
    bindKey("c", ALTMOD, () => closeActiveWindow(), "close");
    bindNavKey(".", MOD, () => cycleWorkspace(1), "cycle_ws next");
    bindNavKey(",", MOD, () => cycleWorkspace(-1), "cycle_ws prev");
    bindNavKey("i", MOD, () => jumpToNextUrgent(), "jump_urgent");
    bindNavKey(
      "delete",
      MOD,
      () => {
        if (cycleVirtualMonitorsOnScreen(1)) return;
        const scr = currentScreen();
        if (scr) focusScreen(scr.next());
      },
      "cycle_monitor next"
    );
    bindKey("z", MOD, () => toggleShadeFocusedWindow(), "shade");
  }
  function registerFakeNotionWMKeybindings() {
    registerNotionWMKeybindings();
    bindNavKey("left", MOD, () => hlwmFocusDirection("left"), "focus left");
    bindNavKey("down", MOD, () => hlwmFocusDirection("down"), "focus down");
    bindNavKey("up", MOD, () => hlwmFocusDirection("up"), "focus up");
    bindNavKey("right", MOD, () => hlwmFocusDirection("right"), "focus right");
    bindKey("left", ALTMOD, () => hlwmShiftDirection("left"), "shift left");
    bindKey("down", ALTMOD, () => hlwmShiftDirection("down"), "shift down");
    bindKey("up", ALTMOD, () => hlwmShiftDirection("up"), "shift up");
    bindKey("right", ALTMOD, () => hlwmShiftDirection("right"), "shift right");
    bindKey("h", CTRLMOD, () => hlwmResizeDirection("left"), "resize left");
    bindKey("j", CTRLMOD, () => hlwmResizeDirection("down"), "resize down");
    bindKey("k", CTRLMOD, () => hlwmResizeDirection("up"), "resize up");
    bindKey("l", CTRLMOD, () => hlwmResizeDirection("right"), "resize right");
    bindKey("left", CTRLMOD, () => hlwmResizeDirection("left"), "resize left");
    bindKey("down", CTRLMOD, () => hlwmResizeDirection("down"), "resize down");
    bindKey("up", CTRLMOD, () => hlwmResizeDirection("up"), "resize up");
    bindKey("right", CTRLMOD, () => hlwmResizeDirection("right"), "resize right");
    bindKey("space", CTRLMOD, () => hlwmSplitExplode(), "explode");
    bindKey("f", CTRLMOD, () => toggleFloatFocusedWindow(), "float");
    bindKey("p", MOD, () => hlwmTogglePseudotile(), "pseudotile");
    bindKey("p", ALTMOD, () => hlwmCycleFramePseudotile(), "cycle_frame_pseudotile");
    bindKey("m", ALTMOD, () => hlwmMinimizeFocusedWindow(), "minimize");
    bindKey("m", CTRLMOD, () => hlwmUnminimizeLastWindow(), "unminimize");
  }
  function toggleFakeNotionWMMode(forceState) {
    if (STATE.resizeMode) exitResizeMode();
    if (STATE.monitorLayoutMode) exitMonitorLayoutMode();
    if (STATE.helpOpen) closeHelpOverlay();
    const next = forceState !== void 0 ? forceState : !STATE.fakeNotionWM;
    STATE.fakeNotionWM = next;
    if (next) {
      for (const scr2 of Screen.all()) {
        const ss = getScreenState(scr2);
        if (!ss) continue;
        const svf = scr2.flippedVisibleFrame();
        const physBounds = getEffectivePhysicalBounds(ss, svf, scr2);
        for (const ws of ss.workspaces) {
          if (ws.floating) {
            convertFloatingContainerTabsToFrames(ws, physBounds);
          }
          for (const f of getLeafFrames(ws.root)) {
            f.layout = "max";
            for (const h of f.tabs) {
              if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
            }
          }
        }
        if (ss.scratchpad.floating) {
          convertFloatingContainerTabsToFrames(ss.scratchpad, boxToRect(svf, ss.scratchpad.box));
        }
        for (const f of getLeafFrames(ss.scratchpad.root)) {
          f.layout = "max";
        }
      }
      CONFIG.SHOW_FRAME_TAB_BARS = !STATE.desktopBg;
    }
    saveUserPrefs();
    registerModeKeybindings();
    const scr = currentScreen();
    if (scr) {
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      renderPersistentHUD(scr);
      renderFrameTabBars(scr);
    }
    notifyToast(
      next ? "fakeNotionWM ON (herbstluftwm engine + NotionWM keybindings & tabbed frames)" : "fakeNotionWM OFF (herbstluftwm keybindings restored)",
      1.9
    );
  }
  function getActionDefaultKeys(act) {
    return STATE.fakeNotionWM && act.fakeNotionKeys !== void 0 ? act.fakeNotionKeys : act.defaultKeys;
  }
  function getActiveKeysForAction(actionName, defaultKey, defaultMods) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    const add = (key, mods) => {
      const spec = canonicalKeySpec(key, mods);
      if (!seen.has(spec)) {
        seen.add(spec);
        out.push({ key, mods: [...mods] });
      }
    };
    const defSpec = canonicalKeySpec(defaultKey, defaultMods);
    let defaultRemovedOrRebound = false;
    for (const ov of STATE.keyOverrides) {
      if (ov.op === "remove" && ov.fromSpec === defSpec) {
        defaultRemovedOrRebound = true;
      } else if (ov.op === "rebind" && ov.fromSpec === defSpec && ov.toKey && ov.toMods) {
        defaultRemovedOrRebound = true;
        add(ov.toKey, ov.toMods);
      } else if (ov.op === "add" && ov.fromSpec === defSpec && ov.toKey && ov.toMods) {
        add(ov.toKey, ov.toMods);
      } else if (ov.op === "add" && ov.action === actionName && ov.toKey && ov.toMods) {
        add(ov.toKey, ov.toMods);
      }
    }
    if (!defaultRemovedOrRebound) {
      add(defaultKey, defaultMods);
    }
    return out;
  }
  var CARDINAL_DIRS = /* @__PURE__ */ new Set(["left", "down", "up", "right"]);
  function resolveDirectionArg(arg) {
    const a = (arg || "").toLowerCase();
    if (a === "h" || a === "left") return "left";
    if (a === "j" || a === "down") return "down";
    if (a === "k" || a === "up") return "up";
    if (a === "l" || a === "right") return "right";
    return CARDINAL_DIRS.has(a) ? a : null;
  }
  function resolveStepArg(arg) {
    const a = (arg || "next").toLowerCase();
    if (a === "next" || a === "+1" || a === "1" || a === "fwd") return 1;
    if (a === "prev" || a === "-1" || a === "back") return -1;
    return null;
  }
  var KEYBIND_ACTIONS = [
    {
      name: "focus",
      options: "<left|down|up|right>",
      defaultKeys: "META+H/J/K/L, Arrows",
      fakeNotionKeys: "META+Arrows",
      desc: "Focus window/frame directionally (within frame or across splits)",
      resolve: (arg) => {
        const dir = resolveDirectionArg(arg);
        return dir ? () => hlwmFocusDirection(dir) : null;
      }
    },
    {
      name: "shift",
      options: "<left|down|up|right>",
      defaultKeys: "ALTMETA+H/J/K/L, Arrows",
      fakeNotionKeys: "ALTMETA+Arrows",
      desc: "Shift focused window directionally across frames or snap float",
      resolve: (arg) => {
        const dir = resolveDirectionArg(arg);
        return dir ? () => hlwmShiftDirection(dir) : null;
      }
    },
    {
      name: "resize",
      options: "<left|down|up|right|center|reset>",
      defaultKeys: "CTRL+META+H/J/K/L, Arrows",
      desc: "Resize active split, floating window, or pseudotile directionally (or center/reset)",
      resolve: (arg) => {
        const a = (arg || "").trim().toLowerCase();
        if (a === "center" || a === "c") {
          return () => {
            if (!centerFocusedWindow()) {
              notifyToast("Focus a floating/pseudotile window, Scratchpad, or VM to center", 1.4);
            }
          };
        }
        if (a === "reset" || a === "=") {
          return () => {
            if (!resetFocusedSizeOrSplit()) {
              notifyToast("Nothing to reset (no split, floating/pseudotile window, Scratchpad, or VM)", 1.4);
            }
          };
        }
        const dir = resolveDirectionArg(arg);
        return dir ? () => hlwmResizeDirection(dir) : null;
      }
    },
    {
      name: "center",
      defaultKeys: "Resize Mode: c",
      desc: "Center focused floating/pseudotile window, Scratchpad, or VM on screen",
      resolve: () => () => {
        if (!centerFocusedWindow()) {
          notifyToast("Focus a floating/pseudotile window, Scratchpad, or VM to center", 1.4);
        }
      }
    },
    {
      name: "reset_size",
      defaultKeys: "Resize Mode: =",
      desc: "Reset focused floating/pseudotile size, nearest split to 50/50, or Scratchpad/VM box",
      resolve: () => () => {
        if (!resetFocusedSizeOrSplit()) {
          notifyToast("Nothing to reset (no split, floating/pseudotile window, Scratchpad, or VM)", 1.4);
        }
      }
    },
    {
      name: "float_move",
      options: "<left|down|up|right>",
      defaultKeys: "Resize Mode: Ctrl+HJKL/Arrows",
      desc: "Free-move (nudge) focused floating window by ~5% without snapping",
      resolve: (arg) => {
        const dir = resolveDirectionArg(arg);
        if (!dir) return null;
        return () => {
          if (!hlwmNudgeFloatingWindow(dir)) {
            notifyToast("Focus a floating window to free-move", 1.3);
          }
        };
      }
    },
    {
      name: "split",
      options: "<h|v>",
      defaultKeys: "META+U (h), META+O (v)",
      fakeNotionKeys: "META+I (v/cols), ALTMETA+I (h/rows)",
      desc: "Split active frame horizontally (bottom) or vertically (right)",
      resolve: (arg) => {
        const a = (arg || "").toLowerCase();
        const dir = a === "h" || a === "horizontal" || a === "bottom" ? "h" : a === "v" || a === "vertical" || a === "right" ? "v" : null;
        return dir ? () => splitActiveFrame(dir) : null;
      }
    },
    {
      name: "explode",
      defaultKeys: "ALTMETA+O, CTRL+META+Space",
      fakeNotionKeys: "CTRL+META+Space",
      desc: "Auto-split active frame & distribute windows across subframes",
      resolve: () => () => hlwmSplitExplode()
    },
    {
      name: "remove",
      defaultKeys: "META+R",
      fakeNotionKeys: "META+X",
      desc: "Remove active frame (merges to sibling; floats WS on last frame in fakeNotionWM)",
      resolve: () => () => destroyActiveFrame()
    },
    {
      name: "close_or_remove",
      defaultKeys: "none",
      desc: "Close focused window, or remove active frame if empty",
      resolve: () => () => hlwmCloseOrRemove()
    },
    {
      name: "close_and_remove",
      defaultKeys: "none",
      desc: "Close focused window and remove its frame if it was the last window",
      resolve: () => () => hlwmCloseAndRemove()
    },
    {
      name: "close_or_kill",
      defaultKeys: "none",
      desc: "Polite close on presses 1-2; force-kill app on 3rd press within 3s",
      resolve: () => () => hlwmCloseOrKill()
    },
    {
      name: "rotate",
      defaultKeys: "none",
      desc: "Rotate workspace (or Scratchpad) split tree 90° clockwise",
      resolve: () => () => hlwmRotateTree()
    },
    {
      name: "transpose",
      defaultKeys: "none",
      desc: "Transpose split axes (Left|Right <-> Top/Bottom) & vertical <-> horizontal frames",
      resolve: () => () => hlwmTransposeTree()
    },
    {
      name: "flip_ratio",
      options: "<stay|jump>",
      defaultKeys: "none",
      desc: 'Invert active split ratio (67/33 <-> 33/67); pass "jump" to also focus sibling pane',
      resolve: (arg) => {
        const a = (arg || "stay").toLowerCase();
        if (a === "stay" || a === "") return () => hlwmFlipRatio(false);
        if (a === "jump" || a === "focus" || a === "sibling") return () => hlwmFlipRatio(true);
        return null;
      }
    },
    {
      name: "swap_sides",
      options: "<stay|jump>",
      defaultKeys: "none",
      desc: 'Swap sides of active split keeping ratio; pass "jump" to also focus sibling pane',
      resolve: (arg) => {
        const a = (arg || "stay").toLowerCase();
        if (a === "stay" || a === "") return () => hlwmSwapSides(false);
        if (a === "jump" || a === "focus" || a === "sibling") return () => hlwmSwapSides(true);
        return null;
      }
    },
    {
      name: "mirror",
      options: "<h|v|both>",
      defaultKeys: "none",
      desc: "Flip workspace split tree horizontally (h), vertically (v), or both (180°)",
      resolve: (arg) => {
        const a = (arg || "h").toLowerCase();
        if (a === "h" || a === "horizontal") return () => hlwmMirrorTree("h");
        if (a === "v" || a === "vertical") return () => hlwmMirrorTree("v");
        if (a === "both" || a === "hv" || a === "vh") return () => hlwmMirrorTree("both");
        return null;
      }
    },
    {
      name: "set_layout",
      options: "<vertical|horizontal|max|grid>",
      defaultKeys: "none",
      desc: "Set active frame layout algorithm directly without cycling",
      resolve: (arg) => {
        const a = (arg || "").toLowerCase();
        if (a === "v" || a === "vertical") return () => hlwmSetLayout("vertical");
        if (a === "h" || a === "horizontal") return () => hlwmSetLayout("horizontal");
        if (a === "m" || a === "max") return () => hlwmSetLayout("max");
        if (a === "g" || a === "grid") return () => hlwmSetLayout("grid");
        return null;
      }
    },
    {
      name: "split_focus",
      options: "<left|right|top|bottom>",
      defaultKeys: "none",
      desc: "4-way split active frame and immediately focus & arm the new empty frame",
      resolve: (arg) => {
        const a = (arg || "").toLowerCase();
        if (a === "left" || a === "l") return () => hlwmSplitAndFocus("left");
        if (a === "right" || a === "r") return () => hlwmSplitAndFocus("right");
        if (a === "top" || a === "up" || a === "u") return () => hlwmSplitAndFocus("top");
        if (a === "bottom" || a === "down" || a === "d") return () => hlwmSplitAndFocus("bottom");
        return null;
      }
    },
    {
      name: "focus_edge",
      options: "<left|down|up|right>",
      defaultKeys: "none",
      desc: "Jump focus directly to the outermost frame on that edge of the workspace",
      resolve: (arg) => {
        const dir = resolveDirectionArg(arg);
        return dir ? () => hlwmFocusEdge(dir) : null;
      }
    },
    {
      name: "shift_edge",
      options: "<left|down|up|right>",
      defaultKeys: "none",
      desc: "Shift focused window directly to the outermost frame on that edge",
      resolve: (arg) => {
        const dir = resolveDirectionArg(arg);
        return dir ? () => hlwmShiftEdge(dir) : null;
      }
    },
    {
      name: "root_ratio",
      options: "<cycle|50|67|33|10..90>",
      defaultKeys: "none",
      desc: "Cycle workspace root split ratio (50/67/33) or set exact percentage",
      resolve: (arg) => {
        const a = (arg || "cycle").toLowerCase();
        if (a === "cycle" || a === "") return () => hlwmSetRootRatio("cycle");
        const n = parseInt(a, 10);
        return !isNaN(n) && n >= 10 && n <= 90 ? () => hlwmSetRootRatio(n) : null;
      }
    },
    {
      name: "layout_preset",
      options: "<full|half|third|middle|3col>",
      defaultKeys: "none",
      desc: "Apply named split template (full, 50/50, 25/75, 20/60/20, 33/34/33)",
      resolve: (arg) => {
        const a = (arg || "").toLowerCase();
        if (a === "full" || a === "half" || a === "third" || a === "middle" || a === "3col") {
          return () => hlwmApplyLayoutPreset(a);
        }
        return null;
      }
    },
    {
      name: "fast_strip",
      options: "<top|bottom>",
      defaultKeys: "none",
      desc: "Wrap workspace tree under a new root split with a 22% full-width top/bottom strip",
      resolve: (arg) => {
        const a = (arg || "bottom").toLowerCase();
        if (a === "top" || a === "up") return () => hlwmFastStrip("top");
        if (a === "bottom" || a === "down") return () => hlwmFastStrip("bottom");
        return null;
      }
    },
    {
      name: "gap",
      options: "<toggle|+|-|0..40>",
      defaultKeys: "none",
      desc: "Toggle gap (gap <-> 0), adjust +/-2px, or set exact pixel gap (0..40)",
      resolve: (arg) => {
        const a = (arg || "toggle").toLowerCase();
        if (a === "toggle" || a === "") return () => hlwmAdjustGap("toggle");
        if (a === "+" || a === "inc") return () => hlwmAdjustGap("+");
        if (a === "-" || a === "dec") return () => hlwmAdjustGap("-");
        const n = parseInt(a, 10);
        return !isNaN(n) && n >= 0 && n <= 40 ? () => hlwmAdjustGap(n) : null;
      }
    },
    {
      name: "pad",
      options: "<all|v h|t r b l [barT [barB]]|edge [+/-]px|focus|clear>",
      defaultKeys: "none",
      desc: "Set monitor edge & WS bar top/bottom padding (e.g. pad 18 0 0 0 18 0, pad 0 0 0 0 0 18, pad bar_top 18, pad clear)",
      resolve: (arg) => {
        const a = (arg || "").trim();
        if (!a) return () => hlwmSetMonitorPadding("clear");
        return () => {
          if (!hlwmSetMonitorPadding(a)) {
            notifyToast(`Invalid pad args: ${a}`, 1.6);
          }
        };
      }
    },
    {
      name: "create_frame",
      defaultKeys: "none",
      fakeNotionKeys: "ALTMETA+X, ALTMETA+B",
      desc: "Stop workspace floating and enable tiling with a single root frame",
      resolve: () => () => createRootFrame()
    },
    {
      name: "cycle_layout",
      defaultKeys: "META+Space",
      fakeNotionKeys: "none",
      desc: "Cycle frame layout algorithm (vertical -> horizontal -> max -> grid)",
      resolve: () => () => hlwmCycleLayout()
    },
    {
      name: "resize_mode",
      defaultKeys: "ALTMETA+R",
      fakeNotionKeys: "META+R",
      desc: "Enter interactive Resize Mode (HJKL/Arrows, = 50/50, c center, Esc exit)",
      resolve: () => () => enterResizeMode()
    },
    {
      name: "zoom",
      defaultKeys: "META+F",
      fakeNotionKeys: "none",
      desc: "Toggle tmux-style Workspace / Scratchpad Zoom (non-destructive)",
      resolve: () => () => hlwmToggleWorkspaceZoom()
    },
    {
      name: "fullscreen",
      defaultKeys: "ALTMETA+F",
      fakeNotionKeys: "META+Q",
      desc: "Toggle native macOS full-screen Space on focused window",
      resolve: () => () => toggleNativeFullScreen()
    },
    {
      name: "float",
      defaultKeys: "CTRL+META+F",
      fakeNotionKeys: "ALTMETA+D, CTRL+META+F",
      desc: "Toggle client window floating ↔ tiled (detaches from floating group first)",
      resolve: () => () => toggleFloatFocusedWindow()
    },
    {
      name: "workspace_float",
      defaultKeys: "ALTMETA+S",
      fakeNotionKeys: "none",
      desc: "Toggle workspace/tag floating mode (independent floating layout)",
      resolve: () => () => hlwmToggleWorkspaceFloating()
    },
    {
      name: "floating_focused",
      defaultKeys: "none",
      desc: "Toggle focus between floating layer and tiled layer in current workspace",
      resolve: () => () => hlwmToggleFloatingFocused()
    },
    {
      name: "expose",
      defaultKeys: "none",
      desc: "Toggle Grid Exposé (collapse all WS windows into grid, pick one, restore tree)",
      resolve: () => () => hlwmToggleExpose()
    },
    {
      name: "zen",
      defaultKeys: "none",
      desc: "Toggle Focus/Zen mode (hides HUD, tab bars & sets gap=0; restores on exit)",
      resolve: () => () => hlwmToggleZenMode()
    },
    {
      name: "dualhead",
      defaultKeys: "none",
      desc: "Toggle 50/50 side-by-side Virtual Dual-Head (Physical | DualHead VM)",
      resolve: () => () => toggleVirtualDualHead()
    },
    {
      name: "floatmon",
      defaultKeys: "none",
      desc: "Toggle sticky global floating layer (pinned full-screen FloatMon VM)",
      resolve: () => () => toggleFloatMon()
    },
    {
      name: "vm_preset",
      options: "<cycle|1|2|3>",
      defaultKeys: "none",
      desc: "Cycle ultrawide VM layouts (1: 100%, 2: 25|75, 3: 24|52|24)",
      resolve: (arg) => {
        const a = (arg || "cycle").toLowerCase();
        if (a === "cycle" || a === "") return () => applyVmLayoutPreset("cycle");
        if (a === "1") return () => applyVmLayoutPreset(1);
        if (a === "2") return () => applyVmLayoutPreset(2);
        if (a === "3") return () => applyVmLayoutPreset(3);
        return null;
      }
    },
    {
      name: "shift_to_monitor",
      options: "<next|prev|0..N>",
      defaultKeys: "none",
      desc: "Move focused window directly to another Virtual Monitor or display",
      resolve: (arg) => {
        const a = (arg || "next").toLowerCase();
        if (a === "next" || a === "+1") return () => shiftWindowToMonitor("next");
        if (a === "prev" || a === "-1") return () => shiftWindowToMonitor("prev");
        if (a === "physical" || a === "phys") return () => shiftWindowToMonitor(0);
        const n = parseInt(a, 10);
        return !isNaN(n) && n >= 0 ? () => shiftWindowToMonitor(n) : null;
      }
    },
    {
      name: "move_ws_follow",
      options: "<next|prev|1..20>",
      defaultKeys: "none",
      desc: "Move focused window to adjacent WS (skipping VM-visible) or WS N and follow it",
      resolve: (arg) => {
        const a = (arg || "next").toLowerCase();
        if (a === "next" || a === "+1") return () => hlwmMoveWindowToWorkspaceAndFollow("next");
        if (a === "prev" || a === "-1") return () => hlwmMoveWindowToWorkspaceAndFollow("prev");
        const n = parseInt(a, 10);
        return !isNaN(n) && n >= 1 && n <= 20 ? () => hlwmMoveWindowToWorkspaceAndFollow(n - 1) : null;
      }
    },
    {
      name: "merge_tag",
      options: "<src> [dst]",
      defaultKeys: "none",
      desc: "Move all windows from workspace <src> (1..20) into [dst] (default: active WS)",
      resolve: (arg) => {
        const parts = (arg || "").trim().split(/\s+/).filter(Boolean);
        if (parts.length === 0) return null;
        const src = parseInt(parts[0], 10);
        if (isNaN(src) || src < 1 || src > 20) return null;
        if (parts.length >= 2) {
          const dst = parseInt(parts[1], 10);
          if (isNaN(dst) || dst < 1 || dst > 20) return null;
          return () => hlwmMergeWorkspace(src - 1, dst - 1);
        }
        return () => hlwmMergeWorkspace(src - 1);
      }
    },
    {
      name: "pseudotile",
      defaultKeys: "META+P",
      desc: "Toggle pseudotile (individual size inside tiled/floating frame)",
      resolve: () => () => hlwmTogglePseudotile()
    },
    {
      name: "cycle_frame_pseudotile",
      defaultKeys: "ALTMETA+P",
      desc: "Cycle frame pseudotile (on -> off -> toggle/invert original)",
      resolve: () => () => hlwmCycleFramePseudotile()
    },
    {
      name: "shade",
      defaultKeys: "META+Z",
      fakeNotionKeys: "META+Z, ALTMETA+S",
      desc: "Toggle window roll-up shade to titlebar height",
      resolve: () => () => toggleShadeFocusedWindow()
    },
    {
      name: "minimize",
      defaultKeys: "ALTMETA+M",
      desc: "Minimize focused window (LIFO stack, reclaims tile space)",
      resolve: () => () => hlwmMinimizeFocusedWindow()
    },
    {
      name: "unminimize",
      defaultKeys: "CTRL+META+M",
      desc: "Restore most recently minimized window in current workspace (LIFO)",
      resolve: () => () => hlwmUnminimizeLastWindow()
    },
    {
      name: "unminimize_fifo",
      defaultKeys: "none",
      desc: "Restore longest-minimized (oldest) window in current workspace (FIFO)",
      resolve: () => () => hlwmUnminimizeFifo()
    },
    {
      name: "close",
      defaultKeys: "ALTMETA+C",
      fakeNotionKeys: "META+C",
      desc: "Close focused window",
      resolve: () => () => closeActiveWindow()
    },
    {
      name: "terminate",
      defaultKeys: "none",
      fakeNotionKeys: "ALTMETA+C",
      desc: "Terminate application owning focused window",
      resolve: () => () => {
        const w = getActiveContextWindow();
        if (w && w.app()) w.app().terminate({ force: false });
      }
    },
    {
      name: "cycle_all",
      options: "<next|prev>",
      defaultKeys: "META+Tab (next), ALTMETA+Tab (prev)",
      fakeNotionKeys: "none",
      desc: "Cycle focus across all windows in current workspace",
      resolve: (arg) => {
        const step = resolveStepArg(arg);
        return step ? () => hlwmCycleAllWindows(step) : null;
      }
    },
    {
      name: "cycle_tab",
      options: "<next|prev>",
      defaultKeys: "none",
      fakeNotionKeys: "META+. (next), META+, (prev)",
      desc: "Cycle next / previous tab within active frame",
      resolve: (arg) => {
        const step = resolveStepArg(arg);
        return step ? () => switchTabInActiveFrame(step, true) : null;
      }
    },
    {
      name: "cycle_frame",
      options: "<next|prev>",
      defaultKeys: "none",
      desc: "Cycle focus across split frames in traversal order (wraps, frames only)",
      resolve: (arg) => {
        const step = resolveStepArg(arg);
        return step ? () => cycleFrameFocus(step) : null;
      }
    },
    {
      name: "cycle",
      options: "<next|prev>",
      defaultKeys: "META+C (next)",
      desc: "Cycle within current layer: frame selection when tiled, float list when floating (wraps)",
      resolve: (arg) => {
        const step = resolveStepArg(arg);
        return step ? () => hlwmCycle(step) : null;
      }
    },
    {
      name: "notion_tab",
      options: "<next|prev>",
      defaultKeys: "none",
      fakeNotionKeys: "META+Tab (right/top-level), ALTMETA+Tab (left/top-level)",
      desc: "NotionWM right/left or top-level (floating) focus navigation",
      resolve: (arg) => {
        const step = resolveStepArg(arg);
        return step ? () => notionCycleHorizontalOrTopLevel(step) : null;
      }
    },
    {
      name: "notion_sub",
      options: "<next|prev>",
      defaultKeys: "none",
      fakeNotionKeys: "META+W (down), ALTMETA+W (up)",
      desc: "NotionWM down/up sub-level frame navigation within tiling",
      resolve: (arg) => {
        const step = resolveStepArg(arg);
        return step ? () => notionCycleVerticalSubLevel(step) : null;
      }
    },
    {
      name: "jump_urgent",
      defaultKeys: "META+I",
      fakeNotionKeys: "META+O",
      desc: "Jump to next urgent/demanding window (background activate, spawn, or title change)",
      resolve: () => () => jumpToNextUrgent()
    },
    {
      name: "tag",
      defaultKeys: "META+T",
      desc: "Toggle tag on focused window for batch attach",
      resolve: () => () => toggleTagFocusedWindow()
    },
    {
      name: "clear_tags",
      defaultKeys: "ALTMETA+T",
      desc: "Clear all tagged windows",
      resolve: () => () => clearAllTags()
    },
    {
      name: "attach_tags",
      defaultKeys: "META+N",
      desc: "Attach all tagged windows into active frame",
      resolve: () => () => attachTaggedWindowsToActiveFrame()
    },
    {
      name: "scratchpad",
      defaultKeys: "META+S",
      fakeNotionKeys: "META+Space",
      desc: "Toggle split-capable Scratchpad overlay",
      resolve: () => () => toggleScratchpad()
    },
    {
      name: "scratchpad_move",
      defaultKeys: "ALTMETA+Space",
      desc: "Move focused window into or out of Scratchpad",
      resolve: () => () => moveFocusedWindowToOrFromScratchpad()
    },
    {
      name: "use_ws",
      options: "<1..20>",
      defaultKeys: "META+1..9, 0",
      desc: "Switch to workspace N (repeat alternates if previous WS is 11+)",
      resolve: (arg) => {
        const n = parseInt(arg || "", 10);
        return !isNaN(n) && n >= 1 && n <= 20 ? () => switchToWorkspace(n - 1) : null;
      }
    },
    {
      name: "move_ws",
      options: "<1..20>",
      defaultKeys: "ALTMETA+1..9, 0",
      fakeNotionKeys: "none",
      desc: "Move focused window to workspace N",
      resolve: (arg) => {
        const n = parseInt(arg || "", 10);
        return !isNaN(n) && n >= 1 && n <= 20 ? () => hlwmMoveFocusedWindowToWorkspace(n - 1) : null;
      }
    },
    {
      name: "cycle_ws",
      options: "<next|prev>",
      defaultKeys: "META+`/. (next), ALTMETA+`/META+, (prev)",
      fakeNotionKeys: "META+` (next), ALTMETA+` (prev)",
      desc: "Cycle next / previous non-empty workspace & native full-screen Spaces",
      resolve: (arg) => {
        const step = resolveStepArg(arg);
        return step ? () => cycleWorkspace(step) : null;
      }
    },
    {
      name: "cycle_monitor",
      options: "<next|prev>",
      defaultKeys: "META+Esc/Delete (next), ALTMETA+Esc (prev)",
      fakeNotionKeys: "META+Esc (next), ALTMETA+Esc (prev)",
      desc: "Focus next / previous monitor (Virtual Monitor or physical display)",
      resolve: (arg) => {
        const step = resolveStepArg(arg);
        return step ? () => {
          if (cycleVirtualMonitorsOnScreen(step)) return;
          const scr = currentScreen();
          if (scr) focusScreen(step > 0 ? scr.next() : scr.previous());
        } : null;
      }
    },
    {
      name: "focus_screen",
      options: "<1|2|3>",
      defaultKeys: "META+F1/F2/F3",
      fakeNotionKeys: "META+F1/F2/F3, ALTMETA+1..9",
      desc: "Focus physical display 1, 2, or 3 directly",
      resolve: (arg) => {
        const n = parseInt(arg || "", 10);
        return !isNaN(n) && n >= 1 && n <= 6 ? () => {
          const s = Screen.all()[n - 1];
          if (s) focusScreen(s);
        } : null;
      }
    },
    {
      name: "vm_menu",
      defaultKeys: "META+F8",
      desc: "Open Virtual Monitor Menu (cr, size, pos, pin, bind, keybind, hide/show)",
      resolve: () => () => queryVirtualMonitor()
    },
    {
      name: "virtualize",
      defaultKeys: "ALTMETA+F8",
      desc: "Virtualize current workspace into a VM (or dock focused VM to Physical)",
      resolve: () => () => virtualizeOrDockCurrentWorkspace()
    },
    {
      name: "monitor_layout",
      defaultKeys: "CTRL+META+F8",
      desc: "Open HUD Monitor Layout Designer (split/swap/resize/pin/pad/gap)",
      resolve: () => () => enterMonitorLayoutMode()
    },
    {
      name: "ws_menu",
      defaultKeys: "META+F9",
      desc: "Open Workspace Menu (switch, rename, cr/rm 11+, restore)",
      resolve: () => () => queryWorkspace()
    },
    {
      name: "reset_ws",
      defaultKeys: "ALTMETA+F9",
      desc: "Reset current workspace (or Scratchpad when visible) to default layout",
      resolve: () => () => resetCurrentWorkspaceOrScratchpad()
    },
    {
      name: "goto",
      defaultKeys: "META+G",
      desc: "Go to window prompt (Enter: last in WS, Tab: other WS, G: any last)",
      resolve: () => () => queryGoToWindow()
    },
    {
      name: "pull",
      defaultKeys: "ALTMETA+G",
      fakeNotionKeys: "ALTMETA+G, ALTMETA+N",
      desc: "Pull a window from another workspace into the active frame",
      resolve: () => () => queryPullWindowToActiveFrame()
    },
    {
      name: "send_ws",
      defaultKeys: "CTRL+META+G",
      desc: "Send focused window to workspace (by #, name, or VM name)",
      resolve: () => () => querySendWindowToWorkspace()
    },
    {
      name: "window_keybind",
      defaultKeys: "CTRL+ALTMETA+K",
      desc: "Bind persistent vim shortcut to focus/cycle app or window class",
      resolve: () => () => queryBindWindowKeybind()
    },
    {
      name: "shell",
      defaultKeys: "META+M",
      fakeNotionKeys: "META+J, META+M",
      desc: "Run shell command prompt",
      resolve: () => () => queryShellCommand()
    },
    {
      name: "spawn",
      options: "<cmd>",
      defaultKeys: "none",
      desc: "Run an arbitrary shell command or launcher directly (e.g. kb a-m spawn kickoff)",
      resolve: (arg) => {
        const cmd = (arg || "").trim();
        if (!cmd) return null;
        return () => {
          try {
            runShell(cmd);
          } catch (e) {
            notifyToast(`spawn failed: ${cmd}`, 1.6);
          }
        };
      }
    },
    {
      name: "terminal",
      defaultKeys: "META+Return",
      desc: "Launch / focus terminal emulator",
      resolve: () => () => launchTerminal()
    },
    {
      name: "help",
      defaultKeys: "META+/",
      desc: "Open searchable Help Overlay (dynamically lists configured keys)",
      resolve: () => openHelpHandler
    },
    {
      name: "command_panel",
      defaultKeys: "ALTMETA+/",
      desc: "Open Command Panel (commands, WM actions, history ↑/↓, Tab completion)",
      resolve: () => openCommandPanelHandler
    },
    {
      name: "rules_panel",
      defaultKeys: "CTRL+META+/",
      desc: "Open Window Rules & Current App Info panel (rule/unrule/apply/unapply/autoapply)",
      resolve: () => openRulesPanelHandler
    },
    {
      name: "rule",
      options: "<match> <attrs...>",
      defaultKeys: "none",
      desc: "Add/update window rule (e.g. rule class/title tag=2 floating=on pseudotile=on pin=on)",
      resolve: (arg) => {
        const a = (arg || "").trim();
        if (!a) return null;
        return () => {
          const res = executeRuleCommand(a);
          notifyToast(res.ok ? `⚙ ${res.message}` : `⚠ ${res.message}`, 1.8);
        };
      }
    },
    {
      name: "unrule",
      options: "<#|match> [attrs|clear]",
      defaultKeys: "none",
      desc: "Remove specific rule attribute(s) (e.g. unrule class/title pin) or clear rule(s)",
      resolve: (arg) => {
        const a = (arg || "").trim();
        if (!a) return null;
        return () => {
          const res = executeUnruleCommand(a);
          notifyToast(res.ok ? `⚙ ${res.message}` : `⚠ ${res.message}`, 1.8);
        };
      }
    },
    {
      name: "apply",
      options: "[#|match]",
      defaultKeys: "none",
      desc: "Apply all (or selected) window rules to currently open windows",
      resolve: (arg) => () => {
        const res = applyRulesToOpenWindows(arg);
        notifyToast(res.ok ? `⚙ ${res.message}` : `⚠ ${res.message}`, 1.8);
      }
    },
    {
      name: "unapply",
      options: "[#|match]",
      defaultKeys: "none",
      desc: "Revert applied window rules on open windows (restore pre-rule state)",
      resolve: (arg) => () => {
        const res = unapplyRulesFromOpenWindows(arg);
        notifyToast(res.ok ? `⚙ ${res.message}` : `⚠ ${res.message}`, 1.8);
      }
    },
    {
      name: "autoapply",
      options: "<on|off|toggle>",
      defaultKeys: "none",
      desc: "Toggle or set automatic rule application on newly opened windows",
      resolve: (arg) => {
        const a = (arg || "toggle").trim().toLowerCase();
        if (a !== "on" && a !== "off" && a !== "toggle" && a !== "") return null;
        return () => {
          const res = setRulesAutoApply(a || "toggle");
          notifyToast(res.ok ? `⚙ ${res.message}` : `⚠ ${res.message}`, 1.8);
        };
      }
    },
    {
      name: "exec_on_tag",
      options: "<ws|sp> <app_or_cmd>",
      defaultKeys: "none",
      desc: "One-shot spawn an app or shell command directly onto target workspace <ws> or Scratchpad (sp)",
      resolve: (arg) => {
        const a = (arg || "").trim();
        if (!a || !/\s/.test(a)) return null;
        return () => {
          const res = execOnTagCommand(a);
          notifyToast(res.ok ? res.message : res.message, 1.6);
        };
      }
    },
    {
      name: "hud",
      defaultKeys: "ALTMETA+U",
      desc: "Toggle persistent corner Desktop Splits HUD",
      resolve: () => () => {
        STATE.hudVisible = !STATE.hudVisible;
        saveUserPrefs();
        renderPersistentHUD();
      }
    },
    {
      name: "demand_auto_jump",
      options: "<none|all|activate|spawn|title|+flag|-flag>",
      defaultKeys: "none",
      desc: "Auto-jump immediately to demanding windows for selected trigger flags (default: activate)",
      resolve: (arg) => {
        const raw = (arg || "").trim().toLowerCase();
        if (!raw) {
          return () => {
            const active = Array.from(STATE.demandAutoJump);
            notifyToast(
              `Demand Auto Jump: ${active.length > 0 ? active.join(", ") : "none"}`,
              1.4
            );
          };
        }
        const tokens = raw.split(/[\s,]+/).filter(Boolean);
        if (tokens.length === 0) return null;
        const validReasons = ["activate", "spawn", "title"];
        const isReason = (s) => s === "activate" || s === "spawn" || s === "title";
        const hasDelta = tokens.some((t) => t.startsWith("+") || t.startsWith("-"));
        if (!hasDelta) {
          if (tokens.length === 1 && (tokens[0] === "none" || tokens[0] === "off")) {
            return () => {
              STATE.demandAutoJump.clear();
              saveUserPrefs();
              notifyToast("Demand Auto Jump: none", 1.2);
            };
          }
          const parsed = /* @__PURE__ */ new Set();
          for (const t of tokens) {
            if (t === "all") {
              for (const r of validReasons) parsed.add(r);
            } else if (isReason(t)) {
              parsed.add(t);
            } else {
              return null;
            }
          }
          return () => {
            STATE.demandAutoJump = new Set(parsed);
            saveUserPrefs();
            const active = Array.from(STATE.demandAutoJump);
            notifyToast(
              `Demand Auto Jump: ${active.length > 0 ? active.join(", ") : "none"}`,
              1.3
            );
          };
        }
        for (const t of tokens) {
          const body = t.startsWith("+") || t.startsWith("-") ? t.slice(1) : t;
          if (body !== "all" && !isReason(body)) return null;
        }
        return () => {
          const next = new Set(STATE.demandAutoJump);
          for (const t of tokens) {
            if (t.startsWith("-")) {
              const body = t.slice(1);
              if (body === "all") next.clear();
              else if (isReason(body)) next.delete(body);
            } else {
              const body = t.startsWith("+") ? t.slice(1) : t;
              if (body === "all") {
                for (const r of validReasons) next.add(r);
              } else if (isReason(body)) {
                next.add(body);
              }
            }
          }
          STATE.demandAutoJump = next;
          saveUserPrefs();
          const active = Array.from(STATE.demandAutoJump);
          notifyToast(
            `Demand Auto Jump: ${active.length > 0 ? active.join(", ") : "none"}`,
            1.3
          );
        };
      }
    },
    {
      name: "desktop_bg",
      options: "<toggle|on|off>",
      defaultKeys: "none",
      desc: "Toggle live herbstluftwm desktop background, top bar & live HUD publishing",
      resolve: (arg) => {
        const a = (arg || "toggle").trim().toLowerCase();
        if (a !== "toggle" && a !== "on" && a !== "off" && a !== "") return null;
        return () => {
          STATE.desktopBg = a === "on" ? true : a === "off" ? false : !STATE.desktopBg;
          if (!STATE.headerTypeExplicit) {
            STATE.headerType = STATE.desktopBg ? "top_bar_active" : "hud_bar";
          }
          if (STATE.fakeNotionWM) {
            CONFIG.SHOW_FRAME_TAB_BARS = !STATE.desktopBg;
          }
          saveUserPrefs();
          syncMacDesktopBgDaemon(STATE.desktopBg);
          const scr = currentScreen();
          if (scr) {
            applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
          } else {
            renderPersistentHUD(scr);
            renderFrameTabBars(scr);
          }
          notifyToast(`Desktop BG: ${STATE.desktopBg ? "ON" : "OFF"} (header: ${STATE.headerType})`, 1.1);
        };
      }
    },
    {
      name: "header_type",
      options: "<top_bar_active[_msplit]|top_bar_floating_above[_msplit]|top_bar_floating_below[_msplit]|top_bar_overwrite[_msplit]|msplit|ws_bar|hud_bar|auto>",
      defaultKeys: "none",
      desc: "Tab header placement (append _msplit or pass msplit for per-frame headers on splits below top)",
      resolve: (arg) => {
        const tokens = (arg || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
        const normalizeSingle = (t) => t === "top_bar" ? "top_bar_active" : t === "top_bar_floating" ? "top_bar_floating_above" : t;
        let a = "";
        if (tokens.length === 1) {
          a = normalizeSingle(tokens[0]);
        } else if (tokens.length === 2 && tokens[1] === "msplit") {
          const base = normalizeSingle(tokens[0]);
          if (base === "top_bar_active" || base === "top_bar_floating_above" || base === "top_bar_floating_below" || base === "top_bar_overwrite") {
            a = `${base}_msplit`;
          } else {
            return null;
          }
        } else if (tokens.length > 1) {
          return null;
        }
        const validTypes = [
          "top_bar_active",
          "top_bar_active_msplit",
          "top_bar_floating_above",
          "top_bar_floating_above_msplit",
          "top_bar_floating_below",
          "top_bar_floating_below_msplit",
          "top_bar_overwrite",
          "top_bar_overwrite_msplit",
          "ws_bar",
          "hud_bar"
        ];
        if (a !== "" && a !== "auto" && a !== "msplit" && !validTypes.includes(a)) {
          return null;
        }
        return () => {
          if (a === "auto") {
            STATE.headerTypeExplicit = false;
            STATE.headerType = STATE.desktopBg ? "top_bar_active" : "hud_bar";
          } else if (a === "msplit") {
            STATE.headerTypeExplicit = true;
            const cur = STATE.headerType;
            if (cur.endsWith("_msplit")) {
              STATE.headerType = cur.slice(0, -"_msplit".length);
            } else if (cur === "top_bar_active" || cur === "top_bar_floating_above" || cur === "top_bar_floating_below" || cur === "top_bar_overwrite") {
              STATE.headerType = `${cur}_msplit`;
            } else {
              STATE.headerType = "top_bar_overwrite_msplit";
            }
          } else if (validTypes.includes(a)) {
            STATE.headerTypeExplicit = true;
            STATE.headerType = a;
          }
          saveUserPrefs();
          const scr = currentScreen();
          if (scr) {
            applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: false, focusActive: false });
            renderPersistentHUD(scr);
            renderFrameTabBars(scr);
          } else {
            renderPersistentHUD();
            renderFrameTabBars();
          }
          notifyToast(
            `Header type: ${STATE.headerType}${STATE.headerTypeExplicit ? "" : " (auto)"}`,
            1.1
          );
        };
      }
    },
    {
      name: "header_pad",
      options: "<top [bottom]|top [+/-]px|bottom [+/-]px|clear>",
      defaultKeys: "none",
      desc: "Set fakeNotionWM tab header / top header strip top & bottom padding (0..200px, e.g. header_pad 18, header_pad 18 4, header_pad clear)",
      resolve: (arg) => {
        const a = (arg || "").trim();
        return () => {
          if (!fnwmSetHeaderPadding(a)) {
            notifyToast(`Invalid header_pad args: ${a}`, 1.6);
          }
        };
      }
    },
    {
      name: "title_when",
      options: "<always|multiple_tabs|one_tab|never|toggle>",
      defaultKeys: "none",
      desc: "When to show herbstluftwm window title/tab bars on desktop_bg (default: always)",
      resolve: (arg) => {
        const raw = (arg || "").trim().toLowerCase();
        const map = {
          always: "always",
          on: "always",
          multiple_tabs: "multiple_tabs",
          multiple: "multiple_tabs",
          multi: "multiple_tabs",
          one_tab: "one_tab",
          one: "one_tab",
          max: "one_tab",
          never: "never",
          off: "never",
          none: "never"
        };
        if (raw !== "" && raw !== "toggle" && raw !== "cycle" && !map[raw]) {
          return null;
        }
        return () => {
          if (raw === "toggle" || raw === "cycle") {
            if (STATE.titleWhen !== "never") {
              lastNonNeverTitleWhen = STATE.titleWhen;
              STATE.titleWhen = "never";
            } else {
              STATE.titleWhen = lastNonNeverTitleWhen || "always";
            }
          } else if (map[raw]) {
            STATE.titleWhen = map[raw];
            if (STATE.titleWhen !== "never") {
              lastNonNeverTitleWhen = STATE.titleWhen;
            }
          }
          saveUserPrefs();
          const scr = currentScreen();
          if (scr) {
            applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
            renderPersistentHUD(scr);
            renderFrameTabBars(scr);
          } else {
            renderPersistentHUD();
            renderFrameTabBars();
          }
          notifyToast(`Title bars: ${STATE.titleWhen}`, 1.1);
        };
      }
    },
    {
      name: "float_placement",
      options: "<client|cascade|toggle>",
      defaultKeys: "none",
      desc: "Floating layer geometry mode: client (keep client-requested size/position, default) or cascade (62-72% cascaded)",
      resolve: (arg) => {
        const raw = (arg || "").trim().toLowerCase();
        const map = {
          client: "client",
          none: "client",
          keep: "client",
          off: "client",
          cascade: "cascade",
          auto: "cascade",
          on: "cascade"
        };
        if (raw !== "" && raw !== "toggle" && raw !== "cycle" && !map[raw]) {
          return null;
        }
        return () => {
          if (raw === "" || raw === "toggle" || raw === "cycle") {
            STATE.floatPlacement = STATE.floatPlacement === "client" ? "cascade" : "client";
          } else {
            STATE.floatPlacement = map[raw];
          }
          saveUserPrefs();
          renderPersistentHUD();
          notifyToast(
            `Float placement: ${STATE.floatPlacement === "client" ? "client (keep size/pos)" : "cascade"}`,
            1.2
          );
        };
      }
    },
    {
      name: "wallpaper",
      options: "<on|off|toggle>",
      defaultKeys: "none",
      desc: "Show OS desktop wallpaper behind desktop_bg frames/bars (transparent backdrop; bars/headers unchanged)",
      resolve: (arg) => {
        const raw = (arg || "").trim().toLowerCase();
        if (raw !== "" && raw !== "toggle" && raw !== "on" && raw !== "off" && raw !== "true" && raw !== "false") {
          return null;
        }
        return () => {
          if (raw === "" || raw === "toggle") {
            STATE.bgWallpaper = !STATE.bgWallpaper;
          } else {
            STATE.bgWallpaper = raw === "on" || raw === "true";
          }
          saveUserPrefs();
          renderPersistentHUD();
          notifyToast(`Desktop wallpaper: ${STATE.bgWallpaper ? "ON (transparent backdrop)" : "OFF (solid theme backdrop)"}`, 1.2);
        };
      }
    },
    {
      name: "theme",
      options: "<name|next|prev|default>",
      defaultKeys: "none",
      desc: "Switch desktop_bg color theme for active mode (hlwm: default/nord/gruvbox/dracula/solarized/amber/monochrome; fnwm: official look_* themes)",
      resolve: (arg) => {
        const raw = (arg || "").trim().toLowerCase();
        const cleaned = raw.startsWith("look_") ? raw.slice(5) : raw;
        return () => {
          const isNotion = STATE.fakeNotionWM;
          if (isNotion) {
            const list = FNWM_THEME_NAMES;
            let target = STATE.fnwmTheme;
            if (cleaned === "" || cleaned === "next" || cleaned === "cycle") {
              const idx = list.indexOf(STATE.fnwmTheme);
              target = list[(idx + 1) % list.length];
            } else if (cleaned === "prev") {
              const idx = list.indexOf(STATE.fnwmTheme);
              target = list[(idx - 1 + list.length) % list.length];
            } else if (cleaned === "default" || cleaned === "reset" || cleaned === "official") {
              target = "newviolet";
            } else if (isValidFnwmTheme(cleaned)) {
              target = cleaned;
            } else {
              notifyToast(`Unknown fnwm theme "${raw}" (${list.join(", ")})`, 2);
              return;
            }
            STATE.fnwmTheme = target;
            saveUserPrefs();
            renderPersistentHUD();
            notifyToast(`fnwm theme: look_${target} (${FNWM_THEMES[target].origin})`, 1.3);
          } else {
            const list = HLWM_THEME_NAMES;
            let target = STATE.hlwmTheme;
            if (cleaned === "" || cleaned === "next" || cleaned === "cycle") {
              const idx = list.indexOf(STATE.hlwmTheme);
              target = list[(idx + 1) % list.length];
            } else if (cleaned === "prev") {
              const idx = list.indexOf(STATE.hlwmTheme);
              target = list[(idx - 1 + list.length) % list.length];
            } else if (cleaned === "default" || cleaned === "reset" || cleaned === "official" || cleaned === "autostart" || cleaned === "green") {
              target = "default";
            } else if (isValidHlwmTheme(cleaned)) {
              target = cleaned;
            } else {
              notifyToast(`Unknown hlwm theme "${raw}" (${list.join(", ")})`, 2);
              return;
            }
            STATE.hlwmTheme = target;
            saveUserPrefs();
            renderPersistentHUD();
            notifyToast(`hlwm theme: ${target} (${HLWM_THEMES[target].origin})`, 1.3);
          }
        };
      }
    },
    {
      name: "tab_bars",
      defaultKeys: "META+B",
      desc: "Toggle per-frame / per-window top Tab Bar overlays (or herbstluftwm title bars on desktop_bg)",
      resolve: () => () => {
        toggleTabBarsOrHlwmTitles();
      }
    },
    {
      name: "save_all",
      defaultKeys: "ALTMETA+F5",
      desc: "Save ALL (layouts, VMs, padding, gaps, floatRect, window map)",
      resolve: () => () => saveCurrentLayout()
    },
    {
      name: "restore_layout",
      defaultKeys: "META+F5",
      desc: "Restore saved workspace & VM layouts only",
      resolve: () => () => restoreSavedLayout(false)
    },
    {
      name: "restore_windows",
      defaultKeys: "META+F6",
      desc: "Place currently open windows into saved frames",
      resolve: () => () => restoreWindowAssignments(false)
    },
    {
      name: "launch_windows",
      defaultKeys: "META+F7",
      desc: "Launch closed apps & place into saved frames",
      resolve: () => () => restoreAndLaunchWindowAssignments(false)
    },
    {
      name: "save_prefs",
      defaultKeys: "ALTMETA+F6",
      desc: "Save common user prefs (META/ALTMETA, keybinds, HUD/bars, gap)",
      resolve: () => () => {
        saveUserPrefs();
        notifyToast(
          `💾 Saved common prefs (META=${META_LABEL}, ${STATE.keyOverrides.length} overrides, ${STATE.windowKeybinds.length} shortcuts, gap ${CONFIG.GAP}px)`,
          1.6
        );
      }
    },
    {
      name: "nudge",
      defaultKeys: "none",
      fakeNotionKeys: "ALTMETA+L",
      desc: "Force re-apply layout & re-tile all windows on current screen",
      resolve: () => () => applyLayout(currentScreen(), { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true })
    },
    {
      name: "lock_screen",
      defaultKeys: "none",
      fakeNotionKeys: "META+L",
      desc: "Trigger screensaver or lock screen (without turning off monitor)",
      resolve: () => () => {
        lockScreen();
      }
    },
    {
      name: "sleep_display",
      defaultKeys: "none",
      desc: "Put display to sleep (pmset displaysleepnow)",
      resolve: () => () => {
        sleepDisplays();
      }
    },
    {
      name: "repeat_last",
      defaultKeys: "ALTMETA+.",
      desc: "Repeat the last executed WM action (ignores navigation commands)",
      resolve: () => repeatLastExecutedAction
    },
    {
      name: "repeat_nav",
      defaultKeys: "CTRL+META+.",
      desc: "Repeat the last navigation / focus / workspace-switch command",
      resolve: () => repeatLastNavAction
    },
    {
      name: "pause",
      defaultKeys: "META+F12",
      desc: "Pause / Resume Window Management (keeps layout intact)",
      resolve: () => () => togglePauseWindowManagement()
    },
    {
      name: "passthrough",
      defaultKeys: "ALTMETA+F12",
      desc: "Toggle Hotkeys Passthrough (passes all managed shortcuts to apps)",
      resolve: () => () => toggleHotkeysPassthrough()
    },
    {
      name: "wm_mode",
      options: "<hlwm|fakenotion>",
      defaultKeys: "META+F11 (hlwm), ALTMETA+F11 (fakenotion)",
      desc: "Switch WM mode to herbstluftwm or fakeNotionWM",
      resolve: (arg) => {
        const a = (arg || "").toLowerCase();
        if (a === "hlwm" || a === "herbstluftwm") return () => toggleFakeNotionWMMode(false);
        if (a === "fakenotion" || a === "fakenotionwm" || a === "fakenwm" || a === "notion" || a === "notionwm") {
          return () => toggleFakeNotionWMMode(true);
        }
        return null;
      }
    },
    {
      name: "focus_tab",
      options: "<1..9>",
      defaultKeys: "none",
      fakeNotionKeys: "META+A/S/D/F",
      desc: "Switch directly to tab N in active frame (repeat alternates if previous is outside A..F)",
      resolve: (arg) => {
        const n = parseInt(arg || "", 10);
        return !isNaN(n) && n >= 1 && n <= 9 ? () => switchTabInActiveFrame(n - 1, false) : null;
      }
    },
    {
      name: "move_tab",
      options: "<next|prev>",
      defaultKeys: "none",
      fakeNotionKeys: "META+] (next), META+[ (prev)",
      desc: "Reorder active tab right / left within active frame",
      resolve: (arg) => {
        const step = resolveStepArg(arg);
        return step ? () => moveTabInActiveFrame(step) : null;
      }
    },
    {
      name: "scroll_tabs",
      options: "<next|prev>",
      defaultKeys: "none",
      fakeNotionKeys: "ALTMETA+] (next), ALTMETA+[ (prev)",
      desc: "Scroll HUD tab bar viewport right / left",
      resolve: (arg) => {
        const step = resolveStepArg(arg);
        return step ? () => scrollActiveFrameTabs(step) : null;
      }
    },
    {
      name: "max_frame",
      options: "<h|v>",
      defaultKeys: "none",
      fakeNotionKeys: "META+H (h), META+V (v)",
      desc: "Maximize / restore active frame full horizontal width (h) or vertical height (v)",
      resolve: (arg) => {
        const a = (arg || "").toLowerCase();
        if (a === "h" || a === "width" || a === "horizontal") return () => toggleMaximizeFrameDirection("v");
        if (a === "v" || a === "height" || a === "vertical") return () => toggleMaximizeFrameDirection("h");
        return null;
      }
    },
    {
      name: "raise",
      defaultKeys: "none",
      fakeNotionKeys: "ALTMETA+R",
      desc: "Raise focused window to top of z-order",
      resolve: () => () => {
        const w = getActiveContextWindow();
        if (w) w.raise();
      }
    },
    {
      name: "prev_ws",
      defaultKeys: "META+F9 Enter",
      desc: "Switch to previous workspace or native full-screen Space",
      resolve: () => () => switchToPreviousWorkspaceOrFullScreen()
    },
    {
      name: "last_win",
      options: "<ws|other|any>",
      defaultKeys: "META+G Enter (ws) / Tab (other) / G (any)",
      desc: "Jump to last focused window in current WS, other WS, or anywhere",
      resolve: (arg) => {
        const a = (arg || "any").toLowerCase();
        if (a === "ws" || a === "cur" || a === "current") return () => switchToLastWindowInCurrentSpace();
        if (a === "other") return () => switchToPreviousTabInOtherWorkspace();
        if (a === "any") return () => switchToAnyLastWindow();
        return null;
      }
    },
    {
      name: "toggle_vm",
      defaultKeys: "META+F8 Enter",
      desc: "Toggle focus between Physical monitor and last Virtual Monitor",
      resolve: () => () => toggleFocusBetweenPhysicalAndLastVM()
    },
    {
      name: "restore_vms",
      defaultKeys: "none",
      desc: "Restore saved Virtual Monitors & monitor layout (Command Panel: rv)",
      resolve: () => () => restoreSavedVirtualMonitors()
    },
    {
      name: "restore_all",
      defaultKeys: "none",
      desc: "Restore ALL: layouts + VMs + launch & place apps (Command Panel: r)",
      resolve: () => () => {
        restoreSavedLayout(true);
        restoreAndLaunchWindowAssignments(false);
      }
    },
    {
      name: "reload",
      defaultKeys: "none",
      desc: "Reload Phoenix configuration (Command Panel: re)",
      resolve: () => () => {
        notifyToast("⟳ Reloading Phoenix...", 1.5);
        Timer.after(0.1, () => {
          try {
            Phoenix.reload();
          } catch (e) {
          }
        });
      }
    },
    {
      name: "quit",
      defaultKeys: "<space>quit",
      desc: "Restore windows and quit Phoenix",
      resolve: () => () => {
        quitHost();
      }
    }
  ];
  function findKeybindAction(name) {
    const q = (name || "").trim().toLowerCase();
    return KEYBIND_ACTIONS.find((a) => a.name === q) || null;
  }
  function getAdditionalKeysForAction(actionName) {
    const out = [];
    for (const ov of STATE.keyOverrides) {
      if (ov.action !== actionName || ov.op === "remove") continue;
      const curTo = (ov.toRaw ? parseVimKeySpec(ov.toRaw)?.spec : null) || ov.toSpec || "";
      const keyLabel = ov.toRaw || curTo;
      if (!keyLabel) continue;
      out.push(ov.actionArg ? `${ov.actionArg}:${keyLabel}` : keyLabel);
    }
    return out;
  }
  function registerModeKeybindings() {
    refreshModifierArrays();
    clearManagedKeys();
    pendingDefaultBindings = [];
    registerSharedKeybindings();
    if (STATE.fakeNotionWM) {
      registerFakeNotionWMKeybindings();
    } else {
      registerHerbstluftWMKeybindings();
    }
    const collected = pendingDefaultBindings;
    pendingDefaultBindings = null;
    const defaultMap = /* @__PURE__ */ new Map();
    for (const def of collected) {
      defaultMap.set(def.spec, def);
    }
    lastDefaultBindingsMap = defaultMap;
    const effectiveMap = new Map(defaultMap);
    for (const ov of STATE.keyOverrides) {
      const dynFrom = ov.fromRaw ? parseVimKeySpec(ov.fromRaw) : null;
      const resolvedFromSpec = dynFrom ? dynFrom.spec : ov.fromSpec;
      if (ov.op === "remove") {
        effectiveMap.delete(resolvedFromSpec);
        continue;
      }
      const dynTo = ov.toRaw ? parseVimKeySpec(ov.toRaw) : null;
      const resolvedToSpec = dynTo ? dynTo.spec : ov.toSpec;
      const resolvedToKey = dynTo ? dynTo.key : ov.toKey;
      const resolvedToMods = dynTo ? dynTo.mods : ov.toMods;
      if (!resolvedToSpec || !resolvedToKey || !resolvedToMods) continue;
      let callback = null;
      let label;
      if (ov.action) {
        const actionDef = findKeybindAction(ov.action);
        if (actionDef) {
          callback = actionDef.resolve(ov.actionArg);
          label = `${actionDef.name}${ov.actionArg ? " " + ov.actionArg : ""}`;
          if (callback) {
            if (NAV_ACTION_NAMES.has(actionDef.name)) {
              NAV_CALLBACKS.add(callback);
            } else if (NON_REPEATABLE_ACTION_NAMES.has(actionDef.name)) {
              NEVER_RECORDED_CALLBACKS.add(callback);
            }
          }
        }
        if (ov.op === "rebind" && resolvedFromSpec) {
          effectiveMap.delete(resolvedFromSpec);
        }
      } else {
        const src = defaultMap.get(resolvedFromSpec) || effectiveMap.get(resolvedFromSpec);
        if (src) {
          callback = src.callback;
          label = src.label;
          if (ov.op === "rebind") {
            effectiveMap.delete(resolvedFromSpec);
          }
        }
      }
      if (!callback) continue;
      effectiveMap.set(resolvedToSpec, {
        spec: resolvedToSpec,
        key: resolvedToKey,
        mods: [...resolvedToMods],
        callback,
        label
      });
    }
    for (const def of effectiveMap.values()) {
      const actionName = (def.label || "").split(/\s+/)[0] || "";
      const kh = new Key(def.key, def.mods, () => {
        if (STATE.wmPaused || STATE.hotkeysPassthrough || STATE.promptModal || STATE.helpSearchModal) return;
        if (isManagedKeyInactive(def.spec, actionName, getActiveKeysInactiveForFocusedWindow())) return;
        const prevAct = STATE.lastActionLabel;
        const prevNav = STATE.lastNavLabel;
        const displayLabel = def.label ? `${def.label} (${def.spec})` : def.spec;
        recordLastExecutedAction(displayLabel, def.callback);
        def.callback();
        if (STATE.hudVisible && !STATE.monitorLayoutMode && (STATE.lastActionLabel !== prevAct || STATE.lastNavLabel !== prevNav)) {
          renderPersistentHUD();
        }
      });
      kh.__spec = def.spec;
      kh.__label = def.label || "";
      STATE.managedKeys.push(kh);
    }
    syncManagedHotkeysRegistration();
  }
  function applyKeyOverrideCommand(rawArgs) {
    const parts = rawArgs.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) {
      return {
        ok: false,
        message: "Usage: keybind rebind <old> <new> | add <src> <new> | remove <key|#> | reset"
      };
    }
    const op = parts[0].toLowerCase();
    if (op === "reset" || op === "clear") {
      const count = STATE.keyOverrides.length;
      STATE.keyOverrides = [];
      saveUserPrefs();
      registerModeKeybindings();
      return {
        ok: true,
        message: `Reset ${count} key override${count === 1 ? "" : "s"} to defaults`
      };
    }
    if (op === "remove" || op === "rm" || op === "del" || op === "delete") {
      const rmTokens = parts.slice(1).join(" ").split(/[\s,]+/).filter(Boolean);
      if (rmTokens.length === 0) {
        return { ok: false, message: "Usage: unkeybind <key> or unkeybind <1 2 ...>" };
      }
      if (rmTokens.every((t) => /^\d+$/.test(t))) {
        const nums = new Set(rmTokens.map((t) => parseInt(t, 10)));
        const before = STATE.keyOverrides.length;
        STATE.keyOverrides = STATE.keyOverrides.filter((_, idx) => !nums.has(idx + 1));
        const removed = before - STATE.keyOverrides.length;
        if (removed === 0) {
          return { ok: false, message: `No key override at #${rmTokens.join(", #")}` };
        }
        saveUserPrefs();
        registerModeKeybindings();
        return {
          ok: true,
          message: `Removed ${removed} key override${removed === 1 ? "" : "s"}`
        };
      }
      const rawTarget = parts.slice(1).join(" ").trim();
      const parsed = parseVimKeySpec(rawTarget);
      if (!parsed) {
        return { ok: false, message: `Invalid key spec "${rawTarget}" (e.g. altmeta-s, a-space)` };
      }
      const resolveOvFrom2 = (ov) => (ov.fromRaw ? parseVimKeySpec(ov.fromRaw)?.spec : null) || ov.fromSpec;
      const resolveOvTo2 = (ov) => (ov.toRaw ? parseVimKeySpec(ov.toRaw)?.spec : null) || ov.toSpec;
      const existingCustomIdx = STATE.keyOverrides.findIndex(
        (ov) => (ov.op === "add" || ov.op === "rebind") && resolveOvTo2(ov) === parsed.spec
      );
      if (existingCustomIdx >= 0) {
        STATE.keyOverrides.splice(existingCustomIdx, 1);
        saveUserPrefs();
        registerModeKeybindings();
        return { ok: true, message: `Removed custom mapping on ${rawTarget} (${parsed.spec})` };
      }
      if (!lastDefaultBindingsMap.has(parsed.spec)) {
        return { ok: false, message: `No built-in shortcut found for "${rawTarget}" (${parsed.spec})` };
      }
      STATE.keyOverrides = STATE.keyOverrides.filter(
        (ov) => !(ov.op === "remove" && resolveOvFrom2(ov) === parsed.spec)
      );
      STATE.keyOverrides.push({
        op: "remove",
        fromSpec: parsed.spec,
        fromRaw: rawTarget
      });
      saveUserPrefs();
      registerModeKeybindings();
      return { ok: true, message: `Disabled shortcut ${rawTarget} (${parsed.spec})` };
    }
    const resolveOvFrom = (ov) => (ov.fromRaw ? parseVimKeySpec(ov.fromRaw)?.spec : null) || ov.fromSpec;
    const resolveOvTo = (ov) => (ov.toRaw ? parseVimKeySpec(ov.toRaw)?.spec : null) || ov.toSpec;
    const commitActionBinding = (effectiveOp, actionDef, actionArg, toRaw) => {
      const toParsed = parseVimKeySpec(toRaw);
      if (!toParsed) {
        return { ok: false, message: `Invalid target key "${toRaw}" (e.g. meta-s, a-space, f12)` };
      }
      if (!actionDef.resolve(actionArg)) {
        return {
          ok: false,
          message: actionDef.options ? `Action "${actionDef.name}" requires option ${actionDef.options}` : `Invalid option for action "${actionDef.name}"`
        };
      }
      const actionLabel = actionArg ? `${actionDef.name} ${actionArg}` : actionDef.name;
      STATE.keyOverrides = STATE.keyOverrides.filter((ov) => {
        if (resolveOvTo(ov) === toParsed.spec) return false;
        if (ov.op === "remove" && resolveOvFrom(ov) === toParsed.spec) return false;
        return true;
      });
      STATE.keyOverrides.push({
        op: effectiveOp,
        fromSpec: actionLabel,
        fromRaw: actionLabel,
        toSpec: toParsed.spec,
        toKey: toParsed.key,
        toMods: toParsed.mods,
        toRaw,
        action: actionDef.name,
        actionArg
      });
      saveUserPrefs();
      registerModeKeybindings();
      return {
        ok: true,
        message: `Bound ${toRaw} (${toParsed.spec}) → ${actionLabel}`
      };
    };
    if (parts.length >= 2 && op !== "rebind" && op !== "add" && !findKeybindAction(op)) {
      const keyFirst = parseVimKeySpec(parts[0]);
      const actionSecond = findKeybindAction(parts[1]);
      if (keyFirst && actionSecond) {
        const actionArg = parts.length >= 3 ? parts.slice(2).join(" ") : void 0;
        return commitActionBinding("add", actionSecond, actionArg, parts[0]);
      }
    }
    if (op === "rebind" || op === "add" || findKeybindAction(op)) {
      const isShorthandAction = op !== "rebind" && op !== "add";
      const effectiveOp = op === "rebind" ? "rebind" : "add";
      const args = isShorthandAction ? parts : parts.slice(1);
      if (args.length < 2) {
        return { ok: false, message: `Usage: keybind <key> <action [args...]> | ${effectiveOp} <action [opt] | srcKey> <newKey>` };
      }
      const actionDef = findKeybindAction(args[0]);
      if (actionDef) {
        const actionArg = args.length >= 3 ? args.slice(1, -1).join(" ") : void 0;
        const toRaw2 = args[args.length - 1];
        return commitActionBinding(effectiveOp, actionDef, actionArg, toRaw2);
      }
      const fromRaw = args[0];
      const toRaw = args[1];
      const fromParsed = parseVimKeySpec(fromRaw);
      const toParsed = parseVimKeySpec(toRaw);
      if (!fromParsed) {
        return { ok: false, message: `Invalid action or source key "${fromRaw}"` };
      }
      if (!toParsed) {
        return { ok: false, message: `Invalid target key "${toRaw}" (e.g. meta-s, a-space)` };
      }
      if (!lastDefaultBindingsMap.has(fromParsed.spec)) {
        return {
          ok: false,
          message: `No built-in shortcut found for "${fromRaw}" (${fromParsed.spec})`
        };
      }
      STATE.keyOverrides = STATE.keyOverrides.filter((ov) => {
        if (effectiveOp === "rebind" && ov.op === "rebind" && resolveOvFrom(ov) === fromParsed.spec) return false;
        if (resolveOvTo(ov) === toParsed.spec) return false;
        if (ov.op === "remove" && resolveOvFrom(ov) === toParsed.spec) return false;
        return true;
      });
      STATE.keyOverrides.push({
        op: effectiveOp,
        fromSpec: fromParsed.spec,
        toSpec: toParsed.spec,
        toKey: toParsed.key,
        toMods: toParsed.mods,
        fromRaw,
        toRaw
      });
      saveUserPrefs();
      registerModeKeybindings();
      return {
        ok: true,
        message: effectiveOp === "rebind" ? `Rebound ${fromRaw} (${fromParsed.spec}) → ${toRaw} (${toParsed.spec})` : `Added ${toRaw} (${toParsed.spec}) ← ${fromRaw} (${fromParsed.spec})`
      };
    }
    return {
      ok: false,
      message: `Unknown key subcommand "${op}" (use rebind, add, remove, reset)`
    };
  }
  var META_MOD_TOKENS = {
    c: "ctrl",
    ctrl: "ctrl",
    control: "ctrl",
    a: "alt",
    alt: "alt",
    opt: "alt",
    option: "alt",
    s: "shift",
    shift: "shift",
    m: "cmd",
    cmd: "cmd",
    command: "cmd",
    super: "cmd"
  };
  var META_MOD_ORDER = ["ctrl", "alt", "shift", "cmd"];
  function parseModifierSpec(raw) {
    const cleaned = (raw || "").trim().replace(/^<|>$/g, "").toLowerCase();
    if (!cleaned) return null;
    const tokens = cleaned.split(/[-+]+/).filter(Boolean);
    if (tokens.length === 0) return null;
    const modSet = /* @__PURE__ */ new Set();
    for (const t of tokens) {
      const mapped = META_MOD_TOKENS[t];
      if (!mapped) return null;
      modSet.add(mapped);
    }
    return META_MOD_ORDER.filter((m) => modSet.has(m));
  }
  function applyMetaCommand(rawArgs) {
    const parts = rawArgs.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) {
      return {
        ok: true,
        message: `Current: META = ${META_LABEL}, ALTMETA = ${ALTMETA_LABEL}`
      };
    }
    const first = parts[0].toLowerCase();
    if (first === "reset") {
      setMetaModifiers(DEFAULT_META, DEFAULT_ALTMETA);
      saveUserPrefs();
      registerAllKeybindings();
      renderPersistentHUD();
      return {
        ok: true,
        message: `Reset modifiers: META = ${META_LABEL}, ALTMETA = ${ALTMETA_LABEL}`
      };
    }
    if (first === "altmeta" || first === "altmod") {
      if (parts.length < 2) {
        return { ok: false, message: "Usage: meta altmeta <mods> (e.g. meta altmeta c-a-s)" };
      }
      const nextAlt = parseModifierSpec(parts[1]);
      if (!nextAlt) {
        return { ok: false, message: `Invalid modifier spec "${parts[1]}" (use c/a/s/m, e.g. c-a-s)` };
      }
      setMetaModifiers(KEY_CONFIG.META, nextAlt);
      saveUserPrefs();
      registerAllKeybindings();
      renderPersistentHUD();
      return {
        ok: true,
        message: `Updated ALTMETA = ${ALTMETA_LABEL} (META = ${META_LABEL})`
      };
    }
    const nextMeta = parseModifierSpec(parts[0]);
    if (!nextMeta) {
      return { ok: false, message: `Invalid modifier spec "${parts[0]}" (use c/a/s/m, e.g. c-a, m, c-a-m)` };
    }
    let nextAltMeta;
    if (parts.length >= 2) {
      const parsedAlt = parseModifierSpec(parts[1]);
      if (!parsedAlt) {
        return { ok: false, message: `Invalid ALTMETA spec "${parts[1]}" (use c/a/s/m, e.g. c-a-s)` };
      }
      nextAltMeta = parsedAlt;
    }
    setMetaModifiers(nextMeta, nextAltMeta);
    saveUserPrefs();
    registerAllKeybindings();
    renderPersistentHUD();
    return {
      ok: true,
      message: `Remapped META = ${META_LABEL}, ALTMETA = ${ALTMETA_LABEL}`
    };
  }
  function registerAllKeybindings() {
    refreshModifierArrays();
    clearMasterKeys();
    bindMasterKey("f12", MOD, () => togglePauseWindowManagement());
    bindMasterKey("f12", ALTMOD, () => toggleHotkeysPassthrough());
    bindMasterKey("f11", MOD, () => {
      if (STATE.wmPaused || STATE.hotkeysPassthrough) return;
      toggleFakeNotionWMMode(false);
    });
    bindMasterKey("f11", ALTMOD, () => {
      if (STATE.wmPaused || STATE.hotkeysPassthrough) return;
      toggleFakeNotionWMMode(true);
    });
    registerModeKeybindings();
  }

  // src/prompts.ts
  var activePromptKind = null;
  var promptSubModal = null;
  var promptPriorWin = null;
  var lastPanelOpenedAt = 0;
  function preserveArmedEmptyFrameOnModalClose() {
    if (!STATE.armedEmptyFrame) return false;
    STATE.armedEmptyFrame.timestamp = nowMs();
    setEventGuard(350);
    return true;
  }
  function restoreFocusToWindow(win) {
    if (preserveArmedEmptyFrameOnModalClose()) return;
    const target = win || getActiveContextWindow();
    if (!target) return;
    try {
      setEventGuard(180);
      focusWindowReliably(target);
    } catch (e) {
    }
  }
  function clearPromptKeys() {
    for (const id of STATE.promptKeys) {
      try {
        Key.off(id);
      } catch (e) {
      }
    }
    STATE.promptKeys = [];
  }
  function closePromptSubModal() {
    if (promptSubModal) {
      try {
        promptSubModal.origin = OFFSCREEN_ORIGIN;
        promptSubModal.close();
      } catch (e) {
      }
      promptSubModal = null;
    }
  }
  function closeActiveInputPrompt(restoreFocus = false) {
    clearPromptKeys();
    activePromptKind = null;
    closePromptSubModal();
    const prior = promptPriorWin;
    promptPriorWin = null;
    if (STATE.promptModal) {
      preserveArmedEmptyFrameOnModalClose();
      try {
        STATE.promptModal.origin = OFFSCREEN_ORIGIN;
        STATE.promptModal.close();
      } catch (e) {
      }
      STATE.promptModal = null;
      syncManagedHotkeysRegistration();
      if (restoreFocus) {
        restoreFocusToWindow(prior);
      }
    }
  }
  function dismissOpenPanelsOnFocusLoss() {
    if (nowMs() - lastPanelOpenedAt < 250) return;
    if (STATE.promptModal) {
      closeActiveInputPrompt(false);
    }
    if (STATE.helpOpen || STATE.helpSearchModal) {
      closeHelpOverlay(false);
    }
  }
  function openInputPrompt(placeholder, onCommit, options) {
    const opts = options || {};
    closeActiveInputPrompt(false);
    const scr = currentScreen();
    if (!scr) return;
    const savedPriorWin = getActiveContextWindow() || null;
    promptPriorWin = savedPriorWin;
    const vf = scr.visibleFrame();
    const m = new Modal();
    m.appearance = "dark";
    m.font = CONFIG.HUD_FONT;
    m.weight = 16;
    m.animationDuration = 0;
    m.isInput = true;
    m.inputPlaceholder = placeholder;
    const mf = m.frame();
    const promptY = opts.renderSubPanel ? Math.round(vf.y + vf.height * 0.8 - mf.height) : Math.round(vf.y + vf.height * 0.65);
    const updateSubPanel = (query) => {
      if (!opts.renderSubPanel) return;
      const text = opts.renderSubPanel(query);
      if (!text) {
        closePromptSubModal();
        return;
      }
      if (!promptSubModal) {
        const sm = new Modal();
        sm.appearance = "dark";
        sm.font = CONFIG.HUD_FONT;
        sm.weight = 12;
        sm.duration = 0;
        sm.animationDuration = 0;
        sm.hasShadow = true;
        sm.textAlignment = "left";
        sm.text = text;
        const sf = sm.frame();
        sm.origin = {
          x: Math.round(vf.x + (vf.width - sf.width) / 2),
          y: Math.max(Math.round(vf.y + 16), Math.round(promptY - sf.height - 10))
        };
        sm.show();
        promptSubModal = sm;
      } else {
        promptSubModal.text = text;
        const sf = promptSubModal.frame();
        promptSubModal.origin = {
          x: Math.round(vf.x + (vf.width - sf.width) / 2),
          y: Math.max(Math.round(vf.y + 16), Math.round(promptY - sf.height - 10))
        };
      }
    };
    let currentValue = "";
    let settled = false;
    let programmaticUpdate = false;
    const userEditListeners = [];
    const finish = (shouldCommit, value, action, skipRestore = false) => {
      if (settled) return;
      settled = true;
      clearPromptKeys();
      closePromptSubModal();
      const prior = promptPriorWin || savedPriorWin;
      promptPriorWin = null;
      preserveArmedEmptyFrameOnModalClose();
      try {
        m.origin = OFFSCREEN_ORIGIN;
        m.close();
      } catch (e) {
      }
      if (STATE.promptModal === m) {
        STATE.promptModal = null;
        activePromptKind = null;
        syncManagedHotkeysRegistration();
      }
      if (!shouldCommit) {
        if (!skipRestore) {
          restoreFocusToWindow(prior);
        }
        return;
      }
      const trimmed = String(value || "").trim();
      if (trimmed.length > 0) {
        onCommit(trimmed, action);
      } else if (opts.allowEmptyCommit) {
        onCommit("", action);
      }
      if (!STATE.promptModal && !STATE.helpOpen && !STATE.helpSearchModal) {
        try {
          const front = App.focused();
          if (!front || front.bundleIdentifier() === "org.khirviko.Phoenix") {
            restoreFocusToWindow(prior);
          }
        } catch (e) {
        }
      }
    };
    const setInputText = (next) => {
      programmaticUpdate = true;
      currentValue = next;
      try {
        m.text = next;
      } catch (e) {
      }
      programmaticUpdate = false;
      updateSubPanel(currentValue);
    };
    m.textDidChange = (value) => {
      currentValue = String(value || "");
      if (!programmaticUpdate) {
        for (const cb of userEditListeners) cb(currentValue);
      }
      updateSubPanel(currentValue);
    };
    m.textDidCommit = (value, action) => {
      const val = value !== void 0 && value !== null ? String(value) : currentValue;
      const isCancel = action === "cancel" || action === "other";
      finish(!isCancel, val, action || "return");
    };
    const bindPromptTemp = (key, mods, fn) => {
      const id = Key.on(key, mods, fn);
      STATE.promptKeys.push(id);
    };
    bindPromptTemp("escape", [], () => finish(false, "", "cancel"));
    if (opts.allowEmptyCommit) {
      if (!opts.customTab) {
        bindPromptTemp("tab", [], () => finish(true, currentValue, "tab"));
      }
      bindPromptTemp("return", [], () => finish(true, currentValue, "return"));
      bindPromptTemp("keypadEnter", [], () => finish(true, currentValue, "return"));
    }
    if (opts.onSetup) {
      opts.onSetup({
        getText: () => currentValue,
        setText: setInputText,
        bindKey: bindPromptTemp,
        onUserEdit: (cb) => userEditListeners.push(cb),
        commit: (action) => finish(true, currentValue, action || "return")
      });
    }
    m.origin = {
      x: Math.round(vf.x + (vf.width - mf.width) / 2),
      y: promptY
    };
    lastPanelOpenedAt = nowMs();
    m.show();
    updateSubPanel("");
    m.focus();
    STATE.promptModal = m;
    activePromptKind = opts.kind || null;
    syncManagedHotkeysRegistration();
    if (opts.doubleTapKeys && opts.onDoubleTap) {
      const onDoubleTap = opts.onDoubleTap;
      for (const dt of opts.doubleTapKeys) {
        bindPromptTemp(dt.key, dt.mods, () => {
          finish(false, "", "cancel", true);
          onDoubleTap();
        });
      }
    }
  }
  function focusWindowByHash(h) {
    const meta = STATE.windows[h];
    if (!meta || !meta.win) return false;
    if (STATE.minimized.some((m) => m.hash === h)) {
      if (unminimizeWindowByHash(h)) {
        recordWindowFocus(h);
        return true;
      }
    }
    const loc = findWindowLocation(h);
    if (loc && (loc.type === "workspace" || loc.type === "floating_frame" && !loc.isScratchpad) && loc.workspace) {
      const matchingVm = loc.screenState.virtualMonitors.find(
        (v) => (v.visible || v.pinned) && v.wsIndex === loc.workspace.index
      );
      if (matchingVm) {
        matchingVm.visible = true;
        if (matchingVm.boundWsIndex !== void 0 && matchingVm.boundWsIndex !== null && matchingVm.boundWsIndex !== loc.screenState.activeWsIndex) {
          loc.screenState.prevWsIndex = loc.screenState.activeWsIndex;
          loc.screenState.activeWsIndex = matchingVm.boundWsIndex;
        }
        loc.screenState.activeVirtualMonitorId = matchingVm.id;
        loc.screenState.lastVirtualMonitorId = matchingVm.id;
      } else {
        const prevWsIdx = loc.screenState.activeWsIndex;
        if (prevWsIdx !== loc.workspace.index) {
          loc.screenState.prevWsIndex = prevWsIdx;
        }
        loc.screenState.activeWsIndex = loc.workspace.index;
        loc.screenState.activeVirtualMonitorId = null;
        recordSpaceTransition(
          loc.screenState,
          { type: "workspace", wsIndex: prevWsIdx },
          { type: "workspace", wsIndex: loc.workspace.index }
        );
      }
      if (loc.type === "workspace") {
        loc.workspace.activeFrameId = loc.frame.id;
        loc.workspace.activeFloatingFrameId = null;
      } else {
        loc.workspace.activeFloatingFrameId = loc.frame.id;
      }
      loc.frame.activeTab = loc.tabIndex;
      normalizeFrameTabsAndScroll(loc.frame);
      loc.screenState.scratchpad.focused = false;
      recordWindowFocus(h);
      const targetScr = Screen.all().find((s) => s.identifier() === loc.screenState.screenId) || currentScreen();
      applyLayout(targetScr, { forceResize: true, raiseActive: true, focusActive: true });
      return true;
    }
    if (loc && (loc.type === "scratchpad" || loc.type === "floating_frame" && loc.isScratchpad)) {
      loc.screenState.scratchpad.visible = true;
      loc.screenState.scratchpad.focused = true;
      if (loc.type === "scratchpad") {
        loc.screenState.scratchpad.activeFrameId = loc.frame.id;
        loc.screenState.scratchpad.activeFloatingFrameId = null;
      } else {
        loc.screenState.scratchpad.activeFloatingFrameId = loc.frame.id;
      }
      loc.frame.activeTab = loc.tabIndex;
      normalizeFrameTabsAndScroll(loc.frame);
      recordWindowFocus(h);
      const targetScr = Screen.all().find((s) => s.identifier() === loc.screenState.screenId) || currentScreen();
      applyLayout(targetScr, { forceResize: true, raiseActive: true, focusActive: true });
      return true;
    }
    recordWindowFocus(h);
    try {
      meta.win.focus();
      meta.win.raise();
    } catch (e) {
    }
    return true;
  }
  function switchToLastWindowInCurrentSpace() {
    const scr = currentScreen();
    if (!scr) return false;
    const curCtx = getActiveTreeContext(scr);
    const curActiveHash = getCurrentActiveTabHash(curCtx);
    if (curActiveHash) recordWindowFocus(curActiveHash);
    const prevLoc = findPreviousTabInCurrentContext(curCtx, curActiveHash);
    if (prevLoc) {
      const targetHash = prevLoc.frame.tabs[prevLoc.tabIndex];
      if (targetHash && focusWindowByHash(targetHash)) return true;
    }
    const activeFrame = findFrameById(curCtx.root, curCtx.activeFrameId);
    if (activeFrame) {
      for (const h of activeFrame.tabs) {
        if (h !== curActiveHash && STATE.windows[h] && STATE.windows[h].win) {
          if (focusWindowByHash(h)) return true;
        }
      }
    }
    for (const f of getLeafFrames(curCtx.root)) {
      for (const h of f.tabs) {
        if (h !== curActiveHash && STATE.windows[h] && STATE.windows[h].win) {
          if (focusWindowByHash(h)) return true;
        }
      }
    }
    return false;
  }
  function isWorkspaceInHiddenVm(ss, wsIndex) {
    return ss.virtualMonitors.some((v) => !v.visible && v.wsIndex === wsIndex);
  }
  function switchToPreviousTabInOtherWorkspace() {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return false;
    const curSid = ss.screenId;
    const curCtx = getActiveTreeContext(scr);
    const curWsIdx = curCtx.workspace ? curCtx.workspace.index : ss.activeWsIndex;
    const curActiveHash = getCurrentActiveTabHash(curCtx);
    if (curActiveHash) recordWindowFocus(curActiveHash);
    for (const h of STATE.focusHistory) {
      if (!STATE.windows[h] || !STATE.windows[h].win) continue;
      if (STATE.fullScreenWinHashes.has(h)) continue;
      const loc = findWindowLocation(h);
      if (!loc || loc.type !== "workspace") continue;
      if (loc.screenState.screenId === curSid && loc.workspace.index === curWsIdx) continue;
      if (isWorkspaceInHiddenVm(loc.screenState, loc.workspace.index)) continue;
      if (focusWindowByHash(h)) return true;
    }
    const candidateWsIndices = [];
    if (ss.prevWsIndex !== null && ss.prevWsIndex !== curWsIdx) {
      candidateWsIndices.push(ss.prevWsIndex);
    }
    for (let i = 0; i < ss.workspaces.length; i++) {
      if (i !== curWsIdx && !candidateWsIndices.includes(i)) {
        candidateWsIndices.push(i);
      }
    }
    for (const wsIdx of candidateWsIndices) {
      if (isWorkspaceInHiddenVm(ss, wsIdx)) continue;
      const ws = ss.workspaces[wsIdx];
      if (!ws) continue;
      const activeFrame = findFrameById(ws.root, ws.activeFrameId);
      const frameWithTab = (activeFrame && activeFrame.tabs.length > 0 ? activeFrame : null) || getLeafFrames(ws.root).find((f) => f.tabs.length > 0);
      if (frameWithTab) {
        normalizeFrameTabsAndScroll(frameWithTab);
        const targetHash = frameWithTab.tabs[frameWithTab.activeTab];
        if (targetHash && focusWindowByHash(targetHash)) return true;
      }
    }
    if (switchToLastWindowInCurrentSpace()) {
      return true;
    }
    notifyToast("No previous window found", 1.4);
    return false;
  }
  function switchToAnyLastWindow() {
    const scr = currentScreen();
    if (!scr) return false;
    const curCtx = getActiveTreeContext(scr);
    const curActiveHash = getCurrentActiveTabHash(curCtx);
    if (curActiveHash) recordWindowFocus(curActiveHash);
    for (const h of STATE.focusHistory) {
      if (h === curActiveHash) continue;
      if (!STATE.windows[h] || !STATE.windows[h].win) continue;
      if (STATE.fullScreenWinHashes.has(h)) continue;
      if (focusWindowByHash(h)) return true;
    }
    if (switchToLastWindowInCurrentSpace()) return true;
    if (switchToPreviousTabInOtherWorkspace()) return true;
    notifyToast("No previous window found", 1.4);
    return false;
  }
  function queryGoToWindow() {
    if (STATE.promptModal && activePromptKind === "goto") {
      closeActiveInputPrompt();
      switchToAnyLastWindow();
      return;
    }
    openInputPrompt(
      `Go to window (Enter: last in WS | Tab: other WS | ${META_LABEL}+G: any last):`,
      (query, action) => {
        if (!query) {
          if (action === "tab") {
            switchToPreviousTabInOtherWorkspace();
          } else if (!switchToLastWindowInCurrentSpace()) {
            notifyToast("No previous window in current workspace", 1.4);
          }
          return;
        }
        const q = query.toLowerCase();
        for (const hStr of Object.keys(STATE.windows)) {
          const h = Number(hStr);
          const meta = STATE.windows[h];
          if (!meta || !meta.win) continue;
          const hay = `${meta.appName} ${safeWindowTitle(meta.win)}`.toLowerCase();
          if (hay.includes(q)) {
            const curCtx = getActiveTreeContext();
            const curHash = getCurrentActiveTabHash(curCtx);
            if (curHash) recordWindowFocus(curHash);
            focusWindowByHash(h);
            return;
          }
        }
        notifyToast(`No window matching "${query}"`, 1.5);
      },
      {
        allowEmptyCommit: true,
        kind: "goto",
        doubleTapKeys: getActiveKeysForAction("goto", "g", CONFIG.MOD),
        onDoubleTap: () => switchToAnyLastWindow()
      }
    );
  }
  function queryPullWindowToActiveFrame() {
    const initialCtx = getActiveTreeContext();
    const initialTarget = resolveActiveActionFrame(initialCtx);
    const preFocusedFloatHash = initialTarget && initialTarget.isFloating ? initialTarget.frame.tabs[initialTarget.frame.activeTab] || null : null;
    openInputPrompt(
      initialTarget && initialTarget.isFloating ? `Pull window into floating frame ${initialTarget.frame.id} (name/title):` : `Pull window into ${initialTarget ? initialTarget.frame.id : "active frame"} (name/title):`,
      (query) => {
        const q = query.toLowerCase();
        const ctx = getActiveTreeContext();
        const targetFrame = (initialTarget && initialTarget.isFloating && initialTarget.frame.tabs.length > 0 ? initialTarget.frame : findFrameById(ctx.root, ctx.activeFrameId)) || getLeafFrames(ctx.root)[0];
        if (!targetFrame) return;
        let matchedHash = null;
        let fallbackHash = null;
        for (const hStr of Object.keys(STATE.windows)) {
          const h2 = Number(hStr);
          if (STATE.fullScreenWinHashes.has(h2)) continue;
          const meta2 = STATE.windows[h2];
          if (!meta2 || !meta2.win) continue;
          const hay = `${meta2.appName} ${safeWindowTitle(meta2.win)}`.toLowerCase();
          if (!hay.includes(q)) continue;
          if (!targetFrame.tabs.includes(h2)) {
            matchedHash = h2;
            break;
          }
          if (fallbackHash === null) {
            fallbackHash = h2;
          }
        }
        const h = matchedHash !== null ? matchedHash : fallbackHash;
        if (h === null) {
          notifyToast(`No window matching "${query}"`, 1.5);
          return;
        }
        const meta = STATE.windows[h];
        if (!meta || !meta.win) return;
        const curHash = preFocusedFloatHash || getCurrentActiveTabHash(ctx);
        if (curHash && curHash !== h) recordWindowFocus(curHash);
        const prevLoc = findWindowLocation(h);
        const sourceFrame = prevLoc && prevLoc.type !== "floating" && prevLoc.frame.id !== targetFrame.id ? prevLoc.frame : null;
        const container = ctx.isScratchpad ? ctx.screenState.scratchpad : ctx.workspace;
        if (STATE.fakeNotionWM && !targetFrame.isFloating && container && container.floating) {
          const dest = attachWindowToTargetContainer(meta.win, container, ctx.bounds);
          recordWindowFocus(h);
          if (sourceFrame) {
            normalizeFrameTabsAndScroll(sourceFrame);
            for (const sh of sourceFrame.tabs) {
              if (STATE.windows[sh]) STATE.windows[sh].lastAppliedRect = null;
            }
          }
          applyLayout(ctx.screen, {
            forceResize: true,
            raiseAll: true,
            raiseActive: true,
            focusActive: true
          });
          notifyToast(`Moved ${getWindowShortName(h).slice(0, 18)} → ${dest ? dest.id : "floating"}`, 1.2);
          return;
        }
        attachWindowToFrame(meta.win, targetFrame);
        if (!targetFrame.isFloating) {
          ctx.activeFrameId = targetFrame.id;
          ctx.activeFloatingFrameId = null;
        } else {
          ctx.activeFloatingFrameId = targetFrame.id;
        }
        recordWindowFocus(h);
        if (sourceFrame) {
          normalizeFrameTabsAndScroll(sourceFrame);
          for (const sh of sourceFrame.tabs) {
            if (STATE.windows[sh]) STATE.windows[sh].lastAppliedRect = null;
          }
        }
        applyLayout(ctx.screen, {
          forceResize: true,
          raiseAll: true,
          raiseActive: true,
          focusActive: true
        });
        notifyToast(`Moved ${getWindowShortName(h).slice(0, 18)} → ${targetFrame.id}`, 1.2);
      },
      { kind: "pull" }
    );
  }
  function buildSendToWorkspacePanel(query) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    const q = (query || "").trim().toLowerCase();
    const lines = ["─── Target Workspaces (number, name, or VM name) ───"];
    if (ss) {
      const focusedVm = getFocusedVirtualMonitor(ss);
      const activeWsIdx = focusedVm ? focusedVm.wsIndex : ss.activeWsIndex;
      let shown = 0;
      for (const ws of ss.workspaces) {
        const num = ws.index + 1;
        const winCount = getLeafFrames(ws.root).reduce((sum, f) => sum + f.tabs.length, 0);
        const vmOwner = ss.virtualMonitors.find((v) => v.wsIndex === ws.index);
        const isActive = ws.index === activeWsIdx;
        const marker = isActive ? "▶" : " ";
        const tag = vmOwner ? ` [${vmOwner.name}${vmOwner.visible ? "" : ":hidden"}]` : ws.index === ss.activeWsIndex ? " [Physical]" : "";
        const entry = `${marker} ${String(num).padStart(2, " ")} │ ${ws.name} (${winCount} win)${tag}`;
        if (!q || entry.toLowerCase().includes(q) || String(num) === q) {
          lines.push(entry);
          shown++;
        }
      }
      if (shown === 0) {
        lines.push(`  (No workspace or VM matching "${query.trim()}")`);
      }
    }
    return lines.join("\n");
  }
  function querySendWindowToWorkspace() {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    const win = getActiveContextWindow();
    if (!win) {
      notifyToast("No active window to send", 1.2);
      return;
    }
    const winHash = Number(win.hash()) || 0;
    const winLabel = winHash && STATE.windows[winHash] ? getWindowShortName(winHash).slice(0, 18) : safeWindowTitle(win).slice(0, 18) || "Window";
    openInputPrompt(
      `Send "${winLabel}" → WS (1-${ss.workspaces.length}, name, VM — Enter: prev WS):`,
      (val) => {
        const curScr = currentScreen();
        const curSs = getScreenState(curScr);
        if (!curScr || !curSs) return;
        const focusedVm = getFocusedVirtualMonitor(curSs);
        const curWsIdx = focusedVm ? focusedVm.wsIndex : curSs.activeWsIndex;
        let targetWsIdx = null;
        if (!val) {
          if (curSs.prevWsIndex !== null && curSs.prevWsIndex !== curWsIdx) {
            targetWsIdx = curSs.prevWsIndex;
          } else {
            notifyToast("No previous workspace to send to", 1.3);
            return;
          }
        } else {
          const matchedWs = findWorkspaceByQuery(curSs.workspaces, val);
          if (matchedWs) {
            targetWsIdx = matchedWs.index;
          } else {
            const matchedVm = findVirtualMonitorByQuery(curSs, val);
            if (matchedVm) {
              targetWsIdx = matchedVm.wsIndex;
            }
          }
        }
        if (targetWsIdx === null) {
          notifyToast(`No workspace or VM matching "${val}"`, 1.4);
          return;
        }
        hlwmMoveFocusedWindowToWorkspace(targetWsIdx);
      },
      { allowEmptyCommit: true, renderSubPanel: buildSendToWorkspacePanel }
    );
  }
  var registeredWindowHotkeys = [];
  function saveWindowKeybindsToStorage() {
    saveUserPrefs();
  }
  function resolveWindowHashForKeybind(kb) {
    if (kb.winHash && STATE.windows[kb.winHash]?.win) {
      return kb.winHash;
    }
    const allHashes = Object.keys(STATE.windows).map(Number).filter((h) => Boolean(STATE.windows[h]?.win));
    const ordered = [
      ...STATE.focusHistory.filter((h) => Boolean(STATE.windows[h]?.win)),
      ...allHashes.filter((h) => !STATE.focusHistory.includes(h))
    ];
    const appLower = kb.appName.toLowerCase();
    const titleLower = (kb.title || "").toLowerCase();
    const matchesApp = (h) => {
      const meta = STATE.windows[h];
      if (!meta) return false;
      if (kb.bundleId && meta.bundleId && meta.bundleId === kb.bundleId) return true;
      return (meta.appName || "").toLowerCase() === appLower;
    };
    if (titleLower) {
      const exact = ordered.find(
        (h) => matchesApp(h) && (STATE.windows[h]?.rawTitle || STATE.windows[h]?.title || "").toLowerCase() === titleLower
      );
      if (exact) return exact;
      const partial = ordered.find((h) => {
        if (!matchesApp(h)) return false;
        const t = (STATE.windows[h]?.rawTitle || STATE.windows[h]?.title || "").toLowerCase();
        return t.includes(titleLower) || titleLower.includes(t);
      });
      if (partial) return partial;
    }
    return ordered.find(matchesApp) || null;
  }
  function resolveAllWindowHashesForClass(kb) {
    const appLower = kb.appName.toLowerCase();
    const matches = [];
    for (const hStr of Object.keys(STATE.windows)) {
      const h = Number(hStr);
      const meta = STATE.windows[h];
      if (!meta || !meta.win) continue;
      const isSameApp = kb.bundleId && meta.bundleId && meta.bundleId === kb.bundleId || (meta.appName || "").toLowerCase() === appLower;
      if (!isSameApp) continue;
      const loc = findWindowLocation(h);
      const wsOrder = loc && loc.type === "workspace" ? loc.workspace.index : loc && loc.type === "floating_frame" && !loc.isScratchpad && loc.workspace ? loc.workspace.index : loc && (loc.type === "scratchpad" || loc.type === "floating_frame" && loc.isScratchpad) ? 1e3 : 2e3;
      matches.push({ hash: h, wsOrder });
    }
    matches.sort((a, b) => a.wsOrder - b.wsOrder || a.hash - b.hash);
    return matches.map((m) => m.hash);
  }
  function executeWindowKeybind(spec) {
    if (STATE.wmPaused || STATE.hotkeysPassthrough || STATE.promptModal || STATE.helpSearchModal) return;
    const matching = STATE.windowKeybinds.filter((k) => k.spec === spec);
    if (matching.length === 0) return;
    const scr = currentScreen();
    const fsTargets = scr ? getFullScreenTargetsForScreen(scr) : [];
    const resolved = [];
    const seenWinHashes = /* @__PURE__ */ new Set();
    const seenFsHashes = /* @__PURE__ */ new Set();
    for (const kb of matching) {
      if (kb.matchClass) {
        const classHashes = resolveAllWindowHashesForClass(kb);
        for (const h2 of classHashes) {
          if (!seenWinHashes.has(h2)) {
            seenWinHashes.add(h2);
            resolved.push({ type: "win", hash: h2, kb });
          }
        }
        for (const ft of fsTargets) {
          if ((ft.entry.appName || "").toLowerCase() === kb.appName.toLowerCase() && !seenFsHashes.has(ft.spaceHash)) {
            seenFsHashes.add(ft.spaceHash);
            resolved.push({ type: "fs", spaceHash: ft.spaceHash, target: ft, kb });
          }
        }
        continue;
      }
      const h = resolveWindowHashForKeybind(kb);
      if (h !== null && !seenWinHashes.has(h)) {
        seenWinHashes.add(h);
        kb.winHash = h;
        resolved.push({ type: "win", hash: h, kb });
        continue;
      }
      const fsMatch = fsTargets.find(
        (ft) => (ft.entry.appName || "").toLowerCase() === kb.appName.toLowerCase()
      );
      if (fsMatch && !seenFsHashes.has(fsMatch.spaceHash)) {
        seenFsHashes.add(fsMatch.spaceHash);
        resolved.push({ type: "fs", spaceHash: fsMatch.spaceHash, target: fsMatch, kb });
      }
    }
    if (resolved.length === 0) {
      const names = Array.from(new Set(matching.map((m) => m.appName))).join(", ");
      notifyToast(`Not open: ${names}`, 1.2);
      return;
    }
    let curFocusedHash = null;
    let curFsHash = null;
    try {
      const curSpace = scr?.currentSpace();
      if (curSpace && curSpace.isFullScreen()) {
        curFsHash = Number(curSpace.hash()) || null;
      } else {
        const fw = Window.focused() || getActiveContextWindow();
        if (fw) curFocusedHash = Number(fw.hash()) || null;
      }
    } catch (e) {
    }
    let curIdx = -1;
    if (curFsHash !== null) {
      curIdx = resolved.findIndex((r) => r.type === "fs" && r.spaceHash === curFsHash);
    } else if (curFocusedHash !== null) {
      curIdx = resolved.findIndex((r) => r.type === "win" && r.hash === curFocusedHash);
    }
    const nextIdx = curIdx >= 0 ? (curIdx + 1) % resolved.length : 0;
    const chosen = resolved[nextIdx];
    if (chosen.type === "win") {
      focusWindowByHash(chosen.hash);
    } else if (scr) {
      focusFullScreenTarget(chosen.target, scr);
    }
  }
  function syncWindowKeybindings(restoreDefaultKeys = true) {
    const hadPrev = registeredWindowHotkeys.length > 0;
    while (registeredWindowHotkeys.length > 0) {
      const kh = registeredWindowHotkeys.pop();
      if (kh) {
        try {
          Key.off(kh);
        } catch (e) {
        }
      }
    }
    if (STATE.wmPaused || STATE.hotkeysPassthrough || STATE.promptModal || STATE.helpSearchModal) return;
    if (restoreDefaultKeys && hadPrev) {
      for (const kh of STATE.managedKeys) {
        try {
          kh.disable();
          kh.enable();
        } catch (e) {
        }
      }
    }
    const registeredSpecs = /* @__PURE__ */ new Set();
    for (const kb of STATE.windowKeybinds) {
      if (registeredSpecs.has(kb.spec)) continue;
      registeredSpecs.add(kb.spec);
      try {
        const kh = Key.on(kb.key, kb.mods, () => {
          if (STATE.wmPaused || STATE.hotkeysPassthrough || STATE.promptModal || STATE.helpSearchModal) return;
          executeWindowKeybind(kb.spec);
        });
        if (kh) registeredWindowHotkeys.push(kh);
      } catch (e) {
      }
    }
  }
  function describeWindowKeybindLocation(kb) {
    const h = resolveWindowHashForKeybind(kb);
    if (h === null) return "not open";
    const loc = findWindowLocation(h);
    if (!loc) return "floating";
    if (loc.type === "scratchpad" || loc.type === "floating_frame" && loc.isScratchpad) {
      return loc.type === "floating_frame" ? "Scratchpad (float)" : "Scratchpad";
    }
    if (loc.type === "floating_frame" && loc.workspace) {
      const vm = loc.screenState.virtualMonitors.find((v) => v.wsIndex === loc.workspace.index);
      return vm ? `${vm.name}:${loc.workspace.name} (float)` : `${loc.workspace.name} (float)`;
    }
    if (loc.type === "workspace") {
      const vm = loc.screenState.virtualMonitors.find((v) => v.wsIndex === loc.workspace.index);
      return vm ? `${vm.name}:${loc.workspace.name}` : loc.workspace.name;
    }
    return "floating";
  }
  function getOrderedWindowKeybinds() {
    const specOrder = [];
    const bySpec = /* @__PURE__ */ new Map();
    for (const kb of STATE.windowKeybinds) {
      if (!bySpec.has(kb.spec)) {
        specOrder.push(kb.spec);
        bySpec.set(kb.spec, []);
      }
      bySpec.get(kb.spec).push(kb);
    }
    const result = [];
    let num = 1;
    for (const spec of specOrder) {
      const group = bySpec.get(spec);
      group.forEach((kb, idx) => {
        result.push({ kb, num: num++, groupIndex: idx, groupSize: group.length });
      });
    }
    return result;
  }
  function fuzzyMatch(text, query) {
    const t = text.toLowerCase();
    const q = query.toLowerCase();
    if (t.includes(q)) return true;
    let qi = 0;
    for (let ti = 0; ti < t.length && qi < q.length; ti++) {
      if (t[ti] === q[qi]) qi++;
    }
    return qi === q.length;
  }
  function buildWindowKeybindsPanel(query) {
    const rawQ = (query || "").trim();
    const lines = ["─── App / Window Shortcuts (CTRL+ALTMETA+K) ───"];
    if (STATE.windowKeybinds.length === 0) {
      lines.push('  (No app/window shortcuts yet — type a vim key like "c-s-1", "a-e", or "m-1")');
    } else {
      const ordered = getOrderedWindowKeybinds();
      const rmMatch = rawQ.match(/^(?:unkeybind|ukb|rm|del|delete|unbind)\s*(.*)$/i);
      const filterPart = rmMatch ? rmMatch[1].trim() : rawQ;
      const filterTokens = filterPart ? filterPart.split(/[\s,]+/).filter(Boolean) : [];
      const allNumericTokens = rmMatch !== null && filterTokens.length > 0 && filterTokens.every((tok) => /^\d+$/.test(tok));
      const selectedNums = allNumericTokens ? new Set(filterTokens.map((tok) => parseInt(tok, 10))) : null;
      let shown = 0;
      for (const item of ordered) {
        const { kb, num, groupIndex, groupSize } = item;
        const keyCol = groupIndex === 0 ? kb.spec.padEnd(9, " ") : "  ↳".padEnd(9, " ");
        const sharedTag = groupSize > 1 ? ` (${groupIndex + 1}/${groupSize})` : "";
        const mark = selectedNums && selectedNums.has(num) ? "✗" : " ";
        let descPart;
        let locLabel;
        if (kb.matchClass) {
          const openCount = resolveAllWindowHashesForClass(kb).length;
          locLabel = openCount > 0 ? `${openCount} open` : "not open";
          descPart = `[CLASS] ${kb.appName}`;
        } else {
          locLabel = describeWindowKeybindLocation(kb);
          const titlePart = kb.title && kb.title !== kb.appName ? ` — ${kb.title.slice(0, 22)}` : "";
          descPart = `${kb.appName}${titlePart}`;
        }
        const entry = `${mark} ${String(num).padStart(2, " ")} │ ${keyCol} → ${descPart} [${locLabel}]${sharedTag}`;
        const searchable = `${num} ${kb.spec} ${kb.matchClass ? "class" : ""} ${kb.appName} ${kb.title || ""} ${locLabel}`;
        if (!filterPart || allNumericTokens || fuzzyMatch(searchable, filterPart)) {
          lines.push(entry);
          shown++;
        }
      }
      if (shown === 0) {
        lines.push(`  (No existing shortcuts matching "${filterPart}")`);
      }
    }
    lines.push(
      "─── Commands ───",
      "  [keybind|kb] <key>        : Bind current window (shared keys cycle on repeat)",
      "  [keybind|kb] class <key>  : Bind ALL windows of current app class (e.g. class f12)",
      "  unkeybind|ukb <# # ...>   : Remove by running number(s) (also supports rm)",
      "  unkeybind|ukb [class] <k> : Remove by key, class, or fuzzy app match",
      "  clear                     : Remove all app/window shortcuts"
    );
    return lines.join("\n");
  }
  function queryBindWindowKeybind() {
    const win = getActiveContextWindow() || Window.focused();
    let appName = "Window";
    let bundleId = null;
    let title = "";
    let winHash = null;
    if (win) {
      winHash = Number(win.hash()) || null;
      const meta = winHash ? STATE.windows[winHash] : null;
      if (meta) {
        appName = meta.appName || "Window";
        bundleId = meta.bundleId || null;
        title = meta.rawTitle || meta.title || "";
      } else {
        try {
          const app = win.app();
          if (app) {
            appName = app.name() || "Window";
            bundleId = app.bundleIdentifier() || null;
          }
          title = safeWindowTitle(win);
        } catch (e) {
        }
      }
    }
    const label = title && title !== appName ? `${appName} — ${title.slice(0, 18)}` : appName;
    openInputPrompt(
      `Keybind → "${label}" (c-a-s-m-key | rm <key> | clear):`,
      (val) => {
        if (!val) return;
        const parts = val.split(/\s+/);
        const cmd = parts[0].toLowerCase();
        if (cmd === "clear") {
          const count = STATE.windowKeybinds.length;
          STATE.windowKeybinds = [];
          syncWindowKeybindings(true);
          saveWindowKeybindsToStorage();
          notifyToast(`Cleared ${count} app/window shortcut${count === 1 ? "" : "s"}`, 1.3);
          return;
        }
        if (cmd === "unkeybind" || cmd === "ukb" || cmd === "rm" || cmd === "del" || cmd === "delete" || cmd === "unbind") {
          const rmRest = parts.slice(1).join(" ").trim();
          const rmTokens = rmRest ? rmRest.split(/[\s,]+/).filter(Boolean) : [];
          if (rmTokens.length === 0) {
            notifyToast("Usage: rm <#|key> [app] (e.g. rm 1 2 3, rm a-b, rm a-b Safari)", 1.6);
            return;
          }
          if (rmTokens.every((tok) => /^\d+$/.test(tok))) {
            const ordered = getOrderedWindowKeybinds();
            const numSet = new Set(rmTokens.map((tok) => parseInt(tok, 10)));
            const toRemove = new Set(
              ordered.filter((item) => numSet.has(item.num)).map((item) => item.kb)
            );
            if (toRemove.size === 0) {
              notifyToast(`No shortcut at #${rmTokens.join(", #")}`, 1.4);
              return;
            }
            STATE.windowKeybinds = STATE.windowKeybinds.filter((kb) => !toRemove.has(kb));
            syncWindowKeybindings(true);
            saveWindowKeybindsToStorage();
            notifyToast(
              `Removed ${toRemove.size} shortcut${toRemove.size === 1 ? "" : "s"}`,
              1.3
            );
            return;
          }
          const rawRmArgs = parts.slice(1);
          const classOnly = rawRmArgs.some((a) => a.toLowerCase() === "class");
          const rmArgs = rawRmArgs.filter((a) => a.toLowerCase() !== "class");
          const before = STATE.windowKeybinds.length;
          if (classOnly && rmArgs.length === 0) {
            STATE.windowKeybinds = STATE.windowKeybinds.filter((kb) => !kb.matchClass);
          } else {
            const parsedFirst = parseVimKeySpec(rmArgs[0]);
            const targetSpec = parsedFirst ? parsedFirst.spec : rmArgs[0].toLowerCase();
            const appFilter = rmArgs.slice(1).join(" ").trim().toLowerCase();
            if (appFilter) {
              STATE.windowKeybinds = STATE.windowKeybinds.filter(
                (kb) => !((!classOnly || kb.matchClass) && kb.spec === targetSpec && fuzzyMatch(`${kb.appName} ${kb.title || ""}`, appFilter))
              );
            } else {
              const rawTarget = rmArgs.join(" ").trim().toLowerCase();
              STATE.windowKeybinds = STATE.windowKeybinds.filter(
                (kb) => !((!classOnly || kb.matchClass) && (kb.spec === targetSpec || fuzzyMatch(`${kb.appName} ${kb.title || ""}`, rawTarget)))
              );
            }
          }
          if (STATE.windowKeybinds.length === before) {
            notifyToast(`No shortcut matching "${rawRmArgs.join(" ")}"`, 1.4);
            return;
          }
          const removedCount = before - STATE.windowKeybinds.length;
          syncWindowKeybindings(true);
          saveWindowKeybindsToStorage();
          notifyToast(
            `Removed ${removedCount} ${classOnly ? "class " : ""}shortcut${removedCount === 1 ? "" : "s"}`,
            1.3
          );
          return;
        }
        if (!win) {
          notifyToast("No active window to bind", 1.3);
          return;
        }
        const bindParts = (cmd === "keybind" || cmd === "kb") && parts.length >= 2 ? parts.slice(1) : parts;
        let isClassBind = false;
        let rawKeySpec = bindParts.join(" ").trim();
        if (bindParts.length >= 2 && bindParts[0].toLowerCase() === "class") {
          isClassBind = true;
          rawKeySpec = bindParts.slice(1).join(" ").trim();
        } else if (bindParts.length >= 2 && bindParts[bindParts.length - 1].toLowerCase() === "class") {
          isClassBind = true;
          rawKeySpec = bindParts.slice(0, -1).join(" ").trim();
        }
        const parsed = parseVimKeySpec(rawKeySpec);
        if (!parsed) {
          notifyToast(`Invalid key spec "${rawKeySpec}" (e.g. f12, c-s-1, a-e, m-1)`, 1.8);
          return;
        }
        const isSameTarget = (kb) => {
          if (kb.spec !== parsed.spec) return false;
          const sameApp = bundleId && kb.bundleId && kb.bundleId === bundleId || kb.appName.toLowerCase() === appName.toLowerCase();
          if (isClassBind) {
            return Boolean(kb.matchClass) && sameApp;
          }
          if (kb.matchClass) return false;
          if (winHash && kb.winHash && kb.winHash === winHash) return true;
          return sameApp && (kb.title || "").toLowerCase() === (title || "").toLowerCase();
        };
        STATE.windowKeybinds = STATE.windowKeybinds.filter((kb) => !isSameTarget(kb));
        STATE.windowKeybinds.push({
          spec: parsed.spec,
          key: parsed.key,
          mods: parsed.mods,
          appName,
          bundleId,
          title: isClassBind ? "" : title,
          winHash: isClassBind ? null : winHash,
          matchClass: isClassBind
        });
        const sharedCount = STATE.windowKeybinds.filter((kb) => kb.spec === parsed.spec).length;
        syncWindowKeybindings(true);
        saveWindowKeybindsToStorage();
        notifyToast(
          isClassBind ? `Bound ${parsed.spec} → [CLASS] ${appName}${sharedCount > 1 ? ` (${sharedCount} shared)` : ""}` : sharedCount > 1 ? `Bound ${parsed.spec} → ${appName} (${sharedCount} shared — tap to cycle)` : `Bound ${parsed.spec} → ${appName}`,
          1.4
        );
      },
      { renderSubPanel: buildWindowKeybindsPanel }
    );
  }
  var WS_MENU_COMMANDS = [
    `Enter / Tab / ${META_LABEL}+F9 : Switch to previous workspace / full-screen app`,
    "1..N | <name>          : Switch to workspace by number, name, or FS app",
    '<#>:Name               : Rename workspace (1-10 keeps "WS #:", empty resets)',
    "cr [name]              : Create new workspace (WS 11, WS 12, ... or custom name)",
    "rm [#|name]            : Remove extra workspace (11+ only; 1-10 protected)",
    "restore                : Restore saved Virtual Monitors & monitor layout"
  ];
  var WS_MENU_OPTION_HELP = {
    cr: "Create a new dynamic workspace (WS 11+, optional custom name)",
    create: "Create a new dynamic workspace (WS 11+, optional custom name)",
    rm: "Remove dynamic workspace (11+ only; WS 1-10 are protected)",
    del: "Remove dynamic workspace (11+ only; WS 1-10 are protected)",
    delete: "Remove dynamic workspace (11+ only; WS 1-10 are protected)",
    restore: "Restore saved Virtual Monitors & monitor layout"
  };
  function buildWorkspaceMenuPanel(query) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    const q = (query || "").trim().toLowerCase();
    const parts = q.split(/\s+/).filter(Boolean);
    const cmdTok = parts[0] || "";
    const lines = ["─── Renamed & Extra Workspaces ───"];
    if (ss) {
      const focusedVm = getFocusedVirtualMonitor(ss);
      const activeWsIdx = focusedVm ? focusedVm.wsIndex : ss.activeWsIndex;
      const interesting = ss.workspaces.filter(
        (ws) => ws.index >= CONFIG.NUM_WORKSPACES || ws.name !== `WS ${ws.index + 1}`
      );
      if (interesting.length === 0) {
        lines.push('  (None yet — use "2:Code" to rename or "cr [name]" to create WS 11+)');
      } else {
        for (const ws of interesting) {
          const num = ws.index + 1;
          const winCount = getLeafFrames(ws.root).reduce((sum, f) => sum + f.tabs.length, 0);
          const vmOwner = ss.virtualMonitors.find((v) => v.visible && v.wsIndex === ws.index);
          const isActive = ws.index === activeWsIdx;
          const marker = isActive ? "▶" : " ";
          const tag = vmOwner ? ` [${vmOwner.name}]` : ws.index === ss.activeWsIndex ? " [Physical]" : "";
          const entry = `${marker} ${String(num).padStart(2, " ")} │ ${ws.name} (${winCount} win)${tag}`;
          if (!q || entry.toLowerCase().includes(q)) {
            lines.push(entry);
          }
        }
      }
    }
    lines.push("─── Commands (Tab to complete options) ───");
    if (cmdTok && WS_MENU_OPTION_HELP[cmdTok]) {
      lines.push(`  > ${cmdTok} : ${WS_MENU_OPTION_HELP[cmdTok]}`);
    } else if (/^\d+\s*:/.test(q)) {
      lines.push('  > <#>:<Name> : Rename workspace (empty after ":" resets to WS #)');
    }
    const filteredCmds = q ? WS_MENU_COMMANDS.filter((c) => c.toLowerCase().includes(cmdTok || q)) : WS_MENU_COMMANDS;
    if (filteredCmds.length > 0) {
      lines.push(...filteredCmds.map((c) => `  ${c}`));
    } else if (!WS_MENU_OPTION_HELP[cmdTok]) {
      lines.push("  (Press Enter to match workspace / FS app or run command)");
    }
    return lines.join("\n");
  }
  function findWorkspaceByQuery(workspaces, query) {
    const trimmed = query.trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) {
      const num = parseInt(trimmed, 10);
      if (!isNaN(num) && num >= 1 && num <= workspaces.length) {
        return workspaces[num - 1];
      }
    }
    const q = trimmed.toLowerCase();
    const stripPrefix = (name) => name.replace(/^ws\s*\d+\s*:\s*/i, "").trim().toLowerCase();
    return workspaces.find((ws) => ws.name.toLowerCase() === q || stripPrefix(ws.name) === q) || workspaces.find((ws) => ws.name.toLowerCase().startsWith(q) || stripPrefix(ws.name).startsWith(q)) || workspaces.find((ws) => ws.name.toLowerCase().includes(q)) || null;
  }
  function queryWorkspace() {
    if (STATE.promptModal && activePromptKind === "workspace") {
      closeActiveInputPrompt();
      switchToPreviousWorkspaceOrFullScreen();
      return;
    }
    openInputPrompt(
      `Workspace (1-N, name, "2:Name", cr [name], rm [#|name], Enter/${META_LABEL}+F9: prev):`,
      (val) => {
        if (!val) {
          switchToPreviousWorkspaceOrFullScreen();
          return;
        }
        const scr = currentScreen();
        const ss = getScreenState(scr);
        if (!scr || !ss) return;
        const parts = val.split(/\s+/);
        const cmd = parts[0].toLowerCase();
        const rest = parts.slice(1).join(" ").trim();
        if (cmd === "cr" || cmd === "create") {
          createDynamicWorkspace(rest || void 0);
          return;
        }
        if (cmd === "restore") {
          restoreSavedVirtualMonitors();
          return;
        }
        if (cmd === "rm" || cmd === "del" || cmd === "delete") {
          const focusedVm = getFocusedVirtualMonitor(ss);
          const activeIdx = focusedVm ? focusedVm.wsIndex : ss.activeWsIndex;
          const target = rest ? findWorkspaceByQuery(ss.workspaces, rest) : ss.workspaces[activeIdx];
          if (!target) {
            notifyToast(`No workspace matching "${rest}"`, 1.4);
            return;
          }
          removeDynamicWorkspace(target.index);
          return;
        }
        const renameMatch = val.match(/^(\d+)\s*:\s*(.*)$/);
        if (renameMatch) {
          const num = parseInt(renameMatch[1], 10);
          if (!isNaN(num) && num >= 1 && num <= ss.workspaces.length) {
            const newName = renameMatch[2].trim();
            ss.workspaces[num - 1].name = formatWorkspaceDisplayName(num, newName);
            let onFullScreen = false;
            try {
              const curSpace = scr.currentSpace();
              onFullScreen = Boolean(curSpace && curSpace.isFullScreen());
            } catch (e) {
            }
            const focusedVm = getFocusedVirtualMonitor(ss);
            const curActiveIdx = focusedVm ? focusedVm.wsIndex : ss.activeWsIndex;
            if (!onFullScreen && curActiveIdx === num - 1) {
              renderPersistentHUD(scr);
              renderFrameTabBars(scr);
            } else {
              switchToWorkspace(num - 1);
            }
            return;
          }
        }
        if (/^\d+$/.test(val)) {
          const num = parseInt(val, 10);
          if (!isNaN(num) && num >= 1 && num <= ss.workspaces.length) {
            switchToWorkspace(num - 1);
            return;
          }
        }
        const q = val.toLowerCase();
        const wsMatch = findWorkspaceByQuery(ss.workspaces, val);
        if (wsMatch) {
          switchToWorkspace(wsMatch.index);
          return;
        }
        const screensToSearch = [scr].concat(Screen.all().filter((s) => s.identifier() !== scr.identifier()));
        let bestFs = null;
        for (const s of screensToSearch) {
          const fsTargets = getFullScreenTargetsForScreen(s);
          for (const ft of fsTargets) {
            const appLower = (ft.entry.appName || "").toLowerCase();
            const titleLower = (ft.entry.title || "").toLowerCase();
            const hay = `${appLower} ${titleLower}`.trim();
            let rank = 99;
            if (appLower === q || titleLower === q) rank = 0;
            else if (appLower.startsWith(q) || titleLower.startsWith(q)) rank = 1;
            else if (hay.includes(q)) rank = 2;
            if (rank < 99 && (!bestFs || rank < bestFs.rank)) {
              bestFs = { target: ft, screen: s, rank };
              if (rank === 0) break;
            }
          }
          if (bestFs && bestFs.rank === 0) break;
        }
        if (bestFs) {
          focusFullScreenTarget(bestFs.target, bestFs.screen);
          return;
        }
        notifyToast(`No workspace or full-screen app matching "${val}"`, 1.5);
      },
      {
        allowEmptyCommit: true,
        customTab: true,
        kind: "workspace",
        renderSubPanel: buildWorkspaceMenuPanel,
        doubleTapKeys: getActiveKeysForAction("ws_menu", "f9", CONFIG.MOD),
        onDoubleTap: () => switchToPreviousWorkspaceOrFullScreen(),
        onSetup: (api) => {
          let compMatches = [];
          let compIdx = -1;
          api.onUserEdit(() => {
            compMatches = [];
            compIdx = -1;
          });
          const completeWs = (dir) => {
            const cur = api.getText();
            if (!cur.trim() && dir > 0 && compMatches.length === 0) {
              api.commit("tab");
              return;
            }
            if (compMatches.length > 0 && compIdx >= 0) {
              compIdx = (compIdx + dir + compMatches.length) % compMatches.length;
              api.setText(compMatches[compIdx]);
              return;
            }
            const q = cur.trim().toLowerCase();
            const pool = ["cr ", "rm ", "restore"];
            const ss = getScreenState(currentScreen());
            if (ss) {
              for (const ws of ss.workspaces) {
                if (ws.index >= CONFIG.NUM_WORKSPACES || ws.name !== `WS ${ws.index + 1}`) {
                  const stripped = ws.name.replace(/^ws\s*\d+\s*:\s*/i, "").trim();
                  if (stripped && !pool.includes(stripped)) pool.push(stripped);
                }
              }
            }
            const matches = pool.filter((p) => p.toLowerCase().startsWith(q));
            if (matches.length === 0) return;
            compMatches = matches;
            compIdx = dir > 0 ? 0 : matches.length - 1;
            api.setText(compMatches[compIdx]);
          };
          api.bindKey("tab", [], () => completeWs(1));
          api.bindKey("tab", ["shift"], () => completeWs(-1));
        }
      }
    );
  }
  var VM_MENU_COMMANDS = [
    "Enter / Tab              : Toggle focus Physical ↔ last VM",
    "cr [name]                : Create overlapping Virtual Monitor (optional name)",
    "<name> | <#> | physical  : Focus / show matching VM (or 0/physical/main)",
    "size <w%> [h%]           : Resize overlapping VM box (min 20, max 100)",
    "pos <x%> <y%>            : Move overlapping VM box top-left (min 0, max 80)",
    "pin [name] | unpin [name]: Toggle/clear content-pin 📌 on VM (locks its WS)",
    "bind [ws#]               : Pin active VM visibility to host WS (default: current WS)",
    "unbind [name]            : Unbind VM from host WS (make Global again)",
    "keybind|kb [show|hide|toggle] [vm] <key> : Bind key to VM (default: toggle)",
    "unkeybind|ukb [vm] [key] : Remove one or all keybinds from VM",
    "hide [name]              : Hide active (or named) VM & park its workspace",
    "show [name]              : Show & focus hidden VM",
    "rm [name]                : Remove active (or named) VM",
    '<#>:Name | rename <Name> : Rename VM (empty after ":" resets to VM#)',
    "restore                  : Restore saved Virtual Monitors & monitor layout"
  ];
  var VM_MENU_OPTION_HELP = {
    cr: "Create overlapping Virtual Monitor (optional custom name)",
    create: "Create overlapping Virtual Monitor (optional custom name)",
    physical: "Focus Physical Monitor (0 / main)",
    main: "Focus Physical Monitor (0 / physical)",
    size: "Resize active VM box: size <w%> [h%] (min 20, max 100)",
    pos: "Move active VM box top-left: pos <x%> <y%> (min 0, max 80)",
    pin: "Pin VM content to its current workspace (locks WS on VM)",
    unpin: "Unpin VM content (allows switching WS on VM)",
    bind: "Bind VM visibility to host WS: bind [ws#] (default: current WS)",
    unbind: "Unbind VM from host WS (make Global across all workspaces)",
    keybind: "Bind key to VM: kb [show|hide|toggle|clear] [vm] <key>",
    kb: "Bind key to VM: kb [show|hide|toggle|clear] [vm] <key>",
    unkeybind: "Remove one or all keybinds from VM: ukb [vm] [key]",
    ukb: "Remove one or all keybinds from VM: ukb [vm] [key]",
    hide: "Hide active (or named) VM & park its workspace",
    show: "Show & focus hidden VM",
    rm: "Remove active (or named) VM",
    del: "Remove active (or named) VM",
    delete: "Remove active (or named) VM",
    rename: "Rename active VM (or use <#>:Name; empty resets to VM#)",
    restore: "Restore saved Virtual Monitors & monitor layout"
  };
  var VM_KB_SUB_HELP = {
    show: "Bind key to show & focus the VM",
    hide: "Bind key to hide the VM & park its workspace",
    toggle: "Bind key to toggle VM visibility/focus (default)",
    clear: "Clear one or all keybinds on the VM"
  };
  function buildVirtualMonitorMenuPanel(query) {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    const q = (query || "").trim().toLowerCase();
    const parts = q.split(/\s+/).filter(Boolean);
    const cmdTok = parts[0] || "";
    const subTok = parts[1] || "";
    const lines = ["─── Available Monitors ───"];
    if (ss) {
      const focusedVm = getFocusedVirtualMonitor(ss);
      const physWs = ss.workspaces[ss.activeWsIndex];
      const physWsName = physWs ? physWs.name : `WS ${ss.activeWsIndex + 1}`;
      const physMarker = !focusedVm ? "▶" : " ";
      const physGeom = ss.physicalBox ? `tiled ${Math.round(ss.physicalBox.w * 100)}×${Math.round(ss.physicalBox.h * 100)}%` : "100%";
      lines.push(`${physMarker} 0 │ Physical   (${physWsName})  [${!focusedVm ? "focused" : "visible"} · ${physGeom}]`);
      if (ss.virtualMonitors.length === 0) {
        lines.push('    (No Virtual Monitors yet — type "cr" or "cr <name>" to create one)');
      } else {
        ss.virtualMonitors.forEach((vm, idx) => {
          const vmWs = ss.workspaces[vm.wsIndex];
          const wsName = vmWs ? vmWs.name : `WS ${vm.wsIndex + 1}`;
          const isFocused = Boolean(focusedVm && focusedVm.id === vm.id);
          const marker = isFocused ? "▶" : " ";
          const pinTag = vm.pinned ? "📌 " : "";
          const boundTag = vm.boundWsIndex !== void 0 && vm.boundWsIndex !== null ? ` @WS${vm.boundWsIndex + 1}` : "";
          const activeHere = isVirtualMonitorActiveForCurrentWs(vm, ss);
          const status = !vm.visible ? "hidden" : !activeHere ? `bound @WS${(vm.boundWsIndex ?? 0) + 1}` : `${isFocused ? "focused" : "visible"} · ${Math.round(vm.box.w * 100)}×${Math.round(vm.box.h * 100)}% @ ${Math.round(vm.box.x * 100)},${Math.round(vm.box.y * 100)}%`;
          const kbSummary = formatVmKeybindsSummary(vm);
          const kbPart = kbSummary ? `  ⌨ ${kbSummary}` : "";
          const entry = `${marker} ${idx + 1} │ ${(pinTag + vm.name + boundTag).padEnd(14, " ")} (${wsName})  [${status}]${kbPart}`;
          if (!q || entry.toLowerCase().includes(q)) {
            lines.push(entry);
          }
        });
      }
    }
    lines.push("─── Commands (Tab to complete options) ───");
    if ((cmdTok === "kb" || cmdTok === "keybind") && subTok && VM_KB_SUB_HELP[subTok]) {
      lines.push(`  > ${cmdTok} ${subTok} : ${VM_KB_SUB_HELP[subTok]}`);
    } else if (cmdTok && VM_MENU_OPTION_HELP[cmdTok]) {
      lines.push(`  > ${cmdTok} : ${VM_MENU_OPTION_HELP[cmdTok]}`);
    } else if (/^[^:]+:/.test(q)) {
      lines.push('  > <#>:<Name> : Rename VM (empty after ":" resets to VM#)');
    }
    const filteredCmds = q ? VM_MENU_COMMANDS.filter((c) => c.toLowerCase().includes(cmdTok || q)) : VM_MENU_COMMANDS;
    if (filteredCmds.length > 0) {
      lines.push(...filteredCmds.map((c) => `  ${c}`));
    } else if (!VM_MENU_OPTION_HELP[cmdTok]) {
      lines.push("  (Press Enter to match VM or run command)");
    }
    return lines.join("\n");
  }
  function queryVirtualMonitor() {
    if (STATE.promptModal && activePromptKind === "vm") {
      closeActiveInputPrompt();
      toggleFocusBetweenPhysicalAndLastVM();
      return;
    }
    openInputPrompt(
      "VM Menu (cr [name], name/#, size, pos, hide/show, rm, 1:Name — Enter: toggle):",
      (val) => {
        if (!val) {
          toggleFocusBetweenPhysicalAndLastVM();
          return;
        }
        const scr = currentScreen();
        const ss = getScreenState(scr);
        if (!scr || !ss) return;
        const lower = val.toLowerCase();
        const parts = val.split(/\s+/);
        const cmd = parts[0].toLowerCase();
        const rest = parts.slice(1).join(" ").trim();
        if (cmd === "cr" || cmd === "create") {
          createVirtualMonitor(void 0, rest || void 0);
          return;
        }
        if (cmd === "restore") {
          restoreSavedVirtualMonitors();
          return;
        }
        if (lower === "0" || lower === "physical" || lower === "main") {
          focusPhysicalMonitor(scr);
          notifyToast(`Focused Physical Monitor (${ss.workspaces[ss.activeWsIndex].name})`, 1.1);
          return;
        }
        if (cmd === "size") {
          const targetVm = getFocusedVirtualMonitor(ss) || ss.virtualMonitors.find((v) => v.visible) || null;
          if (!targetVm) {
            notifyToast("No visible Virtual Monitor to resize", 1.3);
            return;
          }
          const nums = parts.slice(1).map((p) => Number(p.replace(/%$/, ""))).filter((n) => !isNaN(n));
          if (nums.length < 1) {
            notifyToast("Usage: size <w%> [h%] (min 20, max 100)", 1.6);
            return;
          }
          setVirtualMonitorSize(targetVm, nums[0], nums.length >= 2 ? nums[1] : void 0);
          return;
        }
        if (cmd === "pos") {
          const targetVm = getFocusedVirtualMonitor(ss) || ss.virtualMonitors.find((v) => v.visible) || null;
          if (!targetVm) {
            notifyToast("No visible Virtual Monitor to move", 1.3);
            return;
          }
          const nums = parts.slice(1).map((p) => Number(p.replace(/%$/, ""))).filter((n) => !isNaN(n));
          if (nums.length < 2) {
            notifyToast("Usage: pos <x%> <y%> (min 0, max 80)", 1.6);
            return;
          }
          setVirtualMonitorPosition(targetVm, nums[0], nums[1]);
          return;
        }
        if (cmd === "keybind" || cmd === "kb") {
          const args = parts.slice(1);
          if (args.length === 0) {
            notifyToast("Usage: keybind [show|hide|toggle] [vm] <key> (e.g. c-s-f8, a-a, m-m)", 1.9);
            return;
          }
          const resolveDefaultVm = () => getFocusedVirtualMonitor(ss) || ss.virtualMonitors.find((v) => v.id === ss.lastVirtualMonitorId) || ss.virtualMonitors.find((v) => v.visible) || ss.virtualMonitors[0] || null;
          const sub = args[0].toLowerCase();
          if (sub === "clear" || sub === "rm" || sub === "del" || sub === "off") {
            const restArgs = args.slice(1);
            let targetVm2 = resolveDefaultVm();
            let specToRemove;
            if (restArgs.length >= 2) {
              targetVm2 = findVirtualMonitorByQuery(ss, restArgs[0]);
              specToRemove = restArgs[1];
            } else if (restArgs.length === 1) {
              const matchedVm = findVirtualMonitorByQuery(ss, restArgs[0]);
              if (matchedVm) {
                targetVm2 = matchedVm;
              } else {
                specToRemove = restArgs[0];
              }
            }
            if (!targetVm2) {
              notifyToast("No matching Virtual Monitor found", 1.4);
              return;
            }
            clearVirtualMonitorKeybinds(targetVm2, specToRemove, scr);
            return;
          }
          let action = "toggle";
          let idx = 0;
          if (sub === "show" || sub === "hide" || sub === "toggle") {
            action = sub;
            idx = 1;
          }
          const rem = args.slice(idx);
          if (rem.length === 0) {
            notifyToast(`Usage: keybind ${action} [vm] <key> (e.g. c-s-f8, a-a, m-m)`, 1.8);
            return;
          }
          let targetVm = resolveDefaultVm();
          let rawSpec = "";
          if (rem.length === 1) {
            rawSpec = rem[0];
          } else {
            const vmFirst = findVirtualMonitorByQuery(ss, rem[0]);
            if (vmFirst) {
              targetVm = vmFirst;
              rawSpec = rem[1];
            } else if (parseVimKeySpec(rem[0])) {
              rawSpec = rem[0];
              targetVm = findVirtualMonitorByQuery(ss, rem.slice(1).join(" "));
            } else {
              notifyToast(`No Virtual Monitor matching "${rem[0]}"`, 1.5);
              return;
            }
          }
          if (!targetVm) {
            notifyToast("No Virtual Monitor available to bind key", 1.4);
            return;
          }
          setVirtualMonitorKeybind(targetVm, action, rawSpec, scr);
          return;
        }
        if (cmd === "unkeybind" || cmd === "ukb") {
          const args = parts.slice(1);
          let targetVm = getFocusedVirtualMonitor(ss) || ss.virtualMonitors.find((v) => v.id === ss.lastVirtualMonitorId) || ss.virtualMonitors.find((v) => v.keybinds && v.keybinds.length > 0) || ss.virtualMonitors[0] || null;
          let specToRemove;
          if (args.length >= 2) {
            targetVm = findVirtualMonitorByQuery(ss, args[0]);
            specToRemove = args[1];
          } else if (args.length === 1) {
            const matchedVm = findVirtualMonitorByQuery(ss, args[0]);
            if (matchedVm) {
              targetVm = matchedVm;
            } else {
              specToRemove = args[0];
            }
          }
          if (!targetVm) {
            notifyToast("No matching Virtual Monitor found", 1.4);
            return;
          }
          clearVirtualMonitorKeybinds(targetVm, specToRemove, scr);
          return;
        }
        if (cmd === "pin" || cmd === "unpin") {
          const targetVm = rest ? findVirtualMonitorByQuery(ss, rest) : getFocusedVirtualMonitor(ss) || ss.virtualMonitors.find((v) => v.id === ss.lastVirtualMonitorId) || ss.virtualMonitors.find((v) => v.visible) || ss.virtualMonitors[0] || null;
          if (!targetVm) {
            notifyToast(rest ? `No Virtual Monitor matching "${rest}"` : "No Virtual Monitor to pin", 1.4);
            return;
          }
          togglePinVirtualMonitor(targetVm, cmd === "unpin" ? false : void 0, scr);
          return;
        }
        if (cmd === "bind") {
          const targetVm = getFocusedVirtualMonitor(ss) || ss.virtualMonitors.find((v) => v.id === ss.lastVirtualMonitorId) || ss.virtualMonitors.find((v) => v.visible) || null;
          if (!targetVm) {
            notifyToast("No Virtual Monitor to bind", 1.3);
            return;
          }
          let targetWsIdx = ss.activeWsIndex;
          if (rest) {
            const parsed = Number(rest.replace(/^ws\s*/i, ""));
            if (!isNaN(parsed) && parsed >= 1 && parsed <= ss.workspaces.length) {
              targetWsIdx = parsed - 1;
            } else {
              const wsMatch = ss.workspaces.find((w) => w.name.toLowerCase().includes(rest.toLowerCase()));
              if (wsMatch) {
                targetWsIdx = wsMatch.index;
              } else {
                notifyToast(`No workspace matching "${rest}"`, 1.4);
                return;
              }
            }
          }
          bindVirtualMonitorToWorkspace(targetVm, targetWsIdx, scr);
          return;
        }
        if (cmd === "unbind") {
          const targetVm = rest ? findVirtualMonitorByQuery(ss, rest) : getFocusedVirtualMonitor(ss) || ss.virtualMonitors.find((v) => v.boundWsIndex !== void 0 && v.boundWsIndex !== null) || ss.virtualMonitors[0] || null;
          if (!targetVm) {
            notifyToast(rest ? `No Virtual Monitor matching "${rest}"` : "No Virtual Monitor to unbind", 1.4);
            return;
          }
          bindVirtualMonitorToWorkspace(targetVm, null, scr);
          return;
        }
        if (cmd === "hide") {
          const targetVm = rest ? findVirtualMonitorByQuery(ss, rest) : getFocusedVirtualMonitor(ss) || ss.virtualMonitors.find((v) => v.visible) || null;
          if (!targetVm) {
            notifyToast(rest ? `No Virtual Monitor matching "${rest}"` : "No active Virtual Monitor to hide", 1.4);
            return;
          }
          hideVirtualMonitor(targetVm, scr);
          return;
        }
        if (cmd === "show") {
          const targetVm = rest ? findVirtualMonitorByQuery(ss, rest) : ss.virtualMonitors.find((v) => !v.visible) || ss.virtualMonitors[0] || null;
          if (!targetVm) {
            notifyToast(rest ? `No Virtual Monitor matching "${rest}"` : "No hidden Virtual Monitor to show", 1.4);
            return;
          }
          focusVirtualMonitor(targetVm, scr);
          return;
        }
        if (cmd === "rm" || cmd === "del" || cmd === "delete") {
          const targetVm = rest ? findVirtualMonitorByQuery(ss, rest) : getFocusedVirtualMonitor(ss) || ss.virtualMonitors[ss.virtualMonitors.length - 1] || null;
          if (!targetVm) {
            notifyToast(rest ? `No Virtual Monitor matching "${rest}"` : "No Virtual Monitor to remove", 1.4);
            return;
          }
          removeVirtualMonitor(targetVm, scr);
          return;
        }
        const renameColon = val.match(/^([^:]+)\s*:\s*(.*)$/);
        if (renameColon) {
          const targetVm = findVirtualMonitorByQuery(ss, renameColon[1]);
          if (targetVm) {
            renameVirtualMonitor(targetVm, renameColon[2], scr);
            return;
          }
        }
        if (cmd === "rename") {
          const targetVm = getFocusedVirtualMonitor(ss) || ss.virtualMonitors.find((v) => v.visible) || ss.virtualMonitors[0] || null;
          if (!targetVm) {
            notifyToast("No Virtual Monitor to rename", 1.3);
            return;
          }
          renameVirtualMonitor(targetVm, rest, scr);
          return;
        }
        const match = findVirtualMonitorByQuery(ss, val);
        if (match) {
          focusVirtualMonitor(match, scr);
          return;
        }
        notifyToast(`No Virtual Monitor or command matching "${val}"`, 1.5);
      },
      {
        allowEmptyCommit: true,
        customTab: true,
        kind: "vm",
        renderSubPanel: buildVirtualMonitorMenuPanel,
        doubleTapKeys: getActiveKeysForAction("vm_menu", "f8", CONFIG.MOD),
        onDoubleTap: () => toggleFocusBetweenPhysicalAndLastVM(),
        onSetup: (api) => {
          let compMatches = [];
          let compIdx = -1;
          api.onUserEdit(() => {
            compMatches = [];
            compIdx = -1;
          });
          const completeVm = (dir) => {
            const cur = api.getText();
            if (!cur.trim() && dir > 0 && compMatches.length === 0) {
              api.commit("tab");
              return;
            }
            if (compMatches.length > 0 && compIdx >= 0) {
              compIdx = (compIdx + dir + compMatches.length) % compMatches.length;
              api.setText(compMatches[compIdx]);
              return;
            }
            const trimmedStart = cur.replace(/^\s+/, "");
            const trailingSpace = /\s$/.test(trimmedStart);
            const parts = trimmedStart.trim().split(/\s+/).filter(Boolean);
            const cmd = (parts[0] || "").toLowerCase();
            let matches = [];
            if ((cmd === "kb" || cmd === "keybind") && (parts.length === 1 && trailingSpace || parts.length === 2 && !trailingSpace)) {
              const partial = parts.length === 2 ? parts[1].toLowerCase() : "";
              matches = ["toggle ", "show ", "hide ", "clear "].filter((s) => s.startsWith(partial)).map((s) => `${parts[0]} ${s}`);
            } else if (parts.length <= 1 && !trailingSpace) {
              const q = cmd;
              const pool = [
                "cr ",
                "physical",
                "size ",
                "pos ",
                "pin ",
                "unpin ",
                "bind ",
                "unbind ",
                "kb ",
                "ukb ",
                "hide ",
                "show ",
                "rm ",
                "rename ",
                "restore"
              ];
              const ss = getScreenState(currentScreen());
              if (ss) {
                for (const vm of ss.virtualMonitors) {
                  if (!pool.includes(vm.name)) pool.push(vm.name);
                }
              }
              matches = pool.filter((p) => p.toLowerCase().startsWith(q));
            } else {
              const partial = !trailingSpace ? parts[parts.length - 1].toLowerCase() : "";
              const prefix = (!trailingSpace ? parts.slice(0, -1) : parts).join(" ") + " ";
              const ss = getScreenState(currentScreen());
              if (ss) {
                matches = ss.virtualMonitors.map((v) => v.name).filter((n) => n.toLowerCase().startsWith(partial)).map((n) => `${prefix}${n}`);
              }
            }
            if (matches.length === 0) return;
            compMatches = matches;
            compIdx = dir > 0 ? 0 : matches.length - 1;
            api.setText(compMatches[compIdx]);
          };
          api.bindKey("tab", [], () => completeVm(1));
          api.bindKey("tab", ["shift"], () => completeVm(-1));
        }
      }
    );
  }
  function recordShellHistory(rawCmd) {
    const cmd = rawCmd.trim();
    if (!cmd) return;
    const idx = STATE.shellHistory.indexOf(cmd);
    if (idx >= 0) STATE.shellHistory.splice(idx, 1);
    STATE.shellHistory.unshift(cmd);
    if (STATE.shellHistory.length > 80) {
      STATE.shellHistory.length = 80;
    }
    saveUserPrefs();
  }
  function matchShellHistory(query) {
    if (!query) {
      const all = STATE.shellHistory.slice();
      return { all, prefix: all };
    }
    const qLow = query.toLowerCase();
    const prefix = [];
    const substr = [];
    for (const entry of STATE.shellHistory) {
      const eLow = entry.toLowerCase();
      if (eLow.startsWith(qLow)) {
        prefix.push(entry);
      } else if (eLow.includes(qLow)) {
        substr.push(entry);
      }
    }
    return { all: prefix.concat(substr), prefix };
  }
  function queryShellCommand() {
    let historyIndex = -1;
    let historyDraft = "";
    let historyMatches = [];
    let tabMatches = [];
    let tabIndex = -1;
    const renderShellHistoryPanel = (query) => {
      if (STATE.shellHistory.length === 0) return "";
      const isHistoryWalk = historyIndex >= 0 && historyMatches.length > 0;
      const isTabCycle = tabIndex >= 0 && tabMatches.length > 0;
      const items = isHistoryWalk ? historyMatches : isTabCycle ? tabMatches : matchShellHistory(query).all;
      const activeIdx = isHistoryWalk ? historyIndex : isTabCycle ? tabIndex : 0;
      const lines = [];
      if (isHistoryWalk) {
        const label = historyDraft ? ` matching "${historyDraft}"` : "";
        lines.push(`History (${historyIndex + 1}/${items.length})${label}:`);
      } else if (isTabCycle) {
        lines.push(`Completions (${tabIndex + 1}/${items.length}):`);
      } else if (query) {
        lines.push(
          items.length > 0 ? `Matching history (${items.length}):` : `No history match for "${query}"`
        );
      } else {
        lines.push(`Recent shell commands (${STATE.shellHistory.length}):`);
      }
      const maxVisible = 8;
      const start = items.length > maxVisible ? Math.max(0, Math.min(activeIdx - Math.floor(maxVisible / 2), items.length - maxVisible)) : 0;
      const end = Math.min(items.length, start + maxVisible);
      for (let i = start; i < end; i++) {
        const marker = i === activeIdx && (isHistoryWalk || isTabCycle || Boolean(query)) ? "> " : "  ";
        const entry = items[i].length > 88 ? `${items[i].slice(0, 85)}...` : items[i];
        lines.push(`${marker}${entry}`);
      }
      lines.push("--- Tab: complete  |  Up/Down: history  |  Enter: run  |  Esc: close ---");
      return lines.join("\n");
    };
    openInputPrompt(
      shellPromptTitle(),
      (cmd) => {
        recordShellHistory(cmd);
        runShell(cmd, (task) => {
          if (task.output) {
            notifyToast(task.output.trim().slice(0, 200), 2.5);
          }
        });
      },
      {
        kind: "shell",
        renderSubPanel: renderShellHistoryPanel,
        onSetup: (api) => {
          api.onUserEdit(() => {
            historyIndex = -1;
            historyDraft = "";
            historyMatches = [];
            tabMatches = [];
            tabIndex = -1;
          });
          const stepHistory = (delta) => {
            tabMatches = [];
            tabIndex = -1;
            if (historyIndex === -1) {
              if (delta < 0) return;
              historyDraft = api.getText();
              historyMatches = matchShellHistory(historyDraft).all;
              if (historyMatches.length === 0) return;
              historyIndex = 0;
              api.setText(historyMatches[0]);
              return;
            }
            const next = historyIndex + delta;
            if (next < 0) {
              historyIndex = -1;
              historyMatches = [];
              api.setText(historyDraft);
              return;
            }
            historyIndex = Math.min(next, historyMatches.length - 1);
            api.setText(historyMatches[historyIndex]);
          };
          const completeFromHistory = (dir) => {
            historyIndex = -1;
            historyDraft = "";
            historyMatches = [];
            if (tabMatches.length > 0 && tabIndex >= 0) {
              tabIndex = (tabIndex + dir + tabMatches.length) % tabMatches.length;
              api.setText(tabMatches[tabIndex]);
              return;
            }
            const cur = api.getText();
            const { all, prefix } = matchShellHistory(cur);
            if (all.length === 0) return;
            if (all.length === 1) {
              tabMatches = all;
              tabIndex = 0;
              api.setText(all[0]);
              return;
            }
            if (dir > 0 && cur.length > 0 && prefix.length > 1) {
              const lcp = longestCommonPrefix(prefix);
              if (lcp.length > cur.length && lcp.toLowerCase().startsWith(cur.toLowerCase())) {
                api.setText(lcp);
                return;
              }
            }
            tabMatches = all;
            tabIndex = dir > 0 ? 0 : all.length - 1;
            api.setText(tabMatches[tabIndex]);
          };
          api.bindKey("up", [], () => stepHistory(1));
          api.bindKey("down", [], () => stepHistory(-1));
          api.bindKey("p", ["ctrl"], () => stepHistory(1));
          api.bindKey("n", ["ctrl"], () => stepHistory(-1));
          api.bindKey("tab", [], () => completeFromHistory(1));
          api.bindKey("tab", ["shift"], () => completeFromHistory(-1));
        }
      }
    );
  }
  function launchTerminal() {
    if (launchNewTerminal()) return;
    const tryNext = (idx) => {
      if (idx >= CONFIG.TERMINAL_APPS.length) return;
      const name = CONFIG.TERMINAL_APPS[idx];
      const existing = App.get(name);
      if (existing) {
        try {
          Task.run("/usr/bin/open", ["-n", "-a", name], (t) => {
            if (t && t.status !== 0) {
              tryNext(idx + 1);
            }
          });
          return;
        } catch (e) {
        }
        existing.focus();
        return;
      }
      App.launch(name, { focus: true }, (app) => {
        if (app) {
          app.focus();
        } else {
          tryNext(idx + 1);
        }
      });
    };
    tryNext(0);
  }
  function clearHelpKeys() {
    for (const id of STATE.helpKeys) {
      try {
        Key.off(id);
      } catch (e) {
      }
    }
    STATE.helpKeys = [];
  }
  var HELP_PALETTE_COMMANDS = [
    {
      name: "keybind",
      aliases: ["kb"],
      desc: "Override built-in shortcuts: keybind rebind|add|remove|reset ...",
      run: () => {
        notifyToast("Usage: <space>keybind rebind|add|remove|reset ...", 1.8);
      }
    },
    {
      name: "unkeybind",
      aliases: ["ukb"],
      desc: "Disable built-in shortcut or remove override: unkeybind <key | # # ...>",
      run: () => {
        notifyToast("Usage: <space>unkeybind <key | # # ...>", 1.8);
      }
    },
    {
      name: "meta",
      desc: "Remap META & ALTMETA modifiers: meta <mods> [altmetaMods] | meta altmeta <mods> | meta reset",
      run: () => {
        notifyToast(`META = ${META_LABEL}, ALTMETA = ${ALTMETA_LABEL} (usage: <space>meta c-a)`, 1.9);
      }
    },
    {
      name: "reset",
      desc: "Clear common user prefs (META/ALTMETA, key overrides, app shortcuts, HUD/bars, gap)",
      run: () => {
        resetUserPrefs();
        registerAllKeybindings();
        syncWindowKeybindings(true);
        const scr = currentScreen();
        if (scr) {
          applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
          renderPersistentHUD(scr);
          renderFrameTabBars(scr);
        }
        notifyToast("↺ Cleared common user prefs & restored defaults", 1.8);
      }
    },
    {
      name: "debug",
      desc: "Copy debug report (startup log + topic trace) to clipboard; debug on|off [topic ...]|status|clear|flush|audit",
      run: () => {
        copyText(buildDebugReport());
        notifyToast("📋 Copied debug report to clipboard", 1.8);
      }
    },
    {
      name: "system_theme",
      desc: "Switch system dark/light mode: system_theme [dark|light|toggle] (also: theme dark|light|toggle)",
      run: () => {
        setSystemTheme("toggle", (res) => {
          notifyToast(res.message, 1.8);
        });
      }
    },
    {
      name: "re",
      aliases: ["restart", "reload"],
      desc: "Reload Phoenix configuration (Phoenix.reload)",
      run: () => {
        notifyToast("⟳ Reloading Phoenix...", 1.5);
        Timer.after(0.1, () => {
          try {
            Phoenix.reload();
          } catch (e) {
          }
        });
      }
    },
    {
      name: "quit",
      aliases: ["exit"],
      desc: "Restore windows and quit Phoenix",
      run: () => {
        quitHost();
      }
    },
    {
      name: "rc",
      desc: "Save common user prefs (META/ALTMETA, key overrides, app shortcuts, HUD/bars, gap)",
      run: () => {
        saveUserPrefs();
        notifyToast(
          `💾 Saved common prefs (META=${META_LABEL}, ${STATE.keyOverrides.length} overrides, ${STATE.windowKeybinds.length} shortcuts, gap ${CONFIG.GAP}px)`,
          1.6
        );
      }
    },
    {
      name: "rl",
      aliases: ["restore-layout"],
      desc: "Restore saved layouts only (workspaces, splits, floating)",
      run: () => {
        restoreSavedLayout(false);
      }
    },
    {
      name: "rv",
      aliases: ["restore-vms", "restore-vm"],
      desc: "Restore saved Virtual Monitors & monitor layout",
      run: () => {
        restoreSavedVirtualMonitors();
      }
    },
    {
      name: "rf",
      aliases: ["restore-frames", "restore-frames-to-apps"],
      desc: "Restore / place currently open apps into saved frames",
      run: () => {
        restoreWindowAssignments(false);
      }
    },
    {
      name: "r",
      aliases: ["ra", "restore-all"],
      desc: "Restore ALL (layouts + VMs + launch & place apps)",
      run: () => {
        restoreSavedLayout(true);
        restoreAndLaunchWindowAssignments(false);
      }
    }
  ];
  var helpCommandMode = false;
  var helpRulesMode = false;
  var helpScrollOffset = 0;
  var helpLastPageSize = 20;
  var helpLastTotalLines = 0;
  var rulesPanelWinInfo = null;
  var cmdHistoryIndex = -1;
  var cmdDraftBeforeHistory = "";
  var tabCompMatches = [];
  var tabCompIndex = -1;
  var tabCompStatus = "";
  var programmaticHelpInputUpdate = false;
  function resetCommandInputNavigation() {
    cmdHistoryIndex = -1;
    cmdDraftBeforeHistory = "";
    tabCompMatches = [];
    tabCompIndex = -1;
    tabCompStatus = "";
  }
  function recordCommandHistory(rawCmd) {
    const cmd = rawCmd.trim();
    if (!cmd) return;
    const idx = STATE.commandHistory.indexOf(cmd);
    if (idx >= 0) STATE.commandHistory.splice(idx, 1);
    STATE.commandHistory.unshift(cmd);
    if (STATE.commandHistory.length > 40) {
      STATE.commandHistory.length = 40;
    }
    saveUserPrefs();
  }
  function setHelpSearchInputText(newText) {
    if (!STATE.helpSearchModal) return;
    programmaticHelpInputUpdate = true;
    try {
      STATE.helpSearchModal.text = newText;
    } catch (e) {
    }
    programmaticHelpInputUpdate = false;
    renderHelpOverlay(newText);
  }
  function stepCommandHistory(delta) {
    if (!helpCommandMode && !helpRulesMode || !STATE.helpSearchModal || STATE.commandHistory.length === 0) return;
    tabCompMatches = [];
    tabCompIndex = -1;
    tabCompStatus = "";
    if (cmdHistoryIndex === -1) {
      if (delta < 0) return;
      cmdDraftBeforeHistory = STATE.helpFilter;
      cmdHistoryIndex = 0;
    } else {
      const nextIdx = cmdHistoryIndex + delta;
      if (nextIdx < 0) {
        cmdHistoryIndex = -1;
        setHelpSearchInputText(cmdDraftBeforeHistory);
        return;
      }
      if (nextIdx >= STATE.commandHistory.length) {
        cmdHistoryIndex = STATE.commandHistory.length - 1;
      } else {
        cmdHistoryIndex = nextIdx;
      }
    }
    const entry = STATE.commandHistory[cmdHistoryIndex];
    if (entry !== void 0) {
      setHelpSearchInputText(entry);
    }
  }
  function extractOptionChoices(optionsStr) {
    if (!optionsStr) return [];
    const out = [];
    const groups = optionsStr.match(/<[^>]+>/g) || [];
    if (groups.length === 0) return out;
    const firstGroup = (groups[0] || "").slice(1, -1);
    for (const rawTok of firstGroup.split("|")) {
      const tok = rawTok.trim();
      if (!tok || tok.includes("..")) continue;
      if (!out.includes(tok)) out.push(tok);
    }
    return out;
  }
  function longestCommonPrefix(items) {
    if (items.length === 0) return "";
    let prefix = items[0];
    for (let i = 1; i < items.length; i++) {
      while (prefix.length > 0 && !items[i].toLowerCase().startsWith(prefix.toLowerCase())) {
        prefix = prefix.slice(0, -1);
      }
      if (!prefix) break;
    }
    return prefix;
  }
  function buildRulesTabCompletionCandidates(rawText, curInfo) {
    const candidates = [];
    const seen = /* @__PURE__ */ new Set();
    const push = (val) => {
      const key = val.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        candidates.push(val);
      }
    };
    const info = curInfo || rulesPanelWinInfo || getCurrentWindowInfo();
    const trimmedStart = rawText.trimStart();
    const topCmds = ["rule ", "unrule ", "apply", "unapply", "autoapply ", "clear"];
    if (!trimmedStart) {
      for (const c of topCmds) push(c);
      return candidates;
    }
    const hasSpace = /\s/.test(trimmedStart);
    if (!hasSpace) {
      const q = trimmedStart.toLowerCase();
      for (const c of topCmds) {
        if (c.toLowerCase().startsWith(q)) push(c);
      }
      return candidates;
    }
    const trailingSpace = /\s$/.test(trimmedStart);
    const rawTokens = trimmedStart.trim().split(/\s+/).filter(Boolean);
    const cmd = (rawTokens[0] || "").toLowerCase();
    const prevTokens = trailingSpace ? rawTokens : rawTokens.slice(0, -1);
    const partial = trailingSpace ? "" : rawTokens[rawTokens.length - 1] || "";
    const partialLow = partial.toLowerCase();
    const prefixStr = prevTokens.join(" ") + " ";
    const earlierArgs = prevTokens.slice(1);
    const earlierLow = earlierArgs.map((t) => t.toLowerCase());
    const quoteVal = (v) => /\s/.test(v) ? `"${v.replace(/"/g, '\\"')}"` : v;
    if (cmd === "autoapply") {
      for (const opt of ["on", "off", "toggle"]) {
        if (opt.startsWith(partialLow)) push(`${prefixStr}${opt}`);
      }
      return candidates;
    }
    if (cmd === "rule") {
      const usedKeys = /* @__PURE__ */ new Set();
      let hasMatcher = false;
      for (const t of earlierLow) {
        const eq = t.indexOf("=");
        const k = eq > 0 ? t.slice(0, eq) : t;
        if (k === "class" || k === "app" || k === "bundle_id" || k === "bundle" || k === "title" || k.includes("/")) {
          hasMatcher = true;
        }
        usedKeys.add(k);
        if (k.includes("-")) usedKeys.add(k.replace(/-/g, "_"));
      }
      const eqIdx = partial.indexOf("=");
      if (eqIdx > 0) {
        const k = partial.slice(0, eqIdx).toLowerCase();
        const vPart = partial.slice(eqIdx + 1).toLowerCase();
        if (k === "ws" || k === "workspace") {
          const scr = currentScreen();
          const ss = getScreenState(scr);
          const wsOpts = ["*", "sp"];
          if (ss) {
            for (const ws of ss.workspaces) {
              wsOpts.push(String(ws.index + 1));
              if (ws.name && ws.name !== `WS ${ws.index + 1}`) {
                wsOpts.push(quoteVal(ws.name));
              }
            }
          } else {
            for (let i = 1; i <= 10; i++) wsOpts.push(String(i));
          }
          for (const o of wsOpts) {
            if (o.toLowerCase().startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${o} `);
          }
          return candidates;
        }
        if (k === "preset" || k === "split") {
          for (const o of ["full", "half", "third", "middle", "3col"]) {
            if (o.startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${o} `);
          }
          return candidates;
        }
        if (k === "layout") {
          for (const o of ["vertical", "horizontal", "max", "grid"]) {
            if (o.startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${o} `);
          }
          return candidates;
        }
        if (k === "ratio") {
          for (const o of ["50", "67", "33", "60", "40"]) {
            if (o.startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${o} `);
          }
          return candidates;
        }
        if (k === "tag") {
          const scr = currentScreen();
          const ss = getScreenState(scr);
          const wsOpts = ["sp"];
          if (ss) {
            for (const ws of ss.workspaces) {
              wsOpts.push(String(ws.index + 1));
              if (ws.name && ws.name !== `WS ${ws.index + 1}`) {
                wsOpts.push(quoteVal(ws.name));
              }
            }
          } else {
            for (let i = 1; i <= 10; i++) wsOpts.push(String(i));
          }
          for (const o of wsOpts) {
            if (o.toLowerCase().startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${o} `);
          }
          return candidates;
        }
        if (k === "keys_inactive" || k === "keys-inactive" || k === "keysinactive" || k === "passthrough") {
          const commaIdx = vPart.lastIndexOf(",");
          const listPrefix = commaIdx >= 0 ? partial.slice(0, eqIdx + 1 + commaIdx + 1) : partial.slice(0, eqIdx + 1);
          const itemPart = commaIdx >= 0 ? vPart.slice(commaIdx + 1) : vPart;
          const kiOpts = commaIdx >= 0 ? ["nav", "split", "move", "resize"] : ["on", "off", "nav", "split", "move", "resize"];
          for (const o of kiOpts) {
            if (o.startsWith(itemPart)) push(`${prefixStr}${listPrefix}${o}`);
          }
          return candidates;
        }
        if (k === "keys_panel_enable" || k === "keys-panel-enable" || k === "keyspanelenable" || k === "panel_enable" || k === "panel-enable" || k === "keys_enable" || k === "keys-enable") {
          const commaIdx = vPart.lastIndexOf(",");
          const listPrefix = commaIdx >= 0 ? partial.slice(0, eqIdx + 1 + commaIdx + 1) : partial.slice(0, eqIdx + 1);
          const itemPart = commaIdx >= 0 ? vPart.slice(commaIdx + 1) : vPart;
          const panelOpts = [
            "all",
            "off",
            "help",
            "command",
            "rules",
            "goto",
            "pull",
            "send_ws",
            "vm",
            "ws",
            "keybind",
            "shell",
            "nav",
            "split",
            "move",
            "resize"
          ];
          for (const o of panelOpts) {
            if (o.startsWith(itemPart)) push(`${prefixStr}${listPrefix}${o}`);
          }
          return candidates;
        }
        if (k === "size" || k === "size-f" || k === "sizef" || k === "size-p" || k === "sizep") {
          const sizeOpts = [];
          if (info.liveFrame) sizeOpts.push(`${info.liveFrame.width}x${info.liveFrame.height}`);
          sizeOpts.push("50%x50%", "60%x70%", "70%x80%", "80%x80%", "900x600", "1000x800");
          for (const o of sizeOpts) {
            if (o.toLowerCase().startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${o} `);
          }
          return candidates;
        }
        if (k === "pos" || k === "position" || k === "pos-f" || k === "posf" || k === "pos-p" || k === "posp") {
          const posOpts = [
            "center",
            "top-left",
            "top-right",
            "bottom-left",
            "bottom-right",
            "top",
            "bottom",
            "left",
            "right"
          ];
          if (info.liveFrame) posOpts.push(`${info.liveFrame.x},${info.liveFrame.y}`);
          for (const o of posOpts) {
            if (o.toLowerCase().startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${o} `);
          }
          return candidates;
        }
        if (k === "floatplacement" || k === "placement") {
          for (const o of ["center", "none"]) {
            if (o.startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${o} `);
          }
          return candidates;
        }
        if (k === "class" || k === "app") {
          if (info.appName && info.appName.toLowerCase().startsWith(vPart)) {
            push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${quoteVal(info.appName)} `);
          }
          return candidates;
        }
        if (k === "bundle_id" || k === "bundle") {
          if (info.bundleId && info.bundleId.toLowerCase().startsWith(vPart)) {
            push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${quoteVal(info.bundleId)} `);
          }
          return candidates;
        }
        if (k === "title") {
          if (info.title && info.title.toLowerCase().startsWith(vPart)) {
            push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${quoteVal(info.title)} `);
          }
          return candidates;
        }
        for (const b of ["on", "off"]) {
          if (b.startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${b} `);
        }
        return candidates;
      }
      const isWsDraft = isWorkspaceRuleInput(earlierArgs.join(" "));
      if (isWsDraft) {
        const wsAttrs = [
          { key: "preset", text: "preset=" },
          { key: "layout", text: "layout=" },
          { key: "ratio", text: "ratio=" },
          { key: "floating", text: "floating=on " },
          { key: "floating", text: "floating=off " },
          { key: "floating", text: "ws-float=on " },
          { key: "floating", text: "ws-float=off " }
        ];
        for (const a of wsAttrs) {
          if (usedKeys.has(a.key)) continue;
          if (a.text.toLowerCase().startsWith(partialLow)) push(`${prefixStr}${a.text}`);
        }
        return candidates;
      }
      const matcherSuggestions = [];
      if (!hasMatcher || partialLow.length > 0) {
        matcherSuggestions.push(
          "class ",
          "class/title ",
          "title ",
          "bundle_id ",
          "bundle_id/title ",
          "ws ",
          "ws=",
          "sp "
        );
        if (info.appName) matcherSuggestions.push(`class=${quoteVal(info.appName)} `);
        if (info.bundleId) matcherSuggestions.push(`bundle_id=${quoteVal(info.bundleId)} `);
        if (info.title) matcherSuggestions.push(`title=${quoteVal(info.title)} `);
      }
      for (const ms of matcherSuggestions) {
        if (ms.toLowerCase().startsWith(partialLow)) push(`${prefixStr}${ms}`);
      }
      const attrSuggestions = [
        { key: "tag", text: "tag=" },
        { key: "floating", text: "floating=on " },
        { key: "floating", text: "floating=off " },
        { key: "pseudotile", text: "pseudotile=on " },
        { key: "pseudotile", text: "pseudotile=off " },
        { key: "size", text: "size=" },
        { key: "size", text: "size " },
        { key: "size-f", text: "size-f=" },
        { key: "size-f", text: "size-f " },
        { key: "size-p", text: "size-p=" },
        { key: "size-p", text: "size-p " },
        { key: "pos", text: "pos=" },
        { key: "pos", text: "pos " },
        { key: "pos-f", text: "pos-f=" },
        { key: "pos-f", text: "pos-f " },
        { key: "pos-p", text: "pos-p=" },
        { key: "pos-p", text: "pos-p " },
        { key: "geom", text: "geom " },
        { key: "pin", text: "pin=on " },
        { key: "pin", text: "pin=off " },
        { key: "scratchpad", text: "scratchpad=on " },
        { key: "scratchpad", text: "scratchpad=off " },
        { key: "shade", text: "shade=on " },
        { key: "focus", text: "focus=on " },
        { key: "focus", text: "focus=off " },
        { key: "switchtag", text: "switchtag=on " },
        { key: "manage", text: "manage=off " },
        { key: "once", text: "once=on " },
        { key: "keys_inactive", text: "keys_inactive=on " },
        { key: "keys_inactive", text: "keys_inactive=off " },
        { key: "keys_panel_enable", text: "keys_panel_enable=all " },
        { key: "keys_panel_enable", text: "keys_panel_enable=" },
        { key: "floatplacement", text: "floatplacement=center " }
      ];
      if (partialLow.startsWith("keys-")) {
        attrSuggestions.push(
          { key: "keys_inactive", text: "keys-inactive=on " },
          { key: "keys_inactive", text: "keys-inactive=off " },
          { key: "keys_panel_enable", text: "keys-panel-enable=all " },
          { key: "keys_panel_enable", text: "keys-panel-enable=" }
        );
      }
      for (const a of attrSuggestions) {
        if (usedKeys.has(a.key)) continue;
        if (a.text.toLowerCase().startsWith(partialLow)) {
          push(`${prefixStr}${a.text}`);
        }
      }
      return candidates;
    }
    if (cmd === "unrule") {
      const earlierText = earlierArgs.join(" ");
      if (earlierText && isWorkspaceUnruleInput(earlierText)) {
        const parsedWs = parseWorkspaceUnruleArgs(earlierText);
        const wsIdxs = resolveTargetWorkspaceRuleIndices(parsedWs.ruleIndices, parsedWs.target);
        const presentWsAttrs = /* @__PURE__ */ new Set();
        for (const idx of wsIdxs) {
          const r = STATE.workspaceRules[idx];
          if (!r) continue;
          for (const k of ALL_WS_RULE_ACTION_KEYS) {
            if (r.actions[k] !== void 0 && !earlierLow.includes(k)) presentWsAttrs.add(k);
          }
        }
        for (const k of presentWsAttrs) {
          if (k.startsWith(partialLow)) push(`${prefixStr}${k} `);
        }
        if ("clear".startsWith(partialLow)) push(`${prefixStr}clear`);
        for (const k of ALL_WS_RULE_ACTION_KEYS) {
          if (!presentWsAttrs.has(k) && !earlierLow.includes(k) && k.startsWith(partialLow)) {
            push(`${prefixStr}${k} `);
          }
        }
        return candidates;
      }
      const parsedEarlier = earlierText ? parseUnruleArgs(earlierText, info) : null;
      const hasTarget = Boolean(
        parsedEarlier && (parsedEarlier.ruleIndices.length > 0 || parsedEarlier.match.class || parsedEarlier.match.bundleId || parsedEarlier.match.title)
      );
      if (hasTarget && parsedEarlier) {
        const targetIdxs = resolveTargetRuleIndices(parsedEarlier.ruleIndices, parsedEarlier.match);
        const presentAttrs = /* @__PURE__ */ new Set();
        for (const idx of targetIdxs) {
          const rule = STATE.windowRules[idx];
          if (!rule) continue;
          for (const k of ALL_RULE_ACTION_KEYS) {
            const cliName = RULE_ACTION_CLI_NAMES[k];
            if (rule.actions[k] !== void 0 && !earlierLow.includes(cliName)) {
              presentAttrs.add(cliName);
            }
          }
        }
        for (const k of presentAttrs) {
          if (k.startsWith(partialLow)) push(`${prefixStr}${k} `);
        }
        if ("clear".startsWith(partialLow)) push(`${prefixStr}clear`);
        for (const k of ALL_RULE_ACTION_KEYS) {
          const cliName = RULE_ACTION_CLI_NAMES[k];
          if (!presentAttrs.has(cliName) && !earlierLow.includes(cliName) && cliName.startsWith(partialLow)) {
            push(`${prefixStr}${cliName} `);
          }
        }
        return candidates;
      }
      const unruleTargets = [
        "clear",
        "class ",
        "class/title ",
        "title ",
        "bundle_id ",
        "bundle_id/title ",
        "ws ",
        "ws=",
        "sp "
      ];
      STATE.windowRules.forEach((r, idx) => {
        unruleTargets.push(`${idx + 1} `);
        unruleTargets.push(`${formatRuleMatch(r.match)} `);
      });
      STATE.workspaceRules.forEach((r, idx) => {
        unruleTargets.push(`w${idx + 1} `);
        unruleTargets.push(`ws=${r.target} `);
      });
      for (const k of ALL_RULE_ACTION_KEYS) unruleTargets.push(`${RULE_ACTION_CLI_NAMES[k]} `);
      for (const t of unruleTargets) {
        if (t.toLowerCase().startsWith(partialLow)) push(`${prefixStr}${t}`);
      }
      return candidates;
    }
    if (cmd === "apply" || cmd === "unapply") {
      const targets = ["class", "class/title", "title", "bundle_id", "ws", "sp"];
      STATE.windowRules.forEach((r, idx) => {
        targets.push(String(idx + 1));
        targets.push(formatRuleMatch(r.match));
      });
      STATE.workspaceRules.forEach((r, idx) => {
        targets.push(`w${idx + 1}`);
        targets.push(`ws=${r.target}`);
      });
      for (const t of targets) {
        if (t.toLowerCase().startsWith(partialLow)) push(`${prefixStr}${t}`);
      }
      return candidates;
    }
    return candidates;
  }
  function buildTabCompletionCandidates(rawText) {
    if (helpRulesMode) {
      return buildRulesTabCompletionCandidates(rawText, rulesPanelWinInfo);
    }
    const trimmedHead = rawText.trimStart().toLowerCase();
    if (/^(?:rule|unrule|apply|unapply|autoapply)\s/.test(trimmedHead)) {
      return buildRulesTabCompletionCandidates(rawText);
    }
    const candidates = [];
    const seen = /* @__PURE__ */ new Set();
    const push = (val) => {
      const key = val.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        candidates.push(val);
      }
    };
    const trimmedStart = rawText.trimStart();
    if (!trimmedStart) {
      for (const h of STATE.commandHistory) push(h);
      return candidates;
    }
    const hasSpace = /\s/.test(trimmedStart);
    if (!hasSpace) {
      const q = trimmedStart.toLowerCase();
      for (const c of HELP_PALETTE_COMMANDS) {
        if (c.name.startsWith(q)) {
          const needsArg = ["keybind", "unkeybind", "meta"].includes(c.name);
          push(needsArg ? `${c.name} ` : c.name);
        }
        if (c.aliases) {
          for (const al of c.aliases) {
            if (al.startsWith(q)) {
              const needsArg = ["kb", "ukb"].includes(al);
              push(needsArg ? `${al} ` : al);
            }
          }
        }
      }
      for (const act of KEYBIND_ACTIONS) {
        if (act.name.toLowerCase().startsWith(q)) {
          push(act.options ? `${act.name} ` : act.name);
        }
      }
      for (const h of STATE.commandHistory) {
        if (h.toLowerCase().startsWith(q) && !candidates.some((x) => x.trim().toLowerCase() === h.trim().toLowerCase())) {
          push(h);
        }
      }
      return candidates;
    }
    const trailingSpace = /\s$/.test(trimmedStart);
    const parts = trimmedStart.trim().split(/\s+/).filter(Boolean);
    const cmd = (parts[0] || "").toLowerCase();
    const qFull = trimmedStart.toLowerCase();
    for (const h of STATE.commandHistory) {
      if (h.toLowerCase().startsWith(qFull) && h.toLowerCase() !== qFull) {
        push(h);
      }
    }
    if (cmd === "kb" || cmd === "keybind") {
      if (parts.length === 1 || parts.length === 2 && !trailingSpace) {
        const partial = parts.length === 2 ? parts[1].toLowerCase() : "";
        const subCmds = ["rebind ", "add ", "remove ", "reset"];
        for (const sc of subCmds) {
          if (sc.startsWith(partial)) push(`${parts[0]} ${sc}`);
        }
        for (const act of KEYBIND_ACTIONS) {
          if (act.name.toLowerCase().startsWith(partial)) {
            push(`${parts[0]} ${act.name} `);
          }
        }
      } else if (parts.length === 2 || parts.length === 3 && !trailingSpace) {
        const targetAct = KEYBIND_ACTIONS.find((a) => a.name.toLowerCase() === parts[1].toLowerCase());
        if (targetAct && targetAct.options) {
          const partial = parts.length === 3 ? parts[2].toLowerCase() : "";
          for (const opt of extractOptionChoices(targetAct.options)) {
            if (opt.toLowerCase().startsWith(partial)) {
              push(`${parts[0]} ${parts[1]} ${opt} `);
            }
          }
        }
      }
      return candidates;
    }
    if (cmd === "meta") {
      const partial = parts.length >= 2 && !trailingSpace ? parts[1].toLowerCase() : "";
      for (const opt of ["c-a", "c-a-m", "altmeta ", "reset"]) {
        if (opt.startsWith(partial)) push(`${parts[0]} ${opt}`);
      }
      return candidates;
    }
    if (cmd === "demand_auto_jump") {
      const partial = parts.length >= 2 && !trailingSpace ? parts[parts.length - 1].toLowerCase() : "";
      const prefixTokens = parts.length >= 2 && !trailingSpace ? parts.slice(0, -1) : parts.slice();
      const prefixStr = prefixTokens.join(" ") + " ";
      const allOpts = [
        "none",
        "all",
        "activate",
        "spawn",
        "title",
        "+activate",
        "+spawn",
        "+title",
        "-activate",
        "-spawn",
        "-title"
      ];
      for (const opt of allOpts) {
        if (opt.startsWith(partial)) {
          push(`${prefixStr}${opt}`);
        }
      }
      return candidates;
    }
    const exactAct = KEYBIND_ACTIONS.find((a) => a.name.toLowerCase() === cmd);
    if (exactAct && exactAct.options) {
      const partial = parts.length >= 2 && !trailingSpace ? parts[1].toLowerCase() : "";
      for (const opt of extractOptionChoices(exactAct.options)) {
        if (opt.toLowerCase().startsWith(partial)) {
          push(`${parts[0]} ${opt}`);
        }
      }
    }
    return candidates;
  }
  function handleCommandTabCompletion() {
    if (!helpCommandMode && !helpRulesMode || !STATE.helpSearchModal) return;
    const current = STATE.helpFilter || "";
    if (tabCompMatches.length > 0) {
      tabCompIndex = (tabCompIndex + 1) % tabCompMatches.length;
      tabCompStatus = `Tab ${tabCompIndex + 1}/${tabCompMatches.length}`;
      setHelpSearchInputText(tabCompMatches[tabCompIndex]);
      return;
    }
    const matches = buildTabCompletionCandidates(current);
    if (matches.length === 0) return;
    if (matches.length === 1) {
      tabCompMatches = [];
      tabCompIndex = -1;
      tabCompStatus = "";
      setHelpSearchInputText(matches[0]);
      return;
    }
    const lcp = longestCommonPrefix(matches);
    if (lcp.length > current.length) {
      tabCompMatches = matches;
      tabCompIndex = -1;
      tabCompStatus = `${matches.length} matches`;
      setHelpSearchInputText(lcp);
      return;
    }
    tabCompMatches = matches;
    tabCompIndex = 0;
    tabCompStatus = `Tab 1/${matches.length}`;
    setHelpSearchInputText(matches[0]);
  }
  function findHelpPaletteCommand(query) {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return HELP_PALETTE_COMMANDS.find(
      (c) => c.name === q || c.aliases && c.aliases.includes(q)
    ) || null;
  }
  function filterHelpPaletteCommands(query) {
    const q = query.trim().toLowerCase();
    if (!q) return HELP_PALETTE_COMMANDS;
    return HELP_PALETTE_COMMANDS.filter((c) => {
      const hay = `${c.name} ${(c.aliases || []).join(" ")} ${c.desc}`.toLowerCase();
      return hay.includes(q);
    });
  }
  function scrollHelpOverlay(delta) {
    if (!STATE.helpOpen) return;
    const maxOffset = Math.max(0, helpLastTotalLines - Math.max(1, helpLastPageSize));
    const next = Math.max(0, Math.min(maxOffset, helpScrollOffset + delta));
    if (next === helpScrollOffset) return;
    helpScrollOffset = next;
    renderHelpOverlay();
  }
  function bindHelpKeys(includeSearchTriggers) {
    clearHelpKeys();
    const bindTemp = (key, mods, fn) => {
      const id = Key.on(key, mods, fn);
      if (id) STATE.helpKeys.push(id);
    };
    bindTemp("escape", [], () => closeHelpOverlay());
    bindTemp("pageUp", [], () => scrollHelpOverlay(-Math.max(1, helpLastPageSize - 2)));
    bindTemp("pageDown", [], () => scrollHelpOverlay(Math.max(1, helpLastPageSize - 2)));
    bindTemp("u", ["ctrl"], () => scrollHelpOverlay(-Math.max(1, Math.floor(helpLastPageSize / 2))));
    bindTemp("d", ["ctrl"], () => scrollHelpOverlay(Math.max(1, Math.floor(helpLastPageSize / 2))));
    bindTemp("home", ["ctrl"], () => scrollHelpOverlay(-99999));
    bindTemp("end", ["ctrl"], () => scrollHelpOverlay(99999));
    if ((helpCommandMode || helpRulesMode) && STATE.helpSearching) {
      bindTemp("tab", [], () => handleCommandTabCompletion());
      bindTemp("up", [], () => stepCommandHistory(1));
      bindTemp("down", [], () => stepCommandHistory(-1));
    } else {
      bindTemp("up", [], () => scrollHelpOverlay(-1));
      bindTemp("down", [], () => scrollHelpOverlay(1));
      bindTemp("k", ["ctrl"], () => scrollHelpOverlay(-1));
      bindTemp("j", ["ctrl"], () => scrollHelpOverlay(1));
    }
    if (includeSearchTriggers) {
      bindTemp("/", [], () => openHelpSearchInput(false));
      bindTemp("/", ["shift"], () => openHelpSearchInput(false));
      bindTemp("space", [], () => openHelpSearchInput(true));
    }
  }
  function buildDynamicHelpLines(includeUnbound = false) {
    const lines = [];
    const keyColWidth = 28;
    for (const act of KEYBIND_ACTIONS) {
      const defKeys = getActionDefaultKeys(act);
      const addl = getAdditionalKeysForAction(act.name);
      const isBound = defKeys !== "none" || addl.length > 0;
      if (!isBound && !includeUnbound) continue;
      let keyText = "";
      if (defKeys !== "none" && addl.length > 0) {
        keyText = `${defKeys} (+${addl.join(", ")})`;
      } else if (defKeys !== "none") {
        keyText = defKeys;
      } else if (addl.length > 0) {
        keyText = addl.join(", ");
      } else {
        keyText = `(${ALTMETA_LABEL}+/ cmd)`;
      }
      const actionTag = act.options ? `${act.name} ${act.options}` : act.name;
      lines.push(`${keyText.padEnd(keyColWidth, " ")} : ${act.desc}  [${actionTag}]`);
    }
    if (STATE.keyOverrides.length > 0) {
      lines.push(`─── Custom Key Overrides (${STATE.keyOverrides.length}) ───`);
      STATE.keyOverrides.forEach((ov, idx) => {
        const fromLabel = ov.fromRaw || ov.fromSpec;
        if (ov.op === "remove") {
          lines.push(`  #${idx + 1} remove  ${fromLabel}`);
        } else {
          const toLabel = ov.toRaw || ov.toSpec || "";
          const arrow = ov.op === "rebind" ? "→" : "+→";
          lines.push(`  #${idx + 1} ${ov.op.padEnd(6, " ")}  ${fromLabel} ${arrow} ${toLabel}`);
        }
      });
    }
    if (STATE.windowKeybinds.length > 0) {
      lines.push(`─── App / Window Shortcuts (${STATE.windowKeybinds.length} — CTRL+${ALTMETA_LABEL}+K) ───`);
      for (const kb of STATE.windowKeybinds) {
        const target = kb.matchClass ? `${kb.appName} [class]` : `${kb.appName}${kb.title ? " — " + kb.title.slice(0, 26) : ""}`;
        lines.push(`  ${kb.spec.padEnd(18, " ")} : ${target}`);
      }
    }
    const vmKeyLines = [];
    for (const sid of Object.keys(STATE.screens)) {
      const ss = STATE.screens[sid];
      if (!ss) continue;
      for (const vm of ss.virtualMonitors) {
        if (!vm.keybinds || vm.keybinds.length === 0) continue;
        for (const kb of vm.keybinds) {
          vmKeyLines.push(`  ${kb.spec.padEnd(18, " ")} : ${kb.action} ${vm.name}`);
        }
      }
    }
    if (vmKeyLines.length > 0) {
      lines.push(`─── Virtual Monitor Shortcuts (${vmKeyLines.length} — ${META_LABEL}+F8) ───`);
      lines.push(...vmKeyLines);
    }
    return lines;
  }
  function filterHelpLines(query) {
    const q = (query || "").trim().toLowerCase();
    const lines = buildDynamicHelpLines(Boolean(q));
    if (!q) return { matched: lines, total: lines.length };
    const tokens = q.split(/\s+/).filter(Boolean);
    const matched = lines.filter((line) => {
      if (line.startsWith("───")) return false;
      const lower = line.toLowerCase();
      return tokens.every((tok) => lower.includes(tok));
    });
    return { matched, total: lines.length };
  }
  function buildKeyOverridesHelpLines(rawRest, isUnkeybind = false) {
    const lines = [];
    if (STATE.keyOverrides.length > 0) {
      lines.push("─── Active Overrides ───");
      const rmMatch = isUnkeybind ? ["", rawRest] : rawRest.match(/^(?:remove|rm|del|delete)\s*(.*)$/i);
      const numTokens = rmMatch ? rmMatch[1].trim().split(/[\s,]+/).filter(Boolean) : [];
      const allNums = numTokens.length > 0 && numTokens.every((t) => /^\d+$/.test(t));
      const selectedNums = allNums ? new Set(numTokens.map((t) => parseInt(t, 10))) : null;
      STATE.keyOverrides.forEach((ov, idx) => {
        const num = idx + 1;
        const mark = selectedNums && selectedNums.has(num) ? "✗" : " ";
        const curFromSpec = ov.action ? ov.fromRaw || ov.fromSpec : (ov.fromRaw ? parseVimKeySpec(ov.fromRaw)?.spec : null) || ov.fromSpec;
        const fromLabel = !ov.action && ov.fromRaw && ov.fromRaw !== curFromSpec ? `${ov.fromRaw} (${curFromSpec})` : curFromSpec;
        if (ov.op === "remove") {
          lines.push(`${mark} ${String(num).padStart(2, " ")} │ remove  ${fromLabel}`);
        } else {
          const curToSpec = (ov.toRaw ? parseVimKeySpec(ov.toRaw)?.spec : null) || ov.toSpec || "";
          const toLabel = ov.toRaw && ov.toRaw !== curToSpec ? `${ov.toRaw} (${curToSpec})` : curToSpec;
          const arrow = ov.op === "rebind" ? "→" : "+→";
          lines.push(`${mark} ${String(num).padStart(2, " ")} │ ${ov.op.padEnd(6, " ")}  ${fromLabel} ${arrow} ${toLabel}`);
        }
      });
    }
    if (!isUnkeybind) {
      const stripped = rawRest.trim().replace(/^(?:add|rebind)\s+/i, "");
      const filterTok = stripped.split(/\s+/)[0]?.toLowerCase() || "";
      if (!filterTok) {
        const sortedNames = KEYBIND_ACTIONS.map((a) => {
          const hasAddl = getAdditionalKeysForAction(a.name).length > 0;
          return hasAddl ? `${a.name}*` : a.name;
        }).sort();
        const cols = 4;
        const colWidth = 19;
        lines.push(`─── Mappable Actions (${KEYBIND_ACTIONS.length} — type name after "kb " to inspect/bind) ───`);
        for (let i = 0; i < sortedNames.length; i += cols) {
          const row = sortedNames.slice(i, i + cols).map((n) => n.padEnd(colWidth, " ")).join("").trimEnd();
          lines.push(`  ${row}`);
        }
      } else {
        const matchedActions = KEYBIND_ACTIONS.filter(
          (a) => `${a.name} ${a.options || ""} ${getActionDefaultKeys(a)} ${a.desc}`.toLowerCase().includes(filterTok)
        );
        const maxShown = 14;
        const shownActions = matchedActions.slice(0, maxShown);
        const countNote = matchedActions.length > maxShown ? ` (showing ${maxShown}/${matchedActions.length})` : ` (${matchedActions.length})`;
        lines.push(`─── Matching Actions${countNote} ───`);
        if (shownActions.length === 0) {
          lines.push(`  (No action matching "${filterTok}")`);
        } else {
          for (const act of shownActions) {
            const optsPart = act.options ? ` ${act.options}` : "";
            const addl = getAdditionalKeysForAction(act.name);
            const addlStr = addl.length > 0 ? addl.join(", ") : "none";
            lines.push(`  ${act.name}${optsPart}  default (${getActionDefaultKeys(act)})  additional (${addlStr})`);
            lines.push(`    ${act.desc}`);
          }
        }
      }
    }
    lines.push(
      "─── Usage (aliases: kb = keybind, ukb = unkeybind) ───",
      "  kb <action> [opt] <key>       : Bind action (e.g. kb zoom m-z | kb focus left a-left)",
      "  kb rebind|add <old> <new>     : Move or duplicate a built-in shortcut",
      "  ukb <key | # # ...>           : Disable shortcut or remove override #  │  kb reset"
    );
    return lines;
  }
  function buildMetaHelpLines() {
    return [
      `  Current META    : ${META_LABEL}`,
      `  Current ALTMETA : ${ALTMETA_LABEL}`,
      "─── Usage (modifiers: c=Ctrl, a=Alt, s=Shift, m=Cmd) ───",
      "  meta c-a            : Set META=Ctrl+Alt, ALTMETA=Ctrl+Alt+Shift",
      "  meta c-a-m          : Set META=Ctrl+Alt+Cmd (Hyper), ALTMETA=+Shift",
      "  meta a c-s          : Set META=Alt and ALTMETA=Ctrl+Shift explicitly",
      "  meta altmeta m-s    : Change ALTMETA only (keep current META)",
      "  meta reset          : Restore default META=Alt, ALTMETA=Alt+Shift"
    ];
  }
  var ACTION_OPTION_HELP = {
    demand_auto_jump: {
      none: "Disable auto-jump; flag demanding windows in HUD only (META+I / META+O to jump)",
      off: "Alias for none; disable auto-jump",
      all: "Auto-jump on activate, spawn, and title triggers",
      activate: "Auto-jump when a parked window is activated (Cmd+Tab, Cmd+~, Exposé, Dock)",
      spawn: "Auto-jump when a new window spawns onto a hidden workspace (rules / exec_on_tag)",
      title: "Auto-jump when a hidden window changes title (e.g. unread badge / chat ping)",
      "+activate": "Add activate trigger to current demand_auto_jump set",
      "+spawn": "Add spawn trigger to current demand_auto_jump set",
      "+title": "Add title trigger to current demand_auto_jump set",
      "-activate": "Remove activate trigger from current demand_auto_jump set",
      "-spawn": "Remove spawn trigger from current demand_auto_jump set",
      "-title": "Remove title trigger from current demand_auto_jump set"
    },
    header_type: {
      top_bar_active: "Full-width top bar showing only the active frame tabs",
      top_bar_active_msplit: "top_bar_active + keep per-frame tab headers on splits below top",
      top_bar_floating_above: "Centered floating top bar rendered above tiled windows",
      top_bar_floating_above_msplit: "top_bar_floating_above for top row + per-frame tab headers on splits below top",
      top_bar_floating_below: "Centered floating top bar rendered below windows (visible on desktop_bg)",
      top_bar_floating_below_msplit: "top_bar_floating_below for top row + per-frame tab headers on splits below top",
      top_bar_overwrite: "Top bar drawn over the top edge without reserving tiling height",
      top_bar_overwrite_msplit: "top_bar_overwrite for top row + per-frame tab headers on splits below top",
      msplit: "Toggle _msplit variant on current top_bar_* header type",
      ws_bar: "Compact workspace-only status bar (no frame tab strip)",
      hud_bar: "Corner HUD overlay (no top bar)",
      auto: "Reset to platform default (top_bar_active when desktop_bg is on, else hud_bar)"
    },
    header_pad: {
      top: "Set or +/- adjust fnwm tab header top padding in px (0..200, e.g. header_pad top 18)",
      bottom: "Set or +/- adjust tab header bottom padding in px (0..200, e.g. header_pad bottom 4)",
      clear: "Reset tab header top/bottom padding to 0"
    },
    title_when: {
      always: "Show title bar above every tiled window and tabbed bar on max frames (default)",
      multiple_tabs: "Show tabbed title bar only on max frames with 2 or more windows",
      one_tab: "Show title/tab bar on max frames with 1 or more windows",
      never: "Hide herbstluftwm title bars on desktop_bg",
      toggle: "Toggle herbstluftwm title bars between never and active setting"
    },
    float_placement: {
      client: "Keep client-requested floating window size and position without resizing/cascading (default)",
      cascade: "Cascade newly floated windows with default 62-72% geometry and +28px offset",
      toggle: "Toggle floating placement between client and cascade"
    },
    wallpaper: {
      on: "Show OS desktop wallpaper behind desktop_bg (transparent backdrop; bars/headers unchanged)",
      off: "Use solid theme desktop backdrop color (default)",
      toggle: "Toggle desktop wallpaper visibility on/off"
    },
    theme: {
      next: "Cycle to next theme for the active WM mode",
      prev: "Cycle to previous theme for the active WM mode",
      default: "Reset to official default theme (hlwm: default, fnwm: newviolet)",
      nord: "[hlwm synthesized] Polar Night & Frost blue",
      gruvbox: "[hlwm synthesized] Gruvbox dark olive & warm charcoal",
      dracula: "[hlwm synthesized] Dracula dark purple",
      solarized: "[hlwm synthesized] Solarized Dark teal & blue",
      amber: "[hlwm synthesized] Warm dark amber",
      monochrome: "[hlwm synthesized] Neutral monochrome",
      newviolet: "[fnwm official] look_newviolet (violet / dark)",
      brownsteel: "[fnwm official] look_brownsteel (steel blue / charcoal)",
      clean: "[fnwm official] look_clean (slate / muted teal)",
      cleanios: "[fnwm official] look_cleanios (gold / light grey)",
      cleanviolet: "[fnwm official] look_cleanviolet (violet / light grey)",
      dusky: "[fnwm official] look_dusky (dusky maroon / charcoal)",
      greenlight: "[fnwm official] look_greenlight (dark forest / green)",
      greyviolet: "[fnwm official] look_greyviolet (violet / embossed grey)",
      ios: "[fnwm official] look_ios (embossed gold / light grey)",
      paper: "[fnwm official] look_paper (flat dark plum)",
      simpleblue: "[fnwm official] look_simpleblue (navy / charcoal)"
    },
    desktop_bg: {
      on: "Show solid desktop backdrop behind tiled windows",
      off: "Hide desktop backdrop (normal wallpaper)",
      toggle: "Toggle desktop backdrop on/off"
    },
    autoapply: {
      on: "Auto-apply window & workspace rules on open, startup, and new workspaces",
      off: "Disable automatic rule application (use apply manually)",
      toggle: "Toggle rule auto-application on/off"
    },
    gap: {
      toggle: "Toggle gap between 0px and saved/default gap (4px)",
      "+": "Increase inter-frame gap by 2px",
      "-": "Decrease inter-frame gap by 2px"
    },
    wm_mode: {
      hlwm: "herbstluftwm mode (manual splits, per-frame layouts, first-class floats)",
      fakenotion: "fakeNotionWM mode (Notion-style tabbed frames, floating frames)"
    },
    set_layout: {
      vertical: "Stack clients top-to-bottom inside active frame",
      horizontal: "Tile clients left-to-right inside active frame",
      max: "Full-frame tabbed stack (parks inactive tabs off-screen)",
      grid: "2D grid of clients inside active frame"
    },
    layout_preset: {
      full: "Single full-screen root frame",
      half: "50/50 vertical split (Left | Right)",
      third: "67/33 vertical split (Main | Side)",
      middle: "3-column centered main layout (20 | 60 | 20)",
      "3col": "Equal 3-column layout (33 | 33 | 33)"
    },
    vm_preset: {
      cycle: "Cycle virtual monitor presets (1 -> 2 -> 3)",
      "1": "Single physical monitor (dock all VMs)",
      "2": "Dual-head 50/50 split (Physical | VM1)",
      "3": "Triple-column split (Physical | VM1 | VM2)"
    },
    last_win: {
      ws: "Jump to previously focused window in current workspace",
      other: "Jump to previously focused window in another workspace",
      any: "Jump to previously focused window across all workspaces"
    },
    flip_ratio: {
      stay: "Keep focus on the same side after flipping split ratio",
      jump: "Follow focused content to the opposite side"
    },
    swap_sides: {
      stay: "Keep focus on the same side after swapping split children",
      jump: "Follow focused content to the opposite side"
    }
  };
  function getActionCurrentValue(name) {
    switch (name) {
      case "demand_auto_jump": {
        const active = Array.from(STATE.demandAutoJump);
        return active.length > 0 ? active.join(", ") : "none";
      }
      case "header_type":
        return STATE.headerType;
      case "title_when":
        return STATE.titleWhen;
      case "float_placement":
        return STATE.floatPlacement;
      case "wallpaper":
        return STATE.bgWallpaper ? "on" : "off";
      case "theme":
        return STATE.fakeNotionWM ? `look_${STATE.fnwmTheme}` : STATE.hlwmTheme;
      case "header_pad": {
        const ss = getScreenState(currentScreen());
        const ht = ss?.physicalPad?.headerTop || 0;
        const hb = ss?.physicalPad?.headerBottom || 0;
        return `HT:${ht} HB:${hb}`;
      }
      case "desktop_bg":
        return STATE.desktopBg ? "on" : "off";
      case "hud":
        return STATE.hudVisible ? "on" : "off";
      case "tab_bars":
        return CONFIG.SHOW_FRAME_TAB_BARS ? "on" : "off";
      case "gap":
        return `${CONFIG.GAP}px`;
      default:
        return null;
    }
  }
  function buildCommandPaletteBodyLines(rawCmdText, cmdQuery) {
    const lines = [];
    const matchedCmds = filterHelpPaletteCommands(cmdQuery);
    if (!cmdQuery) {
      if (STATE.commandHistory.length > 0) {
        const recent = STATE.commandHistory.slice(0, 5);
        lines.push(`─── Recent History (${STATE.commandHistory.length} saved — ↑/↓ or Tab) ───`);
        lines.push(`  ${recent.join("  │  ")}`);
      }
      lines.push("─── Built-in Commands ───");
      for (const c of matchedCmds) {
        lines.push(`  ${c.name}`.padEnd(14, " ") + `: ${c.desc}`);
      }
      const sortedNames = KEYBIND_ACTIONS.map((a) => a.name).sort();
      const cols = 4;
      const colWidth = 19;
      lines.push(`─── WM Actions (${KEYBIND_ACTIONS.length} — type <action> [arg] + Enter, Tab to complete) ───`);
      for (let i = 0; i < sortedNames.length; i += cols) {
        const row = sortedNames.slice(i, i + cols).map((n) => n.padEnd(colWidth, " ")).join("").trimEnd();
        lines.push(`  ${row}`);
      }
      return lines;
    }
    const parts = rawCmdText.trim().split(/\s+/).filter(Boolean);
    const firstTok = (parts[0] || "").toLowerCase();
    const argText = parts.slice(1).join(" ");
    const matchedHistory = STATE.commandHistory.filter((h) => h.toLowerCase().includes(cmdQuery)).slice(0, 4);
    if (matchedHistory.length > 0) {
      lines.push(`─── Matching History (↑/↓ or Tab) ───`);
      lines.push(`  ${matchedHistory.join("  │  ")}`);
    }
    if (matchedCmds.length > 0 && parts.length === 1) {
      for (const c of matchedCmds) {
        lines.push(`  ${c.name}`.padEnd(14, " ") + `: ${c.desc}`);
      }
    }
    const exactAct = KEYBIND_ACTIONS.find((a) => a.name.toLowerCase() === firstTok);
    const matchedActs = exactAct ? [exactAct] : KEYBIND_ACTIONS.filter(
      (a) => `${a.name} ${a.options || ""} ${a.desc}`.toLowerCase().includes(firstTok)
    );
    if (matchedActs.length > 0) {
      if (lines.length > 0) {
        lines.push(`─── Matching WM Actions (${matchedActs.length}) ───`);
      }
      const maxShown = 12;
      for (const act of matchedActs.slice(0, maxShown)) {
        const optsPart = act.options ? ` ${act.options}` : "";
        const readyTag = exactAct && argText ? act.resolve(argText) ? "  [✓ ready]" : "  [invalid arg]" : "";
        const curVal = getActionCurrentValue(act.name);
        const curPart = curVal !== null ? ` (current: ${curVal})` : "";
        lines.push(`  ${act.name}${curPart}${optsPart}${readyTag}`);
        lines.push(`    ${act.desc}  (kb: ${getActionDefaultKeys(act)})`);
        if (exactAct && act.name === exactAct.name) {
          const optMap = ACTION_OPTION_HELP[act.name];
          if (optMap) {
            const lastTok = parts.length >= 2 ? parts[parts.length - 1].toLowerCase() : "";
            const exactHelp = lastTok ? optMap[lastTok] : void 0;
            if (exactHelp) {
              lines.push(`  > ${lastTok} : ${exactHelp}`);
            } else {
              const entries = Object.entries(optMap).filter(
                ([k]) => !lastTok || k.startsWith(lastTok)
              );
              for (const [k, desc] of entries.slice(0, 6)) {
                lines.push(`    ${k.padEnd(14, " ")} : ${desc}`);
              }
              if (entries.length > 6) {
                lines.push(`    ... +${entries.length - 6} more options (Tab to cycle)`);
              }
            }
          }
        }
      }
      if (matchedActs.length > maxShown) {
        lines.push(`  ... +${matchedActs.length - maxShown} more`);
      }
    }
    if (lines.length === 0) {
      lines.push(`  (No command or action matching "${cmdQuery}")`);
    }
    return lines;
  }
  var RULE_OPTION_HELP = {
    class: "Exact case-insensitive app name match (or /regex/i); bare uses focused window",
    app: "Alias for class; exact case-insensitive app name match (or /regex/i)",
    bundle_id: "Exact case-insensitive bundle ID match (or /regex/i); bare uses focused window",
    bundle: "Alias for bundle_id; exact case-insensitive bundle ID match (or /regex/i)",
    title: "Case-insensitive substring title match (or /regex/i); bare uses focused window",
    ws: "Workspace rule target: ws=<1..N|sp|*> or bare for current workspace",
    sp: "Scratchpad target (workspace rule or tag=sp)",
    tag: "Route matching window to workspace (1..N, name) or Scratchpad (sp)",
    floating: "on = float window/WS; off = force tiled",
    "ws-float": "on = float entire workspace; off = tiled workspace",
    pseudotile: "on = center window at preferred size inside tile; off = fill tile",
    pin: "on = sticky floating across all workspaces; off = unpin",
    scratchpad: "on = route window into Scratchpad; off = keep in workspace",
    shade: "on = start rolled up to title bar; off = unshaded",
    size: "WxH, W%xH%, %, or bare (live size) for both float and pseudotile",
    "size-f": "Float/pin size (WxH, W%xH%, %, or bare live size)",
    "size-p": "Pseudotile size (WxH, W%xH%, %, or bare live size)",
    pos: "center, edges/corners, x%,y%, x,y, or bare (live pos) for float & pseudotile",
    "pos-f": "Float position (center, corners, x%,y%, x,y, or bare live pos)",
    "pos-p": "Pseudotile position (center, corners, x%,y%, x,y, or bare live pos)",
    geom: "Bare shorthand capturing both live size and position",
    focus: "on = focus window on open; off = open without stealing focus",
    switchtag: "on = switch to tag=<ws> when opened; off = stay on current WS",
    manage: "off = ignore window completely; on = manage normally",
    once: "on = delete rule automatically after first match",
    keys_inactive: "on = disable all WM hotkeys while focused, off = clear, or comma-separated specs",
    keys_panel_enable: "all, off, or comma-separated panels/keys kept active during keys_inactive",
    preset: "Workspace split preset: full, half, third, middle, 3col",
    layout: "Workspace frame layout: vertical, horizontal, max, grid",
    ratio: "Root split ratio 10..90 (percentage for first child)",
    autoapply: "on / off / toggle auto-applying rules on open, startup, and new workspaces"
  };
  function resolveRuleTokenHelp(rawText) {
    const trimmed = rawText.trim();
    if (!trimmed) return null;
    const toks = trimmed.split(/\s+/).filter(Boolean);
    if (toks.length === 0) return null;
    const lastTok = toks[toks.length - 1];
    const eqIdx = lastTok.indexOf("=");
    const rawKey = (eqIdx >= 0 ? lastTok.slice(0, eqIdx) : lastTok).toLowerCase();
    const rawVal = eqIdx >= 0 ? lastTok.slice(eqIdx + 1).toLowerCase() : "";
    if (rawKey === "preset" && rawVal && ACTION_OPTION_HELP.layout_preset?.[rawVal]) {
      return `preset=${rawVal} : ${ACTION_OPTION_HELP.layout_preset[rawVal]}`;
    }
    if (rawKey === "layout" && rawVal && ACTION_OPTION_HELP.set_layout?.[rawVal]) {
      return `layout=${rawVal} : ${ACTION_OPTION_HELP.set_layout[rawVal]}`;
    }
    if (toks[0].toLowerCase() === "autoapply" && toks.length >= 2 && ACTION_OPTION_HELP.autoapply?.[rawKey]) {
      return `autoapply ${rawKey} : ${ACTION_OPTION_HELP.autoapply[rawKey]}`;
    }
    if (RULE_OPTION_HELP[rawKey]) {
      return `${rawKey} : ${RULE_OPTION_HELP[rawKey]}`;
    }
    return null;
  }
  function buildRulesPanelBodyLines(rawText) {
    const lines = [];
    const info = rulesPanelWinInfo || getCurrentWindowInfo();
    lines.push("─── Current Window Info ───");
    if (info.win) {
      const truncTitle = info.title.length > 64 ? `${info.title.slice(0, 61)}...` : info.title || "(untitled)";
      const matchedNums = [];
      STATE.windowRules.forEach((r, idx) => {
        if (doesRuleMatchInfo(r, info)) matchedNums.push(`#${idx + 1}`);
      });
      lines.push(`  app       : ${info.appName || "(unknown)"}`);
      lines.push(`  class     : ${info.className || "(unknown)"}`);
      lines.push(`  bundle_id : ${info.bundleId || "(none)"}`);
      lines.push(`  title     : ${truncTitle}`);
      lines.push(
        `  location  : ${info.locLabel}  │  pid: ${info.pid ?? "?"}  │  hash: ${info.hash ?? "?"}`
      );
      lines.push(
        `  state     : ${info.stateLabel}  │  frame: ${info.frameLabel}  │  matched: ${matchedNums.length > 0 ? matchedNums.join(", ") : "none"}`
      );
    } else {
      lines.push("  (No active window focused)");
    }
    const curWsInfo = getCurrentWorkspaceRuleInfo();
    lines.push(
      `  workspace : ${curWsInfo.label} (target: ws=${curWsInfo.target} │ layout: ${curWsInfo.layout} │ ${curWsInfo.frameCount} frame${curWsInfo.frameCount === 1 ? "" : "s"} │ ${curWsInfo.isFloating ? "☁ FLOAT" : "tiled"})`
    );
    const trimmed = rawText.trim();
    const isUnruleDraft = /^unrule(?:\s|$)/i.test(trimmed);
    const isRuleDraft = /^rule(?:\s|$)/i.test(trimmed);
    const unruleArgs = isUnruleDraft ? trimmed.replace(/^unrule\s*/i, "") : "";
    const ruleArgs = isRuleDraft ? trimmed.replace(/^rule\s*/i, "") : "";
    const isWsRuleDraft = isRuleDraft && ruleArgs.length > 0 && isWorkspaceRuleInput(ruleArgs);
    const isWsUnruleDraft = isUnruleDraft && unruleArgs.length > 0 && isWorkspaceUnruleInput(unruleArgs);
    let unruleTargetSet = null;
    let unruleWillClearRule = false;
    let unruleClearAll = false;
    let unruleParsed = null;
    let wsUnruleTargetSet = null;
    let wsUnruleWillClearRule = false;
    let wsUnruleClearAll = false;
    let wsUnruleParsed = null;
    if (isUnruleDraft && unruleArgs) {
      const uLow = unruleArgs.trim().toLowerCase();
      if (uLow === "clear" || uLow === "all") {
        unruleClearAll = true;
        wsUnruleClearAll = true;
      } else if (isWsUnruleDraft) {
        wsUnruleParsed = parseWorkspaceUnruleArgs(unruleArgs);
        if (wsUnruleParsed.ok) {
          wsUnruleClearAll = wsUnruleParsed.clearAllWs;
          wsUnruleWillClearRule = wsUnruleParsed.clearRule;
          if (!wsUnruleClearAll) {
            wsUnruleTargetSet = new Set(
              resolveTargetWorkspaceRuleIndices(wsUnruleParsed.ruleIndices, wsUnruleParsed.target)
            );
          }
        }
      } else {
        unruleParsed = parseUnruleArgs(unruleArgs, info);
        if (unruleParsed.ok) {
          unruleClearAll = unruleParsed.clearAll;
          unruleWillClearRule = unruleParsed.clearRule;
          if (!unruleClearAll) {
            unruleTargetSet = new Set(
              resolveTargetRuleIndices(unruleParsed.ruleIndices, unruleParsed.match)
            );
          }
        }
      }
    }
    lines.push(`─── Window Rules (${STATE.windowRules.length}) ───`);
    if (STATE.windowRules.length === 0) {
      lines.push("  (No window rules yet — e.g. rule class/title tag=2 floating=on)");
    } else {
      STATE.windowRules.forEach((r, idx) => {
        let mark = " ";
        if (unruleClearAll) {
          mark = "✗";
        } else if (unruleTargetSet && unruleTargetSet.has(idx)) {
          mark = unruleWillClearRule ? "✗" : "~";
        } else if (info.win && doesRuleMatchInfo(r, info)) {
          mark = "●";
        }
        lines.push(
          `${mark} ${String(idx + 1).padStart(2, " ")} │ ${formatRuleMatch(r.match)}  →  ${formatRuleActions(r.actions)}`
        );
      });
    }
    lines.push(`─── Workspace Rules (${STATE.workspaceRules.length}) ───`);
    if (STATE.workspaceRules.length === 0) {
      lines.push("  (No workspace rules yet — e.g. rule ws=2 preset=half layout=max | rule ws=sp floating=on)");
    } else {
      STATE.workspaceRules.forEach((r, idx) => {
        let mark = " ";
        const matchesCurWs = r.target === "*" || r.target.toLowerCase() === curWsInfo.target.toLowerCase() || curWsInfo.label.toLowerCase().includes(r.target.toLowerCase());
        if (wsUnruleClearAll) {
          mark = "✗";
        } else if (wsUnruleTargetSet && wsUnruleTargetSet.has(idx)) {
          mark = wsUnruleWillClearRule ? "✗" : "~";
        } else if (matchesCurWs) {
          mark = "●";
        }
        lines.push(
          `${mark} ${`W${idx + 1}`.padStart(2, " ")} │ ws=${r.target}  →  ${formatWorkspaceRuleActions(r.actions)}`
        );
      });
    }
    if (isWsRuleDraft) {
      const parsed = parseWorkspaceRuleArgs(ruleArgs);
      lines.push("─── Live Preview (Workspace Rule) ───");
      if (parsed.ok) {
        lines.push(`  ✓ ws=${parsed.target}  →  ${formatWorkspaceRuleActions(parsed.actions)}`);
      } else {
        lines.push(`  … ${parsed.error}`);
      }
    } else if (isRuleDraft && ruleArgs) {
      const parsed = parseRuleArgs(ruleArgs, info);
      lines.push("─── Live Preview (Window Rule) ───");
      if (parsed.ok) {
        const defNote = parsed.defaultedToCurrentClass ? " (default: current class)" : "";
        lines.push(
          `  ✓ ${formatRuleMatch(parsed.match)}  →  ${formatRuleActions(parsed.actions)}${defNote}`
        );
      } else {
        lines.push(`  … ${parsed.error}`);
      }
    } else if (isUnruleDraft && unruleArgs) {
      lines.push("─── Live Preview ───");
      if (unruleClearAll && wsUnruleClearAll) {
        lines.push(
          `  ✗ Will clear ALL rules (${STATE.windowRules.length} window, ${STATE.workspaceRules.length} workspace)`
        );
      } else if (wsUnruleParsed) {
        if (wsUnruleParsed.ok) {
          const count = wsUnruleTargetSet ? wsUnruleTargetSet.size : 0;
          if (wsUnruleParsed.clearAllWs) {
            lines.push(`  ✗ Will clear ALL ${STATE.workspaceRules.length} workspace rule(s)`);
          } else if (count === 0) {
            lines.push("  … No existing workspace rule matches this unrule target");
          } else if (wsUnruleParsed.clearRule) {
            lines.push(`  ✗ Will remove ${count} matching workspace rule(s)`);
          } else {
            lines.push(
              `  ~ Will remove [${wsUnruleParsed.attrKeys.join(", ")}] from ${count} matching workspace rule(s)`
            );
          }
        } else {
          lines.push(`  … ${wsUnruleParsed.error}`);
        }
      } else if (unruleParsed) {
        if (unruleParsed.ok) {
          const count = unruleTargetSet ? unruleTargetSet.size : 0;
          if (count === 0) {
            lines.push("  … No existing rule matches this unrule target");
          } else if (unruleParsed.clearRule) {
            lines.push(`  ✗ Will remove ${count} matching rule(s)`);
          } else {
            lines.push(
              `  ~ Will remove [${unruleParsed.attrKeys.map((k) => RULE_ACTION_CLI_NAMES[k]).join(", ")}] from ${count} matching rule(s)`
            );
          }
        } else {
          lines.push(`  … ${unruleParsed.error}`);
        }
      }
    }
    const ruleTokHelp = resolveRuleTokenHelp(rawText);
    if (ruleTokHelp) {
      lines.push(`  > ${ruleTokHelp}`);
    }
    lines.push(
      "─── Commands (any order; bare class/title/bundle_id/ws/sp = current window/WS) ───",
      "  rule <match> <attrs...>           : Window rule (e.g. rule class/title tag=2 floating=on)",
      "  rule ws[=<#|sp|*>] <ws-attrs...>  : Workspace rule (preset= layout= ratio= ws-float=on|off)",
      "  unrule <#|w#|match> [attrs|clear] : Remove specific attr (e.g. unrule w1 layout) or clear rule",
      "  apply / unapply [#|w#|match]      : Apply or revert window & workspace rules now",
      `  autoapply [on|off|toggle]         : Auto-apply rules on new windows/WS/startup (currently ${STATE.rulesAutoApply ? "ON" : "OFF"})`,
      "  clear                             : Remove all window & workspace rules",
      "  Win Attrs: tag=<ws|sp> floating=on|off pseudotile=on|off pin=on|off scratchpad=on|off shade=on|off",
      "             size[-f|-p][=<WxH|%>] pos[-f|-p][=<center|top-right|x,y>] geom keys_inactive=on|off|<keys>",
      "             keys_panel_enable=<all|off|help,command,rules,goto,pull,send_ws,vm,ws,keybind,shell> focus/switchtag/manage/once",
      "  WS  Attrs: preset=<full|half|third|middle|3col> layout=<vertical|horizontal|max|grid> ratio=<10..90> floating=on|off"
    );
    return lines;
  }
  function executeRulesPanelInput(cmdQuery, info, allowBareClear = false) {
    const trimmed = cmdQuery.trim();
    const low = trimmed.toLowerCase();
    if (allowBareClear && low === "clear") {
      const res = executeUnruleCommand("clear", info || void 0);
      return { handled: true, ...res };
    }
    if (/^rule(?:\s+|$)/i.test(trimmed)) {
      const args = trimmed.replace(/^rule\s*/i, "");
      const res = executeRuleCommand(args, info || void 0);
      return { handled: true, ...res };
    }
    if (/^unrule(?:\s+|$)/i.test(trimmed)) {
      const args = trimmed.replace(/^unrule\s*/i, "");
      const res = executeUnruleCommand(args, info || void 0);
      return { handled: true, ...res };
    }
    if (/^apply(?:\s+|$)/i.test(trimmed)) {
      const args = trimmed.replace(/^apply\s*/i, "");
      const res = applyRulesToOpenWindows(args, info || void 0);
      return { handled: true, ...res };
    }
    if (/^unapply(?:\s+|$)/i.test(trimmed)) {
      const args = trimmed.replace(/^unapply\s*/i, "");
      const res = unapplyRulesFromOpenWindows(args, info || void 0);
      return { handled: true, ...res };
    }
    if (/^autoapply(?:\s+|$)/i.test(trimmed)) {
      const args = trimmed.replace(/^autoapply\s*/i, "");
      const res = setRulesAutoApply(args || "toggle");
      return { handled: true, ...res };
    }
    return { handled: false, ok: false, message: "" };
  }
  function renderHelpOverlay(filterQuery) {
    const scr = currentScreen();
    if (!scr) return;
    if (filterQuery !== void 0) {
      const nextFilter = String(filterQuery || "");
      if (nextFilter !== STATE.helpFilter) {
        helpScrollOffset = 0;
      }
      STATE.helpFilter = nextFilter;
    }
    const isRulesMode = helpRulesMode;
    const isCmdMode = helpCommandMode;
    const rawCmdText = STATE.helpFilter;
    const cmdQuery = rawCmdText.trim().toLowerCase();
    const trimmedCmd = rawCmdText.trimStart();
    const isDebugCmd = isCmdMode && cmdQuery === "debug";
    const isUnkeybindCmd = isCmdMode && /^(?:unkeybind|ukb)\s/i.test(trimmedCmd);
    const isKeyCmd = isCmdMode && (isUnkeybindCmd || /^(?:keybind|kb)\s/i.test(trimmedCmd));
    const isMetaCmd = isCmdMode && (cmdQuery === "meta" || /^meta\s/i.test(trimmedCmd));
    const keyRest = isKeyCmd ? trimmedCmd.replace(/^(?:keybind|kb|unkeybind|ukb)\s*/i, "") : "";
    const helpResult = isCmdMode || isRulesMode ? { matched: [], total: 0 } : filterHelpLines(STATE.helpFilter);
    const matched = helpResult.matched;
    const hasFilter = STATE.helpFilter.trim().length > 0;
    const wmTitle = STATE.fakeNotionWM ? "herbstluftwm (fakeNotion)" : "herbstluftwm";
    const tabBadge = tabCompStatus ? ` │ ${tabCompStatus}` : "";
    const autoBadge = `Auto-Apply: ${STATE.rulesAutoApply ? "ON" : "OFF"}`;
    const baseHeader = isRulesMode ? `─── ${wmTitle} Window Rules (CTRL+${META_LABEL}+/) │ ${autoBadge}${tabBadge} ───` : isDebugCmd ? `─── ${wmTitle} Debug Report (Press Enter to copy to clipboard) ───` : isKeyCmd ? `─── ${wmTitle} Key Overrides (keybind|kb │ unkeybind|ukb)${tabBadge} ───` : isMetaCmd ? `─── ${wmTitle} Modifier Remap (meta <mods> [altmetaMods])${tabBadge} ───` : isCmdMode ? `─── ${wmTitle} Command Panel (${ALTMETA_LABEL}+/)${tabBadge} ───` : hasFilter ? `─── ${wmTitle} Help │ Filter: "${STATE.helpFilter.trim()}" (${matched.length}/${helpResult.total}) ───` : `─── ${wmTitle} Configured Keys (META = ${META_LABEL}, ALTMETA = ${ALTMETA_LABEL}) ───`;
    const rawBody = isRulesMode ? buildRulesPanelBodyLines(rawCmdText) : isDebugCmd ? buildDebugReport().split("\n") : isKeyCmd ? buildKeyOverridesHelpLines(keyRest, isUnkeybindCmd) : isMetaCmd ? buildMetaHelpLines() : isCmdMode ? buildCommandPaletteBodyLines(rawCmdText, cmdQuery) : matched.length > 0 ? matched : [`  (No matching keybindings for "${STATE.helpFilter.trim()}")`];
    if (!STATE.helpModal) {
      const m = new Modal();
      m.appearance = "dark";
      m.font = CONFIG.HUD_FONT;
      m.weight = 12;
      m.duration = 0;
      m.animationDuration = 0;
      m.hasShadow = true;
      m.textAlignment = "left";
      STATE.helpModal = m;
      STATE.helpShown = false;
    }
    const vf = scr.visibleFrame();
    const hasSearch = Boolean(STATE.helpSearching && STATE.helpSearchModal);
    const sf = hasSearch ? STATE.helpSearchModal.frame() : null;
    const searchY = hasSearch && sf ? Math.min(Math.round(vf.y + vf.height - sf.height - 16), Math.round(vf.y + vf.height * 0.88 - sf.height)) : 0;
    const bottomMargin = 20;
    const gapBetweenPanels = 10;
    const availHeight = hasSearch ? Math.max(160, searchY - (vf.y + bottomMargin) - gapBetweenPanels) : Math.max(160, Math.round(vf.height * 0.84));
    const availWidth = Math.max(360, Math.round(vf.width * 0.92));
    const targetWeight = !isCmdMode && rawBody.length > 34 ? 11 : 12;
    STATE.helpModal.weight = targetWeight;
    const approxCharPx = Math.max(6, Math.round(targetWeight * 0.68));
    const maxLineChars = Math.max(48, Math.floor((availWidth - 36) / approxCharPx));
    const body = rawBody.map(
      (line) => line.length > maxLineChars ? line.slice(0, maxLineChars - 1) + "…" : line
    );
    STATE.helpModal.text = "X\nX";
    const probe2 = STATE.helpModal.frame();
    STATE.helpModal.text = "X";
    const probe1 = STATE.helpModal.frame();
    const linePx = Math.max(12, probe2.height - probe1.height);
    const chromePx = Math.max(16, probe1.height - linePx);
    let maxVisibleLines = Math.max(4, Math.floor((availHeight - chromePx) / linePx) - 2);
    helpLastTotalLines = body.length;
    const buildRenderedText = (pageSize) => {
      const maxOff = Math.max(0, body.length - pageSize);
      if (helpScrollOffset > maxOff) helpScrollOffset = maxOff;
      if (helpScrollOffset < 0) helpScrollOffset = 0;
      const isScrollable = body.length > pageSize;
      const visibleBody = isScrollable ? body.slice(helpScrollOffset, helpScrollOffset + pageSize) : body;
      const scrollTag = isScrollable ? ` [${helpScrollOffset + 1}-${helpScrollOffset + visibleBody.length}/${body.length}]` : "";
      const scrollHint = isScrollable ? isCmdMode || isRulesMode ? "  │  PgUp/PgDn or Ctrl+U/D: scroll" : "  │  ↑/↓ or PgUp/PgDn: scroll" : "";
      const header = `${baseHeader}${scrollTag}`;
      const footer = isRulesMode ? `─── Tab: complete  │  ↑/↓: history${scrollHint}  │  Enter: run  │  Esc: close ───` : isDebugCmd ? `─── Enter: copy debug log to clipboard${scrollHint}  │  Esc: close ───` : isKeyCmd ? `─── Tab: complete  │  ↑/↓: history${scrollHint}  │  Enter: apply override  │  Esc: close ───` : isMetaCmd ? `─── Tab: complete  │  ↑/↓: history${scrollHint}  │  Enter: remap modifiers  │  Esc: close ───` : isCmdMode ? `─── Tab: complete  │  ↑/↓: history${scrollHint}  │  Enter: run  │  Esc: close ───` : STATE.helpSearching ? `─── Type to filter${scrollHint}  │  Space or ${ALTMETA_LABEL}+/: Command Panel  │  Esc: close ───` : `─── Press / to filter${scrollHint}  │  Space or ${ALTMETA_LABEL}+/: Command Panel  │  Esc: close ───`;
      return [header].concat(visibleBody, [footer]).join("\n");
    };
    STATE.helpModal.text = buildRenderedText(maxVisibleLines);
    let hf = STATE.helpModal.frame();
    if (hf.height > availHeight && maxVisibleLines > 4) {
      const excessLines = Math.ceil((hf.height - availHeight) / linePx);
      maxVisibleLines = Math.max(4, maxVisibleLines - excessLines);
      STATE.helpModal.text = buildRenderedText(maxVisibleLines);
      hf = STATE.helpModal.frame();
    }
    helpLastPageSize = maxVisibleLines;
    if (hasSearch && STATE.helpSearchModal && sf) {
      STATE.helpSearchModal.origin = {
        x: Math.round(vf.x + (vf.width - sf.width) / 2),
        y: searchY
      };
      STATE.helpModal.origin = {
        x: Math.round(vf.x + (vf.width - hf.width) / 2),
        y: Math.max(Math.round(vf.y + bottomMargin), Math.round(searchY - hf.height - gapBetweenPanels))
      };
    } else {
      STATE.helpModal.origin = {
        x: Math.round(vf.x + (vf.width - hf.width) / 2),
        y: Math.round(vf.y + (vf.height - hf.height) / 2)
      };
    }
    if (!STATE.helpShown) {
      STATE.helpModal.show();
      STATE.helpShown = true;
    }
  }
  function closeHelpSearchInputOnly() {
    STATE.helpSearching = false;
    helpCommandMode = false;
    helpRulesMode = false;
    resetCommandInputNavigation();
    if (STATE.helpSearchModal) {
      try {
        STATE.helpSearchModal.origin = OFFSCREEN_ORIGIN;
        STATE.helpSearchModal.close();
      } catch (e) {
      }
      STATE.helpSearchModal = null;
      syncManagedHotkeysRegistration();
    }
  }
  function openHelpSearchInput(asCommandMode = false, asRulesMode = false) {
    if (!STATE.helpOpen) return;
    closeHelpSearchInputOnly();
    STATE.helpSearching = true;
    helpCommandMode = asCommandMode;
    helpRulesMode = asRulesMode;
    helpScrollOffset = 0;
    resetCommandInputNavigation();
    if (asCommandMode || asRulesMode) {
      STATE.helpFilter = "";
    }
    const scr = currentScreen();
    if (!scr) return;
    const vf = scr.visibleFrame();
    const m = new Modal();
    m.appearance = "dark";
    m.font = CONFIG.HUD_FONT;
    m.weight = 14;
    m.duration = 0;
    m.animationDuration = 0;
    m.hasShadow = true;
    m.isInput = true;
    m.inputPlaceholder = asRulesMode ? "rule | unrule | apply | unapply | autoapply | clear (Tab: complete)..." : asCommandMode ? "Command or WM action (Tab: complete │ ↑/↓: history │ Enter: run)..." : "Filter configured keys & actions...";
    if (!asCommandMode && !asRulesMode && STATE.helpFilter) {
      m.text = STATE.helpFilter;
    }
    m.textDidChange = (value) => {
      if (!STATE.helpOpen) return;
      if (!helpCommandMode && !helpRulesMode && value === " ") {
        openHelpSearchInput(true, false);
        return;
      }
      if (!programmaticHelpInputUpdate) {
        resetCommandInputNavigation();
      }
      renderHelpOverlay(value || "");
    };
    m.textDidCommit = (value) => {
      if (!STATE.helpOpen) return;
      const rawVal = String(value || "");
      if (helpRulesMode) {
        const cmdQuery = rawVal.trim();
        const capturedInfo = rulesPanelWinInfo;
        if (!cmdQuery) {
          closeHelpOverlay();
          return;
        }
        const res = executeRulesPanelInput(cmdQuery, capturedInfo, true);
        if (res.handled) {
          recordCommandHistory(cmdQuery);
          closeHelpOverlay();
          syncManagedHotkeysRegistration();
          notifyToast(res.ok ? `⚙ ${res.message}` : `⚠ ${res.message}`, 1.8);
          return;
        }
        closeHelpOverlay();
        notifyToast("Use: rule | unrule | apply | unapply | autoapply | clear", 1.8);
        return;
      }
      if (helpCommandMode) {
        const cmdQuery = rawVal.trim();
        if (!cmdQuery) {
          closeHelpOverlay();
          return;
        }
        const ruleRes = executeRulesPanelInput(cmdQuery, null, false);
        if (ruleRes.handled) {
          recordCommandHistory(cmdQuery);
          closeHelpOverlay();
          notifyToast(ruleRes.ok ? `⚙ ${ruleRes.message}` : `⚠ ${ruleRes.message}`, 1.8);
          return;
        }
        if (/^(?:keybind|kb)\s+/i.test(cmdQuery)) {
          const keyArgs = cmdQuery.replace(/^(?:keybind|kb)\s+/i, "");
          recordCommandHistory(cmdQuery);
          closeHelpOverlay();
          const res = applyKeyOverrideCommand(keyArgs);
          notifyToast(res.ok ? `⌨ ${res.message}` : `⚠ ${res.message}`, 1.8);
          return;
        }
        if (/^(?:unkeybind|ukb)\s+/i.test(cmdQuery)) {
          const keyArgs = "remove " + cmdQuery.replace(/^(?:unkeybind|ukb)\s+/i, "");
          recordCommandHistory(cmdQuery);
          closeHelpOverlay();
          const res = applyKeyOverrideCommand(keyArgs);
          notifyToast(res.ok ? `⌨ ${res.message}` : `⚠ ${res.message}`, 1.8);
          return;
        }
        if (/^meta\s+/i.test(cmdQuery)) {
          const metaArgs = cmdQuery.replace(/^meta\s+/i, "");
          recordCommandHistory(cmdQuery);
          closeHelpOverlay();
          const res = applyMetaCommand(metaArgs);
          notifyToast(res.ok ? `⌨ ${res.message}` : `⚠ ${res.message}`, 1.8);
          return;
        }
        if (/^debug\s+/i.test(cmdQuery)) {
          const debugArgs = cmdQuery.replace(/^debug\s+/i, "");
          recordCommandHistory(cmdQuery);
          closeHelpOverlay();
          const res = applyDebugCommand(debugArgs);
          notifyToast(res.ok ? `[debug] ${res.message}` : `⚠ ${res.message}`, 2.2);
          return;
        }
        if (/^(?:system_theme|theme)\s+(?:dark|light|toggle)$/i.test(cmdQuery)) {
          const rawArg = cmdQuery.replace(/^(?:system_theme|theme)\s+/i, "").trim().toLowerCase();
          recordCommandHistory(cmdQuery);
          closeHelpOverlay();
          const mode = rawArg;
          const runner = () => {
            setSystemTheme(mode, (res) => {
              notifyToast(res.message, 1.8);
            });
          };
          recordLastExecutedAction(`system_theme ${mode}`, runner);
          runner();
          return;
        }
        const canonicalPaletteName = (name) => {
          if (name === "rc") return "save_prefs";
          if (name === "rl") return "restore_layout";
          if (name === "rv") return "restore_vms";
          if (name === "rf") return "restore_windows";
          if (name === "r") return "restore_all";
          return name;
        };
        const exact = findHelpPaletteCommand(cmdQuery);
        if (exact) {
          recordCommandHistory(cmdQuery);
          closeHelpOverlay();
          if (!["keybind", "unkeybind", "meta", "re", "quit"].includes(exact.name)) {
            recordLastExecutedAction(canonicalPaletteName(exact.name), exact.run);
          }
          exact.run();
          if (STATE.hudVisible && !STATE.monitorLayoutMode) renderPersistentHUD();
          return;
        }
        const actParts = cmdQuery.split(/\s+/).filter(Boolean);
        const actToken = (actParts[0] || "").toLowerCase();
        const actArg = actParts.slice(1).join(" ");
        if (actToken) {
          const exactAction = KEYBIND_ACTIONS.find((a) => a.name.toLowerCase() === actToken);
          const prefixActions = exactAction ? [exactAction] : KEYBIND_ACTIONS.filter((a) => a.name.toLowerCase().startsWith(actToken));
          const targetAction = exactAction || (prefixActions.length === 1 ? prefixActions[0] : null);
          if (targetAction) {
            const fn = targetAction.resolve(actArg || void 0);
            if (fn) {
              recordCommandHistory(cmdQuery);
              closeHelpOverlay();
              const label = `${targetAction.name}${actArg ? " " + actArg : ""}`;
              if (NAV_ACTION_NAMES.has(targetAction.name)) {
                recordLastNavAction(label, fn);
              } else if (!NON_REPEATABLE_ACTION_NAMES.has(targetAction.name)) {
                recordLastExecutedAction(label, fn);
              }
              fn();
              if (STATE.hudVisible && !STATE.monitorLayoutMode) renderPersistentHUD();
            } else {
              closeHelpOverlay();
              notifyToast(
                `Usage: ${targetAction.name}${targetAction.options ? " " + targetAction.options : ""}`,
                1.8
              );
            }
            return;
          }
        }
        const filtered = filterHelpPaletteCommands(cmdQuery);
        if (cmdQuery.length > 0 && filtered.length === 1) {
          recordCommandHistory(cmdQuery);
          closeHelpOverlay();
          if (!["keybind", "unkeybind", "meta", "re", "quit"].includes(filtered[0].name)) {
            recordLastExecutedAction(canonicalPaletteName(filtered[0].name), filtered[0].run);
          }
          filtered[0].run();
          if (STATE.hudVisible && !STATE.monitorLayoutMode) renderPersistentHUD();
          return;
        }
        notifyToast(`Unknown command "${cmdQuery}"`, 1.5);
        closeHelpOverlay();
        return;
      }
      STATE.helpFilter = rawVal;
      closeHelpSearchInputOnly();
      if (STATE.helpOpen) {
        bindHelpKeys(true);
        renderHelpOverlay(STATE.helpFilter);
      }
    };
    STATE.helpSearchModal = m;
    syncManagedHotkeysRegistration();
    bindHelpKeys(false);
    const sf = m.frame();
    const searchY = Math.min(Math.round(vf.y + vf.height - sf.height - 16), Math.round(vf.y + vf.height * 0.88 - sf.height));
    m.origin = {
      x: Math.round(vf.x + (vf.width - sf.width) / 2),
      y: searchY
    };
    m.show();
    renderHelpOverlay(STATE.helpFilter);
    m.focus();
  }
  function closeHelpOverlay(restoreFocus = true) {
    const hadArmedEmpty = preserveArmedEmptyFrameOnModalClose();
    clearHelpKeys();
    closeHelpSearchInputOnly();
    STATE.helpOpen = false;
    STATE.helpFilter = "";
    helpScrollOffset = 0;
    helpLastTotalLines = 0;
    if (STATE.helpModal) {
      try {
        STATE.helpModal.origin = OFFSCREEN_ORIGIN;
        STATE.helpModal.close();
      } catch (e) {
      }
      STATE.helpModal = null;
      STATE.helpShown = false;
    }
    const returnFs = STATE.helpReturnFs;
    STATE.helpReturnFs = null;
    if (!restoreFocus || hadArmedEmpty) return;
    if (returnFs) {
      const targetScr = Screen.all().find((s) => s.identifier() === returnFs.screenId) || currentScreen();
      if (targetScr) {
        const fsTarget = getFullScreenTargetsForScreen(targetScr).find(
          (t) => t.spaceHash === returnFs.spaceHash
        );
        if (fsTarget && focusFullScreenTarget(fsTarget, targetScr)) {
          return;
        }
      }
      return;
    }
    try {
      const scr = currentScreen();
      const curSpace = scr ? scr.currentSpace() : void 0;
      if (curSpace && curSpace.isFullScreen()) {
        return;
      }
    } catch (e) {
    }
    const w = getActiveContextWindow();
    if (w) {
      try {
        setEventGuard(180);
        focusWindowReliably(w);
      } catch (e) {
      }
    }
  }
  function showKeybindingsHelp(asCommandPanel = false, asRulesPanel = false) {
    if (STATE.helpOpen) {
      const alreadySameMode = helpCommandMode === asCommandPanel && helpRulesMode === asRulesPanel;
      closeHelpOverlay();
      if (alreadySameMode) return;
    }
    if (asRulesPanel) {
      rulesPanelWinInfo = getCurrentWindowInfo();
    } else {
      rulesPanelWinInfo = null;
    }
    const scr = currentScreen();
    let openedFromFs = null;
    if (scr) {
      try {
        const curSpace = scr.currentSpace();
        if (curSpace && curSpace.isFullScreen()) {
          const spaceHash = Number(curSpace.hash()) || 0;
          if (spaceHash) {
            if (!STATE.fullScreenSpaces.has(spaceHash)) {
              const app = App.focused();
              const fw = Window.focused() || (app ? app.mainWindow() : null);
              if (fw) recordFullScreenSpace(curSpace, fw, scr);
            }
            openedFromFs = { screenId: scr.identifier(), spaceHash };
          }
        }
      } catch (e) {
      }
    }
    if (STATE.helpModal) {
      try {
        STATE.helpModal.origin = OFFSCREEN_ORIGIN;
        STATE.helpModal.close();
      } catch (e) {
      }
      STATE.helpModal = null;
      STATE.helpShown = false;
    }
    STATE.helpReturnFs = openedFromFs;
    STATE.helpOpen = true;
    STATE.helpSearching = false;
    lastPanelOpenedAt = nowMs();
    STATE.helpFilter = "";
    openHelpSearchInput(asCommandPanel, asRulesPanel);
  }
  function showCommandPanel() {
    showKeybindingsHelp(true, false);
  }
  function showRulesPanel() {
    showKeybindingsHelp(false, true);
  }

  // src/modes.ts
  var activeMonitorDraft = null;
  var monitorDesignerModal = null;
  function isManagedKeyInactive(spec, actionName, inactiveForApp) {
    if (!inactiveForApp || inactiveForApp.mode === "none") return false;
    const isExempt = Boolean(actionName) && inactiveForApp.exemptActions.has(actionName) || Boolean(spec) && inactiveForApp.exemptSpecs.has(spec);
    if (isExempt) return false;
    return inactiveForApp.mode === "all" || inactiveForApp.mode === "specs" && (Boolean(actionName) && inactiveForApp.disabledActions.has(actionName) || Boolean(spec) && inactiveForApp.disabledSpecs.has(spec));
  }
  function syncManagedHotkeysRegistration() {
    const isPausedOrPassthrough = STATE.wmPaused || STATE.hotkeysPassthrough;
    const isInputOpen = Boolean(STATE.promptModal || STATE.helpSearchModal);
    const shouldDisable = isPausedOrPassthrough || isInputOpen || STATE.monitorLayoutMode;
    if (isPausedOrPassthrough && STATE.resizeMode) {
      exitResizeMode();
    }
    if (isPausedOrPassthrough && STATE.monitorLayoutMode) {
      exitMonitorLayoutMode();
    }
    if (isPausedOrPassthrough && STATE.helpOpen) {
      closeHelpOverlay();
    }
    const inactiveForApp = !shouldDisable ? getActiveKeysInactiveForFocusedWindow() : null;
    for (const kh of STATE.managedKeys) {
      try {
        const tagged = kh;
        const spec = tagged.__spec || "";
        const actionName = (tagged.__label || "").split(/\s+/)[0] || "";
        const disableThis = shouldDisable || isManagedKeyInactive(spec, actionName, inactiveForApp);
        if (disableThis) {
          kh.disable();
        } else {
          kh.enable();
        }
      } catch (e) {
      }
    }
    syncVirtualMonitorKeybindings(false);
    syncWindowKeybindings(false);
  }
  function togglePauseWindowManagement() {
    STATE.wmPaused = !STATE.wmPaused;
    syncManagedHotkeysRegistration();
    renderPersistentHUD();
    renderFrameTabBars();
    notifyToast(
      STATE.wmPaused ? `⏸ Window Management PAUSED & hotkeys disabled (${META_LABEL}+F12 to resume)` : "▶ Window Management RESUMED",
      1.8
    );
  }
  function toggleHotkeysPassthrough() {
    STATE.hotkeysPassthrough = !STATE.hotkeysPassthrough;
    syncManagedHotkeysRegistration();
    renderPersistentHUD();
    renderFrameTabBars();
    notifyToast(
      STATE.hotkeysPassthrough ? `⌨ Hotkeys Passthrough ON (all ${META_LABEL} shortcuts passed to apps — ${ALTMETA_LABEL}+F12 to restore)` : "⌨ Hotkeys Passthrough OFF (NotionWM shortcuts active)",
      1.8
    );
  }
  function adjustSplitOrScratchpad(axis, delta) {
    const ctx = getActiveTreeContext();
    const match = findNearestAncestorSplit(ctx.root, ctx.activeFrameId, axis);
    if (match) {
      match.split.ratio = Math.min(0.9, Math.max(0.1, (match.split.ratio || 0.5) + delta));
      applyLayout(ctx.screen, { forceResize: true, focusActive: false });
      return;
    }
    if (ctx.isScratchpad) {
      const box = ctx.screenState.scratchpad.box;
      if (axis === "v") {
        box.w = Math.min(0.96, Math.max(0.3, box.w + delta));
        box.x = Math.max(0.02, (1 - box.w) / 2);
      } else {
        box.h = Math.min(0.96, Math.max(0.3, box.h + delta));
        box.y = Math.max(0.02, (1 - box.h) / 2);
      }
      applyLayout(ctx.screen, { forceResize: true, focusActive: false });
      return;
    }
    if (ctx.virtualMonitor) {
      const box = ctx.virtualMonitor.box;
      if (axis === "v") {
        box.w = Math.min(1, Math.max(0.2, box.w + delta));
        if (box.x + box.w > 1) box.x = Math.max(0, 1 - box.w);
      } else {
        box.h = Math.min(1, Math.max(0.2, box.h + delta));
        if (box.y + box.h > 1) box.y = Math.max(0, 1 - box.h);
      }
      applyLayout(ctx.screen, { forceResize: true, focusActive: false });
    }
  }
  function enterResizeMode() {
    if (STATE.monitorLayoutMode) {
      exitMonitorLayoutMode();
    }
    if (STATE.resizeMode) {
      exitResizeMode();
      return;
    }
    STATE.resizeMode = true;
    const bindTemp = (key, mods, fn) => {
      const id = Key.on(key, mods, fn);
      if (id) STATE.resizeKeys.push(id);
    };
    const resizeOrFloat = (dir, axis, delta) => {
      if (getFocusedFloatingWindow()) {
        hlwmResizeFloatingWindow(dir);
        return;
      }
      if (getFocusedPseudotiledWindow()) {
        hlwmResizePseudotileWindow(dir);
        return;
      }
      adjustSplitOrScratchpad(axis, delta);
    };
    bindTemp("left", [], () => resizeOrFloat("left", "v", -CONFIG.RESIZE_STEP));
    bindTemp("right", [], () => resizeOrFloat("right", "v", CONFIG.RESIZE_STEP));
    bindTemp("up", [], () => resizeOrFloat("up", "h", -CONFIG.RESIZE_STEP));
    bindTemp("down", [], () => resizeOrFloat("down", "h", CONFIG.RESIZE_STEP));
    bindTemp("h", [], () => resizeOrFloat("left", "v", -CONFIG.RESIZE_STEP));
    bindTemp("l", [], () => resizeOrFloat("right", "v", CONFIG.RESIZE_STEP));
    bindTemp("k", [], () => resizeOrFloat("up", "h", -CONFIG.RESIZE_STEP));
    bindTemp("j", [], () => resizeOrFloat("down", "h", CONFIG.RESIZE_STEP));
    if (STATE.fakeNotionWM) {
      bindTemp("b", [], () => resizeOrFloat("left", "v", -CONFIG.RESIZE_STEP));
      bindTemp("f", [], () => resizeOrFloat("right", "v", CONFIG.RESIZE_STEP));
      bindTemp("p", [], () => resizeOrFloat("up", "h", -CONFIG.RESIZE_STEP));
      bindTemp("n", [], () => resizeOrFloat("down", "h", CONFIG.RESIZE_STEP));
      bindTemp("b", ["shift"], () => shiftVmOrFloat("left"));
      bindTemp("f", ["shift"], () => shiftVmOrFloat("right"));
      bindTemp("p", ["shift"], () => shiftVmOrFloat("up"));
      bindTemp("n", ["shift"], () => shiftVmOrFloat("down"));
      bindTemp("left", KEY_CONFIG.META, () => hlwmNudgeFloatingWindow("left"));
      bindTemp("right", KEY_CONFIG.META, () => hlwmNudgeFloatingWindow("right"));
      bindTemp("up", KEY_CONFIG.META, () => hlwmNudgeFloatingWindow("up"));
      bindTemp("down", KEY_CONFIG.META, () => hlwmNudgeFloatingWindow("down"));
      bindTemp("b", KEY_CONFIG.META, () => hlwmNudgeFloatingWindow("left"));
      bindTemp("f", KEY_CONFIG.META, () => hlwmNudgeFloatingWindow("right"));
      bindTemp("p", KEY_CONFIG.META, () => hlwmNudgeFloatingWindow("up"));
      bindTemp("n", KEY_CONFIG.META, () => hlwmNudgeFloatingWindow("down"));
    }
    const shiftVmOrFloat = (dir) => {
      if (snapFocusedVirtualMonitorBox(dir)) return;
      hlwmShiftFloatingWindow(dir);
    };
    bindTemp("left", ["shift"], () => shiftVmOrFloat("left"));
    bindTemp("right", ["shift"], () => shiftVmOrFloat("right"));
    bindTemp("up", ["shift"], () => shiftVmOrFloat("up"));
    bindTemp("down", ["shift"], () => shiftVmOrFloat("down"));
    bindTemp("h", ["shift"], () => shiftVmOrFloat("left"));
    bindTemp("l", ["shift"], () => shiftVmOrFloat("right"));
    bindTemp("k", ["shift"], () => shiftVmOrFloat("up"));
    bindTemp("j", ["shift"], () => shiftVmOrFloat("down"));
    const ctrlResizeOrNudge = (dir) => {
      if (hlwmNudgeFloatingWindow(dir)) return;
      resizeFocusedVirtualMonitorBox(dir);
    };
    bindTemp("left", ["ctrl"], () => ctrlResizeOrNudge("left"));
    bindTemp("right", ["ctrl"], () => ctrlResizeOrNudge("right"));
    bindTemp("up", ["ctrl"], () => ctrlResizeOrNudge("up"));
    bindTemp("down", ["ctrl"], () => ctrlResizeOrNudge("down"));
    bindTemp("h", ["ctrl"], () => ctrlResizeOrNudge("left"));
    bindTemp("l", ["ctrl"], () => ctrlResizeOrNudge("right"));
    bindTemp("k", ["ctrl"], () => ctrlResizeOrNudge("up"));
    bindTemp("j", ["ctrl"], () => ctrlResizeOrNudge("down"));
    bindTemp("c", [], () => {
      centerFocusedWindow();
    });
    bindTemp("=", [], () => {
      resetFocusedSizeOrSplit();
    });
    bindTemp("escape", [], exitResizeMode);
    bindTemp("return", [], exitResizeMode);
    renderPersistentHUD();
    const inVm = Boolean(getActiveTreeContext().virtualMonitor);
    notifyToast(
      inVm ? "Resize Mode (VM): Arrows=split, Ctrl+Arrows=VM size, Shift+Arrows=snap, c center, = reset, Esc exit" : STATE.fakeNotionWM ? `Resize Mode: Arrows/HJKL/FBPN resize, ${META_LABEL}+Arrows/FBPN move float (c center, = reset, Esc/Enter exit)` : "Resize Mode: Arrows/HJKL resize (c center, = reset, Esc/Enter exit)",
      2.2
    );
  }
  function exitResizeMode() {
    for (const id of STATE.resizeKeys) {
      Key.off(id);
    }
    STATE.resizeKeys = [];
    STATE.resizeMode = false;
    renderPersistentHUD();
  }
  function closeMonitorDesignerModal() {
    if (monitorDesignerModal) {
      try {
        monitorDesignerModal.origin = OFFSCREEN_ORIGIN;
        monitorDesignerModal.close();
      } catch (e) {
      }
      monitorDesignerModal = null;
    }
  }
  function renderMonitorDesignerHUD(scr, statusNote) {
    const targetScr = scr || currentScreen();
    const ss = getScreenState(targetScr);
    if (!targetScr || !ss || !activeMonitorDraft) return;
    const draft = activeMonitorDraft;
    const unitBounds = { x: 0, y: 0, width: 1e3, height: 1e3 };
    const leaves = getLeafFrames(draft.root);
    const newCount = leaves.filter((l) => isDraftNewId(l.id)).length;
    const tiledLeafIds = new Set(leaves.map((l) => l.id));
    const overlappingVms = ss.virtualMonitors.filter(
      (v) => v.visible && !tiledLeafIds.has(v.id) && !draft.removedVmIds.has(v.id)
    );
    const freeWsCount = Math.max(
      0,
      ss.workspaces.length - getVisibleWorkspaceIndices(ss).size + draft.removedVmIds.size - newCount
    );
    const formatPadTag = (id) => {
      const p = draft.pads[id];
      if (!p || !p.top && !p.right && !p.bottom && !p.left) return "";
      return `
pad ${p.top}/${p.right}/${p.bottom}/${p.left}`;
    };
    const map = buildAsciiSplitMap(
      draft.root,
      draft.selectedId,
      unitBounds,
      (f, isFocused, rect) => {
        const star = isFocused ? "*" : "";
        const pin = draft.pinnedIds.has(f.id) ? "[P]" : "";
        const bws = draft.boundWsById[f.id];
        const tagPin = bws !== void 0 && bws !== null ? `[T${bws + 1}]` : "";
        const pct = `${Math.round(rect.width / 10)}×${Math.round(rect.height / 10)}%`;
        const padLine = formatPadTag(f.id);
        if (f.id === PHYSICAL_MONITOR_NODE_ID) {
          const wsName2 = ss.workspaces[ss.activeWsIndex]?.name || `WS ${ss.activeWsIndex + 1}`;
          return `${star}Physical
${wsName2}
${pct}${padLine}`;
        }
        if (isDraftNewId(f.id)) {
          return `${star}${pin}${tagPin}+${f.id}
(new VM)
${pct}${padLine}`;
        }
        const vm = ss.virtualMonitors.find((v) => v.id === f.id);
        const vmName = vm ? vm.name : f.id;
        const wsName = vm ? ss.workspaces[vm.wsIndex]?.name || `WS ${vm.wsIndex + 1}` : "";
        return `${star}${pin}${tagPin}${vmName}
${wsName}
${pct}${padLine}`;
      },
      64,
      18
    );
    const selPad = draft.pads[draft.selectedId] || { top: 0, right: 0, bottom: 0, left: 0 };
    const statusParts = [
      `Tiles: ${leaves.length}`,
      newCount > 0 ? `Pending: +${newCount} VM` : "Pending: none",
      `Gap: ${draft.gap}px`,
      `Pad(T/R/B/L): ${selPad.top}/${selPad.right}/${selPad.bottom}/${selPad.left}`,
      `Free WS: ${freeWsCount}`
    ];
    const lines = [
      "─── ◫ Monitor Layout Designer (DRAFT — Enter: Apply │ Esc: Cancel) ───",
      statusNote ? `⚠ ${statusNote}` : statusParts.join("  │  ")
    ];
    if (overlappingVms.length > 0) {
      lines.push(`Overlapping (untouched): ${overlappingVms.map((v) => v.name).join(", ")}`);
    }
    lines.push(
      map,
      "  u : H-Split  │  o : V-Split  │  Space : Explode  │  r : Remove",
      "  HJKL/Arr : Focus  │  Shift+HJKL : Swap  │  Ctrl+HJKL : Resize  │  = : 50/50",
      "  g : Cycle Gap (0/6/12/24)  │  Shift+p : Cycle Pad  │  ⌫ : Clear Pad",
      "  p : Pin VM  │  t : Bind WS  │  f : Float  │  0 : Reset"
    );
    const text = lines.join("\n");
    if (!monitorDesignerModal) {
      const m = new Modal();
      m.appearance = "dark";
      m.font = CONFIG.HUD_FONT;
      m.weight = 14;
      m.duration = 0;
      m.animationDuration = 0;
      m.hasShadow = true;
      m.textAlignment = "left";
      m.text = text;
      const mf = m.frame();
      const vf = targetScr.visibleFrame();
      m.origin = {
        x: Math.round(vf.x + (vf.width - mf.width) / 2),
        y: Math.round(vf.y + (vf.height - mf.height) / 2)
      };
      m.show();
      monitorDesignerModal = m;
    } else {
      monitorDesignerModal.text = text;
      const mf = monitorDesignerModal.frame();
      const vf = targetScr.visibleFrame();
      monitorDesignerModal.origin = {
        x: Math.round(vf.x + (vf.width - mf.width) / 2),
        y: Math.round(vf.y + (vf.height - mf.height) / 2)
      };
    }
  }
  function enterMonitorLayoutMode() {
    if (STATE.resizeMode) {
      exitResizeMode();
    }
    if (STATE.monitorLayoutMode) {
      exitMonitorLayoutMode(false);
      return;
    }
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    activeMonitorDraft = createMonitorDraft(ss);
    STATE.monitorLayoutMode = true;
    syncManagedHotkeysRegistration();
    const bindTemp = (key, mods, fn) => {
      const id = Key.on(key, mods, fn);
      if (id) STATE.monitorLayoutKeys.push(id);
    };
    const runDraft = (fn) => {
      if (!activeMonitorDraft) return;
      const res = fn(activeMonitorDraft);
      renderMonitorDesignerHUD(scr, typeof res === "string" ? res : null);
    };
    bindTemp("h", [], () => runDraft((d) => draftFocusDirection(d, "left")));
    bindTemp("j", [], () => runDraft((d) => draftFocusDirection(d, "down")));
    bindTemp("k", [], () => runDraft((d) => draftFocusDirection(d, "up")));
    bindTemp("l", [], () => runDraft((d) => draftFocusDirection(d, "right")));
    bindTemp("left", [], () => runDraft((d) => draftFocusDirection(d, "left")));
    bindTemp("down", [], () => runDraft((d) => draftFocusDirection(d, "down")));
    bindTemp("up", [], () => runDraft((d) => draftFocusDirection(d, "up")));
    bindTemp("right", [], () => runDraft((d) => draftFocusDirection(d, "right")));
    bindTemp("tab", [], () => runDraft((d) => draftCycleSelection(d, 1)));
    bindTemp("tab", ["shift"], () => runDraft((d) => draftCycleSelection(d, -1)));
    bindTemp("h", ["shift"], () => runDraft((d) => draftSwapDirection(d, "left")));
    bindTemp("j", ["shift"], () => runDraft((d) => draftSwapDirection(d, "down")));
    bindTemp("k", ["shift"], () => runDraft((d) => draftSwapDirection(d, "up")));
    bindTemp("l", ["shift"], () => runDraft((d) => draftSwapDirection(d, "right")));
    bindTemp("left", ["shift"], () => runDraft((d) => draftSwapDirection(d, "left")));
    bindTemp("down", ["shift"], () => runDraft((d) => draftSwapDirection(d, "down")));
    bindTemp("up", ["shift"], () => runDraft((d) => draftSwapDirection(d, "up")));
    bindTemp("right", ["shift"], () => runDraft((d) => draftSwapDirection(d, "right")));
    bindTemp("h", ["ctrl"], () => runDraft((d) => draftResize(d, "left")));
    bindTemp("j", ["ctrl"], () => runDraft((d) => draftResize(d, "down")));
    bindTemp("k", ["ctrl"], () => runDraft((d) => draftResize(d, "up")));
    bindTemp("l", ["ctrl"], () => runDraft((d) => draftResize(d, "right")));
    bindTemp("left", ["ctrl"], () => runDraft((d) => draftResize(d, "left")));
    bindTemp("down", ["ctrl"], () => runDraft((d) => draftResize(d, "down")));
    bindTemp("up", ["ctrl"], () => runDraft((d) => draftResize(d, "up")));
    bindTemp("right", ["ctrl"], () => runDraft((d) => draftResize(d, "right")));
    bindTemp("=", [], () => runDraft((d) => draftResetSplit(d)));
    bindTemp("=", ["shift"], () => runDraft((d) => draftEqualizeAll(d)));
    bindTemp("u", [], () => runDraft((d) => draftSplit(d, "h")));
    bindTemp("o", [], () => runDraft((d) => draftSplit(d, "v")));
    bindTemp("space", [], () => runDraft((d) => draftExplode(d)));
    bindTemp("r", [], () => runDraft((d) => draftRemoveSelected(d)));
    bindTemp("p", [], () => runDraft((d) => draftTogglePinSelected(d)));
    bindTemp("t", [], () => runDraft((d) => draftToggleBindTagSelected(d, ss.activeWsIndex, ss)));
    bindTemp("p", ["shift"], () => runDraft((d) => draftCyclePadPreset(d)));
    bindTemp("g", [], () => runDraft((d) => draftCycleGapPreset(d)));
    bindTemp("delete", [], () => runDraft((d) => draftClearPad(d)));
    bindTemp("f", [], () => runDraft((d) => draftFloatSelected(d)));
    bindTemp("0", [], () => runDraft((d) => draftResetToPhysicalOnly(d)));
    bindTemp("escape", [], () => exitMonitorLayoutMode(false));
    bindTemp("f8", ["ctrl", ...KEY_CONFIG.META], () => exitMonitorLayoutMode(false));
    bindTemp("return", [], () => exitMonitorLayoutMode(true));
    bindTemp("keypadEnter", [], () => exitMonitorLayoutMode(true));
    renderPersistentHUD(scr);
    renderMonitorDesignerHUD(scr);
  }
  function exitMonitorLayoutMode(applyChanges = false) {
    const scr = currentScreen();
    const draftToCommit = applyChanges ? activeMonitorDraft : null;
    for (const id of STATE.monitorLayoutKeys) {
      Key.off(id);
    }
    STATE.monitorLayoutKeys = [];
    STATE.monitorLayoutMode = false;
    syncManagedHotkeysRegistration();
    activeMonitorDraft = null;
    closeMonitorDesignerModal();
    if (draftToCommit) {
      commitMonitorDraft(draftToCommit, scr);
    } else {
      renderPersistentHUD(scr);
    }
  }

  // src/events.ts
  var lastUntrackedAdoptAt = 0;
  function syncExistingWindows() {
    const t0 = Date.now();
    const allScreens = Screen.all();
    const curSpaceByScreen = {};
    const fsSpaceByHash = /* @__PURE__ */ new Map();
    const screenByFsHash = /* @__PURE__ */ new Map();
    for (let sIdx = 0; sIdx < allScreens.length; sIdx++) {
      const scr = allScreens[sIdx];
      const sid = scr.identifier();
      getScreenState(scr);
      try {
        const curSp = scr.currentSpace();
        if (curSp && curSp.isNormal()) {
          curSpaceByScreen[sid] = curSp;
        }
        const spaces = scr.spaces() || [];
        for (const sp of spaces) {
          if (sp.isFullScreen()) {
            const sh = Number(sp.hash());
            fsSpaceByHash.set(sh, sp);
            screenByFsHash.set(sh, scr);
          } else if (!curSpaceByScreen[sid] && sp.isNormal()) {
            curSpaceByScreen[sid] = sp;
          }
        }
      } catch (e) {
      }
    }
    let focusedWin;
    let focusedHash = 0;
    try {
      focusedWin = Window.focused();
      if (focusedWin) focusedHash = Number(focusedWin.hash()) || 0;
    } catch (e) {
    }
    const tScreensMs = Date.now() - t0;
    const tApps0 = Date.now();
    let guiApps = [];
    try {
      guiApps = App.all().filter(isLikelyGuiApp);
    } catch (e) {
    }
    const tAppListMs = Date.now() - tApps0;
    const byScreen = {};
    const seenWinHashes = /* @__PURE__ */ new Set();
    const appTimings = [];
    for (const app of guiApps) {
      const tAppStart = Date.now();
      let appName = "?";
      try {
        appName = app.name() || "?";
      } catch (e) {
      }
      let wins = [];
      try {
        wins = app.windows() || [];
      } catch (e) {
        appTimings.push({ name: appName, ms: Date.now() - tAppStart, wins: -1 });
        continue;
      }
      for (const w of wins) {
        let h = 0;
        try {
          h = Number(w.hash()) || 0;
        } catch (e) {
          continue;
        }
        if (!h || seenWinHashes.has(h)) continue;
        let isNormalWin = false;
        try {
          isNormalWin = w.isNormal() && !w.isMinimized();
        } catch (e) {
          continue;
        }
        if (!isNormalWin) continue;
        let wSpaces = null;
        if (fsSpaceByHash.size > 0) {
          try {
            wSpaces = w.spaces();
          } catch (e) {
          }
          let isOnFsSpace = false;
          if (wSpaces && wSpaces.length > 0) {
            for (const sp of wSpaces) {
              const sh = Number(sp.hash());
              if (fsSpaceByHash.has(sh)) {
                recordFullScreenSpace(fsSpaceByHash.get(sh), w, screenByFsHash.get(sh));
                isOnFsSpace = true;
              }
            }
          }
          if (isOnFsSpace) {
            seenWinHashes.add(h);
            continue;
          }
        }
        if (!isManageableWindow(w, false)) continue;
        const scr = w.screen() || Screen.main();
        if (!scr) continue;
        const sid = scr.identifier();
        const targetDesktopSpace = curSpaceByScreen[sid];
        if (targetDesktopSpace) {
          if (!wSpaces) {
            try {
              wSpaces = w.spaces();
            } catch (e) {
            }
          }
          if (wSpaces && wSpaces.length > 0 && !wSpaces.some((s) => s.isEqual(targetDesktopSpace))) {
            continue;
          }
        }
        seenWinHashes.add(h);
        if (!byScreen[sid]) byScreen[sid] = { screen: scr, wins: [] };
        if (h === focusedHash) {
          byScreen[sid].wins.unshift(w);
        } else {
          byScreen[sid].wins.push(w);
        }
      }
      const appMs = Date.now() - tAppStart;
      if (appMs >= 10) {
        appTimings.push({ name: appName, ms: appMs, wins: wins.length });
      }
    }
    const tScanAppsMs = Date.now() - tApps0;
    for (const sid of Object.keys(byScreen)) {
      const { screen, wins } = byScreen[sid];
      if (wins.length === 0) continue;
      const ss = getScreenState(screen);
      if (!ss) continue;
      const ws = getActiveWorkspace(ss);
      const frames = getLeafFrames(ws.root);
      const firstFrame = frames[0];
      if (!firstFrame) continue;
      const wsBounds = getEffectivePhysicalBounds(ss, screen.flippedVisibleFrame(), screen);
      for (const win of wins) {
        const h = registerWindow(win);
        if (h && !findWindowLocation(h)) {
          if (STATE.fakeNotionWM && ws.floating) {
            attachWindowToTargetContainer(win, ws, wsBounds);
          } else {
            firstFrame.tabs.push(h);
          }
        }
      }
      firstFrame.activeTab = 0;
      firstFrame.tabScrollOffset = 0;
      normalizeFrameTabsAndScroll(firstFrame);
      ws.activeFrameId = firstFrame.id;
    }
    if (STATE.rulesAutoApply && STATE.workspaceRules.length > 0) {
      applyAllWorkspaceRulesAcrossScreens();
    }
    if (!isNonMac() && STATE.desktopBg) {
      syncMacDesktopBgDaemon(true);
    }
    const tApply0 = Date.now();
    for (const scr of allScreens) {
      applyLayout(scr, { forceResize: false, raiseAll: false, raiseActive: true, focusActive: false });
    }
    const tApplyMs = Date.now() - tApply0;
    persistWindowRestoreLedger(true);
    appTimings.sort((a, b) => b.ms - a.ms);
    const topSlow = appTimings.slice(0, 8).map((a) => `${a.name}:${a.ms}ms(${a.wins}w)`).join(", ");
    return [
      `syncBreakdown: screens=${tScreensMs}ms, appList=${tAppListMs}ms (${guiApps.length} guiApps), scanApps=${tScanAppsMs}ms, applyLayout=${tApplyMs}ms`,
      `slowApps(>=10ms): ${topSlow || "none"}`
    ].join("\n");
  }
  function routeWindowToActiveSplit(win, options) {
    if (STATE.wmPaused || !win) return false;
    const opts = options || {};
    dlog("route", () => `route> src=${opts.src || "?"} ${fmtWin(win)}`);
    if (!isManageableWindow(win, Boolean(opts.allowUntitled))) {
      dlog("route", () => `REJECT unmanageable ${fmtWin(win)}`);
      return false;
    }
    const existingReg = findExistingRegisteredHash(win);
    const existingRegLoc = existingReg !== null ? findWindowLocation(existingReg) : null;
    if (!existingRegLoc) {
      const tabOwnerHash = findNativeTabGroupOwnerHash(win);
      if (tabOwnerHash && tabOwnerHash !== existingReg) {
        if (existingReg !== null) {
          delete STATE.windows[existingReg];
        }
        dlog("route", () => `ADOPT native-tab ${fmtWin(win)} into #${tabOwnerHash} (${STATE.windows[tabOwnerHash]?.title || "?"})`);
        adoptNativeTabIntoExistingEntry(tabOwnerHash, win);
        renderPersistentHUD();
        renderFrameTabBars();
        return true;
      }
    }
    const h = registerWindow(win);
    if (!h) return false;
    const existingLoc = findWindowLocation(h);
    if (existingLoc && !opts.allowMoveExisting) {
      dlog("route", () => `REJECT already-located #${h} (${existingLoc.type}) ${fmtWin(win)}`);
      return false;
    }
    const clearRecentActivateUrgentForSamePid = () => {
      const newPid = STATE.windows[h]?.pid;
      if (existingLoc || !newPid) return;
      const attachNow = nowMs();
      for (const [uh, entry] of Array.from(STATE.urgent.entries())) {
        if (entry.reason === "activate" && attachNow - entry.at <= 3e3 && STATE.windows[uh]?.pid === newPid) {
          STATE.urgent.delete(uh);
        }
      }
    };
    if (!existingLoc && STATE.pendingSpawnOnTag) {
      const pending = STATE.pendingSpawnOnTag;
      STATE.pendingSpawnOnTag = null;
      if (Date.now() <= pending.expiresAt) {
        const scrSpawn = win.screen() || currentScreen();
        const ssSpawn = getScreenState(scrSpawn);
        if (scrSpawn && ssSpawn) {
          if (pending.isScratchpad) {
            const spBounds = boxToRect(scrSpawn.flippedVisibleFrame(), ssSpawn.scratchpad.box);
            const spFrame = findFrameById(ssSpawn.scratchpad.root, ssSpawn.scratchpad.activeFrameId) || getLeafFrames(ssSpawn.scratchpad.root)[0];
            const attached2 = attachWindowToTargetContainer(win, ssSpawn.scratchpad, spBounds, {
              targetTiledFrame: spFrame
            });
            if (attached2) {
              STATE.armedEmptyFrame = null;
              applyLayout(scrSpawn, {
                forceResize: true,
                raiseAll: true,
                raiseActive: ssSpawn.scratchpad.visible,
                focusActive: ssSpawn.scratchpad.visible && ssSpawn.scratchpad.focused
              });
              if (!ssSpawn.scratchpad.visible) {
                markWindowUrgent(h, "spawn");
              }
              return true;
            }
          } else {
            const targetWs = ssSpawn.workspaces[pending.wsIndex];
            if (targetWs) {
              const destFrame = findFrameById(targetWs.root, targetWs.activeFrameId) || getLeafFrames(targetWs.root)[0];
              const wsBounds = getEffectivePhysicalBounds(ssSpawn, scrSpawn.flippedVisibleFrame(), scrSpawn);
              const attached2 = attachWindowToTargetContainer(win, targetWs, wsBounds, {
                targetTiledFrame: destFrame
              });
              if (attached2) {
                clearRecentActivateUrgentForSamePid();
                STATE.armedEmptyFrame = null;
                applyLayout(scrSpawn, {
                  forceResize: true,
                  raiseAll: true,
                  raiseActive: ssSpawn.activeWsIndex === targetWs.index,
                  focusActive: ssSpawn.activeWsIndex === targetWs.index
                });
                if (!getVisibleWorkspaceIndices(ssSpawn).has(targetWs.index)) {
                  markWindowUrgent(h, "spawn");
                }
                return true;
              }
            }
          }
        }
      }
    }
    if (!existingLoc && STATE.rulesAutoApply && STATE.windowRules.length > 0) {
      const ruleOutcome = applyRulesToNewWindow(win, h);
      dlog("route", () => `rules → ${ruleOutcome} #${h} ${fmtWin(win)}`);
      if (ruleOutcome === "unmanaged") {
        return false;
      }
      if (ruleOutcome === "handled") {
        clearRecentActivateUrgentForSamePid();
        STATE.armedEmptyFrame = null;
        renderPersistentHUD();
        return true;
      }
    }
    const scr = win.screen() || currentScreen();
    const ctx = getActiveTreeContext(scr);
    const container = ctx.isScratchpad ? ctx.screenState.scratchpad : ctx.workspace;
    let targetFrame = null;
    if (STATE.armedEmptyFrame) {
      targetFrame = findFrameById(ctx.root, STATE.armedEmptyFrame.frameId);
    }
    if (!targetFrame) {
      targetFrame = findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root)[0] || null;
    }
    const attached = attachWindowToTargetContainer(win, container, ctx.bounds, {
      targetTiledFrame: targetFrame
    });
    if (attached) {
      clearRecentActivateUrgentForSamePid();
      dlog(
        "route",
        () => `ATTACHED #${h} → ${fmtCtx(ctx)}/${attached.id}[${attached.layout || "vertical"}] tab${attached.activeTab}/${attached.tabs.length} ${fmtWin(win)}`
      );
      STATE.armedEmptyFrame = null;
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      return true;
    }
    dlog("route", () => `attach FAILED #${h} ${fmtWin(win)}`);
    return false;
  }
  function pollAppForNewWindow(app) {
    if (!app || STATE.wmPaused) return;
    const delays = [0.05, 0.2, 0.5, 0.9, 1.3];
    for (const d of delays) {
      Timer.after(d, () => {
        if (STATE.wmPaused || STATE.isApplyingLayout) return;
        try {
          const seen = /* @__PURE__ */ new Set();
          const candidates = [];
          const pushUnique = (w) => {
            if (!w) return;
            let rh = 0;
            try {
              rh = Number(w.hash()) || 0;
            } catch (e) {
            }
            if (rh !== 0) {
              if (seen.has(rh)) return;
              seen.add(rh);
            }
            candidates.push(w);
          };
          pushUnique(app.mainWindow() || Window.focused());
          try {
            for (const w of app.windows() || []) pushUnique(w);
          } catch (e) {
          }
          const ctx = getActiveTreeContext();
          for (let i = 0; i < candidates.length; i++) {
            const mw = candidates[i];
            if (!mw || !isManageableWindow(mw, true)) continue;
            const existing = findExistingRegisteredHash(mw);
            const loc = existing !== null ? findWindowLocation(existing) : null;
            if (!loc) {
              dlog("route", () => `poll route unlocated ${fmtWin(mw)}`);
              routeWindowToActiveSplit(mw, { allowUntitled: true, allowMoveExisting: false, src: "poll" });
            } else {
              const h = existing;
              const armed = Boolean(
                i === 0 && STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === ctx.activeFrameId
              );
              const originHash = STATE.armedEmptyFrame ? STATE.armedEmptyFrame.originWinHash : null;
              if (armed && h !== originHash && !STATE.parked.has(h)) {
                dlog("route", () => `poll armed-move #${h} ${fmtWin(mw)}`);
                routeWindowToActiveSplit(mw, { allowUntitled: true, allowMoveExisting: true, src: "poll-armed" });
              }
            }
          }
        } catch (e) {
        }
      });
    }
  }
  function resolveModelActiveHash(ss) {
    if (!ss) return null;
    const sp = ss.scratchpad;
    if (sp.visible && sp.focused) {
      if (sp.activeFloatingFrameId) {
        const ff = getContainerFloatingFrames(sp).find((f3) => f3.id === sp.activeFloatingFrameId);
        if (ff && ff.tabs.length > 0) {
          return ff.tabs[Math.min(ff.activeTab, ff.tabs.length - 1)] ?? null;
        }
      }
      const f2 = findFrameById(sp.root, sp.activeFrameId);
      return f2 && f2.tabs.length > 0 ? f2.tabs[Math.min(f2.activeTab, f2.tabs.length - 1)] ?? null : null;
    }
    const ws = getActiveWorkspace(ss);
    if (!ws) return null;
    if (ws.activeFloatingFrameId) {
      const ff = getContainerFloatingFrames(ws).find((f2) => f2.id === ws.activeFloatingFrameId);
      if (ff && ff.tabs.length > 0) {
        return ff.tabs[Math.min(ff.activeTab, ff.tabs.length - 1)] ?? null;
      }
    }
    const f = findFrameById(ws.root, ws.activeFrameId);
    return f && f.tabs.length > 0 ? f.tabs[Math.min(f.activeTab, f.tabs.length - 1)] ?? null : null;
  }
  function healContainerFocusToWorkspace(ss, ws) {
    const matchingVm = ss.virtualMonitors.find((v) => v.visible && v.wsIndex === ws.index);
    if (matchingVm) {
      ss.scratchpad.focused = false;
      ss.activeVirtualMonitorId = matchingVm.id;
      ss.lastVirtualMonitorId = matchingVm.id;
    } else if (ws.index === ss.activeWsIndex) {
      ss.scratchpad.focused = false;
      ss.activeVirtualMonitorId = null;
    }
  }
  function handleClosedWindow(win) {
    if (STATE.wmPaused || !win) return;
    let h = null;
    try {
      h = findExistingRegisteredHash(win) || Number(win.hash());
    } catch (e) {
    }
    if (!h) return;
    const closingMeta = STATE.windows[h];
    if (closingMeta && closingMeta.pid && !STATE.parked.has(h)) {
      try {
        const app = App.all().find((a) => a.processIdentifier() === closingMeta.pid);
        if (app && appUsesNativeMacOSTabs(app)) {
          const survivor = app.mainWindow();
          if (survivor && !survivor.isEqual(win) && survivor.isVisible()) {
            const survHash = findExistingRegisteredHash(survivor);
            if (!survHash || survHash === h) {
              const prevRect = closingMeta.lastAppliedRect;
              const survRect = survivor.frame();
              if (prevRect && survRect && Math.abs(prevRect.x - survRect.x) <= 12 && Math.abs(prevRect.y - survRect.y) <= 12 && Math.abs(prevRect.width - survRect.width) <= 12 && Math.abs(prevRect.height - survRect.height) <= 12) {
                dlog("close", () => `SURVIVOR-SWAP #${h} → ${fmtWin(survivor)} (prevApplied ${fmtRect(prevRect)})`);
                adoptNativeTabIntoExistingEntry(h, survivor);
                renderPersistentHUD();
                renderFrameTabBars();
                return;
              }
            }
          }
        }
      } catch (e) {
      }
    }
    const loc = findWindowLocation(h);
    const closedTabIndex = loc && loc.type !== "floating" && typeof loc.tabIndex === "number" ? loc.tabIndex : -1;
    const closeNow = nowMs();
    STATE.lastWindowCloseAt = closeNow;
    clearWindowUrgent(h, true);
    for (const [uh, entry] of Array.from(STATE.urgent.entries())) {
      if (entry.reason === "activate" && closeNow - entry.at <= 250) {
        STATE.urgent.delete(uh);
      }
    }
    detachWindowEverywhere(h);
    clearAdoptExemption(h);
    try {
      clearAdoptExemption(Number(win.hash()));
    } catch (e) {
    }
    dlog("close", () => {
      const where = !loc || loc.type === "floating" ? loc ? loc.type : "none" : loc.type === "scratchpad" ? `sp/${loc.frame.id}/tab${loc.tabIndex}` : loc.type === "floating_frame" ? `${loc.isScratchpad ? "sp" : `ws${loc.workspace ? loc.workspace.index : "?"}`}/FF/${loc.frame.id}/tab${loc.tabIndex}` : `ws${loc.workspace ? loc.workspace.index : "?"}/${loc.frame.id}/tab${loc.tabIndex}`;
      return `DETACH #${h} loc=${where} ${closingMeta ? `${closingMeta.appName || "?"}:${closingMeta.title || "?"}` : "(unregistered)"}`;
    });
    STATE.tagged.delete(h);
    STATE.parked.delete(h);
    STATE.shaded.delete(h);
    STATE.pseudotiled.delete(h);
    STATE.pinnedWindows.delete(h);
    delete STATE.ruleAppliedSnapshots[h];
    STATE.minimized = STATE.minimized.filter((m) => m.hash !== h);
    STATE.fullScreenWinHashes.delete(h);
    for (const [sHash, entry] of STATE.fullScreenSpaces.entries()) {
      if (entry.winHash === h) {
        STATE.fullScreenSpaces.delete(sHash);
      }
    }
    delete STATE.windows[h];
    schedulePersistWindowRestoreLedger();
    if (loc) {
      setEventGuard(450);
      STATE.armedEmptyFrame = null;
      const scr = (loc.type !== "floating" ? Screen.all().find((s) => s.identifier() === loc.screenState.screenId) : null) || currentScreen();
      const ss = loc.type !== "floating" ? loc.screenState : getScreenState(scr);
      const focusedVm = ss ? getFocusedVirtualMonitor(ss) : null;
      const spFocused = Boolean(ss && ss.scratchpad.visible && ss.scratchpad.focused);
      let wasInFocusedContainer = false;
      if (loc.type === "scratchpad") {
        wasInFocusedContainer = spFocused;
      } else if (loc.type === "floating_frame") {
        if (loc.isScratchpad) {
          wasInFocusedContainer = spFocused;
        } else if (!spFocused && loc.workspace) {
          if (focusedVm) {
            wasInFocusedContainer = loc.workspace.index === focusedVm.wsIndex;
          } else {
            wasInFocusedContainer = loc.workspace.index === loc.screenState.activeWsIndex;
          }
        }
      } else if (loc.type === "workspace") {
        if (!spFocused) {
          if (focusedVm) {
            wasInFocusedContainer = loc.workspace.index === focusedVm.wsIndex;
          } else {
            wasInFocusedContainer = loc.workspace.index === loc.screenState.activeWsIndex;
          }
        }
      }
      let shouldPinToCloseLoc = false;
      if (loc.type !== "floating") {
        let osHash = null;
        try {
          const fw = Window.focused();
          if (fw) osHash = Number(fw.hash()) || null;
        } catch (e) {
        }
        if (osHash === h) osHash = null;
        if (!osHash) {
          shouldPinToCloseLoc = STATE.focusHistory.length > 0 && STATE.focusHistory[0] === h;
        } else {
          const osLoc = findWindowLocation(osHash);
          if (!osLoc) {
            shouldPinToCloseLoc = false;
          } else if (osLoc.type !== "floating" && osLoc.frame === loc.frame && loc.frame.tabs.includes(osHash)) {
            shouldPinToCloseLoc = true;
          } else {
            shouldPinToCloseLoc = osHash !== resolveModelActiveHash(ss);
          }
        }
      }
      const pinnedTabIdx = closedTabIndex <= 0 ? 0 : closedTabIndex - 1;
      if (loc.type === "floating_frame") {
        normalizeFrameTabsAndScroll(loc.frame);
        if (loc.frame.tabs.length > 0 && (wasInFocusedContainer || shouldPinToCloseLoc)) {
          if (shouldPinToCloseLoc) {
            if (loc.isScratchpad) {
              loc.screenState.scratchpad.focused = true;
              loc.screenState.scratchpad.activeFloatingFrameId = loc.frame.id;
            } else if (loc.workspace) {
              healContainerFocusToWorkspace(loc.screenState, loc.workspace);
              loc.workspace.activeFloatingFrameId = loc.frame.id;
            }
            loc.frame.activeTab = Math.max(0, Math.min(loc.frame.tabs.length - 1, pinnedTabIdx));
          }
          const nextHash = loc.frame.tabs[loc.frame.activeTab];
          if (nextHash) recordWindowFocus(nextHash);
        }
      } else if (loc.type !== "floating") {
        normalizeFrameTabsAndScroll(loc.frame);
        if (loc.frame.tabs.length === 0) {
          const containerRoot = loc.type === "scratchpad" ? loc.screenState.scratchpad.root : loc.workspace.root;
          const siblingWithTabs = getLeafFrames(containerRoot).find(
            (f) => f.id !== loc.frame.id && f.tabs.length > 0
          );
          if (siblingWithTabs) {
            if (loc.type === "scratchpad") {
              loc.screenState.scratchpad.activeFrameId = siblingWithTabs.id;
            } else {
              loc.workspace.activeFrameId = siblingWithTabs.id;
            }
            applyLayout(scr, {
              forceResize: false,
              raiseActive: wasInFocusedContainer,
              focusActive: wasInFocusedContainer
            });
            return;
          }
        } else if (shouldPinToCloseLoc) {
          if (loc.type === "scratchpad") {
            loc.screenState.scratchpad.focused = true;
            loc.screenState.scratchpad.activeFrameId = loc.frame.id;
            loc.screenState.scratchpad.activeFloatingFrameId = null;
          } else if (loc.workspace) {
            healContainerFocusToWorkspace(loc.screenState, loc.workspace);
            loc.workspace.activeFrameId = loc.frame.id;
            loc.workspace.activeFloatingFrameId = null;
          }
          loc.frame.activeTab = Math.max(0, Math.min(loc.frame.tabs.length - 1, pinnedTabIdx));
          const survivor = loc.frame.tabs[loc.frame.activeTab];
          if (survivor) recordWindowFocus(survivor);
        }
      }
      const assertFocus = wasInFocusedContainer || shouldPinToCloseLoc;
      applyLayout(scr, {
        forceResize: false,
        raiseActive: assertFocus,
        focusActive: assertFocus
      });
    } else {
      renderPersistentHUD();
      renderFrameTabBars();
    }
  }
  var lastGuardedDeferHash = 0;
  var lastGuardedDeferAt = 0;
  var lastGuardedCloseDeferHash = 0;
  var lastGuardedCloseDeferAt = 0;
  function deferPastGuard(fn) {
    const fire = (attempt) => {
      if (STATE.wmPaused) return;
      if ((STATE.isApplyingLayout || isEventGuarded()) && attempt < 4) {
        try {
          Timer.after(0.6, () => fire(attempt + 1));
        } catch (e) {
        }
        return;
      }
      try {
        fn();
      } catch (e) {
      }
    };
    try {
      Timer.after(0.6, () => fire(0));
    } catch (e) {
    }
  }
  function deferGuardedFocusRescue(win) {
    if (!win) return;
    let rawHash = 0;
    try {
      rawHash = Number(win.hash()) || 0;
    } catch (e) {
      return;
    }
    if (!rawHash) return;
    const reg = STATE.windows[rawHash] ? rawHash : null;
    if (reg !== null && findWindowLocation(reg)) {
      dlog("focus", () => `guarded-drop tracked #${rawHash}`);
      return;
    }
    if (rawHash === lastGuardedDeferHash && nowMs() - lastGuardedDeferAt < 800) return;
    lastGuardedDeferHash = rawHash;
    lastGuardedDeferAt = nowMs();
    dlog("focus", () => `guarded-defer untracked #${rawHash} ${fmtWin(win)}`);
    deferPastGuard(() => routeWindowToActiveSplit(win, { allowUntitled: true, allowMoveExisting: false, src: "guarded-focus" }));
  }
  function deferGuardedClose(win) {
    if (!win) return;
    let rawHash = 0;
    try {
      rawHash = Number(win.hash()) || 0;
    } catch (e) {
    }
    if (rawHash !== 0 && rawHash === lastGuardedCloseDeferHash && nowMs() - lastGuardedCloseDeferAt < 800) {
      return;
    }
    lastGuardedCloseDeferHash = rawHash;
    lastGuardedCloseDeferAt = nowMs();
    dlog("close", () => `close-defer (layout-busy) #${rawHash} ${fmtWin(win)}`);
    const fire = (attempt) => {
      if (STATE.wmPaused) return;
      if (STATE.isApplyingLayout && attempt < 8) {
        try {
          Timer.after(0.15, () => fire(attempt + 1));
        } catch (e) {
        }
        return;
      }
      try {
        handleClosedWindow(win);
      } catch (e) {
      }
    };
    try {
      Timer.after(0.15, () => fire(0));
    } catch (e) {
    }
  }
  function registerEvents() {
    Event.on("windowDidOpen", (win) => {
      if (STATE.wmPaused) return;
      const attemptRoute = (retriesLeft) => {
        if (STATE.wmPaused) return;
        dlog("route", () => `open attempt (${retriesLeft.length} left) ${fmtWin(win)}${STATE.isApplyingLayout ? " [layout-busy: defer]" : ""}`);
        if (!STATE.isApplyingLayout) {
          if (routeWindowToActiveSplit(win, {
            allowUntitled: true,
            allowMoveExisting: false,
            src: "open-retry"
          })) {
            return;
          }
          const hh = findExistingRegisteredHash(win);
          if (hh && findWindowLocation(hh)) return;
        }
        const next = retriesLeft[0];
        if (next === void 0) {
          dlog("route", () => `open retries exhausted (stays unmanaged) ${fmtWin(win)}`);
          return;
        }
        Timer.after(next, () => attemptRoute(retriesLeft.slice(1)));
      };
      if (!STATE.isApplyingLayout) {
        if (routeWindowToActiveSplit(win, {
          allowUntitled: true,
          allowMoveExisting: false,
          src: "open"
        })) {
          return;
        }
        const hh = findExistingRegisteredHash(win);
        if (hh && findWindowLocation(hh)) return;
      }
      dlog("route", () => `open first-attempt miss, scheduling retries ${fmtWin(win)}`);
      attemptRoute([0.15, 0.45, 0.9, 1.8]);
    });
    Event.on("appDidLaunch", (app) => {
      if (STATE.wmPaused) return;
      dlog("route", () => {
        let nm = "?";
        let pid = 0;
        try {
          nm = app.name() || "?";
          pid = app.processIdentifier() || 0;
        } catch (e) {
        }
        return `appDidLaunch ${nm}(pid=${pid})`;
      });
      pollAppForNewWindow(app);
    });
    Event.on("appDidActivate", (app) => {
      if (STATE.wmPaused || !app) return;
      if (STATE.promptModal || STATE.helpOpen || STATE.helpSearchModal) {
        try {
          if (app.bundleIdentifier() !== "org.khirviko.Phoenix") {
            dismissOpenPanelsOnFocusLoss();
          }
        } catch (e) {
        }
      }
      if (STATE.windowRules.some((r) => r.actions.keysInactive !== void 0 || r.actions.keysPanelEnable !== void 0)) {
        syncManagedHotkeysRegistration();
      }
      if (isEventGuarded()) {
        if (!STATE.isApplyingLayout) {
          renderPersistentHUD();
          renderFrameTabBars();
        }
        return;
      }
      const ctx = getActiveTreeContext();
      const isExplicitlyArmed = Boolean(
        STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === ctx.activeFrameId
      );
      if (isExplicitlyArmed) {
        pollAppForNewWindow(app);
      } else if (nowMs() - STATE.lastWindowCloseAt > 650 && nowMs() - STATE.lastWorkspaceSwitchAt > 350) {
        try {
          const isTrackedHidden = (ch, loc) => Boolean(
            STATE.parked.has(ch) || loc && loc.type === "workspace" && !getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index) || loc && loc.type === "floating_frame" && (loc.isScratchpad ? !loc.screenState.scratchpad.visible : !loc.workspace || !getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index)) || loc && loc.type === "scratchpad" && !loc.screenState.scratchpad.visible
          );
          const allAppWins = app.windows() || [];
          let hasVisibleTrackedWindow = false;
          for (const aw of allAppWins) {
            const ah = findExistingRegisteredHash(aw);
            if (!ah) continue;
            const aloc = findWindowLocation(ah);
            if (aloc && !isTrackedHidden(ah, aloc)) {
              hasVisibleTrackedWindow = true;
              break;
            }
          }
          let fw;
          try {
            const focused = Window.focused();
            if (focused && focused.app()?.processIdentifier() === app.processIdentifier()) {
              fw = focused;
            }
          } catch (e) {
          }
          const mw = fw || app.mainWindow();
          const candidates = mw ? [mw] : allAppWins;
          for (const w of candidates) {
            const ch = findExistingRegisteredHash(w);
            if (!ch) continue;
            const loc = findWindowLocation(ch);
            if (isTrackedHidden(ch, loc)) {
              if (!hasVisibleTrackedWindow) {
                markWindowUrgent(ch, "activate");
                if (STATE.parked.has(ch)) {
                  const activeWin = getActiveContextWindow();
                  if (activeWin) {
                    const activeH = findExistingRegisteredHash(activeWin);
                    if (activeH !== ch && (!activeH || !STATE.parked.has(activeH))) {
                      setEventGuard(180);
                      focusWindowReliably(activeWin);
                    }
                  }
                }
              }
              break;
            }
            if (loc && loc.type === "floating_frame") {
              loc.frame.activeTab = loc.tabIndex;
              normalizeFrameTabsAndScroll(loc.frame);
              recordWindowFocus(ch);
              if (loc.isScratchpad) {
                loc.screenState.scratchpad.focused = true;
                loc.screenState.scratchpad.activeFloatingFrameId = loc.frame.id;
              } else if (loc.workspace) {
                const matchingVm = loc.screenState.virtualMonitors.find(
                  (v) => v.visible && v.wsIndex === loc.workspace.index
                );
                if (matchingVm) {
                  loc.screenState.scratchpad.focused = false;
                  loc.screenState.activeVirtualMonitorId = matchingVm.id;
                  loc.screenState.lastVirtualMonitorId = matchingVm.id;
                  loc.workspace.activeFloatingFrameId = loc.frame.id;
                } else if (loc.workspace.index === loc.screenState.activeWsIndex) {
                  loc.screenState.scratchpad.focused = false;
                  loc.screenState.activeVirtualMonitorId = null;
                  loc.workspace.activeFloatingFrameId = loc.frame.id;
                }
              }
              renderPersistentHUD();
              renderFrameTabBars();
            } else if (loc && loc.type === "scratchpad") {
              loc.screenState.scratchpad.focused = true;
              loc.screenState.scratchpad.activeFrameId = loc.frame.id;
              loc.screenState.scratchpad.activeFloatingFrameId = null;
              loc.frame.activeTab = loc.tabIndex;
              normalizeFrameTabsAndScroll(loc.frame);
              recordWindowFocus(ch);
              renderPersistentHUD();
              renderFrameTabBars();
            } else if (loc && loc.type === "workspace") {
              const matchingVm = loc.screenState.virtualMonitors.find(
                (v) => v.visible && v.wsIndex === loc.workspace.index
              );
              if (matchingVm) {
                loc.screenState.scratchpad.focused = false;
                loc.screenState.activeVirtualMonitorId = matchingVm.id;
                loc.screenState.lastVirtualMonitorId = matchingVm.id;
                loc.workspace.activeFrameId = loc.frame.id;
                loc.workspace.activeFloatingFrameId = null;
                loc.frame.activeTab = loc.tabIndex;
                normalizeFrameTabsAndScroll(loc.frame);
                recordWindowFocus(ch);
              } else if (loc.workspace.index === loc.screenState.activeWsIndex) {
                loc.screenState.scratchpad.focused = false;
                loc.screenState.activeVirtualMonitorId = null;
                loc.workspace.activeFrameId = loc.frame.id;
                loc.workspace.activeFloatingFrameId = null;
                loc.frame.activeTab = loc.tabIndex;
                normalizeFrameTabsAndScroll(loc.frame);
                recordWindowFocus(ch);
              }
              renderPersistentHUD();
              renderFrameTabBars();
            }
          }
        } catch (e) {
        }
      }
    });
    Event.on("windowDidClose", (win) => {
      if (STATE.wmPaused) return;
      if (STATE.isApplyingLayout) {
        deferGuardedClose(win);
        return;
      }
      handleClosedWindow(win);
    });
    Event.on("windowDidUnminimize", (win) => {
      if (STATE.wmPaused || !win) return;
      if (STATE.isApplyingLayout || isEventGuarded()) {
        dlog("route", () => `unmin-defer (guarded) ${fmtWin(win)}`);
        deferPastGuard(() => {
          if (!isManageableWindow(win, true)) return;
          const h2 = findExistingRegisteredHash(win);
          if (h2 && findWindowLocation(h2)) return;
          routeWindowToActiveSplit(win, { allowUntitled: true, allowMoveExisting: false, src: "guarded-unmin" });
        });
        return;
      }
      if (!isManageableWindow(win, true)) return;
      const h = findExistingRegisteredHash(win);
      if (h && findWindowLocation(h)) return;
      routeWindowToActiveSplit(win, { allowUntitled: true, allowMoveExisting: false, src: "unmin" });
    });
    Event.on("appDidTerminate", (app) => {
      if (!app) return;
      let pid = null;
      try {
        pid = app.processIdentifier();
      } catch (e) {
        return;
      }
      if (!pid) return;
      let anyRemoved = false;
      for (const [sHash, entry] of STATE.fullScreenSpaces.entries()) {
        if (entry.pid === pid) {
          STATE.fullScreenSpaces.delete(sHash);
          if (entry.winHash) STATE.fullScreenWinHashes.delete(entry.winHash);
        }
      }
      let wiped = 0;
      for (const hStr of Object.keys(STATE.windows)) {
        const h = Number(hStr);
        const meta = STATE.windows[h];
        if (meta && meta.pid === pid) {
          STATE.lastWindowCloseAt = nowMs();
          STATE.urgent.delete(h);
          detachWindowEverywhere(h);
          STATE.tagged.delete(h);
          STATE.parked.delete(h);
          STATE.shaded.delete(h);
          STATE.pseudotiled.delete(h);
          STATE.minimized = STATE.minimized.filter((m) => m.hash !== h);
          STATE.fullScreenWinHashes.delete(h);
          delete STATE.windows[h];
          anyRemoved = true;
          wiped += 1;
        }
      }
      if (wiped > 0) {
        dlog("close", () => `terminate-wipe pid=${pid} removed=${wiped} windows`);
        schedulePersistWindowRestoreLedger();
      }
      if (anyRemoved && !STATE.wmPaused && !STATE.isApplyingLayout) {
        setEventGuard(450);
        STATE.armedEmptyFrame = null;
        applyLayout(currentScreen(), { forceResize: false, raiseActive: true, focusActive: true });
      }
    });
    Event.on("spaceDidChange", () => {
      dlog("cycle", () => "spaceDidChange (native space switch)");
      STATE.pendingCycleTarget = null;
      const scr = currentScreen();
      if (!scr) return;
      let curSpace;
      try {
        curSpace = scr.currentSpace();
      } catch (e) {
        return;
      }
      if (!curSpace) return;
      if (curSpace.isFullScreen()) {
        const ssFs = getScreenState(scr);
        const fsHash = Number(curSpace.hash()) || 0;
        if (ssFs && fsHash) {
          recordSpaceTransition(ssFs, ssFs.lastSpaceTarget, { type: "fullscreen", spaceHash: fsHash });
        }
        const captureFocusedFullScreen = () => {
          try {
            const sNow = scr.currentSpace();
            if (!sNow || !sNow.isFullScreen()) return;
            const app = App.focused();
            const fw = Window.focused() || (app ? app.mainWindow() : null);
            if (fw) {
              recordFullScreenSpace(sNow, fw, scr);
              renderPersistentHUD(scr);
            }
          } catch (e) {
          }
        };
        captureFocusedFullScreen();
        if (!STATE.fullScreenSpaces.has(Number(curSpace.hash()))) {
          Timer.after(0.25, captureFocusedFullScreen);
        }
        return;
      }
      let spaces = [];
      try {
        spaces = scr.spaces() || [];
      } catch (e) {
      }
      const activeFsHashes = /* @__PURE__ */ new Set();
      for (const sp of spaces) {
        try {
          if (sp.isFullScreen()) activeFsHashes.add(Number(sp.hash()));
        } catch (e) {
        }
      }
      const removed = pruneFullScreenSpaces(scr, activeFsHashes);
      if (!STATE.wmPaused && removed.length > 0) {
        let reattached = false;
        for (const entry of removed) {
          if (!entry.win) continue;
          try {
            if (entry.app && entry.app.isTerminated()) continue;
            if (!isManageableWindow(entry.win, true)) continue;
            const h = registerWindow(entry.win);
            if (!h || findWindowLocation(h)) continue;
            const meta = STATE.windows[h];
            const lp = meta && meta.lastPlacement;
            const ss = getScreenState(scr);
            let targetFrame = null;
            if (lp && !lp.isScratchpad && ss && ss.workspaces[lp.wsIndex]) {
              targetFrame = findFrameById(ss.workspaces[lp.wsIndex].root, lp.frameId);
            }
            if (!targetFrame) {
              const ctx = getActiveTreeContext(scr);
              targetFrame = findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root)[0] || null;
            }
            if (targetFrame || STATE.fakeNotionWM && lp && !lp.isScratchpad && ss && ss.workspaces[lp.wsIndex]?.floating) {
              const targetWs = lp && !lp.isScratchpad && ss ? ss.workspaces[lp.wsIndex] : getActiveTreeContext(scr).workspace;
              const attached = targetWs ? attachWindowToTargetContainer(entry.win, targetWs, scr.flippedVisibleFrame(), {
                targetTiledFrame: targetFrame
              }) : null;
              if (attached) reattached = true;
            }
          } catch (e) {
          }
        }
        if (reattached) {
          applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
          return;
        }
      }
      const ssDesktop = getScreenState(scr);
      if (ssDesktop) {
        recordSpaceTransition(ssDesktop, ssDesktop.lastSpaceTarget, {
          type: "workspace",
          wsIndex: ssDesktop.activeWsIndex
        });
      }
      renderPersistentHUD(scr);
      renderFrameTabBars(scr);
    });
    Event.on("windowDidFocus", (win) => {
      if (STATE.wmPaused || !win) return;
      if (STATE.promptModal || STATE.helpOpen || STATE.helpSearchModal) {
        try {
          const app = win.app();
          if (!app || app.bundleIdentifier() !== "org.khirviko.Phoenix") {
            dismissOpenPanelsOnFocusLoss();
          }
        } catch (e) {
        }
      }
      if (STATE.windowRules.some((r) => r.actions.keysInactive !== void 0 || r.actions.keysPanelEnable !== void 0)) {
        syncManagedHotkeysRegistration();
      }
      if (isEventGuarded()) {
        if (!STATE.isApplyingLayout) {
          renderPersistentHUD();
          renderFrameTabBars();
        }
        deferGuardedFocusRescue(win);
        return;
      }
      if (!isManageableWindow(win, true)) return;
      const existingDirect = findExistingRegisteredHash(win);
      const tabOwnerHash = existingDirect ? null : findNativeTabGroupOwnerHash(win);
      if (tabOwnerHash) {
        dlog("focus", () => `ADOPT native-tab ${fmtWin(win)} into #${tabOwnerHash} (${STATE.windows[tabOwnerHash]?.title || "?"})`);
        adoptNativeTabIntoExistingEntry(tabOwnerHash, win);
      }
      const h = tabOwnerHash || registerWindow(win);
      if (!h) return;
      const ctx = getActiveTreeContext();
      const isExplicitlyArmed = Boolean(
        STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === ctx.activeFrameId
      );
      if (STATE.parked.has(h)) {
        if (!findWindowLocation(h)) {
          dlog("focus", () => `parked flag released (no location) #${h}`);
          STATE.parked.delete(h);
        } else {
          dlog("focus", () => `parked-block focus #${h}`);
          if (nowMs() - STATE.lastWindowCloseAt > 650 && nowMs() - STATE.lastWorkspaceSwitchAt > 350) {
            markWindowUrgent(h, "activate");
          }
          if (STATE.parked.has(h)) {
            const activeWin = getActiveContextWindow();
            if (activeWin) {
              const activeH = findExistingRegisteredHash(activeWin);
              if (activeH !== h && (!activeH || !STATE.parked.has(activeH))) {
                setEventGuard(180);
                focusWindowReliably(activeWin);
              }
            }
          }
          return;
        }
      }
      if (isExplicitlyArmed) {
        const originHash = STATE.armedEmptyFrame ? STATE.armedEmptyFrame.originWinHash : null;
        if (h === originHash && nowMs() - STATE.armedEmptyFrame.timestamp <= 350) {
          return;
        }
        if (h !== originHash) {
          const ok = routeWindowToActiveSplit(win, { allowUntitled: true, allowMoveExisting: true, src: "armed" });
          dlog("focus", () => `armed route ${fmtWin(win)} → ${ok ? "attached" : "FAILED"}`);
          return;
        }
        STATE.armedEmptyFrame = null;
      }
      const loc = findWindowLocation(h);
      if (!loc) {
        const ok = routeWindowToActiveSplit(win, { allowUntitled: true, allowMoveExisting: false, src: "rescue" });
        dlog("focus", () => `RESCUE ${fmtWin(win)} → ${ok ? "attached" : "FAILED"}`);
        return;
      }
      if (loc.type === "scratchpad") {
        const wasSpFocused = loc.screenState.scratchpad.focused;
        loc.screenState.scratchpad.focused = true;
        loc.screenState.scratchpad.activeFrameId = loc.frame.id;
        loc.screenState.scratchpad.activeFloatingFrameId = null;
        loc.frame.activeTab = loc.tabIndex;
        normalizeFrameTabsAndScroll(loc.frame);
        recordWindowFocus(h);
        if (!wasSpFocused && loc.screenState.scratchpad.visible) {
          const spFrames = getLeafFrames(loc.screenState.scratchpad.root);
          const hasMultipleSpWindows = spFrames.reduce((sum, f) => sum + f.tabs.length, 0) > 1;
          if (hasMultipleSpWindows) {
            const targetScr = Screen.all().find((s) => s.identifier() === loc.screenState.screenId) || currentScreen();
            applyLayout(targetScr, { forceResize: false, raiseActive: true, focusActive: true });
            return;
          }
        }
      } else if (loc.type === "floating_frame") {
        loc.frame.activeTab = loc.tabIndex;
        normalizeFrameTabsAndScroll(loc.frame);
        recordWindowFocus(h);
        if (loc.isScratchpad) {
          loc.screenState.scratchpad.focused = true;
          loc.screenState.scratchpad.activeFloatingFrameId = loc.frame.id;
        } else if (loc.workspace) {
          const prevVmId = loc.screenState.activeVirtualMonitorId;
          const prevSpFocused = loc.screenState.scratchpad.focused;
          const matchingVm = loc.screenState.virtualMonitors.find(
            (v) => v.visible && v.wsIndex === loc.workspace.index
          );
          if (matchingVm) {
            loc.screenState.scratchpad.focused = false;
            loc.screenState.activeVirtualMonitorId = matchingVm.id;
            loc.screenState.lastVirtualMonitorId = matchingVm.id;
            loc.workspace.activeFloatingFrameId = loc.frame.id;
          } else if (loc.workspace.index === loc.screenState.activeWsIndex) {
            loc.screenState.scratchpad.focused = false;
            loc.screenState.activeVirtualMonitorId = null;
            loc.workspace.activeFloatingFrameId = loc.frame.id;
          }
          if ((prevSpFocused || prevVmId !== loc.screenState.activeVirtualMonitorId) && loc.screenState.virtualMonitors.some((v) => v.visible)) {
            const targetScr = Screen.all().find((s) => s.identifier() === loc.screenState.screenId) || currentScreen();
            applyLayout(targetScr, { forceResize: false, raiseActive: true, focusActive: true });
            return;
          }
        }
      } else if (loc.type === "floating") {
        recordWindowFocus(h);
        const floatSs = getScreenState(win.screen() || currentScreen());
        if (floatSs) {
          floatSs.scratchpad.focused = false;
          const activeWs = getActiveWorkspace(floatSs);
          if (activeWs) activeWs.activeFloatingFrameId = null;
        }
      } else if (loc.type === "workspace") {
        const prevVmId = loc.screenState.activeVirtualMonitorId;
        const prevSpFocused = loc.screenState.scratchpad.focused;
        const matchingVm = loc.screenState.virtualMonitors.find(
          (v) => v.visible && v.wsIndex === loc.workspace.index
        );
        let switchedMonitor = false;
        if (matchingVm) {
          switchedMonitor = prevVmId !== matchingVm.id || prevSpFocused;
          loc.screenState.scratchpad.focused = false;
          loc.screenState.activeVirtualMonitorId = matchingVm.id;
          loc.screenState.lastVirtualMonitorId = matchingVm.id;
          loc.workspace.activeFrameId = loc.frame.id;
          loc.workspace.activeFloatingFrameId = null;
          loc.frame.activeTab = loc.tabIndex;
          normalizeFrameTabsAndScroll(loc.frame);
          recordWindowFocus(h);
        } else if (loc.workspace.index === loc.screenState.activeWsIndex) {
          switchedMonitor = prevVmId !== null || prevSpFocused;
          loc.screenState.scratchpad.focused = false;
          loc.screenState.activeVirtualMonitorId = null;
          loc.workspace.activeFrameId = loc.frame.id;
          loc.workspace.activeFloatingFrameId = null;
          loc.frame.activeTab = loc.tabIndex;
          normalizeFrameTabsAndScroll(loc.frame);
          recordWindowFocus(h);
        }
        if (switchedMonitor && loc.screenState.virtualMonitors.some((v) => v.visible)) {
          const wsFrames = getLeafFrames(loc.workspace.root);
          const hasOtherFrames = wsFrames.some((f) => f.id !== loc.frame.id && f.tabs.length > 0);
          if (hasOtherFrames) {
            const targetScr = Screen.all().find((s) => s.identifier() === loc.screenState.screenId) || currentScreen();
            applyLayout(targetScr, { forceResize: false, raiseActive: true, focusActive: true });
            return;
          }
        }
      }
      renderPersistentHUD();
      renderFrameTabBars();
    });
    const syncFloatingFrameFromMouseGeometry = (win, isResize) => {
      if (STATE.wmPaused || STATE.isApplyingLayout || isEventGuarded() || !win) return;
      const h = findExistingRegisteredHash(win);
      if (!h) {
        if (nowMs() - lastUntrackedAdoptAt < 100) return;
        lastUntrackedAdoptAt = nowMs();
        if (isManageableWindow(win, true)) {
          routeWindowToActiveSplit(win, { allowUntitled: true, allowMoveExisting: false, src: "move-adopt" });
        }
        return;
      }
      if (STATE.parked.has(h) || STATE.shaded.has(h)) return;
      const loc = findWindowLocation(h);
      if (!loc || loc.type !== "floating_frame") return;
      const ff = loc.frame;
      if (ff.tabs[ff.activeTab] !== h) return;
      const isPseudo = STATE.pseudotiled.has(h);
      const meta = STATE.windows[h];
      if (!meta) return;
      try {
        const live = win.frame();
        if (!live || live.width < 100 || live.height < 60) return;
        const prev = meta.lastAppliedRect || (isPseudo ? meta.pseudoFloatRect : ff.floatRect);
        const sizeChanged = isResize || !prev || Math.abs(live.width - prev.width) > 3 || Math.abs(live.height - prev.height) > 3;
        if (!isPseudo) {
          if (sizeChanged && (ff.maxH || ff.maxV)) {
            ff.maxH = false;
            ff.maxV = false;
            ff.floatMaxH = null;
            ff.floatMaxV = null;
          } else if (ff.maxH || ff.maxV) {
            return;
          }
        } else if (sizeChanged) {
          meta.floatMaxH = null;
          meta.floatMaxV = null;
        }
        if (!sizeChanged && prev) {
          const dx = Math.round(live.x - prev.x);
          const dy = Math.round(live.y - prev.y);
          if (ff.floatRect) {
            ff.floatRect = {
              x: Math.round(ff.floatRect.x + dx),
              y: Math.round(ff.floatRect.y + dy),
              width: ff.floatRect.width,
              height: ff.floatRect.height
            };
          } else {
            ff.floatRect = { ...live };
          }
          for (const th of ff.tabs) {
            const tMeta = STATE.windows[th];
            if (!tMeta) continue;
            if (th === h && isPseudo) {
              tMeta.pseudoFloatRect = { ...live };
            } else if (tMeta.pseudoFloatRect) {
              tMeta.pseudoFloatRect = {
                x: Math.round(tMeta.pseudoFloatRect.x + dx),
                y: Math.round(tMeta.pseudoFloatRect.y + dy),
                width: tMeta.pseudoFloatRect.width,
                height: tMeta.pseudoFloatRect.height
              };
            }
            tMeta.floatRect = { ...ff.floatRect };
            tMeta.lastAppliedRect = th === h ? { ...live } : null;
          }
        } else if (isPseudo) {
          meta.pseudoFloatRect = { ...live };
          meta.lastAppliedRect = { ...live };
        } else {
          ff.floatRect = { ...live };
          for (const th of ff.tabs) {
            const tMeta = STATE.windows[th];
            if (!tMeta || STATE.pseudotiled.has(th)) continue;
            tMeta.floatRect = { ...live };
            tMeta.lastAppliedRect = th === h ? { ...live } : null;
          }
        }
        const scr = Screen.all().find((s) => s.identifier() === loc.screenState.screenId) || currentScreen();
        if (scr) renderFrameTabBars(scr);
      } catch (e) {
      }
    };
    Event.on("windowDidMove", (win) => syncFloatingFrameFromMouseGeometry(win, false));
    Event.on("windowDidResize", (win) => syncFloatingFrameFromMouseGeometry(win, true));
    Event.on("screensDidChange", () => {
      if (STATE.wmPaused) return;
      applyLayout(currentScreen(), { forceResize: true, focusActive: false });
    });
    registerBeforeQuitHook(() => {
      restoreAllWindowsOnExit();
    });
    Event.on("willTerminate", () => {
      restoreAllWindowsOnExit();
    });
    Timer.every(2, () => {
      pollHiddenWindowTitles();
    });
    startOrphanSweep();
  }
  var sweepSkipUntil = /* @__PURE__ */ new Map();
  var orphanSweepArmed = false;
  function sweepFrontmostAppForOrphans() {
    if (STATE.wmPaused || STATE.isApplyingLayout || isEventGuarded()) return;
    let app = null;
    try {
      app = App.focused();
    } catch (e) {
      return;
    }
    if (!app) return;
    try {
      const bid = app.bundleIdentifier();
      if (bid && IGNORED_BUNDLE_IDS.has(bid)) return;
    } catch (e) {
    }
    let wins = [];
    try {
      wins = app.windows() || [];
    } catch (e) {
      return;
    }
    const now = nowMs();
    const usesNativeTabs = appUsesNativeMacOSTabs(app);
    let recentOnScreen;
    for (const w of wins) {
      let rawHash = 0;
      try {
        rawHash = Number(w.hash()) || 0;
      } catch (e) {
        continue;
      }
      if (!rawHash) continue;
      if ((sweepSkipUntil.get(rawHash) || 0) > now) continue;
      if (STATE.parked.has(rawHash)) continue;
      if (STATE.windows[rawHash] && findWindowLocation(rawHash)) continue;
      const existingReg = findExistingRegisteredHash(w);
      if (existingReg !== null && (STATE.parked.has(existingReg) || findWindowLocation(existingReg))) continue;
      let vis = false;
      try {
        vis = w.isVisible();
      } catch (e) {
        continue;
      }
      if (!vis) continue;
      if (usesNativeTabs) {
        if (recentOnScreen === void 0) {
          try {
            recentOnScreen = Window.recent() || [];
          } catch (e) {
            recentOnScreen = null;
          }
        }
        if (recentOnScreen && !recentOnScreen.some((rw) => {
          try {
            return rw.isEqual(w);
          } catch (e) {
            return false;
          }
        })) {
          continue;
        }
      }
      try {
        const wf = w.frame();
        const wScr = w.screen() || currentScreen();
        const sf = wScr ? wScr.flippedFrame() : null;
        if (wf && sf) {
          const onScreen = wf.x + wf.width > sf.x + 20 && wf.x < sf.x + sf.width - 20 && wf.y + wf.height > sf.y + 20 && wf.y < sf.y + sf.height - 20;
          if (!onScreen) {
            dlog("route", () => `sweep-skip offscreen ${fmtWin(w)}`);
            continue;
          }
        }
      } catch (e) {
      }
      const ok = routeWindowToActiveSplit(w, { allowUntitled: true, allowMoveExisting: false, src: "sweep" });
      if (!ok) {
        if (sweepSkipUntil.size > 300) sweepSkipUntil.clear();
        sweepSkipUntil.set(rawHash, now + 3e4);
      }
    }
    pruneDeadSweepWindows(app, wins);
  }
  function collectVisibleTabHashes() {
    const out = /* @__PURE__ */ new Set();
    try {
      for (const screenId of Object.keys(STATE.screens)) {
        const ss = STATE.screens[screenId];
        const wsIndices = getVisibleWorkspaceIndices(ss);
        for (const wi of wsIndices) {
          const ws = ss.workspaces[wi];
          if (!ws) continue;
          for (const f of getLeafFrames(ws.root)) for (const h of f.tabs) out.add(h);
          for (const ff of getContainerFloatingFrames(ws)) for (const h of ff.tabs) out.add(h);
        }
        if (ss.scratchpad.visible) {
          for (const f of getLeafFrames(ss.scratchpad.root)) for (const h of f.tabs) out.add(h);
          for (const ff of getContainerFloatingFrames(ss.scratchpad)) for (const h of ff.tabs) out.add(h);
        }
      }
    } catch (e) {
    }
    return out;
  }
  function pruneDeadSweepWindows(app, liveWins) {
    let frontPid = 0;
    try {
      frontPid = app.processIdentifier();
    } catch (e) {
      return;
    }
    if (!frontPid) return;
    const visibleTabs = collectVisibleTabHashes();
    const appWinsByPid = /* @__PURE__ */ new Map();
    const liveListForPid = (pid) => {
      if (pid === frontPid) return liveWins;
      if (appWinsByPid.has(pid)) return appWinsByPid.get(pid) ?? null;
      let list = null;
      try {
        const apps = App.all() || [];
        let foundApp = false;
        for (const a of apps) {
          let p = 0;
          try {
            p = a.processIdentifier();
          } catch (e) {
            continue;
          }
          if (p === pid) {
            foundApp = true;
            try {
              list = a.windows() || [];
            } catch (e) {
              list = null;
            }
            break;
          }
        }
        if (!foundApp) list = [];
      } catch (e) {
        list = null;
      }
      appWinsByPid.set(pid, list);
      return list;
    };
    let anyPrunedLocated = false;
    let prunedInFocusedContainer = false;
    const affectedScreenIds = /* @__PURE__ */ new Set();
    for (const hStr of Object.keys(STATE.windows)) {
      const h = Number(hStr);
      const meta = STATE.windows[h];
      if (!meta || !meta.win) continue;
      if (meta.pid !== frontPid && !visibleTabs.has(h)) continue;
      let alive = false;
      try {
        alive = Boolean(meta.win.frame());
      } catch (e) {
        alive = false;
      }
      if (alive) continue;
      const candidates = meta.pid ? liveListForPid(meta.pid) : null;
      if (candidates === null) continue;
      let foundLive = false;
      for (const w of candidates) {
        try {
          if (w.isEqual(meta.win)) {
            foundLive = true;
            break;
          }
        } catch (e) {
        }
      }
      if (foundLive) continue;
      const res = detachDeadSweepWindow(h);
      if (res.hadLocation) {
        anyPrunedLocated = true;
        if (res.screenId) affectedScreenIds.add(res.screenId);
        if (res.inFocusedContainer) prunedInFocusedContainer = true;
      }
    }
    if (anyPrunedLocated && !STATE.wmPaused && !STATE.isApplyingLayout) {
      const screens = Screen.all();
      let appliedAny = false;
      for (const sid of affectedScreenIds) {
        const scr = screens.find((s) => s.identifier() === sid);
        if (!scr) continue;
        applyLayout(scr, {
          forceResize: false,
          raiseActive: prunedInFocusedContainer,
          focusActive: prunedInFocusedContainer
        });
        appliedAny = true;
      }
      if (!appliedAny) {
        const scr = currentScreen();
        if (scr) {
          applyLayout(scr, {
            forceResize: false,
            raiseActive: prunedInFocusedContainer,
            focusActive: prunedInFocusedContainer
          });
        }
      }
    }
  }
  function detachDeadSweepWindow(h) {
    const meta = STATE.windows[h];
    if (!meta) return { hadLocation: false, screenId: null, inFocusedContainer: false };
    const loc = findWindowLocation(h);
    let screenId = null;
    let inFocusedContainer = false;
    if (loc && loc.type !== "floating") {
      const ss = loc.screenState;
      screenId = ss.screenId;
      const focusedVm = getFocusedVirtualMonitor(ss);
      const spFocused = Boolean(ss.scratchpad.visible && ss.scratchpad.focused);
      if (loc.type === "scratchpad") {
        inFocusedContainer = spFocused;
      } else if (loc.type === "floating_frame") {
        if (loc.isScratchpad) {
          inFocusedContainer = spFocused;
        } else if (!spFocused && loc.workspace) {
          inFocusedContainer = focusedVm ? loc.workspace.index === focusedVm.wsIndex : loc.workspace.index === ss.activeWsIndex;
        }
      } else if (loc.type === "workspace" && !spFocused && loc.workspace) {
        inFocusedContainer = focusedVm ? loc.workspace.index === focusedVm.wsIndex : loc.workspace.index === ss.activeWsIndex;
      }
    }
    dlog("close", () => `sweep-prune #${h} ${meta.appName || "?"}:${meta.title || "?"} (dead handle, absent from live windows)`);
    STATE.urgent.delete(h);
    detachWindowEverywhere(h);
    STATE.tagged.delete(h);
    STATE.parked.delete(h);
    STATE.shaded.delete(h);
    STATE.pseudotiled.delete(h);
    STATE.pinnedWindows.delete(h);
    delete STATE.ruleAppliedSnapshots[h];
    STATE.minimized = STATE.minimized.filter((m) => m.hash !== h);
    STATE.fullScreenWinHashes.delete(h);
    clearAdoptExemption(h);
    if (STATE.armedEmptyFrame && STATE.armedEmptyFrame.originWinHash === h) {
      STATE.armedEmptyFrame = null;
    }
    delete STATE.windows[h];
    schedulePersistWindowRestoreLedger();
    return { hadLocation: Boolean(loc), screenId, inFocusedContainer };
  }
  function startOrphanSweep() {
    if (orphanSweepArmed) return;
    orphanSweepArmed = true;
    try {
      Timer.every(2.5, sweepFrontmostAppForOrphans);
    } catch (e) {
      orphanSweepArmed = false;
    }
  }

  // src/hudClick.ts
  function resolveTargetScreen(screenId) {
    if (screenId) {
      const match = Screen.all().find((s) => s.identifier() === screenId);
      if (match) return match;
    }
    return currentScreen();
  }
  function getCurrentFocusedHash() {
    try {
      const fw = Window.focused();
      if (fw) {
        const h = findExistingRegisteredHash(fw);
        if (h !== null) return h;
      }
    } catch (e) {
    }
    return STATE.focusHistory.length > 0 ? STATE.focusHistory[0] : null;
  }
  function invalidateFrameTabRects(frame) {
    if (!frame) return;
    normalizeFrameTabsAndScroll(frame);
    for (const h of frame.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
  }
  function focusFrameTabInContainer(scr, ss, frame, tabIndex, opts) {
    const wasSpVisible = Boolean(ss.scratchpad.visible);
    if (opts.isScratchpad) {
      ss.scratchpad.visible = true;
      ss.scratchpad.focused = true;
      if (opts.isFloating) {
        ss.scratchpad.activeFloatingFrameId = frame.id;
      } else {
        ss.scratchpad.activeFloatingFrameId = null;
        ss.scratchpad.activeFrameId = frame.id;
      }
    } else {
      ss.scratchpad.focused = false;
      if (opts.vmId) {
        ss.activeVirtualMonitorId = opts.vmId;
        ss.lastVirtualMonitorId = opts.vmId;
      } else {
        ss.activeVirtualMonitorId = null;
      }
      if (opts.ws) {
        if (opts.isFloating) {
          opts.ws.activeFloatingFrameId = frame.id;
        } else {
          opts.ws.activeFloatingFrameId = null;
          opts.ws.activeFrameId = frame.id;
        }
      }
    }
    if (frame.tabs.length > 0) {
      STATE.armedEmptyFrame = null;
      const clamped = Math.max(0, Math.min(tabIndex, frame.tabs.length - 1));
      frame.activeTab = clamped;
      normalizeFrameTabsAndScroll(frame);
      const h = frame.tabs[clamped];
      if (h && STATE.windows[h]?.win) {
        STATE.urgent.delete(h);
        recordWindowFocus(h);
      }
      if (!opts.skipLayout) {
        applyLayout(scr, { forceResize: false, raiseAll: false, raiseActive: true, focusActive: true });
      }
    } else {
      STATE.armedEmptyFrame = {
        frameId: frame.id,
        originWinHash: getCurrentFocusedHash(),
        timestamp: nowMs()
      };
      if (!opts.skipLayout) {
        if (opts.isScratchpad && !wasSpVisible) {
          applyLayout(scr, { forceResize: false, raiseAll: false, raiseActive: false, focusActive: false });
        } else {
          renderPersistentHUD(scr);
        }
      }
    }
    return true;
  }
  function activateTabTarget(scr, ss, target) {
    const physWs = ss.workspaces[ss.activeWsIndex];
    const sp = ss.scratchpad;
    if (target.layer === "tile" && target.frameId) {
      if (physWs) {
        const f = findFrameById(physWs.root, target.frameId);
        if (f) {
          return focusFrameTabInContainer(scr, ss, f, target.tabIndex, {
            isScratchpad: false,
            vmId: null,
            ws: physWs,
            isFloating: false
          });
        }
      }
      for (const vm of ss.virtualMonitors) {
        if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
        const vmWs = ss.workspaces[vm.wsIndex];
        if (!vmWs) continue;
        const f = findFrameById(vmWs.root, target.frameId);
        if (f) {
          return focusFrameTabInContainer(scr, ss, f, target.tabIndex, {
            isScratchpad: false,
            vmId: vm.id,
            ws: vmWs,
            isFloating: false
          });
        }
      }
      if (sp.visible) {
        const f = findFrameById(sp.root, target.frameId);
        if (f) {
          return focusFrameTabInContainer(scr, ss, f, target.tabIndex, {
            isScratchpad: true,
            vmId: null,
            ws: null,
            isFloating: false
          });
        }
      }
      return false;
    }
    if (target.layer === "float") {
      if (target.frameId) {
        if (physWs) {
          const ff = getContainerFloatingFrames(physWs).find((f) => f.id === target.frameId);
          if (ff) {
            return focusFrameTabInContainer(scr, ss, ff, target.tabIndex, {
              isScratchpad: false,
              vmId: null,
              ws: physWs,
              isFloating: true
            });
          }
        }
        for (const vm of ss.virtualMonitors) {
          if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
          const vmWs = ss.workspaces[vm.wsIndex];
          if (!vmWs) continue;
          const ff = getContainerFloatingFrames(vmWs).find((f) => f.id === target.frameId);
          if (ff) {
            return focusFrameTabInContainer(scr, ss, ff, target.tabIndex, {
              isScratchpad: false,
              vmId: vm.id,
              ws: vmWs,
              isFloating: true
            });
          }
        }
        if (sp.visible) {
          const ff = getContainerFloatingFrames(sp).find((f) => f.id === target.frameId);
          if (ff) {
            return focusFrameTabInContainer(scr, ss, ff, target.tabIndex, {
              isScratchpad: true,
              vmId: null,
              ws: null,
              isFloating: true
            });
          }
        }
      }
      if (typeof target.windowHash === "number") {
        const meta = STATE.windows[target.windowHash];
        if (meta && meta.win && !STATE.parked.has(target.windowHash)) {
          STATE.urgent.delete(target.windowHash);
          recordWindowFocus(target.windowHash);
          focusWindowReliably(meta.win);
          applyLayout(scr, { forceResize: false, raiseAll: false, raiseActive: false, focusActive: false });
          return true;
        }
      }
    }
    return false;
  }
  function isTargetCurrentlyActive(ss, target, focusedHash) {
    const physWs = ss.workspaces[ss.activeWsIndex];
    const sp = ss.scratchpad;
    if (target.layer === "float") {
      if (typeof target.windowHash === "number") {
        return focusedHash === target.windowHash;
      }
      if (target.frameId) {
        if (sp.visible && sp.focused && sp.activeFloatingFrameId === target.frameId) return true;
        if (physWs && !sp.focused && !ss.activeVirtualMonitorId && physWs.activeFloatingFrameId === target.frameId) {
          return true;
        }
        for (const vm of ss.virtualMonitors) {
          if (ss.activeVirtualMonitorId === vm.id && !sp.focused) {
            const vmWs = ss.workspaces[vm.wsIndex];
            if (vmWs && vmWs.activeFloatingFrameId === target.frameId) return true;
          }
        }
      }
      return false;
    }
    if (target.frameId) {
      if (sp.visible && sp.focused && !sp.activeFloatingFrameId && sp.activeFrameId === target.frameId) return true;
      if (physWs && !sp.focused && !ss.activeVirtualMonitorId && !physWs.activeFloatingFrameId && physWs.activeFrameId === target.frameId) {
        return true;
      }
      for (const vm of ss.virtualMonitors) {
        if (ss.activeVirtualMonitorId === vm.id && !sp.focused) {
          const vmWs = ss.workspaces[vm.wsIndex];
          if (vmWs && !vmWs.activeFloatingFrameId && vmWs.activeFrameId === target.frameId) return true;
        }
      }
    }
    return false;
  }
  function handleHudClickEvent(ev) {
    if (!ev || typeof ev !== "object") return;
    if (STATE.wmPaused) return;
    if (ev.kind === "panel") {
      if (STATE.monitorLayoutMode) exitMonitorLayoutMode(false);
      if (STATE.promptModal) closeActiveInputPrompt(false);
      if (STATE.helpSearchModal) closeHelpOverlay(false);
      switch (ev.panel) {
        case "cmd":
          showCommandPanel();
          break;
        case "help":
          showKeybindingsHelp();
          break;
        case "rules":
          showRulesPanel();
          break;
        case "goto":
          queryGoToWindow();
          break;
        case "ws":
          queryWorkspace();
          break;
        case "vm":
          queryVirtualMonitor();
          break;
        case "mon":
          enterMonitorLayoutMode();
          break;
        case "kb":
          queryBindWindowKeybind();
          break;
        case "shell":
          queryShellCommand();
          break;
        case "hud": {
          STATE.hudVisible = !STATE.hudVisible;
          saveUserPrefs();
          renderPersistentHUD();
          notifyToast(`HUD Overlay: ${STATE.hudVisible ? "ON" : "OFF"}`, 1);
          break;
        }
        case "bg": {
          reloadDesktopBg();
          break;
        }
        case "theme": {
          setSystemTheme("toggle", (res) => {
            notifyToast(res.message, 1.8);
          });
          break;
        }
      }
      return;
    }
    if (STATE.promptModal || STATE.helpSearchModal || STATE.monitorLayoutMode) return;
    const scr = resolveTargetScreen(ev.screen);
    if (!scr) return;
    const ss = getScreenState(scr);
    if (!ss) return;
    if (ev.kind === "ws") {
      if (typeof ev.index === "number" && ev.index >= 0) {
        switchToWorkspace(ev.index);
      }
      return;
    }
    if (ev.kind === "badge") {
      if (ev.badge === "sp") {
        toggleScratchpad();
      } else if (ev.badge === "vm") {
        queryVirtualMonitor();
      } else if (ev.badge === "float") {
        const focusedHash = getCurrentFocusedHash();
        const visibleWsIndices = getVisibleWorkspaceIndices(ss);
        const physWs = ss.workspaces[ss.activeWsIndex];
        const sp = ss.scratchpad;
        const seenHashes = /* @__PURE__ */ new Set();
        const targets = [];
        const pushFrameTabs = (frame, opts) => {
          for (let i = 0; i < frame.tabs.length; i++) {
            const h = frame.tabs[i];
            if (!h || seenHashes.has(h)) continue;
            const meta = STATE.windows[h];
            if (!meta || !meta.win) continue;
            seenHashes.add(h);
            const tabIndex = i;
            targets.push({
              hash: h,
              activate: () => focusFrameTabInContainer(scr, ss, frame, tabIndex, opts)
            });
          }
        };
        if (physWs) {
          for (const ff of getContainerFloatingFrames(physWs)) {
            pushFrameTabs(ff, { isScratchpad: false, vmId: null, ws: physWs, isFloating: true });
          }
        }
        for (const vm of ss.virtualMonitors) {
          if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
          const vmWs = ss.workspaces[vm.wsIndex];
          if (!vmWs || vmWs === physWs) continue;
          for (const ff of getContainerFloatingFrames(vmWs)) {
            pushFrameTabs(ff, { isScratchpad: false, vmId: vm.id, ws: vmWs, isFloating: true });
          }
        }
        if (sp.visible) {
          for (const ff of getContainerFloatingFrames(sp)) {
            pushFrameTabs(ff, { isScratchpad: true, vmId: null, ws: null, isFloating: true });
          }
        }
        for (const h of STATE.floating) {
          if (seenHashes.has(h)) continue;
          const meta = STATE.windows[h];
          if (!meta || !meta.win || STATE.parked.has(h)) continue;
          const lp = meta.lastPlacement;
          if (lp && lp.screenId && lp.screenId !== ss.screenId) continue;
          const isVis = STATE.pinnedWindows.has(h) ? true : lp ? lp.isScratchpad ? sp.visible : lp.wsIndex === ss.activeWsIndex || visibleWsIndices.has(lp.wsIndex) : true;
          if (!isVis) continue;
          seenHashes.add(h);
          targets.push({
            hash: h,
            activate: () => {
              STATE.urgent.delete(h);
              recordWindowFocus(h);
              focusWindowReliably(meta.win);
              applyLayout(scr, { forceResize: false, raiseAll: false, raiseActive: false, focusActive: false });
              return true;
            }
          });
        }
        if (physWs && physWs.floating) {
          for (const f of getLeafFrames(physWs.root)) {
            pushFrameTabs(f, { isScratchpad: false, vmId: null, ws: physWs, isFloating: false });
          }
        }
        for (const vm of ss.virtualMonitors) {
          if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
          const vmWs = ss.workspaces[vm.wsIndex];
          if (!vmWs || vmWs === physWs || !vmWs.floating) continue;
          for (const f of getLeafFrames(vmWs.root)) {
            pushFrameTabs(f, { isScratchpad: false, vmId: vm.id, ws: vmWs, isFloating: false });
          }
        }
        if (sp.visible && sp.floating) {
          for (const f of getLeafFrames(sp.root)) {
            pushFrameTabs(f, { isScratchpad: true, vmId: null, ws: null, isFloating: false });
          }
        }
        if (targets.length > 0) {
          const curIdx = focusedHash !== null ? targets.findIndex((t) => t.hash === focusedHash) : -1;
          const nextIdx = curIdx >= 0 ? (curIdx + 1) % targets.length : 0;
          targets[nextIdx].activate();
          return;
        }
        queryGoToWindow();
      }
      return;
    }
    if (ev.kind === "tab") {
      activateTabTarget(scr, ss, {
        layer: ev.layer,
        frameId: ev.frameId,
        windowHash: ev.windowHash,
        tabIndex: ev.tabIndex
      });
      return;
    }
    if (ev.kind === "stackCycle" && Array.isArray(ev.targets) && ev.targets.length > 0) {
      const focusedHash = getCurrentFocusedHash();
      const unique = [];
      const seen = /* @__PURE__ */ new Set();
      for (const t of ev.targets) {
        const key = `${t.layer}:${t.frameId || ""}:${t.windowHash ?? ""}`;
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push(t);
      }
      if (unique.length === 0) return;
      const activeIdx = unique.findIndex((t) => isTargetCurrentlyActive(ss, t, focusedHash));
      const nextIdx = activeIdx >= 0 ? (activeIdx + 1) % unique.length : unique.length > 1 ? 1 : 0;
      activateTabTarget(scr, ss, unique[nextIdx]);
      return;
    }
    if (ev.kind === "tabMove" && ev.src && ev.dst) {
      handleTabMove(scr, ss, ev.src, ev.dst, Boolean(ev.forceFloat));
    }
  }
  function resolveFrameEntryById(ss, layer, frameId) {
    const physWs = ss.workspaces[ss.activeWsIndex];
    const sp = ss.scratchpad;
    if (layer === "tile") {
      if (physWs) {
        const f = findFrameById(physWs.root, frameId);
        if (f) return { frame: f, isScratchpad: false, vmId: null, ws: physWs, isFloating: false };
      }
      for (const vm of ss.virtualMonitors) {
        if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
        const vmWs = ss.workspaces[vm.wsIndex];
        if (!vmWs) continue;
        const f = findFrameById(vmWs.root, frameId);
        if (f) return { frame: f, isScratchpad: false, vmId: vm.id, ws: vmWs, isFloating: false };
      }
      if (sp.visible) {
        const f = findFrameById(sp.root, frameId);
        if (f) return { frame: f, isScratchpad: true, vmId: null, ws: null, isFloating: false };
      }
      return null;
    }
    if (physWs) {
      const ff = getContainerFloatingFrames(physWs).find((f) => f.id === frameId);
      if (ff) return { frame: ff, isScratchpad: false, vmId: null, ws: physWs, isFloating: true };
    }
    for (const vm of ss.virtualMonitors) {
      if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
      const vmWs = ss.workspaces[vm.wsIndex];
      if (!vmWs) continue;
      const ff = getContainerFloatingFrames(vmWs).find((f) => f.id === frameId);
      if (ff) return { frame: ff, isScratchpad: false, vmId: vm.id, ws: vmWs, isFloating: true };
    }
    if (sp.visible) {
      const ff = getContainerFloatingFrames(sp).find((f) => f.id === frameId);
      if (ff) return { frame: ff, isScratchpad: true, vmId: null, ws: null, isFloating: true };
    }
    return null;
  }
  function resolveSourceWindowHash(ss, src) {
    if (src.layer === "active") {
      return getCurrentFocusedHash();
    }
    if (typeof src.windowHash === "number" && STATE.windows[src.windowHash]?.win) {
      return src.windowHash;
    }
    if (src.frameId) {
      const entry = resolveFrameEntryById(ss, src.layer, src.frameId);
      if (entry && entry.frame.tabs.length > 0) {
        const rawIdx = typeof src.tabIndex === "number" ? src.tabIndex : entry.frame.activeTab;
        const idx = Math.max(0, Math.min(rawIdx, entry.frame.tabs.length - 1));
        const h = entry.frame.tabs[idx];
        if (h && STATE.windows[h]?.win) return h;
      }
    }
    return null;
  }
  function computeDropFloatRect(h, scr, targetPoint) {
    const svf = scr.flippedVisibleFrame();
    const existing = STATE.windows[h]?.floatRect;
    const w = existing && existing.width >= 100 && existing.width <= svf.width ? Math.round(existing.width) : Math.max(240, Math.round(svf.width * 0.64));
    const hPx = existing && existing.height >= 60 && existing.height <= svf.height ? Math.round(existing.height) : Math.max(180, Math.round(svf.height * 0.68));
    if (targetPoint) {
      const cx = svf.x + Math.max(0, Math.min(1, targetPoint.nx)) * svf.width;
      const cy = svf.y + Math.max(0, Math.min(1, targetPoint.ny)) * svf.height;
      const x = Math.round(Math.max(svf.x, Math.min(svf.x + svf.width - w, cx - w * 0.5)));
      const y = Math.round(Math.max(svf.y + 24, Math.min(svf.y + svf.height - hPx, cy - hPx * 0.5)));
      return { x, y, width: w, height: hPx };
    }
    return {
      x: Math.round(svf.x + Math.max(8, (svf.width - w) * 0.5)),
      y: Math.round(svf.y + Math.max(26, (svf.height - hPx) * 0.5)),
      width: w,
      height: hPx
    };
  }
  function moveWindowToFloat(h, win, scr, ss, targetPoint) {
    const prevLoc = findWindowLocation(h);
    const srcFrame = prevLoc && prevLoc.type !== "floating" ? prevLoc.frame : null;
    const returnPlacement = prevLoc && prevLoc.type === "workspace" ? {
      screenId: prevLoc.screenState.screenId,
      isScratchpad: false,
      wsIndex: prevLoc.workspace.index,
      frameId: prevLoc.frame.id
    } : prevLoc && prevLoc.type === "scratchpad" ? {
      screenId: prevLoc.screenState.screenId,
      isScratchpad: true,
      wsIndex: prevLoc.screenState.activeWsIndex,
      frameId: prevLoc.frame.id
    } : STATE.windows[h]?.returnPlacement || null;
    const floatRect = computeDropFloatRect(h, scr, targetPoint);
    const vm = getFocusedVirtualMonitor(ss);
    const wsIndex = vm ? vm.wsIndex : ss.activeWsIndex;
    const ownerWs = ss.workspaces[wsIndex] || ss.workspaces[ss.activeWsIndex];
    if (STATE.fakeNotionWM && ownerWs) {
      if (prevLoc && prevLoc.type === "floating_frame" && prevLoc.frame.tabs.length === 1 && targetPoint) {
        prevLoc.frame.floatRect = { ...floatRect };
        if (STATE.windows[h]) {
          STATE.windows[h].floatRect = { ...floatRect };
          STATE.windows[h].pseudoFloatRect = { ...floatRect };
          STATE.windows[h].lastAppliedRect = null;
        }
        recordWindowFocus(h);
        applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
        notifyToast(`Moved ${getWindowShortName(h).slice(0, 18)} (float)`, 1);
        return;
      }
      const ffList = ensureContainerFloatingFrames(ownerWs);
      const ff = createFloatingFrameNode(floatRect);
      ffList.push(ff);
      attachWindowToFrame(win, ff);
      ss.scratchpad.focused = false;
      ownerWs.activeFloatingFrameId = ff.id;
      if (STATE.windows[h]) {
        STATE.windows[h].floatRect = { ...floatRect };
        STATE.windows[h].pseudoFloatRect = { ...floatRect };
        STATE.windows[h].returnPlacement = returnPlacement;
        STATE.windows[h].lastAppliedRect = null;
      }
      invalidateFrameTabRects(srcFrame);
      recordWindowFocus(h);
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast(`Floating ${getWindowShortName(h).slice(0, 18)} -> ${ff.id}`, 1);
      return;
    }
    detachWindowEverywhere(h);
    STATE.floating.add(h);
    if (STATE.windows[h]) {
      STATE.windows[h].lastPlacement = {
        screenId: ss.screenId,
        isScratchpad: false,
        wsIndex,
        frameId: ""
      };
      STATE.windows[h].floatRect = { ...floatRect };
      STATE.windows[h].pseudoFloatRect = null;
      STATE.windows[h].returnPlacement = null;
      STATE.windows[h].lastAppliedRect = { ...floatRect };
    }
    invalidateFrameTabRects(srcFrame);
    recordWindowFocus(h);
    try {
      win.setFrame(floatRect);
      win.raise();
    } catch (e) {
    }
    applyLayout(scr, { forceResize: false, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Floating ${getWindowShortName(h).slice(0, 18)}`, 1);
  }
  function hitTestVisibleFloatingClientAtPoint(scr, ss, nx, ny) {
    const svf = scr.flippedVisibleFrame();
    const px = svf.x + Math.max(0, Math.min(1, nx)) * svf.width;
    const py = svf.y + Math.max(0, Math.min(1, ny)) * svf.height;
    const visibleWsIndices = getVisibleWorkspaceIndices(ss);
    const physWs = ss.workspaces[ss.activeWsIndex];
    const sp = ss.scratchpad;
    const seenHashes = /* @__PURE__ */ new Set();
    let best = null;
    const rankOf = (h) => {
      const idx = STATE.focusHistory.indexOf(h);
      return idx >= 0 ? idx : 1e6;
    };
    const getRect = (h, fallback) => {
      const meta = STATE.windows[h];
      if (meta && meta.win && !STATE.parked.has(h)) {
        try {
          const r = meta.win.frame();
          if (r && r.width >= 40 && r.height >= 40) return r;
        } catch (e) {
        }
      }
      if (fallback && fallback.width >= 40 && fallback.height >= 40) return fallback;
      if (meta?.floatRect && meta.floatRect.width >= 40 && meta.floatRect.height >= 40) {
        return meta.floatRect;
      }
      return null;
    };
    const consider = (h, rect, frameEntry) => {
      if (!rect) return;
      if (px < rect.x || px > rect.x + rect.width || py < rect.y || py > rect.y + rect.height) return;
      const rank = rankOf(h);
      if (!best || rank < best.zRank) {
        best = { hash: h, frameEntry, zRank: rank };
      }
    };
    const checkFloatingFrames = (container, isScratchpad, vmId, ws) => {
      if (!container) return;
      for (const ff of getContainerFloatingFrames(container)) {
        if (ff.tabs.length === 0) continue;
        const activeIdx = Math.max(0, Math.min(ff.activeTab, ff.tabs.length - 1));
        const activeHash = ff.tabs[activeIdx];
        for (const h of ff.tabs) seenHashes.add(h);
        if (!activeHash || STATE.parked.has(activeHash)) continue;
        const entry = {
          frame: ff,
          isScratchpad,
          vmId,
          ws,
          isFloating: true
        };
        consider(activeHash, getRect(activeHash, ff.floatRect), entry);
      }
    };
    if (physWs) checkFloatingFrames(physWs, false, null, physWs);
    for (const vm of ss.virtualMonitors) {
      if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
      const vmWs = ss.workspaces[vm.wsIndex];
      if (!vmWs || vmWs === physWs) continue;
      checkFloatingFrames(vmWs, false, vm.id, vmWs);
    }
    if (sp.visible) checkFloatingFrames(sp, true, null, null);
    for (const h of STATE.floating) {
      if (seenHashes.has(h)) continue;
      const meta = STATE.windows[h];
      if (!meta || !meta.win || STATE.parked.has(h)) continue;
      const lp = meta.lastPlacement;
      if (lp && lp.screenId && lp.screenId !== ss.screenId) continue;
      const isVis = STATE.pinnedWindows.has(h) ? true : lp ? lp.isScratchpad ? sp.visible : lp.wsIndex === ss.activeWsIndex || visibleWsIndices.has(lp.wsIndex) : true;
      if (!isVis) continue;
      seenHashes.add(h);
      consider(h, getRect(h, meta.floatRect), null);
    }
    return best;
  }
  function attachWindowToHitFloatClient(srcHash, win, scr, ss, hit, nx, ny) {
    if (hit.hash === srcHash) return;
    if (hit.frameEntry && hit.frameEntry.frame.tabs.includes(srcHash)) return;
    const prevLoc = findWindowLocation(srcHash);
    const srcFrame = prevLoc && prevLoc.type !== "floating" ? prevLoc.frame : null;
    if (hit.frameEntry) {
      const dstFrame = hit.frameEntry.frame;
      attachWindowToFrame(win, dstFrame);
      invalidateFrameTabRects(srcFrame);
      invalidateFrameTabRects(dstFrame);
      focusFrameTabInContainer(scr, ss, dstFrame, dstFrame.activeTab, {
        isScratchpad: hit.frameEntry.isScratchpad,
        vmId: hit.frameEntry.vmId,
        ws: hit.frameEntry.ws,
        isFloating: true,
        skipLayout: true
      });
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast(`Floating ${getWindowShortName(srcHash).slice(0, 18)} -> ${dstFrame.id}`, 1);
      return;
    }
    if (STATE.fakeNotionWM) {
      const vm = getFocusedVirtualMonitor(ss);
      const ownerWs = ss.workspaces[vm ? vm.wsIndex : ss.activeWsIndex] || ss.workspaces[ss.activeWsIndex];
      const targetWin = STATE.windows[hit.hash]?.win;
      if (ownerWs && targetWin) {
        let targetRect = null;
        try {
          const r = targetWin.frame();
          if (r && r.width >= 100 && r.height >= 60) targetRect = { ...r };
        } catch (e) {
        }
        const floatRect = targetRect || computeDropFloatRect(srcHash, scr, { nx, ny });
        const ffList = ensureContainerFloatingFrames(ownerWs);
        const ff = createFloatingFrameNode(floatRect);
        ffList.push(ff);
        attachWindowToFrame(targetWin, ff);
        attachWindowToFrame(win, ff);
        invalidateFrameTabRects(srcFrame);
        invalidateFrameTabRects(ff);
        ss.scratchpad.focused = false;
        ownerWs.activeFloatingFrameId = ff.id;
        recordWindowFocus(srcHash);
        applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
        notifyToast(`Floating ${getWindowShortName(srcHash).slice(0, 18)} -> ${ff.id}`, 1);
        return;
      }
    }
    moveWindowToFloat(srcHash, win, scr, ss, { nx, ny });
  }
  function hitTestTiledFrameAtPoint(scr, ss, nx, ny) {
    const svf = scr.flippedVisibleFrame();
    const px = svf.x + Math.max(0, Math.min(1, nx)) * svf.width;
    const py = svf.y + Math.max(0, Math.min(1, ny)) * svf.height;
    const gap = Math.max(0, Number(CONFIG.GAP) || 0);
    const checkContainer = (root, bounds, activeFrameId, isScratchpad, vmId, ws) => {
      if (bounds.width <= 0 || bounds.height <= 0) return null;
      const rects = computeFrameRects(root, bounds, gap);
      for (const f of getLeafFrames(root)) {
        const base = rects[f.id] || bounds;
        const r = f.id === activeFrameId ? getEffectiveFrameRect(f, base, bounds, gap) : base;
        if (px >= r.x && px <= r.x + r.width && py >= r.y && py <= r.y + r.height) {
          return { frame: f, isScratchpad, vmId, ws, isFloating: false };
        }
      }
      return null;
    };
    const sp = ss.scratchpad;
    if (sp.visible && !sp.floating) {
      const spBounds = boxToRect(svf, sp.box);
      const hit = checkContainer(sp.root, spBounds, sp.activeFrameId, true, null, null);
      if (hit) return hit;
    }
    for (const vm of ss.virtualMonitors) {
      if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
      const vmWs = ss.workspaces[vm.wsIndex];
      if (!vmWs || vmWs.floating) continue;
      const vmBounds = getEffectiveVmBounds(ss, vm, svf);
      const hit = checkContainer(vmWs.root, vmBounds, vmWs.activeFrameId, false, vm.id, vmWs);
      if (hit) return hit;
    }
    const physWs = ss.workspaces[ss.activeWsIndex];
    if (physWs && !physWs.floating) {
      const physBounds = getEffectivePhysicalBounds(ss, svf, scr);
      const hit = checkContainer(physWs.root, physBounds, physWs.activeFrameId, false, null, physWs);
      if (hit) return hit;
    }
    return null;
  }
  function handleTabMove(scr, ss, src, dst, forceFloat) {
    const srcHash = resolveSourceWindowHash(ss, src);
    if (srcHash === null) return;
    const meta = STATE.windows[srcHash];
    if (!meta || !meta.win) return;
    const win = meta.win;
    dlog("route", () => `TAB-MOVE #${srcHash} src=${JSON.stringify(src)} dst=${JSON.stringify(dst)} forceFloat=${forceFloat}`);
    if ((dst.kind === "point" || dst.kind === "tab") && typeof dst.nx === "number" && typeof dst.ny === "number") {
      const hitFloat = hitTestVisibleFloatingClientAtPoint(scr, ss, dst.nx, dst.ny);
      if (hitFloat) {
        const sameOwnFloat = hitFloat.hash === srcHash || Boolean(hitFloat.frameEntry && hitFloat.frameEntry.frame.tabs.includes(srcHash));
        if (sameOwnFloat && forceFloat) {
          moveWindowToFloat(srcHash, win, scr, ss, { nx: dst.nx, ny: dst.ny });
          return;
        }
        attachWindowToHitFloatClient(srcHash, win, scr, ss, hitFloat, dst.nx, dst.ny);
        return;
      }
    }
    if (forceFloat) {
      const pt = (dst.kind === "point" || dst.kind === "tab") && typeof dst.nx === "number" && typeof dst.ny === "number" ? { nx: dst.nx, ny: dst.ny } : void 0;
      moveWindowToFloat(srcHash, win, scr, ss, pt);
      return;
    }
    if (dst.kind === "badge") {
      if (dst.badge === "float") {
        moveWindowToFloat(srcHash, win, scr, ss);
        return;
      }
      if (dst.badge === "sp") {
        const prevLoc = findWindowLocation(srcHash);
        const srcFrame = prevLoc && prevLoc.type !== "floating" ? prevLoc.frame : null;
        const sp = ss.scratchpad;
        const spFrame = findFrameById(sp.root, sp.activeFrameId) || getLeafFrames(sp.root)[0];
        if (!spFrame && !(STATE.fakeNotionWM && sp.floating)) return;
        if (spFrame && spFrame.tabs.includes(srcHash)) return;
        const spBounds = boxToRect(scr.flippedVisibleFrame(), sp.box);
        const dest = attachWindowToTargetContainer(win, sp, spBounds, { targetTiledFrame: spFrame });
        invalidateFrameTabRects(srcFrame);
        invalidateFrameTabRects(dest);
        applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: sp.visible, focusActive: sp.visible });
        notifyToast(`Moved ${getWindowShortName(srcHash).slice(0, 18)} -> SP`, 1);
        return;
      }
      return;
    }
    if (dst.kind === "ws") {
      const dstWs = ss.workspaces[dst.index];
      if (!dstWs) return;
      const loc = findWindowLocation(srcHash);
      if (loc && loc.type !== "scratchpad" && (loc.type === "workspace" && loc.workspace.index === dstWs.index || loc.type === "floating_frame" && !loc.isScratchpad && loc.workspace && loc.workspace.index === dstWs.index || loc.type === "floating" && meta.lastPlacement && !meta.lastPlacement.isScratchpad && meta.lastPlacement.wsIndex === dstWs.index)) {
        return;
      }
      const srcFrame = loc && loc.type !== "floating" ? loc.frame : null;
      if (STATE.floating.has(srcHash) && !STATE.fakeNotionWM) {
        meta.lastPlacement = {
          screenId: ss.screenId,
          isScratchpad: false,
          wsIndex: dstWs.index,
          frameId: dstWs.activeFrameId
        };
        applyLayout(scr, { forceResize: false, raiseAll: true, raiseActive: true, focusActive: true });
      } else {
        const targetFrame = findFrameById(dstWs.root, dstWs.activeFrameId) || getLeafFrames(dstWs.root)[0];
        const wsBounds = getEffectivePhysicalBounds(ss, scr.flippedVisibleFrame(), scr);
        const dest = attachWindowToTargetContainer(win, dstWs, wsBounds, {
          targetTiledFrame: targetFrame,
          focusWindow: false
        });
        invalidateFrameTabRects(srcFrame);
        invalidateFrameTabRects(dest);
        applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      }
      notifyToast(`Moved ${getWindowShortName(srcHash).slice(0, 18)} -> WS ${dstWs.index + 1}`, 1);
      return;
    }
    if (dst.kind === "point") {
      const tiledHit = hitTestTiledFrameAtPoint(scr, ss, dst.nx, dst.ny);
      if (tiledHit) {
        const dstFrame = tiledHit.frame;
        if (!dstFrame.tabs.includes(srcHash)) {
          const prevLoc = findWindowLocation(srcHash);
          const srcFrame = prevLoc && prevLoc.type !== "floating" ? prevLoc.frame : null;
          meta.floatMaxH = null;
          meta.floatMaxV = null;
          meta.pseudoFloatRect = null;
          attachWindowToFrame(win, dstFrame);
          invalidateFrameTabRects(srcFrame);
          invalidateFrameTabRects(dstFrame);
          focusFrameTabInContainer(scr, ss, dstFrame, dstFrame.activeTab, {
            isScratchpad: tiledHit.isScratchpad,
            vmId: tiledHit.vmId,
            ws: tiledHit.ws,
            isFloating: false,
            skipLayout: true
          });
          applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
          notifyToast(`Moved ${getWindowShortName(srcHash).slice(0, 18)} -> ${dstFrame.id}`, 1);
        }
        return;
      }
      moveWindowToFloat(srcHash, win, scr, ss, { nx: dst.nx, ny: dst.ny });
      return;
    }
    if (dst.kind === "tab") {
      let dstEntry = null;
      if (dst.frameId) {
        dstEntry = resolveFrameEntryById(ss, dst.layer, dst.frameId);
      }
      if (!dstEntry) {
        if (dst.layer === "float" && typeof dst.windowHash === "number") {
          if (dst.windowHash === srcHash) return;
          moveWindowToFloat(srcHash, win, scr, ss);
        }
        return;
      }
      const dstFrame = dstEntry.frame;
      const existingIdx = dstFrame.tabs.indexOf(srcHash);
      if (existingIdx !== -1) {
        if (typeof dst.tabIndex === "number") {
          const clampedTo = Math.max(0, Math.min(dstFrame.tabs.length - 1, dst.tabIndex));
          if (clampedTo !== existingIdx) {
            dstFrame.tabs.splice(existingIdx, 1);
            dstFrame.tabs.splice(clampedTo, 0, srcHash);
            dstFrame.activeTab = clampedTo;
            invalidateFrameTabRects(dstFrame);
            recordWindowFocus(srcHash);
            applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
          }
        }
        return;
      }
      const prevLoc = findWindowLocation(srcHash);
      const srcFrame = prevLoc && prevLoc.type !== "floating" ? prevLoc.frame : null;
      if (!dstEntry.isFloating) {
        meta.floatMaxH = null;
        meta.floatMaxV = null;
        meta.pseudoFloatRect = null;
      }
      attachWindowToFrame(win, dstFrame);
      if (typeof dst.tabIndex === "number" && dstFrame.tabs.length > 1) {
        const clampedTo = Math.max(0, Math.min(dstFrame.tabs.length - 1, dst.tabIndex));
        const curIdx = dstFrame.tabs.indexOf(srcHash);
        if (curIdx !== -1 && curIdx !== clampedTo) {
          dstFrame.tabs.splice(curIdx, 1);
          dstFrame.tabs.splice(clampedTo, 0, srcHash);
          dstFrame.activeTab = clampedTo;
          normalizeFrameTabsAndScroll(dstFrame);
        }
      }
      invalidateFrameTabRects(srcFrame);
      invalidateFrameTabRects(dstFrame);
      focusFrameTabInContainer(scr, ss, dstFrame, dstFrame.activeTab, {
        isScratchpad: dstEntry.isScratchpad,
        vmId: dstEntry.vmId,
        ws: dstEntry.ws,
        isFloating: dstEntry.isFloating,
        skipLayout: true
      });
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast(`Moved ${getWindowShortName(srcHash).slice(0, 18)} -> ${dstFrame.id}`, 1);
    }
  }
  function registerHudClickHandler() {
    Event.on("hudClick", (ev) => {
      handleHudClickEvent(ev);
    });
  }

  // src/index.ts
  var tStart = Date.now();
  Phoenix.set({
    daemon: false,
    openAtLogin: false
  });
  var tEv0 = Date.now();
  registerEvents();
  registerHudClickHandler();
  var tEvMs = Date.now() - tEv0;
  var tKey0 = Date.now();
  loadUserPrefs();
  registerAllKeybindings();
  var tKeyMs = Date.now() - tKey0;
  var tScriptMs = Date.now() - tStart;
  var wmName = STATE.fakeNotionWM ? "herbstluftwm (fakeNotion)" : "herbstluftwm";
  var tTimerScheduled = Date.now();
  Timer.after(0.05, () => {
    const tFirstTimerDelayMs = Date.now() - tTimerScheduled;
    notifyToast(`${wmName} loading...`, 300);
    const tSync0 = Date.now();
    const syncReport = syncExistingWindows();
    const tSyncMs = Date.now() - tSync0;
    const tPostSyncScheduled = Date.now();
    STATE.startupDebugLog = [
      `[Phoenix Startup Debug] mode=${STATE.fakeNotionWM ? "fakeNotionWM" : "herbstluftwm"} keys=${STATE.managedKeys.length}+${STATE.masterKeys.length} build=${"2026-12-28 17:45"}`,
      `scriptLoad=${tScriptMs}ms (registerEvents=${tEvMs}ms, registerKeys=${tKeyMs}ms)`,
      `firstTimerDelay=${tFirstTimerDelayMs}ms (expected ~50ms) | syncExistingWindows=${tSyncMs}ms`,
      syncReport
    ].join("\n");
    Timer.after(1.5, () => {
      const tReadyDelayMs = Date.now() - tPostSyncScheduled;
      STATE.startupDebugLog += `
postSyncTimerDelay=${tReadyDelayMs}ms (expected ~1500ms) | totalToReady=${Date.now() - tStart}ms`;
      notifyToast(`${wmName} loaded (META = ${META_LABEL}, ${ALTMETA_LABEL}+U: HUD, ${META_LABEL}+/: Help)`, 1.5);
    });
  });
})();
