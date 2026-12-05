import { getLayoutStorageKey } from './config';
import { renderFrameTabBars, renderPersistentHUD } from './hud';
import { applyLayout } from './layout';
import { applySavedLayoutToScreen, findSavedScreenEntry } from './persistence';
import {
  STATE,
  currentScreen,
  getActiveTreeContext,
  getActiveWorkspace,
  getScreenState,
  isEventGuarded,
  recordWindowFocus,
  setEventGuard,
} from './state';
import { findFrameById, getLeafFrames, normalizeFrameTabsAndScroll } from './tree';
import {
  attachWindowToFrame,
  detachWindowEverywhere,
  findExistingRegisteredHash,
  findWindowLocation,
  isManageableWindow,
  registerWindow,
} from './windows';
import {
  isLikelyGuiApp,
  pruneFullScreenSpaces,
  recordFullScreenSpace,
  recordSpaceTransition,
} from './workspaces';
import type { FrameNode, RouteWindowOptions, SavedLayoutPayload } from './types/wm';

export function syncExistingWindows(): void {
  const allScreens = Screen.all();
  const curSpaceByScreen: Record<string, Space> = {};
  const fsSpaceByHash = new Map<number, Space>();
  const screenByFsHash = new Map<number, Screen>();

  let savedLayout: SavedLayoutPayload | undefined;
  if (typeof Storage !== 'undefined') {
    try {
      savedLayout = Storage.get<SavedLayoutPayload>(getLayoutStorageKey(STATE.wmMode));
    } catch (e) {}
  }

  for (let sIdx = 0; sIdx < allScreens.length; sIdx++) {
    const scr = allScreens[sIdx];
    const sid = scr.identifier();
    getScreenState(scr);

    const savedScr = findSavedScreenEntry(savedLayout, scr, sIdx);
    if (savedScr) {
      applySavedLayoutToScreen(scr, savedScr);
    }

    try {
      const curSp = scr.currentSpace();
      if (curSp && curSp.isNormal()) {
        curSpaceByScreen[sid] = curSp;
      }
      const spaces = scr.spaces() || [];
      for (const sp of spaces) {
        if (sp.isFullScreen()) {
          const sh = Number(sp.hash());
          fsSpaceByHash.set(sh, sp);
          screenByFsHash.set(sh, scr);
        } else if (!curSpaceByScreen[sid] && sp.isNormal()) {
          curSpaceByScreen[sid] = sp;
        }
      }
    } catch (e) {}
  }

  let focusedWin: Window | undefined;
  let focusedHash = 0;
  try {
    focusedWin = Window.focused();
    if (focusedWin) focusedHash = Number(focusedWin.hash()) || 0;
  } catch (e) {}

  let guiApps: App[] = [];
  try {
    guiApps = App.all().filter(isLikelyGuiApp);
  } catch (e) {}

  const byScreen: Record<string, { screen: Screen; wins: Window[] }> = {};
  const seenWinHashes = new Set<number>();

  for (const app of guiApps) {
    let wins: Window[] = [];
    try {
      wins = app.windows() || [];
    } catch (e) {
      continue;
    }
    for (const w of wins) {
      let h = 0;
      try {
        h = Number(w.hash()) || 0;
      } catch (e) {
        continue;
      }
      if (!h || seenWinHashes.has(h)) continue;

      let wSpaces: Space[] | null = null;
      try {
        wSpaces = w.spaces();
      } catch (e) {}

      let isOnFsSpace = false;
      if (wSpaces && wSpaces.length > 0) {
        for (const sp of wSpaces) {
          const sh = Number(sp.hash());
          if (fsSpaceByHash.has(sh)) {
            recordFullScreenSpace(fsSpaceByHash.get(sh), w, screenByFsHash.get(sh));
            isOnFsSpace = true;
          }
        }
      }
      if (isOnFsSpace) {
        seenWinHashes.add(h);
        continue;
      }

      if (!isManageableWindow(w, false)) continue;

      const scr = w.screen() || Screen.main();
      if (!scr) continue;
      const sid = scr.identifier();
      const targetDesktopSpace = curSpaceByScreen[sid];
      if (
        targetDesktopSpace &&
        wSpaces &&
        wSpaces.length > 0 &&
        !wSpaces.some((s) => s.isEqual(targetDesktopSpace))
      ) {
        continue;
      }

      seenWinHashes.add(h);
      if (!byScreen[sid]) byScreen[sid] = { screen: scr, wins: [] };
      if (h === focusedHash) {
        byScreen[sid].wins.unshift(w);
      } else {
        byScreen[sid].wins.push(w);
      }
    }
  }

  for (const sid of Object.keys(byScreen)) {
    const { screen, wins } = byScreen[sid];
    if (wins.length === 0) continue;
    const ss = getScreenState(screen);
    if (!ss) continue;
    const ws = getActiveWorkspace(ss);
    const frames = getLeafFrames(ws.root);
    const firstFrame = frames[0];
    if (!firstFrame) continue;

    for (const win of wins) {
      const h = registerWindow(win);
      if (h && !findWindowLocation(h)) {
        firstFrame.tabs.push(h);
      }
    }

    firstFrame.activeTab = 0;
    firstFrame.tabScrollOffset = 0;
    normalizeFrameTabsAndScroll(firstFrame);
    ws.activeFrameId = firstFrame.id;
  }

  for (const scr of allScreens) {
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: false });
  }
}

/**
 * Routes a newly opened window (or a window activated while an empty split is focused)
 * into the active split frame and tiles it immediately.
 */
export function routeWindowToActiveSplit(win: Window | null | undefined, options?: RouteWindowOptions): boolean {
  if (STATE.wmPaused || !win) return false;
  const opts = options || {};
  if (!isManageableWindow(win, Boolean(opts.allowUntitled))) return false;
  const h = registerWindow(win);
  if (!h) return false;

  const existingLoc = findWindowLocation(h);
  if (existingLoc && !opts.allowMoveExisting) {
    return false;
  }

  const scr = win.screen() || currentScreen();
  const ctx = getActiveTreeContext(scr);
  let targetFrame: FrameNode | null = null;
  if (STATE.armedEmptyFrame) {
    targetFrame = findFrameById(ctx.root, STATE.armedEmptyFrame.frameId);
  }
  if (!targetFrame) {
    targetFrame = findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root)[0] || null;
  }

  if (targetFrame) {
    attachWindowToFrame(win, targetFrame);
    ctx.activeFrameId = targetFrame.id;
    STATE.armedEmptyFrame = null;
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    return true;
  }
  return false;
}

/**
 * Polls an app briefly after launch/open because PHAXObserver.m delays registering
 * windowDidOpen notifications by 1.0s on newly launched applications.
 */
export function pollAppForNewWindow(app: App | null | undefined): void {
  if (!app || STATE.wmPaused) return;
  const delays = [0.05, 0.2, 0.5, 0.9, 1.3];
  for (const d of delays) {
    Timer.after(d, () => {
      if (STATE.wmPaused || STATE.isApplyingLayout) return;
      try {
        const mw = app.mainWindow() || Window.focused();
        if (!mw || !isManageableWindow(mw, true)) return;
        const h = registerWindow(mw);
        if (!h) return;
        const loc = findWindowLocation(h);
        const ctx = getActiveTreeContext();
        const isExplicitlyArmed =
          Boolean(STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === ctx.activeFrameId);
        const originHash = STATE.armedEmptyFrame ? STATE.armedEmptyFrame.originWinHash : null;

        if (!loc) {
          routeWindowToActiveSplit(mw, { allowUntitled: true, allowMoveExisting: false });
        } else if (isExplicitlyArmed && h !== originHash && !STATE.parked.has(h)) {
          routeWindowToActiveSplit(mw, { allowUntitled: true, allowMoveExisting: true });
        }
      } catch (e) {}
    });
  }
}

export function handleClosedWindow(win: Window | null | undefined): void {
  if (STATE.wmPaused || !win) return;
  let h: number | null = null;
  try {
    h = findExistingRegisteredHash(win) || Number(win.hash());
  } catch (e) {}
  if (!h) return;

  const loc = findWindowLocation(h);
  detachWindowEverywhere(h);
  STATE.tagged.delete(h);
  STATE.parked.delete(h);
  STATE.shaded.delete(h);
  STATE.fullScreenWinHashes.delete(h);
  for (const [sHash, entry] of STATE.fullScreenSpaces.entries()) {
    if (entry.winHash === h) {
      STATE.fullScreenSpaces.delete(sHash);
    }
  }
  delete STATE.windows[h];

  if (loc) {
    // Guard against macOS auto-focusing a parked window from another workspace or Scratchpad after close
    setEventGuard(450);
    STATE.armedEmptyFrame = null;
    if (loc.type !== 'floating') {
      normalizeFrameTabsAndScroll(loc.frame);
      // If the closed window emptied its frame, focus a sibling non-empty frame in the SAME container
      // so macOS keeps focus on this workspace instead of falling back to a parked window elsewhere.
      if (loc.frame.tabs.length === 0) {
        const containerRoot =
          loc.type === 'scratchpad' ? loc.screenState.scratchpad.root : loc.workspace.root;
        const siblingWithTabs = getLeafFrames(containerRoot).find(
          (f) => f.id !== loc.frame.id && f.tabs.length > 0
        );
        if (siblingWithTabs) {
          if (loc.type === 'scratchpad') {
            loc.screenState.scratchpad.activeFrameId = siblingWithTabs.id;
          } else {
            loc.workspace.activeFrameId = siblingWithTabs.id;
          }
          applyLayout(currentScreen(), { forceResize: false, raiseActive: true, focusActive: true });
          return;
        }
      }
    }
    applyLayout(currentScreen(), { forceResize: false, raiseActive: true, focusActive: false });
  } else {
    renderPersistentHUD();
    renderFrameTabBars();
  }
}

export function registerEvents(): void {
  Event.on('windowDidOpen', (win: Window) => {
    if (STATE.wmPaused || STATE.isApplyingLayout) return;
    if (!routeWindowToActiveSplit(win, { allowUntitled: true, allowMoveExisting: Boolean(STATE.armedEmptyFrame) })) {
      Timer.after(0.15, () => {
        if (!STATE.wmPaused) {
          routeWindowToActiveSplit(win, {
            allowUntitled: true,
            allowMoveExisting: Boolean(STATE.armedEmptyFrame),
          });
        }
      });
    }
  });

  Event.on('appDidLaunch', (app: App) => {
    if (STATE.wmPaused) return;
    pollAppForNewWindow(app);
  });

  Event.on('appDidActivate', (app: App) => {
    if (STATE.wmPaused || isEventGuarded() || !app) return;
    const ctx = getActiveTreeContext();
    const isExplicitlyArmed = Boolean(
      STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === ctx.activeFrameId
    );

    if (isExplicitlyArmed) {
      pollAppForNewWindow(app);
    }
  });

  Event.on('windowDidClose', (win: Window) => {
    if (STATE.wmPaused || STATE.isApplyingLayout) return;
    handleClosedWindow(win);
  });

  Event.on('appDidTerminate', (app: App) => {
    if (!app) return;
    let pid: number | null = null;
    try {
      pid = app.processIdentifier();
    } catch (e) {
      return;
    }
    if (!pid) return;

    let anyRemoved = false;
    for (const [sHash, entry] of STATE.fullScreenSpaces.entries()) {
      if (entry.pid === pid) {
        STATE.fullScreenSpaces.delete(sHash);
        if (entry.winHash) STATE.fullScreenWinHashes.delete(entry.winHash);
      }
    }

    for (const hStr of Object.keys(STATE.windows)) {
      const h = Number(hStr);
      const meta = STATE.windows[h];
      if (meta && meta.pid === pid) {
        detachWindowEverywhere(h);
        STATE.tagged.delete(h);
        STATE.parked.delete(h);
        STATE.shaded.delete(h);
        STATE.fullScreenWinHashes.delete(h);
        delete STATE.windows[h];
        anyRemoved = true;
      }
    }

    if (anyRemoved && !STATE.wmPaused && !STATE.isApplyingLayout) {
      setEventGuard(450);
      STATE.armedEmptyFrame = null;
      applyLayout(currentScreen(), { forceResize: false, raiseActive: true, focusActive: false });
    }
  });

  Event.on('spaceDidChange', () => {
    STATE.pendingCycleTarget = null;
    const scr = currentScreen();
    if (!scr) return;
    let curSpace: Space | undefined;
    try {
      curSpace = scr.currentSpace();
    } catch (e) {
      return;
    }
    if (!curSpace) return;

    if (curSpace.isFullScreen()) {
      const ssFs = getScreenState(scr);
      const fsHash = Number(curSpace.hash()) || 0;
      if (ssFs && fsHash) {
        recordSpaceTransition(ssFs, ssFs.lastSpaceTarget, { type: 'fullscreen', spaceHash: fsHash });
      }
      const captureFocusedFullScreen = () => {
        try {
          const sNow = scr.currentSpace();
          if (!sNow || !sNow.isFullScreen()) return;
          const app = App.focused();
          const fw = Window.focused() || (app ? app.mainWindow() : null);
          if (fw) {
            recordFullScreenSpace(sNow, fw, scr);
            renderPersistentHUD(scr);
          }
        } catch (e) {}
      };
      captureFocusedFullScreen();
      if (!STATE.fullScreenSpaces.has(Number(curSpace.hash()))) {
        Timer.after(0.25, captureFocusedFullScreen);
      }
      return;
    }

    let spaces: Space[] = [];
    try {
      spaces = scr.spaces() || [];
    } catch (e) {}
    const activeFsHashes = new Set<number>();
    for (const sp of spaces) {
      try {
        if (sp.isFullScreen()) activeFsHashes.add(Number(sp.hash()));
      } catch (e) {}
    }
    const removed = pruneFullScreenSpaces(scr, activeFsHashes);

    if (!STATE.wmPaused && removed.length > 0) {
      let reattached = false;
      for (const entry of removed) {
        if (!entry.win) continue;
        try {
          if (entry.app && entry.app.isTerminated()) continue;
          if (!isManageableWindow(entry.win, true)) continue;
          const h = registerWindow(entry.win);
          if (!h || findWindowLocation(h)) continue;

          const meta = STATE.windows[h];
          const lp = meta && meta.lastPlacement;
          const ss = getScreenState(scr);
          let targetFrame: FrameNode | null = null;
          if (lp && !lp.isScratchpad && ss && ss.workspaces[lp.wsIndex]) {
            targetFrame = findFrameById(ss.workspaces[lp.wsIndex].root, lp.frameId);
          }
          if (!targetFrame) {
            const ctx = getActiveTreeContext(scr);
            targetFrame = findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root)[0] || null;
          }
          if (targetFrame) {
            attachWindowToFrame(entry.win, targetFrame);
            reattached = true;
          }
        } catch (e) {}
      }
      if (reattached) {
        applyLayout(scr, { forceResize: true, raiseActive: true, focusActive: true });
        return;
      }
    }

    const ssDesktop = getScreenState(scr);
    if (ssDesktop) {
      recordSpaceTransition(ssDesktop, ssDesktop.lastSpaceTarget, {
        type: 'workspace',
        wsIndex: ssDesktop.activeWsIndex,
      });
    }

    renderPersistentHUD(scr);
    renderFrameTabBars(scr);
  });

  Event.on('windowDidFocus', (win: Window) => {
    if (STATE.wmPaused || isEventGuarded() || !win) return;
    if (!isManageableWindow(win, false)) return;
    const h = registerWindow(win);
    if (!h) return;

    const ctx = getActiveTreeContext();
    const isExplicitlyArmed = Boolean(
      STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === ctx.activeFrameId
    );

    // Never steal a parked window (from Scratchpad or another workspace) when macOS auto-focuses
    // after closing the last window in a workspace.
    if (STATE.parked.has(h)) {
      return;
    }

    if (isExplicitlyArmed) {
      const originHash = STATE.armedEmptyFrame ? STATE.armedEmptyFrame.originWinHash : null;
      if (h === originHash) {
        return;
      }
      routeWindowToActiveSplit(win, { allowUntitled: true, allowMoveExisting: true });
      return;
    }

    const loc = findWindowLocation(h);
    if (!loc) {
      return;
    }

    if (loc.type === 'scratchpad') {
      loc.screenState.scratchpad.focused = true;
      loc.screenState.scratchpad.activeFrameId = loc.frame.id;
      loc.frame.activeTab = loc.tabIndex;
      normalizeFrameTabsAndScroll(loc.frame);
      recordWindowFocus(h);
    } else if (loc.type === 'workspace') {
      if (loc.workspace.index === loc.screenState.activeWsIndex) {
        loc.screenState.scratchpad.focused = false;
        loc.workspace.activeFrameId = loc.frame.id;
        loc.frame.activeTab = loc.tabIndex;
        normalizeFrameTabsAndScroll(loc.frame);
        recordWindowFocus(h);
      }
    }
    renderPersistentHUD();
    renderFrameTabBars();
  });

  Event.on('screensDidChange', () => {
    if (STATE.wmPaused) return;
    applyLayout(currentScreen(), { forceResize: true, focusActive: false });
  });
}
