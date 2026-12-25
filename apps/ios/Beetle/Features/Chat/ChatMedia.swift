import SwiftUI
import AVFoundation
import AudioToolbox
import AVKit
import CryptoKit
import ImageIO
import UniformTypeIdentifiers

// ---------- files: what is picked to send, and what is fetched to open ----------

/// The files of chats on this phone: copies of what the carbon picked (until Beetle has them), and
/// what was fetched to play, look at or pass on. Only fetched files live in the cache.
enum ChatFiles {
    /// Read only the header of a local upload, including the orientation the camera used.
    static func pictureSize(_ url: URL) -> (Int, Int)? {
        guard url.isFileURL, let source = CGImageSourceCreateWithURL(url as CFURL, nil),
              let p = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let w = p[kCGImagePropertyPixelWidth] as? Int, let h = p[kCGImagePropertyPixelHeight] as? Int,
              w > 0, h > 0 else { return nil }
        return (5...8).contains(p[kCGImagePropertyOrientation] as? Int ?? 1) ? (h, w) : (w, h)
    }

    /// What is about to be sent, or is on its way: in the app's own storage (never in a backup), so a
    /// message not gone yet still has its files after the app was closed. Swept when old.
    private static let out: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory
        var dir = base.appendingPathComponent("chat-out", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? dir.setResourceValues(values)
        return dir
    }()
    private static var fetched: URL {
        (FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory)
            .appendingPathComponent("chat-files", isDirectory: true)
    }

    private static func safe(_ name: String) -> String {
        let n = name.replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: ":", with: "_").trimmingCharacters(in: .whitespacesAndNewlines)
        return n.isEmpty || n == "." || n == ".." ? "file" : String(n.suffix(120))
    }

    /// A place of its own for a file about to be sent, called `name`.
    static func place(named name: String) -> URL {
        let dir = out.appendingPathComponent(UUID().uuidString.lowercased(), isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent(safe(name))
    }

    /// A copy of a file from somewhere else on the phone (Files, another app), which may go away.
    static func copy(_ url: URL) -> URL? {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let to = place(named: url.lastPathComponent)
        do { try FileManager.default.copyItem(at: url, to: to); return to } catch { return nil }
    }

    /// A file handed to the app (the share sheet's): moved into the app's own storage, called `name`.
    static func take(_ url: URL, named name: String) -> URL? {
        let to = place(named: name.isBlank ? url.lastPathComponent : name)
        do { try FileManager.default.moveItem(at: url, to: to); return to } catch {
            do { try FileManager.default.copyItem(at: url, to: to); return to } catch { return nil }
        }
    }

    static func write(_ data: Data, named name: String) -> URL? {
        let to = place(named: name)
        do { try data.write(to: to, options: .atomic); return to } catch { return nil }
    }

    /// A message's file, on this phone: fetched from Beetle once, then kept for a while.
    static func local(_ a: Attachment) async throws -> URL {
        if let l = localFile(a) { return l }
        let address = chatSrc(a)
        // A Briefcase path can change contents or permissions since a previous save.
        if OpenLinks.briefcaseFile(a) != nil { return try await OpenFile.fetch(address, name: a.name) }
        let dir = fetched.appendingPathComponent(SHA256.hash(data: Data(address.utf8)).prefix(12).map { String(format: "%02x", $0) }.joined(), isDirectory: true)
        var name = safe(a.name.isBlank ? "file" : a.name)
        if (name as NSString).pathExtension.isEmpty, let ext = a.mime.flatMap({ UTType(mimeType: $0)?.preferredFilenameExtension }) { name += "." + ext }
        let file = dir.appendingPathComponent(name)
        if FileManager.default.fileExists(atPath: file.path) { return file }
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return try await OpenFile.fetch(address, name: name, cache: file)
    }

    /// The file as it is on this phone already: one the carbon picked here that is still around.
    static func localFile(_ a: Attachment) -> URL? {
        guard a.gif == nil, let l = a.local, let u = localURL(l), FileManager.default.fileExists(atPath: u.path) else { return nil }
        return u
    }

    static func localURL(_ path: String) -> URL? {
        guard let u = URL(string: path), u.isFileURL else { return nil }
        if FileManager.default.fileExists(atPath: u.path) { return u }
        // Kept from before the app was updated (its own folder has moved since): the same place in it.
        let parts = u.pathComponents
        guard parts.count >= 3, parts[parts.count - 3] == "chat-out" else { return nil }
        return out.appendingPathComponent(parts[parts.count - 2], isDirectory: true).appendingPathComponent(parts[parts.count - 1])
    }

    /// Now and then: what is old goes.
    nonisolated static func sweep() {
        let outDir = out, inDir = fetched
        DispatchQueue.global(qos: .utility).async {
            let fm = FileManager.default
            let kept = Drafts.shared.keptFolders()
            for (dir, days) in [(outDir, 2.0), (inDir, 14.0)] {
                for f in (try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.contentModificationDateKey])) ?? [] {
                    if dir == outDir && kept?.contains(f.lastPathComponent) != false { continue }
                    guard let at = try? f.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate else { continue }
                    if Date().timeIntervalSince(at) > days * 86_400 { try? fm.removeItem(at: f) }
                }
            }
        }
    }

    nonisolated static func clearCache() {
        let inDir = fetched
        DispatchQueue.global(qos: .utility).async {
            try? FileManager.default.removeItem(at: inDir)
        }
    }
}

/// Where a message's file is: Beetle's own link (its preview when asked, if it has one).
func chatSrc(_ a: Attachment, preview: Bool = false) -> String {
    // One still only on this phone (a message on its way): its place here.
    if a.url.isEmpty, let l = a.local { return l }
    let u = OpenLinks.attachmentPath(a, preview: preview)
    return Api.shared.url(u).absoluteString
}

/// A picture of a message: the one on this phone while it is being sent (so nothing blinks when
/// Beetle has it), else Beetle's.
struct ChatPicture: View {
    var a: Attachment
    var preview = false
    var pixels: CGFloat = 0
    var fit = false
    @State private var mine: UIImage?

    private static let kept = NSCache<NSString, UIImage>()

    var body: some View {
        if let file = ChatFiles.localFile(a) {
            ZStack {
                if let img = mine ?? Self.kept.object(forKey: file.path as NSString) {
                    if img.images != nil { AnimatedPicture(image: img, fit: fit) } else { Image(uiImage: img).resizable().aspectRatio(contentMode: fit ? .fit : .fill) }
                } else {
                    Ui.muted
                }
            }
            .task(id: file) {
                if let hit = Self.kept.object(forKey: file.path as NSString) { mine = hit; return }
                let px = pixels
                let img = await Task.detached(priority: .userInitiated) { () -> UIImage? in
                    guard let d = try? Data(contentsOf: file, options: .mappedIfSafe) else { return nil }
                    return Pictures.decode(d, pixels: px)
                }.value
                if let img { Self.kept.setObject(img, forKey: file.path as NSString); mine = img }
            }
        } else {
            RemoteImage(chatSrc(a, preview: preview), pixels: pixels, fit: fit) { Ui.muted }
        }
    }
}

// ---------- voice notes and audio: one plays at a time ----------

@MainActor
private func voiceCue(start: Bool) {
    AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
    guard !Beetle.calls.busy else { return }
    CallTones.shared.play(start ? .connected : .ended)
    if !start {
        // Let the cue finish on the current audio route, including with the screen locked.
        Task {
            try? await Task.sleep(for: .milliseconds(250))
            if !Beetle.calls.busy, ChatRecorder.active.isEmpty, ChatPlayer.shared.playing == nil {
                try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            }
        }
    }
}

@MainActor
@Observable
final class ChatPlayer: NSObject, AVAudioPlayerDelegate {
    static let shared = ChatPlayer()

    /// The address of what plays now, and of what is being fetched to play.
    private(set) var playing: String?
    private(set) var fetching: String?
    /// How far it has played, 0 to 1.
    private(set) var progress: Double = 0
    @ObservationIgnored private var player: AVAudioPlayer?
    @ObservationIgnored private var voice = false
    @ObservationIgnored private var ticker: Task<Void, Never>?
    @ObservationIgnored private var fetch: Task<Void, Never>?

    func toggle(_ a: Attachment) {
        let id = chatSrc(a)
        if playing == id || fetching == id { stop(); return }
        stop()
        guard ChatRecorder.active.isEmpty else { Toast.show("Finish recording first."); return }
        if Beetle.calls.busy { Toast.show("That plays once the call is over."); return }
        fetching = id
        fetch = Task {
            do {
                let file = try await ChatFiles.local(a)
                guard !Task.isCancelled, fetching == id else { return }
                try AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
                try AVAudioSession.sharedInstance().setActive(true)
                let p = try AVAudioPlayer(contentsOf: file)
                p.delegate = self
                guard p.play() else { throw ApiError.unreachable }
                player = p
                voice = a.voice
                fetching = nil
                playing = id
                progress = 0
                Feel.tick()
                ticker = Task { [weak self] in
                    while !Task.isCancelled {
                        try? await Task.sleep(nanoseconds: 50_000_000)
                        guard let self, let p = self.player, p.duration > 0 else { continue }
                        self.progress = min(1, p.currentTime / p.duration)
                    }
                }
            } catch {
                if fetching == id {
                    stop()
                    Toast.show((error as? ApiError)?.saying ?? "That can’t be played.")
                }
            }
        }
    }

    /// Moves to a place in what plays (0 to 1).
    func seek(_ a: Attachment, to fraction: Double) {
        guard playing == chatSrc(a), let p = player, p.duration > 0 else { return }
        p.currentTime = max(0, min(0.999, fraction)) * p.duration
        progress = fraction
    }

    func stop(completed: Bool = false) {
        fetch?.cancel(); fetch = nil
        ticker?.cancel(); ticker = nil
        let was = player != nil
        player?.letGo()
        player = nil
        playing = nil
        fetching = nil
        progress = 0
        if was && completed && voice { voiceCue(start: false) }
        else if was && !Beetle.calls.busy { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in
            if self.player === player { self.stop(completed: flag) }
        }
    }

    nonisolated func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
        Task { @MainActor in if self.player === player { self.stop() } }
    }
}

/// ADTS writes complete AAC frames without waiting for a final MP4 index at stop.
@MainActor
@Observable
final class ChatRecorder {
    static var active = Set<String>()
    @ObservationIgnored private var key = ""
    @ObservationIgnored private var turn = 0
    private(set) var recording = false
    private(set) var startedAt = Date()
    /// How loud the last moments were, 0 to 1, newest last: drawn as it records.
    private(set) var levels: [CGFloat] = []
    @ObservationIgnored private var rec: AVAudioRecorder?
    @ObservationIgnored private var file: URL?
    @ObservationIgnored private var meter: Task<Void, Never>?

    /// Asks for the microphone if it has to, then records. False when it can't.
    func begin(_ chat: String, interrupted: @escaping @MainActor () -> Void) async -> Bool {
        guard rec == nil, Beetle.drafts.recording(chat) == nil else { return false }
        turn += 1
        let request = turn
        if Beetle.calls.busy { Toast.show("You’re on a call."); return false }
        #if DEBUG
        // `-beetle_fake_recording 1`: the bar as it is while recording, with no microphone and nothing kept.
        if UserDefaults.standard.bool(forKey: "beetle_fake_recording") {
            startedAt = Date(); levels = (0..<48).map { 0.15 + 0.6 * abs(sin(CGFloat($0) * 0.7)) }; recording = true
            return true
        }
        #endif
        guard await AVAudioApplication.requestRecordPermission() else {
            Toast.show("Beetle can’t use the microphone. Allow it in Settings.")
            return false
        }
        guard request == turn, Self.active.isEmpty, !Beetle.calls.busy, Beetle.foreground else { return false }
        ChatPlayer.shared.stop()
        key = chat
        let f = ChatFiles.place(named: "voice-note.aac")
        guard Beetle.drafts.recording(key, f) else { Toast.show("Free up space to save a voice note."); return false }
        let settings: [String: Any] = [
            AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 44_100, AVNumberOfChannelsKey: 1,
            AVEncoderBitRateKey: 64_000, AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue,
        ]
        do {
            try AVAudioSession.sharedInstance().setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothHFP])
            try AVAudioSession.sharedInstance().setActive(true)
            try? AVAudioSession.sharedInstance().setAllowHapticsAndSystemSoundsDuringRecording(true)
            let r = try AVAudioRecorder(url: f, settings: settings)
            r.isMeteringEnabled = true
            // DM accepts up to 48 hours. The audio session remains active through screen lock.
            guard r.record(forDuration: 48 * 60 * 60) else { throw ApiError.unreachable }
            rec = r
            file = f
            startedAt = Date()
            levels = []
            recording = true
            Self.active.insert(f.absoluteString)
            voiceCue(start: true)
            meter = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .milliseconds(Beetle.foreground ? 70 : 500))
                    guard !Task.isCancelled, let self, let r = self.rec else { return }
                    if !r.isRecording || Beetle.calls.busy { interrupted(); return }
                    guard Beetle.foreground else { continue }
                    r.updateMeters()
                    let db = r.averagePower(forChannel: 0)
                    let level = CGFloat(max(0, min(1, (db + 52) / 52)))
                    self.levels.append(level)
                    if self.levels.count > 48 { self.levels.removeFirst(self.levels.count - 48) }
                }
            }
            return true
        } catch {
            Beetle.drafts.recording(key, nil)
            try? FileManager.default.removeItem(at: f)
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            Toast.show("The microphone can’t be used right now.")
            return false
        }
    }

    /// Stops; with `keep` the file and how long it is (ms), else it is thrown away.
    @discardableResult
    func end(keep: Bool) -> (URL, Int)? {
        turn += 1
        guard let r = rec else { recording = false; return nil }
        meter?.cancel(); meter = nil
        let ms = Int(r.currentTime * 1000)
        r.stop()
        rec = nil
        recording = false
        let f = file
        file = nil
        voiceCue(start: false)
        guard let f else { return nil }
        Self.active.remove(f.absoluteString)
        let size = try? f.resourceValues(forKeys: [.fileSizeKey]).fileSize
        guard keep && size != 0 else {
            if Beetle.drafts.recording(key) == f.absoluteString { Beetle.drafts.recording(key, nil) }
            try? FileManager.default.removeItem(at: f)
            return nil
        }
        guard let size else { return nil } // Leave the marker until protected data is readable.
        return (f, ms > 0 ? ms : size / 8)
    }
}

/// A voice note or a sound file: play it, see how far it is, drag to another place.
struct ChatAudio: View {
    var a: Attachment
    var mine: Bool
    /// On its way: Beetle is taking it and writing down its words.
    var working = false
    private var player = ChatPlayer.shared

    init(_ a: Attachment, mine: Bool, working: Bool = false) { self.a = a; self.mine = mine; self.working = working }

    /// What its wave is drawn from: the same on its way out and once Beetle has it (its size and
    /// length, not where it is kept), so the wave does not change shape when it is sent.
    static func seed(_ a: Attachment) -> String {
        if let size = a.size, size > 0 { return "\(a.name)|\(size)|\(a.duration)" }
        return a.local ?? a.url
    }

    /// What the voice note says.
    private var said: String {
        #if DEBUG
        // A development Beetle writes no transcripts: `-beetle_transcript "some words"` stands in for one.
        if a.transcript.isBlank, let s = UserDefaults.standard.string(forKey: "beetle_transcript") { return s }
        #endif
        return a.transcript
    }

    var body: some View {
        let id = chatSrc(a)
        let on = player.playing == id
        let fetching = player.fetching == id
        let at = on ? player.progress : 0
        let ink: Color = mine ? .white : Ui.ink
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 0) {
                Button { player.toggle(a) } label: {
                    ZStack {
                        if fetching { Dots(color: ink.opacity(0.8), dot: 4) } else { PhIcon(on ? Ph.pause : Ph.play, size: 20, tint: ink, fill: true) }
                    }
                    .frame(width: 40, height: 40)
                    .contentShape(Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(on ? "Pause" : "Play")
                GeometryReader { geo in
                    ChatBars(seed: Self.seed(a), at: at, ink: ink)
                        .contentShape(Rectangle())
                        .gesture(DragGesture(minimumDistance: 6).onChanged { g in
                            if on { player.seek(a, to: Double(g.location.x / max(1, geo.size.width))) }
                        })
                }
                .frame(height: 26)
                .accessibilityHidden(true)
                if a.duration > 0 {
                    Text(When.duration(ms: on ? Int(Double(a.duration) * at) : a.duration))
                        .type(Txt.tiny.color(ink.opacity(0.8))).monospacedDigit().padding(.leading, 8)
                }
            }
            if a.voice && working {
                ChatTranscribing(ink: ink).padding(.leading, 10).padding(.top, 2).padding(.bottom, 4)
            } else if a.voice && !said.isBlank {
                ChatTranscript(text: said, ink: ink).padding(.leading, 10).padding(.top, 2).padding(.bottom, 4)
            } else if !a.voice && !a.name.isBlank {
                Text(a.name).type(Txt.tiny.color(ink.opacity(0.8))).lineLimit(1).padding(.leading, 10).padding(.bottom, 2)
            }
        }
        .padding(.leading, 6).padding(.trailing, 14).padding(.vertical, 6)
        .frame(minWidth: 200, maxWidth: 280, alignment: .leading)
        .background(mine ? Ui.accent : Ui.otherBubble, in: Shapes.overlay)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(a.voice ? "Voice note" : (a.name.isBlank ? "Audio" : a.name))
    }
}

/// Under a voice note on its way: its words are being written down.
struct ChatTranscribing: View {
    var ink: Color
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var on = false

    var body: some View {
        HStack(spacing: 6) {
            // Three bars that rise and fall in turn, as a voice does.
            HStack(spacing: 2) {
                ForEach(0..<3, id: \.self) { i in
                    Capsule().fill(ink.opacity(0.8)).frame(width: 2, height: 10)
                        .scaleEffect(y: on ? 1 : 0.35, anchor: .center)
                        .animation(still ? nil : .easeInOut(duration: 0.5).repeatForever(autoreverses: true).delay(Double(i) * 0.16), value: on)
                }
            }
            Text("Transcribing…").type(Txt.small.color(ink.opacity(0.85)))
                .opacity(on || still ? 1 : 0.55)
                .animation(still ? nil : .easeInOut(duration: 0.9).repeatForever(autoreverses: true), value: on)
        }
        .onAppear { on = true }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Transcribing")
    }
}

/// What a voice note says: one line of it, and where there is more, a tap opens it to all of it
/// (and folds it back).
struct ChatTranscript: View {
    var text: String
    var ink: Color
    @State private var open = false

    /// The words on one line: line breaks and runs of spaces read as one space.
    static func line(_ text: String) -> String {
        text.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
    }

    var body: some View {
        let style = Txt.small.color(ink.opacity(0.85))
        let one = Self.line(text)
        // The first that fits: all of it on one line, as it is; else the line that opens.
        ViewThatFits(in: .horizontal) {
            Text(verbatim: one).type(style).lineLimit(1).fixedSize()
            Button {
                Feel.tick()
                withAnimation(.snappy(duration: 0.28)) { open.toggle() }
            } label: {
                HStack(alignment: .lastTextBaseline, spacing: 4) {
                    Text(verbatim: open ? text.trimmingCharacters(in: .whitespacesAndNewlines) : one).type(style)
                        .lineLimit(open ? nil : 1).truncationMode(.tail).multilineTextAlignment(.leading)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    PhIcon(Ph.caretDown, size: 12, tint: ink.opacity(0.6)).rotationEffect(.degrees(open ? 180 : 0))
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint(open ? "Shows less" : "Shows all of it")
        }
    }
}

/// A row of bars filled as far as it has played. Their heights come from the file's own address, so
/// each note keeps its shape.
private struct ChatBars: View {
    var seed: String
    var at: Double
    var ink: Color

    var body: some View {
        Canvas { ctx, size in
            let bars = 26
            var n: UInt32 = 0
            for u in seed.unicodeScalars { n = n &* 31 &+ u.value }
            let gap: CGFloat = 2
            let w = (size.width - gap * CGFloat(bars - 1)) / CGFloat(bars)
            for i in 0..<bars {
                let h = CGFloat(6 + Int((n >> UInt32(i % 16)) & 7) * 2 + (i % 3 == 0 ? 4 : 0))
                let r = CGRect(x: CGFloat(i) * (w + gap), y: (size.height - h) / 2, width: w, height: h)
                let played = Double(i) / Double(bars) < at
                ctx.fill(Path(roundedRect: r, cornerRadius: w / 2), with: .color(ink.opacity(played ? 0.95 : 0.35)))
            }
        }
        .animation(.linear(duration: 0.05), value: at)
    }
}

// ---------- full screen: a picture, or a video ----------

struct ChatViewer: View {
    var a: Attachment
    @Environment(\.dismiss) private var dismiss
    @State private var sharing: ChatShareItem?
    @State private var drag: CGFloat = 0
    @State private var zoomed = false

    var body: some View {
        let fade = max(0.35, 1 - abs(drag) / 420)
        ZStack {
            Color.black.opacity(fade).ignoresSafeArea()
            Group {
                if a.kind == "video" { ChatVideo(a: a) } else { ChatZoomPicture(a: a, zoomed: $zoomed).dragsOut(a) }
            }
            .offset(y: drag)
            .scaleEffect(max(0.86, 1 - abs(drag) / 1800))
            .ignoresSafeArea(edges: a.kind == "video" ? [] : .all)
        }
        // Pulled down (or up), it goes back to the chat.
        .simultaneousGesture(DragGesture(minimumDistance: 24).onChanged { g in
            guard !zoomed, abs(g.translation.height) > abs(g.translation.width) else { return }
            drag = g.translation.height
        }.onEnded { g in
            guard !zoomed else { drag = 0; return }
            if abs(drag) > 120 || abs(g.predictedEndTranslation.height) > 500 && abs(drag) > 30 { dismiss() } else {
                withAnimation(.spring(response: 0.32, dampingFraction: 0.8)) { drag = 0 }
            }
        })
        .overlay(alignment: .top) {
            HStack {
                IconBtn(Ph.x, "Close", tint: .white, background: .white.opacity(0.16)) { dismiss() }
                Spacer()
                if a.kind != "gif" {
                    IconBtn(Ph.shareNetwork, "Share or save", tint: .white, background: .white.opacity(0.16)) {
                        Task { sharing = await ChatShareItem.of(a) }
                    }
                }
            }
            .padding(.horizontal, 12).padding(.top, 6)
            .opacity(drag == 0 ? 1 : 0)
        }
        .sheet(item: $sharing) { ChatShare(items: [$0.url]).presentationDetents([.medium, .large]) }
        .presentationBackground(.clear)
        .statusBarHidden()
    }
}

private struct ChatVideo: View {
    var a: Attachment
    @State private var player: AVPlayer?
    @State private var problem: String?

    var body: some View {
        ZStack {
            if let player { VideoPlayer(player: player) } else if let problem {
                Text(problem).type(Txt.small.color(.white.opacity(0.8))).multilineTextAlignment(.center).padding(32)
            } else {
                Dots(color: .white)
            }
        }
        .padding(.top, 52)
        .task {
            do {
                let file = try await ChatFiles.local(a)
                ChatPlayer.shared.stop()
                try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
                let p = AVPlayer(url: file)
                player = p
                p.play()
            } catch {
                problem = (error as? ApiError)?.saying ?? "That video can’t be played."
            }
        }
        .onDisappear { player?.pause() }
    }
}

/// A picture that can be pinched and double-tapped larger.
private struct ChatZoomPicture: View {
    var a: Attachment
    @Binding var zoomed: Bool
    @State private var image: UIImage?

    var body: some View {
        ZStack {
            if let image { ChatZoom(image: image, zoomed: $zoomed) } else {
                // What the chat showed, until the whole picture is here.
                ChatPicture(a: a, preview: a.kind == "gif", pixels: 720, fit: true)
            }
        }
        .task {
            if let file = ChatFiles.localFile(a), let d = try? Data(contentsOf: file) { image = Pictures.decode(d, pixels: 0); return }
            image = await Pictures.shared.image(chatSrc(a), pixels: 0)
        }
        .accessibilityLabel(a.name.isBlank ? "Picture" : a.name)
    }
}

private struct ChatZoom: UIViewRepresentable {
    var image: UIImage
    @Binding var zoomed: Bool

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> UIScrollView {
        let s = UIScrollView()
        s.delegate = context.coordinator
        s.maximumZoomScale = 5
        s.minimumZoomScale = 1
        s.showsVerticalScrollIndicator = false
        s.showsHorizontalScrollIndicator = false
        s.contentInsetAdjustmentBehavior = .never
        s.backgroundColor = .clear
        s.bouncesZoom = true
        // The system would blur the picture's top, as under a bar.
        if #available(iOS 26.0, *) { s.topEdgeEffect.isHidden = true; s.bottomEdgeEffect.isHidden = true }
        let v = UIImageView(image: image)
        v.contentMode = .scaleAspectFit
        v.translatesAutoresizingMaskIntoConstraints = false
        s.addSubview(v)
        NSLayoutConstraint.activate([
            v.leadingAnchor.constraint(equalTo: s.contentLayoutGuide.leadingAnchor), v.trailingAnchor.constraint(equalTo: s.contentLayoutGuide.trailingAnchor),
            v.topAnchor.constraint(equalTo: s.contentLayoutGuide.topAnchor), v.bottomAnchor.constraint(equalTo: s.contentLayoutGuide.bottomAnchor),
            v.widthAnchor.constraint(equalTo: s.frameLayoutGuide.widthAnchor), v.heightAnchor.constraint(equalTo: s.frameLayoutGuide.heightAnchor),
        ])
        context.coordinator.view = v
        let twice = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.twice(_:)))
        twice.numberOfTapsRequired = 2
        s.addGestureRecognizer(twice)
        return s
    }

    func updateUIView(_ s: UIScrollView, context: Context) {
        context.coordinator.parent = self
        if context.coordinator.view?.image !== image { context.coordinator.view?.image = image }
    }

    final class Coordinator: NSObject, UIScrollViewDelegate {
        var parent: ChatZoom
        weak var view: UIImageView?
        init(_ p: ChatZoom) { parent = p }

        func viewForZooming(in scrollView: UIScrollView) -> UIView? { view }

        func scrollViewDidZoom(_ scrollView: UIScrollView) {
            let z = scrollView.zoomScale > 1.01
            if z != parent.zoomed { parent.zoomed = z }
        }

        @objc func twice(_ g: UITapGestureRecognizer) {
            guard let s = g.view as? UIScrollView else { return }
            if s.zoomScale > 1.01 { s.setZoomScale(1, animated: true); return }
            let p = g.location(in: view)
            let w = s.bounds.width / 2.5, h = s.bounds.height / 2.5
            s.zoom(to: CGRect(x: p.x - w / 2, y: p.y - h / 2, width: w, height: h), animated: true)
        }
    }
}

/// The phone's own share sheet for a file: save it, send it on, open it elsewhere.
struct ChatShare: UIViewControllerRepresentable {
    var items: [Any]

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }

    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}

/// A message's file, here on the phone and ready to be passed on.
struct ChatShareItem: Identifiable {
    let url: URL
    var id: String { url.absoluteString }

    @MainActor
    static func of(_ a: Attachment) async -> ChatShareItem? {
        do { return ChatShareItem(url: try await ChatFiles.local(a)) } catch {
            Toast.show((error as? ApiError)?.saying ?? "That file can’t be fetched right now.")
            return nil
        }
    }
}
