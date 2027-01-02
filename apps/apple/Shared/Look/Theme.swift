import SwiftUI
import CoreText

/// Silicon UI's tokens (ui.teamofsilicons.com, registry/foundation.css), as Beetle's web pages use
/// them (web/styles.css), in its light look and its dark: a near-white base so what is in it carries the colour, flat colour only
/// (never a gradient), small radii drawn as squircles, Allo as the face and Phosphor for icons.
enum Ui {
    static let background = Color(0xFFFFFF, 0x1C1C1D)
    /// The base: the list, the window around the sheet that is open (`Paper`), and what a page's cards lie on.
    static let canvas = Color(0xF8F8F8, 0x161617)
    /// Pointed at on the base: the ink at 5 % over it.
    static let canvasHover = Color(0xEDEDED, 0x212122)
    static let sheetEdge = Color(0xE5E7EB, 0x343436)
    static let raised = Color(0xFFFFFF, 0x252527)
    static let muted = Color(0xF1F1F1, 0x282829)
    static let hover = Color(0xF1F1F1, 0x272728)
    static let pressed = Color(0xE3E3E3, 0x343436)
    static let ink = Color(0x1B1B1B, 0xF1F1F1)
    static let soft = Color(0x353535, 0xDEDEDE)
    static let secondary = Color(0x505050, 0xB9B9BB)
    static let textMuted = Color(0x6B6B6B, 0x97979B)
    static let faint = Color(0xA4A4A4, 0x6D6D72)
    static let border = Color(0xE9E9E9, 0x343436)
    static let borderSubtle = Color(0xF3F3F3, 0x2A2A2C)
    static let borderStrong = Color(0xCDCDCD, 0x4C4C50)
    static let accent = Color(0x3460F0, 0x6BA3FF)
    static let accentStrong = Color(0x2449C9, 0x4C8BF8)
    static let accentSubtle = Color(0xEEF2FE, 0x1E2A44)
    /// What a control in the accent is filled with: white words read on it in both looks.
    static let accentFill = Color(0x3460F0, 0x3B6FF0)
    static let accentFillStrong = Color(0x2449C9, 0x2F5CD0)
    static let primary = Color(0x181818, 0xF1F1F1)
    static let primaryPressed = Color(0x0D0D0D, 0xD6D6D6)
    static let onPrimary = Color(0xFFFFFF, 0x181818)
    static let success = Color(0x1F8A55, 0x4CC38A)
    static let warning = Color(0x9C6300, 0xE8B04A)
    static let danger = Color(0xC4321F, 0xFF7A6B)
    static let dangerFill = Color(0xC4321F, 0xC23A29)
    static let scrim = Color.black.opacity(0.3)
    static let track = Color(0xDCDCDC, 0x3E3E42)
    static let otherBubble = Color(0xF0F0F2, 0x2A2A2D)
    /// Words that lie on a dark plate in both looks (the toast, a caption over a picture).
    static let plate = Color(0x181818, 0x3A3A3D)

    /// A tone: its fill, the ink for words on its tint, and the tint (web/styles.css --tone-*).
    struct Tone: Hashable, Sendable {
        let fill: Color
        let ink: Color
        let tint: Color
    }

    static let blue = Tone(fill: Color(0x0562EF, 0x2F78F2), ink: Color(0x074DB7, 0x8DBBFF), tint: Color(0xE1ECFD, 0x1B2B45))
    static let violet = Tone(fill: Color(0x7747FF, 0x8660FF), ink: Color(0x5528CE, 0xBFA9FF), tint: Color(0xEDE7FF, 0x2C2347))
    static let green = Tone(fill: Color(0x0DB879, 0x14A871), ink: Color(0x087C54, 0x6FDDB1), tint: Color(0xDEF6EE, 0x17332A))
    static let amber = Tone(fill: Color(0xF3AD20, 0xE0A01F), ink: Color(0x9C6300, 0xF4C768), tint: Color(0xFDF2DB, 0x382B14))
    static let orange = Tone(fill: Color(0xF48120, 0xE47A22), ink: Color(0xAA4700, 0xFFB27A), tint: Color(0xFEEFE2, 0x3A2616))
    static let coral = Tone(fill: Color(0xF15F55, 0xE05A50), ink: Color(0xB92C27, 0xFF9D95), tint: Color(0xFDE9E7, 0x3B211F))
    static let rose = Tone(fill: Color(0xED4E9D, 0xDC4A92), ink: Color(0xAE2570, 0xFF9BCB), tint: Color(0xFDE6F1, 0x3A1F2D))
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
    /// A colour for the light look and one for the dark. The iPhone and iPad have only the light one.
    init(_ light: UInt32, _ dark: UInt32) {
        #if os(macOS)
        self.init(nsColor: .both(light, dark))
        #else
        self.init(hex: light)
        #endif
    }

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
    static func allo(_ size: CGFloat, _ weight: CGFloat = 400) -> NativeFont {
        let cut = Cut(size: size, weight: weight)
        return lock.withLock {
            if let f = made[cut] { return f }
            let f = make(size, weight)
            made[cut] = f
            return f
        }
    }
    /// (To find one costs a good deal, and each line of words asks for its own.)
    private struct Cut: Hashable { var size: CGFloat, weight: CGFloat }
    nonisolated(unsafe) private static var made: [Cut: NativeFont] = [:]
    private static let lock = NSLock()
    private static func make(_ size: CGFloat, _ weight: CGFloat) -> NativeFont {
        register()
        let cuts: [(CGFloat, String)] = [(100, "Thin"), (200, "ExtraLight"), (300, "Light"), (400, "Regular"), (500, "Medium"),
                                         (600, "SemiBold"), (700, "Bold"), (800, "ExtraBold"), (900, "Black")]
        let cut = cuts.min { abs($0.0 - weight) < abs($1.0 - weight) }!.1
        let d = NativeFontDescriptor(fontAttributes: [
            .name: "AlloVariable-\(cut)",
            NativeFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): [NSNumber(value: 0x77676874): NSNumber(value: Double(weight))],
        ])
        #if os(macOS)
        return NSFont(descriptor: d, size: size) ?? .systemFont(ofSize: size)
        #else
        return UIFont(descriptor: d, size: size)
        #endif
    }

    /// The font an icon is drawn from. The app carries only a few filled ones: with `icon` named, one
    /// it has no filled drawing of comes from the outlines instead of as a box with a question mark.
    static func phosphor(_ size: CGFloat, fill: Bool = false, for icon: String? = nil) -> NativeFont {
        register()
        let filled = fill && (icon.map(hasFill) ?? true)
        return NativeFont(name: filled ? "Phosphor-Fill" : "Phosphor", size: size) ?? .systemFont(ofSize: size)
    }

    static func hasFill(_ icon: String) -> Bool { icon.unicodeScalars.allSatisfy(fills.contains) }

    private static let fills: CharacterSet = {
        register()
        guard let f = NativeFont(name: "Phosphor-Fill", size: 12) else { return CharacterSet() }
        return CTFontCopyCharacterSet(f as CTFont) as CharacterSet
    }()
}

/// One way words are set: size, weight, line height and colour. Each app has its own sizes (`Txt`), sets words
/// with them (`type`) and gives the font itself (`native`): the iPhone's grow with the reader's text size.
struct TypeStyle: Sendable {
    var size: CGFloat
    var line: CGFloat
    var weight: CGFloat = 400
    var color: Color = Ui.ink
    var tracking: CGFloat = -0.01
    /// What it grows with, where words grow.
    var relativeTo: Font.TextStyle = .body
    var mono = false

    func weight(_ w: CGFloat) -> TypeStyle { var s = self; s.weight = w; return s }
    func color(_ c: Color) -> TypeStyle { var s = self; s.color = c; return s }
    func size(_ v: CGFloat, line l: CGFloat? = nil) -> TypeStyle { var s = self; s.size = v; s.line = l ?? (v * line / size).rounded(); return s }

    var font: Font { Font(native) }
}

extension Text {
    init(_ s: String, _ style: TypeStyle) { self = Text(verbatim: s).font(style.font).foregroundColor(style.color).tracking(style.tracking * style.size) }
}

/// An icon, by its name in `Ph`: the system's own drawing of it (see `Symbols`).
struct PhIcon: View {
    var icon: String
    var size: CGFloat = 20
    var tint: Color = Ui.ink
    var fill = false

    init(_ icon: String, size: CGFloat = 20, tint: Color = Ui.ink, fill: Bool = false) {
        self.icon = icon; self.size = size; self.tint = tint; self.fill = fill
    }

    var body: some View {
        Glyph(icon, size, fill: fill).foregroundStyle(tint)
    }
}

extension View {
    /// An icon that is a menu's whole label. Icons are hidden from VoiceOver, and a menu with nothing else in
    /// its label would be no button to it at all; the name comes from the menu's own `accessibilityLabel`.
    func aloneInMenu() -> some View { accessibilityHidden(false) }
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
