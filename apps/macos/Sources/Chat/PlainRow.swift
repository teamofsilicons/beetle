import AppKit
import SwiftUI

// A message that is only words, which most are, drawn without SwiftUI: its bubble, its words (`Said`), who said it and
// where it has got to. To make one costs a tenth of what it costs there, its height is known without making it, and it
// is never made again because something around it changed. It looks as `ChatMessageRow` does, to the pixel; whatever
// else a message can have (a file, a reply, reactions…) is that row's.

final class PlainRow: NSView {
    /// Whether this is a message this row can show.
    static func shows(_ r: ChatMessageRow, spoken: Bool) -> Bool {
        let e = r.e
        // (VoiceOver is told more about a message than this says.)
        guard !spoken, e.attachments.isEmpty, e.reply == nil, !e.forwarded, e.reactions.isEmpty, e.pinned == nil, e.emojis.isEmpty, !r.wasEdited else { return false }
        if let known = plain[e.text] { return known }
        if plain.count > 4000 { plain = [:] }
        let is1 = !e.text.isBlank && ChatLinks.only(e.text) == nil && !ChatInline.emojiOnly(e.text) && OpenLinks.briefcaseLinks(in: e.text).isEmpty
        plain[e.text] = is1
        return is1
    }
    private static var plain: [String: Bool] = [:]

    // ---------- where everything is ----------

    struct Plan {
        var said: Said, laid: Said.Laid, colors: ChatBubbleColors
        var name: CGPoint?, bubble: CGRect, face: CGPoint?, receipt: CGFloat?
        var height: CGFloat
    }

    static let side: CGFloat = 20, picking: CGFloat = 32
    private static let small = LineOfWords.height(Txt.tiny.size(11.5)), tiny = LineOfWords.height(Txt.tiny)

    static func plan(_ r: ChatMessageRow, theme: ChatTheme, column: CGFloat) -> Plan {
        let e = r.e, mine = e.mine, faces = r.group && !mine
        let colors = ChatBubbleColors.of(e, silicon: r.silicon, theme: theme)
        let said = Said.of(e.id, e.text, markdown: ChatActs.marked(e), ink: colors.ink, mine: mine, names: r.names)
        let laid = said.lay(in: r.wide - 24)
        let left = side + (r.selecting ? picking : 0), right = column - side
        var y: CGFloat = r.first ? 8 : 2, name: CGPoint?, receipt: CGFloat?
        if faces && r.first { name = CGPoint(x: left + 46, y: y); y += small + 2 }
        let size = CGSize(width: laid.size.width + 24, height: laid.size.height + 16)
        let bubble = CGRect(origin: CGPoint(x: mine ? right - size.width : left + (faces ? 42 : 0), y: y), size: size)
        y = bubble.maxY
        if mine && r.receipt != nil { receipt = y + 2; y += 2 + tiny }
        return Plan(said: said, laid: laid, colors: colors, name: name, bubble: bubble, face: faces && r.last ? CGPoint(x: left, y: bubble.maxY - 28) : nil, receipt: receipt, height: y.rounded(.up))
    }

    // ---------- showing it ----------

    private(set) var look: ChatMessageRow?
    private(set) var plan: Plan?
    private let mark = CAShapeLayer(), body = CAShapeLayer(), horn = CAShapeLayer()
    private var said: Said?
    private var texts: [NSView] = []
    private var boxes: [CodeBox] = []
    private var name: LineOfWords?, receipt: LineOfWords?
    private var face: NSHostingView<Avatar>?
    private var check: NSHostingView<ChatCheck>?

    override var isFlipped: Bool { true }
    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        layer?.masksToBounds = false
        for l in [mark, body, horn] { l.actions = ["path": NSNull(), "fillColor": NSNull(), "position": NSNull(), "bounds": NSNull(), "hidden": NSNull()]; layer?.addSublayer(l) }
        mark.opacity = 0
    }
    required init?(coder: NSCoder) { nil }

    /// The words in it, for whoever asks whether some are selected.
    var picked: Bool { texts.contains { (($0 as? BubbleText) ?? ($0 as? CodeBox)?.side.text)?.selectedRange().length ?? 0 > 0 } }

    func show(_ r: ChatMessageRow, theme: ChatTheme, column: CGFloat) {
        var p = Self.plan(r, theme: theme, column: column)
        let old = look, mine = r.e.mine
        if let other = p.said.shownBy, other !== self {
            p.said = said.map { $0.same(as: p.said) } == true ? said! : p.said.another()
            p.laid = p.said.lay(in: r.wide - 24)
        }
        let was = plan
        look = r
        plan = p
        if said !== p.said {
            for v in texts { v.removeFromSuperview() }
            said?.letGo(of: self)
            said = p.said
            p.said.shownBy = self
            texts = p.said.pieces.map { piece in
                switch piece {
                case .words(let b): return BubbleText.make(b, mine: mine)
                case .code(let code, let b): return CodeBox(code, b, p.colors.ink)
                }
            }
            texts.forEach(addSubview)
        }
        for (v, f) in zip(texts, p.laid.spots) { let to = f.offsetBy(dx: p.bubble.minX + 12, dy: p.bubble.minY + 8).onPixels; if v.frame != to { v.frame = to } }

        name = line(name, p.name.map { ($0, r.sender?.label ?? "Someone", Txt.tiny.size(11.5)) })
        receipt = line(receipt, p.receipt.map { y in
            let s = r.receipt ?? "", w = LineOfWords.width(s, Txt.tiny)
            return (CGPoint(x: p.bubble.maxX - 4 - w, y: y), s, Txt.tiny)
        })
        if let at = p.face, let who = r.sender {
            let f = face ?? NSHostingView(rootView: Avatar(who, size: 28))
            if face == nil { f.sizingOptions = []; f.safeAreaRegions = []; face = f; addSubview(f) } else if f.rootView.who != who { f.rootView = Avatar(who, size: 28) }
            f.frame = NSRect(x: at.x, y: at.y, width: 28, height: 28)
        } else { face?.removeFromSuperview(); face = nil }

        if r.selecting {
            let c = check ?? NSHostingView(rootView: ChatCheck(on: r.picked))
            if check == nil { c.sizingOptions = []; c.safeAreaRegions = []; check = c; addSubview(c) } else if c.rootView.on != r.picked { c.rootView = ChatCheck(on: r.picked) }
            let top: CGFloat = r.first ? 8 : 2
            c.frame = NSRect(x: Self.side, y: (top + (p.height - top - 22) / 2).rounded(), width: 22, height: 22)
        }
        // The tick comes in from the side, and the words make room for it.
        if let old, old.selecting != r.selecting, window != nil {
            let by = r.selecting ? -Self.picking : Self.picking
            if !mine { for l in [body, horn] + ([face, name] + texts).compactMap({ $0?.layer }) { l.add(Slide.from(by, time: 0.22), forKey: nil) } }
            if r.selecting { check?.layer?.add(Slide.from(by, time: 0.22), forKey: nil) } else { check?.removeFromSuperview(); check = nil }
        }

        if was?.bubble != p.bubble || old?.first != r.first || old?.last != r.last || old?.e.mine != mine {
            body.path = BubbleShape(mine: mine, first: r.first, last: r.last, tail: false).path(in: p.bubble).cgPath
            horn.isHidden = !r.last
            horn.path = mine ? Self.horns.mine : Self.horns.other
            horn.position = CGPoint(x: mine ? p.bubble.maxX : p.bubble.minX, y: p.bubble.maxY)
            mark.path = Squircle(12).path(in: CGRect(x: Self.side, y: r.first ? 8 : 2, width: column - Self.side * 2, height: p.height - (r.first ? 8 : 2)).insetBy(dx: -8, dy: -2)).cgPath
        }
        mark.opacity = r.marked ? 1 : 0
        paint()
    }

    /// The little tail, around the bubble's lower corner at its side.
    private static let horns: (mine: CGPath, other: CGPath) = {
        let b = CGRect(x: 0, y: 0, width: 100, height: 100)
        func horn(_ mine: Bool) -> CGPath {
            let all = BubbleShape(mine: mine, first: true, last: true, tail: true).path(in: b).cgPath
            let near = CGRect(x: mine ? 88 : -12, y: 82, width: 24, height: 20)
            var t = CGAffineTransform(translationX: mine ? -100 : 0, y: -100)
            let cut = all.intersection(CGPath(rect: near, transform: nil))
            return cut.copy(using: &t) ?? cut
        }
        return (horn(true), horn(false))
    }()

    private func paint() {
        guard let p = plan else { return }
        effectiveAppearance.performAsCurrentDrawingAppearance {
            let c = NSColor(p.colors.bg).cgColor
            body.fillColor = c; horn.fillColor = c
            mark.fillColor = NSColor(Ui.accentSubtle).cgColor
        }
        for case let b as CodeBox in texts { b.paint() }
    }

    override func viewDidChangeEffectiveAppearance() { super.viewDidChangeEffectiveAppearance(); paint() }

    private func line(_ have: LineOfWords?, _ want: (CGPoint, String, TypeStyle)?) -> LineOfWords? {
        guard let (at, s, style) = want else { have?.removeFromSuperview(); return nil }
        let l = have ?? LineOfWords()
        if have == nil { addSubview(l) }
        l.put(s, style)
        l.setFrameOrigin(at.onPixels)
        return l
    }

    /// Taken down: its words are left as they were made, for the next time.
    func letGo() { for v in texts { v.removeFromSuperview() }; said?.letGo(of: self); texts = []; said = nil }

    /// It came this very moment: it rises into place.
    func arrive() {
        guard let l = layer, let b = plan?.bubble, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else { return }
        let fade = CABasicAnimation(keyPath: "opacity")
        fade.fromValue = 0; fade.toValue = 1; fade.duration = 0.18
        l.add(fade, forKey: nil)
        l.add(Slide.from(14, "transform.translation.y", bounce: 0.24, time: 0.36), forKey: nil)
        let from = CATransform3DConcat(CATransform3DMakeTranslation(-b.minX, -b.maxY, 0), CATransform3DConcat(CATransform3DMakeScale(0.94, 0.94, 1), CATransform3DMakeTranslation(b.minX, b.maxY, 0)))
        let grow = CASpringAnimation(perceptualDuration: 0.36, bounce: 0.24)
        grow.keyPath = "sublayerTransform"; grow.fromValue = from; grow.toValue = CATransform3DIdentity; grow.duration = grow.settlingDuration
        l.add(grow, forKey: nil)
    }

    // ---------- the pointer ----------

    /// While messages are being picked a click anywhere on it picks it or lets it go.
    override func hitTest(_ p: NSPoint) -> NSView? {
        guard let hit = super.hitTest(p) else { return nil }
        return look?.selecting == true ? self : hit
    }
    override func mouseDown(with e: NSEvent) { if let r = look, r.selecting { r.on.pick(r.e) } else { super.mouseDown(with: e) } }
}

extension Said {
    /// It says what that one says, made for another place.
    func same(as s: Said) -> Bool { origin === s.origin }

    /// The views its words were in are gone. (A text's container else holds on to its view, and that to what it drew.)
    func letGo(of row: NSView) {
        guard shownBy === row else { return }
        shownBy = nil
        for p in pieces {
            switch p { case .words(let w), .code(_, let w): w.box.textView = nil }
        }
    }
}

extension CGRect {
    var onPixels: CGRect { CGRect(x: (minX * 2).rounded() / 2, y: (minY * 2).rounded() / 2, width: width, height: height) }
}
extension CGPoint {
    var onPixels: CGPoint { CGPoint(x: (x * 2).rounded() / 2, y: (y * 2).rounded() / 2) }
}

/// One line of small words.
final class LineOfWords: NSView {
    private var words = NSAttributedString()
    private var text = "", size: CGFloat = 0

    static func set(_ s: String, _ style: TypeStyle) -> NSAttributedString {
        NSAttributedString(string: s, attributes: [.font: style.native, .foregroundColor: NSColor(style.color), .kern: style.tracking * style.size])
    }
    static func height(_ style: TypeStyle) -> CGFloat { let f = style.native; return ((f.ascender - f.descender + f.leading) * 2).rounded(.up) / 2 }
    static func width(_ s: String, _ style: TypeStyle) -> CGFloat { (set(s, style).size().width * 2).rounded(.up) / 2 }

    override var isFlipped: Bool { true }
    override init(frame: NSRect) { super.init(frame: frame); wantsLayer = true; layerContentsRedrawPolicy = .onSetNeedsDisplay }
    required init?(coder: NSCoder) { nil }

    func put(_ s: String, _ style: TypeStyle) {
        guard s != text || style.size != size else { return }
        text = s; size = style.size
        words = Self.set(s, style)
        setFrameSize(NSSize(width: min(Self.width(s, style), 520), height: Self.height(style)))
        needsDisplay = true
        setAccessibilityElement(true); setAccessibilityRole(.staticText); setAccessibilityValue(s)
    }
    override func draw(_ r: NSRect) { words.draw(with: bounds, options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine]) }
    override func hitTest(_ p: NSPoint) -> NSView? { nil }
}

/// Code in a bubble, on its own ground, with a button that copies it.
final class CodeBox: NSView {
    let side: BubbleCode.Side
    private let code: String, ink: Color
    private let ground = CAShapeLayer()
    private let button: NSHostingView<CodeCopy>

    init(_ code: String, _ said: WordsBox, _ ink: Color) {
        self.code = code; self.ink = ink
        side = BubbleCode.Side(said)
        button = NSHostingView(rootView: CodeCopy(code: code, ink: ink))
        super.init(frame: .zero)
        wantsLayer = true
        ground.actions = ["path": NSNull(), "fillColor": NSNull()]
        layer?.addSublayer(ground)
        addSubview(side)
        button.sizingOptions = []
        button.safeAreaRegions = []
        addSubview(button)
    }
    required init?(coder: NSCoder) { nil }
    override var isFlipped: Bool { true }

    override func setFrameSize(_ s: NSSize) {
        super.setFrameSize(s)
        side.frame = bounds
        side.fit()
        button.frame = NSRect(x: s.width - 32, y: 0, width: 32, height: 32)
        ground.path = Shapes.control.path(in: bounds).cgPath
        paint()
    }
    func paint() { effectiveAppearance.performAsCurrentDrawingAppearance { ground.fillColor = NSColor(ink.opacity(0.055)).cgColor } }
}
