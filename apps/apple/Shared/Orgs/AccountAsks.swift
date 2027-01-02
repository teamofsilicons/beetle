import SwiftUI

// What is said before Silicon Accounts is opened for one account or another, and of one that is here no more. Silicon Accounts can't
// be told which to choose: so Beetle says it first, and compares who comes back (SignInFlow).

enum AccountAsk: Identifiable, Hashable {
    /// Signing in to one that isn't signed in here.
    case signIn(want: String, title: String, text: String?)
    /// Their own, individual account, whose name isn't known here.
    case individual
    /// One of the list that ended somewhere else, or that its organization doesn't let in.
    case ended(AccountHere)
    /// It ended while it was open, or while Beetle was closed.
    case over(Accounts.Over)
    /// A silicon they were talking to isn’t theirs to use any more.
    case taken(name: String, org: String)
    /// Somebody else came back than was wanted.
    case other(SignInFlow.Other)

    var id: Self { self }
}

/// How accounts are said: an account's name without its kind, and when a mute is over.
enum AccountWords {
    /// "alex.acme": what stands in the address of every page, without the "c:" that only machines need.
    static func bare(_ id: String) -> String { id.hasPrefix("c:") ? String(id.dropFirst(2)) : id }

    /// What stands under its name in a list of accounts.
    static func under(_ a: AccountHere) -> String {
        switch a.state {
        case .ok: return bare(a.owner.accountId)
        case .blocked: return "Not allowed by its organization"
        case .ended: return a.why == "removed" ? "No longer a member" : "Sign in again"
        }
    }

    /// Eight in the morning: when "until tomorrow" is over.
    static func tomorrow(_ now: Date = Date()) -> Date {
        let c = Calendar.current
        return c.date(bySettingHour: 8, minute: 0, second: 0, of: c.date(byAdding: .day, value: 1, to: now) ?? now) ?? now.addingTimeInterval(86400)
    }
    static func clock(_ d: Date) -> String { d.formatted(date: .omitted, time: .shortened) }

    /// "until 15:40", "until tomorrow, 8:00"; nil where it has no end.
    static func until(_ iso: String?, now: Date = Date()) -> String? {
        guard let iso, let d = When.parse(iso) else { return nil }
        let c = Calendar.current
        if c.isDate(d, inSameDayAs: now) { return "until \(clock(d))" }
        if let t = c.date(byAdding: .day, value: 1, to: now), c.isDate(d, inSameDayAs: t) { return "until tomorrow, \(clock(d))" }
        return "until \(d.formatted(.dateTime.weekday(.wide))), \(clock(d))"
    }
}

/// The card that says it, with what can be done. Each app shows it over whatever is open (`Accounts.asking`).
struct AccountAskCard: View {
    var ask: AccountAsk
    private var accounts: Accounts { .shared }
    private func done() { accounts.asking = nil }

    var body: some View {
        switch ask {
        case .signIn(let want, let title, let text):
            card(title, text.map { "\($0) " }, want: want) {
                Btn("Cancel", look: .secondary) { done() }
                Btn("Continue") { done(); SignInFlow.shared.start(add: true, want: want) }.keyboardShortcut(.defaultAction)
            }
        case .taken(let name, let org):
            card("\(name) isn’t available to you any more", "Somebody at \(org) changed who can use it. If you still need it, ask an owner or admin.") { Btn("OK") { done() }.keyboardShortcut(.defaultAction) }
        case .individual:
            card("Your individual account", "On the next page, choose the account that is only yours. It has no organization after its name.") {
                Btn("Cancel", look: .secondary) { done() }
                Btn("Continue") { done(); SignInFlow.shared.start(add: true) }.keyboardShortcut(.defaultAction)
            }
        case .ended(let a): ended(a)
        case .over(let o): over(o)
        case .other(let o):
            card("You signed in as \(AccountWords.bare(o.got))", "You wanted \(AccountWords.bare(o.wanted)). Both can be signed in here. ", want: o.wanted) {
                Btn("Keep \(AccountWords.bare(o.got))", look: .secondary) { done() }
                Btn("Try again") { done(); SignInFlow.shared.start(add: true, want: o.wanted) }.keyboardShortcut(.defaultAction)
            }
        }
    }

    @ViewBuilder private func ended(_ a: AccountHere) -> some View {
        let name = a.place, id = a.owner.accountId
        if a.why == "removed" {
            card("You’re no longer in \(name)", "Its chats and silicons are closed to you now. Your individual account is as it was. If you have questions, ask an owner or admin of \(name).") {
                Btn("OK") { done(); accounts.drop(a) }.keyboardShortcut(.defaultAction)
            }
        } else if a.state == .blocked {
            card("Beetle can’t open \(name) yet", "\(name) hasn’t allowed \(a.why?.nilIfBlank ?? "an app"), and Beetle needs it. An owner or admin can turn it on.") {
                Btn("Close", look: .secondary) { done() }
                Btn("Try again") { done(); Task { await accounts.ask(again: a) } }.keyboardShortcut(.defaultAction)
            }
        } else if a.why == "by_admin" {
            card("You’ve been signed out of \(name)", "One of its admins did that. You’re still a member, and can sign in again any time. ", want: id) {
                Btn("OK", look: .secondary) { done() }
                Btn("Sign in") { done(); SignInFlow.shared.start(add: true, want: id) }.keyboardShortcut(.defaultAction)
            }
        } else {
            card(AccountWords.bare(id), "You’ve been signed out. Sign in again and you’re back where you were. ", want: id) {
                Btn("Remove from this list", look: .secondary) { done(); accounts.drop(a) }
                Btn("Sign in again") { done(); SignInFlow.shared.start(add: true, want: id) }.keyboardShortcut(.defaultAction)
            }
        }
    }

    @ViewBuilder private func over(_ o: Accounts.Over) -> some View {
        if o.left {
            card("You’re no longer in \(o.name)", "Its chats and silicons are closed to you now. Your individual account is as it was. If you have questions, ask an owner or admin of \(o.name).") {
                Btn("OK") { done() }.keyboardShortcut(.defaultAction)
            }
        } else if let a = accounts.row(o.owner), a.state == .ended { ended(a) } else if o.why == "by_admin" {
            card("You’ve been signed out of \(o.name)", "One of its admins did that. You can sign in again any time.") { Btn("OK") { done() }.keyboardShortcut(.defaultAction) }
        } else {
            card("You were signed out", nil, want: nil) { Btn("OK") { done() }.keyboardShortcut(.defaultAction) }
        }
    }

    private func card<Keys: View>(_ title: String, _ text: String?, want: String? = nil, @ViewBuilder keys: () -> Keys) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(verbatim: title).type(Txt.title).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
            if text != nil || want != nil {
                (Text(verbatim: text ?? "") + (want.map { Text("Choose ") + Text(verbatim: AccountWords.bare($0)).fontWeight(.semibold).foregroundColor(Ui.ink) + Text(" on the next page.") } ?? Text("")))
                    .type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true)
            }
            HStack(spacing: 8) { Spacer(minLength: 0); keys() }.padding(.top, 14)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 20).padding(.vertical, 6)
    }
}

/// For how long an account is kept quiet.
@MainActor
enum MuteChoices {
    static var lines: [MenuLine] {
        let all = Accounts.shared, t = AccountWords.tomorrow()
        return [
            MenuLine("For 1 hour", icon: Ph.clock) { all.mute(true, until: Date().addingTimeInterval(3600)) },
            MenuLine("Until tomorrow, \(AccountWords.clock(t))", icon: Ph.sunHorizon) { all.mute(true, until: t) },
            MenuLine("Until I turn it on", icon: Ph.bellSlash) { all.mute(true) },
        ]
    }
}
