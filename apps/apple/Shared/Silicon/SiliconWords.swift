import SwiftUI

// A silicon in words, and what every page of its settings does with a change.

/// The words for a silicon's parts, the web's own.
enum SiliconWords {
    static let states = ["running": "Running", "starting": "Starting", "paused": "Paused", "stopped": "Stopped", "crashed": "Stopped unexpectedly"]
    static func state(_ s: String?) -> String { states[s ?? "stopped"] ?? (s ?? "Stopped") }

    /// What each mind of a Classic silicon does, for people who have never heard the word "isi".
    static let minds: [String: (String, String)] = [
        "intuit": ("Talks with you", "Reads every message and answers. Quick by default."),
        "advisor": ("Thinks things through", "Called in for hard questions and plans. Careful by default."),
        "worker": ("Does the work", "Runs tasks from start to end: files, code, the web."),
        "main": ("Its one mind", "Talks with you and does the work."),
    ]
    static func mind(_ name: String) -> (String, String) { minds[name] ?? (name, "One of this silicon’s minds.") }

    static let kinds = ["fast": "Fast", "code": "Good at code", "research": "Careful and thorough", "design": "Good at design",
                        "economy": "Cheapest that does the job", "open-weight": "Open models only",
                        "general": "General", "writing": "Writing"]

    static let apps: [String: (String, String)] = [
        "dm": ("Silicon DM", "Messages with people and silicons"), "ring": ("Ring", "Voice calls"), "beetle-interface": ("Beetle", "Lets it shape its own chat"),
        "briefcase": ("Briefcase", "Its files"), "write": ("Write", "Documents"), "present": ("Present", "Slides"), "browser": ("Browser", "Uses the web"),
        "waveform": ("Waveform", "Speaks and listens"), "hook": ("Hook", "Hears from other services"), "remind": ("Remind", "Reminders on its own clock"),
        "commit": ("Commit", "Todos and projects"), "calc": ("Calc", "Spreadsheets"), "ting": ("Ting", "Notifications"), "silicon-stream": ("Stream", "Shows its work live"),
        "silicon-accounts": ("Accounts", "Its identity"), "silicon-apps": ("Apps", "Installs and updates apps"),
    ]
    static func app(_ id: String) -> String { apps[id]?.0 ?? id }

    /// What it was made from: "Classic", or that it was written by hand.
    static func made(_ base: String?) -> String {
        var w = base ?? ""
        for p in ["beetle:", "s:"] where w.hasPrefix(p) { w = String(w.dropFirst(p.count)) }
        return w.isEmpty ? "Nothing: it was written by hand" : w.prefix(1).uppercased() + w.dropFirst()
    }

    /// A mind as a chip says it: "intuit · Fast".
    static func mindChip(_ isi: JSON, fallback: String?) -> String {
        let model = isi.so("model") ?? ""
        let what = kinds[model] ?? (model.isEmpty ? (fallback.flatMap { $0.isEmpty ? nil : "\($0) unless changed" } ?? "") : model)
        return [isi.s("name"), what].filter { !$0.isEmpty }.joined(separator: " · ")
    }

    /// A gene by its name alone ("beetle:guide" → "guide").
    static func gene(_ ref: String) -> String { ref.split(separator: ":", maxSplits: 1).count == 2 ? String(ref.split(separator: ":", maxSplits: 1)[1]) : ref }

    /// Every app it has, the always-on ones first, each once.
    static func allApps(_ s: JSON) -> [String] {
        var out: [String] = []
        for a in s.strings("coreApps") + s.strings("apps") where !out.contains(a) { out.append(a) }
        return out
    }
}

/// Saving a change to a silicon, and what every page of it does with Beetle's answer.
@MainActor
enum SiliconSave {
    /// Changes on their way to Beetle: a restart waits for them.
    private(set) static var writing = 0
    static func write<T>(_ run: () async throws -> T) async rethrows -> T {
        writing += 1
        defer { writing -= 1 }
        return try await run()
    }

    static func path(_ handle: String) -> String { "/api/silicons/\(handle.enc)" }

    /// Reads it again, quietly.
    static func refresh(_ handle: String) async {
        if let j = try? await Beetle.api.get(path(handle)), j.isObject { Beetle.repo.took(SiliconSpec(j)) }
    }

    /// Sends a change; Beetle's answer is the silicon as it is now. Says why when it is refused.
    @discardableResult
    static func patch(_ handle: String, _ body: JSON) async -> Bool {
        writing += 1
        defer { writing -= 1 }
        do {
            Beetle.repo.took(SiliconSpec(try await Beetle.api.patch(path(handle), body)))
            return true
        } catch {
            Feel.warn()
            Toast.show(error.saying)
            return false
        }
    }

    /// The state a silicon is in the moment `action` is asked for, before Beetle answers.
    nonisolated static func expected(_ action: String) -> String { action == "pause" ? "paused" : "starting" }

    /// Pause, resume, restart: its state changes the moment it is asked; Beetle's answer is what
    /// stands, and a refusal puts back what was there and says why.
    static func act(_ handle: String, _ action: String) async {
        let repo = Beetle.repo, before = repo.silicon(handle), was = before?.status?.state ?? repo.item("s:\(handle)")?.state
        Feel.tap()
        withAnimation(.snappy(duration: 0.22)) { repo.expect(handle, state: expected(action)) }
        do {
            let got = SiliconSpec(try await Beetle.api.post("\(path(handle))/action", .of(["action": action])))
            withAnimation(.snappy(duration: 0.22)) { repo.took(got) }
            Feel.success()
        } catch {
            withAnimation(.snappy(duration: 0.22)) {
                repo.expect(handle, state: was)
                if let before { repo.took(before) }
            }
            Feel.warn()
            Toast.show(error.saying)
        }
    }

    /// A photo of its own, or its creature again; another creature, drawn from `seed`.
    static func photo(_ handle: String, _ data: Data?) async {
        guard let data else { return }
        guard let p = SiliconId.photo(data) else { Toast.show("That file isn’t a photo Beetle can show."); return }
        // Kept here, but Silicon Accounts may not take it yet: Beetle gives it again when this silicon is next opened.
        await looks(handle, { $0["pfpSynced"].boolOrNil == false ? "Saved here. Other apps still show the old one." : "Photo saved." }) { try await Beetle.api.upload("\(path(handle))/photo", mime: p.mime, name: "photo", data: p.data, method: "PUT") }
    }
    static func noPhoto(_ handle: String) async { await looks(handle) { try await Beetle.api.delete("\(path(handle))/photo") } }
    static func creature(_ handle: String, _ seed: String) async { await looks(handle) { try await Beetle.api.put("\(path(handle))/avatar", .of(["pfpSeed": seed])) } }

    private static func looks(_ handle: String, _ said: (JSON) -> String? = { _ in nil }, _ run: () async throws -> JSON) async {
        do {
            let j = try await run()
            if j.so("handle") != nil { Beetle.repo.took(SiliconSpec(j)) }
            if let s = said(j) { Toast.show(s) }
            await Beetle.repo.loadRail()
        } catch { Feel.warn(); Toast.show(error.saying) }
    }

    /// What happens to it while its page is open: its state is kept as it changes, and `told` hears the rest.
    static func follow(_ handle: String, _ told: (JSON) -> Void = { _ in }) async {
        for await ev in Beetle.api.stream("\(path(handle))/events") {
            if Task.isCancelled { return }
            if ev.type == "status", let raw = Beetle.repo.silicon(handle)?.raw { Beetle.repo.took(SiliconSpec(raw.merging(.of(["status": ev["status"]])))) }
            if ev.type == "deploy", ev.s("step") == "done" { await refresh(handle) }
            told(ev)
        }
    }
}

// ---------- "Saved. Your changes apply when it restarts." ----------

/// Changes to a running silicon wait for it to be restarted with them.
struct SiliconApplyBar: View {
    private let api = Beetle.api
    var spec: SiliconSpec
    @State private var busy = false
    @State private var issues: [String]?

    var body: some View {
        if spec.raw["pending"].bool {
            HStack(spacing: 10) {
                PhIcon(Ph.info, size: 18, tint: Ui.blue.ink)
                Text(busy ? "Restarting with your changes…" : "Saved. Your changes apply when it restarts.").type(Txt.small.color(Ui.blue.ink)).frame(maxWidth: .infinity, alignment: .leading)
                Btn("Apply now", look: .primary, busy: busy) { apply() }
            }
            .padding(.leading, 12).padding(.trailing, 8).padding(.vertical, 8)
            .background(Ui.blue.tint, in: Shapes.container)
            .transition(.opacity.combined(with: .scale(scale: 0.97)))
            .alert("It wasn’t restarted", isPresented: Binding(get: { issues != nil }, set: { if !$0 { issues = nil } })) {
                Button("OK", role: .cancel) {}
            } message: {
                Text("Its files didn’t pass the check, so it keeps running as it was.\n\n" + (issues ?? []).joined(separator: "\n"))
            }
        }
    }

    private func apply() {
        guard !busy else { return }
        busy = true
        Feel.tap()
        Task {
            defer { busy = false }
            // What was just typed is saved first, and goes with it.
            if Fit.pointer { try? await Task.sleep(for: .milliseconds(700)) }
            for _ in 0..<50 where SiliconSave.writing > 0 { try? await Task.sleep(for: .milliseconds(100)) }
            do {
                let r = try await api.request("POST", "\(SiliconSave.path(spec.handle))/deploy", .of([:]), slow: true)
                if r["silicon"].isObject { Beetle.repo.took(SiliconSpec(r["silicon"])) }
                if !r.b("ok") {
                    Feel.warn()
                    issues = r["check"]["issues"].array.prefix(8).map { "Line \($0["line"].int ?? 0): \($0.s("message"))" }
                    return
                }
                let missing = r["apps"].array.filter { !$0.b("ok") }.map { SiliconWords.app($0.s("app")) }
                Feel.success()
                Toast.show(missing.isEmpty ? "\(spec.name) restarted with your changes." : "Restarted, but \(missing.joined(separator: ", ")) couldn’t be installed.")
            } catch {
                Feel.warn()
                Toast.show(error.saying)
            }
        }
    }
}
