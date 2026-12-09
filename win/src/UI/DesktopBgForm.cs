using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.Graphics.Dwm;
using Windows.Win32.UI.WindowsAndMessaging;

namespace PhoenixWin.UI;

/// <summary>
/// Full-monitor borderless click-through desktop background pinned to HWND_BOTTOM.
/// Renders the classic herbstluftwm #5A8E3A backdrop with 1px outer + 5px inner
/// hollow frame rims matching linux/src/ui/desktop_bg.rs.
/// </summary>
public sealed class DesktopBgForm : Form
{
    private const int WmMouseActivate = 0x0021;
    private const int WmWindowPosChanging = 0x0046;
    private const int WmNcHitTest = 0x0084;
    private const int HtTransparent = -1;
    private const int MaNoActivate = 3;
    private const uint SwpNoZOrder = 0x0004;
    private const uint SwpNoActivate = 0x0010;
    private static readonly nint HwndBottom = 1;

    private static readonly Color DesktopGreen = Color.FromArgb(0xFF, 0x5A, 0x8E, 0x3A);
    private static readonly Color ActiveInnerRim = Color.FromArgb(0xAA, 0x34, 0x5F, 0x0C);
    private static readonly Color ActiveOuterRim = Color.FromArgb(0xCC, 0x22, 0x22, 0x22);
    private static readonly Color NormalInnerRim = Color.FromArgb(0xAA, 0x56, 0x56, 0x56);
    private static readonly Color NormalOuterRim = Color.FromArgb(0xCC, 0x10, 0x10, 0x10);

    private LiveHudSnapshot? _snapshot;
    private Rectangle _targetBounds;

    [StructLayout(LayoutKind.Sequential)]
    private struct WindowPos
    {
        public nint hwnd;
        public nint hwndInsertAfter;
        public int x;
        public int y;
        public int cx;
        public int cy;
        public uint flags;
    }

    public DesktopBgForm()
    {
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        ShowInTaskbar = false;
        TopMost = false;
        BackColor = DesktopGreen;

        SetStyle(
            ControlStyles.AllPaintingInWmPaint
            | ControlStyles.UserPaint
            | ControlStyles.Opaque
            | ControlStyles.OptimizedDoubleBuffer,
            true);
    }

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= (int)WINDOW_EX_STYLE.WS_EX_NOACTIVATE
                        | (int)WINDOW_EX_STYLE.WS_EX_TOOLWINDOW
                        | (int)WINDOW_EX_STYLE.WS_EX_TRANSPARENT;
            return cp;
        }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        unsafe
        {
            // Sharp 0px corners (DWMWCP_DONOTROUND = 1)
            int corner = 1;
            PInvoke.DwmSetWindowAttribute(
                new HWND(Handle),
                DWMWINDOWATTRIBUTE.DWMWA_WINDOW_CORNER_PREFERENCE,
                &corner,
                (uint)sizeof(int));

            // Keep visible during Aero Peek / Win+D
            int excludePeek = 1;
            PInvoke.DwmSetWindowAttribute(
                new HWND(Handle),
                DWMWINDOWATTRIBUTE.DWMWA_EXCLUDED_FROM_PEEK,
                &excludePeek,
                (uint)sizeof(int));
        }
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WmNcHitTest)
        {
            m.Result = HtTransparent;
            return;
        }
        if (m.Msg == WmMouseActivate)
        {
            m.Result = MaNoActivate;
            return;
        }
        if (m.Msg == WmWindowPosChanging && m.LParam != 0)
        {
            var wp = Marshal.PtrToStructure<WindowPos>(m.LParam);
            wp.hwndInsertAfter = HwndBottom;
            wp.flags = (wp.flags & ~SwpNoZOrder) | SwpNoActivate;
            Marshal.StructureToPtr(wp, m.LParam, false);
        }
        base.WndProc(ref m);
    }

    public void UpdateSnapshot(LiveHudSnapshot snapshot, Rectangle monitorWorkArea, bool forceRepaint = false)
    {
        _snapshot = snapshot;
        bool boundsChanged = _targetBounds != monitorWorkArea;
        _targetBounds = monitorWorkArea;

        if (!IsHandleCreated)
        {
            Bounds = monitorWorkArea;
            CreateHandle();
        }

        if (!Visible || boundsChanged)
        {
            PinToBottom(monitorWorkArea);
        }

        if (forceRepaint || Visible)
        {
            Invalidate();
        }
    }

    public void ReassertVisible()
    {
        if (_targetBounds.Width <= 0 || _targetBounds.Height <= 0) return;
        PinToBottom(_targetBounds);
    }

    private void PinToBottom(Rectangle bounds)
    {
        if (!Visible)
        {
            PInvoke.ShowWindow(new HWND(Handle), SHOW_WINDOW_CMD.SW_SHOWNOACTIVATE);
            Visible = true;
        }
        PInvoke.SetWindowPos(
            new HWND(Handle),
            new HWND(HwndBottom),
            bounds.Left,
            bounds.Top,
            bounds.Width,
            bounds.Height,
            SET_WINDOW_POS_FLAGS.SWP_NOACTIVATE | SET_WINDOW_POS_FLAGS.SWP_SHOWWINDOW);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.CompositingMode = CompositingMode.SourceOver;
        g.SmoothingMode = SmoothingMode.None;
        g.Clear(DesktopGreen);

        var snap = _snapshot;
        if (snap is null || snap.Frames.Count == 0 || Width <= 0 || Height <= 0) return;

        float scale = Math.Max(1.0f, DeviceDpi / 96.0f);
        bool multiple = snap.Frames.Count > 1;
        float gap = (float)Math.Max(0.0, snap.Gap);
        float framePad = gap > 0f ? Math.Clamp(gap * 0.5f, 1.0f, 6.0f * scale) : 0f;

        int outerT = Math.Max(1, (int)Math.Round(1.0f * scale));
        int innerT = Math.Max(2, (int)Math.Round(5.0f * scale));

        using var activeInnerBrush = new SolidBrush(ActiveInnerRim);
        using var activeOuterBrush = new SolidBrush(ActiveOuterRim);
        using var normalInnerBrush = new SolidBrush(NormalInnerRim);
        using var normalOuterBrush = new SolidBrush(NormalOuterRim);

        // Draw unfocused frames first, active frame last so its rim stays on top.
        var ordered = snap.Frames.OrderBy(static f => f.Active);

        foreach (var f in ordered)
        {
            // show_frame_decorations = focused_if_multiple:
            //   show = hasClients || (isFocused && !isRootFrame)
            bool show = f.Count > 0 || (f.Active && multiple);
            if (!show) continue;

            float fx = (float)f.X * Width - framePad;
            float fy = (float)f.Y * Height - framePad;
            float fw = (float)f.W * Width + framePad * 2f;
            float fh = (float)f.H * Height + framePad * 2f;

            if (fx < 0f)
            {
                fw += fx;
                fx = 0f;
            }
            if (fy < 0f)
            {
                fh += fy;
                fy = 0f;
            }
            fw = Math.Max(2f, Math.Min(Width - fx, fw));
            fh = Math.Max(2f, Math.Min(Height - fy, fh));

            int x0 = (int)Math.Round(fx);
            int y0 = (int)Math.Round(fy);
            int x1 = (int)Math.Round(fx + fw);
            int y1 = (int)Math.Round(fy + fh);

            if (f.Active)
            {
                FillHollowRect(g, activeInnerBrush, x0 + outerT, y0 + outerT, x1 - outerT, y1 - outerT, innerT);
                FillHollowRect(g, activeOuterBrush, x0, y0, x1, y1, outerT);
            }
            else
            {
                FillHollowRect(g, normalInnerBrush, x0 + outerT, y0 + outerT, x1 - outerT, y1 - outerT, innerT);
                FillHollowRect(g, normalOuterBrush, x0, y0, x1, y1, outerT);
            }
        }
    }

    private static void FillHollowRect(Graphics g, Brush brush, int x0, int y0, int x1, int y1, int thickness)
    {
        if (x1 <= x0 || y1 <= y0 || thickness <= 0) return;

        int w = x1 - x0;
        int topH = Math.Min(thickness, y1 - y0);
        int botY = Math.Max(y0 + topH, y1 - thickness);
        int botH = y1 - botY;

        // Top edge
        if (topH > 0) g.FillRectangle(brush, x0, y0, w, topH);
        // Bottom edge
        if (botH > 0) g.FillRectangle(brush, x0, botY, w, botH);

        int midY = y0 + topH;
        int midH = botY - midY;
        if (midH <= 0) return;

        int leftW = Math.Min(thickness, w);
        int rightX = Math.Max(x0 + leftW, x1 - thickness);
        int rightW = x1 - rightX;

        // Left edge (between top and bottom)
        if (leftW > 0) g.FillRectangle(brush, x0, midY, leftW, midH);
        // Right edge (between top and bottom)
        if (rightW > 0) g.FillRectangle(brush, rightX, midY, rightW, midH);
    }
}
