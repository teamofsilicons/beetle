import SwiftUI

// What a thread is made of, in the order it is drawn.

/// What the thread draws, oldest first: days, messages, sends on their way, work, and who is busy.
enum ChatItem: Identifiable {
    case day(String, String)
    case divider(String, String)
    case msg(String, Entry, first: Bool, last: Bool, receipt: String?)
    /// The turns on one line of work: one, or several with nothing said between them.
    case work([Entry])
    case call(ChatCall)
    case pending(Outgoing)
    case busy
    /// The silicon can't think: said where "Thinking…" would be.
    case stuck(Blocked)
    case typing([String])

    var id: String {
        switch self {
        case .day(let id, _), .divider(let id, _): return id
        case .msg(let id, _, _, _, _): return id
        case .work(let turns): return "w-\(turns.first?.id ?? "")"
        case .call(let c): return "call-\(c.ringid)"
        case .pending(let o): return "o-\(o.nonce)"
        case .busy: return "live"
        case .stuck: return "stuck"
        case .typing: return "typing"
        }
    }

    private static func sameRun(_ a: Entry, _ b: Entry) -> Bool {
        a.role == b.role && (a.from?.id ?? "") == (b.from?.id ?? "") && When.sameDay(a.at, b.at) && When.minutesApart(a.at, b.at) < 5
    }

    /// A message's row. A send keeps its place in the list when Beetle has it: the same row, no longer on its way.
    static func rowId(_ e: Entry) -> String { e.mine ? e.nonce.map { "o-\($0)" } ?? e.id : e.id }

    @MainActor
    static func build(_ m: ChatModel) -> [ChatItem] {
        var out: [ChatItem] = []
        let quiet = m.standard.hides("activity")
        // A silicon that can't think says so in one line: the turns that failed for it are not each drawn too.
        let over = m.silicon ? ChatStuck.over(m.entries, sending: m.outbox.contains { !$0.failed }, blocked: m.blocked, live: m.answers) : nil
        let list = m.entries.filter { e in
            if let over, over.contains(e.id) { return false }
            return e.bubbly || e.role == "divider" || (e.role == "silicon" && (!e.steps.isEmpty && !quiet || e.errorText != nil))
        }
        let lastMine = list.last { $0.mine && $0.bubbly }?.id
        var prevAt: String?
        var used = Set<String>()
        out.reserveCapacity(list.count + 8)
        // The calls right before each of them, and after the last. One between two messages keeps them apart.
        let calls = CallLog.among(m.callsShown, list.map(\.at))
        func rang(_ i: Int) {
            for c in calls[i] ?? [] {
                if prevAt == nil || !When.sameDay(prevAt, c.at) { out.append(.day("day-\(c.ringid)", When.dayLine(c.at))) }
                prevAt = c.at
                out.append(.call(c))
            }
        }
        for (i, e) in list.enumerated() {
            rang(i)
            // Said where its run began: what comes after has a day of its own when one went by meanwhile.
            if case .work(let turns)? = out.last, let last = turns.last, WorkRuns.together(last, e) { out[out.count - 1] = .work(turns + [e]); continue }
            if prevAt == nil || !When.sameDay(prevAt, e.at) { out.append(.day("day-\(e.id)", When.dayLine(e.at))) }
            prevAt = e.at ?? prevAt
            if e.role == "divider" { out.append(.divider("dv-\(e.id)", e.text.isBlank ? "New session" : e.text)); continue }      // /new-session, say
            if !e.bubbly { out.append(.work([e])); continue }
            let before = i > 0 && calls[i] == nil && list[i - 1].bubbly ? list[i - 1] : nil
            let after = i + 1 < list.count && calls[i + 1] == nil && list[i + 1].bubbly ? list[i + 1] : nil
            var receipt: String?
            if e.id == lastMine {
                switch e.status { case "read": receipt = "Read"; case "delivered": receipt = "Delivered"; case "sent": receipt = "Sent"; default: break }
            }
            var id = rowId(e)
            if !used.insert(id).inserted { id = e.id; used.insert(id) }
            out.append(.msg(id, e, first: before.map { !sameRun($0, e) } ?? true, last: after.map { !sameRun(e, $0) } ?? true, receipt: receipt))
        }
        rang(list.count)
        for o in m.outbox where !used.contains("o-\(o.nonce)") { out.append(.pending(o)) }
        if m.answers { out.append(.busy) } else if over != nil, let b = m.blocked { out.append(.stuck(b)) }
        let typers = m.typing.shown(silicon: m.silicon, working: m.answers)
        if !typers.isEmpty { out.append(.typing(typers)) }
        return out
    }
}

/// A message that came this very moment rises into place; everything else is simply there.
struct ChatArrive: ViewModifier {
    var at: String?
    var on: Bool
    @State private var shown = false
    @State private var fresh = false

    func body(content: Content) -> some View {
        content
            .opacity(shown || !fresh ? 1 : 0)
            .offset(y: shown || !fresh ? 0 : 14)
            .scaleEffect(shown || !fresh ? 1 : 0.94, anchor: .bottomLeading)
            .onAppear {
                guard on, !fresh, let date = When.parse(at), abs(Date().timeIntervalSince(date)) < 2.5 else { return }
                fresh = true
                withAnimation(.spring(response: 0.36, dampingFraction: 0.76)) { shown = true }
            }
    }
}

/// What asking for the page before depends on: asked again when any of it changes.
struct ChatOlderAsk: Hashable {
    var near: Bool
    var from: String?
    var again: Int
}
