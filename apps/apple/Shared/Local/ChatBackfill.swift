import Foundation
import Network

actor ChatBackfill {
    static let shared = ChatBackfill()
    private let path = NWPathMonitor()
    private var online = false
    var unmetered: Bool { online }
    #if os(macOS)
    private var front = true
    #else
    private var front = false
    #endif
    private var owner: Owner?
    private var feed: UUID?
    private var keys = [String]()
    private var done = [String: String]()
    private var dates = [String: String]()
    private var migrated = Set<String>()
    private var worker: Task<Void,Never>?
    private var wait = 1
    private let archive = ChatArchive.shared

    func start() {
        path.pathUpdateHandler = { p in
            let ok = p.status == .satisfied && !p.isExpensive && !p.isConstrained
            Task { await self.update(online: ok) }
        }
        path.start(queue: DispatchQueue(label: "chat.backfill", qos: .utility))
        NotificationCenter.default.addObserver(forName: .NSProcessInfoPowerStateDidChange, object: nil, queue: nil) { _ in
            Task { await self.update() }
        }
    }

    func list(_ items: [RailItem], _ hidden: [RailItem], for who: Owner, feed id: UUID?) async {
        guard who == SessionStore.shared.signIns.inUse else { return }
        if owner != who { done = [:]; migrated = []; owner = who; feed = nil }
        let all = (items + hidden).sorted { ($0.last?.at ?? $0.at ?? "") > ($1.last?.at ?? $1.at ?? "") }
        if id != nil, id == feed {
            for item in all {
                await advance(item.key,to: item.wrote,owner: who)
            }
        }
        feed = id
        keys = all.map(\.key)
        dates = Dictionary(all.map { ($0.key,$0.wrote) }, uniquingKeysWith: { a,_ in a })
        for key in keys where migrated.insert(key).inserted {
            guard owner == who else { return }
            await archive.migrate(key, from: ChatCache.dir, owner: who)
        }
        update()
    }

    private func advance(_ key: String, to date: String, owner who: Owner) async {
        guard let old = dates[key], old != date else { return }
        await archive.advance(key,from: old,to: date,owner: who)
        dates[key] = date
        if done[key] == old { done[key] = date }
    }

    func message(_ key: String, _ event: JSON, owner who: Owner, feed id: UUID?) async {
        await archive.event(key,event,owner: who)
        guard who == owner, let id, id == feed, !event["entry"].b("changed"),
              let date = event["entry"].so("at"), date > (dates[key] ?? "") else { return }
        await advance(key,to: date,owner: who)
    }

    func removed(_ key: String) { keys.removeAll { $0 == key }; done[key] = nil }
    func reset() { done = [:]; update() }
    func stop(_ who: Owner) {
        guard owner == who else { return }
        owner = nil
        keys = []
        worker?.cancel()
    }

    private var allowed: Bool {
        online && front && !ProcessInfo.processInfo.isLowPowerModeEnabled && owner != nil && owner == SessionStore.shared.signIns.inUse
    }

    func update(online ok: Bool? = nil, front active: Bool? = nil) {
        if let ok { online = ok }
        if let active { front = active }
        guard allowed else { worker?.cancel(); return }
        guard worker == nil, !keys.isEmpty else { return }
        worker = Task(priority: .utility) { await run() }
    }

    /// A chat that is all here has its calls here too. They are read once: after that the feed, or the chat when it is opened, tells of more.
    private func calls(_ key: String, _ who: Owner) async {
        guard await Beetle.repos.of(who).features.callLog else { return }
        try? await Task.sleep(for: .seconds(1))
        guard allowed, owner == who, let j = try? await Api.of(who).get(chatPath(key) + "/calls"), owner == who else { return }
        await archive.calls(key,are: j.list("calls",ChatCall.init),from: "",owner: who)
    }

    private func run() async {
        defer {
            worker = nil
            if Task.isCancelled { update() }
        }
        while allowed, let who = owner, !Task.isCancelled {
            var job: (String,String?)?
            for key in keys where done[key] != dates[key] {
                let date = dates[key]
                let token = await archive.frontier(key,checked: date)
                if token == "" {
                    if !(await archive.allCalls(key)) { await calls(key,who) }
                    done[key] = date
                    continue
                }
                job = (key,token)
                break
            }
            guard let (key,token) = job else { return }
            let date = dates[key]
            do {
                try await Task.sleep(for: .seconds(wait))
                guard allowed, owner == who, keys.contains(key) else { continue }
                let revision = await archive.revision(key)
                let route = chatPath(key) + "/chat?peek=1" + (token.map { "&before=" + $0.enc } ?? "")
                let result = try await Api.of(who).get(route)
                guard result["entries"].arrayOrNil != nil else { throw ApiError.unreachable }
                let h = History(result)
                guard allowed, !Task.isCancelled, keys.contains(key), owner == who else { continue }
                await archive.page(key,h.entries,before: token,older: h.older,owner: who,
                                   checked: token == nil ? date : nil,revision: revision)
                wait = 1
            } catch {
                guard !Task.isCancelled else { return }
                if let api = error as? ApiError, [403,404].contains(api.status) {
                    if token != nil { await archive.retry(key,owner: who) }
                    else { removed(key) }
                }
                wait = min(600,max(wait*2,(error as? ApiError)?.status == 429 ? 30 : 2))
            }
        }
    }
}
