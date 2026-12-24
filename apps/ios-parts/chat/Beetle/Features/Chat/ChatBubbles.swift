import SwiftUI

/// What a row tells the chat's page: what was asked for a message, a file to open or pass on.
@MainActor
final class ChatHandlers {
    var act: (ChatAct, Entry) -> Void = { _, _ in }
    /// Save or pass on a message's file.
    var share: (Attachment) -> Void = { _ in }
    /// A picture or a video, full screen.
    var open: (Attachment) -> Void = { _ in }
    /// Any other file, looked at.
    var look: (Attachment) -> Void = { _ in }
    var pick: (Entry) -> Void = { _ in }
}

/// A Phosphor icon as a picture, for the system's own menus (which take no font).
@MainActor
enum ChatGlyph {
    private static var made: [String: UIImage] = [:]

    static func image(_ icon: String, size: CGFloat = 20) -> Image {
        let key = "\(icon)|\(size)"
        if let hit = made[key] { return Image(uiImage: hit) }
        let font = Fonts.phosphor(size)
        let box = CGSize(width: size + 2, height: size + 2)
        let img = UIGraphicsImageRenderer(size: box).image { _ in
            let s = NSAttributedString(string: icon, attributes: [.font: font, .foregroundColor: UIColor.black])
            let b = s.size()
            s.draw(at: CGPoint(x: (box.width - b.width) / 2, y: (box.height - b.height) / 2))
        }.withRenderingMode(.alwaysTemplate)
        made[key] = img
        return Image(uiImage: img)
    }
}

/// The colours of a bubble: the carbon's own in the accent, a silicon's a wash of its colour, people grey.
struct ChatBubbleColors {
    var bg: Color
    var ink: Color

    static func mix(_ a: Color, _ b: Color, _ t: CGFloat) -> Color {
        var r1: CGFloat = 0, g1: CGFloat = 0, b1: CGFloat = 0, a1: CGFloat = 0
        var r2: CGFloat = 0, g2: CGFloat = 0, b2: CGFloat = 0, a2: CGFloat = 0
        UIColor(a).getRed(&r1, green: &g1, blue: &b1, alpha: &a1)
        UIColor(b).getRed(&r2, green: &g2, blue: &b2, alpha: &a2)
        return Color(.sRGB, red: Double(r1 + (r2 - r1) * t), green: Double(g1 + (g2 - g1) * t), blue: Double(b1 + (b2 - b1) * t), opacity: 1)
    }

    static func silicon(_ who: Who) -> Color { mix(Ui.background, siliconColors(who).first ?? Ui.accent, 0.15) }

    static func of(_ e: Entry, silicon: Who?) -> ChatBubbleColors {
        if e.mine { return ChatBubbleColors(bg: Ui.accent, ink: .white) }
        if e.role == "silicon" || e.from?.isSilicon == true {
            let who = e.role == "silicon" ? (silicon ?? e.from ?? Who()) : (e.from ?? Who())
            return ChatBubbleColors(bg: Self.silicon(who), ink: Ui.ink)
        }
        return ChatBubbleColors(bg: Ui.otherBubble, ink: Ui.ink)
    }
}

/// The circle that says a message is picked.
struct ChatCheck: View {
    var on: Bool

    var body: some View {
        ZStack {
            Circle().fill(on ? Ui.accent : .clear)
            Circle().strokeBorder(on ? Ui.accent : Ui.borderStrong, lineWidth: 1.5)
            if on { PhIcon(Ph.check, size: 13, tint: .white).transition(.scale.combined(with: .opacity)) }
        }
        .frame(width: 22, height: 22)
        .animation(.snappy(duration: 0.15), value: on)
    }
}

/// One message: who said it (in a group), what it answers, what came with it, its words, and for the
/// carbon's last one where it has got to. Its own way for each kind of attachment. While messages are
/// being picked (`selecting`) a tap anywhere on it picks it or lets it go, and nothing else on it answers.
/// Pulled to the left, it is answered.
struct ChatMessageRow: View, Equatable {
    var e: Entry
    var first: Bool
    var last: Bool
    var group: Bool
    var silicon: Who?
    var names: ChatNames
    var receipt: String?
    var selecting = false
    var picked = false
    var acts: [ChatAct]
    /// How wide a bubble may be: from the column it is in, never from the screen.
    var wide: CGFloat = 300
    var on: ChatHandlers

    @State private var pull: CGFloat = 0
    @State private var armed = false

    nonisolated static func == (a: ChatMessageRow, b: ChatMessageRow) -> Bool {
        a.e == b.e && a.first == b.first && a.last == b.last && a.group == b.group && a.silicon == b.silicon && a.names.stamp == b.names.stamp
            && a.receipt == b.receipt && a.selecting == b.selecting && a.picked == b.picked && a.acts == b.acts && a.wide == b.wide
    }

    private var mine: Bool { e.mine }
    private var sender: Who? { e.role == "silicon" && silicon != nil ? silicon : e.from }
    private var showAvatar: Bool { group && !mine }
    private static let trigger: CGFloat = 56

    var body: some View {
        HStack(alignment: .center, spacing: 0) {
            if selecting { ChatCheck(on: picked).padding(.trailing, 10).transition(.move(edge: .leading).combined(with: .opacity)) }
            message.frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
        }
        .padding(.top, first ? 8 : 2)
        .offset(x: pull)
        .overlay(alignment: .trailing) {
            let p = min(1, -pull / Self.trigger)
            PhIcon(Ph.arrowBendUpLeft, size: 18, tint: armed ? Ui.accent : Ui.textMuted)
                .frame(width: 32, height: 32)
                .background(armed ? Ui.accentSubtle : Ui.muted, in: Circle())
                .scaleEffect(0.5 + 0.5 * p)
                .opacity(Double(p))
                .offset(x: 36 + pull * 0.5)
                .accessibilityHidden(true)
        }
        .contentShape(Rectangle())
        .overlay {
            if selecting {
                Color.clear.contentShape(Rectangle()).onTapGesture { Feel.tick(); on.pick(e) }
                    .accessibilityElement()
                    .accessibilityLabel(picked ? "Picked" : "Not picked")
                    .accessibilityAddTraits(.isButton)
            }
        }
        .gesture(ChatSwipe(enabled: !selecting && acts.contains(.reply)) { x in
            // It follows the finger, harder the further it goes.
            let t = min(0, x)
            pull = t > -Self.trigger ? t : -Self.trigger - (-t - Self.trigger) * 0.25
            let now = pull <= -Self.trigger
            if now != armed { armed = now; if now { Feel.tap() } }
        } ended: {
            let go = armed
            armed = false
            withAnimation(.spring(response: 0.3, dampingFraction: 0.72)) { pull = 0 }
            if go { on.act(.reply, e) }
        })
        .animation(.snappy(duration: 0.22), value: selecting)
        .accessibilityAction(named: "Reply") { on.act(.reply, e) }
    }

    @ViewBuilder private var message: some View {
        let colors = ChatBubbleColors.of(e, silicon: silicon)
        let markdown = ChatActs.marked(e)
        VStack(alignment: mine ? .trailing : .leading, spacing: 0) {
            if group && !mine && first {
                Text(verbatim: sender?.label ?? "Someone").type(Txt.tiny.size(12)).padding(.leading, showAvatar ? 46 : 12).padding(.bottom, 2)
            }
            HStack(alignment: .bottom, spacing: 6) {
                if showAvatar {
                    ZStack(alignment: .bottomLeading) { if last, let sender { Avatar(sender, size: 28) } }.frame(width: 36, alignment: .leading)
                }
                VStack(alignment: mine ? .trailing : .leading, spacing: 3) {
                    if e.forwarded {
                        HStack(spacing: 4) {
                            PhIcon(Ph.arrowBendUpRight, size: 12, tint: Ui.faint)
                            Text("Forwarded").type(Txt.tiny.size(11.5).color(Ui.faint))
                        }
                        .padding(.horizontal, 4)
                    }
                    if let r = e.reply { ChatQuote(from: r.from.label, text: r.text, gone: r.gone, mine: mine, wide: min(wide - (showAvatar ? 42 : 0), 300)) }
                    ForEach(Array(e.attachments.enumerated()), id: \.offset) { _, a in
                        ChatAttachmentView(a: a, mine: mine, on: on, wide: wide - (showAvatar ? 42 : 0))
                    }
                    words(colors, markdown)
                }
                .contentShape(.contextMenuPreview, RoundedRectangle(cornerRadius: Ui.bubble, style: .continuous))
                .contextMenu { if !selecting { menu } }
                .frame(maxWidth: wide - (showAvatar ? 42 : 0), alignment: mine ? .trailing : .leading)
            }
            if mine, let receipt {
                Text(receipt).type(Txt.tiny).padding(.top, 2).padding(.trailing, 4)
                    .contentTransition(.opacity).transition(.opacity)
            }
            if e.edited && !mine {
                Text("Edited").type(Txt.tiny).padding(.leading, showAvatar ? 46 : 12).padding(.top, 1)
            }
        }
        .animation(.easeOut(duration: 0.2), value: receipt)
    }

    @ViewBuilder private func words(_ colors: ChatBubbleColors, _ markdown: Bool) -> some View {
        if e.text.isBlank {
            EmptyView()
        } else if e.attachments.isEmpty, let link = ChatLinks.only(e.text) {
            ChatBigLink(link: link)
        } else if ChatInline.emojiOnly(e.text) {
            Text(verbatim: e.text.trimmingCharacters(in: .whitespacesAndNewlines)).font(.system(size: 44)).padding(.vertical, 2)
        } else {
            ChatRichText(text: e.text, markdown: markdown, ink: colors.ink, mine: mine, names: names)
                .padding(.horizontal, 12).padding(.vertical, 8)
                .background(colors.bg, in: BubbleShape(mine: mine, first: first, last: last, tail: true))
        }
    }

    /// What can be done with a message (web/tab/tab.js messageItems). What Silicon DM does (forward,
    /// edit, delete) is only offered for a message it holds.
    @ViewBuilder private var menu: some View {
        if acts.contains(.reply) { item("Reply", Ph.arrowBendUpLeft, .reply) }
        if acts.contains(.copy) { item("Copy", Ph.copy, .copy) }
        if acts.contains(.forward) { item("Forward", Ph.arrowBendUpRight, .forward) }
        if acts.contains(.edit) { item("Edit", Ph.pencilSimple, .edit) }
        if acts.contains(.select) { item("Select", Ph.checkCircle, .select) }
        if let a = e.attachments.first(where: { $0.kind == "file" || $0.kind == "image" || $0.kind == "video" || ($0.kind == "audio" && !$0.voice) }) {
            Button { on.share(a) } label: { Label { Text("Save \(a.name.isBlank ? "file" : a.name)") } icon: { ChatGlyph.image(Ph.downloadSimple) } }
        }
        if acts.contains(.info) {
            Divider()
            item("Info", Ph.info, .info)
            item("Inspect", Ph.code, .inspect)
        }
        if acts.contains(.delete) {
            Divider()
            Button(role: .destructive) { on.act(.delete, e) } label: { Label { Text("Delete") } icon: { ChatGlyph.image(Ph.trash) } }
        }
    }

    private func item(_ title: String, _ icon: String, _ act: ChatAct) -> some View {
        Button { on.act(act, e) } label: { Label { Text(title) } icon: { ChatGlyph.image(icon) } }
    }
}

/// A pull to the left on a message, and nothing else: scrolling up and down and the swipe back from
/// the screen's edge stay as they are.
struct ChatSwipe: UIGestureRecognizerRepresentable {
    var enabled: Bool
    var changed: (CGFloat) -> Void
    var ended: () -> Void

    init(enabled: Bool, changed: @escaping (CGFloat) -> Void, ended: @escaping () -> Void) {
        self.enabled = enabled; self.changed = changed; self.ended = ended
    }

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator() }

    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let g = UIPanGestureRecognizer()
        g.delegate = context.coordinator
        g.maximumNumberOfTouches = 1
        g.isEnabled = enabled
        return g
    }

    func updateUIGestureRecognizer(_ g: UIPanGestureRecognizer, context: Context) {
        if g.isEnabled != enabled { g.isEnabled = enabled }
    }

    func handleUIGestureRecognizerAction(_ g: UIPanGestureRecognizer, context: Context) {
        switch g.state {
        case .began, .changed: changed(g.translation(in: g.view).x)
        case .ended, .cancelled, .failed: ended()
        default: break
        }
    }

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
            guard let p = g as? UIPanGestureRecognizer else { return false }
            let v = p.velocity(in: p.view)
            return v.x < 0 && abs(v.x) > abs(v.y) * 1.7
        }

        /// The thread's own scrolling waits a moment to see whether this is a pull to the side.
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
            guard let s = other.view as? UIScrollView, other === s.panGestureRecognizer else { return false }
            return s.contentSize.width <= s.bounds.width + 1
        }

        /// Code that scrolls sideways keeps its own scrolling.
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldRequireFailureOf other: UIGestureRecognizer) -> Bool {
            guard let s = other.view as? UIScrollView, other === s.panGestureRecognizer else { return false }
            return s.contentSize.width > s.bounds.width + 1
        }
    }
}

struct ChatQuote: View {
    var from: String
    var text: String
    var gone: Bool
    var mine: Bool
    var wide: CGFloat = 260

    var body: some View {
        HStack(spacing: 8) {
            Capsule().fill(mine ? Ui.accent : Ui.borderStrong).frame(width: 2, height: 28)
            VStack(alignment: .leading, spacing: 0) {
                Text(verbatim: from).type(Txt.tiny.color(Ui.secondary).weight(600)).lineLimit(1)
                Text(verbatim: gone ? "Message deleted" : text).type(Txt.small.color(Ui.textMuted)).lineLimit(2)
            }
        }
        .padding(.horizontal, 10).padding(.vertical, 6)
        .frame(maxWidth: wide, alignment: .leading)
        .fixedSize(horizontal: true, vertical: false)
        .background(Ui.muted, in: Shapes.container)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("In reply to \(from): \(gone ? "a deleted message" : text)")
    }
}

/// A message on its way (or one that did not go): drawn as the carbon's own, a little faded.
struct ChatPendingRow: View {
    var o: Outgoing
    var names: ChatNames
    var wide: CGFloat = 300
    var on: ChatHandlers
    var retry: () -> Void
    var discard: () -> Void
    @State private var shown = false

    var body: some View {
        // One written this very moment rises into place; one that was waiting is simply there.
        let fresh = (When.parse(o.at).map { Date().timeIntervalSince($0) } ?? 9) < 1.2
        VStack(alignment: .trailing, spacing: 0) {
            VStack(alignment: .trailing, spacing: 3) {
                ForEach(Array(o.attachments.enumerated()), id: \.offset) { _, a in ChatAttachmentView(a: a, mine: true, on: on, still: true, wide: wide) }
                if !o.text.isBlank {
                    ChatRichText(text: o.text, markdown: false, ink: .white, mine: true, names: names)
                        .padding(.horizontal, 12).padding(.vertical, 8)
                        .background(Ui.accent, in: BubbleShape(mine: true, first: true, last: true, tail: true))
                }
            }
            .frame(maxWidth: wide, alignment: .trailing)
            .opacity(o.failed ? 1 : 0.72)
            Group {
                if o.failed {
                    HStack(spacing: 0) {
                        Text("Not sent").type(Txt.tiny.color(Ui.danger))
                        Button(action: retry) { Text("  ·  Try again").type(Txt.tiny.color(Ui.accent).weight(600)) }.buttonStyle(.plain)
                        Button(action: discard) { Text("  ·  Delete").type(Txt.tiny.color(Ui.textMuted)) }.buttonStyle(.plain)
                    }
                    .padding(.top, 3)
                } else if o.waiting {
                    HStack(spacing: 0) {
                        Text("Sends when you’re online").type(Txt.tiny)
                        Button(action: discard) { Text("  ·  Delete").type(Txt.tiny.color(Ui.textMuted)) }.buttonStyle(.plain)
                    }
                    .padding(.top, 3)
                } else {
                    Text("Sending…").type(Txt.tiny).padding(.top, 2).padding(.trailing, 4)
                }
            }
            .frame(minHeight: 16)
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        .padding(.top, 6)
        .scaleEffect(shown || !fresh ? 1 : 0.86, anchor: .bottomTrailing)
        .offset(y: shown || !fresh ? 0 : 18)
        .opacity(shown || !fresh ? 1 : 0)
        .onAppear { if fresh { withAnimation(.spring(response: 0.34, dampingFraction: 0.74)) { shown = true } } else { shown = true } }
    }
}

/// What a silicon's turn did when its words went over DM: a quiet line, opened to see the steps.
struct ChatWorkLine: View {
    var e: Entry
    @State private var open = false

    var body: some View {
        let err = e.errorText
        VStack(alignment: .leading, spacing: 0) {
            Button {
                guard !e.steps.isEmpty else { return }
                Feel.tick()
                withAnimation(.snappy(duration: 0.25)) { open.toggle() }
            } label: {
                HStack(spacing: 6) {
                    PhIcon(err != nil ? Ph.warningCircle : Ph.sparkle, size: 14, tint: err != nil ? Ui.danger : Ui.textMuted)
                    Text(verbatim: err ?? "Worked\(e.ms.map { " \(Int((Double($0) / 1000).rounded())) s" } ?? "") · \(e.steps.count) step\(e.steps.count == 1 ? "" : "s")")
                        .type(Txt.tiny.size(12).color(err != nil ? Ui.danger : Ui.textMuted)).lineLimit(2).multilineTextAlignment(.leading)
                    if !e.steps.isEmpty { PhIcon(Ph.caretDown, size: 12, tint: Ui.faint).rotationEffect(.degrees(open ? 180 : 0)) }
                }
                .padding(.horizontal, 6).padding(.vertical, 4)
                .contentShape(Shapes.control)
            }
            .buttonStyle(.plain)
            .accessibilityHint(e.steps.isEmpty ? "" : (open ? "Hides the steps" : "Shows the steps"))
            if open {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(e.steps) { s in
                        Text(verbatim: s.label.isBlank ? s.kind : s.label).type(Txt.small.color(Ui.secondary)).lineLimit(1)
                        if !s.detail.isBlank && s.kind != "think" { Text(verbatim: s.detail).type(Txt.tiny).lineLimit(3) }
                    }
                }
                .padding(.leading, 26).padding(.top, 2)
                .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 4)
    }
}

/// The silicon working on a reply: what it is doing now, and its words as they come.
struct ChatLiveRow: View {
    var m: ChatModel
    var wide: CGFloat = 300

    var body: some View {
        if let live = m.live {
            let bg = ChatBubbleColors.silicon(m.who)
            let step = live.steps.last { $0.status != "completed" } ?? live.steps.last
            VStack(alignment: .leading, spacing: 0) {
                if !live.text.isBlank {
                    ChatRichText(text: live.text, markdown: true, ink: Ui.ink, mine: false, names: .none)
                        .padding(.horizontal, 12).padding(.vertical, 8)
                        .background(bg, in: BubbleShape(mine: false, first: true, last: true, tail: true))
                        .frame(maxWidth: wide, alignment: .leading)
                } else {
                    Dots(color: Ui.ink.opacity(0.45))
                        .padding(.horizontal, 14).padding(.vertical, 13)
                        .background(bg, in: BubbleShape(mine: false, first: true, last: true, tail: true))
                }
                if let step {
                    Text(verbatim: (step.label.isBlank ? "Working" : step.label) + "…").type(Txt.tiny.size(12)).lineLimit(1)
                        .padding(.leading, 8).padding(.top, 4)
                        .contentTransition(.opacity)
                        .animation(.easeOut(duration: 0.2), value: step.id)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, 8)
            .accessibilityElement(children: .combine)
            .accessibilityLabel("\(m.title) is working")
        }
    }
}

struct ChatTypingRow: View {
    var names: [String]

    var body: some View {
        HStack(spacing: 8) {
            Dots(color: Ui.ink.opacity(0.45))
                .padding(.horizontal, 14).padding(.vertical, 13)
                .background(Ui.otherBubble, in: BubbleShape(mine: false, first: true, last: true, tail: true))
            Text(verbatim: names.joined(separator: ", ") + (names.count == 1 ? " is typing" : " are typing")).type(Txt.tiny.size(12))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, 8)
        .accessibilityElement(children: .combine)
    }
}

/// A line across the chat with a word on it, as where a new session starts.
struct ChatDividerLine: View {
    var text: String

    var body: some View {
        HStack(spacing: 10) {
            Ui.borderSubtle.frame(height: 1)
            Text(verbatim: text).type(Txt.tiny.size(12).weight(500)).fixedSize()
            Ui.borderSubtle.frame(height: 1)
        }
        .padding(.horizontal, 16).padding(.vertical, 10)
    }
}

struct ChatDayLine: View {
    var text: String

    var body: some View {
        Text(verbatim: text).type(Txt.tiny.size(12).weight(500)).frame(maxWidth: .infinity).padding(.top, 16).padding(.bottom, 6)
            .accessibilityAddTraits(.isHeader)
    }
}

// ---------- attachments, each its own way ----------

struct ChatAttachmentView: View {
    var a: Attachment
    var mine: Bool
    var on: ChatHandlers
    /// A message on its way: nothing on it opens.
    var still = false
    var wide: CGFloat = 300

    var body: some View {
        switch a.kind {
        case "image", "gif": picture
        case "video": video
        case "audio": ChatAudio(a, mine: mine)
        case "link": link
        default: ChatFileCard(a: a, on: on, still: still, wide: wide)
        }
    }

    private var uploading: Bool { a.ref == nil && a.local != nil && a.gif == nil }

    @ViewBuilder private var picture: some View {
        // Its place is kept at its real size before it has loaded, when Silicon DM said how big it is.
        let most = Double(min(wide, 340))
        let fit = ChatActs.fitMedia(a.width, a.height, maxWidth: most, maxHeight: most * 1.33)
        Button { if !still { on.open(a) } } label: {
            ChatPicture(a: a, preview: a.kind == "gif", pixels: 720, fit: fit == nil, hold: CGSize(width: min(220, most), height: 160))
                .frame(width: fit?.width, height: fit?.height)
                .frame(maxWidth: fit == nil ? most : nil, minHeight: fit == nil ? 60 : nil, maxHeight: fit == nil ? most * 1.33 : nil)
                .background(Ui.muted)
                .clipShape(Shapes.overlay)
                .overlay { if uploading { ZStack { Color.white.opacity(0.2); Dots(color: .white) }.clipShape(Shapes.overlay) } }
                .contentShape(Shapes.overlay)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(a.kind == "gif" ? "GIF\(a.name.isBlank ? "" : ": \(a.name)")" : "Photo\(a.name.isBlank ? "" : ": \(a.name)")")
    }

    private var video: some View {
        Button { if !still { on.open(a) } } label: {
            HStack(spacing: 10) {
                PhIcon(Ph.play, size: 18, tint: .white, fill: true).frame(width: 36, height: 36).background(.white.opacity(0.18), in: Circle())
                VStack(alignment: .leading, spacing: 0) {
                    Text(verbatim: a.name.isBlank ? "Video" : a.name).type(Txt.label.color(.white)).lineLimit(1).truncationMode(.middle)
                    Text(verbatim: [a.duration > 0 ? When.duration(ms: a.duration) : "Video", bytes(a.size)].filter { !$0.isEmpty }.joined(separator: " · "))
                        .type(Txt.tiny.color(.white.opacity(0.7)))
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 14).padding(.vertical, 12)
            .frame(minWidth: 180, maxWidth: min(wide, 300), alignment: .leading)
            .background(Ui.ink, in: Shapes.overlay)
            .overlay { if uploading { ZStack { Color.white.opacity(0.25); Dots(color: .white) }.clipShape(Shapes.overlay) } }
            .contentShape(Shapes.overlay)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Video\(a.name.isBlank ? "" : ": \(a.name)")")
    }

    @ViewBuilder private var link: some View {
        let target = a.link ?? chatSrc(a)
        let u = ChatLinks.web(target)
        Button { if let url = u?.url ?? URL(string: target) { ChatText.open(url) } } label: {
            HStack(spacing: 10) {
                PhIcon(u.flatMap { Ph.named(ChatLinks.iconName($0.host)) } ?? Ph.link, size: 20, tint: Ui.secondary)
                VStack(alignment: .leading, spacing: 0) {
                    Text(verbatim: a.name.isBlank ? (u?.host ?? "Link") : a.name).type(Txt.label).lineLimit(1)
                    if let u { Text(verbatim: u.host.hasPrefix("www.") ? String(u.host.dropFirst(4)) : u.host).type(Txt.tiny) }
                }
            }
            .padding(.horizontal, 12).padding(.vertical, 10)
            .frame(maxWidth: min(wide, 320), alignment: .leading)
            .fixedSize(horizontal: true, vertical: false)
            .background(Ui.background, in: Shapes.container)
            .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
            .contentShape(Shapes.container)
        }
        .buttonStyle(.plain)
    }
}

/// A file: what it is and how big. A tap looks at it; its button saves it or passes it on.
struct ChatFileCard: View {
    var a: Attachment
    var on: ChatHandlers
    var still = false
    var wide: CGFloat = 300

    private var icon: String {
        let name = a.name.lowercased()
        if a.mime == "application/pdf" || name.hasSuffix(".pdf") { return Ph.filePdf }
        if a.mime?.hasPrefix("text/") == true { return Ph.fileText }
        if name.hasSuffix(".zip") { return Ph.fileZip }
        return Ph.file
    }

    var body: some View {
        let ready = a.ref != nil || a.local == nil
        HStack(spacing: 10) {
            Button { if ready && !still { on.look(a) } } label: {
                HStack(spacing: 10) {
                    PhIcon(icon, size: 20, tint: Ui.secondary).frame(width: 36, height: 36).background(Ui.muted, in: Shapes.control)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(verbatim: a.name.isBlank ? "File" : a.name).type(Txt.label).lineLimit(1).truncationMode(.middle)
                        let ext = String((a.name as NSString).pathExtension.uppercased().prefix(6))
                        Text(verbatim: [ext, bytes(a.size)].filter { !$0.isEmpty }.joined(separator: " · ")).type(Txt.tiny)
                    }
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("File: \(a.name.isBlank ? "file" : a.name)")
            .accessibilityHint("Opens it")
            if ready && !still { IconBtn(Ph.downloadSimple, "Save or share") { on.share(a) } } else if !ready { Dots().padding(10) }
        }
        .padding(.leading, 12).padding(.trailing, 4).padding(.vertical, 8)
        .frame(minWidth: 200, maxWidth: min(wide, 320), alignment: .leading)
        .background(Ui.background, in: Shapes.container)
        .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
    }
}
