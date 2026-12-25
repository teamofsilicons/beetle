import SwiftUI
import Observation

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

/// Messages found in every chat (GET /api/search), for the words in the list's search field.
@MainActor
@Observable
final class ChatsFind {
    private(set) var q = ""
    private(set) var page: FoundPage?
    private(set) var busy = false
    private(set) var problem: String?

    func look(_ words: String) async {
        let words = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard Beetle.repo.features.search, words.count > 1 else { q = ""; page = nil; problem = nil; return }
        do { try await Task.sleep(nanoseconds: 280_000_000) } catch { return }
        busy = true
        defer { busy = false }
        do {
            let got = FoundPage(try await Beetle.api.get(FindPaths.everywhere(words)))
            guard !Task.isCancelled else { return }
            q = words; page = got; problem = nil
        } catch {
            guard !Task.isCancelled, !(error is CancellationError) else { return }
            page = nil
            problem = (error as? ApiError)?.absent == true ? nil : error.saying
        }
    }

    func more() async {
        guard !busy, let before = page?.older else { return }
        busy = true
        defer { busy = false }
        let words = q
        guard let got = try? await Beetle.api.get(FindPaths.everywhere(words, before: before)), words == q else { return }
        page = page?.adding(FoundPage(got))
    }
}

/// Under the chats that match by name: the messages that match by their words.
struct ChatsFoundRows: View {
    var find: ChatsFind
    private var repo: Repo { Beetle.repo }

    var body: some View {
        if let page = find.page, !page.items.isEmpty {
            SectionLabel("Messages").plain(insets: EdgeInsets(top: 0, leading: 14, bottom: 0, trailing: 14))
            ForEach(page.items) { f in
                let it = repo.item(f.key)
                Button { Beetle.nav.openChat(f.key, at: f.entry) } label: {
                    FoundRow(who: it?.who ?? f.who, group: it?.isGroup ?? (f.kind == "group"),
                             title: it?.title ?? f.title, sub: f.entry.mine ? "You" : (it?.isGroup ?? (f.kind == "group")) ? f.entry.from?.label : nil, e: f.entry, q: find.q)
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
