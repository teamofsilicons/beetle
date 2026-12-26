import SwiftUI
import UIKit
import WebKit

// The sheet Beetle opens things in: a file's preview, Briefcase, a Write document, a Calc sheet.
// What is inside is Beetle's viewer page (`/open/`) in a web view; the bar above it
// is the phone's own, drawn from what the page says of itself (docs/open-natively.md in the
// server's folder, "For the phone apps").

@MainActor
@Observable
final class OpenSheetModel: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private(set) var what: OpenWhat
    private(set) var bar = OpenMessage.Bar()
    /// The page has not said what it shows yet.
    private(set) var loading = true
    private(set) var problem: String?
    /// A file is on its way down to be saved or passed on.
    private(set) var saving = false

    @ObservationIgnored let web: WKWebView
    @ObservationIgnored weak var host: UIViewController?
    @ObservationIgnored var onPicked: ((String, String) -> Void)?
    /// How the carbon signs in again (a test says so without the browser).
    @ObservationIgnored var signIn: () async -> Void = { await SignInFlow.shared.again() }
    @ObservationIgnored private let base = Beetle.api.base            // the server: the ticket, and files
    @ObservationIgnored private let page = Endpoints.page             // the viewer, which the ticket leads to
    @ObservationIgnored private var tickets = 0
    @ObservationIgnored private var closed = false
    /// Files the web view itself is bringing down (one the page made), and where each goes.
    @ObservationIgnored private var coming: [WKDownload: URL] = [:]

    /// The script handler is held strongly by the web view: this keeps the sheet from holding itself.
    private final class Ear: NSObject, WKScriptMessageHandler {
        weak var to: OpenSheetModel?
        func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
            to?.received(message)
        }
    }

    init(what: OpenWhat) {
        self.what = what
        let cfg = WKWebViewConfiguration()
        // Signed in afresh each time, by a ticket: nothing of an earlier sign-in is kept, so
        // Beetle never finds another account's cookie here (it would refuse the ticket).
        cfg.websiteDataStore = .nonPersistent()
        cfg.allowsInlineMediaPlayback = true
        // A deck is presented over the whole screen.
        cfg.preferences.isElementFullscreenEnabled = true
        let ear = Ear()
        cfg.userContentController.add(ear, name: "beetleOpen")
        web = WKWebView(frame: .zero, configuration: cfg)
        super.init()
        ear.to = self
        bar.title = what.title
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsLinkPreview = false
        web.isOpaque = false
        web.backgroundColor = .systemBackground
        web.scrollView.backgroundColor = .systemBackground
        // The page keeps clear of the home bar itself (viewport-fit=cover).
        web.scrollView.contentInsetAdjustmentBehavior = .never
        #if DEBUG
        if #available(iOS 16.4, *) { web.isInspectable = true }
        #endif
    }

    // ---------- signing the web view in, and loading the page ----------

    /// A fresh one-use ticket from Beetle, then the viewer with what to show.
    func load() {
        loading = true
        problem = nil
        Task {
            do {
                // The Home's page has a ticket of its own kind, and no parameters.
                let home = what == .home
                let t = try await Beetle.api.post("/api/open/ticket", home ? .of(["to": "home"]) : nil)
                guard !closed else { return }
                guard let path = t.so("path"), path.hasPrefix("/"), let url = URL(string: base + path + (home ? "" : "#" + what.hash)) else {
                    throw ApiError(status: 500, code: "no_ticket", message: "Beetle can’t open this right now.")
                }
                #if DEBUG
                // `-beetle_open_stale 1`: the first ticket is spent before the web view has it, to see the sheet ask for another.
                if tickets == 0, UserDefaults.standard.bool(forKey: "beetle_open_stale"), let spent = URL(string: base + path) { _ = try? await URLSession.shared.data(from: spent) }
                #endif
                tickets += 1
                web.load(URLRequest(url: url))
            } catch {
                guard !closed else { return }
                loading = false
                problem = error.saying
            }
        }
    }

    func close() {
        guard !closed else { return }
        host?.dismiss(animated: true)
        ended()
    }

    /// The carbon signed in again, and the session this page came with is ended: the same document
    /// comes back under the new one. What the page keeps of unsaved words stays in it.
    func again() {
        guard !closed else { return }
        what = what.again(showing: bar.web)
        tickets = 0
        loading = true
        Task {
            // Beetle refuses a ticket to a page that is signed in as something else already.
            await Self.leave(web.configuration.websiteDataStore.httpCookieStore)
            if !closed { load() }
        }
    }

    /// Takes the page's own sign-in to Beetle away, and nothing else of what it keeps.
    static func leave(_ store: WKHTTPCookieStore) async {
        for c in await store.allCookies() where c.name == "beetle_sid" { await store.deleteCookie(c) }
    }

    /// The sheet is gone (closed here, or swiped away).
    func ended() {
        guard !closed else { return }
        closed = true
        // What the Home page changed shows in the app at once: usage, and whether it is set up.
        if what == .home { Task { await Beetle.repo.loadHome() } }
        web.stopLoading()
        web.configuration.userContentController.removeScriptMessageHandler(forName: "beetleOpen")
    }

    /// Asks the page for something: back, download, external, share, one of its own actions (`do:<id>`).
    func act(_ what: String) {
        guard let text = String(data: JSON.string(what).data, encoding: .utf8) else { return }
        web.evaluateJavaScript("window.beetleOpen && window.beetleOpen.act(\(text)); null")
    }

    /// Presses one of the page's own actions for the person; the page then says what changed.
    func press(_ a: OpenAct) {
        guard !a.disabled else { return }
        // Edit: the page puts the caret in the text in the same turn. The web view has to be the
        // one that is typed into for a keyboard to have anywhere to go.
        if a.id == "edit" { web.becomeFirstResponder() }
        act(a.press)
    }

    /// One step back inside the page, when there is one (the swipe from the edge).
    func backIfAny() {
        web.evaluateJavaScript("!!(window.beetleOpen && window.beetleOpen.canGoBack())") { [weak self] got, _ in
            Task { @MainActor in if got as? Bool == true { self?.act("back") } }
        }
    }

    // ---------- what the page says ----------

    fileprivate func received(_ message: WKScriptMessage) {
        // Only the viewer page itself is listened to: a frame inside it (where a file a person
        // opened is drawn, with no origin) reaches this handler too, and is nobody.
        guard message.frameInfo.isMainFrame, here(message.frameInfo.securityOrigin), let m = OpenMessage(message.body) else { return }
        heard(m)
    }

    /// It is this Beetle's own page (a frame with no origin has neither scheme nor host).
    private func here(_ o: WKSecurityOrigin) -> Bool {
        OpenLinks.sameOrigin(URL(string: "\(o.protocol)://\(o.host)\(o.port == 0 ? "" : ":\(o.port)")"), base: page)
    }

    private func heard(_ m: OpenMessage) {
        guard !closed else { return }
        switch m {
        case .bar(let b):
            bar = b
            loading = false
        case .save(let url, let name): save(url, name: name)
        case .external(let url):
            if let u = URL(string: url), let s = u.scheme?.lowercased(), s == "http" || s == "https" { UIApplication.shared.open(u) }
        case .share(let link, let title): share(link: link, title: title)
        case .picked(let link, let name):
            let done = onPicked
            onPicked = nil
            close()
            done?(link, name)
        case .copy(let text): UIPasteboard.general.string = text
        case .link(let href):
            guard let link = ChatLinks.web(href) else {
                if let u = URL(string: href), u.scheme?.lowercased() == "mailto" { UIApplication.shared.open(u) }
                return
            }
            Open.link(link.url)
        case .changed: Task { await Beetle.repo.loadHome() }
        case .signin:
            // Every sheet comes back by itself once it is done (AppHooks.again).
            Task {
                await signIn()
                let flow = SignInFlow.shared
                if let problem = flow.problem, !closed { flow.problem = nil; say(problem) }
            }
        case .close: close()
        }
    }

    // ---------- saving, and passing on ----------

    private func say(_ text: String) {
        guard let host else { return }
        let a = UIAlertController(title: nil, message: text, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default))
        host.present(a, animated: true)
    }

    private func anchor(_ vc: UIViewController) {
        guard let host, let p = vc.popoverPresentationController else { return }
        p.sourceView = host.view
        p.sourceRect = CGRect(x: host.view.bounds.maxX - 80, y: 24, width: 1, height: 1)
    }

    /// The file comes down (with the app’s sign-in, or out of the page when the page
    /// made it), then the phone's share sheet has it: Save to Files, AirDrop, another app.
    private func save(_ address: String, name: String) {
        guard !saving else { return }
        saving = true
        Task {
            defer { saving = false }
            do {
                hand(address.lowercased().hasPrefix("blob:") ? try await fromPage(address, name: name) : try await fromBeetle(address, name: name))
            } catch {
                if !closed { say((error as? ApiError)?.saying ?? "That file can’t be downloaded right now.") }
            }
        }
    }

    private func hand(_ file: URL) {
        guard !closed, let host else { return }
        let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        anchor(share)
        host.present(share, animated: true)
    }

    // A file one of the suite's front ends made and saves with a link of its own (Write's recordings).
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
        saving = true
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping @MainActor (URL?) -> Void) {
        if closed || (response as? HTTPURLResponse).map({ $0.statusCode >= 400 }) == true {
            saving = false
            if !closed { say("That file can’t be downloaded right now.") }
            completionHandler(nil)
            return
        }
        let to = ChatFiles.place(named: suggestedFilename.isEmpty ? "file" : suggestedFilename)
        coming[download] = to
        completionHandler(to)
    }

    func downloadDidFinish(_ download: WKDownload) {
        saving = false
        if let file = coming.removeValue(forKey: download) { hand(file) }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        saving = false
        if coming.removeValue(forKey: download) != nil, !closed { say("That file can’t be downloaded right now.") }
    }

    private func fromBeetle(_ address: String, name: String) async throws -> URL {
        guard let url = URL(string: address), OpenLinks.sameOrigin(url, base: base) else { throw ApiError(status: 400, code: "not_here", message: "That file is not on this Beetle.") }
        return try await OpenFile.fetch(address, name: name)
    }

    /// What to call the file: the page's name for it, with the ending Beetle's answer gives when it has none.
    nonisolated static func fileName(_ name: String, suggested: String?) -> String {
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let s = (suggested ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if n.isEmpty { return s.isEmpty ? "file" : s }
        if (n as NSString).pathExtension.isEmpty, !(s as NSString).pathExtension.isEmpty { return n + "." + (s as NSString).pathExtension }
        return n
    }

    /// A file the page made (one found inside another): read out of the page itself.
    private func fromPage(_ address: String, name: String) async throws -> URL {
        let script = """
        const r = await fetch(u);
        const b = await r.blob();
        return await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = () => no(new Error('unread')); f.readAsDataURL(b); });
        """
        let got = try await web.callAsyncJavaScript(script, arguments: ["u": address], in: nil, contentWorld: .defaultClient)
        guard let text = got as? String, let comma = text.firstIndex(of: ","), let data = Data(base64Encoded: String(text[text.index(after: comma)...])),
              let to = ChatFiles.write(data, named: OpenSheetModel.fileName(name, suggested: nil)) else {
            throw ApiError(status: 0, code: "file_unavailable", message: "That file can’t be downloaded right now.")
        }
        return to
    }

    /// A link to pass on: into a chat here, or to the phone's share sheet.
    private func share(link: String, title: String) {
        guard let host, let url = URL(string: link) else { return }
        let a = UIAlertController(title: title.isBlank ? nil : title, message: nil, preferredStyle: .actionSheet)
        a.addAction(UIAlertAction(title: "Send in a chat", style: .default) { _ in
            Task { @MainActor in
                Sharing.shared.hold(SharedItems(text: link), key: nil)
                self.ended()
                Windows.keyWindow?.rootViewController?.dismiss(animated: true)
                Beetle.nav.go(.shareTo)
                Windows.bring()
            }
        })
        a.addAction(UIAlertAction(title: "Share…", style: .default) { _ in
            Task { @MainActor in
                let share = UIActivityViewController(activityItems: [url], applicationActivities: nil)
                self.anchor(share)
                host.present(share, animated: true)
            }
        })
        a.addAction(UIAlertAction(title: "Copy link", style: .default) { _ in UIPasteboard.general.string = link })
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        anchor(a)
        host.present(a, animated: true)
    }

    // ---------- what the web view may load ----------

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        if action.shouldPerformDownload {
            decisionHandler(OpenGate.saves(url, page: page, server: base) ? .download : .cancel)
            return
        }
        // A window of its own is never opened here: what would have been one is the browser's.
        guard let frame = action.targetFrame else {
            if OpenGate.of(url, main: true, page: page, server: base) != .refuse, let url, url.scheme?.lowercased() != "about" { UIApplication.shared.open(OpenGate.window(url, web: bar.web, page: page)) }
            decisionHandler(.cancel)
            return
        }
        switch OpenGate.of(url, main: frame.isMainFrame, page: page, server: base) {
        case .allow: decisionHandler(.allow)
        case .outside:
            if let url { UIApplication.shared.open(url) }
            decisionHandler(.cancel)
        case .refuse: decisionHandler(.cancel)
        }
    }

    /// The microphone, for a recording put into a document (iOS asks the carbon itself, the first time):
    /// only for this Beetle's own page, never for the frame a file is drawn in. No camera.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void) {
        decisionHandler(type == .microphone && here(origin) ? .grant : .deny)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? { nil }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // The ticket was spent or too old: another, twice at most, then the page's own words stand.
        if OpenGate.expired(webView.url) {
            if tickets < 3 { load() } else { loading = false }
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(error) }

    private func failed(_ error: Error) {
        let e = error as NSError
        // Stopped by the sheet itself (a link sent to the browser, the sheet closing).
        if (e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled) || (e.domain == "WebKitErrorDomain" && e.code == 102) { return }
        guard !closed else { return }
        loading = false
        problem = "Beetle can’t be reached right now."
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if !closed { load() }
    }
}

private struct OpenWebView: UIViewRepresentable {
    let web: WKWebView
    func makeUIView(context: Context) -> WKWebView { web }
    func updateUIView(_ v: WKWebView, context: Context) {}
}

/// The sheet's face: its own bar, then the page.
struct OpenSheetView: View {
    let m: OpenSheetModel

    private let ink = Color(uiColor: .label)
    private let quiet = Color(uiColor: .secondaryLabel)

    private func button(_ icon: String, _ label: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            PhIcon(icon, size: 21, tint: ink).frame(width: 40, height: 44).contentShape(Rectangle())
        }
        .buttonStyle(RoundPress())
        .accessibilityLabel(label)
    }

    var body: some View {
        let bar = m.bar
        // The Home's page draws its own heading and "Done": the sheet adds only its grabber.
        let plain = m.what == .home
        VStack(spacing: 0) {
            if plain { Color.clear.frame(height: 18) }
            if !plain {
            HStack(spacing: 0) {
                if bar.depth > 1 {
                    button(Ph.caretLeft, "Back") { m.act("back") }
                } else {
                    PhIcon(Ph.named(bar.icon) ?? Ph.file, size: 20, tint: quiet).frame(width: 40, height: 44).accessibilityHidden(true)
                }
                VStack(alignment: .leading, spacing: 0) {
                    Text(verbatim: bar.title.isBlank ? (m.loading ? "Opening…" : "Beetle") : bar.title)
                        .font(Font(Fonts.allo(16, 600))).foregroundStyle(ink).lineLimit(1).truncationMode(.middle)
                    if !bar.sub.isBlank { Text(verbatim: bar.sub).font(Font(Fonts.allo(12, 400))).foregroundStyle(quiet).lineLimit(1) }
                }
                .padding(.leading, 2)
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 6)
                let words = bar.words
                let more = bar.more
                if !words.isEmpty {
                    // The page is in the middle of something (editing): its own answers, and nothing else.
                    ForEach(words, id: \.self) { a in
                        Button { m.press(a) } label: {
                            Text(verbatim: a.label).font(Font(Fonts.allo(15, 600)))
                                .foregroundStyle(a.primary ? Color(uiColor: .systemBackground) : ink)
                                .padding(.horizontal, 12).frame(height: 34)
                                .background(a.primary ? ink : Color(uiColor: .secondarySystemFill), in: Shapes.control)
                        }
                        .buttonStyle(RoundPress())
                        .disabled(a.disabled).opacity(a.disabled ? 0.5 : 1)
                        .padding(.trailing, 6)
                    }
                } else {
                    if let edit = bar.edit { button(Ph.pencilSimple, edit.label) { m.press(edit) }.disabled(edit.disabled).opacity(edit.disabled ? 0.4 : 1) }
                    // A file on its way down (the bar's Download, or one of the page's "Download as …").
                    if m.saving { Dots(color: quiet).frame(width: 40, height: 44) } else if !bar.download.isEmpty { button(Ph.downloadSimple, "Download") { m.act("download") } }
                    if !bar.web.isEmpty {
                        button(Ph.export, "Share") { m.act("share") }
                        button(Ph.arrowSquareOut, "Open in \(bar.site.isBlank ? "the browser" : bar.site)") { m.act("external") }
                    }
                    if !more.isEmpty {
                        Menu {
                            ForEach(more, id: \.self) { a in
                                Button { m.press(a) } label: { Label { Text(verbatim: a.label) } icon: { ChatGlyph.image(Ph.named(a.icon) ?? Ph.dotsThree) } }
                                    .disabled(a.disabled)
                            }
                        } label: {
                            PhIcon(Ph.dotsThree, size: 22, tint: ink).frame(width: 40, height: 44).contentShape(Rectangle())
                        }
                        .accessibilityLabel("More")
                    }
                }
                button(Ph.x, "Close") { m.close() }
            }
            .padding(.leading, 6).padding(.trailing, 6).padding(.top, 16).padding(.bottom, 2)
            Rectangle().fill(Color(uiColor: .separator)).frame(height: 1 / UIScreen.main.scale)
            }
            ZStack {
                OpenWebView(web: m.web)
                    .opacity(m.problem == nil ? 1 : 0)
                    .ignoresSafeArea(.container, edges: .bottom)
                if let problem = m.problem {
                    VStack(spacing: 14) {
                        Text(verbatim: problem).font(Font(Fonts.allo(15, 400))).foregroundStyle(quiet).multilineTextAlignment(.center)
                        Btn("Try again", look: .secondary) { m.load() }
                        if plain { Btn("Close", look: .ghost) { m.close() } }
                    }
                    .padding(32)
                } else if m.loading {
                    Dots(color: quiet)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(Color(uiColor: .systemBackground).ignoresSafeArea())
    }
}

/// The sheet itself: from the bottom, with its grabber; a swipe down puts it away.
final class OpenSheetHost: UIHostingController<OpenSheetView>, UIGestureRecognizerDelegate {
    let model: OpenSheetModel

    init(model: OpenSheetModel) {
        self.model = model
        super.init(rootView: OpenSheetView(m: model))
        model.host = self
        modalPresentationStyle = .pageSheet
        if let s = sheetPresentationController {
            s.detents = [.large()]
            s.prefersGrabberVisible = true
        }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("not from a storyboard") }

    override func viewDidLoad() {
        super.viewDidLoad()
        #if DEBUG
        // `-beetle_open_dark 1`: the sheet as a phone in the dark would have it, to see the page follow.
        if UserDefaults.standard.bool(forKey: "beetle_open_dark") { overrideUserInterfaceStyle = .dark }
        #endif
        // A swipe in from the left edge: one step back inside the page, when there is one.
        let edge = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(swiped(_:)))
        edge.edges = .left
        edge.delegate = self
        view.addGestureRecognizer(edge)
    }

    @objc private func swiped(_ g: UIScreenEdgePanGestureRecognizer) {
        if g.state == .ended, g.translation(in: view).x > 60 { model.backIfAny() }
    }

    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if isBeingDismissed || presentingViewController == nil { model.ended() }
    }
}

@MainActor
enum OpenSheet {
    /// The sheets that are up (one may be over another: a link inside a document).
    private static let up = NSHashTable<OpenSheetModel>.weakObjects()

    /// Signed in again as the same carbon: every open document goes on under the new session.
    static func again() { for m in up.allObjects { m.again() } }
    /// Signed out: nothing of the carbon's stays open.
    static func close() { for m in up.allObjects { m.close() } }

    /// Brings the sheet up over whatever is in front. `picked`: told the Briefcase file chosen
    /// (its link and name), when the sheet was opened to choose one.
    static func show(_ what: OpenWhat, picked: ((String, String) -> Void)? = nil) {
        // In an app this sign-in can't use: its website, or signing in again, with nothing fetched first.
        if case .link(let link) = what, let url = URL(string: link), !Access.shared.opens(url) { Access.shared.link(url); return }
        guard let top = Open.top() else { return }
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        let model = OpenSheetModel(what: what)
        model.onPicked = picked
        up.add(model)
        top.present(OpenSheetHost(model: model), animated: true)
        model.load()
    }
}

/// The carbon's Home, from anywhere in the app: Beetle's own page of it in a sheet once the Home
/// has an account; before that, setting it up is a computer's (the native first-setup page).
@MainActor
enum HomePage {
    static func open() {
        let repo = Beetle.repo
        if repo.homeHasAccounts { OpenSheet.show(.home); return }
        if repo.home != nil { Beetle.nav.go(.homeSetup); return }
        // Not read yet: asked once, then the same choice.
        Task {
            _ = await repo.loadHome()
            if repo.homeHasAccounts { OpenSheet.show(.home) } else { Beetle.nav.go(.homeSetup) }
        }
    }
}
