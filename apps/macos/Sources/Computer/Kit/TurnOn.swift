import Foundation

/// Something the person allowed, and macOS does not let Beetle do yet: the person turns Beetle on in System Settings,
/// and what waits for it goes on by itself.
enum TurnOn {
    enum End: Equatable { case on, off, gone }

    /// Asks macOS once, then looks each second for three minutes.
    /// - `still`: what waits for it was not taken back meanwhile.
    /// - `on`: whether macOS lets Beetle now; nil while macOS has not said.
    @MainActor
    static func wait(looks: Int = 180, every: Duration = .seconds(1), still: () -> Bool, on: () -> Bool?, ask: () -> Void) async -> End {
        if on() == true { return .on }
        ask()
        for _ in 0..<looks {
            try? await Task.sleep(for: every)
            guard still() else { return .gone }
            if on() == true { return .on }
        }
        return .off
    }
}
