import SwiftUI

// How the two buttons at the foot of the chat list look (FootPanel.swift says what is on them).

/// Who you are. A press opens what there is to do about that, upwards.
struct FootAccount: View {
    var who: Who
    var menu: @MainActor () -> BeetleMenu

    var body: some View {
        BeetleMenuButton("\(who.label): accounts, settings, sign out", up: true) { menu() } label: { open, over in
            HStack(spacing: 9) {
                Avatar(who, size: 28)
                Text(verbatim: who.label).type(Txt.label).lineLimit(1).truncationMode(.tail)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 8).frame(minHeight: 44).frame(maxWidth: .infinity, alignment: .leading)
            .background(open ? Ui.pressed : over ? Ui.hover : .clear, in: Squircle(10))
        }
    }
}

/// What is left of each AI account, or what is wrong with Home. A press opens it.
struct FootUsage: View {
    var bad: String?
    var shown: [HomeAccount]
    var go: () -> Void

    var body: some View {
        Button { HoverCard.shared.close(); go() } label: {
            HStack(spacing: 6) {
                if let bad {
                    PhIcon(Ph.warningCircle, size: 17, tint: Ui.warning)
                    // (In two lines: the name keeps its room in a narrow list.)
                    Text(bad).type(Txt.tiny.color(Ui.warning).weight(550)).lineLimit(2).multilineTextAlignment(.leading).frame(width: 62, alignment: .leading)
                } else if shown.isEmpty { PhIcon(Ph.houseSimple, size: 18, tint: Ui.secondary).frame(width: 28, height: 28) } else {
                    ForEach(shown) { a in UsageRings(a, size: 28).hoverCard { UsageCard(account: a) } }
                }
            }
            .padding(.horizontal, 8).frame(minHeight: 44)
        }
        .buttonStyle(RowPress(radius: 10))
        .help(shown.isEmpty ? "Home" : "")
        .accessibilityLabel((["Home", bad].compactMap { $0 } + shown.map(\.usageWords)).joined(separator: ". "))
    }
}

/// An account's limits, one a line: how much is left and when it starts over.
struct UsageCard: View {
    var account: HomeAccount

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            HStack(spacing: 7) { ProviderMark(id: account.provider, size: 15); Text(verbatim: account.name).type(Txt.label).lineLimit(1) }
            if account.meters.isEmpty { Text("No limits known").type(Txt.small) }
            ForEach(Array(account.meters.enumerated()), id: \.offset) { _, m in
                if let left = m.leftPct {
                    HStack(alignment: .top, spacing: 8) {
                        Circle().fill(usageLevel(left)?.fill ?? Ui.accent).frame(width: 7, height: 7).padding(.top, 5)
                        VStack(alignment: .leading, spacing: 0) { Text(verbatim: m.label?.nilIfBlank ?? "Limit").type(Txt.small.color(Ui.ink)); if let at = m.resetAt, !at.isBlank { Text("Resets in \(When.until(at))").type(Txt.tiny) } }
                        Spacer(minLength: 14)
                        Text("\(left)% left").type(Txt.small.color(Ui.ink).weight(550)).fixedSize()
                    }
                }
            }
        }
        .padding(11).frame(width: 222, alignment: .leading)
    }
}
