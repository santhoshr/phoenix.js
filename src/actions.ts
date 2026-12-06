import { CONFIG, META_LABEL } from './config';
import { notifyToast, renderFrameTabBars, renderPersistentHUD } from './hud';
import { applyLayout, computeFrameClientRects, getWindowTargetRect, unparkWindow } from './layout';
import {
  STATE,
  createFrameNode,
  currentScreen,
  getActiveTreeContext,
  getActiveWorkspace,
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
  SplitDirection,
  SplitNode,
  TreeContext,
  WindowLocationScratchpad,
  WindowLocationWorkspace,
} from './types/wm';

/**
 * Split current frame horizontally ('h' -> Top/Bottom) or vertically ('v' -> Left/Right).
 * Keeps existing tabs in the current frame (`firstFrame`), resizes all windows in the group
 * to the new split size, and STAYS in the current frame (`firstFrame`) without switching!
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

  // Keep all existing tabs and scroll state in firstFrame
  firstFrame.tabs = target.tabs.slice();
  firstFrame.activeTab = target.activeTab;
  firstFrame.tabScrollOffset = target.tabScrollOffset || 0;
  for (const h of firstFrame.tabs) {
    if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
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

  // Stay in the current frame (firstFrame)!
  ctx.activeFrameId = firstFrame.id;
  applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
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
  const targetWsIndex = ctx.screenState.activeWsIndex;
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

export function cycleFrameFocus(delta: number): void {
  const ctx = getActiveTreeContext();
  const frames = getLeafFrames(ctx.root);
  if (frames.length === 0) return;

  const currentWin = Window.focused() || getActiveContextWindow();
  const originWinHash = currentWin ? registerWindow(currentWin) : null;
  if (originWinHash) recordWindowFocus(originWinHash);

  const idx = frames.findIndex((f) => f.id === ctx.activeFrameId);
  const nextIdx = (idx + delta + frames.length) % frames.length;
  const nextFrame = frames[nextIdx];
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
    applyLayout(ctx.screen, {
      forceResize: false,
      raiseActive: true,
      focusActive: true,
    });
  }
}

/**
 * Switches active tab inside current frame (META+A/S/D/F or META+./,)
 * and scrolls the horizontal `< ... >` tab bar vim-style so the active tab is visible & highlighted.
 * Selecting the already-active tab alternates back to the previously focused tab in the current workspace.
 */
export function switchTabInActiveFrame(indexOrDelta: number, isRelative: boolean): void {
  const ctx = getActiveTreeContext();
  const frame = findFrameById(ctx.root, ctx.activeFrameId);
  if (!frame) return;

  frame.tabs = frame.tabs.filter((h) => Boolean(STATE.windows[h] && STATE.windows[h].win));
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

  // Pressing the shortcut for the already-active tab alternates to the previously focused tab in this workspace
  if (targetIdx === frame.activeTab) {
    const prevLoc = findPreviousTabInCurrentContext(ctx, currentHash);
    if (!prevLoc) return;
    targetFrame = prevLoc.frame;
    targetTabIdx = prevLoc.tabIndex;
    ctx.activeFrameId = targetFrame.id;
  }

  STATE.armedEmptyFrame = null;
  targetFrame.activeTab = targetTabIdx;
  normalizeFrameTabsAndScroll(targetFrame);

  // Immediately focus & raise the selected tab (including Tab 1 / index 0)
  const activeHash = targetFrame.tabs[targetFrame.activeTab];
  const activeMeta = STATE.windows[activeHash];
  if (activeMeta && activeMeta.win) {
    recordWindowFocus(activeHash);
    setEventGuard(220);
    const rects = computeFrameRects(ctx.root, ctx.bounds, CONFIG.GAP);
    const baseRect = rects[targetFrame.id];
    if (baseRect) {
      const effRect = getEffectiveFrameRect(targetFrame, baseRect, ctx.bounds, CONFIG.GAP);
      const clientRects = computeFrameClientRects(targetFrame, effRect);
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
    try {
      activeMeta.win.focus();
      activeMeta.win.raise();
    } catch (e) {}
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
    const floatRect: Rectangle = {
      x: Math.round(svf.x + svf.width * 0.18),
      y: Math.round(svf.y + svf.height * 0.15),
      width: Math.round(svf.width * 0.64),
      height: Math.round(svf.height * 0.68),
    };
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
