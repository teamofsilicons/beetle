import SwiftUI

// How much of each AI account in the carbon's Home is left, and when it starts over.

private let usageLogos = ["claude": "Logo-claude", "codex": "Logo-openai", "agy": "Logo-antigravity", "gemini": "Logo-gemini"]

/// Fine, running low, nearly out (web/home.js levelOf).
func usageLevel(_ pct: Int?) -> Ui.Tone? {
    guard let pct else { return nil }
    if pct <= 10 { return Ui.coral }
    if pct <= 30 { return Ui.amber }
    return Ui.green
}

struct UsageScreen: View {
    private var repo = Beetle.repo
    @State private var failed = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                let providers = (repo.home?.providers ?? []).filter { !$0.accounts.isEmpty }
                if repo.me?.member == false {
                    Empty(Ph.gauge, "No Home here", "Usage is for the AI accounts in your own Home.").padding(.top, 40)
                } else if repo.home == nil {
                    if failed {
                        Empty(Ph.wifiSlash, "Can’t reach Beetle", "Usage couldn’t be read.") {
                            Btn("Try again", look: .secondary) { Task { await reload() } }
                        }
                        .padding(.top, 40)
                    } else {
                        Dots().frame(maxWidth: .infinity).padding(60)
                    }
                } else if providers.isEmpty {
                    Empty(Ph.gauge, "No AI accounts yet", "Connect one in your Home on a computer.") {
                        Btn("How to set it up", look: .secondary) { Beetle.nav.go(.homeSetup) }
                    }
                    .padding(.top, 40)
                } else {
                    Text("How much of each plan is left, and when it starts over.").type(Txt.small).padding(.leading, 4).padding(.top, 6)
                    ForEach(providers) { p in
                        SectionLabel(p.name)
                        VStack(spacing: 10) {
                            ForEach(p.accounts, id: \.id) { a in UsageAccountCard(provider: p, account: a) }
                        }
                    }
                    Card {
                        ListRow("Home", detail: "Add an account, sign in again, rename or remove one", icon: Ph.houseSimple, chevron: true, divider: false, action: { HomePage.open() })
                    }
                    .padding(.top, 22)
                }
            }
            .padding(.horizontal, 14).padding(.bottom, 28)
        }
        .background(Ui.canvas)
        .navigationTitle("Usage")
        .navigationBarTitleDisplayMode(Beetle.nav.wide ? .inline : .large)
        .refreshable { await reload() }
        .task { await reload() }
    }

    private func reload() async {
        let got = await repo.loadHome()
        failed = got == nil && repo.home == nil
        // The usage widget draws from what was just read.
        if got != nil { Bridge.save() }
    }
}

private struct UsageAccountCard: View {
    var provider: Provider
    var account: HomeAccount

    private var tight: Int? { account.meters.compactMap(\.leftPct).min() }

    var body: some View {
        Card {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 10) {
                    ZStack {
                        if let logo = usageLogos[provider.id] {
                            Image(logo).resizable().scaledToFit().frame(width: 18, height: 18)
                        } else {
                            PhIcon(Ph.plugs, size: 18, tint: Ui.secondary)
                        }
                    }
                    .frame(width: 30, height: 30)
                    .background(Ui.muted, in: Shapes.control)
                    .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(account.name.isBlank ? provider.name : account.name).type(Txt.label).lineLimit(1)
                        if let plan = account.plan, !plan.isBlank { Text(plan).type(Txt.tiny) }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    if !account.connected {
                        Badge("Signed out", tone: Ui.amber)
                    } else if account.meters.isEmpty {
                        Badge("Connected", tone: Ui.green)
                    } else if let tight {
                        Badge("\(tight)% left", tone: usageLevel(tight))
                    }
                }
                if account.connected && !account.meters.isEmpty {
                    VStack(spacing: 12) {
                        ForEach(Array(account.meters.enumerated()), id: \.offset) { _, m in UsageMeterRow(meter: m) }
                    }
                    .padding(.top, 12)
                } else if account.connected {
                    Text(account.error == .null || account.error.string?.isBlank == true ? "No usage reported" : "Usage can’t be read right now").type(Txt.small).padding(.top, 8)
                } else {
                    Text("Signed out").type(Txt.small).padding(.top, 8)
                    Btn("Sign in again", look: .secondary, icon: Ph.signIn) { HomePage.open() }.padding(.top, 8)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(14)
        }
        .accessibilityElement(children: account.connected ? .combine : .contain)
    }
}

/// One limit, like a battery: a full green bar means plenty left.
struct UsageMeterRow: View {
    var meter: Meter
    @State private var shown = false

    private var words: String {
        if let left = meter.leftPct { return "\(left)% left" }
        if let r = meter.remaining {
            let unit = meter.unit == "ratio" ? "" : (meter.unit ?? "")
            return "\(Int(r)) \(unit) left".split(separator: " ").joined(separator: " ")
        }
        return ""
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(meter.label ?? "Limit").type(Txt.small.color(Ui.secondary)).frame(maxWidth: .infinity, alignment: .leading)
                Text(words).type(Txt.small.color(Ui.ink).weight(600)).contentTransition(.numericText())
            }
            if let left = meter.leftPct {
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Ui.muted)
                        Capsule().fill(usageLevel(left)?.fill ?? Ui.accent)
                            .frame(width: geo.size.width * CGFloat(shown ? max(2, min(100, left)) : 0) / 100)
                    }
                }
                .frame(height: 6)
                .padding(.top, 6)
                .animation(.spring(response: 0.6, dampingFraction: 0.85), value: left)
                .accessibilityHidden(true)
            }
            if let reset = meter.resetAt, !reset.isBlank {
                Text("Resets in \(When.until(reset))").type(Txt.tiny).padding(.top, 4)
            }
        }
        .onAppear { withAnimation(.spring(response: 0.7, dampingFraction: 0.85).delay(0.05)) { shown = true } }
    }
}
