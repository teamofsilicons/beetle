import SwiftUI

/// The foot of the chat list, two buttons. Left who you are, and in which organization: the accounts on this Mac, Settings and the
/// way out. Right what is left of the AI accounts your silicons think with, each as its company's mark inside rings; resting on one
/// says whose it is and when it starts over, and a press opens Home. When something is wrong with Home that button says so.
struct FootPanel: View {
    private var repo: Repo { Beetle.repo }
    private var accounts: Accounts { .shared }

    var body: some View {
        if let a = repo.me?.account {
            let sees = repo.me?.can.home == true, bad = FootSay.trouble(repo.home, member: sees)
            HStack(spacing: 4) {
                FootAccount(who: a.who, place: repo.me?.org?.name ?? (accounts.several ? "Individual" : nil), more: accounts.elsewhere, bare: bad != nil) { AccountMenu.make() }
                if sees { FootUsage(bad: bad, shown: bad == nil ? FootSay.nearest(repo.home?.accounts.filter(\.connected) ?? []) { $0.rings.map(\.left).min() } : []) { Beetle.nav.home() } }
            }
            .padding(Paper.gap)
            .task(id: sees) {
                guard sees else { return }
                // What is left moves while silicons work.
                while !Task.isCancelled { if NSApp.isActive || repo.home == nil { _ = try? await repo.readHome() }; try? await Task.sleep(for: .seconds(120)) }
            }
        }
    }
}

/// What the photo at the foot opens: the account in use, the others here, one more, and what there is to do with this one. Somebody
/// with one account and no organization sees what there always was, and "Add an account".
@MainActor
enum AccountMenu {
    static func make() -> BeetleMenu {
        let all = Accounts.shared, me = Beetle.repo.me, several = all.several, org = me?.org
        guard let mine = all.current ?? all.rows.first else { return BeetleMenu() }
        var groups: [[BeetleMenu.Line]] = []
        groups.append([.init(mine.who.label, mine.who, mine.space, detail: several || org != nil ? "\(AccountWords.bare(mine.owner.accountId)) · \(mine.detail)" : nil, on: true) { SettingsPlace.shared.show() }])
        var more: [BeetleMenu.Line] = all.rows.filter { $0.owner != mine.owner }.map { a in
            .init(a.place, a.who, a.space, detail: AccountWords.under(a), count: a.state == .ok ? a.unread : 0, hushed: a.state == .ok && a.muted) { all.choose(a) }
        }
        for i in all.near?.invites ?? [] { more.append(.init("\(i.name) invited you", Ph.envelopeSimple) { Begin.shared.open(.invited(i.id)) }) }
        more.append(.init("Add an account…", Ph.plus) { Begin.shared.open(.add) })
        groups.append(more)
        var about: [BeetleMenu.Line] = []
        if several || org != nil {
            about.append(mine.muted ? .init("Unmute this account", Ph.bell) { all.mute(false) } : .init("Mute this account…", Ph.bellSlash) { mute() })
        }
        if let org { about.append(.init("\(org.name) settings", Ph.buildings) { Beetle.nav.org(OrgRoute(.overview)) }) }
        about.append(.init("Settings", Ph.gearSix) { SettingsPlace.shared.show() })
        groups.append(about)
        var out: [BeetleMenu.Line] = [.init(several ? "Sign out of this account" : "Sign out", Ph.signOut) { SignOut.ask() }]
        if several { out.append(.init("Sign out of all", Ph.signOut) { SignOut.ask(all: true) }) }
        groups.append(out)
        return BeetleMenu(groups: groups)
    }

    /// For how long.
    private static func mute() {
        guard let window = Windows.mainWindow else { return }
        BeetleMenu(groups: [MuteChoices.lines.map(BeetleMenu.Line.init)]).open(.pointer, over: window)
    }
}
