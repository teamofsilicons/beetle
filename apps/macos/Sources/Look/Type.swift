import AppKit
import SwiftUI

// How the Mac sets words, at sizes a desktop reads at; and its colours that follow the light and the dark look.

extension TypeStyle {
    var native: NSFont { mono ? NSFont.monospacedSystemFont(ofSize: size, weight: weight >= 600 ? .semibold : .regular) : Fonts.allo(size, weight) }
}

enum Txt {
    static let body = TypeStyle(size: 14, line: 20)
    /// The words in a chat, as big as the person likes them (Settings).
    static var bubble: TypeStyle { TypeStyle(size: 14.5 * ChatSize.now.by, line: 20.5 * ChatSize.now.by) }
    static let small = TypeStyle(size: 12.5, line: 17, color: Ui.textMuted)
    static let tiny = TypeStyle(size: 11, line: 14, color: Ui.textMuted)
    static let label = TypeStyle(size: 13.5, line: 18, weight: 500)
    static let title = TypeStyle(size: 15, line: 20, weight: 600)
    static let heading = TypeStyle(size: 20, line: 26, weight: 600, tracking: -0.02)
    static let display = TypeStyle(size: 28, line: 34, weight: 700, tracking: -0.03)
    static let mono = TypeStyle(size: 12, line: 17, tracking: 0, mono: true)
    /// A heading in a message, and a smaller one.
    static var bubbleHeads: (CGFloat, CGFloat) { (17 * ChatSize.now.by, 15 * ChatSize.now.by) }
}

extension View {
    /// Sets words in one of Beetle's styles.
    func type(_ s: TypeStyle) -> some View {
        let f = s.native
        return self.font(Font(f))
            .foregroundStyle(s.color)
            .tracking(s.tracking * s.size)
            .lineSpacing(max(0, s.line - (f.ascender - f.descender + f.leading)))
    }
}

extension NSColor {
    convenience init(hex: UInt32, alpha: CGFloat = 1) {
        self.init(srgbRed: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: alpha)
    }

    static func both(_ light: UInt32, _ dark: UInt32) -> NSColor {
        NSColor(name: nil) { $0.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? NSColor(hex: dark) : NSColor(hex: light) }
    }
}
