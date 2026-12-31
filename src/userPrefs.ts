import {
  CONFIG,
  DEFAULT_ALTMETA,
  DEFAULT_META,
  KEY_CONFIG,
  STORAGE_USER_PREFS_KEY,
  setMetaModifiers,
} from './config';
import { isLinux } from './platform';
import { STATE } from './state';
import { isValidDynamicThemeSource, isValidFnwmTheme, isValidHlwmTheme } from './themes';
import type {
  DynamicThemeSource,
  FloatPlacementMode,
  FnwmThemeName,
  HeaderType,
  HlwmThemeName,
  KeyOverrideEntry,
  MonitorPadding,
  TitleWhen,
  UrgentReason,
  WindowKeybind,
  WindowRule,
  WorkspaceRule,
} from './types/wm';

interface StoredUserPrefs {
  version: number;
  meta?: ModifierKey[];
  altMeta?: ModifierKey[];
  windowKeybinds?: WindowKeybind[];
  windowRules?: WindowRule[];
  workspaceRules?: WorkspaceRule[];
  rulesAutoApply?: boolean;
  keyOverrides?: KeyOverrideEntry[];
  hudVisible?: boolean;
  desktopBg?: boolean;
  bgWallpaper?: boolean;
  winosAppbar?: boolean;
  hlwmTheme?: HlwmThemeName;
  fnwmTheme?: FnwmThemeName;
  dynamicThemeSource?: DynamicThemeSource;
  headerType?: HeaderType;
  headerTypeExplicit?: boolean;
  titleWhen?: TitleWhen;
  floatPlacement?: FloatPlacementMode;
  demandAutoJump?: UrgentReason[];
  physicalPads?: Record<string, MonitorPadding>;
  showFrameTabBars?: boolean;
  gap?: number;
  fakeNotionWM?: boolean;
  commandHistory?: string[];
  shellHistory?: string[];
  debugTopics?: string[];
}

const VALID_MODS = new Set<ModifierKey>(['ctrl', 'control', 'alt', 'option', 'cmd', 'command', 'shift']);

function sanitizeModList(raw: unknown): ModifierKey[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const cleaned = raw.filter((m): m is ModifierKey => typeof m === 'string' && VALID_MODS.has(m as ModifierKey));
  return cleaned.length > 0 ? cleaned : null;
}

function sanitizeWindowKeybinds(raw: unknown): WindowKeybind[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (kb) =>
        kb &&
        typeof kb.spec === 'string' &&
        typeof kb.key === 'string' &&
        Array.isArray(kb.mods) &&
        typeof kb.appName === 'string'
    )
    .map((kb) => ({
      spec: kb.spec,
      key: kb.key,
      mods: [...kb.mods],
      appName: kb.appName,
      bundleId: typeof kb.bundleId === 'string' ? kb.bundleId : null,
      title: typeof kb.title === 'string' ? kb.title : '',
      winHash: null,
      matchClass: Boolean(kb.matchClass),
    }));
}

function sanitizeKeyOverrides(raw: unknown): KeyOverrideEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (ov) =>
        ov &&
        (ov.op === 'rebind' || ov.op === 'add' || ov.op === 'remove') &&
        typeof ov.fromSpec === 'string' &&
        (ov.op === 'remove' ||
          (typeof ov.toSpec === 'string' && typeof ov.toKey === 'string' && Array.isArray(ov.toMods)))
    )
    .map((ov) => ({
      op: ov.op,
      fromSpec: ov.fromSpec,
      toSpec: typeof ov.toSpec === 'string' ? ov.toSpec : undefined,
      toKey: typeof ov.toKey === 'string' ? ov.toKey : undefined,
      toMods: Array.isArray(ov.toMods) ? [...ov.toMods] : undefined,
      fromRaw: typeof ov.fromRaw === 'string' ? ov.fromRaw : undefined,
      toRaw: typeof ov.toRaw === 'string' ? ov.toRaw : undefined,
      action: typeof ov.action === 'string' ? ov.action.replace(/_/g, '-') : undefined,
      actionArg: typeof ov.actionArg === 'string' ? ov.actionArg : undefined,
    }));
}

function sanitizeWindowRules(raw: unknown): WindowRule[] {
  if (!Array.isArray(raw)) return [];
  const out: WindowRule[] = [];
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i];
    if (!r || typeof r !== 'object' || !r.match || typeof r.match !== 'object' || !r.actions || typeof r.actions !== 'object') {
      continue;
    }
    const match: WindowRule['match'] = {};
    if (typeof r.match.class === 'string' && r.match.class.trim()) match.class = r.match.class.trim();
    if (typeof r.match.bundleId === 'string' && r.match.bundleId.trim()) match.bundleId = r.match.bundleId.trim();
    if (typeof r.match.title === 'string' && r.match.title.trim()) match.title = r.match.title.trim();
    if (!match.class && !match.bundleId && !match.title) continue;

    const actions: WindowRule['actions'] = {};
    if (typeof r.actions.tag === 'string' && r.actions.tag.trim()) actions.tag = r.actions.tag.trim();
    if (typeof r.actions.floating === 'boolean') actions.floating = r.actions.floating;
    if (typeof r.actions.pseudotile === 'boolean') actions.pseudotile = r.actions.pseudotile;
    if (r.actions.floatplacement === 'center' || r.actions.floatplacement === 'none') {
      actions.floatplacement = r.actions.floatplacement;
    }
    if (typeof r.actions.size === 'string' && r.actions.size.trim()) actions.size = r.actions.size.trim();
    if (typeof r.actions.sizeF === 'string' && r.actions.sizeF.trim()) actions.sizeF = r.actions.sizeF.trim();
    if (typeof r.actions.sizeP === 'string' && r.actions.sizeP.trim()) actions.sizeP = r.actions.sizeP.trim();
    if (typeof r.actions.pos === 'string' && r.actions.pos.trim()) actions.pos = r.actions.pos.trim();
    if (typeof r.actions.posF === 'string' && r.actions.posF.trim()) actions.posF = r.actions.posF.trim();
    if (typeof r.actions.posP === 'string' && r.actions.posP.trim()) actions.posP = r.actions.posP.trim();
    if (typeof r.actions.pin === 'boolean') actions.pin = r.actions.pin;
    if (typeof r.actions.scratchpad === 'boolean') actions.scratchpad = r.actions.scratchpad;
    if (typeof r.actions.shade === 'boolean') actions.shade = r.actions.shade;
    if (typeof r.actions.focus === 'boolean') actions.focus = r.actions.focus;
    if (typeof r.actions.switchtag === 'boolean') actions.switchtag = r.actions.switchtag;
    if (typeof r.actions.manage === 'boolean') actions.manage = r.actions.manage;
    if (typeof r.actions.once === 'boolean') actions.once = r.actions.once;
    if (typeof r.actions.keysInactive === 'boolean') {
      actions.keysInactive = r.actions.keysInactive;
    } else if (Array.isArray(r.actions.keysInactive)) {
      const cleanedKeys = r.actions.keysInactive.filter(
        (k: unknown): k is string => typeof k === 'string' && k.trim().length > 0
      );
      if (cleanedKeys.length > 0) actions.keysInactive = cleanedKeys;
    }
    if (r.actions.keysPanelEnable === 'all' || typeof r.actions.keysPanelEnable === 'boolean') {
      actions.keysPanelEnable = r.actions.keysPanelEnable;
    } else if (Array.isArray(r.actions.keysPanelEnable)) {
      const cleanedPanels = r.actions.keysPanelEnable.filter(
        (k: unknown): k is string => typeof k === 'string' && k.trim().length > 0
      );
      if (cleanedPanels.length > 0) actions.keysPanelEnable = cleanedPanels;
    }

    if (Object.keys(actions).length === 0) continue;
    out.push({
      id: typeof r.id === 'string' && r.id ? r.id : `R_loaded_${i + 1}`,
      match,
      actions,
    });
  }
  return out;
}

function sanitizeWorkspaceRules(raw: unknown): WorkspaceRule[] {
  if (!Array.isArray(raw)) return [];
  const validLayouts = new Set(['max', 'vertical', 'horizontal', 'grid']);
  const validPresets = new Set(['full', 'half', 'third', 'middle', '3col']);
  const out: WorkspaceRule[] = [];
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i];
    if (!r || typeof r !== 'object' || typeof r.target !== 'string' || !r.target.trim() || !r.actions || typeof r.actions !== 'object') {
      continue;
    }
    const actions: WorkspaceRule['actions'] = {};
    if (typeof r.actions.layout === 'string' && validLayouts.has(r.actions.layout)) {
      actions.layout = r.actions.layout;
    }
    if (typeof r.actions.preset === 'string' && validPresets.has(r.actions.preset)) {
      actions.preset = r.actions.preset;
    }
    if (typeof r.actions.ratio === 'number' && !isNaN(r.actions.ratio)) {
      actions.ratio = Math.min(90, Math.max(10, Math.round(r.actions.ratio)));
    }
    if (typeof r.actions.floating === 'boolean') {
      actions.floating = r.actions.floating;
    }
    if (Object.keys(actions).length === 0) continue;
    out.push({
      id: typeof r.id === 'string' && r.id ? r.id : `WR_loaded_${i + 1}`,
      target: r.target.trim(),
      actions,
    });
  }
  return out;
}

/**
 * Saves generic, always-loaded user preferences (META/ALTMETA modifiers, built-in key
 * overrides, app/window goto shortcuts, HUD/tab-bar visibility, and gap) independently
 * of ALTMETA+F5 layout snapshots.
 */
export function saveUserPrefs(): void {
  if (typeof Storage === 'undefined') return;
  const payload: StoredUserPrefs = {
    version: 1,
    meta: [...KEY_CONFIG.META],
    altMeta: [...KEY_CONFIG.ALTMETA],
    windowKeybinds: STATE.windowKeybinds.map((kb) => ({
      spec: kb.spec,
      key: kb.key,
      mods: [...kb.mods],
      appName: kb.appName,
      bundleId: kb.bundleId,
      title: kb.title,
      winHash: null,
      matchClass: Boolean(kb.matchClass),
    })),
    windowRules: STATE.windowRules.map((r) => ({
      id: r.id,
      match: { ...r.match },
      actions: { ...r.actions },
    })),
    workspaceRules: STATE.workspaceRules.map((r) => ({
      id: r.id,
      target: r.target,
      actions: { ...r.actions },
    })),
    rulesAutoApply: STATE.rulesAutoApply,
    keyOverrides: STATE.keyOverrides.map((ov) => ({
      op: ov.op,
      fromSpec: ov.fromSpec,
      toSpec: ov.toSpec,
      toKey: ov.toKey,
      toMods: ov.toMods ? [...ov.toMods] : undefined,
      fromRaw: ov.fromRaw,
      toRaw: ov.toRaw,
      action: ov.action,
      actionArg: ov.actionArg,
    })),
    hudVisible: STATE.hudVisible,
    desktopBg: STATE.desktopBg,
    bgWallpaper: STATE.bgWallpaper,
    winosAppbar: STATE.winosAppbar,
    hlwmTheme: STATE.hlwmTheme,
    fnwmTheme: STATE.fnwmTheme,
    dynamicThemeSource: STATE.dynamicThemeSource,
    headerType: STATE.headerType,
    headerTypeExplicit: STATE.headerTypeExplicit,
    titleWhen: STATE.titleWhen,
    floatPlacement: STATE.floatPlacement,
    demandAutoJump: Array.from(STATE.demandAutoJump),
    physicalPads: { ...STATE.savedPhysicalPads },
    showFrameTabBars: CONFIG.SHOW_FRAME_TAB_BARS,
    gap: CONFIG.GAP,
    fakeNotionWM: STATE.fakeNotionWM,
    commandHistory: STATE.commandHistory.slice(0, 40),
    shellHistory: STATE.shellHistory.slice(0, 80),
    debugTopics: Array.from(STATE.debugTopics),
  };
  try {
    Storage.set(STORAGE_USER_PREFS_KEY, payload);
  } catch (e) {}
}

/**
 * Loads generic user preferences automatically on Phoenix startup.
 */
export function loadUserPrefs(): void {
  if (typeof Storage === 'undefined') return;
  try {
    const stored = Storage.get<StoredUserPrefs>(STORAGE_USER_PREFS_KEY);
    if (!stored || typeof stored !== 'object') return;

    const savedMeta = sanitizeModList(stored.meta);
    const savedAltMeta = sanitizeModList(stored.altMeta);
    if (savedMeta) {
      setMetaModifiers(savedMeta, savedAltMeta || undefined);
    }

    STATE.windowKeybinds = sanitizeWindowKeybinds(stored.windowKeybinds);
    STATE.windowRules = sanitizeWindowRules(stored.windowRules);
    STATE.workspaceRules = sanitizeWorkspaceRules(stored.workspaceRules);
    if (typeof stored.rulesAutoApply === 'boolean') {
      STATE.rulesAutoApply = stored.rulesAutoApply;
    }
    STATE.keyOverrides = sanitizeKeyOverrides(stored.keyOverrides);
    if (typeof stored.hudVisible === 'boolean') {
      STATE.hudVisible = stored.hudVisible;
    }
    if (typeof stored.desktopBg === 'boolean') {
      STATE.desktopBg = stored.desktopBg;
    }
    if (typeof stored.bgWallpaper === 'boolean') {
      STATE.bgWallpaper = stored.bgWallpaper;
    }
    if (typeof stored.winosAppbar === 'boolean') {
      STATE.winosAppbar = stored.winosAppbar;
    }
    if (isValidHlwmTheme(stored.hlwmTheme)) {
      STATE.hlwmTheme = stored.hlwmTheme;
    }
    if (isValidFnwmTheme(stored.fnwmTheme)) {
      STATE.fnwmTheme = stored.fnwmTheme;
    }
    if (isValidDynamicThemeSource(stored.dynamicThemeSource)) {
      STATE.dynamicThemeSource = stored.dynamicThemeSource;
    }
    if (typeof stored.headerTypeExplicit === 'boolean') {
      STATE.headerTypeExplicit = stored.headerTypeExplicit;
    }
    if (
      stored.headerType === 'top_bar_active' ||
      stored.headerType === 'top_bar_active_msplit' ||
      stored.headerType === 'top_bar_floating_above' ||
      stored.headerType === 'top_bar_floating_above_msplit' ||
      stored.headerType === 'top_bar_floating_below' ||
      stored.headerType === 'top_bar_floating_below_msplit' ||
      stored.headerType === 'top_bar_overwrite' ||
      stored.headerType === 'top_bar_overwrite_msplit' ||
      stored.headerType === 'ws_bar' ||
      stored.headerType === 'hud_bar'
    ) {
      STATE.headerType = stored.headerType;
    } else if ((stored.headerType as unknown as string) === 'msplit') {
      STATE.headerType = 'top_bar_overwrite_msplit';
    } else if ((stored.headerType as unknown as string) === 'top_bar') {
      STATE.headerType = 'top_bar_active';
    } else if ((stored.headerType as unknown as string) === 'top_bar_floating') {
      STATE.headerType = 'top_bar_floating_above';
    } else if (!STATE.headerTypeExplicit) {
      STATE.headerType = STATE.desktopBg ? 'top_bar_active' : 'hud_bar';
    }
    if (
      stored.titleWhen === 'always' ||
      stored.titleWhen === 'multiple_tabs' ||
      stored.titleWhen === 'one_tab' ||
      stored.titleWhen === 'never'
    ) {
      STATE.titleWhen = stored.titleWhen;
    }
    if (stored.floatPlacement === 'client' || stored.floatPlacement === 'cascade') {
      STATE.floatPlacement = stored.floatPlacement;
    }
    if (Array.isArray(stored.demandAutoJump)) {
      const nextFlags = new Set<UrgentReason>();
      for (const f of stored.demandAutoJump) {
        if (f === 'activate' || f === 'spawn' || f === 'title') {
          nextFlags.add(f);
        }
      }
      STATE.demandAutoJump = nextFlags;
    }
    if (stored.physicalPads && typeof stored.physicalPads === 'object') {
      const pads: Record<string, MonitorPadding> = {};
      for (const [sid, p] of Object.entries(stored.physicalPads)) {
        if (!sid || !p || typeof p !== 'object') continue;
        const barTop = Math.max(0, Math.min(200, Math.round(Number(p.barTop) || 0)));
        const barBottom = Math.max(0, Math.min(200, Math.round(Number(p.barBottom) || 0)));
        const headerTop = Math.max(0, Math.min(200, Math.round(Number(p.headerTop) || 0)));
        const headerBottom = Math.max(0, Math.min(200, Math.round(Number(p.headerBottom) || 0)));
        pads[sid] = {
          top: Math.max(0, Math.min(800, Math.round(Number(p.top) || 0))),
          right: Math.max(0, Math.min(800, Math.round(Number(p.right) || 0))),
          bottom: Math.max(0, Math.min(800, Math.round(Number(p.bottom) || 0))),
          left: Math.max(0, Math.min(800, Math.round(Number(p.left) || 0))),
          ...(barTop > 0 ? { barTop } : {}),
          ...(barBottom > 0 ? { barBottom } : {}),
          ...(headerTop > 0 ? { headerTop } : {}),
          ...(headerBottom > 0 ? { headerBottom } : {}),
        };
      }
      STATE.savedPhysicalPads = pads;
    }
    if (typeof stored.showFrameTabBars === 'boolean') {
      CONFIG.SHOW_FRAME_TAB_BARS = stored.showFrameTabBars;
    }
    if (typeof stored.gap === 'number' && !isNaN(stored.gap)) {
      CONFIG.GAP = Math.min(40, Math.max(0, Math.round(stored.gap)));
    }
    if (typeof stored.fakeNotionWM === 'boolean') {
      STATE.fakeNotionWM = stored.fakeNotionWM;
    }
    if (Array.isArray(stored.commandHistory)) {
      STATE.commandHistory = stored.commandHistory
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .slice(0, 40);
    }
    if (Array.isArray(stored.shellHistory)) {
      STATE.shellHistory = stored.shellHistory
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .slice(0, 80);
    }
    if (Array.isArray(stored.debugTopics)) {
      // Mirror of DEBUG_TOPICS in src/debug.ts (kept local to avoid an import cycle).
      const valid = new Set(['route', 'focus', 'cycle', 'float', 'close', 'layout']);
      STATE.debugTopics = new Set(stored.debugTopics.filter((t): t is string => typeof t === 'string' && valid.has(t)));
    }
  } catch (e) {}
}

/**
 * Clears all generic auto-saved user preferences and resets them to built-in defaults.
 */
export function resetUserPrefs(): void {
  setMetaModifiers(DEFAULT_META, DEFAULT_ALTMETA);
  STATE.windowKeybinds = [];
  STATE.windowRules = [];
  STATE.workspaceRules = [];
  STATE.rulesAutoApply = true;
  STATE.ruleAppliedSnapshots = {};
  STATE.wsRuleAppliedSnapshots = {};
  STATE.keyOverrides = [];
  STATE.commandHistory = [];
  STATE.shellHistory = [];
  STATE.hudVisible = true;
  STATE.desktopBg = isLinux();
  STATE.bgWallpaper = false;
  STATE.winosAppbar = true;
  STATE.hlwmTheme = 'default';
  STATE.fnwmTheme = 'newviolet';
  STATE.dynamicThemeSource = 'auto';
  STATE.headerTypeExplicit = false;
  STATE.headerType = STATE.desktopBg ? 'top_bar_active' : 'hud_bar';
  STATE.titleWhen = 'always';
  STATE.demandAutoJump = new Set(['activate']);
  STATE.debugTopics = new Set();
  STATE.savedPhysicalPads = {};
  STATE.fakeNotionWM = false;
  CONFIG.SHOW_FRAME_TAB_BARS = false;
  CONFIG.GAP = 4;

  if (typeof Storage !== 'undefined') {
    try {
      Storage.remove(STORAGE_USER_PREFS_KEY);
    } catch (e) {}
  }
}
