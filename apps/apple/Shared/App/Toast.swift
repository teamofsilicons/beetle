import SwiftUI
import Observation

/// A line that comes up from the bottom for a moment; with a way to ask again when that may help.
@MainActor
@Observable
final class Toast {
    static let shared = Toast()
    private(set) var text: String?
    /// A button beside the words: "Try again" when what failed can simply be done again, "Undo" after a change.
    private(set) var again: (() -> Void)?
    private(set) var label = "Try again"
    @ObservationIgnored private var hide: Task<Void, Never>?

    static func show(_ text: String, label: String = "Try again", again: (() -> Void)? = nil) { shared.show(text, label: label, again: again) }
    static func show(_ text: String, label: String, run: @escaping () -> Void) { shared.show(text, label: label, again: run) }

    func show(_ text: String, label: String = "Try again", again: (() -> Void)? = nil) {
        hide?.cancel()
        self.label = label
        withAnimation(.snappy(duration: 0.25)) { self.text = text; self.again = again }
        hide = Task {
            try? await Task.sleep(nanoseconds: UInt64((min(5.0, 2.0 + Double(text.count) * 0.04) + (again == nil ? 0 : 4)) * 1_000_000_000))
            if !Task.isCancelled { close() }
        }
    }

    /// "Try again" was pressed.
    func retry() {
        let run = again
        hide?.cancel()
        close()
        run?()
    }

    func close() { withAnimation(.easeOut(duration: 0.25)) { text = nil; again = nil } }
}
