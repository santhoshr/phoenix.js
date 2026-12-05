/*
 * NotionWM-style Tiling, Tabbed, & Scratchpad Window Manager for Phoenix (macOS)
 * https://kasper.github.io/phoenix/
 */

import { ALTMETA_LABEL, META_LABEL } from './config';
import { registerEvents, syncExistingWindows } from './events';
import { notifyToast } from './hud';
import { registerAllKeybindings } from './keybindings';
import { loadSavedWMMode } from './persistence';
import { STATE } from './state';

Phoenix.set({
  daemon: false,
  openAtLogin: false,
});

// Restore last active WM mode (or lock to build-time --mode=hlwm|notionwm target)
STATE.wmMode = __BUILD_WM_MODE__ === 'both' ? loadSavedWMMode() : __BUILD_WM_MODE__;

registerEvents();
registerAllKeybindings();

// Defer initial window sync by 1 tick so Phoenix finishes launching its menubar icon
// and runloop immediately without blocking on Accessibility IPC during script load.
Timer.after(0.05, () => {
  syncExistingWindows();
  const wmName = STATE.wmMode === 'herbstluftwm' ? 'herbstluftwm' : 'NotionWM';
  notifyToast(`${wmName} loaded (META = ${META_LABEL}, ${ALTMETA_LABEL}+U: HUD, ${META_LABEL}+/: Help)`, 2.0);
});
