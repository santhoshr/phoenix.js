# AGENTS.md — NotionWM for Phoenix (`.phoenix.js`)

## Architecture & Build Workflow

This project is a **modular TypeScript** codebase that compiles and bundles into [.phoenix.js](file:///Users/s/Dev/phoenix.js/.phoenix.js) for [Phoenix](https://kasper.github.io/phoenix/) (macOS).

- **Always edit TypeScript source files under `src/`** — never hand-edit the generated [.phoenix.js](file:///Users/s/Dev/phoenix.js/.phoenix.js).
- **Build & verify**:
  - `./build.sh` (or `npm run build`) — runs `tsc --noEmit`, bundles `src/index.ts` → `.phoenix.js` (IIFE, ES2020, UTF-8) via `esbuild`, and verifies output syntax with `node --check .phoenix.js`.
  - `./build.sh --watch` (or `npm run watch`) — watches `src/` and rebuilds `.phoenix.js` on save.
  - `npm run typecheck` — runs strict TypeScript typechecking (`tsc --noEmit`).

### Module Layout (`src/`)
- [src/types/phoenix.d.ts](file:///Users/s/Dev/phoenix.js/src/types/phoenix.d.ts) — Ambient Phoenix API declarations (`Phoenix`, `Screen`, `Space`, `Window`, `App`, `Key`, `Event`, `Modal`, `Timer`, `Storage`, `Task`)
- [src/types/wm.ts](file:///Users/s/Dev/phoenix.js/src/types/wm.ts) — NotionWM domain interfaces (`FrameNode`, `SplitNode`, `WorkspaceState`, `ScreenState`, `WindowMeta`, `SavedLayoutPayload`, `WMState`, etc.)
- [src/config.ts](file:///Users/s/Dev/phoenix.js/src/config.ts) — Single-place `KEY_CONFIG` (`META` / `ALTMETA`), modifier labels/symbols, `CONFIG`, `OFFSCREEN_ORIGIN`, `STORAGE_LAYOUT_KEY`
- [src/state.ts](file:///Users/s/Dev/phoenix.js/src/state.ts) — `STATE`, node/tree factories, event guards, MRU focus history (`recordWindowFocus`), and screen/workspace context helpers
- [src/tree.ts](file:///Users/s/Dev/phoenix.js/src/tree.ts) — Split-tree traversal, vim-style tab scroll normalization, and frame geometry calculations
- [src/windows.ts](file:///Users/s/Dev/phoenix.js/src/windows.ts) — Window filtering/deduplication, registration, fixed-width tab formatting, and attach/detach helpers
- [src/layout.ts](file:///Users/s/Dev/phoenix.js/src/layout.ts) — Window parking/unparking, shading geometry, `applyFrameTabsGeometry`, and `applyLayout`
- [src/hud.ts](file:///Users/s/Dev/phoenix.js/src/hud.ts) — ASCII shaded split map, persistent corner HUD, zero-residue pooled frame tab bars, and toast notifications
- [src/actions.ts](file:///Users/s/Dev/phoenix.js/src/actions.ts) — Splits, alternating tab switching, tab scroll/reorder, shade, H/V maximize, tagging, scratchpad, and floating toggle
- [src/workspaces.ts](file:///Users/s/Dev/phoenix.js/src/workspaces.ts) — Native full-screen Space tracking/discovery, alternating workspace switching, workspace cycling, and multi-monitor focus
- [src/persistence.ts](file:///Users/s/Dev/phoenix.js/src/persistence.ts) — Layout-only serialization/deserialization (`saveCurrentLayout` / `restoreSavedLayout`)
- [src/modes.ts](file:///Users/s/Dev/phoenix.js/src/modes.ts) — Pause WM / Hotkeys Passthrough (`F12`) and interactive Resize Mode (`META + R`)
- [src/prompts.ts](file:///Users/s/Dev/phoenix.js/src/prompts.ts) — Input modal, `META + G` (including empty `Enter`/`Tab` jump to previous tab in another workspace), workspace/shell prompts, terminal launcher, and searchable help overlay
- [src/events.ts](file:///Users/s/Dev/phoenix.js/src/events.ts) — Startup window sync, auto-routing into empty splits, and Phoenix `Event.on` handlers
- [src/keybindings.ts](file:///Users/s/Dev/phoenix.js/src/keybindings.ts) — All managed and master hotkey registrations
- [src/index.ts](file:///Users/s/Dev/phoenix.js/src/index.ts) — Entry point initializing Phoenix, events, keybindings, and deferred startup sync
- [scripts/build.mjs](file:///Users/s/Dev/phoenix.js/scripts/build.mjs) & [build.sh](file:///Users/s/Dev/phoenix.js/build.sh) — Build and watch scripts

---

## Cohesive Specification & Feature Requirements

A **NotionWM-inspired manual tiling, tabbed, scratchpad, and workspace window manager** for macOS using Phoenix, with single-place `META` (`MOD`) and `ALTMETA` (`ALTMOD`) modifier configuration in [src/config.ts](file:///Users/s/Dev/phoenix.js/src/config.ts) (`KEY_CONFIG`).

### 1. Manual Split Tree & Frame Management
- **Default Workspace Layout**: Every workspace initializes to a **1/2 side-by-side vertical split** (`Left 50% | Right 50%`) filling the screen's usable frame.
- **Splitting Frames (`META + I` / `ALTMETA + I`)**:
  - Any frame can be split **horizontally** (`META + I`, Top / Bottom) or **vertically** (`ALTMETA + I`, Left | Right) to arbitrary nesting depth.
  - When a frame (tab group) is split, **focus remains in the current frame** (it does not auto-jump to the new empty split), and **all windows in the split group immediately resize** to the frame's new dimensions.
- **Closing Splits (`META + X`)**:
  - Destroys the active split frame, automatically merging any tabs it holds into its sibling split frame and resizing all tabs in the sibling group to reclaim the space.
- **Navigating & Routing into Splits (`META + W`, `ALTMETA + W`, `META + Tab`, `ALTMETA + Tab`)**:
  - Circulates focus across split frames.
  - When the user switches focus to an **empty split frame** (or when any new app/window opens), that frame is armed so the very next window or application opened or activated automatically moves and tiles into that active split.
- **Full-Axis Frame Maximize (`META + H` / `META + V`)**:
  - **`META + H`** toggles **100% full horizontal width** across the entire workspace (or scratchpad container), completely covering and ignoring any other tiles on either side.
  - **`META + V`** toggles **100% full vertical height** across the entire workspace (or scratchpad container), completely covering and ignoring any other tiles above or below.
  - Pressing both maximizes across 100% width and height; pressing either again restores all windows in the group to their split tile geometry.
- **Interactive Resize Mode (`META + R`)**:
  - Enters modal resize mode where `Arrows` or `H`/`J`/`K`/`L` adjust the active split ratio (or Scratchpad bounding box when Scratchpad is open), `=` resets the split to `50/50`, and `Esc`/`Enter` exits.

### 2. Tabs, Fixed-Width Vim-Style Horizontal Scrolling & Window Shading
- **Tabbed Frames & Alternating Tab Focus**:
  - Each split frame acts as a tab group capable of holding many windows at the exact same frame geometry, with the active tab focused and raised on top (`Tab 1` is active and highlighted by default).
  - Switch directly to tabs 1–4 with **`META + A / S / D / F`**; pressing a tab switch shortcut for the already-active tab **alternates back to the previously focused tab in the current workspace** (using MRU `STATE.focusHistory`, across the same frame or another split frame in that workspace).
  - Cycle next/previous tab with **`META + .` / `META + ,`**, reorder active tab right/left within the frame with **`META + ]` / `META + [`**, and scroll the tab viewport manually with **`ALTMETA + ]` / `ALTMETA + [`**.
- **Fixed-Width Tab Cells & Vim-Style `< >` Horizontal Scrolling**:
  - In the HUD and optional per-frame tab bars, every tab cell has a **strictly fixed character width** (`[1:*AppName ]` for the active tab, ` 2: AppName  ` for inactive tabs) so the UI width never jitters.
  - Frames display a fixed horizontal viewport window of tabs with **`<`** and **`>`** overflow indicators on the left and right. Changing the active tab automatically scrolls the viewport horizontally vim-style to keep the active tab visible.
- **Window Shading**:
  - **In the HUD Split Map**: The active window/split box is visually shaded inside with `░` fill (`╔═════╗` / `░░*F1░░`) so the current frame stands out at a glance.
  - **Window Roll-Up Shade (`META + Z` or `ALTMETA + S`)**: Collapses/restores the focused window vertically to its top titlebar strip (`CONFIG.SHADE_HEIGHT`).

### 3. Tagging & Attaching Windows Across Splits and Scratchpad
- **Multi-Window Tagging (`META + T` / `ALTMETA + T`)**:
  - `META + T` toggles a tag (`🏷` / `+`) on the currently focused window; multiple windows across different splits, workspaces, or the scratchpad can be tagged simultaneously. `ALTMETA + T` clears all tags.
- **Batch Attach (`META + N`)**:
  - Detaches **all** currently tagged windows from their previous locations and attaches them immediately into the currently focused desktop split or scratchpad split, resizing and moving every attached window at once and raising the remaining active tab in any source frame.

### 4. Split-Capable Resizable Scratchpad & Floating Toggle
- **Scratchpad (`META + Space` / `ALTMETA + Space`)**:
  - `META + Space` toggles a floating centered Scratchpad container that has its **own independent binary split tree**.
  - It can hold many apps as tabs, be split horizontally/vertically (`META + I` / `ALTMETA + I`), have splits closed (`META + X`) or resized (`META + R`), receive tagged windows (`META + N`), or have the focused window moved directly into/out of it via **`ALTMETA + Space`**.
- **Floating ↔ Tiled (`ALTMETA + D`)**:
  - Detaches a tiled window into floating mode or re-attaches a floating window back into the currently active split frame.

### 5. Virtual Workspaces, Cross-Workspace Quick Switch & Multi-Monitor Support
- **Workspaces (`META + 1..9, 0`, `META + \``, `ALTMETA + \``, `META + F9`)**:
  - 10 independent virtual workspaces per screen, each with its own split tree (defaulting to a 1/2 split).
  - Pressing `META + 1..0` for the already-active workspace **alternates back to the previous workspace** (`prevWsIndex`) and toggles back on repeat.
  - `META + \`` / `ALTMETA + \`` cycles across non-empty workspaces and native macOS full-screen Spaces.
  - `META + F9` opens a prompt to switch or rename workspaces; `ALTMETA + F9` resets the current workspace to the default 1/2 split (or resets the Scratchpad when open).
- **Go to Window & Cross-Workspace Previous Tab (`META + G`)**:
  - Typing a substring jumps to the matching window across workspaces/scratchpad.
  - Pressing **`Enter` or `Tab` when the `META + G` prompt is empty** switches directly to the **previously focused tab in another workspace** (and repeating alternates back).
- **Multihead Navigation (`META + Escape`, `ALTMETA + Escape`, `ALTMETA + 1..9`, `META + F1..F3`)**:
  - Moves focus across connected displays.

### 6. Persistent Desktop Splits HUD, Zero-Residue Modals & Master Pause/Passthrough Controls
- **Persistent Desktop Splits HUD (`META + U` only)**:
  - A compact persistent corner overlay showing the current workspace, mode badges, a 2D ASCII spatial split map with the active split shaded (`░`), the desktop split tree with fixed-width `< >` scrolling tabs, and scratchpad splits when visible.
  - **`META + U`** is the **only** shortcut that toggles the persistent HUD (`META + D` exclusively selects Tab 3).
  - **`META + B`** toggles optional per-frame top tab bar overlays.
- **Zero-Residue Modal Pooling & Loop-Free Window Reconciliation**:
  - All Phoenix `Modal` instances (HUD, per-frame tab bars, and toast notifications) are pooled and reused in-place via KVO (`modal.text` and `modal.origin`), parking unused modals at `{ x: -30000, y: -30000 }` instead of repeatedly calling `.close()` / `.show()`, eliminating asynchronous fade ghost residue.
  - Reconciles only real on-screen windows on the active macOS Space, deduplicating across `win.hash()`, `win.isEqual()`, and `(pid, title, frame)` without focus feedback loops.
- **Master Controls (`META + F12` & `ALTMETA + F12`, no bare `F12`)**:
  - **`META + F12`**: Pauses/resumes window management while keeping the current layout and windows completely intact, and unregisters managed hotkeys so apps receive `META+` combinations directly.
  - **`ALTMETA + F12`**: Toggles Hotkeys Passthrough (`kh.disable()` / `kh.enable()`), unregistering all NotionWM `META` / `ALTMETA` hotkeys from Carbon so all key combinations pass straight through to macOS applications.

---

## Keybindings Summary (`META` / `ALTMETA` configured in `src/config.ts`)

| Shortcut | Action |
| :--- | :--- |
| `META + F12` | **Pause / Resume Window Management** (keeps layout/windows intact & disables managed hotkeys) |
| `ALTMETA + F12` | **Toggle Hotkeys Passthrough** (unregisters/re-registers all NotionWM shortcuts) |
| `META + U` | **Toggle Persistent Desktop Splits HUD** (only shortcut for HUD) |
| `META + B` | Toggle per-frame top Tab Bar overlays |
| `META + I` / `ALTMETA + I` | Split active frame **Horizontally** (Top/Bottom) / **Vertically** (Left/Right) — stays in current frame |
| `META + X` | **Destroy/close** active split frame (merges tabs into sibling split) |
| `META + W` / `ALTMETA + W` | Focus next / previous split frame (arms empty split for next window/app) |
| `META + Tab` / `ALTMETA + Tab` | Forward / backward circulate focus across split frames |
| `META + A / S / D / F` | Switch to **Tab 1 / 2 / 3 / 4** in active frame (repeat alternates to previously focused tab in current workspace) |
| `META + .` / `META + ,` | Switch to **next / previous tab** in active frame (auto-scrolls `< >` vim-style) |
| `ALTMETA + ]` / `ALTMETA + [` | Manually scroll HUD tab viewport right `>` / left `<` |
| `META + ]` / `META + [` | Reorder active tab right / left within frame |
| `META + Z` (or `ALTMETA + S`) | **Shade / unshade** (roll up) current window |
| `META + Q` | Toggle focused window **native full-screen** |
| `META + H` / `META + V` | **Maximize / restore** active frame full horizontal width / full vertical height |
| `META + R` / `ALTMETA + R` | Toggle interactive **Resize Mode** (`Arrows`/`HJKL`, `=` reset, `Esc` exit) / **Raise** focused window |
| `META + T` / `ALTMETA + T` | **Toggle tag** on focused window / **Clear all tags** |
| `META + N` | **Attach all tagged windows** to current split or scratchpad frame |
| `META + Space` | **Toggle Scratchpad** |
| `ALTMETA + Space` | Move focused window directly **into / out of Scratchpad** |
| `ALTMETA + D` | Toggle focused window between **Floating** and **Tiled** |
| `META + 1..9, 0` | Switch to **Workspace 1..10** (repeat alternates to previous workspace) |
| `META + \`` / `ALTMETA + \`` | Cycle next / previous non-empty workspace & native full-screen apps |
| `META + Esc` / `ALTMETA + Esc` | Focus next / previous monitor (also `ALTMETA + 1..9`, `META + F1..F3`) |
| `META + F5` / `ALTMETA + F5` | **Save** Workspace & Scratchpad layouts (layout geometry only) / **Restore** saved layout |
| `META + F9` / `ALTMETA + F9` | Query/rename workspace / Reset workspace to default 1/2 split (or reset Scratchpad when open) |
| `META + G` / `META + J` (or `ALTMETA + M`) | Go to window by title query (**empty + `Enter`/`Tab`**: previous tab of another workspace) / Run shell command query |
| `META + Return` | Launch / focus terminal emulator |
| `META + L` / `ALTMETA + L` | Sleep display (`pmset displaysleepnow`) / Force re-apply layout (nudge) |
| `META + C` / `ALTMETA + C` | Close focused window / Terminate app owning window |
| `META + /` | Show searchable keybindings help overlay (`/` or `?` to live-filter, `Esc` to close) |
