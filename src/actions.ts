import { CONFIG, META_LABEL } from './config';
import { dlog, fmtCtx, fmtWin } from './debug';
import { applyFloatingRect, getFocusedFloatingWindow } from './herbstluftwm';
import { notifyToast, renderFrameTabBars, renderPersistentHUD } from './hud';
import {
  applyLayout,
  cancelPendingFocusAssert,
  computeFrameClientRects,
  focusWindowReliably,
  getFloatingFrameTabTargetRect,
  getWindowTargetRect,
  parkWindow,
  unparkWindow,
} from './layout';
import { resolveRuleFloatRectForHash } from './rules';
import { clampRestoreRectToConnectedScreens } from './restoreLedger';
import { pruneStaleUrgentWindows, registerUrgentAutoJumpHandler } from './urgent';
import {
  STATE,
  boxToRect,
  createFloatingFrameNode,
  createFrameNode,
  currentScreen,
  ensureContainerFloatingFrames,
  ensureContextFloatingFrames,
  getActiveTreeContext,
  getActiveWorkspace,
  getContainerFloatingFrames,
  getContextFloatingFrames,
  getEffectivePhysicalBounds,
  getFocusedVirtualMonitor,
  getScreenState,
  getVisibleWorkspaceIndices,
  isEventGuarded,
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
  attachWindowToTargetContainer,
  computeReducedFloatRect,
  detachWindowEverywhere,
  ensureFloatingClientPseudotileDefault,
  findExistingRegisteredHash,
  findWindowLocation,
  getWindowShortName,
  IGNORED_BUNDLE_IDS,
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
  WindowLocationFloatingFrame,
  WindowLocationScratchpad,
  WindowLocationWorkspace,
  WindowPlacement,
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
    ctx.activeFloatingFrameId = null;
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
    ctx.activeFloatingFrameId = null;
    applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
  }
}

export function findFocusedFloatingFrameInContext(ctx: TreeContext | null | undefined): FrameNode | null {
  if (!ctx) return null;
  const floatFrames = getContextFloatingFrames(ctx);
  if (floatFrames.length === 0) return null;
  const activeFloatId = ctx.isScratchpad
    ? ctx.screenState.scratchpad.activeFloatingFrameId
    : ctx.workspace?.activeFloatingFrameId;
  if (activeFloatId) {
    const byId = floatFrames.find((ff) => ff.id === activeFloatId && ff.tabs.length > 0);
    if (byId) return byId;
  }

  // Fallback: if no empty/armed tiled frame is holding virtual focus, trust OS Window.focused()
  // so clicking during event-guard, Cmd+Tab, or rule-floated windows still resolves the focused floating frame.
  const activeTiled = findFrameById(ctx.root, ctx.activeFrameId);
  const isArmed = Boolean(STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === ctx.activeFrameId);
  const isFloatingContainer = ctx.isScratchpad
    ? Boolean(ctx.screenState.scratchpad.floating)
    : Boolean(ctx.workspace && ctx.workspace.floating);
  if (!isArmed && ((activeTiled && activeTiled.tabs.length > 0) || isFloatingContainer || !activeTiled)) {
    try {
      const fw = Window.focused();
      if (fw) {
        const fh = registerWindow(fw);
        if (fh) {
          const match = floatFrames.find((ff) => ff.tabs.includes(fh));
          if (match) {
            if (ctx.isScratchpad) {
              ctx.screenState.scratchpad.activeFloatingFrameId = match.id;
            } else if (ctx.workspace) {
              ctx.workspace.activeFloatingFrameId = match.id;
            }
            return match;
          }
        }
      }
    } catch (e) {}
  }
  return null;
}

export function resolveActiveActionFrame(
  ctx: TreeContext | null | undefined
): { frame: FrameNode; isFloating: boolean } | null {
  if (!ctx) return null;
  const ff = findFocusedFloatingFrameInContext(ctx);
  if (ff) {
    return { frame: ff, isFloating: true };
  }
  const tiled = findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root)[0];
  return tiled ? { frame: tiled, isFloating: false } : null;
}

/**
 * Destroy/close current split frame (Alt+X).
 * Merges any tabs in the closed frame into the sibling split frame.
 * When focused inside a grouped floating frame, merges its tabs back into the tiled frame.
 */
export function destroyActiveFrame(): void {
  const ctx = getActiveTreeContext();
  const focusedFloatFrame = STATE.fakeNotionWM ? findFocusedFloatingFrameInContext(ctx) : null;
  if (focusedFloatFrame) {
    const container = ctx.isScratchpad ? ctx.screenState.scratchpad : ctx.workspace;
    const recipient = findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root)[0];
    if (recipient) {
      const tabsToMove = [...focusedFloatFrame.tabs];
      for (const h of tabsToMove) {
        STATE.floating.delete(h);
        STATE.pseudotiled.delete(h);
        if (!recipient.tabs.includes(h)) recipient.tabs.push(h);
        if (STATE.windows[h]) {
          STATE.windows[h].floatMaxH = null;
          STATE.windows[h].floatMaxV = null;
          STATE.windows[h].pseudoFloatRect = null;
          STATE.windows[h].returnPlacement = null;
          STATE.windows[h].lastAppliedRect = null;
        }
        STATE.tagged.delete(h);
      }
      recipient.activeTab = Math.max(0, recipient.tabs.length - 1);
      normalizeFrameTabsAndScroll(recipient);
      ctx.activeFrameId = recipient.id;
    }
    ctx.activeFloatingFrameId = null;
    if (container && container.floatingFrames) {
      container.floatingFrames = container.floatingFrames.filter((f) => f.id !== focusedFloatFrame.id);
    }
    applyLayout(ctx.screen, { forceResize: true, raiseActive: true, focusActive: true });
    notifyToast(`Merged floating group ${focusedFloatFrame.id} → ${recipient ? recipient.id : 'tiled'}`, 1.2);
    return;
  }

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
      if (targetNode && targetNode.tabs.length > 0) {
        const rects = computeFrameRects(ctx.root, ctx.bounds, CONFIG.GAP);
        const sourceRect = getEffectiveFrameRect(
          targetNode,
          rects[targetNode.id] || ctx.bounds,
          ctx.bounds,
          CONFIG.GAP
        );
        const reducedRect = computeReducedFloatRect(sourceRect);
        const ff = createFloatingFrameNode(reducedRect);
        ff.tabs = [...targetNode.tabs];
        ff.activeTab = targetNode.activeTab;
        normalizeFrameTabsAndScroll(ff);
        targetNode.tabs = [];
        targetNode.activeTab = 0;
        normalizeFrameTabsAndScroll(targetNode);
        ensureContainerFloatingFrames(ctx.workspace).push(ff);
        for (const h of ff.tabs) {
          STATE.floating.add(h);
          if (STATE.windows[h]) {
            let customPseudoRect: Rectangle | null = null;
            if (
              STATE.pseudotiled.has(h) &&
              STATE.windows[h].floatRect &&
              STATE.windows[h].floatRect!.width >= 100 &&
              STATE.windows[h].floatRect!.height >= 60 &&
              (STATE.windows[h].floatRect!.width < sourceRect.width * 0.95 ||
                STATE.windows[h].floatRect!.height < sourceRect.height * 0.95)
            ) {
              customPseudoRect = { ...STATE.windows[h].floatRect! };
            }
            ensureFloatingClientPseudotileDefault(
              STATE.windows[h].win,
              h,
              ff,
              customPseudoRect || reducedRect
            );
            STATE.windows[h].floatRect = { ...ff.floatRect! };
            STATE.windows[h].lastAppliedRect = null;
            STATE.windows[h].lastPlacement = {
              screenId: ctx.screenState.screenId,
              isScratchpad: false,
              wsIndex: ctx.workspace.index,
              frameId: ff.id,
            };
          } else {
            STATE.pseudotiled.add(h);
          }
        }
        ctx.workspace.activeFloatingFrameId = ff.id;
        applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
        notifyToast(
          `${ctx.workspace.name}: Last frame → Floating group ${ff.id} (${ff.tabs.length} tab${
            ff.tabs.length === 1 ? '' : 's'
          })`,
          1.4
        );
        return;
      }
      ctx.workspace.activeFloatingFrameId = null;
      applyLayout(ctx.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast(`${ctx.workspace.name}: Last frame closed → Floating mode`, 1.4);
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
  ctx.activeFloatingFrameId = null;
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
    const ffList = ensureContainerFloatingFrames(ws);
    for (const h of allHashes) {
      const meta = STATE.windows[h];
      const fRect = meta?.floatRect || {
        x: Math.round(scr.flippedVisibleFrame().x + scr.flippedVisibleFrame().width * 0.18),
        y: Math.round(scr.flippedVisibleFrame().y + scr.flippedVisibleFrame().height * 0.15),
        width: Math.round(scr.flippedVisibleFrame().width * 0.64),
        height: Math.round(scr.flippedVisibleFrame().height * 0.68),
      };
      const ff = createFloatingFrameNode(fRect, h);
      ffList.push(ff);
      STATE.floating.add(h);
      ensureFloatingClientPseudotileDefault(meta?.win, h, ff, fRect);
      if (meta) {
        meta.floatRect = { ...fRect };
        meta.lastPlacement = {
          screenId: ss.screenId,
          isScratchpad: false,
          wsIndex: ws.index,
          frameId: ff.id,
        };
      }
    }
    rootFrame.tabs = [];
    ws.root = rootFrame;
    ws.activeFrameId = rootFrame.id;
    ws.activeFloatingFrameId = null;
    ws.zoomed = false;
    ws.floating = false;
    STATE.armedEmptyFrame = {
      frameId: rootFrame.id,
      originWinHash: focusedHash,
      timestamp: nowMs(),
    };

    applyLayout(scr, { forceResize: false, raiseAll: false, raiseActive: false, focusActive: false });
    const existingFloatCount = getContainerFloatingFrames(ws).length;
    notifyToast(
      existingFloatCount > 0
        ? `${ws.name}: Created frame ${rootFrame.id} (${existingFloatCount} floating group${existingFloatCount > 1 ? 's' : ''})`
        : `${ws.name}: Created root frame ${rootFrame.id}`,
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
  ws.activeFloatingFrameId = null;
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
): WindowLocationWorkspace | WindowLocationScratchpad | WindowLocationFloatingFrame | null {
  if (!ctx) return null;
  const targetScreenId = ctx.screenState.screenId;
  const targetWsIndex = ctx.workspace ? ctx.workspace.index : ctx.screenState.activeWsIndex;
  for (const h of STATE.focusHistory) {
    if (excludeHash !== null && excludeHash !== undefined && h === excludeHash) continue;
    if (!STATE.windows[h] || !STATE.windows[h].win) continue;
    const loc = findWindowLocation(h);
    if (!loc) continue;
    if (ctx.isScratchpad) {
      if (
        (loc.type === 'scratchpad' || (loc.type === 'floating_frame' && loc.isScratchpad)) &&
        loc.screenState.screenId === targetScreenId
      ) {
        return loc;
      }
    } else {
      if (
        (loc.type === 'workspace' || (loc.type === 'floating_frame' && !loc.isScratchpad)) &&
        loc.screenState.screenId === targetScreenId &&
        loc.workspace &&
        loc.workspace.index === targetWsIndex
      ) {
        return loc;
      }
    }
  }
  return null;
}

function isLiveFocusedWindowEligible(fw: Window | null | undefined): boolean {
  if (!fw) return false;
  try {
    if (!fw.isVisible() || fw.isMinimized()) return false;
    const app = fw.app();
    if (!app || app.isHidden() || app.isTerminated()) return false;
    const bid = app.bundleIdentifier();
    if (bid && IGNORED_BUNDLE_IDS.has(bid)) return false;
    const appName = app.name();
    if (appName && appName.trim().toLowerCase() === 'phoenix-hlwm-bg') return false;
    if (fw.isFullScreen()) return true;

    const fh = findExistingRegisteredHash(fw);
    if (fh !== null) {
      if (STATE.parked.has(fh)) return false;
      const loc = findWindowLocation(fh);
      if (loc) {
        if (loc.type === 'workspace') {
          return getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index);
        }
        if (loc.type === 'scratchpad') {
          return Boolean(loc.screenState.scratchpad.visible);
        }
        if (loc.type === 'floating_frame') {
          if (loc.isScratchpad) return Boolean(loc.screenState.scratchpad.visible);
          return Boolean(
            loc.workspace && getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index)
          );
        }
        return true;
      }
      if (STATE.floating.has(fh)) return true;
    }

    // Untracked/unmanaged window (e.g. manage=off rule, dialog, Settings, native tab):
    // require isNormal() so Finder desktop backdrop or helper overlays are never targeted.
    return Boolean(fw.isNormal());
  } catch (e) {
    return false;
  }
}

export function getActiveContextWindow(): Window | undefined {
  const ctx = getActiveTreeContext();
  const isArmedEmpty = Boolean(
    STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === ctx.activeFrameId
  );
  const guarded = isEventGuarded();

  // Outside an active WM event guard, live OS Window.focused() is authoritative for any
  // visible, unparked window (tiled, floating, or unmanaged) — preventing stale frame.activeTab
  // or activeFrameId drift (e.g. after guarded clicks or appDidActivate without windowDidFocus)
  // from targeting a different window/app in grid/split layouts.
  if (!isArmedEmpty && !guarded) {
    try {
      const fw = Window.focused();
      if (fw && isLiveFocusedWindowEligible(fw)) {
        return fw;
      }
    } catch (e) {}
  }

  // During a WM event guard (rapid keyboard focus hop -> immediate action), prefer a
  // just-focused standalone floating window before falling back to the frame model.
  if (!isArmedEmpty && guarded) {
    const historyTop = STATE.focusHistory.length > 0 ? STATE.focusHistory[0] : null;
    if (
      historyTop &&
      STATE.floating.has(historyTop) &&
      !STATE.parked.has(historyTop) &&
      STATE.windows[historyTop]?.win
    ) {
      return STATE.windows[historyTop].win;
    }
  }

  const ff = findFocusedFloatingFrameInContext(ctx);
  if (ff && ff.tabs.length > 0) {
    normalizeFrameTabsAndScroll(ff);
    const h = ff.tabs[ff.activeTab];
    if (STATE.windows[h] && STATE.windows[h].win) {
      return STATE.windows[h].win;
    }
  }

  if (!isArmedEmpty) {
    try {
      const fw = Window.focused();
      if (fw) {
        const fh = findExistingRegisteredHash(fw) ?? registerWindow(fw);
        if (fh && STATE.floating.has(fh) && !STATE.parked.has(fh)) {
          return fw;
        }
      }
    } catch (e) {}
  }

  const frame = findFrameById(ctx.root, ctx.activeFrameId);
  if (frame && frame.tabs.length > 0) {
    normalizeFrameTabsAndScroll(frame);
    const h = frame.tabs[frame.activeTab];
    if (STATE.windows[h] && STATE.windows[h].win) {
      return STATE.windows[h].win;
    }
  }

  try {
    const fw = Window.focused();
    if (fw && isLiveFocusedWindowEligible(fw)) {
      return fw;
    }
  } catch (e) {}
  return undefined;
}

export function getContextFloatingHashes(ctx: TreeContext): number[] {
  const out: number[] = [];
  const groupedHashes = new Set<number>();
  for (const ff of getContextFloatingFrames(ctx)) {
    normalizeFrameTabsAndScroll(ff);
    for (const gh of ff.tabs) groupedHashes.add(gh);
    if (ff.tabs.length > 0) {
      const ah = ff.tabs[ff.activeTab];
      if (ah && STATE.windows[ah]?.win && !STATE.parked.has(ah)) {
        out.push(ah);
      }
    }
  }
  const targetScreenId = ctx.screenState.screenId;
  const targetWsIndex = ctx.workspace ? ctx.workspace.index : ctx.screenState.activeWsIndex;
  for (const h of STATE.floating) {
    if (groupedHashes.has(h)) continue;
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
  ctx.activeFloatingFrameId = null;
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

export function focusResolvedFloatingWindow(ctx: TreeContext, targetHash: number): void {
  const meta = STATE.windows[targetHash];
  if (!meta || !meta.win) return;
  const loc = findWindowLocation(targetHash);
  ctx.activeFloatingFrameId = loc && loc.type === 'floating_frame' ? loc.frame.id : null;
  STATE.armedEmptyFrame = null;
  cancelPendingFocusAssert();
  recordWindowFocus(targetHash);
  setEventGuard(220);
  focusWindowReliably(meta.win);
  if (STATE.fakeNotionWM && STATE.desktopBg) {
    applyLayout(ctx.screen, { forceResize: false, raiseActive: false, focusActive: false });
  } else {
    renderPersistentHUD(ctx.screen);
    renderFrameTabBars(ctx.screen);
  }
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
  const floatingHashes = getContextFloatingHashes(ctx);
  const forward = delta >= 0;
  const activeFf = findFocusedFloatingFrameInContext(ctx);
  if (
    (!ctx.isScratchpad && ctx.workspace && ctx.workspace.floating) ||
    (ctx.isScratchpad && ctx.screenState.scratchpad.floating)
  ) {
    if (floatingHashes.length > 1 && activeFf) {
      const activeFfHash = activeFf.tabs[activeFf.activeTab];
      const idx = floatingHashes.indexOf(activeFfHash);
      if (idx >= 0) {
        const nextHash = floatingHashes[(idx + (forward ? 1 : -1) + floatingHashes.length) % floatingHashes.length];
        focusResolvedFloatingWindow(ctx, nextHash);
        return;
      }
    }
    switchTabInActiveFrame(delta, true);
    return;
  }

  const currentWin = Window.focused() || getActiveContextWindow();
  const originWinHash = currentWin ? registerWindow(currentWin) : null;
  if (originWinHash) recordWindowFocus(originWinHash);

  const isArmedEmpty = Boolean(
    STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === ctx.activeFrameId
  );
  let curFloatIdx = -1;
  if (activeFf && activeFf.tabs.length > 0) {
    curFloatIdx = floatingHashes.indexOf(activeFf.tabs[activeFf.activeTab]);
  } else if (!isArmedEmpty && originWinHash !== null && floatingHashes.includes(originWinHash)) {
    const loc = findWindowLocation(originWinHash);
    if (!loc || loc.type === 'floating') {
      curFloatIdx = floatingHashes.indexOf(originWinHash);
    }
  }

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

  if (findFocusedFloatingFrameInContext(ctx)) {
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
  // Faithful herbstluftwm cycle_frame: leaf frames only, tree-traversal order,
  // modulo wrap; never touches floats, never changes within-frame selection.
  // (Float-inclusive ordered cycling lives in cycle_all.)
  let ctx = getActiveTreeContext();
  try {
    const fw = Window.focused();
    const fscr = fw ? fw.screen() : null;
    if (fscr) ctx = getActiveTreeContext(fscr);
  } catch (e) {}
  const frames = getLeafFrames(ctx.root);
  if (frames.length === 0) return;

  let curIdx = frames.findIndex((f) => f.id === ctx.activeFrameId);
  try {
    const fw = Window.focused();
    const fh = fw ? findExistingRegisteredHash(fw) : null;
    const floc = fh !== null ? findWindowLocation(fh) : null;
    if (
      floc &&
      (floc.type === 'workspace' || floc.type === 'scratchpad') &&
      floc.screenState === ctx.screenState
    ) {
      const oi = frames.findIndex((f) => f.id === floc.frame.id);
      if (oi >= 0) curIdx = oi;
    }
  } catch (e) {}
  if (curIdx < 0) curIdx = 0;
  const next = frames[(((curIdx + delta) % frames.length) + frames.length) % frames.length];
  let originWinHash: number | null = null;
  try {
    const fw = Window.focused();
    if (fw) originWinHash = findExistingRegisteredHash(fw);
  } catch (e) {}
  dlog('cycle', () => `cycle_frame ${fmtCtx(ctx)} ${frames[curIdx].id} → ${next.id} (${curIdx}→${frames.findIndex((f) => f.id === next.id)}/${frames.length})`);
  focusResolvedFrame(ctx, next, originWinHash);
}

/**
 * Switches active tab inside current frame (META+A/S/D/F or META+./,)
 * and scrolls the horizontal `< ... >` tab bar vim-style so the active tab is visible & highlighted.
 * Selecting the already-active tab alternates back to the previously focused tab in the current workspace.
 */
export function switchTabInActiveFrame(indexOrDelta: number, isRelative: boolean): void {
  const ctx = getActiveTreeContext();
  const focusedFloatFrame = findFocusedFloatingFrameInContext(ctx);
  const isFloatingContainer = ctx.isScratchpad
    ? Boolean(ctx.screenState.scratchpad.floating)
    : Boolean(ctx.workspace && ctx.workspace.floating);

  if (isFloatingContainer && !focusedFloatFrame) {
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
    dlog('cycle', () => `cycle_tab ${fmtCtx(ctx)} float-ws #${currentHash} → #${target.hash} (${curIdx}→${nextIdx}/${entries.length})`);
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

  const frame = focusedFloatFrame || findFrameById(ctx.root, ctx.activeFrameId);
  if (!frame) return;

  frame.tabs = frame.tabs.filter((h) => Boolean(STATE.windows[h] && STATE.windows[h].win));

  // If the outgoing active window is in a floating frame, capture any manual/mouse resize or drag
  // into ff.floatRect BEFORE switching away so the incoming tab inherits the exact new geometry.
  if (frame.isFloating && frame.tabs.length > 0) {
    normalizeFrameTabsAndScroll(frame);
    const outHash = frame.tabs[frame.activeTab];
    const outMeta = outHash ? STATE.windows[outHash] : null;
    if (outMeta && outMeta.win && !STATE.shaded.has(outHash)) {
      try {
        const live = outMeta.win.frame();
        if (live && live.width >= 100 && live.height >= 60) {
          if (STATE.pseudotiled.has(outHash)) {
            if (!outMeta.pseudoFloatRect || !rectAlmostEqual(live, outMeta.pseudoFloatRect, 2)) {
              outMeta.pseudoFloatRect = { ...live };
              outMeta.lastAppliedRect = { ...live };
            }
          } else if (!frame.maxH && !frame.maxV && (!frame.floatRect || !rectAlmostEqual(live, frame.floatRect, 2))) {
            frame.floatRect = { ...live };
            for (const th of frame.tabs) {
              if (STATE.windows[th] && !STATE.pseudotiled.has(th)) {
                STATE.windows[th].floatRect = { ...live };
                STATE.windows[th].lastAppliedRect = th === outHash ? { ...live } : null;
              }
            }
          }
        }
      } catch (e) {}
    }
  }

  // If an ungrouped client-floating window (STATE.floating outside floatingFrames) is currently focused,
  // cycle among ungrouped floating targets without resizing.
  const floatingHashes = getContextFloatingHashes(ctx);
  let focusedFloatHash: number | null = null;
  if (!focusedFloatFrame && frame.tabs.length === 0) {
    try {
      const fw = Window.focused();
      if (fw) {
        const fh = registerWindow(fw);
        if (fh !== null && floatingHashes.includes(fh)) {
          const loc = findWindowLocation(fh);
          if (!loc || loc.type === 'floating') focusedFloatHash = fh;
        }
      }
    } catch (e) {}
  }

  if (focusedFloatHash !== null && floatingHashes.length > 0) {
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
    dlog('cycle', () => `cycle_tab ${fmtCtx(ctx)} float #${focusedFloatHash} → #${targetHash} (${curIdx}→${nextIdx}/${floatingHashes.length})`);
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
    if (!targetFrame.isFloating) {
      ctx.activeFrameId = targetFrame.id;
      ctx.activeFloatingFrameId = null;
    } else {
      ctx.activeFloatingFrameId = targetFrame.id;
    }
  } else {
    ctx.activeFloatingFrameId = targetFrame.isFloating ? targetFrame.id : null;
  }

  STATE.armedEmptyFrame = null;
  targetFrame.activeTab = targetTabIdx;
  normalizeFrameTabsAndScroll(targetFrame);
  dlog('cycle', () => `cycle_tab ${fmtCtx(ctx)}/${targetFrame.id} #${currentHash} → tab${targetTabIdx} (#${targetFrame.tabs[targetTabIdx]})`);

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
    if (targetFrame.isFloating) {
      unparkWindow(activeHash);
      const baseFloatRect = targetFrame.floatRect || activeMeta.floatRect;
      if (baseFloatRect) {
        targetFrame.floatRect = { ...baseFloatRect };
        if (STATE.pseudotiled.has(activeHash) && (!activeMeta.pseudoFloatRect || activeMeta.pseudoFloatRect.width < 100 || activeMeta.pseudoFloatRect.height < 60)) {
          activeMeta.pseudoFloatRect = { ...baseFloatRect };
        }
        const targetRect = getFloatingFrameTabTargetRect(activeHash, targetFrame, ctx.bounds);
        activeMeta.floatRect = { ...baseFloatRect };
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
    } else if (!STATE.floating.has(activeHash)) {
      const rects = computeFrameRects(ctx.root, ctx.bounds, CONFIG.GAP);
      const baseRect = rects[targetFrame.id];
      if (baseRect) {
        const effRect = getEffectiveFrameRect(targetFrame, baseRect, ctx.bounds, CONFIG.GAP);
        const clientRects = computeFrameClientRects(targetFrame, effRect, ctx.screen, ctx.isScratchpad);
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

  // In 'max' (tabbed) frames or floating frames, park the now-inactive tabs after focusing the new tab
  // so same-PID windows in other splits cannot bleed through on top of this frame.
  if (targetFrame.isFloating || (targetFrame.layout || 'vertical') === 'max') {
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
  const resolved = resolveActiveActionFrame(ctx);
  if (!resolved || resolved.frame.tabs.length === 0) return;
  const frame = resolved.frame;

  const maxOffset = Math.max(0, frame.tabs.length - CONFIG.HUD_VISIBLE_TABS);
  frame.tabScrollOffset = Math.max(0, Math.min(maxOffset, (frame.tabScrollOffset || 0) + delta));
  renderPersistentHUD(ctx.screen);
  renderFrameTabBars(ctx.screen);
}

export function moveTabInActiveFrame(delta: number): void {
  const ctx = getActiveTreeContext();
  const resolved = resolveActiveActionFrame(ctx);
  if (!resolved || resolved.frame.tabs.length < 2) return;
  const frame = resolved.frame;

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
    const loc = findWindowLocation(fl.hash);
    const floatFrame = loc && loc.type === 'floating_frame' ? loc.frame : null;
    const isPseudo = STATE.pseudotiled.has(fl.hash);
    const maxHolder = floatFrame && !isPseudo ? floatFrame : meta;
    let liveRect: Rectangle | null = null;
    try {
      liveRect = fl.win.frame();
    } catch (e) {}
    const storedRect = isPseudo ? meta.pseudoFloatRect || floatFrame?.floatRect || meta.floatRect : floatFrame?.floatRect || meta.floatRect;
    const baseRect =
      STATE.shaded.has(fl.hash) && storedRect
        ? storedRect
        : liveRect || storedRect;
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
      if (maxHolder.floatMaxH) {
        nextRect.x = maxHolder.floatMaxH.x;
        nextRect.width = maxHolder.floatMaxH.width;
        maxHolder.floatMaxH = null;
        if (floatFrame && !isPseudo) floatFrame.maxH = false;
      } else {
        maxHolder.floatMaxH = { x: nextRect.x, width: nextRect.width };
        nextRect.x = Math.round(bounds.x + g);
        nextRect.width = Math.max(120, Math.round(bounds.width - g * 2));
        if (floatFrame && !isPseudo) floatFrame.maxH = true;
      }
    } else {
      if (STATE.shaded.has(fl.hash)) {
        STATE.shaded.delete(fl.hash);
      }
      if (maxHolder.floatMaxV) {
        nextRect.y = maxHolder.floatMaxV.y;
        nextRect.height = maxHolder.floatMaxV.height;
        maxHolder.floatMaxV = null;
        if (floatFrame && !isPseudo) floatFrame.maxV = false;
      } else {
        maxHolder.floatMaxV = { y: nextRect.y, height: nextRect.height };
        nextRect.y = Math.round(bounds.y + g);
        nextRect.height = Math.max(80, Math.round(bounds.height - g * 2));
        if (floatFrame && !isPseudo) floatFrame.maxV = true;
      }
    }

    applyFloatingRect(fl.win, fl.hash, nextRect, { mode: 'resize' });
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
    } else if (loc.type === 'workspace') {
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
  const resolvedTarget = resolveActiveActionFrame(ctx);
  if (!resolvedTarget) return;
  const targetFrame = resolvedTarget.frame;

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
      let capturedLive: Rectangle | null = null;
      if (targetFrame.isFloating && !STATE.parked.has(h)) {
        try {
          const live = meta.win.frame();
          if (live && live.width >= 100 && live.height >= 60) capturedLive = { ...live };
        } catch (e) {}
      }
      detachWindowEverywhere(h, targetFrame.id);
      if (!targetFrame.tabs.includes(h)) {
        targetFrame.tabs.push(h);
      }
      targetFrame.pseudoCycle = null;
      if (targetFrame.isFloating) {
        STATE.floating.add(h);
        ensureFloatingClientPseudotileDefault(meta.win, h, targetFrame, capturedLive);
        if (targetFrame.floatRect) meta.floatRect = { ...targetFrame.floatRect };
        meta.lastPlacement = {
          screenId: ctx.screenState.screenId,
          isScratchpad: ctx.isScratchpad,
          wsIndex: ctx.workspace ? ctx.workspace.index : ctx.screenState.activeWsIndex,
          frameId: targetFrame.id,
        };
      } else {
        STATE.floating.delete(h);
        STATE.pseudotiled.delete(h);
        meta.pseudoFloatRect = null;
        meta.returnPlacement = null;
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
    if (!targetFrame.isFloating) {
      ctx.activeFrameId = targetFrame.id;
      ctx.activeFloatingFrameId = null;
    } else {
      ctx.activeFloatingFrameId = targetFrame.id;
      const newActive = targetFrame.tabs[targetFrame.activeTab];
      if (newActive) recordWindowFocus(newActive);
    }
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

  if (loc && (loc.type === 'scratchpad' || (loc.type === 'floating_frame' && loc.isScratchpad))) {
    const ws = getActiveWorkspace(ss);
    const targetFrame = findFrameById(ws.root, ws.activeFrameId) || getLeafFrames(ws.root)[0];
    const wsBounds = getEffectivePhysicalBounds(ss, scr.flippedVisibleFrame(), scr);
    const dest = attachWindowToTargetContainer(win, ws, wsBounds, { targetTiledFrame: targetFrame });
    if (dest) {
      notifyToast(`Moved ${getWindowShortName(h).slice(0, 18)} → ${ws.name} (${dest.id})`, 1.2);
    }
  } else {
    const sp = ss.scratchpad;
    const spFrame = findFrameById(sp.root, sp.activeFrameId) || getLeafFrames(sp.root)[0];
    const spBounds = boxToRect(scr.flippedVisibleFrame(), sp.box);
    const dest = attachWindowToTargetContainer(win, sp, spBounds, { targetTiledFrame: spFrame });
    if (dest) {
      notifyToast(`Moved ${getWindowShortName(h).slice(0, 18)} → Scratchpad (${dest.id})`, 1.2);
    }
  }
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
}

export function toggleFloatFocusedWindow(): void {
  const win = getActiveContextWindow();
  if (!win) return;
  const h = registerWindow(win);
  if (!h) return;
  dlog('float', () => `float toggle #${h} (${STATE.floating.has(h) ? 'floating→tile' : 'tiled→float'}) ${fmtWin(win)}`);
  const scr = win.screen() || currentScreen();
  if (!scr) return;

  if (STATE.floating.has(h)) {
    const ctx = getActiveTreeContext(scr);
    // Detach a tab from a multi-tab floating group into its own single-window
    // floating frame. Needs no tiled frame, so it runs before the check below;
    // pressing again on the single group returns the window to tiling.
    if (STATE.fakeNotionWM) {
      const ffLoc = findWindowLocation(h);
      if (ffLoc && ffLoc.type === 'floating_frame' && ffLoc.frame.tabs.length > 1) {
        const owner = ffLoc.isScratchpad ? ffLoc.screenState.scratchpad : ffLoc.workspace;
        if (owner) {
          let newRect: Rectangle | null = null;
          try {
            const live = win.frame();
            if (live && live.width >= 100 && live.height >= 60) newRect = { ...live };
          } catch (e) {}
          if (!newRect && ffLoc.frame.floatRect) newRect = { ...ffLoc.frame.floatRect };
          if (!newRect) newRect = { ...ctx.bounds };
          const ffList = ensureContainerFloatingFrames(owner);
          const ff = createFloatingFrameNode(newRect);
          ffList.push(ff);
          attachWindowToFrame(win, ff);
          owner.activeFloatingFrameId = ff.id;
          recordWindowFocus(h);
          applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
          notifyToast(`Detached ${getWindowShortName(h).slice(0, 18)} → ${ff.id}`, 1.1);
          return;
        }
      }
    }
    const isFloatingCtx = ctx.isScratchpad
      ? Boolean(ctx.screenState.scratchpad.floating)
      : Boolean(ctx.workspace && ctx.workspace.floating);
    if (STATE.fakeNotionWM && isFloatingCtx) {
      notifyToast('No tiling frame (create one with ALTMETA+X / ALTMETA+B)', 1.3);
      return;
    }
    if (STATE.windows[h]) {
      STATE.windows[h].floatMaxH = null;
      STATE.windows[h].floatMaxV = null;
      STATE.windows[h].pseudoFloatRect = null;
    }
    const ret = STATE.fakeNotionWM ? STATE.windows[h]?.returnPlacement : null;
    let returnFrame: FrameNode | null = null;
    if (
      ret &&
      ret.frameId &&
      (!ret.screenId || ret.screenId === ctx.screenState.screenId) &&
      (ctx.isScratchpad
        ? ret.isScratchpad
        : !ret.isScratchpad && Boolean(ctx.workspace && ret.wsIndex === ctx.workspace.index))
    ) {
      returnFrame = findFrameById(ctx.root, ret.frameId);
    }
    const frame = returnFrame || findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root)[0];
    if (frame) {
      attachWindowToFrame(win, frame);
      ctx.activeFrameId = frame.id;
      ctx.activeFloatingFrameId = null;
      recordWindowFocus(h);
      notifyToast(`Tiled ${getWindowShortName(h).slice(0, 18)} → ${frame.id}`, 1.1);
    }
    applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
  } else {
    const ctx = getActiveTreeContext(scr);
    const preLoc = findWindowLocation(h);
    if (STATE.fakeNotionWM && (ctx.isScratchpad || (preLoc && preLoc.type === 'scratchpad'))) {
      notifyToast('Scratchpad clients stay tiled in fakeNotionWM', 1.2);
      return;
    }
    const returnPlacement: WindowPlacement | null =
      preLoc && preLoc.type === 'workspace'
        ? {
            screenId: preLoc.screenState.screenId,
            isScratchpad: false,
            wsIndex: preLoc.workspace.index,
            frameId: preLoc.frame.id,
          }
        : preLoc && preLoc.type === 'scratchpad'
        ? {
            screenId: preLoc.screenState.screenId,
            isScratchpad: true,
            wsIndex: preLoc.screenState.activeWsIndex,
            frameId: preLoc.frame.id,
          }
        : null;
    let sourceRect: Rectangle | null = null;
    if (preLoc && (preLoc.type === 'workspace' || preLoc.type === 'scratchpad')) {
      const containerBounds =
        preLoc.type === 'scratchpad' ? boxToRect(scr.flippedVisibleFrame(), preLoc.screenState.scratchpad.box) : ctx.bounds;
      const containerRoot =
        preLoc.type === 'scratchpad' ? preLoc.screenState.scratchpad.root : preLoc.workspace.root;
      const rects = computeFrameRects(containerRoot, containerBounds, CONFIG.GAP);
      const rawRect = rects[preLoc.frame.id];
      if (rawRect) {
        sourceRect = getEffectiveFrameRect(preLoc.frame, rawRect, containerBounds, CONFIG.GAP);
      }
    }
    if (!sourceRect) {
      try {
        const live = win.frame();
        if (live && live.width >= 100 && live.height >= 60) sourceRect = live;
      } catch (e) {}
    }
    if (!sourceRect) {
      sourceRect = ctx.bounds;
    }

    if (!STATE.fakeNotionWM) {
      detachWindowEverywhere(h);
      STATE.floating.add(h);
      const ss = getScreenState(scr);
      const vm = ss ? getFocusedVirtualMonitor(ss) : null;
      const isSp = Boolean(ss && ss.scratchpad.visible && ss.scratchpad.focused);
      const wsIndex = vm ? vm.wsIndex : ss ? ss.activeWsIndex : 0;
      if (ss && STATE.windows[h]) {
        STATE.windows[h].lastPlacement = {
          screenId: ss.screenId,
          isScratchpad: isSp,
          wsIndex,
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
      const metaWin = STATE.windows[h];
      let liveRect: Rectangle | null = null;
      try {
        const live = win.frame();
        if (live && live.width >= 80 && live.height >= 60) liveRect = { ...live };
      } catch (e) {}
      const existingFloat =
        metaWin?.floatRect && metaWin.floatRect.width >= 100 && metaWin.floatRect.height >= 60
          ? metaWin.floatRect
          : STATE.floatPlacement === 'client'
          ? (metaWin?.initialRect && metaWin.initialRect.width >= 80 && metaWin.initialRect.height >= 60
              ? { ...metaWin.initialRect }
              : liveRect || defaultFloatRect)
          : defaultFloatRect;
      const floatRect = resolveRuleFloatRectForHash(h, scr, existingFloat) || existingFloat;
      if (metaWin) {
        metaWin.floatRect = floatRect;
        metaWin.pseudoFloatRect = null;
        metaWin.returnPlacement = null;
        metaWin.lastAppliedRect = { ...floatRect };
      }
      recordWindowFocus(h);
      try {
        if (!liveRect || !rectAlmostEqual(liveRect, floatRect, 3)) {
          win.setFrame(floatRect);
        }
        win.raise();
      } catch (e) {}
      applyLayout(scr, { forceResize: false, raiseActive: true, focusActive: true });
      notifyToast(`Floating ${getWindowShortName(h).slice(0, 18)}`, 1.1);
      return;
    }

    const metaFn = STATE.windows[h];
    const clientBaseRect =
      STATE.floatPlacement === 'client'
        ? (metaFn?.floatRect && metaFn.floatRect.width >= 100 && metaFn.floatRect.height >= 60
            ? { ...metaFn.floatRect }
            : metaFn?.initialRect && metaFn.initialRect.width >= 80 && metaFn.initialRect.height >= 60
            ? { ...metaFn.initialRect }
            : null)
        : null;
    const defaultFloatRect = clientBaseRect || computeReducedFloatRect(sourceRect);
    const floatRect = resolveRuleFloatRectForHash(h, scr, defaultFloatRect) || defaultFloatRect;
    const floatFrames = ensureContextFloatingFrames(ctx);
    const ff = createFloatingFrameNode(floatRect);
    floatFrames.push(ff);
    attachWindowToFrame(win, ff);
    ctx.activeFloatingFrameId = ff.id;
    recordWindowFocus(h);
    if (STATE.windows[h]) {
      STATE.windows[h].floatRect = floatRect;
      STATE.windows[h].pseudoFloatRect = STATE.fakeNotionWM ? { ...floatRect } : null;
      STATE.windows[h].returnPlacement = STATE.fakeNotionWM ? returnPlacement : null;
    }
    applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
    notifyToast(`Floating ${getWindowShortName(h).slice(0, 18)} (${ff.id})`, 1.1);
  }
}

/**
 * Floats a tiled window back to its pre-WM original size & position (`initialRect`),
 * or refloats an already-floating window back to its original size & position
 * (matching what standalone `restore.sh` / `restore.cmd` would do for that window).
 */
export function restoreWindowToOriginalSize(): void {
  const win = getActiveContextWindow();
  if (!win) return;
  const h = registerWindow(win);
  if (!h) return;
  const meta = STATE.windows[h];
  if (!meta) return;
  const scr = win.screen() || currentScreen();
  if (!scr) return;

  const preferredScreenId = meta.lastPlacement?.screenId || scr.identifier();
  const targetRect = clampRestoreRectToConnectedScreens(
    meta.initialRect || meta.floatRect,
    preferredScreenId,
    scr
  );

  STATE.shaded.delete(h);
  meta.floatMaxH = null;
  meta.floatMaxV = null;
  meta.pseudoFloatRect = null;

  const shortName = getWindowShortName(h).slice(0, 18);
  const sizeLabel = `${targetRect.width}x${targetRect.height}`;
  dlog(
    'float',
    () => `float-restore #${h} (${STATE.floating.has(h) ? 'refloat' : 'float'}) -> ${sizeLabel} ${fmtWin(win)}`
  );

  if (STATE.floating.has(h)) {
    if (STATE.fakeNotionWM) {
      const ffLoc = findWindowLocation(h);
      if (ffLoc && ffLoc.type === 'floating_frame') {
        ffLoc.frame.floatRect = { ...targetRect };
        ffLoc.frame.floatMaxH = null;
        ffLoc.frame.floatMaxV = null;
        meta.floatRect = { ...targetRect };
        meta.pseudoFloatRect = { ...targetRect };
        meta.lastAppliedRect = null;
        recordWindowFocus(h);
        applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
        notifyToast(`Restored ${shortName} (${sizeLabel})`, 1.2);
        return;
      }
    }
    meta.floatRect = { ...targetRect };
    meta.lastAppliedRect = { ...targetRect };
    recordWindowFocus(h);
    try {
      win.setFrame(targetRect);
      win.raise();
    } catch (e) {}
    applyLayout(scr, { forceResize: false, raiseActive: true, focusActive: true });
    notifyToast(`Restored ${shortName} (${sizeLabel})`, 1.2);
    return;
  }

  const ctx = getActiveTreeContext(scr);
  const preLoc = findWindowLocation(h);
  const isFloatingCtx = ctx.isScratchpad
    ? Boolean(ctx.screenState.scratchpad.floating)
    : Boolean(ctx.workspace && ctx.workspace.floating);

  // If the workspace/scratchpad is already in tag-floating mode (hlwm), keep the
  // window in that floating container and restore its frame to original size.
  if (!STATE.fakeNotionWM && isFloatingCtx) {
    meta.floatRect = { ...targetRect };
    meta.lastAppliedRect = null;
    recordWindowFocus(h);
    try {
      win.setFrame(targetRect);
      win.raise();
    } catch (e) {}
    applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
    notifyToast(`Restored ${shortName} (${sizeLabel})`, 1.2);
    return;
  }

  if (!STATE.fakeNotionWM) {
    const returnPlacement: WindowPlacement | null =
      preLoc && preLoc.type === 'workspace'
        ? {
            screenId: preLoc.screenState.screenId,
            isScratchpad: false,
            wsIndex: preLoc.workspace.index,
            frameId: preLoc.frame.id,
          }
        : preLoc && preLoc.type === 'scratchpad'
        ? {
            screenId: preLoc.screenState.screenId,
            isScratchpad: true,
            wsIndex: preLoc.screenState.activeWsIndex,
            frameId: preLoc.frame.id,
          }
        : null;
    detachWindowEverywhere(h);
    STATE.floating.add(h);
    const ss = getScreenState(scr);
    const vm = ss ? getFocusedVirtualMonitor(ss) : null;
    const isSp = Boolean(ss && ss.scratchpad.visible && ss.scratchpad.focused);
    const wsIndex = vm ? vm.wsIndex : ss ? ss.activeWsIndex : 0;
    if (ss) {
      meta.lastPlacement = {
        screenId: ss.screenId,
        isScratchpad: isSp,
        wsIndex,
        frameId: '',
      };
    }
    meta.floatRect = { ...targetRect };
    meta.returnPlacement = returnPlacement;
    meta.lastAppliedRect = { ...targetRect };
    recordWindowFocus(h);
    try {
      win.setFrame(targetRect);
      win.raise();
    } catch (e) {}
    applyLayout(scr, { forceResize: false, raiseActive: true, focusActive: true });
    notifyToast(`Restored ${shortName} -> float (${sizeLabel})`, 1.2);
    return;
  }

  if (ctx.isScratchpad || (preLoc && preLoc.type === 'scratchpad')) {
    notifyToast('Scratchpad clients stay tiled in fakeNotionWM', 1.2);
    return;
  }

  const returnPlacement: WindowPlacement | null =
    preLoc && preLoc.type === 'workspace'
      ? {
          screenId: preLoc.screenState.screenId,
          isScratchpad: false,
          wsIndex: preLoc.workspace.index,
          frameId: preLoc.frame.id,
        }
      : null;

  const floatFrames = ensureContextFloatingFrames(ctx);
  const ff = createFloatingFrameNode({ ...targetRect });
  floatFrames.push(ff);
  attachWindowToFrame(win, ff);
  ctx.activeFloatingFrameId = ff.id;
  recordWindowFocus(h);
  meta.floatRect = { ...targetRect };
  meta.pseudoFloatRect = { ...targetRect };
  meta.returnPlacement = returnPlacement;
  meta.lastAppliedRect = null;
  applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
  notifyToast(`Restored ${shortName} -> ${ff.id} (${sizeLabel})`, 1.2);
}

function resolveWindowReturnFrame(ctx: TreeContext, h: number): FrameNode | null {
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
}

/**
 * Inverse of `float_restore`: returns the focused floating window back to its
 * saved `returnPlacement` tiled frame (or the active tiled frame).
 */
export function tileRestoreFocusedWindow(): void {
  const win = getActiveContextWindow();
  if (!win) return;
  const h = registerWindow(win);
  if (!h) return;
  const meta = STATE.windows[h];
  if (!meta) return;
  const scr = win.screen() || currentScreen();
  if (!scr) return;

  if (!STATE.floating.has(h)) {
    notifyToast('Focused window is already tiled (use geom-tile-restore to snap geometry)', 1.2);
    return;
  }

  const ctx = getActiveTreeContext(scr);
  const dest = resolveWindowReturnFrame(ctx, h);
  if (!dest) return;

  STATE.shaded.delete(h);
  STATE.pseudotiled.delete(h);
  meta.floatMaxH = null;
  meta.floatMaxV = null;
  meta.pseudoFloatRect = null;
  meta.lastAppliedRect = null;

  attachWindowToFrame(win, dest);
  ctx.activeFrameId = dest.id;
  ctx.activeFloatingFrameId = null;
  meta.returnPlacement = null;
  recordWindowFocus(h);

  const shortName = getWindowShortName(h).slice(0, 18);
  dlog('float', () => `tile_restore #${h} -> ${dest.id} ${fmtWin(win)}`);
  applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
  notifyToast(`Tiled ${shortName} -> ${dest.id}`, 1.2);
}

/**
 * Clears shade/pseudotile on the focused tiled window and forces its exact
 * tiled frame geometry to be re-applied.
 */
export function geomTileRestoreFocusedWindow(): void {
  const win = getActiveContextWindow();
  if (!win) return;
  const h = registerWindow(win);
  if (!h) return;
  const meta = STATE.windows[h];
  if (!meta) return;
  const scr = win.screen() || currentScreen();
  if (!scr) return;

  if (STATE.floating.has(h)) {
    notifyToast('Focused window is floating (use tile-restore to tile it)', 1.2);
    return;
  }

  STATE.shaded.delete(h);
  STATE.pseudotiled.delete(h);
  meta.floatMaxH = null;
  meta.floatMaxV = null;
  meta.pseudoFloatRect = null;
  meta.lastAppliedRect = null;

  const shortName = getWindowShortName(h).slice(0, 18);
  dlog('float', () => `geom_tile_restore #${h} ${fmtWin(win)}`);
  applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
  notifyToast(`Restored tiled geometry: ${shortName}`, 1.1);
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

  if (loc && (loc.type === 'scratchpad' || (loc.type === 'floating_frame' && loc.isScratchpad))) {
    ss.scratchpad.visible = true;
    ss.scratchpad.focused = true;
    if (loc.type === 'scratchpad') {
      ss.scratchpad.activeFrameId = loc.frame.id;
      ss.scratchpad.activeFloatingFrameId = null;
    } else {
      ss.scratchpad.activeFloatingFrameId = loc.frame.id;
    }
    loc.frame.activeTab = loc.tabIndex;
    normalizeFrameTabsAndScroll(loc.frame);
    recordWindowFocus(targetHash);
    applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  } else if (
    loc &&
    (loc.type === 'workspace' || (loc.type === 'floating_frame' && !loc.isScratchpad)) &&
    loc.workspace
  ) {
    ss.scratchpad.focused = false;
    const matchingVm = ss.virtualMonitors.find(
      (v) => v.visible && v.wsIndex === loc.workspace!.index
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
    if (loc.type === 'workspace') {
      loc.workspace.activeFrameId = loc.frame.id;
      loc.workspace.activeFloatingFrameId = null;
    } else {
      loc.workspace.activeFloatingFrameId = loc.frame.id;
    }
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
