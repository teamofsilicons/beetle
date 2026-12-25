import AppKit
import Carbon.HIToolbox
import ApplicationServices
import ScreenCaptureKit

/// Other apps on this Mac, for a silicon allowed `control`: which are open, their windows, what one
/// shows (as the Mac tells a screen reader), and pressing and typing there.
@MainActor
enum Apps {
    struct No: LocalizedError {
        var what: String
        var refused = false
        var errorDescription: String? { what }
    }

    // ---------- what stays out of reach ----------

    /// Beetle itself, and where permissions and passwords live: never a silicon's to see into or use.
    private static let guarded: Set<String> = ["com.apple.systempreferences", "com.apple.keychainaccess", "com.apple.passwords", "com.apple.securityagent", "com.apple.localauthentication.uiagent", "com.apple.loginwindow", "com.apple.usernotificationcenter",
                                               "com.apple.coreservices.uiagent", "com.apple.authorizationhost", "com.apple.accessibility.universalaccessauthwarn", "com.apple.notificationcenterui", "com.apple.controlcenter", "com.1password.1password", "com.bitwarden.desktop"]
    /// A terminal through another app would be the terminal without being allowed it.
    private static let shells: Set<String> = ["com.apple.terminal", "com.googlecode.iterm2", "dev.warp.warp-stable", "com.mitchellh.ghostty", "net.kovidgoyal.kitty", "org.alacritty", "com.github.wez.wezterm", "co.zeit.hyper", "org.tabby", "com.apple.scripteditor2", "com.apple.automator", "com.apple.shortcuts"]

    static func isGuarded(_ a: NSRunningApplication) -> Bool { isGuarded(id: a.bundleIdentifier, name: a.localizedName) || a.processIdentifier == ProcessInfo.processInfo.processIdentifier }
    static func isGuarded(id: String?, name: String?) -> Bool {
        let i = (id ?? "").lowercased()
        return guarded.contains(i) || i.hasPrefix("com.teamofsilicons.beetle") || (name ?? "").lowercased() == "beetle"
    }

    static func usable(_ a: NSRunningApplication, act: Bool) throws {
        let name = a.localizedName ?? "That app"
        if isGuarded(a) { throw No(what: "\(name) is out of reach: only the person changes permissions and passwords.", refused: true) }
        if act, shells.contains((a.bundleIdentifier ?? "").lowercased()) { throw No(what: "Use a terminal of your own for that, not \(name).", refused: true) }
    }

    // ---------- apps and windows ----------

    static var open: [NSRunningApplication] { NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular } }

    static func find(_ name: String) throws -> NSRunningApplication {
        let n = name.lowercased().replacingOccurrences(of: ".app", with: "")
        let all = open
        if let a = all.first(where: { $0.localizedName?.lowercased() == n || $0.bundleIdentifier?.lowercased() == n }) ?? all.first(where: { $0.localizedName?.lowercased().contains(n) == true }) { return a }
        throw No(what: "\(name) isn’t open.")
    }

    static func list() -> JSON {
        let front = NSWorkspace.shared.frontmostApplication?.processIdentifier
        return .array(open.map { JSON.of(["name": $0.localizedName ?? "", "id": $0.bundleIdentifier, "front": $0.processIdentifier == front]) })
    }

    static func start(_ name: String) async throws -> JSON {
        guard !name.contains("/") else { throw No(what: "Give the app’s name, not a path.", refused: true) }
        let n = name.hasSuffix(".app") ? String(name.dropLast(4)) : name
        let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: n)
            ?? ["/Applications", "/System/Applications", "/System/Applications/Utilities", Paths.home + "/Applications"].map { URL(fileURLWithPath: "\($0)/\(n).app") }.first { FileManager.default.fileExists(atPath: $0.path) }
        guard let url else { throw No(what: "There is no app called \(name) here.") }
        // The system also knows apps by what a project folder holds: one a silicon made would run outside its fence.
        guard Paths.inside(Paths.plain(url.path), ["/Applications", "/System", Paths.home + "/Applications"]) else { throw No(what: "\(n) is not among the apps of this Mac.", refused: true) }
        let id = Bundle(url: url)?.bundleIdentifier
        if isGuarded(id: id, name: n) { throw No(what: "\(n) is out of reach.", refused: true) }
        if shells.contains((id ?? "").lowercased()) { throw No(what: "Use a terminal of your own for that, not \(n).", refused: true) }
        let c = NSWorkspace.OpenConfiguration()
        let a = try await NSWorkspace.shared.openApplication(at: url, configuration: c)
        return JSON.of(["opened": a.localizedName ?? n])
    }

    static func windows(_ app: String?) throws -> JSON {
        let only = try app.map(find)
        let info = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
        var out: [JSON] = []
        for w in info where (w[kCGWindowLayer as String] as? Int) == 0 {
            guard let pid = w[kCGWindowOwnerPID as String] as? pid_t, only == nil || only?.processIdentifier == pid, let a = NSRunningApplication(processIdentifier: pid), a.activationPolicy == .regular else { continue }
            let b = w[kCGWindowBounds as String] as? [String: Double]
            // A title is only told where Beetle may see the screen or the app's windows; guarded ones never.
            let title = isGuarded(a) ? nil : (w[kCGWindowName as String] as? String)?.nilIfBlank
            out.append(JSON.of(["app": a.localizedName ?? "", "title": title ?? "", "x": b?["X"], "y": b?["Y"], "width": b?["Width"], "height": b?["Height"]]))
        }
        return .array(out)
    }

    /// The apps on this Mac, for a silicon allowed to know them.
    nonisolated static func installed() -> [String] {
        var names: Set<String> = []
        for dir in ["/Applications", "/System/Applications", Paths.home + "/Applications"] {
            for f in (try? FileManager.default.contentsOfDirectory(atPath: dir)) ?? [] where f.hasSuffix(".app") { names.insert(String(f.dropLast(4))) }
        }
        return names.sorted()
    }

    // ---------- what an app shows ----------

    /// Whether the person let Beetle use other apps, in System Settings.
    static var trusted: Bool { AXIsProcessTrusted() }

    /// The elements told of last, by app: a target is one of their numbers.
    private static var told: [pid_t: [AXUIElement]] = [:]

    private static func value(_ e: AXUIElement, _ name: String) -> AnyObject? {
        var v: AnyObject?
        return AXUIElementCopyAttributeValue(e, name as CFString, &v) == .success ? v : nil
    }
    private static func text(_ e: AXUIElement, _ name: String) -> String? { (value(e, name) as? String)?.nilIfBlank }
    private static func kids(_ e: AXUIElement) -> [AXUIElement] { value(e, kAXChildrenAttribute) as? [AXUIElement] ?? [] }

    private static func needTrust() throws { if !trusted { throw No(what: "This Mac doesn’t let Beetle use other apps yet. The person turns it on in System Settings, Privacy & Security, Accessibility.") } }

    static func tree(_ name: String) throws -> String {
        let a = try find(name)
        try usable(a, act: false)
        try needTrust()
        let root = AXUIElementCreateApplication(a.processIdentifier)
        AXUIElementSetMessagingTimeout(root, 3)
        // Apps built on a browser tell nothing until they are asked to.
        AXUIElementSetAttributeValue(root, "AXManualAccessibility" as CFString, kCFBooleanTrue)
        var list: [AXUIElement] = [], out = "", left = 1500
        func walk(_ e: AXUIElement, _ depth: Int) {
            guard left > 0, depth < 40 else { return }
            let role = text(e, kAXRoleAttribute) ?? ""
            let secure = text(e, kAXSubroleAttribute) == "AXSecureTextField"
            let title = [text(e, kAXTitleAttribute), text(e, kAXDescriptionAttribute), text(e, kAXPlaceholderValueAttribute)].compactMap { $0 }.first
            var v = secure ? nil : value(e, kAXValueAttribute).flatMap { ($0 as? String) ?? ($0 as? NSNumber)?.stringValue }
            if let t = v, t.count > 400 { v = t.prefix(400) + "…" }
            let word = (text(e, kAXRoleDescriptionAttribute) ?? role.replacingOccurrences(of: "AX", with: "")).lowercased()
            // Boxes that only hold others are left out, and what is in them moves up.
            let empty = ["AXGroup", "AXSplitGroup", "AXScrollArea", "AXUnknown", "AXLayoutArea", "AXLayoutItem", "AXGenericElement", "AXSplitter", "AXScrollBar", "AXCell", "AXRow", "AXColumn"].contains(role) && title == nil && v == nil
            var next = depth
            if !empty {
                left -= 1
                list.append(e)
                var line = String(repeating: "  ", count: depth) + "\(list.count) \(word)"
                if let title { line += " “\(title.replacingOccurrences(of: "\n", with: " "))”" }
                if let v, v != title { line += " = \(v.replacingOccurrences(of: "\n", with: "⏎"))" }
                if value(e, kAXEnabledAttribute) as? Bool == false { line += " (off)" }
                if value(e, kAXFocusedAttribute) as? Bool == true { line += " (focused)" }
                if value(e, kAXSelectedAttribute) as? Bool == true { line += " (selected)" }
                out += line + "\n"
                next += 1
            }
            if role == "AXScrollBar" { return }
            for k in kids(e) { walk(k, next) }
        }
        let windows = value(root, kAXWindowsAttribute) as? [AXUIElement] ?? []
        for w in windows { walk(w, 0) }
        if let bar = value(root, kAXMenuBarAttribute) {
            let names = kids(bar as! AXUIElement).compactMap { text($0, kAXTitleAttribute) }
            if !names.isEmpty { out += "menus: \(names.joined(separator: ", ")) (use one: action menu, target “File > New”)\n" }
        }
        told[a.processIdentifier] = list
        if left <= 0 { out += "… there is more than this\n" }
        return out.isEmpty ? "\(a.localizedName ?? name) has no window open.\n" : out
    }

    static func act(_ name: String, target: String, action: String, words: String?) throws -> JSON {
        let a = try find(name)
        try usable(a, act: true)
        try needTrust()
        let root = AXUIElementCreateApplication(a.processIdentifier)
        AXUIElementSetMessagingTimeout(root, 5)
        if action == "menu" { try menu(root, target); return JSON.of(["did": "menu", "target": target]) }
        let e = try element(a, root, target)
        func check(_ r: AXError) throws { if r != .success { throw No(what: r == .cannotComplete ? "The app didn’t answer." : r == .invalidUIElement ? "That is gone. Look again with ui.tree." : "That can’t be done there (\(r.rawValue)).") } }
        switch action {
        case "press":
            let r = AXUIElementPerformAction(e, kAXPressAction as CFString)
            if r == .actionUnsupported || r == .attributeUnsupported { try click(e) } else { try check(r) }
        case "focus": try check(AXUIElementSetAttributeValue(e, kAXFocusedAttribute as CFString, kCFBooleanTrue))
        case "set":
            if text(e, kAXSubroleAttribute) == "AXSecureTextField" { throw No(what: "Only the person types a password.", refused: true) }
            try check(AXUIElementSetAttributeValue(e, kAXValueAttribute as CFString, (words ?? "") as CFString))
        case "type":
            if text(e, kAXSubroleAttribute) == "AXSecureTextField" || IsSecureEventInputEnabled() { throw No(what: "Only the person types a password.", refused: true) }
            a.activate()
            _ = AXUIElementSetAttributeValue(e, kAXFocusedAttribute as CFString, kCFBooleanTrue)
            usleep(120_000)
            guard NSWorkspace.shared.frontmostApplication?.processIdentifier == a.processIdentifier else { throw No(what: "\(name) couldn’t be brought to the front.") }
            type(words ?? "", to: a.processIdentifier)
        case "select": try check(AXUIElementSetAttributeValue(e, kAXSelectedAttribute as CFString, kCFBooleanTrue))
        case "raise": a.activate(); try check(AXUIElementPerformAction(e, kAXRaiseAction as CFString))
        case "scroll": try check(AXUIElementPerformAction(e, "AXScrollToVisible" as CFString))
        default: throw No(what: "“\(action)” is not something to do there.")
        }
        return JSON.of(["did": action, "target": target])
    }

    /// One of the numbers ui.tree gave, or the words on something.
    private static func element(_ a: NSRunningApplication, _ root: AXUIElement, _ target: String) throws -> AXUIElement {
        let list = told[a.processIdentifier] ?? []
        if let n = Int(target) {
            guard list.indices.contains(n - 1) else { throw No(what: "There is no \(n). Look again with ui.tree.") }
            return list[n - 1]
        }
        let t = target.lowercased()
        func says(_ e: AXUIElement, _ same: Bool) -> Bool {
            [kAXTitleAttribute, kAXDescriptionAttribute, kAXPlaceholderValueAttribute].contains { name in text(e, name).map { same ? $0.lowercased() == t : $0.lowercased().contains(t) } == true }
        }
        if list.isEmpty { _ = try tree(a.bundleIdentifier ?? a.localizedName ?? "") }
        let now = told[a.processIdentifier] ?? []
        guard let e = now.first(where: { says($0, true) }) ?? now.first(where: { says($0, false) }) else { throw No(what: "Nothing there says “\(target)”.") }
        return e
    }

    private static func menu(_ root: AXUIElement, _ path: String) throws {
        guard let bar = value(root, kAXMenuBarAttribute) else { throw No(what: "That app has no menus.") }
        var at = bar as! AXUIElement
        for part in path.components(separatedBy: ">").map({ $0.trimmingCharacters(in: .whitespaces) }) {
            var items = kids(at)
            if items.count == 1, text(items[0], kAXRoleAttribute) == kAXMenuRole { items = kids(items[0]) }
            guard let next = items.first(where: { text($0, kAXTitleAttribute)?.lowercased().replacingOccurrences(of: "…", with: "") == part.lowercased().replacingOccurrences(of: "…", with: "").replacingOccurrences(of: "...", with: "") }) else {
                throw No(what: "There is no “\(part)” in that menu. It has: \(items.compactMap { text($0, kAXTitleAttribute) }.joined(separator: ", ")).")
            }
            at = next
        }
        let r = AXUIElementPerformAction(at, kAXPressAction as CFString)
        if r != .success { throw No(what: "That menu item can’t be used now.") }
    }

    /// A real click, for what can't be pressed otherwise; only when it is that app's own window there.
    private static func click(_ e: AXUIElement) throws {
        var p = CGPoint.zero, s = CGSize.zero
        guard let pv = value(e, kAXPositionAttribute), let sv = value(e, kAXSizeAttribute), AXValueGetValue(pv as! AXValue, .cgPoint, &p), AXValueGetValue(sv as! AXValue, .cgSize, &s), s.width > 0 else { throw No(what: "That can’t be pressed.") }
        var pid: pid_t = 0, there: AXUIElement?, owner: pid_t = 0
        AXUIElementGetPid(e, &pid)
        NSRunningApplication(processIdentifier: pid)?.activate()
        usleep(150_000)
        let at = CGPoint(x: p.x + s.width / 2, y: p.y + s.height / 2)
        guard AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(), Float(at.x), Float(at.y), &there) == .success, let there, AXUIElementGetPid(there, &owner) == .success, owner == pid else { throw No(what: "Something else is in front of it.") }
        // Into the session, not as a mouse would: nobody is at the Mac because a silicon clicked (AtDesk.idle).
        let hand = CGEventSource(stateID: .privateState)
        for t in [CGEventType.leftMouseDown, .leftMouseUp] { CGEvent(mouseEventSource: hand, mouseType: t, mouseCursorPosition: at, mouseButton: .left)?.post(tap: .cgSessionEventTap) }
    }

    /// Typed to that app alone, whatever comes to the front meanwhile.
    private static func type(_ s: String, to pid: pid_t) {
        for part in s.components(separatedBy: "\n").enumerated() {
            if part.offset > 0 { for down in [true, false] { CGEvent(keyboardEventSource: nil, virtualKey: 36, keyDown: down)?.postToPid(pid) } }
            let u = Array(part.element.utf16)
            for at in stride(from: 0, to: u.count, by: 16) {
                let chunk = Array(u[at..<min(at + 16, u.count)])
                for down in [true, false] {
                    guard let e = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: down) else { continue }
                    e.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: chunk)
                    e.postToPid(pid)
                }
                usleep(4000)
            }
        }
    }

    // ---------- the screen ----------

    static var seesScreen: Bool { CGPreflightScreenCaptureAccess() }

    /// A display, or one app's windows. Beetle and what holds passwords are left out of it.
    static func picture(app: String?, display: Int?) async throws -> (data: Data, width: Int, height: Int) {
        guard seesScreen else { throw No(what: "This Mac doesn’t let Beetle see the screen yet. The person turns it on in System Settings, Privacy & Security, Screen & System Audio Recording.") }
        let all = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        let hidden = all.applications.filter { isGuarded(id: $0.bundleIdentifier, name: $0.applicationName) }
        guard !all.displays.isEmpty else { throw No(what: "No screen is on.") }
        var filter: SCContentFilter
        if let app {
            let a = try find(app)
            try usable(a, act: false)
            let mine = all.windows.filter { $0.owningApplication?.processID == a.processIdentifier && $0.windowLayer == 0 && $0.frame.width > 40 }
            guard let w = mine.max(by: { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }) else { throw No(what: "\(app) has no window on the screen.") }
            filter = SCContentFilter(desktopIndependentWindow: w)
        } else {
            let d = display.flatMap { all.displays.indices.contains($0) ? all.displays[$0] : nil } ?? all.displays.first { $0.displayID == CGMainDisplayID() } ?? all.displays[0]
            filter = SCContentFilter(display: d, excludingApplications: hidden, exceptingWindows: [])
        }
        let c = SCStreamConfiguration()
        let size = filter.contentRect.size, scale = min(CGFloat(filter.pointPixelScale), 2400 / max(size.width, size.height, 1))
        c.width = max(1, Int(size.width * scale)); c.height = max(1, Int(size.height * scale))
        c.showsCursor = false
        let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: c)
        guard let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { throw No(what: "The picture couldn’t be made.") }
        return (png, image.width, image.height)
    }
}
