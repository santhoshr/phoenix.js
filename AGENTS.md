# AGENTS.md — herbstluftwm (+ fakeNotionWM) for Phoenix (`.phoenix.js`)

## Architecture & Build Workflow

This project is a **modular TypeScript** codebase that compiles and bundles into [.phoenix.js](file:///Users/s/Dev/phoenix.js/.phoenix.js) for [Phoenix](https://kasper.github.io/phoenix/) (macOS).

- **Always edit TypeScript source files under `src/`** — never hand-edit the generated [.phoenix.js](file:///Users/s/Dev/phoenix.js/.phoenix.js).
- **Build & verify**:
  - `./build.sh` (or `npm run build`) — runs `tsc --noEmit`, bundles `src/index.ts` → `.phoenix.js` (IIFE, ES2020, UTF-8) via `esbuild`, and verifies output syntax with `node --check .phoenix.js`. Pass `--minify` to minify output.
  - `./build.sh --watch` (or `npm run watch`) — watches `src/` and rebuilds `.phoenix.js` on save.
  - `npm run typecheck` — runs strict TypeScript typechecking (`tsc --noEmit`).
- **Git & local files**: Do not commit unless explicitly asked; leave any unstaged `.gitignore` edits and the untracked/ignored `t/` reference dotfiles directory untouched unless asked.

### Module Layout (`src/`)
- [src/types/phoenix.d.ts](file:///Users/s/Dev/phoenix.js/src/types/phoenix.d.ts) — Ambient Phoenix API declarations (`Phoenix`, `Screen`, `Space`, `Window`, `App`, `Key`, `Event`, `Modal`, `Timer`, `Storage`, `Task`)
- [src/types/wm.ts](file:///Users/s/Dev/phoenix.js/src/types/wm.ts) — Domain interfaces (`FrameNode`, `SplitNode`, `VirtualMonitor`, `MonitorPadding`, `WorkspaceState`, `ScratchpadState`, `WindowRule`, `WorkspaceRule`, `WindowMeta`, `SavedLayoutPayload`, `WMState`, etc.)
- [src/config.ts](file:///Users/s/Dev/phoenix.js/src/config.ts) — Single-place `KEY_CONFIG` (`META` / `ALTMETA`), modifier labels/symbols, `CONFIG` (including `GAP`), `OFFSCREEN_ORIGIN`, and per-mode storage key helpers (`hlwm_*` vs `fakenotion_*`, shared `hlwm_user_prefs_v1`)
- [src/state.ts](file:///Users/s/Dev/phoenix.js/src/state.ts) — `STATE`, node/tree factories, `applyMonitorPadding`, event guards, MRU focus history (`recordWindowFocus`), `pseudotiled` / `pinnedWindows` / `minimized` / `floating` sets, `startupDebugLog`, and screen/workspace context helpers
- [src/tree.ts](file:///Users/s/Dev/phoenix.js/src/tree.ts) — Split-tree traversal, vim-style tab scroll normalization, and frame geometry calculations
- [src/windows.ts](file:///Users/s/Dev/phoenix.js/src/windows.ts) — Window filtering/deduplication, registration, `appUsesNativeMacOSTabs` guard, native macOS tab group (`NSWindowTabGroup`) adoption, fixed-width tab formatting, and attach/detach helpers
- [src/layout.ts](file:///Users/s/Dev/phoenix.js/src/layout.ts) — Window parking/unparking (including `max`-frame inactive tab parking), `applyWindowFrameIfNeeded` (3px IPC skip), `getWindowTargetRect` (reactive pseudotile + shade), `focusWindowReliably` + 65ms focus assert, bottom-to-top monitor z-order layering, floating Scratchpad (`sp.floating`), sticky `pinnedWindows`, and `applyLayout`
- [src/rules.ts](file:///Users/s/Dev/phoenix.js/src/rules.ts) — Declarative Window Rules & Workspace Rules engine (`rule`, `unrule`, `apply`, `unapply`, `autoapply`), reactive `size`/`size-f`/`size-p` & `pos`/`pos-f`/`pos-p` geometry resolvers, `keys_inactive` per-app hotkey passthrough, and `exec_on_tag` one-shot spawn-on-tag
- [src/hud.ts](file:///Users/s/Dev/phoenix.js/src/hud.ts) — ASCII shaded split map, persistent corner HUD (with `<last_nav> | <last_action>` bottom status line), zero-residue pooled per-frame/per-window tab bars (across Physical, VMs, and Scratchpad), and toast notifications
- [src/herbstluftwm.ts](file:///Users/s/Dev/phoenix.js/src/herbstluftwm.ts) — `herbstluftwm` mode actions: directional focus (with cross-monitor fallback) & shift, `u`/`o` splits, `Space` layout cycle (`vertical`/`horizontal`/`max`/`grid`), `explode`, `remove`, `rotate`, `mirror`, `transpose`, `flip_ratio`, `swap_sides`, `layout_preset`, `root_ratio`, `fast_strip`, `zen`, `expose`, `close_or_remove`, `close_and_remove`, `close_or_kill`, `focus_edge`/`shift_edge`, `split_focus`, `move_ws_follow`, `merge_tag`, pseudotile (`META + P`), LIFO/FIFO unminimize, workspace & Scratchpad floating toggle (`ALTMETA + S`), and floating/pseudotile resize helpers
- [src/virtualMonitors.ts](file:///Users/s/Dev/phoenix.js/src/virtualMonitors.ts) — Virtual Monitors (`VM1+`), strict 1-to-1 monitor-to-workspace ownership, pinning, floating/tiling, `dualhead`, `floatmon`, `vm_preset`, `shift_to_monitor`, and draft-only Monitor Layout Designer (`CTRL + META + F8`) with per-monitor padding & live gap controls
- [src/actions.ts](file:///Users/s/Dev/phoenix.js/src/actions.ts) — Shared & `fakeNotionWM` actions: splits, `create_frame` (`ALTMETA + X`), smart alternating tab switching, tab scroll/reorder, shade, H/V maximize, tagging, Scratchpad, and floating toggle
- [src/workspaces.ts](file:///Users/s/Dev/phoenix.js/src/workspaces.ts) — Native full-screen Space tracking/discovery, alternating workspace switching, dynamic workspaces (`11+`), workspace cycling (including across pinned VMs), and multi-monitor focus
- [src/persistence.ts](file:///Users/s/Dev/phoenix.js/src/persistence.ts) — Per-mode session snapshots (`ALTMETA + F5` save; `META + F5` / `F6` / `F7` restore) for workspaces, Scratchpad (`sp.floating`), VMs, padding, gaps, `floatRect`, and window assignments
- [src/userPrefs.ts](file:///Users/s/Dev/phoenix.js/src/userPrefs.ts) — Always-loaded shared user preferences (`hlwm_user_prefs_v1`): `META`/`ALTMETA`, `keyOverrides`, `windowKeybinds`, `windowRules`, `workspaceRules`, `rulesAutoApply`, HUD/tab-bar flags, `gap`, `fakeNotionWM`, and 40-entry `commandHistory`
- [src/modes.ts](file:///Users/s/Dev/phoenix.js/src/modes.ts) — Pause WM / Hotkeys Passthrough (`F12`), `keys_inactive` per-app hotkey sync, interactive Resize Mode (`ALTMETA + R` / `META + R`), and Monitor Layout Designer modal keybindings (`CTRL + META + F8`)
- [src/prompts.ts](file:///Users/s/Dev/phoenix.js/src/prompts.ts) — Input modal (with double-tap support), `META + G`, VM Menu (`META + F8`), Workspace Menu (`META + F9`), App/Window Shortcuts (`CTRL + ALTMETA + K`), shell prompt (`META + M`), terminal launcher, dynamic Help Overlay (`META + /`), Command Panel (`ALTMETA + /` with Tab completion & `↑`/`↓` history), and Window/Workspace Rules & App Info Panel (`CTRL + META + /`)
- [src/events.ts](file:///Users/s/Dev/phoenix.js/src/events.ts) — Startup window sync (applies workspace rules if `autoapply` is ON; does not auto-restore session snapshots), `exec_on_tag` & rule auto-routing, native tab adoption, `keys_inactive` focus sync, and Phoenix `Event.on` handlers
- [src/keybindings.ts](file:///Users/s/Dev/phoenix.js/src/keybindings.ts) — All managed and master hotkey registrations (`herbstluftwm` default + `fakeNotionWM` overlay on `ALTMETA + F11`), `KEYBIND_ACTIONS` catalog, `repeat_last` (`ALTMETA + .`) & `repeat_nav` (`CTRL + META + .`), and dynamic `kb`/`ukb`/`meta` overrides
- [src/index.ts](file:///Users/s/Dev/phoenix.js/src/index.ts) — Entry point initializing Phoenix, userPrefs, events, keybindings, loading toast, and deferred startup sync
- [scripts/build.mjs](file:///Users/s/Dev/phoenix.js/scripts/build.mjs) & [build.sh](file:///Users/s/Dev/phoenix.js/build.sh) — Build and watch scripts

---

## Key Architecture & Technical Notes

- **Two-Layer Storage**:
  - **Auto-saved / Auto-loaded (`hlwm_user_prefs_v1`)**: `META`/`ALTMETA`, `keyOverrides`, `windowKeybinds`, `windowRules`, `workspaceRules`, `rulesAutoApply`, HUD/tab-bar toggles, `gap`, `fakeNotionWM`, `commandHistory`.
  - **Manual Session Snapshots (per mode)**: `hlwm_saved_layout_v1` / `hlwm_saved_windows_v1` (herbstluftwm) and `fakenotion_saved_layout_v1` / `fakenotion_saved_windows_v1` (fakeNotionWM), saved via `ALTMETA + F5` and restored via `META + F5..F7` or `r` in `ALTMETA + /`.
- **macOS `NSWindowTabGroup` (`Cmd+T` / `Cmd+W`)**: Always gate any `app.mainWindow()` handle-swap with **both** `appUsesNativeMacOSTabs(app)` (excludes Firefox/Chrome/Electron/VS Code/Cursor) **and** `(!mwHash || mwHash === h)` so same-app `Cmd+N` windows in `max` frames never clobber or orphan each other.
- **Same-PID bleed-through in `max` frames**: Inactive tabs in `max` frames are parked off-screen (`applyFrameTabsGeometry` & `switchTabInActiveFrame`) so activating another window of the same app in a sibling split/VM cannot bleed through.
- **Startup latency root cause (verified via `debug` in `ALTMETA + /`)**: JS loads in ~`21ms` and `syncExistingWindows()` takes ~`1s`; any multi-second delay on Phoenix reload is inside Phoenix's native `PHAXObserver` attaching Accessibility observers to unresponsive/App-Nap macOS background processes.
- **ASCII grid alignment**: Never put double-width emojis (like `📌`) inside `buildAsciiSplitMap`; use single-width ASCII (`[P]`, `[T#]`) so right borders `│`/`║` stay aligned.
- **Modal text selection & input hotkeys**: Never pre-fill `m.text = ' '` in a Phoenix `Modal` input (AppKit selects it and the first keystroke overwrites it). Managed, VM, and window hotkeys are disabled while any input panel is open (`syncManagedHotkeysRegistration`); double-tap shortcuts are wired via `doubleTapKeys` in `openInputPrompt`.
- **User documentation**: See [README.md](file:///Users/s/Dev/phoenix.js/README.md) for the complete user-facing reference manual.
- **Documentation & README tone**: Write documentation and `README.md` in **vimdoc tone** — terse, direct, exact defaults, command/option forms, and concise notes without decorative borders/tags or marketing prose.
