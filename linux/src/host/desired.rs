//! `DesiredState` shadow buffer bridging imperative Phoenix JS calls to River's
//! two-phase (`manage` -> `render`) state machine.
//!
//! Key invariant: **parking is not minimization**.
//! When JS moves a window to an off-screen sentinel (`x <= -10000` or `y <= -10000`),
//! `DesiredWindowState::parked` is set to `true` and the host renders `river_window_v1.hide()`,
//! while `Window.isVisible()` still returns `true` and `Window.isMinimized()` returns `false`,
//! and `Window.frame()` echoes the parked coordinates JS assigned so the 3px IPC skip check
//! in `src/layout.ts` stays consistent.

use crate::host::coords::{Rect, is_offscreen_point};
use std::collections::{BTreeMap, HashSet};

#[derive(Debug, Clone)]
pub struct DesiredWindowState {
    pub id: u32,
    pub app_id: String,
    pub title: String,
    pub unreliable_pid: u32,
    pub has_parent: bool,
    pub fixed_size_dialog: bool,
    /// Outer rect as seen by JS (includes SSD borders if enabled; echoes parked coords if parked).
    pub frame: Rect,
    /// Last non-parked outer rect, used when unparking via `setTopLeft` / `setSize`.
    pub last_onscreen_frame: Rect,
    /// Last actual content dimensions reported by River (`river_window_v1.dimensions`).
    pub actual_width: i32,
    pub actual_height: i32,
    /// True when JS moved this window to an off-screen parking sentinel (`<= -10000`).
    pub parked: bool,
    /// True when minimized via `Window.minimize()` or client `minimize_requested`.
    pub minimized: bool,
    /// True when fullscreen via `Window.setFullScreen(true)` or client `fullscreen_requested`.
    pub fullscreen: bool,
    /// True if client supports SSD (not `only_supports_csd`).
    pub supports_ssd: bool,
    /// Whether JS has explicitly assigned a frame to this window yet.
    pub frame_assigned: bool,
    /// True if `Window.close()` has been requested.
    pub close_requested: bool,
}

impl DesiredWindowState {
    pub fn new(id: u32, initial_frame: Rect) -> Self {
        Self {
            id,
            app_id: String::new(),
            title: String::new(),
            unreliable_pid: 0,
            has_parent: false,
            fixed_size_dialog: false,
            frame: initial_frame,
            last_onscreen_frame: initial_frame,
            actual_width: initial_frame.width.round() as i32,
            actual_height: initial_frame.height.round() as i32,
            parked: false,
            minimized: false,
            fullscreen: false,
            supports_ssd: true,
            frame_assigned: false,
            close_requested: false,
        }
    }

    /// True if River should hide this window in the scene graph (`river_window_v1.hide()`).
    pub fn should_hide_in_river(&self) -> bool {
        self.parked || self.minimized
    }

    /// Phoenix `Window.isNormal()`: false for fixed-size parented dialogs.
    pub fn is_normal(&self) -> bool {
        !(self.has_parent && self.fixed_size_dialog)
    }

    /// Phoenix `Window.isVisible()`: parked windows still report `true`!
    pub fn is_visible_phoenix(&self) -> bool {
        !self.minimized
    }
}

#[derive(Debug, Clone)]
pub struct OutputState {
    pub id: u32,
    pub name: String,
    pub bounds: Rect,
    pub work_area: Rect,
}

#[derive(Debug, Default)]
pub struct DesiredState {
    pub windows: BTreeMap<u32, DesiredWindowState>,
    pub outputs: Vec<OutputState>,
    pub focused_window: Option<u32>,
    /// Ordered bottom-to-top z-order list updated by `Window.raise()`.
    pub z_order: Vec<u32>,
    /// MRU window focus order (most recent first).
    pub mru: Vec<u32>,
    /// Set whenever a JS mutation requires a River manage/render pass.
    pub dirty: bool,
    /// Active border width in logical pixels (0 if disabled).
    pub border_width: i32,
    /// Windows that need `river_window_v1.close()` sent in the next manage sequence.
    pub pending_closes: HashSet<u32>,
}

impl DesiredState {
    pub fn new() -> Self {
        Self {
            border_width: 2,
            ..Self::default()
        }
    }

    pub fn add_window(&mut self, win: DesiredWindowState) {
        let id = win.id;
        self.windows.insert(id, win);
        if !self.z_order.contains(&id) {
            self.z_order.push(id);
        }
        self.dirty = true;
    }

    pub fn remove_window(&mut self, id: u32) {
        self.windows.remove(&id);
        self.z_order.retain(|&w| w != id);
        self.mru.retain(|&w| w != id);
        self.pending_closes.remove(&id);
        if self.focused_window == Some(id) {
            self.focused_window = self.mru.first().copied();
        }
        self.dirty = true;
    }

    pub fn set_window_frame(&mut self, id: u32, rect: Rect) -> bool {
        let Some(w) = self.windows.get_mut(&id) else {
            return false;
        };
        w.frame = rect;
        w.frame_assigned = true;
        if rect.is_offscreen_sentinel() {
            w.parked = true;
        } else {
            w.parked = false;
            w.last_onscreen_frame = rect;
        }
        self.dirty = true;
        true
    }

    pub fn set_window_top_left(&mut self, id: u32, x: f64, y: f64) -> bool {
        let Some(w) = self.windows.get_mut(&id) else {
            return false;
        };
        if is_offscreen_point(x, y) {
            w.frame.x = x;
            w.frame.y = y;
            w.parked = true;
        } else {
            w.frame.x = x;
            w.frame.y = y;
            if w.frame.width <= 0.0 || w.frame.height <= 0.0 {
                w.frame.width = w.last_onscreen_frame.width;
                w.frame.height = w.last_onscreen_frame.height;
            }
            w.parked = false;
            w.last_onscreen_frame = w.frame;
        }
        w.frame_assigned = true;
        self.dirty = true;
        true
    }

    pub fn set_window_size(&mut self, id: u32, width: f64, height: f64) -> bool {
        let Some(w) = self.windows.get_mut(&id) else {
            return false;
        };
        w.frame.width = width;
        w.frame.height = height;
        if !w.parked {
            w.last_onscreen_frame = w.frame;
        }
        w.frame_assigned = true;
        self.dirty = true;
        true
    }

    pub fn minimize_window(&mut self, id: u32) -> bool {
        let Some(w) = self.windows.get_mut(&id) else {
            return false;
        };
        w.minimized = true;
        self.dirty = true;
        true
    }

    pub fn unminimize_window(&mut self, id: u32) -> bool {
        let Some(w) = self.windows.get_mut(&id) else {
            return false;
        };
        w.minimized = false;
        self.dirty = true;
        true
    }

    pub fn set_window_fullscreen(&mut self, id: u32, fullscreen: bool) -> bool {
        let Some(w) = self.windows.get_mut(&id) else {
            return false;
        };
        w.fullscreen = fullscreen;
        self.dirty = true;
        true
    }

    pub fn focus_window(&mut self, id: u32) -> bool {
        if !self.windows.contains_key(&id) {
            return false;
        }
        self.focused_window = Some(id);
        self.mru.retain(|&w| w != id);
        self.mru.insert(0, id);
        self.dirty = true;
        true
    }

    pub fn raise_window(&mut self, id: u32) -> bool {
        if !self.windows.contains_key(&id) {
            return false;
        }
        self.z_order.retain(|&w| w != id);
        self.z_order.push(id);
        self.dirty = true;
        true
    }

    pub fn close_window(&mut self, id: u32) -> bool {
        let Some(w) = self.windows.get_mut(&id) else {
            return false;
        };
        w.close_requested = true;
        self.pending_closes.insert(id);
        self.dirty = true;
        true
    }

    /// Primary output height (output at `(0,0)` or first output, fallback 1080).
    pub fn primary_height(&self) -> f64 {
        self.outputs
            .iter()
            .find(|o| o.bounds.x == 0.0 && o.bounds.y == 0.0)
            .or_else(|| self.outputs.first())
            .map(|o| o.bounds.height)
            .unwrap_or(1080.0)
    }

    /// Main output: output containing focused window, else primary `(0,0)`, else first.
    pub fn main_output(&self) -> Option<&OutputState> {
        if let Some(fid) = self.focused_window
            && let Some(out) = self.output_for_window(fid)
        {
            return Some(out);
        }
        self.outputs
            .iter()
            .find(|o| o.bounds.x == 0.0 && o.bounds.y == 0.0)
            .or_else(|| self.outputs.first())
    }

    pub fn output_for_window(&self, id: u32) -> Option<&OutputState> {
        let w = self.windows.get(&id)?;
        let rect = if w.parked {
            w.last_onscreen_frame
        } else {
            w.frame
        };
        let center = rect.center();
        self.outputs
            .iter()
            .find(|o| o.bounds.contains_point(center))
            .or_else(|| self.outputs.first())
    }
}
