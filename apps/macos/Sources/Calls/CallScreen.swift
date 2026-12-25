import LiveKit
import SwiftUI

/// The call's window: one of its own, above the others, that comes up by itself when a call rings and never takes
/// the keyboard from what the person is doing. It is wider while there is something to see. Closing it leaves the
/// call on: as a pill in Beetle's window, or with video as a small picture above every app, which is also what it
/// becomes while Beetle is behind them.
@MainActor
final class CallWindow: NSObject, NSWindowDelegate {
    static let shared = CallWindow()
    private var panel: NSPanel?
    private var wide = false
    private let small = CallSmall()

    /// Shows what there is to show of the call now, where it belongs, and puts the rest away.
    func look() {
        let c = Beetle.calls
        let asks = c.card != nil || c.incoming != nil
        let behind = !NSApp.isActive
        // Once small it stays small behind the others: a camera that goes off there brings up no bigger window.
        let little = c.now != nil && !asks && (behind || !c.expanded) && (c.showsVideo || c.small && behind)
        if c.small != little { c.small = little }
        if little { small.show() } else { small.hide() }
        guard !little, asks || (c.now != nil && c.expanded) else { panel?.orderOut(nil); return }
        let p = panel ?? make()
        shape(p, wide: c.showsVideo)
        if !p.isVisible { p.orderFrontRegardless() }
    }

    private func make() -> NSPanel {
        let p = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 340, height: 500), styleMask: [.titled, .closable, .resizable, .fullSizeContentView, .nonactivatingPanel], backing: .buffered, defer: false)
        p.titlebarAppearsTransparent = true
        p.titleVisibility = .hidden
        p.title = "Call"
        p.isMovableByWindowBackground = true
        p.level = .floating
        p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        p.hidesOnDeactivate = false
        p.isReleasedWhenClosed = false
        p.becomesKeyOnlyIfNeeded = true
        p.contentMinSize = NSSize(width: 300, height: 440)
        p.standardWindowButton(.miniaturizeButton)?.isHidden = true
        p.standardWindowButton(.zoomButton)?.isHidden = true
        let host = NSHostingView(rootView: CallScreen(calls: Beetle.calls).ignoresSafeArea().tint(Ui.accent))
        host.sizingOptions = []
        host.safeAreaRegions = []   // The bar is Beetle's own: nothing may spread up into it.
        p.contentView = host
        p.delegate = self
        if !p.setFrameUsingName("beetle.call"), let s = NSScreen.main?.visibleFrame { p.setFrameOrigin(NSPoint(x: s.maxX - 356, y: s.maxY - 516)) }
        panel = p
        return p
    }

    /// Wide while there is video, held by its top right corner; each of the two is where and as big as it was left.
    private func shape(_ p: NSPanel, wide: Bool) {
        guard wide != self.wide else { return }
        self.wide = wide
        let was = p.frame
        p.contentMinSize = wide ? NSSize(width: 460, height: 340) : NSSize(width: 300, height: 440)
        // A picture that is dragged must not take the window with it (MoveArea moves it by the rest).
        p.isMovableByWindowBackground = !wide
        p.standardWindowButton(.zoomButton)?.isHidden = !wide
        var to = NSRect(x: 0, y: 0, width: wide ? 800 : 340, height: wide ? 520 : 500)
        if let kept = UserDefaults.standard.string(forKey: Self.place(wide)).map(NSRectFromString), kept.width > 0, NSScreen.screens.contains(where: { $0.visibleFrame.intersects(kept) }) { to = kept } else {
            to.origin = NSPoint(x: was.maxX - to.width, y: was.maxY - to.height)
            if let s = (p.screen ?? NSScreen.main)?.visibleFrame { to.origin = NSPoint(x: max(s.minX + 8, min(to.minX, s.maxX - to.width - 8)), y: max(s.minY + 8, min(to.minY, s.maxY - to.height - 8))) }
        }
        p.setFrame(to, display: true, animate: p.isVisible && !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)
    }

    private static func place(_ wide: Bool) -> String { wide ? "beetle.call.wide" : "beetle.call.narrow" }

    private func keep() {
        guard let p = panel, p.isVisible else { return }
        UserDefaults.standard.set(NSStringFromRect(p.frame), forKey: Self.place(wide))
        if !wide { p.saveFrame(usingName: "beetle.call") }
    }

    /// Only what the person did themself is kept: a drag or a resize, not what `shape` does.
    func windowDidMove(_ n: Notification) { if NSEvent.pressedMouseButtons & 1 == 1 { keep() } }
    func windowDidEndLiveResize(_ n: Notification) { keep() }

    /// Its close button: a call that rings goes on ringing in the notification, one that is on goes on as a pill.
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        let c = Beetle.calls
        if c.card != nil { c.notNow() }
        if let r = c.incoming { c.silence(r) }
        c.expanded = false
        look()
        return false
    }
}

/// What the call's window holds: a call ringing here, the notice before one, the call itself, and how it ended.
struct CallScreen: View {
    var calls: Calls

    private enum Foot: Equatable {
        case incoming(Ringing)
        case live
        case over
        case card(CallCard)
    }

    /// Who the screen is about, read from whichever of a call, a ring or a waiting call there is.
    private struct Face: Equatable {
        var who = Who()
        var title = ""
        var group = false
        var words = ""
        var clockFrom: Date?
        var pulse = false
        var on = false
        var people: [CallFace] = []
        var line: String?
        var warn = false
        /// Somebody else's camera is on: their picture is the window.
        var video = false
    }

    private var foot: Foot? {
        if let card = calls.card { return .card(card) }
        if let r = calls.incoming, calls.now.map(\.over) ?? true { return .incoming(r) }
        if let ui = calls.now { return ui.over ? .over : .live }
        return nil
    }

    private var face: Face {
        if let card = calls.card, card.ask != .answered {
            switch card.ask {
            case .place(_, let title, let who, let group, _): return Face(who: who, title: title.isBlank ? who.label : title, group: group)
            case .answer(let r, _): return Face(who: r.from, title: r.from.label, words: Calls.wordsFor(r), pulse: true)
            case .move(let e): return Face(who: e.who, title: e.title, group: e.group)
            case .answered: break
            }
        }
        if let r = calls.incoming, calls.now.map(\.over) ?? true {
            return Face(who: r.from, title: r.from.label, words: Calls.wordsFor(r), pulse: true)
        }
        guard let ui = calls.now else { return Face() }
        let on = ui.phase == .on && ui.joined
        return Face(
            who: ui.who, title: ui.title.isBlank ? ui.who.label : ui.title, group: ui.group, words: ui.words,
            clockFrom: on ? ui.answeredAt : nil, pulse: ui.phase == .starting || ui.phase == .ringing || ui.phase == .joining,
            on: on, people: ui.people, line: ui.note ?? (ui.over ? nil : ui.heard), warn: ui.note != nil, video: calls.seesVideo)
    }

    /// With somebody's camera on, what can be pressed goes away by itself, and comes back as the pointer moves.
    @State private var controls = true
    @State private var touched = 0
    @State private var overControls = false
    /// How much of the bottom the buttons take, for this Mac's own picture to stay clear of.
    @State private var footHigh: CGFloat = 0
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOver

    var body: some View {
        let face = face
        let foot = foot
        let colour = CallLook.colour(face.who, group: face.group)
        let filmed = face.video && foot == .live
        let bare = filmed && !controls && !voiceOver
        ZStack {
            // (Small, above the other apps, it is drawn there, and asked for at that size.)
            if filmed, !calls.small {
                CallPictures(calls: calls, insets: EdgeInsets(top: 44, leading: 0, bottom: bare ? 0 : footHigh, trailing: 0)).transition(.opacity)
                MoveArea { controls.toggle(); touched += 1 }
            }
            GeometryReader { g in
                Group { if filmed { over(face, g.size, bare: bare) } else { upright(face, foot, colour, g.size) } }
                    .frame(width: g.size.width, height: g.size.height)
                if foot == .live, !calls.small, let own = calls.ownCamera {
                    CallOwnPicture(camera: own, top: 40, bottom: bare ? 8 : footHigh).id(ObjectIdentifier(own.track)).transition(.opacity)
                }
                if foot == .live, !bare, calls.now?.phase == .on, calls.sent == nil, !calls.targets.isEmpty || calls.ringCanTake {
                    CallSendMenu(calls: calls, filmed: filmed).onHover { overControls = $0 }
                        .padding(8).frame(maxWidth: .infinity, alignment: .trailing).transition(.opacity)
                }
            }
        }
        .background(CallLook.wash(face.who, group: face.group))
        .onContinuousHover { h in
            guard filmed else { return }
            switch h {
            case .active: controls = true; touched += 1
            case .ended: touched += 1
            }
        }
        // Three seconds after the pointer last moved, unless it rests on them.
        .task(id: [filmed ? 1 : 0, controls ? 1 : 0, touched, overControls ? 1 : 0]) {
            guard filmed, controls, !overControls else { return }
            try? await Task.sleep(for: .seconds(3))
            if !Task.isCancelled { controls = false }
        }
        .onChange(of: filmed) { controls = true }
        .animation(.easeInOut(duration: 0.25), value: bare)
        .animation(.easeInOut(duration: 0.3), value: filmed)
        .animation(.spring(response: 0.42, dampingFraction: 0.86), value: foot)
        .animation(.easeInOut(duration: 0.25), value: face.words)
        .animation(.spring(response: 0.4, dampingFraction: 0.85), value: face.line)
        .animation(.spring(response: 0.4, dampingFraction: 0.85), value: face.people)
    }

    private func upright(_ face: Face, _ foot: Foot?, _ colour: Color, _ size: CGSize) -> some View {
        // The notice is long: in a small window it takes the place of the name, which its heading says, and if need be of the face.
        var long = false
        if case .card(.notice) = foot { long = size.height < 660 }
        let avatar = long ? 84 : min(150, max(84, min(size.width, size.height) * 0.3))
        return VStack(spacing: 0) {
            Spacer(minLength: 34).frame(maxHeight: 60)
            if !long || size.height >= (Beetle.prefs.callNotice.agreedBefore ? 560 : 495) { portrait(face, colour, avatar) }
            if !long { names(face) }
            if !face.people.isEmpty {
                CallFaces(people: face.people, roomy: size.width >= 560 && size.height >= 640, width: size.width)
                    .padding(.top, 14).transition(.opacity.combined(with: .scale(scale: 0.9)))
            }
            heard(face, width: size.width)
            Spacer(minLength: 12)
            VStack(spacing: 0) {
                if foot == .live { CallLines(calls: calls).padding(.bottom, 12) }
                under(foot, face)
                if !long { recorded(size).padding(.bottom, 12).padding(.top, 2) }
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { footHigh = $0 }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    /// Over a picture that fills the window: who it is at the top, the buttons at the bottom.
    private func over(_ face: Face, _ size: CGSize, bare: Bool) -> some View {
        VStack(spacing: 0) {
            HStack(spacing: 6) {
                Circle().fill(Ui.danger).frame(width: 6, height: 6)
                Text(verbatim: face.title).type(Txt.small.color(Ui.ink)).lineLimit(1)
                if let from = face.clockFrom { CallClock(from: from).type(Txt.small.color(Ui.secondary)) }
            }
            .padding(.horizontal, 10).padding(.vertical, 5).background(Ui.background.opacity(0.92), in: Shapes.control)
            .padding(.horizontal, 80).padding(.top, 8).allowsHitTesting(false)
            .accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0).allowsHitTesting(false)
            VStack(spacing: 0) {
                if face.warn || !bare { heard(face, width: size.width).padding(.bottom, 8).allowsHitTesting(false) }
                CallLines(calls: calls).padding(.bottom, 8)
                if !bare {
                    VStack(spacing: 0) {
                        liveFoot.padding(.top, 14)
                        recorded(size).padding(.bottom, 10).padding(.top, 6)
                    }
                    .frame(maxWidth: 440)
                    .background(Ui.background.opacity(0.94), in: Shapes.overlay)
                    .onHover { overControls = $0 }
                    .padding(.horizontal, 10).padding(.bottom, 10)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { if !bare { footHigh = $0 } }
        }
    }

    /// Whoever it is with, and the rings around them, which take no room of their own.
    private func portrait(_ face: Face, _ colour: Color, _ avatar: CGFloat) -> some View {
        let ring = avatar * 1.9
        return Avatar(face.who, size: avatar, group: face.group)
            .overlay { Shapes.AvatarRim(out: -1.5).stroke(Ui.background, lineWidth: 3) }
            .scaleEffect(face.on && calls.voice ? 1.03 : 1)
            .animation(.spring(response: 0.3, dampingFraction: 0.6), value: calls.voice)
            .frame(minHeight: avatar + 20, maxHeight: ring)
            .background {
                CallPulse(colour: colour, size: avatar, ringing: face.pulse, on: face.on, voice: calls.voice).frame(width: ring, height: ring)
            }
    }

    @ViewBuilder private func names(_ face: Face) -> some View {
        Text(verbatim: face.title)
            .type(Txt.display).multilineTextAlignment(.center).lineLimit(2).minimumScaleFactor(0.7)
            .padding(.horizontal, 20).accessibilityAddTraits(.isHeader)
        Group {
            if let from = face.clockFrom { CallClock(from: from).type(Txt.body.color(Ui.secondary)) } else {
                Text(verbatim: face.words).type(Txt.body.color(Ui.secondary)).multilineTextAlignment(.center).id(face.words).transition(.opacity)
            }
        }
        .padding(.top, 4).padding(.horizontal, 24).frame(minHeight: 24, alignment: .top)
    }

    /// What was last said on the call, or what is wrong with it.
    @ViewBuilder private func heard(_ face: Face, width: CGFloat) -> some View {
        if let line = face.line {
            Text(verbatim: line)
                .type(Txt.small.color(face.warn ? Ui.warning : Ui.secondary)).multilineTextAlignment(.center).lineLimit(3)
                .padding(.horizontal, 12).padding(.vertical, 8)
                .background(Ui.background.opacity(0.72), in: Shapes.container)
                .frame(maxWidth: min(440, max(240, width - 40)))
                .padding(.top, 14)
                .id(line)
                .transition(.asymmetric(insertion: .move(edge: .bottom).combined(with: .opacity), removal: .opacity))
        }
    }

    private func under(_ foot: Foot?, _ face: Face) -> some View {
        Group {
            switch foot {
            case .incoming(let r): incomingFoot(r).padding(.bottom, 20)
            case .live: liveFoot.padding(.bottom, 16)
            case .over: CallRound(icon: Ph.x, label: "Close", back: Ui.background, ink: Ui.ink) { calls.end() }.padding(.bottom, 16)
            case .card(let card): CallCardView(card: card, calls: calls, face: (face.title, face.who.label), tight: true)
            case nil: EmptyView()
            }
        }
        .frame(maxWidth: 380)
        .transition(.opacity.combined(with: .offset(y: 14)))
    }

    private func recorded(_ size: CGSize) -> some View {
        HStack(spacing: 6) {
            Circle().fill(Ui.danger).frame(width: 6, height: 6)
            Text(calls.showsVideo && size.width >= 460 ? "Recorded and transcribed by Silicon Ring, without the video" : "Recorded and transcribed by Silicon Ring").type(Txt.tiny).lineLimit(1).minimumScaleFactor(0.8)
        }
        .padding(.horizontal, 12).accessibilityElement(children: .combine)
    }

    private func incomingFoot(_ r: Ringing) -> some View {
        HStack(spacing: r.video ? 14 : 44) {
            CallRound(icon: Ph.phoneDisconnect, label: "Decline", back: Ui.dangerFill, ink: .white, size: 60, fill: true) { calls.decline(r) }
            // A video call can be taken with sound only: the camera then stays off.
            CallRound(icon: Ph.phone, label: r.video ? "Sound only" : "Answer", back: Ui.green.fill, ink: .white, size: 60, fill: true, beckons: !r.video) { calls.answer(r) }
            if r.video {
                CallRound(icon: Ph.videoCamera, label: "Video", back: Ui.green.fill, ink: .white, size: 60, fill: true, beckons: true) {
                    NSApp.activate(ignoringOtherApps: true)
                    calls.answer(r, camera: true)
                }
            }
        }
    }

    @ViewBuilder private var liveFoot: some View {
        if let ui = calls.now {
            HStack(alignment: .top, spacing: ui.canVideo ? 4 : 18) {
                CallRound(icon: ui.silent ? Ph.microphoneSlash : Ph.microphone, label: ui.silent ? "Unmute" : "Mute", back: ui.silent ? Ui.ink : Ui.background, ink: ui.silent ? Ui.background : Ui.ink, size: 52) {
                    calls.setMuted(!ui.silent)
                }
                .keyboardShortcut("m", modifiers: [.command, .shift])
                .accessibilityValue(ui.micOff ? "The microphone is off" : ui.muted ? "Muted" : "Not muted")
                if ui.canVideo {
                    CallRound(icon: calls.camera ? Ph.videoCamera : Ph.videoCameraSlash, label: "Camera", back: calls.camera ? Ui.ink : Ui.background, ink: calls.camera ? Ui.background : Ui.ink, size: 52) {
                        NSApp.activate(ignoringOtherApps: true)
                        calls.setCamera(!calls.camera)
                    }
                    .keyboardShortcut("v", modifiers: [.command, .shift])
                    .accessibilityLabel(calls.camera ? "Turn the camera off" : "Turn the camera on")
                }
                CallRound(icon: Ph.phoneDisconnect, label: "Hang up", back: Ui.dangerFill, ink: .white, size: ui.canVideo ? 52 : 60, fill: true) { calls.end() }
                CallDevices(calls: calls)
            }
        }
    }
}

/// Which speakers and which microphone the call uses, and which camera.
private struct CallDevices: View {
    var calls: Calls

    var body: some View {
        let audio = AudioManager.shared
        let cameras = calls.now?.canVideo == true ? CallCameras.all : []
        let label = cameras.isEmpty ? "Sound" : "Devices"
        VStack(spacing: 8) {
            Menu {
                Section("Speaker") {
                    ForEach(audio.outputDevices, id: \.deviceId) { d in Toggle(d.name, isOn: Binding(get: { audio.outputDevice.deviceId == d.deviceId }, set: { _ in audio.outputDevice = d })) }
                }
                Section("Microphone") {
                    ForEach(audio.inputDevices, id: \.deviceId) { d in Toggle(d.name, isOn: Binding(get: { audio.inputDevice.deviceId == d.deviceId }, set: { _ in audio.inputDevice = d })) }
                }
                if !cameras.isEmpty {
                    Section("Camera") {
                        ForEach(cameras) { c in Toggle(c.name, isOn: Binding(get: { CallCameras.chosen == c.id }, set: { _ in calls.chooseCamera(c.id) })) }
                    }
                }
            } label: {
                PhIcon(cameras.isEmpty ? Ph.speakerHigh : Ph.slidersHorizontal, size: 22, tint: Ui.ink).frame(width: 52, height: 52).background(Ui.background, in: Circle())
                    .overlay { Circle().strokeBorder(Ui.border, lineWidth: 1) }.contentShape(Circle()).aloneInMenu()
            }
            .menuStyle(.button).buttonStyle(CallPress()).menuIndicator(.hidden).fixedSize()
            .accessibilityLabel(cameras.isEmpty ? "Speaker and microphone" : "Speaker, microphone and camera")
            Text(label).type(Txt.tiny.color(Ui.secondary)).accessibilityHidden(true)
        }
        .frame(width: 80)
    }
}

/// The call while its window is closed: a pill at the top of Beetle's (with video, a small picture of its own).
struct CallHost: View {
    var body: some View {
        let calls = Beetle.calls
        VStack {
            if let ui = calls.now, !calls.expanded, !calls.small { CallPill(ui: ui) { calls.expanded = true }.padding(.top, 9).transition(.move(edge: .top).combined(with: .opacity)) }
            else if let e = calls.elsewhere, !calls.busy, calls.offered?.ringid != e.ringid { CallElsewherePill(call: e, move: { calls.moveHere() }, leave: { calls.leaveThere() }).padding(.top, 9).transition(.move(edge: .top).combined(with: .opacity)) }
            Spacer()
        }
        .animation(.spring(response: 0.4, dampingFraction: 0.85), value: calls.expanded)
        .animation(.spring(response: 0.4, dampingFraction: 0.85), value: calls.now == nil)
        .animation(.spring(response: 0.4, dampingFraction: 0.85), value: calls.elsewhere)
    }
}

private extension Color {
    /// This with some of another in it, in light and in dark.
    func blended(with other: Color, by part: CGFloat) -> Color {
        Color(nsColor: NSColor(name: nil) { look in
            var a = NSColor.clear, b = NSColor.clear
            look.performAsCurrentDrawingAppearance { a = NSColor(self).usingColorSpace(.sRGB) ?? a; b = NSColor(other).usingColorSpace(.sRGB) ?? b }
            return a.blended(withFraction: part, of: b) ?? a
        })
    }
}

/// The colours a call takes from who it is with: a silicon's creature, a person's or a group's tone.
enum CallLook {
    static func colour(_ who: Who, group: Bool) -> Color {
        if group { return toneOf(who.id.isBlank ? who.name : who.id).fill }
        if who.isSilicon { return Creature.look(who.creature).colors[0].color }
        return toneOf(who.uuid ?? who.id).fill
    }

    /// The screen behind a call: Beetle's white with a little of that colour, flat.
    static func wash(_ who: Who, group: Bool) -> Color {
        if group { return Ui.background.blended(with: toneOf(who.id.isBlank ? who.name : who.id).tint, by: 0.75) }
        if who.isSilicon { return Ui.background.blended(with: Creature.look(who.creature).colors[0].color, by: 0.11) }
        return Ui.background.blended(with: toneOf(who.uuid ?? who.id).tint, by: 0.75)
    }
}

/// Rings going out from the face while it rings; one ring that breathes with the voice once it is on.
/// Each follows the face's own edge, so it is as wide all the way round.
private struct CallPulse: View {
    var colour: Color
    /// How big the face in the middle is.
    var size: CGFloat
    var ringing: Bool
    var on: Bool
    var voice: Bool
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        ZStack {
            if ringing && !still {
                TimelineView(.animation) { t in
                    let now = t.date.timeIntervalSinceReferenceDate
                    Canvas { g, area in
                        let face = CGRect(x: (area.width - size) / 2, y: (area.height - size) / 2, width: size, height: size)
                        for i in 0..<3 {
                            let p = (now / 2.4 + Double(i) / 3).truncatingRemainder(dividingBy: 1)
                            let ease = 1 - p
                            g.stroke(Shapes.AvatarRim(out: p * size * 0.42).path(in: face), with: .color(colour.opacity(0.34 * ease * ease)), lineWidth: 1.5)
                        }
                    }
                }
                .transition(.opacity)
            } else if ringing {
                Shapes.AvatarRim(out: size * 0.15).stroke(colour.opacity(0.25), lineWidth: 1.5).frame(width: size, height: size)
            }
            if on {
                Shapes.AvatarRim(out: size * (voice && !still ? 0.12 : 0.05)).fill(colour.opacity(voice ? 0.2 : 0.1))
                    .frame(width: size, height: size)
                    .animation(.spring(response: 0.32, dampingFraction: 0.55), value: voice)
                    .transition(.opacity.combined(with: .scale(scale: 0.9)))
            }
        }
        .animation(.easeInOut(duration: 0.35), value: ringing)
        .animation(.easeInOut(duration: 0.35), value: on)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// How long the call has been on.
struct CallClock: View {
    var from: Date

    var body: some View {
        TimelineView(.periodic(from: from, by: 1)) { t in
            let ms = Int(max(0, t.date.timeIntervalSince(from)) * 1000)
            Text(When.duration(ms: ms))
                .monospacedDigit()
                .contentTransition(.numericText(countsDown: false))
                .animation(.snappy(duration: 0.25), value: ms / 1000)
                .accessibilityLabel("On the call for \(ms / 60_000) minutes \(ms / 1000 % 60) seconds")
        }
    }
}

/// The others on a call of several: bright once on it, pale while still rung. A row of faces on a
/// phone; with room (an iPad, an unfolded phone), everyone with their name.
private struct CallFaces: View {
    var people: [CallFace]
    var roomy: Bool
    var width: CGFloat

    var body: some View {
        Group {
            if roomy { grid } else { row }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
    }

    private var row: some View {
        let fits = min(8, max(3, Int((width - 48) / 40)))
        let shown = people.count > fits ? fits - 1 : people.count
        return HStack(spacing: 4) {
            ForEach(people.prefix(shown)) { f in
                Avatar(f.who, size: 32)
                    .opacity(f.on ? 1 : 0.45)
                    .background { Shapes.AvatarRim(out: 2).fill(Ui.background) }
                    .padding(2)
            }
            if people.count > shown {
                Text("+\(people.count - shown)").type(Txt.tiny.color(Ui.secondary))
                    .frame(width: 32, height: 32)
                    .background { Shapes.AvatarRim(out: 2).fill(Ui.background) }
                    .padding(2)
            }
        }
    }

    private var grid: some View {
        let tile: CGFloat = 104
        let most = max(3, Int(min(width - 64, 660) / tile))
        let shown = Array(people.prefix(most * 2))
        return LazyVGrid(columns: Array(repeating: GridItem(.fixed(tile), spacing: 0), count: min(most, max(1, shown.count))), spacing: 14) {
            ForEach(shown) { f in
                VStack(spacing: 6) {
                    Avatar(f.who, size: 56)
                        .background { Shapes.AvatarRim(out: 3).fill(Ui.background) }
                        .padding(3)
                    Text(f.who.label).type(Txt.tiny.color(Ui.secondary)).lineLimit(1)
                }
                .frame(width: tile - 8)
                .opacity(f.on ? 1 : 0.45)
            }
        }
        .fixedSize(horizontal: true, vertical: false)
        .animation(.spring(response: 0.4, dampingFraction: 0.85), value: people)
    }

    private var label: String {
        let on = people.filter(\.on).map(\.who.label)
        let rung = people.filter { !$0.on }.map(\.who.label)
        return [on.isEmpty ? nil : "On the call: \(Calls.namesOf(on))", rung.isEmpty ? nil : "Ringing: \(Calls.namesOf(rung))"].compactMap { $0 }.joined(separator: ". ")
    }
}

/// A round button of the call screen, with its word under it.
struct CallRound: View {
    var icon: String
    var label: String
    var back: Color
    var ink: Color
    var size: CGFloat = 64
    var fill = false
    /// Sways a little, to be picked up (Answer).
    var beckons = false
    var action: () -> Void
    @State private var sway = false
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        VStack(spacing: 8) {
            Button(action: action) {
                PhIcon(icon, size: size * 0.42, tint: ink, fill: fill)
                    .rotationEffect(.degrees(beckons && sway ? 14 : beckons ? -8 : 0))
                    .frame(width: size, height: size)
                    .background(back, in: Circle())
                    .overlay { if back == Ui.background { Circle().strokeBorder(Ui.border, lineWidth: 1) } }
                    .contentShape(Circle())
            }
            .buttonStyle(CallPress())
            .accessibilityLabel(label)
            Text(label).type(Txt.tiny.color(Ui.secondary)).lineLimit(1).frame(width: size + 28).accessibilityHidden(true)
        }
        .animation(.spring(response: 0.3, dampingFraction: 0.75), value: back)
        .onAppear {
            guard beckons, !still else { return }
            withAnimation(.easeInOut(duration: 0.55).repeatForever(autoreverses: true)) { sway = true }
        }
    }
}

struct CallPress: ButtonStyle {
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.9 : 1)
            .brightness(configuration.isPressed ? -0.06 : 0)
            .opacity(enabled ? 1 : 0.4)
            .animation(.spring(response: 0.22, dampingFraction: 0.6), value: configuration.isPressed)
    }
}

/// What stands before a call: Ring's recording notice, or the microphone refused.
private struct CallCardView: View {
    var card: CallCard
    var calls: Calls
    /// The call's title, and who it is with.
    var face: (title: String, name: String)
    /// Little height to spare.
    var tight = false

    var body: some View {
        VStack(spacing: 0) {
            switch card {
            case .notice(let ask):
                Circle().fill(Ui.danger).frame(width: 10, height: 10)
                Text(verbatim: heading(ask)).type(Txt.title).multilineTextAlignment(.center).padding(.top, 10)
                if Beetle.prefs.callNotice.agreedBefore { said(CallNotice.changed, Ui.ink).padding(.top, 6) }
                ForEach(CallNotice.words, id: \.self) { said($0).padding(.top, $0 == CallNotice.words[0] ? 6 : 10) }
                Btn(agree(ask), look: .accent, big: true, stretch: true) { calls.agree() }.padding(.top, tight ? 12 : 18)
                Btn("Not now", look: .ghost, stretch: true) { calls.notNow() }.padding(.top, 6)
            case .microphone(let ask):
                PhIcon(Ph.microphoneSlash, size: 26, tint: Ui.danger)
                Text("Beetle needs the microphone").type(Txt.title).multilineTextAlignment(.center).padding(.top, 10)
                Text(ask == .answered ? "Nobody can hear you on this call. Allow the microphone in System Settings." : "Allow it in System Settings, then try again.")
                    .type(Txt.body.color(Ui.secondary)).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true).padding(.top, 6)
                Btn("Open Settings", look: .accent, big: true, stretch: true) { calls.openSettings() }.padding(.top, tight ? 12 : 18)
                Btn("Not now", look: .ghost, stretch: true) { calls.notNow() }.padding(.top, 6)
            }
        }
        .padding(tight ? 14 : 20)
        .frame(maxWidth: .infinity)
        .background(Ui.background, in: Shapes.overlay)
        .overlay { Shapes.overlay.strokeBorder(Ui.border, lineWidth: 1) }
        .padding(.horizontal, 16).padding(.bottom, 10)
    }

    private func said(_ words: String, _ colour: Color = Ui.secondary) -> some View {
        Text(verbatim: words).type(Txt.body.color(colour)).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
    }

    private func heading(_ ask: CallAsk) -> String {
        switch ask {
        case .place: return "Call \(face.title)"
        case .answer: return "Answer \(face.name)"
        case .move: return "Move the call here"
        case .answered: return "Before you speak"
        }
    }

    private func agree(_ ask: CallAsk) -> String {
        switch ask {
        case .place: return "Agree and call"
        case .answer: return "Agree and answer"
        case .move: return "Agree and move it here"
        case .answered: return "Agree and unmute"
        }
    }
}

/// A call that goes on while the carbon does something else: at the top of every page, a tap away.
struct CallPill: View {
    var ui: CallUi
    var open: () -> Void

    private var back: Color {
        if ui.over { return Color(hex: 0x5D6068) }
        return ui.phase == .on && ui.joined ? Color(hex: 0x087C54) : Color(hex: 0x1B1C20)
    }

    var body: some View {
        Button(action: open) {
            HStack(spacing: 8) {
                Avatar(ui.who, size: 24, group: ui.group)
                Text(ui.title.isBlank ? ui.who.label : ui.title).type(Txt.label.color(.white)).lineLimit(1)
                Group {
                    if ui.phase == .on, ui.joined, let at = ui.answeredAt {
                        CallClock(from: at)
                    } else {
                        Text(ui.phase == .voicemail ? "Voicemail" : ui.words).lineLimit(1)
                    }
                }
                .type(Txt.small.color(.white.opacity(0.78)))
                if ui.silent && !ui.over { PhIcon(Ph.microphoneSlash, size: 14, tint: .white.opacity(0.9)) }
            }
            .padding(.leading, 6).padding(.trailing, 14).padding(.vertical, 6)
            .frame(maxWidth: 340)
            .fixedSize(horizontal: false, vertical: true)
            .background(back, in: Shapes.container)
            .shadow(color: .black.opacity(0.16), radius: 10, y: 4)
            .contentShape(Shapes.container)
        }
        .buttonStyle(CallPress())
        .animation(.easeInOut(duration: 0.25), value: back)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Call with \(ui.title.isBlank ? ui.who.label : ui.title), \(ui.words)")
        .accessibilityHint("Opens the call")
        .accessibilityAddTraits(.isButton)
    }
}

/// A call the carbon is on somewhere else, at the top of whatever page is open, or one they sent to this Mac.
struct CallElsewherePill: View {
    var call: CallElsewhere
    /// It was sent here from another of their devices, and waits to be taken.
    var asked = false
    var video = false
    var move: () -> Void
    var leave: () -> Void

    private var title: String { asked ? "Take your call here?" : "On a call with \(call.title)" }
    private var line: String {
        if asked { return ["\(video ? "Video call with" : "With") \(call.title)", call.device.map { "on \($0)" }].compactMap { $0 }.joined(separator: ", ") }
        return call.here ? "This Mac" : call.device ?? "Another device"
    }

    var body: some View {
        HStack(spacing: 8) {
            Avatar(call.who, size: asked ? 32 : 24, group: call.group)
            VStack(alignment: .leading, spacing: 0) {
                Text(verbatim: title).type(Txt.label).lineLimit(1)
                Text(verbatim: line).type(Txt.tiny).lineLimit(asked ? 2 : 1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button(action: move) {
                Text(asked ? "Take" : call.here ? "Rejoin" : "Move here").type(Txt.label.color(.white)).lineLimit(1).fixedSize()
                    .padding(.horizontal, 12).frame(height: 28).background(Ui.green.ink, in: Shapes.control).contentShape(Shapes.control)
            }
            .buttonStyle(CallPress())
            IconBtn(Ph.x, asked ? "Not here" : "Leave it there", tint: Ui.textMuted, size: 28, action: leave)
        }
        .padding(.leading, 8).padding(.trailing, 5).padding(.vertical, asked ? 9 : 6)
        .frame(maxWidth: asked ? 376 : 360)
        .fixedSize(horizontal: false, vertical: true)
        .background(Ui.background, in: Shapes.container)
        .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
        .shadow(color: .black.opacity(0.12), radius: 10, y: 4)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("\(title) \(line)")
    }
}
