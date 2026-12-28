import { dlog } from './debug';
import { notifyToast, renderFrameTabBars, renderPersistentHUD } from './hud';
import {
  STATE,
  getContainerFloatingFrames,
  getFocusedVirtualMonitor,
  getVisibleWorkspaceIndices,
  nowMs,
} from './state';
import { getLeafFrames } from './tree';
import { findWindowLocation, getWindowShortName } from './windows';
import type { UrgentReason } from './types/wm';

let lastUrgentToastAt = 0;
let urgentAutoJumpHandler: ((winHash: number, reason: UrgentReason) => void) | null = null;

export function registerUrgentAutoJumpHandler(
  handler: (winHash: number, reason: UrgentReason) => void
): void {
  urgentAutoJumpHandler = handler;
}

/**
 * Returns true if `winHash` is currently visible and active in the user's view
 * (either OS-focused or the active tab of a currently visible container without being parked).
 */
export function isWindowCurrentlyFocusedInView(winHash: number): boolean {
  const h = Number(winHash);
  const meta = STATE.windows[h];
  if (!meta || !meta.win || STATE.parked.has(h)) return false;

  try {
    const fw = Window.focused();
    if (fw && Number(fw.hash()) === h) return true;
  } catch (e) {}

  const loc = findWindowLocation(h);
  if (!loc) return false;

  if (loc.type === 'floating') {
    const lp = meta.lastPlacement;
    if (!lp) return false;
    const ss = STATE.screens[lp.screenId];
    if (!ss) return false;
    if (lp.isScratchpad) return Boolean(ss.scratchpad.visible);
    return getVisibleWorkspaceIndices(ss).has(lp.wsIndex);
  }

  if (loc.type === 'scratchpad') {
    const sp = loc.screenState.scratchpad;
    if (!sp.visible || !sp.focused) return false;
    if (loc.frame.id !== sp.activeFrameId) return false;
    return loc.frame.tabs[loc.frame.activeTab] === h;
  }

  if (loc.type === 'floating_frame') {
    if (loc.frame.tabs[loc.frame.activeTab] !== h) return false;
    if (loc.isScratchpad) return Boolean(loc.screenState.scratchpad.visible);
    return loc.workspace ? getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index) : false;
  }

  // Workspace location
  const ss = loc.screenState;
  if (!getVisibleWorkspaceIndices(ss).has(loc.workspace.index)) {
    return false;
  }
  const algo = loc.frame.layout || 'vertical';
  if (algo === 'max' && loc.frame.tabs[loc.frame.activeTab] !== h) {
    return false;
  }
  const focusedVm = getFocusedVirtualMonitor(ss);
  const spFocused = Boolean(ss.scratchpad.visible && ss.scratchpad.focused);
  if (spFocused) return false;
  if (focusedVm) {
    return focusedVm.wsIndex === loc.workspace.index && loc.frame.id === loc.workspace.activeFrameId;
  }
  return loc.workspace.index === ss.activeWsIndex && loc.frame.id === loc.workspace.activeFrameId;
}

export function clearWindowUrgent(winHash: number | null | undefined, skipHudRefresh?: boolean): boolean {
  if (!winHash) return false;
  const h = Number(winHash);
  if (!STATE.urgent.delete(h)) return false;
  if (!skipHudRefresh) {
    renderPersistentHUD();
    renderFrameTabBars();
  }
  return true;
}

export function pruneStaleUrgentWindows(): void {
  for (const h of Array.from(STATE.urgent.keys())) {
    const meta = STATE.windows[h];
    const inMinimized = STATE.minimized.some((m) => m.hash === h);
    if (!meta || !meta.win || (!findWindowLocation(h) && !inMinimized)) {
      STATE.urgent.delete(h);
    }
  }
}

/**
 * Flags a hidden/unfocused window as demanding attention (`activate`, `spawn`, or `title`),
 * updates the live HUD / workspace tags, and shows a brief non-stealing toast.
 */
export function markWindowUrgent(
  winHash: number | null | undefined,
  reason: UrgentReason,
  options?: { silent?: boolean }
): boolean {
  if (!winHash || STATE.wmPaused) return false;
  const h = Number(winHash);
  const meta = STATE.windows[h];
  if (!meta || !meta.win) return false;
  if (isWindowCurrentlyFocusedInView(h)) return false;

  if (STATE.demandAutoJump.has(reason) && urgentAutoJumpHandler) {
    STATE.urgent.delete(h);
    urgentAutoJumpHandler(h, reason);
    return true;
  }

  const isNew = !STATE.urgent.has(h);
  const t = nowMs();
  STATE.urgent.set(h, { hash: h, reason, at: t });
  dlog('focus', () => `URGENT #${h} reason=${reason} ${meta.appName || '?'}:${meta.title || '?'}`);

  const loc = findWindowLocation(h);
  const scr =
    (loc && loc.type !== 'floating'
      ? Screen.all().find((s) => s.identifier() === loc.screenState.screenId)
      : null) || undefined;

  renderPersistentHUD(scr);
  renderFrameTabBars(scr);

  if (isNew && reason !== 'activate' && !options?.silent && t - lastUrgentToastAt > 400) {
    lastUrgentToastAt = t;
    const locLabel =
      loc && loc.type === 'workspace'
        ? loc.workspace.name
        : loc && loc.type === 'scratchpad'
        ? 'Scratchpad'
        : 'Float';
    const keyHint = STATE.fakeNotionWM ? 'META+O' : 'META+I';
    const reasonTag = reason === 'spawn' ? 'Spawn' : 'Title';
    notifyToast(`! [${reasonTag}] ${getWindowShortName(h).slice(0, 22)} (${locLabel}) · ${keyHint}`, 1.3);
  }
  return isNew;
}

function collectLocatedWindowHashes(): Set<number> {
  const located = new Set<number>(STATE.floating);
  for (const sid of Object.keys(STATE.screens)) {
    const ss = STATE.screens[sid];
    for (const f of getLeafFrames(ss.scratchpad.root)) {
      for (const h of f.tabs) located.add(h);
    }
    for (const ff of getContainerFloatingFrames(ss.scratchpad)) {
      for (const h of ff.tabs) located.add(h);
    }
    for (const ws of ss.workspaces) {
      for (const f of getLeafFrames(ws.root)) {
        for (const h of f.tabs) located.add(h);
      }
      for (const ff of getContainerFloatingFrames(ws)) {
        for (const h of ff.tabs) located.add(h);
      }
    }
  }
  return located;
}

/**
 * Background poll (~2s) checking hidden/unfocused tracked windows for title changes
 * (e.g. unread badges `(1) Slack`, terminal bell markers, browser tab notifications).
 */
export function pollHiddenWindowTitles(): void {
  if (STATE.wmPaused || STATE.isApplyingLayout || STATE.helpOpen || STATE.promptModal) return;
  const now = nowMs();
  const locatedHashes = collectLocatedWindowHashes();

  for (const key of Object.keys(STATE.windows)) {
    const h = Number(key);
    const meta = STATE.windows[h];
    if (!meta || !meta.win) continue;
    if (!locatedHashes.has(h)) continue;

    let rawTitle = '';
    try {
      rawTitle = (meta.win.title() || '').trim();
    } catch (e) {
      continue;
    }
    // During screen lock / display sleep / transient AX errors, win.title() returns ''
    // and safeWindowTitle() falls back to app.name(). Ignore empty raw titles so lock/wake
    // never flips every workspace's title to appName and back (marking all workspaces urgent).
    if (!rawTitle) continue;
    const curTitle = rawTitle;
    if (curTitle === 'Window') continue;

    meta.titleRefreshedAt = now;
    const prev = meta.lastObservedTitle;
    if (prev === undefined) {
      meta.lastObservedTitle = curTitle;
      continue;
    }

    if (curTitle === prev) continue;

    meta.lastObservedTitle = curTitle;
    meta.title = curTitle;
    meta.rawTitle = rawTitle;

    // Ignore initial title settling right after window creation or currently-focused windows
    if (meta.registeredAt && now - meta.registeredAt < 2500) continue;
    if (isWindowCurrentlyFocusedInView(h)) continue;

    markWindowUrgent(h, 'title');
  }
}

/**
 * Returns true if any window belonging to `wsIndex` on `screenState` is currently urgent.
 */
export function isWorkspaceUrgent(screenId: string, wsIndex: number): boolean {
  for (const h of STATE.urgent.keys()) {
    const loc = findWindowLocation(h);
    if (loc && loc.type === 'workspace' && loc.screenState.screenId === screenId && loc.workspace.index === wsIndex) {
      return true;
    }
    if (loc && loc.type === 'floating') {
      const lp = STATE.windows[h]?.lastPlacement;
      if (lp && !lp.isScratchpad && lp.screenId === screenId && lp.wsIndex === wsIndex) {
        return true;
      }
    }
  }
  return false;
}
