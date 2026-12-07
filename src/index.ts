/*
 * NotionWM-style Tiling, Tabbed, & Scratchpad Window Manager for Phoenix (macOS)
 * https://kasper.github.io/phoenix/
 */

import { ALTMETA_LABEL, META_LABEL } from './config';
import { registerEvents, syncExistingWindows } from './events';
import { notifyToast } from './hud';
import { registerAllKeybindings } from './keybindings';
import { loadSavedWMMode } from './persistence';
import { loadSavedWindowKeybinds } from './prompts';
import { STATE } from './state';

const tStart = Date.now();

Phoenix.set({
  daemon: false,
  openAtLogin: false,
});

// Restore last active WM mode (or lock to build-time --mode=hlwm|notionwm target)
STATE.wmMode = __BUILD_WM_MODE__ === 'both' ? loadSavedWMMode() : __BUILD_WM_MODE__;

const tEv0 = Date.now();
registerEvents();
const tEvMs = Date.now() - tEv0;

const tKey0 = Date.now();
registerAllKeybindings();
loadSavedWindowKeybinds();
const tKeyMs = Date.now() - tKey0;
const tScriptMs = Date.now() - tStart;

const wmName = STATE.wmMode === 'herbstluftwm' ? 'herbstluftwm' : 'NotionWM';

// Show "loading..." while Phoenix finishes initializing its runloop & observers.
// Once the runloop is responsive again, the 1.5s timer fires, shows "loaded" briefly, and hides.
const tTimerScheduled = Date.now();
Timer.after(0.05, () => {
  const tFirstTimerDelayMs = Date.now() - tTimerScheduled;
  notifyToast(`${wmName} loading...`, 300);
  const tSync0 = Date.now();
  const syncReport = syncExistingWindows();
  const tSyncMs = Date.now() - tSync0;
  const tPostSyncScheduled = Date.now();

  STATE.startupDebugLog = [
    `[Phoenix Startup Debug] mode=${STATE.wmMode} keys=${STATE.managedKeys.length}+${STATE.masterKeys.length}`,
    `scriptLoad=${tScriptMs}ms (registerEvents=${tEvMs}ms, registerKeys=${tKeyMs}ms)`,
    `firstTimerDelay=${tFirstTimerDelayMs}ms (expected ~50ms) | syncExistingWindows=${tSyncMs}ms`,
    syncReport,
  ].join('\n');

  Timer.after(1.5, () => {
    const tReadyDelayMs = Date.now() - tPostSyncScheduled;
    STATE.startupDebugLog += `\npostSyncTimerDelay=${tReadyDelayMs}ms (expected ~1500ms) | totalToReady=${Date.now() - tStart}ms`;
    notifyToast(`${wmName} loaded (META = ${META_LABEL}, ${ALTMETA_LABEL}+U: HUD, ${META_LABEL}+/: Help)`, 1.5);
  });
});
