import { applyLayout } from './layout';
import {
  STATE,
  currentScreen,
  getActiveTreeContext,
  getActiveWorkspace,
  getScreenState,
  setEventGuard,
} from './state';
import { findFrameById, getLeafFrames, normalizeFrameTabsAndScroll } from './tree';
import { saveUserPrefs } from './userPrefs';
import {
  attachWindowToFrame,
  detachWindowEverywhere,
  findWindowLocation,
  registerWindow,
  safeWindowTitle,
} from './windows';
import { switchToWorkspace } from './workspaces';
import type {
  FrameNode,
  WindowRule,
  WindowRuleActions,
  WindowRuleMatch,
  WindowRuleSnapshot,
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
  'floatplacement',
  'pin',
  'scratchpad',
  'shade',
  'focus',
  'switchtag',
  'manage',
  'once',
];

const ACTION_KEY_ALIASES: Record<string, RuleActionKey> = {
  tag: 'tag',
  ws: 'tag',
  workspace: 'tag',
  floating: 'floating',
  float: 'floating',
  pseudotile: 'pseudotile',
  pseudo: 'pseudotile',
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
    };
  }

  let hash: number | null = null;
  let appName = '';
  let bundleId: string | null = null;
  let title = '';
  let pid: number | null = null;
  let frameLabel = 'unknown';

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
      frameLabel = `${Math.round(f.x)},${Math.round(f.y)} ${Math.round(f.width)}x${Math.round(f.height)}`;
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
  if (actions.floatplacement !== undefined) parts.push(`floatplacement=${actions.floatplacement}`);
  if (actions.pin !== undefined) parts.push(`pin=${actions.pin ? 'on' : 'off'}`);
  if (actions.scratchpad !== undefined) parts.push(`scratchpad=${actions.scratchpad ? 'on' : 'off'}`);
  if (actions.shade !== undefined) parts.push(`shade=${actions.shade ? 'on' : 'off'}`);
  if (actions.focus !== undefined) parts.push(`focus=${actions.focus ? 'on' : 'off'}`);
  if (actions.switchtag !== undefined) parts.push(`switchtag=${actions.switchtag ? 'on' : 'off'}`);
  if (actions.manage !== undefined) parts.push(`manage=${actions.manage ? 'on' : 'off'}`);
  if (actions.once !== undefined) parts.push(`once=${actions.once ? 'on' : 'off'}`);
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

function matchFieldValue(actual: string | null | undefined, pattern: string): boolean {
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
  return a.toLowerCase().includes(p.toLowerCase());
}

export function doesRuleMatchInfo(rule: WindowRule, info: { appName: string; bundleId: string | null; title: string }): boolean {
  const m = rule.match;
  if (!hasAnyMatchField(m)) return false;
  if (m.class && !matchFieldValue(info.appName, m.class)) return false;
  if (m.bundleId && !matchFieldValue(info.bundleId || '', m.bundleId)) return false;
  if (m.title && !matchFieldValue(info.title, m.title)) return false;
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
        actions.tag = vRaw;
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

    // Bare attribute shorthands (e.g. "floating", "pseudotile", "pin", "scratchpad", "center", "shade", "once")
    const low = tok.toLowerCase();
    if (low === 'center') {
      actions.floatplacement = 'center';
      continue;
    }
    const bareActKey = ACTION_KEY_ALIASES[low];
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
        const classOk = !match.class || (r.match.class && matchFieldValue(r.match.class, match.class));
        const bundleOk =
          !match.bundleId || (r.match.bundleId && matchFieldValue(r.match.bundleId, match.bundleId));
        const titleOk = !match.title || (r.match.title && matchFieldValue(r.match.title, match.title));
        if (classOk && bundleOk && titleOk) {
          out.add(idx);
        }
      });
    }
  }
  return Array.from(out).sort((a, b) => a - b);
}

export function executeUnruleCommand(rawArgs: string, curInfo?: CurrentWindowInfo): RuleCommandResult {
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

  if (attrsRemoved === 0) {
    return {
      ok: false,
      message: `Matched rule(s) did not have attribute(s): ${parsed.attrKeys.join(', ')}`,
    };
  }

  saveUserPrefs();
  return {
    ok: true,
    message:
      rulesRemoved > 0
        ? `Removed ${parsed.attrKeys.join(', ')} (deleted ${rulesRemoved} empty rule${rulesRemoved === 1 ? '' : 's'})`
        : `Removed ${parsed.attrKeys.join(', ')} from ${targetIdxs.length} rule${targetIdxs.length === 1 ? '' : 's'}`,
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

function centerFloatingWindowOnScreen(win: Window, hash: number, scr: Screen): void {
  try {
    const vf = scr.visibleFrame();
    const cur = win.frame();
    const w = cur && cur.width >= 100 ? Math.min(cur.width, Math.round(vf.width * 0.92)) : Math.round(vf.width * 0.6);
    const h = cur && cur.height >= 80 ? Math.min(cur.height, Math.round(vf.height * 0.9)) : Math.round(vf.height * 0.6);
    const rect: Rectangle = {
      x: Math.round(vf.x + (vf.width - w) / 2),
      y: Math.round(vf.y + (vf.height - h) / 2),
      width: w,
      height: h,
    };
    win.setFrame(rect);
    const meta = STATE.windows[hash];
    if (meta) {
      meta.floatRect = { ...rect };
      meta.lastAppliedRect = { ...rect };
    }
  } catch (e) {}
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
    if (spFrame) {
      attachWindowToFrame(win, spFrame);
      ss.scratchpad.activeFrameId = spFrame.id;
      if (actions.focus === true) {
        ss.scratchpad.visible = true;
        ss.scratchpad.focused = true;
      }
    }
  } else if (wantFloating) {
    detachWindowEverywhere(hash);
    STATE.floating.add(hash);
    if (meta) {
      const wsIdx = targetWs ? targetWs.index : ss.activeWsIndex;
      meta.lastPlacement = {
        screenId: ss.screenId,
        isScratchpad: false,
        wsIndex: wsIdx,
        frameId: meta.lastPlacement?.frameId || '',
      };
      if (!meta.floatRect) {
        try {
          const live = win.frame();
          if (live && live.width >= 100 && live.height >= 60) {
            meta.floatRect = { ...live };
          }
        } catch (e) {}
      }
    }
    if (actions.floatplacement === 'center') {
      centerFloatingWindowOnScreen(win, hash, scr);
    }
  } else if (targetWs) {
    detachWindowEverywhere(hash);
    STATE.floating.delete(hash);
    const targetFrame =
      findFrameById(targetWs.root, targetWs.activeFrameId) || getLeafFrames(targetWs.root)[0];
    if (targetFrame) {
      attachWindowToFrame(win, targetFrame);
      targetWs.activeFrameId = targetFrame.id;
    }
  } else if (wantTiled || (isNewWindow && !findWindowLocation(hash))) {
    const loc = findWindowLocation(hash);
    if (!loc || loc.type === 'floating') {
      detachWindowEverywhere(hash);
      STATE.floating.delete(hash);
      const ctx = getActiveTreeContext(scr);
      const targetFrame: FrameNode | null =
        findFrameById(ctx.root, ctx.activeFrameId) || getLeafFrames(ctx.root)[0] || null;
      if (targetFrame) {
        attachWindowToFrame(win, targetFrame);
        ctx.activeFrameId = targetFrame.id;
      }
    }
  }

  if (actions.pseudotile === true) {
    STATE.pseudotiled.add(hash);
  } else if (actions.pseudotile === false) {
    STATE.pseudotiled.delete(hash);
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
  if (STATE.windowRules.length === 0) {
    return { ok: false, message: 'No window rules defined' };
  }

  const sel = selectRulesByFilter(filterArg, curInfo);
  if (!sel.ok) return { ok: false, message: sel.error || 'Invalid filter' };
  if (sel.rules.length === 0) return { ok: false, message: 'No matching rules to apply' };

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
      appliedCount > 0
        ? `Applied rules to ${appliedCount} open window${appliedCount === 1 ? '' : 's'}`
        : 'No open windows matched the selected rule(s)',
  };
}

export function unapplyRulesFromOpenWindows(
  filterArg?: string,
  curInfo?: CurrentWindowInfo
): RuleCommandResult {
  const trimmed = (filterArg || '').trim();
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
      revertedCount > 0
        ? `Unapplied rules from ${revertedCount} window${revertedCount === 1 ? '' : 's'}`
        : 'No open windows had applied rules to revert',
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
