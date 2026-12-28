using System.Runtime.InteropServices;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.Graphics.Gdi;
using Windows.Win32.UI.HiDpi;

namespace PhoenixWin.Win32;

public sealed record DisplayInfo(
    nint Handle,
    string Id,
    string DeviceName,
    Rectangle Bounds,
    Rectangle WorkArea,
    bool IsPrimary,
    uint Dpi);

/// <summary>
/// Enumerates physical displays, tracks primary screen height for Cocoa coordinate
/// conversion, and maps HMONITOR handles to stable identifiers.
/// </summary>
public sealed class Displays
{
    public IReadOnlyList<DisplayInfo> All()
    {
        var list = new List<DisplayInfo>();
        unsafe
        {
            PInvoke.EnumDisplayMonitors(HDC.Null, null, (hMon, _, _, _) =>
            {
                var info = new MONITORINFOEXW
                {
                    monitorInfo = new MONITORINFO { cbSize = (uint)Marshal.SizeOf<MONITORINFOEXW>() }
                };
                if (PInvoke.GetMonitorInfo(hMon, (MONITORINFO*)&info))
                {
                    var devName = info.szDevice.ToString().TrimEnd('\0');
                    var rcMon = info.monitorInfo.rcMonitor;
                    var rcWork = info.monitorInfo.rcWork;
                    bool primary = (info.monitorInfo.dwFlags & 1) != 0; // MONITORINFOF_PRIMARY
                    uint dpiX = 96;
                    if (PInvoke.GetDpiForMonitor(hMon, MONITOR_DPI_TYPE.MDT_EFFECTIVE_DPI, out uint x, out _).Succeeded)
                    {
                        dpiX = x;
                    }

                    // Combine device name with geometry signature so IDs stay stable across frames
                    var id = string.IsNullOrEmpty(devName) ? $"MON_{(long)hMon.Value:X}" : devName;
                    list.Add(new DisplayInfo(
                        (nint)hMon.Value,
                        id,
                        devName,
                        Rectangle.FromLTRB(rcMon.left, rcMon.top, rcMon.right, rcMon.bottom),
                        Rectangle.FromLTRB(rcWork.left, rcWork.top, rcWork.right, rcWork.bottom),
                        primary,
                        dpiX));
                }
                return true;
            }, 0);
        }

        // Sort primary first, then left-to-right, top-to-bottom (matching macOS Screen.all()[0] = primary).
        list.Sort((a, b) =>
        {
            if (a.IsPrimary != b.IsPrimary) return a.IsPrimary ? -1 : 1;
            int cmpX = a.Bounds.Left.CompareTo(b.Bounds.Left);
            return cmpX != 0 ? cmpX : a.Bounds.Top.CompareTo(b.Bounds.Top);
        });
        return list;
    }

    public DisplayInfo? Primary() => All().FirstOrDefault();

    public int PrimaryHeight => Primary()?.Bounds.Height ?? 1080;

    public Rectangle PrimaryWorkArea => Primary()?.WorkArea ?? new Rectangle(0, 0, 1920, 1040);

    public IReadOnlyList<Rectangle> AllMonitorBounds() => All().Select(static d => d.Bounds).ToList();

    public IReadOnlyList<Rectangle> AllWorkAreas() => All().Select(static d => d.WorkArea).ToList();

    public unsafe DisplayInfo? FromWindow(nint hwnd)
    {
        var hMon = PInvoke.MonitorFromWindow(new HWND(hwnd), MONITOR_FROM_FLAGS.MONITOR_DEFAULTTONULL);
        if (hMon == HMONITOR.Null) return null;
        nint raw = (nint)hMon.Value;
        return All().FirstOrDefault(d => d.Handle == raw);
    }

    public unsafe DisplayInfo? FromPoint(Point pt)
    {
        var hMon = PInvoke.MonitorFromPoint(pt, MONITOR_FROM_FLAGS.MONITOR_DEFAULTTONEAREST);
        if (hMon == HMONITOR.Null) return null;
        nint raw = (nint)hMon.Value;
        return All().FirstOrDefault(d => d.Handle == raw);
    }
}
