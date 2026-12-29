import AppKit
import LocalAuthentication
import Observation

/// Something a silicon would like to do here that waits for a tap.
struct Wish: Identifiable, Equatable {
    let id: String
    let asker: Asker
    let part: Part
    let kind: String
    /// The exact command, or what is meant, in words: all of it, which is what a yes is asked for.
    let whole: String
    /// Where: the folder of a command, the file or folder it is about.
    let folder: String?
    let why: String
    /// Folders it is kept to already, once allowed.
    let folders: [String]?
    let event: JSON
    let came = Date()

    /// The same for lists and the log: a very long one is cut, and says by how much.
    var what: String { Shown.cut(whole, 4000) }
    var isTerminal: Bool { kind == "terminal" }
    /// What a yes means beyond what is shown.
    var after: String? { isTerminal ? "Once it’s open, \(asker.name) types in it without asking again." : nil }
    /// The very same thing, sent once more.
    func same(as w: Wish) -> Bool { asker.id == w.asker.id && kind == w.kind && whole == w.whole && folder == w.folder && event["args"] == w.event["args"] && event.s("shell") == w.event.s("shell") }
    var title: String {
        switch kind {
        case "terminal": return "\(asker.name) would like to open a terminal"
        case "run": return "\(asker.name) would like to run a command"
        case "script.run": return "\(asker.name) would like to run a script"
        case "shortcut.run", "shortcut.list": return "\(asker.name) would like to use Shortcuts"
        case "file.list", "file.read", "file.pull": return "\(asker.name) would like to read this"
        case "file.write", "file.push": return "\(asker.name) would like to write this"
        case "clipboard.read": return "\(asker.name) would like to see what you copied"
        case "clipboard.write": return "\(asker.name) would like to copy something for you"
        case "screenshot": return "\(asker.name) would like a picture of the screen"
        default: return "\(asker.name) would like to use another app"
        }
    }
}

/// A part of this Mac a silicon asked for, as Beetle keeps it until it is answered.
struct PartRequest: Identifiable, Hashable {
    var id: String
    var handle: String
    var who: Asker
    var parts: [Part]
    var why: String
    var says: String
    /// About one thing, of a part that Beetle keeps for this Mac (Installed apps): Beetle asks, and goes on by the answer.
    var permit = false

    init?(permit i: SentItem, _ who: Asker) {
        guard let part = Part(rawValue: i.part) else { return nil }
        id = i.id; handle = who.handle; self.who = who; parts = [part]; why = i.text; says = i.title; permit = true
    }

    init?(_ j: JSON) {
        id = j.s("id"); handle = j.s("handle"); why = j.s("why"); says = j.s("says")
        who = Asker(j["silicon"]); who.handle = handle
        parts = j.strings("caps").compactMap(Part.init)
        guard !id.isEmpty, !parts.isEmpty else { return nil }
    }
}

/// `once` and `no` are about this one thing; the others are a choice for the part, too.
enum Answer { case once, no, always, inFolder, each, deny }

/// This Mac as one of the carbon's computers: what silicons may do on it, what they do now, and what
/// waits for a tap. The carbon chooses for each silicon and each part, here, and is asked until they did; all of
/// it is checked here again whatever Beetle says (Kit/Grants.swift, Kit/Fence.swift).
@MainActor
@Observable
final class ThisMac {
    /// One thing that goes on now, or ended a moment ago.
    @Observable
    final class Row: Identifiable {
        let id: String
        fileprivate(set) var asker: Asker?
        let kind: String
        let name: String
        let what: String
        let began = Date()
        fileprivate(set) var standing = Standing()
        @ObservationIgnored fileprivate(set) var work: Work?
        @ObservationIgnored fileprivate var uplink: Uplink?
        @ObservationIgnored fileprivate var task: Task<Void, Never>?
        /// Raw output, for whoever shows it now.
        @ObservationIgnored var show: ((Int, Data) -> Void)?
        var isTerminal: Bool { kind == "terminal" }
        /// Something is happening, not only a shell that waits.
        var active: Bool { !standing.over && (!isTerminal || standing.busy) }

        /// Beetle shows it as wide as it is here.
        func told(cols: Int, rows: Int) { let up = uplink; Task { await up?.tell(["cols": .number(Double(cols)), "rows": .number(Double(rows))]) } }

        fileprivate init(_ id: String, _ asker: Asker?, kind: String, name: String, what: String) { self.id = id; self.asker = asker; self.kind = kind; self.name = name; self.what = what }
    }

    /// What was allowed and waits for the person to turn on Beetle in System Settings.
    struct Turning: Identifiable {
        let id: String
        let asker: Asker
        let permission: Permission
        let terminal: Bool
        let came = Date()
        /// False while macOS's own question is up.
        var shown: Bool
    }

    struct Silicon: Identifiable, Hashable { var id: String; var handle: String; var name: String; var pfp: String?; var asker: Asker { Asker(id: id, handle: handle, name: name, pfp: pfp) } }

    private(set) var grants = Grants()
    private(set) var rows: [Row] = []
    private(set) var wishes: [Wish] = []
    private var asked: [PartRequest] = []
    private var permits: [PartRequest] = []
    var requests: [PartRequest] { asked + permits }
    private(set) var turning: [Turning] = []
    /// Folders and files the person allowed and macOS refused.
    private(set) var shutOut: [String] = []
    private(set) var silicons: [Silicon] = []
    /// Beetle has this. A Beetle from before it answers 404, and nothing of it is shown.
    private(set) var available = false
    private(set) var online = false
    /// Whether their phones stay quiet while they are at a computer. For the person, on every device; nil from a Beetle that doesn't say.
    private(set) var phoneWaits: Bool?
    /// The wish or request looked at now, over the window.
    var looking: String?
    var phoneAsks: Bool { grants.phoneAsks }

    /// What silicons wait for on this Mac.
    let rules = Rules()
    @ObservationIgnored private let signals = Signals()
    @ObservationIgnored private var stream: Task<Void, Never>?
    @ObservationIgnored private var beat: Task<Void, Never>?
    @ObservationIgnored private var registering: Task<Void, Never>?
    @ObservationIgnored private var early: [String: [JSON]] = [:]
    @ObservationIgnored private var waking: NSObjectProtocol?
    @ObservationIgnored private var target: String?
    @ObservationIgnored private var refused: Set<String> = []
    /// Being looked at whether macOS lets Beetle, and being answered with a choice: neither is begun twice.
    @ObservationIgnored private var letting: Set<String> = []
    @ObservationIgnored private var deciding: Set<String> = []
    /// This Beetle knows `choices`.
    @ObservationIgnored private var choices = false
    /// Until when Beetle may know which apps there are, after a yes for one time.
    @ObservationIgnored private var appsUntil = Date.distantPast
    /// What was allowed here while Beetle could not be told: not asked for twice.
    @ObservationIgnored private var unheard: [String: (wish: Wish, folders: [String]?)] = [:]
    /// Requests put aside here for now; they stay in the list on the computer page.
    @ObservationIgnored private var seen: Set<String> = []

    var runningCount: Int { rows.filter { !$0.standing.over }.count }
    var hasTerminals: Bool { rows.contains { $0.isTerminal } }
    var running: [Row] { rows.filter { !$0.standing.over } }
    static var name: String { Host.current().localizedName ?? "Mac" }

    // ---------- its own places ----------

    nonisolated static let folder: URL = {
        let d = Config.support.appendingPathComponent("computer", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        return d
    }()
    nonisolated static var logs: URL { place.logs }
    private nonisolated static let file = folder.appendingPathComponent("allowed.json")
    private nonisolated static let children = folder.appendingPathComponent("running.json")

    /// What is closed to everything a silicon runs or reads: all of Beetle's own on this Mac.
    nonisolated static let closed: [String] = {
        let id = Bundle.main.bundleIdentifier ?? "com.teamofsilicons.beetle"
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!.appendingPathComponent("Beetle").path
        return Fence.beetle(bundle: Bundle.main.bundlePath, ids: [id, id + ".widgets.mac", Config.group, Config.caches.lastPathComponent], more: [support, Config.support.path])
    }()
    nonisolated static var place: Work.Place {
        .inside(folder, closed: closed, work: URL(fileURLWithPath: Paths.home + "/Library/Caches/com.teamofsilicons.beetle.work" + (Config.realm.isEmpty ? "" : "-" + Config.realm)))
    }
    private nonisolated static let files = FileJobs(closed: closed + [Paths.home + "/Library/Keychains"])

    /// Once someone is signed in: what they allowed here, if the file is as Beetle left it.
    private func recall() {
        guard let d = try? Data(contentsOf: Self.file) else { return }
        if let key = SessionStore.shared.sealing(), let g = Seal.open(d, key: key) { grants = g } else { grants = Grants() }
    }

    private func keep(_ g: Grants) {
        guard g != grants else { return }
        let was = grants
        grants = g
        defer { settle(was) }
        // Not kept, the old one goes too: what was taken back must not be there again.
        guard let key = SessionStore.shared.sealing(), let d = Seal.close(g, key: key), (try? d.write(to: Self.file, options: .atomic)) != nil else { try? FileManager.default.removeItem(at: Self.file); return }
        try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: Self.file.path)
    }

    // ---------- being one of their computers ----------

    var device: String { Beetle.prefs.deviceId }
    private var mine: String { "/api/phone/devices/\(device)" }

    func start() {
        Leash.shared.program = Bundle.main.executablePath
        Proc.helper = Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/BeetleCommands.app")
        Self.endLeftovers()
        signals.changed = { [weak self] in self?.rules.weigh(); self?.tellSoon() }
        signals.start()
        // Not cleared when they sign out: what ends a moment later is still theirs.
        Prefs.shared.d.set(Beetle.repo.signIn?.accountId, forKey: "log_of")
        guard stream == nil else { return }
        recall()
        stream = Task { [weak self] in
            // An older Beetle would take a Mac for a phone: only one that has computers hears of it.
            while !Task.isCancelled {
                do { _ = try await Beetle.api.get("/api/computers"); break } catch let e as ApiError where e.status == 404 { self?.available = false; return } catch { try? await Task.sleep(nanoseconds: 20_000_000_000) }
            }
            guard let self, !Task.isCancelled else { return }
            self.available = true
            self.rules.start { [weak self] in self?.facts() ?? DeviceFacts() }
            while !Task.isCancelled { if await self.register() { break }; try? await Task.sleep(nanoseconds: 10_000_000_000) }
            for await ev in Beetle.api.stream(self.mine + "/jobs/stream") {
                if Task.isCancelled { break }
                self.heard(ev)
                if ev.type == "replaced" { break }
            }
            self.online = false
        }
        beat = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 15 * 60 * 1_000_000_000)
                if Task.isCancelled { break }
                await self?.register()
            }
        }
    }

    func woke() { guard stream != nil else { return }; reconnect(); tellSoon() }

    private func reconnect() { stream?.cancel(); stream = nil; beat?.cancel(); beat = nil; online = false; start() }

    @discardableResult
    private func register() async -> Bool {
        let can = JSON.of(["choices": true, "permits": true, "triggers": true, "terminal": true, "files": true, "clipboard": true, "automation": true, "apps": true, "widgets": true, "control": Apps.trusted, "screen": Apps.seesScreen])
        let p = Signals.power
        let body = JSON.of(["platform": "macos", "name": Self.name, "os": Device.os, "model": Device.model, "app": Config.version, "app_code": Config.build, "tz": TimeZone.current.identifier,
                            "home": Paths.home, "phone_asks": phoneAsks, "can": can, "battery": p.level, "charging": p.charging, "signals": signals.read(apps: tellsApps),
                            "conditions": JSON.array(Conditions.kinds.map { .string($0) })])
        do { took(try await Beetle.api.put(mine, body)); return true } catch { return (error as? ApiError)?.status == 400 }
    }

    /// Which apps there are goes out with everything this Mac tells of itself, so only where nobody has to be asked, or just after a yes.
    private var tellsApps: Bool { !grants.off && (Date() < appsUntil || grants.silicons.values.contains { $0[.apps]?.level == .always }) }

    /// What this Mac knows of itself now, for the rules kept here.
    private func facts() -> DeviceFacts {
        var f = DeviceFacts()
        let p = Signals.power, leaves = rules.all.flatMap { Conditions.leaves($0.when) }
        f.battery = p.level
        f.charging = p.charging
        if leaves.contains(where: { $0.kind == "signal" }) { f.signals = (signals.read(apps: false).object ?? [:]) }
        if tellsApps, leaves.contains(where: { $0.kind == "app" }) {
            let have = Set(Apps.installed().map { $0.lowercased() })
            for l in leaves { if l.kind == "app", let n = l.name?.lowercased() { f.apps[n] = have.contains(n) } }
        }
        return f
    }

    /// Changes are told together, a moment after the last.
    private func tellSoon() {
        guard available, registering == nil else { return }
        registering = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 3_000_000_000)
            if !Task.isCancelled { await self?.register() }
            self?.registering = nil
        }
    }

    /// Something about devices changed on Beetle: a silicon asked, or access was taken back.
    func nudged() { guard available else { return }; Task { await read() } }

    func phone(waits: Bool) {
        let was = phoneWaits
        phoneWaits = waits
        Task { do { try await Beetle.api.put("/api/phone/attention", .of(["phone": waits ? "waits" : "always"])) } catch { phoneWaits = was; Toast.show(error.saying) } }
    }

    private func read() async { if let j = try? await Beetle.api.get("/api/phone?device=\(device.enc)") { took(j) } }

    private func took(_ j: JSON) {
        guard j.isObject else { return }
        Beetle.widgets.took(j)
        phoneWaits = j["attention"].so("phone").map { $0 != "always" }
        let me = j["devices"].array.first { $0.b("this") }
        let new = target == nil
        target = me?.so("id") ?? target
        let all = j["silicons"].array
        silicons = all.map { s in Silicon(id: s.so("uuid")?.nilIfBlank ?? s.s("id"), handle: s.s("handle"), name: s.so("name")?.nilIfBlank ?? s.s("id"), pfp: s.so("pfp")) }
        var g = grants
        choices = all.contains { $0["choices"].isObject }
        g.narrow(by: j)
        if me?.b("off") == true { g.off = true }
        keep(g)
        rules.took(g.off ? [] : j["rules"].array)
        let was = Set(asked.map(\.id))
        asked = j["requests"].array.filter { q in target != nil && q["source"].so("id") == target }.compactMap { PartRequest($0) }
        came(asked, was: was)
        // What waited since before Beetle was open is only for this Mac once it knows itself and the silicons.
        if new, target != nil { Beetle.inbox.look() }
    }

    /// What waits for a yes of the parts Beetle keeps for this Mac: all of it, as its list has it now.
    func asks(_ items: [SentItem]) {
        let was = Set(permits.map(\.id))
        permits = items.compactMap { i in
            guard i.target != nil, i.target == target, Part(rawValue: i.part) == .apps else { return nil }
            return silicons.first { $0.handle == i.handle }.flatMap { PartRequest(permit: i, $0.asker) }
        }
        came(permits, was: was)
    }

    private func came(_ now: [PartRequest], was: Set<String>) {
        for q in now where !was.contains(q.id) && !seen.contains(q.id) {
            seen.insert(q.id)
            if Beetle.foreground, looking == nil { looking = q.id }
            if !Beetle.here.looking {
                let fits = Shown.fits(q.why), first = isFirst(q)
                Beetle.notifier.say("access:\(q.id)", q.says.nilIfBlank ?? "\(q.who.name) would like to \(q.parts.map(\.wish).joined(separator: " and "))", q.why, who: Self.who(q.who), kind: first ? (fits ? Notifier.Kind.access : Notifier.Kind.accessLong) : fits ? Notifier.Kind.job : Notifier.Kind.long, info: ["id": q.id])
            }
        }
        for id in was where !now.contains(where: { $0.id == id }) { Beetle.notifier.take(back: "access:\(id)"); if looking == id { looking = nil } }
    }

    static func who(_ a: Asker) -> Who { Beetle.repo.item("s:\(a.handle)")?.who ?? Who(JSON.of(["id": a.id, "name": a.name, "pfp": a.pfp, "kind": "silicon"])) }

    /// Signing out: Beetle forgets this Mac, and what runs here ends.
    func leave() async {
        stopEverything()
        if available { _ = try? await Beetle.api.delete(mine) }
    }

    func forget() {
        stopEverything()
        for r in running { r.work?.kill() }
        stream?.cancel(); stream = nil; beat?.cancel(); beat = nil; registering?.cancel(); registering = nil
        rules.forget()
        rows = []; wishes = []; asked = []; permits = []; appsUntil = .distantPast; turning = []; shutOut = []; choices = false; silicons = []; available = false; online = false; phoneWaits = nil; looking = nil; target = nil; seen = []; early = [:]
        keep(Grants())
        // Another person signing in on this Mac is another computer to Beetle.
        Prefs.shared.d.removeObject(forKey: "device_id")
    }

    // ---------- what it is told to do ----------

    private func post(_ kind: String, _ id: String) -> Uplink.Post { let path = "\(mine)/\(kind)s/\(id.enc)"; return { try await Api.shared.post(path, $0) } }
    private func say(_ kind: String, _ id: String, _ body: JSON) { let p = post(kind, id); Task { _ = try? await Api.retrying { try await p(body) } } }

    private func heard(_ ev: JSON) {
        let id = ev.s("id")
        let row = rows.first { $0.id == id }
        switch ev.type {
        case "_open": online = true
        case "_disconnected": online = false
        case "resume": online = true; resume(ev)
        case "job": asked(ev, kind: ev.s("kind"))
        case "terminal.open": asked(ev, kind: "terminal")
        case "allowed":
            // Their phone only counts when they said so here.
            guard phoneAsks, let w = wishes.first(where: { $0.id == id }) else { return }
            tapped(w)
        case "terminal.input":
            guard let row, row.work != nil else { if !refused.contains(id) { early[id, default: []].append(ev) }; return }
            type(row, ev)
        case "terminal.size": row?.work?.resize(ev.i("cols"), ev.i("rows"))
        case "cancel", "terminal.close":
            if let w = wishes.first(where: { $0.id == id }) { drop(w) }
            early[id] = nil
            unheard[id] = nil
            refused.insert(id)
            turned(id)
            if let row { row.task?.cancel(); row.work?.stop(); if row.work == nil { over(row) } }
        case "access": nudged()
        default: break
        }
    }

    private func type(_ row: Row, _ ev: JSON) {
        let n = ev.i("n"), text = ev.s("text"), keys = ev.strings("keys")
        row.work?.typeLater(n, text, keys)
    }

    private func resume(_ ev: JSON) {
        var known: [String: JSON] = [:]
        for (kind, list) in [("job", ev["jobs"].array), ("terminal", ev["terminals"].array)] {
            for i in list {
                known[i.s("id")] = i
                if let r = rows.first(where: { $0.id == i.s("id") }) { let up = r.uplink, have = i.i("have"); Task { await up?.resume(have: have) } } else if i.s("state") != "asking" {
                    say(kind, i.s("id"), ["state": "stopped", "error": "Beetle was started again on this Mac."])
                }
            }
        }
        // Stopped, or taken back, while this Mac was away.
        for r in running where r.uplink != nil && known[r.id] == nil { r.task?.cancel(); r.work?.stop(); if r.work == nil { over(r) } }
        wishes.removeAll { known[$0.id] == nil && Date().timeIntervalSince($0.came) > 5 }
        for t in turning where known[t.id] == nil && Date().timeIntervalSince(t.came) > 5 { turned(t.id) }
        unheard = unheard.filter { known[$0.key] != nil }
    }

    /// The part each kind needs, by this Mac's own list: what the event says of it does not count.
    static let parts: [String: Part] = ["terminal": .terminal, "run": .terminal, "screenshot": .screen, "open": .control, "app.list": .control, "app.focus": .control, "app.quit": .control, "window.list": .control, "ui.tree": .control, "ui.act": .control,
                                        "clipboard.read": .clipboard, "clipboard.write": .clipboard, "shortcut.list": .automation, "shortcut.run": .automation, "script.run": .automation,
                                        "file.list": .files, "file.read": .files, "file.write": .files, "file.push": .files, "file.pull": .files]

    private func asked(_ ev: JSON, kind: String) {
        let id = ev.s("id"), path = kind == "terminal" ? "terminal" : "job"
        guard !id.isEmpty, !rows.contains(where: { $0.id == id && !$0.standing.over }), !refused.contains(id) else { return }
        if letting.contains(id) { say(path, id, ["state": "asking"]); return }
        // "phone": they said yes there while this Mac didn't hear it.
        let phoned = phoneAsks && ev.s("approved") == "phone"
        if let w = wishes.first(where: { $0.id == id }) { if phoned { tapped(w) } else { say(path, id, ["state": "asking"]) }; return }
        guard let part = Self.parts[kind] else { say(path, id, ["state": "failed", "error": "This Beetle is too old for that. The person can update it."]); return }
        var who = Asker(ev["silicon"])
        if who.handle.isEmpty { who.handle = silicons.first { $0.id == who.id }?.handle ?? "" }
        let a = ev["args"]
        let folder: String? = part == .terminal ? (kind == "terminal" ? ev.so("cwd") : a.so("cwd"))?.nilIfBlank ?? "~" : part == .files ? a.s("path") : nil
        let real = folder.map(Paths.real)
        var verdict = grants.verdict(who.id, part, folder: real)
        // Beetle's own files, however the path is written: no one is asked about what a yes could not give.
        if part == .files, case .ask = verdict { do { _ = try Self.files.place(a.s("path")) } catch { verdict = .refuse(error.localizedDescription) } }
        let w: (([String]?) -> Wish) = { Wish(id: id, asker: who, part: part, kind: kind, whole: Shown.plain(Self.words(kind, ev)), folder: real, why: ev.s("why"), folders: $0, event: ev) }
        switch verdict {
        case .refuse(let why):
            Log.add(id, who, kind, Shown.cut(Shown.plain(Self.words(kind, ev)), 4000), folder: real, "refused", note: why)
            say(path, id, ["state": "refused", "error": .string(why)])
        case .go(let folders): let wish = w(folders); Task { await go(wish, folders: folders) }
        case .ask(let folders):
            let wish = w(folders)
            // They said yes already: here while Beetle couldn't be told, or on their phone.
            if let yes = unheard.removeValue(forKey: id), yes.wish.same(as: wish) { Task { await go(wish, folders: yes.folders) }; return }
            if phoned { tapped(wish); return }
            wishes.append(wish)
            say(path, id, ["state": "asking"])
            if Beetle.foreground, looking == nil { looking = id }
            if !Beetle.here.looking {
                let all = [wish.whole, wish.folder.map { "In \(Paths.short($0))" }, wish.after].compactMap { $0 }.joined(separator: "\n")
                Beetle.notifier.say("job:\(id)", wish.title, Shown.cut(all, 400), who: Self.who(who), kind: isFirst(wish) ? (Shown.fits(all) ? Notifier.Kind.first : Notifier.Kind.firstLong) : Shown.fits(all) ? Notifier.Kind.job : Notifier.Kind.long, info: ["id": id])
            }
        }
    }

    /// Exactly what would be done.
    static func words(_ kind: String, _ ev: JSON) -> String {
        let a = ev["args"]
        switch kind {
        case "terminal": return "“\(ev.s("name"))”"
        case "run": return a.s("command") + (a.so("stdin")?.nilIfBlank.map { "\n— with this typed into it —\n\($0)" } ?? "")
        case "script.run": return a.s("text")
        case "shortcut.run": return "Run “\(a.s("name"))”" + (a.so("input")?.nilIfBlank.map { " with “\($0)”" } ?? "")
        case "shortcut.list": return "See which Shortcuts there are"
        case "screenshot": return a.so("app").map { "A picture of \($0)" } ?? "A picture of the screen"
        case "open": return "Open \(a.so("url") ?? a.s("app"))"
        case "app.list": return "See which apps are open"
        case "app.focus": return "Bring \(a.s("app")) to the front"
        case "app.quit": return "Quit \(a.s("app"))"
        case "window.list": return "See which windows are open"
        case "ui.tree": return "See what \(a.s("app")) shows"
        case "ui.act": return "\(a.s("action").capitalized) “\(a.s("target"))” in \(a.s("app"))" + (a.so("text")?.nilIfBlank.map { ": \($0)" } ?? "")
        case "clipboard.read": return "Read the clipboard"
        case "clipboard.write": return "Copy “\(a.s("text"))”"
        case "file.list": return "List \(Paths.short(Paths.real(a.s("path"))))"
        case "file.read": return "Read \(Paths.short(Paths.real(a.s("path"))))"
        case "file.write": return "\(a.b("append") ? "Add to" : "Write") \(Paths.short(Paths.real(a.s("path"))))\n\(a.s("text"))"
        case "file.push": return "Save \(a.so("name") ?? "a file") (\(bytes(a.i("size")))) as \(Paths.short(Paths.real(a.s("path"))))"
        case "file.pull": return "Send \(Paths.short(Paths.real(a.s("path"))))"
        default: return kind
        }
    }

    // ---------- the tap ----------

    /// Nothing was chosen for this part yet: the answer is the choice itself.
    func isFirst(_ w: Wish) -> Bool { grants[w.asker.id, w.part] == nil }
    func isFirst(_ q: PartRequest) -> Bool { !q.permit || q.parts.contains { grants[q.who.id, $0] == nil } }

    /// The answer to something that waits. Always is a permission: it asks for the person's fingerprint or password first.
    func decide(_ id: String, _ how: Answer) {
        if let q = permits.first(where: { $0.id == id }) { Task { await answer(permit: q, how) }; return }
        guard let w = wishes.first(where: { $0.id == id }) else { return }
        switch how {
        case .no:
            drop(w)
            Log.add(w.id, w.asker, w.kind, w.what, folder: w.folder, "refused", note: "You said no")
            say(w.isTerminal ? "terminal" : "job", w.id, ["state": "refused"])
        case .once: tapped(w)
        case .deny: deny([w.part], for: w.asker)
        case .always, .inFolder, .each:
            guard deciding.insert(id).inserted else { return }
            Task {
                defer { deciding.remove(id); settle(grants) }
                let was = grants[w.asker.id, w.part]
                let level = how == .always ? Grant(level: .always) : how == .each ? Grant(level: .ask) : Grant(level: .folders, folders: (was?.level == .folders ? was!.folders : []) + [w.folder ?? ""].filter { !$0.isEmpty })
                // It may have been taken back while they were asked who they are.
                guard await allow(w.asker, [w.part: level]), wishes.contains(where: { $0.id == id }) else { return }
                drop(w)
                await go(w, folders: level.level == .folders ? level.folders.map(Paths.real) : nil)
            }
        }
    }

    /// Allowed once, here or on their phone: where it is about is added to the folders it is kept to.
    private func tapped(_ w: Wish) {
        drop(w)
        Task { await go(w, folders: w.folders.map { $0 + [w.folder ?? ""].filter { !$0.isEmpty } }) }
    }

    private func drop(_ w: Wish) {
        wishes.removeAll { $0.id == w.id }
        Beetle.notifier.take(back: "job:\(w.id)")
        if looking == w.id { looking = wishes.first?.id }
    }

    func review(_ id: String?) { looking = id ?? wishes.first?.id ?? requests.first?.id }

    // ---------- macOS's own leave ----------

    /// macOS asks about Beetle, never about a silicon. What it doesn't let Beetle do yet is asked for after the person's
    /// yes and before anything is said to run: macOS may close Beetle for it, and what still waits is handed over again.
    private func macLets(_ w: Wish) async -> TurnOn.End {
        guard let p = Permission.needed(w.kind), letting.insert(w.id).inserted else { return .on }
        defer { letting.remove(w.id); turned(w.id) }
        let path = w.folder ?? ""
        let look = p == .files ? FileLook(path) : nil
        if let look {
            // Known at once, unless macOS asks the person now.
            for _ in 0..<100 where look.answer == nil { try? await Task.sleep(for: .milliseconds(5)) }
            if let e = look.answer, e != EPERM { shutOut.removeAll { $0 == path }; return .on }
        } else if p.on { return .on }
        // Refused without a question: macOS was asked before, and says nothing by itself any more.
        let silent = look?.answer == EPERM
        turning.append(Turning(id: w.id, asker: w.asker, permission: p, terminal: w.isTerminal, shown: silent || look == nil))
        RunningPanel.shared.look()
        _ = try? await Api.retrying { try await self.post(w.isTerminal ? "terminal" : "job", w.id)(["state": "asking"]) }
        let end = await TurnOn.wait(still: { [self] in
            guard turning.contains(where: { $0.id == w.id }), !refused.contains(w.id) else { return false }
            if case .refuse = grants.verdict(w.asker.id, w.part, folder: w.folder) { return false }
            return true
        }, on: { [self] in
            guard let look else { return p.on }
            guard let e = look.answer else { return nil }
            guard e == EPERM else { return true }
            if !shutOut.contains(path) { shutOut.append(path) }
            if let i = turning.firstIndex(where: { $0.id == w.id }), !turning[i].shown { turning[i].shown = true; RunningPanel.shared.look() }
            look.again()
            return false
        }, ask: { [self] in
            // One question for all that waits for the same.
            guard turning.first(where: { $0.permission == p })?.id == w.id else { return }
            if p != .files || silent { p.ask() }
        })
        if end == .on { shutOut.removeAll { $0 == path }; tellSoon() }
        return end
    }

    private func turned(_ id: String) {
        guard turning.contains(where: { $0.id == id }) else { return }
        turning.removeAll { $0.id == id }
        RunningPanel.shared.look()
    }

    /// The person doesn't want to turn it on now.
    func leaveOff(_ id: String) {
        guard let t = turning.first(where: { $0.id == id }) else { return }
        turned(id)
        refused.insert(id)
        say(t.terminal ? "terminal" : "job", id, ["state": "refused"])
    }

    /// Whether macOS still refuses what it refused before. It asks nobody about these again.
    func lookAgain() {
        for p in shutOut { DispatchQueue.global(qos: .userInitiated).async { if FileJobs.reach(p) != EPERM { Task { @MainActor in self.shutOut.removeAll { $0 == p } } } } }
    }

    /// One look at a place on the disk, off the main thread: macOS may keep it waiting for the person.
    @MainActor private final class FileLook {
        private let path: String
        private(set) var answer: Int32?
        init(_ path: String) { self.path = path; again() }
        func again() {
            answer = nil
            DispatchQueue.global(qos: .userInitiated).async { [path] in let e = FileJobs.reach(path); DispatchQueue.main.async { self.answer = e } }
        }
    }

    // ---------- doing it ----------

    /// Said to Beetle first, and done only if it still may be.
    private func go(_ w: Wish, folders: [String]?) async {
        let kind = w.isTerminal ? "terminal" : "job"
        guard !rows.contains(where: { $0.id == w.id && !$0.standing.over }), !letting.contains(w.id) else { return }
        switch await macLets(w) {
        case .on: break
        case .off:
            let why = Permission.needed(w.kind)?.missing(w.folder) ?? ""
            say(kind, w.id, ["state": "failed", "error": .string(why)])
            Log.add(w.id, w.asker, w.kind, w.what, folder: w.folder, "failed", note: why)
            return
        case .gone:
            if case .refuse(let why) = grants.verdict(w.asker.id, w.part, folder: w.folder) { say(kind, w.id, ["state": "refused", "error": .string(why)]) }
            Log.add(w.id, w.asker, w.kind, w.what, folder: w.folder, "stopped", note: "Before it started")
            return
        }
        let row = Row(w.id, w.asker, kind: w.kind, name: w.isTerminal ? w.event.s("name") : w.asker.name, what: w.isTerminal ? w.event.s("name") : w.what)
        if case .refuse = grants.verdict(w.asker.id, w.part, folder: w.folder) { say(kind, w.id, ["state": "refused"]); return }
        rows.removeAll { $0.id == w.id }
        rows.append(row)
        let post = post(kind, w.id)
        var answer: JSON?, heard = false
        for wait in [0, 1, 3, 8] as [UInt64] {
            if wait > 0 { try? await Task.sleep(nanoseconds: wait * 1_000_000_000) }
            do { answer = try await post(["state": .string(w.isTerminal ? "open" : "running")]); heard = true; break } catch let e as ApiError where e.status >= 400 && e.status < 500 { heard = true; break } catch {}
        }
        // Beetle hands it over again once it is back; the yes is kept until then.
        if !heard, !refused.contains(w.id) { unheard[w.id] = (w, folders) }
        guard let answer, answer.b("go"), !refused.contains(w.id) else { rows.removeAll { $0.id == w.id }; return }
        // Taken back, or all turned off, while Beetle was asked.
        if case .refuse(let why) = grants.verdict(w.asker.id, w.part, folder: w.folder) {
            say(kind, w.id, ["state": "stopped"])
            Log.add(w.id, w.asker, w.kind, w.what, folder: w.folder, "stopped", note: why)
            rows.removeAll { $0.id == w.id }
            return
        }
        Log.add(w.id, w.asker, w.kind, w.what, folder: w.folder, "began")
        awake()
        RunningPanel.shared.look()
        let have = answer.i("have")
        if w.isTerminal || w.kind == "run" { begin(w, row, folders: folders, have: have, post: post) } else {
            row.task = Task { [weak self] in
                let up = Uplink(tape: nil, have: have, post: post, stopped: { Task { @MainActor in row.task?.cancel() } })
                row.uplink = up
                do {
                    let got = try await self?.perform(w, up) ?? JSON.null
                    if Task.isCancelled { throw CancellationError() }
                    if got["_text"].string != nil {
                        let text = got.s("_text")
                        await up.end(["state": "done", "seq": 0, "output": .string(text), "exit": .null].filter { $0.key != "exit" })
                    } else { await up.end(["state": "done", "result": got]) }
                    Log.add(w.id, w.asker, w.kind, w.what, folder: w.folder, "done")
                } catch is CancellationError {
                    await up.end(["state": "stopped"]); Log.add(w.id, w.asker, w.kind, w.what, folder: w.folder, "stopped")
                } catch {
                    let no = (error as? Apps.No)?.refused ?? (error as? FileJobs.No)?.refused ?? false
                    let words = (error as? LocalizedError)?.errorDescription ?? (error as? ApiError)?.saying ?? error.localizedDescription
                    await up.end(["state": no ? "refused" : "failed", "error": .string(words)])
                    Log.add(w.id, w.asker, w.kind, w.what, folder: w.folder, no ? "refused" : "failed", note: words)
                }
                self?.over(row)
            }
        }
    }

    private func begin(_ w: Wish, _ row: Row, folders: [String]?, have: Int, post: @escaping Uplink.Post) {
        let ev = w.event, a = ev["args"]
        let plan = Work.Plan(id: w.id, asker: w.asker, name: ev.s("name"), command: w.isTerminal ? nil : a.s("command"), stdin: a.so("stdin"), cwd: w.folder ?? "~", shell: ev.so("shell"),
                             cols: max(20, ev.io("cols") ?? 120), rows: max(5, ev.io("rows") ?? 32), folders: folders, timeout: w.isTerminal ? 0 : ev.i("timeout"), passes: grants.passes)
        do {
            let work = try Work(plan, in: Self.place)
            let up = Uplink(tape: work.tape, have: have, post: post, stopped: { work.stop() })
            attach(row, work, up)
            for x in early.removeValue(forKey: w.id) ?? [] { type(row, x) }
        } catch {
            let words = (error as? LocalizedError)?.errorDescription ?? "It could not be started."
            say(w.isTerminal ? "terminal" : "job", w.id, ["state": w.isTerminal ? "closed" : "failed", "error": .string(words)])
            Log.add(w.id, w.asker, w.kind, w.what, folder: w.folder, "failed", note: words)
            over(row)
        }
    }

    /// Ties a terminal or a command to what is shown of it and what Beetle hears of it.
    private func attach(_ row: Row, _ work: Work, _ up: Uplink?) {
        row.work = work
        row.uplink = up
        let terminal = work.isTerminal
        work.onOutput = { [weak row] at, d in
            Task { await up?.tell() }
            DispatchQueue.main.async { MainActor.assumeIsolated { row?.show?(at, d) } }
        }
        let said = Said()
        work.onChange = { [weak self, weak row] s in
            if s.over {
                var end: [String: JSON] = ["state": .string(terminal ? "closed" : s.error != nil ? (s.error!.isEmpty ? "stopped" : "failed") : s.exit == 0 ? "done" : "failed")]
                if let e = s.exit { end["exit"] = .number(Double(e)) }
                if let e = s.error?.nilIfBlank { end["error"] = .string(e) }
                Task { await up?.end(end) }
            } else if terminal {
                let news = said.news(s)
                if !news.isEmpty { Task { await up?.tell(news) } }
            }
            Task { @MainActor in
                guard let row else { return }
                let was = row.standing
                if was != s { row.standing = s }
                if s.over {
                    Log.add(row.id, row.asker, row.kind, row.what, folder: work.cwd, s.error != nil ? "stopped" : "ended", note: s.error?.nilIfBlank, exit: s.exit.map(Int.init))
                    self?.over(row)
                } else if was.busy != s.busy { self?.awake(); RunningPanel.shared.look() }
                if s.secret && !was.secret && row.asker != nil { self?.secret(row) }
            }
        }
        Self.note(running.compactMap { $0.work?.held })
        awake()
        RunningPanel.shared.look()
    }

    /// What Beetle was told last of a terminal, so only what changed is told.
    private final class Said: @unchecked Sendable {
        private var last = Standing()
        private var first = true
        func news(_ s: Standing) -> [String: JSON] {
            var n: [String: JSON] = [:]
            if s.typed != last.typed { n["input"] = .number(Double(s.typed)) }
            // After something was typed, how it stands is not known again until it settled; then all of it is told.
            let all = first || (s.settled && !last.settled)
            if s.settled {
                if all || s.busy != last.busy { n["busy"] = .bool(s.busy) }
                if all || s.waiting != last.waiting { n["waiting"] = .bool(s.waiting) }
                if all || s.program != last.program { n["program"] = .string(s.program) }
            }
            if all || s.secret != last.secret { n["secret"] = .bool(s.secret) }
            if s.held != last.held { n["held"] = .bool(s.held) }
            if s.cwd != last.cwd { n["cwd"] = .string(s.cwd) }
            var keep = s
            if !s.settled { keep.busy = last.busy; keep.waiting = last.waiting; keep.program = last.program }
            last = keep; first = false
            return n
        }
    }

    /// A program asks for a password: only the person types it, here.
    private func secret(_ row: Row) {
        guard !Beetle.foreground || Beetle.nav.page != .terminals else { return }
        Beetle.notifier.say("secret:\(row.id)", "“\(row.name)” asks for a password", "Only you can type it. \(row.asker?.name ?? "") waits.", who: row.asker.map(Self.who), kind: Notifier.Kind.job + ".look", info: ["terminal": row.id])
    }

    private func over(_ row: Row) {
        row.standing.over = true
        row.task = nil
        Self.note(running.compactMap { $0.work?.held })
        awake()
        RunningPanel.shared.look()
        // A command leaves the list by itself; an ended terminal stays until it is closed.
        if !row.isTerminal { Task { try? await Task.sleep(nanoseconds: 1_500_000_000); rows.removeAll { $0 === row } } }
    }

    private func perform(_ w: Wish, _ up: Uplink) async throws -> JSON {
        let a = w.event["args"], app = a.s("app"), f = Self.files
        // The folder shown is the folder used: a link changed since then leads nowhere.
        func here() throws -> String { let r = try f.place(a.s("path")); guard r == w.folder else { throw FileJobs.No(what: "That path leads elsewhere now.") }; return r }
        switch w.kind {
        case "open":
            if let u = a.so("url") {
                guard let url = URL(string: u), ["http", "https", "mailto"].contains(url.scheme?.lowercased() ?? "") else { throw Apps.No(what: "Only a web address opens this way.") }
                NSWorkspace.shared.open(url)
                return JSON.of(["opened": u])
            }
            return try await Apps.start(app)
        case "app.list": return Apps.list()
        case "app.focus": let x = try Apps.find(app); try Apps.usable(x, act: false); x.activate(); return JSON.of(["app": x.localizedName])
        case "app.quit": let x = try Apps.find(app); try Apps.usable(x, act: false); guard x.terminate() else { throw Apps.No(what: "\(app) would not quit.") }; return JSON.of(["app": x.localizedName])
        case "window.list": return try Apps.windows(a.so("app"))
        case "ui.tree": return ["_text": .string(try Apps.tree(app))]
        case "ui.act": return try Apps.act(app, target: a.s("target"), action: a.so("action") ?? "press", words: a.so("text"))
        case "screenshot":
            let p = try await Apps.picture(app: a.so("app"), display: a.io("display"))
            try await send(p.data, as: a.s("file"))
            return JSON.of(["width": p.width, "height": p.height])
        case "clipboard.read": do { return JSON.of(["text": try Copied.text()]) } catch { throw Apps.No(what: error.localizedDescription, refused: true) }
        case "clipboard.write": Board.copy(a.s("text")); return JSON.of(["copied": true])
        case "shortcut.list": return .array(try await tool("/usr/bin/shortcuts", ["list"], w).split(separator: "\n").map { .string(String($0)) })
        case "shortcut.run":
            var args = ["run", a.s("name")]
            if let i = a.so("input")?.nilIfBlank {
                let file = FileManager.default.temporaryDirectory.appendingPathComponent("shortcut-\(UUID().uuidString).txt")
                try i.write(to: file, atomically: true, encoding: .utf8)
                args += ["--input-path", file.path]
            }
            return JSON.of(["ran": a.s("name"), "text": try await tool("/usr/bin/shortcuts", args, w)])
        case "script.run":
            let lang = a.s("language") == "javascript" ? ["-l", "JavaScript"] : []
            return JSON.of(["text": try await tool("/usr/bin/osascript", lang + ["-e", a.s("text")], w)])
        case "file.list": _ = try here(); let p = a.s("path"), all = a.b("all"); return try await Task.detached { try f.list(p, all: all) }.value
        case "file.read": _ = try here(); let p = a.s("path"), from = a.i("from"), n = min(1 << 20, max(1, a.io("length") ?? 1 << 18)); return try await Task.detached { try f.read(p, from: from, length: n) }.value
        case "file.write": let r = try here(), t = a.s("text"), more = a.b("append"); return try await Task.detached { try f.write(r, text: t, append: more) }.value
        case "file.push": return try await push(try here(), a, up)
        case "file.pull": return try await pull(try here(), a.s("file"), up)
        default: throw Apps.No(what: "This Beetle is too old for that.")
        }
    }

    /// Shortcuts and scripts: inside the fence too. Commands come of them only where commands are free, and
    /// files are written only where files (or commands) are: elsewhere the person is asked, by `terminal` and `files`.
    private func tool(_ path: String, _ args: [String], _ w: Wish) async throws -> String {
        let script = w.kind == "script.run", work = Paths.real(NSTemporaryDirectory()) + "/beetle-script-\(UUID().uuidString)"
        let terminal = grants[w.asker.id, .terminal], files = grants[w.asker.id, .files], commands = terminal?.level == .always
        var fence = Fence(closed: Self.closed, folders: nil, work: work)
        fence.mayAutomate = true
        if script, !commands, files?.level != .always { fence.folders = files?.level == .folders ? files!.folders.map(Paths.real) : [] }
        try FileManager.default.createDirectory(atPath: work, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        defer { try? FileManager.default.removeItem(atPath: work) }
        var env = Vars.clean(ProcessInfo.processInfo.environment, passing: [])
        env["TMPDIR"] = work + "/"
        let profile = fence.profile(tool: path, commands: commands, opens: !script, but: Bundle.main.bundleIdentifier)
        // Answered for by itself: what macOS lets Beetle do (press keys, see the screen) is not a script's.
        let (said, code) = try await Proc.whole([Fence.runner, "-p", profile, path] + args, env: env, cwd: work, mark: fence.mark, seconds: max(1, w.event.io("timeout") ?? 600))
        if Task.isCancelled { throw CancellationError() }
        let text = String(decoding: said.suffix(200_000), as: UTF8.self).trimmingCharacters(in: .newlines)
        if code != 0, script, !commands, w.event["args"].s("text").range(of: "do\\s*shell\\s*script", options: [.regularExpression, .caseInsensitive]) != nil { throw Apps.No(what: "A script starts no commands on this Mac. Use “beetle-interface computer run” for them: the person may say yes to each.", refused: true) }
        guard code == 0 else { throw Apps.No(what: String(text.suffix(1000)).trimmingCharacters(in: .whitespacesAndNewlines).nilIfBlank ?? "It ended with \(code).") }
        return text
    }

    // ---------- files on their way ----------

    private func send(_ d: Data, as file: String) async throws { _ = try await Api.shared.raw("PUT", "\(mine)/files/\(file.enc)?at=0&total=\(d.count)", d) }

    private func pull(_ path: String, _ file: String, _ up: Uplink) async throws -> JSON {
        var dir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: path, isDirectory: &dir) else { throw FileJobs.No(what: "There is no \(Paths.short(path)).") }
        if dir.boolValue { throw FileJobs.No(what: "That is a folder. Pack it first: tar czf …") }
        let h = try Self.files.open(path, O_RDONLY)
        let total = Self.files.size(h)
        var have = 0, failures = 0
        repeat {
            try Task.checkCancellation()
            try h.seek(toOffset: UInt64(have))
            let part = try h.read(upToCount: min(4 << 20, total - have)) ?? Data()
            if part.isEmpty && have < total { throw FileJobs.No(what: "The file changed while it was being sent.") }
            do {
                have = try await Api.shared.raw("PUT", "\(mine)/files/\(file.enc)?at=\(have)&total=\(total)", part).i("have")
                failures = 0
            } catch let e as ApiError where e.offline && failures < 20 { failures += 1; try await Task.sleep(nanoseconds: UInt64(min(30, 1 << min(failures, 5))) * 1_000_000_000) }
            await up.tell(["progress": JSON.of(["done": have, "total": total])])
        } while have < total
        return JSON.of(["path": path, "size": total])
    }

    private func push(_ path: String, _ a: JSON, _ up: Uplink) async throws -> JSON {
        var to = path, dir: ObjCBool = false
        if FileManager.default.fileExists(atPath: to, isDirectory: &dir), dir.boolValue { to = try Self.files.place(to + "/" + ((a.so("name") ?? "file") as NSString).lastPathComponent) }
        // Whatever was allowed was the folder or the file shown: a name that leads out of it does not count.
        guard to == path || Paths.inside(to, [path]) else { throw FileJobs.No(what: "That path leads elsewhere.") }
        let size = a.i("size"), part = to + ".\(UUID().uuidString.prefix(6)).part"
        let h = try Self.files.open(part, O_WRONLY | O_CREAT | O_EXCL, make: true)
        var ok = false
        defer { if !ok { try? FileManager.default.removeItem(atPath: part) } }
        var have = 0, failures = 0
        while have < size {
            try Task.checkCancellation()
            do {
                have = try await Api.shared.download("\(mine)/files/\(a.s("file").enc)?from=\(have)", into: h, have: have) { done in Task { await up.tell(["progress": JSON.of(["done": done, "total": size])]) } }
                failures = 0
            } catch let e as ApiError where e.offline && failures < 20 { failures += 1; have = Int((try? h.seekToEnd()) ?? UInt64(have)); try await Task.sleep(nanoseconds: UInt64(min(30, 1 << min(failures, 5))) * 1_000_000_000) }
        }
        try h.close()
        guard rename(part, to) == 0 else { throw FileJobs.No(what: "\(Paths.short(to)): \(String(cString: strerror(errno))).") }
        ok = true
        return JSON.of(["path": to, "size": size])
    }

    // ---------- the person's own ----------

    /// A terminal the person opens here themself. It is inside the same fence, so it can be handed to a silicon.
    func openTerminal(in folder: String? = nil) {
        let id = "m_\(UUID().uuidString.lowercased().prefix(12))"
        let n = rows.filter { $0.isTerminal && $0.asker == nil }.count + 1
        let row = Row(id, nil, kind: "terminal", name: n == 1 ? "Terminal" : "Terminal \(n)", what: "Your terminal")
        do {
            let w = try Work(.init(id: id, asker: nil, name: row.name, command: nil, cwd: folder ?? "~", passes: grants.passes), in: Self.place)
            rows.append(row)
            attach(row, w, nil)
        } catch { Toast.show((error as? LocalizedError)?.errorDescription ?? error.saying) }
    }

    /// Theirs from now on: it reads what was printed so far and may type.
    func hand(_ row: Row, to s: Silicon) async {
        guard let w = row.work, row.asker == nil, grants.allows(s.id, .terminal) else { return }
        do {
            let j = try await Beetle.api.post(mine + "/terminals", JSON.of(["silicon": s.handle, "name": row.name, "cwd": w.standing.cwd, "cols": w.cols, "rows": w.rows]))
            let id = j.s("id")
            guard !id.isEmpty else { return }
            let next = Row(id, s.asker, kind: "terminal", name: row.name, what: row.name)
            next.standing = w.standing
            if let i = rows.firstIndex(where: { $0 === row }) { rows[i] = next }
            attach(next, w, Uplink(tape: w.tape, have: j.i("have"), post: post("terminal", id), stopped: { w.stop() }))
            Log.add(id, s.asker, "terminal", row.name, folder: w.standing.cwd, "handed over")
            await next.uplink?.tell(["busy": .bool(w.standing.busy)])
        } catch { Toast.show(error.saying) }
    }

    func close(_ row: Row) { if row.standing.over { rows.removeAll { $0 === row } } else { stop(row) } }
    func stop(_ row: Row) {
        row.task?.cancel(); row.work?.stop()
        // Beetle was asked whether it may start and has not answered yet: it never does.
        guard row.work == nil, row.task == nil, !row.standing.over else { return }
        refused.insert(row.id)
        unheard[row.id] = nil
        say(row.isTerminal ? "terminal" : "job", row.id, ["state": "stopped"])
        Log.add(row.id, row.asker, row.kind, row.what, folder: nil, "stopped", note: "Before it started")
        over(row)
    }

    /// Whatever silicons have going here ends, and what waits is refused. The person's own terminals stay.
    func stopEverything() {
        for w in wishes { drop(w); say(w.isTerminal ? "terminal" : "job", w.id, ["state": "refused"]) }
        for t in turning { leaveOff(t.id) }
        for r in running where r.asker != nil { stop(r) }
    }

    /// Nothing outlives the app: what still runs is ended before it goes.
    func quit() { for r in running { r.task?.cancel(); r.work?.kill() } }

    // ---------- allowing ----------

    /// The person's choice for one part, from the computer page.
    func choose(_ part: Part, _ g: Grant, for who: Asker) {
        if g.level == .deny { deny([part], for: who) } else { Task { if await allow(who, [part: g]) { Permission.offer(for: part) } } }
    }

    /// The answer to what a silicon asked for, for all of it.
    func answer(_ q: PartRequest, _ g: Grant) async -> Bool {
        if q.permit { return await answer(permit: q, g.level == .always ? .always : g.level == .ask ? .each : .deny) }
        if g.level == .deny { deny(q.parts, for: q.who, request: q.id); return true }
        return await allow(q.who, Dictionary(q.parts.map { ($0, g) }, uniquingKeysWith: { a, _ in a }), request: q.id)
    }

    /// The answer to one thing Beetle asks about, and the choice that comes with it. Which apps there are is told just before a yes, not sooner.
    @discardableResult
    func answer(permit q: PartRequest, _ how: Answer) async -> Bool {
        guard let part = q.parts.first, permits.contains(where: { $0.id == q.id }), deciding.insert(q.id).inserted else { return false }
        defer { deciding.remove(q.id) }
        let (word, level): (String, Level?)
        switch how {
        case .once: (word, level) = ("once", nil)
        case .no: (word, level) = ("no", nil)
        case .each: (word, level) = ("each", .ask)
        case .always, .inFolder: (word, level) = ("always", .always)
        case .deny: (word, level) = ("deny", .deny)
        }
        if level == .always { guard await Self.itsYou("let \(q.who.name) \(part.wish) on this Mac") else { return false } }
        func chosen() { if let level { var g = grants; g[q.who.id, part] = Grant(level: level); keep(g) } }
        // A no holds here whether Beetle can be told or not.
        if level == .deny { chosen() }
        if !["no", "deny"].contains(word) { appsUntil = Date().addingTimeInterval(660); await register() }
        do {
            let j = try await Beetle.api.post("/api/phone/permits/\(q.id.enc)", JSON.of(["answer": word, "from": device]))
            chosen()
            gone(q)
            took(j)
            return true
        } catch {
            // Answered somewhere else, or taken back.
            if (error as? ApiError)?.status == 404 { gone(q); nudged(); return true }
            Toast.show(error.saying)
            return false
        }
    }

    private func gone(_ q: PartRequest) {
        permits.removeAll { $0.id == q.id }
        if looking == q.id { looking = nil }
        Beetle.notifier.take(back: "access:\(q.id)")
    }

    /// Here, by the person: with their fingerprint or password for all that then goes on without them. Beetle hears of it first, since a silicon's asks come through it.
    func allow(_ who: Asker, _ parts: [Part: Grant], request: String? = nil) async -> Bool {
        if parts.values.contains(where: { $0.level != .ask }) { guard await Self.itsYou("let \(who.name) \(parts.keys.sorted { $0.rawValue < $1.rawValue }.map(\.wish).joined(separator: " and ")) on this Mac") else { return false } }
        let handle = who.handle.nilIfBlank ?? silicons.first { $0.id == who.id }?.handle ?? ""
        do {
            let j: JSON
            if let request, let g = parts.values.first {
                j = try await Beetle.api.post("/api/phone/requests/\(request.enc)", Grant.answered(Array(parts.keys), g, choices: choices).merging(["from": .string(device)]))
            } else { j = try await Beetle.api.put("/api/phone/access/silicons/\(handle.enc)", Grant.told(parts, choices: choices).merging(["from": .string(device)])) }
            var g = grants
            for (p, v) in parts { g[who.id, p] = v }
            keep(g)
            took(j)
            if parts[.apps] != nil { tellSoon() }
            offerLogin()
            return true
        } catch { Toast.show(error.saying); return false }
    }

    /// Taken away here at once, whether Beetle can be told or not.
    private func deny(_ parts: [Part], for who: Asker, request: String? = nil) {
        var g = grants
        for p in parts { g[who.id, p] = Grant(level: .deny) }
        keep(g)
        if let request { if looking == request { looking = nil }; Beetle.notifier.take(back: "access:\(request)") }
        if parts.contains(.apps) { tellSoon() }
        let handle = who.handle.nilIfBlank ?? silicons.first { $0.id == who.id }?.handle ?? "", from = JSON.of(["from": device])
        let body = request == nil ? Grant.told(Dictionary(parts.map { ($0, Grant(level: .deny)) }, uniquingKeysWith: { a, _ in a }), choices: choices) : Grant.answered(parts, Grant(level: .deny), choices: choices)
        Task {
            do {
                if let request { took(try await Beetle.api.post("/api/phone/requests/\(request.enc)", body.merging(from))) } else { took(try await Beetle.api.put("/api/phone/access/silicons/\(handle.enc)", body.merging(from))) }
            } catch { Toast.show("It is off here. \(error.saying)") }
        }
    }

    /// Everything off in one press; on again asks who it is.
    func setOff(_ off: Bool) {
        Task {
            if !off { guard await Self.itsYou("turn on what silicons may do on this Mac") else { return } }
            var g = grants
            g.off = off
            if off { keep(g); stopEverything() }
            guard let target else { if !off { keep(g) }; return }
            do {
                let j = try await Beetle.api.put("/api/phone/access/devices/\(target.enc)", .of(["on": !off, "from": device]))
                keep(g)
                took(j)
            } catch { Toast.show(off ? "Everything is off here. \(error.saying)" : error.saying) }
        }
    }

    func setPhoneAsks(_ on: Bool) {
        Task {
            if on { guard await Self.itsYou("let your phone answer for this Mac") else { return } }
            var g = grants
            g.phoneAsks = on
            keep(g)
            await register()
        }
    }

    func setPasses(_ names: [String]) {
        Task {
            if !Set(names).subtracting(grants.passes).isEmpty { guard await Self.itsYou("give commands \(names.filter { !grants.passes.contains($0) }.joined(separator: ", "))") else { return } }
            var g = grants
            g.passes = names
            keep(g)
        }
    }

    /// After a choice changed: what is no longer allowed ends, and what waited for a tap goes on or is refused.
    private func settle(_ was: Grants) {
        for r in running {
            guard let a = r.asker, let p = Self.parts[r.kind] else { continue }
            if case .refuse = grants.verdict(a.id, p) { stop(r) } else if was[a.id, p] != nil, grants[a.id, p] == nil { stop(r) }
        }
        for w in wishes where !deciding.contains(w.id) {
            switch grants.verdict(w.asker.id, w.part, folder: w.folder) {
            case .ask: break
            case .go(let folders): drop(w); Task { await go(w, folders: folders) }
            case .refuse(let why):
                drop(w)
                Log.add(w.id, w.asker, w.kind, w.what, folder: w.folder, "refused", note: why)
                say(w.isTerminal ? "terminal" : "job", w.id, ["state": "refused", "error": .string(why)])
            }
        }
    }

    /// Touch ID, a watch, or the Mac's password, asked for by the system. A Mac with neither can't ask.
    static func itsYou(_ why: String) async -> Bool {
        let c = LAContext()
        var e: NSError?
        guard c.canEvaluatePolicy(.deviceOwnerAuthentication, error: &e) else { return true }
        return (try? await c.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: why)) ?? false
    }

    private func offerLogin() {
        guard !LoginItem.on, Prefs.shared.d.bool(forKey: "login_offered") != true else { return }
        Prefs.shared.d.set(true, forKey: "login_offered")
        Toast.show("Silicons reach this Mac while Beetle is open.", label: "Open at login") { LoginItem.set(true) }
    }

    // ---------- while something runs ----------

    /// The Mac stays awake while a command runs, and only then. (The screen may still turn off.)
    private func awake() {
        let on = running.contains { $0.asker != nil && $0.active }
        if on, waking == nil { waking = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .idleSystemSleepDisabled], reason: "A silicon is running something") } else if !on, let w = waking { ProcessInfo.processInfo.endActivity(w); waking = nil }
    }

    /// The processes started here, so that a Beetle that was cut off finds and ends them when it starts again.
    private nonisolated static func note(_ held: [Leash.Held]) {
        try? JSON.array(held.map { .string($0.text) }).data.write(to: children, options: .atomic)
    }
    private static var cleaned = false
    private static func endLeftovers() {
        guard !cleaned else { return }
        cleaned = true
        guard let list = (try? Data(contentsOf: children)).flatMap(JSON.parse)?.array else { return }
        note([])
        let left = list.compactMap { Leash.Held(Substring($0.string ?? "")) }
        Task.detached { Leash.end(left) }
    }
}

/// What happened here, on this Mac only: who asked for what, where, and how it ended. The full output of each is beside it.
enum Log {
    struct Line: Identifiable, Hashable {
        var id: String; var at: Date; var asker: String; var askerId: String; var kind: String; var what: String; var folder: String?; var how: String; var note: String?; var exit: Int?
        var output: URL { ThisMac.logs.appendingPathComponent("\(id).txt") }
    }
    private static let file = ThisMac.folder.appendingPathComponent("log.jsonl")
    private static let q = DispatchQueue(label: "beetle.log")
    static let changed = Notification.Name("beetle.log.changed")
    /// Whose silicons it was: the next person to sign in on this Mac doesn't see it.
    private static var of: String { Prefs.shared.d.string(forKey: "log_of") ?? "" }

    static func add(_ id: String, _ who: Asker?, _ kind: String, _ what: String, folder: String?, _ how: String, note: String? = nil, exit: Int? = nil) {
        let j = JSON.of(["id": id, "at": Date().timeIntervalSince1970, "asker": who?.name ?? "You", "asker_id": who?.id ?? "", "kind": kind, "what": String(what.prefix(20000)), "folder": folder, "how": how, "note": note, "exit": exit, "of": of])
        q.async {
            if !FileManager.default.fileExists(atPath: file.path) { FileManager.default.createFile(atPath: file.path, contents: nil, attributes: [.posixPermissions: 0o600]) }
            if let h = try? FileHandle(forWritingTo: file) { _ = try? h.seekToEnd(); try? h.write(contentsOf: j.data + Data("\n".utf8)); try? h.close() }
            DispatchQueue.main.async { NotificationCenter.default.post(name: changed, object: nil) }
        }
    }

    /// Newest first, each thing once, as it stands last.
    static func read(_ most: Int = 300) async -> [Line] {
        let mine = of
        return await withCheckedContinuation { c in
            q.async {
                var out: [String: Line] = [:], order: [String] = []
                for l in ((try? String(contentsOf: file, encoding: .utf8)) ?? "").split(separator: "\n").suffix(4000) {
                    guard let j = JSON.parse(String(l)), j.s("of") == mine else { continue }
                    let id = j.s("id")
                    if out[id] == nil { order.append(id); out[id] = Line(id: id, at: Date(timeIntervalSince1970: j.d("at") ?? 0), asker: j.s("asker"), askerId: j.s("asker_id"), kind: j.s("kind"), what: j.s("what"), folder: j.so("folder"), how: j.s("how"), note: j.so("note"), exit: j.io("exit")) }
                    else { out[id]!.how = j.s("how"); out[id]!.note = j.so("note") ?? out[id]!.note; out[id]!.exit = j.io("exit") ?? out[id]!.exit }
                }
                // Begun by a Beetle that was cut off before it could say how it ended: it ended with it.
                let since = Proc.began(getpid()) ?? 0
                for (id, l) in out where l.how == "began" && l.at.timeIntervalSince1970 < since { out[id]!.how = "stopped"; out[id]!.note = l.note ?? "Beetle was closed" }
                c.resume(returning: order.reversed().prefix(most).compactMap { out[$0] })
            }
        }
    }

    /// Only their own: what another person's silicons did here stays theirs.
    static func clear() {
        let mine = of
        q.async {
            var keep: [Substring] = [], gone = Set<String>()
            for l in ((try? String(contentsOf: file, encoding: .utf8)) ?? "").split(separator: "\n") {
                if let j = JSON.parse(String(l)), j.s("of") != mine { keep.append(l) } else if let id = JSON.parse(String(l))?.so("id") { gone.insert(id) }
            }
            if keep.isEmpty { try? FileManager.default.removeItem(at: file); try? FileManager.default.removeItem(at: ThisMac.logs) } else {
                try? Data((keep.joined(separator: "\n") + "\n").utf8).write(to: file, options: .atomic)
                try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
                for id in gone { try? FileManager.default.removeItem(at: ThisMac.logs.appendingPathComponent("\(id).txt")) }
            }
            DispatchQueue.main.async { NotificationCenter.default.post(name: changed, object: nil) }
        }
    }
}
