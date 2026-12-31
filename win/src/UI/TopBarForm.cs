using System.Globalization;
using System.Text.Json;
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
    private const int HtClient = 1;
    private const int MaNoActivate = 3;

    private sealed record HitRegion(
        Rectangle Rect,
        string Kind,
        int WsIndex = -1,
        string? Badge = null,
        string? Layer = null,
        string? FrameId = null,
        long? WindowHash = null,
        int TabIndex = 0,
        string RowKey = "",
        string Label = "");

    private readonly List<HitRegion> _hitRegions = [];
    private string? _hoveredRowKey;
    private int _hoveredTabIndex = -1;

    public event Action<string>? HudClicked;

    private static Color BarBg = Color.FromArgb(0xFF, 0x10, 0x10, 0x10);
    private static readonly SolidBrush HlwmActiveTagBrush = new(Color.FromArgb(0xFF, 0x34, 0x5F, 0x0C));
    private static Color HlwmActiveTagFg = Color.FromArgb(0xFF, 0xFF, 0xFF, 0xFF);
    private static readonly SolidBrush HlwmUrgentTagBrush = new(Color.FromArgb(0xFF, 0xD6, 0x15, 0x6C));
    private static readonly SolidBrush HlwmVisibleTagBrush = new(Color.FromArgb(0xFF, 0x9C, 0xA6, 0x68));
    private static Color VisibleTagFg = Color.FromArgb(0xFF, 0x14, 0x14, 0x14);
    private static Color OccupiedTagFg = Color.FromArgb(0xFF, 0xFF, 0xFF, 0xFF);
    private static Color EmptyTagFg = Color.FromArgb(0xFF, 0xAB, 0xAB, 0xAB);
    private static Color SepGreen = Color.FromArgb(0xFF, 0x34, 0x5F, 0x0C);
    private static Color TitleFg = Color.FromArgb(0xFF, 0xEF, 0xEF, 0xEF);
    private static Color DateMidFg = Color.FromArgb(0xFF, 0x90, 0x90, 0x90);
    private static readonly SolidBrush HlwmPanelBtnBrush = new(Color.FromArgb(0xFF, 0x24, 0x24, 0x24));
    private static Color HlwmPanelBtnFg = Color.FromArgb(0xFF, 0x90, 0x90, 0x90);

    // NotionWM look_* top bar palette (used ONLY when mode == "notion")
    private static Color NotionBarBg = Color.FromArgb(0xFF, 0x1C, 0x1C, 0x22);
    private static readonly SolidBrush NotionActiveTagBrush = new(Color.FromArgb(0xFF, 0x66, 0x66, 0x99));
    private static Color NotionActiveTagFg = Color.FromArgb(0xFF, 0xFF, 0xFF, 0xFF);
    private static readonly SolidBrush NotionUrgentTagBrush = new(Color.FromArgb(0xFF, 0x90, 0x10, 0x10));
    private static readonly SolidBrush NotionVisibleTagBrush = new(Color.FromArgb(0xFF, 0x48, 0x48, 0x68));
    private static Color NotionVisibleTagFg = Color.FromArgb(0xFF, 0xE0, 0xE0, 0xF0);
    private static Color NotionOccupiedTagFg = Color.FromArgb(0xFF, 0xFF, 0xFF, 0xFF);
    private static Color NotionEmptyTagFg = Color.FromArgb(0xFF, 0x7A, 0x7A, 0x8C);
    private static Color NotionSepFg = Color.FromArgb(0xFF, 0x66, 0x66, 0x99);
    private static Color NotionTitleFg = Color.FromArgb(0xFF, 0xE8, 0xE8, 0xF4);
    private static Color NotionDateMidFg = Color.FromArgb(0xFF, 0x88, 0x88, 0xA0);
    private static readonly SolidBrush NotionPanelBtnBrush = new(Color.FromArgb(0xFF, 0x28, 0x28, 0x3E));
    private static Color NotionPanelBtnFg = Color.FromArgb(0xFF, 0x88, 0x88, 0xA0);

    private static readonly SolidBrush NotionTabActInactBrush = new(Color.FromArgb(0xFF, 0x3F, 0x3F, 0x52));
    private static readonly SolidBrush NotionTabActInactHiBrush = new(Color.FromArgb(0xFF, 0x5C, 0x5C, 0x78));
    private static readonly SolidBrush NotionTabActInactLoBrush = new(Color.FromArgb(0xFF, 0x26, 0x26, 0x33));
    private static readonly SolidBrush NotionTabUnfActBrush = new(Color.FromArgb(0xFF, 0x46, 0x46, 0x5C));
    private static readonly SolidBrush NotionTabUnfActHiBrush = new(Color.FromArgb(0xFF, 0x66, 0x66, 0x80));
    private static readonly SolidBrush NotionTabUnfActLoBrush = new(Color.FromArgb(0xFF, 0x2A, 0x2A, 0x38));
    private static readonly SolidBrush NotionTabUnfInactBrush = new(Color.FromArgb(0xFF, 0x28, 0x28, 0x32));
    private static readonly SolidBrush NotionTabUnfInactHiBrush = new(Color.FromArgb(0xFF, 0x3E, 0x3E, 0x4E));
    private static readonly SolidBrush NotionTabUnfInactLoBrush = new(Color.FromArgb(0xFF, 0x18, 0x18, 0x20));
    private static readonly SolidBrush NotionTabEmptyActBrush = new(Color.FromArgb(0xFF, 0x48, 0x48, 0x6C));
    private static readonly SolidBrush NotionActiveHiBrush = new(Color.FromArgb(0xFF, 0x99, 0x99, 0xCC));
    private static readonly SolidBrush NotionActiveLoBrush = new(Color.FromArgb(0xFF, 0x33, 0x33, 0x66));
    private static readonly SolidBrush NotionUrgentSelBrush = new(Color.FromArgb(0xFF, 0xB0, 0x30, 0x30));
    private static readonly SolidBrush NotionUrgentBorderBrush = new(Color.FromArgb(0xFF, 0xC0, 0x40, 0x40));
    private static readonly SolidBrush NotionMarkDimBrush = new(Color.FromArgb(0xFF, 0xD8, 0xD8, 0xF0));
    private static readonly SolidBrush HlwmActiveHiBrush = new(Color.FromArgb(0xFF, 0x5D, 0x9E, 0x1C));
    private static readonly SolidBrush HlwmActiveLoBrush = new(Color.FromArgb(0xFF, 0x1A, 0x32, 0x05));
    private static readonly SolidBrush HlwmVisibleHiBrush = new(Color.FromArgb(0xFF, 0xC0, 0xCA, 0x90));
    private static readonly SolidBrush HlwmVisibleLoBrush = new(Color.FromArgb(0xFF, 0x52, 0x59, 0x30));
    private static readonly SolidBrush HlwmUrgentHiBrush = new(Color.FromArgb(0xFF, 0xF0, 0x55, 0x96));
    private static readonly SolidBrush HlwmUrgentLoBrush = new(Color.FromArgb(0xFF, 0x70, 0x0A, 0x36));
    private static readonly SolidBrush HlwmTabActInactBrush = new(Color.FromArgb(0xFF, 0x26, 0x26, 0x26));
    private static readonly SolidBrush HlwmTabActInactHiBrush = new(Color.FromArgb(0xFF, 0x42, 0x42, 0x42));
    private static readonly SolidBrush HlwmTabActInactLoBrush = new(Color.FromArgb(0xFF, 0x12, 0x12, 0x12));
    private static readonly SolidBrush HlwmTabUnfInactBrush = new(Color.FromArgb(0xFF, 0x1C, 0x1C, 0x1C));
    private static readonly SolidBrush HlwmTabUnfInactHiBrush = new(Color.FromArgb(0xFF, 0x32, 0x32, 0x32));
    private static readonly SolidBrush HlwmTabUnfInactLoBrush = new(Color.FromArgb(0xFF, 0x0D, 0x0D, 0x0D));
    private static Color NotionTabActInactFg = Color.FromArgb(0xFF, 0xC8, 0xC8, 0xDC);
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
            NotionBarBg = LiveHudTheme.ParseHex(t?.BarBg, Color.FromArgb(0xFF, 0x1C, 0x1C, 0x22));
            NotionActiveTagBrush.Color = LiveHudTheme.ParseHex(t?.TagActiveBg, Color.FromArgb(0xFF, 0x66, 0x66, 0x99));
            NotionActiveTagFg = LiveHudTheme.ParseHex(t?.TagActiveFg, Color.White);
            NotionUrgentTagBrush.Color = LiveHudTheme.ParseHex(t?.TagUrgentBg, Color.FromArgb(0xFF, 0x90, 0x10, 0x10));
            NotionVisibleTagBrush.Color = LiveHudTheme.ParseHex(t?.TagVisibleBg, Color.FromArgb(0xFF, 0x48, 0x48, 0x68));
            NotionVisibleTagFg = LiveHudTheme.ParseHex(t?.TagVisibleFg, Color.FromArgb(0xFF, 0xE0, 0xE0, 0xF0));
            NotionOccupiedTagFg = LiveHudTheme.ParseHex(t?.TagOccupiedFg, Color.White);
            NotionEmptyTagFg = LiveHudTheme.ParseHex(t?.TagEmptyFg, Color.FromArgb(0xFF, 0x7A, 0x7A, 0x8C));
            NotionSepFg = LiveHudTheme.ParseHex(t?.SepFg, Color.FromArgb(0xFF, 0x66, 0x66, 0x99));
            NotionTitleFg = LiveHudTheme.ParseHex(t?.TitleFg, Color.FromArgb(0xFF, 0xE8, 0xE8, 0xF4));
            NotionDateMidFg = LiveHudTheme.ParseHex(t?.DateMidFg, Color.FromArgb(0xFF, 0x88, 0x88, 0xA0));
            NotionPanelBtnBrush.Color = LiveHudTheme.ParseHex(t?.PanelBtnBg, Color.FromArgb(0xFF, 0x28, 0x28, 0x3E));
            NotionPanelBtnFg = LiveHudTheme.ParseHex(t?.PanelBtnFg, NotionDateMidFg);
            NotionActiveHiBrush.Color = LiveHudTheme.ParseHex(t?.ActiveHi, Color.FromArgb(0xFF, 0x99, 0x99, 0xCC));
            NotionActiveLoBrush.Color = LiveHudTheme.ParseHex(t?.ActiveLo, Color.FromArgb(0xFF, 0x33, 0x33, 0x66));
            NotionTabActInactBrush.Color = LiveHudTheme.ParseHex(t?.TabActInactBg, Color.FromArgb(0xFF, 0x3F, 0x3F, 0x52));
            NotionTabActInactHiBrush.Color = LiveHudTheme.ParseHex(t?.TabActInactHi, Color.FromArgb(0xFF, 0x5C, 0x5C, 0x78));
            NotionTabActInactLoBrush.Color = LiveHudTheme.ParseHex(t?.TabActInactLo, Color.FromArgb(0xFF, 0x26, 0x26, 0x33));
            NotionTabActInactFg = LiveHudTheme.ParseHex(t?.TabActInactFg, Color.FromArgb(0xFF, 0xC8, 0xC8, 0xDC));
            NotionTabUnfActBrush.Color = LiveHudTheme.ParseHex(t?.TabUnfActBg, Color.FromArgb(0xFF, 0x46, 0x46, 0x5C));
            NotionTabUnfActHiBrush.Color = LiveHudTheme.ParseHex(t?.TabUnfActHi, Color.FromArgb(0xFF, 0x66, 0x66, 0x80));
            NotionTabUnfActLoBrush.Color = LiveHudTheme.ParseHex(t?.TabUnfActLo, Color.FromArgb(0xFF, 0x2A, 0x2A, 0x38));
            NotionTabUnfInactBrush.Color = LiveHudTheme.ParseHex(t?.TabUnfInactBg, Color.FromArgb(0xFF, 0x28, 0x28, 0x32));
            NotionTabUnfInactHiBrush.Color = LiveHudTheme.ParseHex(t?.TabUnfInactHi, Color.FromArgb(0xFF, 0x3E, 0x3E, 0x4E));
            NotionTabUnfInactLoBrush.Color = LiveHudTheme.ParseHex(t?.TabUnfInactLo, Color.FromArgb(0xFF, 0x18, 0x18, 0x20));
            NotionTabUnfInactFg = LiveHudTheme.ParseHex(t?.TabUnfInactFg, Color.FromArgb(0xFF, 0x8A, 0x8A, 0x9E));
            NotionTabEmptyActBrush.Color = LiveHudTheme.ParseHex(t?.TabEmptyActBg, Color.FromArgb(0xFF, 0x48, 0x48, 0x6C));
            NotionUrgentSelBrush.Color = LiveHudTheme.ParseHex(t?.UrgentTabSelBg, Color.FromArgb(0xFF, 0xB0, 0x30, 0x30));
            NotionUrgentBorderBrush.Color = LiveHudTheme.ParseHex(t?.UrgentTabBorder, Color.FromArgb(0xFF, 0xC0, 0x40, 0x40));
        }
        else
        {
            BarBg = LiveHudTheme.ParseHex(t?.BarBg, Color.FromArgb(0xFF, 0x10, 0x10, 0x10));
            HlwmActiveTagBrush.Color = LiveHudTheme.ParseHex(t?.TagActiveBg, Color.FromArgb(0xFF, 0x34, 0x5F, 0x0C));
            HlwmActiveTagFg = LiveHudTheme.ParseHex(t?.TagActiveFg, Color.White);
            HlwmUrgentTagBrush.Color = LiveHudTheme.ParseHex(t?.TagUrgentBg, Color.FromArgb(0xFF, 0xD6, 0x15, 0x6C));
            HlwmVisibleTagBrush.Color = LiveHudTheme.ParseHex(t?.TagVisibleBg, Color.FromArgb(0xFF, 0x9C, 0xA6, 0x68));
            VisibleTagFg = LiveHudTheme.ParseHex(t?.TagVisibleFg, Color.FromArgb(0xFF, 0x14, 0x14, 0x14));
            OccupiedTagFg = LiveHudTheme.ParseHex(t?.TagOccupiedFg, Color.FromArgb(0xFF, 0xFF, 0xFF, 0xFF));
            EmptyTagFg = LiveHudTheme.ParseHex(t?.TagEmptyFg, Color.FromArgb(0xFF, 0xAB, 0xAB, 0xAB));
            SepGreen = LiveHudTheme.ParseHex(t?.SepFg, Color.FromArgb(0xFF, 0x34, 0x5F, 0x0C));
            TitleFg = LiveHudTheme.ParseHex(t?.TitleFg, Color.FromArgb(0xFF, 0xEF, 0xEF, 0xEF));
            DateMidFg = LiveHudTheme.ParseHex(t?.DateMidFg, Color.FromArgb(0xFF, 0x90, 0x90, 0x90));
            HlwmPanelBtnBrush.Color = LiveHudTheme.ParseHex(t?.PanelBtnBg, Color.FromArgb(0xFF, 0x24, 0x24, 0x24));
            HlwmPanelBtnFg = LiveHudTheme.ParseHex(t?.PanelBtnFg, DateMidFg);
            HlwmActiveHiBrush.Color = LiveHudTheme.ParseHex(t?.DecActiveOuter, Color.FromArgb(0xFF, 0x5D, 0x9E, 0x1C));
            HlwmActiveLoBrush.Color = LiveHudTheme.ParseHex(t?.DecActTabBg, Color.FromArgb(0xFF, 0x1A, 0x32, 0x05));
        }
    }

    private const TextFormatFlags DrawFlags =
        TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding | TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter;
    private const TextFormatFlags TitleDrawFlags =
        DrawFlags | TextFormatFlags.EndEllipsis;
    private const TextFormatFlags CenteredTabFlags =
        TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter | TextFormatFlags.HorizontalCenter | TextFormatFlags.EndEllipsis;

    private LiveHudSnapshot? _snapshot;
    private Rectangle _targetBounds;
    private Font _font;
    private Font _tabFont;
    private Font _tabBoldFont;
    private float _fontPixelSize;

    public bool HeaderOnly { get; set; }

    public bool BandOnly { get; set; }

    public TopBarForm()
    {
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        ShowInTaskbar = false;
        TopMost = true;
        BackColor = BarBg;

        _fontPixelSize = 11.5f;
        _font = CreateMonoFont(_fontPixelSize, FontStyle.Regular);
        _tabFont = CreateMonoFont(11.0f, FontStyle.Regular);
        _tabBoldFont = CreateMonoFont(11.0f, FontStyle.Bold);

        SetStyle(
            ControlStyles.AllPaintingInWmPaint
            | ControlStyles.UserPaint
            | ControlStyles.Opaque
            | ControlStyles.OptimizedDoubleBuffer,
            true);
        TabDragCoordinator.Register(this);
    }

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= (int)WINDOW_EX_STYLE.WS_EX_NOACTIVATE
                        | (int)WINDOW_EX_STYLE.WS_EX_TOOLWINDOW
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
            m.Result = (IntPtr)HtClient;
            return;
        }
        if (m.Msg == WmMouseActivate)
        {
            m.Result = (IntPtr)MaNoActivate;
            return;
        }
        base.WndProc(ref m);
    }

    private HitRegion? HitTestTopmost(Point pt)
    {
        for (int i = _hitRegions.Count - 1; i >= 0; i--)
        {
            if (_hitRegions[i].Rect.Contains(pt)) return _hitRegions[i];
        }
        return null;
    }

    internal object? DropTargetAt(Point pt)
    {
        var hit = HitTestTopmost(pt);
        if (hit is null) return null;
        return hit.Kind switch
        {
            "ws" => new { kind = "ws", index = hit.WsIndex },
            "badge" when hit.Badge is "sp" or "float" => new { kind = "badge", badge = hit.Badge },
            "tab" => new
            {
                kind = "tab",
                layer = hit.Layer ?? "tile",
                frameId = hit.FrameId,
                windowHash = hit.WindowHash,
                tabIndex = hit.TabIndex,
            },
            _ => null,
        };
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        if (TabDragCoordinator.IsDragActive) return;
        string? nextRow = null;
        int nextTab = -1;
        if (_hoveredRowKey is not null && _hoveredTabIndex >= 0)
        {
            for (int i = _hitRegions.Count - 1; i >= 0; i--)
            {
                var r = _hitRegions[i];
                if (r.Kind == "tab" && r.RowKey == _hoveredRowKey && r.TabIndex == _hoveredTabIndex)
                {
                    if (r.Rect.Contains(e.Location))
                    {
                        nextRow = _hoveredRowKey;
                        nextTab = _hoveredTabIndex;
                    }
                    break;
                }
            }
        }
        if (nextRow is null)
        {
            var hit = HitTestTopmost(e.Location);
            if (hit is { Kind: "tab" } && !string.IsNullOrEmpty(hit.RowKey))
            {
                nextRow = hit.RowKey;
                nextTab = hit.TabIndex;
            }
        }
        if (nextRow != _hoveredRowKey || nextTab != _hoveredTabIndex)
        {
            _hoveredRowKey = nextRow;
            _hoveredTabIndex = nextTab;
            Invalidate();
        }
    }

    protected override void OnMouseLeave(EventArgs e)
    {
        base.OnMouseLeave(e);
        if (_hoveredRowKey is not null || _hoveredTabIndex >= 0)
        {
            _hoveredRowKey = null;
            _hoveredTabIndex = -1;
            Invalidate();
        }
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        string screenId = _snapshot?.Screen ?? string.Empty;
        if (e.Button == MouseButtons.Left)
        {
            var hit = HitTestTopmost(e.Location);
            if (hit is null) return;
            if (hit.Kind == "ws")
            {
                HudClicked?.Invoke(JsonSerializer.Serialize(new { kind = "ws", screen = screenId, index = hit.WsIndex }));
            }
            else if (hit.Kind == "badge")
            {
                HudClicked?.Invoke(JsonSerializer.Serialize(new { kind = "badge", screen = screenId, badge = hit.Badge }));
            }
            else if (hit.Kind == "panel")
            {
                HudClicked?.Invoke(JsonSerializer.Serialize(new { kind = "panel", screen = screenId, panel = hit.Badge }));
            }
            else if (hit.Kind == "tab")
            {
                string clickJson = JsonSerializer.Serialize(new
                {
                    kind = "tab",
                    screen = screenId,
                    layer = hit.Layer,
                    frameId = hit.FrameId,
                    windowHash = hit.WindowHash,
                    tabIndex = hit.TabIndex,
                });
                var src = new TabDragSource(
                    screenId,
                    hit.Layer ?? "tile",
                    hit.FrameId,
                    hit.WindowHash,
                    hit.TabIndex,
                    hit.Label,
                    _snapshot?.IsNotionMode ?? false);
                TabDragCoordinator.BeginDrag(
                    this,
                    src,
                    clickJson,
                    Cursor.Position,
                    DeviceDpi,
                    json => HudClicked?.Invoke(json));
            }
            else if (hit.Kind == "title")
            {
                var src = new TabDragSource(
                    screenId,
                    "active",
                    null,
                    null,
                    null,
                    string.IsNullOrWhiteSpace(hit.Label) ? (_snapshot?.EffectiveTitle ?? "Window") : hit.Label,
                    _snapshot?.IsNotionMode ?? false);
                TabDragCoordinator.BeginDrag(
                    this,
                    src,
                    null,
                    Cursor.Position,
                    DeviceDpi,
                    json => HudClicked?.Invoke(json));
            }
        }
        else if (e.Button == MouseButtons.Right)
        {
            var targets = new List<object>();
            for (int i = _hitRegions.Count - 1; i >= 0; i--)
            {
                var r = _hitRegions[i];
                if (r.Kind == "tab" && r.Rect.Contains(e.Location))
                {
                    targets.Add(new
                    {
                        layer = r.Layer,
                        frameId = r.FrameId,
                        windowHash = r.WindowHash,
                        tabIndex = r.TabIndex,
                    });
                }
            }
            if (targets.Count > 0)
            {
                string json = JsonSerializer.Serialize(new { kind = "stackCycle", screen = screenId, targets });
                HudClicked?.Invoke(json);
            }
        }
    }

    public static int ComputeBarHeight(uint dpi)
    {
        float scale = Math.Max(1.0f, dpi / 96.0f);
        return Math.Max(16, (int)Math.Ceiling(LogicalHeight * scale));
    }

    public void UpdateSnapshot(
        LiveHudSnapshot snapshot,
        Rectangle monitorWorkArea,
        uint dpi,
        bool hiddenByFullscreen = false,
        bool forceRepaint = false,
        Rectangle? topAppBarRect = null,
        Rectangle? bottomAppBarRect = null)
    {
        _snapshot = snapshot;
        float scale = Math.Max(1.0f, dpi / 96.0f);
        int hdrTop = (snapshot.Pad is not null && snapshot.Pad.HeaderTop > 0)
            ? (int)Math.Ceiling(snapshot.Pad.HeaderTop * scale)
            : 0;
        int hdrBottom = (snapshot.Pad is not null && snapshot.Pad.HeaderBottom > 0)
            ? (int)Math.Ceiling(snapshot.Pad.HeaderBottom * scale)
            : 0;
        int padTop = BandOnly
            ? 0
            : HeaderOnly
                ? hdrTop
                : (snapshot.Pad is not null && snapshot.Pad.BarTop > 0)
                    ? (int)Math.Ceiling(snapshot.Pad.BarTop * scale)
                    : 0;
        int padBottom = BandOnly
            ? hdrBottom
            : HeaderOnly
                ? (snapshot.IsFloatingBelowHeaderMode ? 0 : hdrBottom)
                : (snapshot.Pad is not null && snapshot.Pad.BarBottom > 0)
                    ? (int)Math.Ceiling(snapshot.Pad.BarBottom * scale)
                    : 0;
        int rowH = ComputeBarHeight(dpi);
        int barH = rowH * (HeaderOnly && !BandOnly ? snapshot.HeaderBarRows : 1) + padTop + padBottom;
        bool isBottomBar = !HeaderOnly && snapshot.IsNotionMode;
        Rectangle anchorRect = isBottomBar
            ? (bottomAppBarRect is { Height: > 0, Width: > 0 } botRect ? botRect : monitorWorkArea)
            : (topAppBarRect is { Height: > 0, Width: > 0 } topRect ? topRect : monitorWorkArea);
        int barTop = isBottomBar
            ? (anchorRect.Bottom - barH)
            : anchorRect.Top + (BandOnly ? rowH + hdrTop : 0);
        var bounds = new Rectangle(anchorRect.Left, barTop, anchorRect.Width, barH);
        bool boundsChanged = _targetBounds != bounds;
        _targetBounds = bounds;

        float nextFontPx = Math.Clamp(11.5f * scale, 9.0f, 48.0f);
        if (Math.Abs(nextFontPx - _fontPixelSize) > 0.25f)
        {
            _fontPixelSize = nextFontPx;
            var old = _font;
            var oldT = _tabFont;
            var oldTB = _tabBoldFont;
            float tabPx = Math.Clamp(11.0f * scale, 9.0f, 44.0f);
            _font = CreateMonoFont(_fontPixelSize, FontStyle.Regular);
            _tabFont = CreateMonoFont(tabPx, FontStyle.Regular);
            _tabBoldFont = CreateMonoFont(tabPx, FontStyle.Bold);
            old.Dispose();
            oldT.Dispose();
            oldTB.Dispose();
        }

        if (hiddenByFullscreen)
        {
            _hoveredRowKey = null;
            _hoveredTabIndex = -1;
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
        _hoveredRowKey = null;
        _hoveredTabIndex = -1;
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
        var activeTagFg = isNotion ? NotionActiveTagFg : HlwmActiveTagFg;
        var urgentBrush = isNotion ? NotionUrgentTagBrush : HlwmUrgentTagBrush;
        var visibleBrush = isNotion ? NotionVisibleTagBrush : HlwmVisibleTagBrush;
        var visibleTagFg = isNotion ? NotionVisibleTagFg : VisibleTagFg;
        var occupiedTagFg = isNotion ? NotionOccupiedTagFg : OccupiedTagFg;
        var emptyTagFg = isNotion ? NotionEmptyTagFg : EmptyTagFg;
        var sepColor = isNotion ? NotionSepFg : SepGreen;
        var titleFg = isNotion ? NotionTitleFg : TitleFg;
        var dateMidFg = isNotion ? NotionDateMidFg : DateMidFg;
        var panelBtnBrush = isNotion ? NotionPanelBtnBrush : HlwmPanelBtnBrush;
        var panelBtnFg = isNotion ? NotionPanelBtnFg : HlwmPanelBtnFg;

        _hitRegions.Clear();
        g.Clear(barBg);

        if (Width <= 0 || Height <= 0) return;

        float scale = Math.Max(1.0f, DeviceDpi / 96.0f);
        int padX = (int)Math.Round(5.0f * scale);
        int cursorX = (int)Math.Round(2.0f * scale);

        if (BandOnly)
        {
            if (snap is not null && snap.IsNotionMode && snap.IsFloatingBelowHeaderMode)
            {
                int hdrBottom = (snap.Pad is not null && snap.Pad.HeaderBottom > 0)
                    ? (int)Math.Ceiling(snap.Pad.HeaderBottom * scale)
                    : 0;
                int bandH = Math.Max(1, Height - hdrBottom);
                DrawFloatingRows(g, snap, scale, 0, bandH);
            }
            return;
        }

        if (HeaderOnly)
        {
            if (snap is not null &&
                snap.IsNotionMode &&
                !string.Equals(snap.HeaderType, "hud_bar", StringComparison.OrdinalIgnoreCase) &&
                !snap.IsWsBarHeaderMode)
            {
                int hdrTop = (snap.Pad is not null && snap.Pad.HeaderTop > 0)
                    ? (int)Math.Ceiling(snap.Pad.HeaderTop * scale)
                    : 0;
                int hdrBottom = (!snap.IsFloatingBelowHeaderMode && snap.Pad is not null && snap.Pad.HeaderBottom > 0)
                    ? (int)Math.Ceiling(snap.Pad.HeaderBottom * scale)
                    : 0;
                int hdrY = hdrTop;
                int hdrH = Math.Max(1, Height - hdrTop - hdrBottom);
                if (string.Equals(snap.BaseHeaderType, "top_bar_overwrite", StringComparison.OrdinalIgnoreCase))
                {
                    DrawOverwriteBar(g, snap, scale, hdrY, hdrH);
                }
                else if (snap.IsFloatingBandHeaderMode)
                {
                    DrawFloatingBandBar(g, snap, scale, hdrY, hdrH);
                }
                else if (snap.IsFloatingBelowHeaderMode)
                {
                    bool anyFfActive = snap.FloatingBars.Any(b => b.Active);
                    DrawTilingRows(g, snap, scale, hdrY, hdrH, anyFfActive);
                }
                else if (snap.HeaderTabs is { } topHt)
                {
                    DrawCenteredHeaderTabs(
                        g, topHt, isNotion: true, scale,
                        cursorX + (int)Math.Round(6.0f * scale),
                        Width - (int)Math.Round(8.0f * scale),
                        emptyTagFg,
                        hdrY,
                        hdrH);
                }
            }
            return;
        }

        int barPadTop = (snap?.Pad is not null && snap.Pad.BarTop > 0)
            ? (int)Math.Ceiling(snap.Pad.BarTop * scale)
            : 0;
        int barPadBottom = (snap?.Pad is not null && snap.Pad.BarBottom > 0)
            ? (int)Math.Ceiling(snap.Pad.BarBottom * scale)
            : 0;
        int contentY = barPadTop;
        int contentH = Math.Max(1, Height - barPadTop - barPadBottom);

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
                    g.FillRectangle(activeBrush, cursorX, contentY, pillW, contentH);
                    DrawSegment(g, label, cursorX + padX, textW, activeTagFg, contentY, contentH);
                }
                else if (w.Urgent)
                {
                    g.FillRectangle(urgentBrush, cursorX, contentY, pillW, contentH);
                    DrawSegment(g, label, cursorX + padX, textW, Color.White, contentY, contentH);
                }
                else if (w.Visible)
                {
                    g.FillRectangle(visibleBrush, cursorX, contentY, pillW, contentH);
                    DrawSegment(g, label, cursorX + padX, textW, visibleTagFg, contentY, contentH);
                }
                else
                {
                    var fg = w.Count > 0 ? occupiedTagFg : emptyTagFg;
                    DrawSegment(g, label, cursorX + padX, textW, fg, contentY, contentH);
                }
                _hitRegions.Add(new HitRegion(new Rectangle(cursorX, contentY, pillW, contentH), "ws", WsIndex: w.Index));
                cursorX += pillW;
            }

            // Separator after tags
            const string sep = "| ";
            int sepW = MeasureWidth(g, sep);
            DrawSegment(g, sep, cursorX, sepW, sepColor, contentY, contentH);
            cursorX += sepW;
        }

        // Compute right-aligned clock and status badges first so title, ws_bar,
        // and center-aligned headerTabs stay clear of badges and the clock.
        var now = DateTime.Now;
        string hour = now.ToString("%h", CultureInfo.InvariantCulture);
        string minPart = now.ToString(":mm", CultureInfo.InvariantCulture);
        string yearMonth = now.ToString("yyyy-MM-", CultureInfo.InvariantCulture);
        string dd = now.ToString("dd", CultureInfo.InvariantCulture);
        string ampmDow = (now.Hour >= 12 ? "PM" : "AM") + "." + now.ToString("ddd", CultureInfo.InvariantCulture)[..2];
        const string sepL = "| ";
        const string sepMid = " | ";
        const string sepR = " |";

        int wSepL = MeasureWidth(g, sepL);
        int wHr = MeasureWidth(g, hour);
        int wMin = MeasureWidth(g, minPart);
        int wSepMid = MeasureWidth(g, sepMid);
        int wYm = MeasureWidth(g, yearMonth);
        int wDd = MeasureWidth(g, dd);
        int wAmPmDow = MeasureWidth(g, ampmDow);
        int wSepR = MeasureWidth(g, sepR);
        int totalW = wSepL + wHr + wMin + wSepMid + wYm + wDd + wSepMid + wAmPmDow + wSepR;

        int clockX = Math.Max(cursorX + 8, Width - totalW - (int)Math.Round(6.0f * scale));
        int rx = clockX;
        int rightLimitX = clockX - (int)Math.Round(6.0f * scale);

        // Right-side status badges before the clock: float (⧉N), scratchpad (SP:N), VMs (VM:N).
        if (snap is not null)
        {
            int badgeRight = rightLimitX;
            int badgePad = (int)Math.Round(4.0f * scale);
            int badgeGap = (int)Math.Round(3.0f * scale);
            void DrawBadge(string text, string badgeId, bool highlight)
            {
                int tw = MeasureWidth(g, text);
                int bw = tw + badgePad * 2;
                int bx = badgeRight - bw;
                if (bx <= cursorX + 4) return;
                if (highlight)
                {
                    g.FillRectangle(activeBrush, bx, contentY, bw, contentH);
                }
                DrawSegment(g, text, bx + badgePad, tw, highlight ? activeTagFg : dateMidFg, contentY, contentH);
                _hitRegions.Add(new HitRegion(new Rectangle(bx, contentY, bw, contentH), "badge", Badge: badgeId));
                badgeRight = bx - badgeGap;
            }

            void DrawPanelBtn(string text, string panelId, bool highlight = false)
            {
                int tw = MeasureWidth(g, text);
                int bw = tw + badgePad * 2;
                int bx = badgeRight - bw;
                if (bx <= cursorX + 4) return;
                g.FillRectangle(highlight ? activeBrush : panelBtnBrush, bx, contentY + 1, bw, Math.Max(1, contentH - 2));
                DrawSegment(g, text, bx + badgePad, tw, highlight ? activeTagFg : panelBtnFg, contentY, contentH);
                _hitRegions.Add(new HitRegion(new Rectangle(bx, contentY, bw, contentH), "panel", Badge: panelId));
                badgeRight = bx - badgeGap;
            }

            if (snap.FloatCount > 0) DrawBadge($"⧉{snap.FloatCount}", "float", false);
            if (snap.SpCount > 0) DrawBadge($"SP:{snap.SpCount}", "sp", snap.SpVisible || snap.SpFocused);
            bool hasVmBadge = snap.VmCount > 0;
            if (hasVmBadge) DrawBadge($"VM:{snap.VmCount}", "vm", snap.VmActive);

            DrawPanelBtn("D/L", "theme");
            DrawPanelBtn("BG", "bg");
            DrawPanelBtn("HUD", "hud", snap.HudVisible);
            DrawPanelBtn("$", "shell");
            DrawPanelBtn("KB", "kb");
            DrawPanelBtn("MON", "mon");
            if (!hasVmBadge) DrawPanelBtn("VM", "vm");
            DrawPanelBtn("WS", "ws");
            DrawPanelBtn("G", "goto");
            DrawPanelBtn("R", "rules");
            DrawPanelBtn(":", "cmd");
            DrawPanelBtn("?", "help");

            rightLimitX = badgeRight;
        }

        DrawSegment(g, sepL, rx, wSepL, sepColor, contentY, contentH); rx += wSepL;
        DrawSegment(g, hour, rx, wHr, titleFg, contentY, contentH); rx += wHr;
        DrawSegment(g, minPart, rx, wMin, dateMidFg, contentY, contentH); rx += wMin;
        DrawSegment(g, sepMid, rx, wSepMid, sepColor, contentY, contentH); rx += wSepMid;
        DrawSegment(g, yearMonth, rx, wYm, dateMidFg, contentY, contentH); rx += wYm;
        DrawSegment(g, dd, rx, wDd, titleFg, contentY, contentH); rx += wDd;
        DrawSegment(g, sepMid, rx, wSepMid, sepColor, contentY, contentH); rx += wSepMid;
        DrawSegment(g, ampmDow, rx, wAmPmDow, dateMidFg, contentY, contentH); rx += wAmPmDow;
        DrawSegment(g, sepR, rx, wSepR, sepColor, contentY, contentH);

        if (snap is not null)
        {
            bool showInlineHeaderTabs =
                !isNotion &&
                !string.Equals(snap.HeaderType, "hud_bar", StringComparison.OrdinalIgnoreCase) &&
                snap.HeaderTabs is not null;
            // ws_bar: floating buttons after the title and a divider,
            // position-matched and clipped to the leftover title zone.
            bool showWsBars = isNotion && snap.IsWsBarHeaderMode && snap.FloatingBars.Count > 0;
            int wsRegionMin = cursorX;
            if (!showInlineHeaderTabs)
            {
                // Active window title
                string title = (snap.EffectiveTitle ?? string.Empty).Trim();
                if (title.Length > 0)
                {
                    int maxTitleW = rightLimitX - cursorX - (int)Math.Round(6.0f * scale);
                    if (maxTitleW > 24)
                    {
                        string clipped = title.Length > 64 ? string.Concat(title.AsSpan(0, 63), "~") : title;
                        var titleRect = new Rectangle(cursorX, contentY, maxTitleW, contentH);
                        TextRenderer.DrawText(g, clipped, _font, titleRect, titleFg, TitleDrawFlags);
                        int drawnTitleW = Math.Min(MeasureWidth(g, clipped), maxTitleW);
                        _hitRegions.Add(new HitRegion(new Rectangle(cursorX, contentY, drawnTitleW, contentH), "title", Label: clipped));
                        wsRegionMin = cursorX + drawnTitleW;
                    }
                }
            }
            if (showWsBars)
            {
                if (wsRegionMin > cursorX)
                {
                    const string div = "| ";
                    int divW = MeasureWidth(g, div);
                    DrawSegment(g, div, wsRegionMin + (int)Math.Round(4.0f * scale), divW, sepColor, contentY, contentH);
                    wsRegionMin += (int)Math.Round(4.0f * scale) + divW;
                }
                int regionMax = Math.Max(wsRegionMin + 24, rightLimitX);
                DrawFloatingRows(g, snap, scale, contentY, contentH, regionMin: wsRegionMin, regionMax: regionMax);
            }
        }

        // Momentary center-aligned beveled tab strip (hlwm top bar)
        if (snap is not null &&
            !isNotion &&
            !string.Equals(snap.HeaderType, "hud_bar", StringComparison.OrdinalIgnoreCase) &&
            snap.HeaderTabs is { } ht)
        {
            int? drawnLeftX = DrawCenteredHeaderTabs(
                g, ht, isNotion: false, scale,
                cursorX + (int)Math.Round(8.0f * scale),
                rightLimitX - (int)Math.Round(4.0f * scale),
                emptyTagFg,
                contentY,
                contentH);
            string title = (snap.EffectiveTitle ?? string.Empty).Trim();
            int titleLimitX = drawnLeftX ?? (rightLimitX - (int)Math.Round(4.0f * scale));
            int maxTitleW = titleLimitX - cursorX - (int)Math.Round(8.0f * scale);
            if (title.Length > 0 && maxTitleW > 32)
            {
                var titleRect = new Rectangle(cursorX, contentY, maxTitleW, contentH);
                TextRenderer.DrawText(g, title, _font, titleRect, titleFg, TitleDrawFlags);
                int drawnTitleW = Math.Min(MeasureWidth(g, title), maxTitleW);
                _hitRegions.Add(new HitRegion(new Rectangle(cursorX, contentY, drawnTitleW, contentH), "title", Label: title));
            }
        }
    }

    private int? DrawCenteredHeaderTabs(
        Graphics g,
        LiveHudHeaderTabs ht,
        bool isNotion,
        float scale,
        int minX,
        int maxRightX,
        Color titleFg,
        Color visibleTagFg,
        Color emptyTagFg)
        => DrawCenteredHeaderTabs(g, ht, isNotion, scale, minX, maxRightX, emptyTagFg);

    private int? DrawCenteredHeaderTabs(
        Graphics g,
        LiveHudHeaderTabs ht,
        bool isNotion,
        float scale,
        int minX,
        int maxRightX,
        Color emptyTagFg,
        int contentY = 0,
        int contentH = -1)
    {
        int bandH = contentH > 0 ? contentH : Height;
        int availW = maxRightX - minX;
        if (availW <= 40) return null;

        int bevel = Math.Max(1, (int)Math.Round(1.0f * scale));
        int textPad = Math.Max(4, (int)Math.Round(6.0f * scale));
        int markInset = bevel + Math.Max(1, (int)Math.Round(1.5f * scale));
        int markArm = Math.Max(4, (int)Math.Round(6.0f * scale));
        int markStroke = Math.Max(1, (int)Math.Round(2.0f * scale));

        bool isGroupActive = ht.Active;
        var tabs = ht.Tabs ?? [];
        int activeIdx = tabs.Count == 0 ? 0 : Math.Clamp(ht.ActiveTab, 0, tabs.Count - 1);
        int segGap = tabs.Count > 1 ? bevel : 0;

        var items = new List<(string Text, int Width, Brush Bg, Brush Hi, Brush Lo, Color Fg, Font Font, bool IsTagged, bool BrightMark)>();
        if (tabs.Count == 0)
        {
            const string emptyText = "<empty>";
            var bg = isNotion ? (isGroupActive ? NotionTabEmptyActBrush : NotionTabUnfInactBrush) : HlwmTabActInactBrush;
            var hi = isNotion ? (isGroupActive ? NotionActiveHiBrush : NotionTabUnfInactHiBrush) : HlwmTabActInactHiBrush;
            var lo = isNotion ? (isGroupActive ? NotionActiveLoBrush : NotionTabUnfInactLoBrush) : HlwmTabActInactLoBrush;
            var fg = isNotion ? (isGroupActive ? NotionMarkDimBrush.Color : NotionEmptyTagFg) : emptyTagFg;
            int ew = Math.Clamp(MeasureWidth(g, emptyText, _tabFont) + (int)Math.Round(24.0f * scale), (int)Math.Round(110.0f * scale), (int)Math.Round(220.0f * scale));
            items.Add((emptyText, ew, bg, hi, lo, fg, _tabFont, false, false));
        }
        else
        {
            var tagged = ht.TaggedTabs;
            var urgent = ht.UrgentTabs;
            var pseudo = ht.PseudoTabs;

            for (int i = 0; i < tabs.Count; i++)
            {
                bool isSel = i == activeIdx;
                bool isTag = tagged is not null && i < tagged.Count && tagged[i];
                bool isUrg = urgent is not null && i < urgent.Count && urgent[i];
                bool isPsu = pseudo is not null && i < pseudo.Count && pseudo[i];
                string baseName = tabs[i] ?? "Window";
                string txt = isPsu ? $"{baseName} ◰" : baseName;

                Brush bg, hi, lo;
                Color fg;
                Font segFont;
                if (isNotion)
                {
                    if (isUrg)
                    {
                        bg = isSel ? NotionUrgentSelBrush : NotionUrgentTagBrush;
                        hi = NotionUrgentBorderBrush;
                        lo = NotionUrgentBorderBrush;
                        fg = Color.White;
                        segFont = isSel ? _tabBoldFont : _tabFont;
                    }
                    else if (isGroupActive && isSel)
                    {
                        bg = NotionActiveTagBrush;
                        hi = NotionActiveHiBrush;
                        lo = NotionActiveLoBrush;
                        fg = Color.White;
                        segFont = _tabBoldFont;
                    }
                    else if (isGroupActive)
                    {
                        bg = NotionTabActInactBrush;
                        hi = NotionTabActInactHiBrush;
                        lo = NotionTabActInactLoBrush;
                        fg = NotionTabActInactFg;
                        segFont = _tabFont;
                    }
                    else if (isSel)
                    {
                        bg = NotionTabUnfActBrush;
                        hi = NotionTabUnfActHiBrush;
                        lo = NotionTabUnfActLoBrush;
                        fg = NotionVisibleTagFg;
                        segFont = _tabFont;
                    }
                    else
                    {
                        bg = NotionTabUnfInactBrush;
                        hi = NotionTabUnfInactHiBrush;
                        lo = NotionTabUnfInactLoBrush;
                        fg = NotionTabUnfInactFg;
                        segFont = _tabFont;
                    }
                }
                else
                {
                    if (isUrg)
                    {
                        bg = HlwmUrgentTagBrush;
                        hi = HlwmUrgentHiBrush;
                        lo = HlwmUrgentLoBrush;
                        fg = Color.White;
                        segFont = isSel ? _tabBoldFont : _tabFont;
                    }
                    else if (isGroupActive && isSel)
                    {
                        bg = HlwmActiveTagBrush;
                        hi = HlwmActiveHiBrush;
                        lo = HlwmActiveLoBrush;
                        fg = Color.White;
                        segFont = _tabBoldFont;
                    }
                    else if (isGroupActive)
                    {
                        bg = HlwmTabActInactBrush;
                        hi = HlwmTabActInactHiBrush;
                        lo = HlwmTabActInactLoBrush;
                        fg = TitleFg;
                        segFont = _tabFont;
                    }
                    else if (isSel)
                    {
                        bg = HlwmVisibleTagBrush;
                        hi = HlwmVisibleHiBrush;
                        lo = HlwmVisibleLoBrush;
                        fg = VisibleTagFg;
                        segFont = _tabFont;
                    }
                    else
                    {
                        bg = HlwmTabUnfInactBrush;
                        hi = HlwmTabUnfInactHiBrush;
                        lo = HlwmTabUnfInactLoBrush;
                        fg = emptyTagFg;
                        segFont = _tabFont;
                    }
                }
                int tw = Math.Clamp(MeasureWidth(g, txt, segFont) + (int)Math.Round(24.0f * scale), (int)Math.Round(96.0f * scale), (int)Math.Round(220.0f * scale));
                items.Add((txt, tw, bg, hi, lo, fg, segFont, isTag, isSel || isGroupActive));
            }
        }

        int totalGap = segGap * Math.Max(0, items.Count - 1);
        int rawTabSum = 0;
        foreach (var it in items) rawTabSum += it.Width;
        int rawGroupW = rawTabSum + totalGap;
        float scaleDown = rawGroupW > availW ? Math.Max(0.1f, (availW - totalGap) / (float)Math.Max(1, rawTabSum)) : 1.0f;
        int drawnGroupW = Math.Min(availW, rawGroupW);
        int maxX = Math.Max(minX, maxRightX - drawnGroupW);
        int idealX = (Width - drawnGroupW) / 2;
        int startX = Math.Clamp(idealX, minX, maxX);
        int gx = startX;

        for (int i = 0; i < items.Count; i++)
        {
            var it = items[i];
            int bw = (int)Math.Round(it.Width * scaleDown);
            if (bw < 8) continue;
            var segRect = new Rectangle(gx, contentY, bw, bandH);
            if (tabs.Count > 0)
            {
                _hitRegions.Add(new HitRegion(
                    segRect,
                    "tab",
                    Layer: ht.Layer ?? "float",
                    FrameId: ht.FrameId,
                    WindowHash: ht.WindowHash,
                    TabIndex: i,
                    RowKey: $"ht:{ht.FrameId ?? ht.WindowHash?.ToString() ?? "0"}",
                    Label: it.Text));
            }
            DrawBeveledBox(g, segRect, it.Bg, it.Hi, it.Lo, bevel);
            if (it.IsTagged && segRect.Width > markInset * 2 + markArm && segRect.Height > markInset + markArm)
            {
                var markBrush = it.BrightMark ? Brushes.White : NotionMarkDimBrush;
                g.FillRectangle(markBrush, segRect.Right - markInset - markArm, segRect.Top + markInset, markArm, markStroke);
                g.FillRectangle(markBrush, segRect.Right - markInset - markStroke, segRect.Top + markInset, markStroke, markArm);
            }
            if (segRect.Width > textPad * 2 + 4)
            {
                var labelRect = new Rectangle(segRect.X + textPad, contentY, segRect.Width - textPad * 2, bandH);
                TextRenderer.DrawText(g, it.Text, it.Font, labelRect, it.Fg, CenteredTabFlags);
            }
            gx += bw + (i < items.Count - 1 ? segGap : 0);
        }
        return startX;
    }

    /// <summary>
    /// `top_bar_overwrite`: tiling segments position-matched along the band with
    /// floating rows superimposed (x-offset cascade on overlap). Focus flips both
    /// emphasis and z-order: the focused group paints front and bright, the other
    /// paints behind and muted.
    /// </summary>
    private void DrawOverwriteBar(Graphics g, LiveHudSnapshot snap, float scale, int y, int h)
    {
        bool anyFfActive = snap.FloatingBars.Any(b => b.Active);
        if (anyFfActive)
        {
            DrawTilingRows(g, snap, scale, y, h, true);
            DrawFloatingRows(g, snap, scale, y, h);
        }
        else
        {
            DrawFloatingRows(g, snap, scale, y, h);
            DrawTilingRows(g, snap, scale, y, h, false);
        }
    }

    /// <summary>
    /// `top_bar_floating_above`: dedicated top-most band. Upper row holds floating
    /// rows, lower row holds tiling segments; same focus-driven emphasis flip.
    /// </summary>
    private void DrawFloatingBandBar(Graphics g, LiveHudSnapshot snap, float scale, int y, int h)
    {
        bool anyFfActive = snap.FloatingBars.Any(b => b.Active);
        int rowH = h / 2;
        DrawFloatingRows(g, snap, scale, y, rowH);
        DrawTilingRows(g, snap, scale, y + rowH, h - rowH, anyFfActive);
    }

    private void DrawTilingRows(Graphics g, LiveHudSnapshot snap, float scale, int y, int h, bool muted)
    {
        bool msplit = snap.IsMsplitHeader;
        foreach (var f in snap.Frames)
        {
            if (msplit && !f.IsTopRow) continue;
            DrawPositionedRow(
                g, f.Tabs, f.ActiveTab, f.Active, f.TaggedTabs, f.UrgentTabs, null,
                (float)f.X * Width, (float)f.W * Width, y, h, scale, muted,
                $"tile:{f.Id}", "tile", f.Id, null);
        }
    }

    private void DrawFloatingRows(Graphics g, LiveHudSnapshot snap, float scale, int y, int h, float regionMin = 0.0f, int? regionMax = null)
    {
        int rMax = regionMax ?? Width;
        // Cascade geometry in payload order (stable under focus changes), then
        // paint inactive rows first so an active row always lands in front.
        var placed = new List<(float L, float R)>();
        var draws = new List<(LiveHudFloatingBar B, float Cx, float Cw)>();
        foreach (var b in snap.FloatingBars)
        {
            float bx = (float)b.X * Width;
            float bw = (float)b.W * Width;
            int overlaps = placed.Count(p => p.L < bx + bw && bx < p.R);
            placed.Add((bx, bx + bw));
            float cx = Math.Max(bx + overlaps * 10.0f * scale, regionMin);
            float cw = Math.Min(bx + bw, rMax) - cx;
            if (cw <= 24.0f) continue;
            draws.Add((b, cx, cw));
        }
        int drawIdx = 0;
        foreach (bool paintActive in new[] { false, true })
        {
            foreach (var (b, cx, cw) in draws.Where(d => d.B.Active == paintActive))
            {
                string rowKey = b.FrameId is not null
                    ? $"float:{b.FrameId}"
                    : b.WindowHash is not null
                        ? $"float:w{b.WindowHash}"
                        : $"float:#{drawIdx}";
                drawIdx++;
                DrawPositionedRow(
                    g, b.Tabs, b.ActiveTab, b.Active, b.TaggedTabs, b.UrgentTabs, b.PseudoTabs,
                    cx, cw, y, h, scale, !b.Active,
                    rowKey, "float", b.FrameId, b.WindowHash);
            }
        }
    }

    private void DrawPositionedRow(
        Graphics g,
        List<string>? tabs,
        int activeIdx,
        bool groupActive,
        List<bool>? tagged,
        List<bool>? urgent,
        List<bool>? pseudo,
        float x,
        float width,
        int y,
        int h,
        float scale,
        bool muted,
        string rowKey,
        string layer,
        string? frameId,
        long? windowHash)
    {
        int x0 = Math.Max(0, (int)Math.Round(x));
        float availW = Math.Min(x + width, Width) - x0;
        if (availW <= 24 || h < 8) return;

        int bevel = Math.Max(1, (int)Math.Round(1.0f * scale));
        int textPad = Math.Max(4, (int)Math.Round(6.0f * scale));
        int markInset = bevel + Math.Max(1, (int)Math.Round(1.5f * scale));
        int markArm = Math.Max(4, (int)Math.Round(6.0f * scale));
        int markStroke = Math.Max(1, (int)Math.Round(2.0f * scale));

        bool empty = tabs is null || tabs.Count == 0;
        var names = new List<string>();
        if (empty)
        {
            names.Add("<empty>");
        }
        else
        {
            for (int i = 0; i < tabs!.Count; i++)
            {
                bool isPsu = pseudo is not null && i < pseudo.Count && pseudo[i];
                string baseName = tabs[i] ?? "Window";
                names.Add(isPsu ? $"{baseName} ◰" : baseName);
            }
        }
        int sel = empty ? -1 : Math.Clamp(activeIdx, 0, names.Count - 1);
        int segGap = names.Count > 1 ? bevel : 0;

        var widths = new List<int>(names.Count);
        foreach (string n in names)
        {
            widths.Add(Math.Clamp(
                MeasureWidth(g, n, _tabFont) + (int)Math.Round(24.0f * scale),
                (int)Math.Round(96.0f * scale),
                (int)Math.Round(220.0f * scale)));
        }
        int totalGap = segGap * Math.Max(0, names.Count - 1);
        int rawSum = 0;
        foreach (int w0 in widths) rawSum += w0;
        float scaleDown = rawSum + totalGap > availW
            ? Math.Max(0.1f, (availW - totalGap) / Math.Max(1, rawSum))
            : 1.0f;

        var finalWidths = new int[names.Count];
        for (int i = 0; i < names.Count; i++) finalWidths[i] = (int)Math.Round(widths[i] * scaleDown);

        // In-place accordion hover
        if (_hoveredRowKey == rowKey && _hoveredTabIndex >= 0 && _hoveredTabIndex < names.Count &&
            names.Count > 1 && rawSum + totalGap > availW)
        {
            int hi = _hoveredTabIndex;
            float usable = Math.Max(1.0f, availW - totalGap);
            float expW = Math.Max(finalWidths[hi], Math.Min(widths[hi], usable * 0.5f));
            float otherRaw = Math.Max(1, rawSum - widths[hi]);
            float otherScale = Math.Max(0.08f, Math.Max(0.0f, usable - expW) / otherRaw);
            for (int i = 0; i < names.Count; i++)
            {
                finalWidths[i] = i == hi ? (int)Math.Round(expW) : (int)Math.Round(widths[i] * otherScale);
            }
        }

        int gx = x0;
        for (int i = 0; i < names.Count; i++)
        {
            int w = finalWidths[i];
            if (w < 8) continue;
            int segW = Math.Min(w, (int)(x0 + availW - gx));
            if (segW < 8) break;
            if (!empty)
            {
                _hitRegions.Add(new HitRegion(
                    new Rectangle(gx, y, segW, h),
                    "tab",
                    Layer: layer,
                    FrameId: frameId,
                    WindowHash: windowHash,
                    TabIndex: i,
                    RowKey: rowKey,
                    Label: names[i]));
            }

            bool isSel = i == sel;
            bool isTag = tagged is not null && i < tagged.Count && tagged[i];
            bool isUrg = urgent is not null && i < urgent.Count && urgent[i];

            Brush bg, hi, lo;
            Color fg;
            Font segFont;
            if (isUrg)
            {
                bg = isSel ? NotionUrgentSelBrush : NotionUrgentTagBrush;
                hi = NotionUrgentBorderBrush;
                lo = NotionUrgentBorderBrush;
                fg = Color.White;
                segFont = isSel ? _tabBoldFont : _tabFont;
            }
            else if (muted || empty)
            {
                bg = NotionTabUnfInactBrush;
                hi = NotionTabUnfInactHiBrush;
                lo = NotionTabUnfInactLoBrush;
                fg = NotionTabUnfInactFg;
                segFont = _tabFont;
            }
            else if (groupActive && isSel)
            {
                bg = NotionActiveTagBrush;
                hi = NotionActiveHiBrush;
                lo = NotionActiveLoBrush;
                fg = Color.White;
                segFont = _tabBoldFont;
            }
            else if (groupActive)
            {
                bg = NotionTabActInactBrush;
                hi = NotionTabActInactHiBrush;
                lo = NotionTabActInactLoBrush;
                fg = NotionTabActInactFg;
                segFont = _tabFont;
            }
            else if (isSel)
            {
                bg = NotionTabUnfActBrush;
                hi = NotionTabUnfActHiBrush;
                lo = NotionTabUnfActLoBrush;
                fg = NotionVisibleTagFg;
                segFont = _tabFont;
            }
            else
            {
                bg = NotionTabUnfInactBrush;
                hi = NotionTabUnfInactHiBrush;
                lo = NotionTabUnfInactLoBrush;
                fg = NotionTabUnfInactFg;
                segFont = _tabFont;
            }

            var segRect = new Rectangle(gx, y, segW, h);
            DrawBeveledBox(g, segRect, bg, hi, lo, bevel);
            if (isTag && segRect.Width > markInset * 2 + markArm && segRect.Height > markInset + markArm)
            {
                g.FillRectangle(Brushes.White, segRect.Right - markInset - markArm, segRect.Top + markInset, markArm, markStroke);
                g.FillRectangle(Brushes.White, segRect.Right - markInset - markStroke, segRect.Top + markInset, markStroke, markArm);
            }
            if (segRect.Width > textPad * 2 + 4)
            {
                var labelRect = new Rectangle(segRect.X + textPad, y, segRect.Width - textPad * 2, h);
                TextRenderer.DrawText(g, names[i], segFont, labelRect, fg, CenteredTabFlags);
            }
            gx += segW + segGap;
            if (gx >= x0 + availW) break;
        }
    }

    private static void DrawBeveledBox(Graphics g, Rectangle rect, Brush fillBrush, Brush hiBrush, Brush loBrush, int t)
    {
        if (rect.Width <= 0 || rect.Height <= 0) return;
        g.FillRectangle(fillBrush, rect);
        g.FillRectangle(hiBrush, rect.X, rect.Y, rect.Width, Math.Min(t, rect.Height));
        g.FillRectangle(hiBrush, rect.X, rect.Y, Math.Min(t, rect.Width), rect.Height);
        g.FillRectangle(loBrush, rect.X, rect.Bottom - t, rect.Width, Math.Min(t, rect.Height));
        g.FillRectangle(loBrush, rect.Right - t, rect.Y, Math.Min(t, rect.Width), rect.Height);
    }

    private int MeasureWidth(Graphics g, string text) => MeasureWidth(g, text, _font);

    private int MeasureWidth(Graphics g, string text, Font font)
    {
        var sz = TextRenderer.MeasureText(
            g,
            text,
            font,
            new Size(int.MaxValue, Height),
            TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding | TextFormatFlags.SingleLine);
        return sz.Width;
    }

    private void DrawSegment(Graphics g, string text, int x, int width, Color fg, int y = 0, int h = -1)
    {
        var rect = new Rectangle(x, y, Math.Max(1, width + 2), h > 0 ? h : Height);
        TextRenderer.DrawText(g, text, _font, rect, fg, DrawFlags);
    }

    private static Font CreateMonoFont(float pixelSize, FontStyle style)
    {
        try
        {
            return new Font("Cascadia Mono", pixelSize, style, GraphicsUnit.Pixel);
        }
        catch
        {
            return new Font("Consolas", pixelSize, style, GraphicsUnit.Pixel);
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            TabDragCoordinator.Unregister(this);
            _font.Dispose();
            _tabFont.Dispose();
            _tabBoldFont.Dispose();
        }
        base.Dispose(disposing);
    }
}
