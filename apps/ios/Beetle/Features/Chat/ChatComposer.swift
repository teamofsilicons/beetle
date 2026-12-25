import SwiftUI
import PhotosUI
import UniformTypeIdentifiers

/// What the plus beside the composer offers.
enum VoiceAction { case discard, save, send }

enum ChatPlus { case photos, camera, video, file, briefcase, gif, sticker, draw, voice, model }

/// The composer's text box, for whoever wants the keyboard up or down.
@MainActor
final class ChatFocus {
    fileprivate(set) weak var view: UITextView?
    private var wanted = false

    var focused: Bool { view?.isFirstResponder == true }

    func focus() {
        if let view, view.window != nil { view.becomeFirstResponder() } else { wanted = true }
    }

    func blur() { wanted = false; view?.resignFirstResponder() }

    fileprivate func arrived() {
        guard wanted else { return }
        wanted = false
        DispatchQueue.main.async { [weak self] in self?.view?.becomeFirstResponder() }
    }
}

/// The text box itself: the system's own, so the caret, selection, dictation, the keyboard's
/// suggestions and pasting all behave as everywhere else. A picture pasted goes with the message.
final class ChatTextView: UITextView {
    var onImage: ((UIImage) -> Void)?
    var onWindow: (() -> Void)?
    /// A key of a real keyboard: Return sends (Shift-Return is a new line), Cmd-Return always sends,
    /// Esc lets go of what is being answered or edited. The keyboard on the glass sends none of these.
    var onSend: (() -> Void)?
    var onEscape: (() -> Bool)?
    /// The list over the box is asked first: arrows, Return, Tab and Esc are its while it is open.
    var onList: ((ChatListKey) -> Bool)?
    /// When a real key was last pressed.
    fileprivate(set) var pressedAt = Date.distantPast

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        if presses.first?.key != nil { pressedAt = Date() }
        if let key = presses.first?.key, markedTextRange == nil {
            let mods = key.modifierFlags.intersection([.shift, .alternate, .control, .command])
            if let k = ChatListKey(key.keyCode, mods), onList?(k) == true { return }
            if key.keyCode == .keyboardReturnOrEnter || key.keyCode == .keypadEnter {
                if mods.isEmpty || mods == .command { onSend?(); return }
            } else if key.keyCode == .keyboardEscape, mods.isEmpty, onEscape?() == true {
                return
            }
        }
        super.pressesBegan(presses, with: event)
    }

    /// Taller than this, its words scroll.
    var most = CGFloat.infinity
    private var sized = CGSize.zero

    /// Whether the words scroll, for the width it has. (Not decided where SwiftUI asks for its size: it asks
    /// for widths it won't give, too, and the last of those was what counted.)
    func settle() {
        guard bounds.width > 0 else { return }
        let scrolls = sizeThatFits(CGSize(width: bounds.width, height: .greatestFiniteMagnitude)).height > most + 0.5
        if isScrollEnabled != scrolls { isScrollEnabled = scrolls }
        if scrolls { follow() } else if contentOffset != .zero { contentOffset = .zero }
    }

    /// The caret's line in sight, with the room under it.
    private func follow() {
        layoutIfNeeded()
        guard let end = selectedTextRange?.end else { return }
        let most = max(0, contentSize.height - bounds.height), at = caretRect(for: end)
        guard at.height > 0, at.maxY.isFinite else { return }
        var y = min(max(0, contentOffset.y), most)
        if at.maxY + textContainerInset.bottom > y + bounds.height { y = at.maxY + textContainerInset.bottom - bounds.height }
        if at.minY - textContainerInset.top < y { y = at.minY - textContainerInset.top }
        y = min(max(0, y), most)
        if abs(y - contentOffset.y) > 0.5 { contentOffset.y = y }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard bounds.size != sized else { return }
        sized = bounds.size
        settle()
    }

    override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
        if action == #selector(paste(_:)), UIPasteboard.general.hasImages { return true }
        return super.canPerformAction(action, withSender: sender)
    }

    override func paste(_ sender: Any?) {
        let board = UIPasteboard.general
        if board.hasImages, !board.hasStrings, let image = board.image { onImage?(image); return }
        super.paste(sender)
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window != nil { onWindow?() }
    }
}

struct ChatInput: UIViewRepresentable {
    /// What an edit was: the words, where the caret is, whether a word is still being composed (Japanese,
    /// Chinese) or some are selected, and whether it came from a real keyboard.
    struct Edit { var text: String; var cursor: Int; var composing = false; var keys = false }

    var text: String
    var cursor: Int
    /// Changes when the words were put there by the app, not typed: only then are they set in the box.
    var rev: Int
    /// Read where the box is drawn, so it is drawn again when the reader's text size changes.
    var line = ChatLine()
    var lines: CGFloat = 6
    var focus: ChatFocus
    var onEdit: (Edit) -> Void
    var onImage: (UIImage) -> Void = { _ in }
    var onSend: () -> Void
    var onEscape: () -> Bool = { false }
    var onList: (ChatListKey) -> Bool = { _ in false }
    /// The words, the caret and `rev` as they are at this moment, not as they were when this was drawn.
    var now: (() -> (text: String, cursor: Int, rev: Int))?

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    /// The box, empty.
    static func make(_ line: ChatLine) -> ChatTextView {
        let v = ChatTextView()
        v.font = line.font
        v.textColor = line.ink
        v.typingAttributes = line.attributes
        v.tintColor = UIColor(Ui.accent)
        v.backgroundColor = .clear
        v.textContainer.lineFragmentPadding = 0
        v.isScrollEnabled = false
        v.showsVerticalScrollIndicator = false
        v.autocapitalizationType = .sentences
        // The box is for the carbon's own words: no writing assistant over it. Spelling and dictation stay.
        if #available(iOS 18.0, *) { v.writingToolsBehavior = .none }
        v.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        inset(v, line)
        return v
    }

    /// One line of it is as tall as the row.
    static func inset(_ v: UITextView, _ line: ChatLine) {
        let over = (ChatBox.side(line) - line.height) / 2
        v.textContainerInset = UIEdgeInsets(top: over - line.lift, left: 0, bottom: over + line.lift, right: 0)
    }

    private static func most(_ v: UITextView, _ line: ChatLine, _ lines: CGFloat) -> CGFloat { line.height * lines + v.textContainerInset.top + v.textContainerInset.bottom }

    /// How tall it is for what is written.
    static func tall(_ v: UITextView, width: CGFloat, line: ChatLine, lines: CGFloat) -> CGFloat {
        min(v.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height, most(v, line, lines))
    }

    func makeUIView(context: Context) -> UITextView {
        let v = Self.make(line)
        context.coordinator.line = line
        v.delegate = context.coordinator
        v.onImage = { [weak c = context.coordinator] img in c?.parent.onImage(img) }
        v.onWindow = { [weak focus] in focus?.arrived() }
        v.onSend = { [weak c = context.coordinator, weak v] in c?.parent.onSend(); if let v { c?.take(v) } }
        v.onEscape = { [weak c = context.coordinator, weak v] in let mine = c?.parent.onEscape() ?? false; if let v { c?.take(v) }; return mine }
        v.onList = { [weak c = context.coordinator, weak v] k in let mine = c?.parent.onList(k) ?? false; if let v { c?.take(v) }; return mine }
        v.accessibilityLabel = "Message"
        focus.view = v
        return v
    }

    func updateUIView(_ v: UITextView, context: Context) {
        let c = context.coordinator
        c.parent = self
        if c.line != line {
            c.line = line
            Self.inset(v, line)
            c.updating = true
            line.dress(v)
            c.updating = false
        }
        (v as? ChatTextView)?.most = Self.most(v, line, lines)
        if c.rev != rev { c.put(text, cursor, rev, in: v) }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView v: UITextView, context: Context) -> CGSize? {
        let width = max(40, proposal.width ?? 240)
        return CGSize(width: width, height: Self.tall(v, width: width, line: line, lines: lines))
    }

    final class Coordinator: NSObject, UITextViewDelegate {
        var parent: ChatInput
        var updating = false
        var rev = -1  // Apply the restored draft and its caret together on the first update.
        var line: ChatLine?
        init(_ p: ChatInput) { parent = p }

        /// Words the app put there go in the box: sent and emptied, an emoji in place of ":smile:".
        func put(_ text: String, _ cursor: Int, _ rev: Int, in v: UITextView) {
            self.rev = rev
            updating = true
            defer { updating = false; (v as? ChatTextView)?.settle() }
            if v.text != text {
                parent.line.put(text, in: v)
                // Keys still on their way land in the box as it is set (typed on while Send was pressed): the
                // chat is told of them, as of any typing, and the caret goes behind them.
                if v.text != text {
                    let after = max(0, (text as NSString).length - cursor)
                    DispatchQueue.main.async { [weak self, weak v] in
                        guard let self, let v, v.text != self.parent.now?().text ?? self.parent.text else { return }
                        v.selectedRange = NSRange(location: max(0, (v.text as NSString).length - after), length: 0)
                        self.parent.onEdit(Edit(text: v.text ?? "", cursor: v.selectedRange.location))
                    }
                    return
                }
            }
            let at = NSRange(location: min(max(0, cursor), (text as NSString).length), length: 0)
            if v.selectedRange != at { v.selectedRange = at }
        }

        /// At once, not when the box is next drawn: a letter typed before that would bring back the words
        /// that were just sent or replaced.
        func take(_ v: UITextView) {
            guard let now = parent.now?(), now.rev != rev else { return }
            put(now.text, now.cursor, now.rev, in: v)
        }

        private func edit(_ v: UITextView) -> Edit {
            Edit(text: v.text ?? "", cursor: v.selectedRange.location, composing: v.markedTextRange != nil || v.selectedRange.length > 0,
                 keys: Date().timeIntervalSince((v as? ChatTextView)?.pressedAt ?? .distantPast) < 2)
        }

        func textViewDidChange(_ v: UITextView) {
            guard !updating else { return }
            parent.line.keep(v)
            parent.onEdit(edit(v))
            take(v)
            (v as? ChatTextView)?.settle()
        }

        func textViewDidChangeSelection(_ v: UITextView) {
            guard !updating else { return }
            let text = v.text ?? "", at = v.selectedRange.location
            // After the text view has settled: this is also called in the middle of its own changes.
            DispatchQueue.main.async { [weak self] in
                guard let self, !self.updating, v.text == text, v.selectedRange.location == at else { return }
                if self.parent.cursor != at { self.parent.onEdit(self.edit(v)) }
            }
        }
    }
}

/// Where a message is written: what "@" and "/" offer, what is being answered or edited, the files
/// that go with it, the words, and Send (or the microphone while there is nothing to send).
struct ChatComposer: View {
    var m: ChatModel
    var recorder: ChatRecorder
    var focus: ChatFocus
    var onPlus: (ChatPlus) -> Void
    var onPhotos: ([PhotosPickerItem]) -> Void
    var onRecorded: (VoiceAction) -> Void
    /// A button a silicon put beside the message field.
    var onAction: (StandardAction) -> Void = { _ in }
    @Environment(\.chatTheme) private var theme

    @State private var pressed = 0
    @State private var attaching = false
    /// The picker of emoji, GIFs and stickers, from the button in the field.
    @State private var adding = false
    /// Picked in the attach menu: it opens once that menu is gone.
    @State private var next: ChatPlus?

    var body: some View {
        VStack(spacing: 0) {
            if recorder.recording {
                ChatRecordingNote().transition(.opacity)
                ChatRecordingBar(recorder: recorder, onDone: onRecorded)
                    .transition(.opacity.combined(with: .move(edge: .bottom)))
            } else {
                if let other = m.otherDraft, m.editing == nil {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(verbatim: "Another draft · \(other.text)  (\(other.attachments.count) files)").lineLimit(2)
                        HStack(spacing: 24) {
                            Button("Keep this one") { m.resolveDraft(useOther: false) }
                            Button("Use other draft") { m.resolveDraft(useOther: true) }
                        }.buttonStyle(.bordered)
                    }.padding(.horizontal).font(.subheadline)
                } else if let issue = m.draftIssue, m.editing == nil {
                    Button { m.retryDraft() } label: {
                        HStack(spacing: 8) {
                            Text(verbatim: issue).type(Txt.small.color(Ui.textMuted))
                            Text("Retry").type(Txt.small.color(Ui.accentStrong).weight(600))
                        }
                        .padding(.vertical, 8)
                    }
                    .accessibilityLabel("\(issue). Retry draft sync")
                }
                if !m.suggestions.isEmpty { ChatSuggestionList(m: m).transition(.opacity) }
                if let e = m.editing {
                    banner("Editing", e.snippet, cancel: "Cancel") { m.endEdit() }
                } else if let r = m.reply {
                    banner("Replying to \(r.from.label)", r.text, cancel: "Cancel reply") { m.cancelReply() }
                }
                if !m.attachments.isEmpty && m.editing == nil { tray }
                box
            }
        }
        .animation(.snappy(duration: 0.22), value: m.reply)
        .animation(.snappy(duration: 0.22), value: m.editing)
        .animation(.snappy(duration: 0.2), value: m.suggestions.isEmpty)
        .animation(.snappy(duration: 0.22), value: recorder.recording)
    }

    private func banner(_ title: String, _ text: String, cancel: String, _ onCancel: @escaping () -> Void) -> some View {
        HStack(spacing: 10) {
            Capsule().fill(Ui.accent).frame(width: 2, height: 30)
            VStack(alignment: .leading, spacing: 0) {
                Text(verbatim: title).type(Txt.tiny.color(Ui.accent).weight(600)).lineLimit(1)
                Text(verbatim: text.isBlank ? "Message" : text).type(Txt.small).lineLimit(1)
            }
            Spacer(minLength: 0)
            Button(action: onCancel) { PhIcon(Ph.x, size: 17, tint: Ui.textMuted) }
                .buttonStyle(ChatSmallPress(side: 34)).accessibilityLabel(cancel)
        }
        .padding(.leading, 16).padding(.trailing, 8).padding(.top, 6)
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
            .padding(.horizontal, 14).padding(.top, 8)
        }
    }

    private var canSend: Bool { !m.input.isBlank || !m.attachments.isEmpty || m.editing != nil }

    private var attach: some View {
        Group {
            ChatAttachSheet(briefcase: !m.guest && Access.shared.offers("briefcase"), gifs: Beetle.repo.features.gifs && !m.standard.hides("gif"), stickers: Beetle.repo.features.stickers && !m.standard.hides("gif"), onPhotos: onPhotos) { next = $0 }
        }
        // Another picker comes up only once this one is gone.
        .onDisappear { if let p = next { next = nil; onPlus(p) } }
    }

    /// Beside the words on an iPad, where there is room and a keyboard often has no key for it.
    private var picks: Bool { Device.isPad && !ChatKind.offered(in: m).isEmpty }

    private var box: some View {
        let side = ChatBox.side
        return HStack(alignment: .bottom, spacing: 6) {
            if m.editing == nil, !m.standard.hides("attach") {
                Button {
                    Feel.tick()
                    focus.blur()
                    attaching = true
                } label: {
                    PhIcon(Ph.plus, size: ChatBox.icon, tint: Ui.secondary)
                        .rotationEffect(.degrees(attaching ? 45 : 0)).animation(.snappy(duration: 0.22), value: attaching)
                }
                .buttonStyle(ChatBoxPress())
                .accessibilityLabel("Attach")
                .keyboardShortcut("a", modifiers: [.command, .shift])
                // Out of the plus, on a phone too. Not a sheet: the system's strip of photos makes any
                // sheet it is in as tall as the screen once the photos come in.
                .popover(isPresented: $attaching) { attach.presentationCompactAdaptation(.popover) }
                .onDisappear { attaching = false }
            }
            // A silicon's own, out of the way while something is written.
            if m.editing == nil, m.input.isEmpty { StandardButtons(list: m.standard.buttons("composer"), fits: Device.isPad ? 4 : 2, row: true, press: onAction) }
            HStack(alignment: .bottom, spacing: 6) {
                ZStack(alignment: .leading) {
                    if m.input.isEmpty {
                        Text(verbatim: m.editing != nil ? "Message" : (m.silicon || !m.group ? "Message \(m.title)" : "Message"))
                            .type(Txt.bubble.color(Ui.faint)).lineLimit(1).allowsHitTesting(false).accessibilityHidden(true)
                    }
                    ChatInput(text: m.input, cursor: m.cursor, rev: m.inputRev, focus: focus, onEdit: { m.edited($0.text, cursor: $0.cursor, composing: $0.composing, keys: $0.keys) },
                              onImage: pasted, onSend: { if canSend { pressed += 1; m.send() } }, onEscape: escape, onList: m.listKey,
                              now: { (m.input, m.cursor, m.inputRev) })
                }
                .frame(minHeight: side)
                if picks {
                    Button { Feel.tick(); adding = true } label: { PhIcon(Ph.smiley, size: 20, tint: Ui.secondary) }
                        .buttonStyle(ChatSmallPress())
                        .accessibilityLabel("Emoji and GIFs")
                        .popover(isPresented: $adding) { ChatAddPicker(m: m) { adding = false }.frame(idealWidth: 400, idealHeight: 470) }
                        // On the last line, in its middle.
                        .padding(.bottom, (side - 28) / 2)
                }
            }
            .padding(.leading, 14).padding(.trailing, picks ? 6 : 14)
            .background(Ui.muted, in: ChatBox.shape)
            // The caret of a line scrolled out of sight is not drawn over the field's edge.
            .clipShape(ChatBox.shape)
            .padding(.leading, m.editing == nil && !m.standard.hides("attach") ? 0 : 8)
            ZStack {
                if canSend {
                    Button {
                        pressed += 1
                        m.send()
                    } label: {
                        PhIcon(m.editing != nil ? Ph.check : Ph.arrowUp, size: ChatBox.icon, tint: theme.accent.map(ChatTheme.on) ?? .white)
                    }
                    .buttonStyle(ChatBoxPress(fill: theme.tint))
                    .accessibilityLabel(m.editing != nil ? "Save" : "Send")
                    .transition(.scale(scale: 0.5).combined(with: .opacity))
                    .keyframeAnimator(initialValue: 1.0, trigger: pressed) { view, scale in view.scaleEffect(scale) } keyframes: { _ in
                        SpringKeyframe(0.82, duration: 0.09, spring: .snappy)
                        SpringKeyframe(1.0, duration: 0.3, spring: .bouncy)
                    }
                } else if !m.standard.hides("voice") {
                    ChatBoxButton(icon: Ph.microphone, label: "Record a voice note") { onPlus(.voice) }
                        .transition(.scale(scale: 0.5).combined(with: .opacity))
                }
            }
            .animation(.spring(response: 0.26, dampingFraction: 0.7), value: canSend)
        }
        .padding(.leading, 6).padding(.trailing, 6).padding(.top, 8).padding(.bottom, 8)
    }

    /// Esc ends the edit or reply first, then dismisses the keyboard.
    private func escape() -> Bool {
        if m.editing != nil { m.endEdit(); return true }
        if m.reply != nil { m.cancelReply(); return true }
        if focus.focused { focus.blur(); return true }
        return false
    }

    private func pasted(_ image: UIImage) {
        guard let data = image.jpegData(compressionQuality: 0.9), let file = ChatFiles.write(data, named: "pasted-\(Int(Date().timeIntervalSince1970)).jpg") else { return }
        m.attach(file: file, mime: "image/jpeg")
    }
}

/// What "@" or "/" offers, right above the box.
private struct ChatSuggestionList: View {
    var m: ChatModel

    var body: some View {
        let list = m.suggestions
        VStack(alignment: .leading, spacing: 0) {
            Text(list.first?.kind == "command" ? "Commands" : list.first?.kind == "emoji" ? "Emoji" : "People").type(Txt.tiny).padding(.leading, 16).padding(.top, 8).padding(.bottom, 2)
            ScrollViewReader { scroll in
              ScrollView {
                VStack(spacing: 0) {
                    ForEach(list) { s in
                        // With a real keyboard, the one Return takes.
                        let lit = m.keyed && m.suggestionAt == s
                        Button { m.pick(s) } label: {
                            HStack(spacing: 12) {
                                if let who = s.who { Avatar(who, size: 28) } else if let image = s.image {
                                    RemoteImage(image, pixels: 84, fit: true) { Color.clear }.frame(width: 24, height: 24).frame(width: 28, height: 28)
                                } else if s.kind == "emoji" {
                                    Text(verbatim: s.id).font(.system(size: 22)).fixedSize().frame(width: 28, height: 28)
                                } else {
                                    PhIcon(s.icon ?? Ph.caretRight, size: 20, tint: Ui.secondary).frame(width: 28, height: 28)
                                }
                                Text(verbatim: s.title).type(Txt.label).lineLimit(1)
                                Text(verbatim: s.detail).type(Txt.small).lineLimit(1)
                                Spacer(minLength: 0)
                            }
                            .padding(.horizontal, 10).frame(height: 42)
                            .background(lit ? Ui.accentSubtle : .clear, in: Shapes.control)
                            .padding(.horizontal, 6)
                        }
                        .buttonStyle(RowPress())
                        .hoverEffect(.highlight)
                        .accessibilityAddTraits(lit ? .isSelected : [])
                        .id(s.id)
                    }
                }
              }
              .onChange(of: m.suggestionAt) { _, s in if let s, m.keyed { scroll.scrollTo(s.id) } }
            }
            .scrollBounceBehavior(.basedOnSize)
            .frame(height: min(CGFloat(list.count) * 42, 214))
        }
        .background(Ui.background)
        .overlay(alignment: .top) { Ui.border.frame(height: 1) }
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
                PhIcon(Ph.x, size: 11, tint: .white).frame(width: 20, height: 20).background(Ui.ink.opacity(0.8), in: Squircle(7))
                    .frame(width: 32, height: 32).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .offset(x: 10, y: -10)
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

/// Above the recording, clear of its buttons: one quiet line that the screen can be locked.
private struct ChatRecordingNote: View {
    var body: some View {
        HStack(spacing: 5) {
            PhIcon(Ph.lockSimple, size: 12, tint: Ui.faint)
            Text("You can lock the screen. It keeps recording.").type(Txt.tiny.color(Ui.textMuted)).lineLimit(1).minimumScaleFactor(0.85)
        }
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 16).padding(.top, 10).padding(.bottom, 2)
        .accessibilityElement(children: .combine)
    }
}

/// A voice note being recorded: how long so far, how loud, throw it away or send it.
private struct ChatRecordingBar: View {
    var recorder: ChatRecorder
    var onDone: (VoiceAction) -> Void

    var body: some View {
        HStack(spacing: 6) {
            ChatBoxButton(icon: Ph.trash, label: "Throw away", tint: Ui.danger) { Feel.tap(); onDone(.discard) }
            HStack(spacing: 10) { heard }
                .padding(.horizontal, 14).frame(height: ChatBox.side)
                .background(Ui.muted, in: ChatBox.shape)
            ChatBoxButton(icon: Ph.stop, label: "Stop and save voice note as draft") { onDone(.save) }
            ChatBoxButton(icon: Ph.arrowUp, label: "Send voice note", tint: .white, fill: Ui.accent) { onDone(.send) }
        }
        .padding(.horizontal, 6).padding(.vertical, 8)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Recording")
    }

    /// Where the words are otherwise: that it records, for how long, and how loud it was.
    @ViewBuilder private var heard: some View {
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
            .frame(height: 26).frame(maxWidth: .infinity)
            .accessibilityHidden(true)
    }
}

// ---------- picking what to send ----------

/// A photo or a video from the phone's library, as a file of its own.
struct ChatPickedFile: Transferable {
    let url: URL

    private static func keep(_ file: URL) throws -> ChatPickedFile {
        let to = ChatFiles.place(named: file.lastPathComponent)
        try FileManager.default.copyItem(at: file, to: to)
        return ChatPickedFile(url: to)
    }

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .movie) { try keep($0.file) }
        FileRepresentation(importedContentType: .image) { try keep($0.file) }
    }
}

/// The phone's camera: a photo, or a video, taken now.
struct ChatCamera: UIViewControllerRepresentable {
    var video = false
    var onPicked: (URL?) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onPicked) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let c = UIImagePickerController()
        c.sourceType = .camera
        c.mediaTypes = [(video ? UTType.movie : UTType.image).identifier]
        c.cameraCaptureMode = video ? .video : .photo
        c.videoQuality = .typeHigh
        c.delegate = context.coordinator
        return c
    }

    func updateUIViewController(_ c: UIImagePickerController, context: Context) {}

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let done: (URL?) -> Void
        init(_ done: @escaping (URL?) -> Void) { self.done = done }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            let stamp = Int(Date().timeIntervalSince1970)
            if let movie = info[.mediaURL] as? URL {
                done(ChatFiles.copy(movie))
            } else if let image = info[.originalImage] as? UIImage, let data = image.jpegData(compressionQuality: 0.88) {
                done(ChatFiles.write(data, named: "photo-\(stamp).jpg"))
            } else {
                done(nil)
            }
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { done(nil) }
    }
}
