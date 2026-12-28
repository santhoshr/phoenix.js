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

    private static readonly Color WallpaperKeyColor = Color.FromArgb(0xFF, 0xFF, 0x00, 0xFF);

    private static Color DesktopGreen = Color.FromArgb(0xFF, 0x5A, 0x8E, 0x3A);
    private static readonly SolidBrush ActiveInnerBrush = new(Color.FromArgb(0xFF, 0x41, 0x6F, 0x1B));
    private static readonly SolidBrush ActiveOuterBrush = new(Color.FromArgb(0xFF, 0x2D, 0x38, 0x27));
    private static readonly SolidBrush NormalInnerBrush = new(Color.FromArgb(0xFF, 0x57, 0x69, 0x4D));
    private static readonly SolidBrush NormalOuterBrush = new(Color.FromArgb(0xFF, 0x1F, 0x29, 0x18));
    private static readonly SolidBrush UrgentInnerBrush = new(Color.FromArgb(0xFF, 0x74, 0x22, 0x93));
    private static readonly SolidBrush UrgentOuterBrush = new(Color.FromArgb(0xFF, 0x96, 0x68, 0xA8));

    // herbstluftwm share/autostart client decoration & tabbed_max title bar palette
    private static readonly SolidBrush HlwmDecActiveBgBrush = new(Color.FromArgb(0xFF, 0x34, 0x5F, 0x0C));
    private static readonly SolidBrush HlwmDecActiveOuterBrush = new(Color.FromArgb(0xFF, 0x78, 0x91, 0x61));
    private static readonly SolidBrush HlwmDecActTabBgBrush = new(Color.FromArgb(0xFF, 0x2B, 0x4F, 0x0A));
    private static readonly SolidBrush HlwmDecActTabOuterBrush = new(Color.FromArgb(0xFF, 0x6C, 0x82, 0x57));
    private static readonly SolidBrush HlwmDecNormalBgBrush = new(Color.FromArgb(0xFF, 0x32, 0x32, 0x32));
    private static readonly SolidBrush HlwmDecNormalOuterBrush = new(Color.FromArgb(0xFF, 0x60, 0x60, 0x60));
    private static readonly SolidBrush HlwmDecNormTabBgBrush = new(Color.FromArgb(0xFF, 0x1F, 0x1F, 0x1F));
    private static readonly SolidBrush HlwmDecUrgentBgBrush = new(Color.FromArgb(0xFF, 0x78, 0x11, 0xA1));
    private static readonly SolidBrush HlwmDecUrgentOuterBrush = new(Color.FromArgb(0xFF, 0x9A, 0x65, 0xB0));
    private static readonly SolidBrush HlwmDecMarkDimBrush = new(Color.FromArgb(0xFF, 0x9C, 0xA6, 0x68));
    private static Color HlwmDecActTabFg = Color.FromArgb(0xFF, 0xAB, 0xAB, 0xAB);
    private static Color HlwmDecNormalFg = Color.FromArgb(0xFF, 0x89, 0x89, 0x89);

    private const TextFormatFlags HlwmTabTextFlags =
        TextFormatFlags.NoPrefix
        | TextFormatFlags.SingleLine
        | TextFormatFlags.VerticalCenter
        | TextFormatFlags.Left
        | TextFormatFlags.EndEllipsis;

    // NotionWM look_* HiDPI palette (used ONLY when mode == "notion")
    private static Color NotionDesktopBg = Color.FromArgb(0xFF, 0x1C, 0x1C, 0x22);
    private static readonly SolidBrush NotionBarBgBrush = new(Color.FromArgb(0xFF, 0x1C, 0x1C, 0x22));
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
    private static Color NotionActiveFg = Color.White;
    private static Color NotionTabActInactFg = Color.FromArgb(0xFF, 0xC8, 0xC8, 0xDC);
    private static Color NotionTabUnfActFg = Color.FromArgb(0xFF, 0xE0, 0xE0, 0xF0);
    private static Color NotionTabUnfInactFg = Color.FromArgb(0xFF, 0x8A, 0x8A, 0x9E);

    private static string _lastAppliedThemeKey = string.Empty;

    public static void ApplyTheme(LiveHudSnapshot snap)
    {
        string key = $"{(snap.IsNotionMode ? "n" : "h")}:{snap.Theme?.Name ?? snap.ThemeName}";
        if (string.Equals(key, _lastAppliedThemeKey, StringComparison.Ordinal)) return;
        _lastAppliedThemeKey = key;
        var t = snap.Theme;
        if (snap.IsNotionMode)
        {
            NotionDesktopBg = LiveHudTheme.ParseHex(t?.DesktopBg, Color.FromArgb(0xFF, 0x1C, 0x1C, 0x22));
            NotionBarBgBrush.Color = LiveHudTheme.ParseHex(t?.BarBg, Color.FromArgb(0xFF, 0x1C, 0x1C, 0x22));
            NotionFrameBgBrush.Color = LiveHudTheme.ParseHex(t?.FrameBg, Color.FromArgb(0xFF, 0x14, 0x14, 0x1A));
            NotionActiveHiBrush.Color = LiveHudTheme.ParseHex(t?.ActiveHi, Color.FromArgb(0xFF, 0x99, 0x99, 0xCC));
            NotionActiveMidBrush.Color = LiveHudTheme.ParseHex(t?.ActiveMid, Color.FromArgb(0xFF, 0x66, 0x66, 0x99));
            NotionActiveLoBrush.Color = LiveHudTheme.ParseHex(t?.ActiveLo, Color.FromArgb(0xFF, 0x33, 0x33, 0x66));
            NotionActiveFg = LiveHudTheme.ParseHex(t?.ActiveFg, Color.White);
            NotionNormalHiBrush.Color = LiveHudTheme.ParseHex(t?.NormalHi, Color.FromArgb(0xFF, 0x55, 0x55, 0x66));
            NotionNormalLoBrush.Color = LiveHudTheme.ParseHex(t?.NormalLo, Color.FromArgb(0xFF, 0x1E, 0x1E, 0x26));
            NotionTabActInactBgBrush.Color = LiveHudTheme.ParseHex(t?.TabActInactBg, Color.FromArgb(0xFF, 0x3F, 0x3F, 0x52));
            NotionTabActInactHiBrush.Color = LiveHudTheme.ParseHex(t?.TabActInactHi, Color.FromArgb(0xFF, 0x5C, 0x5C, 0x78));
            NotionTabActInactLoBrush.Color = LiveHudTheme.ParseHex(t?.TabActInactLo, Color.FromArgb(0xFF, 0x26, 0x26, 0x33));
            NotionTabActInactFg = LiveHudTheme.ParseHex(t?.TabActInactFg, Color.FromArgb(0xFF, 0xC8, 0xC8, 0xDC));
            NotionTabUnfActBgBrush.Color = LiveHudTheme.ParseHex(t?.TabUnfActBg, Color.FromArgb(0xFF, 0x46, 0x46, 0x5C));
            NotionTabUnfActHiBrush.Color = LiveHudTheme.ParseHex(t?.TabUnfActHi, Color.FromArgb(0xFF, 0x66, 0x66, 0x80));
            NotionTabUnfActLoBrush.Color = LiveHudTheme.ParseHex(t?.TabUnfActLo, Color.FromArgb(0xFF, 0x2A, 0x2A, 0x38));
            NotionTabUnfActFg = LiveHudTheme.ParseHex(t?.TabUnfActFg, Color.FromArgb(0xFF, 0xE0, 0xE0, 0xF0));
            NotionTabUnfInactBgBrush.Color = LiveHudTheme.ParseHex(t?.TabUnfInactBg, Color.FromArgb(0xFF, 0x28, 0x28, 0x32));
            NotionTabUnfInactHiBrush.Color = LiveHudTheme.ParseHex(t?.TabUnfInactHi, Color.FromArgb(0xFF, 0x3E, 0x3E, 0x4E));
            NotionTabUnfInactLoBrush.Color = LiveHudTheme.ParseHex(t?.TabUnfInactLo, Color.FromArgb(0xFF, 0x18, 0x18, 0x20));
            NotionTabUnfInactFg = LiveHudTheme.ParseHex(t?.TabUnfInactFg, Color.FromArgb(0xFF, 0x8A, 0x8A, 0x9E));
            NotionTabEmptyActBgBrush.Color = LiveHudTheme.ParseHex(t?.TabEmptyActBg, Color.FromArgb(0xFF, 0x48, 0x48, 0x6C));
            NotionUrgentTabSelBgBrush.Color = LiveHudTheme.ParseHex(t?.UrgentTabSelBg, Color.FromArgb(0xFF, 0xB0, 0x30, 0x30));
            NotionUrgentTabUnselBgBrush.Color = LiveHudTheme.ParseHex(t?.UrgentTabUnselBg, Color.FromArgb(0xFF, 0x90, 0x10, 0x10));
            NotionUrgentTabBorderBrush.Color = LiveHudTheme.ParseHex(t?.UrgentTabBorder, Color.FromArgb(0xFF, 0xC0, 0x40, 0x40));
        }
        else
        {
            DesktopGreen = LiveHudTheme.ParseHex(t?.DesktopBg, Color.FromArgb(0xFF, 0x5A, 0x8E, 0x3A));
            ActiveInnerBrush.Color = LiveHudTheme.ParseHex(t?.InnerActive, Color.FromArgb(0xFF, 0x41, 0x6F, 0x1B));
            ActiveOuterBrush.Color = LiveHudTheme.ParseHex(t?.OuterActive, Color.FromArgb(0xFF, 0x2D, 0x38, 0x27));
            NormalInnerBrush.Color = LiveHudTheme.ParseHex(t?.InnerNormal, Color.FromArgb(0xFF, 0x57, 0x69, 0x4D));
            NormalOuterBrush.Color = LiveHudTheme.ParseHex(t?.OuterNormal, Color.FromArgb(0xFF, 0x1F, 0x29, 0x18));
            UrgentInnerBrush.Color = LiveHudTheme.ParseHex(t?.InnerUrgent, Color.FromArgb(0xFF, 0x74, 0x22, 0x93));
            UrgentOuterBrush.Color = LiveHudTheme.ParseHex(t?.OuterUrgent, Color.FromArgb(0xFF, 0x96, 0x68, 0xA8));
            HlwmDecActiveBgBrush.Color = LiveHudTheme.ParseHex(t?.DecActiveBg, Color.FromArgb(0xFF, 0x34, 0x5F, 0x0C));
            HlwmDecActiveOuterBrush.Color = LiveHudTheme.ParseHex(t?.DecActiveOuter, Color.FromArgb(0xFF, 0x78, 0x91, 0x61));
            HlwmDecActTabBgBrush.Color = LiveHudTheme.ParseHex(t?.DecActTabBg, Color.FromArgb(0xFF, 0x2B, 0x4F, 0x0A));
            HlwmDecActTabOuterBrush.Color = LiveHudTheme.ParseHex(t?.DecActTabOuter, Color.FromArgb(0xFF, 0x6C, 0x82, 0x57));
            HlwmDecNormalBgBrush.Color = LiveHudTheme.ParseHex(t?.DecNormalBg, Color.FromArgb(0xFF, 0x32, 0x32, 0x32));
            HlwmDecNormalOuterBrush.Color = LiveHudTheme.ParseHex(t?.DecNormalOuter, Color.FromArgb(0xFF, 0x60, 0x60, 0x60));
            HlwmDecNormTabBgBrush.Color = LiveHudTheme.ParseHex(t?.DecNormTabBg, Color.FromArgb(0xFF, 0x1F, 0x1F, 0x1F));
            HlwmDecUrgentBgBrush.Color = LiveHudTheme.ParseHex(t?.DecUrgentBg, Color.FromArgb(0xFF, 0x78, 0x11, 0xA1));
            HlwmDecUrgentOuterBrush.Color = LiveHudTheme.ParseHex(t?.DecUrgentOuter, Color.FromArgb(0xFF, 0x9A, 0x65, 0xB0));
            HlwmDecMarkDimBrush.Color = LiveHudTheme.ParseHex(t?.DecMarkDim, Color.FromArgb(0xFF, 0x9C, 0xA6, 0x68));
            HlwmDecActTabFg = LiveHudTheme.ParseHex(t?.DecActTabFg, Color.FromArgb(0xFF, 0xAB, 0xAB, 0xAB));
            HlwmDecNormalFg = LiveHudTheme.ParseHex(t?.DecNormalFg, Color.FromArgb(0xFF, 0x89, 0x89, 0x89));
        }
    }

    private const TextFormatFlags NotionTabTextFlags =
        TextFormatFlags.NoPrefix
        | TextFormatFlags.SingleLine
        | TextFormatFlags.VerticalCenter
        | TextFormatFlags.HorizontalCenter
        | TextFormatFlags.EndEllipsis;

    private LiveHudSnapshot? _snapshot;
    private Rectangle _targetBounds;
    private BufferedGraphics? _backBuffer;
    private int _bufferWidth;
    private int _bufferHeight;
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
        TabDragCoordinator.Register(this);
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

    private static (Rectangle BandRect, List<Rectangle> TabRects, bool Muted) ComputeMsplitStripLayout(
        LiveHudFrame f,
        LiveHudSnapshot snap,
        int x0,
        int y0,
        int w,
        int h,
        float scale,
        Font? font,
        Font? boldFont)
    {
        int bevel = Math.Max(1, (int)Math.Round(1.0f * scale));
        int hdrTop = (snap.Pad is not null && snap.Pad.HeaderTop > 0) ? (int)Math.Ceiling(snap.Pad.HeaderTop * scale) : 0;
        int hdrBottom = (snap.Pad is not null && snap.Pad.HeaderBottom > 0) ? (int)Math.Ceiling(snap.Pad.HeaderBottom * scale) : 0;
        int rowH = Math.Max(16, (int)Math.Ceiling(18.0f * scale));
        int bandH = Math.Min(h, rowH + hdrTop + hdrBottom);
        int contentY = y0 + Math.Min(hdrTop, bandH);
        int contentH = Math.Max(1, Math.Min(rowH, bandH - Math.Min(hdrTop, bandH)));
        bool muted = !string.Equals(snap.BaseHeaderType, "top_bar_active", StringComparison.OrdinalIgnoreCase)
            && snap.FloatingBars.Any(b => b.Active);
        var tabs = f.Tabs;
        int count = (tabs is not null && tabs.Count > 0) ? tabs.Count : 1;
        int sel = (tabs is not null && tabs.Count > 0) ? Math.Clamp(f.ActiveTab, 0, tabs.Count - 1) : -1;
        int segGap = count > 1 ? bevel : 0;
        var widths = new float[count];
        float rawSum = 0f;
        for (int i = 0; i < count; i++)
        {
            string raw = (tabs is not null && tabs.Count > 0) ? tabs[i] : "<empty>";
            Font? useFont = (i == sel && !muted && f.Active) ? boldFont : font;
            float measured = useFont is not null
                ? TextRenderer.MeasureText(raw, useFont, new Size(int.MaxValue, int.MaxValue), TextFormatFlags.NoPadding).Width
                : raw.Length * 7.0f * scale;
            float tw = Math.Clamp(measured + 24.0f * scale, 96.0f * scale, 220.0f * scale);
            widths[i] = tw;
            rawSum += tw;
        }
        int totalGap = segGap * Math.Max(0, count - 1);
        float scaleDown = rawSum + totalGap > w ? Math.Max(0.1f, (w - totalGap) / Math.Max(1.0f, rawSum)) : 1.0f;
        int drawnW = Math.Min(w, (int)Math.Round(rawSum * scaleDown) + totalGap);
        int startX = string.Equals(snap.BaseHeaderType, "top_bar_active", StringComparison.OrdinalIgnoreCase)
            ? x0 + Math.Max(0, (w - drawnW) / 2)
            : x0;
        int gx = startX;
        var rects = new List<Rectangle>(count);
        for (int i = 0; i < count; i++)
        {
            int tw = (int)Math.Round(widths[i] * scaleDown);
            int rw = Math.Max(4, Math.Min(tw, x0 + w - gx));
            rects.Add(new Rectangle(gx, contentY, rw, contentH));
            gx += tw + (i < count - 1 ? segGap : 0);
        }
        return (new Rectangle(x0, y0, w, bandH), rects, muted);
    }

    public static (string FrameId, int TabIndex, bool OnTabStrip, bool HasTabs)? ResolveFrameHitDetailed(
        LiveHudSnapshot? snap,
        int width,
        int height,
        int dpi,
        Point pt)
    {
        if (snap is null || width <= 0 || height <= 0 || snap.Frames.Count == 0) return null;
        float scale = Math.Max(1.0f, dpi / 96.0f);
        int tabBarH = Math.Max(16, (int)Math.Round(snap.EffectiveTabBarHeight * scale));

        if (!snap.IsNotionMode && snap.TitleBars.Count > 0)
        {
            for (int bi = snap.TitleBars.Count - 1; bi >= 0; bi--)
            {
                var tb = snap.TitleBars[bi];
                int bx0 = (int)Math.Round(tb.X * width);
                int by0 = (int)Math.Round(tb.Y * height);
                int bx1 = (int)Math.Round((tb.X + tb.W) * width);
                int by1 = (int)Math.Round((tb.Y + tb.H) * height);
                if (pt.X >= bx0 && pt.X < bx1 && pt.Y >= by0 && pt.Y < by1)
                {
                    var matchedFrame = snap.Frames.FirstOrDefault(f => f.Id == tb.FrameId);
                    if (matchedFrame is not null)
                    {
                        int count = tb.Tabs is { Count: > 0 } ? tb.Tabs.Count : 1;
                        int bw = Math.Max(1, bx1 - bx0);
                        int segIdx = Math.Clamp((int)((pt.X - bx0) * (long)count / bw), 0, count - 1);
                        int realIdx = (tb.TabIndices is not null && segIdx < tb.TabIndices.Count)
                            ? tb.TabIndices[segIdx]
                            : segIdx;
                        bool hasTabs = matchedFrame.Count > 0 || (tb.Tabs is { Count: > 0 });
                        return (matchedFrame.Id, realIdx, true, hasTabs);
                    }
                }
            }

            for (int bi = snap.TitleBars.Count - 1; bi >= 0; bi--)
            {
                var tb = snap.TitleBars[bi];
                int tx0 = (int)Math.Round(tb.ResolvedTileX * width);
                int ty0 = (int)Math.Round(tb.ResolvedTileY * height);
                int tx1 = (int)Math.Round((tb.ResolvedTileX + tb.ResolvedTileW) * width);
                int ty1 = (int)Math.Round((tb.ResolvedTileY + tb.ResolvedTileH) * height);
                if (pt.X >= tx0 && pt.X < tx1 && pt.Y >= ty0 && pt.Y < ty1)
                {
                    var matchedFrame = snap.Frames.FirstOrDefault(f => f.Id == tb.FrameId);
                    if (matchedFrame is not null)
                    {
                        int activeSeg = tb.TabIndices is { Count: > 0 }
                            ? Math.Clamp(tb.ActiveTab, 0, tb.TabIndices.Count - 1)
                            : 0;
                        int realIdx = (tb.TabIndices is { Count: > 0 } && activeSeg < tb.TabIndices.Count)
                            ? tb.TabIndices[activeSeg]
                            : matchedFrame.ActiveTab;
                        bool multiTile = snap.TitleBars.Any(x => !ReferenceEquals(x, tb) && x.FrameId == tb.FrameId);
                        bool hasTabs = matchedFrame.Count > 0 || (tb.Tabs is { Count: > 0 });
                        return (matchedFrame.Id, realIdx, multiTile, hasTabs);
                    }
                }
            }
        }

        foreach (var f in snap.Frames)
        {
            int x0 = (int)Math.Round(f.X * width);
            int y0 = (int)Math.Round(f.Y * height);
            int x1 = (int)Math.Round((f.X + f.W) * width);
            int y1 = (int)Math.Round((f.Y + f.H) * height);
            if (pt.X < x0 || pt.X >= x1 || pt.Y < y0 || pt.Y >= y1) continue;
            int tabIdx = f.ActiveTab;
            bool onStrip = false;
            if (snap.IsNotionMode && !snap.ShouldSkipFrameHeaderStrip(f) && f.Tabs is { Count: > 0 } tabs)
            {
                if (snap.IsMsplitHeader && !f.IsTopRow)
                {
                    var layout = ComputeMsplitStripLayout(f, snap, x0, y0, x1 - x0, y1 - y0, scale, null, null);
                    for (int i = 0; i < layout.TabRects.Count && i < tabs.Count; i++)
                    {
                        if (layout.TabRects[i].Contains(pt))
                        {
                            tabIdx = i;
                            onStrip = true;
                            break;
                        }
                    }
                }
                else if (pt.Y < y0 + tabBarH)
                {
                    int fw = Math.Max(1, x1 - x0);
                    tabIdx = Math.Clamp((int)((pt.X - x0) * (long)tabs.Count / fw), 0, tabs.Count - 1);
                    onStrip = true;
                }
            }
            bool hasTabs = f.Count > 0 || (f.Tabs is { Count: > 0 });
            return (f.Id, tabIdx, onStrip, hasTabs);
        }
        return null;
    }

    public static (string FrameId, int TabIndex)? ResolveFrameHit(
        LiveHudSnapshot? snap,
        int width,
        int height,
        int dpi,
        Point pt)
    {
        var hit = ResolveFrameHitDetailed(snap, width, height, dpi, pt);
        return hit is null ? null : (hit.Value.FrameId, hit.Value.TabIndex);
    }

    private (string FrameId, int TabIndex, bool OnTabStrip, bool HasTabs)? ResolveFrameHitDetailed(Point pt)
        => ResolveFrameHitDetailed(_snapshot, Width, Height, DeviceDpi, pt);

    private (string FrameId, int TabIndex)? ResolveFrameHit(Point pt)
        => ResolveFrameHit(_snapshot, Width, Height, DeviceDpi, pt);

    internal object? DropTargetAt(Point pt, bool forceFloat)
    {
        if (Width <= 0 || Height <= 0) return null;
        double nx = Math.Clamp(pt.X / (double)Width, 0.0, 1.0);
        double ny = Math.Clamp(pt.Y / (double)Height, 0.0, 1.0);
        if (forceFloat)
        {
            return new { kind = "point", nx, ny };
        }
        var hit = ResolveFrameHitDetailed(pt);
        if (hit is not null)
        {
            if (hit.Value.OnTabStrip)
            {
                return new
                {
                    kind = "tab",
                    layer = "tile",
                    frameId = hit.Value.FrameId,
                    tabIndex = hit.Value.TabIndex,
                    nx,
                    ny,
                };
            }
            return new
            {
                kind = "tab",
                layer = "tile",
                frameId = hit.Value.FrameId,
                nx,
                ny,
            };
        }
        return new { kind = "point", nx, ny };
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Button != MouseButtons.Left) return;
        var hit = ResolveFrameHitDetailed(e.Location);
        if (hit is null) return;
        string screenId = _snapshot?.Screen ?? string.Empty;
        string clickJson = JsonSerializer.Serialize(new
        {
            kind = "tab",
            screen = screenId,
            layer = "tile",
            frameId = hit.Value.FrameId,
            tabIndex = hit.Value.TabIndex,
        });
        if (!hit.Value.HasTabs)
        {
            HudClicked?.Invoke(clickJson);
            return;
        }
        string tabLabel = "Window";
        if (_snapshot?.Frames is { } frames)
        {
            var matched = frames.FirstOrDefault(f => f.Id == hit.Value.FrameId);
            if (matched is not null)
            {
                if (matched.Tabs is { Count: > 0 } mt && hit.Value.TabIndex >= 0 && hit.Value.TabIndex < mt.Count)
                    tabLabel = mt[hit.Value.TabIndex] ?? matched.Id;
                else if (!string.IsNullOrWhiteSpace(matched.Title))
                    tabLabel = matched.Title;
                else
                    tabLabel = matched.Id;
            }
        }
        var src = new TabDragSource(
            screenId,
            "tile",
            hit.Value.FrameId,
            null,
            hit.Value.TabIndex,
            tabLabel,
            _snapshot?.IsNotionMode ?? false);
        TabDragCoordinator.BeginDrag(
            this,
            src,
            clickJson,
            Cursor.Position,
            DeviceDpi,
            json => HudClicked?.Invoke(json));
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

        var wantKey = snapshot.BgWallpaper ? WallpaperKeyColor : Color.Empty;
        var wantBg = snapshot.BgWallpaper ? WallpaperKeyColor : (snapshot.IsNotionMode ? NotionDesktopBg : DesktopGreen);
        if (TransparencyKey != wantKey) TransparencyKey = wantKey;
        if (BackColor != wantBg) BackColor = wantBg;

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
        if (_bufferDirty || _backBuffer is null || _bufferWidth != w || _bufferHeight != h || _renderedDpi != dpi)
        {
            RebuildBackBuffer(e.Graphics, w, h, dpi);
        }

        _backBuffer?.Render(e.Graphics);
    }

    private void RebuildBackBuffer(Graphics targetGraphics, int w, int h, int dpi)
    {
        if (_backBuffer is null || _bufferWidth != w || _bufferHeight != h)
        {
            _backBuffer?.Dispose();
            _backBuffer = BufferedGraphicsManager.Current.Allocate(targetGraphics, new Rectangle(0, 0, w, h));
            _bufferWidth = w;
            _bufferHeight = h;
        }

        var g = _backBuffer.Graphics;
        g.CompositingMode = CompositingMode.SourceCopy;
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

    private void PaintHerbstluftwm(Graphics g, int w, int h, int dpi, LiveHudSnapshot? snap)
    {
        g.Clear(snap is not null && snap.BgWallpaper ? WallpaperKeyColor : DesktopGreen);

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

        if (snap.TitleBars.Count > 0)
        {
            PaintHlwmTitleBars(g, w, h, scale, snap);
        }
    }

    private void PaintHlwmTitleBars(Graphics g, int width, int height, float scale, LiveHudSnapshot snap)
    {
        EnsureTabFonts(scale);
        int borderT = Math.Max(1, (int)Math.Round(1.0f * scale));
        int textPad = Math.Max(4, (int)Math.Round(7.0f * scale));
        int markInset = borderT + Math.Max(1, (int)Math.Round(1.5f * scale));
        int markArm = Math.Max(4, (int)Math.Round(6.0f * scale));
        int markStroke = Math.Max(1, (int)Math.Round(2.0f * scale));

        for (int pass = 0; pass < 2; pass++)
        {
            bool drawActive = pass == 1;
            foreach (var tb in snap.TitleBars)
            {
                if (tb.Active != drawActive) continue;
                var tabs = tb.Tabs;
                if (tabs is null || tabs.Count == 0) continue;

                int x0 = (int)Math.Round(tb.X * width);
                int y0 = (int)Math.Round(tb.Y * height);
                int x1 = (int)Math.Round((tb.X + tb.W) * width);
                int y1 = (int)Math.Round((tb.Y + tb.H) * height);
                int fw = x1 - x0;
                int fh = y1 - y0;
                if (fw < 8 || fh < 8) continue;

                int count = tabs.Count;
                int activeIdx = Math.Clamp(tb.ActiveTab, 0, count - 1);
                float segW = fw / (float)count;
                Brush bottomSchemeOuter = tb.Active ? HlwmDecActiveOuterBrush : HlwmDecNormalOuterBrush;

                for (int i = 0; i < count; i++)
                {
                    int sx = x0 + (int)Math.Round(i * segW);
                    int sxEnd = (i == count - 1) ? x1 : (x0 + (int)Math.Round((i + 1) * segW));
                    var segRect = new Rectangle(sx, y0, Math.Max(4, sxEnd - sx), fh);
                    bool isSel = i == activeIdx;
                    bool isUrgent = tb.UrgentTabs is not null && i < tb.UrgentTabs.Count && tb.UrgentTabs[i];
                    bool isTagged = tb.TaggedTabs is not null && i < tb.TaggedTabs.Count && tb.TaggedTabs[i];
                    bool isPseudo = tb.PseudoTabs is not null && i < tb.PseudoTabs.Count && tb.PseudoTabs[i];

                    Brush bgBrush, outerBrush;
                    Color fg;
                    Font font;
                    if (isUrgent)
                    {
                        bgBrush = HlwmDecUrgentBgBrush;
                        outerBrush = HlwmDecUrgentOuterBrush;
                        fg = Color.White;
                        font = isSel ? _tabBoldFont! : _tabFont!;
                    }
                    else if (tb.Active && isSel)
                    {
                        bgBrush = HlwmDecActiveBgBrush;
                        outerBrush = HlwmDecActiveOuterBrush;
                        fg = Color.White;
                        font = _tabBoldFont!;
                    }
                    else if (tb.Active)
                    {
                        bgBrush = HlwmDecActTabBgBrush;
                        outerBrush = HlwmDecActTabOuterBrush;
                        fg = HlwmDecActTabFg;
                        font = _tabFont!;
                    }
                    else if (isSel)
                    {
                        bgBrush = HlwmDecNormalBgBrush;
                        outerBrush = HlwmDecNormalOuterBrush;
                        fg = HlwmDecNormalFg;
                        font = _tabFont!;
                    }
                    else
                    {
                        bgBrush = HlwmDecNormTabBgBrush;
                        outerBrush = HlwmDecNormalOuterBrush;
                        fg = HlwmDecNormalFg;
                        font = _tabFont!;
                    }

                    g.FillRectangle(bgBrush, segRect);
                    g.FillRectangle(outerBrush, segRect.X, segRect.Y, segRect.Width, Math.Min(borderT, segRect.Height));
                    g.FillRectangle(outerBrush, segRect.X, segRect.Y, Math.Min(borderT, segRect.Width), segRect.Height);
                    g.FillRectangle(outerBrush, segRect.Right - borderT, segRect.Y, Math.Min(borderT, segRect.Width), segRect.Height);
                    if (!isSel)
                    {
                        var botBrush = isUrgent ? HlwmDecUrgentOuterBrush : bottomSchemeOuter;
                        g.FillRectangle(botBrush, segRect.X, segRect.Bottom - borderT, segRect.Width, Math.Min(borderT, segRect.Height));
                    }

                    if (isTagged && segRect.Width > markInset * 2 + markArm && segRect.Height > markInset + markArm)
                    {
                        var markBrush = (tb.Active || isSel) ? Brushes.White : HlwmDecMarkDimBrush;
                        g.FillRectangle(markBrush, segRect.Right - markInset - markArm, segRect.Top + markInset, markArm, markStroke);
                        g.FillRectangle(markBrush, segRect.Right - markInset - markStroke, segRect.Top + markInset, markStroke, markArm);
                    }

                    if (segRect.Width > textPad * 2 + 4)
                    {
                        string raw = tabs[i] ?? "Window";
                        string label = isPseudo ? $"{raw} ◰" : raw;
                        var labelRect = new Rectangle(segRect.X + textPad, segRect.Y, segRect.Width - textPad * 2, segRect.Height);
                        TextRenderer.DrawText(g, label, font, labelRect, fg, HlwmTabTextFlags);
                    }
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
        g.Clear(snap.BgWallpaper ? WallpaperKeyColor : NotionDesktopBg);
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

                // Client well background (skip when wallpaper transparency is enabled)
                if (!snap.BgWallpaper)
                {
                    g.FillRectangle(NotionFrameBgBrush, x0, y0, w, h);
                }

                // Outer beveled border around frame
                DrawBeveledBox(
                    g,
                    new Rectangle(x0, y0, w, h),
                    null,
                    f.Active ? NotionActiveHiBrush : NotionNormalHiBrush,
                    f.Active ? NotionActiveLoBrush : NotionNormalLoBrush,
                    bevel);

                // Hide tiling headers whenever floating windows / Scratchpad / overlay headers are visible
                if (snap.ShouldSkipFrameHeaderStrip(f)) continue;

                var tabs = f.Tabs;
                if (snap.IsMsplitHeader && !f.IsTopRow)
                {
                    var layout = ComputeMsplitStripLayout(f, snap, x0, y0, w, h, scale, _tabFont, _tabBoldFont);
                    g.FillRectangle(NotionBarBgBrush, layout.BandRect);
                    int mCount = (tabs is not null && tabs.Count > 0) ? tabs.Count : 1;
                    int mSel = (tabs is not null && tabs.Count > 0) ? Math.Clamp(f.ActiveTab, 0, tabs.Count - 1) : -1;
                    for (int i = 0; i < mCount && i < layout.TabRects.Count; i++)
                    {
                        var segRect = layout.TabRects[i];
                        if (segRect.Width < 8) break;
                        string raw = (tabs is not null && tabs.Count > 0) ? tabs[i] : "<empty>";
                        bool isSel = i == mSel;
                        bool isUrgent = tabs is not null && tabs.Count > 0 && f.UrgentTabs is not null && i < f.UrgentTabs.Count && f.UrgentTabs[i];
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
                        else if (layout.Muted)
                        {
                            bgBrush = isSel ? NotionTabUnfActBgBrush : NotionTabUnfInactBgBrush;
                            hiBrush = isSel ? NotionTabUnfActHiBrush : NotionTabUnfInactHiBrush;
                            loBrush = isSel ? NotionTabUnfActLoBrush : NotionTabUnfInactLoBrush;
                            fg = NotionTabUnfInactFg;
                            font = _tabFont!;
                        }
                        else if (f.Active && isSel)
                        {
                            bgBrush = NotionActiveMidBrush;
                            hiBrush = NotionActiveHiBrush;
                            loBrush = NotionActiveLoBrush;
                            fg = NotionActiveFg;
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
                        var labelRect = new Rectangle(segRect.X + textPad, segRect.Y, Math.Max(1, segRect.Width - textPad * 2), segRect.Height);
                        TextRenderer.DrawText(g, raw, font, labelRect, fg, NotionTabTextFlags);
                    }
                    continue;
                }

                int stripH = Math.Min(tabBarH, h);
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
                            fg = NotionActiveFg;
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
            TabDragCoordinator.Unregister(this);
            _backBuffer?.Dispose();
            _backBuffer = null;
            _bufferWidth = 0;
            _bufferHeight = 0;
            _tabFont?.Dispose();
            _tabBoldFont?.Dispose();
        }
        base.Dispose(disposing);
    }
}

internal sealed record TabDragSource(
    string ScreenId,
    string Layer,
    string? FrameId,
    long? WindowHash,
    int? TabIndex,
    string Label,
    bool IsNotion);

internal sealed class DragGhostForm : Form
{
    private static readonly SolidBrush NotionBg = new(Color.FromArgb(0x3F, 0x3F, 0x6B));
    private static readonly SolidBrush NotionHi = new(Color.FromArgb(0x7F, 0x7F, 0xB3));
    private static readonly SolidBrush NotionLo = new(Color.FromArgb(0x1E, 0x1E, 0x36));
    private static readonly SolidBrush HlwmBg = new(Color.FromArgb(0x34, 0x5E, 0x0A));
    private static readonly SolidBrush HlwmHi = new(Color.FromArgb(0x5D, 0x9E, 0x1C));
    private static readonly SolidBrush HlwmLo = new(Color.FromArgb(0x1A, 0x32, 0x05));
    private const TextFormatFlags GhostTextFlags =
        TextFormatFlags.NoPrefix
        | TextFormatFlags.SingleLine
        | TextFormatFlags.EndEllipsis
        | TextFormatFlags.HorizontalCenter
        | TextFormatFlags.VerticalCenter;

    private string _text = string.Empty;
    private bool _isNotion;
    private Font _font;
    private float _fontPx;

    public DragGhostForm()
    {
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        ShowInTaskbar = false;
        TopMost = true;
        Opacity = 0.80;
        _fontPx = 11.0f;
        _font = CreateFont(_fontPx);
        SetStyle(
            ControlStyles.AllPaintingInWmPaint
            | ControlStyles.UserPaint
            | ControlStyles.Opaque
            | ControlStyles.OptimizedDoubleBuffer,
            true);
    }

    private const int WmMouseActivate = 0x0021;
    private const int WmNcHitTest = 0x0084;
    private const int HtTransparent = -1;
    private const int MaNoActivate = 3;

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= (int)WINDOW_EX_STYLE.WS_EX_NOACTIVATE
                        | (int)WINDOW_EX_STYLE.WS_EX_TOOLWINDOW
                        | (int)WINDOW_EX_STYLE.WS_EX_TOPMOST
                        | (int)WINDOW_EX_STYLE.WS_EX_TRANSPARENT;
            return cp;
        }
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WmNcHitTest)
        {
            m.Result = (IntPtr)HtTransparent;
            return;
        }
        if (m.Msg == WmMouseActivate)
        {
            m.Result = (IntPtr)MaNoActivate;
            return;
        }
        base.WndProc(ref m);
    }

    private static Font CreateFont(float px)
    {
        try { return new Font("Cascadia Mono", px, FontStyle.Bold, GraphicsUnit.Pixel); }
        catch { return new Font("Consolas", px, FontStyle.Bold, GraphicsUnit.Pixel); }
    }

    public void UpdateGhost(string text, bool isNotion, Point screenPt, int dpi)
    {
        float scale = Math.Max(1.0f, dpi / 96.0f);
        float targetPx = Math.Clamp(11.0f * scale, 9.0f, 32.0f);
        if (Math.Abs(targetPx - _fontPx) > 0.25f)
        {
            _font.Dispose();
            _fontPx = targetPx;
            _font = CreateFont(_fontPx);
        }
        int textW = TextRenderer.MeasureText(text, _font, new Size(int.MaxValue, int.MaxValue), TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding).Width;
        int w = Math.Clamp(textW + (int)Math.Round(20.0f * scale), (int)Math.Round(72.0f * scale), (int)Math.Round(220.0f * scale));
        int h = Math.Max(18, (int)Math.Round(20.0f * scale));
        int x = screenPt.X + (int)Math.Round(12.0f * scale);
        int y = screenPt.Y + (int)Math.Round(16.0f * scale);
        bool dirty = _text != text || _isNotion != isNotion || Width != w || Height != h;
        _text = text;
        _isNotion = isNotion;
        if (!IsHandleCreated)
        {
            Bounds = new Rectangle(x, y, w, h);
            CreateHandle();
        }
        if (!Visible)
        {
            PInvoke.ShowWindow(new HWND(Handle), SHOW_WINDOW_CMD.SW_SHOWNOACTIVATE);
            Visible = true;
        }
        PInvoke.SetWindowPos(
            new HWND(Handle),
            new HWND(-1), // HWND_TOPMOST
            x,
            y,
            w,
            h,
            SET_WINDOW_POS_FLAGS.SWP_NOACTIVATE | SET_WINDOW_POS_FLAGS.SWP_SHOWWINDOW);
        if (dirty) Invalidate();
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        int t = Math.Max(1, (int)Math.Round(Math.Max(1.0f, DeviceDpi / 96.0f)));
        var bg = _isNotion ? NotionBg : HlwmBg;
        var hi = _isNotion ? NotionHi : HlwmHi;
        var lo = _isNotion ? NotionLo : HlwmLo;
        g.FillRectangle(bg, 0, 0, Width, Height);
        g.FillRectangle(hi, 0, 0, Width, t);
        g.FillRectangle(hi, 0, 0, t, Height);
        g.FillRectangle(lo, 0, Height - t, Width, t);
        g.FillRectangle(lo, Width - t, 0, t, Height);
        int pad = Math.Max(4, t * 4);
        var rect = new Rectangle(pad, 0, Math.Max(8, Width - pad * 2), Height);
        TextRenderer.DrawText(g, _text, _font, rect, Color.White, GhostTextFlags);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) _font.Dispose();
        base.Dispose(disposing);
    }
}

internal static class TabDragCoordinator
{
    private const uint WmMouseMove = 0x0200;
    private const uint WmLButtonUp = 0x0202;
    private const uint WmRButtonDown = 0x0204;
    private const uint WmMButtonDown = 0x0207;
    private const int VkLButton = 0x01;
    private const int VkShift = 0x10;
    private const int VkMenu = 0x12;
    private const int VkEscape = 0x1B;

    private sealed class DragSession
    {
        public required Form Owner { get; init; }
        public required TabDragSource Source { get; init; }
        public string? ClickJson { get; init; }
        public required Point StartPoint { get; init; }
        public required int Dpi { get; init; }
        public required Action<string> Emit { get; init; }
        public bool IsDragging { get; set; }
        public Point LastGhostPoint { get; set; } = new(int.MinValue, int.MinValue);
        public bool LastGhostForceFloat { get; set; }
        public bool GhostShown { get; set; }
    }

    private static readonly List<TopBarForm> TopBarForms = [];
    private static readonly List<DesktopBgForm> BgForms = [];
    private static readonly HOOKPROC MouseHookProc = LowLevelMouseProc;
    private static DragGhostForm? _ghostForm;
    private static DragSession? _session;
    private static HHOOK _mouseHook;
    private static System.Windows.Forms.Timer? _pollTimer;
    private static Point _latestHookPoint;
    private static volatile bool _moveQueued;

    public static bool IsDragActive => _session is not null;

    public static void Register(TopBarForm form)
    {
        if (!TopBarForms.Contains(form)) TopBarForms.Add(form);
    }

    public static void Unregister(TopBarForm form)
    {
        TopBarForms.Remove(form);
        if (_session is { } s && ReferenceEquals(s.Owner, form)) CancelDrag(s);
    }

    public static void Register(DesktopBgForm form)
    {
        if (!BgForms.Contains(form)) BgForms.Add(form);
    }

    public static void Unregister(DesktopBgForm form)
    {
        BgForms.Remove(form);
        if (_session is { } s && ReferenceEquals(s.Owner, form)) CancelDrag(s);
    }

    /// <summary>
    /// Tracks a mouse drag globally across all windows/monitors via a temporary
    /// WH_MOUSE_LL hook + 16ms UIPI fallback timer. Standard SetCapture fails on
    /// WS_EX_NOACTIVATE / MA_NOACTIVATE windows as soon as the cursor leaves the
    /// window's visible bounds.
    /// </summary>
    public static void BeginDrag(
        Form owner,
        TabDragSource src,
        string? clickJson,
        Point startPt,
        int dpi,
        Action<string> emit)
    {
        CancelDrag();
        _session = new DragSession
        {
            Owner = owner,
            Source = src,
            ClickJson = clickJson,
            StartPoint = startPt,
            Dpi = dpi,
            Emit = emit,
        };
        _latestHookPoint = startPt;
        _moveQueued = false;

        InstallHook();
        EnsurePollTimer();
    }

    private static void InstallHook()
    {
        if (_mouseHook != HHOOK.Null) return;
        var hMod = PInvoke.GetModuleHandle((PCWSTR)null);
        _mouseHook = PInvoke.SetWindowsHookEx(WINDOWS_HOOK_ID.WH_MOUSE_LL, MouseHookProc, hMod, 0);
    }

    private static void UninstallHook()
    {
        if (_mouseHook != HHOOK.Null)
        {
            PInvoke.UnhookWindowsHookEx(_mouseHook);
            _mouseHook = HHOOK.Null;
        }
    }

    private static void EnsurePollTimer()
    {
        if (_pollTimer is null)
        {
            _pollTimer = new System.Windows.Forms.Timer { Interval = 16 };
            _pollTimer.Tick += (_, _) => OnPollTick();
        }
        if (!_pollTimer.Enabled) _pollTimer.Start();
    }

    private static void StopPollTimer()
    {
        _pollTimer?.Stop();
    }

    private static bool IsKeyDown(int vk) => (PInvoke.GetAsyncKeyState(vk) & 0x8000) != 0;

    private static bool IsForceFloatDown() => IsKeyDown(VkShift) || IsKeyDown(VkMenu);

    private static LRESULT LowLevelMouseProc(int nCode, WPARAM wParam, LPARAM lParam)
    {
        if (nCode >= 0 && _session is { } session && !session.Owner.IsDisposed && session.Owner.IsHandleCreated)
        {
            uint msg = (uint)wParam.Value;
            if (msg == WmMouseMove)
            {
                var info = Marshal.PtrToStructure<MSLLHOOKSTRUCT>(lParam);
                _latestHookPoint = new Point(info.pt.X, info.pt.Y);
                if (!_moveQueued)
                {
                    _moveQueued = true;
                    try { session.Owner.BeginInvoke(ProcessPendingMove); }
                    catch { _moveQueued = false; }
                }
            }
            else if (msg == WmLButtonUp)
            {
                var info = Marshal.PtrToStructure<MSLLHOOKSTRUCT>(lParam);
                var dropPt = new Point(info.pt.X, info.pt.Y);
                UninstallHook();
                try { session.Owner.BeginInvoke(() => CompleteDrag(session, dropPt)); }
                catch { }
            }
            else if (msg == WmRButtonDown || msg == WmMButtonDown)
            {
                if (session.IsDragging)
                {
                    UninstallHook();
                    try { session.Owner.BeginInvoke(() => CancelDrag(session)); }
                    catch { }
                }
            }
        }
        return PInvoke.CallNextHookEx(HHOOK.Null, nCode, wParam, lParam);
    }

    private static void ProcessPendingMove()
    {
        _moveQueued = false;
        if (_session is { } session)
        {
            UpdateSessionAt(session, _latestHookPoint);
        }
    }

    private static void OnPollTick()
    {
        var session = _session;
        if (session is null)
        {
            StopPollTimer();
            UninstallHook();
            return;
        }
        if (session.Owner.IsDisposed)
        {
            CancelDrag(session);
            return;
        }
        if (session.IsDragging && IsKeyDown(VkEscape))
        {
            CancelDrag(session);
            return;
        }
        if (!IsKeyDown(VkLButton))
        {
            CompleteDrag(session, Cursor.Position);
            return;
        }
        UpdateSessionAt(session, Cursor.Position);
    }

    private static void UpdateSessionAt(DragSession session, Point screenPt)
    {
        if (!ReferenceEquals(_session, session)) return;
        if (!session.IsDragging)
        {
            double dx = screenPt.X - session.StartPoint.X;
            double dy = screenPt.Y - session.StartPoint.Y;
            if (dx * dx + dy * dy < 25.0) return;
            session.IsDragging = true;
        }
        bool forceFloat = IsForceFloatDown();
        if (!session.GhostShown || session.LastGhostPoint != screenPt || session.LastGhostForceFloat != forceFloat)
        {
            session.LastGhostPoint = screenPt;
            session.LastGhostForceFloat = forceFloat;
            session.GhostShown = true;
            UpdateDragGhost(session.Source, screenPt, forceFloat, session.Dpi);
        }
    }

    private static void CompleteDrag(DragSession session, Point dropPt)
    {
        if (!ReferenceEquals(_session, session)) return;
        _session = null;
        _moveQueued = false;
        StopPollTimer();
        UninstallHook();
        if (session.GhostShown) HideDragGhost();

        if (session.IsDragging)
        {
            bool forceFloat = IsForceFloatDown();
            string? moveJson = BuildMoveJson(session.Source, dropPt, forceFloat);
            if (moveJson is not null) session.Emit(moveJson);
        }
        else if (session.ClickJson is not null)
        {
            session.Emit(session.ClickJson);
        }
    }

    public static void CancelDrag() => CancelDrag(null);

    private static void CancelDrag(DragSession? expected)
    {
        if (expected is not null && !ReferenceEquals(_session, expected)) return;
        _session = null;
        _moveQueued = false;
        StopPollTimer();
        UninstallHook();
        HideDragGhost();
    }

    public static void UpdateDragGhost(TabDragSource src, Point screenPt, bool forceFloat, int dpi)
    {
        string baseLabel = string.IsNullOrWhiteSpace(src.Label) ? "Window" : src.Label.Trim();
        string text = forceFloat ? $"⧉ {baseLabel}" : baseLabel;
        if (_ghostForm is null || _ghostForm.IsDisposed)
        {
            _ghostForm = new DragGhostForm();
        }
        _ghostForm.UpdateGhost(text, src.IsNotion, screenPt, dpi);
    }

    public static void HideDragGhost()
    {
        if (_ghostForm is not null && !_ghostForm.IsDisposed && _ghostForm.Visible)
        {
            _ghostForm.Hide();
        }
    }

    public static string? BuildMoveJson(TabDragSource src, Point screenPt, bool forceFloat)
    {
        object? dst = ResolveDrop(screenPt, forceFloat);
        if (dst is null) return null;
        var srcObj = new Dictionary<string, object?> { ["layer"] = src.Layer };
        if (src.FrameId is not null) srcObj["frameId"] = src.FrameId;
        if (src.WindowHash is not null) srcObj["windowHash"] = src.WindowHash.Value;
        if (src.TabIndex is not null) srcObj["tabIndex"] = src.TabIndex.Value;

        var payload = new Dictionary<string, object?>
        {
            ["kind"] = "tabMove",
            ["screen"] = src.ScreenId,
            ["src"] = srcObj,
            ["dst"] = dst,
        };
        if (forceFloat) payload["forceFloat"] = true;
        return JsonSerializer.Serialize(payload);
    }

    private static object? ResolveDrop(Point screenPt, bool forceFloat)
    {
        if (!forceFloat)
        {
            foreach (var bar in TopBarForms)
            {
                if (bar.IsDisposed || !bar.Visible || !bar.Bounds.Contains(screenPt)) continue;
                var dst = bar.DropTargetAt(bar.PointToClient(screenPt));
                if (dst is not null) return dst;
            }
        }
        foreach (var bg in BgForms)
        {
            if (bg.IsDisposed || !bg.Visible || !bg.Bounds.Contains(screenPt)) continue;
            var dst = bg.DropTargetAt(bg.PointToClient(screenPt), forceFloat);
            if (dst is not null) return dst;
        }
        return null;
    }
}
