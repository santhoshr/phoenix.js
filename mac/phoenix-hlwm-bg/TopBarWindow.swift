import AppKit
import CoreGraphics
import Foundation

final class TopBarView: NSView {
    private var snapshot: LiveHudSnapshot?
    var isHeaderOnly: Bool = false
    private let font: NSFont = NSFont(name: "Menlo", size: 11.5)
        ?? NSFont.monospacedSystemFont(ofSize: 11.5, weight: .regular)
    private let tabFont: NSFont = NSFont(name: "Menlo", size: 11.0)
        ?? NSFont.monospacedSystemFont(ofSize: 11.0, weight: .regular)
    private let tabBoldFont: NSFont = NSFont(name: "Menlo-Bold", size: 11.0)
        ?? NSFont.monospacedSystemFont(ofSize: 11.0, weight: .bold)

    override var isFlipped: Bool { true }
    override var isOpaque: Bool { true }

    func update(snapshot: LiveHudSnapshot?) {
        self.snapshot = snapshot
        self.needsDisplay = true
    }

    override func draw(_ dirtyRect: NSRect) {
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
        let textY = max(0.0, ((barH - sampleSize.height) * 0.5).rounded())

        if isHeaderOnly {
            if let snap = snapshot, snap.isNotionMode, (snap.headerType ?? "top_bar") != "hud_bar", let ht = snap.headerTabs {
                drawHeaderTabs(
                    ctx: ctx,
                    ht: ht,
                    isNotion: true,
                    barW: barW,
                    barH: barH,
                    minX: 8.0,
                    maxRightX: barW - 8.0,
                    textY: textY
                )
            }
            return
        }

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
                    ctx.fill(CGRect(x: cursorX, y: 0, width: pillW, height: barH))
                    drawText(label, x: cursorX + padX, y: textY, color: .hlwmTagOccupiedFg)
                } else if w.isUrgent {
                    ctx.setFillColor(urgentTagBg.cgColor)
                    ctx.fill(CGRect(x: cursorX, y: 0, width: pillW, height: barH))
                    drawText(label, x: cursorX + padX, y: textY, color: .hlwmTagOccupiedFg)
                } else if w.isVisible {
                    ctx.setFillColor(visibleTagBg.cgColor)
                    ctx.fill(CGRect(x: cursorX, y: 0, width: pillW, height: barH))
                    drawText(label, x: cursorX + padX, y: textY, color: visibleTagFg)
                } else {
                    let fg: NSColor = w.safeCount > 0 ? .hlwmTagOccupiedFg : emptyTagFg
                    drawText(label, x: cursorX + padX, y: textY, color: fg)
                }
                cursorX += pillW
            }

            // Separator after tags
            let sep = "| "
            let sepW = measure(sep).width
            drawText(sep, x: cursorX, y: textY, color: sepFg)
            cursorX += sepW

            // Only show momentary headerTabs inside the main bar when it IS a top bar (!isNotion).
            // In Notion mode, main bar sits at the bottom (notion bar) while headerTabs show in the separate momentary top bar.
            let showInlineHeaderTabs = !isNotion && (snap.headerType ?? "top_bar") != "hud_bar" && snap.headerTabs != nil
            if !showInlineHeaderTabs {
                let title = snap.resolvedTitle.trimmingCharacters(in: .whitespacesAndNewlines)
                if !title.isEmpty {
                    let maxTitleW = max(0.0, barW - cursorX - 180.0)
                    if maxTitleW > 24.0 {
                        let clipped: String
                        if title.count > 64 {
                            clipped = String(title.prefix(63)) + "~"
                        } else {
                            clipped = title
                        }
                        drawText(clipped, x: cursorX, y: textY, color: titleFg)
                    }
                }
            }
        }

        // Compute right-aligned clock width & origin first so centered headerTabs never collide
        let (hhmm, midDate, dd) = formatLocalClockParts()
        var clockX = barW - 6.0
        if !hhmm.isEmpty {
            let sepL = "| "
            let sepR = " |"
            let wSepL = measure(sepL).width
            let wHm = measure(hhmm).width
            let wMid = measure(midDate).width
            let wDd = measure(dd).width
            let wSepR = measure(sepR).width
            let totalW = wSepL + wHm + wMid + wDd + wSepR
            clockX = max(cursorX + 8.0, barW - totalW - 6.0)
            var rx = clockX

            drawText(sepL, x: rx, y: textY, color: sepFg)
            rx += wSepL
            drawText(hhmm, x: rx, y: textY, color: titleFg)
            rx += wHm
            drawText(midDate, x: rx, y: textY, color: dateMidFg)
            rx += wMid
            drawText(dd, x: rx, y: textY, color: titleFg)
            rx += wDd
            drawText(sepR, x: rx, y: textY, color: sepFg)
        }

        // Momentary center-aligned beveled tab strip (hlwm top bar)
        if let snap = snapshot, !isNotion, (snap.headerType ?? "top_bar") != "hud_bar", let ht = snap.headerTabs {
            let drawnLeftX = drawHeaderTabs(
                ctx: ctx,
                ht: ht,
                isNotion: false,
                barW: barW,
                barH: barH,
                minX: cursorX + 8.0,
                maxRightX: clockX - 8.0,
                textY: textY
            )
            let title = snap.resolvedTitle.trimmingCharacters(in: .whitespacesAndNewlines)
            let titleLimitX = drawnLeftX ?? (clockX - 8.0)
            let maxTitleW = titleLimitX - cursorX - 8.0
            if !title.isEmpty && maxTitleW > 32.0 {
                let titleRect = CGRect(x: cursorX, y: textY, width: maxTitleW, height: barH - textY)
                let style = NSMutableParagraphStyle()
                style.lineBreakMode = .byTruncatingTail
                (title as NSString).draw(
                    in: titleRect,
                    withAttributes: [.font: font, .foregroundColor: titleFg, .paragraphStyle: style]
                )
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
            let segRect = CGRect(x: gx, y: 0.0, width: w, height: barH)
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

final class TopBarWindow: NSWindow {
    private let barView = TopBarView()
    private var lastBarKey: String?
    private let isHeaderOnly: Bool

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }

    init(screen: NSScreen, headerOnly: Bool = false) {
        self.isHeaderOnly = headerOnly
        let rect = TopBarWindow.barFrame(for: screen, isBottom: false)
        super.init(
            contentRect: rect,
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        level = .statusBar
        collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenNone]
        ignoresMouseEvents = true
        isOpaque = true
        hasShadow = false
        backgroundColor = headerOnly ? .notionBarBg : .hlwmBarBg
        isReleasedWhenClosed = false

        barView.isHeaderOnly = headerOnly
        barView.frame = NSRect(origin: .zero, size: rect.size)
        barView.autoresizingMask = [.width, .height]
        contentView = barView
    }

    static func barFrame(for screen: NSScreen, isBottom: Bool) -> NSRect {
        if isBottom {
            let vf = screen.visibleFrame
            return NSRect(
                x: vf.minX,
                y: vf.minY,
                width: vf.width,
                height: topBarLogicalHeight
            )
        }
        let sf = screen.frame
        return NSRect(
            x: sf.minX,
            y: sf.maxY - topBarLogicalHeight,
            width: sf.width,
            height: topBarLogicalHeight
        )
    }

    func syncScreenGeometry(_ screen: NSScreen, isBottom: Bool = false) {
        let rect = TopBarWindow.barFrame(for: screen, isBottom: isBottom)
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
        if isHeaderOnly {
            syncScreenGeometry(screen, isBottom: false)
            guard let snap = snapshot,
                  !hiddenByFullscreen,
                  snap.isNotionMode,
                  (snap.headerType ?? "top_bar") != "hud_bar",
                  snap.headerTabs != nil else {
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

        syncScreenGeometry(screen, isBottom: snapshot?.isNotionMode ?? false)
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
