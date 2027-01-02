import SwiftUI
import UIKit

// The carbon's Home on a phone: the AI accounts their silicons think with, what is left of each and when it starts
// over, and (one step away) which model does what. Everything the computer's Home does, in one column.

struct HomeScreen: View {
    private let api = Beetle.api
    /// The first of the two steps to a first silicon: it says what a Home is, and goes on once an account is connected.
    var first: (() -> Void)?
    @State private var problem: String?
    @State private var busy = false
    @State private var connecting: ConnectTo?
    @State private var trying: TryAccount?
    @State private var naming: HomeAccount?
    @State private var removing: HomeAccount?
    @State private var checks: [String: HomeCheck] = [:]
    @State private var fresh: String?
    private var repo: Repo { Beetle.repo }

    init(first: (() -> Void)? = nil) { self.first = first }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if repo.me?.can.home == false {
                    Empty(Ph.houseSimple, "No Home here", "You are a guest on this Beetle, so its AI accounts aren’t yours to change.").padding(.top, 40)
                } else if let home = repo.home {
                    page(home)
                } else if let problem {
                    Empty(Ph.wifiSlash, "Can’t reach your Home", problem) { Btn("Try again", look: .secondary, busy: busy) { Task { await load() } } }.padding(.top, 40)
                } else {
                    Dots().frame(maxWidth: .infinity).padding(80)
                }
            }
            .padding(.horizontal, 14).padding(.bottom, 32)
        }
        .background(Ui.canvas)
        .navigationTitle(first == nil ? "Home" : "New silicon")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load(refresh: true) }
        .task {
            await load()
            if connecting == nil, let left = ConnectSteps.left(repo.home) { connecting = ConnectTo(left: left) }
            // Limits move while silicons work: read again each minute the page is open.
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(60))
                if Beetle.foreground, !busy, connecting == nil { await load() }
            }
        }
        .beetleSheet(item: $connecting) { c in
            HomeConnectSheet(to: c) { id in connecting = nil; if let id { connected(c.steps.provider, id) } }
        }
        .sheet(item: $trying) { HomeTryPage(provider: $0.provider, account: $0.account, standIn: repo.home?.standIn == true) }
        .beetleSheet(item: $naming) { a in HomeNameSheet(account: a) { name in naming = nil; if let name { rename(a, name) } } }
        .confirmationDialog("Remove \(removing?.name ?? "it")?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), titleVisibility: .visible, presenting: removing) { a in
            Button("Remove", role: .destructive) { remove(a) }
            Button("Cancel", role: .cancel) {}
        } message: { a in
            Text(HomeWords.removing(a, of: repo.home, silicons: repo.silicons.contains { $0.role != "guest" }))
        }
    }

    // ---------- the page ----------

    @ViewBuilder private func page(_ home: HomeView) -> some View {
        let with = home.providers.filter { !$0.accounts.isEmpty }, none = with.isEmpty
        if first != nil {
            VStack(alignment: .leading, spacing: 6) {
                FirstSteps(at: 1).padding(.bottom, 14)
                Text(verbatim: FirstHome.title).type(Txt.heading).accessibilityAddTraits(.isHeader)
                Text(verbatim: FirstHome.text).type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, 4).padding(.top, 18).padding(.bottom, 4)
        } else if none {
            VStack(alignment: .leading, spacing: 6) {
                Text("What should your silicons think with?").type(Txt.heading)
                Text("Connect an AI account you already pay for. One is enough to start. You sign in on its own page, right here.").type(Txt.body.color(Ui.secondary))
            }
            .padding(.horizontal, 4).padding(.top, 18).padding(.bottom, 4)
        }
        if let say = HomeWords.note(home, problem) {
            Text(verbatim: say.0).type(Txt.body.color(say.1.ink)).frame(maxWidth: .infinity, alignment: .leading).padding(12).background(say.1.tint, in: Shapes.container).padding(.top, 14)
        }
        ForEach(with) { p in
            SectionLabel(p.name)
            VStack(spacing: 10) {
                ForEach(p.accounts) { a in
                    HomeAccountCard(provider: p, account: a, check: checks[a.id], fresh: fresh == a.id, connect: { connect(p, a.id) }, tryIt: { trying = TryAccount(provider: p, account: a) },
                                    ping: { ping(a) }, rename: { naming = a }, remove: { removing = a })
                }
            }
        }
        if !none, first == nil {
            SectionLabel("What they are for")
            Card {
                ListRow("Which model does what", detail: "The models each kind of work tries, and in which order", icon: Ph.stack, chevron: true, divider: false) { Beetle.nav.go(.homeModels) }
            }
        }
        add(home, first: none)
        if let first {
            FirstHomeFoot(home: home, done: first).padding(.horizontal, 4).padding(.top, 22)
        } else if home.ready, repo.firstSilicon {
            Btn("Make your first silicon", look: .accent, icon: Ph.plus, big: true, stretch: true) { Beetle.nav.go(.newSilicon(resume: nil)) }.padding(.top, 22)
        }
        if !none, first == nil { HomeActivity(home: home) }
        if let at = When.parse(home.checkedAt), !none, first == nil {
            Text("\(home.live ? "" : "Offline · ")Checked \(at.formatted(date: .omitted, time: .shortened)). Pull down to check again.").type(Txt.tiny).frame(maxWidth: .infinity).padding(.top, 18)
        }
    }

    /// Every provider there is: the ones everybody knows, then the ones that run many companies' models.
    private func add(_ home: HomeView, first: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            if !first { SectionLabel("Add an account") }
            Card {
                let all = home.providers.filter(\.known) + home.providers.filter { !$0.known }
                ForEach(all) { p in
                    ListRow(p.name, detail: HomeWords.about(p), divider: p != all.last, action: { connect(p, nil) }, leading: {
                        ProviderMark(id: p.id, size: 22).frame(width: 36, height: 36).background(Ui.muted, in: Shapes.control)
                    }, trailing: { if p.ready { PhIcon(Ph.plus, size: 18, tint: Ui.accent) } })
                    .opacity(p.ready ? 1 : 0.55)
                }
            }
            .padding(.top, first ? 18 : 0)
        }
    }

    // ---------- what is done ----------

    private func load(refresh: Bool = false) async {
        guard repo.me?.can.home != false else { return }
        busy = true
        do { try await repo.readHome(refresh: refresh); problem = nil } catch { if !(error is CancellationError) { problem = error.saying } }
        if repo.silicons.isEmpty { await repo.loadSilicons() }
        busy = false
    }

    private func connect(_ p: Provider, _ account: String?) {
        Feel.tap()
        guard p.ready else { Toast.show(p.message.isBlank ? "\(p.name) isn’t installed on this Home yet." : p.message); return }
        connecting = ConnectTo(p, account: account)
    }

    private func connected(_ p: Provider, _ id: String) {
        Toast.show("\(p.name) is connected.")
        fresh = id
        checks[id] = nil
        Task { await load(); try? await Task.sleep(for: .seconds(4)); fresh = nil }
    }

    private func ping(_ a: HomeAccount) {
        Feel.tap()
        checks[a.id] = .looking
        Task {
            do { let r = try await api.post("/api/home/accounts/\(a.id.enc)/ping"); checks[a.id] = .said(r.b("ok"), r.s("message")) } catch { checks[a.id] = .said(false, error.saying) }
            if case .said(let ok, _) = checks[a.id] { ok ? Feel.success() : Feel.warn() }
        }
    }

    private func rename(_ a: HomeAccount, _ name: String) {
        guard name != a.name else { return }
        Task {
            do { try await api.patch("/api/home/accounts/\(a.id.enc)", .of(["name": name])) } catch { Toast.show(error.saying) }
            await load()
        }
    }

    private func remove(_ a: HomeAccount) {
        Task {
            do { try await api.delete("/api/home/accounts/\(a.id.enc)"); checks[a.id] = nil; Toast.show("\(a.name) was removed.") } catch { Toast.show(error.saying) }
            await load()
        }
    }
}

struct TryAccount: Identifiable { var provider: Provider; var account: HomeAccount; var id: String { account.id } }
/// What a check of an account says: still looking, or its answer.
enum HomeCheck: Equatable { case looking, said(Bool, String) }

/// What a Home says of itself, for the phone's pages.
enum HomeWords {
    static func note(_ h: HomeView, _ problem: String?) -> (String, Ui.Tone)? {
        if !h.omni { return ("This Beetle can’t run any models yet: Omni isn’t installed on it.", Ui.coral) }
        if !h.live { return ("Your Home is offline. Pull down to reconnect.", Ui.amber) }
        if let problem { return (problem + " Showing what was read last.", Ui.amber) }
        if !h.limits { return ("Account limits are unavailable right now.", Ui.amber) }
        return h.standIn ? ("Accounts, replies and activity are simulated in stand-in mode.", Ui.amber) : nil
    }

    static func about(_ p: Provider) -> String? {
        if !p.ready { return p.message.nilIfBlank ?? "Not installed on this Home yet" }
        if !p.accounts.isEmpty { return p.accounts.count == 1 ? "One is connected. Add another" : "\(p.accounts.count) are here. Add another" }
        return p.about.nilIfBlank ?? p.by.map { "By \($0)" }
    }

    static func removing(_ a: HomeAccount, of h: HomeView?, silicons: Bool) -> String {
        a.connected && silicons && h?.accounts.filter(\.connected).count == 1
            ? "It’s the only account in your Home. Your silicons can’t think until you connect another." : "Your silicons stop using it. You can connect it again any time."
    }

    /// One line for the foot of the chats and the top of Settings.
    static func short(_ h: HomeView?) -> String? {
        guard let h else { return nil }
        let on = h.accounts.filter(\.connected)
        if h.accounts.isEmpty { return "Connect an AI account" }
        if on.isEmpty || on.count < h.accounts.count { let n = h.accounts.count - on.count; return n == 1 ? "An account is signed out" : "\(n) accounts are signed out" }
        guard let low = on.compactMap({ a in a.tightest.flatMap { m in m.leftPct.map { (a, $0) } } }).min(by: { $0.1 < $1.1 }) else { return on.count == 1 ? "1 account connected" : "\(on.count) accounts connected" }
        return low.1 <= 30 ? "\(low.0.name): \(low.1)% left" : on.count == 1 ? "\(low.1)% left" : "\(on.count) accounts, all fine"
    }
}

/// One account: what is left of each limit and when it starts over, and everything that can be done with it.
struct HomeAccountCard: View {
    var provider: Provider
    var account: HomeAccount
    var check: HomeCheck?
    var fresh = false
    var connect: () -> Void
    var tryIt: () -> Void
    var ping: () -> Void
    var rename: () -> Void
    var remove: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                UsageRings(account, size: 42).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 1) {
                    Text(verbatim: account.name.isBlank ? provider.name : account.name).type(Txt.label).lineLimit(2)
                    if account.named, let plan = account.plan, !plan.isBlank { Text(verbatim: plan).type(Txt.small) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if !account.connected { Badge("Signed out", tone: Ui.amber) }
                Menu {
                    if account.connected {
                        Button(action: ping) { Label("Check that it works", systemImage: "checkmark.circle") }
                        Button(action: tryIt) { Label("Try it in a chat", systemImage: "message") }
                        Button(action: connect) { Label("Sign in again", systemImage: "key") }
                    }
                    Button(action: rename) { Label("Rename", systemImage: "pencil") }
                    Divider()
                    Button(role: .destructive, action: remove) { Label("Remove", systemImage: "trash") }
                } label: { PhIcon(Ph.dotsThree, size: 22, tint: Ui.textMuted).frame(width: 44, height: 44).contentShape(Rectangle()) }
                    .accessibilityLabel("More for \(account.name)")
            }
            if account.connected {
                if account.meters.isEmpty { Text(account.error.isNull ? "No usage reported" : "Usage can’t be read right now").type(Txt.small) }
                ForEach(Array(account.meters.enumerated()), id: \.offset) { _, m in MeterRow(meter: m) }
            } else {
                Btn("Sign in", look: .accent, big: true, stretch: true, action: connect)
            }
            switch check {
            case .looking: HStack(spacing: 8) { Dots(color: Ui.textMuted, dot: 4); Text("Checking sign-in and limits…").type(Txt.small) }
            case .said(let ok, let text):
                HStack(alignment: .top, spacing: 8) {
                    PhIcon(ok ? Ph.checkCircle : Ph.warningCircle, size: 18, tint: ok ? Ui.success : Ui.danger)
                    Text(verbatim: text).type(Txt.small.color(ok ? Ui.success : Ui.danger)).frame(maxWidth: .infinity, alignment: .leading)
                    if !ok { Btn("Sign in again", look: .secondary, action: connect) }
                }
            case nil: EmptyView()
            }
        }
        .padding(14).frame(maxWidth: .infinity, alignment: .leading)
        .background(Ui.raised, in: Shapes.container)
        .overlay { Shapes.container.strokeBorder(fresh ? Ui.green.fill : Ui.border, lineWidth: fresh ? 1.5 : 1) }
        .animation(.snappy, value: fresh)
    }
}

private struct HomeNameSheet: View {
    var account: HomeAccount
    var done: (String?) -> Void
    @State private var name = ""
    @FocusState private var typing: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Name this account").type(Txt.title)
            Field($name, account.name) { save() }.focused($typing).accessibilityLabel("Account name")
            Btn("Save", look: .accent, big: true, stretch: true) { save() }.disabled(name.isBlank)
        }
        .padding(.horizontal, 20).padding(.bottom, 8)
        .onAppear { name = account.name; typing = true }
        .onChange(of: name) { _, n in if n.count > 40 { name = String(n.prefix(40)) } }
    }
    private func save() { let n = name.trimmingCharacters(in: .whitespacesAndNewlines); if !n.isEmpty { done(n) } }
}

/// What the accounts did in the last day, hour by hour.
struct HomeActivity: View {
    var home: HomeView

    var body: some View {
        let rows = home.providers.filter { p in p.usage.map { !p.accounts.isEmpty || $0.requests > 0 || $0.failed > 0 } ?? false }
        if !rows.isEmpty {
            let most = max(1, rows.flatMap { $0.usage!.hours }.max() ?? 1)
            SectionLabel("The last 24 hours")
            Card {
                ForEach(rows) { p in
                    let u = p.usage!
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(spacing: 8) {
                            ProviderMark(id: p.id, size: 16)
                            Text(verbatim: p.name).type(Txt.body).frame(maxWidth: .infinity, alignment: .leading)
                            Text(u.requests == 1 ? "1 request" : "\(u.requests.formatted()) requests").type(Txt.label)
                        }
                        HStack(alignment: .bottom, spacing: 2) {
                            ForEach(0..<24, id: \.self) { i in
                                let n = u.hours.indices.contains(i) ? u.hours[i] : 0
                                RoundedRectangle(cornerRadius: 1.5).fill(n > 0 ? Ui.accent : Ui.muted).frame(height: max(2, 28 * CGFloat(n) / CGFloat(most))).frame(maxWidth: .infinity)
                            }
                        }
                        .frame(height: 28, alignment: .bottom).accessibilityHidden(true)
                        HStack {
                            Text("\(u.tokens.formatted(.number.notation(.compactName))) tokens").type(Txt.tiny)
                            Spacer()
                            if u.failed > 0 { Text("\(u.failed.formatted()) failed").type(Txt.tiny.color(Ui.danger)) }
                        }
                    }
                    .padding(14).accessibilityElement(children: .combine)
                    if p != rows.last { Ui.borderSubtle.frame(height: 1).padding(.leading, 14) }
                }
            }
        }
    }
}

/// A few messages straight to one account, to see that it answers. Kept nowhere: the session ends with the page.
struct HomeTryPage: View {
    private let api = Beetle.api
    var provider: Provider
    var account: HomeAccount
    var standIn: Bool
    @Environment(\.dismiss) private var dismiss
    @State private var models: [HomeModel]?
    @State private var problem: String?
    @State private var model = ""
    @State private var key: String?
    @State private var text = ""
    @State private var lines: [Line] = []
    @State private var busy = false
    @FocusState private var typing: Bool
    struct Line: Identifiable { let id = UUID(); var mine: Bool; var text: String; var note: String?; var bad = false }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 10) {
                    if let problem {
                        Empty(Ph.warningCircle, "It can’t be tried", problem) { Btn("Try again", look: .secondary) { Task { await load() } } }.padding(.top, 30)
                    } else if models == nil {
                        Dots().padding(60)
                    } else if lines.isEmpty {
                        Empty(Ph.chatsCircle, "Say something", standIn ? "This account gives simulated replies." : "Messages go straight to this account and count toward its usage. Nothing of this chat is kept.").padding(.top, 20)
                    }
                    ForEach(lines) { l in
                        VStack(alignment: l.mine ? .trailing : .leading, spacing: 3) {
                            Text(verbatim: l.text).type(Txt.bubble.color(l.bad ? Ui.danger : l.mine ? .white : Ui.ink)).textSelection(.enabled)
                                .padding(.horizontal, 13).padding(.vertical, 8).background(l.bad ? Ui.coral.tint : l.mine ? Ui.accentFill : Ui.otherBubble, in: Squircle(Ui.bubble))
                            if let n = l.note { Text(verbatim: n).type(Txt.tiny).padding(.horizontal, 8) }
                        }
                        .frame(maxWidth: .infinity, alignment: l.mine ? .trailing : .leading).padding(l.mine ? .leading : .trailing, 48)
                    }
                    if busy { Dots().frame(maxWidth: .infinity, alignment: .leading).padding(8) }
                }
                .padding(14)
            }
            .defaultScrollAnchor(.bottom)
            .scrollDismissesKeyboard(.interactively)
            .background(Ui.background)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if let models, !models.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        Menu { ForEach(models) { m in Button { model = m.address } label: { if m.address == model { Label(m.label, systemImage: "checkmark") } else { Text(verbatim: m.label) } } } } label: {
                            PickLabel(text: models.first { $0.address == model }?.label ?? "Model")
                        }
                        .disabled(key != nil || busy).accessibilityLabel("Model")
                        HStack(spacing: 8) {
                            Field($text, "Send a test message", submit: .send) { send() }.focused($typing)
                            IconBtn(Ph.arrowUp, "Send", tint: Ui.onPrimary, size: 42, background: Ui.primary) { send() }.disabled(busy || text.isBlank || model.isEmpty)
                        }
                    }
                    .padding(.horizontal, 14).padding(.vertical, 10).background(Ui.background)
                }
            }
            .navigationTitle(account.name).navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .tint(Ui.accent)
        .task { await load() }
        .onDisappear { if let key { Task { _ = try? await api.delete("/api/home/chats/\(key.enc)") } } }
    }

    private func load() async {
        problem = nil
        do {
            let all = try await api.get("/api/home/targets").array.map(HomeModel.init).filter { $0.account == account.id }
            models = all
            model = all.first?.address ?? ""
            if all.isEmpty { problem = "This account has no models yet. Check its sign-in, and read your Home again." }
        } catch { if !(error is CancellationError) { problem = error.saying } }
    }

    private func send() {
        let say = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !busy, !say.isEmpty, !model.isEmpty else { return }
        text = ""; busy = true
        Feel.send()
        lines.append(.init(mine: true, text: say))
        Task {
            defer { busy = false }
            do {
                if key == nil { key = try await api.post("/api/home/chats", .of(["account": account.id, "address": model])).so("key") }
                let r = try await api.post("/api/home/chats/\((key ?? "").enc)", .of(["text": say]))
                Feel.receive()
                lines.append(.init(mine: false, text: r.s("text"), note: "\(models?.first { $0.address == model }?.label ?? model) · \(String(format: "%.1f", Double(r.i("ms")) / 1000)) s"))
            } catch {
                if let k = key { key = nil; _ = try? await api.delete("/api/home/chats/\(k.enc)") }
                lines.append(.init(mine: false, text: error.saying, note: "The next message starts a new chat.", bad: true))
                if text.isEmpty { text = say }
            }
        }
    }
}
