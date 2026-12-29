# phoenix-hlwm

Manual tiling, tabbed, scratchpad, and Virtual Monitor window manager modeled after **herbstluftwm** with an optional **fakeNotionWM** mode. Compiles from shared TypeScript (`src/`) to a single `.phoenix.js` bundle across **macOS** (`Phoenix.app`), **Linux Wayland** (`phoenix-river` on River 0.4+/0.5+), and **Windows** (`phoenix-win`).

---

## Contents

1. [Overview](#1-overview)
2. [Installation & Building](#2-installation--building)
3. [Mental Model](#3-mental-model)
4. [Keybindings Reference](#4-keybindings-reference)
5. [Frames, Splits & Tree Operations](#5-frames-splits--tree-operations)
6. [Workspaces, Scratchpad & Floating](#6-workspaces-scratchpad--floating)
7. [Virtual Monitors & Monitor Layout Designer](#7-virtual-monitors--monitor-layout-designer)
8. [Interactive Panels & Commands](#8-interactive-panels--commands)
9. [Window & Workspace Rules](#9-window--workspace-rules)
10. [Persistence & Snapshots](#10-persistence--snapshots)
11. [Customization & Keys Configuration](#11-customization--keys-configuration)
12. [Live Desktop Background & Status Bar (`desktop-bg`)](#12-live-desktop-background--status-bar-desktop-bg)
13. [Platform Notes & Troubleshooting](#13-platform-notes--troubleshooting)

---

## 1. Overview

- **Persistent frames**: Frames exist independently of windows. Closing the last window leaves an empty frame ready for the next client.
- **Off-screen workspace parking**: Switching workspaces parks inactive windows (`(-25000, -25000)` on macOS/Windows, `river_window_v1.hide()` on Linux) instead of triggering Space animations. Native macOS full-screen Spaces are still tracked and cycled.
- **1-to-1 monitor ownership**: Each Physical Monitor and Virtual Monitor owns one distinct workspace, rendered in bottom-to-top z-order: Physical → VMs → pinned windows → Scratchpad.
- **Two-layer state**: Preferences, keybinds, padding, and rules auto-save (`hlwm_user_prefs_v1`); desktop snapshots save and restore on demand per mode (`ALTMETA + F5` / `META + F5..F7`).

---

## 2. Installation & Building

Edit files under `src/` only; never hand-edit generated `.phoenix.js`.

### Shared JS Bundle

Requires Node.js.

```sh
git clone <repo-url> phoenix.js
cd phoenix.js
npm install
./build.sh
ln -sf "$(pwd)/.phoenix.js" ~/.phoenix.js
```

| Command | Effect |
| :--- | :--- |
| `./build.sh` / `npm run build` | Typecheck (`tsc --noEmit`), bundle `src/index.ts` → `.phoenix.js`, syntax-check via `node --check`. |
| `./build.sh --minify` | Build minified `.phoenix.js`. |
| `./build.sh --watch` / `npm run watch` | Rebuild `.phoenix.js` on changes under `src/`. |
| `npm run typecheck` | Run strict `tsc --noEmit` only. |

### Host Binaries

- **macOS**: Install [Phoenix](https://kasper.github.io/phoenix/), grant **Accessibility** permission, and symlink `~/.phoenix.js`. Optional live background helper: `./mac/build.sh --install` (Section 12).
- **Linux (Wayland / River 0.4+ / 0.5+)**: Run `./run_river.sh --build` (builds `.phoenix.js` and `linux/target/release/phoenix-river`, launches River nested or on TTY). Optional HiDPI scale: `./run_river.sh --scale 1.5`.
- **Windows (.NET 10 x64)**: `dotnet build win\PhoenixWin.csproj`; run `phoenix-win.exe`. Reads `%USERPROFILE%\.phoenix.js` or local `.phoenix.js`.

---

## 3. Mental Model

### Modifiers

Logical modifiers are remappable at runtime via `meta` in `ALTMETA + /`.

| Logical Modifier | Default Key |
| :--- | :--- |
| `META` | `Alt` (`Option` on macOS) |
| `ALTMETA` | `Alt + Shift` |
| `CTRL + META` | `Ctrl + Alt` |

In key specs, `m`/`cmd` maps to `Cmd` (macOS), `Win` (Windows), or `Super` (Linux).

### Hierarchy

```
Screen (Physical Display)
 ├── Physical Monitor ──▶ owns 1 Workspace
 ├── Virtual Monitors (VM1+) ──▶ each owns 1 distinct Workspace
 └── Scratchpad ──▶ overlay (tiled splits or floating layer)

Workspace / Scratchpad
 └── Binary Split Tree (horizontal / vertical splits)
      └── Frame (layout: vertical | horizontal | max | grid)
           └── Windows (tiled, tabbed, pseudotiled, shaded)
```

### Modes (`F11`)

- **`META + F11` (`herbstluftwm`, default)**: Single root frame (`vertical`), directional `HJKL` focus/shift, `u`/`o` splits, `Space` layout cycle.
- **`ALTMETA + F11` (`fakeNotionWM`)**: 1/2 vertical split with `max` frames, NotionWM keys (`META + Tab` / `ALTMETA + Tab` left/right or top-level, `META + W` / `ALTMETA + W` down/up sub-level, `META + I` / `ALTMETA + I` split columns/rows moving active window to new frame, `META + O` jump urgent, `META + A/S/D/F` tabs, `META + .`/`,` tab cycle, `META + X` / `ALTMETA + X` (`B`) remove/create root frame, `ALTMETA + N` pull client), and `look_newviolet` styling when `desktop-bg` is enabled.

Both modes share preferences and rules while keeping separate session snapshots.

---

## 4. Keybindings Reference

Default bindings in `herbstluftwm` mode. Press `META + /` for a live, searchable list reflecting the active mode and custom overrides.

### Focus & Movement

| Shortcut | Action |
| :--- | :--- |
| `META + H/J/K/L` (or Arrows) | Focus directionally across windows, frames, and monitors |
| `ALTMETA + H/J/K/L` (or Arrows) | Shift window directionally (or snap floating window to edge) |
| `META + Tab` / `ALTMETA + Tab` | Cycle forward / backward through all windows in active workspace |
| `META + C` | Cycle next tab in active frame |
| `META + G` | Go to window by query (empty + `Enter`/`Tab`: toggle previous window across workspaces) |
| `META + I` (`META + O` in `fakeNotionWM`) | Jump to next urgent / demanding window (background activate, hidden spawn, or title change) |
| `ALTMETA + G` | Pull window by query into active frame |
| `CTRL + META + G` | Send focused window to workspace by query |

### Frames & Layouts

| Shortcut | Action |
| :--- | :--- |
| `META + U` / `META + O` | Split active frame horizontal (bottom) / vertical (right) |
| `META + R` | Remove active frame (windows move to sibling) |
| `CTRL + META + Space` / `ALTMETA + O` | Explode active frame into sub-frames |
| `META + Space` | Cycle frame layout: `vertical` → `horizontal` → `max` → `grid` |
| `CTRL + META + H/J/K/L` | Resize active split (or grow/shrink floating window) |
| `ALTMETA + R` | Enter **Resize Mode** (`HJKL`, `=`, `c` center float, `Ctrl+HJKL` nudge, `Esc`/`Enter` exit) |
| `META + F` / `ALTMETA + F` | Toggle Workspace Zoom / toggle host fullscreen |
| `META + P` | Toggle Pseudotile (preferred size centered/aligned inside tile) |
| `META + Z` | Shade / unshade focused window |

### Workspaces, Scratchpad & Floating

| Shortcut | Action |
| :--- | :--- |
| `META + 1..9, 0` | Switch to workspace `1..10` (repeats back if previous was `WS 11+`) |
| `ALTMETA + 1..9, 0` | Move focused window to workspace `1..10` |
| `META + \`` / `ALTMETA + \`` | Cycle next / previous non-empty workspace and fullscreen Spaces |
| `META + S` | Toggle Scratchpad overlay |
| `ALTMETA + Space` | Move focused window to / from Scratchpad |
| `CTRL + META + F` (`ALTMETA + D` in fakeNotionWM) | Toggle focused window floating ↔ tiled (first detaches tab from its floating group) |
| `ALTMETA + S` | Toggle active workspace or Scratchpad floating (`FLOAT-WS` / `FLOAT-SP`) |
| `ALTMETA + M` / `CTRL + META + M` | LIFO Minimize focused window / Unminimize last window |
| `META + T` / `ALTMETA + T` / `META + N` | Tag window / clear tags / attach tagged windows to active frame |

### Panels, Monitors, Repeat & Master Controls

| Shortcut | Action |
| :--- | :--- |
| `META + /` | Help Overlay (`Space` switches to Command Panel) |
| `ALTMETA + /` | Command Panel (Tab completion, 40-entry `↑`/`↓` history) |
| `CTRL + META + /` | Rules & App Info Panel |
| `META + F8` / `ALTMETA + F8` | Virtual Monitor Menu / Virtualize current workspace (or dock VM) |
| `CTRL + META + F8` | Monitor Layout Designer (draft visual editor for VMs, gap, padding) |
| `META + F9` / `ALTMETA + F9` | Workspace Menu (`cr`, `rm` 11+, rename) / Reset workspace or Scratchpad |
| `CTRL + ALTMETA + K` | App / Window Goto Shortcuts |
| `ALTMETA + .` / `CTRL + META + .` | Repeat last mutating action (`repeat-last`) / last navigation (`repeat-nav`) |
| `ALTMETA + F5` | Save session snapshot |
| `META + F5` / `F6` / `F7` | Restore layouts / place open windows / launch & place closed apps |
| `META + B` / `ALTMETA + U` | Toggle floating Tab Bars / toggle Corner HUD |
| `META + Return` / `META + M` | Launch or focus terminal / run shell command |
| `META + F11` / `ALTMETA + F11` | Switch to `herbstluftwm` / `fakeNotionWM` mode |
| `META + F12` / `ALTMETA + F12` | Pause/Resume WM / toggle Hotkeys Passthrough |

---

## 5. Frames, Splits & Tree Operations

### Frame Layouts (`META + Space` or `set-layout`)

- `vertical` — stack top-to-bottom.
- `horizontal` — tile left-to-right.
- `max` — tabbed stack; inactive tabs are parked off-screen.
- `grid` — balanced 2D grid.

### Tree Transformations (`ALTMETA + /` or `kb`)

| Command | Effect |
| :--- | :--- |
| `rotate` | Rotate workspace split tree 90° clockwise. |
| `mirror <h\|v\|both>` | Flip split tree horizontally, vertically, or both. |
| `transpose` | Flip every split axis (`v` ↔ `h`) in place without reordering leaves. |
| `flip-ratio [stay\|jump]` | Invert active split ratio (`ratio` → `1 - ratio`); `jump` moves focus to opposite child. |
| `swap-sides [stay\|jump]` | Swap active split subtrees while keeping ratio. |
| `root-ratio <cycle\|50\|67\|33\|10..90>` | Cycle or set root split ratio percentage. |
| `layout-preset <full\|half\|third\|middle\|3col>` | Apply split template preserving open windows. |
| `split-focus <left\|right\|top\|bottom>` | Split in direction, focus, and arm the new empty frame. |
| `fast-strip <top\|bottom>` | Create 20% top or bottom strip across workspace. |
| `focus-edge <dir>` / `shift-edge <dir>` | Jump focus or shift active window to outermost frame on edge. |

### Cross-Monitor Directional Focus

`META + H/J/K/L` at an outer frame edge crosses into the adjacent Physical Monitor or Virtual Monitor on the opposite edge.

### Smart Close & Focus Modes

| Command | Effect |
| :--- | :--- |
| `close-or-remove` | Close focused window; if frame is already empty, remove frame. |
| `close-and-remove` | Close focused window and remove frame if it becomes empty. |
| `close-or-kill` (`META + Backspace`) | Polite close on presses 1–2; force-terminate on press 3. |
| `zen` | Toggle distraction-free mode (hides HUD, tab bars, gaps; zooms active window). |
| `expose` | Flatten workspace frames into a single `grid` frame and back. |

---

## 6. Workspaces, Scratchpad & Floating

### Workspaces

- **Base (`1–10`)**: Fixed slots; renaming preserves `WS #:`.
- **Dynamic (`11+`)**: `META + F9` → `cr [name]` creates; `rm [#|name]` removes and moves windows to WS 1.
- **Workspace commands**:
  - `move-ws-follow <next|prev|1..20>` — move focused window and follow (skips workspaces already shown on VMs).
  - `merge-tag <src> [dst]` — move all windows from `<src>` to `[dst]` (default: active workspace).
  - `exec-on-tag <ws|sp> <app_or_cmd>` — one-shot launch onto workspace or Scratchpad (`sp`).

### Scratchpad (`META + S`, `ALTMETA + Space`)

- Toggleable overlay above any workspace (including fullscreen Spaces).
- Supports tiled splits (`vertical`/`horizontal`/`max`/`grid`) and independent floating (`ALTMETA + S` toggles `FLOAT-SP`).
- Toggling off snapshots `floatRect` and parks clients; reopening restores geometry.

### Floating, Pseudotile & Minimize

- **Client float (`CTRL + META + F`)**: Scopes window to floating layer of its workspace/Scratchpad. `floating-focused` toggles focus between floating and tiled layers.
- **Workspace float (`ALTMETA + S`)**: Toggles workspace between tiled and `FLOAT-WS`.
- **Pseudotile (`META + P`)**: Keeps window in its frame using preferred size (`floatRect` / rule `size-p` / 65% tile).
- **Minimize (`ALTMETA + M` / `CTRL + META + M`)**: Parks window and reclaims tile space. Restore LIFO (`unminimize`), FIFO (`unminimize-fifo`), or by query (`META + G`).

---

## 7. Virtual Monitors & Monitor Layout Designer

Virtual Monitors split one physical display into independent tiling surfaces, each owning one distinct workspace.

### VM Menu (`META + F8`)

| Input | Effect |
| :--- | :--- |
| `Enter` / `Tab` (empty) | Toggle focus between Physical monitor and last Virtual Monitor |
| `cr [name]` | Create VM on an unused workspace |
| `<name\|#>` / `physical` | Focus VM or Physical monitor |
| `size <w%> [h%]` / `pos <x%> <y%>` | Resize (20–100%) or reposition (0–80%) focused VM |
| `bind [ws#]` / `unbind` | Bind VM to host workspace (auto-hides & expands Physical when leaving host WS) |
| `keybind [toggle\|show\|hide] [vm] <key>` | Bind global hotkey to VM |
| `hide` / `show` / `rm` / `rename` | Manage VM visibility, lifecycle, and name |

### Quick VM Commands (`ALTMETA + /`)

- `dualhead` — toggle 50/50 Physical + `VM1` split.
- `floatmon` — toggle full-screen sticky floating overlay monitor.
- `vm-preset <cycle|1|2|3>` — switch 1-, 2- (50/50), or 3-monitor layouts.
- `shift-to-monitor <next|prev|0..N>` — move focused window directly to another monitor.

### Monitor Layout Designer (`CTRL + META + F8`)

Draft-only modal (`Enter` applies, `Esc` cancels):

- **Split & arrange**: `u` (H-split), `o` (V-split), `Space` (explode), `r` (remove), `HJKL`/Arrows (focus), `Shift+HJKL` (swap), `Ctrl+HJKL` (resize), `=` (50/50), `0` (reset to Physical 100%).
- **Pinning & floating**: `p` (content-pin VM `[P]`), `t` (tag-bind VM `[T#]`), `f` (float VM).
- **Gaps & padding**: `g` cycles global gap (`0 → 6 → 12 → 24px`); `Shift+P` cycles padding presets (`40/0/0/0 → 52/12/12/12 → 64/24/24/24 → 80/40/40/40` T/R/B/L); `Backspace` clears selected monitor padding (`0/0/0/0`).

---

## 8. Interactive Panels & Commands

While an input panel is open, managed WM hotkeys suspend so typing passes through; double-tap shortcuts (`META + G`, `META + F8`, `META + F9`) remain active.

On Wayland (`phoenix-river`), input modals support a cursor caret, `Shift`-selection highlight, `Home`/`End`, `Ctrl+Left`/`Right`/`W`/`Backspace` word editing, `Ctrl+A`/`C`/`X`/`V`/`K`/`U`, and key repeat.

### Help Overlay (`META + /`)

Lists active-mode bindings, overrides, app shortcuts, and VM keybinds. Type to filter; `Space` switches to Command Panel.

### Command Panel (`ALTMETA + /`)

Runs any action in `KEYBIND_ACTIONS` or built-in command, with Tab completion and 40-entry `↑`/`↓` history:

- `gap <toggle|+|-|0..40>` — toggle, step ±2px, or set global gap (`CONFIG.GAP`, auto-saved).
- `pad <all|v h|t v b|t r b l [barT [barB]]|edge [+/-]px|focus|clear>` — set per-monitor edge padding and optional WS bar top/bottom extension (`barT`, `barB`, or `edge` = `bar_top`/`bar_bottom`, 0..200px; `header_top`/`header_bottom` also accepted). `barT` and `barB` extend the WS bar height above/below its content strip and allocate `barT + barB` in addition to existing padding/bar reservation (e.g. `pad 18 0 0 0 18 0`, `pad 0 0 0 0 0 18`, `pad 18 0 0 0 9 9` to keep clicks away from auto-hidden macOS menubar or Windows taskbar). Auto-saved per physical screen in `physicalPads`; sets `vm.pad` when focused on a VM.
- `header-type [<top_bar_active[_msplit]|top_bar_floating_above[_msplit]|top_bar_floating_below[_msplit]|top_bar_overwrite[_msplit]|msplit|ws_bar|hud_bar|auto>]` — set tab header placement (auto-saved; bare `header-type` reports current value). The `_msplit` variant (or `header-type <type> msplit`, or bare `header-type msplit` to toggle on the active `top_bar_*` mode) renders top-row splits and floats in the top bar while keeping clickable per-frame tab headers on each split below top.
- `header-pad [<top [bottom]>|top [+/-]px|bottom [+/-]px|clear]` — set `fakeNotionWM` tab header and top header strip top/bottom padding (0..200px, auto-saved per physical screen in `physicalPads`; bare `header-pad` reports current `HT`/`HB`). Extends `top_bar_active`, `top_bar_overwrite`, `top_bar_floating_above`, and `top_bar_floating_below` (and their `_msplit` variants) above/below their content rows and reserves top clearance (`top`) + below-strip spacing (`bottom`) for tiled frame tab strips and `hud_bar` headers (e.g. `header-pad 18` or `header-pad 18 4` to keep clicks clear of auto-hidden macOS menubar). `bottom` spacing also applies below `herbstluftwm` `desktop-bg` title bars.
- `title-when [<always|multiple_tabs|one_tab|never|toggle>]` — set when `herbstluftwm` client title/tab bars render on `desktop-bg` (default `always`, auto-saved; bare `title-when` reports current value; `META + B` toggles between `never` and active setting when `desktop-bg` is on). `always`: per-window `20px` title bar above every tiled client in `vertical`/`horizontal`/`grid` (hugging pseudotiled client rects) and shared `tabbed_max` bar on `max` frames (empty frames show frame rims only); `multiple_tabs`: `max` frames with `>= 2` windows; `one_tab`: `max` frames with `>= 1` window; `never`: off.
- `float-placement [<client|cascade|toggle>]` — set floating layer geometry mode (default `client`, auto-saved; bare `float-placement` toggles). `client` (`none`/`keep`/`off`): keeps each window's client-requested size and position without resizing or cascading (matching `herbstluftwm`). `cascade` (`auto`/`on`): cascades newly floated windows at `62-72%` bounds with `+28px` step offset.
- `spawn <command>` — execute shell command asynchronously (`sh -c` / `cmd.exe /c`).
- `desktop-bg <toggle|on|off>` — toggle live desktop background & status bar (Section 12).
- `wallpaper [<on|off|toggle>]` — toggle transparent desktop wallpaper passthrough on `desktop-bg` (default `off`, auto-saved; bare `wallpaper` toggles). Exposes the real OS desktop wallpaper behind frames while keeping bars, headers, frame rims, and title/tab strips opaque. On Linux/Wayland, run any wallpaper daemon (`swaybg`, `swww`, `wbg`, `hyprpaper`).
- `theme [<name|dynamic [auto|accent|wallpaper|window]|next|prev|default>]` — switch active `desktop-bg` color theme for the current WM mode (auto-saved per mode; bare `theme` cycles; `look_` prefix accepted in `fakeNotionWM`; `theme dark|light|toggle` / `system-theme` still switches OS dark/light mode).
  - `herbstluftwm`: `default` (official `share/autostart`: `#5A8E3A`/`#345F0C`), `nord`, `gruvbox`, `dracula`, `solarized`, `amber`, `monochrome`, `dynamic`.
  - `fakeNotionWM` (all 11 official `look_*.lua` palettes + `dynamic`): `newviolet` (default), `brownsteel`, `clean`, `cleanios`, `cleanviolet`, `dusky`, `greenlight`, `greyviolet`, `ios`, `paper`, `simpleblue`, `dynamic`.
- `dynamic-theme [<auto|accent|wallpaper|window>]` — set accent source for `theme dynamic` (default `auto`, auto-saved; activating selects `dynamic` theme for the current mode).
  - `auto` (default): desktop wallpaper dominant color with OS accent fallback + OS dark/light polarity (zero permissions on macOS/Windows).
  - `accent`: OS system accent color (`NSColor.controlAccentColor` / Windows DWM `AccentColor` / Linux `gsettings`).
  - `wallpaper`: dominant color from current desktop wallpaper (`ScreenCaptureKit` / `NSWorkspace.desktopImageURL` / Windows `WallPaper` / Linux `swww` or `$PHOENIX_WALLPAPER`).
  - `window`: live content-band sample of focused window (throttled; macOS uses `ScreenCaptureKit` and requires Screen Recording permission, Windows uses `CopyFromScreen`, Linux uses `grim`).
- `demand-auto-jump <none|all|activate|spawn|title|+flag|-flag>` — auto-jump immediately to demanding windows matching selected flags (default `activate`, auto-saved; supports multiple flags e.g. `demand-auto-jump activate spawn` or `+title`).
- `wm-mode <hlwm|fakenotion>` — switch WM mode.
- `kb` / `keybind` and `ukb` / `unkeybind` — manage key overrides (Section 11).
- `meta` — remap `META` / `ALTMETA` (Section 11).
- `rule` / `unrule` / `apply` / `unapply` / `autoapply` — manage rules (Section 9).
- `rl` / `rv` / `rf` / `r` — restore layouts / VMs / open windows / all.
- `debug` — inspect startup timing + topic trace (`Enter` copies to clipboard).
- `debug on|off [topic ...]` — toggle diagnostic topics (`route` `focus` `cycle` `float` `close` `layout`, or `all`; default all off, auto-saved). Lines carry `+[secs]s[H|F]` stamps and append to `/tmp/phoenix-hlwm-debug.log` (rotated past 2MB to `.prev`; readable by any process, never locked).
- `debug status|clear|flush` — show topic flags, clear memory trace + truncate log file, force-flush pending lines.
- `debug audit` — diff OS-visible windows against the model; names `ORPHAN` windows (manageable + visible + no location) with per-app counts, plus `STALE` model tabs pointing at dead handles. Works with all topics off; always written to the report and log file.
- `re` / `quit` — reload configuration or quit WM host.

### Repeat Commands

- `ALTMETA + .` (`repeat-last`): repeats last mutating action.
- `CTRL + META + .` (`repeat-nav`): repeats last navigation action.
- HUD bottom status line displays `<last_nav> | <last_action>`.

---

## 9. Window & Workspace Rules

Open the **Rules & App Info Panel** with `CTRL + META + /`. Displays focused window (`app`, `class`, `bundle_id`, `title`, `location`, `pid`, `hash`, `state`, `frame`, matched rules) and workspace metadata above rules and Tab-completed syntax help.

### Commands

| Command | Effect |
| :--- | :--- |
| `rule <match> <attrs...>` | Add or merge Window Rule (tokens in any order) |
| `rule ws[=<#\|sp\|*>] <attrs...>` | Add or merge Workspace Rule |
| `unrule <#\|w#\|match> [attrs...\|clear]` | Remove specific attribute(s), or entire rule with `clear` |
| `apply [#\|w#\|match]` | Apply rules to open windows/workspaces now |
| `unapply [#\|w#\|match]` | Revert rule effects using pre-rule snapshots |
| `autoapply [on\|off\|toggle]` | Toggle auto-application on open, startup, and new workspaces |
| `clear` | Remove all window and workspace rules |

### Window Rule Matchers

- **Shorthands (from focused window)**: `class` (`app`), `title`, `bundle_id`, `class/title`, `bundle_id/title`.
- **Explicit**: `class=<val>` (`app=<val>`), `bundle_id=<val>` (`bundle=<val>`) use exact case-insensitive match (or `/regex/i`); `title="<val>"` uses case-insensitive substring match (or `/regex/i`).

### Window Rule Attributes

| Attribute | Values / Behavior |
| :--- | :--- |
| `tag=<ws\|sp>` | Target workspace (`1..N`, name) or Scratchpad (`sp`) |
| `floating=on\|off` | Float or force-tile |
| `pseudotile=on\|off` | Enable/disable pseudotiling |
| `pin=on\|off` | Sticky floating across workspaces |
| `scratchpad=on\|off` | Route into Scratchpad |
| `shade=on\|off` | Start shaded/unshaded |
| `size`, `size-f`, `size-p` | `900x600`, `60%x70%`, `50%`, or bare (live `WxH`). `size-f` = float/pin; `size-p` = pseudotile; `size` = both |
| `pos`, `pos-f`, `pos-p` | `center`, edges/corners, `20%,15%`, `100,80`, or bare (live `x,y`). `pos-f` = float; `pos-p` = pseudotile; `pos` = both |
| `geom` | Bare shorthand capturing live `size` and `pos` |
| `focus=on\|off` | Focus window when opened |
| `switchtag=on\|off` | Switch to `tag=<ws>` when opened |
| `manage=on\|off` | `off` ignores window completely |
| `once=on\|off` | Delete rule after first match |
| `keys_inactive=on\|off\|<keys>` (`keys-inactive=`) | Disable all (`on`) or comma-separated keys while window is focused (see [Section 11](#per-app-key-disabling--exemptions-keys_inactive--keys_panel_enable)) |
| `keys_panel_enable=all\|off\|<list>` (`keys-panel-enable=`) | Keep specified panels (`help,command,rules,...`) or key specs active during `keys_inactive` |

Geometry attributes (`size*`, `pos*`) are reactive and take effect whenever a window enters float, pin, `FLOAT-WS`, `FLOAT-SP`, or pseudotile.

### Workspace Rule Attributes

| Attribute | Values / Behavior |
| :--- | :--- |
| `preset=<name>` | `full`, `half`, `third`, `middle`, `3col` |
| `layout=<algo>` | `vertical`, `horizontal`, `max`, `grid` |
| `ratio=<10..90>` | Root split ratio % |
| `floating=on\|off` (`ws-float=`) | Default floating state |

`ws=*` sets global workspace defaults (excluding Scratchpad); specific `ws=<#>` rules override it.

```text
rule class/title pin=on size-f=30%x30% pos-f=bottom-right
rule bundle_id tag=2 switchtag=on
rule class=Obsidian pseudotile=on size-p=80%x85% pos-p=center
rule class=Calculator floating=on size pos
rule class="VirtualBox" keys_inactive=on
rule ws=2 preset=half layout=max ratio=67
rule sp floating=on
```

---

## 10. Persistence & Snapshots

### Auto-Saved Preferences (`hlwm_user_prefs_v1`)

Saved on change and loaded automatically at startup:

- `META` / `ALTMETA` modifiers
- Window Rules, Workspace Rules, and `autoapply`
- Key overrides (`kb` / `ukb`) and App/Window shortcuts (`CTRL + ALTMETA + K`)
- `hudVisible`, `desktopBg`, `showFrameTabBars`, `gap`, per-screen `physicalPads`
- Active mode (`herbstluftwm` vs `fakeNotionWM`) and 40-entry Command Panel history

### Manual Session Snapshots (`ALTMETA + F5` / `META + F5..F7`)

Stored separately per mode (`hlwm_saved_*` vs `fakenotion_saved_*`); never auto-restored at startup:

- `ALTMETA + F5`: Save workspaces (`1..N`, `ws.floating`, `sp.floating`), VMs (`box`, `pad`, `pinned`, `boundWsIndex`, VM keybinds), `monitorTree`, `gap`, `pseudotiled`, `floatRect`, and window placements.
- `META + F5` (`rl`): Restore layouts, VMs, padding, and gaps.
- `META + F6` (`rf`): Place currently open windows into saved frames.
- `META + F7`: Launch closed apps and place them into saved frames.
- `r` (`ALTMETA + /`): Restore layouts, open windows, and closed apps together.

---

## 11. Customization & Keys Configuration

All runtime key configuration (`meta`, `kb`/`ukb`, window shortcuts, `keys_inactive` rules) auto-saves to `hlwm_user_prefs_v1` and takes effect immediately without restarting. Press `META + /` to inspect active bindings and override indices (`#`).

### Key Spec Syntax

Used by `kb`, `ukb`, `keys_inactive`, `keys_panel_enable`, App/Window shortcuts, and VM keybinds.

- **Format**: `[mod-][mod-]<key>` (case-insensitive; `-` or `+` separators; optional `<...>` angle brackets). Modifier-less keys are valid (`f13`, `home`, `-`).
- **Canonical form**: modifiers ordered `c-a-s-m-<key>` (e.g. `c-a-space`, `a-s-j`, `m-1`).

| Modifier Token | Meaning |
| :--- | :--- |
| `c`, `ctrl`, `control` | Control |
| `a`, `alt`, `opt`, `option` | Alt (`Option` on macOS) |
| `s`, `shift` | Shift |
| `m`, `cmd`, `command`, `super` | Cmd (macOS), Win (Windows), Super (Linux) |
| `meta`, `mod` | Current `META` modifier set (tracks `meta` remaps dynamically) |
| `altmeta`, `altmod` | Current `ALTMETA` modifier set (tracks `meta` remaps dynamically) |

| Key Alias | Canonical Key |
| :--- | :--- |
| `cr`, `enter`, `ret`, `return` | `return` |
| `esc`, `escape` | `escape` |
| `bs`, `backspace` | `delete` |
| `del` | `forwardDelete` |
| `spc`, `space` | `space` |
| `tab`, `left`, `right`, `up`, `down`, `home`, `end` | (same) |
| `pageup`, `pgup` / `pagedown`, `pgdn` | `pageUp` / `pageDown` |
| `help`, `insert` | `help` |
| `grave`, `backtick` | `` ` `` |
| `minus`, `dash`, trailing `--` (e.g. `c--`) | `-` |
| `equal`, `plus` | `=` |
| `comma`, `period`/`dot`, `slash`, `backslash` | `,`, `.`, `/`, `\` |
| `f1`..`f19` | Function keys |
| `keypad0`..`keypad9`, `keypadenter`, `keypadclear`, `keypadequals`, `keypaddivide`, `keypadmultiply`, `keypadminus`, `keypadplus`, `keypaddecimal` | Keypad keys |
| Any single character (`a`, `1`, `[`, `§`, ...) | Literal key |

### Remapping `META` / `ALTMETA` (`meta`)

Defaults: `META = Alt` (`['alt']`), `ALTMETA = Alt + Shift` (`['alt', 'shift']`). Run in `ALTMETA + /`:

| Command | Effect |
| :--- | :--- |
| `meta` | Show current `META` and `ALTMETA` |
| `meta <mods>` | Set `META`; auto-derives `ALTMETA = META + Shift` |
| `meta <meta_mods> <altmeta_mods>` | Set `META` and `ALTMETA` explicitly |
| `meta altmeta <mods>` (`altmod`) | Change `ALTMETA` only |
| `meta reset` | Restore defaults (`Alt` / `Alt + Shift`) |

```text
meta c-a            # META = Ctrl+Alt, ALTMETA = Ctrl+Alt+Shift
meta c-a-m          # META = Ctrl+Alt+Cmd, ALTMETA = Ctrl+Alt+Cmd+Shift
meta a c-s          # Explicit META = Alt, ALTMETA = Ctrl+Shift
meta altmeta m-s    # Change ALTMETA only
meta reset          # Restore Alt / Alt+Shift
```

Overrides defined with symbolic `meta-` / `altmeta-` specs automatically follow `meta` changes.

### Custom Key Overrides (`kb` / `ukb`)

Aliases: `keybind` (`kb`), `unkeybind` (`ukb`). Run in `ALTMETA + /` (Tab-completes all action names and options):

| Command | Effect |
| :--- | :--- |
| `kb <key> <action> [args...]` | Bind `<key>` to `<action>` (key-first; supports multi-word args) |
| `kb <action> [arg] <key>` | Bind `<action>` to `<key>` (action-first shorthand; same as `kb add`) |
| `kb rebind <old_key> <new_key>` | Move built-in binding from `<old_key>` to `<new_key>` |
| `kb add <src_key> <new_key>` | Duplicate built-in binding from `<src_key>` onto `<new_key>` |
| `ukb <key>` | Remove custom override on `<key>`, or disable built-in binding on `<key>` |
| `ukb <#> [# ...]` | Remove override(s) by 1-based `#` shown in `META + /` |
| `kb reset` (`kb clear`) | Remove all overrides and restore defaults |

```text
kb zoom m-z                               # Action-first binding
kb focus left a-left                      # Action with option
kb meta-z zen                             # Symbolic META modifier (follows `meta` remaps)
kb a-3 spawn grim "$HOME/Pictures/$(date +%Y-%m-%d-%H%M%S).png"  # Key-first shell command
kb rebind a-r a-x                         # Move built-in shortcut
kb add a-space c-space                    # Duplicate built-in shortcut
ukb a-r                                   # Disable built-in or remove custom binding
ukb 1 2                                   # Remove overrides #1 and #2
kb reset                                  # Clear all overrides
```

Common bindable actions (full catalog via Tab completion in `ALTMETA + /` or `KEYBIND_ACTIONS` in `src/keybindings.ts`):
`focus`, `shift`, `resize`, `split`, `explode`, `remove`, `close-or-remove`, `close-and-remove`, `close-or-kill`, `rotate`, `transpose`, `flip-ratio`, `swap-sides`, `mirror`, `set-layout`, `cycle-layout`, `layout-preset`, `root-ratio`, `fast-strip`, `gap`, `pad`, `header-pad`, `title-when`, `float-placement`, `wallpaper`, `theme`, `dynamic-theme`, `zoom`, `fullscreen`, `float`, `float-restore`, `tile-restore`, `geom-tile-restore`, `workspace-float`, `workspace-float-restore`, `workspace-tile-restore`, `pseudotile`, `shade`, `minimize`, `unminimize`, `unminimize-fifo`, `zen`, `expose`, `scratchpad`, `scratchpad-move`, `use-ws`, `move-ws`, `move-ws-follow`, `merge-tag`, `cycle-ws`, `cycle-monitor`, `dualhead`, `floatmon`, `vm-preset`, `shift-to-monitor`, `spawn`, `terminal`, `shell`, `rule`, `unrule`, `exec-on-tag`, `repeat-last`, `repeat-nav`, `pause`, `passthrough`, `wm-mode`, `reload`, `quit`.

### Per-App Key Disabling & Exemptions (`keys_inactive` / `keys_panel_enable`)

Disable WM hotkeys automatically while matching windows are focused via `rule` (`ALTMETA + /` or `CTRL + META + /`):

- **`keys_inactive`** (aliases: `keys-inactive`, `keysinactive`, `passthrough`):
  - `on` (or bare `keys_inactive`): disable all managed hotkeys while focused.
  - `off`: re-enable hotkeys (overrides an earlier matching rule).
  - `<item1>,<item2>,...`: disable only listed key groups and/or key specs (e.g. `nav,split`, `a-h,a-j`, `meta-space`).
- **`keys_panel_enable`** (aliases: `keys-panel-enable`, `keyspanelenable`, `panel_enable`, `panel-enable`, `keys_enable`, `keys-enable`):
  - `all` (or bare `keys_panel_enable`): keep all interactive panels active during `keys_inactive`.
  - `off`: no exemptions.
  - `<item1>,<item2>,...`: comma-separated panel names, key groups, and/or key specs (`meta-h`, `a-l`).
  - Panel names: `help`, `command` (`cmd`, `command-panel`), `rules` (`rule`, `rules-panel`), `goto`, `pull`, `send` (`send-ws`), `vm` (`vm-menu`), `ws` (`ws-menu`), `keybind` (`kb`, `window-keybind`), `shell`.
  - Key groups (accepted in both `keys_inactive` and `keys_panel_enable`; track `meta` remaps and `kb` overrides):
    - `nav` (`focus`): directional focus (`META + H/J/K/L`, `META + Arrows`)
    - `split`: frame splits (`META + U/O` in `hlwm`; `META/ALTMETA + I` in `fnwm`)
    - `move` (`shift`): directional shift (`ALTMETA + H/J/K/L`, `ALTMETA + Arrows`)
    - `resize`: directional resize (`CTRL + META + H/J/K/L`, `CTRL + META + Arrows`) and Resize Mode (`ALTMETA + R` / `META + R`)

```text
rule class="VirtualBox" keys-inactive=on
rule class="VirtualBox" keys-inactive=on keys-panel-enable=all,nav,split,move,resize
rule class="Code" keys-inactive=a-h,a-j,a-k,a-l
rule class="Remote Desktop" keys-inactive=on keys-panel-enable=help,command,nav,resize
```

For temporary global overrides without a rule: `ALTMETA + F12` (`passthrough`) passes all managed hotkeys through; `META + F12` (`pause`) pauses layout management.

### App / Window Goto Shortcuts (`CTRL + ALTMETA + K`)

Bind jump hotkeys to specific windows or app classes. Sharing one key across multiple entries cycles through matching windows on repeated presses.

| Input in `CTRL + ALTMETA + K` | Effect |
| :--- | :--- |
| `<key>` (or `kb <key>`) | Bind `<key>` to focused window |
| `class <key>` / `<key> class` | Bind `<key>` to focused window's app class |
| `rm <#> [# ...]` | Remove shortcut(s) by 1-based `#` |
| `rm <key> [app]` / `rm <app>` | Remove matching shortcut(s) |
| `rm class [key\|app]` | Remove class shortcut(s) (`rm class` removes all class binds) |
| `clear` | Remove all app/window shortcuts |

`rm` aliases: `del`, `delete`, `unbind`, `ukb`, `unkeybind`.

### Per-VM Keybinds (`META + F8`)

Inside VM Menu (`META + F8`): `keybind [toggle|show|hide] [vm] <key>` binds a global hotkey (same key spec syntax) to a Virtual Monitor (default action: `toggle`). Saved with VM snapshots (`ALTMETA + F5`).

### Source-Level Defaults

To change compile-time defaults before building (`./build.sh`):

- Default `META` / `ALTMETA`: `DEFAULT_META` and `DEFAULT_ALTMETA` in `src/config.ts`.
- Built-in bindings and action catalog: `KEYBIND_ACTIONS` and mode registrations in `src/keybindings.ts`.

---

## 12. Live Desktop Background & Status Bar (`desktop-bg`)

Renders a live desktop backdrop and `18px` status bar directly from `.phoenix.js` (`Phoenix.publishHud`, zero WM policy in native host code):

- **`herbstluftwm` mode (`META + F11`)**: `#5A8E3A` backdrop, `1px` outer + `5px` inner hollow frame rims (`focused_if_multiple`), `20px` `herbstluftwm` client title/tab bars (`#345F0C`/`#789161` active, `#2B4F0A`/`#6C8257` active-frame inactive tab, `#323232`/`#606060` normal, `#1F1F1F` normal-frame inactive tab, `#7811A1`/`#9A65B0` urgent; per-window above each tile in `vertical`/`horizontal`/`grid`, shared `tabbed_max` bar on `max` frames, rim-only empty frames; controlled by `title-when`), and `18px` `#101010` `panel.sh` **top** bar (workspace tags `#`/`+`/`:`/`.`, active title, momentary float/SP overlay tabs, `HH:MM, YYYY-MM-DD`). Active/unfocused window borders on Linux: `#345F0Cef` / `#323232dd`.
- **`fakeNotionWM` mode (`ALTMETA + F11`)**: `#1C1C22` `look_newviolet` backdrop, beveled segmented per-frame tab strips (`20px` reserved above clients), `18px` `#1C1C22` **bottom** bar (`bottom: 18` auto-reserved), floating tab bar for visible Scratchpad, and `#666699ff` / `#3f3f52dd` window borders on Linux.

### Toggling, Wallpaper & Themes

```text
desktop-bg on       # Enable backdrop, tab strips, and status bar (auto-starts daemon on macOS)
desktop-bg off      # Hide surfaces (stops daemon on macOS)
desktop-bg toggle   # Toggle on/off

wallpaper on        # Transparent desktop backdrop (OS wallpaper shows through; bars/headers stay opaque)
wallpaper off       # Solid theme backdrop color (default)
wallpaper toggle    # Toggle wallpaper passthrough

theme <name>        # Switch active mode theme (dynamic|next|prev|default also supported)
dynamic-theme <src> # Dynamic accent source: auto (default), accent, wallpaper, window
```

- **Persistence**: `hlwm_user_prefs_v1` (`desktopBg`, `bgWallpaper`, `hlwmTheme`, `fnwmTheme`, `dynamicThemeSource`). `desktopBg` defaults to `on` on Linux, `off` on Windows and macOS; `bgWallpaper` defaults to `off`; `dynamicThemeSource` defaults to `auto` (wallpaper with OS accent fallback).
- **`herbstluftwm` themes**: `default` (official `share/autostart`), `nord`, `gruvbox`, `dracula`, `solarized`, `amber`, `monochrome`, `dynamic`.
- **`fakeNotionWM` themes** (official `look_*.lua` + `dynamic`): `newviolet` (default), `brownsteel`, `clean`, `cleanios`, `cleanviolet`, `dusky`, `greenlight`, `greyviolet`, `ios`, `paper`, `simpleblue`, `dynamic`.
- **Wallpaper notes**: macOS uses transparent `NSWindow` at `kCGDesktopWindowLevel + 1`; Windows uses `TransparencyKey` chroma-key on `DesktopBgForm` (keeping GDI bars/headers opaque); Linux uses transparent `ARGB8888` `Layer::Background` (requires a Wayland wallpaper daemon such as `swaybg`, `swww`, `wbg`, or `hyprpaper`).

### Clickable HUD & Mouse Gestures

Available when `desktop-bg on` is enabled (macOS, Windows, Linux).

**Click gestures**

| Gesture | Target | Action |
|---|---|---|
| Left-click | Workspace pill (`1`, `2`, ...) | Switch to workspace |
| Left-click | `SP:<N>` badge | Toggle Scratchpad |
| Left-click | `VM:<N>` / `VM` | Open Virtual Monitor menu (`META + F8`) |
| Left-click | `⧉<N>` badge | Cycle visible floating windows |
| Left-click | `?` / `:` / `R` / `G` / `WS` / `MON` / `KB` / `$` / `HUD` / `BG` / `D/L` | Open Help, Command, Rules, Go To Window, Workspace Menu, Monitor Layout, App/Window Shortcuts, Shell panel, toggle HUD Overlay, kill/reload Desktop BG, or toggle system dark/light theme |
| Left-click | Frame tab / floating tab / empty frame | Focus tab or arm empty frame |
| Right-click | Overlapping stacked header tabs | Cycle through stacked rows |

**Drag-and-drop gestures** (`>= 5px` drag threshold)

Drag sources:
- `fnwm`: any tiled frame 20px tab strip, any floating/header tab bar, or the active window title in the bar.
- `hlwm`: any tiled client/tab 20px title bar, the active window title in the top bar, or any floating/header tab bar.

| Gesture | Source -> Drop Target | Behavior (`fnwm` / `hlwm`) |
|---|---|---|
| Reorder tabs | Tab -> another slot in same frame strip | Reorders `frame.tabs[]` (`fnwm`: tab order; `hlwm`: pane/tab order) |
| Frame -> frame / tiled client | Tab or title -> any tiled frame or tiled client window | Moves window into target tiled frame (`fnwm`: adds tab at hovered slot; `hlwm`: tiles/stacks per target frame layout) |
| Tile -> existing float | Tab or title -> existing floating tab bar or floating client window body (with or without `Shift`) | `fnwm`: attaches into that `WFloatFrame` (single floating group, tabs side-by-side); `hlwm`: floats window alongside it |
| Tile -> new float (centered) | Tab or title -> `⧉<N>` badge | `fnwm`: creates new `WFloatFrame`; `hlwm`: moves to `STATE.floating` |
| Tile -> float at point | `Shift` or `Alt` (`Option` on macOS) + drop on tiled area / empty space | Floats window centered at drop point (`WFloatFrame` in `fnwm`, `STATE.floating` in `hlwm`) |
| Reposition float | Single-tab float -> `Shift`/`Alt` (`Option`) + drop at point | Moves floating frame/window to drop point |
| Float -> tile | Floating tab -> any tiled frame or tiled client window | Detaches from float (removing empty `WFloatFrame`) and tiles into target frame |
| Tab -> workspace | Tab or title -> workspace pill (`1`, `2`, ...) | Moves window to target workspace without switching away |
| Tab -> Scratchpad | Tab or title -> `SP:<N>` badge | Moves window into Scratchpad |
| Cancel drag | Drop back on same tab/slot | No-op |

### Linux (`phoenix-river` on River 0.4+ / 0.5+)

Rendered in-process via `zwlr_layer_shell_v1` (`Layer::Background` + `Layer::Top`), with an in-memory snapshot mirror at `$XDG_RUNTIME_DIR/phoenix-river-hud.json` for external tools such as [scripts/hlwm-bg.mjs](scripts/hlwm-bg.mjs).

```sh
# Build .phoenix.js + release phoenix-river and launch River (nested or TTY)
./run_river.sh --build

# Fractional/integer HiDPI scale (1.25, 1.5, 2, ...)
./run_river.sh --scale 1.5
```

Manual build & test:

```sh
npm run build
cargo test --manifest-path linux/Cargo.toml
cargo build --manifest-path linux/Cargo.toml --release
river -c "./linux/target/release/phoenix-river --config $(pwd)/.phoenix.js --debug"
```

Options for `./run_river.sh`: `--build`, `--release` (default), `--debug-build`, `--scale <factor>`, `--config <path>`, `--attach <display>`. `run_river.sh` automatically rebuilds `.phoenix.js` or `phoenix-river` if `src/` or `linux/` has newer changes.

Optional Kitty wallpaper panel:

```sh
kitten panel --edge=background -o background=#5A8E3A -o font_size=11 \
  node "$(pwd)/scripts/hlwm-bg.mjs"
```

### Windows (`phoenix-win`)

Rendered in-process via `DesktopBgForm` (`HWND_BOTTOM`, click-through) and `TopBarForm` (`18px`, `TopMost`), zero disk writes. Requires .NET 10 SDK (x64 Windows) and Node.js:

```powershell
npm run build
dotnet build win\PhoenixWin.csproj
dotnet test win\tests\PhoenixWin.Tests
# Optional single-file exe (requires .NET 10 Desktop Runtime):
dotnet publish win\PhoenixWin.csproj -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true

.\win\bin\Debug\net10.0-windows\phoenix-win.exe
```

Enable at runtime via `ALTMETA + /` → `desktop-bg on`.

### macOS (`phoenix-hlwm-bg` for `Phoenix.app`)

Rendered by a standalone Swift/AppKit daemon (`mac/phoenix-hlwm-bg`, `NSWindow` at `kCGDesktopWindowLevel + 1`) receiving snapshots over `/tmp/phoenix-hlwm-hud.sock` with zero changes to `Phoenix.app`. Requires Xcode Command Line Tools (`swiftc`):

```sh
npm run build
./mac/build.sh --install    # Builds and installs to ~/.local/bin/phoenix-hlwm-bg
```

- **Automatic**: With `phoenix-hlwm-bg` on `$PATH` (or `~/.local/bin`), `ALTMETA + /` → `desktop-bg on` launches the daemon and `desktop-bg off` stops it; it also exits automatically when `Phoenix.app` quits.
- **Manual / flags**: `./mac/build/phoenix-hlwm-bg [--bar|--no-bar] [--no-phoenix-watch]` (`--no-bar` keeps only background frames/tab strips below the macOS menu bar).

---

## 13. Platform Notes & Troubleshooting

- **macOS — Accessibility**: Toggle Phoenix off and back on under *System Settings → Privacy & Security → Accessibility* after macOS or Phoenix updates if window movement stops.
- **macOS — Native tabs (`Cmd+T` / `Cmd+W`)**: `NSWindowTabGroup` apps (Finder, Safari, Ghostty, Terminal) merge into one tracked tile; Firefox, Chrome, VS Code, and Electron stay independent per `Cmd+N` window.
- **macOS — Startup latency**: Run `debug` in `ALTMETA + /` (`Enter` copies timing). JS load takes ~20ms; multi-second delays stem from Phoenix `PHAXObserver` attaching to unresponsive/App-Nap apps.
- **Linux — HiDPI & VT switching**: Pass `--scale <factor>` (`phoenix-river --scale 1.5` or `./run_river.sh --scale 1.5`) so scale re-applies across VT switches and `Xft.dpi` syncs for XWayland. `run_river.sh` sets `XKB_DEFAULT_OPTIONS=srvrkeys:none` so `CTRL + META + F-keys` reach `phoenix-river` instead of switching TTYs (`sudo chvt <N>` switches manually if needed). `quit` invokes `river_window_manager_v1.exit_session()`.
- **Windows — Logging & recovery**: Pass `--debug` to `phoenix-win.exe` for verbose `phoenix-win.log` diagnostics under `%APPDATA%\phoenix-win\`. Parked windows are tracked in a crash-recovery ledger and restored on startup if `phoenix-win` terminates uncleanly.
- **In-session window restore**:
  - `float-restore`: Floats the focused tiled window back to its pre-WM `initialRect`, or refloats an already-floating window back to its `initialRect` (same geometry as `restore.sh` / `restore.cmd`).
  - `tile-restore`: Returns the focused floating window back to its saved `returnPlacement` tiled frame (or active tiled frame).
  - `geom-tile-restore`: Clears shade/pseudotile on the focused tiled window and re-applies its exact tiled frame geometry.
  - `workspace-float-restore`: Switches the active workspace (or focused Scratchpad) to floating mode (`ws.floating = true`) and restores every window in it to its pre-WM `initialRect`.
  - `workspace-tile-restore`: Switches the active workspace (or focused Scratchpad) back to tiling mode (`ws.floating = false`) and re-tiles all its floating frames and per-client floating windows.
- **Exit restore**: On first registration each window's pre-WM `x, y, width, height` is recorded (`initialRect`) and persisted to `hlwm_window_restore_ledger_v1` in host storage (`active: true`). `quit`, `Event willTerminate`, Windows tray Exit, and `phoenix-river` SIGINT/SIGTERM restore every tracked window (parked, shaded, WM-minimized included) to that rect, clamped to connected screens, then set `active: false`. `phoenix-win` additionally keeps `%APPDATA%\phoenix-win\window_restore_ledger.json` (native Win32 rects) and replays it on next startup after a crash. Reload preserves the original rects.
- **`restore.sh` / `restore.cmd`**: Standalone, no Phoenix process required. Reads the ledger from disk, restores matched windows (by pid+title, app+title, single-window app), and rescues unmatched parked (corner sliver, `<= -10000`) or shaded windows to the main screen.
  - `./restore.sh [--stop] [--dry-run|-n] [--storage <path>] [-v]` — macOS: JXA via System Events (terminal needs Accessibility); storage `~/Library/Application Support/Phoenix/storage.json`. Linux: `phoenix-river --restore` under River, else `wmctrl` on X11; storage `$XDG_CONFIG_HOME/phoenix-river/storage.json`.
  - `restore.cmd [--stop] [--dry-run|-n] [--data-dir <dir>] [-v]` — Windows: embedded PowerShell + Win32; reads `window_restore_ledger.json`, `parked_ledger.json`, `storage.json` under `%APPDATA%\phoenix-win`.
  - `--stop` quits the running host first so it does not re-tile.
- **Pause / Passthrough**: `ALTMETA + F12` passes all managed hotkeys through temporarily (or use `rule class=<App> keys_inactive=on`); `META + F12` pauses window management without altering frames.
