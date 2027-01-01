import SwiftUI
import UIKit

// The message box's row: the field, and every button beside it, are equally tall and have the same
// corner. And one line of the field, which is as tall whatever is written on it.

enum ChatBox {
    static var shape: Squircle { Shapes.container }
    static let icon: CGFloat = 22
    /// How tall the row is: the field with one line in it, and what is beside it.
    static var side: CGFloat { side(ChatLine()) }
    static func side(_ line: ChatLine) -> CGFloat { max(40, (line.height + 18).rounded(.up)) }
    /// A button is as wide as it is tall; at the largest text sizes it leaves the words their room.
    static func wide(_ side: CGFloat) -> CGFloat { min(side, 52) }
}

/// One line of the box. An emoji, Hindi and Chinese are drawn from other fonts than Beetle's, which are
/// taller: here every line is as tall as one of plain letters, with the letters in its middle.
struct ChatLine: Equatable {
    var font: UIFont
    var height: CGFloat
    var ink: UIColor

    /// At the reader's text size as it is now.
    init(_ style: TypeStyle = Txt.bubble) {
        font = style.uiFont()
        height = max(font.lineHeight, font.pointSize * style.line / style.size).rounded(.up)
        ink = UIColor(style.color)
    }

    /// The letters stand at the bottom of a line made taller: this much of it, half of what was added, is
    /// moved from over the words to under them. (Raising the letters themselves makes the line shorter.)
    var lift: CGFloat { (height - font.lineHeight) / 2 }

    var attributes: [NSAttributedString.Key: Any] { [.font: font, .foregroundColor: ink, .paragraphStyle: paragraph] }

    private var paragraph: NSParagraphStyle {
        let p = NSMutableParagraphStyle()
        p.minimumLineHeight = height
        p.maximumLineHeight = height
        return p
    }

    /// The box's words, set by the app.
    @MainActor
    func put(_ text: String, in v: UITextView) {
        // (As `text`, not with its looks: letters still on their way from the keyboard land in the box then.)
        v.text = text
        dress(v)
    }

    /// The text size changed: what is written follows, and so does what is typed next.
    @MainActor
    func dress(_ v: UITextView) {
        v.textStorage.setAttributes(attributes, range: NSRange(location: 0, length: v.textStorage.length))
        v.typingAttributes = attributes
    }

    /// After typing: what came another way (a paste, dictation), and what is written into a box that was
    /// just emptied, keep the line's height too. Not while a word is being composed.
    @MainActor
    func keep(_ v: UITextView) {
        guard v.markedTextRange == nil else { return }
        let want = paragraph, all = NSRange(location: 0, length: v.textStorage.length)
        var off = false
        v.textStorage.enumerateAttribute(.paragraphStyle, in: all) { p, _, stop in
            if (p as? NSParagraphStyle) != want { off = true; stop.pointee = true }
        }
        if off { v.textStorage.addAttribute(.paragraphStyle, value: want, range: all) }
        if (v.typingAttributes[.paragraphStyle] as? NSParagraphStyle) != want { v.typingAttributes = attributes }
    }
}

/// A button on the row: its fill, what lights up under the finger or the pointer, and what can be
/// touched are the row's one shape.
struct ChatBoxPress: ButtonStyle {
    var fill: Color = .clear
    /// Of words, not an icon: as wide as they are.
    var words = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        let side = ChatBox.side
        configuration.label
            .frame(width: words ? nil : ChatBox.wide(side), height: side)
            .background(fill == .clear ? (configuration.isPressed ? Ui.pressed : .clear) : fill.opacity(configuration.isPressed ? 0.8 : 1), in: ChatBox.shape)
            .contentShape(ChatBox.shape)
            .contentShape(.hoverEffect, ChatBox.shape)
            .hoverEffect(.highlight)
            .opacity(enabled ? 1 : 0.4)
    }
}

/// An icon on the row.
struct ChatBoxButton: View {
    var icon: String
    var label: String
    var tint: Color = Ui.secondary
    var fill: Color = .clear
    var action: () -> Void

    init(_ icon: String, _ label: String, tint: Color = Ui.secondary, fill: Color = .clear, action: @escaping () -> Void) {
        self.icon = icon; self.label = label; self.tint = tint; self.fill = fill; self.action = action
    }

    var body: some View {
        Button(action: action) { PhIcon(icon, size: ChatBox.icon, tint: tint) }
            .buttonStyle(ChatBoxPress(fill: fill))
            .accessibilityLabel(label)
    }
}

/// A smaller button at the box (in the field, over it), with the corner of a control.
struct ChatSmallPress: ButtonStyle {
    var side: CGFloat = 28

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .frame(width: side, height: side)
            .background(configuration.isPressed ? Ui.pressed : .clear, in: Shapes.control)
            .contentShape(Shapes.control)
            .contentShape(.hoverEffect, Shapes.control)
            .hoverEffect(.highlight)
    }
}
