import SwiftUI
import Observation
import UIKit
import CoreLocation

/// Parts of the phone a silicon was allowed somewhere else (the web, another phone), or has already,
/// that this phone still has off in iOS's own settings: Beetle asks to turn them on, over the page.
struct PhoneOwed: Hashable, Sendable, Identifiable {
    var caps: [String] = []
    /// The silicon waiting on them; nil when a part was opened to all of them.
    var silicon: Who?

    var id: String { "owed:" + caps.joined(separator: ",") }

    init(caps: [String], silicon: Who?) { self.caps = PhoneWords.ordered(caps); self.silicon = silicon }

    init?(_ j: JSON) {
        guard !j.strings("caps").isEmpty else { return nil }
        self.init(caps: j.strings("caps"), silicon: j.opt("silicon", Who.init))
    }

    var json: JSON { .of(["caps": JSON.array(caps.map { .string($0) }), "silicon": silicon?.json]) }

    /// With what another notice asks for as well: every part once, and the silicon that asked last.
    func adding(_ more: [String], silicon: Who?) -> PhoneOwed { PhoneOwed(caps: caps + more, silicon: silicon ?? self.silicon) }
}

/// The phone tools: what this phone does for the carbon's silicons. It tells Beetle the app is here
/// (and what it may do), shows what silicons send (notices; questions answered with a tap; requests
/// for a photo; alarms and timers to set; widgets for the home screen), answers "where are you?",
/// and keeps the rules silicons set: places entered or left (iOS watches them, with Beetle closed
/// too), times (notifications iOS shows on the minute), and, as far as iOS tells an app, Bluetooth
/// devices and Wi-Fi networks. A rule that fires shows its notification here at once and goes to
/// its silicon as a ting. Which silicon may use which part is the carbon's to say: a silicon asks,
/// and the carbon answers here (the requests).
///
/// There is one for each account signed in here (`Each`): what a silicon of one account was let do never counts for another's.
@MainActor
@Observable
final class Phone {
    private(set) var state = PhoneState()
    /// What each Beetle widget on this phone's home screen shows (spot id: widget key), once Beetle said.
    private(set) var shows: [String: String]?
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
    /// What this phone is asked to turn on (PhoneOwed), until the carbon answers. Kept, so it is
    /// still asked when Beetle is next opened: a notification alone is lost with notifications off.
    private(set) var owed: PhoneOwed? {
        didSet { if let owed { store.set(owed.json.text, forKey: "phone_owed") } else { store.removeObject(forKey: "phone_owed") } }
    }

    /// What silicons want to do now and the carbon has not answered, oldest first (kept, so it is still
    /// asked when Beetle is next opened).
    private(set) var permits: [InboxItem] = [] {
        didSet {
            if permits.isEmpty { store.removeObject(forKey: "phone_permits") }
            else { store.set(JSON.array(permits.map { .string(NotifyKit.pack($0)) }).text, forKey: "phone_permits") }
        }
    }
    /// Parts just allowed here that Beetle is asking iOS for: what a silicon does with them waits for the answer.
    @ObservationIgnored private var opening: Set<String> = []

    @ObservationIgnored let places: PhonePlaces
    @ObservationIgnored private let links = PhoneLinks()
    @ObservationIgnored private var lastCheckIn = Date.distantPast
    @ObservationIgnored private var lastCan = ""
    @ObservationIgnored private var chain: Task<Void, Never>?
    @ObservationIgnored private var fencesSet = false
    @ObservationIgnored private var nearSet = false
    @ObservationIgnored private var nearLooking = false
    @ObservationIgnored private var weighing = false
    @ObservationIgnored private var ticking: Task<Void, Never>?
    /// Actions of silicons that wait for Beetle to be open.
    /// Kept, so they are still done after iOS closed Beetle in between.
    private var waitingActions: [JSON] {
        get { store.string(forKey: "phone_waiting").flatMap(JSON.parse)?.array ?? [] }
        set { if newValue.isEmpty { store.removeObject(forKey: "phone_waiting") } else { store.set(JSON.array(newValue).text, forKey: "phone_waiting") } }
    }

    /// Whose silicons these are.
    let owner = SessionStore.shared.owner
    @ObservationIgnored private let api: Api
    @ObservationIgnored private let prefs: Prefs
    @ObservationIgnored private let store: OwnDefaults
    private var signedIn: Bool { SessionStore.shared.has(owner) }
    /// What is asked over the page is seen: it is this account's page, and it shows.
    private var over: Bool { Beetle.foreground && Windows.mainShows && owner == Accounts.shared.now }

    init() {
        api = Api.of(owner); prefs = Prefs(of: owner); store = OwnDefaults(prefs: prefs)
        places = PhonePlaces(of: owner)
        if let j = prefs.phoneState.flatMap(JSON.parse) { state = PhoneState(j) }
        owed = store.string(forKey: "phone_owed").flatMap(JSON.parse).flatMap(PhoneOwed.init)
        permits = store.string(forKey: "phone_permits").flatMap(JSON.parse)?.array.compactMap { $0.string.flatMap(JSON.parse).map(InboxItem.init) } ?? []
        can = NotifyKit.can
        places.onPlace = { [weak self] name, entered in Task { await self?.onPlace(name, entered: entered) } }
        places.onNear = { [weak self] id, entered in Task { await self?.onNear(id, entered: entered) } }
        places.onChange = { [weak self] in self?.settingsChanged() }
        places.onMoved = { [weak self] in Task { await self?.look() } }
        links.onRoute = { [weak self] in Task { await self?.look() } }
        PhoneSignals.shared.onChange.append { [weak self] in Task { await self?.weigh() } }
    }

    /// Beetle can push to this phone: new messages need no look in the background.
    var pushes: Bool { state.push && prefs.pushToken != nil }

    // ---------- telling Beetle the app is here ----------

    /// Tells Beetle about this phone (what it can do, its push tokens) and reads what waits for it.
    /// Not more than once in a while unless `force`, or unless what the phone allows changed (in
    /// Settings, say), which silicons should know at once.
    func checkIn(force: Bool = false) {
        guard signedIn else { return }
        Task {
            let can = await readCan()
            let words = canWords(can)
            if !force && words == lastCan && Date().timeIntervalSince(lastCheckIn) < 5 * 60 {
                // Told Beetle of this phone a moment ago: only what waits for it is read (a silicon
                // may have asked for something while Beetle was closed).
                await sync()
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
        c.parts = PhoneParts.states()
        wifi = c.wifi ? await PhoneLinks.wifiNow() : nil
        if c != can { can = c }
        if let o = owed, PhoneWords.lacking(o.caps, c).isEmpty { owed = nil }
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
            adopt(PhoneState(got), mine: true)
            await inbox()
            await flush()
        } catch {}
        await look()
    }

    /// Whether some silicon was let into a part here.
    func opened(_ cap: String) -> Bool {
        guard let c = state.caps.first(where: { $0.id == cap }), c.mode != "off", !(state.devices.first { $0.this }?.off ?? false) else { return false }
        return state.silicons.contains { $0.may(c) }
    }

    /// What Beetle is told of this phone.
    func device() async -> JSON {
        let d = UIDevice.current
        return .of([
            "name": d.name, "model": d.model, "platform": "ios", "os": d.systemVersion, "app": Config.version, "app_code": Config.build, "tz": TimeZone.current.identifier,
            "machine": Machine.mark(Beetle.repos.of(owner).me?.account?.uuid),
            // A push marked quiet makes no sound here (NotifyKit.give).
            "hushes": true,
            // What pushes of an organization say is locked with it (SealedWords).
            "words_key": SealedWords.told(SealedWords.key(make: true)),
            "push": prefs.pushToken, "voip": prefs.voipToken, "widgets_push": prefs.string("widget_push_token"),
            // Which of Apple's push services the tokens are for, and the token Beetle starts a silicon's Live Activity with.
            "env": WorkingPush.env, "live_start": SiliconLive.startToken,
            // Reminders are iOS's own notifications, on the minute. Alarms: iOS's own from 26, before it a
            // notification that rings. Bluetooth: iOS tells an app only of
            // audio devices, and only while it is awake, so Beetle does not claim it.
            // The newer parts say themselves how iOS stands on each.
            "can": JSON.of(["notify": can.notify, "location": can.location, "exact_alarms": PhoneClock.rings, "places": can.places, "bluetooth": false, "wifi": can.wifi, "live": SiliconLive.enabled,
                               // This app knows always allow, ask each time and deny.
                               "choices": true,
                               // And what is pushed about an organization.
                               "orgs": true]).merging(.object(can.told)),
            "signals": JSON.object(await PhoneSignals.shared.read(wifi: wifi, wifiKnown: can.wifi, sensors: opened("sensors"), apps: opened("apps"))),
            // What a rule may be made of here, and the apps iOS lets Beetle ask about: a rule on any other can't be kept.
            "conditions": JSON.array(Conditions.kinds.map { .string($0) }),
            "apps_known": JSON.array(PhoneSignals.apps.map { .string($0.name) }),
            "wifi": wifi,
            "battery": PhoneSignals.battery,
            "charging": PhoneSignals.charging,
            "inside": can.location == "off" ? nil : places.inside(state.places),
            // The Beetle widgets on the home screen: Beetle says what each shows, and tells a silicon when its own goes on.
            "spots": JSON.array(await Bridge.spots().map(\.json)),
        ])
    }

    /// Reads the phone's state and inbox from Beetle and acts on what is new.
    func sync() async {
        guard signedIn else { return }
        await run {
            // What the phone allows changed since Beetle last heard (or this is a new start): it hears now.
            let can = await self.readCan()
            if self.canWords(can) != self.lastCan { await self.register(); return }
            do {
                self.adopt(PhoneState(try await self.api.get(self.prefs.phonePath)), mine: true)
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
        await send({ o in
            o["silicons"] = .array(o["silicons"]?.array.map { $0.s("handle") == handle ? $0.merging(["allowed": .bool(on)]) : $0 } ?? [])
        }) { try await self.api.put("/api/phone/silicons/\(handle.enc)", .of(["allowed": on])) }
    }

    /// A part of the phone is open to the allow list ("list"), to all ("all"), or off for everyone ("off").
    func setMode(_ cap: String, _ mode: String) async {
        await send({ o in
            o["caps"] = .array(o["caps"]?.array.map { $0.s("id") == cap ? $0.merging(["mode": .string(mode)]) : $0 } ?? [])
        }) { try await self.api.put("/api/phone/access/caps/\(cap.enc)", .of(["mode": mode, "from": self.prefs.deviceId])) }
    }

    /// One silicon and one part: "yes" (allowed), "no" (blocked) or "ask".
    func setAccess(_ handle: String, _ cap: String, _ value: String) async {
        await send({ o in
            o["silicons"] = .array(o["silicons"]?.array.map { s in
                guard s.s("handle") == handle else { return s }
                return s.merging(["access": s["access"].merging(.object([cap: .string(value)]))])
            } ?? [])
        }) { try await self.api.put("/api/phone/access/silicons/\(handle.enc)", self.marks([cap: value])) }
    }

    /// What a silicon may do with a part: "always", "ask" or "deny", on this device or on another of theirs.
    func setChoice(_ handle: String, _ cap: String, _ choice: String, on target: String? = nil) async {
        let this = state.devices.first(where: \.this)?.id
        let there = target ?? this
        await send({ o in
            if there == this {
                o["silicons"] = .array(o["silicons"]?.array.map { s in
                    s.s("handle") == handle ? s.merging(["choices": s["choices"].merging(.object([cap: .string(choice)]))]) : s
                } ?? [])
            }
            o["devices"] = .array(o["devices"]?.array.map { d in
                guard d.s("id") == there, d["choices"].isObject else { return d }
                return d.merging(["choices": d["choices"].merging(.object([handle: d["choices"][handle].merging(.object([cap: .string(choice)]))]))])
            } ?? [])
        }) { try await self.api.put("/api/phone/access/silicons/\(handle.enc)", .of(["from": self.prefs.deviceId, "target": there, "choices": JSON.object([cap: .string(choice)])])) }
    }

    /// Parts and what each is to be for a silicon, on this device. The device that asks is `from`: one
    /// of the parts is itself called "device".
    func marks(_ parts: [String: String]) -> JSON {
        .object(parts.merging(["from": prefs.deviceId]) { a, _ in a }.mapValues { .string($0) })
    }

    /// The carbon's answer to what a silicon asked for: "allow", "later" (not now: it may ask again)
    /// or "never" (don't ask again); to a Beetle that knows choices "always", "each" or "deny"; about `parts`: those the sheet or the notification showed. A silicon can
    /// add to a request that waits; what was not shown is not answered with it. Gives the parts to set up on
    /// this phone now (none unless allowed), or nil when Beetle didn't take the answer, with `problem` told why.
    func answerRequest(_ id: String, _ answer: String, parts: [String], problem: (String) -> Void = { _ in }) async -> [String]? {
        let asked = state.requests.first { $0.id == id }
        Beetle.notifier.cancel(id)
        do {
            let got = try await api.post("/api/phone/requests/\(id.enc)", Self.answer(answer, parts, from: prefs.deviceId))
            adopt(PhoneState(got))
            // What was allowed on another device needs nothing of this one.
            guard PhoneWords.isYes(answer), asked?.deviceId == nil || asked?.deviceId == state.devices.first(where: \.this)?.id else { return [] }
            let allowed = got["answered"].strings("caps")
            return allowed.isEmpty ? parts : allowed
        } catch {
            guard let e = error as? ApiError, e.status == 404 else { problem(error.saying); return nil }
            // Answered somewhere else already (the web, another phone): what was allowed there is set up here.
            await sync()
            guard PhoneWords.isYes(answer), let asked, let s = state.silicons.first(where: { $0.handle == asked.handle }) else { return [] }
            return parts.filter { s.access[$0] == "yes" }
        }
    }

    /// What Beetle is told of an answer.
    nonisolated static func answer(_ answer: String, _ parts: [String], from device: String) -> JSON {
        // (Not now allows nothing: it can be said to a notification that could not say which parts.)
        .of(["answer": answer, "caps": answer == "later" && parts.isEmpty ? nil : parts, "from": device])
    }

    /// A link or a notification opened a silicon's request. `allow`: the parts its Allow button was for;
    /// without them it is only opened, and asked over the page.
    func opened(request id: String, allow parts: [String] = []) {
        Beetle.notifier.cancel(id)
        guard !parts.isEmpty else { Task { await sync() }; return }
        Task { await answered(request: id, "allow", parts: parts) }
    }

    /// A request answered from its notification.
    func answered(request id: String, _ answer: String, parts: [String]) async {
        answering = id
        var problem: String?
        let caps = await answerRequest(id, answer, parts: parts) { problem = $0 }
        answering = nil
        if let problem { await wentWrong(id, problem) }
        guard let caps, PhoneWords.isYes(answer) else { return }
        Feel.success()
        if !caps.isEmpty { setup.run(caps) }
    }

    /// An answer given in a notification did not reach Beetle: said where the carbon is.
    private func wentWrong(_ id: String, _ problem: String) async {
        if Beetle.foreground { Toast.show(problem) } else { await Beetle.notifier.notice(id: "unanswered:\(id)", silicon: nil, title: "Your answer didn’t go through", text: problem, link: nil, chat: nil, of: owner) }
    }

    // ---------- one thing a silicon wants to do now ----------

    /// A permit to ask over the page: one that just came, or whose notification was tapped.
    func ask(_ permit: InboxItem) {
        if !permits.contains(where: { $0.id == permit.id }) { permits = (permits + [permit]).sorted { $0.seq < $1.seq } }
    }

    /// The carbon's answer to a permit (PhoneWords.answers; "no" as well when it was swiped away). After a
    /// yes, Beetle asks iOS for the part if it has to: now when `here` (Beetle is up, or coming up), else
    /// when it is next opened. What the silicon wanted waits for that.
    func answer(permit p: InboxItem, _ answer: String, here: Bool = true) async {
        permits.removeAll { $0.id == p.id }
        Beetle.notifier.cancel(p.id)
        let off = PhoneWords.isYes(answer) ? PhoneWords.lacking([p.part], can) : []
        if here { opening.formUnion(off) }
        defer { opening.subtract(off) }
        do {
            let got = try await api.post("/api/phone/permits/\(p.id.enc)", .of(["answer": answer, "from": prefs.deviceId]))
            if got["silicons"].arrayOrNil != nil { adopt(PhoneState(got)) } else { Task { await sync() } }
        } catch {
            // Gone, or answered somewhere else already.
            if (error as? ApiError)?.status == 404 { Task { await sync() }; return }
            ask(p)
            await wentWrong(p.id, error.saying)
            return
        }
        guard !off.isEmpty else { return }
        if here { await setup.through(off) } else { owed = owed?.adding(off, silicon: p.silicon) ?? PhoneOwed(caps: off, silicon: p.silicon) }
    }

    /// Waits while Beetle asks iOS for a part.
    private func opened(up part: String) async {
        while opening.contains(part) { try? await Task.sleep(nanoseconds: 100_000_000) }
    }

    /// Permits answered on Beetle's side meanwhile, or taken back, are no longer asked.
    private func sweepPermits() async {
        guard let from = permits.map(\.seq).min() else { return }
        let asked = Date()
        let mine = permits.map { NotifyKit.Shown(id: $0.id, type: "permit", key: nil, item: $0.id, seq: $0.seq, date: .distantPast) }
        guard let got = try? await api.get(prefs.inboxPath(after: from - 1)) else { return }
        let over = NotifyKit.over(mine, inbox: got["items"].array, requests: [], asked: asked)
        if !over.isEmpty { permits.removeAll { over.contains($0.id) } }
    }

    /// The "turn on" notices answered from their notifications: not asked again when the inbox is read.
    private var setupsDone: [String] {
        get { store.stringArray(forKey: "phone_setups_done") ?? [] }
        set { store.set(Array(newValue.suffix(20)), forKey: "phone_setups_done") }
    }

    /// The carbon agreed to turn `caps` on here (the sheet, or the tap on a notice's notification,
    /// `notice`): iOS's own steps follow.
    func turnOn(_ caps: [String], notice: String? = nil) {
        if let notice, !notice.isEmpty { setupsDone = setupsDone + [notice] }
        owed = nil
        Beetle.notifier.cancelSetups(of: owner)
        setup.run(caps)
    }

    /// Not now: not asked again until a silicon asks again.
    func notNow() {
        owed = nil
        Beetle.notifier.cancelSetups(of: owner)
    }

    /// Everything on one of their devices off in one press (this one, or another), or on again as it was.
    func setDevice(_ target: String, on: Bool) async {
        await send({ o in
            o["devices"] = .array(o["devices"]?.array.map { $0.s("id") == target ? $0.merging(["off": .bool(!on)]) : $0 } ?? [])
        }) { try await self.api.put("/api/phone/access/devices/\(target.enc)", .of(["on": on, "from": self.prefs.deviceId])) }
    }

    /// Takes parts back from a silicon on another device (a computer).
    func takeBack(_ handle: String, _ caps: [String], on target: String) async {
        let marks = JSON.object(state.takenBack(caps).mapValues { .string($0) })
        await send({ o in
            o["devices"] = .array(o["devices"]?.array.map { d in
                guard d.s("id") == target else { return d }
                var now = ["access": d["access"].merging(.object([handle: d["access"][handle].merging(marks)]))]
                if d["marks"].isObject { now["marks"] = d["marks"].merging(.object([handle: d["marks"][handle].merging(marks)])) }
                return d.merging(.object(now))
            } ?? [])
        }) { try await self.api.put("/api/phone/access/silicons/\(handle.enc)", marks.merging(["target": .string(target), "from": .string(self.prefs.deviceId)])) }
    }

    func removeRule(_ id: String) async {
        await send({ o in o["rules"] = .array(o["rules"]?.array.filter { $0.s("id") != id } ?? []) }) {
            try await self.api.delete("/api/phone/rules/\(id.enc)")
        }
    }

    func pauseRule(_ id: String, _ paused: Bool) async {
        await send({ o in o["rules"] = .array(o["rules"]?.array.map { $0.s("id") == id ? $0.merging(["paused": .bool(paused)]) : $0 } ?? []) }) {
            try await self.api.patch("/api/phone/rules/\(id.enc)", .of(["paused": paused]))
        }
    }

    func removePlace(_ name: String) async {
        await send({ o in o["places"] = .array(o["places"]?.array.filter { $0.s("name") != name } ?? []) }) {
            try await self.api.delete("/api/phone/places/\(name.enc)")
        }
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

    /// `mine`: the answer is about this phone too (it says what its home-screen widgets show).
    private func adopt(_ got: PhoneState, mine: Bool = false) {
        guard got.raw.isObject else { return }
        let before = state
        let showed = shows
        if mine { shows = got.spots }
        state = got
        prefs.phoneState = got.raw.text
        let needed = (before.places.isEmpty && Near.rules(before.rules).isEmpty) != !watches
        if before.places != got.places || before.rules != got.rules || !fencesSet { fences() }
        // Now one more account (or one less) has places to watch: the others' share is another.
        if needed { AppHooks.signed { if $0 != owner { Beetle.phones.made($0)?.fences() } } }
        // A rule on a kind of place arrived, changed or went: the places around are looked up for it.
        if Near.wanted(before.rules) != Near.wanted(got.rules) || !nearSet { Task { await nearLook() } }
        Task { await plan() }
        if before.raw != got.raw || showed != shows { Bridge.save(of: owner) }
        // What silicons keep on the lock screen, made to match what Beetle lists now.
        SiliconLive.adopt(got.raw, of: owner)
        // A request answered (here or anywhere) is no longer asked in a notification.
        for q in before.requests where !got.requests.contains(where: { $0.id == q.id }) { Beetle.notifier.cancel(q.id) }
        links.watch(bluetooth: watchesBluetooth || !weighed.isEmpty)
        places.moves(watchesWifi || watchesBluetooth || watchesNear || !weighed.isEmpty)
        if before.rules != got.rules || ticking == nil { watch(); Task { await weigh() } }
    }

    /// A change made here, shown at once (Beetle's answer follows).
    /// A change the carbon made: shown at once, then told to Beetle, whose answer is what stands.
    /// Refused or not sent, what was there comes back and the carbon is told why.
    private func send(_ edit: (inout [String: JSON]) -> Void, _ tell: () async throws -> JSON) async {
        let before = state
        change(edit)
        let shown = state
        do { adopt(PhoneState(try await tell())) } catch {
            // Nothing else changed meanwhile: exactly what was there. Else Beetle is asked what stands.
            if state.raw == shown.raw {
                state = before
                prefs.phoneState = before.raw.text
            } else { await sync() }
            Feel.warn()
            Toast.show(error.saying)
        }
    }

    private func change(_ edit: (inout [String: JSON]) -> Void) {
        guard var o = state.raw.object else { return }
        edit(&o)
        state = PhoneState(.object(o))
        prefs.phoneState = state.raw.text
    }

    // ---------- what silicons send ----------

    private func inbox() async {
        let first = prefs.inboxSeq == 0
        let asked = Date()
        guard let got = try? await api.get(prefs.inboxPath) else { return }
        // Asked over the page while that is seen; on an iPad it can be behind a chat's own window, and another account's page doesn't ask it.
        let over = over
        for j in got["items"].array.sorted(by: { $0.i("seq") < $1.i("seq") }) {
            let item = InboxItem(j)
            // This install's first look: what waited for days, or was answered on another phone, is old news.
            let stale = j["answered"].isObject || (first && (When.parse(item.at).map { Date().timeIntervalSince($0) > 3600 } ?? false))
            if !stale {
                switch item.kind {
                case "locate":
                    if opening.contains("location") { Task { await opened(up: "location"); await locate(item); await flush() } } else { await locate(item) }
                // A silicon wants to use a part now: asked over the page, or in a notification with the same buttons.
                case "permit":
                    ask(item)
                    if !over { await Beetle.notifier.show(item, state: state, of: owner) }
                // A silicon asks to use parts of the phone: with Beetle open the request shows there (PhoneHost).
                case "access": if !over { await Beetle.notifier.show(item, state: state, of: owner) }
                // A command on a computer waits for a tap: over the page when Beetle is open.
                case "computer":
                    if over { await Computers.shared.load() }
                    if !over { await Beetle.notifier.show(item, state: state, of: owner) }
                // A silicon reads or changes something of a part it was allowed.
                // They take their time to pick a photo: nothing else waits for that.
                case "action": if opening.contains(item.part) || (item.part == "photos" && item.action == "pick") { Task { await opened(up: item.part); await perform(j) } } else { await perform(j) }
                // Settings to turn on here: asked over the page (PhoneHost), now or when Beetle is next
                // opened; as a notification too while it is closed.
                case "setup":
                    let off = item.device == prefs.deviceId || setupsDone.contains(item.id) ? [] : PhoneWords.lacking(item.caps, can)
                    if !off.isEmpty {
                        owed = owed?.adding(off, silicon: item.silicon) ?? PhoneOwed(caps: off, silicon: item.silicon)
                        if !over { await Beetle.notifier.show(item, state: state, of: owner) }
                    }
                default: await Beetle.notifier.show(item, state: state, of: owner)
                }
            }
            prefs.inboxSeq = max(prefs.inboxSeq, item.seq)
        }
        if got.i("seq") > prefs.inboxSeq { prefs.inboxSeq = got.i("seq") }
        await sweepPermits()
        await Beetle.notifier.sweepItems(state.requests, read: asked, of: owner)
    }

    /// Answers "where are you?"; without a place in it, its silicon hears that location is off or has no fix.
    private func locate(_ item: InboxItem) async {
        let here = await places.locate()
        queue(.of([
            "id": "ev-" + item.id, "kind": "location", "at": When.iso(), "answer": item.id,
            "lat": here?.coordinate.latitude, "lng": here?.coordinate.longitude, "accuracy": here.map { max(0, $0.horizontalAccuracy) },
            "inside": here.map { places.inside(state.places, at: $0) },
        ]), send: false)
    }

    /// Their phones wait while they are at another of their devices, or always sound.
    func setWaits(_ on: Bool) async {
        await send({ o in o["attention"] = .of(["phone": on ? "waits" : "always"]) }) { try await self.api.put("/api/phone/attention", .of(["phone": on ? "waits" : "always"])) }
    }

    /// The carbon answered something a silicon asked on this phone: a button, words they typed, the
    /// clock set; or they swiped it away. Its silicon hears of it.
    func answer(_ id: String, choice: String?, typed: Bool = false, dismissed: Bool = false) async {
        queue(.of(["id": "an-\(id)", "kind": "answer", "at": When.iso(), "answer": id, "choice": choice, "typed": typed ? true : nil, "dismissed": dismissed ? true : nil]), send: false)
        await flush()
    }

    /// The chat with a silicon of this Beetle, by who it is (si:<id> is shown as s:<handle> in the list).
    func chat(of who: Who) -> String? { Beetle.repos.of(owner).items.first { $0.isSilicon && $0.accountId == who.id }?.key }

    // ---------- rules: places ----------

    /// Every place gets a fence (entering and leaving), so silicons know whether the carbon is there.
    func fences() {
        fencesSet = true
        guard signedIn else { places.fence([], rules: []); return }
        places.fence(state.places, rules: state.rules, near: Near.fences(state.rules, nearKept?.found ?? [:], most: Near.regions), room: Phone.room)
    }

    /// iOS watches twenty places for the whole app: the accounts that need any share them.
    static var room: Int {
        let n = SessionStore.shared.all.filter { Beetle.phones.of($0.owner).watches }.count
        return Near.regions / max(1, n)
    }
    private var watches: Bool { !state.places.isEmpty || watchesNear }

    /// The phone arrived at a place or left it.
    func onPlace(_ name: String, entered: Bool) async {
        guard signedIn else { return }
        let event = entered ? "enter" : "exit"
        let fired = state.rules.filter { !$0.paused && $0.when.kind == "place" && $0.when.place == name && ($0.when.event ?? "enter") == event }
        if fired.isEmpty {
            queue(.of(["id": "pl-\(Self.stamp())-\(name)-\(event)", "kind": "place", "at": When.iso(), "place": name, "event": event]), send: false)
        }
        for r in fired { await fire(r, place: name, event: event) }
        await flush()
        await look()
    }

    // ---------- rules: near a kind of place ----------

    var watchesNear: Bool { !Near.rules(state.rules).isEmpty }


    /// What the phone knows of the places around it, for its rules on a kind of place.
    private var nearKept: NearKept? {
        get { store.string(forKey: "phone_near").flatMap(JSON.parse).map(NearKept.init) }
        set { if let newValue { store.set(newValue.json.text, forKey: "phone_near") } else { store.removeObject(forKey: "phone_near") } }
    }

    /// Looks up the places around the phone that its rules on a kind of place wait for, when they
    /// are not known for here and now (the phone moved a good way, a rule changed, a day passed),
    /// and has iOS watch the nearest. Apple's map is asked first; Beetle's for the rules it found
    /// nothing for. Then: is the phone near one already?
    func nearLook(force: Bool = false) async {
        guard signedIn, !nearLooking else { return }
        nearSet = true
        let rules = Near.rules(state.rules)
        guard !rules.isEmpty, places.level != "off" else {
            if rules.isEmpty, nearKept != nil { nearKept = nil; fences() }
            return
        }
        nearLooking = true
        defer { nearLooking = false }
        guard let here = await places.locate() else { return }
        let wanted = Near.wanted(rules)
        let kept = nearKept
        if !force, Near.fresh(kept, wanted: wanted, here: here) { await nearCheck(here); return }
        var found: [String: [NearPlace]] = [:]
        var ok = true
        for r in rules { found[r.id] = await Near.search(r.when, around: here) }
        let missing = rules.filter { found[$0.id]?.isEmpty != false }
        if !missing.isEmpty {
            do {
                let got = try await api.post("/api/phone/near", .of(["lat": here.coordinate.latitude, "lng": here.coordinate.longitude, "rules": JSON.array(missing.map { .string($0.id) })]))
                ok = got.b("ok")
                for r in missing { found[r.id] = Near.pick(got["found"].list(r.id, NearPlace.init), around: here, reach: .greatestFiniteMagnitude) }
            } catch {
                ok = false
            }
            // Beetle's map could not be asked now: what was found for them last time is watched until it can.
            if !ok, kept?.wanted == wanted { for r in missing where found[r.id]?.isEmpty != false { found[r.id] = kept?.found[r.id] ?? [] } }
        }
        // Rules that changed or went while the maps were asked: looked up again, for them.
        guard Near.wanted(state.rules) == wanted else { nearLooking = false; await nearLook(); return }
        let keys = Set(found.flatMap { rule, list in list.map { Near.key(rule, $0) } })
        var next = NearKept()
        next.lat = here.coordinate.latitude; next.lng = here.coordinate.longitude
        next.at = Date().timeIntervalSince1970; next.ok = ok; next.wanted = wanted; next.found = found
        next.inside = (kept?.inside ?? []).filter(keys.contains)
        next.fired = (kept?.fired ?? [:]).filter { id, _ in rules.contains { $0.id == id } }
        nearKept = next
        fences()
        await nearCheck(here)
    }

    /// Where the phone is against the places found: coming within a rule's distance of one fires the
    /// rule, once (already near one as it is found counts as coming near), and not again while it stays.
    private func nearCheck(_ here: CLLocation) async {
        guard var k = nearKept, here.horizontalAccuracy >= 0 else { return }
        var hits: [(Rule, NearPlace)] = []
        for r in Near.rules(state.rules) {
            let within = Near.within(r)
            // A fix vaguer than the rule's distance says nothing about being that near.
            guard here.horizontalAccuracy <= max(within, 100) else { continue }
            for p in k.found[r.id] ?? [] {
                let key = Near.key(r.id, p), m = here.distance(from: p.spot)
                switch Near.isNear(m, within: within) {
                case true?:
                    guard k.inside.insert(key).inserted else { continue }
                    if Near.mayFire(r, last: k.fired[r.id]), !hits.contains(where: { $0.0.id == r.id }) {
                        k.fired[r.id] = Date().timeIntervalSince1970
                        var at = p; at.meters = m.rounded()
                        hits.append((r, at))
                    }
                case false?: k.inside.remove(key)
                default: break
                }
            }
        }
        if k != nearKept { nearKept = k }
        // A place that is only part of a rule's condition: the whole is weighed (`look`, `onNear`).
        hits.removeAll { Near.inner($0.0.id) }
        for (r, p) in hits { await fire(r, near: p) }
        if !hits.isEmpty { await flush() }
    }

    /// iOS says the phone came near a place it watches for a rule (Beetle may have been closed), or left it.
    func onNear(_ id: String, entered: Bool) async {
        guard signedIn, let (ruleId, i) = Near.parse(id), var k = nearKept, let list = k.found[ruleId], list.indices.contains(i) else { return }
        let place = list[i], key = Near.key(ruleId, place)
        if !entered {
            if k.inside.remove(key) != nil { nearKept = k }
            await look()
            return
        }
        if Near.inner(ruleId) {
            if k.inside.insert(key).inserted { nearKept = k }
            await look()
            return
        }
        let rule = Near.rules(state.rules).first { $0.id == ruleId }
        if k.inside.insert(key).inserted, let rule, Near.mayFire(rule, last: k.fired[ruleId]) {
            k.fired[ruleId] = Date().timeIntervalSince1970
            nearKept = k
            var at = place
            // How far it is now, when iOS knows where the phone is to within the rule's distance; else the rule's own distance.
            if let l = places.last, l.horizontalAccuracy >= 0, l.horizontalAccuracy <= max(Near.within(rule), 100), Date().timeIntervalSince(l.timestamp) < 60 {
                at.meters = min(l.distance(from: place.spot), Near.within(rule)).rounded()
            } else {
                at.meters = Near.within(rule)
            }
            await fire(rule, near: at)
            await flush()
        } else {
            nearKept = k
        }
        await look()
    }

    // ---------- rules: Bluetooth and Wi-Fi ----------

    var watchesBluetooth: Bool { state.rules.contains { !$0.paused && $0.when.kind == "bluetooth" } }
    var watchesWifi: Bool { state.rules.contains { !$0.paused && $0.when.kind == "wifi" } }

    /// Whenever Beetle is awake (opened, a push, a place, the phone moved): what the phone is
    /// connected to now against what it was last time. iOS wakes no app for a Bluetooth device or a
    /// Wi-Fi network by itself, so these rules fire when Beetle next looks, not always on the moment.
    func look() async {
        guard signedIn else { return }
        await due()
        if watchesNear || nearKept != nil { await nearLook() }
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
        await weigh()
        await flush()
        // The network changed: Beetle hears which one the phone is on now.
        if changed { lastCan = ""; checkIn() }
    }

    // ---------- rules: conditions made of others ----------

    /// The rules worked out here from what the phone knows of itself (Conditions), but for those of
    /// times alone, which iOS keeps (`plan`).
    private var weighed: [Rule] { state.rules.filter { !$0.paused && Conditions.evaluated($0.when) && !Conditions.timed($0.when) } }

    /// What of them holds now, against what held when Beetle last looked: one that began to hold
    /// fires. What holds already as a rule arrives is not news.
    func weigh() async {
        let rules = weighed
        guard signedIn, !rules.isEmpty else { store.removeObject(forKey: "phone_held"); return }
        guard !weighing else { return }
        weighing = true
        defer { weighing = false }
        let facts = await facts(rules)
        let before = store.dictionary(forKey: "phone_held") as? [String: Bool] ?? [:]
        var held: [String: Bool] = [:]
        var fired: [Rule] = []
        for r in rules {
            // Another condition than last time is another rule.
            let key = "\(r.id)|\(r.when.hashed)"
            guard let now = Conditions.holds(r.when, facts) else { held[key] = before[key]; continue }
            held[key] = now
            if now, before[key] == false, r.when.again.map({ gap in When.parse(r.firedAt).map { Date().timeIntervalSince($0) >= gap * 60 } ?? true }) ?? true { fired.append(r) }
        }
        store.set(held, forKey: "phone_held")
        for r in fired { await fire(r, event: "began", near: Near.reached(r, nearKept)) }
        if !fired.isEmpty { await flush() }
    }

    private func facts(_ rules: [Rule]) async -> DeviceFacts {
        let kinds = Set(rules.flatMap { Conditions.leaves($0.when) }.map(\.kind))
        var f = DeviceFacts()
        if kinds.contains("place"), places.level != "off", places.last != nil { f.inside = Set(places.inside(state.places)) }
        if kinds.contains("near"), let k = nearKept {
            for r in Near.rules(rules) { f.near[r.when.key] = k.inside.contains { $0.hasPrefix(r.id + " ") } }
        }
        if kinds.contains("bluetooth") { f.bluetooth = PhoneLinks.bluetoothNow() }
        f.wifiKnown = can.wifi
        if kinds.contains("wifi"), can.wifi { f.wifi = await PhoneLinks.wifiNow() }
        f.battery = PhoneSignals.battery
        f.charging = PhoneSignals.charging
        if kinds.contains("app"), opened("apps") { f.apps = PhoneSignals.installed() }
        if kinds.contains("signal") { f.signals = await PhoneSignals.shared.read(wifi: f.wifi, wifiKnown: can.wifi, sensors: opened("sensors"), apps: opened("apps")) }
        return f
    }

    /// While Beetle is open, times and signals inside a condition are looked at every half minute.
    private func watch() {
        ticking?.cancel()
        guard signedIn, !weighed.isEmpty else { return }
        ticking = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 30_000_000_000)
                if Task.isCancelled { return }
                if Beetle.foreground { await self?.weigh() }
            }
        }
    }

    // ---------- what silicons do with the newer parts ----------

    /// Whether this silicon may use a part here and now: looked at on the phone too, not only at Beetle.
    private func mayUse(_ handle: String?, _ cap: String) -> Bool {
        guard let c = state.caps.first(where: { $0.id == cap }), let s = state.silicons.first(where: { $0.handle == handle }), !(state.devices.first { $0.this }?.off ?? false) else { return false }
        return s.may(c)
    }

    private func perform(_ j: JSON) async {
        let item = InboxItem(j)
        guard mayUse(item.handle, item.part) else {
            await tell(item, state: "refused", error: "They have not allowed you \(PhoneWords.label(item.part)) on this \(PhoneWords.device).")
            return
        }
        // iOS lets an app do some things only while it is open: these wait for a tap.
        if PhoneParts.needsOpen(item.part, item.action), !Beetle.foreground {
            waitingActions = Array((waitingActions.filter { $0.s("id") != item.id } + [j]).suffix(20))
            await tell(item, state: "waiting")
            // (Unless Beetle's push said it a moment ago.)
            await Beetle.notifier.show(item, state: state, of: owner)
            return
        }
        do { await tell(item, state: "done", result: try await PhoneParts.act(item.part, item.action, item.args)) } catch let p as PartProblem {
            await tell(item, state: p.state, error: p.words)
        } catch { await tell(item, state: "failed", error: error.localizedDescription) }
    }

    /// Opened: what waited for that is done now, as long as it still means something.
    func performWaiting() {
        let list = waitingActions
        guard !list.isEmpty else { return }
        waitingActions = []
        Task {
            for j in list {
                Beetle.notifier.cancel(j.s("id"))
                // As long as Beetle waits for each (server/actions.js): a torch or a copy, a quarter of an hour.
                let most: TimeInterval = ["media", "clipboard", "device"].contains(InboxItem(j).part) ? 15 * 60 : 86400
                if When.parse(j.so("at")).map({ Date().timeIntervalSince($0) < most }) ?? true { await perform(j) }
            }
        }
    }

    private func tell(_ item: InboxItem, state: String, result: JSON? = nil, error: String? = nil) async {
        let body = JSON.of(["state": state, "result": result, "error": error])
        _ = try? await Api.settling { try await self.api.post("/api/phone/devices/\(self.prefs.deviceId.enc)/actions/\(item.id.enc)", body) }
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
        guard signedIn else { await Beetle.notifier.plan([], of: owner); planned = []; return }
        let now = Date()
        var want: [(rule: Rule, at: Date)] = []
        var late = false
        for r in state.rules where !r.paused && (r.when.kind == "time" || (Conditions.evaluated(r.when) && Conditions.timed(r.when))) {
            for at in r.when.kind == "time" ? PhoneRules.times(r, after: now, count: r.when.at == nil ? 6 : 1) : Conditions.begins(r.when, after: now, count: r.once ? 1 : 6) where !didFire(r, at) {
                if at > now { want.append((r, at)); continue }
                // Its moment passed while Beetle did not know of it (the phone was off, or the rule
                // just arrived): a reminder up to half an hour late is still worth showing.
                remember(r, at)
                await fire(r, event: Conditions.evaluated(r.when) ? "began" : nil)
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
        }, of: owner)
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
            queue(.of(["id": "ru-\(r.id)-\(Int(at / 60))", "kind": "rule", "at": When.iso(Date(timeIntervalSince1970: at)), "rule": r.id, "event": Conditions.evaluated(r.when) ? "began" : nil]), send: false)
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
    private func fire(_ r: Rule, place: String? = nil, event: String? = nil, device: String? = nil, network: String? = nil, near: NearPlace? = nil) async {
        let title = r.notifyTitle ?? "", text = r.notifyText ?? ""
        if !(title.isBlank && text.isBlank) {
            await Beetle.notifier.notice(id: "rule:\(r.id):\(Self.stamp() / 60_000)", silicon: who(of: r), title: title, text: text, link: nil, chat: r.handle.map { "s:\($0)" }, urgent: true, of: owner)
        }
        let at = Date()
        mark(r, at: at)
        queue(.of(["id": "ru-\(r.id)-\(Self.stamp())", "kind": "rule", "at": When.iso(at), "rule": r.id, "place": place, "event": event, "device": device, "network": network, "near": near?.json]), send: false)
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
        guard !list.isEmpty, signedIn else { return }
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
        guard signedIn else { return }
        fences()
        links.watch(bluetooth: watchesBluetooth)
        places.moves(watchesWifi || watchesBluetooth || watchesNear || !weighed.isEmpty)
        watch()
        Task { await readCan(); await plan(); await look() }
    }

    /// This account signed out: nothing of it stays on the phone. `last`: nobody else is signed in here either.
    func forget(last: Bool) {
        places.fence([], rules: [])
        places.moves(false)
        links.watch(bluetooth: false)
        ticking?.cancel(); ticking = nil
        waitingActions = []
        state = PhoneState()
        shows = nil
        offer = nil; camera = nil; answering = nil; owed = nil; permits = []
        for k in ["phone_setups_done", "phone_events", "phone_plan", "phone_fired", "phone_near", "bluetooth_seen", "wifi_watched", "wifi_seen", "phone_held"] { store.removeObject(forKey: k) }
        lastCan = ""; lastCheckIn = .distantPast; fencesSet = false; nearSet = false
        Task { [owner] in await Beetle.notifier.plan([], of: owner) }
        guard last else { return }
        Config.defaults.removeObject(forKey: "photos_album")
        NotifyKit.forget()
        PhoneLook.cancel()
    }

    /// They sign out themselves: Beetle forgets this phone for that account while it may still be asked.
    func leave() async { _ = try? await api.delete("/api/phone/devices/\(prefs.deviceId.enc)") }
}
