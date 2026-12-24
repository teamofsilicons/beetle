import SwiftUI
import WebKit

// The window Beetle opens a document in: Briefcase, a Write document, a Calc sheet, a Present deck.
// What is inside is Beetle's viewer page (`/open/`) in a web view; the bar above it is the Mac's
// own, drawn from what the page says of itself (docs/open-natively.md, "For the phone apps").
// Everything else in Beetle is native: this is the only web view in the app.

@MainActor
@Observable
final class OpenWindowModel: NSObject, WKNavigationDelegate, WKUIDelegate {
    let what: OpenWhat
    private(set) var bar = OpenMessage.Bar()
    /// The page has not said what it shows yet.
    private(set) var loading = true
    private(set) var problem: String?
    /// A file is on its way down to be saved or passed on.
    private(set) var saving = false

    @ObservationIgnored let web: WKWebView
    @ObservationIgnored weak var host: NSWindow?
    @ObservationIgnored var onPicked: ((String, String) -> Void)?
    @ObservationIgnored private let base = Beetle.api.base
    @ObservationIgnored private var tickets = 0
    @ObservationIgnored private var closed = false

    /// The script handler is held strongly by the web view: this keeps the sheet from holding itself.
    private final class Ear: NSObject, WKScriptMessageHandler {
        weak var to: OpenWindowModel?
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
        let ear = Ear()
        cfg.userContentController.add(ear, name: "beetleOpen")
        web = WKWebView(frame: .zero, configuration: cfg)
        super.init()
        ear.to = self
        bar.title = what.title
        web.navigationDelegate = self
        web.uiDelegate = self
        web.underPageBackgroundColor = NSColor(Ui.background)
        #if DEBUG
        web.isInspectable = true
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
        host?.close()
        ended()
    }

    /// The sheet is gone (closed here, or by its red button).
    func ended() {
        guard !closed else { return }
        closed = true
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
        // Edit: the page puts the caret in the text in the same turn, so the keys have to go there.
        if a.id == "edit" { host?.makeFirstResponder(web) }
        act(a.press)
    }

    // ---------- what the page says ----------

    fileprivate func received(_ message: WKScriptMessage) {
        // Only the viewer page itself is listened to: a frame inside it (where a file a person
        // opened is drawn, with no origin) reaches this handler too, and is nobody.
        let from = message.frameInfo
        let origin = "\(from.securityOrigin.protocol)://\(from.securityOrigin.host)\(from.securityOrigin.port == 0 ? "" : ":\(from.securityOrigin.port)")"
        guard from.isMainFrame, OpenLinks.sameOrigin(URL(string: origin), base: base), let m = OpenMessage(message.body) else { return }
        heard(m)
    }

    private func heard(_ m: OpenMessage) {
        guard !closed else { return }
        switch m {
        case .bar(let b):
            bar = b
            host?.title = b.title.isBlank ? "Beetle" : b.title
            loading = false
        case .save(let url, let name): save(url, name: name)
        case .external(let url):
            if let u = URL(string: url), let s = u.scheme?.lowercased(), s == "http" || s == "https" { NSWorkspace.shared.open(u) }
        case .share(let link, let title): share(link: link, title: title)
        case .picked(let link, let name):
            let done = onPicked
            onPicked = nil
            close()
            done?(link, name)
        case .copy(let text): Board.copy(text)
        case .link(let href):
            guard let link = ChatLinks.web(href) else {
                if let u = URL(string: href), u.scheme?.lowercased() == "mailto" { NSWorkspace.shared.open(u) }
                return
            }
            Open.link(link.url)
        case .changed: Task { await Beetle.repo.loadHome() }
        case .close: close()
        }
    }

    // ---------- saving, and passing on ----------

    private func say(_ text: String) {
        guard let host else { return }
        let a = NSAlert()
        a.messageText = text
        a.beginSheetModal(for: host)
    }

    /// The file comes down (with the app's sign-in, or out of the page when the page made it),
    /// into the place the person says.
    private func save(_ address: String, name: String) {
        guard !saving else { return }
        saving = true
        Task {
            defer { saving = false }
            do {
                let file = address.lowercased().hasPrefix("blob:") ? try await fromPage(address, name: name) : try await fromBeetle(address, name: name)
                guard !closed, let host else { return }
                let p = NSSavePanel()
                p.nameFieldStringValue = file.lastPathComponent
                p.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
                guard await p.beginSheetModal(for: host) == .OK, let to = p.url else { return }
                try? FileManager.default.removeItem(at: to)
                try FileManager.default.moveItem(at: file, to: to)
            } catch {
                if !closed { say((error as? ApiError)?.saying ?? "That file can’t be downloaded right now.") }
            }
        }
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
              let to = ChatFiles.write(data, named: OpenWindowModel.fileName(name, suggested: nil)) else {
            throw ApiError(status: 0, code: "file_unavailable", message: "That file can’t be downloaded right now.")
        }
        return to
    }

    /// A link to pass on: into a chat here, or to the Mac's own share menu.
    private func share(link: String, title: String) {
        guard let url = URL(string: link), let view = host?.contentView else { return }
        let picker = NSSharingServicePicker(items: [url])
        picker.show(relativeTo: NSRect(x: view.bounds.maxX - 60, y: view.isFlipped ? Bar.height : view.bounds.maxY - Bar.height, width: 1, height: 1), of: view, preferredEdge: .minY)
    }

    /// The link of what is shown, sent into a chat here.
    func sendInChat() {
        let link = bar.web
        guard !link.isEmpty else { return }
        Windows.main()
        Handed.link(link)
    }

    // ---------- what the web view may load ----------

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        // A window of its own is never opened here: what would have been one is the browser's.
        guard let frame = action.targetFrame else {
            if OpenGate.of(url, main: true, base: base) != .refuse, let url, url.scheme?.lowercased() != "about" { NSWorkspace.shared.open(url) }
            decisionHandler(.cancel)
            return
        }
        switch OpenGate.of(url, main: frame.isMainFrame, base: base) {
        case .allow: decisionHandler(.allow)
        case .outside:
            if let url { NSWorkspace.shared.open(url) }
            decisionHandler(.cancel)
        case .refuse: decisionHandler(.cancel)
        }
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

private struct OpenWebView: NSViewRepresentable {
    let web: WKWebView
    func makeNSView(context: Context) -> WKWebView { web }
    func updateNSView(_ v: WKWebView, context: Context) {}
}

/// The window's face: its own bar beside the three buttons, then the page.
struct OpenWindowView: View {
    let m: OpenWindowModel

    var body: some View {
        let bar = m.bar
        VStack(spacing: 0) {
            HStack(spacing: 4) {
                if bar.depth > 1 { IconBtn(Ph.caretLeft, "Back") { m.act("back") } } else {
                    PhIcon(Ph.named(bar.icon) ?? Ph.file, size: 18, tint: Ui.secondary).frame(width: 28, height: 28).accessibilityHidden(true)
                }
                VStack(alignment: .leading, spacing: 0) {
                    Text(verbatim: bar.title.isBlank ? (m.loading ? "Opening…" : "Beetle") : bar.title).type(Txt.label).lineLimit(1).truncationMode(.middle)
                    if !bar.sub.isBlank { Text(verbatim: bar.sub).type(Txt.tiny).lineLimit(1) }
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
                        Btn(a.label, look: a.primary ? .primary : .secondary) { m.press(a) }.disabled(a.disabled)
                    }
                } else {
                    if let edit = bar.edit { IconBtn(Ph.pencilSimple, edit.label) { m.press(edit) }.disabled(edit.disabled) }
                    if m.saving { Dots().frame(width: 30, height: 30) } else if !bar.download.isEmpty { IconBtn(Ph.downloadSimple, "Download") { m.act("download") } }
                    if !bar.web.isEmpty {
                        IconBtn(Ph.arrowBendUpRight, "Send in a chat") { m.sendInChat() }
                        IconBtn(Ph.export, "Share") { m.act("share") }
                        IconBtn(Ph.arrowSquareOut, "Open in \(bar.site.isBlank ? "the browser" : bar.site)") { m.act("external") }
                    }
                    if !more.isEmpty {
                        Menu {
                            ForEach(more, id: \.self) { a in
                                Button { m.press(a) } label: { Label { Text(verbatim: a.label) } icon: { ChatGlyph.image(Ph.named(a.icon) ?? Ph.dotsThree) } }.disabled(a.disabled)
                            }
                        } label: { PhIcon(Ph.dotsThree, size: 18).frame(width: 30, height: 30) }
                            .menuStyle(.button).buttonStyle(RoundPress()).menuIndicator(.hidden).fixedSize().accessibilityLabel("More")
                    }
                }
            }
            .padding(.leading, 84).padding(.trailing, 10)
            .frame(height: Bar.height)
            .background(WindowDrag())
            Ui.border.frame(height: 1)
            ZStack {
                OpenWebView(web: m.web).opacity(m.problem == nil ? 1 : 0)
                if let problem = m.problem {
                    VStack(spacing: 14) {
                        Text(verbatim: problem).type(Txt.body.color(Ui.textMuted)).multilineTextAlignment(.center)
                        Btn("Try again", look: .secondary) { m.load() }
                    }
                    .padding(32)
                } else if m.loading { Dots() }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(Ui.background)
    }
}

/// The windows documents are open in: one each, and the same one again for the same thing.
@MainActor
enum OpenWindow {
    private static var held: [OpenWhat: (NSWindow, Closing)] = [:]

    private final class Closing: NSObject, NSWindowDelegate {
        let model: OpenWindowModel
        init(_ m: OpenWindowModel) { model = m }
        func windowWillClose(_ n: Notification) {
            model.ended()
            let what = model.what
            Task { @MainActor in OpenWindow.held[what] = nil }
        }
    }

    /// `picked`: told the Briefcase file chosen (its link and name), when it was opened to choose one.
    static func show(_ what: OpenWhat, picked: ((String, String) -> Void)? = nil) {
        if let (w, c) = held[what] {
            c.model.onPicked = picked
            w.makeKeyAndOrderFront(nil)
            return
        }
        let model = OpenWindowModel(what: what)
        model.onPicked = picked
        let w = Windows.plain(size: NSSize(width: 960, height: 720), least: NSSize(width: 520, height: 360), key: "document") { OpenWindowView(m: model) }
        let c = Closing(model)
        w.delegate = c
        w.title = what.title.isBlank ? "Beetle" : what.title
        model.host = w
        held[what] = (w, c)
        w.makeKeyAndOrderFront(nil)
        model.load()
    }

    /// Signed out: nothing opened with that sign-in stays.
    static func closeAll() { for (w, _) in held.values { w.close() } }
}
