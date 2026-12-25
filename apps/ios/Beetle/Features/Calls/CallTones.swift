import AVFoundation
import AudioToolbox
import Foundation

/// The sounds of a call: the caller's ringback, the ringtone for a call shown on Beetle's own
/// screen, and the short ticks as a call connects and ends. (A call the system rings for uses
/// CallKit's ringtone.)
@MainActor
final class CallTones {
    static let shared = CallTones()

    enum Tick: String { case connected, ended }

    private var ringback: AVAudioPlayer?
    private var ringtone: AVAudioPlayer?
    private var tick: AVAudioPlayer?
    private var vibration: Task<Void, Never>?

    /// "Tring tring, pause" until the call is answered or goes to voicemail. It plays inside the
    /// audio session CallKit activated, so it is heard at the ear like the call itself.
    func startRingback() {
        guard ringback?.isPlaying != true else { return }
        ringback?.letGo()
        ringback = loop("ringback")
        ringback?.volume = 0.7
        ringback?.play()
    }

    func stopRingback() {
        ringback?.letGo()
        ringback = nil
    }

    /// Rings for a call on Beetle's own incoming screen: as a ringer does, it keeps to the
    /// ring/silent switch, and never rings over a call that is on.
    func startRingtone(overCall: Bool) {
        guard ringtone == nil, vibration == nil else { return }
        vibration = Task {
            while !Task.isCancelled {
                AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
                try? await Task.sleep(for: .seconds(3))
            }
        }
        guard !overCall else { return }
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.soloAmbient)
        try? session.setActive(true)
        ringtone = loop("ringtone")
        ringtone?.play()
    }

    func stopRingtone() {
        let wasPlaying = ringtone != nil
        ringtone?.letGo()
        ringtone = nil
        vibration?.cancel()
        vibration = nil
        if wasPlaying, AVAudioSession.sharedInstance().category == .soloAmbient {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
    }

    func play(_ tick: Tick) {
        guard let url = Bundle.main.url(forResource: tick.rawValue, withExtension: "wav"),
              let player = try? AVAudioPlayer(contentsOf: url) else { return }
        player.volume = 0.6
        player.play()
        self.tick?.letGo()
        self.tick = player
    }

    func stopAll() {
        stopRingback()
        stopRingtone()
    }

    private func loop(_ name: String) -> AVAudioPlayer? {
        guard let url = Bundle.main.url(forResource: name, withExtension: "wav"),
              let player = try? AVAudioPlayer(contentsOf: url) else { return nil }
        player.numberOfLoops = -1
        player.prepareToPlay()
        return player
    }
}

extension AVAudioPlayer {
    /// Stops it for good. It stays for a moment longer: iOS tells a player that it finished a little
    /// after it did, without holding on to it, and one already gone by then brings the app down (two
    /// tones close together, as in a call that is over at once).
    @MainActor func letGo() {
        stop()
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(2))
            withExtendedLifetime(self) {}
        }
    }
}
