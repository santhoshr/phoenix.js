import AppKit
import CoreGraphics
import Foundation

let topBarLogicalHeight: CGFloat = 18.0
let liveHudStorageKey = "hlwm_hud_live_v1"

struct LiveHudPad: Codable, Equatable {
    var top: Double = 0
    var right: Double = 0
    var bottom: Double = 0
    var left: Double = 0
}

struct LiveHudFrame: Codable, Equatable {
    var id: String
    var x: Double
    var y: Double
    var w: Double
    var h: Double
    var active: Bool
    var layout: String?
    var count: Int
    var title: String?
}

struct LiveHudWorkspace: Codable, Equatable {
    var index: Int
    var name: String?
    var count: Int?
    var active: Bool?
    var visible: Bool?

    var safeCount: Int { count ?? 0 }
    var isActive: Bool { active ?? false }
    var isVisible: Bool { visible ?? false }
}

struct LiveHudSnapshot: Codable, Equatable {
    var screen: String?
    var activeWsIndex: Int?
    var activeWsName: String?
    var activeTitle: String?
    var active_title: String?
    var gap: Double?
    var pad: LiveHudPad?
    var floating: Bool?
    var paused: Bool?
    var workspaces: [LiveHudWorkspace]?
    var frames: [LiveHudFrame]?
    var status: String?

    var resolvedTitle: String {
        if let t = activeTitle, !t.isEmpty { return t }
        if let t = active_title, !t.isEmpty { return t }
        return ""
    }

    var resolvedGap: Double {
        max(0.0, gap ?? 0.0)
    }

    var resolvedFrames: [LiveHudFrame] {
        frames ?? []
    }

    var resolvedWorkspaces: [LiveHudWorkspace] {
        workspaces ?? []
    }

    /// Key capturing ONLY frame layout + gap + active frame (excludes title/clock/tags).
    func framesRenderKey() -> String {
        var s = String(format: "g:%.1f|", resolvedGap)
        for f in resolvedFrames {
            s += String(
                format: "%@:%.4f,%.4f,%.4f,%.4f,%d,%d;",
                f.id, f.x, f.y, f.w, f.h, f.active ? 1 : 0, f.count
            )
        }
        return s
    }

    /// Key capturing ONLY top-bar content (tags + title + flags + minute bucket).
    func barRenderKey(minuteBucket: UInt64) -> String {
        var s = "m:\(minuteBucket)|t:\(resolvedTitle)|f:\((floating ?? false) ? 1 : 0)|p:\((paused ?? false) ? 1 : 0)|"
        for w in resolvedWorkspaces {
            s += "\(w.index):\(w.isActive ? 1 : 0):\(w.isVisible ? 1 : 0):\(w.safeCount);"
        }
        return s
    }
}

func clockMinuteBucket() -> UInt64 {
    UInt64(max(0, Int64(Date().timeIntervalSince1970))) / 60
}

func formatLocalClockParts() -> (String, String, String) {
    var now = time(nil)
    var tm = tm()
    guard localtime_r(&now, &tm) != nil else {
        return ("", "", "")
    }
    let hhmm = String(format: "%02d:%02d", tm.tm_hour, tm.tm_min)
    let midDate = String(format: ", %04d-%02d-", tm.tm_year + 1900, tm.tm_mon + 1)
    let dd = String(format: "%02d", tm.tm_mday)
    return (hhmm, midDate, dd)
}

extension NSColor {
    static func srgbHex(_ r: UInt8, _ g: UInt8, _ b: UInt8, _ a: UInt8 = 0xff) -> NSColor {
        NSColor(
            srgbRed: CGFloat(r) / 255.0,
            green: CGFloat(g) / 255.0,
            blue: CGFloat(b) / 255.0,
            alpha: CGFloat(a) / 255.0
        )
    }

    static let hlwmDesktopBg = NSColor.srgbHex(0x5a, 0x8e, 0x3a, 0xff)
    static let hlwmOuterActive = NSColor.srgbHex(0x22, 0x22, 0x22, 0xcc)
    static let hlwmInnerActive = NSColor.srgbHex(0x34, 0x5f, 0x0c, 0xaa)
    static let hlwmOuterNormal = NSColor.srgbHex(0x10, 0x10, 0x10, 0xcc)
    static let hlwmInnerNormal = NSColor.srgbHex(0x56, 0x56, 0x56, 0xaa)

    static let hlwmBarBg = NSColor.srgbHex(0x10, 0x10, 0x10, 0xff)
    static let hlwmTagActiveBg = NSColor.srgbHex(0x34, 0x5f, 0x0c, 0xff)
    static let hlwmTagVisibleBg = NSColor.srgbHex(0x9c, 0xa6, 0x68, 0xff)
    static let hlwmTagVisibleFg = NSColor.srgbHex(0x14, 0x14, 0x14, 0xff)
    static let hlwmTagOccupiedFg = NSColor.srgbHex(0xff, 0xff, 0xff, 0xff)
    static let hlwmTagEmptyFg = NSColor.srgbHex(0xab, 0xab, 0xab, 0xff)
    static let hlwmSepFg = NSColor.srgbHex(0x34, 0x5f, 0x0c, 0xff)
    static let hlwmTitleFg = NSColor.srgbHex(0xef, 0xef, 0xef, 0xff)
    static let hlwmDateMidFg = NSColor.srgbHex(0x90, 0x90, 0x90, 0xff)
}

extension NSScreen {
    /// Matches Phoenix.app's `-[NSScreen identifier]` in `NSScreen+PHExtension.m`.
    var phoenixIdentifier: String {
        guard let num = deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber else {
            return ""
        }
        let displayID = CGDirectDisplayID(num.uint32Value)
        guard let uuidRef = CGDisplayCreateUUIDFromDisplayID(displayID) else {
            return "\(displayID)"
        }
        let uuid = uuidRef.takeRetainedValue()
        if let str = CFUUIDCreateString(nil, uuid) as String? {
            return str
        }
        return "\(displayID)"
    }
}
