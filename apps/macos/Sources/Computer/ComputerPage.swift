import SwiftUI

/// What silicons may do on this Mac: who, what and how far, everything off in one press, and what happened here.
struct ComputerPage: View {
    private var mac: ThisMac { Beetle.mac }
    @State private var lines: [Log.Line] = []
    @State private var allLines = false
    @State private var passes = ""

    private var all: [ThisMac.Silicon] { mac.silicons.sorted { $0.name.localizedCompare($1.name) == .orderedAscending } }
    private var allowed: [ThisMac.Silicon] { all.filter { s in Part.allCases.contains { mac.grants.allows(s.id, $0) } } }

    var body: some View {
        PageBody(ThisMac.name, detail: "What your silicons may do on this Mac", most: 680, tools: {
            if mac.hasTerminals { Btn("Terminals", look: .secondary, icon: Ph.terminalWindow) { Beetle.nav.go(.terminals) } }
        }) {
            if !mac.available {
                Empty(Ph.desktop, "Not available yet", "This Beetle doesn’t reach computers yet.").padding(.top, 60)
            } else {
                Card {
                    ListRow(mac.grants.off ? "Everything is off" : allowed.isEmpty ? "Nothing is allowed" : "On for \(allowed.count == 1 ? allowed[0].name : "\(allowed.count) silicons")",
                            detail: mac.grants.off ? "What you allowed is kept for when you turn it on" : allowed.isEmpty ? "A silicon asks you the first time it needs something" : mac.online ? "They reach this Mac while Beetle is open" : "Offline now",
                            icon: mac.grants.off || allowed.isEmpty ? Ph.shield : Ph.shieldCheck, iconTint: mac.grants.off || allowed.isEmpty ? Ui.secondary : Ui.green.fill, divider: false) { } trailing: {
                        Btn(mac.grants.off ? "Turn on" : "Turn everything off", look: mac.grants.off ? .accent : .danger) { mac.setOff(!mac.grants.off) }
                    }
                }
                .padding(.top, 8)
                ForEach(all) { s in SiliconParts(who: s) }
                permissions
                waitsFor
                rules
                happened
            }
        }
        .task { await read() }
        .onReceive(NotificationCenter.default.publisher(for: Log.changed)) { _ in Task { await read() } }
        .onAppear { passes = mac.grants.passes.joined(separator: ", "); mac.nudged(); mac.lookAgain() }
    }

    private func read() async { lines = await Log.read() }

    /// What macOS itself has to let Beetle do, only for what was allowed.
    @ViewBuilder private var permissions: some View {
        let used = Set(mac.grants.silicons.values.flatMap { $0.filter { $0.value.level != .deny }.keys })
        let missing = Permission.allCases.filter { $0 != .files && used.contains($0.part) && !$0.on }, folders = mac.shutOut
        if !missing.isEmpty || !folders.isEmpty {
            SectionLabel("macOS has to allow this too")
            Card {
                ForEach(missing) { p in ListRow(p.name, detail: p.why, icon: Ph.warningCircle, iconTint: Ui.warning, divider: p != missing.last || !folders.isEmpty) { } trailing: { Btn("Open Settings", look: .secondary) { p.open() } } }
                if !folders.isEmpty {
                    ListRow(Permission.files.name, detail: "macOS keeps Beetle out of \(ListFormatter.localizedString(byJoining: folders.map(Paths.short)))", icon: Ph.warningCircle, iconTint: Ui.warning) { } trailing: { Btn("Open Settings", look: .secondary) { Permission.files.open() } }
                    ListRow("Full Disk Access", detail: "Or one switch for all folders, also for what silicons’ commands reach there under Beetle’s name", icon: Ph.folder, divider: false) { } trailing: { Btn("Open Settings", look: .secondary) { Permission.settings("Privacy_AllFiles") } }
                }
            }
        }
    }

    /// What silicons wait for here: each in Beetle's own words, held back or taken away with a click.
    @ViewBuilder private var waitsFor: some View {
        let all = mac.rules.all
        if !all.isEmpty {
            SectionLabel("What they wait for")
            Card {
                ForEach(all) { r in
                    let says = r.says?.nilIfBlank ?? r.label
                    let title = r.label.nilIfBlank ?? r.notifyTitle?.nilIfBlank ?? r.notifyText?.nilIfBlank
                    HStack(spacing: 10) {
                        if let who = r.who { Avatar(who, size: 24) } else { PhIcon(Ph.bell, size: 18, tint: Ui.secondary) }
                        VStack(alignment: .leading, spacing: 0) {
                            Text(verbatim: title ?? says).type(Txt.label).lineLimit(1)
                            if title != nil { Text(verbatim: says).type(Txt.small).lineLimit(2) }
                        }
                        Spacer(minLength: 8)
                        Toggler(title ?? says, on: Binding(get: { !r.paused }, set: { mac.rules.pause(r, !$0) }))
                        IconBtn(Ph.x, "Remove", tint: Ui.textMuted, size: 26) { mac.rules.remove(r) }
                    }
                    .padding(.leading, 14).padding(.trailing, 8).padding(.vertical, 9)
                    if r.id != all.last?.id { Ui.borderSubtle.frame(height: 1).padding(.leading, 48) }
                }
            }
        }
    }

    @ViewBuilder private var rules: some View {
        SectionLabel("Always")
        Card {
            VStack(alignment: .leading, spacing: 0) {
                Fine().padding(14)
                Ui.borderSubtle.frame(height: 1).padding(.leading, 14)
                ListRow("Answer from my phone", detail: "Say yes to a command in Beetle on your phone too") { } trailing: { Toggler("Answer from my phone", on: Binding(get: { mac.phoneAsks }, set: { mac.setPhoneAsks($0) })) }
                VStack(alignment: .leading, spacing: 6) {
                    Text("Secrets commands may have").type(Txt.label)
                    Text("Variables that look like keys or passwords are kept from commands, unless you name them here.").type(Txt.small)
                    HStack(spacing: 8) {
                        Field($passes, "NPM_TOKEN, …", mono: true) { save() }
                        Btn("Save", look: .secondary) { save() }.disabled(names == mac.grants.passes)
                    }
                }
                .padding(14)
            }
        }
    }

    private var names: [String] { passes.split { $0 == "," || $0.isWhitespace }.map(String.init) }
    private func save() { mac.setPasses(names) }

    @ViewBuilder private var happened: some View {
        if !lines.isEmpty {
            SectionLabel("What happened here")
            Card {
                let shown = Array(lines.prefix(allLines ? 300 : 8))
                ForEach(shown) { l in LogRow(line: l, last: l.id == shown.last?.id) }
            }
            HStack {
                if lines.count > 8 && !allLines { Btn("Show more", look: .ghost) { allLines = true } }
                Spacer()
                Btn("Clear", look: .ghost) { Log.clear() }
            }
            .padding(.top, 6)
            Text("Kept on this Mac only.").type(Txt.tiny)
        }
    }
}

private struct LogRow: View {
    var line: Log.Line
    var last: Bool
    @State private var open = false
    @State private var output: String?

    var body: some View {
        let bad = ["refused", "failed", "stopped"].contains(line.how) || (line.exit ?? 0) != 0
        VStack(alignment: .leading, spacing: 0) {
            Button { withAnimation(.snappy(duration: 0.2)) { open.toggle() } } label: {
                HStack(spacing: 10) {
                    PhIcon(line.how == "refused" ? Ph.prohibit : bad ? Ph.warningCircle : line.kind == "terminal" ? Ph.terminal : line.how == "began" ? Ph.dotsThree : Ph.check, size: 15, tint: bad ? Ui.warning : Ui.secondary)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(verbatim: line.what.components(separatedBy: "\n").first ?? "").type(Txt.small.color(Ui.ink)).lineLimit(1).truncationMode(.middle)
                        Text(verbatim: [line.asker, line.folder.map(Paths.short), said].compactMap { $0 }.joined(separator: " · ")).type(Txt.tiny).lineLimit(1).truncationMode(.middle)
                    }
                    Spacer(minLength: 8)
                    Text(verbatim: When.short(ISO8601DateFormatter().string(from: line.at))).type(Txt.tiny)
                }
                .padding(.horizontal, 14).padding(.vertical, 7).contentShape(Rectangle())
            }
            .buttonStyle(RowPress())
            if open {
                VStack(alignment: .leading, spacing: 8) {
                    Text(verbatim: line.what).type(Txt.mono).textSelection(.enabled)
                    if let n = line.note { Text(verbatim: n).type(Txt.small) }
                    if let output, !output.isBlank {
                        ScrollView { Text(verbatim: output).type(Txt.mono).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading).padding(10) }.frame(maxHeight: 260).background(Ui.muted, in: Shapes.control)
                    }
                }
                .padding(.horizontal, 14).padding(.bottom, 12)
                .task {
                    let file = line.output
                    output = await Task.detached {
                        guard let h = try? FileHandle(forReadingFrom: file) else { return nil }
                        let end = (try? h.seekToEnd()) ?? 0
                        try? h.seek(toOffset: end > 60_000 ? end - 60_000 : 0)
                        return Plain.text(String(decoding: (try? h.readToEnd()) ?? Data(), as: UTF8.self))
                    }.value
                }
            }
            if !last { Ui.borderSubtle.frame(height: 1).padding(.leading, 14) }
        }
    }

    private var said: String {
        switch line.how {
        case "began": return "running"
        case "ended": return line.exit.map { $0 == 0 ? "done" : "ended with \($0)" } ?? "ended"
        default: return line.how
        }
    }
}

/// What one silicon may do on this Mac, on its own settings page.
struct ComputerOf: View {
    var handle: String
    var name: String

    var body: some View {
        if let s = Beetle.mac.silicons.first(where: { $0.handle == handle }) {
            Text(verbatim: "What \(name) may do here. You choose it on this Mac only, and can change it any time.").type(Txt.body.color(Ui.secondary))
            SiliconParts(who: s)
            Btn("Everything on this Mac", look: .ghost, icon: Ph.desktop) { Beetle.nav.go(.computer) }.padding(.top, 14)
        } else { Empty(Ph.desktop, "Not here yet", "This Mac hasn’t heard of \(name) yet. Try again in a moment.") }
    }
}

/// One silicon and what was chosen for each part here.
struct SiliconParts: View {
    var who: ThisMac.Silicon
    private var mac: ThisMac { Beetle.mac }

    var body: some View {
        HStack(spacing: 8) {
            Avatar(ThisMac.who(who.asker), size: 24)
            Text(verbatim: who.name).type(Txt.title)
            Spacer()
        }
        .padding(.top, 22).padding(.bottom, 8)
        Card {
            ForEach(Part.allCases) { p in
                ChoiceRow(part: p, grant: mac.grants[who.id, p], last: p == Part.allCases.last) { mac.choose(p, $0, for: who.asker) }
            }
        }
    }
}

/// A part, and the one menu with its choices.
struct ChoiceRow: View {
    var part: Part
    /// nil: not chosen yet.
    var grant: Grant?
    var last = false
    var choose: (Grant) -> Void

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                PhIcon(part.icon, size: 18, tint: Ui.secondary).frame(width: 20)
                VStack(alignment: .leading, spacing: 0) {
                    Text(part.label).type(Txt.label)
                    Text(verbatim: grant?.level == .folders ? (grant?.folders ?? []).map(Paths.short).joined(separator: ", ") : part.about).type(Txt.small).lineLimit(2).truncationMode(.middle)
                    if grant?.level == .folders { Text(Grant.reach(part)).type(Txt.small).fixedSize(horizontal: false, vertical: true) }
                }
                Spacer(minLength: 8)
                Menu {
                    choice(.always) { choose(Grant(level: .always)) }
                    choice(.ask) { choose(Grant(level: .ask)) }
                    if part.hasFolders { choice(.folders) { pick() } }
                    choice(.deny) { choose(Grant(level: .deny)) }
                } label: {
                    HStack(spacing: 4) { Text(name).type(Txt.small.color(grant == nil ? Ui.secondary : Ui.ink)); PhIcon(Ph.caretDown, size: 11, tint: Ui.textMuted) }.padding(.horizontal, 10).frame(height: 28)
                }
                .menuStyle(.button).buttonStyle(RoundPress(background: Ui.muted)).menuIndicator(.hidden).fixedSize()
                .accessibilityLabel("\(part.label): \(name)")
            }
            .padding(.leading, 14).padding(.trailing, 8).padding(.vertical, 9)
            if !last { Ui.borderSubtle.frame(height: 1).padding(.leading, 44) }
        }
    }

    private var name: String { grant.map { $0.level == .folders ? "Always in folders" : $0.level.label } ?? "Asks the first time" }

    private func choice(_ l: Level, _ go: @escaping () -> Void) -> some View { Toggle(l.label, isOn: Binding(get: { grant?.level == l }, set: { _ in go() })) }

    private func pick() {
        let p = NSOpenPanel()
        p.canChooseDirectories = true; p.canChooseFiles = false; p.allowsMultipleSelection = true; p.canCreateDirectories = true
        p.prompt = "Allow"
        p.message = "Choose the folders. \(Grant.reach(part))"
        guard p.runModal() == .OK else { return }
        let folders = p.urls.map { Paths.real($0.path) }.filter { $0 != "/" }
        if folders.contains(where: { $0 == Paths.home || Paths.inside(Paths.home, [$0]) }) { Toast.show("That is your whole home folder. Pick one inside it."); return }
        if !folders.isEmpty { choose(Grant(level: .folders, folders: folders)) }
    }
}

extension Part {
    var icon: String {
        switch self {
        case .terminal: return Ph.terminal
        case .files: return Ph.folder
        case .control: return Ph.cursorClick
        case .screen: return Ph.monitor
        case .clipboard: return Ph.clipboardText
        case .automation: return Ph.magicWand
        case .apps: return Ph.squaresFour
        }
    }
}

/// What the person has to let Beetle do in System Settings, asked for only once a silicon was allowed the part.
@MainActor
enum Permission: String, CaseIterable, Identifiable {
    case control, screen, files
    var id: String { rawValue }
    var part: Part { self == .control ? .control : self == .screen ? .screen : .files }
    var name: String { self == .control ? "Accessibility" : self == .screen ? "Screen Recording" : "Files & Folders" }
    /// Where its switch is, as System Settings calls it.
    var place: String { "Privacy & Security, " + (self == .screen ? "Screen & System Audio Recording" : name) }
    var why: String { self == .control ? "So a silicon can see and use other apps" : self == .screen ? "So a silicon can take a picture of the screen" : "So a silicon can read and write files" }
    var on: Bool { self == .control ? Apps.trusted : self == .screen ? Apps.seesScreen : Beetle.mac.shutOut.isEmpty }

    /// What Beetle itself has to be let do for a job. A command is answered for by the app beside Beetle, which macOS asks about by itself.
    static func needed(_ kind: String) -> Permission? {
        switch kind {
        case "ui.tree", "ui.act": return .control
        case "screenshot": return .screen
        default: return kind.hasPrefix("file.") ? .files : nil
        }
    }

    /// For the silicon, when the person did not turn it on.
    func missing(_ path: String?) -> String {
        let what = self == .control ? "use other apps" : self == .screen ? "see the screen" : "reach \(Paths.short(path ?? "that folder"))"
        return "macOS doesn’t let Beetle \(what) yet: the person has to turn on Beetle in System Settings, \(place)."
    }

    static func settings(_ page: String) { NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?\(page)")!) }

    /// macOS shows its own question the first time, and puts Beetle on the list. It turns nothing on.
    private func question() {
        if self == .control { _ = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary) } else if self == .screen { CGRequestScreenCaptureAccess() }
    }

    func open() {
        question()
        Self.settings(self == .control ? "Privacy_Accessibility" : self == .screen ? "Privacy_ScreenCapture" : "Privacy_FilesAndFolders")
    }

    /// macOS's question; where it was asked before and says nothing any more, its page in System Settings.
    func ask() {
        let key = "asked_\(rawValue)"
        if self == .files || Prefs.shared.d.bool(forKey: key) == true { open() } else { Prefs.shared.d.set(true, forKey: key); question() }
    }

    static func offer(for part: Part) {
        guard let p = allCases.first(where: { $0 != .files && $0.part == part && !$0.on }) else { return }
        Toast.show("macOS has to allow \(p.name) too.", label: "Open Settings") { p.open() }
    }
}
