import AppKit
import SwiftUI

/// A message's own menu (Sources/Menu), made when it is asked for: by a right click on it, and by the button beside it.
@MainActor
enum ChatMenus {
    /// `words`: what can be done with the words selected in it, when it was those that were clicked.
    static func of(_ e: Entry, _ acts: [ChatAct], _ on: ChatHandlers, words: [BeetleMenu.Line] = []) -> BeetleMenu? {
        var menu = BeetleMenu()
        if ChatActs.reactable(e) {
            let given = ChatActs.given(e)
            menu.faces = ChatActs.quick.map { emoji in
                let mine = given.contains(emoji)
                return .init(emoji: emoji, says: mine ? "Take back \(emoji)" : "React with \(emoji)", on: mine) { on.react(e, ChatActs.tapped(emoji, on: e)) }
            }
            menu.faces.append(.init(icon: Ph.plus, says: "More reactions") { on.act(.react, e) })
        }
        var items = ChatActs.items(for: e, acts: acts, extra: on.extra)
        if !acts.isEmpty, e.edited, e.code != nil { items.append(ChatActItem(id: "Edits", title: "Earlier versions", icon: Ph.clockCounterClockwise, act: .edits)) }
        menu.groups = [words] + ChatActs.groups(items).map { $0.map { i in .init(i.title, i.icon, danger: i.danger) { on.run(i, e) } } }
        return menu.isEmpty ? nil : menu
    }
}

extension BubbleText {
    /// What can be done with the words selected here, when a click is on them.
    func pickedLines(_ e: NSEvent) -> [BeetleMenu.Line] {
        guard onPicked(e) else { return [] }
        let said = pickedWords.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        return [
            .init("Copy selection", Ph.copy) { [weak self] in if let self { Board.copy(self.pickedWords) } },
            .init("Look up “\(said.count > 60 ? String(said.prefix(60)) : said)”", Ph.bookOpen) { [weak self] in
                if let self { self.showDefinition(for: nil, range: self.selectedRange(), options: nil, baselineOriginProvider: nil) }
            },
            // The system's own menu for text.
            .init("Search, translate, share…", Ph.dotsThreeCircle) { [weak self] in
                DispatchQueue.main.async { if let self, let m = self.menu(for: e) { NSMenu.popUpContextMenu(m, with: e, for: self) } }
            },
        ]
    }
}
