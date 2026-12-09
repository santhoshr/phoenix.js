using Microsoft.Win32;
using Windows.Win32;
using Windows.Win32.Foundation;

namespace PhoenixWin.Api;

/// <summary>
/// Implements Phoenix.log / notify / reload / set / copy / sleepDisplays.
/// </summary>
public sealed class PhoenixService
{
    private readonly string _logPath;
    private readonly Action _onReload;
    private readonly Action<string> _onNotify;
    private readonly Action _onQuit;
    private readonly Action<string?>? _onPublishHud;

    public PhoenixService(
        Action onReload,
        Action<string> onNotify,
        Action onQuit,
        string? dataDir = null,
        Action<string?>? onPublishHud = null)
    {
        _onReload = onReload;
        _onNotify = onNotify;
        _onQuit = onQuit;
        _onPublishHud = onPublishHud;
        var dir = dataDir ?? Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "phoenix-win");
        Directory.CreateDirectory(dir);
        _logPath = Path.Combine(dir, "phoenix-win.log");
    }

    public static bool ConsoleOutput { get; set; }
    public static bool Verbose { get; set; }

    public void Log(string message)
    {
        var line = $"[{DateTime.Now:HH:mm:ss.fff}] {message}";
        if (ConsoleOutput)
        {
            try { Console.WriteLine(line); }
            catch { }
        }
        try
        {
            File.AppendAllText(_logPath, line + Environment.NewLine);
        }
        catch { }
    }

    public void LogDebug(string message)
    {
        if (Verbose) Log("[debug] " + message);
    }

    public void Notify(string message) => _onNotify(message);

    public void Reload() => _onReload();

    public void Quit() => _onQuit();

    public void PublishHud(string? json) => _onPublishHud?.Invoke(json);

    public void SetOpenAtLogin(bool enable)
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(
                @"SOFTWARE\Microsoft\Windows\CurrentVersion\Run", writable: true);
            if (key is null) return;
            if (enable)
            {
                var exe = Environment.ProcessPath;
                if (!string.IsNullOrEmpty(exe)) key.SetValue("PhoenixWin", $"\"{exe}\"");
            }
            else
            {
                key.DeleteValue("PhoenixWin", throwOnMissingValue: false);
            }
        }
        catch { }
    }

    public void CopyToClipboard(string text)
    {
        try
        {
            Clipboard.SetText(text ?? string.Empty);
        }
        catch { }
    }

    public void SleepDisplays()
    {
        // WM_SYSCOMMAND / SC_MONITORPOWER (2 = power off)
        PInvoke.SendNotifyMessage(
            new HWND(0xFFFF), // HWND_BROADCAST
            PInvoke.WM_SYSCOMMAND,
            (WPARAM)PInvoke.SC_MONITORPOWER,
            new LPARAM(2));
    }
}
