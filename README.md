# phoenix-hlwm

A manual tiling, tabbed, scratchpad, and Virtual Monitor window manager for macOS built on [Phoenix](https://kasper.github.io/phoenix/), modeled after **herbstluftwm** with an optional **fakeNotionWM** tabbed keymap.

---

## Contents

1. [Overview](#1-overview)
2. [Installation & Building](#2-installation--building)
3. [Mental Model](#3-mental-model)
4. [Quick Reference (Keybindings)](#4-quick-reference-keybindings)
5. [Frames, Splits & Tree Operations](#5-frames-splits--tree-operations)
6. [Workspaces, Scratchpad & Floating Layers](#6-workspaces-scratchpad--floating-layers)
7. [Virtual Monitors & Monitor Layout Designer](#7-virtual-monitors--monitor-layout-designer)
8. [Interactive Panels](#8-interactive-panels)
9. [Window & Workspace Rules](#9-window--workspace-rules)
10. [Persistence & Session Snapshots](#10-persistence--session-snapshots)
11. [Customization & Remapping](#11-customization--remapping)
12. [Live Desktop Background & Status Bar (`desktop_bg`)](#12-live-desktop-background--status-bar-desktop_bg)
13. [macOS Notes & Troubleshooting](#13-macos-notes--troubleshooting)

---

## 1. Overview

`phoenix-hlwm` brings `herbstluftwm`'s explicit binary-split tiling model to macOS without requiring SIP disabling or private WindowServer injection. Windows are organized into persistent frames, workspaces, an overlay scratchpad, and Virtual Monitors, controlled through keyboard-driven actions, interactive panels with Tab completion, and declarative rules.

**Design principles:**

- **Explicit layout**: Frames exist independently of windows. Closing the last window leaves its frame intact so the next window lands where you expect.
- **Zero-animation workspace switching**: Workspaces park inactive windows off-screen instead of animating macOS Spaces, while still discovering and cycling through native full-screen Spaces.
- **Strict 1-to-1 monitor ownership**: Physical displays and Virtual Monitors never mirror the same workspace; each owns a distinct workspace rendered in strict bottom-to-top z-order.
- **Two-layer state**: Preferences, keybinds, and rules auto-save and auto-load on every startup; desktop session snapshots (layouts, VMs, window placements) are saved and restored explicitly on demand.

---

## 2. Installation & Building

### Requirements

- macOS with [Phoenix](https://kasper.github.io/phoenix/) installed and granted **Accessibility** permissions (*System Settings → Privacy & Security → Accessibility*).
- Node.js (for compiling TypeScript sources into `.phoenix.js`).

### Setup

```sh
git clone <repo-url> phoenix.js
cd phoenix.js
npm install
./build.sh
ln -sf "$(pwd)/.phoenix.js" ~/.phoenix.js
```

Launch or reload Phoenix. A brief `herbstluftwm loaded (...)` toast confirms initialization.

### Build Commands

| Command | Effect |
| :--- | :--- |
| `./build.sh` (or `npm run build`) | Typecheck (`tsc --noEmit`), bundle `src/index.ts` → `.phoenix.js`, and verify syntax with `node --check`. |
| `./build.sh --minify` | Build minified `.phoenix.js`. |
| `./build.sh --watch` (or `npm run watch`) | Rebuild automatically on changes under `src/`. |
| `npm run typecheck` | Run strict TypeScript typecheck only. |

Always edit files under `src/`; never hand-edit the generated `.phoenix.js`.

---

## 3. Mental Model

### Modifiers

All bindings are defined in terms of two logical modifiers (remappable at runtime via `meta` in the Command Panel):

| Logical Modifier | Default Key |
| :--- | :--- |
| `META` | `Alt` (`Option`) |
| `ALTMETA` | `Alt + Shift` |
| `CTRL + META` | `Ctrl + Alt` |

### Hierarchy

```
Screen (Physical Display)
 ├── Physical Monitor ──▶ owns 1 active Workspace
 ├── Virtual Monitors (VM1, VM2, ...) ──▶ each owns 1 distinct Workspace
 └── Scratchpad ──▶ toggleable overlay (tiled splits OR floating layer)

Workspace / Scratchpad
 └── Binary Split Tree (horizontal / vertical splits to arbitrary depth)
      └── Frame (layout: vertical | horizontal | max | grid)
           └── Windows (tiled, tabbed, pseudotiled, or shaded)
```

### Modes (`F11`)

- **`META + F11` — `herbstluftwm` (default)**: Single root frame (`vertical` layout), directional `HJKL` focus/shift, `u`/`o` splits, `Space` layout cycling.
- **`ALTMETA + F11` — `fakeNotionWM`**: 1/2 vertical split with `max` (tabbed) frames, NotionWM-style keybindings (`META + A/S/D/F` direct tabs, `META + .` / `,` tab cycling, `META + X` / `ALTMETA + X` destroy/create root frame).

Both modes share the same underlying engine, rules, and preferences, while keeping **separate** `ALTMETA + F5` session snapshots.

---

## 4. Quick Reference (Keybindings)

Default bindings in **`herbstluftwm`** mode. Press `META + /` at any time for a live, searchable list reflecting your active mode and custom overrides.

### Focus & Movement

| Shortcut | Action |
| :--- | :--- |
| `META + H/J/K/L` (or Arrows) | Focus directionally across windows, frames, and adjacent monitors |
| `ALTMETA + H/J/K/L` (or Arrows) | Shift focused window directionally (or snap floating window to edges) |
| `META + Tab` / `ALTMETA + Tab` | Cycle forward / backward through all windows in active workspace |
| `META + C` | Cycle next tab within the active frame |
| `META + G` | Go to window by query (**empty + `Enter`/`Tab`**: previous tab in another WS) |
| `ALTMETA + G` | Pull a window by query into the active frame |
| `CTRL + META + G` | Send focused window to a workspace by query |

### Frames & Layouts

| Shortcut | Action |
| :--- | :--- |
| `META + U` / `META + O` | Split active frame horizontally (bottom) / vertically (right) |
| `META + R` | Remove active frame (windows move to sibling frame) |
| `CTRL + META + Space` (or `ALTMETA + O`) | Explode active frame into sub-frames |
| `META + Space` | Cycle frame layout: `vertical` → `horizontal` → `max` → `grid` |
| `CTRL + META + H/J/K/L` | Resize active split (or grow/shrink floating window) directly |
| `ALTMETA + R` | Enter interactive **Resize Mode** (`HJKL`, `=`, `c` center float, `Ctrl+HJKL` nudge, `Esc` exit) |
| `META + F` / `ALTMETA + F` | Tmux-style **Workspace Zoom (`⤢ ZOOM`)** / toggle native macOS full-screen |
| `META + P` | Toggle **Pseudotile** (preferred size centered/aligned inside tile) |
| `META + Z` | Roll-up **Shade / unshade** focused window |

### Workspaces, Scratchpad & Floating

| Shortcut | Action |
| :--- | :--- |
| `META + 1..9, 0` | Switch to workspace `1..10` (repeats back if previous was `WS 11+`) |
| `ALTMETA + 1..9, 0` | Move focused window to workspace `1..10` |
| `META + \`` / `ALTMETA + \`` | Cycle next / previous non-empty workspace & native full-screen Spaces |
| `META + S` | Toggle **Scratchpad** overlay |
| `ALTMETA + Space` | Move focused window to / from Scratchpad |
| `CTRL + META + F` | Toggle focused window **Floating ↔ Tiled** |
| `ALTMETA + S` | Toggle active workspace (or Scratchpad) **Floating (`☁ FLOAT-WS` / `☁ FLOAT-SP`)** |
| `ALTMETA + M` / `CTRL + META + M` | LIFO **Minimize** focused window / **Unminimize** last window |
| `META + T` / `ALTMETA + T` / `META + N` | Tag window / clear tags / attach all tagged windows to active frame |

### Panels, Monitors, Repeat & Master Controls

| Shortcut | Action |
| :--- | :--- |
| `META + /` | Searchable **Help Overlay** (`Space` switches to Command Panel) |
| `ALTMETA + /` | **Command Panel** (run any WM action, `kb`, `meta`, Tab completion, `↑`/`↓` history) |
| `CTRL + META + /` | **Window & Workspace Rules + Current App Info Panel** |
| `META + F8` / `ALTMETA + F8` | **Virtual Monitor Menu** / Virtualize current WS into VM (or dock VM) |
| `CTRL + META + F8` | **Monitor Layout Designer** (draft-only visual HUD for VMs, padding & gaps) |
| `META + F9` / `ALTMETA + F9` | **Workspace Menu** (`cr`, `rm` 11+, rename) / Reset workspace or Scratchpad |
| `CTRL + ALTMETA + K` | **App / Window Shortcuts** (bind any window or app class to a custom hotkey) |
| `ALTMETA + .` / `CTRL + META + .` | Repeat last WM **action** (`repeat_last`) / last **navigation** (`repeat_nav`) |
| `ALTMETA + F5` | Save session snapshot (layouts, VMs, padding, gaps, window placements) |
| `META + F5` / `F6` / `F7` | Restore layouts / place open windows / launch & place closed apps |
| `META + B` / `ALTMETA + U` | Toggle per-frame/per-window Tab Bars / toggle Persistent Corner HUD |
| `META + Return` / `META + M` | Launch or focus terminal / run shell command |
| `META + F11` / `ALTMETA + F11` | Switch to `herbstluftwm` / `fakeNotionWM` mode |
| `META + F12` / `ALTMETA + F12` | **Pause/Resume WM** / toggle **Hotkeys Passthrough** |

---

## 5. Frames, Splits & Tree Operations

### Frame Layouts (`META + Space` or `set_layout`)

- `vertical` — stacks windows top-to-bottom within the frame.
- `horizontal` — tiles windows left-to-right within the frame.
- `max` — tabbed stack; inactive tabs are parked off-screen to prevent macOS same-app bleed-through.
- `grid` — distributes windows in a balanced grid.

### Tree Transformations (via `ALTMETA + /` or `kb`)

| Command | Effect |
| :--- | :--- |
| `rotate` | Rotate the entire workspace split tree 90° clockwise. |
| `mirror <h\|v\|both>` | Flip the split tree horizontally, vertically, or both. |
| `transpose` | Flip every split axis (`v` ↔ `h`) in place without changing child order. |
| `flip_ratio [stay\|jump]` | Invert the active split's ratio (`ratio` → `1 - ratio`, e.g. 33/67 → 67/33). `jump` also moves focus to the opposite side. |
| `swap_sides [stay\|jump]` | Swap the two subtrees of the active split while keeping the ratio. |
| `root_ratio <cycle\|50\|67\|33\|10..90>` | Cycle or set the root split ratio percentage. |
| `layout_preset <full\|half\|third\|middle\|3col>` | Apply a named split template while preserving open windows. |
| `split_focus <left\|right\|top\|bottom>` | Split in one of 4 directions and immediately focus & arm the new empty frame. |
| `fast_strip <top\|bottom>` | Create a 20% top or bottom utility strip across the workspace. |
| `focus_edge <dir>` / `shift_edge <dir>` | Jump focus or shift the active window to the outermost frame on an edge. |

### Cross-Monitor Directional Focus

Pressing `META + H/J/K/L` at the outer border of a workspace automatically crosses into the adjacent **Physical Monitor** or **Virtual Monitor**, landing on its opposite border frame so directional navigation walks seamlessly across your entire multi-monitor layout.

### Smart Close & Focus Modes

| Command | Effect |
| :--- | :--- |
| `close_or_remove` | Close focused window; if the frame is already empty, remove the frame. |
| `close_and_remove` | Close focused window and remove the frame if it becomes empty. |
| `close_or_kill` | Polite close on presses 1–2; force-terminate hung app on press 3. |
| `zen` | Toggle distraction-free mode (hides HUD, tab bars, gaps, and zooms active window). |
| `expose` | Toggle overview mode (flattens workspace into a single `grid` frame and back). |

---

## 6. Workspaces, Scratchpad & Floating Layers

### Workspaces

- **Base workspaces (`1–10`)**: Always present; renaming preserves the `WS #:` prefix.
- **Dynamic workspaces (`11+`)**: Create with `META + F9` → `cr [name]`, remove with `rm [#|name]` (windows are safely rescued to WS 1).
- **Additional workspace commands** (`ALTMETA + /`):
  - `move_ws_follow <next|prev|1..20>` — move focused window to another workspace (skipping workspaces currently visible on VMs) and follow it.
  - `merge_tag <src> [dst]` — move all windows from `<src>` into `[dst]` (default: current workspace).
  - `exec_on_tag <ws|sp> <app_or_cmd>` — one-shot launch an app or shell command directly onto `<ws>` or Scratchpad (`sp`).

### Scratchpad (`META + S`, `ALTMETA + Space`)

The Scratchpad is a toggleable overlay layer that sits above any workspace (including native full-screen Spaces):

- Supports full manual splits and layouts (`vertical`/`horizontal`/`max`/`grid`) inside its bounding box.
- Supports its own **floating layer (`☁ FLOAT-SP`)**: press `ALTMETA + S` while focused in Scratchpad to let Scratchpad windows float independently without affecting the underlying workspace. Closing Scratchpad snapshots each window's live position and parks it off-screen; reopening restores exact geometry.

### Floating, Pseudotile & Minimize

- **Client floating (`CTRL + META + F`)**: Detaches one window into the floating layer scoped to its workspace/Scratchpad. Use `floating_focused` to toggle focus between the floating layer and the tiled layer.
- **Workspace floating (`ALTMETA + S`)**: Toggles the entire workspace into `☁ FLOAT-WS` (every window keeps its own `floatRect`; per-frame tab bars hide).
- **Pseudotile (`META + P`)**: Keeps a window tiled in its frame while sizing it to its preferred dimensions (clamped and aligned inside the tile).
- **Minimize (`ALTMETA + M` / `CTRL + META + M`)**: Parks the focused window and reclaims its tile space (`⊟ N` HUD badge). Unminimize LIFO with `CTRL + META + M`, FIFO via `unminimize_fifo`, or jump directly via `META + G`.

---

## 7. Virtual Monitors & Monitor Layout Designer

Virtual Monitors split a single physical display (e.g. an ultrawide) into multiple independent tiling surfaces, each owning its own unique workspace.

### VM Menu (`META + F8`)

| Input | Effect |
| :--- | :--- |
| `Enter` / `Tab` (empty) | Toggle focus between Physical monitor and last Virtual Monitor |
| `cr [name]` | Create a new Virtual Monitor on an unused workspace |
| `<name\|#>` / `physical` | Focus that VM or Physical monitor |
| `size <w%> [h%]` / `pos <x%> <y%>` | Resize (20–100%) or reposition (0–80%) focused VM |
| `bind [ws#]` / `unbind` | Tag-bind VM to a host workspace (auto-hides & expands Physical when leaving host WS) |
| `keybind [toggle\|show\|hide] [vm] <key>` | Bind a global hotkey to toggle/show/hide a VM |
| `hide` / `show` / `rm` / `rename` | Manage VM visibility, lifecycle, and name |

### Quick VM Commands (`ALTMETA + /`)

- `dualhead` — one-key toggle splitting the screen 50/50 into Physical + `VM1` (and back).
- `floatmon` — one-key toggle for a full-screen sticky floating overlay monitor.
- `vm_preset <cycle|1|2|3>` — switch between 1-monitor, 2-monitor (50/50), and 3-monitor layouts.
- `shift_to_monitor <next|prev|0..N>` — move focused window directly to another monitor.

### Monitor Layout Designer (`CTRL + META + F8`)

An interactive, **draft-only** visual HUD (`Enter` applies, `Esc` cancels):

- **Split & arrange**: `u` (H-split), `o` (V-split), `Space` (explode), `r` (remove), `HJKL` (focus), `Shift+HJKL` (swap), `Ctrl+HJKL` (resize), `=` (50/50), `Shift+=` (equalize all), `0` (reset to Physical 100%).
- **Pinning & floating**: `p` (content-pin VM `[P]` to lock its workspace), `t` (tag-bind VM `[T#]` to host workspace), `f` (detach VM to floating overlay).
- **Gaps & per-monitor padding**: `[` / `]` adjust global `CONFIG.GAP` by `2px` (`0–40px`); `Alt + HJKL` / `Alt + Shift + HJKL` add/remove `12px` edge padding; `Shift + p` cycles presets (`0 → 16 → 40 → 80`); `Backspace` clears padding.

---

## 8. Interactive Panels

While any input panel is open, managed WM hotkeys are temporarily suspended so your typing is never intercepted; double-tap shortcuts (`META + G`, `META + F8`, `META + F9`) remain active.

### Help Overlay (`META + /`)

Dynamically lists every bound action in the active mode along with custom overrides, app shortcuts, and VM keybinds. Type to filter live, or press `Space` to switch into the Command Panel.

### Command Panel (`ALTMETA + /`)

Execute any WM action or built-in command directly, with **Tab completion** and **40-entry persisted history (`↑`/`↓`)**:

- Any action in `KEYBIND_ACTIONS` (e.g. `rotate`, `mirror h`, `flip_ratio jump`, `gap 8`, `exec_on_tag 2 Firefox`).
- `kb` / `keybind` and `ukb` / `unkeybind` — live key override management.
- `meta` — remap `META` / `ALTMETA` modifiers.
- `rule` / `unrule` / `apply` / `unapply` / `autoapply` — manage rules directly.
- `rl` / `rv` / `rf` / `r` — restore layouts / VMs / open windows / all.
- `debug` — inspect startup timing breakdown (`Enter` copies to clipboard).
- `re` / `quit` — reload or quit Phoenix.

### Repeat Commands

- `ALTMETA + .` (`repeat_last`) repeats the last mutating WM action (ignoring focus/workspace navigation and menus).
- `CTRL + META + .` (`repeat_nav`) repeats the last navigation command.
- The bottom line of the HUD displays `<last_nav> | <last_action>`.

---

## 9. Window & Workspace Rules

Press **`CTRL + META + /`** to open the **Rules & App Info Panel**.

The top infobox displays the focused window's `app`, `class`, `bundle_id`, `title`, `location`, `pid`, `hash`, `state`, `frame`, matched rules, and current `workspace` (`ws=<#>`, layout, frame count, tiled/floating). Below it are your **Window Rules (`1..N`)**, **Workspace Rules (`W1..WN`)**, a live syntax preview, and full Tab completion.

### Commands

| Command | Effect |
| :--- | :--- |
| `rule <match> <attrs...>` | Add or update a Window Rule (tokens in **any order**; merges on same matcher) |
| `rule ws[=<#\|sp\|*>] <attrs...>` | Add or update a Workspace Rule |
| `unrule <#\|w#\|match> [attrs...\|clear]` | Remove **only** specified attribute(s), or remove the entire rule with `clear` |
| `apply [#\|w#\|match]` | Apply all (or selected) rules to currently open windows/workspaces now |
| `unapply [#\|w#\|match]` | Revert applied rule effects using pre-rule snapshots |
| `autoapply [on\|off\|toggle]` | Toggle automatic rule application on new windows, startup, and new workspaces |
| `clear` | Remove all window and workspace rules (in Rules Panel) |

### Window Rule Matchers

- **Bare current-window shorthands**: `class` (alias `app`), `title`, `bundle_id`, `class/title`, `bundle_id/title` — automatically filled from the focused window.
- **Explicit matchers**: `class=<val>`, `bundle_id=<val>`, `title="<val>"`. Values match case-insensitively by substring, or by regex when wrapped in `/.../i`.

### Window Rule Attributes

| Attribute | Values / Behavior |
| :--- | :--- |
| `tag=<ws\|sp>` | Route to workspace number (`1..N`), workspace name, or Scratchpad (`sp` / `scratchpad`) |
| `floating=on\|off` | Float or force-tile the window |
| `pseudotile=on\|off` | Enable or disable pseudotiling |
| `pin=on\|off` | Sticky floating window that stays visible and raised across all workspaces |
| `scratchpad=on\|off` | Route into Scratchpad |
| `shade=on\|off` | Start shaded / unshaded |
| `size`, `size-f`, `size-p` | Preferred size (`900x600`, `60%x70%`, `50%`, or **bare** to capture current `WxH`). `size-f` = floating/pin/WS-float (screen %); `size-p` = pseudotile (tile %); `size` = both. |
| `pos`, `pos-f`, `pos-p` | Preferred position (`center`, `top-left`, `top-right`, `bottom-left`, `bottom-right`, `top`, `bottom`, `left`, `right`, `20%,15%`, `100,80`, or **bare** to capture live `x,y`). `pos-f` = floating; `pos-p` = pseudotile alignment inside tile; `pos` = both. |
| `geom` | Bare shorthand capturing both live `size` and `pos` |
| `focus=on\|off` | Focus window when opened |
| `switchtag=on\|off` | Switch active view to `tag=<ws>` when the window opens |
| `manage=on\|off` | `off` makes the WM ignore the window completely (useful for launchers/popups) |
| `once=on\|off` | One-shot rule: auto-deletes itself after matching once |
| `keys_inactive=on\|off\|<keys>` | Per-app hotkey passthrough: `on` disables all WM hotkeys while focused; comma-separated specs (e.g. `a-h,a-j`) disable only those keys |
| `keys_panel_enable=all\|off\|<list>` | Companion to `keys_inactive` (alias `keys_enable=`): keeps specified panels and/or arbitrary key specs enabled while `keys_inactive` is active (e.g. `all`, `help,command,rules`, `all,meta-h,a-l`) |

> **Reactive geometry**: `size`/`size-f`/`size-p` and `pos`/`pos-f`/`pos-p` do not require `floating=on` or `pseudotile=on` in the rule. They activate automatically whenever a matching window enters float, pin, `☁ FLOAT-WS`, `☁ FLOAT-SP`, or pseudotile.

### Workspace Rule Attributes

| Attribute | Values / Behavior |
| :--- | :--- |
| `preset=<name>` | Default split preset: `full`, `half`, `third`, `middle`, `3col` |
| `layout=<algo>` | Default frame layout: `vertical`, `horizontal`, `max`, `grid` |
| `ratio=<10..90>` | Default root split ratio percentage |
| `floating=on\|off` (`ws-float=`) | Default `ws.floating` or `sp.floating` mode |

Wildcard `ws=*` sets a global default for all workspaces (excluding Scratchpad) and is overridden by specific `ws=<#>` rules.

### Examples

```text
rule class/title pin=on size-f=30%x30% pos-f=bottom-right
rule bundle_id tag=2 switchtag=on
rule class=Obsidian pseudotile=on size-p=80%x85% pos-p=center
rule class=Calculator floating=on size pos
rule class="VirtualBox" keys_inactive=on
rule ws=2 preset=half layout=max ratio=67
rule sp floating=on
unrule class/title pin
unrule w1 layout
```

---

## 10. Persistence & Session Snapshots

`phoenix-hlwm` separates always-on user configuration from on-demand desktop snapshots:

### Auto-Saved Preferences (`hlwm_user_prefs_v1`)

Saved immediately on every change and loaded automatically on every Phoenix startup:

- `META` / `ALTMETA` modifiers
- Window Rules, Workspace Rules, and `autoapply` state
- Key overrides (`kb` / `ukb`) and App/Window shortcuts (`CTRL + ALTMETA + K`)
- HUD & tab-bar visibility, global `gap`, active mode (`herbstluftwm` vs `fakeNotionWM`), and Command Panel history

### Manual Session Snapshots (`ALTMETA + F5` / `META + F5..F7`)

Stored separately per mode (`hlwm_saved_*` vs `fakenotion_saved_*`) and **not** auto-restored on startup:

- **`ALTMETA + F5`**: Save all workspace trees (including `11+`, `ws.floating`, `sp.floating`), Virtual Monitors (`box`, `pad`, `pinned`, `boundWsIndex`, VM keybinds), `monitorTree`, `gap`, `pseudotiled`, `floatRect`, and window-to-frame assignments.
- **`META + F5`** (`rl`): Restore saved layouts, VMs, padding, and gaps.
- **`META + F6`** (`rf`): Place currently open windows into their saved frames.
- **`META + F7`**: Launch closed apps and place them into their saved frames.
- **`r`** (in `ALTMETA + /`): Restore everything in one step.

---

## 11. Customization & Remapping

### Remapping `META` / `ALTMETA` (`ALTMETA + /` → `meta`)

Modifiers use `c` (Ctrl), `a` (Alt/Option), `s` (Shift), `m` (Cmd):

```text
meta c-a            # META = Ctrl+Alt, ALTMETA = Ctrl+Alt+Shift
meta c-a-m          # META = Hyper (Ctrl+Alt+Cmd), ALTMETA = +Shift
meta a c-s          # Explicit META = Alt, ALTMETA = Ctrl+Shift
meta altmeta m-s    # Change ALTMETA only
meta reset          # Restore default Alt / Alt+Shift
```

### Custom Key Overrides (`ALTMETA + /` → `kb` / `ukb`)

```text
kb zoom m-z                     # Bind any named action to a key
kb focus left a-left            # Bind action with option
kb flip_ratio jump a-s-space    # Bind optioned action
kb rebind a-r a-x               # Move an existing shortcut
kb add a-space c-space          # Duplicate an existing shortcut
ukb a-r                         # Disable shortcut or remove override
ukb 1 2                         # Remove override(s) by list number
kb reset                        # Clear all overrides
```

### App / Window Goto Shortcuts (`CTRL + ALTMETA + K`)

Bind any specific window (e.g. `c-s-1`) or entire app class (`class f12`) to a direct jump shortcut. Multiple windows bound to the same key cycle on repeated presses.

---

## 12. Live Desktop Background & Status Bar (`desktop_bg`)

When `desktop_bg` is enabled, the host renders a live desktop backdrop behind all windows plus an `18px` status bar directly from `.phoenix.js` (`Phoenix.publishHud`) — with **zero WM policy in native code**:

- **`herbstluftwm` mode (`META + F11`)**: `#5A8E3A` backdrop, `1px` outer + `5px` inner hollow frame rims (`focused_if_multiple`), and an `18px` `#101010` `panel.sh` **top** bar (workspace tags `#`/`+`/`:`/`.`, active title, `HH:MM, YYYY-MM-DD`).
- **`fakeNotionWM` mode (`ALTMETA + F11`)**: `#1C1C22` `look_newviolet` backdrop, beveled per-frame segmented tab strips along the top of each tiled frame (`20px` reserved cleanly above clients), `#1C1C22` status bar moved to the **bottom** (`18px` auto-reserved), and floating `META+B` tab bars reserved for visible Scratchpad overlays.

### Toggling & Persistence

Run via Command Panel (`ALTMETA + /`) or bind with `kb`:

```text
desktop_bg on       # Enable live backdrop, tab strips, and status bar (auto-starts daemon on macOS)
desktop_bg off      # Hide surfaces, clear desktopBg pref (stops daemon on macOS)
desktop_bg toggle   # Toggle on/off
```

`desktopBg` is stored in `hlwm_user_prefs_v1` (defaults to `on` on Linux, `off` on Windows and macOS until enabled).

---

### Linux (`phoenix-river` on River 0.4+ / 0.5+)

The live background (`zwlr_layer_shell_v1` `Layer::Background`) and `18px` status bar (`Layer::Top`) are built directly into `phoenix-river` (Rust).

**Requirements:** Rust toolchain (`cargo`), `river` (0.4+/0.5+), and Node.js (`npm run build`).

```sh
# 1. Build .phoenix.js + release phoenix-river and launch River (nested or native TTY)
./run_river.sh --build

# Optional: apply fractional/integer HiDPI scale (e.g. 1.25, 1.5, 2)
./run_river.sh --scale 1.5
```

Manual build & run:

```sh
npm run build
cargo build --manifest-path linux/Cargo.toml --release
cargo test --manifest-path linux/Cargo.toml
river -c "./linux/target/release/phoenix-river --config $(pwd)/.phoenix.js --debug"
```

Note: `run_river.sh` automatically checks timestamps and rebuilds `.phoenix.js` or `phoenix-river` whenever files under `src/` or `linux/` change.

---

### Windows (`phoenix-win`)

The live background (`DesktopBgForm`, click-through `HWND_BOTTOM`) and `18px` status bar (`TopBarForm`, `TopMost`) are built directly into `phoenix-win.exe` (C# / .NET 10 WinForms, zero disk writes).

**Requirements:** .NET 10 SDK (x64 Windows) and Node.js.

```powershell
# 1. Build shared .phoenix.js
npm run build

# 2. Build (or publish) phoenix-win
dotnet build win\PhoenixWin.csproj
dotnet test win\tests\PhoenixWin.Tests
# Standalone single-file exe (requires .NET 10 Desktop Runtime):
dotnet publish win\PhoenixWin.csproj -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true

# 3. Launch (loads %USERPROFILE%\.phoenix.js or local .phoenix.js)
.\win\bin\Debug\net10.0-windows\phoenix-win.exe
```

Once running, press `ALTMETA + /` and run `desktop_bg on`.

---

### macOS (`phoenix-hlwm-bg` Companion Daemon for `Phoenix.app`)

On macOS, a standalone ~350-line Swift/AppKit helper (`mac/phoenix-hlwm-bg`) renders the desktop backdrop (`NSWindow` at `kCGDesktopWindowLevel + 1`, stationary across Spaces) and optional `18pt` status bar over a zero-disk-write Unix domain socket (`/tmp/phoenix-hlwm-hud.sock`) without modifying stock `Phoenix.app`.

**Requirements:** Xcode Command Line Tools (`swiftc`), [Phoenix](https://kasper.github.io/phoenix/), and `.phoenix.js` built/linked (`~/.phoenix.js`).

```sh
# 1. Build shared .phoenix.js
npm run build

# 2. Build and install phoenix-hlwm-bg into ~/.local/bin/
./mac/build.sh --install
```

**Running:**
- **Automatic (recommended):** With `phoenix-hlwm-bg` installed in `~/.local/bin` (or on `$PATH`), press `ALTMETA + /` inside Phoenix and run `desktop_bg on`. `Phoenix.app` automatically starts `phoenix-hlwm-bg`, pushes updates over `/tmp/phoenix-hlwm-hud.sock`, and stops it on `desktop_bg off` (the daemon also auto-exits when `Phoenix.app` quits).
- **Manual / background bar off (to avoid overlapping the macOS menu bar):**

```sh
./mac/build/phoenix-hlwm-bg --no-bar
```

Flags: `--bar` (default, `18pt` bar; auto-hides for fullscreen apps and moves to bottom in `fakeNotionWM`), `--no-bar` (background frames/tab strips only), `--no-phoenix-watch`.

---

## 13. macOS Notes & Troubleshooting

- **Accessibility permissions**: After updating Phoenix or macOS, toggle Phoenix off and back on in *System Settings → Privacy & Security → Accessibility* if windows stop moving or focusing.
- **Startup latency**: Run `debug` in `ALTMETA + /` and press `Enter` to copy the startup timing breakdown. JS initialization takes ~`20ms`; multi-second reload delays on macOS are typically caused by Phoenix's native `PHAXObserver` waiting on unresponsive or App-Nap background processes.
- **Native macOS tabs (`Cmd+T` / `Cmd+W`)**: Apps using `NSWindowTabGroup` (Finder, Safari, Ghostty, Terminal) are automatically adopted into a single tracked tile entry, while multi-window browsers and Electron apps (Firefox, Chrome, VS Code, Cursor) are excluded from native-tab merging so `Cmd+N` windows remain independent tiles.
- **Pause / Passthrough**: If an app conflicts with `Alt` shortcuts temporarily, press `ALTMETA + F12` to pass all managed hotkeys through (or add a permanent `rule class=<App> keys_inactive=on` rule). Press `META + F12` to pause window management entirely without disturbing your layout.
