import { notifyToast } from './hud';
import { applyLayout } from './layout';
import {
  STATE,
  currentScreen,
  getFocusedVirtualMonitor,
  getScreenState,
  getVisibleWorkspaceIndices,
  nextNodeId,
} from './state';
import {
  computeFrameRects,
  findFrameById,
  findNearestAncestorSplit,
  getLeafFrames,
} from './tree';
import type {
  CardinalDirection,
  FrameNode,
  LayoutNode,
  ScratchpadBox,
  ScreenState,
  SplitDirection,
  SplitNode,
  VirtualMonitor,
} from './types/wm';
import { CONFIG } from './config';

export const PHYSICAL_MONITOR_NODE_ID = 'physical';

function createMonitorLeaf(monitorId: string): FrameNode {
  return {
    id: monitorId,
    type: 'frame',
    tabs: [],
    activeTab: 0,
    tabScrollOffset: 0,
    maxH: false,
    maxV: false,
    layout: 'max',
  };
}

function replaceNodeInTree(node: LayoutNode, targetId: string, replacement: LayoutNode): LayoutNode {
  if (node.id === targetId) return replacement;
  if (node.type === 'frame') return node;
  return {
    ...node,
    first: replaceNodeInTree(node.first, targetId, replacement),
    second: replaceNodeInTree(node.second, targetId, replacement),
  };
}

function removeLeafIdFromTree(node: LayoutNode | null, targetId: string): LayoutNode | null {
  if (!node) return null;
  if (node.type === 'frame') {
    return node.id === targetId ? null : node;
  }
  const left = removeLeafIdFromTree(node.first, targetId);
  const right = removeLeafIdFromTree(node.second, targetId);
  if (!left && !right) return null;
  if (!left) return right;
  if (!right) return left;
  return { ...node, first: left, second: right };
}

export function getActiveMonitorNodeId(ss: ScreenState): string {
  const vm = getFocusedVirtualMonitor(ss);
  return vm ? vm.id : PHYSICAL_MONITOR_NODE_ID;
}

export function syncMonitorBoxesFromTree(ss: ScreenState): void {
  if (!ss.monitorTree) return;

  const visibleVmIds = new Set(ss.virtualMonitors.filter((v) => v.visible).map((v) => v.id));
  let tree: LayoutNode | null = ss.monitorTree;
  for (const leaf of getLeafFrames(tree)) {
    if (leaf.id !== PHYSICAL_MONITOR_NODE_ID && !visibleVmIds.has(leaf.id)) {
      tree = removeLeafIdFromTree(tree, leaf.id);
    }
  }

  if (!tree || (tree.type === 'frame' && tree.id === PHYSICAL_MONITOR_NODE_ID)) {
    ss.monitorTree = null;
    ss.physicalBox = null;
    return;
  }

  ss.monitorTree = tree;
  const unitBounds: Rectangle = { x: 0, y: 0, width: 1000, height: 1000 };
  const rects = computeFrameRects(tree, unitBounds, 0);

  const physRect = rects[PHYSICAL_MONITOR_NODE_ID];
  if (physRect) {
    ss.physicalBox = {
      x: physRect.x / 1000,
      y: physRect.y / 1000,
      w: physRect.width / 1000,
      h: physRect.height / 1000,
    };
  }

  for (const vm of ss.virtualMonitors) {
    const r = rects[vm.id];
    if (r) {
      vm.box = {
        x: r.x / 1000,
        y: r.y / 1000,
        w: r.width / 1000,
        h: r.height / 1000,
      };
    }
  }
}

export function ensureMonitorTree(ss: ScreenState): LayoutNode {
  if (ss.monitorTree) {
    syncMonitorBoxesFromTree(ss);
    if (ss.monitorTree) return ss.monitorTree;
  }

  let root: LayoutNode = createMonitorLeaf(PHYSICAL_MONITOR_NODE_ID);
  const visibleVms = ss.virtualMonitors.filter((v) => v.visible);
  for (const vm of visibleVms) {
    root = {
      id: nextNodeId('MS'),
      type: 'split',
      dir: 'v',
      ratio: 0.5,
      first: root,
      second: createMonitorLeaf(vm.id),
    };
  }
  ss.monitorTree = root;
  syncMonitorBoxesFromTree(ss);
  return ss.monitorTree || root;
}

function clampBox(box: ScratchpadBox): ScratchpadBox {
  const w = Math.min(1, Math.max(0.2, box.w));
  const h = Math.min(1, Math.max(0.2, box.h));
  const x = Math.min(1 - w, Math.max(0, box.x));
  const y = Math.min(1 - h, Math.max(0, box.y));
  return { x, y, w, h };
}

function invalidateAllWindowRects(ss: ScreenState): void {
  for (const ws of ss.workspaces) {
    for (const f of getLeafFrames(ws.root)) {
      for (const h of f.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }
  }
}

export function findVirtualMonitorByWs(ss: ScreenState, wsIndex: number): VirtualMonitor | null {
  return ss.virtualMonitors.find((v) => v.visible && v.wsIndex === wsIndex) || null;
}

export function findFirstFreeWorkspaceIndex(ss: ScreenState, excludeWsIndex?: number): number | null {
  const visible = getVisibleWorkspaceIndices(ss);
  if (excludeWsIndex !== undefined) visible.add(excludeWsIndex);

  // Prefer previously used workspace if it's free
  if (ss.prevWsIndex !== null && !visible.has(ss.prevWsIndex)) {
    return ss.prevWsIndex;
  }
  for (let i = 0; i < ss.workspaces.length; i++) {
    if (!visible.has(i)) return i;
  }
  return null;
}

function nextDefaultVmBox(count: number): ScratchpadBox {
  const off = (count * 0.04) % 0.16;
  return clampBox({ x: 0.12 + off, y: 0.12 + off, w: 0.68, h: 0.72 });
}

function cleanupPhysicalBoxIfNoVisibleVMs(ss: ScreenState): void {
  const hasVisible = ss.virtualMonitors.some((v) => v.visible);
  if (!hasVisible) {
    ss.physicalBox = null;
    ss.monitorTree = null;
    ss.activeVirtualMonitorId = null;
  } else if (ss.monitorTree) {
    syncMonitorBoxesFromTree(ss);
  }
}

/**
 * META+F8: Creates a new overlapping Virtual Monitor bound to an unshown workspace (no mirroring).
 */
export function createVirtualMonitor(requestedWsIndex?: number, customName?: string): VirtualMonitor | null {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return null;

  const visible = getVisibleWorkspaceIndices(ss);
  let wsIndex: number | null =
    requestedWsIndex !== undefined && requestedWsIndex >= 0 && requestedWsIndex < ss.workspaces.length
      ? requestedWsIndex
      : null;

  if (wsIndex !== null && visible.has(wsIndex)) {
    notifyToast(`Workspace ${ss.workspaces[wsIndex].name} is already visible (no mirroring)`, 1.6);
    return null;
  }
  if (wsIndex === null) {
    wsIndex = findFirstFreeWorkspaceIndex(ss);
  }
  if (wsIndex === null) {
    notifyToast('All workspaces are already visible on monitors', 1.6);
    return null;
  }

  const num = ss.virtualMonitors.length + 1;
  const id = nextNodeId('VM');
  const vm: VirtualMonitor = {
    id,
    name: (customName && customName.trim()) || `VM${num}`,
    wsIndex,
    visible: true,
    box: nextDefaultVmBox(ss.virtualMonitors.length),
  };

  ss.virtualMonitors.push(vm);
  ss.activeVirtualMonitorId = vm.id;
  ss.lastVirtualMonitorId = vm.id;
  ss.scratchpad.focused = false;

  invalidateAllWindowRects(ss);
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`Created ${vm.name} → ${ss.workspaces[vm.wsIndex].name}`, 1.3);
  return vm;
}

/**
 * ALTMETA+F8:
 * - On physical monitor: pops the current workspace into a new Virtual Monitor (if not already virtualized)
 *   and switches the physical monitor to the next free unshown workspace.
 * - Inside a Virtual Monitor: docks/removes that Virtual Monitor back onto the physical monitor.
 */
export function virtualizeOrDockCurrentWorkspace(): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const focusedVm = getFocusedVirtualMonitor(ss);
  if (focusedVm) {
    // Dock this VM's workspace back onto the physical monitor and remove the VM
    const dockedWs = focusedVm.wsIndex;
    const vmName = focusedVm.name;
    ss.virtualMonitors = ss.virtualMonitors.filter((v) => v.id !== focusedVm.id);
    if (ss.lastVirtualMonitorId === focusedVm.id) {
      ss.lastVirtualMonitorId = ss.virtualMonitors[0] ? ss.virtualMonitors[0].id : null;
    }
    ss.activeVirtualMonitorId = null;
    ss.prevWsIndex = ss.activeWsIndex;
    ss.activeWsIndex = dockedWs;
    ss.scratchpad.focused = false;
    cleanupPhysicalBoxIfNoVisibleVMs(ss);
    invalidateAllWindowRects(ss);
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Docked ${vmName} (${ss.workspaces[dockedWs].name}) back to physical monitor`, 1.4);
    return;
  }

  // On physical monitor: virtualize current activeWsIndex if a free workspace exists for the physical monitor
  const currentWs = ss.activeWsIndex;
  const freeWsForPhysical = findFirstFreeWorkspaceIndex(ss, currentWs);
  if (freeWsForPhysical === null) {
    notifyToast('No free workspace available to leave on physical monitor', 1.6);
    return;
  }

  const num = ss.virtualMonitors.length + 1;
  const vm: VirtualMonitor = {
    id: nextNodeId('VM'),
    name: `VM${num}`,
    wsIndex: currentWs,
    visible: true,
    box: nextDefaultVmBox(ss.virtualMonitors.length),
  };

  ss.virtualMonitors.push(vm);
  ss.prevWsIndex = currentWs;
  ss.activeWsIndex = freeWsForPhysical;
  ss.activeVirtualMonitorId = vm.id;
  ss.lastVirtualMonitorId = vm.id;
  ss.scratchpad.focused = false;

  invalidateAllWindowRects(ss);
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(
    `Virtualized ${ss.workspaces[currentWs].name} → ${vm.name} (physical: ${ss.workspaces[freeWsForPhysical].name})`,
    1.6
  );
}

export function findVirtualMonitorByQuery(ss: ScreenState, query: string): VirtualMonitor | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  if (/^\d+$/.test(q)) {
    const idx = parseInt(q, 10) - 1;
    if (idx >= 0 && idx < ss.virtualMonitors.length) {
      return ss.virtualMonitors[idx];
    }
  }
  return (
    ss.virtualMonitors.find((v) => v.name.toLowerCase() === q || v.id.toLowerCase() === q) ||
    ss.virtualMonitors.find((v) => v.name.toLowerCase().startsWith(q)) ||
    ss.virtualMonitors.find((v) => v.name.toLowerCase().includes(q)) ||
    ss.virtualMonitors.find((v) => ss.workspaces[v.wsIndex]?.name.toLowerCase().includes(q)) ||
    null
  );
}

export function focusVirtualMonitor(vm: VirtualMonitor, scr?: Screen): void {
  const targetScr = scr || currentScreen();
  const ss = getScreenState(targetScr);
  if (!targetScr || !ss) return;

  if (!vm.visible) {
    // Ensure its bound workspace isn't currently shown elsewhere; if it is, pick a free one or swap
    const visible = getVisibleWorkspaceIndices(ss);
    if (visible.has(vm.wsIndex)) {
      const free = findFirstFreeWorkspaceIndex(ss);
      if (free === null) {
        notifyToast(`Cannot show ${vm.name}: ${ss.workspaces[vm.wsIndex].name} already in view`, 1.5);
        return;
      }
      vm.wsIndex = free;
    }
    vm.visible = true;
  }

  ss.activeVirtualMonitorId = vm.id;
  ss.lastVirtualMonitorId = vm.id;
  ss.scratchpad.focused = false;
  invalidateAllWindowRects(ss);
  applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
}

export function focusPhysicalMonitor(scr?: Screen): void {
  const targetScr = scr || currentScreen();
  const ss = getScreenState(targetScr);
  if (!targetScr || !ss) return;
  ss.activeVirtualMonitorId = null;
  ss.scratchpad.focused = false;
  applyLayout(targetScr, { forceResize: false, raiseAll: true, raiseActive: true, focusActive: true });
}

export function toggleFocusBetweenPhysicalAndLastVM(): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  if (ss.virtualMonitors.length === 0) {
    notifyToast('No Virtual Monitors (press META+F8 and type "cr" to create one)', 1.5);
    return;
  }

  if (getFocusedVirtualMonitor(ss)) {
    focusPhysicalMonitor(scr);
    return;
  }

  const target =
    ss.virtualMonitors.find((v) => v.id === ss.lastVirtualMonitorId) ||
    ss.virtualMonitors.find((v) => v.visible) ||
    ss.virtualMonitors[0];
  if (target) {
    focusVirtualMonitor(target, scr);
  }
}

export function hideVirtualMonitor(vm: VirtualMonitor, scr?: Screen): void {
  const targetScr = scr || currentScreen();
  const ss = getScreenState(targetScr);
  if (!targetScr || !ss) return;
  vm.visible = false;
  if (ss.activeVirtualMonitorId === vm.id) {
    const otherVisible = ss.virtualMonitors.find((v) => v.visible && v.id !== vm.id);
    ss.activeVirtualMonitorId = otherVisible ? otherVisible.id : null;
  }
  cleanupPhysicalBoxIfNoVisibleVMs(ss);
  invalidateAllWindowRects(ss);
  applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`Hidden ${vm.name}`, 1.2);
}

export function removeVirtualMonitor(vm: VirtualMonitor, scr?: Screen): void {
  const targetScr = scr || currentScreen();
  const ss = getScreenState(targetScr);
  if (!targetScr || !ss) return;
  const name = vm.name;
  ss.virtualMonitors = ss.virtualMonitors.filter((v) => v.id !== vm.id);
  if (ss.activeVirtualMonitorId === vm.id) {
    const otherVisible = ss.virtualMonitors.find((v) => v.visible);
    ss.activeVirtualMonitorId = otherVisible ? otherVisible.id : null;
  }
  if (ss.lastVirtualMonitorId === vm.id) {
    ss.lastVirtualMonitorId = ss.virtualMonitors[0] ? ss.virtualMonitors[0].id : null;
  }
  cleanupPhysicalBoxIfNoVisibleVMs(ss);
  invalidateAllWindowRects(ss);
  applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`Removed ${name}`, 1.2);
}

export function renameVirtualMonitor(vm: VirtualMonitor, newName: string, scr?: Screen): void {
  const targetScr = scr || currentScreen();
  const ss = getScreenState(targetScr);
  if (!targetScr || !ss) return;
  const idx = ss.virtualMonitors.indexOf(vm);
  const trimmed = newName.trim();
  vm.name = trimmed.length > 0 ? trimmed : `VM${idx + 1}`;
  applyLayout(targetScr, { forceResize: false, raiseActive: false, focusActive: false });
  notifyToast(`Renamed virtual monitor → ${vm.name}`, 1.2);
}

export function setVirtualMonitorSize(vm: VirtualMonitor, wPct: number, hPct?: number): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const w = Math.min(1, Math.max(0.2, wPct / 100));
  const h = hPct !== undefined ? Math.min(1, Math.max(0.2, hPct / 100)) : vm.box.h;
  vm.box = clampBox({ x: vm.box.x, y: vm.box.y, w, h });
  invalidateAllWindowRects(ss);
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`Resized ${vm.name} → ${Math.round(vm.box.w * 100)}×${Math.round(vm.box.h * 100)}%`, 1.2);
}

export function setVirtualMonitorPosition(vm: VirtualMonitor, xPct: number, yPct: number): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const x = Math.min(0.8, Math.max(0, xPct / 100));
  const y = Math.min(0.8, Math.max(0, yPct / 100));
  vm.box = clampBox({ x, y, w: vm.box.w, h: vm.box.h });
  invalidateAllWindowRects(ss);
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`Moved ${vm.name} → (${Math.round(vm.box.x * 100)}%, ${Math.round(vm.box.y * 100)}%)`, 1.2);
}

export function snapFocusedVirtualMonitorBox(dir: CardinalDirection): boolean {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return false;
  const vm = getFocusedVirtualMonitor(ss);
  if (!vm) return false;

  const b = { ...vm.box };
  if (dir === 'left') b.x = 0;
  else if (dir === 'right') b.x = Math.max(0, 1 - b.w);
  else if (dir === 'up') b.y = 0;
  else b.y = Math.max(0, 1 - b.h);

  vm.box = clampBox(b);
  invalidateAllWindowRects(ss);
  applyLayout(scr, { forceResize: true, focusActive: false });
  return true;
}

export function resizeFocusedVirtualMonitorBox(dir: CardinalDirection, step = 0.05): boolean {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return false;
  const vm = getFocusedVirtualMonitor(ss);
  if (!vm) return false;

  const b = { ...vm.box };
  if (dir === 'right') b.w = Math.min(1 - b.x, b.w + step);
  else if (dir === 'left') b.w = Math.max(0.2, b.w - step);
  else if (dir === 'down') b.h = Math.min(1 - b.y, b.h + step);
  else b.h = Math.max(0.2, b.h - step);

  vm.box = clampBox(b);
  invalidateAllWindowRects(ss);
  applyLayout(scr, { forceResize: true, focusActive: false });
  return true;
}

/**
 * Cycles focus across [Physical Monitor, ...visible Virtual Monitors] on the current screen.
 * Returns true if cycled within Virtual Monitors, or false if there are no visible VMs
 * (allowing caller to fall back to physical multi-display cycling).
 */
export function cycleVirtualMonitorsOnScreen(delta: number): boolean {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return false;

  const visibleVms = ss.virtualMonitors.filter((v) => v.visible);
  if (visibleVms.length === 0) return false;

  // Ring: [null (physical), vm1.id, vm2.id, ...]
  const ring: (string | null)[] = [null, ...visibleVms.map((v) => v.id)];
  const focusedVm = getFocusedVirtualMonitor(ss);
  const curId = focusedVm ? focusedVm.id : null;
  const curIdx = ring.indexOf(curId);
  const nextIdx = (curIdx + (delta >= 0 ? 1 : -1) + ring.length) % ring.length;
  const nextId = ring[nextIdx];

  if (nextId === null) {
    focusPhysicalMonitor(scr);
    notifyToast(`Monitor: Physical (${ss.workspaces[ss.activeWsIndex].name})`, 1.0);
  } else {
    const nextVm = visibleVms.find((v) => v.id === nextId);
    if (nextVm) {
      focusVirtualMonitor(nextVm, scr);
      notifyToast(`Monitor: ${nextVm.name} (${ss.workspaces[nextVm.wsIndex].name})`, 1.0);
    }
  }
  return true;
}

function findNeighborMonitorLeaf(
  root: LayoutNode,
  currentId: string,
  dir: CardinalDirection
): FrameNode | null {
  const unitBounds: Rectangle = { x: 0, y: 0, width: 1000, height: 1000 };
  const rects = computeFrameRects(root, unitBounds, 0);
  const curRect = rects[currentId];
  if (!curRect) return null;

  const curCx = curRect.x + curRect.width / 2;
  const curCy = curRect.y + curRect.height / 2;
  const leaves = getLeafFrames(root);

  let best: FrameNode | null = null;
  let bestScore = Infinity;

  for (const leaf of leaves) {
    if (leaf.id === currentId) continue;
    const r = rects[leaf.id];
    if (!r) continue;

    const rCx = r.x + r.width / 2;
    const rCy = r.y + r.height / 2;
    let primaryDist = -1;
    let overlap = 0;

    if (dir === 'left' && rCx < curCx - 1) {
      primaryDist = Math.max(0, curRect.x - (r.x + r.width));
      overlap = Math.min(curRect.y + curRect.height, r.y + r.height) - Math.max(curRect.y, r.y);
    } else if (dir === 'right' && rCx > curCx + 1) {
      primaryDist = Math.max(0, r.x - (curRect.x + curRect.width));
      overlap = Math.min(curRect.y + curRect.height, r.y + r.height) - Math.max(curRect.y, r.y);
    } else if (dir === 'up' && rCy < curCy - 1) {
      primaryDist = Math.max(0, curRect.y - (r.y + r.height));
      overlap = Math.min(curRect.x + curRect.width, r.x + r.width) - Math.max(curRect.x, r.x);
    } else if (dir === 'down' && rCy > curCy + 1) {
      primaryDist = Math.max(0, r.y - (curRect.y + curRect.height));
      overlap = Math.min(curRect.x + curRect.width, r.x + r.width) - Math.max(curRect.x, r.x);
    }

    if (primaryDist < 0) continue;
    const perpPenalty = overlap > 0 ? 0 : 10000;
    const centerDist = Math.hypot(rCx - curCx, rCy - curCy);
    const score = perpPenalty + primaryDist * 10 + centerDist;
    if (score < bestScore) {
      bestScore = score;
      best = leaf;
    }
  }

  return best;
}

export function monitorTreeFocusDirection(dir: CardinalDirection): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const root = ensureMonitorTree(ss);
  const curId = getActiveMonitorNodeId(ss);
  const neighbor = findNeighborMonitorLeaf(root, curId, dir);
  if (!neighbor) return;

  if (neighbor.id === PHYSICAL_MONITOR_NODE_ID) {
    focusPhysicalMonitor(scr);
    notifyToast(`Monitor: Physical (${ss.workspaces[ss.activeWsIndex].name})`, 1.0);
  } else {
    const vm = ss.virtualMonitors.find((v) => v.id === neighbor.id);
    if (vm) {
      focusVirtualMonitor(vm, scr);
      notifyToast(`Monitor: ${vm.name} (${ss.workspaces[vm.wsIndex].name})`, 1.0);
    }
  }
}

export function monitorTreeSwapDirection(dir: CardinalDirection): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const root = ensureMonitorTree(ss);
  const curId = getActiveMonitorNodeId(ss);
  const curLeaf = findFrameById(root, curId);
  const neighbor = findNeighborMonitorLeaf(root, curId, dir);
  if (!curLeaf || !neighbor) return;

  const tmpId = curLeaf.id;
  curLeaf.id = neighbor.id;
  neighbor.id = tmpId;

  syncMonitorBoxesFromTree(ss);
  invalidateAllWindowRects(ss);
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
}

export function monitorTreeSplit(dir: SplitDirection): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const freeWs = findFirstFreeWorkspaceIndex(ss);
  if (freeWs === null) {
    notifyToast('All workspaces are already visible (create WS 11+ via META+F9 → cr)', 1.7);
    return;
  }

  const root = ensureMonitorTree(ss);
  const curId = getActiveMonitorNodeId(ss);
  const targetLeaf = findFrameById(root, curId) || getLeafFrames(root)[0];
  if (!targetLeaf) return;

  const num = ss.virtualMonitors.length + 1;
  const vm: VirtualMonitor = {
    id: nextNodeId('VM'),
    name: `VM${num}`,
    wsIndex: freeWs,
    visible: true,
    box: nextDefaultVmBox(ss.virtualMonitors.length),
  };
  ss.virtualMonitors.push(vm);

  const newSplit: SplitNode = {
    id: nextNodeId('MS'),
    type: 'split',
    dir,
    ratio: 0.5,
    first: targetLeaf,
    second: createMonitorLeaf(vm.id),
  };
  ss.monitorTree = replaceNodeInTree(root, targetLeaf.id, newSplit);
  ss.activeVirtualMonitorId = vm.id;
  ss.lastVirtualMonitorId = vm.id;
  ss.scratchpad.focused = false;

  syncMonitorBoxesFromTree(ss);
  invalidateAllWindowRects(ss);
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`Split monitor → ${vm.name} (${ss.workspaces[vm.wsIndex].name})`, 1.2);
}

export function monitorTreeResize(dir: CardinalDirection): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const root = ensureMonitorTree(ss);
  const curId = getActiveMonitorNodeId(ss);
  const axis: SplitDirection = dir === 'left' || dir === 'right' ? 'v' : 'h';
  const delta = dir === 'left' || dir === 'up' ? -CONFIG.RESIZE_STEP : CONFIG.RESIZE_STEP;

  const match = findNearestAncestorSplit(root, curId, axis);
  if (!match) return;

  match.split.ratio = Math.min(0.85, Math.max(0.15, (match.split.ratio || 0.5) + delta));
  syncMonitorBoxesFromTree(ss);
  invalidateAllWindowRects(ss);
  applyLayout(scr, { forceResize: true, focusActive: false });
}

export function monitorTreeResetSplitRatio(): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss || !ss.monitorTree) return;

  const curId = getActiveMonitorNodeId(ss);
  const match = findNearestAncestorSplit(ss.monitorTree, curId, null);
  if (!match) return;

  match.split.ratio = 0.5;
  syncMonitorBoxesFromTree(ss);
  invalidateAllWindowRects(ss);
  applyLayout(scr, { forceResize: true, focusActive: false });
}

export function monitorTreeRemoveFocused(): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const vm = getFocusedVirtualMonitor(ss);
  if (!vm) {
    notifyToast('Cannot close Physical Monitor (focus a VM tile first)', 1.4);
    return;
  }
  removeVirtualMonitor(vm, scr);
}

export function monitorTreeToggleFloatFocused(): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const vm = getFocusedVirtualMonitor(ss);
  if (!vm) {
    notifyToast('Physical Monitor cannot be floated', 1.3);
    return;
  }

  const inTree = Boolean(ss.monitorTree && findFrameById(ss.monitorTree, vm.id));
  if (inTree && ss.monitorTree) {
    ss.monitorTree = removeLeafIdFromTree(ss.monitorTree, vm.id);
    vm.box = { x: 0.14, y: 0.14, w: 0.72, h: 0.72 };
    syncMonitorBoxesFromTree(ss);
    invalidateAllWindowRects(ss);
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Floated ${vm.name} (detached from monitor tree)`, 1.2);
  } else {
    const root = ss.monitorTree || createMonitorLeaf(PHYSICAL_MONITOR_NODE_ID);
    const targetLeaf = findFrameById(root, PHYSICAL_MONITOR_NODE_ID) || getLeafFrames(root)[0];
    if (targetLeaf) {
      const newSplit: SplitNode = {
        id: nextNodeId('MS'),
        type: 'split',
        dir: 'v',
        ratio: 0.5,
        first: targetLeaf,
        second: createMonitorLeaf(vm.id),
      };
      ss.monitorTree = replaceNodeInTree(root, targetLeaf.id, newSplit);
      syncMonitorBoxesFromTree(ss);
      invalidateAllWindowRects(ss);
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast(`Tiled ${vm.name} into Monitor Tree`, 1.2);
    }
  }
}

// ============================================================================
// HUD-ONLY DRAFT MONITOR LAYOUT DESIGNER (applied only on Enter)
// ============================================================================

export interface MonitorLayoutDraft {
  root: LayoutNode;
  selectedId: string;
  removedVmIds: Set<string>;
  floatedVmIds: Set<string>;
  pinnedIds: Set<string>;
  newCounter: number;
}

function cloneLayoutNode(node: LayoutNode): LayoutNode {
  if (node.type === 'frame') {
    return {
      ...node,
      tabs: [...node.tabs],
    };
  }
  return {
    ...node,
    first: cloneLayoutNode(node.first),
    second: cloneLayoutNode(node.second),
  };
}

function equalizeSplitsInTree(node: LayoutNode): void {
  if (node.type === 'frame') return;
  node.ratio = 0.5;
  equalizeSplitsInTree(node.first);
  equalizeSplitsInTree(node.second);
}

export function isDraftNewId(id: string): boolean {
  return id.startsWith('NEW');
}

/**
 * Builds an isolated draft monitor tree for the oversized centered HUD designer.
 * Ignores overlapping/floating VMs (leaves them allowed & untouched) and mutates NO real windows.
 */
export function createMonitorDraft(ss: ScreenState): MonitorLayoutDraft {
  let root: LayoutNode;
  if (ss.monitorTree) {
    let cloned: LayoutNode | null = cloneLayoutNode(ss.monitorTree);
    const visibleVmIds = new Set(ss.virtualMonitors.filter((v) => v.visible).map((v) => v.id));
    for (const leaf of getLeafFrames(cloned)) {
      if (leaf.id !== PHYSICAL_MONITOR_NODE_ID && !visibleVmIds.has(leaf.id)) {
        cloned = removeLeafIdFromTree(cloned, leaf.id);
      }
    }
    root = cloned || createMonitorLeaf(PHYSICAL_MONITOR_NODE_ID);
  } else {
    root = createMonitorLeaf(PHYSICAL_MONITOR_NODE_ID);
  }

  const activeId = getActiveMonitorNodeId(ss);
  const selectedId = findFrameById(root, activeId) ? activeId : PHYSICAL_MONITOR_NODE_ID;
  const pinnedIds = new Set<string>(
    ss.virtualMonitors.filter((v) => v.pinned).map((v) => v.id)
  );
  return {
    root,
    selectedId,
    removedVmIds: new Set<string>(),
    floatedVmIds: new Set<string>(),
    pinnedIds,
    newCounter: 0,
  };
}

export function draftFocusDirection(draft: MonitorLayoutDraft, dir: CardinalDirection): boolean {
  const neighbor = findNeighborMonitorLeaf(draft.root, draft.selectedId, dir);
  if (!neighbor) return false;
  draft.selectedId = neighbor.id;
  return true;
}

export function draftCycleSelection(draft: MonitorLayoutDraft, delta: number): boolean {
  const leaves = getLeafFrames(draft.root);
  if (leaves.length <= 1) return false;
  const idx = leaves.findIndex((l) => l.id === draft.selectedId);
  const nextIdx = (idx + (delta >= 0 ? 1 : -1) + leaves.length) % leaves.length;
  draft.selectedId = leaves[nextIdx].id;
  return true;
}

export function draftSwapDirection(draft: MonitorLayoutDraft, dir: CardinalDirection): boolean {
  const curLeaf = findFrameById(draft.root, draft.selectedId);
  const neighbor = findNeighborMonitorLeaf(draft.root, draft.selectedId, dir);
  if (!curLeaf || !neighbor) return false;
  const tmp = curLeaf.id;
  curLeaf.id = neighbor.id;
  neighbor.id = tmp;
  return true;
}

export function draftSplit(draft: MonitorLayoutDraft, dir: SplitDirection): boolean {
  const targetLeaf = findFrameById(draft.root, draft.selectedId) || getLeafFrames(draft.root)[0];
  if (!targetLeaf) return false;
  const newId = `NEW${++draft.newCounter}`;
  const newSplit: SplitNode = {
    id: nextNodeId('MS'),
    type: 'split',
    dir,
    ratio: 0.5,
    first: targetLeaf,
    second: createMonitorLeaf(newId),
  };
  draft.root = replaceNodeInTree(draft.root, targetLeaf.id, newSplit);
  draft.selectedId = newId;
  return true;
}

export function draftExplode(draft: MonitorLayoutDraft): boolean {
  const unitBounds: Rectangle = { x: 0, y: 0, width: 1000, height: 1000 };
  const rects = computeFrameRects(draft.root, unitBounds, 0);
  const curRect = rects[draft.selectedId];
  const dir: SplitDirection = !curRect || curRect.width >= curRect.height ? 'v' : 'h';
  return draftSplit(draft, dir);
}

export function draftResize(draft: MonitorLayoutDraft, dir: CardinalDirection): boolean {
  const axis: SplitDirection = dir === 'left' || dir === 'right' ? 'v' : 'h';
  const delta = dir === 'left' || dir === 'up' ? -CONFIG.RESIZE_STEP : CONFIG.RESIZE_STEP;
  const match = findNearestAncestorSplit(draft.root, draft.selectedId, axis);
  if (!match) return false;
  match.split.ratio = Math.min(0.85, Math.max(0.15, (match.split.ratio || 0.5) + delta));
  return true;
}

export function draftResetSplit(draft: MonitorLayoutDraft): boolean {
  const match = findNearestAncestorSplit(draft.root, draft.selectedId, null);
  if (!match) return false;
  match.split.ratio = 0.5;
  return true;
}

export function draftEqualizeAll(draft: MonitorLayoutDraft): void {
  equalizeSplitsInTree(draft.root);
}

export function draftRemoveSelected(draft: MonitorLayoutDraft): string | null {
  if (draft.selectedId === PHYSICAL_MONITOR_NODE_ID) {
    return 'Cannot remove Physical Monitor';
  }
  const removedId = draft.selectedId;
  const nextRoot = removeLeafIdFromTree(draft.root, removedId);
  if (!nextRoot) return 'Cannot remove last tile';
  draft.root = nextRoot;
  if (!isDraftNewId(removedId)) {
    draft.removedVmIds.add(removedId);
    draft.floatedVmIds.delete(removedId);
  }
  const leaves = getLeafFrames(draft.root);
  draft.selectedId = leaves[0] ? leaves[0].id : PHYSICAL_MONITOR_NODE_ID;
  return null;
}

export function draftFloatSelected(draft: MonitorLayoutDraft): string | null {
  if (draft.selectedId === PHYSICAL_MONITOR_NODE_ID) {
    return 'Physical Monitor cannot be floated';
  }
  if (isDraftNewId(draft.selectedId)) {
    return 'Press Enter to create VM first, or x to remove draft slot';
  }
  const floatedId = draft.selectedId;
  const nextRoot = removeLeafIdFromTree(draft.root, floatedId);
  if (!nextRoot) return 'Cannot float last tile';
  draft.root = nextRoot;
  draft.floatedVmIds.add(floatedId);
  draft.removedVmIds.delete(floatedId);
  const leaves = getLeafFrames(draft.root);
  draft.selectedId = leaves[0] ? leaves[0].id : PHYSICAL_MONITOR_NODE_ID;
  return null;
}

export function draftTogglePinSelected(draft: MonitorLayoutDraft): string | null {
  if (draft.selectedId === PHYSICAL_MONITOR_NODE_ID) {
    return 'Physical Monitor cannot be pinned (select a VM tile)';
  }
  if (draft.pinnedIds.has(draft.selectedId)) {
    draft.pinnedIds.delete(draft.selectedId);
  } else {
    draft.pinnedIds.add(draft.selectedId);
  }
  return null;
}

export function draftResetToPhysicalOnly(draft: MonitorLayoutDraft): void {
  for (const leaf of getLeafFrames(draft.root)) {
    if (leaf.id !== PHYSICAL_MONITOR_NODE_ID && !isDraftNewId(leaf.id)) {
      draft.floatedVmIds.add(leaf.id);
    }
  }
  draft.root = createMonitorLeaf(PHYSICAL_MONITOR_NODE_ID);
  draft.selectedId = PHYSICAL_MONITOR_NODE_ID;
}

/**
 * Commits the HUD draft monitor tree to real monitors on Enter:
 * - Creates real VMs ONLY for NEW# slots remaining in the final top-level tree
 * - Removes VMs marked with x, keeps floated/overlapping VMs untouched
 * - Applies top-level monitor bounds in one clean layout pass
 */
export function commitMonitorDraft(draft: MonitorLayoutDraft, scr?: Screen): void {
  const targetScr = scr || currentScreen();
  const ss = getScreenState(targetScr);
  if (!targetScr || !ss) return;

  // 1. Remove any VMs explicitly removed in draft
  if (draft.removedVmIds.size > 0) {
    ss.virtualMonitors = ss.virtualMonitors.filter((v) => !draft.removedVmIds.has(v.id));
    if (ss.activeVirtualMonitorId && draft.removedVmIds.has(ss.activeVirtualMonitorId)) {
      ss.activeVirtualMonitorId = null;
    }
    if (ss.lastVirtualMonitorId && draft.removedVmIds.has(ss.lastVirtualMonitorId)) {
      ss.lastVirtualMonitorId = ss.virtualMonitors[0] ? ss.virtualMonitors[0].id : null;
    }
  }

  // 2. Float any VMs detached from the tree in draft (leave them overlapping)
  let floatIdx = 0;
  for (const fid of draft.floatedVmIds) {
    const vm = ss.virtualMonitors.find((v) => v.id === fid);
    if (vm) {
      vm.box = nextDefaultVmBox(floatIdx++);
    }
  }

  // 3. Realize NEW# draft slots into actual Virtual Monitors (1-to-1 unique workspaces)
  let finalRoot: LayoutNode | null = draft.root;
  let createdCount = 0;
  let skippedCount = 0;
  let resolvedSelectedId = draft.selectedId;

  const draftLeaves = getLeafFrames(finalRoot);
  for (const leaf of draftLeaves) {
    if (!isDraftNewId(leaf.id)) continue;
    const freeWs = findFirstFreeWorkspaceIndex(ss);
    if (freeWs === null) {
      finalRoot = removeLeafIdFromTree(finalRoot, leaf.id);
      skippedCount++;
      continue;
    }
    const oldDraftId = leaf.id;
    const isPinned = draft.pinnedIds.has(oldDraftId);
    const num = ss.virtualMonitors.length + 1;
    const vm: VirtualMonitor = {
      id: nextNodeId('VM'),
      name: `VM${num}`,
      wsIndex: freeWs,
      visible: true,
      box: nextDefaultVmBox(ss.virtualMonitors.length),
      pinned: isPinned,
    };
    if (isPinned) {
      draft.pinnedIds.delete(oldDraftId);
      draft.pinnedIds.add(vm.id);
    }
    ss.virtualMonitors.push(vm);
    if (resolvedSelectedId === oldDraftId) {
      resolvedSelectedId = vm.id;
    }
    leaf.id = vm.id;
    createdCount++;
  }

  // Persist pin state for all existing VMs that were in the draft
  for (const vm of ss.virtualMonitors) {
    if (findFrameById(finalRoot, vm.id)) {
      vm.pinned = draft.pinnedIds.has(vm.id);
    }
  }

  // 4. Commit top-level monitorTree and compute final non-overlapping bounds
  if (!finalRoot || (finalRoot.type === 'frame' && finalRoot.id === PHYSICAL_MONITOR_NODE_ID)) {
    ss.monitorTree = null;
    ss.physicalBox = null;
  } else {
    ss.monitorTree = finalRoot;
    syncMonitorBoxesFromTree(ss);
  }

  // 5. Focus the selected monitor from the draft
  if (resolvedSelectedId === PHYSICAL_MONITOR_NODE_ID) {
    ss.activeVirtualMonitorId = null;
  } else {
    const selVm = ss.virtualMonitors.find((v) => v.id === resolvedSelectedId && v.visible);
    if (selVm) {
      ss.activeVirtualMonitorId = selVm.id;
      ss.lastVirtualMonitorId = selVm.id;
    } else {
      ss.activeVirtualMonitorId = null;
    }
  }
  ss.scratchpad.focused = false;

  invalidateAllWindowRects(ss);
  applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });

  const parts: string[] = ['Applied monitor layout'];
  if (createdCount > 0) parts.push(`+${createdCount} VM`);
  if (draft.removedVmIds.size > 0) parts.push(`-${draft.removedVmIds.size} VM`);
  if (skippedCount > 0) parts.push(`${skippedCount} skipped (no free WS)`);
  notifyToast(parts.join(' │ '), 1.6);
}
