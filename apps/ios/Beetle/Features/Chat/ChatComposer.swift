import SwiftUI
import PhotosUI
import UniformTypeIdentifiers

/// What the plus beside the composer offers.
enum VoiceAction { case discard, save, send }

enum ChatPlus { case photos, camera, file, briefcase, gif, voice, model }

/// The composer's text box, for whoever wants the keyboard up or down.
@MainActor
final class ChatFocus {
    fileprivate weak var view: UITextView?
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
private final class ChatTextView: UITextView {
    var onImage: ((UIImage) -> Void)?
    var onWindow: (() -> Void)?
    /// A key of a real keyboard: Return sends (Shift-Return is a new line), Cmd-Return always sends,
    /// Esc lets go of what is being answered or edited. The keyboard on the glass sends none of these.
    var onSend: (() -> Void)?
    var onEscape: (() -> Bool)?

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        if let key = presses.first?.key, markedTextRange == nil {
            let mods = key.modifierFlags.intersection([.shift, .alternate, .control, .command])
            if key.keyCode == .keyboardReturnOrEnter || key.keyCode == .keypadEnter {
                if mods.isEmpty || mods == .command { onSend?(); return }
            } else if key.keyCode == .keyboardEscape, mods.isEmpty, onEscape?() == true {
                return
            }
        }
        super.pressesBegan(presses, with: event)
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

private struct ChatInput: UIViewRepresentable {
    var text: String
    var cursor: Int
    /// Changes when the words were put there by the app, not typed: only then are they set in the box.
    var rev: Int
    var focus: ChatFocus
    var onEdit: (String, Int) -> Void
    var onImage: (UIImage) -> Void
    var onSend: () -> Void
    var onEscape: () -> Bool

    private static let lines: CGFloat = 6

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> UITextView {
        let v = ChatTextView()
        v.delegate = context.coordinator
        v.font = Txt.bubble.uiFont()
        v.adjustsFontForContentSizeCategory = true
        v.textColor = UIColor(Ui.ink)
        v.tintColor = UIColor(Ui.accent)
        v.backgroundColor = .clear
        v.textContainerInset = UIEdgeInsets(top: 9, left: 0, bottom: 9, right: 0)
        v.textContainer.lineFragmentPadding = 0
        v.isScrollEnabled = false
        v.showsVerticalScrollIndicator = false
        v.autocapitalizationType = .sentences
        v.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        v.onImage = { [weak c = context.coordinator] img in c?.parent.onImage(img) }
        v.onWindow = { [weak focus] in focus?.arrived() }
        v.onSend = { [weak c = context.coordinator] in c?.parent.onSend() }
        v.onEscape = { [weak c = context.coordinator] in c?.parent.onEscape() ?? false }
        v.accessibilityLabel = "Message"
        focus.view = v
        return v
    }

    func updateUIView(_ v: UITextView, context: Context) {
        let c = context.coordinator
        c.parent = self
        c.updating = true
        defer { c.updating = false }
        guard c.rev != rev else { return }
        c.rev = rev
        if v.text != text { v.text = text }
        let at = NSRange(location: min(max(0, cursor), (text as NSString).length), length: 0)
        if v.selectedRange != at { v.selectedRange = at }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView v: UITextView, context: Context) -> CGSize? {
        let width = max(40, proposal.width ?? 240)
        let fit = v.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height
        let line = v.font?.lineHeight ?? 21
        let most = (line * Self.lines + v.textContainerInset.top + v.textContainerInset.bottom).rounded(.up)
        let scrolls = fit > most
        if v.isScrollEnabled != scrolls { v.isScrollEnabled = scrolls }
        return CGSize(width: width, height: min(fit, most))
    }

    final class Coordinator: NSObject, UITextViewDelegate {
        var parent: ChatInput
        var updating = false
        var rev = -1  // Apply the restored draft and its caret together on the first update.
        init(_ p: ChatInput) { parent = p }

        func textViewDidChange(_ v: UITextView) {
            guard !updating else { return }
            parent.onEdit(v.text ?? "", v.selectedRange.location)
        }

        func textViewDidChangeSelection(_ v: UITextView) {
            guard !updating else { return }
            let text = v.text ?? "", at = v.selectedRange.location
            // After the text view has settled: this is also called in the middle of its own changes.
            DispatchQueue.main.async { [weak self] in
                guard let self, !self.updating, v.text == text, v.selectedRange.location == at else { return }
                if self.parent.cursor != at { self.parent.onEdit(text, at) }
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
    var onRecorded: (VoiceAction) -> Void

    @State private var pressed = 0

    var body: some View {
        VStack(spacing: 0) {
            if recorder.recording {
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
                if !m.suggestions.isEmpty { ChatSuggestionList(m: m).transition(.opacity.combined(with: .move(edge: .bottom))) }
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
            IconBtn(Ph.x, cancel, tint: Ui.textMuted, size: 34, action: onCancel)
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

    private var box: some View {
        HStack(alignment: .bottom, spacing: 6) {
            if m.editing == nil {
                Menu {
                    Button { onPlus(.photos) } label: { Label { Text("Photos and videos") } icon: { ChatGlyph.image(Ph.image) } }
                    if UIImagePickerController.isSourceTypeAvailable(.camera) {
                        Button { onPlus(.camera) } label: { Label { Text("Camera") } icon: { ChatGlyph.image(Ph.camera) } }
                    }
                    Button { onPlus(.file) } label: { Label { Text("File") } icon: { ChatGlyph.image(Ph.paperclip) } }
                    if !m.guest { Button { onPlus(.briefcase) } label: { Label { Text("Attach from Briefcase") } icon: { ChatGlyph.image(Ph.briefcase) } } }
                    if Beetle.repo.features.gifs { Button { onPlus(.gif) } label: { Label { Text("GIF") } icon: { ChatGlyph.image(Ph.gif) } } }
                    Button { onPlus(.voice) } label: { Label { Text("Voice note") } icon: { ChatGlyph.image(Ph.microphone) } }
                    if m.silicon && !m.guest && m.models().names.count > 1 {
                        Divider()
                        Button { onPlus(.model) } label: { Label { Text("Model: \(m.model ?? m.models().def ?? "default")") } icon: { ChatGlyph.image(Ph.brain) } }
                    }
                } label: {
                    PhIcon(Ph.plus, size: 22, tint: Ui.secondary).frame(width: 40, height: 40).contentShape(Circle())
                        .hoverEffect(.highlight)
                }
                .menuOrder(.fixed)
                .accessibilityLabel("Attach")
            }
            ZStack(alignment: .leading) {
                if m.input.isEmpty {
                    Text(verbatim: m.editing != nil ? "Message" : (m.silicon || !m.group ? "Message \(m.title)" : "Message"))
                        .type(Txt.bubble.color(Ui.faint)).lineLimit(1).allowsHitTesting(false).accessibilityHidden(true)
                }
                ChatInput(text: m.input, cursor: m.cursor, rev: m.inputRev, focus: focus, onEdit: { t, c in m.edited(t, cursor: c) }, onImage: pasted,
                          onSend: { if canSend { pressed += 1; m.send() } }, onEscape: escape)
            }
            .padding(.horizontal, 14)
            .frame(minHeight: 40)
            .background(Ui.muted, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .padding(.leading, m.editing == nil ? 0 : 8)
            ZStack {
                if canSend {
                    Button {
                        pressed += 1
                        m.send()
                    } label: {
                        PhIcon(m.editing != nil ? Ph.check : Ph.arrowUp, size: 20, tint: .white)
                            .frame(width: 36, height: 36).background(Ui.accent, in: Circle())
                            .frame(width: 40, height: 40).contentShape(Circle())
                    }
                    .buttonStyle(RoundPress())
                    .accessibilityLabel(m.editing != nil ? "Save" : "Send")
                    .transition(.scale(scale: 0.5).combined(with: .opacity))
                    .keyframeAnimator(initialValue: 1.0, trigger: pressed) { view, scale in view.scaleEffect(scale) } keyframes: { _ in
                        SpringKeyframe(0.82, duration: 0.09, spring: .snappy)
                        SpringKeyframe(1.0, duration: 0.3, spring: .bouncy)
                    }
                } else {
                    IconBtn(Ph.microphone, "Record a voice note", tint: Ui.secondary) { onPlus(.voice) }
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
            Text(list.first?.kind == "command" ? "Commands" : "People").type(Txt.tiny).padding(.leading, 16).padding(.top, 8).padding(.bottom, 2)
            ScrollView {
                VStack(spacing: 0) {
                    ForEach(list) { s in
                        Button { m.pick(s) } label: {
                            HStack(spacing: 12) {
                                if let who = s.who { Avatar(who, size: 28) } else {
                                    PhIcon(s.icon ?? Ph.caretRight, size: 20, tint: Ui.secondary).frame(width: 28, height: 28)
                                }
                                Text(verbatim: s.title).type(Txt.label).lineLimit(1)
                                Text(verbatim: s.detail).type(Txt.small).lineLimit(1)
                                Spacer(minLength: 0)
                            }
                            .padding(.horizontal, 16).frame(height: 42)
                        }
                        .buttonStyle(RowPress())
                    }
                }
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
                PhIcon(Ph.x, size: 11, tint: .white).frame(width: 20, height: 20).background(Ui.ink.opacity(0.8), in: Circle())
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

/// A voice note being recorded: how long so far, how loud, throw it away or send it.
private struct ChatRecordingBar: View {
    var recorder: ChatRecorder
    var onDone: (VoiceAction) -> Void

    var body: some View {
        HStack(spacing: 10) {
            IconBtn(Ph.trash, "Throw away", tint: Ui.danger) { Feel.tap(); onDone(.discard) }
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
            IconBtn(Ph.stop, "Stop and save voice note as draft", tint: Ui.secondary) { onDone(.save) }
            Button { onDone(.send) } label: {
                PhIcon(Ph.paperPlaneRight, size: 18, tint: .white, fill: true)
                    .frame(width: 36, height: 36).background(Ui.accent, in: Circle())
                    .frame(width: 40, height: 40).contentShape(Circle())
            }
            .buttonStyle(RoundPress())
            .accessibilityLabel("Send voice note")
        }
        .padding(.horizontal, 6).padding(.vertical, 8)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Recording")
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

/// The phone's camera: a photo or a video, taken now.
struct ChatCamera: UIViewControllerRepresentable {
    var onPicked: (URL?) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onPicked) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let c = UIImagePickerController()
        c.sourceType = .camera
        c.mediaTypes = UIImagePickerController.availableMediaTypes(for: .camera) ?? [UTType.image.identifier]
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
