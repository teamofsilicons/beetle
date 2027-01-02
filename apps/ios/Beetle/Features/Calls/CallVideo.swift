import LiveKit
import SwiftUI

// The call once somebody's camera is on: the other person fills the screen, several share it evenly, and this
// phone's own camera sits in a corner. What can be pressed goes away after a few seconds and comes back on a touch.

/// Everyone else on the call: their camera, or their picture while it is off.
struct CallPictures: View {
    var calls: Calls
    /// Room kept clear for what lies over it.
    var insets = EdgeInsets()
    /// Beetle is behind other apps. (The call's window is no scene of SwiftUI's: `scenePhase` says so all the time there.)
    @State private var behind = false

    var body: some View {
        let people = calls.faces
        Group {
            if people.count <= 1 {
                one(people.first)
            } else {
                GeometryReader { g in
                    if let f = calls.shower { shared(f, people.filter { $0.id != f.id }, g.size) } else { several(people, g.size) }
                }
                .padding(insets).padding(6)
            }
        }
        .background { CallPiPPlace() }
        .background(Ui.ink)
        .onAppear { behind = UIApplication.shared.applicationState == .background }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didEnterBackgroundNotification)) { _ in behind = true }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.willEnterForegroundNotification)) { _ in behind = false }
    }

    private func one(_ f: CallFace?) -> some View {
        // One call of two: whose camera it is is no question.
        let feed = f.flatMap { calls.feed(of: $0) } ?? calls.cameras.values.first
        return tile(f, feed, big: true).ignoresSafeArea()
    }

    /// A screen has the room; the others are a row above it, or beside it on a phone on its side.
    private func shared(_ f: CallFace, _ others: [CallFace], _ size: CGSize) -> some View {
        let aside = size.width > size.height && size.height < 420
        let small = aside ? min(84, size.width * 0.16) : min(size.width > 700 ? 110 : 84, size.height * 0.2)
        let along: Axis.Set = aside ? .vertical : .horizontal
        let lay = aside ? AnyLayout(HStackLayout(spacing: 6)) : AnyLayout(VStackLayout(spacing: 6)), row = aside ? AnyLayout(VStackLayout(spacing: 6)) : AnyLayout(HStackLayout(spacing: 6))
        return lay {
            ScrollView(along) {
                row { ForEach(others) { tile($0, calls.feed(of: $0), face: small * 0.5).frame(width: small, height: small).clipShape(Shapes.container) } }
            }
            .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize, axes: along)
            .frame(width: aside ? small : nil, height: aside ? nil : small)
            tile(f, calls.feed(of: f)).clipShape(Shapes.container)
        }
    }

    private func several(_ people: [CallFace], _ size: CGSize) -> some View {
        let across = Self.across(people.count, size)
        return Group {
            if people.count > 6 && size.width < 700 {
                ScrollView {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: across), spacing: 6) {
                        ForEach(people) { tile($0, calls.feed(of: $0)).aspectRatio(3 / 4, contentMode: .fit).clipShape(Shapes.container) }
                    }
                }
                .scrollIndicators(.hidden)
            } else {
                VStack(spacing: 6) {
                    ForEach(Array(stride(from: 0, to: people.count, by: across)), id: \.self) { i in
                        HStack(spacing: 6) {
                            ForEach(people[i..<min(i + across, people.count)]) { tile($0, calls.feed(of: $0)).clipShape(Shapes.container) }
                        }
                    }
                }
            }
        }
    }

    /// How many side by side, so that tiles come out as even as the room allows.
    static func across(_ count: Int, _ size: CGSize) -> Int {
        if count <= 2 { return size.width > size.height ? 2 : 1 }
        if size.width > 900 { return count <= 4 ? 2 : count <= 9 ? 3 : 4 }
        return size.width > size.height ? min(count, 3) : 2
    }

    private func tile(_ f: CallFace?, _ feed: CameraFeed?, big: Bool = false, face: CGFloat = 72) -> some View {
        ZStack {
            (feed == nil ? CallLook.wash(Beetle.calls.repo.faced(f?.who ?? Who()), group: false) : Ui.ink)
            // Behind other apps nothing is drawn here, nor asked for.
            if let track = feed?.track, !behind {
                CallPicture(track: track, whole: feed?.screen == true).id(ObjectIdentifier(track))
            } else if let f {
                Avatar(Beetle.calls.repo.faced(f.who), size: big ? 120 : face).opacity(f.on ? 1 : 0.45)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(f?.who.label ?? "They"), \(feed?.screen == true ? "sharing their screen" : "camera \(feed == nil ? "off" : "on")")")
        // (At the top: what there is to say of the call comes and goes over the bottom.)
        .overlay(alignment: face < 72 ? .bottomLeading : .topLeading) {
            if !big, let f {
                CallFaceMenu(calls: calls, faces: [f]) {
                    Text(f.who.label).type(Txt.tiny.color(Ui.ink)).lineLimit(1)
                        .padding(.horizontal, 8).padding(.vertical, 4).background(Ui.background.opacity(0.9), in: Shapes.control)
                }
                .padding(face < 72 ? 4 : 8)
            }
        }
    }
}

/// A camera's picture, over all of its place unless that would cut most of it away: an upright phone's in a wide
/// place, or the other way round, shows whole.
private struct CallPicture: View {
    var track: any VideoTrack
    /// Over all of its place whatever that cuts away: a small picture says who, not everything.
    var always = false
    /// A screen: nothing of it is cut away.
    var whole = false
    @StateObject private var seen: TrackDelegateObserver

    init(track: any VideoTrack, always: Bool = false, whole: Bool = false) {
        self.track = track; self.always = always; self.whole = whole
        _seen = StateObject(wrappedValue: TrackDelegateObserver(track: track))
    }

    var body: some View {
        GeometryReader { g in SwiftUIVideoView(track, layoutMode: fills(g.size) ? .fill : .fit, mirrorMode: .off) }
    }

    private func fills(_ place: CGSize) -> Bool {
        if whole { return false }
        guard !always, let d = seen.dimensions, d.width > 0, d.height > 0, place.width > 0, place.height > 0 else { return true }
        let r = CGFloat(d.width) / CGFloat(d.height) / (place.width / place.height)
        return max(r, 1 / r) < 1.9
    }
}

/// This phone's own camera, as in a mirror, in a corner; dragged, it goes to the corner nearest to where it is let go.
struct CallOwnPicture: View {
    var camera: OwnCamera
    /// What lies at the top and the bottom now, to keep clear of.
    var top: CGFloat
    var bottom: CGFloat
    /// Whether it keeps to the leading side: beside a face on a phone on its side, the buttons have the other.
    var leading: Bool
    var flip: () -> Void
    @State private var corner = UnitPoint.topTrailing
    @GestureState private var drag = CGSize.zero
    @StateObject private var seen: TrackDelegateObserver

    init(camera: OwnCamera, top: CGFloat, bottom: CGFloat, leading: Bool, flip: @escaping () -> Void) {
        self.camera = camera; self.top = top; self.bottom = bottom; self.leading = leading; self.flip = flip
        _seen = StateObject(wrappedValue: TrackDelegateObserver(track: camera.track))
    }

    var body: some View {
        GeometryReader { g in
            let size = size(in: g.size), at = Self.place(size, in: g.size, corner: leading ? UnitPoint(x: 0, y: corner.y) : corner, top: top, bottom: bottom)
            SwiftUIVideoView(camera.track, layoutMode: .fill, mirrorMode: camera.mirrored ? .mirror : .off)
                .background(Ui.ink)
                .overlay(alignment: .bottomTrailing) {
                    if camera.flips {
                        Button(action: flip) {
                            PhIcon(Ph.cameraRotate, size: 18, tint: Ui.ink).frame(width: 32, height: 32).background(Ui.background.opacity(0.92), in: Circle())
                                .padding(6).contentShape(Rectangle())
                        }
                        .buttonStyle(.plain).accessibilityLabel("Switch camera")
                    }
                }
                .clipShape(Shapes.container)
                .overlay { Shapes.container.strokeBorder(Ui.background.opacity(0.9), lineWidth: 1.5) }
                .shadow(color: .black.opacity(0.18), radius: 8, y: 3)
                .contentShape(Rectangle())
                .accessibilityElement(children: .contain).accessibilityLabel("Your camera")
                .frame(width: size.width, height: size.height)
                .position(x: at.midX, y: at.midY).offset(drag)
                .gesture(DragGesture().updating($drag) { v, d, _ in d = v.translation }.onEnded { v in
                    let from = CGPoint(x: at.midX, y: at.midY)
                    corner = UnitPoint(x: from.x + v.predictedEndTranslation.width < g.size.width / 2 ? 0 : 1, y: from.y + v.predictedEndTranslation.height < g.size.height / 2 ? 0 : 1)
                })
                .animation(.snappy(duration: 0.28), value: corner).animation(.snappy(duration: 0.28), value: top).animation(.snappy(duration: 0.28), value: bottom)
        }
    }

    /// In the camera's own shape, and never most of the screen.
    private func size(in room: CGSize) -> CGSize {
        let d = seen.dimensions.map { CGSize(width: CGFloat($0.width), height: CGFloat($0.height)) } ?? CGSize(width: 9, height: 16)
        let long = min(room.width > 760 ? 240 : 164, min(room.width, room.height) * 0.45)
        let k = long / max(d.width, d.height, 1)
        return CGSize(width: d.width * k, height: d.height * k)
    }

    /// In this corner, clear of what lies at the top and the bottom, and whole though that leaves too little room.
    static func place(_ s: CGSize, in room: CGSize, corner: UnitPoint, top: CGFloat, bottom: CGFloat) -> CGRect {
        Floating.inside(CGRect(x: corner.x == 0 ? 12 : room.width - 12 - s.width, y: corner.y == 0 ? top + 8 : room.height - bottom - 8 - s.height, width: s.width, height: s.height), CGRect(origin: .zero, size: room))
    }
}

/// A call with video, made small: the other person's picture in a corner of whatever page is open. A tap opens the call.
struct CallTile: View {
    var calls: Calls
    static let size = CGSize(width: 108, height: 152)
    static let edge: CGFloat = 10

    var body: some View {
        let face = calls.seen
        let feed = face.flatMap { calls.feed(of: $0) } ?? calls.cameras.values.first
        let track = feed?.track
        ZStack {
            Ui.ink
            if let track { CallPicture(track: track, always: true, whole: feed?.screen == true).id(ObjectIdentifier(track)) } else if let face { Avatar(Beetle.calls.repo.faced(face.who), size: 56) }
        }
        .background { CallPiPPlace() }
        .frame(width: Self.size.width, height: Self.size.height)
        .overlay(alignment: .bottomLeading) {
            if calls.now?.silent == true {
                PhIcon(Ph.microphoneSlash, size: 14, tint: Ui.ink).frame(width: 24, height: 24).background(Ui.background.opacity(0.92), in: Circle()).padding(6)
            }
        }
        .clipShape(Shapes.container)
        .shadow(color: .black.opacity(0.2), radius: 10, y: 4)
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Call with \(calls.now.map { $0.title.isBlank ? $0.who.label : $0.title } ?? "")").accessibilityHint("Opens the call").accessibilityAddTraits(.isButton)
    }
}

/// "Send to…": the carbon's other devices that can take the call, and Silicon Ring's own app when it is here.
struct CallSendMenu<Mark: View>: View {
    var calls: Calls
    @ViewBuilder var mark: () -> Mark

    var body: some View {
        Menu {
            Section("Send to") {
                ForEach(calls.targets) { d in
                    Button { calls.send(to: d) } label: { Label { Text(d.label) } icon: { ChatGlyph.image(Self.icon(d.shape)) } }
                }
                if calls.ringCanTake { Button { calls.openInRing() } label: { Label { Text("Silicon Ring on this \(Device.kind)") } icon: { ChatGlyph.image(Ph.phoneOutgoing) } } }
            }
            .onAppear { Task { await calls.askDevices() } }
        } label: { mark() }
        .menuOrder(.fixed)
        .accessibilityLabel("Send the call to another device")
    }

    static func icon(_ s: CallDevice.Shape) -> String {
        switch s {
        case .phone: return Ph.deviceMobile
        case .tablet: return Ph.deviceTablet
        case .laptop: return Ph.laptop
        case .desktop: return Ph.monitor
        case .web: return Ph.browser
        }
    }
}

/// Where the small picture sits, over whatever page is open: dragged, it goes to the corner nearest to where it is let go.
struct CallTileHolder: View {
    var calls: Calls
    var model: CallStageModel
    @GestureState private var drag = CGSize.zero

    var body: some View {
        GeometryReader { g in
            let at = CallStage.tile(in: g.size, model.corner)
            CallTile(calls: calls)
                .onTapGesture { Feel.tap(); calls.expanded = true }
                .accessibilityAction { calls.expanded = true }
                .gesture(DragGesture().updating($drag) { v, d, _ in d = v.translation }.onEnded { v in
                    model.corner = UnitPoint(x: at.midX + v.predictedEndTranslation.width < g.size.width / 2 ? 0 : 1, y: at.midY + v.predictedEndTranslation.height < g.size.height / 2 ? 0 : 1)
                })
                .position(x: at.midX, y: at.midY).offset(drag)
                .animation(.snappy(duration: 0.28), value: model.corner)
        }
    }
}

/// What there is to say about the call now, a line each: who was asked to take it, what is wrong with the camera, whether silicons see it.
struct CallLines: View {
    var calls: Calls

    var body: some View {
        VStack(spacing: 6) {
            if let o = calls.sent { line("Waiting for \(o.to.label)…", "Take back") { Feel.tap(); calls.takeBack() } }
            if let rung = calls.stillRung { line(rung, nil) {} }
            if let t = calls.cameraTrouble { line(t.words, t == .refused ? "Settings" : nil) { calls.openSettings() } }
            if let sight = calls.sight { line(sight, nil) {} }
            if let shown = calls.shown { line(shown, "Stop") { Feel.tap(); calls.stopSharing() } }
        }
        .animation(.snappy(duration: 0.25), value: calls.sent)
        .animation(.snappy(duration: 0.25), value: calls.stillRung)
        .animation(.snappy(duration: 0.25), value: calls.cameraTrouble)
        .animation(.snappy(duration: 0.25), value: calls.sharing)
    }

    private func line(_ words: String, _ act: String?, _ go: @escaping () -> Void) -> some View {
        HStack(spacing: 10) {
            Text(words).type(Txt.small.color(Ui.secondary)).multilineTextAlignment(act == nil ? .center : .leading).fixedSize(horizontal: false, vertical: true)
            if let act {
                Button(action: go) { Text(act).type(Txt.small.weight(600).color(Ui.accent)).fixedSize().frame(minHeight: 28).contentShape(Rectangle()) }.buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 12).padding(.vertical, act == nil ? 7 : 3)
        .background(Ui.background.opacity(0.94), in: Shapes.container)
        .frame(maxWidth: 400).padding(.horizontal, 16)
        .transition(.opacity.combined(with: .scale(scale: 0.95)))
    }
}
