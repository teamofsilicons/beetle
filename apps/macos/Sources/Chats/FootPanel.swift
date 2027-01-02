import SwiftUI

/// The foot of the chat list: who you are, and what is left of the AI accounts your silicons think with, each as its
/// company's mark inside rings. Resting on one says whose it is and when it starts over. Pressed, it opens Settings; when
/// something is wrong with Home it says so under the name, and opens Settings there.
struct FootPanel: View {
    private var repo: Repo { Beetle.repo }
    @State private var over: HomeAccount?
    @State private var resting: Task<Void, Never>?

    var body: some View {
        if let a = repo.me?.account {
            let bad = FootSay.trouble(repo.home, member: repo.me?.member == true)
            let shown = bad == nil && repo.me?.member == true ? FootSay.nearest(repo.home?.accounts.filter(\.connected) ?? []) { $0.rings.map(\.left).min() } : []
            Button { over = nil; SettingsPlace.shared.show(bad == nil ? nil : SettingsSpot(.home)) } label: {
                HStack(spacing: 9) {
                    Avatar(a.who, size: 28)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(a.who.label).type(Txt.label).lineLimit(1)
                        if let bad { HStack(spacing: 4) { PhIcon(Ph.warningCircle, size: 12, tint: Ui.warning); Text(bad).type(Txt.tiny.color(Ui.warning)).lineLimit(1) } }
                    }
                    Spacer(minLength: 4)
                    HStack(spacing: 6) { ForEach(shown) { a in UsageRings(a, size: 28).onHover { rest(on: $0 ? a : nil) } } }
                    if shown.isEmpty { PhIcon(Ph.gearSix, size: 18, tint: bad == nil ? Ui.secondary : Ui.warning).padding(.trailing, 4) }
                }
                .padding(.horizontal, 8).frame(minHeight: 44)
            }
            .buttonStyle(RowPress(radius: 10)).padding(6)
            .overlay(alignment: .topTrailing) {
                if let over { UsageTip(account: over).padding(.trailing, 8).alignmentGuide(.top) { $0[.bottom] + 2 }.transition(.opacity).allowsHitTesting(false) }
            }
            .accessibilityLabel((["\(a.who.label). Settings", bad].compactMap { $0 } + shown.map(\.usageWords)).joined(separator: ". "))
            .task(id: repo.me?.member) {
                guard repo.me?.member == true else { return }
                // What is left moves while silicons work.
                while !Task.isCancelled { if NSApp.isActive || repo.home == nil { _ = try? await repo.readHome() }; try? await Task.sleep(for: .seconds(120)) }
            }
        }
    }

    private func rest(on a: HomeAccount?) {
        resting?.cancel()
        guard let a else { withAnimation(.easeOut(duration: 0.1)) { over = nil }; return }
        resting = Task { try? await Task.sleep(for: .milliseconds(over == nil ? 250 : 0)); if !Task.isCancelled { withAnimation(.easeOut(duration: 0.12)) { over = a } } }
    }
}

/// An account's limits, one a line: how much is left and when it starts over.
private struct UsageTip: View {
    var account: HomeAccount
    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            HStack(spacing: 7) { ProviderMark(id: account.provider, size: 15); Text(verbatim: account.name).type(Txt.label).lineLimit(1) }
            if account.meters.isEmpty { Text("No limits known").type(Txt.small) }
            ForEach(Array(account.meters.enumerated()), id: \.offset) { _, m in
                if let left = m.leftPct {
                    HStack(alignment: .top, spacing: 8) {
                        Circle().fill(usageLevel(left)?.fill ?? Ui.accent).frame(width: 7, height: 7).padding(.top, 5)
                        VStack(alignment: .leading, spacing: 0) { Text(verbatim: m.label?.nilIfBlank ?? "Limit").type(Txt.small.color(Ui.ink)); if let at = m.resetAt, !at.isBlank { Text("Resets in \(When.until(at))").type(Txt.tiny) } }
                        Spacer(minLength: 14)
                        Text("\(left)% left").type(Txt.small.color(Ui.ink).weight(550))
                    }
                }
            }
        }
        .padding(11).frame(width: 222, alignment: .leading)
        .background(Ui.background, in: Shapes.container).overlay { Shapes.container.strokeBorder(Ui.border) }.shadow(color: .black.opacity(0.14), radius: 14, y: 4)
    }
}
