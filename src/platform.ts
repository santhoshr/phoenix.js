/**
 * Platform abstraction layer allowing the same `.phoenix.js` bundle to run on
 * macOS (Phoenix.app), Windows (phoenix-win.exe), and Linux (phoenix-river)
 * without changing macOS behavior.
 */

export function isWindows(): boolean {
  try {
    return typeof Phoenix !== 'undefined' && Phoenix.platform === 'windows';
  } catch (e) {
    return false;
  }
}

export function isLinux(): boolean {
  try {
    return typeof Phoenix !== 'undefined' && Phoenix.platform === 'linux';
  } catch (e) {
    return false;
  }
}

export function isNonMac(): boolean {
  return isWindows() || isLinux();
}

/**
 * Returns the display DPI scale factor on Windows (where Screen coordinates are
 * physical pixels under PerMonitorV2), or 1 on macOS/Linux (where Screen
 * coordinates are already in logical points).
 */
export function getScreenScale(scr?: Screen | null): number {
  if (!isWindows() || !scr) return 1;
  try {
    if (typeof scr.scale === 'function') {
      const s = Number(scr.scale());
      if (s > 1 && isFinite(s)) return s;
    }
  } catch (e) {}
  return 1;
}

export function getScreenScaleById(screenId: string): number {
  if (!isWindows() || !screenId) return 1;
  try {
    const all = Screen.all();
    for (let i = 0; i < all.length; i++) {
      if (all[i].identifier() === screenId) {
        return getScreenScale(all[i]);
      }
    }
  } catch (e) {}
  return 1;
}

export function defaultTerminalApps(): string[] {
  if (isWindows()) {
    return ['WindowsTerminal', 'wezterm-gui', 'alacritty', 'pwsh', 'cmd'];
  }
  if (isLinux()) {
    return ['foot', 'kitty', 'alacritty', 'wezterm', 'ghostty'];
  }
  return ['Ghostty', 'iTerm', 'Alacritty', 'kitty', 'WezTerm', 'Terminal'];
}

export function defaultHudFont(): string {
  if (isWindows()) return 'Cascadia Mono';
  if (isLinux()) return 'JetBrains Mono';
  return 'Menlo';
}

export function desktopFallbackAppName(): string {
  if (isWindows()) return 'explorer';
  if (isLinux()) return 'desktop';
  return 'Finder';
}

export function shellPromptTitle(): string {
  if (isWindows()) return 'Run command (cmd /c):';
  if (isLinux()) return 'Run command (sh -c):';
  return 'Run command (/bin/zsh -c):';
}

/**
 * Computes the off-screen parking point for hidden workspace/scratchpad windows.
 * On macOS, WindowServer clamps coordinates to screen bounds so a 2px corner sliver is used.
 * On Windows, (-25000, -25000) moves cleanly off all monitors (avoiding -32000 reserved for IsIconic).
 * On Linux (phoenix-river), coordinates <= -10000 are translated to `river_window_v1.hide()`.
 */
export function parkPoint(scr: Screen): Point {
  if (isNonMac()) {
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
  if (isLinux()) {
    Task.run('/bin/sh', ['-c', cmd], cb);
    return;
  }
  Task.run('/bin/zsh', ['-c', cmd], cb);
}

export function runLoginShell(cmd: string, cb?: (task: Task) => void): void {
  if (isWindows()) {
    Task.run('cmd.exe', ['/d', '/c', cmd], cb);
    return;
  }
  if (isLinux()) {
    Task.run('/bin/sh', ['-c', 'exec "${SHELL:-/bin/sh}" -lc "$1"', '_', cmd], cb);
    return;
  }
  Task.run('/bin/zsh', ['-lc', cmd], cb);
}

/**
 * Spawns a new terminal window on Windows or Linux. Returns true if handled.
 */
export function launchNewTerminal(): boolean {
  if (isWindows()) {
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
  if (isLinux()) {
    Task.run(
      '/bin/sh',
      [
        '-c',
        'for t in "$TERMINAL" foot kitty alacritty wezterm ghostty x-terminal-emulator; do [ -n "$t" ] && command -v "$t" >/dev/null 2>&1 && exec "$t"; done; exit 1',
      ],
      undefined
    );
    return true;
  }
  return false;
}

export function openApp(
  appName: string,
  bundleId?: string | null,
  onDone?: (ok: boolean) => void
): void {
  if (isNonMac()) {
    const target = appName || bundleId || '';
    if (!target) {
      if (onDone) onDone(false);
      return;
    }
    try {
      App.launch(target, { focus: false }, (launched) => {
        if (launched) {
          if (onDone) onDone(true);
          return;
        }
        if (bundleId && bundleId !== target) {
          try {
            App.launch(bundleId, { focus: false }, (byId) => {
              if (onDone) onDone(Boolean(byId));
            });
          } catch (e) {
            if (onDone) onDone(false);
          }
          return;
        }
        if (onDone) onDone(false);
      });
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
  if (isNonMac() && typeof Phoenix.copy === 'function') {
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
  if (isNonMac() && typeof Phoenix.sleepDisplays === 'function') {
    try {
      Phoenix.sleepDisplays();
    } catch (e) {}
    return;
  }
  try {
    Task.run('/usr/bin/pmset', ['displaysleepnow']);
  } catch (e) {}
}

export function lockScreen(): void {
  if (isNonMac() && typeof Phoenix.lockScreen === 'function') {
    try {
      Phoenix.lockScreen();
    } catch (e) {}
    return;
  }
  if (isWindows()) {
    try {
      Task.run('rundll32.exe', ['user32.dll,LockWorkStation']);
    } catch (e) {}
    return;
  }
  if (isLinux()) {
    try {
      Task.run('/bin/sh', [
        '-c',
        'command -v loginctl >/dev/null 2>&1 && loginctl lock-session || (command -v swaylock >/dev/null 2>&1 && swaylock) || (command -v xdg-screensaver >/dev/null 2>&1 && xdg-screensaver lock)',
      ]);
    } catch (e) {}
    return;
  }
  try {
    Task.run('/usr/bin/open', ['-a', 'ScreenSaverEngine']);
  } catch (e) {}
}

let beforeQuitHook: (() => void) | null = null;

export function registerBeforeQuitHook(fn: () => void): void {
  beforeQuitHook = fn;
}

export function quitHost(): void {
  if (beforeQuitHook) {
    try {
      beforeQuitHook();
    } catch (e) {}
  }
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
  if (isLinux()) {
    try {
      const app = App.get('phoenix-river');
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

export type SystemThemeMode = 'dark' | 'light' | 'toggle';

export function setSystemTheme(
  mode: SystemThemeMode,
  onDone?: (res: { ok: boolean; mode?: 'dark' | 'light'; message: string }) => void
): void {
  if (isLinux()) {
    const script = [
      'target="$1"',
      'if command -v dconf >/dev/null 2>&1; then',
      '  if [ "$target" = "toggle" ]; then',
      '    cur="$(dconf read /org/gnome/desktop/interface/color-scheme 2>/dev/null || true)"',
      '    if [ "$cur" = "\'prefer-dark\'" ]; then target="light"; else target="dark"; fi',
      '  fi',
      '  if [ "$target" = "dark" ]; then',
      '    dconf write /org/gnome/desktop/interface/color-scheme "\'prefer-dark\'" && dconf write /org/gnome/desktop/interface/gtk-theme "\'Adwaita-dark\'"',
      '  else',
      '    dconf write /org/gnome/desktop/interface/color-scheme "\'prefer-light\'" && dconf write /org/gnome/desktop/interface/gtk-theme "\'Adwaita\'"',
      '  fi',
      '  printf "%s\\n" "$target"',
      'elif command -v gsettings >/dev/null 2>&1; then',
      '  if [ "$target" = "toggle" ]; then',
      '    cur="$(gsettings get org.gnome.desktop.interface color-scheme 2>/dev/null || true)"',
      '    if [ "$cur" = "\'prefer-dark\'" ]; then target="light"; else target="dark"; fi',
      '  fi',
      '  if [ "$target" = "dark" ]; then',
      '    gsettings set org.gnome.desktop.interface color-scheme prefer-dark && gsettings set org.gnome.desktop.interface gtk-theme Adwaita-dark',
      '  else',
      '    gsettings set org.gnome.desktop.interface color-scheme prefer-light && gsettings set org.gnome.desktop.interface gtk-theme Adwaita',
      '  fi',
      '  printf "%s\\n" "$target"',
      'else',
      '  echo "Neither dconf nor gsettings found" >&2',
      '  exit 1',
      'fi',
    ].join('\n');
    Task.run('/bin/sh', ['-c', script, '_', mode], (task) => {
      if (!onDone) return;
      if (task.status === 0) {
        const out = String(task.output || '').trim();
        const applied: 'dark' | 'light' = out === 'light' ? 'light' : 'dark';
        onDone({ ok: true, mode: applied, message: `Theme: ${applied}` });
      } else {
        const err = String(task.error || task.output || 'failed').trim();
        onDone({ ok: false, message: `Theme error: ${err}` });
      }
    });
    return;
  }
  if (isWindows()) {
    const ps = [
      `$t = '${mode}'`,
      `$p = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize'`,
      `if (!(Test-Path $p)) { New-Item -Path $p -Force | Out-Null }`,
      `if ($t -eq 'toggle') { $cur = (Get-ItemProperty -Path $p -Name AppsUseLightTheme -ErrorAction SilentlyContinue).AppsUseLightTheme; if ($cur -eq 0) { $t = 'light' } else { $t = 'dark' } }`,
      `$v = if ($t -eq 'dark') { 0 } else { 1 }`,
      `Set-ItemProperty -Path $p -Name AppsUseLightTheme -Value $v -Type DWord`,
      `Set-ItemProperty -Path $p -Name SystemUsesLightTheme -Value $v -Type DWord`,
      `Add-Type -Namespace Win32 -Name ThemeBroadcast -MemberDefinition '[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);' -ErrorAction SilentlyContinue`,
      `$res = [UIntPtr]::Zero`,
      `[Win32.ThemeBroadcast]::SendMessageTimeout([IntPtr]0xffff, 0x001A, [UIntPtr]::Zero, 'ImmersiveColorSet', 0x0002, 1000, [ref]$res) | Out-Null`,
      `Write-Output $t`,
    ].join('; ');
    Task.run(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps],
      (task) => {
        if (!onDone) return;
        if (task.status === 0) {
          const out = String(task.output || '').trim().toLowerCase();
          const applied: 'dark' | 'light' = out === 'light' ? 'light' : 'dark';
          onDone({ ok: true, mode: applied, message: `Theme: ${applied}` });
        } else {
          const err = String(task.error || task.output || 'failed').trim();
          onDone({ ok: false, message: `Theme error: ${err}` });
        }
      }
    );
    return;
  }
  const osa =
    mode === 'toggle'
      ? 'tell application "System Events" to tell appearance preferences to set dark mode to not dark mode\ntell application "System Events" to tell appearance preferences to get dark mode'
      : `tell application "System Events" to tell appearance preferences to set dark mode to ${mode === 'dark' ? 'true' : 'false'}\ntell application "System Events" to tell appearance preferences to get dark mode`;
  Task.run('/usr/bin/osascript', ['-e', osa], (task) => {
    if (!onDone) return;
    if (task.status === 0) {
      const out = String(task.output || '').trim().toLowerCase();
      const applied: 'dark' | 'light' = out === 'true' ? 'dark' : 'light';
      onDone({ ok: true, mode: applied, message: `Theme: ${applied}` });
    } else {
      const err = String(task.error || task.output || 'failed').trim();
      onDone({ ok: false, message: `Theme error: ${err}` });
    }
  });
}
