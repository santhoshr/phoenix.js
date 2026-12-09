import { ALTMETA_LABEL, CONFIG, KEY_CONFIG, META_LABEL, OFFSCREEN_ORIGIN } from './config';
import {
  centerFocusedFloatingWindow,
  getFocusedFloatingWindow,
  getFocusedPseudotiledWindow,
  hlwmNudgeFloatingWindow,
  hlwmResizeFloatingWindow,
  hlwmResizePseudotileWindow,
  hlwmShiftFloatingWindow,
  resetFocusedFloatingWindow,
  resetFocusedPseudotileWindow,
} from './herbstluftwm';
import { buildAsciiSplitMap, notifyToast, renderFrameTabBars, renderPersistentHUD } from './hud';
import { applyLayout } from './layout';
import { closeHelpOverlay, syncWindowKeybindings } from './prompts';
import { getActiveKeysInactiveForFocusedWindow } from './rules';
import {
  STATE,
  currentScreen,
  getActiveTreeContext,
  getScreenState,
  getVisibleWorkspaceIndices,
} from './state';
import { findNearestAncestorSplit, getLeafFrames } from './tree';
import {
  PHYSICAL_MONITOR_NODE_ID,
  commitMonitorDraft,
  createMonitorDraft,
  draftAdjustGap,
  draftAdjustPad,
  draftClearPad,
  draftCyclePadPreset,
  draftCycleSelection,
  draftEqualizeAll,
  draftExplode,
  draftFloatSelected,
  draftFocusDirection,
  draftRemoveSelected,
  draftResetSplit,
  draftResetToPhysicalOnly,
  draftResize,
  draftSplit,
  draftSwapDirection,
  draftToggleBindTagSelected,
  draftTogglePinSelected,
  isDraftNewId,
  resizeFocusedVirtualMonitorBox,
  snapFocusedVirtualMonitorBox,
  syncVirtualMonitorKeybindings,
} from './virtualMonitors';
import type { MonitorLayoutDraft } from './virtualMonitors';
import type { CardinalDirection, SplitDirection } from './types/wm';

let activeMonitorDraft: MonitorLayoutDraft | null = null;
let monitorDesignerModal: Modal | null = null;

/**
 * Unregisters (kh.disable()) all managed Alt+ / Alt+Shift+ hotkeys from Carbon whenever
 * either wmPaused (Alt+F12) OR hotkeysPassthrough (Alt+Shift+F12) is active, so macOS apps
 * receive 100% of Alt+ key combinations directly and Phoenix does zero hotkey processing.
 */
export function syncManagedHotkeysRegistration(): void {
  const isPausedOrPassthrough = STATE.wmPaused || STATE.hotkeysPassthrough;
  const isInputOpen = Boolean(STATE.promptModal || STATE.helpSearchModal);
  const shouldDisable = isPausedOrPassthrough || isInputOpen || STATE.monitorLayoutMode;

  if (isPausedOrPassthrough && STATE.resizeMode) {
    exitResizeMode();
  }
  if (isPausedOrPassthrough && STATE.monitorLayoutMode) {
    exitMonitorLayoutMode();
  }
  if (isPausedOrPassthrough && STATE.helpOpen) {
    closeHelpOverlay();
  }
  const inactiveForApp = !shouldDisable ? getActiveKeysInactiveForFocusedWindow() : null;
  for (const kh of STATE.managedKeys) {
    try {
      const tagged = kh as Key & { __spec?: string; __label?: string };
      const spec = tagged.__spec || '';
      const actionName = (tagged.__label || '').split(/\s+/)[0] || '';
      let disableThis = shouldDisable;
      if (!disableThis && inactiveForApp && inactiveForApp.mode !== 'none') {
        const isExempt =
          (Boolean(actionName) && inactiveForApp.exemptActions.has(actionName)) ||
          (Boolean(spec) && inactiveForApp.exemptSpecs.has(spec));
        if (!isExempt) {
          disableThis =
            inactiveForApp.mode === 'all' ||
            (inactiveForApp.mode === 'specs' && Boolean(spec) && inactiveForApp.disabledSpecs.has(spec));
        }
      }
      if (disableThis) {
        kh.disable();
      } else {
        kh.enable();
      }
    } catch (e) {}
  }
  syncVirtualMonitorKeybindings(false);
  syncWindowKeybindings(false);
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
  if (STATE.monitorLayoutMode) {
    exitMonitorLayoutMode();
  }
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
    if (getFocusedPseudotiledWindow()) {
      hlwmResizePseudotileWindow(dir);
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

  // Ctrl+Arrows / Ctrl+HJKL in Resize Mode: free-move (nudge) floating window, or resize focused VM box
  const ctrlResizeOrNudge = (dir: CardinalDirection) => {
    if (hlwmNudgeFloatingWindow(dir)) return;
    resizeFocusedVirtualMonitorBox(dir);
  };
  bindTemp('left', ['ctrl'], () => ctrlResizeOrNudge('left'));
  bindTemp('right', ['ctrl'], () => ctrlResizeOrNudge('right'));
  bindTemp('up', ['ctrl'], () => ctrlResizeOrNudge('up'));
  bindTemp('down', ['ctrl'], () => ctrlResizeOrNudge('down'));
  bindTemp('h', ['ctrl'], () => ctrlResizeOrNudge('left'));
  bindTemp('l', ['ctrl'], () => ctrlResizeOrNudge('right'));
  bindTemp('k', ['ctrl'], () => ctrlResizeOrNudge('up'));
  bindTemp('j', ['ctrl'], () => ctrlResizeOrNudge('down'));

  // c: Center focused floating window on screen (preserving current size)
  bindTemp('c', [], () => {
    centerFocusedFloatingWindow();
  });

  bindTemp('=', [], () => {
    if (resetFocusedFloatingWindow()) return;
    if (resetFocusedPseudotileWindow()) return;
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

function closeMonitorDesignerModal(): void {
  if (monitorDesignerModal) {
    try {
      monitorDesignerModal.origin = OFFSCREEN_ORIGIN;
      monitorDesignerModal.close();
    } catch (e) {}
    monitorDesignerModal = null;
  }
}

function renderMonitorDesignerHUD(scr?: Screen, statusNote?: string | null): void {
  const targetScr = scr || currentScreen();
  const ss = getScreenState(targetScr);
  if (!targetScr || !ss || !activeMonitorDraft) return;

  const draft = activeMonitorDraft;
  const unitBounds: Rectangle = { x: 0, y: 0, width: 1000, height: 1000 };
  const leaves = getLeafFrames(draft.root);
  const newCount = leaves.filter((l) => isDraftNewId(l.id)).length;
  const tiledLeafIds = new Set(leaves.map((l) => l.id));
  const overlappingVms = ss.virtualMonitors.filter(
    (v) => v.visible && !tiledLeafIds.has(v.id) && !draft.removedVmIds.has(v.id)
  );
  const freeWsCount = Math.max(
    0,
    ss.workspaces.length - getVisibleWorkspaceIndices(ss).size + draft.removedVmIds.size - newCount
  );

  const formatPadTag = (id: string): string => {
    const p = draft.pads[id];
    if (!p || (!p.top && !p.right && !p.bottom && !p.left)) return '';
    return `\npad ${p.top}/${p.right}/${p.bottom}/${p.left}`;
  };

  const map = buildAsciiSplitMap(
    draft.root,
    draft.selectedId,
    unitBounds,
    (f, isFocused, rect) => {
      const star = isFocused ? '*' : '';
      const pin = draft.pinnedIds.has(f.id) ? '[P]' : '';
      const bws = draft.boundWsById[f.id];
      const tagPin = bws !== undefined && bws !== null ? `[T${bws + 1}]` : '';
      const pct = `${Math.round(rect.width / 10)}×${Math.round(rect.height / 10)}%`;
      const padLine = formatPadTag(f.id);
      if (f.id === PHYSICAL_MONITOR_NODE_ID) {
        const wsName = ss.workspaces[ss.activeWsIndex]?.name || `WS ${ss.activeWsIndex + 1}`;
        return `${star}Physical\n${wsName}\n${pct}${padLine}`;
      }
      if (isDraftNewId(f.id)) {
        return `${star}${pin}${tagPin}+${f.id}\n(new VM)\n${pct}${padLine}`;
      }
      const vm = ss.virtualMonitors.find((v) => v.id === f.id);
      const vmName = vm ? vm.name : f.id;
      const wsName = vm ? ss.workspaces[vm.wsIndex]?.name || `WS ${vm.wsIndex + 1}` : '';
      return `${star}${pin}${tagPin}${vmName}\n${wsName}\n${pct}${padLine}`;
    },
    64,
    18
  );

  const selPad = draft.pads[draft.selectedId] || { top: 0, right: 0, bottom: 0, left: 0 };
  const statusParts = [
    `Tiles: ${leaves.length}`,
    newCount > 0 ? `Pending: +${newCount} VM` : 'Pending: none',
    `Gap: ${draft.gap}px`,
    `Pad(T/R/B/L): ${selPad.top}/${selPad.right}/${selPad.bottom}/${selPad.left}`,
    `Free WS: ${freeWsCount}`,
  ];

  const lines: string[] = [
    '─── ◫ Monitor Layout Designer (DRAFT — Enter: Apply │ Esc: Cancel) ───',
    statusNote ? `⚠ ${statusNote}` : statusParts.join('  │  '),
  ];
  if (overlappingVms.length > 0) {
    lines.push(`Overlapping (untouched): ${overlappingVms.map((v) => v.name).join(', ')}`);
  }
  lines.push(
    map,
    '  u : H-Split  │  o : V-Split  │  Space : Explode  │  r : Remove',
    '  HJKL/Arr : Focus  │  Shift+HJKL : Swap  │  Ctrl+HJKL : Resize  │  = : 50/50',
    '  Alt+HJKL : +Pad  │  Alt+Shift+HJKL : -Pad  │  Shift+p : Preset  │  ⌫ : Clear',
    '  [ / ] : Gap ±2px  │  p : Pin VM  │  t : Bind WS  │  f : Float  │  0 : Reset'
  );

  const text = lines.join('\n');
  if (!monitorDesignerModal) {
    const m = new Modal();
    m.appearance = 'dark';
    m.font = CONFIG.HUD_FONT;
    m.weight = 14;
    m.duration = 0;
    m.animationDuration = 0;
    m.hasShadow = true;
    m.textAlignment = 'left';
    m.text = text;
    const mf = m.frame();
    const vf = targetScr.visibleFrame();
    m.origin = {
      x: Math.round(vf.x + (vf.width - mf.width) / 2),
      y: Math.round(vf.y + (vf.height - mf.height) / 2),
    };
    m.show();
    monitorDesignerModal = m;
  } else {
    monitorDesignerModal.text = text;
    const mf = monitorDesignerModal.frame();
    const vf = targetScr.visibleFrame();
    monitorDesignerModal.origin = {
      x: Math.round(vf.x + (vf.width - mf.width) / 2),
      y: Math.round(vf.y + (vf.height - mf.height) / 2),
    };
  }
}

export function enterMonitorLayoutMode(): void {
  if (STATE.resizeMode) {
    exitResizeMode();
  }
  if (STATE.monitorLayoutMode) {
    // Pressing CTRL+META+F8 again cancels without applying
    exitMonitorLayoutMode(false);
    return;
  }

  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  activeMonitorDraft = createMonitorDraft(ss);
  STATE.monitorLayoutMode = true;
  syncManagedHotkeysRegistration();

  const bindTemp = (key: string, mods: ModifierKey[], fn: () => void) => {
    const id = Key.on(key, mods, fn);
    if (id) STATE.monitorLayoutKeys.push(id);
  };

  const runDraft = (fn: (d: MonitorLayoutDraft) => string | boolean | null | void) => {
    if (!activeMonitorDraft) return;
    const res = fn(activeMonitorDraft);
    renderMonitorDesignerHUD(scr, typeof res === 'string' ? res : null);
  };

  // Focus draft tiles (hlwm: h/j/k/l, Arrows, Tab)
  bindTemp('h', [], () => runDraft((d) => draftFocusDirection(d, 'left')));
  bindTemp('j', [], () => runDraft((d) => draftFocusDirection(d, 'down')));
  bindTemp('k', [], () => runDraft((d) => draftFocusDirection(d, 'up')));
  bindTemp('l', [], () => runDraft((d) => draftFocusDirection(d, 'right')));
  bindTemp('left', [], () => runDraft((d) => draftFocusDirection(d, 'left')));
  bindTemp('down', [], () => runDraft((d) => draftFocusDirection(d, 'down')));
  bindTemp('up', [], () => runDraft((d) => draftFocusDirection(d, 'up')));
  bindTemp('right', [], () => runDraft((d) => draftFocusDirection(d, 'right')));
  bindTemp('tab', [], () => runDraft((d) => draftCycleSelection(d, 1)));
  bindTemp('tab', ['shift'], () => runDraft((d) => draftCycleSelection(d, -1)));

  // Swap draft tiles (hlwm: Shift+h/j/k/l, Shift+Arrows)
  bindTemp('h', ['shift'], () => runDraft((d) => draftSwapDirection(d, 'left')));
  bindTemp('j', ['shift'], () => runDraft((d) => draftSwapDirection(d, 'down')));
  bindTemp('k', ['shift'], () => runDraft((d) => draftSwapDirection(d, 'up')));
  bindTemp('l', ['shift'], () => runDraft((d) => draftSwapDirection(d, 'right')));
  bindTemp('left', ['shift'], () => runDraft((d) => draftSwapDirection(d, 'left')));
  bindTemp('down', ['shift'], () => runDraft((d) => draftSwapDirection(d, 'down')));
  bindTemp('up', ['shift'], () => runDraft((d) => draftSwapDirection(d, 'up')));
  bindTemp('right', ['shift'], () => runDraft((d) => draftSwapDirection(d, 'right')));

  // Resize draft split boundaries (hlwm: Ctrl+h/j/k/l, Ctrl+Arrows, = 50/50)
  bindTemp('h', ['ctrl'], () => runDraft((d) => draftResize(d, 'left')));
  bindTemp('j', ['ctrl'], () => runDraft((d) => draftResize(d, 'down')));
  bindTemp('k', ['ctrl'], () => runDraft((d) => draftResize(d, 'up')));
  bindTemp('l', ['ctrl'], () => runDraft((d) => draftResize(d, 'right')));
  bindTemp('left', ['ctrl'], () => runDraft((d) => draftResize(d, 'left')));
  bindTemp('down', ['ctrl'], () => runDraft((d) => draftResize(d, 'down')));
  bindTemp('up', ['ctrl'], () => runDraft((d) => draftResize(d, 'up')));
  bindTemp('right', ['ctrl'], () => runDraft((d) => draftResize(d, 'right')));
  bindTemp('=', [], () => runDraft((d) => draftResetSplit(d)));
  bindTemp('=', ['shift'], () => runDraft((d) => draftEqualizeAll(d)));

  // Split, Explode, Remove (u=bottom, o=right, Space=explode, r=remove)
  bindTemp('u', [], () => runDraft((d) => draftSplit(d, 'h')));
  bindTemp('o', [], () => runDraft((d) => draftSplit(d, 'v')));
  bindTemp('space', [], () => runDraft((d) => draftExplode(d)));
  bindTemp('r', [], () => runDraft((d) => draftRemoveSelected(d)));
  bindTemp('p', [], () => runDraft((d) => draftTogglePinSelected(d)));
  bindTemp('t', [], () => runDraft((d) => draftToggleBindTagSelected(d, ss.activeWsIndex, ss)));
  bindTemp('p', ['shift'], () => runDraft((d) => draftCyclePadPreset(d)));
  bindTemp('delete', [], () => runDraft((d) => draftClearPad(d)));
  bindTemp('f', [], () => runDraft((d) => draftFloatSelected(d)));
  bindTemp('0', [], () => runDraft((d) => draftResetToPhysicalOnly(d)));

  // Gap adjustment: [ / ] (±2px)
  bindTemp('[', [], () => runDraft((d) => draftAdjustGap(d, -2)));
  bindTemp(']', [], () => runDraft((d) => draftAdjustGap(d, 2)));

  // Per-monitor padding: Alt+HJKL/Arrows (+12px), Alt+Shift+HJKL/Arrows (-12px)
  bindTemp('h', ['alt'], () => runDraft((d) => draftAdjustPad(d, 'left', 12)));
  bindTemp('j', ['alt'], () => runDraft((d) => draftAdjustPad(d, 'bottom', 12)));
  bindTemp('k', ['alt'], () => runDraft((d) => draftAdjustPad(d, 'top', 12)));
  bindTemp('l', ['alt'], () => runDraft((d) => draftAdjustPad(d, 'right', 12)));
  bindTemp('left', ['alt'], () => runDraft((d) => draftAdjustPad(d, 'left', 12)));
  bindTemp('down', ['alt'], () => runDraft((d) => draftAdjustPad(d, 'bottom', 12)));
  bindTemp('up', ['alt'], () => runDraft((d) => draftAdjustPad(d, 'top', 12)));
  bindTemp('right', ['alt'], () => runDraft((d) => draftAdjustPad(d, 'right', 12)));
  bindTemp('h', ['alt', 'shift'], () => runDraft((d) => draftAdjustPad(d, 'left', -12)));
  bindTemp('j', ['alt', 'shift'], () => runDraft((d) => draftAdjustPad(d, 'bottom', -12)));
  bindTemp('k', ['alt', 'shift'], () => runDraft((d) => draftAdjustPad(d, 'top', -12)));
  bindTemp('l', ['alt', 'shift'], () => runDraft((d) => draftAdjustPad(d, 'right', -12)));
  bindTemp('left', ['alt', 'shift'], () => runDraft((d) => draftAdjustPad(d, 'left', -12)));
  bindTemp('down', ['alt', 'shift'], () => runDraft((d) => draftAdjustPad(d, 'bottom', -12)));
  bindTemp('up', ['alt', 'shift'], () => runDraft((d) => draftAdjustPad(d, 'top', -12)));
  bindTemp('right', ['alt', 'shift'], () => runDraft((d) => draftAdjustPad(d, 'right', -12)));

  // Cancel vs Commit
  bindTemp('escape', [], () => exitMonitorLayoutMode(false));
  bindTemp('f8', ['ctrl', ...KEY_CONFIG.META], () => exitMonitorLayoutMode(false));
  bindTemp('return', [], () => exitMonitorLayoutMode(true));
  bindTemp('keypadEnter', [], () => exitMonitorLayoutMode(true));

  renderPersistentHUD(scr);
  renderMonitorDesignerHUD(scr);
}

export function exitMonitorLayoutMode(applyChanges = false): void {
  const scr = currentScreen();
  const draftToCommit = applyChanges ? activeMonitorDraft : null;

  for (const id of STATE.monitorLayoutKeys) {
    Key.off(id);
  }
  STATE.monitorLayoutKeys = [];
  STATE.monitorLayoutMode = false;
  syncManagedHotkeysRegistration();
  activeMonitorDraft = null;
  closeMonitorDesignerModal();

  if (draftToCommit) {
    commitMonitorDraft(draftToCommit, scr);
  } else {
    renderPersistentHUD(scr);
  }
}
