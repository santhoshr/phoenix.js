import { toggleScratchpad } from './actions';
import { renderPersistentHUD } from './hud';
import { applyLayout, focusWindowReliably } from './layout';
import { queryGoToWindow, queryVirtualMonitor } from './prompts';
import {
  STATE,
  currentScreen,
  getContainerFloatingFrames,
  getScreenState,
  getVisibleWorkspaceIndices,
  isVirtualMonitorActiveForCurrentWs,
  nowMs,
  recordWindowFocus,
} from './state';
import { findFrameById, getLeafFrames, normalizeFrameTabsAndScroll } from './tree';
import { findExistingRegisteredHash } from './windows';
import { switchToWorkspace } from './workspaces';
import type { FrameNode, ScreenState, WorkspaceState } from './types/wm';

export interface HudTabTarget {
  layer: 'tile' | 'float';
  frameId?: string;
  windowHash?: number;
  tabIndex: number;
}

export type HudClickEvent =
  | { kind: 'ws'; screen?: string; index: number }
  | { kind: 'badge'; screen?: string; badge: 'sp' | 'vm' | 'float' }
  | { kind: 'tab'; screen?: string; layer: 'tile' | 'float'; frameId?: string; windowHash?: number; tabIndex: number }
  | { kind: 'stackCycle'; screen?: string; targets: HudTabTarget[] };

function resolveTargetScreen(screenId?: string): Screen | undefined {
  if (screenId) {
    const match = Screen.all().find((s) => s.identifier() === screenId);
    if (match) return match;
  }
  return currentScreen();
}

function getCurrentFocusedHash(): number | null {
  try {
    const fw = Window.focused();
    if (fw) {
      const h = findExistingRegisteredHash(fw);
      if (h !== null) return h;
    }
  } catch (e) {}
  return STATE.focusHistory.length > 0 ? STATE.focusHistory[0] : null;
}

function focusFrameTabInContainer(
  scr: Screen,
  ss: ScreenState,
  frame: FrameNode,
  tabIndex: number,
  opts: { isScratchpad: boolean; vmId: string | null; ws: WorkspaceState | null; isFloating: boolean }
): boolean {
  const wasSpVisible = Boolean(ss.scratchpad.visible);
  if (opts.isScratchpad) {
    ss.scratchpad.visible = true;
    ss.scratchpad.focused = true;
    if (opts.isFloating) {
      ss.scratchpad.activeFloatingFrameId = frame.id;
    } else {
      ss.scratchpad.activeFloatingFrameId = null;
      ss.scratchpad.activeFrameId = frame.id;
    }
  } else {
    ss.scratchpad.focused = false;
    if (opts.vmId) {
      ss.activeVirtualMonitorId = opts.vmId;
      ss.lastVirtualMonitorId = opts.vmId;
    } else {
      ss.activeVirtualMonitorId = null;
    }
    if (opts.ws) {
      if (opts.isFloating) {
        opts.ws.activeFloatingFrameId = frame.id;
      } else {
        opts.ws.activeFloatingFrameId = null;
        opts.ws.activeFrameId = frame.id;
      }
    }
  }

  if (frame.tabs.length > 0) {
    STATE.armedEmptyFrame = null;
    const clamped = Math.max(0, Math.min(tabIndex, frame.tabs.length - 1));
    frame.activeTab = clamped;
    normalizeFrameTabsAndScroll(frame);
    const h = frame.tabs[clamped];
    if (h && STATE.windows[h]?.win) {
      STATE.urgent.delete(h);
      recordWindowFocus(h);
    }
    applyLayout(scr, { forceResize: false, raiseAll: false, raiseActive: true, focusActive: true });
  } else {
    STATE.armedEmptyFrame = {
      frameId: frame.id,
      originWinHash: getCurrentFocusedHash(),
      timestamp: nowMs(),
    };
    if (opts.isScratchpad && !wasSpVisible) {
      applyLayout(scr, { forceResize: false, raiseAll: false, raiseActive: false, focusActive: false });
    } else {
      renderPersistentHUD(scr);
    }
  }
  return true;
}

function activateTabTarget(scr: Screen, ss: ScreenState, target: HudTabTarget): boolean {
  const physWs = ss.workspaces[ss.activeWsIndex];
  const sp = ss.scratchpad;

  if (target.layer === 'tile' && target.frameId) {
    if (physWs) {
      const f = findFrameById(physWs.root, target.frameId);
      if (f) {
        return focusFrameTabInContainer(scr, ss, f, target.tabIndex, {
          isScratchpad: false,
          vmId: null,
          ws: physWs,
          isFloating: false,
        });
      }
    }
    for (const vm of ss.virtualMonitors) {
      if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
      const vmWs = ss.workspaces[vm.wsIndex];
      if (!vmWs) continue;
      const f = findFrameById(vmWs.root, target.frameId);
      if (f) {
        return focusFrameTabInContainer(scr, ss, f, target.tabIndex, {
          isScratchpad: false,
          vmId: vm.id,
          ws: vmWs,
          isFloating: false,
        });
      }
    }
    if (sp.visible) {
      const f = findFrameById(sp.root, target.frameId);
      if (f) {
        return focusFrameTabInContainer(scr, ss, f, target.tabIndex, {
          isScratchpad: true,
          vmId: null,
          ws: null,
          isFloating: false,
        });
      }
    }
    return false;
  }

  if (target.layer === 'float') {
    if (target.frameId) {
      if (physWs) {
        const ff = getContainerFloatingFrames(physWs).find((f) => f.id === target.frameId);
        if (ff) {
          return focusFrameTabInContainer(scr, ss, ff, target.tabIndex, {
            isScratchpad: false,
            vmId: null,
            ws: physWs,
            isFloating: true,
          });
        }
      }
      for (const vm of ss.virtualMonitors) {
        if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
        const vmWs = ss.workspaces[vm.wsIndex];
        if (!vmWs) continue;
        const ff = getContainerFloatingFrames(vmWs).find((f) => f.id === target.frameId);
        if (ff) {
          return focusFrameTabInContainer(scr, ss, ff, target.tabIndex, {
            isScratchpad: false,
            vmId: vm.id,
            ws: vmWs,
            isFloating: true,
          });
        }
      }
      if (sp.visible) {
        const ff = getContainerFloatingFrames(sp).find((f) => f.id === target.frameId);
        if (ff) {
          return focusFrameTabInContainer(scr, ss, ff, target.tabIndex, {
            isScratchpad: true,
            vmId: null,
            ws: null,
            isFloating: true,
          });
        }
      }
    }

    if (typeof target.windowHash === 'number') {
      const meta = STATE.windows[target.windowHash];
      if (meta && meta.win && !STATE.parked.has(target.windowHash)) {
        STATE.urgent.delete(target.windowHash);
        recordWindowFocus(target.windowHash);
        focusWindowReliably(meta.win);
        applyLayout(scr, { forceResize: false, raiseAll: false, raiseActive: false, focusActive: false });
        return true;
      }
    }
  }

  return false;
}

function isTargetCurrentlyActive(ss: ScreenState, target: HudTabTarget, focusedHash: number | null): boolean {
  const physWs = ss.workspaces[ss.activeWsIndex];
  const sp = ss.scratchpad;
  if (target.layer === 'float') {
    if (typeof target.windowHash === 'number') {
      return focusedHash === target.windowHash;
    }
    if (target.frameId) {
      if (sp.visible && sp.focused && sp.activeFloatingFrameId === target.frameId) return true;
      if (physWs && !sp.focused && !ss.activeVirtualMonitorId && physWs.activeFloatingFrameId === target.frameId) {
        return true;
      }
      for (const vm of ss.virtualMonitors) {
        if (ss.activeVirtualMonitorId === vm.id && !sp.focused) {
          const vmWs = ss.workspaces[vm.wsIndex];
          if (vmWs && vmWs.activeFloatingFrameId === target.frameId) return true;
        }
      }
    }
    return false;
  }

  // tile layer
  if (target.frameId) {
    if (sp.visible && sp.focused && !sp.activeFloatingFrameId && sp.activeFrameId === target.frameId) return true;
    if (physWs && !sp.focused && !ss.activeVirtualMonitorId && !physWs.activeFloatingFrameId && physWs.activeFrameId === target.frameId) {
      return true;
    }
    for (const vm of ss.virtualMonitors) {
      if (ss.activeVirtualMonitorId === vm.id && !sp.focused) {
        const vmWs = ss.workspaces[vm.wsIndex];
        if (vmWs && !vmWs.activeFloatingFrameId && vmWs.activeFrameId === target.frameId) return true;
      }
    }
  }
  return false;
}

export function handleHudClickEvent(ev: HudClickEvent): void {
  if (!ev || typeof ev !== 'object') return;
  if (STATE.wmPaused || STATE.promptModal || STATE.helpSearchModal || STATE.monitorLayoutMode) return;

  const scr = resolveTargetScreen(ev.screen);
  if (!scr) return;
  const ss = getScreenState(scr);
  if (!ss) return;

  if (ev.kind === 'ws') {
    if (typeof ev.index === 'number' && ev.index >= 0) {
      switchToWorkspace(ev.index);
    }
    return;
  }

  if (ev.kind === 'badge') {
    if (ev.badge === 'sp') {
      toggleScratchpad();
    } else if (ev.badge === 'vm') {
      queryVirtualMonitor();
    } else if (ev.badge === 'float') {
      // Collect all visible floating windows on this screen in the same scope as
      // floatCount (floating frames in phys/VM/SP, ungrouped STATE.floating, and
      // leaf frames of floating workspaces/VMs/Scratchpad), then cycle to the next.
      const focusedHash = getCurrentFocusedHash();
      const visibleWsIndices = getVisibleWorkspaceIndices(ss);
      const physWs = ss.workspaces[ss.activeWsIndex];
      const sp = ss.scratchpad;
      const seenHashes = new Set<number>();
      const targets: Array<{ hash: number; activate: () => boolean }> = [];

      const pushFrameTabs = (
        frame: FrameNode,
        opts: { isScratchpad: boolean; vmId: string | null; ws: WorkspaceState | null; isFloating: boolean }
      ): void => {
        for (let i = 0; i < frame.tabs.length; i++) {
          const h = frame.tabs[i];
          if (!h || seenHashes.has(h)) continue;
          const meta = STATE.windows[h];
          if (!meta || !meta.win) continue;
          seenHashes.add(h);
          const tabIndex = i;
          targets.push({
            hash: h,
            activate: () => focusFrameTabInContainer(scr, ss, frame, tabIndex, opts),
          });
        }
      };

      if (physWs) {
        for (const ff of getContainerFloatingFrames(physWs)) {
          pushFrameTabs(ff, { isScratchpad: false, vmId: null, ws: physWs, isFloating: true });
        }
      }
      for (const vm of ss.virtualMonitors) {
        if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
        const vmWs = ss.workspaces[vm.wsIndex];
        if (!vmWs || vmWs === physWs) continue;
        for (const ff of getContainerFloatingFrames(vmWs)) {
          pushFrameTabs(ff, { isScratchpad: false, vmId: vm.id, ws: vmWs, isFloating: true });
        }
      }
      if (sp.visible) {
        for (const ff of getContainerFloatingFrames(sp)) {
          pushFrameTabs(ff, { isScratchpad: true, vmId: null, ws: null, isFloating: true });
        }
      }

      for (const h of STATE.floating) {
        if (seenHashes.has(h)) continue;
        const meta = STATE.windows[h];
        if (!meta || !meta.win || STATE.parked.has(h)) continue;
        const lp = meta.lastPlacement;
        if (lp && lp.screenId && lp.screenId !== ss.screenId) continue;
        const isVis = STATE.pinnedWindows.has(h)
          ? true
          : lp
          ? lp.isScratchpad
            ? sp.visible
            : lp.wsIndex === ss.activeWsIndex || visibleWsIndices.has(lp.wsIndex)
          : true;
        if (!isVis) continue;
        seenHashes.add(h);
        targets.push({
          hash: h,
          activate: () => {
            STATE.urgent.delete(h);
            recordWindowFocus(h);
            focusWindowReliably(meta.win);
            applyLayout(scr, { forceResize: false, raiseAll: false, raiseActive: false, focusActive: false });
            return true;
          },
        });
      }

      if (physWs && physWs.floating) {
        for (const f of getLeafFrames(physWs.root)) {
          pushFrameTabs(f, { isScratchpad: false, vmId: null, ws: physWs, isFloating: false });
        }
      }
      for (const vm of ss.virtualMonitors) {
        if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
        const vmWs = ss.workspaces[vm.wsIndex];
        if (!vmWs || vmWs === physWs || !vmWs.floating) continue;
        for (const f of getLeafFrames(vmWs.root)) {
          pushFrameTabs(f, { isScratchpad: false, vmId: vm.id, ws: vmWs, isFloating: false });
        }
      }
      if (sp.visible && sp.floating) {
        for (const f of getLeafFrames(sp.root)) {
          pushFrameTabs(f, { isScratchpad: true, vmId: null, ws: null, isFloating: false });
        }
      }

      if (targets.length > 0) {
        const curIdx = focusedHash !== null ? targets.findIndex((t) => t.hash === focusedHash) : -1;
        const nextIdx = curIdx >= 0 ? (curIdx + 1) % targets.length : 0;
        targets[nextIdx].activate();
        return;
      }
      queryGoToWindow();
    }
    return;
  }

  if (ev.kind === 'tab') {
    activateTabTarget(scr, ss, {
      layer: ev.layer,
      frameId: ev.frameId,
      windowHash: ev.windowHash,
      tabIndex: ev.tabIndex,
    });
    return;
  }

  if (ev.kind === 'stackCycle' && Array.isArray(ev.targets) && ev.targets.length > 0) {
    const focusedHash = getCurrentFocusedHash();
    // Deduplicate targets by (layer, frameId, windowHash) so cycling steps between distinct rows
    const unique: HudTabTarget[] = [];
    const seen = new Set<string>();
    for (const t of ev.targets) {
      const key = `${t.layer}:${t.frameId || ''}:${t.windowHash ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(t);
    }
    if (unique.length === 0) return;
    const activeIdx = unique.findIndex((t) => isTargetCurrentlyActive(ss, t, focusedHash));
    const nextIdx = activeIdx >= 0 ? (activeIdx + 1) % unique.length : unique.length > 1 ? 1 : 0;
    activateTabTarget(scr, ss, unique[nextIdx]);
  }
}

export function registerHudClickHandler(): void {
  Event.on('hudClick', (ev: HudClickEvent) => {
    handleHudClickEvent(ev);
  });
}
