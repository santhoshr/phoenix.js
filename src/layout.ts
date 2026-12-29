import { CONFIG } from './config';
import { dlog, fmtRect, fmtWin } from './debug';
import { refreshDynamicTheme } from './dynamicTheme';
import { getScreenScale, isNonMac, parkPoint } from './platform';
import { hideAllPooledFrameBars, renderFrameTabBars, renderPersistentHUD, syncMacDesktopBgDaemon } from './hud';
import {
  cancelPendingRestoreLedgerTimer,
  clampRestoreRectToConnectedScreens,
  getUnclaimedInheritedEntries,
  isParkedOrShadedRect,
  persistWindowRestoreLedger,
} from './restoreLedger';
import { resolveRulePseudotileRectForHash } from './rules';
import {
  STATE,
  boxToRect,
  currentScreen,
  getContainerFloatingFrames,
  getEffectivePhysicalBounds,
  getEffectiveVmBounds,
  getFocusedVirtualMonitor,
  getScreenState,
  getVisibleWorkspaceIndices,
  getWindowLiveOrLastRect,
  isLayeredTopBarHeaderType,
  isMsplitHeaderType,
  isRectSignificantlyOccludedBy,
  isVirtualMonitorActiveForCurrentWs,
  nowMs,
  recordWindowFocus,
  setEventGuard,
} from './state';
import {
  computeFrameRects,
  findFrameById,
  findNodeById,
  getEffectiveFrameRect,
  getLeafFrames,
  normalizeFrameTabsAndScroll,
  rectAlmostEqual,
} from './tree';
import { appUsesNativeMacOSTabs, findExistingRegisteredHash } from './windows';
import type { ApplyFrameOptions, ApplyLayoutOptions, FrameNode, LayoutNode, WindowMeta, WorkspaceState } from './types/wm';

let pendingFocusAssertTimer: number | null = null;
let pendingFocusAssertHash: number | null = null;

/**
 * For apps using macOS native tabs (NSWindowTabGroup, e.g. Ghostty/Finder/Safari),
 * calling focus() on a stale inactive tab handle flips the app back to that old tab!
 * Refresh `meta.win` to `app.mainWindow()` whenever it shares the same frame.
 */
function refreshActiveNativeTabHandle(meta: WindowMeta): Window {
  let win = meta.win;
  try {
    const app = win.app();
    if (!appUsesNativeMacOSTabs(app)) return win;
    const mainWin = app ? app.mainWindow() : null;
    if (mainWin && Number(mainWin.hash()) !== Number(win.hash())) {
      const mwHash = findExistingRegisteredHash(mainWin);
      if (!mwHash || mwHash === meta.hash) {
        const wf = win.frame();
        const mf = mainWin.frame();
        if (wf && mf && rectAlmostEqual(wf, mf, 12)) {
          dlog('focus', () => `HANDLE-SWAP(refresh) #${meta.hash} → mainWin ${fmtWin(mainWin)}`);
          meta.win = mainWin;
          win = mainWin;
        }
      }
    }
  } catch (e) {}
  return win;
}

export function focusWindowReliably(win: Window): void {
  try {
    const app = win.app();
    if (app) {
      try {
        if (app.isHidden()) {
          app.show();
        }
      } catch (e) {}
      let curPid = 0;
      let targetPid = 0;
      try {
        const curApp = App.focused();
        curPid = curApp ? curApp.processIdentifier() : 0;
        targetPid = app.processIdentifier();
      } catch (e) {}
      // On macOS, win.focus() (AXMain) can return true without switching the frontmost
      // NSRunningApplication away from Finder/another app, OR return false on hidden/SwiftUI
      // apps (like System Settings) before calling app.focus(). Always activate and focus
      // the owning app when switching across PIDs (skipped for same-PID to preserve native tabs).
      if (!curPid || !targetPid || curPid !== targetPid) {
        try {
          app.activate();
        } catch (e) {}
        try {
          app.focus();
        } catch (e) {}
      }
    }
    win.focus();
    win.raise();
    refreshDynamicTheme({ reason: 'focus', win, onUpdate: renderPersistentHUD });
  } catch (e) {}
}

export function cancelPendingFocusAssert(): void {
  if (pendingFocusAssertTimer !== null) {
    Timer.off(pendingFocusAssertTimer);
    pendingFocusAssertTimer = null;
  }
  pendingFocusAssertHash = null;
}

function scheduleFinalFocusAssert(winHash: number | null): void {
  cancelPendingFocusAssert();
  if (isNonMac()) return;
  pendingFocusAssertHash = winHash;
  if (!winHash) return;

  // On macOS, cross-process AppKit activation is asynchronous: when applyLayout raises
  // multiple apps in one pass, a slower app (e.g. Electron/Chrome) raised earlier can finish
  // activating 20-50ms later and steal focus from the true active window. Re-asserting focus
  // once after 65ms guarantees the intended window always wins keyboard focus.
  pendingFocusAssertTimer = Timer.after(0.065, () => {
    pendingFocusAssertTimer = null;
    const h = pendingFocusAssertHash;
    pendingFocusAssertHash = null;
    if (!h || STATE.wmPaused || STATE.isApplyingLayout || STATE.promptModal || STATE.helpOpen || STATE.monitorLayoutMode) {
      return;
    }
    if (STATE.parked.has(h)) return;
    const meta = STATE.windows[h];
    if (!meta || !meta.win) return;
    setEventGuard(180);
    focusWindowReliably(meta.win);
  });
}

function getWorkspacePreferredFocusHash(ws: WorkspaceState, screenId: string): number | null {
  const activeFrame = findFrameById(ws.root, ws.activeFrameId);
  const isArmedEmpty = Boolean(
    activeFrame &&
      activeFrame.tabs.length === 0 &&
      STATE.armedEmptyFrame &&
      STATE.armedEmptyFrame.frameId === activeFrame.id
  );
  let tiledHash: number | null = null;
  if (activeFrame && activeFrame.tabs.length > 0) {
    normalizeFrameTabsAndScroll(activeFrame);
    const candidate = activeFrame.tabs[activeFrame.activeTab];
    if (candidate && STATE.windows[candidate]?.win) {
      tiledHash = candidate;
    }
  }
  if (isArmedEmpty) {
    return null;
  }
  if (!tiledHash) {
    for (const f of getLeafFrames(ws.root)) {
      normalizeFrameTabsAndScroll(f);
      if (f.tabs.length > 0 && STATE.windows[f.tabs[f.activeTab]]?.win) {
        ws.activeFrameId = f.id;
        tiledHash = f.tabs[f.activeTab];
        break;
      }
    }
  }

  // Also check if a client-floating window (floatingFrames or ungrouped STATE.floating)
  // belonging to this workspace was focused MORE recently than the workspace's active tiled window.
  let bestFloatHash: number | null = null;
  let bestFloatRank = Infinity;
  for (const ff of getContainerFloatingFrames(ws)) {
    normalizeFrameTabsAndScroll(ff);
    if (ff.tabs.length === 0) continue;
    const ah = ff.tabs[ff.activeTab];
    if (!ah || !STATE.windows[ah]?.win) continue;
    const rank = STATE.focusHistory.indexOf(ah);
    if (rank !== -1 && rank < bestFloatRank) {
      bestFloatRank = rank;
      bestFloatHash = ah;
    }
  }
  for (const fh of STATE.floating) {
    const meta = STATE.windows[fh];
    if (!meta || !meta.win) continue;
    if (getContainerFloatingFrames(ws).some((ff) => ff.tabs.includes(fh))) continue;
    const lp = meta.lastPlacement;
    if (lp && !lp.isScratchpad && (!lp.screenId || lp.screenId === screenId) && lp.wsIndex === ws.index) {
      const rank = STATE.focusHistory.indexOf(fh);
      if (rank !== -1 && rank < bestFloatRank) {
        bestFloatRank = rank;
        bestFloatHash = fh;
      }
    }
  }

  if (bestFloatHash !== null) {
    if (tiledHash === null) return bestFloatHash;
    const tiledRank = STATE.focusHistory.indexOf(tiledHash);
    if (tiledRank === -1 || bestFloatRank < tiledRank) {
      return bestFloatHash;
    }
  }

  return tiledHash;
}

interface ParkedAuxPanel {
  win: Window;
  pid: number;
  screenId: string;
  rect: Rectangle;
}

// Tracks macOS non-normal auxiliary floating panels (e.g. Finder Quick Look QLPreviewPanel,
// Get Info panels) parked alongside their owning app when all of that app's managed windows
// are parked off-screen, so they do not bleed across every virtual workspace.
const parkedAuxPanels = new Map<number, ParkedAuxPanel>();
const newlyParkedPids = new Set<number>();

function syncAuxiliaryPanelsForScreen(scr: Screen): void {
  if (isNonMac()) {
    newlyParkedPids.clear();
    return;
  }
  if (newlyParkedPids.size === 0 && parkedAuxPanels.size === 0) return;

  const pidsToCheck = new Set(newlyParkedPids);
  newlyParkedPids.clear();

  const screenId = scr.identifier();
  const visiblePids = new Set<number>();
  for (const hStr of Object.keys(STATE.windows)) {
    const h = Number(hStr);
    const meta = STATE.windows[h];
    if (!meta || !meta.pid) continue;
    if (!STATE.parked.has(h)) {
      visiblePids.add(meta.pid);
    }
  }

  // 1. Restore any parked auxiliary panels whose owning app now has a visible managed window
  for (const [panelHash, entry] of Array.from(parkedAuxPanels.entries())) {
    if (entry.screenId !== screenId) continue;
    if (!visiblePids.has(entry.pid)) continue;
    parkedAuxPanels.delete(panelHash);
    try {
      const f = entry.win.frame();
      if (f) {
        entry.win.setTopLeft({ x: entry.rect.x, y: entry.rect.y });
      }
    } catch (e) {}
  }

  // 2. Park on-screen non-normal auxiliary panels for apps that were just parked and have
  //    no remaining visible managed windows (e.g. Quick Look in Finder)
  if (pidsToCheck.size === 0) return;
  let scrFrame: Rectangle | null = null;
  try {
    scrFrame = scr.flippedFrame();
  } catch (e) {}
  if (!scrFrame) return;

  const targetPids = new Set<number>();
  for (const pid of pidsToCheck) {
    if (!visiblePids.has(pid)) targetPids.add(pid);
  }
  if (targetPids.size === 0) return;

  const apps = App.all() || [];
  const offscreen = parkPoint(scr);
  for (const app of apps) {
    let pid = 0;
    try {
      pid = app.processIdentifier();
    } catch (e) {
      continue;
    }
    if (!targetPids.has(pid)) continue;
    let wins: Window[] = [];
    try {
      wins = app.windows() || [];
    } catch (e) {
      continue;
    }
    for (const w of wins) {
      try {
        if (w.isNormal() || w.isMinimized() || w.isFullScreen()) continue;
        const f = w.frame();
        if (!f || f.width < 100 || f.height < 60) continue;
        // Skip panels already parked off-screen
        const onScreen =
          f.x + f.width > scrFrame.x + 10 &&
          f.x < scrFrame.x + scrFrame.width - 10 &&
          f.y + f.height > scrFrame.y + 10 &&
          f.y < scrFrame.y + scrFrame.height - 10;
        if (!onScreen) continue;
        const panelHash = Number(w.hash()) || 0;
        if (!panelHash) continue;
        parkedAuxPanels.set(panelHash, {
          win: w,
          pid,
          screenId,
          rect: { x: f.x, y: f.y, width: f.width, height: f.height },
        });
        w.setTopLeft(offscreen);
      } catch (e) {}
    }
  }
}

export function parkWindow(winHash: number, screen?: Screen): void {
  const h = Number(winHash);
  if (STATE.parked.has(h)) return;
  const meta = STATE.windows[h];
  if (!meta || !meta.win) return;
  let win = meta.win;
  try {
    // For multi-tabbed apps (NSWindowTabGroup), macOS ignores setTopLeft on an inactive tab handle.
    // Refresh `meta.win` to `app.mainWindow()` ONLY if the app uses native macOS tabs AND `mw`
    // is not already registered as a different tracked window sharing the same max-frame rect!
    const app = win.app();
    if (appUsesNativeMacOSTabs(app)) {
      const mw = app ? app.mainWindow() : null;
      if (mw && !mw.isEqual(win)) {
        const mwHash = findExistingRegisteredHash(mw);
        if (!mwHash || mwHash === h) {
          const curRect = meta.lastAppliedRect || win.frame();
          const mwRect = mw.frame();
          if (curRect && mwRect && rectAlmostEqual(curRect, mwRect, 12)) {
            dlog('focus', () => `HANDLE-SWAP(park) #${h} → mainWin ${fmtWin(mw)}`);
            meta.win = mw;
            win = mw;
          }
        }
      }
    }

    if (CONFIG.HIDE_STRATEGY === 'minimize') {
      if (!win.isMinimized()) win.minimize();
      if (!STATE.parked.has(h)) {
        STATE.lastWorkspaceSwitchAt = nowMs();
        if (meta.pid) newlyParkedPids.add(meta.pid);
        dlog('layout', () => `PARK(min) #${h} ${meta.appName || '?'}:${meta.title || '?'}`);
      }
      STATE.parked.add(h);
      meta.lastAppliedRect = null;
      return;
    }
    const scr = screen || win.screen() || Screen.main();
    if (!scr) return;
    win.setTopLeft(parkPoint(scr));
    if (!STATE.parked.has(h)) {
      STATE.lastWorkspaceSwitchAt = nowMs();
      if (meta.pid) newlyParkedPids.add(meta.pid);
      dlog('layout', () => `PARK #${h} ${meta.appName || '?'}:${meta.title || '?'}`);
    }
    STATE.parked.add(h);
    meta.lastAppliedRect = null;
  } catch (e) {}
}

export function unparkWindow(winHash: number): boolean {
  const h = Number(winHash);
  if (!STATE.parked.has(h)) return false;
  const meta = STATE.windows[h];
  if (meta) {
    meta.lastAppliedRect = null;
    if (meta.win) {
      try {
        const app = meta.win.app();
        if (app && app.isHidden()) app.show();
      } catch (e) {}
      if (CONFIG.HIDE_STRATEGY === 'minimize') {
        try {
          if (meta.win.isMinimized()) meta.win.unminimize();
        } catch (e) {}
      }
    }
  }
  STATE.parked.delete(h);
  dlog('layout', () => `UNPARK #${h} ${meta ? `${meta.appName || '?'}:${meta.title || '?'}` : '?'}`);
  return true;
}

let hasRestoredOnExit = false;

/**
 * Restores every managed, parked, shaded, and WM-minimized window back to its pre-WM
 * size and position (`initialRect`), tears down HUD/background overlays, and marks the
 * persisted restore ledger as inactive (`active: false`) while preserving the final
 * snapshot on disk for standalone `restore.sh` / `restore.cmd` recovery.
 */
export function restoreAllWindowsOnExit(): number {
  if (hasRestoredOnExit) return 0;
  hasRestoredOnExit = true;

  cancelPendingFocusAssert();
  cancelPendingRestoreLedgerTimer();
  STATE.wmPaused = true;
  setEventGuard(5000);

  // 1. Close HUD, tab-bar overlays, prompts, and native desktop_bg surfaces
  try {
    hideAllPooledFrameBars(0);
  } catch (e) {}
  const modalsToClose = [
    STATE.hudModal,
    STATE.toastModal,
    STATE.promptModal,
    STATE.helpModal,
    STATE.helpSearchModal,
  ];
  for (const m of modalsToClose) {
    if (!m) continue;
    try {
      m.close();
    } catch (e) {}
  }
  STATE.hudShown = false;
  STATE.toastShown = false;
  STATE.helpShown = false;
  if (typeof Phoenix !== 'undefined' && typeof Phoenix.publishHud === 'function') {
    try {
      Phoenix.publishHud(null);
    } catch (e) {}
  }
  if (!isNonMac()) {
    try {
      syncMacDesktopBgDaemon(false);
    } catch (e) {}
  }

  // 2. Restore any parked non-normal auxiliary panels (e.g. Finder Quick Look / Info panels)
  newlyParkedPids.clear();
  for (const [, entry] of Array.from(parkedAuxPanels.entries())) {
    try {
      entry.win.setTopLeft({ x: entry.rect.x, y: entry.rect.y });
    } catch (e) {}
  }
  parkedAuxPanels.clear();

  // 3. Collect WM-minimized window hashes so they are unminimized before restoring frames
  const wmMinimizedHashes = new Set<number>();
  for (const m of STATE.minimized) {
    wmMinimizedHashes.add(Number(m.hash));
  }
  STATE.minimized = [];

  // 4. Restore every tracked window in STATE.windows to its original pre-WM size & position
  let restoredCount = 0;
  const restoredHashes = new Set<number>();
  for (const hStr of Object.keys(STATE.windows)) {
    const h = Number(hStr);
    const meta = STATE.windows[h];
    if (!meta || !meta.win) continue;
    const wasParked = STATE.parked.has(h);
    const wasWmMinimized =
      wmMinimizedHashes.has(h) || (wasParked && CONFIG.HIDE_STRATEGY === 'minimize');

    try {
      const win = refreshActiveNativeTabHandle(meta);
      const app = win.app();
      if (wasParked && app) {
        try {
          if (app.isHidden()) app.show();
        } catch (e) {}
      }
      if (wasWmMinimized) {
        try {
          if (win.isMinimized()) win.unminimize();
        } catch (e) {}
      } else {
        // Respect user-initiated OS minimize if WM neither parked nor minimized this window
        let userMinimized = false;
        try {
          userMinimized = Boolean(!wasParked && win.isMinimized());
        } catch (e) {}
        if (userMinimized) {
          STATE.parked.delete(h);
          STATE.shaded.delete(h);
          restoredHashes.add(h);
          continue;
        }
      }

      let winScr: Screen | null = null;
      try {
        winScr = win.screen() || null;
      } catch (e) {}
      const preferredScreenId = meta.lastPlacement?.screenId || (winScr ? winScr.identifier() : null);
      const targetRect = clampRestoreRectToConnectedScreens(
        meta.initialRect || meta.floatRect,
        preferredScreenId,
        winScr
      );

      win.setFrame(targetRect);
      meta.lastAppliedRect = { ...targetRect };
      STATE.parked.delete(h);
      STATE.shaded.delete(h);
      restoredHashes.add(h);
      restoredCount += 1;
      dlog('layout', () => `EXIT-RESTORE #${h} ${meta.appName || '?'}:${meta.title || '?'} -> ${fmtRect(targetRect)}`);
    } catch (e) {}
  }

  // 5. Rescue any unclaimed carryover windows from a hot-reload that are still parked/shaded
  const unclaimed = getUnclaimedInheritedEntries();
  if (unclaimed.length > 0) {
    try {
      for (const app of App.all() || []) {
        let pid = 0;
        try {
          pid = app.processIdentifier();
        } catch (e) {
          continue;
        }
        const matching = unclaimed.filter((e) => !restoredHashes.has(Number(e.hash)) && (!e.pid || e.pid === pid));
        if (matching.length === 0) continue;
        let wins: Window[] = [];
        try {
          wins = app.windows() || [];
        } catch (e) {
          continue;
        }
        for (const w of wins) {
          let wh = 0;
          try {
            wh = Number(w.hash()) || 0;
          } catch (e) {
            continue;
          }
          if (!wh || restoredHashes.has(wh)) continue;
          const entry = matching.find((e) => Number(e.hash) === wh);
          if (!entry) continue;
          try {
            const live = w.frame();
            if (live && isParkedOrShadedRect(live)) {
              const target = clampRestoreRectToConnectedScreens(entry.rect, entry.screenId, w.screen() || null);
              w.setFrame(target);
              restoredHashes.add(wh);
              restoredCount += 1;
            }
          } catch (e) {}
        }
      }
    } catch (e) {}
  }

  // Mark ledger inactive so next fresh Phoenix startup captures fresh pre-WM frames,
  // while keeping the final entries list on disk for standalone restore.sh / restore.cmd.
  persistWindowRestoreLedger(false);
  return restoredCount;
}

export function getWindowTargetRect(winHash: number, frameRect: Rectangle): Rectangle {
  const h = Number(winHash);
  let target = frameRect;
  if (STATE.pseudotiled.has(h)) {
    const meta = STATE.windows[h];
    const rulePt = resolveRulePseudotileRectForHash(h, frameRect);
    const hasManualFloatSize = Boolean(
      meta && meta.floatRect && meta.floatRect.width >= 100 && meta.floatRect.height >= 60
    );
    const prefW = hasManualFloatSize
      ? meta!.floatRect!.width
      : rulePt && rulePt.hasSize
      ? rulePt.rect.width
      : Math.round(frameRect.width * 0.65);
    const prefH = hasManualFloatSize
      ? meta!.floatRect!.height
      : rulePt && rulePt.hasSize
      ? rulePt.rect.height
      : Math.round(frameRect.height * 0.65);
    const width = Math.min(prefW, frameRect.width);
    const height = Math.min(prefH, frameRect.height);
    let x = frameRect.x + Math.max(0, Math.round((frameRect.width - width) / 2));
    let y = frameRect.y + Math.max(0, Math.round((frameRect.height - height) / 2));
    if (rulePt && rulePt.hasPos) {
      x = rulePt.rect.x;
      y = rulePt.rect.y;
      // Re-clamp position if manual width/height differs from rulePt's
      x = Math.max(frameRect.x, Math.min(frameRect.x + frameRect.width - width, x));
      y = Math.max(frameRect.y, Math.min(frameRect.y + frameRect.height - height, y));
    }
    target = { x, y, width, height };
  }
  if (STATE.shaded.has(h)) {
    return {
      x: target.x,
      y: target.y,
      width: target.width,
      height: CONFIG.SHADE_HEIGHT,
    };
  }
  return target;
}

export function getFloatingFrameTabTargetRect(
  winHash: number,
  ff: FrameNode,
  bounds: Rectangle
): Rectangle {
  const h = Number(winHash);
  const baseFrameRect = ff.floatRect || bounds;
  const effFrameRect = getEffectiveFrameRect(ff, baseFrameRect, bounds, CONFIG.GAP);
  let target = effFrameRect;
  if (STATE.pseudotiled.has(h)) {
    const meta = STATE.windows[h];
    if (meta && meta.pseudoFloatRect && meta.pseudoFloatRect.width >= 100 && meta.pseudoFloatRect.height >= 60) {
      target = { ...meta.pseudoFloatRect };
    } else if (meta && meta.floatRect && meta.floatRect.width >= 100 && meta.floatRect.height >= 60) {
      target = { ...meta.floatRect };
    }
  }
  if (STATE.shaded.has(h)) {
    return {
      x: target.x,
      y: target.y,
      width: target.width,
      height: CONFIG.SHADE_HEIGHT,
    };
  }
  return target;
}

export const NOTION_TAB_STRIP_HEIGHT = 20;
export const HLWM_TITLE_BAR_HEIGHT = 20;

export function shouldShowHlwmTitleBar(frame: FrameNode, isScratchpad = false): boolean {
  if (STATE.fakeNotionWM || !STATE.desktopBg || isScratchpad || frame.isFloating) return false;
  const n = frame.tabs.length;
  if (n === 0) return false;
  const algo = frame.layout || 'vertical';
  switch (STATE.titleWhen) {
    case 'never':
      return false;
    case 'multiple_tabs':
      return algo === 'max' && n >= 2;
    case 'one_tab':
      return algo === 'max' && n >= 1;
    case 'always':
    default:
      return true;
  }
}

export function getHlwmTitleBarVisualHeight(scr?: Screen | null): number {
  const s = getScreenScale(scr);
  return s > 1 ? Math.max(16, Math.round(HLWM_TITLE_BAR_HEIGHT * s)) : HLWM_TITLE_BAR_HEIGHT;
}

export function getHlwmTitleBarHeight(scr?: Screen | null): number {
  const ss = scr ? getScreenState(scr) : null;
  const s = getScreenScale(scr);
  const headerBottom = Math.max(0, Math.round(ss?.physicalPad?.headerBottom || 0));
  if (s > 1) {
    return (
      Math.max(16, Math.round(HLWM_TITLE_BAR_HEIGHT * s)) +
      (headerBottom > 0 ? Math.ceil(headerBottom * s) : 0)
    );
  }
  return HLWM_TITLE_BAR_HEIGHT + headerBottom;
}

export function getNotionTabStripHeight(scr?: Screen | null, frameRect?: Rectangle | null): number {
  const ss = scr ? getScreenState(scr) : null;
  const s = getScreenScale(scr);
  const headerTop = Math.max(0, Math.round(ss?.physicalPad?.headerTop || 0));
  const headerBottom = Math.max(0, Math.round(ss?.physicalPad?.headerBottom || 0));
  const topRowThreshold = Math.max(0, Number(CONFIG.GAP) || 0) + 4;
  const msplitStripHeight = () => {
    if (s > 1) {
      return (
        Math.max(16, Math.ceil(18 * s)) +
        (headerTop > 0 ? Math.ceil(headerTop * s) : 0) +
        (headerBottom > 0 ? Math.ceil(headerBottom * s) : 0)
      );
    }
    return 18 + headerTop + headerBottom;
  };
  if (STATE.desktopBg && isLayeredTopBarHeaderType(STATE.headerType)) {
    if (!isMsplitHeaderType(STATE.headerType) || !frameRect || !scr || !ss) {
      return 0;
    }
    const physBounds = getEffectivePhysicalBounds(ss, scr.flippedVisibleFrame(), scr);
    if (frameRect.y <= physBounds.y + topRowThreshold) {
      return 0;
    }
    return msplitStripHeight();
  }
  if (STATE.desktopBg && isMsplitHeaderType(STATE.headerType) && frameRect && scr && ss) {
    const physBounds = getEffectivePhysicalBounds(ss, scr.flippedVisibleFrame(), scr);
    if (frameRect.y > physBounds.y + topRowThreshold) {
      return msplitStripHeight();
    }
  }
  if (s > 1) {
    return (
      Math.max(16, Math.round(NOTION_TAB_STRIP_HEIGHT * s)) +
      (headerBottom > 0 ? Math.ceil(headerBottom * s) : 0)
    );
  }
  return NOTION_TAB_STRIP_HEIGHT + headerBottom;
}

/**
 * Computes per-window rects inside a frame according to its herbstluftwm-style layout algorithm:
 * - 'max'        : all windows fill the frame (tabbed/stacked, active on top)
 * - 'vertical'   : windows stacked top-to-bottom inside the frame
 * - 'horizontal' : windows tiled left-to-right inside the frame
 * - 'grid'       : windows arranged in a balanced 2D grid (last row expands to fill width)
 *
 * In fakeNotionWM + live desktopBg mode, reserves the top `NOTION_TAB_STRIP_HEIGHT` px
 * (DPI-scaled on Windows) for the native look_newviolet segmented tab strip so every code path
 * (applyLayout, switchTabInActiveFrame, etc.) keeps client windows aligned flush below the strip.
 *
 * This reservation must depend only on mode and background state, never on focus,
 * Scratchpad visibility, or overlay header visibility. Header hiding is presentation
 * only (native renderers skip drawing the strip); coupling client geometry to it
 * made every tiled window jump 20px on each tiled/floating focus change.
 */
export function computeRawFrameTileRects(frame: FrameNode, rect: Rectangle): Rectangle[] {
  const n = frame.tabs.length;
  if (n === 0) return [];
  const algo = frame.layout || 'vertical';
  if (n === 1 || algo === 'max') {
    return frame.tabs.map(() => ({ ...rect }));
  }

  const g = CONFIG.GAP;
  const out: Rectangle[] = [];

  if (algo === 'vertical') {
    const totalGap = g * (n - 1);
    const usableH = Math.max(80, rect.height - totalGap);
    let y = rect.y;
    for (let i = 0; i < n; i++) {
      const h = i === n - 1 ? Math.max(60, rect.y + rect.height - y) : Math.max(60, Math.round(usableH / n));
      out.push({ x: rect.x, y, width: rect.width, height: h });
      y += h + g;
    }
    return out;
  }

  if (algo === 'horizontal') {
    const totalGap = g * (n - 1);
    const usableW = Math.max(120, rect.width - totalGap);
    let x = rect.x;
    for (let i = 0; i < n; i++) {
      const w = i === n - 1 ? Math.max(100, rect.x + rect.width - x) : Math.max(100, Math.round(usableW / n));
      out.push({ x, y: rect.y, width: w, height: rect.height });
      x += w + g;
    }
    return out;
  }

  // 'grid'
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const totalGapY = g * (rows - 1);
  const usableH = Math.max(80, rect.height - totalGapY);
  const baseRowH = Math.max(60, Math.round(usableH / rows));

  let idx = 0;
  let y = rect.y;
  for (let r = 0; r < rows; r++) {
    const itemsInRow = r === rows - 1 ? n - idx : cols;
    const rowH = r === rows - 1 ? Math.max(60, rect.y + rect.height - y) : baseRowH;
    const totalGapX = g * (itemsInRow - 1);
    const usableW = Math.max(120, rect.width - totalGapX);
    let x = rect.x;
    for (let c = 0; c < itemsInRow; c++) {
      const colW =
        c === itemsInRow - 1
          ? Math.max(100, rect.x + rect.width - x)
          : Math.max(100, Math.round(usableW / itemsInRow));
      out.push({ x, y, width: colW, height: rowH });
      x += colW + g;
      idx++;
    }
    y += rowH + g;
  }
  return out;
}

export function computeFrameClientRects(
  frame: FrameNode,
  rawRect: Rectangle,
  scr?: Screen | null,
  isScratchpad?: boolean
): Rectangle[] {
  const n = frame.tabs.length;
  if (n === 0) return [];
  if (STATE.fakeNotionWM) {
    const stripH = getNotionTabStripHeight(scr, rawRect);
    const rect: Rectangle =
      STATE.desktopBg && !frame.isFloating && stripH > 0 && rawRect.height > stripH + 40
        ? {
            x: rawRect.x,
            y: rawRect.y + stripH,
            width: rawRect.width,
            height: rawRect.height - stripH,
          }
        : rawRect;
    return computeRawFrameTileRects(frame, rect);
  }

  const rawTiles = computeRawFrameTileRects(frame, rawRect);
  if (!shouldShowHlwmTitleBar(frame, Boolean(isScratchpad))) {
    return rawTiles;
  }
  const stripH = getHlwmTitleBarHeight(scr);
  if (stripH <= 0) return rawTiles;
  return rawTiles.map((t) =>
    t.height > stripH + 40
      ? {
          x: t.x,
          y: t.y + stripH,
          width: t.width,
          height: t.height - stripH,
        }
      : t
  );
}

function applyWindowFrameIfNeeded(
  meta: { win: Window; lastAppliedRect: Rectangle | null },
  targetRect: Rectangle,
  forceResize: boolean,
  wasParked: boolean
): boolean {
  const needsCheck =
    forceResize ||
    wasParked ||
    !meta.lastAppliedRect ||
    !rectAlmostEqual(meta.lastAppliedRect, targetRect, 3);
  if (!needsCheck) return false;

  // Avoid slow macOS Accessibility setFrame IPC when the window is already at targetRect
  if (!wasParked) {
    try {
      const live = meta.win.frame();
      if (live && rectAlmostEqual(live, targetRect, 3)) {
        meta.lastAppliedRect = { ...targetRect };
        return false;
      }
    } catch (e) {
      dlog('route', () => `STALE-HANDLE frame-read failed ${fmtWin(meta.win)}`);
    }
  }

  try {
    meta.win.setFrame(targetRect);
    meta.lastAppliedRect = { ...targetRect };
    dlog('layout', () => `SETFRAME ${fmtWin(meta.win)} → ${fmtRect(targetRect)}`);
    return true;
  } catch (e) {
    dlog('route', () => `STALE-HANDLE setFrame failed ${fmtWin(meta.win)} → ${fmtRect(targetRect)}`);
    return false;
  }
}

/**
 * Resizes/positions all windows in a frame (inactive tabs first, active tab LAST),
 * and focuses BEFORE raising so Tab 1 (index 0) and same-app windows always switch reliably.
 */
export function applyFrameTabsGeometry(
  frame: FrameNode | null | undefined,
  rect: Rectangle | undefined,
  options?: ApplyFrameOptions
): void {
  if (!frame || !rect) return;
  const opts = options || {};

  normalizeFrameTabsAndScroll(frame);
  if (frame.tabs.length === 0) return;

  const clientRects = computeFrameClientRects(frame, rect, opts.screen, opts.isScratchpad);
  const effectiveAlgo = frame.layout || 'vertical';
  const isMultiTiled = frame.tabs.length > 1 && effectiveAlgo !== 'max';
  const activeHashPre = frame.tabs[frame.activeTab];
  const activePidPre = activeHashPre && STATE.windows[activeHashPre] ? STATE.windows[activeHashPre].pid : null;
  let anyMovedOrUnparked = false;

  // 1. Handle INACTIVE tabs first:
  //    - In 'max' (tabbed) frames, park inactive tabs off-screen so activating another window
  //      of the same app (e.g. Ghostty/Chrome) in a sibling split or VM can never cause an
  //      inactive tab to bleed through on top of this frame's active window.
  //    - In multi-tiled frames ('vertical'/'horizontal'/'grid'), unpark & place every tab.
  for (let i = 0; i < frame.tabs.length; i++) {
    if (i === frame.activeTab) continue;
    const h = frame.tabs[i];
    const meta = STATE.windows[h];
    if (!meta || !meta.win) continue;

    if (effectiveAlgo === 'max') {
      parkWindow(h);
      continue;
    }

    const targetRect = getWindowTargetRect(h, clientRects[i] || rect);
    const wasParked = unparkWindow(h);
    if (applyWindowFrameIfNeeded(meta, targetRect, Boolean(opts.forceResize), wasParked)) {
      anyMovedOrUnparked = true;
    }
    if (isMultiTiled && (opts.focusActive || opts.bringToFront)) {
      // On macOS, AXRaise alone does not bring another app's window above the active desktop window,
      // so activate+focus+raise windows from other PIDs via focusWindowReliably.
      // For same-PID windows, only skip focus() if the app uses native macOS tab groups (NSWindowTabGroup),
      // and still raise() non-tab-group windows so multi-tiled same-app windows rise above lower layers.
      const samePid = Boolean(activePidPre && meta.pid === activePidPre);
      if (!samePid) {
        focusWindowReliably(meta.win);
      } else {
        let usesNativeTabs = false;
        try {
          usesNativeTabs = appUsesNativeMacOSTabs(meta.win.app());
        } catch (e) {}
        if (!usesNativeTabs) {
          try {
            meta.win.raise();
          } catch (e) {}
        }
      }
    }
  }

  // 2. Position/resize the ACTIVE tab LAST so it is never buried by background tab resizes
  const activeHash = frame.tabs[frame.activeTab];
  const activeMeta = STATE.windows[activeHash];
  if (!activeMeta || !activeMeta.win) return;

  const activeTargetRect = getWindowTargetRect(activeHash, clientRects[frame.activeTab] || rect);
  const activeWasParked = unparkWindow(activeHash);
  if (applyWindowFrameIfNeeded(activeMeta, activeTargetRect, Boolean(opts.forceResize), activeWasParked)) {
    anyMovedOrUnparked = true;
  }

  // Focus first (activates app + sets AXMain), then raise second (AXRaise onto top of window stack)
  if (opts.focusActive || opts.bringToFront) {
    if (opts.focusActive) {
      recordWindowFocus(activeHash);
    }
    focusWindowReliably(activeMeta.win);
  } else if (opts.raiseActive || anyMovedOrUnparked) {
    try {
      activeMeta.win.raise();
    } catch (e) {}
  }
}

function workspaceHasAnyWindow(ws: WorkspaceState | undefined): boolean {
  if (!ws) return false;
  if (getLeafFrames(ws.root).some((f) => f.tabs.some((h) => Boolean(STATE.windows[h]?.win)))) {
    return true;
  }
  return getContainerFloatingFrames(ws).some((f) => f.tabs.some((h) => Boolean(STATE.windows[h]?.win)));
}

function snapshotAndParkFloatingFrames(floatingFrames: FrameNode[], scr: Screen): void {
  for (const ff of floatingFrames) {
    for (let i = 0; i < ff.tabs.length; i++) {
      const h = ff.tabs[i];
      if (i === ff.activeTab && !STATE.parked.has(h) && !STATE.shaded.has(h)) {
        const meta = STATE.windows[h];
        if (meta && meta.win) {
          try {
            const live = meta.win.frame();
            if (live && live.width >= 100 && live.height >= 60) {
              if (STATE.pseudotiled.has(h)) {
                meta.pseudoFloatRect = { ...live };
              } else if (!ff.maxH && !ff.maxV) {
                ff.floatRect = { ...live };
                meta.floatRect = { ...live };
              }
            }
          } catch (e) {}
        }
      }
      parkWindow(h, scr);
    }
  }
}

function pickMostRecentFloatingFrameHash(floatingFrames: FrameNode[]): number | null {
  let bestHash: number | null = null;
  let bestRank = Infinity;
  for (const ff of floatingFrames) {
    normalizeFrameTabsAndScroll(ff);
    if (ff.tabs.length === 0) continue;
    const ah = ff.tabs[ff.activeTab];
    if (!ah || !STATE.windows[ah]?.win) continue;
    const rank = STATE.focusHistory.indexOf(ah);
    if (rank !== -1 && rank < bestRank) {
      bestRank = rank;
      bestHash = ah;
    } else if (bestHash === null) {
      bestHash = ah;
    }
  }
  return bestHash;
}

function layoutFloatingFramesList(
  container: { root?: LayoutNode; floatingFrames?: FrameNode[]; activeFloatingFrameId?: string | null },
  bounds: Rectangle,
  scr: Screen,
  shouldFocusContainer: boolean,
  bringLayerToFront: boolean,
  opts: ApplyLayoutOptions,
  preferredHash: number | null
): void {
  if (!container.floatingFrames || container.floatingFrames.length === 0) return;
  for (let i = container.floatingFrames.length - 1; i >= 0; i--) {
    const ff = container.floatingFrames[i];
    ff.tabs = ff.tabs.filter((h) => Boolean(STATE.windows[h] && STATE.windows[h].win));
    if (ff.tabs.length === 0) {
      container.floatingFrames.splice(i, 1);
      continue;
    }
    normalizeFrameTabsAndScroll(ff);
  }
  if (container.floatingFrames.length === 0) return;

  const order = [...container.floatingFrames].sort((a, b) => {
    const aPref = preferredHash !== null && a.tabs[a.activeTab] === preferredHash ? 1 : 0;
    const bPref = preferredHash !== null && b.tabs[b.activeTab] === preferredHash ? 1 : 0;
    return aPref - bPref;
  });

  for (const ff of order) {
    for (let i = 0; i < ff.tabs.length; i++) {
      if (i !== ff.activeTab) {
        parkWindow(ff.tabs[i], scr);
      }
    }
    const activeHash = ff.tabs[ff.activeTab];
    const meta = STATE.windows[activeHash];
    if (!meta || !meta.win) continue;
    const win = refreshActiveNativeTabHandle(meta);
    const wasParked = unparkWindow(activeHash);

    if (!ff.floatRect || ff.floatRect.width < 100 || ff.floatRect.height < 60) {
      if (meta.floatRect && meta.floatRect.width >= 100 && meta.floatRect.height >= 60) {
        ff.floatRect = { ...meta.floatRect };
      } else if (
        STATE.floatPlacement === 'client' &&
        meta.initialRect &&
        meta.initialRect.width >= 80 &&
        meta.initialRect.height >= 60
      ) {
        ff.floatRect = { ...meta.initialRect };
      } else {
        let clientLive: Rectangle | null = null;
        if (STATE.floatPlacement === 'client' && !wasParked) {
          try {
            const live = win.frame();
            if (live && live.width >= 80 && live.height >= 60) clientLive = { ...live };
          } catch (e) {}
        }
        if (clientLive) {
          ff.floatRect = clientLive;
        } else {
          const w = Math.max(240, Math.round(bounds.width * 0.64));
          const h = Math.max(180, Math.round(bounds.height * 0.68));
          ff.floatRect = {
            x: Math.round(bounds.x + (bounds.width - w) / 2),
            y: Math.round(bounds.y + (bounds.height - h) / 2),
            width: w,
            height: h,
          };
        }
      }
    } else if (!wasParked && !STATE.shaded.has(activeHash)) {
      try {
        const live = win.frame();
        if (live && live.width >= 100 && live.height >= 60) {
          if (STATE.pseudotiled.has(activeHash)) {
            if (
              !meta.pseudoFloatRect ||
              (!opts.forceResize &&
                (!meta.lastAppliedRect ||
                  (rectAlmostEqual(meta.lastAppliedRect, meta.pseudoFloatRect, 3) &&
                    !rectAlmostEqual(live, meta.lastAppliedRect, 3))))
            ) {
              meta.pseudoFloatRect = { ...live };
            }
          } else if (
            !ff.maxH &&
            !ff.maxV &&
            (!opts.forceResize ||
              (meta.lastAppliedRect &&
                rectAlmostEqual(meta.lastAppliedRect, ff.floatRect, 3) &&
                !rectAlmostEqual(live, meta.lastAppliedRect, 3)))
          ) {
            if (!rectAlmostEqual(live, ff.floatRect, 3)) {
              for (const th of ff.tabs) {
                if (th !== activeHash && !STATE.pseudotiled.has(th) && STATE.windows[th]) {
                  STATE.windows[th].lastAppliedRect = null;
                }
              }
            }
            ff.floatRect = { ...live };
          }
        }
      } catch (e) {}
    }

    if (STATE.pseudotiled.has(activeHash) && (!meta.pseudoFloatRect || meta.pseudoFloatRect.width < 100 || meta.pseudoFloatRect.height < 60)) {
      meta.pseudoFloatRect = { ...ff.floatRect };
    }
    meta.floatRect = { ...ff.floatRect };
    const targetRect = getFloatingFrameTabTargetRect(activeHash, ff, bounds);
    const moved = applyWindowFrameIfNeeded(meta, targetRect, Boolean(opts.forceResize), wasParked);
    const isPref = preferredHash !== null && activeHash === preferredHash;
    const activeTabRank = STATE.focusHistory.indexOf(activeHash);
    const tiledCoveredNewer = getLeafFrames(container.root).some((tf) => {
      if (tf.tabs.length === 0) return false;
      const th = tf.tabs[Math.max(0, Math.min(tf.activeTab, tf.tabs.length - 1))];
      const tr = th ? STATE.focusHistory.indexOf(th) : -1;
      if (tr === -1 || (activeTabRank !== -1 && tr >= activeTabRank)) return false;
      return isRectSignificantlyOccludedBy(ff.floatRect, getWindowLiveOrLastRect(th));
    });
    if (isPref && shouldFocusContainer) {
      container.activeFloatingFrameId = ff.id;
      recordWindowFocus(activeHash);
      focusWindowReliably(win);
    } else if (!tiledCoveredNewer && (bringLayerToFront || wasParked || isPref)) {
      try {
        win.raise();
      } catch (e) {}
    }
  }
}

export function computeZoomRect(bounds: Rectangle): Rectangle {
  const gap = CONFIG.GAP;
  return {
    x: Math.round(bounds.x + gap),
    y: Math.round(bounds.y + gap),
    width: Math.max(200, Math.round(bounds.width - gap * 2)),
    height: Math.max(140, Math.round(bounds.height - gap * 2)),
  };
}

/**
 * Tmux-style non-destructive zoom layout: fills the container bounds with the active
 * frame's active window and parks all other windows in the same container.
 * Returns false if the active frame has no valid window (caller should auto-unzoom).
 */
function layoutZoomedContainer(
  root: LayoutNode,
  activeFrameId: string,
  bounds: Rectangle,
  scr: Screen,
  shouldFocus: boolean,
  bringLayerToFront: boolean,
  opts: ApplyLayoutOptions,
  isScratchpad?: boolean
): boolean {
  const activeFrame = findFrameById(root, activeFrameId);
  if (!activeFrame) return false;
  normalizeFrameTabsAndScroll(activeFrame);
  if (activeFrame.tabs.length === 0) return false;

  const activeHash = activeFrame.tabs[activeFrame.activeTab];
  const activeMeta = STATE.windows[activeHash];
  if (!activeMeta || !activeMeta.win) return false;

  // Park all other windows in this container so they don't peek behind the zoomed window
  const allFrames = getLeafFrames(root);
  for (const f of allFrames) {
    for (const h of f.tabs) {
      if (h === activeHash) continue;
      parkWindow(h, scr);
    }
  }

  const rawZoomRect = computeZoomRect(bounds);
  const stripH = STATE.fakeNotionWM
    ? getNotionTabStripHeight(scr, rawZoomRect)
    : shouldShowHlwmTitleBar(activeFrame, Boolean(isScratchpad))
    ? getHlwmTitleBarHeight(scr)
    : 0;
  const zoomRect: Rectangle =
    !isScratchpad && STATE.desktopBg && stripH > 0 && rawZoomRect.height > stripH + 40
      ? {
          x: rawZoomRect.x,
          y: rawZoomRect.y + stripH,
          width: rawZoomRect.width,
          height: rawZoomRect.height - stripH,
        }
      : rawZoomRect;
  const targetRect: Rectangle = STATE.shaded.has(activeHash)
    ? {
        x: zoomRect.x,
        y: zoomRect.y,
        width: zoomRect.width,
        height: CONFIG.SHADE_HEIGHT,
      }
    : zoomRect;

  const wasParked = unparkWindow(activeHash);
  const moved = applyWindowFrameIfNeeded(activeMeta, targetRect, Boolean(opts.forceResize), wasParked);

  if (shouldFocus || bringLayerToFront) {
    if (shouldFocus) {
      recordWindowFocus(activeHash);
    }
    focusWindowReliably(activeMeta.win);
  } else if (opts.raiseActive || moved) {
    try {
      activeMeta.win.raise();
    } catch (e) {}
  }

  return true;
}

function layoutWorkspaceInBounds(
  ws: WorkspaceState,
  bounds: Rectangle,
  scr: Screen,
  shouldFocusWs: boolean,
  bringLayerToFront: boolean,
  opts: ApplyLayoutOptions
): void {
  const wsFrames = getLeafFrames(ws.root);
  if (!findNodeById(ws.root, ws.activeFrameId) && wsFrames.length > 0) {
    ws.activeFrameId = wsFrames[0].id;
  }
  if (!workspaceHasAnyWindow(ws)) {
    if (ws.zoomed) ws.zoomed = false;
    return;
  }

  if (ws.floating) {
    let cascadeIdx = 0;
    const allWsHashes: number[] = [];
    for (const f of wsFrames) {
      normalizeFrameTabsAndScroll(f);
      for (const h of f.tabs) {
        if (!allWsHashes.includes(h)) allWsHashes.push(h);
      }
    }

    const activeWsFrame = findFrameById(ws.root, ws.activeFrameId);
    let activeWinHash: number | null =
      activeWsFrame && activeWsFrame.tabs.length > 0
        ? activeWsFrame.tabs[activeWsFrame.activeTab]
        : null;
    if (!activeWinHash || !STATE.windows[activeWinHash]?.win) {
      activeWinHash =
        STATE.focusHistory.find((h) => allWsHashes.includes(h) && Boolean(STATE.windows[h]?.win)) ||
        allWsHashes[0] ||
        null;
    }

    if (ws.zoomed && activeWinHash !== null && STATE.windows[activeWinHash]?.win) {
      for (const h of allWsHashes) {
        if (h === activeWinHash) continue;
        parkWindow(h, scr);
      }
      const meta = STATE.windows[activeWinHash];
      const zoomRect = computeZoomRect(bounds);
      const targetRect: Rectangle = STATE.shaded.has(activeWinHash)
        ? { x: zoomRect.x, y: zoomRect.y, width: zoomRect.width, height: CONFIG.SHADE_HEIGHT }
        : zoomRect;
      const wasParked = unparkWindow(activeWinHash);
      const moved = applyWindowFrameIfNeeded(meta, targetRect, Boolean(opts.forceResize), wasParked);
      if (shouldFocusWs || bringLayerToFront) {
        if (shouldFocusWs) recordWindowFocus(activeWinHash);
        focusWindowReliably(meta.win);
      } else if (opts.raiseActive || moved) {
        try {
          meta.win.raise();
        } catch (e) {}
      }
      return;
    } else if (ws.zoomed) {
      ws.zoomed = false;
    }

    const activePidPre = activeWinHash !== null && STATE.windows[activeWinHash] ? STATE.windows[activeWinHash].pid : null;

    const placeFloatingWsWin = (h: number, isActive: boolean) => {
      const meta = STATE.windows[h];
      if (!meta || !meta.win) return;
      const win = refreshActiveNativeTabHandle(meta);
      const wasParked = unparkWindow(h);
      if (!meta.floatRect) {
        if (STATE.floatPlacement === 'client') {
          if (meta.initialRect && meta.initialRect.width >= 80 && meta.initialRect.height >= 60) {
            meta.floatRect = { ...meta.initialRect };
          } else if (!wasParked) {
            try {
              const live = win.frame();
              if (live && live.width >= 80 && live.height >= 60) {
                meta.floatRect = { ...live };
              }
            } catch (e) {}
          }
        }
        if (!meta.floatRect) {
          const off = (cascadeIdx * 28) % 140;
          meta.floatRect = {
            x: Math.round(bounds.x + bounds.width * 0.14 + off),
            y: Math.round(bounds.y + bounds.height * 0.12 + off),
            width: Math.round(bounds.width * 0.62),
            height: Math.round(bounds.height * 0.66),
          };
        }
      } else if (!wasParked && !STATE.shaded.has(h)) {
        try {
          const live = win.frame();
          if (
            live &&
            live.width >= 100 &&
            live.height >= 60 &&
            (!opts.forceResize ||
              (meta.lastAppliedRect &&
                rectAlmostEqual(meta.lastAppliedRect, meta.floatRect, 3) &&
                !rectAlmostEqual(live, meta.lastAppliedRect, 3)))
          ) {
            meta.floatRect = { ...live };
          }
        } catch (e) {}
      }
      cascadeIdx++;

      const targetRect = getWindowTargetRect(h, meta.floatRect);
      applyWindowFrameIfNeeded(meta, targetRect, Boolean(opts.forceResize), wasParked);
      if (isActive && shouldFocusWs) {
        recordWindowFocus(h);
        focusWindowReliably(win);
      } else if (bringLayerToFront) {
        // Bring every app in the floating VM above underlying Physical windows via app.activate(),
        // skipping same-PID sibling handles so native tabs (e.g. Ghostty) are never flipped.
        if (!activePidPre || meta.pid !== activePidPre) {
          focusWindowReliably(win);
        } else {
          try {
            win.raise();
          } catch (e) {}
        }
      } else if (isActive && opts.raiseActive) {
        try {
          win.raise();
        } catch (e) {}
      }
    };

    for (const h of allWsHashes) {
      if (h === activeWinHash) continue;
      placeFloatingWsWin(h, false);
    }
    if (activeWinHash !== null) {
      placeFloatingWsWin(activeWinHash, true);
    }
    layoutFloatingFramesList(
      ws,
      bounds,
      scr,
      shouldFocusWs,
      bringLayerToFront,
      opts,
      getWorkspacePreferredFocusHash(ws, scr.identifier())
    );
    return;
  }

  if (ws.zoomed) {
    if (layoutZoomedContainer(ws.root, ws.activeFrameId, bounds, scr, shouldFocusWs, bringLayerToFront, opts)) {
      return;
    }
    ws.zoomed = false;
  }

  const wsRects = computeFrameRects(ws.root, bounds, CONFIG.GAP);

  for (const f of wsFrames) {
    if (f.id === ws.activeFrameId) continue;
    const effRect = getEffectiveFrameRect(f, wsRects[f.id], bounds, CONFIG.GAP);
    applyFrameTabsGeometry(f, effRect, {
      forceResize: opts.forceResize,
      raiseActive: bringLayerToFront,
      bringToFront: bringLayerToFront,
      focusActive: false,
      screen: scr,
    });
  }

  const activeWsFrame = findFrameById(ws.root, ws.activeFrameId);
  const preferredFocus = getWorkspacePreferredFocusHash(ws, scr.identifier());
  if (activeWsFrame) {
    const effRect = getEffectiveFrameRect(activeWsFrame, wsRects[activeWsFrame.id], bounds, CONFIG.GAP);
    applyFrameTabsGeometry(activeWsFrame, effRect, {
      forceResize: opts.forceResize,
      raiseActive: shouldFocusWs || bringLayerToFront || Boolean(opts.raiseActive) || activeWsFrame.maxH || activeWsFrame.maxV,
      bringToFront: bringLayerToFront,
      focusActive: shouldFocusWs && (!preferredFocus || activeWsFrame.tabs.includes(preferredFocus)),
      screen: scr,
    });
  }

  layoutFloatingFramesList(
    ws,
    bounds,
    scr,
    shouldFocusWs,
    bringLayerToFront,
    opts,
    preferredFocus
  );
}

export function applyLayout(screen?: Screen, options?: ApplyLayoutOptions): void {
  if (STATE.isApplyingLayout) return;
  const opts = options || {};
  const scr = screen || currentScreen();
  if (!scr) return;

  // When Window Management is PAUSED (F12), keep existing windows & layout untouched
  if (STATE.wmPaused && !opts.ignorePause) {
    renderPersistentHUD(scr);
    renderFrameTabBars(scr);
    return;
  }

  const ss = getScreenState(scr);
  if (!ss) return;
  dlog('layout', () => {
    const ws = ss.workspaces[ss.activeWsIndex];
    const af = ws ? findFrameById(ws.root, ws.activeFrameId) : null;
    const afDesc = af ? `${af.id}[${af.layout || 'vertical'}](${af.tabs.length}t)` : 'none';
    const vms = ss.virtualMonitors
      .filter((v) => isVirtualMonitorActiveForCurrentWs(v, ss))
      .map((v) => `${v.name}:ws${v.wsIndex}`)
      .join(',');
    return `layout> ws${ss.activeWsIndex}/${afDesc}${vms ? ` vms=[${vms}]` : ''}${ss.scratchpad.visible ? ' sp=vis' : ''} force=${Boolean(opts.forceResize)} raise=${Boolean(opts.raiseActive || opts.raiseAll)} focus=${Boolean(opts.focusActive)}`;
  });
  const svf = scr.flippedVisibleFrame();

  STATE.isApplyingLayout = true;
  newlyParkedPids.clear();
  setEventGuard(220);

  let didRestackLayers = false;
  try {
    const visibleWsIndices = getVisibleWorkspaceIndices(ss);
    const focusedVm = getFocusedVirtualMonitor(ss);
    const sp = ss.scratchpad;
    const spFrames = getLeafFrames(sp.root);
    const spFocused = Boolean(sp.visible && sp.focused);
    const spHasWindow =
      spFrames.some((f) => f.tabs.some((h) => Boolean(STATE.windows[h]?.win))) ||
      getContainerFloatingFrames(sp).some((f) => f.tabs.some((h) => Boolean(STATE.windows[h]?.win)));

    // 1. Park windows belonging to workspaces not visible on physical monitor or any visible VM
    for (let i = 0; i < ss.workspaces.length; i++) {
      if (visibleWsIndices.has(i)) continue;
      const wsFrames = getLeafFrames(ss.workspaces[i].root);
      for (const f of wsFrames) {
        for (const h of f.tabs) {
          parkWindow(h, scr);
        }
      }
      snapshotAndParkFloatingFrames(getContainerFloatingFrames(ss.workspaces[i]), scr);
    }

    const physWs = ss.workspaces[ss.activeWsIndex];
    const physBounds = getEffectivePhysicalBounds(ss, svf, scr);
    const visibleVms = ss.virtualMonitors.filter((v) => isVirtualMonitorActiveForCurrentWs(v, ss));

    const activeMonitorHasWindow = spFocused
      ? spHasWindow
      : focusedVm
      ? workspaceHasAnyWindow(ss.workspaces[focusedVm.wsIndex])
      : workspaceHasAnyWindow(physWs);

    // Only restack lower monitor layers via focus() when we are guaranteed to re-focus
    // the active monitor's window at the end — prevents focus from ever leaking to another monitor!
    const shouldRestackAll = Boolean(opts.raiseAll) && Boolean(opts.focusActive) && activeMonitorHasWindow;
    const shouldRaiseFocusedLayer =
      Boolean(opts.focusActive) && activeMonitorHasWindow && (visibleVms.length > 0 || sp.visible || Boolean(opts.raiseAll));
    didRestackLayers = shouldRestackAll || shouldRaiseFocusedLayer;

    // 2. Strict bottom-to-top monitor stacking (no z-order intermingling):
    //    - Non-focused monitors first (only raised when shouldRestackAll is true)
    //    - Focused monitor LAST (all its frames raised together, active window focused last)
    if (focusedVm) {
      if (physWs) {
        layoutWorkspaceInBounds(physWs, physBounds, scr, false, shouldRestackAll, {
          ...opts,
          raiseActive: false,
        });
      }
      for (const vm of visibleVms) {
        if (vm.id === focusedVm.id) continue;
        const vmWs = ss.workspaces[vm.wsIndex];
        if (!vmWs) continue;
        layoutWorkspaceInBounds(vmWs, getEffectiveVmBounds(ss, vm, svf), scr, false, shouldRestackAll, {
          ...opts,
          raiseActive: false,
        });
      }
      const focusedVmWs = ss.workspaces[focusedVm.wsIndex];
      if (focusedVmWs) {
        layoutWorkspaceInBounds(
          focusedVmWs,
          getEffectiveVmBounds(ss, focusedVm, svf),
          scr,
          Boolean(opts.focusActive) && !spFocused,
          shouldRaiseFocusedLayer && !spFocused,
          opts
        );
      }
    } else {
      for (const vm of visibleVms) {
        const vmWs = ss.workspaces[vm.wsIndex];
        if (!vmWs) continue;
        layoutWorkspaceInBounds(vmWs, getEffectiveVmBounds(ss, vm, svf), scr, false, shouldRestackAll, {
          ...opts,
          raiseActive: false,
        });
      }
      if (physWs) {
        layoutWorkspaceInBounds(
          physWs,
          physBounds,
          scr,
          Boolean(opts.focusActive) && !spFocused,
          shouldRaiseFocusedLayer && !spFocused,
          opts
        );
      }
    }

    // 3. Layout or park Scratchpad splits
    const armedSpFrameId = STATE.armedEmptyFrame ? STATE.armedEmptyFrame.frameId : null;
    const curSpActiveFrame = findFrameById(sp.root, sp.activeFrameId);
    if (!curSpActiveFrame && spFrames.length > 0) {
      const firstNonEmpty = spFrames.find((f) => f.tabs.some((h) => Boolean(STATE.windows[h]?.win)));
      sp.activeFrameId = (firstNonEmpty || spFrames[0]).id;
    } else if (
      curSpActiveFrame &&
      curSpActiveFrame.tabs.length === 0 &&
      spHasWindow &&
      armedSpFrameId !== curSpActiveFrame.id
    ) {
      const firstNonEmpty = spFrames.find((f) => f.tabs.some((h) => Boolean(STATE.windows[h]?.win)));
      if (firstNonEmpty) sp.activeFrameId = firstNonEmpty.id;
    }

    if (sp.visible) {
      const spBounds = boxToRect(svf, sp.box);
      const bringSpToFront =
        spFocused && spHasWindow && Boolean(opts.focusActive || opts.raiseActive || opts.raiseAll);
      const spZoomHandled =
        Boolean(sp.zoomed) &&
        layoutZoomedContainer(
          sp.root,
          sp.activeFrameId,
          spBounds,
          scr,
          Boolean(opts.focusActive) && spFocused,
          bringSpToFront,
          opts,
          true
        );
      if (!spZoomHandled) {
        if (sp.zoomed) sp.zoomed = false;
        if (sp.floating) {
          // Floating Scratchpad (☁ FLOAT-SP): unpark & restore each window's independent floatRect
          const allSpHashes: number[] = [];
          for (const f of spFrames) {
            normalizeFrameTabsAndScroll(f);
            for (const h of f.tabs) {
              if (!allSpHashes.includes(h)) allSpHashes.push(h);
            }
          }
          const activeSpFrame = findFrameById(sp.root, sp.activeFrameId);
          const preferredSpHash =
            activeSpFrame && activeSpFrame.tabs.length > 0
              ? activeSpFrame.tabs[activeSpFrame.activeTab]
              : allSpHashes[0] || null;
          let fallbackIdx = 0;
          const ensureSpFloatRect = (meta: WindowMeta, wasParked: boolean, centered: boolean): void => {
            if (meta.floatRect && meta.floatRect.width >= 100 && meta.floatRect.height >= 60) return;
            if (STATE.floatPlacement === 'client') {
              if (meta.initialRect && meta.initialRect.width >= 80 && meta.initialRect.height >= 60) {
                meta.floatRect = { ...meta.initialRect };
                return;
              }
              if (!wasParked && meta.win) {
                try {
                  const live = meta.win.frame();
                  if (live && live.width >= 80 && live.height >= 60) {
                    meta.floatRect = { ...live };
                    return;
                  }
                } catch (e) {}
              }
            }
            const fw = Math.max(320, Math.round(spBounds.width * 0.72));
            const fh = Math.max(220, Math.round(spBounds.height * 0.72));
            if (centered) {
              meta.floatRect = {
                x: Math.round(spBounds.x + (spBounds.width - fw) / 2),
                y: Math.round(spBounds.y + (spBounds.height - fh) / 2),
                width: fw,
                height: fh,
              };
            } else {
              const offset = (fallbackIdx++ % 6) * 28;
              meta.floatRect = {
                x: Math.round(spBounds.x + Math.min(spBounds.width - fw, 20 + offset)),
                y: Math.round(spBounds.y + Math.min(spBounds.height - fh, 20 + offset)),
                width: fw,
                height: fh,
              };
            }
          };
          const syncSpLiveFloatRect = (h: number, meta: WindowMeta, wasParked: boolean, hadFloatRect: boolean): void => {
            if (!hadFloatRect || wasParked || STATE.shaded.has(h) || !meta.floatRect || !meta.win) return;
            try {
              const live = meta.win.frame();
              if (
                live &&
                live.width >= 100 &&
                live.height >= 60 &&
                (!opts.forceResize ||
                  (meta.lastAppliedRect &&
                    rectAlmostEqual(meta.lastAppliedRect, meta.floatRect, 3) &&
                    !rectAlmostEqual(live, meta.lastAppliedRect, 3)))
              ) {
                meta.floatRect = { ...live };
              }
            } catch (e) {}
          };
          for (const h of allSpHashes) {
            if (h === preferredSpHash) continue;
            const meta = STATE.windows[h];
            if (!meta || !meta.win) continue;
            const wasParked = unparkWindow(h);
            const hadFloatRect = Boolean(meta.floatRect && meta.floatRect.width >= 100 && meta.floatRect.height >= 60);
            ensureSpFloatRect(meta, wasParked, false);
            syncSpLiveFloatRect(h, meta, wasParked, hadFloatRect);
            const targetRect = getWindowTargetRect(h, meta.floatRect!);
            if (wasParked || opts.forceResize || !meta.lastAppliedRect) {
              applyWindowFrameIfNeeded(meta, targetRect, Boolean(opts.forceResize), wasParked);
            }
            if (bringSpToFront) {
              focusWindowReliably(meta.win);
            }
          }
          if (preferredSpHash !== null) {
            const meta = STATE.windows[preferredSpHash];
            if (meta && meta.win) {
              const wasParked = unparkWindow(preferredSpHash);
              const hadFloatRect = Boolean(meta.floatRect && meta.floatRect.width >= 100 && meta.floatRect.height >= 60);
              ensureSpFloatRect(meta, wasParked, true);
              syncSpLiveFloatRect(preferredSpHash, meta, wasParked, hadFloatRect);
              const targetRect = getWindowTargetRect(preferredSpHash, meta.floatRect!);
              if (wasParked || opts.forceResize || !meta.lastAppliedRect) {
                applyWindowFrameIfNeeded(meta, targetRect, Boolean(opts.forceResize), wasParked);
              }
              if (Boolean(opts.focusActive) && spFocused) {
                recordWindowFocus(preferredSpHash);
                focusWindowReliably(meta.win);
              } else if (bringSpToFront || spFocused) {
                try {
                  meta.win.raise();
                } catch (e) {}
              }
            }
          }
        } else {
          const spRects = computeFrameRects(sp.root, spBounds, CONFIG.GAP);
          for (const f of spFrames) {
            if (f.id === sp.activeFrameId) continue;
            const effRect = getEffectiveFrameRect(f, spRects[f.id], spBounds, CONFIG.GAP);
            applyFrameTabsGeometry(f, effRect, {
              forceResize: opts.forceResize,
              raiseActive: bringSpToFront,
              bringToFront: bringSpToFront,
              focusActive: false,
              screen: scr,
              isScratchpad: true,
            });
          }
          const activeSpFrame = findFrameById(sp.root, sp.activeFrameId);
          const spPreferredFloat = pickMostRecentFloatingFrameHash(getContainerFloatingFrames(sp));
          const activeSpTiledHash =
            activeSpFrame && activeSpFrame.tabs.length > 0 ? activeSpFrame.tabs[activeSpFrame.activeTab] : null;
          const spFloatIsNewer = Boolean(
            spPreferredFloat !== null &&
              (activeSpTiledHash === null ||
                (STATE.focusHistory.indexOf(spPreferredFloat) !== -1 &&
                  (STATE.focusHistory.indexOf(activeSpTiledHash) === -1 ||
                    STATE.focusHistory.indexOf(spPreferredFloat) < STATE.focusHistory.indexOf(activeSpTiledHash))))
          );
          if (activeSpFrame) {
            const effRect = getEffectiveFrameRect(activeSpFrame, spRects[activeSpFrame.id], spBounds, CONFIG.GAP);
            applyFrameTabsGeometry(activeSpFrame, effRect, {
              forceResize: opts.forceResize,
              raiseActive: bringSpToFront || spFocused,
              bringToFront: bringSpToFront,
              focusActive: Boolean(opts.focusActive) && spFocused && !spFloatIsNewer,
              screen: scr,
              isScratchpad: true,
            });
          }
          layoutFloatingFramesList(
            sp,
            spBounds,
            scr,
            Boolean(opts.focusActive) && spFocused,
            bringSpToFront || spFocused,
            opts,
            spFloatIsNewer ? spPreferredFloat : null
          );
        }
      }
    } else {
      for (const f of spFrames) {
        for (const h of f.tabs) {
          if (sp.floating && !STATE.parked.has(h)) {
            const meta = STATE.windows[h];
            if (meta && meta.win) {
              try {
                const live = meta.win.frame();
                if (live && live.width >= 100 && live.height >= 60) {
                  meta.floatRect = { ...live };
                }
              } catch (e) {}
            }
          }
          parkWindow(h, scr);
        }
      }
      snapshotAndParkFloatingFrames(getContainerFloatingFrames(sp), scr);
    }

    // 4. Park or restore individually floated windows (STATE.floating) scoped to visible workspaces/Scratchpad
    const groupedFloatingHashes = new Set<number>();
    for (const ff of getContainerFloatingFrames(sp)) {
      for (const gh of ff.tabs) groupedFloatingHashes.add(gh);
    }
    for (const w of ss.workspaces) {
      for (const ff of getContainerFloatingFrames(w)) {
        for (const gh of ff.tabs) groupedFloatingHashes.add(gh);
      }
    }
    for (const h of STATE.floating) {
      if (groupedFloatingHashes.has(h)) continue;
      const meta = STATE.windows[h];
      if (!meta || !meta.win) continue;
      const lp = meta.lastPlacement;
      if (lp && lp.screenId && lp.screenId !== ss.screenId) continue;
      const isPinned = STATE.pinnedWindows.has(h);
      const shouldBeVisible = isPinned
        ? true
        : lp
        ? lp.isScratchpad
          ? sp.visible
          : visibleWsIndices.has(lp.wsIndex)
        : true;

      if (!shouldBeVisible) {
        if (!STATE.parked.has(h)) {
          try {
            const live = meta.win.frame();
            if (live && live.width >= 100 && live.height >= 60) {
              meta.floatRect = { ...live };
            }
          } catch (e) {}
        }
        parkWindow(h, scr);
      } else if (STATE.parked.has(h)) {
        unparkWindow(h);
        if (meta.floatRect) {
          const targetRect = getWindowTargetRect(h, meta.floatRect);
          try {
            meta.win.setFrame(targetRect);
            meta.lastAppliedRect = { ...targetRect };
            meta.win.raise();
          } catch (e) {}
        }
      } else if (isPinned) {
        try {
          meta.win.raise();
        } catch (e) {}
      }
    }

    // 5. Final focus guarantee: resolve the exact last-focused window (tiled, workspace-floating,
    //    or client-floating) for the active monitor/Scratchpad, focus it last, and schedule a 65ms
    //    re-assert so slower apps raised earlier in this pass cannot asynchronously steal focus.
    if (opts.focusActive) {
      let finalFocusHash: number | null = null;
      if (spFocused) {
        let spFrame = findFrameById(sp.root, sp.activeFrameId);
        if (!spFrame || spFrame.tabs.length === 0) {
          spFrame = spFrames.find((f) => f.tabs.some((h) => Boolean(STATE.windows[h]?.win))) || spFrame;
        }
        if (spFrame && spFrame.tabs.length > 0) {
          normalizeFrameTabsAndScroll(spFrame);
          finalFocusHash = spFrame.tabs[spFrame.activeTab] || null;
        }
        const spPreferredFloat = pickMostRecentFloatingFrameHash(getContainerFloatingFrames(sp));
        if (spPreferredFloat !== null) {
          const ffRank = STATE.focusHistory.indexOf(spPreferredFloat);
          const tiledRank = finalFocusHash !== null ? STATE.focusHistory.indexOf(finalFocusHash) : -1;
          if (finalFocusHash === null || (ffRank !== -1 && (tiledRank === -1 || ffRank < tiledRank))) {
            finalFocusHash = spPreferredFloat;
          }
        }
      } else {
        const activeWs = focusedVm ? ss.workspaces[focusedVm.wsIndex] : physWs;
        if (activeWs) {
          finalFocusHash = getWorkspacePreferredFocusHash(activeWs, ss.screenId);
        }
      }

      if (finalFocusHash && STATE.windows[finalFocusHash]?.win && !STATE.parked.has(finalFocusHash)) {
        const focusFf = spFocused
          ? getContainerFloatingFrames(sp).find((f) => f.tabs.includes(finalFocusHash!))
          : (() => {
              const aws = focusedVm ? ss.workspaces[focusedVm.wsIndex] : physWs;
              return aws ? getContainerFloatingFrames(aws).find((f) => f.tabs.includes(finalFocusHash!)) : undefined;
            })();
        if (spFocused) {
          sp.activeFloatingFrameId = focusFf ? focusFf.id : null;
        } else {
          const aws = focusedVm ? ss.workspaces[focusedVm.wsIndex] : physWs;
          if (aws) aws.activeFloatingFrameId = focusFf ? focusFf.id : null;
        }
        recordWindowFocus(finalFocusHash);
        focusWindowReliably(STATE.windows[finalFocusHash].win);
        scheduleFinalFocusAssert(finalFocusHash);
      } else {
        scheduleFinalFocusAssert(null);
      }
    }
    syncAuxiliaryPanelsForScreen(scr);
    dlog('layout', () => `layout< done restack=${didRestackLayers}`);
  } catch (e) {
    dlog('layout', () => `layout THREW ${e instanceof Error ? e.message : String(e)}`);
    throw e;
  } finally {
    STATE.isApplyingLayout = false;
    setEventGuard(didRestackLayers ? 350 : 180);
  }

  renderPersistentHUD(scr);
  renderFrameTabBars(scr);
}
