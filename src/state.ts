import { CONFIG } from './config';
import { getScreenScale, getScreenScaleById, isLinux } from './platform';
import type {
  FrameNode,
  LayoutNode,
  MonitorPadding,
  ScratchpadBox,
  ScratchpadState,
  ScreenState,
  SplitNode,
  TreeContext,
  VirtualMonitor,
  WMState,
  WorkspaceState,
} from './types/wm';

let nodeIdCounter = 1;

export function nextNodeId(prefix?: string): string {
  return `${prefix || 'F'}${nodeIdCounter++}`;
}

export function createFrameNode(prefix?: string): FrameNode {
  return {
    id: nextNodeId(prefix || 'F'),
    type: 'frame',
    tabs: [],
    activeTab: 0,
    tabScrollOffset: 0,
    maxH: false,
    maxV: false,
    layout: STATE && STATE.fakeNotionWM ? 'max' : 'vertical',
  };
}

export function createDefaultWorkspaceTree(): LayoutNode {
  if (!STATE || !STATE.fakeNotionWM) {
    const single = createFrameNode('F');
    single.layout = 'vertical';
    return single;
  }
  const left = createFrameNode('F');
  const right = createFrameNode('F');
  left.layout = 'max';
  right.layout = 'max';
  return {
    id: nextNodeId('S'),
    type: 'split',
    dir: 'v', // Default NotionWM workspace layout: 1/2 Left | Right split on screen
    ratio: 0.5,
    first: left,
    second: right,
  };
}

export function createDefaultScratchpadTree(): FrameNode {
  return createFrameNode('SP');
}

export const STATE: WMState = {
  screens: {},
  windows: {},
  floating: new Set(),
  tagged: new Set(),
  parked: new Set(),
  shaded: new Set(),
  pseudotiled: new Set(),
  pinnedWindows: new Set(),
  minimized: [],
  fullScreenSpaces: new Map(),
  fullScreenWinHashes: new Set(),
  fullScreenScanAt: 0,
  pendingCycleTarget: null,
  scratchpadReturnFs: null,
  armedEmptyFrame: null,
  resizeMode: false,
  resizeKeys: [],
  monitorLayoutMode: false,
  monitorLayoutKeys: [],
  wmPaused: false,
  fakeNotionWM: false,
  hotkeysPassthrough: false,
  managedKeys: [],
  masterKeys: [],
  hudVisible: true,
  desktopBg: isLinux(),
  headerType: isLinux() ? 'top_bar' : 'hud_bar',
  headerTypeExplicit: false,
  savedPhysicalPads: {},
  hudModal: null,
  hudShown: false,
  frameBarPool: [],
  toastModal: null,
  toastShown: false,
  toastTimer: null,
  promptModal: null,
  promptKeys: [],
  focusHistory: [],
  helpOpen: false,
  helpSearching: false,
  helpFilter: '',
  helpModal: null,
  helpShown: false,
  helpSearchModal: null,
  helpKeys: [],
  helpReturnFs: null,
  isApplyingLayout: false,
  ignoreEventsUntil: 0,
  lastWindowCloseAt: 0,
  urgent: new Map(),
  demandAutoJump: new Set(),
  restoreProgress: null,
  windowKeybinds: [],
  windowRules: [],
  workspaceRules: [],
  rulesAutoApply: true,
  ruleAppliedSnapshots: {},
  wsRuleAppliedSnapshots: {},
  pendingSpawnOnTag: null,
  keyOverrides: [],
  commandHistory: [],
  lastActionLabel: '',
  lastNavLabel: '',
  startupDebugLog: '',
};

export function nowMs(): number {
  return Date.now();
}

export function setEventGuard(ms?: number): void {
  STATE.ignoreEventsUntil = Math.max(STATE.ignoreEventsUntil, nowMs() + (ms || 220));
}

export function isEventGuarded(): boolean {
  return STATE.isApplyingLayout || nowMs() < STATE.ignoreEventsUntil;
}

export function recordWindowFocus(winHash: number | null | undefined): void {
  if (winHash === null || winHash === undefined) return;
  const h = Number(winHash);
  const meta = STATE.windows[h];
  if (!h || !meta || !meta.win) return;
  if (STATE.urgent.has(h)) {
    STATE.urgent.delete(h);
  }
  try {
    const t = (meta.win.title() || '').trim();
    if (t) meta.lastObservedTitle = t;
  } catch (e) {}
  const idx = STATE.focusHistory.indexOf(h);
  if (idx === 0) return;
  if (idx > 0) STATE.focusHistory.splice(idx, 1);
  STATE.focusHistory.unshift(h);
  if (STATE.focusHistory.length > 100) {
    STATE.focusHistory.length = 100;
  }
}

export function currentScreen(): Screen | undefined {
  try {
    const fw = Window.focused();
    if (fw) {
      const s = fw.screen();
      if (s) return s;
    }
  } catch (e) {}
  return Screen.main() || Screen.all()[0];
}

export function getScreenState(screen?: Screen): ScreenState | null {
  const scr = screen || currentScreen();
  if (!scr) return null;
  const id = scr.identifier();
  if (!STATE.screens[id]) {
    const workspaces: WorkspaceState[] = [];
    for (let i = 0; i < CONFIG.NUM_WORKSPACES; i++) {
      const root = createDefaultWorkspaceTree();
      workspaces.push({
        index: i,
        name: `WS ${i + 1}`,
        root,
        activeFrameId: root.type === 'frame' ? root.id : root.first.id,
      });
    }
    const spRoot = createDefaultScratchpadTree();
    STATE.screens[id] = {
      screenId: id,
      workspaces,
      activeWsIndex: 0,
      prevWsIndex: null,
      prevSpaceTarget: null,
      lastSpaceTarget: { type: 'workspace', wsIndex: 0 },
      scratchpad: {
        visible: false,
        focused: false,
        root: spRoot,
        activeFrameId: spRoot.id,
        box: { x: 0.14, y: 0.14, w: 0.72, h: 0.72 },
      },
      virtualMonitors: [],
      activeVirtualMonitorId: null,
      lastVirtualMonitorId: null,
      physicalBox: null,
      physicalPad: STATE.savedPhysicalPads[id]
        ? { ...STATE.savedPhysicalPads[id] }
        : { top: 0, right: 0, bottom: 0, left: 0 },
      monitorTree: null,
    };
  }
  return STATE.screens[id];
}

export function boxToRect(svf: Rectangle, box: ScratchpadBox): Rectangle {
  return {
    x: Math.round(svf.x + svf.width * box.x),
    y: Math.round(svf.y + svf.height * box.y),
    width: Math.max(160, Math.round(svf.width * box.w)),
    height: Math.max(120, Math.round(svf.height * box.h)),
  };
}

export function applyMonitorPadding(rect: Rectangle, pad?: MonitorPadding | null): Rectangle {
  if (!pad) return rect;
  const top = Math.max(0, Math.round(pad.top || 0));
  const right = Math.max(0, Math.round(pad.right || 0));
  const bottom = Math.max(0, Math.round(pad.bottom || 0));
  const left = Math.max(0, Math.round(pad.left || 0));
  if (top === 0 && right === 0 && bottom === 0 && left === 0) return rect;

  const maxHoriz = Math.max(0, rect.width - 200);
  const maxVert = Math.max(0, rect.height - 140);
  const scaleX = left + right > maxHoriz && left + right > 0 ? maxHoriz / (left + right) : 1;
  const scaleY = top + bottom > maxVert && top + bottom > 0 ? maxVert / (top + bottom) : 1;
  const effLeft = Math.round(left * scaleX);
  const effRight = Math.round(right * scaleX);
  const effTop = Math.round(top * scaleY);
  const effBottom = Math.round(bottom * scaleY);

  return {
    x: rect.x + effLeft,
    y: rect.y + effTop,
    width: Math.max(200, rect.width - effLeft - effRight),
    height: Math.max(140, rect.height - effTop - effBottom),
  };
}

export function isVirtualMonitorActiveForCurrentWs(
  vm: VirtualMonitor,
  screenState: ScreenState
): boolean {
  if (!vm.visible) return false;
  if (vm.boundWsIndex !== undefined && vm.boundWsIndex !== null) {
    return vm.boundWsIndex === screenState.activeWsIndex;
  }
  return true;
}

function pruneMonitorTreeForActive(
  node: LayoutNode | null,
  activeVmIds: Set<string>
): LayoutNode | null {
  if (!node) return null;
  if (node.type === 'frame') {
    return node.id === 'physical' || activeVmIds.has(node.id) ? node : null;
  }
  const first = pruneMonitorTreeForActive(node.first, activeVmIds);
  const second = pruneMonitorTreeForActive(node.second, activeVmIds);
  if (!first && !second) return null;
  if (!first) return second;
  if (!second) return first;
  return { ...node, first, second };
}

function computeMonitorTreeUnitBoxes(
  node: LayoutNode,
  box: ScratchpadBox,
  out: Record<string, ScratchpadBox>
): void {
  if (node.type === 'frame') {
    out[node.id] = box;
    return;
  }
  const ratio = Math.min(0.85, Math.max(0.15, node.ratio || 0.5));
  if (node.dir === 'v') {
    const w1 = box.w * ratio;
    computeMonitorTreeUnitBoxes(node.first, { x: box.x, y: box.y, w: w1, h: box.h }, out);
    computeMonitorTreeUnitBoxes(node.second, { x: box.x + w1, y: box.y, w: box.w - w1, h: box.h }, out);
  } else {
    const h1 = box.h * ratio;
    computeMonitorTreeUnitBoxes(node.first, { x: box.x, y: box.y, w: box.w, h: h1 }, out);
    computeMonitorTreeUnitBoxes(node.second, { x: box.x, y: box.y + h1, w: box.w, h: box.h - h1 }, out);
  }
}

/**
 * Computes effective monitor boxes for the currently active workspace, dynamically
 * pruning any tag-bound VMs that belong to other workspaces so Physical (and any
 * remaining active VMs) automatically expand to fill the freed space.
 */
export function getEffectiveMonitorBoxes(screenState: ScreenState): {
  physicalBox: ScratchpadBox | null;
  vmBoxes: Record<string, ScratchpadBox>;
} {
  if (!screenState.monitorTree) {
    return { physicalBox: screenState.physicalBox, vmBoxes: {} };
  }
  const activeVmIds = new Set(
    screenState.virtualMonitors
      .filter((v) => isVirtualMonitorActiveForCurrentWs(v, screenState))
      .map((v) => v.id)
  );
  const pruned = pruneMonitorTreeForActive(screenState.monitorTree, activeVmIds);
  if (!pruned || (pruned.type === 'frame' && pruned.id === 'physical')) {
    return { physicalBox: null, vmBoxes: {} };
  }
  const boxes: Record<string, ScratchpadBox> = {};
  computeMonitorTreeUnitBoxes(pruned, { x: 0, y: 0, w: 1, h: 1 }, boxes);
  const physBox = boxes['physical'] || null;
  delete boxes['physical'];
  return { physicalBox: physBox, vmBoxes: boxes };
}

export function getEffectivePhysicalBounds(
  screenState: ScreenState,
  svf: Rectangle,
  scr?: Screen
): Rectangle {
  const { physicalBox } = getEffectiveMonitorBoxes(screenState);
  const rawPad = screenState.physicalPad;
  // In fakeNotionWM + live desktopBg mode, the 18px status bar moves to the bottom:
  // reclaim top bar padding and reserve 18px (DPI-scaled on Windows) at the bottom without mutating saved herbstluftwm padding.
  const bottomBarH =
    STATE.fakeNotionWM && STATE.desktopBg
      ? Math.ceil(18 * (scr ? getScreenScale(scr) : getScreenScaleById(screenState.screenId)))
      : 0;
  const effectivePad: MonitorPadding | undefined =
    STATE.fakeNotionWM && STATE.desktopBg
      ? {
          top: 0,
          right: rawPad?.right || 0,
          bottom: Math.max(bottomBarH, rawPad?.bottom || 0),
          left: rawPad?.left || 0,
        }
      : rawPad;
  return applyMonitorPadding(physicalBox ? boxToRect(svf, physicalBox) : svf, effectivePad);
}

export function getEffectiveVmBounds(
  screenState: ScreenState,
  vm: VirtualMonitor,
  svf: Rectangle
): Rectangle {
  const { vmBoxes } = getEffectiveMonitorBoxes(screenState);
  const box = vmBoxes[vm.id] || vm.box;
  return applyMonitorPadding(boxToRect(svf, box), vm.pad);
}

export function getFocusedVirtualMonitor(screenState: ScreenState): VirtualMonitor | null {
  if (!screenState.activeVirtualMonitorId) return null;
  const vm = screenState.virtualMonitors.find(
    (v) => v.id === screenState.activeVirtualMonitorId && isVirtualMonitorActiveForCurrentWs(v, screenState)
  );
  if (!vm) {
    screenState.activeVirtualMonitorId = null;
    return null;
  }
  return vm;
}

export function getActiveWorkspace(screenState: ScreenState): WorkspaceState {
  const vm = getFocusedVirtualMonitor(screenState);
  if (vm && screenState.workspaces[vm.wsIndex]) {
    return screenState.workspaces[vm.wsIndex];
  }
  return screenState.workspaces[screenState.activeWsIndex];
}

export function getVisibleWorkspaceIndices(screenState: ScreenState): Set<number> {
  const set = new Set<number>([screenState.activeWsIndex]);
  for (const vm of screenState.virtualMonitors) {
    if (isVirtualMonitorActiveForCurrentWs(vm, screenState)) set.add(vm.wsIndex);
  }
  return set;
}

/**
 * Resolves the authoritative focused window hash synchronously, preferring the
 * most recently recorded focus target while `isEventGuarded()` is active so
 * keyboard focus hops don't read a stale pre-activation `Window.focused()`.
 */
export function getEffectiveFocusedHash(): number | null {
  if (STATE.armedEmptyFrame) return null;
  let osFocusedHash: number | null = null;
  try {
    const fw = Window.focused();
    if (fw) osFocusedHash = Number(fw.hash()) || null;
  } catch (e) {}
  const historyTop = STATE.focusHistory.length > 0 ? STATE.focusHistory[0] : null;
  if (isEventGuarded() && historyTop && STATE.windows[historyTop]?.win && !STATE.parked.has(historyTop)) {
    return historyTop;
  }
  return osFocusedHash;
}

export function getWindowLiveOrLastRect(winHash: number | null | undefined): Rectangle | null {
  if (winHash === null || winHash === undefined) return null;
  const meta = STATE.windows[winHash];
  if (!meta) return null;
  if (meta.lastAppliedRect && meta.lastAppliedRect.width >= 40 && meta.lastAppliedRect.height >= 40) {
    return meta.lastAppliedRect;
  }
  if (meta.floatRect && meta.floatRect.width >= 40 && meta.floatRect.height >= 40) {
    return meta.floatRect;
  }
  if (meta.win) {
    try {
      const f = meta.win.frame();
      if (f && f.width >= 40 && f.height >= 40) return f;
    } catch (e) {}
  }
  return null;
}

export function isRectSignificantlyOccludedBy(
  inner: Rectangle | null | undefined,
  occluder: Rectangle | null | undefined
): boolean {
  if (!inner || !occluder || inner.width <= 0 || inner.height <= 0) return false;
  const ix0 = Math.max(inner.x, occluder.x);
  const iy0 = Math.max(inner.y, occluder.y);
  const ix1 = Math.min(inner.x + inner.width, occluder.x + occluder.width);
  const iy1 = Math.min(inner.y + inner.height, occluder.y + occluder.height);
  if (ix1 <= ix0 || iy1 <= iy0) return false;
  const overlapArea = (ix1 - ix0) * (iy1 - iy0);
  const innerArea = inner.width * inner.height;
  return overlapArea / Math.max(1, innerArea) >= 0.45;
}

export function getFloatingFrameDisplayRect(ff: FrameNode): Rectangle | null {
  if (ff.tabs.length > 0) {
    const ah = ff.tabs[Math.max(0, Math.min(ff.activeTab, ff.tabs.length - 1))];
    const meta = ah ? STATE.windows[ah] : null;
    if (meta && STATE.pseudotiled.has(ah) && meta.pseudoFloatRect) {
      return meta.pseudoFloatRect;
    }
    if (meta && meta.win && !STATE.parked.has(ah)) {
      try {
        const live = meta.win.frame();
        if (live && live.width >= 40 && live.height >= 40) return live;
      } catch (e) {}
    }
    if (meta?.floatRect && meta.floatRect.width >= 40 && meta.floatRect.height >= 40) {
      return meta.floatRect;
    }
  }
  return ff.floatRect || null;
}

export interface TiledOccluderInfo {
  hash: number;
  rank: number;
  rect: Rectangle;
}

/**
 * Collects visible non-parked tiled window rects + focusHistory ranks across visible
 * non-floating workspaces on `screenState` to determine accurate z-order occlusion.
 */
export function getVisibleTiledOccluders(
  screenState: ScreenState,
  visWs: Set<number>,
  focusedHash: number | null
): TiledOccluderInfo[] {
  const out: TiledOccluderInfo[] = [];
  const collectRoot = (node: LayoutNode | null | undefined) => {
    if (!node) return;
    if (node.type === 'frame') {
      if (node.tabs.length === 0) return;
      const algo = node.layout || 'vertical';
      const indices =
        algo === 'max'
          ? [Math.max(0, Math.min(node.activeTab, node.tabs.length - 1))]
          : node.tabs.map((_, i) => i);
      for (const idx of indices) {
        const th = node.tabs[idx];
        if (!th || STATE.parked.has(th)) continue;
        const rect = getWindowLiveOrLastRect(th);
        if (!rect) continue;
        const histIdx = STATE.focusHistory.indexOf(th);
        const rank = th === focusedHash ? -1 : histIdx === -1 ? 999999 : histIdx;
        out.push({ hash: th, rank, rect });
      }
      return;
    }
    collectRoot(node.first);
    collectRoot(node.second);
  };
  for (const wsIdx of visWs) {
    const ws = screenState.workspaces[wsIdx];
    if (!ws || ws.floating) continue;
    collectRoot(ws.root);
  }
  return out;
}

/**
 * Returns true if a non-focused floating window/frame sits behind a more-recently-focused
 * visible tiled window that covers at least 45% of its area.
 */
export function isOverlayFloatOccluded(
  itemHash: number | null,
  itemRect: Rectangle | null | undefined,
  focusedHash: number | null,
  tiledOccluders: TiledOccluderInfo[]
): boolean {
  if (!itemRect || itemHash === null) return false;
  if (focusedHash !== null && itemHash === focusedHash) return false;
  const fHist = STATE.focusHistory.indexOf(itemHash);
  const fRank = fHist === -1 ? 999999 : fHist;
  for (const occ of tiledOccluders) {
    if (occ.rank < fRank && isRectSignificantlyOccludedBy(itemRect, occ.rect)) {
      return true;
    }
  }
  return false;
}

/**
 * True whenever Scratchpad or any unoccluded floating window / floating frame (overlay header)
 * is visible on this screen, in which case tiling headers are hidden cleanly.
 */
export function hasVisibleOverlayHeaderForScreen(
  screenState: ScreenState | null | undefined,
  visibleWsIndices?: Set<number>
): boolean {
  if (!screenState) return false;
  if (screenState.scratchpad.visible) return true;

  const visWs = visibleWsIndices || getVisibleWorkspaceIndices(screenState);
  const focusedHash = getEffectiveFocusedHash();
  const tiledOccluders = getVisibleTiledOccluders(screenState, visWs, focusedHash);
  const groupedHashes = new Set<number>();

  const hasNonEmptyFloat = (ws: WorkspaceState | undefined): boolean => {
    if (!ws) return false;
    for (const ff of getContainerFloatingFrames(ws)) {
      for (const h of ff.tabs) groupedHashes.add(h);
      if (ff.tabs.length === 0) continue;
      if (focusedHash !== null && ff.tabs.includes(focusedHash)) return true;
      const ah = ff.tabs[Math.max(0, Math.min(ff.activeTab, ff.tabs.length - 1))] ?? null;
      if (isOverlayFloatOccluded(ah, getFloatingFrameDisplayRect(ff), focusedHash, tiledOccluders)) {
        continue;
      }
      return true;
    }
    return false;
  };

  if (hasNonEmptyFloat(screenState.workspaces[screenState.activeWsIndex])) return true;
  for (const wsIdx of visWs) {
    if (wsIdx === screenState.activeWsIndex) continue;
    if (hasNonEmptyFloat(screenState.workspaces[wsIdx])) return true;
  }

  if (STATE.floating.size > 0) {
    for (const h of STATE.floating) {
      if (groupedHashes.has(h)) continue;
      const meta = STATE.windows[h];
      if (!meta || !meta.win) continue;
      const lp = meta.lastPlacement;
      if (lp && lp.screenId && lp.screenId !== screenState.screenId) continue;
      const isPinned = STATE.pinnedWindows.has(h);
      const isVis = isPinned
        ? true
        : lp
        ? lp.isScratchpad
          ? screenState.scratchpad.visible
          : visWs.has(lp.wsIndex)
        : true;
      if (!isVis) continue;
      const floatRect = meta.floatRect || getWindowLiveOrLastRect(h);
      if (isOverlayFloatOccluded(h, floatRect, focusedHash, tiledOccluders)) continue;
      return true;
    }
  }
  return false;
}

export function ensureContainerFloatingFrames(
  container: Pick<WorkspaceState, 'floatingFrames'> | Pick<ScratchpadState, 'floatingFrames'> | null | undefined
): FrameNode[] {
  if (!container) return [];
  if (!container.floatingFrames) container.floatingFrames = [];
  return container.floatingFrames;
}

export function getContainerFloatingFrames(
  container: Pick<WorkspaceState, 'floatingFrames'> | Pick<ScratchpadState, 'floatingFrames'> | null | undefined
): FrameNode[] {
  return container && Array.isArray(container.floatingFrames) ? container.floatingFrames : [];
}

export function getContextFloatingFrames(ctx: {
  isScratchpad: boolean;
  screenState: ScreenState;
  workspace?: WorkspaceState;
}): FrameNode[] {
  return ctx.isScratchpad
    ? getContainerFloatingFrames(ctx.screenState.scratchpad)
    : getContainerFloatingFrames(ctx.workspace);
}

export function ensureContextFloatingFrames(ctx: {
  isScratchpad: boolean;
  screenState: ScreenState;
  workspace?: WorkspaceState;
}): FrameNode[] {
  return ctx.isScratchpad
    ? ensureContainerFloatingFrames(ctx.screenState.scratchpad)
    : ensureContainerFloatingFrames(ctx.workspace);
}

export function createFloatingFrameNode(rect: Rectangle, initialHash?: number): FrameNode {
  return {
    id: nextNodeId('FF'),
    type: 'frame',
    tabs: initialHash !== undefined ? [initialHash] : [],
    activeTab: 0,
    tabScrollOffset: 0,
    maxH: false,
    maxV: false,
    layout: 'max',
    isFloating: true,
    floatRect: { ...rect },
  };
}

export function getActiveTreeContext(screen?: Screen): TreeContext {
  const scr = (screen || currentScreen())!;
  const ss = getScreenState(scr)!;
  const svf = scr.flippedVisibleFrame();

  if (ss.scratchpad.visible && ss.scratchpad.focused) {
    return {
      isScratchpad: true,
      screen: scr,
      screenState: ss,
      bounds: boxToRect(svf, ss.scratchpad.box),
      get root(): LayoutNode {
        return ss.scratchpad.root;
      },
      set root(val: LayoutNode) {
        ss.scratchpad.root = val;
      },
      get activeFrameId(): string {
        return ss.scratchpad.activeFrameId;
      },
      set activeFrameId(val: string) {
        ss.scratchpad.activeFrameId = val;
      },
      get activeFloatingFrameId(): string | null {
        return ss.scratchpad.activeFloatingFrameId || null;
      },
      set activeFloatingFrameId(val: string | null) {
        ss.scratchpad.activeFloatingFrameId = val;
      },
    };
  }

  const vm = getFocusedVirtualMonitor(ss);
  if (vm && ss.workspaces[vm.wsIndex]) {
    const ws = ss.workspaces[vm.wsIndex];
    return {
      isScratchpad: false,
      virtualMonitor: vm,
      screen: scr,
      screenState: ss,
      workspace: ws,
      bounds: getEffectiveVmBounds(ss, vm, svf),
      get root(): LayoutNode {
        return ws.root;
      },
      set root(val: LayoutNode) {
        ws.root = val;
      },
      get activeFrameId(): string {
        return ws.activeFrameId;
      },
      set activeFrameId(val: string) {
        ws.activeFrameId = val;
      },
      get activeFloatingFrameId(): string | null {
        return ws.activeFloatingFrameId || null;
      },
      set activeFloatingFrameId(val: string | null) {
        ws.activeFloatingFrameId = val;
      },
    };
  }

  const ws = ss.workspaces[ss.activeWsIndex];
  const bounds = getEffectivePhysicalBounds(ss, svf);
  return {
    isScratchpad: false,
    screen: scr,
    screenState: ss,
    workspace: ws,
    bounds,
    get root(): LayoutNode {
      return ws.root;
    },
    set root(val: LayoutNode) {
      ws.root = val;
    },
    get activeFrameId(): string {
      return ws.activeFrameId;
    },
    set activeFrameId(val: string) {
      ws.activeFrameId = val;
    },
    get activeFloatingFrameId(): string | null {
      return ws.activeFloatingFrameId || null;
    },
    set activeFloatingFrameId(val: string | null) {
      ws.activeFloatingFrameId = val;
    },
  };
}
