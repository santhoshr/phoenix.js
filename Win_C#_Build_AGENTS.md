# Win_C#_Build_AGENTS.md — `phoenix-win`: a Phoenix-Compatible Windows Host for `phoenix-hlwm` (C# / .NET 10)

This document is the architecture, Win32 implementation guide, and `AGENTS.md` starter for running `phoenix-hlwm` on Windows with 1-to-1 UX, keybinding, command, and rule parity with [README.md](file:///c:/Users/santh/Developer/Github/srRepos/phoenix.js/README.md).

**Strategy: do not port the window manager.** Build `phoenix-win`, a small C# host that implements the [Phoenix JavaScript API](https://kasper.github.io/phoenix/) on Win32 and runs the **same** `.phoenix.js` bundle produced from `src/`. All WM logic stays in TypeScript and is shared by macOS and Windows.

---

## 0. Why This Approach

| Measurement (`src/`, excluding `phoenix.d.ts`) | Value |
| :--- | :--- |
| Total TypeScript | ~19,400 lines |
| Phoenix/macOS API call sites | ~400, concentrated in `layout.ts`, `events.ts`, `windows.ts`, `workspaces.ts`, `prompts.ts`, `persistence.ts` |
| Phoenix events actually used | 8 (`windowDidOpen/Close/Focus`, `appDidLaunch/Terminate/Activate`, `screensDidChange`, `spaceDidChange`) |
| Pure logic (no API calls) | `tree.ts`, `wm.ts`, `config.ts`, nearly all of `virtualMonitors.ts` / `state.ts`, most of `rules.ts` / `keybindings.ts` |

- A Phoenix-API shim is an estimated **3–5k lines of C#**, compared with rewriting ~19k lines.
- **Parity comes from sharing the code.** New features are written once in `src/` and ship on both platforms.
- Every Win32 hazard (keyboard hook timeouts, Alt-menu activation, parking, DPI, UIPI, close-to-tray apps) is solved **once, in the host**, below the API boundary.

```mermaid
flowchart TD
    TS["src/*.ts (shared WM logic)"] -->|"npm run build (esbuild IIFE ES2020)"| BUNDLE[".phoenix.js"]
    BUNDLE --> MAC["Phoenix.app (macOS)"]
    BUNDLE --> WIN["phoenix-win.exe (Windows)"]
    WIN --> V8["ClearScript V8 engine (UI thread)"]
    V8 --> API["Api/*.cs: Phoenix globals"]
    API --> BATCH["WindowOpBatcher (DeferWindowPos)"]
    API --> HOOKS["KeyboardHook + WinEvents"]
    API --> UI["ModalForm (WinForms overlays)"]
    BATCH --> W32["Win32 / DWM"]
    HOOKS --> W32
```

---

## 1. Stack & Build Workflow

- **Host runtime**: `.NET 10` LTS (`net10.0-windows`), C# 14, nullable reference types enabled, file-scoped namespaces.
- **JS engine**: [`Microsoft.ClearScript.V8`](https://github.com/microsoft/ClearScript) (+ `Microsoft.ClearScript.V8.Native.win-x64`). Full ES2020+ fidelity, the same engine family Phoenix users already target, and a **V8 inspector**: attach VS Code or Chrome DevTools to debug the TypeScript directly through source maps.
- **Win32 interop**: [`Microsoft.Windows.CsWin32`](https://github.com/microsoft/CsWin32) source generator via `NativeMethods.txt`. No hand-written P/Invoke structs.
- **UI and message loop**: **WinForms**. It provides the single-threaded Win32 message pump that `WH_KEYBOARD_LL` and `SetWinEventHook` require, `NotifyIcon` for the tray, and a native `TextBox` for input modals (caret, selection, IME, clipboard). Overlay forms use `WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST`.
- **Storage**: `System.Text.Json` (source-generated context), one file at `%APPDATA%\phoenix-win\storage.json` with atomic write-and-rename.
- **Build & verify**:
  - `npm run build` (unchanged): typecheck, bundle `src/index.ts` → `.phoenix.js`, `node --check`. For debugging, add an inline-sourcemap dev build (`--sourcemap`).
  - `dotnet build win/PhoenixWin.csproj` (always run after host edits).
  - `dotnet test win/tests/PhoenixWin.Tests` (key-name parsing, coordinate conversion, batcher, ledger).
  - Run: `phoenix-win.exe [--config <path>] [--inspect[=9229]]`. The default config is `%USERPROFILE%\.phoenix.js`, matching Phoenix. The host hot-reloads when the file changes.
  - Publish: `dotnet publish win/PhoenixWin.csproj -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true`. This needs the .NET 10 Desktop Runtime on the machine; use `--self-contained true` for a runtime-free but much larger build. Do not use trimming or NativeAOT, because WinForms + ClearScript do not support them.
- **Realistic footprint**: expect roughly 200–500ms cold start (V8 initialization dominates) and roughly 50–100 MB RAM. Measure with `debug` in `ALTMETA + /`; do not assume.
- **Style**: no decorative emojis in toasts, HUD, prompts, or docs (functional status/tag symbols only).

---

## 2. Repository Layout

The TypeScript stays where it is. The host lives in `win/`.

```text
phoenix.js/
 ├── src/                          # Shared WM logic (edit here for all WM behavior)
 │    ├── platform.ts              # NEW: isWindows(), park point, shell/open/clipboard/display-sleep/quit adapters, font/terminal defaults
 │    └── types/phoenix.d.ts       # + optional Windows host extensions (Section 4)
 ├── .phoenix.js                   # Generated bundle, loaded by both Phoenix and phoenix-win
 └── win/
      ├── PhoenixWin.csproj        # net10.0-windows, UseWindowsForms, CsWin32, ClearScript.V8
      ├── NativeMethods.txt        # CsWin32 API list
      ├── app.manifest             # PerMonitorV2 DPI awareness, optional uiAccess
      ├── src/
      │    ├── Program.cs          # DPI, single-instance mutex, crash handlers, ledger recovery, tray, message loop
      │    ├── Host/
      │    │    ├── ScriptHost.cs       # V8 engine lifecycle, load/hot-reload, inspector, JS exception -> log + toast
      │    │    ├── UiDispatcher.cs     # Single UI-thread queue; ALL JS runs here; deferred event delivery (no re-entrancy)
      │    │    ├── WindowOpBatcher.cs  # Coalesce setFrame/setTopLeft/setSize/raise per JS turn -> DeferWindowPos
      │    │    ├── ParkedLedger.cs     # Crash-safe ledger of HWNDs moved off all monitors; restore on exit/reload/crash/launch
      │    │    └── Coordinates.cs      # Cocoa (bottom-left) <-> flipped (top-left) <-> Win32 virtual screen; DWM frame compensation
      │    ├── Win32/
      │    │    ├── KeyboardHook.cs     # WH_KEYBOARD_LL, O(1) binding table, repeat flag, Alt/Win mask key, async dispatch
      │    │    ├── KeyNames.cs         # Phoenix key strings <-> VK codes (layout-aware VkKeyScanEx for punctuation)
      │    │    ├── WinEvents.cs        # Filtered SetWinEventHook -> Phoenix event names
      │    │    ├── WindowInfo.cs       # isNormal filter, cloaked state, UWP CoreWindow PID, exe/class/title
      │    │    ├── Focus.cs            # SetForegroundWindow with mask-key / AttachThreadInput fallback
      │    │    ├── Processes.cs        # App identity, launch resolution, terminate, exit watchers
      │    │    └── Displays.cs         # Monitors, work areas, stable IDs, WM_DISPLAYCHANGE / work-area changes
      │    ├── Api/                     # One thin file per Phoenix global; member names match phoenix.d.ts exactly
      │    │    ├── PhoenixApi.cs  WindowApi.cs  ScreenApi.cs  SpaceApi.cs  AppApi.cs
      │    │    └── KeyApi.cs  EventApi.cs  TimerApi.cs  StorageApi.cs  TaskApi.cs  ModalApi.cs
      │    └── UI/
      │         ├── ModalForm.cs        # Phoenix Modal: text/input, font aliasing, synchronous measurement for frame()
      │         └── TrayMenu.cs         # Reload, Pause, Unpark all (emergency rescue), Open config, Exit
      └── tests/
           ├── PhoenixWin.Tests/        # xUnit host unit tests
           └── api-smoke.js             # Conformance script exercising every Phoenix API used by src/
```

---

## 3. The Shim Contract: Phoenix API → Win32

The authority is [phoenix.d.ts](file:///c:/Users/santh/Developer/Github/srRepos/phoenix.js/src/types/phoenix.d.ts). Implement **exactly** that surface. Members `src/` never calls may throw `not supported`.

### 3.1 Coordinate Systems (must match Phoenix exactly)

`src/` relies on Phoenix's mixed conventions (see [hud.ts](file:///c:/Users/santh/Developer/Github/srRepos/phoenix.js/src/hud.ts#L139-L165) and the `unflippedY` math in [hud.ts](file:///c:/Users/santh/Developer/Github/srRepos/phoenix.js/src/hud.ts#L374-L383)):

| API | Convention | Windows implementation |
| :--- | :--- | :--- |
| `Window.frame/topLeft/setFrame/setTopLeft` | Top-left origin, relative to primary screen | Win32 virtual-screen coordinates (primary at `0,0`), adjusted for DWM invisible borders |
| `Screen.flippedFrame/flippedVisibleFrame` | Top-left origin | `MONITORINFO.rcMonitor` / `rcWork` |
| `Screen.frame/visibleFrame` | **Cocoa bottom-left** origin, relative to primary screen | `y = primaryHeight - (top + height)` |
| `Modal.origin` / `Modal.frame()` | **Cocoa bottom-left** | Convert back before positioning the form |

- Geometry is in **physical pixels** (the host runs PerMonitorV2). Window sizes therefore differ from macOS points, but `src/` only uses relative math and screen-percentage values, so this is safe.
- `Modal.origin` far outside every monitor (`OFFSCREEN_ORIGIN = -30000,-30000`) means **hide the form**. It must not move the form, and it must not create a parked-ledger entry.

### 3.2 Objects

| Phoenix | Windows semantics |
| :--- | :--- |
| `Window.hash()` / `isEqual` | `HWND` as a JS `number` (stable for the window's lifetime) |
| `Window.title()` | `GetWindowTextW` |
| `Window.isNormal()` | Manageability filter: visible root top-level window, not `WS_EX_TOOLWINDOW` / `WS_EX_NOACTIVATE`, `DWMWA_CLOAKED == 0`, not an unflagged owned popup, not a shell/desktop class, not the host process |
| `Window.isVisible / isMinimized` | `IsWindowVisible && !cloaked && !parked-offscreen` / `IsIconic` |
| `Window.minimize / unminimize` | `ShowWindow(SW_MINIMIZE / SW_RESTORE)` (no activation) |
| `Window.isFullScreen / setFullScreen` | Window covers the whole monitor rectangle / maximize toggle (`SW_MAXIMIZE` ↔ `SW_RESTORE`) |
| `Window.focus / raise` | `Focus.cs` foreground activation / batched `HWND_TOP` with `SWP_NOACTIVATE` |
| `Window.close` | `PostMessage(WM_CLOSE)` |
| `Window.screen / spaces` | `MonitorFromWindow` (null if parked off all monitors) / `[singleSpaceOf(screen)]` |
| `Window.focused / all / recent` | `GetForegroundWindow` / `EnumWindows` + filter / z-order enumeration |
| `App` identity | Keyed by PID. `name()` = exe stem (`firefox`), `bundleIdentifier()` = exe file name (`firefox.exe`). For `ApplicationFrameHost.exe`, resolve the child `Windows.UI.Core.CoreWindow` PID |
| `App.mainWindow()` | Most recent visible manageable window of the PID (only reached on macOS paths once gated, Section 4) |
| `App.activate / focus / show / hide` | Focus most recent window / restore + focus / restore / minimize all of the app's windows |
| `App.terminate({force})` | `WM_CLOSE` to all windows / `Process.Kill` |
| `App.get / all / focused` | Process lookup by name / PIDs owning manageable windows / foreground PID |
| `App.launch(name)` | Resolve in this order: running process → `App Paths` registry → `PATH` → Start Menu `.lnk` by display name → `shell:AppsFolder` (UWP AUMID) |
| `Screen.identifier / next / previous / main / all` | Stable display-device ID (not `\\.\DISPLAY1`, which reorders) / ordered by position / primary monitor first |
| `Space.*` | One synthetic, normal (non-full-screen) Space per screen; `Space.active()` = the focused screen's Space |
| `Key` (`new Key`, `Key.on/off`, `enable/disable`) | Entries in the `KeyboardHook` table; `repeated` = auto-repeat detection; `cmd` modifier = `LWin`/`RWin` |
| `Event.on/off` | See 3.3 |
| `Timer.after/every/off` | UI-thread timers (seconds → ms) |
| `Storage.get/set/remove` | JSON file (keys identical to macOS: `hlwm_user_prefs_v1`, `hlwm_saved_*`, `fakenotion_saved_*`) |
| `Task.run(path, args, cb)` | `Process.Start` without a window, capture stdout/stderr/exit code, callback on the UI thread |
| `Phoenix.log / notify / reload / set` | Debug log file + inspector console / tray balloon / hot reload / `openAtLogin` → `HKCU\...\Run` |
| `Modal` | `ModalForm`: `text`, `font`, `weight` (font size), `appearance`, `textAlignment`, `hasShadow`, `duration` (auto-close), `isInput`, `inputPlaceholder`, `textDidChange`, `textDidCommit(value, action)` (`src/` treats `'cancel'` / `'other'` as cancel and anything else, including `undefined`, as commit). `frame()` must be **measurable synchronously before `show()`**. While a prompt is open, `src/` registers `escape` / `tab` / `return` / arrow keys as temporary `Key.on` bindings ([prompts.ts](file:///c:/Users/santh/Developer/Github/srRepos/phoenix.js/src/prompts.ts#L232-L241)), so the keyboard hook must swallow those **before** the focused `TextBox` receives them |

### 3.3 Events (only the 8 used by `src/`)

| Phoenix event | Win32 source |
| :--- | :--- |
| `windowDidOpen` | `EVENT_OBJECT_SHOW` / `EVENT_OBJECT_UNCLOAKED` for a window that newly passes `isNormal` |
| `windowDidClose` | `EVENT_OBJECT_DESTROY`, plus app-initiated `EVENT_OBJECT_HIDE` / `EVENT_OBJECT_CLOAKED` (close-to-tray) when the host did not park the window itself |
| `windowDidFocus` | `EVENT_SYSTEM_FOREGROUND` |
| `appDidActivate` | Foreground PID changed |
| `appDidLaunch` | First manageable window seen for a new PID |
| `appDidTerminate` | Process exit wait (`RegisterWaitForSingleObject` on the process handle) |
| `screensDidChange` | `WM_DISPLAYCHANGE`, `WM_SETTINGCHANGE(SPI_SETWORKAREA)`, `WM_DPICHANGED` (debounced ~250ms) |
| `spaceDidChange` | Never fired in v1 (optional later: Windows virtual-desktop switches) |

---

## 4. Shared TypeScript Changes (macOS behavior must not change)

All Windows branching goes through **`src/platform.ts`**. `isWindows()` returns `Phoenix.platform === 'windows'`; the property does not exist on macOS, so macOS keeps its current paths.

**Optional host extensions** (declared optional in `phoenix.d.ts`, so the macOS build still typechecks):
- `Phoenix.platform?: 'windows'`
- `Phoenix.copy?(text: string): void` (clipboard)
- `Phoenix.sleepDisplays?(): void` (`SC_MONITORPOWER`)
- `Window.prototype.className?(): string` (Win32 class)

**Code paths to gate or redirect:**

1. **Native macOS tabs**: `appUsesNativeMacOSTabs()` in [windows.ts](file:///c:/Users/santh/Developer/Github/srRepos/phoenix.js/src/windows.ts) returns `false` on Windows. This turns off every `mainWindow()` handle swap in `layout.ts` / `windows.ts` / `events.ts`.
2. **Parking**: `parkWindow()` in [layout.ts](file:///c:/Users/santh/Developer/Github/srRepos/phoenix.js/src/layout.ts#L164-L206) currently uses a 2px screen corner. Use `platform.parkPoint(screen)`, which stays the same on macOS and returns `(-25000, -25000)` on Windows (never `-32000`, which Win32 reserves for minimized windows). The host ledger handles crash recovery.
3. **Full-screen Spaces**: Space discovery and cycling in [workspaces.ts](file:///c:/Users/santh/Developer/Github/srRepos/phoenix.js/src/workspaces.ts) become no-ops on Windows. They already degrade naturally because each screen has one Space, but skip the scans explicitly.
4. **65ms focus re-assert**: `scheduleFinalFocusAssert()` in [layout.ts](file:///c:/Users/santh/Developer/Github/srRepos/phoenix.js/src/layout.ts#L91-L113) is skipped on Windows (the host focuses synchronously).
5. **`Task.run` call sites → adapters**:

   | macOS call | `platform.ts` adapter | Windows implementation |
   | :--- | :--- | :--- |
   | `/bin/zsh -c` / `-lc` (shell prompt, `exec_on_tag`) | `runShell(cmd, cb)` | `cmd.exe /d /c` (user-configurable, e.g. `pwsh -NoProfile -Command`) |
   | `/usr/bin/open -a` / `-b` | `openApp(name, id?)` | `App.launch` |
   | `printf ... \| pbcopy` | `copyText(text)` | `Phoenix.copy` |
   | `/usr/bin/pmset displaysleepnow` | `sleepDisplays()` | `Phoenix.sleepDisplays` |
   | `killall Phoenix` / `App.get('Phoenix')` | `quitHost()` | `App.get('phoenix-win').terminate()` |
6. **Platform defaults**: `App.get('Finder')` → `explorer`. `CONFIG.TERMINAL_APPS` → `WindowsTerminal`, `wezterm-gui`, `alacritty`, `pwsh`. `CONFIG.HUD_FONT: 'Menlo'` → `Cascadia Mono` (the host also maps `Menlo` → `Cascadia Mono` → `Consolas` as a fallback). Modifier labels: `cmd` → `Win`.
7. **Rules on Windows**: `class` keeps meaning app name (exe stem) and `bundle_id` matches the exe file name, so existing rule syntax works unchanged. Add a Windows-only `winclass=<Win32 class>` matcher backed by `win.className?.()`. The Rules panel infobox shows `class`, `bundle_id` (exe), `winclass`, `pid`, and `hash` (`HWND`).
8. **App-discovery heuristics**: `isLikelyGuiApp()` filtering in `events.ts` / `workspaces.ts` defers to the host's `isNormal()` on Windows.

---

## 5. Win32 Engineering Guardrails (host side)

1. **JS threading and re-entrancy**: All JS runs on the UI thread through `UiDispatcher`. Hook procedures never touch V8; they only post work. Win32 events raised while JS is running (for example, `focus()` triggering `EVENT_SYSTEM_FOREGROUND`) are **queued and delivered after the current JS turn**, never re-entered. JS exceptions are caught at the dispatcher, logged, and shown as a toast; they never crash the host.
2. **Batched window operations**: `setFrame` / `setTopLeft` / `setSize` / `raise` calls within one JS turn go into a queue. When the turn ends, `WindowOpBatcher` flushes them in one `BeginDeferWindowPos` → `DeferWindowPos` → `EndDeferWindowPos` pass. Reading geometry (`frame()`, `topLeft()`, `size()`, `screen()`) on a window with a pending operation **flushes first**, so reads always reflect reality.
   - If `IsZoomed`, call `SW_RESTORE` before tiling. Skip windows where `IsHungAppWindow` is true.
   - If `EndDeferWindowPos` fails (for example, an elevated window in the batch), retry each window with `SetWindowPos(..., SWP_ASYNCWINDOWPOS)`.
   - Use `SWP_NOZORDER | SWP_NOACTIVATE` for geometry-only operations. `raise()` chains `hwndInsertAfter` in call order, preserving the bottom-to-top layering already done by `applyLayout`.
   - Add `SWP_NOSENDCHANGING` when the target height is at or below `CONFIG.SHADE_HEIGHT`, so app minimum sizes don't block shading.
   - Compensate DWM invisible borders: target rect + (`GetWindowRect` − `DWMWA_EXTENDED_FRAME_BOUNDS`), recomputed per DPI.
3. **Crash-safe parking**: Every `setTopLeft`/`setFrame` whose result lies outside all monitors is recorded in `ParkedLedger` (persisted). On `ApplicationExit`, `AppDomain.UnhandledException`, hot reload, tray "Unpark all", and on the next launch, every ledger entry is moved back to the center of the primary work area. Do not use `DWMWA_CLOAK` (Windows denies it on other processes' windows) or `SW_HIDE` (it causes Electron/WebView2 white flashes and can leave windows invisible if the host crashes).
4. **Non-blocking keyboard hook and Alt/Win masking**:
   - `LowLevelKeyboardProc` does an O(1) lookup on `(vk, modifier mask)`, returns `1` to swallow a match, and posts the callback. Never run JS inside the hook: Windows' `LowLevelHooksTimeout` (~300ms+) silently removes slow hooks.
   - The default `META` is `Alt`. After swallowing an `Alt`- or `Win`-modified key, inject a dummy `VK 0xE8` press/release (tagged via `dwExtraInfo` so the hook ignores its own injection) before the modifier is released. This stops the foreground app's menu bar or the Start menu from activating.
   - Track modifier state from hook events, not from `GetAsyncKeyState`. Ignore all injected input except your own tags. `Win+L` and `Ctrl+Alt+Del` are reserved by the OS.
   - Disabled keys (`Key.disable`) pass through untouched. This is how pause, passthrough, `keys_inactive`, and input-panel isolation already work in [modes.ts](file:///c:/Users/santh/Developer/Github/srRepos/phoenix.js/src/modes.ts#L62-L102).
5. **WinEvent filtering**: Handle events only when `idObject == OBJID_WINDOW && idChild == CHILDID_SELF` and the PID is not the host's own; otherwise mouse-cursor events flood the hook. Distinguish host parking from app-initiated hide/cloak (close-to-tray apps such as Discord, Slack, Teams, Steam). Use `EVENT_SYSTEM_MOVESIZEEND` for user drags; do not use raw `LOCATIONCHANGE`.
6. **Focus reliability**: Before calling `SetForegroundWindow`, inject the same mask key to satisfy the foreground-lock rules, falling back to `AttachThreadInput`. Restore the window first if it is minimized.
7. **DPI and multi-monitor**: PerMonitorV2 is set in `app.manifest` (and `SetProcessDpiAwarenessContext` as a backup). When a move crosses monitors with different DPI, the batcher performs a corrective second `SetWindowPos` after `WM_DPICHANGED` re-scales the window.
8. **Elevation (UIPI)**: A non-elevated host cannot move or receive keys for elevated windows. Options: run the host elevated, or use `uiAccess="true"`, which requires a **code-signed** `.exe` **installed under `Program Files`**. Until then, `isNormal()` excludes elevated windows so they never become dead tiles.
9. **Hot reload**: Watching the config file triggers: restore parked windows from the ledger → clear all `Key`/`Event`/`Timer`/`Modal` handles → dispose the engine → create a new engine → run the bundle. Startup sync in `src/` then re-adopts windows.

---

## 6. Invariants

1. **The host contains no WM logic.** Anything a user would describe as "behavior" lives in `src/`. The host only implements Phoenix API semantics. If a fix seems to need WM knowledge in C#, add a small, generic API extension instead.
2. **One bundle, two platforms.** `npm run build` produces a single `.phoenix.js`. Windows branches go only through `src/platform.ts`. macOS behavior and `./build.sh` output must stay unchanged by Windows work (verify on macOS after every Phase 0 change).
3. **Storage parity.** The same `Storage` keys and payload shapes are used on both platforms (auto-saved prefs vs. manual per-mode snapshots). Session restore on Windows matches windows by `bundleIdentifier()` (exe) + title, as macOS does.
4. **API conformance first.** Every shim member used by `src/` is covered by `win/tests/api-smoke.js` before features that depend on it are debugged.

---

## 7. Incremental Build Order

Build and verify each phase (`npm run build`, `dotnet build`, `dotnet test`, live test) before starting the next.

1. **Phase 0 — TypeScript preparation (macOS-safe)**: add `src/platform.ts` and the optional extensions in `phoenix.d.ts`; apply the gates from Section 4. Verify `./build.sh` succeeds and macOS behavior is unchanged.
2. **Phase 1 — Host skeleton**: `PhoenixWin.csproj`, `Program.cs`, `ScriptHost` (with `--inspect`), `UiDispatcher`, `PhoenixApi`, `TimerApi`, `StorageApi`, `KeyApi` + `KeyboardHook` + `KeyNames`, and non-input `ModalForm`. **Done when** the bundle loads, the `herbstluftwm loaded` toast appears, the HUD renders in the correct corner, and `META + /` opens the help overlay.
3. **Phase 2 — Windows, screens and tiling**: `WindowInfo`, `Displays`, `Coordinates`, `WindowApi` / `ScreenApi` / `SpaceApi` / `AppApi` (identity and focus), `WindowOpBatcher`, `ParkedLedger`, `WinEvents` / `EventApi`. **Done when** `u`/`o` splits, `META + Space` layouts, `HJKL` focus/shift, WS `1..10` switching with parking, floating, Scratchpad and tab bars work on one monitor, and killing the host restores every parked window.
4. **Phase 3 — Input panels, tasks and apps**: input `ModalForm` (`textDidChange`, `textDidCommit`, hook-level `escape`/`tab`/`return`/arrow prompt keys, double-tap keys), `TaskApi`, `App.launch` / `terminate`, `platform.ts` adapters. **Done when** the Command, Rules and Help panels, `META + G`, `META + M`, `exec_on_tag`, `kb`/`meta`, rules with `autoapply`, and session save/restore (`ALTMETA + F5`, `META + F5..F7`) work.
5. **Phase 4 — Multi-monitor and real-world apps**: multiple displays, mixed DPI, hotplug (`screensDidChange`), VMs + Monitor Layout Designer, cross-monitor focus, close-to-tray apps, UWP apps, maximized/hung windows, elevated-window handling.
6. **Phase 5 — Packaging**: tray menu, `openAtLogin`, single-file publish, optional signed `uiAccess` build, `api-smoke.js` in CI, and a Windows section in `README.md`.

---

## 8. Host Language Decision: C# (Rust Considered)

| Concern | C# / .NET 10 | Rust |
| :--- | :--- | :--- |
| Embedding JS | ClearScript V8: mature, Microsoft-maintained, built-in inspector | `rquickjs` (QuickJS: small, slower, weak debugging) or `deno_core`/`rusty_v8` (V8: heavy builds, lower-level API) |
| Overlays and input modals | WinForms: native `TextBox` (IME, selection, clipboard), simple owner-drawn forms | Raw Win32 + DirectWrite/GDI, or a GUI crate: much more hand-built UI code |
| Win32 bindings | CsWin32 (generated, ergonomic) | `windows` crate (official, excellent) |
| Footprint | Needs the .NET runtime; ~50–100 MB RAM | Single ~5–15 MB `.exe`, ~15–40 MB RAM, no runtime |
| Iteration speed | Fast incremental builds | Slower compiles, more ceremony for COM/callbacks |
| Precedent | Many Windows tools | Rust tiling WMs exist (komorebi, GlazeWM) |

**Decision: C#.** With this approach the host is mostly glue code plus UI, and the hard WM logic is already in TypeScript. C#'s advantages (ClearScript debugging, WinForms text input, fast iteration) matter more than Rust's smaller footprint here. The shim contract in Section 3 does not depend on the host language, so the host could be rewritten in Rust later without touching `src/` if footprint or a no-runtime build becomes important.
