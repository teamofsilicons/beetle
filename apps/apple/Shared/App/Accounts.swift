import SwiftUI

/// The accounts signed in to on this device, and the one Beetle shows now. It is the one place that changes between them, adds
/// one and takes one away; what each has of its own is kept apart by `Each`, `Prefs`, `Drafts` and the folders on disk.
@MainActor
@Observable
final class Accounts {
    static let shared = Accounts()

    /// Whose chats the windows show. They are drawn anew when it changes.
    private(set) var now: Owner? = SessionStore.shared.owner
    /// Every account there is, in the order they were added, and after them those that were signed out from somewhere else.
    private(set) var here: [AccountHere] = []
    /// The organizations one could sign in to, and the invitations.
    private(set) var near: DeviceAccounts?
    /// Beetle has said so since it started.
    private(set) var nearKnown = false
    /// What is said or asked over whatever is open: before signing in to one, or that one ended (AccountAsks.swift).
    var asking: AccountAsk?
    /// Asked before signing out: of the account in use, or of all.
    enum Leaving: Hashable { case one, all }
    var leaving: Leaving?

    /// One that isn't here any more, and why.
    struct Over: Identifiable, Hashable {
        var owner: Owner
        var name: String
        var why: String
        var id: Owner { owner }
        /// They are no longer in that organization: signing in again is no use.
        var left: Bool { why == "removed" || why == "left" }
    }

    /// How loud each account that isn't in use is to be here, as Beetle says it.
    @ObservationIgnored private var loud: [String: String] = [:]
    @ObservationIgnored private var ears: [UUID: AsyncStream<JSON>.Continuation] = [:]
    @ObservationIgnored private var looking = false
    @ObservationIgnored private var lookAgain = false
    @ObservationIgnored private var started = false
    @ObservationIgnored private var warming: Task<Void, Never>?
    @ObservationIgnored private var warmed: Set<Owner> = []

    private var store: SessionStore { .shared }
    private static let kept = "accounts_cache"

    private init() { recall() }

    /// As the app starts, before anything is shown.
    func start() {
        guard !started else { return }
        started = true
        if let first = store.all.first?.owner { Prefs.claim(first) }
        recall()
    }

    /// What was known last time shows at once.
    private func recall() {
        let list = (Config.kept.string(forKey: Self.kept).flatMap(JSON.parse)?.array ?? []).map { AccountHere($0, base: $0.so("base") ?? Config.baseURL) }
        arrange(list)
    }

    /// The accounts are those signed in to here, whatever else is said of them.
    private func arrange(_ said: [AccountHere]) {
        let signed = store.all.map(\.owner)
        var rows = signed.map { o in
            var row = said.first { $0.owner == o } ?? here.first { $0.owner == o } ?? AccountHere(owner: o)
            if row.state == .ended { row.state = .ok; row.why = nil }
            return row
        }
        rows += said.filter { $0.state == .ended && !signed.contains($0.owner) }
        if rows != here { here = rows }
        now = store.signIns.inUse
        keep()
    }

    private func keep() { Config.kept.set(JSON.array(here.map { $0.json.merging(["base": .string($0.owner.base)]) }).text, forKey: Self.kept) }

    // ---------- what is known of them ----------

    var current: AccountHere? { here.first { $0.owner == now } }
    /// Those there is something to see of.
    var rows: [AccountHere] { here.filter { $0.chosen || $0.owner == now } }
    /// Only then is anything of several accounts shown.
    var several: Bool { rows.count { $0.state != .ended } > 1 }
    /// Their individual account, signed in here: organizations are made and joined with it, whichever account is in use.
    var individual: AccountHere? { here.first { !$0.space.organization && $0.state == .ok } }
    func row(_ who: Owner?) -> AccountHere? { here.first { $0.owner == who } }
    func row(named id: String) -> AccountHere? { here.first { $0.owner.accountId == id } }

    /// The name of the account something is for, where that has to be said: with several of them here.
    func says(_ who: Owner?) -> String? { several ? row(who)?.place : nil }

    /// Something waits in another account that isn't muted.
    var elsewhere: Int { here.reduce(0) { $0 + ($1.owner == now || $1.muted || $1.state != .ok ? 0 : $1.unread) } }

    private func change(_ who: Owner, _ how: (inout AccountHere) -> Void) {
        guard let i = here.firstIndex(where: { $0.owner == who }) else { return }
        var row = here[i]
        how(&row)
        if row != here[i] { here[i] = row; keep() }
    }

    /// Beetle said who the account in use is.
    func met(_ me: Me, _ who: Owner?) {
        guard let who, let a = me.account else { return }
        if !here.contains(where: { $0.owner == who }) { arrange(here) }
        change(who) { $0.who = a.who; $0.space = me.space; $0.role = me.org?.role; $0.state = me.org?.state == .blocked ? .blocked : .ok }
    }

    /// How many are unread in the account in use, which its own list counts.
    func counted(_ n: Int, _ who: Owner?) { if let who { change(who) { $0.chats = n } } }

    /// Reads everything Beetle knows of them: the names, what is unread, and which organizations one could add.
    func look() {
        guard now != nil else { return }
        if looking { lookAgain = true; return }
        looking = true
        Task {
            await read()
            looking = false
            if lookAgain { lookAgain = false; look() }
        }
    }

    /// How often Beetle said that something about their accounts is new: a page with a question of theirs that waits asks again then.
    private(set) var heard = 0

    /// The same, for who waits for it.
    func looked() async { if looking { while looking { try? await Task.sleep(for: .milliseconds(60)) } } else { await read() } }

    /// An organization they are in, signed in to here or not, or an invitation to one.
    var hasOrgs: Bool { rows.contains { $0.space.organization } || near?.orgs.isEmpty == false || near?.invites.isEmpty == false }

    private func read() async {
        let api = Api.shared
        guard let j = try? await api.get("/api/device/accounts"), j["accounts"].arrayOrNil != nil, api.signIn != nil else { return }
        let d = DeviceAccounts(j, base: api.base)
        near = d
        nearKnown = true
        renamed(d.accounts)
        var said = d.accounts.filter { $0.state != .ended }
        for i in said.indices where said[i].owner == now { said[i].chats = Beetle.repo.railLoaded ? Beetle.repo.unread : said[i].chats }
        arrange(said + here.filter { $0.state == .ended })
        Beetle.notifier.badge()
        warm()
    }

    /// One that was never shown here is read ahead, one after the other and with nothing waiting for it: the first time it is opened
    /// its chats are there at once, as they are every time after.
    private func warm() {
        guard warming == nil else { return }
        let new = here.filter { $0.state == .ok && $0.owner != now && !warmed.contains($0.owner) && Prefs(of: $0.owner).string("me_cache") == nil }.map(\.owner)
        guard !new.isEmpty else { return }
        warming = Task {
            for who in new {
                try? await Task.sleep(for: .seconds(1))
                guard store.has(who), who != now else { continue }
                warmed.insert(who)
                _ = await Beetle.repos.of(who).load()
            }
            warming = nil
        }
    }

    /// Somebody's id changed (their handle, in an organization): it is the same account, known by its `uuid`. What is kept under the
    /// old id goes on under the new one.
    private func renamed(_ said: [AccountHere]) {
        for a in said where a.state != .ended && !store.has(a.owner) {
            guard let uuid = a.who.uuid?.nilIfBlank, let old = here.first(where: { $0.who.uuid == uuid && $0.owner != a.owner && store.has($0.owner) })?.owner else { continue }
            let shown = old == now
            if shown { AppHooks.leaving() }
            Prefs.rename(old, a.owner)
            Drafts.rename(old, a.owner)
            store.rename(old, a.owner)
            AllOfEach.drop(old)
            ChatModel.forget(old)
            if let i = here.firstIndex(where: { $0.owner == old }) { here[i].owner = a.owner }
            if shown { now = a.owner; AppHooks.arrived() }
        }
    }

    /// Beetle doesn't take a sign-in any more. Where several are here it may only be that its id changed: that is looked at first.
    func refused(_ end: Api.Ended) {
        let who = end.owner
        guard store.has(who) else { return }
        guard end.code == "account_not_here" else { return ended(who, why: "ended") }
        Task {
            await read()
            if store.has(who), here.first(where: { $0.owner == who })?.state != .ok || near?.accounts.contains(where: { $0.owner == who && $0.state == .ok }) != true { ended(who, why: "ended") }
        }
    }

    // ---------- mute ----------

    /// Keeps the account in use quiet: until then, until it is turned on again (`until` nil), or no more. Shown at once.
    func mute(_ on: Bool, until: Date? = nil) {
        guard let who = now else { return }
        let iso = until.map { When.iso($0) }
        Task {
            var calls = true
            guard await Loudness.shared.set(who, { calls = $0.mute?.calls ?? true; $0.mute = on ? .init(until: iso, calls: calls) : nil }), who == now else { return }
            Toast.show(on ? "\(["Muted", AccountWords.until(iso)].compactMap { $0 }.joined(separator: " ")). Messages are only counted\(calls ? ", and calls still ring" : "")." : "You hear from this account again.")
        }
    }

    /// How loud it is to be, as it was chosen here or on another device.
    func told(_ who: Owner, _ r: NotifyRules) {
        let m = r.mute.flatMap { $0.holds() ? $0 : nil }
        change(who) { $0.muted = m != nil; $0.mutedUntil = m?.until }
    }

    // ---------- changing between them ----------

    /// Shows another account: at once, as it was left, and what is new in it a moment later.
    func use(_ who: Owner) {
        guard who != now, store.has(who) else { return }
        Begin.shared.close()
        AppHooks.leaving()
        store.use(who)
        withAnimation(nil) { now = who }
        AppHooks.arrived()
    }

    /// A row was chosen. One that ended somewhere else, or that its organization doesn't let in, says what can be done.
    func choose(_ a: AccountHere) { Counted.control("account.switch"); if a.state == .ok { use(a.owner) } else { asking = .ended(a) } }

    /// The one with this place in the list (⌥⌘1 to ⌥⌘9).
    func choose(at i: Int) { let r = rows; if r.indices.contains(i) { choose(r[i]) } }

    /// Whether its organization lets it in by now.
    func ask(again a: AccountHere) async {
        await read()
        if let now = row(a.owner), now.state == .ok { use(now.owner) } else { Toast.show("\(a.place) still hasn’t allowed it.") }
    }

    /// Their individual sign-in, which only led to an organization so far, becomes a Beetle of its own.
    func startIndividual(_ id: String) {
        guard let who = store.named(id) else { asking = .individual; return }
        let api = Api.of(who)
        Task {
            do {
                _ = try await api.post("/api/me/start", .of(["as": "individual"]))
                look()
                use(who)
            } catch { Toast.show(error.saying) }
        }
    }

    /// Does something in an account: in the one in use right away, in another once that one shows.
    func during(_ who: Owner?, _ run: () -> Void) {
        if let who, who != now { use(who) }
        run()
    }

    /// A link into the app may say which account it is in (`?as=`). One that doesn't, to a chat only another account has, is that one's.
    func turn(to link: URL) {
        guard several else { return }
        if let id = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "as" })?.value {
            during(store.named(id)) {}
        } else if link.host == "chat", let key = link.pathComponents.first(where: { $0 != "/" }), Beetle.repo.item(key) == nil {
            during(store.all.first { Beetle.repos.of($0.owner).item(key) != nil }?.owner) {}
        }
    }

    // ---------- signing in and out ----------

    /// Takes the one-time code Beetle handed back after Silicon Accounts, with this device's secret half. `add`: beside the
    /// accounts there are. Answers the account it was.
    func redeem(code: String, verifier: String, add: Bool) async throws -> Owner? {
        let r = try await Api.shared.post("/api/auth/app/redeem", .of(["code": code, "verifier": verifier]))
        guard let sid = r.so("sid") else { return nil }
        let s = SignIn(base: Config.baseURL, sid: sid, accountId: r["account"].s("id"))
        // Signed in again as somebody else, and nobody asked for a second account: the first one goes, as it always did.
        if !add, let old = store.signIns.inUse, old != s.owner, !several { await signOut(old) }
        let old = store.of(s.owner), again = s.owner == now
        Begin.shared.close()
        if !again, now != nil { AppHooks.leaving() }
        Prefs.claim(s.owner)
        store.save(s)
        arrange(here.filter { $0.state != .ended || $0.owner != s.owner })
        change(s.owner) { $0.who = Who(id: s.accountId, name: r["account"].s("display_name"), pfp: r["account"].so("pfp_url"), kind: r["account"].so("kind"), uuid: r["account"].so("uuid")) }
        // The same account, signed in again: everything open stays as it is, drafts and all, and goes on under the new
        // session. The old one is ended.
        if let old, old.sid != s.sid { let api = Api.of(s.owner); Task { await api.leave(old) } }
        if again {
            _ = await Beetle.repo.load()
            Beetle.repo.stopFeed()
            AppHooks.again()
        } else if old != nil || several { AppHooks.arrived() }
        look()
        return s.owner
    }

    #if DEBUG
    /// Sign-ins that were not redeemed from a code (a development Beetle has none): "sid", or "id=sid,id=sid", the first in use.
    func adopt(_ list: String) {
        let all = list.split(separator: ",").map { one in
            let p = one.split(separator: "=").map(String.init)
            return SignIn(base: Config.baseURL, sid: p.last ?? "", accountId: p.count > 1 ? p[0] : "c:dev")
        }
        for s in all { adopt(s) }
        if let first = all.first, all.count > 1 { adopt(first) }
    }
    func adopt(_ s: SignIn) {
        if Beetle.repo.owner != s.owner || Beetle.repo.signIn != s { Beetle.repo.stopFeed() }
        Prefs.claim(s.owner)
        store.adopt(s)
        arrange(here)
    }
    #endif

    /// Signs an account out on this device. The others stay; the one used before it shows then.
    func signOut(_ who: Owner) async {
        let api = Api.of(who)
        await Acting.on(who) { await AppHooks.goodbye(who) }
        _ = try? await api.post("/api/auth/logout")
        Drafts(of: who).clearAll()
        forget(who)
    }

    /// What "Sign out" does. An individual account that only led to an organization isn't what is left then: another one is, or nobody.
    func leave(_ who: Owner) async {
        await signOut(who)
        guard let left = current, !left.chosen else { return }
        if let next = rows.first(where: { $0.owner != now && $0.state == .ok }) { use(next.owner) } else { await signOutAll() }
    }

    /// Out of its organization: that account is over, here and everywhere. Throws when Beetle says no, and then nothing is changed.
    func leaveOrg(_ who: Owner, typed: String) async throws {
        _ = try await Api.of(who).post("/api/org/leave", .of(["handle": typed]))
        await Acting.on(who) { await AppHooks.goodbye(who) }
        Drafts(of: who).clearAll()
        forget(who)
        look()
        guard let left = current, !left.chosen else { return }
        if let next = rows.first(where: { $0.owner != now && $0.state == .ok }) { use(next.owner) } else { await signOutAll() }
    }

    func signOutAll() async { for s in store.all { await signOut(s.owner) } }

    /// Forgets everything of a sign-in on this device: it ended, or they signed out.
    func forget(_ who: Owner) {
        guard store.has(who) else { return }
        let shown = who == now
        if shown { Beetle.repos.of(who).stopFeed(); AppHooks.leaving() }
        Acting.on(who) { AppHooks.signedOut(who, last: store.all.count == 1) }
        ChatModel.forget(who)
        ChatCache.signOut(who)
        Prefs(of: who).clearForSignOut()
        store.drop(who)
        AllOfEach.drop(who)
        arrange(here.filter { $0.owner != who })
        if shown, now != nil { AppHooks.arrived() }
        if store.all.isEmpty { ChatFiles.clearCache() }
        Beetle.notifier.badge()
    }

    /// Beetle says a sign-in is over that nobody ended here.
    func ended(_ who: Owner, why: String, name: String? = nil) {
        guard store.has(who) else { return }
        // Its organization doesn't allow an app Beetle needs: the sign-in is kept, and all goes on once it does.
        if why == "blocked" {
            change(who) { $0.state = .blocked }
            look()
            if who == now { Task { await Beetle.repos.of(who).loadMe() } }
            return
        }
        let was = row(who), place = name?.nilIfBlank ?? was.map { $0.space.organization ? $0.space.name : $0.who.label } ?? who.accountId
        let alone = !several, shown = who == now
        forget(who)
        let o = Over(owner: who, name: place, why: why)
        // One that can be signed in to again stays in the list, and says so.
        if !o.left, !alone, var row = was { row.state = .ended; row.why = why; row.chats = 0; row.calls = 0; here.append(row); keep() }
        // One that isn't in use says it in its row, when it is looked for.
        if o.left || shown && (!alone || why == "by_admin") { asking = .over(o) }
    }

    /// A row of one that was signed out elsewhere is put away.
    func drop(_ a: AccountHere) { guard a.state == .ended else { return }; here.removeAll { $0.owner == a.owner }; keep() }

    // ---------- what the live feed says ----------

    /// Every event of the feed, for what is there for all accounts (calls): those of another account name it in `for`.
    func events() -> AsyncStream<JSON> {
        AsyncStream { c in
            let id = UUID()
            ears[id] = c
            c.onTermination = { _ in Task { @MainActor in self.ears[id] = nil } }
        }
    }
    func heard(_ ev: JSON) { for e in ears.values { e.yield(ev) } }

    /// What came for accounts that aren't known here yet waits until they have been read.
    @ObservationIgnored private var early = EarlyEvents()
    @ObservationIgnored private var catching: Task<Void, Never>?
    private func knows(_ id: String) -> Bool { store.named(id) != nil }

    /// Everything of the feed that is for another account than the one in use.
    func other(_ ev: JSON, of id: String) {
        guard early.holds(ev, of: id, known: knows) else { beside(ev, of: id); heard(ev); return }
        guard catching == nil else { return }
        catching = Task {
            // Twice: a list that was on its way may be from before.
            for _ in 0..<2 where early.unknown(knows) { await looked() }
            catching = nil
            for e in early.release(knows) { beside(e.ev, of: e.of); heard(e.ev) }
        }
    }

    /// An event for an account that isn't the one in use.
    func beside(_ ev: JSON, of id: String) {
        guard let who = store.named(id) else { return }
        switch ev.type {
        case "rail.unread": change(who) { $0.chats = ev.i("chats"); $0.calls = ev.i("calls") }; Beetle.notifier.badge()
        case "attention": loud[id] = ev.so("how")
        case "account.gone": return ended(who, why: ev.s("why"), name: ev.so("name"))
        case "notify": Loudness.shared.heard(who, ev); look()
        case "accounts": heard += 1; look()
        default: break
        }
        // Its own list goes on, where it was opened since Beetle started.
        Beetle.repos.made(who)?.heardBeside(ev)
        Beetle.notifier.beside(ev, of: who)
    }

    /// Nothing of it is to sound here now.
    func quiet(_ who: Owner) -> Bool { row(who)?.muted == true || row(who)?.quiet == true || (loud[who.accountId].map { $0 != "aloud" } ?? false) }

    /// An event about the accounts themselves, for the one in use.
    func own(_ ev: JSON, of who: Owner?) {
        switch ev.type {
        case "accounts": heard += 1; look()
        case "notify": if let who { Loudness.shared.heard(who, ev) }; look()
        case "account.gone": if let who { ended(who, why: ev.s("why"), name: ev.so("name")) }
        default: break
        }
    }
}
