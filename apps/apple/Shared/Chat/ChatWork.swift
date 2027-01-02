import SwiftUI

/// The lines of work that are open, by turn: a line that gets another turn, or is drawn again after it was out of
/// sight, is as it was left. Kept while the app runs.
@MainActor
@Observable
final class ChatWorkOpen {
    static let shared = ChatWorkOpen()
    private var ids: Set<String> = []

    /// `inside`: the line of one turn among those of several.
    func has(_ turns: [Entry], inside: Bool = false) -> Bool { turns.contains { ids.contains(Self.name($0, inside)) } }
    func toggle(_ turns: [Entry], inside: Bool = false) {
        // One turn that is open to its steps is open to them too once it is among several.
        let both = turns.count == 1 && !inside
        if has(turns, inside: inside) {
            for e in turns { ids.remove(Self.name(e, inside)); if both { ids.remove(Self.name(e, true)) } }
        } else if let first = turns.first {
            ids.insert(Self.name(first, inside))
            if both { ids.insert(Self.name(first, true)) }
        }
    }
    private static func name(_ e: Entry, _ inside: Bool) -> String { inside ? "in:\(e.id)" : e.id }
}

/// What a silicon's turns did when their words went over DM, or when they said nothing: a quiet line. Opened, one turn
/// shows its steps, several show a line each.
struct ChatWorkLine: View {
    var turns: [Entry]
    var inside = false
    /// It was opened to more than a page shows at once: the line with this id goes to the top, to be read on from there.
    /// (The Mac's thread sees to that by itself.)
    var toTop: ((String) -> Void)?
    private static let many = 12

    /// What the line itself is called in the thread.
    private var line: String { "\(Self.mark)\(inside ? "in-" : "")\(turns.first?.id ?? "")" }
    static let mark = "work-"

    var body: some View {
        let open = ChatWorkOpen.shared.has(turns, inside: inside)
        let e = turns.count == 1 ? turns[0] : nil, err = e?.errorText
        let opens = turns.contains { !$0.steps.isEmpty }
        VStack(alignment: .leading, spacing: 0) {
            Button {
                guard opens else { return }
                Feel.tick()
                withAnimation(.snappy(duration: 0.25)) { ChatWorkOpen.shared.toggle(turns, inside: inside) }
                if !open, (e?.steps.count ?? turns.count) > Self.many { toTop?(line) }
            } label: {
                // A turn that failed says why in the same quiet look as the rest: a warning mark, grey words.
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    if !inside || err != nil { PhIcon(err != nil ? Ph.warning : Ph.sparkle, size: 14, tint: Ui.textMuted) }
                    Text(verbatim: err ?? WorkRuns.words(turns))
                        .type(Txt.tiny.size(12).color(Ui.textMuted)).lineLimit(err != nil ? 4 : 2).multilineTextAlignment(.leading)
                    if opens { PhIcon(Ph.caretDown, size: 12, tint: Ui.faint).rotationEffect(.degrees(open ? 180 : 0)) }
                }
                .padding(.horizontal, 6).padding(.vertical, 4)
                .contentShape(Shapes.control)
            }
            .buttonStyle(PlainPress())
            .id(line)
            .accessibilityHint(!opens ? "" : open ? (e == nil ? "Hides the turns" : "Hides the steps") : (e == nil ? "Shows the turns" : "Shows the steps"))
            if open, opens {
                Group { if let e { steps(e) } else { each } }
                    .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, inside ? 0 : 4)
    }

    private func steps(_ e: Entry) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(e.steps) { s in
                Text(verbatim: s.label.isBlank ? s.kind : s.label).type(Txt.small.color(Ui.secondary)).lineLimit(1)
                if !s.detail.isBlank && s.kind != "think" { Text(verbatim: s.detail).type(Txt.tiny).lineLimit(3) }
            }
        }
        .padding(.leading, inside ? 6 : 26).padding(.top, 2).padding(.bottom, inside ? 4 : 0)
    }

    private var each: some View {
        VStack(alignment: .leading, spacing: 0) { ForEach(turns) { ChatWorkLine(turns: [$0], inside: true, toTop: toTop) } }
            .padding(.leading, 14)
            .overlay(alignment: .leading) { Ui.border.frame(width: 1).padding(.leading, 12) }
            .padding(.top, 2)
    }
}
