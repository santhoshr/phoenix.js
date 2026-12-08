# Win_C#_Build_AGENTS.md — Windows `herbstluftwm` (+ `fakeNotionWM`) Blueprint (C# / .NET 10 LTS+)

This document is the architecture, Win32 implementation guide, and `AGENTS.md` starter for building the **Windows twin** of `phoenix-hlwm` in **C# (.NET 10 LTS / .NET 11)** with 1-to-1 UX, keybinding, command, and rule parity with [README.md](file:///Users/s/Dev/phoenix.js/README.md).

---

## 1. Stack & Build Workflow

- **Runtime / Language**: `.NET 10` (LTS, `net10.0-windows`) or `.NET 11` (`net11.0-windows`), C# 14/15 (file-scoped namespaces, `record` types, nullable reference types enabled).
- **Win32 Interop**: [`Microsoft.Windows.CsWin32`](https://github.com/microsoft/CsWin32) with a `NativeMethods.txt` source generator — zero hand-written P/Invoke struct offsets or `DllCall` bugs.
- **Overlay UI (HUD, Tab Bars, Panels)**: **WinForms** or **WPF** borderless top-most tool windows (`WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW` for HUD/tab bars; focusable dark borderless windows for input panels). WinForms is lighter (~20–30 MB RAM, instant startup); WPF gives sharper text/layout if preferred.
- **JSON Persistence**: Built-in `System.Text.Json` (source-generated context for instant load/save).
- **Build & Verify**:
  - `dotnet build` (~1s incremental compile — always run after edits to catch type/null errors immediately).
  - `dotnet publish -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true` for a clean standalone `.exe`.
- **Style**: No decorative emojis in toasts, HUD, prompts, or docs (functional status/tag symbols only, e.g. `▶`, `⤢`, `◰`, `⊟`, `[P]`, `[T#]`).

---

## 2. Token-Efficient Module Layout (`src/`)

Keep every file focused (~300–600 lines) so edits and reads stay cheap over long iterations. Split UI panels into separate files instead of one monolithic `Prompts.cs`.

```text
src/
 ├── Program.cs                 # Entry point, DPI awareness, tray icon, startup sync
 ├── Config.cs                  # META/ALTMETA modifiers, GAP, storage paths, mode flags
 ├── Models/
 │    ├── LayoutModels.cs       # FrameNode, SplitNode, LayoutNode, Rect, Box
 │    ├── MonitorModels.cs      # VirtualMonitor, MonitorPadding, ScreenState, WorkspaceState, ScratchpadState
 │    ├── RuleModels.cs         # WindowRule, WorkspaceRule, RuleActions, Snapshots
 │    └── KeybindModels.cs      # KeyOverrideEntry, WindowKeybind, KeybindActionDef
 ├── Core/
 │    ├── State.cs              # Global WMState, tree/node factories, MRU focus history, guards
 │    ├── Tree.cs               # Split-tree traversal, frame rect math, tab scroll normalization
 │    ├── LayoutEngine.cs       # Atomic BeginDeferWindowPos layout, parking, pseudotile, shade, z-order
 │    ├── WindowManager.cs      # Window filtering (cloaked/tool/popup), HWND tracking, attach/detach
 │    └── Win32Host.cs          # CsWin32 wrappers: DWM borders, DPI, SetWinEventHook, hotkeys, process launch
 ├── Features/
 │    ├── HerbstluftActions.cs  # Directional focus (cross-monitor fallback), shift, splits, rotate/mirror/transpose/flip_ratio/swap_sides, zoom, zen, expose, minimize
 │    ├── SharedActions.cs      # fakeNotionWM actions, create_frame, smart alternating tab switch, float toggle, Scratchpad
 │    ├── Workspaces.cs         # Workspace switching, dynamic WS 11+, cycling, merge_tag, move_ws_follow
 │    ├── VirtualMonitors.cs    # VM1+ 1-to-1 ownership, pinning, tag-binding, dualhead, floatmon, vm_preset
 │    ├── MonitorDesigner.cs    # Draft-only CTRL+META+F8 layout designer (splits, padding, gaps, pin/bind/float)
 │    ├── RulesEngine.cs        # Window & Workspace rules (rule/unrule/apply/unapply/autoapply, reactive size/pos, keys_inactive, keys_panel_enable, exec_on_tag)
 │    └── Keybindings.cs        # Action catalog, dynamic kb/ukb/meta overrides, repeat_last, repeat_nav
 ├── Persistence/
 │    ├── UserPrefsStore.cs     # Auto-saved/auto-loaded JSON (modifiers, rules, key overrides, shortcuts, gap, mode, history)
 │    └── SessionStore.cs       # Manual per-mode ALTMETA+F5 / META+F5..F7 snapshots (layouts, VMs, floatRect, window map)
 └── UI/
      ├── HudOverlay.cs         # Persistent corner HUD, ASCII split map, bottom `<last_nav> | <last_action>` line
      ├── TabBarPool.cs         # Zero-residue pooled per-frame/per-window tab bar overlays
      ├── ToastOverlay.cs       # Single reusable auto-dismiss toast
      ├── HelpPanel.cs          # META+/ searchable dynamic help overlay
      ├── CommandPanel.cs       # ALTMETA+/ command panel (Tab completion, 40-entry ↑/↓ history)
      ├── RulesPanel.cs         # CTRL+META+/ current window + workspace infobox, rules list, live preview, Tab completion
      └── QuickMenus.cs         # META+G goto, META+F8 VM menu, META+F9 WS menu, CTRL+ALTMETA+K window shortcuts, META+M shell
```

---

## 3. macOS (Phoenix) → Windows (Win32 / C#) Mapping

| Concept | macOS (`phoenix-hlwm`) | Windows (`C# + CsWin32`) |
| :--- | :--- | :--- |
| **Window Identity** | `win.hash()` (unstable across native tabs) | `HWND` (`IntPtr`) — true stable OS handle |
| **App / Class / Title** | `app.name()`, `bundleIdentifier()`, `win.title()` | `WinGetProcessName` (`exe`), `GetClassName` (`class`), `GetWindowText` (`title`) |
| **Batch Move / Resize** | Per-window `win.setFrame()` (50–200ms AX IPC) | `BeginDeferWindowPos` → `DeferWindowPos` → `EndDeferWindowPos` (1–3ms atomic redraw) |
| **Invisible Borders** | N/A | Compensate ~7px Windows 10/11 drop shadow using `DwmGetWindowAttribute(DWMWA_EXTENDED_FRAME_BOUNDS)` vs `GetWindowRect` |
| **Window Parking** | Off-screen `setTopLeft(-30000, -30000)` | `ShowWindow(hwnd, SW_HIDE)` (or DWM cloaking) — zero bleed-through, zero taskbar clutter; restore with `SW_SHOWNOACTIVATE` / `SW_SHOW` |
| **Window Filtering** | `isNormal()`, `isVisible()` | Skip `WS_EX_TOOLWINDOW`, `DWMWA_CLOAKED` (UWP background windows), zero-size/invisible/child windows, and non-resizable system overlays |
| **Window Events** | `Event.on('windowDidOpen' / 'Close' / 'Focus')` | `SetWinEventHook` (`EVENT_OBJECT_SHOW`, `EVENT_OBJECT_DESTROY`, `EVENT_SYSTEM_FOREGROUND`, `EVENT_SYSTEM_MINIMIZESTART`, `EVENT_OBJECT_LOCATIONCHANGE`) |
| **Global Hotkeys** | `new Key(key, mods, cb)` | Low-level keyboard hook (`SetWindowsHookEx(WH_KEYBOARD_LL)`) — required for clean `META`/`ALTMETA` remapping, `keys_inactive`, `keys_panel_enable`, and modal input suspension without `RegisterHotKey` collisions |
| **Per-Monitor DPI** | Automatic in Cocoa | Call `SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)` on line 1 of `Program.cs` |
| **Elevated (Admin) Apps** | N/A | Windows UIPI blocks non-elevated hooks/moves on Admin windows. Sign/install with `uiAccess="true"` in app manifest (or run elevated) |
| **Focus Reliability** | `app.activate()` + `win.focus()` + 65ms timer | `SetForegroundWindow` (with `AttachThreadInput` or `AllowSetForegroundWindow` fallback when needed) |
| **Dark Overlays** | Phoenix `Modal` | Borderless dark `Form`/`Window` with `DwmSetWindowAttribute(DWMWA_USE_IMMERSIVE_DARK_MODE)` and `WS_EX_NOACTIVATE` for HUD/tab bars |

### macOS Workarounds You Do **NOT** Need on Windows
- No `NSWindowTabGroup` (`Cmd+T`/`Cmd+W`) handle-swapping or `appUsesNativeMacOSTabs` hacks.
- No off-screen `(-30000, -30000)` parking hacks.
- No 65ms delayed focus-assert timers.
- No `PHAXObserver` startup delay or native full-screen Space polling.

---

## 4. Core Invariants to Preserve (1-to-1 Parity with macOS)

1. **Two-Layer Storage** (`%AppData%\hlwm-win\`):
   - **Auto-saved / Auto-loaded (`user_prefs.json`)**: `META`/`ALTMETA`, `keyOverrides`, `windowKeybinds`, `windowRules`, `workspaceRules`, `rulesAutoApply`, HUD/tab-bar toggles, `gap`, `fakeNotionWM`, `commandHistory` (40 entries).
   - **Manual Session Snapshots (`session_hlwm.json` / `session_fakenotion.json`)**: Saved via `ALTMETA + F5`, restored via `META + F5..F7` or `r` in `ALTMETA + /`. Never auto-restored on startup.
2. **Strict 1-to-1 Monitor-to-Workspace Ownership**: Physical displays and Virtual Monitors (`VM1+`) each own a unique workspace, rendered bottom-to-top without z-order intermingling.
3. **Scratchpad Parity**: Full split tree + layouts inside `sp.box`, plus independent `sp.floating` (`☁ FLOAT-SP`) toggled via `ALTMETA + S` when Scratchpad is focused.
4. **Unified Rules Engine (`CTRL + META + /`)**:
   - Window matchers: `class` (Win32 class), `exe` / `app` (process name), `title` (substring or `/regex/`), plus bare current-window shorthands (`class`, `exe`, `title`, `class/title`, `exe/title`).
   - Window attributes: `tag=<ws|sp>`, `floating`, `pseudotile`, `pin`, `scratchpad`, `shade`, `size`/`size-f`/`size-p`, `pos`/`pos-f`/`pos-p`, `geom` (bare captures live geometry; reactive on float/pin/WS-float/SP-float/pseudotile), `focus`, `switchtag`, `manage`, `once`, `keys_inactive=on|off|<keys>`, `keys_panel_enable=all|off|<panels|keys>`.
   - Workspace rules: `rule ws[=<#|sp|*>] preset=<full|half|third|middle|3col> layout=<v|h|max|grid> ratio=<10..90> floating=on|off`.
   - Commands: `rule`, `unrule` (surgical attribute removal or `clear`), `apply`, `unapply` (with pre-rule snapshots), `autoapply`, `exec_on_tag <ws|sp> <app_or_cmd>`.
5. **Input Panel Hotkey Isolation**: Suspend managed/VM/window hotkeys while any input panel is open; preserve double-tap shortcuts (`META + G`, `META + F8`, `META + F9`).
6. **Repeat Tracking**: Split `repeat_last` (`ALTMETA + .`, mutating actions only) and `repeat_nav` (`CTRL + META + .`, navigation only), displayed as `<last_nav> | <last_action>` on the HUD bottom line.

---

## 5. Recommended Incremental Build Order

Build and verify each phase with `dotnet build` + live test before starting the next:

1. **Phase 1 — Win32 Foundation & Core Tiling**: `Win32Host.cs` (DPI, DWM border compensation, `BeginDeferWindowPos`, `SetWinEventHook`, `WH_KEYBOARD_LL` hotkey dispatcher), `Tree.cs`, `State.cs`, `LayoutEngine.cs`, `WindowManager.cs`. Verify splitting (`u`/`o`), `vertical`/`horizontal`/`max`/`grid`, `HJKL` focus/shift, and parking across WS `1..10`.
2. **Phase 2 — Floating, Pseudotile, Scratchpad & Workspaces**: `HerbstluftActions.cs` (floating physics, `ws.floating`, `sp.floating`, pseudotile, zoom, minimize, tree transforms `rotate`/`mirror`/`transpose`/`flip_ratio`/`swap_sides`), `Workspaces.cs` (dynamic `11+`, `move_ws_follow`, `merge_tag`), `SharedActions.cs` (`fakeNotionWM` mode).
3. **Phase 3 — Virtual Monitors & HUD**: `VirtualMonitors.cs` (1-to-1 ownership, pinning, tag-binding, `dualhead`, `floatmon`, cross-monitor directional focus), `MonitorDesigner.cs` (`CTRL+META+F8`), `HudOverlay.cs`, `TabBarPool.cs`, `ToastOverlay.cs`.
4. **Phase 4 — Rules Engine & Interactive Panels**: `RulesEngine.cs` (Window & Workspace rules, reactive `size`/`pos`, `keys_inactive`, `keys_panel_enable`, `exec_on_tag`), `HelpPanel.cs`, `CommandPanel.cs`, `RulesPanel.cs`, `QuickMenus.cs`, `Keybindings.cs` (`kb`/`ukb`/`meta`, `repeat_last`/`repeat_nav`).
5. **Phase 5 — Persistence & Polish**: `UserPrefsStore.cs`, `SessionStore.cs`, system tray icon (reload / pause / exit), UIAAccess manifest for Admin windows, and single-file `.exe` publish.
