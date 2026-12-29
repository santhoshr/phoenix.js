//! Native pixel-exact `herbstluftwm` desktop background (hollow frame hairlines)
//! and separate slim `#101010` `panel.sh` top bar for `zwlr_layer_shell_v1`.
//!
//! Performance design:
//! - **Top bar** (`Layer::Top`, 24px logical height, ~0.5 MB at 4K): redraws on tag,
//!   active title, or minute clock changes.
//! - **Desktop background** (`Layer::Background`, full screen): redraws **only** when
//!   frame geometry, gap, or active frame changes (ignores title & clock updates), and
//!   writes directly into a single little-endian `Argb8888` buffer (zero RGBA->ARGB copy).

use cosmic_text::{
    Attrs, Buffer, Color as TextColor, Family, FontSystem, Metrics, Shaping, SwashCache, Wrap,
};
use serde::Deserialize;
use std::time::{SystemTime, UNIX_EPOCH};
use tiny_skia::{Color, FillRule, Paint, PathBuilder, Pixmap, Rect as SkiaRect, Transform};

pub const TOP_BAR_LOGICAL_HEIGHT: u32 = 18;

#[derive(Debug, Clone, Deserialize, PartialEq)]
pub struct LiveHudFrame {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub active: bool,
    pub count: usize,
    #[serde(rename = "activeTab", default)]
    pub active_tab: usize,
    #[serde(default)]
    pub tabs: Vec<String>,
    #[serde(rename = "taggedTabs", default)]
    pub tagged_tabs: Vec<bool>,
    #[serde(rename = "urgentTabs", default)]
    pub urgent_tabs: Vec<bool>,
    #[serde(default)]
    pub urgent: bool,
    #[serde(rename = "topRow", default)]
    pub top_row: Option<bool>,
}

impl LiveHudFrame {
    pub fn is_top_row(&self) -> bool {
        self.top_row.unwrap_or(true)
    }
}

#[derive(Debug, Clone, Deserialize, PartialEq)]
pub struct LiveHudWorkspace {
    pub index: usize,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub count: usize,
    #[serde(default)]
    pub active: bool,
    #[serde(default)]
    pub visible: bool,
    #[serde(default)]
    pub urgent: bool,
}

#[derive(Debug, Clone, Deserialize, PartialEq)]
pub struct LiveHudHeaderTabs {
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub active: bool,
    #[serde(rename = "activeTab", default)]
    pub active_tab: usize,
    #[serde(default)]
    pub tabs: Vec<String>,
    #[serde(rename = "taggedTabs", default)]
    pub tagged_tabs: Vec<bool>,
    #[serde(rename = "urgentTabs", default)]
    pub urgent_tabs: Vec<bool>,
    #[serde(rename = "pseudoTabs", default)]
    pub pseudo_tabs: Vec<bool>,
    #[serde(rename = "frameId", default)]
    pub frame_id: Option<String>,
    #[serde(rename = "windowHash", default)]
    pub window_hash: Option<i64>,
    #[serde(default)]
    pub layer: Option<String>,
}

#[derive(Debug, Clone, Deserialize, PartialEq)]
pub struct LiveHudFloatingBar {
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub active: bool,
    #[serde(rename = "activeTab", default)]
    pub active_tab: usize,
    #[serde(default)]
    pub tabs: Vec<String>,
    #[serde(rename = "taggedTabs", default)]
    pub tagged_tabs: Vec<bool>,
    #[serde(rename = "urgentTabs", default)]
    pub urgent_tabs: Vec<bool>,
    #[serde(rename = "pseudoTabs", default)]
    pub pseudo_tabs: Vec<bool>,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub w: f64,
    #[serde(rename = "frameId", default)]
    pub frame_id: Option<String>,
    #[serde(rename = "windowHash", default)]
    pub window_hash: Option<i64>,
}

#[derive(Debug, Clone, Deserialize, PartialEq)]
pub struct LiveHudTitleBar {
    #[serde(rename = "frameId", default)]
    pub frame_id: String,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
    #[serde(default)]
    pub w: f64,
    #[serde(default)]
    pub h: f64,
    #[serde(rename = "tileX", default)]
    pub tile_x: Option<f64>,
    #[serde(rename = "tileY", default)]
    pub tile_y: Option<f64>,
    #[serde(rename = "tileW", default)]
    pub tile_w: Option<f64>,
    #[serde(rename = "tileH", default)]
    pub tile_h: Option<f64>,
    #[serde(default)]
    pub active: bool,
    #[serde(rename = "activeTab", default)]
    pub active_tab: usize,
    #[serde(rename = "tabIndices", default)]
    pub tab_indices: Vec<usize>,
    #[serde(default)]
    pub tabs: Vec<String>,
    #[serde(rename = "taggedTabs", default)]
    pub tagged_tabs: Vec<bool>,
    #[serde(rename = "urgentTabs", default)]
    pub urgent_tabs: Vec<bool>,
    #[serde(rename = "pseudoTabs", default)]
    pub pseudo_tabs: Vec<bool>,
}

impl LiveHudTitleBar {
    pub fn resolved_tile_x(&self) -> f64 {
        self.tile_x.unwrap_or(self.x)
    }
    pub fn resolved_tile_y(&self) -> f64 {
        self.tile_y.unwrap_or(self.y)
    }
    pub fn resolved_tile_w(&self) -> f64 {
        self.tile_w.unwrap_or(self.w)
    }
    pub fn resolved_tile_h(&self) -> f64 {
        self.tile_h.unwrap_or(self.h)
    }
}

#[derive(Debug, Clone, Default, Deserialize, PartialEq)]
pub struct LiveHudPad {
    #[serde(default)]
    pub top: f64,
    #[serde(default)]
    pub right: f64,
    #[serde(default)]
    pub bottom: f64,
    #[serde(default)]
    pub left: f64,
    #[serde(rename = "barTop", default)]
    pub bar_top: f64,
    #[serde(rename = "barBottom", default)]
    pub bar_bottom: f64,
    #[serde(rename = "headerTop", default)]
    pub header_top: f64,
    #[serde(rename = "headerBottom", default)]
    pub header_bottom: f64,
}

#[derive(Debug, Clone, Default, Deserialize, PartialEq)]
pub struct LiveHudTheme {
    #[serde(default)]
    pub name: String,
    #[serde(rename = "desktopBg", default)]
    pub desktop_bg: Option<String>,
    #[serde(rename = "barBg", default)]
    pub bar_bg: Option<String>,
    #[serde(rename = "tagActiveBg", default)]
    pub tag_active_bg: Option<String>,
    #[serde(rename = "tagActiveFg", default)]
    pub tag_active_fg: Option<String>,
    #[serde(rename = "tagUrgentBg", default)]
    pub tag_urgent_bg: Option<String>,
    #[serde(rename = "tagVisibleBg", default)]
    pub tag_visible_bg: Option<String>,
    #[serde(rename = "tagVisibleFg", default)]
    pub tag_visible_fg: Option<String>,
    #[serde(rename = "tagOccupiedFg", default)]
    pub tag_occupied_fg: Option<String>,
    #[serde(rename = "tagEmptyFg", default)]
    pub tag_empty_fg: Option<String>,
    #[serde(rename = "sepFg", default)]
    pub sep_fg: Option<String>,
    #[serde(rename = "titleFg", default)]
    pub title_fg: Option<String>,
    #[serde(rename = "dateMidFg", default)]
    pub date_mid_fg: Option<String>,
    #[serde(rename = "panelBtnBg", default)]
    pub panel_btn_bg: Option<String>,
    #[serde(rename = "panelBtnFg", default)]
    pub panel_btn_fg: Option<String>,
    // hlwm
    #[serde(rename = "innerActive", default)]
    pub inner_active: Option<String>,
    #[serde(rename = "outerActive", default)]
    pub outer_active: Option<String>,
    #[serde(rename = "innerNormal", default)]
    pub inner_normal: Option<String>,
    #[serde(rename = "outerNormal", default)]
    pub outer_normal: Option<String>,
    #[serde(rename = "innerUrgent", default)]
    pub inner_urgent: Option<String>,
    #[serde(rename = "outerUrgent", default)]
    pub outer_urgent: Option<String>,
    #[serde(rename = "decActiveBg", default)]
    pub dec_active_bg: Option<String>,
    #[serde(rename = "decActiveOuter", default)]
    pub dec_active_outer: Option<String>,
    #[serde(rename = "decActiveFg", default)]
    pub dec_active_fg: Option<String>,
    #[serde(rename = "decActTabBg", default)]
    pub dec_active_inact_bg: Option<String>,
    #[serde(rename = "decActTabOuter", default)]
    pub dec_active_inact_outer: Option<String>,
    #[serde(rename = "decActTabFg", default)]
    pub dec_active_inact_fg: Option<String>,
    #[serde(rename = "decNormalBg", default)]
    pub dec_normal_bg: Option<String>,
    #[serde(rename = "decNormalOuter", default)]
    pub dec_normal_outer: Option<String>,
    #[serde(rename = "decNormalFg", default)]
    pub dec_normal_fg: Option<String>,
    #[serde(rename = "decNormTabBg", default)]
    pub dec_normal_inact_bg: Option<String>,
    #[serde(rename = "decUrgentBg", default)]
    pub dec_urgent_bg: Option<String>,
    #[serde(rename = "decUrgentOuter", default)]
    pub dec_urgent_outer: Option<String>,
    #[serde(rename = "decUrgentFg", default)]
    pub dec_urgent_fg: Option<String>,
    // fnwm
    #[serde(rename = "frameBg", default)]
    pub frame_bg: Option<String>,
    #[serde(rename = "activeHi", default)]
    pub active_hi: Option<String>,
    #[serde(rename = "activeMid", default)]
    pub active_mid: Option<String>,
    #[serde(rename = "activeLo", default)]
    pub active_lo: Option<String>,
    #[serde(rename = "activeFg", default)]
    pub active_fg: Option<String>,
    #[serde(rename = "normalHi", default)]
    pub normal_hi: Option<String>,
    #[serde(rename = "normalMid", default)]
    pub normal_mid: Option<String>,
    #[serde(rename = "normalLo", default)]
    pub normal_lo: Option<String>,
    #[serde(rename = "tabActInactBg", default)]
    pub tab_act_inact_bg: Option<String>,
    #[serde(rename = "tabActInactHi", default)]
    pub tab_act_inact_hi: Option<String>,
    #[serde(rename = "tabActInactLo", default)]
    pub tab_act_inact_lo: Option<String>,
    #[serde(rename = "tabActInactFg", default)]
    pub tab_act_inact_fg: Option<String>,
    #[serde(rename = "tabUnfActBg", default)]
    pub tab_unf_act_bg: Option<String>,
    #[serde(rename = "tabUnfActHi", default)]
    pub tab_unf_act_hi: Option<String>,
    #[serde(rename = "tabUnfActLo", default)]
    pub tab_unf_act_lo: Option<String>,
    #[serde(rename = "tabUnfActFg", default)]
    pub tab_unf_act_fg: Option<String>,
    #[serde(rename = "tabUnfInactBg", default)]
    pub tab_unf_inact_bg: Option<String>,
    #[serde(rename = "tabUnfInactHi", default)]
    pub tab_unf_inact_hi: Option<String>,
    #[serde(rename = "tabUnfInactLo", default)]
    pub tab_unf_inact_lo: Option<String>,
    #[serde(rename = "tabUnfInactFg", default)]
    pub tab_unf_inact_fg: Option<String>,
    #[serde(rename = "tabEmptyActBg", default)]
    pub tab_empty_act_bg: Option<String>,
    #[serde(rename = "urgentTabSelBg", default)]
    pub urgent_tab_sel_bg: Option<String>,
    #[serde(rename = "urgentTabUnselBg", default)]
    pub urgent_tab_unsel_bg: Option<String>,
    #[serde(rename = "urgentTabBorder", default)]
    pub urgent_tab_border: Option<String>,
}

fn parse_hex_rgb(raw: Option<&str>) -> Option<(u8, u8, u8)> {
    let s = raw?.trim().trim_start_matches('#');
    let rgb = match s.len() {
        6 => s,
        8 => &s[..6],
        _ => return None,
    };
    let v = u32::from_str_radix(rgb, 16).ok()?;
    Some((((v >> 16) & 0xff) as u8, ((v >> 8) & 0xff) as u8, (v & 0xff) as u8))
}

fn theme_rgba_u32(raw: Option<&str>, alpha: u32, fallback: (u32, u32, u32, u32)) -> (u32, u32, u32, u32) {
    if let Some((r, g, b)) = parse_hex_rgb(raw) {
        (r as u32, g as u32, b as u32, alpha)
    } else {
        fallback
    }
}

fn theme_skia(raw: Option<&str>, fallback: (u8, u8, u8, u8)) -> Color {
    if let Some((r, g, b)) = parse_hex_rgb(raw) {
        Color::from_rgba8(r, g, b, fallback.3)
    } else {
        Color::from_rgba8(fallback.0, fallback.1, fallback.2, fallback.3)
    }
}

fn theme_text(raw: Option<&str>, fallback: (u8, u8, u8)) -> TextColor {
    if let Some((r, g, b)) = parse_hex_rgb(raw) {
        TextColor::rgb(r, g, b)
    } else {
        TextColor::rgb(fallback.0, fallback.1, fallback.2)
    }
}

pub fn parse_hex_river_border(raw: Option<&str>, alpha_u8: u8, fallback: (u32, u32, u32, u32)) -> (u32, u32, u32, u32) {
    if let Some((r, g, b)) = parse_hex_rgb(raw) {
        ((r as u32) << 24, (g as u32) << 24, (b as u32) << 24, (alpha_u8 as u32) << 24)
    } else {
        fallback
    }
}

#[derive(Debug, Clone, Deserialize, PartialEq)]
pub struct LiveHudSnapshot {
    #[serde(default)]
    pub screen: String,
    #[serde(default)]
    pub mode: String,
    #[serde(rename = "bgWallpaper", default)]
    pub bg_wallpaper: bool,
    #[serde(rename = "themeName", default)]
    pub theme_name: String,
    #[serde(default)]
    pub theme: Option<LiveHudTheme>,
    #[serde(rename = "tabBarHeight", default)]
    pub tab_bar_height: f64,
    #[serde(rename = "titleWhen", default)]
    pub title_when: String,
    #[serde(rename = "headerType", default)]
    pub header_type: String,
    #[serde(rename = "hideTilingHeaders", default)]
    pub hide_tiling_headers: bool,
    #[serde(rename = "headerTabs", default)]
    pub header_tabs: Option<LiveHudHeaderTabs>,
    #[serde(rename = "floatingBars", default)]
    pub floating_bars: Vec<LiveHudFloatingBar>,
    #[serde(rename = "titleBars", default)]
    pub title_bars: Vec<LiveHudTitleBar>,
    #[serde(rename = "floatCount", default)]
    pub float_count: usize,
    #[serde(rename = "spCount", default)]
    pub sp_count: usize,
    #[serde(rename = "spVisible", default)]
    pub sp_visible: bool,
    #[serde(rename = "spFocused", default)]
    pub sp_focused: bool,
    #[serde(rename = "vmCount", default)]
    pub vm_count: usize,
    #[serde(rename = "vmActive", default)]
    pub vm_active: bool,
    #[serde(default)]
    pub active_title: String,
    #[serde(rename = "activeTitle", default)]
    pub active_title_camel: String,
    #[serde(default)]
    pub gap: f64,
    #[serde(default)]
    pub pad: LiveHudPad,
    #[serde(default)]
    pub floating: bool,
    #[serde(default)]
    pub paused: bool,
    #[serde(rename = "hudVisible", default)]
    pub hud_visible: bool,
    #[serde(default)]
    pub workspaces: Vec<LiveHudWorkspace>,
    #[serde(default)]
    pub frames: Vec<LiveHudFrame>,
}

impl LiveHudSnapshot {
    pub fn is_notion(&self) -> bool {
        self.mode.eq_ignore_ascii_case("notion")
    }

    pub fn is_msplit_header(&self) -> bool {
        self.header_type.len() >= 7
            && self.header_type[self.header_type.len() - 7..].eq_ignore_ascii_case("_msplit")
    }

    pub fn base_header_type(&self) -> &str {
        if self.is_msplit_header() {
            &self.header_type[..self.header_type.len() - 7]
        } else {
            self.header_type.as_str()
        }
    }

    pub fn should_skip_frame_header_strip(&self, f: &LiveHudFrame) -> bool {
        self.hide_tiling_headers && (!self.is_msplit_header() || f.is_top_row())
    }

    pub fn bar_pad_top(&self) -> u32 {
        self.pad.bar_top.max(0.0).round() as u32
    }

    pub fn bar_pad_bottom(&self) -> u32 {
        self.pad.bar_bottom.max(0.0).round() as u32
    }

    pub fn bar_logical_height(&self) -> u32 {
        TOP_BAR_LOGICAL_HEIGHT + self.bar_pad_top() + self.bar_pad_bottom()
    }

    pub fn header_pad_top(&self) -> u32 {
        self.pad.header_top.max(0.0).round() as u32
    }

    pub fn header_pad_bottom(&self) -> u32 {
        self.pad.header_bottom.max(0.0).round() as u32
    }

    pub fn header_band_logical_height(&self) -> u32 {
        TOP_BAR_LOGICAL_HEIGHT + self.header_pad_bottom()
    }

    pub fn effective_tab_bar_height(&self) -> f32 {
        if self.tab_bar_height > 0.0 {
            self.tab_bar_height as f32
        } else if self.is_notion() {
            20.0
        } else {
            0.0
        }
    }

    pub fn title(&self) -> &str {
        if !self.active_title_camel.is_empty() {
            &self.active_title_camel
        } else {
            &self.active_title
        }
    }

    /// Key capturing ONLY frame layout + gap + active frame (plus tabs in Notion mode).
    pub fn frames_render_key(&self) -> String {
        let notion = self.is_notion();
        let hide_hdr = u8::from(self.hide_tiling_headers);
        let ms = u8::from(self.is_msplit_header());
        let hp_top = self.header_pad_top();
        let hp_bot = self.header_pad_bottom();
        let fa = u8::from(
            ms == 1
                && !self.base_header_type().eq_ignore_ascii_case("top_bar_active")
                && self.floating_bars.iter().any(|b| b.active),
        );
        let theme_key = self
            .theme
            .as_ref()
            .map(|t| t.name.as_str())
            .filter(|n| !n.is_empty())
            .unwrap_or(self.theme_name.as_str());
        let wp = u8::from(self.bg_wallpaper);
        let mut s = if notion {
            format!(
                "th:{}:{}|m:notion|tbh:{:.0}|ht:{}|ms:{}|bt:{}|hp:{}:{}|fa:{}|g:{:.1}|",
                theme_key,
                wp,
                self.effective_tab_bar_height(),
                hide_hdr,
                ms,
                self.base_header_type(),
                hp_top,
                hp_bot,
                fa,
                self.gap
            )
        } else {
            format!("th:{}:{}|ht:{}|g:{:.1}|", theme_key, wp, hide_hdr, self.gap)
        };
        for f in &self.frames {
            s.push_str(&format!(
                "{}:{:.4},{:.4},{:.4},{:.4},{},{},{},{};",
                f.id,
                f.x,
                f.y,
                f.w,
                f.h,
                u8::from(f.active),
                f.count,
                u8::from(f.urgent),
                u8::from(f.is_top_row())
            ));
            if notion && !self.should_skip_frame_header_strip(f) {
                s.push_str(&format!("at:{}|tabs:", f.active_tab));
                for (idx, t) in f.tabs.iter().enumerate() {
                    if idx > 0 {
                        s.push('\x1f');
                    }
                    s.push_str(t);
                }
                s.push_str("|tag:");
                for &is_t in &f.tagged_tabs {
                    s.push(if is_t { '1' } else { '0' });
                }
                s.push_str("|urg:");
                for &is_u in &f.urgent_tabs {
                    s.push(if is_u { '1' } else { '0' });
                }
                s.push(';');
            }
        }
        if !notion {
            for tb in &self.title_bars {
                let idxs: Vec<String> = tb.tab_indices.iter().map(|v| v.to_string()).collect();
                let tab_list = tb.tabs.join("\x1f");
                let tag_bits: String =
                    tb.tagged_tabs.iter().map(|&v| if v { '1' } else { '0' }).collect();
                let urg_bits: String =
                    tb.urgent_tabs.iter().map(|&v| if v { '1' } else { '0' }).collect();
                let ps_bits: String =
                    tb.pseudo_tabs.iter().map(|&v| if v { '1' } else { '0' }).collect();
                s.push_str(&format!(
                    "tb:{}:{:.4},{:.4},{:.4},{:.4},{},{},[{}],{},{},{},{};",
                    tb.frame_id,
                    tb.x,
                    tb.y,
                    tb.w,
                    tb.h,
                    u8::from(tb.active),
                    tb.active_tab,
                    idxs.join(","),
                    tab_list,
                    tag_bits,
                    urg_bits,
                    ps_bits
                ));
            }
        }
        s
    }

    pub fn header_tabs_key(&self) -> String {
        if self.header_type.eq_ignore_ascii_case("hud_bar") {
            return String::new();
        }
        let Some(ref ht) = self.header_tabs else {
            return String::new();
        };
        let mut s = format!("ht:{}:{}:{}:", ht.label, u8::from(ht.active), ht.active_tab);
        for (idx, t) in ht.tabs.iter().enumerate() {
            if idx > 0 {
                s.push('\x1f');
            }
            s.push_str(t);
        }
        s.push(':');
        for &v in &ht.tagged_tabs {
            s.push(if v { '1' } else { '0' });
        }
        s.push(':');
        for &v in &ht.urgent_tabs {
            s.push(if v { '1' } else { '0' });
        }
        s.push(':');
        for &v in &ht.pseudo_tabs {
            s.push(if v { '1' } else { '0' });
        }
        s
    }

    /// Key capturing ONLY main status/top-bar content (Notion bottom bar excludes headerTabs; hlwm top bar includes headerTabs).
    pub fn bar_render_key(&self) -> String {
        let prefix = if self.is_notion() { "mode:notion|" } else { "" };
        let htype = if self.header_type.is_empty() {
            "top_bar"
        } else {
            self.header_type.as_str()
        };
        let theme_key = self
            .theme
            .as_ref()
            .map(|t| t.name.as_str())
            .filter(|n| !n.is_empty())
            .unwrap_or(self.theme_name.as_str());
        let mut s = format!(
            "th:{}|{}htype:{}|bt:{}|bb:{}|t:{}|f:{}|p:{}|hv:{}|",
            theme_key,
            prefix,
            htype,
            self.bar_pad_top(),
            self.bar_pad_bottom(),
            self.title(),
            u8::from(self.floating),
            u8::from(self.paused),
            u8::from(self.hud_visible)
        );
        if !self.is_notion() {
            let hk = self.header_tabs_key();
            if !hk.is_empty() {
                s.push_str(&hk);
                s.push('|');
            }
        }
        // Floating indicator (before clock) and ws_bar buttons need float data
        // in every mode.
        s.push_str(&self.floating_bars_key());
        s.push_str(&format!(
            "fc:{}|sp:{}:{}:{}|vm:{}:{}|",
            self.float_count,
            self.sp_count,
            u8::from(self.sp_visible),
            u8::from(self.sp_focused),
            self.vm_count,
            u8::from(self.vm_active)
        ));
        for w in &self.workspaces {
            s.push_str(&format!(
                "{}:{}:{}:{}:{};",
                w.index,
                u8::from(w.active),
                u8::from(w.visible),
                u8::from(w.urgent),
                w.count
            ));
        }
        s
    }

    pub fn is_layered_header_mode(&self) -> bool {
        let base = self.base_header_type();
        base.eq_ignore_ascii_case("top_bar_overwrite")
            || base.eq_ignore_ascii_case("top_bar_floating_above")
            || base.eq_ignore_ascii_case("top_bar_floating_below")
    }

    /// Header bar rows: `top_bar_floating_above` uses a dedicated 2-row band,
    /// all other styles use a single 18px row.
    pub fn header_bar_rows(&self) -> u32 {
        if self.base_header_type().eq_ignore_ascii_case("top_bar_floating_above") {
            2
        } else {
            1
        }
    }

    pub fn header_bar_logical_height(&self) -> u32 {
        let bottom = if self.base_header_type().eq_ignore_ascii_case("top_bar_floating_below") {
            0
        } else {
            self.header_pad_bottom()
        };
        TOP_BAR_LOGICAL_HEIGHT * self.header_bar_rows().max(1) + self.header_pad_top() + bottom
    }

    pub fn floating_bars_key(&self) -> String {
        let mut s = String::new();
        for b in &self.floating_bars {
            let tab_list = b.tabs.join("\u{1f}");
            let urg_bits: String =
                b.urgent_tabs.iter().map(|&v| if v { '1' } else { '0' }).collect();
            s.push_str(&format!(
                "|fb:{}:{:.3},{:.3},{},{},{}:{};",
                b.label,
                b.x,
                b.w,
                u8::from(b.active),
                b.active_tab,
                tab_list,
                urg_bits
            ));
        }
        s
    }

    pub fn positioned_frames_key(&self) -> String {
        let mut s = String::new();
        let msplit = self.is_msplit_header();
        for f in &self.frames {
            if msplit && !f.is_top_row() {
                continue;
            }
            let tab_list = f.tabs.join("\u{1f}");
            let urg_bits: String =
                f.urgent_tabs.iter().map(|&v| if v { '1' } else { '0' }).collect();
            s.push_str(&format!(
                "{}:{:.3},{:.3},{},{},{}:{};",
                f.id,
                f.x,
                f.w,
                u8::from(f.active),
                f.active_tab,
                tab_list,
                urg_bits
            ));
        }
        s
    }

    /// Key capturing ONLY momentary Notion top-bar content (headerTabs,
    /// positioned floating rows, and positioned tiling rows in layered modes).
    pub fn header_bar_render_key(&self) -> String {
        let base = self.base_header_type();
        if !self.is_notion()
            || base.eq_ignore_ascii_case("hud_bar")
            || base.eq_ignore_ascii_case("ws_bar")
        {
            return String::new();
        }
        let ht_pad = self.header_pad_top();
        let hb_pad = if base.eq_ignore_ascii_case("top_bar_floating_below") {
            0
        } else {
            self.header_pad_bottom()
        };
        let theme_key = self
            .theme
            .as_ref()
            .map(|t| t.name.as_str())
            .filter(|n| !n.is_empty())
            .unwrap_or(self.theme_name.as_str());
        // Below mode shows tiling rows only (floating rows live in the separate band).
        if base.eq_ignore_ascii_case("top_bar_floating_below") {
            let s = self.positioned_frames_key();
            return if s.is_empty() {
                s
            } else {
                format!("th:{}|ht:{}|hb:{}|{}", theme_key, ht_pad, hb_pad, s)
            };
        }
        let mut s = self.header_tabs_key();
        // Active mode paints headerTabs only; floating bars must not keep an
        // empty bar visible when nothing is painted from them.
        if base.eq_ignore_ascii_case("top_bar_overwrite")
            || base.eq_ignore_ascii_case("top_bar_floating_above")
        {
            s.push_str(&self.floating_bars_key());
            s.push_str(&self.positioned_frames_key());
        }
        if s.is_empty() {
            s
        } else {
            format!("th:{}|ht:{}|hb:{}|{}", theme_key, ht_pad, hb_pad, s)
        }
    }

    /// Render key for the separate floating band (`top_bar_floating_below`).
    pub fn header_band_render_key(&self) -> String {
        if !self.is_notion() || !self.base_header_type().eq_ignore_ascii_case("top_bar_floating_below")
        {
            return String::new();
        }
        let theme_key = self
            .theme
            .as_ref()
            .map(|t| t.name.as_str())
            .filter(|n| !n.is_empty())
            .unwrap_or(self.theme_name.as_str());
        let s = self.floating_bars_key();
        if s.is_empty() {
            s
        } else {
            format!(
                "th:{}|ht:{}|hb:{}|{}",
                theme_key,
                self.header_pad_top(),
                self.header_pad_bottom(),
                s
            )
        }
    }
}

/// Fast zero-extra-copy full-screen `#5A8E3A` backdrop + hollow frame hairlines directly
/// in little-endian `Argb8888` (`[B, G, R, A]`) for `Layer::Background`.
pub fn render_bg_frames_argb8888(
    logical_w: u32,
    logical_h: u32,
    scale: f32,
    snap: Option<&LiveHudSnapshot>,
) -> Option<(u32, u32, Vec<u8>)> {
    let scale = scale.max(1.0);
    let px_w = ((logical_w as f32) * scale).ceil().max(1.0) as u32;
    let px_h = ((logical_h as f32) * scale).ceil().max(1.0) as u32;
    let total_pixels = (px_w as usize).checked_mul(px_h as usize)?;

    let bg_wallpaper = snap.is_some_and(|s| s.bg_wallpaper);
    let mut buf = vec![0u8; total_pixels * 4];
    if !bg_wallpaper {
        let th = snap.and_then(|s| s.theme.as_ref());
        let (r, g, b) = parse_hex_rgb(th.and_then(|t| t.desktop_bg.as_deref())).unwrap_or((0x5a, 0x8e, 0x3a));
        // Little-endian ARGB8888 [B, G, R, A]
        let bg_px: [u8; 4] = [b, g, r, 0xff];
        for chunk in buf.chunks_exact_mut(4) {
            chunk.copy_from_slice(&bg_px);
        }
    }

    if let Some(s) = snap {
        let th = s.theme.as_ref();
        let c_inner_act = theme_rgba_u32(th.and_then(|t| t.inner_active.as_deref()), 0xaa, (0x34, 0x5f, 0x0c, 0xaa));
        let c_outer_act = theme_rgba_u32(th.and_then(|t| t.outer_active.as_deref()), 0xcc, (0x22, 0x22, 0x22, 0xcc));
        let c_inner_urg = theme_rgba_u32(th.and_then(|t| t.inner_urgent.as_deref()), 0xdd, (0x78, 0x11, 0xa1, 0xdd));
        let c_outer_urg = theme_rgba_u32(th.and_then(|t| t.outer_urgent.as_deref()), 0xee, (0x9a, 0x65, 0xb0, 0xee));
        let c_inner_nrm = theme_rgba_u32(th.and_then(|t| t.inner_normal.as_deref()), 0xaa, (0x56, 0x56, 0x56, 0xaa));
        let c_outer_nrm = theme_rgba_u32(th.and_then(|t| t.outer_normal.as_deref()), 0xcc, (0x10, 0x10, 0x10, 0xcc));
        let multiple = s.frames.len() > 1;
        let gap = s.gap.max(0.0) as f32;
        let frame_pad = if gap > 0.0 {
            (gap * 0.5).clamp(1.0, 6.0)
        } else {
            0.0
        };

        let mut ordered: Vec<&LiveHudFrame> = s.frames.iter().collect();
        ordered.sort_by_key(|f| f.active);

        // Exact herbstluftwm defaults from share/autostart + framedecoration.cpp:
        // frame_border_width = 1, frame_transparent_width = 5,
        // show_frame_decorations = focused_if_multiple
        let outer_t = (1.0 * scale).round().max(1.0) as i32;
        let inner_t = (5.0 * scale).round().max(2.0) as i32;

        for f in ordered {
            // show_frame_decorations = focused_if_multiple:
            //   show = data.hasClients || (isFocused && !isRootFrame)
            let show = f.count > 0 || (f.active && multiple);
            if !show {
                continue;
            }

            let mut fx = (f.x as f32) * (logical_w as f32) - frame_pad;
            let mut fy = (f.y as f32) * (logical_h as f32) - frame_pad;
            let mut fw = (f.w as f32) * (logical_w as f32) + frame_pad * 2.0;
            let mut fh = (f.h as f32) * (logical_h as f32) + frame_pad * 2.0;

            if fx < 0.0 {
                fw += fx;
                fx = 0.0;
            }
            if fy < 0.0 {
                fh += fy;
                fy = 0.0;
            }
            fw = fw.min((logical_w as f32) - fx).max(2.0);
            fh = fh.min((logical_h as f32) - fy).max(2.0);

            let x0 = (fx * scale).round() as i32;
            let y0 = (fy * scale).round() as i32;
            let x1 = ((fx + fw) * scale).round() as i32;
            let y1 = ((fy + fh) * scale).round() as i32;

            if f.active {
                blend_hollow_rect(
                    &mut buf,
                    px_w as i32,
                    px_h as i32,
                    x0 + outer_t,
                    y0 + outer_t,
                    x1 - outer_t,
                    y1 - outer_t,
                    inner_t,
                    c_inner_act,
                );
                blend_hollow_rect(
                    &mut buf,
                    px_w as i32,
                    px_h as i32,
                    x0,
                    y0,
                    x1,
                    y1,
                    outer_t,
                    c_outer_act,
                );
            } else if f.urgent {
                blend_hollow_rect(
                    &mut buf,
                    px_w as i32,
                    px_h as i32,
                    x0 + outer_t,
                    y0 + outer_t,
                    x1 - outer_t,
                    y1 - outer_t,
                    inner_t,
                    c_inner_urg,
                );
                blend_hollow_rect(
                    &mut buf,
                    px_w as i32,
                    px_h as i32,
                    x0,
                    y0,
                    x1,
                    y1,
                    outer_t,
                    c_outer_urg,
                );
            } else {
                blend_hollow_rect(
                    &mut buf,
                    px_w as i32,
                    px_h as i32,
                    x0 + outer_t,
                    y0 + outer_t,
                    x1 - outer_t,
                    y1 - outer_t,
                    inner_t,
                    c_inner_nrm,
                );
                blend_hollow_rect(
                    &mut buf,
                    px_w as i32,
                    px_h as i32,
                    x0,
                    y0,
                    x1,
                    y1,
                    outer_t,
                    c_outer_nrm,
                );
            }
        }
    }

    Some((px_w, px_h, buf))
}

#[allow(clippy::too_many_arguments)]
fn blend_hollow_rect(
    buf: &mut [u8],
    bw: i32,
    bh: i32,
    x0: i32,
    y0: i32,
    x1: i32,
    y1: i32,
    thickness: i32,
    (sr, sg, sb, sa): (u32, u32, u32, u32),
) {
    if x1 <= x0 || y1 <= y0 || thickness <= 0 {
        return;
    }
    let t = thickness;
    // Top edge
    blend_solid_rect(buf, bw, bh, x0, y0, x1, (y0 + t).min(y1), (sr, sg, sb, sa));
    // Bottom edge
    blend_solid_rect(buf, bw, bh, x0, (y1 - t).max(y0 + t), x1, y1, (sr, sg, sb, sa));
    // Left edge (between top and bottom)
    blend_solid_rect(
        buf,
        bw,
        bh,
        x0,
        y0 + t,
        (x0 + t).min(x1),
        (y1 - t).max(y0 + t),
        (sr, sg, sb, sa),
    );
    // Right edge (between top and bottom)
    blend_solid_rect(
        buf,
        bw,
        bh,
        (x1 - t).max(x0 + t),
        y0 + t,
        x1,
        (y1 - t).max(y0 + t),
        (sr, sg, sb, sa),
    );
}

#[allow(clippy::too_many_arguments)]
fn blend_solid_rect(
    buf: &mut [u8],
    bw: i32,
    bh: i32,
    x0: i32,
    y0: i32,
    x1: i32,
    y1: i32,
    (sr, sg, sb, sa): (u32, u32, u32, u32),
) {
    let rx0 = x0.max(0).min(bw);
    let ry0 = y0.max(0).min(bh);
    let rx1 = x1.max(0).min(bw);
    let ry1 = y1.max(0).min(bh);
    if rx1 <= rx0 || ry1 <= ry0 {
        return;
    }
    let inv_a = 255 - sa;
    // Pre-blended against opaque #5A8E3A background in little-endian [B, G, R, A]
    for y in ry0..ry1 {
        let row_off = (y as usize) * (bw as usize) * 4;
        for x in rx0..rx1 {
            let idx = row_off + (x as usize) * 4;
            let db = buf[idx] as u32;
            let dg = buf[idx + 1] as u32;
            let dr = buf[idx + 2] as u32;
            buf[idx] = ((sb * sa + db * inv_a) / 255) as u8;
            buf[idx + 1] = ((sg * sa + dg * inv_a) / 255) as u8;
            buf[idx + 2] = ((sr * sa + dr * inv_a) / 255) as u8;
            buf[idx + 3] = 0xff;
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HudHitTarget {
    Ws {
        index: usize,
    },
    Badge {
        badge: &'static str,
    },
    Panel {
        panel: &'static str,
    },
    Title,
    Tab {
        layer: &'static str,
        frame_id: Option<String>,
        window_hash: Option<i64>,
        tab_index: usize,
    },
}

#[derive(Debug, Clone)]
pub struct HudHitRegion {
    pub x0: f32,
    pub y0: f32,
    pub x1: f32,
    pub y1: f32,
    pub target: HudHitTarget,
    pub row_key: String,
}

impl HudHitRegion {
    pub fn contains(&self, x: f32, y: f32) -> bool {
        x >= self.x0 && x <= self.x1 && y >= self.y0 && y <= self.y1
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HudHitSurface {
    Bg,
    Bar,
    HeaderBar,
    HeaderBand,
}

pub struct TopBarRenderer {
    font_system: FontSystem,
    swash_cache: SwashCache,
    bg_hits: Vec<HudHitRegion>,
    bar_hits: Vec<HudHitRegion>,
    header_hits: Vec<HudHitRegion>,
    band_hits: Vec<HudHitRegion>,
    hovered_tab: Option<(String, usize)>,
}

impl Default for TopBarRenderer {
    fn default() -> Self {
        Self::new()
    }
}

impl TopBarRenderer {
    pub fn new() -> Self {
        Self {
            font_system: FontSystem::new(),
            swash_cache: SwashCache::new(),
            bg_hits: Vec::new(),
            bar_hits: Vec::new(),
            header_hits: Vec::new(),
            band_hits: Vec::new(),
            hovered_tab: None,
        }
    }

    pub fn hovered_tab(&self) -> Option<&(String, usize)> {
        self.hovered_tab.as_ref()
    }

    pub fn set_hovered_tab(&mut self, next: Option<(String, usize)>) -> bool {
        if self.hovered_tab == next {
            return false;
        }
        self.hovered_tab = next;
        true
    }

    fn hits_for(&self, surface: HudHitSurface) -> &[HudHitRegion] {
        match surface {
            HudHitSurface::Bg => &self.bg_hits,
            HudHitSurface::Bar => &self.bar_hits,
            HudHitSurface::HeaderBar => &self.header_hits,
            HudHitSurface::HeaderBand => &self.band_hits,
        }
    }

    fn push_hit(&mut self, surface: HudHitSurface, region: HudHitRegion) {
        match surface {
            HudHitSurface::Bg => self.bg_hits.push(region),
            HudHitSurface::Bar => self.bar_hits.push(region),
            HudHitSurface::HeaderBar => self.header_hits.push(region),
            HudHitSurface::HeaderBand => self.band_hits.push(region),
        }
    }

    /// Topmost hit at logical surface coords (reverse painter's order).
    pub fn hit_test(&self, surface: HudHitSurface, lx: f32, ly: f32) -> Option<&HudHitRegion> {
        self.hits_for(surface).iter().rev().find(|r| r.contains(lx, ly))
    }

    /// All overlapping tab hits at logical coords, ordered top-to-bottom.
    pub fn hit_stack_tabs(&self, surface: HudHitSurface, lx: f32, ly: f32) -> Vec<&HudHitRegion> {
        self.hits_for(surface)
            .iter()
            .rev()
            .filter(|r| r.contains(lx, ly) && matches!(r.target, HudHitTarget::Tab { .. }))
            .collect()
    }

    /// Computes next hovered tab with accordion stability: if pointer is still inside
    /// the currently expanded hovered tab's rect, keep it active without flickering.
    pub fn resolve_hovered_tab(
        &self,
        surface: HudHitSurface,
        lx: f32,
        ly: f32,
    ) -> Option<(String, usize)> {
        if let Some((ref cur_row, cur_idx)) = self.hovered_tab {
            if let Some(cur) = self.hits_for(surface).iter().rev().find(|r| {
                r.row_key == *cur_row
                    && matches!(r.target, HudHitTarget::Tab { tab_index, .. } if tab_index == cur_idx)
            }) && cur.contains(lx, ly)
            {
                return Some((cur_row.clone(), cur_idx));
            }
        }
        let hit = self.hit_test(surface, lx, ly)?;
        if let HudHitTarget::Tab { tab_index, .. } = hit.target {
            if !hit.row_key.is_empty() {
                return Some((hit.row_key.clone(), tab_index));
            }
        }
        None
    }

    pub fn hit_to_click_json(screen: &str, target: &HudHitTarget) -> Option<String> {
        match target {
            HudHitTarget::Ws { index } => Some(
                serde_json::json!({ "kind": "ws", "screen": screen, "index": index }).to_string(),
            ),
            HudHitTarget::Badge { badge } => Some(
                serde_json::json!({ "kind": "badge", "screen": screen, "badge": badge })
                    .to_string(),
            ),
            HudHitTarget::Panel { panel } => Some(
                serde_json::json!({ "kind": "panel", "screen": screen, "panel": panel })
                    .to_string(),
            ),
            HudHitTarget::Title => None,
            HudHitTarget::Tab {
                layer,
                frame_id,
                window_hash,
                tab_index,
            } => Some(
                serde_json::json!({
                    "kind": "tab",
                    "screen": screen,
                    "layer": layer,
                    "frameId": frame_id,
                    "windowHash": window_hash,
                    "tabIndex": tab_index,
                })
                .to_string(),
            ),
        }
    }

    pub fn target_to_drop_json(target: &HudHitTarget) -> Option<serde_json::Value> {
        match target {
            HudHitTarget::Ws { index } => Some(serde_json::json!({
                "kind": "ws",
                "index": index,
            })),
            HudHitTarget::Badge { badge } if *badge == "sp" || *badge == "float" => {
                Some(serde_json::json!({
                    "kind": "badge",
                    "badge": badge,
                }))
            }
            HudHitTarget::Tab {
                layer,
                frame_id,
                window_hash,
                tab_index,
            } => {
                let mut obj = serde_json::json!({
                    "kind": "tab",
                    "layer": layer,
                    "tabIndex": tab_index,
                });
                if let Some(fid) = frame_id {
                    obj["frameId"] = serde_json::json!(fid);
                }
                if let Some(wh) = window_hash {
                    obj["windowHash"] = serde_json::json!(wh);
                }
                Some(obj)
            }
            _ => None,
        }
    }

    pub fn build_tab_move_json(
        screen: &str,
        src: &HudHitTarget,
        dst: serde_json::Value,
        force_float: bool,
    ) -> Option<String> {
        let src_val = match src {
            HudHitTarget::Title => serde_json::json!({ "layer": "active" }),
            HudHitTarget::Tab {
                layer,
                frame_id,
                window_hash,
                tab_index,
            } => {
                let mut obj = serde_json::json!({
                    "layer": layer,
                    "tabIndex": tab_index,
                });
                if let Some(fid) = frame_id {
                    obj["frameId"] = serde_json::json!(fid);
                }
                if let Some(wh) = window_hash {
                    obj["windowHash"] = serde_json::json!(wh);
                }
                obj
            }
            _ => return None,
        };
        let mut payload = serde_json::json!({
            "kind": "tabMove",
            "screen": screen,
            "src": src_val,
            "dst": dst,
        });
        if force_float {
            payload["forceFloat"] = serde_json::json!(true);
        }
        Some(payload.to_string())
    }

    pub fn stack_to_click_json(screen: &str, hits: &[&HudHitRegion]) -> Option<String> {
        let targets: Vec<serde_json::Value> = hits
            .iter()
            .filter_map(|r| match &r.target {
                HudHitTarget::Tab {
                    layer,
                    frame_id,
                    window_hash,
                    tab_index,
                } => Some(serde_json::json!({
                    "layer": layer,
                    "frameId": frame_id,
                    "windowHash": window_hash,
                    "tabIndex": tab_index,
                })),
                _ => None,
            })
            .collect();
        if targets.is_empty() {
            return None;
        }
        Some(
            serde_json::json!({
                "kind": "stackCycle",
                "screen": screen,
                "targets": targets,
            })
            .to_string(),
        )
    }

    /// Renders `Layer::Background`: delegates to the zero-copy herbstluftwm renderer when
    /// `mode != "notion"`, or renders NotionWM `look_newviolet` HiDPI frames + segmented tab strips.
    pub fn render_bg_frames_argb8888(
        &mut self,
        logical_w: u32,
        logical_h: u32,
        scale: f32,
        snap: Option<&LiveHudSnapshot>,
    ) -> Option<(u32, u32, Vec<u8>)> {
        self.bg_hits.clear();
        let Some(s) = snap else {
            return render_bg_frames_argb8888(logical_w, logical_h, scale, None);
        };
        if !s.is_notion() {
            let lw = logical_w as f32;
            let lh = logical_h as f32;
            for f in &s.frames {
                self.bg_hits.push(HudHitRegion {
                    x0: (f.x as f32) * lw,
                    y0: (f.y as f32) * lh,
                    x1: ((f.x + f.w) as f32) * lw,
                    y1: ((f.y + f.h) as f32) * lh,
                    target: HudHitTarget::Tab {
                        layer: "tile",
                        frame_id: Some(f.id.clone()),
                        window_hash: None,
                        tab_index: f.active_tab,
                    },
                    row_key: String::new(),
                });
            }
            let (px_w, px_h, mut buf) =
                render_bg_frames_argb8888(logical_w, logical_h, scale, Some(s))?;
            if !s.title_bars.is_empty() {
                self.draw_hlwm_title_bars_argb(
                    &mut buf,
                    px_w as i32,
                    px_h as i32,
                    lw,
                    lh,
                    scale.max(1.0),
                    s,
                );
            }
            return Some((px_w, px_h, buf));
        }

        let scale = scale.max(1.0);
        let px_w = ((logical_w as f32) * scale).ceil().max(1.0) as u32;
        let px_h = ((logical_h as f32) * scale).ceil().max(1.0) as u32;
        let total_pixels = (px_w as usize).checked_mul(px_h as usize)?;

        let th = s.theme.as_ref();
        let mut buf = vec![0u8; total_pixels * 4];
        if !s.bg_wallpaper {
            let (r, g, b) = parse_hex_rgb(th.and_then(|t| t.desktop_bg.as_deref())).unwrap_or((0x1c, 0x1c, 0x22));
            let bg_px: [u8; 4] = [b, g, r, 0xff];
            for chunk in buf.chunks_exact_mut(4) {
                chunk.copy_from_slice(&bg_px);
            }
        }

        let c_frame_bg = theme_rgba_u32(th.and_then(|t| t.frame_bg.as_deref()), 0xff, (0x14, 0x14, 0x1a, 0xff));
        let c_bar_bg = theme_rgba_u32(th.and_then(|t| t.bar_bg.as_deref()), 0xff, (0x1c, 0x1c, 0x22, 0xff));
        let c_act_hi = theme_rgba_u32(th.and_then(|t| t.active_hi.as_deref()), 0xff, (0x99, 0x99, 0xcc, 0xff));
        let c_act_mid = theme_rgba_u32(th.and_then(|t| t.active_mid.as_deref()), 0xff, (0x66, 0x66, 0x99, 0xff));
        let c_act_lo = theme_rgba_u32(th.and_then(|t| t.active_lo.as_deref()), 0xff, (0x33, 0x33, 0x66, 0xff));
        let c_act_fg = theme_text(th.and_then(|t| t.active_fg.as_deref()), (0xff, 0xff, 0xff));
        let c_nrm_hi = theme_rgba_u32(th.and_then(|t| t.normal_hi.as_deref()), 0xff, (0x55, 0x55, 0x66, 0xff));
        let c_nrm_lo = theme_rgba_u32(th.and_then(|t| t.normal_lo.as_deref()), 0xff, (0x1e, 0x1e, 0x26, 0xff));
        let c_ai_bg = theme_rgba_u32(th.and_then(|t| t.tab_act_inact_bg.as_deref()), 0xff, (0x3f, 0x3f, 0x52, 0xff));
        let c_ai_hi = theme_rgba_u32(th.and_then(|t| t.tab_act_inact_hi.as_deref()), 0xff, (0x5c, 0x5c, 0x78, 0xff));
        let c_ai_lo = theme_rgba_u32(th.and_then(|t| t.tab_act_inact_lo.as_deref()), 0xff, (0x26, 0x26, 0x33, 0xff));
        let c_ai_fg = theme_text(th.and_then(|t| t.tab_act_inact_fg.as_deref()), (0xc8, 0xc8, 0xdc));
        let c_ua_bg = theme_rgba_u32(th.and_then(|t| t.tab_unf_act_bg.as_deref()), 0xff, (0x46, 0x46, 0x5c, 0xff));
        let c_ua_hi = theme_rgba_u32(th.and_then(|t| t.tab_unf_act_hi.as_deref()), 0xff, (0x66, 0x66, 0x80, 0xff));
        let c_ua_lo = theme_rgba_u32(th.and_then(|t| t.tab_unf_act_lo.as_deref()), 0xff, (0x2a, 0x2a, 0x38, 0xff));
        let c_ua_fg = theme_text(th.and_then(|t| t.tab_unf_act_fg.as_deref()), (0xe0, 0xe0, 0xf0));
        let c_ui_bg = theme_rgba_u32(th.and_then(|t| t.tab_unf_inact_bg.as_deref()), 0xff, (0x28, 0x28, 0x32, 0xff));
        let c_ui_hi = theme_rgba_u32(th.and_then(|t| t.tab_unf_inact_hi.as_deref()), 0xff, (0x3e, 0x3e, 0x4e, 0xff));
        let c_ui_lo = theme_rgba_u32(th.and_then(|t| t.tab_unf_inact_lo.as_deref()), 0xff, (0x18, 0x18, 0x20, 0xff));
        let c_ui_fg = theme_text(th.and_then(|t| t.tab_unf_inact_fg.as_deref()), (0x8a, 0x8a, 0x9e));
        let c_emp_bg = theme_rgba_u32(th.and_then(|t| t.tab_empty_act_bg.as_deref()), 0xff, (0x48, 0x48, 0x6c, 0xff));
        let c_urg_sel = theme_rgba_u32(th.and_then(|t| t.urgent_tab_sel_bg.as_deref()), 0xff, (0xb0, 0x30, 0x30, 0xff));
        let c_urg_uns = theme_rgba_u32(th.and_then(|t| t.urgent_tab_unsel_bg.as_deref()), 0xff, (0x90, 0x10, 0x10, 0xff));
        let c_urg_bdr = theme_rgba_u32(th.and_then(|t| t.urgent_tab_border.as_deref()), 0xff, (0xc0, 0x40, 0x40, 0xff));

        let bw = px_w as i32;
        let bh = px_h as i32;
        let bevel = (1.0 * scale).round().max(1.0) as i32;
        let tab_bar_h = (s.effective_tab_bar_height() * scale).round().max(16.0) as i32;
        let font_size = (11.0 * scale).clamp(9.0, 44.0);
        let line_h = (font_size * 1.2).ceil();
        let text_pad = (6.0 * scale).round().max(4.0) as i32;

        let mut ordered: Vec<&LiveHudFrame> = s.frames.iter().collect();
        ordered.sort_by_key(|f| f.active);

        for f in ordered {
            let x0 = ((f.x as f32) * (logical_w as f32) * scale).round() as i32;
            let y0 = ((f.y as f32) * (logical_h as f32) * scale).round() as i32;
            let x1 = (((f.x + f.w) as f32) * (logical_w as f32) * scale).round() as i32;
            let y1 = (((f.y + f.h) as f32) * (logical_h as f32) * scale).round() as i32;
            let fw = x1 - x0;
            let fh = y1 - y0;
            if fw < 4 || fh < 4 {
                continue;
            }

            // Whole-frame click target (focus empty frame or active tab in frame)
            self.bg_hits.push(HudHitRegion {
                x0: (x0 as f32) / scale,
                y0: (y0 as f32) / scale,
                x1: (x1 as f32) / scale,
                y1: (y1 as f32) / scale,
                target: HudHitTarget::Tab {
                    layer: "tile",
                    frame_id: Some(f.id.clone()),
                    window_hash: None,
                    tab_index: f.active_tab,
                },
                row_key: String::new(),
            });

            // Client well background (skip when wallpaper transparency is enabled)
            if !s.bg_wallpaper {
                blend_solid_rect(&mut buf, bw, bh, x0, y0, x1, y1, c_frame_bg);
            }

            // Outer beveled border around frame
            let (f_hi, f_lo) = if f.active {
                (c_act_hi, c_act_lo)
            } else {
                (c_nrm_hi, c_nrm_lo)
            };
            draw_beveled_box_argb(&mut buf, bw, bh, x0, y0, x1, y1, None, f_hi, f_lo, bevel);

            if s.should_skip_frame_header_strip(f) {
                continue;
            }

            if s.is_msplit_header() && !f.is_top_row() {
                let hdr_top = ((s.header_pad_top() as f32) * scale).round() as i32;
                let hdr_bottom = ((s.header_pad_bottom() as f32) * scale).round() as i32;
                let row_h = ((TOP_BAR_LOGICAL_HEIGHT as f32) * scale).ceil().max(16.0) as i32;
                let band_h = (row_h + hdr_top + hdr_bottom).min(fh);
                blend_solid_rect(&mut buf, bw, bh, x0, y0, x1, y0 + band_h, c_bar_bg);
                let cy0 = y0 + hdr_top.min(band_h);
                let cy1 = (cy0 + row_h).min(y0 + band_h);
                let muted = !s.base_header_type().eq_ignore_ascii_case("top_bar_active")
                    && s.floating_bars.iter().any(|b| b.active);
                let names: Vec<&str> = if f.tabs.is_empty() {
                    vec!["<empty>"]
                } else {
                    f.tabs.iter().map(|t| t.as_str()).collect()
                };
                let count = names.len();
                let sel = if f.tabs.is_empty() { None } else { Some(f.active_tab.min(count - 1)) };
                let gap = if count > 1 { bevel } else { 0 };
                let total_gap = gap * ((count as i32) - 1);
                let mut widths: Vec<f32> = Vec::with_capacity(count);
                let mut raw_sum = 0.0f32;
                for raw in &names {
                    let tw = (self.measure_text_width(raw, font_size, line_h) + 24.0 * scale)
                        .clamp(96.0 * scale, 220.0 * scale);
                    widths.push(tw);
                    raw_sum += tw;
                }
                let avail_w = fw as f32;
                let scale_down = if raw_sum + (total_gap as f32) > avail_w {
                    ((avail_w - (total_gap as f32)) / raw_sum.max(1.0)).max(0.1)
                } else {
                    1.0
                };
                let drawn_w = ((raw_sum * scale_down).round() as i32 + total_gap).min(fw);
                let mut gx = if s.base_header_type().eq_ignore_ascii_case("top_bar_active") {
                    x0 + ((fw - drawn_w) / 2).max(0)
                } else {
                    x0
                };
                for (i, raw) in names.iter().enumerate() {
                    let tw = (widths[i] * scale_down).round() as i32;
                    let sx0 = gx;
                    let sx1 = (gx + tw).min(x1);
                    if sx1 - sx0 < 8 {
                        break;
                    }
                    let is_sel = sel == Some(i);
                    let is_urgent = !f.tabs.is_empty() && f.urgent_tabs.get(i).copied().unwrap_or(false);
                    let (bg, hi, lo, fg) = if is_urgent {
                        (
                            if is_sel { c_urg_sel } else { c_urg_uns },
                            c_urg_bdr,
                            c_urg_bdr,
                            if is_sel { TextColor::rgb(0xff, 0xff, 0xff) } else { TextColor::rgb(0xee, 0xee, 0xee) },
                        )
                    } else if muted {
                        (
                            if is_sel { c_ua_bg } else { c_ui_bg },
                            if is_sel { c_ua_hi } else { c_ui_hi },
                            if is_sel { c_ua_lo } else { c_ui_lo },
                            c_ui_fg,
                        )
                    } else if f.active && is_sel {
                        (c_act_mid, c_act_hi, c_act_lo, c_act_fg)
                    } else if f.active {
                        (c_ai_bg, c_ai_hi, c_ai_lo, c_ai_fg)
                    } else if is_sel {
                        (c_ua_bg, c_ua_hi, c_ua_lo, c_ua_fg)
                    } else {
                        (c_ui_bg, c_ui_hi, c_ui_lo, c_ui_fg)
                    };
                    if !f.tabs.is_empty() {
                        self.bg_hits.push(HudHitRegion {
                            x0: (sx0 as f32) / scale,
                            y0: (cy0 as f32) / scale,
                            x1: (sx1 as f32) / scale,
                            y1: (cy1 as f32) / scale,
                            target: HudHitTarget::Tab {
                                layer: "tile",
                                frame_id: Some(f.id.clone()),
                                window_hash: None,
                                tab_index: i,
                            },
                            row_key: format!("tile:{}", f.id),
                        });
                    }
                    draw_beveled_box_argb(&mut buf, bw, bh, sx0, cy0, sx1, cy1, Some(bg), hi, lo, bevel);
                    self.draw_centered_tab_text_argb(
                        &mut buf, bw, bh, raw, sx0, cy0, sx1, cy1, text_pad, font_size, line_h, fg,
                    );
                    gx = sx1 + gap;
                }
                continue;
            }

            let strip_h = tab_bar_h.min(fh);
            let sy1 = y0 + strip_h;

            if f.tabs.is_empty() {
                let (bg, hi, lo, fg) = if f.active {
                    (c_emp_bg, c_act_hi, c_act_lo, c_ua_fg)
                } else {
                    (c_ui_bg, c_ui_hi, c_ui_lo, c_ui_fg)
                };
                draw_beveled_box_argb(&mut buf, bw, bh, x0, y0, x1, sy1, Some(bg), hi, lo, bevel);
                self.draw_centered_tab_text_argb(
                    &mut buf, bw, bh, "<empty>", x0, y0, x1, sy1, text_pad, font_size, line_h, fg,
                );
            } else {
                let count = f.tabs.len();
                let active_idx = f.active_tab.min(count - 1);
                let gap = if count > 1 { bevel } else { 0 };
                let total_gaps = gap * ((count as i32) - 1);
                let seg_w = ((fw - total_gaps) as f32 / (count as f32)).max(12.0);

                for (i, label) in f.tabs.iter().enumerate() {
                    let sx0 = x0 + ((i as f32) * (seg_w + (gap as f32))).round() as i32;
                    let sx1 = if i + 1 == count {
                        x1
                    } else {
                        x0 + ((i as f32) * (seg_w + (gap as f32)) + seg_w).round() as i32
                    };
                    if sx1 <= sx0 {
                        continue;
                    }
                    self.bg_hits.push(HudHitRegion {
                        x0: (sx0 as f32) / scale,
                        y0: (y0 as f32) / scale,
                        x1: (sx1 as f32) / scale,
                        y1: (sy1 as f32) / scale,
                        target: HudHitTarget::Tab {
                            layer: "tile",
                            frame_id: Some(f.id.clone()),
                            window_hash: None,
                            tab_index: i,
                        },
                        row_key: String::new(),
                    });
                    let is_sel = i == active_idx;
                    let is_urgent = f.urgent_tabs.get(i).copied().unwrap_or(false);
                    let (bg, hi, lo, fg) = if is_urgent {
                        (
                            if is_sel { c_urg_sel } else { c_urg_uns },
                            c_urg_bdr,
                            c_urg_bdr,
                            if is_sel {
                                TextColor::rgb(0xff, 0xff, 0xff)
                            } else {
                                TextColor::rgb(0xee, 0xee, 0xee)
                            },
                        )
                    } else if f.active && is_sel {
                        (c_act_mid, c_act_hi, c_act_lo, c_act_fg)
                    } else if f.active {
                        (c_ai_bg, c_ai_hi, c_ai_lo, c_ai_fg)
                    } else if is_sel {
                        (c_ua_bg, c_ua_hi, c_ua_lo, c_ua_fg)
                    } else {
                        (c_ui_bg, c_ui_hi, c_ui_lo, c_ui_fg)
                    };
                    draw_beveled_box_argb(&mut buf, bw, bh, sx0, y0, sx1, sy1, Some(bg), hi, lo, bevel);
                    if f.tagged_tabs.get(i).copied().unwrap_or(false) {
                        let inset = bevel + (1.5 * scale).round().max(1.0) as i32;
                        let arm = (6.0 * scale).round().max(4.0) as i32;
                        let stroke = (2.0 * scale).round().max(1.0) as i32;
                        if sx1 - sx0 > inset * 2 + arm && sy1 - y0 > inset + arm {
                            let mc = if is_sel || f.active {
                                (0xff, 0xff, 0xff, 0xff)
                            } else {
                                (0xd8, 0xd8, 0xf0, 0xff)
                            };
                            // Notion tagged top-right corner L-mark
                            blend_solid_rect(
                                &mut buf,
                                bw,
                                bh,
                                sx1 - inset - arm,
                                y0 + inset,
                                sx1 - inset,
                                y0 + inset + stroke,
                                mc,
                            );
                            blend_solid_rect(
                                &mut buf,
                                bw,
                                bh,
                                sx1 - inset - stroke,
                                y0 + inset,
                                sx1 - inset,
                                y0 + inset + arm,
                                mc,
                            );
                        }
                    }
                    self.draw_centered_tab_text_argb(
                        &mut buf, bw, bh, label, sx0, y0, sx1, sy1, text_pad, font_size, line_h, fg,
                    );
                }
            }
        }

        Some((px_w, px_h, buf))
    }

    #[allow(clippy::too_many_arguments)]
    fn draw_hlwm_title_bars_argb(
        &mut self,
        buf: &mut [u8],
        bw: i32,
        bh: i32,
        logical_w: f32,
        logical_h: f32,
        scale: f32,
        s: &LiveHudSnapshot,
    ) {
        let border_t = (1.0 * scale).round().max(1.0) as i32;
        let font_size = (11.0 * scale).clamp(9.0, 44.0);
        let line_h = (font_size * 1.2).ceil();
        let text_pad = (7.0 * scale).round().max(4.0) as i32;

        // Push tile-cell hit regions first so segment hits pushed below take priority in rev() order.
        for tb in &s.title_bars {
            let active_seg = tb.active_tab.min(tb.tab_indices.len().saturating_sub(1));
            let real_idx = tb
                .tab_indices
                .get(active_seg)
                .copied()
                .unwrap_or(tb.active_tab);
            let tx0 = (tb.resolved_tile_x() as f32) * logical_w;
            let ty0 = (tb.resolved_tile_y() as f32) * logical_h;
            let tx1 = ((tb.resolved_tile_x() + tb.resolved_tile_w()) as f32) * logical_w;
            let ty1 = ((tb.resolved_tile_y() + tb.resolved_tile_h()) as f32) * logical_h;
            self.bg_hits.push(HudHitRegion {
                x0: tx0,
                y0: ty0,
                x1: tx1,
                y1: ty1,
                target: HudHitTarget::Tab {
                    layer: "tile",
                    frame_id: Some(tb.frame_id.clone()),
                    window_hash: None,
                    tab_index: real_idx,
                },
                row_key: String::new(),
            });
        }

        let th = s.theme.as_ref();
        let d_act_bg = theme_rgba_u32(th.and_then(|t| t.dec_active_bg.as_deref()), 0xff, (0x34, 0x5f, 0x0c, 0xff));
        let d_act_out = theme_rgba_u32(th.and_then(|t| t.dec_active_outer.as_deref()), 0xff, (0x78, 0x91, 0x61, 0xff));
        let d_act_fg = theme_text(th.and_then(|t| t.dec_active_fg.as_deref()), (0xff, 0xff, 0xff));
        let d_ai_bg = theme_rgba_u32(th.and_then(|t| t.dec_active_inact_bg.as_deref()), 0xff, (0x2b, 0x4f, 0x0a, 0xff));
        let d_ai_out = theme_rgba_u32(th.and_then(|t| t.dec_active_inact_outer.as_deref()), 0xff, (0x6c, 0x82, 0x57, 0xff));
        let d_ai_fg = theme_text(th.and_then(|t| t.dec_active_inact_fg.as_deref()), (0xab, 0xab, 0xab));
        let d_nrm_bg = theme_rgba_u32(th.and_then(|t| t.dec_normal_bg.as_deref()), 0xff, (0x32, 0x32, 0x32, 0xff));
        let d_nrm_out = theme_rgba_u32(th.and_then(|t| t.dec_normal_outer.as_deref()), 0xff, (0x60, 0x60, 0x60, 0xff));
        let d_nrm_fg = theme_text(th.and_then(|t| t.dec_normal_fg.as_deref()), (0x89, 0x89, 0x89));
        let d_ni_bg = theme_rgba_u32(th.and_then(|t| t.dec_normal_inact_bg.as_deref()), 0xff, (0x1f, 0x1f, 0x1f, 0xff));
        let d_ni_out = d_nrm_out;
        let d_ni_fg = d_nrm_fg;
        let d_urg_bg = theme_rgba_u32(th.and_then(|t| t.dec_urgent_bg.as_deref()), 0xff, (0x78, 0x11, 0xa1, 0xff));
        let d_urg_out = theme_rgba_u32(th.and_then(|t| t.dec_urgent_outer.as_deref()), 0xff, (0x9a, 0x65, 0xb0, 0xff));
        let d_urg_fg = theme_text(th.and_then(|t| t.dec_urgent_fg.as_deref()), (0xff, 0xff, 0xff));

        let mut ordered: Vec<&LiveHudTitleBar> = s.title_bars.iter().collect();
        ordered.sort_by_key(|tb| tb.active);

        for tb in ordered {
            if tb.tabs.is_empty() {
                continue;
            }
            let x0 = ((tb.x as f32) * logical_w * scale).round() as i32;
            let y0 = ((tb.y as f32) * logical_h * scale).round() as i32;
            let x1 = (((tb.x + tb.w) as f32) * logical_w * scale).round() as i32;
            let y1 = (((tb.y + tb.h) as f32) * logical_h * scale).round() as i32;
            let fw = x1 - x0;
            let fh = y1 - y0;
            if fw < 8 || fh < 8 {
                continue;
            }

            let count = tb.tabs.len();
            let active_idx = tb.active_tab.min(count - 1);
            let seg_w = (fw as f32) / (count as f32);
            let bottom_scheme_outer = if tb.active { d_act_out } else { d_nrm_out };

            for (i, raw_label) in tb.tabs.iter().enumerate() {
                let sx0 = x0 + ((i as f32) * seg_w).round() as i32;
                let sx1 = if i + 1 == count {
                    x1
                } else {
                    x0 + (((i + 1) as f32) * seg_w).round() as i32
                };
                if sx1 - sx0 < 4 {
                    continue;
                }
                let real_idx = tb.tab_indices.get(i).copied().unwrap_or(i);
                self.bg_hits.push(HudHitRegion {
                    x0: (sx0 as f32) / scale,
                    y0: (y0 as f32) / scale,
                    x1: (sx1 as f32) / scale,
                    y1: (y1 as f32) / scale,
                    target: HudHitTarget::Tab {
                        layer: "tile",
                        frame_id: Some(tb.frame_id.clone()),
                        window_hash: None,
                        tab_index: real_idx,
                    },
                    row_key: format!("tile:{}", tb.frame_id),
                });

                let is_sel = i == active_idx;
                let is_urgent = tb.urgent_tabs.get(i).copied().unwrap_or(false);
                let is_tagged = tb.tagged_tabs.get(i).copied().unwrap_or(false);
                let is_pseudo = tb.pseudo_tabs.get(i).copied().unwrap_or(false);

                let (bg, outer, fg) = if is_urgent {
                    (d_urg_bg, d_urg_out, d_urg_fg)
                } else if tb.active && is_sel {
                    (d_act_bg, d_act_out, d_act_fg)
                } else if tb.active {
                    (d_ai_bg, d_ai_out, d_ai_fg)
                } else if is_sel {
                    (d_nrm_bg, d_nrm_out, d_nrm_fg)
                } else {
                    (d_ni_bg, d_ni_out, d_ni_fg)
                };

                // Fill tab background
                blend_solid_rect(buf, bw, bh, sx0, y0, sx1, y1, bg);
                // 1px outer border on top, left, right
                blend_solid_rect(buf, bw, bh, sx0, y0, sx1, (y0 + border_t).min(y1), outer);
                blend_solid_rect(buf, bw, bh, sx0, y0, (sx0 + border_t).min(sx1), y1, outer);
                blend_solid_rect(buf, bw, bh, (sx1 - border_t).max(sx0), y0, sx1, y1, outer);
                // Unselected tabs in tabbed_max draw scheme.outer_color along bottom
                if !is_sel {
                    let bot_c = if is_urgent { d_urg_out } else { bottom_scheme_outer };
                    blend_solid_rect(buf, bw, bh, sx0, (y1 - border_t).max(y0), sx1, y1, bot_c);
                }

                if is_tagged {
                    let inset = border_t + (1.5 * scale).round().max(1.0) as i32;
                    let arm = (6.0 * scale).round().max(4.0) as i32;
                    let stroke = (2.0 * scale).round().max(1.0) as i32;
                    if sx1 - sx0 > inset * 2 + arm && y1 - y0 > inset + arm {
                        let mc = if tb.active || is_sel {
                            (0xff, 0xff, 0xff, 0xff)
                        } else {
                            (0x9c, 0xa6, 0x68, 0xff)
                        };
                        blend_solid_rect(
                            buf,
                            bw,
                            bh,
                            sx1 - inset - arm,
                            y0 + inset,
                            sx1 - inset,
                            y0 + inset + stroke,
                            mc,
                        );
                        blend_solid_rect(
                            buf,
                            bw,
                            bh,
                            sx1 - inset - stroke,
                            y0 + inset,
                            sx1 - inset,
                            y0 + inset + arm,
                            mc,
                        );
                    }
                }

                let display_label = if is_pseudo {
                    format!("{} ◰", raw_label)
                } else {
                    raw_label.clone()
                };
                self.draw_aligned_tab_text_argb(
                    buf,
                    bw,
                    bh,
                    &display_label,
                    sx0,
                    y0,
                    sx1,
                    y1,
                    text_pad,
                    font_size,
                    line_h,
                    fg,
                    false,
                );
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn draw_centered_tab_text_argb(
        &mut self,
        buf: &mut [u8],
        bw: i32,
        bh: i32,
        raw_text: &str,
        x0: i32,
        y0: i32,
        x1: i32,
        y1: i32,
        pad: i32,
        font_size: f32,
        line_h: f32,
        color: TextColor,
    ) {
        self.draw_aligned_tab_text_argb(
            buf, bw, bh, raw_text, x0, y0, x1, y1, pad, font_size, line_h, color, true,
        );
    }

    #[allow(clippy::too_many_arguments)]
    fn draw_aligned_tab_text_argb(
        &mut self,
        buf: &mut [u8],
        bw: i32,
        bh: i32,
        raw_text: &str,
        x0: i32,
        y0: i32,
        x1: i32,
        y1: i32,
        pad: i32,
        font_size: f32,
        line_h: f32,
        color: TextColor,
        centered: bool,
    ) {
        let avail_w = (x1 - x0 - pad * 2).max(0);
        if avail_w < 8 {
            return;
        }
        let mut text = raw_text.trim().to_string();
        let mut tw = self.measure_text_width(&text, font_size, line_h);
        if tw > avail_w as f32 {
            let max_chars = ((avail_w as f32) / (font_size * 0.62)).floor().max(1.0) as usize;
            if text.chars().count() > max_chars {
                let mut clipped: String = text.chars().take(max_chars.saturating_sub(1)).collect();
                clipped.push('~');
                text = clipped;
                tw = self.measure_text_width(&text, font_size, line_h);
            }
        }
        let origin_x = if centered {
            x0 + pad + (((avail_w as f32) - tw).max(0.0) * 0.5).round() as i32
        } else {
            x0 + pad
        };
        let origin_y = y0 + ((((y1 - y0) as f32) - line_h).max(0.0) * 0.5).round() as i32;

        let mut text_buf = Buffer::new(&mut self.font_system, Metrics::new(font_size, line_h));
        text_buf.set_wrap(&mut self.font_system, Wrap::None);
        text_buf.set_size(&mut self.font_system, None, None);
        let shaping = if text.is_ascii() {
            Shaping::Basic
        } else {
            Shaping::Advanced
        };
        text_buf.set_text(
            &mut self.font_system,
            &text,
            &Attrs::new().family(Family::Monospace),
            shaping,
        );
        text_buf.shape_until_scroll(&mut self.font_system, false);

        let clip_x0 = (x0 + pad).max(0);
        let clip_x1 = (x1 - pad).min(bw);
        let clip_y0 = y0.max(0);
        let clip_y1 = y1.min(bh);

        text_buf.draw(
            &mut self.font_system,
            &mut self.swash_cache,
            color,
            |x, y, _w, _h, c| {
                let gx = origin_x + x;
                let gy = origin_y + y;
                if gx < clip_x0 || gy < clip_y0 || gx >= clip_x1 || gy >= clip_y1 {
                    return;
                }
                let a = c.a() as u32;
                if a == 0 {
                    return;
                }
                let idx = ((gy as usize) * (bw as usize) + (gx as usize)) * 4;
                let inv_a = 255 - a;
                let db = buf[idx] as u32;
                let dg = buf[idx + 1] as u32;
                let dr = buf[idx + 2] as u32;
                buf[idx] = ((c.b() as u32 * a + db * inv_a) / 255) as u8;
                buf[idx + 1] = ((c.g() as u32 * a + dg * inv_a) / 255) as u8;
                buf[idx + 2] = ((c.r() as u32 * a + dr * inv_a) / 255) as u8;
                buf[idx + 3] = 0xff;
            },
        );
    }

    /// Render the slim `18px` top bar (~0.5 MB at 4K) into a Wayland `wl_shm`
    /// little-endian `Argb8888` byte buffer (`herbstluftwm` or `notion` look_newviolet).
    pub fn render_argb8888(
        &mut self,
        logical_w: u32,
        scale: f32,
        snap: Option<&LiveHudSnapshot>,
    ) -> Option<(u32, u32, Vec<u8>)> {
        self.bar_hits.clear();
        let scale = scale.max(1.0);
        let pad_top_logical = snap.map(|s| s.bar_pad_top()).unwrap_or(0);
        let pad_bottom_logical = snap.map(|s| s.bar_pad_bottom()).unwrap_or(0);
        let logical_h = TOP_BAR_LOGICAL_HEIGHT + pad_top_logical + pad_bottom_logical;
        let px_w = ((logical_w as f32) * scale).ceil().max(1.0) as u32;
        let px_h = ((logical_h as f32) * scale).ceil().max(16.0) as u32;

        let is_notion = snap.is_some_and(|s| s.is_notion());
        let th = snap.and_then(|s| s.theme.as_ref());
        let bar_bg = theme_skia(
            th.and_then(|t| t.bar_bg.as_deref()),
            if is_notion { (0x1c, 0x1c, 0x22, 0xff) } else { (0x10, 0x10, 0x10, 0xff) },
        );
        let active_tag_bg = theme_skia(
            th.and_then(|t| t.tag_active_bg.as_deref()),
            if is_notion { (0x66, 0x66, 0x99, 0xff) } else { (0x34, 0x5f, 0x0c, 0xff) },
        );
        let active_tag_fg = theme_text(
            th.and_then(|t| t.tag_active_fg.as_deref()),
            (0xff, 0xff, 0xff),
        );
        let urgent_tag_bg = theme_skia(
            th.and_then(|t| t.tag_urgent_bg.as_deref()),
            if is_notion { (0x90, 0x10, 0x10, 0xff) } else { (0xd6, 0x15, 0x6c, 0xff) },
        );
        let visible_tag_bg = theme_skia(
            th.and_then(|t| t.tag_visible_bg.as_deref()),
            if is_notion { (0x48, 0x48, 0x68, 0xff) } else { (0x9c, 0xa6, 0x68, 0xff) },
        );
        let visible_tag_fg = theme_text(
            th.and_then(|t| t.tag_visible_fg.as_deref()),
            if is_notion { (0xe0, 0xe0, 0xf0) } else { (0x14, 0x14, 0x14) },
        );
        let occupied_tag_fg = theme_text(
            th.and_then(|t| t.tag_occupied_fg.as_deref()),
            (0xff, 0xff, 0xff),
        );
        let empty_tag_fg = theme_text(
            th.and_then(|t| t.tag_empty_fg.as_deref()),
            if is_notion { (0x7a, 0x7a, 0x8c) } else { (0xab, 0xab, 0xab) },
        );
        let sep_color = theme_text(
            th.and_then(|t| t.sep_fg.as_deref()),
            if is_notion { (0x66, 0x66, 0x99) } else { (0x34, 0x5f, 0x0c) },
        );
        let title_fg = theme_text(
            th.and_then(|t| t.title_fg.as_deref()),
            if is_notion { (0xe8, 0xe8, 0xf4) } else { (0xef, 0xef, 0xef) },
        );
        let date_mid_fg = theme_text(
            th.and_then(|t| t.date_mid_fg.as_deref()),
            if is_notion { (0x88, 0x88, 0xa0) } else { (0x90, 0x90, 0x90) },
        );

        let mut pixmap = Pixmap::new(px_w, px_h)?;
        pixmap.fill(bar_bg);

        let content_y = ((pad_top_logical as f32) * scale).round();
        let pad_bottom_px = ((pad_bottom_logical as f32) * scale).round();
        let content_h = (px_h as f32 - content_y - pad_bottom_px).max(1.0);
        let font_size = (11.5 * scale).clamp(9.0, 48.0);
        let line_h = (font_size * 1.2).ceil();
        let text_y = (content_y + ((content_h - line_h) * 0.5).round().max(0.0)) as i32;
        let pad_x = (5.0 * scale).round();

        let mut cursor_x = (2.0 * scale).round();

        if let Some(s) = snap {
            // Workspace tags: # (active), + (visible on another monitor/VM), : (occupied), . (empty)
            for w in &s.workspaces {
                let label = format!("{}", w.index + 1);
                let text_w = self.measure_text_width(&label, font_size, line_h);
                let pill_w = text_w + pad_x * 2.0;
                if cursor_x + pill_w > (px_w as f32) * 0.65 {
                    break;
                }
                if w.active {
                    fill_rect(&mut pixmap, cursor_x, content_y, pill_w, content_h, active_tag_bg);
                    self.draw_text(
                        &mut pixmap,
                        &label,
                        (cursor_x + pad_x).round() as i32,
                        text_y,
                        font_size,
                        line_h,
                        active_tag_fg,
                    );
                } else if w.urgent {
                    fill_rect(&mut pixmap, cursor_x, content_y, pill_w, content_h, urgent_tag_bg);
                    self.draw_text(
                        &mut pixmap,
                        &label,
                        (cursor_x + pad_x).round() as i32,
                        text_y,
                        font_size,
                        line_h,
                        TextColor::rgb(0xff, 0xff, 0xff),
                    );
                } else if w.visible {
                    fill_rect(&mut pixmap, cursor_x, content_y, pill_w, content_h, visible_tag_bg);
                    self.draw_text(
                        &mut pixmap,
                        &label,
                        (cursor_x + pad_x).round() as i32,
                        text_y,
                        font_size,
                        line_h,
                        visible_tag_fg,
                    );
                } else {
                    let fg = if w.count > 0 {
                        occupied_tag_fg
                    } else {
                        empty_tag_fg
                    };
                    self.draw_text(
                        &mut pixmap,
                        &label,
                        (cursor_x + pad_x).round() as i32,
                        text_y,
                        font_size,
                        line_h,
                        fg,
                    );
                }
                self.push_hit(
                    HudHitSurface::Bar,
                    HudHitRegion {
                        x0: cursor_x / scale,
                        y0: content_y / scale,
                        x1: (cursor_x + pill_w) / scale,
                        y1: (content_y + content_h) / scale,
                        target: HudHitTarget::Ws { index: w.index },
                        row_key: String::new(),
                    },
                );
                cursor_x += pill_w;
            }

            // Separator after tags
            let sep = "| ";
            let sep_w = self.measure_text_width(sep, font_size, line_h);
            self.draw_text(
                &mut pixmap,
                sep,
                cursor_x.round() as i32,
                text_y,
                font_size,
                line_h,
                sep_color,
            );
            cursor_x += sep_w;

            let show_inline_header_tabs =
                !is_notion && !s.header_type.eq_ignore_ascii_case("hud_bar") && s.header_tabs.is_some();
            // ws_bar: floating buttons after the title and a divider,
            // position-matched and clipped to the leftover title zone.
            let show_ws_bars = is_notion
                && s.header_type.eq_ignore_ascii_case("ws_bar")
                && !s.floating_bars.is_empty();
            let mut ws_region_min = cursor_x;
            if !show_inline_header_tabs {
                let title = s.title().trim();
                if !title.is_empty() {
                    let max_title_w = ((px_w as f32) - cursor_x - (180.0 * scale)).max(0.0);
                    if max_title_w > 24.0 {
                        let clipped = if title.chars().count() > 64 {
                            let mut c: String = title.chars().take(63).collect();
                            c.push('~');
                            c
                        } else {
                            title.to_string()
                        };
                        self.draw_text(
                            &mut pixmap,
                            &clipped,
                            cursor_x.round() as i32,
                            text_y,
                            font_size,
                            line_h,
                            title_fg,
                        );
                        let drawn_w = self.measure_text_width(&clipped, font_size, line_h).min(max_title_w);
                        self.push_hit(
                            HudHitSurface::Bar,
                            HudHitRegion {
                                x0: cursor_x / scale,
                                y0: content_y / scale,
                                x1: (cursor_x + drawn_w) / scale,
                                y1: (content_y + content_h) / scale,
                                target: HudHitTarget::Title,
                                row_key: String::new(),
                            },
                        );
                        ws_region_min = cursor_x + drawn_w;
                    }
                }
            }
            if show_ws_bars {
                if ws_region_min > cursor_x {
                    let div = "| ";
                    let div_w = self.measure_text_width(div, font_size, line_h);
                    self.draw_text(
                        &mut pixmap,
                        div,
                        (ws_region_min + 4.0 * scale).round() as i32,
                        text_y,
                        font_size,
                        line_h,
                        sep_color,
                    );
                    ws_region_min += 4.0 * scale + div_w;
                }
                let region_max = (ws_region_min + 24.0).max((px_w as f32) - (180.0 * scale));
                self.draw_floating_rows(
                    &mut pixmap,
                    s,
                    px_w as f32,
                    content_y,
                    content_h,
                    scale,
                    ws_region_min,
                    Some(region_max),
                    HudHitSurface::Bar,
                );
            }
        }

        // Compute right-aligned clock bounds first so centered header_tabs stay clear
        let (hour, min_part, year_month, dd, ampm_dow) = format_local_clock_parts();
        let mut clock_x = (px_w as f32) - (6.0 * scale);
        if !hour.is_empty() {
            let sep_l = "| ";
            let sep_mid = " | ";
            let sep_r = " |";
            let w_sep_l = self.measure_text_width(sep_l, font_size, line_h);
            let w_hr = self.measure_text_width(&hour, font_size, line_h);
            let w_min = self.measure_text_width(&min_part, font_size, line_h);
            let w_sep_mid = self.measure_text_width(sep_mid, font_size, line_h);
            let w_ym = self.measure_text_width(&year_month, font_size, line_h);
            let w_dd = self.measure_text_width(&dd, font_size, line_h);
            let w_ampm_dow = self.measure_text_width(&ampm_dow, font_size, line_h);
            let w_sep_r = self.measure_text_width(sep_r, font_size, line_h);
            let total_w = w_sep_l + w_hr + w_min + w_sep_mid + w_ym + w_dd + w_sep_mid + w_ampm_dow + w_sep_r;
            clock_x = ((px_w as f32) - total_w - (6.0 * scale)).max(cursor_x + 8.0);
            let mut rx = clock_x;

            // Right-side status badges + panel buttons before the clock.
            let mut right_limit_x = clock_x - 6.0 * scale;
            if let Some(s) = snap {
                let mut badge_right = right_limit_x;
                let badge_pad = (4.0 * scale).round();
                let badge_gap = (3.0 * scale).round();
                let panel_bg = theme_skia(
                    th.and_then(|t| t.panel_btn_bg.as_deref()),
                    if is_notion { (0x28, 0x28, 0x3e, 0xff) } else { (0x24, 0x24, 0x24, 0xff) },
                );
                let panel_fg = theme_text(
                    th.and_then(|t| t.panel_btn_fg.as_deref()),
                    if is_notion { (0x88, 0x88, 0xa0) } else { (0x90, 0x90, 0x90) },
                );

                let mut draw_badge = |text: &str, badge_id: &'static str, highlight: bool| {
                    let tw = self.measure_text_width(text, font_size, line_h);
                    let bw = tw + badge_pad * 2.0;
                    let bx = badge_right - bw;
                    if bx <= cursor_x + 4.0 {
                        return;
                    }
                    if highlight {
                        fill_rect(&mut pixmap, bx, content_y, bw, content_h, active_tag_bg);
                    }
                    self.draw_text(
                        &mut pixmap,
                        text,
                        (bx + badge_pad).round() as i32,
                        text_y,
                        font_size,
                        line_h,
                        if highlight {
                            active_tag_fg
                        } else {
                            date_mid_fg
                        },
                    );
                    self.push_hit(
                        HudHitSurface::Bar,
                        HudHitRegion {
                            x0: bx / scale,
                            y0: content_y / scale,
                            x1: (bx + bw) / scale,
                            y1: (content_y + content_h) / scale,
                            target: HudHitTarget::Badge { badge: badge_id },
                            row_key: String::new(),
                        },
                    );
                    badge_right = bx - badge_gap;
                };

                if s.float_count > 0 {
                    let ind = format!("⧉{}", s.float_count);
                    draw_badge(&ind, "float", false);
                }
                if s.sp_count > 0 {
                    let ind = format!("SP:{}", s.sp_count);
                    draw_badge(&ind, "sp", s.sp_visible || s.sp_focused);
                }
                let has_vm_badge = s.vm_count > 0;
                if has_vm_badge {
                    let ind = format!("VM:{}", s.vm_count);
                    draw_badge(&ind, "vm", s.vm_active);
                }

                let mut draw_panel_btn = |text: &str, panel_id: &'static str, highlight: bool| {
                    let tw = self.measure_text_width(text, font_size, line_h);
                    let bw = tw + badge_pad * 2.0;
                    let bx = badge_right - bw;
                    if bx <= cursor_x + 4.0 {
                        return;
                    }
                    fill_rect(
                        &mut pixmap,
                        bx,
                        content_y + 1.0,
                        bw,
                        (content_h - 2.0).max(1.0),
                        if highlight { active_tag_bg } else { panel_bg },
                    );
                    self.draw_text(
                        &mut pixmap,
                        text,
                        (bx + badge_pad).round() as i32,
                        text_y,
                        font_size,
                        line_h,
                        if highlight {
                            active_tag_fg
                        } else {
                            panel_fg
                        },
                    );
                    self.push_hit(
                        HudHitSurface::Bar,
                        HudHitRegion {
                            x0: bx / scale,
                            y0: content_y / scale,
                            x1: (bx + bw) / scale,
                            y1: (content_y + content_h) / scale,
                            target: HudHitTarget::Panel { panel: panel_id },
                            row_key: String::new(),
                        },
                    );
                    badge_right = bx - badge_gap;
                };

                draw_panel_btn("D/L", "theme", false);
                draw_panel_btn("BG", "bg", false);
                draw_panel_btn("HUD", "hud", s.hud_visible);
                draw_panel_btn("$", "shell", false);
                draw_panel_btn("KB", "kb", false);
                draw_panel_btn("MON", "mon", false);
                if !has_vm_badge {
                    draw_panel_btn("VM", "vm", false);
                }
                draw_panel_btn("WS", "ws", false);
                draw_panel_btn("G", "goto", false);
                draw_panel_btn("R", "rules", false);
                draw_panel_btn(":", "cmd", false);
                draw_panel_btn("?", "help", false);

                right_limit_x = badge_right;
            }

            self.draw_text(&mut pixmap, sep_l, rx.round() as i32, text_y, font_size, line_h, sep_color);
            rx += w_sep_l;
            self.draw_text(&mut pixmap, &hour, rx.round() as i32, text_y, font_size, line_h, title_fg);
            rx += w_hr;
            self.draw_text(&mut pixmap, &min_part, rx.round() as i32, text_y, font_size, line_h, date_mid_fg);
            rx += w_min;
            self.draw_text(&mut pixmap, sep_mid, rx.round() as i32, text_y, font_size, line_h, sep_color);
            rx += w_sep_mid;
            self.draw_text(&mut pixmap, &year_month, rx.round() as i32, text_y, font_size, line_h, date_mid_fg);
            rx += w_ym;
            self.draw_text(&mut pixmap, &dd, rx.round() as i32, text_y, font_size, line_h, title_fg);
            rx += w_dd;
            self.draw_text(&mut pixmap, sep_mid, rx.round() as i32, text_y, font_size, line_h, sep_color);
            rx += w_sep_mid;
            self.draw_text(&mut pixmap, &ampm_dow, rx.round() as i32, text_y, font_size, line_h, date_mid_fg);
            rx += w_ampm_dow;
            self.draw_text(&mut pixmap, sep_r, rx.round() as i32, text_y, font_size, line_h, sep_color);
            clock_x = right_limit_x;
        }

        // Momentary center-aligned beveled tab strip (hlwm top bar only; Notion bottom bar excludes header_tabs)
        if let Some(s) = snap {
            if !is_notion && !s.header_type.eq_ignore_ascii_case("hud_bar") {
                if let Some(ref ht) = s.header_tabs {
                    let drawn_left_x = self.draw_centered_header_tabs(
                        &mut pixmap,
                        ht,
                        false,
                        s.theme.as_ref(),
                        scale,
                        px_w as f32,
                        content_y,
                        content_h,
                        cursor_x + (8.0 * scale),
                        clock_x - (8.0 * scale),
                        text_y,
                        font_size,
                        line_h,
                    );
                    let title = s.title().trim();
                    let title_limit_x = drawn_left_x.unwrap_or(clock_x - (8.0 * scale));
                    let max_title_w = (title_limit_x - cursor_x - (8.0 * scale)).max(0.0);
                    if !title.is_empty() && max_title_w > 32.0 {
                        let clip_r = (cursor_x + max_title_w).round() as i32;
                        self.draw_text_in_bounds(
                            &mut pixmap,
                            title,
                            cursor_x.round() as i32,
                            text_y,
                            Some(clip_r),
                            font_size,
                            line_h,
                            title_fg,
                        );
                        let drawn_w = self.measure_text_width(title, font_size, line_h).min(max_title_w);
                        self.push_hit(
                            HudHitSurface::Bar,
                            HudHitRegion {
                                x0: cursor_x / scale,
                                y0: content_y / scale,
                                x1: (cursor_x + drawn_w) / scale,
                                y1: (content_y + content_h) / scale,
                                target: HudHitTarget::Title,
                                row_key: String::new(),
                            },
                        );
                    }
                }
            }
        }

        let src = pixmap.data();
        let mut dst = Vec::with_capacity(src.len());
        for px in src.chunks_exact(4) {
            dst.push(px[2]);
            dst.push(px[1]);
            dst.push(px[0]);
            dst.push(px[3]);
        }
        Some((px_w, px_h, dst))
    }

    /// Render the momentary top bar in Notion mode. `top_bar_active` shows centered
    /// `headerTabs`; `top_bar_overwrite` superimposes floating rows over
    /// position-matched tiling rows; `top_bar_floating_above` stacks floating
    /// rows in an upper band and tiling rows in a lower band (2 rows tall);
    /// `top_bar_floating_below` shows tiling rows only (floating rows live in
    /// the separate band rendered by `render_header_band_argb8888`).
    pub fn render_header_bar_argb8888(
        &mut self,
        logical_w: u32,
        scale: f32,
        snap: &LiveHudSnapshot,
    ) -> Option<(u32, u32, Vec<u8>)> {
        self.header_hits.clear();
        let scale = scale.max(1.0);
        let logical_h = snap.header_bar_logical_height();
        let px_w = ((logical_w as f32) * scale).ceil().max(1.0) as u32;
        let px_h = ((logical_h as f32) * scale).ceil().max(16.0) as u32;
        let mut pixmap = Pixmap::new(px_w, px_h)?;
        pixmap.fill(theme_skia(
            snap.theme.as_ref().and_then(|t| t.bar_bg.as_deref()),
            (0x1c, 0x1c, 0x22, 0xff),
        ));

        let bar_h = px_h as f32;
        let base_ht = snap.base_header_type();
        let hdr_top_px = (snap.header_pad_top() as f32) * scale;
        let hdr_bottom_px = if base_ht.eq_ignore_ascii_case("top_bar_floating_below") {
            0.0
        } else {
            (snap.header_pad_bottom() as f32) * scale
        };
        let hdr_y = hdr_top_px;
        let hdr_h = (bar_h - hdr_top_px - hdr_bottom_px).max(1.0);
        if base_ht.eq_ignore_ascii_case("top_bar_overwrite") {
            self.draw_overwrite_bar(&mut pixmap, snap, px_w as f32, hdr_y, hdr_h, scale);
        } else if base_ht.eq_ignore_ascii_case("top_bar_floating_above") {
            self.draw_floating_band_bar(&mut pixmap, snap, px_w as f32, hdr_y, hdr_h, scale);
        } else if base_ht.eq_ignore_ascii_case("top_bar_floating_below") {
            let any_ff_active = snap.floating_bars.iter().any(|b| b.active);
            self.draw_tiling_rows(
                &mut pixmap,
                snap,
                px_w as f32,
                hdr_y,
                hdr_h,
                scale,
                any_ff_active,
                HudHitSurface::HeaderBar,
            );
        } else {
            let ht = snap.header_tabs.as_ref()?;
            let font_size = (11.0 * scale).clamp(9.0, 44.0);
            let line_h = (font_size * 1.2).ceil();
            let text_y = (hdr_y + (hdr_h - line_h) * 0.5).round().max(0.0) as i32;
            self.draw_centered_header_tabs(
                &mut pixmap,
                ht,
                true,
                snap.theme.as_ref(),
                scale,
                px_w as f32,
                hdr_y,
                hdr_h,
                8.0 * scale,
                (px_w as f32) - (8.0 * scale),
                text_y,
                font_size,
                line_h,
            );
        }

        let src = pixmap.data();
        let mut dst = Vec::with_capacity(src.len());
        for px in src.chunks_exact(4) {
            dst.push(px[2]);
            dst.push(px[1]);
            dst.push(px[0]);
            dst.push(px[3]);
        }
        Some((px_w, px_h, dst))
    }

    /// Render the separate single-row floating band (`top_bar_floating_below`),
    /// stacked directly beneath the header bar. Floating rows only.
    pub fn render_header_band_argb8888(
        &mut self,
        logical_w: u32,
        scale: f32,
        snap: &LiveHudSnapshot,
    ) -> Option<(u32, u32, Vec<u8>)> {
        self.band_hits.clear();
        if snap.floating_bars.is_empty() {
            return None;
        }
        let scale = scale.max(1.0);
        let logical_h = snap.header_band_logical_height();
        let px_w = ((logical_w as f32) * scale).ceil().max(1.0) as u32;
        let px_h = ((logical_h as f32) * scale).ceil().max(16.0) as u32;
        let mut pixmap = Pixmap::new(px_w, px_h)?;
        pixmap.fill(theme_skia(
            snap.theme.as_ref().and_then(|t| t.bar_bg.as_deref()),
            (0x1c, 0x1c, 0x22, 0xff),
        ));

        let hdr_bottom_px = (snap.header_pad_bottom() as f32) * scale;
        let bar_h = ((px_h as f32) - hdr_bottom_px).max(1.0);
        self.draw_floating_rows(
            &mut pixmap,
            snap,
            px_w as f32,
            0.0,
            bar_h,
            scale,
            0.0,
            None,
            HudHitSurface::HeaderBand,
        );

        let src = pixmap.data();
        let mut dst = Vec::with_capacity(src.len());
        for px in src.chunks_exact(4) {
            dst.push(px[2]);
            dst.push(px[1]);
            dst.push(px[0]);
            dst.push(px[3]);
        }
        Some((px_w, px_h, dst))
    }

    /// `top_bar_overwrite`: tiling segments position-matched along the band with
    /// floating rows superimposed (x-offset cascade on overlap). Focus flips both
    /// emphasis and z-order: the focused group paints front and bright, the other
    /// paints behind and muted.
    fn draw_overwrite_bar(
        &mut self,
        pixmap: &mut Pixmap,
        snap: &LiveHudSnapshot,
        bar_w: f32,
        y: f32,
        bar_h: f32,
        scale: f32,
    ) {
        let any_ff_active = snap.floating_bars.iter().any(|b| b.active);
        if any_ff_active {
            self.draw_tiling_rows(pixmap, snap, bar_w, y, bar_h, scale, true, HudHitSurface::HeaderBar);
            self.draw_floating_rows(pixmap, snap, bar_w, y, bar_h, scale, 0.0, None, HudHitSurface::HeaderBar);
        } else {
            self.draw_floating_rows(pixmap, snap, bar_w, y, bar_h, scale, 0.0, None, HudHitSurface::HeaderBar);
            self.draw_tiling_rows(pixmap, snap, bar_w, y, bar_h, scale, false, HudHitSurface::HeaderBar);
        }
    }

    /// `top_bar_floating_above`: dedicated top-most band. Upper row holds floating
    /// rows, lower row holds tiling segments; same focus-driven emphasis flip.
    fn draw_floating_band_bar(
        &mut self,
        pixmap: &mut Pixmap,
        snap: &LiveHudSnapshot,
        bar_w: f32,
        y: f32,
        bar_h: f32,
        scale: f32,
    ) {
        let any_ff_active = snap.floating_bars.iter().any(|b| b.active);
        let row_h = bar_h * 0.5;
        self.draw_floating_rows(pixmap, snap, bar_w, y, row_h, scale, 0.0, None, HudHitSurface::HeaderBar);
        self.draw_tiling_rows(pixmap, snap, bar_w, y + row_h, row_h, scale, any_ff_active, HudHitSurface::HeaderBar);
    }

    #[allow(clippy::too_many_arguments)]
    fn draw_tiling_rows(
        &mut self,
        pixmap: &mut Pixmap,
        snap: &LiveHudSnapshot,
        bar_w: f32,
        y: f32,
        h: f32,
        scale: f32,
        muted: bool,
        hit_surface: HudHitSurface,
    ) {
        let msplit = snap.is_msplit_header();
        for f in &snap.frames {
            if msplit && !f.is_top_row() {
                continue;
            }
            let row_key = format!("tile:{}", f.id);
            self.draw_positioned_row(
                pixmap,
                snap.theme.as_ref(),
                &f.tabs,
                f.active_tab,
                f.active,
                &f.tagged_tabs,
                &f.urgent_tabs,
                &[],
                (f.x as f32) * bar_w,
                (f.w as f32) * bar_w,
                y,
                h,
                bar_w,
                scale,
                muted,
                hit_surface,
                &row_key,
                "tile",
                Some(f.id.as_str()),
                None,
            );
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn draw_floating_rows(
        &mut self,
        pixmap: &mut Pixmap,
        snap: &LiveHudSnapshot,
        bar_w: f32,
        y: f32,
        h: f32,
        scale: f32,
        region_min: f32,
        region_max: Option<f32>,
        hit_surface: HudHitSurface,
    ) {
        let r_max = region_max.unwrap_or(bar_w);
        // Cascade geometry in payload order (stable under focus changes), then
        // paint inactive rows first so an active row always lands in front.
        let mut placed: Vec<(f32, f32)> = Vec::new();
        let mut draws: Vec<(&LiveHudFloatingBar, f32, f32)> = Vec::new();
        for b in &snap.floating_bars {
            let bx = (b.x as f32) * bar_w;
            let bw = (b.w as f32) * bar_w;
            let overlaps = placed.iter().filter(|&&(l, r)| l < bx + bw && bx < r).count();
            placed.push((bx, bx + bw));
            let cx = (bx + (overlaps as f32) * 10.0 * scale).max(region_min);
            let cw = (bx + bw).min(r_max) - cx;
            if cw <= 24.0 {
                continue;
            }
            draws.push((b, cx, cw));
        }
        for paint_active in [false, true] {
            for (idx, (b, cx, cw)) in draws
                .iter()
                .enumerate()
                .filter(|(_, (b, _, _))| b.active == paint_active)
            {
                let row_key = match (&b.frame_id, b.window_hash) {
                    (Some(fid), _) => format!("float:{}", fid),
                    (None, Some(wh)) => format!("float:w{}", wh),
                    (None, None) => format!("float:#{}", idx),
                };
                self.draw_positioned_row(
                    pixmap,
                    snap.theme.as_ref(),
                    &b.tabs,
                    b.active_tab,
                    b.active,
                    &b.tagged_tabs,
                    &b.urgent_tabs,
                    &b.pseudo_tabs,
                    *cx,
                    *cw,
                    y,
                    h,
                    bar_w,
                    scale,
                    !b.active,
                    hit_surface,
                    &row_key,
                    "float",
                    b.frame_id.as_deref(),
                    b.window_hash,
                );
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn draw_positioned_row(
        &mut self,
        pixmap: &mut Pixmap,
        th: Option<&LiveHudTheme>,
        tabs: &[String],
        active_idx: usize,
        group_active: bool,
        tagged: &[bool],
        urgent: &[bool],
        pseudo: &[bool],
        x: f32,
        width: f32,
        y: f32,
        h: f32,
        bar_w: f32,
        scale: f32,
        muted: bool,
        hit_surface: HudHitSurface,
        row_key: &str,
        layer: &'static str,
        frame_id: Option<&str>,
        window_hash: Option<i64>,
    ) {
        let x0 = x.max(0.0).round();
        let avail_w = (x + width).min(bar_w) - x0;
        if avail_w <= 24.0 || h < 8.0 {
            return;
        }
        let bevel = (1.0 * scale).round().max(1.0);
        let text_pad = (6.0 * scale).round().max(4.0);
        let tab_font_size = (11.0 * scale).clamp(9.0, 44.0);
        let tab_line_h = (tab_font_size * 1.2).ceil();
        let tab_text_y = (y + (h - tab_line_h) * 0.5).round().max(0.0) as i32;

        let empty = tabs.is_empty();
        let names: Vec<String> = if empty {
            vec!["<empty>".to_string()]
        } else {
            tabs.iter()
                .enumerate()
                .map(|(i, t)| {
                    if pseudo.get(i).copied().unwrap_or(false) {
                        format!("{} ◰", t)
                    } else {
                        t.clone()
                    }
                })
                .collect()
        };
        let sel: Option<usize> = if empty {
            None
        } else {
            Some(active_idx.min(tabs.len() - 1))
        };
        let seg_gap = if names.len() > 1 { bevel } else { 0.0 };
        let mut widths: Vec<f32> = Vec::with_capacity(names.len());
        for n in &names {
            widths.push(
                (self.measure_text_width(n, tab_font_size, tab_line_h) + 24.0 * scale)
                    .clamp(96.0 * scale, 220.0 * scale),
            );
        }
        let total_gap = seg_gap * (names.len().saturating_sub(1) as f32);
        let raw_sum: f32 = widths.iter().sum();
        let scale_down = if raw_sum + total_gap > avail_w {
            ((avail_w - total_gap) / raw_sum.max(1.0)).max(0.1)
        } else {
            1.0
        };

        // In-place accordion hover: when tabs are compressed and one tab in this row is
        // hovered, expand it up to its natural width (capped at 50% of row) and distribute
        // remaining width across siblings so left/right neighbors stay directly reachable.
        let hovered_idx = self
            .hovered_tab
            .as_ref()
            .and_then(|(rk, idx)| if rk == row_key && *idx < names.len() { Some(*idx) } else { None });
        let mut final_widths: Vec<f32> = widths.iter().map(|w| (w * scale_down).round()).collect();
        if let Some(hi) = hovered_idx
            && names.len() > 1
            && raw_sum + total_gap > avail_w
        {
            let usable = (avail_w - total_gap).max(1.0);
            let exp_w = widths[hi].min(usable * 0.5).max(final_widths[hi]);
            let other_raw: f32 = widths
                .iter()
                .enumerate()
                .filter(|(idx, _)| *idx != hi)
                .map(|(_, w)| *w)
                .sum();
            let rem_w = (usable - exp_w).max(0.0);
            let other_scale = if other_raw > 0.0 {
                (rem_w / other_raw).max(0.08)
            } else {
                1.0
            };
            for (idx, fw) in final_widths.iter_mut().enumerate() {
                *fw = if idx == hi {
                    exp_w.round()
                } else {
                    (widths[idx] * other_scale).round()
                };
            }
        }

        let mut gx = x0;
        for (i, text) in names.iter().enumerate() {
            let w = final_widths[i];
            if w < 8.0 {
                continue;
            }
            let seg_w = w.min(x0 + avail_w - gx);
            if seg_w < 8.0 {
                break;
            }
            if !empty {
                self.push_hit(
                    hit_surface,
                    HudHitRegion {
                        x0: gx / scale,
                        y0: y / scale,
                        x1: (gx + seg_w) / scale,
                        y1: (y + h) / scale,
                        target: HudHitTarget::Tab {
                            layer,
                            frame_id: frame_id.map(|s| s.to_string()),
                            window_hash,
                            tab_index: i,
                        },
                        row_key: row_key.to_string(),
                    },
                );
            }
            let is_sel = Some(i) == sel;
            let is_tag = tagged.get(i).copied().unwrap_or(false);
            let is_urg = urgent.get(i).copied().unwrap_or(false);
            let (bg, hi, lo, fg) = if is_urg {
                let sel_bg = theme_skia(th.and_then(|t| t.urgent_tab_sel_bg.as_deref()), (0xb0, 0x30, 0x30, 0xff));
                let unsel_bg = theme_skia(th.and_then(|t| t.urgent_tab_unsel_bg.as_deref()), (0x90, 0x10, 0x10, 0xff));
                let border = theme_skia(th.and_then(|t| t.urgent_tab_border.as_deref()), (0xc0, 0x40, 0x40, 0xff));
                (
                    if is_sel { sel_bg } else { unsel_bg },
                    border,
                    border,
                    TextColor::rgb(0xff, 0xff, 0xff),
                )
            } else if muted || empty {
                (
                    theme_skia(th.and_then(|t| t.tab_unf_inact_bg.as_deref()), (0x28, 0x28, 0x32, 0xff)),
                    theme_skia(th.and_then(|t| t.tab_unf_inact_hi.as_deref()), (0x3e, 0x3e, 0x4e, 0xff)),
                    theme_skia(th.and_then(|t| t.tab_unf_inact_lo.as_deref()), (0x18, 0x18, 0x20, 0xff)),
                    theme_text(th.and_then(|t| t.tab_unf_inact_fg.as_deref()), (0x8a, 0x8a, 0x9e)),
                )
            } else if group_active && is_sel {
                (
                    theme_skia(th.and_then(|t| t.active_mid.as_deref()), (0x66, 0x66, 0x99, 0xff)),
                    theme_skia(th.and_then(|t| t.active_hi.as_deref()), (0x99, 0x99, 0xcc, 0xff)),
                    theme_skia(th.and_then(|t| t.active_lo.as_deref()), (0x33, 0x33, 0x66, 0xff)),
                    theme_text(th.and_then(|t| t.active_fg.as_deref()), (0xff, 0xff, 0xff)),
                )
            } else if group_active {
                (
                    theme_skia(th.and_then(|t| t.tab_act_inact_bg.as_deref()), (0x3f, 0x3f, 0x52, 0xff)),
                    theme_skia(th.and_then(|t| t.tab_act_inact_hi.as_deref()), (0x5c, 0x5c, 0x78, 0xff)),
                    theme_skia(th.and_then(|t| t.tab_act_inact_lo.as_deref()), (0x26, 0x26, 0x33, 0xff)),
                    theme_text(th.and_then(|t| t.tab_act_inact_fg.as_deref()), (0xc8, 0xc8, 0xdc)),
                )
            } else if is_sel {
                (
                    theme_skia(th.and_then(|t| t.tab_unf_act_bg.as_deref()), (0x46, 0x46, 0x5c, 0xff)),
                    theme_skia(th.and_then(|t| t.tab_unf_act_hi.as_deref()), (0x66, 0x66, 0x80, 0xff)),
                    theme_skia(th.and_then(|t| t.tab_unf_act_lo.as_deref()), (0x2a, 0x2a, 0x38, 0xff)),
                    theme_text(th.and_then(|t| t.tab_unf_act_fg.as_deref()), (0xe0, 0xe0, 0xf0)),
                )
            } else {
                (
                    theme_skia(th.and_then(|t| t.tab_unf_inact_bg.as_deref()), (0x28, 0x28, 0x32, 0xff)),
                    theme_skia(th.and_then(|t| t.tab_unf_inact_hi.as_deref()), (0x3e, 0x3e, 0x4e, 0xff)),
                    theme_skia(th.and_then(|t| t.tab_unf_inact_lo.as_deref()), (0x18, 0x18, 0x20, 0xff)),
                    theme_text(th.and_then(|t| t.tab_unf_inact_fg.as_deref()), (0x8a, 0x8a, 0x9e)),
                )
            };
            fill_rect(pixmap, gx, y, seg_w, h, bg);
            fill_rect(pixmap, gx, y, seg_w, bevel.min(h), hi);
            fill_rect(pixmap, gx, y, bevel.min(seg_w), h, hi);
            fill_rect(pixmap, gx, (y + h - bevel).max(y), seg_w, bevel.min(h), lo);
            fill_rect(pixmap, (gx + seg_w - bevel).max(gx), y, bevel.min(seg_w), h, lo);

            if is_tag {
                let inset = bevel + (1.5 * scale).round().max(1.0);
                let arm = (6.0 * scale).round().max(4.0);
                let stroke = (2.0 * scale).round().max(1.0);
                if seg_w > inset * 2.0 + arm && h > inset + arm {
                    let mc = Color::from_rgba8(0xff, 0xff, 0xff, 0xff);
                    fill_rect(pixmap, gx + seg_w - inset - arm, y + inset, arm, stroke, mc);
                    fill_rect(pixmap, gx + seg_w - inset - stroke, y + inset, stroke, arm, mc);
                }
            }

            let inner_w = (seg_w - text_pad * 2.0).max(0.0);
            if inner_w > 6.0 {
                let mut label = text.trim().to_string();
                let mut tw = self.measure_text_width(&label, tab_font_size, tab_line_h);
                if tw > inner_w {
                    let max_chars =
                        (inner_w / (tab_font_size * 0.62)).floor().max(1.0) as usize;
                    if label.chars().count() > max_chars {
                        let mut c: String =
                            label.chars().take(max_chars.saturating_sub(1)).collect();
                        c.push('~');
                        label = c;
                        tw = self.measure_text_width(&label, tab_font_size, tab_line_h);
                    }
                }
                let tx = (gx + text_pad + ((inner_w - tw).max(0.0) * 0.5)).round() as i32;
                let clip_r = (gx + seg_w - text_pad).round() as i32;
                self.draw_text_in_bounds(
                    pixmap,
                    &label,
                    tx,
                    tab_text_y,
                    Some(clip_r),
                    tab_font_size,
                    tab_line_h,
                    fg,
                );
            }
            gx += seg_w + seg_gap;
            if gx >= x0 + avail_w {
                break;
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn draw_centered_header_tabs(
        &mut self,
        pixmap: &mut Pixmap,
        ht: &LiveHudHeaderTabs,
        is_notion: bool,
        th: Option<&LiveHudTheme>,
        scale: f32,
        px_w: f32,
        bar_y: f32,
        bar_h: f32,
        min_x: f32,
        max_right_x: f32,
        text_y: i32,
        font_size: f32,
        line_h: f32,
    ) -> Option<f32> {
        let avail_w = max_right_x - min_x;
        if avail_w <= 40.0 {
            return None;
        }
        let bevel = (1.0 * scale).round().max(1.0);
        let text_pad = (6.0 * scale).round().max(4.0);
        let tab_font_size = (11.0 * scale).clamp(9.0, 44.0);
        let tab_line_h = (tab_font_size * 1.2).ceil();
        let tab_text_y = (bar_y + ((bar_h - tab_line_h) * 0.5).round().max(0.0)) as i32;
        let _ = (text_y, font_size, line_h);

        let tabs = &ht.tabs;
        let active_idx = if tabs.is_empty() { 0 } else { ht.active_tab.min(tabs.len() - 1) };
        let seg_gap = if tabs.len() > 1 { bevel } else { 0.0 };

        struct TabSeg {
            text: String,
            width: f32,
            bg: Color,
            hi: Color,
            lo: Color,
            fg: TextColor,
            is_tagged: bool,
            bright_mark: bool,
        }
        let mut items: Vec<TabSeg> = Vec::new();

        if tabs.is_empty() {
            let empty_text = "<empty>";
            let tw = (self.measure_text_width(empty_text, tab_font_size, tab_line_h) + 24.0 * scale)
                .clamp(110.0 * scale, 220.0 * scale);
            let (bg, hi, lo, fg) = if is_notion {
                if ht.active {
                    (
                        Color::from_rgba8(0x48, 0x48, 0x6c, 0xff),
                        Color::from_rgba8(0x99, 0x99, 0xcc, 0xff),
                        Color::from_rgba8(0x33, 0x33, 0x66, 0xff),
                        TextColor::rgb(0xd8, 0xd8, 0xf0),
                    )
                } else {
                    (
                        Color::from_rgba8(0x28, 0x28, 0x32, 0xff),
                        Color::from_rgba8(0x3e, 0x3e, 0x4e, 0xff),
                        Color::from_rgba8(0x18, 0x18, 0x20, 0xff),
                        TextColor::rgb(0x78, 0x78, 0x8c),
                    )
                }
            } else {
                (
                    Color::from_rgba8(0x26, 0x26, 0x26, 0xff),
                    Color::from_rgba8(0x4c, 0x4c, 0x4c, 0xff),
                    Color::from_rgba8(0x10, 0x10, 0x10, 0xff),
                    TextColor::rgb(0xab, 0xab, 0xab),
                )
            };
            items.push(TabSeg {
                text: empty_text.to_string(),
                width: tw,
                bg,
                hi,
                lo,
                fg,
                is_tagged: false,
                bright_mark: false,
            });
        } else {
            for (i, raw_t) in tabs.iter().enumerate() {
                let is_sel = i == active_idx;
                let is_tag = ht.tagged_tabs.get(i).copied().unwrap_or(false);
                let is_urg = ht.urgent_tabs.get(i).copied().unwrap_or(false);
                let is_psu = ht.pseudo_tabs.get(i).copied().unwrap_or(false);
                let txt = if is_psu { format!("{} ◰", raw_t) } else { raw_t.clone() };
                let tw = (self.measure_text_width(&txt, tab_font_size, tab_line_h) + 24.0 * scale)
                    .clamp(96.0 * scale, 220.0 * scale);
                let (bg, hi, lo, fg) = if is_notion {
                    if is_urg {
                        (
                            if is_sel {
                                theme_skia(th.and_then(|t| t.urgent_tab_sel_bg.as_deref()), (0xb0, 0x30, 0x30, 0xff))
                            } else {
                                theme_skia(th.and_then(|t| t.urgent_tab_unsel_bg.as_deref()), (0x90, 0x10, 0x10, 0xff))
                            },
                            theme_skia(th.and_then(|t| t.urgent_tab_border.as_deref()), (0xc0, 0x40, 0x40, 0xff)),
                            theme_skia(th.and_then(|t| t.urgent_tab_border.as_deref()), (0xc0, 0x40, 0x40, 0xff)),
                            TextColor::rgb(0xff, 0xff, 0xff),
                        )
                    } else if ht.active && is_sel {
                        (
                            theme_skia(th.and_then(|t| t.active_mid.as_deref()), (0x66, 0x66, 0x99, 0xff)),
                            theme_skia(th.and_then(|t| t.active_hi.as_deref()), (0x99, 0x99, 0xcc, 0xff)),
                            theme_skia(th.and_then(|t| t.active_lo.as_deref()), (0x33, 0x33, 0x66, 0xff)),
                            theme_text(th.and_then(|t| t.active_fg.as_deref()), (0xff, 0xff, 0xff)),
                        )
                    } else if ht.active {
                        (
                            theme_skia(th.and_then(|t| t.tab_act_inact_bg.as_deref()), (0x3f, 0x3f, 0x52, 0xff)),
                            theme_skia(th.and_then(|t| t.tab_act_inact_hi.as_deref()), (0x5c, 0x5c, 0x78, 0xff)),
                            theme_skia(th.and_then(|t| t.tab_act_inact_lo.as_deref()), (0x26, 0x26, 0x33, 0xff)),
                            theme_text(th.and_then(|t| t.tab_act_inact_fg.as_deref()), (0xc8, 0xc8, 0xdc)),
                        )
                    } else if is_sel {
                        (
                            theme_skia(th.and_then(|t| t.tab_unf_act_bg.as_deref()), (0x46, 0x46, 0x5c, 0xff)),
                            theme_skia(th.and_then(|t| t.tab_unf_act_hi.as_deref()), (0x66, 0x66, 0x80, 0xff)),
                            theme_skia(th.and_then(|t| t.tab_unf_act_lo.as_deref()), (0x2a, 0x2a, 0x38, 0xff)),
                            theme_text(th.and_then(|t| t.tab_unf_act_fg.as_deref()), (0xe0, 0xe0, 0xf0)),
                        )
                    } else {
                        (
                            theme_skia(th.and_then(|t| t.tab_unf_inact_bg.as_deref()), (0x28, 0x28, 0x32, 0xff)),
                            theme_skia(th.and_then(|t| t.tab_unf_inact_hi.as_deref()), (0x3e, 0x3e, 0x4e, 0xff)),
                            theme_skia(th.and_then(|t| t.tab_unf_inact_lo.as_deref()), (0x18, 0x18, 0x20, 0xff)),
                            theme_text(th.and_then(|t| t.tab_unf_inact_fg.as_deref()), (0x8a, 0x8a, 0x9e)),
                        )
                    }
                } else if is_urg {
                    (
                        theme_skia(th.and_then(|t| t.tag_urgent_bg.as_deref()), (0xd6, 0x15, 0x6c, 0xff)),
                        theme_skia(th.and_then(|t| t.dec_urgent_outer.as_deref()), (0xf0, 0x55, 0x96, 0xff)),
                        theme_skia(th.and_then(|t| t.dec_urgent_bg.as_deref()), (0x70, 0x0a, 0x36, 0xff)),
                        TextColor::rgb(0xff, 0xff, 0xff),
                    )
                } else if ht.active && is_sel {
                    (
                        theme_skia(th.and_then(|t| t.tag_active_bg.as_deref()), (0x34, 0x5f, 0x0c, 0xff)),
                        theme_skia(th.and_then(|t| t.dec_active_outer.as_deref()), (0x5d, 0x9e, 0x1c, 0xff)),
                        theme_skia(th.and_then(|t| t.dec_active_inact_bg.as_deref()), (0x1a, 0x32, 0x05, 0xff)),
                        theme_text(th.and_then(|t| t.tag_active_fg.as_deref()), (0xff, 0xff, 0xff)),
                    )
                } else if ht.active {
                    (
                        theme_skia(th.and_then(|t| t.dec_normal_bg.as_deref()), (0x26, 0x26, 0x26, 0xff)),
                        theme_skia(th.and_then(|t| t.dec_normal_outer.as_deref()), (0x42, 0x42, 0x42, 0xff)),
                        theme_skia(th.and_then(|t| t.bar_bg.as_deref()), (0x12, 0x12, 0x12, 0xff)),
                        theme_text(th.and_then(|t| t.title_fg.as_deref()), (0xd8, 0xd8, 0xd8)),
                    )
                } else if is_sel {
                    (
                        theme_skia(th.and_then(|t| t.tag_visible_bg.as_deref()), (0x9c, 0xa6, 0x68, 0xff)),
                        theme_skia(th.and_then(|t| t.dec_active_outer.as_deref()), (0xc0, 0xca, 0x90, 0xff)),
                        theme_skia(th.and_then(|t| t.dec_normal_bg.as_deref()), (0x52, 0x59, 0x30, 0xff)),
                        theme_text(th.and_then(|t| t.tag_visible_fg.as_deref()), (0x14, 0x14, 0x14)),
                    )
                } else {
                    (
                        theme_skia(th.and_then(|t| t.dec_normal_inact_bg.as_deref()), (0x1c, 0x1c, 0x1c, 0xff)),
                        theme_skia(th.and_then(|t| t.dec_normal_outer.as_deref()), (0x32, 0x32, 0x32, 0xff)),
                        theme_skia(th.and_then(|t| t.bar_bg.as_deref()), (0x0d, 0x0d, 0x0d, 0xff)),
                        theme_text(th.and_then(|t| t.tag_empty_fg.as_deref()), (0xab, 0xab, 0xab)),
                    )
                };
                items.push(TabSeg {
                    text: txt,
                    width: tw,
                    bg,
                    hi,
                    lo,
                    fg,
                    is_tagged: is_tag,
                    bright_mark: is_sel || ht.active,
                });
            }
        }

        let total_gap = seg_gap * ((items.len().saturating_sub(1)) as f32);
        let raw_tab_sum: f32 = items.iter().map(|it| it.width).sum();
        let raw_group_w = raw_tab_sum + total_gap;
        let scale_down = if raw_group_w > avail_w {
            ((avail_w - total_gap) / raw_tab_sum.max(1.0)).max(0.1)
        } else {
            1.0
        };
        let drawn_group_w = raw_group_w.min(avail_w);
        let max_x = (max_right_x - drawn_group_w).max(min_x);
        let ideal_x = (px_w - drawn_group_w) * 0.5;
        let start_x = ideal_x.clamp(min_x, max_x).round();
        let mut gx = start_x;

        for (idx, it) in items.iter().enumerate() {
            let w = (it.width * scale_down).round();
            if w < 8.0 {
                continue;
            }
            fill_rect(pixmap, gx, bar_y, w, bar_h, it.bg);
            if !ht.tabs.is_empty() {
                let hit_surface = if is_notion {
                    HudHitSurface::HeaderBar
                } else {
                    HudHitSurface::Bar
                };
                let layer: &'static str = match ht.layer.as_deref() {
                    Some("tile") => "tile",
                    _ => "float",
                };
                self.push_hit(
                    hit_surface,
                    HudHitRegion {
                        x0: gx / scale,
                        y0: bar_y / scale,
                        x1: (gx + w) / scale,
                        y1: (bar_y + bar_h) / scale,
                        target: HudHitTarget::Tab {
                            layer,
                            frame_id: ht.frame_id.clone(),
                            window_hash: ht.window_hash,
                            tab_index: idx,
                        },
                        row_key: format!(
                            "ht:{}",
                            ht.frame_id
                                .as_deref()
                                .map(str::to_string)
                                .unwrap_or_else(|| ht.window_hash.unwrap_or(0).to_string())
                        ),
                    },
                );
            }
            fill_rect(pixmap, gx, bar_y, w, bevel.min(bar_h), it.hi);
            fill_rect(pixmap, gx, bar_y, bevel.min(w), bar_h, it.hi);
            fill_rect(pixmap, gx, bar_y + (bar_h - bevel).max(0.0), w, bevel.min(bar_h), it.lo);
            fill_rect(pixmap, (gx + w - bevel).max(gx), bar_y, bevel.min(w), bar_h, it.lo);

            if it.is_tagged {
                let inset = bevel + (1.5 * scale).round().max(1.0);
                let arm = (6.0 * scale).round().max(4.0);
                let stroke = (2.0 * scale).round().max(1.0);
                if w > inset * 2.0 + arm && bar_h > inset + arm {
                    let mc = if it.bright_mark {
                        Color::from_rgba8(0xff, 0xff, 0xff, 0xff)
                    } else {
                        Color::from_rgba8(0xd8, 0xd8, 0xf0, 0xff)
                    };
                    fill_rect(pixmap, gx + w - inset - arm, bar_y + inset, arm, stroke, mc);
                    fill_rect(pixmap, gx + w - inset - stroke, bar_y + inset, stroke, arm, mc);
                }
            }

            let inner_w = (w - text_pad * 2.0).max(0.0);
            if inner_w > 6.0 {
                let mut label = it.text.trim().to_string();
                let mut tw = self.measure_text_width(&label, tab_font_size, tab_line_h);
                if tw > inner_w {
                    let max_chars = (inner_w / (tab_font_size * 0.62)).floor().max(1.0) as usize;
                    if label.chars().count() > max_chars {
                        let mut c: String = label.chars().take(max_chars.saturating_sub(1)).collect();
                        c.push('~');
                        label = c;
                        tw = self.measure_text_width(&label, tab_font_size, tab_line_h);
                    }
                }
                let tx = (gx + text_pad + ((inner_w - tw).max(0.0) * 0.5)).round() as i32;
                let clip_r = (gx + w - text_pad).round() as i32;
                self.draw_text_in_bounds(
                    pixmap,
                    &label,
                    tx,
                    tab_text_y,
                    Some(clip_r),
                    tab_font_size,
                    tab_line_h,
                    it.fg,
                );
            }
            gx += w + if idx + 1 < items.len() { seg_gap } else { 0.0 };
        }
        Some(start_x)
    }

    /// Renders a translucent beveled drag-ghost pill as premultiplied ARGB8888 (BGRA bytes)
    /// for Wayland `wl_shm::Format::Argb8888`. Returns `(logical_w, logical_h, px_w, px_h, bytes)`.
    pub fn render_drag_ghost_bgra(
        &mut self,
        text: &str,
        is_notion: bool,
        scale: f32,
    ) -> (u32, u32, u32, u32, Vec<u8>) {
        let scale = scale.max(1.0);
        let font_size = (11.0 * scale).clamp(9.0, 32.0);
        let line_h = (font_size * 1.35).ceil();
        let measured = self.measure_text_width(text, font_size, line_h);
        let logical_w = ((measured / scale) + 20.0).round().clamp(72.0, 220.0) as u32;
        let logical_h: u32 = 20;
        let px_w = ((logical_w as f32) * scale).round().max(1.0) as u32;
        let px_h = ((logical_h as f32) * scale).round().max(1.0) as u32;

        let mut pixmap = Pixmap::new(px_w, px_h).unwrap_or_else(|| Pixmap::new(1, 1).unwrap());
        let (bg, hi, lo) = if is_notion {
            (
                Color::from_rgba8(0x3f, 0x3f, 0x6b, 0xff),
                Color::from_rgba8(0x7f, 0x7f, 0xb3, 0xff),
                Color::from_rgba8(0x1e, 0x1e, 0x36, 0xff),
            )
        } else {
            (
                Color::from_rgba8(0x34, 0x5e, 0x0a, 0xff),
                Color::from_rgba8(0x5d, 0x9e, 0x1c, 0xff),
                Color::from_rgba8(0x1a, 0x32, 0x05, 0xff),
            )
        };
        let bevel = (1.0 * scale).round().max(1.0);
        let fw = px_w as f32;
        let fh = px_h as f32;
        fill_rect(&mut pixmap, 0.0, 0.0, fw, fh, bg);
        fill_rect(&mut pixmap, 0.0, 0.0, fw, bevel, hi);
        fill_rect(&mut pixmap, 0.0, 0.0, bevel, fh, hi);
        fill_rect(&mut pixmap, 0.0, (fh - bevel).max(0.0), fw, bevel, lo);
        fill_rect(&mut pixmap, (fw - bevel).max(0.0), 0.0, bevel, fh, lo);

        let pad = (6.0 * scale).round().max(4.0);
        let inner_w = (fw - pad * 2.0).max(0.0);
        if inner_w > 6.0 {
            let mut label = text.trim().to_string();
            let mut tw = self.measure_text_width(&label, font_size, line_h);
            if tw > inner_w {
                let max_chars = (inner_w / (font_size * 0.62)).floor().max(1.0) as usize;
                if label.chars().count() > max_chars {
                    let mut c: String = label.chars().take(max_chars.saturating_sub(1)).collect();
                    c.push('~');
                    label = c;
                    tw = self.measure_text_width(&label, font_size, line_h);
                }
            }
            let tx = (pad + ((inner_w - tw).max(0.0) * 0.5)).round() as i32;
            let ty = ((fh - line_h) * 0.5).round().max(0.0) as i32;
            let clip_r = (fw - pad).round() as i32;
            self.draw_text_in_bounds(
                &mut pixmap,
                &label,
                tx,
                ty,
                Some(clip_r),
                font_size,
                line_h,
                TextColor::rgb(0xff, 0xff, 0xff),
            );
        }

        // Convert RGBA -> premultiplied BGRA at ~80% opacity (alpha = 204)
        const ALPHA: u16 = 204;
        let src = pixmap.data();
        let mut out = Vec::with_capacity(src.len());
        for px in src.chunks_exact(4) {
            let r = ((px[0] as u16) * ALPHA / 255) as u8;
            let g = ((px[1] as u16) * ALPHA / 255) as u8;
            let b = ((px[2] as u16) * ALPHA / 255) as u8;
            out.push(b);
            out.push(g);
            out.push(r);
            out.push(ALPHA as u8);
        }
        (logical_w, logical_h, px_w, px_h, out)
    }

    fn measure_text_width(&mut self, text: &str, font_size: f32, line_h: f32) -> f32 {
        let mut buf = Buffer::new(&mut self.font_system, Metrics::new(font_size, line_h));
        buf.set_wrap(&mut self.font_system, Wrap::None);
        buf.set_size(&mut self.font_system, None, None);
        let shaping = if text.is_ascii() {
            Shaping::Basic
        } else {
            Shaping::Advanced
        };
        buf.set_text(
            &mut self.font_system,
            text,
            &Attrs::new().family(Family::Monospace),
            shaping,
        );
        buf.shape_until_scroll(&mut self.font_system, false);
        let mut w = 0.0f32;
        for run in buf.layout_runs() {
            w = w.max(run.line_w);
        }
        if w < 1.0 && !text.is_empty() {
            w = (text.chars().count() as f32) * (font_size * 0.6);
        }
        w
    }

    #[allow(clippy::too_many_arguments)]
    fn draw_text(
        &mut self,
        pixmap: &mut Pixmap,
        text: &str,
        origin_x: i32,
        origin_y: i32,
        font_size: f32,
        line_h: f32,
        color: TextColor,
    ) {
        self.draw_text_in_bounds(pixmap, text, origin_x, origin_y, None, font_size, line_h, color);
    }

    #[allow(clippy::too_many_arguments)]
    fn draw_text_in_bounds(
        &mut self,
        pixmap: &mut Pixmap,
        text: &str,
        origin_x: i32,
        origin_y: i32,
        max_x: Option<i32>,
        font_size: f32,
        line_h: f32,
        color: TextColor,
    ) {
        let px_w = pixmap.width() as i32;
        let px_h = pixmap.height() as i32;
        let clip_x1 = max_x.map_or(px_w, |m| m.min(px_w));
        let mut buf = Buffer::new(&mut self.font_system, Metrics::new(font_size, line_h));
        buf.set_wrap(&mut self.font_system, Wrap::None);
        buf.set_size(&mut self.font_system, None, None);
        let shaping = if text.is_ascii() {
            Shaping::Basic
        } else {
            Shaping::Advanced
        };
        buf.set_text(
            &mut self.font_system,
            text,
            &Attrs::new().family(Family::Monospace),
            shaping,
        );
        buf.shape_until_scroll(&mut self.font_system, false);

        let data = pixmap.data_mut();
        buf.draw(
            &mut self.font_system,
            &mut self.swash_cache,
            color,
            |x, y, _w, _h, c| {
                let gx = origin_x + x;
                let gy = origin_y + y;
                if gx < 0 || gy < 0 || gx >= clip_x1 || gy >= px_h {
                    return;
                }
                let a = c.a() as u32;
                if a == 0 {
                    return;
                }
                let idx = ((gy as usize) * (px_w as usize) + (gx as usize)) * 4;
                let inv_a = 255 - a;
                let dst_r = data[idx] as u32;
                let dst_g = data[idx + 1] as u32;
                let dst_b = data[idx + 2] as u32;
                let dst_a = data[idx + 3] as u32;
                data[idx] = ((c.r() as u32 * a + dst_r * inv_a) / 255) as u8;
                data[idx + 1] = ((c.g() as u32 * a + dst_g * inv_a) / 255) as u8;
                data[idx + 2] = ((c.b() as u32 * a + dst_b * inv_a) / 255) as u8;
                data[idx + 3] = (a + (dst_a * inv_a) / 255).min(255) as u8;
            },
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_beveled_box_argb(
    buf: &mut [u8],
    bw: i32,
    bh: i32,
    x0: i32,
    y0: i32,
    x1: i32,
    y1: i32,
    fill: Option<(u32, u32, u32, u32)>,
    hi: (u32, u32, u32, u32),
    lo: (u32, u32, u32, u32),
    bevel: i32,
) {
    if x1 <= x0 || y1 <= y0 {
        return;
    }
    if let Some(c) = fill {
        blend_solid_rect(buf, bw, bh, x0, y0, x1, y1, c);
    }
    let t = bevel.max(1);
    // Top & left highlight
    blend_solid_rect(buf, bw, bh, x0, y0, x1, (y0 + t).min(y1), hi);
    blend_solid_rect(buf, bw, bh, x0, y0, (x0 + t).min(x1), y1, hi);
    // Bottom & right shadow
    blend_solid_rect(buf, bw, bh, x0, (y1 - t).max(y0), x1, y1, lo);
    blend_solid_rect(buf, bw, bh, (x1 - t).max(x0), y0, x1, y1, lo);
}

fn fill_rect(pixmap: &mut Pixmap, x: f32, y: f32, w: f32, h: f32, color: Color) {
    if let Some(rect) = SkiaRect::from_xywh(x, y, w, h) {
        let mut paint = Paint::default();
        paint.set_color(color);
        paint.anti_alias = false;
        let path = PathBuilder::from_rect(rect);
        pixmap.fill_path(&path, &paint, FillRule::Winding, Transform::identity(), None);
    }
}

pub fn clock_minute_bucket() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() / 60)
        .unwrap_or(0)
}

fn format_local_clock_parts() -> (String, String, String, String, String) {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    // SAFETY: localtime_r writes into our stack-allocated LibcTm struct.
    unsafe {
        let mut tm = std::mem::zeroed::<LibcTm>();
        if !localtime_r(&secs, &mut tm).is_null() {
            let hour12 = match tm.tm_hour % 12 {
                0 => 12,
                h => h,
            };
            let ampm = if tm.tm_hour >= 12 { "PM" } else { "AM" };
            let days = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
            let dow = days.get(tm.tm_wday as usize).copied().unwrap_or("");
            return (
                format!("{}", hour12),
                format!(":{:02}", tm.tm_min),
                format!("{:04}-{:02}-", tm.tm_year + 1900, tm.tm_mon + 1),
                format!("{:02}", tm.tm_mday),
                format!("{ampm}.{dow}"),
            );
        }
    }
    (String::new(), String::new(), String::new(), String::new(), String::new())
}

#[repr(C)]
struct LibcTm {
    tm_sec: i32,
    tm_min: i32,
    tm_hour: i32,
    tm_mday: i32,
    tm_mon: i32,
    tm_year: i32,
    tm_wday: i32,
    tm_yday: i32,
    tm_isdst: i32,
    tm_gmtoff: i64,
    tm_zone: *const i8,
}

unsafe extern "C" {
    fn localtime_r(timep: *const i64, result: *mut LibcTm) -> *mut LibcTm;
}
