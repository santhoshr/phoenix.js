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
    var barTop: Double?
    var barBottom: Double?
    var headerTop: Double?
    var headerBottom: Double?

    var resolvedBarTop: CGFloat { CGFloat(max(0.0, (barTop ?? 0.0).rounded())) }
    var resolvedBarBottom: CGFloat { CGFloat(max(0.0, (barBottom ?? 0.0).rounded())) }
    var resolvedHeaderTop: CGFloat { CGFloat(max(0.0, (headerTop ?? 0.0).rounded())) }
    var resolvedHeaderBottom: CGFloat { CGFloat(max(0.0, (headerBottom ?? 0.0).rounded())) }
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
    var activeTab: Int?
    var tabs: [String]?
    var taggedTabs: [Bool]?
    var urgentTabs: [Bool]?
    var urgent: Bool?
    var topRow: Bool?

    var isTopRow: Bool { topRow ?? true }
}

struct LiveHudWorkspace: Codable, Equatable {
    var index: Int
    var name: String?
    var count: Int?
    var active: Bool?
    var visible: Bool?
    var urgent: Bool?

    var safeCount: Int { count ?? 0 }
    var isActive: Bool { active ?? false }
    var isVisible: Bool { visible ?? false }
    var isUrgent: Bool { urgent ?? false }
}

struct LiveHudHeaderTabs: Codable, Equatable {
    var label: String?
    var active: Bool?
    var activeTab: Int?
    var tabs: [String]?
    var taggedTabs: [Bool]?
    var urgentTabs: [Bool]?
    var pseudoTabs: [Bool]?
    var frameId: String?
    var windowHash: Int64?
    var layer: String?
}

struct LiveHudFloatingBar: Codable, Equatable {
    var label: String?
    var active: Bool?
    var activeTab: Int?
    var tabs: [String]?
    var taggedTabs: [Bool]?
    var urgentTabs: [Bool]?
    var pseudoTabs: [Bool]?
    var x: Double = 0
    var w: Double = 0
    var frameId: String?
    var windowHash: Int64?
}

struct LiveHudTitleBar: Codable, Equatable {
    var frameId: String
    var x: Double
    var y: Double
    var w: Double
    var h: Double
    var tileX: Double?
    var tileY: Double?
    var tileW: Double?
    var tileH: Double?
    var active: Bool?
    var activeTab: Int?
    var tabIndices: [Int]?
    var tabs: [String]?
    var taggedTabs: [Bool]?
    var urgentTabs: [Bool]?
    var pseudoTabs: [Bool]?

    var isActive: Bool { active ?? false }
    var resolvedTileX: Double { tileX ?? x }
    var resolvedTileY: Double { tileY ?? y }
    var resolvedTileW: Double { tileW ?? w }
    var resolvedTileH: Double { tileH ?? h }
}

struct LiveHudTheme: Codable, Equatable {
    var name: String?
    var desktopBg: String?
    var barBg: String?
    var tagActiveBg: String?
    var tagActiveFg: String?
    var tagUrgentBg: String?
    var tagVisibleBg: String?
    var tagVisibleFg: String?
    var tagOccupiedFg: String?
    var tagEmptyFg: String?
    var sepFg: String?
    var titleFg: String?
    var dateMidFg: String?
    var panelBtnBg: String?
    var panelBtnFg: String?
    var outerActive: String?
    var innerActive: String?
    var outerNormal: String?
    var innerNormal: String?
    var outerUrgent: String?
    var innerUrgent: String?
    var decActiveBg: String?
    var decActiveOuter: String?
    var decActiveFg: String?
    var decActTabBg: String?
    var decActTabOuter: String?
    var decActTabFg: String?
    var decNormalBg: String?
    var decNormalOuter: String?
    var decNormalFg: String?
    var decNormTabBg: String?
    var decUrgentBg: String?
    var decUrgentOuter: String?
    var decMarkDim: String?
    var frameBg: String?
    var activeHi: String?
    var activeMid: String?
    var activeLo: String?
    var activeFg: String?
    var normalHi: String?
    var normalMid: String?
    var normalLo: String?
    var tabActInactBg: String?
    var tabActInactHi: String?
    var tabActInactLo: String?
    var tabActInactFg: String?
    var tabUnfActBg: String?
    var tabUnfActHi: String?
    var tabUnfActLo: String?
    var tabUnfActFg: String?
    var tabUnfInactBg: String?
    var tabUnfInactHi: String?
    var tabUnfInactLo: String?
    var tabUnfInactFg: String?
    var tabEmptyActBg: String?
    var urgentTabSelBg: String?
    var urgentTabUnselBg: String?
    var urgentTabBorder: String?
}

struct LiveHudSnapshot: Codable, Equatable {
    var screen: String?
    var mode: String?
    var bgWallpaper: Bool?
    var themeName: String?
    var theme: LiveHudTheme?
    var tabBarHeight: Double?
    var titleWhen: String?
    var headerType: String?
    var hideTilingHeaders: Bool?
    var headerTabs: LiveHudHeaderTabs?
    var floatingBars: [LiveHudFloatingBar]?
    var titleBars: [LiveHudTitleBar]?
    var floatCount: Int = 0
    var spCount: Int?
    var spVisible: Bool?
    var spFocused: Bool?
    var vmCount: Int?
    var vmActive: Bool?
    var activeWsIndex: Int?
    var activeWsName: String?
    var activeTitle: String?
    var active_title: String?
    var gap: Double?
    var pad: LiveHudPad?
    var floating: Bool?
    var paused: Bool?
    var hudVisible: Bool?
    var workspaces: [LiveHudWorkspace]?
    var frames: [LiveHudFrame]?
    var status: String?

    var isNotionMode: Bool {
        mode == "notion"
    }

    var isMsplitHeader: Bool {
        (headerType ?? "").hasSuffix("_msplit")
    }

    var baseHeaderType: String {
        let raw = headerType ?? "top_bar_active"
        return raw.hasSuffix("_msplit") ? String(raw.dropLast("_msplit".count)) : raw
    }

    func shouldSkipFrameHeaderStrip(_ f: LiveHudFrame) -> Bool {
        guard hideTilingHeaders ?? false else { return false }
        return !isMsplitHeader || f.isTopRow
    }

    var resolvedTabBarHeight: CGFloat {
        let h = tabBarHeight ?? (isNotionMode ? 20.0 : 0.0)
        return CGFloat(max(0.0, h))
    }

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

    var resolvedFloatingBars: [LiveHudFloatingBar] {
        floatingBars ?? []
    }

    var resolvedTitleBars: [LiveHudTitleBar] {
        titleBars ?? []
    }

    var resolvedWorkspaces: [LiveHudWorkspace] {
        workspaces ?? []
    }

    var isWallpaperEnabled: Bool {
        bgWallpaper ?? false
    }

    var resolvedThemeKey: String {
        "\(themeName ?? ""):\(isWallpaperEnabled ? 1 : 0)"
    }

    /// Key capturing ONLY frame layout + gap + active frame (plus tabs in Notion mode).
    func framesRenderKey() -> String {
        let notion = isNotionMode
        let hideHdr = (hideTilingHeaders ?? false) ? 1 : 0
        let ms = isMsplitHeader ? 1 : 0
        let hpTop = Int(pad?.resolvedHeaderTop ?? 0)
        let hpBot = Int(pad?.resolvedHeaderBottom ?? 0)
        let fa = (ms == 1 && baseHeaderType != "top_bar_active" && resolvedFloatingBars.contains { $0.active ?? false }) ? 1 : 0
        var s = notion
            ? String(format: "m:notion|th:%@|tbh:%.0f|ht:%d|ms:%d|bt:%@|hp:%d:%d|fa:%d|g:%.1f|", resolvedThemeKey, resolvedTabBarHeight, hideHdr, ms, baseHeaderType, hpTop, hpBot, fa, resolvedGap)
            : String(format: "th:%@|ht:%d|g:%.1f|", resolvedThemeKey, hideHdr, resolvedGap)
        for f in resolvedFrames {
            s += String(
                format: "%@:%.4f,%.4f,%.4f,%.4f,%d,%d,%d,%d;",
                f.id, f.x, f.y, f.w, f.h, f.active ? 1 : 0, f.count, (f.urgent ?? false) ? 1 : 0, f.isTopRow ? 1 : 0
            )
            if notion && !shouldSkipFrameHeaderStrip(f) {
                let at = f.activeTab ?? 0
                let tabList = (f.tabs ?? []).joined(separator: "\u{1f}")
                let tagBits = (f.taggedTabs ?? []).map { $0 ? "1" : "0" }.joined()
                let urgBits = (f.urgentTabs ?? []).map { $0 ? "1" : "0" }.joined()
                s += "at:\(at)|tabs:\(tabList)|tag:\(tagBits)|urg:\(urgBits);"
            }
        }
        if !notion {
            for tb in resolvedTitleBars {
                let at = tb.activeTab ?? 0
                let idxs = (tb.tabIndices ?? []).map(String.init).joined(separator: ",")
                let tabList = (tb.tabs ?? []).joined(separator: "\u{1f}")
                let tagBits = (tb.taggedTabs ?? []).map { $0 ? "1" : "0" }.joined()
                let urgBits = (tb.urgentTabs ?? []).map { $0 ? "1" : "0" }.joined()
                let psBits = (tb.pseudoTabs ?? []).map { $0 ? "1" : "0" }.joined()
                s += String(
                    format: "tb:%@:%.4f,%.4f,%.4f,%.4f,%d,%d,[%@],%@,%@,%@,%@;",
                    tb.frameId, tb.x, tb.y, tb.w, tb.h, tb.isActive ? 1 : 0, at, idxs, tabList, tagBits, urgBits, psBits
                )
            }
        }
        return s
    }

    func headerTabsKey() -> String {
        guard (headerType ?? "top_bar_active") != "hud_bar", let ht = headerTabs else {
            return ""
        }
        let tabList = (ht.tabs ?? []).joined(separator: "\u{1f}")
        let tagBits = (ht.taggedTabs ?? []).map { $0 ? "1" : "0" }.joined()
        let urgBits = (ht.urgentTabs ?? []).map { $0 ? "1" : "0" }.joined()
        let psBits = (ht.pseudoTabs ?? []).map { $0 ? "1" : "0" }.joined()
        return "|ht:\(ht.label ?? ""):\((ht.active ?? false) ? 1 : 0):\(ht.activeTab ?? 0):\(tabList):\(tagBits):\(urgBits):\(psBits)"
    }

    /// Key capturing ONLY main status/top-bar content (Notion bottom bar excludes headerTabs; hlwm top bar includes headerTabs).
    func barRenderKey(minuteBucket: UInt64) -> String {
        let prefix = isNotionMode ? "mode:notion|" : ""
        let hType = headerType ?? "top_bar_active"
        let htKey = isNotionMode ? "" : headerTabsKey()
        // Floating indicator (before clock) and ws_bar buttons need float data
        // in every mode.
        let bt = Int(pad?.resolvedBarTop ?? 0)
        let bb = Int(pad?.resolvedBarBottom ?? 0)
        var s = "\(prefix)th:\(resolvedThemeKey)|htype:\(hType)|bt:\(bt)|bb:\(bb)|m:\(minuteBucket)|t:\(resolvedTitle)|f:\((floating ?? false) ? 1 : 0)|p:\((paused ?? false) ? 1 : 0)|hv:\((hudVisible ?? false) ? 1 : 0)\(htKey)|"
        s += floatingBarsKey()
        s += "fc:\(floatCount)|sp:\(spCount ?? 0):\((spVisible ?? false) ? 1 : 0):\((spFocused ?? false) ? 1 : 0)|vm:\(vmCount ?? 0):\((vmActive ?? false) ? 1 : 0)|"
        for w in resolvedWorkspaces {
            s += "\(w.index):\(w.isActive ? 1 : 0):\(w.isVisible ? 1 : 0):\(w.isUrgent ? 1 : 0):\(w.safeCount);"
        }
        return s
    }

    /// Key capturing ONLY momentary Notion top-bar headerTabs content.
    func floatingBarsKey() -> String {
        var s = ""
        for b in resolvedFloatingBars {
            let tabList = (b.tabs ?? []).joined(separator: "\u{1f}")
            let urgBits = (b.urgentTabs ?? []).map { $0 ? "1" : "0" }.joined()
            s += String(
                format: "|fb:%@:%.3f,%.3f,%d,%d,%@:%@;",
                b.label ?? "", b.x, b.w, (b.active ?? false) ? 1 : 0, b.activeTab ?? 0, tabList, urgBits
            )
        }
        return s
    }

    func positionedFramesKey() -> String {
        var s = ""
        let msplit = isMsplitHeader
        for f in resolvedFrames {
            if msplit && !f.isTopRow { continue }
            let tabList = (f.tabs ?? []).joined(separator: "\u{1f}")
            let urgBits = (f.urgentTabs ?? []).map { $0 ? "1" : "0" }.joined()
            s += String(
                format: "%@:%.3f,%.3f,%d,%d,%@:%@;",
                f.id, f.x, f.w, f.active ? 1 : 0, f.activeTab ?? 0, tabList, urgBits
            )
        }
        return s
    }

    func notionHeaderBarRenderKey() -> String {
        guard isNotionMode else { return "" }
        let hType = baseHeaderType
        guard hType != "hud_bar" && hType != "ws_bar" else { return "" }
        let htPad = Int(pad?.resolvedHeaderTop ?? 0)
        let hbPad = hType == "top_bar_floating_below" ? 0 : Int(pad?.resolvedHeaderBottom ?? 0)
        // Below mode shows tiling rows only (floating rows live in the separate band).
        if hType == "top_bar_floating_below" {
            let s = positionedFramesKey()
            return s.isEmpty ? "" : "th:\(resolvedThemeKey)|ht:\(htPad)|hb:\(hbPad)|\(s)"
        }
        var s = headerTabsKey()
        if hType == "top_bar_overwrite" || hType == "top_bar_floating_above" {
            s += floatingBarsKey()
            s += positionedFramesKey()
        }
        return s.isEmpty ? "" : "th:\(resolvedThemeKey)|ht:\(htPad)|hb:\(hbPad)|\(s)"
    }

    /// Render key for the separate floating band (`top_bar_floating_below`).
    func notionHeaderBandRenderKey() -> String {
        guard isNotionMode, baseHeaderType == "top_bar_floating_below" else { return "" }
        let s = floatingBarsKey()
        guard !s.isEmpty else { return "" }
        let htPad = Int(pad?.resolvedHeaderTop ?? 0)
        let hbPad = Int(pad?.resolvedHeaderBottom ?? 0)
        return "th:\(resolvedThemeKey)|ht:\(htPad)|hb:\(hbPad)|\(s)"
    }
}

func clockMinuteBucket() -> UInt64 {
    UInt64(max(0, Int64(Date().timeIntervalSince1970))) / 60
}

func formatLocalClockParts() -> (String, String, String, String, String) {
    var now = time(nil)
    var tm = tm()
    guard localtime_r(&now, &tm) != nil else {
        return ("", "", "", "", "")
    }
    let rawHour = Int(tm.tm_hour)
    let hour12 = (rawHour % 12 == 0) ? 12 : (rawHour % 12)
    let ampm = rawHour >= 12 ? "PM" : "AM"
    let days = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]
    let wday = Int(tm.tm_wday)
    let dow = (wday >= 0 && wday < days.count) ? days[wday] : ""
    let hour = String(format: "%d", hour12)
    let minPart = String(format: ":%02d", tm.tm_min)
    let yearMonth = String(format: "%04d-%02d-", tm.tm_year + 1900, tm.tm_mon + 1)
    let dd = String(format: "%02d", tm.tm_mday)
    let ampmDow = "\(ampm).\(dow)"
    return (hour, minPart, yearMonth, dd, ampmDow)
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

    static func parseHex(_ raw: String?, fallback: NSColor) -> NSColor {
        guard var s = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty else { return fallback }
        if s.hasPrefix("#") { s.removeFirst() }
        guard s.count == 6 || s.count == 8, let val = UInt64(s, radix: 16) else { return fallback }
        if s.count == 6 {
            return srgbHex(UInt8((val >> 16) & 0xff), UInt8((val >> 8) & 0xff), UInt8(val & 0xff), 0xff)
        }
        return srgbHex(
            UInt8((val >> 24) & 0xff),
            UInt8((val >> 16) & 0xff),
            UInt8((val >> 8) & 0xff),
            UInt8(val & 0xff)
        )
    }

    private static var lastAppliedThemeKey: String = ""

    static func applyTheme(from snap: LiveHudSnapshot?) {
        guard let snap else { return }
        let key = "\(snap.isNotionMode ? "n" : "h"):\(snap.theme?.name ?? snap.themeName ?? "")"
        if key == lastAppliedThemeKey { return }
        lastAppliedThemeKey = key
        let t = snap.theme
        if snap.isNotionMode {
            notionDesktopBg = parseHex(t?.desktopBg, fallback: srgbHex(0x1c, 0x1c, 0x22, 0xff))
            notionFrameBg = parseHex(t?.frameBg, fallback: srgbHex(0x14, 0x14, 0x1a, 0xff))
            notionActiveHi = parseHex(t?.activeHi, fallback: srgbHex(0x99, 0x99, 0xcc, 0xff))
            notionActiveMid = parseHex(t?.activeMid, fallback: srgbHex(0x66, 0x66, 0x99, 0xff))
            notionActiveLo = parseHex(t?.activeLo, fallback: srgbHex(0x33, 0x33, 0x66, 0xff))
            notionActiveFg = parseHex(t?.activeFg, fallback: srgbHex(0xff, 0xff, 0xff, 0xff))
            notionNormalHi = parseHex(t?.normalHi, fallback: srgbHex(0x55, 0x55, 0x66, 0xff))
            notionNormalMid = parseHex(t?.normalMid, fallback: srgbHex(0x36, 0x36, 0x44, 0xff))
            notionNormalLo = parseHex(t?.normalLo, fallback: srgbHex(0x1e, 0x1e, 0x26, 0xff))
            notionTabActInactBg = parseHex(t?.tabActInactBg, fallback: srgbHex(0x3f, 0x3f, 0x52, 0xff))
            notionTabActInactHi = parseHex(t?.tabActInactHi, fallback: srgbHex(0x5c, 0x5c, 0x78, 0xff))
            notionTabActInactLo = parseHex(t?.tabActInactLo, fallback: srgbHex(0x26, 0x26, 0x33, 0xff))
            notionTabActInactFg = parseHex(t?.tabActInactFg, fallback: srgbHex(0xc8, 0xc8, 0xdc, 0xff))
            notionTabUnfActBg = parseHex(t?.tabUnfActBg, fallback: srgbHex(0x46, 0x46, 0x5c, 0xff))
            notionTabUnfActHi = parseHex(t?.tabUnfActHi, fallback: srgbHex(0x66, 0x66, 0x80, 0xff))
            notionTabUnfActLo = parseHex(t?.tabUnfActLo, fallback: srgbHex(0x2a, 0x2a, 0x38, 0xff))
            notionTabUnfActFg = parseHex(t?.tabUnfActFg, fallback: srgbHex(0xe0, 0xe0, 0xf0, 0xff))
            notionTabUnfInactBg = parseHex(t?.tabUnfInactBg, fallback: srgbHex(0x28, 0x28, 0x32, 0xff))
            notionTabUnfInactHi = parseHex(t?.tabUnfInactHi, fallback: srgbHex(0x3e, 0x3e, 0x4e, 0xff))
            notionTabUnfInactLo = parseHex(t?.tabUnfInactLo, fallback: srgbHex(0x18, 0x18, 0x20, 0xff))
            notionTabUnfInactFg = parseHex(t?.tabUnfInactFg, fallback: srgbHex(0x8a, 0x8a, 0x9e, 0xff))
            notionTabEmptyActBg = parseHex(t?.tabEmptyActBg, fallback: srgbHex(0x48, 0x48, 0x6c, 0xff))
            notionBarBg = parseHex(t?.barBg, fallback: srgbHex(0x1c, 0x1c, 0x22, 0xff))
            notionTagActiveBg = parseHex(t?.tagActiveBg, fallback: srgbHex(0x66, 0x66, 0x99, 0xff))
            notionTagActiveFg = parseHex(t?.tagActiveFg, fallback: srgbHex(0xff, 0xff, 0xff, 0xff))
            notionTagUrgentBg = parseHex(t?.tagUrgentBg, fallback: srgbHex(0x90, 0x10, 0x10, 0xff))
            notionUrgentTabSelBg = parseHex(t?.urgentTabSelBg, fallback: srgbHex(0xb0, 0x30, 0x30, 0xff))
            notionUrgentTabUnselBg = parseHex(t?.urgentTabUnselBg, fallback: srgbHex(0x90, 0x10, 0x10, 0xff))
            notionUrgentTabBorder = parseHex(t?.urgentTabBorder, fallback: srgbHex(0xc0, 0x40, 0x40, 0xff))
            notionTagVisibleBg = parseHex(t?.tagVisibleBg, fallback: srgbHex(0x48, 0x48, 0x68, 0xff))
            notionTagVisibleFg = parseHex(t?.tagVisibleFg, fallback: srgbHex(0xe0, 0xe0, 0xf0, 0xff))
            notionTagOccupiedFg = parseHex(t?.tagOccupiedFg, fallback: srgbHex(0xff, 0xff, 0xff, 0xff))
            notionTagEmptyFg = parseHex(t?.tagEmptyFg, fallback: srgbHex(0x7a, 0x7a, 0x8c, 0xff))
            notionSepFg = parseHex(t?.sepFg, fallback: srgbHex(0x66, 0x66, 0x99, 0xff))
            notionTitleFg = parseHex(t?.titleFg, fallback: srgbHex(0xe8, 0xe8, 0xf4, 0xff))
            notionDateMidFg = parseHex(t?.dateMidFg, fallback: srgbHex(0x88, 0x88, 0xa0, 0xff))
            notionPanelBtnBg = parseHex(t?.panelBtnBg, fallback: srgbHex(0x28, 0x28, 0x3e, 0xff))
            notionPanelBtnFg = parseHex(t?.panelBtnFg, fallback: notionDateMidFg)
        } else {
            hlwmDesktopBg = parseHex(t?.desktopBg, fallback: srgbHex(0x5a, 0x8e, 0x3a, 0xff))
            hlwmOuterActive = parseHex(t?.outerActive, fallback: srgbHex(0x22, 0x22, 0x22, 0xcc))
            hlwmInnerActive = parseHex(t?.innerActive, fallback: srgbHex(0x34, 0x5f, 0x0c, 0xaa))
            hlwmOuterNormal = parseHex(t?.outerNormal, fallback: srgbHex(0x10, 0x10, 0x10, 0xcc))
            hlwmInnerNormal = parseHex(t?.innerNormal, fallback: srgbHex(0x56, 0x56, 0x56, 0xaa))
            hlwmOuterUrgent = parseHex(t?.outerUrgent, fallback: srgbHex(0x9a, 0x65, 0xb0, 0xee))
            hlwmInnerUrgent = parseHex(t?.innerUrgent, fallback: srgbHex(0x78, 0x11, 0xa1, 0xdd))
            hlwmBarBg = parseHex(t?.barBg, fallback: srgbHex(0x10, 0x10, 0x10, 0xff))
            hlwmTagActiveBg = parseHex(t?.tagActiveBg, fallback: srgbHex(0x34, 0x5f, 0x0c, 0xff))
            hlwmTagActiveFg = parseHex(t?.tagActiveFg, fallback: srgbHex(0xff, 0xff, 0xff, 0xff))
            hlwmTagUrgentBg = parseHex(t?.tagUrgentBg, fallback: srgbHex(0xd6, 0x15, 0x6c, 0xff))
            hlwmTagVisibleBg = parseHex(t?.tagVisibleBg, fallback: srgbHex(0x9c, 0xa6, 0x68, 0xff))
            hlwmTagVisibleFg = parseHex(t?.tagVisibleFg, fallback: srgbHex(0x14, 0x14, 0x14, 0xff))
            hlwmTagOccupiedFg = parseHex(t?.tagOccupiedFg, fallback: srgbHex(0xff, 0xff, 0xff, 0xff))
            hlwmTagEmptyFg = parseHex(t?.tagEmptyFg, fallback: srgbHex(0xab, 0xab, 0xab, 0xff))
            hlwmSepFg = parseHex(t?.sepFg, fallback: srgbHex(0x34, 0x5f, 0x0c, 0xff))
            hlwmTitleFg = parseHex(t?.titleFg, fallback: srgbHex(0xef, 0xef, 0xef, 0xff))
            hlwmDateMidFg = parseHex(t?.dateMidFg, fallback: srgbHex(0x90, 0x90, 0x90, 0xff))
            hlwmPanelBtnBg = parseHex(t?.panelBtnBg, fallback: srgbHex(0x24, 0x24, 0x24, 0xff))
            hlwmPanelBtnFg = parseHex(t?.panelBtnFg, fallback: hlwmDateMidFg)
            hlwmDecActiveBg = parseHex(t?.decActiveBg, fallback: srgbHex(0x34, 0x5f, 0x0c, 0xff))
            hlwmDecActiveOuter = parseHex(t?.decActiveOuter, fallback: srgbHex(0x78, 0x91, 0x61, 0xff))
            hlwmDecActiveFg = parseHex(t?.decActiveFg, fallback: srgbHex(0xff, 0xff, 0xff, 0xff))
            hlwmDecActTabBg = parseHex(t?.decActTabBg, fallback: srgbHex(0x2b, 0x4f, 0x0a, 0xff))
            hlwmDecActTabOuter = parseHex(t?.decActTabOuter, fallback: srgbHex(0x6c, 0x82, 0x57, 0xff))
            hlwmDecActTabFg = parseHex(t?.decActTabFg, fallback: srgbHex(0xab, 0xab, 0xab, 0xff))
            hlwmDecNormalBg = parseHex(t?.decNormalBg, fallback: srgbHex(0x32, 0x32, 0x32, 0xff))
            hlwmDecNormalOuter = parseHex(t?.decNormalOuter, fallback: srgbHex(0x60, 0x60, 0x60, 0xff))
            hlwmDecNormalFg = parseHex(t?.decNormalFg, fallback: srgbHex(0x89, 0x89, 0x89, 0xff))
            hlwmDecNormTabBg = parseHex(t?.decNormTabBg, fallback: srgbHex(0x1f, 0x1f, 0x1f, 0xff))
            hlwmDecUrgentBg = parseHex(t?.decUrgentBg, fallback: srgbHex(0x78, 0x11, 0xa1, 0xff))
            hlwmDecUrgentOuter = parseHex(t?.decUrgentOuter, fallback: srgbHex(0x9a, 0x65, 0xb0, 0xff))
            hlwmDecMarkDim = parseHex(t?.decMarkDim, fallback: srgbHex(0x9c, 0xa6, 0x68, 0xff))
        }
    }

    static var hlwmDesktopBg = NSColor.srgbHex(0x5a, 0x8e, 0x3a, 0xff)
    static var hlwmOuterActive = NSColor.srgbHex(0x22, 0x22, 0x22, 0xcc)
    static var hlwmInnerActive = NSColor.srgbHex(0x34, 0x5f, 0x0c, 0xaa)
    static var hlwmOuterNormal = NSColor.srgbHex(0x10, 0x10, 0x10, 0xcc)
    static var hlwmInnerNormal = NSColor.srgbHex(0x56, 0x56, 0x56, 0xaa)
    static var hlwmOuterUrgent = NSColor.srgbHex(0x9a, 0x65, 0xb0, 0xee)
    static var hlwmInnerUrgent = NSColor.srgbHex(0x78, 0x11, 0xa1, 0xdd)

    static var hlwmBarBg = NSColor.srgbHex(0x10, 0x10, 0x10, 0xff)
    static var hlwmTagActiveBg = NSColor.srgbHex(0x34, 0x5f, 0x0c, 0xff)
    static var hlwmTagActiveFg = NSColor.srgbHex(0xff, 0xff, 0xff, 0xff)
    static var hlwmTagUrgentBg = NSColor.srgbHex(0xd6, 0x15, 0x6c, 0xff)
    static var hlwmTagVisibleBg = NSColor.srgbHex(0x9c, 0xa6, 0x68, 0xff)
    static var hlwmTagVisibleFg = NSColor.srgbHex(0x14, 0x14, 0x14, 0xff)
    static var hlwmTagOccupiedFg = NSColor.srgbHex(0xff, 0xff, 0xff, 0xff)
    static var hlwmTagEmptyFg = NSColor.srgbHex(0xab, 0xab, 0xab, 0xff)
    static var hlwmSepFg = NSColor.srgbHex(0x34, 0x5f, 0x0c, 0xff)
    static var hlwmTitleFg = NSColor.srgbHex(0xef, 0xef, 0xef, 0xff)
    static var hlwmDateMidFg = NSColor.srgbHex(0x90, 0x90, 0x90, 0xff)
    static var hlwmPanelBtnBg = NSColor.srgbHex(0x24, 0x24, 0x24, 0xff)
    static var hlwmPanelBtnFg = NSColor.srgbHex(0x90, 0x90, 0x90, 0xff)

    // herbstluftwm share/autostart client decoration & tabbed_max title bar palette
    static var hlwmDecActiveBg = NSColor.srgbHex(0x34, 0x5f, 0x0c, 0xff)
    static var hlwmDecActiveOuter = NSColor.srgbHex(0x78, 0x91, 0x61, 0xff)
    static var hlwmDecActiveFg = NSColor.srgbHex(0xff, 0xff, 0xff, 0xff)
    static var hlwmDecActTabBg = NSColor.srgbHex(0x2b, 0x4f, 0x0a, 0xff)
    static var hlwmDecActTabOuter = NSColor.srgbHex(0x6c, 0x82, 0x57, 0xff)
    static var hlwmDecActTabFg = NSColor.srgbHex(0xab, 0xab, 0xab, 0xff)
    static var hlwmDecNormalBg = NSColor.srgbHex(0x32, 0x32, 0x32, 0xff)
    static var hlwmDecNormalOuter = NSColor.srgbHex(0x60, 0x60, 0x60, 0xff)
    static var hlwmDecNormalFg = NSColor.srgbHex(0x89, 0x89, 0x89, 0xff)
    static var hlwmDecNormTabBg = NSColor.srgbHex(0x1f, 0x1f, 0x1f, 0xff)
    static var hlwmDecUrgentBg = NSColor.srgbHex(0x78, 0x11, 0xa1, 0xff)
    static var hlwmDecUrgentOuter = NSColor.srgbHex(0x9a, 0x65, 0xb0, 0xff)
    static var hlwmDecMarkDim = NSColor.srgbHex(0x9c, 0xa6, 0x68, 0xff)

    // NotionWM look_* HiDPI palette (used ONLY when mode == "notion")
    static var notionDesktopBg = NSColor.srgbHex(0x1c, 0x1c, 0x22, 0xff)
    static var notionFrameBg = NSColor.srgbHex(0x14, 0x14, 0x1a, 0xff)
    static var notionActiveHi = NSColor.srgbHex(0x99, 0x99, 0xcc, 0xff)
    static var notionActiveMid = NSColor.srgbHex(0x66, 0x66, 0x99, 0xff)
    static var notionActiveLo = NSColor.srgbHex(0x33, 0x33, 0x66, 0xff)
    static var notionActiveFg = NSColor.srgbHex(0xff, 0xff, 0xff, 0xff)
    static var notionNormalHi = NSColor.srgbHex(0x55, 0x55, 0x66, 0xff)
    static var notionNormalMid = NSColor.srgbHex(0x36, 0x36, 0x44, 0xff)
    static var notionNormalLo = NSColor.srgbHex(0x1e, 0x1e, 0x26, 0xff)

    static var notionTabActInactBg = NSColor.srgbHex(0x3f, 0x3f, 0x52, 0xff)
    static var notionTabActInactHi = NSColor.srgbHex(0x5c, 0x5c, 0x78, 0xff)
    static var notionTabActInactLo = NSColor.srgbHex(0x26, 0x26, 0x33, 0xff)
    static var notionTabActInactFg = NSColor.srgbHex(0xc8, 0xc8, 0xdc, 0xff)
    static var notionTabUnfActBg = NSColor.srgbHex(0x46, 0x46, 0x5c, 0xff)
    static var notionTabUnfActHi = NSColor.srgbHex(0x66, 0x66, 0x80, 0xff)
    static var notionTabUnfActLo = NSColor.srgbHex(0x2a, 0x2a, 0x38, 0xff)
    static var notionTabUnfActFg = NSColor.srgbHex(0xe0, 0xe0, 0xf0, 0xff)
    static var notionTabUnfInactBg = NSColor.srgbHex(0x28, 0x28, 0x32, 0xff)
    static var notionTabUnfInactHi = NSColor.srgbHex(0x3e, 0x3e, 0x4e, 0xff)
    static var notionTabUnfInactLo = NSColor.srgbHex(0x18, 0x18, 0x20, 0xff)
    static var notionTabUnfInactFg = NSColor.srgbHex(0x8a, 0x8a, 0x9e, 0xff)
    static var notionTabEmptyActBg = NSColor.srgbHex(0x48, 0x48, 0x6c, 0xff)

    static var notionBarBg = NSColor.srgbHex(0x1c, 0x1c, 0x22, 0xff)
    static var notionTagActiveBg = NSColor.srgbHex(0x66, 0x66, 0x99, 0xff)
    static var notionTagActiveFg = NSColor.srgbHex(0xff, 0xff, 0xff, 0xff)
    static var notionTagUrgentBg = NSColor.srgbHex(0x90, 0x10, 0x10, 0xff)
    static var notionUrgentTabSelBg = NSColor.srgbHex(0xb0, 0x30, 0x30, 0xff)
    static var notionUrgentTabUnselBg = NSColor.srgbHex(0x90, 0x10, 0x10, 0xff)
    static var notionUrgentTabBorder = NSColor.srgbHex(0xc0, 0x40, 0x40, 0xff)
    static var notionTagVisibleBg = NSColor.srgbHex(0x48, 0x48, 0x68, 0xff)
    static var notionTagVisibleFg = NSColor.srgbHex(0xe0, 0xe0, 0xf0, 0xff)
    static var notionTagOccupiedFg = NSColor.srgbHex(0xff, 0xff, 0xff, 0xff)
    static var notionTagEmptyFg = NSColor.srgbHex(0x7a, 0x7a, 0x8c, 0xff)
    static var notionSepFg = NSColor.srgbHex(0x66, 0x66, 0x99, 0xff)
    static var notionTitleFg = NSColor.srgbHex(0xe8, 0xe8, 0xf4, 0xff)
    static var notionDateMidFg = NSColor.srgbHex(0x88, 0x88, 0xa0, 0xff)
    static var notionPanelBtnBg = NSColor.srgbHex(0x28, 0x28, 0x3e, 0xff)
    static var notionPanelBtnFg = NSColor.srgbHex(0x88, 0x88, 0xa0, 0xff)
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
