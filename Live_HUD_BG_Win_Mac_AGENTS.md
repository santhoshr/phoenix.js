# Live_HUD_BG_Win_Mac_AGENTS.md — Native `herbstluftwm` Live HUD Background & Top Bar for Windows (`phoenix-win`) and macOS (`phoenix-hlwm-bg`)

This document is the architecture, OS windowing guide, and `AGENTS.md` starter for bringing the pixel-exact `herbstluftwm` desktop background (hollow frame hairlines on `#5A8E3A`) and slim `18px` `panel.sh` top bar — already implemented on Linux Wayland in [desktop_bg.rs](linux/src/ui/desktop_bg.rs) — to **Windows** (`phoenix-win`) and **macOS** (`Phoenix.app`).

**Strategy: one snapshot contract, zero WM policy in native code.** All split-tree math, gap/padding geometry, workspace occupancy, and active-title tracking stay in [src/hud.ts](src/hud.ts) (`publishLiveHudSnapshot`). Windows renders in-process inside `phoenix-win` (C# / .NET 10 WinForms + Win32); macOS renders via a tiny standalone Swift/AppKit helper daemon (`mac/phoenix-hlwm-bg`) that sits just above the desktop wallpaper without requiring a fork of upstream `Phoenix.app`.

> **Visual reference:** [linux/src/ui/desktop_bg.rs](linux/src/ui/desktop_bg.rs) and [herbstluftwm/src/framedecoration.cpp](herbstluftwm/src/framedecoration.cpp) / [herbstluftwm/share/panel.sh](herbstluftwm/share/panel.sh) are the source of truth for colors, border widths, visibility rules, and top-bar layout.

---

## 0. Why Native Desktop-Level Surfaces + Shared `LiveHudSnapshot`

Both Windows and macOS expose native window z-levels that sit **behind** all normal application windows (above the desktop wallpaper) while remaining click-through and non-activating. Rendering directly with OS-native 2D APIs (GDI+ / CoreGraphics) avoids browser/Electron overhead, survives multi-monitor fractional DPI, and shares the exact same `LiveHudSnapshot` JSON schema across all three OSes.

| Capability | Linux (`phoenix-river`, reference) | Windows (`phoenix-win`) | macOS (`phoenix-hlwm-bg`) |
| :--- | :--- | :--- | :--- |
| Host integration | In-process Rust (`desktop_bg.rs`) | In-process C# (`win/src/UI/DesktopBg*.cs`) | Standalone Swift daemon (`mac/phoenix-hlwm-bg`) |
| Transport from JS | In-memory `Phoenix.publishHud(payload)` + `$XDG_RUNTIME_DIR` mirror | In-memory `Phoenix.publishHud(payload)` + `%TEMP%` mirror | Stock `Phoenix.app`: debounced `Storage` watch (`kqueue`); optional Unix socket if using custom Phoenix build |
| Background layer | `zwlr_layer_shell_v1` (`Layer::Background`) | Borderless `DesktopBgForm` pinned to `HWND_BOTTOM` (`WS_EX_NOACTIVATE \| WS_EX_TOOLWINDOW \| WS_EX_TRANSPARENT`) | Borderless `NSWindow` at `kCGDesktopWindowLevel + 1` (`ignoresMouseEvents = true`) |
| Top bar layer | `zwlr_layer_shell_v1` (`Layer::Top`, `18px`) | Separate `18px` `TopBarForm` (`TopMost`, click-through) + optional `SHAppBarMessage` reserve | Optional `18pt` `NSWindow` at `.statusWindow` level (default off when macOS menu bar is visible; enabled with auto-hidden menu bar) |
| Redraw decoupling | `frames_render_key()` vs `bar_render_key()` | `DesktopBgForm` invalidates only on `FramesRenderKey` change; `TopBarForm` on `BarRenderKey` / minute tick | Separate `BackgroundWindow` and `TopBarWindow` with identical split render keys |
| Tab bar theme (`META+B`) | `hlwm-tab-active` / `hlwm-tab-normal` in `modal.rs` | Same presets in `win/src/UI/ModalForm.cs` | Stock `Phoenix.app` keeps native `'dark'` HUD modal |
| Idle CPU / RAM | `0%` CPU, ~2 MB RAM (at 1080p) | `0%` CPU, ~4–8 MB RAM (GDI+ hardware-blitted) | `0%` CPU, ~8–15 MB RAM (`CGContext` / Retina backing store) |

```mermaid
flowchart TD
    TS["src/hud.ts: publishLiveHudSnapshot()"] -->|"desktopBg === false -> null"| OFF["Zero work / surfaces hidden"]
    TS -->|"Linux: Phoenix.publishHud()"| LIN["phoenix-river (Layer::Background + Layer::Top)"]
    TS -->|"Windows: Phoenix.publishHud()"| WIN["PhoenixService.PublishHud()"]
    WIN --> WBG["DesktopBgForm (HWND_BOTTOM, #5A8E3A + hollow rims)"]
    WIN --> WBAR["TopBarForm (18px TopMost, panel.sh bar)"]
    WIN -.->|"optional atomic mirror"| WTMP["%TEMP%/phoenix-win-hud.json (Rainmeter / Zebar)"]
    TS -->|"macOS: Storage / socket"| MAC["phoenix-hlwm-bg (Swift AppKit daemon)"]
    MAC --> MBG["NSWindow (kCGDesktopWindowLevel + 1, #5A8E3A + hollow rims)"]
    MAC --> MBAR["NSWindow (optional 18pt panel.sh bar)"]
```

---

## 1. Shared Visual Spec & Snapshot Contract (Single Source of Truth)

Every platform implementation must match the exact `herbstluftwm` specification implemented in [desktop_bg.rs](linux/src/ui/desktop_bg.rs):

### 1.1 `LiveHudSnapshot` JSON Schema

Produced by `publishLiveHudSnapshot()` in [src/hud.ts](src/hud.ts):

```json
{
  "screen": "<screen-identifier>",
  "activeWsIndex": 0,
  "activeWsName": "1",
  "activeTitle": "kitty",
  "gap": 12,
  "pad": { "top": 40, "right": 0, "bottom": 0, "left": 0 },
  "floating": false,
  "paused": false,
  "workspaces": [
    { "index": 0, "name": "1", "count": 2, "active": true, "visible": false }
  ],
  "frames": [
    { "id": "F0", "x": 0.0, "y": 0.02, "w": 0.5, "h": 0.98, "active": true, "layout": "vertical", "count": 1, "title": "kitty" }
  ],
  "status": "focus | split"
}
```

- Coordinates `x, y, w, h` in `frames` are **normalized `0..1` fractions** of the monitor's top-left `flippedVisibleFrame()`.
- Sending `null` (when `STATE.desktopBg` is toggled off via `desktop_bg off`) must immediately hide/close both the background and top-bar surfaces and stop the clock timer.

### 1.2 Split Render Keys (Performance Requirement)

Never repaint the full-screen background when only the window title, workspace tags, or clock minute changes:

- **`frames_render_key`**: `gap` + each frame's `(id, x, y, w, h, active, count)`. Drives **only** the full-screen background surface.
- **`bar_render_key`**: `activeTitle`, `floating`, `paused`, each workspace's `(index, active, visible, count)`, plus `clock_minute_bucket` (`unix_secs / 60`). Drives **only** the `18px` top-bar surface.

### 1.3 Exact `herbstluftwm` Palette & Geometry

| Element | Rule / Color | Notes |
| :--- | :--- | :--- |
| Desktop root background | `#5A8E3A` (opaque) | `xsetroot -solid '#5A8E3A'` |
| Frame visibility (`focused_if_multiple`) | `show = frame.count > 0 \|\| (frame.active && frames.length > 1)` | Single empty root frame shows clean `#5A8E3A` with no box |
| Frame expansion (`frame_pad`) | `gap > 0 ? clamp(gap * 0.5, 1, 6) : 0` (logical px) | Clamped to monitor bounds `[0, W] x [0, H]` |
| Outer frame hairline (`frame_border_width = 1`) | Active `#222222cc`, Unfocused `#101010cc` | `1px` logical (min `1px` physical) |
| Inner hollow rim (`frame_transparent_width = 5`) | Active `#345F0Caa`, Unfocused `#565656aa` | `5px` logical inset inside outer hairline on **both** active and unfocused frames |
| Top bar height & background | `18px` logical, `#101010` | `panel.sh` slim bar |
| Tag pill `#` (active) | `bg = #345F0C`, `fg = #ffffff` | Active workspace on this monitor |
| Tag pill `+` (visible on another monitor/VM) | `bg = #9CA668`, `fg = #141414` | `w.visible === true` |
| Tag `:` (occupied) / `.` (empty) | `bg = none`, `fg = #ffffff` / `#ababab` | `w.count > 0` vs `0` |
| Separators (`\|`) | `#345F0C` | After tags and on both sides of the clock |
| Active title | `#efefef`, max 64 chars (`~` suffix) | Monospace `11.5pt` |
| Clock (`panel.sh` format) | `\| ` (`#345F0C`) + `HH:MM` (`#efefef`) + `, YYYY-MM-` (`#909090`) + `DD` (`#efefef`) + ` \|` (`#345F0C`) | Right-aligned, 1-minute bucket |
| Optional `META+B` tab bars | Active: bg `#2B4F0Add`, border `1px #6C8257dd`, fg `#ffffff`; Normal: bg `#1F1F1Fdd`, border `1px #606060dd`, fg `#898989` | Sharp `0px` corners |

---

## 2. Windows Approach (`phoenix-win` — C# / .NET 10 WinForms + Win32)

### 2.1 Stack & Repository Layout

Everything runs **in-process** inside `phoenix-win` on the existing WinForms UI thread (`UiDispatcher`), reusing `Displays`, `Coordinates`, and CsWin32. No new NuGet packages are required.

```text
win/
 ├── NativeMethods.txt                # + SHAppBarMessage (optional if reserving top bar space)
 └── src/
      ├── Api/
      │    └── PhoenixApi.cs          # + PublishHud(string? json) -> DesktopBgService
      ├── Host/
      │    └── ScriptHost.cs          # + Phoenix.publishHud(payload) in phoenix-bootstrap.js
      └── UI/
           ├── DesktopBgService.cs    # Manages per-monitor DesktopBgForm + TopBarForm, minute timer, %TEMP% mirror
           ├── DesktopBgForm.cs       # Full-monitor click-through HWND_BOTTOM canvas (#5A8E3A + hollow rims)
           ├── TopBarForm.cs          # 18px logical top bar (panel.sh tags, title, clock)
           └── ModalForm.cs           # + "hlwm-tab-active" / "hlwm-tab-normal" appearance presets
```

### 2.2 Desktop Background Z-Order (`HWND_BOTTOM` vs `WorkerW`)

On Windows, there are two ways to place a window behind all application windows:

1. **Recommended (Primary): `HWND_BOTTOM` Pinning (`DesktopBgForm`)**:
   - Create a borderless WinForms `Form` covering the monitor's `WorkingArea` (or full `Bounds`) with:
     - `CreateParams.ExStyle |= WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT` (cannot steal focus, hidden from Alt+Tab and taskbar, completely click-through).
     - `ShowWithoutActivation => true`.
     - Override `WndProc`:
       - `WM_NCHITTEST`: return `HTTRANSPARENT` (`-1`) so mouse clicks and hover pass directly through to the desktop / icons.
       - `WM_MOUSEACTIVATE`: return `MA_NOACTIVATE` (`3`).
       - `WM_WINDOWPOSCHANGING`: force `wp.hwndInsertAfter = HWND_BOTTOM` and clear `SWP_NOZORDER` whenever `wp.flags` would otherwise raise the window.
     - Disable Windows 11 rounded corners via `DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND)` and exclude from Aero Peek / Win+D minimize if desired (`DWMWA_EXCLUDED_FROM_PEEK = 1`).
   - **Why this beats `WorkerW`**: Windows 11 24H2 changed the internal `Progman` / `SHELLDLL_DefView` / `WorkerW` hierarchy (`0x052C` spawn message breaks on some 24H2 builds and multi-monitor wallpaper slideshows). `HWND_BOTTOM` pinning works identically on Windows 10, Windows 11 23H2, and Windows 11 24H2+ without touching Explorer internals.
   - **Tradeoff**: `HWND_BOTTOM` sits *above* desktop icons (though click-through); for tiling WM users who keep `#5A8E3A` as a clean backdrop, this is ideal. (An opt-in `--workerw` flag can still be added later if desktop icons must appear on top of `#5A8E3A`.)

2. **Top Bar (`TopBarForm`)**:
   - Separate `18px` (DPI-scaled) borderless `Form` anchored at `(monitor.Left, monitor.Top, monitor.Width, barPx)` with `TopMost = true`, `WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT`, `DWMWA_WINDOW_CORNER_PREFERENCE = DWMWCP_DONOTROUND`.
   - **Work-area reservation**: Either let the user's `physicalPad.top` (default `>= 18` or MLD preset `40`) clear the bar, **or** register an AppBar via `SHAppBarMessage(ABM_NEW / ABM_SETPOS)` so `Screen.flippedVisibleFrame()` automatically excludes the `18px` strip (matching Wayland `zwlr_layer_surface_v1.set_exclusive_zone`). Always call `ABM_REMOVE` on `desktop_bg off` and process exit/crash (`AppDomain.CurrentDomain.ProcessExit`).

### 2.3 Rendering & DPI Scaling (Windows)

- `phoenix-win` already runs `PerMonitorV2` DPI-aware (`app.manifest`). Compute `scale = form.DeviceDpi / 96.0f` per monitor.
- **`DesktopBgForm.OnPaint`**:
  - `DoubleBuffered = true`, `ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.Opaque`.
  - Clear with `#5A8E3A` (`Graphics.Clear`), then draw hollow rectangles using 4 edge `FillRectangle` calls per rim (faster and sharper than `DrawRectangle` pen alignment, identical to `blend_hollow_rect` in [desktop_bg.rs](linux/src/ui/desktop_bg.rs#L217-L258)).
  - Only call `Invalidate()` when `FramesRenderKey` changes or on `SystemEvents.DisplaySettingsChanged`.
- **`TopBarForm.OnPaint`**:
  - `Graphics.Clear(#101010)` + `TextRenderer.DrawText` (GDI ClearType, crisp at 100%/125%/150%/200% scaling) with `Cascadia Mono` / `Consolas`.
  - Run a single `WinFormsTimer` ticking every `15_000ms` (or aligned to the next minute boundary) that checks `DateTime.Now.Minute` and invalidates `TopBarForm` **only** when the minute rolls over.
- **Optional `%TEMP%\phoenix-win-hud.json` mirror**:
  - Atomic write (`File.WriteAllText(tmp)` + `File.Move(tmp, path, overwrite: true)`) on snapshot change so Rainmeter / Zebar users can also consume the live state if they prefer.

### 2.4 Windows Guardrails

1. **Never steal focus**: `DesktopBgForm` and `TopBarForm` must use `ShowWindow(hwnd, SW_SHOWNOACTIVATE)` on initial show and `SWP_NOACTIVATE` on every `SetWindowPos`.
2. **Exclude own HWNDs from tiling**: `WindowInfo` / `DesktopApi.GetAllWindows()` already skips `WS_EX_TOOLWINDOW` and own-PID windows; verify `DesktopBgForm` and `TopBarForm` HWNDs are never reported to JS `Window.all()`.
3. **Win+D ("Show Desktop")**: Windows minimizes normal top-level windows on Win+D. Because `DesktopBgForm` has `WS_EX_TOOLWINDOW` and sits at `HWND_BOTTOM`, it stays visible; if `TopBarForm` gets hidden by Win+D, re-assert `SW_SHOWNOACTIVATE` on `EVENT_SYSTEM_FOREGROUND` when `Shell_TrayWnd` / `Progman` activates.
4. **Hot-reload & exit cleanup**: On `Phoenix.reload()`, keep existing `DesktopBgForm` / `TopBarForm` instances alive and simply update them on the next `PublishHud` call (zero flicker). On `Phoenix.quit()` or `desktop_bg off`, hide/dispose and unregister any AppBar.

---

## 3. macOS Approach (`phoenix-hlwm-bg` — Standalone Swift AppKit Helper)

### 3.1 Why a Companion Swift Daemon (Not a `Phoenix.app` Fork)

Upstream macOS `Phoenix.app` is a prebuilt Objective-C app bundle whose `Modal` API only supports floating HUD panels (`NSFloatingWindowLevel`) and does not expose desktop-level windows (`kCGDesktopWindowLevel`) or custom `Phoenix.publishHud` IPC. A tiny **~350–500 line Swift AppKit binary** (`mac/phoenix-hlwm-bg`) using only system frameworks (`AppKit`, `CoreGraphics`, `Foundation`) gives:

- Zero third-party dependencies, ~2s compile via `swiftc -O` (no Xcode project required, just `Command Line Tools`).
- True `kCGDesktopWindowLevel + 1` layering (above the macOS wallpaper, **below** desktop icons and all app windows).
- Automatic Retina 2x rendering via `CALayer` / `NSView` (`backingScaleFactor`).
- Works with **stock** `Phoenix.app` out of the box.

### 3.2 Repository Layout

```text
mac/
 ├── build.sh                         # swiftc -O -framework AppKit -framework CoreGraphics -> build/phoenix-hlwm-bg
 └── phoenix-hlwm-bg/
      ├── main.swift                  # NSApplication (.accessory policy), single-instance lockfile, SIGTERM/parent-watch
      ├── HudModel.swift              # Codable LiveHudSnapshot + framesRenderKey / barRenderKey
      ├── HudTransport.swift          # DispatchSource kqueue watcher (storage.json) + optional Unix socket listener
      ├── DesktopBgWindow.swift       # Per-NSScreen borderless NSWindow at kCGDesktopWindowLevel + 1 + NSView draw()
      └── TopBarWindow.swift          # Optional 18pt panel.sh NSWindow (.statusWindow level, --no-bar default on macOS)
```

### 3.3 Transport: Stock `Phoenix.app` vs Custom Socket

Because stock `Phoenix.app`'s JavaScriptCore runtime does not expose raw filesystem writes or sockets (only `Storage`, `Task.run`, `Modal`, `Timer`), support a clean two-tier transport in `HudTransport.swift`:

1. **Tier 1 (Works out-of-the-box with stock `Phoenix.app`): `kqueue` Watch on `Storage`**
   - When `STATE.desktopBg` is `true` and `Phoenix.publishHud` is `undefined` (stock macOS `Phoenix.app`), `publishLiveHudSnapshot()` in `src/hud.ts` writes to `Storage.set('hlwm_hud_live_v1', payload)` **debounced (~30ms)** and guarded by `lastLiveHudJson` (zero writes when unchanged or when `desktopBg` is `false`).
   - `phoenix-hlwm-bg` watches `~/Library/Application Support/Phoenix/` (the **parent directory**, because `Phoenix.app` writes `storage.json` atomically via rename) using `DispatchSource.makeFileSystemObjectSource(fileDescriptor:eventMask:.write, queue:.main)`.
   - On change, it reads `hlwm_hud_live_v1` from `storage.json`, decodes `LiveHudSnapshot`, and diffs `framesRenderKey` / `barRenderKey`.
   - **Performance**: `storage.json` is ~10–30 KB; decoding on macOS SSD/APFS takes `<0.3ms` and only triggers when `desktopBg` is explicitly enabled.

2. **Tier 2 (Optional zero-disk-churn path): Local Unix Domain Socket**
   - `phoenix-hlwm-bg` also listens on `/tmp/phoenix-hlwm-hud.sock` (newline-delimited JSON).
   - If the user ever runs a lightly patched `Phoenix.app` with `Phoenix.publishHud` (15 lines of Objective-C writing to the socket), `src/hud.ts` automatically prefers `Phoenix.publishHud(payload)` with zero `storage.json` touches.

### 3.4 macOS Window Levels, Spaces & Lifecycle

- **App activation policy**: `NSApp.setActivationPolicy(.accessory)` — no Dock icon, no macOS menu bar takeover, never appears in `Cmd+Tab`.
- **Background window (`DesktopBgWindow`)** — one per `NSScreen`:
  - `styleMask = [.borderless]`
  - `level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)) + 1)` — sits directly above the wallpaper and **below** Finder desktop icons and all application windows.
  - `collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenNone]` — stays pinned across all macOS Spaces, never flies off during Mission Control, and never interferes with native macOS full-screen Spaces.
  - `ignoresMouseEvents = true`, `isOpaque = true`, `hasShadow = false`, `backgroundColor = NSColor(hex: 0x5A8E3A)`.
  - `canBecomeKey => false`, `canBecomeMain => false`.
  - Coordinate conversion: `NSScreen.frame` uses bottom-left Cocoa coordinates, while `LiveHudSnapshot.frames` uses top-left normalized `[0..1]` fractions of `visibleFrame` (`flippedVisibleFrame()`). Convert each frame rect inside `NSView` (`isFlipped => true`) directly against `screen.visibleFrame` (relative to `screen.frame`) so coordinates match `src/hud.ts` to the exact point, even with the macOS menu bar and Dock present!
- **Top bar window (`TopBarWindow`)**:
  - macOS always has a native menu bar unless the user enables "Automatically hide and show the menu bar".
  - Default on macOS: `--no-bar` (background frames only, no clash with the macOS menu bar).
  - With `--bar` (for auto-hidden menu bar setups): `18pt` borderless `NSWindow` at `.statusWindow` level, anchored to `screen.frame.maxY - 18`, `ignoresMouseEvents = true`, `collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]`.
- **Display & sleep notifications**:
  - Subscribe to `NSApplication.didChangeScreenParametersNotification` to rebuild/resize per-screen `DesktopBgWindow`s on monitor plug/unplug, Dock resize, or resolution scaling change.
- **Process lifecycle**:
  - Started automatically from `src/hud.ts` / `desktop_bg on` (on macOS) via `Task.run` if `/tmp/phoenix-hlwm-bg.pid` is not alive; killed cleanly on `desktop_bg off`.
  - `phoenix-hlwm-bg` also polls `NSRunningApplication.runningApplications(withBundleIdentifier: "org.khirviko.Phoenix")` every 5s (or watches `NSWorkspace.didTerminateApplicationNotification`) and exits automatically if `Phoenix.app` quits.

---

## 4. Shared TypeScript Additions (`src/`)

The shared TypeScript changes are intentionally tiny (~30 lines):

1. **[src/hud.ts](src/hud.ts)** (`publishLiveHudSnapshot`):
   - Keep `Phoenix.publishHud(payload)` as the primary path (used by both Linux `phoenix-river` and Windows `phoenix-win`).
   - Add a macOS fallback branch (`!isNonMac() && typeof Phoenix.publishHud !== 'function'`): when `STATE.desktopBg` is `true`, debounce (~30ms) `Storage.set('hlwm_hud_live_v1', payload)` (and `Storage.remove('hlwm_hud_live_v1')` when `desktopBg` is toggled off).
   - Enable `bar.appearance = isActive ? 'hlwm-tab-active' : 'hlwm-tab-normal'` for `isNonMac()` (both Linux and Windows) once `ModalForm.cs` supports the two presets.
2. **[src/userPrefs.ts](src/userPrefs.ts)**:
   - Keep `desktopBg` default `true` on Linux; default `false` on Windows/macOS until the user runs `desktop_bg on` (or enable `true` on Windows once `DesktopBgForm` ships).
3. **[src/herbstluftwm.ts](src/herbstluftwm.ts)** (`hlwmDesktopBgCommand`):
   - On macOS, `desktop_bg on` can optionally spawn `mac/build/phoenix-hlwm-bg` if installed (e.g. `~/.local/bin/phoenix-hlwm-bg`), and `desktop_bg off` clears the `Storage` key so the daemon hides immediately.

---

## 5. Engineering Guardrails & Failure Modes

1. **Zero cost when `desktop_bg off`**:
   - When `STATE.desktopBg` is `false`, `publishLiveHudSnapshot()` returns immediately before computing frame rects or serializing JSON. No timers, no `Storage` writes, no GDI+/CGContext repaints.
2. **Split redraws are mandatory**:
   - At 4K (3840x2160), a full-screen 32-bit surface is ~33 MB. Keying the background strictly on `frames_render_key()` means typing in a terminal (rapid title updates) or clock minute ticks only repaint the tiny `18px` top bar (~0.25 MB at 4K).
3. **Never let the background surface enter the WM window list**:
   - Windows: `DesktopBgForm` and `TopBarForm` carry `WS_EX_TOOLWINDOW` and belong to `phoenix-win`'s own PID, so `DesktopApi` filters them out automatically.
   - macOS: `phoenix-hlwm-bg` runs with `.accessory` policy and `NSWindow.Level` at `kCGDesktopWindowLevel + 1`; verify `Window.isNormal()` in `Phoenix.app` returns `false` (borderless desktop-level windows are not standard AX windows) and add `'phoenix-hlwm-bg'` to `isLikelyGuiApp()` / non-manageable exclusions in [src/windows.ts](src/windows.ts) as a belt-and-suspenders guard.
4. **Multi-monitor matching**:
   - Match `payload.screen` against each platform's `Screen.identifier()` (`\\.\DISPLAY1` on Windows, `NSScreen` UUID / `CGDirectDisplayID` string on macOS). If a single monitor is active, fall back cleanly to the primary display.
5. **Visual parity check**:
   - Verify all 5 details from `herbstluftwm` on both OSes: `#5A8E3A` backdrop, `1px` outer + `5px` inner hollow rim on **both** active (`#222222cc` / `#345F0Caa`) and unfocused (`#101010cc` / `#565656aa`) frames, `focused_if_multiple` visibility, `18px` `panel.sh` top bar (`#`, `+`, `:`, `.`, green `#345F0C` separators, `HH:MM, YYYY-MM-DD`), and sharp-cornered `META+B` tab bars (Windows).

---

## 6. Invariants

1. **Zero WM policy in C# or Swift.** Neither `DesktopBgService.cs` nor `phoenix-hlwm-bg` computes split trees, layout algorithms, or workspace membership. They are pure renderers of `LiveHudSnapshot`.
2. **One `.phoenix.js` bundle across all three OSes.** `npm run build` continues to emit a single `.phoenix.js` with no OS-specific build variants.
3. **Stock `Phoenix.app` compatibility on macOS.** The macOS helper works without patching or resigning `Phoenix.app`.
4. **Clean teardown.** Toggling `desktop_bg off` or exiting the host immediately removes all desktop/bar surfaces and releases any Windows AppBar reservation.

---

## 7. Incremental Build Order

### Windows (`win/`)
1. **Phase W1 — `Phoenix.publishHud` Plumbing**: add `PublishHud(string? json)` to [PhoenixApi.cs](win/src/Api/PhoenixApi.cs), expose `Phoenix.publishHud` in [ScriptHost.cs](win/src/Host/ScriptHost.cs), and add `DesktopBgService.cs` with JSON deserialization + `FramesRenderKey` / `BarRenderKey` diffing + `%TEMP%\phoenix-win-hud.json` mirror. **Done when** `desktop_bg on` logs clean snapshot diffs in `phoenix-win.log` with zero `storage.json` writes.
2. **Phase W2 — `DesktopBgForm` (`HWND_BOTTOM`)**: implement full-monitor click-through `#5A8E3A` canvas with `1px` outer + `5px` inner hollow rims and `focused_if_multiple` visibility. **Done when** splitting, focusing, changing gaps/pads, and pressing Win+D keep the backdrop pinned behind all windows without ever stealing focus or appearing in Alt+Tab.
3. **Phase W3 — `TopBarForm` & `ModalForm` Tab Presets**: implement `18px` `panel.sh` top bar (with minute timer and optional `SHAppBarMessage` reservation) and add `"hlwm-tab-active"` / `"hlwm-tab-normal"` to [ModalForm.cs](win/src/UI/ModalForm.cs) (enabling `isNonMac()` in [src/hud.ts](src/hud.ts)). **Done when** multi-monitor DPI scaling (`100%`/`125%`/`150%`/`200%`), VM `+` tag pills, and `META+B` tab bars match Linux `phoenix-river`.

### macOS (`mac/`)
1. **Phase M1 — Swift Daemon Skeleton & Transport**: create `mac/build.sh` and `mac/phoenix-hlwm-bg/` (`main.swift`, `HudModel.swift`, `HudTransport.swift`) watching `~/Library/Application Support/Phoenix/` via `kqueue` (plus `/tmp/phoenix-hlwm-hud.sock`), and wire the debounced macOS `Storage` fallback in [src/hud.ts](src/hud.ts). **Done when** `desktop_bg on` delivers live snapshots to the daemon with `<1ms` decode latency and `desktop_bg off` clears them.
2. **Phase M2 — `DesktopBgWindow` (`kCGDesktopWindowLevel + 1`)**: implement per-`NSScreen` borderless desktop-level `NSWindow` + `CGContext` hollow-rim renderer with `didChangeScreenParametersNotification` support. **Done when** `#5A8E3A` + hollow frame rims sit cleanly above the macOS wallpaper, below desktop icons and all windows, and stay stationary across Spaces / Mission Control.
3. **Phase M3 — Optional `TopBarWindow` & Auto-Lifecycle**: add `--bar` (`18pt` `panel.sh` bar for auto-hidden menu bar setups), `Phoenix.app` exit auto-shutdown, and `desktop_bg on/off` spawn/hide integration in `src/herbstluftwm.ts`. **Done when** toggling `desktop_bg` from `ALTMETA + /` starts/hides the helper cleanly with zero orphan processes.

---

## 8. Technology Decisions

### Windows: In-Process WinForms/GDI+ (WPF & Rainmeter/Zebar Considered)

| Concern | In-Process WinForms + GDI+ (`phoenix-win`) | WPF / WinUI 3 | Rainmeter / Zebar |
| :--- | :--- | :--- | :--- |
| Dependencies | **Zero** — already used by `ModalForm` & `TrayMenu` | Adds WPF/XAML runtime + separate dispatcher | Requires external third-party app install & skin config |
| IPC latency | **0ms** (in-process `Phoenix.publishHud` call) | 0ms if in-process, but heavier startup | File polling / WebSocket (~50–250ms lag) |
| Z-order & click-through | Direct `WndProc` (`WM_WINDOWPOSCHANGING`, `WM_NCHITTEST`) | Requires `HwndSource.AddHook` boilerplate | Managed by external engine |
| Footprint | ~4–8 MB RAM | ~40–80 MB RAM | ~50–150 MB RAM (Chromium WebView for Zebar) |

**Decision: In-process WinForms + GDI+** inside `phoenix-win`, with an optional `%TEMP%\phoenix-win-hud.json` mirror so Rainmeter/Zebar users can still build custom skins on top.

### macOS: Native Swift AppKit Daemon (Electron/WebView & Übersicht Considered)

| Concern | Swift AppKit (`mac/phoenix-hlwm-bg`) | Übersicht (HTML/JS widgets) | Forking `Phoenix.app` (Obj-C) |
| :--- | :--- | :--- | :--- |
| Dependencies | **Zero** (macOS `AppKit` + `CoreGraphics`, `swiftc -O`) | Requires Übersicht app + WebKit process | Requires Xcode build, signing, and maintaining upstream fork |
| Z-order accuracy | Exact `kCGDesktopWindowLevel + 1` | Desktop level, but WebKit DOM layout lag | Exact, but tightly coupled to `Phoenix.app` releases |
| Footprint | **~1 MB binary**, **~8–15 MB RAM**, `0%` idle CPU | ~100–200 MB RAM (WebKit) | In-process |
| Compatibility | Works with stock `Phoenix.app` | Works with stock `Phoenix.app` | Breaks Homebrew/official `Phoenix.app` updates |

**Decision: Standalone Swift AppKit helper (`mac/phoenix-hlwm-bg`)** — minimal footprint, exact `kCGDesktopWindowLevel + 1` Retina rendering, and full compatibility with stock `Phoenix.app`.
