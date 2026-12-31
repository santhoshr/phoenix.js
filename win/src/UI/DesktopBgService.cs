using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using PhoenixWin.Win32;
using Windows.Win32;
using Windows.Win32.Foundation;
using WinFormsTimer = System.Windows.Forms.Timer;

namespace PhoenixWin.UI;

public sealed class LiveHudPad
{
    [JsonPropertyName("top")] public double Top { get; set; }
    [JsonPropertyName("right")] public double Right { get; set; }
    [JsonPropertyName("bottom")] public double Bottom { get; set; }
    [JsonPropertyName("left")] public double Left { get; set; }
    [JsonPropertyName("barTop")] public double BarTop { get; set; }
    [JsonPropertyName("barBottom")] public double BarBottom { get; set; }
    [JsonPropertyName("headerTop")] public double HeaderTop { get; set; }
    [JsonPropertyName("headerBottom")] public double HeaderBottom { get; set; }
}

public sealed class LiveHudFrame
{
    [JsonPropertyName("id")] public string Id { get; set; } = string.Empty;
    [JsonPropertyName("x")] public double X { get; set; }
    [JsonPropertyName("y")] public double Y { get; set; }
    [JsonPropertyName("w")] public double W { get; set; }
    [JsonPropertyName("h")] public double H { get; set; }
    [JsonPropertyName("active")] public bool Active { get; set; }
    [JsonPropertyName("layout")] public string Layout { get; set; } = "vertical";
    [JsonPropertyName("count")] public int Count { get; set; }
    [JsonPropertyName("title")] public string Title { get; set; } = string.Empty;
    [JsonPropertyName("activeTab")] public int ActiveTab { get; set; }
    [JsonPropertyName("tabs")] public List<string>? Tabs { get; set; }
    [JsonPropertyName("taggedTabs")] public List<bool>? TaggedTabs { get; set; }
    [JsonPropertyName("urgentTabs")] public List<bool>? UrgentTabs { get; set; }
    [JsonPropertyName("urgent")] public bool Urgent { get; set; }
    [JsonPropertyName("topRow")] public bool? TopRow { get; set; }

    [JsonIgnore] public bool IsTopRow => TopRow ?? true;
}

public sealed class LiveHudWorkspace
{
    [JsonPropertyName("index")] public int Index { get; set; }
    [JsonPropertyName("name")] public string Name { get; set; } = string.Empty;
    [JsonPropertyName("count")] public int Count { get; set; }
    [JsonPropertyName("active")] public bool Active { get; set; }
    [JsonPropertyName("visible")] public bool Visible { get; set; }
    [JsonPropertyName("urgent")] public bool Urgent { get; set; }
}

public sealed class LiveHudHeaderTabs
{
    [JsonPropertyName("label")] public string Label { get; set; } = string.Empty;
    [JsonPropertyName("active")] public bool Active { get; set; }
    [JsonPropertyName("activeTab")] public int ActiveTab { get; set; }
    [JsonPropertyName("tabs")] public List<string>? Tabs { get; set; }
    [JsonPropertyName("taggedTabs")] public List<bool>? TaggedTabs { get; set; }
    [JsonPropertyName("urgentTabs")] public List<bool>? UrgentTabs { get; set; }
    [JsonPropertyName("pseudoTabs")] public List<bool>? PseudoTabs { get; set; }
    [JsonPropertyName("frameId")] public string? FrameId { get; set; }
    [JsonPropertyName("windowHash")] public long? WindowHash { get; set; }
    [JsonPropertyName("layer")] public string? Layer { get; set; }
}

public sealed class LiveHudFloatingBar
{
    [JsonPropertyName("label")] public string Label { get; set; } = string.Empty;
    [JsonPropertyName("active")] public bool Active { get; set; }
    [JsonPropertyName("activeTab")] public int ActiveTab { get; set; }
    [JsonPropertyName("tabs")] public List<string>? Tabs { get; set; }
    [JsonPropertyName("taggedTabs")] public List<bool>? TaggedTabs { get; set; }
    [JsonPropertyName("urgentTabs")] public List<bool>? UrgentTabs { get; set; }
    [JsonPropertyName("pseudoTabs")] public List<bool>? PseudoTabs { get; set; }
    [JsonPropertyName("x")] public double X { get; set; }
    [JsonPropertyName("w")] public double W { get; set; }
    [JsonPropertyName("frameId")] public string? FrameId { get; set; }
    [JsonPropertyName("windowHash")] public long? WindowHash { get; set; }
}

public sealed class LiveHudTitleBar
{
    [JsonPropertyName("frameId")] public string FrameId { get; set; } = string.Empty;
    [JsonPropertyName("x")] public double X { get; set; }
    [JsonPropertyName("y")] public double Y { get; set; }
    [JsonPropertyName("w")] public double W { get; set; }
    [JsonPropertyName("h")] public double H { get; set; }
    [JsonPropertyName("tileX")] public double? TileX { get; set; }
    [JsonPropertyName("tileY")] public double? TileY { get; set; }
    [JsonPropertyName("tileW")] public double? TileW { get; set; }
    [JsonPropertyName("tileH")] public double? TileH { get; set; }
    [JsonPropertyName("active")] public bool Active { get; set; }
    [JsonPropertyName("activeTab")] public int ActiveTab { get; set; }
    [JsonPropertyName("tabIndices")] public List<int>? TabIndices { get; set; }
    [JsonPropertyName("tabs")] public List<string>? Tabs { get; set; }
    [JsonPropertyName("taggedTabs")] public List<bool>? TaggedTabs { get; set; }
    [JsonPropertyName("urgentTabs")] public List<bool>? UrgentTabs { get; set; }
    [JsonPropertyName("pseudoTabs")] public List<bool>? PseudoTabs { get; set; }

    [JsonIgnore] public double ResolvedTileX => TileX ?? X;
    [JsonIgnore] public double ResolvedTileY => TileY ?? Y;
    [JsonIgnore] public double ResolvedTileW => TileW ?? W;
    [JsonIgnore] public double ResolvedTileH => TileH ?? H;
}

public sealed class LiveHudTheme
{
    [JsonPropertyName("name")] public string? Name { get; set; }
    [JsonPropertyName("desktopBg")] public string? DesktopBg { get; set; }
    [JsonPropertyName("barBg")] public string? BarBg { get; set; }
    [JsonPropertyName("tagActiveBg")] public string? TagActiveBg { get; set; }
    [JsonPropertyName("tagActiveFg")] public string? TagActiveFg { get; set; }
    [JsonPropertyName("tagUrgentBg")] public string? TagUrgentBg { get; set; }
    [JsonPropertyName("tagVisibleBg")] public string? TagVisibleBg { get; set; }
    [JsonPropertyName("tagVisibleFg")] public string? TagVisibleFg { get; set; }
    [JsonPropertyName("tagOccupiedFg")] public string? TagOccupiedFg { get; set; }
    [JsonPropertyName("tagEmptyFg")] public string? TagEmptyFg { get; set; }
    [JsonPropertyName("sepFg")] public string? SepFg { get; set; }
    [JsonPropertyName("titleFg")] public string? TitleFg { get; set; }
    [JsonPropertyName("dateMidFg")] public string? DateMidFg { get; set; }
    [JsonPropertyName("panelBtnBg")] public string? PanelBtnBg { get; set; }
    [JsonPropertyName("panelBtnFg")] public string? PanelBtnFg { get; set; }
    [JsonPropertyName("outerActive")] public string? OuterActive { get; set; }
    [JsonPropertyName("innerActive")] public string? InnerActive { get; set; }
    [JsonPropertyName("outerNormal")] public string? OuterNormal { get; set; }
    [JsonPropertyName("innerNormal")] public string? InnerNormal { get; set; }
    [JsonPropertyName("outerUrgent")] public string? OuterUrgent { get; set; }
    [JsonPropertyName("innerUrgent")] public string? InnerUrgent { get; set; }
    [JsonPropertyName("decActiveBg")] public string? DecActiveBg { get; set; }
    [JsonPropertyName("decActiveOuter")] public string? DecActiveOuter { get; set; }
    [JsonPropertyName("decActiveFg")] public string? DecActiveFg { get; set; }
    [JsonPropertyName("decActTabBg")] public string? DecActTabBg { get; set; }
    [JsonPropertyName("decActTabOuter")] public string? DecActTabOuter { get; set; }
    [JsonPropertyName("decActTabFg")] public string? DecActTabFg { get; set; }
    [JsonPropertyName("decNormalBg")] public string? DecNormalBg { get; set; }
    [JsonPropertyName("decNormalOuter")] public string? DecNormalOuter { get; set; }
    [JsonPropertyName("decNormalFg")] public string? DecNormalFg { get; set; }
    [JsonPropertyName("decNormTabBg")] public string? DecNormTabBg { get; set; }
    [JsonPropertyName("decUrgentBg")] public string? DecUrgentBg { get; set; }
    [JsonPropertyName("decUrgentOuter")] public string? DecUrgentOuter { get; set; }
    [JsonPropertyName("decMarkDim")] public string? DecMarkDim { get; set; }
    [JsonPropertyName("frameBg")] public string? FrameBg { get; set; }
    [JsonPropertyName("activeHi")] public string? ActiveHi { get; set; }
    [JsonPropertyName("activeMid")] public string? ActiveMid { get; set; }
    [JsonPropertyName("activeLo")] public string? ActiveLo { get; set; }
    [JsonPropertyName("activeFg")] public string? ActiveFg { get; set; }
    [JsonPropertyName("normalHi")] public string? NormalHi { get; set; }
    [JsonPropertyName("normalMid")] public string? NormalMid { get; set; }
    [JsonPropertyName("normalLo")] public string? NormalLo { get; set; }
    [JsonPropertyName("tabActInactBg")] public string? TabActInactBg { get; set; }
    [JsonPropertyName("tabActInactHi")] public string? TabActInactHi { get; set; }
    [JsonPropertyName("tabActInactLo")] public string? TabActInactLo { get; set; }
    [JsonPropertyName("tabActInactFg")] public string? TabActInactFg { get; set; }
    [JsonPropertyName("tabUnfActBg")] public string? TabUnfActBg { get; set; }
    [JsonPropertyName("tabUnfActHi")] public string? TabUnfActHi { get; set; }
    [JsonPropertyName("tabUnfActLo")] public string? TabUnfActLo { get; set; }
    [JsonPropertyName("tabUnfActFg")] public string? TabUnfActFg { get; set; }
    [JsonPropertyName("tabUnfInactBg")] public string? TabUnfInactBg { get; set; }
    [JsonPropertyName("tabUnfInactHi")] public string? TabUnfInactHi { get; set; }
    [JsonPropertyName("tabUnfInactLo")] public string? TabUnfInactLo { get; set; }
    [JsonPropertyName("tabUnfInactFg")] public string? TabUnfInactFg { get; set; }
    [JsonPropertyName("tabEmptyActBg")] public string? TabEmptyActBg { get; set; }
    [JsonPropertyName("urgentTabSelBg")] public string? UrgentTabSelBg { get; set; }
    [JsonPropertyName("urgentTabUnselBg")] public string? UrgentTabUnselBg { get; set; }
    [JsonPropertyName("urgentTabBorder")] public string? UrgentTabBorder { get; set; }

    public static Color ParseHex(string? raw, Color fallback, bool opaque = true)
    {
        if (string.IsNullOrWhiteSpace(raw)) return fallback;
        var s = raw.Trim();
        if (s.StartsWith('#')) s = s[1..];
        if ((s.Length != 6 && s.Length != 8) || !ulong.TryParse(s, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out ulong v))
        {
            return fallback;
        }
        if (s.Length == 6)
        {
            return Color.FromArgb(0xFF, (int)((v >> 16) & 0xFF), (int)((v >> 8) & 0xFF), (int)(v & 0xFF));
        }
        int a = opaque ? 0xFF : (int)(v & 0xFF);
        return Color.FromArgb(a, (int)((v >> 24) & 0xFF), (int)((v >> 16) & 0xFF), (int)((v >> 8) & 0xFF));
    }
}

public sealed class LiveHudSnapshot
{
    [JsonPropertyName("screen")] public string Screen { get; set; } = string.Empty;
    [JsonPropertyName("mode")] public string Mode { get; set; } = string.Empty;
    [JsonPropertyName("bgWallpaper")] public bool BgWallpaper { get; set; }
    [JsonPropertyName("winosAppbar")] public bool WinosAppbar { get; set; } = true;
    [JsonPropertyName("themeName")] public string ThemeName { get; set; } = string.Empty;
    [JsonPropertyName("theme")] public LiveHudTheme? Theme { get; set; }
    [JsonPropertyName("tabBarHeight")] public double TabBarHeight { get; set; }
    [JsonPropertyName("titleWhen")] public string TitleWhen { get; set; } = string.Empty;
    [JsonPropertyName("headerType")] public string HeaderType { get; set; } = string.Empty;
    [JsonPropertyName("hideTilingHeaders")] public bool HideTilingHeaders { get; set; }
    [JsonPropertyName("headerTabs")] public LiveHudHeaderTabs? HeaderTabs { get; set; }
    [JsonPropertyName("floatingBars")] public List<LiveHudFloatingBar> FloatingBars { get; set; } = [];
    [JsonPropertyName("titleBars")] public List<LiveHudTitleBar> TitleBars { get; set; } = [];
    [JsonPropertyName("floatCount")] public int FloatCount { get; set; }
    [JsonPropertyName("spCount")] public int SpCount { get; set; }
    [JsonPropertyName("spVisible")] public bool SpVisible { get; set; }
    [JsonPropertyName("spFocused")] public bool SpFocused { get; set; }
    [JsonPropertyName("vmCount")] public int VmCount { get; set; }
    [JsonPropertyName("vmActive")] public bool VmActive { get; set; }
    [JsonPropertyName("activeWsIndex")] public int ActiveWsIndex { get; set; }
    [JsonPropertyName("activeWsName")] public string ActiveWsName { get; set; } = string.Empty;
    [JsonPropertyName("activeTitle")] public string ActiveTitle { get; set; } = string.Empty;
    [JsonPropertyName("active_title")] public string ActiveTitleSnake { get; set; } = string.Empty;
    [JsonPropertyName("gap")] public double Gap { get; set; }
    [JsonPropertyName("pad")] public LiveHudPad? Pad { get; set; }
    [JsonPropertyName("floating")] public bool Floating { get; set; }
    [JsonPropertyName("paused")] public bool Paused { get; set; }
    [JsonPropertyName("hudVisible")] public bool HudVisible { get; set; }
    [JsonPropertyName("workspaces")] public List<LiveHudWorkspace> Workspaces { get; set; } = [];
    [JsonPropertyName("frames")] public List<LiveHudFrame> Frames { get; set; } = [];
    [JsonPropertyName("status")] public string Status { get; set; } = string.Empty;

    public bool IsNotionMode => string.Equals(Mode, "notion", StringComparison.OrdinalIgnoreCase);

    public bool IsMsplitHeader =>
        HeaderType.EndsWith("_msplit", StringComparison.OrdinalIgnoreCase);

    public string BaseHeaderType =>
        IsMsplitHeader ? HeaderType[..^"_msplit".Length] : HeaderType;

    public bool ShouldSkipFrameHeaderStrip(LiveHudFrame f) =>
        HideTilingHeaders && (!IsMsplitHeader || f.IsTopRow);

    public double EffectiveTabBarHeight => TabBarHeight > 0 ? TabBarHeight : (IsNotionMode ? 20.0 : 0.0);

    public string EffectiveTitle =>
        !string.IsNullOrEmpty(ActiveTitle) ? ActiveTitle : ActiveTitleSnake;

    public string ThemeRenderKey => $"{ThemeName}:{(BgWallpaper ? 1 : 0)}";

    /// <summary>
    /// Key capturing ONLY frame layout + gap + active frame + counts (plus tabs in Notion mode).
    /// Drives full-screen DesktopBgForm invalidation.
    /// </summary>
    public string ComputeFramesRenderKey()
    {
        bool notion = IsNotionMode;
        int hideHdr = HideTilingHeaders ? 1 : 0;
        int ms = IsMsplitHeader ? 1 : 0;
        int hpTop = Pad is not null && Pad.HeaderTop > 0 ? (int)Math.Round(Pad.HeaderTop) : 0;
        int hpBot = Pad is not null && Pad.HeaderBottom > 0 ? (int)Math.Round(Pad.HeaderBottom) : 0;
        int fa = (ms == 1 && !string.Equals(BaseHeaderType, "top_bar_active", StringComparison.OrdinalIgnoreCase) && FloatingBars.Any(b => b.Active)) ? 1 : 0;
        var sb = new StringBuilder(160);
        if (notion)
        {
            sb.Append(CultureInfo.InvariantCulture, $"m:notion|th:{ThemeRenderKey}|tbh:{EffectiveTabBarHeight:F0}|ht:{hideHdr}|ms:{ms}|bt:{BaseHeaderType}|hp:{hpTop}:{hpBot}|fa:{fa}|g:{Gap:F1}|");
        }
        else
        {
            sb.Append(CultureInfo.InvariantCulture, $"th:{ThemeRenderKey}|ht:{hideHdr}|g:{Gap:F1}|");
        }
        foreach (var f in Frames)
        {
            sb.Append(CultureInfo.InvariantCulture,
                $"{f.Id}:{f.X:F4},{f.Y:F4},{f.W:F4},{f.H:F4},{(f.Active ? 1 : 0)},{f.Count},{(f.Urgent ? 1 : 0)},{(f.IsTopRow ? 1 : 0)};");
            if (notion && !ShouldSkipFrameHeaderStrip(f))
            {
                sb.Append(CultureInfo.InvariantCulture, $"at:{f.ActiveTab}|tabs:");
                if (f.Tabs is not null)
                {
                    for (int i = 0; i < f.Tabs.Count; i++)
                    {
                        if (i > 0) sb.Append('\u001f');
                        sb.Append(f.Tabs[i]);
                    }
                }
                sb.Append("|tag:");
                if (f.TaggedTabs is not null)
                {
                    foreach (bool t in f.TaggedTabs)
                    {
                        sb.Append(t ? '1' : '0');
                    }
                }
                sb.Append("|urg:");
                if (f.UrgentTabs is not null)
                {
                    foreach (bool u in f.UrgentTabs)
                    {
                        sb.Append(u ? '1' : '0');
                    }
                }
                sb.Append(';');
            }
        }
        if (!notion && TitleBars.Count > 0)
        {
            foreach (var tb in TitleBars)
            {
                sb.Append(CultureInfo.InvariantCulture,
                    $"tb:{tb.FrameId}:{tb.X:F4},{tb.Y:F4},{tb.W:F4},{tb.H:F4},{(tb.Active ? 1 : 0)},{tb.ActiveTab},[");
                if (tb.TabIndices is not null)
                {
                    for (int i = 0; i < tb.TabIndices.Count; i++)
                    {
                        if (i > 0) sb.Append(',');
                        sb.Append(tb.TabIndices[i].ToString(CultureInfo.InvariantCulture));
                    }
                }
                sb.Append("],");
                if (tb.Tabs is not null)
                {
                    for (int i = 0; i < tb.Tabs.Count; i++)
                    {
                        if (i > 0) sb.Append('\u001f');
                        sb.Append(tb.Tabs[i]);
                    }
                }
                sb.Append(',');
                if (tb.TaggedTabs is not null) foreach (bool t in tb.TaggedTabs) sb.Append(t ? '1' : '0');
                sb.Append(',');
                if (tb.UrgentTabs is not null) foreach (bool u in tb.UrgentTabs) sb.Append(u ? '1' : '0');
                sb.Append(',');
                if (tb.PseudoTabs is not null) foreach (bool p in tb.PseudoTabs) sb.Append(p ? '1' : '0');
                sb.Append(';');
            }
        }
        return sb.ToString();
    }

    /// <summary>
    /// Key capturing ONLY top-bar content (tags + active title + flags + minute bucket).
    /// Drives 18px TopBarForm invalidation.
    /// </summary>
    public string AppendHeaderTabsKey(StringBuilder sb)
    {
        if (string.Equals(HeaderType, "hud_bar", StringComparison.OrdinalIgnoreCase) || HeaderTabs is not { } ht)
        {
            return string.Empty;
        }
        sb.Append(CultureInfo.InvariantCulture, $"ht:{ht.Label}:{(ht.Active ? 1 : 0)}:{ht.ActiveTab}:");
        if (ht.Tabs is not null)
        {
            for (int i = 0; i < ht.Tabs.Count; i++)
            {
                if (i > 0) sb.Append('\u001f');
                sb.Append(ht.Tabs[i]);
            }
        }
        sb.Append(':');
        if (ht.TaggedTabs is not null) foreach (bool v in ht.TaggedTabs) sb.Append(v ? '1' : '0');
        sb.Append(':');
        if (ht.UrgentTabs is not null) foreach (bool v in ht.UrgentTabs) sb.Append(v ? '1' : '0');
        sb.Append(':');
        if (ht.PseudoTabs is not null) foreach (bool v in ht.PseudoTabs) sb.Append(v ? '1' : '0');
        return sb.ToString();
    }

    public string ComputeBarRenderKey(long minuteBucket)
    {
        var sb = new StringBuilder(192);
        if (IsNotionMode)
        {
            sb.Append("mode:notion|");
        }
        string hType = string.IsNullOrEmpty(HeaderType) ? "top_bar" : HeaderType;
        int bt = Pad is not null && Pad.BarTop > 0 ? (int)Math.Round(Pad.BarTop) : 0;
        int bb = Pad is not null && Pad.BarBottom > 0 ? (int)Math.Round(Pad.BarBottom) : 0;
        sb.Append(CultureInfo.InvariantCulture,
            $"th:{ThemeRenderKey}|htype:{hType}|bt:{bt}|bb:{bb}|m:{minuteBucket}|t:{EffectiveTitle}|f:{(Floating ? 1 : 0)}|p:{(Paused ? 1 : 0)}|hud:{(HudVisible ? 1 : 0)}|");
        if (!IsNotionMode)
        {
            AppendHeaderTabsKey(sb);
            sb.Append('|');
        }
        // Floating indicator (before clock) and ws_bar buttons need float data
        // in every mode.
        AppendFloatingBarsKey(sb);
        sb.Append(CultureInfo.InvariantCulture,
            $"fc:{FloatCount}|sp:{SpCount}:{(SpVisible ? 1 : 0)}:{(SpFocused ? 1 : 0)}|vm:{VmCount}:{(VmActive ? 1 : 0)}|");
        foreach (var w in Workspaces)
        {
            sb.Append(CultureInfo.InvariantCulture,
                $"{w.Index}:{(w.Active ? 1 : 0)}:{(w.Visible ? 1 : 0)}:{(w.Urgent ? 1 : 0)}:{w.Count};");
        }
        return sb.ToString();
    }

    public bool IsLayeredHeaderMode =>
        string.Equals(BaseHeaderType, "top_bar_overwrite", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(BaseHeaderType, "top_bar_floating_above", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(BaseHeaderType, "top_bar_floating_below", StringComparison.OrdinalIgnoreCase);

    public bool IsFloatingBandHeaderMode =>
        string.Equals(BaseHeaderType, "top_bar_floating_above", StringComparison.OrdinalIgnoreCase);

    public bool IsFloatingBelowHeaderMode =>
        string.Equals(BaseHeaderType, "top_bar_floating_below", StringComparison.OrdinalIgnoreCase);

    public bool IsWsBarHeaderMode =>
        string.Equals(BaseHeaderType, "ws_bar", StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// Header bar rows: `top_bar_floating_above` uses a dedicated 2-row band,
    /// all other styles use a single 18px row.
    /// </summary>
    public int HeaderBarRows => IsFloatingBandHeaderMode ? 2 : 1;

    public void AppendFloatingBarsKey(StringBuilder sb)
    {
        foreach (var b in FloatingBars)
        {
            sb.Append(CultureInfo.InvariantCulture, $"|fb:{b.FrameId}:{b.WindowHash}:{b.Label}:{b.X:F3},{b.W:F3},{(b.Active ? 1 : 0)},{b.ActiveTab},");
            if (b.Tabs is not null)
            {
                for (int i = 0; i < b.Tabs.Count; i++)
                {
                    if (i > 0) sb.Append('\u001f');
                    sb.Append(b.Tabs[i]);
                }
            }
            sb.Append(':');
            if (b.UrgentTabs is not null) foreach (bool v in b.UrgentTabs) sb.Append(v ? '1' : '0');
            sb.Append(';');
        }
    }

    public void AppendPositionedFramesKey(StringBuilder sb)
    {
        bool msplit = IsMsplitHeader;
        foreach (var f in Frames)
        {
            if (msplit && !f.IsTopRow) continue;
            sb.Append(CultureInfo.InvariantCulture, $"{f.Id}:{f.X:F3},{f.W:F3},{(f.Active ? 1 : 0)},{f.ActiveTab},");
            if (f.Tabs is not null)
            {
                for (int i = 0; i < f.Tabs.Count; i++)
                {
                    if (i > 0) sb.Append('\u001f');
                    sb.Append(f.Tabs[i]);
                }
            }
            sb.Append(':');
            if (f.UrgentTabs is not null) foreach (bool v in f.UrgentTabs) sb.Append(v ? '1' : '0');
            sb.Append(';');
        }
    }

    public string ComputeHeaderBarRenderKey()
    {
        if (!IsNotionMode
            || string.Equals(HeaderType, "hud_bar", StringComparison.OrdinalIgnoreCase)
            || string.Equals(HeaderType, "ws_bar", StringComparison.OrdinalIgnoreCase))
        {
            return string.Empty;
        }
        // Below mode shows tiling rows only (floating rows live in the separate band).
        int htPad = Pad is not null && Pad.HeaderTop > 0 ? (int)Math.Round(Pad.HeaderTop) : 0;
        int hbPad = (!IsFloatingBelowHeaderMode && Pad is not null && Pad.HeaderBottom > 0) ? (int)Math.Round(Pad.HeaderBottom) : 0;
        if (IsFloatingBelowHeaderMode)
        {
            var fsb = new StringBuilder(256);
            AppendPositionedFramesKey(fsb);
            if (fsb.Length == 0) return string.Empty;
            return $"th:{ThemeRenderKey}|ht:{htPad}|hb:{hbPad}|{fsb}";
        }
        var sb = new StringBuilder(256);
        AppendHeaderTabsKey(sb);
        // Active mode paints headerTabs only; floating bars must not keep an
        // empty bar visible when nothing is painted from them.
        if (string.Equals(BaseHeaderType, "top_bar_overwrite", StringComparison.OrdinalIgnoreCase)
            || IsFloatingBandHeaderMode)
        {
            AppendFloatingBarsKey(sb);
            AppendPositionedFramesKey(sb);
        }
        if (sb.Length == 0) return string.Empty;
        return $"th:{ThemeRenderKey}|ht:{htPad}|hb:{hbPad}|{sb}";
    }

    /// <summary>
    /// Render key for the separate floating band (`top_bar_floating_below`).
    /// </summary>
    public string ComputeHeaderBandRenderKey()
    {
        if (!IsNotionMode || !IsFloatingBelowHeaderMode)
        {
            return string.Empty;
        }
        var sb = new StringBuilder(256);
        AppendFloatingBarsKey(sb);
        if (sb.Length == 0) return string.Empty;
        int htPad = Pad is not null && Pad.HeaderTop > 0 ? (int)Math.Round(Pad.HeaderTop) : 0;
        int hbPad = Pad is not null && Pad.HeaderBottom > 0 ? (int)Math.Round(Pad.HeaderBottom) : 0;
        return $"th:{ThemeRenderKey}|ht:{htPad}|hb:{hbPad}|{sb}";
    }
}

/// <summary>
/// Manages per-monitor native herbstluftwm DesktopBgForm (HWND_BOTTOM) and TopBarForm (18px TopMost),
/// split render-key diffing, minute clock timer, display-change sync, and Win+D recovery (in-memory, zero disk writes).
/// </summary>
public sealed class DesktopBgService : IDisposable
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
    };

    private sealed class MonitorSurfaces : IDisposable
    {
        public DesktopBgForm Bg { get; } = new();
        public TopBarForm Bar { get; } = new();
        public TopBarForm HeaderBar { get; } = new() { HeaderOnly = true };
        public TopBarForm HeaderBand { get; } = new() { HeaderOnly = true, BandOnly = true };
        public string LastFramesKey { get; set; } = string.Empty;
        public string LastBarKey { get; set; } = string.Empty;
        public string LastHeaderBarKey { get; set; } = string.Empty;
        public string LastHeaderBandKey { get; set; } = string.Empty;
        public Rectangle LastWorkArea { get; set; }
        public Rectangle LastTopAppBarRect { get; set; }
        public Rectangle LastBottomAppBarRect { get; set; }
        public uint LastDpi { get; set; }
        public bool HiddenByFullscreen { get; set; }
        public LiveHudSnapshot? LastSnapshot { get; set; }

        public void HideAll()
        {
            if (Bg.Visible) Bg.Hide();
            if (Bar.Visible) Bar.Hide();
            if (HeaderBar.Visible) HeaderBar.Hide();
            if (HeaderBand.Visible) HeaderBand.Hide();
            LastFramesKey = string.Empty;
            LastBarKey = string.Empty;
            LastHeaderBarKey = string.Empty;
            LastHeaderBandKey = string.Empty;
            HiddenByFullscreen = false;
        }

        public void Dispose()
        {
            Bg.Dispose();
            Bar.Dispose();
            HeaderBar.Dispose();
            HeaderBand.Dispose();
        }
    }

    private static readonly uint SelfPid = (uint)Environment.ProcessId;

    private readonly Displays _displays;
    private readonly AppBarManager _appBars = new();
    private readonly Dictionary<string, MonitorSurfaces> _surfaces = new(StringComparer.OrdinalIgnoreCase);
    private WinFormsTimer? _clockTimer;
    private long _lastMinuteBucket = -1;
    private bool _enabled;

    public event Action<string>? HudClicked;
    public event Action? WorkAreaChanged;
    private bool _disposed;

    public event Action<string>? DiagnosticLog;

    public DesktopBgService(Displays displays)
    {
        _displays = displays;
        _appBars.ExternalPosChanged += () =>
        {
            OnDisplaySettingsChanged();
            WorkAreaChanged?.Invoke();
        };
        _appBars.FullscreenAppChanged += OnForegroundChanged;
    }

    public static (int TopReserve, int BottomReserve) ComputeAppBarReservations(LiveHudSnapshot snap, uint dpi)
    {
        if (!snap.WinosAppbar) return (0, 0);

        float scale = Math.Max(1.0f, dpi / 96.0f);
        int rowH = TopBarForm.ComputeBarHeight(dpi);
        int barTop = (snap.Pad is not null && snap.Pad.BarTop > 0)
            ? (int)Math.Ceiling(snap.Pad.BarTop * scale)
            : 0;
        int barBottom = (snap.Pad is not null && snap.Pad.BarBottom > 0)
            ? (int)Math.Ceiling(snap.Pad.BarBottom * scale)
            : 0;

        if (!snap.IsNotionMode)
        {
            return (rowH + barTop + barBottom, 0);
        }

        int bottomReserve = rowH + barTop + barBottom;
        int hdrTop = (snap.Pad is not null && snap.Pad.HeaderTop > 0)
            ? (int)Math.Ceiling(snap.Pad.HeaderTop * scale)
            : 0;
        int hdrBottom = (snap.Pad is not null && snap.Pad.HeaderBottom > 0)
            ? (int)Math.Ceiling(snap.Pad.HeaderBottom * scale)
            : 0;

        int topReserve = hdrTop;
        if (snap.IsLayeredHeaderMode)
        {
            int rows = (snap.IsFloatingBandHeaderMode || snap.IsFloatingBelowHeaderMode) ? 2 : 1;
            topReserve = Math.Max(topReserve, rows * rowH + hdrTop + hdrBottom);
        }

        return (topReserve, bottomReserve);
    }

    public static long CurrentMinuteBucket() => DateTimeOffset.UtcNow.ToUnixTimeSeconds() / 60;

    public void PublishHud(string? json)
    {
        if (_disposed) return;

        if (string.IsNullOrWhiteSpace(json))
        {
            DisableAll();
            return;
        }

        LiveHudSnapshot? snap;
        try
        {
            snap = JsonSerializer.Deserialize<LiveHudSnapshot>(json, JsonOptions);
        }
        catch (Exception ex)
        {
            DiagnosticLog?.Invoke($"DesktopBgService: invalid HUD JSON: {ex.Message}");
            return;
        }

        if (snap is null) return;

        DesktopBgForm.ApplyTheme(snap);
        TopBarForm.ApplyTheme(snap);

        var allDisplays = _displays.All();
        if (allDisplays.Count == 0) return;

        var target = ResolveDisplay(allDisplays, snap.Screen);
        if (target is null) return;

        _enabled = true;
        EnsureClockTimer();

        var (topReserve, bottomReserve) = ComputeAppBarReservations(snap, target.Dpi);
        bool appBarChanged = _appBars.SetReservations(target, topReserve, bottomReserve);
        if (appBarChanged)
        {
            var refreshed = ResolveDisplay(_displays.All(), target.Id);
            if (refreshed is not null) target = refreshed;
        }
        var (topAppBarRect, bottomAppBarRect) = _appBars.GetGrantedRects(target.Id);

        if (!_surfaces.TryGetValue(target.Id, out var surf))
        {
            surf = new MonitorSurfaces();
            surf.Bg.HudClicked += json => HudClicked?.Invoke(json);
            surf.Bar.HudClicked += json => HudClicked?.Invoke(json);
            surf.HeaderBar.HudClicked += json => HudClicked?.Invoke(json);
            surf.HeaderBand.HudClicked += json => HudClicked?.Invoke(json);
            _surfaces[target.Id] = surf;
        }

        surf.LastSnapshot = snap;

        long minute = CurrentMinuteBucket();
        _lastMinuteBucket = minute;

        string framesKey = snap.ComputeFramesRenderKey();
        string barKey = snap.ComputeBarRenderKey(minute);
        bool geometryChanged = surf.LastWorkArea != target.WorkArea
            || surf.LastDpi != target.Dpi
            || surf.LastTopAppBarRect != topAppBarRect
            || surf.LastBottomAppBarRect != bottomAppBarRect;
        bool isFullscreen = IsMonitorCoveredByFullscreenApp(target);
        bool fullscreenChanged = isFullscreen != surf.HiddenByFullscreen;

        surf.LastWorkArea = target.WorkArea;
        surf.LastTopAppBarRect = topAppBarRect;
        surf.LastBottomAppBarRect = bottomAppBarRect;
        surf.LastDpi = target.Dpi;
        surf.HiddenByFullscreen = isFullscreen;

        bool framesChanged = !surf.Bg.Visible || geometryChanged || !string.Equals(framesKey, surf.LastFramesKey, StringComparison.Ordinal);
        bool barChanged = (!isFullscreen && !surf.Bar.Visible) || fullscreenChanged || geometryChanged || !string.Equals(barKey, surf.LastBarKey, StringComparison.Ordinal);

        if (framesChanged)
        {
            surf.LastFramesKey = framesKey;
            surf.Bg.UpdateSnapshot(snap, target.WorkArea);
        }

        if (barChanged)
        {
            surf.LastBarKey = barKey;
            surf.Bar.UpdateSnapshot(snap, target.WorkArea, target.Dpi, hiddenByFullscreen: isFullscreen, topAppBarRect: topAppBarRect, bottomAppBarRect: bottomAppBarRect);
        }

        string headerKey = snap.ComputeHeaderBarRenderKey();
        bool showHeaderBar = !isFullscreen && headerKey.Length > 0;
        if (!showHeaderBar)
        {
            surf.LastHeaderBarKey = string.Empty;
            surf.HeaderBar.HideIfVisible();
        }
        else if (!surf.HeaderBar.Visible || fullscreenChanged || geometryChanged || !string.Equals(headerKey, surf.LastHeaderBarKey, StringComparison.Ordinal))
        {
            surf.LastHeaderBarKey = headerKey;
            surf.HeaderBar.UpdateSnapshot(snap, target.WorkArea, target.Dpi, hiddenByFullscreen: false, topAppBarRect: topAppBarRect, bottomAppBarRect: bottomAppBarRect);
        }

        string bandKey = snap.ComputeHeaderBandRenderKey();
        bool showHeaderBand = !isFullscreen && bandKey.Length > 0;
        if (!showHeaderBand)
        {
            surf.LastHeaderBandKey = string.Empty;
            surf.HeaderBand.HideIfVisible();
        }
        else if (!surf.HeaderBand.Visible || fullscreenChanged || geometryChanged || !string.Equals(bandKey, surf.LastHeaderBandKey, StringComparison.Ordinal))
        {
            surf.LastHeaderBandKey = bandKey;
            surf.HeaderBand.UpdateSnapshot(snap, target.WorkArea, target.Dpi, hiddenByFullscreen: false, topAppBarRect: topAppBarRect, bottomAppBarRect: bottomAppBarRect);
        }

        if (appBarChanged)
        {
            DiagnosticLog?.Invoke(
                $"DesktopBgService: AppBar updated screen={target.Id} top={topReserve} ({topAppBarRect}) bottom={bottomReserve} ({bottomAppBarRect}) work={target.WorkArea}");
            WorkAreaChanged?.Invoke();
        }

        if (framesChanged || barChanged)
        {
            DiagnosticLog?.Invoke(
                $"DesktopBgService: screen={target.Id} frames={snap.Frames.Count} ws={snap.ActiveWsIndex + 1} redrawBg={framesChanged} redrawBar={barChanged}");
        }
    }

    public void OnDisplaySettingsChanged()
    {
        if (_disposed || !_enabled) return;

        var all = _displays.All();
        _appBars.OnDisplaySettingsChanged(all);
        all = _displays.All();
        var byId = all.ToDictionary(d => d.Id, StringComparer.OrdinalIgnoreCase);

        // Remove surfaces for disconnected monitors
        var staleIds = _surfaces.Keys.Where(id => !byId.ContainsKey(id)).ToList();
        foreach (var id in staleIds)
        {
            _surfaces[id].Dispose();
            _surfaces.Remove(id);
        }

        // Re-sync bounds for active monitors
        foreach (var (id, surf) in _surfaces)
        {
            if (!byId.TryGetValue(id, out var disp) || surf.LastSnapshot is null) continue;
            var (topReserve, bottomReserve) = ComputeAppBarReservations(surf.LastSnapshot, disp.Dpi);
            if (_appBars.SetReservations(disp, topReserve, bottomReserve))
            {
                var refreshed = ResolveDisplay(_displays.All(), id);
                if (refreshed is not null) disp = refreshed;
            }
            var (topAppBarRect, bottomAppBarRect) = _appBars.GetGrantedRects(id);
            bool isFs = IsMonitorCoveredByFullscreenApp(disp);
            surf.LastWorkArea = disp.WorkArea;
            surf.LastTopAppBarRect = topAppBarRect;
            surf.LastBottomAppBarRect = bottomAppBarRect;
            surf.LastDpi = disp.Dpi;
            surf.HiddenByFullscreen = isFs;
            surf.Bg.UpdateSnapshot(surf.LastSnapshot, disp.WorkArea, forceRepaint: true);
            surf.Bar.UpdateSnapshot(surf.LastSnapshot, disp.WorkArea, disp.Dpi, hiddenByFullscreen: isFs, forceRepaint: true, topAppBarRect: topAppBarRect, bottomAppBarRect: bottomAppBarRect);
            if (!isFs && surf.LastSnapshot.ComputeHeaderBarRenderKey().Length > 0)
            {
                surf.HeaderBar.UpdateSnapshot(surf.LastSnapshot, disp.WorkArea, disp.Dpi, hiddenByFullscreen: false, forceRepaint: true, topAppBarRect: topAppBarRect, bottomAppBarRect: bottomAppBarRect);
            }
            else
            {
                surf.HeaderBar.HideIfVisible();
            }
            if (!isFs && surf.LastSnapshot.ComputeHeaderBandRenderKey().Length > 0)
            {
                surf.HeaderBand.UpdateSnapshot(surf.LastSnapshot, disp.WorkArea, disp.Dpi, hiddenByFullscreen: false, forceRepaint: true, topAppBarRect: topAppBarRect, bottomAppBarRect: bottomAppBarRect);
            }
            else
            {
                surf.HeaderBand.HideIfVisible();
            }
        }
    }

    /// <summary>
    /// Hides or restores TopBarForm when a foreground window enters or leaves true fullscreen.
    /// </summary>
    public void OnForegroundChanged()
    {
        if (_disposed || !_enabled || _surfaces.Count == 0) return;

        var all = _displays.All();
        var byId = all.ToDictionary(d => d.Id, StringComparer.OrdinalIgnoreCase);
        long minute = CurrentMinuteBucket();

        foreach (var (id, surf) in _surfaces)
        {
            if (surf.LastSnapshot is null || !byId.TryGetValue(id, out var disp)) continue;
            bool isFs = IsMonitorCoveredByFullscreenApp(disp);
            if (isFs == surf.HiddenByFullscreen) continue;
            surf.HiddenByFullscreen = isFs;
            if (isFs)
            {
                surf.Bar.HideIfVisible();
                surf.HeaderBar.HideIfVisible();
                surf.HeaderBand.HideIfVisible();
            }
            else
            {
                var (topAppBarRect, bottomAppBarRect) = _appBars.GetGrantedRects(id);
                surf.LastBarKey = surf.LastSnapshot.ComputeBarRenderKey(minute);
                surf.Bar.UpdateSnapshot(surf.LastSnapshot, disp.WorkArea, disp.Dpi, hiddenByFullscreen: false, forceRepaint: true, topAppBarRect: topAppBarRect, bottomAppBarRect: bottomAppBarRect);
                string hk = surf.LastSnapshot.ComputeHeaderBarRenderKey();
                if (hk.Length > 0)
                {
                    surf.LastHeaderBarKey = hk;
                    surf.HeaderBar.UpdateSnapshot(surf.LastSnapshot, disp.WorkArea, disp.Dpi, hiddenByFullscreen: false, forceRepaint: true, topAppBarRect: topAppBarRect, bottomAppBarRect: bottomAppBarRect);
                }
                string bk = surf.LastSnapshot.ComputeHeaderBandRenderKey();
                if (bk.Length > 0)
                {
                    surf.LastHeaderBandKey = bk;
                    surf.HeaderBand.UpdateSnapshot(surf.LastSnapshot, disp.WorkArea, disp.Dpi, hiddenByFullscreen: false, forceRepaint: true, topAppBarRect: topAppBarRect, bottomAppBarRect: bottomAppBarRect);
                }
            }
        }
    }

    /// <summary>
    /// Re-asserts desktop background & top-bar visibility after Win+D ("Show Desktop")
    /// activates Explorer / Progman / Shell_TrayWnd.
    /// </summary>
    public void OnShellForeground()
    {
        if (_disposed || !_enabled) return;
        foreach (var surf in _surfaces.Values)
        {
            if (surf.LastSnapshot is null) continue;
            surf.Bg.ReassertVisible();
            if (!surf.HiddenByFullscreen)
            {
                surf.Bar.ReassertVisible();
                if (surf.LastHeaderBarKey.Length > 0)
                {
                    surf.HeaderBar.ReassertVisible();
                }
                if (surf.LastHeaderBandKey.Length > 0)
                {
                    surf.HeaderBand.ReassertVisible();
                }
            }
        }
    }

    private void DisableAll()
    {
        _enabled = false;
        _clockTimer?.Stop();
        bool removed = _appBars.RemoveAll();
        foreach (var surf in _surfaces.Values)
        {
            surf.HideAll();
        }
        if (removed)
        {
            WorkAreaChanged?.Invoke();
        }
        DiagnosticLog?.Invoke("DesktopBgService: disabled (surfaces hidden).");
    }

    private void EnsureClockTimer()
    {
        if (_clockTimer is null)
        {
            _clockTimer = new WinFormsTimer { Interval = 15_000 };
            _clockTimer.Tick += (_, _) => OnClockTick();
        }
        if (!_clockTimer.Enabled)
        {
            _clockTimer.Start();
        }
    }

    private void OnClockTick()
    {
        if (_disposed || !_enabled) return;
        long minute = CurrentMinuteBucket();
        if (minute == _lastMinuteBucket) return;
        _lastMinuteBucket = minute;

        foreach (var surf in _surfaces.Values)
        {
            if (surf.LastSnapshot is null || surf.HiddenByFullscreen || !surf.Bar.Visible) continue;
            surf.LastBarKey = surf.LastSnapshot.ComputeBarRenderKey(minute);
            surf.Bar.Invalidate();
        }
    }

    private bool IsMonitorCoveredByFullscreenApp(DisplayInfo disp)
    {
        var fg = PInvoke.GetForegroundWindow();
        if (fg == HWND.Null) return false;

        nint fgRaw;
        unsafe { fgRaw = (nint)fg.Value; }

        if (fgRaw == 0 || !WindowInfo.IsValid(fgRaw) || WindowInfo.IsIconic(fgRaw) || WindowInfo.IsCloaked(fgRaw))
        {
            return false;
        }
        if (WindowInfo.GetProcessId(fgRaw) == SelfPid) return false;

        var cls = WindowInfo.GetClassName(fgRaw);
        if (string.Equals(cls, "Progman", StringComparison.OrdinalIgnoreCase)
            || string.Equals(cls, "WorkerW", StringComparison.OrdinalIgnoreCase)
            || string.Equals(cls, "Shell_TrayWnd", StringComparison.OrdinalIgnoreCase)
            || string.Equals(cls, "Shell_SecondaryTrayWnd", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        var fgDisp = _displays.FromWindow(fgRaw);
        if (fgDisp is null || !string.Equals(fgDisp.Id, disp.Id, StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        var r = WindowInfo.GetWindowRect(fgRaw);
        var b = disp.Bounds;
        return r.Left <= b.Left + 2
            && r.Top <= b.Top + 2
            && r.Right >= b.Right - 2
            && r.Bottom >= b.Bottom - 2;
    }

    private static DisplayInfo? ResolveDisplay(IReadOnlyList<DisplayInfo> displays, string? screenId)
    {
        if (!string.IsNullOrWhiteSpace(screenId))
        {
            foreach (var d in displays)
            {
                if (string.Equals(d.Id, screenId, StringComparison.OrdinalIgnoreCase))
                {
                    return d;
                }
            }
        }
        return displays.Count > 0 ? displays[0] : null;
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        _enabled = false;
        _clockTimer?.Stop();
        _clockTimer?.Dispose();
        _clockTimer = null;
        _appBars.Dispose();
        foreach (var surf in _surfaces.Values)
        {
            surf.Dispose();
        }
        _surfaces.Clear();
    }
}
