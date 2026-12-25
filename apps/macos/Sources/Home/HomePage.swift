import SwiftUI

// The carbon's Home: the AI accounts their silicons think with, a column for each provider, and
// (one step away) which model does what.

struct HomePage: View {
    @State private var part = Part.accounts
    @State private var busy: String?
    @State private var problem: String?
    @State private var extra: Set<String> = []
    @State private var connecting: ConnectTo?
    @State private var trying: TryAccount?
    @State private var removing: HomeAccount?
    @State private var checks: [String: Check] = [:]
    @State private var fresh: String?
    private var repo: Repo { Beetle.repo }

    enum Part: Hashable { case accounts, models }
    enum Check: Equatable { case looking, said(Bool, String) }
    struct ConnectTo: Identifiable { var provider: Provider; var account: String?; var id: String { provider.id + (account ?? "") } }
    struct TryAccount: Identifiable { var provider: Provider; var account: HomeAccount; var id: String { account.id } }

    var body: some View {
        PageBody("Home", detail: status, most: 1080, tools: { tools }) {
            if repo.me?.member == false {
                Empty(Ph.houseSimple, "No Home here", "You are a guest on this Beetle, so its AI accounts aren’t yours to change.")
            } else if let view = repo.home {
                notes(view)
                if !view.accounts.isEmpty || part == .models { Segments([(.accounts, "Accounts"), (.models, "Models")], $part).padding(.bottom, 18).padding(.top, 4) }
                if part == .accounts { accounts(view) } else { HomeBoardView(); Activity(view: view).padding(.top, 26) }
            } else if let problem {
                Empty(Ph.wifiSlash, "Can’t reach your Home", problem) { Btn("Try again", look: .secondary) { Task { await load() } } }
            } else {
                Dots().frame(maxWidth: .infinity).padding(80)
            }
        }
        .task {
            await load()
            // Limits move while silicons work: read again each minute the page is open.
            while !Task.isCancelled { try? await Task.sleep(for: .seconds(60)); if NSApp.isActive, busy == nil { await load(quiet: true) } }
        }
        .sheet(item: $connecting) { c in ConnectSheet(provider: c.provider, account: c.account) { id in connecting = nil; if let id { connected(c.provider, id) } } }
        .sheet(item: $trying) { t in TrySheet(provider: t.provider, account: t.account, standIn: repo.home?.standIn == true) { trying = nil } }
        .sheet(item: $removing) { a in
            SheetBody(width: 380) {
                ConfirmSheet(title: "Remove \(a.name)?", text: repo.home?.accounts.filter(\.connected).count == 1 && a.connected && repo.silicons.contains { $0.role != "guest" }
                         ? "It’s the only account in your Home. Your silicons can’t think until you connect another." : "Your silicons stop using it. You can connect it again any time.",
                         yes: "Remove", onYes: { removing = nil; remove(a) }, onNo: { removing = nil })
            }
        }
    }

    private var status: String? {
        if let busy { return busy }
        guard let view = repo.home, let at = When.parse(view.checkedAt) else { return nil }
        if problem != nil { return "Can’t be read right now" }
        return (view.live ? "" : "Offline · ") + "Checked \(at.formatted(date: .omitted, time: .shortened))"
    }

    @ViewBuilder private var tools: some View {
        if part == .accounts, let view = repo.home {
            let rest = view.providers.filter { !shown($0) }
            if !rest.isEmpty {
                Menu {
                    ForEach(rest) { p in Button(p.ready ? p.name : "\(p.name) (not installed)") { withAnimation(.snappy) { _ = extra.insert(p.id) } }.disabled(!p.ready) }
                } label: { HStack(spacing: 5) { Text("More providers").type(Txt.small.color(Ui.ink)); PhIcon(Ph.caretDown, size: 12, tint: Ui.textMuted) }.padding(.horizontal, 11).frame(height: 30).background(Ui.muted, in: Squircle(9)) }
                    .plainMenu().fixedSize()
            }
        }
        IconBtn(Ph.arrowClockwise, "Refresh") { Task { await load(refresh: true) } }.disabled(busy != nil)
    }

    private func shown(_ p: Provider) -> Bool { p.known || !p.accounts.isEmpty || extra.contains(p.id) }

    @ViewBuilder private func notes(_ view: HomeView) -> some View {
        let say: (String, Ui.Tone)? = !view.omni ? ("This Beetle can’t run any models yet: Omni isn’t installed on it.", Ui.coral)
            : !view.live ? ("Your Home is offline. Refresh to reconnect.", Ui.amber)
            : problem.map { ($0 + " Showing what was read last.", Ui.amber) }
            ?? (!view.limits ? ("Account limits are unavailable right now.", Ui.amber) : view.standIn ? ("Accounts, replies and activity are simulated in stand-in mode.", Ui.amber) : nil)
        if let say { Text(say.0).type(Txt.body.color(say.1.ink)).padding(12).frame(maxWidth: .infinity, alignment: .leading).background(say.1.tint, in: Shapes.container).padding(.bottom, 14) }
        if view.accounts.isEmpty && part == .accounts {
            VStack(alignment: .leading, spacing: 4) {
                Text("What should your silicons think with?").type(Txt.heading)
                Text("Connect an AI account you already pay for. One is enough to start.").type(Txt.body.color(Ui.secondary))
            }
            .padding(.top, 10).padding(.bottom, 20)
        }
    }

    @ViewBuilder private func accounts(_ view: HomeView) -> some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 250, maximum: 380), spacing: 14, alignment: .top)], alignment: .leading, spacing: 14) {
            ForEach(view.providers.filter(shown)) { p in
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 10) {
                        ProviderMark(id: p.id).frame(width: 32, height: 32).background(Ui.raised, in: Shapes.control).overlay { Shapes.control.strokeBorder(Ui.borderSubtle) }
                        VStack(alignment: .leading, spacing: 0) { Text(verbatim: p.name).type(Txt.label); if !p.known && !p.about.isBlank { Text(verbatim: p.about).type(Txt.tiny).lineLimit(2) } }
                        Spacer(minLength: 0)
                    }
                    .help(p.by.map { "\(p.name) by \($0)" } ?? p.about)
                    ForEach(p.accounts) { a in
                        AccountCard(provider: p, account: a, check: checks[a.id], fresh: fresh == a.id, connect: { connect(p, a.id) }, tryIt: { trying = .init(provider: p, account: a) },
                                    ping: { ping(a) }, rename: { rename(a, $0) }, remove: { removing = a })
                    }
                    if p.ready {
                        Btn(p.accounts.isEmpty ? "Connect \(p.name)" : "Add account", look: p.accounts.isEmpty ? .primary : .ghost, icon: Ph.plus, stretch: true) { connect(p, nil) }
                    } else {
                        Text(p.message.isBlank ? "Not installed yet" : p.message).type(Txt.small)
                    }
                }
                .padding(12).background(Ui.canvas, in: Shapes.container).overlay { Shapes.container.strokeBorder(Ui.borderSubtle) }
            }
        }
        if !view.accounts.isEmpty {
            Activity(view: view).padding(.top, 26)
        }
        if view.ready && !repo.silicons.contains(where: { $0.role != "guest" }) {
            HStack { Spacer(); Btn("Make your first silicon", look: .accent, icon: Ph.arrowRight, big: true) { Beetle.nav.go(.newSilicon(resume: nil)) } }.padding(.top, 24)
        }
    }

    private func load(refresh: Bool = false, quiet: Bool = false) async {
        guard repo.me?.member != false else { return }
        if !quiet { busy = repo.home == nil ? "Opening your Home…" : "Checking accounts and limits…" }
        do { try await repo.readHome(refresh: refresh); problem = nil } catch { if !(error is CancellationError) { problem = error.saying } }
        busy = nil
        if refresh && part == .models { await HomeLanes.shared.read() }
    }

    private func connect(_ p: Provider, _ account: String?) {
        guard p.ready else { Toast.show(p.message.isBlank ? "\(p.name) isn’t installed on this Home yet." : p.message); return }
        connecting = .init(provider: p, account: account)
    }

    private func connected(_ p: Provider, _ id: String) {
        Toast.show("\(p.name) is connected.")
        fresh = id
        checks[id] = nil
        Task { await load(); try? await Task.sleep(for: .seconds(4)); fresh = nil }
    }

    private func ping(_ a: HomeAccount) {
        checks[a.id] = .looking
        Task {
            do { let r = try await Beetle.api.post("/api/home/accounts/\(a.id.enc)/ping"); checks[a.id] = .said(r.b("ok"), r.s("message")) } catch { checks[a.id] = .said(false, error.saying) }
        }
    }

    private func rename(_ a: HomeAccount, _ name: String) {
        Task {
            do { try await Beetle.api.patch("/api/home/accounts/\(a.id.enc)", .of(["name": name])) } catch { Toast.show(error.saying) }
            await load(quiet: true)
        }
    }

    private func remove(_ a: HomeAccount) {
        busy = "Removing \(a.name)…"
        Task {
            do { try await Beetle.api.delete("/api/home/accounts/\(a.id.enc)"); checks[a.id] = nil; Toast.show("\(a.name) was removed.") } catch { Toast.show(error.saying) }
            await load()
        }
    }
}

/// One account: its name (click to rename), what is left of each limit, and a menu for the rest.
struct AccountCard: View {
    var provider: Provider
    var account: HomeAccount
    var check: HomePage.Check?
    var fresh = false
    var connect: () -> Void
    var tryIt: () -> Void = {}
    var ping: () -> Void = {}
    var rename: (String) -> Void = { _ in }
    var remove: () -> Void = {}
    @State private var name: String?
    @FocusState private var typing: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 7) {
                if account.connected { Circle().fill(Ui.green.fill).frame(width: 7, height: 7).accessibilityLabel("Connected") }
                if name != nil {
                    TextField("Account name", text: Binding(get: { name ?? "" }, set: { name = String($0.prefix(40)) })).textFieldStyle(.plain).type(Txt.label).focused($typing)
                        .onSubmit(keep).onExitCommand { name = nil }.onChange(of: typing) { if !typing { keep() } }
                } else {
                    Button { startNaming() } label: { Text(verbatim: account.name.isBlank ? provider.name : account.name).type(Txt.label).lineLimit(1) }.buttonStyle(PlainPress()).help("Rename")
                }
                Spacer(minLength: 0)
                if !account.connected { Badge("Signed out", tone: Ui.amber) }
                Menu {
                    if account.connected {
                        Button("Check That It Works", action: ping)
                        Button("Try It in a Chat…", action: tryIt)
                        Divider()
                        Button("Sign In Again…", action: connect)
                    }
                    Button("Rename") { startNaming() }
                    Divider()
                    Button("Remove…", role: .destructive, action: remove)
                } label: { PhIcon(Ph.dotsThree, size: 16, tint: Ui.textMuted).frame(width: 24, height: 24).contentShape(Rectangle()).aloneInMenu() }
                    .plainMenu().fixedSize().accessibilityLabel("More for \(account.name)")
            }
            if account.named, let plan = account.plan, !plan.isBlank { Text(verbatim: plan).type(Txt.tiny) }
            if account.connected {
                if account.meters.isEmpty { Text(account.error.isNull ? "No usage reported" : "Usage can’t be read right now").type(Txt.small) }
                ForEach(Array(account.meters.enumerated()), id: \.offset) { _, m in MeterRow(meter: m) }
                switch check {
                case .looking: HStack(spacing: 8) { Dots(color: Ui.textMuted, dot: 4); Text("Checking sign-in and limits…").type(Txt.small) }
                case .said(let ok, let text):
                    HStack(alignment: .top, spacing: 6) { PhIcon(ok ? Ph.checkCircle : Ph.warningCircle, size: 15, tint: ok ? Ui.success : Ui.danger); Text(verbatim: text).type(Txt.small.color(ok ? Ui.success : Ui.danger)) }
                case nil: EmptyView()
                }
            } else {
                Btn("Sign in", look: .accent, action: connect)
            }
        }
        .padding(12).frame(maxWidth: .infinity, alignment: .leading)
        .background(Ui.raised, in: Shapes.container)
        .overlay { Shapes.container.strokeBorder(fresh ? Ui.green.fill : Ui.borderSubtle, lineWidth: fresh ? 1.5 : 1) }
    }

    private func startNaming() { name = account.name; typing = true }
    private func keep() {
        guard let n = name?.trimmingCharacters(in: .whitespacesAndNewlines) else { return }
        name = nil
        if !n.isEmpty && n != account.name { rename(n) }
    }
}

/// Fine, running low, nearly out.
func usageLevel(_ pct: Int?) -> Ui.Tone? {
    guard let pct else { return nil }
    return pct <= 10 ? Ui.coral : pct <= 30 ? Ui.amber : Ui.green
}

/// One limit, like a battery: a full green bar means plenty left.
struct MeterRow: View {
    var meter: Meter
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack { Text(verbatim: meter.label ?? "Limit").type(Txt.small.color(Ui.secondary)); Spacer(); Text(verbatim: words).type(Txt.small.color(Ui.ink).weight(600)).contentTransition(.numericText()) }
            if let left = meter.leftPct {
                GeometryReader { g in
                    ZStack(alignment: .leading) { Capsule().fill(Ui.muted); Capsule().fill(usageLevel(left)?.fill ?? Ui.accent).frame(width: g.size.width * CGFloat(max(2, min(100, left))) / 100) }
                }
                .frame(height: 6).animation(.snappy, value: left)
            }
            if let at = When.parse(meter.resetAt) { Text("Resets in \(Self.until(at))").type(Txt.tiny) }
        }
        .accessibilityElement(children: .combine)
    }

    private var words: String {
        if let left = meter.leftPct { return "\(left)% left" }
        if let r = meter.remaining { return "\(Int(r)) \(meter.unit == "ratio" ? "" : meter.unit ?? "") left".split(separator: " ").joined(separator: " ") }
        return ""
    }

    /// "2 h 14 min", "3 days", "40 min": how long until a limit starts over.
    static func until(_ at: Date) -> String {
        let s = at.timeIntervalSinceNow
        if s <= 60 { return "under a minute" }
        if s < 3600 { return "\(Int((s / 60).rounded())) min" }
        if s < 86400 { let h = Int(s / 3600), m = Int((s.truncatingRemainder(dividingBy: 3600) / 60).rounded()); return m > 0 ? "\(h) h \(m) min" : "\(h) h" }
        let d = Int((s / 86400).rounded())
        return d == 1 ? "1 day" : "\(d) days"
    }
}

/// What the accounts did in the last day, hour by hour.
private struct Activity: View {
    var view: HomeView
    var body: some View {
        let rows = view.providers.filter { p in p.usage.map { !p.accounts.isEmpty || $0.requests > 0 || $0.failed > 0 } ?? false }
        if !rows.isEmpty {
            let most = max(1, rows.flatMap { $0.usage!.hours }.max() ?? 1), total = rows.reduce(0) { $0 + $1.usage!.requests }
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .firstTextBaseline) { Text("Activity").type(Txt.title); Text("Last 24 hours").type(Txt.small); Spacer(); Text(total == 1 ? "1 request" : "\(total.formatted()) requests").type(Txt.label) }
                ForEach(rows) { p in
                    HStack(spacing: 14) {
                        HStack(spacing: 8) { ProviderMark(id: p.id, size: 16); Text(verbatim: p.name).type(Txt.body).lineLimit(1) }.frame(width: 130, alignment: .leading)
                        HStack(alignment: .bottom, spacing: 2) {
                            ForEach(0..<24, id: \.self) { i in
                                let n = p.usage!.hours.indices.contains(i) ? p.usage!.hours[i] : 0
                                RoundedRectangle(cornerRadius: 1.5).fill(n > 0 ? Ui.accent : Ui.muted).frame(height: max(2, 26 * CGFloat(n) / CGFloat(most))).frame(maxWidth: 12).help("\(24 - i) h ago · \(n.formatted()) \(n == 1 ? "request" : "requests")")
                            }
                        }
                        .frame(maxWidth: .infinity, minHeight: 26, alignment: .bottomLeading).accessibilityHidden(true)
                        Text("\(p.usage!.requests.formatted())").type(Txt.label).frame(width: 54, alignment: .trailing)
                        Text("\(p.usage!.tokens.formatted(.number.notation(.compactName))) tokens").type(Txt.small).frame(width: 92, alignment: .trailing)
                        Text(p.usage!.failed > 0 ? "\(p.usage!.failed.formatted()) failed" : "").type(Txt.small.color(Ui.danger)).frame(width: 66, alignment: .trailing)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
            .padding(16).background(Ui.canvas, in: Shapes.container).overlay { Shapes.container.strokeBorder(Ui.borderSubtle) }
        }
    }
}

/// How much of each AI account is left: the short look (Home has the same, and changes it).
struct UsagePage: View {
    @State private var problem: String?
    var body: some View {
        let providers = (Beetle.repo.home?.providers ?? []).filter { !$0.accounts.isEmpty }
        PageBody("Usage", detail: "What is left of each plan, and when it starts over", tools: { Btn("Open Home", look: .secondary, icon: Ph.houseSimple) { Beetle.nav.go(.home) } }) {
            if Beetle.repo.me?.member == false { Empty(Ph.gauge, "No Home here", "Usage is for the AI accounts in your own Home.") }
            else if Beetle.repo.home == nil { if let problem { Empty(Ph.wifiSlash, "Can’t reach Beetle", problem) { Btn("Try again", look: .secondary) { Task { await load() } } } } else { Dots().frame(maxWidth: .infinity).padding(60) } }
            else if providers.isEmpty { Empty(Ph.gauge, "No AI accounts yet", "Connect one in your Home.") { Btn("Open Home") { Beetle.nav.go(.home) } } }
            else {
                ForEach(providers) { p in
                    SectionLabel(p.name)
                    VStack(spacing: 10) { ForEach(p.accounts) { a in AccountCard(provider: p, account: a, connect: { Beetle.nav.go(.home) }) } }
                }
            }
        }
        .task { await load() }
    }
    private func load() async { do { try await Beetle.repo.readHome(); problem = nil } catch { problem = error.saying } }
}
