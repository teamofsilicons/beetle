import SwiftUI
import UIKit

/// Settings: everything that can be set, section by section, with what is left of the AI accounts on top and a search
/// over all of it. On an iPad it takes the chats' column, and the section that is open is beside it.
struct SettingsScreen: View {
    /// The sections stay beside what is open.
    var beside = false
    private var repo = Beetle.repo
    private var nav: Nav { Beetle.nav }
    @State private var find = ""
    @State private var notifies: Bool?
    @Environment(\.scenePhase) private var phase

    init(beside: Bool = false) { self.beside = beside }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                let q = find.trimmingCharacters(in: .whitespaces)
                if q.isEmpty { sections } else { found(SettingsFind.find(q), q) }
            }
            .padding(.horizontal, 14).padding(.bottom, 32)
        }
        .background(Ui.canvas)
        .navigationTitle("Settings")
        .navigationBarTitleDisplayMode(beside ? .inline : .large)
        .searchable(text: $find, placement: .navigationBarDrawer(displayMode: .always), prompt: "Find a setting")
        .autocorrectionDisabled()
        .scrollDismissesKeyboard(.immediately)
        .toolbar {
            if beside { ToolbarItem(placement: .topBarLeading) { Button { nav.reset() } label: { HStack(spacing: 4) { PhIcon(Ph.caretLeft, size: 18, tint: Ui.accent); Text("Chats").type(Txt.body.color(Ui.accent)) } } } }
        }
        .task {
            async let a: HomeView? = repo.me?.member == true ? repo.loadHome() : nil
            async let b: Void = repo.loadSilicons()
            async let c: Void = Computers.shared.load()
            _ = await (a, b, c)
        }
        .task(id: phase) { notifies = await Beetle.notifier.allowed() }
    }

    // ---------- the sections ----------

    @ViewBuilder private var sections: some View {
        if let a = repo.me?.account {
            Card {
                ListRow(a.name, detail: a.id, chevron: true, divider: false, action: { open(.account) }, leading: { Avatar(a.who, size: 44) })
            }
            .padding(.top, 8)
            .contextMenu { Button { UIPasteboard.general.string = a.id; Toast.show("Id copied") } label: { Label("Copy id", systemImage: "doc.on.doc") } }
        }
        AccessRow().padding(.top, 10)
        if repo.me?.member == true { SettingsUsage(open: { open(.home) }).padding(.top, 10) }
        ForEach(Array(SettingsPart.groups.enumerated()), id: \.offset) { _, group in
            if let title = group.0 { SectionLabel(title) } else { Color.clear.frame(height: 22) }
            Card {
                ForEach(group.1) { p in
                    ListRow(p.label, detail: detail(p), icon: p.icon, iconTint: on(p) ? Ui.accent : Ui.secondary, chevron: !beside, divider: p != group.1.last, action: { open(p) })
                        .background(on(p) ? Ui.accentSubtle : .clear)
                        .accessibilityAddTraits(on(p) ? .isSelected : [])
                }
            }
        }
    }

    private func on(_ p: SettingsPart) -> Bool { beside && (nav.path.first == .settings ? p == .general : nav.path.first?.part == p) }

    private func open(_ p: SettingsPart) { Feel.tap(); nav.settings(p) }

    /// A few words only where they tell something that changes.
    private func detail(_ p: SettingsPart) -> String? {
        switch p {
        case .notifications: return notifies.map { $0 ? "On" : "Off" }
        case .calls: return Beetle.calls.ringsHere ? "Ring here" : "Ring somewhere else"
        case .home: return repo.me?.member == true ? HomeWords.short(repo.home) : "You are a guest here"
        case .silicons:
            let mine = repo.silicons.filter { $0.role != "guest" && $0.stage == "deployed" }
            let off = mine.filter { let s = $0.status?.state; return s != "running" && s != "starting" }.count
            return mine.isEmpty ? nil : off == 0 ? (mine.count == 1 ? "1, running" : "\(mine.count), all running") : "\(mine.count), \(off) not running"
        case .computer:
            guard let me = Beetle.phone.state.devices.first(where: \.this) else { return nil }
            return me.off ? "Off for all of them" : "Permissions, places and rules"
        case .devices:
            let s = Computers.shared.state
            if !s.asking.isEmpty { return s.asking.count == 1 ? "Something waits for you" : "\(s.asking.count) things wait for you" }
            return s.going.isEmpty ? nil : "\(s.going.count) running now"
        case .updates: return "Version \(Config.version)"
        default: return nil
        }
    }

    // ---------- the search ----------

    @ViewBuilder private func found(_ hits: [SettingsFind], _ q: String) -> some View {
        if hits.isEmpty {
            Empty(Ph.magnifyingGlass, "Nothing with “\(q)”", "Try another word, or ask one of your silicons.").padding(.top, 30)
        } else {
            Card {
                ForEach(hits) { f in
                    ListRow(f.title, detail: f.title == f.part.label ? nil : f.part.label, icon: f.part.icon, chevron: true, divider: f != hits.last, action: {
                        Feel.tap()
                        nav.settings(f.part)
                        if let s = f.screen { nav.go(s) }
                    })
                }
            }
            .padding(.top, 8)
        }
    }
}

/// What is left of each AI account, as rings in a row: the first thing in Settings.
private struct SettingsUsage: View {
    var open: () -> Void
    private var repo: Repo { Beetle.repo }

    var body: some View {
        if let home = repo.home {
            Button { Feel.tap(); open() } label: {
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Text("What is left").type(Txt.small).frame(maxWidth: .infinity, alignment: .leading)
                        PhIcon(Ph.caretRight, size: 16, tint: Ui.faint)
                    }
                    if home.accounts.isEmpty {
                        HStack(spacing: 12) { PhIcon(Ph.plus, size: 20, tint: Ui.accent); Text("Connect an AI account").type(Txt.body.color(Ui.accent)) }
                    } else {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(alignment: .top, spacing: 18) { ForEach(home.accounts) { UsageTile(account: $0) } }
                        }
                        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
                    }
                }
                .padding(14).contentShape(Rectangle())
            }
            .buttonStyle(RowPress())
            .background(Ui.raised).clipShape(Shapes.container).overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(home.accounts.isEmpty ? "Connect an AI account" : "What is left. " + home.accounts.map { $0.connected ? $0.usageWords : "\($0.name), signed out" }.joined(separator: ". "))
            .accessibilityAddTraits(.isButton)
        }
    }
}

private struct UsageTile: View {
    var account: HomeAccount
    var body: some View {
        VStack(spacing: 5) {
            UsageRings(account, size: 46).opacity(account.connected ? 1 : 0.45)
            Text(verbatim: account.name).type(Txt.tiny.color(Ui.secondary)).lineLimit(1).truncationMode(.middle)
            Text(account.connected ? account.tightest?.leftPct.map { "\($0)% left" } ?? "Connected" : "Signed out").type(Txt.tiny.color(account.connected ? Ui.ink : Ui.warning).weight(600)).lineLimit(1)
        }
        .frame(width: 84)
    }
}

/// Under the chats: who the carbon is, and the rings of what is left. A press opens Settings.
struct SettingsFoot: View {
    private var repo: Repo { Beetle.repo }

    var body: some View {
        if let a = repo.me?.account, !Beetle.nav.finding {
            let accounts = (repo.home?.accounts ?? []).filter(\.connected)
            Button { Feel.tap(); Beetle.nav.go(.settings) } label: {
                HStack(spacing: 12) {
                    Avatar(a.who, size: 36)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(verbatim: a.name).type(Txt.label).lineLimit(1)
                        Text(verbatim: words).type(Txt.small).lineLimit(1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    HStack(spacing: 6) { ForEach(accounts.prefix(4)) { UsageRings($0, size: 30) } }
                    PhIcon(Ph.gearSix, size: 20, tint: Ui.textMuted)
                }
                .padding(.horizontal, 16).padding(.vertical, 9).contentShape(Rectangle())
            }
            .buttonStyle(RowPress())
            .background(Ui.background)
            .overlay(alignment: .top) { Ui.borderSubtle.frame(height: 1) }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Settings, \(a.name). " + accounts.map(\.usageWords).joined(separator: ". "))
            .accessibilityAddTraits(.isButton)
        }
    }

    private var words: String { repo.me?.member == true ? HomeWords.short(repo.home) ?? "Settings" : "Settings" }
}
