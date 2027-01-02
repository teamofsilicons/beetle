import SwiftUI
import Observation

// A silicon asks for a new silicon (server/silicon-requests.js): its row among the Requests, its card on top of the
// chat with the silicon that asks, and everything the new one would be, with the answer. Nothing is made without
// the carbon's yes, and every word of it is Beetle's or shown as plain text. A Beetle from before this has none.

/// One that was asked for, as the list and the card show it. Beetle words its title and what it says.
struct SiliconAsk: Hashable, Sendable, Identifiable {
    var id = ""
    var at: String?
    /// Which version of it this is: the yes says which one they saw.
    var rev = 0
    var state = ""
    /// Said yes to, and it did not start.
    var stopped = false
    var title = ""
    var says = ""
    /// It has a card in the chat with the silicon that asked.
    var card = false
    /// That silicon can't ask this carbon any more.
    var blocked = false
    /// Who asks, and the one they ask for.
    var by = Who()
    var wish = Who()
    var about = ""
    var why = ""
    /// What came of it, and its handle here.
    var made: Who?
    var handle: String?
    /// The organization it is for; whether one asked oneself, and may answer; who answered, and what they wrote to a no.
    var org: String?
    var mine = false, mayAnswer = true
    var answeredBy: String?
    var reason: String?

    init(_ j: JSON) {
        org = j["org"].so("name") ?? j.so("org"); mine = j.b("mine"); mayAnswer = j["may_answer"].boolOrNil ?? true
        answeredBy = j["answeredBy"].so("name")?.nilIfBlank; reason = j.so("reason")?.nilIfBlank
        id = j.s("id"); at = j.so("at"); rev = j.i("rev"); state = j.s("state"); stopped = j.b("stopped"); title = j.s("title"); says = j.s("says")
        card = j.b("card"); blocked = j.b("blocked")
        by = Who(j["silicon"]); by.kind = by.kind ?? "silicon"
        wish = Who(j["wish"]); wish.kind = "silicon"
        about = j["wish"].s("about"); why = j["wish"].s("why")
        made = j.opt("made", Who.init); made?.kind = "silicon"; handle = j["made"].so("handle")
    }

    var waits: Bool { state == "waiting" }
    var making: Bool { state == "making" && !stopped }

    /// The request a link of this Beetle's leads to (https://…/#/requests/<id>): a notification has one.
    static func linked(_ url: URL, base: String) -> String? {
        guard OpenLinks.sameOrigin(url, base: base), let f = url.fragment, f.hasPrefix("/requests/") else { return nil }
        return String(f.dropFirst("/requests/".count)).removingPercentEncoding?.nilIfBlank
    }
}

/// Everything the new one would be, in parts to read.
struct SiliconAskWhole: Hashable, Sendable {
    struct Item: Hashable, Sendable { var title = "", note = "", text = "" }
    struct Part: Hashable, Sendable, Identifiable { var id = "", title = "", note = "", items: [Item] = [] }
    var ask: SiliconAsk
    var parts: [Part] = []
    var note = ""
    /// The create form, filled in with it; nil once it is answered.
    var form: JSON?

    init(_ j: JSON) {
        ask = SiliconAsk(j)
        parts = j.list("parts") { p in
            Part(id: p.s("id"), title: p.s("title"), note: p.s("note"), items: p.list("items") { Item(title: $0.s("title"), note: $0.s("note"), text: $0.s("text")) })
        }
        note = j.s("note"); form = j["form"].isObject ? j["form"] : nil
    }
}

/// What silicons asked this carbon for.
@MainActor
@Observable
final class SiliconAsks {
    private static let each = Each { SiliconAsks() }
    static var shared: SiliconAsks { each.now }
    @ObservationIgnored private let api = Beetle.api
    @ObservationIgnored private let repo = Beetle.repo
    @ObservationIgnored private let nav = Beetle.nav
    private(set) var items: [SiliconAsk] = []
    /// Those that can't ask any more.
    private(set) var blocked: [Who] = []
    /// Counts the times the create form was filled in with one: its page takes that up when it is open.
    private(set) var filled = 0
    /// Said yes to here, and where they were then: its chat opens when it is ready, unless they went on to something else.
    @ObservationIgnored private var said: [String: AnyHashable] = [:]
    @ObservationIgnored private lazy var reading = Latest { [weak self] in await self?.read() }

    var waiting: [SiliconAsk] { items.filter(\.waits) }
    /// The cards on top of the chat with `id`.
    func cards(with id: String?) -> [SiliconAsk] { id.map { id in Array(items.filter { $0.card && $0.by.id == id }.prefix(3)) } ?? [] }

    func heard(_ ev: JSON) { if ev.type == "hello" || ev.type == "silicon-requests" { reading.say() } }
    func load() async { reading.say(); await reading.said() }
    func forget() { items = []; blocked = []; said = [:] }

    private func read() async {
        guard let who = repo.signIn, let j = try? await api.get("/api/silicon-requests"), who == repo.signIn else { return }
        took(j)
    }

    func took(_ j: JSON) {
        guard let list = j["items"].arrayOrNil else { return }
        withAnimation(.snappy(duration: 0.22)) { items = list.map(SiliconAsk.init); blocked = j.list("blocked", Who.init) }
        items.forEach(finished)
    }

    private func finished(_ a: SiliconAsk) {
        guard let from = said[a.id], a.state == "made" || a.stopped else { return }
        said[a.id] = nil
        guard let h = a.handle else { return }
        let name = a.made?.label ?? a.wish.label
        if a.stopped { Toast.show("\(a.title). \(a.says)", label: "Open") { [nav] in nav.openSilicon("s:\(h)", unfinished: true) }; return }
        Task {
            await repo.loadRail()
            Task { await repo.loadSilicons() }
            if Beetle.foreground, nav.place == from { Toast.show("\(name) is live. Say hello."); nav.openChat("s:\(h)") }
            else { Toast.show("\(name) is live.", label: "Open") { [nav] in nav.openChat("s:\(h)") } }
        }
    }

    // ---------- the answers ----------

    func whole(_ id: String) async throws -> SiliconAskWhole { SiliconAskWhole(try await api.get("/api/silicon-requests/\(id.enc)")) }

    /// What became of a yes; `changed`: the silicon changed it after they saw it, and nothing is made.
    enum Said { case yes, no, changed }

    /// Yes: it is made as it was asked for. `with` asks for the one approval Silicon Accounts may want first.
    func create(_ a: SiliconAsk, with m: CreateModel) async -> Said {
        do {
            _ = try await m.approved { [api] in try await api.post("/api/silicon-requests/\(a.id.enc)/create", .of(["rev": a.rev, "timezone": TimeZone.current.identifier])) }
        } catch {
            Toast.show(error.saying)
            guard (error as? ApiError)?.code == "changed" else { return .no }
            reading.say()
            return .changed
        }
        Feel.success()
        Toast.show("Making \(a.wish.label). Its chat opens when it is ready.")
        return .yes
    }
    /// The page it was said on has closed: where they are now is where they wait for it.
    func awaits(_ a: SiliconAsk) { said[a.id] = nav.place; reading.say() }

    /// The form people make silicons with, filled in with it.
    func change(_ a: SiliconAsk, _ whole: SiliconAskWhole? = nil) async {
        do {
            let w: SiliconAskWhole
            if let whole { w = whole } else { w = try await self.whole(a.id) }
            guard let form = w.form else { reading.say(); return }
            var photo: Data?
            if let p = form.so("pfp") { photo = try await api.data(p).0 }
            CreateModel.fill(form, photo: photo, request: a.id, by: a.by.label)
            filled += 1
            nav.go(.newSilicon(resume: nil))
        } catch { Toast.show(error.saying) }
    }

    /// An empty form instead (or the one they were at before).
    func startEmpty() { CreateModel.forget(); filled += 1 }

    func decline(_ a: SiliconAsk, _ reason: String, block: Bool) async -> Bool {
        do { took(try await api.post("/api/silicon-requests/\(a.id.enc)/decline", .of(["reason": reason.trimmingCharacters(in: .whitespacesAndNewlines), "block": block]))); return true }
        catch { Toast.show(error.saying); return false }
    }

    func allow(_ who: Who) {
        Task {
            do { took(try await api.delete("/api/silicon-requests/blocked/\(who.id.enc)")); Toast.show("\(who.label) can ask you for silicons again.") } catch { Toast.show(error.saying) }
        }
    }

    /// The card of one that is answered is put away.
    func close(_ a: SiliconAsk) {
        Task { do { try await api.post("/api/silicon-requests/\(a.id.enc)/close", .object([:])); reading.say() } catch { Toast.show(error.saying) } }
    }
}

// ---------- in the list ----------

struct SiliconAskRow: View {
    var ask: SiliconAsk

    var body: some View {
        Button { Beetle.nav.look(at: ask.id) } label: {
            HStack(spacing: Fit.pointer ? 10 : 12) {
                Avatar(ask.by, size: Fit.pointer ? 34 : 48)
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 8) {
                        Text(verbatim: ask.by.label).type(Txt.label).lineLimit(1)
                        Spacer(minLength: 0)
                        Text(When.short(ask.at)).type(Txt.tiny).fixedSize()
                    }
                    Text(verbatim: "Asks to make \(ask.wish.label)").type(Txt.small).lineLimit(1)
                }
            }
            .padding(.horizontal, Fit.pointer ? 10 : 14).padding(.vertical, Fit.pointer ? 7 : 9)
        }
        .buttonStyle(RowPress(radius: Fit.pointer ? 11 : 0))
        .accessibilityElement(children: .combine)
    }
}

/// Silicons that can't ask any more, each with the way back.
struct SiliconAskBlocked: View {
    var body: some View {
        ForEach(SiliconAsks.shared.blocked) { who in
            VStack(spacing: 2) {
                Text(verbatim: "\(who.label) can’t ask you for silicons.").type(Txt.small).multilineTextAlignment(.center)
                Btn("Allow again", look: .ghost) { SiliconAsks.shared.allow(who) }
            }
            .frame(maxWidth: .infinity).padding(.horizontal, 14).padding(.vertical, 8)
        }
    }
}

// ---------- on top of the chat ----------

/// The cards of the chat with `who`, when it is a silicon that asked for something.
struct SiliconAskCards: View {
    var who: String?

    var body: some View {
        let mine = SiliconAsks.shared.cards(with: who)
        if !mine.isEmpty {
            VStack(spacing: 0) {
                ForEach(mine) { a in
                    SiliconAskCard(ask: a)
                    Ui.border.frame(height: 1)
                }
            }
            .background(Ui.background)
            .transition(.move(edge: .top).combined(with: .opacity))
        }
    }
}

private struct SiliconAskCard: View {
    var ask: SiliconAsk
    @State private var busy = false
    @State private var declining: SiliconAsk?
    @State private var maker: CreateModel?

    var body: some View {
        ViewThatFits(in: .horizontal) {
            if Fit.pointer { HStack(spacing: 12) { words; Spacer(minLength: 8); buttons(stretch: false) }.frame(minWidth: 560) }
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 12) { words; Spacer(minLength: 0); if !ask.waits { buttons(stretch: false) } }
                if ask.waits { buttons(stretch: true) }
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain).accessibilityLabel(ask.title)
        .beetleSheet(item: $declining) { a in SiliconAskDecline(ask: a) { declining = nil } }
        .modifier(SiliconAskApproval(m: maker))
    }

    private var words: some View {
        let face = HStack(spacing: 12) {
            Avatar(ask.made ?? ask.wish, size: 38)
            VStack(alignment: .leading, spacing: 1) {
                Text(verbatim: ask.title).type(Txt.label).lineLimit(2)
                Text(verbatim: ask.says).type(Txt.small).lineLimit(2)
            }
            .multilineTextAlignment(.leading)
        }
        return Group {
            if ask.waits { Button { Beetle.nav.look(at: ask.id) } label: { face }.buttonStyle(.plain).accessibilityHint("Shows everything it would be") } else { face }
        }
    }

    @ViewBuilder private func buttons(stretch: Bool) -> some View {
        HStack(spacing: 8) {
            if ask.waits {
                if Fit.pointer { Btn("See all", look: .ghost) { Beetle.nav.look(at: ask.id) } }
                Btn("Decline", look: .secondary, stretch: stretch && !Fit.pointer) { declining = ask }
                Btn("Change first", look: .secondary, stretch: stretch && !Fit.pointer) { run { await SiliconAsks.shared.change(ask) } }
                Btn("Create", look: .primary, stretch: stretch && !Fit.pointer) {
                    let m = maker ?? CreateModel(resume: nil)
                    maker = m
                    run {
                        switch await SiliconAsks.shared.create(ask, with: m) {
                        case .yes: SiliconAsks.shared.awaits(ask)
                        case .changed: Beetle.nav.look(at: ask.id)
                        case .no: break
                        }
                    }
                }
            } else if ask.making { Dots() } else {
                if let h = ask.handle { Btn("Open", look: ask.state == "made" ? .primary : .secondary) { Beetle.nav.openSilicon("s:\(h)", unfinished: ask.state != "made") } }
                if ask.blocked { Btn("Allow again", look: .secondary) { SiliconAsks.shared.allow(ask.by) } }
                if ask.state != "making" { IconBtn(Ph.x, "Close", tint: Ui.textMuted) { SiliconAsks.shared.close(ask) } }
            }
        }
        .disabled(busy).opacity(busy ? 0.6 : 1)
    }

    private func run(_ what: @escaping () async -> Void) { busy = true; Task { await what(); busy = false } }
}

/// Silicon Accounts may want the carbon's approval, once, before a silicon is made.
private struct SiliconAskApproval: ViewModifier {
    var m: CreateModel?
    func body(content: Content) -> some View {
        content.beetleSheet(item: Binding(get: { m?.approval }, set: { if $0 == nil { m?.closeApproval() } })) { a in if let m { CreateApprovalSheet(m: m, a: a) } }
    }
}

// ---------- everything it would be ----------

/// All of one request and its answers. How it stands on the screen is each app's (`SiliconAskPage`).
@MainActor
@Observable
final class SiliconAskReading {
    let id: String
    private(set) var whole: SiliconAskWhole?
    private(set) var problem: String?
    var busy = false
    var declining: SiliconAsk?
    var maker: CreateModel?
    init(_ id: String) { self.id = id }

    /// Read, or `false`: it was answered meanwhile and there is nothing left to answer.
    func load() async -> Bool {
        problem = nil
        do {
            let w = try await SiliconAsks.shared.whole(id)
            if w.ask.waits { whole = w; return true }
            if let h = w.ask.handle { Beetle.nav.openSilicon("s:\(h)", unfinished: w.ask.state != "made") } else { Toast.show("\(w.ask.title). \(w.ask.says)") }
            return false
        } catch { problem = error.saying; return true }
    }
}

struct SiliconAskBody: View {
    var r: SiliconAskReading
    var again: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            if let w = r.whole { all(w) } else if let p = r.problem {
                Empty(Ph.warningCircle, "It can’t be read right now", p) { Btn("Try again", look: .secondary, action: again) }
            } else { Dots().frame(maxWidth: .infinity).padding(60) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private func all(_ w: SiliconAskWhole) -> some View {
        let a = w.ask
        HStack(spacing: 12) {
            Avatar(a.by, size: 44)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: a.why.nilIfBlank ?? "\(a.by.label) would like to make this silicon for you.").type(Txt.body).fixedSize(horizontal: false, vertical: true)
                Text(verbatim: a.by.id).type(Txt.mono.color(Ui.textMuted))
            }
        }
        HStack(spacing: 14) {
            Avatar(a.wish, size: 76)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: a.wish.label).type(Txt.heading)
                Text(verbatim: a.wish.id).type(Txt.mono.color(Ui.textMuted))
                if !a.about.isBlank { Text(verbatim: a.about).type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true).padding(.top, 2) }
            }
            Spacer(minLength: 0)
        }
        .padding(14).overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
        ForEach(w.parts) { p in
            VStack(alignment: .leading, spacing: 6) {
                Text(verbatim: p.title).type(Txt.title).accessibilityAddTraits(.isHeader)
                if !p.note.isBlank { Text(verbatim: p.note).type(Txt.small).fixedSize(horizontal: false, vertical: true) }
                ForEach(Array(p.items.enumerated()), id: \.offset) { _, i in
                    if i.text.isEmpty {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(verbatim: i.title).type(Txt.body)
                            if !i.note.isBlank { Text(verbatim: i.note).type(Txt.small) }
                        }
                        .fixedSize(horizontal: false, vertical: true)
                    } else { SiliconAskText(item: i, open: p.id == "instructions") }
                }
            }
        }
        if !w.note.isBlank {
            Text(verbatim: w.note).type(Txt.small.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading).padding(12).background(Ui.muted, in: Shapes.container)
        }
    }
}

/// A text it would be given, as it is: nothing in it is drawn or opened.
private struct SiliconAskText: View {
    var item: SiliconAskWhole.Item
    @State var open: Bool

    var body: some View {
        VStack(spacing: 0) {
            Button { withAnimation(.snappy(duration: 0.2)) { open.toggle() } } label: {
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(verbatim: item.title).type(Txt.label)
                        if !item.note.isBlank { Text(verbatim: item.note).type(Txt.small) }
                    }
                    .multilineTextAlignment(.leading)
                    Spacer(minLength: 0)
                    PhIcon(open ? Ph.caretUp : Ph.caretDown, size: 14, tint: Ui.textMuted)
                }
                .padding(.horizontal, 14).padding(.vertical, 10)
            }
            .buttonStyle(RowPress())
            .accessibilityValue(open ? "Open" : "Closed")
            if open {
                Ui.borderSubtle.frame(height: 1)
                ScrollView {
                    Text(verbatim: item.text).type(Txt.mono.color(Ui.ink)).textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading).padding(14)
                }
                .frame(maxHeight: 320).fixedSize(horizontal: false, vertical: true)
            }
        }
        .clipShape(Shapes.container)
        .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
    }
}

/// Decline, Change first, Create. `leave` closes the page they are on.
struct SiliconAskAnswers: View {
    @Bindable var r: SiliconAskReading
    var leave: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Btn("Decline", look: .ghost, big: !Fit.pointer) { r.declining = r.whole?.ask }
            Spacer(minLength: 0)
            Btn("Change first", look: .secondary, big: !Fit.pointer) {
                guard let w = r.whole else { return }
                run { leave(); await SiliconAsks.shared.change(w.ask, w) }
            }
            Btn("Create", look: .primary, busy: r.busy, big: !Fit.pointer) {
                guard let a = r.whole?.ask else { return }
                let m = r.maker ?? CreateModel(resume: nil)
                r.maker = m
                run {
                    switch await SiliconAsks.shared.create(a, with: m) {
                    case .yes: leave(); SiliconAsks.shared.awaits(a)
                    case .changed: if !(await r.load()) { leave() }
                    case .no: break
                    }
                }
            }
        }
        .disabled(r.whole == nil || r.busy)
        .beetleSheet(item: $r.declining) { a in SiliconAskDecline(ask: a) { done in r.declining = nil; if done { leave() } } }
        .modifier(SiliconAskApproval(m: r.maker))
    }

    private func run(_ what: @escaping () async -> Void) { r.busy = true; Task { await what(); r.busy = false } }
}

/// No, with a reason if they like, and a way not to be asked by it again.
struct SiliconAskDecline: View {
    var ask: SiliconAsk
    var done: (Bool) -> Void
    @State private var reason = ""
    @State private var never = false
    @State private var busy = false

    init(ask: SiliconAsk, done: @escaping (Bool) -> Void) { self.ask = ask; self.done = done }
    init(ask: SiliconAsk, done: @escaping () -> Void) { self.init(ask: ask) { (_: Bool) in done() } }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(verbatim: "Decline \(ask.wish.label)?").type(Txt.title).accessibilityAddTraits(.isHeader)
            VStack(alignment: .leading, spacing: 6) {
                Text(verbatim: "Tell \(ask.by.label) why, if you like").type(Txt.small.color(Ui.secondary))
                WritingBox(Binding(get: { reason }, set: { reason = String($0.prefix(500)) }), "I have one for that already.", least: 78)
            }
            Toggle(isOn: $never) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(verbatim: "Don’t let \(ask.by.label) ask again").type(Txt.body)
                    Text("Everything it asked you for is declined, and it can’t ask for more silicons.").type(Txt.small).fixedSize(horizontal: false, vertical: true)
                }
            }
            .tint(Ui.accentFill)
            HStack(spacing: 10) {
                if Fit.pointer { Spacer() }
                Btn("Cancel", look: .secondary, big: !Fit.pointer, stretch: !Fit.pointer) { done(false) }
                Btn("Decline", look: .primary, busy: busy, big: !Fit.pointer, stretch: !Fit.pointer) {
                    busy = true
                    Task { let ok = await SiliconAsks.shared.decline(ask, reason, block: never); busy = false; if ok { done(true) } }
                }
            }
            .padding(.top, 4)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 20)
    }
}
