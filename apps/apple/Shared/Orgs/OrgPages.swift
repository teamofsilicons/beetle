import SwiftUI

// The pages of an organization in Settings: which there are for whom, where each is, and the first of them: the overview, its
// silicons, and who may see and change its Home. Its people are in OrgPeople, its teams in OrgTeams, what it is run with in
// OrgAdmin, and when people were here in OrgActivity (the web has the same in web/org-*.js).

extension OrgSection {
    @MainActor static var mine: [OrgSection] {
        let me = Beetle.repo.me, offered = OrgBook.now.known(OrgPath.owners)?["offers"].array.contains { $0.b("mine") } == true
        return allCases.filter { $0.there(me, offered: offered) }
    }
}

extension OrgRoute {
    /// From one on the web, `#/org/members`. (`#/org/join/…` and `#/org/invite/…` are for who isn't in it yet.)
    @MainActor init?(link url: URL, base: String) {
        guard OpenLinks.sameOrigin(url, base: base), Beetle.repo.me?.org != nil, let p = url.fragment?.split(separator: "/").map(String.init), p.first == "org", p.count < 2 || OrgSection(rawValue: p[1]) != nil else { return nil }
        self.init(path: Array(p.dropFirst()))
    }
    /// What the page is called; a person's or a team's is their name.
    @MainActor var title: String {
        guard let at else { return section.label }
        switch section {
        case .teams: return OrgBook.now.teams.first { $0.id == at }?.name ?? "Team"
        default: return OrgBook.now.members.first { $0.uuid == at }?.label ?? OrgBook.now.known(OrgPath.member(at))?.so("name")?.nilIfBlank ?? "Somebody"
        }
    }
}

/// The page itself, without what each app has around it.
struct OrgPageView: View {
    var route: OrgRoute
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            switch (route.section, route.at) {
            case (.overview, _): OrgOverview()
            case (.profile, _): OrgProfile()
            case (.members, let id?): OrgOnePerson(uuid: id)
            case (.members, nil): OrgPeople()
            case (.teams, let id?): OrgOneTeam(id: id)
            case (.teams, nil): OrgTeams()
            case (.invites, _): OrgInvitesPage()
            case (.silicons, _): OrgSilicons()
            case (.home, _): OrgRights()
            case (.guests, _): OrgGuests()
            case (.activity, let who): OrgActivity(who: who).id(who)
            case (.security, _): OrgSecurity()
            case (.owners, _): OrgOwners()
            case (.leave, _): OrgLeave()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// ---------- what they are made of ----------

/// Something that is asked about first, because it can't be put back with a press, or gives much.
struct Sure: Identifiable {
    let id = UUID()
    var title: String
    var text: String
    var action: String
    var danger = false
    var run: () async -> Void
}
extension View {
    func sure(_ what: Binding<Sure?>) -> some View {
        alert(what.wrappedValue?.title ?? "", isPresented: Binding { what.wrappedValue != nil } set: { if !$0 { what.wrappedValue = nil } }, presenting: what.wrappedValue) { s in
            Button(s.action, role: s.danger ? .destructive : nil) { Task { await s.run() } }
            Button("Cancel", role: .cancel) {}
        } message: { s in Text(verbatim: s.text) }
    }
}

/// The way to another page, beside a heading.
struct MoreBtn: View {
    var text: String
    var run: () -> Void
    init(_ text: String, _ run: @escaping () -> Void) { self.text = text; self.run = run }
    init(_ text: String, _ to: OrgRoute) { self.init(text) { Beetle.nav.org(to) } }
    var body: some View {
        Button { Feel.tap(); run() } label: {
            HStack(spacing: 3) { Text(verbatim: text).type(Txt.small.weight(550).color(Ui.secondary)); PhIcon(Ph.caretRight, size: 11, tint: Ui.textMuted) }
                .padding(.horizontal, 8).frame(minHeight: Fit.press).contentShape(Rectangle())
        }
        .buttonStyle(PlainPress())
    }
}

/// Words at the end of a row.
struct RowEnd: View {
    var text: String?
    var small: String?
    var faint = false
    init(_ text: String?, small: String? = nil, faint: Bool = false) { self.text = text; self.small = small; self.faint = faint }
    var body: some View {
        VStack(alignment: .trailing, spacing: 1) {
            if let text, !text.isEmpty { Text(verbatim: text).type(Txt.small.color(faint ? Ui.textMuted : Ui.secondary)) }
            if let small, !small.isEmpty { Text(verbatim: small).type(Txt.tiny) }
        }
        .multilineTextAlignment(.trailing).lineLimit(2).frame(maxWidth: 170, alignment: .trailing).fixedSize(horizontal: true, vertical: false)
    }
}

/// Somebody's face, with a dot while they are here.
struct HereFace: View {
    var who: Who
    var here = false
    var size: CGFloat = Fit.face
    var body: some View {
        Avatar(who, size: size).overlay(alignment: .bottomTrailing) {
            if here { let d = max(9, size * 0.24); Circle().fill(Ui.green.fill).frame(width: d, height: d).padding(1.5).background(Ui.raised, in: Circle()).offset(x: 1.5, y: 1.5).accessibilityLabel("Here now") }
        }
    }
}

/// The top of a page about one thing: its picture, its name, and what can be done with it.
struct OrgTop<Face: View, Acts: View>: View {
    var name: String
    var lines: [String]
    @ViewBuilder var face: () -> Face
    @ViewBuilder var acts: () -> Acts
    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: 16) { face(); words; Spacer(minLength: 12); HStack(spacing: 8) { acts() }.fixedSize() }
            VStack(alignment: .leading, spacing: 14) { HStack(spacing: 16) { face(); words; Spacer(minLength: 0) }; AtWidth(spacing: 8) { acts() } }
        }
        .padding(.top, 16)
    }
    private var words: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: name).type(Txt.title).fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
            ForEach(lines.filter { !$0.isEmpty }, id: \.self) { Text(verbatim: $0).type(Txt.small).fixedSize(horizontal: false, vertical: true) }
        }
    }
}

/// A number with what it counts under it; a few of them share a card.
struct NumberCard: View {
    struct One: Hashable { var n: String; var label: String; init(_ n: Int, _ one: String, _ many: String) { self.n = n.formatted(); label = n == 1 ? one : many }; init(words: String, _ label: String) { n = words; self.label = label } }
    var all: [One]
    var body: some View {
        Card {
            HStack(alignment: .top, spacing: 12) {
                ForEach(all, id: \.self) { o in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: o.n).type(Txt.title).monospacedDigit().lineLimit(2).minimumScaleFactor(0.7)
                        Text(verbatim: o.label).type(Txt.small).fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
                }
            }
            .padding(14)
        }
    }
}

/// Faces in rows, each of which opens something.
struct FaceGrid<Item: Identifiable, Face: View>: View {
    var all: [Item]
    var words: (Item) -> (String, String)
    var open: (Item) -> Void
    @ViewBuilder var face: (Item) -> Face
    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: Fit.pointer ? 104 : 86), spacing: 8, alignment: .top)], alignment: .leading, spacing: 8) {
            ForEach(all) { x in
                let (name, under) = words(x)
                Button { Feel.tap(); open(x) } label: {
                    VStack(spacing: 6) {
                        face(x)
                        VStack(spacing: 0) { Text(verbatim: name).type(Txt.label).lineLimit(1); Text(verbatim: under.isEmpty ? " " : under).type(Txt.small).lineLimit(1) }
                    }
                    .frame(maxWidth: .infinity).padding(.vertical, 10).padding(.horizontal, 4).contentShape(Rectangle())
                }
                .buttonStyle(RowPress(radius: 14))
            }
        }
    }
}

extension SiliconSpec {
    var onNow: Bool { ["running", "starting"].contains(status?.state ?? "") }
    var finished: Bool { stage == nil || stage == "deployed" }
    var doing: String { !finished ? "Not finished" : onNow ? "Running" : SiliconWords.state(status?.state) }
}

// ---------- the overview ----------

struct OrgOverview: View {
    private var repo: Repo { Beetle.repo }

    var body: some View {
        if let me = repo.me, let org = me.org {
            let sees = me.can.activity != .own
            OrgLive(needs: [OrgNeed(OrgPath.org), OrgNeed(OrgPath.members), OrgNeed(OrgPath.owners, or: .object([:]))] + (me.can.invite ? [OrgNeed(OrgPath.invites)] : []) + (sees ? [OrgNeed(OrgPath.activity)] : [])) { page in
                let counts = page(OrgPath.org)["counts"], people = page.book.members
                OrgTop(name: org.name, lines: [[org.id, counts.io("members").map { OrgWords.count($0, "person", "people") }, counts.io("silicons").map { OrgWords.count($0, "silicon") }].compactMap { $0 }.joined(separator: " · "),
                                              "You’re \(org.role == .member ? "a member" : org.role == .admin ? "an admin" : "an owner"), as \(AccountWords.bare(me.account?.id ?? ""))."]) {
                    OrgMark(id: org.id, name: org.name, logo: org.logo, size: 64)
                } acts: {
                    if me.can.invite { Btn("Invite people", look: .secondary, icon: Ph.userPlus) { OrgShare.shared.invite() } }
                    if me.can.make || me.can.ask { Btn(me.can.make ? "New silicon" : "Ask for a silicon", icon: Ph.sparkle) { Beetle.nav.go(.newSilicon(resume: nil)) } }
                }
                waiting(page, org)
                let silicons = repo.silicons.filter { $0.org?.id == org.id }
                HeadLine("Silicons") { MoreBtn("All silicons", OrgRoute(.silicons)) }
                if silicons.isEmpty { Under(me.can.make ? "\(org.name) has none yet." : "\(org.name) has no silicons for you yet.") } else {
                    FaceGrid(all: Array(silicons.prefix(8))) { ($0.name, $0.doing) } open: { Beetle.nav.openSilicon("s:\($0.handle)", unfinished: !$0.finished) } face: { Avatar($0.who, size: 52) }
                }
                if me.can.home { home(me, org) }
                if sees {
                    let days = page(OrgPath.activity)["by_day"].array, here = page(OrgPath.activity)["people"].array.count
                    HeadLine(me.can.activity == .teams ? "Last 30 days, in the teams you look after" : "Last 30 days") { MoreBtn("Activity", OrgRoute(.activity)) }
                    NumberCard(all: [.init(here, "person was here", "people were here"), .init(days.reduce(0) { $0 + $1.i("sent") }, "message to silicons", "messages to silicons"), .init(days.reduce(0) { $0 + $1.i("calls") }, "call", "calls")])
                }
                HeadLine(page(OrgPath.members).b("all") ? "People" : "People you see") { MoreBtn("Members", OrgRoute(.members)) }
                FaceGrid(all: Array(people.prefix(8))) { p in (p.uuid == me.account?.uuid ? "You" : p.label, p.role == .member ? p.teams.map(\.name).joined(separator: ", ") : p.role.word) } open: { Beetle.nav.org(OrgRoute(.members, $0.uuid)) } face: { HereFace(who: $0.who, here: $0.here, size: 52) }
            }
            .task { await repo.loadSilicons(); if me.can.home { _ = await repo.loadHome() } }
        }
    }

    /// Everything that waits for this person: who asks to come in, silicons that are asked for, ownership that is offered.
    @ViewBuilder private func waiting(_ page: OrgPage, _ org: MyOrg) -> some View {
        let asked = page(OrgPath.invites).list("asked", OrgAsked.init), wishes = SiliconAsks.shared.waiting.filter { $0.org != nil && $0.mayAnswer }, offers = page(OrgPath.owners)["offers"].array.filter { $0.b("mine") }
        if !asked.isEmpty || !wishes.isEmpty || !offers.isEmpty {
            let n = asked.count + wishes.count + offers.count
            HeadLine("Waiting for you")
            Card {
                ForEach(Array(asked.enumerated()), id: \.element.id) { i, a in
                    ListRow("\(a.who.label) asks to join", detail: a.note.map { "“\($0)”" } ?? When.ago(a.at), chevron: true, divider: i < n - 1, action: { Beetle.nav.org(OrgRoute(.invites)) }, leading: { Avatar(a.who, size: Fit.face) })
                }
                ForEach(Array(wishes.enumerated()), id: \.element.id) { i, w in
                    ListRow(w.title, detail: w.says, chevron: true, divider: asked.count + i < n - 1, action: { Beetle.nav.look(at: w.id) }, leading: { Avatar(w.by, size: Fit.face) })
                }
                ForEach(Array(offers.enumerated()), id: \.offset) { i, o in
                    ListRow("\(o["by"].s("name")) offers you ownership of \(org.name)", detail: "You decide whether you take it.", chevron: true, divider: asked.count + wishes.count + i < n - 1, action: { Beetle.nav.org(OrgRoute(.owners)) }, leading: { Avatar(Who(id: o["by"].s("id"), name: o["by"].s("name"), pfp: o["by"].so("pfp"), kind: "carbon"), size: Fit.face) })
                }
            }
        }
    }

    @ViewBuilder private func home(_ me: Me, _ org: MyOrg) -> some View {
        let home = repo.home, made = home?.accounts.filter(\.connected) ?? []
        let low = me.can.usage ? made.filter { $0.tightest?.leftPct != nil }.min { $0.tightest!.leftPct! < $1.tightest!.leftPct! } : nil
        HeadLine("Home") { if me.can.settings { MoreBtn("Who can see it", OrgRoute(.home)) } }
        Card {
            ListRow(home == nil ? "Looking at the Home…" : home?.live == false ? "Home is offline" : made.isEmpty ? (home?.accounts.isEmpty == false ? "Home is signed out" : "No model account yet") : "\(OrgWords.count(made.count, "model account")) connected",
                    detail: low.map { "\($0.name): \($0.tightest!.leftPct!)% left of its \(($0.tightest!.label ?? "limit").lowercased())" } ?? "The model accounts its silicons think with.",
                    icon: Ph.houseSimple, chevron: true, divider: false, action: { Beetle.nav.home() }, trailing: { if me.can.usage { HStack(spacing: 4) { ForEach(made.prefix(4)) { UsageRings($0) } } } })
        }
        Under(OrgWords.oneHome(org.name))
    }
}

// ---------- its silicons ----------

struct OrgSilicons: View {
    @State private var bringing: Sure?
    @State private var busy = false
    private var repo: Repo { Beetle.repo }
    private struct Elsewhere: Identifiable { var who: Who; var uuid: String; var id: String { uuid }; init(_ j: JSON) { uuid = j.s("uuid"); who = Who(id: j.s("id"), name: j.s("name"), pfp: j.so("pfp"), kind: "silicon", uuid: j.so("uuid")) } }

    var body: some View {
        if let me = repo.me, let org = me.org {
            OrgLive([OrgPath.silicons, OrgPath.org]) { page in
                // How each is doing is what the chats know: that is heard at once.
                let all = page.book.silicons.map { s in var s = s; if let now = repo.silicon(s.spec.handle) { s.spec.status = now.status; s.spec.displayName = now.displayName } ; return s }
                let mine = all.filter { $0.spec.can.manage && $0.spec.finished }, asked = SiliconAsks.shared.items.filter { $0.org != nil && ($0.waits || $0.mine) }
                if me.can.settings {
                    Card {
                        ListRow("New silicons are for", detail: "Each one can be changed by itself. Owners and admins can always use all of them.", divider: false, trailing: {
                            Pick("New silicons are for", [(OrgUse.Who.everyone, "Everyone"), (.chosen, "Who I choose")], Binding { page.book.use } set: { set(page, $0) }).changes()
                        })
                    }
                    .padding(.top, 16)
                }
                if !asked.isEmpty {
                    HeadLine(me.can.settings ? "Waiting for an answer" : "You asked for")
                    Card { ForEach(asked) { a in AskedSilicon(ask: a, last: a.id == asked.last?.id) } }
                }
                HeadLine("Silicons") {
                    let off = mine.filter { !$0.spec.onNow }, on = mine.filter { $0.spec.onNow }
                    if off.count > 1 { Btn("Start all", look: .ghost, busy: busy) { every(off, "resume") } }
                    if on.count > 1 { Btn("Pause all", look: .ghost, busy: busy) { every(on, "pause") } }
                    if me.can.make || me.can.ask { Btn(me.can.make ? "New silicon" : "Ask for one", look: .secondary, icon: Ph.plus) { Beetle.nav.go(.newSilicon(resume: nil)) } }
                }
                if all.isEmpty { Under(me.can.make ? "\(org.name) has none yet. What you make here belongs to \(org.name)." : "\(org.name) has no silicons for you yet.") } else {
                    Card {
                        ForEach(all) { s in
                            let manage = s.spec.can.manage
                            ListRow(s.spec.name, detail: [s.spec.finished && s.spec.onNow ? nil : s.spec.doing, s.spec.description?.nilIfBlank].compactMap { $0 }.joined(separator: " · ").nilIfBlank ?? s.spec.id, chevron: true, divider: s.id != all.last?.id,
                                    action: { if manage, s.spec.finished { Beetle.nav.who(s.spec.handle) } else { Beetle.nav.openSilicon("s:\(s.spec.handle)", unfinished: !s.spec.finished) } },
                                    leading: { Avatar(s.spec.who, size: Fit.face) },
                                    trailing: { if manage { RowEnd(s.forAll(page.book.use) ? "Everyone" : s.words ?? "Only owners and admins", small: [s.guests > 0 ? OrgWords.count(s.guests, "guest") : nil, s.spec.maker.map { "by \($0)" }].compactMap { $0 }.joined(separator: " · ")) } })
                        }
                    }
                }
                Under(OrgWords.oneHome(org.name))
                let out = page(OrgPath.silicons).list("elsewhere", Elsewhere.init)
                if !out.isEmpty {
                    HeadLine("Bring one to Beetle")
                    Card { ForEach(out) { s in
                        ListRow(s.who.label, detail: s.who.id, divider: s.id != out.last?.id, leading: { Avatar(s.who, size: Fit.face) }, trailing: {
                            Btn("Bring", look: .secondary) { bringing = Sure(title: "Bring \(s.who.label) to Beetle?", text: "It stops where it runs now, because it gets a new key. Then it lives in \(org.name)’s Home.", action: "Bring \(s.who.label)") { await bring(s, page) } }.changes().accessibilityLabel("Bring \(s.who.label) to Beetle")
                        })
                    } }
                    Under("\(org.name)’s silicons that run somewhere else.")
                }
            }
            .sure($bringing)
            .task { await repo.loadSilicons(); await SiliconAsks.shared.load() }
        }
    }

    private func set(_ page: OrgPage, _ use: OrgUse.Who) {
        let was = page(OrgPath.org), word = use == .chosen ? "chosen" : "everyone"
        Task { await page.trying(OrgPath.org, was.setting("settings", "use", .string(word))) { was.merging(.object(["settings": try await page.book.api.patch(OrgPath.settings, .of(["use": word]))["settings"]])) } }
    }
    private func every(_ some: [OrgSilicon], _ act: String) { busy = true; Task { for s in some { await SiliconSave.act(s.spec.handle, act) }; busy = false } }
    private func bring(_ s: Elsewhere, _ page: OrgPage) async {
        await page.run {
            let got = try await page.book.api.post("\(OrgPath.silicons)/bring", .of(["uuid": s.uuid]))
            await repo.loadSilicons(); await repo.loadRail(); await page.again()
            if let h = got.so("handle") { Beetle.nav.openChat("s:\(h)") }
        }
    }
}

/// A silicon somebody asked for: what waits for an answer here, or what became of what one asked for oneself.
private struct AskedSilicon: View {
    var ask: SiliconAsk
    var last: Bool
    var body: some View {
        if !ask.mine { ListRow(ask.title, detail: ask.says, chevron: true, divider: !last, action: { Beetle.nav.look(at: ask.id) }, leading: { Avatar(ask.wish, size: Fit.face) }) } else {
            let by = ask.answeredBy ?? "An owner or admin", open = ask.state == "made" ? ask.handle : nil
            ListRow((ask.made ?? ask.wish).label, detail: ask.state == "waiting" ? "Owners and admins were asked." : ask.state == "making" ? (ask.stopped ? ask.says : "It’s being made.") : ask.state == "made" ? "\(by) said yes." : "\(by) said no.\(ask.reason.map { " “\($0)”" } ?? "")",
                    chevron: open != nil, divider: !last, action: open.map { h in { Beetle.nav.openChat("s:\(h)") } }, leading: { Avatar(ask.made ?? ask.wish, size: Fit.face) }, trailing: { if open == nil { RowEnd(When.ago(ask.at)) } })
        }
    }
}

// ---------- who may see and change the Home ----------

enum OrgRight: String, CaseIterable, Identifiable {
    case home, usage, configure, make
    var id: String { rawValue }
    var title: String { switch self { case .home: "See the Home"; case .usage: "See usage"; case .configure: "Change the Home"; case .make: "Make silicons" } }
    var about: String {
        switch self {
        case .home: "Its model accounts by name, its silicons and its models. Not how much is used."
        case .usage: "Limits, and how much is used."
        case .configure: "Connect and remove model accounts, and choose models. Includes the two above."
        case .make: "And look after the ones they made."
        }
    }
    var icon: String { switch self { case .home: Ph.eye; case .usage: Ph.gauge; case .configure: Ph.slidersHorizontal; case .make: Ph.sparkle } }

    /// Who has it now, each with why: owners and admins, and who it was given to. Who may change the Home sees it and its usage too.
    func now(_ rights: JSON, teams: [OrgTeam], people: [OrgMember]) -> [(who: OrgMember, why: String)] {
        let given = ([self] + (self == .home || self == .usage ? [.configure] : [])).map { rights[$0.rawValue] }
        return people.compactMap { p in
            if p.runs { return (p, p.role.word) }
            if self == .make, p.teams.contains(where: \.admin) { return (p, "Team admin") }
            if given.contains(where: { $0.strings("people").contains(p.uuid) }) { return (p, "Chosen") }
            return teams.first { t in t.members.contains(p.uuid) && given.contains { $0.strings("teams").contains(t.id) } }.map { (p, $0.name) }
        }
    }
}

enum OrgRightsSave {
    /// Gives a right, or takes it back: shown at once, and for a while with the way back.
    @MainActor static func save(_ page: OrgPage, _ right: OrgRight, _ next: Chosen, undo: Bool = true) async {
        let was = page(OrgPath.org), old = was["settings"]["rights"][right.rawValue], back = Chosen(teams: old.strings("teams"), people: old.strings("people"))
        let value = JSON.of(["teams": next.teams, "people": next.people])
        await page.trying(OrgPath.org, was.setting("settings", "rights", was["settings"]["rights"].setting(right.rawValue, value)), undo: undo ? { Task { await save(page, right, back, undo: false) } } : nil) {
            page(OrgPath.org).setting("settings", try await page.book.api.patch(OrgPath.settings, .object(["rights": .object([right.rawValue: value])]))["settings"])
        }
    }
}

struct OrgRights: View {
    @State private var choosing: Choosing?
    @State private var open: Set<OrgRight> = []
    private static let madeIn = "At Silicon Organizations it’ll say that you made them. Beetle notes who asked."

    var body: some View {
        if let org = Beetle.repo.me?.org {
            OrgLive([OrgPath.org, OrgPath.teams, OrgPath.members]) { page in
                let made = Beetle.repo.home?.accounts.filter(\.connected).map(\.name) ?? []
                Card {
                    ListRow("Open \(org.name)’s Home", detail: made.isEmpty ? "The model accounts its silicons think with, and what is left of them." : made.count > 3 ? "\(made.prefix(3).joined(separator: ", ")) and \(made.count - 3) more" : made.listed,
                            icon: Ph.houseSimple, chevron: true, divider: false, action: { Beetle.nav.home() })
                }
                .padding(.top, 16)
                Under(OrgWords.oneHome(org.name))
                HeadLine("Who can also")
                Text("Owners and admins always can. Give a right to teams or to single people.").type(Txt.small).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4).padding(.bottom, 10)
                Card { ForEach(OrgRight.allCases) { r in right(r, page); if r != .make { Ui.borderSubtle.frame(height: 1).padding(.leading, 14) } } }
            }
            .choosing($choosing)
        }
    }

    private func right(_ r: OrgRight, _ page: OrgPage) -> some View {
        let rights = page(OrgPath.org)["settings"]["rights"], teams = page.book.teams, people = page.book.members
        let value = Chosen(teams: rights[r.rawValue].strings("teams"), people: rights[r.rawValue].strings("people")), now = r.now(rights, teams: teams, people: people), on = open.contains(r)
        return HStack(alignment: .top, spacing: 12) {
            PhIcon(r.icon, size: Fit.pointer ? 18 : 20, tint: Ui.secondary).padding(.top, 1)
            VStack(alignment: .leading, spacing: 8) {
                VStack(alignment: .leading, spacing: 1) { Text(verbatim: r.title).type(Txt.body); Text(verbatim: r.about).type(Txt.small).fixedSize(horizontal: false, vertical: true) }
                ChosenChips(chosen: value, teams: teams, people: people, choose: {
                    choosing = .who("Who can \(r.title.prefix(1).lowercased())\(r.title.dropFirst())?", text: r == .make ? Self.madeIn : "", teams: teams, people: people, chosen: value, always: { $0.runs ? "\($0.role.word), always" : "" }) { got in Task { await OrgRightsSave.save(page, r, got) } }
                }) { next in Task { await OrgRightsSave.save(page, r, next) } }
                if r == .make, !value.isEmpty { Text(Self.madeIn).type(Txt.small).fixedSize(horizontal: false, vertical: true) }
                Button { withAnimation(.snappy(duration: 0.2)) { if on { open.remove(r) } else { open.insert(r) } } } label: {
                    HStack(spacing: 5) { PhIcon(on ? Ph.caretDown : Ph.caretRight, size: 11, tint: Ui.textMuted); Text(verbatim: "\(OrgWords.count(now.count, "person", "people")) now").type(Txt.small.weight(550).color(Ui.secondary)) }.frame(minHeight: Fit.pill).contentShape(Rectangle())
                }
                .buttonStyle(PlainPress()).accessibilityValue(on ? "Open" : "Closed")
                if on { ForEach(now, id: \.who.uuid) { p in HStack(spacing: 8) { Avatar(p.who.who, size: 20); Text(verbatim: p.who.label).type(Txt.body).lineLimit(1); Text(verbatim: p.why).type(Txt.small).lineLimit(1) } } }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(14)
    }
}

extension JSON {
    /// The same with one of its fields another one.
    func setting(_ key: String, _ value: JSON) -> JSON { merging(.object([key: value])) }
    func setting(_ a: String, _ b: String, _ value: JSON) -> JSON { setting(a, self[a].setting(b, value)) }
}
