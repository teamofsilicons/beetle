import AudioToolbox
import AVFoundation

/// The phone's one audio session, as the chat needs it.
@MainActor
enum AudioRoom {
    static func cue(start: Bool) {
        AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
        guard !Beetle.calls.busy else { return }
        CallTones.shared.play(start ? .connected : .ended)
        if !start {
            // Let the cue finish on the current audio route, including with the screen locked.
            Task {
                try? await Task.sleep(for: .milliseconds(250))
                if !Beetle.calls.busy, ChatRecorder.active.isEmpty, ChatPlayer.shared.playing == nil {
                    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
                }
            }
        }
    }

    static func play() throws {
        try AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
        try AVAudioSession.sharedInstance().setActive(true)
    }

    /// It stays active through the screen's lock.
    static func record() throws {
        try AVAudioSession.sharedInstance().setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothHFP])
        try AVAudioSession.sharedInstance().setActive(true)
        try? AVAudioSession.sharedInstance().setAllowHapticsAndSystemSoundsDuringRecording(true)
    }

    /// Nothing sounds any more: what other apps played goes on.
    static func rest() { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }

    static func mayRecord() async -> Bool { await AVAudioApplication.requestRecordPermission() }
    /// iOS lets no app behind another one begin to record.
    static var here: Bool { Beetle.foreground }

    // ---------- a call that rings on Beetle's own screen ----------

    static let loud: (ringback: Float, ringtone: Float, tick: Float) = (0.7, 1, 0.6)

    static func buzzing() -> Task<Void, Never>? {
        Task {
            while !Task.isCancelled {
                AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
                try? await Task.sleep(for: .seconds(3))
            }
        }
    }

    /// As a ringer does, it keeps to the ring/silent switch.
    static func ring() -> Bool {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.soloAmbient)
        try? session.setActive(true)
        return true
    }

    static func rang() {
        if AVAudioSession.sharedInstance().category == .soloAmbient { rest() }
    }
}
