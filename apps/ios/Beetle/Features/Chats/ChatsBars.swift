import SwiftUI

// What stands over and under the chats: who you are with everything about that, the ways to Settings and to something new,
// and what is left of the AI accounts.

/// Your photo at the top: the accounts on this device, Settings and the way out (AccountSheet.swift). A dot on it says that something
/// waits in another account.
struct AccountButton: View {
    private var repo: Repo { Beetle.repo }
    private var accounts = Accounts.shared

    var body: some View {
        if let a = repo.me?.account {
            let more = accounts.elsewhere
            Button { Feel.tap(); AccountUp.shared.menu = true } label: {
                AccountFace(a.who, repo.me?.space ?? Space(), size: 32, ground: Ui.background).frame(width: 36, height: 36)
                    .overlay(alignment: .topTrailing) { if more > 0 { Circle().fill(Ui.accentFill).frame(width: 10, height: 10).padding(2).background(Ui.background, in: Circle()).offset(x: 2, y: -2) } }
                    .contentShape(Rectangle())
            }
            .accessibilityLabel((["\(a.who.label)\(accounts.says(accounts.now).map { ", \($0)" } ?? ""). Accounts, settings, sign out"] + (more > 0 ? ["\(more) unread in other accounts"] : [])).joined(separator: ". "))
        }
    }
}

/// Under the chats: what is left of each AI account as rings around its company's mark, or what is wrong. It opens Home.
struct UsageFoot: View {
    private var repo: Repo { Beetle.repo }

    var body: some View {
        if repo.me?.can.home == true, !Beetle.nav.finding {
            UsageStrip(accounts: (repo.home?.accounts ?? []).filter(\.connected), words: HomeWords.short(repo.home)) { Feel.tap(); Beetle.nav.home() }
        }
    }
}

struct UsageStrip: View {
    var accounts: [HomeAccount]
    var words: String?
    var go: () -> Void

    var body: some View {
        Button(action: go) {
            HStack(spacing: 12) {
                if accounts.isEmpty { PhIcon(Ph.houseSimple, size: 21, tint: Ui.secondary).frame(width: 30, height: 30) } else { HStack(spacing: 6) { ForEach(accounts.prefix(4)) { UsageRings($0, size: 30) } } }
                Text(verbatim: words ?? "Home").type(Txt.label).lineLimit(2).frame(maxWidth: .infinity, alignment: .leading)
                PhIcon(Ph.caretRight, size: 16, tint: Ui.faint)
            }
            .padding(.horizontal, 16).padding(.vertical, 9).frame(minHeight: 48).contentShape(Rectangle())
        }
        .buttonStyle(RowPress())
        .background(Ui.background)
        .overlay(alignment: .top) { Ui.borderSubtle.frame(height: 1) }
        .accessibilityLabel((["Home", words].compactMap { $0 } + accounts.map(\.usageWords)).joined(separator: ". "))
    }
}
