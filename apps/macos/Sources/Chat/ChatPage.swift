import SwiftUI
import UniformTypeIdentifiers

/// What the chat page is doing beyond its thread: what is picked, what is open over it, a voice
/// note being recorded. One at a time, for the chat in the window; the menus act on it.
@MainActor
@Observable
final class ChatPage {
    /// The chats opened last, the one in the window first: going back to one of them finds its thread as it was left.
    private static var held: [ChatPage] = []
    private static let most = 6

    static func of(_ key: String) -> ChatPage {
        let model = ChatModel.of(key)
        if let p = held.first, p.model === model { return p }
        let p = held.first { $0.model === model } ?? ChatPage(model)
        let kept = held.filter { $0 !== p }.filter { ChatModel.isHeld($0.model) }.prefix(most - 1)
        held = [p] + kept
        return p
    }

    static func isHeld(_ p: ChatPage) -> Bool { held.contains { $0 === p } }

    /// Makes one ready that is likely to be opened next (the pointer is on it in the list).
    static func ready(_ key: String) -> ChatPage? {
        let model = ChatModel.of(key)
        guard !held.contains(where: { $0.model === model }) else { return nil }
        let p = ChatPage(model)
        held.insert(p, at: min(1, held.count))
        held = Array(held.prefix(most))
        return p
    }

    /// It is the page in the window; and the room it has there.
    private(set) var shown = false
    private(set) var room = PageRoom()
    /// There is room for what its silicon keeps beside the messages too. (Only a page that has such a thing asks.)
    private(set) var fits = true
    /// How much of its left side lies under the list. Only what keeps clear of it reads this (`KeepsClear`): it is another
    /// at each step while the list is made wider.
    private(set) var under: CGFloat = 0
    /// (Both as they were said last. Asking the two above here would have whoever says it asked again at every step.)
    @ObservationIgnored private var said = (room: PageRoom(), fits: true, left: CGFloat(0))
    func put(full: CGFloat, left l: CGFloat, beside: Beside?, eased: Bool = false) {
        let r = PageRoom(wide: full - l, beside: beside), f = full - l - r.side >= 760, was = said
        said = (r, f, l)
        if was.room != r { room = r }
        if was.fits != f { fits = f }
        guard was.left != l else { return }
        under = l
        thread?.page.clear(left: l, eased: eased)
    }

    /// What its silicon keeps beside the messages: there while the messages keep their room.
    fileprivate var kept: Bool { !model.standard.columns.isEmpty }
    fileprivate var right: CGFloat { room.side + (kept && fits ? ChatView.kept : 0) }

    /// It is in the window now.
    func came() {
        guard !shown else { return }
        shown = true
        thread?.page.parked = false
        thread?.page.again()
        model.onCommand = { [weak self] cmd, words in self?.run(cmd, words) }
        on.extra = model.standard.buttons("message").map { ChatActItem(id: "iface-\($0.id)", title: $0.label, icon: Ph.named($0.icon) ?? Ph.squaresFour, iface: $0.id) }
        model.opened()
        mark.behind = !Beetle.foreground
        model.start(mark)
        offer()
        focus.focus()
        if canCall { let key = model.key; Task { await Beetle.calls.askVideo(key) } }
    }

    /// Gone from the window: what was open over it or picked in it is not there when it comes back.
    func left() {
        guard shown else { return }
        shown = false
        recorded(.save)
        ChatPlayer.shared.stop()
        model.onCommand = nil
        model.stop(mark)
        thread?.page.parked = true
        sheet = nil; pop = nil; sel = []; deleting = nil; flash = nil; panels = false
    }

    fileprivate func offer() { if shown, model.offerNotifications, sheet == nil { sheet = .notify } }

    /// The rows of its thread.
    @ObservationIgnored fileprivate weak var thread: ThreadScroll? { didSet { thread?.page.clear(left: said.left, eased: false) } }

    /// The chat in the window, if one is.
    static var current: ChatPage? {
        guard Beetle.repo.me != nil, case .chat(let key)? = Beetle.nav.page else { return nil }
        return of(key)
    }

    let model: ChatModel
    let recorder = ChatRecorder()
    let focus = ChatFocus()
    var sheet: ChatSheet?
    /// What is open beside the composer.
    var pop: ChatPop?
    var sel: Set<String> = []
    var deleting: [String]?
    /// The message just gone to, for the moment it stands out.
    var flash: String?
    var jump = ChatJump()
    /// In a window too narrow for them, the panels its silicon put beside the messages are opened by hand.
    var panels = false
    @ObservationIgnored let on = ChatHandlers()
    @ObservationIgnored let mark = ChatPageMark()

    private init(_ m: ChatModel) {
        model = m
        on.act = { [weak self] act, e in self?.act(act, e) }
        on.share = { a in Task { await ChatShareItem.save(a) } }
        let look: (Attachment) -> Void = { [m] a in
            let all = m.entries.flatMap(\.attachments).filter { ["image", "video", "gif", "file"].contains($0.kind) }
            Glance.shared.show(a, among: all)
        }
        on.open = look
        on.look = look
        on.react = { [m] e, r in m.react(e, r) }
        on.goTo = { [m] id in m.goal = ChatGoal(id: id) }
        on.pick = { [weak self] e in if let self { if self.sel.contains(e.id) { self.sel.remove(e.id) } else { self.sel.insert(e.id) } } }
        on.iface = { [weak self] id, e in if let self, let a = self.model.standard.now.actions.first(where: { $0.id == id }) { self.press(a, on: e) } }
    }

    var replying: Bool { model.silicon && model.live != nil }
    var canCall: Bool { Access.shared.offers("ring") }

    /// Ring has video, and there is somebody in it to see or to be seen by, a silicon too.
    var canVideo: Bool { canCall && Beetle.calls.videoChats.contains(model.key) }

    func call(video: Bool = false) {
        Access.shared.with("ring") { Beetle.calls.place(key: model.key, title: model.title, who: model.who, group: model.group, video: video) }
    }

    func stop() { model.stopReply() }
    /// It asks first: what the silicon had in mind of this chat is gone after.
    func fresh() {
        let a = NSAlert()
        a.messageText = "Start fresh?"
        a.informativeText = "\(model.title) starts over with a clear head. The messages stay here."
        a.addButton(withTitle: "Start Fresh")
        a.addButton(withTitle: "Cancel")
        if a.runModal() == .alertFirstButtonReturn { model.fresh() }
    }

    /// The Mac's own open panel; folders go as a .zip.
    func files() {
        let p = NSOpenPanel()
        p.allowsMultipleSelection = true
        p.canChooseDirectories = true
        p.prompt = "Attach"
        let add: (NSApplication.ModalResponse) -> Void = { [model, focus] r in
            guard r == .OK else { return }
            for u in p.urls { model.attachFile(u) }
            focus.focus()
        }
        if let w = Windows.mainWindow { p.beginSheetModal(for: w, completionHandler: add) } else { add(p.runModal()) }
    }

    /// Briefcase comes up to choose from, and the file's link goes into the message.
    func briefcase() {
        Access.shared.with("briefcase") {
            OpenWindow.show(.browse(pick: true)) { [model, focus] link, _ in
                Windows.main()
                model.insertLink(link)
                focus.focus()
            }
        }
    }

    func record() {
        Task { _ = await recorder.begin(model.key, interrupted: { [weak self] in self?.recorded(.save) }) }
    }

    func recorded(_ what: VoiceAction) {
        if let (file, ms) = recorder.end(keep: what != .discard) { model.voice(file, durationMs: ms, send: what == .send) }
    }

    // ---------- what its silicon added ----------

    func press(_ a: StandardAction, on e: Entry? = nil) {
        if let id = a.opens { does(.opens(id)) } else if let words = a.sends { does(.sends(words)) } else {
            model.standard.tell(model.standard.now.tapped(a, message: e?.id), from: "action/\(a.id)")
        }
    }

    func does(_ what: StandardDoes) {
        switch what {
        case .opens(let id):
            guard let p = model.standard.now.panel(id) else { return }
            if p.place == "sidebar" { withAnimation(Slide.animation) { panels.toggle() } } else { sheet = .panel(id) }
        case .sends(let words): model.say(words)
        case .link(let u): Open.link(u)
        case .closes: if case .panel = sheet { sheet = nil }
        }
    }

    func beside(_ b: Beside) { withAnimation(Slide.animation) { Beetle.nav.beside = Beetle.nav.beside == b ? nil : b } }

    func act(_ act: ChatAct, _ e: Entry) {
        switch act {
        case .reply: model.startReply(e); focus.focus()
        case .copy: Board.copy(ChatActs.copyable(e))
        case .forward: if let code = e.code { sheet = .forward([code]) }
        case .edit: model.startEdit(e); focus.focus()
        case .pin, .unpin: model.pin(e, act == .pin)
        case .select: withAnimation(.snappy(duration: 0.22)) { sel = [e.id] }
        case .info: sheet = .info(e)
        case .inspect: sheet = .inspect(e)
        case .delete: deleting = [e.id]
        case .reactions: sheet = .reactions(e.id)
        case .react: sheet = .react(e)
        case .edits: sheet = .edits(e)
        }
    }

    /// Esc: what is picked, then what is edited or answered, then the reply being written.
    func escape() -> Bool {
        if !sel.isEmpty { withAnimation(.snappy(duration: 0.22)) { sel = [] }; return true }
        if model.editing != nil { model.endEdit(); return true }
        if model.reply != nil { model.cancelReply(); return true }
        if Beetle.nav.beside != nil { withAnimation(Slide.animation) { Beetle.nav.beside = nil }; return true }
        return false
    }

    /// Opens the picker at this kind, or where it was left.
    func add(_ asked: ChatKind? = nil, _ words: String = "") {
        guard let k = ChatKind.opening(asked, left: UserDefaults.standard.string(forKey: "chat_picker") ?? "", of: ChatKind.offered(in: model)) else { return }
        pop = ChatPop(kind: k, words: k == .gif ? words : "")
    }

    func run(_ cmd: ChatCommand, _ words: String) {
        switch cmd.name {
        case "new-session": fresh()
        case "call": call()
        case "stop": stop()
        case "model": if model.models().names.contains(words) { model.model = words; Toast.show("Replies use \(words) now.") } else { sheet = .models }
        case "gif": add(.gif, words)
        case "sticker": add(.sticker)
        case "emoji": add(.emoji)
        case "attach": files()
        case "briefcase": briefcase()
        case "voice": record()
        case "settings": if let h = model.handle { Beetle.nav.go(.silicon(h, .general)) }
        case "info": beside(.info)
        case "share": sheet = .share
        default: break
        }
    }
}

/// The room a page of the window has, or will have when what slides beside it is there. A chat lies across the whole
/// window, under the list, and keeps clear of it: nothing in its thread is laid out again when the list comes or goes.
struct PageRoom: Equatable {
    /// What is open beside the messages.
    private(set) var beside: Beside?
    /// With no room for both, that column comes over the thread instead of beside it.
    private(set) var narrow = false
    var side: CGFloat { beside != nil && !narrow ? ChatView.beside : 0 }

    init() {}
    init(wide: CGFloat, beside: Beside?) {
        self.beside = beside
        narrow = wide < 620
    }
}

/// Keeps clear of what lies over the sides of a chat. While the list is made wider only this is asked again, and not what is in it.
private struct KeepsClear: ViewModifier {
    var page: ChatPage
    func body(content: Content) -> some View { content.padding(.leading, page.under).padding(.trailing, page.right) }
}

/// Whether VoiceOver is on.
@MainActor @Observable
final class Spoken {
    static let shared = Spoken()
    private(set) var on = NSWorkspace.shared.isVoiceOverEnabled
    @ObservationIgnored private var watch: NSKeyValueObservation?
    private init() {
        watch = NSWorkspace.shared.observe(\.isVoiceOverEnabled, options: [.new]) { _, _ in Task { @MainActor in Spoken.shared.on = NSWorkspace.shared.isVoiceOverEnabled } }
    }
}

/// A message's own menu, made when it is asked for.
@MainActor
enum ChatMenus {
    static func of(_ r: ChatMessageRow, _ on: ChatHandlers) -> NSMenu? {
        guard ChatActs.reactable(r.e) || !r.acts.isEmpty || !on.extra.isEmpty else { return nil }
        if #available(macOS 14.4, *) { return NSHostingMenu(rootView: ChatMessageMenu(e: r.e, acts: r.acts, on: on)) }
        let menu = NSMenu()
        for i in ChatActs.items(for: r.e, acts: r.acts, extra: on.extra) { menu.addItem(MenuAction(title: i.title) { on.run(i, r.e) }) }
        return menu
    }
}

/// What the picker at the composer is open at.
struct ChatPop: Hashable {
    var kind: ChatKind
    var words = ""
}

/// Where chats are in the window. The pages of those opened last stay as they are, out of sight, each in a drawing of its
/// own: to go to one of them is to show it, and nothing of it is made again.
struct ChatDeck: NSViewRepresentable {
    /// The chat in the window; nil, another page is.
    var key: String?
    var full: CGFloat
    /// The list of chats is there.
    var list: Bool
    var beside: Beside?

    final class Deck: NSView {
        private var pages: [(page: ChatPage, host: NSHostingView<AnyView>)] = []
        private var front: ChatPage?

        override var isFlipped: Bool { true }

        private func host(_ page: ChatPage) -> NSView {
            let h = NSHostingView(rootView: AnyView(ChatView(page: page, m: page.model).tint(Ui.accent).noWritingTools()))
            h.sizingOptions = []
            h.safeAreaRegions = []
            h.frame = bounds
            addSubview(h)
            pages.append((page, h))
            return h
        }

        func ready(_ key: String) {
            guard window != nil, bounds.width > 1, let page = ChatPage.ready(key) else { return }
            page.put(full: full, left: left, beside: nil)
            let h = host(page)
            h.layoutSubtreeIfNeeded()
            h.removeFromSuperview()
        }
        private var full: CGFloat = 800, list = false, beside: Beside?
        private var left: CGFloat { list ? ListWidth.shared.now : 0 }

        override init(frame: NSRect) {
            super.init(frame: frame)
            ListWidth.shared.moved.append { [weak self] in if let self { self.front?.put(full: self.full, left: self.left, beside: self.beside) } }
        }
        required init?(coder: NSCoder) { nil }

        func show(_ page: ChatPage?, full: CGFloat, list: Bool, beside: Beside?, eased: Bool = false) {
            self.full = full; self.list = list; self.beside = beside
            // (Its room first: it is laid out once.)
            page?.put(full: full, left: left, beside: beside, eased: eased && page === front)
            guard page !== front else { return }
            let old = front
            front = page
            if let page {
                if let p = pages.first(where: { $0.page === page }) { p.host.frame = bounds; addSubview(p.host) } else { _ = host(page) }
            }
            old?.left()
            // (Out of the window, not hidden in it: at each step of everything that moves the system goes through all there is in it.)
            for p in pages where p.page !== page { p.host.removeFromSuperview() }
            page?.came()
            pages.removeAll { !ChatPage.isHeld($0.page) && $0.page !== page }
        }

        override func setFrameSize(_ s: NSSize) {
            super.setFrameSize(s)
            for p in pages where p.page === front && p.host.frame != bounds { p.host.frame = bounds }
        }
        override func hitTest(_ p: NSPoint) -> NSView? { front == nil ? nil : super.hitTest(p) }
    }

    private static weak var deck: Deck?
    private static var next: DispatchWorkItem?
    /// The pointer is on a chat in the list, or went off it: after a moment there its page is made, out of sight.
    static func near(_ key: String?) {
        next?.cancel()
        next = nil
        guard let key else { return }
        let w = DispatchWorkItem { MainActor.assumeIsolated { deck?.ready(key) } }
        next = w
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.07, execute: w)
    }

    func makeNSView(context: Context) -> Deck { let d = Deck(frame: .zero); Self.deck = d; return d }
    func updateNSView(_ d: Deck, context: Context) { withTransaction(context.transaction) { d.show(key.map(ChatPage.of), full: full, list: list, beside: beside, eased: context.transaction.animation != nil) } }
    /// (Said at once: to find it out by itself the system walks through all there is in every chat kept.)
    func sizeThatFits(_ p: ProposedViewSize, nsView: Deck, context: Context) -> CGSize? { p.replacingUnspecifiedDimensions(by: CGSize(width: 800, height: 600)) }
    static func dismantleNSView(_ d: Deck, coordinator: ()) { d.show(nil, full: 800, list: false, beside: nil) }
}

struct ChatView: View {
    @Bindable var page: ChatPage
    var m: ChatModel

    private let nav = Beetle.nav
    @State private var dropping = false

    /// The messages and the composer keep to a readable column on a wide window.
    static let most: CGFloat = 820
    static let beside: CGFloat = 310
    fileprivate static let kept: CGFloat = 280

    private var whole: some View {
        let room = page.room, kept = page.kept, fits = !kept || page.fits, side = room.side
        return VStack(spacing: 0) {
            ChatBar(page: page, m: m, fits: fits).modifier(KeepsClear(page: page))
            StandardBanners(s: m.standard, run: page.does).modifier(KeepsClear(page: page))
            ChatMiddle(page: page, m: m)
        }
        .overlay(alignment: .trailing) {
            if kept && fits {
                StandardColumn(s: m.standard, run: page.does).frame(width: Self.kept).padding(.trailing, side).transition(.move(edge: .trailing))
            } else if kept && page.panels {
                StandardColumn(s: m.standard, run: page.does).frame(width: Self.kept).padding(.top, Bar.height).shadow(color: .black.opacity(0.14), radius: 18).padding(.trailing, side).transition(.move(edge: .trailing))
            }
        }
        .overlay(alignment: .trailing) {
            SidePanel(shown: room.beside != nil, edge: .trailing, keep: true, soon: true) { ChatBeside(page: page, m: m, over: room.narrow).environment(\.chatTheme, m.standard.theme) }
                .frame(width: Self.beside)
        }
        .clipped()
        .environment(\.chatTheme, m.standard.theme)
        .tint(m.standard.theme.tint)
        .background(m.standard.theme.bg ?? Ui.background)
        .onDrop(of: [.fileURL, .image], isTargeted: $dropping) { DropIn.files($0) { urls in urls.forEach(m.attachFile); page.focus.focus() } }
        .overlay {
            if dropping {
                ZStack {
                    Ui.background.opacity(0.75)
                    Label { Text("Drop to add").type(Txt.title) } icon: { PhIcon(Ph.paperclip, size: 20, tint: Ui.accent) }
                }
                .overlay { Squircle(16).strokeBorder(Ui.accent, style: StrokeStyle(lineWidth: 2, dash: [7, 5])).padding(10) }
                .allowsHitTesting(false).transition(.opacity)
            }
        }
        .animation(.easeOut(duration: 0.15), value: dropping)
    }

    // (In pieces: one long chain is more than the compiler will work out.)
    private var asking: some View {
        whole
        .sheet(item: $page.sheet) { ChatSheetBody(page: page, m: m, what: $0) }
        .alert(
            (page.deleting?.count ?? 0) > 1 ? "Delete \(page.deleting?.count ?? 0) messages?" : "Delete this message?",
            isPresented: Binding(get: { page.deleting != nil }, set: { if !$0 { page.deleting = nil } })
        ) {
            Button("Delete", role: .destructive) {
                if let ids = page.deleting { m.remove(ids) }
                page.deleting = nil
                withAnimation(.snappy(duration: 0.22)) { page.sel = [] }
            }
            Button("Cancel", role: .cancel) { page.deleting = nil }
        } message: { Text("For everyone in this chat.") }
    }

    var body: some View {
        asking
        .onChange(of: m.offerNotifications) { page.offer() }
        .onChange(of: Beetle.foreground) { _, now in if page.shown { if now { m.resumed(page.mark) } else { m.hid(page.mark) } } }
        .onChange(of: nav.writing) { if page.shown { page.focus.focus() } }
        .onChange(of: m.gone) { _, gone in if gone { nav.closeAll(of: m.key) } }
        .onChange(of: m.goal, initial: true) { _, goal in
            guard let goal else { return }
            m.goal = nil
            Task { await go(to: goal) }
        }
        .onChange(of: page.canCall) { _, can in if can && page.shown { Task { await Beetle.calls.askVideo(m.key) } } }
        .onExitCommand { _ = page.escape() }
        // Handoff: the chat goes on in a browser near by, or in Beetle there.
        .userActivity(Links.chatActivity, isActive: page.shown) { a in
            a.title = m.title
            a.webpageURL = Links.web(m.key)
            a.isEligibleForHandoff = a.webpageURL != nil
        }
    }

    /// Goes to one message: read back to when it is further up than what is held, and shown on its
    /// own when that is too far.
    private func go(to goal: ChatGoal) async {
        guard await m.reach(goal.id), let e = m.entries.first(where: { $0.id == goal.id }) else {
            if let e = goal.entry { page.sheet = .found(e) } else { Toast.show("That message is no longer here.") }
            return
        }
        try? await Task.sleep(nanoseconds: 120_000_000)       // its row is laid out first
        page.jump.go(to: ChatItem.rowId(e))
        page.flash = e.id
        try? await Task.sleep(nanoseconds: 1_700_000_000)
        if page.flash == e.id { page.flash = nil }
    }
}

/// Between a chat's bar and the window's foot: what is pinned, the thread, what is wrong, and where a message is written.
/// Each part looks at what it shows and nothing else, so a word written or an answer coming in draws only its own part again.
struct ChatMiddle: View {
    var page: ChatPage
    var m: ChatModel

    var body: some View {
        let clear = KeepsClear(page: page)
        VStack(spacing: 0) {
            ChatCalling(page: page).modifier(clear)
            ChatPinned(page: page, m: m).modifier(clear)
            ChatThread(page: page, m: m)
            ChatTrouble(m: m).modifier(clear)
            ChatFoot(page: page, m: m).modifier(clear)
        }
    }
}

private struct ChatCalling: View {
    var page: ChatPage

    var body: some View {
        if !Beetle.calls.busy, let c = Beetle.calls.going(page.model.key) {
            CallGoingBar(call: c) { page.call() }.transition(.move(edge: .top).combined(with: .opacity))
        }
    }
}

private struct ChatPinned: View {
    var page: ChatPage
    var m: ChatModel

    var body: some View {
        if Beetle.repo.features.pins, !m.pins.isEmpty {
            ChatPinsBar(pins: m.pins, names: { m.name($0) }, goTo: { m.goal = ChatGoal(id: $0.id, entry: $0) }, all: { page.beside(.pins) }, unpin: { m.pin($0, false) })
                .transition(.move(edge: .top).combined(with: .opacity))
        }
    }
}

private struct ChatTrouble: View {
    var m: ChatModel

    var body: some View {
        if m.disconnected || m.needsRefresh {
            Button { Task { await m.load() } } label: {
                HStack(spacing: 6) {
                    PhIcon(Ph.wifiSlash, size: 13, tint: Ui.warning)
                    Text("Connection unstable. There may be newer messages.").type(Txt.tiny.color(Ui.warning))
                }
                .padding(.vertical, 5).frame(maxWidth: .infinity).background(Ui.amber.tint)
            }
            .buttonStyle(PlainPress())
            .accessibilityHint("Checks for new messages")
        } else if let problem = m.problem, !m.entries.isEmpty {
            Text(verbatim: problem).type(Txt.small.color(Ui.warning)).padding(.vertical, 6).frame(maxWidth: .infinity).background(Ui.amber.tint)
        }
    }
}

private struct ChatFoot: View {
    @Bindable var page: ChatPage
    var m: ChatModel

    var body: some View {
        let picked = page.sel.isEmpty ? [] : m.entries.filter { page.sel.contains($0.id) }
        VStack(spacing: 0) {
            if m.asked && page.sel.isEmpty && !page.recorder.recording {
                ChatAskedBar(name: m.title, busy: m.answering, onRemove: { m.removeChat() }, onKeep: { m.keepChat() })
                    .transition(.opacity.combined(with: .move(edge: .bottom)))
            }
            if !page.sel.isEmpty && !page.recorder.recording {
                ChatSelectBar(
                    count: picked.count, acts: ChatActs.picked(picked, dm: Beetle.repo.features.dm),
                    onCancel: { withAnimation(.snappy(duration: 0.22)) { page.sel = [] } },
                    onCopy: { Board.copy(ChatActs.copyAll(picked)); withAnimation(.snappy(duration: 0.22)) { page.sel = [] } },
                    onForward: { page.sheet = .forward(picked.compactMap(\.code)) },
                    onDelete: { page.deleting = picked.map(\.id) }
                )
                .transition(.opacity)
            } else {
                ChatComposer(page: page, m: m).transition(.opacity)
            }
        }
        .frame(maxWidth: ChatView.most)
        .frame(maxWidth: .infinity)
        .animation(.snappy(duration: 0.25), value: m.asked)
    }
}

/// What every message's look hangs on beside the message.
private struct ThreadAbout: Equatable {
    var group: Bool
    var silicon: Who?
    /// Changes when somebody gets a name.
    var names: Int
}

/// The messages. Much of what this asks changes all the time (what is last said in every chat): only when the answer is
/// another are the messages gone through.
private struct ChatThread: View {
    var page: ChatPage
    var m: ChatModel

    var body: some View {
        ChatMessages(page: page, m: m, about: ThreadAbout(
            group: m.group, silicon: m.silicon ? m.who : nil,
            names: ((m.info?.members.count ?? 0) &* 31 &+ Beetle.repo.items.count) &* 31 &+ Mentions.shared.stamp))
        .equatable()
    }
}

private struct ChatMessages: View, Equatable {
    var page: ChatPage
    var m: ChatModel
    var about: ThreadAbout
    @State private var place = ThreadPlace()

    nonisolated static func == (a: ChatMessages, b: ChatMessages) -> Bool { a.page === b.page && a.m === b.m && a.about == b.about }

    var body: some View {
        let items = ChatItem.build(m)
        // (How wide the column and a bubble in it are is the thread's to say, and what lies over its left side it hears by itself: `ThreadPage.reach`.)
        ThreadView(keep: { page.thread = $0 }, looks: looks(items, ThreadPage.bubble), dress: ThreadDress(column: 0, theme: m.standard.theme, spoken: Spoken.shared.on), right: page.right, place: place, jump: page.jump,
                   eased: !m.writing, view: { draw($0) }, menu: { r in page.sel.isEmpty ? ChatMenus.of(r, page.on) : nil })
            // As wide as the window whatever lies over its sides; its rows go to their place by themselves (ThreadPage.ease).
            .transaction { $0.animation = nil }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipped()
            .overlay { blank(items).frame(maxWidth: .infinity, maxHeight: .infinity).modifier(KeepsClear(page: page)) }
            .overlay { ChatThreadOver(page: page, m: m, place: place, empty: items.isEmpty).modifier(KeepsClear(page: page)) }
            .task(id: "\(m.entries.first?.id ?? "")|\(m.entries.last?.id ?? "")|\(m.pins.first?.id ?? "")") { m.nameMentions() }
    }

    private func looks(_ items: [ChatItem], _ most: CGFloat) -> [(String, ThreadLook)] {
        let f = Beetle.repo.features
        let names = ChatNames(stamp: about.names, of: { [m] id in m.name(id) })
        let silicon = about.silicon
        // It may have asked that how it works is not shown; what went wrong always is.
        let quiet = m.standard.hides("activity")
        var out: [(String, ThreadLook)] = []
        out.reserveCapacity(items.count + 1)
        if m.hasOlder { out.append(("older", .older(m.loadingOlder))) }
        for item in items {
            switch item {
            case .day(_, let text): out.append((item.id, .day(text)))
            case .divider(_, let text): out.append((item.id, .divider(text)))
            case .msg(let id, let e, let first, let last, let receipt):
                // (Names matter to those who name somebody: for the rest nothing changes when somebody gets one.)
                let names = e.text.contains("@") ? names : ChatNames.none
                out.append((id, .msg(ChatMessageRow(
                    e: e, first: first, last: last, group: about.group, silicon: silicon, names: names, receipt: receipt,
                    selecting: !page.sel.isEmpty, picked: page.sel.contains(e.id), acts: ChatActs.acts(for: e, dm: f.dm, pins: f.pins), wide: most, on: page.on, marked: page.flash == e.id
                ))))
            case .work(let e): if !quiet || e.errorText != nil { out.append((item.id, .work(e))) }
            case .pending(let o): out.append((item.id, .pending(o, most, names.stamp)))
            case .busy: out.append((item.id, .busy(most)))
            case .stuck(let b): out.append((item.id, .stuck(b)))
            case .typing(let who): out.append((item.id, .typing(who)))
            }
        }
        return out
    }

    private func draw(_ look: ThreadLook) -> AnyView {
        switch look {
        case .older(let busy): return AnyView(ZStack { if busy { Dots(color: Ui.faint, dot: 4).accessibilityLabel("Loading earlier messages") } }.frame(maxWidth: .infinity).frame(height: 28))
        case .day(let text): return AnyView(ChatDayLine(text: text))
        case .divider(let text): return AnyView(ChatDividerLine(text: text))
        case .msg(let row): return AnyView(row.modifier(ChatArrive(at: row.e.at, on: !row.e.mine)).animation(.easeInOut(duration: 0.3), value: row.marked))
        case .work(let e): return AnyView(ChatWorkLine(e: e))
        case .pending(let o, let wide, let stamp):
            return AnyView(ChatPendingRow(o: o, m: m, names: ChatNames(stamp: stamp, of: { [m] id in m.name(id) }), wide: wide, on: page.on, retry: { [m] in m.retry(o) }, discard: { [m] in m.discard(o) }))
        case .busy(let wide): return AnyView(ChatLiveRow(m: m, wide: wide))
        case .stuck(let b): return AnyView(ChatStuckRow(blocked: b))
        case .typing(let who): return AnyView(ChatTypingRow(names: who))
        }
    }

    @ViewBuilder private func blank(_ items: [ChatItem]) -> some View {
        if m.loading && m.entries.isEmpty && m.outbox.isEmpty {
            if m.showLoading { Dots(color: Ui.faint) }
        } else if let problem = m.problem, m.entries.isEmpty {
            Empty(Ph.warningCircle, "This chat can’t be read right now", problem) { Btn("Try again", look: .secondary) { Task { await m.load() } } }
        } else if items.isEmpty {
            VStack(spacing: 0) {
                Avatar(m.who, size: 72, group: m.group)
                Text(verbatim: m.title).type(Txt.heading).multilineTextAlignment(.center).padding(.top, 12)
                Text(m.silicon ? "Say hello." : "No messages yet.").type(Txt.small).padding(.top, 4)
            }
            .padding(24)
            .accessibilityElement(children: .combine)
        }
    }
}

/// Over the thread: the way to the newest, and what is being looked for.
private struct ChatThreadOver: View {
    var page: ChatPage
    var m: ChatModel
    var place: ThreadPlace
    var empty: Bool

    var body: some View {
        Color.clear.allowsHitTesting(false)
            .overlay(alignment: .bottomTrailing) {
                if !place.atEnd && !empty {
                    Button { page.jump.go(.spring(response: 0.4, dampingFraction: 0.9)) } label: {
                        PhIcon(Ph.arrowDown, size: ChatBox.icon, tint: Ui.secondary).frame(width: ChatBox.side, height: ChatBox.side)
                            .background(Ui.raised, in: ChatBox.shape)
                            .overlay { ChatBox.shape.strokeBorder(Ui.border, lineWidth: 1) }
                            .shadow(color: .black.opacity(0.1), radius: 7, y: 2)
                            .contentShape(ChatBox.shape)
                    }
                    .buttonStyle(PlainPress())
                    .help("Newest messages").accessibilityLabel("Newest messages")
                    .padding(.trailing, 18).padding(.bottom, 10)
                    .transition(.scale(scale: 0.6).combined(with: .opacity))
                }
            }
            .animation(.snappy(duration: 0.2), value: place.atEnd)
            .overlay(alignment: .top) {
                if m.reaching {
                    Text("Finding it…").type(Txt.small.color(Ui.secondary)).padding(.horizontal, 14).padding(.vertical, 7)
                        .background(Ui.raised, in: Shapes.avatar).overlay { Shapes.avatar.strokeBorder(Ui.border, lineWidth: 1) }
                        .padding(.top, 10).transition(.opacity)
                }
            }
            .animation(.snappy(duration: 0.2), value: m.reaching)
            // Near its top, with more of the chat before it: the page before is fetched, and the
            // next one if that still leaves the top near.
            .task(id: ChatOlderAsk(near: place.nearTop && m.hasOlder, from: m.older, again: m.olderTry)) {
                guard place.nearTop, m.hasOlder else { return }
                try? await Task.sleep(nanoseconds: 200_000_000)
                if !Task.isCancelled, place.nearTop { await m.loadOlder() }
            }
            // What the carbon sends is always seen.
            .onChange(of: m.outbox.count) { old, new in if new > old { page.jump.go(ChatJump.glide) } }
    }
}

/// The top of a chat: who it is with and how they are, and what can be done.
struct ChatBar: View {
    var page: ChatPage
    var m: ChatModel
    /// There is room for the panels beside the messages, so they need no button.
    var fits = true

    /// What it is doing for whoever it works for, while it isn't answering here.
    private var does: String? { m.live == nil && m.typing.isEmpty ? AtWork.shared.doing(m.handle, m.state)?.say : nil }

    private var subtitle: String? {
        if m.live != nil { return "Working…" }
        if !m.typing.isEmpty { return "typing…" }
        if m.silicon { return does ?? m.state.map(ChatBar.state) }
        if m.group, let n = m.info?.members.filter({ !$0.pending && !$0.deleted }).count { return n == 1 ? "1 person" : "\(n) people" }
        return nil
    }

    static func state(_ s: String) -> String {
        switch s {
        case "running": return "Active"
        case "starting": return "Starting…"
        case "paused": return "Paused"
        case "stopped": return "Stopped"
        case "crashed", "error", "failed": return "Stopped working"
        default: return s.prefix(1).uppercased() + s.dropFirst()
        }
    }

    var body: some View {
        let f = Beetle.repo.features, s = m.standard
        let added = s.buttons("header").filter { a in !fits || a.opens.flatMap { s.now.panel($0) }?.place != "sidebar" }
        HStack(spacing: 2) {
            Button { page.beside(.info) } label: {
                HStack(spacing: 10) {
                    if !s.hides("avatar") { Avatar(m.who, size: 30, group: m.group) }
                    VStack(alignment: .leading, spacing: 0) {
                        Text(verbatim: m.title).type(Txt.label.weight(600)).lineLimit(1)
                        if let subtitle, !s.hides("status") {
                            HStack(spacing: 5) {
                                if does != nil { StateDot(state: m.state, handle: m.handle, size: 7) }
                                Text(verbatim: subtitle).type(Txt.tiny.color(m.live != nil ? Ui.accentStrong : Ui.textMuted)).lineLimit(1).contentTransition(.opacity)
                            }
                        }
                    }
                    .animation(.easeOut(duration: 0.2), value: subtitle)
                }
                .padding(.leading, 6).padding(.trailing, 10).padding(.vertical, 4)
            }
            .buttonStyle(RowPress(radius: 10))
            .accessibilityLabel(subtitle.map { "\(m.title), \($0)" } ?? m.title).accessibilityHint("Shows details")
            Spacer(minLength: 8)
            if page.replying {
                Button { page.stop() } label: {
                    HStack(spacing: 6) {
                        RoundedRectangle(cornerRadius: 2.5, style: .continuous).fill(Ui.danger).frame(width: 10, height: 10)
                        Text("Stop").type(Txt.small.color(Ui.ink).weight(500))
                    }
                    .padding(.horizontal, 10).frame(height: 28)
                }
                .buttonStyle(RoundPress(background: Ui.muted)).help("Stop the reply (⌘.)").padding(.trailing, 4)
                .transition(.opacity)
            }
            StandardButtons(list: added, fits: 4, press: { page.press($0) })
            if page.canCall, !s.hides("call") {
                IconBtn(Ph.phone, "Call", tint: Ui.secondary) { page.call() }
                if page.canVideo { IconBtn(Ph.videoCamera, "Video call", tint: Ui.secondary) { page.call(video: true) } }
            }
            if f.search { IconBtn(Ph.magnifyingGlass, "Search in this chat", tint: Ui.secondary) { page.beside(.search) } }
            IconBtn(Ph.sidebarSimple, "Details", tint: Beetle.nav.beside != nil ? Ui.accentStrong : Ui.secondary) { page.beside(Beetle.nav.beside ?? .info) }
                .scaleEffect(x: -1)
        }
        .padding(.leading, Beetle.nav.sidebar ? 10 : 84).padding(.trailing, 12)
        .frame(height: Bar.height)
        .background(WindowDrag())
        .overlay(alignment: .bottom) { Ui.borderSubtle.frame(height: 1) }
        .animation(.easeOut(duration: 0.2), value: page.replying)
    }
}
