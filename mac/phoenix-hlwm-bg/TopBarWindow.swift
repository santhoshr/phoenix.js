import AppKit
import CoreGraphics
import Foundation

final class TopBarView: NSView {
    struct HitRegion {
        let rect: CGRect
        let kind: String
        var wsIndex: Int = -1
        var badge: String? = nil
        var layer: String? = nil
        var frameId: String? = nil
        var windowHash: Int64? = nil
        var tabIndex: Int = 0
        var rowKey: String = ""
        var label: String = ""
    }

    private var snapshot: LiveHudSnapshot?
    private var hitRegions: [HitRegion] = []
    private var hoveredRowKey: String? = nil
    private var hoveredTabIndex: Int = -1
    private var hoverTrackingArea: NSTrackingArea?
    private var pendingDragStart: CGPoint = .zero
    private var pendingDragSource: TabDragSource?
    private var pendingClickPayload: [String: Any]?
    private var isDragging: Bool = false
    var isHeaderOnly: Bool = false
    var isBandOnly: Bool = false
    private let font: NSFont = NSFont(name: "Menlo", size: 11.5)
        ?? NSFont.monospacedSystemFont(ofSize: 11.5, weight: .regular)
    private let tabFont: NSFont = NSFont(name: "Menlo", size: 11.0)
        ?? NSFont.monospacedSystemFont(ofSize: 11.0, weight: .regular)
    private let tabBoldFont: NSFont = NSFont(name: "Menlo-Bold", size: 11.0)
        ?? NSFont.monospacedSystemFont(ofSize: 11.0, weight: .bold)

    override var isFlipped: Bool { true }
    override var isOpaque: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        TabDragCoordinator.shared.register(topBarView: self)
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        TabDragCoordinator.shared.register(topBarView: self)
    }

    func dropTargetAt(_ pt: CGPoint) -> [String: Any]? {
        guard let hit = hitTestTopmost(pt) else { return nil }
        switch hit.kind {
        case "ws":
            return ["kind": "ws", "index": hit.wsIndex]
        case "badge":
            if let badge = hit.badge, badge == "sp" || badge == "float" {
                return ["kind": "badge", "badge": badge]
            }
            return nil
        case "tab":
            var dst: [String: Any] = [
                "kind": "tab",
                "layer": hit.layer ?? "tile",
                "tabIndex": hit.tabIndex,
            ]
            if let fid = hit.frameId { dst["frameId"] = fid }
            if let wh = hit.windowHash { dst["windowHash"] = wh }
            return dst
        default:
            return nil
        }
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let existing = hoverTrackingArea {
            removeTrackingArea(existing)
        }
        let area = NSTrackingArea(
            rect: bounds,
            options: [.mouseMoved, .mouseEnteredAndExited, .activeAlways, .inVisibleRect],
            owner: self,
            userInfo: nil
        )
        addTrackingArea(area)
        hoverTrackingArea = area
    }

    private func hitTestTopmost(_ pt: CGPoint) -> HitRegion? {
        for r in hitRegions.reversed() {
            if r.rect.contains(pt) { return r }
        }
        return nil
    }

    private func postHudClick(_ dict: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: dict),
              let json = String(data: data, encoding: .utf8) else { return }
        DistributedNotificationCenter.default().postNotificationName(
            Notification.Name("org.khirviko.Phoenix.hudClick"),
            object: json,
            userInfo: nil,
            deliverImmediately: true
        )
    }

    override func mouseMoved(with event: NSEvent) {
        let pt = convert(event.locationInWindow, from: nil)
        var nextRow: String? = nil
        var nextTab: Int = -1
        if let curRow = hoveredRowKey, hoveredTabIndex >= 0 {
            if let cur = hitRegions.reversed().first(where: { $0.kind == "tab" && $0.rowKey == curRow && $0.tabIndex == hoveredTabIndex }),
               cur.rect.contains(pt) {
                nextRow = curRow
                nextTab = hoveredTabIndex
            }
        }
        if nextRow == nil, let hit = hitTestTopmost(pt), hit.kind == "tab", !hit.rowKey.isEmpty {
            nextRow = hit.rowKey
            nextTab = hit.tabIndex
        }
        if nextRow != hoveredRowKey || nextTab != hoveredTabIndex {
            hoveredRowKey = nextRow
            hoveredTabIndex = nextTab
            needsDisplay = true
        }
    }

    override func mouseExited(with event: NSEvent) {
        if hoveredRowKey != nil || hoveredTabIndex >= 0 {
            hoveredRowKey = nil
            hoveredTabIndex = -1
            needsDisplay = true
        }
    }

    override func mouseDown(with event: NSEvent) {
        let pt = convert(event.locationInWindow, from: nil)
        guard let hit = hitTestTopmost(pt) else { return }
        let screenId = snapshot?.screen ?? ""
        switch hit.kind {
        case "ws":
            postHudClick(["kind": "ws", "screen": screenId, "index": hit.wsIndex])
        case "badge":
            if let badge = hit.badge {
                postHudClick(["kind": "badge", "screen": screenId, "badge": badge])
            }
        case "panel":
            if let panel = hit.badge {
                postHudClick(["kind": "panel", "screen": screenId, "panel": panel])
            }
        case "tab":
            var payload: [String: Any] = [
                "kind": "tab",
                "screen": screenId,
                "layer": hit.layer ?? "tile",
                "tabIndex": hit.tabIndex,
            ]
            if let fid = hit.frameId { payload["frameId"] = fid }
            if let wh = hit.windowHash { payload["windowHash"] = wh }
            pendingDragStart = NSEvent.mouseLocation
            pendingDragSource = TabDragSource(
                screenId: screenId,
                layer: hit.layer ?? "tile",
                frameId: hit.frameId,
                windowHash: hit.windowHash,
                tabIndex: hit.tabIndex,
                label: hit.label,
                isNotion: snapshot?.isNotionMode ?? false
            )
            pendingClickPayload = payload
            isDragging = false
        case "title":
            pendingDragStart = NSEvent.mouseLocation
            pendingDragSource = TabDragSource(
                screenId: screenId,
                layer: "active",
                frameId: nil,
                windowHash: nil,
                tabIndex: nil,
                label: hit.label.isEmpty ? (snapshot?.resolvedTitle ?? "Window") : hit.label,
                isNotion: snapshot?.isNotionMode ?? false
            )
            pendingClickPayload = nil
            isDragging = false
        default:
            break
        }
    }

    override func mouseDragged(with event: NSEvent) {
        guard let src = pendingDragSource else { return }
        let cur = NSEvent.mouseLocation
        if !isDragging {
            let dist = hypot(cur.x - pendingDragStart.x, cur.y - pendingDragStart.y)
            if dist >= 5.0 {
                isDragging = true
                NSCursor.closedHand.set()
            }
        }
        if isDragging {
            let mods = event.modifierFlags.union(NSEvent.modifierFlags)
            let forceFloat = mods.contains(.shift) || mods.contains(.option)
            TabDragCoordinator.shared.updateDragGhost(source: src, screenPoint: cur, forceFloat: forceFloat)
        }
    }

    override func mouseUp(with event: NSEvent) {
        defer {
            if isDragging {
                TabDragCoordinator.shared.hideDragGhost()
                NSCursor.arrow.set()
            }
            pendingDragSource = nil
            pendingClickPayload = nil
            isDragging = false
        }
        guard let src = pendingDragSource else { return }
        if isDragging {
            let mods = event.modifierFlags.union(NSEvent.modifierFlags)
            let forceFloat = mods.contains(.shift) || mods.contains(.option)
            TabDragCoordinator.shared.finishDrag(
                source: src,
                screenPoint: NSEvent.mouseLocation,
                forceFloat: forceFloat
            )
        } else if let clickPayload = pendingClickPayload {
            postHudClick(clickPayload)
        }
    }

    override func rightMouseDown(with event: NSEvent) {
        let pt = convert(event.locationInWindow, from: nil)
        let screenId = snapshot?.screen ?? ""
        var targets: [[String: Any]] = []
        for r in hitRegions.reversed() where r.kind == "tab" && r.rect.contains(pt) {
            var item: [String: Any] = [
                "layer": r.layer ?? "tile",
                "tabIndex": r.tabIndex,
            ]
            if let fid = r.frameId { item["frameId"] = fid }
            if let wh = r.windowHash { item["windowHash"] = wh }
            targets.append(item)
        }
        if !targets.isEmpty {
            postHudClick(["kind": "stackCycle", "screen": screenId, "targets": targets])
        }
    }

    func update(snapshot: LiveHudSnapshot?) {
        self.snapshot = snapshot
        self.needsDisplay = true
    }

    override func draw(_ dirtyRect: NSRect) {
        hitRegions.removeAll(keepingCapacity: true)
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }

        let barW = bounds.width
        let barH = bounds.height
        let isNotion = snapshot?.isNotionMode ?? false

        let barBg: NSColor = isNotion ? .notionBarBg : .hlwmBarBg
        let activeTagBg: NSColor = isNotion ? .notionTagActiveBg : .hlwmTagActiveBg
        let urgentTagBg: NSColor = isNotion ? .notionTagUrgentBg : .hlwmTagUrgentBg
        let visibleTagBg: NSColor = isNotion ? .notionTagVisibleBg : .hlwmTagVisibleBg
        let visibleTagFg: NSColor = isNotion ? .notionTagVisibleFg : .hlwmTagVisibleFg
        let emptyTagFg: NSColor = isNotion ? .notionTagEmptyFg : .hlwmTagEmptyFg
        let sepFg: NSColor = isNotion ? .notionSepFg : .hlwmSepFg
        let titleFg: NSColor = isNotion ? .notionTitleFg : .hlwmTitleFg
        let dateMidFg: NSColor = isNotion ? .notionDateMidFg : .hlwmDateMidFg

        ctx.setFillColor(barBg.cgColor)
        ctx.fill(bounds)

        let padX: CGFloat = 5.0
        var cursorX: CGFloat = 2.0

        let sampleSize = measure("0")

        if isBandOnly {
            if let snap = snapshot, snap.isNotionMode, snap.baseHeaderType == "top_bar_floating_below" {
                let hdrBottom = snap.pad?.resolvedHeaderBottom ?? 0.0
                let bandContentH = max(1.0, barH - hdrBottom)
                drawFloatingRows(ctx: ctx, snap: snap, barW: barW, y: 0.0, h: bandContentH)
            }
            return
        }

        if isHeaderOnly {
            if let snap = snapshot, snap.isNotionMode {
                let hType = snap.baseHeaderType
                guard hType != "hud_bar" && hType != "ws_bar" else { return }
                let hdrTop = snap.pad?.resolvedHeaderTop ?? 0.0
                let hdrBottom = hType == "top_bar_floating_below" ? 0.0 : (snap.pad?.resolvedHeaderBottom ?? 0.0)
                let hdrY = hdrTop
                let hdrH = max(1.0, barH - hdrTop - hdrBottom)
                let hdrTextY = hdrY + max(0.0, ((hdrH - sampleSize.height) * 0.5).rounded())
                if hType == "top_bar_overwrite" {
                    drawOverwriteBar(ctx: ctx, snap: snap, barW: barW, y: hdrY, h: hdrH)
                } else if hType == "top_bar_floating_above" {
                    drawFloatingBandBar(ctx: ctx, snap: snap, barW: barW, y: hdrY, h: hdrH)
                } else if hType == "top_bar_floating_below" {
                    let anyFfActive = snap.resolvedFloatingBars.contains { $0.active ?? false }
                    drawTilingRows(ctx: ctx, snap: snap, barW: barW, y: hdrY, h: hdrH, muted: anyFfActive)
                } else if let ht = snap.headerTabs {
                    drawHeaderTabs(
                        ctx: ctx,
                        ht: ht,
                        isNotion: true,
                        barW: barW,
                        barH: hdrH,
                        barY: hdrY,
                        minX: 8.0,
                        maxRightX: barW - 8.0,
                        textY: hdrTextY
                    )
                }
            }
            return
        }

        let padTop = snapshot?.pad?.resolvedBarTop ?? 0.0
        let padBottom = snapshot?.pad?.resolvedBarBottom ?? 0.0
        let contentY = padTop
        let contentH = max(1.0, barH - padTop - padBottom)
        let wsTextY = contentY + max(0.0, ((contentH - sampleSize.height) * 0.5).rounded())

        if let snap = snapshot {
            // Workspace tags: # (active), + (visible on another monitor/VM), : (occupied), . (empty)
            for w in snap.resolvedWorkspaces {
                let label = "\(w.index + 1)"
                let textW = measure(label).width
                let pillW = textW + padX * 2.0
                if cursorX + pillW > barW * 0.65 {
                    break
                }
                if w.isActive {
                    ctx.setFillColor(activeTagBg.cgColor)
                    ctx.fill(CGRect(x: cursorX, y: contentY, width: pillW, height: contentH))
                    drawText(label, x: cursorX + padX, y: wsTextY, color: .hlwmTagOccupiedFg)
                } else if w.isUrgent {
                    ctx.setFillColor(urgentTagBg.cgColor)
                    ctx.fill(CGRect(x: cursorX, y: contentY, width: pillW, height: contentH))
                    drawText(label, x: cursorX + padX, y: wsTextY, color: .hlwmTagOccupiedFg)
                } else if w.isVisible {
                    ctx.setFillColor(visibleTagBg.cgColor)
                    ctx.fill(CGRect(x: cursorX, y: contentY, width: pillW, height: contentH))
                    drawText(label, x: cursorX + padX, y: wsTextY, color: visibleTagFg)
                } else {
                    let fg: NSColor = w.safeCount > 0 ? .hlwmTagOccupiedFg : emptyTagFg
                    drawText(label, x: cursorX + padX, y: wsTextY, color: fg)
                }
                hitRegions.append(HitRegion(rect: CGRect(x: cursorX, y: contentY, width: pillW, height: contentH), kind: "ws", wsIndex: w.index))
                cursorX += pillW
            }

            // Separator after tags
            let sep = "| "
            let sepW = measure(sep).width
            drawText(sep, x: cursorX, y: wsTextY, color: sepFg)
            cursorX += sepW
        }

        // Compute right-aligned clock, status badges, and panel buttons first so title,
        // ws_bar, and centered headerTabs never collide with them.
        let (hour, minPart, yearMonth, dd, ampmDow) = formatLocalClockParts()
        var clockX = barW - 6.0
        var rightLimitX = barW - 6.0
        if !hour.isEmpty {
            let sepL = "| "
            let sepMid = " | "
            let sepR = " |"
            let wSepL = measure(sepL).width
            let wHr = measure(hour).width
            let wMin = measure(minPart).width
            let wSepMid = measure(sepMid).width
            let wYm = measure(yearMonth).width
            let wDd = measure(dd).width
            let wAmPmDow = measure(ampmDow).width
            let wSepR = measure(sepR).width
            let totalW = wSepL + wHr + wMin + wSepMid + wYm + wDd + wSepMid + wAmPmDow + wSepR
            clockX = max(cursorX + 8.0, barW - totalW - 6.0)
            rightLimitX = clockX - 6.0
            var rx = clockX

            drawText(sepL, x: rx, y: wsTextY, color: sepFg)
            rx += wSepL
            drawText(hour, x: rx, y: wsTextY, color: titleFg)
            rx += wHr
            drawText(minPart, x: rx, y: wsTextY, color: dateMidFg)
            rx += wMin
            drawText(sepMid, x: rx, y: wsTextY, color: sepFg)
            rx += wSepMid
            drawText(yearMonth, x: rx, y: wsTextY, color: dateMidFg)
            rx += wYm
            drawText(dd, x: rx, y: wsTextY, color: titleFg)
            rx += wDd
            drawText(sepMid, x: rx, y: wsTextY, color: sepFg)
            rx += wSepMid
            drawText(ampmDow, x: rx, y: wsTextY, color: dateMidFg)
            rx += wAmPmDow
            drawText(sepR, x: rx, y: wsTextY, color: sepFg)
        }

        // Right-side status badges + panel buttons (drawn right-to-left)
        if let snap = snapshot {
            var badgeRight = rightLimitX
            let badgePad: CGFloat = 4.0
            let badgeGap: CGFloat = 3.0
            let panelBg: CGColor = isNotion
                ? NSColor.srgbHex(0x28, 0x28, 0x3e).cgColor
                : NSColor.srgbHex(0x24, 0x24, 0x24).cgColor

            func drawBadge(_ text: String, _ badgeId: String, highlight: Bool) {
                let tw = measure(text).width
                let bw = tw + badgePad * 2.0
                let bx = badgeRight - bw
                guard bx > cursorX + 4.0 else { return }
                if highlight {
                    ctx.setFillColor(activeTagBg.cgColor)
                    ctx.fill(CGRect(x: bx, y: contentY, width: bw, height: contentH))
                }
                drawText(text, x: bx + badgePad, y: wsTextY, color: highlight ? .hlwmTagOccupiedFg : dateMidFg)
                hitRegions.append(HitRegion(rect: CGRect(x: bx, y: contentY, width: bw, height: contentH), kind: "badge", badge: badgeId))
                badgeRight = bx - badgeGap
            }

            func drawPanelBtn(_ text: String, _ panelId: String, highlight: Bool = false) {
                let tw = measure(text).width
                let bw = tw + badgePad * 2.0
                let bx = badgeRight - bw
                guard bx > cursorX + 4.0 else { return }
                ctx.setFillColor(highlight ? activeTagBg.cgColor : panelBg)
                ctx.fill(CGRect(x: bx, y: contentY + 1.0, width: bw, height: max(1.0, contentH - 2.0)))
                drawText(text, x: bx + badgePad, y: wsTextY, color: highlight ? .hlwmTagOccupiedFg : dateMidFg)
                hitRegions.append(HitRegion(rect: CGRect(x: bx, y: contentY, width: bw, height: contentH), kind: "panel", badge: panelId))
                badgeRight = bx - badgeGap
            }

            // Status badges
            if snap.floatCount > 0 { drawBadge("⧉\(snap.floatCount)", "float", highlight: false) }
            if let spc = snap.spCount, spc > 0 {
                drawBadge("SP:\(spc)", "sp", highlight: (snap.spVisible ?? false) || (snap.spFocused ?? false))
            }
            let hasVmBadge = (snap.vmCount ?? 0) > 0
            if let vmc = snap.vmCount, vmc > 0 {
                drawBadge("VM:\(vmc)", "vm", highlight: snap.vmActive ?? false)
            }

            // Panel & overlay toggle buttons (right-to-left)
            drawPanelBtn("D/L", "theme")
            drawPanelBtn("BG", "bg")
            drawPanelBtn("HUD", "hud", highlight: snap.hudVisible ?? false)
            drawPanelBtn("$", "shell")
            drawPanelBtn("KB", "kb")
            drawPanelBtn("MON", "mon")
            if !hasVmBadge {
                drawPanelBtn("VM", "vm")
            }
            drawPanelBtn("WS", "ws")
            drawPanelBtn("G", "goto")
            drawPanelBtn("R", "rules")
            drawPanelBtn(":", "cmd")
            drawPanelBtn("?", "help")

            rightLimitX = badgeRight
        }

        if let snap = snapshot {
            // Only show momentary headerTabs inside the main bar when it IS a top bar (!isNotion).
            // In Notion mode, main bar sits at the bottom (notion bar) while headerTabs show in the separate momentary top bar.
            let showInlineHeaderTabs = !isNotion && (snap.headerType ?? "top_bar_active") != "hud_bar" && snap.headerTabs != nil
            // ws_bar: floating buttons after the title and a divider,
            // position-matched and clipped to the leftover title zone.
            let showWsBars = isNotion && (snap.headerType ?? "") == "ws_bar" && !snap.resolvedFloatingBars.isEmpty
            var wsRegionMin = cursorX
            if !showInlineHeaderTabs {
                let title = snap.resolvedTitle.trimmingCharacters(in: .whitespacesAndNewlines)
                if !title.isEmpty {
                    let maxTitleW = max(0.0, rightLimitX - cursorX - 6.0)
                    if maxTitleW > 24.0 {
                        let clipped: String
                        if title.count > 64 {
                            clipped = String(title.prefix(63)) + "~"
                        } else {
                            clipped = title
                        }
                        let titleRect = CGRect(x: cursorX, y: wsTextY, width: maxTitleW, height: max(1.0, contentY + contentH - wsTextY))
                        let style = NSMutableParagraphStyle()
                        style.lineBreakMode = .byTruncatingTail
                        (clipped as NSString).draw(
                            in: titleRect,
                            withAttributes: [.font: font, .foregroundColor: titleFg, .paragraphStyle: style]
                        )
                        let drawnTitleW = min(measure(clipped).width, maxTitleW)
                        hitRegions.append(HitRegion(rect: CGRect(x: cursorX, y: contentY, width: drawnTitleW, height: contentH), kind: "title", label: clipped))
                        wsRegionMin = cursorX + drawnTitleW
                    }
                }
            }
            if showWsBars {
                if wsRegionMin > cursorX {
                    let div = "| "
                    drawText(div, x: wsRegionMin + 4.0, y: wsTextY, color: sepFg)
                    wsRegionMin += 4.0 + measure(div).width
                }
                let regionMax = max(wsRegionMin + 24.0, rightLimitX)
                drawFloatingRows(
                    ctx: ctx,
                    snap: snap,
                    barW: barW,
                    y: contentY,
                    h: contentH,
                    regionMin: wsRegionMin,
                    regionMax: regionMax
                )
            }
        }

        // Momentary center-aligned beveled tab strip (hlwm top bar)
        if let snap = snapshot, !isNotion, (snap.headerType ?? "top_bar_active") != "hud_bar", let ht = snap.headerTabs {
            let drawnLeftX = drawHeaderTabs(
                ctx: ctx,
                ht: ht,
                isNotion: false,
                barW: barW,
                barH: contentH,
                barY: contentY,
                minX: cursorX + 8.0,
                maxRightX: rightLimitX - 6.0,
                textY: wsTextY
            )
            let title = snap.resolvedTitle.trimmingCharacters(in: .whitespacesAndNewlines)
            let titleLimitX = drawnLeftX ?? (rightLimitX - 6.0)
            let maxTitleW = titleLimitX - cursorX - 8.0
            if !title.isEmpty && maxTitleW > 32.0 {
                let titleRect = CGRect(x: cursorX, y: wsTextY, width: maxTitleW, height: max(1.0, contentY + contentH - wsTextY))
                let style = NSMutableParagraphStyle()
                style.lineBreakMode = .byTruncatingTail
                (title as NSString).draw(
                    in: titleRect,
                    withAttributes: [.font: font, .foregroundColor: titleFg, .paragraphStyle: style]
                )
                let drawnTitleW = min(measure(title).width, maxTitleW)
                hitRegions.append(HitRegion(rect: CGRect(x: cursorX, y: contentY, width: drawnTitleW, height: contentH), kind: "title", label: title))
            }
        }
    }

    @discardableResult
    private func drawHeaderTabs(
        ctx: CGContext,
        ht: LiveHudHeaderTabs,
        isNotion: Bool,
        barW: CGFloat,
        barH: CGFloat,
        barY: CGFloat = 0.0,
        minX: CGFloat,
        maxRightX: CGFloat,
        textY: CGFloat
    ) -> CGFloat? {
        let availW = maxRightX - minX
        guard availW > 40.0 else { return nil }

        let scale = max(1.0, window?.backingScaleFactor ?? NSScreen.main?.backingScaleFactor ?? 1.0)
        let px = 1.0 / scale
        let borderT = max(px, (1.0 * scale).rounded() / scale)

        let isGroupActive = ht.active ?? false
        let tabs = ht.tabs ?? []
        let activeIdx = tabs.isEmpty ? 0 : max(0, min(ht.activeTab ?? 0, tabs.count - 1))

        struct TabSegment {
            let text: String
            let width: CGFloat
            let bg: CGColor
            let hi: CGColor
            let lo: CGColor
            let fg: NSColor
            let font: NSFont
            let isTagged: Bool
            let brightMark: Bool
        }

        var items: [TabSegment] = []
        let segGap = tabs.count > 1 ? borderT : 0.0

        if tabs.isEmpty {
            let emptyText = "<empty>"
            let tw = max(110.0, min(220.0, (emptyText as NSString).size(withAttributes: [.font: tabFont]).width + 24.0))
            let bg: CGColor = isNotion
                ? (isGroupActive ? NSColor.notionTabEmptyActBg.cgColor : NSColor.notionTabUnfInactBg.cgColor)
                : NSColor.srgbHex(0x26, 0x26, 0x26).cgColor
            let hi: CGColor = isNotion
                ? (isGroupActive ? NSColor.notionActiveHi.cgColor : NSColor.notionTabUnfInactHi.cgColor)
                : NSColor.srgbHex(0x4c, 0x4c, 0x4c).cgColor
            let lo: CGColor = isNotion
                ? (isGroupActive ? NSColor.notionActiveLo.cgColor : NSColor.notionTabUnfInactLo.cgColor)
                : NSColor.srgbHex(0x10, 0x10, 0x10).cgColor
            let fg: NSColor = isNotion
                ? (isGroupActive ? NSColor.srgbHex(0xd8, 0xd8, 0xf0) : NSColor.srgbHex(0x78, 0x78, 0x8c))
                : .hlwmTagEmptyFg
            items.append(TabSegment(
                text: emptyText,
                width: tw,
                bg: bg,
                hi: hi,
                lo: lo,
                fg: fg,
                font: tabFont,
                isTagged: false,
                brightMark: false
            ))
        } else {
            let tagged = ht.taggedTabs ?? []
            let urgent = ht.urgentTabs ?? []
            let pseudo = ht.pseudoTabs ?? []

            for i in 0..<tabs.count {
                let isSel = (i == activeIdx)
                let isTag = i < tagged.count && tagged[i]
                let isUrg = i < urgent.count && urgent[i]
                let isPsu = i < pseudo.count && pseudo[i]
                let text = isPsu ? "\(tabs[i]) ◰" : tabs[i]

                let bg: CGColor
                let hi: CGColor
                let lo: CGColor
                let fg: NSColor
                let segFont: NSFont

                if isNotion {
                    if isUrg {
                        bg = isSel ? NSColor.notionUrgentTabSelBg.cgColor : NSColor.notionUrgentTabUnselBg.cgColor
                        hi = NSColor.notionUrgentTabBorder.cgColor
                        lo = NSColor.notionUrgentTabBorder.cgColor
                        fg = isSel ? NSColor.white : NSColor.srgbHex(0xee, 0xee, 0xee)
                        segFont = isSel ? tabBoldFont : tabFont
                    } else if isGroupActive && isSel {
                        bg = NSColor.notionActiveMid.cgColor
                        hi = NSColor.notionActiveHi.cgColor
                        lo = NSColor.notionActiveLo.cgColor
                        fg = NSColor.white
                        segFont = tabBoldFont
                    } else if isGroupActive {
                        bg = NSColor.notionTabActInactBg.cgColor
                        hi = NSColor.notionTabActInactHi.cgColor
                        lo = NSColor.notionTabActInactLo.cgColor
                        fg = NSColor.srgbHex(0xc8, 0xc8, 0xdc)
                        segFont = tabFont
                    } else if isSel {
                        bg = NSColor.notionTabUnfActBg.cgColor
                        hi = NSColor.notionTabUnfActHi.cgColor
                        lo = NSColor.notionTabUnfActLo.cgColor
                        fg = NSColor.srgbHex(0xe0, 0xe0, 0xf0)
                        segFont = tabFont
                    } else {
                        bg = NSColor.notionTabUnfInactBg.cgColor
                        hi = NSColor.notionTabUnfInactHi.cgColor
                        lo = NSColor.notionTabUnfInactLo.cgColor
                        fg = NSColor.srgbHex(0x8a, 0x8a, 0x9e)
                        segFont = tabFont
                    }
                } else {
                    if isUrg {
                        bg = NSColor.hlwmTagUrgentBg.cgColor
                        hi = NSColor.srgbHex(0xf0, 0x55, 0x96).cgColor
                        lo = NSColor.srgbHex(0x70, 0x0a, 0x36).cgColor
                        fg = NSColor.white
                        segFont = isSel ? tabBoldFont : tabFont
                    } else if isGroupActive && isSel {
                        bg = NSColor.hlwmTagActiveBg.cgColor
                        hi = NSColor.srgbHex(0x5d, 0x9e, 0x1c).cgColor
                        lo = NSColor.srgbHex(0x1a, 0x32, 0x05).cgColor
                        fg = NSColor.white
                        segFont = tabBoldFont
                    } else if isGroupActive {
                        bg = NSColor.srgbHex(0x26, 0x26, 0x26).cgColor
                        hi = NSColor.srgbHex(0x42, 0x42, 0x42).cgColor
                        lo = NSColor.srgbHex(0x12, 0x12, 0x12).cgColor
                        fg = NSColor.srgbHex(0xd8, 0xd8, 0xd8)
                        segFont = tabFont
                    } else if isSel {
                        bg = NSColor.hlwmTagVisibleBg.cgColor
                        hi = NSColor.srgbHex(0xc0, 0xca, 0x90).cgColor
                        lo = NSColor.srgbHex(0x52, 0x59, 0x30).cgColor
                        fg = .hlwmTagVisibleFg
                        segFont = tabFont
                    } else {
                        bg = NSColor.srgbHex(0x1c, 0x1c, 0x1c).cgColor
                        hi = NSColor.srgbHex(0x32, 0x32, 0x32).cgColor
                        lo = NSColor.srgbHex(0x0d, 0x0d, 0x0d).cgColor
                        fg = .hlwmTagEmptyFg
                        segFont = tabFont
                    }
                }

                let textW = (text as NSString).size(withAttributes: [.font: segFont]).width
                let tw = max(96.0, min(220.0, textW + 24.0))
                items.append(TabSegment(
                    text: text,
                    width: tw,
                    bg: bg,
                    hi: hi,
                    lo: lo,
                    fg: fg,
                    font: segFont,
                    isTagged: isTag,
                    brightMark: isSel || isGroupActive
                ))
            }
        }

        let totalGap = segGap * CGFloat(max(0, items.count - 1))
        let rawTabSum = items.reduce(0.0) { $0 + $1.width }
        let rawGroupW = rawTabSum + totalGap
        let scaleDown = rawGroupW > availW ? max(0.1, (availW - totalGap) / max(1.0, rawTabSum)) : 1.0
        let drawnGroupW = min(availW, rawGroupW)
        let clampedMinX = minX.rounded()
        let maxX = max(clampedMinX, (maxRightX - drawnGroupW).rounded())
        let idealX = ((barW - drawnGroupW) * 0.5).rounded()
        let startX = min(maxX, max(clampedMinX, idealX))
        var gx = ((startX * scale).rounded() / scale)

        ctx.saveGState()
        ctx.setShouldAntialias(false)
        for (idx, item) in items.enumerated() {
            let w = ((item.width * scaleDown) * scale).rounded() / scale
            guard w >= 8.0 else { continue }
            let segRect = CGRect(x: gx, y: barY, width: w, height: barH)
            if !tabs.isEmpty {
                hitRegions.append(HitRegion(
                    rect: segRect,
                    kind: "tab",
                    layer: ht.layer ?? "float",
                    frameId: ht.frameId,
                    windowHash: ht.windowHash,
                    tabIndex: idx,
                    rowKey: "ht:\(ht.frameId ?? "\(ht.windowHash ?? 0)")",
                    label: item.text
                ))
            }
            drawBeveledBox(ctx: ctx, rect: segRect, fill: item.bg, hi: item.hi, lo: item.lo, bevel: borderT)

            if item.isTagged {
                let inset = borderT + max(px, (1.5 * scale).rounded() / scale)
                let arm: CGFloat = 6.0
                let stroke: CGFloat = 2.0
                if segRect.width > inset * 2.0 + arm && segRect.height > inset + arm {
                    let markColor = item.brightMark
                        ? NSColor.white.cgColor
                        : NSColor.srgbHex(0xd8, 0xd8, 0xf0).cgColor
                    ctx.setFillColor(markColor)
                    ctx.fill(CGRect(x: segRect.maxX - inset - arm, y: segRect.minY + inset, width: arm, height: stroke))
                    ctx.fill(CGRect(x: segRect.maxX - inset - stroke, y: segRect.minY + inset, width: stroke, height: arm))
                }
            }

            drawCenteredTabLabel(item.text, in: segRect, font: item.font, color: item.fg)
            gx += w + (idx < items.count - 1 ? segGap : 0.0)
        }
        ctx.restoreGState()
        return startX
    }

    // top_bar_overwrite: tiling segments position-matched along the band with
    // floating rows superimposed (x-offset cascade on overlap). Focus flips both
    // emphasis and z-order: the focused group paints front and bright, the other
    // paints behind and muted.
    private func drawOverwriteBar(ctx: CGContext, snap: LiveHudSnapshot, barW: CGFloat, y: CGFloat, h: CGFloat) {
        let anyFfActive = snap.resolvedFloatingBars.contains { $0.active ?? false }
        if anyFfActive {
            drawTilingRows(ctx: ctx, snap: snap, barW: barW, y: y, h: h, muted: true)
            drawFloatingRows(ctx: ctx, snap: snap, barW: barW, y: y, h: h)
        } else {
            drawFloatingRows(ctx: ctx, snap: snap, barW: barW, y: y, h: h)
            drawTilingRows(ctx: ctx, snap: snap, barW: barW, y: y, h: h, muted: false)
        }
    }

    // top_bar_floating_above: dedicated top-most band. Upper row holds floating rows,
    // lower row holds tiling segments; same focus-driven emphasis flip.
    private func drawFloatingBandBar(ctx: CGContext, snap: LiveHudSnapshot, barW: CGFloat, y: CGFloat, h: CGFloat) {
        let anyFfActive = snap.resolvedFloatingBars.contains { $0.active ?? false }
        let rowH = h * 0.5
        drawFloatingRows(ctx: ctx, snap: snap, barW: barW, y: y, h: rowH)
        drawTilingRows(ctx: ctx, snap: snap, barW: barW, y: y + rowH, h: rowH, muted: anyFfActive)
    }

    private func drawTilingRows(ctx: CGContext, snap: LiveHudSnapshot, barW: CGFloat, y: CGFloat, h: CGFloat, muted: Bool) {
        let msplit = snap.isMsplitHeader
        for f in snap.resolvedFrames {
            if msplit && !f.isTopRow { continue }
            drawPositionedRow(
                ctx: ctx,
                tabs: f.tabs ?? [],
                activeIdx: f.activeTab ?? 0,
                groupActive: f.active,
                tagged: f.taggedTabs ?? [],
                urgent: f.urgentTabs ?? [],
                pseudo: [],
                x: CGFloat(f.x) * barW,
                width: CGFloat(f.w) * barW,
                y: y,
                h: h,
                barW: barW,
                muted: muted,
                rowKey: "tile:\(f.id)",
                layer: "tile",
                frameId: f.id,
                windowHash: nil
            )
        }
    }

    private func drawFloatingRows(
        ctx: CGContext,
        snap: LiveHudSnapshot,
        barW: CGFloat,
        y: CGFloat,
        h: CGFloat,
        regionMin: CGFloat = 0.0,
        regionMax: CGFloat? = nil
    ) {
        let rMax = regionMax ?? barW
        // Cascade geometry in payload order (stable under focus changes), then
        // paint inactive rows first so an active row always lands in front.
        var placed: [(CGFloat, CGFloat)] = []
        var draws: [(LiveHudFloatingBar, CGFloat, CGFloat)] = []
        for b in snap.resolvedFloatingBars {
            let bx = CGFloat(b.x) * barW
            let bw = CGFloat(b.w) * barW
            let overlaps = placed.filter { $0.0 < bx + bw && bx < $0.1 }.count
            placed.append((bx, bx + bw))
            let cx = max(bx + CGFloat(overlaps) * 10.0, regionMin)
            let cw = min(bx + bw, rMax) - cx
            guard cw > 24.0 else { continue }
            draws.append((b, cx, cw))
        }
        var drawIdx = 0
        func paint(_ b: LiveHudFloatingBar, _ cx: CGFloat, _ cw: CGFloat) {
            let rowKey: String
            if let fid = b.frameId {
                rowKey = "float:\(fid)"
            } else if let wh = b.windowHash {
                rowKey = "float:w\(wh)"
            } else {
                rowKey = "float:#\(drawIdx)"
            }
            drawIdx += 1
            drawPositionedRow(
                ctx: ctx,
                tabs: b.tabs ?? [],
                activeIdx: b.activeTab ?? 0,
                groupActive: b.active ?? false,
                tagged: b.taggedTabs ?? [],
                urgent: b.urgentTabs ?? [],
                pseudo: b.pseudoTabs ?? [],
                x: cx,
                width: cw,
                y: y,
                h: h,
                barW: barW,
                muted: !(b.active ?? false),
                rowKey: rowKey,
                layer: "float",
                frameId: b.frameId,
                windowHash: b.windowHash
            )
        }
        for (b, cx, cw) in draws where !(b.active ?? false) {
            paint(b, cx, cw)
        }
        for (b, cx, cw) in draws where (b.active ?? false) {
            paint(b, cx, cw)
        }
    }

    private func drawPositionedRow(
        ctx: CGContext,
        tabs: [String],
        activeIdx: Int,
        groupActive: Bool,
        tagged: [Bool],
        urgent: [Bool],
        pseudo: [Bool],
        x: CGFloat,
        width: CGFloat,
        y: CGFloat,
        h: CGFloat,
        barW: CGFloat,
        muted: Bool,
        rowKey: String,
        layer: String,
        frameId: String?,
        windowHash: Int64?
    ) {
        let scale = max(1.0, window?.backingScaleFactor ?? NSScreen.main?.backingScaleFactor ?? 1.0)
        let px = 1.0 / scale
        let borderT = max(px, (1.0 * scale).rounded() / scale)
        let x0 = max(0.0, x.rounded())
        let availW = min(x + width, barW) - x0
        guard availW > 24.0, h >= 8.0 else { return }
        let names = tabs.isEmpty ? ["<empty>"] : tabs
        let sel = tabs.isEmpty ? -1 : max(0, min(activeIdx, tabs.count - 1))
        let segGap: CGFloat = names.count > 1 ? borderT : 0.0
        var widths: [CGFloat] = []
        widths.reserveCapacity(names.count)
        for (i, raw) in names.enumerated() {
            let isPsu = i < pseudo.count && pseudo[i]
            let text = isPsu ? "\(raw) ◰" : raw
            let wantSelected = i == sel && !muted
            let fnt: NSFont = wantSelected && groupActive ? tabBoldFont : tabFont
            let tw = max(96.0, min(220.0, (text as NSString).size(withAttributes: [.font: fnt]).width + 24.0))
            widths.append(tw)
        }
        let totalGap = segGap * CGFloat(max(0, names.count - 1))
        let rawSum = widths.reduce(0.0, +)
        let scaleDown = rawSum + totalGap > availW ? max(0.1, (availW - totalGap) / max(1.0, rawSum)) : 1.0
        var finalWidths = widths.map { (($0 * scaleDown) * scale).rounded() / scale }

        // In-place accordion hover
        if hoveredRowKey == rowKey && hoveredTabIndex >= 0 && hoveredTabIndex < names.count &&
            names.count > 1 && rawSum + totalGap > availW {
            let hi = hoveredTabIndex
            let usable = max(1.0, availW - totalGap)
            let expW = max(finalWidths[hi], min(widths[hi], usable * 0.5))
            let otherRaw = max(1.0, rawSum - widths[hi])
            let otherScale = max(0.08, max(0.0, usable - expW) / otherRaw)
            for i in 0..<names.count {
                let rawW = (i == hi) ? expW : (widths[i] * otherScale)
                finalWidths[i] = (rawW * scale).rounded() / scale
            }
        }

        var gx = x0
        ctx.saveGState()
        ctx.setShouldAntialias(false)
        for (i, raw) in names.enumerated() {
            let w = finalWidths[i]
            guard w >= 8.0 else { continue }
            let segRect = CGRect(x: gx, y: y, width: min(w, x0 + availW - gx), height: h)
            guard segRect.width >= 8.0 else { break }
            if !tabs.isEmpty {
                hitRegions.append(HitRegion(
                    rect: segRect,
                    kind: "tab",
                    layer: layer,
                    frameId: frameId,
                    windowHash: windowHash,
                    tabIndex: i,
                    rowKey: rowKey,
                    label: raw
                ))
            }
            let isSel = i == sel
            let isTag = i < tagged.count && tagged[i]
            let isUrg = i < urgent.count && urgent[i]
            let isPsu = i < pseudo.count && pseudo[i]
            let text = isPsu ? "\(raw) ◰" : raw
            let bg: CGColor
            let hi: CGColor
            let lo: CGColor
            let fg: NSColor
            let segFont: NSFont
            if isUrg {
                bg = isSel ? NSColor.notionUrgentTabSelBg.cgColor : NSColor.notionUrgentTabUnselBg.cgColor
                hi = NSColor.notionUrgentTabBorder.cgColor
                lo = NSColor.notionUrgentTabBorder.cgColor
                fg = isSel ? NSColor.white : NSColor.srgbHex(0xee, 0xee, 0xee)
                segFont = isSel ? tabBoldFont : tabFont
            } else if muted || tabs.isEmpty {
                bg = NSColor.notionTabUnfInactBg.cgColor
                hi = NSColor.notionTabUnfInactHi.cgColor
                lo = NSColor.notionTabUnfInactLo.cgColor
                fg = NSColor.srgbHex(0x8a, 0x8a, 0x9e)
                segFont = tabFont
            } else if groupActive && isSel {
                bg = NSColor.notionActiveMid.cgColor
                hi = NSColor.notionActiveHi.cgColor
                lo = NSColor.notionActiveLo.cgColor
                fg = NSColor.white
                segFont = tabBoldFont
            } else if groupActive {
                bg = NSColor.notionTabActInactBg.cgColor
                hi = NSColor.notionTabActInactHi.cgColor
                lo = NSColor.notionTabActInactLo.cgColor
                fg = NSColor.srgbHex(0xc8, 0xc8, 0xdc)
                segFont = tabFont
            } else if isSel {
                bg = NSColor.notionTabUnfActBg.cgColor
                hi = NSColor.notionTabUnfActHi.cgColor
                lo = NSColor.notionTabUnfActLo.cgColor
                fg = NSColor.srgbHex(0xe0, 0xe0, 0xf0)
                segFont = tabFont
            } else {
                bg = NSColor.notionTabUnfInactBg.cgColor
                hi = NSColor.notionTabUnfInactHi.cgColor
                lo = NSColor.notionTabUnfInactLo.cgColor
                fg = NSColor.srgbHex(0x8a, 0x8a, 0x9e)
                segFont = tabFont
            }
            drawBeveledBox(ctx: ctx, rect: segRect, fill: bg, hi: hi, lo: lo, bevel: borderT)
            if isTag {
                let inset = borderT + max(px, (1.5 * scale).rounded() / scale)
                let arm: CGFloat = 6.0
                let stroke: CGFloat = 2.0
                if segRect.width > inset * 2.0 + arm && segRect.height > inset + arm {
                    ctx.setFillColor(NSColor.white.cgColor)
                    ctx.fill(CGRect(x: segRect.maxX - inset - arm, y: segRect.minY + inset, width: arm, height: stroke))
                    ctx.fill(CGRect(x: segRect.maxX - inset - stroke, y: segRect.minY + inset, width: stroke, height: arm))
                }
            }
            drawCenteredTabLabel(text, in: segRect, font: segFont, color: fg)
            gx += w + segGap
            if gx >= x0 + availW { break }
        }
        ctx.restoreGState()
    }

    private func drawBeveledBox(
        ctx: CGContext,
        rect: CGRect,
        fill: CGColor?,
        hi: CGColor,
        lo: CGColor,
        bevel t: CGFloat
    ) {
        guard rect.width > 0, rect.height > 0 else { return }
        if let fill {
            ctx.setFillColor(fill)
            ctx.fill(rect)
        }
        ctx.setFillColor(hi)
        ctx.fill(CGRect(x: rect.minX, y: rect.minY, width: rect.width, height: min(t, rect.height)))
        ctx.fill(CGRect(x: rect.minX, y: rect.minY, width: min(t, rect.width), height: rect.height))
        ctx.setFillColor(lo)
        ctx.fill(CGRect(x: rect.minX, y: rect.maxY - t, width: rect.width, height: min(t, rect.height)))
        ctx.fill(CGRect(x: rect.maxX - t, y: rect.minY, width: min(t, rect.width), height: rect.height))
    }

    private func drawCenteredTabLabel(_ rawText: String, in rect: CGRect, font: NSFont, color: NSColor) {
        let pad: CGFloat = 6.0
        let availW = rect.width - pad * 2.0
        guard availW > 8.0 else { return }

        let style = NSMutableParagraphStyle()
        style.alignment = .center
        style.lineBreakMode = .byTruncatingTail
        let attrs: [NSAttributedString.Key: Any] = [
            .font: font,
            .foregroundColor: color,
            .paragraphStyle: style,
        ]
        let textH = (rawText as NSString).size(withAttributes: attrs).height
        let textRect = CGRect(
            x: rect.minX + pad,
            y: rect.minY + max(0.0, ((rect.height - textH) * 0.5).rounded()),
            width: availW,
            height: min(rect.height, textH + 2.0)
        )
        (rawText as NSString).draw(in: textRect, withAttributes: attrs)
    }

    private func measure(_ text: String) -> NSSize {
        let attrs: [NSAttributedString.Key: Any] = [.font: font]
        return (text as NSString).size(withAttributes: attrs)
    }

    private func drawText(_ text: String, x: CGFloat, y: CGFloat, color: NSColor) {
        let attrs: [NSAttributedString.Key: Any] = [
            .font: font,
            .foregroundColor: color,
        ]
        (text as NSString).draw(at: NSPoint(x: x.rounded(), y: y), withAttributes: attrs)
    }
}

final class TopBarWindow: NSPanel {
    private let barView = TopBarView()
    private var lastBarKey: String?
    private let isHeaderOnly: Bool
    private let isBandOnly: Bool

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }

    init(screen: NSScreen, headerOnly: Bool = false, bandOnly: Bool = false) {
        self.isHeaderOnly = headerOnly
        self.isBandOnly = bandOnly
        let rect = TopBarWindow.barFrame(for: screen, isBottom: false)
        super.init(
            contentRect: rect,
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        level = .statusBar
        collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenNone]
        ignoresMouseEvents = false
        acceptsMouseMovedEvents = true
        hidesOnDeactivate = false
        isFloatingPanel = true
        isOpaque = true
        hasShadow = false
        backgroundColor = (headerOnly || bandOnly) ? .notionBarBg : .hlwmBarBg
        isReleasedWhenClosed = false

        barView.isHeaderOnly = headerOnly
        barView.isBandOnly = bandOnly
        barView.frame = NSRect(origin: .zero, size: rect.size)
        barView.autoresizingMask = [.width, .height]
        contentView = barView
    }

    static func barFrame(
        for screen: NSScreen,
        isBottom: Bool,
        rows: Int = 1,
        stackOffsetRows: Int = 0,
        extraTop: CGFloat = 0.0,
        extraBottom: CGFloat = 0.0,
        stackOffsetPx: CGFloat = 0.0
    ) -> NSRect {
        let height = topBarLogicalHeight * CGFloat(max(1, rows)) + max(0.0, extraTop) + max(0.0, extraBottom)
        if isBottom {
            let vf = screen.visibleFrame
            return NSRect(
                x: vf.minX,
                y: vf.minY,
                width: vf.width,
                height: height
            )
        }
        let sf = screen.frame
        return NSRect(
            x: sf.minX,
            y: sf.maxY - height - topBarLogicalHeight * CGFloat(max(0, stackOffsetRows)) - max(0.0, stackOffsetPx),
            width: sf.width,
            height: height
        )
    }

    func syncScreenGeometry(
        _ screen: NSScreen,
        isBottom: Bool = false,
        rows: Int = 1,
        stackOffsetRows: Int = 0,
        extraTop: CGFloat = 0.0,
        extraBottom: CGFloat = 0.0,
        stackOffsetPx: CGFloat = 0.0
    ) {
        let rect = TopBarWindow.barFrame(
            for: screen,
            isBottom: isBottom,
            rows: rows,
            stackOffsetRows: stackOffsetRows,
            extraTop: extraTop,
            extraBottom: extraBottom,
            stackOffsetPx: stackOffsetPx
        )
        if frame != rect {
            setFrame(rect, display: false)
            lastBarKey = nil
        }
    }

    /// Returns true if a native macOS Full-Screen Space or borderless fullscreen app
    /// is covering this screen (layer-0 window matching full screen bounds).
    static func isScreenCoveredByFullscreenApp(_ screen: NSScreen) -> Bool {
        guard let primaryHeight = NSScreen.screens.first?.frame.height else { return false }
        let sf = screen.frame
        // Convert Cocoa bottom-left screen.frame to CoreGraphics top-left coordinates
        let cgScreen = CGRect(
            x: sf.minX,
            y: primaryHeight - sf.maxY,
            width: sf.width,
            height: sf.height
        )

        guard let list = CGWindowListCopyWindowInfo(
            [.optionOnScreenOnly, .excludeDesktopElements],
            kCGNullWindowID
        ) as? [[String: Any]] else {
            return false
        }

        let myPid = getpid()
        let ignoredOwners: Set<String> = [
            "Dock", "Window Server", "SystemUIServer", "Control Center",
            "Notification Center", "Spotlight", "Phoenix", "phoenix-hlwm-bg"
        ]

        for info in list {
            guard let layer = info[kCGWindowLayer as String] as? Int, layer == 0 else { continue }
            if let pid = info[kCGWindowOwnerPID as String] as? pid_t, pid == myPid { continue }
            if let alpha = info[kCGWindowAlpha as String] as? Double, alpha <= 0.01 { continue }
            if let owner = info[kCGWindowOwnerName as String] as? String, ignoredOwners.contains(owner) {
                continue
            }
            guard let boundsDict = info[kCGWindowBounds as String] as? NSDictionary,
                  let rect = CGRect(dictionaryRepresentation: boundsDict) else {
                continue
            }
            // Fullscreen app covers the entire screen including the top bar strip
            if abs(rect.minX - cgScreen.minX) <= 2.0 &&
               abs(rect.minY - cgScreen.minY) <= 1.0 &&
               rect.width >= cgScreen.width - 2.0 &&
               rect.height >= cgScreen.height - 1.0 {
                return true
            }
        }
        return false
    }

    func apply(snapshot: LiveHudSnapshot?, screen: NSScreen, minuteBucket: UInt64, hiddenByFullscreen: Bool = false) {
        if isBandOnly {
            let hdrTop = snapshot?.pad?.resolvedHeaderTop ?? 0.0
            let hdrBottom = snapshot?.pad?.resolvedHeaderBottom ?? 0.0
            syncScreenGeometry(
                screen,
                isBottom: false,
                rows: 1,
                stackOffsetRows: 1,
                extraTop: 0.0,
                extraBottom: hdrBottom,
                stackOffsetPx: hdrTop
            )
            guard let snap = snapshot,
                  !hiddenByFullscreen,
                  snap.isNotionMode,
                  snap.baseHeaderType == "top_bar_floating_below",
                  !snap.resolvedFloatingBars.isEmpty else {
                lastBarKey = nil
                orderOut(nil)
                return
            }
            backgroundColor = .notionBarBg
            let key = snap.notionHeaderBandRenderKey()
            if key != lastBarKey {
                lastBarKey = key
                barView.update(snapshot: snap)
            }
            if !isVisible {
                orderFrontRegardless()
            }
            return
        }
        if isHeaderOnly {
            let hdrTop = snapshot?.pad?.resolvedHeaderTop ?? 0.0
            let baseType = snapshot?.baseHeaderType ?? "top_bar_active"
            let isBelow = baseType == "top_bar_floating_below"
            let hdrBottom = isBelow ? 0.0 : (snapshot?.pad?.resolvedHeaderBottom ?? 0.0)
            syncScreenGeometry(
                screen,
                isBottom: false,
                rows: baseType == "top_bar_floating_above" ? 2 : 1,
                extraTop: hdrTop,
                extraBottom: hdrBottom
            )
            guard let snap = snapshot,
                  !hiddenByFullscreen,
                  snap.isNotionMode else {
                lastBarKey = nil
                orderOut(nil)
                return
            }
            let hType = snap.baseHeaderType
            guard hType != "hud_bar" && hType != "ws_bar" else {
                lastBarKey = nil
                orderOut(nil)
                return
            }
            let isLayeredMode = hType == "top_bar_overwrite" || hType == "top_bar_floating_above" || hType == "top_bar_floating_below"
            // Active mode paints headerTabs only; floating bars must not keep
            // an empty bar visible when nothing is painted from them.
            let hasContent =
                snap.headerTabs != nil ||
                (hType != "top_bar_active" && !snap.resolvedFloatingBars.isEmpty) ||
                (isLayeredMode && !snap.resolvedFrames.isEmpty)
            guard hasContent else {
                lastBarKey = nil
                orderOut(nil)
                return
            }
            backgroundColor = .notionBarBg
            let key = snap.notionHeaderBarRenderKey()
            if key != lastBarKey {
                lastBarKey = key
                barView.update(snapshot: snap)
            }
            if !isVisible {
                orderFrontRegardless()
            }
            return
        }

        syncScreenGeometry(
            screen,
            isBottom: snapshot?.isNotionMode ?? false,
            extraTop: snapshot?.pad?.resolvedBarTop ?? 0.0,
            extraBottom: snapshot?.pad?.resolvedBarBottom ?? 0.0
        )
        guard let snap = snapshot, !hiddenByFullscreen else {
            if snapshot == nil {
                lastBarKey = nil
            }
            orderOut(nil)
            return
        }
        backgroundColor = snap.isNotionMode ? .notionBarBg : .hlwmBarBg
        let key = snap.barRenderKey(minuteBucket: minuteBucket)
        if key != lastBarKey {
            lastBarKey = key
            barView.update(snapshot: snap)
        }
        if !isVisible {
            orderFrontRegardless()
        }
    }
}
