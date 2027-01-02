import SwiftUI

/// The pages about accounts and organizations over the window (Begin.swift). Nothing of it is there while none is open.
struct BeginLayer: View {
    private var begin = Begin.shared

    var body: some View {
        // (Somebody who hasn't chosen yet has these pages in place of the chats, not over them.)
        if !begin.path.isEmpty, !begin.first {
            BeginView().transition(.opacity.animation(.easeOut(duration: 0.14)))
                .accessibilityAddTraits(.isModal)
        }
    }
}

enum BeginRoom {
    static let top: CGFloat = Bar.height
    /// Clear of the window's own buttons.
    static let left: CGFloat = 76
    static var handle: some View { WindowDrag() }
}
