import Foundation
import AVFoundation
import NetworkExtension

/// What the phone is connected to, as far as iOS tells an app: the audio devices on Bluetooth (a
/// car, headphones) and the Wi-Fi network's name. iOS wakes no app when either changes, so Beetle
/// looks whenever it is awake.
@MainActor
final class PhoneLinks {
    /// The audio route changed while Beetle was awake.
    var onRoute: () -> Void = {}
    private var watching: NSObjectProtocol?

    /// The Bluetooth audio devices connected now, by the names the carbon sees.
    static func bluetoothNow() -> [String] {
        let kinds: Set<AVAudioSession.Port> = [.bluetoothA2DP, .bluetoothHFP, .bluetoothLE, .carAudio]
        let route = AVAudioSession.sharedInstance().currentRoute
        let names = (route.outputs + route.inputs).filter { kinds.contains($0.portType) }.map(\.portName).filter { !$0.isBlank }
        return Array(Set(names)).sorted()
    }

    /// The name of the Wi-Fi network the phone is on, when it is on one and iOS lets Beetle see it
    /// (precise location, and the Wi-Fi entitlement).
    static func wifiNow() async -> String? {
        #if targetEnvironment(simulator)
        return nil
        #else
        return await NEHotspotNetwork.fetchCurrent()?.ssid.nilIfBlank
        #endif
    }

    func watch(bluetooth: Bool) {
        if bluetooth, watching == nil {
            watching = NotificationCenter.default.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] _ in
                Task { @MainActor in self?.onRoute() }
            }
        } else if !bluetooth, let w = watching {
            NotificationCenter.default.removeObserver(w)
            watching = nil
        }
    }
}
