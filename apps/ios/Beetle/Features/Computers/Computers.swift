import SwiftUI
import Observation

/// What silicons do on the carbon's computers, kept current for as long as a page shows it: looked
/// at, stopped, and allowed or not from here. Nothing is ever typed into a terminal from a phone.
@MainActor
@Observable
final class Computers {
    private static let each = Each { Computers() }
    static var shared: Computers { each.now }
    @ObservationIgnored private let api = Beetle.api
    @ObservationIgnored private let repo = Beetle.repo

    private(set) var state = ComputersState()
    /// Beetle has computers to tell of (nil until it said; false on a Beetle from before them).
    private(set) var known: Bool?
    /// Told not to stop asking about here: put aside with "Not now", still waiting at the computer.
    private(set) var aside: Set<String> = []
    private(set) var answering: String?
    @ObservationIgnored private var loading: Task<Void, Never>?

    /// The command to ask about now, over whatever page is open: only one that may be allowed here.
    var asking: ComputerWork? { state.asking.first { state.answers($0) && !aside.contains($0.id) } }

    /// Reads it all again; calls that come while one runs share its answer.
    func load() async {
        guard repo.signedIn else { return }
        if let loading { await loading.value; return }
        let t = Task {
            do {
                state = ComputersState(try await api.get("/api/computers"))
                known = true
                aside.formIntersection(Set(state.asking.map(\.id)))
            } catch { if (error as? ApiError)?.status == 404 { known = false; state = ComputersState() } }
        }
        loading = t
        await t.value
        loading = nil
    }

    func work(_ id: String) -> ComputerWork? { state.all.first { $0.id == id } }

    func notNow(_ id: String) { aside.insert(id) }

    /// A notification about a command was tapped: it is asked over the page, also if it was put aside.
    func look(at id: String?) {
        if let id { aside.remove(id) }
        Task {
            await load()
            if let id, let w = work(id), !(w.asks && state.answers(w)) { Links.open(URL(string: "beetle://computer/\(id.enc)")!) }
        }
    }

    /// Allows or refuses a waiting command. Says what went wrong, if anything did.
    @discardableResult
    func answer(_ id: String, allow: Bool) async -> String? {
        answering = id
        defer { answering = nil }
        do {
            try await api.post("/api/computers/asks/\(id.enc)", .of(["answer": allow ? "allow" : "deny", "device": Beetle.prefs.deviceId]))
            await load()
            return nil
        } catch {
            await load()
            // Answered somewhere else already.
            if (error as? ApiError)?.status == 404 { return allow ? "That was answered already." : nil }
            aside.insert(id)
            return error.saying
        }
    }

    func stop(_ w: ComputerWork) async {
        do {
            try await api.post("/api/computers/\(w.kind == .terminal ? "terminals" : "jobs")/\(w.id.enc)/stop")
            Feel.success()
        } catch { if (error as? ApiError)?.status != 404 { Feel.warn(); Toast.show(error.saying) } }
        await load()
    }

    /// Everything silicons have going, on one computer or on all of them.
    func stopAll(_ computer: String? = nil) async {
        do {
            let got = try await api.post("/api/computers/stop", .of(["computer": computer]))
            Feel.success()
            state = ComputersState(got)
        } catch { Feel.warn(); Toast.show(error.saying) }
    }

    func forget() { state = ComputersState(); known = nil; aside = []; answering = nil }
}

func computerIcon(_ d: PhoneDevice?) -> String {
    let words = "\(d?.kind ?? "") \(d?.name ?? "")".lowercased()
    return words.contains("book") || words.contains("laptop") ? Ph.laptop : Ph.desktop
}

func workIcon(_ w: ComputerWork) -> String {
    switch w.part {
    case "terminal": return Ph.terminalWindow
    case "files": return Ph.folder
    case "screen": return Ph.monitor
    case "control": return Ph.cursorClick
    case "clipboard": return Ph.clipboardText
    case "automation": return Ph.magicWand
    default: return Ph.desktop
    }
}

// ---------- the pages ----------

/// The carbon's computers: what waits for them, what runs now, and each computer's own switch.
struct ComputersScreen: View {
    private var them = Computers.shared
    @State private var stopping = false

    var body: some View {
        let s = them.state
        ScrollView {
            VStack(spacing: 0) {
                if them.known == false || (them.known == true && s.computers.isEmpty) {
                    Empty(Ph.laptop, "No computers yet", "Open Beetle on your Mac or PC and it shows here.")
                        .padding(.top, 60)
                } else {
                    if !s.asking.isEmpty {
                        SectionLabel("Waits for you")
                        ForEach(s.asking) { w in ComputerAskCard(work: w).padding(.bottom, 8) }
                    }
                    if !s.going.isEmpty {
                        SectionLabel("Running now")
                        Card { ForEach(Array(s.going.enumerated()), id: \.element.id) { i, w in ComputerWorkRow(work: w, divider: i < s.going.count - 1) } }
                        Btn("Stop everything", look: .danger, icon: Ph.stop, busy: stopping, stretch: true) {
                            stopping = true
                            Task { await them.stopAll(); stopping = false }
                        }
                        .padding(.top, 10)
                    }
                    SectionLabel("Computers")
                    Card {
                        ForEach(Array(s.computers.enumerated()), id: \.element.id) { i, d in
                            ListRow(d.name, detail: Self.words(d), icon: computerIcon(d), chevron: true, divider: i < s.computers.count - 1) { Beetle.nav.go(.device(d.id)) }
                        }
                    }
                    if !s.ended.isEmpty {
                        SectionLabel("Earlier")
                        Card { ForEach(Array(s.ended.prefix(8).enumerated()), id: \.element.id) { i, w in ComputerWorkRow(work: w, divider: i < min(8, s.ended.count) - 1) } }
                    }
                    Card { ListRow("Everything silicons asked for", icon: Ph.clockCounterClockwise, chevron: true, divider: false) { Beetle.nav.go(.computerLog) } }.padding(.top, 16)
                }
            }
            .padding(.horizontal, 14).padding(.bottom, 32)
        }
        .background(Ui.canvas)
        .navigationTitle("Computers")
        .navigationBarTitleDisplayMode(.inline)
        .task { await them.load() }
        .refreshable { await them.load() }
    }

    static func words(_ d: PhoneDevice) -> String {
        if d.off { return "Turned off for silicons" }
        return d.online ? "On" : d.seenAt.map { "Last on \(When.ago($0))" } ?? "Away"
    }
}

/// A terminal or a job in a list: whose it is, what it does, how it stands. A tap opens it.
struct ComputerWorkRow: View {
    var work: ComputerWork
    var divider = true

    var body: some View {
        let line = [work.silicon?.label, work.over ? work.standing : work.said ?? work.standing].compactMap { $0 }.joined(separator: " · ")
        ListRow(work.title, detail: line, icon: workIcon(work), iconTint: work.over ? Ui.faint : Ui.accent, chevron: true, divider: divider) { Beetle.nav.go(.terminal(work.id)) }
    }
}

/// What a command is, all of it: the exact words, the folder and the reason, as they will be run.
struct ComputerAskWords: View {
    var work: ComputerWork

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if work.kind == .job || !work.what.isBlank {
                Text(work.what).type(Txt.mono).textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(12)
                    .background(Ui.muted, in: Shapes.control)
            }
            if let f = work.folder?.nilIfBlank { Label { Text(f).type(Txt.small) } icon: { PhIcon(Ph.folder, size: 16, tint: Ui.textMuted) } }
            if !work.why.isBlank { Text("“\(work.why.trimmingCharacters(in: .whitespacesAndNewlines))”").type(Txt.body.color(Ui.secondary)) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    static func title(_ w: ComputerWork) -> String {
        let who = w.silicon?.label ?? "A silicon"
        return w.kind == .terminal ? "\(who) would like to open a terminal on \(w.computerName)" : "\(who) would like to do this on \(w.computerName)"
    }
}

/// A command that waits, on the computers' page: allowed here when the carbon turned that on at the
/// computer, and refused from anywhere.
struct ComputerAskCard: View {
    var work: ComputerWork
    private var them: Computers { Computers.shared }
    @State private var busy = false

    init(work: ComputerWork) { self.work = work }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(ComputerAskWords.title(work)).type(Txt.label)
            ComputerAskWords(work: work)
            HStack(spacing: 8) {
                if them.state.answers(work) { Btn("Allow", look: .accent, busy: busy, stretch: true) { answer(true) } }
                Btn("Don’t allow", look: .secondary, stretch: true) { answer(false) }
            }
            if !them.state.answers(work) { Text("To allow it, open Beetle on \(work.computerName).").type(Txt.small) }
        }
        .padding(14)
        .background(Ui.background, in: Shapes.container)
        .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
    }

    private func answer(_ allow: Bool) {
        Feel.tap()
        busy = allow
        Task {
            if let said = await them.answer(work.id, allow: allow) { Feel.warn(); Toast.show(said) } else if allow { Feel.success() }
            busy = false
        }
    }
}

/// The same question over whatever page is open (PhoneHost).
struct ComputerAskSheet: View {
    var work: ComputerWork
    private var them: Computers { Computers.shared }

    init(work: ComputerWork) { self.work = work }

    var body: some View {
        VStack(spacing: 0) {
            if let who = work.silicon { Avatar(who, size: 56) } else { PhIcon(Ph.terminalWindow, size: 40, tint: Ui.accent) }
            Text(ComputerAskWords.title(work)).type(Txt.title).multilineTextAlignment(.center).padding(.top, 14)
            // Long ones scroll: nothing is allowed that could not be read.
            ViewThatFits(in: .vertical) {
                ComputerAskWords(work: work)
                ScrollView { ComputerAskWords(work: work) }
            }
            .frame(maxHeight: 320).padding(.top, 14)
            Btn("Allow", look: .accent, busy: them.answering == work.id, big: true, stretch: true) { answer(true) }.padding(.top, 20)
            Btn("Don’t allow", look: .secondary, big: true, stretch: true) { answer(false) }.padding(.top, 8)
        }
        .padding(.horizontal, 24).padding(.vertical, 8)
        .modifier(WhenSeen { Feel.ting() })
    }

    private func answer(_ allow: Bool) {
        Feel.tap()
        Task { if let said = await them.answer(work.id, allow: allow) { Feel.warn(); Toast.show(said) } else if allow { Feel.success() } }
    }
}

/// Everything silicons asked of the computers, newest first.
struct ComputerLogScreen: View {
    private let api = Beetle.api
    @State private var notes: [ComputerNote]?
    @State private var problem: String?

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                if let notes {
                    if notes.isEmpty { Empty(Ph.clockCounterClockwise, "Nothing yet", "What silicons ask of your computers is kept here.").padding(.top, 60) }
                    ForEach(notes) { n in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack(spacing: 6) {
                                Text(n.says).type(Txt.label)
                                Spacer(minLength: 8)
                                if let at = n.at { Text(When.short(at)).type(Txt.tiny) }
                            }
                            if !n.about.isBlank { Text(n.about).type(Txt.mono).lineLimit(4) }
                            Text([n.handle, n.computer, n.folder].compactMap { $0?.nilIfBlank }.joined(separator: " · ")).type(Txt.small)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 10)
                        Ui.border.frame(height: 1)
                    }
                } else if let problem { Text(problem).type(Txt.small).padding(.top, 60) } else { Dots().padding(.top, 60) }
            }
            .padding(.horizontal, 18).padding(.bottom, 32)
        }
        .background(Ui.canvas)
        .navigationTitle("What silicons did")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        do { notes = try await api.get("/api/computers/log").list("entries", ComputerNote.init) } catch { problem = error.saying }
    }
}
