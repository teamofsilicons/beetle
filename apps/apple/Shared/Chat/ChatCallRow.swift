import SwiftUI

/// A call between the messages, where it happened: a small card in the middle, as the time over a stretch of them is.
/// It opens the call. One nobody talked on offers to call, and one that goes on to come onto it.
struct ChatCallRow: View {
    var call: ChatCall
    /// It can be joined from here.
    var joins = false
    var open: () -> Void
    /// Calls the chat, which is also how the one that goes on in it is joined.
    var ring: () -> Void

    private static let card: CGFloat = Fit.pointer ? 46 : 52, above: CGFloat = 4
    /// How tall the row is, whatever it says: the Mac lays its thread out by this before there is a view of it.
    static let height = card + above * 2

    var body: some View {
        HStack(spacing: 0) {
            Button(action: open) {
                HStack(spacing: 10) {
                    PhIcon(icon, size: 16, tint: tone?.ink ?? Ui.textMuted, fill: call.how == "going")
                        .frame(width: 30, height: 30).background(tone?.tint ?? Ui.muted, in: Circle())
                    VStack(alignment: .leading, spacing: 0) {
                        Text(verbatim: call.text).type(Txt.small.weight(500).color(Ui.ink)).lineLimit(1)
                        if !call.note.isBlank { Text(verbatim: call.note).type(Txt.tiny.size(12)).lineLimit(1) }
                    }
                }
                .padding(.leading, 8).padding(.trailing, 14).frame(height: Self.card)
            }
            .buttonStyle(RowPress(radius: Ui.rOverlay))
            .accessibilityElement(children: .ignore).accessibilityLabel(call.words).accessibilityHint("Opens the call").accessibilityAddTraits(.isButton)
            if joins && call.join && call.how == "going" {
                act("Join", Color.white, Ui.green.ink)
            } else if let words = call.offers {
                act(words, Ui.ink, Ui.raised).padding(.leading, -4)
            }
        }
        .background(Ui.raised, in: Shapes.overlay)
        .overlay { Shapes.overlay.strokeBorder(Ui.borderSubtle, lineWidth: 1).allowsHitTesting(false) }
        .frame(maxWidth: 420)
        .frame(maxWidth: .infinity).frame(height: Self.height)
    }

    private var tone: Ui.Tone? { call.how == "missed" ? Ui.coral : call.how == "going" ? Ui.green : nil }

    private var icon: String {
        switch call.how {
        case "missed", "declined": return Ph.phoneX
        default: return call.video ? Ph.videoCamera : call.mine ? Ph.phoneOutgoing : Ph.phoneIncoming
        }
    }

    private func act(_ words: String, _ ink: Color, _ ground: Color) -> some View {
        Button(action: ring) {
            Text(words).type(Txt.small.weight(550).color(ink)).lineLimit(1).fixedSize()
                .padding(.horizontal, 11).frame(height: Fit.pointer ? 28 : 34)
                .background(ground, in: Shapes.control)
                .overlay { if ground == Ui.raised { Shapes.control.strokeBorder(Ui.border, lineWidth: 1) } }
                .contentShape(Shapes.control)
        }
        .buttonStyle(CallPress())
        .pointed(Shapes.control)
        .padding(.trailing, 8)
        .accessibilityLabel(words == "Join" ? "Join the call" : words)
    }
}

/// In the list of chats: its last line is a missed call.
struct ChatMissedMark: View {
    var size: CGFloat
    var body: some View { PhIcon(Ph.phoneX, size: size, tint: Ui.coral.ink).accessibilityHidden(true) }
}
