import SwiftUI

// When an organization's people were in Beetle and how much, one of them, and the same page with only oneself on it (Settings,
// Privacy). Never what was said. Below it, for who runs it, what changed and who did it.

/// A day of it, as Beetle counts it.
struct ActDay: Hashable { var day: String; var sent: Int; var calls: Int; var seconds: Int; init(_ j: JSON) { day = j.s("day"); sent = j.i("sent"); calls = j.i("calls"); seconds = j.i("seconds") } }

enum ActWords {
    static let foot = "This shows when and how much, not what was said. What people did in other apps isn’t here."
    static func minutes(_ s: Int) -> String {
        if s < 60 { return "under a minute" }
        if s < 5400 { return "\(Int((Double(s) / 60).rounded())) min" }
        let h = (Double(s) / 360).rounded() / 10
        return h == h.rounded() ? "\(Int(h)) h" : "\(h.formatted(.number.precision(.fractionLength(1)))) h"
    }
    static func calls(_ n: Int, _ seconds: Int) -> String? { n > 0 ? "\(OrgWords.count(n, "call")), \(minutes(seconds))" : nil }
    /// The first of so many days, as the server takes it.
    static func since(_ days: Int, now: Date = Date()) -> String { String(When.iso(now.addingTimeInterval(-Double(days - 1) * 86400)).prefix(10)) }
    static func kind(_ k: String) -> String { ["windows": "Windows computer", "android": "Android phone", "web": "Browser"][k] ?? OrgSignIn.word(k) }
    static func date(_ day: String) -> Date? { When.parse("\(day)T12:00:00Z") }
}

/// Messages by day, or by week when there are many days. What one of the columns stands for is said in the line above them: under
/// the pointer or a finger, with the arrow keys, or as VoiceOver goes through them. The same line says the whole otherwise.
struct DayChart: View {
    struct Col: Hashable { var from: String; var to: String; var sent = 0, calls = 0, seconds = 0 }
    var cols: [Col]
    var week: Bool
    @State private var lit: Int?
    @FocusState private var on: Bool

    init(_ days: [ActDay]) {
        week = days.count > 45
        cols = Self.cols(days)
    }
    static func cols(_ days: [ActDay]) -> [Col] {
        guard days.count > 45 else { return days.map { Col(from: $0.day, to: $0.day, sent: $0.sent, calls: $0.calls, seconds: $0.seconds) } }
        // From the end, so the last week is a whole one.
        return stride(from: days.count, to: 0, by: -7).map { end in
            let some = days[max(0, end - 7)..<end]
            return Col(from: some.first!.day, to: some.last!.day, sent: some.reduce(0) { $0 + $1.sent }, calls: some.reduce(0) { $0 + $1.calls }, seconds: some.reduce(0) { $0 + $1.seconds })
        }.reversed()
    }

    /// Who steps through the days stays on theirs when the page is updated.
    static func stays(_ lit: Int?, _ old: [Col], _ now: [Col]) -> Int? { lit.flatMap { i in old.indices.contains(i) ? now.firstIndex { $0.from == old[i].from } : nil } }

    private func short(_ d: String) -> String { ActWords.date(d)?.formatted(.dateTime.day().month(.abbreviated)) ?? d }
    private func named(_ c: Col) -> String { week ? "\(short(c.from)) to \(short(c.to))" : OrgWhen.long(ActWords.date(c.from)) }
    private func light(_ x: CGFloat, _ wide: CGFloat) { guard !cols.isEmpty, wide > 0 else { return }; let i = max(0, min(cols.count - 1, Int(x / wide * CGFloat(cols.count)))); if lit != i { lit = i } }

    var body: some View {
        let top = max(1, cols.map(\.sent).max() ?? 1), c = lit.flatMap { cols.indices.contains($0) ? cols[$0] : nil }, n = c?.sent ?? cols.reduce(0) { $0 + $1.sent }
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(verbatim: n.formatted()).type(Txt.title).monospacedDigit()
                Text(verbatim: c.map { "\($0.sent == 1 ? "message" : "messages")\(ActWords.calls($0.calls, $0.seconds).map { ", \($0)" } ?? "") · \(named($0))" } ?? "messages to silicons").type(Txt.small).lineLimit(2)
            }
            .frame(minHeight: 30)
            ZStack(alignment: .topLeading) {
                VStack { Ui.borderSubtle.frame(height: 1); Spacer(); Ui.border.frame(height: 1) }
                Canvas { g, size in
                    let w = size.width / CGFloat(max(1, cols.count)), gap = min(4, max(2, w * 0.25))
                    for (i, c) in cols.enumerated() where c.sent > 0 {
                        let h = max(2, CGFloat(c.sent) / CGFloat(top) * size.height), bar = min(24, w - gap)
                        let r = min(4, bar / 2, h)
                        let box = CGRect(x: CGFloat(i) * w + (w - bar) / 2, y: size.height - h, width: bar, height: h)
                        g.fill(UnevenRoundedRectangle(topLeadingRadius: r, topTrailingRadius: r).path(in: box), with: .color(Ui.accentFill.opacity(lit == nil || lit == i ? 1 : 0.4)))
                    }
                }
                Text(verbatim: top.formatted()).type(Txt.tiny).padding(.horizontal, 3).background(Ui.raised).offset(y: -8).accessibilityHidden(true)
            }
            .frame(height: 120)
            .overlay { GeometryReader { geo in
                Color.clear.contentShape(Rectangle())
                    .onContinuousHover { p in if case .active(let at) = p { light(at.x, geo.size.width) } else if !on { lit = nil } }
                    .gesture(SpatialTapGesture().onEnded { light($0.location.x, geo.size.width) })
                    // (Sideways only: up and down goes on scrolling the page.)
                    .simultaneousGesture(DragGesture(minimumDistance: 12).onChanged { g in if abs(g.translation.width) > abs(g.translation.height) { light(g.location.x, geo.size.width) } })
            } }
            .focusable().focused($on)
            .onKeyPress(.leftArrow) { lit = max(0, (lit ?? cols.count) - 1); return .handled }
            .onKeyPress(.rightArrow) { lit = min(cols.count - 1, (lit ?? cols.count - 2) + 1); return .handled }
            .onChange(of: on) { if !on { lit = nil } }
            .accessibilityElement().accessibilityLabel(week ? "Messages by week" : "Messages by day")
            .accessibilityValue((c ?? cols.last).map { "\(named($0)): \([OrgWords.count($0.sent, "message"), ActWords.calls($0.calls, $0.seconds)].compactMap { $0 }.joined(separator: ", "))" } ?? "")
            .accessibilityAdjustableAction { way in lit = way == .increment ? min(cols.count - 1, (lit ?? cols.count - 2) + 1) : max(0, (lit ?? cols.count) - 1) }
            HStack { Text(verbatim: cols.first.map { short($0.from) } ?? "").type(Txt.tiny); Spacer(); if cols.count > 4 { Text(verbatim: short(cols[(cols.count - 1) / 2].from)).type(Txt.tiny); Spacer() }; Text(verbatim: cols.last.map { short($0.from) } ?? "").type(Txt.tiny) }.accessibilityHidden(true)
        }
        .padding(14)
        .onChange(of: cols) { old, now in lit = Self.stays(lit, old, now) }
    }
}

struct ActPerson: Identifiable {
    struct Silicon: Identifiable { var handle: String; var name: String; var sent: Int; var calls: Int; var seconds: Int; var id: String { handle }; init(_ j: JSON) { handle = j.s("handle"); name = j.s("name"); sent = j.i("sent"); calls = j.i("calls"); seconds = j.i("seconds") } }
    var uuid: String; var who: Who; var seen: String?; var days: Int; var sent: Int; var calls: Int; var seconds: Int; var devices: [String]; var silicons: [Silicon]
    var id: String { uuid }
    /// Who has left has no name here any more, only their id.
    var name: String { who.name.isBlank || who.name == who.id ? AccountWords.bare(who.id) : who.name }
    init(_ j: JSON) { uuid = j.s("uuid"); who = Who(id: j.s("id"), name: j.s("name"), pfp: j.so("pfp"), kind: "carbon", uuid: j.so("uuid")); seen = j.so("last_seen"); days = j.i("days"); sent = j.i("sent"); calls = j.i("calls"); seconds = j.i("seconds"); devices = j.strings("devices"); silicons = j.list("silicons", Silicon.init) }
}

/// What one person did, in numbers.
private struct ActOne: View {
    var days: [ActDay]
    var p: ActPerson?
    var body: some View {
        Card { DayChart(days) }
        NumberCard(all: [.init(p?.days ?? 0, "day here", "days here"), .init(p?.calls ?? 0, "call", "calls"), .init(words: p?.devices.isEmpty == false ? p!.devices.map(ActWords.kind).joined(separator: ", ") : "–", "used")]).padding(.top, 12)
        if let all = p?.silicons, !all.isEmpty {
            HeadLine("By silicon")
            Card { ForEach(all) { s in ListRow(s.name, divider: s.id != all.last?.id, leading: { Avatar(Beetle.repo.silicon(s.handle)?.who ?? Who(id: "si:\(s.handle)", name: s.name, kind: "silicon"), size: Fit.face) }, trailing: { RowEnd(OrgWords.count(s.sent, "message"), small: ActWords.calls(s.calls, s.seconds)) }) } }
        }
    }
}

private struct ChooseDays: View {
    @Binding var days: Int
    var body: some View { Segments([(7, "7 days"), (30, "30 days"), (90, "90 days")], $days).accessibilityLabel("How far back") }
}

struct OrgActivity: View {
    /// One of them, by uuid.
    var who: String?
    @State private var days = 30
    @State private var team = ""

    var body: some View {
        if let me = Beetle.repo.me, let org = me.org {
            let more = who.map { "&person=\($0.enc)" } ?? (team.isEmpty ? "" : "&team=\(team.enc)"), at = "\(OrgPath.activity)?from=\(ActWords.since(days))\(more)", log = "/api/org/log?limit=30\(more)"
            AtWidth(spacing: 10) {
                ChooseDays(days: $days)
                if who == nil, !OrgBook.now.teams.isEmpty { Pick("Team", [("", me.can.activity == .all ? "Everybody" : "All your teams")] + OrgBook.now.teams.map { ($0.id, $0.name) }, $team) }
            }
            .padding(.top, 16).padding(.bottom, 14)
            OrgLive([at, log, OrgPath.teams, OrgPath.members]) { page in
                let j = page(at), byDay = j.list("by_day", ActDay.init), people = j.list("people", ActPerson.init).sorted { ($0.seen ?? "") > ($1.seen ?? "") }, all = page(OrgPath.members).b("all")
                if let who {
                    let still = page.book.members.first { $0.uuid == who }, p = people.first { $0.uuid == who }
                    if let face = still?.who ?? p?.who {
                        HStack(spacing: 10) {
                            HereFace(who: face, here: still?.here ?? false)
                            VStack(alignment: .leading, spacing: 0) { Text(verbatim: still?.label ?? p?.name ?? "").type(Txt.label); Text(verbatim: still.map { OrgWhen.here($0) } ?? (all ? "Not in \(org.name) any more" : "")).type(Txt.small) }
                            Spacer(minLength: 0)
                            if still != nil { MoreBtn("Their page", OrgRoute(.members, who)) }
                        }
                        .padding(.bottom, 12)
                    }
                    ActOne(days: byDay, p: p)
                } else {
                    Card { DayChart(byDay) }
                    HeadLine(OrgWords.count(people.count, "person was here", "people were here"))
                    if people.isEmpty { Under("Nobody in these days.") } else {
                        Card { LazyVStack(spacing: 0) { ForEach(people) { p in
                            let m = page.book.members.first { $0.uuid == p.uuid }
                            ListRow(p.name, detail: [m.map { OrgWhen.here($0) }?.nilIfBlank ?? (m == nil && all ? "Not in \(org.name) any more" : p.seen.map { "Last here \(When.ago($0))" }), OrgWords.count(p.days, "day"), Fit.pointer && !p.devices.isEmpty ? p.devices.map(ActWords.kind).joined(separator: ", ") : nil].compactMap { $0 }.joined(separator: " · "),
                                    chevron: true, divider: p.id != people.last?.id, action: { Beetle.nav.org(OrgRoute(.activity, p.uuid)) }, leading: { Avatar(p.who, size: Fit.face) }, trailing: { RowEnd(OrgWords.count(p.sent, "message"), small: ActWords.calls(p.calls, p.seconds)) })
                        } } }
                    }
                }
                OrgLog(page: page, path: log).id(log)
                Under(ActWords.foot)
            }
        }
    }
}

// ---------- what changed ----------

private struct OrgLog: View {
    var page: OrgPage
    var path: String
    /// What "Show more" brought, and where the next of it begins.
    @State private var older: [Item] = []
    @State private var before: String?
    @State private var went = false
    @State private var busy = false
    @State private var saving = false
    struct Item: Identifiable, Hashable { var id: String; var at: String; var text: String; init(_ j: JSON) { id = j.s("id"); at = j.s("at"); text = j.s("text") } }
    private struct Day: Identifiable { var id: String; var items: [Item] }

    private func cut(_ all: [Item]) -> [Day] {
        var out: [Day] = []
        for i in all { if let last = out.last, When.sameDay(last.items[0].at, i.at) { out[out.count - 1].items.append(i) } else { out.append(Day(id: i.id, items: [i])) } }
        return out
    }

    var body: some View {
        let first = page(path), now = first.list("items", Item.init), items = now + older.filter { o in !now.contains { $0.id == o.id } }, next = went ? before : first["before"].string ?? first.io("before").map(String.init)
        HeadLine("What changed") { if !items.isEmpty { Btn("Download", look: .ghost, icon: Ph.downloadSimple, busy: saving, action: download) } }
        if first.so("missing") != nil { NoteBox("What was changed at Silicon Organizations is missing here right now: it isn’t answering.").padding(.bottom, 10) }
        if items.isEmpty { Under("Nothing yet.") } else {
            Card { LazyVStack(alignment: .leading, spacing: 0) { ForEach(cut(items)) { d in
                Text(verbatim: When.dayLine(d.items[0].at)).type(Txt.small.weight(550)).padding(.horizontal, 14).padding(.top, 12).padding(.bottom, 2).accessibilityAddTraits(.isHeader)
                ForEach(d.items) { e in
                    HStack(alignment: .firstTextBaseline, spacing: 12) { Text(verbatim: e.text).type(Txt.body).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity, alignment: .leading); Text(verbatim: When.clock(e.at)).type(Txt.tiny).monospacedDigit() }
                        .padding(.horizontal, 14).padding(.vertical, 6).accessibilityElement(children: .combine)
                }
            } }.padding(.bottom, 8) }
        }
        if let next { Btn("Show more", look: .secondary, busy: busy) { Task { await more(next) } }.padding(.top, 10) }
    }

    private func more(_ from: String) async {
        busy = true
        do { let got = try await page.book.api.get("\(path)&before=\(from.enc)"); older += got.list("items", Item.init); before = got["before"].string ?? got.io("before").map(String.init); went = true } catch { Toast.show(error.saying) }
        busy = false
    }
    private func download() {
        saving = true
        Task {
            do {
                let (data, _) = try await page.book.api.data(path.replacingOccurrences(of: "/api/org/log?limit=30", with: "/api/org/log.csv?").replacingOccurrences(of: "?&", with: "?"))
                let at = FileManager.default.temporaryDirectory.appending(path: "\(OrgId.slug(Beetle.repo.me?.org?.name ?? "organization"))-changes.csv")
                try data.write(to: at)
                try await Keep.file(at, as: at.lastPathComponent)
            } catch { Toast.show(error.saying) }
            saving = false
        }
    }
}

// ---------- oneself ----------

/// Settings, Privacy, for somebody in an organization: what its admins see about them.
struct OwnActivity: View {
    @State private var days = 30
    var body: some View {
        if let me = Beetle.repo.me, let org = me.org, let uuid = me.account?.uuid {
            let at = "\(OrgPath.activity)?from=\(ActWords.since(days))&person=\(uuid.enc)"
            HeadLine("What \(org.name)’s admins see about you")
            Text("The same page they see, with only you on it. We keep it for 90 days.").type(Txt.small).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4)
            ChooseDays(days: $days).padding(.vertical, 12)
            OrgLive([at]) { page in
                ActOne(days: page(at).list("by_day", ActDay.init), p: page(at).list("people", ActPerson.init).first)
                Under("They don’t see your messages. A silicon keeps a log of its work, and what you wrote to it can be in there: whoever looks after that silicon can open it, and that is noted.")
            }
        }
    }
}
