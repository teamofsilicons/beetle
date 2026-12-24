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
}

@MainActor
@Observable
final class CallStageModel {
    /// The window is up and its contents may come in (so they animate in rather than just being there).
    var visible = false
    /// How far the open call's screen has been dragged down, on its way to the pill.
    var drag: CGFloat = 0
}

@MainActor
enum CallStage {
    static let model = CallStageModel()
    /// How big the pill is. It sits at the top of the safe area, in the middle; touches anywhere
    /// else pass to the app underneath. (Its size, not its frame: a frame read while the pill is
    /// still coming in is where it came from.)
    static var pillSize: CGSize = .zero
    static let pillTop: CGFloat = 2

    private static var window: CallWindow?
    private static var closing: Task<Void, Never>?
    private static var following = false
    private static var keptAwake = false

    static func scene(_ calls: Calls) -> CallScene {
        if calls.incoming != nil || calls.card != nil { return .full }
        guard calls.now != nil else { return .none }
        return calls.expanded ? .full : .pill
    }

    /// Keeps the window, the screen's sleep and the ear sensor in step with the call from now on.
    static func follow(_ calls: Calls) {
        guard !following else { return }
        following = true
        watch(calls)
        // A call answered from the lock screen has no window to show on until the app is opened.
        for name in [UIScene.didActivateNotification, UIScene.didDisconnectNotification] {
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
        window?.rootViewController?.view.accessibilityViewIsModal = scene == .full

        // The screen stays on while a call's screen is open, and goes dark against the ear while
        // the call plays through the earpiece.
        let live = calls.busy
        let awake = live && scene == .full
        if awake != keptAwake {
            keptAwake = awake
            UIApplication.shared.isIdleTimerDisabled = awake
        }
        let ear = live && calls.now?.phase != .starting && CallAudioRoute.shared.output == .receiver
        if UIDevice.current.isProximityMonitoringEnabled != ear { UIDevice.current.isProximityMonitoringEnabled = ear }
    }

    private static func open(_ calls: Calls) {
        // An iPad window that was closed took the call's window with it: it opens on another.
        if let w = window, w.windowScene == nil || w.windowScene?.activationState == .unattached {
            w.isHidden = true
            window = nil
            model.visible = false
        }
        guard window == nil else { return }
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        guard let scene = scenes.first(where: { $0.activationState == .foregroundActive }) ?? scenes.first(where: { $0.activationState == .foregroundInactive }) ?? scenes.first else { return }
        let w = CallWindow(windowScene: scene)
        w.windowLevel = .normal + 20
        w.backgroundColor = .clear
        let host = UIHostingController(rootView: CallStageView(calls: calls, model: model))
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
        case .pill:
            guard let w = window, pillSize.width > 0 else { return false }
            let safe = w.bounds.inset(by: w.safeAreaInsets)
            let frame = CGRect(x: safe.midX - pillSize.width / 2, y: safe.minY + pillTop, width: pillSize.width, height: pillSize.height)
            return frame.insetBy(dx: -8, dy: -8).contains(point)
        case .none: return false
        }
    }
}

/// A window that takes only the touches meant for the call: the rest fall through to the app.
private final class CallWindow: UIWindow {
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        CallStage.takes(point) ? super.hitTest(point, with: event) : nil
    }

    /// Never the key window: typing and the status bar stay with the app underneath.
    override var canBecomeKey: Bool { false }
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

    private var stage: some View {
        let scene = model.visible ? CallStage.scene(calls) : .none
        return ZStack(alignment: .top) {
            if scene == .full {
                CallScreen(calls: calls, model: model)
                    .transition(.asymmetric(insertion: .move(edge: .bottom).combined(with: .opacity), removal: .move(edge: .bottom).combined(with: .opacity)))
                    .zIndex(1)
            }
            if scene == .pill, let ui = calls.now {
                CallPill(ui: ui) {
                    Feel.tap()
                    calls.expanded = true
                }
                .onGeometryChange(for: CGSize.self) { $0.size } action: { CallStage.pillSize = $0 }
                .padding(.top, CallStage.pillTop).padding(.horizontal, 10)
                .transition(.move(edge: .top).combined(with: .opacity).combined(with: .scale(scale: 0.86, anchor: .top)))
                .zIndex(2)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .animation(.spring(response: 0.46, dampingFraction: 0.86), value: scene)
        .preferredColorScheme(.light)
        .tint(Ui.accent)
    }
}
