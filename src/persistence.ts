import { META_LABEL, STORAGE_LAYOUT_KEY } from './config';
import { notifyToast } from './hud';
import { applyLayout } from './layout';
import {
  STATE,
  createFrameNode,
  currentScreen,
  getActiveWorkspace,
  getScreenState,
  nextNodeId,
  nowMs,
} from './state';
import { findNodeById, getLeafFrames, normalizeFrameTabsAndScroll } from './tree';
import type {
  LayoutNode,
  SavedLayoutNode,
  SavedLayoutPayload,
  SavedScreen,
  SplitNode,
} from './types/wm';

export function serializeLayoutNode(node: LayoutNode | null | undefined): SavedLayoutNode | null {
  if (!node) return null;
  if (node.type === 'frame') {
    return {
      type: 'frame',
      id: node.id,
      maxH: Boolean(node.maxH),
      maxV: Boolean(node.maxV),
    };
  }
  return {
    type: 'split',
    id: node.id,
    dir: node.dir === 'h' ? 'h' : 'v',
    ratio: Math.min(0.9, Math.max(0.1, Number(node.ratio) || 0.5)),
    first: serializeLayoutNode(node.first),
    second: serializeLayoutNode(node.second),
  };
}

export function deserializeLayoutNode(
  savedNode: SavedLayoutNode | null | undefined,
  prefix: string,
  idMap: Record<string, string>
): LayoutNode | null {
  if (!savedNode || typeof savedNode !== 'object') return null;
  if (savedNode.type === 'frame') {
    const frame = createFrameNode(prefix);
    frame.maxH = Boolean(savedNode.maxH);
    frame.maxV = Boolean(savedNode.maxV);
    if (savedNode.id) idMap[savedNode.id] = frame.id;
    return frame;
  }
  if (savedNode.type === 'split') {
    const first = deserializeLayoutNode(savedNode.first, prefix, idMap);
    const second = deserializeLayoutNode(savedNode.second, prefix, idMap);
    if (!first && !second) return null;
    if (!first) return second;
    if (!second) return first;
    const split: SplitNode = {
      id: nextNodeId('S'),
      type: 'split',
      dir: savedNode.dir === 'h' ? 'h' : 'v',
      ratio: Math.min(0.9, Math.max(0.1, Number(savedNode.ratio) || 0.5)),
      first,
      second,
    };
    if (savedNode.id) idMap[savedNode.id] = split.id;
    return split;
  }
  return null;
}

/**
 * Restores ONLY layout geometry (workspace split trees, ratios, names, and scratchpad
 * split tree & bounding box) — without restoring/matching apps or windows.
 * Any currently tracked windows in a workspace or scratchpad are kept in its first split.
 */
export function applySavedLayoutToScreen(scr: Screen, savedScreen: SavedScreen): boolean {
  if (!scr || !savedScreen) return false;
  const ss = getScreenState(scr);
  if (!ss) return false;

  // 1. Rebuild workspace split trees (preserving any existing tracked windows in each WS's first split)
  if (Array.isArray(savedScreen.workspaces)) {
    for (let i = 0; i < ss.workspaces.length; i++) {
      const sws = savedScreen.workspaces[i];
      if (!sws || !sws.root) continue;
      const ws = ss.workspaces[i];
      const existingTabs = getLeafFrames(ws.root).reduce<number[]>((acc, f) => acc.concat(f.tabs), []);
      const idMap: Record<string, string> = {};
      const rebuilt = deserializeLayoutNode(sws.root, 'F', idMap);
      if (rebuilt) {
        ws.root = rebuilt;
        if (typeof sws.name === 'string' && sws.name.trim().length > 0) {
          ws.name = sws.name.trim();
        }
        const leaves = getLeafFrames(rebuilt);
        if (leaves.length > 0 && existingTabs.length > 0) {
          for (const h of existingTabs) {
            if (!leaves[0].tabs.includes(h)) leaves[0].tabs.push(h);
            if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
          }
          normalizeFrameTabsAndScroll(leaves[0]);
        }
        const mappedActive = sws.activeFrameId ? idMap[sws.activeFrameId] : null;
        ws.activeFrameId =
          mappedActive && findNodeById(rebuilt, mappedActive)
            ? mappedActive
            : leaves[0]
            ? leaves[0].id
            : ws.activeFrameId;
      }
    }
  }

  if (
    typeof savedScreen.activeWsIndex === 'number' &&
    savedScreen.activeWsIndex >= 0 &&
    savedScreen.activeWsIndex < ss.workspaces.length
  ) {
    ss.activeWsIndex = savedScreen.activeWsIndex;
  }

  // 2. Rebuild scratchpad split tree and bounding box (preserving existing scratchpad windows in first split)
  if (savedScreen.scratchpad) {
    const ssp = savedScreen.scratchpad;
    if (ssp.box && typeof ssp.box === 'object') {
      const w = Math.min(0.96, Math.max(0.3, Number(ssp.box.w) || 0.72));
      const h = Math.min(0.96, Math.max(0.3, Number(ssp.box.h) || 0.72));
      const x = Math.min(0.98 - w, Math.max(0.02, Number(ssp.box.x) || (1 - w) / 2));
      const y = Math.min(0.98 - h, Math.max(0.02, Number(ssp.box.y) || (1 - h) / 2));
      ss.scratchpad.box = { x, y, w, h };
    }
    if (ssp.root) {
      const existingSpTabs = getLeafFrames(ss.scratchpad.root).reduce<number[]>(
        (acc, f) => acc.concat(f.tabs),
        []
      );
      const spIdMap: Record<string, string> = {};
      const rebuiltSp = deserializeLayoutNode(ssp.root, 'SP', spIdMap);
      if (rebuiltSp) {
        ss.scratchpad.root = rebuiltSp;
        const spLeaves = getLeafFrames(rebuiltSp);
        if (spLeaves.length > 0 && existingSpTabs.length > 0) {
          for (const h of existingSpTabs) {
            if (!spLeaves[0].tabs.includes(h)) spLeaves[0].tabs.push(h);
            if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
          }
          normalizeFrameTabsAndScroll(spLeaves[0]);
        }
        const mappedSpActive = ssp.activeFrameId ? spIdMap[ssp.activeFrameId] : null;
        ss.scratchpad.activeFrameId =
          mappedSpActive && findNodeById(rebuiltSp, mappedSpActive)
            ? mappedSpActive
            : spLeaves[0]
            ? spLeaves[0].id
            : ss.scratchpad.activeFrameId;
      }
    }
  }

  return true;
}

export function findSavedScreenEntry(
  savedPayload: SavedLayoutPayload | null | undefined,
  scr: Screen,
  screenIdx?: number
): SavedScreen | null {
  if (!savedPayload || !savedPayload.screens) return null;
  const sid = scr.identifier();
  if (savedPayload.screens[sid]) return savedPayload.screens[sid];
  const keys = Object.keys(savedPayload.screens);
  if (keys.length === 1) return savedPayload.screens[keys[0]];
  if (typeof screenIdx === 'number' && keys[screenIdx]) {
    return savedPayload.screens[keys[screenIdx]];
  }
  return null;
}

export function saveCurrentLayout(): boolean {
  if (typeof Storage === 'undefined') {
    notifyToast('Storage API unavailable', 1.4);
    return false;
  }
  const scr = currentScreen();
  if (scr) getScreenState(scr);

  const serializedScreens: Record<string, SavedScreen> = {};
  for (const sid of Object.keys(STATE.screens)) {
    const ss = STATE.screens[sid];
    serializedScreens[sid] = {
      screenId: sid,
      activeWsIndex: ss.activeWsIndex,
      workspaces: ss.workspaces.map((ws) => ({
        index: ws.index,
        name: ws.name,
        activeFrameId: ws.activeFrameId,
        root: serializeLayoutNode(ws.root),
      })),
      scratchpad: {
        box: { ...ss.scratchpad.box },
        activeFrameId: ss.scratchpad.activeFrameId,
        root: serializeLayoutNode(ss.scratchpad.root),
      },
    };
  }

  const payload: SavedLayoutPayload = {
    version: 1,
    savedAt: nowMs(),
    screens: serializedScreens,
  };

  try {
    Storage.set(STORAGE_LAYOUT_KEY, payload);
  } catch (e) {
    notifyToast('Failed to save layout', 1.5);
    return false;
  }

  const ss = scr ? getScreenState(scr) : null;
  const inScratchpad = Boolean(ss && ss.scratchpad.visible && ss.scratchpad.focused);
  const ws = ss ? getActiveWorkspace(ss) : null;
  const spSplits = ss ? getLeafFrames(ss.scratchpad.root).length : 1;
  const wsSplits = ws ? getLeafFrames(ws.root).length : 1;
  const label = inScratchpad
    ? `💾 Saved Scratchpad (${spSplits} split${spSplits > 1 ? 's' : ''}) & ${ws ? ws.name : 'Workspaces'} layout`
    : `💾 Saved ${ws ? ws.name : 'Workspace'} (${wsSplits} split${wsSplits > 1 ? 's' : ''}) & Scratchpad layout`;
  notifyToast(label, 1.5);
  return true;
}

export function restoreSavedLayout(silent?: boolean): boolean {
  if (typeof Storage === 'undefined') return false;
  let saved: SavedLayoutPayload | undefined;
  try {
    saved = Storage.get<SavedLayoutPayload>(STORAGE_LAYOUT_KEY);
  } catch (e) {
    saved = undefined;
  }
  if (!saved || !saved.screens) {
    if (!silent) notifyToast(`No saved layout found (press ${META_LABEL}+F5 to save)`, 1.5);
    return false;
  }

  const screens = Screen.all();
  let restoredAny = false;
  for (let i = 0; i < screens.length; i++) {
    const scr = screens[i];
    const savedScr = findSavedScreenEntry(saved, scr, i);
    if (!savedScr) continue;

    if (applySavedLayoutToScreen(scr, savedScr)) {
      restoredAny = true;
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: !silent });
    }
  }

  if (!silent) {
    notifyToast(
      restoredAny ? '📂 Restored saved Workspace & Scratchpad layout' : 'No matching screen layout found',
      1.4
    );
  }
  return restoredAny;
}
