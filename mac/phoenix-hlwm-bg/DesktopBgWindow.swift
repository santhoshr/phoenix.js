import AppKit
import CoreGraphics
import Foundation

final class DesktopBgView: NSView {
    private var snapshot: LiveHudSnapshot?
    private var visibleAreaInView: CGRect = .zero
    private let tabFont: NSFont = NSFont(name: "Menlo", size: 11.0)
        ?? NSFont.monospacedSystemFont(ofSize: 11.0, weight: .regular)
    private let tabBoldFont: NSFont = NSFont(name: "Menlo-Bold", size: 11.0)
        ?? NSFont.monospacedSystemFont(ofSize: 11.0, weight: .bold)

    override var isFlipped: Bool { true }
    override var isOpaque: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func mouseDown(with event: NSEvent) {
        guard let snap = snapshot, !snap.resolvedFrames.isEmpty else { return }
        let pt = convert(event.locationInWindow, from: nil)
        let area = visibleAreaInView.width > 0 ? visibleAreaInView : bounds
        guard area.width > 0, area.height > 0 else { return }
        let tabBarH = snap.resolvedTabBarHeight
        for f in snap.resolvedFrames {
            let x0 = area.minX + CGFloat(f.x) * area.width
            let y0 = area.minY + CGFloat(f.y) * area.height
            let x1 = area.minX + CGFloat(f.x + f.w) * area.width
            let y1 = area.minY + CGFloat(f.y + f.h) * area.height
            guard pt.x >= x0, pt.x <= x1, pt.y >= y0, pt.y <= y1 else { continue }
            var tabIdx = f.activeTab ?? 0
            if snap.isNotionMode && !(snap.hideTilingHeaders ?? false),
               let tabs = f.tabs, !tabs.isEmpty, pt.y <= y0 + tabBarH {
                let fw = max(1.0, x1 - x0)
                tabIdx = max(0, min(tabs.count - 1, Int(((pt.x - x0) / fw) * CGFloat(tabs.count))))
            }
            let payload: [String: Any] = [
                "kind": "tab",
                "screen": snap.screen ?? "",
                "layer": "tile",
                "frameId": f.id,
                "tabIndex": tabIdx,
            ]
            if let data = try? JSONSerialization.data(withJSONObject: payload),
               let json = String(data: data, encoding: .utf8) {
                DistributedNotificationCenter.default().postNotificationName(
                    Notification.Name("org.khirviko.Phoenix.hudClick"),
                    object: json,
                    userInfo: nil,
                    deliverImmediately: true
                )
            }
            return
        }
    }

    func update(snapshot: LiveHudSnapshot?, visibleAreaInView: CGRect) {
        self.snapshot = snapshot
        self.visibleAreaInView = visibleAreaInView
        self.needsDisplay = true
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }

        if let snap = snapshot, snap.isNotionMode {
            drawNotionLookNewviolet(ctx: ctx, snap: snap)
            return
        }

        // Opaque herbstluftwm #5A8E3A desktop backdrop
        ctx.setFillColor(NSColor.hlwmDesktopBg.cgColor)
        ctx.fill(bounds)

        guard let snap = snapshot else { return }
        let frames = snap.resolvedFrames
        guard !frames.isEmpty else { return }

        let vis = visibleAreaInView.width > 0 && visibleAreaInView.height > 0
            ? visibleAreaInView
            : bounds
        let scale = max(1.0, window?.backingScaleFactor ?? NSScreen.main?.backingScaleFactor ?? 1.0)

        let multiple = frames.count > 1
        let gap = CGFloat(snap.resolvedGap)
        let framePad: CGFloat = gap > 0 ? min(6.0, max(1.0, gap * 0.5)) : 0.0

        // Unfocused frames first, active frame on top (matches desktop_bg.rs)
        let ordered = frames.sorted { !$0.active && $1.active }

        // Exact herbstluftwm defaults: frame_border_width = 1, frame_transparent_width = 5
        let outerT = max(1.0 / scale, (1.0 * scale).rounded() / scale)
        let innerT = max(2.0 / scale, (5.0 * scale).rounded() / scale)

        ctx.setShouldAntialias(false)

        for f in ordered {
            // show_frame_decorations = focused_if_multiple
            let show = f.count > 0 || (f.active && multiple)
            if !show { continue }

            var fx = vis.minX + CGFloat(f.x) * vis.width - framePad
            var fy = vis.minY + CGFloat(f.y) * vis.height - framePad
            var fw = CGFloat(f.w) * vis.width + framePad * 2.0
            var fh = CGFloat(f.h) * vis.height + framePad * 2.0

            if fx < vis.minX {
                fw -= (vis.minX - fx)
                fx = vis.minX
            }
            if fy < vis.minY {
                fh -= (vis.minY - fy)
                fy = vis.minY
            }
            fw = max(2.0, min(vis.maxX - fx, fw))
            fh = max(2.0, min(vis.maxY - fy, fh))

            let x0 = (fx * scale).rounded() / scale
            let y0 = (fy * scale).rounded() / scale
            let x1 = ((fx + fw) * scale).rounded() / scale
            let y1 = ((fy + fh) * scale).rounded() / scale

            if f.active {
                drawHollowRect(
                    ctx: ctx,
                    x0: x0 + outerT, y0: y0 + outerT,
                    x1: x1 - outerT, y1: y1 - outerT,
                    thickness: innerT,
                    color: NSColor.hlwmInnerActive.cgColor
                )
                drawHollowRect(
                    ctx: ctx,
                    x0: x0, y0: y0, x1: x1, y1: y1,
                    thickness: outerT,
                    color: NSColor.hlwmOuterActive.cgColor
                )
            } else if f.urgent == true {
                drawHollowRect(
                    ctx: ctx,
                    x0: x0 + outerT, y0: y0 + outerT,
                    x1: x1 - outerT, y1: y1 - outerT,
                    thickness: innerT,
                    color: NSColor.hlwmInnerUrgent.cgColor
                )
                drawHollowRect(
                    ctx: ctx,
                    x0: x0, y0: y0, x1: x1, y1: y1,
                    thickness: outerT,
                    color: NSColor.hlwmOuterUrgent.cgColor
                )
            } else {
                drawHollowRect(
                    ctx: ctx,
                    x0: x0 + outerT, y0: y0 + outerT,
                    x1: x1 - outerT, y1: y1 - outerT,
                    thickness: innerT,
                    color: NSColor.hlwmInnerNormal.cgColor
                )
                drawHollowRect(
                    ctx: ctx,
                    x0: x0, y0: y0, x1: x1, y1: y1,
                    thickness: outerT,
                    color: NSColor.hlwmOuterNormal.cgColor
                )
            }
        }
    }

    private func drawHollowRect(
        ctx: CGContext,
        x0: CGFloat,
        y0: CGFloat,
        x1: CGFloat,
        y1: CGFloat,
        thickness t: CGFloat,
        color: CGColor
    ) {
        guard x1 > x0, y1 > y0, t > 0 else { return }
        ctx.setFillColor(color)

        let topH = min(t, y1 - y0)
        // Top edge
        ctx.fill(CGRect(x: x0, y: y0, width: x1 - x0, height: topH))

        // Bottom edge
        let botY = max(y0 + topH, y1 - t)
        if y1 > botY {
            ctx.fill(CGRect(x: x0, y: botY, width: x1 - x0, height: y1 - botY))
        }

        // Middle vertical span between top and bottom edges
        let midY0 = y0 + topH
        let midY1 = botY
        if midY1 > midY0 {
            let leftW = min(t, x1 - x0)
            ctx.fill(CGRect(x: x0, y: midY0, width: leftW, height: midY1 - midY0))

            let rightX = max(x0 + leftW, x1 - t)
            if x1 > rightX {
                ctx.fill(CGRect(x: rightX, y: midY0, width: x1 - rightX, height: midY1 - midY0))
            }
        }
    }

    // MARK: - NotionWM look_newviolet HiDPI renderer

    private func drawNotionLookNewviolet(ctx: CGContext, snap: LiveHudSnapshot) {
        ctx.setFillColor(NSColor.notionDesktopBg.cgColor)
        ctx.fill(bounds)

        let frames = snap.resolvedFrames
        guard !frames.isEmpty else { return }

        let vis = visibleAreaInView.width > 0 && visibleAreaInView.height > 0
            ? visibleAreaInView
            : bounds
        let scale = max(1.0, window?.backingScaleFactor ?? NSScreen.main?.backingScaleFactor ?? 1.0)
        let px = 1.0 / scale
        let tabBarH = max(16.0, snap.resolvedTabBarHeight)

        let ordered = frames.sorted { !$0.active && $1.active }
        ctx.setShouldAntialias(false)

        for f in ordered {
            let fx = (vis.minX + CGFloat(f.x) * vis.width)
            let fy = (vis.minY + CGFloat(f.y) * vis.height)
            let fw = CGFloat(f.w) * vis.width
            let fh = CGFloat(f.h) * vis.height

            let x0 = (fx * scale).rounded() / scale
            let y0 = (fy * scale).rounded() / scale
            let x1 = ((fx + fw) * scale).rounded() / scale
            let y1 = ((fy + fh) * scale).rounded() / scale
            let w = x1 - x0
            let h = y1 - y0
            guard w >= 4.0, h >= 4.0 else { continue }

            // Frame client well background (visible when frame is empty)
            ctx.setFillColor(NSColor.notionFrameBg.cgColor)
            ctx.fill(CGRect(x: x0, y: y0, width: w, height: h))

            // 1pt outer beveled frame border around the frame
            let borderT = max(px, (1.0 * scale).rounded() / scale)
            drawBeveledBox(
                ctx: ctx,
                rect: CGRect(x: x0, y: y0, width: w, height: h),
                fill: nil,
                hi: f.active ? NSColor.notionActiveHi.cgColor : NSColor.notionNormalHi.cgColor,
                lo: f.active ? NSColor.notionActiveLo.cgColor : NSColor.notionNormalLo.cgColor,
                bevel: borderT
            )

            // Segmented look_newviolet tab strip along the top edge of the frame
            // (hidden whenever floating windows / Scratchpad / overlay headers are visible)
            if snap.hideTilingHeaders ?? false {
                continue
            }
            let stripH = min(tabBarH, h)
            let stripY = y0
            let tabs = f.tabs ?? []
            let activeIdx = max(0, min(f.activeTab ?? 0, max(0, tabs.count - 1)))

            if tabs.isEmpty {
                let segRect = CGRect(x: x0, y: stripY, width: w, height: stripH)
                drawBeveledBox(
                    ctx: ctx,
                    rect: segRect,
                    fill: f.active ? NSColor.notionTabEmptyActBg.cgColor : NSColor.notionTabUnfInactBg.cgColor,
                    hi: f.active ? NSColor.notionActiveHi.cgColor : NSColor.notionTabUnfInactHi.cgColor,
                    lo: f.active ? NSColor.notionActiveLo.cgColor : NSColor.notionTabUnfInactLo.cgColor,
                    bevel: borderT
                )
                drawCenteredTabLabel(
                    "<empty>",
                    in: segRect,
                    font: tabFont,
                    color: f.active ? NSColor.srgbHex(0xd8, 0xd8, 0xf0) : NSColor.srgbHex(0x78, 0x78, 0x8c)
                )
            } else {
                let count = tabs.count
                let gap = count > 1 ? max(px, (1.0 * scale).rounded() / scale) : 0.0
                let totalGaps = gap * CGFloat(count - 1)
                let segW = max(12.0, (w - totalGaps) / CGFloat(count))

                for i in 0..<count {
                    let sx = ((x0 + CGFloat(i) * (segW + gap)) * scale).rounded() / scale
                    let sxEnd = (i == count - 1) ? x1 : (((x0 + CGFloat(i) * (segW + gap) + segW) * scale).rounded() / scale)
                    let segRect = CGRect(x: sx, y: stripY, width: max(4.0, sxEnd - sx), height: stripH)
                    let isSel = (i == activeIdx)
                    let isUrgent = (f.urgentTabs != nil && i < f.urgentTabs!.count) ? f.urgentTabs![i] : false

                    let bg: CGColor
                    let hi: CGColor
                    let lo: CGColor
                    let fg: NSColor
                    let font: NSFont

                    if isUrgent {
                        bg = isSel ? NSColor.notionUrgentTabSelBg.cgColor : NSColor.notionUrgentTabUnselBg.cgColor
                        hi = NSColor.notionUrgentTabBorder.cgColor
                        lo = NSColor.notionUrgentTabBorder.cgColor
                        fg = isSel ? NSColor.white : NSColor.srgbHex(0xee, 0xee, 0xee)
                        font = isSel ? tabBoldFont : tabFont
                    } else if f.active && isSel {
                        bg = NSColor.notionActiveMid.cgColor
                        hi = NSColor.notionActiveHi.cgColor
                        lo = NSColor.notionActiveLo.cgColor
                        fg = NSColor.white
                        font = tabBoldFont
                    } else if f.active {
                        bg = NSColor.notionTabActInactBg.cgColor
                        hi = NSColor.notionTabActInactHi.cgColor
                        lo = NSColor.notionTabActInactLo.cgColor
                        fg = NSColor.srgbHex(0xc8, 0xc8, 0xdc)
                        font = tabFont
                    } else if isSel {
                        bg = NSColor.notionTabUnfActBg.cgColor
                        hi = NSColor.notionTabUnfActHi.cgColor
                        lo = NSColor.notionTabUnfActLo.cgColor
                        fg = NSColor.srgbHex(0xe0, 0xe0, 0xf0)
                        font = tabFont
                    } else {
                        bg = NSColor.notionTabUnfInactBg.cgColor
                        hi = NSColor.notionTabUnfInactHi.cgColor
                        lo = NSColor.notionTabUnfInactLo.cgColor
                        fg = NSColor.srgbHex(0x8a, 0x8a, 0x9e)
                        font = tabFont
                    }

                    drawBeveledBox(ctx: ctx, rect: segRect, fill: bg, hi: hi, lo: lo, bevel: borderT)
                    let isTagged = (f.taggedTabs != nil && i < f.taggedTabs!.count) ? f.taggedTabs![i] : false
                    if isTagged {
                        let inset = borderT + max(px, (1.5 * scale).rounded() / scale)
                        let arm: CGFloat = 6.0
                        let stroke: CGFloat = 2.0
                        if segRect.width > inset * 2.0 + arm && segRect.height > inset + arm {
                            let markColor = (isSel || f.active)
                                ? NSColor.white.cgColor
                                : NSColor.srgbHex(0xd8, 0xd8, 0xf0).cgColor
                            ctx.setFillColor(markColor)
                            ctx.fill(CGRect(x: segRect.maxX - inset - arm, y: segRect.minY + inset, width: arm, height: stroke))
                            ctx.fill(CGRect(x: segRect.maxX - inset - stroke, y: segRect.minY + inset, width: stroke, height: arm))
                        }
                    }
                    drawCenteredTabLabel(tabs[i], in: segRect, font: font, color: fg)
                }
            }
        }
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
        // Top & left highlight
        ctx.setFillColor(hi)
        ctx.fill(CGRect(x: rect.minX, y: rect.minY, width: rect.width, height: min(t, rect.height)))
        ctx.fill(CGRect(x: rect.minX, y: rect.minY, width: min(t, rect.width), height: rect.height))
        // Bottom & right shadow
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
}

final class DesktopBgWindow: NSPanel {
    private let bgView = DesktopBgView()
    private var lastFramesKey: String?
    private var lastVisibleArea: CGRect = .zero

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }

    init(screen: NSScreen) {
        super.init(
            contentRect: screen.frame,
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        // Sit just above Finder's desktop icon window (still far below normal app windows)
        // so clicks on empty frames and fnwm frame tab strips reach DesktopBgView instead of Finder.
        level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopIconWindow)) + 1)
        collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenNone]
        ignoresMouseEvents = false
        hidesOnDeactivate = false
        isOpaque = true
        hasShadow = false
        backgroundColor = .hlwmDesktopBg
        isReleasedWhenClosed = false

        bgView.frame = NSRect(origin: .zero, size: screen.frame.size)
        bgView.autoresizingMask = [.width, .height]
        contentView = bgView

        syncScreenGeometry(screen)
    }

    func syncScreenGeometry(_ screen: NSScreen) {
        let sf = screen.frame
        if frame != sf {
            setFrame(sf, display: false)
        }
        let vf = screen.visibleFrame
        // Convert Cocoa bottom-left visibleFrame into flipped top-left coords relative to screen.frame
        let visInView = CGRect(
            x: vf.minX - sf.minX,
            y: sf.maxY - vf.maxY,
            width: vf.width,
            height: vf.height
        )
        if visInView != lastVisibleArea {
            lastVisibleArea = visInView
            lastFramesKey = nil
        }
    }

    func apply(snapshot: LiveHudSnapshot?, screen: NSScreen) {
        syncScreenGeometry(screen)
        guard let snap = snapshot else {
            lastFramesKey = nil
            orderOut(nil)
            return
        }
        backgroundColor = snap.isNotionMode ? .notionDesktopBg : .hlwmDesktopBg
        let key = snap.framesRenderKey()
        if key != lastFramesKey {
            lastFramesKey = key
            bgView.update(snapshot: snap, visibleAreaInView: lastVisibleArea)
        }
        if !isVisible {
            orderBack(nil)
        }
    }
}
