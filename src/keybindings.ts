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
import { CONFIG } from './config';
import { notifyToast, renderFrameTabBars, renderPersistentHUD } from './hud';
import { applyLayout } from './layout';
import { enterResizeMode, toggleHotkeysPassthrough, togglePauseWindowManagement } from './modes';
import {
  restoreAndLaunchWindowAssignments,
  restoreSavedLayout,
  restoreWindowAssignments,
  saveCurrentLayout,
  saveWindowAssignments,
} from './persistence';
import {
  launchTerminal,
  queryGoToWindow,
  queryPullWindowToActiveFrame,
  queryShellCommand,
  queryWorkspace,
  showKeybindingsHelp,
} from './prompts';
import {
  STATE,
  createDefaultScratchpadTree,
  createDefaultWorkspaceTree,
  currentScreen,
  getActiveWorkspace,
  getScreenState,
} from './state';
import { getLeafFrames, normalizeFrameTabsAndScroll } from './tree';
import { cycleWorkspace, focusScreen, switchToWorkspace } from './workspaces';

const MOD = CONFIG.MOD;
const ALTMOD = CONFIG.ALTMOD;

/**
 * Registers a managed hotkey that can be cleanly enabled/disabled by Alt+F12 / Alt+Shift+F12.
 */
export function bindKey(key: string, modifiers: ModifierKey[], callback: () => void): Key {
  const kh = new Key(key, modifiers, () => {
    if (STATE.wmPaused || STATE.hotkeysPassthrough) return;
    callback();
  });
  STATE.managedKeys.push(kh);
  return kh;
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

export function registerAllKeybindings(): void {
  // --- Always-Active Master Controls: ONLY Alt+F12 & Alt+Shift+F12 ---
  bindMasterKey('f12', MOD, () => togglePauseWindowManagement());
  bindMasterKey('f12', ALTMOD, () => toggleHotkeysPassthrough());

  // --- Screen & Workspaces ---
  bindKey('escape', MOD, () => {
    const scr = currentScreen();
    if (scr) focusScreen(scr.next());
  });
  bindKey('escape', ALTMOD, () => {
    const scr = currentScreen();
    if (scr) focusScreen(scr.previous());
  });

  for (let i = 1; i <= 9; i++) {
    const wsIdx = i - 1;
    bindKey(String(i), MOD, () => switchToWorkspace(wsIdx));
    bindKey(String(i), ALTMOD, () => {
      const screens = Screen.all();
      if (screens[wsIdx]) focusScreen(screens[wsIdx]);
    });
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

  // Restore / Save Workspace & Scratchpad layout (ALTMETA = Shift+META saves)
  bindKey('f5', MOD, () => restoreSavedLayout(false));
  bindKey('f5', ALTMOD, () => saveCurrentLayout());

  // Restore / Save window/app-to-frame assignments (ALTMETA = Shift+META saves)
  bindKey('f6', MOD, () => restoreWindowAssignments(false));
  bindKey('f6', ALTMOD, () => saveWindowAssignments());

  // Restore + launch closed/unavailable apps into matching workspaces & frames (live HUD progress)
  bindKey('f7', MOD, () => restoreAndLaunchWindowAssignments(false));

  // Query/rename workspace; Reset workspace (or Scratchpad when open)
  bindKey('f9', MOD, () => queryWorkspace());
  bindKey('f9', ALTMOD, () => {
    const scr = currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) return;
    if (ss.scratchpad.visible) {
      const sp = ss.scratchpad;
      const allSpHashes = getLeafFrames(sp.root).reduce<number[]>((acc, f) => acc.concat(f.tabs), []);
      const newSpRoot = createDefaultScratchpadTree();
      sp.root = newSpRoot;
      sp.activeFrameId = newSpRoot.id;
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
    const allHashes = getLeafFrames(ws.root).reduce<number[]>((acc, f) => acc.concat(f.tabs), []);
    const newWsRoot = createDefaultWorkspaceTree();
    ws.root = newWsRoot;
    ws.activeFrameId = newWsRoot.first.id;
    const firstFrame = newWsRoot.first.type === 'frame' ? newWsRoot.first : getLeafFrames(newWsRoot)[0];
    const secondFrame = newWsRoot.second.type === 'frame' ? newWsRoot.second : getLeafFrames(newWsRoot)[1] || firstFrame;
    allHashes.forEach((h, i) => {
      const target = i % 2 === 0 ? firstFrame : secondFrame;
      target.tabs.push(h);
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    });
    normalizeFrameTabsAndScroll(firstFrame);
    normalizeFrameTabsAndScroll(secondFrame);
    applyLayout(scr, { forceResize: true, raiseAll: true, focusActive: false });
    notifyToast(`Reset ${ws.name} to default 1/2 split`, 1.2);
  });

  // Run shell command query
  bindKey('m', ALTMOD, () => queryShellCommand());

  // --- Client Windows ---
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

  bindKey('q', MOD, () => {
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
  });

  bindKey('z', MOD, () => toggleShadeFocusedWindow());
  bindKey('s', ALTMOD, () => toggleShadeFocusedWindow());

  // --- Frames & Tabs ---
  bindKey('r', MOD, () => enterResizeMode());

  bindKey('h', MOD, () => toggleMaximizeFrameDirection('v'));
  bindKey('v', MOD, () => toggleMaximizeFrameDirection('h'));

  bindKey('a', MOD, () => switchTabInActiveFrame(0, false));
  bindKey('s', MOD, () => switchTabInActiveFrame(1, false));
  bindKey('d', MOD, () => switchTabInActiveFrame(2, false));
  bindKey('f', MOD, () => switchTabInActiveFrame(3, false));

  bindKey('u', MOD, () => {
    STATE.hudVisible = !STATE.hudVisible;
    renderPersistentHUD();
  });

  bindKey('b', MOD, () => {
    CONFIG.SHOW_FRAME_TAB_BARS = !CONFIG.SHOW_FRAME_TAB_BARS;
    renderFrameTabBars();
    notifyToast(`Per-frame tab bars: ${CONFIG.SHOW_FRAME_TAB_BARS ? 'ON' : 'OFF'}`, 1.1);
  });

  // Cycle next/previous tab within active frame
  bindKey('.', MOD, () => switchTabInActiveFrame(1, true));
  bindKey(',', MOD, () => switchTabInActiveFrame(-1, true));

  // Scroll tab viewport horizontally right (>) / left (<)
  bindKey(']', ALTMOD, () => scrollActiveFrameTabs(1));
  bindKey('[', ALTMOD, () => scrollActiveFrameTabs(-1));

  // Attach tagged objects to this frame
  bindKey('n', MOD, () => attachTaggedWindowsToActiveFrame());

  // Move current tab right / left within the frame
  bindKey(']', MOD, () => moveTabInActiveFrame(1));
  bindKey('[', MOD, () => moveTabInActiveFrame(-1));

  // --- Tilings ---
  bindKey('w', MOD, () => cycleFrameFocus(1));
  bindKey('w', ALTMOD, () => cycleFrameFocus(-1));

  bindKey('i', MOD, () => splitActiveFrame('h'));
  bindKey('i', ALTMOD, () => splitActiveFrame('v'));

  bindKey('x', MOD, () => destroyActiveFrame());

  // --- Tags & Utilities ---
  bindKey('t', MOD, () => toggleTagFocusedWindow());
  bindKey('t', ALTMOD, () => clearAllTags());

  bindKey('return', MOD, () => launchTerminal());
  bindKey('g', MOD, () => queryGoToWindow());
  bindKey('g', ALTMOD, () => queryPullWindowToActiveFrame());
  bindKey('j', MOD, () => queryShellCommand());

  bindKey('l', MOD, () => {
    Task.run('/usr/bin/pmset', ['displaysleepnow']);
  });

  bindKey('/', MOD, () => showKeybindingsHelp());
  bindKey('d', ALTMOD, () => toggleFloatFocusedWindow());
}
