/*
 * NotionWM-style Tiling, Tabbed, & Scratchpad Window Manager for Phoenix (macOS)
 * https://kasper.github.io/phoenix/
 */

import { ALTMETA_LABEL, META_LABEL } from './config';
import { refreshDynamicTheme, syncDynamicThemePoller } from './dynamicTheme';
import { registerEvents, syncExistingWindows } from './events';
import { notifyToast, renderPersistentHUD } from './hud';
import { registerHudClickHandler } from './hudClick';
import { registerAllKeybindings } from './keybindings';
import { STATE } from './state';
import { loadUserPrefs } from './userPrefs';

const tStart = Date.now();

Phoenix.set({
  daemon: false,
  openAtLogin: false,
});

const tEv0 = Date.now();
registerEvents();
registerHudClickHandler();
const tEvMs = Date.now() - tEv0;

const tKey0 = Date.now();
loadUserPrefs();
registerAllKeybindings();
const tKeyMs = Date.now() - tKey0;
const tScriptMs = Date.now() - tStart;

const wmName = STATE.fakeNotionWM ? 'herbstluftwm (fakeNotion)' : 'herbstluftwm';

// Show "loading..." while Phoenix finishes initializing its runloop & observers.
// Once the runloop is responsive again, the 1.5s timer fires, shows "loaded" briefly, and hides.
const tTimerScheduled = Date.now();
Timer.after(0.05, () => {
  const tFirstTimerDelayMs = Date.now() - tTimerScheduled;
  notifyToast(`${wmName} loading...`, 300);
  const tSync0 = Date.now();
  const syncReport = syncExistingWindows();
  syncDynamicThemePoller(renderPersistentHUD);
  refreshDynamicTheme({ reason: 'init', onUpdate: renderPersistentHUD });
  const tSyncMs = Date.now() - tSync0;
  const tPostSyncScheduled = Date.now();

  STATE.startupDebugLog = [
    `[Phoenix Startup Debug] mode=${STATE.fakeNotionWM ? 'fakeNotionWM' : 'herbstluftwm'} keys=${STATE.managedKeys.length}+${STATE.masterKeys.length} build=${__BUILD_TIME__}`,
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
