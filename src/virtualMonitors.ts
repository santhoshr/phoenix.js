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
import { getLeafFrames } from './tree';
import type { CardinalDirection, ScratchpadBox, ScreenState, VirtualMonitor } from './types/wm';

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
    ss.activeVirtualMonitorId = null;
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

/**
 * Non-overlapping edge-to-edge tiling across Physical Monitor + all visible Virtual Monitors.
 * Direction specifies where VMs are placed relative to the Physical Monitor:
 * - 'right'  (default 'h'): Physical left,  VMs right  (weights left-to-right: [Physical, VM1, ...])
 * - 'left'                : VMs left,       Physical right (weights left-to-right: [VM1, ..., Physical])
 * - 'bottom' (default 'v'): Physical top,   VMs bottom (weights top-to-bottom: [Physical, VM1, ...])
 * - 'top'                 : VMs top,        Physical bottom (weights top-to-bottom: [VM1, ..., Physical])
 */
export function tileMonitorsNonOverlapping(
  direction: 'left' | 'right' | 'top' | 'bottom',
  customWeights?: number[]
): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const visibleVms = ss.virtualMonitors.filter((v) => v.visible);
  if (visibleVms.length === 0) {
    ss.physicalBox = null;
    notifyToast('No visible Virtual Monitors to tile', 1.3);
    return;
  }

  const totalCount = 1 + visibleVms.length;
  let weights: number[];
  if (customWeights && customWeights.length === totalCount && customWeights.every((n) => n > 0)) {
    const sum = customWeights.reduce((a, b) => a + b, 0);
    weights = customWeights.map((w) => w / sum);
  } else {
    weights = Array.from({ length: totalCount }, () => 1 / totalCount);
  }

  const isHorizontal = direction === 'left' || direction === 'right';
  const vmsFirst = direction === 'left' || direction === 'top';
  // Visual order of slots (left->right or top->bottom): either [VMs..., Physical] or [Physical, VMs...]
  const slots: Array<{ type: 'physical' } | { type: 'vm'; vm: VirtualMonitor }> = vmsFirst
    ? [...visibleVms.map((vm) => ({ type: 'vm' as const, vm })), { type: 'physical' as const }]
    : [{ type: 'physical' as const }, ...visibleVms.map((vm) => ({ type: 'vm' as const, vm }))];

  let cursor = 0;
  for (let i = 0; i < slots.length; i++) {
    const size = i === slots.length - 1 ? Math.max(0.1, 1 - cursor) : weights[i];
    const box: ScratchpadBox = isHorizontal
      ? { x: cursor, y: 0, w: size, h: 1 }
      : { x: 0, y: cursor, w: 1, h: size };
    const slot = slots[i];
    if (slot.type === 'physical') {
      ss.physicalBox = box;
    } else {
      slot.vm.box = box;
    }
    cursor += size;
  }

  invalidateAllWindowRects(ss);
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  const pctLabel = weights.map((w) => Math.round(w * 100)).join('|');
  notifyToast(`Tiled ${totalCount} monitors (VM ${direction}: ${pctLabel}) — zero overlap`, 1.4);
}

/**
 * Tiles ONLY the visible Virtual Monitors edge-to-edge across 100% of the screen.
 */
export function tileVirtualMonitorsOnly(axis: 'h' | 'v'): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const visibleVms = ss.virtualMonitors.filter((v) => v.visible);
  if (visibleVms.length === 0) {
    notifyToast('No visible Virtual Monitors to tile', 1.3);
    return;
  }

  ss.physicalBox = null;
  const n = visibleVms.length;
  for (let i = 0; i < n; i++) {
    if (axis === 'h') {
      visibleVms[i].box = { x: i / n, y: 0, w: 1 / n, h: 1 };
    } else {
      visibleVms[i].box = { x: 0, y: i / n, w: 1, h: 1 / n };
    }
  }
  if (!getFocusedVirtualMonitor(ss)) {
    ss.activeVirtualMonitorId = visibleVms[0].id;
    ss.lastVirtualMonitorId = visibleVms[0].id;
  }

  invalidateAllWindowRects(ss);
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`Tiled ${n} Virtual Monitor${n > 1 ? 's' : ''} edge-to-edge`, 1.3);
}

export function resetMonitorsToOverlap(): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  ss.physicalBox = null;
  ss.virtualMonitors.forEach((vm, idx) => {
    vm.box = nextDefaultVmBox(idx);
  });
  invalidateAllWindowRects(ss);
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast('Reset monitors to overlapping overlay layout', 1.3);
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

export function snapVirtualMonitorPreset(
  vm: VirtualMonitor,
  preset: 'left' | 'right' | 'top' | 'bottom' | 'center'
): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  if (preset === 'left') vm.box = { x: 0, y: 0, w: 0.5, h: 1 };
  else if (preset === 'right') vm.box = { x: 0.5, y: 0, w: 0.5, h: 1 };
  else if (preset === 'top') vm.box = { x: 0, y: 0, w: 1, h: 0.5 };
  else if (preset === 'bottom') vm.box = { x: 0, y: 0.5, w: 1, h: 0.5 };
  else vm.box = { x: 0.14, y: 0.14, w: 0.72, h: 0.72 };

  invalidateAllWindowRects(ss);
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`Snapped ${vm.name} → ${preset}`, 1.1);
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
