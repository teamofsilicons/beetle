import SwiftUI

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
                ForEach(ChatActs.items(for: e, acts: acts, extra: on.extra)) { item in Button(item.title) { run(item) } }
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
        if let act = item.act { on.act(act, e) } else if let a = item.save { on.share(a) } else if let i = item.iface { on.iface(i, e) }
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
        if !on.extra.isEmpty && !acts.isEmpty {
            Divider()
            ForEach(on.extra) { item in Button(item.title) { run(item) } }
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

extension ChatBubbleColors {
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
}

/// Behind a picture of the thread: says whether it is in sight or not far from it, which is when it is fetched and drawn.
struct ChatNear: View {
    @Binding var near: Bool

    var body: some View {
        Color.clear.onGeometryChange(for: Bool.self) { g in
            guard let viewport = g.bounds(of: .scrollView(axis: .vertical)) else { return true }
            return viewport.insetBy(dx: 0, dy: -700).intersects(CGRect(origin: .zero, size: g.size))
        } action: { near = $0 }
    }
}
