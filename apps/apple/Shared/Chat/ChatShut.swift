import SwiftUI

// A file that can't be opened says why where it would be, instead of a picture that never comes (FileShut.swift).

/// In the place of a picture or a video: a lock and why, as much of it as there is room for. What holds it asks again
/// when it is pressed.
struct ShutPicture: View {
    var why: FileRefusal
    var name = ""

    private var sign: some View {
        PhIcon(why.over ? Ph.fileX : Ph.lockSimple, size: Fit.glyph + 2, tint: Ui.secondary).frame(width: Fit.press, height: Fit.press).background(Ui.background, in: Circle())
    }

    var body: some View {
        ZStack {
            Ui.muted
            ViewThatFits {
                VStack(spacing: 8) {
                    sign
                    if !name.isBlank { Text(verbatim: name).type(Txt.label).lineLimit(1).truncationMode(.middle) }
                    Text(verbatim: why.words).type(Txt.small.color(Ui.secondary)).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                }
                .frame(minWidth: 130)
                .padding(12)
                sign
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(why.words)
    }
}

/// Under a voice note, a sound or a file: why it did not open, once it was tried. Playing or opening it tries again.
struct ShutLine: View {
    var address: String
    var ink: Color

    var body: some View {
        if let why = FileShut.shared.why(address) {
            Text(verbatim: why.words).type(Txt.tiny.color(ink)).fixedSize(horizontal: false, vertical: true).frame(maxWidth: 250, alignment: .leading)
        }
    }
}
