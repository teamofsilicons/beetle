import SwiftUI
import UIKit

// How the iPhone and iPad set words: at sizes for a phone in the hand, growing with the reader's text size.

extension TypeStyle {
    var native: UIFont { uiFont() }

    /// At the reader's text size as it is now: asked for in a view's body, that view is drawn again when it changes.
    func uiFont(scaled: Bool = true) -> UIFont { uiFont(at: scaled ? TextSize.shared.now : nil) }

    /// At one text size; nil for the size as written.
    func uiFont(at reader: UIContentSizeCategory?) -> UIFont {
        TypeFonts.shared.font(.init(size: size, weight: weight, mono: mono, style: uiStyle, reader: reader))
    }

    private var uiStyle: UIFont.TextStyle {
        switch relativeTo {
        case .caption, .caption2, .footnote: return .footnote
        case .title, .title2, .title3, .largeTitle: return .title2
        case .headline, .subheadline: return .headline
        default: return .body
        }
    }
}

/// The reader's text size (Settings, Display & Brightness), followed while a screen is open.
@Observable
final class TextSize: @unchecked Sendable {
    static let shared = TextSize()
    private(set) var now = TextSize.read()
    @ObservationIgnored private var watch: NSObjectProtocol?

    init() {
        watch = NotificationCenter.default.addObserver(forName: UIContentSizeCategory.didChangeNotification, object: nil, queue: .main) { [weak self] n in
            self?.set(n.userInfo?[UIContentSizeCategory.newValueUserInfoKey] as? UIContentSizeCategory ?? TextSize.read())
        }
    }

    private static func read() -> UIContentSizeCategory {
        guard Thread.isMainThread else { return UITraitCollection.current.preferredContentSizeCategory }
        return MainActor.assumeIsolated { UIScreen.main.traitCollection.preferredContentSizeCategory }
    }

    func set(_ size: UIContentSizeCategory) { if size != now { now = size } }
}

/// Every font in use, kept: a chat asks for the same few at each line it draws.
final class TypeFonts: @unchecked Sendable {
    static let shared = TypeFonts()
    struct Cut: Hashable {
        var size: CGFloat
        var weight: CGFloat
        var mono: Bool
        var style: UIFont.TextStyle
        var reader: UIContentSizeCategory?
    }
    private let lock = NSLock()
    private var kept: [Cut: UIFont] = [:]

    func font(_ c: Cut) -> UIFont {
        lock.lock()
        defer { lock.unlock() }
        if let hit = kept[c] { return hit }
        let f = Self.make(c)
        kept[c] = f
        return f
    }

    static func make(_ c: Cut) -> UIFont {
        let base = c.mono ? UIFont.monospacedSystemFont(ofSize: c.size, weight: .regular) : Fonts.allo(c.size, c.weight)
        guard let reader = c.reader else { return base }
        return UIFontMetrics(forTextStyle: c.style).scaledFont(for: base, maximumPointSize: c.size * 1.6, compatibleWith: UITraitCollection(preferredContentSizeCategory: reader))
    }
}

enum Txt {
    static let body = TypeStyle(size: 15, line: 21)
    static let bubble = TypeStyle(size: 16, line: 22)
    static let small = TypeStyle(size: 13, line: 18, color: Ui.textMuted, relativeTo: .footnote)
    static let tiny = TypeStyle(size: 11, line: 14, color: Ui.textMuted, relativeTo: .caption)
    static let label = TypeStyle(size: 15, line: 20, weight: 500)
    static let title = TypeStyle(size: 17, line: 22, weight: 600, relativeTo: .headline)
    static let heading = TypeStyle(size: 22, line: 28, weight: 600, tracking: -0.02, relativeTo: .title2)
    static let display = TypeStyle(size: 30, line: 36, weight: 700, tracking: -0.03, relativeTo: .title)
    static let mono = TypeStyle(size: 13, line: 18, tracking: 0, relativeTo: .footnote, mono: true)
    /// A heading in a message, and a smaller one.
    static let bubbleHeads: (CGFloat, CGFloat) = (18, 16)
}

extension View {
    /// Sets words in one of Beetle's styles.
    func type(_ s: TypeStyle) -> some View { modifier(Typed(style: s)) }
}

private struct Typed: ViewModifier {
    var style: TypeStyle
    @Environment(\.dynamicTypeSize) private var reader

    func body(content: Content) -> some View {
        let f = style.uiFont(at: UIContentSizeCategory(reader))
        return content.font(Font(f))
            .foregroundStyle(style.color)
            .tracking(style.tracking * style.size)
            .lineSpacing(max(0, (style.line / style.size) * f.pointSize - f.lineHeight))
    }
}
