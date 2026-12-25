import AVFoundation

/// The sounds of a call: the caller's ringback, the ringtone, and the short ticks as it connects and ends.
@MainActor
final class CallTones {
    static let shared = CallTones()

    enum Tick: String { case connected, ended }

    private var ringback: AVAudioPlayer?
    private var ringtone: AVAudioPlayer?
    private var tick: AVAudioPlayer?

    /// "Tring tring, pause" until the call is answered or goes to voicemail.
    func startRingback() {
        guard ringback?.isPlaying != true else { return }
        ringback = loop("ringback", 0.6)
    }

    func stopRingback() { ringback?.stop(); ringback = nil }

    /// Rings for a call coming in; never over one that is on.
    func startRingtone() {
        guard ringtone == nil, Beetle.prefs.sounds else { return }
        ringtone = loop("ringtone", 0.8)
    }

    func stopRingtone() { ringtone?.stop(); ringtone = nil }

    func play(_ what: Tick) {
        guard let url = Bundle.main.url(forResource: what.rawValue, withExtension: "wav"), let p = try? AVAudioPlayer(contentsOf: url) else { return }
        p.volume = 0.5
        p.play()
        tick = p
    }

    func stopAll() { stopRingback(); stopRingtone() }

    private func loop(_ name: String, _ volume: Float) -> AVAudioPlayer? {
        guard let url = Bundle.main.url(forResource: name, withExtension: "wav"), let p = try? AVAudioPlayer(contentsOf: url) else { return nil }
        p.numberOfLoops = -1
        p.volume = volume
        p.play()
        return p
    }
}
