import { isLinux, isWindows } from './platform';
import { STATE } from './state';
import { saveUserPrefs } from './userPrefs';
import { auditManagedWindows } from './windows';
import type { TreeContext } from './types/wm';

/**
 * Permanent per-topic diagnostic logging. Topics are toggled at runtime via
 * the command panel (`debug on route`, `debug off all`, ...) and persist in
 * user prefs across reloads. Lines go to an in-memory ring (shown/copied by
 * the `debug` command) and, on macOS/Linux, are appended to a plain log file
 * by short-lived shell tasks — Phoenix never holds the file open, so any
 * other process can read or tail it at any time.
 */

export const DEBUG_TOPICS = ['route', 'focus', 'cycle', 'float', 'close', 'layout'] as const;
export type DebugTopic = (typeof DEBUG_TOPICS)[number];
export const DEBUG_LOG_PATH = '/tmp/phoenix-hlwm-debug.log';

const MEM_CAP = 400;
const FLUSH_DEBOUNCE_S = 0.4;
const MAX_CHUNK_CHARS = 60000;
const MAX_FILE_BYTES = 2000000;

const memLines: string[] = [];
let pendingChunk = '';
let flushScheduled = false;
let sessionHeaderQueued = false;
const tBoot = Date.now();

export function isValidDebugTopic(t: string): t is DebugTopic {
  return (DEBUG_TOPICS as readonly string[]).includes(t);
}

export function isDebugTopicOn(topic: string): boolean {
  try {
    return STATE.debugTopics.has(topic);
  } catch (e) {
    return false;
  }
}

function stamp(): string {
  let mode = 'H';
  try {
    mode = STATE.fakeNotionWM ? 'F' : 'H';
  } catch (e) {}
  return `+${((Date.now() - tBoot) / 1000).toFixed(2)}s[${mode}]`;
}

/** Guarded one-line window summary for log lines: `App:title#hash x,y wxh`. */
export function fmtWin(win: Window | null | undefined): string {
  if (!win) return '<null>';
  try {
    let app = '?';
    let title = '';
    let hash = 0;
    try {
      const a = win.app();
      if (a) app = a.name() || '?';
    } catch (e) {}
    try {
      title = (win.title() || '').trim().slice(0, 40);
    } catch (e) {}
    try {
      hash = Number(win.hash()) || 0;
    } catch (e) {}
    return `${app}:${title || '<untitled>'}#${hash} ${fmtRect(liveRect(win))}`;
  } catch (e) {
    return '<err>';
  }
}

function liveRect(win: Window): Rectangle | null {
  try {
    return win.frame() || null;
  } catch (e) {
    return null;
  }
}

export function fmtRect(r: Rectangle | null | undefined): string {
  if (!r) return '<no-rect>';
  try {
    return `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`;
  } catch (e) {
    return '<bad-rect>';
  }
}

/** Compact context label (`sp`, `wsN`) — frame IDs alone are ambiguous in logs. */
export function fmtCtx(ctx: TreeContext | null | undefined): string {
  if (!ctx) return 'ctx?';
  try {
    if (ctx.isScratchpad) return 'sp';
    const ws = ctx.workspace;
    return ws ? `ws${ws.index}` : 'ws?';
  } catch (e) {
    return 'ctx?';
  }
}

function writeLine(line: string): void {
  memLines.push(line);
  if (memLines.length > MEM_CAP) memLines.splice(0, memLines.length - MEM_CAP);
  if (isWindows()) return;
  pendingChunk += line + '\n';
  scheduleFlush();
}

/**
 * Appends a timestamped line to the trace when `topic` is enabled. The message
 * is a thunk so disabled topics cost one Set lookup and never touch AX.
 */
export function dlog(topic: string, msg: () => string): void {
  let on = false;
  try {
    on = STATE.debugTopics.has(topic);
  } catch (e) {
    return;
  }
  if (!on) return;
  try {
    writeLine(`${stamp()} [${topic}] ${msg()}`);
  } catch (e) {}
}

/** Un-gated line writer for explicit commands (`debug audit`). */
export function dlogForce(topic: string, msg: () => string): void {
  try {
    writeLine(`${stamp()} [${topic}] ${msg()}`);
  } catch (e) {}
}

function scheduleFlush(): void {
  if (flushScheduled) return;
  flushScheduled = true;
  try {
    Timer.after(FLUSH_DEBOUNCE_S, () => {
      flushScheduled = false;
      flushDebugLog();
    });
  } catch (e) {
    flushScheduled = false;
  }
}

function shellExe(): string {
  return isLinux() ? '/bin/sh' : '/bin/zsh';
}

export function flushDebugLog(): void {
  if (isWindows()) return;
  if (!pendingChunk) return;
  let chunk = pendingChunk;
  pendingChunk = '';
  if (chunk.length > MAX_CHUNK_CHARS) {
    pendingChunk = chunk.slice(MAX_CHUNK_CHARS) + pendingChunk;
    chunk = chunk.slice(0, MAX_CHUNK_CHARS);
    scheduleFlush();
  }
  if (!sessionHeaderQueued) {
    sessionHeaderQueued = true;
    const mode = STATE.fakeNotionWM ? 'fakeNotionWM' : 'herbstluftwm';
    chunk = `\n===== session ${mode} ${new Date().toString()} build=${__BUILD_TIME__} =====\n` + chunk;
  }
  const script = [
    'p="$1"; d="$2"',
    '[ -e "$p" ] || : > "$p"',
    `if [ "$(wc -c < "$p" 2>/dev/null || echo 0)" -gt ${MAX_FILE_BYTES} ]; then mv -f "$p" "$p.prev"; : > "$p"; fi`,
    `printf '%s' "$d" >> "$p"`,
  ].join('; ');
  try {
    Task.run(shellExe(), ['-c', script, '_', DEBUG_LOG_PATH, chunk], undefined);
  } catch (e) {}
}

export function clearDebugLog(): void {
  memLines.length = 0;
  pendingChunk = '';
  if (isWindows()) return;
  try {
    Task.run(shellExe(), ['-c', ': > "$1"', '_', DEBUG_LOG_PATH], undefined);
  } catch (e) {}
}

export function debugTopicsStatus(): string {
  const parts: string[] = [];
  try {
    for (const t of DEBUG_TOPICS) {
      parts.push(`${t}=${STATE.debugTopics.has(t) ? 'ON' : 'off'}`);
    }
  } catch (e) {}
  return parts.join(' ');
}

export function buildDebugReport(): string {
  const head = STATE.startupDebugLog || '(No startup debug log captured yet)';
  const fileNote = isWindows() ? '(file logging N/A on Windows)' : DEBUG_LOG_PATH;
  const lines = [
    head,
    '',
    `─── Debug topics: ${debugTopicsStatus()} │ log: ${fileNote} ───`,
    ...memLines,
  ];
  if (memLines.length === 0) {
    lines.push('(trace empty — enable topics with: debug on route focus cycle float close)');
  }
  return lines.join('\n');
}

export function applyDebugCommand(rawArgs: string): { ok: boolean; message: string } {
  const usage = 'Usage: debug on|off [topic ...] | status | clear | flush | audit (topics: route focus cycle float close layout all)';
  const parts = (rawArgs || '').split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { ok: false, message: usage };
  const verb = parts[0].toLowerCase();
  const rest = parts.slice(1).map((t) => t.toLowerCase());

  if (verb === 'status') {
    return { ok: true, message: `Debug ${debugTopicsStatus()} │ log ${isWindows() ? 'memory-only' : DEBUG_LOG_PATH}` };
  }
  if (verb === 'clear') {
    clearDebugLog();
    return { ok: true, message: 'Debug trace cleared (memory + log file)' };
  }
  if (verb === 'flush') {
    flushDebugLog();
    return { ok: true, message: `Debug log flushed to ${DEBUG_LOG_PATH}` };
  }
  if (verb === 'audit') {
    let res = { lines: [] as string[], osCount: 0, managedCount: 0, orphanCount: 0 };
    try {
      res = auditManagedWindows();
    } catch (e) {}
    dlogForce('audit', () => `=== AUDIT os=${res.osCount} managed=${res.managedCount} orphans=${res.orphanCount} ===`);
    for (const ln of res.lines) dlogForce('audit', () => ln);
    dlogForce('audit', () => '=== END AUDIT ===');
    flushDebugLog();
    return {
      ok: true,
      message: `Audit: ${res.osCount} os-windows, ${res.managedCount} managed, ${res.orphanCount} ORPHANS (see debug/log)`,
    };
  }
  if (verb === 'on' || verb === 'off') {
    const enable = verb === 'on';
    let topics = rest.length === 0 ? [...DEBUG_TOPICS] : rest;
    if (topics.includes('all')) topics = [...DEBUG_TOPICS];
    for (const t of topics) {
      if (!isValidDebugTopic(t)) return { ok: false, message: `Unknown topic "${t}". ${usage}` };
    }
    try {
      for (const t of topics) {
        if (enable) STATE.debugTopics.add(t);
        else STATE.debugTopics.delete(t);
      }
      saveUserPrefs();
    } catch (e) {}
    if (enable) {
      for (const t of topics) {
        dlog(t, () => `debug topic enabled (persisted; file ${isWindows() ? 'N/A' : DEBUG_LOG_PATH})`);
      }
    }
    return { ok: true, message: `Debug ${verb.toUpperCase()}: ${topics.join(', ')}` };
  }
  return { ok: false, message: usage };
}
