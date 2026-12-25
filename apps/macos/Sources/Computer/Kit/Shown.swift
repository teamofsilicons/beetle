import Foundation

/// What a yes is asked for, as it is shown: all of it, with nothing in it that hides or turns round the rest.
enum Shown {
    /// Characters that can't be seen, or that change the order the others are read in, stand there as marks.
    static func plain(_ text: String) -> String {
        guard text.unicodeScalars.contains(where: hides) else { return text }
        var out = String.UnicodeScalarView()
        let all = Array(text.unicodeScalars)
        for (n, c) in all.enumerated() {
            // The end of a line as Windows writes it.
            if c == "\r", n + 1 < all.count, all[n + 1] == "\n" { continue }
            if !hides(c) { out.append(c) } else if c.value < 0x20 { out.append(Unicode.Scalar(0x2400 + c.value)!) } else if c.value == 0x7F { out.append("\u{2421}") } else {
                out.append(contentsOf: "⟨U+\(String(c.value, radix: 16, uppercase: true))⟩".unicodeScalars)
            }
        }
        return String(out)
    }

    private static func hides(_ c: Unicode.Scalar) -> Bool {
        switch c.value {
        case 0x09, 0x0A: return false
        case 0x00...0x1F, 0x7F...0x9F, 0xAD, 0x61C, 0x115F, 0x1160, 0x180E, 0x200B, 0x200E, 0x200F, 0x2028...0x202E, 0x2060...0x206F, 0x3164, 0xFEFF, 0xFFA0, 0xE0000...0xE007F: return true
        default: return false
        }
    }

    /// At most `most` characters, and how many more there are.
    static func cut(_ text: String, _ most: Int) -> String {
        let n = text.count
        return n > most ? "\(text.prefix(most))\n… and \((n - most).formatted()) more characters" : text
    }

    /// Whether a notification has room for all of it. Only then is there a yes on it.
    static func fits(_ text: String) -> Bool { text.count <= 160 && text.filter(\.isNewline).count <= 2 }

    /// How much there is, once that is more than can be seen at a glance.
    static func size(_ text: String) -> String? {
        let lines = text.reduce(1) { $0 + ($1.isNewline ? 1 : 0) }
        guard text.count > 600 || lines > 10 else { return nil }
        return "\(lines.formatted()) \(lines == 1 ? "line" : "lines"), \(text.count.formatted()) characters"
    }
}
