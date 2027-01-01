import AVFoundation

/// A Mac has no audio session to keep: what plays, plays beside everything else.
@MainActor
enum AudioRoom {
    static func cue(start: Bool) {
        guard !Beetle.calls.busy, Beetle.prefs.sounds else { return }
        CallTones.shared.play(start ? .connected : .ended)
    }

    static func play() throws {}
    static func record() throws {}
    static func rest() {}
    static func mayRecord() async -> Bool { await AVCaptureDevice.requestAccess(for: .audio) }
    static let here = true

    // ---------- a call that rings ----------

    static let loud: (ringback: Float, ringtone: Float, tick: Float) = (0.6, 0.8, 0.5)
    static func buzzing() -> Task<Void, Never>? { nil }
    static func ring() -> Bool { Beetle.prefs.sounds }
    static func rang() {}
}
