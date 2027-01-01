import LiveKit
import SwiftUI

// The call once somebody's camera is on: the other person fills the window, several share it evenly, and this
// Mac's own camera sits in a corner. What can be pressed goes away after a few seconds and comes back as the
// pointer moves. Behind other apps, or put aside, the call is a small picture above them.

/// Everyone else on the call: their camera, or their picture while it is off.
struct CallPictures: View {
    var calls: Calls
    /// Room kept clear for what lies over it.
    var insets = EdgeInsets()

    var body: some View {
        let people = calls.faces
        Group {
            if people.count <= 1 { one(people.first) } else {
                GeometryReader { g in
                    if let f = calls.shower { shared(f, people.filter { $0.id != f.id }, g.size) } else { several(people, g.size) }
                }
                .padding(insets).padding(8)
            }
        }
        .background(Color(hex: 0x1B1C20).allowsHitTesting(false))
    }

    /// A screen has the room; the others are a row above it.
    private func shared(_ f: CallFace, _ others: [CallFace], _ size: CGSize) -> some View {
        let high = min(96, size.height * 0.22), fits = max(1, Int((size.width + 8) / (high * 4 / 3 + 8)))
        return VStack(spacing: 8) {
            HStack(spacing: 8) {
                ForEach(others.prefix(fits)) { tile($0, calls.feed(of: $0), face: high * 0.45).frame(width: high * 4 / 3, height: high).clipShape(Shapes.container) }
            }
            tile(f, calls.feed(of: f)).clipShape(Shapes.container)
        }
    }

    private func one(_ f: CallFace?) -> some View {
        // One call of two: whose camera it is is no question.
        tile(f, f.flatMap { calls.feed(of: $0) } ?? calls.cameras.values.first, big: true)
    }

    private func several(_ people: [CallFace], _ size: CGSize) -> some View {
        let across = CallTiles.across(people.count, size)
        return VStack(spacing: 8) {
            ForEach(Array(stride(from: 0, to: people.count, by: across)), id: \.self) { i in
                HStack(spacing: 8) {
                    ForEach(people[i..<min(i + across, people.count)]) { tile($0, calls.feed(of: $0)).clipShape(Shapes.container) }
                }
            }
        }
    }

    private func tile(_ f: CallFace?, _ feed: CameraFeed?, big: Bool = false, face: CGFloat = 72) -> some View {
        ZStack {
            feed == nil ? CallLook.wash(f?.who ?? Who(), group: false) : Color(hex: 0x1B1C20)
            if let track = feed?.track { CallPicture(track: track, whole: feed?.screen == true).id(ObjectIdentifier(track)) } else if let f { Avatar(f.who, size: big ? 120 : face) }
        }
        .allowsHitTesting(false)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(f?.who.label ?? "They"), \(feed?.screen == true ? "sharing their screen" : "camera \(feed == nil ? "off" : "on")")")
        // (At the top: what there is to say of the call comes and goes over the bottom.)
        .overlay(alignment: face < 72 ? .bottomLeading : .topLeading) { if !big, let f { CallFaceMenu(calls: calls, faces: [f]) { CallName(f.who.label) }.padding(face < 72 ? 4 : 8) } }
    }
}

/// A name on a picture.
private struct CallName: View {
    var name: String
    init(_ name: String) { self.name = name }
    var body: some View {
        Text(verbatim: name).type(Txt.tiny.color(Ui.ink)).lineLimit(1).padding(.horizontal, 8).padding(.vertical, 4).background(Ui.background.opacity(0.92), in: Shapes.control)
    }
}

/// A camera's picture, over all of its place unless that would cut most of it away: an upright phone's in a wide
/// window shows whole.
struct CallPicture: View {
    var track: any VideoTrack
    /// A screen: nothing of it is cut away.
    var whole = false
    /// How big the picture itself is, each time that is known or changes.
    var sized: (CGSize) -> Void = { _ in }
    @StateObject private var seen: TrackDelegateObserver

    init(track: any VideoTrack, whole: Bool = false, sized: @escaping (CGSize) -> Void = { _ in }) {
        self.track = track
        self.whole = whole
        self.sized = sized
        _seen = StateObject(wrappedValue: TrackDelegateObserver(track: track))
    }

    private var size: CGSize? { seen.dimensions.flatMap { $0.width > 0 && $0.height > 0 ? CGSize(width: CGFloat($0.width), height: CGFloat($0.height)) : nil } }

    var body: some View {
        GeometryReader { g in
            SwiftUIVideoView(track, layoutMode: !whole && size.map { CallTiles.fills($0, g.size) } ?? true ? .fill : .fit, mirrorMode: .off)
        }
        .onChange(of: size, initial: true) { _, s in if let s { sized(s) } }
    }
}

/// This Mac's own camera, as in a mirror, in a corner; dragged, it goes to the corner nearest to where it is let go.
struct CallOwnPicture: View {
    var camera: OwnCamera
    /// What lies at the top and the bottom now, to keep clear of.
    var top: CGFloat
    var bottom: CGFloat
    @State private var corner = UnitPoint.bottomTrailing
    @GestureState private var drag = CGSize.zero

    var body: some View {
        GeometryReader { g in
            let long = min(200, g.size.width * 0.3), size = CGSize(width: long, height: long * 9 / 16)
            let at = CGPoint(x: corner.x == 0 ? 12 + size.width / 2 : g.size.width - 12 - size.width / 2,
                             y: corner.y == 0 ? top + 8 + size.height / 2 : g.size.height - bottom - 8 - size.height / 2)
            SwiftUIVideoView(camera.track, layoutMode: .fill, mirrorMode: .mirror)
                .background(Color(hex: 0x1B1C20))
                .clipShape(Shapes.container)
                .overlay { Shapes.container.strokeBorder(Ui.background.opacity(0.9), lineWidth: 1.5) }
                .shadow(color: .black.opacity(0.18), radius: 8, y: 3)
                .contentShape(Rectangle())
                .accessibilityElement(children: .ignore).accessibilityLabel("Your camera")
                .frame(width: size.width, height: size.height)
                .position(at).offset(drag)
                .gesture(DragGesture().updating($drag) { v, d, _ in d = v.translation }.onEnded { v in
                    corner = UnitPoint(x: at.x + v.predictedEndTranslation.width < g.size.width / 2 ? 0 : 1, y: at.y + v.predictedEndTranslation.height < g.size.height / 2 ? 0 : 1)
                })
                .animation(.snappy(duration: 0.28), value: corner).animation(.snappy(duration: 0.28), value: top).animation(.snappy(duration: 0.28), value: bottom)
        }
    }
}

/// What there is to say about the call now, a line each: who was asked to take it, what is wrong with the camera, which silicons see it.
struct CallLines: View {
    var calls: Calls

    var body: some View {
        VStack(spacing: 6) {
            if let o = calls.sent { line("Waiting for \(o.to.label)…", "Take back") { calls.takeBack() } }
            if let rung = calls.stillRung { line(rung, nil) {} }
            if let t = calls.cameraTrouble { line(t.words, t == .refused ? "Open Settings" : nil) { calls.openSettings(camera: true) } }
            // (From the moment they want theirs on: its first picture is seen by nobody untold.)
            if let sight = calls.sight { line(sight, nil) {} }
            if let shown = calls.shown { line(shown, "Stop") { calls.stopSharing() } }
        }
        .animation(.snappy(duration: 0.25), value: calls.sent)
        .animation(.snappy(duration: 0.25), value: calls.stillRung)
        .animation(.snappy(duration: 0.25), value: calls.cameraTrouble)
        .animation(.snappy(duration: 0.25), value: calls.sharing)
    }

    private func line(_ words: String, _ act: String?, _ go: @escaping () -> Void) -> some View {
        HStack(spacing: 10) {
            Text(verbatim: words).type(Txt.small.color(Ui.secondary)).multilineTextAlignment(act == nil ? .center : .leading).fixedSize(horizontal: false, vertical: true)
            if let act { Button(action: go) { Text(verbatim: act).type(Txt.small.weight(600).color(Ui.accent)).fixedSize().contentShape(Rectangle()) }.buttonStyle(.plain) }
        }
        .padding(.horizontal, 12).padding(.vertical, 7)
        .background(Ui.background.opacity(0.94), in: Shapes.container)
        .frame(maxWidth: 400).padding(.horizontal, 16)
        .transition(.opacity.combined(with: .scale(scale: 0.95)))
    }
}

/// "Send to…": the carbon's other devices that can take the call, and Silicon Ring's own app when it is here.
struct CallSendMenu: View {
    var calls: Calls
    var filmed: Bool

    var body: some View {
        Menu {
            Section("Send to") {
                ForEach(calls.targets) { d in Button { calls.send(to: d) } label: { Label { Text(verbatim: d.label) } icon: { Image(systemName: Self.icon(d.shape)) } } }
                if calls.ringCanTake { Button { calls.openInRing() } label: { Label("Silicon Ring on this Mac", systemImage: "phone.arrow.up.right") } }
            }
        } label: {
            PhIcon(Ph.devices, size: 18, tint: filmed ? Ui.ink : Ui.secondary).frame(width: 32, height: 32)
                .background(filmed ? Ui.background.opacity(0.92) : .clear, in: Circle()).contentShape(Circle()).aloneInMenu()
        }
        .menuStyle(.button).buttonStyle(CallPress()).menuIndicator(.hidden).fixedSize()
        .onHover { if $0 { Task { await calls.askDevices() } } }
        .help("Send the call to another device").accessibilityLabel("Send the call to another device")
    }

    static func icon(_ s: CallDevice.Shape) -> String {
        switch s {
        case .phone: return "iphone"
        case .tablet: return "ipad"
        case .laptop: return "laptopcomputer"
        case .desktop: return "desktopcomputer"
        case .web: return "globe"
        }
    }
}

// ---------- small, above the other apps ----------

/// The call while Beetle is behind other apps, or its window is put aside: the other person, small, above them.
/// It is dragged and sized as the person likes, and comes back there.
@MainActor
final class CallSmall: NSObject, NSWindowDelegate {
    private var panel: NSPanel?
    private var shape = CGSize(width: 16, height: 9)
    private static let place = "beetle.call.small", long = "beetle.call.small.long"

    func show() {
        if panel == nil {
            let p = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 240, height: 135), styleMask: [.borderless, .nonactivatingPanel, .resizable], backing: .buffered, defer: false)
            p.level = .floating
            p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
            p.hidesOnDeactivate = false
            p.isReleasedWhenClosed = false
            p.becomesKeyOnlyIfNeeded = true
            p.isOpaque = false
            p.backgroundColor = .clear
            p.hasShadow = true
            p.title = "Call"
            p.contentMinSize = NSSize(width: 120, height: 90)
            let host = FirstClick(rootView: CallSmallView(calls: Beetle.calls) { [weak self] in self?.fit($0) }.ignoresSafeArea().tint(Ui.accent))
            host.sizingOptions = []
            p.contentView = host
            p.delegate = self
            panel = p
            fit(shape)
        }
        if let p = panel, !p.isVisible {
            place(p)
            p.orderFrontRegardless()
        }
    }

    func hide() { panel?.orderOut(nil) }

    /// In the shape of the picture, held by its top right corner.
    private func fit(_ picture: CGSize) {
        guard let p = panel, picture.width > 0, picture.height > 0 else { return }
        let ratio = min(max(picture.width / picture.height, 9 / 16), 16 / 9)
        let kept = UserDefaults.standard.double(forKey: Self.long), long = CGFloat(kept > 0 ? kept : 260)
        let size = ratio >= 1 ? CGSize(width: long, height: long / ratio) : CGSize(width: long * ratio, height: long)
        shape = picture
        p.contentAspectRatio = size
        p.setFrame(NSRect(x: p.frame.maxX - size.width, y: p.frame.maxY - size.height, width: size.width, height: size.height), display: true)
        if p.isVisible { inside(p) }
    }

    /// Where it was left, or the top right corner of the screen.
    private func place(_ p: NSPanel) {
        if let s = UserDefaults.standard.string(forKey: Self.place) {
            let c = NSPointFromString(s)
            p.setFrameOrigin(NSPoint(x: c.x - p.frame.width, y: c.y - p.frame.height))
            if NSScreen.screens.contains(where: { $0.visibleFrame.intersects(p.frame) }) { inside(p); return }
        }
        if let s = NSScreen.main?.visibleFrame { p.setFrameOrigin(NSPoint(x: s.maxX - p.frame.width - 16, y: s.maxY - p.frame.height - 16)) }
    }

    private func inside(_ p: NSPanel) {
        guard let s = (p.screen ?? NSScreen.main)?.visibleFrame.insetBy(dx: 8, dy: 8) else { return }
        p.setFrameOrigin(NSPoint(x: min(max(p.frame.minX, s.minX), max(s.minX, s.maxX - p.frame.width)), y: min(max(p.frame.minY, s.minY), max(s.minY, s.maxY - p.frame.height))))
    }

    func windowDidMove(_ n: Notification) {
        guard let p = panel, p.isVisible else { return }
        UserDefaults.standard.set(NSStringFromPoint(NSPoint(x: p.frame.maxX, y: p.frame.maxY)), forKey: Self.place)
    }

    func windowDidEndLiveResize(_ n: Notification) {
        guard let p = panel else { return }
        UserDefaults.standard.set(Double(max(p.frame.width, p.frame.height)), forKey: Self.long)
    }

    /// Buttons answer the first click, though Beetle is not in front.
    final class FirstClick<V: View>: NSHostingView<V> {
        override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    }
}

private struct CallSmallView: View {
    var calls: Calls
    var sized: (CGSize) -> Void
    @State private var over = false

    var body: some View {
        let face = calls.seen
        let feed = face.flatMap { calls.feed(of: $0) } ?? calls.cameras.values.first
        let track = feed?.track
        let ui = calls.now
        let who = face?.who ?? ui?.who ?? Who()
        ZStack {
            if calls.small, let track { CallPicture(track: track, whole: feed?.screen == true, sized: sized).id(ObjectIdentifier(track)) } else {
                CallLook.wash(who, group: false)
                Avatar(who, size: 56)
            }
        }
        .background(Color(hex: 0x1B1C20))
        .overlay { MoveArea { open() } }
        .overlay(alignment: .bottom) {
            if over, let ui, !ui.over {
                HStack(spacing: 8) {
                    small(ui.silent ? Ph.microphoneSlash : Ph.microphone, ui.silent ? "Unmute" : "Mute", on: ui.silent) { calls.setMuted(!ui.silent) }
                    // On again from the call itself, where they see what is seen.
                    if calls.camera { small(Ph.videoCamera, "Turn the camera off", on: true) { calls.setCamera(false) } }
                    if calls.sharing { small(Ph.xSquare, "Stop sharing", on: true) { calls.stopSharing() } }
                    small(Ph.phoneDisconnect, "Hang up", back: Ui.dangerFill) { calls.end() }
                }
                .padding(8).transition(.opacity)
            } else if let ui {
                HStack(spacing: 6) {
                    CallName(ui.over ? ui.words : who.label)
                    if ui.silent, !ui.over { PhIcon(Ph.microphoneSlash, size: 12, tint: Ui.ink).frame(width: 22, height: 22).background(Ui.background.opacity(0.92), in: Circle()).accessibilityLabel("Muted") }
                    Spacer(minLength: 0)
                }
                .padding(8).allowsHitTesting(false).transition(.opacity)
            }
        }
        .clipShape(Shapes.container)
        .onHover { over = $0 }
        .animation(.easeOut(duration: 0.15), value: over)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Call with \(who.label)")
        .accessibilityAction(named: "Show the call", open)
    }

    private func open() {
        NSApp.activate(ignoringOtherApps: true)
        calls.expanded = true
    }

    private func small(_ icon: String, _ label: String, on: Bool = false, back: Color? = nil, _ go: @escaping () -> Void) -> some View {
        Button(action: go) {
            PhIcon(icon, size: 15, tint: back != nil ? .white : on ? Ui.background : Ui.ink, fill: back != nil).frame(width: 32, height: 32).background(back ?? (on ? Ui.ink : Ui.background), in: Circle()).contentShape(Circle())
        }
        .buttonStyle(CallPress()).help(label).accessibilityLabel(label)
    }
}

/// Moves its window as it is dragged; a click that moves nothing is a click.
struct MoveArea: NSViewRepresentable {
    var click: () -> Void = {}

    func makeNSView(context: Context) -> Area { Area() }
    func updateNSView(_ v: Area, context: Context) { v.click = click }

    final class Area: NSView {
        var click: () -> Void = {}
        private var dragged = false
        override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
        override var mouseDownCanMoveWindow: Bool { false }
        override func mouseDown(with event: NSEvent) { dragged = false }
        override func mouseDragged(with event: NSEvent) {
            guard !dragged else { return }
            dragged = true
            window?.performDrag(with: event)
        }
        override func mouseUp(with event: NSEvent) { if !dragged { click() } }
    }
}

// ---------- asked to take a call ----------

/// "Take your call here?": a line of its own at the top right of the screen, above whatever is open, that takes
/// nothing from it. No sound: they asked for it themselves.
@MainActor
final class CallAsked {
    static let shared = CallAsked()
    private var panel: NSPanel?

    func look() {
        guard Beetle.calls.offered != nil else { panel?.orderOut(nil); return }
        if panel == nil {
            let p = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 400, height: 84), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
            p.level = .statusBar
            p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
            p.hidesOnDeactivate = false
            p.isReleasedWhenClosed = false
            p.becomesKeyOnlyIfNeeded = true
            p.isOpaque = false
            p.backgroundColor = .clear
            p.hasShadow = false
            p.title = "Take your call here?"
            let host = CallSmall.FirstClick(rootView: CallAskedView(calls: Beetle.calls).tint(Ui.accent))
            host.sizingOptions = []
            p.contentView = host
            panel = p
        }
        if let p = panel, !p.isVisible {
            if let s = NSScreen.main?.visibleFrame { p.setFrameOrigin(NSPoint(x: s.maxX - p.frame.width, y: s.maxY - p.frame.height - 2)) }
            p.orderFrontRegardless()
            NSAccessibility.post(element: p, notification: .announcementRequested, userInfo: [.announcement: "Take your call here?", .priority: NSAccessibilityPriorityLevel.high.rawValue])
        }
    }
}

private struct CallAskedView: View {
    var calls: Calls

    var body: some View {
        if let o = calls.offered {
            CallElsewherePill(call: CallElsewhere(o), asked: true, video: o.video, move: { NSApp.activate(ignoringOtherApps: true); calls.takeOffer() }, leave: { calls.declineOffer() })
                .padding(12).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        }
    }
}
