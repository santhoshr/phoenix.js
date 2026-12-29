import { getActiveContextWindow } from './actions';
import { refreshDynamicTheme } from './dynamicTheme';
import { renderFrameTabBars, renderPersistentHUD, syncMacDesktopBgDaemon } from './hud';
import { dlog, fmtCtx, fmtRect, fmtWin } from './debug';
import { isNonMac, registerBeforeQuitHook } from './platform';
import { applyLayout, focusWindowReliably, restoreAllWindowsOnExit } from './layout';
import { syncManagedHotkeysRegistration } from './modes';
import { dismissOpenPanelsOnFocusLoss } from './prompts';
import { persistWindowRestoreLedger, schedulePersistWindowRestoreLedger } from './restoreLedger';
import { applyAllWorkspaceRulesAcrossScreens, applyRulesToNewWindow } from './rules';
import {
  STATE,
  boxToRect,
  currentScreen,
  getActiveTreeContext,
  getActiveWorkspace,
  getContainerFloatingFrames,
  getEffectivePhysicalBounds,
  getFocusedVirtualMonitor,
  getScreenState,
  getVisibleWorkspaceIndices,
  isEventGuarded,
  nowMs,
  recordWindowFocus,
  setEventGuard,
} from './state';
import {
  clearWindowUrgent,
  markWindowUrgent,
  pollHiddenWindowTitles,
} from './urgent';
import { findFrameById, getLeafFrames, normalizeFrameTabsAndScroll } from './tree';
import {
  IGNORED_BUNDLE_IDS,
  adoptNativeTabIntoExistingEntry,
  appUsesNativeMacOSTabs,
  attachWindowToFrame,
  attachWindowToTargetContainer,
  clearAdoptExemption,
  detachWindowEverywhere,
  findExistingRegisteredHash,
  findNativeTabGroupOwnerHash,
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
import type { FrameNode, RouteWindowOptions, ScreenState, WorkspaceState } from './types/wm';

let lastUntrackedAdoptAt = 0;

export function syncExistingWindows(): string {
  const t0 = Date.now();
  const allScreens = Screen.all();
  const curSpaceByScreen: Record<string, Space> = {};
  const fsSpaceByHash = new Map<number, Space>();
  const screenByFsHash = new Map<number, Screen>();

  for (let sIdx = 0; sIdx < allScreens.length; sIdx++) {
    const scr = allScreens[sIdx];
    const sid = scr.identifier();
    getScreenState(scr);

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

  const tScreensMs = Date.now() - t0;
  const tApps0 = Date.now();
  let guiApps: App[] = [];
  try {
    guiApps = App.all().filter(isLikelyGuiApp);
  } catch (e) {}
  const tAppListMs = Date.now() - tApps0;

  const byScreen: Record<string, { screen: Screen; wins: Window[] }> = {};
  const seenWinHashes = new Set<number>();
  const appTimings: { name: string; ms: number; wins: number }[] = [];

  for (const app of guiApps) {
    const tAppStart = Date.now();
    let appName = '?';
    try {
      appName = app.name() || '?';
    } catch (e) {}
    let wins: Window[] = [];
    try {
      wins = app.windows() || [];
    } catch (e) {
      appTimings.push({ name: appName, ms: Date.now() - tAppStart, wins: -1 });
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

      // Skip non-normal/minimized windows before expensive w.spaces() IPC
      let isNormalWin = false;
      try {
        isNormalWin = w.isNormal() && !w.isMinimized();
      } catch (e) {
        continue;
      }
      if (!isNormalWin) continue;

      let wSpaces: Space[] | null = null;
      if (fsSpaceByHash.size > 0) {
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
      }

      if (!isManageableWindow(w, false)) continue;

      const scr = w.screen() || Screen.main();
      if (!scr) continue;
      const sid = scr.identifier();
      const targetDesktopSpace = curSpaceByScreen[sid];
      if (targetDesktopSpace) {
        if (!wSpaces) {
          try {
            wSpaces = w.spaces();
          } catch (e) {}
        }
        if (wSpaces && wSpaces.length > 0 && !wSpaces.some((s) => s.isEqual(targetDesktopSpace))) {
          continue;
        }
      }

      seenWinHashes.add(h);
      if (!byScreen[sid]) byScreen[sid] = { screen: scr, wins: [] };
      if (h === focusedHash) {
        byScreen[sid].wins.unshift(w);
      } else {
        byScreen[sid].wins.push(w);
      }
    }
    const appMs = Date.now() - tAppStart;
    if (appMs >= 10) {
      appTimings.push({ name: appName, ms: appMs, wins: wins.length });
    }
  }
  const tScanAppsMs = Date.now() - tApps0;

  for (const sid of Object.keys(byScreen)) {
    const { screen, wins } = byScreen[sid];
    if (wins.length === 0) continue;
    const ss = getScreenState(screen);
    if (!ss) continue;
    const ws = getActiveWorkspace(ss);
    const frames = getLeafFrames(ws.root);
    const firstFrame = frames[0];
    if (!firstFrame) continue;
    const wsBounds = getEffectivePhysicalBounds(ss, screen.flippedVisibleFrame(), screen);

    for (const win of wins) {
      const h = registerWindow(win);
      if (h && !findWindowLocation(h)) {
        if (STATE.fakeNotionWM && ws.floating) {
          attachWindowToTargetContainer(win, ws, wsBounds);
        } else {
          firstFrame.tabs.push(h);
        }
      }
    }

    firstFrame.activeTab = 0;
    firstFrame.tabScrollOffset = 0;
    normalizeFrameTabsAndScroll(firstFrame);
    ws.activeFrameId = firstFrame.id;
  }

  if (STATE.rulesAutoApply && STATE.workspaceRules.length > 0) {
    applyAllWorkspaceRulesAcrossScreens();
  }

  if (!isNonMac() && STATE.desktopBg) {
    syncMacDesktopBgDaemon(true);
  }

  const tApply0 = Date.now();
  for (const scr of allScreens) {
    applyLayout(scr, { forceResize: false, raiseAll: false, raiseActive: true, focusActive: false });
  }
  const tApplyMs = Date.now() - tApply0;
  persistWindowRestoreLedger(true);

  appTimings.sort((a, b) => b.ms - a.ms);
  const topSlow = appTimings
    .slice(0, 8)
    .map((a) => `${a.name}:${a.ms}ms(${a.wins}w)`)
    .join(', ');
  return [
    `syncBreakdown: screens=${tScreensMs}ms, appList=${tAppListMs}ms (${guiApps.length} guiApps), scanApps=${tScanAppsMs}ms, applyLayout=${tApplyMs}ms`,
    `slowApps(>=10ms): ${topSlow || 'none'}`,
  ].join('\n');
}

/**
 * Routes a newly opened window (or a window activated while an empty split is focused)
 * into the active split frame and tiles it immediately.
 */
export function routeWindowToActiveSplit(win: Window | null | undefined, options?: RouteWindowOptions): boolean {
  if (STATE.wmPaused || !win) return false;
  const opts = options || {};
  dlog('route', () => `route> src=${opts.src || '?'} ${fmtWin(win)}`);
  if (!isManageableWindow(win, Boolean(opts.allowUntitled))) {
    dlog('route', () => `REJECT unmanageable ${fmtWin(win)}`);
    return false;
  }

  // If this is a new native macOS tab (Cmd+T / tab switch in Ghostty/Finder/Safari) inside an
  // already-tracked NSWindowTabGroup, adopt it into the existing window entry instead of
  // creating a duplicate tile (which in `max` frames would park the shared physical window!).
  const existingReg = findExistingRegisteredHash(win);
  const existingRegLoc = existingReg !== null ? findWindowLocation(existingReg) : null;
  if (!existingRegLoc) {
    const tabOwnerHash = findNativeTabGroupOwnerHash(win);
    if (tabOwnerHash && tabOwnerHash !== existingReg) {
      if (existingReg !== null) {
        delete STATE.windows[existingReg];
      }
      dlog('route', () => `ADOPT native-tab ${fmtWin(win)} into #${tabOwnerHash} (${STATE.windows[tabOwnerHash]?.title || '?'})`);
      adoptNativeTabIntoExistingEntry(tabOwnerHash, win);
      renderPersistentHUD();
      renderFrameTabBars();
      return true;
    }
  }

  const h = registerWindow(win);
  if (!h) return false;

  const existingLoc = findWindowLocation(h);
  if (existingLoc && !opts.allowMoveExisting) {
    dlog('route', () => `REJECT already-located #${h} (${existingLoc.type}) ${fmtWin(win)}`);
    return false;
  }

  const clearRecentActivateUrgentForSamePid = (): void => {
    const newPid = STATE.windows[h]?.pid;
    if (existingLoc || !newPid) return;
    const attachNow = nowMs();
    for (const [uh, entry] of Array.from(STATE.urgent.entries())) {
      if (
        entry.reason === 'activate' &&
        attachNow - entry.at <= 3000 &&
        STATE.windows[uh]?.pid === newPid
      ) {
        STATE.urgent.delete(uh);
      }
    }
  };

  // One-shot exec_on_tag routing: send the next newly opened window to the armed workspace or Scratchpad
  if (!existingLoc && STATE.pendingSpawnOnTag) {
    const pending = STATE.pendingSpawnOnTag;
    STATE.pendingSpawnOnTag = null;
    if (Date.now() <= pending.expiresAt) {
      const scrSpawn = win.screen() || currentScreen();
      const ssSpawn = getScreenState(scrSpawn);
      if (scrSpawn && ssSpawn) {
        if (pending.isScratchpad) {
          const spBounds = boxToRect(scrSpawn.flippedVisibleFrame(), ssSpawn.scratchpad.box);
          const spFrame =
            findFrameById(ssSpawn.scratchpad.root, ssSpawn.scratchpad.activeFrameId) ||
            getLeafFrames(ssSpawn.scratchpad.root)[0];
          const attached = attachWindowToTargetContainer(win, ssSpawn.scratchpad, spBounds, {
            targetTiledFrame: spFrame,
          });
          if (attached) {
            STATE.armedEmptyFrame = null;
            applyLayout(scrSpawn, {
              forceResize: true,
              raiseAll: true,
              raiseActive: ssSpawn.scratchpad.visible,
              focusActive: ssSpawn.scratchpad.visible && ssSpawn.scratchpad.focused,
            });
            if (!ssSpawn.scratchpad.visible) {
              markWindowUrgent(h, 'spawn');
            }
            return true;
          }
        } else {
          const targetWs = ssSpawn.workspaces[pending.wsIndex];
          if (targetWs) {
            const destFrame =
              findFrameById(targetWs.root, targetWs.activeFrameId) || getLeafFrames(targetWs.root)[0];
            const wsBounds = getEffectivePhysicalBounds(ssSpawn, scrSpawn.flippedVisibleFrame(), scrSpawn);
            const attached = attachWindowToTargetContainer(win, targetWs, wsBounds, {
              targetTiledFrame: destFrame,
            });
            if (attached) {
              clearRecentActivateUrgentForSamePid();
              STATE.armedEmptyFrame = null;
              applyLayout(scrSpawn, {
                forceResize: true,
                raiseAll: true,
                raiseActive: ssSpawn.activeWsIndex === targetWs.index,
                focusActive: ssSpawn.activeWsIndex === targetWs.index,
              });
              if (!getVisibleWorkspaceIndices(ssSpawn).has(targetWs.index)) {
                markWindowUrgent(h, 'spawn');
              }
              return true;
            }
          }
        }
      }
    }
  }

  // Auto-apply declarative window rules to newly opened windows when enabled
  if (!existingLoc && STATE.rulesAutoApply && STATE.windowRules.length > 0) {
    const ruleOutcome = applyRulesToNewWindow(win, h);
    dlog('route', () => `rules → ${ruleOutcome} #${h} ${fmtWin(win)}`);
    if (ruleOutcome === 'unmanaged') {
      return false;
    }
    if (ruleOutcome === 'handled') {
      clearRecentActivateUrgentForSamePid();
      STATE.armedEmptyFrame = null;
      renderPersistentHUD();
      return true;
    }
  }

  const scr = win.screen() || currentScreen();
  const ctx = getActiveTreeContext(scr);
  const container = ctx.isScratchpad ? ctx.screenState.scratchpad : ctx.workspace;
  let targetFrame: FrameNode | null = null;
  if (STATE.armedEmptyFrame) {
    targetFrame = findFrameById(ctx.root, STATE.armedEmptyFrame.frameId);
  }
  if (!targetFrame) {
    targetFrame = findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root)[0] || null;
  }

  const attached = attachWindowToTargetContainer(win, container, ctx.bounds, {
    targetTiledFrame: targetFrame,
  });
  if (attached) {
    clearRecentActivateUrgentForSamePid();
    dlog(
      'route',
      () =>
        `ATTACHED #${h} → ${fmtCtx(ctx)}/${attached.id}[${attached.layout || 'vertical'}] tab${attached.activeTab}/${attached.tabs.length} ${fmtWin(win)}`
    );
    STATE.armedEmptyFrame = null;
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    return true;
  }
  dlog('route', () => `attach FAILED #${h} ${fmtWin(win)}`);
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
        // Sweep every window, not just mainWindow: a missed second window is
        // never main, so a main-only poll leaves it orphaned forever.
        const seen = new Set<number>();
        const candidates: Window[] = [];
        const pushUnique = (w: Window | null | undefined): void => {
          if (!w) return;
          let rh = 0;
          try {
            rh = Number(w.hash()) || 0;
          } catch (e) {}
          if (rh !== 0) {
            if (seen.has(rh)) return;
            seen.add(rh);
          }
          candidates.push(w);
        };
        pushUnique(app.mainWindow() || Window.focused());
        try {
          for (const w of app.windows() || []) pushUnique(w);
        } catch (e) {}
        const ctx = getActiveTreeContext();
        for (let i = 0; i < candidates.length; i++) {
          const mw = candidates[i];
          if (!mw || !isManageableWindow(mw, true)) continue;
          const existing = findExistingRegisteredHash(mw);
          const loc = existing !== null ? findWindowLocation(existing) : null;
          if (!loc) {
            dlog('route', () => `poll route unlocated ${fmtWin(mw)}`);
            routeWindowToActiveSplit(mw, { allowUntitled: true, allowMoveExisting: false, src: 'poll' });
          } else {
            const h = existing!;
            // Re-check STATE.armedEmptyFrame on every iteration (cleared once a window attaches)
            // and only pull the app's primary window (i === 0), never all sibling windows.
            const armed = Boolean(
              i === 0 && STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === ctx.activeFrameId
            );
            const originHash = STATE.armedEmptyFrame ? STATE.armedEmptyFrame.originWinHash : null;
            if (armed && h !== originHash && !STATE.parked.has(h)) {
              dlog('route', () => `poll armed-move #${h} ${fmtWin(mw)}`);
              routeWindowToActiveSplit(mw, { allowUntitled: true, allowMoveExisting: true, src: 'poll-armed' });
            }
          }
        }
      } catch (e) {}
    });
  }
}

function resolveModelActiveHash(ss: ScreenState | null | undefined): number | null {
  if (!ss) return null;
  const sp = ss.scratchpad;
  if (sp.visible && sp.focused) {
    if (sp.activeFloatingFrameId) {
      const ff = getContainerFloatingFrames(sp).find((f) => f.id === sp.activeFloatingFrameId);
      if (ff && ff.tabs.length > 0) {
        return ff.tabs[Math.min(ff.activeTab, ff.tabs.length - 1)] ?? null;
      }
    }
    const f = findFrameById(sp.root, sp.activeFrameId);
    return f && f.tabs.length > 0 ? f.tabs[Math.min(f.activeTab, f.tabs.length - 1)] ?? null : null;
  }
  const ws = getActiveWorkspace(ss);
  if (!ws) return null;
  if (ws.activeFloatingFrameId) {
    const ff = getContainerFloatingFrames(ws).find((f) => f.id === ws.activeFloatingFrameId);
    if (ff && ff.tabs.length > 0) {
      return ff.tabs[Math.min(ff.activeTab, ff.tabs.length - 1)] ?? null;
    }
  }
  const f = findFrameById(ws.root, ws.activeFrameId);
  return f && f.tabs.length > 0 ? f.tabs[Math.min(f.activeTab, f.tabs.length - 1)] ?? null : null;
}

function healContainerFocusToWorkspace(ss: ScreenState, ws: WorkspaceState): void {
  const matchingVm = ss.virtualMonitors.find((v) => v.visible && v.wsIndex === ws.index);
  if (matchingVm) {
    ss.scratchpad.focused = false;
    ss.activeVirtualMonitorId = matchingVm.id;
    ss.lastVirtualMonitorId = matchingVm.id;
  } else if (ws.index === ss.activeWsIndex) {
    ss.scratchpad.focused = false;
    ss.activeVirtualMonitorId = null;
  }
}

export function handleClosedWindow(win: Window | null | undefined): void {
  if (STATE.wmPaused || !win) return;
  let h: number | null = null;
  try {
    h = findExistingRegisteredHash(win) || Number(win.hash());
  } catch (e) {}
  if (!h) return;

  // If the closed window was a single native macOS tab (Cmd+W) and another tab of the same
  // NSWindowTabGroup is still open at the same frame, swap meta.win to that surviving tab
  // instead of removing the tile from the workspace!
  const closingMeta = STATE.windows[h];
  if (closingMeta && closingMeta.pid && !STATE.parked.has(h)) {
    try {
      const app = App.all().find((a) => a.processIdentifier() === closingMeta.pid);
      if (app && appUsesNativeMacOSTabs(app)) {
        const survivor = app.mainWindow();
        if (survivor && !survivor.isEqual(win) && survivor.isVisible()) {
          const survHash = findExistingRegisteredHash(survivor);
          if (!survHash || survHash === h) {
            const prevRect = closingMeta.lastAppliedRect;
            const survRect = survivor.frame();
            if (
              prevRect &&
              survRect &&
              Math.abs(prevRect.x - survRect.x) <= 12 &&
              Math.abs(prevRect.y - survRect.y) <= 12 &&
              Math.abs(prevRect.width - survRect.width) <= 12 &&
              Math.abs(prevRect.height - survRect.height) <= 12
            ) {
              dlog('close', () => `SURVIVOR-SWAP #${h} → ${fmtWin(survivor)} (prevApplied ${fmtRect(prevRect)})`);
              adoptNativeTabIntoExistingEntry(h, survivor);
              renderPersistentHUD();
              renderFrameTabBars();
              return;
            }
          }
        }
      }
    } catch (e) {}
  }

  const loc = findWindowLocation(h);
  const closedTabIndex =
    loc && loc.type !== 'floating' && typeof loc.tabIndex === 'number' ? loc.tabIndex : -1;
  const closeNow = nowMs();
  STATE.lastWindowCloseAt = closeNow;
  clearWindowUrgent(h, true);
  // macOS often focuses a sibling (parked) window 15-50ms BEFORE delivering windowDidClose,
  // triggering a false parked-block `activate` urgent flag before lastWindowCloseAt is stamped.
  for (const [uh, entry] of Array.from(STATE.urgent.entries())) {
    if (entry.reason === 'activate' && closeNow - entry.at <= 250) {
      STATE.urgent.delete(uh);
    }
  }
  detachWindowEverywhere(h);
  clearAdoptExemption(h);
  try {
    clearAdoptExemption(Number(win.hash()));
  } catch (e) {}
  dlog('close', () => {
    const where =
      !loc || loc.type === 'floating'
        ? loc
          ? loc.type
          : 'none'
        : loc.type === 'scratchpad'
          ? `sp/${loc.frame.id}/tab${loc.tabIndex}`
          : loc.type === 'floating_frame'
            ? `${loc.isScratchpad ? 'sp' : `ws${loc.workspace ? loc.workspace.index : '?'}`}/FF/${loc.frame.id}/tab${loc.tabIndex}`
            : `ws${loc.workspace ? loc.workspace.index : '?'}/${loc.frame.id}/tab${loc.tabIndex}`;
    return `DETACH #${h} loc=${where} ${closingMeta ? `${closingMeta.appName || '?'}:${closingMeta.title || '?'}` : '(unregistered)'}`;
  });
  STATE.tagged.delete(h);
  STATE.parked.delete(h);
  STATE.shaded.delete(h);
  STATE.pseudotiled.delete(h);
  STATE.pinnedWindows.delete(h);
  delete STATE.ruleAppliedSnapshots[h];
  STATE.minimized = STATE.minimized.filter((m) => m.hash !== h);
  STATE.fullScreenWinHashes.delete(h);
  for (const [sHash, entry] of STATE.fullScreenSpaces.entries()) {
    if (entry.winHash === h) {
      STATE.fullScreenSpaces.delete(sHash);
    }
  }
  delete STATE.windows[h];
  schedulePersistWindowRestoreLedger();

  if (loc) {
    // Guard against macOS auto-focusing a window from another monitor, workspace, or Scratchpad after close
    setEventGuard(450);
    STATE.armedEmptyFrame = null;
    const scr =
      (loc.type !== 'floating'
        ? Screen.all().find((s) => s.identifier() === loc.screenState.screenId)
        : null) || currentScreen();
    const ss = loc.type !== 'floating' ? loc.screenState : getScreenState(scr);
    const focusedVm = ss ? getFocusedVirtualMonitor(ss) : null;
    const spFocused = Boolean(ss && ss.scratchpad.visible && ss.scratchpad.focused);

    // Determine whether the closed window belonged to the currently focused monitor/container
    let wasInFocusedContainer = false;
    if (loc.type === 'scratchpad') {
      wasInFocusedContainer = spFocused;
    } else if (loc.type === 'floating_frame') {
      if (loc.isScratchpad) {
        wasInFocusedContainer = spFocused;
      } else if (!spFocused && loc.workspace) {
        if (focusedVm) {
          wasInFocusedContainer = loc.workspace.index === focusedVm.wsIndex;
        } else {
          wasInFocusedContainer = loc.workspace.index === loc.screenState.activeWsIndex;
        }
      }
    } else if (loc.type === 'workspace') {
      if (!spFocused) {
        if (focusedVm) {
          wasInFocusedContainer = loc.workspace.index === focusedVm.wsIndex;
        } else {
          wasInFocusedContainer = loc.workspace.index === loc.screenState.activeWsIndex;
        }
      }
    }

    // Focus that lands inside the close guard is never recorded, so activeFrameId
    // can point at another frame when this close arrives. Use live OS focus to
    // decide whether the close location is authoritative: a within-frame move (or
    // a jump away from the model's window) means the closed window was focused.
    let shouldPinToCloseLoc = false;
    if (loc.type !== 'floating') {
      let osHash: number | null = null;
      try {
        const fw = Window.focused();
        if (fw) osHash = Number(fw.hash()) || null;
      } catch (e) {}
      if (osHash === h) osHash = null;
      if (!osHash) {
        shouldPinToCloseLoc = STATE.focusHistory.length > 0 && STATE.focusHistory[0] === h;
      } else {
        const osLoc = findWindowLocation(osHash);
        if (!osLoc) {
          shouldPinToCloseLoc = false;
        } else if (
          osLoc.type !== 'floating' &&
          osLoc.frame === loc.frame &&
          loc.frame.tabs.includes(osHash)
        ) {
          shouldPinToCloseLoc = true;
        } else {
          shouldPinToCloseLoc = osHash !== resolveModelActiveHash(ss);
        }
      }
    }
    // Notion-true survivor: previous tab (left neighbor), or next if closed was first.
    const pinnedTabIdx = closedTabIndex <= 0 ? 0 : closedTabIndex - 1;

    if (loc.type === 'floating_frame') {
      normalizeFrameTabsAndScroll(loc.frame);
      if (loc.frame.tabs.length > 0 && (wasInFocusedContainer || shouldPinToCloseLoc)) {
        if (shouldPinToCloseLoc) {
          if (loc.isScratchpad) {
            loc.screenState.scratchpad.focused = true;
            loc.screenState.scratchpad.activeFloatingFrameId = loc.frame.id;
          } else if (loc.workspace) {
            healContainerFocusToWorkspace(loc.screenState, loc.workspace);
            loc.workspace.activeFloatingFrameId = loc.frame.id;
          }
          loc.frame.activeTab = Math.max(0, Math.min(loc.frame.tabs.length - 1, pinnedTabIdx));
        }
        const nextHash = loc.frame.tabs[loc.frame.activeTab];
        if (nextHash) recordWindowFocus(nextHash);
      }
    } else if (loc.type !== 'floating') {
      normalizeFrameTabsAndScroll(loc.frame);
      // If the closed window emptied its frame, focus a sibling non-empty frame in the SAME container
      // so macOS keeps focus on this monitor/workspace instead of jumping to another monitor.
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
          applyLayout(scr, {
            forceResize: false,
            raiseActive: wasInFocusedContainer,
            focusActive: wasInFocusedContainer,
          });
          return;
        }
      } else if (shouldPinToCloseLoc) {
        if (loc.type === 'scratchpad') {
          loc.screenState.scratchpad.focused = true;
          loc.screenState.scratchpad.activeFrameId = loc.frame.id;
          loc.screenState.scratchpad.activeFloatingFrameId = null;
        } else if (loc.workspace) {
          healContainerFocusToWorkspace(loc.screenState, loc.workspace);
          loc.workspace.activeFrameId = loc.frame.id;
          loc.workspace.activeFloatingFrameId = null;
        }
        loc.frame.activeTab = Math.max(0, Math.min(loc.frame.tabs.length - 1, pinnedTabIdx));
        const survivor = loc.frame.tabs[loc.frame.activeTab];
        if (survivor) recordWindowFocus(survivor);
      }
    }

    // If the closed window was in the focused container and tabs remain, explicitly re-focus the
    // remaining active window on THAT monitor so macOS cannot switch focus to another monitor.
    const assertFocus = wasInFocusedContainer || shouldPinToCloseLoc;
    applyLayout(scr, {
      forceResize: false,
      raiseActive: assertFocus,
      focusActive: assertFocus,
    });
  } else {
    renderPersistentHUD();
    renderFrameTabBars();
  }
}

let lastGuardedDeferHash = 0;
let lastGuardedDeferAt = 0;
let lastGuardedCloseDeferHash = 0;
let lastGuardedCloseDeferAt = 0;

/** Runs `fn` once the layout/guard clears (0.6s ticks, max ~3s like open retries). */
function deferPastGuard(fn: () => void): void {
  const fire = (attempt: number): void => {
    if (STATE.wmPaused) return;
    if ((STATE.isApplyingLayout || isEventGuarded()) && attempt < 4) {
      try {
        Timer.after(0.6, () => fire(attempt + 1));
      } catch (e) {}
      return;
    }
    try {
      fn();
    } catch (e) {}
  };
  try {
    Timer.after(0.6, () => fire(0));
  } catch (e) {}
}

/**
 * Focus events arriving inside the event guard were dropped silently, while
 * windowDidOpen defers through retries — so a window first focused during a
 * layout stayed orphaned until its next focus (if any). Defer unknown windows
 * past the guard instead; tracked+located windows still drop as before.
 */
function deferGuardedFocusRescue(win: Window | null | undefined): void {
  if (!win) return;
  let rawHash = 0;
  try {
    rawHash = Number(win.hash()) || 0;
  } catch (e) {
    return;
  }
  if (!rawHash) return;
  // Model-only precheck (no isEqual AX scan on this hot path).
  const reg = STATE.windows[rawHash] ? rawHash : null;
  if (reg !== null && findWindowLocation(reg)) {
    dlog('focus', () => `guarded-drop tracked #${rawHash}`);
    return;
  }
  if (rawHash === lastGuardedDeferHash && nowMs() - lastGuardedDeferAt < 800) return;
  lastGuardedDeferHash = rawHash;
  lastGuardedDeferAt = nowMs();
  dlog('focus', () => `guarded-defer untracked #${rawHash} ${fmtWin(win)}`);
  deferPastGuard(() => routeWindowToActiveSplit(win, { allowUntitled: true, allowMoveExisting: false, src: 'guarded-focus' }));
}

/**
 * Closes arriving mid-layout were dropped entirely: no detach, no re-tile —
 * the dead tab kept its share of the frame and survivors never claimed the
 * space. Defer past the layout instead.
 */
function deferGuardedClose(win: Window | null | undefined): void {
  if (!win) return;
  let rawHash = 0;
  try {
    rawHash = Number(win.hash()) || 0;
  } catch (e) {}
  if (rawHash !== 0 && rawHash === lastGuardedCloseDeferHash && nowMs() - lastGuardedCloseDeferAt < 800) {
    return;
  }
  lastGuardedCloseDeferHash = rawHash;
  lastGuardedCloseDeferAt = nowMs();
  dlog('close', () => `close-defer (layout-busy) #${rawHash} ${fmtWin(win)}`);
  const fire = (attempt: number): void => {
    if (STATE.wmPaused) return;
    if (STATE.isApplyingLayout && attempt < 8) {
      try {
        Timer.after(0.15, () => fire(attempt + 1));
      } catch (e) {}
      return;
    }
    try {
      handleClosedWindow(win);
    } catch (e) {}
  };
  try {
    Timer.after(0.15, () => fire(0));
  } catch (e) {}
}

export function registerEvents(): void {
  Event.on('windowDidOpen', (win: Window) => {
    if (STATE.wmPaused) return;
    // Bounded retry chain: browsers construct windows asynchronously (placeholder AX
    // element first, sized/titled later), so a single 0.15s retry misses slow windows
    // and leaves them stuck at OS level forever. Each attempt re-checks the layout
    // guard so opens during applyLayout defer instead of dropping silently.
    const attemptRoute = (retriesLeft: number[]): void => {
      if (STATE.wmPaused) return;
      dlog('route', () => `open attempt (${retriesLeft.length} left) ${fmtWin(win)}${STATE.isApplyingLayout ? ' [layout-busy: defer]' : ''}`);
      if (!STATE.isApplyingLayout) {
        if (
          routeWindowToActiveSplit(win, {
            allowUntitled: true,
            allowMoveExisting: false,
            src: 'open-retry',
          })
        ) {
          return;
        }
        // Already placed by another path (launch poll, focus rescue) — stop retrying.
        const hh = findExistingRegisteredHash(win);
        if (hh && findWindowLocation(hh)) return;
      }
      const next = retriesLeft[0];
      if (next === undefined) {
        dlog('route', () => `open retries exhausted (stays unmanaged) ${fmtWin(win)}`);
        return;
      }
      Timer.after(next, () => attemptRoute(retriesLeft.slice(1)));
    };
    if (!STATE.isApplyingLayout) {
      if (
        routeWindowToActiveSplit(win, {
          allowUntitled: true,
          allowMoveExisting: false,
          src: 'open',
        })
      ) {
        return;
      }
      const hh = findExistingRegisteredHash(win);
      if (hh && findWindowLocation(hh)) return;
    }
    dlog('route', () => `open first-attempt miss, scheduling retries ${fmtWin(win)}`);
    attemptRoute([0.15, 0.45, 0.9, 1.8]);
  });

  Event.on('appDidLaunch', (app: App) => {
    if (STATE.wmPaused) return;
    dlog('route', () => {
      let nm = '?';
      let pid = 0;
      try {
        nm = app.name() || '?';
        pid = app.processIdentifier() || 0;
      } catch (e) {}
      return `appDidLaunch ${nm}(pid=${pid})`;
    });
    pollAppForNewWindow(app);
  });

  Event.on('appDidActivate', (app: App) => {
    if (STATE.wmPaused || !app) return;
    refreshDynamicTheme({ reason: 'focus', app, onUpdate: renderPersistentHUD });
    if (STATE.promptModal || STATE.helpOpen || STATE.helpSearchModal) {
      try {
        if (app.bundleIdentifier() !== 'org.khirviko.Phoenix') {
          dismissOpenPanelsOnFocusLoss();
        }
      } catch (e) {}
    }
    if (STATE.windowRules.some((r) => r.actions.keysInactive !== undefined || r.actions.keysPanelEnable !== undefined)) {
      syncManagedHotkeysRegistration();
    }
    if (isEventGuarded()) {
      if (!STATE.isApplyingLayout) {
        renderPersistentHUD();
        renderFrameTabBars();
      }
      return;
    }
    const ctx = getActiveTreeContext();
    const isExplicitlyArmed = Boolean(
      STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === ctx.activeFrameId
    );

    if (isExplicitlyArmed) {
      pollAppForNewWindow(app);
    } else if (
      nowMs() - STATE.lastWindowCloseAt > 650 &&
      nowMs() - STATE.lastWorkspaceSwitchAt > 350
    ) {
      try {
        const isTrackedHidden = (ch: number, loc: ReturnType<typeof findWindowLocation>): boolean =>
          Boolean(
            STATE.parked.has(ch) ||
              (loc &&
                loc.type === 'workspace' &&
                !getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index)) ||
              (loc &&
                loc.type === 'floating_frame' &&
                (loc.isScratchpad
                  ? !loc.screenState.scratchpad.visible
                  : !loc.workspace ||
                    !getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index))) ||
              (loc && loc.type === 'scratchpad' && !loc.screenState.scratchpad.visible)
          );

        // If this app already has a visible tracked window on screen (e.g. two Chrome/Terminal
        // windows on different workspaces), activating the app is focusing its visible window —
        // never mark its parked sibling on another workspace as urgent/demanding.
        const allAppWins = app.windows() || [];
        let hasVisibleTrackedWindow = false;
        for (const aw of allAppWins) {
          const ah = findExistingRegisteredHash(aw);
          if (!ah) continue;
          const aloc = findWindowLocation(ah);
          if (aloc && !isTrackedHidden(ah, aloc)) {
            hasVisibleTrackedWindow = true;
            break;
          }
        }

        let fw: Window | undefined;
        try {
          const focused = Window.focused();
          if (focused && focused.app()?.processIdentifier() === app.processIdentifier()) {
            fw = focused;
          }
        } catch (e) {}
        const mw = fw || app.mainWindow();
        const candidates: Window[] = mw ? [mw] : allAppWins;
        for (const w of candidates) {
          const ch = findExistingRegisteredHash(w);
          if (!ch) continue;
          const loc = findWindowLocation(ch);
          if (isTrackedHidden(ch, loc)) {
            if (!hasVisibleTrackedWindow) {
              markWindowUrgent(ch, 'activate');
              // If still parked (demand_auto_jump excludes activate), bounce OS focus back
              // to the active visible window so input isn't stranded on an off-screen window.
              if (STATE.parked.has(ch)) {
                const activeWin = getActiveContextWindow();
                if (activeWin) {
                  const activeH = findExistingRegisteredHash(activeWin);
                  if (activeH !== ch && (!activeH || !STATE.parked.has(activeH))) {
                    setEventGuard(180);
                    focusWindowReliably(activeWin);
                  }
                }
              }
            }
            break;
          }
          if (loc && loc.type === 'floating_frame') {
            loc.frame.activeTab = loc.tabIndex;
            normalizeFrameTabsAndScroll(loc.frame);
            recordWindowFocus(ch);
            if (loc.isScratchpad) {
              loc.screenState.scratchpad.focused = true;
              loc.screenState.scratchpad.activeFloatingFrameId = loc.frame.id;
            } else if (loc.workspace) {
              const matchingVm = loc.screenState.virtualMonitors.find(
                (v) => v.visible && v.wsIndex === loc.workspace!.index
              );
              if (matchingVm) {
                loc.screenState.scratchpad.focused = false;
                loc.screenState.activeVirtualMonitorId = matchingVm.id;
                loc.screenState.lastVirtualMonitorId = matchingVm.id;
                loc.workspace.activeFloatingFrameId = loc.frame.id;
              } else if (loc.workspace.index === loc.screenState.activeWsIndex) {
                loc.screenState.scratchpad.focused = false;
                loc.screenState.activeVirtualMonitorId = null;
                loc.workspace.activeFloatingFrameId = loc.frame.id;
              }
            }
            renderPersistentHUD();
            renderFrameTabBars();
          } else if (loc && loc.type === 'scratchpad') {
            loc.screenState.scratchpad.focused = true;
            loc.screenState.scratchpad.activeFrameId = loc.frame.id;
            loc.screenState.scratchpad.activeFloatingFrameId = null;
            loc.frame.activeTab = loc.tabIndex;
            normalizeFrameTabsAndScroll(loc.frame);
            recordWindowFocus(ch);
            renderPersistentHUD();
            renderFrameTabBars();
          } else if (loc && loc.type === 'workspace') {
            const matchingVm = loc.screenState.virtualMonitors.find(
              (v) => v.visible && v.wsIndex === loc.workspace.index
            );
            if (matchingVm) {
              loc.screenState.scratchpad.focused = false;
              loc.screenState.activeVirtualMonitorId = matchingVm.id;
              loc.screenState.lastVirtualMonitorId = matchingVm.id;
              loc.workspace.activeFrameId = loc.frame.id;
              loc.workspace.activeFloatingFrameId = null;
              loc.frame.activeTab = loc.tabIndex;
              normalizeFrameTabsAndScroll(loc.frame);
              recordWindowFocus(ch);
            } else if (loc.workspace.index === loc.screenState.activeWsIndex) {
              loc.screenState.scratchpad.focused = false;
              loc.screenState.activeVirtualMonitorId = null;
              loc.workspace.activeFrameId = loc.frame.id;
              loc.workspace.activeFloatingFrameId = null;
              loc.frame.activeTab = loc.tabIndex;
              normalizeFrameTabsAndScroll(loc.frame);
              recordWindowFocus(ch);
            }
            renderPersistentHUD();
            renderFrameTabBars();
          }
        }
      } catch (e) {}
    }
  });

  Event.on('windowDidClose', (win: Window) => {
    if (STATE.wmPaused) return;
    if (STATE.isApplyingLayout) {
      deferGuardedClose(win);
      return;
    }
    handleClosedWindow(win);
  });

  // Adopt unminimized windows: restoring a minimized window never emits windowDidOpen,
  // so without this the window sits unmanaged at OS level forever. Lenient on titles
  // like windowDidOpen: an interacting window proves itself; phantoms still fail the
  // size/normal/app gates.
  Event.on('windowDidUnminimize', (win: Window) => {
    if (STATE.wmPaused || !win) return;
    if (STATE.isApplyingLayout || isEventGuarded()) {
      dlog('route', () => `unmin-defer (guarded) ${fmtWin(win)}`);
      deferPastGuard(() => {
        if (!isManageableWindow(win, true)) return;
        const h = findExistingRegisteredHash(win);
        if (h && findWindowLocation(h)) return;
        routeWindowToActiveSplit(win, { allowUntitled: true, allowMoveExisting: false, src: 'guarded-unmin' });
      });
      return;
    }
    if (!isManageableWindow(win, true)) return;
    const h = findExistingRegisteredHash(win);
    if (h && findWindowLocation(h)) return;
    routeWindowToActiveSplit(win, { allowUntitled: true, allowMoveExisting: false, src: 'unmin' });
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

    let wiped = 0;
    for (const hStr of Object.keys(STATE.windows)) {
      const h = Number(hStr);
      const meta = STATE.windows[h];
      if (meta && meta.pid === pid) {
        STATE.lastWindowCloseAt = nowMs();
        STATE.urgent.delete(h);
        detachWindowEverywhere(h);
        STATE.tagged.delete(h);
        STATE.parked.delete(h);
        STATE.shaded.delete(h);
        STATE.pseudotiled.delete(h);
        STATE.minimized = STATE.minimized.filter((m) => m.hash !== h);
        STATE.fullScreenWinHashes.delete(h);
        delete STATE.windows[h];
        anyRemoved = true;
        wiped += 1;
      }
    }
    if (wiped > 0) {
      dlog('close', () => `terminate-wipe pid=${pid} removed=${wiped} windows`);
      schedulePersistWindowRestoreLedger();
    }

    if (anyRemoved && !STATE.wmPaused && !STATE.isApplyingLayout) {
      setEventGuard(450);
      STATE.armedEmptyFrame = null;
      applyLayout(currentScreen(), { forceResize: false, raiseActive: true, focusActive: true });
    }
  });

  Event.on('spaceDidChange', () => {
    dlog('cycle', () => 'spaceDidChange (native space switch)');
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
          if (targetFrame || (STATE.fakeNotionWM && lp && !lp.isScratchpad && ss && ss.workspaces[lp.wsIndex]?.floating)) {
            const targetWs = lp && !lp.isScratchpad && ss ? ss.workspaces[lp.wsIndex] : getActiveTreeContext(scr).workspace;
            const attached = targetWs
              ? attachWindowToTargetContainer(entry.win, targetWs, scr.flippedVisibleFrame(), {
                  targetTiledFrame: targetFrame,
                })
              : null;
            if (attached) reattached = true;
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
    if (STATE.wmPaused || !win) return;
    refreshDynamicTheme({ reason: 'focus', win, onUpdate: renderPersistentHUD });
    if (STATE.promptModal || STATE.helpOpen || STATE.helpSearchModal) {
      try {
        const app = win.app();
        if (!app || app.bundleIdentifier() !== 'org.khirviko.Phoenix') {
          dismissOpenPanelsOnFocusLoss();
        }
      } catch (e) {}
    }
    if (STATE.windowRules.some((r) => r.actions.keysInactive !== undefined || r.actions.keysPanelEnable !== undefined)) {
      syncManagedHotkeysRegistration();
    }
    if (isEventGuarded()) {
      if (!STATE.isApplyingLayout) {
        renderPersistentHUD();
        renderFrameTabBars();
      }
      deferGuardedFocusRescue(win);
      return;
    }
    // Lenient on titles like windowDidOpen: a focused window proves itself real, and
    // requiring title+main here would permanently blind the focus rescue below to
    // background/slow-title windows that missed the open retries.
    if (!isManageableWindow(win, true)) return;

    // If user switched native macOS tabs (e.g. Cmd+1..9 in Ghostty/Finder), update the existing
    // tracked entry in-place instead of registering a duplicate window.
    const existingDirect = findExistingRegisteredHash(win);
    const tabOwnerHash = existingDirect ? null : findNativeTabGroupOwnerHash(win);
    if (tabOwnerHash) {
      dlog('focus', () => `ADOPT native-tab ${fmtWin(win)} into #${tabOwnerHash} (${STATE.windows[tabOwnerHash]?.title || '?'})`);
      adoptNativeTabIntoExistingEntry(tabOwnerHash, win);
    }
    const h = tabOwnerHash || registerWindow(win);
    if (!h) return;

    const ctx = getActiveTreeContext();
    const isExplicitlyArmed = Boolean(
      STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === ctx.activeFrameId
    );

    // Never steal a parked window (from Scratchpad or another workspace) when macOS auto-focuses
    // after closing the last window in a workspace. External activations outside the close cooldown
    // are flagged as urgent/demanding so META+O / META+I can jump to them.
    // A stale park flag with no location (detached without unparking) would block the
    // focus rescue below forever, so release it and fall through instead.
    if (STATE.parked.has(h)) {
      if (!findWindowLocation(h)) {
        dlog('focus', () => `parked flag released (no location) #${h}`);
        STATE.parked.delete(h);
      } else {
        dlog('focus', () => `parked-block focus #${h}`);
        if (
          nowMs() - STATE.lastWindowCloseAt > 650 &&
          nowMs() - STATE.lastWorkspaceSwitchAt > 350
        ) {
          markWindowUrgent(h, 'activate');
        }
        // If still parked (demand_auto_jump excludes activate, or inside cooldown),
        // bounce OS focus back to the active visible window so keyboard focus never
        // gets stranded on an off-screen parked window (e.g. Cmd+~ or Cmd+Tab).
        if (STATE.parked.has(h)) {
          const activeWin = getActiveContextWindow();
          if (activeWin) {
            const activeH = findExistingRegisteredHash(activeWin);
            if (activeH !== h && (!activeH || !STATE.parked.has(activeH))) {
              setEventGuard(180);
              focusWindowReliably(activeWin);
            }
          }
        }
        return;
      }
    }

    if (isExplicitlyArmed) {
      const originHash = STATE.armedEmptyFrame ? STATE.armedEmptyFrame.originWinHash : null;
      if (h === originHash && nowMs() - STATE.armedEmptyFrame!.timestamp <= 350) {
        return;
      }
      if (h !== originHash) {
        const ok = routeWindowToActiveSplit(win, { allowUntitled: true, allowMoveExisting: true, src: 'armed' });
        dlog('focus', () => `armed route ${fmtWin(win)} → ${ok ? 'attached' : 'FAILED'}`);
        return;
      }
      STATE.armedEmptyFrame = null;
    }

    const loc = findWindowLocation(h);
    if (!loc) {
      // Self-heal windows missed by windowDidOpen (slow-constructing browser windows,
      // events dropped during applyLayout, reveals without creation events): tile on
      // first focus instead of leaving them stuck at OS level forever. Located parked
      // windows already returned above, and route honors manage=off rules, so this
      // only rescues genuinely lost windows.
      const ok = routeWindowToActiveSplit(win, { allowUntitled: true, allowMoveExisting: false, src: 'rescue' });
      dlog('focus', () => `RESCUE ${fmtWin(win)} → ${ok ? 'attached' : 'FAILED'}`);
      return;
    }

    if (loc.type === 'scratchpad') {
      const wasSpFocused = loc.screenState.scratchpad.focused;
      loc.screenState.scratchpad.focused = true;
      loc.screenState.scratchpad.activeFrameId = loc.frame.id;
      loc.screenState.scratchpad.activeFloatingFrameId = null;
      loc.frame.activeTab = loc.tabIndex;
      normalizeFrameTabsAndScroll(loc.frame);
      recordWindowFocus(h);
      if (!wasSpFocused && loc.screenState.scratchpad.visible) {
        const spFrames = getLeafFrames(loc.screenState.scratchpad.root);
        const hasMultipleSpWindows =
          spFrames.reduce((sum, f) => sum + f.tabs.length, 0) > 1;
        if (hasMultipleSpWindows) {
          const targetScr =
            Screen.all().find((s) => s.identifier() === loc.screenState.screenId) || currentScreen();
          applyLayout(targetScr, { forceResize: false, raiseActive: true, focusActive: true });
          return;
        }
      }
    } else if (loc.type === 'floating_frame') {
      loc.frame.activeTab = loc.tabIndex;
      normalizeFrameTabsAndScroll(loc.frame);
      recordWindowFocus(h);
      if (loc.isScratchpad) {
        loc.screenState.scratchpad.focused = true;
        loc.screenState.scratchpad.activeFloatingFrameId = loc.frame.id;
      } else if (loc.workspace) {
        const prevVmId = loc.screenState.activeVirtualMonitorId;
        const prevSpFocused = loc.screenState.scratchpad.focused;
        const matchingVm = loc.screenState.virtualMonitors.find(
          (v) => v.visible && v.wsIndex === loc.workspace!.index
        );
        if (matchingVm) {
          loc.screenState.scratchpad.focused = false;
          loc.screenState.activeVirtualMonitorId = matchingVm.id;
          loc.screenState.lastVirtualMonitorId = matchingVm.id;
          loc.workspace.activeFloatingFrameId = loc.frame.id;
        } else if (loc.workspace.index === loc.screenState.activeWsIndex) {
          loc.screenState.scratchpad.focused = false;
          loc.screenState.activeVirtualMonitorId = null;
          loc.workspace.activeFloatingFrameId = loc.frame.id;
        }
        if (
          (prevSpFocused || prevVmId !== loc.screenState.activeVirtualMonitorId) &&
          loc.screenState.virtualMonitors.some((v) => v.visible)
        ) {
          const targetScr =
            Screen.all().find((s) => s.identifier() === loc.screenState.screenId) || currentScreen();
          applyLayout(targetScr, { forceResize: false, raiseActive: true, focusActive: true });
          return;
        }
      }
    } else if (loc.type === 'floating') {
      recordWindowFocus(h);
      const floatSs = getScreenState(win.screen() || currentScreen());
      if (floatSs) {
        floatSs.scratchpad.focused = false;
        const activeWs = getActiveWorkspace(floatSs);
        if (activeWs) activeWs.activeFloatingFrameId = null;
      }
    } else if (loc.type === 'workspace') {
      const prevVmId = loc.screenState.activeVirtualMonitorId;
      const prevSpFocused = loc.screenState.scratchpad.focused;
      const matchingVm = loc.screenState.virtualMonitors.find(
        (v) => v.visible && v.wsIndex === loc.workspace.index
      );
      let switchedMonitor = false;
      if (matchingVm) {
        switchedMonitor = prevVmId !== matchingVm.id || prevSpFocused;
        loc.screenState.scratchpad.focused = false;
        loc.screenState.activeVirtualMonitorId = matchingVm.id;
        loc.screenState.lastVirtualMonitorId = matchingVm.id;
        loc.workspace.activeFrameId = loc.frame.id;
        loc.workspace.activeFloatingFrameId = null;
        loc.frame.activeTab = loc.tabIndex;
        normalizeFrameTabsAndScroll(loc.frame);
        recordWindowFocus(h);
      } else if (loc.workspace.index === loc.screenState.activeWsIndex) {
        switchedMonitor = prevVmId !== null || prevSpFocused;
        loc.screenState.scratchpad.focused = false;
        loc.screenState.activeVirtualMonitorId = null;
        loc.workspace.activeFrameId = loc.frame.id;
        loc.workspace.activeFloatingFrameId = null;
        loc.frame.activeTab = loc.tabIndex;
        normalizeFrameTabsAndScroll(loc.frame);
        recordWindowFocus(h);
      }

      // When clicking into a different monitor (VM or Physical) that has multiple splits/windows,
      // immediately bring all visible frames of that monitor forward as one cohesive z-order layer
      // so its windows never intermingle with underlying monitors.
      if (switchedMonitor && loc.screenState.virtualMonitors.some((v) => v.visible)) {
        const wsFrames = getLeafFrames(loc.workspace.root);
        const hasOtherFrames = wsFrames.some((f) => f.id !== loc.frame.id && f.tabs.length > 0);
        if (hasOtherFrames) {
          const targetScr =
            Screen.all().find((s) => s.identifier() === loc.screenState.screenId) || currentScreen();
          applyLayout(targetScr, { forceResize: false, raiseActive: true, focusActive: true });
          return;
        }
      }
    }
    renderPersistentHUD();
    renderFrameTabBars();
  });

  const syncFloatingFrameFromMouseGeometry = (win: Window, isResize: boolean) => {
    if (STATE.wmPaused || STATE.isApplyingLayout || isEventGuarded() || !win) return;
    const h = findExistingRegisteredHash(win);
    if (!h) {
      // Adopt slow-constructing windows (Firefox etc.): a window unready at open that
      // is already focused receives no further open/focus events, so its first real
      // move/resize is the only readiness signal. Throttled: tooltip/phantom moves
      // must not cost AX IPC on every cursor tick.
      if (nowMs() - lastUntrackedAdoptAt < 100) return;
      lastUntrackedAdoptAt = nowMs();
      if (isManageableWindow(win, true)) {
        routeWindowToActiveSplit(win, { allowUntitled: true, allowMoveExisting: false, src: 'move-adopt' });
      }
      return;
    }
    if (STATE.parked.has(h) || STATE.shaded.has(h)) return;
    const loc = findWindowLocation(h);
    if (!loc) return;
    if (loc.type !== 'floating_frame') {
      const isFreeFloat =
        loc.type === 'floating' ||
        (loc.type === 'workspace' && Boolean(loc.workspace.floating) && !loc.workspace.zoomed) ||
        (loc.type === 'scratchpad' &&
          Boolean(loc.screenState.scratchpad.floating) &&
          !loc.screenState.scratchpad.zoomed);
      if (!isFreeFloat) return;
      const meta = STATE.windows[h];
      if (!meta) return;
      try {
        const live = win.frame();
        if (!live || live.width < 100 || live.height < 60) return;
        const prev = meta.lastAppliedRect || meta.floatRect;
        const sizeChanged =
          isResize ||
          !prev ||
          Math.abs(live.width - prev.width) > 3 ||
          Math.abs(live.height - prev.height) > 3;
        if (sizeChanged) {
          meta.floatMaxH = null;
          meta.floatMaxV = null;
        }
        meta.floatRect = { ...live };
        meta.lastAppliedRect = { ...live };
        const scr =
          loc.type === 'floating'
            ? win.screen() || currentScreen()
            : Screen.all().find((s) => s.identifier() === loc.screenState.screenId) || currentScreen();
        if (scr) renderFrameTabBars(scr);
      } catch (e) {}
      return;
    }
    const ff = loc.frame;
    if (ff.tabs[ff.activeTab] !== h) return;
    const isPseudo = STATE.pseudotiled.has(h);
    const meta = STATE.windows[h];
    if (!meta) return;
    try {
      const live = win.frame();
      if (!live || live.width < 100 || live.height < 60) return;
      const prev = meta.lastAppliedRect || (isPseudo ? meta.pseudoFloatRect : ff.floatRect);
      const sizeChanged =
        isResize ||
        !prev ||
        Math.abs(live.width - prev.width) > 3 ||
        Math.abs(live.height - prev.height) > 3;

      if (!isPseudo) {
        if (sizeChanged && (ff.maxH || ff.maxV)) {
          ff.maxH = false;
          ff.maxV = false;
          ff.floatMaxH = null;
          ff.floatMaxV = null;
        } else if (ff.maxH || ff.maxV) {
          return;
        }
      } else if (sizeChanged) {
        meta.floatMaxH = null;
        meta.floatMaxV = null;
      }

      if (!sizeChanged && prev) {
        const dx = Math.round(live.x - prev.x);
        const dy = Math.round(live.y - prev.y);
        if (ff.floatRect) {
          ff.floatRect = {
            x: Math.round(ff.floatRect.x + dx),
            y: Math.round(ff.floatRect.y + dy),
            width: ff.floatRect.width,
            height: ff.floatRect.height,
          };
        } else {
          ff.floatRect = { ...live };
        }
        for (const th of ff.tabs) {
          const tMeta = STATE.windows[th];
          if (!tMeta) continue;
          if (th === h && isPseudo) {
            tMeta.pseudoFloatRect = { ...live };
          } else if (tMeta.pseudoFloatRect) {
            tMeta.pseudoFloatRect = {
              x: Math.round(tMeta.pseudoFloatRect.x + dx),
              y: Math.round(tMeta.pseudoFloatRect.y + dy),
              width: tMeta.pseudoFloatRect.width,
              height: tMeta.pseudoFloatRect.height,
            };
          }
          tMeta.floatRect = { ...ff.floatRect };
          tMeta.lastAppliedRect = th === h ? { ...live } : null;
        }
      } else if (isPseudo) {
        meta.pseudoFloatRect = { ...live };
        meta.lastAppliedRect = { ...live };
      } else {
        ff.floatRect = { ...live };
        for (const th of ff.tabs) {
          const tMeta = STATE.windows[th];
          if (!tMeta || STATE.pseudotiled.has(th)) continue;
          tMeta.floatRect = { ...live };
          tMeta.lastAppliedRect = th === h ? { ...live } : null;
        }
      }
      const scr =
        Screen.all().find((s) => s.identifier() === loc.screenState.screenId) || currentScreen();
      if (scr) renderFrameTabBars(scr);
    } catch (e) {}
  };

  Event.on('windowDidMove', (win: Window) => syncFloatingFrameFromMouseGeometry(win, false));
  Event.on('windowDidResize', (win: Window) => syncFloatingFrameFromMouseGeometry(win, true));

  Event.on('screensDidChange', () => {
    if (STATE.wmPaused) return;
    applyLayout(currentScreen(), { forceResize: true, focusActive: false });
  });

  registerBeforeQuitHook(() => {
    restoreAllWindowsOnExit();
  });
  Event.on('willTerminate', () => {
    restoreAllWindowsOnExit();
  });

  Timer.every(2.0, () => {
    pollHiddenWindowTitles();
  });
  startOrphanSweep();
}

const sweepSkipUntil = new Map<number, number>();
let orphanSweepArmed = false;

/**
 * Frontmost-app orphan sweep: some windows (rapid Safari/Firefox births) emit
 * zero Phoenix events — no open, no focus — so no event path can ever route
 * them. Every 2.5s, check the frontmost app's windows for manageable but
 * unplaced ones and route them. Steady-state cost is one app.windows() call
 * plus free hash lookups; launcher apps are skipped so mid-launch typing is
 * never disturbed, and rejected hashes cool down for 30s to avoid log churn.
 */
function sweepFrontmostAppForOrphans(): void {
  if (STATE.wmPaused || STATE.isApplyingLayout || isEventGuarded()) return;
  let app: App | null | undefined = null;
  try {
    app = App.focused();
  } catch (e) {
    return;
  }
  if (!app) return;
  try {
    const bid = app.bundleIdentifier();
    if (bid && IGNORED_BUNDLE_IDS.has(bid)) return;
  } catch (e) {}
  let wins: Window[] = [];
  try {
    wins = app.windows() || [];
  } catch (e) {
    return;
  }
  const now = nowMs();
  const usesNativeTabs = appUsesNativeMacOSTabs(app);
  let recentOnScreen: Window[] | null | undefined;
  for (const w of wins) {
    let rawHash = 0;
    try {
      rawHash = Number(w.hash()) || 0;
    } catch (e) {
      continue;
    }
    if (!rawHash) continue;
    if ((sweepSkipUntil.get(rawHash) || 0) > now) continue;
    if (STATE.parked.has(rawHash)) continue;
    if (STATE.windows[rawHash] && findWindowLocation(rawHash)) continue;
    // Adopted native macOS tabs keep their owning hash in STATE.windows while
    // swapping meta.win to the active tab handle; check by handle identity too.
    const existingReg = findExistingRegisteredHash(w);
    if (existingReg !== null && (STATE.parked.has(existingReg) || findWindowLocation(existingReg))) continue;
    // Visible only: background native tabs are hidden by definition, and
    // sweeping them would re-adopt (stealing the entry handle) every tick.
    let vis = false;
    try {
      vis = w.isVisible();
    } catch (e) {
      continue;
    }
    if (!vis) continue;
    // On macOS, PHWindow.isVisible() returns true for inactive NSWindowTabGroup tabs too.
    // For native-tab apps, require the window to be actually on-screen in WindowServer
    // (Window.recent()) so background tabs are never swept and re-adopted every tick.
    if (usesNativeTabs) {
      if (recentOnScreen === undefined) {
        try {
          recentOnScreen = Window.recent() || [];
        } catch (e) {
          recentOnScreen = null;
        }
      }
      if (
        recentOnScreen &&
        !recentOnScreen.some((rw) => {
          try {
            return rw.isEqual(w);
          } catch (e) {
            return false;
          }
        })
      ) {
        continue;
      }
    }
    // Never sweep a window parked off-screen (e.g. at parkPoint(scr) from another workspace).
    try {
      const wf = w.frame();
      const wScr = w.screen() || currentScreen();
      const sf = wScr ? wScr.flippedFrame() : null;
      if (wf && sf) {
        const onScreen =
          wf.x + wf.width > sf.x + 20 &&
          wf.x < sf.x + sf.width - 20 &&
          wf.y + wf.height > sf.y + 20 &&
          wf.y < sf.y + sf.height - 20;
        if (!onScreen) {
          dlog('route', () => `sweep-skip offscreen ${fmtWin(w)}`);
          continue;
        }
      }
    } catch (e) {}
    const ok = routeWindowToActiveSplit(w, { allowUntitled: true, allowMoveExisting: false, src: 'sweep' });
    if (!ok) {
      if (sweepSkipUntil.size > 300) sweepSkipUntil.clear();
      sweepSkipUntil.set(rawHash, now + 30000);
    }
  }
  pruneDeadSweepWindows(app, wins);
}

/**
 * Collects tab hashes currently shown on screen (active workspace + visible
 * VMs + visible scratchpad, all screens) so dead-handle pruning covers every
 * phantom holding visible space, not just the frontmost app's entries.
 */
function collectVisibleTabHashes(): Set<number> {
  const out = new Set<number>();
  try {
    for (const screenId of Object.keys(STATE.screens)) {
      const ss = STATE.screens[screenId];
      const wsIndices = getVisibleWorkspaceIndices(ss);
      for (const wi of wsIndices) {
        const ws = ss.workspaces[wi];
        if (!ws) continue;
        for (const f of getLeafFrames(ws.root)) for (const h of f.tabs) out.add(h);
        for (const ff of getContainerFloatingFrames(ws)) for (const h of ff.tabs) out.add(h);
      }
      if (ss.scratchpad.visible) {
        for (const f of getLeafFrames(ss.scratchpad.root)) for (const h of f.tabs) out.add(h);
        for (const ff of getContainerFloatingFrames(ss.scratchpad)) for (const h of ff.tabs) out.add(h);
      }
    }
  } catch (e) {}
  return out;
}

/**
 * Mirror of the orphan attach: a broken observer misses deaths as well as
 * births, so sweep-attached windows leave phantom tabs (holding frame space)
 * when closed. Prune tracked entries of the frontmost app or any visible
 * context whose handle is dead AND absent from the live window list (two-step
 * so transient AX errors and minimized windows never nuke a live tab).
 */
function pruneDeadSweepWindows(app: App, liveWins: Window[]): void {
  let frontPid = 0;
  try {
    frontPid = app.processIdentifier();
  } catch (e) {
    return;
  }
  if (!frontPid) return;
  const visibleTabs = collectVisibleTabHashes();
  const appWinsByPid = new Map<number, Window[] | null>();
  const liveListForPid = (pid: number): Window[] | null => {
    if (pid === frontPid) return liveWins;
    if (appWinsByPid.has(pid)) return appWinsByPid.get(pid) ?? null;
    let list: Window[] | null = null;
    try {
      const apps = App.all() || [];
      let foundApp = false;
      for (const a of apps) {
        let p = 0;
        try {
          p = a.processIdentifier();
        } catch (e) {
          continue;
        }
        if (p === pid) {
          foundApp = true;
          try {
            list = a.windows() || [];
          } catch (e) {
            list = null;
          }
          break;
        }
      }
      // App is no longer running (missed appDidTerminate): its live window list is empty.
      if (!foundApp) list = [];
    } catch (e) {
      list = null;
    }
    appWinsByPid.set(pid, list);
    return list;
  };
  let anyPrunedLocated = false;
  let prunedInFocusedContainer = false;
  const affectedScreenIds = new Set<string>();
  for (const hStr of Object.keys(STATE.windows)) {
    const h = Number(hStr);
    const meta = STATE.windows[h];
    if (!meta || !meta.win) continue;
    if (meta.pid !== frontPid && !visibleTabs.has(h)) continue;
    let alive = false;
    try {
      alive = Boolean(meta.win.frame());
    } catch (e) {
      alive = false;
    }
    if (alive) continue;
    const candidates = meta.pid ? liveListForPid(meta.pid) : null;
    if (candidates === null) continue;
    let foundLive = false;
    for (const w of candidates) {
      try {
        if (w.isEqual(meta.win)) {
          foundLive = true;
          break;
        }
      } catch (e) {}
    }
    if (foundLive) continue;
    const res = detachDeadSweepWindow(h);
    if (res.hadLocation) {
      anyPrunedLocated = true;
      if (res.screenId) affectedScreenIds.add(res.screenId);
      if (res.inFocusedContainer) prunedInFocusedContainer = true;
    }
  }
  if (anyPrunedLocated && !STATE.wmPaused && !STATE.isApplyingLayout) {
    const screens = Screen.all();
    let appliedAny = false;
    for (const sid of affectedScreenIds) {
      const scr = screens.find((s) => s.identifier() === sid);
      if (!scr) continue;
      applyLayout(scr, {
        forceResize: false,
        raiseActive: prunedInFocusedContainer,
        focusActive: prunedInFocusedContainer,
      });
      appliedAny = true;
    }
    if (!appliedAny) {
      const scr = currentScreen();
      if (scr) {
        applyLayout(scr, {
          forceResize: false,
          raiseActive: prunedInFocusedContainer,
          focusActive: prunedInFocusedContainer,
        });
      }
    }
  }
}

function detachDeadSweepWindow(h: number): {
  hadLocation: boolean;
  screenId: string | null;
  inFocusedContainer: boolean;
} {
  const meta = STATE.windows[h];
  if (!meta) return { hadLocation: false, screenId: null, inFocusedContainer: false };
  const loc = findWindowLocation(h);
  let screenId: string | null = null;
  let inFocusedContainer = false;
  if (loc && loc.type !== 'floating') {
    const ss = loc.screenState;
    screenId = ss.screenId;
    const focusedVm = getFocusedVirtualMonitor(ss);
    const spFocused = Boolean(ss.scratchpad.visible && ss.scratchpad.focused);
    if (loc.type === 'scratchpad') {
      inFocusedContainer = spFocused;
    } else if (loc.type === 'floating_frame') {
      if (loc.isScratchpad) {
        inFocusedContainer = spFocused;
      } else if (!spFocused && loc.workspace) {
        inFocusedContainer = focusedVm
          ? loc.workspace.index === focusedVm.wsIndex
          : loc.workspace.index === ss.activeWsIndex;
      }
    } else if (loc.type === 'workspace' && !spFocused && loc.workspace) {
      inFocusedContainer = focusedVm
        ? loc.workspace.index === focusedVm.wsIndex
        : loc.workspace.index === ss.activeWsIndex;
    }
  }
  dlog('close', () => `sweep-prune #${h} ${meta.appName || '?'}:${meta.title || '?'} (dead handle, absent from live windows)`);
  STATE.urgent.delete(h);
  detachWindowEverywhere(h);
  STATE.tagged.delete(h);
  STATE.parked.delete(h);
  STATE.shaded.delete(h);
  STATE.pseudotiled.delete(h);
  STATE.pinnedWindows.delete(h);
  delete STATE.ruleAppliedSnapshots[h];
  STATE.minimized = STATE.minimized.filter((m) => m.hash !== h);
  STATE.fullScreenWinHashes.delete(h);
  clearAdoptExemption(h);
  if (STATE.armedEmptyFrame && STATE.armedEmptyFrame.originWinHash === h) {
    STATE.armedEmptyFrame = null;
  }
  delete STATE.windows[h];
  schedulePersistWindowRestoreLedger();
  return { hadLocation: Boolean(loc), screenId, inFocusedContainer };
}

function startOrphanSweep(): void {
  if (orphanSweepArmed) return;
  orphanSweepArmed = true;
  try {
    Timer.every(2.5, sweepFrontmostAppForOrphans);
  } catch (e) {
    orphanSweepArmed = false;
  }
}
