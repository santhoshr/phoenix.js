//! Wayland & River protocol state machine with compile-time phase safety.
//!
//! `river_window_v1`, `river_node_v1`, `river_seat_v1`, and `river_xkb_binding_v1`
//! handles are private to this module and only operated on inside `on_manage_start`
//! (`ManageCtx`) and `on_render_start` (`RenderCtx`), enforcing River's two-phase
//! protocol rules by construction.

use crate::host::coords::{Rect, cocoa_to_flipped};
use crate::host::desired::{DesiredWindowState, OutputState};
use crate::host::keysyms::{
    MOD_ALT, MOD_CTRL, MOD_SHIFT, MOD_SUPER, evdev_keycode_to_keysym_and_char,
    xkb_mods_to_river_mods,
};
use crate::host::script_host::{HostState, ScriptHost};
use crate::ui::desktop_bg::{
    HudHitSurface, HudHitTarget, LiveHudSnapshot, TOP_BAR_LOGICAL_HEIGHT, TopBarRenderer,
    clock_minute_bucket,
};
use crate::ui::shm::create_shm_file_with_bytes;
use crate::wayland::protocols::{
    river_layer_shell_v1::{
        river_layer_shell_output_v1, river_layer_shell_seat_v1, river_layer_shell_v1,
    },
    river_window_management_v1::{
        river_node_v1, river_output_v1, river_seat_v1, river_window_manager_v1, river_window_v1,
    },
    river_xkb_bindings_v1::{river_xkb_binding_v1, river_xkb_bindings_v1},
};
use std::cell::RefCell;
use std::collections::{BTreeMap, HashSet};
use std::os::fd::AsFd;
use std::process::{Command, Stdio};
use std::rc::Rc;
use std::time::{Duration, Instant};
use wayland_client::protocol::{
    wl_buffer, wl_compositor, wl_keyboard, wl_output, wl_pointer, wl_region, wl_registry, wl_seat,
    wl_shm, wl_shm_pool, wl_surface,
};
use wayland_client::{Connection, Dispatch, Proxy, QueueHandle, WEnum};
use wayland_protocols::wp::fractional_scale::v1::client::{
    wp_fractional_scale_manager_v1, wp_fractional_scale_v1,
};
use wayland_protocols::wp::viewporter::client::{wp_viewport, wp_viewporter};
use wayland_protocols_wlr::layer_shell::v1::client::{zwlr_layer_shell_v1, zwlr_layer_surface_v1};
use xkeysym::Keysym;

/// Rendering-phase operations are legal during either a manage sequence or a render sequence.
trait RenderOps {
    fn set_window_hidden(&self, win: &river_window_v1::RiverWindowV1, hide: bool);
    fn set_node_position(&self, node: &river_node_v1::RiverNodeV1, x: i32, y: i32);
    fn place_node_top(&self, node: &river_node_v1::RiverNodeV1);
    fn set_window_borders(
        &self,
        win: &river_window_v1::RiverWindowV1,
        width: i32,
        rgba: (u32, u32, u32, u32),
    );
    fn set_window_clip(&self, win: &river_window_v1::RiverWindowV1, w: i32, h: i32);
}

struct ManageCtx;
struct RenderCtx;

impl ManageCtx {
    fn propose_dimensions(&self, win: &river_window_v1::RiverWindowV1, w: i32, h: i32) {
        win.propose_dimensions(w.max(1), h.max(1));
    }
    fn use_ssd(&self, win: &river_window_v1::RiverWindowV1) {
        win.use_ssd();
    }
    fn set_tiled(&self, win: &river_window_v1::RiverWindowV1, tiled: bool) {
        if tiled {
            let all = river_window_v1::Edges::Top
                | river_window_v1::Edges::Bottom
                | river_window_v1::Edges::Left
                | river_window_v1::Edges::Right;
            win.set_tiled(all);
        } else {
            win.set_tiled(river_window_v1::Edges::None);
        }
    }
    fn set_fullscreen(
        &self,
        win: &river_window_v1::RiverWindowV1,
        output: Option<&river_output_v1::RiverOutputV1>,
    ) {
        if let Some(out) = output {
            win.fullscreen(out);
        } else {
            win.exit_fullscreen();
        }
    }
    fn close_window(&self, win: &river_window_v1::RiverWindowV1) {
        win.close();
    }
    fn focus_window(&self, seat: &river_seat_v1::RiverSeatV1, win: &river_window_v1::RiverWindowV1) {
        seat.focus_window(win);
    }
    fn enable_binding(&self, b: &river_xkb_binding_v1::RiverXkbBindingV1) {
        b.enable();
    }
    fn disable_binding(&self, b: &river_xkb_binding_v1::RiverXkbBindingV1) {
        b.disable();
    }
    fn op_start_pointer(&self, seat: &river_seat_v1::RiverSeatV1) {
        seat.op_start_pointer();
    }
    fn op_end(&self, seat: &river_seat_v1::RiverSeatV1) {
        seat.op_end();
    }
}

impl RenderOps for ManageCtx {
    fn set_window_hidden(&self, win: &river_window_v1::RiverWindowV1, hide: bool) {
        if hide {
            win.hide();
        } else {
            win.show();
        }
    }
    fn set_node_position(&self, node: &river_node_v1::RiverNodeV1, x: i32, y: i32) {
        node.set_position(x, y);
    }
    fn place_node_top(&self, node: &river_node_v1::RiverNodeV1) {
        node.place_top();
    }
    fn set_window_borders(
        &self,
        win: &river_window_v1::RiverWindowV1,
        width: i32,
        (r, g, b, a): (u32, u32, u32, u32),
    ) {
        if width <= 0 {
            win.set_borders(river_window_v1::Edges::None, 0, 0, 0, 0, 0);
        } else {
            let all = river_window_v1::Edges::Top
                | river_window_v1::Edges::Bottom
                | river_window_v1::Edges::Left
                | river_window_v1::Edges::Right;
            win.set_borders(all, width, r, g, b, a);
        }
    }
    fn set_window_clip(&self, win: &river_window_v1::RiverWindowV1, w: i32, h: i32) {
        // Prefer set_content_clip_box (v3+) so borders are never clipped!
        if win.version() >= 3 {
            win.set_content_clip_box(0, 0, w.max(0), h.max(0));
        } else if win.version() >= 2 {
            win.set_clip_box(0, 0, w.max(0), h.max(0));
        }
    }
}

impl RenderOps for RenderCtx {
    fn set_window_hidden(&self, win: &river_window_v1::RiverWindowV1, hide: bool) {
        if hide {
            win.hide();
        } else {
            win.show();
        }
    }
    fn set_node_position(&self, node: &river_node_v1::RiverNodeV1, x: i32, y: i32) {
        node.set_position(x, y);
    }
    fn place_node_top(&self, node: &river_node_v1::RiverNodeV1) {
        node.place_top();
    }
    fn set_window_borders(
        &self,
        win: &river_window_v1::RiverWindowV1,
        width: i32,
        (r, g, b, a): (u32, u32, u32, u32),
    ) {
        if width <= 0 {
            win.set_borders(river_window_v1::Edges::None, 0, 0, 0, 0, 0);
        } else {
            let all = river_window_v1::Edges::Top
                | river_window_v1::Edges::Bottom
                | river_window_v1::Edges::Left
                | river_window_v1::Edges::Right;
            win.set_borders(all, width, r, g, b, a);
        }
    }
    fn set_window_clip(&self, win: &river_window_v1::RiverWindowV1, w: i32, h: i32) {
        // Prefer set_content_clip_box (v3+) so borders are never clipped!
        if win.version() >= 3 {
            win.set_content_clip_box(0, 0, w.max(0), h.max(0));
        } else if win.version() >= 2 {
            win.set_clip_box(0, 0, w.max(0), h.max(0));
        }
    }
}

struct RiverWindowHandle {
    win: river_window_v1::RiverWindowV1,
    node: river_node_v1::RiverNodeV1,
    announced_to_js: bool,
    ssd_requested: bool,
    last_proposed: Option<(i32, i32)>,
    last_fullscreen: bool,
    last_hidden: Option<bool>,
}

struct RiverOutputHandle {
    id: u32,
    river_output: river_output_v1::RiverOutputV1,
    layer_output: Option<river_layer_shell_output_v1::RiverLayerShellOutputV1>,
    wl_output_name: Option<u32>,
    connector_name: String,
    bounds: Rect,
    work_area: Rect,
}

struct RiverSeatHandle {
    seat: river_seat_v1::RiverSeatV1,
    layer_seat: Option<river_layer_shell_seat_v1::RiverLayerShellSeatV1>,
    layer_exclusive_focus: bool,
}

const BG_SURFACE_ID_BASE: u32 = 0x8000_0000;
const BAR_SURFACE_ID_BASE: u32 = 0x4000_0000;
const HEADER_BAR_SURFACE_ID_BASE: u32 = 0x2000_0000;
const HEADER_BAND_SURFACE_ID_BASE: u32 = 0x1000_0000;
const DRAG_GHOST_SURFACE_ID: u32 = 0x0800_0000;

struct DragGhostSurface {
    surface: wl_surface::WlSurface,
    layer_surface: zwlr_layer_surface_v1::ZwlrLayerSurfaceV1,
    viewport: Option<wp_viewport::WpViewport>,
    scale: f32,
    configured: bool,
    needs_render: bool,
    last_text: String,
    last_is_notion: bool,
    last_margin: (i32, i32),
    last_size: (u32, u32),
    last_move_at: Instant,
    active_buffer: Option<wl_buffer::WlBuffer>,
}

struct DesktopBgSurface {
    surface: wl_surface::WlSurface,
    layer_surface: zwlr_layer_surface_v1::ZwlrLayerSurfaceV1,
    viewport: Option<wp_viewport::WpViewport>,
    fractional_scale: Option<wp_fractional_scale_v1::WpFractionalScaleV1>,
    scale: f32,
    configured: bool,
    width: u32,
    height: u32,
    last_render_key: String,
    active_buffer: Option<wl_buffer::WlBuffer>,
    anchored_bottom: bool,
}

struct LayerModalSurface {
    surface: wl_surface::WlSurface,
    layer_surface: zwlr_layer_surface_v1::ZwlrLayerSurfaceV1,
    viewport: Option<wp_viewport::WpViewport>,
    fractional_scale: Option<wp_fractional_scale_v1::WpFractionalScaleV1>,
    scale: f32,
    configured: bool,
    last_margin: (i32, i32),
    last_size: (u32, u32),
    last_is_input: bool,
    active_buffer: Option<wl_buffer::WlBuffer>,
}

#[derive(Debug, Clone)]
struct PendingHudDrag {
    surface: HudHitSurface,
    output_id: u32,
    screen: String,
    start_x: f32,
    start_y: f32,
    source: HudHitTarget,
    fallback_click_json: Option<String>,
    label: String,
    is_notion: bool,
    dragging: bool,
}

#[derive(Debug, Clone)]
struct HeldKey {
    keycode: u32,
    next_repeat: Instant,
}

#[derive(Debug, Clone)]
enum PointerOpKind {
    Move { start_rect: Rect },
    Resize { start_rect: Rect, edges: u32 },
}

#[derive(Debug, Clone)]
struct ActivePointerOp {
    win_id: u32,
    kind: PointerOpKind,
    started: bool,
    ending: bool,
}

pub enum QueuedJsEvent {
    WindowOpened(u32),
    WindowClosed(u32),
    WindowFocused(u32),
    AppLaunched(String),
    AppActivated(String),
    AppTerminated(String),
    ScreensChanged,
    KeyPressed(u32),
    HudClick(String),
}

pub struct RiverAppState {
    pub host_state: Rc<RefCell<HostState>>,
    pub script_host: Option<ScriptHost>,
    pub compositor: Option<wl_compositor::WlCompositor>,
    pub shm: Option<wl_shm::WlShm>,
    pub layer_shell: Option<zwlr_layer_shell_v1::ZwlrLayerShellV1>,
    pub viewporter: Option<wp_viewporter::WpViewporter>,
    pub fractional_scale_mgr: Option<wp_fractional_scale_manager_v1::WpFractionalScaleManagerV1>,
    pub wm: Option<river_window_manager_v1::RiverWindowManagerV1>,
    pub xkb_bindings: Option<river_xkb_bindings_v1::RiverXkbBindingsV1>,
    pub river_layer_shell: Option<river_layer_shell_v1::RiverLayerShellV1>,

    windows: BTreeMap<u32, RiverWindowHandle>,
    outputs: BTreeMap<u32, RiverOutputHandle>,
    wl_output_names: BTreeMap<u32, String>,
    wl_output_scales: BTreeMap<u32, i32>,
    wl_outputs: BTreeMap<u32, wl_output::WlOutput>,
    seats: Vec<RiverSeatHandle>,
    xkb_objects: BTreeMap<u32, river_xkb_binding_v1::RiverXkbBindingV1>,

    // Layer-shell modal surfaces, native Layer::Background frames, & slim Layer::Top panel bar
    modal_surfaces: BTreeMap<u32, LayerModalSurface>,
    bg_surfaces: BTreeMap<u32, DesktopBgSurface>,
    bar_surfaces: BTreeMap<u32, DesktopBgSurface>,
    header_bar_surfaces: BTreeMap<u32, DesktopBgSurface>,
    header_band_surfaces: BTreeMap<u32, DesktopBgSurface>,
    drag_ghost_surface: Option<DragGhostSurface>,
    bar_renderer: TopBarRenderer,
    wl_seat: Option<wl_seat::WlSeat>,
    wl_keyboard: Option<wl_keyboard::WlKeyboard>,
    wl_pointer: Option<wl_pointer::WlPointer>,
    pointer_hud_surface: Option<(HudHitSurface, u32)>,
    pointer_x: f32,
    pointer_y: f32,
    pending_hud_drag: Option<PendingHudDrag>,
    focused_modal_id: Option<u32>,
    keyboard_mods: u32,
    repeat_rate: i32,
    repeat_delay: i32,
    held_key: Option<HeldKey>,

    // Interactive floating pointer move/resize state
    pointer_op: Option<ActivePointerOp>,

    next_win_id: u32,
    next_output_id: u32,
    queued_events: Vec<QueuedJsEvent>,
    seen_app_ids: HashSet<String>,
    last_focused_app: Option<String>,
    last_committed_focus: Option<u32>,

    pub in_manage: bool,
    pub session_locked: bool,
    pub unavailable: bool,
    pub finished: bool,
    pub restore_only: bool,
    pub restore_only_done: bool,
    pub shutting_down: bool,
    pub shutdown_render_done: bool,
    pub desired_scale: Option<f32>,
    last_scale_apply: BTreeMap<String, Instant>,
}

impl RiverAppState {
    pub fn new(host_state: Rc<RefCell<HostState>>) -> Self {
        Self {
            host_state,
            script_host: None,
            compositor: None,
            shm: None,
            layer_shell: None,
            viewporter: None,
            fractional_scale_mgr: None,
            wm: None,
            xkb_bindings: None,
            river_layer_shell: None,
            windows: BTreeMap::new(),
            outputs: BTreeMap::new(),
            wl_output_names: BTreeMap::new(),
            wl_output_scales: BTreeMap::new(),
            wl_outputs: BTreeMap::new(),
            seats: Vec::new(),
            xkb_objects: BTreeMap::new(),
            modal_surfaces: BTreeMap::new(),
            bg_surfaces: BTreeMap::new(),
            bar_surfaces: BTreeMap::new(),
            header_bar_surfaces: BTreeMap::new(),
            header_band_surfaces: BTreeMap::new(),
            drag_ghost_surface: None,
            bar_renderer: TopBarRenderer::new(),
            wl_seat: None,
            wl_keyboard: None,
            wl_pointer: None,
            pointer_hud_surface: None,
            pointer_x: 0.0,
            pointer_y: 0.0,
            pending_hud_drag: None,
            focused_modal_id: None,
            keyboard_mods: 0,
            repeat_rate: 30,
            repeat_delay: 300,
            held_key: None,
            pointer_op: None,
            next_win_id: 1,
            next_output_id: 1,
            queued_events: Vec::new(),
            seen_app_ids: HashSet::new(),
            last_focused_app: None,
            last_committed_focus: None,
            in_manage: false,
            session_locked: false,
            unavailable: false,
            finished: false,
            restore_only: false,
            restore_only_done: false,
            shutting_down: false,
            shutdown_render_done: false,
            desired_scale: None,
            last_scale_apply: BTreeMap::new(),
        }
    }

    fn maybe_apply_desired_scale(&mut self, output_name: &str, current_int_scale: i32) {
        let Some(target) = self.desired_scale else {
            return;
        };
        // `wl_output::Event::Scale` only reports integer ceil(scale) (e.g. 2 for 1.25/1.5/2.0).
        // Skip if wl_output already matches ceil(target) so fractional scales don't re-trigger.
        let expected_int = target.ceil().max(1.0) as i32;
        if current_int_scale == expected_int {
            return;
        }
        let now = Instant::now();
        if let Some(&last) = self.last_scale_apply.get(output_name)
            && now.duration_since(last).as_millis() < 1500
        {
            return;
        }
        self.last_scale_apply.insert(output_name.to_string(), now);
        let scale_str = format!("{target}");
        let _ = Command::new("wlr-randr")
            .args(["--output", output_name, "--scale", &scale_str])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
        // Best-effort XWayland DPI sync (96 * scale -> 120 for 1.25x, 144 for 1.5x, 192 for 2x)
        let dpi = (96.0 * target).round() as i32;
        if let Ok(mut child) = Command::new("xrdb")
            .arg("-merge")
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            && let Some(mut stdin) = child.stdin.take()
        {
            use std::io::Write;
            let _ = writeln!(stdin, "Xft.dpi: {dpi}");
        }
    }

    pub fn request_manage_dirty_if_needed(&self) {
        if self.in_manage {
            return;
        }
        let dirty = self.restore_only
            || self.shutting_down
            || self.host_state.borrow().desired.dirty
            || !self.queued_events.is_empty();
        if dirty && let Some(wm) = &self.wm {
            wm.manage_dirty();
        }
    }

    pub fn prepare_graceful_termination(&mut self) {
        if self.shutting_down {
            return;
        }
        self.shutting_down = true;
        if let Some(host) = &self.script_host {
            let _ = host.dispatch_unit_event("willTerminate");
        }
        {
            let mut st = self.host_state.borrow_mut();
            st.modals.clear_all();
            st.live_hud_json.clear();
            st.desired.border_width = 0;
            let fallback = st
                .desired
                .main_output()
                .map(|o| o.work_area)
                .unwrap_or(Rect::new(0.0, 0.0, 1280.0, 720.0));
            for w in st.desired.windows.values_mut() {
                w.parked = false;
                w.minimized = false;
                w.fullscreen = false;
                if w.frame.is_offscreen_sentinel() || w.frame.width < 60.0 || w.frame.height <= 44.0 {
                    if !w.last_onscreen_frame.is_offscreen_sentinel()
                        && w.last_onscreen_frame.width >= 60.0
                        && w.last_onscreen_frame.height > 44.0
                    {
                        w.frame = w.last_onscreen_frame;
                    } else {
                        let tw = (fallback.width * 0.7).round().max(200.0);
                        let th = (fallback.height * 0.72).round().max(150.0);
                        w.frame = Rect::new(
                            (fallback.x + ((fallback.width - tw) * 0.5).max(0.0)).round(),
                            (fallback.y + ((fallback.height - th) * 0.5).max(0.0)).round(),
                            tw,
                            th,
                        );
                    }
                }
                w.frame_assigned = true;
            }
            st.desired.dirty = true;
        }
        for h in self.windows.values_mut() {
            h.last_proposed = None;
            h.last_hidden = None;
        }
    }

    fn apply_restore_only_from_ledger(&mut self) {
        let raw_json = self
            .host_state
            .borrow()
            .storage
            .get_json("hlwm_window_restore_ledger_v1");
        let entries: Vec<serde_json::Value> = raw_json
            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
            .and_then(|v| v.get("entries").and_then(|e| e.as_array()).cloned())
            .unwrap_or_default();

        let mut st = self.host_state.borrow_mut();
        st.desired.border_width = 0;
        let work_areas: Vec<Rect> = if st.desired.outputs.is_empty() {
            vec![Rect::new(0.0, 0.0, 1280.0, 720.0)]
        } else {
            st.desired.outputs.iter().map(|o| o.work_area).collect()
        };
        let primary = work_areas[0];
        let mut claimed = HashSet::<usize>::new();

        let clamp_to_outputs = |r: Rect| -> Rect {
            for wa in &work_areas {
                let ix1 = r.x.max(wa.x);
                let iy1 = r.y.max(wa.y);
                let ix2 = (r.x + r.width).min(wa.x + wa.width);
                let iy2 = (r.y + r.height).min(wa.y + wa.height);
                let top_ok = r.y >= wa.y - 12.0 && r.y <= wa.y + wa.height - 28.0;
                if ix2 - ix1 >= 60.0 && iy2 - iy1 >= 32.0 && top_ok {
                    return Rect::new(r.x.round(), r.y.round(), r.width.round(), r.height.round());
                }
            }
            let w = r.width.clamp(160.0_f64.min(primary.width), primary.width.max(160.0));
            let h = r.height.clamp(120.0_f64.min(primary.height), primary.height.max(120.0));
            let x = r.x.clamp(primary.x, (primary.x + primary.width - w).max(primary.x));
            let y = r.y.clamp(primary.y, (primary.y + primary.height - h).max(primary.y));
            Rect::new(x.round(), y.round(), w.round(), h.round())
        };

        let parse_entry_rect = |val: &serde_json::Value| -> Option<Rect> {
            let r = val.get("rect")?;
            let x = r.get("x")?.as_f64()?;
            let y = r.get("y")?.as_f64()?;
            let w = r.get("width")?.as_f64()?;
            let h = r.get("height")?.as_f64()?;
            if w >= 60.0 && h > 44.0 && x > -10000.0 && y > -10000.0 {
                Some(Rect::new(x, y, w, h))
            } else {
                None
            }
        };

        let app_matches = |val: &serde_json::Value, app_id: &str| -> bool {
            if app_id.is_empty() {
                return true;
            }
            let a_low = app_id.to_ascii_lowercase();
            let app_name = val
                .get("appName")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            let bundle_id = val
                .get("bundleId")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            (!app_name.is_empty() && (a_low == app_name || a_low.ends_with(&format!(".{app_name}"))))
                || (!bundle_id.is_empty() && a_low == bundle_id)
        };

        let win_ids: Vec<u32> = st.desired.windows.keys().copied().collect();
        for (idx_ord, wid) in win_ids.into_iter().enumerate() {
            let Some(w) = st.desired.windows.get_mut(&wid) else {
                continue;
            };
            let mut matched_rect: Option<Rect> = None;

            // 1. Match by id + app
            for (ei, ev) in entries.iter().enumerate() {
                if claimed.contains(&ei) {
                    continue;
                }
                let eh = ev.get("hash").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
                if eh == wid && app_matches(ev, &w.app_id) && let Some(r) = parse_entry_rect(ev) {
                    claimed.insert(ei);
                    matched_rect = Some(r);
                    break;
                }
            }

            // 2. Match by app + title
            if matched_rect.is_none() && !w.app_id.is_empty() {
                for (ei, ev) in entries.iter().enumerate() {
                    if claimed.contains(&ei) || !app_matches(ev, &w.app_id) {
                        continue;
                    }
                    let rt = ev.get("rawTitle").and_then(|v| v.as_str()).unwrap_or("");
                    let st_t = ev.get("title").and_then(|v| v.as_str()).unwrap_or("");
                    if (!w.title.is_empty() && (w.title == rt || w.title == st_t))
                        && let Some(r) = parse_entry_rect(ev)
                    {
                        claimed.insert(ei);
                        matched_rect = Some(r);
                        break;
                    }
                }
            }

            // 3. Match single unclaimed entry for app
            if matched_rect.is_none() && !w.app_id.is_empty() {
                let candidates: Vec<(usize, Rect)> = entries
                    .iter()
                    .enumerate()
                    .filter(|(ei, ev)| !claimed.contains(ei) && app_matches(ev, &w.app_id))
                    .filter_map(|(ei, ev)| parse_entry_rect(ev).map(|r| (ei, r)))
                    .collect();
                if candidates.len() == 1 {
                    claimed.insert(candidates[0].0);
                    matched_rect = Some(candidates[0].1);
                }
            }

            let target = match matched_rect {
                Some(r) => clamp_to_outputs(r),
                None => {
                    let fw = if w.actual_width >= 160 {
                        (w.actual_width as f64).min(primary.width)
                    } else {
                        (primary.width * 0.7).round().max(200.0)
                    };
                    let fh = if w.actual_height > 48 {
                        (w.actual_height as f64).min(primary.height)
                    } else {
                        (primary.height * 0.72).round().max(150.0)
                    };
                    let offset = ((idx_ord % 6) as f64) * 24.0;
                    let fx = (primary.x + ((primary.width - fw) * 0.5).max(0.0) + offset)
                        .min((primary.x + primary.width - fw).max(primary.x))
                        .round();
                    let fy = (primary.y + ((primary.height - fh) * 0.5).max(0.0) + offset)
                        .min((primary.y + primary.height - fh).max(primary.y))
                        .round();
                    Rect::new(fx, fy, fw.round(), fh.round())
                }
            };

            w.frame = target;
            w.last_onscreen_frame = target;
            w.frame_assigned = true;
            w.parked = false;
            w.minimized = false;
            w.fullscreen = false;
        }
        st.desired.dirty = false;
        for h in self.windows.values_mut() {
            h.last_proposed = None;
            h.last_hidden = None;
        }
    }

    fn sync_outputs_to_desired(&mut self) {
        let mut list: Vec<OutputState> = self
            .outputs
            .values()
            .map(|o| OutputState {
                id: o.id,
                name: o.connector_name.clone(),
                bounds: o.bounds,
                work_area: o.work_area,
            })
            .collect();
        // Sort primary (0,0) first.
        list.sort_by_key(|o| {
            let is_primary = o.bounds.x == 0.0 && o.bounds.y == 0.0;
            (!is_primary, o.id)
        });
        self.host_state.borrow_mut().desired.outputs = list;
    }

    fn drain_events_to_js(&mut self) {
        let events = std::mem::take(&mut self.queued_events);
        let Some(host) = &self.script_host else {
            return;
        };
        for ev in events {
            let res = match ev {
                QueuedJsEvent::WindowOpened(id) => host.dispatch_window_event("windowDidOpen", id),
                QueuedJsEvent::WindowClosed(id) => host.dispatch_window_event("windowDidClose", id),
                QueuedJsEvent::WindowFocused(id) => {
                    host.dispatch_window_event("windowDidFocus", id)
                }
                QueuedJsEvent::AppLaunched(app) => host.dispatch_app_event("appDidLaunch", &app),
                QueuedJsEvent::AppActivated(app) => host.dispatch_app_event("appDidActivate", &app),
                QueuedJsEvent::AppTerminated(app) => {
                    host.dispatch_app_event("appDidTerminate", &app)
                }
                QueuedJsEvent::ScreensChanged => {
                    // Force fresh propose_dimensions / render positioning after any output/scale/VT change
                    for h in self.windows.values_mut() {
                        h.last_proposed = None;
                        h.last_hidden = None;
                    }
                    {
                        let mut hs = self.host_state.borrow_mut();
                        let ids: Vec<u32> = hs.modals.all_visible().iter().map(|m| m.id).collect();
                        for id in ids {
                            if let Some(m) = hs.modals.get_mut(id) {
                                m.dirty = true;
                            }
                        }
                    }
                    host.dispatch_unit_event("screensDidChange")
                }
                QueuedJsEvent::KeyPressed(bid) => {
                    if self.session_locked {
                        Ok(())
                    } else {
                        host.dispatch_key(bid, false)
                    }
                }
                QueuedJsEvent::HudClick(json) => {
                    if self.session_locked {
                        Ok(())
                    } else {
                        host.dispatch_app_event("hudClick", &json)
                    }
                }
            };
            if let Err(err) = res {
                eprintln!("[phoenix-river] JS event error: {err}");
            }
        }
    }

    fn on_manage_start(&mut self, qh: &QueueHandle<Self>) {
        self.in_manage = true;
        self.sync_outputs_to_desired();

        if self.restore_only {
            self.apply_restore_only_from_ledger();
        } else {
            // Announce newly opened windows once initial properties arrived in this manage batch.
            let new_win_ids: Vec<u32> = self
                .windows
                .iter()
                .filter(|(_, h)| !h.announced_to_js)
                .map(|(&id, _)| id)
                .collect();
            for id in new_win_ids {
                if let Some(h) = self.windows.get_mut(&id) {
                    h.announced_to_js = true;
                }
                let app_id = self
                    .host_state
                    .borrow()
                    .desired
                    .windows
                    .get(&id)
                    .map(|w| w.app_id.clone())
                    .unwrap_or_default();
                if !app_id.is_empty() && self.seen_app_ids.insert(app_id.clone()) {
                    self.queued_events.push(QueuedJsEvent::AppLaunched(app_id));
                }
                self.queued_events.push(QueuedJsEvent::WindowOpened(id));
            }

            // Run JS turn.
            self.drain_events_to_js();
        }

        // Commit window-management state under ManageCtx.
        let ctx = ManageCtx;
        let primary_bounds = self
            .host_state
            .borrow()
            .desired
            .main_output()
            .map(|o| o.work_area)
            .unwrap_or(Rect::new(0.0, 0.0, 1280.0, 720.0));

        // 1. Keybindings sync
        let removed_keys = self.host_state.borrow_mut().keys.take_removed();
        for kid in removed_keys {
            if let Some(obj) = self.xkb_objects.remove(&kid) {
                ctx.disable_binding(&obj);
                obj.destroy();
            }
        }
        if let (Some(xkb), Some(seat_handle)) = (&self.xkb_bindings, self.seats.first()) {
            let mut st = self.host_state.borrow_mut();
            for (kid, spec) in st.keys.bindings_mut() {
                if !spec.needs_sync {
                    continue;
                }
                let obj = self.xkb_objects.entry(*kid).or_insert_with(|| {
                    let mods = river_seat_v1::Modifiers::from_bits_truncate(spec.modifiers);
                    xkb.get_xkb_binding(&seat_handle.seat, spec.keysym, mods, qh, *kid)
                });
                if spec.enabled {
                    ctx.enable_binding(obj);
                } else {
                    ctx.disable_binding(obj);
                }
                spec.needs_sync = false;
            }
        }

        // 2. Window dimensions, SSD, fullscreen, close
        let (border_w, pending_closes, focused_win, win_snapshots) = {
            let mut st = self.host_state.borrow_mut();
            let bw = st.desired.border_width;
            let closes: Vec<u32> = st.desired.pending_closes.drain().collect();
            let foc = st.desired.focused_window;
            let snaps: Vec<DesiredWindowState> = st.desired.windows.values().cloned().collect();
            st.desired.dirty = false;
            (bw, closes, foc, snaps)
        };

        for cid in pending_closes {
            if let Some(h) = self.windows.get(&cid) {
                ctx.close_window(&h.win);
            }
        }

        let untile_for_restore = self.restore_only || self.shutting_down;
        for snap in &win_snapshots {
            let Some(h) = self.windows.get_mut(&snap.id) else {
                continue;
            };
            if untile_for_restore {
                ctx.set_tiled(&h.win, false);
                if h.last_fullscreen || snap.fullscreen {
                    ctx.set_fullscreen(&h.win, None);
                    h.last_fullscreen = false;
                }
            } else {
                if !h.ssd_requested {
                    if snap.supports_ssd {
                        ctx.use_ssd(&h.win);
                    }
                    ctx.set_tiled(&h.win, true);
                    h.ssd_requested = true;
                }
                if snap.fullscreen != h.last_fullscreen {
                    let out = self.outputs.values().next().map(|o| &o.river_output);
                    ctx.set_fullscreen(&h.win, if snap.fullscreen { out } else { None });
                    h.last_fullscreen = snap.fullscreen;
                }
            }
            let target_rect = if snap.frame_assigned {
                if snap.parked {
                    snap.last_onscreen_frame
                } else {
                    snap.frame
                }
            } else {
                primary_bounds
            };
            let bw_total = if snap.fullscreen { 0 } else { border_w * 2 };
            let prop_w = ((target_rect.width.round() as i32) - bw_total).max(1);
            let prop_h = ((target_rect.height.round() as i32) - bw_total).max(1);
            if h.last_proposed != Some((prop_w, prop_h)) {
                ctx.propose_dimensions(&h.win, prop_w, prop_h);
                h.last_proposed = Some((prop_w, prop_h));
            }
        }

        // 3. Seat focus & interactive pointer ops (do not fight exclusive layer-shell focus)
        if let Some(seat_h) = self.seats.first() {
            if !seat_h.layer_exclusive_focus
                && let Some(fid) = focused_win
                && self.last_committed_focus != Some(fid)
                && let Some(wh) = self.windows.get(&fid)
            {
                ctx.focus_window(&seat_h.seat, &wh.win);
                self.last_committed_focus = Some(fid);
            }
            if let Some(op) = self.pointer_op.as_mut() {
                if !op.started && !op.ending {
                    ctx.op_start_pointer(&seat_h.seat);
                    op.started = true;
                } else if op.ending {
                    ctx.op_end(&seat_h.seat);
                    self.pointer_op = None;
                }
            }
        }

        if let Some(wm) = &self.wm {
            wm.manage_finish();
        }
        self.in_manage = false;
        self.sync_modals(qh);
    }

    /// Synchronize live `zwlr_layer_shell_v1` + `wl_shm` modal surfaces AND native
    /// `Layer::Background` herbstluftwm desktop frame surfaces.
    pub fn sync_modals(&mut self, qh: &QueueHandle<Self>) {
        self.sync_desktop_backgrounds(qh);
        let now = Instant::now();
        // Fast O(1) idle check: avoid any text shaping or allocations on quiet 16ms ticks.
        {
            let hs = self.host_state.borrow();
            let visible_count = hs.modals.all_visible().len();
            if !hs.modals.has_pending_work(now) && visible_count == self.modal_surfaces.len() {
                return;
            }
        }

        // 1. Expire timed toasts
        self.host_state.borrow_mut().modals.expire_due(now);

        // 2. Collect visible, non-offscreen modal snapshots (only measuring if dirty/unmapped)
        let (primary_h, visible_ids, modal_meta) = {
            let mut hs = self.host_state.borrow_mut();
            let ph = hs.desired.primary_height();
            let ids: Vec<u32> = hs.modals.all_visible().iter().map(|m| m.id).collect();
            let mut meta = Vec::with_capacity(ids.len());
            for id in &ids {
                let needs_measure = !self.modal_surfaces.contains_key(id)
                    || hs.modals.get(*id).map(|m| m.dirty).unwrap_or(false);
                if !needs_measure {
                    continue;
                }
                let frame = hs.modals.measure_frame(*id);
                if let Some(m) = hs.modals.get(*id) {
                    meta.push((*id, frame, m.is_input, m.dirty));
                }
            }
            (ph, ids.into_iter().collect::<HashSet<u32>>(), meta)
        };

        // 3. Destroy layer surfaces for closed or offscreen-hidden modals
        let stale: Vec<u32> = self
            .modal_surfaces
            .keys()
            .copied()
            .filter(|id| !visible_ids.contains(id))
            .collect();
        for id in stale {
            if let Some(ms) = self.modal_surfaces.remove(&id) {
                if let Some(buf) = ms.active_buffer {
                    buf.destroy();
                }
                if let Some(fs) = ms.fractional_scale {
                    fs.destroy();
                }
                if let Some(vp) = ms.viewport {
                    vp.destroy();
                }
                ms.layer_surface.destroy();
                ms.surface.destroy();
            }
            if self.focused_modal_id == Some(id) {
                self.focused_modal_id = None;
            }
        }

        let (Some(compositor), Some(layer_shell)) =
            (self.compositor.clone(), self.layer_shell.clone())
        else {
            return;
        };

        // 4. Create or update live layer surfaces
        for (id, cocoa_frame, is_input, is_dirty) in modal_meta {
            let flipped = cocoa_to_flipped(cocoa_frame, primary_h);
            let w = (flipped.width.ceil() as u32).max(1);
            let h = (flipped.height.ceil() as u32).max(1);

            // Pick target output containing the modal origin (or primary output)
            let target_out = self
                .outputs
                .values()
                .find(|o| o.bounds.contains_point(flipped.center()))
                .or_else(|| self.outputs.values().next());
            let (out_x, out_y, wl_out, out_scale) = match target_out {
                Some(o) => (
                    o.bounds.x,
                    o.bounds.y,
                    o.wl_output_name.and_then(|n| self.wl_outputs.get(&n)),
                    o.wl_output_name
                        .and_then(|n| self.wl_output_scales.get(&n).copied())
                        .unwrap_or(1)
                        .max(1) as f32,
                ),
                None => (0.0, 0.0, None, 1.0),
            };
            let margin_left = (flipped.x - out_x).round() as i32;
            let margin_top = (flipped.y - out_y).round() as i32;

            if !self.modal_surfaces.contains_key(&id) {
                let surface = compositor.create_surface(qh, id);
                let viewport = self.viewporter.as_ref().map(|vp| vp.get_viewport(&surface, qh, ()));
                let fractional_scale = self
                    .fractional_scale_mgr
                    .as_ref()
                    .map(|fsm| fsm.get_fractional_scale(&surface, qh, id));
                let layer_surface = layer_shell.get_layer_surface(
                    &surface,
                    wl_out,
                    zwlr_layer_shell_v1::Layer::Overlay,
                    "phoenix-river".to_string(),
                    qh,
                    id,
                );
                layer_surface.set_anchor(
                    zwlr_layer_surface_v1::Anchor::Top | zwlr_layer_surface_v1::Anchor::Left,
                );
                layer_surface.set_exclusive_zone(-1);
                layer_surface.set_size(w, h);
                layer_surface.set_margin(margin_top, 0, 0, margin_left);
                layer_surface.set_keyboard_interactivity(if is_input {
                    zwlr_layer_surface_v1::KeyboardInteractivity::Exclusive
                } else {
                    zwlr_layer_surface_v1::KeyboardInteractivity::None
                });
                surface.commit();

                self.modal_surfaces.insert(
                    id,
                    LayerModalSurface {
                        surface,
                        layer_surface,
                        viewport,
                        fractional_scale,
                        scale: out_scale,
                        configured: false,
                        last_margin: (margin_left, margin_top),
                        last_size: (w, h),
                        last_is_input: is_input,
                        active_buffer: None,
                    },
                );
                continue;
            }

            let mut needs_redraw = is_dirty;
            if let Some(ms) = self.modal_surfaces.get_mut(&id) {
                if ms.last_margin != (margin_left, margin_top) {
                    ms.layer_surface.set_margin(margin_top, 0, 0, margin_left);
                    ms.last_margin = (margin_left, margin_top);
                    needs_redraw = true;
                }
                if ms.last_size != (w, h) {
                    ms.layer_surface.set_size(w, h);
                    ms.last_size = (w, h);
                    needs_redraw = true;
                }
                if ms.last_is_input != is_input {
                    ms.layer_surface.set_keyboard_interactivity(if is_input {
                        zwlr_layer_surface_v1::KeyboardInteractivity::Exclusive
                    } else {
                        zwlr_layer_surface_v1::KeyboardInteractivity::None
                    });
                    ms.last_is_input = is_input;
                    needs_redraw = true;
                }
                if ms.configured && needs_redraw {
                    self.render_modal_surface(id, qh);
                }
            }
        }
    }

    fn render_modal_surface(&mut self, id: u32, qh: &QueueHandle<Self>) {
        let Some(shm) = &self.shm else {
            return;
        };
        let (scale, logical_w, logical_h, has_viewport) = match self.modal_surfaces.get(&id) {
            Some(ms) => (
                ms.scale.max(1.0),
                ms.last_size.0.max(1) as i32,
                ms.last_size.1.max(1) as i32,
                ms.viewport.is_some(),
            ),
            None => return,
        };
        let render_scale = if has_viewport {
            scale
        } else {
            scale.round().max(1.0)
        };
        let rendered = {
            let mut hs = self.host_state.borrow_mut();
            let res = hs.modals.render_argb8888(id, render_scale);
            if let Some(m) = hs.modals.get_mut(id) {
                m.dirty = false;
            }
            res
        };
        let Some((w, h, bytes)) = rendered else {
            return;
        };
        let Ok(file) = create_shm_file_with_bytes(&bytes) else {
            return;
        };
        let stride = (w * 4) as i32;
        let pool = shm.create_pool(file.as_fd(), bytes.len() as i32, qh, ());
        let buffer = pool.create_buffer(
            0,
            w as i32,
            h as i32,
            stride,
            wl_shm::Format::Argb8888,
            qh,
            (),
        );
        pool.destroy();

        if let Some(ms) = self.modal_surfaces.get_mut(&id) {
            if let Some(old) = ms.active_buffer.replace(buffer) {
                old.destroy();
            }
            if let Some(vp) = &ms.viewport {
                ms.surface.set_buffer_scale(1);
                vp.set_destination(logical_w, logical_h);
            } else {
                ms.surface.set_buffer_scale(render_scale as i32);
            }
            if let Some(buf) = &ms.active_buffer {
                ms.surface.attach(Some(buf), 0, 0);
                ms.surface.damage_buffer(0, 0, w as i32, h as i32);
                ms.surface.commit();
            }
        }
    }

    fn hide_drag_ghost(&mut self) {
        if let Some(gs) = self.drag_ghost_surface.take() {
            if let Some(buf) = gs.active_buffer {
                buf.destroy();
            }
            if let Some(vp) = gs.viewport {
                vp.destroy();
            }
            gs.layer_surface.destroy();
            gs.surface.destroy();
        }
    }

    fn update_drag_ghost(
        &mut self,
        output_id: u32,
        text: &str,
        is_notion: bool,
        margin_left: i32,
        margin_top: i32,
        qh: &QueueHandle<Self>,
    ) {
        let (Some(compositor), Some(layer_shell)) =
            (self.compositor.clone(), self.layer_shell.clone())
        else {
            return;
        };
        let scale = self
            .bg_surfaces
            .get(&output_id)
            .map(|s| s.scale.max(1.0))
            .unwrap_or(1.0);
        if self.drag_ghost_surface.is_none() {
            let wl_out = self.wl_outputs.get(&output_id);
            let surface = compositor.create_surface(qh, DRAG_GHOST_SURFACE_ID);
            let empty_region = compositor.create_region(qh, ());
            surface.set_input_region(Some(&empty_region));
            empty_region.destroy();
            let viewport = self.viewporter.as_ref().map(|vp| vp.get_viewport(&surface, qh, ()));
            let layer_surface = layer_shell.get_layer_surface(
                &surface,
                wl_out,
                zwlr_layer_shell_v1::Layer::Overlay,
                "phoenix-river-drag".to_string(),
                qh,
                DRAG_GHOST_SURFACE_ID,
            );
            layer_surface.set_anchor(
                zwlr_layer_surface_v1::Anchor::Top | zwlr_layer_surface_v1::Anchor::Left,
            );
            layer_surface.set_exclusive_zone(-1);
            layer_surface.set_keyboard_interactivity(
                zwlr_layer_surface_v1::KeyboardInteractivity::None,
            );
            layer_surface.set_size(120, 20);
            layer_surface.set_margin(margin_top.max(0), 0, 0, margin_left.max(0));
            surface.commit();
            self.drag_ghost_surface = Some(DragGhostSurface {
                surface,
                layer_surface,
                viewport,
                scale,
                configured: false,
                needs_render: true,
                last_text: text.to_string(),
                last_is_notion: is_notion,
                last_margin: (margin_left.max(0), margin_top.max(0)),
                last_size: (120, 20),
                last_move_at: Instant::now(),
                active_buffer: None,
            });
            return;
        }

        let now = Instant::now();
        let mut should_render = false;
        if let Some(gs) = self.drag_ghost_surface.as_mut() {
            if gs.last_text != text || gs.last_is_notion != is_notion {
                gs.last_text = text.to_string();
                gs.last_is_notion = is_notion;
                gs.needs_render = true;
            }
            let m = (margin_left.max(0), margin_top.max(0));
            let can_move = gs.needs_render
                || now.duration_since(gs.last_move_at) >= Duration::from_millis(16);
            if gs.last_margin != m && can_move {
                gs.layer_surface.set_margin(m.1, 0, 0, m.0);
                gs.last_margin = m;
                gs.last_move_at = now;
                if gs.configured && !gs.needs_render {
                    gs.surface.commit();
                }
            }
            if gs.configured && gs.needs_render {
                should_render = true;
            }
        }
        if should_render {
            self.render_drag_ghost_surface(qh);
        }
    }

    fn render_drag_ghost_surface(&mut self, qh: &QueueHandle<Self>) {
        let Some(shm) = &self.shm else {
            return;
        };
        let (text, is_notion, scale, has_vp) = match self.drag_ghost_surface.as_ref() {
            Some(gs) => (
                gs.last_text.clone(),
                gs.last_is_notion,
                gs.scale.max(1.0),
                gs.viewport.is_some(),
            ),
            None => return,
        };
        let render_scale = if has_vp { scale } else { scale.round().max(1.0) };
        let (lw, lh, px_w, px_h, bytes) =
            self.bar_renderer
                .render_drag_ghost_bgra(&text, is_notion, render_scale);
        let Ok(file) = create_shm_file_with_bytes(&bytes) else {
            return;
        };
        let stride = (px_w * 4) as i32;
        let pool = shm.create_pool(file.as_fd(), bytes.len() as i32, qh, ());
        let buffer = pool.create_buffer(
            0,
            px_w as i32,
            px_h as i32,
            stride,
            wl_shm::Format::Argb8888,
            qh,
            (),
        );
        pool.destroy();
        if let Some(gs) = self.drag_ghost_surface.as_mut() {
            gs.needs_render = false;
            if gs.last_size != (lw, lh) {
                gs.layer_surface.set_size(lw, lh);
                gs.last_size = (lw, lh);
            }
            if let Some(old) = gs.active_buffer.replace(buffer) {
                old.destroy();
            }
            if let Some(vp) = &gs.viewport {
                gs.surface.set_buffer_scale(1);
                vp.set_destination(lw as i32, lh as i32);
            } else {
                gs.surface.set_buffer_scale(render_scale as i32);
            }
            if let Some(buf) = &gs.active_buffer {
                gs.surface.attach(Some(buf), 0, 0);
                gs.surface.damage_buffer(0, 0, px_w as i32, px_h as i32);
                gs.surface.commit();
            }
        }
    }

    fn sync_desktop_backgrounds(&mut self, qh: &QueueHandle<Self>) {
        let (Some(compositor), Some(layer_shell)) =
            (self.compositor.clone(), self.layer_shell.clone())
        else {
            return;
        };

        // Respect user preference `desktopBg` in `hlwm_user_prefs_v1` (default: true on Linux).
        let bg_enabled = self
            .host_state
            .borrow()
            .storage
            .get_json("hlwm_user_prefs_v1")
            .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
            .and_then(|v| v.get("desktopBg").and_then(|b| b.as_bool()))
            .unwrap_or(true);

        if !bg_enabled {
            let destroy_map = |map: &mut BTreeMap<u32, DesktopBgSurface>| {
                let all_oids: Vec<u32> = map.keys().copied().collect();
                for oid in all_oids {
                    if let Some(bg) = map.remove(&oid) {
                        if let Some(buf) = bg.active_buffer {
                            buf.destroy();
                        }
                        if let Some(fs) = bg.fractional_scale {
                            fs.destroy();
                        }
                        if let Some(vp) = bg.viewport {
                            vp.destroy();
                        }
                        bg.layer_surface.destroy();
                        bg.surface.destroy();
                    }
                }
            };
            destroy_map(&mut self.bg_surfaces);
            destroy_map(&mut self.bar_surfaces);
            destroy_map(&mut self.header_bar_surfaces);
            destroy_map(&mut self.header_band_surfaces);
            return;
        }

        // Remove stale surfaces for unplugged outputs
        let live_oids: HashSet<u32> = self.outputs.keys().copied().collect();
        for map in [
            &mut self.bg_surfaces,
            &mut self.bar_surfaces,
            &mut self.header_bar_surfaces,
            &mut self.header_band_surfaces,
        ] {
            let stale: Vec<u32> = map
                .keys()
                .copied()
                .filter(|id| !live_oids.contains(id))
                .collect();
            for oid in stale {
                if let Some(bg) = map.remove(&oid) {
                    if let Some(buf) = bg.active_buffer {
                        buf.destroy();
                    }
                    if let Some(fs) = bg.fractional_scale {
                        fs.destroy();
                    }
                    if let Some(vp) = bg.viewport {
                        vp.destroy();
                    }
                    bg.layer_surface.destroy();
                    bg.surface.destroy();
                }
            }
        }

        let live_hud_raw = self.host_state.borrow().live_hud_json.clone();
        let parsed_snap: Option<LiveHudSnapshot> = serde_json::from_str(&live_hud_raw).ok();
        let frames_key_part = parsed_snap
            .as_ref()
            .map(|s| s.frames_render_key())
            .unwrap_or_default();
        let bar_key_part = parsed_snap
            .as_ref()
            .map(|s| s.bar_render_key())
            .unwrap_or_default();
        let minute = clock_minute_bucket();

        let output_list: Vec<(u32, Option<u32>, u32, u32, f32)> = self
            .outputs
            .values()
            .map(|o| {
                let scale = o
                    .wl_output_name
                    .and_then(|n| self.wl_output_scales.get(&n).copied())
                    .unwrap_or(1)
                    .max(1) as f32;
                (
                    o.id,
                    o.wl_output_name,
                    o.bounds.width.round().max(1.0) as u32,
                    o.bounds.height.round().max(1.0) as u32,
                    scale,
                )
            })
            .collect();

        for (oid, wl_out_name, ow, oh, out_scale) in output_list {
            let wl_out = wl_out_name.and_then(|n| self.wl_outputs.get(&n).cloned());

            // 1. Full-screen Layer::Bottom (above wallpaper daemons like swaybg/swww on
            //    Layer::Background, strictly below all tiled/floating client windows;
            //    redraws ONLY on frame geometry/gap/focus/titlebar/theme change)
            if !self.bg_surfaces.contains_key(&oid) {
                let tag = BG_SURFACE_ID_BASE | oid;
                let surface = compositor.create_surface(qh, tag);
                let viewport = self.viewporter.as_ref().map(|vp| vp.get_viewport(&surface, qh, ()));
                let fractional_scale = self
                    .fractional_scale_mgr
                    .as_ref()
                    .map(|fsm| fsm.get_fractional_scale(&surface, qh, tag));
                let layer_surface = layer_shell.get_layer_surface(
                    &surface,
                    wl_out.as_ref(),
                    zwlr_layer_shell_v1::Layer::Bottom,
                    "phoenix-river-bg".to_string(),
                    qh,
                    tag,
                );
                layer_surface.set_anchor(
                    zwlr_layer_surface_v1::Anchor::Top
                        | zwlr_layer_surface_v1::Anchor::Bottom
                        | zwlr_layer_surface_v1::Anchor::Left
                        | zwlr_layer_surface_v1::Anchor::Right,
                );
                layer_surface.set_exclusive_zone(-1);
                layer_surface.set_keyboard_interactivity(
                    zwlr_layer_surface_v1::KeyboardInteractivity::None,
                );
                surface.commit();

                self.bg_surfaces.insert(
                    oid,
                    DesktopBgSurface {
                        surface,
                        layer_surface,
                        viewport,
                        fractional_scale,
                        scale: out_scale,
                        configured: false,
                        width: ow,
                        height: oh,
                        last_render_key: String::new(),
                        active_buffer: None,
                        anchored_bottom: false,
                    },
                );
            } else {
                let needs_bg = self.bg_surfaces.get(&oid).is_some_and(|bg| {
                    bg.configured
                        && bg.last_render_key
                            != format!("{}x{}@{:.2}|{}", bg.width, bg.height, bg.scale, frames_key_part)
                });
                if needs_bg {
                    self.render_desktop_bg(oid, parsed_snap.as_ref(), &frames_key_part, qh);
                }
            }

            // 2. Slim Layer::Top WS bar (~0.5 MB at 4K; top in herbstluftwm, bottom in Notion mode)
            let want_bottom = parsed_snap.as_ref().is_some_and(|s| s.is_notion());
            let want_bar_h = parsed_snap
                .as_ref()
                .map(|s| s.bar_logical_height())
                .unwrap_or(TOP_BAR_LOGICAL_HEIGHT);
            if !self.bar_surfaces.contains_key(&oid) {
                let tag = BAR_SURFACE_ID_BASE | oid;
                let surface = compositor.create_surface(qh, tag);
                let viewport = self.viewporter.as_ref().map(|vp| vp.get_viewport(&surface, qh, ()));
                let fractional_scale = self
                    .fractional_scale_mgr
                    .as_ref()
                    .map(|fsm| fsm.get_fractional_scale(&surface, qh, tag));
                let layer_surface = layer_shell.get_layer_surface(
                    &surface,
                    wl_out.as_ref(),
                    zwlr_layer_shell_v1::Layer::Top,
                    "phoenix-river-bar".to_string(),
                    qh,
                    tag,
                );
                let v_anchor = if want_bottom {
                    zwlr_layer_surface_v1::Anchor::Bottom
                } else {
                    zwlr_layer_surface_v1::Anchor::Top
                };
                layer_surface.set_anchor(
                    v_anchor
                        | zwlr_layer_surface_v1::Anchor::Left
                        | zwlr_layer_surface_v1::Anchor::Right,
                );
                layer_surface.set_size(0, want_bar_h);
                layer_surface.set_exclusive_zone(-1);
                layer_surface.set_keyboard_interactivity(
                    zwlr_layer_surface_v1::KeyboardInteractivity::None,
                );
                surface.commit();

                self.bar_surfaces.insert(
                    oid,
                    DesktopBgSurface {
                        surface,
                        layer_surface,
                        viewport,
                        fractional_scale,
                        scale: out_scale,
                        configured: false,
                        width: ow,
                        height: want_bar_h,
                        last_render_key: String::new(),
                        active_buffer: None,
                        anchored_bottom: want_bottom,
                    },
                );
            } else {
                if let Some(bar) = self.bar_surfaces.get_mut(&oid) {
                    let mut changed = false;
                    if bar.anchored_bottom != want_bottom {
                        bar.anchored_bottom = want_bottom;
                        let v_anchor = if want_bottom {
                            zwlr_layer_surface_v1::Anchor::Bottom
                        } else {
                            zwlr_layer_surface_v1::Anchor::Top
                        };
                        bar.layer_surface.set_anchor(
                            v_anchor
                                | zwlr_layer_surface_v1::Anchor::Left
                                | zwlr_layer_surface_v1::Anchor::Right,
                        );
                        changed = true;
                    }
                    if bar.height != want_bar_h {
                        bar.height = want_bar_h;
                        bar.layer_surface.set_size(0, want_bar_h);
                        bar.last_render_key.clear();
                        changed = true;
                    }
                    if changed {
                        bar.surface.commit();
                    }
                }
                let needs_bar = self.bar_surfaces.get(&oid).is_some_and(|bar| {
                    bar.configured
                        && bar.last_render_key
                            != format!("{}x{}@{:.2}|{}|{}", bar.width, bar.height, bar.scale, minute, bar_key_part)
                });
                if needs_bar {
                    self.render_top_bar(oid, parsed_snap.as_ref(), &bar_key_part, minute, qh);
                }
            }

            // 3. Momentary top bar in Notion mode when headerTabs should appear in top bar (not bottom notion bar)
            let header_key_part = parsed_snap
                .as_ref()
                .map(|s| s.header_bar_render_key())
                .unwrap_or_default();
            let header_h = parsed_snap
                .as_ref()
                .map(|s| s.header_bar_logical_height())
                .unwrap_or(TOP_BAR_LOGICAL_HEIGHT);
            if header_key_part.is_empty() {
                if let Some(hbar) = self.header_bar_surfaces.remove(&oid) {
                    if let Some(buf) = hbar.active_buffer {
                        buf.destroy();
                    }
                    if let Some(fs) = hbar.fractional_scale {
                        fs.destroy();
                    }
                    if let Some(vp) = hbar.viewport {
                        vp.destroy();
                    }
                    hbar.layer_surface.destroy();
                    hbar.surface.destroy();
                }
            } else if !self.header_bar_surfaces.contains_key(&oid) {
                let tag = HEADER_BAR_SURFACE_ID_BASE | oid;
                let surface = compositor.create_surface(qh, tag);
                let viewport = self.viewporter.as_ref().map(|vp| vp.get_viewport(&surface, qh, ()));
                let fractional_scale = self
                    .fractional_scale_mgr
                    .as_ref()
                    .map(|fsm| fsm.get_fractional_scale(&surface, qh, tag));
                let layer_surface = layer_shell.get_layer_surface(
                    &surface,
                    wl_out.as_ref(),
                    zwlr_layer_shell_v1::Layer::Top,
                    "phoenix-river-header-bar".to_string(),
                    qh,
                    tag,
                );
                layer_surface.set_anchor(
                    zwlr_layer_surface_v1::Anchor::Top
                        | zwlr_layer_surface_v1::Anchor::Left
                        | zwlr_layer_surface_v1::Anchor::Right,
                );
                layer_surface.set_size(0, header_h);
                layer_surface.set_exclusive_zone(-1);
                layer_surface.set_keyboard_interactivity(
                    zwlr_layer_surface_v1::KeyboardInteractivity::None,
                );
                surface.commit();

                self.header_bar_surfaces.insert(
                    oid,
                    DesktopBgSurface {
                        surface,
                        layer_surface,
                        viewport,
                        fractional_scale,
                        scale: out_scale,
                        configured: false,
                        width: ow,
                        height: header_h,
                        last_render_key: String::new(),
                        active_buffer: None,
                        anchored_bottom: false,
                    },
                );
            } else {
                // `top_bar_floating_above` needs a 2-row band; resize the layer
                // surface when the style changes.
                if let Some(hbar) = self.header_bar_surfaces.get_mut(&oid)
                    && hbar.height != header_h
                {
                    hbar.height = header_h;
                    hbar.layer_surface.set_size(0, header_h);
                    hbar.surface.commit();
                }
                let needs_hbar = self.header_bar_surfaces.get(&oid).is_some_and(|hbar| {
                    hbar.configured
                        && hbar.last_render_key
                            != format!(
                                "{}x{}@{:.2}|{}",
                                hbar.width, hbar.height, hbar.scale, header_key_part
                            )
                });
                if needs_hbar {
                    self.render_header_top_bar(oid, parsed_snap.as_ref(), &header_key_part, qh);
                }
            }

            // 4. Separate floating band (`top_bar_floating_below`) stacked directly
            // beneath the header bar via a top margin; visible only while floating
            // rows exist.
            let band_key_part = parsed_snap
                .as_ref()
                .map(|s| s.header_band_render_key())
                .unwrap_or_default();
            let band_h = parsed_snap
                .as_ref()
                .map(|s| s.header_band_logical_height())
                .unwrap_or(TOP_BAR_LOGICAL_HEIGHT);
            let band_top_margin = (TOP_BAR_LOGICAL_HEIGHT
                + parsed_snap.as_ref().map(|s| s.header_pad_top()).unwrap_or(0))
                as i32;
            if band_key_part.is_empty() {
                if let Some(hband) = self.header_band_surfaces.remove(&oid) {
                    if let Some(buf) = hband.active_buffer {
                        buf.destroy();
                    }
                    if let Some(fs) = hband.fractional_scale {
                        fs.destroy();
                    }
                    if let Some(vp) = hband.viewport {
                        vp.destroy();
                    }
                    hband.layer_surface.destroy();
                    hband.surface.destroy();
                }
            } else if !self.header_band_surfaces.contains_key(&oid) {
                let tag = HEADER_BAND_SURFACE_ID_BASE | oid;
                let surface = compositor.create_surface(qh, tag);
                let viewport = self.viewporter.as_ref().map(|vp| vp.get_viewport(&surface, qh, ()));
                let fractional_scale = self
                    .fractional_scale_mgr
                    .as_ref()
                    .map(|fsm| fsm.get_fractional_scale(&surface, qh, tag));
                let layer_surface = layer_shell.get_layer_surface(
                    &surface,
                    wl_out.as_ref(),
                    zwlr_layer_shell_v1::Layer::Top,
                    "phoenix-river-header-band".to_string(),
                    qh,
                    tag,
                );
                layer_surface.set_anchor(
                    zwlr_layer_surface_v1::Anchor::Top
                        | zwlr_layer_surface_v1::Anchor::Left
                        | zwlr_layer_surface_v1::Anchor::Right,
                );
                layer_surface.set_size(0, band_h);
                layer_surface.set_margin(band_top_margin, 0, 0, 0);
                layer_surface.set_exclusive_zone(-1);
                layer_surface.set_keyboard_interactivity(
                    zwlr_layer_surface_v1::KeyboardInteractivity::None,
                );
                surface.commit();

                self.header_band_surfaces.insert(
                    oid,
                    DesktopBgSurface {
                        surface,
                        layer_surface,
                        viewport,
                        fractional_scale,
                        scale: out_scale,
                        configured: false,
                        width: ow,
                        height: band_h,
                        last_render_key: String::new(),
                        active_buffer: None,
                        anchored_bottom: false,
                    },
                );
            } else {
                if let Some(hband) = self.header_band_surfaces.get_mut(&oid) {
                    hband.layer_surface.set_margin(band_top_margin, 0, 0, 0);
                    if hband.height != band_h {
                        hband.height = band_h;
                        hband.layer_surface.set_size(0, band_h);
                    }
                    hband.surface.commit();
                }
                let needs_hband = self.header_band_surfaces.get(&oid).is_some_and(|hband| {
                    hband.configured
                        && hband.last_render_key
                            != format!(
                                "{}x{}@{:.2}|{}",
                                hband.width, hband.height, hband.scale, band_key_part
                            )
                });
                if needs_hband {
                    self.render_header_band(oid, parsed_snap.as_ref(), &band_key_part, qh);
                }
            }
        }
    }

    fn render_desktop_bg(
        &mut self,
        oid: u32,
        parsed: Option<&LiveHudSnapshot>,
        frames_key_part: &str,
        qh: &QueueHandle<Self>,
    ) {
        let Some(shm) = &self.shm else {
            return;
        };
        let (lw, lh, scale, has_viewport, connector_name) = match self.bg_surfaces.get(&oid) {
            Some(bg) => (
                bg.width.max(1),
                bg.height.max(1),
                bg.scale.max(1.0),
                bg.viewport.is_some(),
                self.outputs
                    .get(&oid)
                    .map(|o| o.connector_name.clone())
                    .unwrap_or_default(),
            ),
            None => return,
        };
        let render_scale = if has_viewport {
            scale
        } else {
            scale.round().max(1.0)
        };
        let snap_ref = parsed.filter(|s| s.screen.is_empty() || s.screen == connector_name);

        let Some((w, h, bytes)) = self
            .bar_renderer
            .render_bg_frames_argb8888(lw, lh, render_scale, snap_ref)
        else {
            return;
        };
        let Ok(file) = create_shm_file_with_bytes(&bytes) else {
            return;
        };
        let stride = (w * 4) as i32;
        let pool = shm.create_pool(file.as_fd(), bytes.len() as i32, qh, ());
        let buffer = pool.create_buffer(
            0,
            w as i32,
            h as i32,
            stride,
            wl_shm::Format::Argb8888,
            qh,
            (),
        );
        pool.destroy();

        let key = format!("{}x{}@{:.2}|{}", lw, lh, scale, frames_key_part);
        if let Some(bg) = self.bg_surfaces.get_mut(&oid) {
            bg.last_render_key = key;
            if let Some(old) = bg.active_buffer.replace(buffer) {
                old.destroy();
            }
            if let Some(vp) = &bg.viewport {
                bg.surface.set_buffer_scale(1);
                vp.set_destination(lw as i32, lh as i32);
            } else {
                bg.surface.set_buffer_scale(render_scale as i32);
            }
            if let Some(buf) = &bg.active_buffer {
                bg.surface.attach(Some(buf), 0, 0);
                bg.surface.damage_buffer(0, 0, w as i32, h as i32);
                bg.surface.commit();
            }
        }
    }

    fn render_top_bar(
        &mut self,
        oid: u32,
        parsed: Option<&LiveHudSnapshot>,
        bar_key_part: &str,
        minute: u64,
        qh: &QueueHandle<Self>,
    ) {
        let Some(shm) = &self.shm else {
            return;
        };
        let (lw, scale, has_viewport, connector_name) = match self.bar_surfaces.get(&oid) {
            Some(bar) => (
                bar.width.max(1),
                bar.scale.max(1.0),
                bar.viewport.is_some(),
                self.outputs
                    .get(&oid)
                    .map(|o| o.connector_name.clone())
                    .unwrap_or_default(),
            ),
            None => return,
        };
        let render_scale = if has_viewport {
            scale
        } else {
            scale.round().max(1.0)
        };
        let snap_ref = parsed.filter(|s| s.screen.is_empty() || s.screen == connector_name);

        let Some((w, h, bytes)) = self.bar_renderer.render_argb8888(lw, render_scale, snap_ref)
        else {
            return;
        };
        let Ok(file) = create_shm_file_with_bytes(&bytes) else {
            return;
        };
        let stride = (w * 4) as i32;
        let pool = shm.create_pool(file.as_fd(), bytes.len() as i32, qh, ());
        let buffer = pool.create_buffer(
            0,
            w as i32,
            h as i32,
            stride,
            wl_shm::Format::Argb8888,
            qh,
            (),
        );
        pool.destroy();

        let bar_h = snap_ref
            .map(|s| s.bar_logical_height())
            .unwrap_or(TOP_BAR_LOGICAL_HEIGHT);
        let key = format!("{}x{}@{:.2}|{}|{}", lw, bar_h, scale, minute, bar_key_part);
        if let Some(bar) = self.bar_surfaces.get_mut(&oid) {
            bar.last_render_key = key;
            if let Some(old) = bar.active_buffer.replace(buffer) {
                old.destroy();
            }
            if let Some(vp) = &bar.viewport {
                bar.surface.set_buffer_scale(1);
                vp.set_destination(lw as i32, bar_h as i32);
            } else {
                bar.surface.set_buffer_scale(render_scale as i32);
            }
            if let Some(buf) = &bar.active_buffer {
                bar.surface.attach(Some(buf), 0, 0);
                bar.surface.damage_buffer(0, 0, w as i32, h as i32);
                bar.surface.commit();
            }
        }
    }

    fn render_header_top_bar(
        &mut self,
        oid: u32,
        parsed: Option<&LiveHudSnapshot>,
        header_key_part: &str,
        qh: &QueueHandle<Self>,
    ) {
        let Some(shm) = &self.shm else {
            return;
        };
        let (lw, scale, has_viewport, connector_name) = match self.header_bar_surfaces.get(&oid) {
            Some(bar) => (
                bar.width.max(1),
                bar.scale.max(1.0),
                bar.viewport.is_some(),
                self.outputs
                    .get(&oid)
                    .map(|o| o.connector_name.clone())
                    .unwrap_or_default(),
            ),
            None => return,
        };
        let render_scale = if has_viewport { scale } else { scale.round().max(1.0) };
        let Some(snap_ref) = parsed.filter(|s| s.screen.is_empty() || s.screen == connector_name) else {
            return;
        };
        let Some((w, h, bytes)) = self.bar_renderer.render_header_bar_argb8888(lw, render_scale, snap_ref) else {
            return;
        };
        let Ok(file) = create_shm_file_with_bytes(&bytes) else {
            return;
        };
        let stride = (w * 4) as i32;
        let pool = shm.create_pool(file.as_fd(), bytes.len() as i32, qh, ());
        let buffer = pool.create_buffer(0, w as i32, h as i32, stride, wl_shm::Format::Argb8888, qh, ());
        pool.destroy();

        let key = format!("{}x{}@{:.2}|{}", lw, snap_ref.header_bar_logical_height(), scale, header_key_part);
        if let Some(bar) = self.header_bar_surfaces.get_mut(&oid) {
            bar.last_render_key = key;
            if let Some(old) = bar.active_buffer.replace(buffer) {
                old.destroy();
            }
            if let Some(vp) = &bar.viewport {
                bar.surface.set_buffer_scale(1);
                vp.set_destination(lw as i32, bar.height.max(1) as i32);
            } else {
                bar.surface.set_buffer_scale(render_scale as i32);
            }
            if let Some(buf) = &bar.active_buffer {
                bar.surface.attach(Some(buf), 0, 0);
                bar.surface.damage_buffer(0, 0, w as i32, h as i32);
                bar.surface.commit();
            }
        }
    }

    fn render_header_band(
        &mut self,
        oid: u32,
        parsed: Option<&LiveHudSnapshot>,
        band_key_part: &str,
        qh: &QueueHandle<Self>,
    ) {
        let Some(shm) = &self.shm else {
            return;
        };
        let (lw, scale, has_viewport, connector_name) = match self.header_band_surfaces.get(&oid) {
            Some(band) => (
                band.width.max(1),
                band.scale.max(1.0),
                band.viewport.is_some(),
                self.outputs
                    .get(&oid)
                    .map(|o| o.connector_name.clone())
                    .unwrap_or_default(),
            ),
            None => return,
        };
        let render_scale = if has_viewport { scale } else { scale.round().max(1.0) };
        let Some(snap_ref) = parsed.filter(|s| s.screen.is_empty() || s.screen == connector_name) else {
            return;
        };
        let Some((w, h, bytes)) = self.bar_renderer.render_header_band_argb8888(lw, render_scale, snap_ref) else {
            return;
        };
        let Ok(file) = create_shm_file_with_bytes(&bytes) else {
            return;
        };
        let stride = (w * 4) as i32;
        let pool = shm.create_pool(file.as_fd(), bytes.len() as i32, qh, ());
        let buffer = pool.create_buffer(0, w as i32, h as i32, stride, wl_shm::Format::Argb8888, qh, ());
        pool.destroy();

        let band_h = snap_ref.header_band_logical_height();
        let key = format!("{}x{}@{:.2}|{}", lw, band_h, scale, band_key_part);
        if let Some(band) = self.header_band_surfaces.get_mut(&oid) {
            band.last_render_key = key;
            if let Some(old) = band.active_buffer.replace(buffer) {
                old.destroy();
            }
            if let Some(vp) = &band.viewport {
                band.surface.set_buffer_scale(1);
                vp.set_destination(lw as i32, band_h as i32);
            } else {
                band.surface.set_buffer_scale(render_scale as i32);
            }
            if let Some(buf) = &band.active_buffer {
                band.surface.attach(Some(buf), 0, 0);
                band.surface.damage_buffer(0, 0, w as i32, h as i32);
                band.surface.commit();
            }
        }
    }

    fn handle_modal_key_press(&mut self, serial: u32, keycode: u32, qh: &QueueHandle<Self>) {
        if self.session_locked {
            return;
        }
        let mods = self.keyboard_mods;
        let shift = (mods & MOD_SHIFT) != 0;
        let ctrl = (mods & MOD_CTRL) != 0;
        let alt_or_super = (mods & (MOD_ALT | MOD_SUPER)) != 0;

        let (keysym, maybe_char) = evdev_keycode_to_keysym_and_char(keycode, shift);

        // 1. Hook-first: check enabled Phoenix Key bindings before text reaches InputBox
        let matched_binding = if keysym != 0 {
            self.host_state
                .borrow_mut()
                .keys
                .match_modal_key(keysym, mods, serial)
        } else {
            None
        };
        if let Some(bid) = matched_binding {
            if let Some(host) = &self.script_host
                && let Err(e) = host.dispatch_key(bid, false)
            {
                eprintln!("[phoenix-river] modal keybinding {bid} error: {e}");
            }
            self.sync_modals(qh);
            self.request_manage_dirty_if_needed();
            return;
        }

        // 2. Route to focused isInput modal
        let modal_id = self
            .focused_modal_id
            .or_else(|| self.host_state.borrow().modals.focused_input_modal_id());
        let Some(mid) = modal_id else {
            return;
        };

        let mut committed: Option<String> = None;
        let mut changed: Option<String> = None;

        {
            let mut hs = self.host_state.borrow_mut();
            let Some(m) = hs.modals.get_mut(mid) else {
                return;
            };
            if !m.is_input {
                return;
            }
            if keysym == Keysym::Return.raw() || keysym == Keysym::KP_Enter.raw() {
                committed = Some(m.input.text().to_string());
            } else if keysym == Keysym::BackSpace.raw() {
                let ok = if ctrl {
                    m.input.delete_word_backward()
                } else {
                    m.input.backspace()
                };
                if ok {
                    changed = Some(m.input.text().to_string());
                    m.invalidate();
                }
            } else if keysym == Keysym::Delete.raw() {
                if m.input.delete_forward() {
                    changed = Some(m.input.text().to_string());
                    m.invalidate();
                }
            } else if keysym == Keysym::Left.raw() {
                if ctrl {
                    m.input.move_word_left(shift);
                } else {
                    m.input.move_left(shift);
                }
                m.dirty = true;
            } else if keysym == Keysym::Right.raw() {
                if ctrl {
                    m.input.move_word_right(shift);
                } else {
                    m.input.move_right(shift);
                }
                m.dirty = true;
            } else if keysym == Keysym::Home.raw() {
                m.input.move_home(shift);
                m.dirty = true;
            } else if keysym == Keysym::End.raw() {
                m.input.move_end(shift);
                m.dirty = true;
            } else if ctrl && keysym == Keysym::a.raw() {
                m.input.select_all();
                m.dirty = true;
            } else if ctrl && keysym == Keysym::c.raw() {
                if let Some(sel) = m.input.selected_text()
                    && let Ok(mut child) = Command::new("wl-copy")
                        .stdin(Stdio::piped())
                        .stdout(Stdio::null())
                        .stderr(Stdio::null())
                        .spawn()
                    && let Some(mut stdin) = child.stdin.take()
                {
                    use std::io::Write;
                    let _ = stdin.write_all(sel.as_bytes());
                }
            } else if ctrl && keysym == Keysym::x.raw() {
                if let Some(sel) = m.input.selected_text().map(|s| s.to_string()) {
                    if let Ok(mut child) = Command::new("wl-copy")
                        .stdin(Stdio::piped())
                        .stdout(Stdio::null())
                        .stderr(Stdio::null())
                        .spawn()
                        && let Some(mut stdin) = child.stdin.take()
                    {
                        use std::io::Write;
                        let _ = stdin.write_all(sel.as_bytes());
                    }
                    if m.input.delete_selection() {
                        changed = Some(m.input.text().to_string());
                        m.invalidate();
                    }
                }
            } else if ctrl && keysym == Keysym::w.raw() {
                if m.input.delete_word_backward() {
                    changed = Some(m.input.text().to_string());
                    m.invalidate();
                }
            } else if ctrl && keysym == Keysym::k.raw() {
                if m.input.kill_to_end() {
                    changed = Some(m.input.text().to_string());
                    m.invalidate();
                }
            } else if ctrl && keysym == Keysym::u.raw() {
                m.input.clear();
                changed = Some(String::new());
                m.invalidate();
            } else if ctrl && keysym == Keysym::v.raw() {
                if let Ok(out) = Command::new("wl-paste")
                    .arg("--no-newline")
                    .stdin(Stdio::null())
                    .output()
                    && out.status.success()
                {
                    let pasted = String::from_utf8_lossy(&out.stdout);
                    let single_line = pasted.replace(['\r', '\n'], " ");
                    if !single_line.is_empty() {
                        m.input.insert_str(&single_line);
                        changed = Some(m.input.text().to_string());
                        m.invalidate();
                    }
                }
            } else if !ctrl && !alt_or_super && let Some(ch) = maybe_char {
                m.input.insert_char(ch);
                changed = Some(m.input.text().to_string());
                m.invalidate();
            }
        }

        if let Some(val) = committed {
            if let Some(host) = &self.script_host
                && let Err(e) = host.dispatch_modal_commit(mid, &val, None)
            {
                eprintln!("[phoenix-river] modal commit error: {e}");
            }
        } else if let Some(val) = changed
            && let Some(host) = &self.script_host
            && let Err(e) = host.dispatch_modal_change(mid, &val)
        {
            eprintln!("[phoenix-river] modal change error: {e}");
        }

        self.sync_modals(qh);
        self.request_manage_dirty_if_needed();
    }

    /// Drive client-side Wayland key repeat for input modals on the 16ms tick.
    pub fn tick_key_repeat(&mut self, qh: &QueueHandle<Self>) {
        if self.repeat_rate <= 0 {
            return;
        }
        let now = Instant::now();
        let due_keycode = match self.held_key.as_mut() {
            Some(held) if now >= held.next_repeat => {
                let interval_ms = (1000 / self.repeat_rate.max(1)).max(16) as u64;
                held.next_repeat = now + Duration::from_millis(interval_ms);
                Some(held.keycode)
            }
            _ => None,
        };
        if let Some(kc) = due_keycode {
            if self.focused_modal_id.is_none()
                && self.host_state.borrow().modals.focused_input_modal_id().is_none()
            {
                self.held_key = None;
                return;
            }
            self.handle_modal_key_press(0, kc, qh);
        }
    }

    fn is_notion_mode(&self) -> bool {
        let hs = self.host_state.borrow();
        if serde_json::from_str::<LiveHudSnapshot>(&hs.live_hud_json)
            .is_ok_and(|s| s.is_notion())
        {
            return true;
        }
        hs.storage
            .get_json("hlwm_user_prefs_v1")
            .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
            .and_then(|v| v.get("fakeNotionWM").and_then(|b| b.as_bool()))
            .unwrap_or(false)
    }

    fn active_border_colors(&self) -> ((u32, u32, u32, u32), (u32, u32, u32, u32)) {
        let hs = self.host_state.borrow();
        if let Ok(snap) = serde_json::from_str::<LiveHudSnapshot>(&hs.live_hud_json) {
            let th = snap.theme.as_ref();
            if snap.is_notion() {
                let act = crate::ui::desktop_bg::parse_hex_river_border(
                    th.and_then(|t| t.active_mid.as_deref()),
                    0xff,
                    (0x6600_0000, 0x6600_0000, 0x9900_0000, 0xff00_0000),
                );
                let nrm = crate::ui::desktop_bg::parse_hex_river_border(
                    th.and_then(|t| t.normal_mid.as_deref()),
                    0xdd,
                    (0x3f00_0000, 0x3f00_0000, 0x5200_0000, 0xdd00_0000),
                );
                return (act, nrm);
            }
            let act = crate::ui::desktop_bg::parse_hex_river_border(
                th.and_then(|t| t.dec_active_bg.as_deref()),
                0xef,
                (0x3400_0000, 0x5f00_0000, 0x0c00_0000, 0xef00_0000),
            );
            let nrm = crate::ui::desktop_bg::parse_hex_river_border(
                th.and_then(|t| t.dec_normal_bg.as_deref()),
                0xdd,
                (0x3200_0000, 0x3200_0000, 0x3200_0000, 0xdd00_0000),
            );
            return (act, nrm);
        }
        drop(hs);
        if self.is_notion_mode() {
            (
                (0x6600_0000, 0x6600_0000, 0x9900_0000, 0xff00_0000),
                (0x3f00_0000, 0x3f00_0000, 0x5200_0000, 0xdd00_0000),
            )
        } else {
            (
                (0x3400_0000, 0x5f00_0000, 0x0c00_0000, 0xef00_0000),
                (0x3200_0000, 0x3200_0000, 0x3200_0000, 0xdd00_0000),
            )
        }
    }

    fn on_render_start(&mut self) {
        let ctx = RenderCtx;
        let (active_border_color, normal_border_color) = self.active_border_colors();
        let (border_w, focused_win, z_order, snaps) = {
            let st = self.host_state.borrow();
            (
                st.desired.border_width,
                st.desired.focused_window,
                st.desired.z_order.clone(),
                st.desired.windows.clone(),
            )
        };

        // Hide/show, position, borders, clip boxes
        for (id, snap) in &snaps {
            let Some(h) = self.windows.get_mut(id) else {
                continue;
            };
            let hide = snap.should_hide_in_river();
            if h.last_hidden != Some(hide) {
                ctx.set_window_hidden(&h.win, hide);
                h.last_hidden = Some(hide);
            }
            if !hide {
                let bw = if snap.fullscreen { 0 } else { border_w };
                let x = snap.frame.x.round() as i32 + bw;
                let y = snap.frame.y.round() as i32 + bw;
                ctx.set_node_position(&h.node, x, y);

                let color = if focused_win == Some(*id) {
                    active_border_color
                } else {
                    normal_border_color
                };
                ctx.set_window_borders(&h.win, bw, color);

                let target_w = (snap.frame.width.round() as i32 - bw * 2).max(1);
                let target_h = (snap.frame.height.round() as i32 - bw * 2).max(1);
                // Only clip content when the client exceeds its tile by >2px (e.g. shaded or
                // min-size overflow), avoiding 1px fractional-scale rounding truncation.
                if snap.actual_width > target_w + 2 || snap.actual_height > target_h + 2 {
                    ctx.set_window_clip(&h.win, target_w, target_h);
                } else {
                    ctx.set_window_clip(&h.win, 0, 0);
                }
            }
        }

        // Bottom-to-top stacking order
        for id in &z_order {
            if let Some(h) = self.windows.get(id) {
                ctx.place_node_top(&h.node);
            }
        }

        if let Some(wm) = &self.wm {
            wm.render_finish();
        }
        if self.restore_only {
            self.restore_only_done = true;
        }
        if self.shutting_down {
            self.shutdown_render_done = true;
        }
    }
}

impl Dispatch<wl_registry::WlRegistry, ()> for RiverAppState {
    fn event(
        state: &mut Self,
        registry: &wl_registry::WlRegistry,
        event: wl_registry::Event,
        _: &(),
        _: &Connection,
        qh: &QueueHandle<Self>,
    ) {
        if let wl_registry::Event::Global {
            name,
            interface,
            version,
        } = event
        {
            match interface.as_str() {
                "wl_compositor" => {
                    state.compositor =
                        Some(registry.bind::<wl_compositor::WlCompositor, _, _>(name, version.min(6), qh, ()));
                }
                "wl_shm" => {
                    state.shm =
                        Some(registry.bind::<wl_shm::WlShm, _, _>(name, version.min(1), qh, ()));
                }
                "wl_output" => {
                    let out = registry.bind::<wl_output::WlOutput, _, _>(name, version.min(4), qh, name);
                    state.wl_outputs.insert(name, out);
                }
                "wl_seat" => {
                    if state.wl_seat.is_none() {
                        state.wl_seat = Some(registry.bind::<wl_seat::WlSeat, _, _>(
                            name,
                            version.min(7),
                            qh,
                            (),
                        ));
                    }
                }
                "zwlr_layer_shell_v1" => {
                    state.layer_shell = Some(
                        registry.bind::<zwlr_layer_shell_v1::ZwlrLayerShellV1, _, _>(
                            name,
                            version.min(4),
                            qh,
                            (),
                        ),
                    );
                }
                "wp_viewporter" => {
                    state.viewporter = Some(registry.bind::<wp_viewporter::WpViewporter, _, _>(
                        name,
                        version.min(1),
                        qh,
                        (),
                    ));
                }
                "wp_fractional_scale_manager_v1" => {
                    state.fractional_scale_mgr = Some(
                        registry.bind::<wp_fractional_scale_manager_v1::WpFractionalScaleManagerV1, _, _>(
                            name,
                            version.min(1),
                            qh,
                            (),
                        ),
                    );
                }
                "river_window_manager_v1" => {
                    state.wm = Some(
                        registry.bind::<river_window_manager_v1::RiverWindowManagerV1, _, _>(
                            name,
                            version.min(4),
                            qh,
                            (),
                        ),
                    );
                }
                "river_xkb_bindings_v1" => {
                    state.xkb_bindings = Some(
                        registry.bind::<river_xkb_bindings_v1::RiverXkbBindingsV1, _, _>(
                            name,
                            version.min(2),
                            qh,
                            (),
                        ),
                    );
                }
                "river_layer_shell_v1" => {
                    state.river_layer_shell = Some(
                        registry.bind::<river_layer_shell_v1::RiverLayerShellV1, _, _>(
                            name,
                            version.min(1),
                            qh,
                            (),
                        ),
                    );
                }
                _ => {}
            }
        }
    }
}

impl Dispatch<wl_compositor::WlCompositor, ()> for RiverAppState {
    fn event(
        _: &mut Self,
        _: &wl_compositor::WlCompositor,
        _: wl_compositor::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<wl_shm::WlShm, ()> for RiverAppState {
    fn event(
        _: &mut Self,
        _: &wl_shm::WlShm,
        _: wl_shm::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<wl_output::WlOutput, u32> for RiverAppState {
    fn event(
        state: &mut Self,
        _: &wl_output::WlOutput,
        event: wl_output::Event,
        &global_name: &u32,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        match event {
            wl_output::Event::Name { name } => {
                state.wl_output_names.insert(global_name, name.clone());
                for o in state.outputs.values_mut() {
                    if o.wl_output_name == Some(global_name) {
                        o.connector_name = name.clone();
                    }
                }
                let cur_scale = state.wl_output_scales.get(&global_name).copied().unwrap_or(1);
                state.maybe_apply_desired_scale(&name, cur_scale);
                state.queued_events.push(QueuedJsEvent::ScreensChanged);
                state.host_state.borrow_mut().desired.dirty = true;
                state.request_manage_dirty_if_needed();
            }
            wl_output::Event::Scale { factor } => {
                let scale = factor.max(1);
                state.wl_output_scales.insert(global_name, scale);
                if let Some(name) = state.wl_output_names.get(&global_name).cloned() {
                    state.maybe_apply_desired_scale(&name, scale);
                }
                for ms in state.modal_surfaces.values_mut() {
                    if ms.fractional_scale.is_none() {
                        ms.scale = scale as f32;
                    }
                }
                {
                    let mut hs = state.host_state.borrow_mut();
                    let ids: Vec<u32> = hs.modals.all_visible().iter().map(|m| m.id).collect();
                    for id in ids {
                        if let Some(m) = hs.modals.get_mut(id) {
                            m.dirty = true;
                        }
                    }
                    hs.desired.dirty = true;
                }
                state.queued_events.push(QueuedJsEvent::ScreensChanged);
                state.request_manage_dirty_if_needed();
            }
            _ => {}
        }
    }
}

impl Dispatch<zwlr_layer_shell_v1::ZwlrLayerShellV1, ()> for RiverAppState {
    fn event(
        _: &mut Self,
        _: &zwlr_layer_shell_v1::ZwlrLayerShellV1,
        _: zwlr_layer_shell_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<river_window_manager_v1::RiverWindowManagerV1, ()> for RiverAppState {
    fn event(
        state: &mut Self,
        _: &river_window_manager_v1::RiverWindowManagerV1,
        event: river_window_manager_v1::Event,
        _: &(),
        _: &Connection,
        qh: &QueueHandle<Self>,
    ) {
        match event {
            river_window_manager_v1::Event::Unavailable => {
                eprintln!("[phoenix-river] error: another window manager is already running on River");
                state.unavailable = true;
            }
            river_window_manager_v1::Event::Finished => {
                state.finished = true;
            }
            river_window_manager_v1::Event::ManageStart => {
                state.on_manage_start(qh);
            }
            river_window_manager_v1::Event::RenderStart => {
                state.on_render_start();
            }
            river_window_manager_v1::Event::SessionLocked => {
                state.session_locked = true;
            }
            river_window_manager_v1::Event::SessionUnlocked => {
                state.session_locked = false;
            }
            river_window_manager_v1::Event::Window { id: win } => {
                let win_id = state.next_win_id;
                state.next_win_id += 1;
                let node = win.get_node(qh, win_id);
                let initial = state
                    .host_state
                    .borrow()
                    .desired
                    .main_output()
                    .map(|o| o.work_area)
                    .unwrap_or(Rect::new(0.0, 0.0, 1280.0, 720.0));
                state
                    .host_state
                    .borrow_mut()
                    .desired
                    .add_window(DesiredWindowState::new(win_id, initial));
                state.windows.insert(
                    win_id,
                    RiverWindowHandle {
                        win,
                        node,
                        announced_to_js: false,
                        ssd_requested: false,
                        last_proposed: None,
                        last_fullscreen: false,
                        last_hidden: None,
                    },
                );
            }
            river_window_manager_v1::Event::Output { id: out } => {
                let oid = state.next_output_id;
                state.next_output_id += 1;
                let layer_output = state
                    .river_layer_shell
                    .as_ref()
                    .map(|ls| ls.get_output(&out, qh, oid));
                state.outputs.insert(
                    oid,
                    RiverOutputHandle {
                        id: oid,
                        river_output: out,
                        layer_output,
                        wl_output_name: None,
                        connector_name: format!("OUT-{oid}"),
                        bounds: Rect::new(0.0, 0.0, 1920.0, 1080.0),
                        work_area: Rect::new(0.0, 0.0, 1920.0, 1080.0),
                    },
                );
                state.queued_events.push(QueuedJsEvent::ScreensChanged);
            }
            river_window_manager_v1::Event::Seat { id: seat } => {
                let seat_idx = state.seats.len();
                let layer_seat = state
                    .river_layer_shell
                    .as_ref()
                    .map(|ls| ls.get_seat(&seat, qh, seat_idx));
                state.seats.push(RiverSeatHandle {
                    seat,
                    layer_seat,
                    layer_exclusive_focus: false,
                });
            }
        }
    }

    wayland_client::event_created_child!(RiverAppState, river_window_manager_v1::RiverWindowManagerV1, [
        river_window_manager_v1::EVT_WINDOW_OPCODE => (river_window_v1::RiverWindowV1, ()),
        river_window_manager_v1::EVT_OUTPUT_OPCODE => (river_output_v1::RiverOutputV1, ()),
        river_window_manager_v1::EVT_SEAT_OPCODE => (river_seat_v1::RiverSeatV1, ()),
    ]);
}

impl Dispatch<river_window_v1::RiverWindowV1, ()> for RiverAppState {
    fn event(
        state: &mut Self,
        proxy: &river_window_v1::RiverWindowV1,
        event: river_window_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        let Some(win_id) = state
            .windows
            .iter()
            .find(|(_, h)| h.win == *proxy)
            .map(|(&id, _)| id)
        else {
            return;
        };

        match event {
            river_window_v1::Event::Closed => {
                let closed_app = state
                    .host_state
                    .borrow()
                    .desired
                    .windows
                    .get(&win_id)
                    .map(|w| w.app_id.clone())
                    .unwrap_or_default();
                if let Some(h) = state.windows.remove(&win_id) {
                    h.node.destroy();
                    h.win.destroy();
                }
                state.host_state.borrow_mut().desired.remove_window(win_id);
                state
                    .queued_events
                    .push(QueuedJsEvent::WindowClosed(win_id));
                if !closed_app.is_empty() {
                    let still_exists = state
                        .host_state
                        .borrow()
                        .desired
                        .windows
                        .values()
                        .any(|w| w.app_id == closed_app);
                    if !still_exists {
                        state.seen_app_ids.remove(&closed_app);
                        state
                            .queued_events
                            .push(QueuedJsEvent::AppTerminated(closed_app));
                    }
                }
            }
            river_window_v1::Event::AppId { app_id } => {
                if let Some(w) = state.host_state.borrow_mut().desired.windows.get_mut(&win_id) {
                    w.app_id = app_id.unwrap_or_default();
                }
            }
            river_window_v1::Event::Title { title } => {
                if let Some(w) = state.host_state.borrow_mut().desired.windows.get_mut(&win_id) {
                    w.title = title.unwrap_or_default();
                }
            }
            river_window_v1::Event::Dimensions { width, height } => {
                let mut st = state.host_state.borrow_mut();
                let bw = st.desired.border_width;
                let work = st
                    .desired
                    .main_output()
                    .map(|o| o.work_area)
                    .unwrap_or(Rect::new(0.0, 0.0, 1280.0, 720.0));
                if let Some(w) = st.desired.windows.get_mut(&win_id) {
                    w.actual_width = width;
                    w.actual_height = height;
                    if !w.frame_assigned && width >= 60 && height >= 24 {
                        let ow = ((width + bw * 2) as f64).min(work.width.max(60.0));
                        let oh = ((height + bw * 2) as f64).min(work.height.max(24.0));
                        let ox = (work.x + ((work.width - ow) * 0.5).max(0.0)).round();
                        let oy = (work.y + ((work.height - oh) * 0.5).max(0.0)).round();
                        let initial_rect = Rect::new(ox, oy, ow.round(), oh.round());
                        w.frame = initial_rect;
                        w.last_onscreen_frame = initial_rect;
                    }
                }
            }
            river_window_v1::Event::DimensionsHint {
                min_width,
                min_height,
                max_width,
                max_height,
            } => {
                if let Some(w) = state.host_state.borrow_mut().desired.windows.get_mut(&win_id) {
                    w.fixed_size_dialog = min_width > 0
                        && min_width == max_width
                        && min_height > 0
                        && min_height == max_height;
                }
            }
            river_window_v1::Event::Parent { parent } => {
                if let Some(w) = state.host_state.borrow_mut().desired.windows.get_mut(&win_id) {
                    w.has_parent = parent.is_some();
                }
            }
            river_window_v1::Event::DecorationHint { hint } => {
                if let Some(w) = state.host_state.borrow_mut().desired.windows.get_mut(&win_id) {
                    w.supports_ssd = !matches!(
                        hint,
                        WEnum::Value(river_window_v1::DecorationHint::OnlySupportsCsd)
                    );
                }
            }
            river_window_v1::Event::FullscreenRequested { .. } => {
                state
                    .host_state
                    .borrow_mut()
                    .desired
                    .set_window_fullscreen(win_id, true);
            }
            river_window_v1::Event::ExitFullscreenRequested => {
                state
                    .host_state
                    .borrow_mut()
                    .desired
                    .set_window_fullscreen(win_id, false);
            }
            river_window_v1::Event::MinimizeRequested => {
                state
                    .host_state
                    .borrow_mut()
                    .desired
                    .minimize_window(win_id);
            }
            river_window_v1::Event::UnreliablePid { unreliable_pid } => {
                if let Some(w) = state.host_state.borrow_mut().desired.windows.get_mut(&win_id) {
                    w.unreliable_pid = unreliable_pid.max(0) as u32;
                }
            }
            river_window_v1::Event::PointerMoveRequested { .. } => {
                if let Some(w) = state.host_state.borrow().desired.windows.get(&win_id) {
                    state.pointer_op = Some(ActivePointerOp {
                        win_id,
                        kind: PointerOpKind::Move {
                            start_rect: w.frame,
                        },
                        started: false,
                        ending: false,
                    });
                    state.host_state.borrow_mut().desired.dirty = true;
                }
            }
            river_window_v1::Event::PointerResizeRequested { edges, .. } => {
                if let Some(w) = state.host_state.borrow().desired.windows.get(&win_id) {
                    let edge_bits = match edges {
                        WEnum::Value(e) => e.bits(),
                        WEnum::Unknown(raw) => raw,
                    };
                    state.pointer_op = Some(ActivePointerOp {
                        win_id,
                        kind: PointerOpKind::Resize {
                            start_rect: w.frame,
                            edges: edge_bits,
                        },
                        started: false,
                        ending: false,
                    });
                    state.host_state.borrow_mut().desired.dirty = true;
                }
            }
            _ => {}
        }
    }
}

impl Dispatch<river_node_v1::RiverNodeV1, u32> for RiverAppState {
    fn event(
        _: &mut Self,
        _: &river_node_v1::RiverNodeV1,
        _: river_node_v1::Event,
        _: &u32,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<river_output_v1::RiverOutputV1, ()> for RiverAppState {
    fn event(
        state: &mut Self,
        proxy: &river_output_v1::RiverOutputV1,
        event: river_output_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        let Some(oid) = state
            .outputs
            .iter()
            .find(|(_, o)| o.river_output == *proxy)
            .map(|(&id, _)| id)
        else {
            return;
        };
        match event {
            river_output_v1::Event::Removed => {
                if let Some(o) = state.outputs.remove(&oid) {
                    if let Some(lo) = o.layer_output {
                        lo.destroy();
                    }
                    o.river_output.destroy();
                }
                state.queued_events.push(QueuedJsEvent::ScreensChanged);
            }
            river_output_v1::Event::WlOutput { name } => {
                if let Some(o) = state.outputs.get_mut(&oid) {
                    o.wl_output_name = Some(name);
                    if let Some(conn) = state.wl_output_names.get(&name) {
                        o.connector_name = conn.clone();
                    }
                }
            }
            river_output_v1::Event::Position { x, y } => {
                if let Some(o) = state.outputs.get_mut(&oid) {
                    o.bounds.x = x as f64;
                    o.bounds.y = y as f64;
                    o.work_area.x = x as f64;
                    o.work_area.y = y as f64;
                }
                state.queued_events.push(QueuedJsEvent::ScreensChanged);
            }
            river_output_v1::Event::Dimensions { width, height } => {
                if let Some(o) = state.outputs.get_mut(&oid) {
                    o.bounds.width = width as f64;
                    o.bounds.height = height as f64;
                    o.work_area.width = width as f64;
                    o.work_area.height = height as f64;
                }
                state.queued_events.push(QueuedJsEvent::ScreensChanged);
            }
            _ => {}
        }
    }
}

impl Dispatch<river_seat_v1::RiverSeatV1, ()> for RiverAppState {
    fn event(
        state: &mut Self,
        proxy: &river_seat_v1::RiverSeatV1,
        event: river_seat_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        match event {
            river_seat_v1::Event::Removed => {
                if let Some(idx) = state.seats.iter().position(|s| s.seat == *proxy) {
                    let removed = state.seats.remove(idx);
                    if let Some(ls) = removed.layer_seat {
                        ls.destroy();
                    }
                    removed.seat.destroy();
                }
            }
            river_seat_v1::Event::WindowInteraction { window } => {
                if let Some(win_id) = state
                    .windows
                    .iter()
                    .find(|(_, h)| h.win == window)
                    .map(|(&id, _)| id)
                {
                    let changed = state.host_state.borrow().desired.focused_window != Some(win_id);
                    if changed {
                        state.host_state.borrow_mut().desired.focus_window(win_id);
                        state
                            .queued_events
                            .push(QueuedJsEvent::WindowFocused(win_id));
                        let app = state
                            .host_state
                            .borrow()
                            .desired
                            .windows
                            .get(&win_id)
                            .map(|w| w.app_id.clone())
                            .unwrap_or_default();
                        if !app.is_empty() && state.last_focused_app.as_deref() != Some(app.as_str())
                        {
                            state.last_focused_app = Some(app.clone());
                            state.queued_events.push(QueuedJsEvent::AppActivated(app));
                        }
                    }
                }
            }
            river_seat_v1::Event::OpDelta { dx, dy } => {
                if let Some(op) = &state.pointer_op {
                    let next_rect = match op.kind {
                        PointerOpKind::Move { start_rect } => Rect::new(
                            start_rect.x + dx as f64,
                            start_rect.y + dy as f64,
                            start_rect.width,
                            start_rect.height,
                        ),
                        PointerOpKind::Resize { start_rect, edges } => {
                            let mut r = start_rect;
                            let top = (edges & river_window_v1::Edges::Top.bits()) != 0;
                            let bottom = (edges & river_window_v1::Edges::Bottom.bits()) != 0;
                            let left = (edges & river_window_v1::Edges::Left.bits()) != 0;
                            let right = (edges & river_window_v1::Edges::Right.bits()) != 0;
                            if right {
                                r.width = (start_rect.width + dx as f64).max(120.0);
                            } else if left {
                                let nw = (start_rect.width - dx as f64).max(120.0);
                                r.x = start_rect.x + (start_rect.width - nw);
                                r.width = nw;
                            }
                            if bottom {
                                r.height = (start_rect.height + dy as f64).max(80.0);
                            } else if top {
                                let nh = (start_rect.height - dy as f64).max(80.0);
                                r.y = start_rect.y + (start_rect.height - nh);
                                r.height = nh;
                            }
                            r
                        }
                    };
                    state
                        .host_state
                        .borrow_mut()
                        .desired
                        .set_window_frame(op.win_id, next_rect);
                }
            }
            river_seat_v1::Event::OpRelease => {
                if let Some(op) = state.pointer_op.as_mut() {
                    op.ending = true;
                    state.host_state.borrow_mut().desired.dirty = true;
                }
            }
            _ => {}
        }
    }
}

impl Dispatch<river_layer_shell_v1::RiverLayerShellV1, ()> for RiverAppState {
    fn event(
        _: &mut Self,
        _: &river_layer_shell_v1::RiverLayerShellV1,
        _: river_layer_shell_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<river_layer_shell_output_v1::RiverLayerShellOutputV1, u32> for RiverAppState {
    fn event(
        state: &mut Self,
        _: &river_layer_shell_output_v1::RiverLayerShellOutputV1,
        event: river_layer_shell_output_v1::Event,
        &oid: &u32,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        if let river_layer_shell_output_v1::Event::NonExclusiveArea {
            x,
            y,
            width,
            height,
        } = event
            && let Some(o) = state.outputs.get_mut(&oid)
        {
            o.work_area = Rect::new(x as f64, y as f64, width as f64, height as f64);
            state.queued_events.push(QueuedJsEvent::ScreensChanged);
        }
    }
}

impl Dispatch<river_layer_shell_seat_v1::RiverLayerShellSeatV1, usize> for RiverAppState {
    fn event(
        state: &mut Self,
        _: &river_layer_shell_seat_v1::RiverLayerShellSeatV1,
        event: river_layer_shell_seat_v1::Event,
        &seat_idx: &usize,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        if let Some(seat) = state.seats.get_mut(seat_idx) {
            match event {
                river_layer_shell_seat_v1::Event::FocusExclusive => {
                    seat.layer_exclusive_focus = true;
                }
                river_layer_shell_seat_v1::Event::FocusNonExclusive
                | river_layer_shell_seat_v1::Event::FocusNone => {
                    seat.layer_exclusive_focus = false;
                    // Force re-commit of focused window on next manage pass
                    state.last_committed_focus = None;
                }
            }
        }
    }
}

impl Dispatch<river_xkb_bindings_v1::RiverXkbBindingsV1, ()> for RiverAppState {
    fn event(
        _: &mut Self,
        _: &river_xkb_bindings_v1::RiverXkbBindingsV1,
        _: river_xkb_bindings_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<river_xkb_binding_v1::RiverXkbBindingV1, u32> for RiverAppState {
    fn event(
        state: &mut Self,
        _: &river_xkb_binding_v1::RiverXkbBindingV1,
        event: river_xkb_binding_v1::Event,
        &binding_id: &u32,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        if let river_xkb_binding_v1::Event::Pressed = event {
            state
                .queued_events
                .push(QueuedJsEvent::KeyPressed(binding_id));
        }
    }
}

impl Dispatch<wl_surface::WlSurface, u32> for RiverAppState {
    fn event(
        _: &mut Self,
        _: &wl_surface::WlSurface,
        _: wl_surface::Event,
        _: &u32,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<wl_shm_pool::WlShmPool, ()> for RiverAppState {
    fn event(
        _: &mut Self,
        _: &wl_shm_pool::WlShmPool,
        _: wl_shm_pool::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<wl_buffer::WlBuffer, ()> for RiverAppState {
    fn event(
        _: &mut Self,
        buffer: &wl_buffer::WlBuffer,
        event: wl_buffer::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
        if let wl_buffer::Event::Release = event {
            buffer.destroy();
        }
    }
}

impl Dispatch<wl_region::WlRegion, ()> for RiverAppState {
    fn event(
        _: &mut Self,
        _: &wl_region::WlRegion,
        _: wl_region::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<zwlr_layer_surface_v1::ZwlrLayerSurfaceV1, u32> for RiverAppState {
    fn event(
        state: &mut Self,
        proxy: &zwlr_layer_surface_v1::ZwlrLayerSurfaceV1,
        event: zwlr_layer_surface_v1::Event,
        &modal_id: &u32,
        _: &Connection,
        qh: &QueueHandle<Self>,
    ) {
        match event {
            zwlr_layer_surface_v1::Event::Configure {
                serial,
                width,
                height,
            } => {
                proxy.ack_configure(serial);
                if modal_id == DRAG_GHOST_SURFACE_ID {
                    let should_render = if let Some(gs) = state.drag_ghost_surface.as_mut() {
                        gs.configured = true;
                        gs.needs_render
                    } else {
                        false
                    };
                    if should_render {
                        state.render_drag_ghost_surface(qh);
                    }
                    return;
                }
                if (modal_id & BG_SURFACE_ID_BASE) != 0 {
                    let oid = modal_id & !BG_SURFACE_ID_BASE;
                    if let Some(bg) = state.bg_surfaces.get_mut(&oid) {
                        bg.configured = true;
                        if width > 0 {
                            bg.width = width;
                        }
                        if height > 0 {
                            bg.height = height;
                        }
                    }
                    let raw = state.host_state.borrow().live_hud_json.clone();
                    let parsed: Option<LiveHudSnapshot> = serde_json::from_str(&raw).ok();
                    let fkey = parsed
                        .as_ref()
                        .map(|s| s.frames_render_key())
                        .unwrap_or_default();
                    state.render_desktop_bg(oid, parsed.as_ref(), &fkey, qh);
                    return;
                }
                if (modal_id & BAR_SURFACE_ID_BASE) != 0 {
                    let oid = modal_id & !BAR_SURFACE_ID_BASE;
                    if let Some(bar) = state.bar_surfaces.get_mut(&oid) {
                        bar.configured = true;
                        if width > 0 {
                            bar.width = width;
                        }
                    }
                    let raw = state.host_state.borrow().live_hud_json.clone();
                    let parsed: Option<LiveHudSnapshot> = serde_json::from_str(&raw).ok();
                    let bkey = parsed
                        .as_ref()
                        .map(|s| s.bar_render_key())
                        .unwrap_or_default();
                    state.render_top_bar(oid, parsed.as_ref(), &bkey, clock_minute_bucket(), qh);
                    return;
                }
                if (modal_id & HEADER_BAR_SURFACE_ID_BASE) != 0 {
                    let oid = modal_id & !HEADER_BAR_SURFACE_ID_BASE;
                    if let Some(bar) = state.header_bar_surfaces.get_mut(&oid) {
                        bar.configured = true;
                        if width > 0 {
                            bar.width = width;
                        }
                    }
                    let raw = state.host_state.borrow().live_hud_json.clone();
                    let parsed: Option<LiveHudSnapshot> = serde_json::from_str(&raw).ok();
                    let hkey = parsed
                        .as_ref()
                        .map(|s| s.header_bar_render_key())
                        .unwrap_or_default();
                    if !hkey.is_empty() {
                        state.render_header_top_bar(oid, parsed.as_ref(), &hkey, qh);
                    }
                    return;
                }
                if (modal_id & HEADER_BAND_SURFACE_ID_BASE) != 0 {
                    let oid = modal_id & !HEADER_BAND_SURFACE_ID_BASE;
                    if let Some(band) = state.header_band_surfaces.get_mut(&oid) {
                        band.configured = true;
                        if width > 0 {
                            band.width = width;
                        }
                    }
                    let raw = state.host_state.borrow().live_hud_json.clone();
                    let parsed: Option<LiveHudSnapshot> = serde_json::from_str(&raw).ok();
                    let bkey = parsed
                        .as_ref()
                        .map(|s| s.header_band_render_key())
                        .unwrap_or_default();
                    if !bkey.is_empty() {
                        state.render_header_band(oid, parsed.as_ref(), &bkey, qh);
                    }
                    return;
                }
                if let Some(ms) = state.modal_surfaces.get_mut(&modal_id) {
                    ms.configured = true;
                }
                state.render_modal_surface(modal_id, qh);
            }
            zwlr_layer_surface_v1::Event::Closed => {
                if (modal_id & BG_SURFACE_ID_BASE) != 0 {
                    let oid = modal_id & !BG_SURFACE_ID_BASE;
                    if let Some(bg) = state.bg_surfaces.remove(&oid) {
                        if let Some(buf) = bg.active_buffer {
                            buf.destroy();
                        }
                        if let Some(fs) = bg.fractional_scale {
                            fs.destroy();
                        }
                        if let Some(vp) = bg.viewport {
                            vp.destroy();
                        }
                        bg.layer_surface.destroy();
                        bg.surface.destroy();
                    }
                    return;
                }
                if (modal_id & BAR_SURFACE_ID_BASE) != 0 {
                    let oid = modal_id & !BAR_SURFACE_ID_BASE;
                    if let Some(bar) = state.bar_surfaces.remove(&oid) {
                        if let Some(buf) = bar.active_buffer {
                            buf.destroy();
                        }
                        if let Some(fs) = bar.fractional_scale {
                            fs.destroy();
                        }
                        if let Some(vp) = bar.viewport {
                            vp.destroy();
                        }
                        bar.layer_surface.destroy();
                        bar.surface.destroy();
                    }
                    return;
                }
                if (modal_id & HEADER_BAR_SURFACE_ID_BASE) != 0 {
                    let oid = modal_id & !HEADER_BAR_SURFACE_ID_BASE;
                    if let Some(bar) = state.header_bar_surfaces.remove(&oid) {
                        if let Some(buf) = bar.active_buffer {
                            buf.destroy();
                        }
                        if let Some(fs) = bar.fractional_scale {
                            fs.destroy();
                        }
                        if let Some(vp) = bar.viewport {
                            vp.destroy();
                        }
                        bar.layer_surface.destroy();
                        bar.surface.destroy();
                    }
                    return;
                }
                if let Some(ms) = state.modal_surfaces.remove(&modal_id) {
                    if let Some(buf) = ms.active_buffer {
                        buf.destroy();
                    }
                    if let Some(fs) = ms.fractional_scale {
                        fs.destroy();
                    }
                    if let Some(vp) = ms.viewport {
                        vp.destroy();
                    }
                    ms.layer_surface.destroy();
                    ms.surface.destroy();
                }
                if state.focused_modal_id == Some(modal_id) {
                    state.focused_modal_id = None;
                }
                state.host_state.borrow_mut().modals.close(modal_id);
            }
            _ => {}
        }
    }
}

impl Dispatch<wl_seat::WlSeat, ()> for RiverAppState {
    fn event(
        state: &mut Self,
        seat: &wl_seat::WlSeat,
        event: wl_seat::Event,
        _: &(),
        _: &Connection,
        qh: &QueueHandle<Self>,
    ) {
        if let wl_seat::Event::Capabilities {
            capabilities: WEnum::Value(caps),
        } = event
        {
            if caps.contains(wl_seat::Capability::Keyboard) {
                if state.wl_keyboard.is_none() {
                    state.wl_keyboard = Some(seat.get_keyboard(qh, ()));
                }
            } else if let Some(kb) = state.wl_keyboard.take() {
                kb.release();
            }
            if caps.contains(wl_seat::Capability::Pointer) {
                if state.wl_pointer.is_none() {
                    state.wl_pointer = Some(seat.get_pointer(qh, ()));
                }
            } else if let Some(ptr) = state.wl_pointer.take() {
                ptr.release();
            }
        }
    }
}

impl RiverAppState {
    fn rerender_hud_surface(&mut self, kind: HudHitSurface, oid: u32, qh: &QueueHandle<Self>) {
        let raw_json = self.host_state.borrow().live_hud_json.clone();
        let parsed: Option<LiveHudSnapshot> = serde_json::from_str(&raw_json).ok();
        match kind {
            HudHitSurface::Bg => {}
            HudHitSurface::Bar => {
                let min_bucket = clock_minute_bucket();
                let key = parsed
                    .as_ref()
                    .map(|s| s.bar_render_key())
                    .unwrap_or_default();
                self.render_top_bar(oid, parsed.as_ref(), &key, min_bucket, qh);
            }
            HudHitSurface::HeaderBar => {
                let key = parsed
                    .as_ref()
                    .map(|s| s.header_bar_render_key())
                    .unwrap_or_default();
                self.render_header_top_bar(oid, parsed.as_ref(), &key, qh);
            }
            HudHitSurface::HeaderBand => {
                let key = parsed
                    .as_ref()
                    .map(|s| s.header_band_render_key())
                    .unwrap_or_default();
                self.render_header_band(oid, parsed.as_ref(), &key, qh);
            }
        }
    }
}

impl Dispatch<wl_pointer::WlPointer, ()> for RiverAppState {
    fn event(
        state: &mut Self,
        _: &wl_pointer::WlPointer,
        event: wl_pointer::Event,
        _: &(),
        _: &Connection,
        qh: &QueueHandle<Self>,
    ) {
        match event {
            wl_pointer::Event::Enter {
                surface,
                surface_x,
                surface_y,
                ..
            } => {
                let found = state
                    .bar_surfaces
                    .iter()
                    .find(|(_, s)| s.surface == surface)
                    .map(|(&oid, _)| (HudHitSurface::Bar, oid))
                    .or_else(|| {
                        state
                            .header_bar_surfaces
                            .iter()
                            .find(|(_, s)| s.surface == surface)
                            .map(|(&oid, _)| (HudHitSurface::HeaderBar, oid))
                    })
                    .or_else(|| {
                        state
                            .header_band_surfaces
                            .iter()
                            .find(|(_, s)| s.surface == surface)
                            .map(|(&oid, _)| (HudHitSurface::HeaderBand, oid))
                    })
                    .or_else(|| {
                        state
                            .bg_surfaces
                            .iter()
                            .find(|(_, s)| s.surface == surface)
                            .map(|(&oid, _)| (HudHitSurface::Bg, oid))
                    });
                state.pointer_hud_surface = found;
                state.pointer_x = surface_x as f32;
                state.pointer_y = surface_y as f32;
                if let Some(ref mut drag) = state.pending_hud_drag {
                    if let Some((kind, oid)) = found {
                        drag.surface = kind;
                        drag.output_id = oid;
                    }
                    return;
                }
                if let Some((kind, oid)) = found
                    && kind != HudHitSurface::Bg
                {
                    let next = state
                        .bar_renderer
                        .resolve_hovered_tab(kind, state.pointer_x, state.pointer_y);
                    if state.bar_renderer.set_hovered_tab(next) {
                        state.rerender_hud_surface(kind, oid, qh);
                    }
                }
            }
            wl_pointer::Event::Motion {
                surface_x,
                surface_y,
                ..
            } => {
                state.pointer_x = surface_x as f32;
                state.pointer_y = surface_y as f32;
                if let Some(ref mut drag) = state.pending_hud_drag {
                    if !drag.dragging {
                        let dx = state.pointer_x - drag.start_x;
                        let dy = state.pointer_y - drag.start_y;
                        if (dx * dx + dy * dy).sqrt() >= 5.0 {
                            drag.dragging = true;
                        }
                    }
                    if drag.dragging {
                        let out_id = drag.output_id;
                        let surf = drag.surface;
                        let label = drag.label.clone();
                        let is_notion = drag.is_notion;
                        let out_h = state
                            .bg_surfaces
                            .get(&out_id)
                            .map(|s| s.height as f32)
                            .or_else(|| state.outputs.get(&out_id).map(|o| o.bounds.height as f32))
                            .unwrap_or(0.0);
                        let bar_y = state
                            .bar_surfaces
                            .get(&out_id)
                            .map(|s| {
                                if s.anchored_bottom {
                                    (out_h - s.height as f32).max(0.0)
                                } else {
                                    0.0
                                }
                            })
                            .unwrap_or(0.0);
                        let band_y = state
                            .header_bar_surfaces
                            .get(&out_id)
                            .map(|s| s.height as f32)
                            .unwrap_or(18.0);
                        let (ox, oy) = match surf {
                            HudHitSurface::Bg => (state.pointer_x, state.pointer_y),
                            HudHitSurface::Bar => (state.pointer_x, bar_y + state.pointer_y),
                            HudHitSurface::HeaderBar => (state.pointer_x, state.pointer_y),
                            HudHitSurface::HeaderBand => (state.pointer_x, band_y + state.pointer_y),
                        };
                        let force_float = (state.keyboard_mods & (1 | 8)) != 0;
                        let ghost_text = if force_float {
                            format!("⧉ {label}")
                        } else {
                            label
                        };
                        state.update_drag_ghost(
                            out_id,
                            &ghost_text,
                            is_notion,
                            (ox + 12.0).round() as i32,
                            (oy + 16.0).round() as i32,
                            qh,
                        );
                    }
                    return;
                }
                if let Some((kind, oid)) = state.pointer_hud_surface
                    && kind != HudHitSurface::Bg
                {
                    let next = state
                        .bar_renderer
                        .resolve_hovered_tab(kind, state.pointer_x, state.pointer_y);
                    if state.bar_renderer.set_hovered_tab(next) {
                        state.rerender_hud_surface(kind, oid, qh);
                    }
                }
            }
            wl_pointer::Event::Leave { .. } => {
                let prev = state.pointer_hud_surface.take();
                if state.bar_renderer.set_hovered_tab(None)
                    && let Some((kind, oid)) = prev
                {
                    state.rerender_hud_surface(kind, oid, qh);
                }
            }
            wl_pointer::Event::Button {
                button,
                state: WEnum::Value(wl_pointer::ButtonState::Pressed),
                ..
            } => {
                let Some((kind, oid)) = state.pointer_hud_surface else {
                    return;
                };
                let screen = state
                    .outputs
                    .get(&oid)
                    .map(|o| o.connector_name.clone())
                    .unwrap_or_default();
                const BTN_LEFT: u32 = 272;
                const BTN_RIGHT: u32 = 273;
                if button == BTN_LEFT {
                    if let Some(hit) = state
                        .bar_renderer
                        .hit_test(kind, state.pointer_x, state.pointer_y)
                        .cloned()
                    {
                        match hit.target {
                            HudHitTarget::Ws { .. }
                            | HudHitTarget::Badge { .. }
                            | HudHitTarget::Panel { .. } => {
                                if let Some(json) =
                                    TopBarRenderer::hit_to_click_json(&screen, &hit.target)
                                {
                                    state.queued_events.push(QueuedJsEvent::HudClick(json));
                                    state.request_manage_dirty_if_needed();
                                }
                            }
                            HudHitTarget::Tab { .. } | HudHitTarget::Title => {
                                let fallback =
                                    TopBarRenderer::hit_to_click_json(&screen, &hit.target);
                                let raw = state.host_state.borrow().live_hud_json.clone();
                                let snap: Option<LiveHudSnapshot> =
                                    serde_json::from_str(&raw).ok();
                                let is_empty_tile_frame = match (&hit.target, snap.as_ref()) {
                                    (
                                        HudHitTarget::Tab {
                                            layer,
                                            frame_id: Some(fid),
                                            ..
                                        },
                                        Some(s),
                                    ) if *layer == "tile" => s
                                        .frames
                                        .iter()
                                        .find(|f| f.id == *fid)
                                        .is_some_and(|f| f.tabs.is_empty()),
                                    _ => false,
                                };
                                if is_empty_tile_frame {
                                    if let Some(json) = fallback {
                                        state.queued_events.push(QueuedJsEvent::HudClick(json));
                                        state.request_manage_dirty_if_needed();
                                    }
                                    return;
                                }
                                let is_notion = snap.as_ref().is_some_and(|s| s.is_notion());
                                let label = snap
                                    .as_ref()
                                    .and_then(|s| match &hit.target {
                                        HudHitTarget::Title => {
                                            let t = s.title().trim();
                                            if t.is_empty() { None } else { Some(t.to_string()) }
                                        }
                                        HudHitTarget::Tab {
                                            layer,
                                            frame_id,
                                            window_hash,
                                            tab_index,
                                        } => {
                                            if *layer == "tile" {
                                                if let Some(fid) = frame_id {
                                                    if let Some(f) =
                                                        s.frames.iter().find(|f| f.id == *fid)
                                                    {
                                                        return f
                                                            .tabs
                                                            .get(*tab_index)
                                                            .cloned()
                                                            .or_else(|| f.tabs.get(f.active_tab).cloned());
                                                    }
                                                }
                                            }
                                            if let Some(ref ht) = s.header_tabs {
                                                if (frame_id.is_some() && ht.frame_id == *frame_id)
                                                    || (window_hash.is_some()
                                                        && ht.window_hash == *window_hash)
                                                {
                                                    if let Some(t) = ht.tabs.get(*tab_index) {
                                                        return Some(t.clone());
                                                    }
                                                }
                                            }
                                            for fb in &s.floating_bars {
                                                if (frame_id.is_some() && fb.frame_id == *frame_id)
                                                    || (window_hash.is_some()
                                                        && fb.window_hash == *window_hash)
                                                {
                                                    if let Some(t) = fb.tabs.get(*tab_index) {
                                                        return Some(t.clone());
                                                    }
                                                }
                                            }
                                            None
                                        }
                                        _ => None,
                                    })
                                    .filter(|l| !l.trim().is_empty())
                                    .unwrap_or_else(|| "Window".to_string());
                                state.pending_hud_drag = Some(PendingHudDrag {
                                    surface: kind,
                                    output_id: oid,
                                    screen,
                                    start_x: state.pointer_x,
                                    start_y: state.pointer_y,
                                    source: hit.target,
                                    fallback_click_json: fallback,
                                    label,
                                    is_notion,
                                    dragging: false,
                                });
                            }
                        }
                    }
                } else if button == BTN_RIGHT {
                    let stack = state
                        .bar_renderer
                        .hit_stack_tabs(kind, state.pointer_x, state.pointer_y);
                    if let Some(json) = TopBarRenderer::stack_to_click_json(&screen, &stack) {
                        state.queued_events.push(QueuedJsEvent::HudClick(json));
                        state.request_manage_dirty_if_needed();
                    }
                }
            }
            wl_pointer::Event::Button {
                button,
                state: WEnum::Value(wl_pointer::ButtonState::Released),
                ..
            } => {
                const BTN_LEFT: u32 = 272;
                if button != BTN_LEFT {
                    return;
                }
                let Some(drag) = state.pending_hud_drag.take() else {
                    return;
                };
                state.hide_drag_ghost();
                if !drag.dragging {
                    if let Some(json) = drag.fallback_click_json {
                        state.queued_events.push(QueuedJsEvent::HudClick(json));
                        state.request_manage_dirty_if_needed();
                    }
                    return;
                }
                // Convert grabbed-surface logical coords to output-local logical coords.
                let out_h = state
                    .bg_surfaces
                    .get(&drag.output_id)
                    .map(|s| s.height as f32)
                    .or_else(|| state.outputs.get(&drag.output_id).map(|o| o.bounds.height as f32))
                    .unwrap_or(0.0);
                let out_w = state
                    .bg_surfaces
                    .get(&drag.output_id)
                    .map(|s| s.width as f32)
                    .or_else(|| state.outputs.get(&drag.output_id).map(|o| o.bounds.width as f32))
                    .unwrap_or(0.0);
                let bar_y = state
                    .bar_surfaces
                    .get(&drag.output_id)
                    .map(|s| {
                        if s.anchored_bottom {
                            (out_h - s.height as f32).max(0.0)
                        } else {
                            0.0
                        }
                    })
                    .unwrap_or(0.0);
                let band_y = state
                    .header_bar_surfaces
                    .get(&drag.output_id)
                    .map(|s| s.height as f32)
                    .unwrap_or(18.0);
                let (ox, oy) = match drag.surface {
                    HudHitSurface::Bg => (state.pointer_x, state.pointer_y),
                    HudHitSurface::Bar => (state.pointer_x, bar_y + state.pointer_y),
                    HudHitSurface::HeaderBar => (state.pointer_x, state.pointer_y),
                    HudHitSurface::HeaderBand => (state.pointer_x, band_y + state.pointer_y),
                };

                // Shift (1) or Alt (8) in river_seat_v1 modifiers forces float-at-point
                let force_float = (state.keyboard_mods & (1 | 8)) != 0;

                // Check bar surfaces first (unless force_float, which always targets the screen point)
                let mut dst: Option<serde_json::Value> = None;
                if !force_float {
                    if let Some(hs) = state.header_bar_surfaces.get(&drag.output_id)
                        && hs.configured
                        && oy >= 0.0
                        && oy <= hs.height as f32
                        && let Some(hit) = state.bar_renderer.hit_test(HudHitSurface::HeaderBar, ox, oy)
                    {
                        dst = TopBarRenderer::target_to_drop_json(&hit.target);
                    }
                    if dst.is_none()
                        && let Some(bs) = state.header_band_surfaces.get(&drag.output_id)
                        && bs.configured
                        && oy >= band_y
                        && oy <= band_y + bs.height as f32
                        && let Some(hit) = state
                            .bar_renderer
                            .hit_test(HudHitSurface::HeaderBand, ox, oy - band_y)
                    {
                        dst = TopBarRenderer::target_to_drop_json(&hit.target);
                    }
                    if dst.is_none()
                        && let Some(bs) = state.bar_surfaces.get(&drag.output_id)
                        && bs.configured
                        && oy >= bar_y
                        && oy <= bar_y + bs.height as f32
                        && let Some(hit) = state
                            .bar_renderer
                            .hit_test(HudHitSurface::Bar, ox, oy - bar_y)
                    {
                        dst = TopBarRenderer::target_to_drop_json(&hit.target);
                    }
                }
                if dst.is_none() {
                    let norm_pt = if out_w > 0.0 && out_h > 0.0 {
                        Some(((ox / out_w).clamp(0.0, 1.0), (oy / out_h).clamp(0.0, 1.0)))
                    } else {
                        None
                    };
                    if !force_float
                        && let Some(hit) = state.bar_renderer.hit_test(HudHitSurface::Bg, ox, oy)
                        && let Some(mut val) = TopBarRenderer::target_to_drop_json(&hit.target)
                    {
                        if let Some((nx, ny)) = norm_pt {
                            val["nx"] = serde_json::json!(nx);
                            val["ny"] = serde_json::json!(ny);
                        }
                        dst = Some(val);
                    }
                    if dst.is_none()
                        && let Some((nx, ny)) = norm_pt
                    {
                        dst = Some(serde_json::json!({
                            "kind": "point",
                            "nx": nx,
                            "ny": ny,
                        }));
                    }
                }

                if let Some(dst_val) = dst
                    && let Some(json) = TopBarRenderer::build_tab_move_json(
                        &drag.screen,
                        &drag.source,
                        dst_val,
                        force_float,
                    )
                {
                    state.queued_events.push(QueuedJsEvent::HudClick(json));
                    state.request_manage_dirty_if_needed();
                }
            }
            _ => {}
        }
    }
}

impl Dispatch<wl_keyboard::WlKeyboard, ()> for RiverAppState {
    fn event(
        state: &mut Self,
        _: &wl_keyboard::WlKeyboard,
        event: wl_keyboard::Event,
        _: &(),
        _: &Connection,
        qh: &QueueHandle<Self>,
    ) {
        match event {
            wl_keyboard::Event::Enter { surface, .. } => {
                state.focused_modal_id = state
                    .modal_surfaces
                    .iter()
                    .find(|(_, ms)| ms.surface == surface)
                    .map(|(&id, _)| id);
            }
            wl_keyboard::Event::Leave { .. } => {
                state.focused_modal_id = None;
                state.held_key = None;
                state.keyboard_mods = 0;
            }
            wl_keyboard::Event::RepeatInfo { rate, delay } => {
                state.repeat_rate = rate;
                state.repeat_delay = delay.max(50);
            }
            wl_keyboard::Event::Modifiers { mods_depressed, .. } => {
                state.keyboard_mods = xkb_mods_to_river_mods(mods_depressed);
            }
            wl_keyboard::Event::Key {
                serial,
                key,
                state: WEnum::Value(wl_keyboard::KeyState::Pressed),
                ..
            } => {
                // Arm client-side repeat for non-modifier keys while input modal is focused
                if state.repeat_rate > 0
                    && !matches!(key, 29 | 42 | 54 | 56 | 97 | 100 | 125 | 126)
                {
                    state.held_key = Some(HeldKey {
                        keycode: key,
                        next_repeat: Instant::now()
                            + Duration::from_millis(state.repeat_delay.max(50) as u64),
                    });
                }
                state.handle_modal_key_press(serial, key, qh);
            }
            wl_keyboard::Event::Key {
                key,
                state: WEnum::Value(wl_keyboard::KeyState::Released),
                ..
            } => {
                if state
                    .held_key
                    .as_ref()
                    .map(|h| h.keycode == key)
                    .unwrap_or(false)
                {
                    state.held_key = None;
                }
            }
            _ => {}
        }
    }
}

impl Dispatch<wp_viewporter::WpViewporter, ()> for RiverAppState {
    fn event(
        _: &mut Self,
        _: &wp_viewporter::WpViewporter,
        _: wp_viewporter::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<wp_viewport::WpViewport, ()> for RiverAppState {
    fn event(
        _: &mut Self,
        _: &wp_viewport::WpViewport,
        _: wp_viewport::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<wp_fractional_scale_manager_v1::WpFractionalScaleManagerV1, ()> for RiverAppState {
    fn event(
        _: &mut Self,
        _: &wp_fractional_scale_manager_v1::WpFractionalScaleManagerV1,
        _: wp_fractional_scale_manager_v1::Event,
        _: &(),
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}

impl Dispatch<wp_fractional_scale_v1::WpFractionalScaleV1, u32> for RiverAppState {
    fn event(
        state: &mut Self,
        _: &wp_fractional_scale_v1::WpFractionalScaleV1,
        event: wp_fractional_scale_v1::Event,
        &modal_id: &u32,
        _: &Connection,
        qh: &QueueHandle<Self>,
    ) {
        if let wp_fractional_scale_v1::Event::PreferredScale { scale } = event {
            let next_scale = (scale as f32 / 120.0).max(1.0);
            if (modal_id & BG_SURFACE_ID_BASE) != 0 {
                let oid = modal_id & !BG_SURFACE_ID_BASE;
                let should_redraw = if let Some(bg) = state.bg_surfaces.get_mut(&oid) {
                    if (bg.scale - next_scale).abs() > 0.01 {
                        bg.scale = next_scale;
                        bg.configured
                    } else {
                        false
                    }
                } else {
                    false
                };
                if should_redraw {
                    let raw = state.host_state.borrow().live_hud_json.clone();
                    let parsed: Option<LiveHudSnapshot> = serde_json::from_str(&raw).ok();
                    let fkey = parsed
                        .as_ref()
                        .map(|s| s.frames_render_key())
                        .unwrap_or_default();
                    state.render_desktop_bg(oid, parsed.as_ref(), &fkey, qh);
                }
                return;
            }
            if (modal_id & BAR_SURFACE_ID_BASE) != 0 {
                let oid = modal_id & !BAR_SURFACE_ID_BASE;
                let should_redraw = if let Some(bar) = state.bar_surfaces.get_mut(&oid) {
                    if (bar.scale - next_scale).abs() > 0.01 {
                        bar.scale = next_scale;
                        bar.configured
                    } else {
                        false
                    }
                } else {
                    false
                };
                if should_redraw {
                    let raw = state.host_state.borrow().live_hud_json.clone();
                    let parsed: Option<LiveHudSnapshot> = serde_json::from_str(&raw).ok();
                    let bkey = parsed
                        .as_ref()
                        .map(|s| s.bar_render_key())
                        .unwrap_or_default();
                    state.render_top_bar(oid, parsed.as_ref(), &bkey, clock_minute_bucket(), qh);
                }
                return;
            }
            if (modal_id & HEADER_BAR_SURFACE_ID_BASE) != 0 {
                let oid = modal_id & !HEADER_BAR_SURFACE_ID_BASE;
                let should_redraw = if let Some(bar) = state.header_bar_surfaces.get_mut(&oid) {
                    if (bar.scale - next_scale).abs() > 0.01 {
                        bar.scale = next_scale;
                        bar.configured
                    } else {
                        false
                    }
                } else {
                    false
                };
                if should_redraw {
                    let raw = state.host_state.borrow().live_hud_json.clone();
                    let parsed: Option<LiveHudSnapshot> = serde_json::from_str(&raw).ok();
                    let hkey = parsed
                        .as_ref()
                        .map(|s| s.header_bar_render_key())
                        .unwrap_or_default();
                    if !hkey.is_empty() {
                        state.render_header_top_bar(oid, parsed.as_ref(), &hkey, qh);
                    }
                }
                return;
            }
            let should_redraw = if let Some(ms) = state.modal_surfaces.get_mut(&modal_id) {
                if (ms.scale - next_scale).abs() > 0.01 {
                    ms.scale = next_scale;
                    ms.configured
                } else {
                    false
                }
            } else {
                false
            };
            if should_redraw {
                state.render_modal_surface(modal_id, qh);
            }
        }
    }
}
