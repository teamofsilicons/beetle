import SwiftUI

/// A call, opened from its card in a chat: who was on it and when they came and left, its recording, what was said, and
/// a voicemail. Each only as far as Silicon Ring lets this person have it. What Beetle said last is kept on the device.
struct CallPastSheet: View {
    private let api = Beetle.api
    var m: ChatModel
    var card: ChatCall
    /// Calls the chat again, with video or not. Nil: nobody here to call.
    var callBack: ((Bool) -> Void)?
    @State private var past: CallPast?
    @State private var problem: String?
    @State private var recording: CallRecording?
    /// It was asked back from the archive, and that is on its way to Ring.
    @State private var asking = false
    @State private var sound = CallSound()
    @State private var voice = CallSound()
    @State private var q = ""

    private var call: ChatCall { past?.call ?? card }
    private var at: String { "/api/calls/\(card.ringid.enc)" }
    private static var kind: String { "opus=\(CallSound.opus ? "1" : "")" }

    private func audio(_ what: String, _ p: CallPast) -> String { "\(at)/\(what)?\(Self.kind)&name=\(p.file(m.title, voicemail: what == "voicemail").enc)" }

    var body: some View {
        ChatTallSheet(.reading) {
            ChatSheetTitle(call.text).padding(.bottom, -8)
            Text(verbatim: CallPast.when(call)).type(Txt.small).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 20).padding(.bottom, 12)
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    if let past { parts(past) } else if let problem {
                        VStack(spacing: 12) {
                            Text(verbatim: problem).type(Txt.small).multilineTextAlignment(.center)
                            Btn("Try again", look: .secondary) { Task { await read() } }
                        }
                        .frame(maxWidth: .infinity).padding(32)
                    } else { Dots(color: Ui.faint).frame(maxWidth: .infinity).padding(40) }
                }
                .padding(.horizontal, 20).padding(.bottom, 20)
            }
            .scrollDismissesKeyboard(.immediately)
            if let past { foot(past) }
        }
        .task { await read() }
        .task(id: recording?.state) { await watch() }
        .task {
            // It is back from the archive, or the call that was opened while it went on is over.
            for await ev in Beetle.repo.events() where (ev.type == "call.recording" && ev.so("ringid") == card.ringid) || (ev.type == "call.log" && ev["call"].so("ringid") == card.ringid) { await read() }
        }
        .onDisappear { sound.stop(); voice.stop() }
    }

    // ---------- what there is ----------

    @ViewBuilder private func parts(_ p: CallPast) -> some View {
        if let v = p.voicemail {
            VStack(alignment: .leading, spacing: 8) {
                if v.ready { CallPlayer(label: v.mine ? "Your voicemail" : "Voicemail", sound: voice, path: audio("voicemail", p), ms: v.ms ?? 0) { save(audio("voicemail", p), p.file(m.title, voicemail: true)) } }
                if !v.text.isBlank { Text(verbatim: v.text).type(Txt.body).textSelection(.enabled) } else if v.waiting { Text("Its words are being written down.").type(Txt.small) }
            }
            .padding(.bottom, 16)
        }
        if let r = recording {
            Group {
                if let words = r.words {
                    HStack(spacing: 10) {
                        PhIcon(Ph.microphone, size: 17, tint: Ui.textMuted)
                        Text(verbatim: words).type(Txt.small.color(Ui.secondary)).frame(maxWidth: .infinity, alignment: .leading)
                        if r.state == "archived" { Btn("Get it back", look: .secondary, busy: asking) { Task { await restore() } } }
                    }
                    .padding(.horizontal, 12).padding(.vertical, 10).background(Ui.muted, in: Shapes.container)
                } else {
                    CallPlayer(label: "Recording", sound: sound, path: audio("audio", p), ms: r.ms ?? p.call.ms ?? 0) { save(audio("audio", p), p.file(m.title)) }
                }
            }
            .padding(.bottom, 16)
        }
        head("People")
        ForEach(p.people) { one in
            HStack(spacing: 10) {
                Avatar(Beetle.repo.faced(one.who), size: Fit.pointer ? 24 : 28)
                Text(verbatim: one.name).type(Txt.body.weight(500)).lineLimit(1)
                Spacer(minLength: 8)
                Text(verbatim: one.words).type(Txt.small).monospacedDigit().multilineTextAlignment(.trailing)
            }
            .frame(minHeight: 34)
            .accessibilityElement(children: .combine)
        }
        if !p.lines.isEmpty { said(p) }
    }

    private func head(_ text: String) -> some View {
        Text(text).type(Txt.small.weight(600).color(Ui.secondary)).padding(.bottom, 6).accessibilityAddTraits(.isHeader)
    }

    @ViewBuilder private func said(_ p: CallPast) -> some View {
        let found = p.found(q), looking = !q.isBlank
        head("What was said").padding(.top, 18)
        HStack(spacing: 10) {
            Field($q, "Search what was said", icon: Ph.magnifyingGlass)
            if looking { Text(found.isEmpty ? "Nothing found" : "\(found.count) found").type(Txt.small).fixedSize() }
        }
        .padding(.bottom, 4)
        ForEach(Array(found.enumerated()), id: \.element.line.id) { i, f in
            let first = looking || i == 0 || found[i - 1].line.from != f.line.from
            HStack(alignment: .top, spacing: 10) {
                ZStack { if first { Avatar(Beetle.repo.faced(f.line.from), size: 24) } }.frame(width: 24)
                VStack(alignment: .leading, spacing: 1) {
                    if first { Text(verbatim: f.line.name).type(Txt.small.weight(500)) }
                    Text(ChatFound.marked(f.words) { $0[$1].backgroundColor = Ui.accent.opacity(0.18) }).type(Txt.body).textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                Group {
                    if recording?.state == "ready" {
                        Button { sound.play(audio("audio", p), from: Double(f.line.ms) / 1000) } label: { time(f.line.ms).padding(.horizontal, 4).padding(.vertical, 2).contentShape(Rectangle()) }
                            .buttonStyle(PlainPress()).tip("Play from \(CallPast.clock(f.line.ms))")
                    } else { time(f.line.ms).padding(.horizontal, 4).padding(.vertical, 2) }
                }
                .padding(.top, first ? 17 : 0)
            }
            .padding(.top, first ? 10 : 2)
        }
    }

    private func time(_ ms: Int) -> some View { Text(CallPast.clock(ms)).type(Txt.tiny.size(12).color(Ui.textMuted)).monospacedDigit() }

    @ViewBuilder private func foot(_ p: CallPast) -> some View {
        let back = callBack == nil ? nil : p.call.back
        if !p.lines.isEmpty || back != nil {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 8) { Spacer(minLength: 0); buttons(p, back, words: true) }
                HStack(spacing: 8) { Spacer(minLength: 0); buttons(p, back, words: false) }
            }
            .padding(.horizontal, 20).padding(.vertical, 12)
            .overlay(alignment: .top) { Ui.borderSubtle.frame(height: 1) }
        }
    }

    @ViewBuilder private func buttons(_ p: CallPast, _ back: String?, words: Bool) -> some View {
        if !p.lines.isEmpty {
            Btn("Copy transcript", look: .secondary, icon: Ph.copy) { Board.copy(p.copied); Feel.tap(); Toast.show("Transcript copied.") }
            ShareLink(item: p.copied, subject: Text(verbatim: p.call.text)) {
                HStack(spacing: 8) {
                    PhIcon(Ph.shareNetwork, size: Fit.glyph, tint: Ui.ink)
                    if words { Text("Share").type(Txt.label.color(Ui.ink)).lineLimit(1) }
                }
                .padding(.horizontal, Fit.pointer ? 13 : 16).frame(minHeight: Fit.press)
            }
            .buttonStyle(BtnStyle(look: .secondary)).accessibilityLabel("Share the transcript")
        }
        if let back { Btn(back, look: .primary, icon: p.call.video ? Ph.videoCamera : Ph.phone) { callBack?(p.call.video) } }
    }

    // ---------- reading it ----------

    private func show(_ j: JSON) {
        let p = CallPast(j)
        past = p
        recording = p.recording
        problem = nil
    }

    private func read() async {
        guard let owner = SessionStore.shared.owner else { return }
        problem = nil
        if past == nil, let j = await ChatArchive.shared.past(m.key, card.ringid, owner: owner) { show(j) }
        do {
            let j = try await api.get("\(at)/past?\(Self.kind)")
            guard !Task.isCancelled, owner == SessionStore.shared.owner else { return }
            show(j)
            if CallPast(j).call.over { _ = await ChatArchive.shared.past(m.key, card.ringid, owner: owner, is: j) }
        } catch {
            if Task.isCancelled || error is CancellationError { return }
            // Not theirs to read any more: nothing of it stays.
            if let e = error as? ApiError, [403, 404].contains(e.status) { past = nil; _ = await ChatArchive.shared.past(m.key, card.ringid, owner: owner, is: .null) }
            if past == nil { problem = error.saying }
        }
    }

    /// One that is being made is there in a moment.
    private func watch() async {
        while recording?.state == "making", !Task.isCancelled {
            try? await Task.sleep(for: .seconds(4))
            guard !Task.isCancelled else { return }
            if let j = try? await api.get("\(at)/recording?\(Self.kind)") { recording = j.opt("recording", CallRecording.init) }
        }
    }

    private func restore() async {
        asking = true
        defer { asking = false }
        do { recording = try await api.post("\(at)/recording/restore?\(Self.kind)").opt("recording", CallRecording.init) } catch { Feel.warn(); Toast.show(error.saying) }
    }

    private func save(_ path: String, _ name: String) {
        Toast.show("Saving…")
        Task {
            do { try Open.give(try await OpenFile.fetch(path + "&download=1", name: name)) } catch {
                if error is CancellationError { return }
                Feel.warn()
                Toast.show((error as? ApiError)?.saying ?? "That couldn’t be saved.")
            }
        }
    }
}

/// Plays one sound of a call: how far it is, to drag to another place, and a way to keep it.
private struct CallPlayer: View {
    var label: String
    var sound: CallSound
    var path: String
    var ms: Int
    var save: () -> Void

    var body: some View {
        let all = max(1, Double(ms) / 1000)
        HStack(spacing: 10) {
            IconBtn(sound.playing ? Ph.pause : Ph.play, sound.playing ? "Pause" : "Play", tint: Ui.accentStrong, fill: true, size: Fit.pointer ? 34 : 40, background: Ui.accentSubtle) { sound.toggle(path) }
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Text(label).type(Txt.small.weight(500).color(Ui.ink))
                    Spacer(minLength: 8)
                    Text(verbatim: "\(CallPast.clock(Int(sound.at * 1000))) / \(CallPast.clock(ms))").type(Txt.tiny.size(12)).monospacedDigit()
                }
                GeometryReader { g in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Ui.track)
                        Capsule().fill(Ui.accent).frame(width: g.size.width * min(1, sound.at / all))
                    }
                    .frame(height: 4).frame(maxHeight: .infinity).contentShape(Rectangle())
                    .gesture(DragGesture(minimumDistance: 0).onEnded { d in
                        let to = all * max(0, min(0.999, d.location.x / max(1, g.size.width)))
                        if sound.playing || sound.at > 0 { sound.go(to: to) } else { sound.play(path, from: to) }
                    })
                }
                .frame(height: 14)
                .accessibilityElement().accessibilityLabel(label).accessibilityValue(CallPast.clock(Int(sound.at * 1000)))
                .accessibilityAdjustableAction { sound.go(to: min(all, max(0, sound.at + ($0 == .increment ? 15 : -15)))) }
            }
            IconBtn(Ph.downloadSimple, "Save the \(label.lowercased())", tint: Ui.textMuted, size: Fit.side, action: save)
        }
        .padding(8)
        .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
    }
}
