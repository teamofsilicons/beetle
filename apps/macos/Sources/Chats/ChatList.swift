import AppKit
import SwiftUI

/// The chats under the search and the filters, the pinned ones first. Only those in sight have a row on the page
/// (`ChatListRow`), and one that goes out of sight is the next that comes in: to scroll the list, or to make it wider, lays
/// out nothing but a few layers. What stands over the chats and what is found after them are SwiftUI's.
struct ChatList<Head: View, Tail: View>: NSViewRepresentable {
    var chats: [RailItem]
    /// VoiceOver goes through all of them, so they are all there.
    var all: Bool
    /// The chat that was just left with Esc: the keys are the list's, on it.
    var left: String?
    @ViewBuilder var head: () -> Head
    @ViewBuilder var tail: () -> Tail

    func makeNSView(context: Context) -> ListScroll { ListScroll(frame: .zero) }
    func updateNSView(_ v: ListScroll, context: Context) {
        v.page.show(chats, all: all, head: AnyView(VStack(spacing: 1) { head() }.tint(Ui.accent)), tail: AnyView(VStack(spacing: 1) { tail() }.tint(Ui.accent)), eased: context.transaction.animation != nil)
        guard let left else { return }
        // (Once what is shown in the window has changed.)
        DispatchQueue.main.async { [weak v] in
            guard Beetle.nav.left == left else { return }
            Beetle.nav.left = nil
            v?.page.take(left)
        }
    }
    func sizeThatFits(_ p: ProposedViewSize, nsView: ListScroll, context: Context) -> CGSize? { p.replacingUnspecifiedDimensions(by: CGSize(width: 300, height: 400)) }
}

final class ListScroll: NSScrollView {
    let page = ListPage()
    private var heard: NSObjectProtocol?

    override init(frame: NSRect) {
        super.init(frame: frame)
        drawsBackground = false
        hasVerticalScroller = true
        autohidesScrollers = true
        horizontalScrollElasticity = .none
        automaticallyAdjustsContentInsets = false
        contentView.postsBoundsChangedNotifications = true
        documentView = page
        heard = NotificationCenter.default.addObserver(forName: NSView.boundsDidChangeNotification, object: contentView, queue: nil) { [weak self] _ in MainActor.assumeIsolated { self?.page.moved() } }
    }
    required init?(coder: NSCoder) { nil }
    deinit { if let heard { NotificationCenter.default.removeObserver(heard) } }

    private var was = NSSize.zero
    override func tile() {
        super.tile()
        guard contentView.bounds.size != was else { return }
        was = contentView.bounds.size
        page.refit()
    }
}

final class ListPage: NSView {
    private static let side: CGFloat = 8, under: CGFloat = 10, step = ChatListRow.tall + 1
    /// The line after the pinned chats, with the room over and under it.
    private static let line: CGFloat = 12

    private var chats: [RailItem] = [], pinned = 0, all = false
    private let head = ListHost(rootView: AnyView(EmptyView())), tail = ListHost(rootView: AnyView(EmptyView()))
    private let parting = NSView()
    private var rows: [String: ChatListRow] = [:], spare: [ChatListRow] = []
    private var top: CGFloat = 0
    private var over: String?

    override var isFlipped: Bool { true }
    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        parting.wantsLayer = true
        addSubview(parting)
        for h in [head, tail] { h.grew = { [weak self] in self?.refit() }; addSubview(h) }
    }
    required init?(coder: NSCoder) { nil }

    private var seen: NSRect { (enclosingScrollView as? ListScroll)?.contentView.bounds ?? .zero }
    private var inner: CGFloat { seen.width - Self.side * 2 }

    func show(_ new: [RailItem], all: Bool, head h: AnyView, tail t: AnyView, eased: Bool) {
        let before = eased ? spots() : [:]
        self.all = all
        if chats != new { chats = new; pinned = new.prefix { $0.pin != nil }.count }
        head.show(h); tail.show(t)
        refit()
        if eased { ease(from: before) }
    }

    // ---------- where the chats are ----------

    private func y(_ i: Int) -> CGFloat { top + CGFloat(i) * Self.step + (i >= pinned && pinned > 0 ? Self.line : 0) }

    /// Lays it all out again: another width, other chats, or something over or under them got taller.
    func refit() {
        let wide = inner
        guard wide > 1, window != nil else { return }
        let h = head.fit(wide), t = tail.fit(wide)
        top = h > 0 ? h + 1 : 0
        put(head, NSRect(x: Self.side, y: 0, width: wide, height: h))
        let parted = pinned > 0 && pinned < chats.count
        parting.isHidden = !parted
        if parted { put(parting, NSRect(x: Self.side + 10, y: y(pinned) - Self.line + 5, width: wide - 20, height: 1)) }
        var end = y(chats.count)
        if !parted, pinned > 0 { end -= Self.line }
        put(tail, NSRect(x: Self.side, y: end, width: wide, height: t))
        end += t > 0 ? t : chats.isEmpty ? 0 : -1
        let size = NSSize(width: seen.width, height: max(end + Self.under, seen.height))
        if frame.size != size { setFrameSize(size) }
        if let clip = enclosingScrollView?.contentView, clip.bounds.maxY > size.height, clip.bounds.minY > 0 {
            clip.scroll(to: NSPoint(x: 0, y: max(0, size.height - clip.bounds.height)))
            enclosingScrollView?.reflectScrolledClipView(clip)
        }
        tile()
    }
    private func put(_ v: NSView, _ f: NSRect) { if v.frame != f { v.frame = f } }

    /// The rows in sight, and one or two on either side.
    private func tile() {
        let s = all ? bounds : seen.insetBy(dx: 0, dy: -Self.step * 1.5), wide = inner
        guard wide > 1, window != nil else { return }
        // (The first that may be in sight: the line between the two kinds is no taller than a row.)
        var i = max(0, Int((s.minY - top - Self.line) / Self.step) - 1), want: [Int] = []
        while i < chats.count, y(i) < s.maxY { if y(i) + ChatListRow.tall > s.minY { want.append(i) }; i += 1 }
        let keys = Set(want.map { chats[$0].key })
        for (key, r) in rows where !keys.contains(key) && !(r.busy && chats.contains { $0.key == key }) {
            r.rest()
            rows[key] = nil
            spare.append(r)
        }
        for i in want {
            let item = chats[i], f = NSRect(x: Self.side, y: y(i), width: wide, height: ChatListRow.tall)
            if let r = rows[item.key] { put(r, f); r.show(item); continue }
            let r = spare.popLast() ?? ChatListRow(frame: f)
            put(r, f)
            if r.superview == nil { addSubview(r) }
            r.isHidden = false
            r.show(item)
            rows[item.key] = r
        }
        for (key, r) in rows where !keys.contains(key) { if let i = chats.firstIndex(where: { $0.key == key }) { put(r, NSRect(x: Self.side, y: y(i), width: wide, height: ChatListRow.tall)) } }
    }

    override func viewDidMoveToWindow() { super.viewDidMoveToWindow(); paint(); refit() }
    override func viewDidChangeEffectiveAppearance() { super.viewDidChangeEffectiveAppearance(); paint() }
    private func paint() { effectiveAppearance.performAsCurrentDrawingAppearance { parting.layer?.backgroundColor = NSColor(Ui.border).cgColor } }

    // ---------- the keyboard ----------

    /// The keys go to this chat's row, or to the first there is.
    func take(_ key: String) {
        guard let i = chats.firstIndex(where: { $0.key == key }) ?? (chats.isEmpty ? nil : 0) else { return }
        give(i)
    }
    /// The next one, or the one before; at either end it stays.
    func step(_ by: Int, from key: String?) {
        guard let i = chats.firstIndex(where: { $0.key == key }), chats.indices.contains(i + by) else { return }
        give(i + by)
    }
    private func give(_ i: Int) {
        scrollToVisible(NSRect(x: 0, y: y(i) - 4, width: 1, height: ChatListRow.tall + 8))
        tile()
        rows[chats[i].key]?.take()
    }

    // ---------- moving there ----------

    private func spots() -> [String: CGFloat] {
        let s = seen
        return rows.filter { $0.value.frame.intersects(s) }.mapValues { $0.frame.minY - s.minY }
    }

    /// The chats are already in their places; each is drawn on its way there, and one that is new comes in.
    private func ease(from before: [String: CGFloat]) {
        guard !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion, window != nil else { return }
        for (key, at) in spots() {
            guard let l = rows[key]?.layer else { continue }
            if let was = before[key] {
                if abs(was - at) > 0.5 { l.add(Slide.from(was - at, "transform.translation.y", time: 0.22), forKey: nil) }
            } else {
                let fade = CABasicAnimation(keyPath: "opacity")
                fade.fromValue = 0; fade.toValue = 1; fade.duration = 0.2
                l.add(fade, forKey: nil)
            }
        }
    }

    // ---------- the pointer ----------

    func moved() {
        guard window != nil else { return }
        tile()
        look()
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.filter { $0.owner === self }.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseMoved, .mouseEnteredAndExited, .activeInActiveApp, .inVisibleRect], owner: self))
    }
    override func mouseMoved(with e: NSEvent) { hover(at: e.locationInWindow) }
    override func mouseEntered(with e: NSEvent) { hover(at: e.locationInWindow) }
    override func mouseExited(with e: NSEvent) { hover(nil) }
    /// (The list moved under it.)
    private func look() {
        guard over != nil, let w = window else { return }
        let p = w.mouseLocationOutsideOfEventStream
        hover(at: p)
        // Its page is made once the list stands still.
        ChatDeck.near(over)
    }

    private func hover(at p: NSPoint) {
        let q = convert(p, from: nil)
        hover(seen.contains(q) ? rows.first { $0.value.frame.contains(q) }?.key : nil)
    }
    private func hover(_ key: String?) {
        guard key != over else { return }
        if let over { rows[over]?.over = false }
        over = key
        if let key { rows[key]?.over = true }
        ChatDeck.near(key)
    }

    // ---------- VoiceOver ----------

    override func accessibilityRole() -> NSAccessibility.Role? { .list }
    override func accessibilityLabel() -> String? { "Chats" }
    /// From top to bottom, in whatever order they came on the page.
    override func accessibilityChildren() -> [Any]? {
        let on = rows.values.sorted { $0.frame.minY < $1.frame.minY }.map { $0 as Any }
        return NSAccessibility.unignoredChildren(from: [head as Any] + on + [tail as Any])
    }
}

/// What SwiftUI draws in the list, as tall as it is at this width.
private final class ListHost: NSHostingView<AnyView> {
    var grew: () -> Void = {}
    private var content = AnyView(EmptyView()), wide: CGFloat = 0, tall: CGFloat = 0, fitting = false, asked = false

    required init(rootView: AnyView) {
        super.init(rootView: rootView)
        sizingOptions = [.intrinsicContentSize]
        safeAreaRegions = []
        autoresizingMask = []
    }
    required init?(coder: NSCoder) { nil }

    func show(_ c: AnyView) { content = c; wide = 0 }

    func fit(_ w: CGFloat) -> CGFloat {
        // (With nothing in it, it is as tall in any width.)
        guard w != wide, wide == 0 || tall > 0 || w < 1 else { return tall }
        wide = w
        fitting = true
        rootView = AnyView(content.frame(width: w).fixedSize(horizontal: false, vertical: true)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { [weak self] h in if let self, abs(h - self.tall) > 0.5 { self.grow() } }
            .frame(minHeight: 0, maxHeight: .infinity, alignment: .top))
        tall = max(0, intrinsicContentSize.height.rounded(.up))
        fitting = false
        isHidden = tall == 0
        return tall
    }

    override func invalidateIntrinsicContentSize() {
        super.invalidateIntrinsicContentSize()
        if !fitting { grow() }
    }
    private func grow() {
        guard !asked else { return }
        asked = true
        RunLoop.main.perform(inModes: [.common]) { [weak self] in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.asked = false
                self.wide = 0
                self.grew()
            }
        }
    }
}
