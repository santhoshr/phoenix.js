using System.Diagnostics;

namespace PhoenixWin.UI;

/// <summary>
/// System tray icon with Reload, Unpark All (emergency rescue), Open Config, and Exit.
/// </summary>
public sealed class TrayMenu : IDisposable
{
    private readonly NotifyIcon _icon;

    public TrayMenu(
        string configPath,
        Action onReload,
        Action onUnparkAll,
        Action onExit)
    {
        var menu = new ContextMenuStrip();
        menu.Items.Add("Reload Config", null, (_, _) => onReload());
        menu.Items.Add("Restore All Windows (Rescue)", null, (_, _) => onUnparkAll());
        menu.Items.Add("Open Config Folder", null, (_, _) =>
        {
            var dir = Path.GetDirectoryName(configPath);
            if (!string.IsNullOrEmpty(dir) && Directory.Exists(dir))
            {
                Process.Start(new ProcessStartInfo { FileName = dir, UseShellExecute = true });
            }
        });
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Exit phoenix-win", null, (_, _) => onExit());

        _icon = new NotifyIcon
        {
            Text = "phoenix-win (herbstluftwm)",
            Icon = SystemIcons.Application,
            ContextMenuStrip = menu,
            Visible = true,
        };
    }

    public void ShowNotification(string message)
    {
        try
        {
            _icon.ShowBalloonTip(2000, "phoenix-win", message, ToolTipIcon.None);
        }
        catch { }
    }

    public void Dispose()
    {
        _icon.Visible = false;
        _icon.Dispose();
    }
}
