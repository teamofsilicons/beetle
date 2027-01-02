import SwiftUI

/// The call's whole screen: a call ringing here, the notice before one, the call itself, and how it
/// ended. One view for all of them, so whoever it is with stays where they are while what is under
/// them changes.
struct CallScreen: View {
    var calls: Calls
    var model: CallStageModel
    private var route: CallAudioRoute { .shared }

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
        /// What is wrong, or what just became of something they did.
        var line: String?
        /// Somebody else's camera is on: their picture is the screen.
        var video = false
    }

    private var foot: Foot? {
        if let card = calls.card { return .card(card) }
        if let r = calls.incoming, calls.now.map(\.over) ?? true { return .incoming(r) }
        if let ui = calls.now { return ui.over ? .over : .live }
        return nil
    }

    private var face: Face {
        var f = shown
        f.who = Beetle.calls.repo.faced(f.who)
        return f
    }

    private var shown: Face {
        if let card = calls.card, card.ask != .answered {
            switch card.ask {
            case .place(_, let title, let who, let group, _): return Face(who: who, title: title.isBlank ? who.label : title, group: group)
            case .answer(let r, _): return Face(who: r.from, title: r.from.label, words: Calls.wordsFor(r), pulse: true)
            case .move(let e): return Face(who: e.who, title: e.title, words: e.device.map { "On \($0)" } ?? "On another device", pulse: false)
            case .join(let c, let title, let who, _): return Face(who: who, title: title, group: true, words: c.words)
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
            on: on, people: ui.people, line: ui.note, video: calls.seesVideo)
    }

    private var canMinimise: Bool { foot == .live }

    /// How the screen is laid out for the room it has: a phone held upright, a phone on its side,
    /// the narrow outside of a folding phone, an iPad's window at any size.
    private struct Room: Equatable {
        var size: CGSize
        /// Short and wide (a phone on its side): who it is with on the left, the buttons on the right.
        var sideways: Bool { size.width > size.height && size.height < 500 }
        /// Room to name everyone on a call of several.
        var roomy: Bool { size.width >= 600 && size.height >= 700 }
        var avatar: CGFloat {
            if sideways { return min(104, max(72, size.height * 0.28)) }
            if size.height < 620 { return 84 }
            return min(168, max(96, min(size.width, size.height) * 0.32))
        }
        var low: CGFloat { sideways ? 10 : size.height < 620 ? 18 : 36 }
    }

    /// With somebody's camera on, what can be pressed goes away by itself, and comes back on a touch.
    @State private var controls = true
    @State private var touched = 0
    /// The list of devices is open: time to read it.
    @State private var lingers = false
    /// How much of the bottom the buttons take, for this phone's own picture to stay clear of.
    @State private var footHigh: CGFloat = 0
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOver
    @Environment(\.accessibilitySwitchControlEnabled) private var switches

    var body: some View {
        let face = face
        let foot = foot
        let colour = CallLook.colour(face.who, group: face.group)
        let filmed = face.video && foot == .live
        let bare = filmed && !controls && !voiceOver && !switches
        ZStack {
            CallLook.wash(face.who, group: face.group).ignoresSafeArea()
            if filmed { CallPictures(calls: calls, insets: EdgeInsets(top: 48, leading: 0, bottom: bare ? 0 : footHigh, trailing: 0)).transition(.opacity) }
            GeometryReader { g in
                let room = Room(size: g.size)
                Group {
                    if filmed { over(face, room, bare: bare) } else if room.sideways { sideways(face, foot, colour, room) } else { upright(face, foot, colour, room) }
                }
                .frame(width: g.size.width, height: g.size.height)
                if foot == .live, let own = calls.ownCamera {
                    CallOwnPicture(camera: own, top: filmed && bare ? 4 : 52, bottom: filmed ? (bare ? 8 : footHigh) : room.sideways ? 8 : footHigh,
                                   leading: !filmed && room.sideways, flip: calls.flipCamera)
                        .id(ObjectIdentifier(own.track)).transition(.opacity)
                }
                if canMinimise, !bare { corners(filmed: filmed) }
            }
        }
        .contentShape(Rectangle())
        .onTapGesture { if filmed { controls.toggle(); touched += 1 } }
        // Four seconds after they came, or after the last thing pressed.
        .task(id: [filmed ? 1 : 0, controls ? 1 : 0, touched, calls.adding ? 1 : 0]) {
            guard filmed, controls, !calls.adding else { return }
            try? await Task.sleep(for: .seconds(lingers ? 15 : 4))
            if !Task.isCancelled { controls = false; lingers = false }
        }
        .onChange(of: filmed) { controls = true }
        .sheet(isPresented: Binding(get: { calls.adding && foot == .live }, set: { if !$0 { calls.adding = false } })) { CallAdd(calls: calls) }
        .statusBarHidden(bare)
        .animation(.easeInOut(duration: 0.25), value: bare)
        .animation(.easeInOut(duration: 0.3), value: filmed)
        .offset(y: model.drag)
        .opacity(1 - Double(min(model.drag, 400) / 900))
        .gesture(canMinimise ? pull : nil)
        .animation(.spring(response: 0.42, dampingFraction: 0.86), value: foot)
        .animation(.easeInOut(duration: 0.25), value: face.words)
        .animation(.spring(response: 0.4, dampingFraction: 0.85), value: face.line)
        .animation(.spring(response: 0.4, dampingFraction: 0.85), value: face.people)
        .accessibilityAddTraits(.isModal)
        .accessibilityAction(.escape) { if canMinimise { minimise() } }
    }

    /// The way back to the rest of Beetle, and the call's way to another device.
    private func corners(filmed: Bool) -> some View {
        HStack(spacing: 0) {
            if Self.caretAtTheEnd { send(filmed: filmed); Spacer(minLength: 0); caret(filmed: filmed) } else { caret(filmed: filmed); Spacer(minLength: 0); send(filmed: filmed) }
        }
        .padding(.horizontal, 8).padding(.top, 2)
        .transition(.opacity)
    }

    private func caret(filmed: Bool) -> some View {
        IconBtn(Ph.caretDown, "Minimise the call", tint: filmed ? Ui.ink : Ui.secondary, size: 44, background: filmed ? Ui.background.opacity(0.92) : .clear) { minimise() }
    }

    @ViewBuilder private func send(filmed: Bool) -> some View {
        if calls.now?.phase == .on, calls.sent == nil, !calls.targets.isEmpty || calls.ringCanTake {
            CallSendMenu(calls: calls) {
                PhIcon(Ph.devices, size: 22, tint: filmed ? Ui.ink : Ui.secondary).frame(width: 44, height: 44)
                    .background(filmed ? Ui.background.opacity(0.92) : .clear, in: Circle()).contentShape(Circle())
            }
            .simultaneousGesture(TapGesture().onEnded { lingers = true; touched += 1 })
        }
    }

    /// Over a picture that fills the screen: who it is at the top, the buttons at the bottom.
    private func over(_ face: Face, _ room: Room, bare: Bool) -> some View {
        VStack(spacing: 0) {
            HStack(spacing: 6) {
                Circle().fill(Ui.danger).frame(width: 6, height: 6)
                Text(face.title).type(Txt.small.color(Ui.ink)).lineLimit(1)
                if let from = face.clockFrom { CallClock(from: from).type(Txt.small.color(Ui.secondary)) }
            }
            .padding(.horizontal, 10).padding(.vertical, 6).background(Ui.background.opacity(0.92), in: Shapes.control)
            .padding(.horizontal, 60).padding(.top, 8)
            .accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
            VStack(spacing: 0) {
                if face.line != nil { noted(face, width: room.size.width).padding(.bottom, 8) }
                CallLines(calls: calls).padding(.bottom, 8)
                if !bare {
                    VStack(spacing: 0) {
                        liveFoot(min(420, room.size.width - 20)).padding(.top, 14)
                        recorded.padding(.bottom, 8).padding(.top, 6)
                    }
                    .frame(maxWidth: 420)
                    .background(Ui.background.opacity(0.94), in: Shapes.overlay)
                    .padding(.horizontal, 10).padding(.bottom, 6)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { if !bare { footHigh = $0 } }
        }
    }

    /// An iPad's window keeps its own controls in the top leading corner.
    private static let caretAtTheEnd = UIDevice.current.userInterfaceIdiom == .pad

    // ---------- the two layouts ----------

    private func upright(_ face: Face, _ foot: Foot?, _ colour: Color, _ room: Room) -> some View {
        VStack(spacing: 0) {
            Spacer(minLength: canMinimise ? 44 : 12).frame(maxHeight: room.size.height > 760 ? 96 : 84)
            portrait(face, colour, room)
            names(face)
            if !face.people.isEmpty {
                CallFaces(calls: calls, people: face.people, roomy: room.roomy, width: room.size.width)
                    .padding(.top, room.roomy ? 24 : 16)
                    .transition(.opacity.combined(with: .scale(scale: 0.9)))
            }
            noted(face, width: room.size.width)
            Spacer(minLength: 12)
            VStack(spacing: 0) {
                if foot == .live { CallLines(calls: calls).padding(.bottom, 14) }
                under(foot, face, room)
                recorded.padding(.bottom, 10).padding(.top, 2)
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { footHigh = $0 }
            // The notice is read whole where there is room for it: the face gives way first.
            .layoutPriority(1)
        }
        // On a big screen the call keeps together in the middle rather than reaching for the edges.
        .frame(maxWidth: 720, maxHeight: 920)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func sideways(_ face: Face, _ foot: Foot?, _ colour: Color, _ room: Room) -> some View {
        HStack(spacing: 0) {
            VStack(spacing: 0) {
                Spacer(minLength: 0)
                portrait(face, colour, room)
                names(face)
                noted(face, width: room.size.width / 2)
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity)
            VStack(spacing: 0) {
                Spacer(minLength: 0)
                if !face.people.isEmpty {
                    CallFaces(calls: calls, people: face.people, roomy: false, width: room.size.width / 2)
                        .padding(.bottom, 14)
                        .transition(.opacity.combined(with: .scale(scale: 0.9)))
                }
                if foot == .live { CallLines(calls: calls).padding(.bottom, 10) }
                under(foot, face, room)
                if case .card = foot {} else { Spacer(minLength: 0) }
                recorded.padding(.bottom, 6)
            }
            .frame(maxWidth: .infinity)
        }
        .padding(.horizontal, 12)
    }

    // ---------- the pieces ----------

    /// Whoever it is with, and the rings around them. The rings take no room of their own: on a
    /// short screen the face gives way before the buttons do.
    private func portrait(_ face: Face, _ colour: Color, _ room: Room) -> some View {
        let avatar = room.avatar
        let ring = avatar * 1.9
        return Avatar(face.who, size: avatar, group: face.group)
            .overlay { AvatarRim(out: -1.5).stroke(Ui.background, lineWidth: 3) }
            .scaleEffect(face.on && calls.voice ? 1.03 : 1)
            .animation(.spring(response: 0.3, dampingFraction: 0.6), value: calls.voice)
            .frame(minHeight: avatar + 20, maxHeight: room.sideways ? avatar + 44 : ring)
            .background {
                CallPulse(colour: colour, size: avatar, ringing: face.pulse, on: face.on, voice: calls.voice)
                    .frame(width: ring, height: ring)
            }
    }

    @ViewBuilder private func names(_ face: Face) -> some View {
        Text(face.title)
            .type(Txt.display).multilineTextAlignment(.center).lineLimit(2).minimumScaleFactor(0.7)
            .padding(.horizontal, 24)
            .accessibilityAddTraits(.isHeader)
        Group {
            if let from = face.clockFrom {
                CallClock(from: from).type(Txt.body.color(Ui.secondary))
            } else {
                Text(face.words).type(Txt.body.color(Ui.secondary)).multilineTextAlignment(.center)
                    .id(face.words).transition(.opacity)
            }
        }
        .padding(.top, 6).padding(.horizontal, 32)
        .frame(minHeight: 27, alignment: .top)
    }

    /// What is wrong with the call, or became of what they did on it. (What is said on it is never shown.)
    @ViewBuilder private func noted(_ face: Face, width: CGFloat) -> some View {
        if let line = face.line {
            Text(line)
                .type(Txt.small.color(Ui.warning)).multilineTextAlignment(.center).lineLimit(3)
                .padding(.horizontal, 12).padding(.vertical, 8)
                .background(Ui.background.opacity(0.72), in: Shapes.container)
                .frame(maxWidth: min(440, max(240, width - 40)))
                .padding(.top, 20)
                .id(line)
                .transition(.asymmetric(insertion: .move(edge: .bottom).combined(with: .opacity), removal: .opacity))
                .accessibilityLabel(line)
        }
    }

    /// The buttons, or the card that stands before the call. Never wider than a hand: on an iPad
    /// they stay together in the middle.
    private func under(_ foot: Foot?, _ face: Face, _ room: Room) -> some View {
        Group {
            switch foot {
            case .incoming(let r): incomingFoot(r).frame(maxWidth: 340).padding(.bottom, room.low + 8)
            case .live:
                let wide = min(400, room.sideways ? room.size.width / 2 - 12 : room.size.width)
                liveFoot(wide).frame(width: wide).padding(.bottom, room.low)
            case .over: overFoot.padding(.bottom, room.low)
            case .card(let card):
                CallCardView(card: card, calls: calls, face: (face.title, face.who.label), tight: room.sideways || room.size.height < 620)
                    .frame(maxWidth: 440)
                    .layoutPriority(1)
            case nil: EmptyView()
            }
        }
        .transition(.opacity.combined(with: .offset(y: 14)))
    }

    private var recorded: some View {
        HStack(spacing: 6) {
            Circle().fill(Ui.danger).frame(width: 6, height: 6)
            Text("Recorded and transcribed by Silicon Ring").type(Txt.tiny).lineLimit(1).minimumScaleFactor(0.8)
        }
        .padding(.horizontal, 12)
        .accessibilityElement(children: .combine)
    }

    // ---------- under the face ----------

    private func incomingFoot(_ r: Ringing) -> some View {
        HStack(alignment: .top) {
            Spacer(minLength: 0)
            CallRound(icon: Ph.phoneDisconnect, label: "Decline", back: Ui.danger, ink: .white, size: r.video ? 68 : 76, fill: true) {
                Feel.tap()
                calls.decline(r)
            }
            Spacer(minLength: r.video ? 8 : 24)
            // A video call can be taken with sound only: the camera then stays off.
            CallRound(icon: Ph.phone, label: r.video ? "Sound only" : "Answer", back: Ui.green.fill, ink: .white, size: r.video ? 68 : 76, fill: true, beckons: !r.video) {
                Feel.success()
                calls.answer(r)
            }
            if r.video {
                Spacer(minLength: 8)
                CallRound(icon: Ph.videoCamera, label: "Video", back: Ui.green.fill, ink: .white, size: 68, beckons: true) {
                    Feel.success()
                    calls.answer(r, camera: true)
                }
            }
            Spacer(minLength: 0)
        }
    }

    @ViewBuilder private func liveFoot(_ width: CGFloat) -> some View {
        if let ui = calls.now {
            // An iPad has no earpiece: there it only says which headset the call plays through.
            let sound = route.hasReceiver || !route.isSpeaker
            // Four fit a phone's width only when they are a little smaller, and more when their words are close too.
            let count = 2 + (ui.canVideo ? 1 : 0) + (calls.canShare ? 1 : 0) + (sound ? 1 : 0) + (calls.canAdd ? 1 : 0)
            let room: CGFloat? = count >= 5 ? min(62, (width - 8) / CGFloat(count)) : nil
            let size: CGFloat = room.map { min(52, $0 - 8) } ?? (count == 4 || ui.canVideo ? 58 : 64)
            HStack(alignment: .top, spacing: 0) {
                Spacer(minLength: 0)
                CallRound(icon: ui.silent ? Ph.microphoneSlash : Ph.microphone, label: ui.silent ? "Unmute" : "Mute", back: ui.silent ? Ui.ink : Ui.background, ink: ui.silent ? .white : Ui.ink, size: size, wide: room) {
                    touched += 1
                    calls.setMuted(!ui.silent)
                }
                .accessibilityValue(ui.micOff ? "The microphone is off" : ui.muted ? "Muted" : "Not muted")
                Spacer(minLength: 0)
                if ui.canVideo {
                    CallRound(icon: calls.camera ? Ph.videoCamera : Ph.videoCameraSlash, label: "Camera", back: calls.camera ? Ui.ink : Ui.background, ink: calls.camera ? .white : Ui.ink, size: size, wide: room) {
                        touched += 1
                        calls.toggleCamera()
                    }
                    .accessibilityLabel(calls.camera ? "Turn the camera off" : "Turn the camera on")
                    Spacer(minLength: 0)
                }
                if calls.canShare {
                    CallRound(icon: calls.sharing ? Ph.xSquare : Ph.screencast, label: calls.sharing ? "Stop" : "Share", back: calls.sharing ? Ui.ink : Ui.background, ink: calls.sharing ? .white : Ui.ink, size: size, wide: room) {
                        touched += 1
                        calls.toggleSharing()
                    }
                    .accessibilityLabel(calls.sharing ? "Stop sharing" : "Share screen")
                    Spacer(minLength: 0)
                }
                CallRound(icon: Ph.phoneDisconnect, label: "Hang up", back: Ui.danger, ink: .white, size: size == 64 ? 76 : size, wide: room, fill: true) { calls.end() }
                Spacer(minLength: 0)
                if sound {
                    speaker(size, room)
                    Spacer(minLength: 0)
                }
                if calls.canAdd {
                    CallRound(icon: Ph.userPlus, label: "Add", back: Ui.background, ink: Ui.ink, size: size, wide: room) {
                        Feel.tap()
                        calls.adding = true
                    }
                    .accessibilityLabel("Add people")
                    Spacer(minLength: 0)
                }
            }
        }
    }

    /// A tap moves the call between the earpiece (or a headset) and the loudspeaker; a long press
    /// picks a headset, a car or the iPhone itself.
    @ViewBuilder private func speaker(_ size: CGFloat, _ room: CGFloat?) -> some View {
        let on = route.isSpeaker
        let button = CallRound(icon: route.icon, label: route.label, back: on ? Ui.ink : Ui.background, ink: on ? .white : Ui.ink, size: size, wide: room) {
            touched += 1
            Feel.tap()
            route.toggleSpeaker()
        }
        .disabled(!route.hasReceiver)
        .accessibilityLabel("Speaker")
        .accessibilityValue(route.accessibilityValue)
        if route.hasReceiver && route.choices.count > 1 {
            button.contextMenu {
                ForEach(route.choices) { choice in
                    Button { route.select(choice) } label: {
                        if choice.isCurrent && !on { Label(choice.name, systemImage: "checkmark") } else { Text(choice.name) }
                    }
                }
                Button { route.setSpeaker(true) } label: {
                    if on { Label("Speaker", systemImage: "checkmark") } else { Text("Speaker") }
                }
            }
        } else {
            button
        }
    }

    private var overFoot: some View {
        CallRound(icon: Ph.x, label: "Close", back: Ui.background, ink: Ui.ink) { calls.end() }
    }

    // ---------- to the pill and back ----------

    private func minimise() {
        Feel.tap()
        calls.expanded = false
    }

    private var pull: some Gesture {
        DragGesture(minimumDistance: 12)
            .onChanged { v in model.drag = max(0, v.translation.height) }
            .onEnded { v in
                if v.translation.height > 110 || v.predictedEndTranslation.height > 320 {
                    Feel.tap()
                    calls.expanded = false
                } else {
                    withAnimation(.spring(response: 0.35, dampingFraction: 0.8)) { model.drag = 0 }
                }
            }
    }
}

/// Who to add to the call: the picker of a new group, over the call.
private struct CallAdd: View {
    var calls: Calls
    @State private var picked: [Who] = []

    var body: some View {
        NavigationStack {
            PeoplePicker(picked: $picked, without: calls.there, most: CallAdded.most)
                .navigationTitle("Add people")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) {
                        Button { calls.adding = false } label: { Text("Cancel").type(Txt.label) }
                    }
                    ToolbarItem(placement: .topBarTrailing) {
                        Button { Feel.tap(); calls.add(picked) } label: { Text("Add").type(Txt.label.color(picked.isEmpty ? Ui.faint : Ui.accent).weight(600)) }
                            .disabled(picked.isEmpty)
                    }
                }
        }
        // Somebody else on the call may have added them meanwhile.
        .onChange(of: calls.there) { _, there in picked.removeAll { there.contains($0.id) } }
        .preferredColorScheme(.light)
        .tint(Ui.accent)
    }
}
