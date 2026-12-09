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
}

#[derive(Debug, Clone, Deserialize, PartialEq)]
pub struct LiveHudSnapshot {
    #[serde(default)]
    pub screen: String,
    #[serde(default)]
    pub active_title: String,
    #[serde(rename = "activeTitle", default)]
    pub active_title_camel: String,
    #[serde(default)]
    pub gap: f64,
    #[serde(default)]
    pub floating: bool,
    #[serde(default)]
    pub paused: bool,
    #[serde(default)]
    pub workspaces: Vec<LiveHudWorkspace>,
    #[serde(default)]
    pub frames: Vec<LiveHudFrame>,
}

impl LiveHudSnapshot {
    pub fn title(&self) -> &str {
        if !self.active_title_camel.is_empty() {
            &self.active_title_camel
        } else {
            &self.active_title
        }
    }

    /// Key capturing ONLY frame layout + gap + active frame (excludes title/clock/tags).
    pub fn frames_render_key(&self) -> String {
        let mut s = format!("g:{:.1}|", self.gap);
        for f in &self.frames {
            s.push_str(&format!(
                "{}:{:.4},{:.4},{:.4},{:.4},{},{};",
                f.id,
                f.x,
                f.y,
                f.w,
                f.h,
                u8::from(f.active),
                f.count
            ));
        }
        s
    }

    /// Key capturing ONLY top-bar content (tags + title + flags).
    pub fn bar_render_key(&self) -> String {
        let mut s = format!(
            "t:{}|f:{}|p:{}|",
            self.title(),
            u8::from(self.floating),
            u8::from(self.paused)
        );
        for w in &self.workspaces {
            s.push_str(&format!(
                "{}:{}:{}:{};",
                w.index,
                u8::from(w.active),
                u8::from(w.visible),
                w.count
            ));
        }
        s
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

    // Fill #5A8E3A directly as little-endian ARGB8888 [B=0x3a, G=0x8e, R=0x5a, A=0xff]
    let bg_px: [u8; 4] = [0x3a, 0x8e, 0x5a, 0xff];
    let mut buf = vec![0u8; total_pixels * 4];
    for chunk in buf.chunks_exact_mut(4) {
        chunk.copy_from_slice(&bg_px);
    }

    if let Some(s) = snap {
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
                // Inner 5px #345F0Caa (frame_bg_active_color) + outer 1px #222222cc (frame_border_active_color)
                blend_hollow_rect(
                    &mut buf,
                    px_w as i32,
                    px_h as i32,
                    x0 + outer_t,
                    y0 + outer_t,
                    x1 - outer_t,
                    y1 - outer_t,
                    inner_t,
                    (0x34, 0x5f, 0x0c, 0xaa),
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
                    (0x22, 0x22, 0x22, 0xcc),
                );
            } else {
                // Inner 5px #565656aa (frame_bg_normal_color) + outer 1px #101010cc (frame_border_normal_color)
                blend_hollow_rect(
                    &mut buf,
                    px_w as i32,
                    px_h as i32,
                    x0 + outer_t,
                    y0 + outer_t,
                    x1 - outer_t,
                    y1 - outer_t,
                    inner_t,
                    (0x56, 0x56, 0x56, 0xaa),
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
                    (0x10, 0x10, 0x10, 0xcc),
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

pub struct TopBarRenderer {
    font_system: FontSystem,
    swash_cache: SwashCache,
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
        }
    }

    /// Render the slim `24px` `#101010` classic `panel.sh` top bar (~0.5 MB at 4K)
    /// into a Wayland `wl_shm` little-endian `Argb8888` byte buffer.
    pub fn render_argb8888(
        &mut self,
        logical_w: u32,
        scale: f32,
        snap: Option<&LiveHudSnapshot>,
    ) -> Option<(u32, u32, Vec<u8>)> {
        let scale = scale.max(1.0);
        let px_w = ((logical_w as f32) * scale).ceil().max(1.0) as u32;
        let px_h = ((TOP_BAR_LOGICAL_HEIGHT as f32) * scale).ceil().max(16.0) as u32;

        let mut pixmap = Pixmap::new(px_w, px_h)?;
        pixmap.fill(Color::from_rgba8(0x10, 0x10, 0x10, 0xff));

        let bar_h = px_h as f32;
        let font_size = (11.5 * scale).clamp(9.0, 48.0);
        let line_h = (font_size * 1.2).ceil();
        let text_y = ((bar_h - line_h) * 0.5).round().max(0.0) as i32;
        let pad_x = (5.0 * scale).round();
        let sep_color = TextColor::rgb(0x34, 0x5f, 0x0c); // panel.sh $selbg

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
                    fill_rect(
                        &mut pixmap,
                        cursor_x,
                        0.0,
                        pill_w,
                        bar_h,
                        Color::from_rgba8(0x34, 0x5f, 0x0c, 0xff),
                    );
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
                    // panel.sh '+' state: visible on another monitor/VM
                    fill_rect(
                        &mut pixmap,
                        cursor_x,
                        0.0,
                        pill_w,
                        bar_h,
                        Color::from_rgba8(0x9c, 0xa6, 0x68, 0xff),
                    );
                    self.draw_text(
                        &mut pixmap,
                        &label,
                        (cursor_x + pad_x).round() as i32,
                        text_y,
                        font_size,
                        line_h,
                        TextColor::rgb(0x14, 0x14, 0x14),
                    );
                } else {
                    let fg = if w.count > 0 {
                        TextColor::rgb(0xff, 0xff, 0xff)
                    } else {
                        TextColor::rgb(0xab, 0xab, 0xab)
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
                cursor_x += pill_w;
            }

            // panel.sh green separator after tags + active window title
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
                        TextColor::rgb(0xef, 0xef, 0xef),
                    );
                }
            }
        }

        // Right-aligned herbstluftwm panel.sh clock:
        // '| ' (#345F0C) + 'HH:MM' (#efefef) + ', YYYY-MM-' (#909090) + 'DD' (#efefef) + ' |' (#345F0C)
        let (hhmm, mid_date, dd) = format_local_clock_parts();
        if !hhmm.is_empty() {
            let sep_l = "| ";
            let sep_r = " |";
            let w_sep_l = self.measure_text_width(sep_l, font_size, line_h);
            let w_hm = self.measure_text_width(&hhmm, font_size, line_h);
            let w_mid = self.measure_text_width(&mid_date, font_size, line_h);
            let w_dd = self.measure_text_width(&dd, font_size, line_h);
            let w_sep_r = self.measure_text_width(sep_r, font_size, line_h);
            let total_w = w_sep_l + w_hm + w_mid + w_dd + w_sep_r;
            let mut rx = ((px_w as f32) - total_w - (6.0 * scale)).max(cursor_x + 8.0);

            self.draw_text(
                &mut pixmap,
                sep_l,
                rx.round() as i32,
                text_y,
                font_size,
                line_h,
                sep_color,
            );
            rx += w_sep_l;
            self.draw_text(
                &mut pixmap,
                &hhmm,
                rx.round() as i32,
                text_y,
                font_size,
                line_h,
                TextColor::rgb(0xef, 0xef, 0xef),
            );
            rx += w_hm;
            self.draw_text(
                &mut pixmap,
                &mid_date,
                rx.round() as i32,
                text_y,
                font_size,
                line_h,
                TextColor::rgb(0x90, 0x90, 0x90),
            );
            rx += w_mid;
            self.draw_text(
                &mut pixmap,
                &dd,
                rx.round() as i32,
                text_y,
                font_size,
                line_h,
                TextColor::rgb(0xef, 0xef, 0xef),
            );
            rx += w_dd;
            self.draw_text(
                &mut pixmap,
                sep_r,
                rx.round() as i32,
                text_y,
                font_size,
                line_h,
                sep_color,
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
        let px_w = pixmap.width() as i32;
        let px_h = pixmap.height() as i32;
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
                if gx < 0 || gy < 0 || gx >= px_w || gy >= px_h {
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

fn format_local_clock_parts() -> (String, String, String) {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    // SAFETY: localtime_r writes into our stack-allocated LibcTm struct.
    unsafe {
        let mut tm = std::mem::zeroed::<LibcTm>();
        if !localtime_r(&secs, &mut tm).is_null() {
            return (
                format!("{:02}:{:02}", tm.tm_hour, tm.tm_min),
                format!(", {:04}-{:02}-", tm.tm_year + 1900, tm.tm_mon + 1),
                format!("{:02}", tm.tm_mday),
            );
        }
    }
    (String::new(), String::new(), String::new())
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
