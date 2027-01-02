import AppKit
import SwiftUI

/// What a chat's row says, in words.
struct RowSays: Equatable {
    var item: RailItem
    var draft: String?
    var on = false
    /// A call is going on in the group, and what the silicon does now.
    var call = false
    var does: String?

    var words: String {
        if let draft { return draft }
        if item.unfinished { return "Not deployed yet" }
        guard let last = item.last else { return item.isSilicon ? (item.accountId ?? "") : "" }
        if last.mine { return "You: \(last.text)" }
        if item.isGroup, let from = last.from { return "\(from.firstName): \(last.text)" }
        return last.text
    }

    /// The whole of it for VoiceOver.
    var spoken: String {
        "\(item.name)\(call ? ", on a call" : "")\(item.pin != nil ? ", pinned" : "")\(item.request ? ", new" : "")\(item.muted ? ", muted" : ""). \(draft != nil ? "Draft. " : "")\(words)\(item.unread > 0 ? ". \(item.unread) unread" : "")"
    }
}

/// A chat in the list, drawn without SwiftUI, as a message that is only words is (`PlainRow`): who it is with, what was
/// said last, and how it is there. Everything on it is drawn once; a list made wider or narrower moves it.
final class ChatListRow: NSView, NSDraggingSource {
    static let tall: CGFloat = 50, face: CGFloat = 36
    /// Where its picture is, and its words.
    private static let at = CGPoint(x: 8, y: 7), words: CGFloat = 54
    /// A chat on its way to another place in the list.
    static let chat = NSPasteboard.PasteboardType("com.teamofsilicons.beetle.chat")

    private(set) var says: RowSays?
    var key: String? { says?.item.key }
    /// The pointer is on it, or presses it.
    var over = false { didSet { if over != oldValue { fill() } } }
    private var pressed = false { didSet { if pressed != oldValue { fill() } } }
    /// It can't be given to another chat now: it is dragged, or the keyboard is on it.
    var busy: Bool { carried || window?.firstResponder === self }
    private var carried = false { didSet { alphaValue = carried ? 0.4 : 1 } }

    private let ground = StillShape(), face = StampLayer(), hole = StillShape(), dot = StillShape()
    private let name: CutLine, time: CutLine, draft: CutLine, words: CutLine
    private let marks = (0..<3).map { _ in StampLayer() }, missed = StampLayer(), chip = StampLayer(), count = StampLayer()
    private var moving: NSHostingView<Avatar>?
    private var turn = 0

    override var isFlipped: Bool { true }
    override init(frame: NSRect) {
        let all = CALayer()
        name = CutLine(in: all); time = CutLine(in: all); draft = CutLine(in: all); words = CutLine(in: all)
        super.init(frame: frame)
        wantsLayer = true
        let lines = all.sublayers ?? [], others: [CALayer] = [ground, face, hole, dot, missed, chip, count]
        for l in others + marks + lines { layer?.addSublayer(l) }
        registerForDraggedTypes([.fileURL, Self.chat])
    }
    required init?(coder: NSCoder) { nil }

    // ---------- what it shows ----------

    func show(_ item: RailItem) {
        guard says?.item != item else { return }
        if says?.item.key != item.key { over = false; pressed = false }
        if says?.item.pfp != item.pfp || says?.item.key != item.key { failed = false }
        look(item)
    }

    /// Only it looks at what is being written in its chat, at what its silicon does and at whether it is the one open:
    /// a letter typed or another chat opened draws the rows it is about, not the list.
    private func look(_ item: RailItem) {
        turn += 1
        let t = turn
        let now = withObservationTracking {
            RowSays(item: item, draft: Beetle.repo.draftPreview(for: item), on: Beetle.nav.page?.chatKey == item.key,
                    call: item.isGroup && Beetle.calls.going(item.key) != nil, does: item.isSilicon ? AtWork.shared.doing(item.handle, item.state)?.say : nil)
        } onChange: { [weak self] in
            DispatchQueue.main.async { MainActor.assumeIsolated { if let self, self.turn == t, let i = self.says?.item { self.look(i) } } }
        }
        guard now != says else { return }
        let old = says
        says = now
        draw(old)
    }

    /// Put away: nothing it was about draws it any more.
    func rest() {
        turn += 1
        says = nil
        over = false; pressed = false
        isHidden = true
    }

    private var dark: Bool { effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua }
    private var dense: CGFloat { window?.backingScaleFactor ?? 2 }
    private static func tall(_ s: TypeStyle) -> CGFloat { let f = s.native; return f.ascender - f.descender + f.leading }
    private static let label = tall(Txt.label), small = tall(Txt.small)

    /// Draws what is another than it was.
    private func draw(_ old: RowSays?) {
        guard let s = says, window != nil else { drawn = nil; return }
        let i = s.item, was = old?.item, scale = dense, dark = dark
        drawn = (dark, scale)
        effectiveAppearance.performAsCurrentDrawingAppearance {
            if was?.who != i.who || was?.isGroup != i.isGroup { drawFace() }
            if was?.name != i.name || (was?.unread ?? 0 > 0) != (i.unread > 0) || was == nil { name.put(i.name, Txt.label.weight(i.unread > 0 ? 650 : 550), scale: scale) }
            // (On the darker grey of the open chat the quiet words are a step darker.)
            let turned = old?.on != s.on, blue = s.on ? Ui.accentStrong : Ui.accent
            let hot = i.unread > 0 && !i.muted, at = i.last?.at
            if turned || was?.last?.at != at || (was.map { $0.unread > 0 && !$0.muted }) != hot {
                time.hidden = at == nil
                time.put(at.map(When.short) ?? "", Txt.tiny.color(hot ? blue : s.on ? Ui.secondary : Ui.textMuted), scale: scale)
            }
            if turned || old?.words != s.words || (was?.unread ?? 0 > 0) != (i.unread > 0) || was == nil {
                words.put(s.words.replacingOccurrences(of: "\n", with: " "), Txt.small.color(i.unread > 0 ? Ui.soft : s.on ? Ui.secondary : Ui.textMuted), scale: scale)
            }
            draft.hidden = s.draft == nil
            if s.draft != nil, turned || old?.draft == nil { draft.put("Draft", Txt.small.weight(600).color(blue), scale: scale) }
        }
        let signs: [(String, CGFloat, Color, Bool)] = (s.call ? [(Ph.phone, 12, Ui.green.ink, true)] : []) + (i.pin != nil ? [(Ph.pushPin, 11, Ui.faint, false)] : []) + (i.muted ? [(Ph.bellSlash, 11, Ui.faint, false)] : [])
        for (n, l) in marks.enumerated() {
            l.isHidden = n >= signs.count
            guard n < signs.count else { continue }
            let (icon, size, tint, fill) = signs[n]
            l.put(Stamp.of("mark|\(icon)", dark: dark, scale: scale) { PhIcon(icon, size: size, tint: tint, fill: fill) }, scale: scale)
        }
        // The last of it is a call nobody took.
        missed.isHidden = s.draft != nil || i.last?.call != true
        if !missed.isHidden { missed.put(Stamp.of("missed", dark: dark, scale: scale) { ChatMissedMark(size: 13) }, scale: scale) }
        chip.isHidden = !i.request
        if i.request {
            // It listed itself: someone on this Beetle wrote first.
            chip.put(Stamp.of("new", dark: dark, scale: scale) {
                Text("New").type(Txt.tiny.weight(600).color(Ui.accent)).padding(.horizontal, 6).padding(.vertical, 1).background(Ui.accentSubtle, in: Squircle(6))
            }, scale: scale)
        }
        count.isHidden = i.unread == 0
        if i.unread > 0 { count.put(Stamp.of("count|\(min(i.unread, 100))|\(i.muted)", dark: dark, scale: scale) { Count(i.unread, quiet: i.muted) }, scale: scale) }
        fill()
        drawDot()
        place()
    }

    /// All of it anew when light became dark, or the window went to another screen. (The list leaves the window when it is
    /// put away, and comes back as it was.)
    private func again() {
        guard says != nil, window != nil else { return }
        if drawn.map({ $0 != (dark, dense) }) ?? true { draw(nil) } else { drawDot() }
    }
    private var drawn: (dark: Bool, dense: CGFloat)?

    override func viewDidChangeEffectiveAppearance() { super.viewDidChangeEffectiveAppearance(); again() }
    override func viewDidChangeBackingProperties() { super.viewDidChangeBackingProperties(); again() }
    override func viewDidMoveToWindow() { super.viewDidMoveToWindow(); again() }

    /// The ground under it: pressed, pointed at, or the chat that is open.
    private func fill() {
        let c: Color? = pressed || says?.on == true ? Ui.pressed : over ? Ui.canvasHover : nil
        ground.isHidden = c == nil
        guard let c else { return }
        effectiveAppearance.performAsCurrentDrawingAppearance { ground.fillColor = NSColor(c).cgColor }
        shape()
    }
    private func shape() {
        guard !ground.isHidden, ground.path?.boundingBoxOfPath.size != bounds.size else { return }
        ground.path = Squircle(Ui.rContainer).path(in: bounds).cgPath
    }

    // ---------- who it is ----------

    private var failed = false

    private func drawFace() {
        guard let i = says?.item else { return }
        let who = i.who, group = i.isGroup, size = Self.face, scale = dense
        var img: NativeImage?
        let url = failed ? nil : who.photo.map { $0.hasPrefix("http") || $0.hasPrefix("file:") || $0.hasPrefix("data:") ? $0 : Api.shared.base + $0 }
        if let url {
            img = Pictures.shared.cached(url, pixels: size * Fit.dense)
            if img == nil {
                let key = i.key
                Task { [weak self] in
                    let got = await Pictures.shared.image(url, pixels: size * Fit.dense)
                    guard let self, self.says?.item.key == key, self.says?.item.who.photo == who.photo else { return }
                    if got == nil { self.failed = true } else { self.drawFace() }
                }
            }
        }
        // One that moves is SwiftUI's to play.
        if let img, img.moves {
            let v = moving ?? NSHostingView(rootView: Avatar(who, size: size, group: group))
            if moving == nil { v.sizingOptions = []; v.safeAreaRegions = []; moving = v; addSubview(v) } else { v.rootView = Avatar(who, size: size, group: group) }
            v.frame = NSRect(x: Self.at.x, y: Self.at.y, width: size, height: size)
            face.isHidden = true
            return
        }
        moving?.removeFromSuperview(); moving = nil
        face.isHidden = false
        if img != nil, let url {
            face.put(Stamp.of("photo|\(url)", dark: dark, scale: scale) { Avatar(who, size: size, group: group) }, scale: scale)
        } else {
            var plain = who
            plain.pfp = nil
            face.put(Stamp.of("face|\(group)|\(who.isSilicon ? who.creature : "")|\(who.uuid ?? "")|\(who.id)|\(who.name)", dark: dark, scale: scale) { Avatar(plain, size: size, group: group) }, scale: scale)
        }
        face.position = Self.at
    }

    /// How its silicon is, in the corner of its face, as `StateDot` shows it.
    private func drawDot() {
        guard let s = says else { return }
        let tone = s.does != nil ? Ui.accent : s.item.isSilicon ? stateTone(s.item.state) : nil
        hole.isHidden = tone == nil; dot.isHidden = tone == nil
        removeAllToolTips()
        dot.removeAnimation(forKey: "breath")
        guard let tone else { return }
        let r = CGRect(x: Self.at.x + Self.face - 12, y: Self.at.y + Self.face - 12, width: 13, height: 13)
        hole.path = CGPath(ellipseIn: r, transform: nil)
        dot.path = CGPath(ellipseIn: r.insetBy(dx: 2, dy: 2), transform: nil)
        effectiveAppearance.performAsCurrentDrawingAppearance {
            hole.fillColor = NSColor(s.on ? Ui.pressed : Ui.canvas).cgColor
            dot.fillColor = NSColor(tone).cgColor
        }
        if let does = s.does {
            addToolTip(r, owner: does as NSString, userData: nil)
            if !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion { dot.add(Breathing.Dot.breath, forKey: "breath") }
        }
    }

    // ---------- where it all is ----------

    override func setFrameSize(_ s: NSSize) {
        let was = frame.size
        super.setFrameSize(s)
        if s != was { place(); shape() }
    }

    private func place() {
        guard let s = says, bounds.width > 1 else { return }
        let x = Self.words, edge = bounds.width - 10
        let low = max(Self.small, count.isHidden ? 0 : count.size.height, chip.isHidden ? 0 : chip.size.height)
        let top = (Self.tall - Self.label - 1 - low) / 2

        // Its name, what it is, and when.
        var room = edge - x - 9
        if s.item.last?.at != nil {
            time.place(CGPoint(x: edge - time.width, y: top + Txt.label.native.ascender - Txt.tiny.native.ascender - 0.1).onPixels, room: time.width)
            room -= time.width + 5
        }
        for l in marks where !l.isHidden { room -= 5 + l.size.width }
        name.place(CGPoint(x: x, y: top).onPixels, room: room)
        var at = x + min(name.width, max(0, room)) + 5
        for l in marks where !l.isHidden {
            l.position = CGPoint(x: at, y: top + Self.mid - l.size.height / 2).onPixels
            at += l.size.width + 5
        }

        // What was said, and how much of it is new.
        let line = top + Self.label + 1
        var right = edge, left = x
        for l in [count, chip] where !l.isHidden {
            l.position = CGPoint(x: right - l.size.width, y: line + (low - l.size.height) / 2).onPixels
            right -= l.size.width + 6
        }
        let y = CGPoint(x: 0, y: line + (low - Self.small) / 2).onPixels.y
        if s.draft != nil { draft.place(CGPoint(x: left, y: y), room: draft.width); left += draft.width + 6 }
        if !missed.isHidden {
            missed.position = CGPoint(x: left, y: line + (low - missed.size.height) / 2).onPixels
            left += missed.size.width + 6
        }
        words.place(CGPoint(x: left, y: y), room: right - left)
    }
    /// Where the middle of an icon beside a name is: a little under that of its capitals.
    private static let mid: CGFloat = { let f = Txt.label.native; return f.ascender - f.capHeight / 2 + 2 }()

    // ---------- the pointer ----------

    override func hitTest(_ p: NSPoint) -> NSView? { superview.map { bounds.contains(convert(p, from: $0)) } == true && !isHidden ? self : nil }
    override var mouseDownCanMoveWindow: Bool { false }
    private var from = NSPoint.zero

    /// (Opened at the press, as a list on the Mac opens what is in it.)
    override func mouseDown(with e: NSEvent) {
        if e.asksMenu { offer(); return }
        from = e.locationInWindow
        pressed = true
        open()
    }
    override func mouseDragged(with e: NSEvent) {
        guard !carried, pressed, let key, hypot(e.locationInWindow.x - from.x, e.locationInWindow.y - from.y) > 4 else { return }
        pressed = false
        let board = NSPasteboardItem()
        board.setString(key, forType: Self.chat)
        let d = NSDraggingItem(pasteboardWriter: board)
        d.setDraggingFrame(bounds, contents: picture)
        carried = true
        beginDraggingSession(with: [d], event: e, source: self)
    }
    override func mouseUp(with e: NSEvent) { pressed = false }

    func open() { if let i = says?.item { Beetle.nav.open(i) } }

    override func rightMouseDown(with e: NSEvent) { offer() }
    /// What can be done with it, where the pointer is or, when `beside`, under its name.
    private func offer(beside: Bool = false) {
        guard let window, let i = says?.item else { return }
        let under = NSRect(x: Self.words, y: 0, width: max(0, bounds.width - Self.words - 10), height: bounds.height)
        ChatMenu.of(i).open(beside ? .button(window.convertToScreen(convert(under, to: nil))) : .pointer, over: window)
    }

    // ---------- the keyboard ----------

    /// The list gives it the keys (a chat was left with Esc, or the arrows got to it), whoever goes through windows with the keyboard or not.
    private var given = false
    func take() { given = true; window?.makeFirstResponder(self); given = false }
    override var acceptsFirstResponder: Bool { given || NSApp.isFullKeyboardAccessEnabled && NSApp.currentEvent?.type == .keyDown }
    override var canBecomeKeyView: Bool { NSApp.isFullKeyboardAccessEnabled && !isHiddenOrHasHiddenAncestor }
    override var focusRingMaskBounds: NSRect { bounds }
    override func drawFocusRingMask() { NSBezierPath(cgPath: Squircle(Ui.rContainer).path(in: bounds).cgPath).fill() }
    override func becomeFirstResponder() -> Bool { scrollToVisible(bounds); return true }
    override func keyDown(with e: NSEvent) {
        let held = !e.modifierFlags.intersection([.command, .option, .control, .shift]).isEmpty
        switch e.keyCode {
        case 36, 49, 76: open()
        case 125 where !held: (superview as? ListPage)?.step(1, from: key)
        case 126 where !held: (superview as? ListPage)?.step(-1, from: key)
        default: super.keyDown(with: e)
        }
    }

    // ---------- dragged, and dropped on ----------

    private var picture: NSImage? {
        guard let layer else { return nil }
        return NSImage(size: bounds.size, flipped: true) { _ in
            guard let c = NSGraphicsContext.current?.cgContext else { return false }
            layer.render(in: c)
            return true
        }
    }

    func draggingSession(_ s: NSDraggingSession, sourceOperationMaskFor c: NSDraggingContext) -> NSDragOperation { c == .withinApplication ? .move : [] }
    func draggingSession(_ s: NSDraggingSession, endedAt p: NSPoint, operation: NSDragOperation) { carried = false }

    /// A chat dropped on another takes its place among the pinned ones; files dropped on one go with the next message there.
    private func takes(_ d: NSDraggingInfo) -> NSDragOperation {
        if let from = d.draggingPasteboard.string(forType: Self.chat) { return says?.item.pin != nil && from != key ? .move : [] }
        return d.draggingPasteboard.canReadObject(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) ? .copy : []
    }
    override func draggingEntered(_ d: NSDraggingInfo) -> NSDragOperation { takes(d) }
    override func draggingUpdated(_ d: NSDraggingInfo) -> NSDragOperation { takes(d) }
    override func performDragOperation(_ d: NSDraggingInfo) -> Bool {
        guard takes(d) != [], let item = says?.item else { return false }
        if let from = d.draggingPasteboard.string(forType: Self.chat) {
            guard let moved = Beetle.repo.item(from) else { return false }
            Beetle.repo.pin(moved, true, target: moved.pin == nil ? nil : item)
            return true
        }
        guard let files = d.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL], !files.isEmpty else { return false }
        let m = ChatModel.of(item.key)
        files.forEach(m.attachFile)
        Beetle.nav.openChat(item.key)
        Beetle.nav.writing += 1
        return true
    }

    // ---------- VoiceOver ----------

    override func isAccessibilityElement() -> Bool { !isHidden && says != nil }
    override func accessibilityRole() -> NSAccessibility.Role? { .button }
    override func accessibilityLabel() -> String? { says?.spoken }
    override func accessibilityValue() -> Any? { says?.does }
    override func isAccessibilitySelected() -> Bool { says?.on == true }
    override func accessibilityPerformPress() -> Bool { open(); return true }
    override func accessibilityPerformShowMenu() -> Bool { offer(beside: true); return true }
}
