import { copyText, launchNewTerminal, quitHost, runShell, setSystemTheme, shellPromptTitle } from './platform';
import type { SystemThemeMode } from './platform';
import { applyDebugCommand, buildDebugReport } from './debug';
import {
  findPreviousTabInCurrentContext,
  getActiveContextWindow,
  getCurrentActiveTabHash,
  resolveActiveActionFrame,
} from './actions';
import { ALTMETA_LABEL, CONFIG, META_LABEL, OFFSCREEN_ORIGIN } from './config';
import { hlwmMoveFocusedWindowToWorkspace, unminimizeWindowByHash } from './herbstluftwm';
import { notifyToast, renderFrameTabBars, renderPersistentHUD } from './hud';
import {
  KEYBIND_ACTIONS,
  NAV_ACTION_NAMES,
  NON_REPEATABLE_ACTION_NAMES,
  applyKeyOverrideCommand,
  applyMetaCommand,
  getActionDefaultKeys,
  getActiveKeysForAction,
  getAdditionalKeysForAction,
  recordLastExecutedAction,
  recordLastNavAction,
  registerAllKeybindings,
} from './keybindings';
import { applyLayout, focusWindowReliably } from './layout';
import { syncManagedHotkeysRegistration } from './modes';
import { DYNAMIC_THEME_SOURCES, FNWM_THEME_NAMES, HLWM_THEME_NAMES } from './themes';
import { resetUserPrefs, saveUserPrefs } from './userPrefs';
import {
  restoreAndLaunchWindowAssignments,
  restoreSavedLayout,
  restoreSavedVirtualMonitors,
  restoreWindowAssignments,
} from './persistence';
import {
  ALL_RULE_ACTION_KEYS,
  ALL_WS_RULE_ACTION_KEYS,
  RULE_ACTION_CLI_NAMES,
  applyRulesToOpenWindows,
  doesRuleMatchInfo,
  executeRuleCommand,
  executeUnruleCommand,
  formatRuleActions,
  formatRuleMatch,
  formatWorkspaceRuleActions,
  getCurrentWindowInfo,
  getCurrentWorkspaceRuleInfo,
  isWorkspaceRuleInput,
  isWorkspaceUnruleInput,
  parseRuleArgs,
  parseUnruleArgs,
  parseWorkspaceRuleArgs,
  parseWorkspaceUnruleArgs,
  resolveTargetRuleIndices,
  resolveTargetWorkspaceRuleIndices,
  setRulesAutoApply,
  unapplyRulesFromOpenWindows,
} from './rules';
import type { CurrentWindowInfo } from './rules';
import {
  STATE,
  currentScreen,
  getActiveTreeContext,
  getFocusedVirtualMonitor,
  getScreenState,
  isVirtualMonitorActiveForCurrentWs,
  nowMs,
  recordWindowFocus,
  setEventGuard,
} from './state';
import { findFrameById, getLeafFrames, normalizeFrameTabsAndScroll } from './tree';
import {
  bindVirtualMonitorToWorkspace,
  clearVirtualMonitorKeybinds,
  createVirtualMonitor,
  findVirtualMonitorByQuery,
  focusPhysicalMonitor,
  focusVirtualMonitor,
  formatVmKeybindsSummary,
  hideVirtualMonitor,
  parseVimKeySpec,
  removeVirtualMonitor,
  renameVirtualMonitor,
  setVirtualMonitorKeybind,
  setVirtualMonitorPosition,
  setVirtualMonitorSize,
  toggleFocusBetweenPhysicalAndLastVM,
  togglePinVirtualMonitor,
} from './virtualMonitors';
import {
  attachWindowToFrame,
  attachWindowToTargetContainer,
  findWindowLocation,
  getWindowShortName,
  safeWindowTitle,
} from './windows';
import {
  createDynamicWorkspace,
  focusFullScreenTarget,
  formatWorkspaceDisplayName,
  getFullScreenTargetsForScreen,
  recordFullScreenSpace,
  recordSpaceTransition,
  removeDynamicWorkspace,
  switchToPreviousWorkspaceOrFullScreen,
  switchToWorkspace,
} from './workspaces';
import type { InputPromptOptions } from './types/wm';

let activePromptKind: string | null = null;
let promptSubModal: Modal | null = null;
let promptPriorWin: Window | null = null;
let lastPanelOpenedAt = 0;

function preserveArmedEmptyFrameOnModalClose(): boolean {
  if (!STATE.armedEmptyFrame) return false;
  // Closing a focusable input/help modal causes the OS to auto-focus the prior
  // client window (originWinHash). Refresh the armed timestamp and guard
  // windowDidFocus/appDidActivate so that OS focus-return does not clear
  // armedEmptyFrame or pull activeFrameId back to the previous split.
  STATE.armedEmptyFrame.timestamp = nowMs();
  setEventGuard(350);
  return true;
}

function restoreFocusToWindow(win: Window | null | undefined): void {
  if (preserveArmedEmptyFrameOnModalClose()) return;
  const target = win || getActiveContextWindow();
  if (!target) return;
  try {
    setEventGuard(180);
    focusWindowReliably(target);
  } catch (e) {}
}

export function clearPromptKeys(): void {
  for (const id of STATE.promptKeys) {
    try {
      Key.off(id);
    } catch (e) {}
  }
  STATE.promptKeys = [];
}

function closePromptSubModal(): void {
  if (promptSubModal) {
    try {
      promptSubModal.origin = OFFSCREEN_ORIGIN;
      promptSubModal.close();
    } catch (e) {}
    promptSubModal = null;
  }
}

export function closeActiveInputPrompt(restoreFocus = false): void {
  clearPromptKeys();
  activePromptKind = null;
  closePromptSubModal();
  const prior = promptPriorWin;
  promptPriorWin = null;
  if (STATE.promptModal) {
    preserveArmedEmptyFrameOnModalClose();
    try {
      STATE.promptModal.origin = OFFSCREEN_ORIGIN;
      STATE.promptModal.close();
    } catch (e) {}
    STATE.promptModal = null;
    syncManagedHotkeysRegistration();
    if (restoreFocus) {
      restoreFocusToWindow(prior);
    }
  }
}

export function dismissOpenPanelsOnFocusLoss(): void {
  if (nowMs() - lastPanelOpenedAt < 250) return;
  if (STATE.promptModal) {
    closeActiveInputPrompt(false);
  }
  if (STATE.helpOpen || STATE.helpSearchModal) {
    closeHelpOverlay(false);
  }
}

export function openInputPrompt(
  placeholder: string,
  onCommit: (value: string, action?: string) => void,
  options?: InputPromptOptions
): void {
  const opts = options || {};
  closeActiveInputPrompt(false);
  const scr = currentScreen();
  if (!scr) return;
  const savedPriorWin = getActiveContextWindow() || null;
  promptPriorWin = savedPriorWin;
  const vf = scr.visibleFrame();
  const m = new Modal();
  m.appearance = 'dark';
  m.font = CONFIG.HUD_FONT;
  m.weight = 16;
  m.animationDuration = 0;
  m.isInput = true;
  m.inputPlaceholder = placeholder;

  const mf = m.frame();
  const promptY = opts.renderSubPanel
    ? Math.round(vf.y + vf.height * 0.8 - mf.height)
    : Math.round(vf.y + vf.height * 0.65);

  const updateSubPanel = (query: string) => {
    if (!opts.renderSubPanel) return;
    const text = opts.renderSubPanel(query);
    if (!text) {
      closePromptSubModal();
      return;
    }
    if (!promptSubModal) {
      const sm = new Modal();
      sm.appearance = 'dark';
      sm.font = CONFIG.HUD_FONT;
      sm.weight = 12;
      sm.duration = 0;
      sm.animationDuration = 0;
      sm.hasShadow = true;
      sm.textAlignment = 'left';
      sm.text = text;
      const sf = sm.frame();
      sm.origin = {
        x: Math.round(vf.x + (vf.width - sf.width) / 2),
        y: Math.max(Math.round(vf.y + 16), Math.round(promptY - sf.height - 10)),
      };
      sm.show();
      promptSubModal = sm;
    } else {
      promptSubModal.text = text;
      const sf = promptSubModal.frame();
      promptSubModal.origin = {
        x: Math.round(vf.x + (vf.width - sf.width) / 2),
        y: Math.max(Math.round(vf.y + 16), Math.round(promptY - sf.height - 10)),
      };
    }
  };

  let currentValue = '';
  let settled = false;
  let programmaticUpdate = false;
  const userEditListeners: Array<(value: string) => void> = [];
  const finish = (shouldCommit: boolean, value: string, action?: string, skipRestore = false) => {
    if (settled) return;
    settled = true;
    clearPromptKeys();
    closePromptSubModal();
    const prior = promptPriorWin || savedPriorWin;
    promptPriorWin = null;
    preserveArmedEmptyFrameOnModalClose();
    try {
      m.origin = OFFSCREEN_ORIGIN;
      m.close();
    } catch (e) {}
    if (STATE.promptModal === m) {
      STATE.promptModal = null;
      activePromptKind = null;
      syncManagedHotkeysRegistration();
    }
    if (!shouldCommit) {
      if (!skipRestore) {
        restoreFocusToWindow(prior);
      }
      return;
    }
    const trimmed = String(value || '').trim();
    if (trimmed.length > 0) {
      onCommit(trimmed, action);
    } else if (opts.allowEmptyCommit) {
      onCommit('', action);
    }
    // If onCommit did not open another panel or focus another app, return focus from Phoenix
    if (!STATE.promptModal && !STATE.helpOpen && !STATE.helpSearchModal) {
      try {
        const front = App.focused();
        if (!front || front.bundleIdentifier() === 'org.khirviko.Phoenix') {
          restoreFocusToWindow(prior);
        }
      } catch (e) {}
    }
  };

  const setInputText = (next: string) => {
    programmaticUpdate = true;
    currentValue = next;
    try {
      m.text = next;
    } catch (e) {}
    programmaticUpdate = false;
    updateSubPanel(currentValue);
  };

  m.textDidChange = (value: string) => {
    currentValue = String(value || '');
    if (!programmaticUpdate) {
      for (const cb of userEditListeners) cb(currentValue);
    }
    updateSubPanel(currentValue);
  };
  m.textDidCommit = (value: string, action?: string) => {
    const val = value !== undefined && value !== null ? String(value) : currentValue;
    const isCancel = action === 'cancel' || action === 'other';
    finish(!isCancel, val, action || 'return');
  };

  const bindPromptTemp = (key: string, mods: ModifierKey[], fn: () => void) => {
    const id = Key.on(key, mods, fn);
    STATE.promptKeys.push(id);
  };
  bindPromptTemp('escape', [], () => finish(false, '', 'cancel'));
  if (opts.allowEmptyCommit) {
    if (!opts.customTab) {
      bindPromptTemp('tab', [], () => finish(true, currentValue, 'tab'));
    }
    bindPromptTemp('return', [], () => finish(true, currentValue, 'return'));
    bindPromptTemp('keypadEnter', [], () => finish(true, currentValue, 'return'));
  }
  if (opts.onSetup) {
    opts.onSetup({
      getText: () => currentValue,
      setText: setInputText,
      bindKey: bindPromptTemp,
      onUserEdit: (cb) => userEditListeners.push(cb),
      commit: (action?: string) => finish(true, currentValue, action || 'return'),
    });
  }

  m.origin = {
    x: Math.round(vf.x + (vf.width - mf.width) / 2),
    y: promptY,
  };
  lastPanelOpenedAt = nowMs();
  m.show();
  updateSubPanel('');
  m.focus();
  STATE.promptModal = m;
  activePromptKind = opts.kind || null;
  syncManagedHotkeysRegistration();

  if (opts.doubleTapKeys && opts.onDoubleTap) {
    const onDoubleTap = opts.onDoubleTap;
    for (const dt of opts.doubleTapKeys) {
      bindPromptTemp(dt.key, dt.mods, () => {
        finish(false, '', 'cancel', true);
        onDoubleTap();
      });
    }
  }
}

function focusWindowByHash(h: number): boolean {
  const meta = STATE.windows[h];
  if (!meta || !meta.win) return false;

  // If the window is currently minimized, unminimize it into its original frame first
  if (STATE.minimized.some((m) => m.hash === h)) {
    if (unminimizeWindowByHash(h)) {
      recordWindowFocus(h);
      return true;
    }
  }

  const loc = findWindowLocation(h);
  if (loc && (loc.type === 'workspace' || (loc.type === 'floating_frame' && !loc.isScratchpad)) && loc.workspace) {
    const matchingVm = loc.screenState.virtualMonitors.find(
      (v) => (v.visible || v.pinned) && v.wsIndex === loc.workspace!.index
    );
    if (matchingVm) {
      matchingVm.visible = true;
      if (
        matchingVm.boundWsIndex !== undefined &&
        matchingVm.boundWsIndex !== null &&
        matchingVm.boundWsIndex !== loc.screenState.activeWsIndex
      ) {
        loc.screenState.prevWsIndex = loc.screenState.activeWsIndex;
        loc.screenState.activeWsIndex = matchingVm.boundWsIndex;
      }
      loc.screenState.activeVirtualMonitorId = matchingVm.id;
      loc.screenState.lastVirtualMonitorId = matchingVm.id;
    } else {
      const prevWsIdx = loc.screenState.activeWsIndex;
      if (prevWsIdx !== loc.workspace.index) {
        loc.screenState.prevWsIndex = prevWsIdx;
      }
      loc.screenState.activeWsIndex = loc.workspace.index;
      loc.screenState.activeVirtualMonitorId = null;
      recordSpaceTransition(
        loc.screenState,
        { type: 'workspace', wsIndex: prevWsIdx },
        { type: 'workspace', wsIndex: loc.workspace.index }
      );
    }
    if (loc.type === 'workspace') {
      loc.workspace.activeFrameId = loc.frame.id;
      loc.workspace.activeFloatingFrameId = null;
    } else {
      loc.workspace.activeFloatingFrameId = loc.frame.id;
    }
    loc.frame.activeTab = loc.tabIndex;
    normalizeFrameTabsAndScroll(loc.frame);
    loc.screenState.scratchpad.focused = false;
    recordWindowFocus(h);
    const targetScr =
      Screen.all().find((s) => s.identifier() === loc.screenState.screenId) || currentScreen();
    applyLayout(targetScr, { forceResize: true, raiseActive: true, focusActive: true });
    return true;
  }
  if (loc && (loc.type === 'scratchpad' || (loc.type === 'floating_frame' && loc.isScratchpad))) {
    loc.screenState.scratchpad.visible = true;
    loc.screenState.scratchpad.focused = true;
    if (loc.type === 'scratchpad') {
      loc.screenState.scratchpad.activeFrameId = loc.frame.id;
      loc.screenState.scratchpad.activeFloatingFrameId = null;
    } else {
      loc.screenState.scratchpad.activeFloatingFrameId = loc.frame.id;
    }
    loc.frame.activeTab = loc.tabIndex;
    normalizeFrameTabsAndScroll(loc.frame);
    recordWindowFocus(h);
    const targetScr =
      Screen.all().find((s) => s.identifier() === loc.screenState.screenId) || currentScreen();
    applyLayout(targetScr, { forceResize: true, raiseActive: true, focusActive: true });
    return true;
  }

  recordWindowFocus(h);
  try {
    meta.win.focus();
    meta.win.raise();
  } catch (e) {}
  return true;
}

export function switchToLastWindowInCurrentSpace(): boolean {
  const scr = currentScreen();
  if (!scr) return false;
  const curCtx = getActiveTreeContext(scr);
  const curActiveHash = getCurrentActiveTabHash(curCtx);
  if (curActiveHash) recordWindowFocus(curActiveHash);

  // 1. Most recently focused previous window within the current workspace / scratchpad
  const prevLoc = findPreviousTabInCurrentContext(curCtx, curActiveHash);
  if (prevLoc) {
    const targetHash = prevLoc.frame.tabs[prevLoc.tabIndex];
    if (targetHash && focusWindowByHash(targetHash)) return true;
  }

  // 2. Fallback: any other window in the active frame or another frame in the current workspace / scratchpad
  const activeFrame = findFrameById(curCtx.root, curCtx.activeFrameId);
  if (activeFrame) {
    for (const h of activeFrame.tabs) {
      if (h !== curActiveHash && STATE.windows[h] && STATE.windows[h].win) {
        if (focusWindowByHash(h)) return true;
      }
    }
  }
  for (const f of getLeafFrames(curCtx.root)) {
    for (const h of f.tabs) {
      if (h !== curActiveHash && STATE.windows[h] && STATE.windows[h].win) {
        if (focusWindowByHash(h)) return true;
      }
    }
  }
  return false;
}

function isWorkspaceInHiddenVm(ss: NonNullable<ReturnType<typeof getScreenState>>, wsIndex: number): boolean {
  return ss.virtualMonitors.some((v) => !v.visible && v.wsIndex === wsIndex);
}

export function switchToPreviousTabInOtherWorkspace(): boolean {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return false;

  const curSid = ss.screenId;
  const curCtx = getActiveTreeContext(scr);
  const curWsIdx = curCtx.workspace ? curCtx.workspace.index : ss.activeWsIndex;

  // Record currently active tab before switching away so repeated Tab alternates back
  const curActiveHash = getCurrentActiveTabHash(curCtx);
  if (curActiveHash) recordWindowFocus(curActiveHash);

  // 1. Search global MRU focus history for the most recently focused tab in ANOTHER workspace
  //    (skipping workspaces owned by hidden Virtual Monitors)
  for (const h of STATE.focusHistory) {
    if (!STATE.windows[h] || !STATE.windows[h].win) continue;
    if (STATE.fullScreenWinHashes.has(h)) continue;
    const loc = findWindowLocation(h);
    if (!loc || loc.type !== 'workspace') continue;
    if (loc.screenState.screenId === curSid && loc.workspace.index === curWsIdx) continue;
    if (isWorkspaceInHiddenVm(loc.screenState, loc.workspace.index)) continue;

    if (focusWindowByHash(h)) return true;
  }

  // 2. Fallback: previous workspace on this screen (if non-empty), or any other non-empty workspace
  const candidateWsIndices: number[] = [];
  if (ss.prevWsIndex !== null && ss.prevWsIndex !== curWsIdx) {
    candidateWsIndices.push(ss.prevWsIndex);
  }
  for (let i = 0; i < ss.workspaces.length; i++) {
    if (i !== curWsIdx && !candidateWsIndices.includes(i)) {
      candidateWsIndices.push(i);
    }
  }
  for (const wsIdx of candidateWsIndices) {
    if (isWorkspaceInHiddenVm(ss, wsIdx)) continue;
    const ws = ss.workspaces[wsIdx];
    if (!ws) continue;
    const activeFrame = findFrameById(ws.root, ws.activeFrameId);
    const frameWithTab =
      (activeFrame && activeFrame.tabs.length > 0 ? activeFrame : null) ||
      getLeafFrames(ws.root).find((f) => f.tabs.length > 0);
    if (frameWithTab) {
      normalizeFrameTabsAndScroll(frameWithTab);
      const targetHash = frameWithTab.tabs[frameWithTab.activeTab];
      if (targetHash && focusWindowByHash(targetHash)) return true;
    }
  }

  // 3. No window in another workspace found: fall back to last window in current space/frame
  if (switchToLastWindowInCurrentSpace()) {
    return true;
  }

  notifyToast('No previous window found', 1.4);
  return false;
}

export function switchToAnyLastWindow(): boolean {
  const scr = currentScreen();
  if (!scr) return false;
  const curCtx = getActiveTreeContext(scr);
  const curActiveHash = getCurrentActiveTabHash(curCtx);
  if (curActiveHash) recordWindowFocus(curActiveHash);

  // 1. Jump to the most recently focused previous window anywhere (frame, current WS, scratchpad, or other WS)
  for (const h of STATE.focusHistory) {
    if (h === curActiveHash) continue;
    if (!STATE.windows[h] || !STATE.windows[h].win) continue;
    if (STATE.fullScreenWinHashes.has(h)) continue;
    if (focusWindowByHash(h)) return true;
  }

  // 2. Fallback: try current space, then other workspace
  if (switchToLastWindowInCurrentSpace()) return true;
  if (switchToPreviousTabInOtherWorkspace()) return true;

  notifyToast('No previous window found', 1.4);
  return false;
}

export function queryGoToWindow(): void {
  // Pressing META+G again while the Go-to-window prompt is open jumps to any last window (same frame/WS or other WS)
  if (STATE.promptModal && activePromptKind === 'goto') {
    closeActiveInputPrompt();
    switchToAnyLastWindow();
    return;
  }

  openInputPrompt(
    `Go to window (Enter: last in WS | Tab: other WS | ${META_LABEL}+G: any last):`,
    (query, action) => {
      if (!query) {
        if (action === 'tab') {
          switchToPreviousTabInOtherWorkspace();
        } else if (!switchToLastWindowInCurrentSpace()) {
          notifyToast('No previous window in current workspace', 1.4);
        }
        return;
      }
      const q = query.toLowerCase();
      for (const hStr of Object.keys(STATE.windows)) {
        const h = Number(hStr);
        const meta = STATE.windows[h];
        if (!meta || !meta.win) continue;
        const hay = `${meta.appName} ${safeWindowTitle(meta.win)}`.toLowerCase();
        if (hay.includes(q)) {
          const curCtx = getActiveTreeContext();
          const curHash = getCurrentActiveTabHash(curCtx);
          if (curHash) recordWindowFocus(curHash);
          focusWindowByHash(h);
          return;
        }
      }
      notifyToast(`No window matching "${query}"`, 1.5);
    },
    {
      allowEmptyCommit: true,
      kind: 'goto',
      doubleTapKeys: getActiveKeysForAction('goto', 'g', CONFIG.MOD),
      onDoubleTap: () => switchToAnyLastWindow(),
    }
  );
}

export function queryPullWindowToActiveFrame(): void {
  const initialCtx = getActiveTreeContext();
  const initialTarget = resolveActiveActionFrame(initialCtx);
  const preFocusedFloatHash = initialTarget && initialTarget.isFloating
    ? initialTarget.frame.tabs[initialTarget.frame.activeTab] || null
    : null;
  openInputPrompt(
    initialTarget && initialTarget.isFloating
      ? `Pull window into floating frame ${initialTarget.frame.id} (name/title):`
      : `Pull window into ${initialTarget ? initialTarget.frame.id : 'active frame'} (name/title):`,
    (query) => {
      const q = query.toLowerCase();
      const ctx = getActiveTreeContext();
      const targetFrame =
        (initialTarget && initialTarget.isFloating && initialTarget.frame.tabs.length > 0
          ? initialTarget.frame
          : findFrameById(ctx.root, ctx.activeFrameId)) || getLeafFrames(ctx.root)[0];
      if (!targetFrame) return;

      let matchedHash: number | null = null;
      let fallbackHash: number | null = null;

      for (const hStr of Object.keys(STATE.windows)) {
        const h = Number(hStr);
        if (STATE.fullScreenWinHashes.has(h)) continue;
        const meta = STATE.windows[h];
        if (!meta || !meta.win) continue;
        const hay = `${meta.appName} ${safeWindowTitle(meta.win)}`.toLowerCase();
        if (!hay.includes(q)) continue;

        if (!targetFrame.tabs.includes(h)) {
          matchedHash = h;
          break;
        }
        if (fallbackHash === null) {
          fallbackHash = h;
        }
      }

      const h = matchedHash !== null ? matchedHash : fallbackHash;
      if (h === null) {
        notifyToast(`No window matching "${query}"`, 1.5);
        return;
      }

      const meta = STATE.windows[h];
      if (!meta || !meta.win) return;

      const curHash = preFocusedFloatHash || getCurrentActiveTabHash(ctx);
      if (curHash && curHash !== h) recordWindowFocus(curHash);

      const prevLoc = findWindowLocation(h);
      const sourceFrame =
        prevLoc && prevLoc.type !== 'floating' && prevLoc.frame.id !== targetFrame.id
          ? prevLoc.frame
          : null;

      const container = ctx.isScratchpad ? ctx.screenState.scratchpad : ctx.workspace;
      if (STATE.fakeNotionWM && !targetFrame.isFloating && container && container.floating) {
        const dest = attachWindowToTargetContainer(meta.win, container, ctx.bounds);
        recordWindowFocus(h);
        if (sourceFrame) {
          normalizeFrameTabsAndScroll(sourceFrame);
          for (const sh of sourceFrame.tabs) {
            if (STATE.windows[sh]) STATE.windows[sh].lastAppliedRect = null;
          }
        }
        applyLayout(ctx.screen, {
          forceResize: true,
          raiseAll: true,
          raiseActive: true,
          focusActive: true,
        });
        notifyToast(`Moved ${getWindowShortName(h).slice(0, 18)} → ${dest ? dest.id : 'floating'}`, 1.2);
        return;
      }

      attachWindowToFrame(meta.win, targetFrame);
      if (!targetFrame.isFloating) {
        ctx.activeFrameId = targetFrame.id;
        ctx.activeFloatingFrameId = null;
      } else {
        ctx.activeFloatingFrameId = targetFrame.id;
      }
      recordWindowFocus(h);

      if (sourceFrame) {
        normalizeFrameTabsAndScroll(sourceFrame);
        for (const sh of sourceFrame.tabs) {
          if (STATE.windows[sh]) STATE.windows[sh].lastAppliedRect = null;
        }
      }

      applyLayout(ctx.screen, {
        forceResize: true,
        raiseAll: true,
        raiseActive: true,
        focusActive: true,
      });
      notifyToast(`Moved ${getWindowShortName(h).slice(0, 18)} → ${targetFrame.id}`, 1.2);
    },
    { kind: 'pull' }
  );
}

function buildSendToWorkspacePanel(query: string): string {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  const q = (query || '').trim().toLowerCase();
  const lines: string[] = ['─── Target Workspaces (number, name, or VM name) ───'];

  if (ss) {
    const focusedVm = getFocusedVirtualMonitor(ss);
    const activeWsIdx = focusedVm ? focusedVm.wsIndex : ss.activeWsIndex;
    let shown = 0;

    for (const ws of ss.workspaces) {
      const num = ws.index + 1;
      const winCount = getLeafFrames(ws.root).reduce((sum, f) => sum + f.tabs.length, 0);
      const vmOwner = ss.virtualMonitors.find((v) => v.wsIndex === ws.index);
      const isActive = ws.index === activeWsIdx;
      const marker = isActive ? '▶' : ' ';
      const tag = vmOwner
        ? ` [${vmOwner.name}${vmOwner.visible ? '' : ':hidden'}]`
        : ws.index === ss.activeWsIndex
        ? ' [Physical]'
        : '';
      const entry = `${marker} ${String(num).padStart(2, ' ')} │ ${ws.name} (${winCount} win)${tag}`;
      if (!q || entry.toLowerCase().includes(q) || String(num) === q) {
        lines.push(entry);
        shown++;
      }
    }

    if (shown === 0) {
      lines.push(`  (No workspace or VM matching "${query.trim()}")`);
    }
  }

  return lines.join('\n');
}

export function querySendWindowToWorkspace(): void {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return;

  const win = getActiveContextWindow();
  if (!win) {
    notifyToast('No active window to send', 1.2);
    return;
  }
  const winHash = Number(win.hash()) || 0;
  const winLabel = winHash && STATE.windows[winHash]
    ? getWindowShortName(winHash).slice(0, 18)
    : safeWindowTitle(win).slice(0, 18) || 'Window';

  openInputPrompt(
    `Send "${winLabel}" → WS (1-${ss.workspaces.length}, name, VM — Enter: prev WS):`,
    (val) => {
      const curScr = currentScreen();
      const curSs = getScreenState(curScr);
      if (!curScr || !curSs) return;

      const focusedVm = getFocusedVirtualMonitor(curSs);
      const curWsIdx = focusedVm ? focusedVm.wsIndex : curSs.activeWsIndex;

      let targetWsIdx: number | null = null;
      if (!val) {
        if (curSs.prevWsIndex !== null && curSs.prevWsIndex !== curWsIdx) {
          targetWsIdx = curSs.prevWsIndex;
        } else {
          notifyToast('No previous workspace to send to', 1.3);
          return;
        }
      } else {
        const matchedWs = findWorkspaceByQuery(curSs.workspaces, val);
        if (matchedWs) {
          targetWsIdx = matchedWs.index;
        } else {
          const matchedVm = findVirtualMonitorByQuery(curSs, val);
          if (matchedVm) {
            targetWsIdx = matchedVm.wsIndex;
          }
        }
      }

      if (targetWsIdx === null) {
        notifyToast(`No workspace or VM matching "${val}"`, 1.4);
        return;
      }

      hlwmMoveFocusedWindowToWorkspace(targetWsIdx);
    },
    { allowEmptyCommit: true, renderSubPanel: buildSendToWorkspacePanel }
  );
}

const registeredWindowHotkeys: number[] = [];

export function saveWindowKeybindsToStorage(): void {
  saveUserPrefs();
}

function resolveWindowHashForKeybind(kb: {
  appName: string;
  bundleId: string | null;
  title: string;
  winHash: number | null;
}): number | null {
  if (kb.winHash && STATE.windows[kb.winHash]?.win) {
    return kb.winHash;
  }

  const allHashes = Object.keys(STATE.windows)
    .map(Number)
    .filter((h) => Boolean(STATE.windows[h]?.win));

  // Prefer most recently focused order
  const ordered = [
    ...STATE.focusHistory.filter((h) => Boolean(STATE.windows[h]?.win)),
    ...allHashes.filter((h) => !STATE.focusHistory.includes(h)),
  ];

  const appLower = kb.appName.toLowerCase();
  const titleLower = (kb.title || '').toLowerCase();

  const matchesApp = (h: number): boolean => {
    const meta = STATE.windows[h];
    if (!meta) return false;
    if (kb.bundleId && meta.bundleId && meta.bundleId === kb.bundleId) return true;
    return (meta.appName || '').toLowerCase() === appLower;
  };

  // 1. Exact app + exact title match
  if (titleLower) {
    const exact = ordered.find(
      (h) => matchesApp(h) && (STATE.windows[h]?.rawTitle || STATE.windows[h]?.title || '').toLowerCase() === titleLower
    );
    if (exact) return exact;

    // 2. Exact app + substring title match
    const partial = ordered.find((h) => {
      if (!matchesApp(h)) return false;
      const t = (STATE.windows[h]?.rawTitle || STATE.windows[h]?.title || '').toLowerCase();
      return t.includes(titleLower) || titleLower.includes(t);
    });
    if (partial) return partial;
  }

  // 3. Any window of the same app
  return ordered.find(matchesApp) || null;
}

function resolveAllWindowHashesForClass(kb: {
  appName: string;
  bundleId: string | null;
}): number[] {
  const appLower = kb.appName.toLowerCase();
  const matches: { hash: number; wsOrder: number }[] = [];

  for (const hStr of Object.keys(STATE.windows)) {
    const h = Number(hStr);
    const meta = STATE.windows[h];
    if (!meta || !meta.win) continue;
    const isSameApp =
      (kb.bundleId && meta.bundleId && meta.bundleId === kb.bundleId) ||
      (meta.appName || '').toLowerCase() === appLower;
    if (!isSameApp) continue;

    const loc = findWindowLocation(h);
    const wsOrder =
      loc && loc.type === 'workspace'
        ? loc.workspace.index
        : loc && loc.type === 'floating_frame' && !loc.isScratchpad && loc.workspace
        ? loc.workspace.index
        : loc && (loc.type === 'scratchpad' || (loc.type === 'floating_frame' && loc.isScratchpad))
        ? 1000
        : 2000;
    matches.push({ hash: h, wsOrder });
  }

  // Deterministic order (workspace index, then hash) so repeat taps visit EVERY window in the class
  matches.sort((a, b) => a.wsOrder - b.wsOrder || a.hash - b.hash);
  return matches.map((m) => m.hash);
}

function executeWindowKeybind(spec: string): void {
  if (STATE.wmPaused || STATE.hotkeysPassthrough || STATE.promptModal || STATE.helpSearchModal) return;
  const matching = STATE.windowKeybinds.filter((k) => k.spec === spec);
  if (matching.length === 0) return;

  const scr = currentScreen();
  const fsTargets = scr ? getFullScreenTargetsForScreen(scr) : [];

  type ResolvedTarget =
    | { type: 'win'; hash: number; kb: (typeof matching)[number] }
    | { type: 'fs'; spaceHash: number; target: (typeof fsTargets)[number]; kb: (typeof matching)[number] };

  const resolved: ResolvedTarget[] = [];
  const seenWinHashes = new Set<number>();
  const seenFsHashes = new Set<number>();

  for (const kb of matching) {
    if (kb.matchClass) {
      const classHashes = resolveAllWindowHashesForClass(kb);
      for (const h of classHashes) {
        if (!seenWinHashes.has(h)) {
          seenWinHashes.add(h);
          resolved.push({ type: 'win', hash: h, kb });
        }
      }
      for (const ft of fsTargets) {
        if (
          (ft.entry.appName || '').toLowerCase() === kb.appName.toLowerCase() &&
          !seenFsHashes.has(ft.spaceHash)
        ) {
          seenFsHashes.add(ft.spaceHash);
          resolved.push({ type: 'fs', spaceHash: ft.spaceHash, target: ft, kb });
        }
      }
      continue;
    }

    const h = resolveWindowHashForKeybind(kb);
    if (h !== null && !seenWinHashes.has(h)) {
      seenWinHashes.add(h);
      kb.winHash = h;
      resolved.push({ type: 'win', hash: h, kb });
      continue;
    }
    const fsMatch = fsTargets.find(
      (ft) => (ft.entry.appName || '').toLowerCase() === kb.appName.toLowerCase()
    );
    if (fsMatch && !seenFsHashes.has(fsMatch.spaceHash)) {
      seenFsHashes.add(fsMatch.spaceHash);
      resolved.push({ type: 'fs', spaceHash: fsMatch.spaceHash, target: fsMatch, kb });
    }
  }

  if (resolved.length === 0) {
    const names = Array.from(new Set(matching.map((m) => m.appName))).join(', ');
    notifyToast(`Not open: ${names}`, 1.2);
    return;
  }

  // Determine if one of the shared targets is currently focused; if so, cycle to the next one
  let curFocusedHash: number | null = null;
  let curFsHash: number | null = null;
  try {
    const curSpace = scr?.currentSpace();
    if (curSpace && curSpace.isFullScreen()) {
      curFsHash = Number(curSpace.hash()) || null;
    } else {
      const fw = Window.focused() || getActiveContextWindow();
      if (fw) curFocusedHash = Number(fw.hash()) || null;
    }
  } catch (e) {}

  let curIdx = -1;
  if (curFsHash !== null) {
    curIdx = resolved.findIndex((r) => r.type === 'fs' && r.spaceHash === curFsHash);
  } else if (curFocusedHash !== null) {
    curIdx = resolved.findIndex((r) => r.type === 'win' && r.hash === curFocusedHash);
  }

  const nextIdx = curIdx >= 0 ? (curIdx + 1) % resolved.length : 0;
  const chosen = resolved[nextIdx];
  if (chosen.type === 'win') {
    focusWindowByHash(chosen.hash);
  } else if (scr) {
    focusFullScreenTarget(chosen.target, scr);
  }
}

export function syncWindowKeybindings(restoreDefaultKeys = true): void {
  const hadPrev = registeredWindowHotkeys.length > 0;
  while (registeredWindowHotkeys.length > 0) {
    const kh = registeredWindowHotkeys.pop();
    if (kh) {
      try {
        Key.off(kh);
      } catch (e) {}
    }
  }

  if (STATE.wmPaused || STATE.hotkeysPassthrough || STATE.promptModal || STATE.helpSearchModal) return;

  if (restoreDefaultKeys && hadPrev) {
    for (const kh of STATE.managedKeys) {
      try {
        kh.disable();
        kh.enable();
      } catch (e) {}
    }
  }

  // Register ONE Carbon hotkey per unique spec (shared specs cycle across all bound apps)
  const registeredSpecs = new Set<string>();
  for (const kb of STATE.windowKeybinds) {
    if (registeredSpecs.has(kb.spec)) continue;
    registeredSpecs.add(kb.spec);
    try {
      const kh = Key.on(kb.key, kb.mods, () => {
        if (STATE.wmPaused || STATE.hotkeysPassthrough || STATE.promptModal || STATE.helpSearchModal) return;
        executeWindowKeybind(kb.spec);
      });
      if (kh) registeredWindowHotkeys.push(kh);
    } catch (e) {}
  }
}

function describeWindowKeybindLocation(kb: {
  appName: string;
  bundleId: string | null;
  title: string;
  winHash: number | null;
}): string {
  const h = resolveWindowHashForKeybind(kb);
  if (h === null) return 'not open';
  const loc = findWindowLocation(h);
  if (!loc) return 'floating';
  if (loc.type === 'scratchpad' || (loc.type === 'floating_frame' && loc.isScratchpad)) {
    return loc.type === 'floating_frame' ? 'Scratchpad (float)' : 'Scratchpad';
  }
  if (loc.type === 'floating_frame' && loc.workspace) {
    const vm = loc.screenState.virtualMonitors.find((v) => v.wsIndex === loc.workspace!.index);
    return vm ? `${vm.name}:${loc.workspace.name} (float)` : `${loc.workspace.name} (float)`;
  }
  if (loc.type === 'workspace') {
    const vm = loc.screenState.virtualMonitors.find((v) => v.wsIndex === loc.workspace.index);
    return vm ? `${vm.name}:${loc.workspace.name}` : loc.workspace.name;
  }
  return 'floating';
}

function getOrderedWindowKeybinds(): {
  kb: (typeof STATE.windowKeybinds)[number];
  num: number;
  groupIndex: number;
  groupSize: number;
}[] {
  const specOrder: string[] = [];
  const bySpec = new Map<string, typeof STATE.windowKeybinds>();
  for (const kb of STATE.windowKeybinds) {
    if (!bySpec.has(kb.spec)) {
      specOrder.push(kb.spec);
      bySpec.set(kb.spec, []);
    }
    bySpec.get(kb.spec)!.push(kb);
  }
  const result: {
    kb: (typeof STATE.windowKeybinds)[number];
    num: number;
    groupIndex: number;
    groupSize: number;
  }[] = [];
  let num = 1;
  for (const spec of specOrder) {
    const group = bySpec.get(spec)!;
    group.forEach((kb, idx) => {
      result.push({ kb, num: num++, groupIndex: idx, groupSize: group.length });
    });
  }
  return result;
}

function fuzzyMatch(text: string, query: string): boolean {
  const t = text.toLowerCase();
  const q = query.toLowerCase();
  if (t.includes(q)) return true;
  let qi = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) qi++;
  }
  return qi === q.length;
}

function buildWindowKeybindsPanel(query: string): string {
  const rawQ = (query || '').trim();
  const lines: string[] = ['─── App / Window Shortcuts (CTRL+ALTMETA+K) ───'];

  if (STATE.windowKeybinds.length === 0) {
    lines.push('  (No app/window shortcuts yet — type a vim key like "c-s-1", "a-e", or "m-1")');
  } else {
    const ordered = getOrderedWindowKeybinds();
    const rmMatch = rawQ.match(/^(?:unkeybind|ukb|rm|del|delete|unbind)\s*(.*)$/i);
    const filterPart = rmMatch ? rmMatch[1].trim() : rawQ;
    const filterTokens = filterPart ? filterPart.split(/[\s,]+/).filter(Boolean) : [];
    const allNumericTokens =
      rmMatch !== null &&
      filterTokens.length > 0 &&
      filterTokens.every((tok) => /^\d+$/.test(tok));
    const selectedNums = allNumericTokens
      ? new Set(filterTokens.map((tok) => parseInt(tok, 10)))
      : null;

    let shown = 0;
    for (const item of ordered) {
      const { kb, num, groupIndex, groupSize } = item;
      const keyCol = groupIndex === 0 ? kb.spec.padEnd(9, ' ') : '  ↳'.padEnd(9, ' ');
      const sharedTag = groupSize > 1 ? ` (${groupIndex + 1}/${groupSize})` : '';
      const mark = selectedNums && selectedNums.has(num) ? '✗' : ' ';
      let descPart: string;
      let locLabel: string;
      if (kb.matchClass) {
        const openCount = resolveAllWindowHashesForClass(kb).length;
        locLabel = openCount > 0 ? `${openCount} open` : 'not open';
        descPart = `[CLASS] ${kb.appName}`;
      } else {
        locLabel = describeWindowKeybindLocation(kb);
        const titlePart = kb.title && kb.title !== kb.appName ? ` — ${kb.title.slice(0, 22)}` : '';
        descPart = `${kb.appName}${titlePart}`;
      }
      const entry = `${mark} ${String(num).padStart(2, ' ')} │ ${keyCol} → ${descPart} [${locLabel}]${sharedTag}`;
      const searchable = `${num} ${kb.spec} ${kb.matchClass ? 'class' : ''} ${kb.appName} ${kb.title || ''} ${locLabel}`;
      if (!filterPart || allNumericTokens || fuzzyMatch(searchable, filterPart)) {
        lines.push(entry);
        shown++;
      }
    }
    if (shown === 0) {
      lines.push(`  (No existing shortcuts matching "${filterPart}")`);
    }
  }

  lines.push(
    '─── Commands ───',
    '  [keybind|kb] <key>        : Bind current window (shared keys cycle on repeat)',
    '  [keybind|kb] class <key>  : Bind ALL windows of current app class (e.g. class f12)',
    '  unkeybind|ukb <# # ...>   : Remove by running number(s) (also supports rm)',
    '  unkeybind|ukb [class] <k> : Remove by key, class, or fuzzy app match',
    '  clear                     : Remove all app/window shortcuts'
  );
  return lines.join('\n');
}

export function queryBindWindowKeybind(): void {
  const win = getActiveContextWindow() || Window.focused();
  let appName = 'Window';
  let bundleId: string | null = null;
  let title = '';
  let winHash: number | null = null;

  if (win) {
    winHash = Number(win.hash()) || null;
    const meta = winHash ? STATE.windows[winHash] : null;
    if (meta) {
      appName = meta.appName || 'Window';
      bundleId = meta.bundleId || null;
      title = meta.rawTitle || meta.title || '';
    } else {
      try {
        const app = win.app();
        if (app) {
          appName = app.name() || 'Window';
          bundleId = app.bundleIdentifier() || null;
        }
        title = safeWindowTitle(win);
      } catch (e) {}
    }
  }

  const label = title && title !== appName ? `${appName} — ${title.slice(0, 18)}` : appName;

  openInputPrompt(
    `Keybind → "${label}" (c-a-s-m-key | rm <key> | clear):`,
    (val) => {
      if (!val) return;
      const parts = val.split(/\s+/);
      const cmd = parts[0].toLowerCase();

      if (cmd === 'clear') {
        const count = STATE.windowKeybinds.length;
        STATE.windowKeybinds = [];
        syncWindowKeybindings(true);
        saveWindowKeybindsToStorage();
        notifyToast(`Cleared ${count} app/window shortcut${count === 1 ? '' : 's'}`, 1.3);
        return;
      }

      if (cmd === 'unkeybind' || cmd === 'ukb' || cmd === 'rm' || cmd === 'del' || cmd === 'delete' || cmd === 'unbind') {
        const rmRest = parts.slice(1).join(' ').trim();
        const rmTokens = rmRest ? rmRest.split(/[\s,]+/).filter(Boolean) : [];
        if (rmTokens.length === 0) {
          notifyToast('Usage: rm <#|key> [app] (e.g. rm 1 2 3, rm a-b, rm a-b Safari)', 1.6);
          return;
        }

        // 1. Remove by one or more 1-based running numbers (e.g. "rm 1" or "rm 1 2 3 44")
        if (rmTokens.every((tok) => /^\d+$/.test(tok))) {
          const ordered = getOrderedWindowKeybinds();
          const numSet = new Set(rmTokens.map((tok) => parseInt(tok, 10)));
          const toRemove = new Set(
            ordered.filter((item) => numSet.has(item.num)).map((item) => item.kb)
          );
          if (toRemove.size === 0) {
            notifyToast(`No shortcut at #${rmTokens.join(', #')}`, 1.4);
            return;
          }
          STATE.windowKeybinds = STATE.windowKeybinds.filter((kb) => !toRemove.has(kb));
          syncWindowKeybindings(true);
          saveWindowKeybindsToStorage();
          notifyToast(
            `Removed ${toRemove.size} shortcut${toRemove.size === 1 ? '' : 's'}`,
            1.3
          );
          return;
        }

        // 2. Remove with optional "class" filter (e.g. "rm class", "rm class f12", "rm f12 class", "rm class Safari")
        const rawRmArgs = parts.slice(1);
        const classOnly = rawRmArgs.some((a) => a.toLowerCase() === 'class');
        const rmArgs = rawRmArgs.filter((a) => a.toLowerCase() !== 'class');
        const before = STATE.windowKeybinds.length;

        if (classOnly && rmArgs.length === 0) {
          STATE.windowKeybinds = STATE.windowKeybinds.filter((kb) => !kb.matchClass);
        } else {
          const parsedFirst = parseVimKeySpec(rmArgs[0]);
          const targetSpec = parsedFirst ? parsedFirst.spec : rmArgs[0].toLowerCase();
          const appFilter = rmArgs.slice(1).join(' ').trim().toLowerCase();
          if (appFilter) {
            STATE.windowKeybinds = STATE.windowKeybinds.filter(
              (kb) =>
                !(
                  (!classOnly || kb.matchClass) &&
                  kb.spec === targetSpec &&
                  fuzzyMatch(`${kb.appName} ${kb.title || ''}`, appFilter)
                )
            );
          } else {
            const rawTarget = rmArgs.join(' ').trim().toLowerCase();
            STATE.windowKeybinds = STATE.windowKeybinds.filter(
              (kb) =>
                !(
                  (!classOnly || kb.matchClass) &&
                  (kb.spec === targetSpec || fuzzyMatch(`${kb.appName} ${kb.title || ''}`, rawTarget))
                )
            );
          }
        }
        if (STATE.windowKeybinds.length === before) {
          notifyToast(`No shortcut matching "${rawRmArgs.join(' ')}"`, 1.4);
          return;
        }
        const removedCount = before - STATE.windowKeybinds.length;
        syncWindowKeybindings(true);
        saveWindowKeybindsToStorage();
        notifyToast(
          `Removed ${removedCount} ${classOnly ? 'class ' : ''}shortcut${removedCount === 1 ? '' : 's'}`,
          1.3
        );
        return;
      }

      if (!win) {
        notifyToast('No active window to bind', 1.3);
        return;
      }

      // Strip optional leading "keybind" / "kb" prefix; support "class <key>" or "<key> class"
      const bindParts =
        (cmd === 'keybind' || cmd === 'kb') && parts.length >= 2 ? parts.slice(1) : parts;
      let isClassBind = false;
      let rawKeySpec = bindParts.join(' ').trim();
      if (bindParts.length >= 2 && bindParts[0].toLowerCase() === 'class') {
        isClassBind = true;
        rawKeySpec = bindParts.slice(1).join(' ').trim();
      } else if (bindParts.length >= 2 && bindParts[bindParts.length - 1].toLowerCase() === 'class') {
        isClassBind = true;
        rawKeySpec = bindParts.slice(0, -1).join(' ').trim();
      }

      const parsed = parseVimKeySpec(rawKeySpec);
      if (!parsed) {
        notifyToast(`Invalid key spec "${rawKeySpec}" (e.g. f12, c-s-1, a-e, m-1)`, 1.8);
        return;
      }

      // Allow multiple apps/windows/classes to share the same key spec (repeat tap cycles among them);
      // only deduplicate if the exact same target is already bound to this spec.
      const isSameTarget = (kb: (typeof STATE.windowKeybinds)[number]): boolean => {
        if (kb.spec !== parsed.spec) return false;
        const sameApp =
          (bundleId && kb.bundleId && kb.bundleId === bundleId) ||
          kb.appName.toLowerCase() === appName.toLowerCase();
        if (isClassBind) {
          return Boolean(kb.matchClass) && sameApp;
        }
        if (kb.matchClass) return false;
        if (winHash && kb.winHash && kb.winHash === winHash) return true;
        return sameApp && (kb.title || '').toLowerCase() === (title || '').toLowerCase();
      };
      STATE.windowKeybinds = STATE.windowKeybinds.filter((kb) => !isSameTarget(kb));
      STATE.windowKeybinds.push({
        spec: parsed.spec,
        key: parsed.key,
        mods: parsed.mods,
        appName,
        bundleId,
        title: isClassBind ? '' : title,
        winHash: isClassBind ? null : winHash,
        matchClass: isClassBind,
      });

      const sharedCount = STATE.windowKeybinds.filter((kb) => kb.spec === parsed.spec).length;
      syncWindowKeybindings(true);
      saveWindowKeybindsToStorage();
      notifyToast(
        isClassBind
          ? `Bound ${parsed.spec} → [CLASS] ${appName}${sharedCount > 1 ? ` (${sharedCount} shared)` : ''}`
          : sharedCount > 1
          ? `Bound ${parsed.spec} → ${appName} (${sharedCount} shared — tap to cycle)`
          : `Bound ${parsed.spec} → ${appName}`,
        1.4
      );
    },
    { renderSubPanel: buildWindowKeybindsPanel }
  );
}

const WS_MENU_COMMANDS: string[] = [
  `Enter / Tab / ${META_LABEL}+F9 : Switch to previous workspace / full-screen app`,
  '1..N | <name>          : Switch to workspace by number, name, or FS app',
  '<#>:Name               : Rename workspace (1-10 keeps "WS #:", empty resets)',
  'cr [name]              : Create new workspace (WS 11, WS 12, ... or custom name)',
  'rm [#|name]            : Remove extra workspace (11+ only; 1-10 protected)',
  'restore                : Restore saved Virtual Monitors & monitor layout',
];

const WS_MENU_OPTION_HELP: Record<string, string> = {
  cr: 'Create a new dynamic workspace (WS 11+, optional custom name)',
  create: 'Create a new dynamic workspace (WS 11+, optional custom name)',
  rm: 'Remove dynamic workspace (11+ only; WS 1-10 are protected)',
  del: 'Remove dynamic workspace (11+ only; WS 1-10 are protected)',
  delete: 'Remove dynamic workspace (11+ only; WS 1-10 are protected)',
  restore: 'Restore saved Virtual Monitors & monitor layout',
};

function buildWorkspaceMenuPanel(query: string): string {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  const q = (query || '').trim().toLowerCase();
  const parts = q.split(/\s+/).filter(Boolean);
  const cmdTok = parts[0] || '';
  const lines: string[] = ['─── Renamed & Extra Workspaces ───'];

  if (ss) {
    const focusedVm = getFocusedVirtualMonitor(ss);
    const activeWsIdx = focusedVm ? focusedVm.wsIndex : ss.activeWsIndex;
    const interesting = ss.workspaces.filter(
      (ws) => ws.index >= CONFIG.NUM_WORKSPACES || ws.name !== `WS ${ws.index + 1}`
    );

    if (interesting.length === 0) {
      lines.push('  (None yet — use "2:Code" to rename or "cr [name]" to create WS 11+)');
    } else {
      for (const ws of interesting) {
        const num = ws.index + 1;
        const winCount = getLeafFrames(ws.root).reduce((sum, f) => sum + f.tabs.length, 0);
        const vmOwner = ss.virtualMonitors.find((v) => v.visible && v.wsIndex === ws.index);
        const isActive = ws.index === activeWsIdx;
        const marker = isActive ? '▶' : ' ';
        const tag = vmOwner
          ? ` [${vmOwner.name}]`
          : ws.index === ss.activeWsIndex
          ? ' [Physical]'
          : '';
        const entry = `${marker} ${String(num).padStart(2, ' ')} │ ${ws.name} (${winCount} win)${tag}`;
        if (!q || entry.toLowerCase().includes(q)) {
          lines.push(entry);
        }
      }
    }
  }

  lines.push('─── Commands (Tab to complete options) ───');
  if (cmdTok && WS_MENU_OPTION_HELP[cmdTok]) {
    lines.push(`  > ${cmdTok} : ${WS_MENU_OPTION_HELP[cmdTok]}`);
  } else if (/^\d+\s*:/.test(q)) {
    lines.push('  > <#>:<Name> : Rename workspace (empty after ":" resets to WS #)');
  }
  const filteredCmds = q
    ? WS_MENU_COMMANDS.filter((c) => c.toLowerCase().includes(cmdTok || q))
    : WS_MENU_COMMANDS;
  if (filteredCmds.length > 0) {
    lines.push(...filteredCmds.map((c) => `  ${c}`));
  } else if (!WS_MENU_OPTION_HELP[cmdTok]) {
    lines.push('  (Press Enter to match workspace / FS app or run command)');
  }

  return lines.join('\n');
}

function findWorkspaceByQuery(
  workspaces: { index: number; name: string }[],
  query: string
): { index: number; name: string } | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const num = parseInt(trimmed, 10);
    if (!isNaN(num) && num >= 1 && num <= workspaces.length) {
      return workspaces[num - 1];
    }
  }
  const q = trimmed.toLowerCase();
  const stripPrefix = (name: string) => name.replace(/^ws\s*\d+\s*:\s*/i, '').trim().toLowerCase();
  return (
    workspaces.find((ws) => ws.name.toLowerCase() === q || stripPrefix(ws.name) === q) ||
    workspaces.find((ws) => ws.name.toLowerCase().startsWith(q) || stripPrefix(ws.name).startsWith(q)) ||
    workspaces.find((ws) => ws.name.toLowerCase().includes(q)) ||
    null
  );
}

export function queryWorkspace(): void {
  // Pressing META+F9 again while the workspace prompt is open switches to previous workspace / full-screen app
  if (STATE.promptModal && activePromptKind === 'workspace') {
    closeActiveInputPrompt();
    switchToPreviousWorkspaceOrFullScreen();
    return;
  }

  openInputPrompt(
    `Workspace (1-N, name, "2:Name", cr [name], rm [#|name], Enter/${META_LABEL}+F9: prev):`,
    (val) => {
      if (!val) {
        switchToPreviousWorkspaceOrFullScreen();
        return;
      }
      const scr = currentScreen();
      const ss = getScreenState(scr);
      if (!scr || !ss) return;

      const parts = val.split(/\s+/);
      const cmd = parts[0].toLowerCase();
      const rest = parts.slice(1).join(' ').trim();

      // 0a. Create dynamic workspace: "cr" or "cr <name>"
      if (cmd === 'cr' || cmd === 'create') {
        createDynamicWorkspace(rest || undefined);
        return;
      }

      // 0a2. Restore saved Virtual Monitors & monitor layout
      if (cmd === 'restore') {
        restoreSavedVirtualMonitors();
        return;
      }

      // 0b. Remove dynamic workspace (11+ only): "rm" or "rm <# or name>"
      if (cmd === 'rm' || cmd === 'del' || cmd === 'delete') {
        const focusedVm = getFocusedVirtualMonitor(ss);
        const activeIdx = focusedVm ? focusedVm.wsIndex : ss.activeWsIndex;
        const target = rest ? findWorkspaceByQuery(ss.workspaces, rest) : ss.workspaces[activeIdx];
        if (!target) {
          notifyToast(`No workspace matching "${rest}"`, 1.4);
          return;
        }
        removeDynamicWorkspace(target.index);
        return;
      }

      // 1. Rename/clear & switch syntax: "<number>:<new name>" (1-10 keeps "WS #:", empty resets to "WS #")
      const renameMatch = val.match(/^(\d+)\s*:\s*(.*)$/);
      if (renameMatch) {
        const num = parseInt(renameMatch[1], 10);
        if (!isNaN(num) && num >= 1 && num <= ss.workspaces.length) {
          const newName = renameMatch[2].trim();
          ss.workspaces[num - 1].name = formatWorkspaceDisplayName(num, newName);
          let onFullScreen = false;
          try {
            const curSpace = scr.currentSpace();
            onFullScreen = Boolean(curSpace && curSpace.isFullScreen());
          } catch (e) {}
          const focusedVm = getFocusedVirtualMonitor(ss);
          const curActiveIdx = focusedVm ? focusedVm.wsIndex : ss.activeWsIndex;
          if (!onFullScreen && curActiveIdx === num - 1) {
            renderPersistentHUD(scr);
            renderFrameTabBars(scr);
          } else {
            switchToWorkspace(num - 1);
          }
          return;
        }
      }

      // 2. Pure workspace number: "1" .. "N"
      if (/^\d+$/.test(val)) {
        const num = parseInt(val, 10);
        if (!isNaN(num) && num >= 1 && num <= ss.workspaces.length) {
          switchToWorkspace(num - 1);
          return;
        }
      }

      const q = val.toLowerCase();

      // 3. Match workspace by name (exact -> prefix -> substring, ignoring "WS N: " prefix)
      const wsMatch = findWorkspaceByQuery(ss.workspaces, val);
      if (wsMatch) {
        switchToWorkspace(wsMatch.index);
        return;
      }

    // 4. Match native full-screen app/window on current screen (or other screens)
    const screensToSearch = [scr].concat(Screen.all().filter((s) => s.identifier() !== scr.identifier()));
    let bestFs: { target: ReturnType<typeof getFullScreenTargetsForScreen>[number]; screen: Screen; rank: number } | null = null;
    for (const s of screensToSearch) {
      const fsTargets = getFullScreenTargetsForScreen(s);
      for (const ft of fsTargets) {
        const appLower = (ft.entry.appName || '').toLowerCase();
        const titleLower = (ft.entry.title || '').toLowerCase();
        const hay = `${appLower} ${titleLower}`.trim();
        let rank = 99;
        if (appLower === q || titleLower === q) rank = 0;
        else if (appLower.startsWith(q) || titleLower.startsWith(q)) rank = 1;
        else if (hay.includes(q)) rank = 2;
        if (rank < 99 && (!bestFs || rank < bestFs.rank)) {
          bestFs = { target: ft, screen: s, rank };
          if (rank === 0) break;
        }
      }
      if (bestFs && bestFs.rank === 0) break;
    }

    if (bestFs) {
      focusFullScreenTarget(bestFs.target, bestFs.screen);
      return;
    }

    notifyToast(`No workspace or full-screen app matching "${val}"`, 1.5);
    },
    {
      allowEmptyCommit: true,
      customTab: true,
      kind: 'workspace',
      renderSubPanel: buildWorkspaceMenuPanel,
      doubleTapKeys: getActiveKeysForAction('ws-menu', 'f9', CONFIG.MOD),
      onDoubleTap: () => switchToPreviousWorkspaceOrFullScreen(),
      onSetup: (api) => {
        let compMatches: string[] = [];
        let compIdx = -1;
        api.onUserEdit(() => {
          compMatches = [];
          compIdx = -1;
        });
        const completeWs = (dir: 1 | -1) => {
          const cur = api.getText();
          if (!cur.trim() && dir > 0 && compMatches.length === 0) {
            api.commit('tab');
            return;
          }
          if (compMatches.length > 0 && compIdx >= 0) {
            compIdx = (compIdx + dir + compMatches.length) % compMatches.length;
            api.setText(compMatches[compIdx]);
            return;
          }
          const q = cur.trim().toLowerCase();
          const pool = ['cr ', 'rm ', 'restore'];
          const ss = getScreenState(currentScreen());
          if (ss) {
            for (const ws of ss.workspaces) {
              if (ws.index >= CONFIG.NUM_WORKSPACES || ws.name !== `WS ${ws.index + 1}`) {
                const stripped = ws.name.replace(/^ws\s*\d+\s*:\s*/i, '').trim();
                if (stripped && !pool.includes(stripped)) pool.push(stripped);
              }
            }
          }
          const matches = pool.filter((p) => p.toLowerCase().startsWith(q));
          if (matches.length === 0) return;
          compMatches = matches;
          compIdx = dir > 0 ? 0 : matches.length - 1;
          api.setText(compMatches[compIdx]);
        };
        api.bindKey('tab', [], () => completeWs(1));
        api.bindKey('tab', ['shift'], () => completeWs(-1));
      },
    }
  );
}

const VM_MENU_COMMANDS: string[] = [
  'Enter / Tab              : Toggle focus Physical ↔ last VM',
  'cr [name]                : Create overlapping Virtual Monitor (optional name)',
  '<name> | <#> | physical  : Focus / show matching VM (or 0/physical/main)',
  'size <w%> [h%]           : Resize overlapping VM box (min 20, max 100)',
  'pos <x%> <y%>            : Move overlapping VM box top-left (min 0, max 80)',
  'pin [name] | unpin [name]: Toggle/clear content-pin 📌 on VM (locks its WS)',
  'bind [ws#]               : Pin active VM visibility to host WS (default: current WS)',
  'unbind [name]            : Unbind VM from host WS (make Global again)',
  'keybind|kb [show|hide|toggle] [vm] <key> : Bind key to VM (default: toggle)',
  'unkeybind|ukb [vm] [key] : Remove one or all keybinds from VM',
  'hide [name]              : Hide active (or named) VM & park its workspace',
  'show [name]              : Show & focus hidden VM',
  'rm [name]                : Remove active (or named) VM',
  '<#>:Name | rename <Name> : Rename VM (empty after ":" resets to VM#)',
  'restore                  : Restore saved Virtual Monitors & monitor layout',
];

const VM_MENU_OPTION_HELP: Record<string, string> = {
  cr: 'Create overlapping Virtual Monitor (optional custom name)',
  create: 'Create overlapping Virtual Monitor (optional custom name)',
  physical: 'Focus Physical Monitor (0 / main)',
  main: 'Focus Physical Monitor (0 / physical)',
  size: 'Resize active VM box: size <w%> [h%] (min 20, max 100)',
  pos: 'Move active VM box top-left: pos <x%> <y%> (min 0, max 80)',
  pin: 'Pin VM content to its current workspace (locks WS on VM)',
  unpin: 'Unpin VM content (allows switching WS on VM)',
  bind: 'Bind VM visibility to host WS: bind [ws#] (default: current WS)',
  unbind: 'Unbind VM from host WS (make Global across all workspaces)',
  keybind: 'Bind key to VM: kb [show|hide|toggle|clear] [vm] <key>',
  kb: 'Bind key to VM: kb [show|hide|toggle|clear] [vm] <key>',
  unkeybind: 'Remove one or all keybinds from VM: ukb [vm] [key]',
  ukb: 'Remove one or all keybinds from VM: ukb [vm] [key]',
  hide: 'Hide active (or named) VM & park its workspace',
  show: 'Show & focus hidden VM',
  rm: 'Remove active (or named) VM',
  del: 'Remove active (or named) VM',
  delete: 'Remove active (or named) VM',
  rename: 'Rename active VM (or use <#>:Name; empty resets to VM#)',
  restore: 'Restore saved Virtual Monitors & monitor layout',
};

const VM_KB_SUB_HELP: Record<string, string> = {
  show: 'Bind key to show & focus the VM',
  hide: 'Bind key to hide the VM & park its workspace',
  toggle: 'Bind key to toggle VM visibility/focus (default)',
  clear: 'Clear one or all keybinds on the VM',
};

function buildVirtualMonitorMenuPanel(query: string): string {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  const q = (query || '').trim().toLowerCase();
  const parts = q.split(/\s+/).filter(Boolean);
  const cmdTok = parts[0] || '';
  const subTok = parts[1] || '';
  const lines: string[] = ['─── Available Monitors ───'];

  if (ss) {
    const focusedVm = getFocusedVirtualMonitor(ss);
    const physWs = ss.workspaces[ss.activeWsIndex];
    const physWsName = physWs ? physWs.name : `WS ${ss.activeWsIndex + 1}`;
    const physMarker = !focusedVm ? '▶' : ' ';
    const physGeom = ss.physicalBox
      ? `tiled ${Math.round(ss.physicalBox.w * 100)}×${Math.round(ss.physicalBox.h * 100)}%`
      : '100%';
    lines.push(`${physMarker} 0 │ Physical   (${physWsName})  [${!focusedVm ? 'focused' : 'visible'} · ${physGeom}]`);

    if (ss.virtualMonitors.length === 0) {
      lines.push('    (No Virtual Monitors yet — type "cr" or "cr <name>" to create one)');
    } else {
      ss.virtualMonitors.forEach((vm, idx) => {
        const vmWs = ss.workspaces[vm.wsIndex];
        const wsName = vmWs ? vmWs.name : `WS ${vm.wsIndex + 1}`;
        const isFocused = Boolean(focusedVm && focusedVm.id === vm.id);
        const marker = isFocused ? '▶' : ' ';
        const pinTag = vm.pinned ? '📌 ' : '';
        const boundTag =
          vm.boundWsIndex !== undefined && vm.boundWsIndex !== null ? ` @WS${vm.boundWsIndex + 1}` : '';
        const activeHere = isVirtualMonitorActiveForCurrentWs(vm, ss);
        const status = !vm.visible
          ? 'hidden'
          : !activeHere
          ? `bound @WS${(vm.boundWsIndex ?? 0) + 1}`
          : `${isFocused ? 'focused' : 'visible'} · ${Math.round(vm.box.w * 100)}×${Math.round(vm.box.h * 100)}% @ ${Math.round(vm.box.x * 100)},${Math.round(vm.box.y * 100)}%`;
        const kbSummary = formatVmKeybindsSummary(vm);
        const kbPart = kbSummary ? `  ⌨ ${kbSummary}` : '';
        const entry = `${marker} ${idx + 1} │ ${(pinTag + vm.name + boundTag).padEnd(14, ' ')} (${wsName})  [${status}]${kbPart}`;
        if (!q || entry.toLowerCase().includes(q)) {
          lines.push(entry);
        }
      });
    }
  }

  lines.push('─── Commands (Tab to complete options) ───');
  if ((cmdTok === 'kb' || cmdTok === 'keybind') && subTok && VM_KB_SUB_HELP[subTok]) {
    lines.push(`  > ${cmdTok} ${subTok} : ${VM_KB_SUB_HELP[subTok]}`);
  } else if (cmdTok && VM_MENU_OPTION_HELP[cmdTok]) {
    lines.push(`  > ${cmdTok} : ${VM_MENU_OPTION_HELP[cmdTok]}`);
  } else if (/^[^:]+:/.test(q)) {
    lines.push('  > <#>:<Name> : Rename VM (empty after ":" resets to VM#)');
  }
  const filteredCmds = q
    ? VM_MENU_COMMANDS.filter((c) => c.toLowerCase().includes(cmdTok || q))
    : VM_MENU_COMMANDS;
  if (filteredCmds.length > 0) {
    lines.push(...filteredCmds.map((c) => `  ${c}`));
  } else if (!VM_MENU_OPTION_HELP[cmdTok]) {
    lines.push('  (Press Enter to match VM or run command)');
  }

  return lines.join('\n');
}

export function queryVirtualMonitor(): void {
  // Pressing META+F8 again while open toggles focus between Physical and last Virtual Monitor
  if (STATE.promptModal && activePromptKind === 'vm') {
    closeActiveInputPrompt();
    toggleFocusBetweenPhysicalAndLastVM();
    return;
  }

  openInputPrompt(
    'VM Menu (cr [name], name/#, size, pos, hide/show, rm, 1:Name — Enter: toggle):',
    (val) => {
      if (!val) {
        toggleFocusBetweenPhysicalAndLastVM();
        return;
      }
      const scr = currentScreen();
      const ss = getScreenState(scr);
      if (!scr || !ss) return;

      const lower = val.toLowerCase();
      const parts = val.split(/\s+/);
      const cmd = parts[0].toLowerCase();
      const rest = parts.slice(1).join(' ').trim();

      if (cmd === 'cr' || cmd === 'create') {
        createVirtualMonitor(undefined, rest || undefined);
        return;
      }

      if (cmd === 'restore') {
        restoreSavedVirtualMonitors();
        return;
      }

      if (lower === '0' || lower === 'physical' || lower === 'main') {
        focusPhysicalMonitor(scr);
        notifyToast(`Focused Physical Monitor (${ss.workspaces[ss.activeWsIndex].name})`, 1.1);
        return;
      }

      if (cmd === 'size') {
        const targetVm =
          getFocusedVirtualMonitor(ss) || ss.virtualMonitors.find((v) => v.visible) || null;
        if (!targetVm) {
          notifyToast('No visible Virtual Monitor to resize', 1.3);
          return;
        }
        const nums = parts
          .slice(1)
          .map((p) => Number(p.replace(/%$/, '')))
          .filter((n) => !isNaN(n));
        if (nums.length < 1) {
          notifyToast('Usage: size <w%> [h%] (min 20, max 100)', 1.6);
          return;
        }
        setVirtualMonitorSize(targetVm, nums[0], nums.length >= 2 ? nums[1] : undefined);
        return;
      }

      if (cmd === 'pos') {
        const targetVm =
          getFocusedVirtualMonitor(ss) || ss.virtualMonitors.find((v) => v.visible) || null;
        if (!targetVm) {
          notifyToast('No visible Virtual Monitor to move', 1.3);
          return;
        }
        const nums = parts
          .slice(1)
          .map((p) => Number(p.replace(/%$/, '')))
          .filter((n) => !isNaN(n));
        if (nums.length < 2) {
          notifyToast('Usage: pos <x%> <y%> (min 0, max 80)', 1.6);
          return;
        }
        setVirtualMonitorPosition(targetVm, nums[0], nums[1]);
        return;
      }

      if (cmd === 'keybind' || cmd === 'kb') {
        const args = parts.slice(1);
        if (args.length === 0) {
          notifyToast('Usage: keybind [show|hide|toggle] [vm] <key> (e.g. c-s-f8, a-a, m-m)', 1.9);
          return;
        }

        const resolveDefaultVm = () =>
          getFocusedVirtualMonitor(ss) ||
          ss.virtualMonitors.find((v) => v.id === ss.lastVirtualMonitorId) ||
          ss.virtualMonitors.find((v) => v.visible) ||
          ss.virtualMonitors[0] ||
          null;

        const sub = args[0].toLowerCase();
        if (sub === 'clear' || sub === 'rm' || sub === 'del' || sub === 'off') {
          const restArgs = args.slice(1);
          let targetVm: ReturnType<typeof findVirtualMonitorByQuery> = resolveDefaultVm();
          let specToRemove: string | undefined;
          if (restArgs.length >= 2) {
            targetVm = findVirtualMonitorByQuery(ss, restArgs[0]);
            specToRemove = restArgs[1];
          } else if (restArgs.length === 1) {
            const matchedVm = findVirtualMonitorByQuery(ss, restArgs[0]);
            if (matchedVm) {
              targetVm = matchedVm;
            } else {
              specToRemove = restArgs[0];
            }
          }
          if (!targetVm) {
            notifyToast('No matching Virtual Monitor found', 1.4);
            return;
          }
          clearVirtualMonitorKeybinds(targetVm, specToRemove, scr);
          return;
        }

        let action: 'toggle' | 'show' | 'hide' = 'toggle';
        let idx = 0;
        if (sub === 'show' || sub === 'hide' || sub === 'toggle') {
          action = sub;
          idx = 1;
        }

        const rem = args.slice(idx);
        if (rem.length === 0) {
          notifyToast(`Usage: keybind ${action} [vm] <key> (e.g. c-s-f8, a-a, m-m)`, 1.8);
          return;
        }

        let targetVm: ReturnType<typeof findVirtualMonitorByQuery> = resolveDefaultVm();
        let rawSpec = '';
        if (rem.length === 1) {
          rawSpec = rem[0];
        } else {
          // Support "<vm> <keyspec>" (e.g. "keybind hide VM1 a-a") and fallback "<keyspec> <vm>"
          const vmFirst = findVirtualMonitorByQuery(ss, rem[0]);
          if (vmFirst) {
            targetVm = vmFirst;
            rawSpec = rem[1];
          } else if (parseVimKeySpec(rem[0])) {
            rawSpec = rem[0];
            targetVm = findVirtualMonitorByQuery(ss, rem.slice(1).join(' '));
          } else {
            notifyToast(`No Virtual Monitor matching "${rem[0]}"`, 1.5);
            return;
          }
        }

        if (!targetVm) {
          notifyToast('No Virtual Monitor available to bind key', 1.4);
          return;
        }
        setVirtualMonitorKeybind(targetVm, action, rawSpec, scr);
        return;
      }

      if (cmd === 'unkeybind' || cmd === 'ukb') {
        const args = parts.slice(1);
        let targetVm: ReturnType<typeof findVirtualMonitorByQuery> =
          getFocusedVirtualMonitor(ss) ||
          ss.virtualMonitors.find((v) => v.id === ss.lastVirtualMonitorId) ||
          ss.virtualMonitors.find((v) => v.keybinds && v.keybinds.length > 0) ||
          ss.virtualMonitors[0] ||
          null;
        let specToRemove: string | undefined;
        if (args.length >= 2) {
          targetVm = findVirtualMonitorByQuery(ss, args[0]);
          specToRemove = args[1];
        } else if (args.length === 1) {
          const matchedVm = findVirtualMonitorByQuery(ss, args[0]);
          if (matchedVm) {
            targetVm = matchedVm;
          } else {
            specToRemove = args[0];
          }
        }
        if (!targetVm) {
          notifyToast('No matching Virtual Monitor found', 1.4);
          return;
        }
        clearVirtualMonitorKeybinds(targetVm, specToRemove, scr);
        return;
      }

      if (cmd === 'pin' || cmd === 'unpin') {
        const targetVm = rest
          ? findVirtualMonitorByQuery(ss, rest)
          : getFocusedVirtualMonitor(ss) ||
            ss.virtualMonitors.find((v) => v.id === ss.lastVirtualMonitorId) ||
            ss.virtualMonitors.find((v) => v.visible) ||
            ss.virtualMonitors[0] ||
            null;
        if (!targetVm) {
          notifyToast(rest ? `No Virtual Monitor matching "${rest}"` : 'No Virtual Monitor to pin', 1.4);
          return;
        }
        togglePinVirtualMonitor(targetVm, cmd === 'unpin' ? false : undefined, scr);
        return;
      }

      if (cmd === 'bind') {
        const targetVm =
          getFocusedVirtualMonitor(ss) ||
          ss.virtualMonitors.find((v) => v.id === ss.lastVirtualMonitorId) ||
          ss.virtualMonitors.find((v) => v.visible) ||
          null;
        if (!targetVm) {
          notifyToast('No Virtual Monitor to bind', 1.3);
          return;
        }
        let targetWsIdx = ss.activeWsIndex;
        if (rest) {
          const parsed = Number(rest.replace(/^ws\s*/i, ''));
          if (!isNaN(parsed) && parsed >= 1 && parsed <= ss.workspaces.length) {
            targetWsIdx = parsed - 1;
          } else {
            const wsMatch = ss.workspaces.find((w) => w.name.toLowerCase().includes(rest.toLowerCase()));
            if (wsMatch) {
              targetWsIdx = wsMatch.index;
            } else {
              notifyToast(`No workspace matching "${rest}"`, 1.4);
              return;
            }
          }
        }
        bindVirtualMonitorToWorkspace(targetVm, targetWsIdx, scr);
        return;
      }

      if (cmd === 'unbind') {
        const targetVm = rest
          ? findVirtualMonitorByQuery(ss, rest)
          : getFocusedVirtualMonitor(ss) ||
            ss.virtualMonitors.find((v) => v.boundWsIndex !== undefined && v.boundWsIndex !== null) ||
            ss.virtualMonitors[0] ||
            null;
        if (!targetVm) {
          notifyToast(rest ? `No Virtual Monitor matching "${rest}"` : 'No Virtual Monitor to unbind', 1.4);
          return;
        }
        bindVirtualMonitorToWorkspace(targetVm, null, scr);
        return;
      }

      if (cmd === 'hide') {
        const targetVm = rest
          ? findVirtualMonitorByQuery(ss, rest)
          : getFocusedVirtualMonitor(ss) || ss.virtualMonitors.find((v) => v.visible) || null;
        if (!targetVm) {
          notifyToast(rest ? `No Virtual Monitor matching "${rest}"` : 'No active Virtual Monitor to hide', 1.4);
          return;
        }
        hideVirtualMonitor(targetVm, scr);
        return;
      }

      if (cmd === 'show') {
        const targetVm = rest
          ? findVirtualMonitorByQuery(ss, rest)
          : ss.virtualMonitors.find((v) => !v.visible) || ss.virtualMonitors[0] || null;
        if (!targetVm) {
          notifyToast(rest ? `No Virtual Monitor matching "${rest}"` : 'No hidden Virtual Monitor to show', 1.4);
          return;
        }
        focusVirtualMonitor(targetVm, scr);
        return;
      }

      if (cmd === 'rm' || cmd === 'del' || cmd === 'delete') {
        const targetVm = rest
          ? findVirtualMonitorByQuery(ss, rest)
          : getFocusedVirtualMonitor(ss) || ss.virtualMonitors[ss.virtualMonitors.length - 1] || null;
        if (!targetVm) {
          notifyToast(rest ? `No Virtual Monitor matching "${rest}"` : 'No Virtual Monitor to remove', 1.4);
          return;
        }
        removeVirtualMonitor(targetVm, scr);
        return;
      }

      // Rename syntax: "<# or name>:<newName>" (empty after ':' resets to VM#)
      const renameColon = val.match(/^([^:]+)\s*:\s*(.*)$/);
      if (renameColon) {
        const targetVm = findVirtualMonitorByQuery(ss, renameColon[1]);
        if (targetVm) {
          renameVirtualMonitor(targetVm, renameColon[2], scr);
          return;
        }
      }

      if (cmd === 'rename') {
        const targetVm =
          getFocusedVirtualMonitor(ss) || ss.virtualMonitors.find((v) => v.visible) || ss.virtualMonitors[0] || null;
        if (!targetVm) {
          notifyToast('No Virtual Monitor to rename', 1.3);
          return;
        }
        renameVirtualMonitor(targetVm, rest, scr);
        return;
      }

      // Focus/show matching Virtual Monitor by index, name, or workspace name
      const match = findVirtualMonitorByQuery(ss, val);
      if (match) {
        focusVirtualMonitor(match, scr);
        return;
      }

      notifyToast(`No Virtual Monitor or command matching "${val}"`, 1.5);
    },
    {
      allowEmptyCommit: true,
      customTab: true,
      kind: 'vm',
      renderSubPanel: buildVirtualMonitorMenuPanel,
      doubleTapKeys: getActiveKeysForAction('vm-menu', 'f8', CONFIG.MOD),
      onDoubleTap: () => toggleFocusBetweenPhysicalAndLastVM(),
      onSetup: (api) => {
        let compMatches: string[] = [];
        let compIdx = -1;
        api.onUserEdit(() => {
          compMatches = [];
          compIdx = -1;
        });
        const completeVm = (dir: 1 | -1) => {
          const cur = api.getText();
          if (!cur.trim() && dir > 0 && compMatches.length === 0) {
            api.commit('tab');
            return;
          }
          if (compMatches.length > 0 && compIdx >= 0) {
            compIdx = (compIdx + dir + compMatches.length) % compMatches.length;
            api.setText(compMatches[compIdx]);
            return;
          }
          const trimmedStart = cur.replace(/^\s+/, '');
          const trailingSpace = /\s$/.test(trimmedStart);
          const parts = trimmedStart.trim().split(/\s+/).filter(Boolean);
          const cmd = (parts[0] || '').toLowerCase();
          let matches: string[] = [];
          if ((cmd === 'kb' || cmd === 'keybind') && (parts.length === 1 && trailingSpace || parts.length === 2 && !trailingSpace)) {
            const partial = parts.length === 2 ? parts[1].toLowerCase() : '';
            matches = ['toggle ', 'show ', 'hide ', 'clear ']
              .filter((s) => s.startsWith(partial))
              .map((s) => `${parts[0]} ${s}`);
          } else if (parts.length <= 1 && !trailingSpace) {
            const q = cmd;
            const pool = [
              'cr ',
              'physical',
              'size ',
              'pos ',
              'pin ',
              'unpin ',
              'bind ',
              'unbind ',
              'kb ',
              'ukb ',
              'hide ',
              'show ',
              'rm ',
              'rename ',
              'restore',
            ];
            const ss = getScreenState(currentScreen());
            if (ss) {
              for (const vm of ss.virtualMonitors) {
                if (!pool.includes(vm.name)) pool.push(vm.name);
              }
            }
            matches = pool.filter((p) => p.toLowerCase().startsWith(q));
          } else {
            const partial = !trailingSpace ? parts[parts.length - 1].toLowerCase() : '';
            const prefix = (!trailingSpace ? parts.slice(0, -1) : parts).join(' ') + ' ';
            const ss = getScreenState(currentScreen());
            if (ss) {
              matches = ss.virtualMonitors
                .map((v) => v.name)
                .filter((n) => n.toLowerCase().startsWith(partial))
                .map((n) => `${prefix}${n}`);
            }
          }
          if (matches.length === 0) return;
          compMatches = matches;
          compIdx = dir > 0 ? 0 : matches.length - 1;
          api.setText(compMatches[compIdx]);
        };
        api.bindKey('tab', [], () => completeVm(1));
        api.bindKey('tab', ['shift'], () => completeVm(-1));
      },
    }
  );
}

function recordShellHistory(rawCmd: string): void {
  const cmd = rawCmd.trim();
  if (!cmd) return;
  const idx = STATE.shellHistory.indexOf(cmd);
  if (idx >= 0) STATE.shellHistory.splice(idx, 1);
  STATE.shellHistory.unshift(cmd);
  if (STATE.shellHistory.length > 80) {
    STATE.shellHistory.length = 80;
  }
  saveUserPrefs();
}

function matchShellHistory(query: string): { all: string[]; prefix: string[] } {
  if (!query) {
    const all = STATE.shellHistory.slice();
    return { all, prefix: all };
  }
  const qLow = query.toLowerCase();
  const prefix: string[] = [];
  const substr: string[] = [];
  for (const entry of STATE.shellHistory) {
    const eLow = entry.toLowerCase();
    if (eLow.startsWith(qLow)) {
      prefix.push(entry);
    } else if (eLow.includes(qLow)) {
      substr.push(entry);
    }
  }
  return { all: prefix.concat(substr), prefix };
}

export function queryShellCommand(): void {
  let historyIndex = -1;
  let historyDraft = '';
  let historyMatches: string[] = [];
  let tabMatches: string[] = [];
  let tabIndex = -1;

  const renderShellHistoryPanel = (query: string): string => {
    if (STATE.shellHistory.length === 0) return '';
    const isHistoryWalk = historyIndex >= 0 && historyMatches.length > 0;
    const isTabCycle = tabIndex >= 0 && tabMatches.length > 0;
    const items = isHistoryWalk
      ? historyMatches
      : isTabCycle
      ? tabMatches
      : matchShellHistory(query).all;
    const activeIdx = isHistoryWalk ? historyIndex : isTabCycle ? tabIndex : 0;

    const lines: string[] = [];
    if (isHistoryWalk) {
      const label = historyDraft ? ` matching "${historyDraft}"` : '';
      lines.push(`History (${historyIndex + 1}/${items.length})${label}:`);
    } else if (isTabCycle) {
      lines.push(`Completions (${tabIndex + 1}/${items.length}):`);
    } else if (query) {
      lines.push(
        items.length > 0
          ? `Matching history (${items.length}):`
          : `No history match for "${query}"`
      );
    } else {
      lines.push(`Recent shell commands (${STATE.shellHistory.length}):`);
    }

    const maxVisible = 8;
    const start =
      items.length > maxVisible
        ? Math.max(0, Math.min(activeIdx - Math.floor(maxVisible / 2), items.length - maxVisible))
        : 0;
    const end = Math.min(items.length, start + maxVisible);
    for (let i = start; i < end; i++) {
      const marker = i === activeIdx && (isHistoryWalk || isTabCycle || Boolean(query)) ? '> ' : '  ';
      const entry = items[i].length > 88 ? `${items[i].slice(0, 85)}...` : items[i];
      lines.push(`${marker}${entry}`);
    }
    lines.push('--- Tab: complete  |  Up/Down: history  |  Enter: run  |  Esc: close ---');
    return lines.join('\n');
  };

  openInputPrompt(
    shellPromptTitle(),
    (cmd) => {
      recordShellHistory(cmd);
      runShell(cmd, (task) => {
        if (task.output) {
          notifyToast(task.output.trim().slice(0, 200), 2.5);
        }
      });
    },
    {
      kind: 'shell',
      renderSubPanel: renderShellHistoryPanel,
      onSetup: (api) => {
        api.onUserEdit(() => {
          historyIndex = -1;
          historyDraft = '';
          historyMatches = [];
          tabMatches = [];
          tabIndex = -1;
        });

        const stepHistory = (delta: 1 | -1) => {
          tabMatches = [];
          tabIndex = -1;
          if (historyIndex === -1) {
            if (delta < 0) return;
            historyDraft = api.getText();
            historyMatches = matchShellHistory(historyDraft).all;
            if (historyMatches.length === 0) return;
            historyIndex = 0;
            api.setText(historyMatches[0]);
            return;
          }
          const next = historyIndex + delta;
          if (next < 0) {
            historyIndex = -1;
            historyMatches = [];
            api.setText(historyDraft);
            return;
          }
          historyIndex = Math.min(next, historyMatches.length - 1);
          api.setText(historyMatches[historyIndex]);
        };

        const completeFromHistory = (dir: 1 | -1) => {
          historyIndex = -1;
          historyDraft = '';
          historyMatches = [];
          if (tabMatches.length > 0 && tabIndex >= 0) {
            tabIndex = (tabIndex + dir + tabMatches.length) % tabMatches.length;
            api.setText(tabMatches[tabIndex]);
            return;
          }
          const cur = api.getText();
          const { all, prefix } = matchShellHistory(cur);
          if (all.length === 0) return;
          if (all.length === 1) {
            tabMatches = all;
            tabIndex = 0;
            api.setText(all[0]);
            return;
          }
          if (dir > 0 && cur.length > 0 && prefix.length > 1) {
            const lcp = longestCommonPrefix(prefix);
            if (lcp.length > cur.length && lcp.toLowerCase().startsWith(cur.toLowerCase())) {
              api.setText(lcp);
              return;
            }
          }
          tabMatches = all;
          tabIndex = dir > 0 ? 0 : all.length - 1;
          api.setText(tabMatches[tabIndex]);
        };

        api.bindKey('up', [], () => stepHistory(1));
        api.bindKey('down', [], () => stepHistory(-1));
        api.bindKey('p', ['ctrl'], () => stepHistory(1));
        api.bindKey('n', ['ctrl'], () => stepHistory(-1));
        api.bindKey('tab', [], () => completeFromHistory(1));
        api.bindKey('tab', ['shift'], () => completeFromHistory(-1));
      },
    }
  );
}

export function launchTerminal(): void {
  if (launchNewTerminal()) return;
  const tryNext = (idx: number): void => {
    if (idx >= CONFIG.TERMINAL_APPS.length) return;
    const name = CONFIG.TERMINAL_APPS[idx];
    const existing = App.get(name);
    if (existing) {
      try {
        Task.run('/usr/bin/open', ['-n', '-a', name], (t) => {
          if (t && t.status !== 0) {
            tryNext(idx + 1);
          }
        });
        return;
      } catch (e) {}
      existing.focus();
      return;
    }
    App.launch(name, { focus: true }, (app) => {
      if (app) {
        app.focus();
      } else {
        tryNext(idx + 1);
      }
    });
  };
  tryNext(0);
}

export const HELP_KEYBINDING_LINES: string[] = [
  'META+F11 / ALTMETA+F11 : Switch to herbstluftwm / Switch to fakeNotionWM',
  'META+F12 / ALTMETA+F12 : Pause Window Management (keep layout) / Toggle Hotkeys Passthrough',
  'META+I / ALTMETA+I     : Split into Columns (L|R) / Rows (T/B) & move active window to new frame',
  'META+X / ALTMETA+X (B) : Close frame (floats WS on last frame) / Create root frame (exit float)',
  'META+W / ALTMETA+W     : Focus sub-level frame down / up (wraps inside tiling)',
  'META+Tab / ALTMETA+Tab : Focus right / left column or top-level floating window',
  'META+A / S / D / F     : Switch to Tab 1 / 2 / 3 / 4 (repeat alternates to previous tab in WS)',
  'META+. / META+,        : Next / previous tab inside active frame (vim-scrolls < >)',
  'ALTMETA+] / [          : Scroll HUD tab bar horizontally right > / left <',
  'META+] / META+[        : Move current tab right / left within frame',
  'META+Z (or ALTMETA+S)  : Shade / unshade (roll up) current window',
  'META+Q                 : Toggle focused window native full-screen',
  'META+T / ALTMETA+T     : Tag current window / Clear all tags',
  'META+N                 : Attach all tagged windows to current split or scratchpad frame',
  'META+Space             : Toggle Scratchpad (supports its own splits, tabs & resize)',
  'ALTMETA+Space          : Move focused window into / out of Scratchpad',
  'ALTMETA+D              : Detach (float) window or reattach floating window to active split',
  'META+R / ALTMETA+R     : Toggle Resize mode (Arrows/HJKL, c center, = reset, Esc exit) / Raise focused window',
  'META+H / META+V        : Maximize/restore current frame full width / full height',
  'META+1..0              : Switch to Workspace 1..10 (repeat alternates to previous workspace)',
  'META+` / ALTMETA+`     : Cycle next / previous non-empty workspace & full-screen apps',
  'META+Esc / ALTMETA+Esc : Focus next / previous monitor (also ALTMETA+1..9, META+F1..F3)',
  'META+F5 / ALTMETA+F5   : Restore layouts only / Save ALL (layouts, VMs, floating & window map)',
  'META+F6 / ALTMETA+F6   : Place open windows into saved frames / Save common user prefs',
  'META+F7                : Launch closed apps + place into saved frames',
  'META+F8 / ALTMETA+F8   : VM Menu (cr [name], size, pos, hide/show, rm, 1:Name) / Virtualize WS',
  'CTRL+META+F8           : Monitor Layout Mode (split/swap/resize/float Physical + VMs like tiles)',
  'META+F9 / ALTMETA+F9   : WS Menu (1-N, N:Name, cr [name], rm, prev) / Reset WS or Scratchpad',
  'ALTMETA+U / META+B     : Toggle Desktop Splits HUD / Toggle per-frame top Tab Bars',
  'META+G / ALTMETA+G (N) : Go to window (G:any, Enter:WS, Tab:other WS) / Pull window to frame',
  'META+O                 : Jump to next urgent / demanding window (cycles all queued)',
  'CTRL+META+G            : Send focused window to workspace (by #, name, or VM name)',
  'CTRL+ALTMETA+K         : Bind vim shortcut to focus/goto current window (persists)',
  'META+J (or META+M)     : Run shell command query',
  'META+Return            : Launch / focus terminal emulator',
  'META+L / ALTMETA+L     : Lock screen / screensaver / Force re-apply layout (nudge)',
  'META+C / ALTMETA+C     : Close current window / Terminate app owning window',
  'META+Backspace         : Close focused window (3rd press within 3s force-kills app)',
  'META+/ / ALTMETA+.     : Searchable help & <space> commands / Repeat last executed action',
];

export const HLWM_HELP_KEYBINDING_LINES: string[] = [
  'META+F11 / ALTMETA+F11 : Switch to herbstluftwm / Switch to fakeNotionWM',
  'META+F12 / ALTMETA+F12 : Pause Window Management / Toggle Hotkeys Passthrough',
  'META+H/J/K/L (Arrows)  : Focus left / down / up / right (within frame or across splits)',
  'ALTMETA+H/J/K/L (Arr)  : Shift focused window left / down / up / right',
  'CTRL+META+H/J/K/L      : Resize active split left / down / up / right',
  'META+U / META+O        : Split bottom (horizontal) / Split right (vertical)',
  'ALTMETA+O / CTRL+Space : Split explode (auto-split & distribute windows)',
  'META+R / ALTMETA+R     : Remove active frame (merge to sibling) / Interactive Resize mode',
  'META+Space             : Cycle frame layout (vertical -> horizontal -> max -> grid)',
  'META+Tab / ALTMETA+Tab : Cycle all windows forward / backward in current workspace',
  'META+C / ALTMETA+C     : Cycle within current layer (frame tabs / floats) / Close focused window',
  'META+Backspace         : Close focused window (3rd press within 3s force-kills app)',
  'META+F / ALTMETA+F     : Toggle tmux-style Workspace Zoom / Toggle native full-screen',
  'CTRL+META+F            : Toggle client window floating ↔ tiled',
  'META+P / ALTMETA+P     : Toggle client pseudotile / Cycle frame pseudotile (on->off->toggle)',
  'META+S / ALTMETA+Space : Toggle Scratchpad / Move focused window into or out of Scratchpad',
  'ALTMETA+S              : Toggle workspace/tag floating mode (independent floating layout)',
  'META+Z                 : Shade / unshade (roll up) current window',
  'META+T / ALTMETA+T / N : Tag window / Clear all tags / Attach tagged windows to frame',
  'META+1..0 / ALTMETA+1..0: Switch to Workspace 1..10 / Move focused window to Workspace 1..10',
  'META+. / META+,        : Cycle next / previous non-empty workspace & full-screen apps',
  'META+` / ALTMETA+`     : Cycle next / previous non-empty workspace & full-screen apps',
  'META+Esc / ALTMETA+Esc : Focus next / previous monitor (also META+F1..F3)',
  'META+F5 / ALTMETA+F5   : Restore layouts only / Save ALL (layouts, VMs, floating & window map)',
  'META+F6 / ALTMETA+F6   : Place open windows into saved frames / Save common user prefs',
  'META+F7                : Launch closed apps + place into saved frames',
  'META+F8 / ALTMETA+F8   : VM Menu (cr [name], size, pos, hide/show, rm, 1:Name) / Virtualize WS',
  'CTRL+META+F8           : Monitor Layout Mode (split/swap/resize/float Physical + VMs like tiles)',
  'META+F9 / ALTMETA+F9   : WS Menu (1-N, N:Name, cr [name], rm, prev) / Reset WS',
  'ALTMETA+U / META+B     : Toggle Desktop Splits HUD / Toggle per-frame top Tab Bars',
  'META+G / ALTMETA+G     : Go to window (G:any, Enter:WS, Tab:other WS) / Pull window to frame',
  'META+I                 : Jump to next urgent / demanding window (herbstluftwm jumpto urgent)',
  'CTRL+META+G            : Send focused window to workspace (by #, name, or VM name)',
  'CTRL+ALTMETA+K         : Bind vim shortcut to focus/goto current window (persists)',
  'META+Return / META+M   : Launch terminal emulator / Run shell command query',
  'ALTMETA+M / CTRL+META+M: Minimize window (reclaim tile) / Unminimize last (LIFO)',
  'META+/ / ALTMETA+.     : Searchable help & <space> commands / Repeat last executed action',
];

function clearHelpKeys(): void {
  for (const id of STATE.helpKeys) {
    try {
      Key.off(id);
    } catch (e) {}
  }
  STATE.helpKeys = [];
}

interface HelpPaletteCommand {
  name: string;
  aliases?: string[];
  desc: string;
  run: () => void;
}

const HELP_PALETTE_COMMANDS: HelpPaletteCommand[] = [
  {
    name: 'keybind',
    aliases: ['kb'],
    desc: 'Override built-in shortcuts: keybind rebind|add|remove|reset ...',
    run: () => {
      notifyToast('Usage: <space>keybind rebind|add|remove|reset ...', 1.8);
    },
  },
  {
    name: 'unkeybind',
    aliases: ['ukb'],
    desc: 'Disable built-in shortcut or remove override: unkeybind <key | # # ...>',
    run: () => {
      notifyToast('Usage: <space>unkeybind <key | # # ...>', 1.8);
    },
  },
  {
    name: 'meta',
    desc: 'Remap META & ALTMETA modifiers: meta <mods> [altmetaMods] | meta altmeta <mods> | meta reset',
    run: () => {
      notifyToast(`META = ${META_LABEL}, ALTMETA = ${ALTMETA_LABEL} (usage: <space>meta c-a)`, 1.9);
    },
  },
  {
    name: 'reset',
    desc: 'Clear common user prefs (META/ALTMETA, key overrides, app shortcuts, HUD/bars, gap)',
    run: () => {
      resetUserPrefs();
      registerAllKeybindings();
      syncWindowKeybindings(true);
      const scr = currentScreen();
      if (scr) {
        applyLayout(scr, { forceResize: true, raiseAll: false, raiseActive: true, focusActive: false });
        renderPersistentHUD(scr);
        renderFrameTabBars(scr);
      }
      notifyToast('↺ Cleared common user prefs & restored defaults', 1.8);
    },
  },
  {
    name: 'debug',
    desc: 'Copy debug report (startup log + topic trace) to clipboard; debug on|off [topic ...]|status|clear|flush|audit',
    run: () => {
      copyText(buildDebugReport());
      notifyToast('📋 Copied debug report to clipboard', 1.8);
    },
  },
  {
    name: 'system-theme',
    desc: 'Switch system dark/light mode: system-theme [dark|light|toggle] (also: theme dark|light|toggle)',
    run: () => {
      setSystemTheme('toggle', (res) => {
        notifyToast(res.message, 1.8);
      });
    },
  },
  {
    name: 're',
    aliases: ['restart', 'reload'],
    desc: 'Reload Phoenix configuration (Phoenix.reload)',
    run: () => {
      notifyToast('⟳ Reloading Phoenix...', 1.5);
      Timer.after(0.1, () => {
        try {
          Phoenix.reload();
        } catch (e) {}
      });
    },
  },
  {
    name: 'quit',
    aliases: ['exit'],
    desc: 'Restore windows and quit Phoenix',
    run: () => {
      quitHost();
    },
  },
  {
    name: 'rc',
    desc: 'Save common user prefs (META/ALTMETA, key overrides, app shortcuts, HUD/bars, gap)',
    run: () => {
      saveUserPrefs();
      notifyToast(
        `💾 Saved common prefs (META=${META_LABEL}, ${STATE.keyOverrides.length} overrides, ${STATE.windowKeybinds.length} shortcuts, gap ${CONFIG.GAP}px)`,
        1.6
      );
    },
  },
  {
    name: 'rl',
    aliases: ['restore-layout'],
    desc: 'Restore saved layouts only (workspaces, splits, floating)',
    run: () => {
      restoreSavedLayout(false);
    },
  },
  {
    name: 'rv',
    aliases: ['restore-vms', 'restore-vm'],
    desc: 'Restore saved Virtual Monitors & monitor layout',
    run: () => {
      restoreSavedVirtualMonitors();
    },
  },
  {
    name: 'rf',
    aliases: ['restore-frames', 'restore-frames-to-apps'],
    desc: 'Restore / place currently open apps into saved frames',
    run: () => {
      restoreWindowAssignments(false);
    },
  },
  {
    name: 'r',
    aliases: ['ra', 'restore-all'],
    desc: 'Restore ALL (layouts + VMs + launch & place apps)',
    run: () => {
      restoreSavedLayout(true);
      restoreAndLaunchWindowAssignments(false);
    },
  },
];

let helpCommandMode = false;
let helpRulesMode = false;
let helpScrollOffset = 0;
let helpLastPageSize = 20;
let helpLastTotalLines = 0;
let rulesPanelWinInfo: CurrentWindowInfo | null = null;
let cmdHistoryIndex = -1;
let cmdDraftBeforeHistory = '';
let tabCompMatches: string[] = [];
let tabCompIndex = -1;
let tabCompStatus = '';
let programmaticHelpInputUpdate = false;

function resetCommandInputNavigation(): void {
  cmdHistoryIndex = -1;
  cmdDraftBeforeHistory = '';
  tabCompMatches = [];
  tabCompIndex = -1;
  tabCompStatus = '';
}

function recordCommandHistory(rawCmd: string): void {
  const cmd = rawCmd.trim();
  if (!cmd) return;
  const idx = STATE.commandHistory.indexOf(cmd);
  if (idx >= 0) STATE.commandHistory.splice(idx, 1);
  STATE.commandHistory.unshift(cmd);
  if (STATE.commandHistory.length > 40) {
    STATE.commandHistory.length = 40;
  }
  saveUserPrefs();
}

function setHelpSearchInputText(newText: string): void {
  if (!STATE.helpSearchModal) return;
  programmaticHelpInputUpdate = true;
  try {
    STATE.helpSearchModal.text = newText;
  } catch (e) {}
  programmaticHelpInputUpdate = false;
  renderHelpOverlay(newText);
}

function stepCommandHistory(delta: number): void {
  if ((!helpCommandMode && !helpRulesMode) || !STATE.helpSearchModal || STATE.commandHistory.length === 0) return;
  tabCompMatches = [];
  tabCompIndex = -1;
  tabCompStatus = '';

  if (cmdHistoryIndex === -1) {
    if (delta < 0) return; // Down when already at draft
    cmdDraftBeforeHistory = STATE.helpFilter;
    cmdHistoryIndex = 0;
  } else {
    const nextIdx = cmdHistoryIndex + delta;
    if (nextIdx < 0) {
      cmdHistoryIndex = -1;
      setHelpSearchInputText(cmdDraftBeforeHistory);
      return;
    }
    if (nextIdx >= STATE.commandHistory.length) {
      cmdHistoryIndex = STATE.commandHistory.length - 1;
    } else {
      cmdHistoryIndex = nextIdx;
    }
  }
  const entry = STATE.commandHistory[cmdHistoryIndex];
  if (entry !== undefined) {
    setHelpSearchInputText(entry);
  }
}

function extractOptionChoices(optionsStr?: string): string[] {
  if (!optionsStr) return [];
  const out: string[] = [];
  const groups = optionsStr.match(/<[^>]+>/g) || [];
  if (groups.length === 0) return out;
  const firstGroup = (groups[0] || '').slice(1, -1);
  for (const rawTok of firstGroup.split('|')) {
    const tok = rawTok.trim();
    if (!tok || tok.includes('..') || /[\[\]\s]/.test(tok)) continue;
    if (!out.includes(tok)) out.push(tok);
  }
  return out;
}

function longestCommonPrefix(items: string[]): string {
  if (items.length === 0) return '';
  let prefix = items[0];
  for (let i = 1; i < items.length; i++) {
    while (prefix.length > 0 && !items[i].toLowerCase().startsWith(prefix.toLowerCase())) {
      prefix = prefix.slice(0, -1);
    }
    if (!prefix) break;
  }
  return prefix;
}

function buildRulesTabCompletionCandidates(rawText: string, curInfo?: CurrentWindowInfo | null): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();
  const push = (val: string) => {
    const key = val.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push(val);
    }
  };

  const info = curInfo || rulesPanelWinInfo || getCurrentWindowInfo();
  const trimmedStart = rawText.trimStart();
  const topCmds = ['rule ', 'unrule ', 'apply', 'unapply', 'autoapply ', 'clear'];

  if (!trimmedStart) {
    for (const c of topCmds) push(c);
    return candidates;
  }

  const hasSpace = /\s/.test(trimmedStart);
  if (!hasSpace) {
    const q = trimmedStart.toLowerCase();
    for (const c of topCmds) {
      if (c.toLowerCase().startsWith(q)) push(c);
    }
    return candidates;
  }

  const trailingSpace = /\s$/.test(trimmedStart);
  const rawTokens = trimmedStart.trim().split(/\s+/).filter(Boolean);
  const cmd = (rawTokens[0] || '').toLowerCase();
  const prevTokens = trailingSpace ? rawTokens : rawTokens.slice(0, -1);
  const partial = trailingSpace ? '' : rawTokens[rawTokens.length - 1] || '';
  const partialLow = partial.toLowerCase();
  const prefixStr = prevTokens.join(' ') + ' ';
  const earlierArgs = prevTokens.slice(1);
  const earlierLow = earlierArgs.map((t) => t.toLowerCase());

  const quoteVal = (v: string) => (/\s/.test(v) ? `"${v.replace(/"/g, '\\"')}"` : v);

  if (cmd === 'autoapply') {
    for (const opt of ['on', 'off', 'toggle']) {
      if (opt.startsWith(partialLow)) push(`${prefixStr}${opt}`);
    }
    return candidates;
  }

  if (cmd === 'rule') {
    const usedKeys = new Set<string>();
    let hasMatcher = false;
    for (const t of earlierLow) {
      const eq = t.indexOf('=');
      const k = eq > 0 ? t.slice(0, eq) : t;
      if (
        k === 'class' ||
        k === 'app' ||
        k === 'bundle_id' ||
        k === 'bundle' ||
        k === 'title' ||
        k.includes('/')
      ) {
        hasMatcher = true;
      }
      usedKeys.add(k);
      if (k.includes('-')) usedKeys.add(k.replace(/-/g, '_'));
    }

    // Complete value after '='
    const eqIdx = partial.indexOf('=');
    if (eqIdx > 0) {
      const k = partial.slice(0, eqIdx).toLowerCase();
      const vPart = partial.slice(eqIdx + 1).toLowerCase();
      if (k === 'ws' || k === 'workspace') {
        const scr = currentScreen();
        const ss = getScreenState(scr);
        const wsOpts: string[] = ['*', 'sp'];
        if (ss) {
          for (const ws of ss.workspaces) {
            wsOpts.push(String(ws.index + 1));
            if (ws.name && ws.name !== `WS ${ws.index + 1}`) {
              wsOpts.push(quoteVal(ws.name));
            }
          }
        } else {
          for (let i = 1; i <= 10; i++) wsOpts.push(String(i));
        }
        for (const o of wsOpts) {
          if (o.toLowerCase().startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${o} `);
        }
        return candidates;
      }
      if (k === 'preset' || k === 'split') {
        for (const o of ['full', 'half', 'third', 'middle', '3col']) {
          if (o.startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${o} `);
        }
        return candidates;
      }
      if (k === 'layout') {
        for (const o of ['vertical', 'horizontal', 'max', 'grid']) {
          if (o.startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${o} `);
        }
        return candidates;
      }
      if (k === 'ratio') {
        for (const o of ['50', '67', '33', '60', '40']) {
          if (o.startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${o} `);
        }
        return candidates;
      }
      if (k === 'tag') {
        const scr = currentScreen();
        const ss = getScreenState(scr);
        const wsOpts: string[] = ['sp'];
        if (ss) {
          for (const ws of ss.workspaces) {
            wsOpts.push(String(ws.index + 1));
            if (ws.name && ws.name !== `WS ${ws.index + 1}`) {
              wsOpts.push(quoteVal(ws.name));
            }
          }
        } else {
          for (let i = 1; i <= 10; i++) wsOpts.push(String(i));
        }
        for (const o of wsOpts) {
          if (o.toLowerCase().startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${o} `);
        }
        return candidates;
      }
      if (
        k === 'keys_inactive' ||
        k === 'keys-inactive' ||
        k === 'keysinactive' ||
        k === 'passthrough'
      ) {
        const commaIdx = vPart.lastIndexOf(',');
        const listPrefix = commaIdx >= 0 ? partial.slice(0, eqIdx + 1 + commaIdx + 1) : partial.slice(0, eqIdx + 1);
        const itemPart = commaIdx >= 0 ? vPart.slice(commaIdx + 1) : vPart;
        const kiOpts = commaIdx >= 0 ? ['nav', 'split', 'move', 'resize'] : ['on', 'off', 'nav', 'split', 'move', 'resize'];
        for (const o of kiOpts) {
          if (o.startsWith(itemPart)) push(`${prefixStr}${listPrefix}${o}`);
        }
        return candidates;
      }
      if (
        k === 'keys_panel_enable' ||
        k === 'keys-panel-enable' ||
        k === 'keyspanelenable' ||
        k === 'panel_enable' ||
        k === 'panel-enable' ||
        k === 'keys_enable' ||
        k === 'keys-enable'
      ) {
        const commaIdx = vPart.lastIndexOf(',');
        const listPrefix = commaIdx >= 0 ? partial.slice(0, eqIdx + 1 + commaIdx + 1) : partial.slice(0, eqIdx + 1);
        const itemPart = commaIdx >= 0 ? vPart.slice(commaIdx + 1) : vPart;
        const panelOpts = [
          'all',
          'off',
          'help',
          'command',
          'rules',
          'goto',
          'pull',
          'send-ws',
          'vm',
          'ws',
          'keybind',
          'shell',
          'nav',
          'split',
          'move',
          'resize',
        ];
        for (const o of panelOpts) {
          if (o.startsWith(itemPart)) push(`${prefixStr}${listPrefix}${o}`);
        }
        return candidates;
      }
      if (k === 'size' || k === 'size-f' || k === 'sizef' || k === 'size-p' || k === 'sizep') {
        const sizeOpts: string[] = [];
        if (info.liveFrame) sizeOpts.push(`${info.liveFrame.width}x${info.liveFrame.height}`);
        sizeOpts.push('50%x50%', '60%x70%', '70%x80%', '80%x80%', '900x600', '1000x800');
        for (const o of sizeOpts) {
          if (o.toLowerCase().startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${o} `);
        }
        return candidates;
      }
      if (k === 'pos' || k === 'position' || k === 'pos-f' || k === 'posf' || k === 'pos-p' || k === 'posp') {
        const posOpts: string[] = [
          'center',
          'top-left',
          'top-right',
          'bottom-left',
          'bottom-right',
          'top',
          'bottom',
          'left',
          'right',
        ];
        if (info.liveFrame) posOpts.push(`${info.liveFrame.x},${info.liveFrame.y}`);
        for (const o of posOpts) {
          if (o.toLowerCase().startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${o} `);
        }
        return candidates;
      }
      if (k === 'floatplacement' || k === 'placement') {
        for (const o of ['center', 'none']) {
          if (o.startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${o} `);
        }
        return candidates;
      }
      if (k === 'class' || k === 'app') {
        if (info.appName && info.appName.toLowerCase().startsWith(vPart)) {
          push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${quoteVal(info.appName)} `);
        }
        return candidates;
      }
      if (k === 'bundle_id' || k === 'bundle') {
        if (info.bundleId && info.bundleId.toLowerCase().startsWith(vPart)) {
          push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${quoteVal(info.bundleId)} `);
        }
        return candidates;
      }
      if (k === 'title') {
        if (info.title && info.title.toLowerCase().startsWith(vPart)) {
          push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${quoteVal(info.title)} `);
        }
        return candidates;
      }
      for (const b of ['on', 'off']) {
        if (b.startsWith(vPart)) push(`${prefixStr}${partial.slice(0, eqIdx + 1)}${b} `);
      }
      return candidates;
    }

    const isWsDraft = isWorkspaceRuleInput(earlierArgs.join(' '));
    if (isWsDraft) {
      const wsAttrs: Array<{ key: string; text: string }> = [
        { key: 'preset', text: 'preset=' },
        { key: 'layout', text: 'layout=' },
        { key: 'ratio', text: 'ratio=' },
        { key: 'floating', text: 'floating=on ' },
        { key: 'floating', text: 'floating=off ' },
        { key: 'floating', text: 'ws-float=on ' },
        { key: 'floating', text: 'ws-float=off ' },
      ];
      for (const a of wsAttrs) {
        if (usedKeys.has(a.key)) continue;
        if (a.text.toLowerCase().startsWith(partialLow)) push(`${prefixStr}${a.text}`);
      }
      return candidates;
    }

    // Suggest matchers first if not yet specified (or if partial matches a matcher keyword)
    const matcherSuggestions: string[] = [];
    if (!hasMatcher || partialLow.length > 0) {
      matcherSuggestions.push(
        'class ',
        'class/title ',
        'title ',
        'bundle_id ',
        'bundle_id/title ',
        'ws ',
        'ws=',
        'sp '
      );
      if (info.appName) matcherSuggestions.push(`class=${quoteVal(info.appName)} `);
      if (info.bundleId) matcherSuggestions.push(`bundle_id=${quoteVal(info.bundleId)} `);
      if (info.title) matcherSuggestions.push(`title=${quoteVal(info.title)} `);
    }
    for (const ms of matcherSuggestions) {
      if (ms.toLowerCase().startsWith(partialLow)) push(`${prefixStr}${ms}`);
    }

    // Suggest unused rule attributes
    const attrSuggestions: Array<{ key: string; text: string }> = [
      { key: 'tag', text: 'tag=' },
      { key: 'floating', text: 'floating=on ' },
      { key: 'floating', text: 'floating=off ' },
      { key: 'pseudotile', text: 'pseudotile=on ' },
      { key: 'pseudotile', text: 'pseudotile=off ' },
      { key: 'size', text: 'size=' },
      { key: 'size', text: 'size ' },
      { key: 'size-f', text: 'size-f=' },
      { key: 'size-f', text: 'size-f ' },
      { key: 'size-p', text: 'size-p=' },
      { key: 'size-p', text: 'size-p ' },
      { key: 'pos', text: 'pos=' },
      { key: 'pos', text: 'pos ' },
      { key: 'pos-f', text: 'pos-f=' },
      { key: 'pos-f', text: 'pos-f ' },
      { key: 'pos-p', text: 'pos-p=' },
      { key: 'pos-p', text: 'pos-p ' },
      { key: 'geom', text: 'geom ' },
      { key: 'pin', text: 'pin=on ' },
      { key: 'pin', text: 'pin=off ' },
      { key: 'scratchpad', text: 'scratchpad=on ' },
      { key: 'scratchpad', text: 'scratchpad=off ' },
      { key: 'shade', text: 'shade=on ' },
      { key: 'focus', text: 'focus=on ' },
      { key: 'focus', text: 'focus=off ' },
      { key: 'switchtag', text: 'switchtag=on ' },
      { key: 'manage', text: 'manage=off ' },
      { key: 'once', text: 'once=on ' },
      { key: 'keys_inactive', text: 'keys_inactive=on ' },
      { key: 'keys_inactive', text: 'keys_inactive=off ' },
      { key: 'keys_panel_enable', text: 'keys_panel_enable=all ' },
      { key: 'keys_panel_enable', text: 'keys_panel_enable=' },
      { key: 'floatplacement', text: 'floatplacement=center ' },
    ];
    if (partialLow.startsWith('keys-')) {
      attrSuggestions.push(
        { key: 'keys_inactive', text: 'keys-inactive=on ' },
        { key: 'keys_inactive', text: 'keys-inactive=off ' },
        { key: 'keys_panel_enable', text: 'keys-panel-enable=all ' },
        { key: 'keys_panel_enable', text: 'keys-panel-enable=' }
      );
    }
    for (const a of attrSuggestions) {
      if (usedKeys.has(a.key)) continue;
      if (a.text.toLowerCase().startsWith(partialLow)) {
        push(`${prefixStr}${a.text}`);
      }
    }
    return candidates;
  }

  if (cmd === 'unrule') {
    const earlierText = earlierArgs.join(' ');
    if (earlierText && isWorkspaceUnruleInput(earlierText)) {
      const parsedWs = parseWorkspaceUnruleArgs(earlierText);
      const wsIdxs = resolveTargetWorkspaceRuleIndices(parsedWs.ruleIndices, parsedWs.target);
      const presentWsAttrs = new Set<string>();
      for (const idx of wsIdxs) {
        const r = STATE.workspaceRules[idx];
        if (!r) continue;
        for (const k of ALL_WS_RULE_ACTION_KEYS) {
          if (r.actions[k] !== undefined && !earlierLow.includes(k)) presentWsAttrs.add(k);
        }
      }
      for (const k of presentWsAttrs) {
        if (k.startsWith(partialLow)) push(`${prefixStr}${k} `);
      }
      if ('clear'.startsWith(partialLow)) push(`${prefixStr}clear`);
      for (const k of ALL_WS_RULE_ACTION_KEYS) {
        if (!presentWsAttrs.has(k) && !earlierLow.includes(k) && k.startsWith(partialLow)) {
          push(`${prefixStr}${k} `);
        }
      }
      return candidates;
    }
    const parsedEarlier = earlierText ? parseUnruleArgs(earlierText, info) : null;
    const hasTarget = Boolean(
      parsedEarlier &&
        (parsedEarlier.ruleIndices.length > 0 ||
          parsedEarlier.match.class ||
          parsedEarlier.match.bundleId ||
          parsedEarlier.match.title)
    );

    if (hasTarget && parsedEarlier) {
      const targetIdxs = resolveTargetRuleIndices(parsedEarlier.ruleIndices, parsedEarlier.match);
      const presentAttrs = new Set<string>();
      for (const idx of targetIdxs) {
        const rule = STATE.windowRules[idx];
        if (!rule) continue;
        for (const k of ALL_RULE_ACTION_KEYS) {
          const cliName = RULE_ACTION_CLI_NAMES[k];
          if (rule.actions[k] !== undefined && !earlierLow.includes(cliName)) {
            presentAttrs.add(cliName);
          }
        }
      }
      for (const k of presentAttrs) {
        if (k.startsWith(partialLow)) push(`${prefixStr}${k} `);
      }
      if ('clear'.startsWith(partialLow)) push(`${prefixStr}clear`);
      for (const k of ALL_RULE_ACTION_KEYS) {
        const cliName = RULE_ACTION_CLI_NAMES[k];
        if (!presentAttrs.has(cliName) && !earlierLow.includes(cliName) && cliName.startsWith(partialLow)) {
          push(`${prefixStr}${cliName} `);
        }
      }
      return candidates;
    }

    const unruleTargets: string[] = [
      'clear',
      'class ',
      'class/title ',
      'title ',
      'bundle_id ',
      'bundle_id/title ',
      'ws ',
      'ws=',
      'sp ',
    ];
    STATE.windowRules.forEach((r, idx) => {
      unruleTargets.push(`${idx + 1} `);
      unruleTargets.push(`${formatRuleMatch(r.match)} `);
    });
    STATE.workspaceRules.forEach((r, idx) => {
      unruleTargets.push(`w${idx + 1} `);
      unruleTargets.push(`ws=${r.target} `);
    });
    for (const k of ALL_RULE_ACTION_KEYS) unruleTargets.push(`${RULE_ACTION_CLI_NAMES[k]} `);
    for (const t of unruleTargets) {
      if (t.toLowerCase().startsWith(partialLow)) push(`${prefixStr}${t}`);
    }
    return candidates;
  }

  if (cmd === 'apply' || cmd === 'unapply') {
    const targets: string[] = ['class', 'class/title', 'title', 'bundle_id', 'ws', 'sp'];
    STATE.windowRules.forEach((r, idx) => {
      targets.push(String(idx + 1));
      targets.push(formatRuleMatch(r.match));
    });
    STATE.workspaceRules.forEach((r, idx) => {
      targets.push(`w${idx + 1}`);
      targets.push(`ws=${r.target}`);
    });
    for (const t of targets) {
      if (t.toLowerCase().startsWith(partialLow)) push(`${prefixStr}${t}`);
    }
    return candidates;
  }

  return candidates;
}

function buildTabCompletionCandidates(rawText: string): string[] {
  if (helpRulesMode) {
    return buildRulesTabCompletionCandidates(rawText, rulesPanelWinInfo);
  }
  const trimmedHead = rawText.trimStart().toLowerCase();
  if (/^(?:rule|unrule|apply|unapply|autoapply)\s/.test(trimmedHead)) {
    return buildRulesTabCompletionCandidates(rawText);
  }
  const candidates: string[] = [];
  const seen = new Set<string>();
  const push = (val: string) => {
    const key = val.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push(val);
    }
  };

  const trimmedStart = rawText.trimStart();
  if (!trimmedStart) {
    for (const h of STATE.commandHistory) push(h);
    return candidates;
  }

  const hasSpace = /\s/.test(trimmedStart);
  if (!hasSpace) {
    const q = trimmedStart.toLowerCase();
    // 1. Built-in palette commands
    for (const c of HELP_PALETTE_COMMANDS) {
      if (c.name.startsWith(q)) {
        const needsArg = ['keybind', 'unkeybind', 'meta'].includes(c.name);
        push(needsArg ? `${c.name} ` : c.name);
      }
      if (c.aliases) {
        for (const al of c.aliases) {
          if (al.startsWith(q)) {
            const needsArg = ['kb', 'ukb'].includes(al);
            push(needsArg ? `${al} ` : al);
          }
        }
      }
    }
    // 2. Exposed WM actions
    for (const act of KEYBIND_ACTIONS) {
      if (act.name.toLowerCase().startsWith(q)) {
        push(act.options ? `${act.name} ` : act.name);
      }
    }
    // 3. Matching history entries (skip bare duplicates of commands already queued with a trailing space)
    for (const h of STATE.commandHistory) {
      if (
        h.toLowerCase().startsWith(q) &&
        !candidates.some((x) => x.trim().toLowerCase() === h.trim().toLowerCase())
      ) {
        push(h);
      }
    }
    return candidates;
  }

  // Multi-token completion: <cmd> <arg...>
  const trailingSpace = /\s$/.test(trimmedStart);
  const parts = trimmedStart.trim().split(/\s+/).filter(Boolean);
  const cmd = (parts[0] || '').toLowerCase();
  const qFull = trimmedStart.toLowerCase();

  // First include matching history entries
  for (const h of STATE.commandHistory) {
    if (h.toLowerCase().startsWith(qFull) && h.toLowerCase() !== qFull) {
      push(h);
    }
  }

  if (cmd === 'kb' || cmd === 'keybind') {
    if (parts.length === 1 || (parts.length === 2 && !trailingSpace)) {
      const partial = parts.length === 2 ? parts[1].toLowerCase() : '';
      const subCmds = ['rebind ', 'add ', 'remove ', 'reset'];
      for (const sc of subCmds) {
        if (sc.startsWith(partial)) push(`${parts[0]} ${sc}`);
      }
      for (const act of KEYBIND_ACTIONS) {
        if (act.name.toLowerCase().startsWith(partial)) {
          push(`${parts[0]} ${act.name} `);
        }
      }
    } else if (parts.length === 2 || (parts.length === 3 && !trailingSpace)) {
      const targetAct = KEYBIND_ACTIONS.find((a) => a.name.toLowerCase() === parts[1].toLowerCase());
      if (targetAct && targetAct.options) {
        const partial = parts.length === 3 ? parts[2].toLowerCase() : '';
        for (const opt of extractOptionChoices(targetAct.options)) {
          if (opt.toLowerCase().startsWith(partial)) {
            push(`${parts[0]} ${parts[1]} ${opt} `);
          }
        }
      }
    }
    return candidates;
  }

  if (cmd === 'meta') {
    const partial = parts.length >= 2 && !trailingSpace ? parts[1].toLowerCase() : '';
    for (const opt of ['c-a', 'c-a-m', 'altmeta ', 'reset']) {
      if (opt.startsWith(partial)) push(`${parts[0]} ${opt}`);
    }
    return candidates;
  }

  if (cmd === 'demand-auto-jump') {
    const partial = parts.length >= 2 && !trailingSpace ? parts[parts.length - 1].toLowerCase() : '';
    const prefixTokens =
      parts.length >= 2 && !trailingSpace ? parts.slice(0, -1) : parts.slice();
    const prefixStr = prefixTokens.join(' ') + ' ';
    const allOpts = [
      'none',
      'all',
      'activate',
      'spawn',
      'title',
      '+activate',
      '+spawn',
      '+title',
      '-activate',
      '-spawn',
      '-title',
    ];
    for (const opt of allOpts) {
      if (opt.startsWith(partial)) {
        push(`${prefixStr}${opt}`);
      }
    }
    return candidates;
  }

  if (cmd === 'theme') {
    if (parts.length === 1 || (parts.length === 2 && !trailingSpace)) {
      const partial = parts.length === 2 ? parts[1].toLowerCase() : '';
      const names = STATE.fakeNotionWM ? FNWM_THEME_NAMES : HLWM_THEME_NAMES;
      const allOpts = [...names, 'next', 'prev', 'default'];
      for (const opt of allOpts) {
        if (opt.toLowerCase().startsWith(partial)) {
          push(`${parts[0]} ${opt}`);
        }
      }
    } else if (
      (parts[1]?.toLowerCase() === 'dynamic' || parts[1]?.toLowerCase() === 'auto') &&
      (parts.length === 2 || (parts.length === 3 && !trailingSpace))
    ) {
      const partial = parts.length === 3 ? parts[2].toLowerCase() : '';
      for (const src of DYNAMIC_THEME_SOURCES) {
        if (src.startsWith(partial)) {
          push(`${parts[0]} ${parts[1]} ${src}`);
        }
      }
    }
    return candidates;
  }

  const exactAct = KEYBIND_ACTIONS.find((a) => a.name.toLowerCase() === cmd);
  if (exactAct && exactAct.options) {
    const partial = parts.length >= 2 && !trailingSpace ? parts[1].toLowerCase() : '';
    for (const opt of extractOptionChoices(exactAct.options)) {
      if (opt.toLowerCase().startsWith(partial)) {
        push(`${parts[0]} ${opt}`);
      }
    }
  }

  return candidates;
}

function handleCommandTabCompletion(): void {
  if ((!helpCommandMode && !helpRulesMode) || !STATE.helpSearchModal) return;
  const current = STATE.helpFilter || '';

  if (tabCompMatches.length > 0) {
    tabCompIndex = (tabCompIndex + 1) % tabCompMatches.length;
    tabCompStatus = `Tab ${tabCompIndex + 1}/${tabCompMatches.length}`;
    setHelpSearchInputText(tabCompMatches[tabCompIndex]);
    return;
  }

  const matches = buildTabCompletionCandidates(current);
  if (matches.length === 0) return;

  if (matches.length === 1) {
    tabCompMatches = [];
    tabCompIndex = -1;
    tabCompStatus = '';
    setHelpSearchInputText(matches[0]);
    return;
  }

  const lcp = longestCommonPrefix(matches);
  if (lcp.length > current.length) {
    tabCompMatches = matches;
    tabCompIndex = -1;
    tabCompStatus = `${matches.length} matches`;
    setHelpSearchInputText(lcp);
    return;
  }

  tabCompMatches = matches;
  tabCompIndex = 0;
  tabCompStatus = `Tab 1/${matches.length}`;
  setHelpSearchInputText(matches[0]);
}

function findHelpPaletteCommand(query: string): HelpPaletteCommand | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  return (
    HELP_PALETTE_COMMANDS.find(
      (c) => c.name === q || (c.aliases && c.aliases.includes(q))
    ) || null
  );
}

function filterHelpPaletteCommands(query: string): HelpPaletteCommand[] {
  const q = query.trim().toLowerCase();
  if (!q) return HELP_PALETTE_COMMANDS;
  return HELP_PALETTE_COMMANDS.filter((c) => {
    const hay = `${c.name} ${(c.aliases || []).join(' ')} ${c.desc}`.toLowerCase();
    return hay.includes(q);
  });
}

function scrollHelpOverlay(delta: number): void {
  if (!STATE.helpOpen) return;
  const maxOffset = Math.max(0, helpLastTotalLines - Math.max(1, helpLastPageSize));
  const next = Math.max(0, Math.min(maxOffset, helpScrollOffset + delta));
  if (next === helpScrollOffset) return;
  helpScrollOffset = next;
  renderHelpOverlay();
}

function bindHelpKeys(includeSearchTriggers: boolean): void {
  clearHelpKeys();
  const bindTemp = (key: string, mods: ModifierKey[], fn: () => void) => {
    const id = Key.on(key, mods, fn);
    if (id) STATE.helpKeys.push(id);
  };
  bindTemp('escape', [], () => closeHelpOverlay());
  bindTemp('pageUp', [], () => scrollHelpOverlay(-Math.max(1, helpLastPageSize - 2)));
  bindTemp('pageDown', [], () => scrollHelpOverlay(Math.max(1, helpLastPageSize - 2)));
  bindTemp('u', ['ctrl'], () => scrollHelpOverlay(-Math.max(1, Math.floor(helpLastPageSize / 2))));
  bindTemp('d', ['ctrl'], () => scrollHelpOverlay(Math.max(1, Math.floor(helpLastPageSize / 2))));
  bindTemp('home', ['ctrl'], () => scrollHelpOverlay(-99999));
  bindTemp('end', ['ctrl'], () => scrollHelpOverlay(99999));
  if ((helpCommandMode || helpRulesMode) && STATE.helpSearching) {
    bindTemp('tab', [], () => handleCommandTabCompletion());
    bindTemp('up', [], () => stepCommandHistory(1));
    bindTemp('down', [], () => stepCommandHistory(-1));
  } else {
    bindTemp('up', [], () => scrollHelpOverlay(-1));
    bindTemp('down', [], () => scrollHelpOverlay(1));
    bindTemp('k', ['ctrl'], () => scrollHelpOverlay(-1));
    bindTemp('j', ['ctrl'], () => scrollHelpOverlay(1));
  }
  if (includeSearchTriggers) {
    bindTemp('/', [], () => openHelpSearchInput(false));
    bindTemp('/', ['shift'], () => openHelpSearchInput(false));
    bindTemp('space', [], () => openHelpSearchInput(true));
  }
}

function buildDynamicHelpLines(includeUnbound = false): string[] {
  const lines: string[] = [];
  const keyColWidth = 28;

  for (const act of KEYBIND_ACTIONS) {
    const defKeys = getActionDefaultKeys(act);
    const addl = getAdditionalKeysForAction(act.name);
    const isBound = defKeys !== 'none' || addl.length > 0;
    if (!isBound && !includeUnbound) continue;

    let keyText = '';
    if (defKeys !== 'none' && addl.length > 0) {
      keyText = `${defKeys} (+${addl.join(', ')})`;
    } else if (defKeys !== 'none') {
      keyText = defKeys;
    } else if (addl.length > 0) {
      keyText = addl.join(', ');
    } else {
      keyText = `(${ALTMETA_LABEL}+/ cmd)`;
    }
    const actionTag = act.options ? `${act.name} ${act.options}` : act.name;
    lines.push(`${keyText.padEnd(keyColWidth, ' ')} : ${act.desc}  [${actionTag}]`);
  }

  if (STATE.keyOverrides.length > 0) {
    lines.push(`─── Custom Key Overrides (${STATE.keyOverrides.length}) ───`);
    STATE.keyOverrides.forEach((ov, idx) => {
      const fromLabel = ov.fromRaw || ov.fromSpec;
      if (ov.op === 'remove') {
        lines.push(`  #${idx + 1} remove  ${fromLabel}`);
      } else {
        const toLabel = ov.toRaw || ov.toSpec || '';
        const arrow = ov.op === 'rebind' ? '→' : '+→';
        lines.push(`  #${idx + 1} ${ov.op.padEnd(6, ' ')}  ${fromLabel} ${arrow} ${toLabel}`);
      }
    });
  }

  if (STATE.windowKeybinds.length > 0) {
    lines.push(`─── App / Window Shortcuts (${STATE.windowKeybinds.length} — CTRL+${ALTMETA_LABEL}+K) ───`);
    for (const kb of STATE.windowKeybinds) {
      const target = kb.matchClass ? `${kb.appName} [class]` : `${kb.appName}${kb.title ? ' — ' + kb.title.slice(0, 26) : ''}`;
      lines.push(`  ${kb.spec.padEnd(18, ' ')} : ${target}`);
    }
  }

  const vmKeyLines: string[] = [];
  for (const sid of Object.keys(STATE.screens)) {
    const ss = STATE.screens[sid];
    if (!ss) continue;
    for (const vm of ss.virtualMonitors) {
      if (!vm.keybinds || vm.keybinds.length === 0) continue;
      for (const kb of vm.keybinds) {
        vmKeyLines.push(`  ${kb.spec.padEnd(18, ' ')} : ${kb.action} ${vm.name}`);
      }
    }
  }
  if (vmKeyLines.length > 0) {
    lines.push(`─── Virtual Monitor Shortcuts (${vmKeyLines.length} — ${META_LABEL}+F8) ───`);
    lines.push(...vmKeyLines);
  }

  return lines;
}

function filterHelpLines(query: string): { matched: string[]; total: number } {
  const q = (query || '').trim().toLowerCase();
  const lines = buildDynamicHelpLines(Boolean(q));
  if (!q) return { matched: lines, total: lines.length };
  const tokens = q.split(/\s+/).filter(Boolean);
  const matched = lines.filter((line) => {
    if (line.startsWith('───')) return false;
    const lower = line.toLowerCase();
    return tokens.every((tok) => lower.includes(tok));
  });
  return { matched, total: lines.length };
}

function buildKeyOverridesHelpLines(rawRest: string, isUnkeybind = false): string[] {
  const lines: string[] = [];
  if (STATE.keyOverrides.length > 0) {
    lines.push('─── Active Overrides ───');
    const rmMatch = isUnkeybind
      ? ['', rawRest]
      : rawRest.match(/^(?:remove|rm|del|delete)\s*(.*)$/i);
    const numTokens = rmMatch ? rmMatch[1].trim().split(/[\s,]+/).filter(Boolean) : [];
    const allNums = numTokens.length > 0 && numTokens.every((t) => /^\d+$/.test(t));
    const selectedNums = allNums ? new Set(numTokens.map((t) => parseInt(t, 10))) : null;

    STATE.keyOverrides.forEach((ov, idx) => {
      const num = idx + 1;
      const mark = selectedNums && selectedNums.has(num) ? '✗' : ' ';
      const curFromSpec = ov.action
        ? ov.fromRaw || ov.fromSpec
        : (ov.fromRaw ? parseVimKeySpec(ov.fromRaw)?.spec : null) || ov.fromSpec;
      const fromLabel =
        !ov.action && ov.fromRaw && ov.fromRaw !== curFromSpec
          ? `${ov.fromRaw} (${curFromSpec})`
          : curFromSpec;
      if (ov.op === 'remove') {
        lines.push(`${mark} ${String(num).padStart(2, ' ')} │ remove  ${fromLabel}`);
      } else {
        const curToSpec = (ov.toRaw ? parseVimKeySpec(ov.toRaw)?.spec : null) || ov.toSpec || '';
        const toLabel =
          ov.toRaw && ov.toRaw !== curToSpec ? `${ov.toRaw} (${curToSpec})` : curToSpec;
        const arrow = ov.op === 'rebind' ? '→' : '+→';
        lines.push(`${mark} ${String(num).padStart(2, ' ')} │ ${ov.op.padEnd(6, ' ')}  ${fromLabel} ${arrow} ${toLabel}`);
      }
    });
  }

  if (!isUnkeybind) {
    // Strip leading "add " / "rebind " when filtering the action catalog live
    const stripped = rawRest.trim().replace(/^(?:add|rebind)\s+/i, '');
    const filterTok = stripped.split(/\s+/)[0]?.toLowerCase() || '';

    if (!filterTok) {
      // Unfiltered: show ALL available actions in a compact multi-column grid (fish tab / dir /w style)
      const sortedNames = KEYBIND_ACTIONS.map((a) => {
        const hasAddl = getAdditionalKeysForAction(a.name).length > 0;
        return hasAddl ? `${a.name}*` : a.name;
      }).sort();
      const cols = 4;
      const colWidth = 19;
      lines.push(`─── Mappable Actions (${KEYBIND_ACTIONS.length} — type name after "kb " to inspect/bind) ───`);
      for (let i = 0; i < sortedNames.length; i += cols) {
        const row = sortedNames
          .slice(i, i + cols)
          .map((n) => n.padEnd(colWidth, ' '))
          .join('')
          .trimEnd();
        lines.push(`  ${row}`);
      }
    } else {
      const matchedActions = KEYBIND_ACTIONS.filter((a) =>
        `${a.name} ${a.options || ''} ${getActionDefaultKeys(a)} ${a.desc}`.toLowerCase().includes(filterTok)
      );
      const maxShown = 14;
      const shownActions = matchedActions.slice(0, maxShown);
      const countNote =
        matchedActions.length > maxShown
          ? ` (showing ${maxShown}/${matchedActions.length})`
          : ` (${matchedActions.length})`;
      lines.push(`─── Matching Actions${countNote} ───`);

      if (shownActions.length === 0) {
        lines.push(`  (No action matching "${filterTok}")`);
      } else {
        for (const act of shownActions) {
          const optsPart = act.options ? ` ${act.options}` : '';
          const addl = getAdditionalKeysForAction(act.name);
          const addlStr = addl.length > 0 ? addl.join(', ') : 'none';
          lines.push(`  ${act.name}${optsPart}  default (${getActionDefaultKeys(act)})  additional (${addlStr})`);
          lines.push(`    ${act.desc}`);
        }
      }
    }
  }

  lines.push(
    '─── Usage (aliases: kb = keybind, ukb = unkeybind) ───',
    '  kb <action> [opt] <key>       : Bind action (e.g. kb zoom m-z | kb focus left a-left)',
    '  kb rebind|add <old> <new>     : Move or duplicate a built-in shortcut',
    '  ukb <key | # # ...>           : Disable shortcut or remove override #  │  kb reset'
  );
  return lines;
}

function buildMetaHelpLines(): string[] {
  return [
    `  Current META    : ${META_LABEL}`,
    `  Current ALTMETA : ${ALTMETA_LABEL}`,
    '─── Usage (modifiers: c=Ctrl, a=Alt, s=Shift, m=Cmd) ───',
    '  meta c-a            : Set META=Ctrl+Alt, ALTMETA=Ctrl+Alt+Shift',
    '  meta c-a-m          : Set META=Ctrl+Alt+Cmd (Hyper), ALTMETA=+Shift',
    '  meta a c-s          : Set META=Alt and ALTMETA=Ctrl+Shift explicitly',
    '  meta altmeta m-s    : Change ALTMETA only (keep current META)',
    '  meta reset          : Restore default META=Alt, ALTMETA=Alt+Shift',
  ];
}

const ACTION_OPTION_HELP: Record<string, Record<string, string>> = {
  'demand-auto-jump': {
    none: 'Disable auto-jump; flag demanding windows in HUD only (META+I / META+O to jump)',
    off: 'Alias for none; disable auto-jump',
    all: 'Auto-jump on activate, spawn, and title triggers',
    activate: 'Auto-jump when a parked window is activated (Cmd+Tab, Cmd+~, Exposé, Dock)',
    spawn: 'Auto-jump when a new window spawns onto a hidden workspace (rules / exec-on-tag)',
    title: 'Auto-jump when a hidden window changes title (e.g. unread badge / chat ping)',
    '+activate': 'Add activate trigger to current demand-auto-jump set',
    '+spawn': 'Add spawn trigger to current demand-auto-jump set',
    '+title': 'Add title trigger to current demand-auto-jump set',
    '-activate': 'Remove activate trigger from current demand-auto-jump set',
    '-spawn': 'Remove spawn trigger from current demand-auto-jump set',
    '-title': 'Remove title trigger from current demand-auto-jump set',
  },
  'header-type': {
    top_bar_active: 'Full-width top bar showing only the active frame tabs',
    top_bar_active_msplit: 'top_bar_active + keep per-frame tab headers on splits below top',
    top_bar_floating_above: 'Centered floating top bar rendered above tiled windows',
    top_bar_floating_above_msplit: 'top_bar_floating_above for top row + per-frame tab headers on splits below top',
    top_bar_floating_below: 'Centered floating top bar rendered below windows (visible on desktop-bg)',
    top_bar_floating_below_msplit: 'top_bar_floating_below for top row + per-frame tab headers on splits below top',
    top_bar_overwrite: 'Top bar drawn over the top edge without reserving tiling height',
    top_bar_overwrite_msplit: 'top_bar_overwrite for top row + per-frame tab headers on splits below top',
    msplit: 'Toggle _msplit variant on current top_bar_* header type',
    ws_bar: 'Compact workspace-only status bar (no frame tab strip)',
    hud_bar: 'Corner HUD overlay (no top bar)',
    auto: 'Reset to platform default (top_bar_active when desktop-bg is on, else hud_bar)',
  },
  'header-pad': {
    top: 'Set or +/- adjust fnwm tab header top padding in px (0..200, e.g. header-pad top 18)',
    bottom: 'Set or +/- adjust tab header bottom padding in px (0..200, e.g. header-pad bottom 4)',
    clear: 'Reset tab header top/bottom padding to 0',
  },
  'title-when': {
    always: 'Show title bar above every tiled window and tabbed bar on max frames (default)',
    multiple_tabs: 'Show tabbed title bar only on max frames with 2 or more windows',
    one_tab: 'Show title/tab bar on max frames with 1 or more windows',
    never: 'Hide herbstluftwm title bars on desktop-bg',
    toggle: 'Toggle herbstluftwm title bars between never and active setting',
  },
  'float-placement': {
    client: 'Keep client-requested floating window size and position without resizing/cascading (default)',
    cascade: 'Cascade newly floated windows with default 62-72% geometry and +28px offset',
    toggle: 'Toggle floating placement between client and cascade',
  },
  wallpaper: {
    on: 'Show OS desktop wallpaper behind desktop-bg (transparent backdrop; bars/headers unchanged)',
    off: 'Use solid theme desktop backdrop color (default)',
    toggle: 'Toggle desktop wallpaper visibility on/off',
  },
  'winos-appbar': {
    on: 'Reserve Windows OS work area via SHAppBarMessage for workspace/header bars (default)',
    off: 'Use WM-only monitor padding without reserving Windows OS work area',
    toggle: 'Toggle Windows OS AppBar work-area reservation on/off',
  },
  theme: {
    next: 'Cycle to next theme for the active WM mode',
    prev: 'Cycle to previous theme for the active WM mode',
    default: 'Reset to official default theme (hlwm: default, fnwm: newviolet)',
    nord: '[hlwm synthesized] Polar Night & Frost blue',
    gruvbox: '[hlwm synthesized] Gruvbox dark olive & warm charcoal',
    dracula: '[hlwm synthesized] Dracula dark purple',
    solarized: '[hlwm synthesized] Solarized Dark teal & blue',
    amber: '[hlwm synthesized] Warm dark amber',
    monochrome: '[hlwm synthesized] Neutral monochrome',
    newviolet: '[fnwm official] look_newviolet (violet / dark)',
    brownsteel: '[fnwm official] look_brownsteel (steel blue / charcoal)',
    clean: '[fnwm official] look_clean (slate / muted teal)',
    cleanios: '[fnwm official] look_cleanios (gold / light grey)',
    cleanviolet: '[fnwm official] look_cleanviolet (violet / light grey)',
    dusky: '[fnwm official] look_dusky (dusky maroon / charcoal)',
    greenlight: '[fnwm official] look_greenlight (dark forest / green)',
    greyviolet: '[fnwm official] look_greyviolet (violet / embossed grey)',
    ios: '[fnwm official] look_ios (embossed gold / light grey)',
    paper: '[fnwm official] look_paper (flat dark plum)',
    simpleblue: '[fnwm official] look_simpleblue (navy / charcoal)',
    dynamic: 'Dynamic accent theme (sources: auto | accent | wallpaper | window)',
  },
  'dynamic-theme': {
    auto: 'Default (1): wallpaper dominant color with OS accent fallback',
    accent: 'OS system accent color + dark/light polarity (0 permissions, instant)',
    wallpaper: 'Dominant color from current desktop wallpaper',
    window: 'Live content-band sample of focused window (needs Screen Recording on macOS)',
  },
  'desktop-bg': {
    on: 'Show solid desktop backdrop behind tiled windows',
    off: 'Hide desktop backdrop (normal wallpaper)',
    toggle: 'Toggle desktop backdrop on/off',
  },
  autoapply: {
    on: 'Auto-apply window & workspace rules on open, startup, and new workspaces',
    off: 'Disable automatic rule application (use apply manually)',
    toggle: 'Toggle rule auto-application on/off',
  },
  gap: {
    toggle: 'Toggle gap between 0px and saved/default gap (4px)',
    '+': 'Increase inter-frame gap by 2px',
    '-': 'Decrease inter-frame gap by 2px',
  },
  'wm-mode': {
    hlwm: 'herbstluftwm mode (manual splits, per-frame layouts, first-class floats)',
    fakenotion: 'fakeNotionWM mode (Notion-style tabbed frames, floating frames)',
  },
  'set-layout': {
    vertical: 'Stack clients top-to-bottom inside active frame',
    horizontal: 'Tile clients left-to-right inside active frame',
    max: 'Full-frame tabbed stack (parks inactive tabs off-screen)',
    grid: '2D grid of clients inside active frame',
  },
  'layout-preset': {
    full: 'Single full-screen root frame',
    half: '50/50 vertical split (Left | Right)',
    third: '67/33 vertical split (Main | Side)',
    middle: '3-column centered main layout (20 | 60 | 20)',
    '3col': 'Equal 3-column layout (33 | 33 | 33)',
  },
  'vm-preset': {
    cycle: 'Cycle virtual monitor presets (1 -> 2 -> 3)',
    '1': 'Single physical monitor (dock all VMs)',
    '2': 'Dual-head 50/50 split (Physical | VM1)',
    '3': 'Triple-column split (Physical | VM1 | VM2)',
  },
  'last-win': {
    ws: 'Jump to previously focused window in current workspace',
    other: 'Jump to previously focused window in another workspace',
    any: 'Jump to previously focused window across all workspaces',
  },
  'flip-ratio': {
    stay: 'Keep focus on the same side after flipping split ratio',
    jump: 'Follow focused content to the opposite side',
  },
  'swap-sides': {
    stay: 'Keep focus on the same side after swapping split children',
    jump: 'Follow focused content to the opposite side',
  },
};

function getActionCurrentValue(name: string): string | null {
  switch (name) {
    case 'demand-auto-jump': {
      const active = Array.from(STATE.demandAutoJump);
      return active.length > 0 ? active.join(', ') : 'none';
    }
    case 'header-type':
      return STATE.headerType;
    case 'title-when':
      return STATE.titleWhen;
    case 'float-placement':
      return STATE.floatPlacement;
    case 'wallpaper':
      return STATE.bgWallpaper ? 'on' : 'off';
    case 'winos-appbar':
      return STATE.winosAppbar ? 'on' : 'off';
    case 'theme':
      if (STATE.fakeNotionWM) {
        return STATE.fnwmTheme === 'dynamic'
          ? `dynamic (${STATE.dynamicThemeSource})`
          : `look_${STATE.fnwmTheme}`;
      }
      return STATE.hlwmTheme === 'dynamic'
        ? `dynamic (${STATE.dynamicThemeSource})`
        : STATE.hlwmTheme;
    case 'dynamic-theme':
      return STATE.dynamicThemeSource;
    case 'header-pad': {
      const ss = getScreenState(currentScreen());
      const ht = ss?.physicalPad?.headerTop || 0;
      const hb = ss?.physicalPad?.headerBottom || 0;
      return `HT:${ht} HB:${hb}`;
    }
    case 'desktop-bg':
      return STATE.desktopBg ? 'on' : 'off';
    case 'hud':
      return STATE.hudVisible ? 'on' : 'off';
    case 'tab-bars':
      return CONFIG.SHOW_FRAME_TAB_BARS ? 'on' : 'off';
    case 'gap':
      return `${CONFIG.GAP}px`;
    default:
      return null;
  }
}

function buildCommandPaletteBodyLines(rawCmdText: string, cmdQuery: string): string[] {
  const lines: string[] = [];
  const matchedCmds = filterHelpPaletteCommands(cmdQuery);

  if (!cmdQuery) {
    if (STATE.commandHistory.length > 0) {
      const recent = STATE.commandHistory.slice(0, 5);
      lines.push(`─── Recent History (${STATE.commandHistory.length} saved — ↑/↓ or Tab) ───`);
      lines.push(`  ${recent.join('  │  ')}`);
    }
    lines.push('─── Built-in Commands ───');
    for (const c of matchedCmds) {
      lines.push(`  ${c.name}`.padEnd(14, ' ') + `: ${c.desc}`);
    }
    const sortedNames = KEYBIND_ACTIONS.map((a) => a.name).sort();
    const cols = 4;
    const colWidth = 19;
    lines.push(`─── WM Actions (${KEYBIND_ACTIONS.length} — type <action> [arg] + Enter, Tab to complete) ───`);
    for (let i = 0; i < sortedNames.length; i += cols) {
      const row = sortedNames
        .slice(i, i + cols)
        .map((n) => n.padEnd(colWidth, ' '))
        .join('')
        .trimEnd();
      lines.push(`  ${row}`);
    }
    return lines;
  }

  const parts = rawCmdText.trim().split(/\s+/).filter(Boolean);
  const firstTok = (parts[0] || '').toLowerCase();
  const argText = parts.slice(1).join(' ');

  const matchedHistory = STATE.commandHistory
    .filter((h) => h.toLowerCase().includes(cmdQuery))
    .slice(0, 4);
  if (matchedHistory.length > 0) {
    lines.push(`─── Matching History (↑/↓ or Tab) ───`);
    lines.push(`  ${matchedHistory.join('  │  ')}`);
  }

  if (matchedCmds.length > 0 && parts.length === 1) {
    for (const c of matchedCmds) {
      lines.push(`  ${c.name}`.padEnd(14, ' ') + `: ${c.desc}`);
    }
  }

  const exactAct = KEYBIND_ACTIONS.find((a) => a.name.toLowerCase() === firstTok);
  const matchedActs = exactAct
    ? [exactAct]
    : KEYBIND_ACTIONS.filter((a) =>
        `${a.name} ${a.options || ''} ${a.desc}`.toLowerCase().includes(firstTok)
      );

  if (matchedActs.length > 0) {
    if (lines.length > 0) {
      lines.push(`─── Matching WM Actions (${matchedActs.length}) ───`);
    }
    const maxShown = 12;
    for (const act of matchedActs.slice(0, maxShown)) {
      const optsPart = act.options ? ` ${act.options}` : '';
      const readyTag =
        exactAct && argText
          ? act.resolve(argText)
            ? '  [✓ ready]'
            : '  [invalid arg]'
          : '';
      const curVal = getActionCurrentValue(act.name);
      const curPart = curVal !== null ? ` (current: ${curVal})` : '';
      lines.push(`  ${act.name}${curPart}${optsPart}${readyTag}`);
      lines.push(`    ${act.desc}  (kb: ${getActionDefaultKeys(act)})`);
      if (exactAct && act.name === exactAct.name) {
        const optMap = ACTION_OPTION_HELP[act.name];
        if (
          act.name === 'theme' &&
          parts.length >= 2 &&
          (parts[1].toLowerCase() === 'dynamic' || parts[1].toLowerCase() === 'auto')
        ) {
          const dynMap = ACTION_OPTION_HELP['dynamic-theme'] || {};
          const subTok = parts.length >= 3 ? parts[2].toLowerCase() : '';
          lines.push(`  > dynamic (current source: ${STATE.dynamicThemeSource}) :`);
          for (const [k, desc] of Object.entries(dynMap)) {
            if (!subTok || k.startsWith(subTok)) {
              const mark = k === STATE.dynamicThemeSource ? '*' : ' ';
              lines.push(`   ${mark}${k.padEnd(13, ' ')} : ${desc}`);
            }
          }
        } else if (optMap) {
          const lastTok = parts.length >= 2 ? parts[parts.length - 1].toLowerCase() : '';
          const exactHelp = lastTok ? optMap[lastTok] : undefined;
          if (exactHelp) {
            lines.push(`  > ${lastTok} : ${exactHelp}`);
          } else {
            const entries = Object.entries(optMap).filter(
              ([k]) => !lastTok || k.startsWith(lastTok)
            );
            for (const [k, desc] of entries.slice(0, 6)) {
              lines.push(`    ${k.padEnd(14, ' ')} : ${desc}`);
            }
            if (entries.length > 6) {
              lines.push(`    ... +${entries.length - 6} more options (Tab to cycle)`);
            }
          }
        }
      }
    }
    if (matchedActs.length > maxShown) {
      lines.push(`  ... +${matchedActs.length - maxShown} more`);
    }
  }

  if (lines.length === 0) {
    lines.push(`  (No command or action matching "${cmdQuery}")`);
  }
  return lines;
}

const RULE_OPTION_HELP: Record<string, string> = {
  class: 'Exact case-insensitive app name match (or /regex/i); bare uses focused window',
  app: 'Alias for class; exact case-insensitive app name match (or /regex/i)',
  bundle_id: 'Exact case-insensitive bundle ID match (or /regex/i); bare uses focused window',
  bundle: 'Alias for bundle_id; exact case-insensitive bundle ID match (or /regex/i)',
  title: 'Case-insensitive substring title match (or /regex/i); bare uses focused window',
  ws: 'Workspace rule target: ws=<1..N|sp|*> or bare for current workspace',
  sp: 'Scratchpad target (workspace rule or tag=sp)',
  tag: 'Route matching window to workspace (1..N, name) or Scratchpad (sp)',
  floating: 'on = float window/WS; off = force tiled',
  'ws-float': 'on = float entire workspace; off = tiled workspace',
  pseudotile: 'on = center window at preferred size inside tile; off = fill tile',
  pin: 'on = sticky floating across all workspaces; off = unpin',
  scratchpad: 'on = route window into Scratchpad; off = keep in workspace',
  shade: 'on = start rolled up to title bar; off = unshaded',
  size: 'WxH, W%xH%, %, or bare (live size) for both float and pseudotile',
  'size-f': 'Float/pin size (WxH, W%xH%, %, or bare live size)',
  'size-p': 'Pseudotile size (WxH, W%xH%, %, or bare live size)',
  pos: 'center, edges/corners, x%,y%, x,y, or bare (live pos) for float & pseudotile',
  'pos-f': 'Float position (center, corners, x%,y%, x,y, or bare live pos)',
  'pos-p': 'Pseudotile position (center, corners, x%,y%, x,y, or bare live pos)',
  geom: 'Bare shorthand capturing both live size and position',
  focus: 'on = focus window on open; off = open without stealing focus',
  switchtag: 'on = switch to tag=<ws> when opened; off = stay on current WS',
  manage: 'off = ignore window completely; on = manage normally',
  once: 'on = delete rule automatically after first match',
  keys_inactive: 'on = disable all WM hotkeys while focused, off = clear, or comma-separated specs',
  keys_panel_enable: 'all, off, or comma-separated panels/keys kept active during keys_inactive',
  preset: 'Workspace split preset: full, half, third, middle, 3col',
  layout: 'Workspace frame layout: vertical, horizontal, max, grid',
  ratio: 'Root split ratio 10..90 (percentage for first child)',
  autoapply: 'on / off / toggle auto-applying rules on open, startup, and new workspaces',
};

function resolveRuleTokenHelp(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const toks = trimmed.split(/\s+/).filter(Boolean);
  if (toks.length === 0) return null;
  const lastTok = toks[toks.length - 1];
  const eqIdx = lastTok.indexOf('=');
  const rawKey = (eqIdx >= 0 ? lastTok.slice(0, eqIdx) : lastTok).toLowerCase();
  const rawVal = eqIdx >= 0 ? lastTok.slice(eqIdx + 1).toLowerCase() : '';
  if (rawKey === 'preset' && rawVal && ACTION_OPTION_HELP['layout-preset']?.[rawVal]) {
    return `preset=${rawVal} : ${ACTION_OPTION_HELP['layout-preset'][rawVal]}`;
  }
  if (rawKey === 'layout' && rawVal && ACTION_OPTION_HELP['set-layout']?.[rawVal]) {
    return `layout=${rawVal} : ${ACTION_OPTION_HELP['set-layout'][rawVal]}`;
  }
  if (toks[0].toLowerCase() === 'autoapply' && toks.length >= 2 && ACTION_OPTION_HELP.autoapply?.[rawKey]) {
    return `autoapply ${rawKey} : ${ACTION_OPTION_HELP.autoapply[rawKey]}`;
  }
  if (RULE_OPTION_HELP[rawKey]) {
    return `${rawKey} : ${RULE_OPTION_HELP[rawKey]}`;
  }
  return null;
}

function buildRulesPanelBodyLines(rawText: string): string[] {
  const lines: string[] = [];
  const info = rulesPanelWinInfo || getCurrentWindowInfo();

  lines.push('─── Current Window Info ───');
  if (info.win) {
    const truncTitle =
      info.title.length > 64 ? `${info.title.slice(0, 61)}...` : info.title || '(untitled)';
    const matchedNums: string[] = [];
    STATE.windowRules.forEach((r, idx) => {
      if (doesRuleMatchInfo(r, info)) matchedNums.push(`#${idx + 1}`);
    });
    lines.push(`  app       : ${info.appName || '(unknown)'}`);
    lines.push(`  class     : ${info.className || '(unknown)'}`);
    lines.push(`  bundle_id : ${info.bundleId || '(none)'}`);
    lines.push(`  title     : ${truncTitle}`);
    lines.push(
      `  location  : ${info.locLabel}  │  pid: ${info.pid ?? '?'}  │  hash: ${info.hash ?? '?'}`
    );
    lines.push(
      `  state     : ${info.stateLabel}  │  frame: ${info.frameLabel}  │  matched: ${
        matchedNums.length > 0 ? matchedNums.join(', ') : 'none'
      }`
    );
  } else {
    lines.push('  (No active window focused)');
  }
  const curWsInfo = getCurrentWorkspaceRuleInfo();
  lines.push(
    `  workspace : ${curWsInfo.label} (target: ws=${curWsInfo.target} │ layout: ${curWsInfo.layout} │ ${curWsInfo.frameCount} frame${curWsInfo.frameCount === 1 ? '' : 's'} │ ${curWsInfo.isFloating ? '☁ FLOAT' : 'tiled'})`
  );

  const trimmed = rawText.trim();
  const isUnruleDraft = /^unrule(?:\s|$)/i.test(trimmed);
  const isRuleDraft = /^rule(?:\s|$)/i.test(trimmed);
  const unruleArgs = isUnruleDraft ? trimmed.replace(/^unrule\s*/i, '') : '';
  const ruleArgs = isRuleDraft ? trimmed.replace(/^rule\s*/i, '') : '';
  const isWsRuleDraft = isRuleDraft && ruleArgs.length > 0 && isWorkspaceRuleInput(ruleArgs);
  const isWsUnruleDraft = isUnruleDraft && unruleArgs.length > 0 && isWorkspaceUnruleInput(unruleArgs);

  let unruleTargetSet: Set<number> | null = null;
  let unruleWillClearRule = false;
  let unruleClearAll = false;
  let unruleParsed: ReturnType<typeof parseUnruleArgs> | null = null;
  let wsUnruleTargetSet: Set<number> | null = null;
  let wsUnruleWillClearRule = false;
  let wsUnruleClearAll = false;
  let wsUnruleParsed: ReturnType<typeof parseWorkspaceUnruleArgs> | null = null;

  if (isUnruleDraft && unruleArgs) {
    const uLow = unruleArgs.trim().toLowerCase();
    if (uLow === 'clear' || uLow === 'all') {
      unruleClearAll = true;
      wsUnruleClearAll = true;
    } else if (isWsUnruleDraft) {
      wsUnruleParsed = parseWorkspaceUnruleArgs(unruleArgs);
      if (wsUnruleParsed.ok) {
        wsUnruleClearAll = wsUnruleParsed.clearAllWs;
        wsUnruleWillClearRule = wsUnruleParsed.clearRule;
        if (!wsUnruleClearAll) {
          wsUnruleTargetSet = new Set(
            resolveTargetWorkspaceRuleIndices(wsUnruleParsed.ruleIndices, wsUnruleParsed.target)
          );
        }
      }
    } else {
      unruleParsed = parseUnruleArgs(unruleArgs, info);
      if (unruleParsed.ok) {
        unruleClearAll = unruleParsed.clearAll;
        unruleWillClearRule = unruleParsed.clearRule;
        if (!unruleClearAll) {
          unruleTargetSet = new Set(
            resolveTargetRuleIndices(unruleParsed.ruleIndices, unruleParsed.match)
          );
        }
      }
    }
  }

  lines.push(`─── Window Rules (${STATE.windowRules.length}) ───`);
  if (STATE.windowRules.length === 0) {
    lines.push('  (No window rules yet — e.g. rule class/title tag=2 floating=on)');
  } else {
    STATE.windowRules.forEach((r, idx) => {
      let mark = ' ';
      if (unruleClearAll) {
        mark = '✗';
      } else if (unruleTargetSet && unruleTargetSet.has(idx)) {
        mark = unruleWillClearRule ? '✗' : '~';
      } else if (info.win && doesRuleMatchInfo(r, info)) {
        mark = '●';
      }
      lines.push(
        `${mark} ${String(idx + 1).padStart(2, ' ')} │ ${formatRuleMatch(r.match)}  →  ${formatRuleActions(r.actions)}`
      );
    });
  }

  lines.push(`─── Workspace Rules (${STATE.workspaceRules.length}) ───`);
  if (STATE.workspaceRules.length === 0) {
    lines.push('  (No workspace rules yet — e.g. rule ws=2 preset=half layout=max | rule ws=sp floating=on)');
  } else {
    STATE.workspaceRules.forEach((r, idx) => {
      let mark = ' ';
      const matchesCurWs =
        r.target === '*' ||
        r.target.toLowerCase() === curWsInfo.target.toLowerCase() ||
        curWsInfo.label.toLowerCase().includes(r.target.toLowerCase());
      if (wsUnruleClearAll) {
        mark = '✗';
      } else if (wsUnruleTargetSet && wsUnruleTargetSet.has(idx)) {
        mark = wsUnruleWillClearRule ? '✗' : '~';
      } else if (matchesCurWs) {
        mark = '●';
      }
      lines.push(
        `${mark} ${`W${idx + 1}`.padStart(2, ' ')} │ ws=${r.target}  →  ${formatWorkspaceRuleActions(r.actions)}`
      );
    });
  }

  if (isWsRuleDraft) {
    const parsed = parseWorkspaceRuleArgs(ruleArgs);
    lines.push('─── Live Preview (Workspace Rule) ───');
    if (parsed.ok) {
      lines.push(`  ✓ ws=${parsed.target}  →  ${formatWorkspaceRuleActions(parsed.actions)}`);
    } else {
      lines.push(`  … ${parsed.error}`);
    }
  } else if (isRuleDraft && ruleArgs) {
    const parsed = parseRuleArgs(ruleArgs, info);
    lines.push('─── Live Preview (Window Rule) ───');
    if (parsed.ok) {
      const defNote = parsed.defaultedToCurrentClass ? ' (default: current class)' : '';
      lines.push(
        `  ✓ ${formatRuleMatch(parsed.match)}  →  ${formatRuleActions(parsed.actions)}${defNote}`
      );
    } else {
      lines.push(`  … ${parsed.error}`);
    }
  } else if (isUnruleDraft && unruleArgs) {
    lines.push('─── Live Preview ───');
    if (unruleClearAll && wsUnruleClearAll) {
      lines.push(
        `  ✗ Will clear ALL rules (${STATE.windowRules.length} window, ${STATE.workspaceRules.length} workspace)`
      );
    } else if (wsUnruleParsed) {
      if (wsUnruleParsed.ok) {
        const count = wsUnruleTargetSet ? wsUnruleTargetSet.size : 0;
        if (wsUnruleParsed.clearAllWs) {
          lines.push(`  ✗ Will clear ALL ${STATE.workspaceRules.length} workspace rule(s)`);
        } else if (count === 0) {
          lines.push('  … No existing workspace rule matches this unrule target');
        } else if (wsUnruleParsed.clearRule) {
          lines.push(`  ✗ Will remove ${count} matching workspace rule(s)`);
        } else {
          lines.push(
            `  ~ Will remove [${wsUnruleParsed.attrKeys.join(', ')}] from ${count} matching workspace rule(s)`
          );
        }
      } else {
        lines.push(`  … ${wsUnruleParsed.error}`);
      }
    } else if (unruleParsed) {
      if (unruleParsed.ok) {
        const count = unruleTargetSet ? unruleTargetSet.size : 0;
        if (count === 0) {
          lines.push('  … No existing rule matches this unrule target');
        } else if (unruleParsed.clearRule) {
          lines.push(`  ✗ Will remove ${count} matching rule(s)`);
        } else {
          lines.push(
            `  ~ Will remove [${unruleParsed.attrKeys.map((k) => RULE_ACTION_CLI_NAMES[k]).join(', ')}] from ${count} matching rule(s)`
          );
        }
      } else {
        lines.push(`  … ${unruleParsed.error}`);
      }
    }
  }

  const ruleTokHelp = resolveRuleTokenHelp(rawText);
  if (ruleTokHelp) {
    lines.push(`  > ${ruleTokHelp}`);
  }

  lines.push(
    '─── Commands (any order; bare class/title/bundle_id/ws/sp = current window/WS) ───',
    '  rule <match> <attrs...>           : Window rule (e.g. rule class/title tag=2 floating=on)',
    '  rule ws[=<#|sp|*>] <ws-attrs...>  : Workspace rule (preset= layout= ratio= ws-float=on|off)',
    '  unrule <#|w#|match> [attrs|clear] : Remove specific attr (e.g. unrule w1 layout) or clear rule',
    '  apply / unapply [#|w#|match]      : Apply or revert window & workspace rules now',
    `  autoapply [on|off|toggle]         : Auto-apply rules on new windows/WS/startup (currently ${STATE.rulesAutoApply ? 'ON' : 'OFF'})`,
    '  clear                             : Remove all window & workspace rules',
    '  Win Attrs: tag=<ws|sp> floating=on|off pseudotile=on|off pin=on|off scratchpad=on|off shade=on|off',
    '             size[-f|-p][=<WxH|%>] pos[-f|-p][=<center|top-right|x,y>] geom keys_inactive=on|off|<keys>',
    '             keys_panel_enable=<all|off|help,command,rules,goto,pull,send-ws,vm,ws,keybind,shell> focus/switchtag/manage/once',
    '  WS  Attrs: preset=<full|half|third|middle|3col> layout=<vertical|horizontal|max|grid> ratio=<10..90> floating=on|off'
  );
  return lines;
}

function executeRulesPanelInput(
  cmdQuery: string,
  info?: CurrentWindowInfo | null,
  allowBareClear = false
): { handled: boolean; ok: boolean; message: string } {
  const trimmed = cmdQuery.trim();
  const low = trimmed.toLowerCase();
  if (allowBareClear && low === 'clear') {
    const res = executeUnruleCommand('clear', info || undefined);
    return { handled: true, ...res };
  }
  if (/^rule(?:\s+|$)/i.test(trimmed)) {
    const args = trimmed.replace(/^rule\s*/i, '');
    const res = executeRuleCommand(args, info || undefined);
    return { handled: true, ...res };
  }
  if (/^unrule(?:\s+|$)/i.test(trimmed)) {
    const args = trimmed.replace(/^unrule\s*/i, '');
    const res = executeUnruleCommand(args, info || undefined);
    return { handled: true, ...res };
  }
  if (/^apply(?:\s+|$)/i.test(trimmed)) {
    const args = trimmed.replace(/^apply\s*/i, '');
    const res = applyRulesToOpenWindows(args, info || undefined);
    return { handled: true, ...res };
  }
  if (/^unapply(?:\s+|$)/i.test(trimmed)) {
    const args = trimmed.replace(/^unapply\s*/i, '');
    const res = unapplyRulesFromOpenWindows(args, info || undefined);
    return { handled: true, ...res };
  }
  if (/^autoapply(?:\s+|$)/i.test(trimmed)) {
    const args = trimmed.replace(/^autoapply\s*/i, '');
    const res = setRulesAutoApply(args || 'toggle');
    return { handled: true, ...res };
  }
  return { handled: false, ok: false, message: '' };
}

function renderHelpOverlay(filterQuery?: string): void {
  const scr = currentScreen();
  if (!scr) return;
  if (filterQuery !== undefined) {
    const nextFilter = String(filterQuery || '');
    if (nextFilter !== STATE.helpFilter) {
      helpScrollOffset = 0;
    }
    STATE.helpFilter = nextFilter;
  }

  const isRulesMode = helpRulesMode;
  const isCmdMode = helpCommandMode;
  const rawCmdText = STATE.helpFilter;
  const cmdQuery = rawCmdText.trim().toLowerCase();
  const trimmedCmd = rawCmdText.trimStart();
  const isDebugCmd = isCmdMode && cmdQuery === 'debug';
  const isUnkeybindCmd = isCmdMode && /^(?:unkeybind|ukb)\s/i.test(trimmedCmd);
  const isKeyCmd = isCmdMode && (isUnkeybindCmd || /^(?:keybind|kb)\s/i.test(trimmedCmd));
  const isMetaCmd = isCmdMode && (cmdQuery === 'meta' || /^meta\s/i.test(trimmedCmd));
  const keyRest = isKeyCmd
    ? trimmedCmd.replace(/^(?:keybind|kb|unkeybind|ukb)\s*/i, '')
    : '';
  const helpResult =
    isCmdMode || isRulesMode ? { matched: [], total: 0 } : filterHelpLines(STATE.helpFilter);
  const matched = helpResult.matched;
  const hasFilter = STATE.helpFilter.trim().length > 0;
  const wmTitle = STATE.fakeNotionWM ? 'herbstluftwm (fakeNotion)' : 'herbstluftwm';
  const tabBadge = tabCompStatus ? ` │ ${tabCompStatus}` : '';
  const autoBadge = `Auto-Apply: ${STATE.rulesAutoApply ? 'ON' : 'OFF'}`;
  const baseHeader = isRulesMode
    ? `─── ${wmTitle} Window Rules (CTRL+${META_LABEL}+/) │ ${autoBadge}${tabBadge} ───`
    : isDebugCmd
    ? `─── ${wmTitle} Debug Report (Press Enter to copy to clipboard) ───`
    : isKeyCmd
    ? `─── ${wmTitle} Key Overrides (keybind|kb │ unkeybind|ukb)${tabBadge} ───`
    : isMetaCmd
    ? `─── ${wmTitle} Modifier Remap (meta <mods> [altmetaMods])${tabBadge} ───`
    : isCmdMode
    ? `─── ${wmTitle} Command Panel (${ALTMETA_LABEL}+/)${tabBadge} ───`
    : hasFilter
    ? `─── ${wmTitle} Help │ Filter: "${STATE.helpFilter.trim()}" (${matched.length}/${helpResult.total}) ───`
    : `─── ${wmTitle} Configured Keys (META = ${META_LABEL}, ALTMETA = ${ALTMETA_LABEL}) ───`;
  const rawBody = isRulesMode
    ? buildRulesPanelBodyLines(rawCmdText)
    : isDebugCmd
    ? buildDebugReport().split('\n')
    : isKeyCmd
    ? buildKeyOverridesHelpLines(keyRest, isUnkeybindCmd)
    : isMetaCmd
    ? buildMetaHelpLines()
    : isCmdMode
    ? buildCommandPaletteBodyLines(rawCmdText, cmdQuery)
    : matched.length > 0
    ? matched
    : [`  (No matching keybindings for "${STATE.helpFilter.trim()}")`];

  if (!STATE.helpModal) {
    const m = new Modal();
    m.appearance = 'dark';
    m.font = CONFIG.HUD_FONT;
    m.weight = 12;
    m.duration = 0;
    m.animationDuration = 0;
    m.hasShadow = true;
    m.textAlignment = 'left';
    STATE.helpModal = m;
    STATE.helpShown = false;
  }

  const vf = scr.visibleFrame();
  const hasSearch = Boolean(STATE.helpSearching && STATE.helpSearchModal);
  const sf = hasSearch ? STATE.helpSearchModal!.frame() : null;
  const searchY = hasSearch && sf
    ? Math.min(Math.round(vf.y + vf.height - sf.height - 16), Math.round(vf.y + vf.height * 0.88 - sf.height))
    : 0;
  const bottomMargin = 20;
  const gapBetweenPanels = 10;
  const availHeight = hasSearch
    ? Math.max(160, searchY - (vf.y + bottomMargin) - gapBetweenPanels)
    : Math.max(160, Math.round(vf.height * 0.84));
  const availWidth = Math.max(360, Math.round(vf.width * 0.92));

  const targetWeight = !isCmdMode && rawBody.length > 34 ? 11 : 12;
  STATE.helpModal.weight = targetWeight;

  // Estimate max visible body lines & characters from screen dimensions, then verify with modal.frame().
  const approxCharPx = Math.max(6, Math.round(targetWeight * 0.68));
  const maxLineChars = Math.max(48, Math.floor((availWidth - 36) / approxCharPx));
  const body = rawBody.map((line) =>
    line.length > maxLineChars ? line.slice(0, maxLineChars - 1) + '…' : line
  );

  // Measure actual line height from a 2-line probe to account for DPI scaling.
  STATE.helpModal.text = 'X\nX';
  const probe2 = STATE.helpModal.frame();
  STATE.helpModal.text = 'X';
  const probe1 = STATE.helpModal.frame();
  const linePx = Math.max(12, probe2.height - probe1.height);
  const chromePx = Math.max(16, probe1.height - linePx);
  let maxVisibleLines = Math.max(4, Math.floor((availHeight - chromePx) / linePx) - 2);

  helpLastTotalLines = body.length;

  const buildRenderedText = (pageSize: number): string => {
    const maxOff = Math.max(0, body.length - pageSize);
    if (helpScrollOffset > maxOff) helpScrollOffset = maxOff;
    if (helpScrollOffset < 0) helpScrollOffset = 0;
    const isScrollable = body.length > pageSize;
    const visibleBody = isScrollable
      ? body.slice(helpScrollOffset, helpScrollOffset + pageSize)
      : body;
    const scrollTag = isScrollable
      ? ` [${helpScrollOffset + 1}-${helpScrollOffset + visibleBody.length}/${body.length}]`
      : '';
    const scrollHint = isScrollable
      ? isCmdMode || isRulesMode
        ? '  │  PgUp/PgDn or Ctrl+U/D: scroll'
        : '  │  ↑/↓ or PgUp/PgDn: scroll'
      : '';
    const header = `${baseHeader}${scrollTag}`;
    const footer = isRulesMode
      ? `─── Tab: complete  │  ↑/↓: history${scrollHint}  │  Enter: run  │  Esc: close ───`
      : isDebugCmd
      ? `─── Enter: copy debug log to clipboard${scrollHint}  │  Esc: close ───`
      : isKeyCmd
      ? `─── Tab: complete  │  ↑/↓: history${scrollHint}  │  Enter: apply override  │  Esc: close ───`
      : isMetaCmd
      ? `─── Tab: complete  │  ↑/↓: history${scrollHint}  │  Enter: remap modifiers  │  Esc: close ───`
      : isCmdMode
      ? `─── Tab: complete  │  ↑/↓: history${scrollHint}  │  Enter: run  │  Esc: close ───`
      : STATE.helpSearching
      ? `─── Type to filter${scrollHint}  │  Space or ${ALTMETA_LABEL}+/: Command Panel  │  Esc: close ───`
      : `─── Press / to filter${scrollHint}  │  Space or ${ALTMETA_LABEL}+/: Command Panel  │  Esc: close ───`;
    return [header].concat(visibleBody, [footer]).join('\n');
  };

  STATE.helpModal.text = buildRenderedText(maxVisibleLines);
  let hf = STATE.helpModal.frame();

  // Safety pass: if measured height still exceeds availHeight, trim visible lines until it fits cleanly.
  if (hf.height > availHeight && maxVisibleLines > 4) {
    const excessLines = Math.ceil((hf.height - availHeight) / linePx);
    maxVisibleLines = Math.max(4, maxVisibleLines - excessLines);
    STATE.helpModal.text = buildRenderedText(maxVisibleLines);
    hf = STATE.helpModal.frame();
  }
  helpLastPageSize = maxVisibleLines;

  if (hasSearch && STATE.helpSearchModal && sf) {
    STATE.helpSearchModal.origin = {
      x: Math.round(vf.x + (vf.width - sf.width) / 2),
      y: searchY,
    };
    STATE.helpModal.origin = {
      x: Math.round(vf.x + (vf.width - hf.width) / 2),
      y: Math.max(Math.round(vf.y + bottomMargin), Math.round(searchY - hf.height - gapBetweenPanels)),
    };
  } else {
    STATE.helpModal.origin = {
      x: Math.round(vf.x + (vf.width - hf.width) / 2),
      y: Math.round(vf.y + (vf.height - hf.height) / 2),
    };
  }

  if (!STATE.helpShown) {
    STATE.helpModal.show();
    STATE.helpShown = true;
  }
}

function closeHelpSearchInputOnly(): void {
  STATE.helpSearching = false;
  helpCommandMode = false;
  helpRulesMode = false;
  resetCommandInputNavigation();
  if (STATE.helpSearchModal) {
    try {
      STATE.helpSearchModal.origin = OFFSCREEN_ORIGIN;
      STATE.helpSearchModal.close();
    } catch (e) {}
    STATE.helpSearchModal = null;
    syncManagedHotkeysRegistration();
  }
}

function openHelpSearchInput(asCommandMode = false, asRulesMode = false): void {
  if (!STATE.helpOpen) return;
  closeHelpSearchInputOnly();
  STATE.helpSearching = true;
  helpCommandMode = asCommandMode;
  helpRulesMode = asRulesMode;
  helpScrollOffset = 0;
  resetCommandInputNavigation();

  if (asCommandMode || asRulesMode) {
    STATE.helpFilter = '';
  }

  const scr = currentScreen();
  if (!scr) return;
  const vf = scr.visibleFrame();
  const m = new Modal();
  m.appearance = 'dark';
  m.font = CONFIG.HUD_FONT;
  m.weight = 14;
  m.duration = 0;
  m.animationDuration = 0;
  m.hasShadow = true;
  m.isInput = true;
  m.inputPlaceholder = asRulesMode
    ? 'rule | unrule | apply | unapply | autoapply | clear (Tab: complete)...'
    : asCommandMode
    ? 'Command or WM action (Tab: complete │ ↑/↓: history │ Enter: run)...'
    : 'Filter configured keys & actions...';
  if (!asCommandMode && !asRulesMode && STATE.helpFilter) {
    m.text = STATE.helpFilter;
  }
  m.textDidChange = (value: string) => {
    if (!STATE.helpOpen) return;
    if (!helpCommandMode && !helpRulesMode && value === ' ') {
      openHelpSearchInput(true, false);
      return;
    }
    if (!programmaticHelpInputUpdate) {
      resetCommandInputNavigation();
    }
    renderHelpOverlay(value || '');
  };
  m.textDidCommit = (value: string) => {
    if (!STATE.helpOpen) return;
    const rawVal = String(value || '');
    if (helpRulesMode) {
      const cmdQuery = rawVal.trim();
      const capturedInfo = rulesPanelWinInfo;
      if (!cmdQuery) {
        closeHelpOverlay();
        return;
      }
      const res = executeRulesPanelInput(cmdQuery, capturedInfo, true);
      if (res.handled) {
        recordCommandHistory(cmdQuery);
        closeHelpOverlay();
        syncManagedHotkeysRegistration();
        notifyToast(res.ok ? `⚙ ${res.message}` : `⚠ ${res.message}`, 1.8);
        return;
      }
      closeHelpOverlay();
      notifyToast('Use: rule | unrule | apply | unapply | autoapply | clear', 1.8);
      return;
    }
    if (helpCommandMode) {
      const cmdQuery = rawVal.trim();
      if (!cmdQuery) {
        closeHelpOverlay();
        return;
      }
      const ruleRes = executeRulesPanelInput(cmdQuery, null, false);
      if (ruleRes.handled) {
        recordCommandHistory(cmdQuery);
        closeHelpOverlay();
        notifyToast(ruleRes.ok ? `⚙ ${ruleRes.message}` : `⚠ ${ruleRes.message}`, 1.8);
        return;
      }
      if (/^(?:keybind|kb)\s+/i.test(cmdQuery)) {
        const keyArgs = cmdQuery.replace(/^(?:keybind|kb)\s+/i, '');
        recordCommandHistory(cmdQuery);
        closeHelpOverlay();
        const res = applyKeyOverrideCommand(keyArgs);
        notifyToast(res.ok ? `⌨ ${res.message}` : `⚠ ${res.message}`, 1.8);
        return;
      }
      if (/^(?:unkeybind|ukb)\s+/i.test(cmdQuery)) {
        const keyArgs = 'remove ' + cmdQuery.replace(/^(?:unkeybind|ukb)\s+/i, '');
        recordCommandHistory(cmdQuery);
        closeHelpOverlay();
        const res = applyKeyOverrideCommand(keyArgs);
        notifyToast(res.ok ? `⌨ ${res.message}` : `⚠ ${res.message}`, 1.8);
        return;
      }
      if (/^meta\s+/i.test(cmdQuery)) {
        const metaArgs = cmdQuery.replace(/^meta\s+/i, '');
        recordCommandHistory(cmdQuery);
        closeHelpOverlay();
        const res = applyMetaCommand(metaArgs);
        notifyToast(res.ok ? `⌨ ${res.message}` : `⚠ ${res.message}`, 1.8);
        return;
      }
      if (/^debug\s+/i.test(cmdQuery)) {
        const debugArgs = cmdQuery.replace(/^debug\s+/i, '');
        recordCommandHistory(cmdQuery);
        closeHelpOverlay();
        const res = applyDebugCommand(debugArgs);
        notifyToast(res.ok ? `[debug] ${res.message}` : `⚠ ${res.message}`, 2.2);
        return;
      }
      if (/^(?:system-theme|theme)\s+(?:dark|light|toggle)$/i.test(cmdQuery)) {
        const rawArg = cmdQuery.replace(/^(?:system-theme|theme)\s+/i, '').trim().toLowerCase();
        recordCommandHistory(cmdQuery);
        closeHelpOverlay();
        const mode: SystemThemeMode = rawArg as SystemThemeMode;
        const runner = () => {
          setSystemTheme(mode, (res) => {
            notifyToast(res.message, 1.8);
          });
        };
        recordLastExecutedAction(`system-theme ${mode}`, runner);
        runner();
        return;
      }
      const canonicalPaletteName = (name: string): string => {
        if (name === 'rc') return 'save-prefs';
        if (name === 'rl') return 'restore-layout';
        if (name === 'rv') return 'restore-vms';
        if (name === 'rf') return 'restore-windows';
        if (name === 'r') return 'restore-all';
        return name;
      };
      const exact = findHelpPaletteCommand(cmdQuery);
      if (exact) {
        recordCommandHistory(cmdQuery);
        closeHelpOverlay();
        if (!['keybind', 'unkeybind', 'meta', 're', 'quit'].includes(exact.name)) {
          recordLastExecutedAction(canonicalPaletteName(exact.name), exact.run);
        }
        exact.run();
        if (STATE.hudVisible && !STATE.monitorLayoutMode) renderPersistentHUD();
        return;
      }

      // Direct execution of any exposed KEYBIND_ACTIONS function: <action> [arg]
      const actParts = cmdQuery.split(/\s+/).filter(Boolean);
      const actToken = (actParts[0] || '').toLowerCase();
      const actArg = actParts.slice(1).join(' ');
      if (actToken) {
        const exactAction = KEYBIND_ACTIONS.find((a) => a.name.toLowerCase() === actToken);
        const prefixActions = exactAction
          ? [exactAction]
          : KEYBIND_ACTIONS.filter((a) => a.name.toLowerCase().startsWith(actToken));
        const targetAction = exactAction || (prefixActions.length === 1 ? prefixActions[0] : null);
        if (targetAction) {
          const fn = targetAction.resolve(actArg || undefined);
          if (fn) {
            recordCommandHistory(cmdQuery);
            closeHelpOverlay();
            const label = `${targetAction.name}${actArg ? ' ' + actArg : ''}`;
            if (NAV_ACTION_NAMES.has(targetAction.name)) {
              recordLastNavAction(label, fn);
            } else if (!NON_REPEATABLE_ACTION_NAMES.has(targetAction.name)) {
              recordLastExecutedAction(label, fn);
            }
            fn();
            if (STATE.hudVisible && !STATE.monitorLayoutMode) renderPersistentHUD();
          } else {
            closeHelpOverlay();
            notifyToast(
              `Usage: ${targetAction.name}${targetAction.options ? ' ' + targetAction.options : ''}`,
              1.8
            );
          }
          return;
        }
      }

      const filtered = filterHelpPaletteCommands(cmdQuery);
      if (cmdQuery.length > 0 && filtered.length === 1) {
        recordCommandHistory(cmdQuery);
        closeHelpOverlay();
        if (!['keybind', 'unkeybind', 'meta', 're', 'quit'].includes(filtered[0].name)) {
          recordLastExecutedAction(canonicalPaletteName(filtered[0].name), filtered[0].run);
        }
        filtered[0].run();
        if (STATE.hudVisible && !STATE.monitorLayoutMode) renderPersistentHUD();
        return;
      }
      notifyToast(`Unknown command "${cmdQuery}"`, 1.5);
      closeHelpOverlay();
      return;
    }
    STATE.helpFilter = rawVal;
    closeHelpSearchInputOnly();
    if (STATE.helpOpen) {
      bindHelpKeys(true);
      renderHelpOverlay(STATE.helpFilter);
    }
  };

  STATE.helpSearchModal = m;
  syncManagedHotkeysRegistration();
  bindHelpKeys(false);
  const sf = m.frame();
  const searchY = Math.min(Math.round(vf.y + vf.height - sf.height - 16), Math.round(vf.y + vf.height * 0.88 - sf.height));
  m.origin = {
    x: Math.round(vf.x + (vf.width - sf.width) / 2),
    y: searchY,
  };
  m.show();
  renderHelpOverlay(STATE.helpFilter);
  m.focus();
}

export function closeHelpOverlay(restoreFocus = true): void {
  const hadArmedEmpty = preserveArmedEmptyFrameOnModalClose();
  clearHelpKeys();
  closeHelpSearchInputOnly();
  STATE.helpOpen = false;
  STATE.helpFilter = '';
  helpScrollOffset = 0;
  helpLastTotalLines = 0;
  if (STATE.helpModal) {
    try {
      STATE.helpModal.origin = OFFSCREEN_ORIGIN;
      STATE.helpModal.close();
    } catch (e) {}
    STATE.helpModal = null;
    STATE.helpShown = false;
  }

  const returnFs = STATE.helpReturnFs;
  STATE.helpReturnFs = null;

  if (!restoreFocus || hadArmedEmpty) return;

  if (returnFs) {
    const targetScr =
      Screen.all().find((s) => s.identifier() === returnFs.screenId) || currentScreen();
    if (targetScr) {
      const fsTarget = getFullScreenTargetsForScreen(targetScr).find(
        (t) => t.spaceHash === returnFs.spaceHash
      );
      if (fsTarget && focusFullScreenTarget(fsTarget, targetScr)) {
        return;
      }
    }
    return;
  }

  // Only refocus the desktop workspace window if we are not currently on a native full-screen Space
  try {
    const scr = currentScreen();
    const curSpace = scr ? scr.currentSpace() : undefined;
    if (curSpace && curSpace.isFullScreen()) {
      return;
    }
  } catch (e) {}

  const w = getActiveContextWindow();
  if (w) {
    try {
      setEventGuard(180);
      focusWindowReliably(w);
    } catch (e) {}
  }
}

export function showKeybindingsHelp(asCommandPanel = false, asRulesPanel = false): void {
  if (STATE.helpOpen) {
    const alreadySameMode = helpCommandMode === asCommandPanel && helpRulesMode === asRulesPanel;
    closeHelpOverlay();
    if (alreadySameMode) return;
  }

  if (asRulesPanel) {
    rulesPanelWinInfo = getCurrentWindowInfo();
  } else {
    rulesPanelWinInfo = null;
  }

  const scr = currentScreen();
  let openedFromFs: { screenId: string; spaceHash: number } | null = null;
  if (scr) {
    try {
      const curSpace = scr.currentSpace();
      if (curSpace && curSpace.isFullScreen()) {
        const spaceHash = Number(curSpace.hash()) || 0;
        if (spaceHash) {
          if (!STATE.fullScreenSpaces.has(spaceHash)) {
            const app = App.focused();
            const fw = Window.focused() || (app ? app.mainWindow() : null);
            if (fw) recordFullScreenSpace(curSpace, fw, scr);
          }
          openedFromFs = { screenId: scr.identifier(), spaceHash };
        }
      }
    } catch (e) {}
  }

  // Close any stale hidden modal so .show() opens on the currently active Space (desktop or full-screen)
  if (STATE.helpModal) {
    try {
      STATE.helpModal.origin = OFFSCREEN_ORIGIN;
      STATE.helpModal.close();
    } catch (e) {}
    STATE.helpModal = null;
    STATE.helpShown = false;
  }

  STATE.helpReturnFs = openedFromFs;
  STATE.helpOpen = true;
  STATE.helpSearching = false;
  lastPanelOpenedAt = nowMs();
  STATE.helpFilter = '';
  openHelpSearchInput(asCommandPanel, asRulesPanel);
}

export function showCommandPanel(): void {
  showKeybindingsHelp(true, false);
}

export function showRulesPanel(): void {
  showKeybindingsHelp(false, true);
}
