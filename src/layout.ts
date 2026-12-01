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

  let anyMovedOrUnparked = false;

  // 1. Position/resize INACTIVE tabs first (only when their target rect actually changed)
  for (let i = 0; i < frame.tabs.length; i++) {
    if (i === frame.activeTab) continue;
    const h = frame.tabs[i];
    const meta = STATE.windows[h];
    if (!meta || !meta.win) continue;

    const targetRect = getWindowTargetRect(h, rect);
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
  }

  // 2. Position/resize the ACTIVE tab LAST so it is never buried by background tab resizes
  const activeHash = frame.tabs[frame.activeTab];
  const activeMeta = STATE.windows[activeHash];
  if (!activeMeta || !activeMeta.win) return;

  const activeTargetRect = getWindowTargetRect(activeHash, rect);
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

    // 2. Layout active workspace splits
    const activeWs = getActiveWorkspace(ss);
    const wsFrames = getLeafFrames(activeWs.root);
    if (!findNodeById(activeWs.root, activeWs.activeFrameId) && wsFrames.length > 0) {
      activeWs.activeFrameId = wsFrames[0].id;
    }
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
  } finally {
    STATE.isApplyingLayout = false;
    setEventGuard(180);
  }

  renderPersistentHUD(scr);
  renderFrameTabBars(scr);
}
