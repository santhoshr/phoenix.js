import { ALTMETA_SYM, CONFIG, META_SYM, OFFSCREEN_ORIGIN } from './config';
import {
  STATE,
  currentScreen,
  getActiveTreeContext,
  getActiveWorkspace,
  getFocusedVirtualMonitor,
  getScreenState,
} from './state';
import { computeFrameRects, getEffectiveFrameRect, getLeafFrames } from './tree';
import { formatFixedWidthTabs } from './windows';
import type { FrameNode, LayoutNode } from './types/wm';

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
      STATE.wmMode === 'herbstluftwm'
        ? ':' + (node.layout === 'horizontal' ? 'H' : node.layout === 'max' ? 'M' : node.layout === 'grid' ? 'G' : 'V')
        : '';
    const frameTag = `${node.id}${layoutCode}${maxBadge}`.padEnd(STATE.wmMode === 'herbstluftwm' ? 5 : 3, ' ');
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

export function renderPersistentHUD(screen?: Screen): void {
  const scr = screen || currentScreen();
  if (!scr) return;

  if (!STATE.hudVisible) {
    if (STATE.hudModal && STATE.hudShown) {
      STATE.hudModal.origin = OFFSCREEN_ORIGIN;
    }
    return;
  }

  const ss = getScreenState(scr);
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
  if (ws.floating) modeBadges.push('☁ FLOAT-WS');
  if (sp.visible) modeBadges.push(sp.focused ? '▣ SCRATCH*' : '▢ SCRATCH');
  for (const vm of ss.virtualMonitors) {
    const vmWsName = ss.workspaces[vm.wsIndex]?.name || `WS ${vm.wsIndex + 1}`;
    const pin = vm.pinned ? '📌' : '';
    if (!vm.visible) {
      modeBadges.push(`▫ ${pin}${vm.name}`);
    } else if (focusedVm && focusedVm.id === vm.id && (!sp.visible || !sp.focused)) {
      modeBadges.push(`▣ ${pin}${vm.name}*(${vmWsName})`);
    } else {
      modeBadges.push(`▢ ${pin}${vm.name}(${vmWsName})`);
    }
  }
  if (STATE.tagged.size > 0) modeBadges.push(`🏷 ${STATE.tagged.size}`);
  if (STATE.shaded.size > 0) modeBadges.push(`▬ ${STATE.shaded.size}`);
  if (STATE.pseudotiled.size > 0) modeBadges.push(`◰ ${STATE.pseudotiled.size}`);
  if (STATE.floating.size > 0) modeBadges.push(`⧉ ${STATE.floating.size}`);
  if (STATE.fullScreenSpaces.size > 0) {
    try {
      const curSpace = scr.currentSpace();
      if (curSpace && curSpace.isFullScreen()) {
        const fsEntry = STATE.fullScreenSpaces.get(Number(curSpace.hash()));
        modeBadges.push(`⛶ FS${fsEntry && fsEntry.appName ? ':' + fsEntry.appName.slice(0, 12) : ''}`);
      }
    } catch (e) {}
  }

  const wmTitle = STATE.wmMode === 'herbstluftwm' ? 'herbstluftwm' : 'NotionWM';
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
  const isPhysicalFocused = (!sp.visible || !sp.focused) && !focusedVm;
  const wsDiagram = formatTreeDiagram(
    physWs.root,
    isPhysicalFocused ? physWs.activeFrameId : null,
    ''
  );

  const lines = [header];
  if (STATE.monitorLayoutMode) {
    lines.push('u:H-split │ o:V-split │ ⌃Space:explode │ r:rm │ HJKL:focus │ ⇧HJKL:swap │ ⌃HJKL:size │ Enter:apply │ Esc:cancel');
  }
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

  if (ss.virtualMonitors.length > 0) {
    lines.push('─── Virtual Monitors ───');
    for (const vm of ss.virtualMonitors) {
      const vmWs = ss.workspaces[vm.wsIndex];
      const vmWsLabel = vmWs ? vmWs.name : `WS ${vm.wsIndex + 1}`;
      const pin = vm.pinned ? '📌' : '';
      const isVmFocused = Boolean(focusedVm && focusedVm.id === vm.id && (!sp.visible || !sp.focused));
      if (!vm.visible) {
        lines.push(` ▫ ${pin}${vm.name} (${vmWsLabel}) [hidden]`);
      } else {
        lines.push(`${isVmFocused ? '▶' : ' '}▣ ${pin}${vm.name} (${vmWsLabel})`);
        if (vmWs) {
          lines.push(formatTreeDiagram(vmWs.root, isVmFocused ? vmWs.activeFrameId : null, '  '));
        }
      }
    }
  }

  if (sp.visible) {
    lines.push('─── Scratchpad Splits ───');
    lines.push(formatTreeDiagram(sp.root, sp.focused ? sp.activeFrameId : null, ''));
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
  if (!CONFIG.SHOW_FRAME_TAB_BARS) {
    hideAllPooledFrameBars(0);
    return;
  }

  const scr = screen || currentScreen();
  if (!scr) return;
  const ctx = getActiveTreeContext(scr);
  const rects = computeFrameRects(ctx.root, ctx.bounds, CONFIG.GAP);
  const frames = getLeafFrames(ctx.root);
  const primaryScreen = Screen.all()[0] || scr;
  const primaryH = primaryScreen.frame().height;

  let slotIdx = 0;
  for (const f of frames) {
    const baseRect = rects[f.id];
    if (!baseRect) continue;
    const isFocused = f.id === ctx.activeFrameId;
    const r = isFocused ? getEffectiveFrameRect(f, baseRect, ctx.bounds, CONFIG.GAP) : baseRect;
    const tabsViewport = formatFixedWidthTabs(f, CONFIG.BAR_VISIBLE_TABS);

    const bar = getPooledFrameBarModal(slotIdx++);
    bar.text = `${isFocused ? '▶▓' : ' ░'} ${f.id} │ ${tabsViewport}`;
    const bf = bar.frame();
    const unflippedY = primaryH - r.y - bf.height - 2;
    bar.origin = {
      x: Math.round(r.x + 4),
      y: Math.round(unflippedY),
    };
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
