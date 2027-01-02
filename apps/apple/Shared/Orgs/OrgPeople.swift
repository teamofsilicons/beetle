import SwiftUI

// The people of an organization: everybody somebody may see, and one of them with their role and teams, the silicons and rights
// they have and where those come from, when they were here, and where they are signed in. A change is asked about first only when
// it can't be put back with a press, or gives much.

enum OrgWhen {
    static func day(_ iso: String?) -> String { When.parse(iso)?.formatted(.dateTime.day().month(.wide).year()) ?? "" }
    static func short(_ iso: String?) -> String { When.parse(iso)?.formatted(.dateTime.day().month(.abbreviated)) ?? "" }
    static func long(_ d: Date?) -> String { d?.formatted(.dateTime.weekday(.wide).day().month(.wide)) ?? "" }
    /// Said only to who may know it.
    static func here(_ p: OrgMember, known: Bool = true) -> String { p.here ? "Here now" : p.seen.map { "Last here \(When.ago($0))" } ?? (known && p.seenKnown ? "Not here yet" : "") }
}

struct OrgPeople: View {
    @State private var q = ""
    @State private var role: OrgRole?
    @State private var team = ""
    @State private var shown = 100

    var body: some View {
        if let me = Beetle.repo.me, let org = me.org {
            OrgLive([OrgPath.members, OrgPath.teams]) { page in
                let all = page.book.members, teams = page.book.teams, w = q.trimmingCharacters(in: .whitespaces).lowercased(), t = teams.contains { $0.id == team } ? team : ""
                let found = all.filter { m in (w.isEmpty || m.label.lowercased().contains(w) || m.accountId.contains(w)) && (role == nil || m.role == role) && (t.isEmpty || m.teams.contains { $0.id == t }) }
                VStack(alignment: .leading, spacing: 8) {
                    Field($q, "Find somebody", icon: Ph.magnifyingGlass).asTyped().accessibilityLabel("Find somebody")
                    AtWidth(spacing: 8) {
                        Pick("Role", [(nil, "All roles"), (.owner, "Owners"), (.admin, "Admins"), (.member, "Members")], $role)
                        if !teams.isEmpty { Pick("Team", [("", "All teams")] + teams.map { ($0.id, $0.name) }, Binding { t } set: { team = $0 }) }
                        if me.can.invite { Btn("Invite", icon: Ph.userPlus) { if t.isEmpty { OrgShare.shared.invite() } else { OrgShare.shared.show(.people(team: t)) } } }
                    }
                }
                .padding(.top, 16)
                let count = OrgWords.count(all.count, "person", "people"), everyone = page(OrgPath.members).b("all")
                HeadLine(!w.isEmpty || role != nil || !t.isEmpty ? "\(found.count) of \(count)" : everyone ? count : "People you see")
                if found.isEmpty { Under("Nobody like that.") } else {
                    Card {
                        LazyVStack(spacing: 0) {
                            let some = found.prefix(shown)
                            ForEach(some) { m in
                                ListRow(m.label + (m.uuid == me.account?.uuid ? " (you)" : ""), detail: [AccountWords.bare(m.accountId), m.teams.map(\.name).joined(separator: ", ")].filter { !$0.isEmpty }.joined(separator: " · "), chevron: true,
                                        divider: m.id != some.last?.id || found.count > shown, action: { Beetle.nav.org(OrgRoute(.members, m.uuid)) }, leading: { HereFace(who: m.who, here: m.here) }, trailing: { RowEnd(m.role == .member ? nil : m.role.word, small: OrgWhen.here(m)) })
                            }
                            if found.count > shown { ListRow("\(found.count - shown) more", icon: Ph.caretDown, divider: false, action: { shown += 100 }) }
                        }
                    }
                }
                if !everyone { Under("You see the people in your teams, and who runs \(org.name).") }
            }
        }
    }
}

// ---------- one of them ----------

/// Where somebody is signed in: the same row here and under Security.
struct SignInRow: View {
    var item: OrgSignIn
    var last: Bool
    /// Ends it, where that may be done. The very one that looks is ended from the account menu.
    var end: (() async -> Void)?
    var name = ""
    var body: some View {
        ListRow(item.label, detail: [item.app.map { "Beetle \($0)" }, item.this ? "This device" : item.here ? "Here now" : item.seen.map { "Last here \(When.ago($0))" }, item.since.map { "signed in \(OrgWhen.short($0))" }].compactMap { $0 }.joined(separator: " · "),
                icon: OrgSignIn.icon(item.kind), divider: !last, trailing: { if let end, !item.this { ActBtn("Sign out", name: "Sign \(name) out there") { await end() } } })
    }
}

enum SignThemOut {
    @MainActor static func one(_ page: OrgPage, _ uuid: String, _ name: String?, _ i: OrgSignIn) async {
        await page.run(name.map { "\($0) is signed out there." } ?? "You’re signed out there.") { _ = try await page.book.api.delete("\(OrgPath.member(uuid))/sign-ins/\(i.id.enc)"); await page.again() }
    }
    @MainActor static func all(_ page: OrgPage, _ uuid: String, _ name: String, _ org: String) -> Sure {
        Sure(title: "Sign \(name) out everywhere?", text: "\(name) stays a member and can sign in again right away. To keep \(name) out, remove \(name) from \(org).", action: "Sign \(name) out", danger: true) {
            await page.run("\(name) is signed out everywhere.") { _ = try await page.book.api.delete("\(OrgPath.member(uuid))/sign-ins"); await page.again() }
        }
    }
}

struct OrgOnePerson: View {
    var uuid: String
    @State private var sure: Sure?
    @State private var choosing: Choosing?
    @State private var renaming = false

    struct Has: Identifiable, Hashable { var handle: String; var name: String; var why: String; var id: String { handle }; init(_ j: JSON) { handle = j.s("handle"); name = j.s("name"); why = j.s("why") } }

    private static func because(_ why: String, _ teams: [OrgTeam]) -> String {
        switch why {
        case "owner": return "as an owner"
        case "admin": return "as an admin"
        case "maker": return "made it"
        case "everyone": return "for everyone"
        case "person": return "let in"
        default: return why.hasPrefix("team:") ? "by the team \(teams.first { "team:\($0.id)" == why }?.name ?? "")" : ""
        }
    }

    var body: some View {
        let at = OrgPath.member(uuid)
        if let me = Beetle.repo.me, let org = me.org {
            OrgLive([at, OrgPath.org, OrgPath.teams, OrgPath.silicons], gone: "This person isn’t in \(org.name) any more.") { page in
                let j = page(at), who = OrgMember(j), teams = page.book.teams, mine = j.b("me"), name = who.label, owner = org.role == .owner
                // An admin can look after members; other admins only with "manages admins". Nobody changes an owner here.
                let mayRole = !mine && who.role != .owner && (owner || org.manageAdmins), may = !mine && me.can.settings && who.role != .owner && (who.role == .member || mayRole)
                OrgTop(name: name, lines: [[AccountWords.bare(who.accountId), who.joined.map { "joined \(OrgWhen.day($0))" }].compactMap { $0 }.joined(separator: " · "), OrgWhen.here(who)]) { HereFace(who: who.who, here: who.here, size: 64) } acts: {
                    if !mine { Btn("Message", look: .secondary, icon: Ph.chatCircle) { Task { await GroupModel.write(to: who.who) } } }
                }
                roleAndTeams(page, who, teams, mayRole: mayRole, owner: owner, org: org)
                silicons(page, j, name, teams, mine: mine)
                if let rights = j["rights"].object {
                    HeadLine("Rights to the Home") { if me.can.settings { MoreBtn("Change", OrgRoute(.home)) } }
                    Card { ForEach(OrgRight.allCases) { r in
                        let why = rights[r.rawValue]?.string
                        ListRow(r.title, divider: r != .make, trailing: { RowEnd(why == nil ? "No" : why == "person" ? "Given to them" : why == "admin" ? "As an admin" : "By the team \(teams.first { "team:\($0.id)" == why }?.name ?? "")", faint: why == nil) })
                    } }
                }
                if let p = j["activity"]["people"].array.first {
                    HeadLine("Last 30 days") { MoreBtn("All") { mine ? Beetle.nav.privacy() : Beetle.nav.org(OrgRoute(.activity, uuid)) } }
                    NumberCard(all: [.init(p.i("days"), "day here", "days here"), .init(p.i("sent"), "message to silicons", "messages to silicons"), .init(p.i("calls"), "call", "calls")])
                }
                if j["sign_ins"].arrayOrNil != nil {
                    let all = j.list("sign_ins", OrgSignIn.init), end = j.b("may_sign_out")
                    HeadLine("Signed in on") { if end, all.count > 1, !mine { Btn("Sign out everywhere", look: .ghost) { sure = SignThemOut.all(page, uuid, name, org.name) }.changes() } }
                    if all.isEmpty { Under("Nowhere now.") } else { Card { ForEach(all) { i in SignInRow(item: i, last: i.id == all.last?.id, end: end ? { await SignThemOut.one(page, uuid, mine ? nil : name, i) } : nil, name: mine ? "yourself" : name) } } }
                }
                if may {
                    Card {
                        ListRow("Change handle", detail: "Now \(AccountWords.bare(who.accountId))", icon: Ph.identificationCard, chevron: true, action: { renaming = true })
                        ListRow("Remove from \(org.name)", icon: Ph.userMinus, danger: true, chevron: true, divider: false, action: {
                            sure = Sure(title: "Remove \(name) from \(org.name)?", text: "\(name) is signed out everywhere and loses \(org.name)’s chats and silicons. What \(name) made stays. Beetle tells \(name) that they’re no longer in \(org.name), but not why, so a word from you helps.", action: "Remove \(name)", danger: true) {
                                if await page.run("\(name) isn’t in \(org.name) any more.", { _ = try await page.book.api.delete(at) }) { Beetle.nav.orgBack(to: OrgRoute(.members)) }
                            }
                        })
                    }
                    .changes().padding(.top, 24)
                }
                if mine { Card { ListRow("Leave \(org.name)", icon: Ph.signOut, chevron: true, divider: false, action: { Beetle.nav.org(OrgRoute(.leave)) }) }.padding(.top, 24) }
                Color.clear.frame(height: 0)
                    .beetleSheet(isPresented: $renaming) { RenameMember(who: who, org: org) { page.set(at, $0) } done: { renaming = false } }
            }
            .sure($sure).choosing($choosing)
        }
    }

    private func change(_ page: OrgPage, _ body: JSON, _ said: String = "Saved.") async {
        await page.run(said) { let at = OrgPath.member(uuid); page.set(at, page(at).merging(try await page.book.api.patch(at, body))) }
    }

    @ViewBuilder private func roleAndTeams(_ page: OrgPage, _ who: OrgMember, _ teams: [OrgTeam], mayRole: Bool, owner: Bool, org: MyOrg) -> some View {
        let byTeam = who.role == .admin ? who.teams.compactMap { x in teams.first { $0.id == x.id && $0.adminTeam } }.first : nil, name = who.label
        let mayTeams = Beetle.repo.me?.can.teams == true && (owner || page(OrgPath.org)["admins_manage_teams"].boolOrNil != false)
        HeadLine("Role and teams")
        Card {
            ListRow("Role", detail: byTeam.map { "By the team \($0.name), where everyone is an admin." } ?? (who.role == .owner && owner ? "Changed under Ownership." : nil), trailing: {
                if mayRole, byTeam == nil {
                    Pick("Role", [(OrgRole.member, "Member"), (.admin, "Admin")], Binding { who.role } set: { to in
                        guard to != who.role else { return }
                        let admin = to == .admin
                        sure = admin ? Sure(title: "Make \(name) an admin?", text: "Admins change \(org.name)’s settings, invite and remove members, see everybody’s activity, and can use every silicon.", action: "Make admin") { await change(page, .of(["admin": true]), "\(name) is an admin now.") }
                            : Sure(title: "Make \(name) a member again?", text: "\(name) keeps their teams, and the silicons and rights that are given to them or to everyone.", action: "Make member") { await change(page, .of(["admin": false]), "\(name) is a member now.") }
                    }).changes()
                } else { RowEnd(who.role.word) }
            })
            if owner, who.role == .admin, byTeam == nil {
                ListRow("Manages admins", detail: "Can make others admins, and take it back.", trailing: { Toggler("Manages admins", on: Binding { who.manageAdmins } set: { on in
                    let at = OrgPath.member(uuid), was = page(at)
                    Task { await page.trying(at, was.setting("manage_admins", .bool(on))) { was.merging(try await page.book.api.patch(at, .of(["manage_admins": on]))) } }
                }).changes() })
            }
            ListRow("Teams", detail: who.teams.isEmpty ? "In no team." : who.teams.map { $0.name + ($0.admin ? " (team admin)" : "") }.joined(separator: ", "), divider: false, trailing: {
                if mayTeams, teams.contains(where: { !$0.adminTeam }) {
                    Btn("Change", look: .secondary) { choosing = .who("\(name)’s teams", teams: teams, people: [], chosen: Chosen(teams: who.teams.map(\.id))) { got in Task { await change(page, .of(["teams": got.teams])) } } }.changes().accessibilityLabel("Change teams")
                }
            })
        }
    }

    @ViewBuilder private func silicons(_ page: OrgPage, _ j: JSON, _ name: String, _ teams: [OrgTeam], mine: Bool) -> some View {
        let at = OrgPath.member(uuid), has = j.list("silicons", Has.init), own = page.book.silicons.map(\.spec), managed = own.filter(\.can.manage), free = managed.filter { s in !has.contains { $0.handle == s.handle } }
        HeadLine("Silicons") {
            if !free.isEmpty {
                Btn("Let them use another…", look: .secondary, icon: Ph.plus) {
                    choosing = .silicons("What else can \(name) use?", free, least: 1) { got in Task {
                        await page.run("\(name) can use \(got.compactMap { h in free.first { $0.handle == h }?.name }.listed) now.") {
                            for h in got { page.set(at, page(at).setting("silicons", try await page.book.api.put("\(at)/silicons/\(h.enc)", .object([:]))["silicons"])) }
                        }
                    } }
                }.changes()
            }
        }
        if has.isEmpty { Under("\(mine ? "You" : name) can’t use any yet.") } else {
            Card { ForEach(has) { s in
                let mayChange = managed.contains { $0.handle == s.handle }
                ListRow(s.name, detail: Self.because(s.why, teams), divider: s.id != has.last?.id, leading: { Avatar(own.first { $0.handle == s.handle }?.who ?? Who(id: "si:\(s.handle)", name: s.name, kind: "silicon"), size: Fit.face) }, trailing: {
                    if mayChange, s.why == "person" {
                        ActBtn("Take back", name: "Take \(s.name) back from \(name)") { await page.run("\(name) can’t use \(s.name) any more.") { page.set(at, page(at).setting("silicons", try await page.book.api.delete("\(at)/silicons/\(s.handle.enc)")["silicons"])) } }
                    } else if mayChange, s.why == "everyone" || s.why.hasPrefix("team:") { Btn("Change", look: .ghost) { Beetle.nav.who(s.handle) }.accessibilityLabel("Change who can use \(s.name)") }
                })
            } }
        }
    }
}

/// Another handle for somebody: their whole id becomes another one.
struct RenameMember: View {
    var who: OrgMember
    var org: MyOrg
    var took: (JSON) -> Void
    var done: () -> Void
    @State private var text = ""
    @State private var problem: String?
    @State private var busy = false

    private var was: String { String(AccountWords.bare(who.accountId).split(separator: ".").first ?? "") }
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(verbatim: "Change \(who.label)’s handle").type(Txt.title)
            Named("Handle") { TailField($text, hint: was, tail: ".\(org.id)", bad: problem != nil, onSubmit: save) }
            if let problem { Text(verbatim: problem).type(Txt.small.color(Ui.danger)).fixedSize(horizontal: false, vertical: true) }
            Text(verbatim: text == was ? "Now c:\(was).\(org.id). People who know it have to be told of a new one." : "\(who.label)’s id becomes c:\(text.nilIfBlank ?? "…").\(org.id). People who know the old one have to be told.").type(Txt.small).fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 8) { Spacer(minLength: 0); Btn("Cancel", look: .secondary, action: done); Btn("Change", busy: busy, action: save).keyboardShortcut(.defaultAction).disabled(text.isBlank) }
        }
        .padding(.horizontal, 20)
        .onAppear { text = was }
        .onChange(of: text) { problem = nil; let c = OrgId.clean(text); if c != text { text = c } }
    }
    private func save() {
        guard !busy else { return }
        if text == was { done(); return }
        guard OrgId.fits(text) else { problem = "Use 3 to 30 of a-z, 0-9, - and _."; return }
        busy = true
        Task {
            do {
                let at = OrgPath.member(who.uuid), got = try await Beetle.api.patch(at, .of(["handle": text]))
                took((OrgBook.now.known(at) ?? .object([:])).merging(got)); Toast.show("\(who.label) is \(text).\(org.id) now."); done()
            } catch { problem = error.saying }
            busy = false
        }
    }
}
