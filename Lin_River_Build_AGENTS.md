# Lin_River_Build_AGENTS.md — `phoenix-river`: a Phoenix-Compatible Linux Wayland Host for `phoenix-hlwm` (Rust + River)

This document is the architecture, Wayland/River protocol guide, and `AGENTS.md` starter for running `phoenix-hlwm` on Linux Wayland with 1-to-1 UX, keybinding, command, and rule parity with [README.md](file:///c:/Users/santh/Developer/Github/srRepos/phoenix.js/README.md) and [Win_C#_Build_AGENTS.md](file:///c:/Users/santh/Developer/Github/srRepos/phoenix.js/Win_C%23_Build_AGENTS.md).

**Strategy: do not port the window manager.** Build `phoenix-river`, a small Rust daemon (~3.5–4.5k lines) that implements the [Phoenix JavaScript API](https://kasper.github.io/phoenix/) on top of River's `river-window-management-v1` Wayland protocol ecosystem and runs the **same** `.phoenix.js` bundle produced from `src/`. All WM logic stays in TypeScript and is shared across macOS, Windows, and Linux.

---

## 0. Why River + Shared `.phoenix.js`

On Wayland, ordinary clients cannot move, stack, hide, or grab global keys across other windows. **River** (0.4+) solves this cleanly by separating the **display server / rendering compositor** (River itself: KMS/DRM, GPU, input hardware, XWayland, fractional scaling, portals, session lock) from the **window manager** (an external client speaking `river-window-management-v1`).

| Metric / Capability | Value on `phoenix-river` |
| :--- | :--- |
| Shared TypeScript (`src/`) | ~19,400 lines (~99% reused unchanged; ~40-line `isLinux()` adapter in `src/platform.ts`) |
| Estimated Rust host size | ~3.5–4.5k lines (`linux/`) |
| Layout commit latency | **< 0.5 ms**, VSync frame-atomic (zero 1-frame open flash, zero border jitter) |
| Window parking | True compositor scene-graph `river_window_v1.hide()` (no off-screen coordinate hacks, no crash-stranded windows) |
| Hot-swapping | Restart or hot-reload `phoenix-river` live without closing Wayland apps or restarting River |

```mermaid
flowchart TD
    TS["src/*.ts (shared WM logic)"] -->|"npm run build (esbuild IIFE ES2020)"| BUNDLE[".phoenix.js"]
    BUNDLE --> MAC["Phoenix.app (macOS)"]
    BUNDLE --> WIN["phoenix-win.exe (Windows / Win32)"]
    BUNDLE --> LIN["phoenix-river (Linux / Wayland)"]
    LIN --> QJS["rquickjs (QuickJS-NG ES2020+, calloop thread)"]
    QJS --> API["api/*.rs: Phoenix globals"]
    API --> STATE["DesiredState shadow buffer + manage_dirty()"]
    API --> UI["ModalSurface (wlr-layer-shell + tiny-skia + cosmic-text)"]
    STATE -->|"manage_start .. manage_finish"| RWM["river-window-management-v1 + river-xkb-bindings-v1"]
    STATE -->|"render_start .. render_finish"| RWM
    UI --> WLS["wlr-layer-shell-unstable-v1 (wl_shm + fractional-scale)"]
```

---

## 1. Stack & Build Workflow

- **Host language**: **Rust** (2024 edition, stable toolchain), single-threaded event loop via [`calloop`](https://github.com/Smithay/calloop) so Wayland socket dispatch, timers, file watching, child processes, and JS callbacks never race across threads.
- **JS engine**: [`rquickjs`](https://github.com/DelSkayn/rquickjs) (QuickJS-NG: full ES2020+, `<15ms` cold start, ~1–2 MB binary footprint). Keep JS execution behind a thin `ScriptEngine` trait so an optional `--features v8` (`rusty_v8` / `deno_core`) backend can be enabled when Chrome DevTools `--inspect` source-map debugging is needed.
- **Wayland & River protocols**:
  - `wayland-client`, `wayland-scanner`, `wayland-protocols`, `wayland-protocols-wlr`, plus [`smithay-client-toolkit`](https://github.com/Smithay/client-toolkit) (`sctk`) for `wl_output`, `wl_seat`, `wl_keyboard`, `wl_shm`, `wp_fractional_scale_v1`, `wp_viewporter`, and `zwlr_layer_shell_v1`.
  - Vendor River's XML specs under `linux/protocols/` and generate safe Rust bindings at build time:
    - `river-window-management-v1.xml` (`river_window_manager_v1`, `river_window_v1`, `river_node_v1`, `river_output_v1`, `river_seat_v1`)
    - `river-xkb-bindings-v1.xml` (`river_xkb_bindings_v1`, `river_xkb_binding_v1`)
    - `river-layer-shell-v1.xml` (`river_layer_shell_v1`, `river_layer_shell_output_v1` for non-exclusive work-area tracking and focus coordination)
- **Overlay rendering (`Modal`)**: [`cosmic-text`](https://github.com/pop-os/cosmic-text) (monospace shaping, fallback fonts, exact pixel metrics before surface creation) + [`tiny-skia`](https://github.com/RazrFalcon/tiny-skia) (2D software rendering into `wl_shm` argb8888 pools — zero GPU context overhead for small text modals) + [`xkbcommon`](https://github.com/rust-windowing/xkbcommon-rs) for keysym lookup and input-modal text composition.
- **Storage**: `serde_json` at `$XDG_CONFIG_HOME/phoenix-river/storage.json` (fallback `~/.config/phoenix-river/storage.json`) with atomic `.tmp` write-and-rename.
- **Build & verify**:
  - `npm run build` (unchanged): `tsc --noEmit`, bundle `src/index.ts` → `.phoenix.js`, `node --check`.
  - `cargo build --manifest-path linux/Cargo.toml` (fast dev compile) / `cargo test --manifest-path linux/Cargo.toml`.
  - `cargo build --manifest-path linux/Cargo.toml --release` → single standalone binary `phoenix-river` (~6–10 MB, ~15–30 MB RAM).
  - Run inside a River session (or nested dev River window on an existing Wayland/X11 desktop!): `phoenix-river [--config ~/.phoenix.js] [--debug]`. Watches the bundle via `inotify` for live hot-reload.
- **Style**: no decorative emojis in toasts, HUD, prompts, or docs (functional status/tag symbols only).

---

## 2. Repository Layout

`src/` and `win/` stay untouched; the Linux Wayland host lives in `linux/`.

```text
phoenix.js/
 ├── src/                          # Shared WM logic (macOS + Windows + Linux)
 │    ├── platform.ts              # + isLinux() adapters (shell, .desktop launch, wl-copy, wlopm, terminals, font)
 │    └── types/phoenix.d.ts       # Phoenix.platform: 'windows' | 'linux' | 'macos' | undefined
 ├── .phoenix.js                   # Single generated bundle loaded by Phoenix, phoenix-win, and phoenix-river
 ├── win/                          # Windows C#/.NET 10 host
 └── linux/
      ├── Cargo.toml
      ├── build.rs                 # Validates/scans protocols/*.xml if needed
      ├── protocols/
      │    ├── river-window-management-v1.xml
      │    ├── river-xkb-bindings-v1.xml
      │    └── river-layer-shell-v1.xml
      ├── src/
      │    ├── main.rs             # CLI args (--config, --debug), logging, calloop setup, inotify watcher
      │    ├── host/
      │    │    ├── script_host.rs # QuickJS engine, phoenix-bootstrap.js globals, hot-reload, error -> log + toast
      │    │    ├── dispatcher.rs  # Turn queue, deferred event delivery (no JS re-entrancy), end-of-turn dirty mark
      │    │    ├── desired.rs     # DesiredState shadow buffer bridging imperative JS calls -> River manage/render phases
      │    │    └── coords.rs      # Cocoa (bottom-left) <-> flipped (top-left) <-> River logical output layout
      │    ├── wayland/
      │    │    ├── state.rs       # Wayland registry, river_window_manager_v1 manage_start/render_start state machine
      │    │    ├── windows.rs     # river_window_v1 + river_node_v1 lifecycle, dimensions, app_id/title, borders
      │    │    ├── outputs.rs     # river_output_v1 + wl_output + river_layer_shell_output_v1 non-exclusive work area
      │    │    ├── bindings.rs    # river_xkb_bindings_v1 + xkbcommon keysym/modifier translation + enable/disable
      │    │    └── apps.rs        # app_id grouping, freedesktop .desktop resolution & spawn, child exit reaper
      │    ├── api/                # Thin host traits/functions backing phoenix-bootstrap.js (matches phoenix.d.ts)
      │    │    ├── phoenix_api.rs  desktop_api.rs  key_api.rs  event_api.rs
      │    │    └── timer_api.rs    storage_api.rs  task_api.rs modal_api.rs
      │    └── ui/
      │         ├── modal.rs       # wlr-layer-shell surface, cosmic-text synchronous frame() metrics, tiny-skia draw
      │         └── input_box.rs   # Single-line text editor (caret, selection, UTF-8/xkb compose, wl_data_device paste)
      └── tests/
           ├── host_tests.rs       # Coords, keysym parsing, storage, DesiredState transaction ordering
           └── api_smoke.rs        # Runs shared api-smoke.js + loads real .phoenix.js in rquickjs
```

---

## 3. The Shim Contract: Phoenix API → River / Wayland

The authority remains [phoenix.d.ts](file:///c:/Users/santh/Developer/Github/srRepos/phoenix.js/src/types/phoenix.d.ts). Wrap Rust host calls with the same thin `phoenix-bootstrap.js` pattern used in [ScriptHost.cs](file:///c:/Users/santh/Developer/Github/srRepos/phoenix.js/win/src/Host/ScriptHost.cs) so `Key` / `Modal` support arbitrary JS expando properties (`kh.__spec`, `kh.__label`), `Storage` returns native JS objects, and collection methods return real JS `Array`s.

### 3.1 Coordinate Systems (Logical Compositor Space)

River's global coordinate space uses **logical pixels** (compositor points, top-left origin per output's global `(x, y)`), which matches macOS Cocoa points naturally even on fractional-DPI displays:

| API | Convention | `phoenix-river` implementation |
| :--- | :--- | :--- |
| `Window.frame/topLeft/setFrame/setTopLeft` | Top-left origin | River logical layout coordinates (`DesiredState` target rect if dirty, else last configured `(x, y, w, h)`) |
| `Screen.flippedFrame` | Top-left full output rect | `river_output_v1` logical `position(x, y)` + `dimensions(w, h)` |
| `Screen.flippedVisibleFrame` | Top-left usable work area | `river_layer_shell_output_v1.non_exclusive_area(x, y, w, h)` (automatically excludes `waybar` / panels!) |
| `Screen.frame` / `visibleFrame` | **Cocoa bottom-left** relative to primary output | `y = primaryHeight - (top + height)` |
| `Modal.origin` / `Modal.frame()` | **Cocoa bottom-left** | Convert back to `(output, margin_left, margin_top)` on the `zwlr_layer_surface_v1`; `origin <= -10000` unmaps/hides the layer surface |

### 3.2 Objects

| Phoenix | River / Linux Wayland semantics |
| :--- | :--- |
| `Window.hash()` / `isEqual` | Monotonic `u32` ID assigned to each `river_window_v1` (`1..N`, safe exact JS `number`) |
| `Window.title()` | `river_window_v1.title` event string |
| `Window.className?()` | `river_window_v1.app_id` (Wayland `app_id` / XWayland `WM_CLASS`) |
| `Window.isNormal()` | True for live non-closed `river_window_v1`; auto-detect fixed-size/parented dialogs via `river_window_v1.parent` and `dimensions_hint` (`min_width == max_width && min_height == max_height`) |
| `Window.isVisible / isMinimized` | `!desired.hidden` / `desired.minimized` |
| `Window.minimize / unminimize` | Marks window hidden in `DesiredState` (`river_window_v1.hide()` / `show()`) |
| `Window.isFullScreen / setFullScreen` | Tracks `river_window_v1.fullscreen` / `exit_fullscreen` on its current `river_output_v1` |
| `Window.focus` | Sets `desired.focused_window = Some(id)` → applied via `river_seat_v1.focus_window` in `manage` |
| `Window.raise` | Appends `id` to the turn's z-order raise list → applied via `river_node_v1.place_top` / `place_above` in `render` |
| `Window.close` | Queues `river_window_v1.close()` for the next `manage` sequence |
| `Window.screen / spaces` | Output containing the window center (or focused output if parked) / `[singleSpaceOf(screen)]` |
| `Window.focused / all / recent` | Active seat's focused window / all live windows / MRU order |
| `App` identity | Keyed by normalized `app_id` (plus tracked child PIDs when spawned via `App.launch`). `name()` = short name (`firefox`, `foot`), `bundleIdentifier()` = full `app_id` (`org.mozilla.firefox`, `org.codeberg.dnkl.foot`) |
| `App.activate / focus / show / hide` | Focus most-recent window of `app_id` / unhide / hide all windows of `app_id` |
| `App.terminate({force})` | `{force: false}` queues `river_window_v1.close()` on all windows of `app_id`; `{force: true}` sends `SIGKILL` only if PID is known (e.g. XWayland/spawned process), else `close()` |
| `App.launch(name)` | Resolve via: freedesktop `.desktop` entries (`$XDG_DATA_DIRS/applications`, matching `Desktop Entry` `Name`, `Exec`, or file stem) → `$PATH` executable; spawn detached in a new session (`setsid`) |
| `Screen.identifier / main / all` | `wl_output.name` (connector name, e.g. `DP-1`, `eDP-1` — stable across reconnects!) / output with focused window or primary `(0,0)` first |
| `Space.*` | One synthetic normal `Space` per `Screen` |
| `Key` (`new Key`, `Key.on/off`, `enable/disable`) | Backed by `river_xkb_bindings_v1.get_xkb_binding(seat, keysym, modifiers)` + local lookup table for when an input `ModalSurface` holds `KeyboardInteractivity::Exclusive`; `cmd` modifier = `Mod4` (`Super`/Logo) |
| `Event.on/off` | See 3.3 |
| `Timer.after/every/off` | `calloop::timer` sources on the main loop |
| `Storage.get/set/remove` | `$XDG_CONFIG_HOME/phoenix-river/storage.json` (same keys: `hlwm_user_prefs_v1`, `hlwm_saved_*`, `fakenotion_saved_*`) |
| `Task.run(path, args, cb)` | Async `Command::new(path).args(args)` piped stdout/stderr; completion posted back to `calloop` channel |
| `Phoenix.log / notify / reload / set` | Stderr + `$XDG_STATE_HOME/phoenix-river/phoenix-river.log` / `notify-send` (or built-in toast) / hot-reload JS engine / `openAtLogin` optional systemd user service hint |
| `Modal` | `ModalSurface` (`zwlr_layer_shell_v1` on `Layer::Overlay`): synchronous `cosmic-text` measurement for `frame()` **before** `show()`; `KeyboardInteractivity::None` when `!isInput`, `KeyboardInteractivity::Exclusive` when `isInput` |

### 3.3 Events (the 8 used by `src/`)

| Phoenix event | River / Wayland source |
| :--- | :--- |
| `windowDidOpen` | `river_window_manager_v1.window` (delivered to JS once initial `app_id`/`title`/`dimensions_hint` arrive in the same `manage_start` batch) |
| `windowDidClose` | `river_window_v1.closed` |
| `windowDidFocus` | Seat focus changed (either compositor-reported interaction or committed `focus_window`) |
| `appDidActivate` | Focused window's `app_id` changed |
| `appDidLaunch` | First `river_window_v1` seen for a previously unseen `app_id` |
| `appDidTerminate` | Last `river_window_v1` of an `app_id` closed (or tracked child PID reaped) |
| `screensDidChange` | `river_output_v1` added/removed/position/dimensions changed, or `river_layer_shell_output_v1.non_exclusive_area` changed (debounced ~100ms) |
| `spaceDidChange` | Unused on Wayland (no-op) |

---

## 4. Shared TypeScript Additions (`src/platform.ts`)

`src/platform.ts` already centralizes platform checks from `phoenix-win`. Extend `Phoenix.platform` in `phoenix.d.ts` to `'windows' | 'linux' | 'macos' | undefined` and add `isLinux()`:

1. **Reuse all non-macOS gates**: `appUsesNativeMacOSTabs() === false`, `discoverUncachedFullScreenSpaces()` early-return, `scheduleFinalFocusAssert()` skip, and `isLikelyGuiApp()` deferring to host `isNormal()` apply to `isWindows() || isLinux()`.
2. **Parking**: `parkPoint()` returns `{ x: -25000, y: -25000 }` on Linux as well; `phoenix-river` detects off-screen target coordinates (`<= -10000`) and translates them directly into `river_window_v1.hide()` (and `show()` when moved back on-screen) so no bogus negative coordinates are ever sent over Wayland.
3. **Linux adapters in `src/platform.ts`**:
   - `defaultTerminalApps()` / `launchNewTerminal()`: try `$TERMINAL`, then `foot`, `kitty`, `alacritty`, `wezterm`, `ghostty`.
   - `defaultHudFont()`: `'JetBrains Mono'` (host fallback chain via `cosmic-text` / fontconfig: `JetBrains Mono` → `DejaVu Sans Mono` → `Liberation Mono` → system `monospace`).
   - `runShell` / `runLoginShell`: `sh -c` (or `$SHELL -lc` for login shell).
   - `openApp`: `App.launch` (`.desktop` / `$PATH` resolver in host).
   - `copyText`: `Phoenix.copy` (`wl-copy` / `wl_data_device_manager`).
   - `sleepDisplays`: `Phoenix.sleepDisplays` (`wlopm --off '*'` or `ext-idle-notify` / DPMS helper).
   - `quitHost`: terminates `phoenix-river` cleanly (leaving River and all open Wayland apps alive).
   - `formatModName`: `cmd` → `Super`.

---

## 5. River & Wayland Engineering Guardrails (Host Side)

1. **Strictly Respect River's Two-Phase (`manage` → `render`) State Machine**:
   - **Critical protocol rule**: Calling `propose_dimensions`, `focus_window`, `close`, or `river_xkb_binding_v1.enable/disable` outside `manage_start..manage_finish`—or calling `set_position`, `place_above`, or `hide/show` outside `render_start..render_finish`—is a **fatal Wayland protocol error** that disconnects the WM.
   - **Never send River requests directly inside JS callbacks.** Every JS setter mutates `DesiredState` in memory and sets a `needs_manage = true` flag. At the end of a JS turn (e.g. from a timer or input-modal key), if we are not already inside `manage_start`, call `river_window_manager_v1.manage_dirty()` **once**.
   - **Sequence walkthrough**:
     1. River sends buffered window/output/binding events → `manage_start`.
     2. Host delivers any new `windowDidOpen` / `windowDidClose` / `Key` callbacks to JS in a single turn.
     3. Host diffs `DesiredState` against `CommittedManageState`: sends `propose_dimensions(w, h)` (with borders subtracted if SSD borders are enabled), `fullscreen`/`exit_fullscreen`, `close`, `focus_window`, and `xkb_binding.enable/disable`, then sends `manage_finish()`.
     4. River configures clients (`xdg_toplevel.configure`), waits for client `ack_configure` (or frame timeout), and sends `render_start`.
     5. Host diffs `DesiredState` against `CommittedRenderState`: sends `river_window_v1.hide()` for parked/minimized windows, `show()` + `river_node_v1.set_position(x, y)` for visible windows, chains `river_node_v1.place_top()` / `place_above()` in exact bottom-to-top `raise()` order (`Physical Tiled` → `Physical Float` → `VM1..N` → `Pinned` → `Scratchpad`), sets active/inactive border colors (`river_window_v1.set_borders`), and sends `render_finish()`.
2. **Client Size Hints & `shade` (`META + Z`)**:
   - Wayland clients may commit a buffer slightly larger/smaller than `propose_dimensions` (e.g. terminal character-grid rounding or minimum-height constraints when shaded to `36px`).
   - Use `river_window_v1.set_clip_box(0, 0, target_w, target_h)` (available in `river-window-management-v1`!) when shading (`META + Z`) or when a misbehaving client refuses to shrink to its tile, so neighbors are never overlapped!
3. **Server-Side Decorations (SSD) & Active Border Highlight**:
   - Request SSD on windows via `river_window_v1.use_ssd()` during `manage` so tiled Wayland clients don't draw thick client-side titlebars or shadows, and draw a crisp 1–2px active/inactive border via `river_window_v1.set_borders` (compensating `propose_dimensions` and `set_position` by border width so outer tile edges match `frameRect` to the pixel).
4. **Input-Modal Exclusive Keyboard Grab vs. Temporary `Key.on` Bindings**:
   - When an input `Modal` (`ALTMETA + /`, `CTRL + META + /`, `META + G`) opens, its `zwlr_layer_surface_v1` requests `KeyboardInteractivity::Exclusive` and `river_layer_shell_seat_v1` shifts keyboard focus away from normal windows.
   - Because exclusive layer-shell focus routes raw `wl_keyboard` events directly to ` phoenix-river`'s surface rather than `river_xkb_binding_v1`, `ModalSurface`'s `wl_keyboard` handler **must check enabled `KeyService` bindings first** (matching `(keysym, active_mods)`). That ensures `src/prompts.ts`'s temporary `Key.on('escape' | 'tab' | 'return' | 'up' | 'down' | 'pageUp' | 'pageDown')` and double-tap shortcuts (`Alt+G`, `Alt+F8`, `Alt+F9`) fire identically to macOS and Windows before normal text characters reach `input_box.rs`!
5. **Keysym & Modifier Mapping (`xkbcommon`)**:
   - Translate Phoenix key names (`a`..`z`, `0`..`9`, `f1`..`f24`, `return`, `escape`, `tab`, `space`, `delete` → `XKB_KEY_BackSpace`, `forwardDelete` → `XKB_KEY_Delete`, `left`/`right`/`up`/`down`, `pageUp`/`pageDown`, punctuation) into `xkb_keysym_t`.
   - Note case sensitivity in `xkb_keysym_from_name`: always map single ASCII letters `'a'..'z'` to lowercase keysyms (`XKB_KEY_a..XKB_KEY_z`) even when `Shift` is in modifiers, because River's `river_xkb_bindings_v1` matches base keysym + modifier bitmask (`Shift = 1`, `Ctrl = 4`, `Mod1/Alt = 8`, `Mod4/Super = 64`).
6. **Pointer Focus & Interactive Move/Resize**:
   - Handle `river_window_v1.pointer_move_requested` / `pointer_resize_requested` (or pointer click-to-focus via `river_seat_v1.pointer_enter`) by focusing the clicked window (`windowDidFocus`) and letting floating windows update `floatRect` cleanly on `op_release`.
7. **Zero-Orphan Hot Reload & Nested Dev Testing**:
   - On `.phoenix.js` change (or `re` in Command Panel): reset JS timers/events/modals/bindings, recreate the QuickJS context, and re-inject the existing live `river_window_v1` list so `syncExistingWindows()` re-tiles seamlessly without dropping a single Wayland client.
   - During development, run `river` nested inside any existing Wayland/X11 desktop (River opens as a regular window via its Wayland/X11 backend) and attach `phoenix-river` to that nested `WAYLAND_DISPLAY`—instant edit-compile-test without logging out!

---

## 6. Invariants

1. **Zero WM policy in Rust.** All tree math, split ratios, Virtual Monitors, Scratchpad, rules, keybind overrides, and panel text rendering stay 100% in `src/*.ts`. Rust only implements `phoenix.d.ts` + the `DesiredState` → River two-phase adapter.
2. **One `.phoenix.js` bundle across three OSes.** `npm run build` produces a single `.phoenix.js` that runs on macOS (`Phoenix.app`), Windows (`phoenix-win.exe`), and Linux (`phoenix-river`). Platform differences live exclusively in `src/platform.ts`.
3. **Storage compatibility.** User preferences (`hlwm_user_prefs_v1`) and manual snapshots (`hlwm_saved_*`, `fakenotion_saved_*`) use the exact same JSON schema across all three platforms.
4. **Protocol phase safety by construction.** `river_window_v1` / `river_node_v1` / `river_seat_v1` handles are private to `wayland/state.rs` and can only be invoked from `on_manage_start(&mut ManageCtx)` and `on_render_start(&mut RenderCtx)`—making out-of-phase protocol errors impossible at compile time in Rust.

---

## 7. Incremental Build Order

Develop inside a **nested River window** (`WAYLAND_DISPLAY=wayland-nested phoenix-river --debug --config .phoenix.js`) and verify `npm run build` + `cargo test` at every phase:

1. **Phase 0 — Shared TypeScript `isLinux()` adapter**: extend `Phoenix.platform` in `phoenix.d.ts` and add the ~40-line `isLinux()` branches in `src/platform.ts` (Section 4). Verify `npm run build` and `win` tests continue to pass unchanged.
2. **Phase 1 — Rust Host Skeleton, `rquickjs` & Layer-Shell Modals**: `Cargo.toml`, `build.rs` + River XML protocol bindings, `calloop` main loop, `script_host.rs` (`phoenix-bootstrap.js`), `storage_api.rs`, `timer_api.rs`, `outputs.rs`, and non-input `ModalSurface` (`cosmic-text` + `tiny-skia` on `zwlr_layer_shell_v1`). **Done when** `.phoenix.js` loads in nested River, the `herbstluftwm loaded` toast and corner HUD render crisply, and `api_smoke.rs` passes.
3. **Phase 2 — Two-Phase Window Tiling, Z-Order & `xkb` Hotkeys**: `desired.rs`, `state.rs` (`manage_start`/`render_start` diffing), `windows.rs` (`propose_dimensions`, `set_position`, `hide`/`show`, `place_above`, `use_ssd`, `set_borders`, `set_clip_box`), `bindings.rs` (`river_xkb_bindings_v1`). **Done when** `META + Return` spawns terminals, `u`/`o` splits, `META + Space` layouts, `HJKL` focus/shift, WS `1..10` `hide()` parking, `META + Z` shade clipping, floating, and Scratchpad work frame-atomically.
4. **Phase 3 — Input Panels, `.desktop` Launcher & Tasks**: `input_box.rs` (`KeyboardInteractivity::Exclusive`, hook-first `Escape`/`Tab`/`Return`/arrow/double-tap dispatch, `wl_data_device` clipboard paste), `task_api.rs`, `apps.rs` (`.desktop` discovery & `setsid` launch). **Done when** `META + /`, `ALTMETA + /`, `CTRL + META + /`, `META + G`, `META + M`, `exec_on_tag`, `kb`/`meta`, rules, and `ALTMETA + F5` / `META + F5..F7` snapshots work end-to-end.
5. **Phase 4 — Multi-Monitor, Fractional Scaling & Pointer Ops**: multi-output layout coordinates, `river_layer_shell_output_v1.non_exclusive_area` (`waybar` compatibility), `wp_fractional_scale_v1` crisp HiDPI modals, Virtual Monitors + `CTRL + META + F8` Designer, cross-output `HJKL` focus, and pointer click-to-focus / float drag.
6. **Phase 5 — Packaging & Session Integration**: `inotify` hot-reload polish, `river/init` launch snippet (`phoenix-river --config ~/.phoenix.js &`), systemd user unit / crash-restart wrapper, XWayland edge-case verification, and a Linux Wayland section in `README.md`.

---

## 8. Host Language Decision on Linux: Rust (Zig & C# Considered)

| Concern | Rust (`phoenix-river`) | Zig (`zig-wayland` + `fcft` + `quickjs-ng`) | C# / .NET 10 |
| :--- | :--- | :--- | :--- |
| Wayland & River XML protocols | **First-class**: `wayland-client` + `wayland-scanner` generate type-safe Rust code from River's `.xml` files; `sctk` + `calloop` handle shm, seats, outputs, and layer-shell out of the box | **Native home turf**: `zig-wayland` is maintained by River's creator and generates idiomatic Zig bindings directly from River's `.xml` protocols | No mature Wayland protocol scanner or `wlr-layer-shell` toolkit in .NET; requires hand-binding `libwayland-client` C ABI pointers and raw `wl_proxy` vtables |
| Embedding JS (`QuickJS`) | `rquickjs`: safe RAII `JSValue` lifetimes, automatic GC root/closure management across ~80 host callbacks, difficult to leak or double-free | Zero-wrapper `@cImport("quickjs.h")` compiled directly via `build.zig`; fast and minimal, but requires manual `JS_DupValue` / `JS_FreeValue` ref-counting across async timers/tasks | ClearScript V8 requires shipping a native `.so` + .NET runtime |
| Layer-shell overlays & text input | `tiny-skia` + `cosmic-text` + `xkbcommon`: pure Rust rendering into `wl_shm` buffers with full Unicode fallback and exact pre-show metrics | `fcft` + `pixman` + `libxkbcommon` (the exact stack used by `foot`, `fuzzel`, `fnott`, `yambar` on River): tiny and fast for monospace + box-drawing | WinForms does not exist on Linux; GTK4/Avalonia require `gtk4-layer-shell` C P/Invoke and fight synchronous pre-map `Modal.frame()` sizing |
| Protocol & language stability | Rust typestate (`&mut ManageCtx` vs `&mut RenderCtx`) enforces River's two-phase rules at compile time; rock-solid compiler/crate stability | Fast ~2–4s builds, **but** pre-1.0 Zig minor upgrades (`0.13` → `0.14` → `0.15+`) routinely introduce breaking `std` and `build.zig` changes | Runtime checks only; stable language/runtime |
| Binary size & RAM | Single **~6–10 MB** binary, **~15–30 MB RAM**, `<15ms` startup, zero runtime dependencies | Single **~1.5–3 MB** static musl binary, **~10–20 MB RAM**, `<10ms` startup | ~70 MB self-contained (or requires .NET runtime), ~60–110 MB RAM |

**Decision: Rust on Linux (with Zig as a strong minimalist alternative; keeping C# on Windows).** On Windows, WinForms + CsWin32 + ClearScript V8 saved thousands of lines of UI and hook boilerplate. On Linux Wayland, C# loses those advantages, leaving **Rust** and **Zig** as the two natural fits for River. Rust gets the default nod over Zig primarily because `rquickjs` automates `JSValue` reference counting across async callbacks/hot-reloads and avoids pre-1.0 Zig compiler churn—while Zig (`zig-wayland` + `quickjs-ng` + `fcft`/`pixman`) remains the ideal choice if ultra-small static binaries (~2 MB) and native alignment with River's own toolchain are prioritized. In either case, `.phoenix.js` stays 100% unchanged.
