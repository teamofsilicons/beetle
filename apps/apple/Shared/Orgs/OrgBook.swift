import SwiftUI

// What the pages about an organization are drawn from. What its addresses answered is kept while the account is signed in here, so a
// page that was seen before is there at once; then it is read again, and again whenever the feed says that something changed (`org`
// and `me`). `OrgLive` does all of that for a page, and has what every one of them shows: grey lines while nothing is known, a line
// on top when it couldn't be read, and no buttons that change something while Silicon Organizations isn't answering.

@MainActor
@Observable
final class OrgBook {
    private static let each = Each { OrgBook() }
    static var now: OrgBook { each.now }
    static func of(_ who: Owner?) -> OrgBook { each.of(who) }

    private(set) var pages: [String: JSON] = [:]
    /// Counted up when the feed says that something changed: whoever shows a page reads it again.
    private(set) var news = 0
    @ObservationIgnored let api = Beetle.api
    @ObservationIgnored private var reading: [String: Task<JSON, Error>] = [:]
    @ObservationIgnored private var soon: Task<Void, Never>?

    func known(_ path: String) -> JSON? { pages[path] }
    func keep(_ path: String, _ j: JSON) { if pages[path] != j { pages[path] = j } }

    /// Reads it. Two who ask at the same time get one answer.
    @discardableResult func read(_ path: String) async throws -> JSON {
        if let t = reading[path] { return try await t.value }
        let api = api, t = Task { try await api.get(path) }
        reading[path] = t
        defer { reading[path] = nil }
        let j = try await t.value
        keep(path, j)
        return j
    }

    /// Several changes at once are read once.
    func heard() {
        soon?.cancel()
        soon = Task { try? await Task.sleep(for: .milliseconds(150)); if !Task.isCancelled { news += 1 } }
    }

    // ---------- what several pages need ----------

    var teams: [OrgTeam] { pages[OrgPath.teams]?.list("teams", OrgTeam.init) ?? [] }
    var members: [OrgMember] { pages[OrgPath.members]?.list("members", OrgMember.init) ?? [] }
    /// The silicons as `/api/org/silicons` has them: also those that run somewhere else.
    var silicons: [OrgSilicon] { pages[OrgPath.silicons]?.list("silicons", OrgSilicon.init) ?? [] }
    /// What the organization decides for its new silicons.
    var use: OrgUse.Who { pages[OrgPath.org]?["settings"]["use"].string == "chosen" ? .chosen : .everyone }
    var away: Bool { Beetle.repo.me?.org?.state == .old || pages[OrgPath.org]?.s("state") == "old" }
}

enum OrgPath {
    static let org = "/api/org", members = "/api/org/members", teams = "/api/org/teams", silicons = "/api/org/silicons", invites = "/api/org/invites"
    static let guests = "/api/org/guests", activity = "/api/org/activity", owners = "/api/org/owners", signIns = "/api/org/sign-ins", settings = "/api/org/settings", links = "/api/org/links"
    static func member(_ uuid: String) -> String { "\(members)/\(uuid.enc)" }
    static func team(_ id: String) -> String { "\(teams)/\(id.enc)" }
    static func who(_ handle: String) -> String { "/api/silicons/\(handle.enc)/who" }
    static func share(_ handle: String) -> String { "/api/silicons/\(handle.enc)/share" }
}

/// A silicon as its organization lists it, with who it is for.
struct OrgSilicon: Identifiable, Hashable, Sendable {
    var spec: SiliconSpec
    var use: OrgUse
    /// "Design, Mila": who it is for, in words.
    var words: String?
    var guests: Int
    var id: String { spec.handle }
    init(_ j: JSON) { spec = SiliconSpec(j); use = OrgUse(j["use"]); words = j.so("for")?.nilIfBlank; guests = j.i("guests_count") }
    /// Everybody in the organization can use it.
    func forAll(_ standard: OrgUse.Who) -> Bool { use.who == .everyone || use.who == .like && standard == .everyone }
}

/// An address a page is made of; `or`: what it is for who may not read it.
struct OrgNeed: Hashable {
    var path: String
    var or: JSON?
    init(_ path: String, or: JSON? = nil) { self.path = path; self.or = or }
}

/// What a page that is alive can do.
@MainActor
struct OrgPage {
    let book: OrgBook
    let again: () async -> Void
    func callAsFunction(_ path: String) -> JSON { book.known(path) ?? .null }
    /// What a change answered, shown at once.
    func set(_ path: String, _ j: JSON) { book.keep(path, j) }
    /// Shows a change before it is made, and puts it back when it can't be: with what was wrong.
    @discardableResult func trying(_ path: String, _ shown: JSON, said: String? = "Saved.", undo: (() -> Void)? = nil, _ run: () async throws -> JSON) async -> Bool {
        let was = book.known(path)
        book.keep(path, shown)
        do {
            book.keep(path, try await run())
            if let said { if let undo { Toast.show(said, label: "Undo", again: undo) } else { Toast.show(said) } }
            return true
        } catch { if let was { book.keep(path, was) }; Toast.show(error.saying); return false }
    }
    /// Does something, and says what went wrong.
    @discardableResult func run(_ said: String? = nil, _ run: () async throws -> Void) async -> Bool {
        do { try await run(); if let said { Toast.show(said) }; return true } catch { Toast.show(error.saying); return false }
    }
}

/// A page of an organization, kept up to date while it shows.
struct OrgLive<Content: View>: View {
    var needs: [OrgNeed]
    /// What is said in place of it once it isn't there any more.
    var gone: String?
    @ViewBuilder var content: (OrgPage) -> Content
    @State private var book = OrgBook.now
    @State private var problem: Failure?
    @State private var missing = false
    @Environment(\.scenePhase) private var phase

    init(_ paths: [String], gone: String? = nil, @ViewBuilder content: @escaping (OrgPage) -> Content) { self.init(needs: paths.map { OrgNeed($0) }, gone: gone, content: content) }
    init(needs: [OrgNeed], gone: String? = nil, @ViewBuilder content: @escaping (OrgPage) -> Content) { self.needs = needs; self.gone = gone; self.content = content }

    private var org: String { Beetle.repo.me?.org?.name ?? "the organization" }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let p = problem, p.code == "no_right" || p.code == "organization_only" { Empty(Ph.lockSimple, p.text.nilIfBlank ?? "Only owners and admins can see this.").padding(.top, 40) }
            else if missing, let gone { Empty(Ph.userCircle, gone).padding(.top, 40) }
            else if needs.allSatisfy({ book.known($0.path) != nil }) {
                if let p = problem { NoteBox("This is from before. \(p.text)") { Btn("Try again", look: .secondary) { Task { await read() } } }.padding(.bottom, 14) }
                if book.away { NoteBox("You can chat as always. Changes to \(org) have to wait: Silicon Organizations isn’t answering right now.").padding(.bottom, 14) }
                content(OrgPage(book: book, again: read)).environment(\.orgAway, book.away)
            }
            else if let p = problem { FailedBox(p) { Task { await read() } } }
            else { GreyLines() }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .task(id: needs) { await read() }
        .onChange(of: book.news) { Task { await read() } }
        .onChange(of: phase) { _, now in if now == .active { Task { await read() } } }
    }

    private func read() async {
        let all = needs
        var no: Error?
        await withTaskGroup(of: Error?.self) { g in
            for n in all { g.addTask { @MainActor in
                do { try await book.read(n.path); return nil } catch {
                    if let or = n.or, (error as? ApiError)?.status == 403 { book.keep(n.path, or); return nil }
                    return error
                }
            } }
            for await e in g { if let e, !(e is CancellationError) { no = e } }
        }
        guard !Task.isCancelled, all == needs else { return }
        missing = gone != nil && (no as? ApiError)?.status == 404
        problem = no.map { Failure($0) }
    }
}

extension EnvironmentValues {
    /// Silicon Organizations isn't answering: what changes something there waits.
    @Entry var orgAway = false
}

extension View {
    /// It changes something in the organization: off while that has to wait.
    func changes() -> some View { modifier(Changes()) }
}
private struct Changes: ViewModifier {
    @Environment(\.orgAway) private var away
    func body(content: Content) -> some View { content.disabled(away) }
}

/// Where the rows come.
struct GreyLines: View {
    var n = 4
    @State private var dim = false
    @Environment(\.accessibilityReduceMotion) private var still
    var body: some View {
        Card {
            ForEach(0..<n, id: \.self) { i in
                HStack(spacing: 12) {
                    Circle().fill(Ui.muted).frame(width: Fit.face, height: Fit.face)
                    Capsule().fill(Ui.muted).frame(width: [150, 110, 180, 130][i % 4], height: 10)
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 14).frame(height: Fit.pointer ? 48 : 56)
            }
        }
        .opacity(dim ? 0.55 : 1)
        .onAppear { if !still { withAnimation(.easeInOut(duration: 0.8).repeatForever()) { dim = true } } }
        .accessibilityElement(children: .ignore).accessibilityLabel("Loading")
    }
}

/// A button that changes something: it waits for its own end.
struct ActBtn: View {
    var text: String
    var look: Look = .secondary
    var icon: String?
    var big = false
    var name: String?
    var run: () async -> Void
    @State private var busy = false
    init(_ text: String, look: Look = .secondary, icon: String? = nil, big: Bool = false, name: String? = nil, run: @escaping () async -> Void) { self.text = text; self.look = look; self.icon = icon; self.big = big; self.name = name; self.run = run }
    var body: some View { Btn(text, look: look, icon: icon, busy: busy, big: big) { busy = true; Task { await run(); busy = false } }.changes().accessibilityLabel(name ?? text) }
}

/// A label with what can be done beside it.
struct HeadLine<End: View>: View {
    var text: String
    @ViewBuilder var end: () -> End
    init(_ text: String, @ViewBuilder end: @escaping () -> End = { EmptyView() }) { self.text = text; self.end = end }
    var body: some View {
        HStack(spacing: 8) {
            Text(verbatim: text).type(Txt.small).accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
            end()
        }
        .frame(minHeight: End.self == EmptyView.self ? 0 : Fit.press).padding(.leading, 4).padding(.top, End.self == EmptyView.self ? 24 : 16).padding(.bottom, End.self == EmptyView.self ? 8 : 4)
    }
}

/// A word under a card.
struct Under: View {
    var text: String
    init(_ text: String) { self.text = text }
    var body: some View { Text(verbatim: text).type(Txt.small).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4).padding(.top, 8) }
}
