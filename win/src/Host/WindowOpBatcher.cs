using PhoenixWin.Win32;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.UI.WindowsAndMessaging;

namespace PhoenixWin.Host;

internal sealed class PendingWindowOp
{
    public nint Hwnd { get; init; }
    public bool HasMove { get; set; }
    public bool HasSize { get; set; }
    public int X { get; set; }
    public int Y { get; set; }
    public int Width { get; set; }
    public int Height { get; set; }
    public bool Raise { get; set; }
    public int RaiseOrder { get; set; }
}

/// <summary>
/// Coalesces setFrame / setTopLeft / setSize / raise calls made within a single JS turn
/// into one atomic BeginDeferWindowPos -> DeferWindowPos -> EndDeferWindowPos pass,
/// with DWM invisible-border compensation, WS_MAXIMIZE restore, SWP_NOSENDCHANGING for
/// shade height, cross-DPI corrective re-apply, and per-HWND SWP_ASYNCWINDOWPOS fallback.
/// </summary>
public sealed class WindowOpBatcher
{
    private const int ShadeHeightThreshold = 44;

    private readonly Displays _displays;
    private readonly ParkedLedger _ledger;
    private readonly Dictionary<nint, PendingWindowOp> _pending = [];
    private int _raiseCounter;

    public WindowOpBatcher(Displays displays, ParkedLedger ledger)
    {
        _displays = displays;
        _ledger = ledger;
    }

    public bool HasPending(nint hwnd) => _pending.ContainsKey(hwnd);

    public void EnqueueFrame(nint hwnd, int x, int y, int width, int height)
    {
        var op = GetOrCreate(hwnd);
        op.HasMove = true;
        op.HasSize = true;
        op.X = x;
        op.Y = y;
        op.Width = Math.Max(1, width);
        op.Height = Math.Max(1, height);
    }

    public void EnqueueTopLeft(nint hwnd, int x, int y)
    {
        var op = GetOrCreate(hwnd);
        op.HasMove = true;
        op.X = x;
        op.Y = y;
    }

    public void EnqueueSize(nint hwnd, int width, int height)
    {
        var op = GetOrCreate(hwnd);
        op.HasSize = true;
        op.Width = Math.Max(1, width);
        op.Height = Math.Max(1, height);
    }

    public void EnqueueRaise(nint hwnd)
    {
        var op = GetOrCreate(hwnd);
        op.Raise = true;
        op.RaiseOrder = ++_raiseCounter;
    }

    private PendingWindowOp GetOrCreate(nint hwnd)
    {
        if (!_pending.TryGetValue(hwnd, out var op))
        {
            op = new PendingWindowOp { Hwnd = hwnd };
            _pending[hwnd] = op;
        }
        return op;
    }

    public void Flush()
    {
        if (_pending.Count == 0) return;

        var ops = _pending.Values.ToList();
        _pending.Clear();
        _raiseCounter = 0;

        var monitorBounds = _displays.AllMonitorBounds();
        var prepared = new List<(PendingWindowOp Op, Rectangle RawTarget, SET_WINDOW_POS_FLAGS Flags, uint StartDpi, bool IsParking)>(ops.Count);

        // Sort raised windows in reverse raise order so chaining hwndInsertAfter preserves
        // the exact bottom-to-top stacking order established by applyLayout().
        ops.Sort((a, b) =>
        {
            if (a.Raise && b.Raise) return b.RaiseOrder.CompareTo(a.RaiseOrder);
            if (a.Raise != b.Raise) return a.Raise ? -1 : 1;
            return 0;
        });

        foreach (var op in ops)
        {
            var hwnd = new HWND(op.Hwnd);
            if (!PInvoke.IsWindow(hwnd) || WindowInfo.IsHung(op.Hwnd)) continue;

            if (op.HasMove || op.HasSize)
            {
                _ledger.RecordOriginalIfUntracked(op.Hwnd, monitorBounds, deferPersist: true);
            }

            // Restore maximized windows before moving/sizing so Win32 doesn't ignore or re-snap.
            if ((op.HasMove || op.HasSize) && WindowInfo.IsZoomed(op.Hwnd))
            {
                PInvoke.ShowWindow(hwnd, SHOW_WINDOW_CMD.SW_RESTORE);
            }

            var winRect = WindowInfo.GetWindowRect(op.Hwnd);
            var extRect = WindowInfo.GetExtendedFrameBounds(op.Hwnd);
            uint startDpi = PInvoke.GetDpiForWindow(hwnd);

            int targetX = op.HasMove ? op.X : extRect.Left;
            int targetY = op.HasMove ? op.Y : extRect.Top;
            int targetW = op.HasSize ? op.Width : extRect.Width;
            int targetH = op.HasSize ? op.Height : extRect.Height;
            var targetVisible = new Rectangle(targetX, targetY, Math.Max(1, targetW), Math.Max(1, targetH));

            bool isParking = op.HasMove && Coordinates.IsOutsideAllMonitors(targetVisible, monitorBounds);
            if (isParking) _ledger.MarkParked(op.Hwnd);
            else if (op.HasMove) _ledger.UnmarkParked(op.Hwnd);

            var rawTarget = isParking
                ? targetVisible
                : Coordinates.CompensateDwmBorders(targetVisible, winRect, extRect);

            var flags = SET_WINDOW_POS_FLAGS.SWP_NOACTIVATE;
            if (!op.HasMove) flags |= SET_WINDOW_POS_FLAGS.SWP_NOMOVE;
            if (!op.HasSize) flags |= SET_WINDOW_POS_FLAGS.SWP_NOSIZE;
            if (!op.Raise) flags |= SET_WINDOW_POS_FLAGS.SWP_NOZORDER;
            if (op.HasSize && targetH <= ShadeHeightThreshold)
            {
                flags |= SET_WINDOW_POS_FLAGS.SWP_NOSENDCHANGING;
            }

            prepared.Add((op, rawTarget, flags, startDpi, isParking));
        }

        _ledger.FlushRestoreLedgerIfDirty();

        if (prepared.Count == 0) return;

        bool batchSucceeded = false;
        var hdwp = PInvoke.BeginDeferWindowPos(prepared.Count);
        if (hdwp != HDWP.Null)
        {
            HWND prevRaised = new HWND(0); // HWND_TOP
            foreach (var item in prepared)
            {
                var insertAfter = item.Op.Raise ? prevRaised : HWND.Null;
                hdwp = PInvoke.DeferWindowPos(
                    hdwp,
                    new HWND(item.Op.Hwnd),
                    insertAfter,
                    item.RawTarget.Left,
                    item.RawTarget.Top,
                    item.RawTarget.Width,
                    item.RawTarget.Height,
                    item.Flags);
                if (hdwp == HDWP.Null) break;
                if (item.Op.Raise) prevRaised = new HWND(item.Op.Hwnd);
            }

            if (hdwp != HDWP.Null)
            {
                batchSucceeded = PInvoke.EndDeferWindowPos(hdwp);
            }
        }

        if (!batchSucceeded)
        {
            // Fallback: apply per-window asynchronously so one elevated/hung window never blocks others.
            HWND prevRaised = new HWND(0);
            foreach (var item in prepared)
            {
                var insertAfter = item.Op.Raise ? prevRaised : HWND.Null;
                PInvoke.SetWindowPos(
                    new HWND(item.Op.Hwnd),
                    insertAfter,
                    item.RawTarget.Left,
                    item.RawTarget.Top,
                    item.RawTarget.Width,
                    item.RawTarget.Height,
                    item.Flags | SET_WINDOW_POS_FLAGS.SWP_ASYNCWINDOWPOS);
                if (item.Op.Raise) prevRaised = new HWND(item.Op.Hwnd);
            }
        }

        // Cross-DPI corrective pass: if a window moved onto a monitor with a different DPI,
        // WM_DPICHANGED may have resized it or changed DWM border thickness.
        foreach (var item in prepared)
        {
            if (item.IsParking || (!item.Op.HasMove && !item.Op.HasSize)) continue;
            var hwnd = new HWND(item.Op.Hwnd);
            uint endDpi = PInvoke.GetDpiForWindow(hwnd);
            if (endDpi != 0 && item.StartDpi != 0 && endDpi != item.StartDpi)
            {
                var winRect = WindowInfo.GetWindowRect(item.Op.Hwnd);
                var extRect = WindowInfo.GetExtendedFrameBounds(item.Op.Hwnd);
                var targetVisible = new Rectangle(
                    item.Op.HasMove ? item.Op.X : extRect.Left,
                    item.Op.HasMove ? item.Op.Y : extRect.Top,
                    item.Op.HasSize ? item.Op.Width : extRect.Width,
                    item.Op.HasSize ? item.Op.Height : extRect.Height);
                var corrected = Coordinates.CompensateDwmBorders(targetVisible, winRect, extRect);
                PInvoke.SetWindowPos(
                    hwnd,
                    HWND.Null,
                    corrected.Left,
                    corrected.Top,
                    corrected.Width,
                    corrected.Height,
                    SET_WINDOW_POS_FLAGS.SWP_NOZORDER
                    | SET_WINDOW_POS_FLAGS.SWP_NOACTIVATE
                    | SET_WINDOW_POS_FLAGS.SWP_ASYNCWINDOWPOS);
            }
        }
    }
}
