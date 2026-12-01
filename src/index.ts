/*
 * NotionWM-style Tiling, Tabbed, & Scratchpad Window Manager for Phoenix (macOS)
 * https://kasper.github.io/phoenix/
 */

import { META_LABEL } from './config';
import { registerEvents, syncExistingWindows } from './events';
import { notifyToast } from './hud';
import { registerAllKeybindings } from './keybindings';

Phoenix.set({
  daemon: false,
  openAtLogin: false,
});

registerEvents();
registerAllKeybindings();

// Defer initial window sync by 1 tick so Phoenix finishes launching its menubar icon
// and runloop immediately without blocking on Accessibility IPC during script load.
Timer.after(0.05, () => {
  syncExistingWindows();
  notifyToast(`NotionWM loaded (META = ${META_LABEL}, ${META_LABEL}+U: HUD, ${META_LABEL}+/: Help)`, 2.0);
});
