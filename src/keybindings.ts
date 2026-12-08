import {
  attachTaggedWindowsToActiveFrame,
  clearAllTags,
  cycleFrameFocus,
  destroyActiveFrame,
  getActiveContextWindow,
  moveFocusedWindowToOrFromScratchpad,
  moveTabInActiveFrame,
  scrollActiveFrameTabs,
  splitActiveFrame,
  switchTabInActiveFrame,
  toggleFloatFocusedWindow,
  toggleMaximizeFrameDirection,
  toggleScratchpad,
  toggleShadeFocusedWindow,
  toggleTagFocusedWindow,
} from './actions';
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
  hlwmCycleAllWindows,
  hlwmCycleLayout,
  hlwmFocusDirection,
  hlwmMinimizeFocusedWindow,
  hlwmMoveFocusedWindowToWorkspace,
  hlwmResizeDirection,
  hlwmShiftDirection,
  hlwmSplitExplode,
  hlwmTogglePseudotile,
  hlwmToggleWorkspaceFloating,
  hlwmToggleWorkspaceZoom,
  hlwmUnminimizeLastWindow,
} from './herbstluftwm';
import { notifyToast, renderFrameTabBars, renderPersistentHUD } from './hud';
import { applyLayout } from './layout';
import {
  enterMonitorLayoutMode,
  enterResizeMode,
  exitMonitorLayoutMode,
  exitResizeMode,
  syncManagedHotkeysRegistration,
  toggleHotkeysPassthrough,
  togglePauseWindowManagement,
} from './modes';
import {
  restoreAndLaunchWindowAssignments,
  restoreSavedLayout,
  restoreWindowAssignments,
  saveCurrentLayout,
  saveWMMode,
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
  showKeybindingsHelp,
} from './prompts';
import {
  STATE,
  createDefaultScratchpadTree,
  createDefaultWorkspaceTree,
  createFrameNode,
  currentScreen,
  getActiveWorkspace,
  getScreenState,
} from './state';
import { getLeafFrames, normalizeFrameTabsAndScroll } from './tree';
import { saveUserPrefs } from './userPrefs';
import {
  canonicalKeySpec,
  cycleVirtualMonitorsOnScreen,
  parseVimKeySpec,
  virtualizeOrDockCurrentWorkspace,
} from './virtualMonitors';
import { cycleWorkspace, focusScreen, switchToWorkspace } from './workspaces';
import type { WMMode } from './types/wm';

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
}

let pendingDefaultBindings: ManagedBindingDef[] | null = null;
let lastDefaultBindingsMap = new Map<string, ManagedBindingDef>();

/**
 * Registers a managed hotkey (buffered during registerModeKeybindings so user keyOverrides
 * for rebind/add/remove are applied cleanly before instantiating Carbon hotkeys).
 */
export function bindKey(key: string, modifiers: ModifierKey[], callback: () => void): void {
  const spec = canonicalKeySpec(key, modifiers);
  if (pendingDefaultBindings) {
    pendingDefaultBindings.push({ spec, key, mods: [...modifiers], callback });
    return;
  }
  const kh = new Key(key, modifiers, () => {
    if (STATE.wmPaused || STATE.hotkeysPassthrough) return;
    callback();
  });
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
    sp.box = { x: 0.14, y: 0.14, w: 0.72, h: 0.72 };
    allSpHashes.forEach((h) => {
      if (!newSpRoot.tabs.includes(h)) newSpRoot.tabs.push(h);
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    });
    normalizeFrameTabsAndScroll(newSpRoot);
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: sp.focused });
    notifyToast('Reset Scratchpad to default layout', 1.2);
    return;
  }

  const ws = getActiveWorkspace(ss);
  ws.zoomed = false;
  const allHashes = getLeafFrames(ws.root).reduce<number[]>((acc, f) => acc.concat(f.tabs), []);

  if (STATE.wmMode === 'herbstluftwm') {
    const singleFrame = createFrameNode('F');
    singleFrame.layout = 'vertical';
    ws.root = singleFrame;
    ws.activeFrameId = singleFrame.id;
    allHashes.forEach((h) => {
      if (!singleFrame.tabs.includes(h)) singleFrame.tabs.push(h);
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    });
    normalizeFrameTabsAndScroll(singleFrame);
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
    target.tabs.push(h);
    if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
  });
  normalizeFrameTabsAndScroll(firstFrame);
  if (secondFrame !== firstFrame) normalizeFrameTabsAndScroll(secondFrame);
  applyLayout(scr, { forceResize: true, raiseAll: true, focusActive: false });
  notifyToast(`Reset ${ws.name} to default 1/2 split`, 1.2);
}

function resetAllWorkspacesToModeDefault(targetMode: WMMode): void {
  const defaultLayout = targetMode === 'herbstluftwm' ? 'vertical' : 'max';

  for (const scr of Screen.all()) {
    const ss = getScreenState(scr);
    if (!ss) continue;

    // Reset EVERY workspace on this screen to the target mode's default (preserving each WS's windows)
    for (const ws of ss.workspaces) {
      ws.zoomed = false;
      const allHashes = getLeafFrames(ws.root).reduce<number[]>((acc, f) => acc.concat(f.tabs), []);
      const newRoot = createDefaultWorkspaceTree();
      ws.root = newRoot;
      const leaves = getLeafFrames(newRoot);
      for (const f of leaves) f.layout = defaultLayout;
      const firstFrame = leaves[0];
      const secondFrame = leaves[1] || firstFrame;
      ws.activeFrameId = firstFrame.id;

      if (targetMode === 'herbstluftwm' || secondFrame === firstFrame) {
        allHashes.forEach((h) => {
          if (!firstFrame.tabs.includes(h)) firstFrame.tabs.push(h);
          if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
        });
        normalizeFrameTabsAndScroll(firstFrame);
      } else {
        allHashes.forEach((h, i) => {
          const target = i % 2 === 0 ? firstFrame : secondFrame;
          if (!target.tabs.includes(h)) target.tabs.push(h);
          if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
        });
        normalizeFrameTabsAndScroll(firstFrame);
        normalizeFrameTabsAndScroll(secondFrame);
      }
    }

    // Reset Scratchpad to the target mode's default (preserving Scratchpad windows)
    const sp = ss.scratchpad;
    const allSpHashes = getLeafFrames(sp.root).reduce<number[]>((acc, f) => acc.concat(f.tabs), []);
    const newSpRoot = createDefaultScratchpadTree();
    newSpRoot.layout = defaultLayout;
    sp.root = newSpRoot;
    sp.activeFrameId = newSpRoot.id;
    sp.zoomed = false;
    sp.box = { x: 0.14, y: 0.14, w: 0.72, h: 0.72 };
    allSpHashes.forEach((h) => {
      if (!newSpRoot.tabs.includes(h)) newSpRoot.tabs.push(h);
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    });
    normalizeFrameTabsAndScroll(newSpRoot);

    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  }
}

/**
 * Switches window management mode to 'notionwm' (META+F11) or 'herbstluftwm' (ALTMETA+F11),
 * persists the mode, rebinds the active keymap, and restores that mode's saved layout
 * (or resets ALL workspaces/frames to that mode's default if no saved layout exists).
 */
export function switchWMModeAndReset(targetMode: WMMode): void {
  if (STATE.resizeMode) exitResizeMode();
  if (STATE.monitorLayoutMode) exitMonitorLayoutMode();
  if (STATE.helpOpen) closeHelpOverlay();

  STATE.wmMode = targetMode;
  saveWMMode(targetMode);
  registerModeKeybindings();

  const restored = restoreSavedLayout(true);
  if (!restored) {
    resetAllWorkspacesToModeDefault(targetMode);
  } else {
    const scr = currentScreen();
    if (scr) {
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    }
  }

  const wmLabel = targetMode === 'herbstluftwm' ? 'herbstluftwm' : 'NotionWM';
  notifyToast(
    restored
      ? `WM Mode: ${wmLabel} (restored saved layout)`
      : `WM Mode: ${wmLabel} (defaulted all workspaces)`,
    2.0
  );
}

function registerSharedKeybindings(): void {
  // --- Screen, Virtual Monitors & Workspaces ---
  bindKey('escape', MOD, () => {
    if (cycleVirtualMonitorsOnScreen(1)) return;
    const scr = currentScreen();
    if (scr) focusScreen(scr.next());
  });
  bindKey('escape', ALTMOD, () => {
    if (cycleVirtualMonitorsOnScreen(-1)) return;
    const scr = currentScreen();
    if (scr) focusScreen(scr.previous());
  });

  for (let i = 1; i <= 9; i++) {
    const wsIdx = i - 1;
    bindKey(String(i), MOD, () => switchToWorkspace(wsIdx));
  }
  bindKey('0', MOD, () => switchToWorkspace(9));

  bindKey('f1', MOD, () => {
    const s = Screen.all()[0];
    if (s) focusScreen(s);
  });
  bindKey('f2', MOD, () => {
    const s = Screen.all()[1];
    if (s) focusScreen(s);
  });
  bindKey('f3', MOD, () => {
    const s = Screen.all()[2];
    if (s) focusScreen(s);
  });

  bindKey('`', MOD, () => cycleWorkspace(1));
  bindKey('`', ALTMOD, () => cycleWorkspace(-1));

  // Restore layouts / Unified Save ALL (layouts, VMs, floating, & window map)
  bindKey('f5', MOD, () => restoreSavedLayout(false));
  bindKey('f5', ALTMOD, () => saveCurrentLayout());

  // Restore/place open windows into saved workspaces & frames / Save common user prefs
  bindKey('f6', MOD, () => restoreWindowAssignments(false));
  bindKey('f6', ALTMOD, () => {
    saveUserPrefs();
    notifyToast(
      `💾 Saved common prefs (META=${META_LABEL}, ${STATE.keyOverrides.length} overrides, ${STATE.windowKeybinds.length} shortcuts, gap ${CONFIG.GAP}px)`,
      1.6
    );
  });

  // Restore + launch closed/unavailable apps into matching workspaces & frames
  bindKey('f7', MOD, () => restoreAndLaunchWindowAssignments(false));

  // Virtual Monitors (no mirroring: 1 unique workspace per monitor)
  bindKey('f8', MOD, () => queryVirtualMonitor());
  bindKey('f8', ALTMOD, () => virtualizeOrDockCurrentWorkspace());
  bindKey('f8', CTRLMOD, () => enterMonitorLayoutMode());

  // Query/rename workspace; Reset workspace (or Scratchpad when open)
  bindKey('f9', MOD, () => queryWorkspace());
  bindKey('f9', ALTMOD, () => resetCurrentWorkspaceOrScratchpad());

  // Shared utilities
  bindKey('return', MOD, () => launchTerminal());
  bindKey('g', MOD, () => queryGoToWindow());
  bindKey('g', ALTMOD, () => queryPullWindowToActiveFrame());
  bindKey('g', CTRLMOD, () => querySendWindowToWorkspace());
  bindKey('k', CTRLALTMOD, () => queryBindWindowKeybind());
  bindKey('m', MOD, () => queryShellCommand());
  bindKey('/', MOD, () => showKeybindingsHelp());
  bindKey('u', ALTMOD, () => {
    STATE.hudVisible = !STATE.hudVisible;
    saveUserPrefs();
    renderPersistentHUD();
  });
  bindKey('b', MOD, () => {
    CONFIG.SHOW_FRAME_TAB_BARS = !CONFIG.SHOW_FRAME_TAB_BARS;
    saveUserPrefs();
    renderFrameTabBars();
    notifyToast(`Per-frame tab bars: ${CONFIG.SHOW_FRAME_TAB_BARS ? 'ON' : 'OFF'}`, 1.1);
  });

  // Tags (work in both modes)
  bindKey('t', MOD, () => toggleTagFocusedWindow());
  bindKey('t', ALTMOD, () => clearAllTags());
  bindKey('n', MOD, () => attachTaggedWindowsToActiveFrame());
}

function registerNotionWMKeybindings(): void {
  for (let i = 1; i <= 9; i++) {
    const idx = i - 1;
    bindKey(String(i), ALTMOD, () => {
      const screens = Screen.all();
      if (screens[idx]) focusScreen(screens[idx]);
    });
  }

  // Forward / Backward circulate split focus
  bindKey('tab', MOD, () => cycleFrameFocus(1));
  bindKey('tab', ALTMOD, () => cycleFrameFocus(-1));

  // Raise focused object
  bindKey('r', ALTMOD, () => {
    const w = getActiveContextWindow();
    if (w) w.raise();
  });

  // Scratchpad
  bindKey('space', MOD, () => toggleScratchpad());
  bindKey('space', ALTMOD, () => moveFocusedWindowToOrFromScratchpad());

  // Client windows
  bindKey('l', ALTMOD, () =>
    applyLayout(currentScreen(), { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true })
  );
  bindKey('c', ALTMOD, () => {
    const w = getActiveContextWindow();
    if (w && w.app()) w.app().terminate({ force: false });
  });
  bindKey('c', MOD, () => {
    const w = getActiveContextWindow();
    if (w) w.close();
  });
  bindKey('q', MOD, () => toggleNativeFullScreen());
  bindKey('z', MOD, () => toggleShadeFocusedWindow());
  bindKey('s', ALTMOD, () => toggleShadeFocusedWindow());

  // Frames & Tabs
  bindKey('r', MOD, () => enterResizeMode());
  bindKey('h', MOD, () => toggleMaximizeFrameDirection('v'));
  bindKey('v', MOD, () => toggleMaximizeFrameDirection('h'));

  bindKey('a', MOD, () => switchTabInActiveFrame(0, false));
  bindKey('s', MOD, () => switchTabInActiveFrame(1, false));
  bindKey('d', MOD, () => switchTabInActiveFrame(2, false));
  bindKey('f', MOD, () => switchTabInActiveFrame(3, false));

  bindKey('.', MOD, () => switchTabInActiveFrame(1, true));
  bindKey(',', MOD, () => switchTabInActiveFrame(-1, true));

  bindKey(']', ALTMOD, () => scrollActiveFrameTabs(1));
  bindKey('[', ALTMOD, () => scrollActiveFrameTabs(-1));
  bindKey(']', MOD, () => moveTabInActiveFrame(1));
  bindKey('[', MOD, () => moveTabInActiveFrame(-1));

  // Tilings
  bindKey('w', MOD, () => cycleFrameFocus(1));
  bindKey('w', ALTMOD, () => cycleFrameFocus(-1));
  bindKey('i', MOD, () => splitActiveFrame('h'));
  bindKey('i', ALTMOD, () => splitActiveFrame('v'));
  bindKey('x', MOD, () => destroyActiveFrame());

  // Utilities
  bindKey('j', MOD, () => queryShellCommand());
  bindKey('l', MOD, () => {
    Task.run('/usr/bin/pmset', ['displaysleepnow']);
  });
  bindKey('d', ALTMOD, () => toggleFloatFocusedWindow());
}

function registerHerbstluftWMKeybindings(): void {
  // Move focused window to workspace 1..10 (ALTMETA + 1..9, 0 -> move_index)
  for (let i = 1; i <= 9; i++) {
    const wsIdx = i - 1;
    bindKey(String(i), ALTMOD, () => hlwmMoveFocusedWindowToWorkspace(wsIdx));
  }
  bindKey('0', ALTMOD, () => hlwmMoveFocusedWindowToWorkspace(9));

  // Directional focus: META + H/J/K/L & META + Arrows
  bindKey('h', MOD, () => hlwmFocusDirection('left'));
  bindKey('j', MOD, () => hlwmFocusDirection('down'));
  bindKey('k', MOD, () => hlwmFocusDirection('up'));
  bindKey('l', MOD, () => hlwmFocusDirection('right'));
  bindKey('left', MOD, () => hlwmFocusDirection('left'));
  bindKey('down', MOD, () => hlwmFocusDirection('down'));
  bindKey('up', MOD, () => hlwmFocusDirection('up'));
  bindKey('right', MOD, () => hlwmFocusDirection('right'));

  // Directional shift: ALTMETA + H/J/K/L & ALTMETA + Arrows
  bindKey('h', ALTMOD, () => hlwmShiftDirection('left'));
  bindKey('j', ALTMOD, () => hlwmShiftDirection('down'));
  bindKey('k', ALTMOD, () => hlwmShiftDirection('up'));
  bindKey('l', ALTMOD, () => hlwmShiftDirection('right'));
  bindKey('left', ALTMOD, () => hlwmShiftDirection('left'));
  bindKey('down', ALTMOD, () => hlwmShiftDirection('down'));
  bindKey('up', ALTMOD, () => hlwmShiftDirection('up'));
  bindKey('right', ALTMOD, () => hlwmShiftDirection('right'));

  // Direct directional resize: CTRL+META + H/J/K/L & Arrows
  bindKey('h', CTRLMOD, () => hlwmResizeDirection('left'));
  bindKey('j', CTRLMOD, () => hlwmResizeDirection('down'));
  bindKey('k', CTRLMOD, () => hlwmResizeDirection('up'));
  bindKey('l', CTRLMOD, () => hlwmResizeDirection('right'));
  bindKey('left', CTRLMOD, () => hlwmResizeDirection('left'));
  bindKey('down', CTRLMOD, () => hlwmResizeDirection('down'));
  bindKey('up', CTRLMOD, () => hlwmResizeDirection('up'));
  bindKey('right', CTRLMOD, () => hlwmResizeDirection('right'));

  // Frame splits & remove (hlwm autostart: u=bottom, o=right, r=remove, Ctrl+Space / ALTMETA+O = explode)
  bindKey('u', MOD, () => splitActiveFrame('h'));
  bindKey('o', MOD, () => splitActiveFrame('v'));
  bindKey('o', ALTMOD, () => hlwmSplitExplode());
  bindKey('space', CTRLMOD, () => hlwmSplitExplode());
  bindKey('r', MOD, () => destroyActiveFrame());
  bindKey('r', ALTMOD, () => enterResizeMode());

  // Cycle frame layout algorithm: vertical -> horizontal -> max -> grid
  bindKey('space', MOD, () => hlwmCycleLayout());

  // Scratchpad (META+S toggle, ALTMETA+Space move to/from Scratchpad) & Tag Floating (ALTMETA+S)
  bindKey('s', MOD, () => toggleScratchpad());
  bindKey('space', ALTMOD, () => moveFocusedWindowToOrFromScratchpad());
  bindKey('s', ALTMOD, () => hlwmToggleWorkspaceFloating());

  // Workspace zoom (tmux-style), native fullscreen, client floating, pseudotile & LIFO minimize/unminimize
  bindKey('f', MOD, () => hlwmToggleWorkspaceZoom());
  bindKey('f', ALTMOD, () => toggleNativeFullScreen());
  bindKey('f', CTRLMOD, () => toggleFloatFocusedWindow());
  bindKey('p', MOD, () => hlwmTogglePseudotile());
  bindKey('m', ALTMOD, () => hlwmMinimizeFocusedWindow());
  bindKey('m', CTRLMOD, () => hlwmUnminimizeLastWindow());

  // Cycle windows & workspaces
  bindKey('tab', MOD, () => hlwmCycleAllWindows(1));
  bindKey('tab', ALTMOD, () => hlwmCycleAllWindows(-1));
  bindKey('c', MOD, () => switchTabInActiveFrame(1, true));
  bindKey('c', ALTMOD, () => {
    const w = getActiveContextWindow();
    if (w) w.close();
  });
  bindKey('.', MOD, () => cycleWorkspace(1));
  bindKey(',', MOD, () => cycleWorkspace(-1));
  bindKey('delete', MOD, () => {
    if (cycleVirtualMonitorsOnScreen(1)) return;
    const scr = currentScreen();
    if (scr) focusScreen(scr.next());
  });

  bindKey('z', MOD, () => toggleShadeFocusedWindow());
}

export function registerModeKeybindings(): void {
  refreshModifierArrays();
  clearManagedKeys();
  pendingDefaultBindings = [];
  registerSharedKeybindings();
  if (__BUILD_WM_MODE__ === 'herbstluftwm') {
    registerHerbstluftWMKeybindings();
  } else if (__BUILD_WM_MODE__ === 'notionwm') {
    registerNotionWMKeybindings();
  } else if (STATE.wmMode === 'herbstluftwm') {
    registerHerbstluftWMKeybindings();
  } else {
    registerNotionWMKeybindings();
  }

  const collected = pendingDefaultBindings;
  pendingDefaultBindings = null;

  // Snapshot built-in defaults (last write wins if a mode overrides a shared key)
  const defaultMap = new Map<string, ManagedBindingDef>();
  for (const def of collected) {
    defaultMap.set(def.spec, def);
  }
  lastDefaultBindingsMap = defaultMap;

  // Apply user key overrides (rebind / add / remove) in order.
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

    const src = defaultMap.get(resolvedFromSpec) || effectiveMap.get(resolvedFromSpec);
    if (!src || !resolvedToSpec || !resolvedToKey || !resolvedToMods) continue;
    if (ov.op === 'rebind') {
      effectiveMap.delete(resolvedFromSpec);
    }
    effectiveMap.set(resolvedToSpec, {
      spec: resolvedToSpec,
      key: resolvedToKey,
      mods: [...resolvedToMods],
      callback: src.callback,
    });
  }

  // Instantiate final Carbon hotkeys
  for (const def of effectiveMap.values()) {
    const kh = new Key(def.key, def.mods, () => {
      if (STATE.wmPaused || STATE.hotkeysPassthrough) return;
      def.callback();
    });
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

  if (op === 'rebind' || op === 'add') {
    if (parts.length < 3) {
      return { ok: false, message: `Usage: keybind ${op} <srcKey> <newKey>` };
    }
    const fromRaw = parts[1];
    const toRaw = parts[2];
    const fromParsed = parseVimKeySpec(fromRaw);
    const toParsed = parseVimKeySpec(toRaw);
    if (!fromParsed) {
      return { ok: false, message: `Invalid source key "${fromRaw}" (e.g. altmeta-s, a-s-r)` };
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

    const resolveOvFrom = (ov: (typeof STATE.keyOverrides)[number]) =>
      (ov.fromRaw ? parseVimKeySpec(ov.fromRaw)?.spec : null) || ov.fromSpec;
    const resolveOvTo = (ov: (typeof STATE.keyOverrides)[number]) =>
      (ov.toRaw ? parseVimKeySpec(ov.toRaw)?.spec : null) || ov.toSpec;

    // Deduplicate identical override for same (op, fromSpec, toSpec) or previous rebind of same fromSpec
    STATE.keyOverrides = STATE.keyOverrides.filter((ov) => {
      if (op === 'rebind' && ov.op === 'rebind' && resolveOvFrom(ov) === fromParsed.spec) return false;
      if (resolveOvTo(ov) === toParsed.spec) return false;
      if (ov.op === 'remove' && resolveOvFrom(ov) === toParsed.spec) return false;
      return true;
    });
    STATE.keyOverrides.push({
      op,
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
        op === 'rebind'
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

  // --- WM Mode Switch & Reset: META+F11 -> NotionWM, ALTMETA+F11 -> herbstluftwm ---
  if (__BUILD_WM_MODE__ === 'both' || __BUILD_WM_MODE__ === 'notionwm') {
    bindMasterKey('f11', MOD, () => {
      if (STATE.wmPaused || STATE.hotkeysPassthrough) return;
      switchWMModeAndReset('notionwm');
    });
  }
  if (__BUILD_WM_MODE__ === 'both' || __BUILD_WM_MODE__ === 'herbstluftwm') {
    bindMasterKey('f11', ALTMOD, () => {
      if (STATE.wmPaused || STATE.hotkeysPassthrough) return;
      switchWMModeAndReset('herbstluftwm');
    });
  }

  registerModeKeybindings();
}
