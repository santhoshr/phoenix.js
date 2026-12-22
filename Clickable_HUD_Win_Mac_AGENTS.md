# Clickable HUD & Status Bar — Windows & macOS Agent Handoff

Companion to [Live_HUD_BG_Win_Mac_AGENTS.md](Live_HUD_BG_Win_Mac_AGENTS.md).
The shared JS engine (`src/hud.ts`, `src/hudClick.ts`, `src/index.ts`, `.phoenix.js`) and Linux (`phoenix-river`) are already implemented and verified. Windows (`win/`) and macOS (`mac/phoenix-hlwm-bg/`) code has been written but not compiled on those OSs yet.

---

## Shared Event Contract (`.phoenix.js`)

All three hosts emit a single Phoenix event `hudClick` with a JSON payload parsed into `HudClickEvent` ([src/hudClick.ts](src/hudClick.ts)):

| Payload | Action in `.phoenix.js` |
| :--- | :--- |
| `{"kind":"ws","screen":"...","index":0}` | `switchToWorkspace(index)` |
| `{"kind":"badge","screen":"...","badge":"sp"\|"vm"\|"float"}` | `sp`: `toggleScratchpad()`, `vm`: `queryVirtualMonitor()`, `float`: cycle visible floating windows (fallback `goto`) |
| `{"kind":"tab","screen":"...","layer":"tile"\|"float","frameId":"F1","windowHash":123,"tabIndex":0}` | Focus tiled/floating frame (or ungrouped float) and switch to `tabIndex`; empty frames arm `STATE.armedEmptyFrame` |
| `{"kind":"stackCycle","screen":"...","targets":[...]}` | Right-click on `top_bar_overwrite`: cycle to next overlapping row underneath at clicked `(x, y)` |

Status bar badges rendered right-to-left before the clock (only when count > 0):
- `⧉<floatCount>` (`badge: "float"`)
- `SP:<spCount>` (`badge: "sp"`, highlighted when `spVisible || spFocused`; visible even while Scratchpad is hidden)
- `VM:<vmCount>` (`badge: "vm"`, highlighted when `vmActive`)

Header bar hover behavior:
- In-place accordion expand on compressed rows (`rawSum + totalGap > availW`): hovered tab expands to `min(naturalW, usable * 0.5)`, siblings shrink proportionally across remaining width, and hover stays locked inside the expanded rect to prevent boundary flicker.

---

## Windows (`phoenix-win`)

### Already edited (needs `dotnet build` / `dotnet test` + runtime verification)
- `win/src/Host/ScriptHost.cs`: parses `hudClick` JSON argument in `Event.on`.
- `win/src/Api/EventApi.cs`: `EmitHudClick(string json)`.
- `win/src/Program.cs`: `desktopBg.HudClicked += json => dispatcher.Post(() => events.EmitHudClick(json));`.
- `win/src/UI/DesktopBgService.cs`: added `FrameId`, `WindowHash`, `SpCount`, `SpVisible`, `SpFocused`, `VmCount`, `VmActive`, `ComputeBarRenderKey` update, and `HudClicked` forwarding from `Bg`, `Bar`, `HeaderBar`, `HeaderBand`.
- `win/src/UI/TopBarForm.cs`: dropped `WS_EX_TRANSPARENT` (kept `WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST`, `WM_MOUSEACTIVATE => MaNoActivate`), added `SP:<N>`/`VM:<N>` badges, `HitRegion`, accordion hover (`OnMouseMove`/`OnMouseLeave`), and left/right `OnMouseDown`.
- `win/src/UI/DesktopBgForm.cs`: dropped `WS_EX_TRANSPARENT` (kept `WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW` + `HWND_BOTTOM`), selective `WM_NCHITTEST` (`HtClient` on frame rects, `HtTransparent` elsewhere), left-click activates empty frames and `fnwm` frame tab strips.

### Tasks for Windows Agent
1. Build and run unit tests:
   ```powershell
   dotnet test win/PhoenixWin.sln
   dotnet build win/src/PhoenixWin.csproj -c Release
   ```
2. Fix any compile errors or HiDPI coordinate mismatches in `TopBarForm.cs` / `DesktopBgForm.cs` (`WM_NCHITTEST` `LParam` unpacking on multi-monitor negative coordinates — verify `unchecked((short)(m.LParam.ToInt64() & 0xFFFF))` and `unchecked((short)((m.LParam.ToInt64() >> 16) & 0xFFFF))`).
3. Verify at runtime:
   - Clicking workspace tags (`1..N`) switches immediately without stealing focus.
   - Clicking `SP:<N>`, `VM:<N>`, `⧉<N>` triggers Scratchpad / VM Menu / float cycle.
   - Hovering compressed tabs in `top_bar_overwrite` / `top_bar_floating_above` expands in-place smoothly; left-click activates tab; right-click cycles overlapping floating/tiling rows.
   - Clicking an empty frame on `DesktopBgForm` activates it even when another client is present; desktop icons/background outside frames remain click-through (`HtTransparent`).
   - Clicking a `fnwm` `20px` frame tab strip on `DesktopBgForm` switches to that tab.

---

## macOS (`phoenix-hlwm-bg` + custom `Phoenix.app`)

### Already edited (needs `./mac/build.sh` + custom `Phoenix.app` hook)
- `mac/phoenix-hlwm-bg/HudModel.swift`: added `frameId`, `windowHash`, `spCount`, `spVisible`, `spFocused`, `vmCount`, `vmActive`, and `barRenderKey` update.
- `mac/phoenix-hlwm-bg/TopBarWindow.swift`: switched `TopBarWindow` to `NSPanel` (`[.borderless, .nonactivatingPanel]`, `ignoresMouseEvents = false`, `acceptsMouseMovedEvents = true`), rendered `SP:<N>`/`VM:<N>` badges, added `HitRegion`, `NSTrackingArea` accordion hover, and left/right click posting `DistributedNotificationCenter` notification `"org.khirviko.Phoenix.hudClick"` with the JSON string as `object`.
- `mac/phoenix-hlwm-bg/DesktopBgWindow.swift`: switched `DesktopBgWindow` to non-activating `NSPanel` (`ignoresMouseEvents = false`), left-click on frames / `fnwm` `20px` tab strips posts `"org.khirviko.Phoenix.hudClick"`.

### Required 1-time hook in custom `Phoenix.app`
`phoenix-hlwm-bg` runs as a separate daemon from `Phoenix.app`. Add a distributed notification observer in your custom `Phoenix.app` event handler (e.g. `PHEventHandler` / `PHContext`) so `"org.khirviko.Phoenix.hudClick"` fires `Event.on('hudClick', cb)` in JS:

```objc
[[NSDistributedNotificationCenter defaultCenter]
    addObserverForName:@"org.khirviko.Phoenix.hudClick"
                object:nil
                 queue:[NSOperationQueue mainQueue]
            usingBlock:^(NSNotification *note) {
    NSString *json = [note.object isKindOfClass:[NSString class]] ? (NSString *)note.object : nil;
    if (!json) return;
    NSData *data = [json dataUsingEncoding:NSUTF8StringEncoding];
    id obj = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
    if (obj) {
        // Forward `obj` to registered JS `Event.on('hudClick', ...)` callbacks
    }
}];
```

### Tasks for macOS Agent
1. Build the daemon:
   ```bash
   ./mac/build.sh
   ```
   Fix any Swift compiler warnings/errors in `HudModel.swift`, `TopBarWindow.swift`, or `DesktopBgWindow.swift`.
2. Add the `NSDistributedNotificationCenter` observer for `"org.khirviko.Phoenix.hudClick"` in the custom `Phoenix.app` source and rebuild `Phoenix.app`.
3. Verify at runtime:
   - Clicking `TopBarWindow` / `DesktopBgWindow` never activates `phoenix-hlwm-bg` or steals focus from the active app.
   - Workspace tags, `SP:<N>` / `VM:<N>` / `⧉<N>` badges, `top_bar_overwrite` left/right clicks, accordion hover, and empty-frame clicks on `DesktopBgWindow` all fire `hudClick` in `.phoenix.js`.
   - Verify `DesktopBgWindow` coordinate flip (`visibleAreaInView` vs `bounds`) on displays with macOS menu bar and notch.
