import { openApp } from './platform';
import { dlog } from './debug';
import {
  ALTMETA_LABEL,
  CONFIG,
  getActiveLayoutStorageKey,
  getActiveWindowsStorageKey,
} from './config';
import { notifyToast, renderFrameTabBars, renderPersistentHUD } from './hud';
import { applyLayout } from './layout';
import {
  STATE,
  createDefaultWorkspaceTree,
  createFloatingFrameNode,
  createFrameNode,
  currentScreen,
  ensureContainerFloatingFrames,
  getActiveWorkspace,
  getContainerFloatingFrames,
  getScreenState,
  nextNodeId,
  nowMs,
} from './state';
import { findNodeById, getLeafFrames, normalizeFrameTabsAndScroll } from './tree';
import { syncVirtualMonitorKeybindings } from './virtualMonitors';
import {
  attachWindowToFrame,
  detachWindowEverywhere,
  findWindowLocation,
  isManageableWindow,
  registerWindow,
  safeWindowTitle,
} from './windows';
import type {
  FrameLayoutAlgorithm,
  FrameNode,
  LayoutNode,
  SavedFrameWindows,
  SavedLayoutFrame,
  SavedLayoutNode,
  SavedLayoutPayload,
  SavedScreen,
  SavedScreenWindows,
  SavedVirtualMonitor,
  SavedWindowEntry,
  SavedWindowsPayload,
  ScratchpadBox,
  ScreenState,
  SplitNode,
  VirtualMonitor,
} from './types/wm';

export function serializeLayoutNode(node: LayoutNode | null | undefined): SavedLayoutNode | null {
  if (!node) return null;
  if (node.type === 'frame') {
    const out: SavedLayoutFrame = {
      type: 'frame',
      id: node.id,
      maxH: Boolean(node.maxH),
      maxV: Boolean(node.maxV),
      layout: node.layout,
    };
    if (node.isFloating) out.isFloating = true;
    if (node.floatRect) out.floatRect = { ...node.floatRect };
    return out;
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
    const validLayouts: FrameLayoutAlgorithm[] = ['max', 'vertical', 'horizontal', 'grid'];
    if (savedNode.layout && validLayouts.includes(savedNode.layout)) {
      frame.layout = savedNode.layout;
    } else {
      frame.layout = STATE.fakeNotionWM ? 'max' : 'vertical';
    }
    if (savedNode.isFloating) frame.isFloating = true;
    if (savedNode.floatRect) frame.floatRect = { ...savedNode.floatRect };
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

function deserializeMonitorTreeNode(savedNode: SavedLayoutNode | null | undefined): LayoutNode | null {
  if (!savedNode || typeof savedNode !== 'object') return null;
  if (savedNode.type === 'frame') {
    return {
      id: savedNode.id || 'physical',
      type: 'frame',
      tabs: [],
      activeTab: 0,
      tabScrollOffset: 0,
      maxH: false,
      maxV: false,
      layout: 'max',
    };
  }
  if (savedNode.type === 'split') {
    const first = deserializeMonitorTreeNode(savedNode.first);
    const second = deserializeMonitorTreeNode(savedNode.second);
    if (!first && !second) return null;
    if (!first) return second;
    if (!second) return first;
    return {
      id: nextNodeId('MS'),
      type: 'split',
      dir: savedNode.dir === 'h' ? 'h' : 'v',
      ratio: Math.min(0.85, Math.max(0.15, Number(savedNode.ratio) || 0.5)),
      first,
      second,
    };
  }
  return null;
}

function clampSavedBox(box: ScratchpadBox | null | undefined): ScratchpadBox | null {
  if (!box || typeof box !== 'object') return null;
  const w = Math.min(1, Math.max(0.1, Number(box.w) || 0.72));
  const h = Math.min(1, Math.max(0.1, Number(box.h) || 0.72));
  const x = Math.min(1 - w, Math.max(0, Number(box.x) || 0));
  const y = Math.min(1 - h, Math.max(0, Number(box.y) || 0));
  return { x, y, w, h };
}

function applySavedVirtualMonitorsToScreenState(ss: ScreenState, savedScreen: SavedScreen): number {
  if (!Array.isArray(savedScreen.virtualMonitors)) return 0;

  // Ensure dynamic workspaces exist if saved VMs reference wsIndex >= current workspaces length
  let maxNeededWsIdx = ss.workspaces.length - 1;
  for (const svm of savedScreen.virtualMonitors) {
    if (typeof svm.wsIndex === 'number' && svm.wsIndex > maxNeededWsIdx) {
      maxNeededWsIdx = svm.wsIndex;
    }
  }
  while (ss.workspaces.length <= maxNeededWsIdx) {
    const idx = ss.workspaces.length;
    const root = createDefaultWorkspaceTree();
    const leaves = getLeafFrames(root);
    const savedWsMeta = Array.isArray(savedScreen.workspaces) ? savedScreen.workspaces[idx] : undefined;
    ss.workspaces.push({
      index: idx,
      name:
        savedWsMeta && typeof savedWsMeta.name === 'string' && savedWsMeta.name.trim()
          ? savedWsMeta.name.trim()
          : `WS ${idx + 1}`,
      root,
      activeFrameId: leaves[0].id,
      floating: Boolean(savedWsMeta && savedWsMeta.floating),
    });
  }

  const restoredVms: VirtualMonitor[] = [];
  for (let i = 0; i < savedScreen.virtualMonitors.length; i++) {
    const svm = savedScreen.virtualMonitors[i];
    if (!svm || typeof svm.wsIndex !== 'number') continue;
    const wsIdx = Math.max(0, Math.min(ss.workspaces.length - 1, svm.wsIndex));
    const box = clampSavedBox(svm.box) || { x: 0.14, y: 0.14, w: 0.72, h: 0.72 };
    const rawBound =
      typeof svm.boundWsIndex === 'number' &&
      svm.boundWsIndex >= 0 &&
      svm.boundWsIndex < ss.workspaces.length &&
      svm.boundWsIndex !== wsIdx
        ? svm.boundWsIndex
        : null;
    const restoredKeybinds = Array.isArray(svm.keybinds)
      ? svm.keybinds
          .filter(
            (kb) =>
              kb &&
              (kb.action === 'toggle' || kb.action === 'show' || kb.action === 'hide') &&
              typeof kb.key === 'string' &&
              Array.isArray(kb.mods) &&
              typeof kb.spec === 'string'
          )
          .map((kb) => ({
            action: kb.action,
            key: kb.key,
            mods: [...kb.mods],
            spec: kb.spec,
          }))
      : [];
    restoredVms.push({
      id: svm.id || nextNodeId('VM'),
      name: (svm.name && svm.name.trim()) || `VM${i + 1}`,
      wsIndex: wsIdx,
      visible: Boolean(svm.visible),
      box,
      pinned: Boolean(svm.pinned),
      boundWsIndex: rawBound,
      pad: svm.pad
        ? {
            top: Math.max(0, Number(svm.pad.top) || 0),
            right: Math.max(0, Number(svm.pad.right) || 0),
            bottom: Math.max(0, Number(svm.pad.bottom) || 0),
            left: Math.max(0, Number(svm.pad.left) || 0),
          }
        : { top: 0, right: 0, bottom: 0, left: 0 },
      keybinds: restoredKeybinds,
    });
  }

  ss.virtualMonitors = restoredVms;
  syncVirtualMonitorKeybindings();
  ss.physicalBox = clampSavedBox(savedScreen.physicalBox);
  if (savedScreen.physicalPad && typeof savedScreen.physicalPad === 'object') {
    const barTop = Math.max(0, Math.min(200, Math.round(Number(savedScreen.physicalPad.barTop) || 0)));
    const barBottom = Math.max(0, Math.min(200, Math.round(Number(savedScreen.physicalPad.barBottom) || 0)));
    const headerTop = Math.max(0, Math.min(200, Math.round(Number(savedScreen.physicalPad.headerTop) || 0)));
    const headerBottom = Math.max(0, Math.min(200, Math.round(Number(savedScreen.physicalPad.headerBottom) || 0)));
    ss.physicalPad = {
      top: Math.max(0, Number(savedScreen.physicalPad.top) || 0),
      right: Math.max(0, Number(savedScreen.physicalPad.right) || 0),
      bottom: Math.max(0, Number(savedScreen.physicalPad.bottom) || 0),
      left: Math.max(0, Number(savedScreen.physicalPad.left) || 0),
      ...(barTop > 0 ? { barTop } : {}),
      ...(barBottom > 0 ? { barBottom } : {}),
      ...(headerTop > 0 ? { headerTop } : {}),
      ...(headerBottom > 0 ? { headerBottom } : {}),
    };
  }
  ss.monitorTree = deserializeMonitorTreeNode(savedScreen.monitorTree);
  const activeVmExists =
    savedScreen.activeVirtualMonitorId &&
    restoredVms.some((v) => v.id === savedScreen.activeVirtualMonitorId && v.visible);
  ss.activeVirtualMonitorId = activeVmExists ? savedScreen.activeVirtualMonitorId || null : null;
  ss.lastVirtualMonitorId =
    ss.activeVirtualMonitorId || (restoredVms[0] ? restoredVms[0].id : null);

  // Invalidate cached rects so all windows snap cleanly into restored monitor bounds
  for (const ws of ss.workspaces) {
    for (const f of getLeafFrames(ws.root)) {
      for (const h of f.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }
  }
  return restoredVms.length;
}

/**
 * Restores ONLY layout geometry (workspace split trees, ratios, names, workspace floating state,
 * dynamic workspaces 11+, Virtual Monitors, monitorTree, and scratchpad) — without moving/matching windows.
 */
export function applySavedLayoutToScreen(scr: Screen, savedScreen: SavedScreen): boolean {
  if (!scr || !savedScreen) return false;
  const ss = getScreenState(scr);
  if (!ss) return false;

  // 1. Rebuild workspace split trees (including dynamic 11+ workspaces and workspace floating toggles)
  if (Array.isArray(savedScreen.workspaces)) {
    while (ss.workspaces.length < savedScreen.workspaces.length) {
      const idx = ss.workspaces.length;
      const root = createDefaultWorkspaceTree();
      const leaves = getLeafFrames(root);
      ss.workspaces.push({
        index: idx,
        name: `WS ${idx + 1}`,
        root,
        activeFrameId: leaves[0].id,
        floating: false,
      });
    }

    for (let i = 0; i < savedScreen.workspaces.length; i++) {
      const sws = savedScreen.workspaces[i];
      if (!sws || !sws.root) continue;
      const ws = ss.workspaces[i];
      if (!ws) continue;
      const existingTabs = getLeafFrames(ws.root).reduce<number[]>((acc, f) => acc.concat(f.tabs), []);
      const idMap: Record<string, string> = {};
      const rebuilt = deserializeLayoutNode(sws.root, 'F', idMap);
      if (rebuilt) {
        ws.root = rebuilt;
        ws.floating = Boolean(sws.floating);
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
      if (Array.isArray(sws.floatingFrames)) {
        const ffIdMap: Record<string, string> = {};
        const rebuiltFfs: FrameNode[] = [];
        for (const sff of sws.floatingFrames) {
          const rf = deserializeLayoutNode(sff, 'FF', ffIdMap);
          if (rf && rf.type === 'frame') {
            rf.isFloating = true;
            rebuiltFfs.push(rf);
          }
        }
        ws.floatingFrames = rebuiltFfs;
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
    ss.scratchpad.floating = Boolean(ssp.floating);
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
    if (Array.isArray(ssp.floatingFrames)) {
      const spFfIdMap: Record<string, string> = {};
      const rebuiltSpFfs: FrameNode[] = [];
      for (const sff of ssp.floatingFrames) {
        const rf = deserializeLayoutNode(sff, 'FF', spFfIdMap);
        if (rf && rf.type === 'frame') {
          rf.isFloating = true;
          rebuiltSpFfs.push(rf);
        }
      }
      ss.scratchpad.floatingFrames = rebuiltSpFfs;
    }
  }

  // 3. Restore Virtual Monitors, monitorTree, and physicalBox
  applySavedVirtualMonitorsToScreenState(ss, savedScreen);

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
  let totalVms = 0;
  for (const sid of Object.keys(STATE.screens)) {
    const ss = STATE.screens[sid];
    const savedVms: SavedVirtualMonitor[] = ss.virtualMonitors.map((vm) => ({
      id: vm.id,
      name: vm.name,
      wsIndex: vm.wsIndex,
      visible: vm.visible,
      box: { ...vm.box },
      pinned: Boolean(vm.pinned),
      boundWsIndex:
        vm.boundWsIndex !== undefined && vm.boundWsIndex !== null ? vm.boundWsIndex : null,
      pad: vm.pad ? { ...vm.pad } : { top: 0, right: 0, bottom: 0, left: 0 },
      keybinds: vm.keybinds ? vm.keybinds.map((kb) => ({ ...kb, mods: [...kb.mods] })) : [],
    }));
    totalVms += savedVms.length;
    serializedScreens[sid] = {
      screenId: sid,
      activeWsIndex: ss.activeWsIndex,
      workspaces: ss.workspaces.map((ws) => ({
        index: ws.index,
        name: ws.name,
        activeFrameId: ws.activeFrameId,
        floating: Boolean(ws.floating),
        root: serializeLayoutNode(ws.root),
        floatingFrames: getContainerFloatingFrames(ws)
          .map((ff) => serializeLayoutNode(ff))
          .filter((n): n is SavedLayoutFrame => Boolean(n && n.type === 'frame')),
      })),
      scratchpad: {
        box: { ...ss.scratchpad.box },
        activeFrameId: ss.scratchpad.activeFrameId,
        floating: Boolean(ss.scratchpad.floating),
        root: serializeLayoutNode(ss.scratchpad.root),
        floatingFrames: getContainerFloatingFrames(ss.scratchpad)
          .map((ff) => serializeLayoutNode(ff))
          .filter((n): n is SavedLayoutFrame => Boolean(n && n.type === 'frame')),
      },
      virtualMonitors: savedVms,
      activeVirtualMonitorId: ss.activeVirtualMonitorId,
      physicalBox: ss.physicalBox ? { ...ss.physicalBox } : null,
      physicalPad: { ...ss.physicalPad },
      monitorTree: serializeLayoutNode(ss.monitorTree),
    };
  }

  const payload: SavedLayoutPayload = {
    version: 2,
    savedAt: nowMs(),
    gap: CONFIG.GAP,
    screens: serializedScreens,
  };

  const layoutKey = getActiveLayoutStorageKey(STATE.fakeNotionWM);
  const modeTag = STATE.fakeNotionWM ? 'fakeNotion' : 'hlwm';
  try {
    Storage.set(layoutKey, payload);
  } catch (e) {
    notifyToast('Failed to save layout', 1.5);
    return false;
  }

  // Unified save: defer window-to-frame snapshot slightly so two back-to-back Storage.set()
  // calls never race inside Phoenix's PHStorage background NSJSONSerialization pass.
  const capturedFakeNotion = STATE.fakeNotionWM;
  Timer.after(0.25, () => {
    saveWindowAssignments(true, capturedFakeNotion);
  });

  const ss = scr ? getScreenState(scr) : null;
  const ws = ss ? getActiveWorkspace(ss) : null;
  const wsSplits = ws ? getLeafFrames(ws.root).length : 1;
  const vmSuffix = totalVms > 0 ? `, ${totalVms} VM${totalVms > 1 ? 's' : ''}` : '';
  notifyToast(
    `💾 [${modeTag}] Saved all layouts (${ws ? ws.name : 'WS'} ${wsSplits} split${wsSplits > 1 ? 's' : ''}${vmSuffix}) & window map`,
    1.7
  );
  return true;
}

export function restoreSavedVirtualMonitors(): boolean {
  if (typeof Storage === 'undefined') return false;
  dlog('cycle', () => 'restore VMs start');
  const modeTag = STATE.fakeNotionWM ? 'fakeNotion' : 'hlwm';
  let saved: SavedLayoutPayload | undefined;
  try {
    saved = Storage.get<SavedLayoutPayload>(getActiveLayoutStorageKey(STATE.fakeNotionWM));
  } catch (e) {
    saved = undefined;
  }
  if (!saved || !saved.screens) {
    notifyToast(`No saved ${modeTag} Virtual Monitors found (press ${ALTMETA_LABEL}+F5 to save)`, 1.5);
    return false;
  }

  if (typeof saved.gap === 'number' && !isNaN(saved.gap)) {
    CONFIG.GAP = Math.min(40, Math.max(0, Math.round(saved.gap)));
  }

  const screens = Screen.all();
  let restoredVmsTotal = 0;
  let restoredAnyScreen = false;
  for (let i = 0; i < screens.length; i++) {
    const scr = screens[i];
    const savedScr = findSavedScreenEntry(saved, scr, i);
    if (!savedScr || !Array.isArray(savedScr.virtualMonitors)) continue;
    const ss = getScreenState(scr);
    if (!ss) continue;
    restoredVmsTotal += applySavedVirtualMonitorsToScreenState(ss, savedScr);
    restoredAnyScreen = true;
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  }

  if (!restoredAnyScreen) {
    notifyToast('No Virtual Monitors in saved snapshot', 1.4);
    return false;
  }
  notifyToast(
    restoredVmsTotal > 0
      ? `📂 Restored ${restoredVmsTotal} Virtual Monitor${restoredVmsTotal > 1 ? 's' : ''} & monitor layout`
      : '📂 Restored monitor layout (0 Virtual Monitors)',
    1.5
  );
  return true;
}

export function restoreSavedLayout(silent?: boolean): boolean {
  if (typeof Storage === 'undefined') return false;
  dlog('cycle', () => 'restore layout start');
  const modeTag = STATE.fakeNotionWM ? 'fakeNotion' : 'hlwm';
  let saved: SavedLayoutPayload | undefined;
  try {
    saved = Storage.get<SavedLayoutPayload>(getActiveLayoutStorageKey(STATE.fakeNotionWM));
  } catch (e) {
    saved = undefined;
  }
  if (!saved || !saved.screens) {
    if (!silent) {
      notifyToast(`No saved ${modeTag} layout found (press ${ALTMETA_LABEL}+F5 to save)`, 1.5);
    }
    return false;
  }

  if (typeof saved.gap === 'number' && !isNaN(saved.gap)) {
    CONFIG.GAP = Math.min(40, Math.max(0, Math.round(saved.gap)));
  }

  const screens = Screen.all();
  let savedWinPayload: SavedWindowsPayload | undefined;
  try {
    savedWinPayload = Storage.get<SavedWindowsPayload>(getActiveWindowsStorageKey(STATE.fakeNotionWM));
  } catch (e) {}

  let restoredAny = false;
  for (let i = 0; i < screens.length; i++) {
    const scr = screens[i];
    const savedScr = findSavedScreenEntry(saved, scr, i);
    if (!savedScr) continue;

    if (applySavedLayoutToScreen(scr, savedScr)) {
      // Also restore saved per-window floatRects for currently open windows (for independent floating workspaces)
      const savedWinScr = findSavedScreenWindowsEntry(savedWinPayload, scr, i);
      if (savedWinScr && Array.isArray(savedWinScr.frames)) {
        const allEntries: SavedWindowEntry[] = [];
        for (const sf of savedWinScr.frames) {
          if (sf && Array.isArray(sf.windows)) allEntries.push(...sf.windows);
        }
        for (const hStr of Object.keys(STATE.windows)) {
          const h = Number(hStr);
          const meta = STATE.windows[h];
          if (!meta || !meta.win) continue;
          const titleLower = safeWindowTitle(meta.win).toLowerCase();
          const appLower = (meta.appName || '').toLowerCase();
          const bundleId = meta.bundleId || getWindowBundleId(meta.win);
          const match =
            allEntries.find((e) => e.floatRect && e.hash === h) ||
            allEntries.find(
              (e) =>
                e.floatRect &&
                ((e.bundleId && bundleId && e.bundleId === bundleId) ||
                  (e.appName && e.appName.toLowerCase() === appLower)) &&
                e.title &&
                e.title.toLowerCase() === titleLower
            ) ||
            allEntries.find(
              (e) =>
                e.floatRect &&
                ((e.bundleId && bundleId && e.bundleId === bundleId) ||
                  (e.appName && e.appName.toLowerCase() === appLower))
            );
          if (match && match.floatRect && match.floatRect.width >= 100 && match.floatRect.height >= 60) {
            meta.floatRect = { ...match.floatRect };
            meta.lastAppliedRect = null;
          }
          if (match && match.pseudotiled) {
            STATE.pseudotiled.add(h);
            meta.lastAppliedRect = null;
          }
        }
      }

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

// ============================================================================
// WINDOW / APP-TO-FRAME SAVE & RESTORE (META+F6 / ALTMETA+F6)
// ============================================================================

function collectFramesWithPaths(
  node: LayoutNode | null | undefined,
  path: string,
  out: { frame: FrameNode; path: string }[]
): void {
  if (!node) return;
  if (node.type === 'frame') {
    out.push({ frame: node, path });
    return;
  }
  collectFramesWithPaths(node.first, path ? `${path}.0` : '0', out);
  collectFramesWithPaths(node.second, path ? `${path}.1` : '1', out);
}

function findFrameByTreePath(root: LayoutNode | null | undefined, path: string): FrameNode | null {
  if (!root) return null;
  if (!path) {
    return root.type === 'frame' ? root : null;
  }
  const steps = path.split('.');
  let cur: LayoutNode = root;
  for (const step of steps) {
    if (cur.type !== 'split') return null;
    if (step === '0') cur = cur.first;
    else if (step === '1') cur = cur.second;
    else return null;
  }
  return cur.type === 'frame' ? cur : null;
}

function getWindowBundleId(win: Window): string | null {
  try {
    const app = win.app();
    return app ? app.bundleIdentifier() || null : null;
  } catch (e) {
    return null;
  }
}

export function saveWindowAssignments(silent?: boolean, forceFakeNotion?: boolean): boolean {
  if (typeof Storage === 'undefined') {
    notifyToast('Storage API unavailable', 1.4);
    return false;
  }
  const scr = currentScreen();
  if (scr) getScreenState(scr);

  const screensPayload: Record<string, SavedScreenWindows> = {};
  let totalWindows = 0;

  for (const sid of Object.keys(STATE.screens)) {
    const ss = STATE.screens[sid];
    const framesOut: SavedFrameWindows[] = [];

    const serializeFrame = (
      frame: FrameNode,
      framePath: string,
      isScratchpad: boolean,
      wsIndex: number,
      wsName: string,
      isFloatingWs: boolean
    ) => {
      normalizeFrameTabsAndScroll(frame, undefined, false);
      const winEntries: SavedWindowEntry[] = [];
      for (let i = 0; i < frame.tabs.length; i++) {
        const h = frame.tabs[i];
        if (STATE.fullScreenWinHashes.has(h)) continue;
        const meta = STATE.windows[h];
        if (!meta || !meta.win) continue;
        const title = safeWindowTitle(meta.win);
        let floatRect: Rectangle | null =
          frame.isFloating && STATE.pseudotiled.has(h)
            ? meta.pseudoFloatRect
              ? { ...meta.pseudoFloatRect }
              : meta.floatRect
              ? { ...meta.floatRect }
              : null
            : meta.floatRect
            ? { ...meta.floatRect }
            : null;
        if ((isFloatingWs || frame.isFloating) && !STATE.parked.has(h)) {
          try {
            const live = meta.win.frame();
            if (live && live.width >= 100 && live.height >= 60) {
              floatRect = { x: live.x, y: live.y, width: live.width, height: live.height };
              if (frame.isFloating && STATE.pseudotiled.has(h)) {
                meta.pseudoFloatRect = { ...floatRect };
              } else {
                meta.floatRect = { ...floatRect };
              }
            }
          } catch (e) {}
        }
        winEntries.push({
          hash: h,
          bundleId: meta.bundleId || getWindowBundleId(meta.win),
          appName: meta.appName || 'App',
          title,
          rawTitle: meta.rawTitle || '',
          isActive: i === frame.activeTab,
          floatRect,
          pseudotiled: STATE.pseudotiled.has(h) || undefined,
        });
        totalWindows++;
      }
      if (winEntries.length > 0) {
        framesOut.push({
          isScratchpad,
          wsIndex,
          wsName,
          frameId: frame.id,
          framePath,
          windows: winEntries,
        });
      }
    };

    for (const ws of ss.workspaces) {
      const wsFrames: { frame: FrameNode; path: string }[] = [];
      collectFramesWithPaths(ws.root, '', wsFrames);
      for (const item of wsFrames) {
        serializeFrame(item.frame, item.path, false, ws.index, ws.name, Boolean(ws.floating));
      }
      const wsFloatFrames = getContainerFloatingFrames(ws);
      for (let fi = 0; fi < wsFloatFrames.length; fi++) {
        serializeFrame(wsFloatFrames[fi], `FF:${fi}`, false, ws.index, ws.name, true);
      }
    }

    const spFrames: { frame: FrameNode; path: string }[] = [];
    collectFramesWithPaths(ss.scratchpad.root, '', spFrames);
    for (const item of spFrames) {
      serializeFrame(item.frame, item.path, true, -1, 'Scratchpad', false);
    }
    const spFloatFrames = getContainerFloatingFrames(ss.scratchpad);
    for (let fi = 0; fi < spFloatFrames.length; fi++) {
      serializeFrame(spFloatFrames[fi], `FF:${fi}`, true, -1, 'Scratchpad', true);
    }

    screensPayload[sid] = { screenId: sid, frames: framesOut };
  }

  const payload: SavedWindowsPayload = {
    version: 1,
    savedAt: nowMs(),
    screens: screensPayload,
  };

  const useFakeNotion = forceFakeNotion !== undefined ? forceFakeNotion : STATE.fakeNotionWM;
  const modeTag = useFakeNotion ? 'fakeNotion' : 'hlwm';
  try {
    Storage.set(getActiveWindowsStorageKey(useFakeNotion), payload);
  } catch (e) {
    notifyToast('Failed to save window assignments', 1.5);
    return false;
  }

  if (!silent) {
    notifyToast(`💾 [${modeTag}] Saved ${totalWindows} window-to-frame assignment${totalWindows === 1 ? '' : 's'}`, 1.5);
  }
  return true;
}

function findSavedScreenWindowsEntry(
  savedPayload: SavedWindowsPayload | null | undefined,
  scr: Screen,
  screenIdx?: number
): SavedScreenWindows | null {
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

export function restoreWindowAssignments(silent?: boolean): boolean {
  if (typeof Storage === 'undefined') return false;
  dlog('cycle', () => 'restore window-assignments start');
  const modeTag = STATE.fakeNotionWM ? 'fakeNotion' : 'hlwm';
  let saved: SavedWindowsPayload | undefined;
  try {
    saved = Storage.get<SavedWindowsPayload>(getActiveWindowsStorageKey(STATE.fakeNotionWM));
  } catch (e) {
    saved = undefined;
  }
  if (!saved || !saved.screens) {
    if (!silent) {
      notifyToast(`No saved ${modeTag} window map found (press ${ALTMETA_LABEL}+F5 to save)`, 1.5);
    }
    return false;
  }

  const screens = Screen.all();
  let totalRestored = 0;

  for (let sIdx = 0; sIdx < screens.length; sIdx++) {
    const scr = screens[sIdx];
    const ss = getScreenState(scr);
    if (!ss) continue;
    const savedScr = findSavedScreenWindowsEntry(saved, scr, sIdx);
    if (!savedScr || !Array.isArray(savedScr.frames) || savedScr.frames.length === 0) continue;

    // 1. Resolve only saved entries whose workspace AND frame path match the current layout
    interface ResolvedTarget {
      savedFrame: SavedFrameWindows;
      targetFrame: FrameNode;
      matchedBySlot: (number | null)[];
    }
    const resolvedTargets: ResolvedTarget[] = [];
    for (const sf of savedScr.frames) {
      if (!sf || !Array.isArray(sf.windows) || sf.windows.length === 0) continue;
      let targetFrame: FrameNode | null = null;
      if (sf.framePath.startsWith('FF:')) {
        const ffIdx = parseInt(sf.framePath.slice(3), 10);
        const container = sf.isScratchpad ? ss.scratchpad : ss.workspaces[sf.wsIndex];
        if (container && !isNaN(ffIdx) && ffIdx >= 0) {
          const ffList = ensureContainerFloatingFrames(container);
          while (ffList.length <= ffIdx) {
            const sampleRect = sf.windows.find((w) => w.floatRect)?.floatRect || {
              x: 200,
              y: 140,
              width: 800,
              height: 560,
            };
            ffList.push(createFloatingFrameNode(sampleRect));
          }
          targetFrame = ffList[ffIdx];
        }
      } else if (sf.isScratchpad) {
        targetFrame = findFrameByTreePath(ss.scratchpad.root, sf.framePath);
      } else {
        const ws = ss.workspaces[sf.wsIndex];
        if (ws) {
          targetFrame = findFrameByTreePath(ws.root, sf.framePath);
        }
      }
      if (targetFrame) {
        resolvedTargets.push({
          savedFrame: sf,
          targetFrame,
          matchedBySlot: sf.windows.map(() => null),
        });
      }
    }
    if (resolvedTargets.length === 0) continue;

    // 2. Gather live tracked non-fullscreen windows on this screen
    interface LiveCandidate {
      hash: number;
      bundleId: string | null;
      appNameLower: string;
      titleLower: string;
      rawTitleLower: string;
    }
    const candidates: LiveCandidate[] = [];
    const sid = scr.identifier();
    for (const hStr of Object.keys(STATE.windows)) {
      const h = Number(hStr);
      if (STATE.fullScreenWinHashes.has(h)) continue;
      const meta = STATE.windows[h];
      if (!meta || !meta.win) continue;
      try {
        const wScr = meta.win.screen();
        if (wScr && wScr.identifier() !== sid) continue;
        if (meta.win.isFullScreen()) continue;
      } catch (e) {
        continue;
      }
      candidates.push({
        hash: h,
        bundleId: getWindowBundleId(meta.win),
        appNameLower: (meta.appName || '').toLowerCase(),
        titleLower: safeWindowTitle(meta.win).toLowerCase(),
        rawTitleLower: (meta.rawTitle || '').toLowerCase(),
      });
    }

    const usedHashes = new Set<number>();
    const sameApp = (entry: SavedWindowEntry, cand: LiveCandidate): boolean => {
      if (entry.bundleId && cand.bundleId) return entry.bundleId === cand.bundleId;
      return Boolean(entry.appName) && entry.appName.toLowerCase() === cand.appNameLower;
    };

    // 3. Multi-pass greedy matching: exact hash -> app+exact title -> app+partial title -> app only
    const matchPasses: ((entry: SavedWindowEntry, cand: LiveCandidate) => boolean)[] = [
      (entry, cand) => cand.hash === entry.hash,
      (entry, cand) => {
        if (!sameApp(entry, cand)) return false;
        const et = (entry.title || '').toLowerCase();
        const er = (entry.rawTitle || '').toLowerCase();
        return (et.length > 0 && cand.titleLower === et) || (er.length > 0 && cand.rawTitleLower === er);
      },
      (entry, cand) => {
        if (!sameApp(entry, cand)) return false;
        const et = (entry.title || '').toLowerCase();
        if (et.length < 3 || cand.titleLower.length < 3) return false;
        return cand.titleLower.includes(et) || et.includes(cand.titleLower);
      },
      (entry, cand) => sameApp(entry, cand),
    ];

    for (const predicate of matchPasses) {
      for (const rt of resolvedTargets) {
        for (let i = 0; i < rt.savedFrame.windows.length; i++) {
          if (rt.matchedBySlot[i] !== null) continue;
          const entry = rt.savedFrame.windows[i];
          const match = candidates.find((c) => !usedHashes.has(c.hash) && predicate(entry, c));
          if (match) {
            rt.matchedBySlot[i] = match.hash;
            usedHashes.add(match.hash);
          }
        }
      }
    }

    // 4. Move matched windows into their matching frames (preserving saved tab order & active tab)
    const affectedFrames = new Set<FrameNode>();
    let restoredOnScreen = 0;

    for (const rt of resolvedTargets) {
      let desiredActiveHash: number | null = null;
      for (let i = 0; i < rt.matchedBySlot.length; i++) {
        const h = rt.matchedBySlot[i];
        if (h === null) continue;
        const prevLoc = findWindowLocation(h);
        if (prevLoc && prevLoc.type !== 'floating') {
          affectedFrames.add(prevLoc.frame);
        }
        detachWindowEverywhere(h, rt.targetFrame.id);
        if (!rt.targetFrame.tabs.includes(h)) {
          rt.targetFrame.tabs.push(h);
        }
        if (rt.targetFrame.isFloating) {
          STATE.floating.add(h);
        }
        if (STATE.windows[h]) {
          STATE.windows[h].lastAppliedRect = null;
          if (rt.targetFrame.isFloating) {
            STATE.windows[h].lastPlacement = {
              screenId: ss.screenId,
              isScratchpad: rt.savedFrame.isScratchpad,
              wsIndex: rt.savedFrame.isScratchpad ? ss.activeWsIndex : rt.savedFrame.wsIndex,
              frameId: rt.targetFrame.id,
            };
          }
          const savedFloat = rt.savedFrame.windows[i].floatRect;
          if (savedFloat && savedFloat.width >= 100 && savedFloat.height >= 60) {
            if (rt.targetFrame.isFloating && rt.savedFrame.windows[i].pseudotiled) {
              STATE.windows[h].pseudoFloatRect = { ...savedFloat };
            } else {
              STATE.windows[h].floatRect = { ...savedFloat };
              if (rt.targetFrame.isFloating) {
                rt.targetFrame.floatRect = { ...savedFloat };
              }
            }
          }
          if (rt.savedFrame.windows[i].pseudotiled) {
            STATE.pseudotiled.add(h);
          } else {
            STATE.pseudotiled.delete(h);
          }
        }
        if (rt.savedFrame.windows[i].isActive) {
          desiredActiveHash = h;
        }
        affectedFrames.add(rt.targetFrame);
        restoredOnScreen++;
      }
      if (desiredActiveHash !== null) {
        const idx = rt.targetFrame.tabs.indexOf(desiredActiveHash);
        if (idx !== -1) {
          rt.targetFrame.activeTab = idx;
        }
      }
      normalizeFrameTabsAndScroll(rt.targetFrame);
    }

    for (const f of affectedFrames) {
      normalizeFrameTabsAndScroll(f);
      for (const h of f.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }

    if (restoredOnScreen > 0) {
      totalRestored += restoredOnScreen;
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: !silent });
    }
  }

  if (!silent) {
    notifyToast(
      totalRestored > 0
        ? `📂 Restored ${totalRestored} window${totalRestored === 1 ? '' : 's'} to matching frames`
        : 'No matching workspace/frame windows to restore',
      1.4
    );
  }
  return totalRestored > 0;
}

// ============================================================================
// RESTORE + LAUNCH CLOSED APPS INTO MATCHING FRAMES (META+F7)
// ============================================================================

let restoreLaunchRunId = 0;

function findRunningAppForEntry(entry: SavedWindowEntry): App | undefined {
  try {
    const allApps = App.all();
    if (entry.bundleId) {
      const byBid = allApps.find((a) => {
        try {
          return !a.isTerminated() && a.bundleIdentifier() === entry.bundleId;
        } catch (e) {
          return false;
        }
      });
      if (byBid) return byBid;
    }
    if (entry.appName) {
      const byName = App.get(entry.appName);
      if (byName && !byName.isTerminated()) return byName;
      const lower = entry.appName.toLowerCase();
      return allApps.find((a) => {
        try {
          return !a.isTerminated() && (a.name() || '').toLowerCase() === lower;
        } catch (e) {
          return false;
        }
      });
    }
  } catch (e) {}
  return undefined;
}

function getAppWindowHashSet(app: App | undefined): Set<number> {
  const out = new Set<number>();
  if (!app) return out;
  try {
    const wins = app.windows() || [];
    for (const w of wins) {
      const h = Number(w.hash()) || 0;
      if (h) out.add(h);
    }
  } catch (e) {}
  return out;
}

function launchAppForEntry(entry: SavedWindowEntry, onLaunchDone: (ok: boolean) => void): void {
  openApp(entry.appName, entry.bundleId, onLaunchDone);
}

export function restoreAndLaunchWindowAssignments(silent?: boolean): boolean {
  if (typeof Storage === 'undefined') return false;
  dlog('cycle', () => 'restore+launch window-assignments start');
  const modeTag = STATE.fakeNotionWM ? 'fakeNotion' : 'hlwm';
  let saved: SavedWindowsPayload | undefined;
  try {
    saved = Storage.get<SavedWindowsPayload>(getActiveWindowsStorageKey(STATE.fakeNotionWM));
  } catch (e) {
    saved = undefined;
  }
  if (!saved || !saved.screens) {
    if (!silent) {
      notifyToast(`No saved ${modeTag} window map found (press ${ALTMETA_LABEL}+F5 to save)`, 1.5);
    }
    return false;
  }

  const runId = ++restoreLaunchRunId;
  const screens = Screen.all();

  interface ResolvedTarget {
    screen: Screen;
    savedFrame: SavedFrameWindows;
    targetFrame: FrameNode;
    wsLabel: string;
    matchedBySlot: (number | null)[];
  }

  const resolvedTargets: ResolvedTarget[] = [];
  const usedHashes = new Set<number>();
  const touchedScreens = new Set<Screen>();

  interface LiveCandidate {
    hash: number;
    screenId: string;
    bundleId: string | null;
    appNameLower: string;
    titleLower: string;
    rawTitleLower: string;
  }

  const allCandidates: LiveCandidate[] = [];
  for (const hStr of Object.keys(STATE.windows)) {
    const h = Number(hStr);
    if (STATE.fullScreenWinHashes.has(h)) continue;
    const meta = STATE.windows[h];
    if (!meta || !meta.win) continue;
    let wSid = '';
    try {
      if (meta.win.isFullScreen()) continue;
      const wScr = meta.win.screen() || Screen.main();
      wSid = wScr ? wScr.identifier() : '';
    } catch (e) {
      continue;
    }
    allCandidates.push({
      hash: h,
      screenId: wSid,
      bundleId: meta.bundleId || getWindowBundleId(meta.win),
      appNameLower: (meta.appName || '').toLowerCase(),
      titleLower: safeWindowTitle(meta.win).toLowerCase(),
      rawTitleLower: (meta.rawTitle || '').toLowerCase(),
    });
  }

  // 1. Resolve ONLY saved entries whose workspace & frame path match the current layout
  for (let sIdx = 0; sIdx < screens.length; sIdx++) {
    const scr = screens[sIdx];
    const ss = getScreenState(scr);
    if (!ss) continue;
    const savedScr = findSavedScreenWindowsEntry(saved, scr, sIdx);
    if (!savedScr || !Array.isArray(savedScr.frames) || savedScr.frames.length === 0) continue;

    for (const sf of savedScr.frames) {
      if (!sf || !Array.isArray(sf.windows) || sf.windows.length === 0) continue;
      let targetFrame: FrameNode | null = null;
      let wsLabel = 'SP';
      if (sf.framePath.startsWith('FF:')) {
        const ffIdx = parseInt(sf.framePath.slice(3), 10);
        const container = sf.isScratchpad ? ss.scratchpad : ss.workspaces[sf.wsIndex];
        if (!sf.isScratchpad && ss.workspaces[sf.wsIndex]) {
          wsLabel = String(ss.workspaces[sf.wsIndex].index + 1);
        }
        if (container && !isNaN(ffIdx) && ffIdx >= 0) {
          const ffList = ensureContainerFloatingFrames(container);
          while (ffList.length <= ffIdx) {
            const sampleRect = sf.windows.find((w) => w.floatRect)?.floatRect || {
              x: 200,
              y: 140,
              width: 800,
              height: 560,
            };
            ffList.push(createFloatingFrameNode(sampleRect));
          }
          targetFrame = ffList[ffIdx];
        }
      } else if (sf.isScratchpad) {
        targetFrame = findFrameByTreePath(ss.scratchpad.root, sf.framePath);
      } else {
        const ws = ss.workspaces[sf.wsIndex];
        if (ws) {
          targetFrame = findFrameByTreePath(ws.root, sf.framePath);
          wsLabel = String(ws.index + 1);
        }
      }
      if (targetFrame) {
        resolvedTargets.push({
          screen: scr,
          savedFrame: sf,
          targetFrame,
          wsLabel,
          matchedBySlot: sf.windows.map(() => null),
        });
      }
    }
  }

  const totalCount = resolvedTargets.reduce((sum, rt) => sum + rt.savedFrame.windows.length, 0);
  if (totalCount === 0) {
    if (!silent) notifyToast('No matching workspaces/frames to restore', 1.4);
    return false;
  }

  const sameApp = (entry: SavedWindowEntry, cand: LiveCandidate): boolean => {
    if (entry.bundleId && cand.bundleId) return entry.bundleId === cand.bundleId;
    return Boolean(entry.appName) && entry.appName.toLowerCase() === cand.appNameLower;
  };

  // 2. Phase 1: match already-open windows on the same screen first
  const matchPasses: ((entry: SavedWindowEntry, cand: LiveCandidate) => boolean)[] = [
    (entry, cand) => cand.hash === entry.hash,
    (entry, cand) => {
      if (!sameApp(entry, cand)) return false;
      const et = (entry.title || '').toLowerCase();
      const er = (entry.rawTitle || '').toLowerCase();
      return (et.length > 0 && cand.titleLower === et) || (er.length > 0 && cand.rawTitleLower === er);
    },
    (entry, cand) => {
      if (!sameApp(entry, cand)) return false;
      const et = (entry.title || '').toLowerCase();
      if (et.length < 3 || cand.titleLower.length < 3) return false;
      return cand.titleLower.includes(et) || et.includes(cand.titleLower);
    },
    (entry, cand) => sameApp(entry, cand),
  ];

  for (const predicate of matchPasses) {
    for (const rt of resolvedTargets) {
      const sid = rt.screen.identifier();
      for (let i = 0; i < rt.savedFrame.windows.length; i++) {
        if (rt.matchedBySlot[i] !== null) continue;
        const entry = rt.savedFrame.windows[i];
        const match = allCandidates.find(
          (c) => !usedHashes.has(c.hash) && (!c.screenId || c.screenId === sid) && predicate(entry, c)
        );
        if (match) {
          rt.matchedBySlot[i] = match.hash;
          usedHashes.add(match.hash);
        }
      }
    }
  }

  let processed = 0;
  let restored = 0;
  let opened = 0;
  let skipped = 0;

  const updateProgress = (
    scr: Screen,
    wsLabel: string,
    entry: SavedWindowEntry,
    action: 'restoring' | 'opening'
  ) => {
    const rawLabel = entry.appName || entry.title || 'App';
    const appLabel = rawLabel.length > 18 ? rawLabel.slice(0, 17) + '…' : rawLabel;
    STATE.restoreProgress = {
      current: processed,
      total: totalCount,
      wsLabel,
      appLabel,
      action,
      restored,
      opened,
      skipped,
    };
    renderPersistentHUD(scr);
    if (!STATE.hudVisible && !silent) {
      notifyToast(`[${processed}/${totalCount}] [${wsLabel}:${appLabel}] ${action === 'opening' ? 'opening…' : 'restored'}`, 1.2);
    }
  };

  // Move already-matched live windows into their matched frames immediately
  const affectedFrames = new Set<FrameNode>();
  interface LaunchItem {
    screen: Screen;
    targetFrame: FrameNode;
    wsLabel: string;
    entry: SavedWindowEntry;
  }
  const launchQueue: LaunchItem[] = [];

  for (const rt of resolvedTargets) {
    let desiredActiveHash: number | null = null;
    for (let i = 0; i < rt.savedFrame.windows.length; i++) {
      const entry = rt.savedFrame.windows[i];
      const h = rt.matchedBySlot[i];
      if (h !== null) {
        const prevLoc = findWindowLocation(h);
        if (prevLoc && prevLoc.type !== 'floating') {
          affectedFrames.add(prevLoc.frame);
        }
        detachWindowEverywhere(h, rt.targetFrame.id);
        if (!rt.targetFrame.tabs.includes(h)) {
          rt.targetFrame.tabs.push(h);
        }
        if (rt.targetFrame.isFloating) {
          STATE.floating.add(h);
        }
        if (STATE.windows[h]) {
          STATE.windows[h].lastAppliedRect = null;
          if (rt.targetFrame.isFloating) {
            const rtSs = getScreenState(rt.screen);
            STATE.windows[h].lastPlacement = {
              screenId: rt.screen.identifier(),
              isScratchpad: rt.savedFrame.isScratchpad,
              wsIndex: rt.savedFrame.isScratchpad ? (rtSs ? rtSs.activeWsIndex : 0) : rt.savedFrame.wsIndex,
              frameId: rt.targetFrame.id,
            };
          }
          if (entry.floatRect && entry.floatRect.width >= 100 && entry.floatRect.height >= 60) {
            if (rt.targetFrame.isFloating && entry.pseudotiled) {
              STATE.windows[h].pseudoFloatRect = { ...entry.floatRect };
            } else {
              STATE.windows[h].floatRect = { ...entry.floatRect };
              if (rt.targetFrame.isFloating) {
                rt.targetFrame.floatRect = { ...entry.floatRect };
              }
            }
          }
          if (entry.pseudotiled) {
            STATE.pseudotiled.add(h);
          } else {
            STATE.pseudotiled.delete(h);
          }
        }
        if (entry.isActive) {
          desiredActiveHash = h;
        }
        affectedFrames.add(rt.targetFrame);
        touchedScreens.add(rt.screen);
        processed++;
        restored++;
        updateProgress(rt.screen, rt.wsLabel, entry, 'restoring');
      } else {
        launchQueue.push({
          screen: rt.screen,
          targetFrame: rt.targetFrame,
          wsLabel: rt.wsLabel,
          entry,
        });
      }
    }
    if (desiredActiveHash !== null) {
      const idx = rt.targetFrame.tabs.indexOf(desiredActiveHash);
      if (idx !== -1) rt.targetFrame.activeTab = idx;
    }
  }

  for (const f of affectedFrames) {
    normalizeFrameTabsAndScroll(f);
    for (const h of f.tabs) {
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
  }
  for (const scr of touchedScreens) {
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: false });
  }

  const finishAll = () => {
    if (runId !== restoreLaunchRunId) return;
    STATE.restoreProgress = null;
    for (const scr of touchedScreens) {
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: !silent });
    }
    renderPersistentHUD();
    renderFrameTabBars();
    if (!silent) {
      const parts = [`✓${restored} restored`, `↗${opened} opened`];
      if (skipped > 0) parts.push(`⊘${skipped} skipped`);
      notifyToast(`📂 [${totalCount}/${totalCount}] ${parts.join(' · ')}`, 2.2);
    }
  };

  if (launchQueue.length === 0) {
    finishAll();
    return restored > 0;
  }

  // 3. Phase 2: sequentially launch closed/unavailable apps and place their new windows into matched frames
  let queueIdx = 0;

  const processNextLaunch = () => {
    if (runId !== restoreLaunchRunId) return;
    if (queueIdx >= launchQueue.length) {
      finishAll();
      return;
    }

    const item = launchQueue[queueIdx++];
    processed++;
    updateProgress(item.screen, item.wsLabel, item.entry, 'opening');

    const beforeApp = findRunningAppForEntry(item.entry);
    const beforeWinHashes = getAppWindowHashSet(beforeApp);

    launchAppForEntry(item.entry, (ok) => {
      if (runId !== restoreLaunchRunId) return;
      if (!ok) {
        skipped++;
        Timer.after(0.05, processNextLaunch);
        return;
      }

      let attempts = 0;
      const maxAttempts = 16; // up to ~4.0s per app

      const pollForWindow = () => {
        if (runId !== restoreLaunchRunId) return;
        attempts++;

        let foundWin: Window | null = null;
        try {
          const app = findRunningAppForEntry(item.entry);
          if (app) {
            const wins = app.windows() || [];
            // Prefer a brand-new manageable window not present before launch & not already claimed
            for (const w of wins) {
              if (!isManageableWindow(w, true)) continue;
              const h = registerWindow(w);
              if (!h || usedHashes.has(h)) continue;
              if (!beforeWinHashes.has(h)) {
                foundWin = w;
                break;
              }
            }
            // Fallback: any unmatched manageable window of this app
            if (!foundWin) {
              for (const w of wins) {
                if (!isManageableWindow(w, true)) continue;
                const h = registerWindow(w);
                if (h && !usedHashes.has(h)) {
                  foundWin = w;
                  break;
                }
              }
            }
          }
        } catch (e) {}

        if (foundWin) {
          const h = attachWindowToFrame(foundWin, item.targetFrame);
          if (h) {
            usedHashes.add(h);
            if (
              STATE.windows[h] &&
              item.entry.floatRect &&
              item.entry.floatRect.width >= 100 &&
              item.entry.floatRect.height >= 60
            ) {
              if (item.targetFrame.isFloating && item.entry.pseudotiled) {
                STATE.windows[h].pseudoFloatRect = { ...item.entry.floatRect };
              } else {
                STATE.windows[h].floatRect = { ...item.entry.floatRect };
              }
              STATE.windows[h].lastAppliedRect = null;
            }
            if (item.entry.pseudotiled) {
              STATE.pseudotiled.add(h);
              if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
            } else if (item.targetFrame.isFloating) {
              STATE.pseudotiled.delete(h);
              if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
            }
            if (!item.entry.isActive && item.targetFrame.tabs.length > 1) {
              // Keep previously restored active tab if this newly opened tab wasn't the active one
              normalizeFrameTabsAndScroll(item.targetFrame);
            }
            touchedScreens.add(item.screen);
            opened++;
            applyLayout(item.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: false });
          } else {
            skipped++;
          }
          Timer.after(0.08, processNextLaunch);
          return;
        }

        if (attempts < maxAttempts) {
          Timer.after(0.25, pollForWindow);
        } else {
          skipped++;
          Timer.after(0.05, processNextLaunch);
        }
      };

      Timer.after(0.25, pollForWindow);
    });
  };

  Timer.after(0.05, processNextLaunch);
  return true;
}
