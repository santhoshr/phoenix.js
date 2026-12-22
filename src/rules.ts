import { openApp, runLoginShell } from './platform';
import { CONFIG } from './config';
import { applyLayout } from './layout';
import { markWindowUrgent } from './urgent';
import {
  STATE,
  boxToRect,
  createFloatingFrameNode,
  createFrameNode,
  currentScreen,
  ensureContainerFloatingFrames,
  getActiveTreeContext,
  getActiveWorkspace,
  getEffectivePhysicalBounds,
  getScreenState,
  getVisibleWorkspaceIndices,
  nextNodeId,
  recordWindowFocus,
  setEventGuard,
} from './state';
import { findFrameById, getLeafFrames, normalizeFrameTabsAndScroll } from './tree';
import { saveUserPrefs } from './userPrefs';
import { parseVimKeySpec } from './virtualMonitors';
import {
  attachWindowToFrame,
  attachWindowToTargetContainer,
  detachWindowEverywhere,
  findWindowLocation,
  registerWindow,
  safeWindowTitle,
} from './windows';
import { switchToWorkspace } from './workspaces';
import type {
  FrameLayoutAlgorithm,
  FrameNode,
  LayoutNode,
  WindowRule,
  WindowRuleActions,
  WindowRuleMatch,
  WindowRuleSnapshot,
  WorkspaceLayoutPreset,
  WorkspaceRule,
  WorkspaceRuleActions,
  WorkspaceState,
} from './types/wm';

export interface CurrentWindowInfo {
  win: Window | null;
  hash: number | null;
  appName: string;
  className: string;
  bundleId: string | null;
  title: string;
  pid: number | null;
  locLabel: string;
  stateLabel: string;
  frameLabel: string;
  liveFrame: Rectangle | null;
}

export interface RuleCommandResult {
  ok: boolean;
  message: string;
}

export type RuleActionKey = keyof WindowRuleActions;

export const ALL_RULE_ACTION_KEYS: RuleActionKey[] = [
  'tag',
  'floating',
  'pseudotile',
  'size',
  'sizeF',
  'sizeP',
  'pos',
  'posF',
  'posP',
  'floatplacement',
  'pin',
  'scratchpad',
  'shade',
  'focus',
  'switchtag',
  'manage',
  'once',
  'keysInactive',
  'keysPanelEnable',
];

export const ALL_INPUT_PANEL_ACTIONS: string[] = [
  'help',
  'command_panel',
  'rules_panel',
  'goto',
  'pull',
  'send_ws',
  'vm_menu',
  'ws_menu',
  'window_keybind',
  'shell',
];

const INPUT_PANEL_ALIASES: Record<string, string> = {
  help: 'help',
  command: 'command_panel',
  cmd: 'command_panel',
  command_panel: 'command_panel',
  rules: 'rules_panel',
  rule: 'rules_panel',
  rules_panel: 'rules_panel',
  goto: 'goto',
  pull: 'pull',
  send_ws: 'send_ws',
  send: 'send_ws',
  vm: 'vm_menu',
  vm_menu: 'vm_menu',
  ws: 'ws_menu',
  ws_menu: 'ws_menu',
  keybind: 'window_keybind',
  kb: 'window_keybind',
  window_keybind: 'window_keybind',
  shell: 'shell',
};

const KEY_GROUP_ALIASES: Record<string, string> = {
  nav: 'nav',
  focus: 'nav',
  split: 'split',
  move: 'move',
  shift: 'move',
  resize: 'resize',
};

const KEY_GROUP_ACTIONS: Record<string, string[]> = {
  nav: [
    'focus',
    'cycle_all',
    'cycle',
    'cycle_ws',
    'cycle_tab',
    'notion_tab',
    'notion_sub',
    'focus_tab',
    'scroll_tabs',
    'cycle_monitor',
    'jump_urgent',
    'use_ws',
  ],
  split: ['split', 'explode', 'remove', 'create_frame'],
  move: ['shift', 'move_tab', 'move_ws', 'scratchpad_move', 'send_ws', 'pull', 'attach_tags', 'tag'],
  resize: ['resize', 'resize_mode', 'max_frame'],
};

export const RULE_ACTION_CLI_NAMES: Record<RuleActionKey, string> = {
  tag: 'tag',
  floating: 'floating',
  pseudotile: 'pseudotile',
  size: 'size',
  sizeF: 'size-f',
  sizeP: 'size-p',
  pos: 'pos',
  posF: 'pos-f',
  posP: 'pos-p',
  floatplacement: 'floatplacement',
  pin: 'pin',
  scratchpad: 'scratchpad',
  shade: 'shade',
  focus: 'focus',
  switchtag: 'switchtag',
  manage: 'manage',
  once: 'once',
  keysInactive: 'keys_inactive',
  keysPanelEnable: 'keys_panel_enable',
};

const ACTION_KEY_ALIASES: Record<string, RuleActionKey> = {
  tag: 'tag',
  ws: 'tag',
  workspace: 'tag',
  floating: 'floating',
  float: 'floating',
  pseudotile: 'pseudotile',
  pseudo: 'pseudotile',
  size: 'size',
  'size-f': 'sizeF',
  sizef: 'sizeF',
  'size-p': 'sizeP',
  sizep: 'sizeP',
  pos: 'pos',
  position: 'pos',
  'pos-f': 'posF',
  posf: 'posF',
  'pos-p': 'posP',
  posp: 'posP',
  floatplacement: 'floatplacement',
  placement: 'floatplacement',
  pin: 'pin',
  sticky: 'pin',
  scratchpad: 'scratchpad',
  sp: 'scratchpad',
  shade: 'shade',
  focus: 'focus',
  switchtag: 'switchtag',
  manage: 'manage',
  once: 'once',
  keys_inactive: 'keysInactive',
  'keys-inactive': 'keysInactive',
  keysinactive: 'keysInactive',
  passthrough: 'keysInactive',
  keys_panel_enable: 'keysPanelEnable',
  'keys-panel-enable': 'keysPanelEnable',
  keyspanelenable: 'keysPanelEnable',
  panel_enable: 'keysPanelEnable',
  'panel-enable': 'keysPanelEnable',
  keys_enable: 'keysPanelEnable',
  'keys-enable': 'keysPanelEnable',
};

const MATCH_KEYWORD_MAP: Record<string, keyof WindowRuleMatch> = {
  class: 'class',
  app: 'class',
  bundle_id: 'bundleId',
  bundle: 'bundleId',
  bundleid: 'bundleId',
  title: 'title',
};

let ruleIdCounter = 1;

function nextRuleId(): string {
  return `R${Date.now().toString(36)}_${ruleIdCounter++}`;
}

export function getCurrentWindowInfo(explicitWin?: Window | null): CurrentWindowInfo {
  let win: Window | null = explicitWin || null;
  if (!win) {
    try {
      const scr = currentScreen();
      const ctx = getActiveTreeContext(scr);
      const frame = findFrameById(ctx.root, ctx.activeFrameId);
      if (frame && frame.tabs.length > 0) {
        const h = frame.tabs[Math.min(frame.activeTab, frame.tabs.length - 1)];
        if (h && STATE.windows[h] && STATE.windows[h].win) {
          win = STATE.windows[h].win;
        }
      }
    } catch (e) {}
    if (!win) {
      try {
        win = Window.focused() || null;
      } catch (e) {}
    }
  }

  if (!win) {
    return {
      win: null,
      hash: null,
      appName: '',
      className: '',
      bundleId: null,
      title: '',
      pid: null,
      locLabel: 'none',
      stateLabel: 'none',
      frameLabel: 'none',
      liveFrame: null,
    };
  }

  let hash: number | null = null;
  let appName = '';
  let bundleId: string | null = null;
  let title = '';
  let pid: number | null = null;
  let frameLabel = 'unknown';
  let liveFrame: Rectangle | null = null;

  try {
    hash = Number(win.hash()) || null;
  } catch (e) {}

  const meta = hash ? STATE.windows[hash] : null;
  if (meta) {
    appName = meta.appName || '';
    bundleId = meta.bundleId || null;
    title = meta.rawTitle || meta.title || '';
    pid = meta.pid || null;
  }

  try {
    const app = win.app();
    if (app) {
      if (!appName) appName = app.name() || '';
      if (!bundleId) bundleId = app.bundleIdentifier() || null;
      if (!pid) pid = app.processIdentifier() || null;
    }
  } catch (e) {}

  try {
    const liveTitle = safeWindowTitle(win);
    if (liveTitle) title = liveTitle;
  } catch (e) {}

  try {
    const f = win.frame();
    if (f) {
      liveFrame = { x: Math.round(f.x), y: Math.round(f.y), width: Math.round(f.width), height: Math.round(f.height) };
      frameLabel = `${liveFrame.x},${liveFrame.y} ${liveFrame.width}x${liveFrame.height}`;
    }
  } catch (e) {}

  let locLabel = 'untracked';
  if (hash) {
    const loc = findWindowLocation(hash);
    if (loc) {
      if (loc.type === 'workspace') {
        locLabel = `WS ${loc.workspace.index + 1} (${loc.frame.id})`;
      } else if (loc.type === 'scratchpad') {
        locLabel = `Scratchpad (${loc.frame.id})`;
      } else if (loc.type === 'floating') {
        const lp = meta && meta.lastPlacement;
        locLabel = lp
          ? lp.isScratchpad
            ? 'Floating (Scratchpad)'
            : `Floating (WS ${lp.wsIndex + 1})`
          : 'Floating';
      }
    }
  }

  const states: string[] = [];
  if (hash) {
    if (STATE.floating.has(hash)) states.push('floating');
    else states.push('tiled');
    if (STATE.pseudotiled.has(hash)) states.push('pseudotile');
    if (STATE.pinnedWindows.has(hash)) states.push('pinned');
    if (STATE.shaded.has(hash)) states.push('shaded');
    if (STATE.tagged.has(hash)) states.push('tagged');
    if (STATE.parked.has(hash)) states.push('parked');
  }

  return {
    win,
    hash,
    appName,
    className: appName,
    bundleId,
    title,
    pid,
    locLabel,
    stateLabel: states.length > 0 ? states.join(', ') : 'normal',
    frameLabel,
    liveFrame,
  };
}

export function tokenizeRuleArgs(input: string): string[] {
  const tokens: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else if (ch === '\\' && i + 1 < input.length && input[i + 1] === quote) {
        cur += input[++i];
      } else {
        cur += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur.length > 0) {
        tokens.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0) tokens.push(cur);
  return tokens;
}

function quoteIfNeeded(val: string): string {
  return /\s/.test(val) ? `"${val.replace(/"/g, '\\"')}"` : val;
}

export function formatRuleMatch(match: WindowRuleMatch): string {
  const parts: string[] = [];
  if (match.class) parts.push(`class=${quoteIfNeeded(match.class)}`);
  if (match.bundleId) parts.push(`bundle_id=${quoteIfNeeded(match.bundleId)}`);
  if (match.title) parts.push(`title=${quoteIfNeeded(match.title)}`);
  return parts.length > 0 ? parts.join(' ') : '*';
}

export function formatRuleActions(actions: WindowRuleActions): string {
  const parts: string[] = [];
  if (actions.tag !== undefined) parts.push(`tag=${quoteIfNeeded(actions.tag)}`);
  if (actions.floating !== undefined) parts.push(`floating=${actions.floating ? 'on' : 'off'}`);
  if (actions.pseudotile !== undefined) parts.push(`pseudotile=${actions.pseudotile ? 'on' : 'off'}`);
  if (actions.size !== undefined) parts.push(`size=${actions.size}`);
  if (actions.sizeF !== undefined) parts.push(`size-f=${actions.sizeF}`);
  if (actions.sizeP !== undefined) parts.push(`size-p=${actions.sizeP}`);
  if (actions.pos !== undefined) parts.push(`pos=${actions.pos}`);
  if (actions.posF !== undefined) parts.push(`pos-f=${actions.posF}`);
  if (actions.posP !== undefined) parts.push(`pos-p=${actions.posP}`);
  if (actions.floatplacement !== undefined) parts.push(`floatplacement=${actions.floatplacement}`);
  if (actions.pin !== undefined) parts.push(`pin=${actions.pin ? 'on' : 'off'}`);
  if (actions.scratchpad !== undefined) parts.push(`scratchpad=${actions.scratchpad ? 'on' : 'off'}`);
  if (actions.shade !== undefined) parts.push(`shade=${actions.shade ? 'on' : 'off'}`);
  if (actions.focus !== undefined) parts.push(`focus=${actions.focus ? 'on' : 'off'}`);
  if (actions.switchtag !== undefined) parts.push(`switchtag=${actions.switchtag ? 'on' : 'off'}`);
  if (actions.manage !== undefined) parts.push(`manage=${actions.manage ? 'on' : 'off'}`);
  if (actions.once !== undefined) parts.push(`once=${actions.once ? 'on' : 'off'}`);
  if (actions.keysInactive !== undefined) {
    if (Array.isArray(actions.keysInactive)) {
      parts.push(`keys_inactive=${actions.keysInactive.join(',')}`);
    } else {
      parts.push(`keys_inactive=${actions.keysInactive ? 'on' : 'off'}`);
    }
  }
  if (actions.keysPanelEnable !== undefined) {
    if (actions.keysPanelEnable === 'all' || actions.keysPanelEnable === true) {
      parts.push('keys_panel_enable=all');
    } else if (actions.keysPanelEnable === false) {
      parts.push('keys_panel_enable=off');
    } else if (Array.isArray(actions.keysPanelEnable)) {
      parts.push(`keys_panel_enable=${actions.keysPanelEnable.join(',')}`);
    }
  }
  return parts.join(' ');
}

export function formatRuleSummary(rule: WindowRule): string {
  return `${formatRuleMatch(rule.match)}  →  ${formatRuleActions(rule.actions)}`;
}

function normalizeMatchKey(match: WindowRuleMatch): string {
  return JSON.stringify({
    c: (match.class || '').trim().toLowerCase(),
    b: (match.bundleId || '').trim().toLowerCase(),
    t: (match.title || '').trim().toLowerCase(),
  });
}

function hasAnyMatchField(match: WindowRuleMatch): boolean {
  return Boolean(match.class || match.bundleId || match.title);
}

function hasAnyAction(actions: WindowRuleActions): boolean {
  return ALL_RULE_ACTION_KEYS.some((k) => actions[k] !== undefined);
}

function parseBoolVal(raw: string): boolean | null {
  const v = raw.trim().toLowerCase();
  if (v === 'on' || v === 'true' || v === '1' || v === 'yes') return true;
  if (v === 'off' || v === 'false' || v === '0' || v === 'no') return false;
  return null;
}

function matchFieldValue(actual: string | null | undefined, pattern: string, fuzzy = false): boolean {
  const a = (actual || '').trim();
  const p = pattern.trim();
  if (!p) return true;
  if (p.length >= 2 && p.startsWith('/')) {
    const lastSlash = p.lastIndexOf('/');
    if (lastSlash > 0) {
      const body = p.slice(1, lastSlash);
      const flags = p.slice(lastSlash + 1) || 'i';
      try {
        return new RegExp(body, flags).test(a);
      } catch (e) {}
    }
  }
  if (fuzzy) {
    return a.toLowerCase().includes(p.toLowerCase());
  }
  return a.toLowerCase() === p.toLowerCase();
}

export function doesRuleMatchInfo(rule: WindowRule, info: { appName: string; bundleId: string | null; title: string }): boolean {
  const m = rule.match;
  if (!hasAnyMatchField(m)) return false;
  if (m.class && !matchFieldValue(info.appName, m.class, false)) return false;
  if (m.bundleId && !matchFieldValue(info.bundleId || '', m.bundleId, false)) return false;
  if (m.title && !matchFieldValue(info.title, m.title, true)) return false;
  return true;
}

export function findMatchingRulesForInfo(info: { appName: string; bundleId: string | null; title: string }): WindowRule[] {
  return STATE.windowRules.filter((r) => doesRuleMatchInfo(r, info));
}

function tryConsumeBareMatcher(
  token: string,
  match: WindowRuleMatch,
  curInfo: CurrentWindowInfo
): { consumed: boolean; error?: string } {
  const low = token.toLowerCase();
  const segs = low.split('/').filter(Boolean);
  if (segs.length === 0) return { consumed: false };
  if (!segs.every((s) => Boolean(MATCH_KEYWORD_MAP[s]))) {
    return { consumed: false };
  }

  for (const s of segs) {
    const field = MATCH_KEYWORD_MAP[s];
    if (field === 'class') {
      if (!curInfo.appName) return { consumed: true, error: 'No active window class/app to match' };
      match.class = curInfo.appName;
    } else if (field === 'bundleId') {
      if (!curInfo.bundleId) return { consumed: true, error: 'Current window has no bundle_id' };
      match.bundleId = curInfo.bundleId;
    } else if (field === 'title') {
      if (!curInfo.title) return { consumed: true, error: 'Current window has no title to match' };
      match.title = curInfo.title;
    }
  }
  return { consumed: true };
}

export interface ParsedRuleInput {
  ok: boolean;
  match: WindowRuleMatch;
  actions: WindowRuleActions;
  defaultedToCurrentClass: boolean;
  error?: string;
}

const POS_PRESETS = new Set([
  'center',
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
  'top',
  'bottom',
  'left',
  'right',
]);

function isValidSizeSpec(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  if (/^\d+(?:\.\d+)?%$/.test(s)) return true;
  if (/^\d+(?:\.\d+)?%?x\d+(?:\.\d+)?%?$/.test(s)) return true;
  return false;
}

function isValidPosSpec(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  if (POS_PRESETS.has(s)) return true;
  if (/^-?\d+(?:\.\d+)?%?,-?\d+(?:\.\d+)?%?$/.test(s)) return true;
  return false;
}

export function parseSizeSpec(
  spec: string,
  container: Rectangle
): { width: number; height: number } | null {
  const s = spec.trim().toLowerCase();
  const singlePct = s.match(/^(\d+(?:\.\d+)?)%$/);
  if (singlePct) {
    const p = Math.min(100, Math.max(5, parseFloat(singlePct[1]))) / 100;
    return {
      width: Math.max(120, Math.min(container.width, Math.round(container.width * p))),
      height: Math.max(80, Math.min(container.height, Math.round(container.height * p))),
    };
  }
  const m = s.match(/^(\d+(?:\.\d+)?)(%?)x(\d+(?:\.\d+)?)(%?)$/);
  if (!m) return null;
  const wNum = parseFloat(m[1]);
  const wPct = m[2] === '%';
  const hNum = parseFloat(m[3]);
  const hPct = m[4] === '%';
  const width = wPct
    ? Math.round(container.width * (Math.min(100, Math.max(5, wNum)) / 100))
    : Math.round(wNum);
  const height = hPct
    ? Math.round(container.height * (Math.min(100, Math.max(5, hNum)) / 100))
    : Math.round(hNum);
  return {
    width: Math.max(120, Math.min(container.width, width)),
    height: Math.max(80, Math.min(container.height, height)),
  };
}

export function parsePosSpec(
  spec: string,
  container: Rectangle,
  winW: number,
  winH: number,
  margin: number
): { x: number; y: number } | null {
  const s = spec.trim().toLowerCase();
  const maxX = Math.max(container.x, container.x + container.width - winW);
  const maxY = Math.max(container.y, container.y + container.height - winH);
  const clampX = (x: number) => Math.max(container.x, Math.min(maxX, Math.round(x)));
  const clampY = (y: number) => Math.max(container.y, Math.min(maxY, Math.round(y)));

  const cx = container.x + (container.width - winW) / 2;
  const cy = container.y + (container.height - winH) / 2;

  if (s === 'center') return { x: clampX(cx), y: clampY(cy) };
  if (s === 'top-left') return { x: clampX(container.x + margin), y: clampY(container.y + margin) };
  if (s === 'top-right') {
    return { x: clampX(container.x + container.width - winW - margin), y: clampY(container.y + margin) };
  }
  if (s === 'bottom-left') {
    return { x: clampX(container.x + margin), y: clampY(container.y + container.height - winH - margin) };
  }
  if (s === 'bottom-right') {
    return {
      x: clampX(container.x + container.width - winW - margin),
      y: clampY(container.y + container.height - winH - margin),
    };
  }
  if (s === 'top') return { x: clampX(cx), y: clampY(container.y + margin) };
  if (s === 'bottom') return { x: clampX(cx), y: clampY(container.y + container.height - winH - margin) };
  if (s === 'left') return { x: clampX(container.x + margin), y: clampY(cy) };
  if (s === 'right') return { x: clampX(container.x + container.width - winW - margin), y: clampY(cy) };

  const m = s.match(/^(-?\d+(?:\.\d+)?)(%?),(-?\d+(?:\.\d+)?)(%?)$/);
  if (!m) return null;
  const xNum = parseFloat(m[1]);
  const xPct = m[2] === '%';
  const yNum = parseFloat(m[3]);
  const yPct = m[4] === '%';
  const x = xPct ? container.x + container.width * (xNum / 100) : xNum;
  const y = yPct ? container.y + container.height * (yNum / 100) : yNum;
  return { x: clampX(x), y: clampY(y) };
}

export function parseRuleArgs(rawArgs: string, curInfo?: CurrentWindowInfo): ParsedRuleInput {
  const info = curInfo || getCurrentWindowInfo();
  const tokens = tokenizeRuleArgs(rawArgs);
  const match: WindowRuleMatch = {};
  const actions: WindowRuleActions = {};

  for (const tok of tokens) {
    const eqIdx = tok.indexOf('=');
    if (eqIdx > 0) {
      const kRaw = tok.slice(0, eqIdx).trim().toLowerCase();
      const vRaw = tok.slice(eqIdx + 1).trim();
      if (!vRaw) {
        return { ok: false, match, actions, defaultedToCurrentClass: false, error: `Missing value for "${kRaw}="` };
      }

      const matchField = MATCH_KEYWORD_MAP[kRaw];
      if (matchField) {
        match[matchField] = vRaw;
        continue;
      }

      const actKey = ACTION_KEY_ALIASES[kRaw];
      if (!actKey) {
        return { ok: false, match, actions, defaultedToCurrentClass: false, error: `Unknown rule key "${kRaw}"` };
      }

      if (actKey === 'tag') {
        const tagLow = vRaw.toLowerCase();
        if (tagLow === 'sp' || tagLow === 'scratchpad') {
          actions.scratchpad = true;
        } else {
          actions.tag = vRaw;
        }
      } else if (actKey === 'keysPanelEnable') {
        const pv = vRaw.toLowerCase();
        if (pv === 'all' || pv === 'on' || pv === 'true' || pv === '1') {
          actions.keysPanelEnable = 'all';
        } else if (pv === 'off' || pv === 'none' || pv === 'false' || pv === '0') {
          actions.keysPanelEnable = false;
        } else {
          const items = pv.split(',').map((s) => s.trim()).filter(Boolean);
          const mapped: string[] = [];
          for (const it of items) {
            if (it === 'all') {
              if (!mapped.includes('all')) mapped.push('all');
              continue;
            }
            const resolvedPanel = INPUT_PANEL_ALIASES[it];
            if (resolvedPanel) {
              if (!mapped.includes(resolvedPanel)) mapped.push(resolvedPanel);
              continue;
            }
            const resolvedGroup = KEY_GROUP_ALIASES[it];
            if (resolvedGroup) {
              if (!mapped.includes(resolvedGroup)) mapped.push(resolvedGroup);
              continue;
            }
            const parsedKey = parseVimKeySpec(it);
            if (parsedKey) {
              // Keep symbolic spec (e.g. meta-h) if user wrote meta/altmeta, else canonical spec (e.g. a-l)
              const storedSpec = /^(?:meta|altmeta|mod|altmod)[-+]/i.test(it) ? it : parsedKey.spec;
              if (!mapped.includes(storedSpec)) mapped.push(storedSpec);
              continue;
            }
            return {
              ok: false,
              match,
              actions,
              defaultedToCurrentClass: false,
              error: `Invalid keys_panel_enable item "${it}" (use all, panel/group name like help/nav/split/move/resize, or key spec like meta-h)`,
            };
          }
          if (mapped.length === 0) {
            return {
              ok: false,
              match,
              actions,
              defaultedToCurrentClass: false,
              error: 'keys_panel_enable requires all, off, panel names, or key specs (e.g. help,meta-h,a-l)',
            };
          }
          actions.keysPanelEnable = mapped;
        }
      } else if (actKey === 'size' || actKey === 'sizeF' || actKey === 'sizeP') {
        if (!isValidSizeSpec(vRaw)) {
          return {
            ok: false,
            match,
            actions,
            defaultedToCurrentClass: false,
            error: `Invalid ${RULE_ACTION_CLI_NAMES[actKey]} "${vRaw}" (e.g. 900x600, 60%x70%, 50%)`,
          };
        }
        actions[actKey] = vRaw.toLowerCase();
      } else if (actKey === 'pos' || actKey === 'posF' || actKey === 'posP') {
        if (!isValidPosSpec(vRaw)) {
          return {
            ok: false,
            match,
            actions,
            defaultedToCurrentClass: false,
            error: `Invalid ${RULE_ACTION_CLI_NAMES[actKey]} "${vRaw}" (e.g. center, top-right, 20%,15%, 100,80)`,
          };
        }
        actions[actKey] = vRaw.toLowerCase();
      } else if (actKey === 'keysInactive') {
        const b = parseBoolVal(vRaw);
        if (b !== null) {
          actions.keysInactive = b;
        } else {
          const rawSpecs = vRaw.split(',').map((s) => s.trim()).filter(Boolean);
          const parsedSpecs: string[] = [];
          for (const rs of rawSpecs) {
            const low = rs.toLowerCase();
            const resolvedGroup = KEY_GROUP_ALIASES[low];
            if (resolvedGroup) {
              if (!parsedSpecs.includes(resolvedGroup)) parsedSpecs.push(resolvedGroup);
              continue;
            }
            const p = parseVimKeySpec(rs);
            if (!p) {
              return {
                ok: false,
                match,
                actions,
                defaultedToCurrentClass: false,
                error: `Invalid key spec "${rs}" in keys_inactive (use on, off, groups nav/split/move/resize, or key specs like a-h,a-j)`,
              };
            }
            const storedSpec = /^(?:meta|altmeta|mod|altmod)[-+]/i.test(rs) ? low : p.spec;
            if (!parsedSpecs.includes(storedSpec)) parsedSpecs.push(storedSpec);
          }
          if (parsedSpecs.length === 0) {
            return {
              ok: false,
              match,
              actions,
              defaultedToCurrentClass: false,
              error: 'keys_inactive requires on, off, groups (nav/split/move/resize), or key specs (e.g. a-h,a-j)',
            };
          }
          actions.keysInactive = parsedSpecs;
        }
      } else if (actKey === 'floatplacement') {
        const pv = vRaw.toLowerCase();
        if (pv !== 'center' && pv !== 'none') {
          return {
            ok: false,
            match,
            actions,
            defaultedToCurrentClass: false,
            error: `Invalid floatplacement "${vRaw}" (use center or none)`,
          };
        }
        actions.floatplacement = pv;
      } else {
        const b = parseBoolVal(vRaw);
        if (b === null) {
          return {
            ok: false,
            match,
            actions,
            defaultedToCurrentClass: false,
            error: `Invalid boolean for ${actKey}="${vRaw}" (use on/off)`,
          };
        }
        (actions as Record<string, unknown>)[actKey] = b;
      }
      continue;
    }

    // Bare matcher keywords: class, app, title, bundle_id, class/title, bundle_id/title, etc.
    const bareMatch = tryConsumeBareMatcher(tok, match, info);
    if (bareMatch.consumed) {
      if (bareMatch.error) {
        return { ok: false, match, actions, defaultedToCurrentClass: false, error: bareMatch.error };
      }
      continue;
    }

    // Bare attribute shorthands (including bare size/size-f/size-p/pos/pos-f/pos-p/geom capture)
    const low = tok.toLowerCase();
    if (low === 'center') {
      actions.pos = 'center';
      continue;
    }
    if (low === 'geom' || low === 'geometry') {
      if (!info.liveFrame) {
        return { ok: false, match, actions, defaultedToCurrentClass: false, error: 'No active window frame to capture' };
      }
      actions.size = `${info.liveFrame.width}x${info.liveFrame.height}`;
      actions.pos = `${info.liveFrame.x},${info.liveFrame.y}`;
      continue;
    }
    const bareActKey = ACTION_KEY_ALIASES[low];
    if (bareActKey === 'size' || bareActKey === 'sizeF' || bareActKey === 'sizeP') {
      if (!info.liveFrame) {
        return {
          ok: false,
          match,
          actions,
          defaultedToCurrentClass: false,
          error: `No active window frame to capture ${RULE_ACTION_CLI_NAMES[bareActKey]}`,
        };
      }
      actions[bareActKey] = `${info.liveFrame.width}x${info.liveFrame.height}`;
      continue;
    }
    if (bareActKey === 'pos' || bareActKey === 'posF' || bareActKey === 'posP') {
      if (!info.liveFrame) {
        return {
          ok: false,
          match,
          actions,
          defaultedToCurrentClass: false,
          error: `No active window frame to capture ${RULE_ACTION_CLI_NAMES[bareActKey]}`,
        };
      }
      actions[bareActKey] = `${info.liveFrame.x},${info.liveFrame.y}`;
      continue;
    }
    if (bareActKey === 'keysPanelEnable') {
      actions.keysPanelEnable = 'all';
      continue;
    }
    if (bareActKey && bareActKey !== 'tag' && bareActKey !== 'floatplacement') {
      (actions as Record<string, unknown>)[bareActKey] = true;
      continue;
    }

    return {
      ok: false,
      match,
      actions,
      defaultedToCurrentClass: false,
      error: `Unknown token "${tok}" (use class/title/bundle_id or key=val)`,
    };
  }

  let defaultedToCurrentClass = false;
  if (!hasAnyMatchField(match)) {
    if (info.appName) {
      match.class = info.appName;
      defaultedToCurrentClass = true;
    } else {
      return {
        ok: false,
        match,
        actions,
        defaultedToCurrentClass: false,
        error: 'Specify a matcher (class, title, bundle_id, or class=<name>)',
      };
    }
  }

  if (!hasAnyAction(actions)) {
    return {
      ok: false,
      match,
      actions,
      defaultedToCurrentClass,
      error: 'Specify at least one attribute (e.g. tag=2, floating=on, pseudotile=on, pin=on)',
    };
  }

  return { ok: true, match, actions, defaultedToCurrentClass };
}

export function executeRuleCommand(rawArgs: string, curInfo?: CurrentWindowInfo): RuleCommandResult {
  if (isWorkspaceRuleInput(rawArgs)) {
    return executeWorkspaceRuleCommand(rawArgs);
  }
  const parsed = parseRuleArgs(rawArgs, curInfo);
  if (!parsed.ok) {
    return { ok: false, message: parsed.error || 'Invalid rule syntax' };
  }

  const key = normalizeMatchKey(parsed.match);
  const existingIdx = STATE.windowRules.findIndex((r) => normalizeMatchKey(r.match) === key);

  if (existingIdx >= 0) {
    const existing = STATE.windowRules[existingIdx];
    existing.actions = { ...existing.actions, ...parsed.actions };
    saveUserPrefs();
    return {
      ok: true,
      message: `Updated rule #${existingIdx + 1}: ${formatRuleSummary(existing)}`,
    };
  }

  const newRule: WindowRule = {
    id: nextRuleId(),
    match: parsed.match,
    actions: parsed.actions,
  };
  STATE.windowRules.push(newRule);
  saveUserPrefs();
  return {
    ok: true,
    message: `Added rule #${STATE.windowRules.length}: ${formatRuleSummary(newRule)}`,
  };
}

export interface ParsedUnruleInput {
  ok: boolean;
  clearAll: boolean;
  clearRule: boolean;
  ruleIndices: number[]; // 1-based
  match: WindowRuleMatch;
  attrKeys: RuleActionKey[];
  error?: string;
}

export function parseUnruleArgs(rawArgs: string, curInfo?: CurrentWindowInfo): ParsedUnruleInput {
  const info = curInfo || getCurrentWindowInfo();
  const tokens = tokenizeRuleArgs(rawArgs);
  const match: WindowRuleMatch = {};
  const attrKeys: RuleActionKey[] = [];
  const ruleIndices: number[] = [];
  let clearFlag = false;

  if (tokens.length === 0) {
    return {
      ok: false,
      clearAll: false,
      clearRule: false,
      ruleIndices,
      match,
      attrKeys,
      error: 'Usage: unrule <#|class/title|match> [attr...|clear]  or  unrule clear',
    };
  }

  for (const tok of tokens) {
    const low = tok.toLowerCase();
    if (low === 'clear' || low === 'all') {
      clearFlag = true;
      continue;
    }
    if (/^\d+$/.test(tok)) {
      ruleIndices.push(parseInt(tok, 10));
      continue;
    }

    const eqIdx = tok.indexOf('=');
    if (eqIdx > 0) {
      const kRaw = tok.slice(0, eqIdx).trim().toLowerCase();
      const vRaw = tok.slice(eqIdx + 1).trim();
      const matchField = MATCH_KEYWORD_MAP[kRaw];
      if (matchField && vRaw) {
        match[matchField] = vRaw;
        continue;
      }
      const actKey = ACTION_KEY_ALIASES[kRaw];
      if (actKey) {
        if (!attrKeys.includes(actKey)) attrKeys.push(actKey);
        continue;
      }
      return {
        ok: false,
        clearAll: false,
        clearRule: false,
        ruleIndices,
        match,
        attrKeys,
        error: `Unknown token "${tok}"`,
      };
    }

    const bareMatch = tryConsumeBareMatcher(tok, match, info);
    if (bareMatch.consumed) {
      if (bareMatch.error) {
        return {
          ok: false,
          clearAll: false,
          clearRule: false,
          ruleIndices,
          match,
          attrKeys,
          error: bareMatch.error,
        };
      }
      continue;
    }

    const actKey = ACTION_KEY_ALIASES[low];
    if (actKey) {
      if (!attrKeys.includes(actKey)) attrKeys.push(actKey);
      continue;
    }

    return {
      ok: false,
      clearAll: false,
      clearRule: false,
      ruleIndices,
      match,
      attrKeys,
      error: `Unknown token "${tok}"`,
    };
  }

  const hasTarget = ruleIndices.length > 0 || hasAnyMatchField(match);
  if (clearFlag && !hasTarget) {
    return {
      ok: true,
      clearAll: true,
      clearRule: true,
      ruleIndices,
      match,
      attrKeys,
    };
  }

  if (!hasTarget) {
    return {
      ok: false,
      clearAll: false,
      clearRule: false,
      ruleIndices,
      match,
      attrKeys,
      error: 'Specify a rule # or matcher (e.g. unrule class/title pin, unrule 1 clear)',
    };
  }

  return {
    ok: true,
    clearAll: false,
    clearRule: clearFlag || attrKeys.length === 0,
    ruleIndices,
    match,
    attrKeys,
  };
}

export function resolveTargetRuleIndices(
  ruleIndices: number[],
  match: WindowRuleMatch
): number[] {
  const out = new Set<number>();
  for (const num of ruleIndices) {
    if (num >= 1 && num <= STATE.windowRules.length) {
      out.add(num - 1);
    }
  }
  if (hasAnyMatchField(match)) {
    const exactKey = normalizeMatchKey(match);
    let exactFound = false;
    STATE.windowRules.forEach((r, idx) => {
      if (normalizeMatchKey(r.match) === exactKey) {
        out.add(idx);
        exactFound = true;
      }
    });
    if (!exactFound) {
      // Fallback: match rules whose fields contain the specified criteria
      STATE.windowRules.forEach((r, idx) => {
        const classOk = !match.class || (r.match.class && matchFieldValue(r.match.class, match.class, false));
        const bundleOk =
          !match.bundleId || (r.match.bundleId && matchFieldValue(r.match.bundleId, match.bundleId, false));
        const titleOk = !match.title || (r.match.title && matchFieldValue(r.match.title, match.title, true));
        if (classOk && bundleOk && titleOk) {
          out.add(idx);
        }
      });
    }
  }
  return Array.from(out).sort((a, b) => a - b);
}

export function executeUnruleCommand(rawArgs: string, curInfo?: CurrentWindowInfo): RuleCommandResult {
  const trimmedLow = rawArgs.trim().toLowerCase();
  if (trimmedLow === 'clear' || trimmedLow === 'all') {
    const winCount = STATE.windowRules.length;
    const wsCount = STATE.workspaceRules.length;
    STATE.windowRules = [];
    STATE.workspaceRules = [];
    saveUserPrefs();
    return {
      ok: true,
      message: `Cleared all rules (${winCount} window, ${wsCount} workspace)`,
    };
  }
  if (isWorkspaceUnruleInput(rawArgs)) {
    return executeWorkspaceUnruleCommand(rawArgs);
  }
  const parsed = parseUnruleArgs(rawArgs, curInfo);
  if (!parsed.ok) {
    return { ok: false, message: parsed.error || 'Invalid unrule syntax' };
  }

  if (parsed.clearAll) {
    const count = STATE.windowRules.length;
    STATE.windowRules = [];
    saveUserPrefs();
    return {
      ok: true,
      message: `Cleared all ${count} window rule${count === 1 ? '' : 's'}`,
    };
  }

  const targetIdxs = resolveTargetRuleIndices(parsed.ruleIndices, parsed.match);
  if (targetIdxs.length === 0) {
    return { ok: false, message: 'No matching rule found' };
  }

  if (parsed.clearRule) {
    const targetSet = new Set(targetIdxs);
    STATE.windowRules = STATE.windowRules.filter((_, idx) => !targetSet.has(idx));
    saveUserPrefs();
    return {
      ok: true,
      message: `Removed ${targetIdxs.length} rule${targetIdxs.length === 1 ? '' : 's'}`,
    };
  }

  // Remove only specific attributes from matched rule(s)
  let attrsRemoved = 0;
  let rulesRemoved = 0;
  const toDelete = new Set<number>();

  for (const idx of targetIdxs) {
    const rule = STATE.windowRules[idx];
    for (const k of parsed.attrKeys) {
      if (rule.actions[k] !== undefined) {
        delete rule.actions[k];
        attrsRemoved++;
      }
    }
    if (!hasAnyAction(rule.actions)) {
      toDelete.add(idx);
      rulesRemoved++;
    }
  }

  if (toDelete.size > 0) {
    STATE.windowRules = STATE.windowRules.filter((_, idx) => !toDelete.has(idx));
  }

  const attrLabels = parsed.attrKeys.map((k) => RULE_ACTION_CLI_NAMES[k]).join(', ');

  if (attrsRemoved === 0) {
    return {
      ok: false,
      message: `Matched rule(s) did not have attribute(s): ${attrLabels}`,
    };
  }

  saveUserPrefs();
  return {
    ok: true,
    message:
      rulesRemoved > 0
        ? `Removed ${attrLabels} (deleted ${rulesRemoved} empty rule${rulesRemoved === 1 ? '' : 's'})`
        : `Removed ${attrLabels} from ${targetIdxs.length} rule${targetIdxs.length === 1 ? '' : 's'}`,
  };
}

function resolveWorkspaceByTag(
  workspaces: WorkspaceState[],
  tag: string
): WorkspaceState | null {
  const t = tag.trim();
  if (!t) return null;
  if (/^\d+$/.test(t)) {
    const idx = parseInt(t, 10) - 1;
    if (idx >= 0 && idx < workspaces.length) return workspaces[idx];
    return null;
  }
  const low = t.toLowerCase();
  return (
    workspaces.find((w) => w.name.toLowerCase() === low) ||
    workspaces.find((w) => w.name.toLowerCase().includes(low)) ||
    null
  );
}

function mergeRuleActions(rules: WindowRule[]): WindowRuleActions {
  const combined: WindowRuleActions = {};
  for (const r of rules) {
    Object.assign(combined, r.actions);
  }
  return combined;
}

function captureWindowSnapshotIfNeeded(hash: number): void {
  if (STATE.ruleAppliedSnapshots[hash]) return;
  const meta = STATE.windows[hash];
  const loc = findWindowLocation(hash);
  const snap: WindowRuleSnapshot = {
    wasFloating: STATE.floating.has(hash),
    wasPseudotiled: STATE.pseudotiled.has(hash),
    wasShaded: STATE.shaded.has(hash),
    wasPinned: STATE.pinnedWindows.has(hash),
    wasScratchpad: loc?.type === 'scratchpad',
    wsIndex: loc?.type === 'workspace' ? loc.workspace.index : meta?.lastPlacement?.wsIndex ?? null,
    frameId:
      loc && loc.type !== 'floating' ? loc.frame.id : meta?.lastPlacement?.frameId ?? null,
    screenId:
      loc && loc.type !== 'floating'
        ? loc.screenState.screenId
        : meta?.lastPlacement?.screenId ?? null,
    floatRect: meta?.floatRect ? { ...meta.floatRect } : null,
  };
  STATE.ruleAppliedSnapshots[hash] = snap;
}

function resolveRuleFloatRectFromActions(
  actions: WindowRuleActions,
  scr: Screen,
  fallbackRect: Rectangle | null
): Rectangle | null {
  const sizeSpec = actions.sizeF || actions.size;
  const posSpec =
    actions.posF || actions.pos || (actions.floatplacement === 'center' ? 'center' : undefined);
  if (!sizeSpec && !posSpec) return null;

  const svf = scr.flippedVisibleFrame();
  let width = fallbackRect && fallbackRect.width >= 100 ? Math.round(fallbackRect.width) : Math.round(svf.width * 0.64);
  let height = fallbackRect && fallbackRect.height >= 60 ? Math.round(fallbackRect.height) : Math.round(svf.height * 0.68);

  if (sizeSpec) {
    const parsedSize = parseSizeSpec(sizeSpec, svf);
    if (parsedSize) {
      width = parsedSize.width;
      height = parsedSize.height;
    }
  }

  let x = fallbackRect ? Math.round(fallbackRect.x) : Math.round(svf.x + (svf.width - width) / 2);
  let y = fallbackRect ? Math.round(fallbackRect.y) : Math.round(svf.y + (svf.height - height) / 2);

  if (posSpec) {
    const parsedPos = parsePosSpec(posSpec, svf, width, height, Math.max(8, CONFIG.GAP));
    if (parsedPos) {
      x = parsedPos.x;
      y = parsedPos.y;
    }
  } else {
    // Keep within screen bounds if only size changed
    x = Math.max(svf.x, Math.min(svf.x + svf.width - width, x));
    y = Math.max(svf.y, Math.min(svf.y + svf.height - height, y));
  }

  return { x, y, width, height };
}

/**
 * Resolves reactive floating geometry (`size-f`/`size` + `pos-f`/`pos`) for a tracked window
 * whenever it enters floating, pinned, or floating-workspace mode.
 */
export function resolveRuleFloatRectForHash(
  hash: number,
  scr: Screen,
  fallbackRect: Rectangle | null
): Rectangle | null {
  if (STATE.windowRules.length === 0) return null;
  const meta = STATE.windows[hash];
  if (!meta) return null;
  const info = {
    appName: meta.appName || '',
    bundleId: meta.bundleId || null,
    title: meta.rawTitle || meta.title || (meta.win ? safeWindowTitle(meta.win) : ''),
  };
  const matched = findMatchingRulesForInfo(info);
  if (matched.length === 0) return null;
  const combined = mergeRuleActions(matched);
  return resolveRuleFloatRectFromActions(combined, scr, fallbackRect);
}

/**
 * Resolves reactive pseudotile geometry (`size-p`/`size` + `pos-p`/`pos`) for a tracked window
 * inside its assigned frame tile.
 */
export function resolveRulePseudotileRectForHash(
  hash: number,
  frameRect: Rectangle
): { rect: Rectangle; hasSize: boolean; hasPos: boolean } | null {
  if (STATE.windowRules.length === 0) return null;
  const meta = STATE.windows[hash];
  if (!meta) return null;
  const info = {
    appName: meta.appName || '',
    bundleId: meta.bundleId || null,
    title: meta.rawTitle || meta.title || (meta.win ? safeWindowTitle(meta.win) : ''),
  };
  const matched = findMatchingRulesForInfo(info);
  if (matched.length === 0) return null;
  const combined = mergeRuleActions(matched);
  const sizeSpec = combined.sizeP || combined.size;
  const posSpec = combined.posP || combined.pos;
  if (!sizeSpec && !posSpec) return null;

  let width =
    meta.floatRect && meta.floatRect.width >= 100
      ? Math.min(meta.floatRect.width, frameRect.width)
      : Math.round(frameRect.width * 0.65);
  let height =
    meta.floatRect && meta.floatRect.height >= 60
      ? Math.min(meta.floatRect.height, frameRect.height)
      : Math.round(frameRect.height * 0.65);

  if (sizeSpec) {
    const parsedSize = parseSizeSpec(sizeSpec, frameRect);
    if (parsedSize) {
      width = parsedSize.width;
      height = parsedSize.height;
    }
  }

  let x = frameRect.x + Math.max(0, Math.round((frameRect.width - width) / 2));
  let y = frameRect.y + Math.max(0, Math.round((frameRect.height - height) / 2));

  if (posSpec) {
    const parsedPos = parsePosSpec(posSpec, frameRect, width, height, Math.max(0, CONFIG.GAP));
    if (parsedPos) {
      x = parsedPos.x;
      y = parsedPos.y;
    }
  }

  return {
    rect: { x, y, width, height },
    hasSize: Boolean(sizeSpec),
    hasPos: Boolean(posSpec),
  };
}

function applyCombinedActionsToWindow(
  win: Window,
  hash: number,
  actions: WindowRuleActions,
  isNewWindow: boolean
): 'unmanaged' | 'applied' {
  if (actions.manage === false) {
    detachWindowEverywhere(hash);
    STATE.floating.delete(hash);
    STATE.pseudotiled.delete(hash);
    STATE.pinnedWindows.delete(hash);
    return 'unmanaged';
  }

  captureWindowSnapshotIfNeeded(hash);

  const scr = win.screen() || currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return 'applied';

  const meta = STATE.windows[hash];
  const wantFloating = actions.floating === true || actions.pin === true;
  const wantTiled = actions.floating === false && actions.pin !== true;

  // Target workspace / scratchpad placement
  let targetWs: WorkspaceState | null = null;
  if (actions.tag) {
    targetWs = resolveWorkspaceByTag(ss.workspaces, actions.tag);
  }

  if (actions.scratchpad === true) {
    detachWindowEverywhere(hash);
    STATE.floating.delete(hash);
    const spFrame =
      findFrameById(ss.scratchpad.root, ss.scratchpad.activeFrameId) ||
      getLeafFrames(ss.scratchpad.root)[0];
    attachWindowToTargetContainer(
      win,
      ss.scratchpad,
      boxToRect(scr.flippedVisibleFrame(), ss.scratchpad.box),
      {
        targetTiledFrame: spFrame,
        forceTiled: wantTiled,
        focusWindow: actions.focus === true,
      }
    );
    if (actions.focus === true) {
      ss.scratchpad.visible = true;
      ss.scratchpad.focused = true;
    }
  } else if (wantFloating) {
    const destWs = targetWs || ss.workspaces[ss.activeWsIndex];
    const wsIdx = destWs ? destWs.index : ss.activeWsIndex;
    let initRect = meta?.floatRect || null;
    if (!initRect) {
      try {
        const live = win.frame();
        if (live && live.width >= 100 && live.height >= 60) {
          initRect = { ...live };
        }
      } catch (e) {}
    }
    const resolvedRuleRect = resolveRuleFloatRectFromActions(actions, scr, initRect);
    const finalRect = resolvedRuleRect || initRect || {
      x: Math.round(scr.flippedVisibleFrame().x + scr.flippedVisibleFrame().width * 0.18),
      y: Math.round(scr.flippedVisibleFrame().y + scr.flippedVisibleFrame().height * 0.15),
      width: Math.round(scr.flippedVisibleFrame().width * 0.64),
      height: Math.round(scr.flippedVisibleFrame().height * 0.68),
    };
    if (STATE.fakeNotionWM && destWs) {
      const floatFrames = ensureContainerFloatingFrames(destWs);
      const ff = createFloatingFrameNode(finalRect);
      floatFrames.push(ff);
      attachWindowToFrame(win, ff);
      if (actions.focus !== false) {
        destWs.activeFloatingFrameId = ff.id;
        recordWindowFocus(hash);
      }
    } else {
      detachWindowEverywhere(hash);
      STATE.floating.add(hash);
    }
    if (meta) {
      meta.floatRect = { ...finalRect };
      meta.pseudoFloatRect = { ...finalRect };
      if (!meta.lastPlacement) {
        meta.lastPlacement = {
          screenId: ss.screenId,
          isScratchpad: false,
          wsIndex: wsIdx,
          frameId: '',
        };
      }
      if (resolvedRuleRect) {
        try {
          win.setFrame(resolvedRuleRect);
          meta.lastAppliedRect = { ...resolvedRuleRect };
        } catch (e) {}
      }
    }
  } else if (targetWs) {
    detachWindowEverywhere(hash);
    STATE.floating.delete(hash);
    const targetFrame =
      findFrameById(targetWs.root, targetWs.activeFrameId) || getLeafFrames(targetWs.root)[0];
    const wsBounds = getEffectivePhysicalBounds(ss, scr.flippedVisibleFrame(), scr);
    attachWindowToTargetContainer(win, targetWs, wsBounds, {
      targetTiledFrame: targetFrame,
      forceTiled: wantTiled,
      focusWindow: actions.focus !== false,
    });
  } else if (wantTiled || (isNewWindow && !findWindowLocation(hash))) {
    const loc = findWindowLocation(hash);
    if (!loc || loc.type === 'floating' || loc.type === 'floating_frame') {
      detachWindowEverywhere(hash);
      STATE.floating.delete(hash);
      const ctx = getActiveTreeContext(scr);
      const container = ctx.isScratchpad ? ctx.screenState.scratchpad : ctx.workspace;
      const targetFrame: FrameNode | null =
        findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root)[0] || null;
      attachWindowToTargetContainer(win, container, ctx.bounds, {
        targetTiledFrame: targetFrame,
        forceTiled: wantTiled,
        focusWindow: actions.focus !== false,
      });
    }
  }

  if (actions.pseudotile === true) {
    STATE.pseudotiled.add(hash);
    if (meta) meta.lastAppliedRect = null;
  } else if (actions.pseudotile === false) {
    STATE.pseudotiled.delete(hash);
    if (meta) meta.lastAppliedRect = null;
  }

  // Also apply reactive float size/pos if window is already floating (e.g. via toggle, WS-float, or SP-float)
  const curLoc = findWindowLocation(hash);
  const isInFloatingContainer = Boolean(
    (curLoc && curLoc.type === 'floating_frame') ||
      (curLoc && curLoc.type === 'workspace' && curLoc.workspace.floating) ||
      (curLoc && curLoc.type === 'scratchpad' && curLoc.screenState.scratchpad.floating)
  );
  if (!wantFloating && (STATE.floating.has(hash) || isInFloatingContainer)) {
    const fallbackRect = meta?.floatRect || (() => {
      try {
        return win.frame();
      } catch (e) {
        return null;
      }
    })();
    const ruleFloatRect = resolveRuleFloatRectFromActions(actions, scr, fallbackRect);
    if (ruleFloatRect) {
      try {
        win.setFrame(ruleFloatRect);
        if (meta) {
          if (curLoc && curLoc.type === 'floating_frame') {
            if (STATE.pseudotiled.has(hash)) {
              meta.pseudoFloatRect = { ...ruleFloatRect };
            } else {
              curLoc.frame.floatRect = { ...ruleFloatRect };
              meta.floatRect = { ...ruleFloatRect };
            }
          } else {
            meta.floatRect = { ...ruleFloatRect };
          }
          meta.lastAppliedRect = { ...ruleFloatRect };
        }
      } catch (e) {}
    }
  } else if (STATE.pseudotiled.has(hash) && (actions.sizeP || actions.size || actions.posP || actions.pos)) {
    if (meta) {
      if (actions.sizeP || actions.size) meta.floatRect = null;
      meta.lastAppliedRect = null;
    }
  }

  if (actions.pin === true) {
    STATE.pinnedWindows.add(hash);
  } else if (actions.pin === false) {
    STATE.pinnedWindows.delete(hash);
  }

  if (actions.shade === true) {
    STATE.shaded.add(hash);
  } else if (actions.shade === false) {
    STATE.shaded.delete(hash);
  }

  if (targetWs && actions.switchtag === true && ss.activeWsIndex !== targetWs.index) {
    switchToWorkspace(targetWs.index);
  }

  if (actions.focus === true && !isNewWindow) {
    try {
      setEventGuard(180);
      win.focus();
      win.raise();
    } catch (e) {}
  }

  return 'applied';
}

function consumeOnceRules(matchedRules: WindowRule[]): void {
  const onceIds = new Set(matchedRules.filter((r) => r.actions.once === true).map((r) => r.id));
  if (onceIds.size === 0) return;
  STATE.windowRules = STATE.windowRules.filter((r) => !onceIds.has(r.id));
  saveUserPrefs();
}

/**
 * Called during routeWindowToActiveSplit() for newly opened windows when STATE.rulesAutoApply is ON.
 * Returns:
 *  - 'unmanaged': rule set manage=off, caller should NOT attach or tile the window
 *  - 'handled': rule placed/styled the window and applied layout
 *  - 'none': no rule matched (or autoapply is off)
 */
export function applyRulesToNewWindow(
  win: Window,
  hash: number
): 'unmanaged' | 'handled' | 'none' {
  if (!STATE.rulesAutoApply || STATE.windowRules.length === 0) return 'none';
  const meta = STATE.windows[hash];
  const info = {
    appName: meta?.appName || '',
    bundleId: meta?.bundleId || null,
    title: meta?.rawTitle || meta?.title || safeWindowTitle(win),
  };
  const matched = findMatchingRulesForInfo(info);
  if (matched.length === 0) return 'none';

  const combined = mergeRuleActions(matched);
  const res = applyCombinedActionsToWindow(win, hash, combined, true);
  consumeOnceRules(matched);

  if (res === 'unmanaged') {
    return 'unmanaged';
  }

  const scr = win.screen() || currentScreen();
  const shouldFocus = combined.focus !== false;
  applyLayout(scr, {
    forceResize: true,
    raiseAll: true,
    raiseActive: shouldFocus,
    focusActive: shouldFocus,
  });

  // Flag if the rule routed the new window onto a hidden workspace, closed Scratchpad, or parked tab
  const postLoc = findWindowLocation(hash);
  if (
    STATE.parked.has(hash) ||
    (postLoc &&
      postLoc.type === 'workspace' &&
      !getVisibleWorkspaceIndices(postLoc.screenState).has(postLoc.workspace.index)) ||
    (postLoc &&
      postLoc.type === 'floating_frame' &&
      (postLoc.isScratchpad
        ? !postLoc.screenState.scratchpad.visible
        : !postLoc.workspace || !getVisibleWorkspaceIndices(postLoc.screenState).has(postLoc.workspace.index))) ||
    (postLoc && postLoc.type === 'scratchpad' && !postLoc.screenState.scratchpad.visible)
  ) {
    markWindowUrgent(hash, 'spawn');
  }
  return 'handled';
}

function selectRulesByFilter(
  filterArg: string | undefined,
  curInfo?: CurrentWindowInfo
): { ok: boolean; rules: WindowRule[]; error?: string } {
  const trimmed = (filterArg || '').trim();
  if (!trimmed) {
    return { ok: true, rules: [...STATE.windowRules] };
  }

  const info = curInfo || getCurrentWindowInfo();
  const tokens = tokenizeRuleArgs(trimmed);
  const ruleIndices: number[] = [];
  const match: WindowRuleMatch = {};

  for (const tok of tokens) {
    if (/^\d+$/.test(tok)) {
      ruleIndices.push(parseInt(tok, 10));
      continue;
    }
    const eqIdx = tok.indexOf('=');
    if (eqIdx > 0) {
      const kRaw = tok.slice(0, eqIdx).trim().toLowerCase();
      const vRaw = tok.slice(eqIdx + 1).trim();
      const mf = MATCH_KEYWORD_MAP[kRaw];
      if (mf && vRaw) {
        match[mf] = vRaw;
        continue;
      }
      return { ok: false, rules: [], error: `Unknown filter token "${tok}"` };
    }
    const bare = tryConsumeBareMatcher(tok, match, info);
    if (bare.consumed) {
      if (bare.error) return { ok: false, rules: [], error: bare.error };
      continue;
    }
    return { ok: false, rules: [], error: `Unknown filter token "${tok}"` };
  }

  const idxs = resolveTargetRuleIndices(ruleIndices, match);
  return { ok: true, rules: idxs.map((i) => STATE.windowRules[i]) };
}

export function applyRulesToOpenWindows(
  filterArg?: string,
  curInfo?: CurrentWindowInfo
): RuleCommandResult {
  const trimmed = (filterArg || '').trim();
  if (trimmed && isWorkspaceUnruleInput(trimmed)) {
    return applyWorkspaceRulesFiltered(trimmed);
  }
  if (STATE.windowRules.length === 0 && STATE.workspaceRules.length === 0) {
    return { ok: false, message: 'No window or workspace rules defined' };
  }

  let wsAppliedCount = 0;
  if (!trimmed && STATE.workspaceRules.length > 0) {
    wsAppliedCount = applyAllWorkspaceRulesAcrossScreens();
  }

  if (STATE.windowRules.length === 0) {
    return {
      ok: true,
      message:
        wsAppliedCount > 0
          ? `Applied workspace rules to ${wsAppliedCount} workspace${wsAppliedCount === 1 ? '' : 's'}`
          : 'No workspaces matched the workspace rules',
    };
  }

  const sel = selectRulesByFilter(filterArg, curInfo);
  if (!sel.ok) return { ok: false, message: sel.error || 'Invalid filter' };
  if (sel.rules.length === 0 && wsAppliedCount === 0) {
    return { ok: false, message: 'No matching rules to apply' };
  }

  const affectedScreens = new Set<Screen>();
  let appliedCount = 0;
  const firedRules: WindowRule[] = [];

  for (const key of Object.keys(STATE.windows)) {
    const hash = Number(key);
    const meta = STATE.windows[hash];
    if (!meta || !meta.win) continue;
    let liveWin = meta.win;
    try {
      if (!liveWin.isVisible() && !STATE.parked.has(hash)) continue;
    } catch (e) {
      continue;
    }
    const info = {
      appName: meta.appName || '',
      bundleId: meta.bundleId || null,
      title: meta.rawTitle || meta.title || safeWindowTitle(liveWin),
    };
    const matched = sel.rules.filter((r) => doesRuleMatchInfo(r, info));
    if (matched.length === 0) continue;

    const combined = mergeRuleActions(matched);
    applyCombinedActionsToWindow(liveWin, hash, combined, false);
    firedRules.push(...matched);
    appliedCount++;
    try {
      const scr = liveWin.screen() || currentScreen();
      if (scr) affectedScreens.add(scr);
    } catch (e) {}
  }

  consumeOnceRules(firedRules);

  for (const scr of affectedScreens) {
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: false });
  }

  return {
    ok: true,
    message:
      appliedCount > 0 || wsAppliedCount > 0
        ? [
            appliedCount > 0 ? `${appliedCount} window${appliedCount === 1 ? '' : 's'}` : '',
            wsAppliedCount > 0 ? `${wsAppliedCount} workspace${wsAppliedCount === 1 ? '' : 's'}` : '',
          ]
            .filter(Boolean)
            .join(' + ')
            .replace(/^/, 'Applied rules to ')
        : 'No open windows matched the selected rule(s)',
  };
}

export function unapplyRulesFromOpenWindows(
  filterArg?: string,
  curInfo?: CurrentWindowInfo
): RuleCommandResult {
  const trimmed = (filterArg || '').trim();
  if (trimmed && isWorkspaceUnruleInput(trimmed)) {
    return unapplyWorkspaceRulesFiltered(trimmed);
  }
  let wsRevertedCount = 0;
  if (!trimmed) {
    wsRevertedCount = unapplyAllWorkspaceRulesAcrossScreens();
  }
  let filterRules: WindowRule[] | null = null;
  if (trimmed) {
    const sel = selectRulesByFilter(trimmed, curInfo);
    if (!sel.ok) return { ok: false, message: sel.error || 'Invalid filter' };
    if (sel.rules.length === 0) return { ok: false, message: 'No matching rules to unapply' };
    filterRules = sel.rules;
  }

  const affectedScreens = new Set<Screen>();
  let revertedCount = 0;

  for (const key of Object.keys(STATE.windows)) {
    const hash = Number(key);
    const meta = STATE.windows[hash];
    if (!meta || !meta.win) continue;

    const info = {
      appName: meta.appName || '',
      bundleId: meta.bundleId || null,
      title: meta.rawTitle || meta.title || safeWindowTitle(meta.win),
    };

    const snap = STATE.ruleAppliedSnapshots[hash];
    const matchingRules = (filterRules || STATE.windowRules).filter((r) =>
      doesRuleMatchInfo(r, info)
    );

    if (!snap && matchingRules.length === 0) continue;
    if (filterRules && matchingRules.length === 0) continue;

    const scr = meta.win.screen() || currentScreen();
    const ss = getScreenState(scr);
    if (!scr || !ss) continue;

    if (snap) {
      if (snap.wasPseudotiled) STATE.pseudotiled.add(hash);
      else STATE.pseudotiled.delete(hash);

      if (snap.wasShaded) STATE.shaded.add(hash);
      else STATE.shaded.delete(hash);

      if (snap.wasPinned) STATE.pinnedWindows.add(hash);
      else STATE.pinnedWindows.delete(hash);

      if (snap.wasFloating) {
        detachWindowEverywhere(hash);
        STATE.floating.add(hash);
        if (snap.floatRect) meta.floatRect = { ...snap.floatRect };
      } else if (snap.wasScratchpad) {
        detachWindowEverywhere(hash);
        STATE.floating.delete(hash);
        const spFrame =
          (snap.frameId && findFrameById(ss.scratchpad.root, snap.frameId)) ||
          getLeafFrames(ss.scratchpad.root)[0];
        if (spFrame) attachWindowToFrame(meta.win, spFrame);
      } else {
        detachWindowEverywhere(hash);
        STATE.floating.delete(hash);
        const targetWs =
          (snap.wsIndex !== null && ss.workspaces[snap.wsIndex]) || getActiveWorkspace(ss);
        const targetFrame =
          (snap.frameId && findFrameById(targetWs.root, snap.frameId)) ||
          findFrameById(targetWs.root, targetWs.activeFrameId) ||
          getLeafFrames(targetWs.root)[0];
        if (targetFrame) {
          attachWindowToFrame(meta.win, targetFrame);
          normalizeFrameTabsAndScroll(targetFrame);
        }
      }
      delete STATE.ruleAppliedSnapshots[hash];
    } else {
      // No snapshot (e.g. after reload): clear rule-applied flags and re-tile into current workspace
      const combined = mergeRuleActions(matchingRules);
      if (combined.pseudotile) STATE.pseudotiled.delete(hash);
      if (combined.shade) STATE.shaded.delete(hash);
      if (combined.pin) STATE.pinnedWindows.delete(hash);
      if (combined.floating || combined.pin || combined.scratchpad) {
        detachWindowEverywhere(hash);
        STATE.floating.delete(hash);
        const ws = getActiveWorkspace(ss);
        const targetFrame =
          findFrameById(ws.root, ws.activeFrameId) || getLeafFrames(ws.root)[0];
        if (targetFrame) {
          attachWindowToFrame(meta.win, targetFrame);
          normalizeFrameTabsAndScroll(targetFrame);
        }
      }
    }

    affectedScreens.add(scr);
    revertedCount++;
  }

  for (const scr of affectedScreens) {
    applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: false });
  }

  return {
    ok: true,
    message:
      revertedCount > 0 || wsRevertedCount > 0
        ? [
            revertedCount > 0 ? `${revertedCount} window${revertedCount === 1 ? '' : 's'}` : '',
            wsRevertedCount > 0 ? `${wsRevertedCount} workspace${wsRevertedCount === 1 ? '' : 's'}` : '',
          ]
            .filter(Boolean)
            .join(' + ')
            .replace(/^/, 'Unapplied rules from ')
        : 'No open windows or workspaces had applied rules to revert',
  };
}

// ============================================================================
// WORKSPACE RULES (default layout, split preset, root ratio, ws-float)
// ============================================================================

export type WorkspaceRuleActionKey = keyof WorkspaceRuleActions;

export const ALL_WS_RULE_ACTION_KEYS: WorkspaceRuleActionKey[] = [
  'preset',
  'layout',
  'ratio',
  'floating',
];

const WS_ACTION_ALIASES: Record<string, WorkspaceRuleActionKey> = {
  preset: 'preset',
  split: 'preset',
  layout: 'layout',
  ratio: 'ratio',
  floating: 'floating',
  float: 'floating',
  'ws-float': 'floating',
  wsfloat: 'floating',
};

const VALID_LAYOUT_MAP: Record<string, FrameLayoutAlgorithm> = {
  v: 'vertical',
  vertical: 'vertical',
  h: 'horizontal',
  horizontal: 'horizontal',
  m: 'max',
  max: 'max',
  g: 'grid',
  grid: 'grid',
};

const VALID_PRESETS = new Set<WorkspaceLayoutPreset>(['full', 'half', 'third', 'middle', '3col']);

export interface CurrentWorkspaceRuleInfo {
  target: string; // e.g. '1', '2', 'sp'
  label: string;
  layout: string;
  frameCount: number;
  isFloating: boolean;
}

export function getCurrentWorkspaceRuleInfo(): CurrentWorkspaceRuleInfo {
  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) {
    return { target: '1', label: 'WS 1', layout: 'vertical', frameCount: 1, isFloating: false };
  }
  if (ss.scratchpad.visible && ss.scratchpad.focused) {
    const frames = getLeafFrames(ss.scratchpad.root);
    const af = findFrameById(ss.scratchpad.root, ss.scratchpad.activeFrameId) || frames[0];
    return {
      target: 'sp',
      label: 'Scratchpad',
      layout: (af && af.layout) || 'vertical',
      frameCount: frames.length,
      isFloating: Boolean(ss.scratchpad.floating),
    };
  }
  const ws = getActiveWorkspace(ss);
  const frames = getLeafFrames(ws.root);
  const af = findFrameById(ws.root, ws.activeFrameId) || frames[0];
  return {
    target: String(ws.index + 1),
    label: ws.name,
    layout: (af && af.layout) || 'vertical',
    frameCount: frames.length,
    isFloating: Boolean(ws.floating),
  };
}

export function normalizeWsTarget(raw: string): string {
  const t = raw.trim().toLowerCase();
  if (t === 'all' || t === '*') return '*';
  if (t === 'sp' || t === 'scratchpad') return 'sp';
  return raw.trim();
}

export function formatWorkspaceRuleActions(actions: WorkspaceRuleActions): string {
  const parts: string[] = [];
  if (actions.preset !== undefined) parts.push(`preset=${actions.preset}`);
  if (actions.layout !== undefined) parts.push(`layout=${actions.layout}`);
  if (actions.ratio !== undefined) parts.push(`ratio=${actions.ratio}`);
  if (actions.floating !== undefined) parts.push(`floating=${actions.floating ? 'on' : 'off'}`);
  return parts.join(' ');
}

export function formatWorkspaceRuleSummary(rule: WorkspaceRule): string {
  return `ws=${quoteIfNeeded(rule.target)}  →  ${formatWorkspaceRuleActions(rule.actions)}`;
}

export function isWorkspaceRuleInput(rawArgs: string): boolean {
  const tokens = tokenizeRuleArgs(rawArgs);
  if (tokens.length === 0) return false;
  let hasWindowMatcher = false;
  let hasWsSignal = false;
  for (const tok of tokens) {
    const low = tok.toLowerCase();
    const eq = low.indexOf('=');
    const k = eq > 0 ? low.slice(0, eq) : low;
    if (
      k === 'class' ||
      k === 'app' ||
      k === 'bundle_id' ||
      k === 'bundle' ||
      k === 'title' ||
      k.includes('/')
    ) {
      hasWindowMatcher = true;
    }
    if (
      k === 'ws' ||
      k === 'workspace' ||
      k === 'preset' ||
      k === 'split' ||
      k === 'layout' ||
      k === 'ratio' ||
      k === 'ws-float' ||
      k === 'wsfloat' ||
      (eq < 0 && (low === 'sp' || low === 'scratchpad'))
    ) {
      hasWsSignal = true;
    }
  }
  return hasWsSignal && !hasWindowMatcher;
}

export function isWorkspaceUnruleInput(rawArgs: string): boolean {
  const tokens = tokenizeRuleArgs(rawArgs);
  if (tokens.length === 0) return false;
  let hasWindowMatcher = false;
  let hasWsTarget = false;
  for (const tok of tokens) {
    const low = tok.toLowerCase();
    const eq = low.indexOf('=');
    const k = eq > 0 ? low.slice(0, eq) : low;
    if (
      k === 'class' ||
      k === 'app' ||
      k === 'bundle_id' ||
      k === 'bundle' ||
      k === 'title' ||
      k.includes('/')
    ) {
      hasWindowMatcher = true;
    }
    if (
      /^w\d+$/i.test(low) ||
      k === 'ws' ||
      k === 'workspace' ||
      k === 'preset' ||
      k === 'split' ||
      k === 'layout' ||
      k === 'ratio' ||
      k === 'ws-float' ||
      k === 'wsfloat' ||
      (eq < 0 && (low === 'sp' || low === 'scratchpad'))
    ) {
      hasWsTarget = true;
    }
  }
  return hasWsTarget && !hasWindowMatcher;
}

export interface ParsedWorkspaceRuleInput {
  ok: boolean;
  target: string;
  actions: WorkspaceRuleActions;
  error?: string;
}

export function parseWorkspaceRuleArgs(rawArgs: string): ParsedWorkspaceRuleInput {
  const curWs = getCurrentWorkspaceRuleInfo();
  const tokens = tokenizeRuleArgs(rawArgs);
  let target = '';
  const actions: WorkspaceRuleActions = {};

  for (const tok of tokens) {
    const low = tok.toLowerCase();
    const eqIdx = tok.indexOf('=');
    if (eqIdx > 0) {
      const kRaw = tok.slice(0, eqIdx).trim().toLowerCase();
      const vRaw = tok.slice(eqIdx + 1).trim();
      if (!vRaw) {
        return { ok: false, target, actions, error: `Missing value for "${kRaw}="` };
      }
      if (kRaw === 'ws' || kRaw === 'workspace' || kRaw === 'tag') {
        target = normalizeWsTarget(vRaw);
        continue;
      }
      const actKey = WS_ACTION_ALIASES[kRaw];
      if (!actKey) {
        return { ok: false, target, actions, error: `Unknown workspace rule key "${kRaw}"` };
      }
      if (actKey === 'layout') {
        const mapped = VALID_LAYOUT_MAP[vRaw.toLowerCase()];
        if (!mapped) {
          return { ok: false, target, actions, error: `Invalid layout "${vRaw}" (vertical|horizontal|max|grid)` };
        }
        actions.layout = mapped;
      } else if (actKey === 'preset') {
        const pv = vRaw.toLowerCase() as WorkspaceLayoutPreset;
        if (!VALID_PRESETS.has(pv)) {
          return { ok: false, target, actions, error: `Invalid preset "${vRaw}" (full|half|third|middle|3col)` };
        }
        actions.preset = pv;
      } else if (actKey === 'ratio') {
        const n = parseInt(vRaw.replace(/%$/, ''), 10);
        if (isNaN(n) || n < 10 || n > 90) {
          return { ok: false, target, actions, error: `Invalid ratio "${vRaw}" (use 10..90)` };
        }
        actions.ratio = n;
      } else if (actKey === 'floating') {
        const b = parseBoolVal(vRaw);
        if (b === null) {
          return { ok: false, target, actions, error: `Invalid boolean for ${kRaw}="${vRaw}" (use on/off)` };
        }
        actions.floating = b;
      }
      continue;
    }

    if (low === 'ws' || low === 'workspace') {
      target = curWs.target;
      continue;
    }
    if (low === 'sp' || low === 'scratchpad') {
      target = 'sp';
      continue;
    }
    if (low === 'floating' || low === 'float' || low === 'ws-float' || low === 'wsfloat') {
      actions.floating = true;
      continue;
    }
    return {
      ok: false,
      target,
      actions,
      error: `Unknown workspace rule token "${tok}" (use ws[=<#|sp|*>], preset=, layout=, ratio=, floating=on|off)`,
    };
  }

  if (!target) {
    target = curWs.target;
  }

  if (Object.keys(actions).length === 0) {
    return {
      ok: false,
      target,
      actions,
      error: 'Specify at least one workspace attribute (preset=, layout=, ratio=, floating=on|off)',
    };
  }

  return { ok: true, target, actions };
}

export function executeWorkspaceRuleCommand(rawArgs: string): RuleCommandResult {
  const parsed = parseWorkspaceRuleArgs(rawArgs);
  if (!parsed.ok) {
    return { ok: false, message: parsed.error || 'Invalid workspace rule' };
  }

  const normTarget = parsed.target.toLowerCase();
  const existingIdx = STATE.workspaceRules.findIndex((r) => r.target.toLowerCase() === normTarget);
  if (existingIdx >= 0) {
    const existing = STATE.workspaceRules[existingIdx];
    existing.actions = { ...existing.actions, ...parsed.actions };
    saveUserPrefs();
    return {
      ok: true,
      message: `Updated workspace rule W${existingIdx + 1}: ${formatWorkspaceRuleSummary(existing)}`,
    };
  }

  const newRule: WorkspaceRule = {
    id: `WR${Date.now().toString(36)}_${ruleIdCounter++}`,
    target: parsed.target,
    actions: parsed.actions,
  };
  STATE.workspaceRules.push(newRule);
  saveUserPrefs();
  return {
    ok: true,
    message: `Added workspace rule W${STATE.workspaceRules.length}: ${formatWorkspaceRuleSummary(newRule)}`,
  };
}

export interface ParsedWorkspaceUnruleInput {
  ok: boolean;
  clearAllWs: boolean;
  clearRule: boolean;
  ruleIndices: number[]; // 1-based
  target: string | null;
  attrKeys: WorkspaceRuleActionKey[];
  error?: string;
}

export function parseWorkspaceUnruleArgs(rawArgs: string): ParsedWorkspaceUnruleInput {
  const curWs = getCurrentWorkspaceRuleInfo();
  const tokens = tokenizeRuleArgs(rawArgs);
  const ruleIndices: number[] = [];
  let target: string | null = null;
  const attrKeys: WorkspaceRuleActionKey[] = [];
  let clearFlag = false;

  for (const tok of tokens) {
    const low = tok.toLowerCase();
    if (low === 'clear' || low === 'all') {
      clearFlag = true;
      continue;
    }
    const wNum = low.match(/^w(\d+)$/);
    if (wNum) {
      ruleIndices.push(parseInt(wNum[1], 10));
      continue;
    }
    const eqIdx = tok.indexOf('=');
    if (eqIdx > 0) {
      const k = tok.slice(0, eqIdx).trim().toLowerCase();
      const v = tok.slice(eqIdx + 1).trim();
      if ((k === 'ws' || k === 'workspace' || k === 'tag') && v) {
        target = normalizeWsTarget(v);
        continue;
      }
      const ak = WS_ACTION_ALIASES[k];
      if (ak) {
        if (!attrKeys.includes(ak)) attrKeys.push(ak);
        continue;
      }
      return { ok: false, clearAllWs: false, clearRule: false, ruleIndices, target, attrKeys, error: `Unknown token "${tok}"` };
    }
    if (low === 'ws' || low === 'workspace') {
      target = curWs.target;
      continue;
    }
    if (low === 'sp' || low === 'scratchpad') {
      target = 'sp';
      continue;
    }
    const ak = WS_ACTION_ALIASES[low];
    if (ak) {
      if (!attrKeys.includes(ak)) attrKeys.push(ak);
      continue;
    }
    return { ok: false, clearAllWs: false, clearRule: false, ruleIndices, target, attrKeys, error: `Unknown token "${tok}"` };
  }

  if (ruleIndices.length === 0 && !target) {
    if (clearFlag) {
      return { ok: true, clearAllWs: true, clearRule: true, ruleIndices, target, attrKeys };
    }
    return {
      ok: false,
      clearAllWs: false,
      clearRule: false,
      ruleIndices,
      target,
      attrKeys,
      error: 'Specify w#, ws, or ws=<#> (e.g. unrule w1 layout, unrule ws=2 clear)',
    };
  }

  return {
    ok: true,
    clearAllWs: false,
    clearRule: clearFlag || attrKeys.length === 0,
    ruleIndices,
    target,
    attrKeys,
  };
}

export function resolveTargetWorkspaceRuleIndices(
  ruleIndices: number[],
  target: string | null
): number[] {
  const out = new Set<number>();
  for (const num of ruleIndices) {
    if (num >= 1 && num <= STATE.workspaceRules.length) out.add(num - 1);
  }
  if (target) {
    const tLow = target.toLowerCase();
    STATE.workspaceRules.forEach((r, idx) => {
      if (r.target.toLowerCase() === tLow) out.add(idx);
    });
  }
  return Array.from(out).sort((a, b) => a - b);
}

export function executeWorkspaceUnruleCommand(rawArgs: string): RuleCommandResult {
  const parsed = parseWorkspaceUnruleArgs(rawArgs);
  if (!parsed.ok) return { ok: false, message: parsed.error || 'Invalid workspace unrule syntax' };

  if (parsed.clearAllWs) {
    const c = STATE.workspaceRules.length;
    STATE.workspaceRules = [];
    saveUserPrefs();
    return { ok: true, message: `Cleared all ${c} workspace rule${c === 1 ? '' : 's'}` };
  }

  const targetIdxs = resolveTargetWorkspaceRuleIndices(parsed.ruleIndices, parsed.target);
  if (targetIdxs.length === 0) return { ok: false, message: 'No matching workspace rule found' };

  if (parsed.clearRule) {
    const del = new Set(targetIdxs);
    STATE.workspaceRules = STATE.workspaceRules.filter((_, idx) => !del.has(idx));
    saveUserPrefs();
    return { ok: true, message: `Removed ${targetIdxs.length} workspace rule${targetIdxs.length === 1 ? '' : 's'}` };
  }

  let removedAttrs = 0;
  let removedRules = 0;
  const toDelete = new Set<number>();
  for (const idx of targetIdxs) {
    const r = STATE.workspaceRules[idx];
    for (const k of parsed.attrKeys) {
      if (r.actions[k] !== undefined) {
        delete r.actions[k];
        removedAttrs++;
      }
    }
    if (Object.keys(r.actions).length === 0) {
      toDelete.add(idx);
      removedRules++;
    }
  }
  if (toDelete.size > 0) {
    STATE.workspaceRules = STATE.workspaceRules.filter((_, idx) => !toDelete.has(idx));
  }
  if (removedAttrs === 0) {
    return { ok: false, message: `Matched workspace rule(s) did not have: ${parsed.attrKeys.join(', ')}` };
  }
  saveUserPrefs();
  return {
    ok: true,
    message:
      removedRules > 0
        ? `Removed ${parsed.attrKeys.join(', ')} (deleted ${removedRules} empty workspace rule${removedRules === 1 ? '' : 's'})`
        : `Removed ${parsed.attrKeys.join(', ')} from ${targetIdxs.length} workspace rule${targetIdxs.length === 1 ? '' : 's'}`,
  };
}

function buildPresetTree(preset: WorkspaceLayoutPreset, prefix: string, defaultLayout?: FrameLayoutAlgorithm): LayoutNode {
  const mkFrame = () => {
    const f = createFrameNode(prefix);
    if (defaultLayout) f.layout = defaultLayout;
    return f;
  };
  if (preset === 'full') {
    return mkFrame();
  }
  if (preset === 'half') {
    return {
      id: nextNodeId('S'),
      type: 'split',
      dir: 'v',
      ratio: 0.5,
      first: mkFrame(),
      second: mkFrame(),
    };
  }
  if (preset === 'third') {
    return {
      id: nextNodeId('S'),
      type: 'split',
      dir: 'v',
      ratio: 0.25,
      first: mkFrame(),
      second: mkFrame(),
    };
  }
  if (preset === 'middle') {
    return {
      id: nextNodeId('S'),
      type: 'split',
      dir: 'v',
      ratio: 0.2,
      first: mkFrame(),
      second: {
        id: nextNodeId('S'),
        type: 'split',
        dir: 'v',
        ratio: 0.75,
        first: mkFrame(),
        second: mkFrame(),
      },
    };
  }
  // 3col
  return {
    id: nextNodeId('S'),
    type: 'split',
    dir: 'v',
    ratio: 0.33,
    first: mkFrame(),
    second: {
      id: nextNodeId('S'),
      type: 'split',
      dir: 'v',
      ratio: 0.5,
      first: mkFrame(),
      second: mkFrame(),
    },
  };
}

function doesWsRuleMatchWorkspace(rule: WorkspaceRule, ws: WorkspaceState): boolean {
  const t = rule.target.toLowerCase();
  if (t === '*') return true;
  if (t === 'sp' || t === 'scratchpad') return false;
  if (/^\d+$/.test(t)) return parseInt(t, 10) - 1 === ws.index;
  return ws.name.toLowerCase() === t || ws.name.toLowerCase().includes(t);
}

function mergeWsActions(rules: WorkspaceRule[]): WorkspaceRuleActions {
  const combined: WorkspaceRuleActions = {};
  // Apply wildcard '*' rules first, then specific workspace rules override
  for (const r of rules) {
    if (r.target === '*') Object.assign(combined, r.actions);
  }
  for (const r of rules) {
    if (r.target !== '*') Object.assign(combined, r.actions);
  }
  return combined;
}

function applyActionsToContainer(
  container: { root: LayoutNode; activeFrameId: string; floating?: boolean; zoomed?: boolean },
  snapKey: string,
  prefix: string,
  actions: WorkspaceRuleActions
): void {
  if (!STATE.wsRuleAppliedSnapshots[snapKey]) {
    const frameLayouts: Record<string, FrameLayoutAlgorithm | undefined> = {};
    for (const f of getLeafFrames(container.root)) {
      frameLayouts[f.id] = f.layout;
    }
    STATE.wsRuleAppliedSnapshots[snapKey] = {
      wasFloating: Boolean(container.floating),
      frameLayouts,
      rootRatio: container.root.type === 'split' ? container.root.ratio : null,
    };
  }

  if (actions.preset) {
    const existingHashes: number[] = [];
    for (const f of getLeafFrames(container.root)) {
      for (const h of f.tabs) {
        if (!existingHashes.includes(h)) existingHashes.push(h);
      }
    }
    const newRoot = buildPresetTree(actions.preset, prefix, actions.layout);
    const leaves = getLeafFrames(newRoot);
    if (leaves.length > 0) {
      existingHashes.forEach((h, idx) => {
        const dest = leaves[Math.min(idx, leaves.length - 1)];
        dest.tabs.push(h);
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      });
      for (const l of leaves) normalizeFrameTabsAndScroll(l);
      container.activeFrameId = leaves[0].id;
    }
    container.root = newRoot;
    container.zoomed = false;
  }

  if (actions.layout) {
    for (const f of getLeafFrames(container.root)) {
      f.layout = actions.layout;
      for (const h of f.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }
  }

  if (actions.ratio !== undefined && container.root.type === 'split') {
    container.root.ratio = Math.min(0.9, Math.max(0.1, actions.ratio / 100));
    for (const f of getLeafFrames(container.root)) {
      for (const h of f.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }
  }

  if (actions.floating !== undefined) {
    container.floating = actions.floating;
    for (const f of getLeafFrames(container.root)) {
      for (const h of f.tabs) {
        if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
      }
    }
  }
}

export function applyWorkspaceRulesForWorkspace(scr: Screen, ws: WorkspaceState): boolean {
  if (STATE.workspaceRules.length === 0) return false;
  const matched = STATE.workspaceRules.filter((r) => doesWsRuleMatchWorkspace(r, ws));
  if (matched.length === 0) return false;
  const ss = getScreenState(scr);
  if (!ss) return false;
  const combined = mergeWsActions(matched);
  applyActionsToContainer(ws, `${ss.screenId}:ws:${ws.index}`, 'F', combined);
  return true;
}

export function applyWorkspaceRulesForScratchpad(scr: Screen): boolean {
  if (STATE.workspaceRules.length === 0) return false;
  const matched = STATE.workspaceRules.filter((r) => r.target.toLowerCase() === 'sp');
  if (matched.length === 0) return false;
  const ss = getScreenState(scr);
  if (!ss) return false;
  const combined = mergeWsActions(matched);
  applyActionsToContainer(ss.scratchpad, `${ss.screenId}:sp`, 'SP', combined);
  return true;
}

export function applyAllWorkspaceRulesAcrossScreens(filterRules?: WorkspaceRule[]): number {
  const rules = filterRules || STATE.workspaceRules;
  if (rules.length === 0) return 0;
  let count = 0;
  for (const scr of Screen.all()) {
    const ss = getScreenState(scr);
    if (!ss) continue;
    let screenChanged = false;
    for (const ws of ss.workspaces) {
      const matched = rules.filter((r) => doesWsRuleMatchWorkspace(r, ws));
      if (matched.length > 0) {
        applyActionsToContainer(ws, `${ss.screenId}:ws:${ws.index}`, 'F', mergeWsActions(matched));
        count++;
        screenChanged = true;
      }
    }
    const spMatched = rules.filter((r) => r.target.toLowerCase() === 'sp');
    if (spMatched.length > 0) {
      applyActionsToContainer(ss.scratchpad, `${ss.screenId}:sp`, 'SP', mergeWsActions(spMatched));
      count++;
      screenChanged = true;
    }
    if (screenChanged) {
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: false });
    }
  }
  return count;
}

function applyWorkspaceRulesFiltered(filterArg: string): RuleCommandResult {
  const parsed = parseWorkspaceUnruleArgs(filterArg);
  if (!parsed.ok) return { ok: false, message: parsed.error || 'Invalid workspace filter' };
  const idxs = resolveTargetWorkspaceRuleIndices(parsed.ruleIndices, parsed.target);
  if (idxs.length === 0) return { ok: false, message: 'No matching workspace rule to apply' };
  const selected = idxs.map((i) => STATE.workspaceRules[i]);
  const count = applyAllWorkspaceRulesAcrossScreens(selected);
  return {
    ok: true,
    message:
      count > 0
        ? `Applied workspace rules to ${count} workspace${count === 1 ? '' : 's'}`
        : 'No workspaces matched',
  };
}

function unapplyAllWorkspaceRulesAcrossScreens(filterRules?: WorkspaceRule[]): number {
  let count = 0;
  for (const scr of Screen.all()) {
    const ss = getScreenState(scr);
    if (!ss) continue;
    let screenChanged = false;
    for (const ws of ss.workspaces) {
      const key = `${ss.screenId}:ws:${ws.index}`;
      const snap = STATE.wsRuleAppliedSnapshots[key];
      if (!snap) continue;
      if (filterRules && !filterRules.some((r) => doesWsRuleMatchWorkspace(r, ws))) continue;
      ws.floating = snap.wasFloating;
      for (const f of getLeafFrames(ws.root)) {
        if (snap.frameLayouts[f.id] !== undefined) f.layout = snap.frameLayouts[f.id];
        for (const h of f.tabs) {
          if (STATE.windows[h]) STATE.windows[h].lastAppliedRect = null;
        }
      }
      if (snap.rootRatio !== null && ws.root.type === 'split') {
        ws.root.ratio = snap.rootRatio;
      }
      delete STATE.wsRuleAppliedSnapshots[key];
      count++;
      screenChanged = true;
    }
    const spKey = `${ss.screenId}:sp`;
    const spSnap = STATE.wsRuleAppliedSnapshots[spKey];
    if (spSnap && (!filterRules || filterRules.some((r) => r.target.toLowerCase() === 'sp'))) {
      ss.scratchpad.floating = spSnap.wasFloating;
      for (const f of getLeafFrames(ss.scratchpad.root)) {
        if (spSnap.frameLayouts[f.id] !== undefined) f.layout = spSnap.frameLayouts[f.id];
      }
      if (spSnap.rootRatio !== null && ss.scratchpad.root.type === 'split') {
        ss.scratchpad.root.ratio = spSnap.rootRatio;
      }
      delete STATE.wsRuleAppliedSnapshots[spKey];
      count++;
      screenChanged = true;
    }
    if (screenChanged) {
      applyLayout(scr, { forceResize: true, raiseAll: true, raiseActive: true, focusActive: false });
    }
  }
  return count;
}

function unapplyWorkspaceRulesFiltered(filterArg: string): RuleCommandResult {
  const parsed = parseWorkspaceUnruleArgs(filterArg);
  if (!parsed.ok) return { ok: false, message: parsed.error || 'Invalid workspace filter' };
  const idxs = resolveTargetWorkspaceRuleIndices(parsed.ruleIndices, parsed.target);
  if (idxs.length === 0) return { ok: false, message: 'No matching workspace rule to unapply' };
  const selected = idxs.map((i) => STATE.workspaceRules[i]);
  const count = unapplyAllWorkspaceRulesAcrossScreens(selected);
  return {
    ok: true,
    message:
      count > 0
        ? `Unapplied workspace rules from ${count} workspace${count === 1 ? '' : 's'}`
        : 'No workspaces had applied rules to revert',
  };
}

export function setRulesAutoApply(mode?: string): RuleCommandResult {
  const m = (mode || 'toggle').trim().toLowerCase();
  if (m === 'on' || m === 'true' || m === '1') {
    STATE.rulesAutoApply = true;
  } else if (m === 'off' || m === 'false' || m === '0') {
    STATE.rulesAutoApply = false;
  } else if (m === 'toggle' || m === '') {
    STATE.rulesAutoApply = !STATE.rulesAutoApply;
  } else {
    return { ok: false, message: `Invalid autoapply option "${mode}" (use on, off, or toggle)` };
  }
  saveUserPrefs();
  return {
    ok: true,
    message: `Rule auto-apply: ${STATE.rulesAutoApply ? 'ON (new windows match rules automatically)' : 'OFF (manual apply only)'}`,
  };
}

export interface ActiveKeysInactiveState {
  mode: 'none' | 'all' | 'specs';
  disabledSpecs: Set<string>;
  disabledActions: Set<string>;
  exemptActions: Set<string>;
  exemptSpecs: Set<string>;
}

/**
 * Evaluates `keys_inactive` and `keys_panel_enable` rules for the currently focused window.
 */
export function getActiveKeysInactiveForFocusedWindow(): ActiveKeysInactiveState {
  const empty: ActiveKeysInactiveState = {
    mode: 'none',
    disabledSpecs: new Set(),
    disabledActions: new Set(),
    exemptActions: new Set(),
    exemptSpecs: new Set(),
  };
  if (STATE.windowRules.length === 0) return empty;
  const rulesWithKi = STATE.windowRules.filter(
    (r) => r.actions.keysInactive !== undefined || r.actions.keysPanelEnable !== undefined
  );
  if (rulesWithKi.length === 0) return empty;

  let fw: Window | undefined;
  try {
    fw = Window.focused();
  } catch (e) {}
  if (!fw) return empty;

  let appName = '';
  let bundleId: string | null = null;
  let title = '';
  try {
    const app = fw.app();
    if (app) {
      appName = app.name() || '';
      bundleId = app.bundleIdentifier() || null;
    }
    title = safeWindowTitle(fw);
  } catch (e) {}

  const matched = rulesWithKi.filter((r) => doesRuleMatchInfo(r, { appName, bundleId, title }));
  if (matched.length === 0) return empty;

  let disableAll = false;
  const disabledSpecs = new Set<string>();
  const disabledActions = new Set<string>();
  const exemptActions = new Set<string>();
  const exemptSpecs = new Set<string>();

  for (const r of matched) {
    const ki = r.actions.keysInactive;
    if (ki === true) {
      disableAll = true;
    } else if (ki === false) {
      disableAll = false;
      disabledSpecs.clear();
      disabledActions.clear();
    } else if (Array.isArray(ki)) {
      for (const s of ki) {
        const low = s.toLowerCase();
        const grp = KEY_GROUP_ALIASES[low];
        if (grp && KEY_GROUP_ACTIONS[grp]) {
          for (const act of KEY_GROUP_ACTIONS[grp]) disabledActions.add(act);
        } else {
          const parsed = parseVimKeySpec(s);
          disabledSpecs.add(parsed ? parsed.spec : low);
        }
      }
    }

    const kpe = r.actions.keysPanelEnable;
    if (kpe === 'all' || kpe === true) {
      for (const p of ALL_INPUT_PANEL_ACTIONS) exemptActions.add(p);
    } else if (kpe === false) {
      exemptActions.clear();
      exemptSpecs.clear();
    } else if (Array.isArray(kpe)) {
      for (const item of kpe) {
        const low = item.toLowerCase();
        if (low === 'all') {
          for (const p of ALL_INPUT_PANEL_ACTIONS) exemptActions.add(p);
        } else if (INPUT_PANEL_ALIASES[low]) {
          exemptActions.add(INPUT_PANEL_ALIASES[low]);
        } else if (KEY_GROUP_ALIASES[low] && KEY_GROUP_ACTIONS[KEY_GROUP_ALIASES[low]]) {
          for (const act of KEY_GROUP_ACTIONS[KEY_GROUP_ALIASES[low]]) exemptActions.add(act);
        } else {
          const parsed = parseVimKeySpec(item);
          if (parsed) exemptSpecs.add(parsed.spec);
        }
      }
    }
  }

  if (disableAll) {
    return { mode: 'all', disabledSpecs, disabledActions, exemptActions, exemptSpecs };
  }
  if (disabledSpecs.size > 0 || disabledActions.size > 0) {
    return { mode: 'specs', disabledSpecs, disabledActions, exemptActions, exemptSpecs };
  }
  return empty;
}

/**
 * One-shot `exec_on_tag <ws|sp> <app_or_cmd>`:
 * Arms a temporary 8-second spawn-on-tag target for `<ws>` (or `sp`/`scratchpad`) and launches
 * the app or shell command. The next newly opened window is routed directly there.
 */
export function execOnTagCommand(rawArgs: string): RuleCommandResult {
  const trimmed = (rawArgs || '').trim();
  const spaceIdx = trimmed.search(/\s/);
  if (spaceIdx <= 0) {
    return { ok: false, message: 'Usage: exec_on_tag <ws|sp> <app_or_cmd> (e.g. exec_on_tag 2 Firefox | exec_on_tag sp Ghostty)' };
  }
  const wsToken = trimmed.slice(0, spaceIdx).trim();
  const cmdText = trimmed.slice(spaceIdx + 1).trim();
  if (!cmdText) {
    return { ok: false, message: 'Usage: exec_on_tag <ws|sp> <app_or_cmd>' };
  }

  const scr = currentScreen();
  const ss = getScreenState(scr);
  if (!scr || !ss) return { ok: false, message: 'No active screen' };

  const wsLow = wsToken.toLowerCase();
  const isSp = wsLow === 'sp' || wsLow === 'scratchpad';
  let targetName = 'Scratchpad';

  if (isSp) {
    STATE.pendingSpawnOnTag = {
      wsIndex: -1,
      isScratchpad: true,
      expiresAt: Date.now() + 8000,
    };
  } else {
    const targetWs = resolveWorkspaceByTag(ss.workspaces, wsToken);
    if (!targetWs) {
      return { ok: false, message: `Workspace "${wsToken}" not found (use 1..N, name, or sp)` };
    }
    targetName = targetWs.name;
    STATE.pendingSpawnOnTag = {
      wsIndex: targetWs.index,
      isScratchpad: false,
      expiresAt: Date.now() + 8000,
    };
  }

  const looksLikeShellCmd = /[\/|;&><$`~]|\s-/.test(cmdText) || /^open\s+/i.test(cmdText);
  try {
    if (looksLikeShellCmd) {
      runLoginShell(cmdText);
    } else {
      const appName = cmdText.replace(/^["']|["']$/g, '');
      openApp(appName);
    }
  } catch (e) {
    STATE.pendingSpawnOnTag = null;
    return { ok: false, message: `Failed to launch "${cmdText}"` };
  }

  return {
    ok: true,
    message: `Spawning "${cmdText}" → ${targetName}`,
  };
}

/**
 * Ensures any visible open window is registered before applying rules if needed.
 */
export function ensureFocusedWindowRegistered(): number | null {
  try {
    const fw = Window.focused();
    if (fw) return registerWindow(fw);
  } catch (e) {}
  return null;
}
