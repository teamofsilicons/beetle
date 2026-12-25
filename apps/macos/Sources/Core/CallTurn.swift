import Foundation

/// Joining a call's room takes its time: the room before it is let go of, and Ring is asked for a way in.
/// Meanwhile the person may hang up, answer another call, or mute. What still counts then is decided here,
/// without a room, so that a microphone never goes into a call that was given up.
@MainActor
final class CallTurn {
    /// As the person has it now, not as it was when the join began.
    var muted = false
    private var turn = 0

    /// The first line of every way out of a room: a join that still waits is over with it.
    func out() { turn += 1 }

    /// Lets go of the room before (`leave`, which comes through `out` before it first waits), and throws when
    /// they hung up meanwhile or another call began.
    func join(muted: Bool, leaving leave: @MainActor () async -> Void) async throws {
        self.muted = muted
        let mine = turn + 1
        await leave()
        guard turn == mine else { throw CancellationError() }
    }

    /// What Ring answers counts only while the call it was asked for is still on.
    static func asked<T>(while on: @MainActor () -> Bool, _ ask: @MainActor () async throws -> T) async throws -> T {
        let got = try await ask()
        guard on() else { throw CancellationError() }
        return got
    }
}
