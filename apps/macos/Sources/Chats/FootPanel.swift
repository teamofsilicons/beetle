import SwiftUI

/// The foot of the chat list, two buttons. Left who you are: the accounts on this Mac, Settings and the way out. Right what is
/// left of the AI accounts your silicons think with, each as its company's mark inside rings; resting on one says whose it is
/// and when it starts over, and a press opens Home. When something is wrong with Home that button says so.
struct FootPanel: View {
    private var repo: Repo { Beetle.repo }

    var body: some View {
        if let a = repo.me?.account {
            let member = repo.me?.member == true, bad = FootSay.trouble(repo.home, member: member)
            HStack(spacing: 4) {
                FootAccount(who: a.who) { AccountMenu.of(Accounts.here, now: Accounts.now) }
                if member { FootUsage(bad: bad, shown: bad == nil ? FootSay.nearest(repo.home?.accounts.filter(\.connected) ?? []) { $0.rings.map(\.left).min() } : []) { Beetle.nav.home() } }
            }
            .padding(6)
            .task(id: member) {
                guard member else { return }
                // What is left moves while silicons work.
                while !Task.isCancelled { if NSApp.isActive || repo.home == nil { _ = try? await repo.readHome() }; try? await Task.sleep(for: .seconds(120)) }
            }
        }
    }
}

/// What the photo at the foot opens.
@MainActor
enum AccountMenu {
    static func of(_ all: [AccountHere], now: AccountHere.ID?) -> BeetleMenu {
        BeetleMenu(groups: [
            all.map { a in .init(a.who, detail: a.detail, on: a.id == now) { Accounts.choose(a) } },
            [.init("Settings", Ph.gearSix) { SettingsPlace.shared.show() }],
            [.init("Sign out", Ph.signOut) { SignOut.ask() }],
        ])
    }
}
