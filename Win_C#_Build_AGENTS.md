# Win_C#_Build_AGENTS.md — Windows `herbstluftwm` (+ `fakeNotionWM`) Blueprint (C# / .NET 10 LTS+)

This document is the architecture, Win32 implementation guide, and `AGENTS.md` starter for building the **Windows twin** of `phoenix-hlwm` in **C# (.NET 10 LTS / .NET 11)** with 1-to-1 UX, keybinding, command, and rule parity with [README.md](file:///c:/Users/santh/Developer/Github/srRepos/phoenix.js/README.md).

---

## 1. Stack & Build Workflow

- **Runtime / Language**: `.NET 10` (LTS, `net10.0-windows`, forward-compatible with `net11.0-windows`), C# 14 (file-scoped namespaces, `record` types, nullable reference types enabled).
- **Win32 Interop**: [`Microsoft.Windows.CsWin32`](https://github.com/microsoft/CsWin32) with `NativeMethods.txt` source generation + `app.manifest` (`PerMonitorV2` DPI + optional `uiAccess="true"`). Zero hand-written P/Invoke struct offsets.
- **UI & Message Loop**: **WinForms** (`<UseWindowsForms>true</UseWindowsForms>`) — locked in over WPF. Provides the single-threaded Win32 message pump required by `WH_KEYBOARD_LL` and `SetWinEventHook`, built-in `NotifyIcon` system tray, double-buffered owner-drawn dark forms (`Cascadia Mono` / `Consolas`) for exact ASCII box-drawing alignment, `CreateParams` (`WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST`) for HUD/tab bars, `<30ms` cold startup, and ~20 MB RAM.
- **JSON Persistence**: Built-in `System.Text.Json` (source-generated `JsonSerializerContext` for instant load/save and trim safety).
- **Build & Verify**:
  - `dotnet build` (~1s incremental compile — always run after edits to catch type/null errors immediately).
  - `dotnet publish -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true` for a clean standalone `.exe`.
- **Style**: No decorative emojis in toasts, HUD, prompts, or docs (functional status/tag symbols only, e.g. `▶`, `⏸`, `⤢`, `◰`, `⊟`, `[P]`, `[T#]`).

---

## 2. Token-Efficient Module Layout (`src/`)

Keep every file focused (~300–600 lines) so edits and reads stay cheap over long iterations. Split UI panels and modal modes into separate files instead of monoliths.

```text
hlwm-win.csproj                # net10.0-windows, UseWindowsForms, CsWin32
NativeMethods.txt              # CsWin32 API list
app.manifest                   # PerMonitorV2 DPI + optional uiAccess
src/
 ├── Program.cs                # Entry point, DPI awareness, single-instance mutex, crash-recovery unpark, tray icon, message pump
 ├── Config.cs                 # META/ALTMETA modifiers, GAP, HideStrategy, storage paths, mode flags
 ├── Models/
 │    ├── LayoutModels.cs      # FrameNode, SplitNode, LayoutNode, Rect, Box, ArmedEmptyFrame
 │    ├── MonitorModels.cs     # VirtualMonitor, MonitorPadding, ScreenState, WorkspaceState, ScratchpadState
 │    ├── RuleModels.cs        # WindowRule, WorkspaceRule, RuleActions, Pre-rule Snapshots
 │    └── KeybindModels.cs     # KeyOverrideEntry, WindowKeybind, VmKeybind, KeybindActionDef
 ├── Core/
 │    ├── State.cs             # Global WMState, tree/node factories, MRU focusHistory, tagged/shaded/pseudotiled/pinned/minimized sets, guards
 │    ├── Tree.cs              # Split-tree traversal, frame rect math, vim-style tab scroll normalization
 │    ├── LayoutEngine.cs      # Atomic BeginDeferWindowPos (+ async fallback), parking, pseudotile, shade, strict bottom-to-top z-order
 │    ├── WindowManager.cs     # Manageability filter, UWP child-PID resolution, close-to-tray handling, HWND tracking, attach/detach
 │    └── Win32Host.cs         # CsWin32 wrappers: DWM borders, cross-DPI compensation, SetWinEventHook, async WH_KEYBOARD_LL + Alt/Win mask key
 ├── Features/
 │    ├── HerbstluftActions.cs # Directional focus (cross-monitor fallback), shift, splits, rotate/mirror/transpose/flip_ratio/swap_sides, zoom, zen, expose, minimize
 │    ├── SharedActions.cs     # fakeNotionWM actions, create_frame, smart alternating tab switch, tagging (META+T/N), shade, H/V max, float toggle, Scratchpad
 │    ├── Workspaces.cs        # Workspace switching, dynamic WS 11+, cycling, merge_tag, move_ws_follow, multi-display focusScreen
 │    ├── VirtualMonitors.cs   # VM1+ 1-to-1 ownership, pinning, tag-binding, dualhead, floatmon, vm_preset, shift_to_monitor
 │    ├── MonitorDesigner.cs   # Draft-only CTRL+META+F8 layout designer (splits, padding, gaps, pin/bind/float)
 │    ├── Modes.cs             # Pause WM (META+F12), Hotkeys Passthrough (ALTMETA+F12), interactive Resize Mode (ALTMETA+R / META+R), keys_inactive sync
 │    ├── RulesEngine.cs       # Window & Workspace rules (rule/unrule/apply/unapply/autoapply, reactive size/pos, keys_inactive, keys_panel_enable, exec_on_tag)
 │    └── Keybindings.cs       # Action catalog, master vs managed keys, dynamic kb/ukb/meta overrides, repeat_last, repeat_nav
 ├── Persistence/
 │    ├── UserPrefsStore.cs    # Auto-saved/auto-loaded JSON (modifiers, rules, key overrides, shortcuts, gap, mode, 40-entry history)
 │    ├── SessionStore.cs      # Manual per-mode ALTMETA+F5 / META+F5..F7 snapshots (layouts, VMs, floatRect, window map)
 │    └── ParkedRecovery.cs    # Crash-safe ledger of currently parked HWNDs; auto-restores stranded windows on exit/crash/next launch
 └── UI/
      ├── HudOverlay.cs        # Persistent corner HUD, single-width ASCII split map, bottom `<last_nav> | <last_action>` line
      ├── TabBarPool.cs        # Zero-residue pooled per-frame/per-window tab bar overlays (Physical, VMs, Scratchpad)
      ├── ToastOverlay.cs      # Single reusable auto-dismiss toast
      ├── HelpPanel.cs         # META+/ searchable dynamic help overlay (Space -> CommandPanel)
      ├── CommandPanel.cs      # ALTMETA+/ command panel (Tab completion, 40-entry Up/Down history, debug timing copy)
      ├── RulesPanel.cs        # CTRL+META+/ current window + workspace infobox, rules list, live syntax preview, Tab completion
      └── QuickMenus.cs        # META+G goto, ALTMETA+G pull, CTRL+META+G send-to-WS, META+F8 VM menu, META+F9 WS menu, CTRL+ALTMETA+K shortcuts, META+M shell
```

---

## 3. macOS (Phoenix) → Windows (Win32 / C#) Mapping

| Concept | macOS (`phoenix-hlwm`) | Windows (`C# + CsWin32`) |
| :--- | :--- | :--- |
| **Window Identity** | `win.hash()` (unstable across native tabs) | `HWND` (`nint`) — true stable OS handle |
| **Exe / Class / Title** | `app.name()`, `bundleIdentifier()`, `win.title()` | `QueryFullProcessImageName` (`exe`, child `CoreWindow` PID for UWP), `GetClassName` (`class`), `GetWindowText` (`title`) |
| **Batch Move / Resize** | Per-window `win.setFrame()` (50–200ms AX IPC) | `BeginDeferWindowPos` → `DeferWindowPos` → `EndDeferWindowPos` (1–3ms atomic pass; per-HWND `SWP_ASYNCWINDOWPOS` fallback) |
| **Invisible Borders** | N/A | Compensate ~7px (DPI-scaled) Windows 10/11 drop shadow via `DwmGetWindowAttribute(DWMWA_EXTENDED_FRAME_BOUNDS)` vs `GetWindowRect` |
| **Window Parking** | 2px corner `setTopLeft` (WindowServer clamps) | Off-screen `(-25000, -25000)` via `DeferWindowPos` (default: zero white-flash, keeps taskbar, atomic) or optional `SW_HIDE`, backed by `ParkedRecovery` |
| **Window Filtering** | `isNormal()`, `isVisible()` | Root visible top-level windows: skip `WS_EX_TOOLWINDOW`, `WS_EX_NOACTIVATE`, `DWMWA_CLOAKED != 0`, unflagged owned popups, shell/desktop classes, and self PID; auto-float non-resizable (`!WS_THICKFRAME`) dialogs |
| **Window Events** | `Event.on('windowDidOpen' / 'Close' / 'Focus')` | `SetWinEventHook` (`OBJECT_SHOW`, `OBJECT_HIDE`, `OBJECT_DESTROY`, `OBJECT_CLOAKED`, `OBJECT_UNCLOAKED`, `OBJECT_NAMECHANGE`, `SYSTEM_FOREGROUND`, `SYSTEM_MINIMIZESTART/END`, `SYSTEM_MOVESIZEEND`) |
| **Global Hotkeys** | `new Key(key, mods, cb)` | `SetWindowsHookEx(WH_KEYBOARD_LL)` — O(1) lookup + async UI-thread dispatch + `Alt`/`Win` dummy mask key suppression |
| **Modifiers** | `c` (Ctrl), `a` (Alt), `s` (Shift), `m` (Cmd) | `c` (Ctrl), `a` (Alt), `s` (Shift), `m` / `w` (`LWin`/`RWin`) — default `META = Alt`, `ALTMETA = Alt+Shift` |
| **Fullscreen / Zoom** | `META+F` Zoom / `ALTMETA+F` macOS Space FS | `META+F` Tmux Workspace Zoom (`⤢ ZOOM`) / `ALTMETA+F` native Win32 Maximize or borderless fullscreen toggle |
| **Per-Monitor DPI & ID** | Automatic in Cocoa | `SetProcessDpiAwarenessContext(PER_MONITOR_AWARE_V2)` on line 1 of `Program.cs`; stable DisplayConfig device IDs + `WM_DISPLAYCHANGE` hotplug |
| **Elevated (Admin) Apps** | N/A | Windows UIPI blocks non-elevated hooks/moves on Admin windows. Sign with `uiAccess="true"` in `app.manifest` or run elevated |
| **Focus Reliability** | `app.activate()` + `win.focus()` + 65ms timer | `SetForegroundWindow` (with simulated dummy input / `AttachThreadInput` fallback when Windows foreground lock blocks activation) |
| **Dark Overlays** | Phoenix `Modal` | Borderless dark WinForms `Form` with `DWMWA_USE_IMMERSIVE_DARK_MODE` and `WS_EX_NOACTIVATE` for HUD/tab bars |

### Win32 Engineering Guardrails (Avoid Classic Windows WM Bugs)

1. **No Cross-Process `DWMWA_CLOAK` & Crash-Safe Parking**:
   - `DwmSetWindowAttribute(DWMWA_CLOAK)` returns `E_ACCESSDENIED` on foreign processes, and `SW_HIDE` sends `WM_SHOWWINDOW(FALSE)` (causing Electron/WebView2 white flashes, tray-icon side effects, and vanished taskbar windows if the WM crashes).
   - Default `HideStrategy.Offscreen` parks windows at `(-25000, -25000)` (never `-32000`, which Win32 reserves for `IsIconic`) inside the atomic `DeferWindowPos` batch. Always record parked `HWND`s in `ParkedRecovery` and unpark on `ApplicationExit`, `Console.CancelKeyPress`, `UnhandledException`, and next startup.
2. **Non-Blocking `WH_KEYBOARD_LL` & `Alt`/`Win` Menu-Bar Masking**:
   - Never execute WM actions synchronously inside `LowLevelKeyboardProc` (exceeding Windows' ~300ms `LowLevelHooksTimeout` causes silent unhooking and input stutter). Match active bindings in O(1), return `(LRESULT)1`, and post the action to the UI message loop.
   - Because default `META` is `Alt`, swallowing `Alt+<Key>` leaves the foreground app seeing a bare `Alt` tap on key-up, activating its Menu Bar (`File Edit View...`) and stealing editor focus (same for `Win` opening Start). Whenever an `Alt`- or `Win`-modified hotkey is swallowed, inject a dummy unassigned key tap (`0xE8` tagged with magic `dwExtraInfo`) before modifier release to cancel menu/Start activation. (Note: `Win+L` and `Ctrl+Alt+Del` are kernel-reserved.)
3. **`BeginDeferWindowPos` Resilience, `WS_MAXIMIZE`, `SWP_NOSENDCHANGING` & Z-Order**:
   - Call `ShowWindow(hwnd, SW_RESTORE)` if `IsZoomed(hwnd)` before tiling a maximized window.
   - Skip `IsHungAppWindow(hwnd)`. If `EndDeferWindowPos` returns `0` (e.g. mixed UIPI elevation in batch), fall back to per-window `SetWindowPos` with `SWP_ASYNCWINDOWPOS` so one elevated/hung window never blocks the layout pass.
   - Pass `SWP_NOSENDCHANGING` when shading (`META+Z`, `36px`) or sizing compact tiles so `WM_GETMINMAXINFO.ptMinTrackSize` does not prevent window roll-up.
   - Pass `SWP_NOZORDER` on geometry-only passes; when enforcing layer order, chain `hwndInsertAfter` strictly (`Physical Tiled` → `Physical Float` → `VM1..N Tiled` → `VM1..N Float` → `Pinned` → `Scratchpad Tiled` → `Scratchpad Float` → `TOPMOST` TabBars/HUD).
4. **Cross-DPI Multi-Monitor Moves**:
   - Moving an `HWND` across monitors with different DPI scales triggers `WM_DPICHANGED` mid-move, changing invisible DWM shadow thickness and window size. Detect cross-DPI monitor transitions and perform a second corrective `SetWindowPos` using the destination monitor's post-DPI `DWMWA_EXTENDED_FRAME_BOUNDS`.
5. **Strict `WinEventProc` Filtering, Close-to-Tray & UWP Resolution**:
   - Return immediately in `WinEventProc` unless `idObject == OBJID_WINDOW && idChild == CHILDID_SELF && pid != selfPid` (otherwise `OBJID_CURSOR` floods events on every mouse pixel). Guard self-triggered events during layout via `isApplyingLayout` / `ignoreEventsUntil`.
   - Use `EVENT_SYSTEM_MOVESIZEEND` (not raw `LOCATIONCHANGE`) to capture user mouse drags/resizes into `meta.FloatRect`.
   - Distinguish WM parking from app-initiated `EVENT_OBJECT_HIDE` / `EVENT_OBJECT_CLOAKED` so close-to-tray apps (Discord, Slack, Teams, Steam) detach cleanly instead of leaving dead ghost tiles, and re-attach on `EVENT_OBJECT_SHOW` / `UNCLOAKED`.
   - For `ApplicationFrameWindow` (`ApplicationFrameHost.exe`), inspect child `Windows.UI.Core.CoreWindow` PID so UWP apps expose their real `exe` (e.g. `CalculatorApp`) to rules and shortcuts.

### macOS Workarounds You Do **NOT** Need on Windows
- No `NSWindowTabGroup` (`Cmd+T`/`Cmd+W`) handle-swapping or `appUsesNativeMacOSTabs` hacks.
- No 2px visible screen-corner parking slivers.
- No 65ms delayed focus-assert timers.
- No `PHAXObserver` startup delay or macOS full-screen Space polling.

---

## 4. Core Invariants to Preserve (1-to-1 Parity with macOS)

1. **Two-Layer Storage** (`%AppData%\hlwm-win\`):
   - **Auto-saved / Auto-loaded (`user_prefs.json`)**: `META`/`ALTMETA`, `keyOverrides`, `windowKeybinds`, `windowRules`, `workspaceRules`, `rulesAutoApply`, HUD/tab-bar toggles, `gap`, `fakeNotionWM`, `commandHistory` (40 entries).
   - **Manual Session Snapshots (`session_hlwm.json` / `session_fakenotion.json`)**: Saved via `ALTMETA + F5`, restored via `META + F5..F7` (`rl`/`rv`/`rf`/`r` in `ALTMETA + /`). Never auto-restored on startup.
2. **Strict 1-to-1 Monitor-to-Workspace Ownership & Armed Empty Frames**: Physical displays and Virtual Monitors (`VM1+`) each own a unique workspace, rendered bottom-to-top without z-order intermingling. Preserve `ArmedEmptyFrame` so `split_focus` and focused empty frames capture the next spawned window.
3. **Scratchpad Parity**: Full split tree + layouts inside `sp.box`, plus independent `sp.floating` (`FLOAT-SP`) toggled via `ALTMETA + S` when Scratchpad is focused (snapshotting live positions on hide and restoring on show).
4. **Unified Rules Engine (`CTRL + META + /`)**:
   - Top infobox shows focused window's `exe` (`app`), `class`, `title`, `location`, `pid`, `hwnd` (`0x...`), `state`, `frame`, matched rules, and current `workspace`.
   - Window matchers: `class` (Win32 class), `exe` / `app` (process name; accept `bundle_id` as compatibility alias), `title` (case-insensitive substring or `/regex/i`), plus bare current-window shorthands (`class`, `exe`, `app`, `title`, `class/title`, `exe/title`).
   - Window attributes: `tag=<ws|sp>`, `floating`, `pseudotile`, `pin`, `scratchpad`, `shade`, `size`/`size-f`/`size-p`, `pos`/`pos-f`/`pos-p`, `geom` (bare captures live geometry; reactive whenever entering float/pin/WS-float/SP-float/pseudotile), `focus`, `switchtag`, `manage`, `once`, `keys_inactive=on|off|<keys>`, `keys_panel_enable=all|off|<panels|keys>` (alias `keys_enable`).
   - Workspace rules: `rule ws[=<#|sp|*>] preset=<full|half|third|middle|3col> layout=<v|h|max|grid> ratio=<10..90> floating=on|off`.
   - Commands: `rule`, `unrule` (surgical attribute removal or `clear`), `apply`, `unapply` (with pre-rule snapshots), `autoapply`, `exec_on_tag <ws|sp> <app_or_cmd>`.
5. **Modal & Input Hotkey Isolation**: Master keys (`META+F11/F12`, `ALTMETA+F11/F12`) stay active during Pause/Passthrough (`Modes.cs`), while managed/VM/window hotkeys suspend during Pause, Passthrough, or open input panels; preserve double-tap shortcuts (`META + G`, `META + F8`, `META + F9`) and interactive modal maps (Resize Mode `ALTMETA+R`, Monitor Designer `CTRL+META+F8`).
6. **Repeat Tracking**: Split `repeat_last` (`ALTMETA + .`, mutating actions only) and `repeat_nav` (`CTRL + META + .`, navigation only), displayed as `<last_nav> | <last_action>` on the HUD bottom line.

---

## 5. Recommended Incremental Build Order

Build and verify each phase with `dotnet build` + live test before starting the next:

1. **Phase 1 — Win32 Foundation, Crash Guard & Core Tiling**: Scaffold `hlwm-win.csproj` (`net10.0-windows`, WinForms, CsWin32 `NativeMethods.txt`, `app.manifest`), `ParkedRecovery.cs`, `Win32Host.cs` (PerMonitorV2 DPI, DWM border & cross-DPI compensation, `BeginDeferWindowPos` + async fallback, filtered `SetWinEventHook`, async `WH_KEYBOARD_LL` with `Alt`/`Win` mask key), `Tree.cs`, `State.cs` (including `ArmedEmptyFrame`), `LayoutEngine.cs`, `WindowManager.cs` (UWP child-PID & close-to-tray handling). Verify splitting (`u`/`o`), `vertical`/`horizontal`/`max`/`grid`, `HJKL` focus/shift, and parking across WS `1..10`.
2. **Phase 2 — Floating, Modes, Scratchpad & Workspaces**: `HerbstluftActions.cs` (floating physics, `ws.floating`, `sp.floating`, pseudotile, zoom, `ALTMETA+F` maximize, LIFO/FIFO minimize, `rotate`/`mirror`/`transpose`/`flip_ratio`/`swap_sides`/`layout_preset`/`fast_strip`/`zen`/`expose`/`close_or_*`), `Modes.cs` (Pause `META+F12`, Passthrough `ALTMETA+F12`, interactive Resize Mode `ALTMETA+R`), `Workspaces.cs` (dynamic `11+`, `move_ws_follow`, `merge_tag`, multi-display), `SharedActions.cs` (`fakeNotionWM` mode, `create_frame`, tagging `META+T/N`, shade `META+Z` with `SWP_NOSENDCHANGING`).
3. **Phase 3 — Virtual Monitors & Overlay UI**: `VirtualMonitors.cs` (1-to-1 ownership, pinning `[P]`, tag-binding `[T#]`, `dualhead`, `floatmon`, `vm_preset`, `shift_to_monitor`, cross-monitor directional focus), `MonitorDesigner.cs` (`CTRL+META+F8` draft HUD, padding, live gap), `HudOverlay.cs`, `TabBarPool.cs`, `ToastOverlay.cs`.
4. **Phase 4 — Rules Engine, Key Remapping & Interactive Panels**: `RulesEngine.cs` (Window & Workspace rules, reactive `size`/`pos`, `keys_inactive`, `keys_panel_enable`, `exec_on_tag`), `Keybindings.cs` (`kb`/`ukb`/`meta`, `repeat_last`/`repeat_nav`), `HelpPanel.cs`, `CommandPanel.cs`, `RulesPanel.cs`, `QuickMenus.cs` (`META+G`, `ALTMETA+G`, `CTRL+META+G`, `META+F8`, `META+F9`, `CTRL+ALTMETA+K`, `META+M`).
5. **Phase 5 — Persistence, Tray & Release Polish**: `UserPrefsStore.cs`, `SessionStore.cs` (`ALTMETA+F5` / `META+F5..F7`), system tray `NotifyIcon` (reload / pause / unpark-all emergency rescue / exit), `WM_DISPLAYCHANGE` monitor hotplug verification, optional `uiAccess="true"` signing script for Admin windows, and single-file `.exe` publish.
