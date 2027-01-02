import SwiftUI
import Observation

// Signing an AI account in to the Home, without a screen: what Beetle asks for next, what is given back, and how it
// ends. It happens on the provider's own page; what the carbon brings back differs (a code to enter there, one to
// paste here, or a key). Beetle never sees a password. The same talk as web/home.js and the Mac's ConnectSheet.

@MainActor
@Observable
final class ConnectSteps {
    @ObservationIgnored private let api = Beetle.api
    let provider: Provider
    /// The account it is for: one that is signed in again, else the one Beetle makes.
    private(set) var account: String?
    /// The way chosen, where a provider can be connected in several.
    private(set) var way: ConnectWay?
    private(set) var step: JSON = .null
    /// Why it is over, in words. `again()` is what there is to do.
    private(set) var problem: String?
    /// What was given last was not taken: it can be given again.
    private(set) var refused: String?
    private(set) var busy = false
    private(set) var waiting = ConnectSteps.waits
    /// The account that was connected: it is done.
    private(set) var connected: String?
    var pasted = "" { didSet { refused = nil } }
    var fields: [String: String] = [:] { didSet { refused = nil } }

    @ObservationIgnored private var over = false
    @ObservationIgnored private var run: Task<Void, Never>?
    @ObservationIgnored private var asking = false
    /// The app is behind another: a look that fails then says nothing about the sign-in.
    @ObservationIgnored private var away = false
    private static let waits = "Waiting for approval…"

    init(_ provider: Provider, account: String? = nil) { self.provider = provider; self.account = account }

    enum Kind: Equatable { case choose, starting, code, paste, form, strange(String), failed(String), done }
    var kind: Kind {
        if connected != nil { return .done }
        if let problem { return .failed(problem) }
        if way == nil, !provider.choices.isEmpty, step.isNull { return .choose }
        switch step.s("kind") {
        case "": return .starting
        case "device_code": return .code
        case "oauth": return .paste
        case "form": return .form
        default: return .strange(step.so("title")?.nilIfBlank ?? step.s("kind"))
        }
    }

    /// Whose page it is on, and what the carbon signs in with there.
    var site: String { way?.site ?? provider.by?.nilIfBlank ?? provider.name }
    var yours: String { provider.id == "agy" ? "Google account" : "\(way?.site ?? provider.name) account" }
    /// Only a page that is really on the web is opened.
    var url: URL? { URL(string: step.s("url")).flatMap { $0.scheme == "https" ? $0 : nil } }
    var code: String { step.s("userCode") }
    /// What is pasted is a code the page shows. Otherwise it is the address of a page that doesn't load.
    var codeOnly: Bool { step.b("codeOnly") }
    var asked: [JSON] { step["fields"].array }
    /// What one thing in the form is called: a key by the company it is from.
    func label(_ f: JSON) -> String { way?.method == "api_key" && asked.count == 1 ? way!.label : f.s("label") }
    /// Everything that is needed has been given.
    var ready: Bool {
        kind == .form ? !asked.contains { $0.b("required") && (fields[$0.s("name")] ?? "").isBlank } : !pasted.isBlank
    }

    // ---------- the steps ----------

    func choose(_ w: ConnectWay) { way = w; begin() }

    func begin() {
        if way == nil, !provider.choices.isEmpty { return }
        run?.cancel()
        run = Task { await start() }
    }

    /// After it failed: everything from the start, with the same account.
    func again() {
        problem = nil; step = .null; pasted = ""; fields = [:]
        begin()
    }

    /// Left before it was done: Beetle gives the sign-in up, and the account it made for it.
    func leave() {
        run?.cancel()
        Self.forget()
        guard !over, !step.isNull else { return }
        over = true
        let s = step
        Task { _ = try? await Self.post("cancel", s) }
    }

    func submit() {
        guard !busy, ready else { return }
        busy = true
        let form = kind == .form
        let more: JSON = form ? .of(["fields": JSON.object(fields.mapValues { .string($0.trimmed) })]) : .of(["code": pasted.trimmed])
        Task {
            defer { busy = false }
            do {
                if !took(try await Self.post("submit", step, more)) {
                    refused = form ? "That wasn’t accepted. Check it and try again." : "Not finished yet. Check what you pasted and try again."
                }
            } catch {
                if (error as? ApiError)?.code == "sign_in_over" { fail(error.saying) } else { refused = error.saying }
            }
        }
    }

    /// The app went behind another, or came back: then it looks at once, for most approve while it is away.
    func away(_ is: Bool) {
        away = `is`
        if !away, kind == .code { Task { await look() } }
    }

    private func start() async {
        over = false
        do {
            let s = try await api.post("/api/home/connect", .of(["plugin": provider.plugin, "account": account, "method": way?.method, "slot": way?.slot]))["step"]
            if Task.isCancelled { _ = try? await Self.post("cancel", s); return }
            if let a = s.so("account")?.nilIfBlank { account = a }
            if took(s) { return }
            step = s
            keep()
        } catch { if !Task.isCancelled { fail(error.saying) }; return }
        await watch()
    }

    private func watch() async {
        misses = 0
        while kind == .code, !Task.isCancelled, !over {
            try? await Task.sleep(for: .milliseconds(max(1500, step.i("every"))))
            if Task.isCancelled || over { return }
            await look()
        }
    }

    @ObservationIgnored private var misses = 0
    private func look() async {
        guard !asking, !over, kind == .code else { return }
        asking = true
        defer { asking = false }
        do {
            if took(try await Self.post("poll", step)) { return }
            misses = 0; waiting = Self.waits
        } catch {
            if over || away { return }
            misses += 1
            if misses >= 3 || (error as? ApiError)?.status == 400 { fail(error.saying) } else { waiting = "Connection interrupted. Retrying…" }
        }
    }

    private func took(_ r: JSON) -> Bool {
        guard r.s("kind") == "done" else { return false }
        if r.s("status") == "authenticated" { over = true; Self.forget(); connected = r.so("account")?.nilIfBlank ?? account ?? "" } else { fail(Self.why(r, site)) }
        return true
    }

    private func fail(_ words: String) { over = true; Self.forget(); problem = words }

    /// What a sign-in that didn't go through says: Beetle's own words, else what its status means.
    static func why(_ r: JSON, _ site: String) -> String {
        if let m = r.so("message")?.nilIfBlank { return m }
        let status = r.s("status").lowercased()
        if status.contains("expire") || status.contains("timeout") { return "The time for it ran out. Start again, and \(site) gives you a new one." }
        if status.contains("denied") || status.contains("reject") { return "\(site) turned it down. Start again, and allow access when it asks." }
        if status.contains("cancel") { return "The sign-in was stopped before it was finished." }
        return "That sign-in didn’t go through."
    }

    private static func post(_ action: String, _ step: JSON, _ more: JSON = .object([:])) async throws -> JSON {
        try await Beetle.api.post("/api/home/auth", JSON.of(["action": action, "account": step["account"], "step": step["id"]]).merging(more))
    }

    // ---------- kept while the app is closed ----------

    // A phone may end the app while the carbon is on the provider's page. What was asked is kept for a while (never
    // what was typed), so the same code still counts when they are back.
    private static let name = "connect_step"
    static let lasts: TimeInterval = 15 * 60

    private func keep() {
        guard step.s("kind") != "form", let who = Beetle.repo.me?.account?.id else { return }
        let j = JSON.of(["who": who, "provider": provider.id, "account": account, "step": step, "at": Date().timeIntervalSince1970,
                         "way": way.map { JSON.of(["slot": $0.slot, "method": $0.method, "name": $0.name]) }])
        Beetle.prefs.d.set(j.text, forKey: Self.name)
    }

    static func forget() { Beetle.prefs.d.removeObject(forKey: name) }

    /// The sign-in that was going on when the app was ended, as it was.
    static func left(_ home: HomeView?, now: Date = Date()) -> ConnectSteps? {
        guard let j = Beetle.prefs.d.string(forKey: name).flatMap(JSON.parse), let who = Beetle.repo.me?.account?.id, let home else { return nil }
        guard j.s("who") == who, now.timeIntervalSince1970 - (j.d("at") ?? 0) < lasts, let p = home.providers.first(where: { $0.id == j.s("provider") }) else { forget(); return nil }
        let s = ConnectSteps(p, account: j.so("account"))
        s.way = j.opt("way", ConnectWay.init)
        s.step = j["step"]
        return s
    }

    /// Goes on with one that was kept.
    func resume() {
        run?.cancel()
        run = Task { await look(); await watch() }
    }
}

private extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}
