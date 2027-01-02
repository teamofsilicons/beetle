import SwiftUI

/// How loud each account is: muted for a while, and quiet hours. It belongs to the account and holds on every device of it; what
/// this device is set to stays on top of it, and the quieter one wins.
@MainActor
@Observable
final class Loudness {
    static let shared = Loudness()
    private(set) var rules: [Owner: NotifyRules] = [:]

    func of(_ who: Owner) -> NotifyRules { rules[who] ?? NotifyRules() }

    /// Only with several accounts here, or in an organization: nobody else sees any of it.
    static var has: Bool { Accounts.shared.several || Beetle.repo.me?.org != nil }
    static var others: [AccountHere] { Accounts.shared.rows.filter { $0.owner != Accounts.shared.now && $0.state == .ok } }

    func read(_ all: [Owner]) async {
        await withTaskGroup(of: Void.self) { g in
            for who in all { g.addTask { @MainActor in if let j = try? await Api.of(who).get("/api/notify") { self.heard(who, j) } } }
        }
    }

    /// As Beetle says it: read, or changed on another device.
    func heard(_ who: Owner, _ j: JSON) {
        let r = NotifyRules(j)
        if rules[who] != r { rules[who] = r }
        Accounts.shared.told(who, r)
    }

    /// Shown at once, and put back where it couldn't be kept.
    @discardableResult
    func set(_ who: Owner, _ how: (inout NotifyRules) -> Void) async -> Bool {
        let was = rules[who]
        var next = was ?? NotifyRules()
        how(&next)
        var say: [String: JSON] = [:]
        if was == nil || next.mute != was?.mute { say["mute"] = NotifyRules.json(next.mute) }
        if next.quiet != was?.quiet { say["quiet"] = NotifyRules.json(next.quiet) }
        // (What isn't known of an account isn't said: it would be taken away.)
        guard !say.isEmpty else { return true }
        rules[who] = next
        Accounts.shared.told(who, next)
        do { heard(who, try await Api.of(who).put("/api/notify", .object(say))); return true } catch {
            rules[who] = was
            Accounts.shared.told(who, was ?? NotifyRules())
            Toast.show(error.saying)
            return false
        }
    }

    // ---------- in words ----------

    nonisolated static let days = [(1, "Mon", "Monday"), (2, "Tue", "Tuesday"), (3, "Wed", "Wednesday"), (4, "Thu", "Thursday"), (5, "Fri", "Friday"), (6, "Sat", "Saturday"), (7, "Sun", "Sunday")]
    nonisolated static func minutes(_ hhmm: String) -> Int { let p = hhmm.split(separator: ":").compactMap { Int($0) }; return p.count == 2 ? p[0] * 60 + p[1] : 0 }
    nonisolated static func hhmm(_ minutes: Int) -> String { String(format: "%02d:%02d", minutes / 60 % 24, minutes % 60) }
    nonisolated static func date(_ hhmm: String) -> Date { let m = minutes(hhmm); return Calendar.current.date(bySettingHour: m / 60, minute: m % 60, second: 0, of: Date()) ?? Date() }
    nonisolated static func on(_ d: [Int]) -> String {
        switch d {
        case Array(1...7): return "every day"
        case Array(1...5): return "on weekdays"
        case [6, 7]: return "on weekends"
        default: return "on \(days.filter { d.contains($0.0) }.map(\.1).joined(separator: ", "))"
        }
    }
    /// "Muted until tomorrow, 8:00", "Quiet from 22:00 to 7:00, every day".
    static func says(_ r: NotifyRules) -> String {
        if let m = r.mute, m.holds() { return ["Muted", AccountWords.until(m.until)].compactMap { $0 }.joined(separator: " ") }
        guard let q = r.quiet else { return "Tells you everything" }
        return "Quiet from \(AccountWords.clock(date(q.from))) to \(AccountWords.clock(date(q.to))), \(on(q.days))"
    }
}

/// What Settings → Notifications has of it: the account in use, and the others under it.
struct LoudnessPart: View {
    @State private var open: AccountHere?

    var body: some View {
        if Loudness.has, let now = Accounts.shared.now {
            let org = Beetle.repo.me?.org
            SectionLabel("\(org?.name ?? "This account"), on all your devices")
            LoudnessCard(who: now, name: org?.name ?? "your individual account")
            let others = Loudness.others
            if !others.isEmpty {
                SectionLabel("Your other accounts")
                Card {
                    ForEach(others) { a in
                        ListRow(a.space.name, detail: Loudness.says(Loudness.shared.of(a.owner)), chevron: true, divider: a.id != others.last?.id, action: { open = a }, leading: { AccountFace(a.who, a.space, size: Fit.face, ground: Ui.raised) })
                    }
                }
            }
            Color.clear.frame(height: 0)
                .task(id: [now] + others.map(\.owner)) { await Loudness.shared.read([now] + others.map(\.owner)) }
                .sheet(item: $open) { a in
                    PageSheet(a.space.name) {
                        VStack(alignment: .leading, spacing: 0) {
                            Text(verbatim: "\(AccountWords.bare(a.owner.accountId)), on every device you use it on.").type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true).padding(.bottom, 14)
                            LoudnessCard(who: a.owner, name: a.space.organization ? a.space.name : "your individual account")
                        }
                    }
                }
        }
    }
}

struct LoudnessCard: View {
    var who: Owner
    var name: String
    private var loud: Loudness { .shared }

    private enum For: Hashable { case off, as_, hour, morning, on }

    var body: some View {
        let r = loud.of(who)
        let mute = r.mute.flatMap { $0.holds() ? $0 : nil }
        Card {
            ListRow("Mute \(name)", detail: "Nothing shows and nothing sounds. Messages are only counted.", trailing: { Pick("Mute \(name)", choices(mute), chosen(mute)) })
            if let mute {
                row("Calls still ring", "While it’s muted.", label: "Calls still ring while it’s muted", on: mute.calls) { $0.mute = .init(until: mute.until, calls: $1) }
            }
            row("Quiet hours", "Messages show without a sound.", label: "Quiet hours", on: r.quiet != nil, divider: r.quiet != nil) { $0.quiet = $1 ? .init(tz: TimeZone.current.identifier) : nil }
            if let q = r.quiet { times(q) }
        }
    }

    @ViewBuilder private func times(_ q: NotifyRules.Quiet) -> some View {
        ListRow("From and to", trailing: { HStack(spacing: 8) { time(q.from, not: q.to, "From") { $0.from = $1 }; Text("to").type(Txt.small); time(q.to, not: q.from, "To") { $0.to = $1 } } })
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Days").type(Txt.body)
                if q.from > q.to { Text("A night belongs to the day it begins on.").type(Txt.small) }
            }
            HStack(spacing: 6) { ForEach(Loudness.days, id: \.0) { d in day(d, q) } }.accessibilityElement(children: .contain).accessibilityLabel("Days of the quiet hours")
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 14).padding(.vertical, 12)
        Ui.borderSubtle.frame(height: 1).padding(.leading, 14)
        row("Calls still ring", "In quiet hours.", label: "Calls still ring in quiet hours", on: q.calls, divider: false) { $0.quiet?.calls = $1 }
    }

    private func row(_ title: String, _ detail: String, label: String, on: Bool, divider: Bool = true, _ how: @escaping (inout NotifyRules, Bool) -> Void) -> some View {
        ListRow(title, detail: detail, divider: divider, trailing: { Toggler(label, on: Binding { on } set: { v in set { how(&$0, v) } }) })
    }
    private func set(_ how: @escaping (inout NotifyRules) -> Void) { Task { await loud.set(who, how) } }
    /// Kept in the clock they see while they choose.
    private func keep(_ how: @escaping (inout NotifyRules.Quiet) -> Void) { set { guard var q = $0.quiet else { return }; how(&q); q.tz = TimeZone.current.identifier; $0.quiet = q } }

    private func choices(_ m: NotifyRules.Mute?) -> [(For, String)] {
        var all: [(For, String)] = [(.off, "Off")]
        if let text = m.flatMap({ AccountWords.until($0.until) }) { all.append((.as_, text.prefix(1).uppercased() + text.dropFirst())) }
        return all + [(.hour, "For 1 hour"), (.morning, "Until tomorrow, \(AccountWords.clock(AccountWords.tomorrow()))"), (.on, "Until I turn it off")]
    }
    private func chosen(_ m: NotifyRules.Mute?) -> Binding<For> {
        Binding { m == nil ? .off : m?.until == nil ? .on : .as_ } set: { v in
            guard v != .as_ else { return }
            let until = v == .hour ? Date().addingTimeInterval(3600) : v == .morning ? AccountWords.tomorrow() : nil
            set { $0.mute = v == .off ? nil : .init(until: until.map { When.iso($0) }, calls: m?.calls ?? true) }
        }
    }

    private func day(_ d: (Int, String, String), _ q: NotifyRules.Quiet) -> some View {
        let on = q.days.contains(d.0)
        return Button {
            let next = on ? q.days.filter { $0 != d.0 } : (q.days + [d.0]).sorted()
            if next.isEmpty { Toast.show("Quiet hours need at least one day. Turn them off instead.") } else { keep { $0.days = next } }
        } label: {
            Text(d.1).type(Txt.small.weight(on ? 550 : 450).color(on ? Ui.accent : Ui.secondary)).lineLimit(1).minimumScaleFactor(0.8)
                .frame(maxWidth: 52).frame(height: max(30, Fit.press - 4)).background(on ? Ui.accentSubtle : Ui.muted, in: Shapes.control).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityLabel(d.2).accessibilityAddTraits(on ? .isSelected : [])
    }

    private func time(_ at: String, not other: String, _ label: String, _ how: @escaping (inout NotifyRules.Quiet, String) -> Void) -> some View {
        DatePicker(label, selection: Binding { Loudness.date(at) } set: { d in
            let c = Calendar.current.dateComponents([.hour, .minute], from: d), next = Loudness.hhmm((c.hour ?? 0) * 60 + (c.minute ?? 0))
            // (From and to the same would be no time at all, or all of it.)
            if next != other, next != at { keep { how(&$0, next) } }
        }, displayedComponents: .hourAndMinute).labelsHidden().fixedSize()
            #if os(macOS)
            .datePickerStyle(.field)
            #endif
    }
}
