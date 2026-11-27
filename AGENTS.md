# AGENTS.md — NotionWM for Phoenix (`.phoenix.js`)

## Cohesive Specification & Feature Requirements

Build a **NotionWM-inspired manual tiling, tabbed, scratchpad, and workspace window manager** for macOS using [Phoenix](https://kasper.github.io/phoenix/) ([.phoenix.js](file:///Users/s/Dev/phoenix.js/.phoenix.js)), with keybindings modeled on [notion_keybindings.txt](file:///Users/s/Dev/phoenix.js/notion_keybindings.txt) using **`Ctrl + Alt`** (`['ctrl', 'alt']`) as `MOD` (`Mod4`) and **`Ctrl + Alt + Shift`** (`['ctrl', 'alt', 'shift']`) as `ALTMOD` (`Shift+Mod4`), leaving bare `Alt` combinations free for terminal emulators like Ghostty and Kitty.

### 1. Manual Split Tree & Frame Management
- **Default Workspace Layout**: Every workspace initializes to a **1/2 side-by-side vertical split** (`Left 50% | Right 50%`) filling the screen's usable frame.
- **Splitting Frames (`Alt + I` / `Alt + Shift + I`)**:
  - Any frame can be split **horizontally** (`Alt + I`, Top / Bottom) or **vertically** (`Alt + Shift + I`, Left | Right) to arbitrary nesting depth.
  - When a frame (tab group) is split, **focus remains in the current frame** (it does not auto-jump to the new empty split), and **all windows in the split group immediately resize** to the frame's new dimensions.
- **Closing Splits (`Alt + X`)**:
  - Destroys the active split frame, automatically merging any tabs it holds into its sibling split frame and resizing all tabs in the sibling group to reclaim the space.
- **Navigating & Routing into Splits (`Alt + W`, `Alt + Shift + W`, `Alt + Tab`, `Alt + Shift + Tab`)**:
  - Circulates focus across split frames.
  - When the user switches focus to an **empty split frame** (or when any new app/window opens), that frame is armed so the very next window or application opened or activated automatically moves and tiles into that active split.
- **Full-Axis Frame Maximize (`Alt + H` / `Alt + V`)**:
  - **`Alt + H`** toggles **100% full horizontal width** across the entire workspace (or scratchpad container), completely covering and ignoring any other tiles on either side.
  - **`Alt + V`** toggles **100% full vertical height** across the entire workspace (or scratchpad container), completely covering and ignoring any other tiles above or below.
  - Pressing both maximizes across 100% width and height; pressing either again restores all windows in the group to their split tile geometry.
- **Interactive Resize Mode (`Alt + R`)**:
  - Enters modal resize mode where `Arrows` or `H`/`J`/`K`/`L` adjust the split ratio, `Shift + Arrows` resizes the overall scratchpad bounding box, `=` resets the split to `50/50`, and `Esc`/`Enter` exits.

### 2. Tabs, Fixed-Width Vim-Style Horizontal Scrolling & Window Shading
- **Tabbed Frames**:
  - Each split frame acts as a tab group capable of holding many windows at the exact same frame geometry, with the active tab focused and raised on top (`Tab 1` is active and highlighted by default).
  - Switch directly to tabs 1–4 with **`Alt + A / S / D / F`**, cycle next/previous tab with **`Alt + ] / [`**, reorder tabs within the frame with **`Alt + , / .`**, and scroll the tab viewport manually with **`Alt + Shift + ] / [`**.
- **Fixed-Width Tab Cells & Vim-Style `< >` Horizontal Scrolling**:
  - In the HUD and optional per-frame tab bars, every tab cell has a **strictly fixed character width** (`[1:*AppName ]` for the active tab, ` 2: AppName  ` for inactive tabs) so the UI width never jitters.
  - Frames display a fixed horizontal viewport window of tabs with **`<`** and **`>`** overflow indicators on the left and right. Changing the active tab automatically scrolls the viewport horizontally vim-style to keep the active tab visible.
- **Window Shading**:
  - **In the HUD Split Map**: The active window/split box is visually shaded inside with `░` fill (`╔═════╗` / `░░*F1░░`) so the current frame stands out at a glance.
  - **Window Roll-Up Shade (`Alt + Z` or `Alt + Shift + S`)**: Collapses/restores the focused window vertically to its top titlebar strip (`CONFIG.SHADE_HEIGHT`).

### 3. Tagging & Attaching Windows Across Splits and Scratchpad
- **Multi-Window Tagging (`Alt + T` / `Alt + Shift + T`)**:
  - `Alt + T` toggles a tag (`🏷` / `+`) on the currently focused window; multiple windows across different splits, workspaces, or the scratchpad can be tagged simultaneously. `Alt + Shift + T` clears all tags.
- **Batch Attach (`Alt + N`)**:
  - Detaches **all** currently tagged windows from their previous locations and attaches them immediately into the currently focused desktop split or scratchpad split, resizing and moving every attached window at once and raising the remaining active tab in any source frame.

### 4. Split-Capable Resizable Scratchpad & Floating Toggle
- **Scratchpad (`Alt + Space` / `Alt + Shift + Space`)**:
  - `Alt + Space` toggles a floating centered Scratchpad container that has its **own independent binary split tree**.
  - It can hold many apps as tabs, be split horizontally/vertically (`Alt + I` / `Alt + Shift + I`), have splits closed (`Alt + X`) or resized (`Alt + R`), receive tagged windows (`Alt + N`), or have the focused window moved directly into/out of it via **`Alt + Shift + Space`**.
- **Floating ↔ Tiled (`Alt + Shift + D`)**:
  - Detaches a tiled window into floating mode or re-attaches a floating window back into the currently active split frame.

### 5. Virtual Workspaces & Multi-Monitor Support
- **Workspaces (`Alt + 1..9, 0`, `Alt + \``, `Alt + Shift + \``, `Alt + F9`)**:
  - 10 independent virtual workspaces per screen, each with its own split tree (defaulting to a 1/2 split).
  - `Alt + F9` opens a prompt to switch or rename workspaces; `Alt + Shift + F9` resets the current workspace to the default 1/2 split.
- **Multihead Navigation (`Alt + Escape`, `Alt + Shift + Escape`, `Alt + Shift + 1..9`, `Alt + F1..F3`)**:
  - Moves focus across connected displays.

### 6. Persistent Desktop Splits HUD, Zero-Residue Modals & Master Pause/Passthrough Controls
- **Persistent Desktop Splits HUD (`Alt + U` only)**:
  - A compact persistent corner overlay showing the current workspace, mode badges, a 2D ASCII spatial split map with the active split shaded (`░`), the desktop split tree with fixed-width `< >` scrolling tabs, and scratchpad splits when visible.
  - **`Alt + U`** is the **only** shortcut that toggles the persistent HUD (`Alt + D` exclusively selects Tab 3).
  - **`Alt + B`** toggles optional per-frame top tab bar overlays.
- **Zero-Residue Modal Pooling & Loop-Free Window Reconciliation**:
  - All Phoenix `Modal` instances (HUD, per-frame tab bars, and toast notifications) are pooled and reused in-place via KVO (`modal.text` and `modal.origin`), parking unused modals at `{ x: -30000, y: -30000 }` instead of repeatedly calling `.close()` / `.show()`, eliminating asynchronous fade ghost residue.
  - Reconciles only real on-screen windows on the active macOS Space, deduplicating across `win.hash()`, `win.isEqual()`, and `(pid, title, frame)` without focus feedback loops.
- **Master Controls (`Alt + F12` & `Alt + Shift + F12`, no bare `F12`)**:
  - **`Alt + F12`**: Pauses/resumes window management while keeping the current layout and windows completely intact, and unregisters managed `Alt+` hotkeys so apps receive `Alt+` combinations directly.
  - **`Alt + Shift + F12`**: Toggles Hotkeys Passthrough (`kh.disable()` / `kh.enable()`), unregistering all NotionWM `Alt` / `Alt + Shift` hotkeys from Carbon so all key combinations pass straight through to macOS applications.

---

## Keybindings Summary (`MOD = Ctrl + Alt`, `ALTMOD = Ctrl + Alt + Shift`)

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + Alt + F12` | **Pause / Resume Window Management** (keeps layout/windows intact & disables managed hotkeys) |
| `Ctrl + Alt + Shift + F12` | **Toggle Hotkeys Passthrough** (unregisters/re-registers all NotionWM `Ctrl+Alt` shortcuts) |
| `Ctrl + Alt + U` | **Toggle Persistent Desktop Splits HUD** (only shortcut for HUD) |
| `Ctrl + Alt + B` | Toggle per-frame top Tab Bar overlays |
| `Ctrl + Alt + I` / `Ctrl + Alt + Shift + I` | Split active frame **Horizontally** (Top/Bottom) / **Vertically** (Left/Right) — stays in current frame |
| `Ctrl + Alt + X` | **Destroy/close** active split frame (merges tabs into sibling split) |
| `Ctrl + Alt + W` / `Ctrl + Alt + Shift + W` | Focus next / previous split frame (arms empty split for next window/app) |
| `Ctrl + Alt + Tab` / `Ctrl + Alt + Shift + Tab` | Forward / backward circulate focus across split frames |
| `Ctrl + Alt + A / S / D / F` | Switch to **Tab 1 / 2 / 3 / 4** in active frame |
| `Ctrl + Alt + ]` / `Ctrl + Alt + [` | Switch to **next / previous tab** in active frame (auto-scrolls `< >` vim-style) |
| `Ctrl + Alt + Shift + ]` / `Ctrl + Alt + Shift + [` | Manually scroll HUD tab viewport right `>` / left `<` |
| `Ctrl + Alt + ,` / `Ctrl + Alt + .` | Reorder active tab right / left within frame |
| `Ctrl + Alt + Z` (or `Ctrl + Alt + Shift + S`) | **Shade / unshade** (roll up) current window |
| `Ctrl + Alt + Q` | Toggle focused window **native full-screen** |
| `Ctrl + Alt + H` / `Ctrl + Alt + V` | **Maximize / restore** active frame full horizontal width / full vertical height |
| `Ctrl + Alt + R` / `Ctrl + Alt + Shift + R` | Toggle interactive **Resize Mode** (`Arrows`/`HJKL`, `Shift+Arrows` for scratchpad, `=` reset, `Esc` exit) / **Raise** focused window |
| `Ctrl + Alt + T` / `Ctrl + Alt + Shift + T` | **Toggle tag** on focused window / **Clear all tags** |
| `Ctrl + Alt + N` | **Attach all tagged windows** to current split or scratchpad frame |
| `Ctrl + Alt + Space` | **Toggle Scratchpad** |
| `Ctrl + Alt + Shift + Space` | Move focused window directly **into / out of Scratchpad** |
| `Ctrl + Alt + Shift + D` | Toggle focused window between **Floating** and **Tiled** |
| `Ctrl + Alt + 1..9, 0` | Switch to **Workspace 1..10** |
| `Ctrl + Alt + \`` / `Ctrl + Alt + Shift + \`` | Cycle next / previous non-empty workspace & native full-screen apps |
| `Ctrl + Alt + Esc` / `Ctrl + Alt + Shift + Esc` | Focus next / previous monitor (also `Ctrl + Alt + Shift + 1..9`, `Ctrl + Alt + F1..F3`) |
| `Ctrl + Alt + F5` / `Ctrl + Alt + Shift + F5` | **Save** Workspace & Scratchpad layouts (works in both workspace and scratchpad) / **Restore** saved layout |
| `Ctrl + Alt + F9` / `Ctrl + Alt + Shift + F9` | Query/rename workspace / Reset workspace to default 1/2 split (or reset Scratchpad when open) |
| `Ctrl + Alt + G` / `Ctrl + Alt + J` (or `Ctrl + Alt + Shift + M`) | Go to window by title query / Run shell command query |
| `Ctrl + Alt + Return` | Launch / focus terminal emulator |
| `Ctrl + Alt + L` / `Ctrl + Alt + Shift + L` | Sleep display (`pmset displaysleepnow`) / Force re-apply layout (nudge) |
| `Ctrl + Alt + C` / `Ctrl + Alt + Shift + C` | Close focused window / Terminate app owning window |
| `Ctrl + Alt + /` or `Ctrl + Alt + M` or `Ctrl + Alt + F7` | Show on-screen keybindings help overlay |
