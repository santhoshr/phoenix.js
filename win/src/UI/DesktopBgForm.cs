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

    // NotionWM look_newviolet HiDPI palette (used ONLY when mode == "notion")
    private static readonly Color NotionDesktopBg = Color.FromArgb(0xFF, 0x1C, 0x1C, 0x22);
    private static readonly Color NotionFrameBg = Color.FromArgb(0xFF, 0x14, 0x14, 0x1A);
    private static readonly Color NotionActiveHi = Color.FromArgb(0xFF, 0x99, 0x99, 0xCC);
    private static readonly Color NotionActiveMid = Color.FromArgb(0xFF, 0x66, 0x66, 0x99);
    private static readonly Color NotionActiveLo = Color.FromArgb(0xFF, 0x33, 0x33, 0x66);
    private static readonly Color NotionNormalHi = Color.FromArgb(0xFF, 0x55, 0x55, 0x66);
    private static readonly Color NotionNormalLo = Color.FromArgb(0xFF, 0x1E, 0x1E, 0x26);
    private static readonly Color NotionTabActInactBg = Color.FromArgb(0xFF, 0x3F, 0x3F, 0x52);
    private static readonly Color NotionTabActInactHi = Color.FromArgb(0xFF, 0x5C, 0x5C, 0x78);
    private static readonly Color NotionTabActInactLo = Color.FromArgb(0xFF, 0x26, 0x26, 0x33);
    private static readonly Color NotionTabUnfActBg = Color.FromArgb(0xFF, 0x46, 0x46, 0x5C);
    private static readonly Color NotionTabUnfActHi = Color.FromArgb(0xFF, 0x66, 0x66, 0x80);
    private static readonly Color NotionTabUnfActLo = Color.FromArgb(0xFF, 0x2A, 0x2A, 0x38);
    private static readonly Color NotionTabUnfInactBg = Color.FromArgb(0xFF, 0x28, 0x28, 0x32);
    private static readonly Color NotionTabUnfInactHi = Color.FromArgb(0xFF, 0x3E, 0x3E, 0x4E);
    private static readonly Color NotionTabUnfInactLo = Color.FromArgb(0xFF, 0x18, 0x18, 0x20);
    private static readonly Color NotionTabEmptyActBg = Color.FromArgb(0xFF, 0x48, 0x48, 0x6C);

    private const TextFormatFlags NotionTabTextFlags =
        TextFormatFlags.NoPrefix
        | TextFormatFlags.SingleLine
        | TextFormatFlags.VerticalCenter
        | TextFormatFlags.HorizontalCenter
        | TextFormatFlags.EndEllipsis;

    private LiveHudSnapshot? _snapshot;
    private Rectangle _targetBounds;
    private Font? _tabFont;
    private Font? _tabBoldFont;
    private float _tabFontPx;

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

        var snap = _snapshot;
        if (snap is not null && snap.IsNotionMode)
        {
            PaintNotionLookNewviolet(g, snap);
            return;
        }

        g.Clear(DesktopGreen);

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

    private void EnsureTabFonts(float scale)
    {
        float targetPx = Math.Clamp(11.0f * scale, 9.0f, 44.0f);
        if (_tabFont is not null && _tabBoldFont is not null && Math.Abs(targetPx - _tabFontPx) <= 0.25f)
        {
            return;
        }
        _tabFont?.Dispose();
        _tabBoldFont?.Dispose();
        _tabFontPx = targetPx;
        try
        {
            _tabFont = new Font("Cascadia Mono", targetPx, FontStyle.Regular, GraphicsUnit.Pixel);
            _tabBoldFont = new Font("Cascadia Mono", targetPx, FontStyle.Bold, GraphicsUnit.Pixel);
        }
        catch
        {
            _tabFont = new Font("Consolas", targetPx, FontStyle.Regular, GraphicsUnit.Pixel);
            _tabBoldFont = new Font("Consolas", targetPx, FontStyle.Bold, GraphicsUnit.Pixel);
        }
    }

    private void PaintNotionLookNewviolet(Graphics g, LiveHudSnapshot snap)
    {
        g.Clear(NotionDesktopBg);
        if (snap.Frames.Count == 0 || Width <= 0 || Height <= 0) return;

        float scale = Math.Max(1.0f, DeviceDpi / 96.0f);
        EnsureTabFonts(scale);

        int bevel = Math.Max(1, (int)Math.Round(1.0f * scale));
        int tabBarH = Math.Max(16, (int)Math.Round(snap.EffectiveTabBarHeight * scale));
        int textPad = Math.Max(4, (int)Math.Round(6.0f * scale));

        using var frameBgBrush = new SolidBrush(NotionFrameBg);
        var ordered = snap.Frames.OrderBy(static f => f.Active);

        foreach (var f in ordered)
        {
            int x0 = (int)Math.Round(f.X * Width);
            int y0 = (int)Math.Round(f.Y * Height);
            int x1 = (int)Math.Round((f.X + f.W) * Width);
            int y1 = (int)Math.Round((f.Y + f.H) * Height);
            int w = x1 - x0;
            int h = y1 - y0;
            if (w < 4 || h < 4) continue;

            // Client well background (visible when frame is empty)
            g.FillRectangle(frameBgBrush, x0, y0, w, h);

            // Outer beveled border around frame
            DrawBeveledBox(
                g,
                new Rectangle(x0, y0, w, h),
                null,
                f.Active ? NotionActiveHi : NotionNormalHi,
                f.Active ? NotionActiveLo : NotionNormalLo,
                bevel);

            int stripH = Math.Min(tabBarH, h);
            var tabs = f.Tabs;
            if (tabs is null || tabs.Count == 0)
            {
                var segRect = new Rectangle(x0, y0, w, stripH);
                DrawBeveledBox(
                    g,
                    segRect,
                    f.Active ? NotionTabEmptyActBg : NotionTabUnfInactBg,
                    f.Active ? NotionActiveHi : NotionTabUnfInactHi,
                    f.Active ? NotionActiveLo : NotionTabUnfInactLo,
                    bevel);
                var labelRect = new Rectangle(segRect.X + textPad, segRect.Y, Math.Max(1, segRect.Width - textPad * 2), segRect.Height);
                TextRenderer.DrawText(
                    g,
                    "<empty>",
                    _tabFont!,
                    labelRect,
                    f.Active ? Color.FromArgb(0xFF, 0xD8, 0xD8, 0xF0) : Color.FromArgb(0xFF, 0x78, 0x78, 0x8C),
                    NotionTabTextFlags);
            }
            else
            {
                int count = tabs.Count;
                int activeIdx = Math.Clamp(f.ActiveTab, 0, count - 1);
                int gap = count > 1 ? bevel : 0;
                int totalGaps = gap * (count - 1);
                float segW = Math.Max(12f, (w - totalGaps) / (float)count);

                for (int i = 0; i < count; i++)
                {
                    int sx = x0 + (int)Math.Round(i * (segW + gap));
                    int sxEnd = (i == count - 1) ? x1 : (x0 + (int)Math.Round(i * (segW + gap) + segW));
                    var segRect = new Rectangle(sx, y0, Math.Max(4, sxEnd - sx), stripH);
                    bool isSel = i == activeIdx;

                    Color bg, hi, lo, fg;
                    Font font;
                    if (f.Active && isSel)
                    {
                        bg = NotionActiveMid;
                        hi = NotionActiveHi;
                        lo = NotionActiveLo;
                        fg = Color.White;
                        font = _tabBoldFont!;
                    }
                    else if (f.Active)
                    {
                        bg = NotionTabActInactBg;
                        hi = NotionTabActInactHi;
                        lo = NotionTabActInactLo;
                        fg = Color.FromArgb(0xFF, 0xC8, 0xC8, 0xDC);
                        font = _tabFont!;
                    }
                    else if (isSel)
                    {
                        bg = NotionTabUnfActBg;
                        hi = NotionTabUnfActHi;
                        lo = NotionTabUnfActLo;
                        fg = Color.FromArgb(0xFF, 0xE0, 0xE0, 0xF0);
                        font = _tabFont!;
                    }
                    else
                    {
                        bg = NotionTabUnfInactBg;
                        hi = NotionTabUnfInactHi;
                        lo = NotionTabUnfInactLo;
                        fg = Color.FromArgb(0xFF, 0x8A, 0x8A, 0x9E);
                        font = _tabFont!;
                    }

                    DrawBeveledBox(g, segRect, bg, hi, lo, bevel);
                    if (f.TaggedTabs is not null && i < f.TaggedTabs.Count && f.TaggedTabs[i])
                    {
                        int inset = bevel + Math.Max(1, (int)Math.Round(1.5f * scale));
                        int arm = Math.Max(4, (int)Math.Round(6.0f * scale));
                        int stroke = Math.Max(1, (int)Math.Round(2.0f * scale));
                        if (segRect.Width > inset * 2 + arm && segRect.Height > inset + arm)
                        {
                            var markColor = (isSel || f.Active)
                                ? Color.White
                                : Color.FromArgb(0xFF, 0xD8, 0xD8, 0xF0);
                            using var markBrush = new SolidBrush(markColor);
                            g.FillRectangle(markBrush, segRect.Right - inset - arm, segRect.Top + inset, arm, stroke);
                            g.FillRectangle(markBrush, segRect.Right - inset - stroke, segRect.Top + inset, stroke, arm);
                        }
                    }
                    if (segRect.Width > textPad * 2 + 4)
                    {
                        var labelRect = new Rectangle(segRect.X + textPad, segRect.Y, segRect.Width - textPad * 2, segRect.Height);
                        TextRenderer.DrawText(g, tabs[i], font, labelRect, fg, NotionTabTextFlags);
                    }
                }
            }
        }
    }

    private static void DrawBeveledBox(Graphics g, Rectangle rect, Color? fill, Color hi, Color lo, int t)
    {
        if (rect.Width <= 0 || rect.Height <= 0) return;
        if (fill.HasValue)
        {
            using var fillBrush = new SolidBrush(fill.Value);
            g.FillRectangle(fillBrush, rect);
        }
        using var hiBrush = new SolidBrush(hi);
        using var loBrush = new SolidBrush(lo);
        g.FillRectangle(hiBrush, rect.X, rect.Y, rect.Width, Math.Min(t, rect.Height));
        g.FillRectangle(hiBrush, rect.X, rect.Y, Math.Min(t, rect.Width), rect.Height);
        g.FillRectangle(loBrush, rect.X, rect.Bottom - t, rect.Width, Math.Min(t, rect.Height));
        g.FillRectangle(loBrush, rect.Right - t, rect.Y, Math.Min(t, rect.Width), rect.Height);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _tabFont?.Dispose();
            _tabBoldFont?.Dispose();
        }
        base.Dispose(disposing);
    }
}
