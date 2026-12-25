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
        var line: String?
        var warn = false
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
        f.who = Beetle.repo.faced(f.who)
        return f
    }

    private var shown: Face {
        if let card = calls.card, card.ask != .answered {
            switch card.ask {
            case .place(_, let title, let who, let group, _): return Face(who: who, title: title.isBlank ? who.label : title, group: group)
            case .answer(let r, _): return Face(who: r.from, title: r.from.label, words: Calls.wordsFor(r), pulse: true)
            case .move(let e): return Face(who: e.who, title: e.title, words: e.device.map { "On \($0)" } ?? "On another device", pulse: false)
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
        .task(id: [filmed ? 1 : 0, controls ? 1 : 0, touched]) {
            guard filmed, controls else { return }
            try? await Task.sleep(for: .seconds(lingers ? 15 : 4))
            if !Task.isCancelled { controls = false; lingers = false }
        }
        .onChange(of: filmed) { controls = true }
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
                if face.warn || !bare { heard(face, width: room.size.width).padding(.bottom, 8) }
                CallLines(calls: calls).padding(.bottom, 8)
                if !bare {
                    VStack(spacing: 0) {
                        liveFoot.padding(.top, 14)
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
                CallFaces(people: face.people, roomy: room.roomy, width: room.size.width)
                    .padding(.top, room.roomy ? 24 : 16)
                    .transition(.opacity.combined(with: .scale(scale: 0.9)))
            }
            heard(face, width: room.size.width)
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
                heard(face, width: room.size.width / 2)
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity)
            VStack(spacing: 0) {
                Spacer(minLength: 0)
                if !face.people.isEmpty {
                    CallFaces(people: face.people, roomy: false, width: room.size.width / 2)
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

    /// What was last said on the call, or what is wrong with it.
    @ViewBuilder private func heard(_ face: Face, width: CGFloat) -> some View {
        if let line = face.line {
            Text(line)
                .type(Txt.small.color(face.warn ? Ui.warning : Ui.secondary)).multilineTextAlignment(.center).lineLimit(3)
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
            case .live: liveFoot.frame(maxWidth: 400).padding(.bottom, room.low)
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

    @ViewBuilder private var liveFoot: some View {
        if let ui = calls.now {
            // Four fit a phone's width only when they are a little smaller.
            let four = ui.canVideo
            HStack(alignment: .top, spacing: 0) {
                Spacer(minLength: 0)
                CallRound(icon: ui.silent ? Ph.microphoneSlash : Ph.microphone, label: ui.silent ? "Unmute" : "Mute", back: ui.silent ? Ui.ink : Ui.background, ink: ui.silent ? .white : Ui.ink, size: four ? 58 : 64) {
                    touched += 1
                    calls.setMuted(!ui.silent)
                }
                .accessibilityValue(ui.micOff ? "The microphone is off" : ui.muted ? "Muted" : "Not muted")
                Spacer(minLength: 0)
                if four {
                    CallRound(icon: calls.camera ? Ph.videoCamera : Ph.videoCameraSlash, label: "Camera", back: calls.camera ? Ui.ink : Ui.background, ink: calls.camera ? .white : Ui.ink, size: 58) {
                        touched += 1
                        calls.toggleCamera()
                    }
                    .accessibilityLabel(calls.camera ? "Turn the camera off" : "Turn the camera on")
                    Spacer(minLength: 0)
                }
                CallRound(icon: Ph.phoneDisconnect, label: "Hang up", back: Ui.danger, ink: .white, size: four ? 58 : 76, fill: true) { calls.end() }
                Spacer(minLength: 0)
                // An iPad has no earpiece: there it only says which headset the call plays through.
                if route.hasReceiver || !route.isSpeaker {
                    speaker(four ? 58 : 64)
                    Spacer(minLength: 0)
                }
            }
        }
    }

    /// A tap moves the call between the earpiece (or a headset) and the loudspeaker; a long press
    /// picks a headset, a car or the iPhone itself.
    @ViewBuilder private func speaker(_ size: CGFloat) -> some View {
        let on = route.isSpeaker
        let button = CallRound(icon: route.icon, label: route.label, back: on ? Ui.ink : Ui.background, ink: on ? .white : Ui.ink, size: size) {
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
                            g.stroke(AvatarRim(out: p * size * 0.42).path(in: face), with: .color(colour.opacity(0.34 * ease * ease)), lineWidth: 1.5)
                        }
                    }
                }
                .transition(.opacity)
            } else if ringing {
                AvatarRim(out: size * 0.15).stroke(colour.opacity(0.25), lineWidth: 1.5).frame(width: size, height: size)
            }
            if on {
                AvatarRim(out: size * (voice && !still ? 0.12 : 0.05)).fill(colour.opacity(voice ? 0.2 : 0.1))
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
                Avatar(Beetle.repo.faced(f.who), size: 32)
                    .opacity(f.on ? 1 : 0.45)
                    .background { AvatarRim(out: 2).fill(Ui.background) }
                    .padding(2)
            }
            if people.count > shown {
                Text("+\(people.count - shown)").type(Txt.tiny.color(Ui.secondary))
                    .frame(width: 32, height: 32)
                    .background { AvatarRim(out: 2).fill(Ui.background) }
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
                    Avatar(Beetle.repo.faced(f.who), size: 56)
                        .background { AvatarRim(out: 3).fill(Ui.background) }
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

private struct CallPress: ButtonStyle {
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.9 : 1)
            .brightness(configuration.isPressed ? -0.06 : 0)
            .opacity(enabled ? 1 : 0.4)
            .animation(.spring(response: 0.22, dampingFraction: 0.6), value: configuration.isPressed)
    }
}

/// The call notice, the same words before every call in all of Beetle's apps. A yes to it is what lets silicons see a
/// camera: other words need another number (Prefs.callNotice), so that everybody is asked again.
enum CallNotice {
    /// First, to somebody who agreed to it before silicons could see.
    static let changed = "This has changed: silicons can now see video on calls."
    static let words = [
        "Silicon Ring records and transcribes every call. Everyone on it can play it back and read the transcript. Video is not recorded.",
        "Deepgram transcribes what is said. When a silicon is on the call, OpenAI hears it, and sees your video while your camera is on.",
    ]
}

/// What stands before a call: the call notice, or the microphone refused.
private struct CallCardView: View {
    var card: CallCard
    var calls: Calls
    /// The call's title, and who it is with.
    var face: (title: String, name: String)
    /// Little height to spare.
    var tight = false
    @Environment(\.dynamicTypeSize) private var reader

    var body: some View {
        VStack(spacing: 0) {
            switch card {
            case .notice(let ask):
                Circle().fill(Ui.danger).frame(width: 10, height: 10)
                Text(heading(ask)).type(Txt.title).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true).padding(.top, 10)
                // Where all of it doesn't fit it scrolls, and the buttons stay.
                ViewThatFits(in: .vertical) {
                    notice
                    ScrollView { notice }.scrollBounceBehavior(.basedOnSize).scrollIndicatorsFlash(onAppear: true)
                }
                .padding(.top, 6)
                Btn(agree(ask), look: .accent, big: true, stretch: true) { calls.agree() }.padding(.top, tight ? 12 : 18)
                Btn(ask == .answered ? "Hang up" : "Not now", look: .ghost, stretch: true) { calls.notNow() }.padding(.top, 6)
            case .microphone(let ask):
                PhIcon(Ph.microphoneSlash, size: 26, tint: Ui.danger)
                Text("Beetle needs the microphone").type(Txt.title).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true).padding(.top, 10)
                Text(ask == .answered ? "Nobody can hear you on this call. Allow the microphone in Settings." : "Allow it in Settings, then try again.")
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

    private func heading(_ ask: CallAsk) -> String {
        switch ask {
        case .place: return "Call \(face.title)"
        case .answer: return "Answer \(face.name)"
        case .move: return "Move the call here"
        case .answered: return "Before you speak"
        }
    }

    /// Smaller where there is little room (a phone on its side, very large text): it is there to be read whole.
    private var notice: some View {
        let small = tight || reader.isAccessibilitySize
        let type = small ? Txt.small : Txt.body
        return VStack(spacing: small ? 6 : 10) {
            if Beetle.prefs.recordingConsent { Text(CallNotice.changed).type(type.color(Ui.ink)) }
            ForEach(CallNotice.words, id: \.self) { Text($0).type(type.color(Ui.secondary)) }
        }
        .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity)
    }

    private func agree(_ ask: CallAsk) -> String {
        switch ask {
        case .place: return "Agree and call"
        case .answer: return "Agree and answer"
        case .move: return "Agree and move it"
        case .answered: return "Agree and unmute"
        }
    }
}

/// A call that goes on while the carbon does something else: at the top of every page, a tap away.
struct CallPill: View {
    var ui: CallUi
    var open: () -> Void

    private var back: Color {
        if ui.over { return Ui.secondary }
        return ui.phase == .on && ui.joined ? Ui.green.ink : Ui.ink
    }

    var body: some View {
        Button(action: open) {
            HStack(spacing: 8) {
                Avatar(Beetle.repo.faced(ui.who), size: 24, group: ui.group)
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
            .fixedSize(horizontal: false, vertical: true)
            .background(back, in: Shapes.container)
            .shadow(color: .black.opacity(0.16), radius: 10, y: 4)
            .contentShape(Shapes.container)
            // Only as wide as its words: what is beside it on the bar stays in reach.
            .frame(maxWidth: 340)
        }
        .buttonStyle(CallPress())
        .animation(.easeInOut(duration: 0.25), value: back)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Call with \(ui.title.isBlank ? ui.who.label : ui.title), \(ui.words)")
        .accessibilityHint("Opens the call")
        .accessibilityAddTraits(.isButton)
    }
}

/// A call the carbon is on somewhere else, or one they sent to this phone: at the top of whatever page is open.
struct CallElsewherePill: View {
    var call: CallElsewhere
    /// It was sent here from another of their devices, and waits to be taken.
    var asked = false
    var move: () -> Void
    var leave: () -> Void

    private var title: String { asked ? "Take your call here?" : "On a call with \(call.title)" }
    private var line: String {
        if asked { return [call.title, call.device.map { "on \($0)" }].compactMap { $0 }.joined(separator: ", ") }
        return call.here ? "This \(Device.kind)" : call.device ?? "Another device"
    }

    var body: some View {
        HStack(spacing: 8) {
            Avatar(Beetle.repo.faced(call.who), size: 24, group: call.group)
            VStack(alignment: .leading, spacing: 0) {
                Text(title).type(Txt.label).lineLimit(2)
                Text(verbatim: line).type(Txt.tiny).lineLimit(asked ? 2 : 1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button(action: move) {
                Text(asked ? "Take" : call.here ? "Rejoin" : "Move here").type(Txt.label.color(.white)).lineLimit(1).fixedSize()
                    .padding(.horizontal, 12).frame(height: 32).background(Ui.green.ink, in: Shapes.control).contentShape(Shapes.control)
            }
            .buttonStyle(CallPress())
            IconBtn(Ph.x, asked ? "Not here" : "Leave it there", tint: Ui.textMuted, size: 32, action: leave)
        }
        .padding(.leading, 8).padding(.trailing, 4).padding(.vertical, 5)
        .frame(maxWidth: 380)
        .fixedSize(horizontal: false, vertical: true)
        .background(Ui.background, in: Shapes.container)
        .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
        .shadow(color: .black.opacity(0.12), radius: 10, y: 4)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("\(title) \(line)")
    }
}
