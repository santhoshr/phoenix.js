import { toggleScratchpad } from './actions';
import { CONFIG } from './config';
import { dlog } from './debug';
import { notifyToast, reloadDesktopBg, renderPersistentHUD } from './hud';
import { applyLayout, focusWindowReliably } from './layout';
import { enterMonitorLayoutMode, exitMonitorLayoutMode } from './modes';
import { setSystemTheme } from './platform';
import { saveUserPrefs } from './userPrefs';
import {
  closeActiveInputPrompt,
  closeHelpOverlay,
  queryBindWindowKeybind,
  queryGoToWindow,
  queryShellCommand,
  queryVirtualMonitor,
  queryWorkspace,
  showCommandPanel,
  showKeybindingsHelp,
  showRulesPanel,
} from './prompts';
import {
  STATE,
  boxToRect,
  createFloatingFrameNode,
  currentScreen,
  ensureContainerFloatingFrames,
  getContainerFloatingFrames,
  getEffectivePhysicalBounds,
  getEffectiveVmBounds,
  getFocusedVirtualMonitor,
  getScreenState,
  getVisibleWorkspaceIndices,
  isVirtualMonitorActiveForCurrentWs,
  nowMs,
  recordWindowFocus,
} from './state';
import { computeFrameRects, findFrameById, getEffectiveFrameRect, getLeafFrames, normalizeFrameTabsAndScroll } from './tree';
import {
  attachWindowToFrame,
  attachWindowToTargetContainer,
  detachWindowEverywhere,
  findExistingRegisteredHash,
  findWindowLocation,
  getWindowShortName,
} from './windows';
import { switchToWorkspace } from './workspaces';
import type { FrameNode, ScreenState, WindowPlacement, WorkspaceState } from './types/wm';

export interface HudTabTarget {
  layer: 'tile' | 'float';
  frameId?: string;
  windowHash?: number;
  tabIndex: number;
}

export interface HudTabMoveSource {
  layer: 'tile' | 'float' | 'active';
  frameId?: string;
  windowHash?: number;
  tabIndex?: number;
}

export type HudTabMoveDestination =
  | {
      kind: 'tab';
      layer: 'tile' | 'float';
      frameId?: string;
      windowHash?: number;
      tabIndex?: number;
      nx?: number;
      ny?: number;
    }
  | { kind: 'ws'; index: number }
  | { kind: 'badge'; badge: 'sp' | 'float' }
  | { kind: 'point'; nx: number; ny: number };

export type HudPanelId = 'cmd' | 'help' | 'rules' | 'goto' | 'ws' | 'vm' | 'mon' | 'kb' | 'shell' | 'hud' | 'bg' | 'theme';

export type HudClickEvent =
  | { kind: 'ws'; screen?: string; index: number }
  | { kind: 'badge'; screen?: string; badge: 'sp' | 'vm' | 'float' }
  | { kind: 'panel'; screen?: string; panel: HudPanelId }
  | { kind: 'tab'; screen?: string; layer: 'tile' | 'float'; frameId?: string; windowHash?: number; tabIndex: number }
  | { kind: 'stackCycle'; screen?: string; targets: HudTabTarget[] }
  | {
      kind: 'tabMove';
      screen?: string;
      src: HudTabMoveSource;
      dst: HudTabMoveDestination;
      forceFloat?: boolean;
    };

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

function invalidateFrameTabRects(frame: FrameNode | null | undefined): void {
  if (!frame) return;
  normalizeFrameTabsAndScroll(frame);
  for (const h of frame.tabs) {
    if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
  }
}

function focusFrameTabInContainer(
  scr: Screen,
  ss: ScreenState,
  frame: FrameNode,
  tabIndex: number,
  opts: { isScratchpad: boolean; vmId: string | null; ws: WorkspaceState | null; isFloating: boolean; skipLayout?: boolean }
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
    if (!opts.skipLayout) {
      applyLayout(scr, { forceResize: false, raiseAll: false, raiseActive: true, focusActive: true });
    }
  } else {
    STATE.armedEmptyFrame = {
      frameId: frame.id,
      originWinHash: getCurrentFocusedHash(),
      timestamp: nowMs(),
    };
    if (!opts.skipLayout) {
      if (opts.isScratchpad && !wasSpVisible) {
        applyLayout(scr, { forceResize: false, raiseAll: false, raiseActive: false, focusActive: false });
      } else {
        renderPersistentHUD(scr);
      }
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
  if (STATE.wmPaused) return;

  if (ev.kind === 'panel') {
    if (STATE.monitorLayoutMode) exitMonitorLayoutMode(false);
    if (STATE.promptModal) closeActiveInputPrompt(false);
    if (STATE.helpSearchModal) closeHelpOverlay(false);
    switch (ev.panel) {
      case 'cmd':
        showCommandPanel();
        break;
      case 'help':
        showKeybindingsHelp();
        break;
      case 'rules':
        showRulesPanel();
        break;
      case 'goto':
        queryGoToWindow();
        break;
      case 'ws':
        queryWorkspace();
        break;
      case 'vm':
        queryVirtualMonitor();
        break;
      case 'mon':
        enterMonitorLayoutMode();
        break;
      case 'kb':
        queryBindWindowKeybind();
        break;
      case 'shell':
        queryShellCommand();
        break;
      case 'hud': {
        STATE.hudVisible = !STATE.hudVisible;
        saveUserPrefs();
        renderPersistentHUD();
        notifyToast(`HUD Overlay: ${STATE.hudVisible ? 'ON' : 'OFF'}`, 1.0);
        break;
      }
      case 'bg': {
        reloadDesktopBg();
        break;
      }
      case 'theme': {
        setSystemTheme('toggle', (res) => {
          notifyToast(res.message, 1.8);
        });
        break;
      }
    }
    return;
  }

  if (STATE.promptModal || STATE.helpSearchModal || STATE.monitorLayoutMode) return;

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
    return;
  }

  if (ev.kind === 'tabMove' && ev.src && ev.dst) {
    handleTabMove(scr, ss, ev.src, ev.dst, Boolean(ev.forceFloat));
  }
}

interface ResolvedFrameEntry {
  frame: FrameNode;
  isScratchpad: boolean;
  vmId: string | null;
  ws: WorkspaceState | null;
  isFloating: boolean;
}

function resolveFrameEntryById(ss: ScreenState, layer: 'tile' | 'float', frameId: string): ResolvedFrameEntry | null {
  const physWs = ss.workspaces[ss.activeWsIndex];
  const sp = ss.scratchpad;

  if (layer === 'tile') {
    if (physWs) {
      const f = findFrameById(physWs.root, frameId);
      if (f) return { frame: f, isScratchpad: false, vmId: null, ws: physWs, isFloating: false };
    }
    for (const vm of ss.virtualMonitors) {
      if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
      const vmWs = ss.workspaces[vm.wsIndex];
      if (!vmWs) continue;
      const f = findFrameById(vmWs.root, frameId);
      if (f) return { frame: f, isScratchpad: false, vmId: vm.id, ws: vmWs, isFloating: false };
    }
    if (sp.visible) {
      const f = findFrameById(sp.root, frameId);
      if (f) return { frame: f, isScratchpad: true, vmId: null, ws: null, isFloating: false };
    }
    return null;
  }

  // float layer
  if (physWs) {
    const ff = getContainerFloatingFrames(physWs).find((f) => f.id === frameId);
    if (ff) return { frame: ff, isScratchpad: false, vmId: null, ws: physWs, isFloating: true };
  }
  for (const vm of ss.virtualMonitors) {
    if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
    const vmWs = ss.workspaces[vm.wsIndex];
    if (!vmWs) continue;
    const ff = getContainerFloatingFrames(vmWs).find((f) => f.id === frameId);
    if (ff) return { frame: ff, isScratchpad: false, vmId: vm.id, ws: vmWs, isFloating: true };
  }
  if (sp.visible) {
    const ff = getContainerFloatingFrames(sp).find((f) => f.id === frameId);
    if (ff) return { frame: ff, isScratchpad: true, vmId: null, ws: null, isFloating: true };
  }
  return null;
}

function resolveSourceWindowHash(ss: ScreenState, src: HudTabMoveSource): number | null {
  if (src.layer === 'active') {
    return getCurrentFocusedHash();
  }
  if (typeof src.windowHash === 'number' && STATE.windows[src.windowHash]?.win) {
    return src.windowHash;
  }
  if (src.frameId) {
    const entry = resolveFrameEntryById(ss, src.layer, src.frameId);
    if (entry && entry.frame.tabs.length > 0) {
      const rawIdx = typeof src.tabIndex === 'number' ? src.tabIndex : entry.frame.activeTab;
      const idx = Math.max(0, Math.min(rawIdx, entry.frame.tabs.length - 1));
      const h = entry.frame.tabs[idx];
      if (h && STATE.windows[h]?.win) return h;
    }
  }
  return null;
}

function computeDropFloatRect(
  h: number,
  scr: Screen,
  targetPoint?: { nx: number; ny: number }
): Rectangle {
  const svf = scr.flippedVisibleFrame();
  const existing = STATE.windows[h]?.floatRect;
  const w =
    existing && existing.width >= 100 && existing.width <= svf.width
      ? Math.round(existing.width)
      : Math.max(240, Math.round(svf.width * 0.64));
  const hPx =
    existing && existing.height >= 60 && existing.height <= svf.height
      ? Math.round(existing.height)
      : Math.max(180, Math.round(svf.height * 0.68));
  if (targetPoint) {
    const cx = svf.x + Math.max(0, Math.min(1, targetPoint.nx)) * svf.width;
    const cy = svf.y + Math.max(0, Math.min(1, targetPoint.ny)) * svf.height;
    const x = Math.round(Math.max(svf.x, Math.min(svf.x + svf.width - w, cx - w * 0.5)));
    const y = Math.round(Math.max(svf.y + 24, Math.min(svf.y + svf.height - hPx, cy - hPx * 0.5)));
    return { x, y, width: w, height: hPx };
  }
  return {
    x: Math.round(svf.x + Math.max(8, (svf.width - w) * 0.5)),
    y: Math.round(svf.y + Math.max(26, (svf.height - hPx) * 0.5)),
    width: w,
    height: hPx,
  };
}

function moveWindowToFloat(
  h: number,
  win: Window,
  scr: Screen,
  ss: ScreenState,
  targetPoint?: { nx: number; ny: number }
): void {
  const prevLoc = findWindowLocation(h);
  const srcFrame = prevLoc && prevLoc.type !== 'floating' ? prevLoc.frame : null;
  const returnPlacement: WindowPlacement | null =
    prevLoc && prevLoc.type === 'workspace'
      ? {
          screenId: prevLoc.screenState.screenId,
          isScratchpad: false,
          wsIndex: prevLoc.workspace.index,
          frameId: prevLoc.frame.id,
        }
      : prevLoc && prevLoc.type === 'scratchpad'
      ? {
          screenId: prevLoc.screenState.screenId,
          isScratchpad: true,
          wsIndex: prevLoc.screenState.activeWsIndex,
          frameId: prevLoc.frame.id,
        }
      : STATE.windows[h]?.returnPlacement || null;
  const floatRect = computeDropFloatRect(h, scr, targetPoint);
  const vm = getFocusedVirtualMonitor(ss);
  const wsIndex = vm ? vm.wsIndex : ss.activeWsIndex;
  const ownerWs = ss.workspaces[wsIndex] || ss.workspaces[ss.activeWsIndex];

  if (STATE.fakeNotionWM && ownerWs) {
    if (prevLoc && prevLoc.type === 'floating_frame' && prevLoc.frame.tabs.length === 1 && targetPoint) {
      prevLoc.frame.floatRect = { ...floatRect };
      if (STATE.windows[h]) {
        STATE.windows[h].floatRect = { ...floatRect };
        STATE.windows[h].pseudoFloatRect = { ...floatRect };
        STATE.windows[h].lastAppliedRect = null;
      }
      recordWindowFocus(h);
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast(`Moved ${getWindowShortName(h).slice(0, 18)} (float)`, 1.0);
      return;
    }
    const ffList = ensureContainerFloatingFrames(ownerWs);
    const ff = createFloatingFrameNode(floatRect);
    ffList.push(ff);
    attachWindowToFrame(win, ff);
    ss.scratchpad.focused = false;
    ownerWs.activeFloatingFrameId = ff.id;
    if (STATE.windows[h]) {
      STATE.windows[h].floatRect = { ...floatRect };
      STATE.windows[h].pseudoFloatRect = { ...floatRect };
      STATE.windows[h].returnPlacement = returnPlacement;
      STATE.windows[h].lastAppliedRect = null;
    }
    invalidateFrameTabRects(srcFrame);
    recordWindowFocus(h);
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Floating ${getWindowShortName(h).slice(0, 18)} -> ${ff.id}`, 1.0);
    return;
  }

  // herbstluftwm free-floating layer
  detachWindowEverywhere(h);
  STATE.floating.add(h);
  if (STATE.windows[h]) {
    STATE.windows[h].lastPlacement = {
      screenId: ss.screenId,
      isScratchpad: false,
      wsIndex,
      frameId: '',
    };
    STATE.windows[h].floatRect = { ...floatRect };
    STATE.windows[h].pseudoFloatRect = null;
    STATE.windows[h].returnPlacement = null;
    STATE.windows[h].lastAppliedRect = { ...floatRect };
  }
  invalidateFrameTabRects(srcFrame);
  recordWindowFocus(h);
  try {
    win.setFrame(floatRect);
    win.raise();
  } catch (e) {}
  applyLayout(scr, { forceResize: false, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`Floating ${getWindowShortName(h).slice(0, 18)}`, 1.0);
}

interface HitFloatClient {
  hash: number;
  frameEntry: ResolvedFrameEntry | null;
  zRank: number;
}

function hitTestVisibleFloatingClientAtPoint(
  scr: Screen,
  ss: ScreenState,
  nx: number,
  ny: number
): HitFloatClient | null {
  const svf = scr.flippedVisibleFrame();
  const px = svf.x + Math.max(0, Math.min(1, nx)) * svf.width;
  const py = svf.y + Math.max(0, Math.min(1, ny)) * svf.height;

  const visibleWsIndices = getVisibleWorkspaceIndices(ss);
  const physWs = ss.workspaces[ss.activeWsIndex];
  const sp = ss.scratchpad;
  const seenHashes = new Set<number>();
  let best: HitFloatClient | null = null;

  const rankOf = (h: number): number => {
    const idx = STATE.focusHistory.indexOf(h);
    return idx >= 0 ? idx : 1_000_000;
  };

  const getRect = (h: number, fallback?: Rectangle | null): Rectangle | null => {
    const meta = STATE.windows[h];
    if (meta && meta.win && !STATE.parked.has(h)) {
      try {
        const r = meta.win.frame();
        if (r && r.width >= 40 && r.height >= 40) return r;
      } catch (e) {}
    }
    if (fallback && fallback.width >= 40 && fallback.height >= 40) return fallback;
    if (meta?.floatRect && meta.floatRect.width >= 40 && meta.floatRect.height >= 40) {
      return meta.floatRect;
    }
    return null;
  };

  const consider = (h: number, rect: Rectangle | null, frameEntry: ResolvedFrameEntry | null) => {
    if (!rect) return;
    if (px < rect.x || px > rect.x + rect.width || py < rect.y || py > rect.y + rect.height) return;
    const rank = rankOf(h);
    if (!best || rank < best.zRank) {
      best = { hash: h, frameEntry, zRank: rank };
    }
  };

  const checkFloatingFrames = (
    container: { floatingFrames?: FrameNode[] } | undefined,
    isScratchpad: boolean,
    vmId: string | null,
    ws: WorkspaceState | null
  ) => {
    if (!container) return;
    for (const ff of getContainerFloatingFrames(container)) {
      if (ff.tabs.length === 0) continue;
      const activeIdx = Math.max(0, Math.min(ff.activeTab, ff.tabs.length - 1));
      const activeHash = ff.tabs[activeIdx];
      for (const h of ff.tabs) seenHashes.add(h);
      if (!activeHash || STATE.parked.has(activeHash)) continue;
      const entry: ResolvedFrameEntry = {
        frame: ff,
        isScratchpad,
        vmId,
        ws,
        isFloating: true,
      };
      consider(activeHash, getRect(activeHash, ff.floatRect), entry);
    }
  };

  if (physWs) checkFloatingFrames(physWs, false, null, physWs);
  for (const vm of ss.virtualMonitors) {
    if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
    const vmWs = ss.workspaces[vm.wsIndex];
    if (!vmWs || vmWs === physWs) continue;
    checkFloatingFrames(vmWs, false, vm.id, vmWs);
  }
  if (sp.visible) checkFloatingFrames(sp, true, null, null);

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
    consider(h, getRect(h, meta.floatRect), null);
  }

  return best;
}

function attachWindowToHitFloatClient(
  srcHash: number,
  win: Window,
  scr: Screen,
  ss: ScreenState,
  hit: HitFloatClient,
  nx: number,
  ny: number
): void {
  // Dropped onto its own floating window or its own floating frame -> no-op
  if (hit.hash === srcHash) return;
  if (hit.frameEntry && hit.frameEntry.frame.tabs.includes(srcHash)) return;

  const prevLoc = findWindowLocation(srcHash);
  const srcFrame = prevLoc && prevLoc.type !== 'floating' ? prevLoc.frame : null;

  if (hit.frameEntry) {
    const dstFrame = hit.frameEntry.frame;
    attachWindowToFrame(win, dstFrame);
    invalidateFrameTabRects(srcFrame);
    invalidateFrameTabRects(dstFrame);
    focusFrameTabInContainer(scr, ss, dstFrame, dstFrame.activeTab, {
      isScratchpad: hit.frameEntry.isScratchpad,
      vmId: hit.frameEntry.vmId,
      ws: hit.frameEntry.ws,
      isFloating: true,
      skipLayout: true,
    });
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Floating ${getWindowShortName(srcHash).slice(0, 18)} -> ${dstFrame.id}`, 1.0);
    return;
  }

  // Hit a free-floating client (STATE.floating): in fnwm wrap both into a new WFloatFrame,
  // in hlwm float srcHash at the drop point.
  if (STATE.fakeNotionWM) {
    const vm = getFocusedVirtualMonitor(ss);
    const ownerWs = ss.workspaces[vm ? vm.wsIndex : ss.activeWsIndex] || ss.workspaces[ss.activeWsIndex];
    const targetWin = STATE.windows[hit.hash]?.win;
    if (ownerWs && targetWin) {
      let targetRect: Rectangle | null = null;
      try {
        const r = targetWin.frame();
        if (r && r.width >= 100 && r.height >= 60) targetRect = { ...r };
      } catch (e) {}
      const floatRect = targetRect || computeDropFloatRect(srcHash, scr, { nx, ny });
      const ffList = ensureContainerFloatingFrames(ownerWs);
      const ff = createFloatingFrameNode(floatRect);
      ffList.push(ff);
      attachWindowToFrame(targetWin, ff);
      attachWindowToFrame(win, ff);
      invalidateFrameTabRects(srcFrame);
      invalidateFrameTabRects(ff);
      ss.scratchpad.focused = false;
      ownerWs.activeFloatingFrameId = ff.id;
      recordWindowFocus(srcHash);
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      notifyToast(`Floating ${getWindowShortName(srcHash).slice(0, 18)} -> ${ff.id}`, 1.0);
      return;
    }
  }

  moveWindowToFloat(srcHash, win, scr, ss, { nx, ny });
}

function hitTestTiledFrameAtPoint(
  scr: Screen,
  ss: ScreenState,
  nx: number,
  ny: number
): ResolvedFrameEntry | null {
  const svf = scr.flippedVisibleFrame();
  const px = svf.x + Math.max(0, Math.min(1, nx)) * svf.width;
  const py = svf.y + Math.max(0, Math.min(1, ny)) * svf.height;
  const gap = Math.max(0, Number(CONFIG.GAP) || 0);

  const checkContainer = (
    root: FrameNode | import('./types/wm').LayoutNode,
    bounds: Rectangle,
    activeFrameId: string,
    isScratchpad: boolean,
    vmId: string | null,
    ws: WorkspaceState | null
  ): ResolvedFrameEntry | null => {
    if (bounds.width <= 0 || bounds.height <= 0) return null;
    const rects = computeFrameRects(root, bounds, gap);
    for (const f of getLeafFrames(root)) {
      const base = rects[f.id] || bounds;
      const r = f.id === activeFrameId ? getEffectiveFrameRect(f, base, bounds, gap) : base;
      if (px >= r.x && px <= r.x + r.width && py >= r.y && py <= r.y + r.height) {
        return { frame: f, isScratchpad, vmId, ws, isFloating: false };
      }
    }
    return null;
  };

  const sp = ss.scratchpad;
  if (sp.visible && !sp.floating) {
    const spBounds = boxToRect(svf, sp.box);
    const hit = checkContainer(sp.root, spBounds, sp.activeFrameId, true, null, null);
    if (hit) return hit;
  }

  for (const vm of ss.virtualMonitors) {
    if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
    const vmWs = ss.workspaces[vm.wsIndex];
    if (!vmWs || vmWs.floating) continue;
    const vmBounds = getEffectiveVmBounds(ss, vm, svf);
    const hit = checkContainer(vmWs.root, vmBounds, vmWs.activeFrameId, false, vm.id, vmWs);
    if (hit) return hit;
  }

  const physWs = ss.workspaces[ss.activeWsIndex];
  if (physWs && !physWs.floating) {
    const physBounds = getEffectivePhysicalBounds(ss, svf, scr);
    const hit = checkContainer(physWs.root, physBounds, physWs.activeFrameId, false, null, physWs);
    if (hit) return hit;
  }

  return null;
}

function handleTabMove(
  scr: Screen,
  ss: ScreenState,
  src: HudTabMoveSource,
  dst: HudTabMoveDestination,
  forceFloat: boolean
): void {
  const srcHash = resolveSourceWindowHash(ss, src);
  if (srcHash === null) return;
  const meta = STATE.windows[srcHash];
  if (!meta || !meta.win) return;
  const win = meta.win;

  dlog('route', () => `TAB-MOVE #${srcHash} src=${JSON.stringify(src)} dst=${JSON.stringify(dst)} forceFloat=${forceFloat}`);

  // For any desktop-area drop (has normalized screen coords nx/ny, not a top-bar pill/badge/tab),
  // check visible floating client windows first: dropping onto another floating client window
  // (with or without Shift) attaches into that floating group instead of spawning a duplicate group.
  if (
    (dst.kind === 'point' || dst.kind === 'tab') &&
    typeof dst.nx === 'number' &&
    typeof dst.ny === 'number'
  ) {
    const hitFloat = hitTestVisibleFloatingClientAtPoint(scr, ss, dst.nx, dst.ny);
    if (hitFloat) {
      const sameOwnFloat =
        hitFloat.hash === srcHash ||
        Boolean(hitFloat.frameEntry && hitFloat.frameEntry.frame.tabs.includes(srcHash));
      if (sameOwnFloat && forceFloat) {
        moveWindowToFloat(srcHash, win, scr, ss, { nx: dst.nx, ny: dst.ny });
        return;
      }
      attachWindowToHitFloatClient(srcHash, win, scr, ss, hitFloat, dst.nx, dst.ny);
      return;
    }
  }

  if (forceFloat) {
    const pt =
      (dst.kind === 'point' || dst.kind === 'tab') &&
      typeof dst.nx === 'number' &&
      typeof dst.ny === 'number'
        ? { nx: dst.nx, ny: dst.ny }
        : undefined;
    moveWindowToFloat(srcHash, win, scr, ss, pt);
    return;
  }

  if (dst.kind === 'badge') {
    if (dst.badge === 'float') {
      moveWindowToFloat(srcHash, win, scr, ss);
      return;
    }
    if (dst.badge === 'sp') {
      const prevLoc = findWindowLocation(srcHash);
      const srcFrame = prevLoc && prevLoc.type !== 'floating' ? prevLoc.frame : null;
      const sp = ss.scratchpad;
      const spFrame = findFrameById(sp.root, sp.activeFrameId) || getLeafFrames(sp.root)[0];
      if (!spFrame && !(STATE.fakeNotionWM && sp.floating)) return;
      if (spFrame && spFrame.tabs.includes(srcHash)) return;
      const spBounds = boxToRect(scr.flippedVisibleFrame(), sp.box);
      const dest = attachWindowToTargetContainer(win, sp, spBounds, { targetTiledFrame: spFrame });
      invalidateFrameTabRects(srcFrame);
      invalidateFrameTabRects(dest);
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: sp.visible, focusActive: sp.visible });
      notifyToast(`Moved ${getWindowShortName(srcHash).slice(0, 18)} -> SP`, 1.0);
      return;
    }
    return;
  }

  if (dst.kind === 'ws') {
    const dstWs = ss.workspaces[dst.index];
    if (!dstWs) return;
    const loc = findWindowLocation(srcHash);
    if (
      loc &&
      loc.type !== 'scratchpad' &&
      ((loc.type === 'workspace' && loc.workspace.index === dstWs.index) ||
        (loc.type === 'floating_frame' && !loc.isScratchpad && loc.workspace && loc.workspace.index === dstWs.index) ||
        (loc.type === 'floating' && meta.lastPlacement && !meta.lastPlacement.isScratchpad && meta.lastPlacement.wsIndex === dstWs.index))
    ) {
      return;
    }
    const srcFrame = loc && loc.type !== 'floating' ? loc.frame : null;
    if (STATE.floating.has(srcHash) && !STATE.fakeNotionWM) {
      meta.lastPlacement = {
        screenId: ss.screenId,
        isScratchpad: false,
        wsIndex: dstWs.index,
        frameId: dstWs.activeFrameId,
      };
      applyLayout(scr, { forceResize: false, raiseAll: true, raiseActive: true, focusActive: true });
    } else {
      const targetFrame = findFrameById(dstWs.root, dstWs.activeFrameId) || getLeafFrames(dstWs.root)[0];
      const wsBounds = getEffectivePhysicalBounds(ss, scr.flippedVisibleFrame(), scr);
      const dest = attachWindowToTargetContainer(win, dstWs, wsBounds, {
        targetTiledFrame: targetFrame,
        focusWindow: false,
      });
      invalidateFrameTabRects(srcFrame);
      invalidateFrameTabRects(dest);
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    }
    notifyToast(`Moved ${getWindowShortName(srcHash).slice(0, 18)} -> WS ${dstWs.index + 1}`, 1.0);
    return;
  }

  if (dst.kind === 'point') {
    const tiledHit = hitTestTiledFrameAtPoint(scr, ss, dst.nx, dst.ny);
    if (tiledHit) {
      const dstFrame = tiledHit.frame;
      if (!dstFrame.tabs.includes(srcHash)) {
        const prevLoc = findWindowLocation(srcHash);
        const srcFrame = prevLoc && prevLoc.type !== 'floating' ? prevLoc.frame : null;
        meta.floatMaxH = null;
        meta.floatMaxV = null;
        meta.pseudoFloatRect = null;
        attachWindowToFrame(win, dstFrame);
        invalidateFrameTabRects(srcFrame);
        invalidateFrameTabRects(dstFrame);
        focusFrameTabInContainer(scr, ss, dstFrame, dstFrame.activeTab, {
          isScratchpad: tiledHit.isScratchpad,
          vmId: tiledHit.vmId,
          ws: tiledHit.ws,
          isFloating: false,
          skipLayout: true,
        });
        applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
        notifyToast(`Moved ${getWindowShortName(srcHash).slice(0, 18)} -> ${dstFrame.id}`, 1.0);
      }
      return;
    }
    moveWindowToFloat(srcHash, win, scr, ss, { nx: dst.nx, ny: dst.ny });
    return;
  }

  if (dst.kind === 'tab') {
    let dstEntry: ResolvedFrameEntry | null = null;
    if (dst.frameId) {
      dstEntry = resolveFrameEntryById(ss, dst.layer, dst.frameId);
    }
    if (!dstEntry) {
      if (dst.layer === 'float' && typeof dst.windowHash === 'number') {
        if (dst.windowHash === srcHash) return;
        moveWindowToFloat(srcHash, win, scr, ss);
      }
      return;
    }

    const dstFrame = dstEntry.frame;
    const existingIdx = dstFrame.tabs.indexOf(srcHash);
    if (existingIdx !== -1) {
      // Same-frame tab reorder
      if (typeof dst.tabIndex === 'number') {
        const clampedTo = Math.max(0, Math.min(dstFrame.tabs.length - 1, dst.tabIndex));
        if (clampedTo !== existingIdx) {
          dstFrame.tabs.splice(existingIdx, 1);
          dstFrame.tabs.splice(clampedTo, 0, srcHash);
          dstFrame.activeTab = clampedTo;
          invalidateFrameTabRects(dstFrame);
          recordWindowFocus(srcHash);
          applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
        }
      }
      return;
    }

    // Cross-frame move (tile->tile, float->tile, tile->floatFrame, floatFrame->floatFrame)
    const prevLoc = findWindowLocation(srcHash);
    const srcFrame = prevLoc && prevLoc.type !== 'floating' ? prevLoc.frame : null;
    if (!dstEntry.isFloating) {
      meta.floatMaxH = null;
      meta.floatMaxV = null;
      meta.pseudoFloatRect = null;
    }
    attachWindowToFrame(win, dstFrame);
    if (typeof dst.tabIndex === 'number' && dstFrame.tabs.length > 1) {
      const clampedTo = Math.max(0, Math.min(dstFrame.tabs.length - 1, dst.tabIndex));
      const curIdx = dstFrame.tabs.indexOf(srcHash);
      if (curIdx !== -1 && curIdx !== clampedTo) {
        dstFrame.tabs.splice(curIdx, 1);
        dstFrame.tabs.splice(clampedTo, 0, srcHash);
        dstFrame.activeTab = clampedTo;
        normalizeFrameTabsAndScroll(dstFrame);
      }
    }
    invalidateFrameTabRects(srcFrame);
    invalidateFrameTabRects(dstFrame);
    focusFrameTabInContainer(scr, ss, dstFrame, dstFrame.activeTab, {
      isScratchpad: dstEntry.isScratchpad,
      vmId: dstEntry.vmId,
      ws: dstEntry.ws,
      isFloating: dstEntry.isFloating,
      skipLayout: true,
    });
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Moved ${getWindowShortName(srcHash).slice(0, 18)} -> ${dstFrame.id}`, 1.0);
  }
}

export function registerHudClickHandler(): void {
  Event.on('hudClick', (ev: HudClickEvent) => {
    handleHudClickEvent(ev);
  });
}
