import { CONFIG } from './config';
import type {
  FrameNode,
  LayoutNode,
  ScratchpadBox,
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
    layout: STATE && STATE.wmMode === 'herbstluftwm' ? 'vertical' : 'max',
  };
}

export function createDefaultWorkspaceTree(): LayoutNode {
  if (STATE && STATE.wmMode === 'herbstluftwm') {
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
  wmMode: 'herbstluftwm',
  hotkeysPassthrough: false,
  managedKeys: [],
  masterKeys: [],
  hudVisible: true,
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
  restoreProgress: null,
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
  if (!h || !STATE.windows[h] || !STATE.windows[h].win) return;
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

export function getFocusedVirtualMonitor(screenState: ScreenState): VirtualMonitor | null {
  if (!screenState.activeVirtualMonitorId) return null;
  const vm = screenState.virtualMonitors.find(
    (v) => v.id === screenState.activeVirtualMonitorId && v.visible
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
    if (vm.visible) set.add(vm.wsIndex);
  }
  return set;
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
      bounds: boxToRect(svf, vm.box),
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
    };
  }

  const ws = ss.workspaces[ss.activeWsIndex];
  const bounds = ss.physicalBox ? boxToRect(svf, ss.physicalBox) : svf;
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
  };
}
