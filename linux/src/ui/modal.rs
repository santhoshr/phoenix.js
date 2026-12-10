//! Modal overlay measurement (`cosmic-text`) and software rendering (`tiny-skia`)
//! backing `Modal` surfaces on `zwlr_layer_shell_v1`.

use crate::host::coords::{Point, Rect, is_offscreen_point};
use crate::ui::input_box::InputBox;
use cosmic_text::{Attrs, Buffer, Color, Family, FontSystem, Metrics, Shaping, SwashCache, Wrap};
use std::collections::BTreeMap;
use std::time::{Duration, Instant};
use tiny_skia::{FillRule, Paint, PathBuilder, Pixmap, Transform};

const PAD_X: f32 = 14.0;
const PAD_Y: f32 = 10.0;
const CORNER_RADIUS: f32 = 8.0;
const MIN_INPUT_WIDTH: f32 = 340.0;

#[derive(Debug, Clone)]
pub struct ModalRecord {
    pub id: u32,
    pub origin: Point,
    pub text: String,
    pub font: String,
    pub weight: f32,
    pub alignment: String,
    pub duration: f64,
    pub appearance: String,
    pub is_input: bool,
    pub placeholder: String,
    pub visible: bool,
    pub focused: bool,
    pub expires_at: Option<Instant>,
    pub input: InputBox,
    pub dirty: bool,
    pub cached_frame: Option<Rect>,
}

impl ModalRecord {
    pub fn new(id: u32) -> Self {
        Self {
            id,
            origin: Point::default(),
            text: String::new(),
            font: "JetBrains Mono".to_string(),
            weight: 11.0,
            alignment: "left".to_string(),
            duration: 0.0,
            appearance: "dark".to_string(),
            is_input: false,
            placeholder: String::new(),
            visible: false,
            focused: false,
            expires_at: None,
            input: InputBox::new(),
            dirty: true,
            cached_frame: None,
        }
    }

    pub fn invalidate(&mut self) {
        self.dirty = true;
        self.cached_frame = None;
    }

    pub fn mark_shown(&mut self) {
        self.visible = true;
        self.dirty = true;
        if self.duration > 0.0 {
            self.expires_at = Some(Instant::now() + Duration::from_secs_f64(self.duration));
        } else {
            self.expires_at = None;
        }
    }

    pub fn is_hidden_by_origin(&self) -> bool {
        is_offscreen_point(self.origin.x, self.origin.y)
    }

    pub fn display_text(&self) -> &str {
        if self.is_input {
            if self.input.text().is_empty() && !self.placeholder.is_empty() {
                &self.placeholder
            } else {
                self.input.text()
            }
        } else {
            &self.text
        }
    }
}

pub struct ModalService {
    next_id: u32,
    modals: BTreeMap<u32, ModalRecord>,
    font_system: FontSystem,
    swash_cache: SwashCache,
}

impl Default for ModalService {
    fn default() -> Self {
        Self::new()
    }
}

impl ModalService {
    pub fn new() -> Self {
        Self {
            next_id: 1,
            modals: BTreeMap::new(),
            font_system: FontSystem::new(),
            swash_cache: SwashCache::new(),
        }
    }

    pub fn create(&mut self) -> u32 {
        let id = self.next_id;
        self.next_id += 1;
        self.modals.insert(id, ModalRecord::new(id));
        id
    }

    pub fn get(&self, id: u32) -> Option<&ModalRecord> {
        self.modals.get(&id)
    }

    pub fn get_mut(&mut self, id: u32) -> Option<&mut ModalRecord> {
        self.modals.get_mut(&id)
    }

    pub fn all_visible(&self) -> Vec<&ModalRecord> {
        self.modals
            .values()
            .filter(|m| m.visible && !m.is_hidden_by_origin())
            .collect()
    }

    pub fn focused_input_modal_id(&self) -> Option<u32> {
        self.modals
            .values()
            .find(|m| m.visible && m.is_input && m.focused && !m.is_hidden_by_origin())
            .map(|m| m.id)
    }

    pub fn close(&mut self, id: u32) {
        self.modals.remove(&id);
    }

    pub fn clear_all(&mut self) {
        self.modals.clear();
    }

    /// Close any timed toast modals whose `duration` has elapsed. Returns IDs closed.
    pub fn expire_due(&mut self, now: Instant) -> Vec<u32> {
        let expired: Vec<u32> = self
            .modals
            .values()
            .filter(|m| m.visible && m.expires_at.map(|t| now >= t).unwrap_or(false))
            .map(|m| m.id)
            .collect();
        for id in &expired {
            self.modals.remove(id);
        }
        expired
    }

    /// Render a modal directly to a Wayland `wl_shm` little-endian `Argb8888` byte buffer
    /// along with its pixel dimensions `(width, height)`.
    pub fn render_argb8888(&mut self, id: u32, scale: f32) -> Option<(u32, u32, Vec<u8>)> {
        let pixmap = self.render_pixmap(id, scale)?;
        let w = pixmap.width();
        let h = pixmap.height();
        let src = pixmap.data();
        let mut dst = Vec::with_capacity(src.len());
        // tiny-skia stores premultiplied [R, G, B, A]; Wayland Argb8888 on little-endian is [B, G, R, A].
        for px in src.chunks_exact(4) {
            dst.push(px[2]);
            dst.push(px[1]);
            dst.push(px[0]);
            dst.push(px[3]);
        }
        Some((w, h, dst))
    }

    /// Fast O(1) check used on the 16ms tick so idle frames do zero text shaping.
    pub fn has_pending_work(&self, now: Instant) -> bool {
        self.modals.values().any(|m| {
            m.dirty
                || (m.visible && m.expires_at.map(|t| now >= t).unwrap_or(false))
        })
    }

    /// Synchronously measure the modal's bounding frame using `cosmic-text`
    /// so `Modal.frame()` works accurately **before** `show()`.
    /// Results are cached until the modal's content/font/weight changes.
    pub fn measure_frame(&mut self, id: u32) -> Rect {
        let (font_size, line_height, display, is_input, origin) = {
            let Some(m) = self.modals.get(&id) else {
                return Rect::default();
            };
            if let Some(mut cached) = m.cached_frame {
                cached.x = m.origin.x;
                cached.y = m.origin.y;
                return cached;
            }
            let fs = m.weight.clamp(8.0, 72.0);
            let lh = (fs * 1.38).ceil();
            (fs, lh, m.display_text().to_string(), m.is_input, m.origin)
        };

        let metrics = Metrics::new(font_size, line_height);
        let mut buffer = Buffer::new(&mut self.font_system, metrics);
        buffer.set_wrap(&mut self.font_system, Wrap::None);
        buffer.set_size(&mut self.font_system, None, None);

        let shaping = if display.is_ascii() {
            Shaping::Basic
        } else {
            Shaping::Advanced
        };
        let attrs = Attrs::new().family(Family::Monospace);
        buffer.set_text(&mut self.font_system, &display, &attrs, shaping);
        buffer.shape_until_scroll(&mut self.font_system, false);

        let mut max_w: f32 = 0.0;
        let mut line_count: usize = 0;
        for run in buffer.layout_runs() {
            max_w = max_w.max(run.line_w);
            line_count += 1;
        }
        let explicit_lines = display.split('\n').count().max(1);
        let lines = line_count.max(explicit_lines);

        // Fallback estimate if font database has no fonts (e.g. minimal headless container)
        if max_w < 1.0 && !display.is_empty() {
            let max_chars = display
                .split('\n')
                .map(|l| l.chars().count())
                .max()
                .unwrap_or(1);
            max_w = (max_chars as f32) * (font_size * 0.62);
        }

        let mut width = (max_w + PAD_X * 2.0).ceil().max(48.0);
        if is_input {
            width = width.max(MIN_INPUT_WIDTH);
        }
        let height = ((lines as f32) * line_height + PAD_Y * 2.0)
            .ceil()
            .max(line_height + PAD_Y * 2.0);

        let rect = Rect::new(origin.x, origin.y, width as f64, height as f64);
        if let Some(m) = self.modals.get_mut(&id) {
            m.cached_frame = Some(rect);
        }
        rect
    }

    /// Render a modal into a `tiny_skia::Pixmap` (premultiplied RGBA, convertible to
    /// Wayland `wl_shm` ARGB8888) at the requested integer/fractional scale.
    pub fn render_pixmap(&mut self, id: u32, scale: f32) -> Option<Pixmap> {
        let frame = self.measure_frame(id);
        let m = self.modals.get(&id)?.clone();

        let scale = scale.max(1.0);
        let px_w = ((frame.width as f32) * scale).ceil().max(1.0) as u32;
        let px_h = ((frame.height as f32) * scale).ceil().max(1.0) as u32;

        let mut pixmap = Pixmap::new(px_w, px_h)?;

        // Background rect (hlwm/notion tab presets use sharp corners + 1px border)
        let is_tab_preset = matches!(
            m.appearance.as_str(),
            "hlwm-tab-active" | "hlwm-tab-normal" | "notion-tab-active" | "notion-tab-normal"
        );
        let bg_color = match m.appearance.as_str() {
            "light" => tiny_skia::Color::from_rgba8(242, 242, 246, 242),
            "transparent" => tiny_skia::Color::from_rgba8(20, 22, 28, 195),
            "hlwm-tab-active" => tiny_skia::Color::from_rgba8(0x2b, 0x4f, 0x0a, 0xdd),
            "hlwm-tab-normal" => tiny_skia::Color::from_rgba8(0x1f, 0x1f, 0x1f, 0xdd),
            "notion-tab-active" => tiny_skia::Color::from_rgba8(0x66, 0x66, 0x99, 0xee),
            "notion-tab-normal" => tiny_skia::Color::from_rgba8(0x28, 0x28, 0x32, 0xee),
            _ => tiny_skia::Color::from_rgba8(24, 26, 33, 242),
        };
        let border_color = match m.appearance.as_str() {
            "hlwm-tab-active" => tiny_skia::Color::from_rgba8(0x6c, 0x82, 0x57, 0xdd),
            "hlwm-tab-normal" => tiny_skia::Color::from_rgba8(0x60, 0x60, 0x60, 0xdd),
            "notion-tab-active" => tiny_skia::Color::from_rgba8(0x99, 0x99, 0xcc, 0xee),
            "notion-tab-normal" => tiny_skia::Color::from_rgba8(0x55, 0x55, 0x66, 0xee),
            _ if m.is_input => tiny_skia::Color::from_rgba8(122, 162, 247, 255),
            _ => tiny_skia::Color::from_rgba8(72, 78, 96, 220),
        };
        let corner_r = if is_tab_preset { 0.0 } else { CORNER_RADIUS * scale };
        let stroke_w = if is_tab_preset { 1.0 * scale } else { 1.5 * scale };

        if let Some(path) = rounded_rect_path(0.0, 0.0, px_w as f32, px_h as f32, corner_r) {
            let mut paint = Paint::default();
            paint.set_color(bg_color);
            paint.anti_alias = !is_tab_preset;
            pixmap.fill_path(&path, &paint, FillRule::Winding, Transform::identity(), None);

            let mut stroke_paint = Paint::default();
            stroke_paint.set_color(border_color);
            stroke_paint.anti_alias = !is_tab_preset;
            let stroke = tiny_skia::Stroke {
                width: stroke_w,
                ..Default::default()
            };
            pixmap.stroke_path(&path, &stroke_paint, &stroke, Transform::identity(), None);
        }

        // Draw text glyphs
        let font_size = m.weight.clamp(8.0, 72.0) * scale;
        let line_height = (font_size * 1.38).ceil();
        let metrics = Metrics::new(font_size, line_height);
        let mut buffer = Buffer::new(&mut self.font_system, metrics);
        buffer.set_wrap(&mut self.font_system, Wrap::None);
        buffer.set_size(&mut self.font_system, Some(px_w as f32), Some(px_h as f32));

        let is_placeholder = m.is_input && m.input.text().is_empty() && !m.placeholder.is_empty();
        let text_color = if is_placeholder {
            Color::rgb(138, 144, 160)
        } else if m.appearance == "light" {
            Color::rgb(26, 28, 34)
        } else if matches!(
            m.appearance.as_str(),
            "hlwm-tab-active" | "notion-tab-active"
        ) {
            Color::rgb(0xff, 0xff, 0xff)
        } else if m.appearance == "hlwm-tab-normal" {
            Color::rgb(0x89, 0x89, 0x89)
        } else if m.appearance == "notion-tab-normal" {
            Color::rgb(0x8a, 0x8a, 0x9e)
        } else {
            Color::rgb(232, 236, 244)
        };

        let display_str = m.display_text();
        let shaping = if display_str.is_ascii() {
            Shaping::Basic
        } else {
            Shaping::Advanced
        };
        let attrs = Attrs::new().family(Family::Monospace);
        buffer.set_text(&mut self.font_system, display_str, &attrs, shaping);
        buffer.shape_until_scroll(&mut self.font_system, false);

        let pad_x = (PAD_X * scale) as i32;
        let pad_y = (PAD_Y * scale) as i32;
        let w_i = px_w as i32;
        let h_i = px_h as i32;

        // Draw selection highlight rectangle behind input text
        if m.is_input
            && !is_placeholder
            && let Some((sel_s, sel_e)) = m.input.selection_range()
        {
            let x_s = self.measure_prefix_x(&m.input.text()[..sel_s], font_size, line_height);
            let x_e = self.measure_prefix_x(&m.input.text()[..sel_e], font_size, line_height);
            let rx = (pad_x as f32) + x_s;
            let rw = (x_e - x_s).max(2.0 * scale);
            if let Some(rect) =
                tiny_skia::Rect::from_xywh(rx, pad_y as f32, rw, line_height)
            {
                let mut sel_paint = Paint::default();
                sel_paint.set_color(tiny_skia::Color::from_rgba8(0x34, 0x5f, 0x0c, 0xd8));
                sel_paint.anti_alias = false;
                let path = PathBuilder::from_rect(rect);
                pixmap.fill_path(&path, &sel_paint, FillRule::Winding, Transform::identity(), None);
            }
        }

        let data = pixmap.data_mut();

        buffer.draw(
            &mut self.font_system,
            &mut self.swash_cache,
            text_color,
            |x, y, _w, _h, color| {
                let gx = x + pad_x;
                let gy = y + pad_y;
                if gx < 0 || gy < 0 || gx >= w_i || gy >= h_i {
                    return;
                }
                let a = color.a() as u32;
                if a == 0 {
                    return;
                }
                let idx = ((gy as usize) * (px_w as usize) + (gx as usize)) * 4;
                let inv_a = 255 - a;
                let r = color.r() as u32;
                let g = color.g() as u32;
                let b = color.b() as u32;
                // Premultiplied alpha-over blend onto pixmap RGBA8
                let dst_r = data[idx] as u32;
                let dst_g = data[idx + 1] as u32;
                let dst_b = data[idx + 2] as u32;
                let dst_a = data[idx + 3] as u32;
                data[idx] = ((r * a + dst_r * inv_a) / 255) as u8;
                data[idx + 1] = ((g * a + dst_g * inv_a) / 255) as u8;
                data[idx + 2] = ((b * a + dst_b * inv_a) / 255) as u8;
                data[idx + 3] = (a + (dst_a * inv_a) / 255).min(255) as u8;
            },
        );

        // Draw crisp vertical caret bar for input modals
        if m.is_input {
            let caret_x = if is_placeholder {
                0.0
            } else {
                self.measure_prefix_x(
                    &m.input.text()[..m.input.caret()],
                    font_size,
                    line_height,
                )
            };
            let cx = ((pad_x as f32) + caret_x).round();
            let cw = (2.0 * scale).max(1.5);
            if let Some(rect) =
                tiny_skia::Rect::from_xywh(cx, pad_y as f32, cw, line_height)
            {
                let mut caret_paint = Paint::default();
                caret_paint.set_color(tiny_skia::Color::from_rgba8(0x9f, 0xbc, 0x00, 0xff));
                caret_paint.anti_alias = false;
                let path = PathBuilder::from_rect(rect);
                pixmap.fill_path(&path, &caret_paint, FillRule::Winding, Transform::identity(), None);
            }
        }

        Some(pixmap)
    }

    fn measure_prefix_x(&mut self, prefix: &str, font_size: f32, line_height: f32) -> f32 {
        if prefix.is_empty() {
            return 0.0;
        }
        let mut buf = Buffer::new(&mut self.font_system, Metrics::new(font_size, line_height));
        buf.set_wrap(&mut self.font_system, Wrap::None);
        buf.set_size(&mut self.font_system, None, None);
        let shaping = if prefix.is_ascii() {
            Shaping::Basic
        } else {
            Shaping::Advanced
        };
        buf.set_text(
            &mut self.font_system,
            prefix,
            &Attrs::new().family(Family::Monospace),
            shaping,
        );
        buf.shape_until_scroll(&mut self.font_system, false);
        let mut w = 0.0f32;
        for run in buf.layout_runs() {
            w = w.max(run.line_w);
        }
        if w < 1.0 {
            w = (prefix.chars().count() as f32) * (font_size * 0.62);
        }
        w
    }
}

fn rounded_rect_path(x: f32, y: f32, w: f32, h: f32, r: f32) -> Option<tiny_skia::Path> {
    if r <= 0.0 {
        return tiny_skia::Rect::from_xywh(x, y, w, h).map(PathBuilder::from_rect);
    }
    let r = r.min(w * 0.5).min(h * 0.5);
    let mut pb = PathBuilder::new();
    pb.move_to(x + r, y);
    pb.line_to(x + w - r, y);
    pb.quad_to(x + w, y, x + w, y + r);
    pb.line_to(x + w, y + h - r);
    pb.quad_to(x + w, y + h, x + w - r, y + h);
    pb.line_to(x + r, y + h);
    pb.quad_to(x, y + h, x, y + h - r);
    pb.line_to(x, y + r);
    pb.quad_to(x, y, x + r, y);
    pb.close();
    pb.finish()
}
