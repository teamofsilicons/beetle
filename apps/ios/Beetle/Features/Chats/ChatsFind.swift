import SwiftUI

/// What of the list of chats to show: the same choices, in the same order, as on the web.
enum ChatsKind: String, CaseIterable {
    case all, requests, unread, groups, silicons, carbons

    var label: String {
        switch self {
        case .all: return "All chats"
        case .requests: return "Requests"
        case .unread: return "Unread"
        case .groups: return "Groups"
        case .silicons: return "Silicons"
        case .carbons: return "Carbons"
        }
    }

    func has(_ it: RailItem) -> Bool {
        switch self {
        case .all: return true
        case .requests: return it.request
        case .unread: return it.unread > 0
        case .groups: return it.isGroup
        case .silicons: return it.isSilicon
        case .carbons: return !it.isGroup && !it.isSilicon
        }
    }

    var none: String {
        switch self {
        case .all: return "No chats yet"
        case .requests: return "No requests"
        case .unread: return "Nothing unread"
        default: return "No \(label.lowercased()) here yet"
        }
    }
}

/// Messages found in every chat, for the words in the list's search field.
typealias ChatsFind = SearchFind

extension SearchFind {
    /// The field's words going is all that tells the list that the search was closed.
    convenience init() { self.init(path: Self.everywhere, forgets: true) }
}

/// Under the chats that match by name: the messages that match by their words.
struct ChatsFoundRows: View {
    var find: ChatsFind
    private var repo: Repo { Beetle.repo }

    var body: some View {
        if find.page != nil || find.busy {
            HStack(alignment: .center) {
                SectionLabel("Messages")
                Spacer(minLength: 8)
                SpanMenu(find: find)
            }
            .plain(insets: EdgeInsets(top: 0, leading: 14, bottom: 0, trailing: 14))
        }
        if let page = find.page, !page.items.isEmpty {
            ForEach(page.items) { f in
                let it = repo.item(f.key)
                let group = it?.isGroup ?? (f.kind == "group")
                Button { Beetle.nav.openChat(f.key, at: f.entry) } label: {
                    FoundRow(who: it?.who ?? f.who, group: group, title: it?.title ?? f.title, sub: f.entry.mine ? "You" : group ? f.entry.from?.label : nil, e: f.entry, line: f.line)
                }
                .buttonStyle(RowPress())
                .plain()
            }
            if page.older != nil { MoreMark(busy: find.busy) { Task { await find.more() } }.id(page.older).plain() }
        } else if let problem = find.problem {
            Text(verbatim: problem).type(Txt.small).padding(14).plain()
        } else if find.busy {
            Dots(color: Ui.faint, dot: 4).frame(maxWidth: .infinity).padding(.vertical, 18).plain()
        }
    }
}
