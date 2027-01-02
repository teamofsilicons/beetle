import SwiftUI

// What stands over and under the chats: who you are with everything about that, the ways to Settings and to something new,
// and what is left of the AI accounts.

/// Your photo at the top: the accounts on this device, Settings and the way out.
struct AccountButton: View {
    private var repo: Repo { Beetle.repo }
    @State private var leaving = false
    @State private var confirm = false

    var body: some View {
        if let a = repo.me?.account {
            let all = Accounts.here, now = Accounts.now
            Menu {
                Section {
                    ForEach(all) { a in
                        // (A switch in a menu is a line with a tick.)
                        Toggle(isOn: Binding(get: { a.id == now }, set: { _ in Feel.tick(); Accounts.choose(a) })) {
                            Text(verbatim: a.who.label)
                            if let detail = a.detail { Text(verbatim: detail) }
                        }
                    }
                }
                Section { Button { Beetle.nav.go(.settings) } label: { Label("Settings", systemImage: "gearshape") } }
                Section { Button(role: .destructive) { confirm = true } label: { Label("Sign out", systemImage: "rectangle.portrait.and.arrow.right") }.disabled(leaving) }
            } label: { Avatar(a.who, size: 32).frame(width: 36, height: 36).contentShape(Rectangle()) }
            .accessibilityLabel("\(a.who.label). Accounts, settings, sign out")
            .asksSignOut($confirm, leaving: $leaving)
        }
    }
}

extension View {
    /// Asked before signing out, wherever that was pressed.
    func asksSignOut(_ on: Binding<Bool>, leaving: Binding<Bool>) -> some View {
        confirmationDialog("Sign out of Beetle on this \(Device.kind)?", isPresented: on, titleVisibility: .visible) {
            Button("Sign out", role: .destructive) {
                leaving.wrappedValue = true
                // Forgets the phone's registration, the sign-in and everything kept of it (Repo.forget tells every part).
                Task { await Beetle.repo.signOut(); leaving.wrappedValue = false }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Signing out deletes unsynced drafts and unsent messages from this \(Device.noun). Synced drafts stay in your account.")
        }
    }
}

/// Under the chats: what is left of each AI account as rings around its company's mark, or what is wrong. It opens Home.
struct UsageFoot: View {
    private var repo: Repo { Beetle.repo }

    var body: some View {
        if repo.me?.member == true, !Beetle.nav.finding {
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
        .accessibilityElement(children: .ignore)
        .accessibilityLabel((["Home", words].compactMap { $0 } + accounts.map(\.usageWords)).joined(separator: ". "))
        .accessibilityAddTraits(.isButton)
    }
}
