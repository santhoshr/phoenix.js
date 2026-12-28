import { CONFIG, STORAGE_RESTORE_LEDGER_KEY } from './config';
import { dlog, fmtRect } from './debug';
import { isNonMac } from './platform';
import { STATE, currentScreen } from './state';
import type {
  WindowRestoreLedgerEntry,
  WindowRestoreLedgerPayload,
} from './types/wm';

let inheritedEntriesLoaded = false;
let inheritedEntries: WindowRestoreLedgerEntry[] = [];
const claimedInheritedIndices = new Set<number>();
let persistLedgerTimer: number | null = null;

function roundRect(r: Rectangle): Rectangle {
  return {
    x: Math.round(r.x),
    y: Math.round(r.y),
    width: Math.max(1, Math.round(r.width)),
    height: Math.max(1, Math.round(r.height)),
  };
}

export function isValidFiniteRect(r: Rectangle | null | undefined): r is Rectangle {
  return Boolean(
    r &&
      Number.isFinite(r.x) &&
      Number.isFinite(r.y) &&
      Number.isFinite(r.width) &&
      Number.isFinite(r.height) &&
      r.width >= 60 &&
      r.height >= 24
  );
}

/**
 * Returns true if `r` looks like an off-screen/corner-parked or WM-shaded window frame
 * rather than a genuine user window geometry.
 */
export function isParkedOrShadedRect(r: Rectangle, screens?: Screen[]): boolean {
  if (!isValidFiniteRect(r)) return true;
  if (r.x <= -10000 || r.y <= -10000) return true;
  if (r.height <= CONFIG.SHADE_HEIGHT + 8) return true;

  const allScreens = screens && screens.length > 0 ? screens : safeAllScreens();
  if (allScreens.length === 0) return false;

  let overlapsAnyScreen = false;
  for (const scr of allScreens) {
    let sf: Rectangle | null = null;
    let svf: Rectangle | null = null;
    try {
      sf = scr.flippedFrame();
      svf = scr.flippedVisibleFrame();
    } catch (e) {
      continue;
    }
    if (!sf || !svf) continue;

    // Detect macOS 2px bottom-right corner parking sliver
    if (!isNonMac()) {
      if (r.x >= svf.x + svf.width - 16 && r.y >= svf.y + svf.height - 16) {
        return true;
      }
    }

    const ix1 = Math.max(r.x, sf.x);
    const iy1 = Math.max(r.y, sf.y);
    const ix2 = Math.min(r.x + r.width, sf.x + sf.width);
    const iy2 = Math.min(r.y + r.height, sf.y + sf.height);
    if (ix2 - ix1 >= 24 && iy2 - iy1 >= 24) {
      overlapsAnyScreen = true;
    }
  }

  return !overlapsAnyScreen;
}

function safeAllScreens(): Screen[] {
  try {
    return Screen.all() || [];
  } catch (e) {
    return [];
  }
}

export function buildFallbackCenteredRect(
  existingRect: Rectangle | null | undefined,
  preferredScreen?: Screen | null
): Rectangle {
  const scr = preferredScreen || currentScreen() || safeAllScreens()[0];
  let svf: Rectangle = { x: 0, y: 0, width: 1440, height: 900 };
  if (scr) {
    try {
      const f = scr.flippedVisibleFrame();
      if (f && f.width > 0 && f.height > 0) svf = f;
    } catch (e) {}
  }

  const keepW =
    existingRect && Number.isFinite(existingRect.width) && existingRect.width >= 160
      ? Math.min(Math.round(existingRect.width), Math.max(200, Math.round(svf.width)))
      : Math.max(200, Math.round(svf.width * 0.7));
  const keepH =
    existingRect &&
    Number.isFinite(existingRect.height) &&
    existingRect.height > CONFIG.SHADE_HEIGHT + 24
      ? Math.min(Math.round(existingRect.height), Math.max(150, Math.round(svf.height)))
      : Math.max(150, Math.round(svf.height * 0.72));

  return {
    x: Math.round(svf.x + Math.max(0, (svf.width - keepW) / 2)),
    y: Math.round(svf.y + Math.max(0, (svf.height - keepH) / 2)),
    width: keepW,
    height: keepH,
  };
}

/**
 * Ensures a restore target rect sits visibly on at least one currently connected screen
 * with a reachable top edge. If its original monitor is still connected, returns the
 * exact original pixel geometry untouched.
 */
export function clampRestoreRectToConnectedScreens(
  rect: Rectangle | null | undefined,
  preferredScreenId?: string | null,
  fallbackScreen?: Screen | null
): Rectangle {
  const allScreens = safeAllScreens();
  if (!isValidFiniteRect(rect)) {
    const pref =
      (preferredScreenId ? allScreens.find((s) => s.identifier() === preferredScreenId) : null) ||
      fallbackScreen ||
      null;
    return buildFallbackCenteredRect(rect, pref);
  }

  const rounded = roundRect(rect);
  if (allScreens.length === 0) return rounded;

  for (const scr of allScreens) {
    let svf: Rectangle | null = null;
    let sf: Rectangle | null = null;
    try {
      svf = scr.flippedVisibleFrame();
      sf = scr.flippedFrame();
    } catch (e) {
      continue;
    }
    if (!svf || !sf) continue;
    if (!isNonMac() && rounded.x >= svf.x + svf.width - 16 && rounded.y >= svf.y + svf.height - 16) {
      continue;
    }
    const ix1 = Math.max(rounded.x, sf.x);
    const iy1 = Math.max(rounded.y, sf.y);
    const ix2 = Math.min(rounded.x + rounded.width, sf.x + sf.width);
    const iy2 = Math.min(rounded.y + rounded.height, sf.y + sf.height);
    const topReachable = rounded.y >= sf.y - 12 && rounded.y <= svf.y + svf.height - 28;
    if (ix2 - ix1 >= 60 && iy2 - iy1 >= 32 && topReachable) {
      return rounded;
    }
  }

  // Original screen was disconnected or rect was off-screen: clamp onto target screen
  const targetScr =
    (preferredScreenId ? allScreens.find((s) => s.identifier() === preferredScreenId) : null) ||
    fallbackScreen ||
    currentScreen() ||
    allScreens[0];
  let svf: Rectangle = { x: 0, y: 0, width: 1440, height: 900 };
  if (targetScr) {
    try {
      const f = targetScr.flippedVisibleFrame();
      if (f && f.width > 0 && f.height > 0) svf = f;
    } catch (e) {}
  }

  const width = Math.min(Math.max(160, rounded.width), Math.max(160, Math.round(svf.width)));
  const height = Math.min(Math.max(120, rounded.height), Math.max(120, Math.round(svf.height)));
  const x = Math.max(
    Math.round(svf.x),
    Math.min(Math.round(svf.x + svf.width - width), rounded.x)
  );
  const y = Math.max(
    Math.round(svf.y),
    Math.min(Math.round(svf.y + svf.height - height), rounded.y)
  );
  return { x, y, width, height };
}

function ensureInheritedLedgerLoaded(): void {
  if (inheritedEntriesLoaded) return;
  inheritedEntriesLoaded = true;
  try {
    const saved = Storage.get<WindowRestoreLedgerPayload>(STORAGE_RESTORE_LEDGER_KEY);
    if (saved && saved.active === true && Array.isArray(saved.entries)) {
      inheritedEntries = saved.entries.filter((e) => e && isValidFiniteRect(e.rect));
    }
  } catch (e) {
    inheritedEntries = [];
  }
}

function findInheritedRestoreRect(
  hash: number,
  pid: number | null,
  appName: string,
  rawTitle: string,
  safeTitle: string
): Rectangle | null {
  ensureInheritedLedgerLoaded();
  if (inheritedEntries.length === 0) return null;

  // 1. Exact window hash match
  for (let i = 0; i < inheritedEntries.length; i++) {
    if (claimedInheritedIndices.has(i)) continue;
    const e = inheritedEntries[i];
    if (Number(e.hash) !== hash) continue;
    if (pid && e.pid && e.pid !== pid) continue;
    if (appName && e.appName && e.appName !== appName) continue;
    if (!isParkedOrShadedRect(e.rect)) {
      claimedInheritedIndices.add(i);
      return roundRect(e.rect);
    }
  }

  // 2. Same live PID + matching title (e.g. host restarted after crash and reassigned window hashes)
  if (pid && pid > 0) {
    for (let i = 0; i < inheritedEntries.length; i++) {
      if (claimedInheritedIndices.has(i)) continue;
      const e = inheritedEntries[i];
      if (e.pid !== pid) continue;
      const titleMatch =
        (rawTitle && e.rawTitle && e.rawTitle === rawTitle) ||
        (safeTitle && e.title && e.title === safeTitle);
      if (titleMatch && !isParkedOrShadedRect(e.rect)) {
        claimedInheritedIndices.add(i);
        return roundRect(e.rect);
      }
    }

    // 3. Single unclaimed entry for this PID
    let singleIdx = -1;
    let countForPid = 0;
    for (let i = 0; i < inheritedEntries.length; i++) {
      if (claimedInheritedIndices.has(i)) continue;
      const e = inheritedEntries[i];
      if (e.pid === pid && !isParkedOrShadedRect(e.rect)) {
        singleIdx = i;
        countForPid += 1;
      }
    }
    if (countForPid === 1 && singleIdx >= 0) {
      claimedInheritedIndices.add(singleIdx);
      return roundRect(inheritedEntries[singleIdx].rect);
    }
  }

  return null;
}

/**
 * Captures the pre-WM size & position of `win` when it is first registered.
 * If `.phoenix.js` hot-reloaded or restarted after an unclean exit (`active === true`),
 * reuses the saved pre-WM rect from `hlwm_window_restore_ledger_v1` instead of clobbering
 * it with the currently tiled/parked frame.
 */
export function captureInitialWindowRect(
  win: Window,
  hash: number,
  pid: number | null,
  appName: string,
  rawTitle: string,
  safeTitle: string
): Rectangle {
  const inherited = findInheritedRestoreRect(hash, pid, appName, rawTitle, safeTitle);
  if (inherited) {
    dlog('layout', () => `INITIAL-RECT(inherited) #${hash} ${appName} ${fmtRect(inherited)}`);
    return inherited;
  }

  let liveRect: Rectangle | null = null;
  let winScr: Screen | null = null;
  try {
    liveRect = win.frame();
  } catch (e) {}
  try {
    winScr = win.screen() || null;
  } catch (e) {}

  if (liveRect && !isParkedOrShadedRect(liveRect)) {
    const clean = roundRect(liveRect);
    dlog('layout', () => `INITIAL-RECT(live) #${hash} ${appName} ${fmtRect(clean)}`);
    return clean;
  }

  const fallback = buildFallbackCenteredRect(liveRect, winScr);
  dlog('layout', () => `INITIAL-RECT(fallback) #${hash} ${appName} ${fmtRect(fallback)}`);
  return fallback;
}

export function cancelPendingRestoreLedgerTimer(): void {
  if (persistLedgerTimer !== null) {
    try {
      Timer.off(persistLedgerTimer);
    } catch (e) {}
    persistLedgerTimer = null;
  }
}

export function persistWindowRestoreLedger(active = true): void {
  cancelPendingRestoreLedgerTimer();
  try {
    const now = Date.now();
    const entries: WindowRestoreLedgerEntry[] = [];
    const seenHashes = new Set<number>();

    for (const hStr of Object.keys(STATE.windows)) {
      const h = Number(hStr);
      const meta = STATE.windows[h];
      if (!meta || !isValidFiniteRect(meta.initialRect)) continue;
      seenHashes.add(h);
      let screenId: string | null = meta.lastPlacement?.screenId || null;
      if (!screenId && meta.win) {
        try {
          screenId = meta.win.screen()?.identifier() || null;
        } catch (e) {}
      }
      entries.push({
        hash: h,
        pid: meta.pid,
        appName: meta.appName || 'App',
        bundleId: meta.bundleId || null,
        title: meta.title || '',
        rawTitle: meta.rawTitle || '',
        screenId,
        rect: roundRect(meta.initialRect),
        updatedAt: now,
      });
    }

    // Preserve unclaimed inherited entries belonging to still-running processes (e.g. windows
    // minimized during a hot-reload that syncExistingWindows skipped until unminimized).
    if (inheritedEntries.length > 0) {
      const livePids = new Set<number>();
      try {
        for (const a of App.all() || []) {
          try {
            const p = a.processIdentifier();
            if (p > 0) livePids.add(p);
          } catch (e) {}
        }
      } catch (e) {}

      for (let i = 0; i < inheritedEntries.length; i++) {
        if (claimedInheritedIndices.has(i)) continue;
        const e = inheritedEntries[i];
        if (!e || seenHashes.has(Number(e.hash))) continue;
        if (e.pid && livePids.size > 0 && !livePids.has(e.pid)) continue;
        entries.push({ ...e, rect: roundRect(e.rect) });
      }
    }

    const payload: WindowRestoreLedgerPayload = {
      version: 1,
      active,
      updatedAt: now,
      entries,
    };
    Storage.set(STORAGE_RESTORE_LEDGER_KEY, payload);
  } catch (e) {}
}

export function schedulePersistWindowRestoreLedger(): void {
  if (STATE.wmPaused) return;
  if (persistLedgerTimer !== null) return;
  try {
    persistLedgerTimer = Timer.after(0.25, () => {
      persistLedgerTimer = null;
      if (!STATE.wmPaused) {
        persistWindowRestoreLedger(true);
      }
    });
  } catch (e) {
    persistLedgerTimer = null;
  }
}

export function getUnclaimedInheritedEntries(): WindowRestoreLedgerEntry[] {
  ensureInheritedLedgerLoaded();
  const out: WindowRestoreLedgerEntry[] = [];
  for (let i = 0; i < inheritedEntries.length; i++) {
    if (!claimedInheritedIndices.has(i)) {
      out.push(inheritedEntries[i]);
    }
  }
  return out;
}
