import { CONFIG } from './config';
import { dlog, fmtRect, fmtWin } from './debug';
import { routeWindowToActiveSplit } from './events';
import { isNonMac } from './platform';
import { captureInitialWindowRect, schedulePersistWindowRestoreLedger } from './restoreLedger';
import {
  STATE,
  createFloatingFrameNode,
  ensureContainerFloatingFrames,
  getContainerFloatingFrames,
  getVisibleWorkspaceIndices,
  recordWindowFocus,
} from './state';
import { findFrameById, getLeafFrames, normalizeFrameTabsAndScroll, rectAlmostEqual } from './tree';
import type { FrameNode, LayoutNode, WindowLocation } from './types/wm';

export const IGNORED_BUNDLE_IDS = new Set<string>([
  'org.khirviko.Phoenix',
  'com.apple.notificationcenterui',
  'com.apple.controlcenter',
  'com.apple.Spotlight',
  'com.apple.systemuiserver',
  'com.apple.WindowManager',
  'com.apple.dock',
  'com.apple.loginwindow',
  'com.apple.UserNotificationCenter',
  'com.apple.accessibility.universalAccessAuthWarn',
  'com.apple.SecurityAgent',
]);

const IGNORED_APP_NAMES = new Set<string>([
  'phoenix-hlwm-bg',
  'universalaccessauthwarn',
]);

export function isManageableWindow(win: Window | null | undefined, allowUntitled?: boolean): boolean {
  if (!win) return false;
  try {
    const h = Number(win.hash());
    if (!h || h === 0) return false;
    if (!win.isNormal() || win.isFullScreen() || win.isMinimized()) return false;
    const app = win.app();
    if (!app || app.isHidden() || app.isTerminated()) return false;
    const bid = app.bundleIdentifier();
    if (bid && IGNORED_BUNDLE_IDS.has(bid)) return false;
    const appName = app.name();
    if (appName && IGNORED_APP_NAMES.has(appName.trim().toLowerCase())) return false;
    const sz = win.size();
    if (!sz || sz.width < 100 || sz.height < 60) return false;
    // Filter out phantom/backdrop untitled AXStandardWindow elements (e.g. Finder desktop / helper layers)
    if (!allowUntitled) {
      const t = win.title();
      if (!t || t.trim().length === 0) {
        const mw = app.mainWindow();
        if (!mw || !win.isEqual(mw)) return false;
      }
    }
    return true;
  } catch (e) {
    return false;
  }
}

export function safeWindowTitle(win: Window): string {
  try {
    const t = win.title();
    if (t && t.trim().length > 0) return t.trim();
    const app = win.app();
    return app ? app.name() : 'Window';
  } catch (e) {
    return 'Window';
  }
}

/**
 * Finds if `win` is already registered in STATE.windows (by hash or AXUIElement.isEqual)
 * so the same window is never registered twice, while distinct windows from the same app
 * with the same initial title & frame (e.g. Safari "Start Page" / Firefox new windows)
 * are never collapsed into one entry.
 */
export function findExistingRegisteredHash(win: Window | null | undefined): number | null {
  if (!win) return null;
  try {
    const rawHash = Number(win.hash());
    if (rawHash && STATE.windows[rawHash]) {
      return rawHash;
    }

    for (const hStr of Object.keys(STATE.windows)) {
      const h = Number(hStr);
      const meta = STATE.windows[h];
      if (!meta || !meta.win) continue;
      try {
        if (win.isEqual(meta.win)) {
          return h;
        }
      } catch (e) {}
    }
  } catch (e) {}
  return null;
}

const NON_NATIVE_TAB_BUNDLE_PREFIXES = [
  'org.mozilla.',
  'app.zen-browser.',
  'com.google.chrome',
  'org.chromium.',
  'com.brave.',
  'com.microsoft.edgemac',
  'company.thebrowser.',
  'com.vivaldi.',
  'com.operasoftware.',
  'com.microsoft.vscode',
  'com.todesktop.',
  'com.tinyspeck.slackmacgap',
  'com.hnc.discord',
  'md.obsidian',
  'com.electron.',
];

/**
 * Returns false for browsers and Electron apps that draw their own tabs and never use
 * macOS NSWindowTabGroup (their Cmd+N windows often open at the exact same rect as an
 * existing window, which must NOT be mistaken for a native macOS tab).
 */
export function appUsesNativeMacOSTabs(app: App | null | undefined): boolean {
  if (isNonMac() || !app) return false;
  try {
    const bid = (app.bundleIdentifier() || '').toLowerCase();
    if (bid && NON_NATIVE_TAB_BUNDLE_PREFIXES.some((p) => bid.startsWith(p))) {
      return false;
    }
    const name = (app.name() || '').toLowerCase();
    if (
      name.includes('firefox') ||
      name.includes('chrome') ||
      name.includes('chromium') ||
      name.includes('brave') ||
      name.includes('vivaldi') ||
      name.includes('electron') ||
      name.includes('cursor')
    ) {
      return false;
    }
  } catch (e) {}
  return true;
}

/**
 * Detects if `win` is a native macOS tab (NSWindowTabGroup sibling, e.g. Cmd+T in Ghostty/Finder)
 * belonging to an already-tracked window: same PID, non-parked, and exact same frame
 * (within 6px on x, y, width, height). Real Cmd+N windows open at default/cascaded geometry,
 * whereas native macOS tabs share the exact NSWindowTabGroup frame pixel-for-pixel.
 */
/**
 * Raw hashes of windows proven to be distinct OS windows by adopt verification
 * (two visible windows sharing one entry). Exempt for life: without this the
 * split re-route re-adopts instantly (rects unchanged) and no tile is created.
 */
const adoptExemptHashes = new Set<number>();

export function clearAdoptExemption(hash: number | null | undefined): void {
  if (!hash) return;
  adoptExemptHashes.delete(Number(hash));
}

export function findNativeTabGroupOwnerHash(win: Window | null | undefined): number | null {
  if (!win) return null;
  try {
    const rawHash = Number(win.hash());
    if (rawHash && adoptExemptHashes.has(rawHash)) return null;
  } catch (e) {}
  try {
    const app = win.app();
    if (!appUsesNativeMacOSTabs(app)) return null;
    const pid = app ? app.processIdentifier() : null;
    const newRect = win.frame();
    if (!pid || !newRect || newRect.width < 80 || newRect.height < 40) return null;

    let visibleAppWins: Window[] | null = null;
    try {
      visibleAppWins = app.windows({ visible: true }) || null;
    } catch (e) {}

    for (const hStr of Object.keys(STATE.windows)) {
      const h = Number(hStr);
      if (STATE.parked.has(h) || STATE.fullScreenWinHashes.has(h)) continue;
      const meta = STATE.windows[h];
      if (!meta || !meta.win || meta.pid !== pid) continue;
      // Only already-located entries can own a tab group; an unlocated entry
      // (e.g. pre-registered before routing) must never match itself or steal adoption.
      if (!findWindowLocation(h)) continue;
      try {
        if (win.isEqual(meta.win)) return h;
        const oldLive = meta.win.frame();
        const oldApplied = meta.lastAppliedRect;
        const sameLive = Boolean(oldLive && rectAlmostEqual(oldLive, newRect, 6));
        const sameApplied = Boolean(oldApplied && rectAlmostEqual(oldApplied, newRect, 6));
        if (sameLive || sameApplied) {
          return h;
        }
        // Also catch tab-group switches where the old tab handle disappeared from visibleAppWins
        // (including newly created Safari/Ghostty tabs whose initial AX origin is 0,0 while
        // width/height already match the tab group pixel-for-pixel).
        const oldHiddenFromVisible =
          visibleAppWins &&
          !visibleAppWins.some((vw) => {
            try {
              return vw.isEqual(meta.win);
            } catch (e) {
              return false;
            }
          });
        if (oldHiddenFromVisible) {
          const sameSize = (ref: Rectangle | null | undefined): boolean =>
            Boolean(
              ref &&
                Math.abs(ref.width - newRect.width) <= 14 &&
                Math.abs(ref.height - newRect.height) <= 14
            );
          if (
            (oldLive && rectAlmostEqual(oldLive, newRect, 14)) ||
            (oldApplied && rectAlmostEqual(oldApplied, newRect, 14)) ||
            (newRect.x === 0 && newRect.y === 0 && (sameSize(oldLive) || sameSize(oldApplied)))
          ) {
            return h;
          }
        }
      } catch (e) {}
    }
  } catch (e) {}
  return null;
}

/**
 * Updates an existing tracked NSWindowTabGroup entry in-place to point to its newly active native tab.
 */
export function adoptNativeTabIntoExistingEntry(existingHash: number, win: Window): boolean {
  const meta = STATE.windows[existingHash];
  if (!meta || !win) return false;
  try {
    const oldWin = meta.win;
    dlog('focus', () => {
      let oldRect = '<no-rect>';
      try {
        const f = meta.win.frame();
        if (f) oldRect = fmtRect(f);
      } catch (e) {}
      return `HANDLE-SWAP #${existingHash} "${meta.title || '?'}" ${oldRect} → ${fmtWin(win)}`;
    });
    meta.win = win;
    meta.rawTitle = (win.title() || '').trim();
    meta.title = safeWindowTitle(win);
    // Rect proximity alone cannot prove a shared NSWindowTabGroup: any app that
    // restores its last window size (Ghostty, browsers) opens distinct windows
    // near-identical to the tiled one. Verify after AX settles and split proven
    // misfires back into two entries instead of orphaning one window forever.
    armAdoptVerify(existingHash, oldWin, win);
    return true;
  } catch (e) {
    return false;
  }
}

type AdoptVerifyRecord = { oldWin: Window; newWin: Window; seq: number };
const pendingAdoptVerify = new Map<number, AdoptVerifyRecord>();
let adoptVerifySeq = 0;

function armAdoptVerify(existingHash: number, oldWin: Window, newWin: Window): void {
  if (!oldWin || !newWin) return;
  adoptVerifySeq += 1;
  const mySeq = adoptVerifySeq;
  pendingAdoptVerify.set(existingHash, { oldWin, newWin, seq: mySeq });
  try {
    Timer.after(0.5, () => verifyAdoptedTabEntry(existingHash, mySeq));
  } catch (e) {}
}

function winTestsVisible(win: Window | null | undefined): boolean {
  if (!win) return false;
  try {
    if (!win.isVisible()) return false;
  } catch (e) {
    return false;
  }
  try {
    const f = win.frame();
    if (!f || f.width < 20 || f.height < 20) return false;
  } catch (e) {
    return false;
  }
  return true;
}

function areBothWindowsOnScreen(a: Window, b: Window): boolean {
  // PHWindow.isVisible() only checks !app.isHidden && isNormal && !isMinimized, which
  // returns true for inactive NSWindowTabGroup background tabs too. Window.recent()
  // queries CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly), so a background
  // native tab is absent (or deduplicated by CGWindowID) while two distinct visible windows
  // both appear as separate entries.
  let onScreen: Window[] = [];
  try {
    onScreen = Window.recent() || [];
  } catch (e) {
    return false;
  }
  if (onScreen.length === 0) return false;
  let aOnScreen = false;
  let bOnScreen = false;
  for (const w of onScreen) {
    try {
      if (!aOnScreen && w.isEqual(a)) aOnScreen = true;
      else if (!bOnScreen && w.isEqual(b)) bOnScreen = true;
      if (aOnScreen && bOnScreen) return true;
    } catch (e) {}
  }
  return false;
}

/**
 * Splits a proven adoption misfire: when the adopted handle AND the replaced
 * handle are two distinct, both-on-screen windows (verified via Window.recent()
 * / kCGWindowListOptionOnScreenOnly so background native tabs are never split),
 * restores the entry to the old window and routes the new one to its own tile.
 * Every re-adoption re-arms, so a pair hidden at verify time (other Space) heals
 * on the next refocus.
 */
function verifyAdoptedTabEntry(existingHash: number, mySeq: number): void {
  const rec = pendingAdoptVerify.get(existingHash);
  if (!rec || rec.seq !== mySeq) return;
  pendingAdoptVerify.delete(existingHash);
  if (STATE.wmPaused) return;
  const meta = STATE.windows[existingHash];
  if (!meta || !meta.win) return;
  const liveNew = meta.win;
  let stillOurs = false;
  try {
    stillOurs = liveNew.isEqual(rec.newWin);
  } catch (e) {}
  if (!stillOurs) return;
  let distinct = false;
  try {
    distinct = !liveNew.isEqual(rec.oldWin);
  } catch (e) {
    return;
  }
  if (!distinct) return;
  if (!winTestsVisible(rec.oldWin) || !winTestsVisible(liveNew)) return;
  if (!areBothWindowsOnScreen(rec.oldWin, liveNew)) return;
  dlog('focus', () => `ADOPT-SPLIT #${existingHash}: two visible windows, restoring old + tiling ${fmtWin(liveNew)}`);
  try {
    const rawHash = Number(liveNew.hash());
    if (rawHash) adoptExemptHashes.add(rawHash);
  } catch (e) {}
  meta.win = rec.oldWin;
  try {
    meta.rawTitle = (rec.oldWin.title() || '').trim();
    meta.title = safeWindowTitle(rec.oldWin);
  } catch (e) {}
  try {
    routeWindowToActiveSplit(liveNew, { allowUntitled: true, allowMoveExisting: false, src: 'split' });
  } catch (e) {}
}

/**
 * Point-in-time audit: diffs OS-visible windows against the model to name
 * orphaned windows (manageable + visible + no location) that event logs can
 * never show because they never trigger routing. Used by `debug audit`.
 */
export function auditManagedWindows(): { lines: string[]; osCount: number; managedCount: number; orphanCount: number } {
  const lines: string[] = [];
  const perApp = new Map<string, { os: number; managed: number; orphan: number }>();
  let osCount = 0;
  let managedCount = 0;
  let orphanCount = 0;
  let focusedHash = 0;
  try {
    const fw = Window.focused();
    if (fw) focusedHash = Number(fw.hash()) || 0;
  } catch (e) {}
  const bump = (app: string, field: 'os' | 'managed' | 'orphan'): void => {
    const cur = perApp.get(app) || { os: 0, managed: 0, orphan: 0 };
    cur[field] += 1;
    perApp.set(app, cur);
  };
  try {
    const apps = App.all() || [];
    for (const app of apps) {
      let wins: Window[] = [];
      try {
        wins = app.windows() || [];
      } catch (e) {
        continue;
      }
      if (wins.length === 0) continue;
      let appName = '?';
      try {
        appName = app.name() || '?';
      } catch (e) {}
      for (const w of wins) {
        let rawHash = 0;
        try {
          rawHash = Number(w.hash()) || 0;
        } catch (e) {}
        const reg = findExistingRegisteredHash(w);
        const loc = reg !== null ? findWindowLocation(reg) : null;
        const manageable = isManageableWindow(w, true);
        const parked = reg !== null && STATE.parked.has(reg);
        const focusMark = rawHash !== 0 && rawHash === focusedHash ? '[FOCUSED] ' : '';
        osCount += 1;
        bump(appName, 'os');
        let status: string;
        if (loc) {
          managedCount += 1;
          bump(appName, 'managed');
          status = describeWindowLocation(loc) + (parked ? ' PARKED' : '');
        } else if (manageable) {
          orphanCount += 1;
          bump(appName, 'orphan');
          status = `ORPHAN (registered=${reg === null ? 'no' : '#' + reg})`;
        } else {
          status = 'unmanaged';
        }
        if (lines.length < 150) {
          lines.push(`${focusMark}${fmtWin(w)} → ${status}`);
        }
      }
    }
  } catch (e) {}
  if (lines.length >= 150) lines.push('(... truncated ...)');
  const summary: string[] = [];
  for (const [app, c] of perApp) {
    if (c.orphan > 0 || c.managed > 0) summary.push(`${app}: os=${c.os} managed=${c.managed} orphans=${c.orphan}`);
  }
  // Model-side: tabs pointing at dead handles (phantom tabs holding frame
  // space after a dropped close). OS-side walk above can never see these.
  const staleLines: string[] = [];
  const seenTabs = new Set<number>();
  const checkTab = (h: number, where: string): void => {
    if (seenTabs.has(h)) return;
    seenTabs.add(h);
    const meta = STATE.windows[h];
    if (!meta || !meta.win) {
      staleLines.push(`#${h} ${where} → STALE (no handle)`);
      return;
    }
    try {
      if (!meta.win.frame()) staleLines.push(`#${h} ${where} → STALE (no rect)`);
    } catch (e) {
      staleLines.push(`#${h} ${where} → STALE (dead handle)`);
    }
  };
  try {
    for (const sid of Object.keys(STATE.screens)) {
      const ss = STATE.screens[sid];
      for (const ws of ss.workspaces) {
        for (const f of getLeafFrames(ws.root)) f.tabs.forEach((h, i) => checkTab(h, `ws${ws.index}/${f.id}/tab${i}`));
        for (const ff of getContainerFloatingFrames(ws)) {
          ff.tabs.forEach((h, i) => checkTab(h, `ws${ws.index}/FF/${ff.id}/tab${i}`));
        }
      }
      const sp = ss.scratchpad;
      for (const f of getLeafFrames(sp.root)) f.tabs.forEach((h, i) => checkTab(h, `sp/${f.id}/tab${i}`));
      for (const ff of getContainerFloatingFrames(sp)) {
        ff.tabs.forEach((h, i) => checkTab(h, `sp/FF/${ff.id}/tab${i}`));
      }
    }
    for (const h of STATE.floating) checkTab(h, 'float');
  } catch (e) {}
  const modelSection =
    staleLines.length > 0 ? staleLines.slice(0, 30) : [`model tabs: ${seenTabs.size} checked, all handles live`];
  return { lines: [...summary, ...modelSection, ...lines], osCount, managedCount, orphanCount };
}

function describeWindowLocation(loc: WindowLocation): string {
  try {
    if (loc.type === 'floating') return 'float';
    if (loc.type === 'scratchpad') return `sp/${loc.frame.id}/tab${loc.tabIndex}`;
    if (loc.type === 'floating_frame') {
      const owner = loc.isScratchpad ? 'sp' : `ws${loc.workspace ? loc.workspace.index : '?'}`;
      return `${owner}/FF/${loc.frame.id}/tab${loc.tabIndex}`;
    }
    return `ws${loc.workspace ? loc.workspace.index : '?'}/${loc.frame.id}/tab${loc.tabIndex}`;
  } catch (e) {
    return loc.type;
  }
}

export function registerWindow(win: Window | null | undefined): number | null {
  if (!win) return null;
  try {
    const existingHash = findExistingRegisteredHash(win);
    const h = existingHash || Number(win.hash());
    if (!h || h === 0) return null;
    const app = win.app();
    const bid = app ? app.bundleIdentifier() : null;
    if (bid && IGNORED_BUNDLE_IDS.has(bid)) return null;
    const appName = app ? app.name() : '';
    if (appName && appName.trim().toLowerCase() === 'phoenix-hlwm-bg') return null;
    const rawTitle = (win.title() || '').trim();
    if (!STATE.windows[h]) {
      const safeT = safeWindowTitle(win);
      const pid = app ? app.processIdentifier() : null;
      const resolvedAppName = app ? app.name() : 'App';
      const initialRect = captureInitialWindowRect(win, h, pid, resolvedAppName, rawTitle, safeT);
      const now = Date.now();
      STATE.windows[h] = {
        win,
        hash: h,
        pid,
        rawTitle,
        title: safeT,
        lastObservedTitle: safeT,
        titleRefreshedAt: now,
        registeredAt: now,
        appName: resolvedAppName,
        bundleId: app ? app.bundleIdentifier() || null : null,
        floatRect: null,
        initialRect,
        lastAppliedRect: null,
        lastPlacement: null,
      };
      schedulePersistWindowRestoreLedger();
    } else {
      const safeT = safeWindowTitle(win);
      const prevRawTitle = STATE.windows[h].rawTitle;
      STATE.windows[h].win = win;
      STATE.windows[h].rawTitle = rawTitle;
      STATE.windows[h].title = safeT;
      STATE.windows[h].titleRefreshedAt = Date.now();
      if (STATE.windows[h].lastObservedTitle === undefined) {
        STATE.windows[h].lastObservedTitle = safeT;
      }
      if (!STATE.windows[h].initialRect) {
        STATE.windows[h].initialRect = captureInitialWindowRect(
          win,
          h,
          app ? app.processIdentifier() : STATE.windows[h].pid,
          app ? app.name() : STATE.windows[h].appName,
          rawTitle,
          safeT
        );
      }
      if (app) {
        STATE.windows[h].appName = app.name();
        STATE.windows[h].bundleId = app.bundleIdentifier() || STATE.windows[h].bundleId;
        STATE.windows[h].pid = app.processIdentifier();
      }
      if (!prevRawTitle && rawTitle) {
        schedulePersistWindowRestoreLedger();
      }
    }
    return h;
  } catch (e) {
    return null;
  }
}

const WINDOW_TITLE_CACHE_TTL_MS = 150;

export function getWindowShortName(winHash: number): string {
  const meta = STATE.windows[winHash];
  if (!meta) return `#${winHash}`;
  if (meta.win) {
    const now = Date.now();
    if (!meta.titleRefreshedAt || now - meta.titleRefreshedAt >= WINDOW_TITLE_CACHE_TTL_MS) {
      meta.title = safeWindowTitle(meta.win);
      meta.titleRefreshedAt = now;
    }
  }
  const appPart = meta.appName || 'App';
  const titlePart = meta.title && meta.title !== appPart ? `:${meta.title}` : '';
  return `${appPart}${titlePart}`;
}

/**
 * Formats a fixed-width horizontal viewport of tabs with `<` and `>` overflow indicators
 * and vim-style horizontal scrolling.
 * Every tab cell has identical character width (CONFIG.TAB_NAME_WIDTH + 2).
 */
export function formatFixedWidthTabs(frame: FrameNode, visibleCount?: number): string {
  const vis = visibleCount || CONFIG.HUD_VISIBLE_TABS;
  const innerW = CONFIG.TAB_NAME_WIDTH;
  const cellW = innerW + 2; // '[' + innerW + ']'

  normalizeFrameTabsAndScroll(frame, vis, false);

  if (frame.tabs.length === 0) {
    const emptyLabel = 'empty'.padEnd(innerW, ' ');
    const cells = [` ${emptyLabel} `];
    for (let i = 1; i < vis; i++) {
      cells.push(' '.repeat(cellW));
    }
    return `  ${cells.join(' ')}  `;
  }

  const start = frame.tabScrollOffset;
  const end = Math.min(frame.tabs.length, start + vis);
  const hasLeft = start > 0;
  const hasRight = end < frame.tabs.length;

  const cells: string[] = [];
  for (let idx = start; idx < end; idx++) {
    const h = frame.tabs[idx];
    const isActive = idx === frame.activeTab;
    const isTagged = STATE.tagged.has(h);
    const isShaded = STATE.shaded.has(h);

    const prefix = `${idx + 1}:${isActive ? '*' : ''}${STATE.urgent.has(h) ? '!' : ''}${isTagged ? '+' : ''}${isShaded ? '=' : ''}`;
    const name = getWindowShortName(h);
    const combined = `${prefix}${name}`;
    const fixedInner =
      combined.length > innerW
        ? combined.slice(0, innerW - 1) + '…'
        : combined.padEnd(innerW, ' ');

    if (isActive) {
      cells.push(`[${fixedInner}]`);
    } else {
      cells.push(` ${fixedInner} `);
    }
  }

  // Pad remaining visible slots to keep the row strictly fixed-width
  while (cells.length < vis) {
    cells.push(' '.repeat(cellW));
  }

  const leftArrow = hasLeft ? '<' : ' ';
  const rightArrow = hasRight ? '>' : ' ';
  return `${leftArrow} ${cells.join(' ')} ${rightArrow}`;
}

export function findWindowLocation(winHash: number | null | undefined): WindowLocation | null {
  if (!winHash) return null;
  const target = Number(winHash);
  for (const screenId of Object.keys(STATE.screens)) {
    const ss = STATE.screens[screenId];
    const spFrames = getLeafFrames(ss.scratchpad.root);
    for (const frame of spFrames) {
      const idx = frame.tabs.indexOf(target);
      if (idx !== -1) {
        return {
          type: 'scratchpad',
          screenState: ss,
          frame,
          tabIndex: idx,
        };
      }
    }
    for (const frame of getContainerFloatingFrames(ss.scratchpad)) {
      const idx = frame.tabs.indexOf(target);
      if (idx !== -1) {
        return {
          type: 'floating_frame',
          screenState: ss,
          isScratchpad: true,
          workspace: null,
          frame,
          tabIndex: idx,
        };
      }
    }
    for (const ws of ss.workspaces) {
      const frames = getLeafFrames(ws.root);
      for (const frame of frames) {
        const idx = frame.tabs.indexOf(target);
        if (idx !== -1) {
          return {
            type: 'workspace',
            screenState: ss,
            workspace: ws,
            frame,
            tabIndex: idx,
          };
        }
      }
      for (const frame of getContainerFloatingFrames(ws)) {
        const idx = frame.tabs.indexOf(target);
        if (idx !== -1) {
          return {
            type: 'floating_frame',
            screenState: ss,
            isScratchpad: false,
            workspace: ws,
            frame,
            tabIndex: idx,
          };
        }
      }
    }
  }
  if (STATE.floating.has(target)) {
    return { type: 'floating' };
  }
  return null;
}

function detachHashFromFloatingFrames(
  container: { floatingFrames?: FrameNode[]; activeFloatingFrameId?: string | null } | null | undefined,
  h: number,
  screenId: string,
  isScratchpad: boolean,
  wsIndex: number,
  preserveFrameId?: string
): void {
  if (!container || !Array.isArray(container.floatingFrames) || container.floatingFrames.length === 0) {
    return;
  }
  for (let fi = container.floatingFrames.length - 1; fi >= 0; fi--) {
    const frame = container.floatingFrames[fi];
    let idx = frame.tabs.indexOf(h);
    let removed = false;
    while (idx !== -1) {
      removed = true;
      if (STATE.windows[h]) {
        STATE.windows[h].lastPlacement = {
          screenId,
          isScratchpad,
          wsIndex,
          frameId: frame.id,
        };
      }
      frame.tabs.splice(idx, 1);
      normalizeFrameTabsAndScroll(frame);
      idx = frame.tabs.indexOf(h);
    }
    if (removed && frame.tabs.length === 0 && frame.id !== preserveFrameId) {
      if (container.activeFloatingFrameId === frame.id) {
        container.activeFloatingFrameId = null;
      }
      container.floatingFrames.splice(fi, 1);
    }
  }
}

export function detachWindowEverywhere(winHash: number, preserveFrameId?: string): void {
  const h = Number(winHash);
  const prevLoc = findWindowLocation(h);
  if (prevLoc) {
    dlog('route', () => {
      const m = STATE.windows[h];
      const where =
        prevLoc.type === 'floating'
          ? 'float'
          : prevLoc.type === 'scratchpad'
          ? `sp/${prevLoc.frame.id}`
          : prevLoc.type === 'floating_frame'
          ? `${prevLoc.isScratchpad ? 'sp' : `ws${prevLoc.workspace?.index ?? '?'}`}/FF/${prevLoc.frame.id}`
          : `ws${prevLoc.workspace?.index ?? '?'}/${prevLoc.frame.id}`;
      return `DETACH-EVERYWHERE #${h} from=${where} ${m ? `${m.appName || '?'}:${(m.title || '?').slice(0, 24)}` : '?'}`;
    });
  }
  // Remove ALL occurrences across every workspace and scratchpad frame so duplicates never linger
  for (const screenId of Object.keys(STATE.screens)) {
    const ss = STATE.screens[screenId];
    for (const frame of getLeafFrames(ss.scratchpad.root)) {
      let idx = frame.tabs.indexOf(h);
      while (idx !== -1) {
        if (STATE.windows[h]) {
          STATE.windows[h].lastPlacement = {
            screenId: ss.screenId,
            isScratchpad: true,
            wsIndex: ss.activeWsIndex,
            frameId: frame.id,
          };
        }
        frame.tabs.splice(idx, 1);
        normalizeFrameTabsAndScroll(frame);
        idx = frame.tabs.indexOf(h);
      }
    }
    detachHashFromFloatingFrames(ss.scratchpad, h, ss.screenId, true, ss.activeWsIndex, preserveFrameId);
    for (const ws of ss.workspaces) {
      for (const frame of getLeafFrames(ws.root)) {
        let idx = frame.tabs.indexOf(h);
        while (idx !== -1) {
          if (STATE.windows[h]) {
            STATE.windows[h].lastPlacement = {
              screenId: ss.screenId,
              isScratchpad: false,
              wsIndex: ws.index,
              frameId: frame.id,
            };
          }
          frame.tabs.splice(idx, 1);
          normalizeFrameTabsAndScroll(frame);
          idx = frame.tabs.indexOf(h);
        }
      }
      detachHashFromFloatingFrames(ws, h, ss.screenId, false, ws.index, preserveFrameId);
    }
  }
  STATE.floating.delete(h);
  STATE.tagged.delete(h);
}

/**
 * Syncs native macOS AppKit tabs (NSWindowTabGroup, e.g. Ghostty/Safari/Terminal/Finder)
 * in the given frames so Phoenix always holds the currently selected native tab's AXWindow
 * before parking or switching away, instead of a stale tab reference that would snap back
 * to the last-opened tab on restore.
 */
export function syncNativeTabsInFrames(frames: FrameNode[]): void {
  const checkedPids = new Set<number>();
  for (const frame of frames) {
    const activeHash =
      frame.tabs.length > 0 ? frame.tabs[Math.min(frame.activeTab, frame.tabs.length - 1)] : null;
    const activePid = activeHash && STATE.windows[activeHash] ? STATE.windows[activeHash].pid : null;

    for (let i = 0; i < frame.tabs.length; i++) {
      const h = frame.tabs[i];
      const meta = STATE.windows[h];
      if (!meta || !meta.win || !meta.pid) continue;
      if (checkedPids.has(meta.pid)) continue;
      checkedPids.add(meta.pid);
      try {
        const app = meta.win.app();
        if (!app || !appUsesNativeMacOSTabs(app)) continue;
        const mw = app.mainWindow();
        if (!mw) continue;
        const curRect = meta.win.frame();
        const mwRect = mw.frame();
        if (!curRect || !mwRect || !rectAlmostEqual(curRect, mwRect, 12)) continue;

        // `mw` is the currently selected native tab in the same NSWindowTabGroup!
        const mwHash = findExistingRegisteredHash(mw);
        if (mwHash && mwHash !== h && frame.tabs.includes(mwHash)) {
          // ONLY update frame.activeTab when this PID owns the frame's currently active tab!
          // Otherwise an inactive app (e.g. Finder) in the same frame would steal activeTab!
          if (activePid && meta.pid === activePid) {
            const mwIdx = frame.tabs.indexOf(mwHash);
            if (frame.activeTab !== mwIdx) {
              frame.activeTab = mwIdx;
              normalizeFrameTabsAndScroll(frame);
            }
          }
        } else if ((!mwHash || mwHash === h) && !mw.isEqual(meta.win)) {
          // Only refresh meta.win when `mw` is NOT already registered as a different tracked window.
          meta.win = mw;
          meta.rawTitle = (mw.title() || '').trim();
          meta.title = safeWindowTitle(mw);
        }
      } catch (e) {}
    }
  }
}

export function syncActiveTabFromFocusedWindow(): void {
  try {
    const fw = Window.focused();
    if (!fw) return;
    const h = findExistingRegisteredHash(fw);
    if (h) {
      const loc = findWindowLocation(h);
      if (loc && loc.type === 'floating') {
        recordWindowFocus(h);
        return;
      }
      if (loc) {
        if (loc.type === 'scratchpad') {
          if (loc.screenState.scratchpad.visible) {
            loc.screenState.scratchpad.activeFrameId = loc.frame.id;
            loc.screenState.scratchpad.activeFloatingFrameId = null;
            loc.frame.activeTab = loc.tabIndex;
            normalizeFrameTabsAndScroll(loc.frame);
            recordWindowFocus(h);
          }
        } else if (loc.type === 'floating_frame') {
          if (
            loc.isScratchpad
              ? loc.screenState.scratchpad.visible
              : loc.workspace && getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index)
          ) {
            if (loc.isScratchpad) {
              loc.screenState.scratchpad.activeFloatingFrameId = loc.frame.id;
            } else if (loc.workspace) {
              loc.workspace.activeFloatingFrameId = loc.frame.id;
            }
            loc.frame.activeTab = loc.tabIndex;
            normalizeFrameTabsAndScroll(loc.frame);
            recordWindowFocus(h);
          }
        } else if (getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index)) {
          loc.workspace.activeFrameId = loc.frame.id;
          loc.workspace.activeFloatingFrameId = null;
          loc.frame.activeTab = loc.tabIndex;
          normalizeFrameTabsAndScroll(loc.frame);
          recordWindowFocus(h);
        }
        return;
      }
    }

    // Fallback for native macOS tabs (NSWindowTabGroup): `fw` may be an unregistered sibling tab
    // sharing the same PID and frame as a tracked window in the active Scratchpad or workspace.
    const app = fw.app();
    const pid = app ? app.processIdentifier() : null;
    const fwRect = fw.frame();
    if (!pid || !fwRect) return;

    for (const hStr of Object.keys(STATE.windows)) {
      const existingHash = Number(hStr);
      const meta = STATE.windows[existingHash];
      if (!meta || !meta.win || meta.pid !== pid) continue;
      try {
        if (rectAlmostEqual(fwRect, meta.win.frame(), 12)) {
          meta.win = fw;
          meta.rawTitle = (fw.title() || '').trim();
          meta.title = safeWindowTitle(fw);
          const loc = findWindowLocation(existingHash);
          if (loc && loc.type === 'scratchpad' && loc.screenState.scratchpad.visible) {
            loc.screenState.scratchpad.activeFrameId = loc.frame.id;
            loc.screenState.scratchpad.activeFloatingFrameId = null;
            loc.frame.activeTab = loc.tabIndex;
            normalizeFrameTabsAndScroll(loc.frame);
          } else if (
            loc &&
            loc.type === 'floating_frame' &&
            (loc.isScratchpad
              ? loc.screenState.scratchpad.visible
              : loc.workspace && getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index))
          ) {
            if (loc.isScratchpad) {
              loc.screenState.scratchpad.activeFloatingFrameId = loc.frame.id;
            } else if (loc.workspace) {
              loc.workspace.activeFloatingFrameId = loc.frame.id;
            }
            loc.frame.activeTab = loc.tabIndex;
            normalizeFrameTabsAndScroll(loc.frame);
          } else if (
            loc &&
            loc.type === 'workspace' &&
            getVisibleWorkspaceIndices(loc.screenState).has(loc.workspace.index)
          ) {
            loc.workspace.activeFrameId = loc.frame.id;
            loc.workspace.activeFloatingFrameId = null;
            loc.frame.activeTab = loc.tabIndex;
            normalizeFrameTabsAndScroll(loc.frame);
          }
          return;
        }
      } catch (e) {}
    }
  } catch (e) {}
}

export function ensureFloatingClientPseudotileDefault(
  win: Window | null | undefined,
  h: number,
  frame: FrameNode,
  initRect?: Rectangle | null
): void {
  if (!STATE.fakeNotionWM) return;
  STATE.pseudotiled.add(h);
  const meta = STATE.windows[h];
  if (!meta) return;
  if (initRect && initRect.width >= 100 && initRect.height >= 60) {
    meta.pseudoFloatRect = { ...initRect };
    return;
  }
  if (meta.pseudoFloatRect && meta.pseudoFloatRect.width >= 100 && meta.pseudoFloatRect.height >= 60) {
    return;
  }
  if (win && !STATE.parked.has(h)) {
    try {
      const live = win.frame();
      if (live && live.width >= 100 && live.height >= 60) {
        meta.pseudoFloatRect = { ...live };
        return;
      }
    } catch (e) {}
  }
  if (meta.floatRect && meta.floatRect.width >= 100 && meta.floatRect.height >= 60) {
    meta.pseudoFloatRect = { ...meta.floatRect };
  } else if (frame.floatRect && frame.floatRect.width >= 100 && frame.floatRect.height >= 60) {
    meta.pseudoFloatRect = { ...frame.floatRect };
  }
}

export function attachWindowToFrame(win: Window | null | undefined, frame: FrameNode | null | undefined): number | null {
  if (!win || !frame) return null;
  const h = registerWindow(win);
  if (!h) return null;
  let capturedPreAttachRect: Rectangle | null = null;
  if (frame.isFloating && !STATE.parked.has(h)) {
    try {
      const live = win.frame();
      if (live && live.width >= 100 && live.height >= 60) {
        capturedPreAttachRect = { ...live };
      }
    } catch (e) {}
  }
  detachWindowEverywhere(h, frame.id);
  frame.tabs.push(h);
  frame.activeTab = frame.tabs.length - 1;
  frame.pseudoCycle = null;
  normalizeFrameTabsAndScroll(frame);
  if (frame.isFloating) {
    STATE.floating.add(h);
    const attachedLoc = findWindowLocation(h);
    if (attachedLoc && attachedLoc.type === 'floating_frame' && STATE.windows[h]) {
      STATE.windows[h].lastPlacement = {
        screenId: attachedLoc.screenState.screenId,
        isScratchpad: attachedLoc.isScratchpad,
        wsIndex: attachedLoc.workspace
          ? attachedLoc.workspace.index
          : attachedLoc.screenState.activeWsIndex,
        frameId: frame.id,
      };
      ensureFloatingClientPseudotileDefault(win, h, frame, capturedPreAttachRect);
      if (frame.floatRect) {
        STATE.windows[h].floatRect = { ...frame.floatRect };
      }
    } else {
      ensureFloatingClientPseudotileDefault(win, h, frame, capturedPreAttachRect);
    }
  } else {
    STATE.floating.delete(h);
    STATE.pseudotiled.delete(h);
    if (STATE.windows[h]) {
      STATE.windows[h].returnPlacement = null;
      STATE.windows[h].pseudoFloatRect = null;
    }
  }
  if (STATE.windows[h]) {
    STATE.windows[h].lastAppliedRect = null;
  }
  if (STATE.armedEmptyFrame && STATE.armedEmptyFrame.frameId === frame.id) {
    STATE.armedEmptyFrame = null;
  }
  return h;
}

/**
 * Computes a floating frame rect reduced by 10% from `sourceRect` and lowered
 * by at least 24px so the Notion floating header bar fits cleanly above the window.
 */
export function computeReducedFloatRect(sourceRect: Rectangle): Rectangle {
  const floatW = Math.max(160, Math.round(sourceRect.width * 0.9));
  const floatH = Math.max(120, Math.round(sourceRect.height * 0.9));
  const headerPad = Math.max(24, Math.round((sourceRect.height - floatH) / 2));
  const floatX = Math.round(sourceRect.x + (sourceRect.width - floatW) / 2);
  const floatY = Math.round(
    Math.min(sourceRect.y + sourceRect.height - floatH, sourceRect.y + headerPad)
  );
  return { x: floatX, y: floatY, width: floatW, height: floatH };
}

export function resolveFloatingContainerDefaultRect(
  win: Window | null | undefined,
  h: number,
  bounds: Rectangle,
  containerFloatCount: number,
  preferredRect?: Rectangle | null
): Rectangle {
  if (preferredRect && preferredRect.width >= 100 && preferredRect.height >= 60) {
    return { ...preferredRect };
  }
  const meta = STATE.windows[h];
  if (meta?.pseudoFloatRect && meta.pseudoFloatRect.width >= 100 && meta.pseudoFloatRect.height >= 60) {
    return { ...meta.pseudoFloatRect };
  }
  if (meta?.floatRect && meta.floatRect.width >= 100 && meta.floatRect.height >= 60) {
    return { ...meta.floatRect };
  }
  if (win && !STATE.parked.has(h)) {
    try {
      const live = win.frame();
      if (live && live.width >= 80 && live.height >= 60) {
        if (STATE.floatPlacement === 'client') {
          return {
            x: Math.round(live.x),
            y: Math.round(live.y),
            width: Math.round(live.width),
            height: Math.round(live.height),
          };
        }
        if (live.width >= bounds.width * 0.92 || live.height >= bounds.height * 0.92) {
          return computeReducedFloatRect(live);
        }
        const headerPad = 26;
        const y = Math.max(bounds.y + headerPad, Math.min(bounds.y + bounds.height - live.height, live.y));
        const x = Math.max(bounds.x, Math.min(bounds.x + bounds.width - live.width, live.x));
        return {
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(live.width),
          height: Math.round(live.height),
        };
      }
    } catch (e) {}
  }
  if (
    STATE.floatPlacement === 'client' &&
    meta?.initialRect &&
    meta.initialRect.width >= 80 &&
    meta.initialRect.height >= 60
  ) {
    return { ...meta.initialRect };
  }
  const off = (containerFloatCount % 6) * 28;
  const w = Math.max(240, Math.round(bounds.width * 0.64));
  const hPx = Math.max(180, Math.round(bounds.height * 0.68));
  return {
    x: Math.round(bounds.x + Math.max(8, (bounds.width - w) / 2) + off),
    y: Math.round(bounds.y + Math.max(26, (bounds.height - hPx) / 2) + off),
    width: Math.min(w, Math.max(160, bounds.width - 16)),
    height: Math.min(hPx, Math.max(120, bounds.height - 32)),
  };
}

export function attachWindowToTargetContainer(
  win: Window | null | undefined,
  container:
    | {
        root: LayoutNode;
        activeFrameId: string;
        floating?: boolean;
        floatingFrames?: FrameNode[];
        activeFloatingFrameId?: string | null;
      }
    | null
    | undefined,
  bounds: Rectangle,
  options?: {
    targetTiledFrame?: FrameNode | null;
    forceTiled?: boolean;
    focusWindow?: boolean;
    preferredRect?: Rectangle | null;
  }
): FrameNode | null {
  if (!win || !container) return null;
  const h = registerWindow(win);
  if (!h) return null;
  const opts = options || {};
  if (STATE.fakeNotionWM && container.floating && !opts.forceTiled) {
    const ffList = ensureContainerFloatingFrames(container);
    const floatRect = resolveFloatingContainerDefaultRect(win, h, bounds, ffList.length, opts.preferredRect);
    const ff = createFloatingFrameNode(floatRect);
    ffList.push(ff);
    attachWindowToFrame(win, ff);
    if (STATE.windows[h] && STATE.pseudotiled.has(h)) {
      STATE.windows[h].pseudoFloatRect = { ...floatRect };
    }
    if (opts.focusWindow !== false) {
      container.activeFloatingFrameId = ff.id;
      recordWindowFocus(h);
    }
    return ff;
  }
  const dest =
    opts.targetTiledFrame || findFrameById(container.root, container.activeFrameId) || getLeafFrames(container.root)[0];
  if (!dest) return null;
  attachWindowToFrame(win, dest);
  container.activeFrameId = dest.id;
  container.activeFloatingFrameId = null;
  return dest;
}

export function convertFloatingContainerTabsToFrames(
  container: {
    root: LayoutNode;
    activeFrameId: string;
    floating?: boolean;
    floatingFrames?: FrameNode[];
    activeFloatingFrameId?: string | null;
  },
  bounds: Rectangle
): number {
  if (!STATE.fakeNotionWM || !container.floating) return 0;
  let moved = 0;
  const ffList = ensureContainerFloatingFrames(container);
  for (const f of getLeafFrames(container.root)) {
    const hashes = [...f.tabs];
    for (const h of hashes) {
      const meta = STATE.windows[h];
      if (!meta || !meta.win) continue;
      const rect = resolveFloatingContainerDefaultRect(meta.win, h, bounds, ffList.length);
      const ff = createFloatingFrameNode(rect);
      ffList.push(ff);
      attachWindowToFrame(meta.win, ff);
      moved++;
    }
    f.tabs = [];
    f.activeTab = 0;
    normalizeFrameTabsAndScroll(f);
  }
  return moved;
}
