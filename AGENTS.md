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
- [src/types/wm.ts](file:///Users/s/Dev/phoenix.js/src/types/wm.ts) — Domain interfaces (`FrameNode`, `SplitNode`, `VirtualMonitor`, `MonitorPadding`, `MonitorTreeNode`, `WorkspaceState`, `ScreenState`, `WindowMeta`, `SavedLayoutPayload`, `SavedWindowEntry`, `WMState`, etc.)
- [src/config.ts](file:///Users/s/Dev/phoenix.js/src/config.ts) — Single-place `KEY_CONFIG` (`META` / `ALTMETA`), modifier labels/symbols, `CONFIG` (including `GAP`), `OFFSCREEN_ORIGIN`, `STORAGE_LAYOUT_KEY`
- [src/state.ts](file:///Users/s/Dev/phoenix.js/src/state.ts) — `STATE`, node/tree factories, `applyMonitorPadding`, event guards, MRU focus history (`recordWindowFocus`), `pseudotiled` / `minimized` / `floating` sets, `startupDebugLog`, and screen/workspace context helpers
- [src/tree.ts](file:///Users/s/Dev/phoenix.js/src/tree.ts) — Split-tree traversal, vim-style tab scroll normalization, and frame geometry calculations
- [src/windows.ts](file:///Users/s/Dev/phoenix.js/src/windows.ts) — Window filtering/deduplication, registration, native macOS tab group (`NSWindowTabGroup`) adoption, fixed-width tab formatting, and attach/detach helpers
- [src/layout.ts](file:///Users/s/Dev/phoenix.js/src/layout.ts) — Window parking/unparking, `applyWindowFrameIfNeeded` (3px IPC skip), `getWindowTargetRect` (pseudotile + shade), `focusWindowReliably` + 65ms focus assert, bottom-to-top monitor z-order layering, and `applyLayout`
- [src/hud.ts](file:///Users/s/Dev/phoenix.js/src/hud.ts) — ASCII shaded split map, persistent corner HUD, zero-residue pooled per-frame/per-window tab bars (across Physical, VMs, and Scratchpad), and toast notifications
- [src/herbstluftwm.ts](file:///Users/s/Dev/phoenix.js/src/herbstluftwm.ts) — `herbstluftwm` mode actions: directional focus/shift, `u`/`o` splits, `Space` layout cycle (`vertical`/`horizontal`/`max`/`grid`), `explode`, `remove`, pseudotile (`META + P`), LIFO minimize/unminimize (`ALTMETA + M` / `CTRL + META + M`), floating workspace toggle (`ALTMETA + S`), and floating/pseudotile resize helpers
- [src/virtualMonitors.ts](file:///Users/s/Dev/phoenix.js/src/virtualMonitors.ts) — Virtual Monitors (`VM1+`), strict 1-to-1 monitor-to-workspace ownership, pinning, floating/tiling, and draft-only Monitor Layout Designer (`CTRL + META + F8`) with per-monitor padding & live gap controls
- [src/actions.ts](file:///Users/s/Dev/phoenix.js/src/actions.ts) — NotionWM & shared actions: splits, alternating tab switching, tab scroll/reorder, shade, H/V maximize, tagging, scratchpad, and floating toggle
- [src/workspaces.ts](file:///Users/s/Dev/phoenix.js/src/workspaces.ts) — Native full-screen Space tracking/discovery, alternating workspace switching, dynamic workspaces (`11+`), workspace cycling (including across pinned VMs), and multi-monitor focus
- [src/persistence.ts](file:///Users/s/Dev/phoenix.js/src/persistence.ts) — Unified layout + VM + padding + gap + `floatRect` + window-assignment persistence (`ALTMETA + F5` save; `META + F5` / `F6` / `F7` restore)
- [src/userPrefs.ts](file:///Users/s/Dev/phoenix.js/src/userPrefs.ts) — Generic auto-loaded user preferences persistence independent of `ALTMETA + F5` snapshots (`STATE.keyOverrides` from `<space>key` and `STATE.windowKeybinds` from `CTRL + ALTMETA + K`)
- [src/modes.ts](file:///Users/s/Dev/phoenix.js/src/modes.ts) — Pause WM / Hotkeys Passthrough (`F12`), interactive Resize Mode (`ALTMETA + R` / `META + R`), and Monitor Layout Designer modal keybindings (`CTRL + META + F8`)
- [src/prompts.ts](file:///Users/s/Dev/phoenix.js/src/prompts.ts) — Input modal, `META + G` (including empty `Enter`/`Tab` jump to previous tab in another workspace + auto-unminimize), VM Menu (`META + F8`), Workspace Menu (`META + F9`), shell prompt (`META + M`), terminal launcher, and searchable Help Overlay (`META + /`) with Space Command Palette
- [src/events.ts](file:///Users/s/Dev/phoenix.js/src/events.ts) — Startup window sync (no auto-restore), auto-routing into empty splits, native tab adoption, and Phoenix `Event.on` handlers
- [src/keybindings.ts](file:///Users/s/Dev/phoenix.js/src/keybindings.ts) — All managed and master hotkey registrations (`herbstluftwm` default + `fakeNotionWM` keymap on `ALTMETA + F11`)
- [src/index.ts](file:///Users/s/Dev/phoenix.js/src/index.ts) — Entry point initializing Phoenix, events, keybindings, loading toast, and deferred startup sync
- [scripts/build.mjs](file:///Users/s/Dev/phoenix.js/scripts/build.mjs) & [build.sh](file:///Users/s/Dev/phoenix.js/build.sh) — Build and watch scripts

---

## Cohesive Specification & Implemented Features

A **`herbstluftwm` (with `fakeNotionWM` keybinding/tabbed overlay mode) manual tiling, tabbed, scratchpad, Virtual Monitor, and workspace window manager** for macOS using Phoenix, with single-place `META` (`Alt`) and `ALTMETA` (`Alt + Shift`) configuration in [src/config.ts](file:///Users/s/Dev/phoenix.js/src/config.ts).

### 1. Manual Split Tree, Frame Layouts & Pseudotile
- **Binary Split Tree**: Every workspace initializes to a **1/2 side-by-side vertical split** (`Left 50% | Right 50%`). Frames can be split horizontally (`META + U`) or vertically (`META + O`), exploded (`CTRL + META + Space`), or removed (`META + R` in hlwm / `META + X` in NotionWM) to arbitrary nesting depth.
- **Per-Frame Layout Algorithms (`META + Space` in hlwm)**: Cycles `vertical` → `horizontal` → `max` → `grid` within the active frame.
- **Pseudotile (`META + P`)**: Keeps a window tiled inside its frame while preserving its preferred size (clamped and centered inside the tile); shown as `◰ N` in HUD and `◰` on per-window tab bars. Applies before roll-up shading (`META + Z`).
- **Interactive Resize Mode (`ALTMETA + R` in hlwm / `META + R` in NotionWM)**:
  - Resizes active split ratio (`HJKL`/Arrows, `=` 50/50) or Scratchpad bounding box.
  - For **floating windows** (or pseudotiled windows): `HJKL`/Arrows resize, **`c`** centers keeping current size, and **`Ctrl + HJKL/Arrows`** nudges position by 5%.

### 2. Virtual Monitors (VMs) & HUD Monitor Layout Designer (`CTRL + META + F8`)
- **Strict 1-to-1 Monitor-to-Workspace Ownership**: Physical monitor and every Virtual Monitor each own a distinct workspace (no mirroring), rendered with strict bottom-to-top z-order layering (`bringToFront`).
- **VM Menu (`META + F8`)**: Live-filtering sub-panel below the prompt (`Enter`/`Tab` toggles Physical↔last VM, `cr [name]`, `<name/#>/physical`, `size <w%> [h%]` 20–100, `pos <x%> <y%>` 0–80, `bind [ws#]`, `unbind`, `keybind [show|hide|toggle] [vm] <c-a-s-m-key>`, `unkeybind [vm] [key]`, `hide`, `show`, `rm`, `<#>:Name` / `rename`, `restore`).
- **Virtualize / Dock (`ALTMETA + F8`)**: Promotes the current physical workspace into a VM, or docks a VM back to the physical monitor.
- **Monitor Layout Designer (`CTRL + META + F8`)**:
  - Oversized centered `64 × 18` **draft-only** HUD that mutates no real windows/VMs until **`Enter`** (**`Esc`** cancels).
  - **Tree & VM controls**: `u` (H-split), `o` (V-split), `Space` (explode), `r` (remove), `HJKL`/Arrows (focus), `Shift + HJKL` (swap), `Ctrl + HJKL` (resize, `=` 50/50, `Shift + =` equalize all), `p` (content-pin VM — `[P]` in ASCII box, `📌` in HUD/menu; locks `vm.wsIndex`), **`t` (tag-pin / bind VM to current host workspace — `[T#]` in ASCII box, `@WS#` in HUD/menu; auto-hides & expands Physical when leaving host WS)**, `f` (float/detach VM from tree), `0` (reset to Physical 100%).
  - **Per-Monitor Padding & Live Gaps**:
    - `]` / `[`: Increase / decrease global `CONFIG.GAP` by `2px` (`0–40px`).
    - `Alt + HJKL/Arrows` / `Alt + Shift + HJKL/Arrows`: Add `+12px` / remove `-12px` padding on Left/Bottom/Top/Right of the selected monitor (`ss.physicalPad` or `vm.pad`).
    - `Shift + p`: Cycle symmetric padding presets (`0 → 16 → 40 → 80 → 0`).
    - `Backspace`: Clear padding back to `0/0/0/0`.
  - Overlapping/floating VMs are listed left-aligned on their own `Overlapping (untouched):` line below `Tiles:`.

### 3. Workspaces, Floating Workspaces, Scratchpad & LIFO Minimize
- **Workspaces (`META + 1..9, 0`, `META + \``, `ALTMETA + \``, `META + F9`)**:
  - 10 base workspaces + **dynamic workspaces (`WS 11+`)** created via `META + F9` → `cr [name]` and removable via `rm [#|name]` (1–10 protected; base `WS #:` prefix preserved on rename).
  - Repeating `META + 1..0` alternates back to `prevWsIndex`. `META + \`` / `ALTMETA + \`` cycles across non-empty workspaces (including past pinned VMs) and native macOS full-screen Spaces.
- **Independent Floating Workspaces (`ALTMETA + S`)**: Toggles a workspace into `☁ FLOAT-WS` mode (hides per-frame tab bars and saves/restores per-window `floatRect`).
- **Client Floating ↔ Tiled (`ALTMETA + F` in hlwm / `ALTMETA + D` in NotionWM)** & **Split-Capable Scratchpad (`CTRL + META + Return` / `META + Space` in NotionWM)**.
- **LIFO Minimize / Unminimize (`ALTMETA + M` / `CTRL + META + M`)**: Detaches and parks the focused window, reclaiming tile space (`⊟ N` HUD badge); `CTRL + META + M` pops the last minimized window back into its original frame, and `META + G` auto-unminimizes on jump.
- **Go to Window (`META + G`)**: Substring jump across all workspaces/VMs/Scratchpad; **empty + `Enter`/`Tab`** jumps to the previously focused tab in another workspace.

### 4. Unified Persistence (`ALTMETA + F5` / `META + F5..F7`)
- **`ALTMETA + F5` (Unified Save)**: Saves workspaces (including `11+` and `ws.floating`), Scratchpad, VMs (`pinned`, `box`, `pad`), `monitorTree`, `physicalBox`, `physicalPad`, `CONFIG.GAP`, `pseudotiled`, per-window `floatRect`, and the window-to-frame assignment map.
- **`META + F5`**: Restores saved layouts/VMs/padding/gaps.
- **`META + F6`**: Places currently open windows into their saved frames/floating rects.
- **`META + F7`**: Launches closed apps and places them into their saved frames.
- **Startup**: Does **not** auto-restore saved layouts/VMs on startup (user restores manually via `F5..F7` or Help Overlay `<space>r*`). Displays `herbstluftwm loading...` until Phoenix's runloop unblocks and switches to `herbstluftwm loaded (...)`.

### 5. HUD, Per-Window Tab Bars, Help Command Palette & Master Controls
- **Persistent Corner HUD (`META + U` in NotionWM / `ALTMETA + U` in hlwm)** & **Per-Frame/Per-Window Tab Bars (`META + B`)**:
  - Zero-residue pooled `Modal` instances updated in-place via KVO and parked at `{ x: -30000, y: -30000 }`.
  - Tab bars render across all visible monitors (Physical, VMs, Scratchpad), hide in floating workspaces, and place per-window headers on multi-window frames (anchored to pseudotiled rect when applicable).
- **Help Overlay (`META + /`) + Space Command Palette**:
  - Live filter with `/` or `?`; press **`Space`** to enter command mode (`helpCommandMode`):
    - `<space>key` (`<space>key ` lists active overrides) — `rebind <old> <new>`, `add <src> <new>`, `remove <key|#>`, `reset` (auto-persisted via `src/userPrefs.ts`)
    - `<space>debug` — preview & `Enter` copies `STATE.startupDebugLog` via `pbcopy`
    - `<space>re` — reload Phoenix
    - `<space>quit` — quit Phoenix
    - `<space>rl` / `<space>rv` / `<space>rf` / `<space>r` — restore layouts / VMs / open frames / ALL (layouts + VMs + launch/place apps)
- **Master Controls**: `META + F12` (Pause/Resume WM keeping layout intact) and `ALTMETA + F12` (Toggle Hotkeys Passthrough).

---

## Keybindings Summary (`herbstluftwm` Default Mode)

| Shortcut | Action |
| :--- | :--- |
| `META + F11` / `ALTMETA + F11` | Switch to **`herbstluftwm`** / Switch to **`fakeNotionWM`** |
| `META + F12` / `ALTMETA + F12` | Pause/Resume WM / Toggle Hotkeys Passthrough |
| `META + H/J/K/L` (or Arrows) | Directional focus across frames/windows |
| `ALTMETA + H/J/K/L` (or Arrows) | Shift focused window directionally across frames |
| `META + U` / `META + O` | Split active frame **Horizontally** (bottom) / **Vertically** (right) |
| `META + R` / `CTRL + META + Space` | **Remove** active frame / **Explode** active frame |
| `META + Space` | Cycle frame layout (`vertical` → `horizontal` → `max` → `grid`) |
| `META + P` | Toggle **Pseudotile** on focused window |
| `ALTMETA + R` | Interactive **Resize Mode** (`HJKL`/Arrows, `=` 50/50, `c` center float, `Ctrl+HJKL` nudge float, `Esc` exit) |
| `META + F` / `ALTMETA + F` | **Tmux-Style Workspace Zoom (`⤢ ZOOM`)** / Toggle **native full-screen** |
| `CTRL + META + F` / `ALTMETA + S` | Toggle window **Floating** / Toggle workspace **Floating (`☁ FLOAT-WS`)** |
| `ALTMETA + M` / `CTRL + META + M` | **Minimize** focused window (LIFO) / **Unminimize** last window |
| `META + M` | Run shell command prompt |
| `META + Z` | **Shade / unshade** window |
| `META + T` / `ALTMETA + T` / `META + N` | Toggle tag / Clear all tags / Attach all tagged windows to active frame |
| `META + F8` / `ALTMETA + F8` | **Virtual Monitor Menu** / Virtualize current workspace into VM (or dock VM) |
| `CTRL + META + F8` | **Monitor Layout Designer** (`u/o/Space/r/HJKL/Shift+HJKL/Ctrl+HJKL/p/t/f/0`, `[/]` gap, `Alt+HJKL` pad, `Shift+p` presets, `Backspace` clear pad, `Enter` apply) |
| `META + 1..9, 0` / `ALTMETA + 1..9, 0` | Switch workspace (repeat alternates to previous) / Move window to workspace |
| `META + \`` / `ALTMETA + \`` | Cycle next / previous non-empty workspace & native full-screen Spaces |
| `META + F9` / `ALTMETA + F9` | **Workspace Menu** (`cr`, `rm` 11+, rename, `restore`) / Reset workspace split |
| `ALTMETA + F5` | **Unified Save** (layouts, VMs, padding, gaps, `floatRect`, window map) |
| `META + F5` / `META + F6` / `META + F7` | Restore layouts / Place open windows / Launch & place closed apps |
| `META + G` | Go to window by query (**empty + `Enter`/`Tab`**: previous tab of another workspace) |
| `META + B` / `ALTMETA + U` | Toggle per-frame/per-window Tab Bars / Toggle Persistent Corner HUD |
| `META + /` | Searchable Help Overlay & Space Command Palette (`<space>debug`, `re`, `quit`, `rl`, `rv`, `rf`, `r`) |
| `META + Return` / `META + C` / `ALTMETA + C` | Launch/focus terminal / Close window / Terminate app |

---

## Important Technical Notes & Gotchas

- **Startup latency root cause (verified via `<space>debug`)**: JS loads in ~`21ms` and `syncExistingWindows()` takes ~`1s`; any multi-second delay on Phoenix reload is inside Phoenix's native `PHAXObserver` attaching Accessibility observers to unresponsive/App-Nap macOS background processes.
- **macOS `NSWindowTabGroup` (`Cmd+T` / `Cmd+W`)**: Inactive native tabs still report `isVisible() === true` in Phoenix AX, and `setTopLeft()` on an inactive tab handle is silently ignored. `src/windows.ts` matches native tabs by same PID + non-parked + exact frame (`<= 6px`), adopts them in-place, and `src/layout.ts` refreshes `meta.win = app.mainWindow()` before `parkWindow`.
- **ASCII grid alignment**: Never put double-width emojis (like `📌`) inside `buildAsciiSplitMap`; use single-width ASCII (`[P]`) so right borders `│`/`║` stay aligned.
- **Modal text selection**: Never pre-fill `m.text = ' '` in a Phoenix `Modal` input — AppKit `NSTextField` selects it and the first keystroke overwrites it. Use a separate mode boolean instead.

---

## Discussed / Candidate Future Features (Roadmap)

### From `herbstluftwm` Core (`herbstluftwm/src/main.cpp`)
- **Window Rules (`rule` / `unrule` / `apply_rules`)**: Auto-route new windows by app/bundleId/title to a workspace, float, pseudotile, or Scratchpad.
- **Tree Transformations (`rotate` & `mirror`)**: Rotate split tree 90° (H↔V) or flip horizontally/vertically.
- **Smart Close (`close_or_remove` / `close_and_remove`)**: Close focused window and remove frame if empty.
- **Cross-Monitor Window Shift (`shift_to_monitor`)**: Move focused window to another physical or Virtual Monitor in one keystroke.
- **Merge Workspaces (`merge_tag`)**: Move all windows from one workspace into another (optionally removing `11+` source).
- **Named Layout Presets (`dump` / `load`)**: Save/apply reusable split templates onto any workspace.
- **Smaller helpers**: `focus_edge` / `shift_edge`, `cycle_frame`, `focus_nth`, `lower`.

### From `herbstluftwm` Dotfiles (`t/t-wissmann_dotfiles` & Future Repos in `t/`)
- **Floating-Layer ↔ Tiled-Layer Focus Toggle** (`floating_focused toggle`): One key to switch focus between floating and tiled layers in the current workspace.
- **One-Key Virtual Dual-Head Toggle (`toggledualhead.sh`)**: Split active monitor `50% | 50%` into two side-by-side monitors (creating a right-half VM) and toggle back.
- **Sticky Global Floating Layer (`floatmon.sh`)**: Full-screen overlapping VM pinned to a floating workspace for sticky floating windows across all workspaces.
- **Root Split Fraction Presets**: Cycle root split through `50/50 → 67/33 → 33/67`.
- **Shift-and-Follow Across Workspaces (`--skip-visible`)**: Move focused window to `+1`/`-1` workspace (skipping workspaces currently visible on VMs) and follow it.
- **Smart `cycle_layout`**: Skip `grid` when a frame has only 2 windows so every press produces a visible layout change.
- **Close → Escalate to Force-Kill (`closeorkill.sh`)**: Polite close on presses 1–2; force-kill hung app on press 3.
- **Spawn-on-Tag (`exec_on_tag.sh`)**: Launch an app/command with a one-shot rule targeting a specific workspace.
- **FIFO Unminimize option**: `jumpto longest-minimized` as an alternative to LIFO.
