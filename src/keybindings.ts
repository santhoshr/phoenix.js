import { lockScreen, quitHost, runShell, sleepDisplays } from './platform';
import {
  attachTaggedWindowsToActiveFrame,
  clearAllTags,
  createRootFrame,
  cycleFrameFocus,
  destroyActiveFrame,
  getActiveContextWindow,
  jumpToNextUrgent,
  moveFocusedWindowToOrFromScratchpad,
  moveTabInActiveFrame,
  notionCycleHorizontalOrTopLevel,
  notionCycleVerticalSubLevel,
  scrollActiveFrameTabs,
  splitActiveFrame,
  switchTabInActiveFrame,
  geomTileRestoreFocusedWindow,
  restoreWindowToOriginalSize,
  tileRestoreFocusedWindow,
  toggleFloatFocusedWindow,
  toggleMaximizeFrameDirection,
  toggleScratchpad,
  toggleShadeFocusedWindow,
  toggleTagFocusedWindow,
} from './actions';
import { dlog, fmtWin } from './debug';
import {
  ALTMETA_LABEL,
  CONFIG,
  DEFAULT_ALTMETA,
  DEFAULT_META,
  KEY_CONFIG,
  META_LABEL,
  setMetaModifiers,
} from './config';
import {
  fnwmSetHeaderPadding,
  hlwmAdjustGap,
  hlwmSetMonitorPadding,
  centerFocusedWindow,
  hlwmApplyLayoutPreset,
  hlwmCloseAndRemove,
  hlwmCloseOrKill,
  hlwmCloseOrRemove,
  hlwmCycle,
  hlwmCycleAllWindows,
  hlwmCycleFramePseudotile,
  hlwmCycleLayout,
  hlwmFastStrip,
  hlwmFlipRatio,
  hlwmFocusDirection,
  hlwmFocusEdge,
  hlwmMergeWorkspace,
  hlwmMinimizeFocusedWindow,
  hlwmMirrorTree,
  hlwmMoveFocusedWindowToWorkspace,
  hlwmMoveWindowToWorkspaceAndFollow,
  hlwmNudgeFloatingWindow,
  hlwmResizeDirection,
  hlwmRotateTree,
  hlwmSetLayout,
  hlwmSetRootRatio,
  hlwmShiftDirection,
  hlwmShiftEdge,
  hlwmSplitAndFocus,
  hlwmSplitExplode,
  hlwmSwapSides,
  resetFocusedSizeOrSplit,
  hlwmToggleExpose,
  hlwmToggleFloatingFocused,
  hlwmTogglePseudotile,
  hlwmToggleWorkspaceFloating,
  hlwmWorkspaceFloatRestore,
  hlwmWorkspaceTileRestore,
  hlwmToggleWorkspaceZoom,
  hlwmToggleZenMode,
  hlwmTransposeTree,
  hlwmUnminimizeFifo,
  hlwmUnminimizeLastWindow,
} from './herbstluftwm';
import { notifyToast, renderFrameTabBars, renderPersistentHUD, syncMacDesktopBgDaemon } from './hud';
import { applyLayout } from './layout';
import {
  enterMonitorLayoutMode,
  enterResizeMode,
  exitMonitorLayoutMode,
  exitResizeMode,
  isManagedKeyInactive,
  syncManagedHotkeysRegistration,
  toggleHotkeysPassthrough,
  togglePauseWindowManagement,
} from './modes';
import {
  restoreAndLaunchWindowAssignments,
  restoreSavedLayout,
  restoreSavedVirtualMonitors,
  restoreWindowAssignments,
  saveCurrentLayout,
} from './persistence';
import {
  closeHelpOverlay,
  launchTerminal,
  queryBindWindowKeybind,
  queryGoToWindow,
  queryPullWindowToActiveFrame,
  querySendWindowToWorkspace,
  queryShellCommand,
  queryVirtualMonitor,
  queryWorkspace,
  showCommandPanel,
  showKeybindingsHelp,
  showRulesPanel,
  switchToAnyLastWindow,
  switchToLastWindowInCurrentSpace,
  switchToPreviousTabInOtherWorkspace,
} from './prompts';
import {
  applyRulesToOpenWindows,
  applyWorkspaceRulesForScratchpad,
  applyWorkspaceRulesForWorkspace,
  execOnTagCommand,
  executeRuleCommand,
  executeUnruleCommand,
  getActiveKeysInactiveForFocusedWindow,
  setRulesAutoApply,
  unapplyRulesFromOpenWindows,
} from './rules';
import {
  STATE,
  boxToRect,
  createDefaultScratchpadTree,
  createDefaultWorkspaceTree,
  createFrameNode,
  currentScreen,
  getActiveWorkspace,
  getEffectivePhysicalBounds,
  getScreenState,
} from './state';
import { getLeafFrames, normalizeFrameTabsAndScroll } from './tree';
import { saveUserPrefs } from './userPrefs';
import { refreshDynamicTheme, syncDynamicThemePoller } from './dynamicTheme';
import {
  DYNAMIC_THEME_SOURCES,
  FNWM_THEMES,
  FNWM_THEME_NAMES,
  HLWM_THEMES,
  HLWM_THEME_NAMES,
  isValidDynamicThemeSource,
  isValidFnwmTheme,
  isValidHlwmTheme,
} from './themes';
import { convertFloatingContainerTabsToFrames } from './windows';
import type { UrgentReason } from './types/wm';
import {
  applyVmLayoutPreset,
  canonicalKeySpec,
  cycleVirtualMonitorsOnScreen,
  parseVimKeySpec,
  shiftWindowToMonitor,
  toggleFloatMon,
  toggleFocusBetweenPhysicalAndLastVM,
  toggleVirtualDualHead,
  virtualizeOrDockCurrentWorkspace,
} from './virtualMonitors';
import {
  cycleWorkspace,
  focusScreen,
  switchToPreviousWorkspaceOrFullScreen,
  switchToWorkspace,
} from './workspaces';
import type { CardinalDirection, FloatPlacementMode, HeaderType, SplitDirection, TitleWhen } from './types/wm';

let lastNonNeverTitleWhen: TitleWhen = 'always';

function toggleTabBarsOrHlwmTitles(): void {
  if (STATE.desktopBg && !STATE.fakeNotionWM && STATE.headerType !== 'hud_bar') {
    if (STATE.titleWhen !== 'never') {
      lastNonNeverTitleWhen = STATE.titleWhen;
      STATE.titleWhen = 'never';
    } else {
      STATE.titleWhen = lastNonNeverTitleWhen || 'always';
    }
    saveUserPrefs();
    const scr = currentScreen();
    if (scr) {
      applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
      renderPersistentHUD(scr);
      renderFrameTabBars(scr);
    } else {
      renderPersistentHUD();
      renderFrameTabBars();
    }
    notifyToast(`Title bars: ${STATE.titleWhen}`, 1.1);
    return;
  }
  CONFIG.SHOW_FRAME_TAB_BARS = !CONFIG.SHOW_FRAME_TAB_BARS;
  saveUserPrefs();
  renderFrameTabBars();
  notifyToast(`Per-frame tab bars: ${CONFIG.SHOW_FRAME_TAB_BARS ? 'ON' : 'OFF'}`, 1.1);
}

let MOD = CONFIG.MOD;
let ALTMOD = CONFIG.ALTMOD;
let CTRLMOD: ModifierKey[] = MOD.includes('ctrl') || MOD.includes('control') ? MOD : ['ctrl', ...MOD];
let CTRLALTMOD: ModifierKey[] = ALTMOD.includes('ctrl') || ALTMOD.includes('control') ? ALTMOD : ['ctrl', ...ALTMOD];

function refreshModifierArrays(): void {
  MOD = CONFIG.MOD;
  ALTMOD = CONFIG.ALTMOD;
  CTRLMOD = MOD.includes('ctrl') || MOD.includes('control') ? MOD : ['ctrl', ...MOD];
  CTRLALTMOD = ALTMOD.includes('ctrl') || ALTMOD.includes('control') ? ALTMOD : ['ctrl', ...ALTMOD];
}

function clearMasterKeys(): void {
  for (const kh of STATE.masterKeys) {
    try {
      kh.disable();
    } catch (e) {}
  }
  STATE.masterKeys = [];
}

interface ManagedBindingDef {
  spec: string;
  key: string;
  mods: ModifierKey[];
  callback: () => void;
  label?: string;
}

let pendingDefaultBindings: ManagedBindingDef[] | null = null;
let lastDefaultBindingsMap = new Map<string, ManagedBindingDef>();

let lastExecutedAction: { label: string; run: () => void } | null = null;
let lastNavAction: { label: string; run: () => void } | null = null;
let isRepeatingAction = false;
const NAV_CALLBACKS = new WeakSet<() => void>();
const NEVER_RECORDED_CALLBACKS = new WeakSet<() => void>();

export const NAV_ACTION_NAMES = new Set<string>([
  'focus',
  'focus-edge',
  'floating-focused',
  'cycle-all',
  'cycle-tab',
  'cycle-frame',
  'cycle',
  'jump-urgent',
  'notion-tab',
  'notion-sub',
  'focus-tab',
  'scroll-tabs',
  'last-win',
  'use-ws',
  'cycle-ws',
  'prev-ws',
  'cycle-monitor',
  'focus-screen',
  'toggle-vm',
]);

export const NON_REPEATABLE_ACTION_NAMES = new Set<string>([
  ...NAV_ACTION_NAMES,
  'goto',
  'help',
  'command-panel',
  'rules-panel',
  'repeat-last',
  'repeat-nav',
  'vm-menu',
  'ws-menu',
  'window-keybind',
  'pause',
  'passthrough',
]);

export function recordLastNavAction(label: string, run: () => void): void {
  if (isRepeatingAction || NEVER_RECORDED_CALLBACKS.has(run)) return;
  lastNavAction = { label, run };
  STATE.lastNavLabel = label;
}

export function recordLastExecutedAction(label: string, run: () => void): void {
  if (isRepeatingAction || NEVER_RECORDED_CALLBACKS.has(run)) return;
  if (NAV_CALLBACKS.has(run)) {
    lastNavAction = { label, run };
    STATE.lastNavLabel = label;
    return;
  }
  lastExecutedAction = { label, run };
  STATE.lastActionLabel = label;
}

export function repeatLastExecutedAction(): void {
  if (!lastExecutedAction) {
    notifyToast('No previous action to repeat', 1.2);
    return;
  }
  isRepeatingAction = true;
  try {
    lastExecutedAction.run();
  } finally {
    isRepeatingAction = false;
  }
}
NEVER_RECORDED_CALLBACKS.add(repeatLastExecutedAction);

export function repeatLastNavAction(): void {
  if (!lastNavAction) {
    notifyToast('No previous navigation command to repeat', 1.2);
    return;
  }
  isRepeatingAction = true;
  try {
    lastNavAction.run();
  } finally {
    isRepeatingAction = false;
  }
}
NEVER_RECORDED_CALLBACKS.add(repeatLastNavAction);

const openHelpHandler = (): void => showKeybindingsHelp(false);
NEVER_RECORDED_CALLBACKS.add(openHelpHandler);

const openCommandPanelHandler = (): void => showCommandPanel();
NEVER_RECORDED_CALLBACKS.add(openCommandPanelHandler);

const openRulesPanelHandler = (): void => showRulesPanel();
NEVER_RECORDED_CALLBACKS.add(openRulesPanelHandler);

function bindNavKey(key: string, modifiers: ModifierKey[], callback: () => void, label?: string): void {
  NAV_CALLBACKS.add(callback);
  bindKey(key, modifiers, callback, label);
}

function bindMetaMenuKey(key: string, modifiers: ModifierKey[], callback: () => void, label?: string): void {
  NEVER_RECORDED_CALLBACKS.add(callback);
  bindKey(key, modifiers, callback, label);
}

/**
 * Registers a managed hotkey (buffered during registerModeKeybindings so user keyOverrides
 * for rebind/add/remove are applied cleanly before instantiating Carbon hotkeys).
 */
export function bindKey(
  key: string,
  modifiers: ModifierKey[],
  callback: () => void,
  label?: string
): void {
  const spec = canonicalKeySpec(key, modifiers);
  if (pendingDefaultBindings) {
    pendingDefaultBindings.push({ spec, key, mods: [...modifiers], callback, label });
    return;
  }
  const actionName = (label || '').split(/\s+/)[0] || '';
  const kh = new Key(key, modifiers, () => {
    if (STATE.wmPaused || STATE.hotkeysPassthrough || STATE.promptModal || STATE.helpSearchModal) return;
    if (isManagedKeyInactive(spec, actionName, getActiveKeysInactiveForFocusedWindow())) return;
    callback();
  });
  (kh as Key & { __spec?: string; __label?: string }).__spec = spec;
  (kh as Key & { __spec?: string; __label?: string }).__label = label || '';
  STATE.managedKeys.push(kh);
}

/**
 * Registers an always-active master hotkey stored in STATE.masterKeys so JSC never GCs it
 * and passthrough/pause mode never disables it.
 */
export function bindMasterKey(key: string, modifiers: ModifierKey[], callback: () => void): Key {
  const kh = new Key(key, modifiers, callback);
  STATE.masterKeys.push(kh);
  return kh;
}

function clearManagedKeys(): void {
  for (const kh of STATE.managedKeys) {
    try {
      kh.disable();
    } catch (e) {}
  }
  STATE.managedKeys = [];
}

function closeActiveWindow(): void {
  const w = getActiveContextWindow();
  dlog('close', () => {
    let osFocused: Window | undefined;
    try {
      osFocused = Window.focused();
    } catch (e) {}
    return `close-cmd target=${fmtWin(w)} osFocused=${fmtWin(osFocused)}`;
  });
  if (w) w.close();
}

function toggleNativeFullScreen(): void {
  let w: Window | undefined;
  try {
    const scr = currentScreen();
    const curSpace = scr ? scr.currentSpace() : undefined;
    if (curSpace && curSpace.isFullScreen()) {
      w = Window.focused();
    }
  } catch (e) {}
  if (!w) w = getActiveContextWindow();
  if (w) w.setFullScreen(!w.isFullScreen());
}

function resetCurrentWorkspaceOrScratchpad(): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;
  if (ss.scratchpad.visible) {
    const sp = ss.scratchpad;
    const allSpHashes = getLeafFrames(sp.root).reduce<number[]>((acc, f) => acc.concat(f.tabs), []);
    const newSpRoot = createDefaultScratchpadTree();
    sp.root = newSpRoot;
    sp.activeFrameId = newSpRoot.id;
    sp.zoomed = false;
    sp.floating = false;
    sp.box = { x: 0.14, y: 0.14, w: 0.72, h: 0.72 };
    allSpHashes.forEach((h) => {
      if (!newSpRoot.tabs.includes(h)) newSpRoot.tabs.push(h);
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    });
    normalizeFrameTabsAndScroll(newSpRoot);
    if (STATE.rulesAutoApply && STATE.workspaceRules.length > 0) {
      applyWorkspaceRulesForScratchpad(scr);
    }
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: sp.focused });
    notifyToast('Reset Scratchpad to default layout', 1.2);
    return;
  }

  const ws = getActiveWorkspace(ss);
  ws.zoomed = false;
  ws.floating = false;
  const allHashes = getLeafFrames(ws.root).reduce<number[]>((acc, f) => {
    for (const h of f.tabs) {
      if (!acc.includes(h)) acc.push(h);
    }
    return acc;
  }, []);

  if (!STATE.fakeNotionWM) {
    const singleFrame = createFrameNode('F');
    singleFrame.layout = 'vertical';
    ws.root = singleFrame;
    ws.activeFrameId = singleFrame.id;
    allHashes.forEach((h) => {
      if (!singleFrame.tabs.includes(h)) singleFrame.tabs.push(h);
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    });
    normalizeFrameTabsAndScroll(singleFrame);
    if (STATE.rulesAutoApply && STATE.workspaceRules.length > 0) {
      applyWorkspaceRulesForWorkspace(scr, ws);
    }
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    notifyToast(`Reset ${ws.name} to hlwm single vertical frame`, 1.2);
    return;
  }

  const newWsRoot = createDefaultWorkspaceTree();
  ws.root = newWsRoot;
  const leaves = getLeafFrames(newWsRoot);
  const firstFrame = leaves[0];
  const secondFrame = leaves[1] || firstFrame;
  ws.activeFrameId = firstFrame.id;
  firstFrame.layout = 'max';
  secondFrame.layout = 'max';
  allHashes.forEach((h, i) => {
    const target = i % 2 === 0 ? firstFrame : secondFrame;
    if (!target.tabs.includes(h)) target.tabs.push(h);
    if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
  });
  normalizeFrameTabsAndScroll(firstFrame);
  if (secondFrame !== firstFrame) normalizeFrameTabsAndScroll(secondFrame);
  if (STATE.rulesAutoApply && STATE.workspaceRules.length > 0) {
    applyWorkspaceRulesForWorkspace(scr, ws);
  }
  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(`Reset ${ws.name} to default 1/2 split`, 1.2);
}

function registerSharedKeybindings(): void {
  // --- Screen, Virtual Monitors & Workspaces (navigation — ignored by repeat-last) ---
  bindNavKey(
    'escape',
    MOD,
    () => {
      if (cycleVirtualMonitorsOnScreen(1)) return;
      const scr = currentScreen();
      if (scr) focusScreen(scr.next());
    },
    'cycle-monitor next'
  );
  bindNavKey(
    'escape',
    ALTMOD,
    () => {
      if (cycleVirtualMonitorsOnScreen(-1)) return;
      const scr = currentScreen();
      if (scr) focusScreen(scr.previous());
    },
    'cycle-monitor prev'
  );

  for (let i = 1; i <= 9; i++) {
    const wsIdx = i - 1;
    bindNavKey(String(i), MOD, () => switchToWorkspace(wsIdx), `use-ws ${i}`);
  }
  bindNavKey('0', MOD, () => switchToWorkspace(9), 'use-ws 10');

  bindNavKey(
    'f1',
    MOD,
    () => {
      const s = Screen.all()[0];
      if (s) focusScreen(s);
    },
    'focus-screen 1'
  );
  bindNavKey(
    'f2',
    MOD,
    () => {
      const s = Screen.all()[1];
      if (s) focusScreen(s);
    },
    'focus-screen 2'
  );
  bindNavKey(
    'f3',
    MOD,
    () => {
      const s = Screen.all()[2];
      if (s) focusScreen(s);
    },
    'focus-screen 3'
  );

  bindNavKey('`', MOD, () => cycleWorkspace(1), 'cycle-ws next');
  bindNavKey('`', ALTMOD, () => cycleWorkspace(-1), 'cycle-ws prev');

  // Restore layouts / Unified Save ALL (layouts, VMs, floating, & window map)
  bindKey('f5', MOD, () => restoreSavedLayout(false), 'restore-layout');
  bindKey('f5', ALTMOD, () => saveCurrentLayout(), 'save-all');

  // Restore/place open windows into saved workspaces & frames / Save common user prefs
  bindKey('f6', MOD, () => restoreWindowAssignments(false), 'restore-windows');
  bindKey(
    'f6',
    ALTMOD,
    () => {
      saveUserPrefs();
      notifyToast(
        `💾 Saved common prefs (META=${META_LABEL}, ${STATE.keyOverrides.length} overrides, ${STATE.windowKeybinds.length} shortcuts, gap ${CONFIG.GAP}px)`,
        1.6
      );
    },
    'save-prefs'
  );

  // Restore + launch closed/unavailable apps into matching workspaces & frames
  bindKey('f7', MOD, () => restoreAndLaunchWindowAssignments(false), 'launch-windows');

  // Virtual Monitors (no mirroring: 1 unique workspace per monitor)
  bindMetaMenuKey('f8', MOD, () => queryVirtualMonitor(), 'vm-menu');
  bindKey('f8', ALTMOD, () => virtualizeOrDockCurrentWorkspace(), 'virtualize');
  bindKey('f8', CTRLMOD, () => enterMonitorLayoutMode(), 'monitor-layout');

  // Query/rename workspace; Reset workspace (or Scratchpad when open)
  bindMetaMenuKey('f9', MOD, () => queryWorkspace(), 'ws-menu');
  bindKey('f9', ALTMOD, () => resetCurrentWorkspaceOrScratchpad(), 'reset-ws');

  // Shared utilities
  bindKey('return', MOD, () => launchTerminal(), 'terminal');
  bindMetaMenuKey('g', MOD, () => queryGoToWindow(), 'goto');
  bindKey('g', ALTMOD, () => queryPullWindowToActiveFrame(), 'pull');
  bindKey('g', CTRLMOD, () => querySendWindowToWorkspace(), 'send-ws');
  bindMetaMenuKey('k', CTRLALTMOD, () => queryBindWindowKeybind(), 'window-keybind');
  bindKey('m', MOD, () => queryShellCommand(), 'shell');
  bindKey('/', MOD, openHelpHandler, 'help');
  bindKey('/', ALTMOD, openCommandPanelHandler, 'command-panel');
  bindKey('/', CTRLMOD, openRulesPanelHandler, 'rules-panel');
  bindKey('.', ALTMOD, repeatLastExecutedAction, 'repeat-last');
  bindKey('.', CTRLMOD, repeatLastNavAction, 'repeat-nav');
  bindKey(
    'u',
    ALTMOD,
    () => {
      STATE.hudVisible = !STATE.hudVisible;
      saveUserPrefs();
      renderPersistentHUD();
    },
    'hud'
  );
  bindKey(
    'b',
    MOD,
    () => {
      toggleTabBarsOrHlwmTitles();
    },
    'tab-bars'
  );

  // Tags & smart close (work in both modes)
  bindKey('t', MOD, () => toggleTagFocusedWindow(), 'tag');
  bindKey('t', ALTMOD, () => clearAllTags(), 'clear-tags');
  bindKey('n', MOD, () => attachTaggedWindowsToActiveFrame(), 'attach-tags');
  bindKey('delete', MOD, () => hlwmCloseOrKill(), 'close-or-kill');
}

function registerNotionWMKeybindings(): void {
  for (let i = 1; i <= 9; i++) {
    const idx = i - 1;
    bindNavKey(
      String(i),
      ALTMOD,
      () => {
        const screens = Screen.all();
        if (screens[idx]) focusScreen(screens[idx]);
      },
      `focus-screen ${i}`
    );
  }

  // Forward / Backward horizontal or top-level circulate (raboof/notion META+Tab / ALTMETA+Tab)
  bindNavKey('tab', MOD, () => notionCycleHorizontalOrTopLevel(1), 'notion-tab next');
  bindNavKey('tab', ALTMOD, () => notionCycleHorizontalOrTopLevel(-1), 'notion-tab prev');

  // Raise focused object
  bindKey(
    'r',
    ALTMOD,
    () => {
      const w = getActiveContextWindow();
      if (w) w.raise();
    },
    'raise'
  );

  // Scratchpad
  bindKey('space', MOD, () => toggleScratchpad(), 'scratchpad');
  bindKey('space', ALTMOD, () => moveFocusedWindowToOrFromScratchpad(), 'scratchpad-move');

  // Client windows
  bindKey(
    'l',
    ALTMOD,
    () =>
      applyLayout(currentScreen(), { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true }),
    'nudge'
  );
  bindKey(
    'c',
    ALTMOD,
    () => {
      const w = getActiveContextWindow();
      if (w && w.app()) w.app().terminate({ force: false });
    },
    'terminate'
  );
  bindKey('c', MOD, () => closeActiveWindow(), 'close');
  bindKey('q', MOD, () => toggleNativeFullScreen(), 'fullscreen');
  bindKey('z', MOD, () => toggleShadeFocusedWindow(), 'shade');
  bindKey('s', ALTMOD, () => toggleShadeFocusedWindow(), 'shade');

  // Frames & Tabs
  bindKey('r', MOD, () => enterResizeMode(), 'resize-mode');
  bindKey('h', MOD, () => toggleMaximizeFrameDirection('v'), 'max-frame h');
  bindKey('v', MOD, () => toggleMaximizeFrameDirection('h'), 'max-frame v');

  bindNavKey('a', MOD, () => switchTabInActiveFrame(0, false), 'focus-tab 1');
  bindNavKey('s', MOD, () => switchTabInActiveFrame(1, false), 'focus-tab 2');
  bindNavKey('d', MOD, () => switchTabInActiveFrame(2, false), 'focus-tab 3');
  bindNavKey('f', MOD, () => switchTabInActiveFrame(3, false), 'focus-tab 4');

  bindNavKey('.', MOD, () => switchTabInActiveFrame(1, true), 'cycle-tab next');
  bindNavKey(',', MOD, () => switchTabInActiveFrame(-1, true), 'cycle-tab prev');

  bindNavKey(']', ALTMOD, () => scrollActiveFrameTabs(1), 'scroll-tabs next');
  bindNavKey('[', ALTMOD, () => scrollActiveFrameTabs(-1), 'scroll-tabs prev');
  bindKey(']', MOD, () => moveTabInActiveFrame(1), 'move-tab next');
  bindKey('[', MOD, () => moveTabInActiveFrame(-1), 'move-tab prev');

  // Tilings (raboof/notion cfg_tiling.lua: META+W/ALTMETA+W down/up, META+I columns, ALTMETA+I rows)
  bindNavKey('w', MOD, () => notionCycleVerticalSubLevel(1), 'notion-sub next');
  bindNavKey('w', ALTMOD, () => notionCycleVerticalSubLevel(-1), 'notion-sub prev');
  bindKey('i', MOD, () => splitActiveFrame('v'), 'split v');
  bindKey('i', ALTMOD, () => splitActiveFrame('h'), 'split h');
  bindKey('x', MOD, () => destroyActiveFrame(), 'remove');
  bindKey('x', ALTMOD, () => createRootFrame(), 'create-frame');
  bindKey('b', ALTMOD, () => createRootFrame(), 'create-frame');
  bindKey('n', ALTMOD, () => queryPullWindowToActiveFrame(), 'pull');

  // Utilities
  bindNavKey('o', MOD, () => jumpToNextUrgent(), 'jump-urgent');
  bindKey('j', MOD, () => queryShellCommand(), 'shell');
  bindKey(
    'l',
    MOD,
    () => {
      lockScreen();
    },
    'lock-screen'
  );
  bindKey('d', ALTMOD, () => toggleFloatFocusedWindow(), 'float');
}

function registerHerbstluftWMKeybindings(): void {
  // Move focused window to workspace 1..10 (ALTMETA + 1..9, 0 -> move_index)
  for (let i = 1; i <= 9; i++) {
    const wsIdx = i - 1;
    bindKey(String(i), ALTMOD, () => hlwmMoveFocusedWindowToWorkspace(wsIdx), `move-ws ${i}`);
  }
  bindKey('0', ALTMOD, () => hlwmMoveFocusedWindowToWorkspace(9), 'move-ws 10');

  // Directional focus: META + H/J/K/L & META + Arrows (navigation — ignored by repeat-last)
  bindNavKey('h', MOD, () => hlwmFocusDirection('left'), 'focus left');
  bindNavKey('j', MOD, () => hlwmFocusDirection('down'), 'focus down');
  bindNavKey('k', MOD, () => hlwmFocusDirection('up'), 'focus up');
  bindNavKey('l', MOD, () => hlwmFocusDirection('right'), 'focus right');
  bindNavKey('left', MOD, () => hlwmFocusDirection('left'), 'focus left');
  bindNavKey('down', MOD, () => hlwmFocusDirection('down'), 'focus down');
  bindNavKey('up', MOD, () => hlwmFocusDirection('up'), 'focus up');
  bindNavKey('right', MOD, () => hlwmFocusDirection('right'), 'focus right');

  // Directional shift: ALTMETA + H/J/K/L & ALTMETA + Arrows
  bindKey('h', ALTMOD, () => hlwmShiftDirection('left'), 'shift left');
  bindKey('j', ALTMOD, () => hlwmShiftDirection('down'), 'shift down');
  bindKey('k', ALTMOD, () => hlwmShiftDirection('up'), 'shift up');
  bindKey('l', ALTMOD, () => hlwmShiftDirection('right'), 'shift right');
  bindKey('left', ALTMOD, () => hlwmShiftDirection('left'), 'shift left');
  bindKey('down', ALTMOD, () => hlwmShiftDirection('down'), 'shift down');
  bindKey('up', ALTMOD, () => hlwmShiftDirection('up'), 'shift up');
  bindKey('right', ALTMOD, () => hlwmShiftDirection('right'), 'shift right');

  // Direct directional resize: CTRL+META + H/J/K/L & Arrows
  bindKey('h', CTRLMOD, () => hlwmResizeDirection('left'), 'resize left');
  bindKey('j', CTRLMOD, () => hlwmResizeDirection('down'), 'resize down');
  bindKey('k', CTRLMOD, () => hlwmResizeDirection('up'), 'resize up');
  bindKey('l', CTRLMOD, () => hlwmResizeDirection('right'), 'resize right');
  bindKey('left', CTRLMOD, () => hlwmResizeDirection('left'), 'resize left');
  bindKey('down', CTRLMOD, () => hlwmResizeDirection('down'), 'resize down');
  bindKey('up', CTRLMOD, () => hlwmResizeDirection('up'), 'resize up');
  bindKey('right', CTRLMOD, () => hlwmResizeDirection('right'), 'resize right');

  // Frame splits & remove (hlwm autostart: u=bottom, o=right, r=remove, Ctrl+Space / ALTMETA+O = explode)
  bindKey('u', MOD, () => splitActiveFrame('h'), 'split h');
  bindKey('o', MOD, () => splitActiveFrame('v'), 'split v');
  bindKey('o', ALTMOD, () => hlwmSplitExplode(), 'explode');
  bindKey('space', CTRLMOD, () => hlwmSplitExplode(), 'explode');
  bindKey('r', MOD, () => destroyActiveFrame(), 'remove');
  bindKey('r', ALTMOD, () => enterResizeMode(), 'resize-mode');

  // Cycle frame layout algorithm: vertical -> horizontal -> max -> grid
  bindKey('space', MOD, () => hlwmCycleLayout(), 'cycle-layout');

  // Scratchpad (META+S toggle, ALTMETA+Space move to/from Scratchpad) & Tag Floating (ALTMETA+S)
  bindKey('s', MOD, () => toggleScratchpad(), 'scratchpad');
  bindKey('space', ALTMOD, () => moveFocusedWindowToOrFromScratchpad(), 'scratchpad-move');
  bindKey('s', ALTMOD, () => hlwmToggleWorkspaceFloating(), 'workspace-float');

  // Workspace zoom (tmux-style), native fullscreen, client floating, pseudotile & LIFO minimize/unminimize
  bindKey('f', MOD, () => hlwmToggleWorkspaceZoom(), 'zoom');
  bindKey('f', ALTMOD, () => toggleNativeFullScreen(), 'fullscreen');
  bindKey('f', CTRLMOD, () => toggleFloatFocusedWindow(), 'float');
  bindKey('p', MOD, () => hlwmTogglePseudotile(), 'pseudotile');
  bindKey('p', ALTMOD, () => hlwmCycleFramePseudotile(), 'cycle-frame-pseudotile');
  bindKey('m', ALTMOD, () => hlwmMinimizeFocusedWindow(), 'minimize');
  bindKey('m', CTRLMOD, () => hlwmUnminimizeLastWindow(), 'unminimize');

  // Cycle windows & workspaces (navigation — ignored by repeat-last)
  bindNavKey('tab', MOD, () => hlwmCycleAllWindows(1), 'cycle-all next');
  bindNavKey('tab', ALTMOD, () => hlwmCycleAllWindows(-1), 'cycle-all prev');
  bindNavKey('c', MOD, () => hlwmCycle(1), 'cycle next');
  bindKey('c', ALTMOD, () => closeActiveWindow(), 'close');
  bindNavKey('.', MOD, () => cycleWorkspace(1), 'cycle-ws next');
  bindNavKey(',', MOD, () => cycleWorkspace(-1), 'cycle-ws prev');
  bindNavKey('i', MOD, () => jumpToNextUrgent(), 'jump-urgent');

  bindKey('z', MOD, () => toggleShadeFocusedWindow(), 'shade');
}

/**
 * fakeNotionWM mode: runs on the herbstluftwm engine (keeping all hlwm features,
 * VMs, MLD, pseudotile, LIFO minimize, unified persistence, etc.) while mimicking
 * NotionWM with default NotionWM keybindings + non-conflicting hlwm extras.
 */
function registerFakeNotionWMKeybindings(): void {
  registerNotionWMKeybindings();

  // Non-conflicting herbstluftwm extras available alongside NotionWM keybindings
  bindNavKey('left', MOD, () => hlwmFocusDirection('left'), 'focus left');
  bindNavKey('down', MOD, () => hlwmFocusDirection('down'), 'focus down');
  bindNavKey('up', MOD, () => hlwmFocusDirection('up'), 'focus up');
  bindNavKey('right', MOD, () => hlwmFocusDirection('right'), 'focus right');

  bindKey('left', ALTMOD, () => hlwmShiftDirection('left'), 'shift left');
  bindKey('down', ALTMOD, () => hlwmShiftDirection('down'), 'shift down');
  bindKey('up', ALTMOD, () => hlwmShiftDirection('up'), 'shift up');
  bindKey('right', ALTMOD, () => hlwmShiftDirection('right'), 'shift right');

  bindKey('h', CTRLMOD, () => hlwmResizeDirection('left'), 'resize left');
  bindKey('j', CTRLMOD, () => hlwmResizeDirection('down'), 'resize down');
  bindKey('k', CTRLMOD, () => hlwmResizeDirection('up'), 'resize up');
  bindKey('l', CTRLMOD, () => hlwmResizeDirection('right'), 'resize right');
  bindKey('left', CTRLMOD, () => hlwmResizeDirection('left'), 'resize left');
  bindKey('down', CTRLMOD, () => hlwmResizeDirection('down'), 'resize down');
  bindKey('up', CTRLMOD, () => hlwmResizeDirection('up'), 'resize up');
  bindKey('right', CTRLMOD, () => hlwmResizeDirection('right'), 'resize right');

  bindKey('space', CTRLMOD, () => hlwmSplitExplode(), 'explode');
  bindKey('f', CTRLMOD, () => toggleFloatFocusedWindow(), 'float');
  bindKey('p', MOD, () => hlwmTogglePseudotile(), 'pseudotile');
  bindKey('p', ALTMOD, () => hlwmCycleFramePseudotile(), 'cycle-frame-pseudotile');
  bindKey('m', ALTMOD, () => hlwmMinimizeFocusedWindow(), 'minimize');
  bindKey('m', CTRLMOD, () => hlwmUnminimizeLastWindow(), 'unminimize');
}

export function toggleFakeNotionWMMode(forceState?: boolean): void {
  if (STATE.resizeMode) exitResizeMode();
  if (STATE.monitorLayoutMode) exitMonitorLayoutMode();
  if (STATE.helpOpen) closeHelpOverlay();

  const next = forceState !== undefined ? forceState : !STATE.fakeNotionWM;
  STATE.fakeNotionWM = next;

  if (next) {
    // Switch all frames across screens to tabbed ('max') layout and enable frame tab bars
    for (const scr of Screen.all()) {
      const ss = getScreenState(scr);
      if (!ss) continue;
      const svf = scr.flippedVisibleFrame();
      const physBounds = getEffectivePhysicalBounds(ss, svf, scr);
      for (const ws of ss.workspaces) {
        if (ws.floating) {
          convertFloatingContainerTabsToFrames(ws, physBounds);
        }
        for (const f of getLeafFrames(ws.root)) {
          f.layout = 'max';
          for (const h of f.tabs) {
            if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
          }
        }
      }
      if (ss.scratchpad.floating) {
        convertFloatingContainerTabsToFrames(ss.scratchpad, boxToRect(svf, ss.scratchpad.box));
      }
      for (const f of getLeafFrames(ss.scratchpad.root)) {
        f.layout = 'max';
      }
    }
    CONFIG.SHOW_FRAME_TAB_BARS = !STATE.desktopBg;
  }

  saveUserPrefs();
  registerModeKeybindings();

  const scr = currentScreen();
  if (scr) {
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    renderPersistentHUD(scr);
    renderFrameTabBars(scr);
  }

  notifyToast(
    next
      ? 'fakeNotionWM ON (herbstluftwm engine + NotionWM keybindings & tabbed frames)'
      : 'fakeNotionWM OFF (herbstluftwm keybindings restored)',
    1.9
  );
}

export interface KeybindActionDef {
  name: string;
  options?: string;
  defaultKeys: string;
  fakeNotionKeys?: string;
  desc: string;
  resolve: (arg?: string) => (() => void) | null;
}

export function getActionDefaultKeys(act: KeybindActionDef): string {
  return STATE.fakeNotionWM && act.fakeNotionKeys !== undefined ? act.fakeNotionKeys : act.defaultKeys;
}

/**
 * Returns all keys currently bound to a given action name (default key unless removed/rebound,
 * plus any additional `<space>kb` override keys pointing to that action).
 */
export function getActiveKeysForAction(
  actionName: string,
  defaultKey: string,
  defaultMods: ModifierKey[]
): Array<{ key: string; mods: ModifierKey[] }> {
  const out: Array<{ key: string; mods: ModifierKey[] }> = [];
  const seen = new Set<string>();
  const add = (key: string, mods: ModifierKey[]) => {
    const spec = canonicalKeySpec(key, mods);
    if (!seen.has(spec)) {
      seen.add(spec);
      out.push({ key, mods: [...mods] });
    }
  };
  const defSpec = canonicalKeySpec(defaultKey, defaultMods);
  let defaultRemovedOrRebound = false;
  for (const ov of STATE.keyOverrides) {
    if (ov.op === 'remove' && ov.fromSpec === defSpec) {
      defaultRemovedOrRebound = true;
    } else if (ov.op === 'rebind' && ov.fromSpec === defSpec && ov.toKey && ov.toMods) {
      defaultRemovedOrRebound = true;
      add(ov.toKey, ov.toMods);
    } else if (ov.op === 'add' && ov.fromSpec === defSpec && ov.toKey && ov.toMods) {
      add(ov.toKey, ov.toMods);
    } else if (ov.op === 'add' && ov.action === actionName && ov.toKey && ov.toMods) {
      add(ov.toKey, ov.toMods);
    }
  }
  if (!defaultRemovedOrRebound) {
    add(defaultKey, defaultMods);
  }
  return out;
}

const CARDINAL_DIRS = new Set<CardinalDirection>(['left', 'down', 'up', 'right']);

function resolveDirectionArg(arg?: string): CardinalDirection | null {
  const a = (arg || '').toLowerCase();
  if (a === 'h' || a === 'left') return 'left';
  if (a === 'j' || a === 'down') return 'down';
  if (a === 'k' || a === 'up') return 'up';
  if (a === 'l' || a === 'right') return 'right';
  return CARDINAL_DIRS.has(a as CardinalDirection) ? (a as CardinalDirection) : null;
}

function resolveStepArg(arg?: string): number | null {
  const a = (arg || 'next').toLowerCase();
  if (a === 'next' || a === '+1' || a === '1' || a === 'fwd') return 1;
  if (a === 'prev' || a === '-1' || a === 'back') return -1;
  return null;
}

export const KEYBIND_ACTIONS: KeybindActionDef[] = [
  {
    name: 'focus',
    options: '<left|down|up|right>',
    defaultKeys: 'META+H/J/K/L, Arrows',
    fakeNotionKeys: 'META+Arrows',
    desc: 'Focus window/frame directionally (within frame or across splits)',
    resolve: (arg) => {
      const dir = resolveDirectionArg(arg);
      return dir ? () => hlwmFocusDirection(dir) : null;
    },
  },
  {
    name: 'shift',
    options: '<left|down|up|right>',
    defaultKeys: 'ALTMETA+H/J/K/L, Arrows',
    fakeNotionKeys: 'ALTMETA+Arrows',
    desc: 'Shift focused window directionally across frames or snap float',
    resolve: (arg) => {
      const dir = resolveDirectionArg(arg);
      return dir ? () => hlwmShiftDirection(dir) : null;
    },
  },
  {
    name: 'resize',
    options: '<left|down|up|right|center|reset>',
    defaultKeys: 'CTRL+META+H/J/K/L, Arrows',
    desc: 'Resize active split, floating window, or pseudotile directionally (or center/reset)',
    resolve: (arg) => {
      const a = (arg || '').trim().toLowerCase();
      if (a === 'center' || a === 'c') {
        return () => {
          if (!centerFocusedWindow()) {
            notifyToast('Focus a floating/pseudotile window, Scratchpad, or VM to center', 1.4);
          }
        };
      }
      if (a === 'reset' || a === '=') {
        return () => {
          if (!resetFocusedSizeOrSplit()) {
            notifyToast('Nothing to reset (no split, floating/pseudotile window, Scratchpad, or VM)', 1.4);
          }
        };
      }
      const dir = resolveDirectionArg(arg);
      return dir ? () => hlwmResizeDirection(dir) : null;
    },
  },
  {
    name: 'center',
    defaultKeys: 'Resize Mode: c',
    desc: 'Center focused floating/pseudotile window, Scratchpad, or VM on screen',
    resolve: () => () => {
      if (!centerFocusedWindow()) {
        notifyToast('Focus a floating/pseudotile window, Scratchpad, or VM to center', 1.4);
      }
    },
  },
  {
    name: 'reset-size',
    defaultKeys: 'Resize Mode: =',
    desc: 'Reset focused floating/pseudotile size, nearest split to 50/50, or Scratchpad/VM box',
    resolve: () => () => {
      if (!resetFocusedSizeOrSplit()) {
        notifyToast('Nothing to reset (no split, floating/pseudotile window, Scratchpad, or VM)', 1.4);
      }
    },
  },
  {
    name: 'float-move',
    options: '<left|down|up|right>',
    defaultKeys: 'Resize Mode: Ctrl+HJKL/Arrows',
    desc: 'Free-move (nudge) focused floating window by ~5% without snapping',
    resolve: (arg) => {
      const dir = resolveDirectionArg(arg);
      if (!dir) return null;
      return () => {
        if (!hlwmNudgeFloatingWindow(dir)) {
          notifyToast('Focus a floating window to free-move', 1.3);
        }
      };
    },
  },
  {
    name: 'split',
    options: '<h|v>',
    defaultKeys: 'META+U (h), META+O (v)',
    fakeNotionKeys: 'META+I (v/cols), ALTMETA+I (h/rows)',
    desc: 'Split active frame horizontally (bottom) or vertically (right)',
    resolve: (arg) => {
      const a = (arg || '').toLowerCase();
      const dir: SplitDirection | null = a === 'h' || a === 'horizontal' || a === 'bottom' ? 'h' : a === 'v' || a === 'vertical' || a === 'right' ? 'v' : null;
      return dir ? () => splitActiveFrame(dir) : null;
    },
  },
  {
    name: 'explode',
    defaultKeys: 'ALTMETA+O, CTRL+META+Space',
    fakeNotionKeys: 'CTRL+META+Space',
    desc: 'Auto-split active frame & distribute windows across subframes',
    resolve: () => () => hlwmSplitExplode(),
  },
  {
    name: 'remove',
    defaultKeys: 'META+R',
    fakeNotionKeys: 'META+X',
    desc: 'Remove active frame (merges to sibling; floats WS on last frame in fakeNotionWM)',
    resolve: () => () => destroyActiveFrame(),
  },
  {
    name: 'close-or-remove',
    defaultKeys: 'none',
    desc: 'Close focused window, or remove active frame if empty',
    resolve: () => () => hlwmCloseOrRemove(),
  },
  {
    name: 'close-and-remove',
    defaultKeys: 'none',
    desc: 'Close focused window and remove its frame if it was the last window',
    resolve: () => () => hlwmCloseAndRemove(),
  },
  {
    name: 'close-or-kill',
    defaultKeys: 'META+Backspace',
    desc: 'Polite close on presses 1-2; force-kill app on 3rd press within 3s',
    resolve: () => () => hlwmCloseOrKill(),
  },
  {
    name: 'rotate',
    defaultKeys: 'none',
    desc: 'Rotate workspace (or Scratchpad) split tree 90° clockwise',
    resolve: () => () => hlwmRotateTree(),
  },
  {
    name: 'transpose',
    defaultKeys: 'none',
    desc: 'Transpose split axes (Left|Right <-> Top/Bottom) & vertical <-> horizontal frames',
    resolve: () => () => hlwmTransposeTree(),
  },
  {
    name: 'flip-ratio',
    options: '<stay|jump>',
    defaultKeys: 'none',
    desc: 'Invert active split ratio (67/33 <-> 33/67); pass "jump" to also focus sibling pane',
    resolve: (arg) => {
      const a = (arg || 'stay').toLowerCase();
      if (a === 'stay' || a === '') return () => hlwmFlipRatio(false);
      if (a === 'jump' || a === 'focus' || a === 'sibling') return () => hlwmFlipRatio(true);
      return null;
    },
  },
  {
    name: 'swap-sides',
    options: '<stay|jump>',
    defaultKeys: 'none',
    desc: 'Swap sides of active split keeping ratio; pass "jump" to also focus sibling pane',
    resolve: (arg) => {
      const a = (arg || 'stay').toLowerCase();
      if (a === 'stay' || a === '') return () => hlwmSwapSides(false);
      if (a === 'jump' || a === 'focus' || a === 'sibling') return () => hlwmSwapSides(true);
      return null;
    },
  },
  {
    name: 'mirror',
    options: '<h|v|both>',
    defaultKeys: 'none',
    desc: 'Flip workspace split tree horizontally (h), vertically (v), or both (180°)',
    resolve: (arg) => {
      const a = (arg || 'h').toLowerCase();
      if (a === 'h' || a === 'horizontal') return () => hlwmMirrorTree('h');
      if (a === 'v' || a === 'vertical') return () => hlwmMirrorTree('v');
      if (a === 'both' || a === 'hv' || a === 'vh') return () => hlwmMirrorTree('both');
      return null;
    },
  },
  {
    name: 'set-layout',
    options: '<vertical|horizontal|max|grid>',
    defaultKeys: 'none',
    desc: 'Set active frame layout algorithm directly without cycling',
    resolve: (arg) => {
      const a = (arg || '').toLowerCase();
      if (a === 'v' || a === 'vertical') return () => hlwmSetLayout('vertical');
      if (a === 'h' || a === 'horizontal') return () => hlwmSetLayout('horizontal');
      if (a === 'm' || a === 'max') return () => hlwmSetLayout('max');
      if (a === 'g' || a === 'grid') return () => hlwmSetLayout('grid');
      return null;
    },
  },
  {
    name: 'split-focus',
    options: '<left|right|top|bottom>',
    defaultKeys: 'none',
    desc: '4-way split active frame and immediately focus & arm the new empty frame',
    resolve: (arg) => {
      const a = (arg || '').toLowerCase();
      if (a === 'left' || a === 'l') return () => hlwmSplitAndFocus('left');
      if (a === 'right' || a === 'r') return () => hlwmSplitAndFocus('right');
      if (a === 'top' || a === 'up' || a === 'u') return () => hlwmSplitAndFocus('top');
      if (a === 'bottom' || a === 'down' || a === 'd') return () => hlwmSplitAndFocus('bottom');
      return null;
    },
  },
  {
    name: 'focus-edge',
    options: '<left|down|up|right>',
    defaultKeys: 'none',
    desc: 'Jump focus directly to the outermost frame on that edge of the workspace',
    resolve: (arg) => {
      const dir = resolveDirectionArg(arg);
      return dir ? () => hlwmFocusEdge(dir) : null;
    },
  },
  {
    name: 'shift-edge',
    options: '<left|down|up|right>',
    defaultKeys: 'none',
    desc: 'Shift focused window directly to the outermost frame on that edge',
    resolve: (arg) => {
      const dir = resolveDirectionArg(arg);
      return dir ? () => hlwmShiftEdge(dir) : null;
    },
  },
  {
    name: 'root-ratio',
    options: '<cycle|50|67|33|10..90>',
    defaultKeys: 'none',
    desc: 'Cycle workspace root split ratio (50/67/33) or set exact percentage',
    resolve: (arg) => {
      const a = (arg || 'cycle').toLowerCase();
      if (a === 'cycle' || a === '') return () => hlwmSetRootRatio('cycle');
      const n = parseInt(a, 10);
      return !isNaN(n) && n >= 10 && n <= 90 ? () => hlwmSetRootRatio(n) : null;
    },
  },
  {
    name: 'layout-preset',
    options: '<full|half|third|middle|3col>',
    defaultKeys: 'none',
    desc: 'Apply named split template (full, 50/50, 25/75, 20/60/20, 33/34/33)',
    resolve: (arg) => {
      const a = (arg || '').toLowerCase();
      if (a === 'full' || a === 'half' || a === 'third' || a === 'middle' || a === '3col') {
        return () => hlwmApplyLayoutPreset(a);
      }
      return null;
    },
  },
  {
    name: 'fast-strip',
    options: '<top|bottom>',
    defaultKeys: 'none',
    desc: 'Wrap workspace tree under a new root split with a 22% full-width top/bottom strip',
    resolve: (arg) => {
      const a = (arg || 'bottom').toLowerCase();
      if (a === 'top' || a === 'up') return () => hlwmFastStrip('top');
      if (a === 'bottom' || a === 'down') return () => hlwmFastStrip('bottom');
      return null;
    },
  },
  {
    name: 'gap',
    options: '<toggle|+|-|0..40>',
    defaultKeys: 'none',
    desc: 'Toggle gap (gap <-> 0), adjust +/-2px, or set exact pixel gap (0..40)',
    resolve: (arg) => {
      const a = (arg || 'toggle').toLowerCase();
      if (a === 'toggle' || a === '') return () => hlwmAdjustGap('toggle');
      if (a === '+' || a === 'inc') return () => hlwmAdjustGap('+');
      if (a === '-' || a === 'dec') return () => hlwmAdjustGap('-');
      const n = parseInt(a, 10);
      return !isNaN(n) && n >= 0 && n <= 40 ? () => hlwmAdjustGap(n) : null;
    },
  },
  {
    name: 'pad',
    options: '<all|v h|t r b l [barT [barB]]|edge [+/-]px|focus|clear>',
    defaultKeys: 'none',
    desc: 'Set monitor edge & WS bar top/bottom padding (e.g. pad 18 0 0 0 18 0, pad 0 0 0 0 0 18, pad bar_top 18, pad clear)',
    resolve: (arg) => {
      const a = (arg || '').trim();
      if (!a) return () => hlwmSetMonitorPadding('clear');
      return () => {
        if (!hlwmSetMonitorPadding(a)) {
          notifyToast(`Invalid pad args: ${a}`, 1.6);
        }
      };
    },
  },
  {
    name: 'create-frame',
    defaultKeys: 'none',
    fakeNotionKeys: 'ALTMETA+X, ALTMETA+B',
    desc: 'Stop workspace floating and enable tiling with a single root frame',
    resolve: () => () => createRootFrame(),
  },
  {
    name: 'cycle-layout',
    defaultKeys: 'META+Space',
    fakeNotionKeys: 'none',
    desc: 'Cycle frame layout algorithm (vertical -> horizontal -> max -> grid)',
    resolve: () => () => hlwmCycleLayout(),
  },
  {
    name: 'resize-mode',
    defaultKeys: 'ALTMETA+R',
    fakeNotionKeys: 'META+R',
    desc: 'Enter interactive Resize Mode (HJKL/Arrows, = 50/50, c center, Esc exit)',
    resolve: () => () => enterResizeMode(),
  },
  {
    name: 'zoom',
    defaultKeys: 'META+F',
    fakeNotionKeys: 'none',
    desc: 'Toggle tmux-style Workspace / Scratchpad Zoom (non-destructive)',
    resolve: () => () => hlwmToggleWorkspaceZoom(),
  },
  {
    name: 'fullscreen',
    defaultKeys: 'ALTMETA+F',
    fakeNotionKeys: 'META+Q',
    desc: 'Toggle native macOS full-screen Space on focused window',
    resolve: () => () => toggleNativeFullScreen(),
  },
  {
    name: 'float',
    defaultKeys: 'CTRL+META+F',
    fakeNotionKeys: 'ALTMETA+D, CTRL+META+F',
    desc: 'Toggle client window floating ↔ tiled (detaches from floating group first)',
    resolve: () => () => toggleFloatFocusedWindow(),
  },
  {
    name: 'float-restore',
    defaultKeys: 'none',
    desc: 'Float or refloat focused window back to its pre-WM original size & position',
    resolve: () => () => restoreWindowToOriginalSize(),
  },
  {
    name: 'tile-restore',
    defaultKeys: 'none',
    desc: 'Return focused floating window back to its saved tiled frame',
    resolve: () => () => tileRestoreFocusedWindow(),
  },
  {
    name: 'geom-tile-restore',
    defaultKeys: 'none',
    desc: 'Clear shade/pseudotile on focused tiled window and re-apply exact tiled geometry',
    resolve: () => () => geomTileRestoreFocusedWindow(),
  },
  {
    name: 'workspace-float',
    defaultKeys: 'ALTMETA+S',
    fakeNotionKeys: 'none',
    desc: 'Toggle workspace/tag floating mode (independent floating layout)',
    resolve: () => () => hlwmToggleWorkspaceFloating(),
  },
  {
    name: 'workspace-float-restore',
    defaultKeys: 'none',
    desc: 'Switch workspace to floating mode and restore all its windows to pre-WM original sizes',
    resolve: () => () => hlwmWorkspaceFloatRestore(),
  },
  {
    name: 'workspace-tile-restore',
    defaultKeys: 'none',
    desc: 'Switch workspace back to tiling mode and re-tile all its floating windows/frames',
    resolve: () => () => hlwmWorkspaceTileRestore(),
  },
  {
    name: 'floating-focused',
    defaultKeys: 'none',
    desc: 'Toggle focus between floating layer and tiled layer in current workspace',
    resolve: () => () => hlwmToggleFloatingFocused(),
  },
  {
    name: 'expose',
    defaultKeys: 'none',
    desc: 'Toggle Grid Exposé (collapse all WS windows into grid, pick one, restore tree)',
    resolve: () => () => hlwmToggleExpose(),
  },
  {
    name: 'zen',
    defaultKeys: 'none',
    desc: 'Toggle Focus/Zen mode (hides HUD, tab bars & sets gap=0; restores on exit)',
    resolve: () => () => hlwmToggleZenMode(),
  },
  {
    name: 'dualhead',
    defaultKeys: 'none',
    desc: 'Toggle 50/50 side-by-side Virtual Dual-Head (Physical | DualHead VM)',
    resolve: () => () => toggleVirtualDualHead(),
  },
  {
    name: 'floatmon',
    defaultKeys: 'none',
    desc: 'Toggle sticky global floating layer (pinned full-screen FloatMon VM)',
    resolve: () => () => toggleFloatMon(),
  },
  {
    name: 'vm-preset',
    options: '<cycle|1|2|3>',
    defaultKeys: 'none',
    desc: 'Cycle ultrawide VM layouts (1: 100%, 2: 25|75, 3: 24|52|24)',
    resolve: (arg) => {
      const a = (arg || 'cycle').toLowerCase();
      if (a === 'cycle' || a === '') return () => applyVmLayoutPreset('cycle');
      if (a === '1') return () => applyVmLayoutPreset(1);
      if (a === '2') return () => applyVmLayoutPreset(2);
      if (a === '3') return () => applyVmLayoutPreset(3);
      return null;
    },
  },
  {
    name: 'shift-to-monitor',
    options: '<next|prev|0..N>',
    defaultKeys: 'none',
    desc: 'Move focused window directly to another Virtual Monitor or display',
    resolve: (arg) => {
      const a = (arg || 'next').toLowerCase();
      if (a === 'next' || a === '+1') return () => shiftWindowToMonitor('next');
      if (a === 'prev' || a === '-1') return () => shiftWindowToMonitor('prev');
      if (a === 'physical' || a === 'phys') return () => shiftWindowToMonitor(0);
      const n = parseInt(a, 10);
      return !isNaN(n) && n >= 0 ? () => shiftWindowToMonitor(n) : null;
    },
  },
  {
    name: 'move-ws-follow',
    options: '<next|prev|1..20>',
    defaultKeys: 'none',
    desc: 'Move focused window to adjacent WS (skipping VM-visible) or WS N and follow it',
    resolve: (arg) => {
      const a = (arg || 'next').toLowerCase();
      if (a === 'next' || a === '+1') return () => hlwmMoveWindowToWorkspaceAndFollow('next');
      if (a === 'prev' || a === '-1') return () => hlwmMoveWindowToWorkspaceAndFollow('prev');
      const n = parseInt(a, 10);
      return !isNaN(n) && n >= 1 && n <= 20 ? () => hlwmMoveWindowToWorkspaceAndFollow(n - 1) : null;
    },
  },
  {
    name: 'merge-tag',
    options: '<src> [dst]',
    defaultKeys: 'none',
    desc: 'Move all windows from workspace <src> (1..20) into [dst] (default: active WS)',
    resolve: (arg) => {
      const parts = (arg || '').trim().split(/\s+/).filter(Boolean);
      if (parts.length === 0) return null;
      const src = parseInt(parts[0], 10);
      if (isNaN(src) || src < 1 || src > 20) return null;
      if (parts.length >= 2) {
        const dst = parseInt(parts[1], 10);
        if (isNaN(dst) || dst < 1 || dst > 20) return null;
        return () => hlwmMergeWorkspace(src - 1, dst - 1);
      }
      return () => hlwmMergeWorkspace(src - 1);
    },
  },
  {
    name: 'pseudotile',
    defaultKeys: 'META+P',
    desc: 'Toggle pseudotile (individual size inside tiled/floating frame)',
    resolve: () => () => hlwmTogglePseudotile(),
  },
  {
    name: 'cycle-frame-pseudotile',
    defaultKeys: 'ALTMETA+P',
    desc: 'Cycle frame pseudotile (on -> off -> toggle/invert original)',
    resolve: () => () => hlwmCycleFramePseudotile(),
  },
  {
    name: 'shade',
    defaultKeys: 'META+Z',
    fakeNotionKeys: 'META+Z, ALTMETA+S',
    desc: 'Toggle window roll-up shade to titlebar height',
    resolve: () => () => toggleShadeFocusedWindow(),
  },
  {
    name: 'minimize',
    defaultKeys: 'ALTMETA+M',
    desc: 'Minimize focused window (LIFO stack, reclaims tile space)',
    resolve: () => () => hlwmMinimizeFocusedWindow(),
  },
  {
    name: 'unminimize',
    defaultKeys: 'CTRL+META+M',
    desc: 'Restore most recently minimized window in current workspace (LIFO)',
    resolve: () => () => hlwmUnminimizeLastWindow(),
  },
  {
    name: 'unminimize-fifo',
    defaultKeys: 'none',
    desc: 'Restore longest-minimized (oldest) window in current workspace (FIFO)',
    resolve: () => () => hlwmUnminimizeFifo(),
  },
  {
    name: 'close',
    defaultKeys: 'ALTMETA+C',
    fakeNotionKeys: 'META+C',
    desc: 'Close focused window',
    resolve: () => () => closeActiveWindow(),
  },
  {
    name: 'terminate',
    defaultKeys: 'none',
    fakeNotionKeys: 'ALTMETA+C',
    desc: 'Terminate application owning focused window',
    resolve: () => () => {
      const w = getActiveContextWindow();
      if (w && w.app()) w.app().terminate({ force: false });
    },
  },
  {
    name: 'cycle-all',
    options: '<next|prev>',
    defaultKeys: 'META+Tab (next), ALTMETA+Tab (prev)',
    fakeNotionKeys: 'none',
    desc: 'Cycle focus across all windows in current workspace',
    resolve: (arg) => {
      const step = resolveStepArg(arg);
      return step ? () => hlwmCycleAllWindows(step) : null;
    },
  },
  {
    name: 'cycle-tab',
    options: '<next|prev>',
    defaultKeys: 'none',
    fakeNotionKeys: 'META+. (next), META+, (prev)',
    desc: 'Cycle next / previous tab within active frame',
    resolve: (arg) => {
      const step = resolveStepArg(arg);
      return step ? () => switchTabInActiveFrame(step, true) : null;
    },
  },
  {
    name: 'cycle-frame',
    options: '<next|prev>',
    defaultKeys: 'none',
    desc: 'Cycle focus across split frames in traversal order (wraps, frames only)',
    resolve: (arg) => {
      const step = resolveStepArg(arg);
      return step ? () => cycleFrameFocus(step) : null;
    },
  },
  {
    name: 'cycle',
    options: '<next|prev>',
    defaultKeys: 'META+C (next)',
    desc: 'Cycle within current layer: frame selection when tiled, float list when floating (wraps)',
    resolve: (arg) => {
      const step = resolveStepArg(arg);
      return step ? () => hlwmCycle(step) : null;
    },
  },
  {
    name: 'notion-tab',
    options: '<next|prev>',
    defaultKeys: 'none',
    fakeNotionKeys: 'META+Tab (right/top-level), ALTMETA+Tab (left/top-level)',
    desc: 'NotionWM right/left or top-level (floating) focus navigation',
    resolve: (arg) => {
      const step = resolveStepArg(arg);
      return step ? () => notionCycleHorizontalOrTopLevel(step) : null;
    },
  },
  {
    name: 'notion-sub',
    options: '<next|prev>',
    defaultKeys: 'none',
    fakeNotionKeys: 'META+W (down), ALTMETA+W (up)',
    desc: 'NotionWM down/up sub-level frame navigation within tiling',
    resolve: (arg) => {
      const step = resolveStepArg(arg);
      return step ? () => notionCycleVerticalSubLevel(step) : null;
    },
  },
  {
    name: 'jump-urgent',
    defaultKeys: 'META+I',
    fakeNotionKeys: 'META+O',
    desc: 'Jump to next urgent/demanding window (background activate, spawn, or title change)',
    resolve: () => () => jumpToNextUrgent(),
  },
  {
    name: 'tag',
    defaultKeys: 'META+T',
    desc: 'Toggle tag on focused window for batch attach',
    resolve: () => () => toggleTagFocusedWindow(),
  },
  {
    name: 'clear-tags',
    defaultKeys: 'ALTMETA+T',
    desc: 'Clear all tagged windows',
    resolve: () => () => clearAllTags(),
  },
  {
    name: 'attach-tags',
    defaultKeys: 'META+N',
    desc: 'Attach all tagged windows into active frame',
    resolve: () => () => attachTaggedWindowsToActiveFrame(),
  },
  {
    name: 'scratchpad',
    defaultKeys: 'META+S',
    fakeNotionKeys: 'META+Space',
    desc: 'Toggle split-capable Scratchpad overlay',
    resolve: () => () => toggleScratchpad(),
  },
  {
    name: 'scratchpad-move',
    defaultKeys: 'ALTMETA+Space',
    desc: 'Move focused window into or out of Scratchpad',
    resolve: () => () => moveFocusedWindowToOrFromScratchpad(),
  },
  {
    name: 'use-ws',
    options: '<1..20>',
    defaultKeys: 'META+1..9, 0',
    desc: 'Switch to workspace N (repeat alternates if previous WS is 11+)',
    resolve: (arg) => {
      const n = parseInt(arg || '', 10);
      return !isNaN(n) && n >= 1 && n <= 20 ? () => switchToWorkspace(n - 1) : null;
    },
  },
  {
    name: 'move-ws',
    options: '<1..20>',
    defaultKeys: 'ALTMETA+1..9, 0',
    fakeNotionKeys: 'none',
    desc: 'Move focused window to workspace N',
    resolve: (arg) => {
      const n = parseInt(arg || '', 10);
      return !isNaN(n) && n >= 1 && n <= 20 ? () => hlwmMoveFocusedWindowToWorkspace(n - 1) : null;
    },
  },
  {
    name: 'cycle-ws',
    options: '<next|prev>',
    defaultKeys: 'META+`/. (next), ALTMETA+`/META+, (prev)',
    fakeNotionKeys: 'META+` (next), ALTMETA+` (prev)',
    desc: 'Cycle next / previous non-empty workspace & native full-screen Spaces',
    resolve: (arg) => {
      const step = resolveStepArg(arg);
      return step ? () => cycleWorkspace(step) : null;
    },
  },
  {
    name: 'cycle-monitor',
    options: '<next|prev>',
    defaultKeys: 'META+Esc (next), ALTMETA+Esc (prev)',
    desc: 'Focus next / previous monitor (Virtual Monitor or physical display)',
    resolve: (arg) => {
      const step = resolveStepArg(arg);
      return step
        ? () => {
            if (cycleVirtualMonitorsOnScreen(step)) return;
            const scr = currentScreen();
            if (scr) focusScreen(step > 0 ? scr.next() : scr.previous());
          }
        : null;
    },
  },
  {
    name: 'focus-screen',
    options: '<1|2|3>',
    defaultKeys: 'META+F1/F2/F3',
    fakeNotionKeys: 'META+F1/F2/F3, ALTMETA+1..9',
    desc: 'Focus physical display 1, 2, or 3 directly',
    resolve: (arg) => {
      const n = parseInt(arg || '', 10);
      return !isNaN(n) && n >= 1 && n <= 6
        ? () => {
            const s = Screen.all()[n - 1];
            if (s) focusScreen(s);
          }
        : null;
    },
  },
  {
    name: 'vm-menu',
    defaultKeys: 'META+F8',
    desc: 'Open Virtual Monitor Menu (cr, size, pos, pin, bind, keybind, hide/show)',
    resolve: () => () => queryVirtualMonitor(),
  },
  {
    name: 'virtualize',
    defaultKeys: 'ALTMETA+F8',
    desc: 'Virtualize current workspace into a VM (or dock focused VM to Physical)',
    resolve: () => () => virtualizeOrDockCurrentWorkspace(),
  },
  {
    name: 'monitor-layout',
    defaultKeys: 'CTRL+META+F8',
    desc: 'Open HUD Monitor Layout Designer (split/swap/resize/pin/pad/gap)',
    resolve: () => () => enterMonitorLayoutMode(),
  },
  {
    name: 'ws-menu',
    defaultKeys: 'META+F9',
    desc: 'Open Workspace Menu (switch, rename, cr/rm 11+, restore)',
    resolve: () => () => queryWorkspace(),
  },
  {
    name: 'reset-ws',
    defaultKeys: 'ALTMETA+F9',
    desc: 'Reset current workspace (or Scratchpad when visible) to default layout',
    resolve: () => () => resetCurrentWorkspaceOrScratchpad(),
  },
  {
    name: 'goto',
    defaultKeys: 'META+G',
    desc: 'Go to window prompt (Enter: last in WS, Tab: other WS, G: any last)',
    resolve: () => () => queryGoToWindow(),
  },
  {
    name: 'pull',
    defaultKeys: 'ALTMETA+G',
    fakeNotionKeys: 'ALTMETA+G, ALTMETA+N',
    desc: 'Pull a window from another workspace into the active frame',
    resolve: () => () => queryPullWindowToActiveFrame(),
  },
  {
    name: 'send-ws',
    defaultKeys: 'CTRL+META+G',
    desc: 'Send focused window to workspace (by #, name, or VM name)',
    resolve: () => () => querySendWindowToWorkspace(),
  },
  {
    name: 'window-keybind',
    defaultKeys: 'CTRL+ALTMETA+K',
    desc: 'Bind persistent vim shortcut to focus/cycle app or window class',
    resolve: () => () => queryBindWindowKeybind(),
  },
  {
    name: 'shell',
    defaultKeys: 'META+M',
    fakeNotionKeys: 'META+J, META+M',
    desc: 'Run shell command prompt',
    resolve: () => () => queryShellCommand(),
  },
  {
    name: 'spawn',
    options: '<cmd>',
    defaultKeys: 'none',
    desc: 'Run an arbitrary shell command or launcher directly (e.g. kb a-m spawn kickoff)',
    resolve: (arg) => {
      const cmd = (arg || '').trim();
      if (!cmd) return null;
      return () => {
        try {
          runShell(cmd);
        } catch (e) {
          notifyToast(`spawn failed: ${cmd}`, 1.6);
        }
      };
    },
  },
  {
    name: 'terminal',
    defaultKeys: 'META+Return',
    desc: 'Launch / focus terminal emulator',
    resolve: () => () => launchTerminal(),
  },
  {
    name: 'help',
    defaultKeys: 'META+/',
    desc: 'Open searchable Help Overlay (dynamically lists configured keys)',
    resolve: () => openHelpHandler,
  },
  {
    name: 'command-panel',
    defaultKeys: 'ALTMETA+/',
    desc: 'Open Command Panel (commands, WM actions, history ↑/↓, Tab completion)',
    resolve: () => openCommandPanelHandler,
  },
  {
    name: 'rules-panel',
    defaultKeys: 'CTRL+META+/',
    desc: 'Open Window Rules & Current App Info panel (rule/unrule/apply/unapply/autoapply)',
    resolve: () => openRulesPanelHandler,
  },
  {
    name: 'rule',
    options: '<match> <attrs...>',
    defaultKeys: 'none',
    desc: 'Add/update window rule (e.g. rule class/title tag=2 floating=on pseudotile=on pin=on)',
    resolve: (arg) => {
      const a = (arg || '').trim();
      if (!a) return null;
      return () => {
        const res = executeRuleCommand(a);
        notifyToast(res.ok ? `⚙ ${res.message}` : `⚠ ${res.message}`, 1.8);
      };
    },
  },
  {
    name: 'unrule',
    options: '<#|match> [attrs|clear]',
    defaultKeys: 'none',
    desc: 'Remove specific rule attribute(s) (e.g. unrule class/title pin) or clear rule(s)',
    resolve: (arg) => {
      const a = (arg || '').trim();
      if (!a) return null;
      return () => {
        const res = executeUnruleCommand(a);
        notifyToast(res.ok ? `⚙ ${res.message}` : `⚠ ${res.message}`, 1.8);
      };
    },
  },
  {
    name: 'apply',
    options: '[#|match]',
    defaultKeys: 'none',
    desc: 'Apply all (or selected) window rules to currently open windows',
    resolve: (arg) => () => {
      const res = applyRulesToOpenWindows(arg);
      notifyToast(res.ok ? `⚙ ${res.message}` : `⚠ ${res.message}`, 1.8);
    },
  },
  {
    name: 'unapply',
    options: '[#|match]',
    defaultKeys: 'none',
    desc: 'Revert applied window rules on open windows (restore pre-rule state)',
    resolve: (arg) => () => {
      const res = unapplyRulesFromOpenWindows(arg);
      notifyToast(res.ok ? `⚙ ${res.message}` : `⚠ ${res.message}`, 1.8);
    },
  },
  {
    name: 'autoapply',
    options: '<on|off|toggle>',
    defaultKeys: 'none',
    desc: 'Toggle or set automatic rule application on newly opened windows',
    resolve: (arg) => {
      const a = (arg || 'toggle').trim().toLowerCase();
      if (a !== 'on' && a !== 'off' && a !== 'toggle' && a !== '') return null;
      return () => {
        const res = setRulesAutoApply(a || 'toggle');
        notifyToast(res.ok ? `⚙ ${res.message}` : `⚠ ${res.message}`, 1.8);
      };
    },
  },
  {
    name: 'exec-on-tag',
    options: '<ws|sp> <app_or_cmd>',
    defaultKeys: 'none',
    desc: 'One-shot spawn an app or shell command directly onto target workspace <ws> or Scratchpad (sp)',
    resolve: (arg) => {
      const a = (arg || '').trim();
      if (!a || !/\s/.test(a)) return null;
      return () => {
        const res = execOnTagCommand(a);
        notifyToast(res.ok ? res.message : res.message, 1.6);
      };
    },
  },
  {
    name: 'hud',
    defaultKeys: 'ALTMETA+U',
    desc: 'Toggle persistent corner Desktop Splits HUD',
    resolve: () => () => {
      STATE.hudVisible = !STATE.hudVisible;
      saveUserPrefs();
      renderPersistentHUD();
    },
  },
  {
    name: 'demand-auto-jump',
    options: '<none|all|activate|spawn|title|+flag|-flag>',
    defaultKeys: 'none',
    desc: 'Auto-jump immediately to demanding windows for selected trigger flags (default: activate)',
    resolve: (arg) => {
      const raw = (arg || '').trim().toLowerCase();
      if (!raw) {
        return () => {
          const active = Array.from(STATE.demandAutoJump);
          notifyToast(
            `Demand Auto Jump: ${active.length > 0 ? active.join(', ') : 'none'}`,
            1.4
          );
        };
      }
      const tokens = raw.split(/[\s,]+/).filter(Boolean);
      if (tokens.length === 0) return null;
      const validReasons: UrgentReason[] = ['activate', 'spawn', 'title'];
      const isReason = (s: string): s is UrgentReason =>
        s === 'activate' || s === 'spawn' || s === 'title';

      const hasDelta = tokens.some((t) => t.startsWith('+') || t.startsWith('-'));
      if (!hasDelta) {
        if (tokens.length === 1 && (tokens[0] === 'none' || tokens[0] === 'off')) {
          return () => {
            STATE.demandAutoJump.clear();
            saveUserPrefs();
            notifyToast('Demand Auto Jump: none', 1.2);
          };
        }
        const parsed = new Set<UrgentReason>();
        for (const t of tokens) {
          if (t === 'all') {
            for (const r of validReasons) parsed.add(r);
          } else if (isReason(t)) {
            parsed.add(t);
          } else {
            return null;
          }
        }
        return () => {
          STATE.demandAutoJump = new Set(parsed);
          saveUserPrefs();
          const active = Array.from(STATE.demandAutoJump);
          notifyToast(
            `Demand Auto Jump: ${active.length > 0 ? active.join(', ') : 'none'}`,
            1.3
          );
        };
      }

      // Incremental +flag / -flag updates
      for (const t of tokens) {
        const body = t.startsWith('+') || t.startsWith('-') ? t.slice(1) : t;
        if (body !== 'all' && !isReason(body)) return null;
      }
      return () => {
        const next = new Set<UrgentReason>(STATE.demandAutoJump);
        for (const t of tokens) {
          if (t.startsWith('-')) {
            const body = t.slice(1);
            if (body === 'all') next.clear();
            else if (isReason(body)) next.delete(body);
          } else {
            const body = t.startsWith('+') ? t.slice(1) : t;
            if (body === 'all') {
              for (const r of validReasons) next.add(r);
            } else if (isReason(body)) {
              next.add(body);
            }
          }
        }
        STATE.demandAutoJump = next;
        saveUserPrefs();
        const active = Array.from(STATE.demandAutoJump);
        notifyToast(
          `Demand Auto Jump: ${active.length > 0 ? active.join(', ') : 'none'}`,
          1.3
        );
      };
    },
  },
  {
    name: 'desktop-bg',
    options: '<toggle|on|off>',
    defaultKeys: 'none',
    desc: 'Toggle live herbstluftwm desktop background, top bar & live HUD publishing',
    resolve: (arg) => {
      const a = (arg || 'toggle').trim().toLowerCase();
      if (a !== 'toggle' && a !== 'on' && a !== 'off' && a !== '') return null;
      return () => {
        STATE.desktopBg = a === 'on' ? true : a === 'off' ? false : !STATE.desktopBg;
        if (!STATE.headerTypeExplicit) {
          STATE.headerType = STATE.desktopBg ? 'top_bar_active' : 'hud_bar';
        }
        if (STATE.fakeNotionWM) {
          CONFIG.SHOW_FRAME_TAB_BARS = !STATE.desktopBg;
        }
        saveUserPrefs();
        syncMacDesktopBgDaemon(STATE.desktopBg);
        const scr = currentScreen();
        if (scr) {
          applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
        } else {
          renderPersistentHUD(scr);
          renderFrameTabBars(scr);
        }
        notifyToast(`Desktop BG: ${STATE.desktopBg ? 'ON' : 'OFF'} (header: ${STATE.headerType})`, 1.1);
      };
    },
  },
  {
    name: 'header-type',
    options: '<top_bar_active[_msplit]|top_bar_floating_above[_msplit]|top_bar_floating_below[_msplit]|top_bar_overwrite[_msplit]|msplit|ws_bar|hud_bar|auto>',
    defaultKeys: 'none',
    desc: 'Tab header placement (append _msplit or pass msplit for per-frame headers on splits below top)',
    resolve: (arg) => {
      const tokens = (arg || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
      const normalizeSingle = (t: string): string =>
        t === 'top_bar' ? 'top_bar_active' : t === 'top_bar_floating' ? 'top_bar_floating_above' : t;
      let a = '';
      if (tokens.length === 1) {
        a = normalizeSingle(tokens[0]);
      } else if (tokens.length === 2 && tokens[1] === 'msplit') {
        const base = normalizeSingle(tokens[0]);
        if (
          base === 'top_bar_active' ||
          base === 'top_bar_floating_above' ||
          base === 'top_bar_floating_below' ||
          base === 'top_bar_overwrite'
        ) {
          a = `${base}_msplit`;
        } else {
          return null;
        }
      } else if (tokens.length > 1) {
        return null;
      }
      const validTypes: HeaderType[] = [
        'top_bar_active',
        'top_bar_active_msplit',
        'top_bar_floating_above',
        'top_bar_floating_above_msplit',
        'top_bar_floating_below',
        'top_bar_floating_below_msplit',
        'top_bar_overwrite',
        'top_bar_overwrite_msplit',
        'ws_bar',
        'hud_bar',
      ];
      if (a !== '' && a !== 'auto' && a !== 'msplit' && !(validTypes as string[]).includes(a)) {
        return null;
      }
      return () => {
        if (a === 'auto') {
          STATE.headerTypeExplicit = false;
          STATE.headerType = STATE.desktopBg ? 'top_bar_active' : 'hud_bar';
        } else if (a === 'msplit') {
          STATE.headerTypeExplicit = true;
          const cur = STATE.headerType;
          if (cur.endsWith('_msplit')) {
            STATE.headerType = cur.slice(0, -'_msplit'.length) as HeaderType;
          } else if (
            cur === 'top_bar_active' ||
            cur === 'top_bar_floating_above' ||
            cur === 'top_bar_floating_below' ||
            cur === 'top_bar_overwrite'
          ) {
            STATE.headerType = `${cur}_msplit` as HeaderType;
          } else {
            STATE.headerType = 'top_bar_overwrite_msplit';
          }
        } else if ((validTypes as string[]).includes(a)) {
          STATE.headerTypeExplicit = true;
          STATE.headerType = a as HeaderType;
        }
        // No arg: report current value without changing it.
        saveUserPrefs();
        const scr = currentScreen();
        if (scr) {
          applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: false, focusActive: false });
          renderPersistentHUD(scr);
          renderFrameTabBars(scr);
        } else {
          renderPersistentHUD();
          renderFrameTabBars();
        }
        notifyToast(
          `Header type: ${STATE.headerType}${STATE.headerTypeExplicit ? '' : ' (auto)'}`,
          1.1
        );
      };
    },
  },
  {
    name: 'header-pad',
    options: '<top [bottom]|top [+/-]px|bottom [+/-]px|clear>',
    defaultKeys: 'none',
    desc: 'Set fakeNotionWM tab header / top header strip top & bottom padding (0..200px, e.g. header-pad 18, header-pad 18 4, header-pad clear)',
    resolve: (arg) => {
      const a = (arg || '').trim();
      return () => {
        if (!fnwmSetHeaderPadding(a)) {
          notifyToast(`Invalid header-pad args: ${a}`, 1.6);
        }
      };
    },
  },
  {
    name: 'title-when',
    options: '<always|multiple_tabs|one_tab|never|toggle>',
    defaultKeys: 'none',
    desc: 'When to show herbstluftwm window title/tab bars on desktop-bg (default: always)',
    resolve: (arg) => {
      const raw = (arg || '').trim().toLowerCase();
      const map: Record<string, TitleWhen> = {
        always: 'always',
        on: 'always',
        multiple_tabs: 'multiple_tabs',
        multiple: 'multiple_tabs',
        multi: 'multiple_tabs',
        one_tab: 'one_tab',
        one: 'one_tab',
        max: 'one_tab',
        never: 'never',
        off: 'never',
        none: 'never',
      };
      if (raw !== '' && raw !== 'toggle' && raw !== 'cycle' && !map[raw]) {
        return null;
      }
      return () => {
        if (raw === 'toggle' || raw === 'cycle') {
          if (STATE.titleWhen !== 'never') {
            lastNonNeverTitleWhen = STATE.titleWhen;
            STATE.titleWhen = 'never';
          } else {
            STATE.titleWhen = lastNonNeverTitleWhen || 'always';
          }
        } else if (map[raw]) {
          STATE.titleWhen = map[raw];
          if (STATE.titleWhen !== 'never') {
            lastNonNeverTitleWhen = STATE.titleWhen;
          }
        }
        saveUserPrefs();
        const scr = currentScreen();
        if (scr) {
          applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
          renderPersistentHUD(scr);
          renderFrameTabBars(scr);
        } else {
          renderPersistentHUD();
          renderFrameTabBars();
        }
        notifyToast(`Title bars: ${STATE.titleWhen}`, 1.1);
      };
    },
  },
  {
    name: 'float-placement',
    options: '<client|cascade|toggle>',
    defaultKeys: 'none',
    desc: 'Floating layer geometry mode: client (keep client-requested size/position, default) or cascade (62-72% cascaded)',
    resolve: (arg) => {
      const raw = (arg || '').trim().toLowerCase();
      const map: Record<string, FloatPlacementMode> = {
        client: 'client',
        none: 'client',
        keep: 'client',
        off: 'client',
        cascade: 'cascade',
        auto: 'cascade',
        on: 'cascade',
      };
      if (raw !== '' && raw !== 'toggle' && raw !== 'cycle' && !map[raw]) {
        return null;
      }
      return () => {
        if (raw === '' || raw === 'toggle' || raw === 'cycle') {
          STATE.floatPlacement = STATE.floatPlacement === 'client' ? 'cascade' : 'client';
        } else {
          STATE.floatPlacement = map[raw];
        }
        saveUserPrefs();
        renderPersistentHUD();
        notifyToast(
          `Float placement: ${STATE.floatPlacement === 'client' ? 'client (keep size/pos)' : 'cascade'}`,
          1.2
        );
      };
    },
  },
  {
    name: 'wallpaper',
    options: '<on|off|toggle>',
    defaultKeys: 'none',
    desc: 'Show OS desktop wallpaper behind desktop-bg frames/bars (transparent backdrop; bars/headers unchanged)',
    resolve: (arg) => {
      const raw = (arg || '').trim().toLowerCase();
      if (raw !== '' && raw !== 'toggle' && raw !== 'on' && raw !== 'off' && raw !== 'true' && raw !== 'false') {
        return null;
      }
      return () => {
        if (raw === '' || raw === 'toggle') {
          STATE.bgWallpaper = !STATE.bgWallpaper;
        } else {
          STATE.bgWallpaper = raw === 'on' || raw === 'true';
        }
        saveUserPrefs();
        renderPersistentHUD();
        notifyToast(`Desktop wallpaper: ${STATE.bgWallpaper ? 'ON (transparent backdrop)' : 'OFF (solid theme backdrop)'}`, 1.2);
      };
    },
  },
  {
    name: 'winos-appbar',
    options: '<on|off|toggle>',
    defaultKeys: 'none',
    desc: 'Reserve Windows OS work area via SHAppBarMessage for workspace/header bars (default: on)',
    resolve: (arg) => {
      const raw = (arg || '').trim().toLowerCase();
      if (raw !== '' && raw !== 'toggle' && raw !== 'on' && raw !== 'off' && raw !== 'true' && raw !== 'false') {
        return null;
      }
      return () => {
        if (raw === '' || raw === 'toggle') {
          STATE.winosAppbar = !STATE.winosAppbar;
        } else {
          STATE.winosAppbar = raw === 'on' || raw === 'true';
        }
        saveUserPrefs();
        const scr = currentScreen();
        if (scr) {
          applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
        } else {
          renderPersistentHUD(scr);
        }
        notifyToast(
          `Windows OS AppBar: ${STATE.winosAppbar ? 'ON (OS work area reserved)' : 'OFF (WM-only padding)'}`,
          1.2
        );
      };
    },
  },
  {
    name: 'theme',
    options: '<name|dynamic|next|prev|default>',
    defaultKeys: 'none',
    desc: 'Switch desktop-bg color theme for active mode (hlwm: default/nord/gruvbox/dracula/solarized/amber/monochrome/dynamic; fnwm: official look_* themes + dynamic)',
    resolve: (arg) => {
      const tokens = (arg || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
      const first = tokens[0] || '';
      const second = tokens[1] || '';
      const cleaned = first.startsWith('look_') ? first.slice(5) : first;
      return () => {
        const isNotion = STATE.fakeNotionWM;
        if (cleaned === 'dynamic' || cleaned === 'auto') {
          if (second) {
            if (isValidDynamicThemeSource(second)) {
              STATE.dynamicThemeSource = second;
            } else {
              notifyToast(
                `Unknown dynamic source "${second}" (${DYNAMIC_THEME_SOURCES.join('|')})`,
                2.0
              );
              return;
            }
          }
          if (isNotion) STATE.fnwmTheme = 'dynamic';
          else STATE.hlwmTheme = 'dynamic';
          saveUserPrefs();
          syncDynamicThemePoller(renderPersistentHUD);
          refreshDynamicTheme({ reason: 'cmd', force: true, onUpdate: renderPersistentHUD });
          renderPersistentHUD();
          notifyToast(
            `${isNotion ? 'fnwm' : 'hlwm'} theme: dynamic (${STATE.dynamicThemeSource})`,
            1.4
          );
          return;
        }
        if (isNotion) {
          const list = FNWM_THEME_NAMES;
          let target = STATE.fnwmTheme;
          if (cleaned === '' || cleaned === 'next' || cleaned === 'cycle') {
            const idx = list.indexOf(STATE.fnwmTheme);
            target = list[(idx + 1) % list.length];
          } else if (cleaned === 'prev') {
            const idx = list.indexOf(STATE.fnwmTheme);
            target = list[(idx - 1 + list.length) % list.length];
          } else if (cleaned === 'default' || cleaned === 'reset' || cleaned === 'official') {
            target = 'newviolet';
          } else if (isValidFnwmTheme(cleaned)) {
            target = cleaned;
          } else {
            notifyToast(`Unknown fnwm theme "${first}" (${list.join(', ')})`, 2.0);
            return;
          }
          STATE.fnwmTheme = target;
          saveUserPrefs();
          syncDynamicThemePoller(renderPersistentHUD);
          if (target === 'dynamic') {
            refreshDynamicTheme({ reason: 'cmd', force: true, onUpdate: renderPersistentHUD });
          }
          renderPersistentHUD();
          const label =
            target === 'dynamic'
              ? `dynamic (${STATE.dynamicThemeSource})`
              : `look_${target} (${FNWM_THEMES[target].origin})`;
          notifyToast(`fnwm theme: ${label}`, 1.3);
        } else {
          const list = HLWM_THEME_NAMES;
          let target = STATE.hlwmTheme;
          if (cleaned === '' || cleaned === 'next' || cleaned === 'cycle') {
            const idx = list.indexOf(STATE.hlwmTheme);
            target = list[(idx + 1) % list.length];
          } else if (cleaned === 'prev') {
            const idx = list.indexOf(STATE.hlwmTheme);
            target = list[(idx - 1 + list.length) % list.length];
          } else if (
            cleaned === 'default' ||
            cleaned === 'reset' ||
            cleaned === 'official' ||
            cleaned === 'autostart' ||
            cleaned === 'green'
          ) {
            target = 'default';
          } else if (isValidHlwmTheme(cleaned)) {
            target = cleaned;
          } else {
            notifyToast(`Unknown hlwm theme "${first}" (${list.join(', ')})`, 2.0);
            return;
          }
          STATE.hlwmTheme = target;
          saveUserPrefs();
          syncDynamicThemePoller(renderPersistentHUD);
          if (target === 'dynamic') {
            refreshDynamicTheme({ reason: 'cmd', force: true, onUpdate: renderPersistentHUD });
          }
          renderPersistentHUD();
          const label =
            target === 'dynamic'
              ? `dynamic (${STATE.dynamicThemeSource})`
              : `${target} (${HLWM_THEMES[target].origin})`;
          notifyToast(`hlwm theme: ${label}`, 1.3);
        }
      };
    },
  },
  {
    name: 'dynamic-theme',
    options: '<auto|accent|wallpaper|window>',
    defaultKeys: 'none',
    desc: 'Configure dynamic theme accent source (default auto = wallpaper with OS accent fallback)',
    resolve: (arg) => {
      const raw = (arg || '').trim().toLowerCase();
      return () => {
        if (!raw) {
          notifyToast(
            `dynamic-theme: ${STATE.dynamicThemeSource} (options: ${DYNAMIC_THEME_SOURCES.join('|')})`,
            1.6
          );
          return;
        }
        if (!isValidDynamicThemeSource(raw)) {
          notifyToast(
            `Unknown dynamic-theme source "${raw}" (${DYNAMIC_THEME_SOURCES.join('|')})`,
            2.0
          );
          return;
        }
        STATE.dynamicThemeSource = raw;
        if (STATE.fakeNotionWM) STATE.fnwmTheme = 'dynamic';
        else STATE.hlwmTheme = 'dynamic';
        saveUserPrefs();
        syncDynamicThemePoller(renderPersistentHUD);
        refreshDynamicTheme({ reason: 'cmd', force: true, onUpdate: renderPersistentHUD });
        renderPersistentHUD();
        notifyToast(`dynamic-theme: ${raw} (active)`, 1.4);
      };
    },
  },
  {
    name: 'tab-bars',
    defaultKeys: 'META+B',
    desc: 'Toggle per-frame / per-window top Tab Bar overlays (or herbstluftwm title bars on desktop-bg)',
    resolve: () => () => {
      toggleTabBarsOrHlwmTitles();
    },
  },
  {
    name: 'save-all',
    defaultKeys: 'ALTMETA+F5',
    desc: 'Save ALL (layouts, VMs, padding, gaps, floatRect, window map)',
    resolve: () => () => saveCurrentLayout(),
  },
  {
    name: 'restore-layout',
    defaultKeys: 'META+F5',
    desc: 'Restore saved workspace & VM layouts only',
    resolve: () => () => restoreSavedLayout(false),
  },
  {
    name: 'restore-windows',
    defaultKeys: 'META+F6',
    desc: 'Place currently open windows into saved frames',
    resolve: () => () => restoreWindowAssignments(false),
  },
  {
    name: 'launch-windows',
    defaultKeys: 'META+F7',
    desc: 'Launch closed apps & place into saved frames',
    resolve: () => () => restoreAndLaunchWindowAssignments(false),
  },
  {
    name: 'save-prefs',
    defaultKeys: 'ALTMETA+F6',
    desc: 'Save common user prefs (META/ALTMETA, keybinds, HUD/bars, gap)',
    resolve: () => () => {
      saveUserPrefs();
      notifyToast(
        `💾 Saved common prefs (META=${META_LABEL}, ${STATE.keyOverrides.length} overrides, ${STATE.windowKeybinds.length} shortcuts, gap ${CONFIG.GAP}px)`,
        1.6
      );
    },
  },
  {
    name: 'nudge',
    defaultKeys: 'none',
    fakeNotionKeys: 'ALTMETA+L',
    desc: 'Force re-apply layout & re-tile all windows on current screen',
    resolve: () => () =>
      applyLayout(currentScreen(), { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true }),
  },
  {
    name: 'lock-screen',
    defaultKeys: 'none',
    fakeNotionKeys: 'META+L',
    desc: 'Trigger screensaver or lock screen (without turning off monitor)',
    resolve: () => () => {
      lockScreen();
    },
  },
  {
    name: 'sleep-display',
    defaultKeys: 'none',
    desc: 'Put display to sleep (pmset displaysleepnow)',
    resolve: () => () => {
      sleepDisplays();
    },
  },
  {
    name: 'repeat-last',
    defaultKeys: 'ALTMETA+.',
    desc: 'Repeat the last executed WM action (ignores navigation commands)',
    resolve: () => repeatLastExecutedAction,
  },
  {
    name: 'repeat-nav',
    defaultKeys: 'CTRL+META+.',
    desc: 'Repeat the last navigation / focus / workspace-switch command',
    resolve: () => repeatLastNavAction,
  },
  {
    name: 'pause',
    defaultKeys: 'META+F12',
    desc: 'Pause / Resume Window Management (keeps layout intact)',
    resolve: () => () => togglePauseWindowManagement(),
  },
  {
    name: 'passthrough',
    defaultKeys: 'ALTMETA+F12',
    desc: 'Toggle Hotkeys Passthrough (passes all managed shortcuts to apps)',
    resolve: () => () => toggleHotkeysPassthrough(),
  },
  {
    name: 'wm-mode',
    options: '<hlwm|fakenotion>',
    defaultKeys: 'META+F11 (hlwm), ALTMETA+F11 (fakenotion)',
    desc: 'Switch WM mode to herbstluftwm or fakeNotionWM',
    resolve: (arg) => {
      const a = (arg || '').toLowerCase();
      if (a === 'hlwm' || a === 'herbstluftwm') return () => toggleFakeNotionWMMode(false);
      if (a === 'fakenotion' || a === 'fakenotionwm' || a === 'fakenwm' || a === 'notion' || a === 'notionwm') {
        return () => toggleFakeNotionWMMode(true);
      }
      return null;
    },
  },
  {
    name: 'focus-tab',
    options: '<1..9>',
    defaultKeys: 'none',
    fakeNotionKeys: 'META+A/S/D/F',
    desc: 'Switch directly to tab N in active frame (repeat alternates if previous is outside A..F)',
    resolve: (arg) => {
      const n = parseInt(arg || '', 10);
      return !isNaN(n) && n >= 1 && n <= 9 ? () => switchTabInActiveFrame(n - 1, false) : null;
    },
  },
  {
    name: 'move-tab',
    options: '<next|prev>',
    defaultKeys: 'none',
    fakeNotionKeys: 'META+] (next), META+[ (prev)',
    desc: 'Reorder active tab right / left within active frame',
    resolve: (arg) => {
      const step = resolveStepArg(arg);
      return step ? () => moveTabInActiveFrame(step) : null;
    },
  },
  {
    name: 'scroll-tabs',
    options: '<next|prev>',
    defaultKeys: 'none',
    fakeNotionKeys: 'ALTMETA+] (next), ALTMETA+[ (prev)',
    desc: 'Scroll HUD tab bar viewport right / left',
    resolve: (arg) => {
      const step = resolveStepArg(arg);
      return step ? () => scrollActiveFrameTabs(step) : null;
    },
  },
  {
    name: 'max-frame',
    options: '<h|v>',
    defaultKeys: 'none',
    fakeNotionKeys: 'META+H (h), META+V (v)',
    desc: 'Maximize / restore active frame full horizontal width (h) or vertical height (v)',
    resolve: (arg) => {
      const a = (arg || '').toLowerCase();
      if (a === 'h' || a === 'width' || a === 'horizontal') return () => toggleMaximizeFrameDirection('v');
      if (a === 'v' || a === 'height' || a === 'vertical') return () => toggleMaximizeFrameDirection('h');
      return null;
    },
  },
  {
    name: 'raise',
    defaultKeys: 'none',
    fakeNotionKeys: 'ALTMETA+R',
    desc: 'Raise focused window to top of z-order',
    resolve: () => () => {
      const w = getActiveContextWindow();
      if (w) w.raise();
    },
  },
  {
    name: 'prev-ws',
    defaultKeys: 'META+F9 Enter',
    desc: 'Switch to previous workspace or native full-screen Space',
    resolve: () => () => switchToPreviousWorkspaceOrFullScreen(),
  },
  {
    name: 'last-win',
    options: '<ws|other|any>',
    defaultKeys: 'META+G Enter (ws) / Tab (other) / G (any)',
    desc: 'Jump to last focused window in current WS, other WS, or anywhere',
    resolve: (arg) => {
      const a = (arg || 'any').toLowerCase();
      if (a === 'ws' || a === 'cur' || a === 'current') return () => switchToLastWindowInCurrentSpace();
      if (a === 'other') return () => switchToPreviousTabInOtherWorkspace();
      if (a === 'any') return () => switchToAnyLastWindow();
      return null;
    },
  },
  {
    name: 'toggle-vm',
    defaultKeys: 'META+F8 Enter',
    desc: 'Toggle focus between Physical monitor and last Virtual Monitor',
    resolve: () => () => toggleFocusBetweenPhysicalAndLastVM(),
  },
  {
    name: 'restore-vms',
    defaultKeys: 'none',
    desc: 'Restore saved Virtual Monitors & monitor layout (Command Panel: rv)',
    resolve: () => () => restoreSavedVirtualMonitors(),
  },
  {
    name: 'restore-all',
    defaultKeys: 'none',
    desc: 'Restore ALL: layouts + VMs + launch & place apps (Command Panel: r)',
    resolve: () => () => {
      restoreSavedLayout(true);
      restoreAndLaunchWindowAssignments(false);
    },
  },
  {
    name: 'reload',
    defaultKeys: 'none',
    desc: 'Reload Phoenix configuration (Command Panel: re)',
    resolve: () => () => {
      notifyToast('⟳ Reloading Phoenix...', 1.5);
      Timer.after(0.1, () => {
        try {
          Phoenix.reload();
        } catch (e) {}
      });
    },
  },
  {
    name: 'quit',
    defaultKeys: '<space>quit',
    desc: 'Restore windows and quit Phoenix',
    resolve: () => () => {
      quitHost();
    },
  },
];

export function findKeybindAction(name: string): KeybindActionDef | null {
  const q = (name || '').trim().toLowerCase();
  return KEYBIND_ACTIONS.find((a) => a.name === q) || null;
}

export function getAdditionalKeysForAction(actionName: string): string[] {
  const out: string[] = [];
  for (const ov of STATE.keyOverrides) {
    if (ov.action !== actionName || ov.op === 'remove') continue;
    const curTo = (ov.toRaw ? parseVimKeySpec(ov.toRaw)?.spec : null) || ov.toSpec || '';
    const keyLabel = ov.toRaw || curTo;
    if (!keyLabel) continue;
    out.push(ov.actionArg ? `${ov.actionArg}:${keyLabel}` : keyLabel);
  }
  return out;
}

export function registerModeKeybindings(): void {
  refreshModifierArrays();
  clearManagedKeys();
  pendingDefaultBindings = [];
  registerSharedKeybindings();
  if (STATE.fakeNotionWM) {
    registerFakeNotionWMKeybindings();
  } else {
    registerHerbstluftWMKeybindings();
  }

  const collected = pendingDefaultBindings;
  pendingDefaultBindings = null;

  // Snapshot built-in defaults (last write wins if a mode overrides a shared key)
  const defaultMap = new Map<string, ManagedBindingDef>();
  for (const def of collected) {
    defaultMap.set(def.spec, def);
  }
  lastDefaultBindingsMap = defaultMap;

  // Apply user key overrides (rebind / add / remove — supporting both key-to-key and action-to-key).
  // Re-resolve fromRaw / toRaw dynamically against the CURRENT CONFIG.MOD / CONFIG.ALTMOD
  // so symbolic references like "meta-backspace" or "altmeta-c" always follow <space>meta changes!
  const effectiveMap = new Map<string, ManagedBindingDef>(defaultMap);
  for (const ov of STATE.keyOverrides) {
    const dynFrom = ov.fromRaw ? parseVimKeySpec(ov.fromRaw) : null;
    const resolvedFromSpec = dynFrom ? dynFrom.spec : ov.fromSpec;
    if (ov.op === 'remove') {
      effectiveMap.delete(resolvedFromSpec);
      continue;
    }
    const dynTo = ov.toRaw ? parseVimKeySpec(ov.toRaw) : null;
    const resolvedToSpec = dynTo ? dynTo.spec : ov.toSpec;
    const resolvedToKey = dynTo ? dynTo.key : ov.toKey;
    const resolvedToMods = dynTo ? dynTo.mods : ov.toMods;
    if (!resolvedToSpec || !resolvedToKey || !resolvedToMods) continue;

    let callback: (() => void) | null = null;
    let label: string | undefined;
    if (ov.action) {
      const actionDef = findKeybindAction(ov.action);
      if (actionDef) {
        callback = actionDef.resolve(ov.actionArg);
        label = `${actionDef.name}${ov.actionArg ? ' ' + ov.actionArg : ''}`;
        if (callback) {
          if (NAV_ACTION_NAMES.has(actionDef.name)) {
            NAV_CALLBACKS.add(callback);
          } else if (NON_REPEATABLE_ACTION_NAMES.has(actionDef.name)) {
            NEVER_RECORDED_CALLBACKS.add(callback);
          }
        }
      }
      if (ov.op === 'rebind' && resolvedFromSpec) {
        effectiveMap.delete(resolvedFromSpec);
      }
    } else {
      const src = defaultMap.get(resolvedFromSpec) || effectiveMap.get(resolvedFromSpec);
      if (src) {
        callback = src.callback;
        label = src.label;
        if (ov.op === 'rebind') {
          effectiveMap.delete(resolvedFromSpec);
        }
      }
    }

    if (!callback) continue;
    effectiveMap.set(resolvedToSpec, {
      spec: resolvedToSpec,
      key: resolvedToKey,
      mods: [...resolvedToMods],
      callback,
      label,
    });
  }

  // Instantiate final Carbon hotkeys
  for (const def of effectiveMap.values()) {
    const actionName = (def.label || '').split(/\s+/)[0] || '';
    const kh = new Key(def.key, def.mods, () => {
      if (STATE.wmPaused || STATE.hotkeysPassthrough || STATE.promptModal || STATE.helpSearchModal) return;
      if (isManagedKeyInactive(def.spec, actionName, getActiveKeysInactiveForFocusedWindow())) return;
      const prevAct = STATE.lastActionLabel;
      const prevNav = STATE.lastNavLabel;
      const displayLabel = def.label ? `${def.label} (${def.spec})` : def.spec;
      recordLastExecutedAction(displayLabel, def.callback);
      def.callback();
      if (
        STATE.hudVisible &&
        !STATE.monitorLayoutMode &&
        (STATE.lastActionLabel !== prevAct || STATE.lastNavLabel !== prevNav)
      ) {
        renderPersistentHUD();
      }
    });
    (kh as Key & { __spec?: string; __label?: string }).__spec = def.spec;
    (kh as Key & { __spec?: string; __label?: string }).__label = def.label || '';
    STATE.managedKeys.push(kh);
  }

  syncManagedHotkeysRegistration();
}

export function applyKeyOverrideCommand(rawArgs: string): { ok: boolean; message: string } {
  const parts = rawArgs.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return {
      ok: false,
      message: 'Usage: keybind rebind <old> <new> | add <src> <new> | remove <key|#> | reset',
    };
  }

  const op = parts[0].toLowerCase();

  if (op === 'reset' || op === 'clear') {
    const count = STATE.keyOverrides.length;
    STATE.keyOverrides = [];
    saveUserPrefs();
    registerModeKeybindings();
    return {
      ok: true,
      message: `Reset ${count} key override${count === 1 ? '' : 's'} to defaults`,
    };
  }

  if (op === 'remove' || op === 'rm' || op === 'del' || op === 'delete') {
    const rmTokens = parts.slice(1).join(' ').split(/[\s,]+/).filter(Boolean);
    if (rmTokens.length === 0) {
      return { ok: false, message: 'Usage: unkeybind <key> or unkeybind <1 2 ...>' };
    }

    // 1. Remove existing override(s) by 1-based running number
    if (rmTokens.every((t) => /^\d+$/.test(t))) {
      const nums = new Set(rmTokens.map((t) => parseInt(t, 10)));
      const before = STATE.keyOverrides.length;
      STATE.keyOverrides = STATE.keyOverrides.filter((_, idx) => !nums.has(idx + 1));
      const removed = before - STATE.keyOverrides.length;
      if (removed === 0) {
        return { ok: false, message: `No key override at #${rmTokens.join(', #')}` };
      }
      saveUserPrefs();
      registerModeKeybindings();
      return {
        ok: true,
        message: `Removed ${removed} key override${removed === 1 ? '' : 's'}`,
      };
    }

    const rawTarget = parts.slice(1).join(' ').trim();
    const parsed = parseVimKeySpec(rawTarget);
    if (!parsed) {
      return { ok: false, message: `Invalid key spec "${rawTarget}" (e.g. altmeta-s, a-space)` };
    }

    const resolveOvFrom = (ov: (typeof STATE.keyOverrides)[number]) =>
      (ov.fromRaw ? parseVimKeySpec(ov.fromRaw)?.spec : null) || ov.fromSpec;
    const resolveOvTo = (ov: (typeof STATE.keyOverrides)[number]) =>
      (ov.toRaw ? parseVimKeySpec(ov.toRaw)?.spec : null) || ov.toSpec;

    // If this spec matches an existing custom rebind/add target, remove that override;
    // otherwise record a 'remove' override to disable the built-in shortcut.
    const existingCustomIdx = STATE.keyOverrides.findIndex(
      (ov) => (ov.op === 'add' || ov.op === 'rebind') && resolveOvTo(ov) === parsed.spec
    );
    if (existingCustomIdx >= 0) {
      STATE.keyOverrides.splice(existingCustomIdx, 1);
      saveUserPrefs();
      registerModeKeybindings();
      return { ok: true, message: `Removed custom mapping on ${rawTarget} (${parsed.spec})` };
    }

    if (!lastDefaultBindingsMap.has(parsed.spec)) {
      return { ok: false, message: `No built-in shortcut found for "${rawTarget}" (${parsed.spec})` };
    }

    STATE.keyOverrides = STATE.keyOverrides.filter(
      (ov) => !(ov.op === 'remove' && resolveOvFrom(ov) === parsed.spec)
    );
    STATE.keyOverrides.push({
      op: 'remove',
      fromSpec: parsed.spec,
      fromRaw: rawTarget,
    });
    saveUserPrefs();
    registerModeKeybindings();
    return { ok: true, message: `Disabled shortcut ${rawTarget} (${parsed.spec})` };
  }

  const resolveOvFrom = (ov: (typeof STATE.keyOverrides)[number]) =>
    (ov.fromRaw ? parseVimKeySpec(ov.fromRaw)?.spec : null) || ov.fromSpec;
  const resolveOvTo = (ov: (typeof STATE.keyOverrides)[number]) =>
    (ov.toRaw ? parseVimKeySpec(ov.toRaw)?.spec : null) || ov.toSpec;

  const commitActionBinding = (
    effectiveOp: 'rebind' | 'add',
    actionDef: NonNullable<ReturnType<typeof findKeybindAction>>,
    actionArg: string | undefined,
    toRaw: string
  ): { ok: boolean; message: string } => {
    const toParsed = parseVimKeySpec(toRaw);
    if (!toParsed) {
      return { ok: false, message: `Invalid target key "${toRaw}" (e.g. meta-s, a-space, f12)` };
    }
    if (!actionDef.resolve(actionArg)) {
      return {
        ok: false,
        message: actionDef.options
          ? `Action "${actionDef.name}" requires option ${actionDef.options}`
          : `Invalid option for action "${actionDef.name}"`,
      };
    }
    const actionLabel = actionArg ? `${actionDef.name} ${actionArg}` : actionDef.name;
    STATE.keyOverrides = STATE.keyOverrides.filter((ov) => {
      if (resolveOvTo(ov) === toParsed.spec) return false;
      if (ov.op === 'remove' && resolveOvFrom(ov) === toParsed.spec) return false;
      return true;
    });
    STATE.keyOverrides.push({
      op: effectiveOp,
      fromSpec: actionLabel,
      fromRaw: actionLabel,
      toSpec: toParsed.spec,
      toKey: toParsed.key,
      toMods: toParsed.mods,
      toRaw,
      action: actionDef.name,
      actionArg,
    });
    saveUserPrefs();
    registerModeKeybindings();
    return {
      ok: true,
      message: `Bound ${toRaw} (${toParsed.spec}) → ${actionLabel}`,
    };
  };

  // Support herbstluftwm-style key-first syntax with arbitrary multi-word args:
  //   kb <key> <action> [multi-word args...]
  // e.g. `kb a-3 spawn grim "$HOME/Pictures/$(date +%Y-%m-%d-%H%M%S).png"`
  if (parts.length >= 2 && op !== 'rebind' && op !== 'add' && !findKeybindAction(op)) {
    const keyFirst = parseVimKeySpec(parts[0]);
    const actionSecond = findKeybindAction(parts[1]);
    if (keyFirst && actionSecond) {
      const actionArg = parts.length >= 3 ? parts.slice(2).join(' ') : undefined;
      return commitActionBinding('add', actionSecond, actionArg, parts[0]);
    }
  }

  if (op === 'rebind' || op === 'add' || findKeybindAction(op)) {
    const isShorthandAction = op !== 'rebind' && op !== 'add';
    const effectiveOp: 'rebind' | 'add' = op === 'rebind' ? 'rebind' : 'add';
    const args = isShorthandAction ? parts : parts.slice(1);
    if (args.length < 2) {
      return { ok: false, message: `Usage: keybind <key> <action [args...]> | ${effectiveOp} <action [opt] | srcKey> <newKey>` };
    }

    // 1. Check if first arg is a named action (e.g. "kb zoom m-z", "kb add focus left a-left")
    const actionDef = findKeybindAction(args[0]);
    if (actionDef) {
      const actionArg = args.length >= 3 ? args.slice(1, -1).join(' ') : undefined;
      const toRaw = args[args.length - 1];
      return commitActionBinding(effectiveOp, actionDef, actionArg, toRaw);
    }

    // 2. Otherwise key-to-key rebind / add (e.g. "kb rebind altmeta-s meta-s")
    const fromRaw = args[0];
    const toRaw = args[1];
    const fromParsed = parseVimKeySpec(fromRaw);
    const toParsed = parseVimKeySpec(toRaw);
    if (!fromParsed) {
      return { ok: false, message: `Invalid action or source key "${fromRaw}"` };
    }
    if (!toParsed) {
      return { ok: false, message: `Invalid target key "${toRaw}" (e.g. meta-s, a-space)` };
    }
    if (!lastDefaultBindingsMap.has(fromParsed.spec)) {
      return {
        ok: false,
        message: `No built-in shortcut found for "${fromRaw}" (${fromParsed.spec})`,
      };
    }

    // Deduplicate identical override for same (op, fromSpec, toSpec) or previous rebind of same fromSpec
    STATE.keyOverrides = STATE.keyOverrides.filter((ov) => {
      if (effectiveOp === 'rebind' && ov.op === 'rebind' && resolveOvFrom(ov) === fromParsed.spec) return false;
      if (resolveOvTo(ov) === toParsed.spec) return false;
      if (ov.op === 'remove' && resolveOvFrom(ov) === toParsed.spec) return false;
      return true;
    });
    STATE.keyOverrides.push({
      op: effectiveOp,
      fromSpec: fromParsed.spec,
      toSpec: toParsed.spec,
      toKey: toParsed.key,
      toMods: toParsed.mods,
      fromRaw,
      toRaw,
    });
    saveUserPrefs();
    registerModeKeybindings();
    return {
      ok: true,
      message:
        effectiveOp === 'rebind'
          ? `Rebound ${fromRaw} (${fromParsed.spec}) → ${toRaw} (${toParsed.spec})`
          : `Added ${toRaw} (${toParsed.spec}) ← ${fromRaw} (${fromParsed.spec})`,
    };
  }

  return {
    ok: false,
    message: `Unknown key subcommand "${op}" (use rebind, add, remove, reset)`,
  };
}

const META_MOD_TOKENS: Record<string, ModifierKey> = {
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

const META_MOD_ORDER: ModifierKey[] = ['ctrl', 'alt', 'shift', 'cmd'];

function parseModifierSpec(raw: string): ModifierKey[] | null {
  const cleaned = (raw || '').trim().replace(/^<|>$/g, '').toLowerCase();
  if (!cleaned) return null;
  const tokens = cleaned.split(/[-+]+/).filter(Boolean);
  if (tokens.length === 0) return null;
  const modSet = new Set<ModifierKey>();
  for (const t of tokens) {
    const mapped = META_MOD_TOKENS[t];
    if (!mapped) return null;
    modSet.add(mapped);
  }
  return META_MOD_ORDER.filter((m) => modSet.has(m));
}

export function applyMetaCommand(rawArgs: string): { ok: boolean; message: string } {
  const parts = rawArgs.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return {
      ok: true,
      message: `Current: META = ${META_LABEL}, ALTMETA = ${ALTMETA_LABEL}`,
    };
  }

  const first = parts[0].toLowerCase();
  if (first === 'reset') {
    setMetaModifiers(DEFAULT_META, DEFAULT_ALTMETA);
    saveUserPrefs();
    registerAllKeybindings();
    renderPersistentHUD();
    return {
      ok: true,
      message: `Reset modifiers: META = ${META_LABEL}, ALTMETA = ${ALTMETA_LABEL}`,
    };
  }

  if (first === 'altmeta' || first === 'altmod') {
    if (parts.length < 2) {
      return { ok: false, message: 'Usage: meta altmeta <mods> (e.g. meta altmeta c-a-s)' };
    }
    const nextAlt = parseModifierSpec(parts[1]);
    if (!nextAlt) {
      return { ok: false, message: `Invalid modifier spec "${parts[1]}" (use c/a/s/m, e.g. c-a-s)` };
    }
    setMetaModifiers(KEY_CONFIG.META, nextAlt);
    saveUserPrefs();
    registerAllKeybindings();
    renderPersistentHUD();
    return {
      ok: true,
      message: `Updated ALTMETA = ${ALTMETA_LABEL} (META = ${META_LABEL})`,
    };
  }

  const nextMeta = parseModifierSpec(parts[0]);
  if (!nextMeta) {
    return { ok: false, message: `Invalid modifier spec "${parts[0]}" (use c/a/s/m, e.g. c-a, m, c-a-m)` };
  }

  let nextAltMeta: ModifierKey[] | undefined;
  if (parts.length >= 2) {
    const parsedAlt = parseModifierSpec(parts[1]);
    if (!parsedAlt) {
      return { ok: false, message: `Invalid ALTMETA spec "${parts[1]}" (use c/a/s/m, e.g. c-a-s)` };
    }
    nextAltMeta = parsedAlt;
  }

  setMetaModifiers(nextMeta, nextAltMeta);
  saveUserPrefs();
  registerAllKeybindings();
  renderPersistentHUD();
  return {
    ok: true,
    message: `Remapped META = ${META_LABEL}, ALTMETA = ${ALTMETA_LABEL}`,
  };
}

export function registerAllKeybindings(): void {
  refreshModifierArrays();
  clearMasterKeys();
  // --- Always-Active Master Controls ---
  bindMasterKey('f12', MOD, () => togglePauseWindowManagement());
  bindMasterKey('f12', ALTMOD, () => toggleHotkeysPassthrough());

  // --- WM Mode Switch: META+F11 -> herbstluftwm, ALTMETA+F11 -> fakeNotionWM ---
  bindMasterKey('f11', MOD, () => {
    if (STATE.wmPaused || STATE.hotkeysPassthrough) return;
    toggleFakeNotionWMMode(false);
  });
  bindMasterKey('f11', ALTMOD, () => {
    if (STATE.wmPaused || STATE.hotkeysPassthrough) return;
    toggleFakeNotionWMMode(true);
  });

  registerModeKeybindings();
}
