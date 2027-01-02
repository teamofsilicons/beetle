import SwiftUI

/// How the column a silicon keeps beside a chat's messages was left on this device: there or put away, and how wide.
@MainActor
@Observable
final class ChatSide {
    private(set) var open: Bool
    /// As wide as it was made by hand; nil is as wide as it comes.
    private(set) var width: CGFloat?
    private let name: String
    private static let key = "chat_sides"
    private static var all: JSON { Prefs.shared.string(key).flatMap(JSON.parse) ?? .null }

    /// `name`: the chat it is beside.
    init(_ name: String) {
        self.name = name
        let was = Self.all[name]
        open = was["open"].boolOrNil ?? true
        width = was.d("width").map { CGFloat($0) }
    }

    func toggle() { open.toggle(); keep() }

    /// Its edge is being dragged: this wide, or, `asked` right at the edge, put away. `was`: the width it had before.
    func drag(_ asked: CGFloat, most: CGFloat, closes: Bool, was: CGFloat?) {
        if closes, StandardSide.shuts(asked) {
            width = was
            open = false
            keep()
        } else { width = StandardSide.width(asked, most: most) }
    }
    func wide(_ w: CGFloat?) { width = w }

    func keep() {
        var all = Self.all.object ?? [:]
        all[name] = open && width == nil ? nil : .of(["open": open, "width": width.map(Double.init)])
        Prefs.shared.set(all.isEmpty ? nil : JSON.object(all).text, Self.key)
    }
}

/// Where the column begins. Dragged, it makes it wider or narrower, and at the edge of the chat puts it away; pressed
/// twice, it is as wide as it came.
struct ChatSideEdge: View {
    var side: ChatSide
    /// How wide the column is, and may be.
    var width: CGFloat
    var most: CGFloat
    var closes: Bool
    @State private var from: CGFloat?
    @State private var was: CGFloat?
    #if os(macOS)
    @State private var over = false
    private static let grab: CGFloat = 9
    #else
    private static let grab: CGFloat = 24
    #endif

    var body: some View {
        Color.clear.frame(width: 1)
            .overlay {
                Color.clear.frame(width: Self.grab).contentShape(Rectangle())
                    #if os(macOS)
                    .onHover { on in
                        guard on != over else { return }
                        over = on
                        if on { NSCursor.resizeLeftRight.push() } else { NSCursor.pop() }
                    }
                    .onDisappear { if over { over = false; NSCursor.pop() } }
                    #else
                    .overlay { Capsule().fill(Ui.faint).frame(width: 4, height: 36).allowsHitTesting(false) }
                    .hoverEffect(.highlight)
                    #endif
                    .gesture(DragGesture(minimumDistance: 1, coordinateSpace: .global)
                        .onChanged { v in
                            guard side.open else { return }
                            if from == nil { from = width; was = side.width }
                            let asked = (from ?? width) - v.translation.width
                            if closes, StandardSide.shuts(asked) { withAnimation(.snappy(duration: 0.25)) { side.drag(asked, most: most, closes: closes, was: was) } } else { side.drag(asked, most: most, closes: closes, was: was) }
                        }
                        .onEnded { _ in from = nil; side.keep() })
                    .onTapGesture(count: 2) { withAnimation(.snappy(duration: 0.25)) { side.wide(nil) }; side.keep() }
            }
            .accessibilityElement()
            .accessibilityLabel("Resize side panel")
            .accessibilityValue("\(Int(width))")
            .accessibilityAdjustableAction { way in
                side.wide(StandardSide.width(width + (way == .increment ? 32 : -32), most: most))
                side.keep()
            }
    }
}
