import SwiftUI
import Observation
import UIKit

/// The call on screen, over whatever page is open.
///
/// The call lives in a window of its own above the app's (so it is over sheets and full-screen
/// pages too, and the pages under it never redraw for it): the whole screen while it is open, a
/// pill at the top once minimised. `CallStage` opens that window when there is a call to show.
struct CallHost: ViewModifier {
    func body(content: Content) -> some View {
        content.onAppear { CallStage.sync(Beetle.calls) }
    }
}

/// What the call's window shows now.
enum CallScene: Equatable {
    case none
    /// The whole screen: a call ringing here, the notice before one, or the call itself.
    case full
    /// A call that goes on while the carbon does something else.
    case pill
    /// A call on another of the carbon's devices, that can come here.
    case elsewhere
    /// One they sent here from there.
    case offer
}

@MainActor
@Observable
final class CallStageModel {
    /// The window is up and its contents may come in (so they animate in rather than just being there).
    var visible = false
    /// How far the open call's screen has been dragged down, on its way to the pill.
    var drag: CGFloat = 0
    /// The corner a call with video sits in once minimised.
    var corner = UnitPoint.topTrailing
}

@MainActor
enum CallStage {
    static let model = CallStageModel()
    /// How big the pill is. It sits at the top of the safe area, in the middle; touches anywhere
    /// else pass to the app underneath. (Its size, not its frame: a frame read while the pill is
    /// still coming in is where it came from.)
    static var pillSize: CGSize = .zero
    /// How wide the chats beside the page are, in a window this wide; none in a narrow one, or in a chat's own window.
    static func list(in width: CGFloat) -> CGFloat {
        guard Beetle.nav.wide, let s = window?.windowScene, s === Windows.shared.scene else { return 0 }
        return WideShell.list(in: width)
    }
    /// Where the pill, or a line that asks, has its top's middle. On a phone a line that asks sits under the page's bar,
    /// so its way back stays free. Beside the chats it is over the page that is open and under
    /// its bar: in the window's middle it would lie on the list's "+" and on the name of the chat.
    /// An iPad's window has its own buttons in the bar's corner, however narrow it is.
    nonisolated static func spot(_ scene: CallScene, width: CGFloat, list: CGFloat, pad: Bool) -> CGPoint {
        CGPoint(x: list + (width - list) / 2, y: scene == .pill && !pad ? 2 : 50)
    }
    /// Kept free over and under a small picture: the page's bar, and where one writes.
    static let tileTop: CGFloat = 50
    static let tileBottom: CGFloat = 66

    /// Where a minimised call's picture is, in a window this big (inside its safe area).
    static func tile(in room: CGSize, _ corner: UnitPoint) -> CGRect {
        let s = CallTile.size
        return Floating.inside(CGRect(x: corner.x == 0 ? CallTile.edge : room.width - CallTile.edge - s.width, y: corner.y == 0 ? tileTop : room.height - tileBottom - s.height, width: s.width, height: s.height), CGRect(origin: .zero, size: room))
    }

    private static var window: CallWindow?
    private static var closing: Task<Void, Never>?
    private static var following = false
    private static var keptAwake = false

    static func scene(_ calls: Calls) -> CallScene {
        if calls.incoming != nil || calls.card != nil { return .full }
        guard calls.now != nil else { return calls.offered != nil ? .offer : calls.elsewhere == nil ? .none : .elsewhere }
        return calls.expanded ? .full : .pill
    }

    /// Keeps the window, the screen's sleep and the ear sensor in step with the call from now on.
    static func follow(_ calls: Calls) {
        guard !following else { return }
        following = true
        watch(calls)
        // A call answered from the lock screen has no window to show on until the app is opened; and on an iPad the
        // window it shows on can go behind another of Beetle's, or be closed.
        for name in [UIScene.didActivateNotification, UIScene.didEnterBackgroundNotification, UIScene.didDisconnectNotification] {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { _ in
                Task { @MainActor in sync(Beetle.calls) }
            }
        }
    }

    private static func watch(_ calls: Calls) {
        withObservationTracking {
            _ = calls.now
            _ = calls.incoming
            _ = calls.card
            _ = calls.expanded
            _ = calls.adding
            _ = calls.elsewhere
            _ = calls.offered
            _ = calls.showsVideo
            _ = calls.seesVideo
            _ = CallAudioRoute.shared.output
        } onChange: {
            Task { @MainActor in
                sync(calls)
                watch(calls)
            }
        }
    }

    static func sync(_ calls: Calls) {
        let scene = scene(calls)
        if scene != .none {
            closing?.cancel()
            closing = nil
            open(calls)
        } else if window != nil, closing == nil {
            // Once what was showing has left the screen, the window goes too.
            closing = Task {
                try? await Task.sleep(for: .milliseconds(700))
                guard !Task.isCancelled else { return }
                window?.isHidden = true
                window = nil
                model.visible = false
                model.drag = 0
                closing = nil
            }
        }
        if scene != .full { model.drag = 0 }
        // The list of people to add is gone: the app's own window takes the keyboard again.
        if !calls.adding, let w = window, w.isKeyWindow { w.windowScene?.windows.first { !$0.isHidden && $0.windowLevel == .normal }?.makeKey() }
        (window?.rootViewController as? CallHostController)?.dark = scene == .full && calls.incoming == nil && calls.card == nil && calls.seesVideo
        window?.rootViewController?.view.accessibilityViewIsModal = scene == .full

        // The screen stays on while a call's screen is open, and goes dark against the ear while
        // the call plays through the earpiece. Never while there is something to see.
        let live = calls.busy
        let awake = live && (scene == .full || calls.showsVideo)
        if awake != keptAwake {
            keptAwake = awake
            UIApplication.shared.isIdleTimerDisabled = awake
        }
        let ear = live && !calls.showsVideo && calls.now?.phase != .starting && CallAudioRoute.shared.output == .receiver
        if UIDevice.current.isProximityMonitoringEnabled != ear { UIDevice.current.isProximityMonitoringEnabled = ear }
    }

    /// Whether the call leaves the window it is on: that is closed, or behind while another of Beetle's is in front.
    /// Not when all of Beetle went behind.
    nonisolated static func moves(from now: UIScene.ActivationState?, others: [UIScene.ActivationState]) -> Bool {
        guard let now, now != .unattached else { return true }
        return now == .background && others.contains(.foregroundActive)
    }

    private static func open(_ calls: Calls) {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        // An iPad window that was closed took the call's window with it, and one that went behind another of Beetle's
        // hides it: it opens on the one in front.
        if let w = window, moves(from: w.windowScene?.activationState, others: scenes.filter { $0 !== w.windowScene }.map(\.activationState)) {
            w.isHidden = true
            window = nil
            model.visible = false
        }
        guard window == nil else { return }
        guard let scene = Windows.inUse else { return }
        let w = CallWindow(windowScene: scene)
        w.windowLevel = .normal + 20
        w.backgroundColor = .clear
        let host = CallHostController(rootView: CallStageView(calls: calls, model: model))
        host.view.backgroundColor = .clear
        w.rootViewController = host
        w.isHidden = false
        window = w
        // After its first, empty frame: so what shows comes in with its transition.
        Task { @MainActor in
            await Task.yield()
            withAnimation(.spring(response: 0.46, dampingFraction: 0.86)) { model.visible = true }
        }
    }

    fileprivate static func takes(_ point: CGPoint) -> Bool {
        guard model.visible else { return false }
        switch scene(Beetle.calls) {
        case .full: return true
        case .pill, .elsewhere, .offer:
            guard let w = window else { return false }
            let safe = w.bounds.inset(by: w.safeAreaInsets)
            if scene(Beetle.calls) == .pill, Beetle.calls.seesVideo { return tile(in: safe.size, model.corner).offsetBy(dx: safe.minX, dy: safe.minY).contains(point) }
            guard pillSize.width > 0 else { return false }
            let at = spot(scene(Beetle.calls), width: safe.width, list: list(in: safe.width), pad: Device.isPad)
            let frame = CGRect(x: safe.minX + at.x - pillSize.width / 2, y: safe.minY + at.y, width: pillSize.width, height: pillSize.height)
            return frame.insetBy(dx: -8, dy: -8).contains(point)
        case .none: return false
        }
    }
}

/// Over a camera's picture the time and the battery are white, as in any camera.
private final class CallHostController: UIHostingController<CallStageView> {
    var dark = false { didSet { if dark != oldValue { setNeedsStatusBarAppearanceUpdate() } } }
    override var preferredStatusBarStyle: UIStatusBarStyle { dark ? .lightContent : super.preferredStatusBarStyle }
}

/// A window that takes only the touches meant for the call: the rest fall through to the app.
private final class CallWindow: UIWindow {
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        CallStage.takes(point) ? super.hitTest(point, with: event) : nil
    }

    /// Typing and the status bar stay with the app underneath, but for the search in the list of people to add.
    override var canBecomeKey: Bool { Beetle.calls.adding }
}

struct CallStageView: View {
    var calls: Calls
    var model: CallStageModel

    var body: some View {
        #if DEBUG
        // `-beetle_call_size 1180x820` draws the call as it is in a window of that size, scaled to
        // fit this screen: an iPad or an unfolded phone, looked at on whatever simulator is at hand.
        if let size = Self.pretendSize {
            GeometryReader { g in
                stage
                    .frame(width: size.width, height: size.height)
                    .scaleEffect(min(g.size.width / size.width, g.size.height / size.height))
                    .position(x: g.size.width / 2, y: g.size.height / 2)
            }
        } else {
            stage
        }
        #else
        stage
        #endif
    }

    #if DEBUG
    private static let pretendSize: CGSize? = {
        let parts = (UserDefaults.standard.string(forKey: "beetle_call_size") ?? "").split(separator: "x").compactMap { Double($0) }
        return parts.count == 2 ? CGSize(width: parts[0], height: parts[1]) : nil
    }()
    #endif

    @State private var width: CGFloat = 0

    private var stage: some View {
        let scene = model.visible ? CallStage.scene(calls) : .none
        let list = CallStage.list(in: width), top = CallStage.spot(scene, width: width, list: list, pad: Device.isPad).y
        return ZStack(alignment: .top) {
            if scene == .full {
                CallScreen(calls: calls, model: model)
                    .transition(.asymmetric(insertion: .move(edge: .bottom).combined(with: .opacity), removal: .move(edge: .bottom).combined(with: .opacity)))
                    .zIndex(1)
            }
            if scene == .pill, calls.seesVideo {
                CallTileHolder(calls: calls, model: model).transition(.opacity.combined(with: .scale(scale: 0.9))).zIndex(2)
            } else if scene == .pill, let ui = calls.now {
                CallPill(ui: ui) {
                    Feel.tap()
                    calls.expanded = true
                }
                .onGeometryChange(for: CGSize.self) { $0.size } action: { CallStage.pillSize = $0 }
                .padding(.top, top).padding(.horizontal, 10).padding(.leading, list)
                .transition(.move(edge: .top).combined(with: .opacity).combined(with: .scale(scale: 0.86, anchor: .top)))
                .zIndex(2)
            }
            if scene == .offer || scene == .elsewhere, let e = scene == .offer ? calls.offered.map(CallElsewhere.init) : calls.elsewhere {
                CallElsewherePill(call: e, asked: scene == .offer, move: { Feel.tap(); if scene == .offer { calls.takeOffer() } else { calls.moveHere() } },
                                  leave: { Feel.tick(); if scene == .offer { calls.declineOffer() } else { calls.leaveThere() } })
                    .onGeometryChange(for: CGSize.self) { $0.size } action: { CallStage.pillSize = $0 }
                    .padding(.top, top).padding(.horizontal, 10).padding(.leading, list)
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .zIndex(2)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .animation(.spring(response: 0.46, dampingFraction: 0.86), value: scene)
        .preferredColorScheme(.light)
        .tint(Ui.accent)
    }
}
