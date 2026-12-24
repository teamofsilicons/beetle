import AppKit
import AudioToolbox
import CoreAudio
import IOKit.ps
import Network

/// What this Mac tells of itself without any prompt: only what the system gives every app.
@MainActor
final class Signals {
    /// Something changed that a rule may wait for.
    var changed: () -> Void = {}
    private let paths = NWPathMonitor()
    private var network: String?
    private var screenOn = true
    private var source: CFRunLoopSource?
    private var watching = false

    func start() {
        guard !watching else { return }
        watching = true
        paths.pathUpdateHandler = { [weak self] p in
            let now = p.status != .satisfied ? "none" : p.usesInterfaceType(.wifi) ? "wifi" : p.usesInterfaceType(.wiredEthernet) ? "ethernet" : p.usesInterfaceType(.cellular) ? "cellular" : "other"
            Task { @MainActor in guard let self, self.network != now else { return }; self.network = now; self.changed() }
        }
        paths.start(queue: .global(qos: .utility))
        let me = Unmanaged.passUnretained(self).toOpaque()
        if let s = IOPSNotificationCreateRunLoopSource({ me in
            guard let me else { return }
            let s = Unmanaged<Signals>.fromOpaque(me).takeUnretainedValue()
            Task { @MainActor in s.changed() }
        }, me)?.takeRetainedValue() { CFRunLoopAddSource(CFRunLoopGetMain(), s, .commonModes); source = s }
        let w = NSWorkspace.shared.notificationCenter
        for (name, on) in [(NSWorkspace.screensDidSleepNotification, false), (NSWorkspace.screensDidWakeNotification, true)] {
            w.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in Task { @MainActor in self?.screenOn = on; self?.changed() } }
        }
        for name in ["AppleInterfaceThemeChangedNotification", "com.apple.screenIsLocked", "com.apple.screenIsUnlocked"] {
            DistributedNotificationCenter.default().addObserver(forName: .init(name), object: nil, queue: .main) { [weak self] _ in Task { @MainActor in self?.changed() } }
        }
        NotificationCenter.default.addObserver(forName: .NSProcessInfoPowerStateDidChange, object: nil, queue: .main) { [weak self] _ in Task { @MainActor in self?.changed() } }
    }

    /// `apps`: only when a silicon was allowed to know them.
    func read(apps: Bool) -> JSON {
        let p = Self.power
        let idle = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: CGEventType(rawValue: ~0)!)
        let out = Self.output
        return JSON.of(["tz": TimeZone.current.identifier, "locale": Locale.current.identifier.replacingOccurrences(of: "_", with: "-"),
                        "battery": p.level, "charging": p.charging, "low_power": ProcessInfo.processInfo.isLowPowerModeEnabled,
                        "network": network, "os": Device.os, "model": Device.model,
                        "dark": NSApp.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua,
                        "screen_on": screenOn, "idle_s": idle.isFinite ? Int(idle) : nil, "headphones": out.headphones, "volume": out.volume,
                        "apps": apps ? JSON.array(Apps.installed().map { .string($0) }) : nil])
    }

    /// nil on a Mac without a battery.
    static var power: (level: Double?, charging: Bool?) {
        guard let blob = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(), let list = IOPSCopyPowerSourcesList(blob)?.takeRetainedValue() as? [CFTypeRef] else { return (nil, nil) }
        for s in list {
            guard let d = IOPSGetPowerSourceDescription(blob, s)?.takeUnretainedValue() as? [String: Any], d[kIOPSTypeKey] as? String == kIOPSInternalBatteryType,
                  let now = d[kIOPSCurrentCapacityKey] as? Double, let most = d[kIOPSMaxCapacityKey] as? Double, most > 0 else { continue }
            return (now / most, d[kIOPSPowerSourceStateKey] as? String == kIOPSACPowerValue)
        }
        return (nil, nil)
    }

    private static var output: (headphones: Bool?, volume: Double?) {
        func read<T>(_ id: AudioObjectID, _ sel: AudioObjectPropertySelector, _ scope: AudioObjectPropertyScope, _ v: T) -> T? {
            var a = AudioObjectPropertyAddress(mSelector: sel, mScope: scope, mElement: kAudioObjectPropertyElementMain)
            guard AudioObjectHasProperty(id, &a) else { return nil }
            var out = v, size = UInt32(MemoryLayout<T>.size)
            return withUnsafeMutablePointer(to: &out) { AudioObjectGetPropertyData(id, &a, 0, nil, &size, $0) } == noErr ? out : nil
        }
        guard let dev = read(AudioObjectID(kAudioObjectSystemObject), kAudioHardwarePropertyDefaultOutputDevice, kAudioObjectPropertyScopeGlobal, AudioDeviceID(0)), dev != 0 else { return (nil, nil) }
        let kind = read(dev, kAudioDevicePropertyTransportType, kAudioObjectPropertyScopeGlobal, UInt32(0))
        let port = read(dev, kAudioDevicePropertyDataSource, kAudioDevicePropertyScopeOutput, UInt32(0))
        let phones = port == 0x6864706E /* 'hdpn' */ || kind == kAudioDeviceTransportTypeBluetooth || kind == kAudioDeviceTransportTypeBluetoothLE
        return (phones, read(dev, kAudioHardwareServiceDeviceProperty_VirtualMainVolume, kAudioDevicePropertyScopeOutput, Float32(0)).map { Double(min(1, max(0, $0))) })
    }
}
