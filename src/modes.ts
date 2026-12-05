import { ALTMETA_LABEL, CONFIG, META_LABEL } from './config';
import {
  getFocusedFloatingWindow,
  hlwmResizeFloatingWindow,
  hlwmShiftFloatingWindow,
  resetFocusedFloatingWindow,
} from './herbstluftwm';
import { notifyToast, renderFrameTabBars, renderPersistentHUD } from './hud';
import { applyLayout } from './layout';
import { closeHelpOverlay } from './prompts';
import { STATE, getActiveTreeContext } from './state';
import { findNearestAncestorSplit } from './tree';
import {
  resizeFocusedVirtualMonitorBox,
  snapFocusedVirtualMonitorBox,
} from './virtualMonitors';
import type { CardinalDirection, SplitDirection } from './types/wm';

/**
 * Unregisters (kh.disable()) all managed Alt+ / Alt+Shift+ hotkeys from Carbon whenever
 * either wmPaused (Alt+F12) OR hotkeysPassthrough (Alt+Shift+F12) is active, so macOS apps
 * receive 100% of Alt+ key combinations directly and Phoenix does zero hotkey processing.
 */
export function syncManagedHotkeysRegistration(): void {
  const shouldDisable = STATE.wmPaused || STATE.hotkeysPassthrough;
  if (shouldDisable && STATE.resizeMode) {
    exitResizeMode();
  }
  if (shouldDisable && STATE.helpOpen) {
    closeHelpOverlay();
  }
  for (const kh of STATE.managedKeys) {
    try {
      if (shouldDisable) {
        kh.disable();
      } else {
        kh.enable();
      }
    } catch (e) {}
  }
}

export function togglePauseWindowManagement(): void {
  STATE.wmPaused = !STATE.wmPaused;
  syncManagedHotkeysRegistration();
  renderPersistentHUD();
  renderFrameTabBars();
  notifyToast(
    STATE.wmPaused
      ? `⏸ Window Management PAUSED & hotkeys disabled (${META_LABEL}+F12 to resume)`
      : '▶ Window Management RESUMED',
    1.8
  );
}

export function toggleHotkeysPassthrough(): void {
  STATE.hotkeysPassthrough = !STATE.hotkeysPassthrough;
  syncManagedHotkeysRegistration();
  renderPersistentHUD();
  renderFrameTabBars();
  notifyToast(
    STATE.hotkeysPassthrough
      ? `⌨ Hotkeys Passthrough ON (all ${META_LABEL} shortcuts passed to apps — ${ALTMETA_LABEL}+F12 to restore)`
      : '⌨ Hotkeys Passthrough OFF (NotionWM shortcuts active)',
    1.8
  );
}

export function adjustSplitOrScratchpad(axis: SplitDirection, delta: number): void {
  const ctx = getActiveTreeContext();
  const match = findNearestAncestorSplit(ctx.root, ctx.activeFrameId, axis);
  if (match) {
    match.split.ratio = Math.min(0.9, Math.max(0.1, (match.split.ratio || 0.5) + delta));
    applyLayout(ctx.screen, { forceResize: true, focusActive: false });
    return;
  }

  if (ctx.isScratchpad) {
    const box = ctx.screenState.scratchpad.box;
    if (axis === 'v') {
      box.w = Math.min(0.96, Math.max(0.3, box.w + delta));
      box.x = Math.max(0.02, (1 - box.w) / 2);
    } else {
      box.h = Math.min(0.96, Math.max(0.3, box.h + delta));
      box.y = Math.max(0.02, (1 - box.h) / 2);
    }
    applyLayout(ctx.screen, { forceResize: true, focusActive: false });
    return;
  }

  if (ctx.virtualMonitor) {
    const box = ctx.virtualMonitor.box;
    if (axis === 'v') {
      box.w = Math.min(1, Math.max(0.2, box.w + delta));
      if (box.x + box.w > 1) box.x = Math.max(0, 1 - box.w);
    } else {
      box.h = Math.min(1, Math.max(0.2, box.h + delta));
      if (box.y + box.h > 1) box.y = Math.max(0, 1 - box.h);
    }
    applyLayout(ctx.screen, { forceResize: true, focusActive: false });
  }
}

export function enterResizeMode(): void {
  if (STATE.resizeMode) {
    exitResizeMode();
    return;
  }
  STATE.resizeMode = true;
  const bindTemp = (key: string, mods: ModifierKey[], fn: () => void) => {
    const id = Key.on(key, mods, fn);
    if (id) STATE.resizeKeys.push(id);
  };

  const resizeOrFloat = (dir: CardinalDirection, axis: SplitDirection, delta: number) => {
    if (getFocusedFloatingWindow()) {
      hlwmResizeFloatingWindow(dir);
      return;
    }
    adjustSplitOrScratchpad(axis, delta);
  };

  bindTemp('left', [], () => resizeOrFloat('left', 'v', -CONFIG.RESIZE_STEP));
  bindTemp('right', [], () => resizeOrFloat('right', 'v', CONFIG.RESIZE_STEP));
  bindTemp('up', [], () => resizeOrFloat('up', 'h', -CONFIG.RESIZE_STEP));
  bindTemp('down', [], () => resizeOrFloat('down', 'h', CONFIG.RESIZE_STEP));
  bindTemp('h', [], () => resizeOrFloat('left', 'v', -CONFIG.RESIZE_STEP));
  bindTemp('l', [], () => resizeOrFloat('right', 'v', CONFIG.RESIZE_STEP));
  bindTemp('k', [], () => resizeOrFloat('up', 'h', -CONFIG.RESIZE_STEP));
  bindTemp('j', [], () => resizeOrFloat('down', 'h', CONFIG.RESIZE_STEP));

  // Shift+Arrows / Shift+HJKL in Resize Mode snaps a Virtual Monitor or floating window to edges/corners
  const shiftVmOrFloat = (dir: CardinalDirection) => {
    if (snapFocusedVirtualMonitorBox(dir)) return;
    hlwmShiftFloatingWindow(dir);
  };
  bindTemp('left', ['shift'], () => shiftVmOrFloat('left'));
  bindTemp('right', ['shift'], () => shiftVmOrFloat('right'));
  bindTemp('up', ['shift'], () => shiftVmOrFloat('up'));
  bindTemp('down', ['shift'], () => shiftVmOrFloat('down'));
  bindTemp('h', ['shift'], () => shiftVmOrFloat('left'));
  bindTemp('l', ['shift'], () => shiftVmOrFloat('right'));
  bindTemp('k', ['shift'], () => shiftVmOrFloat('up'));
  bindTemp('j', ['shift'], () => shiftVmOrFloat('down'));

  // Ctrl+Arrows / Ctrl+HJKL in Resize Mode resizes the focused Virtual Monitor box directly
  bindTemp('left', ['ctrl'], () => resizeFocusedVirtualMonitorBox('left'));
  bindTemp('right', ['ctrl'], () => resizeFocusedVirtualMonitorBox('right'));
  bindTemp('up', ['ctrl'], () => resizeFocusedVirtualMonitorBox('up'));
  bindTemp('down', ['ctrl'], () => resizeFocusedVirtualMonitorBox('down'));
  bindTemp('h', ['ctrl'], () => resizeFocusedVirtualMonitorBox('left'));
  bindTemp('l', ['ctrl'], () => resizeFocusedVirtualMonitorBox('right'));
  bindTemp('k', ['ctrl'], () => resizeFocusedVirtualMonitorBox('up'));
  bindTemp('j', ['ctrl'], () => resizeFocusedVirtualMonitorBox('down'));

  bindTemp('=', [], () => {
    if (resetFocusedFloatingWindow()) return;
    const ctx = getActiveTreeContext();
    let changed = false;
    const match = findNearestAncestorSplit(ctx.root, ctx.activeFrameId, null);
    if (match) {
      match.split.ratio = 0.5;
      changed = true;
    }
    if (ctx.isScratchpad) {
      ctx.screenState.scratchpad.box = { x: 0.14, y: 0.14, w: 0.72, h: 0.72 };
      changed = true;
    }
    if (ctx.virtualMonitor) {
      ctx.virtualMonitor.box = { x: 0.14, y: 0.14, w: 0.72, h: 0.72 };
      changed = true;
    }
    if (changed) {
      applyLayout(ctx.screen, { forceResize: true, focusActive: false });
    }
  });

  bindTemp('escape', [], exitResizeMode);
  bindTemp('return', [], exitResizeMode);

  renderPersistentHUD();
  const inVm = Boolean(getActiveTreeContext().virtualMonitor);
  notifyToast(
    inVm
      ? 'Resize Mode (VM): Arrows=split, Ctrl+Arrows=VM size, Shift+Arrows=snap, = reset, Esc exit'
      : 'Resize Mode: Arrows/HJKL resize split (= reset, Esc/Enter exit)',
    2.2
  );
}

export function exitResizeMode(): void {
  for (const id of STATE.resizeKeys) {
    Key.off(id);
  }
  STATE.resizeKeys = [];
  STATE.resizeMode = false;
  renderPersistentHUD();
}
