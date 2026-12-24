import SwiftUI
import Observation
import UIKit
import CoreLocation

/// The phone tools: what this phone does for the carbon's silicons. It tells Beetle the app is here
/// (and what it may do), shows what silicons send (notices; questions answered with a tap; requests
/// for a photo; alarms and timers to set; widgets for the home screen), answers "where are you?",
/// and keeps the rules silicons set: places entered or left (iOS watches them, with Beetle closed
/// too), times (notifications iOS shows on the minute), and, as far as iOS tells an app, Bluetooth
/// devices and Wi-Fi networks. A rule that fires shows its notification here at once and goes to
/// its silicon as a ting. Which silicon may use which part is the carbon's to say: a silicon asks,
/// and the carbon answers here (the requests).
@MainActor
@Observable
final class Phone {
    private(set) var state = PhoneState()
    /// The system's own steps for the parts of the phone (permissions and the like).
    let setup = PhoneSetup()
    /// What iOS lets Beetle do on this phone, as last read.
    private(set) var can = PhoneCan()
    /// The Wi-Fi network the phone is on, when iOS says.
    private(set) var wifi: String?

    /// What a notification's tap brought up over the app: a question, an alarm, a widget to add.
    var offer: InboxItem?
    /// A photo a silicon asked for, being taken now.
    var camera: InboxItem?
    /// A request answered from its notification, on its way to Beetle.
    private(set) var answering: String?

    @ObservationIgnored let places = PhonePlaces()
    @ObservationIgnored private let links = PhoneLinks()
    @ObservationIgnored private var lastCheckIn = Date.distantPast
    @ObservationIgnored private var lastCan = ""
    @ObservationIgnored private var chain: Task<Void, Never>?
    @ObservationIgnored private var fencesSet = false

    private var api: Api { Beetle.api }
    private var prefs: Prefs { Beetle.prefs }
    private var store: UserDefaults { Config.defaults }

    init() {
        if let j = prefs.phoneState.flatMap(JSON.parse) { state = PhoneState(j) }
        can = NotifyKit.can
        places.onPlace = { [weak self] name, entered in Task { await self?.onPlace(name, entered: entered) } }
        places.onChange = { [weak self] in self?.settingsChanged() }
        places.onMoved = { [weak self] in Task { await self?.look() } }
        links.onRoute = { [weak self] in Task { await self?.look() } }
    }

    /// Beetle can push to this phone: new messages need no look in the background.
    var pushes: Bool { state.push && prefs.pushToken != nil }

    // ---------- telling Beetle the app is here ----------

    /// Tells Beetle about this phone (what it can do, its push tokens) and reads what waits for it.
    /// Not more than once in a while unless `force`, or unless what the phone allows changed (in
    /// Settings, say), which silicons should know at once.
    func checkIn(force: Bool = false) {
        guard Beetle.repo.signedIn else { return }
        Task {
            let can = await readCan()
            let words = canWords(can)
            if !force && words == lastCan && Date().timeIntervalSince(lastCheckIn) < 5 * 60 {
                await look()
                return
            }
            lastCheckIn = Date()
            lastCan = words
            Push.refresh()
            PhoneLook.schedule()
            await run { await self.register() }
        }
    }

    /// What iOS allows now, read again (the carbon may have been to Settings).
    @discardableResult
    func readCan() async -> PhoneCan {
        var c = PhoneCan()
        c.notify = await Beetle.notifier.allowed()
        c.location = places.level
        c.locationAsked = places.asked
        c.precise = places.precise
        c.locationOn = await places.servicesOn()
        c.places = CLLocationManager.isMonitoringAvailable(for: CLCircularRegion.self)
        wifi = c.wifi ? await PhoneLinks.wifiNow() : nil
        if c != can { can = c }
        NotifyKit.can = c
        NotifyKit.alarmsOK = PhoneClock.allowed
        return c
    }

    /// What the phone allows and the network it is on, as words: a change in them is worth telling Beetle at once.
    private func canWords(_ c: PhoneCan) -> String { "\(c.json.text) \(wifi ?? "") \(prefs.pushToken ?? "") \(prefs.voipToken ?? "")" }

    /// One thing at a time: a sync that starts while another runs waits for it.
    private func run(_ work: @escaping @MainActor () async -> Void) async {
        let before = chain
        let t = Task { await before?.value; await work() }
        chain = t
        await t.value
    }

    private func register() async {
        lastCheckIn = Date()
        lastCan = canWords(can)
        do {
            let got = try await api.put("/api/phone/devices/\(prefs.deviceId.enc)", await device())
            adopt(PhoneState(got))
            await inbox()
            await flush()
        } catch {}
        await look()
    }

    private func device() async -> JSON {
        let d = UIDevice.current
        d.isBatteryMonitoringEnabled = true
        let level = Double(d.batteryLevel)
        let charging: Bool? = d.batteryState == .unknown ? nil : (d.batteryState == .charging || d.batteryState == .full)
        #if DEBUG
        let env = "development"
        #else
        let env = "production"
        #endif
        return .of([
            "name": d.name, "model": d.model, "platform": "ios", "os": d.systemVersion, "app": Config.version, "tz": TimeZone.current.identifier,
            "push": prefs.pushToken, "voip": prefs.voipToken, "widgets_push": prefs.string("widget_push_token"), "env": env,
            // Reminders are iOS's own notifications, on the minute. Bluetooth: iOS tells an app only of
            // audio devices, and only while it is awake, so Beetle does not claim it.
            "can": JSON.of(["notify": can.notify, "location": can.location, "exact_alarms": true, "places": can.places, "bluetooth": false, "wifi": can.wifi]),
            "wifi": wifi,
            "battery": level >= 0 ? level : nil,
            "charging": charging,
            "inside": can.location == "off" ? nil : places.inside(state.places),
            // The silicons' widgets on the home screen: Beetle tells each silicon when its goes on.
            "placed": await Bridge.placed(),
        ])
    }

    /// Reads the phone's state and inbox from Beetle and acts on what is new.
    func sync() async {
        guard Beetle.repo.signedIn else { return }
        await run {
            // What the phone allows changed since Beetle last heard (or this is a new start): it hears now.
            let can = await self.readCan()
            if self.canWords(can) != self.lastCan { await self.register(); return }
            do {
                self.adopt(PhoneState(try await self.api.get("/api/phone")))
                await self.inbox()
                await self.flush()
            } catch {}
            await self.look()
        }
    }

    /// A setting of the phone's may have changed (the carbon answered iOS, or came back from Settings).
    func settingsChanged() {
        setup.tick += 1
        checkIn()
        fences()
        Task { await plan() }
    }

    // ---------- who may use what ----------

    /// The carbon lets a silicon of theirs use this phone, or stops it (a Beetle from before access came in parts).
    func allow(_ handle: String, _ on: Bool) async {
        if let got = try? await api.put("/api/phone/silicons/\(handle.enc)", .of(["allowed": on])) { adopt(PhoneState(got)) }
    }

    /// A part of the phone is open to the allow list ("list"), to all ("all"), or off for everyone ("off").
    func setMode(_ cap: String, _ mode: String) async {
        change { o in
            o["caps"] = .array(o["caps"]?.array.map { $0.s("id") == cap ? $0.merging(["mode": .string(mode)]) : $0 } ?? [])
        }
        do { adopt(PhoneState(try await api.put("/api/phone/access/caps/\(cap.enc)", .of(["mode": mode, "device": prefs.deviceId])))) } catch { await sync() }
    }

    /// One silicon and one part: "yes" (allowed), "no" (blocked) or "ask".
    func setAccess(_ handle: String, _ cap: String, _ value: String) async {
        change { o in
            o["silicons"] = .array(o["silicons"]?.array.map { s in
                guard s.s("handle") == handle else { return s }
                return s.merging(["access": s["access"].merging(.object([cap: .string(value)]))])
            } ?? [])
        }
        do { adopt(PhoneState(try await api.put("/api/phone/access/silicons/\(handle.enc)", .of([cap: value, "device": prefs.deviceId])))) } catch { await sync() }
    }

    /// The carbon's answer to what a silicon asked for: "allow", "later" (not now: it may ask again)
    /// or "never" (don't ask again). Gives the parts to set up on this phone now (none unless
    /// allowed), or nil when Beetle didn't take the answer, with `problem` told why.
    func answerRequest(_ id: String, _ answer: String, problem: (String) -> Void = { _ in }) async -> [String]? {
        let asked = state.requests.first { $0.id == id }
        Beetle.notifier.cancel(id)
        do {
            let got = try await api.post("/api/phone/requests/\(id.enc)", .of(["answer": answer, "device": prefs.deviceId]))
            adopt(PhoneState(got))
            return answer == "allow" ? (asked?.caps ?? got["answered"].strings("caps")) : []
        } catch {
            guard let e = error as? ApiError, e.status == 404 else { problem(error.saying); return nil }
            // Answered somewhere else already (the web, another phone): what was allowed there is set up here.
            await sync()
            guard answer == "allow", let asked, let s = state.silicons.first(where: { $0.handle == asked.handle }) else { return [] }
            return asked.caps.filter { s.access[$0] == "yes" }
        }
    }

    /// A link or a notification opened a silicon's request (`allow`: its Allow button was tapped).
    func opened(request id: String, allow: Bool) {
        Beetle.notifier.cancel(id)
        guard allow else { Task { await sync() }; return }
        answering = id
        Task {
            let caps = await answerRequest(id, "allow") { Toast.show($0) }
            answering = nil
            if let caps, !caps.isEmpty { Feel.success(); setup.run(caps) }
        }
    }

    func removeRule(_ id: String) async {
        if let got = try? await api.delete("/api/phone/rules/\(id.enc)") { adopt(PhoneState(got)) }
    }

    func pauseRule(_ id: String, _ paused: Bool) async {
        change { o in o["rules"] = .array(o["rules"]?.array.map { $0.s("id") == id ? $0.merging(["paused": .bool(paused)]) : $0 } ?? []) }
        if let got = try? await api.patch("/api/phone/rules/\(id.enc)", .of(["paused": paused])) { adopt(PhoneState(got)) }
    }

    func removePlace(_ name: String) async {
        if let got = try? await api.delete("/api/phone/places/\(name.enc)") { adopt(PhoneState(got)) }
    }

    /// Saves where the phone is now as the place `name` (home, office…). Says what went wrong, if anything did.
    func placeHere(_ name: String) async -> String? {
        guard let here = await places.locate() else { return "Beetle couldn’t tell where this \(PhoneWords.device) is. Turn location on and try again." }
        do {
            adopt(PhoneState(try await api.put("/api/phone/places/\(name.enc)", .of(["lat": here.coordinate.latitude, "lng": here.coordinate.longitude, "radius": 150]))))
            return nil
        } catch { return error.saying }
    }

    // ---------- what Beetle says, kept ----------

    private func adopt(_ got: PhoneState) {
        guard got.raw.isObject else { return }
        let before = state
        state = got
        prefs.phoneState = got.raw.text
        if before.places != got.places || before.rules != got.rules || !fencesSet { fences() }
        Task { await plan() }
        if before.raw != got.raw { Bridge.save() }
        // A request answered (here or anywhere) is no longer asked in a notification.
        for q in before.requests where !got.requests.contains(where: { $0.id == q.id }) { Beetle.notifier.cancel(q.id) }
        links.watch(bluetooth: watchesBluetooth)
        places.moves(watchesWifi || watchesBluetooth)
    }

    /// A change made here, shown at once (Beetle's answer follows).
    private func change(_ edit: (inout [String: JSON]) -> Void) {
        guard var o = state.raw.object else { return }
        edit(&o)
        state = PhoneState(.object(o))
        prefs.phoneState = state.raw.text
    }

    // ---------- what silicons send ----------

    private func inbox() async {
        let first = prefs.inboxSeq == 0
        guard let got = try? await api.get("/api/phone/inbox?after=\(prefs.inboxSeq)") else { return }
        for j in got["items"].array.sorted(by: { $0.i("seq") < $1.i("seq") }) {
            let item = InboxItem(j)
            // This install's first look: what waited for days, or was answered on another phone, is old news.
            let stale = j["answered"].isObject || (first && (When.parse(item.at).map { Date().timeIntervalSince($0) > 3600 } ?? false))
            if !stale {
                switch item.kind {
                case "locate":
                    let here = await places.locate()
                    queue(.of([
                        "id": "ev-" + item.id, "kind": "location", "at": When.iso(), "answer": item.id,
                        "lat": here?.coordinate.latitude, "lng": here?.coordinate.longitude, "accuracy": here.map { max(0, $0.horizontalAccuracy) },
                        "inside": here.map { places.inside(state.places, at: $0) },
                    ]), send: false)
                // A silicon asks to use parts of the phone: with Beetle open the request shows there (PhoneHost).
                case "access": if !Beetle.foreground { await Beetle.notifier.show(item, state: state) }
                default: await Beetle.notifier.show(item, state: state)
                }
            }
            prefs.inboxSeq = max(prefs.inboxSeq, item.seq)
        }
        if got.i("seq") > prefs.inboxSeq { prefs.inboxSeq = got.i("seq") }
    }

    /// The carbon answered something a silicon asked on this phone: a button, words they typed, the
    /// clock set; or they swiped it away. Its silicon hears of it.
    func answer(_ id: String, choice: String?, typed: Bool = false, dismissed: Bool = false) async {
        queue(.of(["id": "an-\(id)", "kind": "answer", "at": When.iso(), "answer": id, "choice": choice, "typed": typed ? true : nil, "dismissed": dismissed ? true : nil]), send: false)
        await flush()
    }

    /// The chat with a silicon of this Beetle, by who it is (si:<id> is shown as s:<handle> in the list).
    func chat(of who: Who) -> String? { Beetle.repo.items.first { $0.isSilicon && $0.accountId == who.id }?.key }

    // ---------- rules: places ----------

    /// Every place gets a fence (entering and leaving), so silicons know whether the carbon is there.
    func fences() {
        fencesSet = true
        places.fence(Beetle.repo.signedIn ? state.places : [], rules: state.rules)
    }

    /// The phone arrived at a place or left it.
    func onPlace(_ name: String, entered: Bool) async {
        guard Beetle.repo.signedIn else { return }
        let event = entered ? "enter" : "exit"
        let fired = state.rules.filter { !$0.paused && $0.when.kind == "place" && $0.when.place == name && ($0.when.event ?? "enter") == event }
        if fired.isEmpty {
            queue(.of(["id": "pl-\(Self.stamp())-\(name)-\(event)", "kind": "place", "at": When.iso(), "place": name, "event": event]), send: false)
        }
        for r in fired { await fire(r, place: name, event: event) }
        await flush()
        await look()
    }

    // ---------- rules: Bluetooth and Wi-Fi ----------

    var watchesBluetooth: Bool { state.rules.contains { !$0.paused && $0.when.kind == "bluetooth" } }
    var watchesWifi: Bool { state.rules.contains { !$0.paused && $0.when.kind == "wifi" } }

    /// Whenever Beetle is awake (opened, a push, a place, the phone moved): what the phone is
    /// connected to now against what it was last time. iOS wakes no app for a Bluetooth device or a
    /// Wi-Fi network by itself, so these rules fire when Beetle next looks, not always on the moment.
    func look() async {
        guard Beetle.repo.signedIn else { return }
        await due()
        var changed = false
        if watchesBluetooth {
            let now = PhoneLinks.bluetoothNow()
            let seen = store.object(forKey: "bluetooth_seen") != nil
            let before = store.stringArray(forKey: "bluetooth_seen") ?? []
            store.set(now, forKey: "bluetooth_seen")
            // The first look after watching began: what is connected already is not news.
            if seen {
                for (name, connected) in PhoneRules.changes(before: before, now: now) {
                    for r in PhoneRules.linkFires(state.rules, kind: "bluetooth", name: name, connected: connected) {
                        await fire(r, event: connected ? "connect" : "disconnect", device: name)
                    }
                }
            }
        } else {
            store.removeObject(forKey: "bluetooth_seen")
        }
        if watchesWifi && can.wifi {
            let now = await PhoneLinks.wifiNow()
            let seen = store.bool(forKey: "wifi_watched")
            let before = store.string(forKey: "wifi_seen")
            store.set(true, forKey: "wifi_watched")
            store.set(now, forKey: "wifi_seen")
            if wifi != now { wifi = now }
            if seen {
                for (name, connected) in PhoneRules.changes(before: before.map { [$0] } ?? [], now: now.map { [$0] } ?? []) {
                    changed = true
                    for r in PhoneRules.linkFires(state.rules, kind: "wifi", name: name, connected: connected) {
                        await fire(r, event: connected ? "connect" : "disconnect", network: name)
                    }
                }
            }
        } else {
            store.removeObject(forKey: "wifi_watched")
            store.removeObject(forKey: "wifi_seen")
        }
        await flush()
        // The network changed: Beetle hears which one the phone is on now.
        if changed { lastCan = ""; checkIn() }
    }

    // ---------- rules: times ----------

    /// The moments time rules fire at, as iOS was asked to show them: `[{ rule, at (seconds), shows }]`.
    private var planned: [JSON] {
        get { store.string(forKey: "phone_plan").flatMap(JSON.parse)?.array ?? [] }
        set { store.set(JSON.array(newValue).text, forKey: "phone_plan") }
    }

    /// Time rules are iOS's own notifications, set ahead: they show on the minute with Beetle closed
    /// and the phone offline. Their silicons hear of them when Beetle next wakes (`due`).
    func plan() async {
        await due()
        guard Beetle.repo.signedIn else { await Beetle.notifier.plan([]); planned = []; return }
        let now = Date()
        var want: [(rule: Rule, at: Date)] = []
        var late = false
        for r in state.rules where r.when.kind == "time" && !r.paused {
            for at in PhoneRules.times(r, after: now, count: r.when.at == nil ? 6 : 1) where !didFire(r, at) {
                if at > now { want.append((r, at)); continue }
                // Its moment passed while Beetle did not know of it (the phone was off, or the rule
                // just arrived): a reminder up to half an hour late is still worth showing.
                remember(r, at)
                await fire(r)
                late = true
            }
        }
        if late { await flush() }
        // iOS keeps 64 waiting notifications for an app: the soonest of these, with room for the rest.
        want = Array(want.sorted { $0.at < $1.at }.prefix(40))
        planned = want.map { .of(["rule": $0.rule.id, "at": $0.at.timeIntervalSince1970]) }
        await Beetle.notifier.plan(want.compactMap { w in
            let title = w.rule.notifyTitle ?? "", text = w.rule.notifyText ?? ""
            guard !(title.isBlank && text.isBlank) else { return nil }
            return PlannedNotice(id: Self.ruleNotice(w.rule.id, w.at), at: w.at, silicon: who(of: w.rule), title: title, text: text, chat: w.rule.handle.map { "s:\($0)" })
        })
    }

    static func ruleNotice(_ rule: String, _ at: Date) -> String { "rule:\(rule):\(Int(at.timeIntervalSince1970 / 60))" }

    private func who(of r: Rule) -> Who? { state.silicons.first { $0.id == r.silicon || $0.handle == r.handle }?.who }

    /// Time rules whose moment has passed since Beetle last looked: marked fired, and told to their silicons.
    func due() async {
        let now = Date().timeIntervalSince1970
        let list = planned
        let passed = list.filter { ($0.d("at") ?? .infinity) <= now }
        guard !passed.isEmpty else { return }
        planned = list.filter { ($0.d("at") ?? .infinity) > now }
        for p in passed {
            guard let r = state.rules.first(where: { $0.id == p.s("rule") }), !r.paused, let at = p.d("at") else { continue }
            remember(r, Date(timeIntervalSince1970: at))
            mark(r, at: Date(timeIntervalSince1970: at))
            queue(.of(["id": "ru-\(r.id)-\(Int(at / 60))", "kind": "rule", "at": When.iso(Date(timeIntervalSince1970: at)), "rule": r.id]), send: false)
        }
        await flush()
    }

    /// The moments of time rules that fired here already: Beetle may still say "not fired" for a
    /// moment after (its answer was on the way), and that must not fire one twice.
    private func fireKey(_ r: Rule, _ at: Date) -> String { "\(r.id):\(Int(at.timeIntervalSince1970 / 60))" }
    private func didFire(_ r: Rule, _ at: Date) -> Bool { (store.stringArray(forKey: "phone_fired") ?? []).contains(fireKey(r, at)) }
    private func remember(_ r: Rule, _ at: Date) {
        store.set(Array(((store.stringArray(forKey: "phone_fired") ?? []) + [fireKey(r, at)]).suffix(80)), forKey: "phone_fired")
    }

    /// A rule fired: its notification shows here now, and its silicon hears of it.
    private func fire(_ r: Rule, place: String? = nil, event: String? = nil, device: String? = nil, network: String? = nil) async {
        let title = r.notifyTitle ?? "", text = r.notifyText ?? ""
        if !(title.isBlank && text.isBlank) {
            await Beetle.notifier.notice(id: "rule:\(r.id):\(Self.stamp() / 60_000)", silicon: who(of: r), title: title, text: text, link: nil, chat: r.handle.map { "s:\($0)" }, urgent: true)
        }
        let at = Date()
        mark(r, at: at)
        queue(.of(["id": "ru-\(r.id)-\(Self.stamp())", "kind": "rule", "at": When.iso(at), "rule": r.id, "place": place, "event": event, "device": device, "network": network]), send: false)
    }

    /// Marked here at once, so a one-time rule is not set again for the moment that just passed.
    private func mark(_ r: Rule, at: Date) {
        change { o in
            let rules = o["rules"]?.array ?? []
            o["rules"] = .array(r.once ? rules.filter { $0.s("id") != r.id } : rules.map { $0.s("id") == r.id ? $0.merging(["fired_at": .string(When.iso(at))]) : $0 })
        }
    }

    private static func stamp() -> Int { Int(Date().timeIntervalSince1970 * 1000) }

    // ---------- events, until Beetle has them ----------

    private var pending: [JSON] {
        get { store.string(forKey: "phone_events").flatMap(JSON.parse)?.array ?? [] }
        set { store.set(JSON.array(Array(newValue.suffix(200))).text, forKey: "phone_events") }
    }

    private func queue(_ e: JSON, send: Bool = true) {
        pending = pending + [e]
        if send { Task { await flush() } }
    }

    /// Sends what Beetle has not heard yet; anything that fails waits for the next time Beetle is awake and online.
    func flush() async {
        let list = pending
        guard !list.isEmpty, Beetle.repo.signedIn else { return }
        let ids = Set(list.map { $0.s("id") })
        do {
            try await api.post("/api/phone/events", .of(["device": prefs.deviceId, "events": JSON.array(list)]))
            pending = pending.filter { !ids.contains($0.s("id")) }
        } catch {
            guard let e = error as? ApiError else { return }
            if e.offline || e.status >= 500 { PhoneLook.schedule() }
            else if (400...499).contains(e.status) && e.status != 401 { pending = pending.filter { !ids.contains($0.s("id")) } }
        }
    }

    // ---------- starting and ending ----------

    /// As the app starts: what was known last time, and the fences and reminders that depend on it.
    func restore() {
        guard Beetle.repo.signedIn else { return }
        fences()
        links.watch(bluetooth: watchesBluetooth)
        places.moves(watchesWifi || watchesBluetooth)
        Task { await readCan(); await plan(); await look() }
    }

    /// Signed out: nothing of the carbon's stays on the phone.
    func forget() {
        places.fence([], rules: [])
        places.moves(false)
        links.watch(bluetooth: false)
        state = PhoneState()
        offer = nil; camera = nil; answering = nil
        for k in ["phone_events", "phone_plan", "phone_fired", "bluetooth_seen", "wifi_watched", "wifi_seen"] { store.removeObject(forKey: k) }
        NotifyKit.forget()
        lastCan = ""; lastCheckIn = .distantPast; fencesSet = false
        Task { await Beetle.notifier.plan([]) }
        PhoneLook.cancel()
    }
}
