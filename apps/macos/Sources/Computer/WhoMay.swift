import SwiftUI

/// Who may do what on this Mac, all at once: a silicon a row, a part of the Mac a column. Each mark is the same menu as in
/// the silicon's own rows below, and is chosen the same way (`ThisMac.choose`, which asks who they are).
struct WhoMay: View {
    private var mac: ThisMac { Beetle.mac }
    var silicons: [ThisMac.Silicon]

    var body: some View {
        Card {
            Grid(horizontalSpacing: 0, verticalSpacing: 0) {
                GridRow {
                    Color.clear.frame(height: 1)
                    ForEach(Part.allCases) { p in
                        VStack(spacing: 3) { PhIcon(p.icon, size: 16, tint: Ui.secondary); Text(p.label).type(Txt.tiny).lineLimit(1).minimumScaleFactor(0.8) }.frame(maxWidth: .infinity).help("\(p.label): \(p.about)")
                    }
                }
                .padding(.vertical, 9)
                ForEach(silicons) { s in
                    Ui.borderSubtle.frame(height: 1)
                    GridRow {
                        HStack(spacing: 9) { Avatar(ThisMac.who(s.asker), size: 24); Text(verbatim: s.name).type(Txt.label).lineLimit(1) }.frame(maxWidth: .infinity, alignment: .leading)
                        ForEach(Part.allCases) { p in
                            let g = mac.grants[s.id, p]
                            GrantMenu(part: p, grant: g) { mac.choose(p, $0, for: s.asker) } label: {
                                PhIcon(Self.icon(g), size: 18, tint: Self.tint(g), fill: g?.level == .always || g?.level == .folders).frame(maxWidth: .infinity).frame(height: 30).contentShape(Rectangle())
                            }
                            .buttonStyle(RoundPress()).padding(.horizontal, 3)
                            .help("\(s.name), \(p.label): \(GrantMenu<EmptyView>.name(g))").accessibilityLabel("\(s.name), \(p.label): \(GrantMenu<EmptyView>.name(g))")
                        }
                    }
                    .padding(.vertical, 5)
                }
            }
            .padding(.horizontal, 14)
            .opacity(mac.grants.off ? 0.5 : 1)
        }
    }

    private static func icon(_ g: Grant?) -> String { switch g?.level { case .always: Ph.checkCircle; case .folders: Ph.folder; case .ask: Ph.question; case .deny: Ph.prohibit; case nil: Ph.minus } }
    private static func tint(_ g: Grant?) -> Color { switch g?.level { case .always, .folders: Ui.green.fill; case .ask: Ui.accent; case .deny: Ui.danger; case nil: Ui.faint } }
}

/// The choices for a part, on whatever is pressed for them.
struct GrantMenu<Label: View>: View {
    var part: Part
    /// nil: not chosen yet.
    var grant: Grant?
    var choose: (Grant) -> Void
    @ViewBuilder var label: () -> Label

    var body: some View {
        Menu {
            choice(.always) { choose(Grant(level: .always)) }
            choice(.ask) { choose(Grant(level: .ask)) }
            if part.hasFolders { choice(.folders) { pick() } }
            choice(.deny) { choose(Grant(level: .deny)) }
        } label: { label() }
            .menuStyle(.button).menuIndicator(.hidden)
    }

    static func name(_ g: Grant?) -> String { g.map { $0.level == .folders ? "Always in folders" : $0.level.label } ?? "Asks the first time" }

    private func choice(_ l: Level, _ go: @escaping () -> Void) -> some View { Toggle(l.label, isOn: Binding(get: { grant?.level == l }, set: { _ in go() })) }

    private func pick() {
        let p = NSOpenPanel()
        p.canChooseDirectories = true; p.canChooseFiles = false; p.allowsMultipleSelection = true; p.canCreateDirectories = true
        p.prompt = "Allow"
        p.message = "Choose the folders. \(Grant.reach)"
        guard p.runModal() == .OK else { return }
        let folders = p.urls.map { Paths.real($0.path) }.filter { $0 != "/" }
        if folders.contains(where: { $0 == Paths.home || Paths.inside(Paths.home, [$0]) }) { Toast.show("That is your whole home folder. Pick one inside it."); return }
        if !folders.isEmpty { choose(Grant(level: .folders, folders: folders)) }
    }
}
