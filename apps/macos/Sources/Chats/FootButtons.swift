import SwiftUI

// How the two buttons at the foot of the chat list look (FootPanel.swift says what is on them).

/// Who you are. A press opens what there is to do about that, upwards.
struct FootAccount: View {
    var who: Who
    /// The organization this account is in, or "Individual" where there are several accounts to tell apart.
    var place: String?
    /// How many are unread in the other accounts here: a dot on the photo.
    var more = 0
    /// Something long stands beside it. Where the name has no room for a few letters it is left out, and the photo stays.
    var bare = false
    var menu: @MainActor () -> BeetleMenu

    private var says: String {
        ([[who.label, place].compactMap { $0 }.joined(separator: ", ")] + (more > 0 ? ["\(more) unread in other accounts"] : []) + ["Accounts, settings, sign out"]).joined(separator: ". ")
    }

    var body: some View {
        BeetleMenuButton(says, up: true) { menu() } label: { open, over in
            HStack(spacing: 9) {
                Avatar(who, size: 28)
                    .overlay(alignment: .topTrailing) {
                        if more > 0 { Circle().fill(Ui.accentFill).frame(width: 8, height: 8).padding(2).background(Ui.canvas, in: Circle()).offset(x: 3, y: -3) }
                    }
                ViewThatFits(in: .horizontal) {
                    // (Room for five letters or so: less says nothing.)
                    name.frame(minWidth: bare ? 48 : 0, idealWidth: bare ? 48 : 0, maxWidth: .infinity, alignment: .leading)
                    Color.clear.frame(width: 0, height: 0)
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 8).frame(minHeight: 44).frame(maxWidth: .infinity, alignment: .leading)
            .background(open ? Ui.pressed : over ? Ui.canvasHover : .clear, in: Squircle(10))
        }
    }

    private var name: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(verbatim: who.label).type(Txt.label).lineLimit(1).truncationMode(.tail)
            if let place { Text(verbatim: place).type(Txt.tiny.color(Ui.secondary)).lineLimit(1).truncationMode(.tail) }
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
        .buttonStyle(RowPress(radius: 10, base: true))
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
