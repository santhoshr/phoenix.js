import { CONFIG } from './config';
import { getScreenScale, getScreenScaleById, isLinux, isWindows } from './platform';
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
  bgWallpaper: false,
  winosAppbar: true,
  hlwmTheme: 'default',
  fnwmTheme: 'newviolet',
  dynamicThemeSource: 'auto',
  dynamicAccentHex: '#345f0c',
  dynamicIsDark: true,
  headerType: isLinux() ? 'top_bar_active' : 'hud_bar',
  headerTypeExplicit: false,
  titleWhen: 'always',
  floatPlacement: 'client',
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
  lastWorkspaceSwitchAt: 0,
  urgent: new Map(),
  demandAutoJump: new Set(['activate']),
  debugTopics: new Set(),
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
  shellHistory: [],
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

export function isMsplitHeaderType(ht: string): boolean {
  return ht.endsWith('_msplit');
}

export function baseHeaderType(ht: string): string {
  return ht.endsWith('_msplit') ? ht.slice(0, -'_msplit'.length) : ht;
}

export function isFloatingBandHeaderType(ht: string): boolean {
  const base = baseHeaderType(ht);
  return base === 'top_bar_floating_above' || base === 'top_bar_floating_below';
}

export function isLayeredTopBarHeaderType(ht: string): boolean {
  const base = baseHeaderType(ht);
  return base === 'top_bar_overwrite' || isFloatingBandHeaderType(base);
}

function getTopChromeHeight(screenState: ScreenState, svf: Rectangle, scr?: Screen): number {
  // On Windows, TopBarForm anchors to monitorWorkArea.Top (svf.y), not full.y,
  // so the entire bar always occupies work-area space regardless of taskbar edge.
  if (isWindows()) return 0;
  let chromeH = 24;
  try {
    const full = scr
      ? scr.flippedFrame()
      : Screen.all().find((s) => s.identifier() === screenState.screenId)?.flippedFrame();
    if (full) chromeH = Math.max(0, svf.y - full.y);
  } catch (e) {}
  return chromeH;
}

function computeNotionTopReservation(
  screenState: ScreenState,
  svf: Rectangle,
  scale: number,
  scr?: Screen
): number {
  if (!STATE.fakeNotionWM) return 0;
  if (isWindows() && STATE.winosAppbar && STATE.desktopBg) return 0;
  const rawPad = screenState.physicalPad;
  const headerTop = Math.max(0, Math.round(rawPad?.headerTop || 0));
  const headerBottom = Math.max(0, Math.round(rawPad?.headerBottom || 0));
  const headerTopScaled = headerTop > 0 ? Math.ceil(headerTop * scale) : 0;
  // Layered top-bar header modes render tiling (and floating) headers in the top bar
  // instead of per-frame strips: reserve any portion extending past the menu bar
  // into client space so client title bars never slide under it.
  let topBandOverlap = 0;
  if (STATE.desktopBg && isLayeredTopBarHeaderType(STATE.headerType)) {
    const rows = isFloatingBandHeaderType(STATE.headerType) ? 2 : 1;
    const rowH = Math.max(16, Math.ceil(18 * scale));
    const headerBottomScaled = headerBottom > 0 ? Math.ceil(headerBottom * scale) : 0;
    const bandH = rows * rowH + headerTopScaled + headerBottomScaled;
    const chromeH = getTopChromeHeight(screenState, svf, scr);
    topBandOverlap = Math.max(0, bandH - chromeH);
  }
  return Math.max(topBandOverlap, headerTopScaled);
}

function computeHlwmTopBarReservation(
  screenState: ScreenState,
  svf: Rectangle,
  scale: number,
  scr?: Screen
): number {
  if (STATE.fakeNotionWM || !STATE.desktopBg) return 0;
  if (isWindows() && STATE.winosAppbar) return 0;
  const rawPad = screenState.physicalPad;
  const barTop = Math.max(0, Math.round(rawPad?.barTop || 0));
  const barBottom = Math.max(0, Math.round(rawPad?.barBottom || 0));
  const rowH = Math.max(16, Math.ceil(18 * scale));
  const barExtra =
    (barTop > 0 ? Math.ceil(barTop * scale) : 0) +
    (barBottom > 0 ? Math.ceil(barBottom * scale) : 0);
  const chromeH = getTopChromeHeight(screenState, svf, scr);
  return Math.max(0, rowH + barExtra - chromeH);
}

export function getEffectivePhysicalBounds(
  screenState: ScreenState,
  svf: Rectangle,
  scr?: Screen
): Rectangle {
  const { physicalBox } = getEffectiveMonitorBoxes(screenState);
  const rawPad = screenState.physicalPad;
  const scale = scr ? getScreenScale(scr) : getScreenScaleById(screenState.screenId);
  const winAppbarActive = isWindows() && STATE.winosAppbar && STATE.desktopBg;
  const barTop = Math.max(0, Math.round(rawPad?.barTop || 0));
  const barBottom = Math.max(0, Math.round(rawPad?.barBottom || 0));
  const barExtra = winAppbarActive
    ? 0
    : (barTop > 0 ? Math.ceil(barTop * scale) : 0) +
      (barBottom > 0 ? Math.ceil(barBottom * scale) : 0);
  // In fakeNotionWM + live desktopBg mode, the 18px status bar moves to the bottom:
  // reclaim top bar padding and reserve 18px (DPI-scaled on Windows) at the bottom without mutating saved herbstluftwm padding.
  const bottomBarH =
    STATE.fakeNotionWM && STATE.desktopBg && !winAppbarActive
      ? Math.max(16, Math.ceil(18 * scale))
      : 0;
  const notionTop = computeNotionTopReservation(screenState, svf, scale, scr);
  const hlwmTopBar = computeHlwmTopBarReservation(screenState, svf, scale, scr);
  const hlwmTop = Math.max(hlwmTopBar, (rawPad?.top || 0) + barExtra);
  const effectivePad: MonitorPadding | undefined =
    STATE.fakeNotionWM && STATE.desktopBg
      ? {
          top: notionTop,
          right: rawPad?.right || 0,
          bottom: Math.max(bottomBarH, rawPad?.bottom || 0) + barExtra,
          left: rawPad?.left || 0,
        }
      : STATE.fakeNotionWM && notionTop > (rawPad?.top || 0)
      ? {
          top: notionTop,
          right: rawPad?.right || 0,
          bottom: rawPad?.bottom || 0,
          left: rawPad?.left || 0,
        }
      : !STATE.fakeNotionWM && hlwmTop > (rawPad?.top || 0)
      ? {
          top: hlwmTop,
          right: rawPad?.right || 0,
          bottom: rawPad?.bottom || 0,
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
  let pad = vm.pad;
  if (box.y <= 0.001) {
    const scale = getScreenScaleById(screenState.screenId);
    const minTop = STATE.fakeNotionWM
      ? computeNotionTopReservation(screenState, svf, scale)
      : computeHlwmTopBarReservation(screenState, svf, scale);
    if (minTop > (pad?.top || 0)) {
      pad = {
        top: minTop,
        right: pad?.right || 0,
        bottom: pad?.bottom || 0,
        left: pad?.left || 0,
      };
    }
  }
  return applyMonitorPadding(boxToRect(svf, box), pad);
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

export function isFocusedOverlayActiveOnScreen(
  screenState: ScreenState,
  visWs: Set<number>,
  focusedHash: number | null
): boolean {
  if (screenState.scratchpad.visible) return true;

  const activeWs = getActiveWorkspace(screenState);
  const activeFloatId = activeWs ? activeWs.activeFloatingFrameId || null : null;
  const activeFfValid = Boolean(
    activeWs &&
      activeFloatId &&
      getContainerFloatingFrames(activeWs).some((ff) => ff.id === activeFloatId && ff.tabs.length > 0)
  );

  // Empty active tiled frame (armed or after closing last client) means user is on tiling layer,
  // even though macOS Window.focused() has no NSWindow to move away from the previous float.
  const findLeaf = (node: LayoutNode | null | undefined, id: string): FrameNode | null => {
    if (!node) return null;
    if (node.type === 'frame') return node.id === id ? node : null;
    return findLeaf(node.first, id) || findLeaf(node.second, id);
  };
  const activeTiledFrame = activeWs ? findLeaf(activeWs.root, activeWs.activeFrameId) : null;
  const tiledEmptyActive = Boolean(
    !activeFfValid &&
      (STATE.armedEmptyFrame || (activeTiledFrame && activeTiledFrame.tabs.length === 0))
  );
  if (tiledEmptyActive) return false;

  if (activeFfValid) return true;
  if (focusedHash === null) return false;
  if (STATE.floating.has(focusedHash)) return true;
  for (const wsIdx of visWs) {
    const w = screenState.workspaces[wsIdx];
    if (w && getContainerFloatingFrames(w).some((ff) => ff.tabs.includes(focusedHash))) {
      return true;
    }
  }
  return false;
}

/**
 * True whenever Scratchpad or a focused floating window / floating frame (overlay header)
 * is active on this screen, in which case tiling headers are hidden cleanly.
 */
export function hasVisibleOverlayHeaderForScreen(
  screenState: ScreenState | null | undefined,
  visibleWsIndices?: Set<number>
): boolean {
  if (!screenState) return false;
  if (screenState.scratchpad.visible) return true;

  const visWs = visibleWsIndices || getVisibleWorkspaceIndices(screenState);
  const focusedHash = getEffectiveFocusedHash();
  return isFocusedOverlayActiveOnScreen(screenState, visWs, focusedHash);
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
