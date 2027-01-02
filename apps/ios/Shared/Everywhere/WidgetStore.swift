import Foundation
#if canImport(WidgetKit)
import WidgetKit
#endif

/// The names WidgetKit knows Beetle's widgets and controls by.
enum BeetleWidgetKind {
    static let ask = "beetle.control.ask"
    static let askVoice = "beetle.control.ask.voice"
    /// Silicon Widget #1, #2 and #3. #1 keeps the name the one silicon widget had, so those already
    /// on a home screen stay.
    static func silicon(_ slot: Int) -> String { slot == 1 ? "beetle.silicon" : "beetle.silicon.\(slot)" }
    static let silicons = WidgetSpot.slots.map(silicon)
    /// Which Silicon Widget a kind is; nil for none.
    static func slot(of kind: String) -> Int? { WidgetSpot.slots.first { silicon($0) == kind } }
    static let all = silicons
}

/// Beetle outside its own screens: what the widgets draw from. The app saves what it last read
/// here (in the app group); a widget draws from that first and asks Beetle itself, with the
/// sign-in it shares with the app, only when that is old. Nothing of a carbon's stays once they
/// sign out.
enum WidgetStore {
    // ---------- what is kept ----------

    /// One limit of one AI account: how much is left, as a battery.
    struct Bar: Hashable, Sendable, Identifiable {
        var name: String
        var label: String
        var left: Int
        var resetAt: String?
        var out = false

        var id: String { "\(name)/\(label)" }

        init(name: String, label: String, left: Int, resetAt: String? = nil, out: Bool = false) {
            self.name = name; self.label = label; self.left = left; self.resetAt = resetAt; self.out = out
        }
        init(_ j: JSON) { name = j.s("name"); label = j.s("label"); left = j.i("left"); resetAt = j.so("resetAt"); out = j.b("out") }
        var json: JSON { .of(["name": name, "label": label, "left": left, "resetAt": resetAt, "out": out]) }

        /// "Claude · 5-hour"
        var line: String {
            var l = label
            for s in [" limit", " Limit"] where l.hasSuffix(s) { l = String(l.dropLast(s.count)) }
            return "\(name) · \(l)"
        }
    }

    struct Usage: Hashable, Sendable {
        var at: Double = 0
        var member = true
        var accounts = 0
        var bars: [Bar] = []

        init(at: Double = 0, member: Bool = true, accounts: Int = 0, bars: [Bar] = []) {
            self.at = at; self.member = member; self.accounts = accounts; self.bars = bars
        }
        init(_ j: JSON) { at = j.d("at") ?? 0; member = j["member"].boolOrNil ?? true; accounts = j.i("accounts"); bars = j.list("bars", Bar.init) }
        var json: JSON { .of(["at": at, "member": member, "accounts": accounts, "bars": JSON.array(bars.map(\.json))]) }

        /// The ones to show first: an account that is signed out, then whatever is nearest its limit.
        var sorted: [Bar] { bars.enumerated().sorted { a, b in
            let l = a.element.out ? -1 : a.element.left, r = b.element.out ? -1 : b.element.left
            return l == r ? a.offset < b.offset : l < r
        }.map(\.element) }
    }

    struct Chat: Hashable, Sendable, Identifiable {
        var key: String
        var title: String
        var accountId: String?
        var uuid: String?
        var pfp: String?
        var kind = "carbon"
        var unread = 0
        var last: String?
        var mine = false
        var at: String?
        var seed: String?
        var state: String?

        var id: String { key }
        var who: Who { Who(id: accountId ?? key, name: title, pfp: pfp, kind: kind, uuid: uuid, seed: seed) }
        var isSilicon: Bool { kind == "silicon" }
        var isGroup: Bool { kind == "group" }
        /// The last words, as the list says them.
        var words: String? {
            guard let last, !last.isBlank else { return nil }
            return mine ? "You: \(last)" : last
        }

        init(key: String, title: String, accountId: String? = nil, uuid: String? = nil, pfp: String? = nil, kind: String = "carbon",
             unread: Int = 0, last: String? = nil, mine: Bool = false, at: String? = nil, seed: String? = nil, state: String? = nil) {
            self.key = key; self.title = title; self.accountId = accountId; self.uuid = uuid; self.pfp = pfp; self.kind = kind
            self.unread = unread; self.last = last; self.mine = mine; self.at = at; self.seed = seed; self.state = state
        }
        init(_ item: RailItem) {
            self.init(key: item.key, title: item.name, accountId: item.accountId, uuid: item.uuid, pfp: item.pfp, kind: item.kind, unread: item.unread,
                      last: item.last?.text, mine: item.last?.mine == true, at: item.last?.at ?? item.at, seed: item.seed, state: item.state)
        }
        init(_ j: JSON) {
            key = j.s("key"); title = j.s("title"); accountId = j.so("id"); uuid = j.so("uuid"); pfp = j.so("pfp"); kind = j.so("kind") ?? "carbon"
            unread = j.i("unread"); last = j.so("last"); mine = j.b("mine"); at = j.so("at"); seed = j.so("seed"); state = j.so("state")
        }
        var json: JSON {
            .of(["key": key, "title": title, "id": accountId, "uuid": uuid, "pfp": pfp, "kind": kind, "unread": unread, "last": last,
                 "mine": mine, "at": at, "seed": seed, "state": state])
        }
    }

    struct Chats: Hashable, Sendable {
        var at: Double = 0
        var items: [Chat] = []
        /// Who answers "Ask": their name, and their chat.
        var ask: String?
        var askKey: String?

        init(at: Double = 0, items: [Chat] = [], ask: String? = nil, askKey: String? = nil) {
            self.at = at; self.items = items; self.ask = ask; self.askKey = askKey
        }
        init(_ j: JSON) { at = j.d("at") ?? 0; items = j.list("items", Chat.init); ask = j.so("ask"); askKey = j.so("askKey") }
        var json: JSON { .of(["at": at, "items": JSON.array(items.map(\.json)), "ask": ask, "askKey": askKey]) }

        var unread: Int { items.reduce(0) { $0 + $1.unread } }
        /// The chat "Ask" opens: the one picked, else the newest silicon.
        var askChat: Chat? { items.first { $0.key == askKey } ?? items.first { $0.isSilicon } }
        var askName: String? { ask ?? askChat?.title }
    }

    struct Made: Hashable, Sendable {
        var at: Double = 0
        var widgets: [SiliconWidget] = []
        /// What each spot on this phone's home screen shows (spot id: widget key), as Beetle last
        /// said; nil when it was never asked (what an app from before spots kept).
        var spots: [String: String]?

        init(at: Double = 0, widgets: [SiliconWidget] = [], spots: [String: String]? = nil) { self.at = at; self.widgets = widgets; self.spots = spots }
        init(_ j: JSON) { at = j.d("at") ?? 0; widgets = j.list("widgets", SiliconWidget.init); spots = j["spots"].object?.compactMapValues { $0.string } }
        var json: JSON { .of(["at": at, "widgets": JSON.array(widgets.map(\.json)), "spots": spots.map { JSON.object($0.mapValues { .string($0) }) }]) }
    }

    private static let chatsFresh = 5.0 * 60_000
    private static let usageFresh = 10.0 * 60_000
    private static let madeFresh = 10.0 * 60_000
    /// How many chats are kept: the large widget shows six, Spotlight and Siri know them all.
    static let kept = 12

    /// Of the account something is done for, or the one in use. (What the widgets themselves keep is under names no two accounts share.)
    private static var prefs: Prefs { Prefs.shared }
    private static var now: Double { Date().timeIntervalSince1970 * 1000 }

    /// Whether anyone is signed in, read afresh (the app may have signed in or out since this process began).
    static var signedIn: Bool { SessionStore.shared.reload() != nil }

    // ---------- the accounts, side by side ----------

    /// The home screen is the phone's, not one account's: widgets of silicons in every account can be on it.
    static func everyMade() -> [(who: Owner, made: Made)] {
        SessionStore.shared.all.compactMap { s in Acting.on(s.owner) { made() }.map { (s.owner, $0) } }
    }

    static func freshEvery(force: Bool = false) async -> [(who: Owner, made: Made)] {
        SessionStore.shared.reload()
        await withTaskGroup(of: Void.self) { g in
            for s in SessionStore.shared.all { let who = s.owner; g.addTask { _ = await Acting.on(who) { await freshMade(force: force) } } }
        }
        return everyMade()
    }

    /// Done as the account whose silicon made this widget.
    static func asOwner(of key: String, _ run: () async -> Void) async {
        SessionStore.shared.reload()
        await Acting.on(everyMade().first { $0.made.widgets.contains { $0.key == key } }?.who, run)
    }

    /// Every account's newest chats, one account after the other.
    static func everyChat() async -> [(who: Owner, chat: Chat)] {
        SessionStore.shared.reload()
        var out: [(Owner, Chat)] = []
        for s in SessionStore.shared.all {
            let who = s.owner
            let items = await Acting.on(who) { () async -> [Chat] in
                if let c = chats(), !c.items.isEmpty { return c.items }
                return await freshChats(force: true)?.items ?? []
            }
            out += items.map { (who, $0) }
        }
        return out
    }

    static func usage() -> Usage? { prefs.widgetUsage.flatMap(JSON.parse).map(Usage.init) }
    static func chats() -> Chats? { prefs.widgetChats.flatMap(JSON.parse).map(Chats.init) }
    static func made() -> Made? { prefs.widgetSilicon.flatMap(JSON.parse).map(Made.init) }

    static func usageOf(_ home: HomeView, member: Bool) -> Usage {
        var bars: [Bar] = []
        for p in home.providers {
            for a in p.accounts {
                let name = p.accounts.count > 1 ? (a.name.isBlank ? p.name : a.name) : p.name
                if !a.connected { bars.append(Bar(name: name, label: "Signed out", left: 0, out: true)); continue }
                for m in a.meters {
                    guard let left = m.leftPct else { continue }
                    bars.append(Bar(name: name, label: m.label ?? "Limit", left: min(100, max(0, left)), resetAt: m.resetAt))
                }
            }
        }
        return Usage(at: now, member: member, accounts: home.providers.reduce(0) { $0 + $1.accounts.count }, bars: bars)
    }

    static func chatsOf(_ items: [RailItem], ask: String?, askKey: String?) -> Chats {
        Chats(at: now, items: items.filter { !$0.key.isBlank }.prefix(kept).map(Chat.init), ask: ask, askKey: askKey)
    }

    // ---------- what the app saves as it goes ----------

    /// Each returns whether what a widget draws changed (so it is drawn again only then).
    @discardableResult
    static func save(_ next: Chats) -> Bool {
        var before = chats(); before?.at = 0
        var same = next; same.at = 0
        prefs.widgetChats = next.json.text
        return before != same
    }

    @discardableResult
    static func save(_ next: Usage) -> Bool {
        var before = usage(); before?.at = 0
        var same = next; same.at = 0
        prefs.widgetUsage = next.json.text
        return before != same
    }

    @discardableResult
    static func save(_ next: Made) -> Bool {
        let before = made()
        prefs.widgetSilicon = next.json.text
        return before?.widgets != next.widgets || before?.spots != next.spots
    }

    /// An account signed out: no widget keeps showing (or remembers) anything of it. `last`: nor is any other signed in.
    static func clear(_ who: Owner?, last: Bool = true) {
        let prefs = Prefs(of: who)
        prefs.widgetChats = nil
        prefs.widgetUsage = nil
        prefs.widgetSilicon = nil
        for k in [eventsKey, spotsKey] { prefs.set(nil, k) }
        if last { for k in [tappedKey, shownKey, turnedKey, "widget_push_token"] { prefs.set(nil, k) } }
        reload()
    }

    static func reload(_ kinds: [String] = BeetleWidgetKind.all) {
        #if canImport(WidgetKit)
        for k in kinds { WidgetCenter.shared.reloadTimelines(ofKind: k) }
        #endif
    }

    /// A message came while Beetle was away (the notification extension calls this): the chats
    /// widget reads the list again the next time it draws, which is now.
    static func messageArrived() {
        if var c = chats() { c.at = 0; prefs.widgetChats = c.json.text }
    }

    // ---------- what a widget about to draw asks for ----------

    static func freshChats(force: Bool = false) async -> Chats? {
        guard signedIn else { return nil }
        let have = chats()
        if !force, let have, now - have.at < chatsFresh { return have }
        guard let j = try? await Api.shared.get("/api/rail") else { return have }
        let items = Rail(j).items
        if items.isEmpty, let have, !have.items.isEmpty, j["items"].arrayOrNil == nil { return have }
        let next = chatsOf(items, ask: prefs.askName, askKey: prefs.askKey)
        save(next)
        return next
    }

    static func freshUsage(force: Bool = false) async -> Usage? {
        guard signedIn else { return nil }
        let have = usage()
        if !force, let have, now - have.at < usageFresh { return have }
        var member = have?.member ?? true
        if let me = try? await Api.shared.get("/api/me") { member = Me(me).member }
        if !member {
            let next = Usage(at: now, member: false)
            save(next)
            return next
        }
        guard let j = try? await Api.shared.get("/api/home") else { return have }
        let next = usageOf(HomeView(j), member: member)
        save(next)
        return next
    }

    static func freshMade(force: Bool = false) async -> Made? {
        guard signedIn else { return nil }
        await flush()
        let have = made()
        if !force, let have, have.spots != nil, now - have.at < madeFresh { return have }
        guard let j = try? await Api.shared.get(prefs.phonePath) else { return have }
        let state = PhoneState(j)
        let next = Made(at: now, widgets: state.widgets, spots: state.spots)
        save(next)
        return next
    }

    // ---------- spots: the Beetle widgets on the home screen ----------

    private static let spotsKey = "widget_spots"

    /// The spots Beetle was last told this phone has.
    static func spots() -> [WidgetSpot] { prefs.string(spotsKey).flatMap(JSON.parse)?.array.compactMap(WidgetSpot.init) ?? [] }

    /// The app counted the widgets on the home screen: these are all of them.
    static func keep(spots all: [WidgetSpot]) { prefs.set(JSON.array(all.sorted { $0.id < $1.id }.map(\.json)).text, spotsKey) }

    /// A widget about to draw is in `spot`, and `placed` are all the spots iOS counts (with no count,
    /// `spot` joins the ones known). When that is not what Beetle last heard (a widget put on the
    /// home screen, set to another widget, or taken off, while the app sleeps), Beetle is told now,
    /// and what it then says every spot shows is kept and given back. For a while after a widget is
    /// resized or set to another, iOS counts it as it was before as well.
    /// (Every account hears of it: each keeps its own count of what its silicons may fill.)
    static func tell(_ spot: WidgetSpot, placed: [WidgetSpot]?) async {
        await withTaskGroup(of: Void.self) { g in
            for s in SessionStore.shared.all { let who = s.owner; g.addTask { _ = await Acting.on(who) { await teller.tell(spot, placed) } } }
        }
    }

    /// One at a time: two widgets drawn together would each tell the same.
    private actor Teller {
        private var last: Task<Made?, Never>?
        func tell(_ spot: WidgetSpot, _ placed: [WidgetSpot]?) async -> Made? {
            let before = last
            let t = Task { () -> Made? in _ = await before?.value; return await WidgetStore.tellNow(spot, placed) }
            last = t
            return await t.value
        }
    }
    private static let teller = Teller()

    private static func tellNow(_ spot: WidgetSpot, _ placed: [WidgetSpot]?) async -> Made? {
        let told = spots()
        var all = placed.flatMap { $0.isEmpty ? nil : $0 } ?? told
        if !all.contains(spot) { all.removeAll { $0.id == spot.id }; all.append(spot) }
        all.sort { $0.id < $1.id }
        guard all != told else { return nil }
        guard let j = try? await Api.shared.put("/api/phone/devices/\(prefs.deviceId.enc)/spots", .of(["spots": JSON.array(all.map(\.json))])), j["spots"].isObject else { return nil }
        keep(spots: all)
        let next = Made(at: now, widgets: j.list("widgets", SiliconWidget.init), spots: (j["spots"].object ?? [:]).compactMapValues { $0.string })
        // What the other spots show may have changed with it: they draw again.
        if save(next) { reload(BeetleWidgetKind.silicons) }
        return next
    }


    // ---------- a carousel's page ----------

    private static let turnedKey = "widget_turned"

    /// How far each carousel was moved by hand (`<widget key>/<pages id>`: pages).
    static func turned() -> [String: Int] { (prefs.string(turnedKey).flatMap(JSON.parse)?.object ?? [:]).compactMapValues { $0.int } }

    /// A carousel moved on (or back) by hand.
    static func turn(_ key: String, _ pages: String, by: Int) {
        taps.lock(); defer { taps.unlock() }
        var all = turned()
        // Only the widgets that are still there keep theirs.
        let keys = Set(everyMade().flatMap(\.made.widgets).map(\.key))
        all = all.filter { k, _ in keys.contains { k.hasPrefix($0 + "/") } }
        all["\(key)/\(pages)"] = ((all["\(key)/\(pages)"] ?? 0) + by) % 40320
        prefs.set(JSON.object(all.mapValues { .number(Double($0)) }).text, turnedKey)
    }

    // ---------- taps that go to the silicon ----------

    private static let tappedKey = "widget_tapped"
    private static let eventsKey = "widget_events"
    /// Two taps in a row run at once: each reads what is kept, changes it and writes it back, one at a time.
    private static let taps = NSLock()
    /// How long a tapped button says "Sent", counted from when the widget first draws it: the home
    /// screen may take seconds to ask for the widget again after a tap.
    static let sentFor = 2.5
    private static let shownKey = "widget_tapped_shown"

    /// A button was tapped: it says "Sent" for a moment, from the next time the widget is drawn.
    static func tap(_ key: String, _ button: String) {
        taps.lock(); defer { taps.unlock() }
        var all = prefs.string(tappedKey).flatMap(JSON.parse)?.object ?? [:]
        var shown = prefs.string(shownKey).flatMap(JSON.parse)?.object ?? [:]
        let t = now
        all = all.filter { t - ($0.value.double ?? 0) < 60_000 }
        all["\(key)/\(button)"] = .number(t)
        shown = shown.filter { all[$0.key] != nil }
        shown["\(key)/\(button)"] = nil
        prefs.set(JSON.object(all).text, tappedKey)
        prefs.set(JSON.object(shown).text, shownKey)
    }

    /// The widget is being drawn at `date`: taps of the last half minute not drawn yet say "Sent" from now.
    static func showTaps(_ date: Date = Date()) {
        taps.lock(); defer { taps.unlock() }
        let t = date.timeIntervalSince1970 * 1000
        let all = prefs.string(tappedKey).flatMap(JSON.parse)?.object ?? [:]
        var shown = prefs.string(shownKey).flatMap(JSON.parse)?.object ?? [:]
        var changed = false
        for (k, at) in all where shown[k] == nil && t - (at.double ?? 0) < 30_000 { shown[k] = .number(t); changed = true }
        if changed { prefs.set(JSON.object(shown).text, shownKey) }
    }

    /// The buttons (`<widget key>/<button id>`) that say "Sent" at `date`.
    static func tapped(at date: Date = Date()) -> Set<String> {
        let t = date.timeIntervalSince1970 * 1000
        let shown = prefs.string(shownKey).flatMap(JSON.parse)?.object ?? [:]
        return Set(shown.filter { let d = t - ($0.value.double ?? 0); return d >= -500 && d < sentFor * 1000 }.keys)
    }

    /// When the last "Sent" goes back to its label, if any shows now.
    static func tappedUntil(_ date: Date = Date()) -> Date? {
        let t = date.timeIntervalSince1970 * 1000
        let shown = prefs.string(shownKey).flatMap(JSON.parse)?.object ?? [:]
        let live = shown.values.compactMap(\.double).filter { t - $0 < sentFor * 1000 }
        return live.max().map { Date(timeIntervalSince1970: $0 / 1000 + sentFor) }
    }

    /// A tick box ticked (or not): the widget shows it at once.
    static func tick(_ key: String, _ row: String, _ checked: Bool) {
        taps.lock(); defer { taps.unlock() }
        guard var m = made() else { return }
        m.widgets = m.widgets.map { w in
            guard w.key == key else { return w }
            var w = WidgetDesign.ticked(w, row, checked)
            w.rows = w.rows.map { r in
                var r = r
                if r.id == row, r.check != nil { r.check = checked }
                return r
            }
            return w
        }
        prefs.widgetSilicon = m.json.text
    }

    /// What happened on a widget, for its silicon to hear (server/phone.js events): kept until Beetle has it.
    static func queue(widget key: String, button: String? = nil, row: String? = nil, checked: Bool? = nil) {
        taps.lock(); defer { taps.unlock() }
        let ms = Int(now)
        let e = JSON.of(["id": button != nil ? "wt-\(ms)-\(button!)" : "wk-\(ms)-\(row ?? "")", "kind": "widget", "at": When.iso(),
                         "widget": key, "button": button, "row": row, "checked": checked])
        var all = prefs.string(eventsKey).flatMap(JSON.parse)?.array ?? []
        all.append(e)
        prefs.set(JSON.array(Array(all.suffix(50))).text, eventsKey)
    }

    static var waiting: Int { prefs.string(eventsKey).flatMap(JSON.parse)?.array.count ?? 0 }

    /// Tells Beetle what waits. True when nothing is left.
    @discardableResult
    static func flush() async -> Bool {
        let all = prefs.string(eventsKey).flatMap(JSON.parse)?.array ?? []
        guard !all.isEmpty else { return true }
        guard SessionStore.shared.current != nil else { prefs.set(nil, eventsKey); return true }
        do {
            try await Api.shared.post("/api/phone/events", .of(["device": prefs.deviceId, "events": JSON.array(all)]))
        } catch let e as ApiError where !e.offline && e.status < 500 {
            // Beetle would not take them (signed out, or it no longer knows them): they are not kept.
        } catch {
            return false
        }
        // Only what was sent goes: a tap during the request stays for the next one.
        let sent = Set(all.map { $0.s("id") })
        return taps.withLock {
            let rest = (prefs.string(eventsKey).flatMap(JSON.parse)?.array ?? []).filter { !sent.contains($0.s("id")) }
            prefs.set(rest.isEmpty ? nil : JSON.array(rest).text, eventsKey)
            return rest.isEmpty
        }
    }
}

/// What a button of a silicon's widget says once it was pressed.
enum WidgetPressed {
    static let words = "Sent"
}
