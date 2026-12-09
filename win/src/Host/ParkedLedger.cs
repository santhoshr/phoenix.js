using System.Text.Json;
using System.Text.Json.Serialization;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.UI.WindowsAndMessaging;

namespace PhoenixWin.Host;

[JsonSerializable(typeof(long[]))]
internal partial class ParkedLedgerJsonContext : JsonSerializerContext;

/// <summary>
/// Crash-safe persistent ledger of windows parked outside all monitors.
/// Restores every live parked HWND on clean exit, hot reload, unhandled exception,
/// tray emergency rescue, or next startup after a crash.
/// </summary>
public sealed class ParkedLedger
{
    private readonly string _ledgerPath;
    private readonly HashSet<nint> _parked = [];
    private readonly object _gate = new();

    public ParkedLedger(string? dataDir = null)
    {
        var dir = dataDir ?? Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "phoenix-win");
        Directory.CreateDirectory(dir);
        _ledgerPath = Path.Combine(dir, "parked_ledger.json");
    }

    public bool IsParked(nint hwnd)
    {
        lock (_gate) return _parked.Contains(hwnd);
    }

    public int Count
    {
        get { lock (_gate) return _parked.Count; }
    }

    public void MarkParked(nint hwnd)
    {
        if (hwnd == 0) return;
        bool changed;
        lock (_gate) changed = _parked.Add(hwnd);
        if (changed) PersistLocked();
    }

    public void UnmarkParked(nint hwnd)
    {
        if (hwnd == 0) return;
        bool changed;
        lock (_gate) changed = _parked.Remove(hwnd);
        if (changed) PersistLocked();
    }

    /// <summary>
    /// Loads any HWNDs left over in the ledger from a previous crashed run and restores them.
    /// </summary>
    public int RestoreStaleFromDisk(Rectangle primaryWorkArea)
    {
        long[] stale;
        try
        {
            if (!File.Exists(_ledgerPath)) return 0;
            var json = File.ReadAllText(_ledgerPath);
            stale = JsonSerializer.Deserialize(json, ParkedLedgerJsonContext.Default.Int64Array) ?? [];
        }
        catch
        {
            return 0;
        }

        int restored = RestoreHwnds(stale.Select(static v => (nint)v), primaryWorkArea);
        lock (_gate) _parked.Clear();
        PersistLocked();
        return restored;
    }

    /// <summary>
    /// Restores every currently tracked parked window to the center of the primary work area.
    /// </summary>
    public int RestoreAll(Rectangle primaryWorkArea)
    {
        nint[] snapshot;
        lock (_gate)
        {
            snapshot = [.. _parked];
            _parked.Clear();
        }
        PersistLocked();
        return RestoreHwnds(snapshot, primaryWorkArea);
    }

    private static int RestoreHwnds(IEnumerable<nint> hwnds, Rectangle workArea)
    {
        int restored = 0;
        foreach (var raw in hwnds)
        {
            var hwnd = new HWND(raw);
            if (!PInvoke.IsWindow(hwnd)) continue;
            if (!PInvoke.GetWindowRect(hwnd, out var rect)) continue;

            int w = Math.Max(200, rect.right - rect.left);
            int h = Math.Max(150, rect.bottom - rect.top);
            int x = workArea.Left + Math.Max(0, (workArea.Width - w) / 2);
            int y = workArea.Top + Math.Max(0, (workArea.Height - h) / 2);

            PInvoke.SetWindowPos(
                hwnd,
                HWND.Null,
                x,
                y,
                0,
                0,
                SET_WINDOW_POS_FLAGS.SWP_NOSIZE
                | SET_WINDOW_POS_FLAGS.SWP_NOACTIVATE
                | SET_WINDOW_POS_FLAGS.SWP_NOZORDER
                | SET_WINDOW_POS_FLAGS.SWP_ASYNCWINDOWPOS);
            restored++;
        }
        return restored;
    }

    private void PersistLocked()
    {
        try
        {
            long[] values;
            lock (_gate) values = _parked.Select(static h => (long)h).ToArray();
            var tmp = _ledgerPath + ".tmp";
            var json = JsonSerializer.Serialize(values, ParkedLedgerJsonContext.Default.Int64Array);
            File.WriteAllText(tmp, json);
            File.Move(tmp, _ledgerPath, overwrite: true);
        }
        catch
        {
            // Best-effort persistence; never crash the host on disk I/O errors.
        }
    }
}
