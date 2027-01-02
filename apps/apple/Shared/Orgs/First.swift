import SwiftUI

// While there is no silicon yet: the page that says so, the two steps the first one has (the Home it lives in, then the silicon), and
// asking for one where somebody can't make it themself (docs/organizations.md, 4.3).

/// What there is to do while there is no silicon yet: beside the empty list where there is room, in its place where there isn't.
struct FirstThing: View {
    var newChat: () -> Void
    @State private var inviting = false
    private var repo = Beetle.repo
    init(newChat: @escaping () -> Void) { self.newChat = newChat }

    /// There is nothing to talk to yet that thinks, and this page knows what to do about it.
    @MainActor static var due: Bool {
        let r = Beetle.repo
        guard let me = r.me, r.siliconsKnown, r.railLoaded, r.silicons.isEmpty, !r.items.contains(where: \.isSilicon) else { return false }
        return me.can.make || me.org != nil
    }

    var body: some View {
        let org = repo.me?.org, can = repo.me?.can ?? Can()
        VStack(spacing: 0) {
            if let org { OrgMark(id: org.id, name: org.name, logo: org.logo, size: 64) } else { Image("BeetleMark").resizable().scaledToFit().frame(width: 76, height: 76).accessibilityHidden(true) }
            Text(verbatim: can.make ? org.map { "Make \($0.name)’s first silicon" } ?? "Make your first silicon" : "\(org?.name ?? "It") has no silicons for you yet").type(Txt.heading).multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true).padding(.top, 18).accessibilityAddTraits(.isHeader)
            if can.make { Text(OrgWords.silicon).type(Txt.body.color(Ui.secondary)).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true).padding(.top, 6) }
            if can.make || can.ask {
                HStack(spacing: 10) {
                    Btn(can.make ? "Make a silicon" : "Ask for a silicon", icon: can.make ? Ph.sparkle : nil, big: true) { Beetle.nav.go(.newSilicon(resume: nil)) }
                    if org != nil, can.make, can.invite { Btn("Invite people", look: .secondary, big: true) { inviting = true } }
                }
                .padding(.top, 22)
            }
            if repo.railDM, org == nil || !can.make {
                Button(action: newChat) {
                    (Text("or ") + Text(org.map { "start a chat with someone in \($0.name)" } ?? "start a chat with someone you know").foregroundColor(Ui.accent)).type(Txt.small).multilineTextAlignment(.center).contentShape(Rectangle())
                }
                .buttonStyle(.plain).padding(.top, 16)
            }
        }
        .frame(maxWidth: 420).padding(.horizontal, 24)
        .sheet(isPresented: $inviting) { InviteSheet() }
    }
}

extension Repo {
    /// Their own, or their organization's.
    private var ownSilicons: Bool { silicons.contains { $0.org != nil || $0.role != "guest" } }
    /// Nothing of theirs can think yet: there is no Home, or no AI account in it. The first silicon starts with that.
    var homeFirst: Bool { guard let me, me.can.make else { return false }; return !ownSilicons && (!me.homeMade || home.map { !$0.ready } == true) }
    /// The one that is made next is their first.
    var firstSilicon: Bool { siliconsKnown && !ownSilicons && me?.can.make == true }
}

/// The first of the two steps, in words.
@MainActor
enum FirstHome {
    private static var org: MyOrg? { Beetle.repo.me?.org }
    static var title: String { org.map { "\($0.name)’s Home" } ?? "Your Home" }
    static var make: String { org.map { "Make \($0.name)’s Home" } ?? "Make my Home" }
    static var text: String {
        org.map { "\($0.name)’s silicons live in this Home and think with the model accounts you connect here. \(OrgWords.oneHome($0.name))" } ?? "Your silicons live in your Home and think with the model accounts you connect there."
    }
    static func count(_ home: HomeView) -> Int { home.providers.reduce(0) { $0 + $1.accounts.count(where: \.connected) } }
}

/// "1 Your Home · 2 Your silicon", with the one they are at.
struct FirstSteps: View {
    var at: Int
    var body: some View {
        HStack(spacing: 10) {
            step(1, FirstHome.title)
            Ui.border.frame(width: 20, height: 1)
            step(2, "Your silicon")
        }
        .accessibilityElement(children: .ignore).accessibilityLabel("Step \(at) of 2: \(at == 1 ? FirstHome.title : "Your silicon")")
    }
    private func step(_ n: Int, _ name: String) -> some View {
        HStack(spacing: 7) {
            ZStack { if n < at { PhIcon(Ph.check, size: 11, tint: Ui.accentStrong) } else { Text(verbatim: "\(n)").type(Txt.tiny.weight(650).color(n == at ? .white : Ui.textMuted)) } }
                .frame(width: 20, height: 20).background(n == at ? Ui.accentFill : n < at ? Ui.accentSubtle : Ui.muted, in: Circle())
            Text(verbatim: name).type(Txt.small.weight(n == at ? 600 : 450).color(n == at ? Ui.ink : Ui.textMuted)).lineLimit(1)
        }
    }
}

/// The foot of the first step: how many are connected, and the way on.
struct FirstHomeFoot: View {
    var home: HomeView
    var done: () -> Void
    var body: some View {
        let n = FirstHome.count(home)
        HStack(spacing: 12) {
            if n > 0 { HStack(spacing: 6) { PhIcon(Ph.checkCircle, size: 18, tint: Ui.success, fill: true); Text(verbatim: "\(OrgWords.count(n, "account")) connected").type(Txt.body) } } else { Text("Connect at least one.").type(Txt.body.color(Ui.secondary)) }
            Spacer(minLength: 0)
            Btn(FirstHome.make, look: .accent, big: true, action: done).disabled(!home.ready).keyboardShortcut(.defaultAction)
        }
    }
}

/// Theirs can't be made yet, and they aren't who can change that.
struct HomeNotReady: View {
    var body: some View {
        let org = Beetle.repo.me?.org
        Empty(Ph.houseSimple, "\(FirstHome.title) isn’t ready", org == nil ? nil : "Ask an owner or admin.")
    }
}

// ---------- asking for one ----------

/// A name and what it should do. Owners and admins see it among their Requests, and make it or say why not.
@MainActor
@Observable
final class AskSilicon {
    private static let kept = Each { AskSilicon() }
    /// What is typed, until it was sent.
    static var now: AskSilicon { kept.now }
    var name = ""
    var about = ""
    private(set) var seed = Creature.newSeed()
    private(set) var busy = false
    private(set) var problem: Failure?
    /// The name of the one that was asked for.
    private(set) var asked: String?
    var ready: Bool { name.trimmingCharacters(in: .whitespaces).count >= 2 && !about.isBlank }
    func shuffle() { seed = Creature.newSeed(); Feel.tick() }
    /// It was made into a request by somebody else's doing (a silicon that needs an admin).
    func sent(_ name: String) { asked = name }

    func send() async {
        guard ready, !busy else { return }
        busy = true
        problem = nil
        do {
            let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
            _ = try await Beetle.api.post("/api/org/silicon-requests", .of(["name": n, "about": about.trimmingCharacters(in: .whitespacesAndNewlines), "pfpSeed": seed]))
            asked = n; name = ""; about = ""; seed = Creature.newSeed()
            Task { await SiliconAsks.shared.load() }
            Feel.success()
        } catch { problem = Failure(error) }
        busy = false
    }
    func again() { asked = nil; problem = nil }
}

/// In the place of "New silicon", for who can't make one. The page around it has the title.
struct AskSiliconForm: View {
    @Bindable private var m = AskSilicon.now
    /// Where what they asked for is listed.
    var list: () -> Void
    var back: () -> Void
    @FocusState private var naming: Bool
    init(list: @escaping () -> Void, back: @escaping () -> Void) { self.list = list; self.back = back }
    private var org: MyOrg? { Beetle.repo.me?.org }

    var body: some View {
        if let asked = m.asked {
            VStack(spacing: 0) {
                if let org { OrgMark(id: org.id, name: org.name, logo: org.logo, size: 64) }
                Text("You asked for \(asked)").type(Txt.heading).multilineTextAlignment(.center).padding(.top, 18).accessibilityAddTraits(.isHeader)
                Text("We’ve asked \(org?.name ?? "the organization")’s owners and admins. You’ll hear here, and when it’s made it’s in your list.").type(Txt.body.color(Ui.secondary)).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true).padding(.top, 6)
                VStack(spacing: 8) {
                    Btn("See what you asked for", big: true, action: list)
                    Btn("Back to chats", look: .ghost, big: true, action: back)
                }
                .padding(.top, 22)
            }
            .frame(maxWidth: 420).frame(maxWidth: .infinity).padding(.top, 60)
            .onDisappear { m.again() }
        } else {
            VStack(alignment: .leading, spacing: 18) {
                Text("\(org?.name ?? "It")’s owners and admins make it, or say why not.").type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true)
                HStack(alignment: .bottom, spacing: 16) {
                    Button { m.shuffle() } label: { CreatureFace(seed: m.seed).frame(width: 64, height: 64).clipShape(Shapes.avatar) }.buttonStyle(.plain).tip("Another face")
                    Named("Name") { Field($m.name, "Scribe").focused($naming).onChange(of: m.name) { if m.name.count > 60 { m.name = String(m.name.prefix(60)) } } }
                }
                Named("What should it do?") { WritingBox($m.about, "Writes down what customers ask, every evening.", least: 96).onChange(of: m.about) { if m.about.count > 400 { m.about = String(m.about.prefix(400)) } } }
                if let p = m.problem { FailedBox(p) }
                HStack { Spacer(minLength: 0); Btn("Ask", busy: m.busy, big: true) { Task { await m.send() } }.disabled(!m.ready).keyboardShortcut(.return, modifiers: .command) }
            }
            .onAppear { if Fit.pointer { naming = true } }
        }
    }
}
