import SwiftUI

/// What silicons may do on this Mac: who, what and how far, everything off in one press, and what happened here.
struct ComputerPage: View {
    private var mac: ThisMac { Beetle.mac }
    @State private var adding = false
    @State private var lines: [Log.Line] = []
    @State private var allLines = false
    @State private var passes = ""

    private var allowed: [ThisMac.Silicon] {
        let known = Dictionary(mac.silicons.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        return mac.grants.silicons.keys.compactMap { known[$0] }.sorted { $0.name.localizedCompare($1.name) == .orderedAscending }
    }

    var body: some View {
        PageBody(ThisMac.name, detail: "What your silicons may do on this Mac", most: 680, tools: {
            if mac.hasTerminals { Btn("Terminals", look: .secondary, icon: Ph.terminalWindow) { Beetle.nav.go(.terminals) } }
        }) {
            if !mac.available {
                Empty(Ph.desktop, "Not available yet", "This Beetle doesn’t reach computers yet.").padding(.top, 60)
            } else {
                Card {
                    ListRow(mac.grants.off ? "Everything is off" : allowed.isEmpty ? "Nothing is allowed" : "On for \(allowed.count == 1 ? allowed[0].name : "\(allowed.count) silicons")",
                            detail: mac.grants.off ? "What you allowed is kept for when you turn it on" : allowed.isEmpty ? "A silicon asks you in its chat when it needs something" : mac.online ? "They reach this Mac while Beetle is open" : "Offline now",
                            icon: mac.grants.off || allowed.isEmpty ? Ph.shield : Ph.shieldCheck, iconTint: mac.grants.off || allowed.isEmpty ? Ui.secondary : Ui.green.fill, divider: false) { } trailing: {
                        Btn(mac.grants.off ? "Turn on" : "Turn everything off", look: mac.grants.off ? .accent : .danger) { mac.setOff(!mac.grants.off) }.disabled(!mac.grants.off && allowed.isEmpty)
                    }
                }
                .padding(.top, 8)
                ForEach(allowed) { s in SiliconParts(who: s) }
                Btn("Allow a silicon", look: .secondary, icon: Ph.plus) { adding = true }.padding(.top, 14)
                permissions
                waitsFor
                rules
                happened
            }
        }
        .sheet(isPresented: $adding) { AllowSheet { adding = false } }
        .task { await read() }
        .onReceive(NotificationCenter.default.publisher(for: Log.changed)) { _ in Task { await read() } }
        .onAppear { passes = mac.grants.passes.joined(separator: ", "); mac.nudged() }
    }

    private func read() async { lines = await Log.read() }

    /// What macOS itself has to let Beetle do, only for what was allowed.
    @ViewBuilder private var permissions: some View {
        let used = Set(mac.grants.silicons.values.flatMap(\.keys))
        let missing = Permission.allCases.filter { used.contains($0.part) && !$0.on }
        if !missing.isEmpty {
            SectionLabel("macOS has to allow this too")
            Card { ForEach(missing) { p in ListRow(p.name, detail: p.why, icon: Ph.warningCircle, iconTint: Ui.warning, divider: p != missing.last) { } trailing: { Btn("Open Settings", look: .secondary) { p.open() } } } }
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
            Text(verbatim: "What \(name) may do here. You choose it on this Mac only, and can take any of it back.").type(Txt.body.color(Ui.secondary))
            SiliconParts(who: s)
            Btn("Everything on this Mac", look: .ghost, icon: Ph.desktop) { Beetle.nav.go(.computer) }.padding(.top, 14)
        } else { Empty(Ph.desktop, "Not here yet", "This Mac hasn’t heard of \(name) yet. Try again in a moment.") }
    }
}

/// One silicon and each part it has here.
struct SiliconParts: View {
    var who: ThisMac.Silicon
    private var mac: ThisMac { Beetle.mac }

    var body: some View {
        let has = mac.grants.silicons[who.id] ?? [:]
        HStack(spacing: 8) {
            Avatar(ThisMac.who(who.asker), size: 24)
            Text(verbatim: who.name).type(Txt.title)
            Spacer()
            Menu {
                let rest = Part.allCases.filter { has[$0] == nil }
                ForEach(rest) { p in Button(p.label) { Task { if await mac.allow(who.asker, [p: .first(p)]) { Permission.ask(for: [p]) } } } }
                if rest.isEmpty { Text("It has everything") }
                Divider()
                Button("Take Back Everything", role: .destructive) { for p in has.keys { mac.take(back: p, from: who.asker) } }
            } label: { PhIcon(Ph.plus, size: 16).frame(width: 28, height: 28).aloneInMenu() }
                .menuStyle(.button).buttonStyle(RoundPress()).menuIndicator(.hidden).fixedSize().accessibilityLabel("Allow \(who.name) more")
        }
        .padding(.top, 22).padding(.bottom, 8)
        Card {
            let parts = Part.allCases.filter { has[$0] != nil }
            ForEach(parts) { p in
                LevelRow(part: p, grant: Binding(get: { mac.grants[who.id, p] ?? .first(p) }, set: { g in Task { _ = await mac.allow(who.asker, [p: g]) } }), last: p == parts.last) { mac.take(back: p, from: who.asker) }
            }
        }
    }
}

/// A part and how far it goes.
struct LevelRow: View {
    var part: Part
    @Binding var grant: Grant
    var last = false
    var off: (() -> Void)?

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                PhIcon(part.icon, size: 18, tint: Ui.secondary).frame(width: 20)
                VStack(alignment: .leading, spacing: 0) {
                    Text(part.label).type(Txt.label)
                    Text(verbatim: grant.level == .folders ? grant.folders.map(Paths.short).joined(separator: ", ") : part.about).type(Txt.small).lineLimit(2).truncationMode(.middle)
                    if grant.level == .folders { Text(Grant.reach(part)).type(Txt.small).fixedSize(horizontal: false, vertical: true) }
                }
                Spacer(minLength: 8)
                if part != .apps {
                    Menu {
                        choice("Ask Each Time", .ask) { grant = Grant(level: .ask) }
                        if part.hasFolders { choice("Free in Folders…", .folders) { pick() } }
                        choice("Always", .always) { grant = Grant(level: .always) }
                    } label: {
                        HStack(spacing: 4) { Text(name).type(Txt.small.color(Ui.ink)); PhIcon(Ph.caretDown, size: 11, tint: Ui.textMuted) }.padding(.horizontal, 10).frame(height: 28)
                    }
                    .menuStyle(.button).buttonStyle(RoundPress(background: Ui.muted)).menuIndicator(.hidden).fixedSize()
                }
                if let off { IconBtn(Ph.x, "Take back \(part.label)", tint: Ui.textMuted, size: 26, action: off) }
            }
            .padding(.leading, 14).padding(.trailing, 8).padding(.vertical, 9)
            if !last { Ui.borderSubtle.frame(height: 1).padding(.leading, 44) }
        }
    }

    private var name: String { grant.level == .ask ? "Asks each time" : grant.level == .folders ? "Free in folders" : "Always" }

    private func choice(_ t: String, _ l: Level, _ go: @escaping () -> Void) -> some View { Toggle(t, isOn: Binding(get: { grant.level == l }, set: { _ in go() })) }

    private func pick() {
        let p = NSOpenPanel()
        p.canChooseDirectories = true; p.canChooseFiles = false; p.allowsMultipleSelection = true; p.canCreateDirectories = true
        p.prompt = "Allow"
        p.message = part == .terminal ? "Choose the folders. It can change files only in these. It can still read others." : "Choose the folders. It asks you about any file elsewhere."
        guard p.runModal() == .OK else { return }
        let folders = p.urls.map { Paths.real($0.path) }.filter { $0 != "/" }
        if folders.contains(where: { $0 == Paths.home || Paths.inside(Paths.home, [$0]) }) { Toast.show("That is your whole home folder. Pick one inside it."); return }
        if !folders.isEmpty { grant = Grant(level: .folders, folders: folders) }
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

/// Allowing a silicon something before it asked.
private struct AllowSheet: View {
    var close: () -> Void
    @State private var who: ThisMac.Silicon?
    @State private var picked: Set<Part> = [.terminal]

    var body: some View {
        let mac = Beetle.mac
        SheetBody(width: 420) {
            SheetTitle(who.map { "What may \($0.name) do?" } ?? "Which silicon?", close: close)
            if let who {
                VStack(spacing: 12) {
                    Card { ForEach(Part.allCases) { p in ListRow(p.label, detail: p.about, icon: p.icon, divider: p != Part.allCases.last) { } trailing: { Toggler(p.label, on: Binding(get: { picked.contains(p) }, set: { if $0 { picked.insert(p) } else { picked.remove(p) } })) } } }
                    Fine()
                    HStack { Btn("Back", look: .ghost) { self.who = nil }; Spacer(); Btn("Allow", look: .accent) { Task { if await mac.allow(who.asker, Dictionary(uniqueKeysWithValues: picked.map { ($0, .first($0)) })) { close(); Permission.ask(for: Array(picked)) } } }.disabled(picked.isEmpty) }
                }
                .padding(.horizontal, 20)
            } else {
                let rest = mac.silicons.filter { mac.grants.silicons[$0.id] == nil }
                ScrollView {
                    VStack(spacing: 0) { ForEach(rest) { s in PersonRow(who: ThisMac.who(s.asker), on: false) { who = s } } }.padding(.horizontal, 12)
                }
                .frame(maxHeight: 360).fixedSize(horizontal: false, vertical: true)
                if rest.isEmpty { Text("Every silicon you have is on the list already.").type(Txt.small).padding(20) }
            }
        }
    }
}

/// What the person has to let Beetle do in System Settings, asked for only once a silicon was allowed the part.
@MainActor
enum Permission: String, CaseIterable, Identifiable {
    case control, screen
    var id: String { rawValue }
    var part: Part { self == .control ? .control : .screen }
    var name: String { self == .control ? "Accessibility" : "Screen Recording" }
    var why: String { self == .control ? "So a silicon can see and use other apps" : "So a silicon can take a picture of the screen" }
    var on: Bool { self == .control ? Apps.trusted : Apps.seesScreen }

    func open() {
        // The system shows its own question the first time, and puts Beetle on the list.
        if self == .control { _ = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary) } else { CGRequestScreenCaptureAccess() }
        NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?\(self == .control ? "Privacy_Accessibility" : "Privacy_ScreenCapture")")!)
    }

    static func ask(for parts: [Part]) {
        let missing = allCases.filter { parts.contains($0.part) && !$0.on }
        guard let p = missing.first else { return }
        Toast.show("macOS has to allow \(p.name) too.", label: "Open Settings") { p.open() }
    }
}
