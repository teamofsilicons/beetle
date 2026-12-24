import Foundation

/// What of a silicon's widget fits the size the home screen gives it. The title always shows; then,
/// in this order, the big value (or countdown), up to three rows when rows are what it is about, its
/// buttons, the progress bar, more rows, and the note. A widget too short for the big value shows
/// it beside the title instead; rows that don't fit are counted ("2 more").
struct SiliconPlan: Hashable, Sendable {
    /// One line: the title, with the value at its end.
    var tiny = false
    /// The value (or countdown) beside the title, for want of room under it.
    var inline = false
    var big = false
    var bigSize: CGFloat = 28
    var note = false
    var progress = false
    var rows = 0
    /// Rows that didn't fit, counted on a line of their own ("2 more").
    var more = 0
    var buttons = 0
    /// Rows side by side, where the widget is wide (an iPad's extra large one).
    var columns = 1
    /// The silicon's face at the end of the title line.
    var face = false
}

enum SiliconLayout {
    // Points, as the widget draws them (SiliconWidgetView).
    static let pad: CGFloat = 14
    static let header: CGFloat = 24
    static let note: CGFloat = 17
    static let label: CGFloat = 16
    static let bigGap: CGFloat = 6
    static let progress: CGFloat = 33
    static let rowsGap: CGFloat = 6
    static let row: CGFloat = 26
    static let buttons: CGFloat = 40
    static let buttonMin: CGFloat = 60
    static let buttonGap: CGFloat = 6

    static func bigHeight(_ size: CGFloat, label: Bool) -> CGFloat { bigGap + size * 1.25 + (label ? self.label : 0) }

    static func plan(_ w: SiliconWidget, width: CGFloat, height: CGFloat) -> SiliconPlan {
        let innerW = width - pad * 2
        let innerH = height - pad * 2
        let hasBig = !(w.value ?? "").isBlank || !(w.countdown ?? "").isBlank
        let hasLabel = !(w.label ?? "").isBlank
        let face = innerW >= 126
        if innerH < header + 30 { return SiliconPlan(tiny: true, inline: hasBig, face: face && !hasBig) }
        let size: CGFloat = innerW < 110 ? 22 : (innerW > 250 && innerH > 250 ? 40 : 30)
        var room = innerH - header
        let big = hasBig && room >= bigHeight(size, label: hasLabel)
        if big { room -= bigHeight(size, label: hasLabel) }

        // Rows a widget is about (a list, with nothing big) come before its buttons, up to three.
        let cols = innerW >= 520 && w.rows.count > 3 ? 2 : 1
        var rows = 0
        var lines = 0
        func rowsFit(_ want: Int) {
            if want <= rows { return }
            let gap = lines == 0 ? rowsGap : 0
            let free = max(0, Int((room - gap) / row))
            let fit = min(want, (lines + free) * cols)
            if fit <= rows { return }
            let need = (fit + cols - 1) / cols - lines
            if need > 0 { room -= gap + CGFloat(need) * row; lines += need }
            rows = fit
        }
        if !hasBig { rowsFit(min(w.rows.count, 3)) }

        let byWidth = Int((innerW + buttonGap) / (buttonMin + buttonGap))
        var buttons = 0
        if !w.buttons.isEmpty, byWidth > 0, room >= self.buttons { buttons = min(w.buttons.count, byWidth); room -= self.buttons }
        let progress = w.progress != nil && room >= self.progress
        if progress { room -= self.progress }
        rowsFit(w.rows.count)
        // Rows that don't fit are counted on the last line, in place of one that would.
        var more = 0
        if rows >= 2, rows < w.rows.count { rows -= 1; more = w.rows.count - rows }
        let note = !(w.note ?? "").isBlank && room >= self.note
        return SiliconPlan(inline: hasBig && !big, big: big, bigSize: size, note: note, progress: progress, rows: rows, more: more, buttons: buttons, columns: cols,
                           face: face && (big || !hasBig))
    }

    /// The rows that show: short of room, ticked ones go last, so what's still to do shows first.
    static func rows(_ w: SiliconWidget, _ p: SiliconPlan) -> [WidgetRow] {
        let all = p.more > 0 ? w.rows.enumerated().sorted { a, b in
            let l = a.element.check == true, r = b.element.check == true
            return l == r ? a.offset < b.offset : !l
        }.map(\.element) : w.rows
        return Array(all.prefix(p.rows))
    }
}

/// A countdown as it shows: words while it is days away, a ticking clock within a day, then "Now".
enum WidgetCountdown: Hashable, Sendable {
    /// Days away: "16 days", "2 d 5 h", until `changesAt`.
    case words(String, changesAt: Date)
    /// Within a day: the clock ticks on its own, until `target`.
    case ticking(Date)
    case done

    static func of(_ target: Date, now: Date) -> WidgetCountdown {
        let left = target.timeIntervalSince(now)
        if left <= 0 { return .done }
        if left < 24 * 3600 { return .ticking(target) }
        let hours = Int(left / 3600)
        let days = hours / 24
        if days >= 3 { return .words("\(days) days", changesAt: target.addingTimeInterval(-Double(days) * 86400 + 1)) }
        let h = hours % 24
        return .words(h == 0 ? "\(days) d" : "\(days) d \(h) h", changesAt: target.addingTimeInterval(-Double(hours) * 3600 + 1))
    }

    /// When a widget counting down to `target` must be drawn again; nil once it says "Now".
    static func nextChange(_ target: Date, now: Date) -> Date? {
        switch of(target, now: now) {
        case .words(_, let at): return at
        case .ticking(let t): return t.addingTimeInterval(1)
        case .done: return nil
        }
    }

    /// The moments, from `now`, at which what `widgets` show changes by itself (at most `limit`).
    static func changes(_ widgets: [SiliconWidget], now: Date, limit: Int = 24) -> [Date] {
        var out: [Date] = []
        for w in widgets {
            guard let target = When.parse(w.countdown) else { continue }
            var t = now
            for _ in 0..<limit {
                guard let next = nextChange(target, now: t) else { break }
                out.append(next)
                t = next
            }
        }
        return Array(Set(out).sorted().prefix(limit))
    }
}
