import SwiftUI

// The accounts on an iPhone and an iPad: the sheet behind the photo, and what is over every page about the accounts themselves.

/// What is up of it.
@MainActor
@Observable
final class AccountUp {
    static let shared = AccountUp()
    /// The sheet behind the photo.
    var menu = false
}

/// The pages that are over everything, what is asked about an account, and the question before signing out. One sheet for all of
/// it, so one can take the other's place.
struct AccountHost: ViewModifier {
    private var accounts = Accounts.shared
    private var begin = Begin.shared
    private var up = AccountUp.shared

    private enum Up: Identifiable, Hashable { case menu, begin, ask(AccountAsk), note(OrgIn.Note); var id: Self { self } }
    private var shown: Up? {
        // (Somebody who hasn't chosen yet has these pages in place of the chats, not over them.)
        if !begin.path.isEmpty, !begin.first { return .begin }
        if let ask = accounts.asking { return .ask(ask) }
        if let n = OrgIn.shared.note { return .note(n) }
        return up.menu ? .menu : nil
    }

    func body(content: Content) -> some View {
        content
            .sheet(item: Binding { shown } set: { now in
                guard now == nil else { return }
                // Put away by hand: whatever was up is over.
                switch shown { case .begin: begin.close(); case .ask: accounts.asking = nil; case .menu: up.menu = false; case .note: OrgIn.shared.note = nil; case nil: break }
            }) { what in
                switch what {
                case .menu: SheetBody { AccountSheet() }.signOutAsked()
                case .ask(let ask): SheetBody { AccountAskCard(ask: ask) }
                case .note(let n): SheetBody { OrgInNote(note: n) }
                case .begin:
                    BeginView().modifier(AccountAskHost()).overlay { ToastHost(says: false) }
                        .presentationDragIndicator(.visible).presentationCornerRadius(28).presentationBackground(Ui.background)
                }
            }
            .signOutAsked(unless: up.menu)
    }
}

/// What is asked about an account, over one of the pages.
struct AccountAskHost: ViewModifier {
    private var accounts = Accounts.shared
    func body(content: Content) -> some View {
        content.sheet(item: Binding { accounts.asking } set: { accounts.asking = $0 }) { ask in SheetBody { AccountAskCard(ask: ask) } }
    }
}

enum BeginRoom {
    static let top: CGFloat = 56, left: CGFloat = 0
    static var handle: some View { Color.clear }
}

// ---------- signing out ----------

enum SignOut {
    /// Out of the account in use, or (`all`) out of every one here.
    @MainActor static func ask(all: Bool = false) { Accounts.shared.leaving = all ? .all : .one }
}

private extension View {
    /// Asked before signing out, wherever that was pressed.
    func signOutAsked(unless covered: Bool = false) -> some View { modifier(SignOutAsk(covered: covered)) }
}

private struct SignOutAsk: ViewModifier {
    var covered: Bool
    private var accounts = Accounts.shared
    init(covered: Bool) { self.covered = covered }

    private var title: String {
        if accounts.leaving == .all { return "Sign out of all accounts on this \(Device.kind)?" }
        let name = accounts.says(accounts.now)
        return name.map { "Sign out of \($0 == "Individual" ? "your individual account" : $0) on this \(Device.kind)?" } ?? "Sign out of Beetle on this \(Device.kind)?"
    }

    func body(content: Content) -> some View {
        content.alert(title, isPresented: Binding { !covered && accounts.leaving != nil } set: { if !$0 { accounts.leaving = nil } }) {
            Button("Sign out", role: .destructive) {
                let all = accounts.leaving == .all
                accounts.leaving = nil
                AccountUp.shared.menu = false
                // Forgets the phone's registration, the sign-in and everything kept of it (Accounts.forget tells every part).
                Task { if all { await accounts.signOutAll() } else if let who = accounts.now { await accounts.leave(who) } }
            }
            Button("Cancel", role: .cancel) { accounts.leaving = nil }
        } message: {
            Text("Signing out deletes unsynced drafts and unsent messages from this \(Device.noun). Synced drafts stay in your account.")
        }
    }
}

// ---------- the sheet ----------

/// The account in use, the others here, one more, and what there is to do with this one. Somebody with one account and no
/// organization sees what there always was, and "Add an account".
struct AccountSheet: View {
    private var accounts = Accounts.shared
    private var repo = Beetle.repo

    /// Puts the sheet away and then does it.
    private func off(_ run: @escaping () -> Void) -> () -> Void { { Feel.tap(); AccountUp.shared.menu = false; run() } }

    var body: some View {
        if let mine = accounts.current ?? accounts.rows.first {
            let org = repo.me?.org, more = accounts.rows.filter { $0.owner != mine.owner }
            VStack(alignment: .leading, spacing: 0) {
                Button(action: off { Beetle.nav.settings(.account) }) {
                    HStack(spacing: 14) {
                        AccountFace(mine, size: 52, ground: Ui.background)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(verbatim: mine.who.label).type(Txt.title).lineLimit(1)
                            Text(verbatim: accounts.several || org != nil ? "\(AccountWords.bare(mine.owner.accountId)) · \(mine.detail)" : mine.owner.accountId).type(Txt.small).lineLimit(1).truncationMode(.middle)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .padding(.horizontal, 20).padding(.vertical, 8).contentShape(Rectangle())
                }
                .buttonStyle(RowPress())
                .accessibilityHint("Opens your account in Settings")
                line
                ForEach(more) { a in
                    Button(action: off { accounts.choose(a) }) { OtherAccount(a: a) }.buttonStyle(RowPress())
                        .accessibilityHint(a.state == .ok ? "Switches to it" : "")
                }
                ForEach(accounts.near?.invites ?? []) { i in SheetItem(Ph.envelopeSimple, "\(i.name) invited you", action: off { Begin.shared.open(.invited(i.id)) }) }
                SheetItem(Ph.plus, "Add an account…", action: off { Begin.shared.open(.add) })
                line
                if accounts.several || org != nil {
                    if mine.muted {
                        SheetItem(Ph.bell, "Unmute this account", detail: AccountWords.until(mine.mutedUntil).map { "Muted \($0)" }, action: off { accounts.mute(false) })
                    } else {
                        ChoiceMenu("Mute this account") { [MuteChoices.lines] } label: { SheetLine(Ph.bellSlash, "Mute this account…") }.tint(Ui.ink)
                    }
                }
                if let org { SheetItem(Ph.buildings, "\(org.name) settings", action: off { Beetle.nav.org(OrgRoute(.overview)) }) }
                SheetItem(Ph.gearSix, "Settings", action: off { Beetle.nav.go(.settings) })
                line
                SheetItem(Ph.signOut, accounts.several ? "Sign out of this account" : "Sign out") { SignOut.ask() }
                if accounts.several { SheetItem(Ph.signOut, "Sign out of all") { SignOut.ask(all: true) } }
            }
            .task { accounts.look() }
        }
    }

    private var line: some View { Ui.borderSubtle.frame(height: 1).padding(.vertical, 6) }
}

/// Another account of this device: where it is, and what waits there.
private struct OtherAccount: View {
    var a: AccountHere
    var body: some View {
        HStack(spacing: 14) {
            AccountFace(a, size: 40, ground: Ui.background)
            VStack(alignment: .leading, spacing: 1) {
                Text(verbatim: a.place).type(Txt.label).lineLimit(1)
                Text(verbatim: AccountWords.under(a)).type(Txt.small).lineLimit(1).truncationMode(.middle)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if a.state == .ok, a.muted { PhIcon(Ph.bellSlash, size: 17, tint: Ui.faint).accessibilityLabel("Muted") }
            if a.state == .ok, a.unread > 0 { CountBadge(a.unread) }
        }
        .padding(.horizontal, 20).padding(.vertical, 8).contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}
