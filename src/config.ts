import { defaultHudFont, defaultTerminalApps, isLinux, isWindows } from './platform';
import type { HideStrategy, HudCorner } from './types/wm';

// ============================================================================
// SINGLE-PLACE META / ALTMETA MODIFIER CONFIGURATION
// ============================================================================
// Edit META (Mod4) and ALTMETA (Shift+Mod4) right here in one place.
//
// Supported Phoenix modifiers (PHKeyTranslator.m):
//   'ctrl' (or 'control'), 'alt' (or 'option'), 'cmd' (or 'command'), 'shift'
//
// Common presets:
//   Ctrl+Alt           : META: ['ctrl', 'alt'],        ALTMETA: ['ctrl', 'alt', 'shift']
//   CapsLock as Hyper  : META: ['ctrl', 'alt', 'cmd'], ALTMETA: ['ctrl', 'alt', 'cmd', 'shift']
//   Alt only           : META: ['alt'],                ALTMETA: ['alt', 'shift']
export const DEFAULT_META: ModifierKey[] = ['alt'];
export const DEFAULT_ALTMETA: ModifierKey[] = ['alt', 'shift'];

export const KEY_CONFIG: { META: ModifierKey[]; ALTMETA: ModifierKey[] } = {
  META: [...DEFAULT_META],
  ALTMETA: [...DEFAULT_ALTMETA],
};

export function formatModName(mods: ModifierKey[]): string {
  const cmdLabel = isWindows() ? 'Win' : isLinux() ? 'Super' : 'Cmd';
  const map: Record<string, string> = {
    ctrl: 'Ctrl',
    control: 'Ctrl',
    alt: 'Alt',
    option: 'Alt',
    cmd: cmdLabel,
    command: cmdLabel,
    shift: 'Shift',
  };
  return (mods || []).map((m) => map[String(m).toLowerCase()] || m).join('+');
}

export function formatModSymbols(mods: ModifierKey[]): string {
  const map: Record<string, string> = {
    ctrl: '⌃',
    control: '⌃',
    alt: '⌥',
    option: '⌥',
    cmd: '⌘',
    command: '⌘',
    shift: '⇧',
  };
  return (mods || []).map((m) => map[String(m).toLowerCase()] || m).join('');
}

export let META_LABEL = formatModName(KEY_CONFIG.META);
export let ALTMETA_LABEL = formatModName(KEY_CONFIG.ALTMETA);
export let META_SYM = formatModSymbols(KEY_CONFIG.META);
export let ALTMETA_SYM = formatModSymbols(KEY_CONFIG.ALTMETA);

export function setMetaModifiers(metaMods: ModifierKey[], altMetaMods?: ModifierKey[]): void {
  const nextMeta: ModifierKey[] = [...metaMods];
  const nextAltMeta: ModifierKey[] = altMetaMods
    ? [...altMetaMods]
    : nextMeta.includes('shift')
    ? [...nextMeta]
    : [...nextMeta, 'shift'];

  KEY_CONFIG.META = nextMeta;
  KEY_CONFIG.ALTMETA = nextAltMeta;
  CONFIG.META = nextMeta;
  CONFIG.ALTMETA = nextAltMeta;
  CONFIG.MOD = nextMeta;
  CONFIG.ALTMOD = nextAltMeta;

  META_LABEL = formatModName(nextMeta);
  ALTMETA_LABEL = formatModName(nextAltMeta);
  META_SYM = formatModSymbols(nextMeta);
  ALTMETA_SYM = formatModSymbols(nextAltMeta);
}

export const CONFIG = {
  META: KEY_CONFIG.META,
  ALTMETA: KEY_CONFIG.ALTMETA,
  MOD: KEY_CONFIG.META,
  ALTMOD: KEY_CONFIG.ALTMETA,
  NUM_WORKSPACES: 10,
  GAP: 4, // Pixel gap between splits and screen edges
  RESIZE_STEP: 0.05, // 5% split ratio increment
  TERMINAL_APPS: defaultTerminalApps(),
  // 'park' moves hidden workspace/scratchpad windows off-screen
  // (instant, no minimize animation). 'minimize' uses OS minimize().
  HIDE_STRATEGY: 'park' as HideStrategy,
  HUD_FONT: defaultHudFont(),
  HUD_WEIGHT: 11,
  HUD_CORNER: 'top-right' as HudCorner,
  SHOW_FRAME_TAB_BARS: false, // Optional per-split top tab bar overlays (Alt+B)
  // Fixed-size tab formatting & vim-style horizontal scrolling in HUD
  TAB_NAME_WIDTH: 11, // Fixed inner character width for each tab label (total cell width = 13 with [ ])
  HUD_VISIBLE_TABS: 2, // Number of fixed-size tabs shown at once per frame row between < and >
  BAR_VISIBLE_TABS: 3, // Number of fixed-size tabs shown at once in per-frame top tab bar
  SHADE_HEIGHT: 36, // Collapsed height when a window is shaded (Alt+Z)
};

export const OFFSCREEN_ORIGIN: Point = { x: -30000, y: -30000 };
export const STORAGE_LAYOUT_KEY = 'hlwm_saved_layout_v1';
export const STORAGE_WINDOWS_KEY = 'hlwm_saved_windows_v1';
export const STORAGE_FAKENOTION_LAYOUT_KEY = 'fakenotion_saved_layout_v1';
export const STORAGE_FAKENOTION_WINDOWS_KEY = 'fakenotion_saved_windows_v1';
export const STORAGE_USER_PREFS_KEY = 'hlwm_user_prefs_v1';
export const STORAGE_RESTORE_LEDGER_KEY = 'hlwm_window_restore_ledger_v1';

export function getActiveLayoutStorageKey(isFakeNotion: boolean): string {
  return isFakeNotion ? STORAGE_FAKENOTION_LAYOUT_KEY : STORAGE_LAYOUT_KEY;
}

export function getActiveWindowsStorageKey(isFakeNotion: boolean): string {
  return isFakeNotion ? STORAGE_FAKENOTION_WINDOWS_KEY : STORAGE_WINDOWS_KEY;
}
