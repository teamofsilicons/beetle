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
            if !long || size.height >= (Beetle.prefs.recordingConsent ? 560 : 495) { portrait(face, colour, avatar) }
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
            // What is to be read and pressed gets its height first; the face has what is left.
            .layoutPriority(1)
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
            .overlay { AvatarRim(out: -1.5).stroke(Ui.background, lineWidth: 3) }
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
