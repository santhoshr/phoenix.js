import { ALTMETA_SYM, CONFIG, META_SYM, OFFSCREEN_ORIGIN } from './config';
import {
  HLWM_TITLE_BAR_HEIGHT,
  NOTION_TAB_STRIP_HEIGHT,
  computeFrameClientRects,
  computeRawFrameTileRects,
  computeZoomRect,
  getHlwmTitleBarHeight,
  getHlwmTitleBarVisualHeight,
  getWindowTargetRect,
  shouldShowHlwmTitleBar,
} from './layout';
import { isNonMac, runShell } from './platform';
import {
  STATE,
  baseHeaderType,
  boxToRect,
  currentScreen,
  getActiveWorkspace,
  getContainerFloatingFrames,
  getEffectiveFocusedHash,
  getEffectivePhysicalBounds,
  getEffectiveVmBounds,
  getFocusedVirtualMonitor,
  getScreenState,
  getVisibleWorkspaceIndices,
  isFocusedOverlayActiveOnScreen,
  isLayeredTopBarHeaderType,
  isVirtualMonitorActiveForCurrentWs,
} from './state';
import { computeFrameRects, findFrameById, getEffectiveFrameRect, getLeafFrames } from './tree';
import { formatFixedWidthTabs, getWindowShortName } from './windows';
import type { FrameNode, LayoutNode, ScreenState } from './types/wm';

interface LiveHeaderTabsPayload {
  label: string;
  active: boolean;
  activeTab: number;
  tabs: string[];
  taggedTabs: boolean[];
  urgentTabs: boolean[];
  pseudoTabs: boolean[];
  frameId?: string;
  windowHash?: number;
  layer?: 'tile' | 'float';
}

function buildFrameHeaderTabsPayload(
  f: FrameNode,
  label: string,
  active: boolean
): LiveHeaderTabsPayload {
  const safeActive = f.tabs.length > 0 ? Math.max(0, Math.min(f.activeTab, f.tabs.length - 1)) : 0;
  return {
    label,
    active,
    activeTab: safeActive,
    tabs: f.tabs.map((h) => getWindowShortName(h) || 'Window'),
    taggedTabs: f.tabs.map((h) => STATE.tagged.has(h)),
    urgentTabs: f.tabs.map((h) => STATE.urgent.has(h)),
    pseudoTabs: f.tabs.map((h) => STATE.pseudotiled.has(h)),
    frameId: f.id,
    layer: f.isFloating ? 'float' : 'tile',
  };
}

function getVisibleFloatingOverlayInfo(
  ss: ScreenState,
  visibleWsIndices: Set<number>
): { hasVisibleOverlayHeader: boolean; headerTabs: LiveHeaderTabsPayload | null } {
  const sp = ss.scratchpad;
  const physWs = ss.workspaces[ss.activeWsIndex];
  const focusedVm = getFocusedVirtualMonitor(ss);
  const spFocused = Boolean(sp.visible && sp.focused);
  const focusedHash = getEffectiveFocusedHash();
  const visWsAll = getVisibleWorkspaceIndices(ss);

  if (!isFocusedOverlayActiveOnScreen(ss, visWsAll, focusedHash)) {
    return { hasVisibleOverlayHeader: false, headerTabs: null };
  }

  const groupedHashes = new Set<number>();
  const visibleFloatingFrames: Array<{
    ff: FrameNode;
    isContainerFocused: boolean;
    activeFloatId: string | null | undefined;
    isScratchpad: boolean;
  }> = [];

  const collectContainerFloats = (
    c: { floatingFrames?: FrameNode[]; activeFloatingFrameId?: string | null } | undefined,
    isContainerFocused: boolean,
    isScratchpad: boolean
  ) => {
    if (!c) return;
    for (const ff of getContainerFloatingFrames(c)) {
      for (const h of ff.tabs) groupedHashes.add(h);
      if (ff.tabs.length > 0) {
        visibleFloatingFrames.push({
          ff,
          isContainerFocused,
          activeFloatId: c.activeFloatingFrameId,
          isScratchpad,
        });
      }
    }
  };

  if (physWs) {
    collectContainerFloats(physWs, !focusedVm && !spFocused, false);
  }
  for (const vm of ss.virtualMonitors) {
    if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
    const vmWs = ss.workspaces[vm.wsIndex];
    if (vmWs) {
      collectContainerFloats(vmWs, Boolean(focusedVm && focusedVm.id === vm.id && !spFocused), false);
    }
  }
  if (sp.visible) {
    collectContainerFloats(sp, spFocused, true);
  }

  // Visible ungrouped STATE.floating windows on this screen
  const visibleUngroupedFloats: Array<{ hash: number; isScratchpad: boolean; rank: number }> = [];
  for (const h of STATE.floating) {
    if (groupedHashes.has(h)) continue;
    const meta = STATE.windows[h];
    if (!meta || !meta.win) continue;
    const lp = meta.lastPlacement;
    if (lp && lp.screenId && lp.screenId !== ss.screenId) continue;
    const isPinned = STATE.pinnedWindows.has(h);
    const isVis = isPinned
      ? true
      : lp
      ? lp.isScratchpad
        ? sp.visible
        : lp.wsIndex === ss.activeWsIndex || visibleWsIndices.has(lp.wsIndex)
      : true;
    if (!isVis || STATE.parked.has(h)) continue;
    const rank = STATE.focusHistory.indexOf(h);
    visibleUngroupedFloats.push({
      hash: h,
      isScratchpad: Boolean(lp && lp.isScratchpad),
      rank: rank === -1 ? 999999 : rank,
    });
  }
  visibleUngroupedFloats.sort((a, b) => a.rank - b.rank);

  const hasVisibleOverlayHeader =
    Boolean(sp.visible) || visibleFloatingFrames.length > 0 || visibleUngroupedFloats.length > 0;

  if (!hasVisibleOverlayHeader) {
    return { hasVisibleOverlayHeader: false, headerTabs: null };
  }

  const formatFfLabel = (ff: FrameNode): string => {
    const ah = ff.tabs[Math.min(ff.activeTab, Math.max(0, ff.tabs.length - 1))];
    const pseudoBadge = ah && STATE.pseudotiled.has(ah) ? '◰' : '';
    return `⧉${ff.id}${pseudoBadge}`;
  };

  // 1. Currently OS-focused overlay client wins
  if (focusedHash !== null) {
    for (const item of visibleFloatingFrames) {
      if (item.ff.tabs.includes(focusedHash)) {
        return {
          hasVisibleOverlayHeader: true,
          headerTabs: buildFrameHeaderTabsPayload(item.ff, formatFfLabel(item.ff), true),
        };
      }
    }
    if (sp.visible && !sp.floating) {
      for (const sf of getLeafFrames(sp.root)) {
        if (sf.tabs.includes(focusedHash)) {
          return {
            hasVisibleOverlayHeader: true,
            headerTabs: buildFrameHeaderTabsPayload(sf, sf.id, true),
          };
        }
      }
    }
    const focusedUngrouped = visibleUngroupedFloats.find((u) => u.hash === focusedHash);
    if (focusedUngrouped) {
      const h = focusedUngrouped.hash;
      return {
        hasVisibleOverlayHeader: true,
        headerTabs: {
          label: focusedUngrouped.isScratchpad ? 'SP☁' : '⧉Float',
          active: true,
          activeTab: 0,
          tabs: [getWindowShortName(h) || 'Window'],
          taggedTabs: [STATE.tagged.has(h)],
          urgentTabs: [STATE.urgent.has(h)],
          pseudoTabs: [STATE.pseudotiled.has(h)],
          windowHash: h,
          layer: 'float',
        },
      };
    }
  }

  // 2. Active/visible Scratchpad frame
  if (sp.visible) {
    if (sp.activeFloatingFrameId) {
      const spFf = visibleFloatingFrames.find((x) => x.isScratchpad && x.ff.id === sp.activeFloatingFrameId);
      if (spFf) {
        return {
          hasVisibleOverlayHeader: true,
          headerTabs: buildFrameHeaderTabsPayload(spFf.ff, formatFfLabel(spFf.ff), spFocused),
        };
      }
    }
    if (!sp.floating) {
      const spFrame = findFrameById(sp.root, sp.activeFrameId) || getLeafFrames(sp.root)[0];
      if (spFrame) {
        const spHasNonEmptyFloat = visibleFloatingFrames.some((x) => x.isScratchpad);
        if (spFrame.tabs.length > 0 || !spHasNonEmptyFloat) {
          return {
            hasVisibleOverlayHeader: true,
            headerTabs: buildFrameHeaderTabsPayload(
              spFrame,
              sp.zoomed ? `⤢ ${spFrame.id}` : spFrame.id,
              spFocused && !sp.activeFloatingFrameId
            ),
          };
        }
      }
    }
    const firstSpFf = visibleFloatingFrames.find((x) => x.isScratchpad);
    if (firstSpFf) {
      return {
        hasVisibleOverlayHeader: true,
        headerTabs: buildFrameHeaderTabsPayload(firstSpFf.ff, formatFfLabel(firstSpFf.ff), spFocused),
      };
    }
  }

  // 3. Most recently focused / active floating frame (FF#)
  if (visibleFloatingFrames.length > 0) {
    let best = visibleFloatingFrames[0];
    let bestScore = Infinity;
    for (const item of visibleFloatingFrames) {
      const isActiveInContainer =
        item.isContainerFocused && item.activeFloatId === item.ff.id && !STATE.armedEmptyFrame;
      const ah = item.ff.tabs[Math.min(item.ff.activeTab, item.ff.tabs.length - 1)];
      const r = ah ? STATE.focusHistory.indexOf(ah) : -1;
      const score = isActiveInContainer ? -1 : r === -1 ? 999999 : r;
      if (score < bestScore) {
        bestScore = score;
        best = item;
      }
    }
    const isFocusedFf =
      best.isContainerFocused &&
      best.activeFloatId === best.ff.id &&
      !STATE.armedEmptyFrame &&
      (focusedHash === null || best.ff.tabs.includes(focusedHash));
    return {
      hasVisibleOverlayHeader: true,
      headerTabs: buildFrameHeaderTabsPayload(best.ff, formatFfLabel(best.ff), isFocusedFf),
    };
  }

  // 4. Ungrouped visible floating window (STATE.floating)
  if (visibleUngroupedFloats.length > 0) {
    const u = visibleUngroupedFloats[0];
    const h = u.hash;
    return {
      hasVisibleOverlayHeader: true,
      headerTabs: {
        label: u.isScratchpad ? 'SP☁' : '⧉Float',
        active: focusedHash === h,
        activeTab: 0,
        tabs: [getWindowShortName(h) || 'Window'],
        taggedTabs: [STATE.tagged.has(h)],
        urgentTabs: [STATE.urgent.has(h)],
        pseudoTabs: [STATE.pseudotiled.has(h)],
      },
    };
  }

  return { hasVisibleOverlayHeader: true, headerTabs: null };
}

interface LiveFloatingBarPayload extends LiveHeaderTabsPayload {
  x: number;
  w: number;
  frameId?: string;
  windowHash?: number;
}

function formatFloatingBarLabel(ff: FrameNode): string {
  const ah = ff.tabs[Math.min(ff.activeTab, Math.max(0, ff.tabs.length - 1))];
  const pseudoBadge = ah && STATE.pseudotiled.has(ah) ? '◰' : '';
  return `⧉${ff.id}${pseudoBadge}`;
}

// Every visible floating group/single as a positioned top-bar row (normalized 0..1
// screen coords, matching frame strips). Drives top_bar_overwrite (superimposed
// rows), top_bar_floating_above (dedicated top-most band), top_bar_floating_below
// (separate band under the header), and ws_bar (inline in the workspace bar).
function buildFloatingBarsPayload(
  ss: ScreenState,
  visibleWsIndices: Set<number>,
  svf: Rectangle
): LiveFloatingBarPayload[] {
  const bars: LiveFloatingBarPayload[] = [];
  const grouped = new Set<number>();
  const focusedHash = getEffectiveFocusedHash();
  const normX = (r: Rectangle): number => Math.max(0, Math.min(1, (r.x - svf.x) / svf.width));
  const normW = (r: Rectangle): number => Math.max(0, Math.min(1, r.width / svf.width));
  const pushFf = (ff: FrameNode, activeFloatId: string | null | undefined): void => {
    if (ff.tabs.length === 0) return;
    const r = ff.floatRect;
    if (!r || r.width < 100 || r.height < 60) return;
    for (const h of ff.tabs) grouped.add(h);
    bars.push({
      ...buildFrameHeaderTabsPayload(
        ff,
        formatFloatingBarLabel(ff),
        ff.id === activeFloatId || (focusedHash !== null && ff.tabs.includes(focusedHash))
      ),
      x: normX(r),
      w: normW(r),
      frameId: ff.id,
    });
  };
  const physWs = ss.workspaces[ss.activeWsIndex];
  if (physWs) {
    for (const ff of getContainerFloatingFrames(physWs)) pushFf(ff, physWs.activeFloatingFrameId);
  }
  for (const vm of ss.virtualMonitors) {
    if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
    const vmWs = ss.workspaces[vm.wsIndex];
    if (!vmWs || vmWs === physWs) continue;
    for (const ff of getContainerFloatingFrames(vmWs)) pushFf(ff, vmWs.activeFloatingFrameId);
  }
  const sp = ss.scratchpad;
  if (sp.visible) {
    for (const ff of getContainerFloatingFrames(sp)) pushFf(ff, sp.activeFloatingFrameId);
  }
  for (const h of STATE.floating) {
    if (grouped.has(h)) continue;
    const meta = STATE.windows[h];
    if (!meta || !meta.win || STATE.parked.has(h)) continue;
    const lp = meta.lastPlacement;
    if (lp && lp.screenId && lp.screenId !== ss.screenId) continue;
    const isVis = STATE.pinnedWindows.has(h)
      ? true
      : lp
      ? lp.isScratchpad
        ? sp.visible
        : lp.wsIndex === ss.activeWsIndex || visibleWsIndices.has(lp.wsIndex)
      : true;
    if (!isVis) continue;
    const r = meta.lastAppliedRect || meta.floatRect || null;
    if (!r || r.width < 100 || r.height < 60) continue;
    const nm = getWindowShortName(h) || 'Window';
    bars.push({
      label: nm,
      active: focusedHash === h,
      activeTab: 0,
      tabs: [nm],
      taggedTabs: [STATE.tagged.has(h)],
      urgentTabs: [STATE.urgent.has(h)],
      pseudoTabs: [STATE.pseudotiled.has(h)],
      x: normX(r),
      w: normW(r),
      windowHash: h,
    });
  }
  return bars;
}

export function formatTreeDiagram(
  node: LayoutNode | null | undefined,
  activeFrameId: string | null,
  indent?: string
): string {
  const pad = indent || '';
  if (!node) return '';
  if (node.type === 'frame') {
    const isActive = node.id === activeFrameId;
    const marker = isActive ? '▶' : ' ';
    const bracketOpen = isActive ? '[' : '(';
    const bracketClose = isActive ? ']' : ')';
    const maxBadge =
      node.maxH && node.maxV
        ? '⤢'
        : node.maxH
        ? '↔'
        : node.maxV
        ? '↕'
        : '';
    const layoutCode =
      ':' + (node.layout === 'horizontal' ? 'H' : node.layout === 'max' ? 'M' : node.layout === 'grid' ? 'G' : 'V');
    const frameTag = `${node.id}${layoutCode}${maxBadge}`.padEnd(5, ' ');
    const tabsViewport = formatFixedWidthTabs(node, CONFIG.HUD_VISIBLE_TABS);
    return `${pad}${marker}${bracketOpen}${frameTag}${bracketClose} ${tabsViewport}`;
  }

  const pct = Math.round((node.ratio || 0.5) * 100);
  const dirLabel =
    node.dir === 'v' ? `⫿ V-Split ${pct}/${100 - pct}` : `⫾ H-Split ${pct}/${100 - pct}`;
  return [
    `${pad}${dirLabel}`,
    formatTreeDiagram(node.first, activeFrameId, pad + ' ├─'),
    formatTreeDiagram(node.second, activeFrameId, pad + ' └─'),
  ].join('\n');
}

/**
 * Builds an ASCII 2D spatial split map and SHADES the interior of the current active
 * window/frame with `░` so the active split stands out visually at a glance.
 */
export function buildAsciiSplitMap(
  root: LayoutNode,
  activeFrameId: string | null,
  bounds: Rectangle,
  labelForFrame?: (frame: FrameNode, isFocused: boolean, rect: Rectangle) => string,
  cols = 30,
  rows = 7
): string {
  const grid: string[][] = Array.from({ length: rows }, () => Array<string>(cols).fill(' '));
  const rects = computeFrameRects(root, bounds, 0);
  const frames = getLeafFrames(root);

  // Draw inactive frames first, then the active frame last so its border/shading is on top
  const orderedFrames = frames
    .filter((f) => f.id !== activeFrameId)
    .concat(frames.filter((f) => f.id === activeFrameId));

  for (const f of orderedFrames) {
    const baseRect = rects[f.id];
    if (!baseRect) continue;
    const isFocused = f.id === activeFrameId;
    const r = isFocused ? getEffectiveFrameRect(f, baseRect, bounds, 0) : baseRect;

    const c0 = Math.max(0, Math.min(cols - 1, Math.floor(((r.x - bounds.x) / bounds.width) * cols)));
    const c1 = Math.max(
      c0 + 1,
      Math.min(cols - 1, Math.round(((r.x - bounds.x + r.width) / bounds.width) * (cols - 1)))
    );
    const r0 = Math.max(0, Math.min(rows - 1, Math.floor(((r.y - bounds.y) / bounds.height) * rows)));
    const r1 = Math.max(
      r0 + 1,
      Math.min(rows - 1, Math.round(((r.y - bounds.y + r.height) / bounds.height) * (rows - 1)))
    );

    const hChar = isFocused ? '═' : '─';
    const vChar = isFocused ? '║' : '│';
    const fillChar = isFocused ? '░' : ' ';

    // Fill interior (shade active window/frame with ░)
    for (let rr = r0 + 1; rr < r1; rr++) {
      for (let cc = c0 + 1; cc < c1; cc++) {
        grid[rr][cc] = fillChar;
      }
    }

    for (let c = c0; c <= c1; c++) {
      grid[r0][c] = hChar;
      grid[r1][c] = hChar;
    }
    for (let rr = r0; rr <= r1; rr++) {
      grid[rr][c0] = vChar;
      grid[rr][c1] = vChar;
    }
    grid[r0][c0] = isFocused ? '╔' : '┌';
    grid[r0][c1] = isFocused ? '╗' : '┐';
    grid[r1][c0] = isFocused ? '╚' : '└';
    grid[r1][c1] = isFocused ? '╝' : '┘';

    const rawLabel = labelForFrame
      ? labelForFrame(f, isFocused, r)
      : `${isFocused ? '*' : ''}${f.id}(${f.tabs.length})`;
    const labelLines = rawLabel.split('\n');
    const boxInnerH = Math.max(1, r1 - r0 - 1);
    const linesToDraw = labelLines.slice(0, boxInnerH);
    const startR = Math.max(r0 + 1, Math.floor((r0 + r1 - linesToDraw.length) / 2) + 1);
    for (let li = 0; li < linesToDraw.length; li++) {
      const rowIdx = startR + li;
      if (rowIdx <= r0 || rowIdx >= r1) continue;
      const lineText = linesToDraw[li];
      const maxChars = Math.max(0, c1 - c0 - 1);
      const clipped = lineText.length > maxChars ? lineText.slice(0, maxChars) : lineText;
      const startC = Math.max(c0 + 1, Math.floor((c0 + c1 - clipped.length) / 2) + 1);
      for (let i = 0; i < clipped.length && startC + i < c1; i++) {
        grid[rowIdx][startC + i] = clipped[i];
      }
    }
  }

  return grid.map((row) => row.join('')).join('\n');
}

export function computeHudOrigin(modalFrame: Rectangle, screen: Screen): Point {
  const vf = screen.visibleFrame();
  const margin = 10;
  switch (CONFIG.HUD_CORNER) {
    case 'bottom-right':
      return {
        x: Math.round(vf.x + vf.width - modalFrame.width - margin),
        y: Math.round(vf.y + margin),
      };
    case 'bottom-left':
      return {
        x: Math.round(vf.x + margin),
        y: Math.round(vf.y + margin),
      };
    case 'top-left':
      return {
        x: Math.round(vf.x + margin),
        y: Math.round(vf.y + vf.height - modalFrame.height - margin),
      };
    case 'top-right':
    default:
      return {
        x: Math.round(vf.x + vf.width - modalFrame.width - margin),
        y: Math.round(vf.y + vf.height - modalFrame.height - margin),
      };
  }
}

let lastLiveHudJson = '';
let macHudSendTimer: number | null = null;
let pendingMacHudJson: string | null = null;
let macHudSendInFlight = false;
let macHudQueuedJson: string | null = null;
let macDesktopBgBinPath: string | null = null;
let macDesktopBgResolving = false;

function resolveMacDesktopBgBin(onResolved?: (bin: string) => void): void {
  if (macDesktopBgBinPath) {
    if (onResolved) onResolved(macDesktopBgBinPath);
    return;
  }
  if (macDesktopBgResolving) return;
  macDesktopBgResolving = true;
  try {
    runShell(
      'for BIN in "$HOME/.local/bin/phoenix-hlwm-bg" /opt/homebrew/bin/phoenix-hlwm-bg /usr/local/bin/phoenix-hlwm-bg; do ' +
        '  if [ -x "$BIN" ]; then printf "%s" "$BIN"; exit 0; fi; ' +
        'done; ' +
        'command -v phoenix-hlwm-bg 2>/dev/null || true',
      (task) => {
        macDesktopBgResolving = false;
        const found = (task.output || '').trim();
        if (found) {
          macDesktopBgBinPath = found;
          if (onResolved) onResolved(found);
        }
      }
    );
  } catch (e) {
    macDesktopBgResolving = false;
  }
}

function sendMacLiveHudOverSocket(jsonPayload: string): void {
  if (macHudSendInFlight) {
    macHudQueuedJson = jsonPayload;
    return;
  }
  const sendNow = (bin: string) => {
    macHudSendInFlight = true;
    try {
      Task.run(bin, ['--send', jsonPayload], () => {
        macHudSendInFlight = false;
        const next = macHudQueuedJson;
        macHudQueuedJson = null;
        if (next !== null) {
          sendMacLiveHudOverSocket(next);
        }
      });
    } catch (e) {
      macHudSendInFlight = false;
    }
  };
  if (macDesktopBgBinPath) {
    sendNow(macDesktopBgBinPath);
  } else {
    resolveMacDesktopBgBin(sendNow);
  }
}

function cancelPendingMacHudSend(): void {
  if (macHudSendTimer !== null) {
    try {
      Timer.off(macHudSendTimer);
    } catch (e) {}
    macHudSendTimer = null;
  }
  pendingMacHudJson = null;
  macHudQueuedJson = null;
}

export function syncMacDesktopBgDaemon(enabled: boolean): void {
  if (isNonMac()) return;
  if (typeof Phoenix !== 'undefined' && typeof Phoenix.publishHud === 'function') return;

  if (enabled) {
    const startDaemon = (bin: string) => {
      try {
        runShell(
          `PIDFILE=/tmp/phoenix-hlwm-bg.pid; ` +
            `if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE" 2>/dev/null)" 2>/dev/null; then exit 0; fi; ` +
            `nohup "${bin}" >/dev/null 2>&1 &`,
          () => {
            // Push current snapshot once socket is listening
            if (STATE.desktopBg && lastLiveHudJson) {
              Timer.after(0.15, () => {
                if (STATE.desktopBg && lastLiveHudJson) {
                  sendMacLiveHudOverSocket(lastLiveHudJson);
                }
              });
            }
          }
        );
      } catch (e) {}
    };
    resolveMacDesktopBgBin(startDaemon);
  } else {
    lastLiveHudJson = '';
    cancelPendingMacHudSend();
    if (macDesktopBgBinPath) {
      sendMacLiveHudOverSocket('null');
    }
    try {
      runShell(
        'PIDFILE=/tmp/phoenix-hlwm-bg.pid; ' +
          'if [ -f "$PIDFILE" ]; then ' +
          '  PID=$(cat "$PIDFILE" 2>/dev/null); ' +
          '  if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then kill -TERM "$PID" 2>/dev/null || true; fi; ' +
          'fi'
      );
    } catch (e) {}
  }
}

export function reloadDesktopBg(): void {
  const scr = currentScreen();
  const hasNativePublish = typeof Phoenix !== 'undefined' && typeof Phoenix.publishHud === 'function';
  lastLiveHudJson = '';

  if (hasNativePublish) {
    try {
      Phoenix.publishHud!(null);
    } catch (e) {}
    Timer.after(0.05, () => {
      lastLiveHudJson = '';
      renderPersistentHUD(scr);
      renderFrameTabBars(scr);
    });
    notifyToast('Desktop BG reloaded', 1.0);
    return;
  }

  if (!isNonMac()) {
    cancelPendingMacHudSend();
    resolveMacDesktopBgBin((bin: string) => {
      try {
        runShell(
          `PIDFILE=/tmp/phoenix-hlwm-bg.pid; ` +
            `if [ -f "$PIDFILE" ]; then PID=$(cat "$PIDFILE" 2>/dev/null); [ -n "$PID" ] && kill -TERM "$PID" 2>/dev/null || true; fi; ` +
            `pkill -x phoenix-hlwm-bg 2>/dev/null || true; ` +
            `rm -f "$PIDFILE" /tmp/phoenix-hlwm-hud.sock; ` +
            `sleep 0.1; ` +
            `nohup "${bin}" >/dev/null 2>&1 &`,
          () => {
            Timer.after(0.25, () => {
              if (!STATE.desktopBg) return;
              lastLiveHudJson = '';
              renderPersistentHUD(currentScreen());
            });
          }
        );
      } catch (e) {}
    });
    notifyToast('Desktop BG reloading...', 1.0);
  }
}

function publishLiveHudSnapshot(scr: Screen, ss: ReturnType<typeof getScreenState>): void {
  const hasNativePublish = typeof Phoenix !== 'undefined' && typeof Phoenix.publishHud === 'function';
  const useMacSocket = !hasNativePublish && !isNonMac();
  if (!hasNativePublish && !useMacSocket) return;

  if (!STATE.desktopBg) {
    if (lastLiveHudJson !== '' || macHudSendTimer !== null) {
      lastLiveHudJson = '';
      if (hasNativePublish) {
        try {
          Phoenix.publishHud!(null);
        } catch (e) {}
      } else if (useMacSocket) {
        cancelPendingMacHudSend();
        if (macDesktopBgBinPath) {
          sendMacLiveHudOverSocket('null');
        }
      }
    }
    return;
  }
  if (!scr || !ss) return;
  try {
    const ws = getActiveWorkspace(ss);
    if (!ws) return;
    const svf = scr.flippedVisibleFrame();
    if (!svf || svf.width <= 0 || svf.height <= 0) return;
    const physBounds = getEffectivePhysicalBounds(ss, svf, scr);
    if (!physBounds || physBounds.width <= 0 || physBounds.height <= 0) return;

    const gap = Math.max(0, Number(CONFIG.GAP) || 0);
    const isNotion = Boolean(STATE.fakeNotionWM);
    const focusedVm = getFocusedVirtualMonitor(ss);
    const sp = ss.scratchpad;
    const spFocused = Boolean(sp.visible && sp.focused);

    const overlayState = getVisibleFloatingOverlayInfo(ss, getVisibleWorkspaceIndices(ss));
    const normX = (px: number): number => Math.max(0, Math.min(1, (px - svf.x) / svf.width));
    const normY = (py: number): number => Math.max(0, Math.min(1, (py - svf.y) / svf.height));
    const normW = (pw: number): number => Math.max(0, Math.min(1, pw / svf.width));
    const normH = (ph: number): number => Math.max(0, Math.min(1, ph / svf.height));

    let activeTitle = '';
    const frames: Array<{
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
      active: boolean;
      layout: string;
      count: number;
      title: string;
      activeTab?: number;
      tabs?: string[];
      taggedTabs?: boolean[];
      urgentTabs?: boolean[];
      urgent?: boolean;
      topRow?: boolean;
    }> = [];

    const titleBars: Array<{
      frameId: string;
      x: number;
      y: number;
      w: number;
      h: number;
      tileX: number;
      tileY: number;
      tileW: number;
      tileH: number;
      active: boolean;
      activeTab: number;
      tabIndices: number[];
      tabs: string[];
      taggedTabs: boolean[];
      urgentTabs: boolean[];
      pseudoTabs: boolean[];
    }> = [];

    const hlwmStripH = !isNotion ? getHlwmTitleBarHeight(scr) : 0;
    const hlwmVisualBarH = !isNotion ? getHlwmTitleBarVisualHeight(scr) : 0;

    const appendHlwmTitleBars = (
      f: FrameNode,
      r: Rectangle,
      isFocusedFrame: boolean,
      isZoomed: boolean
    ) => {
      if (isNotion || !shouldShowHlwmTitleBar(f, false)) return;
      if (hlwmStripH <= 0 || hlwmVisualBarH <= 0 || r.height <= hlwmStripH + 40) return;

      const safeActive = Math.max(0, Math.min(f.activeTab, Math.max(0, f.tabs.length - 1)));
      const algo = f.layout || 'vertical';
      const clientCanBeActive =
        isFocusedFrame && !overlayState.hasVisibleOverlayHeader && !STATE.armedEmptyFrame;

      if (isZoomed) {
        if (algo === 'max') {
          titleBars.push({
            frameId: f.id,
            x: normX(r.x),
            y: normY(r.y),
            w: normW(r.width),
            h: normH(hlwmVisualBarH),
            tileX: normX(r.x),
            tileY: normY(r.y),
            tileW: normW(r.width),
            tileH: normH(r.height),
            active: clientCanBeActive,
            activeTab: safeActive,
            tabIndices: f.tabs.map((_, idx) => idx),
            tabs: f.tabs.map((h) => getWindowShortName(h) || 'Window'),
            taggedTabs: f.tabs.map((h) => STATE.tagged.has(h)),
            urgentTabs: f.tabs.map((h) => STATE.urgent.has(h)),
            pseudoTabs: f.tabs.map((h) => STATE.pseudotiled.has(h)),
          });
        } else {
          const ah = f.tabs[safeActive];
          titleBars.push({
            frameId: f.id,
            x: normX(r.x),
            y: normY(r.y),
            w: normW(r.width),
            h: normH(hlwmVisualBarH),
            tileX: normX(r.x),
            tileY: normY(r.y),
            tileW: normW(r.width),
            tileH: normH(r.height),
            active: clientCanBeActive,
            activeTab: 0,
            tabIndices: [safeActive],
            tabs: [getWindowShortName(ah) || 'Window'],
            taggedTabs: [STATE.tagged.has(ah)],
            urgentTabs: [STATE.urgent.has(ah)],
            pseudoTabs: [STATE.pseudotiled.has(ah)],
          });
        }
        return;
      }

      if (algo === 'max' && f.tabs.length >= 2) {
        titleBars.push({
          frameId: f.id,
          x: normX(r.x),
          y: normY(r.y),
          w: normW(r.width),
          h: normH(hlwmVisualBarH),
          tileX: normX(r.x),
          tileY: normY(r.y),
          tileW: normW(r.width),
          tileH: normH(r.height),
          active: clientCanBeActive,
          activeTab: safeActive,
          tabIndices: f.tabs.map((_, idx) => idx),
          tabs: f.tabs.map((h) => getWindowShortName(h) || 'Window'),
          taggedTabs: f.tabs.map((h) => STATE.tagged.has(h)),
          urgentTabs: f.tabs.map((h) => STATE.urgent.has(h)),
          pseudoTabs: f.tabs.map((h) => STATE.pseudotiled.has(h)),
        });
        return;
      }

      const rawTiles = computeRawFrameTileRects(f, r);
      const clientRects = computeFrameClientRects(f, r, scr, false);
      for (let i = 0; i < f.tabs.length; i++) {
        const rawTile = rawTiles[i] || r;
        if (rawTile.height <= hlwmStripH + 40) continue;
        const h = f.tabs[i];
        const clientArea = clientRects[i] || rawTile;
        const winRect = getWindowTargetRect(h, clientArea);
        const barX = winRect.x;
        const barW = winRect.width;
        const barY = Math.max(rawTile.y, winRect.y - hlwmStripH);
        titleBars.push({
          frameId: f.id,
          x: normX(barX),
          y: normY(barY),
          w: normW(barW),
          h: normH(hlwmVisualBarH),
          tileX: normX(rawTile.x),
          tileY: normY(rawTile.y),
          tileW: normW(rawTile.width),
          tileH: normH(rawTile.height),
          active: clientCanBeActive && i === safeActive,
          activeTab: 0,
          tabIndices: [i],
          tabs: [getWindowShortName(h) || 'Window'],
          taggedTabs: [STATE.tagged.has(h)],
          urgentTabs: [STATE.urgent.has(h)],
          pseudoTabs: [STATE.pseudotiled.has(h)],
        });
      }
    };

    const appendFrameEntry = (f: FrameNode, r: Rectangle, isFocused: boolean, isZoomed = false) => {
      const safeActive = Math.max(0, Math.min(f.activeTab, Math.max(0, f.tabs.length - 1)));
      const activeHash = f.tabs[safeActive];
      const title = activeHash ? getWindowShortName(activeHash) : '';
      if (isFocused && title) activeTitle = title;
      const hasUrgent = f.tabs.some((h) => STATE.urgent.has(h));
      frames.push({
        id: f.id,
        x: normX(r.x),
        y: normY(r.y),
        w: normW(r.width),
        h: normH(r.height),
        active: isFocused,
        layout: f.layout || 'vertical',
        count: f.tabs.length,
        title,
        urgent: hasUrgent,
        topRow: r.y <= physBounds.y + gap + 4,
        activeTab: safeActive,
        tabs: f.tabs.map((h) => getWindowShortName(h) || 'Window'),
        taggedTabs: f.tabs.map((h) => STATE.tagged.has(h)),
        urgentTabs: f.tabs.map((h) => STATE.urgent.has(h)),
      });
      appendHlwmTitleBars(f, r, isFocused, isZoomed);
    };

    const collectContainerFrames = (
      cWs: typeof ws | undefined,
      cBounds: Rectangle,
      isContainerFocused: boolean
    ) => {
      if (!cWs || cWs.floating || cBounds.width <= 0 || cBounds.height <= 0) return;
      if (cWs.zoomed) {
        const zf = findFrameById(cWs.root, cWs.activeFrameId);
        if (zf && zf.tabs.length > 0) {
          appendFrameEntry(zf, computeZoomRect(cBounds), isContainerFocused, true);
          return;
        }
      }
      const rects = computeFrameRects(cWs.root, cBounds, gap);
      for (const f of getLeafFrames(cWs.root)) {
        const base = rects[f.id] || cBounds;
        const isFocused = isContainerFocused && f.id === cWs.activeFrameId;
        const r = isFocused ? getEffectiveFrameRect(f, base, cBounds, gap) : base;
        appendFrameEntry(f, r, isFocused, false);
      }
    };

    const physWs = ss.workspaces[ss.activeWsIndex];
    collectContainerFrames(physWs, physBounds, !focusedVm && !spFocused);
    for (const vm of ss.virtualMonitors) {
      if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
      const vmWs = ss.workspaces[vm.wsIndex];
      const isVmFocused = Boolean(focusedVm && focusedVm.id === vm.id && !spFocused);
      collectContainerFrames(vmWs, getEffectiveVmBounds(ss, vm, svf), isVmFocused);
    }

    if (spFocused) {
      let spFocusFrame: FrameNode | undefined;
      if (sp.activeFloatingFrameId) {
        spFocusFrame = getContainerFloatingFrames(sp).find((f) => f.id === sp.activeFloatingFrameId);
      }
      if (!spFocusFrame) {
        spFocusFrame = findFrameById(sp.root, sp.activeFrameId) || getLeafFrames(sp.root)[0];
      }
      const spHash = spFocusFrame ? spFocusFrame.tabs[spFocusFrame.activeTab] : undefined;
      if (spHash) {
        const spTitle = getWindowShortName(spHash);
        if (spTitle) activeTitle = spTitle;
      }
    } else {
      const effFocused = getEffectiveFocusedHash();
      if (effFocused !== null && STATE.windows[effFocused]?.win && !STATE.parked.has(effFocused)) {
        const effTitle = getWindowShortName(effFocused);
        if (effTitle) activeTitle = effTitle;
      } else if (!STATE.armedEmptyFrame) {
        const activeWs = focusedVm ? ss.workspaces[focusedVm.wsIndex] : physWs;
        const activeFf = activeWs?.activeFloatingFrameId
          ? getContainerFloatingFrames(activeWs).find((f) => f.id === activeWs.activeFloatingFrameId)
          : undefined;
        const ffHash = activeFf && activeFf.tabs.length > 0 ? activeFf.tabs[Math.max(0, Math.min(activeFf.activeTab, activeFf.tabs.length - 1))] : undefined;
        if (ffHash) {
          const ffTitle = getWindowShortName(ffHash);
          if (ffTitle) activeTitle = ffTitle;
        }
      }
    }

    const visibleWsIndices = new Set<number>();
    for (const vm of ss.virtualMonitors) {
      if (isVirtualMonitorActiveForCurrentWs(vm, ss)) {
        visibleWsIndices.add(vm.wsIndex);
      }
    }

    const urgentWsIndices = new Set<number>();
    if (STATE.urgent.size > 0) {
      for (const h of STATE.urgent.keys()) {
        const lp = STATE.windows[h]?.lastPlacement;
        if (lp && !lp.isScratchpad && lp.screenId === ss.screenId) {
          urgentWsIndices.add(lp.wsIndex);
        }
      }
      for (const w of ss.workspaces) {
        if (urgentWsIndices.has(w.index)) continue;
        if (
          getLeafFrames(w.root).some((f) => f.tabs.some((h) => STATE.urgent.has(h))) ||
          getContainerFloatingFrames(w).some((f) => f.tabs.some((h) => STATE.urgent.has(h)))
        ) {
          urgentWsIndices.add(w.index);
        }
      }
    }

    const workspaces = ss.workspaces.map((w) => {
      const count =
        getLeafFrames(w.root).reduce((acc, f) => acc + f.tabs.length, 0) +
        getContainerFloatingFrames(w).reduce((acc, f) => acc + f.tabs.length, 0);
      const active = w.index === ss.activeWsIndex;
      return {
        index: w.index,
        name: w.name,
        count,
        active,
        visible: !active && visibleWsIndices.has(w.index),
        urgent: urgentWsIndices.has(w.index),
      };
    });

    const statusParts: string[] = [];
    if (STATE.lastNavLabel) statusParts.push(STATE.lastNavLabel);
    if (STATE.lastActionLabel) statusParts.push(STATE.lastActionLabel);

    const floatingBars = buildFloatingBarsPayload(ss, visibleWsIndices, svf);
    // Total visible floating clients for the bar indicator. Floating workspaces
    // keep windows in leaf frames (excluded from both frames[] and floatingBars),
    // so count those directly.
    let floatCount = floatingBars.reduce((acc, b) => acc + b.tabs.length, 0);
    const countFloatingWsTabs = (w: (typeof ss.workspaces)[number] | undefined): void => {
      if (!w || !w.floating) return;
      for (const f of getLeafFrames(w.root)) {
        for (const h of f.tabs) {
          if (STATE.windows[h] && STATE.windows[h].win) floatCount++;
        }
      }
    };
    countFloatingWsTabs(ss.workspaces[ss.activeWsIndex]);
    for (const vm of ss.virtualMonitors) {
      if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
      countFloatingWsTabs(ss.workspaces[vm.wsIndex]);
    }
    if (sp.visible && sp.floating) {
      for (const f of getLeafFrames(sp.root)) {
        for (const h of f.tabs) {
          if (STATE.windows[h] && STATE.windows[h].win) floatCount++;
        }
      }
    }

    let spCount = 0;
    for (const f of getLeafFrames(sp.root)) {
      for (const h of f.tabs) {
        if (STATE.windows[h] && STATE.windows[h].win) spCount++;
      }
    }
    for (const ff of getContainerFloatingFrames(sp)) {
      for (const h of ff.tabs) {
        if (STATE.windows[h] && STATE.windows[h].win) spCount++;
      }
    }
    const vmCount = ss.virtualMonitors.length;
    const vmActive = Boolean(focusedVm && !spFocused);

    const payload = {
      screen: scr.identifier(),
      mode: isNotion ? 'notion' : 'hlwm',
      tabBarHeight: isNotion ? NOTION_TAB_STRIP_HEIGHT : HLWM_TITLE_BAR_HEIGHT,
      titleWhen: STATE.titleWhen,
      headerType: STATE.headerType,
      hideTilingHeaders: isNotion
        ? isLayeredTopBarHeaderType(STATE.headerType) ||
          (baseHeaderType(STATE.headerType) === 'top_bar_active' && overlayState.hasVisibleOverlayHeader)
        : false,
      headerTabs: STATE.headerType !== 'hud_bar' ? overlayState.headerTabs : null,
      floatingBars,
      titleBars,
      floatCount,
      spCount,
      spVisible: Boolean(sp.visible),
      spFocused: Boolean(spFocused),
      vmCount,
      vmActive,
      activeWsIndex: ss.activeWsIndex,
      activeWsName: ws.name,
      activeTitle,
      gap,
      pad: ss.physicalPad || { top: 0, right: 0, bottom: 0, left: 0 },
      floating: Boolean(ws.floating),
      paused: Boolean(STATE.wmPaused),
      hudVisible: Boolean(STATE.hudVisible),
      workspaces,
      frames,
      status: statusParts.join(' | '),
    };
    const serialized = JSON.stringify(payload);
    if (serialized !== lastLiveHudJson) {
      lastLiveHudJson = serialized;
      if (hasNativePublish) {
        Phoenix.publishHud!(payload);
      } else if (useMacSocket) {
        pendingMacHudJson = serialized;
        if (macHudSendTimer !== null) {
          try {
            Timer.off(macHudSendTimer);
          } catch (e) {}
        }
        macHudSendTimer = Timer.after(0.025, () => {
          macHudSendTimer = null;
          if (!STATE.desktopBg) return;
          const toSend = pendingMacHudJson;
          pendingMacHudJson = null;
          if (toSend) {
            sendMacLiveHudOverSocket(toSend);
          }
        });
      }
    }
  } catch (e) {}
}

export function renderPersistentHUD(screen?: Screen): void {
  const scr = screen || currentScreen();
  if (!scr) return;

  const ss = getScreenState(scr);
  if (ss) {
    publishLiveHudSnapshot(scr, ss);
  }

  if (!STATE.hudVisible) {
    if (STATE.hudModal && STATE.hudShown) {
      STATE.hudModal.origin = OFFSCREEN_ORIGIN;
    }
    return;
  }

  if (!ss) return;
  const physWs = ss.workspaces[ss.activeWsIndex] || ss.workspaces[0];
  const focusedVm = getFocusedVirtualMonitor(ss);
  const ws = getActiveWorkspace(ss);
  const sp = ss.scratchpad;
  const svf = scr.flippedVisibleFrame();

  const modeBadges: string[] = [];
  if (STATE.wmPaused) modeBadges.push(`⏸ PAUSED(${META_SYM}F12)`);
  if (STATE.hotkeysPassthrough) modeBadges.push(`⌨ PASSTHRU(${ALTMETA_SYM}F12)`);
  if (STATE.resizeMode) modeBadges.push('⇄ RESIZE');
  if (STATE.monitorLayoutMode) modeBadges.push('◫ MONITOR-MODE');
  if (!STATE.fakeNotionWM && ws.floating) modeBadges.push('☁ FLOAT-WS');
  if (sp.visible && sp.focused ? sp.zoomed : ws.zoomed) modeBadges.push('⤢ ZOOM');
  if (sp.visible) modeBadges.push(sp.focused ? '▣ SCRATCH*' : '▢ SCRATCH');
  if (focusedVm && (!sp.visible || !sp.focused)) {
    const pin = focusedVm.pinned ? '📌' : '';
    const tagBind =
      focusedVm.boundWsIndex !== undefined && focusedVm.boundWsIndex !== null
        ? `@W${focusedVm.boundWsIndex + 1}`
        : '';
    modeBadges.push(`▣ ${pin}${focusedVm.name}${tagBind}`);
  }
  if (STATE.urgent.size > 0) {
    modeBadges.push(`! ${STATE.urgent.size} URG(${META_SYM}${STATE.fakeNotionWM ? 'O' : 'I'})`);
  }
  if (STATE.tagged.size > 0) modeBadges.push(`🏷 ${STATE.tagged.size}`);
  if (STATE.shaded.size > 0) modeBadges.push(`▬ ${STATE.shaded.size}`);
  if (STATE.pseudotiled.size > 0) modeBadges.push(`◰ ${STATE.pseudotiled.size}`);
  if (!STATE.fakeNotionWM && STATE.floating.size > 0) modeBadges.push(`⧉ ${STATE.floating.size}`);
  const wsMinimizedCount = STATE.minimized.filter((m) =>
    m.screenId === ss.screenId &&
    (sp.visible && sp.focused ? m.isScratchpad : !m.isScratchpad && m.wsIndex === ws.index)
  ).length;
  if (wsMinimizedCount > 0) modeBadges.push(`⊟ ${wsMinimizedCount}`);
  if (STATE.fullScreenSpaces.size > 0) {
    try {
      const curSpace = scr.currentSpace();
      if (curSpace && curSpace.isFullScreen()) {
        const fsEntry = STATE.fullScreenSpaces.get(Number(curSpace.hash()));
        modeBadges.push(`⛶ FS${fsEntry && fsEntry.appName ? ':' + fsEntry.appName.slice(0, 12) : ''}`);
      }
    } catch (e) {}
  }

  const wmTitle = STATE.fakeNotionWM ? 'herbstluftwm (fakeNotion)' : 'herbstluftwm';
  const activeWsLabel =
    focusedVm && (!sp.visible || !sp.focused) ? `${focusedVm.name}:${ws.name}` : physWs.name;
  const header = `${wmTitle} │ ${activeWsLabel}/${ss.workspaces.length}${
    modeBadges.length ? ' │ ' + modeBadges.join(' ') : ''
  }`;

  const activeTreeRoot = sp.visible && sp.focused ? sp.root : ws.root;
  const activeId = sp.visible && sp.focused ? sp.activeFrameId : ws.activeFrameId;
  const activeMonitorNodeId = focusedVm ? focusedVm.id : 'physical';
  const asciiMap =
    STATE.monitorLayoutMode && ss.monitorTree
      ? buildAsciiSplitMap(ss.monitorTree, activeMonitorNodeId, svf, (f, isFocused) => {
          const prefix = isFocused ? '*' : '';
          if (f.id === 'physical') return `${prefix}Phys`;
          const vm = ss.virtualMonitors.find((v) => v.id === f.id);
          return `${prefix}${vm ? vm.name.slice(0, 7) : f.id}`;
        })
      : buildAsciiSplitMap(activeTreeRoot, activeId, svf);
  const isPhysicalFocused = (!sp.visible || !sp.focused) && !focusedVm && !physWs.activeFloatingFrameId;
  const wsDiagram = formatTreeDiagram(
    physWs.root,
    isPhysicalFocused ? physWs.activeFrameId : null,
    ''
  );

  const lines = [header];
  if (STATE.restoreProgress) {
    const p = STATE.restoreProgress;
    const verb = p.action === 'opening' ? 'opening…' : 'restoring';
    lines.push(
      `⟳ [${p.current}/${p.total}] [${p.wsLabel}:${p.appLabel}] ${verb} (✓${p.restored} ↗${p.opened}${
        p.skipped ? ` ⊘${p.skipped}` : ''
      })`
    );
  }
  lines.push(asciiMap, '─── Desktop Splits (< >) ───', wsDiagram);

  const physFloatFrames = getContainerFloatingFrames(physWs);
  if (physFloatFrames.length > 0) {
    lines.push('─── Floating Groups ───');
    for (const ff of physFloatFrames) {
      const isFocused = (!sp.visible || !sp.focused) && !focusedVm && physWs.activeFloatingFrameId === ff.id;
      lines.push(formatTreeDiagram(ff, isFocused ? ff.id : null, ''));
    }
  }

  if (ss.virtualMonitors.length > 0) {
    lines.push('─── Virtual Monitors ───');
    for (const vm of ss.virtualMonitors) {
      const vmWs = ss.workspaces[vm.wsIndex];
      const vmWsLabel = vmWs ? vmWs.name : `WS ${vm.wsIndex + 1}`;
      const pin = vm.pinned ? '📌' : '';
      const tagBind =
        vm.boundWsIndex !== undefined && vm.boundWsIndex !== null ? ` @WS${vm.boundWsIndex + 1}` : '';
      const kbStr =
        vm.keybinds && vm.keybinds.length > 0
          ? ` ⌨ ${vm.keybinds.map((k) => `${k.action}:${k.spec}`).join(', ')}`
          : '';
      const isActiveHere = isVirtualMonitorActiveForCurrentWs(vm, ss);
      const isVmFocused = Boolean(focusedVm && focusedVm.id === vm.id && (!sp.visible || !sp.focused));
      if (!vm.visible) {
        lines.push(` ▫ ${pin}${vm.name}${tagBind} (${vmWsLabel}) [hidden]${kbStr}`);
      } else if (!isActiveHere) {
        lines.push(` ▫ ${pin}${vm.name}${tagBind} (${vmWsLabel}) [bound]${kbStr}`);
      } else {
        lines.push(`${isVmFocused ? '▶' : ' '}▣ ${pin}${vm.name}${tagBind} (${vmWsLabel})${kbStr}`);
        if (vmWs) {
          lines.push(formatTreeDiagram(vmWs.root, isVmFocused ? vmWs.activeFrameId : null, '  '));
        }
      }
    }
  }

  if (sp.visible) {
    const spFloatBadge = sp.floating ? ' ☁ FLOAT' : '';
    lines.push(`─── Scratchpad Splits${spFloatBadge} ───`);
    lines.push(formatTreeDiagram(sp.root, sp.focused ? sp.activeFrameId : null, ''));
  }

  if (STATE.lastNavLabel || STATE.lastActionLabel) {
    const parts: string[] = [];
    if (STATE.lastNavLabel) parts.push(STATE.lastNavLabel);
    if (STATE.lastActionLabel) parts.push(STATE.lastActionLabel);
    lines.push(parts.join(' | '));
  }

  const text = lines.join('\n');

  if (!STATE.hudModal) {
    const m = new Modal();
    m.appearance = 'dark';
    m.font = CONFIG.HUD_FONT;
    m.weight = CONFIG.HUD_WEIGHT;
    m.duration = 0;
    m.animationDuration = 0;
    m.hasShadow = true;
    m.textAlignment = 'left';
    STATE.hudModal = m;
    STATE.hudShown = false;
  }

  STATE.hudModal.text = text;
  const mf = STATE.hudModal.frame();
  STATE.hudModal.origin = computeHudOrigin(mf, scr);

  if (!STATE.hudShown) {
    STATE.hudModal.show();
    STATE.hudShown = true;
  }
}

/**
 * Gets or creates a persistent pooled Modal for per-frame tab bars.
 * Never calls close() or re-calls show(), eliminating all AppKit modal ghost residue!
 */
export function getPooledFrameBarModal(index: number): Modal {
  while (STATE.frameBarPool.length <= index) {
    const m = new Modal();
    m.appearance = 'dark';
    m.font = CONFIG.HUD_FONT;
    m.weight = 10;
    m.duration = 0;
    m.animationDuration = 0;
    m.hasShadow = false;
    m.textAlignment = 'left';
    m.text = ' ';
    m.origin = OFFSCREEN_ORIGIN;
    m.show();
    STATE.frameBarPool.push(m);
  }
  return STATE.frameBarPool[index];
}

export function hideAllPooledFrameBars(fromIndex?: number): void {
  const start = fromIndex || 0;
  for (let i = start; i < STATE.frameBarPool.length; i++) {
    try {
      STATE.frameBarPool[i].origin = OFFSCREEN_ORIGIN;
    } catch (e) {}
  }
}

export function renderFrameTabBars(screen?: Screen): void {
  const scr = screen || currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const svf = scr.flippedVisibleFrame();
  const primaryScreen = Screen.all()[0] || scr;
  const primaryH = primaryScreen.frame().height;
  const focusedVm = getFocusedVirtualMonitor(ss);
  const sp = ss.scratchpad;
  const spFocused = Boolean(sp.visible && sp.focused);
  const physWs = ss.workspaces[ss.activeWsIndex];

  // When live desktop_bg is visible with any top_bar_* headerType, overlay tab
  // buttons render natively instead of floating Phoenix Modal headers.
  if (STATE.desktopBg && STATE.headerType !== 'hud_bar') {
    hideAllPooledFrameBars(0);
    return;
  }

  const visibleWsIndices = new Set<number>();
  for (const vm of ss.virtualMonitors) {
    if (isVirtualMonitorActiveForCurrentWs(vm, ss)) {
      visibleWsIndices.add(vm.wsIndex);
    }
  }
  const overlayState = getVisibleFloatingOverlayInfo(ss, visibleWsIndices);

  const hasMultiTabFloat =
    getContainerFloatingFrames(physWs).some((f) => f.tabs.length > 1) ||
    ss.virtualMonitors.some(
      (vm) =>
        isVirtualMonitorActiveForCurrentWs(vm, ss) &&
        getContainerFloatingFrames(ss.workspaces[vm.wsIndex]).some((f) => f.tabs.length > 1)
    ) ||
    (sp.visible && getContainerFloatingFrames(sp).some((f) => f.tabs.length > 1));

  const hudBarExplicitOverlay = STATE.desktopBg && STATE.headerType === 'hud_bar' && overlayState.hasVisibleOverlayHeader;
  const floatOrScratchOnly =
    !CONFIG.SHOW_FRAME_TAB_BARS && (STATE.fakeNotionWM || hasMultiTabFloat || hudBarExplicitOverlay);
  if (!CONFIG.SHOW_FRAME_TAB_BARS && !floatOrScratchOnly) {
    hideAllPooledFrameBars(0);
    return;
  }

  let slotIdx = 0;

  let focusedWinHash: number | null = null;
  let focusedWinRect: Rectangle | null = null;
  try {
    const fw = Window.focused();
    if (fw) {
      focusedWinHash = Number(fw.hash()) || null;
      const fr = fw.frame();
      if (fr && fr.width > 0 && fr.height > 0) focusedWinRect = fr;
    }
  } catch (e) {}

  const rectsOverlap = (a: Rectangle, b: Rectangle): boolean =>
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y;

  const floatingOcclusionRects: Rectangle[] = [];

  const placeBar = (
    text: string,
    rect: Rectangle,
    isActive: boolean,
    aboveRect?: boolean,
    skipIfOccludedBy?: Rectangle[]
  ): Rectangle | null => {
    const bar = getPooledFrameBarModal(slotIdx);
    if (isNonMac()) {
      bar.appearance = STATE.fakeNotionWM
        ? isActive
          ? 'notion-tab-active'
          : 'notion-tab-normal'
        : isActive
        ? 'hlwm-tab-active'
        : 'hlwm-tab-normal';
    }
    bar.text = text;
    const bf = bar.frame();
    const notionHeaderTop = STATE.fakeNotionWM
      ? Math.max(0, Math.round(ss.physicalPad?.headerTop || 0))
      : 0;
    const barTop = aboveRect
      ? Math.max(svf.y + notionHeaderTop, Math.round(rect.y - bf.height - 2))
      : Math.round(rect.y + 2);
    const rawX = STATE.desktopBg
      ? Math.round(rect.x + (rect.width - bf.width) / 2)
      : Math.round(rect.x + 4);
    const barX = STATE.desktopBg
      ? Math.max(Math.round(svf.x + 2), Math.min(Math.round(svf.x + svf.width - bf.width - 2), rawX))
      : rawX;
    const barRect: Rectangle = {
      x: barX,
      y: barTop,
      width: bf.width,
      height: bf.height,
    };
    if (!isActive && skipIfOccludedBy && skipIfOccludedBy.some((occ) => rectsOverlap(barRect, occ))) {
      return null;
    }
    const unflippedY = primaryH - barTop - bf.height;
    bar.origin = {
      x: barRect.x,
      y: Math.round(unflippedY),
    };
    slotIdx++;
    return barRect;
  };

  const renderFloatingGroupBars = (
    floatingFrames: FrameNode[],
    activeFloatId: string | null | undefined,
    bounds: Rectangle,
    isContainerFocused: boolean
  ) => {
    const armedEmptyInContainer = Boolean(isContainerFocused && !activeFloatId && STATE.armedEmptyFrame);
    for (const ff of floatingFrames) {
      if (ff.tabs.length === 0) continue;
      if (!CONFIG.SHOW_FRAME_TAB_BARS && !STATE.fakeNotionWM && ff.tabs.length < 2) continue;
      const baseRect = ff.floatRect;
      if (!baseRect || baseRect.width < 80 || baseRect.height < 40) continue;
      let anchorRect = getEffectiveFrameRect(ff, baseRect, bounds, CONFIG.GAP);
      const activeHash = ff.tabs[Math.min(ff.activeTab, ff.tabs.length - 1)];
      const activeMeta = activeHash ? STATE.windows[activeHash] : null;
      if (activeHash && STATE.pseudotiled.has(activeHash) && activeMeta?.pseudoFloatRect) {
        anchorRect = { ...activeMeta.pseudoFloatRect };
      }
      if (activeMeta && activeMeta.win && !STATE.parked.has(activeHash)) {
        try {
          const live = activeMeta.win.frame();
          if (live && live.width >= 80 && live.height >= 40) {
            anchorRect = live;
          }
        } catch (e) {}
      }
      const osFocusedElsewhere = focusedWinHash !== null && !ff.tabs.includes(focusedWinHash);
      const isFocused =
        !osFocusedElsewhere &&
        !armedEmptyInContainer &&
        isContainerFocused &&
        ((Boolean(activeFloatId) && activeFloatId === ff.id) ||
          (focusedWinHash !== null && ff.tabs.includes(focusedWinHash)));
      // Never draw an always-on-top overlay header for an unfocused floating frame when the focused window overlaps its bar
      if ((osFocusedElsewhere || !isFocused) && focusedWinRect) {
        const barBand: Rectangle = {
          x: anchorRect.x,
          y: Math.max(svf.y, anchorRect.y - 26),
          width: anchorRect.width,
          height: 28,
        };
        if (rectsOverlap(barBand, focusedWinRect)) continue;
      }
      const tabsViewport = formatFixedWidthTabs(ff, CONFIG.BAR_VISIBLE_TABS);
      const pseudoBadge = activeHash && STATE.pseudotiled.has(activeHash) ? '◰' : '';
      const placed = placeBar(
        `${isFocused ? '▶▓' : ' ░'} ⧉${ff.id}${pseudoBadge} │ ${tabsViewport}`,
        anchorRect,
        isFocused,
        true
      );
      if (placed) {
        floatingOcclusionRects.push(anchorRect);
        floatingOcclusionRects.push({
          x: placed.x,
          y: placed.y - 4,
          width: placed.width,
          height: placed.height + 8,
        });
      }
    }
  };

  const renderTreeBars = (
    root: LayoutNode,
    activeFrameId: string,
    bounds: Rectangle,
    isContainerFocused: boolean,
    isZoomed?: boolean
  ) => {
    if (isZoomed) {
      const activeFrame = findFrameById(root, activeFrameId);
      if (activeFrame && activeFrame.tabs.length > 0) {
        const gap = CONFIG.GAP;
        const zoomRect: Rectangle = {
          x: Math.round(bounds.x + gap),
          y: Math.round(bounds.y + gap),
          width: Math.max(200, Math.round(bounds.width - gap * 2)),
          height: Math.max(140, Math.round(bounds.height - gap * 2)),
        };
        const tabsViewport = formatFixedWidthTabs(activeFrame, CONFIG.BAR_VISIBLE_TABS);
        placeBar(
          `${isContainerFocused ? '▶▓' : ' ░'} ⤢ ${activeFrame.id} │ ${tabsViewport}`,
          zoomRect,
          isContainerFocused
        );
        return;
      }
    }

    const rects = computeFrameRects(root, bounds, CONFIG.GAP);
    const frames = getLeafFrames(root);

    for (const f of frames) {
      const baseRect = rects[f.id];
      if (!baseRect) continue;
      const isFocusedFrame = isContainerFocused && f.id === activeFrameId;
      const effRect = isFocusedFrame ? getEffectiveFrameRect(f, baseRect, bounds, CONFIG.GAP) : baseRect;
      const effectiveAlgo = f.layout || 'vertical';
      const isMultiTiled = f.tabs.length > 1 && effectiveAlgo !== 'max';

      if (isMultiTiled) {
        // Multi-tiled frame (vertical/horizontal/grid): place a bar on EACH visible window
        for (let i = 0; i < f.tabs.length; i++) {
          const h = f.tabs[i];
          const meta = STATE.windows[h];
          if (!meta || !meta.win || STATE.parked.has(h)) continue;
          let winRect: Rectangle | null = meta.lastAppliedRect ? meta.lastAppliedRect : null;
          if (!winRect) {
            try {
              winRect = meta.win.frame();
            } catch (e) {}
          }
          if (!winRect || winRect.width < 80 || winRect.height < 40) continue;
          const isWinFocused = isFocusedFrame && i === f.activeTab;
          const pinBadge = STATE.pseudotiled.has(h) ? '◰' : '';
          const tagBadge = STATE.tagged.has(h) ? '+' : '';
          const name = getWindowShortName(h).slice(0, CONFIG.TAB_NAME_WIDTH || 14);
          placeBar(
            `${isWinFocused ? '▶▓' : ' ░'} ${f.id} │ ${i + 1}:${tagBadge}${pinBadge}${name}`,
            winRect,
            isWinFocused,
            false,
            floatingOcclusionRects
          );
        }
      } else {
        // Single-window or tabbed (max) frame: place 1 bar anchored to pseudotiled rect or frame rect
        let r = effRect;
        const activeHash = f.tabs.length > 0 ? f.tabs[Math.min(f.activeTab, f.tabs.length - 1)] : null;
        if (activeHash !== null && STATE.pseudotiled.has(activeHash)) {
          const meta = STATE.windows[activeHash];
          let pseudoRect: Rectangle | null = meta && meta.lastAppliedRect ? meta.lastAppliedRect : null;
          if (!pseudoRect && meta && meta.win) {
            try {
              pseudoRect = meta.win.frame();
            } catch (e) {}
          }
          if (pseudoRect && pseudoRect.width >= 100 && pseudoRect.height >= 60) {
            r = pseudoRect;
          }
        }
        const tabsViewport = formatFixedWidthTabs(f, CONFIG.BAR_VISIBLE_TABS);
        placeBar(
          `${isFocusedFrame ? '▶▓' : ' ░'} ${f.id} │ ${tabsViewport}`,
          r,
          isFocusedFrame,
          false,
          floatingOcclusionRects
        );
      }
    }
  };

  const physBounds = getEffectivePhysicalBounds(ss, svf, scr);

  // Render floating group tab bars FIRST so occluded unfocused tiled frame bars behind them are skipped
  if (physWs) {
    renderFloatingGroupBars(
      getContainerFloatingFrames(physWs),
      physWs.activeFloatingFrameId,
      physBounds,
      !focusedVm && !spFocused
    );
  }
  for (const vm of ss.virtualMonitors) {
    if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
    const vmWs = ss.workspaces[vm.wsIndex];
    if (!vmWs) continue;
    renderFloatingGroupBars(
      getContainerFloatingFrames(vmWs),
      vmWs.activeFloatingFrameId,
      getEffectiveVmBounds(ss, vm, svf),
      Boolean(focusedVm && focusedVm.id === vm.id && !spFocused)
    );
  }
  const spFloatingFrames = sp.visible ? getContainerFloatingFrames(sp) : [];
  if (sp.visible) {
    const spBounds = boxToRect(svf, sp.box);
    renderFloatingGroupBars(spFloatingFrames, sp.activeFloatingFrameId, spBounds, spFocused);
  }

  // 1. Physical monitor (skip tiled bars when in floating ws, floatOrScratchOnly, or any overlay header is visible)
  if (!floatOrScratchOnly && !overlayState.hasVisibleOverlayHeader) {
    if (physWs && !physWs.floating) {
      renderTreeBars(
        physWs.root,
        physWs.activeFrameId,
        physBounds,
        !focusedVm && !spFocused && !physWs.activeFloatingFrameId,
        physWs.zoomed
      );
    }

    // 2. All active Virtual Monitors for current workspace (skip any VM whose workspace is in floating mode)
    for (const vm of ss.virtualMonitors) {
      if (!isVirtualMonitorActiveForCurrentWs(vm, ss)) continue;
      const vmWs = ss.workspaces[vm.wsIndex];
      if (!vmWs || vmWs.floating) continue;
      const isVmFocused = Boolean(
        focusedVm && focusedVm.id === vm.id && !spFocused && !vmWs.activeFloatingFrameId
      );
      renderTreeBars(
        vmWs.root,
        vmWs.activeFrameId,
        getEffectiveVmBounds(ss, vm, svf),
        isVmFocused,
        vmWs.zoomed
      );
    }
  }

  // 3. Scratchpad tiled frames (if visible, not in floating mode, and not an unfocused empty single root behind FF#)
  if (sp.visible && !sp.floating) {
    const spBounds = boxToRect(svf, sp.box);
    const spIsSingleEmptyRootBehindFloat = Boolean(
      spFloatingFrames.length > 0 &&
        sp.activeFloatingFrameId &&
        sp.root.type === 'frame' &&
        sp.root.tabs.length === 0
    );
    if (!spIsSingleEmptyRootBehindFloat) {
      renderTreeBars(sp.root, sp.activeFrameId, spBounds, spFocused && !sp.activeFloatingFrameId, sp.zoomed);
    }
  }

  // Park any unused modal slots off-screen immediately (zero residue!)
  hideAllPooledFrameBars(slotIdx);
}

/**
 * Single reusable toast modal parked off-screen when timer expires -> zero residue!
 */
export function notifyToast(msg: string, durationSec?: number): void {
  const scr = currentScreen();
  if (!scr) return;

  if (STATE.toastTimer) {
    Timer.off(STATE.toastTimer);
    STATE.toastTimer = null;
  }

  if (!STATE.toastModal) {
    const m = new Modal();
    m.appearance = 'dark';
    m.font = CONFIG.HUD_FONT;
    m.weight = 13;
    m.duration = 0;
    m.animationDuration = 0;
    m.hasShadow = true;
    m.textAlignment = 'left';
    STATE.toastModal = m;
    STATE.toastShown = false;
  }

  STATE.toastModal.text = msg;
  const mf = STATE.toastModal.frame();
  const vf = scr.visibleFrame();
  STATE.toastModal.origin = {
    x: Math.round(vf.x + (vf.width - mf.width) / 2),
    y: Math.round(vf.y + (vf.height - mf.height) / 2),
  };

  if (!STATE.toastShown) {
    STATE.toastModal.show();
    STATE.toastShown = true;
  }

  STATE.toastTimer = Timer.after(durationSec || 1.3, () => {
    if (STATE.toastModal) {
      STATE.toastModal.origin = OFFSCREEN_ORIGIN;
    }
    STATE.toastTimer = null;
  });
}
