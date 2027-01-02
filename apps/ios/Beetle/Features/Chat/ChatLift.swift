import SwiftUI
import UIKit
import Observation

// Holding a message, as Messages does it: everything behind blurs and dims, the bubble stays sharp
// where it was and lifts a little, a bar of emoji pops in above it and what can be done with the
// message is a card below it. In a window of its own, so the header, the composer and any sheet
// the chat is in are covered too.

/// Where a message's bubble is on screen now. The row keeps it current; what lifts the bubble reads it.
@MainActor @Observable
final class ChatSpot {
    /// In the thread's own space (ChatHolds.space).
    @ObservationIgnored var rect = CGRect.zero
    /// Whether a hold on it does anything now.
    @ObservationIgnored var on = true
    /// Goes up each time it is held down.
    var held = 0
}

/// A message held down: all that is needed to draw its bubble again over the thread, and to act on it.
struct ChatHeld {
    var e: Entry
    var first: Bool
    var last: Bool
    var silicon: Who?
    var names: ChatNames
    var wide: CGFloat
    var acts: [ChatAct]
    /// Where its bubble is in the window, now.
    var at: () -> CGRect
    var on: ChatHandlers
    /// The bubble is back in the thread.
    var done: () -> Void
}

/// Where the lifted bubble, the bar above it and the card below it go.
struct ChatLiftFit: Equatable {
    var bubble: CGRect
    var bar: CGRect
    var card: CGRect

    static let gap: CGFloat = 8
    static let margin: CGFloat = 10
    /// The least of a bubble that is shown, however little room there is.
    static let least: CGFloat = 72

    /// The bubble stays where it is when the bar and the card fit around it; else it moves just far
    /// enough that they do. A bubble taller than the room is shown from its top, as much as fits.
    /// The bar and the card keep to the bubble's side (`mine`: the trailing one), inside `bounds`.
    /// One wider than the window is as wide as that, and scrolls.
    static func plan(bubble b: CGRect, mine: Bool, bar: CGSize, card: CGSize, in bounds: CGRect) -> ChatLiftFit {
        let bar = Floating.size(bar, in: bounds, margin: margin), card = Floating.size(card, in: bounds, margin: margin)
        let top = bounds.minY + margin, bottom = bounds.maxY - margin
        let above = bar.height > 0 ? bar.height + gap : 0
        // On a very short screen the card gives way (it scrolls), not the bubble.
        let cardHeight = max(0, min(card.height, bottom - top - above - least - gap))
        let below = cardHeight > 0 ? cardHeight + gap : 0
        let height = min(b.height, max(least, bottom - top - above - below))
        let y = min(max(b.minY, top + above), max(top + above, bottom - below - height))
        func beside(_ y: CGFloat, _ s: CGSize) -> CGRect { Floating.inside(CGRect(x: mine ? b.maxX - s.width : b.minX, y: y, width: s.width, height: s.height), bounds, margin: margin) }
        return ChatLiftFit(
            bubble: CGRect(x: b.minX, y: y, width: b.width, height: height),
            bar: beside(y - gap - bar.height, bar),
            card: beside(y + height + gap, CGSize(width: card.width, height: cardHeight))
        )
    }
}

/// Shows a held message over everything, and takes it away again.
@MainActor
enum ChatLift {
    private static var window: UIWindow?

    static var up: Bool { window != nil }

    @discardableResult
    static func show(_ held: ChatHeld) -> Bool {
        guard window == nil else { return false }
        guard let scene = Windows.inUse, Windows.shows(scene.activationState) else { return false }
        // The composer's keyboard is not Beetle's to cover: it goes, and comes back with the bubble.
        held.on.lift(true)
        let w = UIWindow(windowScene: scene)
        // Over a chat in a sheet of its own (Ask), under a call.
        w.windowLevel = .normal + 10
        w.backgroundColor = .clear
        w.overrideUserInterfaceStyle = .light
        // What the status bar and the home bar need, from the window the chat is in (a window that
        // ignores its safe area is told of none).
        let safe = (scene.keyWindow ?? scene.windows.first)?.safeAreaInsets ?? .zero
        let host = UIHostingController(rootView: ChatLiftView(held: held, safe: safe).environment(\.chatTheme, held.on.theme).tint(Ui.accent))
        host.view.backgroundColor = .clear
        host.view.accessibilityViewIsModal = true
        w.rootViewController = host
        w.isHidden = false
        window = w
        UIAccessibility.post(notification: .screenChanged, argument: host.view)
        return true
    }

    static func hide() {
        window?.isHidden = true
        window = nil
        UIAccessibility.post(notification: .screenChanged, argument: nil)
    }
}

/// The blur, the lifted bubble, the emoji above it and the actions below it.
private struct ChatLiftView: View {
    var held: ChatHeld
    var safe: UIEdgeInsets

    /// Everything is in its place (false: on its way in, or on its way out).
    @State private var open = false
    @State private var closing = false
    /// The bubble's little rise as it comes off the thread.
    @State private var rise: CGFloat = 1
    /// Where the bubble was when it was held: where it starts from.
    @State private var from = CGRect.zero
    /// The emoji that was just tapped: it bounces before everything goes.
    @State private var bounced: String?
    @State private var pulled: CGFloat = 0
    @Environment(\.accessibilityReduceMotion) private var still

    private var e: Entry { held.e }
    private var mine: Bool { e.mine }
    private var items: [ChatActItem] { ChatActs.items(for: e, acts: held.acts, extra: held.on.extra) }

    private static let cell: CGFloat = 38
    private static let row: CGFloat = 44
    private static let cardWidth: CGFloat = 250
    private var barSize: CGSize {
        // The quick ones, and "+" for all the rest.
        ChatActs.reactable(e) ? CGSize(width: Self.cell * CGFloat(ChatActs.quick.count + 1) + 4 * CGFloat(ChatActs.quick.count) + 16, height: Self.cell + 12) : .zero
    }

    private var spring: Animation { still ? .easeOut(duration: 0.2) : .spring(response: 0.32, dampingFraction: 0.78) }

    var body: some View {
        GeometryReader { g in
            let bounds = CGRect(x: safe.left, y: safe.top, width: g.size.width - safe.left - safe.right, height: g.size.height - safe.top - safe.bottom)
            let start = from == .zero ? held.at() : from
            let fit = ChatLiftFit.plan(bubble: start, mine: mine, bar: barSize, card: CGSize(width: Self.cardWidth, height: Self.row * CGFloat(items.count)), in: bounds)
            // On its way out it goes back to where its message is now (the thread may have moved under it).
            let home = closing ? held.at() : start
            let rest = open || still ? fit.bubble.origin : home.origin
            ZStack(alignment: .topLeading) {
                backdrop
                bubble(start, shown: fit.bubble.height)
                    .scaleEffect(still ? 1 : rise)
                    .shadow(color: .black.opacity(open ? 0.16 : 0), radius: 18, y: 8)
                    .opacity(still && !open ? 0 : 1)
                    .offset(x: rest.x, y: rest.y + (open ? pulled * 0.35 : 0))
                    .animation(still ? nil : .spring(response: 0.34, dampingFraction: 0.82), value: rest)
                    .accessibilityHidden(true)
                if barSize.height > 0 {
                    bar.frame(width: fit.bar.width, height: fit.bar.height)
                        .scaleEffect(open || still ? 1 : 0.4, anchor: mine ? .bottomTrailing : .bottomLeading)
                        .opacity(open ? 1 : 0)
                        .offset(x: fit.bar.minX, y: fit.bar.minY + pulled * 0.35)
                }
                card.frame(width: fit.card.width, height: fit.card.height)
                    .scaleEffect(open || still ? 1 : 0.6, anchor: mine ? .topTrailing : .topLeading)
                    .opacity(open ? 1 : 0)
                    .offset(x: fit.card.minX, y: fit.card.minY + pulled * 0.35)
            }
            .frame(width: g.size.width, height: g.size.height, alignment: .topLeading)
            // The window turned or changed size: what was measured no longer holds.
            .onChange(of: g.size) { close(animated: false) }
        }
        .ignoresSafeArea()
        .onAppear(perform: appear)
        .accessibilityAction(.escape) { close() }
    }

    private func appear() {
        from = held.at()
        withAnimation(spring) { open = true }
        guard !still else { return }
        withAnimation(.spring(response: 0.18, dampingFraction: 0.6)) { rise = 1.04 }
        Task {
            try? await Task.sleep(nanoseconds: 150_000_000)
            withAnimation(.spring(response: 0.3, dampingFraction: 0.7)) { rise = 1 }
        }
    }

    /// Everything goes, the bubble settles back, and then `after` (the keyboard coming back, say).
    private func close(animated: Bool = true, refocus: Bool = true, then run: (() -> Void)? = nil) {
        guard !closing else { return }
        closing = true
        run?()
        let end = {
            held.done()
            ChatLift.hide()
            if refocus { held.on.lift(false) }
        }
        guard animated else { end(); return }
        withAnimation(still ? .easeOut(duration: 0.18) : .spring(response: 0.28, dampingFraction: 0.9)) { open = false; pulled = 0 }
        Task {
            try? await Task.sleep(nanoseconds: 260_000_000)
            end()
        }
    }

    // ---------- behind ----------

    /// A real blur with a soft dim over it. A tap on it, or a pull down, puts the message back.
    private var backdrop: some View {
        Rectangle().fill(.ultraThinMaterial)
            .overlay(Color.black.opacity(0.14))
            .opacity(open ? 1 : 0)
            .contentShape(Rectangle())
            .onTapGesture { close() }
            .gesture(
                DragGesture(minimumDistance: 12)
                    .onChanged { v in pulled = max(0, v.translation.height) }
                    .onEnded { v in
                        if v.translation.height > 60 || v.predictedEndTranslation.height > 160 { close() } else { withAnimation(spring) { pulled = 0 } }
                    }
            )
            .accessibilityElement()
            .accessibilityLabel("Close")
            .accessibilityAddTraits(.isButton)
            .accessibilityAction { close() }
    }

    // ---------- the bubble ----------

    /// The bubble as it is in the thread, the size it is there. One taller than the room is shown from its top.
    @ViewBuilder private func bubble(_ at: CGRect, shown: CGFloat) -> some View {
        let whole = ChatBubbleBody(e: e, first: held.first, last: held.last, silicon: held.silicon, names: held.names, wide: held.wide, on: held.on)
            .frame(width: at.width, height: at.height, alignment: .top)
            .allowsHitTesting(false)
        if shown < at.height - 0.5 {
            whole.frame(height: shown, alignment: .top).clipShape(RoundedRectangle(cornerRadius: Ui.bubble, style: .continuous))
        } else {
            whole
        }
    }

    // ---------- the emoji ----------

    private var bar: some View {
        // (It scrolls in a window narrower than it.)
        ScrollView(.horizontal, showsIndicators: false) { faces }
            .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
            .background { ChatLiftSurface(shape: Capsule()) }.clipShape(Capsule())
    }

    private var faces: some View {
        let given = ChatActs.given(e)
        return HStack(spacing: 4) {
            ForEach(Array(ChatActs.quick.enumerated()), id: \.element) { i, emoji in
                let on = given.contains(emoji)
                Button {
                    Feel.tick()
                    withAnimation(.spring(response: 0.2, dampingFraction: 0.45)) { bounced = emoji }
                    let send = ChatActs.tapped(emoji, on: e)
                    Task {
                        try? await Task.sleep(nanoseconds: still ? 0 : 140_000_000)
                        close { held.on.react(e, send) }
                    }
                } label: {
                    Text(verbatim: emoji).font(.system(size: 27))
                        .frame(width: Self.cell, height: Self.cell)
                        .background(on ? Ui.accent.opacity(0.18) : .clear, in: Circle())
                        .scaleEffect(bounced == emoji ? 1.32 : 1)
                        .contentShape(Circle())
                }
                .buttonStyle(ChatLiftPress())
                // One after another, each with a little spring.
                .scaleEffect(open || still ? 1 : 0.01)
                .animation(still ? nil : .spring(response: 0.36, dampingFraction: 0.58).delay(open ? 0.05 + Double(i) * 0.035 : 0), value: open)
                .accessibilityLabel(on ? "Take back \(emoji)" : "React with \(emoji)")
                .accessibilityAddTraits(on ? .isSelected : [])
            }
            Button {
                Feel.tick()
                close(refocus: false) { held.on.act(.react, e) }
            } label: {
                PhIcon(Ph.plus, size: 17, tint: Ui.soft)
                    .frame(width: 30, height: 30)
                    .background(Color.black.opacity(0.06), in: Circle())
                    .frame(width: Self.cell, height: Self.cell)
                    .contentShape(Circle())
            }
            .buttonStyle(ChatLiftPress())
            .scaleEffect(open || still ? 1 : 0.01)
            .animation(still ? nil : .spring(response: 0.36, dampingFraction: 0.58).delay(open ? 0.05 + Double(ChatActs.quick.count) * 0.035 : 0), value: open)
            .accessibilityLabel("More emoji")
        }
        .padding(.horizontal, 8).padding(.vertical, 6)
    }

    // ---------- what can be done ----------

    private var card: some View {
        let list = items
        return ScrollView {
            VStack(spacing: 0) {
                ForEach(Array(list.enumerated()), id: \.element.id) { i, item in
                    Button {
                        Feel.tick()
                        // What goes on to the composer or to a page of its own takes the keyboard from there.
                        let refocus = item.act == .copy || item.save != nil
                        close(refocus: refocus) {
                            if let act = item.act { held.on.act(act, e) } else if let a = item.save { held.on.share(a) } else if let i = item.iface { held.on.iface(i, e) }
                        }
                    } label: {
                        HStack(spacing: 12) {
                            Text(item.title).type(Txt.bubble.color(item.danger ? Ui.danger : Ui.ink)).lineLimit(1).truncationMode(.middle)
                            Spacer(minLength: 0)
                            PhIcon(item.icon, size: 19, tint: item.danger ? Ui.danger : Ui.soft)
                        }
                        .padding(.horizontal, 16)
                        .frame(height: Self.row)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(ChatLiftRow())
                    .overlay(alignment: .bottom) {
                        if i < list.count - 1 { Color.black.opacity(0.1).frame(height: 1 / UIScreen.main.scale) }
                    }
                }
            }
        }
        .scrollBounceBehavior(.basedOnSize)
        .background { ChatLiftSurface(shape: Squircle(Ui.rContainer)) }
        .clipShape(Squircle(Ui.rContainer))
        .shadow(color: .black.opacity(0.12), radius: 20, y: 8)
    }
}

/// What the bar and the card are made of: a light, near-white surface the blur shows through a little.
private struct ChatLiftSurface<S: InsettableShape>: View {
    var shape: S

    var body: some View {
        shape.fill(.regularMaterial)
            .overlay(shape.fill(Ui.background.opacity(0.72)))
            .overlay(shape.strokeBorder(Color.white.opacity(0.7), lineWidth: 0.5))
            .shadow(color: .black.opacity(0.1), radius: 14, y: 5)
    }
}

/// An emoji under the finger: a little smaller.
private struct ChatLiftPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.scaleEffect(configuration.isPressed ? 0.86 : 1).animation(.spring(response: 0.2, dampingFraction: 0.7), value: configuration.isPressed)
    }
}

/// A row of the card under the finger: a shade darker.
private struct ChatLiftRow: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.background(configuration.isPressed ? Color.black.opacity(0.07) : .clear)
    }
}

// ---------- holding down ----------

/// One long press for the whole thread, UIKit's own on the thread's scroll view: a scroll that began
/// is not a hold, a hold that began is not a scroll, and nothing waits on a gesture of each row's
/// (those are made when first touched, and can miss that touch). Whatever can be held says where it
/// is (a ChatSpot); the press tells the one under the finger.
@MainActor
final class ChatHolds: NSObject, UIGestureRecognizerDelegate {
    /// The thread's own space: its messages' column, which moves with them as the thread scrolls,
    /// so a message's place in it changes only when the thread itself does.
    nonisolated static let space = "chat.thread"

    private var spots: [ObjectIdentifier: ChatSpot] = [:]
    private weak var scroll: UIScrollView?
    /// The view that is that column, in UIKit: what turns a place in it into one on screen.
    private weak var ground: UIView?
    private var press: [UIGestureRecognizer] = []

    func add(_ s: ChatSpot) { spots[ObjectIdentifier(s)] = s }
    func remove(_ s: ChatSpot) { spots[ObjectIdentifier(s)] = nil }

    func watch(_ s: UIScrollView, ground g0: UIView) {
        ground = g0
        guard scroll !== s else { return }
        for g in press { scroll?.removeGestureRecognizer(g) }
        let g = UILongPressGestureRecognizer(target: self, action: #selector(pressed(_:)))
        g.minimumPressDuration = 0.35
        // A pointer's right click opens the same, at once.
        let click = UITapGestureRecognizer(target: self, action: #selector(pressed(_:)))
        click.allowedTouchTypes = [UITouch.TouchType.indirectPointer.rawValue as NSNumber]
        click.buttonMaskRequired = .secondary
        press = [g, click]
        for g in press { g.delegate = self; s.addGestureRecognizer(g) }
        scroll = s
        position = s.observe(\.contentOffset) { [weak self] _, _ in
            MainActor.assumeIsolated { self?.rememberRow() }
        }
        rememberRow()
    }

    // Keep a message at the top of the viewport, even if only its middle is visible.
    // The top of a row in the column changes on reflow, never just because a finger moved.
    private var position: NSKeyValueObservation?
    private weak var reading: ChatSpot?
    private var adjusting = false

    private func rememberRow() {
        guard !adjusting, let scroll, let ground else { return }
        let gap = scroll.contentSize.height + scroll.adjustedContentInset.bottom - scroll.bounds.maxY
        guard gap > 1 else { reading = nil; return }
        let top = ground.convert(scroll.bounds, from: scroll).minY + scroll.adjustedContentInset.top
        if let reading, reading.rect.minY <= top, reading.rect.maxY > top { return }
        reading = spots.values.lazy
            .filter { !$0.rect.isEmpty && $0.rect.maxY > top && $0.rect.minY < top + scroll.bounds.height }
            .min { $0.rect.minY < $1.rect.minY }
    }

    /// A prepend, edit or delayed preview can move the reader's message. Compensate only for
    /// that row's movement, independent of the total change in height above and below it.
    func place(_ spot: ChatSpot, at rect: CGRect) {
        let old = spot.rect
        spot.rect = rect
        guard spot === reading, let scroll, !old.isEmpty, !rect.isEmpty else { return }
        let change = rect.minY - old.minY
        guard abs(change) > 0.5 else { return }
        adjusting = true
        scroll.contentOffset.y += change
        adjusting = false
    }

    /// A rect of the thread's space, as the window has it.
    func onScreen(_ r: CGRect) -> CGRect { ground?.convert(r, to: nil) ?? r }

    /// What can be held under the finger: what it is on, else what it is a hair off.
    private func under(_ g: UIGestureRecognizer) -> ChatSpot? {
        guard let ground else { return nil }
        let at = g.location(in: ground)
        let live = spots.values.filter { $0.on && $0.rect.width > 0 }
        return live.first { $0.rect.contains(at) } ?? live.first { $0.rect.insetBy(dx: -4, dy: -4).contains(at) }
    }

    /// Only over something that can be held: anywhere else the touch stays whoever's it was.
    func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
        return under(g) != nil
    }

    /// Beside SwiftUI's own recogniser, which has the touch from the start when it is on a button
    /// (a picture, a file) and would otherwise keep the hold from ever beginning; never beside a
    /// pan, so a thread being scrolled is not also held. (The row disables its bubble while it is
    /// lifted, so that button is not pressed when the finger lifts.)
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
        !(other is UIPanGestureRecognizer)
    }

    @objc private func pressed(_ g: UIGestureRecognizer) {
        if g.state == (g is UITapGestureRecognizer ? .ended : .began) { under(g)?.held += 1 }
    }
}

/// Sits behind the thread's messages, the size of their column: finds the scroll view they are in
/// and is the ground their places are measured on.
struct ChatHoldGround: UIViewRepresentable {
    let holds: ChatHolds

    func makeUIView(context: Context) -> Ground {
        let v = Ground()
        v.holds = holds
        v.isUserInteractionEnabled = false
        return v
    }
    func updateUIView(_ v: Ground, context: Context) { v.holds = holds }

    final class Ground: UIView {
        weak var holds: ChatHolds?
        override func didMoveToWindow() {
            super.didMoveToWindow()
            guard window != nil else { return }
            var up = superview
            while let v = up {
                if let s = v as? UIScrollView { holds?.watch(s, ground: self); return }
                up = v.superview
            }
        }
    }
}
