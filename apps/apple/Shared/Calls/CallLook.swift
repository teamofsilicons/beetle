import SwiftUI

// What of a call looks the same in every app: its colours and circle, the clock, the round buttons, what stands before
// a call, and the lines at the top of a page. How the call itself is laid out is each app's (CallScreen.swift).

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
struct CallPulse: View {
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

/// Somebody on the call, pressed: where the carbon may, they are taken off it, or no longer rung.
struct CallFaceMenu<Look: View>: View {
    var calls: Calls
    /// One, or those there was no room to show.
    var faces: [CallFace]
    @ViewBuilder var look: () -> Look

    var body: some View {
        let may = faces.filter(calls.canRemove)
        if may.isEmpty { look() } else {
            Menu {
                ForEach(may) { f in
                    Button(role: .destructive) { Feel.tap(); calls.remove(f) } label: {
                        Label { Text(verbatim: CallWords.taking(f)) } icon: { ChatGlyph.image(f.on ? Ph.userMinus : Ph.phoneX) }
                    }
                    .tint(Ui.danger)
                }
            } label: { look().contentShape(Rectangle()) }
            .menuStyle(.button).buttonStyle(CallPress()).menuIndicator(.hidden).fixedSize()
            .accessibilityLabel(faces.count == 1 ? "\(faces[0].who.label), \(faces[0].on ? "on the call" : "ringing")" : "\(faces.count) more")
        }
    }
}

/// The others on a call of several: bright once on it, pale while still rung. A row of faces on a
/// phone; with room (an iPad, an unfolded phone), everyone with their name.
struct CallFaces: View {
    var calls: Calls
    var people: [CallFace]
    var roomy: Bool
    var width: CGFloat

    var body: some View {
        let some = people.contains(where: calls.canRemove)
        Group {
            if roomy { grid } else { row }
        }
        .accessibilityElement(children: some ? .contain : .ignore)
        .accessibilityLabel(label)
    }

    private var row: some View {
        let fits = min(8, max(3, Int((width - 48) / 40)))
        let shown = people.count > fits ? fits - 1 : people.count
        return HStack(spacing: 4) {
            ForEach(people.prefix(shown)) { f in
                CallFaceMenu(calls: calls, faces: [f]) {
                    Avatar(Beetle.calls.repo.faced(f.who), size: 32)
                        .opacity(f.on ? 1 : 0.45)
                        .background { AvatarRim(out: 2).fill(Ui.background) }
                        .padding(2)
                }
            }
            if people.count > shown {
                CallFaceMenu(calls: calls, faces: Array(people.dropFirst(shown))) {
                    Text("+\(people.count - shown)").type(Txt.tiny.color(Ui.secondary))
                        .frame(width: 32, height: 32)
                        .background { AvatarRim(out: 2).fill(Ui.background) }
                        .padding(2)
                }
            }
        }
    }

    private var grid: some View {
        let tile: CGFloat = 104
        let most = max(3, Int(min(width - 64, 660) / tile))
        let shown = Array(people.prefix(most * 2))
        return LazyVGrid(columns: Array(repeating: GridItem(.fixed(tile), spacing: 0), count: min(most, max(1, shown.count))), spacing: 14) {
            ForEach(shown) { f in
                CallFaceMenu(calls: calls, faces: [f]) {
                    VStack(spacing: 6) {
                        Avatar(Beetle.calls.repo.faced(f.who), size: 56)
                            .background { AvatarRim(out: 3).fill(Ui.background) }
                            .padding(3)
                        Text(f.who.label).type(Txt.tiny.color(Ui.secondary)).lineLimit(1)
                    }
                    .frame(width: tile - 8)
                    .opacity(f.on ? 1 : 0.45)
                }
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
    /// How much room its word has: less where five stand side by side.
    var wide: CGFloat?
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
            Text(label).type(Txt.tiny.color(Ui.secondary)).lineLimit(1).minimumScaleFactor(0.75).frame(width: wide ?? size + 28).accessibilityHidden(true)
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

/// What stands before a call: the call notice, or the microphone refused.
struct CallCardView: View {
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
                Text(ask == .answered ? "Nobody can hear you on this call. Allow the microphone in \(Calls.settings)." : "Allow it in \(Calls.settings), then try again.")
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
        case .join: return "Join the call"
        case .answered: return "Before you speak"
        }
    }

    /// Smaller where there is little room (a phone on its side, very large text): it is there to be read whole.
    private var notice: some View {
        let small = tight || reader.isAccessibilitySize
        let type = small ? Txt.small : Txt.body
        return VStack(spacing: small ? 6 : 10) {
            if Beetle.prefs.agreedToOlderNotice(Beetle.store.owner) { Text(CallNotice.changed).type(type.color(Ui.ink)) }
            ForEach(CallNotice.words, id: \.self) { Text($0).type(type.color(Ui.secondary)) }
        }
        .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity)
    }

    private func agree(_ ask: CallAsk) -> String {
        switch ask {
        case .place: return "Agree and call"
        case .answer: return "Agree and answer"
        case .move: return "Agree and move it here"
        case .join: return "Agree and join"
        case .answered: return "Agree and unmute"
        }
    }
}

/// A call that goes on while the carbon does something else: at the top of every page, a tap away.
struct CallPill: View {
    var ui: CallUi
    var open: () -> Void

    private var back: Color {
        // (The same in the dark: its words are white.)
        if ui.over { return Color(hex: 0x5D6068) }
        return ui.phase == .on && ui.joined ? Color(hex: 0x087C54) : Color(hex: 0x1B1C20)
    }

    var body: some View {
        Button(action: open) {
            HStack(spacing: 8) {
                Avatar(Beetle.calls.repo.faced(ui.who), size: 24, group: ui.group)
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

/// A call goes on in this group without the carbon: at the top of its chat, to come onto it.
struct CallGoingBar: View {
    var call: GroupCall
    var join: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            PhIcon(call.video ? Ph.videoCamera : Ph.phone, size: Fit.pointer ? 16 : 18, tint: Ui.green.ink, fill: true)
            Text(verbatim: call.words).type(Txt.small.weight(600).color(Ui.ink)).lineLimit(2).frame(maxWidth: .infinity, alignment: .leading)
            Button(action: join) {
                Text("Join").type(Txt.label.color(.white)).lineLimit(1).fixedSize()
                    .padding(.horizontal, 14).frame(height: Fit.pointer ? 26 : 32).background(Ui.green.ink, in: Shapes.control).contentShape(Shapes.control)
            }
            .buttonStyle(CallPress()).accessibilityLabel("Join the call")
        }
        .padding(.leading, 16).padding(.trailing, 10).padding(.vertical, 6)
        .background(Ui.green.tint)
        .overlay(alignment: .bottom) { Ui.borderSubtle.frame(height: 1) }
        .accessibilityElement(children: .contain)
    }
}

/// In the list of chats: a call goes on in this group.
struct CallGoingMark: View {
    var key: String
    var size: CGFloat

    var body: some View {
        if Beetle.calls.going(key) != nil { PhIcon(Ph.phone, size: size, tint: Ui.green.ink, fill: true).transition(.scale.combined(with: .opacity)) }
    }
}

/// A call the carbon is on somewhere else, or one they sent to this device: at the top of whatever page is open.
struct CallElsewherePill: View {
    var call: CallElsewhere
    /// It was sent here from another of their devices, and waits to be taken.
    var asked = false
    var video = false
    var move: () -> Void
    var leave: () -> Void

    private var title: String { asked ? "Take your call here?" : "On a call with \(call.title)" }
    private var line: String {
        if asked { return [video ? "Video call with \(call.title)" : call.title, call.device.map { "on \($0)" }].compactMap { $0 }.joined(separator: ", ") }
        return call.here ? "This \(Device.kind)" : call.device ?? "Another device"
    }

    var body: some View {
        HStack(spacing: 8) {
            Avatar(Beetle.calls.repo.faced(call.who), size: asked && Fit.pointer ? 32 : 24, group: call.group)
            VStack(alignment: .leading, spacing: 0) {
                Text(title).type(Txt.label).lineLimit(2)
                Text(verbatim: line).type(Txt.tiny).lineLimit(asked ? 2 : 1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button(action: move) {
                Text(asked ? "Take" : call.here ? "Rejoin" : "Move here").type(Txt.label.color(.white)).lineLimit(1).fixedSize()
                    .padding(.horizontal, 12).frame(height: Fit.pointer ? 28 : 32).background(Ui.green.ink, in: Shapes.control).contentShape(Shapes.control)
            }
            .buttonStyle(CallPress())
            IconBtn(Ph.x, asked ? "Not here" : "Leave it there", tint: Ui.textMuted, size: Fit.pointer ? 28 : 32, action: leave)
        }
        .padding(.leading, 8).padding(.trailing, 4).padding(.vertical, asked && Fit.pointer ? 9 : 5)
        .frame(maxWidth: 380)
        .fixedSize(horizontal: false, vertical: true)
        .background(Ui.background, in: Shapes.container)
        .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
        .shadow(color: .black.opacity(0.12), radius: 10, y: 4)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("\(title) \(line)")
    }
}
