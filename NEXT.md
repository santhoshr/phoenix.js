# NEXT.md -- Improvements, Optimizations & Fixes (Completed)

## Bugs & Correctness

- [x] **Scratchpad tab switch 20px shift (`hlwm` + `desktop_bg`)** — `src/actions.ts:1236`
  Passed `ctx.isScratchpad` as the 4th argument to `computeFrameClientRects`.

- [x] **Unfocused `maxH`/`maxV` frame mismatch in `desktop_bg` (`common`)** — `src/hud.ts:920-923`
  Always computes `getEffectiveFrameRect(f, base, cBounds, gap)` in `collectContainerFrames`.

- [x] **`restore.sh` skips unminimizing windows at matching frame (macOS)** — `restore.sh:470-505`
  Reads `AXMinimized` before `alreadyThere` and requires `!isMinimized` to skip.

- [x] **Unlocked `_originals.Count` read in `ParkedLedger.ForgetWindow` (Windows)** — `win/src/Host/ParkedLedger.cs:178-192`
  Captures `stillActive` inside `lock (_gate)`.

## Performance & IPC Optimizations

- [x] **Redundant synchronous `AXTitle` IPC per HUD render (`common`)** — `src/windows.ts:536-556`, `src/types/wm.ts:244`
  Added 150ms `titleRefreshedAt` cache on `WindowMeta` in `getWindowShortName`.

- [x] **Duplicate `AXTitle` IPC and per-window tree walks in `pollHiddenWindowTitles` (`common`)** — `src/urgent.ts:150-217`
  Pre-builds `locatedHashes` `Set<number>` once per tick and reads `meta.win.title()` once per window.

- [x] **Per-window disk writes in `WindowOpBatcher.Flush()` (Windows)** — `win/src/Host/WindowOpBatcher.cs:113-152`, `win/src/Host/ParkedLedger.cs:86-152`
  Added `deferPersist` + `FlushRestoreLedgerIfDirty()` so `Flush()` persists at most once per batch.

- [x] **Redundant scans in native title-bar hit testing (macOS & Windows)** — `mac/phoenix-hlwm-bg/DesktopBgWindow.swift:328-333`, `win/src/UI/DesktopBgForm.cs:296`
  Replaced full `filter`/`Count` scans with short-circuit checks.

## General Improvements

- [x] **Atomic ledger writes in `restore.cmd` (Windows)** — `restore.cmd:544-568`
  Added `Write-FileAtomic` writing `.tmp` and replacing via `Move-Item -Force`.

- [x] **Deduplicate `appendHlwmTitleBars` `max`-frame payload builder (`hlwm`)** — `src/hud.ts:781-835`
  Extracted shared `pushMaxTitleBar()` helper.
