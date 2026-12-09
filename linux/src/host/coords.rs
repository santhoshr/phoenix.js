//! Coordinate system conversions between River logical top-left space
//! and macOS Phoenix Cocoa bottom-left space.

use serde::{Deserialize, Serialize};

/// Any coordinate at or below this threshold is treated as Phoenix's off-screen
/// parking sentinel (`parkPoint` = -25000, `OFFSCREEN_ORIGIN` = -30000).
pub const OFFSCREEN_SENTINEL: f64 = -10000.0;

#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
pub struct Size {
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Rect {
    pub const fn new(x: f64, y: f64, width: f64, height: f64) -> Self {
        Self {
            x,
            y,
            width,
            height,
        }
    }

    pub fn center(&self) -> Point {
        Point {
            x: self.x + self.width * 0.5,
            y: self.y + self.height * 0.5,
        }
    }

    pub fn contains_point(&self, pt: Point) -> bool {
        pt.x >= self.x
            && pt.x < self.x + self.width
            && pt.y >= self.y
            && pt.y < self.y + self.height
    }

    pub fn is_offscreen_sentinel(&self) -> bool {
        self.x <= OFFSCREEN_SENTINEL || self.y <= OFFSCREEN_SENTINEL
    }
}

pub fn is_offscreen_point(x: f64, y: f64) -> bool {
    x <= OFFSCREEN_SENTINEL || y <= OFFSCREEN_SENTINEL
}

/// Convert a top-left (flipped / River logical) rect to macOS Cocoa bottom-left space
/// relative to the primary output's height.
pub fn flipped_to_cocoa(rect: Rect, primary_height: f64) -> Rect {
    Rect {
        x: rect.x,
        y: primary_height - (rect.y + rect.height),
        width: rect.width,
        height: rect.height,
    }
}

/// Convert a Cocoa bottom-left rect (e.g. `Modal.origin` + `Modal.frame()`) back to
/// top-left River global coordinates relative to the primary output's height.
pub fn cocoa_to_flipped(rect: Rect, primary_height: f64) -> Rect {
    Rect {
        x: rect.x,
        y: primary_height - (rect.y + rect.height),
        width: rect.width,
        height: rect.height,
    }
}
