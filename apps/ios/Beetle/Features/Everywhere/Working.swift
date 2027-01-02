import SwiftUI
import ActivityKit

/// Silicons at work on something the carbon just asked. While Beetle is on screen the chat shows it;
/// as the carbon leaves, a Live Activity takes over (the lock screen, the Dynamic Island): the
/// silicon's face, what it is doing now, its steps, how long it has been at it, and Stop. The app
/// keeps it current from the silicon's own events for as long as iOS lets it run, and Beetle pushes
/// the rest (the activity's push token goes to `PUT /api/phone/live/<key>`).
@MainActor
enum Working {
    struct Wait: Sendable {
        var key: String
        /// The account it was asked in.
        var owner: Owner?
        /// What tells it from the same silicon's work in another account.
        var name: String { NamedChat(key, of: owner).name }
        var title: String
        var who: Who
        var since: Date
    }

    /// One silicon being followed: its activity, and what its turn has done so far.
    private final class Run {
        let wait: Wait
        var activity: Activity<WorkingAttributes>?
        var steps: [Step] = []
        var text = ""
        var follow: Task<Void, Never>?
        var tokens: Task<Void, Never>?
        /// Beetle took the activity's push token: it keeps the activity current once the app sleeps.
        var pushed = false
        var shown: WorkingAttributes.ContentState?
        init(_ wait: Wait) { self.wait = wait }
    }

    /// After this, nobody waits any more: the answer comes as a notification instead.
    static let patience: TimeInterval = 15 * 60
    private static var waits: [String: Wait] = [:]
    private static var runs: [String: Run] = [:]
    private static var started = false
    private static var hold: UIBackgroundTaskIdentifier = .invalid
    private static var holdEnds: Task<Void, Never>?

    static func start() {
        guard !started else { return }
        started = true
        // iOS starts a Live Activity only for an app still in front: so as it leaves, not once it has left.
        NotificationCenter.default.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { _ in
            Task { @MainActor in leaving() }
        }
        // Left over from a run of the app that was closed: nobody follows those any more.
        Task { await endAll(except: []) }
    }

    /// The carbon wrote to a silicon and waits for its answer.
    static func expect(key: String, title: String, who: Who, of owner: Owner?) {
        // (A muted silicon's work is not followed on the lock screen.)
        guard key.hasPrefix("s:"), !Beetle.repos.of(owner).muted(key) else { return }
        let w = Wait(key: key, owner: owner, title: title.isBlank ? who.label : title, who: who, since: Date())
        waits[w.name] = w
    }

    /// The answer came (or the work stopped).
    static func answered(key: String, of owner: Owner?) {
        let name = NamedChat(key, of: owner).name
        waits[name] = nil
        if let run = runs[name] { finish(run, answer: nil, linger: 0) }
    }

    static func pending() -> [Wait] {
        let now = Date()
        waits = waits.filter { now.timeIntervalSince($0.value.since) < patience }
        return waits.values.sorted { $0.since < $1.since }
    }

    static var enabled: Bool { ActivityAuthorizationInfo().areActivitiesEnabled }

    // ---------- leaving and coming back ----------

    private static func leaving() {
        guard enabled else { return }
        for wait in pending() where runs[wait.name] == nil && Beetle.store.has(wait.owner) { begin(wait) }
    }

    /// Beetle left the screen: the work is followed for as long as iOS lets the app run.
    static func onBackground() {
        guard !runs.isEmpty, hold == .invalid else { return }
        hold = UIApplication.shared.beginBackgroundTask(withName: "beetle.working") {
            // iOS calls this on the main thread with moments left, and ends the app if the hold is
            // not given back before it returns: so here and now, not in a task for later.
            MainActor.assumeIsolated { sleeping() }
        }
        // Long enough to hand Beetle the activity's push token and hear the first steps. Never the
        // whole allowance: an app that holds on until iOS runs out of patience is ended, and then
        // nothing shared to it or opened in it starts from where it was.
        holdEnds?.cancel()
        holdEnds = Task {
            try? await Task.sleep(nanoseconds: 20_000_000_000)
            if !Task.isCancelled { sleeping() }
        }
    }

    /// Beetle is on screen again: the chat shows the work, so nothing else needs to.
    static func onForeground() {
        release()
        for run in Array(runs.values) { finish(run, answer: nil, linger: 0, keepWait: true) }
    }

    /// An account signed out: nothing of it stays on the lock screen.
    static func forget(_ who: Owner) {
        waits = waits.filter { $0.value.owner != who }
        for run in Array(runs.values) where run.wait.owner == who { finish(run, answer: nil, linger: 0) }
    }

    /// iOS is about to stop the app. What Beetle keeps current by push stays; what it does not (push
    /// is off, or it would not take the token) would only freeze on the lock screen, so it goes.
    private static func sleeping() {
        for run in Array(runs.values) {
            run.follow?.cancel()
            if !run.pushed { finish(run, answer: nil, linger: 0, keepWait: true) }
        }
        release()
    }

    private static func release() {
        holdEnds?.cancel()
        holdEnds = nil
        guard hold != .invalid else { return }
        UIApplication.shared.endBackgroundTask(hold)
        hold = .invalid
    }

    // ---------- one silicon ----------

    private static func begin(_ wait: Wait) {
        let run = Run(wait)
        let attributes = WorkingAttributes(key: wait.key, title: wait.title, seed: wait.who.creature, photo: wait.who.photo, startedAt: wait.since, account: wait.owner?.accountId, place: Accounts.shared.says(wait.owner))
        let state = WorkingAttributes.ContentState()
        do {
            run.activity = try Activity.request(
                attributes: attributes,
                content: ActivityContent(state: state, staleDate: wait.since.addingTimeInterval(patience + 60)),
                pushType: .token
            )
        } catch {
            // Live Activities are off for Beetle, or iOS has its fill of them: the answer still comes as a notification.
            return
        }
        run.shown = state
        runs[wait.name] = run
        let key = wait.key, owner = wait.owner, api = Api.of(owner)
        run.tokens = Task {
            guard let activity = run.activity else { return }
            for await token in activity.pushTokenUpdates {
                let hex = token.map { String(format: "%02x", $0) }.joined()
                let body = JSON.of(["device": Beetle.prefs.deviceId, "token": hex, "env": WorkingPush.env])
                guard let got = try? await api.put("/api/phone/live/\(key.enc)", body) else { continue }
                // Muted meanwhile (here or on another device): Beetle follows nothing, and the activity ends.
                if got.b("muted") { answered(key: key, of: owner); return }
                run.pushed = true
            }
        }
        run.follow = Task {
            for await ev in api.stream("\(chatPath(key))/events") {
                if Task.isCancelled { break }
                onEvent(run, ev)
            }
        }
    }

    private static func onEvent(_ run: Run, _ ev: JSON) {
        guard runs[run.wait.name] === run, !ChatModel.elsewhere(ev) else { return }
        switch ev.type {
        case "history":
            let since = run.wait.since.addingTimeInterval(-2)
            if let answer = ev.list("entries", Entry.init).last(where: { !$0.mine && $0.bubbly && (When.parse($0.at) ?? .distantPast) > since }) {
                done(run, answer)
                return
            }
            if let live = ev.opt("live", Live.init) {
                run.steps = live.steps
                run.text = live.text
                show(run)
            }
        case "turn.start":
            show(run)
        case "turn.step":
            guard let step = ev.opt("step", Step.init) else { return }
            if let i = run.steps.firstIndex(where: { $0.id == step.id }) { run.steps[i] = step } else { run.steps.append(step) }
            show(run)
        case "turn.text":
            let had = !run.text.isEmpty
            run.text += ev.s("delta")
            if !had { show(run) }
        case "turn.end":
            if let e = ev.opt("entry", Entry.init), e.bubbly { done(run, e) } else { finish(run, answer: nil, linger: 0) }
        case "message":
            // Not one that only changed (a reaction, a pin, an edit): that is no answer.
            if let e = ev.opt("entry", Entry.init), !e.mine, e.bubbly, !e.changed, !ev.b("changed") { done(run, e) }
        default: break
        }
    }

    /// What the activity says of a turn: the step it is on (else that it is writing), and how many are done.
    static func state(steps: [Step], text: String) -> WorkingAttributes.ContentState {
        let step = steps.last { $0.status != "done" } ?? steps.last
        let label: String
        if let step, !step.label.isBlank { label = step.label } else if !text.isBlank { label = "Writing the answer" } else { label = "On your message" }
        let done = steps.filter { $0.status == "done" || $0.id != step?.id }.count
        return WorkingAttributes.ContentState(label: String(label.prefix(80)), steps: steps.count, done: min(done, steps.count))
    }

    private static func show(_ run: Run) {
        let next = state(steps: run.steps, text: run.text)
        guard next != run.shown, let activity = run.activity else { return }
        run.shown = next
        let stale = run.wait.since.addingTimeInterval(patience + 60)
        Task { await activity.update(ActivityContent(state: next, staleDate: stale)) }
    }

    /// The answer: its first words stay on the lock screen for a moment; the chat's own notification says the rest.
    private static func done(_ run: Run, _ e: Entry) {
        let words = e.text.isBlank ? e.label : e.text
        finish(run, answer: String(words.replacingOccurrences(of: "\n", with: " ").prefix(140)), linger: 60)
    }

    private static func finish(_ run: Run, answer: String?, linger: TimeInterval, keepWait: Bool = false) {
        let key = run.wait.key, name = run.wait.name, api = Api.of(run.wait.owner)
        guard runs[name] === run else { return }
        runs[name] = nil
        if !keepWait { waits[name] = nil }
        run.follow?.cancel()
        run.tokens?.cancel()
        let pushed = run.pushed
        let activity = run.activity
        let steps = run.steps.count
        Task {
            if let activity {
                if let answer {
                    let last = WorkingAttributes.ContentState(label: "Answered", steps: steps, done: steps, finished: true, answer: answer)
                    await activity.end(ActivityContent(state: last, staleDate: nil), dismissalPolicy: .after(Date().addingTimeInterval(linger)))
                } else {
                    await activity.end(nil, dismissalPolicy: .immediate)
                }
            }
            if pushed { _ = try? await api.delete("/api/phone/live/\(key.enc)") }
        }
        if runs.isEmpty { release() }
    }

    private static func endAll(except keep: Set<String>) async {
        for a in Activity<WorkingAttributes>.activities where !keep.contains(a.attributes.name) && runs[a.attributes.name]?.activity?.id != a.id {
            await a.end(nil, dismissalPolicy: .immediate)
        }
    }

    #if DEBUG
    /// For the debug gallery: a made-up silicon at work, stepping along by itself.
    static func demo() {
        let wait = Wait(key: "s:scout", owner: nil, title: "Scout", who: Who(id: "si:scout", name: "Scout", kind: "silicon", seed: "scout-7"), since: Date())
        guard let activity = try? Activity.request(
            attributes: WorkingAttributes(key: wait.key, title: wait.title, seed: wait.who.creature, photo: nil, startedAt: wait.since),
            content: ActivityContent(state: WorkingAttributes.ContentState(), staleDate: nil), pushType: nil) else { Toast.show("Live Activities are off"); return }
        let labels = ["Reading your calendar", "Searching flights", "Comparing three fares", "Writing the answer"]
        Task {
            for (i, label) in labels.enumerated() {
                try? await Task.sleep(nanoseconds: 4_000_000_000)
                await activity.update(ActivityContent(state: .init(label: label, steps: i + 1, done: i), staleDate: nil))
            }
            try? await Task.sleep(nanoseconds: 4_000_000_000)
            let last = WorkingAttributes.ContentState(label: "Answered", steps: 4, done: 4, finished: true, answer: "Found three flights under $300. The 8:05 on Friday is the cheapest.")
            await activity.end(ActivityContent(state: last, staleDate: nil), dismissalPolicy: .after(Date().addingTimeInterval(30)))
        }
    }
    #endif
}

/// Which of Apple's push services this build's tokens belong to.
enum WorkingPush {
    /// "development" for a build installed from Xcode, "production" for TestFlight and the App Store.
    static let env: String = {
        guard let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"), let data = try? Data(contentsOf: url) else {
            #if DEBUG
            return "development"
            #else
            return "production"
            #endif
        }
        let text = String(decoding: data, as: UTF8.self)
        guard let at = text.range(of: "<key>aps-environment</key>") else { return "development" }
        return text[at.upperBound...].prefix(60).contains("production") ? "production" : "development"
    }()
}
