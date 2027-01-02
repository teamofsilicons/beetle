import Foundation
import UIKit
import AVFoundation
import CoreMotion
import Network
import Intents

/// What this phone reports of itself (`signals`, contract section 4): only what iOS tells an app
/// without asking, and what the carbon allowed. What iOS keeps from apps is left out, so a rule on it
/// is refused as it is set, not left waiting: the ambient light, the screen and how long the phone
/// has been idle, and every app that is not on the list below.
@MainActor
final class PhoneSignals {
    static let shared = PhoneSignals()

    // ---------- apps ----------

    /// The apps iOS lets Beetle ask about, one by one, by the address they open with
    /// (LSApplicationQueriesSchemes in project.yml; iOS answers for no other).
    static let apps: [(name: String, scheme: String)] = [
        ("Silicon Ring", "com.teamofsilicons.ring"), ("WhatsApp", "whatsapp"), ("Telegram", "tg"), ("Signal", "sgnl"), ("Messenger", "fb-messenger"),
        ("Instagram", "instagram"), ("Facebook", "fb"), ("X", "twitter"), ("TikTok", "snssdk1233"), ("Snapchat", "snapchat"), ("Discord", "discord"),
        ("Slack", "slack"), ("Microsoft Teams", "msteams"), ("Zoom", "zoomus"), ("Gmail", "googlegmail"), ("Outlook", "ms-outlook"), ("Google Maps", "comgooglemaps"),
        ("Waze", "waze"), ("Uber", "uber"), ("Spotify", "spotify"), ("YouTube", "youtube"), ("Netflix", "nflx"), ("Chrome", "googlechrome"), ("Firefox", "firefox"),
        ("Notion", "notion"),
    ]

    /// The names of those that are here.
    static func found() -> [String] {
        let here = installed()
        return apps.map(\.name).filter { here[$0.lowercased()] == true }
    }

    static func installed() -> [String: Bool] {
        Dictionary(uniqueKeysWithValues: apps.map { a in (a.name.lowercased(), URL(string: a.scheme + "://").map { UIApplication.shared.canOpenURL($0) } ?? false) })
    }

    // ---------- the network ----------

    private let monitor = NWPathMonitor()
    private var path: NWPath?
    /// The kind of network, the battery or its charging changed while Beetle was awake: told to every account's rules.
    var onChange: [() -> Void] = []

    private init() {
        monitor.pathUpdateHandler = { p in Task { @MainActor in
            let was = PhoneSignals.shared.network
            PhoneSignals.shared.path = p
            if PhoneSignals.shared.network != was, was != nil { PhoneSignals.shared.onChange.forEach { $0() } }
        } }
        monitor.start(queue: DispatchQueue(label: "com.teamofsilicons.beetle.signals", qos: .utility))
        UIDevice.current.isBatteryMonitoringEnabled = true
        for n in [UIDevice.batteryLevelDidChangeNotification, UIDevice.batteryStateDidChangeNotification, .NSProcessInfoPowerStateDidChange] {
            NotificationCenter.default.addObserver(forName: n, object: nil, queue: .main) { _ in Task { @MainActor in PhoneSignals.shared.onChange.forEach { $0() } } }
        }
    }

    private var network: String? {
        guard let path else { return nil }
        if path.status != .satisfied { return "none" }
        return path.usesInterfaceType(.wifi) ? "wifi" : path.usesInterfaceType(.cellular) ? "cellular" : path.usesInterfaceType(.wiredEthernet) ? "ethernet" : "other"
    }

    // ---------- the battery ----------

    static var battery: Double? { let v = Double(UIDevice.current.batteryLevel); return v >= 0 ? v : nil }
    static var charging: Bool? {
        let s = UIDevice.current.batteryState
        return s == .unknown ? nil : s == .charging || s == .full
    }

    // ---------- all of it ----------

    /// `wifi`: the network's name, when it may be read. `sensors` and `apps`: some silicon was let in.
    func read(wifi: String?, wifiKnown: Bool, sensors: Bool, apps: Bool) async -> [String: JSON] {
        let d = UIDevice.current
        var out: [String: JSON?] = [
            "tz": .string(TimeZone.current.identifier), "locale": .string(Locale.current.identifier.replacingOccurrences(of: "_", with: "-")),
            "battery": Self.battery.map { .number(($0 * 100).rounded() / 100) }, "charging": Self.charging.map { .bool($0) },
            "low_power": .bool(ProcessInfo.processInfo.isLowPowerModeEnabled),
            "wifi": wifiKnown ? .string(wifi ?? "") : nil, "network": network.map { .string($0) },
            "os": .string("\(d.systemName) \(d.systemVersion)"), "model": .string(d.model),
        ]
        let audio = AVAudioSession.sharedInstance()
        let phones: Set<AVAudioSession.Port> = [.headphones, .bluetoothA2DP, .bluetoothHFP, .bluetoothLE, .usbAudio]
        out["headphones"] = .bool(audio.currentRoute.outputs.contains { phones.contains($0.portType) })
        out["volume"] = .number((Double(audio.outputVolume) * 100).rounded() / 100)
        if INFocusStatusCenter.default.authorizationStatus == .authorized, let on = INFocusStatusCenter.default.focusStatus.isFocused { out["dnd"] = .bool(on) }
        if apps { out["apps"] = .array(Self.found().map { .string($0) }) }
        if sensors { for (k, v) in await sense() { out[k] = v } }
        return out.compactMapValues { $0 }
    }

    // ---------- the sensors ----------

    private let steps = CMPedometer()
    private let motions = CMMotionActivityManager()
    private let altimeter = CMAltimeter()

    static var hasSensors: Bool { CMPedometer.isStepCountingAvailable() || CMAltimeter.isRelativeAltitudeAvailable() || CMMotionActivityManager.isActivityAvailable() }

    /// Steps since midnight, how the phone moves, the air's pressure and the height above the sea.
    func sense() async -> [String: JSON] {
        guard PhoneParts.state("sensors") == "on" else { return [:] }
        async let walked = stepsToday()
        async let moving = motion()
        async let air = pressure()
        async let up = altitude()
        var out: [String: JSON] = [:]
        if let n = await walked { out["steps"] = .number(Double(n)) }
        if let m = await moving { out["motion"] = .string(m) }
        if let p = await air { out["pressure"] = .number((p * 10).rounded() / 10) }
        if let a = await up { out["altitude"] = .number(a.rounded()) }
        if Beetle.foreground, let o = facing() { out["orientation"] = .string(o) }
        return out
    }

    private func facing() -> String? {
        let d = UIDevice.current
        if !d.isGeneratingDeviceOrientationNotifications { d.beginGeneratingDeviceOrientationNotifications() }
        switch d.orientation {
        case .portrait, .portraitUpsideDown: return "portrait"
        case .landscapeLeft, .landscapeRight: return "landscape"
        case .faceUp: return "face_up"
        case .faceDown: return "face_down"
        default: return nil
        }
    }

    /// An answer that may never come: nil after `seconds`.
    private func once<T: Sendable>(_ seconds: Double = 2, _ ask: (@escaping @Sendable (T?) -> Void) -> Void) async -> T? {
        await answered(within: seconds, ask)
    }

    private func stepsToday() async -> Int? {
        guard CMPedometer.isStepCountingAvailable() else { return nil }
        return await once { done in steps.queryPedometerData(from: Calendar.current.startOfDay(for: Date()), to: Date()) { d, _ in done(d?.numberOfSteps.intValue) } }
    }

    private func motion() async -> String? {
        guard CMMotionActivityManager.isActivityAvailable() else { return nil }
        return await once { done in
            motions.queryActivityStarting(from: Date().addingTimeInterval(-900), to: Date(), to: OperationQueue()) { list, _ in
                guard let a = list?.last(where: { $0.confidence != .low }) ?? list?.last else { done(nil); return }
                done(a.automotive ? "driving" : a.cycling ? "cycling" : a.running ? "running" : a.walking ? "walking" : a.stationary ? "still" : nil)
            }
        }
    }

    /// In hectopascals, as weather is told.
    private func pressure() async -> Double? {
        guard CMAltimeter.isRelativeAltitudeAvailable() else { return nil }
        let got: Double? = await once { done in altimeter.startRelativeAltitudeUpdates(to: OperationQueue()) { d, _ in done(d.map { $0.pressure.doubleValue * 10 }) } }
        altimeter.stopRelativeAltitudeUpdates()
        return got
    }

    private func altitude() async -> Double? {
        guard CMAltimeter.isAbsoluteAltitudeAvailable() else { return nil }
        let got: Double? = await once(3) { done in altimeter.startAbsoluteAltitudeUpdates(to: OperationQueue()) { d, _ in done(d?.altitude) } }
        altimeter.stopAbsoluteAltitudeUpdates()
        return got
    }
}

