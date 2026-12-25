import UIKit

/// Tells Beetle whether the carbon is using this phone, and keeps what Beetle says back: whether this is the place that
/// makes the sound, or another of their devices is (server/attention.js). Beetle in front with the screen on is "here";
/// the seconds since the last touch go with it, so a phone left open on a desk is told from one in a hand.
@MainActor
final class Here {
    struct Word: Equatable, Sendable {
        var here: Bool
        var idle: Int
        /// Beetle may show notifications on this phone.
        var speaks: Bool
        var json: JSON { .of(["here": here, "idle": idle, "speaks": speaks, "front": here, "items": true]) }
    }

    enum How: String { case aloud, quiet, not }

    /// Without a touch for this long, the next one is told at once.
    static let back: TimeInterval = 10
    /// Without one for this long, nobody may be there to see what is on screen (Beetle's own measure).
    static let sure: TimeInterval = 120

    /// How this phone is to notify now. Until Beetle has said, as ever.
    private(set) var how = How.aloud
    var quiet: Bool { how != .aloud }
    /// This Beetle says how, and with each message whether it was seen. (An older one doesn't.)
    private(set) var knows = false
    private(set) var front = false
    /// Somebody is there, as far as a phone can tell: what is on screen is seen.
    var attended: Bool { front && now().timeIntervalSince(touched) < Self.sure }

    private var touched = Date.distantPast
    private var beating: Task<Void, Never>?
    private lazy var out = Latest { [weak self] in
        guard let self else { return }
        let speaks = await mayNotify()
        owed = !(await send(Word(here: front, idle: Int(min(86400, max(0, now().timeIntervalSince(touched)))), speaks: speaks)))
    }
    /// The last word did not get there: said again at the next beat, also that nobody is here.
    private var owed = false

    private let now: () -> Date
    private let every: TimeInterval
    /// Whether Beetle may show notifications here (a test says so itself: nobody allows them there).
    var mayNotify: () async -> Bool
    private let send: (Word) async -> Bool

    init(every: TimeInterval = 30, now: @escaping () -> Date = Date.init,
         mayNotify: @escaping () async -> Bool = { await Beetle.notifier.speaks() },
         send: @escaping (Word) async -> Bool = Here.post) {
        self.every = every; self.now = now; self.mayNotify = mayNotify; self.send = send
    }

    private static func post(_ w: Word) async -> Bool {
        do { try await Beetle.api.post("/api/feed/\(Beetle.repo.tab)/here", w.json); return true } catch let e as ApiError { return e.status == 404 } catch { return false }
    }

    /// Beetle came to the front.
    func came() {
        front = true
        touched = now()
        out.say()
        beating?.cancel()
        beating = Task { [weak self, every] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(every))
                guard !Task.isCancelled, let self, front || owed else { return }
                out.say()
            }
        }
    }

    /// Another app is in front, or the phone was locked. Told at once, while iOS still lets the app run.
    func left() {
        guard front else { return }
        front = false
        out.say()
    }

    /// A touch, or something typed.
    func touch() {
        let idle = now().timeIntervalSince(touched)
        touched = now()
        if front, idle >= Self.back { out.say() }
    }

    /// The feed opened, or opened again: it knows nothing of this phone yet.
    func opened() { out.say() }

    /// The feed's `attention`.
    func heard(_ ev: JSON) { how = ev.so("how").flatMap(How.init) ?? .aloud; knows = true }

    /// The feed is closed: nobody says how any more.
    func closed() { how = .aloud; knows = false }

    func forget() { front = false; owed = false; beating?.cancel(); beating = nil; closed() }

    /// All that was to be told has gone out.
    func told() async { await out.said() }

    // ---------- touches ----------

    /// Watches every window of the app for touches, and what is typed (the keyboard is a window of iOS's own).
    func watch() {
        let c = NotificationCenter.default
        c.addObserver(forName: UIWindow.didBecomeVisibleNotification, object: nil, queue: .main) { n in
            guard let w = n.object as? UIWindow else { return }
            MainActor.assumeIsolated { TouchWatch.on(w) }
        }
        for w in UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).flatMap(\.windows) { TouchWatch.on(w) }
        for typed in [UITextView.textDidChangeNotification, UITextField.textDidChangeNotification] {
            c.addObserver(forName: typed, object: nil, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.touch() } }
        }
    }
}

/// Sees each touch in a window as it begins, and leaves it to whatever it is for.
private final class TouchWatch: UIGestureRecognizer {
    static func on(_ w: UIWindow) {
        // Not the ones iOS brings for the keyboard and the menus over text.
        let name = NSStringFromClass(type(of: w))
        guard !name.hasPrefix("UIRemote"), !name.hasPrefix("UIText"), w.gestureRecognizers?.contains(where: { $0 is TouchWatch }) != true else { return }
        let t = TouchWatch(target: nil, action: nil)
        t.cancelsTouchesInView = false; t.delaysTouchesBegan = false; t.delaysTouchesEnded = false
        w.addGestureRecognizer(t)
        // A pointer that moves is somebody too (an iPad with a trackpad).
        guard Device.isPad else { return }
        let h = UIHoverGestureRecognizer(target: t, action: #selector(moved))
        h.cancelsTouchesInView = false
        h.delegate = t
        w.addGestureRecognizer(h)
    }

    @objc private func moved() { Beetle.here.touch() }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        Beetle.here.touch()
        state = .failed
    }
    override func canPrevent(_ other: UIGestureRecognizer) -> Bool { false }
    override func canBePrevented(by other: UIGestureRecognizer) -> Bool { false }
}

extension TouchWatch: UIGestureRecognizerDelegate {
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
}

/// Tells one thing at a time, in order: what comes while one is on its way goes out after it, once, as it is by then.
@MainActor
final class Latest {
    private let work: () async -> Void
    private var going: Task<Void, Never>?
    private var again = false

    init(_ work: @escaping () async -> Void) { self.work = work }

    func say() {
        guard going == nil else { again = true; return }
        going = Task {
            repeat { again = false; await work() } while again
            going = nil
        }
    }

    func said() async { await going?.value }
}
