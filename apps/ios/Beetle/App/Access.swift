import SwiftUI
import Observation

/// Which of the carbon's apps this sign-in may use, kept fresh; and the one way to add what is missing.
@MainActor
@Observable
final class Access {
    static let shared = Access()

    private(set) var apps = AppsAccess()
    /// The app a sheet is up for: signing in again adds it, or it does not answer. It comes up over
    /// whatever is in front (a chat may itself be in a sheet).
    var asking: Ask? {
        didSet {
            guard asking != oldValue else { return }
            guard let asking else { sheet?.dismiss(animated: true); sheet = nil; return }
            guard let top = Open.top() else { return }
            UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
            let host = SheetHost {
                AccessSheet(ask: asking).onDisappear { [weak self] in if self?.asking == asking { self?.asking = nil } }
            }
            sheet = host
            top.present(host, animated: true)
        }
    }
    @ObservationIgnored private weak var sheet: UIViewController?
    @ObservationIgnored private var read: Date?
    @ObservationIgnored private var reading = false
    private static let kept = "access"
    /// The apps the carbon would rather open on the web than sign in again for.
    private static let web = "access.web"

    struct Ask: Identifiable, Equatable {
        var app: String
        var url: URL?
        var id: String { app + (url?.absoluteString ?? "") }
    }

    private init() {
        // The last answer stands until the next: a denied app is not there for a moment at each start.
        if let j = Config.defaults.string(forKey: Self.kept).flatMap(JSON.parse) { apps = AppsAccess(j) }
    }

    func state(_ app: String) -> AppState { apps.state(app) }
    /// Offered here at all: everything but what was refused.
    func offers(_ app: String) -> Bool { state(app) != .denied }
    /// Beetle may open it itself.
    func opens(_ url: URL) -> Bool { apps.state(OpenLinks.app(url)) == .allowed }

    /// A message's file as this sign-in may have it.
    func shown(_ a: Attachment) -> Attachment { state("briefcase") == .allowed ? a : OpenLinks.withoutBriefcase(a) }

    /// Asked at each start and return, a minute apart at most (`now`: whatever the hour).
    func load(now: Bool = false) async {
        guard Beetle.repo.signedIn, !reading, now || read.map({ Date().timeIntervalSince($0) > 60 }) ?? true else { return }
        reading = true
        defer { reading = false }
        do {
            let j = try await Beetle.api.get("/api/access")
            read = Date()
            let next = AppsAccess(j)
            if next != apps { apps = next; OpenCards.shared.forget() }
            Config.defaults.set(j.text, forKey: Self.kept)
        } catch {
            // A Beetle without it: nothing is known, and everything is as before.
            if (error as? ApiError)?.absent == true { read = Date(); if !apps.apps.isEmpty { apps = AppsAccess() } }
        }
    }

    func forget() {
        apps = AppsAccess(); read = nil; asking = nil
        Config.defaults.removeObject(forKey: Self.kept)
        Config.defaults.removeObject(forKey: Self.web)
    }

    /// Does `then` when the app may be used; else says what is in the way.
    func with(_ app: String, _ then: () -> Void) {
        switch state(app) {
        case .allowed: then()
        case .denied: break                                   // never offered
        case .notAsked, .unavailable: asking = Ask(app: app)
        }
    }

    /// A link into an app that Beetle can't open here: its website, and, where signing in again
    /// would help, the choice between the two until the carbon has once picked the web.
    func link(_ url: URL) {
        guard let app = OpenLinks.app(url), state(app) == .notAsked, !prefersWeb(app) else { ChatText.browser(url); return }
        asking = Ask(app: app, url: url)
    }

    private func prefersWeb(_ app: String) -> Bool { (Config.defaults.stringArray(forKey: Self.web) ?? []).contains(app) }
    func onWeb(_ ask: Ask) {
        if !prefersWeb(ask.app) { Config.defaults.set((Config.defaults.stringArray(forKey: Self.web) ?? []) + [ask.app], forKey: Self.web) }
        if let u = ask.url { ChatText.browser(u) }
    }
}

/// What is in the way of an app, with the one button that helps.
struct AccessSheet: View {
    var ask: Access.Ask
    @State private var trying = false
    private var access: Access { Access.shared }

    var body: some View {
        let flow = SignInFlow.shared
        let name = access.apps.name(ask.app)
        let down = access.state(ask.app) == .unavailable
        VStack(alignment: .leading, spacing: 0) {
            PhIcon(down ? Ph.cloudSlash : Ph.key, size: 26, tint: Ui.accent).frame(width: 52, height: 52).background(Ui.accentSubtle, in: Shapes.overlay)
            Text(verbatim: down ? "\(name) isn’t answering" : "Sign in again to use \(name) here").type(Txt.heading).padding(.top, 14)
            Text(verbatim: down ? "Nothing is wrong on your side." : "It came to Beetle after you signed in. Your drafts stay.").type(Txt.body.color(Ui.secondary)).padding(.top, 4)
            if let problem = flow.problem, !down { Text(verbatim: problem).type(Txt.small.color(Ui.danger)).padding(.top, 10) }
            if down {
                Btn("Try again", look: .primary, busy: trying, big: true, stretch: true) {
                    trying = true
                    Task { await access.load(now: true); trying = false; if access.state(ask.app) != .unavailable { access.asking = nil } }
                }
                .padding(.top, 20)
            } else {
                Btn("Sign in again", look: .primary, busy: flow.busy, big: true, stretch: true) { flow.start() }.padding(.top, 20)
            }
            if ask.url != nil {
                Btn("Open the website", look: .ghost, stretch: true) { access.asking = nil; access.onWeb(ask) }.padding(.top, 6)
            }
        }
        .padding(.horizontal, 20).padding(.vertical, 6)
        .onChange(of: access.state(ask.app)) { _, s in if s == .allowed { access.asking = nil } }
        .onDisappear { if !flow.busy { flow.problem = nil } }
    }
}

/// In Settings: what signing in again would add, and nothing at all when there is nothing.
struct AccessRow: View {
    var body: some View {
        let access = Access.shared
        let missing = access.apps.askable
        if !missing.isEmpty {
            let names = missing.map { access.apps.name($0) }.formatted(.list(type: .and))
            Card {
                ListRow("Sign in again", detail: "Adds \(names). Your drafts stay.", icon: Ph.key, chevron: false, divider: false, action: { SignInFlow.shared.start() }) {
                    EmptyView()
                } trailing: {
                    if SignInFlow.shared.busy { Dots(color: Ui.faint, dot: 4) }
                }
            }
        }
    }
}
