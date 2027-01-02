import SwiftUI

// The pages that are over everything for a moment, because something is decided on them that the rest follows from: how Beetle is
// used, another account, an organization to make, to choose or to join. What they were opened over stays under them. On a Mac they
// fill the window; on an iPhone and an iPad they are a sheet; and for somebody who hasn't chosen yet they are all there is.

enum BeginPage: Hashable {
    /// "Individual or Organization", the first time.
    case choose
    /// One's organizations, to open one.
    case orgs
    /// Another account on this device.
    case add
    /// Making an organization; who else is in it, right after.
    case make, welcome
    /// An invitation by email, and a link somebody sent.
    case invited(String), join(String)
}

@MainActor
@Observable
final class Begin {
    static let shared = Begin()
    /// Where one went from one to the next; the last shows.
    private(set) var path: [BeginPage] = []
    /// Somebody new hasn't said yet how they use Beetle: these pages are in place of the chats.
    var first: Bool { Beetle.repo.me?.start == .choose }

    func open(_ p: BeginPage) { path = [p] }
    func go(_ p: BeginPage) { path.append(p) }
    /// In place of the one that shows: there is no way back to that.
    func turn(_ p: BeginPage) { if path.isEmpty { path = [p] } else { path[path.count - 1] = p } }
    func back() { if !path.isEmpty { path.removeLast() } }
    func close() { if !path.isEmpty { path = [] } }
    /// They said how they use Beetle; what they came for (making a silicon, Home) goes on.
    func chose() { close(); let t = then; then = nil; t?() }
    @ObservationIgnored private var then: (@MainActor () -> Void)?
    /// Does something that needs a Beetle of their own. Who came by a link to one silicon hasn't said yet that they want one.
    func asked(_ run: @escaping @MainActor () -> Void) { if Beetle.repo.me?.start == .later { then = run; open(.choose) } else { run() } }

    /// What an address somebody was sent opens, whoever's Beetle it was copied from; nil when it is none of Beetle's.
    static func page(in link: String) -> BeginPage? {
        let text = link.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let m = text.firstMatch(of: #/(?:\#\/|beetle:\/\/)org\/(join|invite)\/([\w.~%\-]{6,200})/#) else { return nil }
        return m.1 == "join" ? .join(String(m.2)) : .invited(String(m.2))
    }
}

/// The page that shows. `root`: the one there is when nobody went anywhere, for somebody who has nothing under it yet.
struct BeginView: View {
    var root: BeginPage?
    private var begin = Begin.shared

    init(root: BeginPage? = nil) { self.root = root }

    var body: some View {
        let page = begin.path.last ?? root ?? .add
        VStack(spacing: 0) {
            Group {
                switch page {
                case .add: AddAccountPage()
                case .choose: ChoosePage()
                case .orgs: OrgsPage()
                case .make: MakePage()
                case .welcome: WelcomePage()
                case .invited(let id): InvitedPage(id: id)
                case .join(let token): JoinPage(token: token)
                }
            }
            .id(page)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Ui.background).modifier(BeginSheet())
            BeginYou()
        }
        .background(Fit.pointer ? Ui.canvas : Ui.background)
        .environment(\.beginRoot, root != nil)
    }
}

/// On a Mac each of them lies on the base as a sheet, as every page there does. (On an iPhone they come up as one.)
private struct BeginSheet: ViewModifier {
    func body(content: Content) -> some View {
        if Fit.pointer { content.overlay { PaperEdge() }.padding(Paper.gap) } else { content }
    }
}

extension EnvironmentValues {
    /// There is nothing under these pages to go back to.
    @Entry var beginRoot = false
}

/// How each of them looks: a way back and one out at the top, then what it is called, what is on it, and the one way on.
struct BeginFrame<Content: View, Foot: View>: View {
    var title: String
    var lead: Text?
    var wide = false
    var middle = false
    /// Where "Back" goes, when it isn't to the page before.
    var back: (() -> Void)?
    /// Nothing can be left now.
    var held = false
    @ViewBuilder var content: () -> Content
    @ViewBuilder var foot: () -> Foot
    private var begin = Begin.shared
    @Environment(\.beginRoot) private var root
    @AccessibilityFocusState private var heading: Bool
    @State private var room: CGFloat = 0

    init(_ title: String, lead: Text? = nil, wide: Bool = false, middle: Bool = false, back: (() -> Void)? = nil, held: Bool = false, @ViewBuilder content: @escaping () -> Content, @ViewBuilder foot: @escaping () -> Foot = { EmptyView() }) {
        self.title = title; self.lead = lead; self.wide = wide; self.middle = middle; self.back = back; self.held = held; self.content = content; self.foot = foot
    }

    private var goesBack: Bool { !held && (back != nil || begin.path.count > (root ? 0 : 1)) }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                if goesBack {
                    Button { if let back { back() } else { begin.back() } } label: {
                        HStack(spacing: 4) { PhIcon(Ph.caretLeft, size: Fit.glyph, tint: Ui.ink); Text("Back").type(Txt.label) }
                            .padding(.horizontal, 10).frame(height: Fit.control).contentShape(Rectangle())
                    }
                    .buttonStyle(RowPress()).clipShape(Shapes.control)
                    .keyboardShortcut("[", modifiers: .command)
                }
                Spacer(minLength: 0)
                if !root, !held {
                    IconBtn(Ph.x, "Close", tint: Ui.textMuted) { begin.close() }.keyboardShortcut(.cancelAction)
                }
            }
            .padding(.horizontal, 10).frame(height: BeginRoom.top).padding(.leading, max(0, BeginRoom.left - (Fit.pointer ? Paper.gap : 0)))
            .background { BeginRoom.handle }
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Text(verbatim: title).type(Fit.pointer ? Txt.display : Txt.display.size(27)).fixedSize(horizontal: false, vertical: true)
                        .multilineTextAlignment(middle ? .center : .leading).frame(maxWidth: .infinity, alignment: middle ? .center : .leading)
                        .accessibilityAddTraits(.isHeader).accessibilityFocused($heading)
                    if let lead { lead.type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true).padding(.top, 8) }
                    VStack(alignment: .leading, spacing: 0) { content() }.frame(maxWidth: .infinity, alignment: .leading).padding(.top, 22)
                    if Foot.self != EmptyView.self { HStack(spacing: 10) { foot() }.padding(.top, 26) }
                }
                .frame(maxWidth: wide ? 720 : 540)
                .padding(.horizontal, Fit.pointer ? 24 : 16).padding(.top, 8).padding(.bottom, 40)
                .frame(maxWidth: .infinity)
                // In the middle while it fits (a little over it, where the eye looks), from the top on once it doesn't.
                .padding(.bottom, Fit.pointer ? 40 : 0)
                .frame(minHeight: room, alignment: Fit.pointer ? .center : .top)
            }
            .scrollBounceBehavior(.basedOnSize)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { room = $0 }
        }
        .onAppear { heading = true }
    }
}

/// Whose page this is, and the way to another: the one thing there is beside it.
private struct BeginYou: View {
    private var repo = Beetle.repo
    private var accounts = Accounts.shared
    @Environment(\.beginRoot) private var root

    var body: some View {
        if let a = repo.me?.account, let me = repo.me {
            HStack(spacing: 12) {
                AccountFace(a.who, me.space, size: Fit.face, ground: Ui.canvas)
                VStack(alignment: .leading, spacing: 0) {
                    Text(verbatim: a.name).type(Txt.label).lineLimit(1)
                    Text(verbatim: AccountWords.bare(a.id)).type(Txt.small).lineLimit(1).truncationMode(.middle)
                }
                .accessibilityElement(children: .combine)
                Spacer(minLength: 8)
                ChoiceMenu("Use another account", up: true) { lines } label: {
                    Text("Use another account").type(Txt.label).padding(.horizontal, 10).frame(height: Fit.control).contentShape(Rectangle())
                }
                .fixedSize()
            }
            .padding(.horizontal, 16).padding(.top, Fit.pointer ? 1 : 9).padding(.bottom, 9)
            .background(Ui.canvas.ignoresSafeArea(edges: .bottom))
        }
    }

    private var lines: [[MenuLine]] {
        let others = accounts.rows.filter { $0.owner != accounts.now && $0.state == .ok }
        return [
            others.map { a in MenuLine(a.place, detail: AccountWords.bare(a.owner.accountId)) { Begin.shared.close(); accounts.use(a.owner) } },
            [MenuLine("Another Silicon Account", icon: Ph.userPlus) { SignInFlow.shared.start(add: true) }],
            root ? [MenuLine(accounts.several ? "Sign out of this account" : "Sign out", icon: Ph.signOut) { SignOut.ask() }] : [],
        ]
    }
}

// ---------- another account (docs/organizations.md, 4.9) ----------

struct AddAccountPage: View {
    private var accounts = Accounts.shared
    private var begin = Begin.shared
    @State private var link = ""
    @State private var wrong = false

    var body: some View {
        BeginFrame("Add an account") {
            if SessionStore.shared.all.count >= (accounts.near?.most ?? 10) {
                NoteBox("Ten accounts fit on one device. Sign out of one first.")
            } else { rows }
        }
        .task { accounts.look() }
    }

    @ViewBuilder private var rows: some View {
        let near = accounts.near, orgs = near?.orgs ?? [], invites = near?.invites ?? []
        let own = accounts.rows.contains { !$0.space.organization && $0.owner.accountId != near?.unchosen }
        if !invites.isEmpty {
            FirstLabel("Invitations")
            Card { ForEach(invites) { i in InviteRow(invite: i, last: i.id == invites.last?.id) { begin.go(.invited(i.id)) } } }
        }
        if !orgs.isEmpty {
            FirstLabel("Your organizations", first: invites.isEmpty)
            Card {
                ForEach(orgs) { o in
                    ListRow(o.name, detail: [o.account.map(AccountWords.bare), o.role?.word].compactMap { $0 }.joined(separator: " · "), chevron: true, divider: o.id != orgs.last?.id, action: {
                        accounts.asking = .signIn(want: o.account ?? "", title: "Open \(o.name)", text: nil)
                    }, leading: { OrgMark(id: o.id, name: o.name, logo: o.logo, size: Fit.face) })
                }
            }
        }
        if near?.away == true {
            Text("Silicon Organizations isn’t answering, so organizations you aren’t signed in to may be missing here.").type(Txt.small).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4).padding(.top, 10)
        }
        if !orgs.isEmpty || !invites.isEmpty { FirstLabel("Or", first: false) }
        Card {
            ListRow("Make a new organization", detail: "One Home and silicons shared with your team.", icon: Ph.buildings, chevron: true, action: { begin.go(.make) })
            joining
            if !own {
                ListRow("Your individual account", detail: near?.unchosen.map { "A Home and silicons of your own, as \(AccountWords.bare($0))." } ?? "A Home and silicons of your own.", icon: Ph.user, chevron: true, action: {
                    if let id = near?.unchosen { accounts.startIndividual(id) } else { accounts.asking = .individual }
                })
            }
            ListRow("Another Silicon Account", detail: "Sign in with one you have, or make a new one.", icon: Ph.userPlus, chevron: true, divider: false, action: { SignInFlow.shared.start(add: true) })
        }
    }

    /// A link somebody sent, pasted here. It opens as if it had been pressed.
    private var joining: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: 12) {
                PhIcon(Ph.linkSimple, size: Fit.pointer ? 18 : 20, tint: Ui.secondary)
                VStack(alignment: .leading, spacing: 8) {
                    Text("Join with a link").type(Txt.body)
                    HStack(spacing: 8) {
                        Field($link, "Paste the link", onSubmit: open).asTyped().accessibilityLabel("The link you were sent")
                        Btn("Open", look: .secondary, action: open)
                    }
                    if wrong { Text("That isn’t an invitation to Beetle.").type(Txt.small.color(Ui.danger)) }
                }
            }
            .padding(.horizontal, 14).padding(.vertical, 12)
            Ui.borderSubtle.frame(height: 1).padding(.leading, 14)
        }
        .onChange(of: link) { was, now in
            wrong = false
            // (Pasted, not typed: it opens by itself.)
            if now.count > was.count + 6, Self.to(now) != nil { open() }
        }
    }

    private enum To { case page(BeginPage), link(URL) }
    /// An invitation to an organization is one of these pages; one to talk to a silicon or to join a group opens as any link does.
    private static func to(_ text: String) -> To? {
        if let p = Begin.page(in: text) { return .page(p) }
        if let m = text.firstMatch(of: #/#\/(invite|join)\/([\w.~%\-]{6,200})/#), let u = URL(string: "\(Beetle.api.base)/#/\(m.1)/\(m.2)") { return .link(u) }
        return nil
    }
    private func open() {
        switch Self.to(link) {
        case .page(let p): begin.go(p)
        case .link(let u): begin.close(); Open.link(u)
        case nil: wrong = !link.isBlank
        }
    }
}

/// An invitation that waits for an answer.
struct InviteRow: View {
    var invite: OrgInvite
    var last = true
    var go: () -> Void

    private var about: String {
        [invite.by.map { "From \($0)" }, invite.teams.isEmpty ? nil : "To \(invite.teams.listed)"].compactMap { $0 }.joined(separator: ". ")
    }
    var body: some View {
        ListRow("\(invite.name) invited you", detail: about.nilIfBlank ?? (invite.handle.contains(".") ? invite.handle : "\(invite.handle).\(invite.orgId)"), divider: !last, action: nil, leading: { OrgMark(id: invite.orgId, name: invite.name, logo: invite.logo, size: Fit.face) }, trailing: {
            Btn("Join", look: .secondary, action: go).accessibilityLabel("Join \(invite.name)")
        })
    }
}

/// The label over a card; the first on a page stands close to what is over it.
struct FirstLabel: View {
    var text: String
    var first = true
    init(_ text: String, first: Bool = true) { self.text = text; self.first = first }
    var body: some View { Text(text).type(Txt.small).accessibilityAddTraits(.isHeader).frame(maxWidth: .infinity, alignment: .leading).padding(.leading, 4).padding(.top, first ? 0 : 22).padding(.bottom, 8) }
}

/// A few words on a ground of their own.
struct NoteBox<Action: View>: View {
    var text: Text
    var tone: Ui.Tone?
    @ViewBuilder var action: () -> Action

    init(_ text: String, tone: Ui.Tone? = nil, @ViewBuilder action: @escaping () -> Action = { EmptyView() }) { self.init(Text(verbatim: text), tone: tone, action: action) }
    init(_ text: Text, tone: Ui.Tone? = nil, @ViewBuilder action: @escaping () -> Action = { EmptyView() }) { self.text = text; self.tone = tone; self.action = action }

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 14) { words; Spacer(minLength: 0); action() }
            VStack(alignment: .leading, spacing: 10) { words; action() }
        }
        .padding(.horizontal, 14).padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(tone?.tint ?? Ui.muted, in: Shapes.container)
    }
    private var words: some View { text.type(Txt.body.color(tone?.ink ?? Ui.secondary)).fixedSize(horizontal: false, vertical: true) }
}
