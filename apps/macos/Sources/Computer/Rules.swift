import AppKit
import Observation

/// What silicons asked to be told of on this Mac, or to show the person, once something holds: a time, the
/// battery, an app, whatever this Mac tells of itself. Worked out here, also with no network.
@MainActor
@Observable
final class Rules {
    @ObservationIgnored private let api = Beetle.api
    @ObservationIgnored private let owner = SessionStore.shared.owner
    @ObservationIgnored private let prefs = Prefs(of: SessionStore.shared.owner)
    /// (Of the Mac these are kept for: ThisMac.swift.)
    @ObservationIgnored var nudged: () -> Void = {}
    @ObservationIgnored var named: (String) -> Who? = { _ in nil }
    private var signedIn: Bool { SessionStore.shared.of(owner) != nil }
    private(set) var all: [Rule] = []

    @ObservationIgnored private var ticking: Task<Void, Never>?
    @ObservationIgnored private var sending = false
    @ObservationIgnored private var facts: () -> DeviceFacts = { DeviceFacts() }

    /// What each held when it was last looked at, by the rule and its very condition.
    private var held: [String: Bool] {
        get { (prefs["rules_held"]?.object ?? [:]).compactMapValues(\.boolOrNil) }
        set { prefs["rules_held"] = newValue.isEmpty ? nil : .object(newValue.mapValues { .bool($0) }) }
    }
    /// What Beetle has not heard yet.
    private var pending: [JSON] {
        get { prefs["rules_events"]?.array ?? [] }
        set { prefs["rules_events"] = newValue.isEmpty ? nil : .array(Array(newValue.suffix(200))) }
    }

    func start(_ facts: @escaping () -> DeviceFacts) {
        self.facts = facts
        guard ticking == nil else { return }
        // As Beetle last had them, until it says again: a time comes with no network too.
        if all.isEmpty { all = (prefs["rules_list"]?.array ?? []).map(Rule.init) }
        ticking = Task { [weak self] in
            while !Task.isCancelled {
                self?.weigh()
                // To the next whole minute, so a time is seen as it comes; half a minute at most for the rest.
                let left = 60 - Date().timeIntervalSince1970.truncatingRemainder(dividingBy: 60)
                try? await Task.sleep(for: .seconds(min(30, left + 0.2)))
            }
        }
    }

    func stop() { ticking?.cancel(); ticking = nil; all = [] }
    func forget() { stop(); held = [:]; pending = []; prefs["rules_list"] = nil }

    /// Beetle's list, only of those this Mac can keep.
    func took(_ list: [JSON]) {
        let kept = list.filter { j in Conditions.leaves(Rule(j).when).allSatisfy { Conditions.kinds.contains($0.kind) } }
        let new = kept.map(Rule.init)
        if new != all { all = new }
        prefs["rules_list"] = kept.isEmpty ? nil : .array(kept)
        if kept.isEmpty { held = [:] }
        weigh()
        Task { await flush() }
    }

    func weigh() {
        guard signedIn, !all.isEmpty else { return }
        let f = facts(), got = Conditions.news(all, f, held: held)
        if got.held != held { held = got.held }
        for r in got.fired { fire(r, f.now) }
        if !got.fired.isEmpty { Task { await flush() } }
    }

    private func fire(_ r: Rule, _ now: Date) {
        let at = Conditions.moment(r, now)
        let stamp = at.map { Int($0.timeIntervalSince1970 / 60) } ?? Int(now.timeIntervalSince1970 * 1000)
        let title = r.notifyTitle?.nilIfBlank, text = r.notifyText?.nilIfBlank
        if prefs.notify, title != nil || text != nil {
            let who = r.who ?? r.handle.flatMap(named)
            Beetle.notifier.say("rule:\(r.id)", title ?? who?.label ?? "Beetle", title == nil ? text ?? "" : text ?? who?.label ?? "", who: who, info: r.handle.map { ["key": "s:\($0)"] } ?? [:], of: owner)
        }
        let iso = When.iso(at ?? now)
        // Marked here at once: Beetle's list may still say otherwise for a moment.
        if r.once { all.removeAll { $0.id == r.id } } else if let i = all.firstIndex(where: { $0.id == r.id }) { all[i].firedAt = iso }
        pending += [.of(["id": "ru-\(r.id)-\(stamp)", "kind": "rule", "at": iso, "rule": r.id, "event": Conditions.evaluated(r.when) ? "began" : nil])]
    }

    /// Something else that happened here for Beetle to hear, in its turn.
    func tell(_ event: JSON) { pending += [event]; Task { await flush() } }

    /// Tells Beetle what fired; what fails for now waits for the next time.
    func flush() async {
        let list = pending
        guard !list.isEmpty, !sending, signedIn else { return }
        sending = true
        defer { sending = false }
        let ids = Set(list.map { $0.s("id") })
        do { try await api.post("/api/phone/events", .of(["device": prefs.deviceId, "events": JSON.array(list)])) } catch {
            guard let e = error as? ApiError, (400...499).contains(e.status), e.status != 401, e.status != 429 else { return }
        }
        pending = pending.filter { !ids.contains($0.s("id")) }
    }

    // ---------- the person's say ----------

    func pause(_ r: Rule, _ on: Bool) {
        if let i = all.firstIndex(where: { $0.id == r.id }) { all[i].paused = on }
        Task { do { _ = try await api.patch("/api/phone/rules/\(r.id.enc)", .of(["paused": on])) } catch { Toast.show(error.saying) }; nudged() }
    }

    func remove(_ r: Rule) {
        all.removeAll { $0.id == r.id }
        Task { do { _ = try await api.delete("/api/phone/rules/\(r.id.enc)") } catch { Toast.show(error.saying) }; nudged() }
    }
}
