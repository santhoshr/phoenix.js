import AppKit
import CoreGraphics
import Foundation

struct TabDragSource {
    let screenId: String
    let layer: String // "tile" | "float" | "active"
    let frameId: String?
    let windowHash: Int64?
    let tabIndex: Int?
    let label: String
    let isNotion: Bool

    func toDict() -> [String: Any] {
        var d: [String: Any] = ["layer": layer]
        if let fid = frameId { d["frameId"] = fid }
        if let wh = windowHash { d["windowHash"] = wh }
        if let ti = tabIndex { d["tabIndex"] = ti }
        return d
    }
}

private final class DragGhostView: NSView {
    private let tabFont: NSFont = NSFont(name: "Menlo-Bold", size: 11.0)
        ?? NSFont.monospacedSystemFont(ofSize: 11.0, weight: .bold)
    var displayText: String = ""
    var isNotion: Bool = false

    override var isFlipped: Bool { true }
    override var isOpaque: Bool { false }

    func preferredSize(for text: String) -> CGSize {
        let measured = (text as NSString).size(withAttributes: [.font: tabFont]).width
        let w = max(72.0, min(220.0, (measured + 20.0).rounded()))
        return CGSize(width: w, height: 20.0)
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }
        ctx.clear(bounds)
        let scale = max(1.0, window?.backingScaleFactor ?? NSScreen.main?.backingScaleFactor ?? 1.0)
        let borderT = max(1.0 / scale, (1.0 * scale).rounded() / scale)

        let bg: CGColor = isNotion ? NSColor.notionActiveMid.cgColor : NSColor.hlwmTagActiveBg.cgColor
        let hi: CGColor = isNotion ? NSColor.notionActiveHi.cgColor : NSColor.srgbHex(0x5d, 0x9e, 0x1c).cgColor
        let lo: CGColor = isNotion ? NSColor.notionActiveLo.cgColor : NSColor.srgbHex(0x1a, 0x32, 0x05).cgColor

        ctx.setShouldAntialias(false)
        ctx.setFillColor(bg)
        ctx.fill(bounds)
        ctx.setFillColor(hi)
        ctx.fill(CGRect(x: 0, y: 0, width: bounds.width, height: borderT))
        ctx.fill(CGRect(x: 0, y: 0, width: borderT, height: bounds.height))
        ctx.setFillColor(lo)
        ctx.fill(CGRect(x: 0, y: bounds.height - borderT, width: bounds.width, height: borderT))
        ctx.fill(CGRect(x: bounds.width - borderT, y: 0, width: borderT, height: bounds.height))

        let pad: CGFloat = 6.0
        let style = NSMutableParagraphStyle()
        style.alignment = .center
        style.lineBreakMode = .byTruncatingTail
        let attrs: [NSAttributedString.Key: Any] = [
            .font: tabFont,
            .foregroundColor: NSColor.white,
            .paragraphStyle: style,
        ]
        let textH = (displayText as NSString).size(withAttributes: attrs).height
        let textRect = CGRect(
            x: pad,
            y: max(0.0, ((bounds.height - textH) * 0.5).rounded()),
            width: max(8.0, bounds.width - pad * 2.0),
            height: min(bounds.height, textH + 2.0)
        )
        (displayText as NSString).draw(in: textRect, withAttributes: attrs)
    }
}

private final class DragGhostWindow: NSPanel {
    private let ghostView = DragGhostView()

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }

    init() {
        super.init(
            contentRect: CGRect(x: 0, y: 0, width: 120, height: 20),
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.statusWindow)) + 2)
        collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle, .fullScreenAuxiliary]
        ignoresMouseEvents = true
        hidesOnDeactivate = false
        isOpaque = false
        backgroundColor = .clear
        hasShadow = true
        alphaValue = 0.80
        isReleasedWhenClosed = false
        contentView = ghostView
    }

    func show(text: String, isNotion: Bool, screenPoint: CGPoint) {
        let size = ghostView.preferredSize(for: text)
        let origin = CGPoint(x: (screenPoint.x + 12.0).rounded(), y: (screenPoint.y - size.height - 14.0).rounded())
        let rect = CGRect(origin: origin, size: size)
        let needsRedraw = ghostView.displayText != text || ghostView.isNotion != isNotion || frame.size != size
        ghostView.displayText = text
        ghostView.isNotion = isNotion
        setFrame(rect, display: false)
        if needsRedraw {
            ghostView.needsDisplay = true
        }
        if !isVisible {
            orderFront(nil)
        }
    }
}

final class TabDragCoordinator {
    static let shared = TabDragCoordinator()

    private final class WeakBox<T: AnyObject> {
        weak var value: T?
        init(_ value: T) { self.value = value }
    }

    private var topBarViews: [WeakBox<TopBarView>] = []
    private var bgViews: [WeakBox<DesktopBgView>] = []
    private var ghostWindow: DragGhostWindow?

    func register(topBarView: TopBarView) {
        topBarViews.removeAll { $0.value == nil || $0.value === topBarView }
        topBarViews.append(WeakBox(topBarView))
    }

    func register(bgView: DesktopBgView) {
        bgViews.removeAll { $0.value == nil || $0.value === bgView }
        bgViews.append(WeakBox(bgView))
    }

    func updateDragGhost(source: TabDragSource, screenPoint: CGPoint, forceFloat: Bool) {
        let base = source.label.trimmingCharacters(in: .whitespacesAndNewlines)
        let text = forceFloat ? "⧉ \(base.isEmpty ? "Window" : base)" : (base.isEmpty ? "Window" : base)
        let gw = ghostWindow ?? {
            let w = DragGhostWindow()
            ghostWindow = w
            return w
        }()
        gw.show(text: text, isNotion: source.isNotion, screenPoint: screenPoint)
    }

    func hideDragGhost() {
        ghostWindow?.orderOut(nil)
    }

    func postHudClick(_ dict: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: dict),
              let json = String(data: data, encoding: .utf8) else { return }
        DistributedNotificationCenter.default().postNotificationName(
            Notification.Name("org.khirviko.Phoenix.hudClick"),
            object: json,
            userInfo: nil,
            deliverImmediately: true
        )
    }

    func finishDrag(source: TabDragSource, screenPoint: CGPoint, forceFloat: Bool) {
        guard let dst = resolveDrop(screenPoint: screenPoint, forceFloat: forceFloat) else { return }
        var payload: [String: Any] = [
            "kind": "tabMove",
            "screen": source.screenId,
            "src": source.toDict(),
            "dst": dst,
        ]
        if forceFloat {
            payload["forceFloat"] = true
        }
        postHudClick(payload)
    }

    private func resolveDrop(screenPoint: CGPoint, forceFloat: Bool) -> [String: Any]? {
        topBarViews.removeAll { $0.value == nil }
        bgViews.removeAll { $0.value == nil }

        // 1. Check visible TopBar windows first (unless forceFloat, which always targets the screen point)
        if !forceFloat {
            for box in topBarViews {
                guard let view = box.value,
                      let win = view.window,
                      win.isVisible,
                      win.frame.contains(screenPoint) else { continue }
                let winPt = win.convertPoint(fromScreen: screenPoint)
                let localPt = view.convert(winPt, from: nil)
                if let dst = view.dropTargetAt(localPt) {
                    return dst
                }
            }
        }

        // 2. Check DesktopBg windows (tiled frames or normalized screen point)
        for box in bgViews {
            guard let view = box.value,
                  let win = view.window,
                  win.isVisible,
                  win.frame.contains(screenPoint) else { continue }
            let winPt = win.convertPoint(fromScreen: screenPoint)
            let localPt = view.convert(winPt, from: nil)
            if let dst = view.dropTargetAt(localPt, forceFloat: forceFloat) {
                return dst
            }
        }

        return nil
    }
}

final class DesktopBgView: NSView {
    private var snapshot: LiveHudSnapshot?
    private var visibleAreaInView: CGRect = .zero
    private let tabFont: NSFont = NSFont(name: "Menlo", size: 11.0)
        ?? NSFont.monospacedSystemFont(ofSize: 11.0, weight: .regular)
    private let tabBoldFont: NSFont = NSFont(name: "Menlo-Bold", size: 11.0)
        ?? NSFont.monospacedSystemFont(ofSize: 11.0, weight: .bold)

    private var pendingDragStart: CGPoint = .zero
    private var pendingDragSource: TabDragSource?
    private var pendingClickPayload: [String: Any]?
    private var isDragging: Bool = false

    override var isFlipped: Bool { true }
    override var isOpaque: Bool { !(snapshot?.isWallpaperEnabled ?? false) }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        TabDragCoordinator.shared.register(bgView: self)
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        TabDragCoordinator.shared.register(bgView: self)
    }

    private func msplitStripLayout(
        f: LiveHudFrame,
        snap: LiveHudSnapshot,
        x0: CGFloat,
        y0: CGFloat,
        w: CGFloat,
        h: CGFloat,
        scale: CGFloat
    ) -> (bandRect: CGRect, tabRects: [CGRect], muted: Bool) {
        let px = 1.0 / scale
        let borderT = max(px, (1.0 * scale).rounded() / scale)
        let hdrTop = snap.pad?.resolvedHeaderTop ?? 0.0
        let hdrBottom = snap.pad?.resolvedHeaderBottom ?? 0.0
        let bandH = min(h, topBarLogicalHeight + hdrTop + hdrBottom)
        let contentY = y0 + min(hdrTop, bandH)
        let contentH = max(1.0, min(topBarLogicalHeight, bandH - min(hdrTop, bandH)))
        let muted = snap.baseHeaderType != "top_bar_active" && snap.resolvedFloatingBars.contains { $0.active ?? false }
        let tabs = f.tabs ?? []
        let names = tabs.isEmpty ? ["<empty>"] : tabs
        let sel = tabs.isEmpty ? -1 : max(0, min(f.activeTab ?? 0, tabs.count - 1))
        let segGap: CGFloat = names.count > 1 ? borderT : 0.0
        var widths: [CGFloat] = []
        widths.reserveCapacity(names.count)
        for (i, raw) in names.enumerated() {
            let wantSelected = (i == sel) && !muted
            let fnt: NSFont = (wantSelected && f.active) ? tabBoldFont : tabFont
            let tw = max(96.0, min(220.0, (raw as NSString).size(withAttributes: [.font: fnt]).width + 24.0))
            widths.append(tw)
        }
        let totalGap = segGap * CGFloat(max(0, names.count - 1))
        let rawSum = widths.reduce(0.0, +)
        let scaleDown = rawSum + totalGap > w ? max(0.1, (w - totalGap) / max(1.0, rawSum)) : 1.0
        let finalWidths = widths.map { (($0 * scaleDown) * scale).rounded() / scale }
        let drawnW = min(w, finalWidths.reduce(0.0, +) + totalGap)
        let startX: CGFloat = (snap.baseHeaderType == "top_bar_active")
            ? (((x0 + (w - drawnW) * 0.5) * scale).rounded() / scale)
            : x0
        var gx = startX
        var rects: [CGRect] = []
        rects.reserveCapacity(names.count)
        for (i, tw) in finalWidths.enumerated() {
            let rw = max(4.0, min(tw, x0 + w - gx))
            rects.append(CGRect(x: gx, y: contentY, width: rw, height: contentH))
            gx += tw + (i < finalWidths.count - 1 ? segGap : 0.0)
        }
        return (CGRect(x: x0, y: y0, width: w, height: bandH), rects, muted)
    }

    private func hitTestFrame(_ pt: CGPoint) -> (frame: LiveHudFrame, tabIndex: Int, onTabStrip: Bool)? {
        guard let snap = snapshot, !snap.resolvedFrames.isEmpty else { return nil }
        let area = visibleAreaInView.width > 0 ? visibleAreaInView : bounds
        guard area.width > 0, area.height > 0 else { return nil }
        let scale = max(1.0, window?.backingScaleFactor ?? NSScreen.main?.backingScaleFactor ?? 1.0)
        let tabBarH = snap.resolvedTabBarHeight

        if !snap.isNotionMode {
            let tbars = snap.resolvedTitleBars
            for tb in tbars.reversed() {
                let bx0 = area.minX + CGFloat(tb.x) * area.width
                let by0 = area.minY + CGFloat(tb.y) * area.height
                let bx1 = area.minX + CGFloat(tb.x + tb.w) * area.width
                let by1 = area.minY + CGFloat(tb.y + tb.h) * area.height
                if pt.x >= bx0, pt.x <= bx1, pt.y >= by0, pt.y <= by1,
                   let f = snap.resolvedFrames.first(where: { $0.id == tb.frameId }) {
                    let tabs = tb.tabs ?? []
                    let count = max(1, tabs.count)
                    let bw = max(1.0, bx1 - bx0)
                    let segIdx = max(0, min(count - 1, Int(((pt.x - bx0) / bw) * CGFloat(count))))
                    let idxs = tb.tabIndices ?? []
                    let realIdx = segIdx < idxs.count ? idxs[segIdx] : segIdx
                    return (f, realIdx, true)
                }
            }
            for tb in tbars.reversed() {
                let tx0 = area.minX + CGFloat(tb.resolvedTileX) * area.width
                let ty0 = area.minY + CGFloat(tb.resolvedTileY) * area.height
                let tx1 = area.minX + CGFloat(tb.resolvedTileX + tb.resolvedTileW) * area.width
                let ty1 = area.minY + CGFloat(tb.resolvedTileY + tb.resolvedTileH) * area.height
                if pt.x >= tx0, pt.x <= tx1, pt.y >= ty0, pt.y <= ty1,
                   let f = snap.resolvedFrames.first(where: { $0.id == tb.frameId }) {
                    let idxs = tb.tabIndices ?? []
                    let activeSeg = max(0, min(tb.activeTab ?? 0, max(0, idxs.count - 1)))
                    let realIdx = activeSeg < idxs.count ? idxs[activeSeg] : (f.activeTab ?? 0)
                    var sameFrameCount = 0
                    for other in tbars where other.frameId == tb.frameId {
                        sameFrameCount += 1
                        if sameFrameCount > 1 { break }
                    }
                    return (f, realIdx, sameFrameCount > 1)
                }
            }
        }

        for f in snap.resolvedFrames {
            let x0 = area.minX + CGFloat(f.x) * area.width
            let y0 = area.minY + CGFloat(f.y) * area.height
            let x1 = area.minX + CGFloat(f.x + f.w) * area.width
            let y1 = area.minY + CGFloat(f.y + f.h) * area.height
            guard pt.x >= x0, pt.x <= x1, pt.y >= y0, pt.y <= y1 else { continue }
            var tabIdx = f.activeTab ?? 0
            var onStrip = false
            if snap.isNotionMode && !snap.shouldSkipFrameHeaderStrip(f),
               let tabs = f.tabs, !tabs.isEmpty {
                if snap.isMsplitHeader && !f.isTopRow {
                    let layout = msplitStripLayout(f: f, snap: snap, x0: x0, y0: y0, w: x1 - x0, h: y1 - y0, scale: scale)
                    for (i, tr) in layout.tabRects.enumerated() where i < tabs.count {
                        if tr.contains(pt) {
                            tabIdx = i
                            onStrip = true
                            break
                        }
                    }
                } else if pt.y <= y0 + tabBarH {
                    let fw = max(1.0, x1 - x0)
                    tabIdx = max(0, min(tabs.count - 1, Int(((pt.x - x0) / fw) * CGFloat(tabs.count))))
                    onStrip = true
                }
            }
            return (f, tabIdx, onStrip)
        }
        return nil
    }

    func dropTargetAt(_ pt: CGPoint, forceFloat: Bool) -> [String: Any]? {
        let area = visibleAreaInView.width > 0 ? visibleAreaInView : bounds
        guard area.width > 0, area.height > 0 else { return nil }
        let nx = Double(max(0.0, min(1.0, (pt.x - area.minX) / area.width)))
        let ny = Double(max(0.0, min(1.0, (pt.y - area.minY) / area.height)))
        if forceFloat {
            return ["kind": "point", "nx": nx, "ny": ny]
        }
        if let hit = hitTestFrame(pt) {
            var dst: [String: Any] = [
                "kind": "tab",
                "layer": "tile",
                "frameId": hit.frame.id,
                "nx": nx,
                "ny": ny,
            ]
            if hit.onTabStrip {
                dst["tabIndex"] = hit.tabIndex
            }
            return dst
        }
        return ["kind": "point", "nx": nx, "ny": ny]
    }

    override func mouseDown(with event: NSEvent) {
        guard let snap = snapshot, !snap.resolvedFrames.isEmpty else { return }
        let pt = convert(event.locationInWindow, from: nil)
        guard let hit = hitTestFrame(pt) else { return }
        let screenId = snap.screen ?? ""
        let clickPayload: [String: Any] = [
            "kind": "tab",
            "screen": screenId,
            "layer": "tile",
            "frameId": hit.frame.id,
            "tabIndex": hit.tabIndex,
        ]
        // Only start a drag if the frame actually has a tab
        let hasTabs = (hit.frame.count > 0) || !(hit.frame.tabs?.isEmpty ?? true)
        if !hasTabs {
            TabDragCoordinator.shared.postHudClick(clickPayload)
            return
        }
        let tabLabel: String
        if let tabs = hit.frame.tabs, hit.tabIndex >= 0, hit.tabIndex < tabs.count {
            tabLabel = tabs[hit.tabIndex]
        } else {
            tabLabel = hit.frame.title ?? hit.frame.id
        }
        pendingDragStart = NSEvent.mouseLocation
        pendingDragSource = TabDragSource(
            screenId: screenId,
            layer: "tile",
            frameId: hit.frame.id,
            windowHash: nil,
            tabIndex: hit.tabIndex,
            label: tabLabel,
            isNotion: snap.isNotionMode
        )
        pendingClickPayload = clickPayload
        isDragging = false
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
            TabDragCoordinator.shared.postHudClick(clickPayload)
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

        if snapshot?.isWallpaperEnabled ?? false {
            ctx.clear(bounds)
        } else {
            ctx.setFillColor(NSColor.hlwmDesktopBg.cgColor)
            ctx.fill(bounds)
        }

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

        drawHlwmTitleBars(ctx: ctx, snap: snap, vis: vis, scale: scale)
    }

    private func drawHlwmTitleBars(ctx: CGContext, snap: LiveHudSnapshot, vis: CGRect, scale: CGFloat) {
        let tbars = snap.resolvedTitleBars
        guard !tbars.isEmpty else { return }

        let px = 1.0 / scale
        let borderT = max(px, (1.0 * scale).rounded() / scale)
        let ordered = tbars.sorted { !$0.isActive && $1.isActive }

        ctx.setShouldAntialias(false)

        for tb in ordered {
            let tabs = tb.tabs ?? []
            guard !tabs.isEmpty else { continue }

            let fx = vis.minX + CGFloat(tb.x) * vis.width
            let fy = vis.minY + CGFloat(tb.y) * vis.height
            let fw = CGFloat(tb.w) * vis.width
            let fh = CGFloat(tb.h) * vis.height

            let x0 = (fx * scale).rounded() / scale
            let y0 = (fy * scale).rounded() / scale
            let x1 = ((fx + fw) * scale).rounded() / scale
            let y1 = ((fy + fh) * scale).rounded() / scale
            let w = x1 - x0
            let h = y1 - y0
            guard w >= 8.0, h >= 8.0 else { continue }

            let count = tabs.count
            let activeIdx = max(0, min(tb.activeTab ?? 0, count - 1))
            let segW = w / CGFloat(count)
            let bottomSchemeOuter: CGColor = tb.isActive
                ? NSColor.hlwmDecActiveOuter.cgColor
                : NSColor.hlwmDecNormalOuter.cgColor

            for i in 0..<count {
                let sx = ((x0 + CGFloat(i) * segW) * scale).rounded() / scale
                let sxEnd = (i == count - 1) ? x1 : (((x0 + CGFloat(i + 1) * segW) * scale).rounded() / scale)
                let segRect = CGRect(x: sx, y: y0, width: max(4.0, sxEnd - sx), height: h)
                let isSel = (i == activeIdx)
                let isUrgent = (tb.urgentTabs != nil && i < tb.urgentTabs!.count) ? tb.urgentTabs![i] : false
                let isTagged = (tb.taggedTabs != nil && i < tb.taggedTabs!.count) ? tb.taggedTabs![i] : false
                let isPseudo = (tb.pseudoTabs != nil && i < tb.pseudoTabs!.count) ? tb.pseudoTabs![i] : false

                let bg: CGColor
                let outer: CGColor
                let fg: NSColor
                let font: NSFont

                if isUrgent {
                    bg = NSColor.hlwmDecUrgentBg.cgColor
                    outer = NSColor.hlwmDecUrgentOuter.cgColor
                    fg = .hlwmDecActiveFg
                    font = isSel ? tabBoldFont : tabFont
                } else if tb.isActive && isSel {
                    bg = NSColor.hlwmDecActiveBg.cgColor
                    outer = NSColor.hlwmDecActiveOuter.cgColor
                    fg = .hlwmDecActiveFg
                    font = tabBoldFont
                } else if tb.isActive {
                    bg = NSColor.hlwmDecActTabBg.cgColor
                    outer = NSColor.hlwmDecActTabOuter.cgColor
                    fg = .hlwmDecActTabFg
                    font = tabFont
                } else if isSel {
                    bg = NSColor.hlwmDecNormalBg.cgColor
                    outer = NSColor.hlwmDecNormalOuter.cgColor
                    fg = .hlwmDecNormalFg
                    font = tabFont
                } else {
                    bg = NSColor.hlwmDecNormTabBg.cgColor
                    outer = NSColor.hlwmDecNormalOuter.cgColor
                    fg = .hlwmDecNormalFg
                    font = tabFont
                }

                // Fill tab background
                ctx.setFillColor(bg)
                ctx.fill(segRect)

                // 1px outer border on top, left, right (matching herbstluftwm theme.cpp)
                ctx.setFillColor(outer)
                ctx.fill(CGRect(x: segRect.minX, y: segRect.minY, width: segRect.width, height: min(borderT, segRect.height)))
                ctx.fill(CGRect(x: segRect.minX, y: segRect.minY, width: min(borderT, segRect.width), height: segRect.height))
                ctx.fill(CGRect(x: segRect.maxX - borderT, y: segRect.minY, width: min(borderT, segRect.width), height: segRect.height))

                // Unselected tabs in tabbed_max draw scheme.outer_color along bottom; selected tab opens into client
                if !isSel {
                    ctx.setFillColor(isUrgent ? NSColor.hlwmDecUrgentOuter.cgColor : bottomSchemeOuter)
                    ctx.fill(CGRect(x: segRect.minX, y: segRect.maxY - borderT, width: segRect.width, height: min(borderT, segRect.height)))
                }

                if isTagged {
                    let inset = borderT + max(px, (1.5 * scale).rounded() / scale)
                    let arm: CGFloat = 6.0
                    let stroke: CGFloat = 2.0
                    if segRect.width > inset * 2.0 + arm && segRect.height > inset + arm {
                        let markColor = (tb.isActive || isSel)
                            ? NSColor.white.cgColor
                            : NSColor.hlwmDecMarkDim.cgColor
                        ctx.setFillColor(markColor)
                        ctx.fill(CGRect(x: segRect.maxX - inset - arm, y: segRect.minY + inset, width: arm, height: stroke))
                        ctx.fill(CGRect(x: segRect.maxX - inset - stroke, y: segRect.minY + inset, width: stroke, height: arm))
                    }
                }

                let labelText = isPseudo ? "\(tabs[i]) ◰" : tabs[i]
                drawLeftTabLabel(labelText, in: segRect, font: font, color: fg)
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
        if snap.isWallpaperEnabled {
            ctx.clear(bounds)
        } else {
            ctx.setFillColor(NSColor.notionDesktopBg.cgColor)
            ctx.fill(bounds)
        }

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

            // Frame client well background (skip when wallpaper transparency is enabled so desktop shows through)
            if !snap.isWallpaperEnabled {
                ctx.setFillColor(NSColor.notionFrameBg.cgColor)
                ctx.fill(CGRect(x: x0, y: y0, width: w, height: h))
            }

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
            // (hidden whenever floating windows / Scratchpad / overlay headers are visible,
            // or for top-row frames in *_msplit modes where top-row headers live in the top bar)
            if snap.shouldSkipFrameHeaderStrip(f) {
                continue
            }
            let tabs = f.tabs ?? []
            let activeIdx = max(0, min(f.activeTab ?? 0, max(0, tabs.count - 1)))

            if snap.isMsplitHeader && !f.isTopRow {
                let layout = msplitStripLayout(f: f, snap: snap, x0: x0, y0: y0, w: w, h: h, scale: scale)
                ctx.setFillColor(NSColor.notionBarBg.cgColor)
                ctx.fill(layout.bandRect)
                let names = tabs.isEmpty ? ["<empty>"] : tabs
                let sel = tabs.isEmpty ? -1 : activeIdx
                for (i, raw) in names.enumerated() where i < layout.tabRects.count {
                    let segRect = layout.tabRects[i]
                    guard segRect.width >= 8.0 else { break }
                    let isSel = (i == sel)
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
                    } else if layout.muted {
                        bg = isSel ? NSColor.notionTabUnfActBg.cgColor : NSColor.notionTabUnfInactBg.cgColor
                        hi = isSel ? NSColor.notionTabUnfActHi.cgColor : NSColor.notionTabUnfInactHi.cgColor
                        lo = isSel ? NSColor.notionTabUnfActLo.cgColor : NSColor.notionTabUnfInactLo.cgColor
                        fg = isSel ? NSColor.srgbHex(0x8a, 0x8a, 0x9e) : NSColor.srgbHex(0x6c, 0x6c, 0x7e)
                        font = tabFont
                    } else if f.active && isSel {
                        bg = NSColor.notionActiveMid.cgColor
                        hi = NSColor.notionActiveHi.cgColor
                        lo = NSColor.notionActiveLo.cgColor
                        fg = NSColor.notionActiveFg
                        font = tabBoldFont
                    } else if f.active {
                        bg = NSColor.notionTabActInactBg.cgColor
                        hi = NSColor.notionTabActInactHi.cgColor
                        lo = NSColor.notionTabActInactLo.cgColor
                        fg = NSColor.notionTabActInactFg
                        font = tabFont
                    } else if isSel {
                        bg = NSColor.notionTabUnfActBg.cgColor
                        hi = NSColor.notionTabUnfActHi.cgColor
                        lo = NSColor.notionTabUnfActLo.cgColor
                        fg = NSColor.notionTabUnfActFg
                        font = tabFont
                    } else {
                        bg = NSColor.notionTabUnfInactBg.cgColor
                        hi = NSColor.notionTabUnfInactHi.cgColor
                        lo = NSColor.notionTabUnfInactLo.cgColor
                        fg = NSColor.notionTabUnfInactFg
                        font = tabFont
                    }
                    drawBeveledBox(ctx: ctx, rect: segRect, fill: bg, hi: hi, lo: lo, bevel: borderT)
                    let isTagged = !tabs.isEmpty && (f.taggedTabs != nil && i < f.taggedTabs!.count) ? f.taggedTabs![i] : false
                    if isTagged {
                        let inset = borderT + max(px, (1.5 * scale).rounded() / scale)
                        let arm: CGFloat = 6.0
                        let stroke: CGFloat = 2.0
                        if segRect.width > inset * 2.0 + arm && segRect.height > inset + arm {
                            let markColor = (!layout.muted && (isSel || f.active))
                                ? NSColor.white.cgColor
                                : NSColor.srgbHex(0xd8, 0xd8, 0xf0).cgColor
                            ctx.setFillColor(markColor)
                            ctx.fill(CGRect(x: segRect.maxX - inset - arm, y: segRect.minY + inset, width: arm, height: stroke))
                            ctx.fill(CGRect(x: segRect.maxX - inset - stroke, y: segRect.minY + inset, width: stroke, height: arm))
                        }
                    }
                    drawCenteredTabLabel(raw, in: segRect, font: font, color: fg)
                }
                continue
            }

            let stripH = min(tabBarH, h)
            let stripY = y0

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
                        fg = NSColor.notionActiveFg
                        font = tabBoldFont
                    } else if f.active {
                        bg = NSColor.notionTabActInactBg.cgColor
                        hi = NSColor.notionTabActInactHi.cgColor
                        lo = NSColor.notionTabActInactLo.cgColor
                        fg = NSColor.notionTabActInactFg
                        font = tabFont
                    } else if isSel {
                        bg = NSColor.notionTabUnfActBg.cgColor
                        hi = NSColor.notionTabUnfActHi.cgColor
                        lo = NSColor.notionTabUnfActLo.cgColor
                        fg = NSColor.notionTabUnfActFg
                        font = tabFont
                    } else {
                        bg = NSColor.notionTabUnfInactBg.cgColor
                        hi = NSColor.notionTabUnfInactHi.cgColor
                        lo = NSColor.notionTabUnfInactLo.cgColor
                        fg = NSColor.notionTabUnfInactFg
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

    private func drawLeftTabLabel(_ rawText: String, in rect: CGRect, font: NSFont, color: NSColor) {
        let pad: CGFloat = 7.0
        let availW = rect.width - pad * 2.0
        guard availW > 8.0 else { return }

        let style = NSMutableParagraphStyle()
        style.alignment = .left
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
        let transparent = snap.isWallpaperEnabled
        isOpaque = !transparent
        backgroundColor = transparent ? .clear : (snap.isNotionMode ? .notionDesktopBg : .hlwmDesktopBg)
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
