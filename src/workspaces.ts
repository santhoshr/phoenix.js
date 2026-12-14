import { CONFIG } from './config';
import { dlog } from './debug';
import { desktopFallbackAppName, isNonMac } from './platform';
import { notifyToast, renderFrameTabBars, renderPersistentHUD } from './hud';
import { applyLayout } from './layout';
import { applyWorkspaceRulesForWorkspace } from './rules';
import {
  STATE,
  createDefaultWorkspaceTree,
  currentScreen,
  ensureContainerFloatingFrames,
  getActiveTreeContext,
  getActiveWorkspace,
  getContainerFloatingFrames,
  getFocusedVirtualMonitor,
  getScreenState,
  isVirtualMonitorActiveForCurrentWs,
  nowMs,
  recordWindowFocus,
  setEventGuard,
} from './state';
import { findFrameById, getLeafFrames, normalizeFrameTabsAndScroll } from './tree';
import {
  IGNORED_BUNDLE_IDS,
  detachWindowEverywhere,
  findExistingRegisteredHash,
  safeWindowTitle,
  syncActiveTabFromFocusedWindow,
  syncNativeTabsInFrames,
} from './windows';
import type {
  CycleTarget,
  CycleTargetFullScreen,
  FrameNode,
  FullScreenSpaceEntry,
  PrevSpaceTarget,
  ScreenState,
  WorkspaceState,
} from './types/wm';

// ============================================================================
// USER-EDITABLE STARTUP / SCAN IGNORE LISTS
// Add or remove slow zero-window background apps shown in `<space>debug` here.
// ============================================================================
export const USER_IGNORED_APP_NAMES: string[] = [
  'Wi-Fi',
  'com.apple.PressAndHold',
  'Karabiner-Console-User-Server',
];

export const USER_IGNORED_BUNDLE_IDS: string[] = [
  'com.apple.PressAndHold',
  'com.apple.wifi.WiFiAgent',
  'org.pqrs.Karabiner-Console-User-Server',
];

export const IGNORED_BUNDLE_PREFIXES: string[] = [
  'com.apple.WebKit',
  'com.apple.Core',
  'com.apple.AppKit',
  'com.apple.Siri',
  'com.apple.accessibility',
  'com.apple.security',
  'com.apple.TextInput',
  'com.apple.ViewBridge',
  'com.apple.Cloud',
  'com.apple.AirPlay',
  'com.apple.InputMethodKit',
  'com.apple.AmbientDisplay',
  'com.apple.OSDUIHelper',
  'com.apple.universalcontrol',
  'com.apple.dock.',
  'com.apple.QuickLook',
  'com.apple.PassKit',
  'com.apple.LocalAuthentication',
  'com.apple.AuthenticationServices',
  'com.apple.StoreKit',
  'com.apple.RemoteManagement',
  'com.apple.ScreenTime',
  'com.apple.FamilyControls',
  'com.apple.Notification',
  'com.apple.UserNotification',
  'com.apple.Safari.SafeBrowsing',
  'com.apple.controlcenter',
  'com.apple.wifi',
];

const USER_IGNORED_APP_NAMES_SET = new Set(USER_IGNORED_APP_NAMES.map((n) => n.toLowerCase()));
const USER_IGNORED_BUNDLE_IDS_SET = new Set(USER_IGNORED_BUNDLE_IDS);

export function sameSpaceTarget(a: PrevSpaceTarget | null | undefined, b: PrevSpaceTarget | null | undefined): boolean {
  if (!a || !b || a.type !== b.type) return false;
  return a.type === 'workspace'
    ? b.type === 'workspace' && a.wsIndex === b.wsIndex
    : b.type === 'fullscreen' && a.spaceHash === b.spaceHash;
}

export function recordSpaceTransition(
  ss: ScreenState | null | undefined,
  from: PrevSpaceTarget | null | undefined,
  to: PrevSpaceTarget
): void {
  if (!ss) return;
  if (from && !sameSpaceTarget(from, to)) {
    ss.prevSpaceTarget = from;
  }
  ss.lastSpaceTarget = to;
}

export function isWorkspaceNonEmpty(ws: WorkspaceState | null | undefined, screenId?: string): boolean {
  if (!ws || !ws.root) return false;
  const frames = getLeafFrames(ws.root);
  for (const f of frames) {
    for (const h of f.tabs) {
      if (STATE.fullScreenWinHashes.has(h)) continue;
      const meta = STATE.windows[h];
      if (meta && meta.win) return true;
    }
  }
  for (const h of STATE.floating) {
    if (STATE.fullScreenWinHashes.has(h)) continue;
    const meta = STATE.windows[h];
    if (!meta || !meta.win || !meta.lastPlacement) continue;
    if (meta.lastPlacement.isScratchpad) continue;
    if (screenId && meta.lastPlacement.screenId && meta.lastPlacement.screenId !== screenId) continue;
    if (meta.lastPlacement.wsIndex === ws.index) return true;
  }
  return false;
}

export function recordFullScreenSpace(
  space: Space | null | undefined,
  win: Window | null | undefined,
  screen?: Screen
): FullScreenSpaceEntry | null {
  if (!space || !win) return null;
  let spaceHash: number | null = null;
  try {
    spaceHash = Number(space.hash());
  } catch (e) {
    return null;
  }
  if (!spaceHash) return null;

  let winHash: number | null = null;
  let app: App | null = null;
  let appName = 'App';
  let title = '';
  try {
    winHash = findExistingRegisteredHash(win) || Number(win.hash()) || null;
    app = win.app();
    if (app) {
      const bid = app.bundleIdentifier();
      if (bid && IGNORED_BUNDLE_IDS.has(bid)) return null;
      appName = app.name() || 'App';
    }
    title = safeWindowTitle(win);
  } catch (e) {
    return null;
  }

  // If this window was previously tiled in a workspace, detach it (preserving lastPlacement)
  // so its old workspace isn't treated as non-empty or refocused back into this fullscreen Space.
  if (winHash) {
    if (STATE.windows[winHash]) {
      detachWindowEverywhere(winHash);
      STATE.parked.delete(winHash);
    }
    STATE.fullScreenWinHashes.add(winHash);
  }

  const scr = screen || currentScreen();
  const entry: FullScreenSpaceEntry = {
    spaceHash,
    screenId: scr ? scr.identifier() : null,
    win,
    winHash,
    pid: app ? app.processIdentifier() : null,
    app,
    appName,
    title,
  };
  STATE.fullScreenSpaces.set(spaceHash, entry);
  return entry;
}

export function pruneFullScreenSpaces(scr: Screen | undefined, activeFsHashSet: Set<number>): FullScreenSpaceEntry[] {
  const screenId = scr ? scr.identifier() : null;
  const removed: FullScreenSpaceEntry[] = [];
  for (const [sHash, entry] of STATE.fullScreenSpaces.entries()) {
    if (screenId && entry.screenId && entry.screenId !== screenId) continue;
    let isDead = !activeFsHashSet.has(sHash);
    if (!isDead && entry.app) {
      try {
        if (entry.app.isTerminated()) isDead = true;
      } catch (e) {
        isDead = true;
      }
    }
    if (isDead) {
      STATE.fullScreenSpaces.delete(sHash);
      if (entry.winHash) STATE.fullScreenWinHashes.delete(entry.winHash);
      removed.push(entry);
    }
  }
  return removed;
}

export function isLikelyGuiApp(app: App | null | undefined): boolean {
  if (!app) return false;
  try {
    if (app.isTerminated() || app.isHidden()) return false;
    if (isNonMac()) return true;
    const bid = app.bundleIdentifier();
    if (!bid || IGNORED_BUNDLE_IDS.has(bid) || USER_IGNORED_BUNDLE_IDS_SET.has(bid)) return false;
    const lowerBid = bid.toLowerCase();
    if (
      lowerBid.includes('.helper') ||
      lowerBid.includes('.agent') ||
      lowerBid.includes('.xpc') ||
      lowerBid.includes('renderer') ||
      lowerBid.includes('plugin') ||
      lowerBid.includes('daemon') ||
      lowerBid.includes('updater') ||
      lowerBid.includes('crashpad') ||
      lowerBid.includes('notifier') ||
      lowerBid.includes('service')
    ) {
      return false;
    }
    for (const prefix of IGNORED_BUNDLE_PREFIXES) {
      if (bid.startsWith(prefix)) return false;
    }
    const name = app.name();
    if (!name || name.trim().length === 0) return false;
    const lowerName = name.trim().toLowerCase();
    if (lowerName === 'phoenix-hlwm-bg' || USER_IGNORED_APP_NAMES_SET.has(lowerName)) return false;
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Fallback discovery for pre-existing fullscreen Spaces not yet seen via spaceDidChange.
 * Rate-limited, skips background daemons/helpers, and early-exits as soon as resolved.
 * When `asyncChunked` is true, scans in small non-blocking chunks so the UI never freezes.
 */
export function discoverUncachedFullScreenSpaces(
  scr: Screen,
  missingHashes: Set<number>,
  asyncChunked?: boolean
): void {
  if (isNonMac() || !scr || !missingHashes || missingHashes.size === 0) return;
  const now = nowMs();
  if (!asyncChunked && now - STATE.fullScreenScanAt < 5000) return;
  STATE.fullScreenScanAt = now;

  const remaining = new Set<number>(missingHashes);

  const tryMatchWindow = (w: Window | undefined) => {
    if (!w || remaining.size === 0) return;
    try {
      const wSpaces = w.spaces();
      if (!wSpaces || wSpaces.length === 0) return;
      for (const sp of wSpaces) {
        const sh = Number(sp.hash());
        if (remaining.has(sh)) {
          recordFullScreenSpace(sp, w, scr);
          remaining.delete(sh);
        }
      }
    } catch (e) {}
  };

  // 1. Check focused window first (1 AX call)
  try {
    tryMatchWindow(Window.focused());
  } catch (e) {}
  if (remaining.size === 0) return;

  // 2. Check already-tracked windows before enumerating apps
  for (const hStr of Object.keys(STATE.windows)) {
    if (remaining.size === 0) return;
    const meta = STATE.windows[Number(hStr)];
    if (meta && meta.win) tryMatchWindow(meta.win);
  }
  if (remaining.size === 0) return;

  // 3. Filter to likely GUI apps (pure in-memory checks, 0 AX IPC)
  let guiApps: App[] = [];
  try {
    guiApps = App.all().filter(isLikelyGuiApp);
  } catch (e) {
    return;
  }
  if (guiApps.length === 0) return;

  const scanApp = (app: App) => {
    try {
      const wins = app.windows();
      if (!wins || wins.length === 0) return;
      for (const w of wins) {
        if (remaining.size === 0) break;
        tryMatchWindow(w);
      }
    } catch (e) {}
  };

  if (asyncChunked) {
    const chunkSize = 5;
    let idx = 0;
    const runChunk = () => {
      if (remaining.size === 0 || idx >= guiApps.length) return;
      const end = Math.min(guiApps.length, idx + chunkSize);
      for (; idx < end && remaining.size > 0; idx++) {
        scanApp(guiApps[idx]);
      }
      if (remaining.size > 0 && idx < guiApps.length) {
        Timer.after(0.02, runChunk);
      }
    };
    Timer.after(0.02, runChunk);
    return;
  }

  for (const app of guiApps) {
    if (remaining.size === 0) break;
    scanApp(app);
  }
}

export function warmFullScreenCacheAsync(): void {
  for (const scr of Screen.all()) {
    let spaces: Space[] = [];
    try {
      spaces = scr.spaces() || [];
    } catch (e) {
      continue;
    }
    const missing = new Set<number>();
    for (const sp of spaces) {
      try {
        if (sp.isFullScreen()) {
          const sh = Number(sp.hash());
          if (!STATE.fullScreenSpaces.has(sh)) missing.add(sh);
        }
      } catch (e) {}
    }
    if (missing.size > 0) {
      discoverUncachedFullScreenSpaces(scr, missing, true);
    }
  }
}

export function getFullScreenTargetsForScreen(scr: Screen): CycleTargetFullScreen[] {
  if (!scr) return [];
  let spaces: Space[] = [];
  try {
    spaces = scr.spaces() || [];
  } catch (e) {
    return [];
  }

  const fsSpaces: { space: Space; spaceHash: number }[] = [];
  const activeFsHashes = new Set<number>();
  for (const sp of spaces) {
    try {
      if (sp.isFullScreen()) {
        const sh = Number(sp.hash());
        fsSpaces.push({ space: sp, spaceHash: sh });
        activeFsHashes.add(sh);
      }
    } catch (e) {}
  }

  pruneFullScreenSpaces(scr, activeFsHashes);

  if (fsSpaces.length === 0) return [];

  const missing = new Set<number>();
  for (const item of fsSpaces) {
    if (!STATE.fullScreenSpaces.has(item.spaceHash)) {
      missing.add(item.spaceHash);
    }
  }
  if (missing.size > 0) {
    discoverUncachedFullScreenSpaces(scr, missing);
  }

  const targets: CycleTargetFullScreen[] = [];
  for (const item of fsSpaces) {
    const entry = STATE.fullScreenSpaces.get(item.spaceHash);
    if (entry && (entry.win || entry.app)) {
      targets.push({
        type: 'fullscreen',
        spaceHash: item.spaceHash,
        space: item.space,
        entry,
      });
    }
  }
  targets.sort((a, b) => a.spaceHash - b.spaceHash);
  return targets;
}

export function focusFullScreenTarget(target: CycleTargetFullScreen, scr?: Screen): boolean {
  const entry = target && target.entry;
  if (!entry) return false;

  const targetScr = scr || currentScreen();
  const ss = getScreenState(targetScr);
  let fromTarget: PrevSpaceTarget | null = null;
  if (targetScr && ss) {
    try {
      const curSpace = targetScr.currentSpace();
      if (curSpace && curSpace.isFullScreen()) {
        const curHash = Number(curSpace.hash());
        if (curHash) fromTarget = { type: 'fullscreen', spaceHash: curHash };
      } else {
        fromTarget = { type: 'workspace', wsIndex: ss.activeWsIndex };
      }
    } catch (e) {
      fromTarget = { type: 'workspace', wsIndex: ss.activeWsIndex };
    }
  }

  STATE.lastWorkspaceSwitchAt = nowMs();
  setEventGuard(350);
  let focused = false;
  if (entry.win) {
    try {
      focused = Boolean(entry.win.focus());
      if (focused) entry.win.raise();
    } catch (e) {}
  }
  if (!focused && entry.app) {
    try {
      focused = Boolean(entry.app.focus()) || Boolean(entry.app.activate());
      if (focused && entry.win) {
        entry.win.focus();
        entry.win.raise();
      }
    } catch (e) {}
  }
  if (focused && targetScr) {
    if (ss) {
      recordSpaceTransition(ss, fromTarget, { type: 'fullscreen', spaceHash: target.spaceHash });
      ss.scratchpad.focused = false;
    }
    renderPersistentHUD(targetScr);
    renderFrameTabBars(targetScr);
  }
  return focused;
}

export function switchToWorkspace(index: number): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;
  if (index < 0 || index >= ss.workspaces.length) return;
  STATE.lastWorkspaceSwitchAt = nowMs();
  STATE.armedEmptyFrame = null;
  dlog('cycle', () => `ws switch → ${index} (from ${ss.activeWsIndex})`);

  let fromFullScreen = false;
  let fromFsSpaceHash: number | null = null;
  try {
    const curSpace = scr.currentSpace();
    fromFullScreen = Boolean(curSpace && curSpace.isFullScreen());
    if (fromFullScreen && curSpace) {
      fromFsSpaceHash = Number(curSpace.hash()) || null;
    }
  } catch (e) {}

  // Sync activeTab & native macOS tabs and record outgoing workspace's active tab
  if (!fromFullScreen) {
    syncActiveTabFromFocusedWindow();
    const oldWs = getActiveWorkspace(ss);
    if (oldWs) syncNativeTabsInFrames(getLeafFrames(oldWs.root));
    const oldFrame = oldWs ? findFrameById(oldWs.root, oldWs.activeFrameId) : null;
    if (oldFrame && oldFrame.tabs.length > 0) {
      const oldHash = oldFrame.tabs[oldFrame.activeTab];
      if (oldHash) recordWindowFocus(oldHash);
    }
  }

  // If focused inside a Virtual Monitor, switch THAT Virtual Monitor's workspace
  // (or move focus instead of swapping whenever a pinned VM is involved)
  const focusedVm = !fromFullScreen ? getFocusedVirtualMonitor(ss) : null;
  if (focusedVm) {
    if (index === focusedVm.wsIndex) return;
    const oldVmWs = focusedVm.wsIndex;
    const otherPinnedVm = ss.virtualMonitors.find(
      (v) => v.pinned && v.id !== focusedVm.id && v.wsIndex === index
    );
    if (otherPinnedVm) {
      // Target workspace is locked to a content-pinned VM: show it if hidden, wake its host WS if tag-bound, then focus it
      const wasHidden = !otherPinnedVm.visible;
      otherPinnedVm.visible = true;
      const needsHostSwitch =
        otherPinnedVm.boundWsIndex !== undefined &&
        otherPinnedVm.boundWsIndex !== null &&
        otherPinnedVm.boundWsIndex !== ss.activeWsIndex;
      if (needsHostSwitch) {
        ss.prevWsIndex = ss.activeWsIndex;
        ss.activeWsIndex = otherPinnedVm.boundWsIndex!;
      }
      ss.activeVirtualMonitorId = otherPinnedVm.id;
      ss.lastVirtualMonitorId = otherPinnedVm.id;
      ss.scratchpad.focused = false;
      STATE.scratchpadReturnFs = null;
      STATE.helpReturnFs = null;
      applyLayout(scr, { forceResize: wasHidden || needsHostSwitch, raiseAll: true, raiseActive: true, focusActive: true });
      return;
    }

    const otherVm = ss.virtualMonitors.find(
      (v) => isVirtualMonitorActiveForCurrentWs(v, ss) && v.id !== focusedVm.id && v.wsIndex === index
    );

    if (focusedVm.pinned) {
      // Current VM is pinned: never swap/replace its workspace; move focus to target monitor/Physical
      if (otherVm) {
        ss.activeVirtualMonitorId = otherVm.id;
        ss.lastVirtualMonitorId = otherVm.id;
      } else if (ss.activeWsIndex === index) {
        ss.activeVirtualMonitorId = null;
      } else {
        ss.prevWsIndex = ss.activeWsIndex;
        ss.activeWsIndex = index;
        ss.activeVirtualMonitorId = null;
      }
      ss.scratchpad.focused = false;
      STATE.scratchpadReturnFs = null;
      STATE.helpReturnFs = null;
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
      return;
    }

    if (focusedVm.boundWsIndex !== undefined && focusedVm.boundWsIndex !== null && focusedVm.boundWsIndex === index) {
      // A tag-bound VM cannot display its own host workspace; focus Physical instead
      ss.activeVirtualMonitorId = null;
      ss.scratchpad.focused = false;
      STATE.scratchpadReturnFs = null;
      STATE.helpReturnFs = null;
      applyLayout(scr, { forceResize: false, raiseAll: true, raiseActive: true, focusActive: true });
      return;
    }

    if (ss.activeWsIndex === index) {
      // Swap with physical monitor (no mirroring)
      ss.activeWsIndex = oldVmWs;
      focusedVm.wsIndex = index;
    } else if (otherVm) {
      // Swap with other active VM (no mirroring)
      otherVm.wsIndex = oldVmWs;
      focusedVm.wsIndex = index;
    } else {
      focusedVm.wsIndex = index;
    }
    ss.scratchpad.focused = false;
    STATE.scratchpadReturnFs = null;
    STATE.helpReturnFs = null;
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
    return;
  }

  // Repeating a direct workspace shortcut (META+1..9, 0) on the already-active workspace
  // only alternates back if the previous workspace is outside 1..10 (i.e. dynamic WS 11+).
  let targetIndex = index;
  if (!fromFullScreen && targetIndex === ss.activeWsIndex) {
    if (
      ss.prevWsIndex !== null &&
      ss.prevWsIndex !== ss.activeWsIndex &&
      (index >= 10 || ss.prevWsIndex >= 10)
    ) {
      targetIndex = ss.prevWsIndex;
    }
  }

  // Content-pinned VM check (including hidden or tag-bound pinned VMs — never pull their WS onto Physical)
  const pinnedOwnerVm = ss.virtualMonitors.find(
    (v) => v.pinned && v.wsIndex === targetIndex
  );
  if (pinnedOwnerVm && targetIndex !== ss.activeWsIndex) {
    const wasHidden = !pinnedOwnerVm.visible;
    pinnedOwnerVm.visible = true;
    const needsHostSwitch =
      pinnedOwnerVm.boundWsIndex !== undefined &&
      pinnedOwnerVm.boundWsIndex !== null &&
      pinnedOwnerVm.boundWsIndex !== ss.activeWsIndex;
    if (needsHostSwitch) {
      ss.prevWsIndex = ss.activeWsIndex;
      ss.activeWsIndex = pinnedOwnerVm.boundWsIndex!;
    }
    ss.activeVirtualMonitorId = pinnedOwnerVm.id;
    ss.lastVirtualMonitorId = pinnedOwnerVm.id;
    ss.scratchpad.focused = false;
    STATE.scratchpadReturnFs = null;
    STATE.helpReturnFs = null;
    applyLayout(scr, { forceResize: wasHidden || needsHostSwitch, raiseAll: true, raiseActive: true, focusActive: true });
    return;
  }

  // No mirroring: if targetIndex is on an active unpinned VM, swap tags (unless that VM is tag-bound and about to hide)
  const conflictVm = ss.virtualMonitors.find(
    (v) => isVirtualMonitorActiveForCurrentWs(v, ss) && v.wsIndex === targetIndex
  );
  if (conflictVm && targetIndex !== ss.activeWsIndex) {
    const willAutoHide =
      conflictVm.boundWsIndex !== undefined &&
      conflictVm.boundWsIndex !== null &&
      conflictVm.boundWsIndex !== targetIndex;
    if (!willAutoHide) {
      conflictVm.wsIndex = ss.activeWsIndex;
    }
  }

  const fromTarget: PrevSpaceTarget =
    fromFullScreen && fromFsSpaceHash
      ? { type: 'fullscreen', spaceHash: fromFsSpaceHash }
      : { type: 'workspace', wsIndex: ss.activeWsIndex };

  const changedWs = ss.activeWsIndex !== targetIndex;
  if (changedWs) {
    ss.prevWsIndex = ss.activeWsIndex;
  }
  ss.activeWsIndex = targetIndex;
  ss.scratchpad.focused = false;
  STATE.scratchpadReturnFs = null;
  STATE.helpReturnFs = null;
  recordSpaceTransition(ss, fromTarget, { type: 'workspace', wsIndex: targetIndex });

  // When returning from a full-screen Space, ensure the active frame has a window to focus
  // so macOS transitions back to the desktop Space reliably.
  let hasTargetWindow = false;
  if (fromFullScreen) {
    const ws = getActiveWorkspace(ss);
    const activeFrame = findFrameById(ws.root, ws.activeFrameId);
    const frameHasWin = (f: FrameNode | null | undefined): boolean =>
      Boolean(
        f && f.tabs.some((h) => !STATE.fullScreenWinHashes.has(h) && STATE.windows[h] && STATE.windows[h].win)
      );
    if (frameHasWin(activeFrame)) {
      hasTargetWindow = true;
    } else {
      const nonEmptyFrame = getLeafFrames(ws.root).find(frameHasWin);
      if (nonEmptyFrame) {
        ws.activeFrameId = nonEmptyFrame.id;
        hasTargetWindow = true;
      }
    }
  }

  const prevWsIdxForTransition = fromTarget.type === 'workspace' ? fromTarget.wsIndex : -1;
  const hasTagBoundTransition =
    changedWs &&
    ss.virtualMonitors.some(
      (v) =>
        v.visible &&
        v.boundWsIndex !== undefined &&
        v.boundWsIndex !== null &&
        (v.boundWsIndex === prevWsIdxForTransition || v.boundWsIndex === targetIndex)
    );

  applyLayout(scr, {
    forceResize: changedWs && !fromFullScreen,
    raiseAll: hasTagBoundTransition && !fromFullScreen,
    raiseActive: true,
    focusActive: true,
  });

  if (fromFullScreen && !hasTargetWindow) {
    setEventGuard(350);
    let leftFullScreen = false;
    try {
      for (const hStr of Object.keys(STATE.windows)) {
        const h = Number(hStr);
        if (STATE.fullScreenWinHashes.has(h)) continue;
        const meta = STATE.windows[h];
        if (!meta || !meta.win) continue;
        const wScr = meta.win.screen();
        if (wScr && wScr.identifier() !== scr.identifier()) continue;
        if (meta.win.isFullScreen()) continue;
        let ok = Boolean(meta.win.focus());
        if (!ok) {
          const app = meta.win.app();
          if (app) ok = Boolean(app.focus()) || Boolean(app.activate());
        }
        if (ok) {
          leftFullScreen = true;
          break;
        }
      }
    } catch (e) {}
    if (!leftFullScreen) {
      try {
        const desktop = App.get(desktopFallbackAppName());
        if (desktop) desktop.activate();
      } catch (e) {}
    }
    renderPersistentHUD(scr);
    renderFrameTabBars(scr);
  }
}

export function cycleWorkspace(delta: number): void {
  const scr = currentScreen();
  if (!scr) return;
  const ss = getScreenState(scr);
  if (!ss) return;
  const step = delta >= 0 ? 1 : -1;
  dlog('cycle', () => `ws cycle ${step > 0 ? '+1' : '-1'} (from ${ss.activeWsIndex})`);

  // Option 1 (Host-Workspace Cycling): skip workspaces locked inside ANY content-pinned VM
  // (whether currently visible or hidden) so META+` never pulls a pinned VM's WS onto Physical.
  const pinnedVmWsIndices = new Set<number>(
    ss.virtualMonitors.filter((v) => v.pinned).map((v) => v.wsIndex)
  );

  // Build ordered cycle ring: all non-empty non-pinned workspaces + all full-screen Spaces
  const targets: CycleTarget[] = [];
  for (let i = 0; i < ss.workspaces.length; i++) {
    if (pinnedVmWsIndices.has(i)) continue;
    if (isWorkspaceNonEmpty(ss.workspaces[i])) {
      targets.push({ type: 'workspace', wsIndex: i });
    }
  }
  const fsTargets = getFullScreenTargetsForScreen(scr);
  for (const ft of fsTargets) {
    targets.push(ft);
  }

  if (targets.length === 0) return;

  const sid = scr.identifier();
  let curSpace: Space | undefined;
  let onFullScreen = false;
  let curSpaceHash: number | null = null;
  try {
    curSpace = scr.currentSpace();
    onFullScreen = Boolean(curSpace && curSpace.isFullScreen());
    curSpaceHash = curSpace ? Number(curSpace.hash()) : null;
  } catch (e) {}

  let curTargetIdx = -1;
  const pending = STATE.pendingCycleTarget;
  if (pending && pending.screenId === sid && nowMs() - pending.timestamp < 450) {
    if (pending.type === 'fullscreen') {
      curTargetIdx = targets.findIndex((t) => t.type === 'fullscreen' && t.spaceHash === pending.spaceHash);
    } else if (pending.type === 'workspace') {
      curTargetIdx = targets.findIndex((t) => t.type === 'workspace' && t.wsIndex === pending.wsIndex);
    }
  }
  const focusedVm = !onFullScreen ? getFocusedVirtualMonitor(ss) : null;
  const curWsIdx = focusedVm && !focusedVm.pinned ? focusedVm.wsIndex : ss.activeWsIndex;

  if (curTargetIdx === -1) {
    if (onFullScreen && curSpaceHash !== null) {
      curTargetIdx = targets.findIndex((t) => t.type === 'fullscreen' && t.spaceHash === curSpaceHash);
    } else {
      curTargetIdx = targets.findIndex((t) => t.type === 'workspace' && t.wsIndex === curWsIdx);
    }
  }

  let nextTarget: CycleTarget | null = null;
  if (curTargetIdx !== -1) {
    if (targets.length === 1) return;
    const nextIdx = (curTargetIdx + step + targets.length) % targets.length;
    nextTarget = targets[nextIdx];
  } else if (!onFullScreen) {
    if (step > 0) {
      nextTarget =
        targets.find((t) => t.type === 'workspace' && t.wsIndex > curWsIdx) ||
        targets.find((t) => t.type === 'fullscreen') ||
        targets[0];
    } else {
      for (let i = targets.length - 1; i >= 0; i--) {
        const t = targets[i];
        if (t.type === 'workspace' && t.wsIndex < curWsIdx) {
          nextTarget = t;
          break;
        }
      }
      if (!nextTarget) {
        nextTarget = targets[targets.length - 1];
      }
    }
  } else {
    nextTarget = step > 0 ? targets[0] : targets[targets.length - 1];
  }

  if (!nextTarget) return;
  STATE.pendingCycleTarget = {
    screenId: sid,
    type: nextTarget.type,
    wsIndex: nextTarget.type === 'workspace' ? nextTarget.wsIndex : undefined,
    spaceHash: nextTarget.type === 'fullscreen' ? nextTarget.spaceHash : undefined,
    timestamp: nowMs(),
  };
  if (nextTarget.type === 'workspace') {
    switchToWorkspace(nextTarget.wsIndex);
  } else {
    focusFullScreenTarget(nextTarget, scr);
  }
}

export function switchToPreviousWorkspaceOrFullScreen(): boolean {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return false;

  let onFullScreen = false;
  let curSpaceHash: number | null = null;
  try {
    const curSpace = scr.currentSpace();
    onFullScreen = Boolean(curSpace && curSpace.isFullScreen());
    curSpaceHash = curSpace ? Number(curSpace.hash()) : null;
  } catch (e) {}

  const curTarget: PrevSpaceTarget =
    onFullScreen && curSpaceHash
      ? { type: 'fullscreen', spaceHash: curSpaceHash }
      : { type: 'workspace', wsIndex: ss.activeWsIndex };

  // 1. Jump directly to the recorded previous workspace or full-screen Space
  const prev = ss.prevSpaceTarget;
  if (prev && !sameSpaceTarget(prev, curTarget)) {
    if (prev.type === 'fullscreen') {
      const fsTarget = getFullScreenTargetsForScreen(scr).find((t) => t.spaceHash === prev.spaceHash);
      if (fsTarget) {
        return focusFullScreenTarget(fsTarget, scr);
      }
    } else {
      switchToWorkspace(prev.wsIndex);
      return true;
    }
  }

  // 2. Fallback: if on a full-screen Space, return to the active desktop workspace
  if (onFullScreen) {
    switchToWorkspace(ss.activeWsIndex);
    return true;
  }

  // 3. Fallback: previous workspace index, then any full-screen app or non-empty workspace
  if (ss.prevWsIndex !== null && ss.prevWsIndex !== ss.activeWsIndex) {
    switchToWorkspace(ss.prevWsIndex);
    return true;
  }
  const fsTargets = getFullScreenTargetsForScreen(scr);
  if (fsTargets.length > 0) {
    return focusFullScreenTarget(fsTargets[0], scr);
  }
  for (let i = 0; i < ss.workspaces.length; i++) {
    if (i !== ss.activeWsIndex && isWorkspaceNonEmpty(ss.workspaces[i])) {
      switchToWorkspace(i);
      return true;
    }
  }

  notifyToast('No previous workspace or full-screen app', 1.4);
  return false;
}

export function formatWorkspaceDisplayName(num: number, rawName?: string): string {
  const trimmed = (rawName || '').trim();
  if (!trimmed) return `WS ${num}`;
  if (num <= CONFIG.NUM_WORKSPACES) {
    const stripped = trimmed.replace(new RegExp(`^WS\\s*${num}\\s*[:\\-]?\\s*`, 'i'), '').trim();
    return stripped ? `WS ${num}: ${stripped}` : `WS ${num}`;
  }
  return trimmed;
}

export function createDynamicWorkspace(customName?: string): WorkspaceState | null {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return null;

  const newIdx = ss.workspaces.length;
  const num = newIdx + 1;
  const root = createDefaultWorkspaceTree();
  const leaves = getLeafFrames(root);
  const ws: WorkspaceState = {
    index: newIdx,
    name: formatWorkspaceDisplayName(num, customName),
    root,
    activeFrameId: leaves[0].id,
    floating: false,
  };
  ss.workspaces.push(ws);
  if (STATE.rulesAutoApply && STATE.workspaceRules.length > 0) {
    applyWorkspaceRulesForWorkspace(scr, ws);
  }
  switchToWorkspace(newIdx);
  notifyToast(`Created workspace ${num}: ${ws.name}`, 1.3);
  return ws;
}

export function removeDynamicWorkspace(targetIndex: number): boolean {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return false;

  if (targetIndex < CONFIG.NUM_WORKSPACES) {
    notifyToast(`Cannot remove base workspaces 1-${CONFIG.NUM_WORKSPACES}`, 1.5);
    return false;
  }
  if (targetIndex < 0 || targetIndex >= ss.workspaces.length) {
    notifyToast('Workspace not found', 1.3);
    return false;
  }

  const removedWs = ss.workspaces[targetIndex];
  const removedName = removedWs.name;

  // Rescue any windows on the removed workspace into WS 1's active/first frame
  const fallbackWs = ss.workspaces[0];
  const fallbackFrame =
    findFrameById(fallbackWs.root, fallbackWs.activeFrameId) || getLeafFrames(fallbackWs.root)[0];
  const rescuedHashes = getLeafFrames(removedWs.root).reduce<number[]>((acc, f) => acc.concat(f.tabs), []);
  if (fallbackFrame && rescuedHashes.length > 0) {
    for (const h of rescuedHashes) {
      if (!fallbackFrame.tabs.includes(h)) fallbackFrame.tabs.push(h);
      if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
    }
    normalizeFrameTabsAndScroll(fallbackFrame);
  }
  const removedFfs = getContainerFloatingFrames(removedWs);
  if (removedFfs.length > 0) {
    const dstFfs = ensureContainerFloatingFrames(fallbackWs);
    for (const ff of removedFfs) {
      dstFfs.push(ff);
      for (const h of ff.tabs) {
        if (STATE.windows[h]?.lastPlacement) {
          STATE.windows[h].lastPlacement!.wsIndex = fallbackWs.index;
        }
      }
    }
  }

  // Remove the workspace and re-index subsequent dynamic workspaces
  ss.workspaces.splice(targetIndex, 1);
  for (let i = targetIndex; i < ss.workspaces.length; i++) {
    const oldNum = ss.workspaces[i].index + 1;
    const newNum = i + 1;
    ss.workspaces[i].index = i;
    if (ss.workspaces[i].name === `WS ${oldNum}`) {
      ss.workspaces[i].name = `WS ${newNum}`;
    }
  }

  // Update physical monitor active/prev workspace indices
  if (ss.activeWsIndex === targetIndex) {
    ss.activeWsIndex = Math.max(0, targetIndex - 1);
  } else if (ss.activeWsIndex > targetIndex) {
    ss.activeWsIndex -= 1;
  }
  if (ss.prevWsIndex === targetIndex) {
    ss.prevWsIndex = null;
  } else if (ss.prevWsIndex !== null && ss.prevWsIndex > targetIndex) {
    ss.prevWsIndex -= 1;
  }

  // Update Virtual Monitors referencing the removed or shifted workspace indices
  for (const vm of ss.virtualMonitors) {
    if (vm.wsIndex === targetIndex) {
      // Pick first unshown workspace, or hide VM if none available
      const used = new Set<number>([ss.activeWsIndex]);
      for (const other of ss.virtualMonitors) {
        if (other.id !== vm.id && other.visible) used.add(other.wsIndex);
      }
      let freeIdx = -1;
      for (let i = 0; i < ss.workspaces.length; i++) {
        if (!used.has(i)) {
          freeIdx = i;
          break;
        }
      }
      if (freeIdx >= 0) {
        vm.wsIndex = freeIdx;
      } else {
        vm.wsIndex = 0;
        vm.visible = false;
        if (ss.activeVirtualMonitorId === vm.id) ss.activeVirtualMonitorId = null;
      }
    } else if (vm.wsIndex > targetIndex) {
      vm.wsIndex -= 1;
    }
    if (vm.boundWsIndex !== undefined && vm.boundWsIndex !== null) {
      if (vm.boundWsIndex === targetIndex) {
        vm.boundWsIndex = null;
      } else if (vm.boundWsIndex > targetIndex) {
        vm.boundWsIndex -= 1;
      }
    }
  }

  // Update lastPlacement.wsIndex for tracked windows on this screen
  for (const hStr of Object.keys(STATE.windows)) {
    const meta = STATE.windows[Number(hStr)];
    if (meta?.lastPlacement && meta.lastPlacement.screenId === ss.screenId && !meta.lastPlacement.isScratchpad) {
      if (meta.lastPlacement.wsIndex === targetIndex) {
        meta.lastPlacement.wsIndex = 0;
      } else if (meta.lastPlacement.wsIndex > targetIndex) {
        meta.lastPlacement.wsIndex -= 1;
      }
    }
  }

  applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: true });
  notifyToast(
    rescuedHashes.length > 0
      ? `Removed "${removedName}" (moved ${rescuedHashes.length} win → ${fallbackWs.name})`
      : `Removed workspace "${removedName}"`,
    1.5
  );
  return true;
}

export function focusScreen(targetScreen: Screen | undefined): void {
  if (!targetScreen) return;
  const ctx = getActiveTreeContext(targetScreen);
  const frame = findFrameById(ctx.root, ctx.activeFrameId);
  if (frame && frame.tabs.length > 0) {
    normalizeFrameTabsAndScroll(frame);
    const meta = STATE.windows[frame.tabs[frame.activeTab]];
    if (meta && meta.win) {
      setEventGuard(200);
      meta.win.focus();
      meta.win.raise();
      renderPersistentHUD(targetScreen);
      return;
    }
  }
  renderPersistentHUD(targetScreen);
}
