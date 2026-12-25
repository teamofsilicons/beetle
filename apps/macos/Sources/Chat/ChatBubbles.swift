import SwiftUI

/// What a row tells the chat's page: what was asked for a message, a file to open or pass on.
@MainActor
final class ChatHandlers {
    var act: (ChatAct, Entry) -> Void = { _, _ in }
    /// Save or pass on a message's file.
    var share: (Attachment) -> Void = { _ in }
    /// A picture or a video, looked at.
    var open: (Attachment) -> Void = { _ in }
    /// Any other file, looked at.
    var look: (Attachment) -> Void = { _ in }
    var pick: (Entry) -> Void = { _ in }
    /// The carbon's emoji for a message; none takes theirs back.
    var react: (Entry, ChatReact) -> Void = { _, _ in }
    /// To another message of the thread (the one a reply quotes).
    var goTo: (String) -> Void = { _ in }
    /// What a silicon's own interface put in a message's menu.
    var extras: (Entry) -> [ChatExtra] = { _ in [] }
}

/// Something more a message's menu offers, that is not Beetle's own.
struct ChatExtra: Identifiable {
    var id: String
    var title: String
    var run: () -> Void
}

/// A Phosphor icon as a picture, for the system's own menus (which take no font).
@MainActor
enum ChatGlyph {
    private static var made: [String: NSImage] = [:]

    static func image(_ icon: String, size: CGFloat = 20) -> Image {
        let key = "\(icon)|\(size)"
        if let hit = made[key] { return Image(nsImage: hit) }
        let font = Fonts.phosphor(size)
        let img = NSImage(size: NSSize(width: size + 2, height: size + 2), flipped: false) { box in
            let s = NSAttributedString(string: icon, attributes: [.font: font, .foregroundColor: NSColor.black])
            let b = s.size()
            s.draw(at: NSPoint(x: (box.width - b.width) / 2, y: (box.height - b.height) / 2))
            return true
        }
        img.isTemplate = true
        made[key] = img
        return Image(nsImage: img)
    }
}

/// The colours of a bubble: the carbon's own in the accent, a silicon's a wash of its colour, people grey.
struct ChatBubbleColors {
    var bg: Color
    var ink: Color

    /// Some of one colour in another, in the light look and in the dark.
    static func wash(_ c: Color, light: CGFloat = 0.15, dark: CGFloat = 0.2) -> Color {
        let tint = NSColor(c)
        return Color(nsColor: NSColor(name: nil) { look in
            let night = look.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            var base = NSColor(hex: night ? 0x1C1C1D : 0xFFFFFF), ink = tint
            look.performAsCurrentDrawingAppearance { base = base.usingColorSpace(.sRGB) ?? base; ink = tint.usingColorSpace(.sRGB) ?? tint }
            return base.blended(withFraction: night ? dark : light, of: ink) ?? base
        })
    }

    static func silicon(_ who: Who) -> Color { wash(siliconColors(who).first ?? Ui.accent) }

    static func of(_ e: Entry, silicon: Who?, theme: ChatTheme = ChatTheme()) -> ChatBubbleColors {
        if let c = e.mine ? theme.bubble ?? theme.accent : theme.reply { return ChatBubbleColors(bg: c, ink: ChatTheme.on(c)) }
        if e.mine { return ChatBubbleColors(bg: Ui.accentFill, ink: .white) }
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
            Circle().fill(on ? Ui.accentFill : .clear)
            Circle().strokeBorder(on ? Ui.accentFill : Ui.borderStrong, lineWidth: 1.5)
            if on { PhIcon(Ph.check, size: 13, tint: .white).transition(.scale.combined(with: .opacity)) }
        }
        .frame(width: 22, height: 22)
        .animation(.snappy(duration: 0.15), value: on)
    }
}

/// One message: who said it (in a group), what it answers, what came with it, its words, and for the
/// carbon's last one where it has got to. Its own way for each kind of attachment. While messages are
/// being picked (`selecting`) a click anywhere on it picks it or lets it go, and nothing else on it answers.
/// Under the pointer it offers a reaction, a reply and the rest; a right click has everything.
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

    /// It was just gone to (a pin, a search): marked for a moment.
    var marked = false

    @State private var over = false
    @State private var picking = false

    nonisolated static func == (a: ChatMessageRow, b: ChatMessageRow) -> Bool {
        a.e == b.e && a.first == b.first && a.last == b.last && a.group == b.group && a.silicon == b.silicon && a.names.stamp == b.names.stamp
            && a.receipt == b.receipt && a.selecting == b.selecting && a.picked == b.picked && a.acts == b.acts && a.wide == b.wide && a.marked == b.marked
    }

    private var mine: Bool { e.mine }
    private var sender: Who? { e.role == "silicon" && silicon != nil ? silicon : e.from }
    private var showAvatar: Bool { group && !mine }

    var body: some View {
        HStack(alignment: .center, spacing: 0) {
            if selecting { ChatCheck(on: picked).padding(.trailing, 10).transition(.move(edge: .leading).combined(with: .opacity)) }
            message.frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
        }
        .padding(.top, first ? 8 : 2)
        .background { if marked { Squircle(12).fill(Ui.accentSubtle).padding(.horizontal, -8).padding(.vertical, -2) } }
        .contentShape(Rectangle())
        .overlay {
            if selecting {
                Color.clear.contentShape(Rectangle()).onTapGesture { on.pick(e) }
                    .accessibilityElement()
                    .accessibilityLabel(picked ? "Picked" : "Not picked")
                    .accessibilityAddTraits(.isButton)
            }
        }
        .onHover { now in if now != over { over = now } }
        .contextMenu { if !selecting { menu } }
        .animation(.snappy(duration: 0.22), value: selecting)
        // What holding a message offers, for VoiceOver: each as an action of its own.
        .accessibilityActions {
            if !selecting {
                ForEach(ChatActs.items(for: e, acts: acts)) { item in Button(item.title) { run(item) } }
                if ChatActs.reactable(e) {
                    ForEach(ChatActs.quick, id: \.self) { emoji in
                        Button(ChatActs.given(e).contains(emoji) ? "Take back \(emoji)" : "React with \(emoji)") { on.react(e, ChatActs.tapped(emoji, on: e)) }
                    }
                    Button("More emoji") { on.act(.react, e) }
                }
            }
        }
    }

    private func run(_ item: ChatActItem) {
        if let act = item.act { on.act(act, e) } else if let a = item.save { on.share(a) }
    }

    /// Everything that can be done with it, as the system's own menu.
    @ViewBuilder private var menu: some View {
        if ChatActs.reactable(e) {
            ControlGroup {
                ForEach(ChatActs.quick, id: \.self) { emoji in Button(emoji) { on.react(e, ChatActs.tapped(emoji, on: e)) } }
            }
            .controlGroupStyle(.palette)
            Button("More Reactions…") { on.act(.react, e) }
            Divider()
        }
        ForEach(ChatActs.items(for: e, acts: acts)) { item in
            if item.act == .select || item.act == .delete || item.act == .info { Divider() }
            Button(item.title, role: item.danger ? .destructive : nil) { run(item) }
        }
        let more = on.extras(e)
        if !more.isEmpty {
            Divider()
            ForEach(more) { x in Button(x.title, action: x.run) }
        }
    }

    /// Beside the bubble while the pointer is on it.
    private var tools: some View {
        HStack(spacing: 0) {
            if ChatActs.reactable(e) {
                IconBtn(Ph.smiley, "React", tint: Ui.textMuted, size: 26) { picking = true }
                    .popover(isPresented: $picking, arrowEdge: .top) {
                        HStack(spacing: 2) {
                            ForEach(ChatActs.quick, id: \.self) { emoji in
                                Button { picking = false; on.react(e, ChatActs.tapped(emoji, on: e)) } label: {
                                    Text(emoji).font(.system(size: 20)).frame(width: 34, height: 34)
                                        .background(ChatActs.given(e).contains(emoji) ? Ui.accentSubtle : .clear, in: Squircle(9))
                                }
                                .buttonStyle(RoundPress())
                            }
                            IconBtn(Ph.plus, "More", tint: Ui.textMuted, size: 34) { picking = false; on.act(.react, e) }
                        }
                        .padding(6)
                    }
            }
            if acts.contains(.reply) { IconBtn(Ph.arrowBendUpLeft, "Reply", tint: Ui.textMuted, size: 26) { on.act(.reply, e) } }
            Menu { menu } label: { PhIcon(Ph.dotsThree, size: 16, tint: Ui.textMuted).frame(width: 26, height: 26).aloneInMenu() }
                .menuStyle(.button).buttonStyle(RoundPress()).menuIndicator(.hidden).fixedSize().accessibilityLabel("More")
        }
        .opacity((over || picking) && !selecting ? 1 : 0)
        .allowsHitTesting(over || picking)
    }

    @ViewBuilder private var pin: some View {
        if e.pinned != nil { PhIcon(Ph.pushPinSimple, size: 12, tint: Ui.textMuted).padding(.bottom, 7).help("Pinned") }
    }

    @ViewBuilder private var message: some View {
        VStack(alignment: mine ? .trailing : .leading, spacing: 0) {
            if group && !mine && first {
                Text(verbatim: sender?.label ?? "Someone").type(Txt.tiny.size(11.5)).padding(.leading, showAvatar ? 46 : 12).padding(.bottom, 2)
            }
            HStack(alignment: .bottom, spacing: 6) {
                if mine { tools; pin }
                if showAvatar {
                    ZStack(alignment: .bottomLeading) { if last, let sender { Avatar(sender, size: 28) } }.frame(width: 36, alignment: .leading)
                }
                ChatBubbleBody(e: e, first: first, last: last, silicon: silicon, names: names, wide: wide - (showAvatar ? 42 : 0), on: on)
                    .modifier(AtMost(width: wide - (showAvatar ? 42 : 0))).fixedSize(horizontal: false, vertical: true)
                if !mine { pin; tools }
            }
            if !e.reactions.isEmpty {
                ChatReactions(list: e.reactions, mine: mine, enabled: !selecting) { r in on.react(e, ChatActs.tapped(r)) }
                    // Who gave what.
                    .contextMenu { Button("Who Reacted") { on.act(.reactions, e) } }
                    .accessibilityAction(named: "Who reacted") { on.act(.reactions, e) }
                    .frame(maxWidth: wide - (showAvatar ? 42 : 0), alignment: mine ? .trailing : .leading)
                    .padding(.leading, showAvatar ? 42 : 0).padding(.leading, mine ? 90 : 0).padding(.horizontal, 2).padding(.top, 3)
            }
            if mine, receipt != nil || wasEdited {
                HStack(spacing: 4) {
                    if wasEdited { edits }
                    if wasEdited, receipt != nil { Text(verbatim: "·").type(Txt.tiny) }
                    if let receipt { Text(receipt).type(Txt.tiny).contentTransition(.opacity) }
                }
                .padding(.top, 2).padding(.trailing, 4)
                .transition(.opacity)
            }
            if wasEdited && !mine {
                edits.padding(.leading, showAvatar ? 46 : 12).padding(.top, 1)
            }
        }
        .animation(.easeOut(duration: 0.2), value: receipt)
    }
}

/// No wider than this, and no wider than it needs: what stands beside a short bubble is beside it.
private struct AtMost: ViewModifier {
    var width: CGFloat
    func body(content: Content) -> some View { Hug(width: width) { content } }

    private struct Hug: Layout {
        var width: CGFloat
        private func room(_ p: ProposedViewSize) -> ProposedViewSize { ProposedViewSize(width: min(p.width ?? width, width), height: p.height) }
        func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { subviews.first?.sizeThatFits(room(proposal)) ?? .zero }
        func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
            subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(width: bounds.width, height: bounds.height))
        }
    }
}

extension ChatMessageRow {
    /// Whether Beetle can be asked what it said before.
    private var known: Bool {
        #if DEBUG
        if ChatEdits.standsIn { return true }
        #endif
        return e.code != nil
    }

    /// Whether it was changed after it was sent.
    var wasEdited: Bool {
        #if DEBUG
        if ChatEdits.standsIn, e.mine, !e.text.isBlank { return true }
        #endif
        return e.edited
    }

    /// "Edited" under a message: pressed, it shows what the message said before.
    var edits: some View {
        Button { Feel.tap(); on.act(.edits, e) } label: {
            Text("Edited").type(Txt.tiny).underline(false).contentShape(Rectangle().inset(by: -6))
        }
        .buttonStyle(PlainPress())
        .disabled(selecting || !known)
        .accessibilityHint("Shows what it said before")
    }
}

/// A message's bubble itself: what it answers, what came with it and its words. 
struct ChatBubbleBody: View {
    var e: Entry
    var first: Bool
    var last: Bool
    var silicon: Who?
    var names: ChatNames
    /// How wide it may be.
    var wide: CGFloat
    var on: ChatHandlers

    @Environment(\.chatTheme) private var theme
    private var mine: Bool { e.mine }

    var body: some View {
        VStack(alignment: mine ? .trailing : .leading, spacing: 3) {
            if e.forwarded {
                HStack(spacing: 4) {
                    PhIcon(Ph.arrowBendUpRight, size: 12, tint: Ui.faint)
                    Text("Forwarded").type(Txt.tiny.size(11.5).color(Ui.faint))
                }
                .padding(.horizontal, 4)
            }
            if let r = e.reply {
                ChatQuote(from: r.from.label, text: r.text, gone: r.gone, mine: mine, wide: min(wide, 300))
                    .onTapGesture { if !r.gone { on.goTo(r.id) } }
                    .accessibilityHint(r.gone ? "" : "Goes to it")
            }
            ForEach(Array(e.attachments.enumerated()), id: \.offset) { _, a in
                ChatAttachmentView(a: a, mine: mine, on: on, wide: wide)
            }
            words
        }
    }

    @ViewBuilder private var words: some View {
        if e.text.isBlank {
            EmptyView()
        } else if e.attachments.isEmpty, let link = ChatLinks.only(e.text) {
            // Only a link: its card when Beetle opens it itself (a file, Briefcase, Write…), else its tag.
            OpenCardView(url: link.url, wide: wide) { ChatBigLink(link: link) }
        } else if let big = ChatEmojiText.only(e.text, emojis: e.emojis) {
            // One to three custom emoji and nothing else: big, as a message of emoji is.
            HStack(spacing: 4) {
                ForEach(Array(big.enumerated()), id: \.offset) { _, c in
                    RemoteImage(c.image, pixels: 160, fit: true) { Color.clear }.frame(width: 48, height: 48)
                        .accessibilityLabel(c.name.replacingOccurrences(of: "_", with: " "))
                }
            }
            .padding(.vertical, 2)
        } else if ChatInline.emojiOnly(e.text) {
            Text(verbatim: e.text.trimmingCharacters(in: .whitespacesAndNewlines)).font(.system(size: 38)).padding(.vertical, 2)
        } else {
            let colors = ChatBubbleColors.of(e, silicon: silicon, theme: theme)
            // Briefcase links among the words: each also as its card, under them, once Beetle has said what it is.
            let cases = OpenLinks.briefcaseLinks(in: e.text)
            ChatRichText(text: e.text, markdown: ChatActs.marked(e), ink: colors.ink, mine: mine, names: names, emojis: e.emojiPictures)
                .padding(.horizontal, 12).padding(.vertical, 8)
                .background(colors.bg, in: BubbleShape(mine: mine, first: first, last: last, tail: true))
                .task(id: cases) { for url in cases { _ = await OpenCards.shared.ask(url) } }
            ForEach(cases, id: \.self) { url in
                if let c = OpenCards.shared.card(url), c.drawn { OpenCardFace(card: c, wide: wide) { Open.follow(c, url) } }
            }
        }
    }
}

/// The reactions a message was given, under it: each emoji once, with how many gave it when more
/// than one. The carbon's own are tinted: a tap on one of those takes it back, a tap on anyone
/// else's gives it too (web/tab/tab.js reactionsNode, tab.css .bt-react).
struct ChatReactions: View {
    var list: [Reaction]
    var mine: Bool
    var enabled = true
    var tap: (Reaction) -> Void

    var body: some View {
        ChatFlow(spacing: 4, trailing: mine) {
            ForEach(list, id: \.emoji) { r in
                HStack(spacing: 4) {
                    if let image = r.image {
                        // A custom emoji of Silicon DM's: its picture, the size an emoji is.
                        RemoteImage(image, pixels: 54, fit: true) { Color.clear }.frame(width: 17, height: 17)
                    } else {
                        Text(verbatim: r.emoji).font(.system(size: 13.5))
                    }
                    if r.count > 1 { Text(verbatim: "\(r.count)").font(Font(Fonts.allo(11.5, 500))).foregroundStyle(r.mine ? Ui.accent : Ui.faint).contentTransition(.numericText()) }
                }
                .padding(.horizontal, 7)
                .frame(minHeight: 24)
                .background(r.mine ? Ui.accent.opacity(0.1) : Ui.raised, in: Squircle(8))
                .overlay { Squircle(8).strokeBorder(r.mine ? Ui.accent.opacity(0.45) : Ui.border, lineWidth: 1) }
                .contentShape(Rectangle())
                .onTapGesture { if enabled { tap(r) } }
                .help(r.names.joined(separator: ", "))
                .accessibilityElement(children: .ignore)
                .accessibilityAddTraits(.isButton)
                .accessibilityLabel("\(r.spoken), \(r.count). \(r.names.joined(separator: ", "))")
                .accessibilityHint(r.mine ? "Takes yours back" : "Gives it too")
                .accessibilityAddTraits(r.mine ? .isSelected : [])
            }
        }
        .animation(.snappy(duration: 0.2), value: list)
    }
}

/// Things in a line that goes on to the next when it is full, from the left or (`trailing`) the right.
struct ChatFlow: Layout {
    var spacing: CGFloat = 4
    var trailing = false

    private func rows(_ subviews: Subviews, width: CGFloat) -> [[(Int, CGSize)]] {
        var rows: [[(Int, CGSize)]] = [[]]
        var x: CGFloat = 0
        for (i, v) in subviews.enumerated() {
            let s = v.sizeThatFits(.unspecified)
            if x > 0, x + s.width > width { rows.append([]); x = 0 }
            rows[rows.count - 1].append((i, s))
            x += s.width + spacing
        }
        return rows
    }

    private func wide(_ row: [(Int, CGSize)]) -> CGFloat { row.reduce(0) { $0 + $1.1.width } + spacing * CGFloat(max(0, row.count - 1)) }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let all = rows(subviews, width: proposal.width ?? .infinity)
        let h = all.reduce(0) { $0 + ($1.map(\.1.height).max() ?? 0) } + spacing * CGFloat(max(0, all.count - 1))
        return CGSize(width: all.map(wide).max() ?? 0, height: h)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in rows(subviews, width: bounds.width) {
            var x = trailing ? bounds.maxX - wide(row) : bounds.minX
            let h = row.map(\.1.height).max() ?? 0
            for (i, s) in row {
                subviews[i].place(at: CGPoint(x: x, y: y + (h - s.height) / 2), proposal: ProposedViewSize(s))
                x += s.width + spacing
            }
            y += h + spacing
        }
    }
}

/// What a message answers, over it.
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

/// A message on its way (or one that did not go): in the thread the moment it is sent, drawn as the
/// carbon's own, with a small clock under it until Beetle has it. Its files show from this Mac,
/// each with how far it has got; a voice note says its words are being written down.
struct ChatPendingRow: View {
    var o: Outgoing
    var m: ChatModel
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
                ForEach(Array(o.attachments.enumerated()), id: \.offset) { _, a in
                    ChatAttachmentView(a: a, mine: true, on: on, still: true, wide: wide, up: m.upload(of: a), going: !o.failed && !o.waiting)
                }
                if !o.text.isBlank {
                    ChatRichText(text: o.text, markdown: false, ink: .white, mine: true, names: names)
                        .padding(.horizontal, 12).padding(.vertical, 8)
                        .background(Ui.accentFill, in: BubbleShape(mine: true, first: true, last: true, tail: true))
                }
            }
            .frame(maxWidth: wide, alignment: .trailing)
            Group {
                if o.failed {
                    HStack(spacing: 0) {
                        PhIcon(Ph.warningCircle, size: 12, tint: Ui.danger).padding(.trailing, 4)
                        Text("Not delivered").type(Txt.tiny.color(Ui.danger))
                        Button(action: retry) { Text("  ·  Retry").type(Txt.tiny.color(Ui.accent).weight(600)).frame(minHeight: 28).contentShape(Rectangle()) }.buttonStyle(PlainPress())
                        Button(action: discard) { Text("  ·  Delete").type(Txt.tiny.color(Ui.textMuted)).frame(minHeight: 28).contentShape(Rectangle()) }.buttonStyle(PlainPress())
                    }
                } else if o.waiting {
                    HStack(spacing: 0) {
                        PhIcon(Ph.clock, size: 12, tint: Ui.faint).padding(.trailing, 4)
                        Text("Sends when you’re online").type(Txt.tiny)
                        Button(action: discard) { Text("  ·  Delete").type(Txt.tiny.color(Ui.textMuted)).frame(minHeight: 28).contentShape(Rectangle()) }.buttonStyle(PlainPress())
                    }
                } else {
                    PhIcon(Ph.clock, size: 12, tint: Ui.faint).padding(.top, 3).padding(.trailing, 4)
                        .accessibilityLabel("Sending")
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
                // A turn that failed says why in the same quiet look as the rest: a warning mark, grey words.
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    PhIcon(err != nil ? Ph.warning : Ph.sparkle, size: 14, tint: Ui.textMuted)
                    Text(verbatim: err ?? "Worked\(e.ms.map { " \(Int((Double($0) / 1000).rounded())) s" } ?? "") · \(e.steps.count) step\(e.steps.count == 1 ? "" : "s")")
                        .type(Txt.tiny.size(12).color(Ui.textMuted)).lineLimit(err != nil ? 4 : 2).multilineTextAlignment(.leading)
                    if !e.steps.isEmpty { PhIcon(Ph.caretDown, size: 12, tint: Ui.faint).rotationEffect(.degrees(open ? 180 : 0)) }
                }
                .padding(.horizontal, 6).padding(.vertical, 4)
                .contentShape(Shapes.control)
            }
            .buttonStyle(PlainPress())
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

/// The silicon can't think (its provider is signed out, or at its limit): said where "Thinking…"
/// would be, quietly, with at most one small button that opens the Home. It can't be dismissed and
/// goes by itself when Beetle says the silicon can think again.
struct ChatStuckRow: View {
    var blocked: Blocked

    var body: some View {
        let words = ChatStuck.words(blocked)
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            PhIcon(Ph.warning, size: 14, tint: Ui.textMuted)
            Text(verbatim: words).type(Txt.tiny.size(12).color(Ui.textMuted)).multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
            if let go = ChatStuck.button(blocked) {
                Button { Beetle.nav.go(.home) } label: {
                    Text(verbatim: go).type(Txt.tiny.size(12).color(Ui.accent).weight(600)).lineLimit(1).fixedSize()
                        .padding(.leading, 2).frame(minHeight: 28).contentShape(Rectangle())
                }
                .buttonStyle(PlainPress())
                .accessibilityHint("Opens your Home")
            }
        }
        .padding(.horizontal, 6)
        // As wide as the thread: the words are a sentence, and wrap less this way.
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, 6)
        .accessibilityElement(children: .contain)
    }
}

/// The silicon working on a reply: what it is doing now, and its words as they come.
struct ChatLiveRow: View {
    var m: ChatModel
    var wide: CGFloat = 300

    var body: some View {
        if let live = m.live {
            let bg = ChatBubbleColors.silicon(m.who)
            let label = Self.label(live)
            VStack(alignment: .leading, spacing: 0) {
                if !live.text.isBlank {
                    ChatRichText(text: live.text, markdown: true, ink: Ui.ink, mine: false, names: .none)
                        .padding(.horizontal, 12).padding(.vertical, 8)
                        .background(bg, in: BubbleShape(mine: false, first: true, last: true, tail: true))
                        .frame(maxWidth: wide, alignment: .leading)
                } else {
                    Dots(color: Ui.ink.opacity(0.45), dot: 7)
                        .padding(.horizontal, 14).padding(.vertical, 13)
                        .background(bg, in: BubbleShape(mine: false, first: true, last: true, tail: true))
                }
                if let label {
                    Text(verbatim: label).type(Txt.tiny.size(12)).lineLimit(1)
                        .padding(.leading, 8).padding(.top, 4)
                        .contentTransition(.opacity)
                        .animation(.easeOut(duration: 0.2), value: label)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, 8)
            .accessibilityElement(children: .combine)
            .accessibilityLabel("\(m.title) is working")
        }
    }

    /// The quiet line under the row, as the web words it (web/tab/tab.js updateLive): what the
    /// newest step is doing, and once the answer is being written, how much work went into it.
    static func label(_ live: Live) -> String? {
        guard let step = live.steps.last else { return nil }
        if !live.text.isBlank { return "Working · \(live.steps.count) step\(live.steps.count == 1 ? "" : "s")" }
        let now = step.label.isBlank ? "Working" : step.label
        return now.replacingOccurrences(of: "[\\s.:…]+$", with: "", options: .regularExpression) + "…"
    }
}

struct ChatTypingRow: View {
    var names: [String]

    var body: some View {
        HStack(spacing: 8) {
            Dots(color: Ui.ink.opacity(0.45), dot: 7)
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
    /// Its upload, while it is on its way to Beetle, and whether its message is still going at all.
    var up: ChatUpload?
    var going = true

    var body: some View {
        switch a.kind {
        case "image", "gif": picture
        case "video": video
        case "audio": ChatAudio(a, mine: mine, working: a.voice && uploading && going)
        case "link": link
        default:
            if !still, let url = OpenLinks.briefcaseFile(a) {
                OpenCardView(url: url, wide: wide) { file }
            } else { file }
        }
    }

    private var file: some View {
        ChatFileCard(a: a, on: on, still: still, wide: wide, up: up, going: going)
    }

    private var uploading: Bool { a.ref == nil && a.local != nil && a.gif == nil }

    /// Over a picture or a video on its way: how much of it Beetle has.
    @ViewBuilder private var progress: some View {
        if uploading && going { ZStack { Color.black.opacity(0.18); ChatUploadRing(part: up?.part ?? 0) }.clipShape(Shapes.overlay) }
    }

    @State private var near = false

    @ViewBuilder private var picture: some View {
        let most = Double(min(wide, a.sticker ? 140 : 340))
        let fit = ChatActs.fitMedia(a.width, a.height, maxWidth: most, maxHeight: most * 1.33)
        Button { if !still { on.open(a) } } label: {
            (a.sticker ? Color.clear : Ui.muted).frame(width: a.sticker ? most : fit.width, height: a.sticker ? most : fit.height)
                // Lay out the frame with the thread. Only fetch and animate nearby pictures.
                .onGeometryChange(for: Bool.self) { g in
                    guard let viewport = g.bounds(of: .scrollView(axis: .vertical)) else { return true }
                    return viewport.insetBy(dx: 0, dy: -700).intersects(CGRect(origin: .zero, size: g.size))
                } action: { near = $0 }
                .overlay {
                    if near { ChatPicture(a: a, preview: a.kind == "gif", pixels: 720, fit: true) }
                }
                .clipShape(Shapes.overlay)
                .overlay { progress }
                .contentShape(Shapes.overlay)
        }
        .buttonStyle(PlainPress())
        .accessibilityLabel(a.kind == "gif" ? a.sticker ? a.name : "GIF\(a.name.isBlank ? "" : ": \(a.name)")" : "Photo\(a.name.isBlank ? "" : ": \(a.name)")")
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
            .background(Ui.plate, in: Shapes.overlay)
            .overlay { progress }
            .contentShape(Shapes.overlay)
        }
        .buttonStyle(PlainPress())
        .accessibilityLabel("Video\(a.name.isBlank ? "" : ": \(a.name)")")
    }

    @ViewBuilder private var link: some View {
        let target = OpenLinks.briefcaseFile(a)?.absoluteString ?? a.link ?? chatSrc(a)
        let u = ChatLinks.web(target)
        if let u { OpenCardView(url: u.url, wide: wide) { linkTag(target, u) } } else { linkTag(target, u) }
    }

    private func linkTag(_ target: String, _ u: ChatLink?) -> some View {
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
            .background(Ui.raised, in: Shapes.container)
            .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
            .contentShape(Shapes.container)
        }
        .buttonStyle(PlainPress())
    }
}

/// A file: what it is and how big. A tap looks at it; its button saves it or passes it on. On its
/// way to Beetle it says how far it has got, with a bar along its foot.
struct ChatFileCard: View {
    var a: Attachment
    var on: ChatHandlers
    var still = false
    var wide: CGFloat = 300
    var up: ChatUpload?
    var going = true
    @Environment(\.accessibilityReduceMotion) private var calm

    private var icon: String {
        let name = a.name.lowercased()
        if a.mime == "application/pdf" || name.hasSuffix(".pdf") { return Ph.filePdf }
        if a.mime?.hasPrefix("text/") == true { return Ph.fileText }
        if name.hasSuffix(".zip") { return Ph.fileZip }
        return Ph.file
    }

    var body: some View {
        let ready = a.ref != nil || a.local == nil
        let part = up?.part ?? 0
        HStack(spacing: 10) {
            Button { if ready && !still { on.look(a) } } label: {
                HStack(spacing: 10) {
                    PhIcon(icon, size: 20, tint: Ui.secondary).frame(width: 36, height: 36).background(Ui.muted, in: Shapes.control)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(verbatim: a.name.isBlank ? "File" : a.name).type(Txt.label).lineLimit(1).truncationMode(.middle)
                        let ext = String((a.name as NSString).pathExtension.uppercased().prefix(6))
                        if !ready && going {
                            Text(verbatim: up?.words ?? "Starting…").type(Txt.tiny).monospacedDigit().lineLimit(1).minimumScaleFactor(0.8)
                        } else {
                            Text(verbatim: [ext, bytes(a.size)].filter { !$0.isEmpty }.joined(separator: " · ")).type(Txt.tiny)
                        }
                    }
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(PlainPress())
            .accessibilityLabel("File: \(a.name.isBlank ? "file" : a.name)")
            .accessibilityHint("Opens it")
            if ready && !still { IconBtn(Ph.downloadSimple, "Save or share") { on.share(a) } }
        }
        .padding(.leading, 12).padding(.trailing, ready && !still ? 4 : 12).padding(.vertical, 8)
        .frame(minWidth: 200, maxWidth: min(wide, 320), alignment: .leading)
        .background(Ui.raised, in: Shapes.container)
        .overlay(alignment: .bottomLeading) {
            if !ready && going {
                GeometryReader { g in
                    ZStack(alignment: .leading) {
                        Ui.ink.opacity(0.06)
                        Ui.accent.frame(width: g.size.width * part)
                    }
                }
                .frame(height: 3)
                .animation(calm ? nil : .linear(duration: 0.18), value: part)
                .clipShape(Shapes.container)
            }
        }
        .clipShape(Shapes.container)
        .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
    }
}
