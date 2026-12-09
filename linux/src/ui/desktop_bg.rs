//! Native pixel-exact `herbstluftwm` desktop background, hollow frame hairlines,
//! and classic `panel.sh` slim `#101010` top bar for `zwlr_layer_shell_v1` (`Layer::Background`).
//!
//! Matches `~/.config/herbstluftwm/autostart` + `panel.sh`:
//! - Root background: `#5A8E3A` (monitor edge padding is pure boxless `#5A8E3A`)
//! - Frame visibility:
//!   - Focused frame: drawn even when empty (unless single frame with `gap == 0` and clients)
//!   - Unfocused frame: drawn **only when it has clients** (`count > 0`); empty unfocused frames stay boxless `#5A8E3A`
//! - Focused frame border: `#222222cc` outer + `#345F0Caa` inner hollow ring (moves cleanly as focus changes)
//! - Unfocused frame border: `#101010cc` thin hairline
//! - Slim top bar (`24px` logical): `#101010` bg, `#345F0C` active tag, `#ffffff` occupied, `#ababab` empty,
//!   `#efefef` active window title, and `#efefef`/`#909090` `HH:MM, YYYY-MM-DD` clock.

use cosmic_text::{Attrs, Buffer, Color as TextColor, Family, FontSystem, Metrics, Shaping, SwashCache, Wrap};
use serde::Deserialize;
use std::time::{SystemTime, UNIX_EPOCH};
use tiny_skia::{Color, FillRule, Paint, PathBuilder, Pixmap, Rect as SkiaRect, Stroke, Transform};

pub const TOP_BAR_LOGICAL_HEIGHT: u32 = 24;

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
    fn title(&self) -> &str {
        if !self.active_title_camel.is_empty() {
            &self.active_title_camel
        } else {
            &self.active_title
        }
    }
}

pub struct DesktopBgRenderer {
    font_system: FontSystem,
    swash_cache: SwashCache,
}

impl Default for DesktopBgRenderer {
    fn default() -> Self {
        Self::new()
    }
}

impl DesktopBgRenderer {
    pub fn new() -> Self {
        Self {
            font_system: FontSystem::new(),
            swash_cache: SwashCache::new(),
        }
    }

    /// Render `#5A8E3A` desktop backdrop + hollow frame borders + slim `#101010` top panel bar
    /// into a Wayland `wl_shm` little-endian `Argb8888` byte buffer.
    pub fn render_argb8888(
        &mut self,
        logical_w: u32,
        logical_h: u32,
        scale: f32,
        snap: Option<&LiveHudSnapshot>,
    ) -> Option<(u32, u32, Vec<u8>)> {
        let scale = scale.max(1.0);
        let px_w = ((logical_w as f32) * scale).ceil().max(1.0) as u32;
        let px_h = ((logical_h as f32) * scale).ceil().max(1.0) as u32;

        let mut pixmap = Pixmap::new(px_w, px_h)?;
        // Classic herbstluftwm root background: #5A8E3A
        pixmap.fill(Color::from_rgba8(0x5a, 0x8e, 0x3a, 0xff));

        // 1. Hollow frame decorations
        if let Some(s) = snap {
            let multiple = s.frames.len() > 1;
            let gap = s.gap.max(0.0) as f32;
            let frame_pad = if gap > 0.0 {
                (gap * 0.45).clamp(2.0, 6.0)
            } else {
                0.0
            };

            // Draw inactive frames (with clients) first, focused frame on top
            let mut ordered: Vec<&LiveHudFrame> = s.frames.iter().collect();
            ordered.sort_by_key(|f| f.active);

            for f in ordered {
                // Only frames with clients AND the focused frame (even when empty) get a border.
                // Empty unfocused frames stay pure boxless #5A8E3A.
                let show = if f.active {
                    multiple || gap > 0.0 || f.count == 0
                } else {
                    f.count > 0
                };
                if !show {
                    continue;
                }

                let mut fx = (f.x as f32) * (logical_w as f32) - frame_pad;
                let mut fy = (f.y as f32) * (logical_h as f32) - frame_pad;
                let mut fw = (f.w as f32) * (logical_w as f32) + frame_pad * 2.0;
                let mut fh = (f.h as f32) * (logical_h as f32) + frame_pad * 2.0;

                if fx < 1.0 {
                    fw -= 1.0 - fx;
                    fx = 1.0;
                }
                if fy < 1.0 {
                    fh -= 1.0 - fy;
                    fy = 1.0;
                }
                fw = fw.min((logical_w as f32) - fx - 1.0).max(2.0);
                fh = fh.min((logical_h as f32) - fy - 1.0).max(2.0);

                let x0 = (fx * scale).round() + 0.5;
                let y0 = (fy * scale).round() + 0.5;
                let x1 = ((fx + fw) * scale).round() - 0.5;
                let y1 = ((fy + fh) * scale).round() - 0.5;

                // Focused frame: crisp outer #222222cc hairline + subtle inner #345F0Caa ring
                if f.active {
                    let inner_off = (2.5 * scale).max(2.0);
                    if x1 - x0 > inner_off * 2.0 + 2.0 && y1 - y0 > inner_off * 2.0 + 2.0 {
                        stroke_rect(
                            &mut pixmap,
                            x0 + inner_off,
                            y0 + inner_off,
                            x1 - inner_off,
                            y1 - inner_off,
                            (3.0 * scale).max(2.0),
                            Color::from_rgba8(0x34, 0x5f, 0x0c, 0xaa),
                        );
                    }
                    stroke_rect(
                        &mut pixmap,
                        x0,
                        y0,
                        x1,
                        y1,
                        (2.5 * scale).max(1.5),
                        Color::from_rgba8(0x22, 0x22, 0x22, 0xcc),
                    );
                } else {
                    stroke_rect(
                        &mut pixmap,
                        x0,
                        y0,
                        x1,
                        y1,
                        (2.0 * scale).max(1.0),
                        Color::from_rgba8(0x10, 0x10, 0x10, 0xcc),
                    );
                }
            }
        }

        // 2. Classic herbstluftwm slim #101010 top panel bar
        self.draw_top_bar(&mut pixmap, px_w, scale, snap);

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

    fn draw_top_bar(
        &mut self,
        pixmap: &mut Pixmap,
        px_w: u32,
        scale: f32,
        snap: Option<&LiveHudSnapshot>,
    ) {
        let bar_h = ((TOP_BAR_LOGICAL_HEIGHT as f32) * scale).round().max(16.0);
        fill_rect(
            pixmap,
            0.0,
            0.0,
            px_w as f32,
            bar_h,
            Color::from_rgba8(0x10, 0x10, 0x10, 0xff),
        );

        let font_size = (12.0 * scale).clamp(10.0, 48.0);
        let line_h = (font_size * 1.25).ceil();
        let text_y = ((bar_h - line_h) * 0.5).round().max(0.0) as i32;
        let pad_x = (6.0 * scale).round();

        let mut cursor_x = (4.0 * scale).round();

        if let Some(s) = snap {
            // Workspace tags: 1 2 3 ...
            for w in &s.workspaces {
                let label = format!("{}", w.index + 1);
                let text_w = self.measure_text_width(&label, font_size, line_h);
                let pill_w = text_w + pad_x * 2.0;
                if cursor_x + pill_w > (px_w as f32) * 0.65 {
                    break;
                }
                if w.active {
                    fill_rect(
                        pixmap,
                        cursor_x,
                        0.0,
                        pill_w,
                        bar_h,
                        Color::from_rgba8(0x34, 0x5f, 0x0c, 0xff),
                    );
                    self.draw_text(
                        pixmap,
                        &label,
                        (cursor_x + pad_x).round() as i32,
                        text_y,
                        font_size,
                        line_h,
                        TextColor::rgb(0xff, 0xff, 0xff),
                    );
                } else {
                    let fg = if w.count > 0 {
                        TextColor::rgb(0xff, 0xff, 0xff)
                    } else {
                        TextColor::rgb(0xab, 0xab, 0xab)
                    };
                    self.draw_text(
                        pixmap,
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

            // Separator + active window title
            let title = s.title().trim();
            if !title.is_empty() {
                let sep = " | ";
                let sep_w = self.measure_text_width(sep, font_size, line_h);
                self.draw_text(
                    pixmap,
                    sep,
                    cursor_x.round() as i32,
                    text_y,
                    font_size,
                    line_h,
                    TextColor::rgb(0x66, 0x66, 0x66),
                );
                cursor_x += sep_w;
                let max_title_w = ((px_w as f32) - cursor_x - (160.0 * scale)).max(0.0);
                if max_title_w > 24.0 {
                    let clipped = if title.chars().count() > 64 {
                        let mut c: String = title.chars().take(63).collect();
                        c.push('~');
                        c
                    } else {
                        title.to_string()
                    };
                    self.draw_text(
                        pixmap,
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
        // '| ' (#555555) + 'HH:MM' (#efefef) + ', YYYY-MM-' (#909090) + 'DD' (#efefef)
        let (hhmm, mid_date, dd) = format_local_clock_parts();
        if !hhmm.is_empty() {
            let sep = "| ";
            let w_sep = self.measure_text_width(sep, font_size, line_h);
            let w_hm = self.measure_text_width(&hhmm, font_size, line_h);
            let w_mid = self.measure_text_width(&mid_date, font_size, line_h);
            let w_dd = self.measure_text_width(&dd, font_size, line_h);
            let total_w = w_sep + w_hm + w_mid + w_dd;
            let mut rx = ((px_w as f32) - total_w - (10.0 * scale)).max(cursor_x + 8.0);

            self.draw_text(
                pixmap,
                sep,
                rx.round() as i32,
                text_y,
                font_size,
                line_h,
                TextColor::rgb(0x55, 0x55, 0x55),
            );
            rx += w_sep;
            self.draw_text(
                pixmap,
                &hhmm,
                rx.round() as i32,
                text_y,
                font_size,
                line_h,
                TextColor::rgb(0xef, 0xef, 0xef),
            );
            rx += w_hm;
            self.draw_text(
                pixmap,
                &mid_date,
                rx.round() as i32,
                text_y,
                font_size,
                line_h,
                TextColor::rgb(0x90, 0x90, 0x90),
            );
            rx += w_mid;
            self.draw_text(
                pixmap,
                &dd,
                rx.round() as i32,
                text_y,
                font_size,
                line_h,
                TextColor::rgb(0xef, 0xef, 0xef),
            );
        }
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

fn stroke_rect(
    pixmap: &mut Pixmap,
    x0: f32,
    y0: f32,
    x1: f32,
    y1: f32,
    width: f32,
    color: Color,
) {
    let mut pb = PathBuilder::new();
    pb.move_to(x0, y0);
    pb.line_to(x1, y0);
    pb.line_to(x1, y1);
    pb.line_to(x0, y1);
    pb.close();
    if let Some(path) = pb.finish() {
        let mut paint = Paint::default();
        paint.set_color(color);
        paint.anti_alias = false;
        let stroke = Stroke {
            width,
            ..Default::default()
        };
        pixmap.stroke_path(&path, &paint, &stroke, Transform::identity(), None);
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
