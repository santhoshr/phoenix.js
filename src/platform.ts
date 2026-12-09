/**
 * Platform abstraction layer allowing the same `.phoenix.js` bundle to run on
 * macOS (Phoenix.app) and Windows (phoenix-win.exe) without changing macOS behavior.
 */

export function isWindows(): boolean {
  try {
    return typeof Phoenix !== 'undefined' && Phoenix.platform === 'windows';
  } catch (e) {
    return false;
  }
}

export function defaultTerminalApps(): string[] {
  if (isWindows()) {
    return ['WindowsTerminal', 'wezterm-gui', 'alacritty', 'pwsh', 'cmd'];
  }
  return ['Ghostty', 'iTerm', 'Alacritty', 'kitty', 'WezTerm', 'Terminal'];
}

export function defaultHudFont(): string {
  return isWindows() ? 'Cascadia Mono' : 'Menlo';
}

export function desktopFallbackAppName(): string {
  return isWindows() ? 'explorer' : 'Finder';
}

export function shellPromptTitle(): string {
  return isWindows() ? 'Run command (cmd /c):' : 'Run command (/bin/zsh -c):';
}

/**
 * Computes the off-screen parking point for hidden workspace/scratchpad windows.
 * On macOS, WindowServer clamps coordinates to screen bounds so a 2px corner sliver is used.
 * On Windows, (-25000, -25000) moves cleanly off all monitors (avoiding -32000 reserved for IsIconic).
 */
export function parkPoint(scr: Screen): Point {
  if (isWindows()) {
    return { x: -25000, y: -25000 };
  }
  const svf = scr.flippedVisibleFrame();
  return {
    x: Math.round(svf.x + svf.width - 2),
    y: Math.round(svf.y + svf.height - 2),
  };
}

export function runShell(cmd: string, cb?: (task: Task) => void): void {
  if (isWindows()) {
    Task.run('cmd.exe', ['/d', '/c', cmd], cb);
    return;
  }
  Task.run('/bin/zsh', ['-c', cmd], cb);
}

export function runLoginShell(cmd: string, cb?: (task: Task) => void): void {
  if (isWindows()) {
    Task.run('cmd.exe', ['/d', '/c', cmd], cb);
    return;
  }
  Task.run('/bin/zsh', ['-lc', cmd], cb);
}

/**
 * Spawns a new terminal window on Windows (preferring Windows Terminal `-w new`,
 * then WezTerm, Alacritty, PowerShell 7, and cmd.exe). Returns true if handled.
 */
export function launchNewTerminal(): boolean {
  if (!isWindows()) return false;
  const candidates: Array<{ exe: string; args: string[] }> = [
    { exe: 'wt.exe', args: ['-w', 'new'] },
    { exe: 'wezterm-gui.exe', args: [] },
    { exe: 'alacritty.exe', args: [] },
    { exe: 'pwsh.exe', args: [] },
    { exe: 'cmd.exe', args: [] },
  ];
  const tryNext = (idx: number) => {
    if (idx >= candidates.length) return;
    const { exe, args } = candidates[idx];
    Task.run(exe, args, (task) => {
      if (task.status !== 0 && task.error) {
        tryNext(idx + 1);
      }
    });
  };
  tryNext(0);
  return true;
}

export function openApp(
  appName: string,
  bundleId?: string | null,
  onDone?: (ok: boolean) => void
): void {
  if (isWindows()) {
    const target = appName || bundleId || '';
    if (!target) {
      if (onDone) onDone(false);
      return;
    }
    try {
      const launched = App.launch(target, { focus: false });
      if (launched) {
        if (onDone) onDone(true);
        return;
      }
      if (bundleId && bundleId !== target) {
        const byId = App.launch(bundleId, { focus: false });
        if (onDone) onDone(Boolean(byId));
        return;
      }
      if (onDone) onDone(false);
    } catch (e) {
      if (onDone) onDone(false);
    }
    return;
  }

  const tryOpenByName = () => {
    if (!appName) {
      if (onDone) onDone(false);
      return;
    }
    try {
      Task.run('/usr/bin/open', ['-a', appName], (task) => {
        if (onDone) onDone(task.status === 0);
      });
    } catch (e) {
      if (onDone) onDone(false);
    }
  };

  if (bundleId) {
    try {
      Task.run('/usr/bin/open', ['-b', bundleId], (task) => {
        if (task.status === 0) {
          if (onDone) onDone(true);
        } else {
          tryOpenByName();
        }
      });
      return;
    } catch (e) {
      tryOpenByName();
      return;
    }
  }

  tryOpenByName();
}

export function copyText(text: string): void {
  if (isWindows() && typeof Phoenix.copy === 'function') {
    try {
      Phoenix.copy(text);
    } catch (e) {}
    return;
  }
  try {
    Task.run('/bin/zsh', ['-c', 'printf %s "$1" | /usr/bin/pbcopy', '_', text]);
  } catch (e) {}
}

export function sleepDisplays(): void {
  if (isWindows() && typeof Phoenix.sleepDisplays === 'function') {
    try {
      Phoenix.sleepDisplays();
    } catch (e) {}
    return;
  }
  try {
    Task.run('/usr/bin/pmset', ['displaysleepnow']);
  } catch (e) {}
}

export function quitHost(): void {
  if (isWindows()) {
    try {
      const app = App.get('phoenix-win') || App.get('PhoenixWin');
      if (app) {
        app.terminate({ force: false });
        return;
      }
    } catch (e) {}
    return;
  }
  try {
    const app = App.get('Phoenix');
    if (app) {
      app.terminate({ force: false });
      return;
    }
  } catch (e) {}
  try {
    Task.run('/usr/bin/killall', ['Phoenix']);
  } catch (e) {}
}
