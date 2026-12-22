import { getActiveContextWindow } from './actions';
import { notifyToast } from './hud';
import { applyLayout } from './layout';
import { attachWindowToFrame, getWindowShortName, registerWindow } from './windows';
import {
  STATE,
  currentScreen,
  getFocusedVirtualMonitor,
  getScreenState,
  getVisibleWorkspaceIndices,
  isVirtualMonitorActiveForCurrentWs,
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
  MonitorPadding,
  ScratchpadBox,
  ScreenState,
  SplitDirection,
  SplitNode,
  VirtualMonitor,
  VmKeybind,
  VmKeybindAction,
} from './types/wm';
import { CONFIG } from './config';
import { saveUserPrefs } from './userPrefs';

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

  // Only prune permanently deleted VMs from monitorTree; keep hidden/tag-bound VMs in place
  // so toggling/showing them restores their exact docked MLD slot (getEffectiveMonitorBoxes
  // dynamically expands Physical while any docked VM is hidden).
  const existingVmIds = new Set(ss.virtualMonitors.map((v) => v.id));
  let tree: LayoutNode | null = ss.monitorTree;
  for (const leaf of getLeafFrames(tree)) {
    if (leaf.id !== PHYSICAL_MONITOR_NODE_ID && !existingVmIds.has(leaf.id)) {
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
  return ss.virtualMonitors.find((v) => isVirtualMonitorActiveForCurrentWs(v, ss) && v.wsIndex === wsIndex) || null;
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
  if (ss.virtualMonitors.length === 0) {
    ss.physicalBox = null;
    ss.monitorTree = null;
    ss.activeVirtualMonitorId = null;
    return;
  }
  const hasVisible = ss.virtualMonitors.some((v) => v.visible);
  if (!hasVisible) {
    ss.activeVirtualMonitorId = null;
  }
  if (ss.monitorTree) {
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
  syncVirtualMonitorKeybindings();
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
    const otherVisible = ss.virtualMonitors.find(
      (v) => isVirtualMonitorActiveForCurrentWs(v, ss) && v.id !== vm.id
    );
    ss.activeVirtualMonitorId = otherVisible ? otherVisible.id : null;
  }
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
  syncVirtualMonitorKeybindings();
  cleanupPhysicalBoxIfNoVisibleVMs(ss);
  invalidateAllWindowRects(ss);
  syncVirtualMonitorKeybindings();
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
export function togglePinVirtualMonitor(
  vm: VirtualMonitor,
  forceState?: boolean,
  scr?: Screen
): void {
  const targetScr = scr || currentScreen();
  const ss = getScreenState(targetScr);
  if (!targetScr || !ss) return;
  vm.pinned = forceState !== undefined ? forceState : !vm.pinned;
  applyLayout(targetScr, { forceResize: false, raiseActive: false, focusActive: false });
  const wsName = ss.workspaces[vm.wsIndex]?.name || `WS ${vm.wsIndex + 1}`;
  notifyToast(vm.pinned ? `📌 Pinned ${vm.name} (${wsName})` : `Unpinned ${vm.name}`, 1.2);
}

export function bindVirtualMonitorToWorkspace(
  vm: VirtualMonitor,
  boundWsIndex: number | null,
  scr?: Screen
): void {
  const targetScr = scr || currentScreen();
  const ss = getScreenState(targetScr);
  if (!targetScr || !ss) return;

  if (boundWsIndex !== null) {
    if (boundWsIndex < 0 || boundWsIndex >= ss.workspaces.length) {
      notifyToast(`Workspace ${boundWsIndex + 1} does not exist`, 1.4);
      return;
    }
    if (boundWsIndex === vm.wsIndex) {
      notifyToast(`Cannot bind ${vm.name} to its own displayed workspace (${ss.workspaces[vm.wsIndex]?.name || `WS ${vm.wsIndex + 1}`})`, 1.6);
      return;
    }
    vm.boundWsIndex = boundWsIndex;
    if (ss.activeVirtualMonitorId === vm.id && ss.activeWsIndex !== boundWsIndex) {
      ss.activeVirtualMonitorId = null;
    }
    invalidateAllWindowRects(ss);
    applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    const hostName = ss.workspaces[boundWsIndex]?.name || `WS ${boundWsIndex + 1}`;
    notifyToast(`Bound ${vm.name} → ${hostName}`, 1.3);
  } else {
    vm.boundWsIndex = null;
    invalidateAllWindowRects(ss);
    applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Unbound ${vm.name} (now Global)`, 1.2);
  }
}

export function cycleVirtualMonitorsOnScreen(delta: number): boolean {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return false;

  const visibleVms = ss.virtualMonitors.filter((v) => isVirtualMonitorActiveForCurrentWs(v, ss));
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

// ============================================================================
// HUD-ONLY DRAFT MONITOR LAYOUT DESIGNER (applied only on Enter)
// ============================================================================

export interface MonitorLayoutDraft {
  root: LayoutNode;
  selectedId: string;
  removedVmIds: Set<string>;
  floatedVmIds: Set<string>;
  pinnedIds: Set<string>;
  boundWsById: Record<string, number | null>;
  pads: Record<string, MonitorPadding>;
  gap: number;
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
    const existingVmIds = new Set(ss.virtualMonitors.map((v) => v.id));
    for (const leaf of getLeafFrames(cloned)) {
      if (leaf.id !== PHYSICAL_MONITOR_NODE_ID && !existingVmIds.has(leaf.id)) {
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
  const boundWsById: Record<string, number | null> = {};
  for (const vm of ss.virtualMonitors) {
    boundWsById[vm.id] = vm.boundWsIndex !== undefined && vm.boundWsIndex !== null ? vm.boundWsIndex : null;
  }
  const pads: Record<string, MonitorPadding> = {
    [PHYSICAL_MONITOR_NODE_ID]: {
      top: ss.physicalPad?.top || 0,
      right: ss.physicalPad?.right || 0,
      bottom: ss.physicalPad?.bottom || 0,
      left: ss.physicalPad?.left || 0,
      ...(ss.physicalPad?.barTop ? { barTop: ss.physicalPad.barTop } : {}),
      ...(ss.physicalPad?.barBottom ? { barBottom: ss.physicalPad.barBottom } : {}),
      ...(ss.physicalPad?.headerTop ? { headerTop: ss.physicalPad.headerTop } : {}),
      ...(ss.physicalPad?.headerBottom ? { headerBottom: ss.physicalPad.headerBottom } : {}),
    },
  };
  for (const vm of ss.virtualMonitors) {
    pads[vm.id] = {
      top: vm.pad?.top || 0,
      right: vm.pad?.right || 0,
      bottom: vm.pad?.bottom || 0,
      left: vm.pad?.left || 0,
    };
  }
  return {
    root,
    selectedId,
    removedVmIds: new Set<string>(),
    floatedVmIds: new Set<string>(),
    pinnedIds,
    boundWsById,
    pads,
    gap: CONFIG.GAP,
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
    return 'Press Enter to create VM first, or r to remove draft slot';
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

export function draftToggleBindTagSelected(
  draft: MonitorLayoutDraft,
  hostWsIndex: number,
  ss: ScreenState
): string | null {
  if (draft.selectedId === PHYSICAL_MONITOR_NODE_ID) {
    return 'Physical Monitor cannot be bound to a workspace (select a VM tile)';
  }
  const cur = draft.boundWsById[draft.selectedId];
  if (cur !== undefined && cur !== null) {
    draft.boundWsById[draft.selectedId] = null;
    return null;
  }
  if (!isDraftNewId(draft.selectedId)) {
    const vm = ss.virtualMonitors.find((v) => v.id === draft.selectedId);
    if (vm && vm.wsIndex === hostWsIndex) {
      return 'Cannot bind VM to its own displayed workspace';
    }
  }
  draft.boundWsById[draft.selectedId] = hostWsIndex;
  return null;
}

export function draftAdjustGap(draft: MonitorLayoutDraft, delta: number): void {
  draft.gap = Math.min(40, Math.max(0, draft.gap + delta));
}

export function draftAdjustPad(
  draft: MonitorLayoutDraft,
  side: 'top' | 'right' | 'bottom' | 'left',
  delta: number
): void {
  const cur = draft.pads[draft.selectedId] || { top: 0, right: 0, bottom: 0, left: 0 };
  cur[side] = Math.min(400, Math.max(0, (cur[side] || 0) + delta));
  draft.pads[draft.selectedId] = cur;
}

const GAP_PRESETS = [0, 6, 12, 24];

export function draftCycleGapPreset(draft: MonitorLayoutDraft): void {
  const nextVal = GAP_PRESETS.find((g) => g > draft.gap) ?? GAP_PRESETS[0];
  draft.gap = nextVal;
}

const PAD_PRESETS: MonitorPadding[] = [
  { top: 40, right: 0, bottom: 0, left: 0 },
  { top: 52, right: 12, bottom: 12, left: 12 },
  { top: 64, right: 24, bottom: 24, left: 24 },
  { top: 80, right: 40, bottom: 40, left: 40 },
];

export function draftCyclePadPreset(draft: MonitorLayoutDraft): void {
  const cur = draft.pads[draft.selectedId] || { top: 0, right: 0, bottom: 0, left: 0 };
  const idx = PAD_PRESETS.findIndex(
    (p) => p.top === cur.top && p.right === cur.right && p.bottom === cur.bottom && p.left === cur.left
  );
  const next = PAD_PRESETS[(idx + 1) % PAD_PRESETS.length];
  draft.pads[draft.selectedId] = { ...next };
}

export function draftClearPad(draft: MonitorLayoutDraft): void {
  draft.pads[draft.selectedId] = { top: 0, right: 0, bottom: 0, left: 0 };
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
    const rawBoundWs = draft.boundWsById[oldDraftId];
    const boundWs =
      rawBoundWs !== undefined && rawBoundWs !== null && rawBoundWs !== freeWs ? rawBoundWs : null;
    const draftPad = draft.pads[oldDraftId];
    const num = ss.virtualMonitors.length + 1;
    const vm: VirtualMonitor = {
      id: nextNodeId('VM'),
      name: `VM${num}`,
      wsIndex: freeWs,
      visible: true,
      box: nextDefaultVmBox(ss.virtualMonitors.length),
      pinned: isPinned,
      boundWsIndex: boundWs,
      pad: draftPad ? { ...draftPad } : { top: 0, right: 0, bottom: 0, left: 0 },
    };
    if (isPinned) {
      draft.pinnedIds.delete(oldDraftId);
      draft.pinnedIds.add(vm.id);
    }
    if (boundWs !== null) {
      draft.boundWsById[vm.id] = boundWs;
      delete draft.boundWsById[oldDraftId];
    }
    if (draftPad) {
      draft.pads[vm.id] = { ...draftPad };
      delete draft.pads[oldDraftId];
    }
    ss.virtualMonitors.push(vm);
    if (resolvedSelectedId === oldDraftId) {
      resolvedSelectedId = vm.id;
    }
    leaf.id = vm.id;
    createdCount++;
  }

  // Persist gap, physicalPad, pin state, and per-VM padding
  if (CONFIG.GAP !== draft.gap) {
    CONFIG.GAP = draft.gap;
    saveUserPrefs();
  }
  const physPad = draft.pads[PHYSICAL_MONITOR_NODE_ID];
  if (physPad) {
    ss.physicalPad = { ...physPad };
    STATE.savedPhysicalPads[ss.screenId] = { ...physPad };
    saveUserPrefs();
  }
  for (const vm of ss.virtualMonitors) {
    if (findFrameById(finalRoot, vm.id)) {
      vm.pinned = draft.pinnedIds.has(vm.id);
      const bws = draft.boundWsById[vm.id];
      vm.boundWsIndex = bws !== undefined && bws !== null && bws !== vm.wsIndex ? bws : null;
    }
    if (draft.pads[vm.id]) {
      vm.pad = { ...draft.pads[vm.id] };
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
  syncVirtualMonitorKeybindings();
  applyLayout(targetScr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });

  const parts: string[] = ['Applied monitor layout'];
  if (createdCount > 0) parts.push(`+${createdCount} VM`);
  if (draft.removedVmIds.size > 0) parts.push(`-${draft.removedVmIds.size} VM`);
  if (skippedCount > 0) parts.push(`${skippedCount} skipped (no free WS)`);
  notifyToast(parts.join(' │ '), 1.6);
}

// ============================================================================
// PER-VM VIM-STYLE KEYBINDINGS (show / hide / toggle)
// ============================================================================

const registeredVmHotkeys: number[] = [];

const VIM_MOD_ALIASES: Record<string, ModifierKey> = {
  c: 'ctrl',
  ctrl: 'ctrl',
  control: 'ctrl',
  a: 'alt',
  alt: 'alt',
  opt: 'alt',
  option: 'alt',
  s: 'shift',
  shift: 'shift',
  m: 'cmd',
  cmd: 'cmd',
  command: 'cmd',
  super: 'cmd',
};

const MOD_ORDER: ModifierKey[] = ['ctrl', 'alt', 'shift', 'cmd'];
const MOD_TO_VIM_SHORT: Partial<Record<ModifierKey, string>> = {
  ctrl: 'c',
  alt: 'a',
  shift: 's',
  cmd: 'm',
};

export function canonicalKeySpec(key: string, mods: ModifierKey[]): string {
  const normSet = new Set<ModifierKey>();
  for (const m of mods) {
    if (m === 'control') normSet.add('ctrl');
    else if (m === 'option') normSet.add('alt');
    else if (m === 'command') normSet.add('cmd');
    else normSet.add(m);
  }
  const ordered = MOD_ORDER.filter((m) => normSet.has(m));
  return [...ordered.map((m) => MOD_TO_VIM_SHORT[m]), key.toLowerCase()].join('-');
}

const VIM_KEY_ALIASES: Record<string, string> = {
  cr: 'return',
  enter: 'return',
  ret: 'return',
  return: 'return',
  esc: 'escape',
  escape: 'escape',
  bs: 'delete',
  backspace: 'delete',
  del: 'forwardDelete',
  spc: 'space',
  space: 'space',
  tab: 'tab',
  left: 'left',
  right: 'right',
  up: 'up',
  down: 'down',
  home: 'home',
  end: 'end',
  pageup: 'pageUp',
  pgup: 'pageUp',
  pagedown: 'pageDown',
  pgdn: 'pageDown',
  help: 'help',
  insert: 'help',
  grave: '`',
  backtick: '`',
  minus: '-',
  dash: '-',
  equal: '=',
  plus: '=',
  comma: ',',
  period: '.',
  dot: '.',
  slash: '/',
  backslash: '\\',
};

/**
 * Parses a vim-style or WM-style key spec (with or without modifiers) such as:
 *   "c-s-f8"    -> { mods: ['ctrl', 'shift'], key: 'f8', spec: 'c-s-f8' }
 *   "altmeta-s" -> { mods: CONFIG.ALTMOD, key: 's', spec: 'a-s-s' }
 *   "meta-s"    -> { mods: CONFIG.MOD, key: 's', spec: 'a-s' }
 *   "a-space"   -> { mods: ['alt'], key: 'space', spec: 'a-space' }
 *   "m-m"       -> { mods: ['cmd'], key: 'm', spec: 'm-m' }
 *   "f13" / "home" / "§" -> modifier-less key
 */
export function parseVimKeySpec(
  rawSpec: string
): { key: string; mods: ModifierKey[]; spec: string } | null {
  const cleaned = (rawSpec || '').trim().replace(/^<|>$/g, '').toLowerCase();
  if (!cleaned) return null;

  // Handle trailing "-" as the literal minus key (e.g. "c--") or standalone "-"
  let tokens: string[];
  if (cleaned === '-') {
    tokens = ['-'];
  } else if (cleaned.endsWith('--')) {
    tokens = cleaned.slice(0, -2).split(/[-+]+/).filter(Boolean);
    tokens.push('-');
  } else {
    tokens = cleaned.split(/[-+]+/).filter(Boolean);
  }
  if (tokens.length === 0) return null;

  const rawKey = tokens[tokens.length - 1];
  const modTokens = tokens.slice(0, -1);

  const modSet = new Set<ModifierKey>();
  for (const mt of modTokens) {
    if (mt === 'meta' || mt === 'mod') {
      for (const m of CONFIG.MOD) modSet.add(m);
      continue;
    }
    if (mt === 'altmeta' || mt === 'altmod') {
      for (const m of CONFIG.ALTMOD) modSet.add(m);
      continue;
    }
    const mapped = VIM_MOD_ALIASES[mt];
    if (!mapped) return null;
    modSet.add(mapped);
  }

  const key = VIM_KEY_ALIASES[rawKey] || rawKey;
  const isFunctionKey = /^f([1-9]|1[0-9])$/.test(key);
  const isKeypadKey = /^keypad([0-9]|enter|clear|equals|divide|multiply|minus|plus|decimal)$/.test(rawKey);
  const isSingleChar = key.length === 1;
  const isNamedKey = Object.values(VIM_KEY_ALIASES).includes(key);
  if (!isFunctionKey && !isKeypadKey && !isSingleChar && !isNamedKey) {
    return null;
  }

  const finalKey = isKeypadKey
    ? 'keypad' + rawKey.slice(6).replace(/^[a-z]/, (ch) => ch.toUpperCase())
    : key;
  const mods = MOD_ORDER.filter((m) => modSet.has(m));
  const spec = canonicalKeySpec(finalKey, mods);
  return { key: finalKey, mods, spec };
}

export function formatVmKeybindsSummary(vm: VirtualMonitor): string {
  if (!vm.keybinds || vm.keybinds.length === 0) return '';
  return vm.keybinds.map((kb) => `${kb.action}:${kb.spec}`).join(', ');
}

function executeVirtualMonitorKeybind(
  screenId: string,
  vmId: string,
  action: VmKeybindAction
): void {
  if (STATE.wmPaused || STATE.hotkeysPassthrough || STATE.promptModal || STATE.helpSearchModal) return;
  const scr = Screen.all().find((s) => s.identifier() === screenId) || currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const vm = ss.virtualMonitors.find((v) => v.id === vmId);
  if (!vm) return;

  const isActiveHere = isVirtualMonitorActiveForCurrentWs(vm, ss);

  if (action === 'hide') {
    if (isActiveHere) {
      hideVirtualMonitor(vm, scr);
    }
    return;
  }

  if (action === 'show') {
    if (vm.boundWsIndex !== undefined && vm.boundWsIndex !== null && vm.boundWsIndex !== ss.activeWsIndex) {
      ss.prevWsIndex = ss.activeWsIndex;
      ss.activeWsIndex = vm.boundWsIndex;
    }
    focusVirtualMonitor(vm, scr);
    return;
  }

  // Default: 'toggle'
  if (isActiveHere) {
    hideVirtualMonitor(vm, scr);
  } else {
    if (vm.boundWsIndex !== undefined && vm.boundWsIndex !== null && vm.boundWsIndex !== ss.activeWsIndex) {
      ss.prevWsIndex = ss.activeWsIndex;
      ss.activeWsIndex = vm.boundWsIndex;
    }
    focusVirtualMonitor(vm, scr);
  }
}

export function syncVirtualMonitorKeybindings(restoreDefaultKeys = true): void {
  const hadPrevVmKeys = registeredVmHotkeys.length > 0;
  while (registeredVmHotkeys.length > 0) {
    const kh = registeredVmHotkeys.pop();
    if (kh) {
      try {
        Key.off(kh);
      } catch (e) {}
    }
  }

  if (STATE.wmPaused || STATE.hotkeysPassthrough || STATE.promptModal || STATE.helpSearchModal) return;

  // Re-register default managed hotkeys in Carbon so any default shortcut previously
  // shadowed by a removed/changed VM keybind is immediately restored.
  if (restoreDefaultKeys && hadPrevVmKeys) {
    for (const kh of STATE.managedKeys) {
      try {
        kh.disable();
        kh.enable();
      } catch (e) {}
    }
  }

  for (const sid of Object.keys(STATE.screens)) {
    const ss = STATE.screens[sid];
    if (!ss) continue;
    for (const vm of ss.virtualMonitors) {
      if (!vm.keybinds || vm.keybinds.length === 0) continue;
      for (const kb of vm.keybinds) {
        try {
          const kh = Key.on(kb.key, kb.mods, () => {
            if (STATE.wmPaused || STATE.hotkeysPassthrough || STATE.promptModal || STATE.helpSearchModal) return;
            executeVirtualMonitorKeybind(sid, vm.id, kb.action);
          });
          if (kh) registeredVmHotkeys.push(kh);
        } catch (e) {}
      }
    }
  }
}

export function setVirtualMonitorKeybind(
  vm: VirtualMonitor,
  action: VmKeybindAction,
  rawSpec: string,
  scr?: Screen
): boolean {
  const parsed = parseVimKeySpec(rawSpec);
  if (!parsed) {
    notifyToast(`Invalid key spec "${rawSpec}" (e.g. c-s-f8, a-a, m-m)`, 1.8);
    return false;
  }

  const targetScr = scr || currentScreen();
  const ss = getScreenState(targetScr);
  if (!targetScr || !ss) return false;

  // Deduplicate: remove any existing VM keybind with the same spec across VMs on this screen
  for (const other of ss.virtualMonitors) {
    if (!other.keybinds) continue;
    other.keybinds = other.keybinds.filter((kb) => kb.spec !== parsed.spec);
  }

  if (!vm.keybinds) vm.keybinds = [];
  const entry: VmKeybind = {
    action,
    key: parsed.key,
    mods: parsed.mods,
    spec: parsed.spec,
  };
  vm.keybinds.push(entry);

  syncVirtualMonitorKeybindings();
  applyLayout(targetScr, { forceResize: false, raiseActive: false, focusActive: false });
  notifyToast(`Bound ${parsed.spec} → ${action} ${vm.name}`, 1.4);
  return true;
}

export function clearVirtualMonitorKeybinds(
  vm: VirtualMonitor,
  rawSpec?: string,
  scr?: Screen
): boolean {
  const targetScr = scr || currentScreen();
  if (!targetScr) return false;

  if (!vm.keybinds || vm.keybinds.length === 0) {
    notifyToast(`${vm.name} has no keybinds`, 1.2);
    return false;
  }

  if (rawSpec) {
    const parsed = parseVimKeySpec(rawSpec);
    const targetSpec = parsed ? parsed.spec : rawSpec.trim().toLowerCase();
    const before = vm.keybinds.length;
    vm.keybinds = vm.keybinds.filter((kb) => kb.spec !== targetSpec);
    if (vm.keybinds.length === before) {
      notifyToast(`No keybind "${targetSpec}" on ${vm.name}`, 1.3);
      return false;
    }
    syncVirtualMonitorKeybindings();
    applyLayout(targetScr, { forceResize: false, raiseActive: false, focusActive: false });
    notifyToast(`Removed keybind ${targetSpec} from ${vm.name}`, 1.3);
    return true;
  }

  const count = vm.keybinds.length;
  vm.keybinds = [];
  syncVirtualMonitorKeybindings();
  applyLayout(targetScr, { forceResize: false, raiseActive: false, focusActive: false });
  notifyToast(`Cleared ${count} keybind${count === 1 ? '' : 's'} on ${vm.name}`, 1.3);
  return true;
}

/**
 * One-key Virtual Dual-Head toggle (`toggledualhead.sh`):
 * Splits the active screen 50% | 50% into Physical (left) and a docked `DualHead` VM (right),
 * and toggles back to 100% Physical on the second press.
 */
export function toggleVirtualDualHead(): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const existing = ss.virtualMonitors.find((v) => v.name === 'DualHead');
  if (existing && existing.visible) {
    removeVirtualMonitor(existing, scr);
    notifyToast('Dual-Head OFF (100% Physical)', 1.2);
    return;
  }

  const vm = existing || createVirtualMonitor(undefined, 'DualHead');
  if (!vm) return;
  vm.visible = true;

  // Dock Physical (50% left) | DualHead (50% right) in ss.monitorTree
  ss.monitorTree = {
    id: nextNodeId('MS'),
    type: 'split',
    dir: 'v',
    ratio: 0.5,
    first: createMonitorLeaf(PHYSICAL_MONITOR_NODE_ID),
    second: createMonitorLeaf(vm.id),
  };
  syncMonitorBoxesFromTree(ss);
  ss.activeVirtualMonitorId = vm.id;
  ss.lastVirtualMonitorId = vm.id;
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  const wsName = ss.workspaces[vm.wsIndex]?.name || `WS ${vm.wsIndex + 1}`;
  notifyToast(`Dual-Head ON (50/50 | ${wsName})`, 1.3);
}

/**
 * Sticky Global Floating Layer (`floatmon.sh` / `toggle_single_float.sh`):
 * Toggles a full-screen overlapping pinned floating VM (`FloatMon`) whose workspace is
 * in `☁ FLOAT-WS` mode, keeping its floating windows visible across all workspace switches.
 */
export function toggleFloatMon(): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const existing = ss.virtualMonitors.find((v) => v.name === 'FloatMon');
  if (existing) {
    if (existing.visible) {
      hideVirtualMonitor(existing, scr);
      notifyToast('FloatMon hidden', 1.1);
    } else {
      existing.visible = true;
      focusVirtualMonitor(existing, scr);
      notifyToast(`FloatMon shown (${ss.workspaces[existing.wsIndex]?.name || 'WS'})`, 1.1);
    }
    return;
  }

  const vm = createVirtualMonitor(undefined, 'FloatMon');
  if (!vm) return;
  vm.box = { x: 0, y: 0, w: 1, h: 1 };
  vm.pinned = true;
  vm.visible = true;
  const ws = ss.workspaces[vm.wsIndex];
  if (ws) ws.floating = true;
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`FloatMon ON (sticky floating layer on ${ws ? ws.name : 'WS'})`, 1.4);
}

/**
 * herbstluftwm `shift_to_monitor <next|prev|0..N>`:
 * Moves the focused window directly to another visible Virtual Monitor (or Physical monitor)
 * on the current screen, or across physical displays if no VMs exist.
 */
export function shiftWindowToMonitor(target: 'next' | 'prev' | number): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const win = getActiveContextWindow();
  if (!win) return;
  const h = registerWindow(win);
  if (!h) return;

  const visibleVms = ss.virtualMonitors.filter((v) => isVirtualMonitorActiveForCurrentWs(v, ss));
  type MonTarget = {
    label: string;
    screen: Screen;
    screenState: ScreenState;
    wsIndex: number;
    vmId: string | null;
  };
  const monitors: MonTarget[] = [
    {
      label: `Physical (${ss.workspaces[ss.activeWsIndex]?.name || 'WS'})`,
      screen: scr,
      screenState: ss,
      wsIndex: ss.activeWsIndex,
      vmId: null,
    },
    ...visibleVms.map((vm) => ({
      label: `${vm.name} (${ss.workspaces[vm.wsIndex]?.name || 'WS'})`,
      screen: scr,
      screenState: ss,
      wsIndex: vm.wsIndex,
      vmId: vm.id,
    })),
  ];

  // If no visible VMs on this screen, include other physical displays
  if (monitors.length === 1) {
    for (const s of Screen.all()) {
      if (s.identifier() === scr.identifier()) continue;
      const oss = getScreenState(s);
      if (!oss) continue;
      monitors.push({
        label: `Display ${monitors.length + 1}`,
        screen: s,
        screenState: oss,
        wsIndex: oss.activeWsIndex,
        vmId: null,
      });
    }
  }

  if (monitors.length <= 1) {
    notifyToast('No other monitor available to shift window', 1.3);
    return;
  }

  const focusedVm = getFocusedVirtualMonitor(ss);
  const curIdx = focusedVm
    ? Math.max(0, monitors.findIndex((m) => m.vmId === focusedVm.id))
    : 0;

  let dstIdx: number;
  if (typeof target === 'number') {
    if (target < 0 || target >= monitors.length) {
      notifyToast(`Monitor #${target} not found (0..${monitors.length - 1})`, 1.3);
      return;
    }
    dstIdx = target;
  } else {
    const step = target === 'next' ? 1 : -1;
    dstIdx = (curIdx + step + monitors.length) % monitors.length;
  }
  if (dstIdx === curIdx) return;

  const dst = monitors[dstIdx];
  const dstWs = dst.screenState.workspaces[dst.wsIndex];
  if (!dstWs) return;

  if (STATE.floating.has(h)) {
    if (STATE.windows[h]) {
      STATE.windows[h].lastPlacement = {
        screenId: dst.screenState.screenId,
        isScratchpad: false,
        wsIndex: dstWs.index,
        frameId: dstWs.activeFrameId,
      };
    }
  } else {
    const dstFrame = findFrameById(dstWs.root, dstWs.activeFrameId) || getLeafFrames(dstWs.root)[0];
    if (!dstFrame) return;
    attachWindowToFrame(win, dstFrame);
  }

  dst.screenState.activeVirtualMonitorId = dst.vmId;
  if (dst.vmId) dst.screenState.lastVirtualMonitorId = dst.vmId;
  dst.screenState.scratchpad.focused = false;
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: dst.screen.identifier() === scr.identifier() });
  if (dst.screen.identifier() !== scr.identifier()) {
    applyLayout(dst.screen, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  }
  notifyToast(`Shifted ${getWindowShortName(h).slice(0, 18)} → ${dst.label}`, 1.2);
}

/**
 * Ultrawide Virtual Monitor Preset Cycler (`herbstluftwm_cycle_monitors.sh`):
 * - `1`: 100% Physical (removes preset VMs)
 * - `2`: 25% Physical | 75% PresetVM1
 * - `3`: 24% PresetVM1 | 52% Physical | 24% PresetVM2
 * - `cycle`: cycles 1 -> 2 -> 3 -> 1
 */
export function applyVmLayoutPreset(mode: 'cycle' | 1 | 2 | 3): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const p1 = ss.virtualMonitors.find((v) => v.name === 'Preset1') || null;
  const p2 = ss.virtualMonitors.find((v) => v.name === 'Preset2') || null;
  const currentPreset = p1 && p1.visible && p2 && p2.visible ? 3 : p1 && p1.visible ? 2 : 1;
  const target: 1 | 2 | 3 =
    mode === 'cycle' ? (currentPreset === 1 ? 2 : currentPreset === 2 ? 3 : 1) : mode;

  if (target === 1) {
    if (p2) removeVirtualMonitor(p2, scr);
    if (p1) removeVirtualMonitor(p1, scr);
    ss.monitorTree = createMonitorLeaf(PHYSICAL_MONITOR_NODE_ID);
    syncMonitorBoxesFromTree(ss);
    ss.activeVirtualMonitorId = null;
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast('VM Preset 1: 100% Physical', 1.2);
    return;
  }

  if (target === 2) {
    if (p2) removeVirtualMonitor(p2, scr);
    const vm1 = p1 || createVirtualMonitor(undefined, 'Preset1');
    if (!vm1) return;
    vm1.visible = true;
    ss.monitorTree = {
      id: nextNodeId('MS'),
      type: 'split',
      dir: 'v',
      ratio: 0.25,
      first: createMonitorLeaf(PHYSICAL_MONITOR_NODE_ID),
      second: createMonitorLeaf(vm1.id),
    };
    syncMonitorBoxesFromTree(ss);
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast('VM Preset 2: 25% Physical | 75% Preset1', 1.2);
    return;
  }

  // target === 3: 24% Preset1 | 52% Physical | 24% Preset2
  const vm1 = p1 || createVirtualMonitor(undefined, 'Preset1');
  if (!vm1) return;
  vm1.visible = true;
  const vm2 = p2 || createVirtualMonitor(undefined, 'Preset2');
  if (!vm2) return;
  vm2.visible = true;
  ss.monitorTree = {
    id: nextNodeId('MS'),
    type: 'split',
    dir: 'v',
    ratio: 0.24,
    first: createMonitorLeaf(vm1.id),
    second: {
      id: nextNodeId('MS'),
      type: 'split',
      dir: 'v',
      ratio: 0.684, // 0.52 / 0.76 ≈ 0.684 -> 24% | 52% | 24%
      first: createMonitorLeaf(PHYSICAL_MONITOR_NODE_ID),
      second: createMonitorLeaf(vm2.id),
    },
  };
  syncMonitorBoxesFromTree(ss);
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast('VM Preset 3: 24% Preset1 | 52% Physical | 24% Preset2', 1.3);
}
