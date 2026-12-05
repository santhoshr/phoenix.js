import { CONFIG } from './config';
import { renderFrameTabBars, renderPersistentHUD } from './hud';
import {
  STATE,
  currentScreen,
  getActiveWorkspace,
  getScreenState,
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
import type { ApplyFrameOptions, ApplyLayoutOptions, FrameNode } from './types/wm';

export function parkWindow(winHash: number, screen?: Screen): void {
  const h = Number(winHash);
  if (STATE.parked.has(h)) return;
  const meta = STATE.windows[h];
  if (!meta || !meta.win) return;
  const win = meta.win;
  try {
    if (CONFIG.HIDE_STRATEGY === 'minimize') {
      if (!win.isMinimized()) win.minimize();
      STATE.parked.add(h);
      meta.lastAppliedRect = null;
      return;
    }
    const scr = screen || win.screen() || Screen.main();
    if (!scr) return;
    const svf = scr.flippedVisibleFrame();
    win.setTopLeft({
      x: Math.round(svf.x + svf.width - 2),
      y: Math.round(svf.y + svf.height - 2),
    });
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
    if (meta.win && CONFIG.HIDE_STRATEGY === 'minimize') {
      try {
        if (meta.win.isMinimized()) meta.win.unminimize();
      } catch (e) {}
    }
  }
  STATE.parked.delete(h);
  return true;
}

export function getWindowTargetRect(winHash: number, frameRect: Rectangle): Rectangle {
  if (STATE.shaded.has(Number(winHash))) {
    return {
      x: frameRect.x,
      y: frameRect.y,
      width: frameRect.width,
      height: CONFIG.SHADE_HEIGHT,
    };
  }
  return frameRect;
}

/**
 * Computes per-window rects inside a frame according to its herbstluftwm-style layout algorithm:
 * - 'max'        : all windows fill the frame (tabbed/stacked, active on top)
 * - 'vertical'   : windows stacked top-to-bottom inside the frame
 * - 'horizontal' : windows tiled left-to-right inside the frame
 * - 'grid'       : windows arranged in a balanced 2D grid (last row expands to fill width)
 */
export function computeFrameClientRects(frame: FrameNode, rect: Rectangle): Rectangle[] {
  const n = frame.tabs.length;
  if (n === 0) return [];
  const algo = STATE.wmMode === 'herbstluftwm' ? frame.layout || 'vertical' : frame.layout || 'max';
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

  const clientRects = computeFrameClientRects(frame, rect);
  const effectiveAlgo = STATE.wmMode === 'herbstluftwm' ? frame.layout || 'vertical' : frame.layout || 'max';
  const isMultiTiled = frame.tabs.length > 1 && effectiveAlgo !== 'max';
  const activeHashPre = frame.tabs[frame.activeTab];
  const activePidPre = activeHashPre && STATE.windows[activeHashPre] ? STATE.windows[activeHashPre].pid : null;
  let anyMovedOrUnparked = false;

  // 1. Position/resize INACTIVE tabs first (only when their target rect actually changed)
  for (let i = 0; i < frame.tabs.length; i++) {
    if (i === frame.activeTab) continue;
    const h = frame.tabs[i];
    const meta = STATE.windows[h];
    if (!meta || !meta.win) continue;

    const targetRect = getWindowTargetRect(h, clientRects[i] || rect);
    const wasParked = unparkWindow(h);
    const needsMove =
      opts.forceResize ||
      wasParked ||
      !meta.lastAppliedRect ||
      !rectAlmostEqual(meta.lastAppliedRect, targetRect, 3);

    if (needsMove) {
      try {
        meta.win.setFrame(targetRect);
        meta.lastAppliedRect = { ...targetRect };
        anyMovedOrUnparked = true;
      } catch (e) {}
    }
    if (isMultiTiled && (opts.raiseActive || opts.focusActive || wasParked)) {
      // On macOS, AXRaise alone does not bring another app's window above the active desktop window,
      // while AXRaise/focus on a same-PID sibling tab in an NSWindowTabGroup flips the native tab!
      // Only focus+raise windows from OTHER apps here; the active tab is focused+raised LAST below.
      if (!activePidPre || meta.pid !== activePidPre) {
        try {
          meta.win.focus();
          meta.win.raise();
        } catch (e) {}
      }
    }
  }

  // 2. Position/resize the ACTIVE tab LAST so it is never buried by background tab resizes
  const activeHash = frame.tabs[frame.activeTab];
  const activeMeta = STATE.windows[activeHash];
  if (!activeMeta || !activeMeta.win) return;

  const activeTargetRect = getWindowTargetRect(activeHash, clientRects[frame.activeTab] || rect);
  const activeWasParked = unparkWindow(activeHash);
  const activeNeedsMove =
    opts.forceResize ||
    activeWasParked ||
    !activeMeta.lastAppliedRect ||
    !rectAlmostEqual(activeMeta.lastAppliedRect, activeTargetRect, 3);

  if (activeNeedsMove) {
    try {
      activeMeta.win.setFrame(activeTargetRect);
      activeMeta.lastAppliedRect = { ...activeTargetRect };
      anyMovedOrUnparked = true;
    } catch (e) {}
  }

  // Focus first (activates app + sets AXMain), then raise second (AXRaise onto top of window stack)
  if (opts.focusActive) {
    recordWindowFocus(activeHash);
    try {
      let focused = Boolean(activeMeta.win.focus());
      if (!focused) {
        const app = activeMeta.win.app();
        if (app) {
          focused = Boolean(app.focus()) || Boolean(app.activate());
        }
        if (focused) {
          activeMeta.win.focus();
        }
      }
    } catch (e) {}
  }
  if (opts.raiseActive || opts.focusActive || anyMovedOrUnparked) {
    try {
      activeMeta.win.raise();
    } catch (e) {}
  }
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
  const svf = scr.flippedVisibleFrame();

  STATE.isApplyingLayout = true;
  setEventGuard(220);

  try {
    // 1. Park windows belonging to inactive workspaces
    for (let i = 0; i < ss.workspaces.length; i++) {
      if (i === ss.activeWsIndex) continue;
      const wsFrames = getLeafFrames(ss.workspaces[i].root);
      for (const f of wsFrames) {
        for (const h of f.tabs) {
          parkWindow(h, scr);
        }
      }
    }

    // 2. Layout active workspace splits (or independent floating rects when tag floating is enabled)
    const activeWs = getActiveWorkspace(ss);
    const wsFrames = getLeafFrames(activeWs.root);
    if (!findNodeById(activeWs.root, activeWs.activeFrameId) && wsFrames.length > 0) {
      activeWs.activeFrameId = wsFrames[0].id;
    }

    if (activeWs.floating) {
      const shouldFocusWs =
        Boolean(opts.focusActive) && !(ss.scratchpad.visible && ss.scratchpad.focused);
      const activeWsFrame = findFrameById(activeWs.root, activeWs.activeFrameId);
      const activeWinHash =
        activeWsFrame && activeWsFrame.tabs.length > 0
          ? activeWsFrame.tabs[activeWsFrame.activeTab]
          : null;

      let cascadeIdx = 0;
      const allWsHashes: number[] = [];
      for (const f of wsFrames) {
        normalizeFrameTabsAndScroll(f);
        for (const h of f.tabs) {
          if (!allWsHashes.includes(h)) allWsHashes.push(h);
        }
      }

      const placeFloatingWsWin = (h: number, isActive: boolean) => {
        const meta = STATE.windows[h];
        if (!meta || !meta.win) return;
        const wasParked = unparkWindow(h);
        if (!meta.floatRect) {
          const off = (cascadeIdx * 28) % 140;
          meta.floatRect = {
            x: Math.round(svf.x + svf.width * 0.14 + off),
            y: Math.round(svf.y + svf.height * 0.12 + off),
            width: Math.round(svf.width * 0.62),
            height: Math.round(svf.height * 0.66),
          };
        } else if (!wasParked && !opts.forceResize) {
          try {
            const live = meta.win.frame();
            if (live && live.width >= 100 && live.height >= 60) {
              meta.floatRect = { ...live };
            }
          } catch (e) {}
        }
        cascadeIdx++;

        const targetRect = getWindowTargetRect(h, meta.floatRect);
        const needsMove =
          opts.forceResize ||
          wasParked ||
          !meta.lastAppliedRect ||
          !rectAlmostEqual(meta.lastAppliedRect, targetRect, 3);
        if (needsMove) {
          try {
            meta.win.setFrame(targetRect);
            meta.lastAppliedRect = { ...targetRect };
          } catch (e) {}
        }
        if (isActive && shouldFocusWs) {
          recordWindowFocus(h);
          try {
            meta.win.focus();
            meta.win.raise();
          } catch (e) {}
        } else if (wasParked || opts.raiseAll || (isActive && opts.raiseActive)) {
          try {
            meta.win.focus();
            meta.win.raise();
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
    } else {
      const wsRects = computeFrameRects(activeWs.root, svf, CONFIG.GAP);

      for (const f of wsFrames) {
        if (f.id === activeWs.activeFrameId) continue;
        const effRect = getEffectiveFrameRect(f, wsRects[f.id], svf, CONFIG.GAP);
        applyFrameTabsGeometry(f, effRect, {
          forceResize: opts.forceResize,
          raiseActive: Boolean(opts.raiseAll),
          focusActive: false,
        });
      }

      const activeWsFrame = findFrameById(activeWs.root, activeWs.activeFrameId);
      if (activeWsFrame) {
        const shouldFocusWs =
          Boolean(opts.focusActive) && !(ss.scratchpad.visible && ss.scratchpad.focused);
        const effRect = getEffectiveFrameRect(activeWsFrame, wsRects[activeWsFrame.id], svf, CONFIG.GAP);
        applyFrameTabsGeometry(activeWsFrame, effRect, {
          forceResize: opts.forceResize,
          raiseActive: shouldFocusWs || Boolean(opts.raiseActive) || activeWsFrame.maxH || activeWsFrame.maxV,
          focusActive: shouldFocusWs,
        });
      }
    }

    // 3. Layout or park Scratchpad splits
    const sp = ss.scratchpad;
    const spFrames = getLeafFrames(sp.root);
    if (!findNodeById(sp.root, sp.activeFrameId) && spFrames.length > 0) {
      sp.activeFrameId = spFrames[0].id;
    }

    if (sp.visible) {
      const spBounds: Rectangle = {
        x: Math.round(svf.x + svf.width * sp.box.x),
        y: Math.round(svf.y + svf.height * sp.box.y),
        width: Math.round(svf.width * sp.box.w),
        height: Math.round(svf.height * sp.box.h),
      };
      const spRects = computeFrameRects(sp.root, spBounds, CONFIG.GAP);
      for (const f of spFrames) {
        if (f.id === sp.activeFrameId) continue;
        const effRect = getEffectiveFrameRect(f, spRects[f.id], spBounds, CONFIG.GAP);
        applyFrameTabsGeometry(f, effRect, {
          forceResize: opts.forceResize,
          raiseActive: true,
          focusActive: false,
        });
      }
      const activeSpFrame = findFrameById(sp.root, sp.activeFrameId);
      if (activeSpFrame) {
        const effRect = getEffectiveFrameRect(activeSpFrame, spRects[activeSpFrame.id], spBounds, CONFIG.GAP);
        applyFrameTabsGeometry(activeSpFrame, effRect, {
          forceResize: opts.forceResize,
          raiseActive: true,
          focusActive: Boolean(opts.focusActive) && sp.focused,
        });
      }
    } else {
      for (const f of spFrames) {
        for (const h of f.tabs) {
          parkWindow(h, scr);
        }
      }
    }

    // 4. Park or restore individually floated windows (STATE.floating) scoped to their workspace/Scratchpad
    for (const h of STATE.floating) {
      const meta = STATE.windows[h];
      if (!meta || !meta.win) continue;
      const lp = meta.lastPlacement;
      if (lp && lp.screenId && lp.screenId !== ss.screenId) continue;
      const shouldBeVisible = lp
        ? lp.isScratchpad
          ? sp.visible
          : lp.wsIndex === ss.activeWsIndex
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
      }
    }
  } finally {
    STATE.isApplyingLayout = false;
    setEventGuard(180);
  }

  renderPersistentHUD(scr);
  renderFrameTabBars(scr);
}
