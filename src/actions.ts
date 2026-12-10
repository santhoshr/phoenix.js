import { CONFIG, META_LABEL } from './config';
import { applyFloatingRect, getFocusedFloatingWindow } from './herbstluftwm';
import { notifyToast, renderFrameTabBars, renderPersistentHUD } from './hud';
import {
  applyLayout,
  cancelPendingFocusAssert,
  computeFrameClientRects,
  focusWindowReliably,
  getWindowTargetRect,
  parkWindow,
  unparkWindow,
} from './layout';
import { resolveRuleFloatRectForHash } from './rules';
import { pruneStaleUrgentWindows, registerUrgentAutoJumpHandler } from './urgent';
import {
  STATE,
  createFrameNode,
  currentScreen,
  getActiveTreeContext,
  getActiveWorkspace,
  getEffectivePhysicalBounds,
  getScreenState,
  nextNodeId,
  nowMs,
  recordWindowFocus,
  setEventGuard,
} from './state';
import {
  computeFrameRects,
  findFrameById,
  findParentOfNode,
  getEffectiveFrameRect,
  getLeafFrames,
  normalizeFrameTabsAndScroll,
  rectAlmostEqual,
} from './tree';
import {
  attachWindowToFrame,
  detachWindowEverywhere,
  findWindowLocation,
  getWindowShortName,
  isManageableWindow,
  registerWindow,
  syncActiveTabFromFocusedWindow,
  syncNativeTabsInFrames,
} from './windows';
import {
  focusFullScreenTarget,
  getFullScreenTargetsForScreen,
  recordFullScreenSpace,
} from './workspaces';
import type {
  FrameNode,
  LayoutNode,
  SplitDirection,
  SplitNode,
  TreeContext,
  UrgentReason,
  WindowLocationScratchpad,
  WindowLocationWorkspace,
} from './types/wm';

/**
 * Split current frame horizontally ('h' -> Top/Bottom) or vertically ('v' -> Left/Right).
 * - herbstluftwm mode: keeps existing tabs in `firstFrame` and stays focused on `firstFrame`.
 * - fakeNotionWM mode (`WTiling.split_at(_, _sub, dir, true)`): moves the active tab into
 *   the new `secondFrame` and focuses `secondFrame`.
 */
export function splitActiveFrame(dir: SplitDirection): void {
  const ctx = getActiveTreeContext();
  if (ctx.isScratchpad) {
    ctx.screenState.scratchpad.zoomed = false;
  } else if (ctx.workspace) {
    ctx.workspace.zoomed = false;
  }
  const target = findFrameById(ctx.root, ctx.activeFrameId);
  if (!target) return;

  const firstFrame = createFrameNode(ctx.isScratchpad ? 'SP' : 'F');
  const secondFrame = createFrameNode(ctx.isScratchpad ? 'SP' : 'F');

  if (STATE.fakeNotionWM) {
    const activeIdx =
      target.tabs.length > 0 ? Math.max(0, Math.min(target.activeTab, target.tabs.length - 1)) : -1;
    if (activeIdx >= 0) {
      const movedHash = target.tabs[activeIdx];
      firstFrame.tabs = target.tabs.filter((_, i) => i !== activeIdx);
      firstFrame.activeTab = Math.max(0, Math.min(activeIdx, firstFrame.tabs.length - 1));
      firstFrame.tabScrollOffset = 0;
      normalizeFrameTabsAndScroll(firstFrame);
      secondFrame.tabs = [movedHash];
      secondFrame.activeTab = 0;
    }
    for (const h of [...firstFrame.tabs, ...secondFrame.tabs]) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
  } else {
    // Keep all existing tabs and scroll state in firstFrame
    firstFrame.tabs = target.tabs.slice();
    firstFrame.activeTab = target.activeTab;
    firstFrame.tabScrollOffset = target.tabScrollOffset || 0;
    for (const h of firstFrame.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
  }

  const splitNode: SplitNode = {
    id: nextNodeId('S'),
    type: 'split',
    dir,
    ratio: 0.5,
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

  if (STATE.fakeNotionWM) {
    ctx.activeFrameId = secondFrame.id;
    if (secondFrame.tabs.length === 0) {
      let originWinHash: number | null = null;
      try {
        const fw = Window.focused();
        if (fw) originWinHash = registerWindow(fw);
      } catch (e) {}
      STATE.armedEmptyFrame = {
        frameId: secondFrame.id,
        originWinHash,
        timestamp: nowMs(),
      };
      applyLayout(ctx.screen, { forceResize: true, raiseActive: false, focusActive: false });
    } else {
      STATE.armedEmptyFrame = null;
      applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
    }
  } else {
    // Stay in the current frame (firstFrame)!
    ctx.activeFrameId = firstFrame.id;
    applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
  }
}

/**
 * Destroy/close current split frame (Alt+X).
 * Merges any tabs in the closed frame into the sibling split frame.
 */
export function destroyActiveFrame(): void {
  const ctx = getActiveTreeContext();
  if (ctx.isScratchpad) {
    ctx.screenState.scratchpad.zoomed = false;
  } else if (ctx.workspace) {
    ctx.workspace.zoomed = false;
  }
  const targetId = ctx.activeFrameId;
  const parent = findParentOfNode(ctx.root, targetId, null);

  if (!parent) {
    if (STATE.fakeNotionWM && !ctx.isScratchpad && ctx.workspace) {
      if (ctx.workspace.floating) {
        notifyToast(`${ctx.workspace.name}: Already floating (no tiling frames)`, 1.2);
        return;
      }
      ctx.workspace.floating = true;
      const targetNode = findFrameById(ctx.root, targetId);
      if (targetNode) {
        for (const h of targetNode.tabs) {
          if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
        }
      }
      applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast(`${ctx.workspace.name}: Last frame closed → Floating mode (☁ FLOAT-WS)`, 1.4);
      return;
    }
    notifyToast('Cannot close the last remaining frame');
    return;
  }

  const targetNode = findFrameById(ctx.root, targetId);
  const siblingNode = parent.first.id === targetId ? parent.second : parent.first;
  const siblingLeaves = getLeafFrames(siblingNode);
  const recipientFrame = siblingLeaves[0];

  if (targetNode && targetNode.tabs.length > 0 && recipientFrame) {
    for (const h of targetNode.tabs) {
      if (!recipientFrame.tabs.includes(h)) {
        recipientFrame.tabs.push(h);
      }
      STATE.tagged.delete(h);
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
    recipientFrame.activeTab = recipientFrame.tabs.length - 1;
  }
  if (recipientFrame) {
    normalizeFrameTabsAndScroll(recipientFrame);
    for (const h of recipientFrame.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
  }

  const grandParent = findParentOfNode(ctx.root, parent.id, null);
  if (!grandParent) {
    ctx.root = siblingNode;
  } else if (grandParent.first.id === parent.id) {
    grandParent.first = siblingNode;
  } else {
    grandParent.second = siblingNode;
  }

  ctx.activeFrameId = recipientFrame ? recipientFrame.id : getLeafFrames(ctx.root)[0].id;
  applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
}

/**
 * Stops workspace floating mode and enables tiling with a single root frame
 * containing all windows in the active workspace.
 */
export function createRootFrame(): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const ws = getActiveWorkspace(ss);
  if (!ws.floating) {
    notifyToast(`${ws.name}: Tiling already active`, 1.1);
    return;
  }

  const frames = getLeafFrames(ws.root);
  const allHashes: number[] = [];
  let focusedHash: number | null = null;
  try {
    const fw = Window.focused();
    if (fw) focusedHash = registerWindow(fw);
  } catch (e) {}

  // Save live window frames as floatRects before returning to tiled mode
  for (const f of frames) {
    for (const h of f.tabs) {
      if (!allHashes.includes(h)) allHashes.push(h);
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

  const rootFrame = createFrameNode('F');
  rootFrame.layout = STATE.fakeNotionWM ? 'max' : 'vertical';

  if (STATE.fakeNotionWM) {
    // In fakeNotionWM (like NotionWM), creating a root frame from a floating/no-frame
    // workspace creates an empty tiling frame and leaves existing windows floating at
    // their current positions/sizes (attach them to a frame with ALTMETA+D or META+T/N).
    for (const h of allHashes) {
      STATE.floating.add(h);
      const meta = STATE.windows[h];
      if (meta) {
        meta.lastPlacement = {
          screenId: ss.screenId,
          isScratchpad: false,
          wsIndex: ws.index,
          frameId: rootFrame.id,
        };
      }
    }
    rootFrame.tabs = [];
    ws.root = rootFrame;
    ws.activeFrameId = rootFrame.id;
    ws.zoomed = false;
    ws.floating = false;

    applyLayout(scr, { forceResize: false, raiseAll: false, raiseActive: true, focusActive: true });
    notifyToast(
      allHashes.length > 0
        ? `${ws.name}: Created root frame (${allHashes.length} kept floating)`
        : `${ws.name}: Created root frame (Tiling mode)`,
      1.3
    );
    return;
  }

  rootFrame.tabs = allHashes;
  if (focusedHash !== null) {
    const idx = rootFrame.tabs.indexOf(focusedHash);
    if (idx >= 0) rootFrame.activeTab = idx;
  }
  normalizeFrameTabsAndScroll(rootFrame);

  ws.root = rootFrame;
  ws.activeFrameId = rootFrame.id;
  ws.zoomed = false;
  ws.floating = false;

  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`${ws.name}: Created root frame (Tiling mode)`, 1.2);
}

export function getCurrentActiveTabHash(ctx: TreeContext | null | undefined): number | null {
  if (!ctx) return null;
  const frame = findFrameById(ctx.root, ctx.activeFrameId);
  if (!frame || frame.tabs.length === 0) return null;
  const h = frame.tabs[frame.activeTab];
  return h !== undefined ? h : null;
}

export function findPreviousTabInCurrentContext(
  ctx: TreeContext | null | undefined,
  excludeHash: number | null | undefined
): WindowLocationWorkspace | WindowLocationScratchpad | null {
  if (!ctx) return null;
  const targetScreenId = ctx.screenState.screenId;
  const targetWsIndex = ctx.workspace ? ctx.workspace.index : ctx.screenState.activeWsIndex;
  for (const h of STATE.focusHistory) {
    if (excludeHash !== null && excludeHash !== undefined && h === excludeHash) continue;
    if (!STATE.windows[h] || !STATE.windows[h].win) continue;
    const loc = findWindowLocation(h);
    if (!loc) continue;
    if (ctx.isScratchpad) {
      if (loc.type === 'scratchpad' && loc.screenState.screenId === targetScreenId) {
        return loc;
      }
    } else {
      if (
        loc.type === 'workspace' &&
        loc.screenState.screenId === targetScreenId &&
        loc.workspace.index === targetWsIndex
      ) {
        return loc;
      }
    }
  }
  return null;
}

export function getActiveContextWindow(): Window | undefined {
  // If the user currently has a floating window focused, act on that floating window
  try {
    const fw = Window.focused();
    if (fw) {
      const fh = registerWindow(fw);
      if (fh && STATE.floating.has(fh)) {
        return fw;
      }
    }
  } catch (e) {}

  const ctx = getActiveTreeContext();
  const frame = findFrameById(ctx.root, ctx.activeFrameId);
  if (frame && frame.tabs.length > 0) {
    normalizeFrameTabsAndScroll(frame);
    const h = frame.tabs[frame.activeTab];
    if (STATE.windows[h] && STATE.windows[h].win) {
      return STATE.windows[h].win;
    }
  }
  return Window.focused();
}

function getContextFloatingHashes(ctx: TreeContext): number[] {
  const out: number[] = [];
  const targetScreenId = ctx.screenState.screenId;
  const targetWsIndex = ctx.workspace ? ctx.workspace.index : ctx.screenState.activeWsIndex;
  for (const h of STATE.floating) {
    const meta = STATE.windows[h];
    if (!meta || !meta.win || STATE.parked.has(h)) continue;
    const lp = meta.lastPlacement;
    if (lp) {
      if (lp.screenId && lp.screenId !== targetScreenId) continue;
      if (ctx.isScratchpad ? !lp.isScratchpad : lp.isScratchpad || lp.wsIndex !== targetWsIndex) {
        continue;
      }
    } else if (ctx.isScratchpad) {
      continue;
    }
    out.push(h);
  }
  return out;
}

function focusResolvedFrame(
  ctx: TreeContext,
  nextFrame: FrameNode,
  originWinHash: number | null
): void {
  ctx.activeFrameId = nextFrame.id;
  normalizeFrameTabsAndScroll(nextFrame);

  if (nextFrame.tabs.length === 0) {
    // Switched to an empty split: arm it so the next window/app opened or activated tiles here!
    STATE.armedEmptyFrame = {
      frameId: nextFrame.id,
      originWinHash,
      timestamp: nowMs(),
    };
    applyLayout(ctx.screen, {
      forceResize: false,
      raiseActive: false,
      focusActive: false,
    });
  } else {
    STATE.armedEmptyFrame = null;
    // Record nextFrame's active tab BEFORE applyLayout so getWorkspacePreferredFocusHash()
    // ranks it ahead of any previously focused floating window instead of snapping back to float!
    const nextTabHash = nextFrame.tabs[nextFrame.activeTab];
    if (nextTabHash) recordWindowFocus(nextTabHash);
    applyLayout(ctx.screen, {
      forceResize: false,
      raiseActive: true,
      focusActive: true,
    });
  }
}

function focusResolvedFloatingWindow(ctx: TreeContext, targetHash: number): void {
  const meta = STATE.windows[targetHash];
  if (!meta || !meta.win) return;
  STATE.armedEmptyFrame = null;
  cancelPendingFocusAssert();
  recordWindowFocus(targetHash);
  setEventGuard(220);
  focusWindowReliably(meta.win);
  renderPersistentHUD(ctx.screen);
  renderFrameTabBars(ctx.screen);
}

function getNodeRecencyRank(node: LayoutNode, activeFrameId: string): number {
  if (node.type === 'frame') {
    if (node.id === activeFrameId) return -1;
    let best = Infinity;
    for (const h of node.tabs) {
      const idx = STATE.focusHistory.indexOf(h);
      if (idx >= 0 && idx < best) best = idx;
    }
    return best;
  }
  return Math.min(
    getNodeRecencyRank(node.first, activeFrameId),
    getNodeRecencyRank(node.second, activeFrameId)
  );
}

function pickTodirInSubtree(
  node: LayoutNode,
  hDir: 'left' | 'right' | 'any',
  vDir: 'up' | 'down' | 'any',
  activeFrameId: string
): FrameNode {
  if (node.type === 'frame') return node;
  if (node.dir === 'v') {
    if (hDir === 'left') return pickTodirInSubtree(node.first, hDir, vDir, activeFrameId);
    if (hDir === 'right') return pickTodirInSubtree(node.second, hDir, vDir, activeFrameId);
  } else {
    if (vDir === 'up') return pickTodirInSubtree(node.first, hDir, vDir, activeFrameId);
    if (vDir === 'down') return pickTodirInSubtree(node.second, hDir, vDir, activeFrameId);
  }
  const rankFirst = getNodeRecencyRank(node.first, activeFrameId);
  const rankSecond = getNodeRecencyRank(node.second, activeFrameId);
  const branch = rankSecond < rankFirst ? node.second : node.first;
  return pickTodirInSubtree(branch, hDir, vDir, activeFrameId);
}

function findFramePath(
  node: LayoutNode,
  targetId: string,
  path: Array<{ parent: SplitNode; side: 'first' | 'second' }>
): boolean {
  if (node.type === 'frame') return node.id === targetId;
  if (findFramePath(node.first, targetId, path)) {
    path.push({ parent: node, side: 'first' });
    return true;
  }
  if (findFramePath(node.second, targetId, path)) {
    path.push({ parent: node, side: 'second' });
    return true;
  }
  return false;
}

function findSplitNeighbor(
  root: LayoutNode,
  frameId: string,
  axis: SplitDirection,
  forward: boolean,
  activeFrameId: string
): FrameNode | null {
  const path: Array<{ parent: SplitNode; side: 'first' | 'second' }> = [];
  if (!findFramePath(root, frameId, path)) return null;

  // `findFramePath` pushed bottom-up (innermost parent at index 0)
  for (const step of path) {
    if (step.parent.dir !== axis) continue;
    if (forward && step.side === 'first') {
      return axis === 'v'
        ? pickTodirInSubtree(step.parent.second, 'left', 'any', activeFrameId)
        : pickTodirInSubtree(step.parent.second, 'any', 'up', activeFrameId);
    }
    if (!forward && step.side === 'second') {
      return axis === 'v'
        ? pickTodirInSubtree(step.parent.first, 'right', 'any', activeFrameId)
        : pickTodirInSubtree(step.parent.first, 'any', 'down', activeFrameId);
    }
  }
  return null;
}

/**
 * raboof/notion `META+Tab` / `ALTMETA+Tab` (`ioncore.goto_next(_chld, 'right'|'left')`):
 * moves horizontally (left/right) across columns within the tiling, ascending to top-level
 * floating windows when crossing the edge (or wrapping horizontally if none).
 */
export function notionCycleHorizontalOrTopLevel(delta: number): void {
  const ctx = getActiveTreeContext();
  if (
    (!ctx.isScratchpad && ctx.workspace && ctx.workspace.floating) ||
    (ctx.isScratchpad && ctx.screenState.scratchpad.floating)
  ) {
    switchTabInActiveFrame(delta, true);
    return;
  }

  const currentWin = Window.focused() || getActiveContextWindow();
  const originWinHash = currentWin ? registerWindow(currentWin) : null;
  if (originWinHash) recordWindowFocus(originWinHash);

  const floatingHashes = getContextFloatingHashes(ctx);
  const forward = delta >= 0;
  const curFloatIdx = originWinHash !== null ? floatingHashes.indexOf(originWinHash) : -1;

  if (curFloatIdx >= 0) {
    if (forward) {
      if (curFloatIdx + 1 < floatingHashes.length) {
        focusResolvedFloatingWindow(ctx, floatingHashes[curFloatIdx + 1]);
        return;
      }
      const leftFrame = pickTodirInSubtree(ctx.root, 'left', 'any', ctx.activeFrameId);
      focusResolvedFrame(ctx, leftFrame, originWinHash);
      return;
    }
    if (curFloatIdx - 1 >= 0) {
      focusResolvedFloatingWindow(ctx, floatingHashes[curFloatIdx - 1]);
      return;
    }
    const rightFrame = pickTodirInSubtree(ctx.root, 'right', 'any', ctx.activeFrameId);
    focusResolvedFrame(ctx, rightFrame, originWinHash);
    return;
  }

  const curFrame = findFrameById(ctx.root, ctx.activeFrameId);
  if (!curFrame) {
    if (floatingHashes.length > 0) {
      focusResolvedFloatingWindow(ctx, forward ? floatingHashes[0] : floatingHashes[floatingHashes.length - 1]);
    }
    return;
  }

  const neighbor = findSplitNeighbor(ctx.root, curFrame.id, 'v', forward, ctx.activeFrameId);
  if (neighbor && neighbor.id !== curFrame.id) {
    focusResolvedFrame(ctx, neighbor, originWinHash);
    return;
  }

  if (floatingHashes.length > 0) {
    focusResolvedFloatingWindow(ctx, forward ? floatingHashes[0] : floatingHashes[floatingHashes.length - 1]);
    return;
  }

  const wrapped = pickTodirInSubtree(ctx.root, forward ? 'left' : 'right', 'any', ctx.activeFrameId);
  if (wrapped && wrapped.id !== curFrame.id) {
    focusResolvedFrame(ctx, wrapped, originWinHash);
  }
}

/**
 * raboof/notion `META+W` / `ALTMETA+W` (`ioncore.goto_next(_sub, 'down'|'up', {no_ascend=_})`):
 * moves vertically (down/up) across sub-level splits within the tiling, wrapping inside the
 * active column without ascending to floating windows.
 */
export function notionCycleVerticalSubLevel(delta: number): void {
  const ctx = getActiveTreeContext();
  if (
    (!ctx.isScratchpad && ctx.workspace && ctx.workspace.floating) ||
    (ctx.isScratchpad && ctx.screenState.scratchpad.floating)
  ) {
    return;
  }

  const currentWin = Window.focused() || getActiveContextWindow();
  const originWinHash = currentWin ? registerWindow(currentWin) : null;
  if (originWinHash) recordWindowFocus(originWinHash);

  const floatingHashes = getContextFloatingHashes(ctx);
  if (originWinHash !== null && floatingHashes.includes(originWinHash)) {
    return;
  }

  const curFrame = findFrameById(ctx.root, ctx.activeFrameId);
  if (!curFrame) return;

  const forward = delta >= 0;
  const neighbor = findSplitNeighbor(ctx.root, curFrame.id, 'h', forward, ctx.activeFrameId);
  const target =
    neighbor ||
    pickTodirInSubtree(ctx.root, 'any', forward ? 'up' : 'down', ctx.activeFrameId);

  if (target && target.id !== curFrame.id) {
    focusResolvedFrame(ctx, target, originWinHash);
  }
}

export function cycleFrameFocus(delta: number): void {
  const ctx = getActiveTreeContext();
  if (
    (!ctx.isScratchpad && ctx.workspace && ctx.workspace.floating) ||
    (ctx.isScratchpad && ctx.screenState.scratchpad.floating)
  ) {
    switchTabInActiveFrame(delta, true);
    return;
  }
  const frames = getLeafFrames(ctx.root);
  const floatingHashes = getContextFloatingHashes(ctx);
  if (frames.length === 0 && floatingHashes.length === 0) return;

  const currentWin = Window.focused() || getActiveContextWindow();
  const originWinHash = currentWin ? registerWindow(currentWin) : null;
  if (originWinHash) recordWindowFocus(originWinHash);

  type CycleTarget = { type: 'frame'; frame: FrameNode } | { type: 'float'; hash: number };
  const targets: CycleTarget[] = [];
  for (const f of frames) {
    // If there is only a single empty root frame and floating windows exist, cycle directly among floating windows
    if (frames.length === 1 && f.tabs.length === 0 && floatingHashes.length > 0) continue;
    targets.push({ type: 'frame', frame: f });
  }
  for (const h of floatingHashes) {
    targets.push({ type: 'float', hash: h });
  }
  if (targets.length === 0) return;

  let curIdx = -1;
  if (originWinHash !== null && floatingHashes.includes(originWinHash)) {
    curIdx = targets.findIndex((t) => t.type === 'float' && t.hash === originWinHash);
  }
  if (curIdx < 0) {
    curIdx = targets.findIndex((t) => t.type === 'frame' && t.frame.id === ctx.activeFrameId);
  }
  if (curIdx < 0) curIdx = 0;

  const nextTarget = targets[(curIdx + delta + targets.length) % targets.length];
  if (nextTarget.type === 'float') {
    focusResolvedFloatingWindow(ctx, nextTarget.hash);
    return;
  }

  focusResolvedFrame(ctx, nextTarget.frame, originWinHash);
}

/**
 * Switches active tab inside current frame (META+A/S/D/F or META+./,)
 * and scrolls the horizontal `< ... >` tab bar vim-style so the active tab is visible & highlighted.
 * Selecting the already-active tab alternates back to the previously focused tab in the current workspace.
 */
export function switchTabInActiveFrame(indexOrDelta: number, isRelative: boolean): void {
  const ctx = getActiveTreeContext();
  const isFloatingContainer = ctx.isScratchpad
    ? Boolean(ctx.screenState.scratchpad.floating)
    : Boolean(ctx.workspace && ctx.workspace.floating);

  if (isFloatingContainer) {
    // In a floating workspace (☁ FLOAT-WS / no tiling frames), cycle across all windows
    // in the workspace (both ws.root tabs and any STATE.floating windows) without resizing.
    type FloatWsEntry = { frame: FrameNode | null; tabIndex: number; hash: number };
    const entries: FloatWsEntry[] = [];
    const seen = new Set<number>();
    for (const f of getLeafFrames(ctx.root)) {
      f.tabs = f.tabs.filter((h) => Boolean(STATE.windows[h] && STATE.windows[h].win));
      for (let i = 0; i < f.tabs.length; i++) {
        if (!seen.has(f.tabs[i])) {
          seen.add(f.tabs[i]);
          entries.push({ frame: f, tabIndex: i, hash: f.tabs[i] });
        }
      }
    }
    for (const fh of getContextFloatingHashes(ctx)) {
      if (!seen.has(fh)) {
        seen.add(fh);
        entries.push({ frame: null, tabIndex: -1, hash: fh });
      }
    }
    if (entries.length === 0) return;

    let currentHash: number | null = null;
    try {
      const fw = Window.focused();
      if (fw) {
        const fh = registerWindow(fw);
        if (fh !== null && entries.some((e) => e.hash === fh)) currentHash = fh;
      }
    } catch (e) {}
    if (currentHash === null) {
      const af = findFrameById(ctx.root, ctx.activeFrameId);
      if (af && af.tabs.length > 0) {
        normalizeFrameTabsAndScroll(af);
        currentHash = af.tabs[af.activeTab];
      }
    }
    if (currentHash !== null) recordWindowFocus(currentHash);

    const curIdx = Math.max(0, entries.findIndex((e) => e.hash === currentHash));
    let nextIdx = curIdx;
    if (isRelative) {
      nextIdx = (curIdx + indexOrDelta + entries.length) % entries.length;
    } else {
      if (indexOrDelta < 0 || indexOrDelta >= entries.length) return;
      nextIdx = indexOrDelta;
    }

    const target = entries[nextIdx];
    STATE.armedEmptyFrame = null;
    if (target.frame) {
      ctx.activeFrameId = target.frame.id;
      target.frame.activeTab = target.tabIndex;
      normalizeFrameTabsAndScroll(target.frame);
    }

    const activeMeta = STATE.windows[target.hash];
    if (activeMeta && activeMeta.win) {
      cancelPendingFocusAssert();
      recordWindowFocus(target.hash);
      setEventGuard(220);
      const wasParked = unparkWindow(target.hash);
      if (wasParked && activeMeta.floatRect) {
        try {
          activeMeta.win.setFrame(getWindowTargetRect(target.hash, activeMeta.floatRect));
          activeMeta.lastAppliedRect = { ...activeMeta.floatRect };
        } catch (e) {}
      }
      focusWindowReliably(activeMeta.win);
    }

    const isZoomedContainer = ctx.isScratchpad
      ? Boolean(ctx.screenState.scratchpad.zoomed)
      : Boolean(ctx.workspace && ctx.workspace.zoomed);
    if (isZoomedContainer) {
      applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
    } else {
      renderPersistentHUD(ctx.screen);
      renderFrameTabBars(ctx.screen);
    }
    return;
  }

  const frame = findFrameById(ctx.root, ctx.activeFrameId);
  if (!frame) return;

  frame.tabs = frame.tabs.filter((h) => Boolean(STATE.windows[h] && STATE.windows[h].win));

  // If a client-floating window (STATE.floating) is currently focused, or the active frame is empty
  // while floating windows exist in this workspace, cycle among those floating windows without resizing.
  const floatingHashes = getContextFloatingHashes(ctx);
  let focusedFloatHash: number | null = null;
  try {
    const fw = Window.focused();
    if (fw) {
      const fh = registerWindow(fw);
      if (fh !== null && floatingHashes.includes(fh)) focusedFloatHash = fh;
    }
  } catch (e) {}

  if ((focusedFloatHash !== null || frame.tabs.length === 0) && floatingHashes.length > 0) {
    if (focusedFloatHash !== null) recordWindowFocus(focusedFloatHash);
    const curIdx = focusedFloatHash !== null ? floatingHashes.indexOf(focusedFloatHash) : -1;
    let nextIdx = 0;
    if (isRelative) {
      nextIdx =
        curIdx >= 0
          ? (curIdx + indexOrDelta + floatingHashes.length) % floatingHashes.length
          : indexOrDelta < 0
          ? floatingHashes.length - 1
          : 0;
    } else {
      if (indexOrDelta < 0 || indexOrDelta >= floatingHashes.length) return;
      nextIdx = indexOrDelta;
    }
    const targetHash = floatingHashes[nextIdx];
    const targetMeta = STATE.windows[targetHash];
    if (targetMeta && targetMeta.win) {
      STATE.armedEmptyFrame = null;
      cancelPendingFocusAssert();
      recordWindowFocus(targetHash);
      setEventGuard(220);
      focusWindowReliably(targetMeta.win);
      renderPersistentHUD(ctx.screen);
      renderFrameTabBars(ctx.screen);
    }
    return;
  }

  if (frame.tabs.length === 0) return;

  const currentHash = frame.tabs[frame.activeTab];
  if (currentHash) recordWindowFocus(currentHash);

  let targetIdx = frame.activeTab;
  if (isRelative) {
    targetIdx = (frame.activeTab + indexOrDelta + frame.tabs.length) % frame.tabs.length;
  } else {
    if (indexOrDelta < 0 || indexOrDelta >= frame.tabs.length) return;
    targetIdx = indexOrDelta;
  }

  let targetFrame: FrameNode = frame;
  let targetTabIdx = targetIdx;

  // Pressing the shortcut for the already-active tab alternates to the previously focused tab
  // in this workspace — except when repeating META+A/S/D/F (tabs 0..3) and the previous tab
  // is also one of META+A/S/D/F (tabs 0..3) in the same frame.
  if (targetIdx === frame.activeTab) {
    const prevLoc = findPreviousTabInCurrentContext(ctx, currentHash);
    if (!prevLoc) return;
    const isDirectASDF = !isRelative && indexOrDelta >= 0 && indexOrDelta <= 3;
    const prevIsAlsoASDFInSameFrame =
      prevLoc.frame.id === frame.id && prevLoc.tabIndex >= 0 && prevLoc.tabIndex <= 3;
    if (isDirectASDF && prevIsAlsoASDFInSameFrame) return;
    targetFrame = prevLoc.frame;
    targetTabIdx = prevLoc.tabIndex;
    ctx.activeFrameId = targetFrame.id;
  }

  STATE.armedEmptyFrame = null;
  targetFrame.activeTab = targetTabIdx;
  normalizeFrameTabsAndScroll(targetFrame);

  const isZoomed = ctx.isScratchpad
    ? Boolean(ctx.screenState.scratchpad.zoomed)
    : Boolean(ctx.workspace && ctx.workspace.zoomed);
  if (isZoomed) {
    applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
    return;
  }

  // Immediately focus & raise the selected tab (including Tab 1 / index 0)
  const activeHash = targetFrame.tabs[targetFrame.activeTab];
  const activeMeta = STATE.windows[activeHash];
  if (activeMeta && activeMeta.win) {
    cancelPendingFocusAssert();
    recordWindowFocus(activeHash);
    setEventGuard(220);
    if (!STATE.floating.has(activeHash)) {
      const rects = computeFrameRects(ctx.root, ctx.bounds, CONFIG.GAP);
      const baseRect = rects[targetFrame.id];
      if (baseRect) {
        const effRect = getEffectiveFrameRect(targetFrame, baseRect, ctx.bounds, CONFIG.GAP);
        const clientRects = computeFrameClientRects(targetFrame, effRect, ctx.screen);
        const targetRect = getWindowTargetRect(activeHash, clientRects[targetFrame.activeTab] || effRect);
        unparkWindow(activeHash);
        if (
          !activeMeta.lastAppliedRect ||
          !rectAlmostEqual(activeMeta.lastAppliedRect, targetRect, 3)
        ) {
          try {
            activeMeta.win.setFrame(targetRect);
            activeMeta.lastAppliedRect = { ...targetRect };
          } catch (e) {}
        }
      }
    } else {
      unparkWindow(activeHash);
    }
    focusWindowReliably(activeMeta.win);
  }

  // In 'max' (tabbed) frames, park the now-inactive tabs after focusing the new tab
  // so same-PID windows in other splits cannot bleed through on top of this frame.
  if ((targetFrame.layout || 'vertical') === 'max') {
    for (let i = 0; i < targetFrame.tabs.length; i++) {
      if (i === targetFrame.activeTab) continue;
      parkWindow(targetFrame.tabs[i], ctx.screen);
    }
  }

  renderPersistentHUD(ctx.screen);
  renderFrameTabBars(ctx.screen);
}

/**
 * Manually scroll the horizontal tab viewport left/right vim-style (Alt+Shift+[ / Alt+Shift+]).
 */
export function scrollActiveFrameTabs(delta: number): void {
  const ctx = getActiveTreeContext();
  const frame = findFrameById(ctx.root, ctx.activeFrameId);
  if (!frame || frame.tabs.length === 0) return;

  const maxOffset = Math.max(0, frame.tabs.length - CONFIG.HUD_VISIBLE_TABS);
  frame.tabScrollOffset = Math.max(0, Math.min(maxOffset, (frame.tabScrollOffset || 0) + delta));
  renderPersistentHUD(ctx.screen);
  renderFrameTabBars(ctx.screen);
}

export function moveTabInActiveFrame(delta: number): void {
  const ctx = getActiveTreeContext();
  const frame = findFrameById(ctx.root, ctx.activeFrameId);
  if (!frame || frame.tabs.length < 2) return;

  const from = frame.activeTab;
  const to = (from + delta + frame.tabs.length) % frame.tabs.length;
  const item = frame.tabs.splice(from, 1)[0];
  frame.tabs.splice(to, 0, item);
  frame.activeTab = to;
  normalizeFrameTabsAndScroll(frame);
  renderPersistentHUD(ctx.screen);
  renderFrameTabBars(ctx.screen);
}

/**
 * Shade / unshade (roll up / restore) the current window (Alt+Z or Alt+Shift+S).
 */
export function toggleShadeFocusedWindow(): void {
  const win = getActiveContextWindow();
  if (!win) return;
  const h = registerWindow(win);
  if (!h) return;

  if (STATE.shaded.has(h)) {
    STATE.shaded.delete(h);
  } else {
    STATE.shaded.add(h);
  }
  if (STATE.windows[h]) {
    STATE.windows[h].lastAppliedRect = null;
  }
  applyLayout(currentScreen(), { forceResize: true, raiseActive: true, focusActive: true });
}

export function toggleMaximizeFrameDirection(dir: SplitDirection): void {
  const fl = getFocusedFloatingWindow();
  if (fl && STATE.windows[fl.hash]) {
    const meta = STATE.windows[fl.hash];
    let liveRect: Rectangle | null = null;
    try {
      liveRect = fl.win.frame();
    } catch (e) {}
    const baseRect =
      STATE.shaded.has(fl.hash) && meta.floatRect
        ? meta.floatRect
        : liveRect || meta.floatRect;
    if (!baseRect) return;

    const ss = getScreenState(fl.screen);
    const svf = fl.screen.flippedVisibleFrame();
    const bounds = ss ? getEffectivePhysicalBounds(ss, svf, fl.screen) : svf;
    const g = CONFIG.GAP;
    const nextRect: Rectangle = {
      x: Math.round(baseRect.x),
      y: Math.round(baseRect.y),
      width: Math.round(baseRect.width),
      height: Math.round(baseRect.height),
    };

    if (dir === 'v') {
      if (meta.floatMaxH) {
        nextRect.x = meta.floatMaxH.x;
        nextRect.width = meta.floatMaxH.width;
        meta.floatMaxH = null;
      } else {
        meta.floatMaxH = { x: nextRect.x, width: nextRect.width };
        nextRect.x = Math.round(bounds.x + g);
        nextRect.width = Math.max(120, Math.round(bounds.width - g * 2));
      }
    } else {
      if (STATE.shaded.has(fl.hash)) {
        STATE.shaded.delete(fl.hash);
      }
      if (meta.floatMaxV) {
        nextRect.y = meta.floatMaxV.y;
        nextRect.height = meta.floatMaxV.height;
        meta.floatMaxV = null;
      } else {
        meta.floatMaxV = { y: nextRect.y, height: nextRect.height };
        nextRect.y = Math.round(bounds.y + g);
        nextRect.height = Math.max(80, Math.round(bounds.height - g * 2));
      }
    }

    applyFloatingRect(fl.win, fl.hash, nextRect);
    renderPersistentHUD(fl.screen);
    renderFrameTabBars(fl.screen);
    return;
  }

  const ctx = getActiveTreeContext();
  const frame = findFrameById(ctx.root, ctx.activeFrameId);
  if (!frame) return;

  if (dir === 'v') {
    frame.maxH = !frame.maxH;
  } else {
    frame.maxV = !frame.maxV;
  }

  for (const h of frame.tabs) {
    if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
  }

  applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
}

export function toggleTagFocusedWindow(): void {
  let win = Window.focused();
  if (!isManageableWindow(win)) {
    win = getActiveContextWindow();
  }
  if (!win) return;
  const h = registerWindow(win);
  if (!h) return;

  const loc = findWindowLocation(h);
  if (loc && loc.type !== 'floating') {
    loc.frame.activeTab = loc.tabIndex;
    normalizeFrameTabsAndScroll(loc.frame);
    if (loc.type === 'scratchpad') {
      loc.screenState.scratchpad.activeFrameId = loc.frame.id;
    } else {
      loc.workspace.activeFrameId = loc.frame.id;
    }
  }

  const isNowTagged = !STATE.tagged.has(h);
  if (isNowTagged) {
    STATE.tagged.add(h);
  } else {
    STATE.tagged.delete(h);
  }

  renderPersistentHUD();
  renderFrameTabBars();
  notifyToast(
    `${isNowTagged ? '🏷 Tagged' : 'Untagged'} ${getWindowShortName(h).slice(0, 18)} (${
      STATE.tagged.size
    } tagged)`,
    1.1
  );
}

export function clearAllTags(): void {
  STATE.tagged.clear();
  renderPersistentHUD();
  renderFrameTabBars();
  notifyToast('Cleared all window tags', 1.0);
}

export function attachTaggedWindowsToActiveFrame(): void {
  if (STATE.tagged.size === 0) {
    notifyToast(`No tagged windows to attach (press ${META_LABEL}+T to tag)`, 1.3);
    return;
  }
  const ctx = getActiveTreeContext();
  const targetFrame = findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root)[0];
  if (!targetFrame) return;

  const taggedList = Array.from(STATE.tagged);
  const affectedSourceFrames = new Set<FrameNode>();
  let attachedCount = 0;

  for (const rawHash of taggedList) {
    const h = Number(rawHash);
    const meta = STATE.windows[h];
    if (meta && meta.win) {
      const prevLoc = findWindowLocation(h);
      if (prevLoc && prevLoc.type !== 'floating' && prevLoc.frame.id !== targetFrame.id) {
        affectedSourceFrames.add(prevLoc.frame);
      }
      detachWindowEverywhere(h);
      if (!targetFrame.tabs.includes(h)) {
        targetFrame.tabs.push(h);
      }
      meta.lastAppliedRect = null;
      attachedCount++;
    }
    STATE.tagged.delete(rawHash);
    STATE.tagged.delete(h);
  }
  STATE.tagged.clear();

  if (attachedCount > 0) {
    targetFrame.activeTab = targetFrame.tabs.length - 1;
    normalizeFrameTabsAndScroll(targetFrame);
    ctx.activeFrameId = targetFrame.id;
  }

  for (const h of targetFrame.tabs) {
    if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
  }
  for (const sf of affectedSourceFrames) {
    normalizeFrameTabsAndScroll(sf);
    for (const h of sf.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
  }

  applyLayout(ctx.screen, {
    forceResize: true,
    raiseAll: true,
    raiseActive: true,
    focusActive: true,
  });
  notifyToast(
    `Attached ${attachedCount} tagged window${attachedCount > 1 ? 's' : ''} → ${targetFrame.id}`,
    1.2
  );
}

export function toggleScratchpad(): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;
  const sp = ss.scratchpad;

  if (!sp.visible || !sp.focused) {
    // Remember if Scratchpad was opened from a native full-screen Space
    let openedFromFs: { screenId: string; spaceHash: number } | null = null;
    try {
      const curSpace = scr.currentSpace();
      if (curSpace && curSpace.isFullScreen()) {
        const spaceHash = Number(curSpace.hash()) || 0;
        if (spaceHash) {
          if (!STATE.fullScreenSpaces.has(spaceHash)) {
            const app = App.focused();
            const fw = Window.focused() || (app ? app.mainWindow() : null);
            if (fw) recordFullScreenSpace(curSpace, fw, scr);
          }
          openedFromFs = { screenId: scr.identifier(), spaceHash };
        }
      }
    } catch (e) {}

    STATE.scratchpadReturnFs = openedFromFs;
    sp.visible = true;
    sp.focused = true;
    applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
    return;
  }

  // Sync activeTab & native macOS tabs before hiding Scratchpad (preserves selected native tab)
  syncActiveTabFromFocusedWindow();
  syncNativeTabsInFrames(getLeafFrames(sp.root));

  // Closing Scratchpad: if it was opened from a native full-screen app that still exists, return to it
  const returnFs = STATE.scratchpadReturnFs;
  STATE.scratchpadReturnFs = null;
  sp.visible = false;
  sp.focused = false;

  if (returnFs && returnFs.screenId === scr.identifier()) {
    const fsTarget = getFullScreenTargetsForScreen(scr).find((t) => t.spaceHash === returnFs.spaceHash);
    if (fsTarget) {
      applyLayout(scr, { forceResize: true, raiseActive: false, focusActive: false });
      if (focusFullScreenTarget(fsTarget, scr)) {
        return;
      }
    }
  }

  applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
}

export function moveFocusedWindowToOrFromScratchpad(): void {
  const win = getActiveContextWindow();
  if (!win) return;
  const h = registerWindow(win);
  if (!h) return;
  const scr = win.screen() || currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;
  const loc = findWindowLocation(h);

  if (loc && loc.type === 'scratchpad') {
    const ws = getActiveWorkspace(ss);
    const targetFrame = findFrameById(ws.root, ws.activeFrameId) || getLeafFrames(ws.root)[0];
    if (targetFrame) {
      attachWindowToFrame(win, targetFrame);
      notifyToast(`Moved ${getWindowShortName(h).slice(0, 18)} → ${ws.name} (${targetFrame.id})`, 1.2);
    }
  } else {
    const sp = ss.scratchpad;
    const spFrame = findFrameById(sp.root, sp.activeFrameId) || getLeafFrames(sp.root)[0];
    if (spFrame) {
      attachWindowToFrame(win, spFrame);
      notifyToast(`Moved ${getWindowShortName(h).slice(0, 18)} → Scratchpad (${spFrame.id})`, 1.2);
    }
  }
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
}

export function toggleFloatFocusedWindow(): void {
  const win = getActiveContextWindow();
  if (!win) return;
  const h = registerWindow(win);
  if (!h) return;
  const scr = win.screen() || currentScreen();
  if (!scr) return;

  if (STATE.floating.has(h)) {
    if (STATE.windows[h]) {
      STATE.windows[h].floatMaxH = null;
      STATE.windows[h].floatMaxV = null;
    }
    const ctx = getActiveTreeContext(scr);
    const frame = findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root)[0];
    if (frame) {
      attachWindowToFrame(win, frame);
      notifyToast(`Tiled ${getWindowShortName(h).slice(0, 18)} → ${frame.id}`, 1.1);
    }
    applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
  } else {
    detachWindowEverywhere(h);
    STATE.floating.add(h);
    const ss = getScreenState(scr);
    if (ss && STATE.windows[h] && !STATE.windows[h].lastPlacement) {
      STATE.windows[h].lastPlacement = {
        screenId: ss.screenId,
        isScratchpad: Boolean(ss.scratchpad.visible && ss.scratchpad.focused),
        wsIndex: ss.activeWsIndex,
        frameId: '',
      };
    }
    const svf = scr.flippedVisibleFrame();
    const defaultFloatRect: Rectangle = {
      x: Math.round(svf.x + svf.width * 0.18),
      y: Math.round(svf.y + svf.height * 0.15),
      width: Math.round(svf.width * 0.64),
      height: Math.round(svf.height * 0.68),
    };
    const floatRect = resolveRuleFloatRectForHash(h, scr, defaultFloatRect) || defaultFloatRect;
    STATE.windows[h].floatRect = floatRect;
    try {
      win.setFrame(floatRect);
      win.raise();
    } catch (e) {}
    notifyToast(`Floating ${getWindowShortName(h).slice(0, 18)}`, 1.1);
    renderPersistentHUD(scr);
    renderFrameTabBars(scr);
  }
}

function jumpToUrgentWindow(
  targetHash: number,
  reason: UrgentReason,
  remaining: number,
  isAutoJump: boolean
): void {
  STATE.urgent.delete(targetHash);
  const meta = STATE.windows[targetHash];
  if (!meta || !meta.win) {
    if (!isAutoJump && remaining > 0) jumpToNextUrgent();
    return;
  }

  // Handle minimized windows if needed
  const minIdx = STATE.minimized.findIndex((m) => m.hash === targetHash);
  if (minIdx >= 0) {
    STATE.minimized.splice(minIdx, 1);
    try {
      meta.win.unminimize();
    } catch (e) {}
  }

  const loc = findWindowLocation(targetHash);
  let targetScr = currentScreen();
  if (loc && loc.type !== 'floating') {
    targetScr =
      Screen.all().find((s) => s.identifier() === loc.screenState.screenId) || targetScr;
  } else if (meta.lastPlacement?.screenId) {
    targetScr =
      Screen.all().find((s) => s.identifier() === meta.lastPlacement!.screenId) || targetScr;
  }
  if (!targetScr) return;
  const ss = getScreenState(targetScr);
  if (!ss) return;

  cancelPendingFocusAssert();
  setEventGuard(260);

  if (loc && loc.type === 'scratchpad') {
    ss.scratchpad.visible = true;
    ss.scratchpad.focused = true;
    ss.scratchpad.activeFrameId = loc.frame.id;
    loc.frame.activeTab = loc.tabIndex;
    normalizeFrameTabsAndScroll(loc.frame);
    recordWindowFocus(targetHash);
    applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  } else if (loc && loc.type === 'workspace') {
    ss.scratchpad.focused = false;
    const matchingVm = ss.virtualMonitors.find(
      (v) => v.visible && v.wsIndex === loc.workspace.index
    );
    if (matchingVm) {
      ss.activeVirtualMonitorId = matchingVm.id;
      ss.lastVirtualMonitorId = matchingVm.id;
    } else {
      ss.activeVirtualMonitorId = null;
      if (ss.activeWsIndex !== loc.workspace.index) {
        ss.prevWsIndex = ss.activeWsIndex;
        ss.activeWsIndex = loc.workspace.index;
      }
    }
    loc.workspace.activeFrameId = loc.frame.id;
    loc.frame.activeTab = loc.tabIndex;
    normalizeFrameTabsAndScroll(loc.frame);
    recordWindowFocus(targetHash);
    applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    if (loc.workspace.floating) {
      focusWindowReliably(meta.win);
    }
  } else {
    const lp = meta.lastPlacement;
    if (lp && !lp.isScratchpad && ss.workspaces[lp.wsIndex]) {
      ss.scratchpad.focused = false;
      ss.activeVirtualMonitorId = null;
      ss.activeWsIndex = lp.wsIndex;
    }
    unparkWindow(targetHash);
    recordWindowFocus(targetHash);
    applyLayout(targetScr, { forceResize: false, raiseAll: false, raiseActive: false, focusActive: false });
    focusWindowReliably(meta.win);
  }

  if (!(isAutoJump && reason === 'activate')) {
    const reasonTag = reason === 'activate' ? 'Demand' : reason === 'spawn' ? 'Spawn' : 'Title';
    const prefix = isAutoJump ? '⚡ Auto' : '⚡';
    const moreTag = remaining > 0 ? ` (+${remaining} more)` : '';
    notifyToast(`${prefix} [${reasonTag}] ${getWindowShortName(targetHash).slice(0, 22)}${moreTag}`, 1.2);
  }
}

registerUrgentAutoJumpHandler((hash, reason) => {
  jumpToUrgentWindow(hash, reason, STATE.urgent.size, true);
});

/**
 * Jumps to the next urgent/demanding window (`META+O` in fakeNotionWM, `META+I` in herbstluftwm).
 * Clears the visited window from the queue so repeated presses visit each urgent window in turn.
 */
export function jumpToNextUrgent(): void {
  pruneStaleUrgentWindows();
  if (STATE.urgent.size === 0) {
    notifyToast('No urgent / demanding windows', 1.1);
    return;
  }

  const first = STATE.urgent.entries().next();
  if (first.done || !first.value) return;
  const [targetHash, entry] = first.value;
  STATE.urgent.delete(targetHash);
  jumpToUrgentWindow(targetHash, entry.reason, STATE.urgent.size, false);
}
