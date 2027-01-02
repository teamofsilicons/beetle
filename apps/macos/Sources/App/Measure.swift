#if DEBUG
import AppKit
import SwiftUI

/// `-beetle_measure drag,scroll,slide,window`: does these to the window by itself, one after the other, and prints how long
/// the main thread was busy for each refresh of the screen. `-beetle_measure_for <seconds>` is how long each goes on, and
/// with `-beetle_measure_quit 1` it quits after the last.
@MainActor
final class Measure: NSObject {
    private static var one: Measure?
    static func start() {
        guard let what = UserDefaults.standard.string(forKey: "beetle_measure"), one == nil else { return }
        let m = Measure()
        one = m
        Task { await m.run(what.split(separator: ",").map(String.init)) }
    }

    private var mark: CFTimeInterval?, markCpu: UInt64 = 0
    private var wall = 0.0, cpu = 0.0
    private var frames: [(wall: Double, cpu: Double)] = []
    private var late = 0, last: CFTimeInterval = 0, each: CFTimeInterval = 0
    private var step: ((Double) -> Void)?, began: CFTimeInterval = 0
    private var watch: [CFRunLoopObserver] = []

    private static func ticks() -> UInt64 { clock_gettime_nsec_np(CLOCK_THREAD_CPUTIME_ID) }
    private func add() {
        guard let m = mark else { return }
        let now = CACurrentMediaTime(), c = Self.ticks()
        wall += now - m; cpu += Double(c - markCpu) / 1e9
        mark = now; markCpu = c
    }

    @objc private func tick(_ link: CADisplayLink) {
        add()
        if last > 0 { frames.append((wall, cpu)); each = link.duration; if link.timestamp - last > link.duration * 1.5 { late += Int(((link.timestamp - last) / link.duration).rounded()) - 1 } }
        last = link.timestamp
        wall = 0; cpu = 0
        step?(CACurrentMediaTime() - began)
    }

    private func during(_ name: String, _ seconds: Double, _ step: @escaping (Double) -> Void) async {
        guard let w = Windows.mainWindow, let screen = w.screen ?? NSScreen.main else { return }
        frames = []; late = 0; last = 0; wall = 0; cpu = 0; mark = CACurrentMediaTime(); markCpu = Self.ticks()
        began = CACurrentMediaTime()
        self.step = step
        let link = screen.displayLink(target: self, selector: #selector(tick))
        link.preferredFrameRateRange = CAFrameRateRange(minimum: 120, maximum: 120, preferred: 120)
        for (when, order) in [(CFRunLoopActivity.afterWaiting, CFIndex.min), (.beforeWaiting, CFIndex.max)] {
            let o = CFRunLoopObserverCreateWithHandler(nil, when.rawValue, true, order) { [weak self] _, a in
                MainActor.assumeIsolated {
                    guard let self else { return }
                    if a == .afterWaiting { self.mark = CACurrentMediaTime(); self.markCpu = Self.ticks() } else { self.add(); self.mark = nil }
                }
            }!
            CFRunLoopAddObserver(CFRunLoopGetMain(), o, .commonModes)
            watch.append(o)
        }
        link.add(to: .main, forMode: .common)
        try? await Task.sleep(nanoseconds: UInt64(seconds * 1e9))
        link.invalidate()
        watch.forEach { CFRunLoopRemoveObserver(CFRunLoopGetMain(), $0, .commonModes) }
        watch = []
        self.step = nil
        let n = frames.count, a = frames.map { $0.wall * 1000 }.sorted(), c = frames.map { $0.cpu * 1000 }.sorted()
        func at(_ l: [Double], _ p: Double) -> String { l.isEmpty ? "-" : String(format: "%.1f", l[min(l.count - 1, Int(Double(l.count) * p))]) }
        let took = Double(n + late) * each
        print("\(name): \(n) drawn in \(String(format: "%.1f", took)) s = \(String(format: "%.0f", Double(n) / max(took, 0.001))) fps (screen \(String(format: "%.0f", 1 / max(each, 0.001)))), missed \(late) · busy ms median \(at(a, 0.5)) p95 \(at(a, 0.95)) max \(at(a, 1)) · cpu ms median \(at(c, 0.5)) p95 \(at(c, 0.95)) max \(at(c, 1)) · over 8.3: \(a.filter { $0 > 8.3 }.count)")
        fflush(stdout)
    }

    private func mouse(_ type: NSEvent.EventType, _ x: CGFloat, _ y: CGFloat, _ w: NSWindow) {
        if let e = NSEvent.mouseEvent(with: type, location: NSPoint(x: x, y: y), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: w.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: type == .leftMouseUp ? 0 : 1) {
            // (Not through the window: Beetle is behind other apps while it is measured, and its first click would only be swallowed.)
            guard let all = w.contentView else { return }
            if type == .leftMouseDown { held = all.hitTest(all.superview?.convert(e.locationInWindow, from: nil) ?? e.locationInWindow) }
            switch type {
            case .leftMouseDown: held?.mouseDown(with: e)
            case .leftMouseDragged: held?.mouseDragged(with: e)
            default: held?.mouseUp(with: e)
            }
        }
    }
    private weak var held: NSView?

    private func rest(_ s: Double) async { try? await Task.sleep(nanoseconds: UInt64(s * 1e9)) }

    private func run(_ what: [String]) async {
        while !Beetle.repo.railLoaded || Windows.mainWindow == nil { await rest(0.2) }
        let long = max(1, UserDefaults.standard.double(forKey: "beetle_measure_for")), wait = UserDefaults.standard.double(forKey: "beetle_measure_after")
        await rest(max(4, wait))
        guard let w = Windows.mainWindow else { return }
        let was = w.frame
        w.setContentSize(NSSize(width: 1140, height: 760))
        await rest(1)
        print("\(Beetle.repo.items.count) chats, \(ChatPage.current?.model.entries.count ?? 0) messages, window \(w.contentView!.bounds.size), seen \(w.occlusionState.contains(.visible)), pid \(ProcessInfo.processInfo.processIdentifier)")
        fflush(stdout)
        for one in what {
            await rest(1)
            switch one {
            case "drag":
                let from = CGFloat(Prefs.shared.sidebar), y: CGFloat = 300
                mouse(.leftMouseDown, from - 0.5, y, w)
                await during("drag the list's edge", long) { t in self.mouse(.leftMouseDragged, 340 - 95 * cos(t * 2 * .pi / 1.6), y, w) }
                mouse(.leftMouseDragged, from - 0.5, y, w)
                mouse(.leftMouseUp, from - 0.5, y, w)
            case "scroll":
                var phase = 0
                await during("scroll the list", long) { t in
                    let up = Int(t / 1.2) % 2 == 1
                    guard let c = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: up ? 22 : -22, wheel2: 0, wheel3: 0) else { return }
                    c.location = CGPoint(x: w.frame.minX + 120, y: (NSScreen.screens[0].frame.height - w.frame.maxY) + 400)
                    c.setIntegerValueField(.scrollWheelEventIsContinuous, value: 1)
                    c.setIntegerValueField(.scrollWheelEventScrollPhase, value: phase == 0 ? 1 : 2)
                    phase += 1
                    if let e = NSEvent(cgEvent: c) { w.contentView?.hitTest(NSPoint(x: 120, y: w.contentView!.isFlipped ? 400 : 360))?.scrollWheel(with: e) }
                }
            case "slide":
                var n = 0
                await during("close and open the list", long) { t in
                    if Int(t / 0.7) > n - 1 { n += 1; withAnimation(Slide.animation) { Beetle.nav.sidebar.toggle() } }
                }
                if !Beetle.nav.sidebar { Beetle.nav.sidebar = true }
            case "window":
                await during("resize the window", long) { t in w.setFrame(NSRect(x: was.minX, y: w.frame.minY, width: 1040 - 100 * cos(t * 2 * .pi / 1.6), height: w.frame.height), display: true) }
            case "switch":
                // From one account to the next, twice a second.
                let all = SessionStore.shared.all.map(\.owner)
                var n = 0
                await during("switch accounts", long) { t in if Int(t / 0.5) > n - 1 { n += 1; Accounts.shared.use(all[n % all.count]) } }
            case "rest": await during("nothing at all", long) { _ in }
            default: break
            }
        }
        w.setFrame(was, display: true)
        print("done"); fflush(stdout)
        if UserDefaults.standard.bool(forKey: "beetle_measure_quit") { exit(0) }
    }
}
#endif
