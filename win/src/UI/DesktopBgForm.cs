using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text.Json;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.Graphics.Dwm;
using Windows.Win32.UI.WindowsAndMessaging;

namespace PhoenixWin.UI;

/// <summary>
/// Full-monitor borderless click-through desktop background pinned to HWND_BOTTOM.
/// Renders into a cached Format32bppPArgb off-screen Bitmap only when frame geometry,
/// tabs, gap, or bounds change so WM_PAINT expose events are sub-millisecond blits.
/// </summary>
public sealed class DesktopBgForm : Form
{
    private const int WmMouseActivate = 0x0021;
    private const int WmWindowPosChanging = 0x0046;
    private const int WmNcHitTest = 0x0084;
    private const int HtTransparent = -1;
    private const int HtClient = 1;
    private const int MaNoActivate = 3;

    public event Action<string>? HudClicked;
    private const uint SwpNoZOrder = 0x0004;
    private const uint SwpNoActivate = 0x0010;
    private static readonly nint HwndBottom = 1;

    private static readonly Color DesktopGreen = Color.FromArgb(0xFF, 0x5A, 0x8E, 0x3A);
    private static readonly SolidBrush ActiveInnerBrush = new(Color.FromArgb(0xAA, 0x34, 0x5F, 0x0C));
    private static readonly SolidBrush ActiveOuterBrush = new(Color.FromArgb(0xCC, 0x22, 0x22, 0x22));
    private static readonly SolidBrush NormalInnerBrush = new(Color.FromArgb(0xAA, 0x56, 0x56, 0x56));
    private static readonly SolidBrush NormalOuterBrush = new(Color.FromArgb(0xCC, 0x10, 0x10, 0x10));
    private static readonly SolidBrush UrgentInnerBrush = new(Color.FromArgb(0xDD, 0x78, 0x11, 0xA1));
    private static readonly SolidBrush UrgentOuterBrush = new(Color.FromArgb(0xEE, 0x9A, 0x65, 0xB0));

    // NotionWM look_newviolet HiDPI palette (used ONLY when mode == "notion")
    private static readonly Color NotionDesktopBg = Color.FromArgb(0xFF, 0x1C, 0x1C, 0x22);
    private static readonly SolidBrush NotionFrameBgBrush = new(Color.FromArgb(0xFF, 0x14, 0x14, 0x1A));
    private static readonly SolidBrush NotionActiveHiBrush = new(Color.FromArgb(0xFF, 0x99, 0x99, 0xCC));
    private static readonly SolidBrush NotionActiveMidBrush = new(Color.FromArgb(0xFF, 0x66, 0x66, 0x99));
    private static readonly SolidBrush NotionActiveLoBrush = new(Color.FromArgb(0xFF, 0x33, 0x33, 0x66));
    private static readonly SolidBrush NotionNormalHiBrush = new(Color.FromArgb(0xFF, 0x55, 0x55, 0x66));
    private static readonly SolidBrush NotionNormalLoBrush = new(Color.FromArgb(0xFF, 0x1E, 0x1E, 0x26));
    private static readonly SolidBrush NotionTabActInactBgBrush = new(Color.FromArgb(0xFF, 0x3F, 0x3F, 0x52));
    private static readonly SolidBrush NotionTabActInactHiBrush = new(Color.FromArgb(0xFF, 0x5C, 0x5C, 0x78));
    private static readonly SolidBrush NotionTabActInactLoBrush = new(Color.FromArgb(0xFF, 0x26, 0x26, 0x33));
    private static readonly SolidBrush NotionTabUnfActBgBrush = new(Color.FromArgb(0xFF, 0x46, 0x46, 0x5C));
    private static readonly SolidBrush NotionTabUnfActHiBrush = new(Color.FromArgb(0xFF, 0x66, 0x66, 0x80));
    private static readonly SolidBrush NotionTabUnfActLoBrush = new(Color.FromArgb(0xFF, 0x2A, 0x2A, 0x38));
    private static readonly SolidBrush NotionTabUnfInactBgBrush = new(Color.FromArgb(0xFF, 0x28, 0x28, 0x32));
    private static readonly SolidBrush NotionTabUnfInactHiBrush = new(Color.FromArgb(0xFF, 0x3E, 0x3E, 0x4E));
    private static readonly SolidBrush NotionTabUnfInactLoBrush = new(Color.FromArgb(0xFF, 0x18, 0x18, 0x20));
    private static readonly SolidBrush NotionTabEmptyActBgBrush = new(Color.FromArgb(0xFF, 0x48, 0x48, 0x6C));
    private static readonly SolidBrush NotionUrgentTabSelBgBrush = new(Color.FromArgb(0xFF, 0xB0, 0x30, 0x30));
    private static readonly SolidBrush NotionUrgentTabUnselBgBrush = new(Color.FromArgb(0xFF, 0x90, 0x10, 0x10));
    private static readonly SolidBrush NotionUrgentTabBorderBrush = new(Color.FromArgb(0xFF, 0xC0, 0x40, 0x40));
    private static readonly SolidBrush NotionMarkDimBrush = new(Color.FromArgb(0xFF, 0xD8, 0xD8, 0xF0));

    private static readonly Color NotionUrgentFg = Color.FromArgb(0xFF, 0xEE, 0xEE, 0xEE);

    private static readonly Color NotionEmptyActiveFg = Color.FromArgb(0xFF, 0xD8, 0xD8, 0xF0);
    private static readonly Color NotionEmptyNormalFg = Color.FromArgb(0xFF, 0x78, 0x78, 0x8C);
    private static readonly Color NotionTabActInactFg = Color.FromArgb(0xFF, 0xC8, 0xC8, 0xDC);
    private static readonly Color NotionTabUnfActFg = Color.FromArgb(0xFF, 0xE0, 0xE0, 0xF0);
    private static readonly Color NotionTabUnfInactFg = Color.FromArgb(0xFF, 0x8A, 0x8A, 0x9E);

    private const TextFormatFlags NotionTabTextFlags =
        TextFormatFlags.NoPrefix
        | TextFormatFlags.SingleLine
        | TextFormatFlags.VerticalCenter
        | TextFormatFlags.HorizontalCenter
        | TextFormatFlags.EndEllipsis;

    private LiveHudSnapshot? _snapshot;
    private Rectangle _targetBounds;
    private Bitmap? _backBuffer;
    private int _renderedDpi;
    private bool _bufferDirty = true;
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

        // Explicit _backBuffer handles double-buffering; omit OptimizedDoubleBuffer to avoid a 2nd full-screen buffer.
        SetStyle(
            ControlStyles.AllPaintingInWmPaint
            | ControlStyles.UserPaint
            | ControlStyles.Opaque,
            true);
        SetStyle(ControlStyles.OptimizedDoubleBuffer, false);
    }

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= (int)WINDOW_EX_STYLE.WS_EX_NOACTIVATE
                        | (int)WINDOW_EX_STYLE.WS_EX_TOOLWINDOW;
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

    public static Point UnpackScreenPoint(IntPtr lParam)
    {
        long raw = lParam.ToInt64();
        int sx = unchecked((short)(raw & 0xFFFF));
        int sy = unchecked((short)((raw >> 16) & 0xFFFF));
        return new Point(sx, sy);
    }

    public static (string FrameId, int TabIndex)? ResolveFrameHit(
        LiveHudSnapshot? snap,
        int width,
        int height,
        int dpi,
        Point pt)
    {
        if (snap is null || width <= 0 || height <= 0 || snap.Frames.Count == 0) return null;
        float scale = Math.Max(1.0f, dpi / 96.0f);
        int tabBarH = Math.Max(16, (int)Math.Round(snap.EffectiveTabBarHeight * scale));
        foreach (var f in snap.Frames)
        {
            int x0 = (int)Math.Round(f.X * width);
            int y0 = (int)Math.Round(f.Y * height);
            int x1 = (int)Math.Round((f.X + f.W) * width);
            int y1 = (int)Math.Round((f.Y + f.H) * height);
            if (pt.X < x0 || pt.X >= x1 || pt.Y < y0 || pt.Y >= y1) continue;
            int tabIdx = f.ActiveTab;
            if (snap.IsNotionMode && !snap.HideTilingHeaders && f.Tabs is { Count: > 0 } tabs && pt.Y < y0 + tabBarH)
            {
                int fw = Math.Max(1, x1 - x0);
                tabIdx = Math.Clamp((int)((pt.X - x0) * (long)tabs.Count / fw), 0, tabs.Count - 1);
            }
            return (f.Id, tabIdx);
        }
        return null;
    }

    private (string FrameId, int TabIndex)? ResolveFrameHit(Point pt)
        => ResolveFrameHit(_snapshot, Width, Height, DeviceDpi, pt);

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Button != MouseButtons.Left) return;
        var hit = ResolveFrameHit(e.Location);
        if (hit is null) return;
        string json = JsonSerializer.Serialize(new
        {
            kind = "tab",
            screen = _snapshot?.Screen ?? string.Empty,
            layer = "tile",
            frameId = hit.Value.FrameId,
            tabIndex = hit.Value.TabIndex,
        });
        HudClicked?.Invoke(json);
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WmNcHitTest)
        {
            var pt = PointToClient(UnpackScreenPoint(m.LParam));
            m.Result = ResolveFrameHit(pt) is not null ? (IntPtr)HtClient : (IntPtr)HtTransparent;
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
        _bufferDirty = true;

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
        int w = Width;
        int h = Height;
        if (w <= 0 || h <= 0) return;

        int dpi = DeviceDpi;
        if (_bufferDirty || _backBuffer is null || _backBuffer.Width != w || _backBuffer.Height != h || _renderedDpi != dpi)
        {
            RebuildBackBuffer(w, h, dpi);
        }

        if (_backBuffer is null) return;

        var clip = Rectangle.Intersect(e.ClipRectangle, new Rectangle(0, 0, w, h));
        if (clip.Width <= 0 || clip.Height <= 0)
        {
            clip = new Rectangle(0, 0, w, h);
        }

        e.Graphics.CompositingMode = CompositingMode.SourceCopy;
        e.Graphics.InterpolationMode = InterpolationMode.NearestNeighbor;
        e.Graphics.DrawImage(_backBuffer, clip, clip, GraphicsUnit.Pixel);
    }

    private void RebuildBackBuffer(int w, int h, int dpi)
    {
        if (_backBuffer is null || _backBuffer.Width != w || _backBuffer.Height != h)
        {
            _backBuffer?.Dispose();
            _backBuffer = new Bitmap(w, h, PixelFormat.Format32bppPArgb);
        }

        using var g = Graphics.FromImage(_backBuffer);
        g.CompositingMode = CompositingMode.SourceOver;
        g.SmoothingMode = SmoothingMode.None;

        var snap = _snapshot;
        if (snap is not null && snap.IsNotionMode)
        {
            PaintNotionLookNewviolet(g, w, h, dpi, snap);
        }
        else
        {
            PaintHerbstluftwm(g, w, h, dpi, snap);
        }

        _renderedDpi = dpi;
        _bufferDirty = false;
    }

    private static void PaintHerbstluftwm(Graphics g, int w, int h, int dpi, LiveHudSnapshot? snap)
    {
        g.Clear(DesktopGreen);

        if (snap is null || snap.Frames.Count == 0) return;

        float scale = Math.Max(1.0f, dpi / 96.0f);
        bool multiple = snap.Frames.Count > 1;
        float gap = (float)Math.Max(0.0, snap.Gap);
        float framePad = gap > 0f ? Math.Clamp(gap * 0.5f, 1.0f, 6.0f * scale) : 0f;

        int outerT = Math.Max(1, (int)Math.Round(1.0f * scale));
        int innerT = Math.Max(2, (int)Math.Round(5.0f * scale));

        // Draw unfocused frames first, active frame last so its rim stays on top.
        for (int pass = 0; pass < 2; pass++)
        {
            bool drawActive = pass == 1;
            foreach (var f in snap.Frames)
            {
                if (f.Active != drawActive) continue;

                // show_frame_decorations = focused_if_multiple:
                //   show = hasClients || (isFocused && !isRootFrame)
                bool show = f.Count > 0 || (f.Active && multiple);
                if (!show) continue;

                float fx = (float)f.X * w - framePad;
                float fy = (float)f.Y * h - framePad;
                float fw = (float)f.W * w + framePad * 2f;
                float fh = (float)f.H * h + framePad * 2f;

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
                fw = Math.Max(2f, Math.Min(w - fx, fw));
                fh = Math.Max(2f, Math.Min(h - fy, fh));

                int x0 = (int)Math.Round(fx);
                int y0 = (int)Math.Round(fy);
                int x1 = (int)Math.Round(fx + fw);
                int y1 = (int)Math.Round(fy + fh);

                if (f.Active)
                {
                    FillHollowRect(g, ActiveInnerBrush, x0 + outerT, y0 + outerT, x1 - outerT, y1 - outerT, innerT);
                    FillHollowRect(g, ActiveOuterBrush, x0, y0, x1, y1, outerT);
                }
                else if (f.Urgent)
                {
                    FillHollowRect(g, UrgentInnerBrush, x0 + outerT, y0 + outerT, x1 - outerT, y1 - outerT, innerT);
                    FillHollowRect(g, UrgentOuterBrush, x0, y0, x1, y1, outerT);
                }
                else
                {
                    FillHollowRect(g, NormalInnerBrush, x0 + outerT, y0 + outerT, x1 - outerT, y1 - outerT, innerT);
                    FillHollowRect(g, NormalOuterBrush, x0, y0, x1, y1, outerT);
                }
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

        if (topH > 0) g.FillRectangle(brush, x0, y0, w, topH);
        if (botH > 0) g.FillRectangle(brush, x0, botY, w, botH);

        int midY = y0 + topH;
        int midH = botY - midY;
        if (midH <= 0) return;

        int leftW = Math.Min(thickness, w);
        int rightX = Math.Max(x0 + leftW, x1 - thickness);
        int rightW = x1 - rightX;

        if (leftW > 0) g.FillRectangle(brush, x0, midY, leftW, midH);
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

    private void PaintNotionLookNewviolet(Graphics g, int width, int height, int dpi, LiveHudSnapshot snap)
    {
        g.Clear(NotionDesktopBg);
        if (snap.Frames.Count == 0) return;

        float scale = Math.Max(1.0f, dpi / 96.0f);
        EnsureTabFonts(scale);

        int bevel = Math.Max(1, (int)Math.Round(1.0f * scale));
        int tabBarH = Math.Max(16, (int)Math.Round(snap.EffectiveTabBarHeight * scale));
        int textPad = Math.Max(4, (int)Math.Round(6.0f * scale));
        int markInset = bevel + Math.Max(1, (int)Math.Round(1.5f * scale));
        int markArm = Math.Max(4, (int)Math.Round(6.0f * scale));
        int markStroke = Math.Max(1, (int)Math.Round(2.0f * scale));

        for (int pass = 0; pass < 2; pass++)
        {
            bool drawActive = pass == 1;
            foreach (var f in snap.Frames)
            {
                if (f.Active != drawActive) continue;

                int x0 = (int)Math.Round(f.X * width);
                int y0 = (int)Math.Round(f.Y * height);
                int x1 = (int)Math.Round((f.X + f.W) * width);
                int y1 = (int)Math.Round((f.Y + f.H) * height);
                int w = x1 - x0;
                int h = y1 - y0;
                if (w < 4 || h < 4) continue;

                // Client well background (visible when frame is empty)
                g.FillRectangle(NotionFrameBgBrush, x0, y0, w, h);

                // Outer beveled border around frame
                DrawBeveledBox(
                    g,
                    new Rectangle(x0, y0, w, h),
                    null,
                    f.Active ? NotionActiveHiBrush : NotionNormalHiBrush,
                    f.Active ? NotionActiveLoBrush : NotionNormalLoBrush,
                    bevel);

                // Hide tiling headers whenever floating windows / Scratchpad / overlay headers are visible
                if (snap.HideTilingHeaders) continue;

                int stripH = Math.Min(tabBarH, h);
                var tabs = f.Tabs;
                if (tabs is null || tabs.Count == 0)
                {
                    var segRect = new Rectangle(x0, y0, w, stripH);
                    DrawBeveledBox(
                        g,
                        segRect,
                        f.Active ? NotionTabEmptyActBgBrush : NotionTabUnfInactBgBrush,
                        f.Active ? NotionActiveHiBrush : NotionTabUnfInactHiBrush,
                        f.Active ? NotionActiveLoBrush : NotionTabUnfInactLoBrush,
                        bevel);
                    var labelRect = new Rectangle(segRect.X + textPad, segRect.Y, Math.Max(1, segRect.Width - textPad * 2), segRect.Height);
                    TextRenderer.DrawText(
                        g,
                        "<empty>",
                        _tabFont!,
                        labelRect,
                        f.Active ? NotionEmptyActiveFg : NotionEmptyNormalFg,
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
                        bool isUrgent = f.UrgentTabs is not null && i < f.UrgentTabs.Count && f.UrgentTabs[i];

                        Brush bgBrush, hiBrush, loBrush;
                        Color fg;
                        Font font;
                        if (isUrgent)
                        {
                            bgBrush = isSel ? NotionUrgentTabSelBgBrush : NotionUrgentTabUnselBgBrush;
                            hiBrush = NotionUrgentTabBorderBrush;
                            loBrush = NotionUrgentTabBorderBrush;
                            fg = isSel ? Color.White : NotionUrgentFg;
                            font = isSel ? _tabBoldFont! : _tabFont!;
                        }
                        else if (f.Active && isSel)
                        {
                            bgBrush = NotionActiveMidBrush;
                            hiBrush = NotionActiveHiBrush;
                            loBrush = NotionActiveLoBrush;
                            fg = Color.White;
                            font = _tabBoldFont!;
                        }
                        else if (f.Active)
                        {
                            bgBrush = NotionTabActInactBgBrush;
                            hiBrush = NotionTabActInactHiBrush;
                            loBrush = NotionTabActInactLoBrush;
                            fg = NotionTabActInactFg;
                            font = _tabFont!;
                        }
                        else if (isSel)
                        {
                            bgBrush = NotionTabUnfActBgBrush;
                            hiBrush = NotionTabUnfActHiBrush;
                            loBrush = NotionTabUnfActLoBrush;
                            fg = NotionTabUnfActFg;
                            font = _tabFont!;
                        }
                        else
                        {
                            bgBrush = NotionTabUnfInactBgBrush;
                            hiBrush = NotionTabUnfInactHiBrush;
                            loBrush = NotionTabUnfInactLoBrush;
                            fg = NotionTabUnfInactFg;
                            font = _tabFont!;
                        }

                        DrawBeveledBox(g, segRect, bgBrush, hiBrush, loBrush, bevel);
                        if (f.TaggedTabs is not null && i < f.TaggedTabs.Count && f.TaggedTabs[i])
                        {
                            if (segRect.Width > markInset * 2 + markArm && segRect.Height > markInset + markArm)
                            {
                                var markBrush = (isSel || f.Active) ? Brushes.White : NotionMarkDimBrush;
                                g.FillRectangle(markBrush, segRect.Right - markInset - markArm, segRect.Top + markInset, markArm, markStroke);
                                g.FillRectangle(markBrush, segRect.Right - markInset - markStroke, segRect.Top + markInset, markStroke, markArm);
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
    }

    private static void DrawBeveledBox(Graphics g, Rectangle rect, Brush? fillBrush, Brush hiBrush, Brush loBrush, int t)
    {
        if (rect.Width <= 0 || rect.Height <= 0) return;
        if (fillBrush is not null)
        {
            g.FillRectangle(fillBrush, rect);
        }
        g.FillRectangle(hiBrush, rect.X, rect.Y, rect.Width, Math.Min(t, rect.Height));
        g.FillRectangle(hiBrush, rect.X, rect.Y, Math.Min(t, rect.Width), rect.Height);
        g.FillRectangle(loBrush, rect.X, rect.Bottom - t, rect.Width, Math.Min(t, rect.Height));
        g.FillRectangle(loBrush, rect.Right - t, rect.Y, Math.Min(t, rect.Width), rect.Height);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _backBuffer?.Dispose();
            _backBuffer = null;
            _tabFont?.Dispose();
            _tabBoldFont?.Dispose();
        }
        base.Dispose(disposing);
    }
}
