import { destroyActiveFrame, focusResolvedFloatingWindow, getActiveContextWindow, getContextFloatingHashes, resolveActiveActionFrame, switchTabInActiveFrame } from './actions';
import { CONFIG } from './config';
import { dlog, fmtCtx } from './debug';
import { notifyToast, renderFrameTabBars, renderPersistentHUD } from './hud';
import { applyLayout, cancelPendingFocusAssert, focusWindowReliably, parkWindow, unparkWindow } from './layout';
import { resolveRuleFloatRectForHash, resolveRulePseudotileRectForHash } from './rules';
import { clampRestoreRectToConnectedScreens } from './restoreLedger';
import { saveUserPrefs } from './userPrefs';
import {
  STATE,
  boxToRect,
  createFloatingFrameNode,
  createFrameNode,
  currentScreen,
  ensureContainerFloatingFrames,
  getActiveTreeContext,
  getActiveWorkspace,
  getContainerFloatingFrames,
  getEffectivePhysicalBounds,
  getEffectiveVmBounds,
  getFocusedVirtualMonitor,
  getScreenState,
  getVisibleWorkspaceIndices,
  isVirtualMonitorActiveForCurrentWs,
  nextNodeId,
  nowMs,
  recordWindowFocus,
  setEventGuard,
} from './state';
import { switchToWorkspace } from './workspaces';
import {
  computeFrameRects,
  findFrameById,
  findNearestAncestorSplit,
  findParentOfNode,
  getLeafFrames,
  normalizeFrameTabsAndScroll,
  rectAlmostEqual,
} from './tree';
import {
  attachWindowToFrame,
  attachWindowToTargetContainer,
  convertFloatingContainerTabsToFrames,
  detachWindowEverywhere,
  findExistingRegisteredHash,
  findWindowLocation,
  getWindowShortName,
  registerWindow,
} from './windows';
import type { CardinalDirection, FrameLayoutAlgorithm, FrameNode, LayoutNode, SplitNode, TitleWhen } from './types/wm';

const HLWM_LAYOUT_CYCLE: FrameLayoutAlgorithm[] = ['vertical', 'horizontal', 'max', 'grid'];

/**
 * Cycles the active frame's layout algorithm (vertical -> horizontal -> max -> grid),
 * skipping 'grid' when the frame has 2 windows (matching herbstluftwm's default autostart).
 */
export function hlwmCycleLayout(): void {
  const ctx = getActiveTreeContext();
  const frame = findFrameById(ctx.root, ctx.activeFrameId);
  if (!frame) return;

  const current: FrameLayoutAlgorithm = frame.layout || 'vertical';
  const order: FrameLayoutAlgorithm[] =
    frame.tabs.length === 2 ? ['vertical', 'horizontal', 'max'] : HLWM_LAYOUT_CYCLE;
  const idx = order.indexOf(current);
  const next = order[(idx + 1) % order.length];
  frame.layout = next;

  for (const h of frame.tabs) {
    if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
  }

  applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`Frame ${frame.id} layout: ${next}`, 1.0);
}

/**
 * herbstluftwm `split explode` (matches herbstluftwm/src/frametree.cpp):
 * Splits the active frame IN PLACE along its current layout axis with a proportional ratio
 * (`ceil(n/2) / n` for vertical/horizontal layouts) so windows stay in their exact visual positions,
 * and keeps focus on whichever subframe now holds the previously focused window.
 */
function clearContextZoom(ctx: ReturnType<typeof getActiveTreeContext>): void {
  if (ctx.isScratchpad) {
    if (ctx.screenState.scratchpad.zoomed) ctx.screenState.scratchpad.zoomed = false;
  } else if (ctx.workspace && ctx.workspace.zoomed) {
    ctx.workspace.zoomed = false;
  }
}

export function hlwmSplitExplode(): void {
  const ctx = getActiveTreeContext();
  clearContextZoom(ctx);
  const target = findFrameById(ctx.root, ctx.activeFrameId);
  if (!target) return;

  normalizeFrameTabsAndScroll(target);
  const windowCount = target.tabs.length;
  const layout: FrameLayoutAlgorithm = target.layout || 'vertical';

  const rects = computeFrameRects(ctx.root, ctx.bounds, CONFIG.GAP);
  const baseRect = rects[target.id] || ctx.bounds;
  // In our tree: 'v' = Left|Right (hlwm SplitAlign::horizontal), 'h' = Top/Bottom (hlwm SplitAlign::vertical)
  const alignAuto: 'h' | 'v' = baseRect.width > baseRect.height ? 'v' : 'h';

  let dir: 'h' | 'v';
  if (windowCount <= 1 || layout === 'max') {
    dir = alignAuto;
  } else if (layout === 'grid' && windowCount === 2) {
    dir = 'v';
  } else if (layout === 'horizontal') {
    dir = 'v';
  } else {
    dir = 'h';
  }

  const nc1 = Math.ceil(windowCount / 2);
  let ratio = 0.5;
  if ((layout === 'horizontal' || layout === 'vertical') && windowCount > 1) {
    ratio = Math.min(0.9, Math.max(0.1, nc1 / windowCount));
  }

  const firstFrame = createFrameNode(ctx.isScratchpad ? 'SP' : 'F');
  const secondFrame = createFrameNode(ctx.isScratchpad ? 'SP' : 'F');
  firstFrame.layout = layout;
  secondFrame.layout = layout;

  firstFrame.tabs = target.tabs.slice(0, nc1);
  secondFrame.tabs = target.tabs.slice(nc1);

  const focusedInSecond = windowCount > 1 && target.activeTab >= nc1;
  if (focusedInSecond) {
    firstFrame.activeTab = Math.max(0, firstFrame.tabs.length - 1);
    secondFrame.activeTab = Math.min(target.activeTab - nc1, Math.max(0, secondFrame.tabs.length - 1));
  } else {
    firstFrame.activeTab = Math.min(target.activeTab, Math.max(0, firstFrame.tabs.length - 1));
    secondFrame.activeTab = 0;
  }

  for (const h of target.tabs) {
    if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
  }

  const splitNode: SplitNode = {
    id: nextNodeId('S'),
    type: 'split',
    dir,
    ratio,
    first: firstFrame,
    second: secondFrame,
  };

  const parent = findParentOfNode(ctx.root, target.id, null);
  if (!parent) {
    ctx.root = splitNode;
  } else if (parent.first.id === target.id) {
    parent.first = splitNode;
  } else {
    parent.second = splitNode;
  }

  ctx.activeFrameId = focusedInSecond ? secondFrame.id : firstFrame.id;
  applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
}

function findNeighborTabIndexInFrame(frame: FrameNode, dir: CardinalDirection): number | null {
  const n = frame.tabs.length;
  if (n <= 1) return null;
  const algo = frame.layout || 'max';
  const cur = frame.activeTab;

  if (algo === 'vertical') {
    if (dir === 'up' && cur > 0) return cur - 1;
    if (dir === 'down' && cur < n - 1) return cur + 1;
    return null;
  }
  if (algo === 'horizontal') {
    if (dir === 'left' && cur > 0) return cur - 1;
    if (dir === 'right' && cur < n - 1) return cur + 1;
    return null;
  }
  if (algo === 'grid') {
    const cols = Math.ceil(Math.sqrt(n));
    const row = Math.floor(cur / cols);
    const col = cur % cols;
    if (dir === 'left' && col > 0) return cur - 1;
    if (dir === 'right' && col + 1 < cols && cur + 1 < n) return cur + 1;
    if (dir === 'up' && row > 0) return cur - cols;
    if (dir === 'down' && cur + cols < n) return cur + cols;
    return null;
  }
  return null;
}

function findNeighborFrameInDirection(
  frames: FrameNode[],
  rects: Record<string, Rectangle>,
  currentFrameId: string,
  dir: CardinalDirection
): FrameNode | null {
  const curRect = rects[currentFrameId];
  if (!curRect) return null;
  const curCx = curRect.x + curRect.width / 2;
  const curCy = curRect.y + curRect.height / 2;

  let best: { frame: FrameNode; score: number } | null = null;

  for (const f of frames) {
    if (f.id === currentFrameId) continue;
    const r = rects[f.id];
    if (!r) continue;
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;

    let primaryDist = 0;
    let secondaryDist = 0;
    let overlap = 0;

    if (dir === 'left') {
      if (cx >= curCx - 4) continue;
      primaryDist = Math.max(0, curRect.x - (r.x + r.width));
      secondaryDist = Math.abs(cy - curCy);
      overlap = Math.max(0, Math.min(curRect.y + curRect.height, r.y + r.height) - Math.max(curRect.y, r.y));
    } else if (dir === 'right') {
      if (cx <= curCx + 4) continue;
      primaryDist = Math.max(0, r.x - (curRect.x + curRect.width));
      secondaryDist = Math.abs(cy - curCy);
      overlap = Math.max(0, Math.min(curRect.y + curRect.height, r.y + r.height) - Math.max(curRect.y, r.y));
    } else if (dir === 'up') {
      if (cy >= curCy - 4) continue;
      primaryDist = Math.max(0, curRect.y - (r.y + r.height));
      secondaryDist = Math.abs(cx - curCx);
      overlap = Math.max(0, Math.min(curRect.x + curRect.width, r.x + r.width) - Math.max(curRect.x, r.x));
    } else {
      if (cy <= curCy + 4) continue;
      primaryDist = Math.max(0, r.y - (curRect.y + curRect.height));
      secondaryDist = Math.abs(cx - curCx);
      overlap = Math.max(0, Math.min(curRect.x + curRect.width, r.x + r.width) - Math.max(curRect.x, r.x));
    }

    // Strongly prefer adjacent frames that overlap on the perpendicular axis
    const score = primaryDist * 4 + secondaryDist - (overlap > 0 ? 5000 : 0);
    if (!best || score < best.score) {
      best = { frame: f, score };
    }
  }

  return best ? best.frame : null;
}

// ============================================================================
// HERBSTLUFTWM FLOATING WINDOW MOVE / RESIZE / FOCUS (from floating.cpp)
// ============================================================================

/**
 * herbstluftwm tag/workspace floating toggle (`floating toggle`):
 * Switches the entire active workspace between tiled layout and an independent floating layout
 * where every window in the workspace keeps its own floatRect separate from the tiled tree.
 */
export function hlwmToggleWorkspaceFloating(): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  // If Scratchpad is open and focused, toggle Scratchpad's own floating layer!
  if (ss.scratchpad.visible && ss.scratchpad.focused) {
    const sp = ss.scratchpad;
    const spFrames = getLeafFrames(sp.root);
    if (sp.floating) {
      for (const f of spFrames) {
        for (const h of f.tabs) {
          const meta = STATE.windows[h];
          if (!meta || !meta.win) continue;
          try {
            const live = meta.win.frame();
            if (live && live.width >= 100 && live.height >= 60) {
              meta.floatRect = { ...live };
            }
          } catch (e) {}
          meta.lastAppliedRect = null;
        }
      }
      sp.floating = false;
      dlog('float', () => 'FLOAT-SP off (→tiling)');
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast('Scratchpad: Tiling mode', 1.2);
    } else {
      sp.floating = true;
      dlog('float', () => 'FLOAT-SP on');
      for (const f of spFrames) {
        for (const h of f.tabs) {
          const meta = STATE.windows[h];
          if (!meta) continue;
          const ruleRect = resolveRuleFloatRectForHash(h, scr, meta.floatRect);
          if (ruleRect) {
            meta.floatRect = ruleRect;
          }
          meta.lastAppliedRect = null;
        }
      }
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast('Scratchpad: Floating mode (☁ FLOAT-SP)', 1.2);
    }
    return;
  }

  const ws = getActiveWorkspace(ss);
  const frames = getLeafFrames(ws.root);

  if (ws.floating) {
    // Save live window frames as floatRects before returning to tiled mode
    for (const f of frames) {
      for (const h of f.tabs) {
        const meta = STATE.windows[h];
        if (!meta || !meta.win) continue;
        try {
          const live = meta.win.frame();
          if (live && live.width >= 100 && live.height >= 60) {
            meta.floatRect = { ...live };
          }
        } catch (e) {}
        meta.lastAppliedRect = null;
      }
    }
    ws.floating = false;
    dlog('float', () => `FLOAT-WS off (→tiling) ${ws.name}`);
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`${ws.name}: Tiling mode`, 1.2);
  } else {
    ws.floating = true;
    dlog('float', () => `FLOAT-WS on ${ws.name}`);
    for (const f of frames) {
      for (const h of f.tabs) {
        const meta = STATE.windows[h];
        if (!meta) continue;
        const ruleRect = resolveRuleFloatRectForHash(h, scr, meta.floatRect);
        if (ruleRect) {
          meta.floatRect = ruleRect;
        }
        meta.lastAppliedRect = null;
      }
    }
    if (STATE.fakeNotionWM) {
      convertFloatingContainerTabsToFrames(ws, getEffectivePhysicalBounds(ss, scr.flippedVisibleFrame(), scr));
    }
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`${ws.name}: Floating mode (tag floating)`, 1.2);
  }
}

/**
 * Switches the active workspace (or focused Scratchpad) into floating mode (`ws.floating = true`)
 * and restores every window/client in it back to its original pre-WM size & position.
 */
export function hlwmWorkspaceFloatRestore(): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const restoreHashToOriginal = (h: number, applyImmediately: boolean): Rectangle | null => {
    const meta = STATE.windows[h];
    if (!meta || !meta.win) return null;
    STATE.shaded.delete(h);
    meta.floatMaxH = null;
    meta.floatMaxV = null;
    meta.pseudoFloatRect = null;
    const preferredScreenId = meta.lastPlacement?.screenId || scr.identifier();
    const targetRect = clampRestoreRectToConnectedScreens(
      meta.initialRect || meta.floatRect,
      preferredScreenId,
      scr
    );
    meta.floatRect = { ...targetRect };
    meta.lastAppliedRect = null;
    if (applyImmediately) {
      try {
        unparkWindow(h);
        meta.win.setFrame(targetRect);
        meta.lastAppliedRect = { ...targetRect };
      } catch (e) {}
    }
    return targetRect;
  };

  if (ss.scratchpad.visible && ss.scratchpad.focused) {
    const sp = ss.scratchpad;
    sp.floating = true;
    sp.zoomed = false;
    const handled = new Set<number>();
    for (const f of getLeafFrames(sp.root)) {
      for (const h of f.tabs) {
        if (handled.has(h)) continue;
        if (restoreHashToOriginal(h, false)) handled.add(h);
      }
    }
    for (const ff of getContainerFloatingFrames(sp)) {
      let activeRect: Rectangle | null = null;
      for (let i = 0; i < ff.tabs.length; i++) {
        const h = ff.tabs[i];
        const r = restoreHashToOriginal(h, false);
        if (r) {
          handled.add(h);
          if (i === ff.activeTab || !activeRect) activeRect = r;
        }
      }
      if (activeRect) {
        ff.floatRect = { ...activeRect };
        ff.floatMaxH = null;
        ff.floatMaxV = null;
      }
    }
    for (const h of Array.from(STATE.floating)) {
      if (handled.has(h)) continue;
      const lp = STATE.windows[h]?.lastPlacement;
      if (lp && lp.isScratchpad && (!lp.screenId || lp.screenId === ss.screenId)) {
        if (restoreHashToOriginal(h, true)) handled.add(h);
      }
    }
    dlog('float', () => `FLOAT-SP restore (${handled.size} windows)`);
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Scratchpad: Floating + restored ${handled.size} window(s)`, 1.4);
    return;
  }

  const ws = getActiveWorkspace(ss);
  ws.floating = true;
  ws.zoomed = false;
  const handled = new Set<number>();

  for (const f of getLeafFrames(ws.root)) {
    for (const h of f.tabs) {
      if (handled.has(h)) continue;
      if (restoreHashToOriginal(h, false)) {
        if (STATE.windows[h]) {
          STATE.windows[h].returnPlacement = {
            screenId: ss.screenId,
            isScratchpad: false,
            wsIndex: ws.index,
            frameId: f.id,
          };
        }
        handled.add(h);
      }
    }
  }

  for (const ff of getContainerFloatingFrames(ws)) {
    let activeRect: Rectangle | null = null;
    for (let i = 0; i < ff.tabs.length; i++) {
      const h = ff.tabs[i];
      const r = restoreHashToOriginal(h, false);
      if (r) {
        handled.add(h);
        if (STATE.fakeNotionWM && STATE.windows[h]) {
          STATE.windows[h].pseudoFloatRect = { ...r };
        }
        if (i === ff.activeTab || !activeRect) activeRect = r;
      }
    }
    if (activeRect) {
      ff.floatRect = { ...activeRect };
      ff.floatMaxH = null;
      ff.floatMaxV = null;
    }
  }

  for (const h of Array.from(STATE.floating)) {
    if (handled.has(h)) continue;
    const lp = STATE.windows[h]?.lastPlacement;
    if (lp && !lp.isScratchpad && (!lp.screenId || lp.screenId === ss.screenId) && lp.wsIndex === ws.index) {
      if (restoreHashToOriginal(h, true)) handled.add(h);
    }
  }

  if (STATE.fakeNotionWM) {
    const beforeCount = getContainerFloatingFrames(ws).length;
    convertFloatingContainerTabsToFrames(ws, getEffectivePhysicalBounds(ss, scr.flippedVisibleFrame(), scr));
    const ffList = getContainerFloatingFrames(ws);
    for (let i = beforeCount; i < ffList.length; i++) {
      const ff = ffList[i];
      const ah = ff.tabs[ff.activeTab] ?? ff.tabs[0];
      const orig = ah ? STATE.windows[ah]?.floatRect : null;
      if (orig) {
        ff.floatRect = { ...orig };
        if (STATE.windows[ah]) STATE.windows[ah].pseudoFloatRect = { ...orig };
      }
    }
  }

  dlog('float', () => `FLOAT-WS restore ${ws.name} (${handled.size} windows)`);
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`${ws.name}: Floating + restored ${handled.size} window(s)`, 1.4);
}

/**
 * Inverse of `workspace_float_restore`: switches the active workspace (or focused Scratchpad)
 * back to tiling mode (`floating = false`) and re-tiles all its floating frames and per-client
 * floating windows back into their saved `returnPlacement` tiled frames (or active tiled frame).
 */
export function hlwmWorkspaceTileRestore(): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const ctx = getActiveTreeContext(scr);
  const owner = ctx.isScratchpad ? ctx.screenState.scratchpad : ctx.workspace;
  if (!owner) return;

  const resolveReturnFrame = (h: number): FrameNode | null => {
    const ret = STATE.windows[h]?.returnPlacement;
    if (
      ret &&
      ret.frameId &&
      (!ret.screenId || ret.screenId === ctx.screenState.screenId) &&
      (ctx.isScratchpad
        ? ret.isScratchpad
        : !ret.isScratchpad && Boolean(ctx.workspace && ret.wsIndex === ctx.workspace.index))
    ) {
      const found = findFrameById(ctx.root, ret.frameId);
      if (found) return found;
    }
    return findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root)[0] || null;
  };

  let tiledCount = 0;

  for (const f of getLeafFrames(owner.root)) {
    for (const h of f.tabs) {
      const meta = STATE.windows[h];
      if (!meta || !meta.win) continue;
      if (owner.floating) {
        try {
          const live = meta.win.frame();
          if (live && live.width >= 100 && live.height >= 60) {
            meta.floatRect = { ...live };
          }
        } catch (e) {}
      }
      STATE.shaded.delete(h);
      STATE.pseudotiled.delete(h);
      meta.floatMaxH = null;
      meta.floatMaxV = null;
      meta.pseudoFloatRect = null;
      meta.lastAppliedRect = null;
      tiledCount += 1;
    }
  }

  const ffList = [...getContainerFloatingFrames(owner)];
  for (const ff of ffList) {
    const hashes = [...ff.tabs];
    for (const h of hashes) {
      const meta = STATE.windows[h];
      if (!meta || !meta.win) continue;
      const dest = resolveReturnFrame(h);
      if (!dest) continue;
      STATE.shaded.delete(h);
      STATE.pseudotiled.delete(h);
      meta.floatMaxH = null;
      meta.floatMaxV = null;
      meta.pseudoFloatRect = null;
      meta.lastAppliedRect = null;
      attachWindowToFrame(meta.win, dest);
      meta.returnPlacement = null;
      tiledCount += 1;
    }
  }
  if (owner.floatingFrames) {
    owner.floatingFrames = owner.floatingFrames.filter((ff) => ff.tabs.length > 0);
  }

  for (const h of Array.from(STATE.floating)) {
    const meta = STATE.windows[h];
    if (!meta || !meta.win) continue;
    const lp = meta.lastPlacement;
    const matchesContainer = ctx.isScratchpad
      ? Boolean(lp && lp.isScratchpad && (!lp.screenId || lp.screenId === ss.screenId))
      : Boolean(
          lp &&
            !lp.isScratchpad &&
            (!lp.screenId || lp.screenId === ss.screenId) &&
            ctx.workspace &&
            lp.wsIndex === ctx.workspace.index
        );
    if (!matchesContainer) continue;
    const dest = resolveReturnFrame(h);
    if (!dest) continue;
    STATE.shaded.delete(h);
    STATE.pseudotiled.delete(h);
    meta.floatMaxH = null;
    meta.floatMaxV = null;
    meta.pseudoFloatRect = null;
    meta.lastAppliedRect = null;
    attachWindowToFrame(meta.win, dest);
    meta.returnPlacement = null;
    tiledCount += 1;
  }

  owner.floating = false;
  owner.activeFloatingFrameId = null;
  dlog(
    'float',
    () => `workspace_tile_restore (${ctx.isScratchpad ? 'Scratchpad' : ctx.workspace?.name || 'WS'}, ${tiledCount} windows)`
  );
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(
    `${ctx.isScratchpad ? 'Scratchpad' : ctx.workspace?.name || 'Workspace'}: Tiling restored (${tiledCount})`,
    1.3
  );
}

export function getFocusedFloatingWindow(): { win: Window; hash: number; screen: Screen } | null {
  try {
    if (STATE.armedEmptyFrame) return null;
    const fw = Window.focused();
    if (!fw) return null;
    const h = registerWindow(fw);
    if (!h || STATE.parked.has(h)) return null;
    const scr = fw.screen() || currentScreen();
    if (!scr) return null;
    const ss = getScreenState(scr);
    const spFocused = Boolean(ss && ss.scratchpad.visible && ss.scratchpad.focused);
    const visibleWsIndices = ss ? getVisibleWorkspaceIndices(ss) : null;

    if (STATE.floating.has(h)) {
      if (spFocused) {
        const lp = STATE.windows[h]?.lastPlacement;
        if (!lp || !lp.isScratchpad) return null;
      } else if (ss && visibleWsIndices && !STATE.pinnedWindows.has(h)) {
        const lp = STATE.windows[h]?.lastPlacement;
        if (lp && !lp.isScratchpad && lp.wsIndex !== ss.activeWsIndex && !visibleWsIndices.has(lp.wsIndex)) {
          return null;
        }
      }
      return { win: fw, hash: h, screen: scr };
    }
    if (spFocused) {
      if (ss && ss.scratchpad.floating) {
        const loc = findWindowLocation(h);
        if (loc && loc.type === 'scratchpad') {
          return { win: fw, hash: h, screen: scr };
        }
      }
      return null;
    }
    const loc = findWindowLocation(h);
    if (
      loc &&
      loc.type === 'workspace' &&
      loc.workspace.floating &&
      (!ss || !visibleWsIndices || loc.workspace.index === ss.activeWsIndex || visibleWsIndices.has(loc.workspace.index))
    ) {
      return { win: fw, hash: h, screen: scr };
    }
    return null;
  } catch (e) {
    return null;
  }
}

function getAllFloatingHashesOnScreen(scr: Screen): number[] {
  const out = new Set<number>();
  const sid = scr.identifier();
  for (const h of STATE.floating) {
    if (STATE.parked.has(h)) continue;
    out.add(h);
  }
  const ss = getScreenState(scr);
  if (ss) {
    const ws = getActiveWorkspace(ss);
    if (ss.scratchpad.visible && ss.scratchpad.floating) {
      for (const f of getLeafFrames(ss.scratchpad.root)) {
        for (const h of f.tabs) {
          if (STATE.windows[h] && STATE.windows[h].win) {
            out.add(h);
          }
        }
      }
    }
    if (ws && ws.floating) {
      for (const f of getLeafFrames(ws.root)) {
        for (const h of f.tabs) {
          if (STATE.windows[h] && STATE.windows[h].win) {
            try {
              const wScr = STATE.windows[h].win.screen();
              if (!wScr || wScr.identifier() === sid) out.add(h);
            } catch (e) {}
          }
        }
      }
    }
  }
  return Array.from(out);
}

function intervalsIntersect(aLow: number, aHigh: number, bLow: number, bHigh: number): boolean {
  return aLow < bHigh && bLow < aHigh;
}

/**
 * Matches herbstluftwm/src/floating.cpp `find_rectangle_collision_on_tag`:
 * Finds the nearest obstacle edge (other floating windows on this screen + the 4 screen edges,
 * padded by CONFIG.GAP) in `dir` whose perpendicular span overlaps `focusRect`.
 */
function findFloatingCollisionDelta(
  scr: Screen,
  selfHash: number,
  focusRect: Rectangle,
  dir: CardinalDirection
): { dx: number; dy: number } {
  const svf = scr.flippedVisibleFrame();
  const gap = CONFIG.GAP;
  const sid = scr.identifier();

  const obstacles: Rectangle[] = [
    // Artificial 0-thickness screen edge barriers
    { x: svf.x, y: svf.y, width: svf.width, height: 0 }, // top
    { x: svf.x, y: svf.y, width: 0, height: svf.height }, // left
    { x: svf.x + svf.width, y: svf.y, width: 0, height: svf.height }, // right
    { x: svf.x, y: svf.y + svf.height, width: svf.width, height: 0 }, // bottom
  ];

  // Add other visible floating windows (and active floating-workspace windows) on the same screen as snap obstacles
  for (const h of getAllFloatingHashesOnScreen(scr)) {
    if (h === selfHash) continue;
    const meta = STATE.windows[h];
    if (!meta || !meta.win) continue;
    try {
      const wScr = meta.win.screen();
      if (wScr && wScr.identifier() !== sid) continue;
      if (meta.win.isMinimized() || meta.win.isFullScreen()) continue;
      const r = meta.win.frame();
      if (r && r.width > 0 && r.height > 0) {
        obstacles.push(r);
      }
    } catch (e) {}
  }

  // Expand every obstacle by `gap` so the floating window snaps with exactly `gap` px margin
  const padded = obstacles.map((r) => ({
    x: r.x - gap,
    y: r.y - gap,
    width: r.width + 2 * gap,
    height: r.height + 2 * gap,
  }));

  const fLeft = focusRect.x;
  const fRight = focusRect.x + focusRect.width;
  const fTop = focusRect.y;
  const fBottom = focusRect.y + focusRect.height;

  let bestDist = Infinity;
  let dx = 0;
  let dy = 0;

  for (const r of padded) {
    const rLeft = r.x;
    const rRight = r.x + r.width;
    const rTop = r.y;
    const rBottom = r.y + r.height;

    if (dir === 'right') {
      if (rLeft <= fRight + 1) continue;
      if (!intervalsIntersect(fTop, fBottom, rTop, rBottom)) continue;
      const d = rLeft - fRight;
      if (d < bestDist) {
        bestDist = d;
        dx = d;
        dy = 0;
      }
    } else if (dir === 'left') {
      if (rRight >= fLeft - 1) continue;
      if (!intervalsIntersect(fTop, fBottom, rTop, rBottom)) continue;
      const d = fLeft - rRight;
      if (d < bestDist) {
        bestDist = d;
        dx = -d;
        dy = 0;
      }
    } else if (dir === 'down') {
      if (rTop <= fBottom + 1) continue;
      if (!intervalsIntersect(fLeft, fRight, rLeft, rRight)) continue;
      const d = rTop - fBottom;
      if (d < bestDist) {
        bestDist = d;
        dx = 0;
        dy = d;
      }
    } else {
      // 'up'
      if (rBottom >= fTop - 1) continue;
      if (!intervalsIntersect(fLeft, fRight, rLeft, rRight)) continue;
      const d = fTop - rBottom;
      if (d < bestDist) {
        bestDist = d;
        dx = 0;
        dy = -d;
      }
    }
  }

  return { dx: Math.round(dx), dy: Math.round(dy) };
}

export function applyFloatingRect(
  win: Window,
  hash: number,
  rect: Rectangle,
  options?: { mode?: 'move' | 'resize' }
): void {
  setEventGuard(180);
  const mode = options?.mode || 'resize';
  const loc = findWindowLocation(hash);
  const isPseudo = STATE.pseudotiled.has(hash);
  if (loc && loc.type === 'floating_frame') {
    if (mode === 'move') {
      const prevBase =
        (isPseudo ? STATE.windows[hash]?.pseudoFloatRect : null) || loc.frame.floatRect || rect;
      const dx = Math.round(rect.x - prevBase.x);
      const dy = Math.round(rect.y - prevBase.y);
      if (loc.frame.floatRect) {
        loc.frame.floatRect = {
          x: Math.round(loc.frame.floatRect.x + dx),
          y: Math.round(loc.frame.floatRect.y + dy),
          width: isPseudo ? loc.frame.floatRect.width : rect.width,
          height: isPseudo ? loc.frame.floatRect.height : rect.height,
        };
      } else {
        loc.frame.floatRect = { ...rect };
      }
      for (const th of loc.frame.tabs) {
        const tMeta = STATE.windows[th];
        if (!tMeta) continue;
        if (th === hash && isPseudo) {
          tMeta.pseudoFloatRect = { ...rect };
        } else if (tMeta.pseudoFloatRect) {
          tMeta.pseudoFloatRect = {
            x: Math.round(tMeta.pseudoFloatRect.x + dx),
            y: Math.round(tMeta.pseudoFloatRect.y + dy),
            width: tMeta.pseudoFloatRect.width,
            height: tMeta.pseudoFloatRect.height,
          };
        }
        tMeta.floatRect = { ...loc.frame.floatRect };
        tMeta.lastAppliedRect = th === hash ? { ...rect } : null;
      }
    } else if (isPseudo) {
      if (STATE.windows[hash]) {
        STATE.windows[hash].pseudoFloatRect = { ...rect };
        STATE.windows[hash].lastAppliedRect = { ...rect };
      }
    } else {
      loc.frame.floatRect = { ...rect };
      for (const th of loc.frame.tabs) {
        const tMeta = STATE.windows[th];
        if (!tMeta || STATE.pseudotiled.has(th)) continue;
        tMeta.floatRect = { ...rect };
        tMeta.lastAppliedRect = th === hash ? { ...rect } : null;
      }
    }
  } else if (STATE.windows[hash]) {
    if (isPseudo) STATE.windows[hash].pseudoFloatRect = { ...rect };
    STATE.windows[hash].floatRect = { ...rect };
    STATE.windows[hash].lastAppliedRect = { ...rect };
  }
  try {
    win.setFrame(rect);
    win.raise();
  } catch (e) {}
  try {
    const scr = win.screen() || currentScreen();
    if (scr) {
      renderFrameTabBars(scr);
      renderPersistentHUD(scr);
    }
  } catch (e) {}
}

/**
 * herbstluftwm `Floating::shiftDirection`:
 * Snaps the focused floating window in `dir` until it hits another floating window or screen edge/corner.
 */
export function hlwmShiftFloatingWindow(dir: CardinalDirection): boolean {
  const fl = getFocusedFloatingWindow();
  if (!fl) return false;
  let curRect: Rectangle;
  try {
    curRect = fl.win.frame();
  } catch (e) {
    return false;
  }
  const { dx, dy } = findFloatingCollisionDelta(fl.screen, fl.hash, curRect, dir);
  if (dx === 0 && dy === 0) return false;

  const nextRect: Rectangle = {
    x: Math.round(curRect.x + dx),
    y: Math.round(curRect.y + dy),
    width: Math.round(curRect.width),
    height: Math.round(curRect.height),
  };
  applyFloatingRect(fl.win, fl.hash, nextRect, { mode: 'move' });
  return true;
}

/**
 * herbstluftwm `Floating::resizeDirection`:
 * 1. Tries to GROW the focused floating window in `dir` up to the next floating window or screen edge.
 * 2. If already touching that edge, SHRINKS the opposite edge halfway toward `dir`.
 */
export function hlwmResizeFloatingWindow(dir: CardinalDirection): boolean {
  const fl = getFocusedFloatingWindow();
  if (!fl) return false;
  let curRect: Rectangle;
  try {
    curRect = fl.win.frame();
  } catch (e) {
    return false;
  }

  const clearAxisMax = (horizontal: boolean) => {
    const loc = findWindowLocation(fl.hash);
    const meta = STATE.windows[fl.hash];
    if (loc && loc.type === 'floating_frame' && !STATE.pseudotiled.has(fl.hash)) {
      if (horizontal) {
        loc.frame.maxH = false;
        loc.frame.floatMaxH = null;
      } else {
        loc.frame.maxV = false;
        loc.frame.floatMaxV = null;
      }
    }
    if (meta) {
      if (horizontal) meta.floatMaxH = null;
      else meta.floatMaxV = null;
    }
  };
  const isHoriz = dir === 'left' || dir === 'right';

  // 1. Try to grow into `dir` up to collision edge
  const { dx, dy } = findFloatingCollisionDelta(fl.screen, fl.hash, curRect, dir);
  if (dx !== 0 || dy !== 0) {
    const growRect: Rectangle = { ...curRect };
    if (dir === 'right') {
      growRect.width = Math.round(curRect.width + dx);
    } else if (dir === 'left') {
      growRect.x = Math.round(curRect.x + dx);
      growRect.width = Math.round(curRect.width - dx);
    } else if (dir === 'down') {
      growRect.height = Math.round(curRect.height + dy);
    } else {
      growRect.y = Math.round(curRect.y + dy);
      growRect.height = Math.round(curRect.height - dy);
    }
    clearAxisMax(isHoriz);
    applyFloatingRect(fl.win, fl.hash, growRect, { mode: 'resize' });
    return true;
  }

  // 2. Already touching edge in `dir`: shrink opposite edge halfway toward `dir`
  const MIN_W = 160;
  const MIN_H = 120;
  const shrinkRect: Rectangle = { ...curRect };

  if (dir === 'right') {
    if (curRect.width <= MIN_W) return false;
    const newW = Math.max(MIN_W, Math.round(curRect.width / 2));
    shrinkRect.x = Math.round(curRect.x + (curRect.width - newW));
    shrinkRect.width = newW;
  } else if (dir === 'left') {
    if (curRect.width <= MIN_W) return false;
    shrinkRect.width = Math.max(MIN_W, Math.round(curRect.width / 2));
  } else if (dir === 'down') {
    if (curRect.height <= MIN_H) return false;
    const newH = Math.max(MIN_H, Math.round(curRect.height / 2));
    shrinkRect.y = Math.round(curRect.y + (curRect.height - newH));
    shrinkRect.height = newH;
  } else {
    if (curRect.height <= MIN_H) return false;
    shrinkRect.height = Math.max(MIN_H, Math.round(curRect.height / 2));
  }

  clearAxisMax(isHoriz);
  applyFloatingRect(fl.win, fl.hash, shrinkRect, { mode: 'resize' });
  return true;
}

export function resetFocusedFloatingWindow(): boolean {
  const fl = getFocusedFloatingWindow();
  if (!fl) return false;
  const svf = fl.screen.flippedVisibleFrame();
  const rect: Rectangle = {
    x: Math.round(svf.x + svf.width * 0.18),
    y: Math.round(svf.y + svf.height * 0.15),
    width: Math.round(svf.width * 0.64),
    height: Math.round(svf.height * 0.68),
  };
  applyFloatingRect(fl.win, fl.hash, rect, { mode: 'resize' });
  if (STATE.windows[fl.hash]) {
    STATE.windows[fl.hash].floatMaxH = null;
    STATE.windows[fl.hash].floatMaxV = null;
  }
  return true;
}

/**
 * Centers the focused floating window on screen while preserving its current width & height.
 */
export function centerFocusedFloatingWindow(): boolean {
  const fl = getFocusedFloatingWindow();
  if (!fl) return false;
  let curRect: Rectangle;
  try {
    curRect = fl.win.frame();
  } catch (e) {
    return false;
  }
  const svf = fl.screen.flippedVisibleFrame();
  const w = Math.min(svf.width, Math.max(160, Math.round(curRect.width)));
  const h = Math.min(svf.height, Math.max(120, Math.round(curRect.height)));
  const rect: Rectangle = {
    x: Math.round(svf.x + (svf.width - w) / 2),
    y: Math.round(svf.y + (svf.height - h) / 2),
    width: w,
    height: h,
  };
  applyFloatingRect(fl.win, fl.hash, rect, { mode: 'move' });
  if (STATE.windows[fl.hash]) {
    STATE.windows[fl.hash].floatMaxH = null;
    STATE.windows[fl.hash].floatMaxV = null;
  }
  return true;
}

/**
 * Centers the focused floating window, pseudotiled window, Scratchpad, or Virtual Monitor
 * while preserving its current width & height.
 */
export function centerFocusedWindow(): boolean {
  if (centerFocusedFloatingWindow()) return true;

  const pt = getFocusedPseudotiledWindow();
  if (pt) {
    const meta = STATE.windows[pt.hash];
    if (meta) {
      const ctx = getActiveTreeContext();
      const cur = meta.floatRect || {
        x: ctx.bounds.x,
        y: ctx.bounds.y,
        width: Math.round(ctx.bounds.width * 0.65),
        height: Math.round(ctx.bounds.height * 0.65),
      };
      meta.floatRect = {
        x: Math.round(ctx.bounds.x + (ctx.bounds.width - cur.width) / 2),
        y: Math.round(ctx.bounds.y + (ctx.bounds.height - cur.height) / 2),
        width: cur.width,
        height: cur.height,
      };
      meta.lastAppliedRect = null;
      applyLayout(ctx.screen, { forceResize: true, focusActive: false });
      return true;
    }
  }

  const ctx = getActiveTreeContext();
  if (ctx.isScratchpad) {
    const box = ctx.screenState.scratchpad.box;
    box.x = Math.max(0, (1 - box.w) / 2);
    box.y = Math.max(0, (1 - box.h) / 2);
    applyLayout(ctx.screen, { forceResize: true, focusActive: false });
    return true;
  }
  if (ctx.virtualMonitor) {
    const box = ctx.virtualMonitor.box;
    box.x = Math.max(0, (1 - box.w) / 2);
    box.y = Math.max(0, (1 - box.h) / 2);
    applyLayout(ctx.screen, { forceResize: true, focusActive: false });
    return true;
  }

  return false;
}

/**
 * Resets focused floating window size (64%x68% centered), pseudotile size (65%x65% centered),
 * nearest ancestor split ratio (0.5), or Scratchpad / Virtual Monitor box (0.14, 0.14, 0.72, 0.72).
 */
export function resetFocusedSizeOrSplit(): boolean {
  if (resetFocusedFloatingWindow()) return true;
  if (resetFocusedPseudotileWindow()) return true;
  const ctx = getActiveTreeContext();
  let changed = false;
  const match = findNearestAncestorSplit(ctx.root, ctx.activeFrameId, null);
  if (match) {
    match.split.ratio = 0.5;
    changed = true;
  }
  if (ctx.isScratchpad) {
    ctx.screenState.scratchpad.box = { x: 0.14, y: 0.14, w: 0.72, h: 0.72 };
    changed = true;
  }
  if (ctx.virtualMonitor) {
    ctx.virtualMonitor.box = { x: 0.14, y: 0.14, w: 0.72, h: 0.72 };
    changed = true;
  }
  if (changed) {
    applyLayout(ctx.screen, { forceResize: true, focusActive: false });
  }
  return changed;
}

/**
 * Smoothly free-moves (nudges) the focused floating window in `dir` by ~5% of screen size
 * without snapping to edges or neighbors.
 */
export function hlwmNudgeFloatingWindow(dir: CardinalDirection): boolean {
  const fl = getFocusedFloatingWindow();
  if (!fl) return false;
  let curRect: Rectangle;
  try {
    curRect = fl.win.frame();
  } catch (e) {
    return false;
  }
  const svf = fl.screen.flippedVisibleFrame();
  const stepX = Math.max(32, Math.round(svf.width * CONFIG.RESIZE_STEP));
  const stepY = Math.max(24, Math.round(svf.height * CONFIG.RESIZE_STEP));
  const w = Math.round(curRect.width);
  const h = Math.round(curRect.height);

  let x = Math.round(curRect.x);
  let y = Math.round(curRect.y);
  if (dir === 'left') x -= stepX;
  else if (dir === 'right') x += stepX;
  else if (dir === 'up') y -= stepY;
  else y += stepY;

  x = Math.max(svf.x, Math.min(svf.x + svf.width - w, x));
  y = Math.max(svf.y, Math.min(svf.y + svf.height - h, y));
  applyFloatingRect(fl.win, fl.hash, { x, y, width: w, height: h }, { mode: 'move' });
  return true;
}

function hlwmFocusFromFloating(dir: CardinalDirection): boolean {
  const fl = getFocusedFloatingWindow();
  if (!fl) return false;
  let curRect: Rectangle;
  try {
    curRect = fl.win.frame();
  } catch (e) {
    return false;
  }
  const curCx = curRect.x + curRect.width / 2;
  const curCy = curRect.y + curRect.height / 2;
  const sid = fl.screen.identifier();

  let best: { win: Window; hash: number; score: number } | null = null;
  for (const h of getAllFloatingHashesOnScreen(fl.screen)) {
    if (h === fl.hash) continue;
    const meta = STATE.windows[h];
    if (!meta || !meta.win) continue;
    try {
      const wScr = meta.win.screen();
      if (wScr && wScr.identifier() !== sid) continue;
      if (meta.win.isMinimized() || meta.win.isFullScreen()) continue;
      const r = meta.win.frame();
      const cx = r.x + r.width / 2;
      const cy = r.y + r.height / 2;
      let primary = 0;
      let secondary = 0;
      if (dir === 'left') {
        if (cx >= curCx - 4) continue;
        primary = curCx - cx;
        secondary = Math.abs(cy - curCy);
      } else if (dir === 'right') {
        if (cx <= curCx + 4) continue;
        primary = cx - curCx;
        secondary = Math.abs(cy - curCy);
      } else if (dir === 'up') {
        if (cy >= curCy - 4) continue;
        primary = curCy - cy;
        secondary = Math.abs(cx - curCx);
      } else {
        if (cy <= curCy + 4) continue;
        primary = cy - curCy;
        secondary = Math.abs(cx - curCx);
      }
      const score = primary + secondary * 2;
      if (!best || score < best.score) {
        best = { win: meta.win, hash: h, score };
      }
    } catch (e) {}
  }

  if (best) {
    recordWindowFocus(fl.hash);
    recordWindowFocus(best.hash);
    // Sync workspace activeFrameId / activeTab so subsequent applyLayout or focus assert
    // does not snap focus back to the previous window (e.g. Ghostty tab 1 in a floating VM).
    const loc = findWindowLocation(best.hash);
    if (loc && loc.type === 'workspace') {
      loc.workspace.activeFrameId = loc.frame.id;
      loc.workspace.activeFloatingFrameId = null;
      loc.frame.activeTab = loc.tabIndex;
      normalizeFrameTabsAndScroll(loc.frame);
    } else if (loc && loc.type === 'floating_frame') {
      if (loc.isScratchpad) {
        loc.screenState.scratchpad.activeFloatingFrameId = loc.frame.id;
      } else if (loc.workspace) {
        loc.workspace.activeFloatingFrameId = loc.frame.id;
      }
      loc.frame.activeTab = loc.tabIndex;
      normalizeFrameTabsAndScroll(loc.frame);
    } else if (loc && loc.type === 'scratchpad') {
      loc.screenState.scratchpad.activeFrameId = loc.frame.id;
      loc.screenState.scratchpad.activeFloatingFrameId = null;
      loc.frame.activeTab = loc.tabIndex;
      normalizeFrameTabsAndScroll(loc.frame);
    }
    setEventGuard(220);
    try {
      const app = best.win.app();
      const activeApp = App.focused();
      if (app && (!activeApp || activeApp.processIdentifier() !== app.processIdentifier())) {
        app.activate();
      }
      best.win.focus();
      best.win.raise();
    } catch (e) {}
    if (STATE.fakeNotionWM && STATE.desktopBg) {
      applyLayout(fl.screen, { forceResize: false, raiseActive: false, focusActive: false });
    } else {
      renderPersistentHUD(fl.screen);
      renderFrameTabBars(fl.screen);
    }
    return true;
  }
  if (!STATE.fakeNotionWM) {
    // herbstluftwm only: no floating neighbor in that direction — drop spatially
    // onto tiled frames from the float's own rect, so single-frame workspaces
    // never strand directional keys on the float. fakeNotionWM keeps the legacy
    // fallthrough (return false → activeFrameId-based tiled logic).
    const ctx = getActiveTreeContext(fl.screen);
    const frames = getLeafFrames(ctx.root);
    if (frames.length > 0) {
      const rects = computeFrameRects(ctx.root, ctx.bounds, CONFIG.GAP);
      const scoreFrame = (r: Rectangle): number | null => {
        const cx = r.x + r.width / 2;
        const cy = r.y + r.height / 2;
        let primary = 0;
        let secondary = 0;
        if (dir === 'left') {
          if (cx >= curCx - 4) return null;
          primary = curCx - cx;
          secondary = Math.abs(cy - curCy);
        } else if (dir === 'right') {
          if (cx <= curCx + 4) return null;
          primary = cx - curCx;
          secondary = Math.abs(cy - curCy);
        } else if (dir === 'up') {
          if (cy >= curCy - 4) return null;
          primary = curCy - cy;
          secondary = Math.abs(cx - curCx);
        } else {
          if (cy <= curCy + 4) return null;
          primary = cy - curCy;
          secondary = Math.abs(cx - curCx);
        }
        return primary + secondary * 2;
      };
      let bestFrame: FrameNode | null = null;
      let bestScore = Infinity;
      for (const f of frames) {
        const r = rects[f.id];
        if (!r) continue;
        const s = scoreFrame(r);
        if (s !== null && s < bestScore) {
          bestScore = s;
          bestFrame = f;
        }
      }
      if (!bestFrame) {
        // Float centered over tiling (or nothing strictly in that direction):
        // land on the frame under the float, else the nearest frame.
        let nearest: FrameNode | null = null;
        let nearestDist = Infinity;
        for (const f of frames) {
          const r = rects[f.id];
          if (!r) continue;
          if (curCx >= r.x && curCx <= r.x + r.width && curCy >= r.y && curCy <= r.y + r.height) {
            bestFrame = f;
            break;
          }
          const dx = r.x + r.width / 2 - curCx;
          const dy = r.y + r.height / 2 - curCy;
          const d = dx * dx + dy * dy;
          if (d < nearestDist) {
            nearestDist = d;
            nearest = f;
          }
        }
        if (!bestFrame) bestFrame = nearest;
      }
      if (bestFrame) {
        clearContextZoom(ctx);
        recordWindowFocus(fl.hash);
        ctx.activeFrameId = bestFrame.id;
        ctx.activeFloatingFrameId = null;
        normalizeFrameTabsAndScroll(bestFrame);
        if (bestFrame.tabs.length === 0) {
          STATE.armedEmptyFrame = {
            frameId: bestFrame.id,
            originWinHash: fl.hash,
            timestamp: nowMs(),
          };
          applyLayout(ctx.screen, { forceResize: false, raiseActive: false, focusActive: false });
          return true;
        }
        const nextTabHash = bestFrame.tabs[bestFrame.activeTab];
        if (nextTabHash) recordWindowFocus(nextTabHash);
        applyLayout(ctx.screen, { forceResize: false, raiseActive: true, focusActive: true });
        // Layout restacks floats above tiling: raise the tile we just focused
        // last, or it stays covered and the switch looks dead.
        const tm = nextTabHash ? STATE.windows[nextTabHash] : null;
        if (tm && tm.win) {
          try {
            tm.win.raise();
          } catch (e) {}
        }
        return true;
      }
    }
  }
  return false;
}

function tryFocusAdjacentMonitorInDirection(
  ctx: ReturnType<typeof getActiveTreeContext>,
  dir: CardinalDirection
): boolean {
  if (ctx.isScratchpad) return false;
  type MonitorTarget = {
    screen: Screen;
    ss: NonNullable<ReturnType<typeof getScreenState>>;
    vmId: string | null;
    wsIndex: number;
    bounds: Rectangle;
    isCurrent: boolean;
  };

  const targets: MonitorTarget[] = [];
  const curScreenId = ctx.screen.identifier();
  const curVmId = ctx.virtualMonitor ? ctx.virtualMonitor.id : null;

  for (const s of Screen.all()) {
    const ss = getScreenState(s);
    if (!ss) continue;
    const svf = s.flippedVisibleFrame();
    targets.push({
      screen: s,
      ss,
      vmId: null,
      wsIndex: ss.activeWsIndex,
      bounds: getEffectivePhysicalBounds(ss, svf),
      isCurrent: s.identifier() === curScreenId && curVmId === null,
    });
    for (const vm of ss.virtualMonitors) {
      if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
      targets.push({
        screen: s,
        ss,
        vmId: vm.id,
        wsIndex: vm.wsIndex,
        bounds: getEffectiveVmBounds(ss, vm, svf),
        isCurrent: s.identifier() === curScreenId && curVmId === vm.id,
      });
    }
  }

  if (targets.length <= 1) return false;

  const cur = ctx.bounds;
  const curCx = cur.x + cur.width / 2;
  const curCy = cur.y + cur.height / 2;

  let best: { target: MonitorTarget; score: number } | null = null;
  for (const t of targets) {
    if (t.isCurrent) continue;
    const b = t.bounds;
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;

    let primary = -1;
    let secondary = 0;
    if (dir === 'right') {
      if (cx <= curCx + 8) continue;
      primary = Math.max(0, b.x - (cur.x + cur.width)) + (cx - curCx) * 0.2;
      secondary = Math.abs(cy - curCy);
    } else if (dir === 'left') {
      if (cx >= curCx - 8) continue;
      primary = Math.max(0, cur.x - (b.x + b.width)) + (curCx - cx) * 0.2;
      secondary = Math.abs(cy - curCy);
    } else if (dir === 'down') {
      if (cy <= curCy + 8) continue;
      primary = Math.max(0, b.y - (cur.y + cur.height)) + (cy - curCy) * 0.2;
      secondary = Math.abs(cx - curCx);
    } else {
      if (cy >= curCy - 8) continue;
      primary = Math.max(0, cur.y - (b.y + b.height)) + (curCy - cy) * 0.2;
      secondary = Math.abs(cx - curCx);
    }

    const score = primary + secondary * 1.5;
    if (!best || score < best.score) {
      best = { target: t, score };
    }
  }

  if (!best) return false;
  const dest = best.target;
  const destWs = dest.ss.workspaces[dest.wsIndex];
  if (!destWs) return false;

  dest.ss.scratchpad.focused = false;
  dest.ss.activeVirtualMonitorId = dest.vmId;
  if (dest.vmId) dest.ss.lastVirtualMonitorId = dest.vmId;

  // Land on the opposite border frame of the destination monitor so directional walking feels seamless
  const oppositeDir: CardinalDirection =
    dir === 'left' ? 'right' : dir === 'right' ? 'left' : dir === 'up' ? 'down' : 'up';
  const destFrames = getLeafFrames(destWs.root);
  if (destFrames.length > 0) {
    const destRects = computeFrameRects(destWs.root, dest.bounds, CONFIG.GAP);
    let edgeFrame = destFrames[0];
    let bestMetric = oppositeDir === 'left' || oppositeDir === 'up' ? Infinity : -Infinity;
    for (const f of destFrames) {
      const r = destRects[f.id];
      if (!r) continue;
      const metric =
        oppositeDir === 'left'
          ? r.x
          : oppositeDir === 'right'
          ? r.x + r.width
          : oppositeDir === 'up'
          ? r.y
          : r.y + r.height;
      const isBetter =
        oppositeDir === 'left' || oppositeDir === 'up' ? metric < bestMetric : metric > bestMetric;
      if (isBetter) {
        bestMetric = metric;
        edgeFrame = f;
      }
    }
    destWs.activeFrameId = edgeFrame.id;
    normalizeFrameTabsAndScroll(edgeFrame);
  }

  STATE.armedEmptyFrame = null;
  applyLayout(dest.screen, { forceResize: false, raiseAll: false, raiseActive: true, focusActive: true });
  return true;
}

/**
 * herbstluftwm directional `focus left|down|up|right`.
 */
export function hlwmFocusDirection(dir: CardinalDirection): void {
  if (hlwmFocusFromFloating(dir)) return;

  const ctx = getActiveTreeContext();
  const frame = findFrameById(ctx.root, ctx.activeFrameId);
  if (!frame) return;

  // 1. Try moving focus within the current multi-window tiled frame first
  const innerIdx = findNeighborTabIndexInFrame(frame, dir);
  if (innerIdx !== null) {
    clearContextZoom(ctx);
    switchTabInActiveFrame(innerIdx, false);
    return;
  }

  // 2. Otherwise jump to the spatially neighboring split frame
  const frames = getLeafFrames(ctx.root);
  const rects = computeFrameRects(ctx.root, ctx.bounds, CONFIG.GAP);
  const neighbor = findNeighborFrameInDirection(frames, rects, frame.id, dir);
  if (!neighbor) {
    // 3. Cross-monitor directional fallback: jump to adjacent Physical / Virtual Monitor
    tryFocusAdjacentMonitorInDirection(ctx, dir);
    return;
  }

  clearContextZoom(ctx);

  const currentWin = Window.focused() || getActiveContextWindow();
  const originWinHash = currentWin ? registerWindow(currentWin) : null;
  if (originWinHash) recordWindowFocus(originWinHash);

  ctx.activeFrameId = neighbor.id;
  ctx.activeFloatingFrameId = null;
  normalizeFrameTabsAndScroll(neighbor);

  if (neighbor.tabs.length === 0) {
    STATE.armedEmptyFrame = {
      frameId: neighbor.id,
      originWinHash,
      timestamp: nowMs(),
    };
    applyLayout(ctx.screen, { forceResize: false, raiseActive: false, focusActive: false });
  } else {
    STATE.armedEmptyFrame = null;
    const nextTabHash = neighbor.tabs[neighbor.activeTab];
    if (nextTabHash) recordWindowFocus(nextTabHash);
    applyLayout(ctx.screen, { forceResize: false, raiseActive: true, focusActive: true });
  }
}

/**
 * herbstluftwm directional `shift left|down|up|right`:
 * For floating windows: snaps to screen edges/corners or other floating windows.
 * For tiled windows: reorders within a tiled frame or shifts across split frames.
 */
export function hlwmShiftDirection(dir: CardinalDirection): void {
  if (hlwmShiftFloatingWindow(dir)) return;

  const ctx = getActiveTreeContext();
  const frame = findFrameById(ctx.root, ctx.activeFrameId);
  if (!frame || frame.tabs.length === 0) return;

  // 1. Swap within current frame if there's an inner neighbor in `dir`
  const innerIdx = findNeighborTabIndexInFrame(frame, dir);
  if (innerIdx !== null) {
    clearContextZoom(ctx);
    const cur = frame.activeTab;
    const tmp = frame.tabs[cur];
    frame.tabs[cur] = frame.tabs[innerIdx];
    frame.tabs[innerIdx] = tmp;
    frame.activeTab = innerIdx;
    for (const h of frame.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
    normalizeFrameTabsAndScroll(frame);
    applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    return;
  }

  // 2. Otherwise move active window into the neighboring frame in `dir`
  const frames = getLeafFrames(ctx.root);
  const rects = computeFrameRects(ctx.root, ctx.bounds, CONFIG.GAP);
  const neighbor = findNeighborFrameInDirection(frames, rects, frame.id, dir);
  if (!neighbor) return;

  const activeHash = frame.tabs[frame.activeTab];
  const meta = STATE.windows[activeHash];
  if (!meta || !meta.win) return;

  clearContextZoom(ctx);
  attachWindowToFrame(meta.win, neighbor);
  ctx.activeFrameId = neighbor.id;
  normalizeFrameTabsAndScroll(frame);
  normalizeFrameTabsAndScroll(neighbor);
  for (const h of frame.tabs.concat(neighbor.tabs)) {
    if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
  }
  applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
}

/**
 * herbstluftwm direct directional resize (`resize left|down|up|right +step`).
 * For floating windows: grows to collision edge, or shrinks opposite edge halfway if already at edge.
 */
export function hlwmResizeDirection(dir: CardinalDirection, step?: number): void {
  if (hlwmResizeFloatingWindow(dir)) return;
  if (hlwmResizePseudotileWindow(dir)) return;

  const ctx = getActiveTreeContext();
  const inc = step || CONFIG.RESIZE_STEP;
  const axis: 'h' | 'v' = dir === 'left' || dir === 'right' ? 'v' : 'h';
  const delta = dir === 'left' || dir === 'up' ? -inc : inc;

  const match = findNearestAncestorSplit(ctx.root, ctx.activeFrameId, axis);
  if (match) {
    match.split.ratio = Math.min(0.9, Math.max(0.1, (match.split.ratio || 0.5) + delta));
    applyLayout(ctx.screen, { forceResize: true, focusActive: false });
    return;
  }

  if (ctx.isScratchpad) {
    const box = ctx.screenState.scratchpad.box;
    if (axis === 'v') {
      box.w = Math.min(0.96, Math.max(0.3, box.w + delta));
      box.x = Math.max(0.02, (1 - box.w) / 2);
    } else {
      box.h = Math.min(0.96, Math.max(0.3, box.h + delta));
      box.y = Math.max(0.02, (1 - box.h) / 2);
    }
    applyLayout(ctx.screen, { forceResize: true, focusActive: false });
  }
}

/**
 * herbstluftwm `cycle_all +1/-1`: cycles through all windows across all frames in the active workspace.
 */
export function hlwmCycle(delta: number): void {
  // Faithful herbstluftwm cycle: stays on the current layer with modulo wrap —
  // within the visible float list when a float is focused, else within the
  // current frame's selection (switchTabInActiveFrame covers tiled frames and
  // floating workspaces).
  let ctx = getActiveTreeContext();
  let h: number | null = null;
  try {
    const fw = Window.focused();
    if (fw) {
      h = findExistingRegisteredHash(fw);
      const fscr = fw.screen();
      if (fscr) ctx = getActiveTreeContext(fscr);
    }
  } catch (e) {}
  const loc = h !== null ? findWindowLocation(h) : null;
  if (loc && (loc.type === 'floating_frame' || loc.type === 'floating')) {
    const list = getContextFloatingHashes(ctx);
    if (list.length === 0) return;
    const at = list.indexOf(h as number);
    const pick =
      at < 0
        ? delta > 0
          ? 0
          : list.length - 1
        : (((at + delta) % list.length) + list.length) % list.length;
    dlog('cycle', () => `cycle ${fmtCtx(ctx)} float #${h} → #${list[pick]} (${at}→${pick}/${list.length})`);
    focusResolvedFloatingWindow(ctx, list[pick]);
    return;
  }
  switchTabInActiveFrame(delta, true);
}

export function hlwmCycleAllWindows(delta: number): void {
  const ctx = getActiveTreeContext();
  const frames = getLeafFrames(ctx.root);
  const allEntries: { frame: FrameNode | null; tabIdx: number; hash: number }[] = [];

  for (const f of frames) {
    normalizeFrameTabsAndScroll(f, undefined, false);
    for (let i = 0; i < f.tabs.length; i++) {
      allEntries.push({ frame: f, tabIdx: i, hash: f.tabs[i] });
    }
  }
  if (!STATE.fakeNotionWM) {
    // herbstluftwm only: cycle across floating windows too (fakeNotionWM keeps
    // the tiled-only entries when invoked via the command panel).
    for (const h of getContextFloatingHashes(ctx)) {
      if (!allEntries.some((e) => e.hash === h)) {
        allEntries.push({ frame: null, tabIdx: 0, hash: h });
      }
    }
    // Pinned floats are visible here but filtered out of the context query.
    for (const h of STATE.pinnedWindows) {
      const meta = STATE.windows[h];
      if (!meta || !meta.win || STATE.parked.has(h)) continue;
      try {
        const wscr = meta.win.screen();
        if (!wscr || wscr.identifier() !== ctx.screenState.screenId) continue;
      } catch (e) {
        continue;
      }
      if (!allEntries.some((e) => e.hash === h)) {
        allEntries.push({ frame: null, tabIdx: 0, hash: h });
      }
    }
  }
  if (allEntries.length <= 1) return;

  let curIdx: number;
  let curHash: number | null = null;
  let originWasFloat = false;
  if (!STATE.fakeNotionWM) {
    // Resolve the current position from live OS focus so cycling from a float
    // (where activeFrameId points at stale tiling) still advances correctly.
    try {
      const fw = Window.focused();
      if (fw) curHash = registerWindow(fw);
    } catch (e) {}
    curIdx = curHash === null ? -1 : allEntries.findIndex((e) => e.hash === curHash);
    // Float origin independent of list membership (pinned/cross-ws floats may
    // be absent from entries): it drives the post-layout raise that keeps the
    // float→tiled switch visible.
    if (curHash !== null) {
      const oloc = findWindowLocation(curHash);
      originWasFloat =
        STATE.floating.has(curHash) || (oloc !== null && oloc.type === 'floating_frame');
    }
  } else {
    const curFrame = findFrameById(ctx.root, ctx.activeFrameId);
    curIdx = curFrame
      ? allEntries.findIndex(
          (e) => e.frame !== null && e.frame.id === curFrame.id && e.tabIdx === curFrame.activeTab
        )
      : -1;
  }
  // Unknown position wraps directionally (Begin forward, End backward); never
  // self-target a lone entry match. fakeNotionWM keeps the legacy wrap-to-first.
  let nextIdx: number;
  if (!STATE.fakeNotionWM) {
    nextIdx =
      curIdx === -1
        ? delta > 0
          ? 0
          : allEntries.length - 1
        : (curIdx + delta + allEntries.length) % allEntries.length;
    if (curHash !== null) {
      for (let guard = 0; guard < allEntries.length; guard++) {
        if (allEntries[nextIdx].hash !== curHash) break;
        nextIdx = (nextIdx + delta + allEntries.length) % allEntries.length;
      }
    }
  } else {
    nextIdx = curIdx === -1 ? 0 : (curIdx + delta + allEntries.length) % allEntries.length;
  }
  const target = allEntries[nextIdx];

  dlog('cycle', () =>
    `cycle_all ${fmtCtx(ctx)} ${curHash === null ? 'origin?' : '#' + curHash}(idx ${curIdx}) → #${target.hash} ${target.frame ? `tile ${target.frame.id}[${target.tabIdx}]` : 'float'} (${allEntries.length} entries)`
  );
  if (!STATE.fakeNotionWM) {
    // Record the TARGET (not the source): getWorkspacePreferredFocusHash()
    // ranks the most recently focused float above the tile, so recording the
    // float we came from makes applyLayout snap focus straight back and the
    // float→tile wrap looks dead. (focusResolvedFrame uses this target-first
    // pattern for the same reason.)
    recordWindowFocus(target.hash);
  } else if (curIdx !== -1) {
    recordWindowFocus(allEntries[curIdx].hash);
  }
  if (!target.frame) {
    focusResolvedFloatingWindow(ctx, target.hash);
    return;
  }
  ctx.activeFrameId = target.frame.id;
  target.frame.activeTab = target.tabIdx;
  normalizeFrameTabsAndScroll(target.frame);
  STATE.armedEmptyFrame = null;
  applyLayout(ctx.screen, { forceResize: false, raiseActive: true, focusActive: true });
  if (!STATE.fakeNotionWM && originWasFloat) {
    // Layout restacks floats above tiling: raise the tile we just focused
    // last, or it stays covered and the switch looks dead.
    const tm = STATE.windows[target.hash];
    if (tm && tm.win) {
      try {
        tm.win.raise();
      } catch (e) {}
    }
  }
}

/**
 * herbstluftwm `move_index <wsIndex>`: moves the focused window directly to workspace `wsIndex`.
 */
export function hlwmMoveFocusedWindowToWorkspace(wsIndex: number): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss || wsIndex < 0 || wsIndex >= ss.workspaces.length) return;

  const win = getActiveContextWindow();
  if (!win) return;
  const h = registerWindow(win);
  if (!h) return;

  const targetWs = ss.workspaces[wsIndex];
  if (STATE.floating.has(h)) {
    if (STATE.windows[h]) {
      STATE.windows[h].lastPlacement = {
        screenId: ss.screenId,
        isScratchpad: false,
        wsIndex: targetWs.index,
        frameId: targetWs.activeFrameId,
      };
    }
    applyLayout(scr, { forceResize: false, raiseAll: true, raiseActive: true, focusActive: true });
    renderPersistentHUD(scr);
    renderFrameTabBars(scr);
    notifyToast(`Moved floating ${getWindowShortName(h).slice(0, 18)} → ${targetWs.name}`, 1.1);
    return;
  }

  const targetFrame = findFrameById(targetWs.root, targetWs.activeFrameId) || getLeafFrames(targetWs.root)[0];
  if (!targetFrame && !(STATE.fakeNotionWM && targetWs.floating)) return;

  const wsBounds = getEffectivePhysicalBounds(ss, scr.flippedVisibleFrame(), scr);
  attachWindowToTargetContainer(win, targetWs, wsBounds, { targetTiledFrame: targetFrame });
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  renderPersistentHUD(scr);
  renderFrameTabBars(scr);
  notifyToast(`Moved ${getWindowShortName(h).slice(0, 18)} → ${targetWs.name}`, 1.1);
}

/**
 * herbstluftwm `pseudotile toggle` (META+P):
 * Keeps the window tiled in its frame, but preserves its preferred floating size
 * (clamped to the tile) and centers it inside its tile.
 */
function initTiledPseudotileSizeForHash(
  h: number,
  bounds: Rectangle
): void {
  const meta = STATE.windows[h];
  if (!meta) return;
  let curW = 0;
  let curH = 0;
  if (meta.win && !STATE.parked.has(h)) {
    try {
      const live = meta.win.frame();
      if (live) {
        curW = live.width;
        curH = live.height;
      }
    } catch (e) {}
  }
  const rulePt = resolveRulePseudotileRectForHash(h, bounds);
  if (rulePt && rulePt.hasSize) {
    meta.floatRect = { ...rulePt.rect };
  } else if (!meta.floatRect || meta.floatRect.width < 100 || meta.floatRect.height < 60) {
    const targetW = curW >= 240 ? Math.round(curW * 0.68) : Math.round(bounds.width * 0.55);
    const targetH = curH >= 180 ? Math.round(curH * 0.68) : Math.round(bounds.height * 0.6);
    meta.floatRect = {
      x: Math.round(bounds.x + (bounds.width - targetW) / 2),
      y: Math.round(bounds.y + (bounds.height - targetH) / 2),
      width: Math.max(200, targetW),
      height: Math.max(140, targetH),
    };
  }
}

function setFloatingClientPseudotile(
  h: number,
  enable: boolean,
  frame?: FrameNode | null
): void {
  const meta = STATE.windows[h];
  if (enable) {
    STATE.pseudotiled.add(h);
    if (meta) {
      if (!meta.pseudoFloatRect || meta.pseudoFloatRect.width < 100 || meta.pseudoFloatRect.height < 60) {
        let captured: Rectangle | null = null;
        if (meta.win && !STATE.parked.has(h)) {
          try {
            const live = meta.win.frame();
            if (live && live.width >= 100 && live.height >= 60) captured = { ...live };
          } catch (e) {}
        }
        meta.pseudoFloatRect =
          captured ||
          (frame?.floatRect ? { ...frame.floatRect } : null) ||
          (meta.floatRect ? { ...meta.floatRect } : null);
      }
      meta.lastAppliedRect = null;
    }
  } else {
    if (STATE.pseudotiled.has(h) && meta && meta.win && !STATE.parked.has(h)) {
      try {
        const live = meta.win.frame();
        if (live && live.width >= 100 && live.height >= 60) {
          meta.pseudoFloatRect = { ...live };
        }
      } catch (e) {}
    }
    STATE.pseudotiled.delete(h);
    if (meta) meta.lastAppliedRect = null;
  }
}

export function hlwmTogglePseudotile(): void {
  const ctx = getActiveTreeContext();
  const win = getActiveContextWindow();
  if (!win) return;
  const h = registerWindow(win);
  if (!h) return;

  const loc = findWindowLocation(h);
  if (!STATE.fakeNotionWM && (STATE.floating.has(h) || (loc && loc.type === 'floating_frame'))) {
    notifyToast('Window is floating (tile it first to pseudotile)', 1.3);
    return;
  }
  if (loc && loc.type === 'floating_frame') {
    if (loc.isScratchpad) {
      loc.screenState.scratchpad.focused = true;
      loc.screenState.scratchpad.activeFloatingFrameId = loc.frame.id;
    } else if (loc.workspace) {
      const vm = loc.screenState.virtualMonitors.find((v) => v.visible && v.wsIndex === loc.workspace!.index);
      loc.screenState.scratchpad.focused = false;
      if (vm) {
        loc.screenState.activeVirtualMonitorId = vm.id;
        loc.screenState.lastVirtualMonitorId = vm.id;
      } else if (loc.workspace.index === loc.screenState.activeWsIndex) {
        loc.screenState.activeVirtualMonitorId = null;
      }
      loc.workspace.activeFloatingFrameId = loc.frame.id;
    }
    loc.frame.activeTab = loc.tabIndex;
    loc.frame.pseudoCycle = null;
    normalizeFrameTabsAndScroll(loc.frame);

    const nextEnable = !STATE.pseudotiled.has(h);
    setFloatingClientPseudotile(h, nextEnable, loc.frame);
    applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
    notifyToast(
      nextEnable
        ? `◰ Pseudotile ON: ${getWindowShortName(h).slice(0, 18)}`
        : `Frame-tiled (◰ OFF): ${getWindowShortName(h).slice(0, 18)}`,
      1.1
    );
    return;
  }

  if (STATE.floating.has(h)) {
    const nextEnable = !STATE.pseudotiled.has(h);
    setFloatingClientPseudotile(h, nextEnable, null);
    applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
    notifyToast(
      nextEnable
        ? `◰ Pseudotile ON: ${getWindowShortName(h).slice(0, 18)}`
        : `Frame-tiled (◰ OFF): ${getWindowShortName(h).slice(0, 18)}`,
      1.1
    );
    return;
  }

  // Ensure the workspace/scratchpad activeFrameId & activeTab point directly to this window
  // so applyLayout(..., { focusActive: true }) always keeps focus on the pseudotiled window.
  if (loc && loc.type === 'scratchpad') {
    loc.screenState.scratchpad.focused = true;
    loc.screenState.scratchpad.activeFrameId = loc.frame.id;
    loc.frame.activeTab = loc.tabIndex;
    loc.frame.pseudoCycle = null;
    normalizeFrameTabsAndScroll(loc.frame);
  } else if (loc && loc.type === 'workspace') {
    const vm = loc.screenState.virtualMonitors.find((v) => v.visible && v.wsIndex === loc.workspace.index);
    loc.screenState.scratchpad.focused = false;
    if (vm) {
      loc.screenState.activeVirtualMonitorId = vm.id;
      loc.screenState.lastVirtualMonitorId = vm.id;
    } else if (loc.workspace.index === loc.screenState.activeWsIndex) {
      loc.screenState.activeVirtualMonitorId = null;
    }
    loc.workspace.activeFrameId = loc.frame.id;
    loc.frame.activeTab = loc.tabIndex;
    loc.frame.pseudoCycle = null;
    normalizeFrameTabsAndScroll(loc.frame);
  }

  const meta = STATE.windows[h];
  // Collect sibling native tabs in the same NSWindowTabGroup (same PID + same live frame)
  const siblingTabHashes: number[] = [h];
  if (meta && meta.pid) {
    let baseRect: Rectangle | null = null;
    try {
      baseRect = win.frame();
    } catch (e) {}
    if (baseRect) {
      for (const hStr of Object.keys(STATE.windows)) {
        const oh = Number(hStr);
        if (oh === h) continue;
        const ometa = STATE.windows[oh];
        if (!ometa || !ometa.win || ometa.pid !== meta.pid) continue;
        try {
          const or = ometa.win.frame();
          if (or && rectAlmostEqual(baseRect, or, 12)) {
            siblingTabHashes.push(oh);
          }
        } catch (e) {}
      }
    }
  }

  if (STATE.pseudotiled.has(h)) {
    for (const sh of siblingTabHashes) {
      STATE.pseudotiled.delete(sh);
      if (STATE.windows[sh]) STATE.windows[sh].lastAppliedRect = null;
    }
    applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
    notifyToast(`Pseudotile OFF: ${getWindowShortName(h).slice(0, 18)}`, 1.1);
    return;
  }

  // Initialize preferred pseudotile size if none saved yet (or if it currently fills the tile)
  if (meta) {
    initTiledPseudotileSizeForHash(h, ctx.bounds);
    for (const sh of siblingTabHashes) {
      STATE.pseudotiled.add(sh);
      if (STATE.windows[sh]) {
        STATE.windows[sh].floatRect = { ...meta.floatRect! };
        STATE.windows[sh].lastAppliedRect = null;
      }
    }
  } else {
    STATE.pseudotiled.add(h);
  }

  applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
  notifyToast(`◰ Pseudotile ON: ${getWindowShortName(h).slice(0, 18)}`, 1.1);
}

/**
 * Cycles pseudotile across all clients in the active frame (`ALTMETA+P`):
 * `on` (all pseudotile ON) -> `off` (all pseudotile OFF / frame-tiled) -> `toggle` (flip/invert baseline).
 * Repeating a second cycle (`on -> off -> toggle`) restores the original client settings.
 */
export function hlwmCycleFramePseudotile(): void {
  const ctx = getActiveTreeContext();
  const resolved = resolveActiveActionFrame(ctx);
  const frame = resolved ? resolved.frame : null;
  if (!frame || frame.tabs.length === 0) {
    notifyToast('Frame is empty', 1.1);
    return;
  }
  if (!STATE.fakeNotionWM && resolved?.isFloating) {
    notifyToast('Window is floating (tile it first to pseudotile)', 1.3);
    return;
  }

  const isFloatingFrame = Boolean(frame.isFloating);

  if (!frame.pseudoCycle || frame.pseudoCycle.step === 'toggle') {
    const baseStates: Record<number, boolean> = {};
    for (const th of frame.tabs) {
      baseStates[th] = STATE.pseudotiled.has(th);
    }
    frame.pseudoCycle = { step: 'on', baseStates };
    for (const th of frame.tabs) {
      if (isFloatingFrame) {
        setFloatingClientPseudotile(th, true, frame);
      } else {
        initTiledPseudotileSizeForHash(th, ctx.bounds);
        STATE.pseudotiled.add(th);
        if (STATE.windows[th]) STATE.windows[th].lastAppliedRect = null;
      }
    }
    applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
    notifyToast(`${frame.id}: ◰ Pseudotile ALL ON (1/3: on→off→toggle)`, 1.2);
    return;
  }

  if (frame.pseudoCycle.step === 'on') {
    frame.pseudoCycle.step = 'off';
    for (const th of frame.tabs) {
      if (isFloatingFrame) {
        setFloatingClientPseudotile(th, false, frame);
      } else {
        STATE.pseudotiled.delete(th);
        if (STATE.windows[th]) STATE.windows[th].lastAppliedRect = null;
      }
    }
    applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
    notifyToast(`${frame.id}: Frame-tiled ALL OFF (2/3: on→off→toggle)`, 1.2);
    return;
  }

  frame.pseudoCycle.step = 'toggle';
  const baseStates = frame.pseudoCycle.baseStates || {};
  for (const th of frame.tabs) {
    const orig = baseStates[th] !== undefined ? baseStates[th] : isFloatingFrame;
    const nextEnable = !orig;
    if (isFloatingFrame) {
      setFloatingClientPseudotile(th, nextEnable, frame);
    } else if (nextEnable) {
      initTiledPseudotileSizeForHash(th, ctx.bounds);
      STATE.pseudotiled.add(th);
      if (STATE.windows[th]) STATE.windows[th].lastAppliedRect = null;
    } else {
      STATE.pseudotiled.delete(th);
      if (STATE.windows[th]) STATE.windows[th].lastAppliedRect = null;
    }
  }
  applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
  notifyToast(`${frame.id}: ◰ Pseudotile INVERTED (3/3: on→off→toggle)`, 1.2);
}

export function getFocusedPseudotiledWindow(): { hash: number; win: Window } | null {
  const win = getActiveContextWindow();
  if (!win) return null;
  const h = registerWindow(win);
  if (!h || !STATE.pseudotiled.has(h)) return null;
  return { hash: h, win };
}

export function hlwmResizePseudotileWindow(dir: CardinalDirection): boolean {
  const target = getFocusedPseudotiledWindow();
  if (!target) return false;
  const meta = STATE.windows[target.hash];
  if (!meta) return false;

  const ctx = getActiveTreeContext();
  const stepX = Math.max(28, Math.round(ctx.bounds.width * CONFIG.RESIZE_STEP));
  const stepY = Math.max(24, Math.round(ctx.bounds.height * CONFIG.RESIZE_STEP));
  const cur = meta.floatRect || {
    x: ctx.bounds.x,
    y: ctx.bounds.y,
    width: Math.round(ctx.bounds.width * 0.65),
    height: Math.round(ctx.bounds.height * 0.65),
  };

  const next = { ...cur };
  if (dir === 'right') next.width = Math.min(ctx.bounds.width, next.width + stepX);
  else if (dir === 'left') next.width = Math.max(160, next.width - stepX);
  else if (dir === 'down') next.height = Math.min(ctx.bounds.height, next.height + stepY);
  else next.height = Math.max(100, next.height - stepY);

  meta.floatRect = next;
  meta.lastAppliedRect = null;
  applyLayout(ctx.screen, { forceResize: true, focusActive: false });
  return true;
}

export function resetFocusedPseudotileWindow(): boolean {
  const target = getFocusedPseudotiledWindow();
  if (!target) return false;
  const meta = STATE.windows[target.hash];
  if (!meta) return false;

  const ctx = getActiveTreeContext();
  meta.floatRect = {
    x: Math.round(ctx.bounds.x + ctx.bounds.width * 0.175),
    y: Math.round(ctx.bounds.y + ctx.bounds.height * 0.175),
    width: Math.round(ctx.bounds.width * 0.65),
    height: Math.round(ctx.bounds.height * 0.65),
  };
  meta.lastAppliedRect = null;
  applyLayout(ctx.screen, { forceResize: true, focusActive: false });
  return true;
}

/**
 * herbstluftwm LIFO Minimize (`ALTMETA + M`):
 * Hides the focused window, pushes it onto the workspace's minimized stack, and
 * removes it from the active tile layout so remaining windows reclaim its space.
 */
export function hlwmMinimizeFocusedWindow(): void {
  const ctx = getActiveTreeContext();
  const win = getActiveContextWindow();
  if (!win) return;
  const h = registerWindow(win);
  if (!h) return;

  const wasFloating = STATE.floating.has(h);
  const loc = findWindowLocation(h);
  const screenId = ctx.screenState.screenId;
  const isScratchpad =
    loc && loc.type === 'scratchpad'
      ? true
      : loc && loc.type === 'floating_frame'
      ? loc.isScratchpad
      : loc && loc.type === 'workspace'
      ? false
      : ctx.isScratchpad;
  const wsIndex =
    loc && loc.type === 'workspace'
      ? loc.workspace.index
      : loc && loc.type === 'floating_frame' && loc.workspace
      ? loc.workspace.index
      : ctx.workspace
      ? ctx.workspace.index
      : ctx.screenState.activeWsIndex;
  const frameId =
    loc && loc.type !== 'floating' ? loc.frame.id : ctx.activeFrameId;

  // Snapshot live floatRect before parking if floating or in a floating workspace
  const meta = STATE.windows[h];
  if (
    meta &&
    (wasFloating ||
      (ctx.isScratchpad && ctx.screenState.scratchpad.floating) ||
      (ctx.workspace && ctx.workspace.floating))
  ) {
    try {
      const live = win.frame();
      if (live && live.width >= 100 && live.height >= 60) {
        meta.floatRect = { ...live };
      }
    } catch (e) {}
  }

  detachWindowEverywhere(h);
  STATE.minimized = STATE.minimized.filter((m) => m.hash !== h);
  STATE.minimized.push({
    hash: h,
    screenId,
    isScratchpad,
    wsIndex,
    frameId,
    wasFloating,
    minimizedAt: nowMs(),
  });

  parkWindow(h, ctx.screen);
  applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
  notifyToast(`⊟ Minimized: ${getWindowShortName(h).slice(0, 20)}`, 1.1);
}

/**
 * Restores a specific minimized window by hash back into its original frame/floating state.
 */
export function unminimizeWindowByHash(h: number): boolean {
  const idx = STATE.minimized.findIndex((m) => m.hash === h);
  if (idx === -1) return false;
  const entry = STATE.minimized.splice(idx, 1)[0];
  const meta = STATE.windows[h];
  if (!meta || !meta.win) return false;

  const targetScr =
    Screen.all().find((s) => s.identifier() === entry.screenId) || currentScreen();
  const ss = getScreenState(targetScr);
  if (!targetScr || !ss) return false;

  unparkWindow(h);
  if (entry.wasFloating) {
    const targetContainer = entry.isScratchpad
      ? ss.scratchpad
      : ss.workspaces[entry.wsIndex] || ss.workspaces[ss.activeWsIndex];
    if (STATE.fakeNotionWM && targetContainer) {
      const floatFrames = ensureContainerFloatingFrames(targetContainer);
      let ff = floatFrames.find((f) => f.id === entry.frameId) || null;
      if (!ff) {
        const svf = targetScr.flippedVisibleFrame();
        const fallbackRect: Rectangle = meta.floatRect || {
          x: Math.round(svf.x + svf.width * 0.18),
          y: Math.round(svf.y + svf.height * 0.15),
          width: Math.round(svf.width * 0.64),
          height: Math.round(svf.height * 0.68),
        };
        ff = createFloatingFrameNode(fallbackRect);
        floatFrames.push(ff);
      }
      attachWindowToFrame(meta.win, ff);
    } else {
      STATE.floating.add(h);
      meta.lastPlacement = {
        screenId: ss.screenId,
        isScratchpad: entry.isScratchpad,
        wsIndex: entry.wsIndex,
        frameId: entry.frameId,
      };
      meta.lastAppliedRect = null;
    }
  } else {
    let targetFrame: FrameNode | null = null;
    if (entry.isScratchpad) {
      ss.scratchpad.visible = true;
      ss.scratchpad.focused = true;
      targetFrame =
        findFrameById(ss.scratchpad.root, entry.frameId) ||
        findFrameById(ss.scratchpad.root, ss.scratchpad.activeFrameId) ||
        getLeafFrames(ss.scratchpad.root)[0] ||
        null;
      if (targetFrame) ss.scratchpad.activeFrameId = targetFrame.id;
    } else {
      const ws = ss.workspaces[entry.wsIndex] || ss.workspaces[ss.activeWsIndex];
      if (ws) {
        const vm = ss.virtualMonitors.find((v) => v.visible && v.wsIndex === ws.index);
        if (vm) {
          ss.activeVirtualMonitorId = vm.id;
          ss.lastVirtualMonitorId = vm.id;
        } else {
          ss.activeWsIndex = ws.index;
          ss.activeVirtualMonitorId = null;
        }
        ss.scratchpad.focused = false;
        targetFrame =
          findFrameById(ws.root, entry.frameId) ||
          findFrameById(ws.root, ws.activeFrameId) ||
          getLeafFrames(ws.root)[0] ||
          null;
        if (targetFrame) ws.activeFrameId = targetFrame.id;
      }
    }
    if (targetFrame) {
      if (STATE.fakeNotionWM && entry.isScratchpad && ss.scratchpad.floating) {
        attachWindowToTargetContainer(
          meta.win,
          ss.scratchpad,
          boxToRect(targetScr.flippedVisibleFrame(), ss.scratchpad.box),
          { targetTiledFrame: targetFrame }
        );
      } else if (STATE.fakeNotionWM && !entry.isScratchpad && ss.workspaces[entry.wsIndex]?.floating) {
        const ws = ss.workspaces[entry.wsIndex];
        attachWindowToTargetContainer(
          meta.win,
          ws,
          getEffectivePhysicalBounds(ss, targetScr.flippedVisibleFrame(), targetScr),
          { targetTiledFrame: targetFrame }
        );
      } else {
        attachWindowToFrame(meta.win, targetFrame);
      }
    }
  }

  applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  return true;
}

/**
 * herbstluftwm LIFO Unminimize (`CTRL + META + M`):
 * Pops the most recently minimized window on the current workspace/Scratchpad
 * back into its original frame and re-tiles.
 */
export function hlwmUnminimizeLastWindow(): void {
  const ctx = getActiveTreeContext();
  const sid = ctx.screenState.screenId;
  const curWsIdx = ctx.workspace ? ctx.workspace.index : ctx.screenState.activeWsIndex;

  // Search LIFO (from most recent to oldest) on the current workspace / Scratchpad
  for (let i = STATE.minimized.length - 1; i >= 0; i--) {
    const entry = STATE.minimized[i];
    if (entry.screenId !== sid) continue;
    if (ctx.isScratchpad ? !entry.isScratchpad : entry.isScratchpad || entry.wsIndex !== curWsIdx) {
      continue;
    }
    const meta = STATE.windows[entry.hash];
    if (!meta || !meta.win) {
      STATE.minimized.splice(i, 1);
      continue;
    }
    if (unminimizeWindowByHash(entry.hash)) {
      notifyToast(`⊞ Restored: ${getWindowShortName(entry.hash).slice(0, 20)}`, 1.1);
      return;
    }
  }

  notifyToast('No minimized windows in current workspace', 1.3);
}

/**
 * Tmux-style Workspace / Scratchpad Zoom (`META + F` in herbstluftwm mode):
 * Non-destructively zooms the active window to fill the entire workspace/monitor
 * (parking sibling tiles/tabs behind it), and toggles back to the exact original
 * split tree with zero macOS Space animation.
 */
export function hlwmToggleWorkspaceZoom(): void {
  const ctx = getActiveTreeContext();
  const focused = Window.focused();
  const focusedHash = focused ? registerWindow(focused) : null;
  if (focusedHash && STATE.floating.has(focusedHash)) {
    notifyToast('Window is floating (unfloat with Ctrl+META+F to zoom)', 1.4);
    return;
  }

  const targetContainer = ctx.isScratchpad ? ctx.screenState.scratchpad : ctx.workspace;
  if (!targetContainer) return;

  const containerLabel = ctx.isScratchpad ? 'Scratchpad' : ctx.workspace!.name;

  if (targetContainer.zoomed) {
    targetContainer.zoomed = false;
    for (const f of getLeafFrames(ctx.root)) {
      for (const h of f.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }
    applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`⤢ Zoom OFF: ${containerLabel}`, 1.1);
    return;
  }

  // Verify there is an active window to zoom
  const activeFrame = findFrameById(ctx.root, ctx.activeFrameId);
  if (activeFrame) normalizeFrameTabsAndScroll(activeFrame);
  let activeHash: number | null =
    activeFrame && activeFrame.tabs.length > 0 ? activeFrame.tabs[activeFrame.activeTab] : null;
  if (!activeHash && !ctx.isScratchpad && ctx.workspace?.floating) {
    const allWsHashes = getLeafFrames(ctx.root).reduce<number[]>((acc, f) => acc.concat(f.tabs), []);
    activeHash =
      STATE.focusHistory.find((h) => allWsHashes.includes(h) && Boolean(STATE.windows[h]?.win)) ||
      allWsHashes[0] ||
      null;
  }
  if (!activeHash || !STATE.windows[activeHash]?.win) {
    notifyToast('No active window to zoom', 1.1);
    return;
  }

  // If zooming in a floating workspace or floating Scratchpad, snapshot live floatRect before zooming
  if (
    (!ctx.isScratchpad && ctx.workspace?.floating) ||
    (ctx.isScratchpad && ctx.screenState.scratchpad.floating)
  ) {
    const meta = STATE.windows[activeHash];
    if (meta && meta.win && !STATE.parked.has(activeHash)) {
      try {
        const live = meta.win.frame();
        if (live && live.width >= 100 && live.height >= 60) {
          meta.floatRect = { ...live };
        }
      } catch (e) {}
    }
  }

  targetContainer.zoomed = true;
  if (STATE.windows[activeHash]) STATE.windows[activeHash].lastAppliedRect = null;
  applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`⤢ Zoom ON: ${getWindowShortName(activeHash).slice(0, 22)}`, 1.1);
}

/**
 * herbstluftwm `close_or_remove`: closes the focused window, or removes the active frame if empty.
 */
export function hlwmCloseOrRemove(): void {
  const focusedFloat = getFocusedFloatingWindow();
  if (focusedFloat) {
    try {
      focusedFloat.win.close();
    } catch (e) {}
    return;
  }

  const ctx = getActiveTreeContext();
  const frame = findFrameById(ctx.root, ctx.activeFrameId);
  if (frame) {
    frame.tabs = frame.tabs.filter((h) => Boolean(STATE.windows[h] && STATE.windows[h].win));
  }
  if (!frame || frame.tabs.length === 0) {
    destroyActiveFrame();
    return;
  }
  const w = getActiveContextWindow();
  if (w) {
    try {
      w.close();
    } catch (e) {}
  }
}

/**
 * herbstluftwm `close_and_remove`: closes the focused window and removes its frame if it was the last window.
 */
export function hlwmCloseAndRemove(): void {
  const focusedFloat = getFocusedFloatingWindow();
  if (focusedFloat) {
    try {
      focusedFloat.win.close();
    } catch (e) {}
    return;
  }

  const ctx = getActiveTreeContext();
  const frame = findFrameById(ctx.root, ctx.activeFrameId);
  if (frame) {
    frame.tabs = frame.tabs.filter((h) => Boolean(STATE.windows[h] && STATE.windows[h].win));
  }
  if (!frame || frame.tabs.length === 0) {
    destroyActiveFrame();
    return;
  }

  const wasLastInFrame = frame.tabs.length === 1;
  const hasParent = Boolean(findParentOfNode(ctx.root, frame.id, null));
  const w = getActiveContextWindow();
  const h = w ? registerWindow(w) : null;
  if (w) {
    try {
      w.close();
    } catch (e) {}
  }
  if (wasLastInFrame && hasParent) {
    if (h) detachWindowEverywhere(h);
    destroyActiveFrame();
  }
}

/**
 * herbstluftwm `rotate`: rotates the active workspace (or Scratchpad) split tree 90° clockwise.
 * - Vertical split (Left | Right) -> Horizontal split (Top / Bottom), keeping (first, second)
 * - Horizontal split (Top / Bottom) -> Vertical split (Left | Right), swapping (second, first) & 1 - ratio
 */
function rotateLayoutTreeClockwise(node: LayoutNode): void {
  if (node.type !== 'split') return;
  rotateLayoutTreeClockwise(node.first);
  rotateLayoutTreeClockwise(node.second);
  if (node.dir === 'v') {
    node.dir = 'h';
  } else {
    node.dir = 'v';
    const tmp = node.first;
    node.first = node.second;
    node.second = tmp;
    node.ratio = Math.min(0.9, Math.max(0.1, Number((1 - (node.ratio || 0.5)).toFixed(4))));
  }
}

export function hlwmRotateTree(): void {
  const ctx = getActiveTreeContext();
  if (ctx.root.type !== 'split') {
    notifyToast('Nothing to rotate (single frame)', 1.1);
    return;
  }
  rotateLayoutTreeClockwise(ctx.root);
  for (const f of getLeafFrames(ctx.root)) {
    for (const h of f.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
  }
  applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast('↻ Rotated split tree 90° CW', 1.0);
}

/**
 * herbstluftwm `floating_focused toggle`: switches focus between the floating layer
 * (STATE.floating windows in the current workspace) and the tiled layer.
 */
export function hlwmToggleFloatingFocused(): void {
  const ctx = getActiveTreeContext();
  const targetScreenId = ctx.screenState.screenId;
  const targetWsIndex = ctx.workspace ? ctx.workspace.index : ctx.screenState.activeWsIndex;

  const floatingHashes: number[] = [];
  for (const h of STATE.floating) {
    const meta = STATE.windows[h];
    if (!meta || !meta.win || STATE.parked.has(h)) continue;
    const lp = meta.lastPlacement;
    if (lp) {
      if (lp.screenId && lp.screenId !== targetScreenId) continue;
      if (ctx.isScratchpad ? !lp.isScratchpad : lp.isScratchpad || lp.wsIndex !== targetWsIndex) {
        continue;
      }
    }
    floatingHashes.push(h);
  }

  let focusedHash: number | null = null;
  try {
    const fw = Window.focused();
    if (fw) focusedHash = registerWindow(fw);
  } catch (e) {}

  const isCurrentlyFloating = focusedHash !== null && floatingHashes.includes(focusedHash);

  if (isCurrentlyFloating) {
    // Jump from floating layer -> active tiled frame
    ctx.activeFloatingFrameId = null;
    const activeFrame =
      findFrameById(ctx.root, ctx.activeFrameId) ||
      getLeafFrames(ctx.root).find((f) => f.tabs.length > 0) ||
      null;
    if (!activeFrame || activeFrame.tabs.length === 0) {
      notifyToast('No tiled windows in current workspace', 1.2);
      return;
    }
    normalizeFrameTabsAndScroll(activeFrame);
    const targetHash = activeFrame.tabs[activeFrame.activeTab];
    const targetMeta = STATE.windows[targetHash];
    if (!targetMeta || !targetMeta.win) return;
    ctx.activeFrameId = activeFrame.id;
    recordWindowFocus(targetHash);
    cancelPendingFocusAssert();
    setEventGuard(220);
    focusWindowReliably(targetMeta.win);
    if (STATE.fakeNotionWM && STATE.desktopBg) {
      applyLayout(ctx.screen, { forceResize: false, raiseActive: false, focusActive: false });
    } else {
      renderPersistentHUD(ctx.screen);
      renderFrameTabBars(ctx.screen);
    }
    notifyToast(`Tiled layer: ${getWindowShortName(targetHash).slice(0, 20)}`, 1.0);
  } else {
    // Jump from tiled layer -> most recently focused floating window in this workspace
    if (floatingHashes.length === 0) {
      notifyToast('No floating windows in current workspace', 1.2);
      return;
    }
    const targetHash =
      STATE.focusHistory.find((h) => floatingHashes.includes(h)) || floatingHashes[0];
    const targetMeta = STATE.windows[targetHash];
    if (!targetMeta || !targetMeta.win) return;
    const targetLoc = findWindowLocation(targetHash);
    if (targetLoc && targetLoc.type === 'floating_frame') {
      ctx.activeFloatingFrameId = targetLoc.frame.id;
    }
    recordWindowFocus(targetHash);
    cancelPendingFocusAssert();
    setEventGuard(220);
    focusWindowReliably(targetMeta.win);
    if (STATE.fakeNotionWM && STATE.desktopBg) {
      applyLayout(ctx.screen, { forceResize: false, raiseActive: false, focusActive: false });
    } else {
      renderPersistentHUD(ctx.screen);
      renderFrameTabBars(ctx.screen);
    }
    notifyToast(`Floating layer: ${getWindowShortName(targetHash).slice(0, 20)}`, 1.0);
  }
}

/**
 * FIFO Unminimize (`jumpto longest-minimized`):
 * Restores the OLDEST minimized window on the current workspace/Scratchpad.
 */
export function hlwmUnminimizeFifo(): void {
  const ctx = getActiveTreeContext();
  const sid = ctx.screenState.screenId;
  const curWsIdx = ctx.workspace ? ctx.workspace.index : ctx.screenState.activeWsIndex;

  for (let i = 0; i < STATE.minimized.length; i++) {
    const entry = STATE.minimized[i];
    if (entry.screenId !== sid) continue;
    if (ctx.isScratchpad ? !entry.isScratchpad : entry.isScratchpad || entry.wsIndex !== curWsIdx) {
      continue;
    }
    const meta = STATE.windows[entry.hash];
    if (!meta || !meta.win) {
      STATE.minimized.splice(i, 1);
      i--;
      continue;
    }
    if (unminimizeWindowByHash(entry.hash)) {
      notifyToast(`⊞ Restored (FIFO): ${getWindowShortName(entry.hash).slice(0, 20)}`, 1.1);
      return;
    }
  }

  notifyToast('No minimized windows in current workspace', 1.3);
}

/**
 * Escalate Close -> Force-Kill on 3rd press (`closeorkill.sh`):
 * Presses 1-2 within 3s send polite close(); press 3 force-terminates the app.
 */
let lastCloseAttempt: { hash: number; count: number; at: number } | null = null;

export function hlwmCloseOrKill(): void {
  const w = getActiveContextWindow();
  if (!w) return;
  const h = registerWindow(w);
  const now = nowMs();

  if (h && lastCloseAttempt && lastCloseAttempt.hash === h && now - lastCloseAttempt.at < 3000) {
    lastCloseAttempt.count += 1;
    lastCloseAttempt.at = now;
  } else {
    lastCloseAttempt = { hash: h || 0, count: 1, at: now };
  }

  if (lastCloseAttempt.count >= 3) {
    lastCloseAttempt = null;
    try {
      const app = w.app();
      if (app) {
        const name = app.name() || 'App';
        app.terminate({ force: true });
        notifyToast(`☠ Force-killed ${name}`, 1.4);
        return;
      }
    } catch (e) {}
  }

  try {
    w.close();
  } catch (e) {}
  if (lastCloseAttempt && lastCloseAttempt.count === 2) {
    notifyToast('Press again to force-kill app', 1.2);
  }
}

/**
 * Focus / Zen Mode toggle: hides HUD, tab bars, and sets gap=0; restores prior values on 2nd press.
 */
let savedZenState: { hudVisible: boolean; showFrameTabBars: boolean; titleWhen: TitleWhen; gap: number } | null = null;

export function hlwmToggleZenMode(): void {
  const scr = currentScreen();
  if (savedZenState) {
    STATE.hudVisible = savedZenState.hudVisible;
    CONFIG.SHOW_FRAME_TAB_BARS = savedZenState.showFrameTabBars;
    STATE.titleWhen = savedZenState.titleWhen;
    CONFIG.GAP = savedZenState.gap;
    savedZenState = null;
    if (scr) {
      applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
      renderPersistentHUD(scr);
      renderFrameTabBars(scr);
    }
    notifyToast('Zen Mode OFF (HUD, tab bars & gaps restored)', 1.2);
  } else {
    savedZenState = {
      hudVisible: STATE.hudVisible,
      showFrameTabBars: CONFIG.SHOW_FRAME_TAB_BARS,
      titleWhen: STATE.titleWhen,
      gap: CONFIG.GAP,
    };
    STATE.hudVisible = false;
    CONFIG.SHOW_FRAME_TAB_BARS = false;
    STATE.titleWhen = 'never';
    CONFIG.GAP = 0;
    if (scr) {
      applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
      renderPersistentHUD(scr);
      renderFrameTabBars(scr);
    }
    notifyToast('Zen Mode ON (distraction-free)', 1.2);
  }
}

/**
 * Grid Exposé (`maximize.sh grid`): temporarily collapses the active workspace into a single
 * `grid` frame showing all windows side-by-side; toggles back to the exact saved split tree
 * while keeping whichever window you focused active.
 */
interface ExposeSnapshot {
  root: LayoutNode;
  activeFrameId: string;
  floating: boolean;
  zoomed: boolean;
}
const exposeSnapshots = new Map<string, ExposeSnapshot>();

export function hlwmToggleExpose(): void {
  const ctx = getActiveTreeContext();
  if (ctx.isScratchpad || !ctx.workspace) {
    notifyToast('Exposé works on workspaces', 1.2);
    return;
  }
  const ws = ctx.workspace;
  const key = `${ctx.screenState.screenId}:${ws.index}`;
  const existing = exposeSnapshots.get(key);

  if (existing) {
    // Capture currently focused window before restoring original split tree
    let chosenHash: number | null = null;
    try {
      const fw = Window.focused();
      if (fw) chosenHash = registerWindow(fw);
    } catch (e) {}

    exposeSnapshots.delete(key);
    ws.root = existing.root;
    ws.activeFrameId = existing.activeFrameId;
    ws.floating = existing.floating;
    ws.zoomed = existing.zoomed;

    // Ensure any windows still open are present and focus the chosen window's frame/tab
    const leaves = getLeafFrames(ws.root);
    for (const f of leaves) {
      f.tabs = f.tabs.filter((h) => Boolean(STATE.windows[h] && STATE.windows[h].win));
      for (const h of f.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
      if (chosenHash !== null) {
        const idx = f.tabs.indexOf(chosenHash);
        if (idx >= 0) {
          ws.activeFrameId = f.id;
          f.activeTab = idx;
          normalizeFrameTabsAndScroll(f);
        }
      }
    }

    applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Exposé OFF: ${ws.name}`, 1.1);
    return;
  }

  const allHashes: number[] = [];
  for (const f of getLeafFrames(ws.root)) {
    for (const h of f.tabs) {
      if (STATE.windows[h]?.win && !allHashes.includes(h)) allHashes.push(h);
    }
  }
  if (allHashes.length <= 1) {
    notifyToast('Need 2+ windows in workspace for Exposé', 1.2);
    return;
  }

  let focusedHash: number | null = null;
  try {
    const fw = Window.focused();
    if (fw) focusedHash = registerWindow(fw);
  } catch (e) {}

  exposeSnapshots.set(key, {
    root: ws.root,
    activeFrameId: ws.activeFrameId,
    floating: Boolean(ws.floating),
    zoomed: Boolean(ws.zoomed),
  });

  const gridFrame = createFrameNode('F');
  gridFrame.layout = 'grid';
  gridFrame.tabs = allHashes;
  if (focusedHash !== null) {
    const idx = allHashes.indexOf(focusedHash);
    if (idx >= 0) gridFrame.activeTab = idx;
  }
  normalizeFrameTabsAndScroll(gridFrame);

  ws.root = gridFrame;
  ws.activeFrameId = gridFrame.id;
  ws.floating = false;
  ws.zoomed = false;
  for (const h of allHashes) {
    if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
  }

  applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`Exposé ON: ${allHashes.length} windows in grid`, 1.2);
}

/**
 * herbstluftwm `mirror <horizontal|vertical|both>`:
 * Flips the active workspace (or Scratchpad) split tree horizontally (left<->right),
 * vertically (top<->bottom), or both (180°).
 */
function mirrorLayoutTree(node: LayoutNode, flipH: boolean, flipV: boolean): void {
  if (node.type !== 'split') return;
  mirrorLayoutTree(node.first, flipH, flipV);
  mirrorLayoutTree(node.second, flipH, flipV);
  // In our tree: dir === 'v' is Left | Right (horizontal flip swaps left<->right);
  //              dir === 'h' is Top / Bottom (vertical flip swaps top<->bottom).
  if ((flipH && node.dir === 'v') || (flipV && node.dir === 'h')) {
    const tmp = node.first;
    node.first = node.second;
    node.second = tmp;
    node.ratio = Math.min(0.9, Math.max(0.1, Number((1 - (node.ratio || 0.5)).toFixed(4))));
  }
}

export function hlwmMirrorTree(axis: 'h' | 'v' | 'both'): void {
  const ctx = getActiveTreeContext();
  if (ctx.root.type !== 'split') {
    notifyToast('Nothing to mirror (single frame)', 1.1);
    return;
  }
  mirrorLayoutTree(ctx.root, axis === 'h' || axis === 'both', axis === 'v' || axis === 'both');
  for (const f of getLeafFrames(ctx.root)) {
    for (const h of f.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
  }
  applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  const label = axis === 'h' ? 'horizontal' : axis === 'v' ? 'vertical' : 'both';
  notifyToast(`⇄ Mirrored split tree (${label})`, 1.0);
}

/**
 * herbstluftwm `set_layout <vertical|horizontal|max|grid>`:
 * Sets the active frame's layout algorithm directly without cycling.
 */
export function hlwmSetLayout(algo: FrameLayoutAlgorithm): void {
  const ctx = getActiveTreeContext();
  const frame = findFrameById(ctx.root, ctx.activeFrameId);
  if (!frame) return;
  frame.layout = algo;
  for (const h of frame.tabs) {
    if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
  }
  applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`Frame ${frame.id} layout: ${algo}`, 1.0);
}

/**
 * 4-way split (`left|right|top|bottom`) + immediately focus & arm the newly created empty frame.
 */
export function hlwmSplitAndFocus(dir: 'left' | 'right' | 'top' | 'bottom'): void {
  const ctx = getActiveTreeContext();
  clearContextZoom(ctx);
  const target = findFrameById(ctx.root, ctx.activeFrameId);
  if (!target) return;

  const currentWin = Window.focused() || getActiveContextWindow();
  const originWinHash = currentWin ? registerWindow(currentWin) : null;

  const existingFrame = createFrameNode(ctx.isScratchpad ? 'SP' : 'F');
  const newFrame = createFrameNode(ctx.isScratchpad ? 'SP' : 'F');
  existingFrame.tabs = target.tabs.slice();
  existingFrame.activeTab = target.activeTab;
  existingFrame.tabScrollOffset = target.tabScrollOffset || 0;
  existingFrame.layout = target.layout;
  newFrame.layout = target.layout;
  for (const h of existingFrame.tabs) {
    if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
  }

  const splitDir: 'h' | 'v' = dir === 'left' || dir === 'right' ? 'v' : 'h';
  const newFirst = dir === 'left' || dir === 'top';
  const splitNode: SplitNode = {
    id: nextNodeId('S'),
    type: 'split',
    dir: splitDir,
    ratio: 0.5,
    first: newFirst ? newFrame : existingFrame,
    second: newFirst ? existingFrame : newFrame,
  };

  const parent = findParentOfNode(ctx.root, target.id, null);
  if (!parent) {
    ctx.root = splitNode;
  } else if (parent.first.id === target.id) {
    parent.first = splitNode;
  } else {
    parent.second = splitNode;
  }

  ctx.activeFrameId = newFrame.id;
  STATE.armedEmptyFrame = {
    frameId: newFrame.id,
    originWinHash,
    timestamp: nowMs(),
  };
  applyLayout(ctx.screen, { forceResize: true, raiseActive: false, focusActive: false });
  notifyToast(`Split ${dir} → focused empty ${newFrame.id}`, 1.1);
}

function findEdgeFrame(
  root: LayoutNode,
  bounds: Rectangle,
  dir: CardinalDirection
): FrameNode | null {
  const frames = getLeafFrames(root);
  if (frames.length === 0) return null;
  const rects = computeFrameRects(root, bounds, CONFIG.GAP);
  let best: FrameNode | null = null;
  let bestScore = -Infinity;
  for (const f of frames) {
    const r = rects[f.id];
    if (!r) continue;
    let score = 0;
    if (dir === 'left') score = -r.x;
    else if (dir === 'right') score = r.x + r.width;
    else if (dir === 'up') score = -r.y;
    else score = r.y + r.height;
    if (score > bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

/**
 * herbstluftwm `focus_edge <left|down|up|right>`:
 * Jumps focus directly to the outermost frame on the specified edge of the workspace.
 */
export function hlwmFocusEdge(dir: CardinalDirection): void {
  const ctx = getActiveTreeContext();
  const edgeFrame = findEdgeFrame(ctx.root, ctx.bounds, dir);
  if (!edgeFrame) return;

  const currentWin = Window.focused() || getActiveContextWindow();
  const originWinHash = currentWin ? registerWindow(currentWin) : null;
  if (originWinHash) recordWindowFocus(originWinHash);

  ctx.activeFrameId = edgeFrame.id;
  normalizeFrameTabsAndScroll(edgeFrame);
  if (edgeFrame.tabs.length === 0) {
    STATE.armedEmptyFrame = {
      frameId: edgeFrame.id,
      originWinHash,
      timestamp: nowMs(),
    };
    applyLayout(ctx.screen, { forceResize: false, raiseActive: false, focusActive: false });
  } else {
    STATE.armedEmptyFrame = null;
    const h = edgeFrame.tabs[edgeFrame.activeTab];
    if (h) recordWindowFocus(h);
    applyLayout(ctx.screen, { forceResize: false, raiseActive: true, focusActive: true });
  }
}

/**
 * herbstluftwm `shift_edge <left|down|up|right>`:
 * Moves the focused window to the outermost frame on the specified edge (or snaps floating window).
 */
export function hlwmShiftEdge(dir: CardinalDirection): void {
  if (getFocusedFloatingWindow()) {
    hlwmShiftFloatingWindow(dir);
    return;
  }
  const ctx = getActiveTreeContext();
  const srcFrame = findFrameById(ctx.root, ctx.activeFrameId);
  const dstFrame = findEdgeFrame(ctx.root, ctx.bounds, dir);
  if (!srcFrame || !dstFrame || srcFrame.tabs.length === 0) return;

  normalizeFrameTabsAndScroll(srcFrame);
  const winHash = srcFrame.tabs[srcFrame.activeTab];
  if (!winHash || !STATE.windows[winHash]?.win) return;
  if (srcFrame.id === dstFrame.id) return;

  srcFrame.tabs.splice(srcFrame.activeTab, 1);
  normalizeFrameTabsAndScroll(srcFrame);
  if (!dstFrame.tabs.includes(winHash)) {
    dstFrame.tabs.push(winHash);
  }
  dstFrame.activeTab = dstFrame.tabs.indexOf(winHash);
  normalizeFrameTabsAndScroll(dstFrame);
  ctx.activeFrameId = dstFrame.id;
  STATE.windows[winHash].lastAppliedRect = null;
  STATE.armedEmptyFrame = null;
  applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
}

/**
 * Moves the focused window to an adjacent workspace (`next`/`prev`, skipping VM-visible workspaces)
 * or directly to workspace `wsIndex` (0-based), and immediately follows it.
 */
export function hlwmMoveWindowToWorkspaceAndFollow(target: 'next' | 'prev' | number): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  let targetWsIdx: number;
  if (typeof target === 'number') {
    if (target < 0 || target >= ss.workspaces.length) return;
    targetWsIdx = target;
  } else {
    const step = target === 'next' ? 1 : -1;
    const vmVisibleWs = new Set<number>(
      ss.virtualMonitors
        .filter((v) => v.pinned || isVirtualMonitorActiveForCurrentWs(v, ss))
        .map((v) => v.wsIndex)
    );
    const total = ss.workspaces.length;
    let candidate = ss.activeWsIndex;
    for (let tries = 0; tries < total; tries++) {
      candidate = (candidate + step + total) % total;
      if (candidate !== ss.activeWsIndex && !vmVisibleWs.has(candidate)) break;
    }
    targetWsIdx = candidate;
  }

  hlwmMoveFocusedWindowToWorkspace(targetWsIdx);
  switchToWorkspace(targetWsIdx);
}

/**
 * herbstluftwm `merge_tag <srcIdx> [dstIdx]`:
 * Moves all windows (tiled & client-floating) from workspace `srcIdx` (0-based) into `dstIdx`
 * (defaults to the active workspace).
 */
export function hlwmMergeWorkspace(srcIdx: number, dstIdx?: number): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;
  const targetDstIdx = dstIdx !== undefined ? dstIdx : ss.activeWsIndex;
  if (
    srcIdx < 0 ||
    srcIdx >= ss.workspaces.length ||
    targetDstIdx < 0 ||
    targetDstIdx >= ss.workspaces.length
  ) {
    notifyToast('Invalid workspace index for merge_tag', 1.4);
    return;
  }
  if (srcIdx === targetDstIdx) {
    notifyToast('Source and destination workspaces are the same', 1.3);
    return;
  }

  const srcWs = ss.workspaces[srcIdx];
  const dstWs = ss.workspaces[targetDstIdx];
  const dstFrame = findFrameById(dstWs.root, dstWs.activeFrameId) || getLeafFrames(dstWs.root)[0];
  if (!dstFrame) return;

  let moved = 0;
  for (const f of getLeafFrames(srcWs.root)) {
    const tabsCopy = f.tabs.slice();
    for (const h of tabsCopy) {
      if (!STATE.windows[h]?.win) continue;
      if (!dstFrame.tabs.includes(h)) dstFrame.tabs.push(h);
      STATE.windows[h].lastAppliedRect = null;
      moved++;
    }
    f.tabs = [];
    f.activeTab = 0;
    f.tabScrollOffset = 0;
  }

  for (const h of STATE.floating) {
    const meta = STATE.windows[h];
    if (
      meta &&
      meta.lastPlacement &&
      !meta.lastPlacement.isScratchpad &&
      meta.lastPlacement.wsIndex === srcWs.index
    ) {
      meta.lastPlacement.wsIndex = dstWs.index;
      moved++;
    }
  }

  normalizeFrameTabsAndScroll(dstFrame);
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`Merged ${moved} window${moved === 1 ? '' : 's'}: ${srcWs.name} → ${dstWs.name}`, 1.5);
}

/**
 * Cycles the workspace root split ratio through 50/50 -> 67/33 -> 33/67, or sets an explicit percentage.
 */
export function hlwmSetRootRatio(mode: 'cycle' | number): void {
  const ctx = getActiveTreeContext();
  if (ctx.root.type !== 'split') {
    notifyToast('Root is a single frame (split first)', 1.2);
    return;
  }

  let nextRatio: number;
  if (mode === 'cycle') {
    const cur = ctx.root.ratio || 0.5;
    if (cur < 0.58 && cur > 0.42) nextRatio = 0.67;
    else if (cur >= 0.58) nextRatio = 0.33;
    else nextRatio = 0.5;
  } else {
    nextRatio = Math.min(0.9, Math.max(0.1, mode / 100));
  }

  ctx.root.ratio = nextRatio;
  for (const f of getLeafFrames(ctx.root)) {
    for (const h of f.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
  }
  applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
  const pct = Math.round(nextRatio * 100);
  notifyToast(`Root split ratio: ${pct}/${100 - pct}`, 1.1);
}

/**
 * Applies a named split layout preset (`full|half|third|middle|3col`) onto the active workspace,
 * preserving all windows currently in the workspace.
 */
export function hlwmApplyLayoutPreset(preset: 'full' | 'half' | 'third' | 'middle' | '3col'): void {
  const ctx = getActiveTreeContext();
  if (ctx.isScratchpad || !ctx.workspace) return;
  const ws = ctx.workspace;

  const allHashes: number[] = [];
  for (const f of getLeafFrames(ws.root)) {
    for (const h of f.tabs) {
      if (STATE.windows[h]?.win && !allHashes.includes(h)) allHashes.push(h);
    }
  }

  const makeFrame = (): FrameNode => {
    const f = createFrameNode('F');
    f.layout = STATE.fakeNotionWM ? 'max' : 'vertical';
    return f;
  };

  let newRoot: LayoutNode;
  let focusFrame: FrameNode;

  if (preset === 'full') {
    const f1 = makeFrame();
    newRoot = f1;
    focusFrame = f1;
  } else if (preset === 'half' || preset === 'third') {
    const f1 = makeFrame();
    const f2 = makeFrame();
    newRoot = {
      id: nextNodeId('S'),
      type: 'split',
      dir: 'v',
      ratio: preset === 'half' ? 0.5 : 0.25,
      first: f1,
      second: f2,
    };
    focusFrame = f1;
  } else {
    // 'middle' (20/60/20) or '3col' (33/34/33)
    const fLeft = makeFrame();
    const fCenter = makeFrame();
    const fRight = makeFrame();
    const leftRatio = preset === 'middle' ? 0.2 : 0.33;
    const innerRatio = preset === 'middle' ? 0.75 : 0.5; // 60/80 = 0.75 -> 20/60/20
    newRoot = {
      id: nextNodeId('S'),
      type: 'split',
      dir: 'v',
      ratio: leftRatio,
      first: fLeft,
      second: {
        id: nextNodeId('S'),
        type: 'split',
        dir: 'v',
        ratio: innerRatio,
        first: fCenter,
        second: fRight,
      },
    };
    focusFrame = preset === 'middle' ? fCenter : fLeft;
  }

  const leaves = getLeafFrames(newRoot);
  allHashes.forEach((h, i) => {
    const dst = leaves[i % leaves.length];
    dst.tabs.push(h);
    if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
  });
  for (const f of leaves) normalizeFrameTabsAndScroll(f);

  ws.root = newRoot;
  ws.activeFrameId = focusFrame.id;
  ws.floating = false;
  ws.zoomed = false;
  applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`${ws.name}: Applied "${preset}" preset`, 1.2);
}

/**
 * Fast Full-Width Strip Split (`fastterminal.sh`):
 * Wraps the entire existing workspace tree under a new root horizontal split,
 * carving a 20% full-width strip on the `top` or `bottom` and focusing it.
 */
export function hlwmFastStrip(side: 'top' | 'bottom'): void {
  const ctx = getActiveTreeContext();
  clearContextZoom(ctx);

  const currentWin = Window.focused() || getActiveContextWindow();
  const originWinHash = currentWin ? registerWindow(currentWin) : null;

  const stripFrame = createFrameNode(ctx.isScratchpad ? 'SP' : 'F');
  stripFrame.layout = STATE.fakeNotionWM ? 'max' : 'horizontal';

  const oldRoot = ctx.root;
  const newRoot: SplitNode = {
    id: nextNodeId('S'),
    type: 'split',
    dir: 'h',
    ratio: side === 'top' ? 0.22 : 0.78,
    first: side === 'top' ? stripFrame : oldRoot,
    second: side === 'top' ? oldRoot : stripFrame,
  };

  ctx.root = newRoot;
  ctx.activeFrameId = stripFrame.id;
  for (const f of getLeafFrames(oldRoot)) {
    for (const h of f.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
  }
  STATE.armedEmptyFrame = {
    frameId: stripFrame.id,
    originWinHash,
    timestamp: nowMs(),
  };

  applyLayout(ctx.screen, { forceResize: true, raiseActive: false, focusActive: false });
  notifyToast(`Added 22% ${side} strip (${stripFrame.id})`, 1.1);
}

/**
 * Instant gap control (`gap <toggle|+|-|0..40>`) without opening MLD.
 */
let lastNonZeroGap = 4;

export function hlwmAdjustGap(mode: 'toggle' | '+' | '-' | number): void {
  if (mode === 'toggle') {
    if (CONFIG.GAP > 0) {
      lastNonZeroGap = CONFIG.GAP;
      CONFIG.GAP = 0;
    } else {
      CONFIG.GAP = lastNonZeroGap > 0 ? lastNonZeroGap : 4;
    }
  } else if (mode === '+') {
    CONFIG.GAP = Math.min(40, CONFIG.GAP + 2);
    if (CONFIG.GAP > 0) lastNonZeroGap = CONFIG.GAP;
  } else if (mode === '-') {
    CONFIG.GAP = Math.max(0, CONFIG.GAP - 2);
    if (CONFIG.GAP > 0) lastNonZeroGap = CONFIG.GAP;
  } else {
    CONFIG.GAP = Math.min(40, Math.max(0, Math.round(mode)));
    if (CONFIG.GAP > 0) lastNonZeroGap = CONFIG.GAP;
  }

  const scr = currentScreen();
  if (scr) {
    applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
    renderPersistentHUD(scr);
    renderFrameTabBars(scr);
  }
  notifyToast(`Gap: ${CONFIG.GAP}px`, 1.0);
}

/**
 * Sets or adjusts monitor edge padding (top/right/bottom/left) and optional WS bar
 * top/bottom extension padding (barTop/barBottom) on the focused monitor
 * (Virtual Monitor if focused, else physical monitor).
 *
 * Supported forms:
 * - `pad 24`                              -> all 4 edges = 24
 * - `pad 24 0`                            -> top/bottom = 24, left/right = 0
 * - `pad 24 0 0 0`                        -> top right bottom left (herbstluftwm order)
 * - `pad 18 0 0 0 18 0`                   -> top right bottom left barTop barBottom
 * - `pad top 24` / `pad left +40`         -> single edge set or +/- delta
 * - `pad bar_top 18` / `pad bar_bottom 18`-> extend WS bar top/bottom padding
 * - `pad focus`                           -> toggle centered focus padding (keep top >= 24, L/R = 15%)
 * - `pad clear` / `pad 0`                 -> clear all edges (including barTop/barBottom) to 0
 */
export function hlwmSetMonitorPadding(rawArg: string): boolean {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return false;

  const focusedVm = getFocusedVirtualMonitor(ss);
  const current = focusedVm
    ? {
        top: focusedVm.pad?.top || 0,
        right: focusedVm.pad?.right || 0,
        bottom: focusedVm.pad?.bottom || 0,
        left: focusedVm.pad?.left || 0,
        barTop: focusedVm.pad?.barTop || 0,
        barBottom: focusedVm.pad?.barBottom || 0,
        headerTop: focusedVm.pad?.headerTop || 0,
        headerBottom: focusedVm.pad?.headerBottom || 0,
      }
    : {
        top: ss.physicalPad?.top || 0,
        right: ss.physicalPad?.right || 0,
        bottom: ss.physicalPad?.bottom || 0,
        left: ss.physicalPad?.left || 0,
        barTop: ss.physicalPad?.barTop || 0,
        barBottom: ss.physicalPad?.barBottom || 0,
        headerTop: ss.physicalPad?.headerTop || 0,
        headerBottom: ss.physicalPad?.headerBottom || 0,
      };

  const clampPad = (v: number) => Math.max(0, Math.min(800, Math.round(v)));
  const clampBarPad = (v: number) => Math.max(0, Math.min(200, Math.round(v)));
  const tokens = (rawArg || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const next = { ...current };
  if (tokens.length === 0 || tokens[0].toLowerCase() === 'clear' || tokens[0].toLowerCase() === 'none') {
    next.top = 0;
    next.right = 0;
    next.bottom = 0;
    next.left = 0;
    next.barTop = 0;
    next.barBottom = 0;
    next.headerTop = 0;
    next.headerBottom = 0;
  } else if (tokens[0].toLowerCase() === 'focus') {
    const svf = scr.flippedVisibleFrame();
    const side = clampPad(svf.width * 0.16);
    if (current.left > 0 || current.right > 0) {
      next.left = 0;
      next.right = 0;
      next.bottom = 0;
    } else {
      next.left = side;
      next.right = side;
      next.top = Math.max(current.top, 24);
      next.bottom = Math.max(current.bottom, 24);
    }
  } else if (
    tokens.length === 2 &&
    [
      'top',
      'up',
      'right',
      'bottom',
      'down',
      'left',
      'bar_top',
      'bartop',
      'bar-top',
      'bar_bottom',
      'barbottom',
      'bar-bottom',
      'header_top',
      'headertop',
      'header-top',
      'header_bottom',
      'headerbottom',
      'header-bottom',
    ].includes(tokens[0].toLowerCase())
  ) {
    const edgeRaw = tokens[0].toLowerCase();
    const valStr = tokens[1];
    const isDelta = valStr.startsWith('+') || valStr.startsWith('-');
    const num = parseInt(valStr, 10);
    if (isNaN(num)) return false;
    if (edgeRaw === 'bar_top' || edgeRaw === 'bartop' || edgeRaw === 'bar-top') {
      next.barTop = clampBarPad(isDelta ? current.barTop + num : num);
    } else if (edgeRaw === 'bar_bottom' || edgeRaw === 'barbottom' || edgeRaw === 'bar-bottom') {
      next.barBottom = clampBarPad(isDelta ? current.barBottom + num : num);
    } else if (edgeRaw === 'header_top' || edgeRaw === 'headertop' || edgeRaw === 'header-top') {
      next.headerTop = clampBarPad(isDelta ? current.headerTop + num : num);
    } else if (edgeRaw === 'header_bottom' || edgeRaw === 'headerbottom' || edgeRaw === 'header-bottom') {
      next.headerBottom = clampBarPad(isDelta ? current.headerBottom + num : num);
    } else {
      const edge: 'top' | 'right' | 'bottom' | 'left' =
        edgeRaw === 'up' ? 'top' : edgeRaw === 'down' ? 'bottom' : (edgeRaw as 'top' | 'right' | 'bottom' | 'left');
      next[edge] = clampPad(isDelta ? current[edge] + num : num);
    }
  } else {
    const nums = tokens.map((t) => parseInt(t, 10));
    if (nums.some((n) => isNaN(n))) return false;
    if (nums.length === 1) {
      const v = clampPad(nums[0]);
      next.top = v;
      next.right = v;
      next.bottom = v;
      next.left = v;
      next.barTop = 0;
      next.barBottom = 0;
    } else if (nums.length === 2) {
      next.top = clampPad(nums[0]);
      next.bottom = clampPad(nums[0]);
      next.right = clampPad(nums[1]);
      next.left = clampPad(nums[1]);
      next.barTop = 0;
      next.barBottom = 0;
    } else if (nums.length === 3) {
      next.top = clampPad(nums[0]);
      next.right = clampPad(nums[1]);
      next.left = clampPad(nums[1]);
      next.bottom = clampPad(nums[2]);
      next.barTop = 0;
      next.barBottom = 0;
    } else if (nums.length === 4) {
      next.top = clampPad(nums[0]);
      next.right = clampPad(nums[1]);
      next.bottom = clampPad(nums[2]);
      next.left = clampPad(nums[3]);
      next.barTop = 0;
      next.barBottom = 0;
    } else if (nums.length === 5) {
      next.top = clampPad(nums[0]);
      next.right = clampPad(nums[1]);
      next.bottom = clampPad(nums[2]);
      next.left = clampPad(nums[3]);
      next.barTop = clampBarPad(nums[4]);
      next.barBottom = 0;
    } else if (nums.length === 6) {
      next.top = clampPad(nums[0]);
      next.right = clampPad(nums[1]);
      next.bottom = clampPad(nums[2]);
      next.left = clampPad(nums[3]);
      next.barTop = clampBarPad(nums[4]);
      next.barBottom = clampBarPad(nums[5]);
    } else {
      return false;
    }
  }

  if (focusedVm) {
    focusedVm.pad = next;
  } else {
    ss.physicalPad = next;
    STATE.savedPhysicalPads[ss.screenId] = { ...next };
    saveUserPrefs();
  }

  applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
  renderPersistentHUD(scr);
  renderFrameTabBars(scr);
  const monLabel = focusedVm ? focusedVm.name : 'Monitor';
  const barSuffix =
    next.barTop > 0 || next.barBottom > 0 ? ` BT:${next.barTop} BB:${next.barBottom}` : '';
  const hdrSuffix =
    next.headerTop > 0 || next.headerBottom > 0 ? ` HT:${next.headerTop} HB:${next.headerBottom}` : '';
  notifyToast(
    `${monLabel} pad: T:${next.top} R:${next.right} B:${next.bottom} L:${next.left}${barSuffix}${hdrSuffix}`,
    1.4
  );
  return true;
}

/**
 * Sets or adjusts fakeNotionWM tab header / top header strip top & bottom padding
 * (headerTop / headerBottom, 0..200px) on the current physical monitor.
 *
 * Supported forms:
 * - `header_pad`                 -> report current HT/HB values
 * - `header_pad 18`              -> headerTop = 18, headerBottom = 0
 * - `header_pad 18 4`            -> headerTop = 18, headerBottom = 4
 * - `header_pad top 18`          -> set or +/- adjust headerTop
 * - `header_pad bottom +6`       -> set or +/- adjust headerBottom
 * - `header_pad clear` / `none`  -> clear headerTop and headerBottom to 0
 */
export function fnwmSetHeaderPadding(rawArg: string): boolean {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return false;

  const current = {
    top: ss.physicalPad?.top || 0,
    right: ss.physicalPad?.right || 0,
    bottom: ss.physicalPad?.bottom || 0,
    left: ss.physicalPad?.left || 0,
    barTop: ss.physicalPad?.barTop || 0,
    barBottom: ss.physicalPad?.barBottom || 0,
    headerTop: ss.physicalPad?.headerTop || 0,
    headerBottom: ss.physicalPad?.headerBottom || 0,
  };

  const clampHdrPad = (v: number) => Math.max(0, Math.min(200, Math.round(v)));
  const tokens = (rawArg || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.length === 0) {
    notifyToast(`Header pad: HT:${current.headerTop} HB:${current.headerBottom}`, 1.2);
    return true;
  }

  const next = { ...current };
  const first = tokens[0].toLowerCase();
  if (first === 'clear' || first === 'none') {
    next.headerTop = 0;
    next.headerBottom = 0;
  } else if (tokens.length === 2 && ['top', 'up', 'bottom', 'down'].includes(first)) {
    const valStr = tokens[1];
    const isDelta = valStr.startsWith('+') || valStr.startsWith('-');
    const num = parseInt(valStr, 10);
    if (isNaN(num)) return false;
    if (first === 'top' || first === 'up') {
      next.headerTop = clampHdrPad(isDelta ? current.headerTop + num : num);
    } else {
      next.headerBottom = clampHdrPad(isDelta ? current.headerBottom + num : num);
    }
  } else {
    const nums = tokens.map((t) => parseInt(t, 10));
    if (nums.some((n) => isNaN(n))) return false;
    if (nums.length === 1) {
      next.headerTop = clampHdrPad(nums[0]);
      next.headerBottom = 0;
    } else if (nums.length === 2) {
      next.headerTop = clampHdrPad(nums[0]);
      next.headerBottom = clampHdrPad(nums[1]);
    } else {
      return false;
    }
  }

  ss.physicalPad = next;
  STATE.savedPhysicalPads[ss.screenId] = { ...next };
  saveUserPrefs();

  applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
  renderPersistentHUD(scr);
  renderFrameTabBars(scr);
  notifyToast(`Header pad: HT:${next.headerTop} HB:${next.headerBottom}`, 1.4);
  return true;
}

function focusSiblingOfSplit(ctx: ReturnType<typeof getActiveTreeContext>, split: SplitNode): void {
  const firstLeaves = getLeafFrames(split.first);
  const inFirst = firstLeaves.some((f) => f.id === ctx.activeFrameId);
  const siblingBranch = inFirst ? split.second : split.first;
  const siblingLeaves = getLeafFrames(siblingBranch);
  const targetFrame = siblingLeaves.find((f) => f.tabs.length > 0) || siblingLeaves[0];
  if (!targetFrame) return;
  ctx.activeFrameId = targetFrame.id;
  normalizeFrameTabsAndScroll(targetFrame);
  if (targetFrame.tabs.length > 0) {
    const h = targetFrame.tabs[targetFrame.activeTab];
    if (h) recordWindowFocus(h);
  }
}

/**
 * `flip_ratio [stay|jump]`: inverts the active (nearest ancestor) split's ratio (`ratio = 1 - ratio`),
 * keeping windows on their current sides while swapping their sizes (e.g. 67/33 <-> 33/67).
 * With `jump`, also shifts focus to the sibling pane.
 */
export function hlwmFlipRatio(jumpFocus = false): void {
  const ctx = getActiveTreeContext();
  const match = findNearestAncestorSplit(ctx.root, ctx.activeFrameId, null);
  const split = match ? match.split : ctx.root.type === 'split' ? ctx.root : null;
  if (!split) {
    notifyToast('No split to flip ratio (single frame)', 1.2);
    return;
  }
  const cur = split.ratio || 0.5;
  const next = Math.min(0.9, Math.max(0.1, Number((1 - cur).toFixed(4))));
  if (Math.abs(next - cur) < 0.005 && !jumpFocus) {
    notifyToast('Split ratio is already 50/50', 1.1);
    return;
  }
  split.ratio = next;
  if (jumpFocus) {
    focusSiblingOfSplit(ctx, split);
  }
  for (const f of getLeafFrames(ctx.root)) {
    for (const h of f.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
  }
  applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
  const pct = Math.round(next * 100);
  notifyToast(`Flipped ratio: ${pct}/${100 - pct}${jumpFocus ? ' → sibling' : ''}`, 1.1);
}

/**
 * `swap_sides [stay|jump]`: swaps `first <-> second` on the active (nearest ancestor) split while keeping
 * its split ratio in place (e.g. Browser 67% | Term 33% -> Term 67% | Browser 33%).
 * With `jump`, also shifts focus to the sibling pane.
 */
export function hlwmSwapSides(jumpFocus = false): void {
  const ctx = getActiveTreeContext();
  const match = findNearestAncestorSplit(ctx.root, ctx.activeFrameId, null);
  const split = match ? match.split : ctx.root.type === 'split' ? ctx.root : null;
  if (!split) {
    notifyToast('No split to swap sides (single frame)', 1.2);
    return;
  }
  const tmp = split.first;
  split.first = split.second;
  split.second = tmp;
  if (jumpFocus) {
    focusSiblingOfSplit(ctx, split);
  }
  for (const f of getLeafFrames(ctx.root)) {
    for (const h of f.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
  }
  applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`⇄ Swapped split sides${jumpFocus ? ' → sibling' : ''}`, 1.0);
}

/**
 * `transpose`: flips every split axis (`Left|Right <-> Top/Bottom`) keeping child order
 * and ratios intact, and also flips leaf frames between `vertical <-> horizontal` layout.
 */
function transposeLayoutTree(node: LayoutNode): boolean {
  if (node.type === 'frame') {
    if (node.layout === 'vertical') {
      node.layout = 'horizontal';
      return true;
    }
    if (node.layout === 'horizontal') {
      node.layout = 'vertical';
      return true;
    }
    return false;
  }
  node.dir = node.dir === 'v' ? 'h' : 'v';
  transposeLayoutTree(node.first);
  transposeLayoutTree(node.second);
  return true;
}

export function hlwmTransposeTree(): void {
  const ctx = getActiveTreeContext();
  const changed = transposeLayoutTree(ctx.root);
  if (!changed) {
    notifyToast('Nothing to transpose (single max/grid frame)', 1.1);
    return;
  }
  for (const f of getLeafFrames(ctx.root)) {
    for (const h of f.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
  }
  applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast('⤢ Transposed layout (H ↔ V)', 1.0);
}
