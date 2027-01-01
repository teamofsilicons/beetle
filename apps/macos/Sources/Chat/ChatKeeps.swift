import SwiftUI

/// On the thread's scroll view: says whether the newest is in sight, keeps it in sight while it is,
/// and goes to the end, or to a row, when asked.
struct ChatFollow: ViewModifier {
    @Binding var atBottom: Bool
    @Binding var nearTop: Bool
    var jump: ChatJump
    /// How tall the thread's room is.
    var room: CGFloat
    var calm: () -> Bool
    /// To the thread's last row, at once.
    var toEnd: () -> Void
    /// To one of its rows.
    var toRow: (String) -> Void

    func body(content: Content) -> some View {
        if #available(macOS 15.0, *) {
            content.modifier(ChatFollowScroll(atBottom: $atBottom, nearTop: $nearTop, jump: jump, calm: calm, toEnd: toEnd, toRow: toRow))
        } else {
            // Before macOS 15 a scroll view keeps to its own end, and only goes where it is told.
            content.defaultScrollAnchor(.bottom)
                .onAppear { nearTop = true }
                .onChange(of: jump) { _, j in withAnimation(j.animation) { if let row = j.to { toRow(row) } else { toEnd() } } }
        }
    }
}
