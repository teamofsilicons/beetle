import AVFoundation
import Observation
import UIKit

/// Where this device plays the call. CallKit owns the audio session, so the speaker is an output
/// override, and iOS drops an override whenever the session is reconfigured (CallKit activating it,
/// LiveKit starting its voice-processing engine): the person's choice is kept here and put back
/// right after those moments. At any other time a route change is someone choosing (the speaker
/// button on the system call screen, Control Center), and the choice follows it.
@MainActor
@Observable
final class CallAudioRoute {
    static let shared = CallAudioRoute()

    enum Output: Equatable {
        case receiver, speaker, headphones, bluetooth, car, other
    }

    /// The iPhone itself, or a headset or car kit, each of which brings its own microphone.
    struct Choice: Identifiable, Equatable {
        let id: String
        let name: String
        let isCurrent: Bool
    }

    /// Only iPhone has an earpiece.
    let hasReceiver = UIDevice.current.userInterfaceIdiom == .phone
    private(set) var output: Output = .receiver
    private(set) var outputName = ""
    private(set) var choices: [Choice] = []
    /// What the person chose for this call.
    private var speakerOn = false
    /// Until then, a route change that undoes `speakerOn` is the session being reconfigured.
    private var reassertUntil = Date.distantPast
    /// The call's audio session runs.
    private var active = false
    /// A camera showed on this call: true until the loudspeaker was put on for it, then false. Nil: none did.
    private var speakerForVideo: Bool?
    private static let reconfiguring: TimeInterval = 3
    @ObservationIgnored private var observer: NSObjectProtocol?

    private init() {
        observer = NotificationCenter.default.addObserver(
            forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main
        ) { notification in
            let raw = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
            let reason = raw.flatMap(AVAudioSession.RouteChangeReason.init(rawValue:))
            MainActor.assumeIsolated { CallAudioRoute.shared.routeChanged(reason) }
        }
        refresh()
    }

    var isSpeaker: Bool { output == .speaker }

    /// The Phosphor icon for where the call plays.
    var icon: String {
        switch output {
        case .receiver, .speaker, .other: Ph.speakerHigh
        case .headphones: Ph.headphones
        case .bluetooth: Ph.bluetoothConnected
        case .car: Ph.car
        }
    }

    /// A word for it under the button.
    var label: String {
        switch output {
        case .receiver, .speaker: "Speaker"
        case .headphones: "Headphones"
        case .bluetooth, .car, .other: outputName.isBlank ? "Audio" : outputName
        }
    }

    var accessibilityValue: String {
        switch output {
        case .receiver: "Off"
        case .speaker: "On"
        default: outputName
        }
    }

    func toggleSpeaker() {
        setSpeaker(!isSpeaker)
    }

    func setSpeaker(_ on: Bool) {
        guard hasReceiver else { return }
        speakerOn = on
        apply()
    }

    /// Moves the call to a headset, a car kit or the iPhone (its earpiece).
    func select(_ choice: Choice) {
        let session = AVAudioSession.sharedInstance()
        guard let port = session.availableInputs?.first(where: { $0.uid == choice.id }) else { return }
        do {
            try session.setPreferredInput(port)
        } catch {
            callLog("preferred input failed: \(error)")
        }
        setSpeaker(false)
    }

    /// A new call starts on the earpiece, or on a headset that is connected.
    func callStarting() {
        speakerOn = false
        speakerForVideo = nil
        try? AVAudioSession.sharedInstance().setPreferredInput(nil)
    }

    func sessionActivated() {
        active = true
        reassertUntil = Date().addingTimeInterval(Self.reconfiguring)
        apply()
        if speakerForVideo == true { speakForVideo() }
    }

    /// A camera shows on this call: a phone held away from the ear plays through its loudspeaker. Once a call,
    /// and only from the earpiece; after that, and with a headset or a car, it is the carbon's own choice.
    func videoStarted() {
        guard hasReceiver, speakerForVideo == nil else { return }
        speakerForVideo = true
        if active { speakForVideo() }
    }

    private func speakForVideo() {
        speakerForVideo = false
        refresh()
        if output == .receiver { setSpeaker(true) }
    }

    /// The microphone started or changed, so LiveKit is reconfiguring the session.
    func sessionReconfigured() {
        reassertUntil = Date().addingTimeInterval(Self.reconfiguring)
        if hasReceiver, speakerOn != isSpeaker { apply() }
    }

    func sessionDeactivated() {
        active = false
        speakerForVideo = nil
        speakerOn = false
        refresh()
    }

    private func apply() {
        if hasReceiver {
            do {
                try AVAudioSession.sharedInstance().overrideOutputAudioPort(speakerOn ? .speaker : .none)
            } catch {
                callLog("speaker override failed: \(error)")
            }
        }
        refresh()
    }

    private func routeChanged(_ reason: AVAudioSession.RouteChangeReason?) {
        refresh()
        guard hasReceiver else { return }
        switch reason {
        case .newDeviceAvailable:
            // A headset was connected: it takes the call, as in the Phone app.
            speakerOn = false
            if isSpeaker { apply() }
        case .override:
            // This app's override, or the speaker button on the system call screen.
            speakerOn = isSpeaker
        case .oldDeviceUnavailable:
            break
        default:
            if Date() < reassertUntil {
                // CallKit or LiveKit reconfigured the session, which drops the override: put it back.
                if speakerOn != isSpeaker, AVAudioSession.sharedInstance().category == .playAndRecord {
                    apply()
                }
            } else {
                // Someone moved the call (the system call screen, Control Center): follow them.
                speakerOn = isSpeaker
            }
        }
    }

    private func refresh() {
        let session = AVAudioSession.sharedInstance()
        let port = session.currentRoute.outputs.first
        output = port.map { Self.output(for: $0.portType) } ?? (hasReceiver ? .receiver : .speaker)
        outputName = port?.portName ?? ""
        let currentInput = session.currentRoute.inputs.first?.uid
        let inputs = session.availableInputs ?? []
        choices = inputs.map { input in
            let name = input.portType == .builtInMic ? UIDevice.current.model : input.portName
            return Choice(id: input.uid, name: name, isCurrent: input.uid == currentInput)
        }
    }

    private static func output(for port: AVAudioSession.Port) -> Output {
        switch port {
        case .builtInReceiver: .receiver
        case .builtInSpeaker: .speaker
        case .headphones, .usbAudio: .headphones
        case .bluetoothHFP, .bluetoothA2DP, .bluetoothLE: .bluetooth
        case .carAudio: .car
        default: .other
        }
    }
}
