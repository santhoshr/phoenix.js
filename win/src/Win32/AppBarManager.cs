using System.Runtime.InteropServices;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.UI.Shell;
using Windows.Win32.UI.WindowsAndMessaging;

namespace PhoenixWin.Win32;

/// <summary>
/// Manages per-monitor Win32 AppBar work-area reservations via SHAppBarMessage
/// (ABM_NEW / ABM_QUERYPOS / ABM_SETPOS / ABM_REMOVE) for top and bottom bars.
/// Each slot owns a minimal hidden top-level NativeWindow on the UI thread so
/// Explorer can deliver ABN_POSCHANGED / ABN_FULLSCREENAPP callbacks without
/// interfering with TopBarForm visibility or fullscreen hiding.
/// </summary>
public sealed class AppBarManager : IDisposable
{
    private const uint AbmNew = 0x00000000;
    private const uint AbmRemove = 0x00000001;
    private const uint AbmQueryPos = 0x00000002;
    private const uint AbmSetPos = 0x00000003;

    private const uint AbeTop = 1;
    private const uint AbeBottom = 3;

    private const int AbnPosChanged = 0x00000001;
    private const int AbnFullscreenApp = 0x00000002;

    private static readonly uint CallbackMessage = PInvoke.RegisterWindowMessage("PhoenixWin_AppBarCallback");

    private sealed class AppBarSlot : NativeWindow, IDisposable
    {
        private readonly uint _edge;
        private readonly Action _onExternalPosChanged;
        private readonly Action _onFullscreenAppChanged;
        private bool _registered;
        private bool _applying;
        private bool _disposed;

        public Rectangle MonitorBounds { get; private set; }
        public int RequestedHeight { get; private set; }
        public Rectangle GrantedRect { get; private set; }
        public bool IsRegistered => _registered;

        public AppBarSlot(uint edge, Action onExternalPosChanged, Action onFullscreenAppChanged)
        {
            _edge = edge;
            _onExternalPosChanged = onExternalPosChanged;
            _onFullscreenAppChanged = onFullscreenAppChanged;
        }

        private void EnsureHandle()
        {
            if (Handle != IntPtr.Zero) return;
            var cp = new CreateParams
            {
                Caption = _edge == AbeTop ? "PhoenixWin_TopAppBar" : "PhoenixWin_BottomAppBar",
                Style = unchecked((int)WINDOW_STYLE.WS_POPUP),
                ExStyle = (int)(WINDOW_EX_STYLE.WS_EX_TOOLWINDOW | WINDOW_EX_STYLE.WS_EX_NOACTIVATE),
                X = 0,
                Y = 0,
                Width = 0,
                Height = 0,
                Parent = IntPtr.Zero,
            };
            CreateHandle(cp);
        }

        public bool SetHeight(Rectangle monitorBounds, int height)
        {
            if (_disposed) return false;
            int clamped = Math.Clamp(height, 0, Math.Max(0, monitorBounds.Height / 3));

            if (clamped <= 0)
            {
                return Unregister();
            }

            if (_registered && RequestedHeight == clamped && MonitorBounds == monitorBounds && !GrantedRect.IsEmpty)
            {
                return false;
            }

            EnsureHandle();
            if (Handle == IntPtr.Zero) return false;

            Rectangle prevGranted = GrantedRect;
            bool wasRegistered = _registered;

            _applying = true;
            try
            {
                if (!_registered)
                {
                    var reg = new APPBARDATA
                    {
                        cbSize = (uint)Marshal.SizeOf<APPBARDATA>(),
                        hWnd = new HWND(Handle),
                        uCallbackMessage = CallbackMessage,
                    };
                    if (PInvoke.SHAppBarMessage(AbmNew, ref reg) == 0)
                    {
                        return false;
                    }
                    _registered = true;
                }

                MonitorBounds = monitorBounds;
                RequestedHeight = clamped;

                var abd = new APPBARDATA
                {
                    cbSize = (uint)Marshal.SizeOf<APPBARDATA>(),
                    hWnd = new HWND(Handle),
                    uEdge = _edge,
                    rc = _edge == AbeTop
                        ? new RECT(monitorBounds.Left, monitorBounds.Top, monitorBounds.Right, monitorBounds.Top + clamped)
                        : new RECT(monitorBounds.Left, monitorBounds.Bottom - clamped, monitorBounds.Right, monitorBounds.Bottom),
                };

                PInvoke.SHAppBarMessage(AbmQueryPos, ref abd);

                // Per Win32 docs, restore the desired thickness on the inner edge after ABM_QUERYPOS
                // adjusts the outer edge around the taskbar / other AppBars.
                if (_edge == AbeTop)
                {
                    abd.rc.bottom = abd.rc.top + clamped;
                }
                else
                {
                    abd.rc.top = abd.rc.bottom - clamped;
                }

                PInvoke.SHAppBarMessage(AbmSetPos, ref abd);

                GrantedRect = Rectangle.FromLTRB(abd.rc.left, abd.rc.top, abd.rc.right, abd.rc.bottom);
            }
            finally
            {
                _applying = false;
            }

            return !wasRegistered || prevGranted != GrantedRect;
        }

        public bool ReapplyCurrent()
        {
            if (_disposed || !_registered || RequestedHeight <= 0 || MonitorBounds.IsEmpty)
            {
                return false;
            }
            Rectangle bounds = MonitorBounds;
            int h = RequestedHeight;
            // Force ABM_QUERYPOS + ABM_SETPOS even though bounds/height didn't change.
            RequestedHeight = -1;
            return SetHeight(bounds, h);
        }

        public bool Unregister()
        {
            if (!_registered)
            {
                GrantedRect = Rectangle.Empty;
                RequestedHeight = 0;
                return false;
            }

            _applying = true;
            try
            {
                if (Handle != IntPtr.Zero)
                {
                    var abd = new APPBARDATA
                    {
                        cbSize = (uint)Marshal.SizeOf<APPBARDATA>(),
                        hWnd = new HWND(Handle),
                    };
                    PInvoke.SHAppBarMessage(AbmRemove, ref abd);
                }
            }
            finally
            {
                _registered = false;
                RequestedHeight = 0;
                GrantedRect = Rectangle.Empty;
                _applying = false;
            }

            return true;
        }

        protected override void WndProc(ref Message m)
        {
            if (CallbackMessage != 0 && (uint)m.Msg == CallbackMessage)
            {
                int notify = (int)m.WParam;
                if (notify == AbnPosChanged && !_applying && _registered)
                {
                    if (ReapplyCurrent())
                    {
                        _onExternalPosChanged();
                    }
                }
                else if (notify == AbnFullscreenApp)
                {
                    _onFullscreenAppChanged();
                }
                return;
            }
            base.WndProc(ref m);
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            Unregister();
            if (Handle != IntPtr.Zero)
            {
                DestroyHandle();
            }
        }
    }

    private sealed class MonitorAppBars : IDisposable
    {
        public AppBarSlot Top { get; }
        public AppBarSlot Bottom { get; }

        public MonitorAppBars(Action onExternalPosChanged, Action onFullscreenAppChanged)
        {
            Top = new AppBarSlot(AbeTop, onExternalPosChanged, onFullscreenAppChanged);
            Bottom = new AppBarSlot(AbeBottom, onExternalPosChanged, onFullscreenAppChanged);
        }

        public void Dispose()
        {
            Top.Dispose();
            Bottom.Dispose();
        }
    }

    private readonly Dictionary<string, MonitorAppBars> _monitors = new(StringComparer.OrdinalIgnoreCase);
    private bool _disposed;

    public event Action? ExternalPosChanged;
    public event Action? FullscreenAppChanged;

    public bool SetReservations(DisplayInfo disp, int topHeight, int bottomHeight)
    {
        if (_disposed) return false;

        if (topHeight <= 0 && bottomHeight <= 0)
        {
            if (!_monitors.TryGetValue(disp.Id, out var existing))
            {
                return false;
            }
            bool removedTop = existing.Top.Unregister();
            bool removedBottom = existing.Bottom.Unregister();
            return removedTop || removedBottom;
        }

        if (!_monitors.TryGetValue(disp.Id, out var slots))
        {
            slots = new MonitorAppBars(
                () => ExternalPosChanged?.Invoke(),
                () => FullscreenAppChanged?.Invoke());
            _monitors[disp.Id] = slots;
        }

        bool topChanged = slots.Top.SetHeight(disp.Bounds, topHeight);
        bool bottomChanged = slots.Bottom.SetHeight(disp.Bounds, bottomHeight);
        return topChanged || bottomChanged;
    }

    public (Rectangle Top, Rectangle Bottom) GetGrantedRects(string monitorId)
    {
        if (_monitors.TryGetValue(monitorId, out var slots))
        {
            return (slots.Top.GrantedRect, slots.Bottom.GrantedRect);
        }
        return (Rectangle.Empty, Rectangle.Empty);
    }

    public void OnDisplaySettingsChanged(IReadOnlyList<DisplayInfo> displays)
    {
        if (_disposed) return;
        var byId = displays.ToDictionary(d => d.Id, StringComparer.OrdinalIgnoreCase);

        var stale = _monitors.Keys.Where(id => !byId.ContainsKey(id)).ToList();
        foreach (var id in stale)
        {
            _monitors[id].Dispose();
            _monitors.Remove(id);
        }

        foreach (var (id, slots) in _monitors)
        {
            if (!byId.TryGetValue(id, out var disp)) continue;
            if (slots.Top.IsRegistered)
            {
                slots.Top.SetHeight(disp.Bounds, slots.Top.RequestedHeight);
            }
            if (slots.Bottom.IsRegistered)
            {
                slots.Bottom.SetHeight(disp.Bounds, slots.Bottom.RequestedHeight);
            }
        }
    }

    public bool RemoveAll()
    {
        bool any = false;
        foreach (var slots in _monitors.Values)
        {
            if (slots.Top.Unregister()) any = true;
            if (slots.Bottom.Unregister()) any = true;
        }
        return any;
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        foreach (var slots in _monitors.Values)
        {
            slots.Dispose();
        }
        _monitors.Clear();
    }
}
