import Foundation
import CoreLocation

/// Where the phone is: iOS's answer to "where are you?", and the places it watches for the carbon
/// (it wakes Beetle as the phone arrives at one or leaves it, with Beetle closed too).
@MainActor
final class PhonePlaces: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private var waiting: [CheckedContinuation<CLLocation?, Never>] = []
    private var moving = false
    private var asking = 0
    private static let prefix = "beetle:"
    /// What iOS watches is the whole app's: another account's than the first has its own in front of the name.
    private let scope: String

    /// The phone arrived at a place (true) or left it.
    var onPlace: (String, Bool) -> Void = { _, _ in }
    /// The phone came near a place a rule on a kind of place waits for (true), or left it: the region's id.
    var onNear: (String, Bool) -> Void = { _, _ in }
    /// What iOS allows changed.
    var onChange: () -> Void = {}
    /// The phone moved a good way: a moment to look at what else changed.
    var onMoved: () -> Void = {}

    init(of who: Owner?) {
        scope = who.map { Prefs.plain($0) ? "" : "@\($0.accountId)|" } ?? ""
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
    }

    /// As the app starts: places watched for an account that isn't signed in here any more are let go.
    static func tidy() {
        let m = CLLocationManager(), here = Set(SessionStore.shared.all.map { "@\($0.accountId)|" })
        for r in m.monitoredRegions where r.identifier.hasPrefix("@") && !here.contains(where: r.identifier.hasPrefix) { m.stopMonitoring(for: r) }
    }

    // ---------- what iOS allows ----------

    var status: CLAuthorizationStatus { manager.authorizationStatus }

    /// Off, while the app is open, or always (places need always).
    var level: String {
        switch status {
        case .authorizedAlways: return "always"
        case .authorizedWhenInUse: return "foreground"
        default: return "off"
        }
    }

    /// iOS asks only once: after a no, only Settings can change it.
    var asked: Bool { status != .notDetermined }
    var precise: Bool { level != "off" && manager.accuracyAuthorization == .fullAccuracy }

    /// The phone's own Location Services switch (asked off the main thread, as iOS wants).
    nonisolated func servicesOn() async -> Bool {
        await Task.detached { CLLocationManager.locationServicesEnabled() }.value
    }

    func askWhileOpen() { manager.requestWhenInUseAuthorization() }
    func askAlways() { manager.requestAlwaysAuthorization() }

    // ---------- where the phone is ----------

    /// Where the phone is now: a fresh fix within about twelve seconds, else the last one iOS has.
    func locate() async -> CLLocation? {
        guard level != "off" else { return nil }
        // Fresh enough already (the phone just told of a place, say).
        if let last = manager.location, Date().timeIntervalSince(last.timestamp) < 20, last.horizontalAccuracy >= 0, last.horizontalAccuracy < 200 { return last }
        let fresh: CLLocation? = await withCheckedContinuation { c in
            waiting.append(c)
            guard waiting.count == 1 else { return }
            asking += 1
            let mine = asking
            manager.requestLocation()
            Task {
                try? await Task.sleep(nanoseconds: 12_000_000_000)
                // Still the same question: iOS had no answer in time.
                if self.asking == mine { self.answer(nil) }
            }
        }
        return fresh ?? manager.location
    }

    /// Where iOS last knew the phone to be.
    var last: CLLocation? { manager.location }

    private func answer(_ l: CLLocation?) {
        asking += 1
        let all = waiting
        waiting = []
        all.forEach { $0.resume(returning: l) }
    }

    /// The places the phone is inside of, by where iOS last knew it to be.
    func inside(_ places: [Place], at here: CLLocation? = nil) -> [String] {
        guard let l = here ?? manager.location else { return [] }
        return places.filter { l.distance(from: CLLocation(latitude: $0.lat, longitude: $0.lng)) <= $0.radius }.map(\.name)
    }

    // ---------- places ----------

    /// Sets iOS to watch `places`, and the places found for rules on a kind of place (`near`, the
    /// nearest first). It watches twenty for an app at most: the ones rules wait on first, then the
    /// nearest. No trigger for where the phone already is: rules fire on arriving or leaving, not
    /// on a re-sync.
    func fence(_ places: [Place], rules: [Rule], near: [NearFence] = [], room most: Int = Near.regions) {
        let mine = manager.monitoredRegions.filter { $0.identifier.hasPrefix(scope + Self.prefix) || $0.identifier.hasPrefix(scope + Near.prefix) }
        guard level == "always", CLLocationManager.isMonitoringAvailable(for: CLCircularRegion.self), !(places.isEmpty && near.isEmpty) else {
            mine.forEach(manager.stopMonitoring(for:))
            return
        }
        let ruled = Set(rules.filter { !$0.paused }.flatMap { Conditions.leaves($0.when) }.filter { $0.kind == "place" }.compactMap(\.place))
        let here = manager.location
        func far(_ p: Place) -> Double { here?.distance(from: CLLocation(latitude: p.lat, longitude: p.lng)) ?? 0 }
        let sorted = places.sorted { far($0) < far($1) }
        let first = sorted.filter { ruled.contains($0.name) }, rest = sorted.filter { !ruled.contains($0.name) }
        let room = Near.share(ruled: first.count, near: near.count, others: rest.count, most: most)
        let reach = min(5_000, manager.maximumRegionMonitoringDistance)
        var want: [String: CLCircularRegion] = [:]
        for p in first.prefix(room.ruled) + rest.prefix(room.others) {
            let radius = min(max(p.radius, 100), reach)
            let r = CLCircularRegion(center: CLLocationCoordinate2D(latitude: p.lat, longitude: p.lng), radius: radius, identifier: scope + Self.prefix + p.name)
            r.notifyOnEntry = true
            r.notifyOnExit = true
            want[r.identifier] = r
        }
        for f in near.prefix(room.near) {
            // iOS is not surer than about a hundred metres about a region's edge.
            let r = CLCircularRegion(center: f.place.spot.coordinate, radius: min(max(f.radius, 100), reach), identifier: scope + f.id)
            r.notifyOnEntry = true
            r.notifyOnExit = true
            want[r.identifier] = r
        }
        for old in mine {
            // The same place where it was is left alone, so iOS does not forget whether the phone is inside.
            if let new = want[old.identifier], let o = old as? CLCircularRegion, abs(o.center.latitude - new.center.latitude) < 1e-6,
               abs(o.center.longitude - new.center.longitude) < 1e-6, abs(o.radius - new.radius) < 1 {
                want[old.identifier] = nil
            } else {
                manager.stopMonitoring(for: old)
            }
        }
        want.values.forEach(manager.startMonitoring(for:))
    }

    /// While a rule waits on Bluetooth, Wi-Fi or a kind of place: iOS wakes Beetle when the phone has
    /// moved a good way (a few hundred metres), which is when those tend to change, and when the
    /// places around are others. Costs next to no battery.
    func moves(_ on: Bool) {
        let want = on && level == "always" && CLLocationManager.significantLocationChangeMonitoringAvailable()
        guard want != moving else { return }
        moving = want
        if want { manager.startMonitoringSignificantLocationChanges() } else { manager.stopMonitoringSignificantLocationChanges() }
    }

    // ---------- what iOS says ----------

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        Task { @MainActor in self.onChange() }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        let last = locations.last
        Task { @MainActor in
            if !self.waiting.isEmpty { self.answer(last) } else if self.moving { self.onMoved() }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        Task { @MainActor in self.answer(nil) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didEnterRegion region: CLRegion) {
        let id = region.identifier
        Task { @MainActor in self.told(id, entered: true) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didExitRegion region: CLRegion) {
        let id = region.identifier
        Task { @MainActor in self.told(id, entered: false) }
    }

    private func told(_ name: String, entered: Bool) {
        // (Another account's place is another's to tell.)
        guard name.hasPrefix(scope) else { return }
        let id = String(name.dropFirst(scope.count))
        if id.hasPrefix(Near.prefix) { onNear(id, entered); return }
        guard id.hasPrefix(Self.prefix) else { return }
        onPlace(String(id.dropFirst(Self.prefix.count)), entered)
    }
}
