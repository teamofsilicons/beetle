import SwiftUI

/// The composer's text box, for whoever wants to write in it.
@MainActor
final class ChatFocus {
    fileprivate weak var view: ChatTextView?
    private var wanted = false

    var focused: Bool { view.map { $0.window?.firstResponder === $0 } ?? false }

    func focus() {
        if let view, let w = view.window { w.makeFirstResponder(view) } else { wanted = true }
    }

    func blur() { wanted = false; if focused { view?.window?.makeFirstResponder(nil) } }

    fileprivate func arrived() {
        guard wanted else { return }
        wanted = false
        DispatchQueue.main.async { [weak self] in self?.focus() }
    }
}

/// The text box itself: the system's own, so the caret, dictation, spelling and services behave as
/// everywhere else. What is pasted that is not words goes with the message.
final class ChatTextView: NSTextView {
    var onSend: () -> Void = {}
    var onEscape: () -> Bool = { false }
    var onFiles: ([URL]) -> Void = { _ in }
    var onPicture: (Data, String) -> Void = { _, _ in }
    var onWindow: () -> Void = {}
    /// Moves in the "/", "@" or ":" list; true when there is one.
    var onMove: (Int) -> Bool = { _ in false }
    /// Takes what is marked in that list; true when there is one.
    var onTake: () -> Bool = { false }
    /// The arrow up in an empty box: the last message written, to change it.
    var onLast: () -> Void = {}
    /// Whether Return sends (else ⌘Return does, and Return is a new line).
    var enterSends = true
    /// Has the box hold what the app put in it last. SwiftUI does that only once no key is waiting any more:
    /// typed on while Send was pressed, the next letters would land behind the words that have gone.
    var catchUp: () -> Void = {}

    override func keyDown(with e: NSEvent) {
        catchUp()
        guard !hasMarkedText() else { super.keyDown(with: e); return }
        let mods = e.modifierFlags.intersection([.shift, .option, .control, .command])
        switch e.keyCode {
        case 36, 76:            // Return, Enter
            if mods.isEmpty, onTake() { return }
            if mods == .command || (mods.isEmpty && enterSends) { onSend(); return }
            if mods == .shift || mods == .option || mods.isEmpty { insertNewlineIgnoringFieldEditor(nil); return }
        case 48 where mods.isEmpty || mods == .shift:
            if mods.isEmpty, onTake() { return }
            // Who goes through windows with the keyboard gets out of the box with Tab, to the plus and the rest of the row.
            if NSApp.isFullKeyboardAccessEnabled {
                if mods.isEmpty { window?.selectKeyView(following: self) } else { window?.selectKeyView(preceding: self) }
                return
            }
        case 53 where mods.isEmpty: if onEscape() { return }
        case 125 where mods.isEmpty: if onMove(1) { return }
        case 126 where mods.isEmpty:
            if onMove(-1) { return }
            if string.isEmpty { onLast(); return }
        default: break
        }
        super.keyDown(with: e)
    }

    override func cancelOperation(_ sender: Any?) { if !onEscape() { super.cancelOperation(sender) } }

    override func paste(_ sender: Any?) {
        catchUp()
        let board = NSPasteboard.general
        if let files = board.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL], !files.isEmpty { onFiles(files); return }
        if board.string(forType: .string) == nil {
            if let png = board.data(forType: .png) { onPicture(png, "png"); return }
            if let tiff = board.data(forType: .tiff), let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) { onPicture(png, "png"); return }
        }
        pasteAsPlainText(sender)
    }

    override func validateUserInterfaceItem(_ item: any NSValidatedUserInterfaceItem) -> Bool {
        if item.action == #selector(paste(_:)), NSPasteboard.general.availableType(from: [.string, .fileURL, .png, .tiff]) != nil { return true }
        return super.validateUserInterfaceItem(item)
    }

    /// Files dropped on it are the chat's to take, as anywhere else on the page: only words land here.
    override func updateDragTypeRegistration() { registerForDraggedTypes([.string]) }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        if window != nil { onWindow() }
    }
}

private struct ChatInput: NSViewRepresentable {
    var text: String
    var cursor: Int
    /// Changes when the words were put there by the app, not typed: only then are they set in the box.
    var rev: Int
    /// The same three as they are at this moment, which may be ahead of the view.
    var now: () -> (text: String, cursor: Int, rev: Int)
    var label: String
    var focus: ChatFocus
    /// The words, where the caret is, and whether some are selected or still being composed.
    var onEdit: (String, Int, Bool) -> Void
    var with: (ChatTextView) -> Void

    private static let lines: CGFloat = 10

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeNSView(context: Context) -> NSScrollView {
        let v = ChatTextView(usingTextLayoutManager: false)
        v.delegate = context.coordinator
        v.isRichText = false
        v.importsGraphics = false
        v.allowsUndo = true
        ChatBox.line.dress(v)
        // No writing assistant: its button floated over the plus, and took its clicks.
        if #available(macOS 15.0, *) { v.writingToolsBehavior = .none }
        // Nor its grey guess at the rest of a word: that is in the box as if it were being composed, so it
        // kept the ":" list closed, was in the draft, and emptying the box under it hung the text view.
        v.inlinePredictionType = .no
        v.insertionPointColor = NSColor(Ui.accent)
        v.drawsBackground = false
        v.textContainerInset = NSSize(width: 0, height: ChatBox.inset)
        v.textContainer?.lineFragmentPadding = 0
        v.textContainer?.widthTracksTextView = true
        v.isVerticallyResizable = true
        v.isHorizontallyResizable = false
        v.autoresizingMask = [.width]
        v.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude)
        // What is written to a silicon is often a command or a path: quotes and dashes stay as typed.
        v.isAutomaticQuoteSubstitutionEnabled = false
        v.isAutomaticDashSubstitutionEnabled = false
        v.isContinuousSpellCheckingEnabled = true
        v.setAccessibilityLabel(label)
        v.onWindow = { [weak focus] in focus?.arrived() }
        v.catchUp = { [weak v, weak c = context.coordinator] in if let v { c?.catchUp(v) } }
        with(v)
        let s = NSScrollView()
        s.documentView = v
        s.drawsBackground = false
        s.hasVerticalScroller = true
        s.scrollerStyle = .overlay
        s.autohidesScrollers = true
        s.verticalScrollElasticity = .none
        focus.view = v
        return s
    }

    func updateNSView(_ s: NSScrollView, context: Context) {
        guard let v = s.documentView as? ChatTextView else { return }
        let c = context.coordinator
        c.parent = self
        with(v)
        focus.view = v
        c.put(text, cursor, rev, in: v)
    }

    func sizeThatFits(_ proposal: ProposedViewSize, nsView s: NSScrollView, context: Context) -> CGSize? {
        guard let v = s.documentView as? NSTextView else { return nil }
        let width = max(40, proposal.width ?? 240), line = ChatBox.line
        return CGSize(width: width, height: min(line.tall(v.string, width: width), line.height * Self.lines) + ChatBox.inset * 2)
    }

    @MainActor
    final class Coordinator: NSObject, NSTextViewDelegate {
        var parent: ChatInput
        var updating = false
        var rev = -1  // Apply the restored draft and its caret together on the first update.
        init(_ p: ChatInput) { parent = p }

        /// Words from the app, once each.
        func put(_ text: String, _ cursor: Int, _ rev: Int, in v: NSTextView) {
            guard self.rev != rev else { return }
            self.rev = rev
            updating = true
            defer { updating = false }
            if v.string != text { write(text, in: v) }
            let at = NSRange(location: min(max(0, cursor), (text as NSString).length), length: 0)
            if v.selectedRange() != at { v.setSelectedRange(at) }
            v.scrollRangeToVisible(at)
        }

        /// ⌘Z here is about this box alone. Sent (or its draft put back), there is nothing to undo; what is
        /// put in while writing (an emoji, a name) is undone like something typed.
        private let undo = UndoManager()
        func undoManager(for view: NSTextView) -> UndoManager? { undo }

        private func write(_ text: String, in v: NSTextView) {
            guard !text.isEmpty, !v.string.isEmpty, !v.hasMarkedText(), let words = v.textStorage else {
                v.string = text
                v.typingAttributes = ChatBox.line.attributes
                undo.removeAllActions()
                return
            }
            let (place, new) = v.string.changed(to: text)
            v.breakUndoCoalescing()
            guard v.shouldChangeText(in: place, replacementString: new) else { return }
            words.replaceCharacters(in: place, with: NSAttributedString(string: new, attributes: ChatBox.line.attributes))
            v.didChangeText()
            v.breakUndoCoalescing()
        }

        func catchUp(_ v: NSTextView) {
            let now = parent.now()
            put(now.text, now.cursor, now.rev, in: v)
        }

        /// ":smi", "@ana" and "/gif" are no words of a language: nothing is made of them but what is picked.
        func textView(_ v: NSTextView, willCheckTextIn range: NSRange, options: [NSSpellChecker.OptionKey: Any], types: UnsafeMutablePointer<NSTextCheckingTypes>) -> [NSSpellChecker.OptionKey: Any] {
            let words = v.string as NSString
            if ChatEmojiWord.special(words.substring(to: min(v.selectedRange().location, words.length))) {
                types.pointee &= ~(NSTextCheckingResult.CheckingType.correction.rawValue | NSTextCheckingResult.CheckingType.spelling.rawValue | NSTextCheckingResult.CheckingType.replacement.rawValue)
            }
            return options
        }

        func textDidChange(_ n: Notification) {
            guard !updating, let v = n.object as? NSTextView else { return }
            tell(v)
        }

        private var busy = false
        private func tell(_ v: NSTextView) {
            // (Emptied, a box may forget how its next line looks.)
            if v.string.isEmpty { v.typingAttributes = ChatBox.line.attributes }
            busy = v.hasMarkedText() || v.selectedRange().length > 0
            // (What was undone isn't done again: ":smile:" taken back stays as it was written.)
            parent.onEdit(v.string, v.selectedRange().location, busy || undo.isUndoing || undo.isRedoing)
        }

        func textViewDidChangeSelection(_ n: Notification) {
            guard !updating, let v = n.object as? NSTextView else { return }
            let text = v.string, at = v.selectedRange().location
            // After the text view has settled: this is also called in the middle of its own changes.
            DispatchQueue.main.async { [weak self, weak v] in
                guard let self, let v, !self.updating, v.string == text, v.selectedRange().location == at else { return }
                if self.parent.cursor != at || self.busy != (v.hasMarkedText() || v.selectedRange().length > 0) { self.tell(v) }
            }
        }
    }
}

/// Where a message is written: what "@", "/" and ":" offer, what is being answered or edited, the files
/// that go with it, the words, and Send (or the microphone while there is nothing to send).
struct ChatComposer: View {
    @Bindable var page: ChatPage
    var m: ChatModel

    /// Which line of the "/", "@" or ":" list is marked.
    @State private var at = 0

    var body: some View {
        let recorder = page.recorder
        VStack(spacing: 0) {
            if recorder.recording {
                ChatRecordingBar(recorder: recorder, onDone: page.recorded)
                    .transition(.opacity.combined(with: .move(edge: .bottom)))
            } else {
                if let other = m.otherDraft, m.editing == nil {
                    HStack(spacing: 8) {
                        VStack(alignment: .leading, spacing: 1) {
                            Text("You wrote another draft elsewhere").type(Txt.small.color(Ui.ink).weight(500))
                            Text(verbatim: other.text.isBlank ? (other.attachments.count == 1 ? "1 file" : "\(other.attachments.count) files") : other.text).type(Txt.small).lineLimit(1)
                        }
                        Spacer(minLength: 8)
                        Btn("Keep this one", look: .ghost) { m.resolveDraft(useOther: false) }
                        Btn("Use that one", look: .secondary) { m.resolveDraft(useOther: true) }
                    }
                    .padding(.leading, 12).padding(.trailing, 6).padding(.vertical, 6)
                    .background(Ui.muted, in: Shapes.container).padding(.horizontal, 12).padding(.top, 6)
                } else if let issue = m.draftIssue, m.editing == nil {
                    HStack(spacing: 6) {
                        Text(verbatim: issue).type(Txt.tiny)
                        Button { m.retryDraft() } label: { Text("Retry").type(Txt.tiny.color(Ui.accentStrong).weight(600)) }.buttonStyle(PlainPress())
                    }
                    .padding(.top, 6)
                }
                if let e = m.editing {
                    banner("Editing", e.snippet, cancel: "Cancel (esc)") { m.endEdit() }
                } else if let r = m.reply {
                    banner("Replying to \(r.from.label)", r.text, cancel: "Cancel reply (esc)") { m.cancelReply() }
                }
                if !m.attachments.isEmpty && m.editing == nil { tray }
                box
            }
        }
        .animation(.snappy(duration: 0.22), value: m.reply)
        .animation(.snappy(duration: 0.22), value: m.editing)
        .animation(.snappy(duration: 0.22), value: recorder.recording)
        .overlay(alignment: .top) {
            // Over the thread, not pushing it: what "@", "/" or ":" offers, right above the box.
            Color.clear.frame(height: 0).overlay(alignment: .bottom) {
                if !m.suggestions.isEmpty && !recorder.recording {
                    ChatSuggestionList(m: m, at: $at).padding(.bottom, 4).transition(.opacity.combined(with: .offset(y: 8)))
                }
            }
        }
        .animation(.snappy(duration: 0.18), value: m.suggestions.isEmpty)
        .onChange(of: m.suggestions) { at = 0 }
    }

    private func banner(_ title: String, _ text: String, cancel: String, _ onCancel: @escaping () -> Void) -> some View {
        HStack(spacing: 10) {
            Capsule().fill(Ui.accent).frame(width: 2, height: 28)
            VStack(alignment: .leading, spacing: 0) {
                Text(verbatim: title).type(Txt.tiny.color(Ui.accentStrong).weight(600)).lineLimit(1)
                Text(verbatim: text.isBlank ? "Message" : text).type(Txt.small).lineLimit(1)
            }
            Spacer(minLength: 0)
            IconBtn(Ph.x, cancel, tint: Ui.textMuted, size: 26, action: onCancel)
        }
        .padding(.leading, 22).padding(.trailing, 16).padding(.top, 8)
        .transition(.opacity.combined(with: .move(edge: .bottom)))
        .accessibilityElement(children: .contain)
    }

    private var tray: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Array(m.attachments.enumerated()), id: \.offset) { _, a in
                    ChatTrayItem(a: a, up: a.ref == nil ? a.local.flatMap { m.uploads[$0] } : nil) { m.removeAttachment(a) }
                        .transition(.scale(scale: 0.8).combined(with: .opacity))
                }
            }
            .padding(.horizontal, 20).padding(.top, 8)
        }
    }

    private var canSend: Bool { !m.input.isBlank || !m.attachments.isEmpty || m.editing != nil }
    private func send() { if canSend { m.send() } }

    private var plus: some View {
        Menu {
            Button { page.files() } label: { Label { Text("File or Photo…") } icon: { ChatGlyph.image(Ph.paperclip) } }
            Button { page.sheet = .camera } label: { Label { Text("Camera…") } icon: { ChatGlyph.image(Ph.camera) } }
            if !m.guest && Access.shared.offers("briefcase") { Button { page.briefcase() } label: { Label { Text("Briefcase…") } icon: { ChatGlyph.image(Ph.briefcase) } } }
            let kinds = ChatPicker.offered(m)
            if kinds.contains(.gif) { Button { page.add(.gif) } label: { Label { Text("GIF…") } icon: { ChatGlyph.image(Ph.gif) } } }
            if kinds.contains(.sticker) { Button { page.add(.sticker) } label: { Label { Text("Sticker…") } icon: { ChatGlyph.image(Ph.sticker) } } }
            if !m.standard.hides("voice") { Button { page.record() } label: { Label { Text("Voice Note") } icon: { ChatGlyph.image(Ph.microphone) } } }
            let ms = m.models()
            if m.silicon && !m.guest && ms.names.count > 1 && !m.standard.hides("model") {
                Divider()
                Menu {
                    ForEach(ms.names, id: \.self) { n in
                        Toggle(isOn: Binding(get: { n == (m.model ?? ms.def) }, set: { _ in m.model = n })) { Text(verbatim: n == ms.def ? "\(n) (default)" : n) }
                    }
                } label: { Label { Text(verbatim: "Model: \(m.model ?? ms.def ?? "default")") } icon: { ChatGlyph.image(Ph.brain) } }
            }
        } label: {
            PhIcon(Ph.plus, size: ChatBox.icon, tint: Ui.secondary).frame(width: ChatBox.side, height: ChatBox.side).aloneInMenu()
        }
        .menuStyle(.button).buttonStyle(RoundPress(shape: ChatBox.shape)).menuIndicator(.hidden).fixedSize()
        .help("Attach").accessibilityLabel("Attach")
    }

    private var box: some View {
        HStack(alignment: .bottom, spacing: 6) {
            if m.editing == nil, !m.standard.hides("attach") { plus }
            if m.editing == nil { StandardButtons(list: m.standard.now.buttons("composer"), fits: 4, size: ChatBox.side, shape: ChatBox.shape) { page.press($0) } }
            HStack(alignment: .bottom, spacing: 4) {
                ZStack(alignment: .topLeading) {
                    if m.input.isEmpty {
                        Text(verbatim: m.editing != nil || m.group ? "Message" : "Message \(m.title)")
                            .type(Txt.bubble.color(Ui.faint)).lineLimit(1).frame(height: ChatBox.line.height).padding(.top, ChatBox.inset).allowsHitTesting(false).accessibilityHidden(true)
                    }
                    ChatInput(text: m.input, cursor: m.cursor, rev: m.inputRev, now: { (m.input, m.cursor, m.inputRev) }, label: "Message \(m.title)", focus: page.focus, onEdit: { t, c, busy in m.edited(t, cursor: c, busy: busy) }, with: wire)
                }
                if !m.standard.hides("emoji") {
                    Button { page.add() } label: { PhIcon(Ph.smiley, size: ChatBox.icon, tint: Ui.textMuted).frame(width: 26, height: 26) }
                        .buttonStyle(RoundPress(shape: Shapes.control)).padding(.bottom, 4)
                        .help(kinds).accessibilityLabel(kinds)
                }
            }
            .padding(.leading, 12).padding(.trailing, 4)
            .frame(minHeight: ChatBox.side)
            .background(Ui.muted, in: ChatBox.shape)
            // The picker opens at the field's end, also from the plus and "/gif", and where a silicon's page hides the button there.
            .overlay(alignment: .bottomTrailing) {
                Color.clear.frame(width: 26, height: 26).padding(4).allowsHitTesting(false)
                    .popover(isPresented: Binding(get: { page.pop != nil }, set: { if !$0 { page.pop = nil } }), arrowEdge: .top) { ChatPicker(page: page, m: m) }
            }
            .contentShape(Rectangle())
            .onTapGesture { page.focus.focus() }
            ZStack {
                if canSend {
                    ChatBoxButton(m.editing != nil ? Ph.check : Ph.arrowUp, m.editing != nil ? "Save" : "Send", tint: m.standard.theme.accent.map(ChatTheme.on) ?? .white,
                                  fill: m.standard.theme.accent ?? Ui.accentFill, action: send)
                    .transition(.scale(scale: 0.5).combined(with: .opacity))
                } else if !m.standard.hides("voice") {
                    ChatBoxButton(Ph.microphone, "Record a voice note") { page.record() }
                        .transition(.scale(scale: 0.5).combined(with: .opacity))
                }
            }
            .animation(.spring(response: 0.26, dampingFraction: 0.75), value: canSend)
        }
        .padding(.horizontal, 12).padding(.top, 8).padding(.bottom, 12)
    }

    /// What the button in the field opens.
    private var kinds: String { ChatPicker.offered(m).contains(.gif) ? "Emoji and GIFs" : "Emoji" }

    private func wire(_ v: ChatTextView) {
        v.enterSends = Beetle.prefs.enterSends
        v.onSend = send
        v.onEscape = { [page, m] in
            if !m.suggestions.isEmpty { m.closeSuggestions(); return true }
            return page.escape()
        }
        v.onFiles = { [m] files in files.forEach(m.attachFile) }
        v.onPicture = { [m] data, ext in
            guard let file = ChatFiles.write(data, named: "pasted-\(Int(Date().timeIntervalSince1970)).\(ext)") else { return }
            m.attach(file: file, mime: "image/\(ext)")
        }
        v.onMove = { [m] by in
            guard !m.suggestions.isEmpty else { return false }
            at = (at + by + m.suggestions.count) % m.suggestions.count
            return true
        }
        v.onTake = { [m] in
            guard m.suggestions.indices.contains(at) else { return false }
            m.pick(m.suggestions[at])
            return true
        }
        v.onLast = { [m] in
            guard m.editing == nil, m.attachments.isEmpty, let e = m.entries.last(where: { $0.mine && $0.bubbly }), ChatActs.acts(for: e, dm: Beetle.repo.features.dm).contains(.edit) else { return }
            m.startEdit(e)
        }
    }
}

/// What "@", "/" or ":" offers, right above the box: the arrow keys mark one, Return or Tab takes it.
private struct ChatSuggestionList: View {
    var m: ChatModel
    @Binding var at: Int
    /// Where the pointer was last seen: one that only rests where the list opens marks nothing.
    @State private var pointer = NSEvent.mouseLocation

    var body: some View {
        let list = m.suggestions
        ScrollViewReader { proxy in
            ScrollView {
                VStack(spacing: 0) {
                    ForEach(Array(list.enumerated()), id: \.element.id) { i, s in
                        Button { m.pick(s) } label: {
                            HStack(spacing: 10) {
                                if let who = s.who { Avatar(who, size: 24) } else if s.kind == "emoji" {
                                    if let image = s.image { RemoteImage(image, pixels: 72, fit: true) { Color.clear }.frame(width: 20, height: 20).frame(width: 24, height: 24) } else {
                                        Text(verbatim: s.id).font(.system(size: 18)).frame(width: 24, height: 24)
                                    }
                                } else { PhIcon(s.icon ?? Ph.caretRight, size: 17, tint: Ui.secondary).frame(width: 24, height: 24) }
                                Text(verbatim: s.title).type(Txt.label).lineLimit(1)
                                Text(verbatim: s.detail).type(Txt.small).lineLimit(1)
                                Spacer(minLength: 0)
                            }
                            .padding(.horizontal, 10).frame(height: 34)
                            .background(i == at ? Ui.accentSubtle : .clear, in: Squircle(8))
                        }
                        .buttonStyle(PlainPress())
                        .onContinuousHover {
                            guard case .active = $0, NSEvent.mouseLocation != pointer else { return }
                            pointer = NSEvent.mouseLocation
                            if at != i { at = i }
                        }
                        .id(s.id)
                        .accessibilityAddTraits(i == at ? .isSelected : [])
                    }
                }
                .padding(5)
            }
            .scrollBounceBehavior(.basedOnSize)
            .frame(height: min(CGFloat(list.count) * 34 + 10, 8 * 34 + 10))
            .onChange(of: at) { _, i in if list.indices.contains(i) { proxy.scrollTo(list[i].id) } }
        }
        // (On the whole list, the marked line would cast one of its own on those under it.)
        .background { Shapes.container.fill(Ui.raised).shadow(color: .black.opacity(0.12), radius: 14, y: 4) }
        .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
        .padding(.horizontal, 12)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(list.first.map { ["command": "Commands", "emoji": "Emoji"][$0.kind] ?? "People" } ?? "")
    }
}

/// One file waiting to go with the message. While it is still on its way to Beetle it says how
/// that is going: a file with the words under its name and a bar along its foot, a picture with a
/// ring and the percent over it (web/tab/tab.js renderTray, paintUpload).
private struct ChatTrayItem: View {
    var a: Attachment
    /// Its upload, while it is going.
    var up: ChatUpload?
    var onRemove: () -> Void
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        let waiting = a.ref == nil && a.gif == nil && up != nil
        let name = a.name.isBlank ? "File" : a.name
        let words = waiting ? (up?.words ?? "Starting…") : ChatActs.sizeWords(a.size)
        let part = up?.part ?? 0
        ZStack(alignment: .topTrailing) {
            Group {
                if a.kind == "image" || a.kind == "gif" {
                    Color.clear.frame(width: 64, height: 64)
                        .overlay { ChatPicture(a: a, preview: true, pixels: 200) }
                        .overlay { if waiting { ZStack { Color.black.opacity(0.18); ChatUploadRing(part: part) } } }
                        .clipShape(Shapes.control)
                } else {
                    HStack(spacing: 8) {
                        PhIcon(a.kind == "video" ? Ph.filmStrip : a.kind == "audio" ? Ph.waveform : Ph.file, size: 18, tint: Ui.secondary)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(verbatim: name).type(Txt.small.color(Ui.ink)).lineLimit(1).truncationMode(.middle)
                            if !words.isEmpty {
                                Text(verbatim: words).type(Txt.tiny.color(Ui.faint)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.8)
                            }
                        }
                    }
                    .padding(.horizontal, 12)
                    .frame(maxWidth: waiting ? 236 : 180).frame(height: 64)
                    .background(Ui.muted, in: Shapes.control)
                    .overlay(alignment: .bottomLeading) {
                        if waiting {
                            GeometryReader { g in
                                ZStack(alignment: .leading) {
                                    Ui.ink.opacity(0.09)
                                    Ui.accent.frame(width: g.size.width * part)
                                }
                            }
                            .frame(height: 3)
                            .animation(still ? nil : .linear(duration: 0.18), value: part)
                        }
                    }
                    .clipShape(Shapes.control)
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(waiting ? "\(name), uploading: \(words)" : words.isEmpty ? name : "\(name), \(words)")
            Button(action: onRemove) {
                PhIcon(Ph.x, size: 11, tint: .white).frame(width: 20, height: 20).background(Ui.plate.opacity(0.85), in: Circle())
                    .frame(width: 26, height: 26).contentShape(Rectangle())
            }
            .buttonStyle(PlainPress())
            .offset(x: 8, y: -8)
            .accessibilityLabel("\(waiting ? "Stop uploading" : "Remove") \(a.name.isBlank ? "file" : a.name)")
        }
        .padding(.top, 4).padding(.trailing, 4)
        .accessibilityElement(children: .contain)
    }
}

/// Over a picture on its way to Beetle: a ring that fills as it goes, with the percent in it; all
/// gone, it turns until Beetle has put the picture away.
struct ChatUploadRing: View {
    var part: Double
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var turn = false

    var body: some View {
        let done = part >= 1
        ZStack {
            Circle().fill(Color.black.opacity(0.62))
            Circle().strokeBorder(Color.white.opacity(0.32), lineWidth: 3.5)
            Circle().inset(by: 1.75).trim(from: 0, to: done ? 0.25 : part)
                .stroke(Color.white, style: StrokeStyle(lineWidth: 3.5, lineCap: .butt))
                .rotationEffect(.degrees(-90 + (done && turn ? 360 : 0)))
                .animation(done ? (still ? nil : .linear(duration: 0.7).repeatForever(autoreverses: false)) : (still ? nil : .linear(duration: 0.18)), value: done ? (turn ? 1 : 0) : part)
            if !done {
                Text(verbatim: "\(Int(part * 100))%").font(.system(size: 10, weight: .semibold)).monospacedDigit().foregroundStyle(.white)
            }
        }
        .frame(width: 34, height: 34)
        .onChange(of: done, initial: true) { turn = done }
    }
}

/// A voice note being recorded: how long so far, how loud, throw it away or send it.
private struct ChatRecordingBar: View {
    var recorder: ChatRecorder
    var onDone: (VoiceAction) -> Void

    var body: some View {
        HStack(spacing: 6) {
            ChatBoxButton(Ph.trash, "Throw away", tint: Ui.danger) { onDone(.discard) }
            HStack(spacing: 10) {
                Circle().fill(Ui.danger).frame(width: 8, height: 8)
                    .phaseAnimator([1.0, 0.3]) { v, o in v.opacity(o) } animation: { _ in .easeInOut(duration: 0.7) }
                TimelineView(.periodic(from: .now, by: 0.5)) { t in
                    Text(verbatim: When.duration(ms: Int(max(0, t.date.timeIntervalSince(recorder.startedAt)) * 1000)))
                        .type(Txt.label).monospacedDigit()
                }
                Canvas { ctx, size in
                    let levels = recorder.levels
                    let w: CGFloat = 3, gap: CGFloat = 2
                    let fits = Int(size.width / (w + gap))
                    let shown = levels.suffix(fits)
                    var x = size.width - CGFloat(shown.count) * (w + gap)
                    for l in shown {
                        let h = max(3, l * size.height)
                        ctx.fill(Path(roundedRect: CGRect(x: x, y: (size.height - h) / 2, width: w, height: h), cornerRadius: 1.5), with: .color(Ui.accent.opacity(0.75)))
                        x += w + gap
                    }
                }
                .frame(height: 22).frame(maxWidth: .infinity)
                .accessibilityHidden(true)
            }
            .padding(.horizontal, 12).frame(height: ChatBox.side).background(Ui.muted, in: ChatBox.shape)
            ChatBoxButton(Ph.stop, "Stop and save voice note as draft") { onDone(.save) }
            ChatBoxButton(Ph.arrowUp, "Send voice note", tint: .white, fill: Ui.accentFill) { onDone(.send) }.keyboardShortcut(.defaultAction)
        }
        .padding(.horizontal, 12).padding(.top, 8).padding(.bottom, 12)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Recording")
    }
}
