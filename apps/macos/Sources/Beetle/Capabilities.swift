import ApplicationServices
import AppKit
import Foundation

@MainActor
final class Capabilities: ObservableObject {
    var accessibilityAllowed: Bool { AXIsProcessTrusted() }

    func requestAccessibility() {
        _ = AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt": true] as CFDictionary)
    }

    func openAccessibilitySettings() {
        guard let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility") else { return }
        NSWorkspace.shared.open(url)
    }
}
