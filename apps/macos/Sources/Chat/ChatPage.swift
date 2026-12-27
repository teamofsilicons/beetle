import SwiftUI
import UniformTypeIdentifiers

/// What the chat page is doing beyond its thread: what is picked, what is open over it, a voice
/// note being recorded. One at a time, for the chat in the window; the menus act on it.
@MainActor
@Observable
final class ChatPage {
    private static var held: ChatPage?

    static func of(_ key: String) -> ChatPage {
        let model = ChatModel.of(key)
        if let held, held.model === model { return held }
        let p = ChatPage(model)
        held = p
        return p
    }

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

    private init(_ m: ChatModel) { model = m }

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
            if p.place == "sidebar" { withAnimation(.snappy(duration: 0.25)) { panels.toggle() } } else { sheet = .panel(id) }
        case .sends(let words): model.say(words)
        case .link(let u): Open.link(u)
        case .closes: if case .panel = sheet { sheet = nil }
        }
    }

    func beside(_ b: Beside) { withAnimation(.snappy(duration: 0.25)) { Beetle.nav.beside = Beetle.nav.beside == b ? nil : b } }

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
        if Beetle.nav.beside != nil { withAnimation(.snappy(duration: 0.25)) { Beetle.nav.beside = nil }; return true }
        return false
    }

    /// Opens the picker at this kind, or where it was left.
    func add(_ asked: ChatKind? = nil, _ words: String = "") {
        guard let k = ChatKind.opening(asked, left: UserDefaults.standard.string(forKey: ChatPicker.left) ?? "", of: ChatPicker.offered(model)) else { return }
        pop = k == .gif ? .gifs(words) : ChatPop(k)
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

/// What the picker at the composer is open at.
enum ChatPop: Hashable {
    case gifs(String), stickers, emoji

    init(_ k: ChatKind) { switch k { case .emoji: self = .emoji; case .gif: self = .gifs(""); case .sticker: self = .stickers } }
    var kind: ChatKind { switch self { case .emoji: return .emoji; case .gifs: return .gif; case .stickers: return .sticker } }
}

/// What the plus beside the composer offers.
enum VoiceAction { case discard, save, send }

/// One chat: its bar, its thread, where a message is written, and the column beside it.
struct ChatScreen: View {
    var key: String

    var body: some View {
        let page = ChatPage.of(key)
        ChatView(page: page, m: page.model).id(ObjectIdentifier(page))
    }
}

/// What the thread draws, oldest first: days, messages, sends on their way, work, and who is busy.
enum ChatItem: Identifiable {
    case day(String, String)
    case divider(String, String)
    case msg(String, Entry, first: Bool, last: Bool, receipt: String?)
    case work(Entry)
    case pending(Outgoing)
    case busy
    /// The silicon can't think: said where "Thinking…" would be.
    case stuck(Blocked)
    case typing([String])

    var id: String {
        switch self {
        case .day(let id, _), .divider(let id, _): return id
        case .msg(let id, _, _, _, _): return id
        case .work(let e): return "w-\(e.id)"
        case .pending(let o): return "o-\(o.nonce)"
        case .busy: return "live"
        case .stuck: return "stuck"
        case .typing: return "typing"
        }
    }

    private static func sameRun(_ a: Entry, _ b: Entry) -> Bool {
        a.role == b.role && (a.from?.id ?? "") == (b.from?.id ?? "") && When.sameDay(a.at, b.at) && When.minutesApart(a.at, b.at) < 5
    }

    /// A message's row. A send keeps its place in the list when Beetle has it: the same row, no longer on its way.
    static func rowId(_ e: Entry) -> String { e.mine ? e.nonce.map { "o-\($0)" } ?? e.id : e.id }

    @MainActor
    static func build(_ m: ChatModel) -> [ChatItem] {
        var out: [ChatItem] = []
        // A silicon that can't think says so in one line: the turns that failed for it are not each drawn too.
        let over = m.silicon ? ChatStuck.over(m.entries, sending: m.outbox.contains { !$0.failed }, blocked: m.blocked, live: m.live != nil) : nil
        let list = m.entries.filter { e in
            if let over, over.contains(e.id) { return false }
            return e.bubbly || e.role == "divider" || (e.role == "silicon" && (!e.steps.isEmpty || e.errorText != nil))
        }
        let lastMine = list.last { $0.mine && $0.bubbly }?.id
        var prevAt: String?
        var used = Set<String>()
        out.reserveCapacity(list.count + 8)
        for (i, e) in list.enumerated() {
            if prevAt == nil || !When.sameDay(prevAt, e.at) { out.append(.day("day-\(e.id)", When.dayLine(e.at))) }
            prevAt = e.at ?? prevAt
            if e.role == "divider" { out.append(.divider("dv-\(e.id)", e.text.isBlank ? "New session" : e.text)); continue }
            if !e.bubbly { out.append(.work(e)); continue }
            let before = i > 0 && list[i - 1].bubbly ? list[i - 1] : nil
            let after = i + 1 < list.count && list[i + 1].bubbly ? list[i + 1] : nil
            var receipt: String?
            if e.id == lastMine {
                switch e.status { case "read": receipt = "Read"; case "delivered": receipt = "Delivered"; case "sent": receipt = "Sent"; default: break }
            }
            var id = rowId(e)
            if !used.insert(id).inserted { id = e.id; used.insert(id) }
            out.append(.msg(id, e, first: before.map { !sameRun($0, e) } ?? true, last: after.map { !sameRun(e, $0) } ?? true, receipt: receipt))
        }
        for o in m.outbox where !used.contains("o-\(o.nonce)") { out.append(.pending(o)) }
        if m.live != nil { out.append(.busy) } else if over != nil, let b = m.blocked { out.append(.stuck(b)) }
        let typers = m.typing.shown(silicon: m.silicon, working: m.live != nil)
        if !typers.isEmpty { out.append(.typing(typers)) }
        return out
    }
}

struct ChatView: View {
    @Bindable var page: ChatPage
    var m: ChatModel

    private let nav = Beetle.nav
    @State private var atBottom = true
    @State private var nearTop = false
    @State private var positioned = false
    @State private var dropping = false

    /// The messages and the composer keep to a readable column on a wide window.
    private static let most: CGFloat = 820
    static let beside: CGFloat = 310

    private var features: Features { Beetle.repo.features }

    private var whole: some View {
        GeometryReader { room in
            // With no room for both, the column comes over the thread instead of beside it.
            let narrow = room.size.width < 620
            // What its silicon keeps beside the messages: there while the messages keep their room.
            let kept = m.standard.now.panels.contains { $0.place == "sidebar" }
            let fits = room.size.width - (nav.beside != nil && !narrow ? Self.beside : 0) >= 760
            HStack(spacing: 0) {
                VStack(spacing: 0) {
                    ChatBar(page: page, m: m, fits: fits)
                    StandardBanners(s: m.standard, run: page.does)
                    chat
                }
                .overlay(alignment: .trailing) {
                    if kept && !fits && page.panels { StandardSidebar(s: m.standard, by: { m.name($0)?.label }, run: page.does).padding(.top, Bar.height).shadow(color: .black.opacity(0.14), radius: 18).transition(.move(edge: .trailing)) }
                }
                if kept && fits { StandardSidebar(s: m.standard, by: { m.name($0)?.label }, run: page.does).transition(.move(edge: .trailing)) }
                if nav.beside != nil && !narrow { side.transition(.move(edge: .trailing)) }
            }
            .overlay(alignment: .trailing) { if nav.beside != nil && narrow { side.shadow(color: .black.opacity(0.14), radius: 18).transition(.move(edge: .trailing)) } }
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
        .onChange(of: m.offerNotifications, initial: true) { _, offer in if offer && page.sheet == nil { page.sheet = .notify } }
        .onChange(of: Beetle.foreground) { _, now in if now { m.resumed() } }
        .onChange(of: nav.writing) { page.focus.focus() }
        .onChange(of: m.gone) { _, gone in if gone { nav.closeAll(of: m.key) } }
        .onChange(of: m.goal, initial: true) { _, goal in
            guard let goal else { return }
            m.goal = nil
            Task { await go(to: goal) }
        }
        .task(id: "\(m.entries.first?.id ?? "")|\(m.entries.last?.id ?? "")|\(m.pins.first?.id ?? "")") { m.nameMentions() }
        .task(id: page.canCall) { if page.canCall { await Beetle.calls.askVideo(m.key) } }
        .onAppear(perform: appeared)
        .onDisappear {
            page.recorded(.save)
            ChatPlayer.shared.stop()
            m.onCommand = nil
            m.stop()
        }
        .onExitCommand { _ = page.escape() }
        // Handoff: the chat goes on in a browser near by, or in Beetle there.
        .userActivity(Links.chatActivity) { a in
            a.title = m.title
            a.webpageURL = Links.web(m.key)
            a.isEligibleForHandoff = a.webpageURL != nil
        }
    }

    private var side: some View {
        ChatBeside(page: page, m: m).frame(width: Self.beside)
            .overlay(alignment: .leading) { Ui.border.frame(width: 1) }
    }

    @ViewBuilder private var chat: some View {
        let items = ChatItem.build(m)
        if features.pins, !m.pins.isEmpty {
            ChatPinsBar(pins: m.pins, goTo: { m.goal = ChatGoal(id: $0.id, entry: $0) }, all: { page.beside(.pins) }, unpin: { m.pin($0, false) })
                .transition(.move(edge: .top).combined(with: .opacity))
        }
        GeometryReader { room in thread(items, room: room.size) }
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
        let picked = m.entries.filter { page.sel.contains($0.id) }
        VStack(spacing: 0) {
            if m.asked && page.sel.isEmpty && !page.recorder.recording {
                ChatAskedBar(name: m.title, busy: m.answering, onRemove: { m.removeChat() }, onKeep: { m.keepChat() })
                    .transition(.opacity.combined(with: .move(edge: .bottom)))
            }
            if !page.sel.isEmpty && !page.recorder.recording {
                ChatSelectBar(
                    count: picked.count, acts: ChatActs.picked(picked, dm: features.dm),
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
        .frame(maxWidth: Self.most)
        .frame(maxWidth: .infinity)
        .animation(.snappy(duration: 0.25), value: m.asked)
    }

    // ---------- the thread ----------

    /// What every row of the thread is drawn with, worked out once.
    private struct Dressed {
        var names: ChatNames, silicon: Who?, wide: CGFloat, quiet: Bool, dm: Bool, pins: Bool, sel: Set<String>, on: ChatHandlers
    }

    @ViewBuilder private func row(_ item: ChatItem, _ d: Dressed) -> some View {
        switch item {
        case .day(_, let text): ChatDayLine(text: text)
        case .divider(_, let text): ChatDividerLine(text: text)
        case .msg(_, let e, let first, let last, let receipt):
            ChatMessageRow(
                e: e, first: first, last: last, group: m.group, silicon: d.silicon, names: d.names, receipt: receipt,
                selecting: !d.sel.isEmpty, picked: d.sel.contains(e.id), acts: ChatActs.acts(for: e, dm: d.dm, pins: d.pins), wide: d.wide, on: d.on, marked: page.flash == e.id
            )
            .equatable()
            .modifier(ChatArrive(at: e.at, on: !e.mine))
        case .work(let e): if !d.quiet || e.errorText != nil { ChatWorkLine(e: e) }
        case .pending(let o): ChatPendingRow(o: o, m: m, names: d.names, wide: d.wide, on: d.on, retry: { m.retry(o) }, discard: { withAnimation(.snappy(duration: 0.22)) { m.discard(o) } })
        case .busy: ChatLiveRow(m: m, wide: d.wide)
        case .stuck(let b): ChatStuckRow(blocked: b).transition(.opacity)
        case .typing(let who): ChatTypingRow(names: who)
        }
    }

    private func thread(_ items: [ChatItem], room: CGSize) -> some View {
        let col = min(room.width, Self.most)
        // The hover buttons beside a bubble need their room.
        let wide = max(200, min(560, col * 0.74 - 40))
        let names = ChatNames(stamp: ((m.info?.members.count ?? 0) &* 31 &+ Beetle.repo.items.count) &* 31 &+ Mentions.shared.stamp, of: { [m] id in m.name(id) })
        let siliconWho = m.silicon ? m.who : nil
        // It may have asked that how it works is not shown; what went wrong always is.
        let quiet = m.standard.hides("activity")
        let dressed = Dressed(names: names, silicon: siliconWho, wide: wide, quiet: quiet, dm: features.dm, pins: features.pins, sel: page.sel, on: page.on)
        return ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 0) {
                    if m.hasOlder { ZStack { if m.loadingOlder { Dots(color: Ui.faint, dot: 4).accessibilityLabel("Loading earlier messages") } }.frame(maxWidth: .infinity).frame(height: 28) }
                    ForEach(items) { item in
                        row(item, dressed)
                    }
                    Color.clear.frame(height: 6).id("end")
                }
                .padding(.horizontal, 20).padding(.top, 10)
                .frame(maxWidth: Self.most)
                .frame(maxWidth: .infinity, minHeight: room.height, alignment: .bottom)
                .animation(.easeInOut(duration: 0.3), value: page.flash)
            }
            // While the newest is in sight it stays in sight, and `jump` takes the thread to its end.
            .modifier(ChatFollow(atBottom: $atBottom, nearTop: $nearTop, jump: page.jump, room: room.height, calm: { [m] in m.live?.text.isEmpty ?? true },
                                 toEnd: { proxy.scrollTo("end", anchor: .bottom) }, toRow: { proxy.scrollTo($0, anchor: .center) }))
            .onChange(of: items.isEmpty, initial: true) { _, empty in
                guard !empty, !positioned else { return }
                positioned = true
                DispatchQueue.main.async { page.jump.go() }
            }
            // Near its top, with more of the chat before it: the page before is fetched, and the
            // next one if that still leaves the top near.
            .task(id: ChatOlderAsk(near: nearTop && m.hasOlder, from: m.older, again: m.olderTry)) {
                guard nearTop, m.hasOlder else { return }
                try? await Task.sleep(nanoseconds: 200_000_000)
                if !Task.isCancelled, nearTop { await m.loadOlder() }
            }
            // What the carbon sends is always seen.
            .onChange(of: m.outbox.count) { old, new in
                guard new > old else { return }
                DispatchQueue.main.async { page.jump.go(ChatJump.glide) }
            }
            .overlay { blank(items) }
            .overlay(alignment: .bottomTrailing) {
                if !atBottom && !items.isEmpty {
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
            .animation(.snappy(duration: 0.2), value: atBottom)
            .overlay(alignment: .top) {
                if m.reaching {
                    Text("Finding it…").type(Txt.small.color(Ui.secondary)).padding(.horizontal, 14).padding(.vertical, 7)
                        .background(Ui.raised, in: Shapes.avatar).overlay { Shapes.avatar.strokeBorder(Ui.border, lineWidth: 1) }
                        .padding(.top, 10).transition(.opacity)
                }
            }
            .animation(.snappy(duration: 0.2), value: m.reaching)
        }
    }

    @ViewBuilder private func blank(_ items: [ChatItem]) -> some View {
        if m.loading && m.entries.isEmpty && m.outbox.isEmpty {
            Dots(color: Ui.faint)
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

    /// Goes to one message: read back to when it is further up than what is held, and shown on its
    /// own when that is too far.
    private func go(to goal: ChatGoal) async {
        for _ in 0..<30 where !positioned { try? await Task.sleep(nanoseconds: 50_000_000) }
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

    private func appeared() {
        let on = page.on
        on.act = { [page] act, e in page.act(act, e) }
        on.share = { a in Task { await ChatShareItem.save(a) } }
        let look: (Attachment) -> Void = { [m] a in
            let all = m.entries.flatMap(\.attachments).filter { ["image", "video", "gif", "file"].contains($0.kind) }
            Glance.shared.show(a, among: all)
        }
        on.open = look
        on.look = look
        on.react = { [m] e, r in m.react(e, r) }
        on.goTo = { [m] id in m.goal = ChatGoal(id: id) }
        on.pick = { [page] e in if page.sel.contains(e.id) { page.sel.remove(e.id) } else { page.sel.insert(e.id) } }
        on.extras = { [page, m] e in m.standard.now.buttons("message").map { a in ChatExtra(id: a.id, title: a.label) { page.press(a, on: e) } } }
        m.onCommand = { [page] cmd, words in page.run(cmd, words) }
        m.opened()
        m.start()
        page.focus.focus()
    }
}

/// What asking for the page before depends on: asked again when any of it changes.
private struct ChatOlderAsk: Hashable {
    var near: Bool
    var from: String?
    var again: Int
}

/// The top of a chat: who it is with and how they are, and what can be done.
struct ChatBar: View {
    var page: ChatPage
    var m: ChatModel
    /// There is room for the panels beside the messages, so they need no button.
    var fits = true

    /// What it is doing for whoever it works for, while it isn't answering here.
    private var does: String? { m.live == nil && m.typing.isEmpty ? Beetle.repo.doing(m.handle, state: m.state) : nil }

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
        let added = s.now.buttons("header").filter { a in !fits || a.opens.flatMap { s.now.panel($0) }?.place != "sidebar" }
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
            StandardButtons(list: added, fits: 4) { page.press($0) }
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

/// A message that came this very moment rises into place; everything else is simply there.
private struct ChatArrive: ViewModifier {
    var at: String?
    var on: Bool
    @State private var shown = false
    @State private var fresh = false

    func body(content: Content) -> some View {
        content
            .opacity(shown || !fresh ? 1 : 0)
            .offset(y: shown || !fresh ? 0 : 14)
            .scaleEffect(shown || !fresh ? 1 : 0.94, anchor: .bottomLeading)
            .onAppear {
                guard on, !fresh, let date = When.parse(at), abs(Date().timeIntervalSince(date)) < 2.5 else { return }
                fresh = true
                withAnimation(.spring(response: 0.36, dampingFraction: 0.76)) { shown = true }
            }
    }
}
