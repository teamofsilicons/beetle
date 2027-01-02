import AppKit

/// Whether somebody is at this Mac, as macOS tells it: the last key or pointer moved by hand, the lock, the screen,
/// who is switched to. Nothing of what is typed or where the pointer is, and no prompt.
@MainActor
final class AtDesk {
    private var locked = false, asleep = false
    private var watch: Timer?

    func start() {
        guard watch == nil else { return }
        read()
        let t = Timer(timeInterval: 1, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.read(); Beetle.here.look() } }
        t.tolerance = 0.3
        RunLoop.main.add(t, forMode: .common)
        watch = t
        func on(_ c: NotificationCenter, _ names: [Notification.Name], _ go: @escaping @MainActor (AtDesk) -> Void) {
            for n in names { c.addObserver(forName: n, object: nil, queue: .main) { [weak self] _ in MainActor.assumeIsolated { if let self { go(self) } } } }
        }
        let apps = NSWorkspace.shared.notificationCenter, system = DistributedNotificationCenter.default()
        // The Mac says these a moment before what is read below agrees.
        on(system, [.init("com.apple.screenIsLocked")]) { $0.locked = true; Beetle.here.look() }
        on(system, [.init("com.apple.screenIsUnlocked")]) { $0.locked = false; Beetle.here.look() }
        on(apps, [NSWorkspace.sessionDidResignActiveNotification, NSWorkspace.screensDidSleepNotification]) { $0.locked = true; Beetle.here.look() }
        on(apps, [NSWorkspace.sessionDidBecomeActiveNotification, NSWorkspace.screensDidWakeNotification]) { $0.read(); Beetle.here.look() }
        on(apps, [NSWorkspace.willSleepNotification]) { $0.asleep = true; Beetle.here.leave() }
        on(apps, [NSWorkspace.didWakeNotification]) { $0.asleep = false; $0.read(); Beetle.here.came() }
    }

    private func read() {
        let s = CGSessionCopyCurrentDictionary() as? [String: Any]
        locked = s == nil || s?["CGSSessionScreenIsLocked"] as? Bool == true || s?[kCGSessionOnConsoleKey as String] as? Bool == false || CGDisplayIsAsleep(CGMainDisplayID()) != 0
    }

    func now() -> Here.Desk { Here.Desk(idle: Self.idle, open: !locked && !asleep, front: Beetle.foreground, rings: Beetle.calls.ringsHere) }

    /// Seconds since the last input from a keyboard, mouse or trackpad. What a silicon clicks for its person is not in it (Apps.press).
    static var idle: TimeInterval {
        #if DEBUG
        // `-beetle_idle <seconds>`: as if nobody had touched this Mac for that long.
        if UserDefaults.standard.object(forKey: "beetle_idle") != nil { return UserDefaults.standard.double(forKey: "beetle_idle") }
        #endif
        let s = CGEventSource.secondsSinceLastEventType(.hidSystemState, eventType: CGEventType(rawValue: ~0)!)
        return s.isFinite && s >= 0 ? s : 86400
    }
}
