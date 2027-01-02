#if DEBUG
import AppKit
import SwiftUI

/// `-beetle_do "wait 2; shot one.png; use c:dev.acme; wait 1; shot two.png; quit"`: does these one after the other, to look at the
/// app where nobody can press a key in it. Pictures go to the folder `-beetle_shots`.
///
///   wait <seconds>   shot <name>   size <width>x<height>   look light|dark   open <beetle link>   use <account>
///   menu             the accounts' menu at the foot, open        add       "Add an account"
///   say              prints what the window shows: the account, how many chats, what is open
@MainActor
enum DoList {
    static func start() {
        guard let all = UserDefaults.standard.string(forKey: "beetle_do") else { return }
        Task {
            for one in all.split(separator: ";").map({ $0.trimmingCharacters(in: .whitespaces) }) where !one.isEmpty {
                let p = one.split(separator: " ", maxSplits: 1).map(String.init)
                await act(p[0], p.count > 1 ? p[1] : "")
            }
        }
    }

    private static func act(_ what: String, _ with: String) async {
        switch what {
        case "wait": try? await Task.sleep(for: .seconds(Double(with) ?? 1))
        case "shot": shot(with)
        case "size":
            let s = with.split(separator: "x").compactMap { Double($0) }
            if s.count == 2, let w = Windows.mainWindow { w.setContentSize(NSSize(width: s[0], height: s[1])) }
        case "look": Prefs.shared.appearance = with; Appearance.apply()
        case "open": if let u = URL(string: with) { Links.open(u) }
        case "use": if let o = SessionStore.shared.named(with) { Accounts.shared.use(o) } else { print("do: nobody here is \(with)") }
        case "menu": if let w = Windows.mainWindow { AccountMenu.make().open(.button(NSRect(x: w.frame.minX + 8, y: w.frame.minY + 8, width: 200, height: 44), up: true), over: w) }
        case "page": if let p = ["add": BeginPage.add, "make": .make, "orgs": .orgs, "welcome": .welcome, "choose": .choose][with] ?? Begin.page(in: with) { Begin.shared.open(p) }
        case "new": Beetle.nav.go(.newSilicon(resume: nil))
        case "say": print("do: \(Accounts.shared.now?.accountId ?? "nobody") · \(Beetle.repo.me?.account?.id ?? "-") · \(Beetle.repo.items.count) chats · \(Beetle.nav.page.map { "\($0)" } ?? "nothing open") · \(Accounts.shared.here.map { "\($0.place) \($0.unread)" }.joined(separator: ", "))"); fflush(stdout)
        // Keys as if they were pressed in the window: `esc`, `down`, `up`, `enter`; `type some words` puts them in where the keys are.
        case "esc": press(53, "\u{1b}")
        case "down": press(125, "\u{f701}")
        case "up": press(126, "\u{f700}")
        case "enter": press(36, "\r")
        case "type": (Windows.mainWindow?.firstResponder as? NSTextView)?.insertText(with, replacementRange: NSRange(location: NSNotFound, length: 0))
        case "close": Windows.mainWindow?.performClose(nil)
        case "main": Windows.main()
        case "beside": withAnimation(Slide.animation) { Beetle.nav.beside = ["about": Beside.info, "files": .files, "search": .search][with] }
        case "list": withAnimation(Slide.animation) { Beetle.nav.sidebar.toggle() }
        case "find": Beetle.nav.searching += 1
        // As if somebody had it in front (started so, another app is), and as if it went to the back.
        case "front": Beetle.foreground = true; Counted.shared.front()
        case "back": Beetle.foreground = false; Counted.shared.back()
        case "answer": await Counted.shared.answer(with == "yes")
        case "keys":
            let at = Windows.mainWindow?.firstResponder, row = at as? ChatListRow
            print("do: keys \(at.map { "\(type(of: $0))" } ?? "-") \(row?.key ?? "") · open \(Beetle.nav.page?.chatKey ?? "nothing") · beside \(Beetle.nav.beside != nil) · draft \(Beetle.repo.items.compactMap { i in Beetle.repo.draftPreview(for: i).map { "\(i.key)=\($0)" } }) · unread \(Beetle.repo.items.map(\.unread).reduce(0, +))"); fflush(stdout)
        case "quit": exit(0)
        default: print("do: \(what)?")
        }
    }

    private static func press(_ code: UInt16, _ c: String) {
        guard let w = Windows.mainWindow else { return }
        for t in [NSEvent.EventType.keyDown, .keyUp] {
            if let e = NSEvent.keyEvent(with: t, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: w.windowNumber, context: nil, characters: c, charactersIgnoringModifiers: c, isARepeat: false, keyCode: code) { NSApp.sendEvent(e) }
        }
    }

    /// The window, with what lies over it in windows of its own.
    private static func shot(_ name: String) {
        guard let main = Windows.mainWindow, let to = UserDefaults.standard.string(forKey: "beetle_shots") else { return }
        let over = NSApp.windows.filter { $0 !== main && $0.isVisible && $0.contentView != nil && $0.frame.width > 20 && ($0.sheetParent === main || $0 is BeetleMenuPanel || $0.parent === main) }
        let all = ([main] + over).reduce(main.frame) { $0.union($1.frame) }, scale: CGFloat = 2
        guard let pic = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(all.width * scale), pixelsHigh: Int(all.height * scale), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return }
        pic.size = all.size
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: pic)
        for w in [main] + over {
            guard let v = w.contentView, let r = v.bitmapImageRepForCachingDisplay(in: v.bounds) else { continue }
            v.cacheDisplay(in: v.bounds, to: r)
            r.draw(in: NSRect(x: w.frame.minX - all.minX, y: w.frame.minY - all.minY, width: v.bounds.width, height: v.bounds.height))
        }
        NSGraphicsContext.restoreGraphicsState()
        try? pic.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: to).appendingPathComponent(name))
    }
}
#endif
