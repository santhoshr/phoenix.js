using System.Text.Json;
using System.Text.Json.Serialization;
using PhoenixWin.Win32;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.UI.WindowsAndMessaging;

namespace PhoenixWin.Host;

public sealed class WindowOriginalRecord
{
    public long Hwnd { get; set; }
    public uint Pid { get; set; }
    public string ProcessName { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public int Left { get; set; }
    public int Top { get; set; }
    public int Width { get; set; }
    public int Height { get; set; }
    public bool HasOriginalRect { get; set; }
    public bool WasZoomed { get; set; }
    public bool WasMinimized { get; set; }
}

public sealed class WindowRestoreLedgerData
{
    public int Version { get; set; } = 1;
    public bool Active { get; set; }
    public WindowOriginalRecord[] Entries { get; set; } = [];
}

[JsonSerializable(typeof(long[]))]
[JsonSerializable(typeof(WindowOriginalRecord))]
[JsonSerializable(typeof(WindowOriginalRecord[]))]
[JsonSerializable(typeof(WindowRestoreLedgerData))]
internal partial class ParkedLedgerJsonContext : JsonSerializerContext;

/// <summary>
/// Crash-safe persistent ledger of both pre-WM window geometry (size and position)
/// and off-screen parked HWNDs. Restores every modified and parked HWND on clean exit,
/// unhandled exception, tray rescue, or next startup after an unclean termination.
/// </summary>
public sealed class ParkedLedger
{
    private const int ShadeHeightThreshold = 44;

    private readonly string _ledgerPath;
    private readonly string _restoreLedgerPath;
    private readonly HashSet<nint> _parked = [];
    private readonly Dictionary<nint, WindowOriginalRecord> _originals = [];
    private readonly object _gate = new();
    private bool _restoreLedgerDirty;

    public ParkedLedger(string? dataDir = null)
    {
        var dir = dataDir ?? Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "phoenix-win");
        Directory.CreateDirectory(dir);
        _ledgerPath = Path.Combine(dir, "parked_ledger.json");
        _restoreLedgerPath = Path.Combine(dir, "window_restore_ledger.json");
    }

    public string ParkedLedgerPath => _ledgerPath;

    public string RestoreLedgerPath => _restoreLedgerPath;

    public bool IsParked(nint hwnd)
    {
        lock (_gate) return _parked.Contains(hwnd);
    }

    public int Count
    {
        get { lock (_gate) return _parked.Count; }
    }

    public int TrackedOriginalCount
    {
        get { lock (_gate) return _originals.Count; }
    }

    /// <summary>
    /// Captures the pre-WM Win32 window rectangle and state the very first time the host
    /// moves, resizes, minimizes, maximizes, or parks an HWND.
    /// </summary>
    public void RecordOriginalIfUntracked(
        nint hwnd,
        IReadOnlyList<Rectangle> monitorBounds,
        bool deferPersist = false)
    {
        if (hwnd == 0) return;
        lock (_gate)
        {
            if (_originals.ContainsKey(hwnd)) return;
        }

        var rawHwnd = new HWND(hwnd);
        if (!PInvoke.IsWindow(rawHwnd)) return;

        var winRect = WindowInfo.GetWindowRect(hwnd);
        bool wasZoomed = WindowInfo.IsZoomed(hwnd);
        bool wasIconic = WindowInfo.IsIconic(hwnd);
        uint pid = WindowInfo.GetEffectiveProcessId(hwnd);
        string procName = Processes.GetIdentity(pid)?.Name ?? string.Empty;
        string title = WindowInfo.GetTitle(hwnd);

        bool hasValidRect =
            !wasIconic
            && winRect.Width >= 80
            && winRect.Height > ShadeHeightThreshold
            && (monitorBounds.Count == 0 || !Coordinates.IsOutsideAllMonitors(winRect, monitorBounds));

        var record = new WindowOriginalRecord
        {
            Hwnd = hwnd,
            Pid = pid,
            ProcessName = procName,
            Title = title,
            Left = hasValidRect ? winRect.Left : 0,
            Top = hasValidRect ? winRect.Top : 0,
            Width = hasValidRect ? winRect.Width : 0,
            Height = hasValidRect ? winRect.Height : 0,
            HasOriginalRect = hasValidRect,
            WasZoomed = wasZoomed,
            WasMinimized = wasIconic,
        };

        bool added = false;
        lock (_gate)
        {
            if (!_originals.ContainsKey(hwnd))
            {
                _originals[hwnd] = record;
                added = true;
                if (deferPersist) _restoreLedgerDirty = true;
            }
        }
        if (added && !deferPersist) PersistRestoreLedger(active: true);
    }

    public void FlushRestoreLedgerIfDirty()
    {
        bool stillActive;
        lock (_gate)
        {
            if (!_restoreLedgerDirty) return;
            _restoreLedgerDirty = false;
            stillActive = _originals.Count > 0;
        }
        PersistRestoreLedger(active: stillActive);
    }

    public void MarkParked(nint hwnd)
    {
        if (hwnd == 0) return;
        bool changed;
        lock (_gate) changed = _parked.Add(hwnd);
        if (changed) PersistParkedLedger();
    }

    public void UnmarkParked(nint hwnd)
    {
        if (hwnd == 0) return;
        bool changed;
        lock (_gate) changed = _parked.Remove(hwnd);
        if (changed) PersistParkedLedger();
    }

    public void ForgetWindow(nint hwnd)
    {
        if (hwnd == 0) return;
        bool parkedChanged;
        bool origChanged;
        bool stillActive;
        lock (_gate)
        {
            parkedChanged = _parked.Remove(hwnd);
            origChanged = _originals.Remove(hwnd);
            stillActive = _originals.Count > 0;
            if (origChanged) _restoreLedgerDirty = false;
        }
        if (parkedChanged) PersistParkedLedger();
        if (origChanged) PersistRestoreLedger(active: stillActive);
    }

    /// <summary>
    /// Unparks currently parked windows without clearing pre-WM original rects (used on JS hot-reload).
    /// </summary>
    public int RestoreParkedOnly(Rectangle primaryWorkArea, IReadOnlyList<Rectangle>? workAreas = null)
    {
        List<(nint Hwnd, WindowOriginalRecord? Orig)> snapshot;
        lock (_gate)
        {
            snapshot = _parked
                .Select(h => (h, _originals.TryGetValue(h, out var rec) ? rec : null))
                .ToList();
            _parked.Clear();
        }
        PersistParkedLedger();
        var areas = workAreas is { Count: > 0 } ? workAreas : [primaryWorkArea];
        return RestoreRecords(snapshot, areas, primaryWorkArea);
    }

    /// <summary>
    /// Loads any windows left altered or parked on disk from a previous crashed/force-killed run
    /// and restores their original size and position.
    /// </summary>
    public int RestoreStaleFromDisk(Rectangle primaryWorkArea, IReadOnlyList<Rectangle>? workAreas = null)
    {
        var areas = workAreas is { Count: > 0 } ? workAreas : [primaryWorkArea];
        var toRestore = new Dictionary<nint, WindowOriginalRecord?>();
        WindowOriginalRecord[]? savedRecords = null;

        try
        {
            if (File.Exists(_restoreLedgerPath))
            {
                var json = File.ReadAllText(_restoreLedgerPath);
                var data = JsonSerializer.Deserialize(json, ParkedLedgerJsonContext.Default.WindowRestoreLedgerData);
                if (data is { Active: true, Entries.Length: > 0 })
                {
                    savedRecords = data.Entries;
                    foreach (var entry in data.Entries)
                    {
                        if (entry.Hwnd != 0)
                        {
                            toRestore[(nint)entry.Hwnd] = entry;
                        }
                    }
                }
            }
        }
        catch { }

        try
        {
            if (File.Exists(_ledgerPath))
            {
                var json = File.ReadAllText(_ledgerPath);
                var staleParked = JsonSerializer.Deserialize(json, ParkedLedgerJsonContext.Default.Int64Array) ?? [];
                foreach (var raw in staleParked)
                {
                    if (raw != 0 && !toRestore.ContainsKey((nint)raw))
                    {
                        toRestore[(nint)raw] = null;
                    }
                }
            }
        }
        catch { }

        if (toRestore.Count == 0) return 0;

        int restored = RestoreRecords(
            toRestore.Select(static kv => (kv.Key, kv.Value)),
            areas,
            primaryWorkArea);

        lock (_gate)
        {
            _parked.Clear();
            _originals.Clear();
        }
        PersistParkedLedger();
        if (savedRecords is not null)
        {
            PersistRestoreLedgerSnapshot(savedRecords, active: false);
        }
        return restored;
    }

    public int RestoreAll(Rectangle primaryWorkArea) =>
        RestoreAll([primaryWorkArea], primaryWorkArea);

    /// <summary>
    /// Restores every tracked modified and parked window back to its pre-WM original size and position.
    /// </summary>
    public int RestoreAll(IReadOnlyList<Rectangle> workAreas, Rectangle primaryWorkArea)
    {
        var areas = workAreas is { Count: > 0 } ? workAreas : [primaryWorkArea];
        List<(nint Hwnd, WindowOriginalRecord? Orig)> snapshot;
        WindowOriginalRecord[] finalEntries;

        lock (_gate)
        {
            finalEntries = [.. _originals.Values];
            var map = new Dictionary<nint, WindowOriginalRecord?>(_originals.Count + _parked.Count);
            foreach (var (h, rec) in _originals)
            {
                map[h] = rec;
            }
            foreach (var h in _parked)
            {
                if (!map.ContainsKey(h)) map[h] = null;
            }
            snapshot = map.Select(static kv => (kv.Key, kv.Value)).ToList();
            _parked.Clear();
            _originals.Clear();
        }

        PersistParkedLedger();
        if (finalEntries.Length > 0)
        {
            PersistRestoreLedgerSnapshot(finalEntries, active: false);
        }

        return RestoreRecords(snapshot, areas, primaryWorkArea);
    }

    public static Rectangle ClampToWorkAreas(
        Rectangle rect,
        IReadOnlyList<Rectangle> workAreas,
        Rectangle primaryWorkArea)
    {
        var areas = workAreas is { Count: > 0 } ? workAreas : [primaryWorkArea];
        foreach (var wa in areas)
        {
            int ix1 = Math.Max(rect.Left, wa.Left);
            int iy1 = Math.Max(rect.Top, wa.Top);
            int ix2 = Math.Min(rect.Right, wa.Right);
            int iy2 = Math.Min(rect.Bottom, wa.Bottom);
            bool topReachable = rect.Top >= wa.Top - 16 && rect.Top <= wa.Bottom - 28;
            if (ix2 - ix1 >= 60 && iy2 - iy1 >= 32 && topReachable)
            {
                return rect;
            }
        }

        int w = Math.Clamp(rect.Width, Math.Min(200, primaryWorkArea.Width), Math.Max(200, primaryWorkArea.Width));
        int h = Math.Clamp(rect.Height, Math.Min(150, primaryWorkArea.Height), Math.Max(150, primaryWorkArea.Height));
        int x = Math.Clamp(rect.Left, primaryWorkArea.Left, Math.Max(primaryWorkArea.Left, primaryWorkArea.Right - w));
        int y = Math.Clamp(rect.Top, primaryWorkArea.Top, Math.Max(primaryWorkArea.Top, primaryWorkArea.Bottom - h));
        return new Rectangle(x, y, w, h);
    }

    private static int RestoreRecords(
        IEnumerable<(nint Hwnd, WindowOriginalRecord? Orig)> items,
        IReadOnlyList<Rectangle> workAreas,
        Rectangle primaryWorkArea)
    {
        int restored = 0;
        foreach (var (raw, orig) in items)
        {
            var hwnd = new HWND(raw);
            if (!PInvoke.IsWindow(hwnd)) continue;

            // Guard against Win32 HWND recycling across crashed sessions
            if (orig is { Pid: > 0 })
            {
                uint livePid = WindowInfo.GetEffectiveProcessId(raw);
                if (livePid != 0 && livePid != orig.Pid) continue;
            }

            if (WindowInfo.IsIconic(raw) && orig is not { WasMinimized: true })
            {
                PInvoke.ShowWindow(hwnd, SHOW_WINDOW_CMD.SW_SHOWNOACTIVATE);
            }
            if (WindowInfo.IsZoomed(raw) && orig is not { WasZoomed: true })
            {
                PInvoke.ShowWindow(hwnd, SHOW_WINDOW_CMD.SW_RESTORE);
            }

            if (orig is { HasOriginalRect: true, Width: > 0, Height: > 0 })
            {
                var target = ClampToWorkAreas(
                    new Rectangle(orig.Left, orig.Top, orig.Width, orig.Height),
                    workAreas,
                    primaryWorkArea);

                PInvoke.SetWindowPos(
                    hwnd,
                    HWND.Null,
                    target.Left,
                    target.Top,
                    target.Width,
                    target.Height,
                    SET_WINDOW_POS_FLAGS.SWP_NOACTIVATE
                    | SET_WINDOW_POS_FLAGS.SWP_NOZORDER
                    | SET_WINDOW_POS_FLAGS.SWP_ASYNCWINDOWPOS);
            }
            else
            {
                if (!PInvoke.GetWindowRect(hwnd, out var cur)) continue;
                int curW = Math.Max(200, cur.right - cur.left);
                int curH = cur.bottom - cur.top;
                bool resizeShaded = curH <= ShadeHeightThreshold;
                if (resizeShaded)
                {
                    curH = Math.Max(150, (int)Math.Round(primaryWorkArea.Height * 0.72));
                }
                else
                {
                    curH = Math.Max(150, curH);
                }
                int x = primaryWorkArea.Left + Math.Max(0, (primaryWorkArea.Width - curW) / 2);
                int y = primaryWorkArea.Top + Math.Max(0, (primaryWorkArea.Height - curH) / 2);

                var flags = SET_WINDOW_POS_FLAGS.SWP_NOACTIVATE
                            | SET_WINDOW_POS_FLAGS.SWP_NOZORDER
                            | SET_WINDOW_POS_FLAGS.SWP_ASYNCWINDOWPOS;
                if (!resizeShaded) flags |= SET_WINDOW_POS_FLAGS.SWP_NOSIZE;

                PInvoke.SetWindowPos(
                    hwnd,
                    HWND.Null,
                    x,
                    y,
                    resizeShaded ? curW : 0,
                    resizeShaded ? curH : 0,
                    flags);
            }

            if (orig is { WasZoomed: true })
            {
                PInvoke.ShowWindow(hwnd, SHOW_WINDOW_CMD.SW_MAXIMIZE);
            }

            restored++;
        }
        return restored;
    }

    private void PersistParkedLedger()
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

    private void PersistRestoreLedger(bool active)
    {
        WindowOriginalRecord[] entries;
        lock (_gate) entries = [.. _originals.Values];
        PersistRestoreLedgerSnapshot(entries, active);
    }

    private void PersistRestoreLedgerSnapshot(WindowOriginalRecord[] entries, bool active)
    {
        try
        {
            var payload = new WindowRestoreLedgerData
            {
                Version = 1,
                Active = active,
                Entries = entries,
            };
            var tmp = _restoreLedgerPath + ".tmp";
            var json = JsonSerializer.Serialize(payload, ParkedLedgerJsonContext.Default.WindowRestoreLedgerData);
            File.WriteAllText(tmp, json);
            File.Move(tmp, _restoreLedgerPath, overwrite: true);
        }
        catch
        {
            // Best-effort persistence; never crash the host on disk I/O errors.
        }
    }
}
