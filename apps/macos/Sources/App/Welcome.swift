import SwiftUI

/// The very first time Beetle opens on this Mac: the beetle brings the sun, a few silicons look up, and it ends at signing
/// in. Once, and never again, also when it is left in the middle. A click, a key or Skip goes straight on. Who wants
/// nothing to move gets one still picture of it and a button.
@MainActor
enum Welcome {
    static let due: Bool = {
        #if DEBUG
        // `-beetle_welcome 1` shows it again.
        if UserDefaults.standard.bool(forKey: "beetle_welcome"), !Beetle.repo.signedIn { return true }
        #endif
        return Place.firstTime(kept: Beetle.prefs.d.names, signedIn: Beetle.repo.signedIn)
    }()
    static func seen() { Beetle.prefs.d.set(true, forKey: "welcomed") }
}

struct WelcomeScreen: View {
    var done: () -> Void
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var began = Date()
    @FocusState private var focus: Bool
    private let beetle = PrintedBeetle.mark

    var body: some View {
        ZStack {
            PressView(rows: 126, moves: !still) { f, at in Scenes.Hello.paint(f, still ? Scenes.Hello.still : at.timeIntervalSince(began), beetle, moving: !still) }
            GeometryReader { room in
                words.frame(maxWidth: .infinity).position(x: room.size.width / 2, y: room.size.height * 0.77)
            }
        }
        .contentShape(Rectangle())
        .onTapGesture { if !still { done() } }
        .overlay(alignment: .top) { WindowDrag().frame(height: Bar.height) }
        .overlay(alignment: .bottomTrailing) {
            if !still { Btn("Skip", look: .secondary) { done() }.keyboardShortcut(.cancelAction).padding(20) }
        }
        .focusable().focusEffectDisabled().focused($focus)
        .onKeyPress(phases: .down) { _ in if !still { done() }; return still ? .ignored : .handled }
        .task {
            Welcome.seen()
            began = Date()
            focus = true
            guard !still else { return }
            try? await Task.sleep(nanoseconds: UInt64((Scenes.Hello.clear + 0.1) * 1e9))
            if !Task.isCancelled { done() }
        }
    }

    @ViewBuilder private var words: some View {
        if still {
            VStack(spacing: 14) {
                line("This is Beetle. " + (Scenes.Hello.words.last?.text ?? ""))
                Btn("Start", look: .primary, big: true) { done() }.keyboardShortcut(.defaultAction)
            }
        } else {
            TimelineView(.periodic(from: began, by: 0.1)) { time in
                let t = time.date.timeIntervalSince(began), now = Scenes.Hello.words.first { $0.from <= t && t < $0.to }?.text
                ZStack { if let now { line(now).id(now).transition(.opacity.combined(with: .offset(y: 8))) } }
                    .animation(.easeOut(duration: 0.3), value: now)
            }
        }
    }

    /// On a plate of night: it is not seen in the night, and read in the morning.
    private func line(_ s: String) -> some View {
        Text(s).type(Txt.display.color(.white)).multilineTextAlignment(.center)
            .padding(.horizontal, 20).padding(.vertical, 10).background(Color(0x0D1338, 0x0D1338), in: Shapes.container)
            .padding(.horizontal, 40)
    }
}
