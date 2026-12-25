import SwiftUI
import CoreText

/// Silicon UI's tokens (ui.teamofsilicons.com, registry/foundation.css), as Beetle's web pages use
/// them (web/styles.css): a near-white base so what is in it carries the colour, flat colour only
/// (never a gradient), small radii drawn as squircles, Allo as the face and Phosphor for icons.
enum Ui {
    static let background = Color(hex: 0xFFFFFF)
    static let canvas = Color(hex: 0xFAFAFA)
    static let muted = Color(hex: 0xF3F3F3)
    static let pressed = Color(hex: 0xE8E8E8)
    static let ink = Color(hex: 0x1B1B1B)
    static let soft = Color(hex: 0x353535)
    static let secondary = Color(hex: 0x555555)
    static let textMuted = Color(hex: 0x737373)
    static let faint = Color(hex: 0xA4A4A4)
    static let border = Color(hex: 0xEBEBEB)
    static let borderSubtle = Color(hex: 0xF3F3F3)
    static let borderStrong = Color(hex: 0xCDCDCD)
    static let accent = Color(hex: 0x3460F0)
    static let accentStrong = Color(hex: 0x2449C9)
    static let accentSubtle = Color(hex: 0xEEF2FE)
    static let primary = Color(hex: 0x181818)
    static let success = Color(hex: 0x1F8A55)
    static let warning = Color(hex: 0x9C6300)
    static let danger = Color(hex: 0xC4321F)
    static let scrim = Color.black.opacity(0.3)
    static let track = Color(hex: 0xDCDCDC)
    static let otherBubble = Color(hex: 0xF0F0F2)

    /// A tone: its fill, the ink for words on its tint, and the tint (web/styles.css --tone-*).
    struct Tone: Hashable, Sendable {
        let fill: Color
        let ink: Color
        let tint: Color
    }

    static let blue = Tone(fill: Color(hex: 0x0562EF), ink: Color(hex: 0x074DB7), tint: Color(hex: 0xE1ECFD))
    static let violet = Tone(fill: Color(hex: 0x7747FF), ink: Color(hex: 0x5528CE), tint: Color(hex: 0xEDE7FF))
    static let green = Tone(fill: Color(hex: 0x0DB879), ink: Color(hex: 0x087C54), tint: Color(hex: 0xDEF6EE))
    static let amber = Tone(fill: Color(hex: 0xF3AD20), ink: Color(hex: 0x9C6300), tint: Color(hex: 0xFDF2DB))
    static let orange = Tone(fill: Color(hex: 0xF48120), ink: Color(hex: 0xAA4700), tint: Color(hex: 0xFEEFE2))
    static let coral = Tone(fill: Color(hex: 0xF15F55), ink: Color(hex: 0xB92C27), tint: Color(hex: 0xFDE9E7))
    static let rose = Tone(fill: Color(hex: 0xED4E9D), ink: Color(hex: 0xAE2570), tint: Color(hex: 0xFDE6F1))
    /// In the order web/ui.js toneOf picks them.
    static let tones = [blue, violet, green, orange, rose, amber, coral]

    static func tone(named name: String?) -> Tone {
        switch name {
        case "violet": return violet
        case "green": return green
        case "amber": return amber
        case "orange": return orange
        case "coral": return coral
        case "rose": return rose
        default: return blue
        }
    }

    // Corners: Silicon UI's small radii, as it draws them where squircles are (4/11/14/21).
    static let rDetail: CGFloat = 4
    static let rControl: CGFloat = 11
    static let rContainer: CGFloat = 14
    static let rOverlay: CGFloat = 21
    static let bubble: CGFloat = 18
    static let bubbleTight: CGFloat = 5
}

extension Color {
    init(hex: UInt32, opacity: Double = 1) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255, opacity: opacity)
    }
}

/// web/ui.js toneOf: everyone without a photo gets a colour of their own, the same everywhere.
func toneOf(_ key: String?) -> Ui.Tone {
    var n: UInt64 = 0
    for u in (key ?? "").unicodeScalars { n = (n &* 31 &+ UInt64(u.value)) & 0xffff_ffff }
    return Ui.tones[Int(n % UInt64(Ui.tones.count))]
}

/// web/ui.js initials.
func initials(_ name: String?) -> String {
    var s = name ?? "?"
    for p in ["si:", "c:", "g:"] where s.hasPrefix(p) { s = String(s.dropFirst(p.count)); break }
    let words = s.split(whereSeparator: { $0.isWhitespace || $0 == "_" || $0 == "-" }).prefix(2)
    let out = words.compactMap { $0.first.map { String($0).uppercased() } }.joined()
    return out.isEmpty ? "?" : out
}

// ---------- type ----------

enum Fonts {
    private static var done = false

    /// Allo and Phosphor come with the app; each process (the app, a widget, an extension) names them once.
    static func register() {
        guard !done else { return }
        done = true
        for name in ["allo", "phosphor", "phosphor_fill"] {
            guard let url = Bundle.main.url(forResource: name, withExtension: "ttf") ?? Bundle.main.url(forResource: name, withExtension: "ttf", subdirectory: "Fonts") else { continue }
            CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
        }
    }

    /// Allo is one variable font ("Allo Variable"): its weight is an axis ('wght'). The named cut
    /// nearest the weight is asked for, then the axis set to the weight itself.
    static func allo(_ size: CGFloat, _ weight: CGFloat = 400) -> UIFont {
        register()
        let cuts: [(CGFloat, String)] = [(100, "Thin"), (200, "ExtraLight"), (300, "Light"), (400, "Regular"), (500, "Medium"),
                                         (600, "SemiBold"), (700, "Bold"), (800, "ExtraBold"), (900, "Black")]
        let cut = cuts.min { abs($0.0 - weight) < abs($1.0 - weight) }!.1
        let d = UIFontDescriptor(fontAttributes: [
            .name: "AlloVariable-\(cut)",
            kCTFontVariationAttribute as UIFontDescriptor.AttributeName: [NSNumber(value: 0x77676874): NSNumber(value: Double(weight))],
        ])
        return UIFont(descriptor: d, size: size)
    }

    /// The font an icon is drawn from. The app carries only a few filled ones: with `icon` named, one
    /// it has no filled drawing of comes from the outlines instead of as a box with a question mark.
    static func phosphor(_ size: CGFloat, fill: Bool = false, for icon: String? = nil) -> UIFont {
        register()
        let filled = fill && (icon.map(hasFill) ?? true)
        return UIFont(name: filled ? "Phosphor-Fill" : "Phosphor", size: size) ?? .systemFont(ofSize: size)
    }

    static func hasFill(_ icon: String) -> Bool { icon.unicodeScalars.allSatisfy(fills.contains) }

    private static let fills: CharacterSet = {
        register()
        guard let f = UIFont(name: "Phosphor-Fill", size: 12) else { return CharacterSet() }
        return CTFontCopyCharacterSet(f as CTFont) as CharacterSet
    }()
}

/// One way words are set: size, weight, line height and colour, growing with the reader's text size.
struct TypeStyle: Sendable {
    var size: CGFloat
    var line: CGFloat
    var weight: CGFloat = 400
    var color: Color = Ui.ink
    var tracking: CGFloat = -0.01
    var relativeTo: Font.TextStyle = .body
    var mono = false

    func weight(_ w: CGFloat) -> TypeStyle { var s = self; s.weight = w; return s }
    func color(_ c: Color) -> TypeStyle { var s = self; s.color = c; return s }
    func size(_ v: CGFloat, line l: CGFloat? = nil) -> TypeStyle { var s = self; s.size = v; s.line = l ?? (v * line / size).rounded(); return s }

    /// At the reader's text size as it is now: asked for in a view's body, that view is drawn again when it changes.
    func uiFont(scaled: Bool = true) -> UIFont { uiFont(at: scaled ? TextSize.shared.now : nil) }

    /// At one text size; nil for the size as written.
    func uiFont(at reader: UIContentSizeCategory?) -> UIFont {
        TypeFonts.shared.font(.init(size: size, weight: weight, mono: mono, style: uiStyle, reader: reader))
    }

    var font: Font { Font(uiFont()) }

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

extension Text {
    init(_ s: String, _ style: TypeStyle) { self = Text(verbatim: s).font(style.font).foregroundColor(style.color).tracking(style.tracking * style.size) }
}

/// A Phosphor icon: a character of the icon font (see `Ph`).
struct PhIcon: View {
    var icon: String
    var size: CGFloat = 20
    var tint: Color = Ui.ink
    var fill = false

    init(_ icon: String, size: CGFloat = 20, tint: Color = Ui.ink, fill: Bool = false) {
        self.icon = icon; self.size = size; self.tint = tint; self.fill = fill
    }

    var body: some View {
        Text(verbatim: icon)
            .font(Font(Fonts.phosphor(size, fill: fill, for: icon)))
            .foregroundStyle(tint)
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}

extension Ph {
    private static let names: [String: String] = {
        guard let url = Bundle.main.url(forResource: "phosphor_names", withExtension: "txt"), let text = try? String(contentsOf: url, encoding: .utf8) else { return [:] }
        var out: [String: String] = [:]
        for line in text.split(separator: "\n") {
            let parts = line.split(separator: " ")
            guard parts.count == 2, let code = UInt32(parts[1], radix: 16), let scalar = Unicode.Scalar(code) else { continue }
            out[String(parts[0])] = String(Character(scalar))
        }
        return out
    }()

    /// An icon by Phosphor's own name ("map-pin"), as a silicon names one for its widget.
    static func named(_ name: String?) -> String? {
        guard let name, !name.isEmpty else { return nil }
        return names[name.lowercased()]
    }
}
