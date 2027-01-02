import XCTest
import SwiftUI
@testable import Beetle

/// The main screens drawn at an iPad's sizes on an iPhone simulator, to look at: only when BEETLE_DRAW says where the
/// pictures go, with the Beetle LiveTests uses. The two columns are Beetle's own, so they are laid out as an iPad would;
/// sheets, the keyboard and what iPadOS adds are not, so this never stands in for looking at an iPad.
@MainActor
final class DrawnWideTests: XCTestCase {
    func testTheMainScreensAtAnIPadsSizes() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let folder = env["BEETLE_DRAW"], let at = env["BEETLE_LIVE"], at.hasPrefix("http://127.0.0.1:") else { throw XCTSkip("Nowhere to draw") }
        UserDefaults.standard.set(at, forKey: "beetle_url")
        defer { UserDefaults.standard.removeObject(forKey: "beetle_url") }
        Accounts.shared.alone(SignIn(base: at, sid: "dev", accountId: "c:dev"))
        Calls.noMic = true
        // The app's own window, made that big: a second one of ours would be an iPad's extra window.
        let scene = try XCTUnwrap(Windows.shared.scene), app = try XCTUnwrap(scene.windows.first { $0.windowLevel == .normal && !$0.isHidden })
        let was = app.frame
        defer {
            app.frame = was
            app.traitOverrides.remove(UITraitHorizontalSizeClass.self)
            app.traitOverrides.remove(UITraitVerticalSizeClass.self)
        }
        for size in [CGSize(width: 1376, height: 1032), CGSize(width: 1032, height: 1376), CGSize(width: 744, height: 1133)] {
            Beetle.nav.reset()
            // (The call shows in a window of its own, over the app's.)
            func windows() -> [UIWindow] { scene.windows.filter { !$0.isHidden && ($0 === app || $0.windowLevel == .normal + 20) }.sorted { $0.windowLevel < $1.windowLevel } }
            func fit() {
                for w in windows() where w.frame.size != size {
                    w.traitOverrides.horizontalSizeClass = .regular
                    w.traitOverrides.verticalSizeClass = .regular
                    w.frame = CGRect(origin: .zero, size: size)
                }
            }
            func draw(_ name: String, after seconds: Double = 2.5) async throws {
                fit()
                try await Task.sleep(for: .seconds(seconds))
                fit()
                let f = UIGraphicsImageRendererFormat(); f.scale = 1.5
                let img = UIGraphicsImageRenderer(size: size, format: f).image { _ in
                    for w in windows() { w.layoutIfNeeded(); w.drawHierarchy(in: CGRect(origin: .zero, size: size), afterScreenUpdates: true) }
                }
                try XCTUnwrap(img.pngData()).write(to: URL(fileURLWithPath: "\(folder)/ipad-drawn-\(Int(size.width))x\(Int(size.height))-\(name).png"))
            }
            try await draw("chats", after: 5)
            let pages: [(String, Screen)] = [("chat", .chat("s:scout")), ("group", .chat("c:g:launch")), ("silicon", .info("s:scout")), ("settings", .settings), ("home", .settingsPart(.home)), ("models", .homeModels),
                                             ("new-chat", .newChat), ("new-silicon", .newSilicon(resume: nil)), ("phone-tools", .phoneTools), ("shared", .shared("c:g:launch"))]
            for (name, screen) in pages {
                Beetle.nav.path = [screen]
                try await draw(name)
            }
            Beetle.nav.path = [.chat("s:scout")]
            let ring = Ringing(.of(["ringid": "pretend-\(UUID().uuidString.lowercased())", "invitation": "pretend", "expires_in_ms": 45_000,
                                    "from": JSON.of(["id": "si:scout", "kind": "silicon", "name": "Scout", "uuid": "08e2060e-a138-457c-8d2d-a864a75eb9ac"]), "group": false, "others": JSON.array([])]))
            Beetle.calls.ringIn(ring)
            try await draw("call-rings")
            Beetle.calls.answer(ring)
            try await draw("call", after: 6)
            Beetle.calls.expanded = false
            try await draw("call-small", after: 1.5)
            Beetle.calls.hangUp()
            try await Task.sleep(for: .seconds(1.5))
            // A chat's own window, and the one iPadOS opens with no chat yet.
            for (name, key) in [("own-window", "s:scout"), ("own-window-empty", nil)] as [(String, String?)] {
                let own = UIWindow(windowScene: scene)
                own.windowLevel = .normal + 20
                own.rootViewController = UIHostingController(rootView: ChatWindow(key: key).environment(\.scenePhase, .active).preferredColorScheme(.light).tint(Ui.accent))
                own.isHidden = false
                try await draw(name)
                own.isHidden = true
                own.windowScene = nil
            }
        }
        Beetle.nav.reset()
    }
}
