import SwiftUI

// How the thread keeps to its end while the newest is in sight, and how it is taken to one of its messages.
// What is done about it before iOS 18 and macOS 15 is each app's own (its `ChatFollow`).

/// How much room the thread has, and how far its end is from sight.
struct ChatFit: Equatable {
    var height: CGFloat
    var content: CGFloat
    var gap: CGFloat

    /// Near enough to the end to count as looking at the newest.
    static let near: CGFloat = 140
    /// Near enough to the top for the messages before to be fetched: before the reader gets there.
    static let far: CGFloat = 1600
    /// Skip a long animated trip through history.
    static let glide: CGFloat = 2400

    /// What a change in how the thread fits asks for: nothing (nil), or its end again, at once or eased.
    /// While the newest is in sight it stays in sight: when more arrives (a message, a step, the next
    /// words of an answer) and when the thread gets shorter (the keyboard, a reply, the "/" list).
    /// `calm`: no answer is being written out right now.
    static func move(from old: ChatFit, to new: ChatFit, calm: Bool) -> ChatMove? {
        let grew = new.content - old.content
        // Much less to show than before (messages deleted, a shorter history), or more room (the keyboard
        // went): never left looking past the end.
        if new.gap < -0.5 && (grew < -0.5 || new.height > old.height) { return .jump }
        // The newest button has a generous threshold. Following needs the actual bottom:
        // a reader who just started scrolling up mustn't get pulled back by a streaming reply.
        guard old.gap <= 1, new.gap > 1 else { return nil }
        guard grew > 0.5 || new.height < old.height - 1 else { return nil }
        return grew > 30 && calm && old.content > 1 ? .glide : .jump
    }

    /// A thread shorter than its room, lying at the bottom of it: all of it is in sight, and there is nowhere to go.
    var rests: Bool { content <= height && abs(height - content + gap) < 1 }

    /// How far the thread's end is below what is seen: nothing at the end.
    static func gap(content: CGFloat, offset: CGFloat, room: CGFloat, top: CGFloat) -> CGFloat {
        content - offset - room - top
    }

    /// `containerSize` is the room left between the insets (the bar the thread runs under at the
    /// top), and the offset counts from the scroll view's own top, so the top inset comes off too:
    /// without it the end read as an inset away, and little more than a line's growth as not there.
    @available(iOS 18.0, macOS 15.0, *)
    static func gap(_ g: ScrollGeometry) -> CGFloat {
        gap(content: g.contentSize.height, offset: g.contentOffset.y, room: g.containerSize.height, top: g.contentInsets.top)
    }
}

struct ChatFollowing {
    var enabled = true

    // Cached messages can briefly report the top before the first bottom alignment.
    // A scrollable page needs a reader moving back through history, even during a reflow.
    func wantsOlder(_ fit: ChatFit) -> Bool {
        guard fit.height > 0, fit.content > 0 else { return false }
        if fit.content <= fit.height + 1 { return true }
        return !enabled && fit.gap > 1 && fit.content - fit.height - fit.gap < ChatFit.far
    }

    mutating func move(from old: ChatFit, to new: ChatFit, reading: Bool, calm: Bool) -> ChatMove? {
        if new.gap <= 1 { enabled = true }
        if reading {
            enabled = new.gap <= 1
            return nil
        }
        guard enabled else { return nil }
        if old.gap > 1 && new.gap > 1 && (old.content != new.content || old.height != new.height) { return .jump }
        return ChatFit.move(from: old, to: new, calm: calm)
    }
}

enum ChatMove {
    case jump, glide
    var animation: Animation? { self == .glide ? ChatJump.glide : nil }
}

/// A request to show the thread's end: `n` counts them, `animation` is how to get there (nil: at once).
struct ChatJump: Equatable {
    var n = 0
    var animation: Animation?
    /// A row to go to, instead of the end.
    var to: String?
    static let glide = Animation.spring(response: 0.36, dampingFraction: 0.86)
    mutating func go(_ animation: Animation? = nil) { self = ChatJump(n: n &+ 1, animation: animation) }
    /// `glide`: false for a row far away, which is gone to at once.
    mutating func go(to row: String, glide: Bool = true) { self = ChatJump(n: n &+ 1, animation: glide ? Self.glide : nil, to: row) }

    /// Rows not made yet have guessed heights, so the first try can end beside the row. It is gone to
    /// again from there, where the heights are known, unless the reader is scrolling by now.
    @MainActor func land(reading: () -> Bool, toRow: (String) -> Void) async {
        guard let to else { return }
        for ms in animation == nil ? [50, 150, 300] : [450, 150] {
            try? await Task.sleep(nanoseconds: UInt64(ms) * 1_000_000)
            guard !Task.isCancelled, !reading() else { return }
            toRow(to)
        }
    }
}

@available(iOS 18.0, macOS 15.0, *)
struct ChatFollowScroll: ViewModifier {
    @Binding var atBottom: Bool
    @Binding var nearTop: Bool
    var jump: ChatJump
    var calm: () -> Bool
    var toEnd: () -> Void
    var toRow: (String) -> Void
    /// How far its end is from sight, as last told.
    @State private var gap = ChatGap()

    func body(content: Content) -> some View {
        content
            .defaultScrollAnchor(.bottom, for: .initialOffset)
            .defaultScrollAnchor(.bottom, for: .alignment)
            .onScrollPhaseChange { _, phase in
                gap.reading = phase == .interacting || phase == .decelerating || (Fit.pointer && phase == .tracking)
                if gap.reading { gap.settling?.cancel() }
                if gap.reading && gap.now > 1 { gap.follow.enabled = false }
            }
            // Read after the layout, from where the thread was before it changed.
            .onScrollGeometryChange(for: ChatFit.self) { g in
                ChatFit(height: g.containerSize.height, content: g.contentSize.height, gap: ChatFit.gap(g))
            } action: { old, new in
                gap.now = new.gap
                gap.rests = new.rests
                let move = gap.follow.move(from: old, to: new, reading: gap.reading, calm: calm())
                let near = new.gap <= ChatFit.near
                let top = gap.follow.wantsOlder(new)
                if near != atBottom { atBottom = near }
                if top != nearTop { nearTop = top }
                guard let move else { return }
                DispatchQueue.main.async {
                    guard gap.follow.enabled && !gap.reading else { return }
                    end(move.animation)
                    settle()
                }
            }
            .onChange(of: jump) { _, j in
                gap.settling?.cancel()
                guard let row = j.to else { end(j.animation, told: true); return }
                gap.follow.enabled = false
                withAnimation(j.animation) { toRow(row) }
                gap.settling = Task { [gap] in await j.land(reading: { gap.reading }, toRow: toRow) }
            }
    }

    /// Several messages at once, each on its way while the one before still glides, can leave the thread a
    /// little short of its end, with nothing more to say so. Looked at once more when it is quiet.
    private func settle() {
        gap.settling?.cancel()
        gap.settling = Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(500))
            guard !Task.isCancelled, gap.follow.enabled, !gap.reading, gap.now > 1 else { return }
            end(nil)
        }
    }

    /// `told`: the carbon asked for it (the arrow, a send), rather than the thread following its own end.
    private func end(_ animation: Animation?, told: Bool = false) {
        if told { gap.follow.enabled = true }
        // Asked for the end of a short thread, the system now and then moves all of it out of sight.
        if gap.rests { return }
        if let animation, gap.now <= ChatFit.glide {
            withAnimation(animation) { toEnd() }
        } else {
            toEnd()
        }
    }
}

/// Kept without the view being drawn again each time it changes.
final class ChatGap {
    var now: CGFloat = 0
    var rests = false
    var reading = false
    var follow = ChatFollowing()
    var settling: Task<Void, Never>?
}
