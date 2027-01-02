import SwiftUI

// What is left of an AI account as rings around its company's mark, as Beetle's web draws them
// (web/home.js, usageRings): a full green ring is plenty, a sliver of red is nearly out.

extension HomeAccount {
    struct Ring: Hashable { var label: String; var left: Int; var resetAt: String? }

    /// At most two: the limit with the shortest window inside, the one with the longest outside. Of several
    /// limits over the same window the one nearest its end.
    var rings: [Ring] {
        var byWindow: [Double: Ring] = [:]
        for m in meters {
            guard let left = m.leftPct else { continue }
            let span = m.window.flatMap { $0 > 0 ? $0 : nil } ?? .infinity
            if let had = byWindow[span], had.left <= left { continue }
            byWindow[span] = Ring(label: m.label?.nilIfBlank ?? "Limit", left: left, resetAt: m.resetAt)
        }
        let all = byWindow.sorted { $0.key < $1.key }.map(\.value)
        return all.count > 2 ? [all[0], all[all.count - 1]] : all
    }

    /// The rings in words: for VoiceOver, and for a tip.
    var usageWords: String { ([name] + rings.map { "\($0.label) \($0.left)% left" }).filter { !$0.isBlank }.joined(separator: ", ") }
}

/// One account: its provider's mark inside its rings, or the mark alone when no limits are known.
struct UsageRings: View {
    var account: HomeAccount
    var size: CGFloat = 30
    init(_ account: HomeAccount, size: CGFloat = 30) { self.account = account; self.size = size }

    var body: some View {
        let rings = account.rings, unit = size / 30
        ZStack {
            ForEach(Array(rings.enumerated()), id: \.offset) { i, ring in
                let across = (rings.count == 1 || i == 1 ? 26.6 : 18.8) * unit
                let ink = usageLevel(ring.left)?.fill ?? Ui.accent
                // What is used up stays a light tint of the same colour, so that an empty ring is still seen as one.
                Circle().stroke(ink.opacity(0.22), lineWidth: 2.7 * unit).frame(width: across, height: across)
                if ring.left > 0 {
                    Circle().trim(from: 0, to: min(1, CGFloat(ring.left) / 100))
                        .stroke(ink, style: StrokeStyle(lineWidth: 2.7 * unit, lineCap: .round))
                        .rotationEffect(.degrees(-90)).frame(width: across, height: across)
                }
            }
            ProviderMark(id: account.provider, size: (rings.isEmpty ? 20 : rings.count == 1 ? 15 : 11.5) * unit)
        }
        .frame(width: size, height: size)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(account.usageWords)
    }
}
