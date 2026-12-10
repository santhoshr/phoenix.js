using System.Globalization;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.Graphics.Dwm;
using Windows.Win32.UI.WindowsAndMessaging;

namespace PhoenixWin.UI;

/// <summary>
/// Slim 18px (logical) TopMost click-through herbstluftwm panel.sh top bar.
/// Renders workspace tags (# active, + visible on another monitor/VM, : occupied, . empty),
/// green #345F0C separators, active window title, and right-aligned HH:MM, YYYY-MM-DD clock.
/// </summary>
public sealed class TopBarForm : Form
{
    public const int LogicalHeight = 18;

    private const int WmMouseActivate = 0x0021;
    private const int WmNcHitTest = 0x0084;
    private const int HtTransparent = -1;
    private const int MaNoActivate = 3;

    private static readonly Color BarBg = Color.FromArgb(0xFF, 0x10, 0x10, 0x10);
    private static readonly SolidBrush HlwmActiveTagBrush = new(Color.FromArgb(0xFF, 0x34, 0x5F, 0x0C));
    private static readonly SolidBrush HlwmUrgentTagBrush = new(Color.FromArgb(0xFF, 0xD6, 0x15, 0x6C));
    private static readonly SolidBrush HlwmVisibleTagBrush = new(Color.FromArgb(0xFF, 0x9C, 0xA6, 0x68));
    private static readonly Color VisibleTagFg = Color.FromArgb(0xFF, 0x14, 0x14, 0x14);
    private static readonly Color OccupiedTagFg = Color.FromArgb(0xFF, 0xFF, 0xFF, 0xFF);
    private static readonly Color EmptyTagFg = Color.FromArgb(0xFF, 0xAB, 0xAB, 0xAB);
    private static readonly Color SepGreen = Color.FromArgb(0xFF, 0x34, 0x5F, 0x0C);
    private static readonly Color TitleFg = Color.FromArgb(0xFF, 0xEF, 0xEF, 0xEF);
    private static readonly Color DateMidFg = Color.FromArgb(0xFF, 0x90, 0x90, 0x90);

    // NotionWM look_newviolet top bar palette (used ONLY when mode == "notion")
    private static readonly Color NotionBarBg = Color.FromArgb(0xFF, 0x1C, 0x1C, 0x22);
    private static readonly SolidBrush NotionActiveTagBrush = new(Color.FromArgb(0xFF, 0x66, 0x66, 0x99));
    private static readonly SolidBrush NotionUrgentTagBrush = new(Color.FromArgb(0xFF, 0x90, 0x10, 0x10));
    private static readonly SolidBrush NotionVisibleTagBrush = new(Color.FromArgb(0xFF, 0x48, 0x48, 0x68));
    private static readonly Color NotionVisibleTagFg = Color.FromArgb(0xFF, 0xE0, 0xE0, 0xF0);
    private static readonly Color NotionEmptyTagFg = Color.FromArgb(0xFF, 0x7A, 0x7A, 0x8C);
    private static readonly Color NotionSepFg = Color.FromArgb(0xFF, 0x66, 0x66, 0x99);
    private static readonly Color NotionTitleFg = Color.FromArgb(0xFF, 0xE8, 0xE8, 0xF4);
    private static readonly Color NotionDateMidFg = Color.FromArgb(0xFF, 0x88, 0x88, 0xA0);

    private const TextFormatFlags DrawFlags =
        TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding | TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter;
    private const TextFormatFlags TitleDrawFlags =
        DrawFlags | TextFormatFlags.EndEllipsis;

    private LiveHudSnapshot? _snapshot;
    private Rectangle _targetBounds;
    private Font _font;
    private float _fontPixelSize;

    public TopBarForm()
    {
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        ShowInTaskbar = false;
        TopMost = true;
        BackColor = BarBg;

        _fontPixelSize = 11.5f;
        _font = CreateMonoFont(_fontPixelSize);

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
                        | (int)WINDOW_EX_STYLE.WS_EX_TRANSPARENT
                        | (int)WINDOW_EX_STYLE.WS_EX_TOPMOST;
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
        base.WndProc(ref m);
    }

    public static int ComputeBarHeight(uint dpi)
    {
        float scale = Math.Max(1.0f, dpi / 96.0f);
        return Math.Max(16, (int)Math.Ceiling(LogicalHeight * scale));
    }

    public void UpdateSnapshot(LiveHudSnapshot snapshot, Rectangle monitorWorkArea, uint dpi, bool hiddenByFullscreen = false, bool forceRepaint = false)
    {
        _snapshot = snapshot;
        int barH = ComputeBarHeight(dpi);
        int barTop = snapshot.IsNotionMode ? (monitorWorkArea.Bottom - barH) : monitorWorkArea.Top;
        var bounds = new Rectangle(monitorWorkArea.Left, barTop, monitorWorkArea.Width, barH);
        bool boundsChanged = _targetBounds != bounds;
        _targetBounds = bounds;

        float scale = Math.Max(1.0f, dpi / 96.0f);
        float nextFontPx = Math.Clamp(11.5f * scale, 9.0f, 48.0f);
        if (Math.Abs(nextFontPx - _fontPixelSize) > 0.25f)
        {
            _fontPixelSize = nextFontPx;
            var old = _font;
            _font = CreateMonoFont(_fontPixelSize);
            old.Dispose();
        }

        if (hiddenByFullscreen)
        {
            if (Visible) Hide();
            return;
        }

        if (!IsHandleCreated)
        {
            Bounds = bounds;
            CreateHandle();
        }

        if (!Visible || boundsChanged)
        {
            ShowTopMost(bounds);
        }

        if (forceRepaint || Visible)
        {
            Invalidate();
        }
    }

    public void HideIfVisible()
    {
        if (Visible) Hide();
    }

    public void ReassertVisible()
    {
        if (_targetBounds.Width <= 0 || _targetBounds.Height <= 0) return;
        ShowTopMost(_targetBounds);
    }

    private void ShowTopMost(Rectangle bounds)
    {
        if (!Visible)
        {
            PInvoke.ShowWindow(new HWND(Handle), SHOW_WINDOW_CMD.SW_SHOWNOACTIVATE);
            Visible = true;
        }
        PInvoke.SetWindowPos(
            new HWND(Handle),
            new HWND(-1), // HWND_TOPMOST
            bounds.Left,
            bounds.Top,
            bounds.Width,
            bounds.Height,
            SET_WINDOW_POS_FLAGS.SWP_NOACTIVATE | SET_WINDOW_POS_FLAGS.SWP_SHOWWINDOW);
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        var snap = _snapshot;
        bool isNotion = snap?.IsNotionMode == true;

        var barBg = isNotion ? NotionBarBg : BarBg;
        var activeBrush = isNotion ? NotionActiveTagBrush : HlwmActiveTagBrush;
        var urgentBrush = isNotion ? NotionUrgentTagBrush : HlwmUrgentTagBrush;
        var visibleBrush = isNotion ? NotionVisibleTagBrush : HlwmVisibleTagBrush;
        var visibleTagFg = isNotion ? NotionVisibleTagFg : VisibleTagFg;
        var emptyTagFg = isNotion ? NotionEmptyTagFg : EmptyTagFg;
        var sepColor = isNotion ? NotionSepFg : SepGreen;
        var titleFg = isNotion ? NotionTitleFg : TitleFg;
        var dateMidFg = isNotion ? NotionDateMidFg : DateMidFg;

        g.Clear(barBg);

        if (Width <= 0 || Height <= 0) return;

        float scale = Math.Max(1.0f, DeviceDpi / 96.0f);
        int padX = (int)Math.Round(5.0f * scale);
        int cursorX = (int)Math.Round(2.0f * scale);

        if (snap is not null)
        {
            int maxTagsRight = (int)(Width * 0.65f);
            foreach (var w in snap.Workspaces)
            {
                string label = (w.Index + 1).ToString(CultureInfo.InvariantCulture);
                int textW = MeasureWidth(g, label);
                int pillW = textW + padX * 2;
                if (cursorX + pillW > maxTagsRight) break;

                if (w.Active)
                {
                    g.FillRectangle(activeBrush, cursorX, 0, pillW, Height);
                    DrawSegment(g, label, cursorX + padX, textW, OccupiedTagFg);
                }
                else if (w.Urgent)
                {
                    g.FillRectangle(urgentBrush, cursorX, 0, pillW, Height);
                    DrawSegment(g, label, cursorX + padX, textW, OccupiedTagFg);
                }
                else if (w.Visible)
                {
                    g.FillRectangle(visibleBrush, cursorX, 0, pillW, Height);
                    DrawSegment(g, label, cursorX + padX, textW, visibleTagFg);
                }
                else
                {
                    var fg = w.Count > 0 ? OccupiedTagFg : emptyTagFg;
                    DrawSegment(g, label, cursorX + padX, textW, fg);
                }
                cursorX += pillW;
            }

            // Separator after tags
            const string sep = "| ";
            int sepW = MeasureWidth(g, sep);
            DrawSegment(g, sep, cursorX, sepW, sepColor);
            cursorX += sepW;

            // Active window title
            string title = (snap.EffectiveTitle ?? string.Empty).Trim();
            if (title.Length > 0)
            {
                int maxTitleW = Width - cursorX - (int)Math.Round(180.0f * scale);
                if (maxTitleW > 24)
                {
                    string clipped = title.Length > 64 ? string.Concat(title.AsSpan(0, 63), "~") : title;
                    var titleRect = new Rectangle(cursorX, 0, maxTitleW, Height);
                    TextRenderer.DrawText(g, clipped, _font, titleRect, titleFg, TitleDrawFlags);
                }
            }
        }

        // Right-aligned clock
        var now = DateTime.Now;
        string hhmm = now.ToString("HH:mm", CultureInfo.InvariantCulture);
        string midDate = now.ToString(", yyyy-MM-", CultureInfo.InvariantCulture);
        string dd = now.ToString("dd", CultureInfo.InvariantCulture);
        const string sepL = "| ";
        const string sepR = " |";

        int wSepL = MeasureWidth(g, sepL);
        int wHm = MeasureWidth(g, hhmm);
        int wMid = MeasureWidth(g, midDate);
        int wDd = MeasureWidth(g, dd);
        int wSepR = MeasureWidth(g, sepR);
        int totalW = wSepL + wHm + wMid + wDd + wSepR;

        int rx = Math.Max(cursorX + 8, Width - totalW - (int)Math.Round(6.0f * scale));
        DrawSegment(g, sepL, rx, wSepL, sepColor); rx += wSepL;
        DrawSegment(g, hhmm, rx, wHm, titleFg); rx += wHm;
        DrawSegment(g, midDate, rx, wMid, dateMidFg); rx += wMid;
        DrawSegment(g, dd, rx, wDd, titleFg); rx += wDd;
        DrawSegment(g, sepR, rx, wSepR, sepColor);
    }

    private int MeasureWidth(Graphics g, string text)
    {
        var sz = TextRenderer.MeasureText(
            g,
            text,
            _font,
            new Size(int.MaxValue, Height),
            TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding | TextFormatFlags.SingleLine);
        return sz.Width;
    }

    private void DrawSegment(Graphics g, string text, int x, int width, Color fg)
    {
        var rect = new Rectangle(x, 0, Math.Max(1, width + 2), Height);
        TextRenderer.DrawText(g, text, _font, rect, fg, DrawFlags);
    }

    private static Font CreateMonoFont(float pixelSize)
    {
        try
        {
            return new Font("Cascadia Mono", pixelSize, FontStyle.Regular, GraphicsUnit.Pixel);
        }
        catch
        {
            return new Font("Consolas", pixelSize, FontStyle.Regular, GraphicsUnit.Pixel);
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _font.Dispose();
        }
        base.Dispose(disposing);
    }
}
