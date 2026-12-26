import PDFKit
import SwiftUI
import UniformTypeIdentifiers
import WebKit

// The window Beetle opens a document in: Briefcase, a Write document, a Calc sheet.
// What is inside is Beetle's viewer page (`/open/`) in a web view; the bar above it is the Mac's
// own, drawn from what the page says of itself (docs/open-natively.md, "For the phone apps").
// Everything else in Beetle is native: this is the only web view in the app.

@MainActor
@Observable
final class OpenWindowModel: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private(set) var what: OpenWhat
    private(set) var bar = OpenMessage.Bar()
    /// The page has not said what it shows yet.
    private(set) var loading = true
    private(set) var problem: String?
    /// A file is on its way down to be saved or passed on.
    private(set) var saving = false

    @ObservationIgnored let web: WKWebView
    @ObservationIgnored weak var host: NSWindow?
    @ObservationIgnored var onPicked: ((String, String) -> Void)?
    @ObservationIgnored private let base = Beetle.api.base            // the server: the ticket, and files
    @ObservationIgnored private let page = Endpoints.page             // the viewer, which the ticket leads to
    @ObservationIgnored private var tickets = 0
    @ObservationIgnored private var closed = false
    /// How the carbon signs in again.
    @ObservationIgnored var signIn: () async -> Void = { await SignInFlow.shared.again() }
    /// Files the web view itself is bringing down (one the page made), and where each goes.
    @ObservationIgnored private var coming: [WKDownload: URL] = [:]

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
        // A film or a picture can fill the screen.
        cfg.preferences.isElementFullscreenEnabled = true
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

    /// The carbon signed in again, and the session this page came with is ended: the same document
    /// comes back under the new one. What the page keeps of unsaved words stays in it.
    func again() {
        guard !closed else { return }
        what = what.again(showing: bar.web)
        tickets = 0
        loading = true
        Task {
            // Beetle refuses a ticket to a page that is signed in as something else already.
            let store = web.configuration.websiteDataStore.httpCookieStore
            for c in await store.allCookies() where c.name == "beetle_sid" { await store.deleteCookie(c) }
            if !closed { load() }
        }
    }

    /// Whether something typed here has not reached Beetle yet: what a browser asks a page before leaving it.
    /// A page that doesn't answer within a second has nothing to keep.
    func unsaved() async -> Bool {
        guard !closed, !loading, problem == nil else { return false }
        return await withCheckedContinuation { c in
            var said = false
            func say(_ yes: Bool) { if !said { said = true; c.resume(returning: yes) } }
            web.evaluateJavaScript(Self.asks) { r, _ in say(r as? Bool ?? false) }
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { say(false) }
        }
    }

    /// The front ends are frames of this Beetle's own; the one a file is drawn in is closed to it, and passed over.
    static let asks = """
    (() => {
      const all = [window];
      for (let i = 0; i < all.length; i++) for (const f of all[i].document.querySelectorAll('iframe')) { try { if (f.contentWindow.document) all.push(f.contentWindow); } catch {} }
      return all.map((w) => { const e = new w.Event('beforeunload', { cancelable: true }); w.dispatchEvent(e); return e.defaultPrevented; }).includes(true);
    })()
    """

    /// The window is gone (closed here, or by its red button).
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
        guard message.frameInfo.isMainFrame, message.webView === web, here(message.frameInfo.securityOrigin), let m = OpenMessage(message.body) else { return }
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
        case .signin:
            // Every window comes back by itself once it is done (AppHooks.again).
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
                try await put(address.lowercased().hasPrefix("blob:") ? try await fromPage(address, name: name) : try await fromBeetle(address, name: name))
            } catch {
                if !closed { say((error as? ApiError)?.saying ?? "That file can’t be downloaded right now.") }
            }
        }
    }

    private func put(_ file: URL) async throws {
        guard !closed, let host else { return }
        let p = NSSavePanel()
        p.nameFieldStringValue = file.lastPathComponent
        p.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        guard await p.beginSheetModal(for: host) == .OK, let to = p.url else { return }
        try? FileManager.default.removeItem(at: to)
        try FileManager.default.moveItem(at: file, to: to)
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
        guard let file = coming.removeValue(forKey: download) else { return }
        Task { do { try await put(file) } catch { say("That file can’t be downloaded right now.") } }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        saving = false
        if coming.removeValue(forKey: download) != nil, !closed { say("That file can’t be downloaded right now.") }
    }

    // ---------- printing ----------

    private(set) var printing = false

    /// What is shown, on paper: a document or sheet as the PDF its app makes of it, a PDF or a
    /// picture as it is, and anything else as the page draws it.
    func print() {
        guard !printing, !loading, problem == nil, let host else { return }
        let address: String? = ["write", "calc"].contains(bar.kind) && !bar.web.isEmpty ? "/api/open/doc/asset?u=\(bar.web.enc)&a=export%3Apdf"
            : ["pdf", "image"].contains(bar.kind) && !bar.download.isEmpty ? bar.download : nil
        printing = true
        Task {
            defer { printing = false }
            if let address {
                do {
                    let file = try await fromBeetle(URL(string: address, relativeTo: URL(string: base))?.absoluteString ?? address, name: "")
                    defer { try? FileManager.default.removeItem(at: file) }
                    guard !closed, let op = Self.paper(file) else { throw ApiError(status: 0, code: "unreadable", message: "That can’t be printed right now.") }
                    op.runModal(for: host, delegate: nil, didRun: nil, contextInfo: nil)
                } catch { if !closed { say((error as? ApiError)?.saying ?? "That can’t be printed right now.") } }
            } else {
                let op = web.printOperation(with: Self.sheet)
                op.view?.frame = web.bounds
                op.runModal(for: host, delegate: nil, didRun: nil, contextInfo: nil)
            }
        }
    }

    private static var sheet: NSPrintInfo { let i = NSPrintInfo.shared.copy() as! NSPrintInfo; i.horizontalPagination = .fit; i.isVerticallyCentered = false; return i }

    /// A PDF's or a picture's own pages; nil for anything else.
    static func paper(_ file: URL) -> NSPrintOperation? {
        if let doc = PDFDocument(url: file), doc.pageCount > 0 { return doc.printOperation(for: sheet, scalingMode: .pageScaleDownToFit, autoRotate: true) }
        guard let image = NSImage(contentsOf: file), image.size.width > 0 else { return nil }
        let info = sheet
        let room = info.imageablePageBounds.size, k = min(1, min(room.width / image.size.width, room.height / image.size.height))
        let v = NSImageView(frame: NSRect(x: 0, y: 0, width: image.size.width * k, height: image.size.height * k))
        v.image = image
        v.imageScaling = .scaleProportionallyUpOrDown
        return NSPrintOperation(view: v, printInfo: info)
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
        if action.shouldPerformDownload {
            decisionHandler(OpenGate.saves(url, page: page, server: base) ? .download : .cancel)
            return
        }
        // What would be a window of its own is the browser's.
        guard let frame = action.targetFrame else {
            if OpenGate.of(url, main: true, page: page, server: base) != .refuse, let url, url.scheme?.lowercased() != "about" { NSWorkspace.shared.open(OpenGate.window(url, web: bar.web, page: page)) }
            decisionHandler(.cancel)
            return
        }
        switch OpenGate.of(url, main: frame.isMainFrame, page: page, server: base) {
        case .allow: decisionHandler(.allow)
        case .outside:
            if let url { NSWorkspace.shared.open(url) }
            decisionHandler(.cancel)
        case .refuse: decisionHandler(.cancel)
        }
    }

    /// The microphone, for a recording put into a document (the Mac asks the carbon itself, the first time):
    /// only for this Beetle's own page, never for the frame a file is drawn in. No camera.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void) {
        decisionHandler(type == .microphone && here(origin) ? .grant : .deny)
    }

    /// Files for the page: a picture for a document, a sheet to read in.
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor ([URL]?) -> Void) {
        guard here(frame.securityOrigin), let window = webView.window else { completionHandler(nil); return }
        let p = NSOpenPanel()
        p.allowsMultipleSelection = parameters.allowsMultipleSelection
        p.canChooseDirectories = parameters.allowsDirectories
        p.canChooseFiles = true
        p.beginSheetModal(for: window) { completionHandler($0 == .OK ? p.urls : nil) }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // The ticket was spent or too old: another, twice at most, then the page's own words stand.
        if webView === web, OpenGate.expired(webView.url) {
            if tickets < 3 { load() } else { loading = false }
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { if webView === web { failed(error) } }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { if webView === web { failed(error) } }

    private func failed(_ error: Error) {
        let e = error as NSError
        // Stopped by the sheet itself (a link sent to the browser, the sheet closing).
        if (e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled) || (e.domain == "WebKitErrorDomain" && e.code == 102) { return }
        guard !closed else { return }
        loading = false
        problem = "Beetle can’t be reached right now."
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if !closed, webView === web { load() }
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
                        } label: { PhIcon(Ph.dotsThree, size: 18).frame(width: 30, height: 30).aloneInMenu() }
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
        /// What it was opened for (the model's own changes as the carbon goes on from there).
        let what: OpenWhat
        /// It is being asked already.
        private var asking = false
        @MainActor init(_ m: OpenWindowModel) { model = m; what = m.what }
        func windowShouldClose(_ w: NSWindow) -> Bool {
            guard !asking else { return false }
            asking = true
            Task { @MainActor in
                defer { asking = false }
                guard await model.unsaved() else { w.close(); return }
                if await OpenWindow.alert().beginSheetModal(for: w) == .alertSecondButtonReturn { w.close() }
            }
            return false
        }
        func windowWillClose(_ n: Notification) {
            model.ended()
            let what = what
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

    /// "Keep Open" is what Return does.
    fileprivate static func alert() -> NSAlert {
        let a = NSAlert()
        a.messageText = "Close without saving?"
        a.informativeText = "What you typed last has not been saved yet."
        a.addButton(withTitle: "Keep Open")
        a.addButton(withTitle: "Close").hasDestructiveAction = true
        return a
    }

    static var any: Bool { !held.isEmpty }

    /// Before quitting: each window that holds something unsaved comes forward and asks.
    static func mayQuit() async -> Bool {
        for (w, c) in Array(held.values) where await c.model.unsaved() {
            w.makeKeyAndOrderFront(nil)
            if alert().runModal() != .alertSecondButtonReturn { return false }
        }
        return true
    }

    /// Signed in again: each shows the same thing under the new sign-in.
    static func again() { for (_, c) in held.values { c.model.again() } }

    /// The document window the keys go to, for the menus.
    static var front: OpenWindowModel? { held.values.first { $0.0 === NSApp.keyWindow }?.1.model }

    /// Signed out: nothing opened with that sign-in stays.
    static func closeAll() { for (w, _) in held.values { w.close() } }
}
