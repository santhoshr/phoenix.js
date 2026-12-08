import {
  CONFIG,
  DEFAULT_ALTMETA,
  DEFAULT_META,
  KEY_CONFIG,
  STORAGE_USER_PREFS_KEY,
  setMetaModifiers,
} from './config';
import { STATE } from './state';
import type { KeyOverrideEntry, WindowKeybind } from './types/wm';

interface StoredUserPrefs {
  version: number;
  meta?: ModifierKey[];
  altMeta?: ModifierKey[];
  windowKeybinds?: WindowKeybind[];
  keyOverrides?: KeyOverrideEntry[];
  hudVisible?: boolean;
  showFrameTabBars?: boolean;
  gap?: number;
  fakeNotionWM?: boolean;
  commandHistory?: string[];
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
      action: typeof ov.action === 'string' ? ov.action : undefined,
      actionArg: typeof ov.actionArg === 'string' ? ov.actionArg : undefined,
    }));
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
    showFrameTabBars: CONFIG.SHOW_FRAME_TAB_BARS,
    gap: CONFIG.GAP,
    fakeNotionWM: STATE.fakeNotionWM,
    commandHistory: STATE.commandHistory.slice(0, 40),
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
    STATE.keyOverrides = sanitizeKeyOverrides(stored.keyOverrides);
    if (typeof stored.hudVisible === 'boolean') {
      STATE.hudVisible = stored.hudVisible;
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
  } catch (e) {}
}

/**
 * Clears all generic auto-saved user preferences and resets them to built-in defaults.
 */
export function resetUserPrefs(): void {
  setMetaModifiers(DEFAULT_META, DEFAULT_ALTMETA);
  STATE.windowKeybinds = [];
  STATE.keyOverrides = [];
  STATE.commandHistory = [];
  STATE.hudVisible = true;
  STATE.fakeNotionWM = false;
  CONFIG.SHOW_FRAME_TAB_BARS = false;
  CONFIG.GAP = 4;

  if (typeof Storage !== 'undefined') {
    try {
      Storage.remove(STORAGE_USER_PREFS_KEY);
    } catch (e) {}
  }
}
