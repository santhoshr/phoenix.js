#!/usr/bin/env node
/**
 * hlwm-bg — Pixel-faithful herbstluftwm theme renderer for terminals and
 * Kitty's `kitten panel --edge=background` (Linux Wayland & macOS).
 *
 * Matches ~/.config/herbstluftwm/autostart:
 *   - Root background:        #5A8E3A (monitor padding is pure boxless #5A8E3A)
 *   - Hollow frame borders:   frame_bg_transparent = on (focus changes border only,
 *                             never fills the interior with a different color)
 *   - Active frame border:    #345F0C (inner) / #222222 (outer)
 *   - Normal frame border:    #565656 (inner) / #101010 (outer)
 *   - Panel bar (panel.sh):   bg #101010, active tag #789161/#101010, occupied #ffffff,
 *                             empty #ababab, title #efefef, clock #efefef/#909090
 *
 * Usage:
 *   kitten panel --edge=background -o background=#5A8E3A -o font_size=11 \
 *     node /home/santh/Developer/phoenix.js/scripts/hlwm-bg.mjs
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Exact herbstluftwm autostart + panel.sh palette (RGB)
const COLORS = {
  rootBg: [90, 142, 58],         // #5A8E3A xsetroot -solid '#5A8E3A'
  frameActiveBg: [52, 95, 12],   // #345F0C frame_bg_active_color
  frameActiveOuter: [34, 34, 34],// #222222 frame_border_active_color
  frameNormalBg: [86, 86, 86],   // #565656 frame_bg_normal_color
  frameNormalOuter: [16, 16, 16],// #101010 frame_border_normal_color
  activeAccent: [120, 145, 97],  // #789161 theme.active.inner_color / outer_color
  labelActiveFg: [255, 255, 255],// #ffffff theme.title_color
  labelNormalFg: [224, 232, 216],// subtle light on #5A8E3A root
  barBg: [16, 16, 16],           // #101010 panel.sh bgcolor
  tagActiveBg: [120, 145, 97],   // #789161 active tag highlight (readable on #101010)
  tagActiveFg: [16, 16, 16],     // #101010 panel.sh selfg
  tagOtherBg: [156, 166, 104],   // #9CA668 other monitor focused tag
  tagOccupiedFg: [255, 255, 255],// #ffffff occupied tag fg
  tagEmptyFg: [171, 171, 171],   // #ababab empty tag fg
  titleFg: [239, 239, 239],      // #efefef default dzen2 fg (window title & HH:MM)
  dateMutedFg: [144, 144, 144],  // #909090 ', YYYY-MM-'
};

function fg([r, g, b]) {
  return `\x1b[38;2;${r};${g};${b}m`;
}
function bg([r, g, b]) {
  return `\x1b[48;2;${r};${g};${b}m`;
}
const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';

function defaultStoragePath() {
  const rt = process.env.XDG_RUNTIME_DIR;
  if (rt && rt.trim()) {
    return path.join(rt, 'phoenix-river-hud.json');
  }
  const xdg = process.env.XDG_CONFIG_HOME;
  if (xdg && xdg.trim()) {
    return path.join(xdg, 'phoenix-river', 'storage.json');
  }
  return path.join(os.homedir(), '.config', 'phoenix-river', 'storage.json');
}

function parseArgs() {
  const opts = {
    statePath: defaultStoragePath(),
    once: false,
    showBar: true,
    showLabels: false,
  };
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if ((a === '--state' || a === '-s') && argv[i + 1]) {
      opts.statePath = argv[++i];
    } else if (a === '--once') {
      opts.once = true;
    } else if (a === '--no-bar') {
      opts.showBar = false;
    } else if (a === '--labels') {
      opts.showLabels = true;
    } else if (a === '-h' || a === '--help') {
      console.log(
        'Usage: hlwm-bg.mjs [--state <storage.json>] [--once] [--no-bar] [--labels]\n' +
          'Kitty wallpaper:\n' +
          '  kitten panel --edge=background -o background=#5A8E3A -o font_size=11 node scripts/hlwm-bg.mjs'
      );
      process.exit(0);
    }
  }
  return opts;
}

function readSnapshot(storagePath) {
  try {
    const raw = fs.readFileSync(storagePath, 'utf8');
    const json = JSON.parse(raw);
    if (json && Array.isArray(json.frames)) {
      return json;
    }
    if (json && json.hlwm_hud_live_v1 && Array.isArray(json.hlwm_hud_live_v1.frames)) {
      return json.hlwm_hud_live_v1;
    }
  } catch (_) {}
  return {
    screen: 'desktop',
    activeWsIndex: 0,
    activeWsName: 'WS 1',
    activeTitle: '',
    gap: 0,
    pad: { top: 0, right: 0, bottom: 0, left: 0 },
    floating: false,
    paused: false,
    workspaces: [{ index: 0, name: 'WS 1', count: 0, active: true }],
    frames: [
      { id: 'F1', x: 0, y: 0, w: 1, h: 1, active: true, layout: 'vertical', count: 0, title: '' },
    ],
    status: 'waiting for phoenix-river...',
  };
}

function formatPanelClock() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const yyyy = now.getFullYear();
  const mo = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const plain = `${hh}:${mm}, ${yyyy}-${mo}-${dd}`;
  const styled =
    fg(COLORS.titleFg) +
    `${hh}:${mm}` +
    fg(COLORS.dateMutedFg) +
    `, ${yyyy}-${mo}-` +
    fg(COLORS.titleFg) +
    dd;
  return { plain, styled };
}

function render(snap, opts) {
  const cols = Math.max(20, process.stdout.columns || 120);
  const rows = Math.max(8, process.stdout.rows || 36);

  // Map frames across the FULL screen `rows` (not rows - 1) so Y coordinates
  // stay aligned with the real screen pixel Y even when the top bar is shown.
  const cells = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => ({
      ch: ' ',
      fg: COLORS.labelNormalFg,
      bg: COLORS.rootBg,
      bold: false,
    }))
  );

  const frames = [...(snap.frames || [])].sort((a, b) => Number(a.active) - Number(b.active));
  const gapPx = Number(snap.gap) || 0;
  const multipleFrames = frames.length > 1;

  // Only frames with clients AND the focused frame (even when empty) get a border.
  for (const f of frames) {
    const showBorder = f.active ? (multipleFrames || gapPx > 0 || f.count === 0) : f.count > 0;
    if (!showBorder) continue;

    // Expand border 1 cell outward into the gap/padding when possible so it frames
    // the windows cleanly instead of sitting inside the window area.
    const c0 = Math.max(0, Math.min(cols - 2, Math.floor(f.x * cols) - (f.x > 0.005 ? 1 : 0)));
    const c1 = Math.max(c0 + 1, Math.min(cols - 1, Math.ceil((f.x + f.w) * cols) - (f.x + f.w < 0.995 ? 0 : 1)));
    const r0 = Math.max(0, Math.min(rows - 2, Math.floor(f.y * rows) - (f.y > 0.005 ? 1 : 0)));
    const r1 = Math.max(r0 + 1, Math.min(rows - 1, Math.ceil((f.y + f.h) * rows) - (f.y + f.h < 0.995 ? 0 : 1)));

    // Thin dark hairline directly on #5A8E3A root background (matches real herbstluftwm!)
    const borderBg = COLORS.rootBg;
    const borderFg = f.active ? COLORS.frameActiveOuter : COLORS.frameNormalOuter;

    const tl = '┌';
    const tr = '┐';
    const bl = '└';
    const br = '┘';
    const hz = '─';
    const vt = '│';

    for (let c = c0; c <= c1; c++) {
      cells[r0][c] = { ch: hz, fg: borderFg, bg: borderBg, bold: f.active };
      cells[r1][c] = { ch: hz, fg: borderFg, bg: borderBg, bold: f.active };
    }
    for (let r = r0; r <= r1; r++) {
      cells[r][c0] = { ch: vt, fg: borderFg, bg: borderBg, bold: f.active };
      cells[r][c1] = { ch: vt, fg: borderFg, bg: borderBg, bold: f.active };
    }
    cells[r0][c0] = { ch: tl, fg: borderFg, bg: borderBg, bold: f.active };
    cells[r0][c1] = { ch: tr, fg: borderFg, bg: borderBg, bold: f.active };
    cells[r1][c0] = { ch: bl, fg: borderFg, bg: borderBg, bold: f.active };
    cells[r1][c1] = { ch: br, fg: borderFg, bg: borderBg, bold: f.active };

    if (opts.showLabels) {
      const innerW = c1 - c0 - 1;
      const innerH = r1 - r0 - 1;
      if (innerW >= 6 && innerH >= 1) {
        const label = `${f.id} (${f.count})`;
        const rr = r0 + 1 + Math.floor(innerH / 2);
        const startC = c0 + 1 + Math.floor((innerW - label.length) / 2);
        for (let i = 0; i < label.length; i++) {
          const cc = startC + i;
          if (cc > c0 && cc < c1) {
            cells[rr][cc] = {
              ch: label[i],
              fg: f.active ? COLORS.labelActiveFg : COLORS.labelNormalFg,
              bg: COLORS.rootBg,
              bold: f.active,
            };
          }
        }
      }
    }
  }

  let out = '\x1b[H';

  // Classic herbstluftwm panel.sh top bar
  if (opts.showBar) {
    let barLen = 0;
    let bar = bg(COLORS.barBg);
    for (const w of snap.workspaces || []) {
      const label = ` ${w.index + 1} `;
      if (barLen + label.length > cols - 28) break;
      if (w.active) {
        bar += bg(COLORS.tagActiveBg) + fg(COLORS.tagActiveFg) + BOLD + label + RESET + bg(COLORS.barBg);
      } else if (w.count > 0) {
        bar += fg(COLORS.tagOccupiedFg) + label;
      } else {
        bar += fg(COLORS.tagEmptyFg) + label;
      }
      barLen += label.length;
    }

    const activeFrame = (snap.frames || []).find((f) => f.active);
    const titleStr = (snap.activeTitle || (activeFrame && activeFrame.title) || '').trim();
    const clock = formatPanelClock();
    const rightPlain = ` ${snap.floating ? '[FLOAT] ' : ''}${snap.paused ? '[PAUSED] ' : ''}${clock.plain} `;
    const rightStyled = ` ${snap.floating ? fg(COLORS.activeAccent) + '[FLOAT] ' : ''}${snap.paused ? fg(COLORS.activeAccent) + '[PAUSED] ' : ''}${clock.styled} `;

    const availMid = Math.max(0, cols - barLen - rightPlain.length);
    if (titleStr && availMid >= 6) {
      const prefix = ' | ';
      const maxTitle = availMid - prefix.length - 1;
      const clipped = titleStr.length > maxTitle ? titleStr.slice(0, Math.max(1, maxTitle - 1)) + '~' : titleStr;
      bar += fg(COLORS.dateMutedFg) + prefix + fg(COLORS.titleFg) + clipped;
      barLen += prefix.length + clipped.length;
    }

    const pad = Math.max(0, cols - barLen - rightPlain.length);
    bar += ' '.repeat(pad) + rightStyled + RESET + '\n';
    out += bar;
  }

  const startRow = opts.showBar ? 1 : 0;
  for (let r = startRow; r < rows; r++) {
    let prevFg = null;
    let prevBg = null;
    let prevBold = false;
    for (let c = 0; c < cols; c++) {
      const cell = cells[r][c];
      if (cell.bold !== prevBold) {
        out += cell.bold ? BOLD : '\x1b[22m';
        prevBold = cell.bold;
      }
      if (cell.fg !== prevFg) {
        out += fg(cell.fg);
        prevFg = cell.fg;
      }
      if (cell.bg !== prevBg) {
        out += bg(cell.bg);
        prevBg = cell.bg;
      }
      out += cell.ch;
    }
    out += RESET;
    if (r < rows - 1) out += '\n';
  }

  process.stdout.write(out);
}

const opts = parseArgs();

if (opts.once) {
  render(readSnapshot(opts.statePath), opts);
  process.stdout.write('\n');
  process.exit(0);
}

process.stdout.write('\x1b[?1049h\x1b[?25l');
const cleanup = () => {
  process.stdout.write('\x1b[?25h\x1b[?1049l');
  process.exit(0);
};
process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

let lastKey = '';
const redraw = (force = false) => {
  const snap = readSnapshot(opts.statePath);
  const minuteBucket = Math.floor(Date.now() / 30000);
  const key = JSON.stringify(snap) + `|${process.stdout.columns}x${process.stdout.rows}|${minuteBucket}`;
  if (!force && key === lastKey) return;
  lastKey = key;
  render(snap, opts);
};

redraw(true);
process.stdout.on('resize', () => redraw(true));

const watchDir = path.dirname(opts.statePath);
const targetBase = path.basename(opts.statePath);
try {
  fs.mkdirSync(watchDir, { recursive: true });
  fs.watch(watchDir, (_, filename) => {
    if (!filename || filename === targetBase) redraw(false);
  });
} catch (_) {}

setInterval(() => redraw(false), 500);
