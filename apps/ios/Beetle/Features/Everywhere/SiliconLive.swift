import SwiftUI
import ActivityKit

/// What silicons keep on the lock screen and the Dynamic Island (`beetle-interface phone live set`):
/// a cab arriving, an order on its way, a countdown. Beetle lists them in the phone's state
/// (`lives`). It starts one by push (the token for that goes up with the phone's registration), or
/// the app does while it is open; either way the activity's own push token goes to Beetle
/// (`PUT /api/phone/lives/<handle>/<id>`), which pushes each change from then on. With every fresh
/// state the app sets them right itself too: so they work without any push while Beetle is open.
@MainActor
enum SiliconLive {
    typealias State = SiliconLiveAttributes.ContentState

    /// One of them, as Beetle lists it.
    struct Item: Hashable, Sendable {
        var key = ""
        var id = ""
        var handle = ""
        var chat = ""
        var silicon: Who?
        var state = State()
        var updatedAt: String?

        init(_ j: JSON) {
            key = j.s("key"); id = j.s("id"); handle = j.s("handle"); chat = j.s("chat")
            silicon = j.opt("silicon", Who.init)
            let tone = j.s("tone")
            state = State(title: j.s("title"), note: j.s("note"), icon: j.s("icon"), tone: tone.isBlank ? "blue" : tone, value: j.s("value"),
                          label: j.s("label"), progress: j.d("progress") ?? -1, progressLabel: j.s("progress_label"), until: j.d("until") ?? 0, ended: j.b("ended"))
            updatedAt = j.so("updated_at")
        }

        /// What never changes about it: whose it is.
        var attributes: SiliconLiveAttributes {
            let who = silicon ?? Who(id: "si:" + handle, name: handle, kind: "silicon")
            return SiliconLiveAttributes(key: key, chat: chat.isBlank ? "s:" + handle : chat, id: who.id, name: who.label,
                                         uuid: who.uuid ?? "", pfp: who.photo ?? "", seed: who.seed ?? "")
        }
    }

    /// The `lives` of a phone state; nil from a Beetle that says nothing of them.
    static func lives(in raw: JSON) -> [Item]? {
        raw["lives"].arrayOrNil.map { $0.map(Item.init).filter { !$0.key.isBlank } }
    }

    static var enabled: Bool { ActivityAuthorizationInfo().areActivitiesEnabled }
    /// The token Beetle starts one with while the app sleeps, as hex.
    static var startToken: String? { Beetle.prefs.string(tokenKey) }

    private static let tokenKey = "live_start_token"
    private static let swipedKey = "live_swiped"
    private static var started = false
    private static var watched: [String: [Task<Void, Never>]] = [:]     // by activity id
    private static var ours: Set<String> = []                           // activities the app ended itself
    private static var tokens: [String: String] = [:]                   // by key: the activity's push token
    private static var told: [String: String] = [:]                     // by key: the token Beetle has
    private static var chain: Task<Void, Never>?

    static func start() {
        guard !started else { return }
        started = true
        // Starting one by push is iOS 17.2's. Before it a silicon's Live Activity comes up when Beetle is next opened.
        if #available(iOS 17.2, *) {
            Task {
                for await data in Activity<SiliconLiveAttributes>.pushToStartTokenUpdates {
                    let hex = data.map { String(format: "%02x", $0) }.joined()
                    guard hex != startToken else { continue }
                    Beetle.prefs.set(hex, tokenKey)
                    AppHooks.signed { Beetle.phones.of($0).checkIn(force: true) }
                }
            }
        }
        // Ones a push started while the app slept (iOS wakes it for this), and ones still up from before.
        Task { for await a in Activity<SiliconLiveAttributes>.activityUpdates { watch(a) } }
        for a in Activity<SiliconLiveAttributes>.activities { watch(a) }
    }

    /// Beetle is on screen again: what silicons made meanwhile shows now.
    static func onForeground() {
        guard enabled else { return }
        AppHooks.signed { who in Task { await Beetle.phones.of(who).sync() } }
    }

    /// A fresh phone state came from Beetle.
    static func adopt(_ raw: JSON, of who: Owner?) {
        guard let lives = lives(in: raw) else { return }
        let before = chain
        chain = Task { await before?.value; await sync(lives, of: who) }
    }

    /// An account signed out: nothing of it stays on the lock screen. `last`: nor is any other signed in.
    static func forget(_ who: Owner, last: Bool) {
        let all = Activity<SiliconLiveAttributes>.activities.filter { last || owner(of: $0.attributes.key) == who }
        for a in all {
            watched.removeValue(forKey: a.id)?.forEach { $0.cancel() }
            tokens[a.attributes.key] = nil; told[a.attributes.key] = nil
        }
        if last { Config.defaults.removeObject(forKey: swipedKey) }
        Task { for a in all { await end(a) } }
    }

    /// The account whose silicon keeps this: a silicon's handle is its own, whichever account knows it. (Beetle starts some by a push,
    /// which doesn't say.)
    private static func owner(of key: String) -> Owner? {
        let signed = Beetle.store.all.map(\.owner), handle = String(key.prefix { $0 != "/" })
        if signed.count < 2 { return signed.first }
        return signed.first { lives(in: Beetle.phones.of($0).state.raw)?.contains { $0.key == key } == true }
            ?? signed.first { who in Beetle.phones.of(who).state.silicons.contains { $0.handle == handle } || Beetle.repos.of(who).item("s:" + handle) != nil }
    }

    // ---------- keeping in step ----------

    private static func running(_ a: Activity<SiliconLiveAttributes>) -> Bool { a.activityState == .active || a.activityState == .stale }

    /// What is on the lock screen, made to match what Beetle lists: changed, started (only while the
    /// app is in front: iOS starts none otherwise), or ended.
    static func sync(_ lives: [Item], of who: Owner?) async {
        let listed = Set(lives.map(\.key))
        var have: [String: Activity<SiliconLiveAttributes>] = [:]
        for a in Activity<SiliconLiveAttributes>.activities where running(a) {
            let key = a.attributes.key
            if demo(key) { continue }
            // Another account's is for that one to say.
            if !listed.contains(key), let whose = owner(of: key), whose != who { continue }
            if !listed.contains(key) || have[key] != nil { await end(a) } else { have[key] = a }
        }
        for item in lives {
            if let a = have[item.key] {
                if a.content.state != item.state { await a.update(ActivityContent(state: item.state, staleDate: nil)) }
                watch(a)
                tell(item.key)
            } else if !item.state.ended, Beetle.foreground, enabled, !swiped(item) {
                if let a = try? Activity.request(attributes: item.attributes, content: ActivityContent(state: item.state, staleDate: nil), pushType: .token) { watch(a) }
            }
        }
    }

    private static func end(_ a: Activity<SiliconLiveAttributes>) async {
        ours.insert(a.id)
        await a.end(nil, dismissalPolicy: .immediate)
    }

    /// Follows one activity: its push token goes to Beetle, and so does the carbon swiping it away.
    private static func watch(_ a: Activity<SiliconLiveAttributes>) {
        guard watched[a.id] == nil, running(a) else { return }
        let key = a.attributes.key
        guard !demo(key) else { return }
        let id = a.id
        let push = Task {
            for await data in a.pushTokenUpdates {
                tokens[key] = data.map { String(format: "%02x", $0) }.joined()
                tell(key)
            }
        }
        let states = Task {
            var was = a.activityState
            for await s in a.activityStateUpdates {
                if s == .dismissed {
                    // Gone while it still ran, and not by Beetle's doing: the carbon swiped it away.
                    if was == .active || was == .stale, !ours.contains(id) { swipedAway(key) }
                    break
                }
                was = s
            }
            watched[id]?.forEach { $0.cancel() }
            watched[id] = nil
            ours.remove(id)
        }
        watched[id] = [push, states]
    }

    /// `/api/phone/lives/<handle>/<id>`, from `<handle>/<id>`.
    static func path(_ key: String) -> String? {
        let parts = key.split(separator: "/", maxSplits: 1).map(String.init)
        guard parts.count == 2, !parts[0].isEmpty, !parts[1].isEmpty else { return nil }
        return "/api/phone/lives/\(parts[0].enc)/\(parts[1].enc)"
    }

    /// Beetle hears the activity's push token (again, if it did not get through before).
    private static func tell(_ key: String) {
        guard let token = tokens[key], told[key] != token, let who = owner(of: key), let path = path(key) else { return }
        Task {
            let body = JSON.of(["device": Beetle.prefs.deviceId, "token": token, "env": WorkingPush.env])
            if (try? await Api.of(who).put(path, body)) != nil, tokens[key] == token { told[key] = token }
        }
    }

    private static func swipedAway(_ key: String) {
        var all = Config.defaults.dictionary(forKey: swipedKey) as? [String: String] ?? [:]
        all[key] = When.iso()
        Config.defaults.set(all, forKey: swipedKey)
        tokens[key] = nil; told[key] = nil
        guard let who = owner(of: key), let path = path(key) else { return }
        Task { _ = try? await Api.of(who).request("DELETE", path, .of(["device": Beetle.prefs.deviceId])) }
    }

    /// The carbon swiped this one away, and its silicon has not changed it since: it stays away.
    private static func swiped(_ item: Item) -> Bool {
        guard let at = (Config.defaults.dictionary(forKey: swipedKey) as? [String: String])?[item.key].flatMap(When.parse) else { return false }
        guard let changed = When.parse(item.updatedAt) else { return true }
        return changed <= at
    }

    private static func demo(_ key: String) -> Bool { key.hasPrefix("demo/") }

    #if DEBUG
    /// For the debug gallery: a made-up cab, moving along by itself.
    static func demoCab() {
        let a = SiliconLiveAttributes(key: "demo/cab", chat: "s:scout", id: "si:scout", name: "Scout", seed: "scout-7")
        let first = State(title: "Cab to the airport", icon: "taxi", tone: "amber", value: "4 min", label: "Arriving at the gate", progress: 0.6, progressLabel: "White Prius · KA 05 4821")
        guard let activity = try? Activity.request(attributes: a, content: ActivityContent(state: first, staleDate: nil), pushType: nil) else { Toast.show("Live Activities are off"); return }
        Task {
            for (value, share) in [("3 min", 0.7), ("2 min", 0.8), ("1 min", 0.92)] {
                try? await Task.sleep(nanoseconds: 6_000_000_000)
                var next = first
                next.value = value; next.progress = share
                await activity.update(ActivityContent(state: next, staleDate: nil))
            }
            try? await Task.sleep(nanoseconds: 6_000_000_000)
            let last = State(title: "Your cab is here", icon: "taxi", tone: "amber", label: "White Prius · KA 05 4821", progress: 1, ended: true)
            await activity.end(ActivityContent(state: last, staleDate: nil), dismissalPolicy: .after(Date().addingTimeInterval(30)))
        }
    }
    #endif
}
