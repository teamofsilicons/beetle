import SwiftUI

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
    /// Where the bubble is on screen, and whether it is lifted off the thread now (ChatLift).
    @State private var spot = ChatSpot()
    /// Where the reactions under it are.
    @State private var chips = ChatSpot()
    @State private var lifted = false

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
        .modifier(ChatSwiped(enabled: !selecting && acts.contains(.reply)) { x in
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
        .onAppear { on.holds.add(spot); on.holds.add(chips) }
        .onDisappear { on.holds.remove(spot); on.holds.remove(chips) }
        .onChange(of: spot.held) { lift() }
        .onChange(of: chips.held) {
            guard !selecting, !e.reactions.isEmpty else { return }
            Feel.tap()
            on.act(.reactions, e)
        }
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

    /// Held down: the bubble comes off the thread, with what can be done with it around it.
    private func lift() {
        guard !selecting, !lifted, !acts.isEmpty, spot.rect.width > 0 else { return }
        let held = ChatHeld(e: e, first: first, last: last, silicon: silicon, names: names, wide: wide - (showAvatar ? 42 : 0), acts: acts, at: { [spot, on] in on.holds.onScreen(spot.rect) }, on: on) { lifted = false }
        guard ChatLift.show(held) else { return }
        Feel.tap()
        lifted = true
    }

    @ViewBuilder private var message: some View {
        VStack(alignment: mine ? .trailing : .leading, spacing: 0) {
            if group && !mine && first {
                Text(verbatim: sender?.label ?? "Someone").type(Txt.tiny.size(12)).padding(.leading, showAvatar ? 46 : 12).padding(.bottom, 2)
            }
            HStack(alignment: .bottom, spacing: 6) {
                if showAvatar {
                    ZStack(alignment: .bottomLeading) { if last, let sender { Avatar(sender, size: 28) } }.frame(width: 36, alignment: .leading)
                }
                ChatBubbleBody(e: e, first: first, last: last, silicon: silicon, names: names, wide: wide - (showAvatar ? 42 : 0), on: on)
                    // While it is lifted, the one in the thread is not seen (its place is kept).
                    .opacity(lifted ? 0 : 1)
                    // And nothing in it is pressed: the touch that held it down is not also a tap on
                    // its picture or its file when the finger lifts.
                    .disabled(lifted)
                    .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(ChatHolds.space)) } action: { on.holds.place(spot, at: $0) }
                    .overlay(alignment: mine ? .bottomLeading : .bottomTrailing) {
                        if e.pinned != nil { PhIcon(Ph.pushPin, size: 12, tint: Ui.faint, fill: true).offset(x: mine ? -18 : 18).padding(.bottom, 6).accessibilityLabel("Pinned") }
                    }
                    .frame(maxWidth: wide - (showAvatar ? 42 : 0), alignment: mine ? .trailing : .leading)
            }
            if !e.reactions.isEmpty {
                ChatReactions(list: e.reactions, mine: mine, enabled: !selecting) { r in Feel.tick(); on.react(e, ChatActs.tapped(r)) }
                    // Held down: who gave what.
                    .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(ChatHolds.space)) } action: { on.holds.place(chips, at: $0) }
                    .onDisappear { chips.rect = .zero }
                    .accessibilityAction(named: "Who reacted") { on.act(.reactions, e) }
                    .frame(maxWidth: wide - (showAvatar ? 42 : 0), alignment: mine ? .trailing : .leading)
                    .padding(.leading, showAvatar ? 42 : 0).padding(.horizontal, 2).padding(.top, 3)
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
        .buttonStyle(.plain)
        .disabled(selecting || !known)
        .accessibilityHint("Shows what it said before")
    }
}

/// The pull to the left on a message, put on its row. From iOS 18 it is a gesture of UIKit's that
/// knows the thread's own scrolling (ChatSwipe); before it, a drag that runs alongside the scrolling
/// and only counts once it is plainly a pull to the left.
struct ChatSwiped: ViewModifier {
    var enabled: Bool
    var changed: (CGFloat) -> Void
    var ended: () -> Void
    /// Before iOS 18: whether this drag is a pull to the left (nil until it has moved enough to tell).
    @State private var sideways: Bool?

    init(enabled: Bool, changed: @escaping (CGFloat) -> Void, ended: @escaping () -> Void) {
        self.enabled = enabled; self.changed = changed; self.ended = ended
    }

    func body(content: Content) -> some View {
        if #available(iOS 18.0, *), !OldOS.pretend {
            content.gesture(ChatSwipe(enabled: enabled, changed: changed, ended: ended))
        } else {
            content.simultaneousGesture(
                DragGesture(minimumDistance: 18)
                    .onChanged { v in
                        if sideways == nil { sideways = v.translation.width < 0 && abs(v.translation.width) > abs(v.translation.height) * 1.7 }
                        if sideways == true { changed(v.translation.width + 18) }
                    }
                    .onEnded { _ in
                        if sideways == true { ended() }
                        sideways = nil
                    },
                including: enabled ? .all : .subviews)
        }
    }
}

/// A pull to the left on a message, and nothing else: scrolling up and down and the swipe back from
/// the screen's edge stay as they are.
@available(iOS 18.0, *)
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

extension ChatBubbleColors {
    /// Some of a colour on the page's own.
    static func wash(_ c: Color) -> Color { mix(Ui.background, c, 0.15) }
}
