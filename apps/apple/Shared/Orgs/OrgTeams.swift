import SwiftUI

// The teams of an organization, and one of them: who is in it and who looks after it, its silicons, and its rights to the Home.

struct OrgTeams: View {
    @State private var making = false

    /// All teams can be changed, and new ones made.
    @MainActor static func mayAll(_ page: OrgPage) -> Bool {
        guard let me = Beetle.repo.me else { return false }
        return me.can.teams && (me.org?.role == .owner || page(OrgPath.org)["admins_manage_teams"].boolOrNil != false)
    }

    var body: some View {
        if let me = Beetle.repo.me, let org = me.org {
            OrgLive([OrgPath.teams, OrgPath.org, OrgPath.members]) { page in
                let teams = page.book.teams
                HeadLine(OrgWords.count(teams.count, "team")) { if Self.mayAll(page) { Btn("New team", look: .secondary, icon: Ph.plus) { making = true }.changes() } }
                if teams.isEmpty { Under(me.can.teams ? "No teams yet. With a team you can give a silicon, or a right, to several people at once." : "You’re in no team.") } else {
                    Card { ForEach(teams) { t in
                        ListRow(t.name, detail: t.about, chevron: true, divider: t.id != teams.last?.id, action: { Beetle.nav.org(OrgRoute(.teams, t.id)) }, leading: { TeamFace() }, trailing: { RowEnd(OrgWords.count(t.members.count, "person", "people"), small: t.adminTeam ? "Admins" : nil) })
                    } }
                }
                if org.role == .owner {
                    Card {
                        ListRow("Admins can manage teams", detail: "Off: only owners make and change teams. Who looks after a team still decides who is in it.", divider: false, trailing: {
                            Toggler("Admins can manage teams", on: Binding { page(OrgPath.org)["admins_manage_teams"].boolOrNil != false } set: { on in
                                let was = page(OrgPath.org)
                                Task { await page.trying(OrgPath.org, was.setting("admins_manage_teams", .bool(on))) { try await page.book.api.patch(OrgPath.org, .of(["admins_manage_teams": on])) } }
                            }).changes()
                        })
                    }
                    .padding(.top, 24)
                }
                Color.clear.frame(height: 0).sheet(isPresented: $making) { TeamSheet(people: page.book.members) { made in making = false; if let made { Task { await page.again(); Beetle.nav.org(OrgRoute(.teams, made.id)) } } } }
            }
        }
    }
}

/// A new team, or another name for one there is.
struct TeamSheet: View {
    var team: OrgTeam?
    var people: [OrgMember] = []
    var done: (OrgTeam?) -> Void
    @State private var name = ""
    @State private var about = ""
    @State private var members: [String] = []
    @State private var busy = false
    @State private var choosing: Choosing?

    var body: some View {
        PageSheet(team.map { "Change \($0.name)" } ?? "New team", done: team == nil ? "Make team" : "Save", ready: !name.isBlank, busy: busy, onDone: save) {
            VStack(alignment: .leading, spacing: 18) {
                Named("Name") { Field($name, "Design") }
                Named("What it is for", hint: "You can leave this empty.") { Field($about, "How it looks and reads.") }
                if team == nil {
                    Named("People") {
                        VStack(alignment: .leading, spacing: 8) {
                            Text(verbatim: members.isEmpty ? "Nobody yet." : members.compactMap { u in people.first { $0.uuid == u }?.label }.listed).type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true)
                            Btn("Choose people", look: .secondary, icon: Ph.plus) { choosing = .who("Who is in it?", teams: nil, people: people, chosen: Chosen(people: members)) { members = $0.people } }
                        }
                    }
                }
            }
            .padding(.horizontal, 20).padding(.vertical, 16)
        }
        .choosing($choosing)
        .onAppear { name = team?.name ?? ""; about = team?.about ?? "" }
    }
    private func save() {
        guard !busy, !name.isBlank else { return }
        busy = true
        Task {
            var body: [String: JSON] = ["name": .string(String(name.trimmingCharacters(in: .whitespaces).prefix(60))), "description": .string(String(about.trimmingCharacters(in: .whitespaces).prefix(200)))]
            do {
                if let team { done(OrgTeam(try await Beetle.api.patch(OrgPath.team(team.id), .object(body)))) } else { body["members"] = .array(members.map(JSON.string)); done(OrgTeam(try await Beetle.api.post(OrgPath.teams, .object(body)))) }
            } catch { Toast.show(error.saying) }
            busy = false
        }
    }
}

struct OrgOneTeam: View {
    var id: String
    @State private var choosing: Choosing?
    @State private var sure: Sure?
    @State private var changing = false

    var body: some View {
        if let me = Beetle.repo.me, let org = me.org {
            OrgLive([OrgPath.teams, OrgPath.org, OrgPath.members, OrgPath.silicons]) { page in
                if let team = page.book.teams.first(where: { $0.id == id }) {
                    let all = OrgTeams.mayAll(page), may = all || me.can.teamAdmin.contains(id)
                    OrgTop(name: team.name, lines: [team.about, team.adminTeam ? "Everyone in it is an admin of \(org.name)." : ""]) { TeamFace(size: 64) } acts: {
                        if all { Btn("Change", look: .secondary) { changing = true }.changes() }
                        if may, me.can.invite { Btn("Invite", look: .secondary, icon: Ph.userPlus) { OrgShare.shared.show(.people(team: id)) } }
                    }
                    .sheet(isPresented: $changing) { TeamSheet(team: team) { got in changing = false; if got != nil { Task { await page.again() } } } }
                    people(page, team, may: may)
                    silicons(page, team, org)
                    rights(page, team)
                    if all {
                        Card { ListRow("Delete team", icon: Ph.trash, danger: true, chevron: true, divider: false, action: { sure = gone(page, team, org) }) }.changes().padding(.top, 24)
                    }
                } else { Empty(Ph.usersThree, "That team isn’t there any more.") { Btn("Back", look: .secondary) { Beetle.nav.orgBack(to: OrgRoute(.teams)) } }.padding(.top, 40) }
            }
            .choosing($choosing).sure($sure)
        }
    }

    private func change(_ page: OrgPage, _ body: JSON) async throws {
        let got = try await page.book.api.patch(OrgPath.team(id), body), was = page(OrgPath.teams)
        page.set(OrgPath.teams, was.setting("teams", .array(was["teams"].array.map { $0.s("id") == id ? got : $0 })))
    }

    @ViewBuilder private func people(_ page: OrgPage, _ team: OrgTeam, may: Bool) -> some View {
        let all = page.book.members, me = Beetle.repo.me
        let inIt = team.members.compactMap { u in all.first { $0.uuid == u } }.sorted { (team.admins.contains($0.uuid) ? 0 : 1, $0.label.lowercased()) < (team.admins.contains($1.uuid) ? 0 : 1, $1.label.lowercased()) }
        HeadLine(OrgWords.count(team.members.count, "person", "people")) {
            if may {
                Btn("Add or remove", look: .secondary, icon: Ph.plus) {
                    choosing = .who("Who is in \(team.name)?", teams: nil, people: all, chosen: Chosen(people: team.members)) { got in
                        let plus = got.people.filter { !team.members.contains($0) }, minus = team.members.filter { u in !got.people.contains(u) && all.contains { $0.uuid == u } }
                        if !plus.isEmpty || !minus.isEmpty { Task { await page.run("Saved.") { try await change(page, .of(["add": plus, "remove": minus])) } } }
                    }
                }.changes()
            }
        }
        if inIt.isEmpty { Under("Nobody is in it yet.") } else {
            Card { ForEach(inIt) { p in
                let admin = team.admins.contains(p.uuid)
                HStack(spacing: 8) {
                    Button { Beetle.nav.org(OrgRoute(.members, p.uuid)) } label: {
                        HStack(spacing: 12) {
                            HereFace(who: p.who, here: p.here)
                            VStack(alignment: .leading, spacing: 1) { Text(verbatim: p.label + (p.uuid == me?.account?.uuid ? " (you)" : "")).type(Txt.body).lineLimit(1); Text(verbatim: [AccountWords.bare(p.accountId), p.runs ? p.role.word : nil].compactMap { $0 }.joined(separator: " · ")).type(Txt.small).lineLimit(1) }
                            Spacer(minLength: 0)
                        }.contentShape(Rectangle())
                    }.buttonStyle(PlainPress())
                    if may {
                        Pick("What \(p.label) is in \(team.name)", [(false, "Member"), (true, "Team admin")], Binding { admin } set: { on in
                            guard on != admin else { return }
                            Task { await page.run(on ? "\(p.label) looks after \(team.name) now." : "Saved.") { try await change(page, .of(["admins": on ? team.admins + [p.uuid] : team.admins.filter { $0 != p.uuid }])) } }
                        }).changes()
                        IconBtn(Ph.x, "Take \(p.label) out of \(team.name)", tint: Ui.textMuted, size: Fit.clear) { Task {
                            do { try await change(page, .of(["remove": [p.uuid]])); Toast.show("\(p.label) isn’t in \(team.name) any more.", label: "Undo", run: { Task { await page.run { try await change(page, .of(["add": [p.uuid]])) } } }) } catch { Toast.show(error.saying) }
                        } }.changes()
                    } else if admin { RowEnd("Team admin") }
                }
                .padding(.horizontal, 14).padding(.vertical, 8)
                if p.id != inIt.last?.id { Ui.borderSubtle.frame(height: 1).padding(.leading, 14) }
            } }
        }
        if may { Under("A team admin decides who is in the team, can invite people into it and make silicons, and sees when its people were here.") }
    }

    /// Its silicons: the ones it was chosen for. One that is for everyone needs no team.
    @ViewBuilder private func silicons(_ page: OrgPage, _ team: OrgTeam, _ org: MyOrg) -> some View {
        let all = page.book.silicons, its = team.silicons.compactMap { h in all.first { $0.id == h } }, mine = all.filter(\.spec.can.manage), standard = page.book.use
        HeadLine("Silicons") {
            if mine.contains(where: { !$0.forAll(standard) }) {
                Btn("Change", look: .secondary) {
                    choosing = .silicons("What can \(team.name) use?", mine.map(\.spec), chosen: team.silicons, fixed: { s in all.first { $0.id == s.handle }?.forAll(standard) == true ? "For everyone in \(org.name)" : "" }) { got in Task {
                        await page.run("Saved.") {
                            for s in mine where !s.forAll(standard) && got.contains(s.id) != team.silicons.contains(s.id) {
                                // As it is now, so what somebody else just changed stays.
                                let now = OrgUse(try await page.book.api.get(OrgPath.who(s.id))["use"])
                                let next = OrgUse(.chosen, teams: got.contains(s.id) ? now.teams.filter { $0 != id } + [id] : now.teams.filter { $0 != id }, people: now.people)
                                page.set(OrgPath.who(s.id), try await page.book.api.put(OrgPath.who(s.id), .object(["use": next.json])))
                            }
                        }
                        await page.again()
                    } }
                }.changes().accessibilityLabel("Change its silicons")
            }
        }
        if !its.isEmpty {
            Card { ForEach(its) { s in ListRow(s.spec.name, detail: s.spec.description, chevron: true, divider: s.id != its.last?.id, action: { if s.spec.can.manage { Beetle.nav.who(s.id) } else { Beetle.nav.openChat("s:\(s.id)") } }, leading: { Avatar(s.spec.who, size: Fit.face) }) } }
        }
        Under(its.isEmpty ? "The silicons that are for everyone in \(org.name), and no others." : "And every silicon that is for everyone in \(org.name).")
    }

    @ViewBuilder private func rights(_ page: OrgPage, _ team: OrgTeam) -> some View {
        let rights = page(OrgPath.org)["settings"]["rights"]
        if rights.isObject {
            HeadLine("Rights to the Home") { MoreBtn("All rights", OrgRoute(.home)) }
            Card { ForEach(OrgRight.allCases) { r in
                let has = Chosen(teams: rights[r.rawValue].strings("teams"), people: rights[r.rawValue].strings("people"))
                ListRow(r.title, detail: r.about, divider: r != .make, trailing: {
                    if team.adminTeam { RowEnd("As admins") } else {
                        Toggler(r.title, on: Binding { has.teams.contains(id) } set: { on in var c = has; c.teams.removeAll { $0 == id }; if on { c.teams.append(id) }; Task { await OrgRightsSave.save(page, r, c) } }).changes()
                    }
                })
            } }
        } else if !team.rights.isEmpty {
            HeadLine("Rights to the Home")
            Under(OrgRight.allCases.filter { team.rights.contains($0.rawValue) }.map(\.title).listed + ".")
        }
    }

    private func gone(_ page: OrgPage, _ team: OrgTeam, _ org: MyOrg) -> Sure {
        let alone = page.book.silicons.filter { $0.use.who == .chosen && $0.use.teams == [team.id] && $0.use.people.isEmpty }
        let more = alone.isEmpty ? "" : "\n\n\(alone.count == 1 ? "\(alone[0].spec.name) is" : "\(alone.count) silicons are") only for this team. After this, only owners and admins can use \(alone.count == 1 ? "it" : "them")."
        return Sure(title: "Delete \(team.name)?", text: "Its people stay in \(org.name), and lose what they had only by this team." + more, action: "Delete team", danger: true) {
            if await page.run("\(team.name) is gone.", { _ = try await page.book.api.delete(OrgPath.team(team.id)) }) { Beetle.nav.orgBack(to: OrgRoute(.teams)) }
        }
    }
}
