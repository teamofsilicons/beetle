import SwiftUI

extension Access {
    /// The window shows it by itself (Root).
    func asks(_ ask: Ask?) {}
}

/// In Settings: what signing in again would add, and nothing at all when there is nothing.
struct AccessRow: View {
    var body: some View {
        let access = Access.shared
        let missing = access.apps.askable
        if !missing.isEmpty {
            let names = missing.map { access.apps.name($0) }.formatted(.list(type: .and))
            Card {
                HStack(spacing: 12) {
                    PhIcon(Ph.key, size: 18, tint: Ui.secondary)
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Sign in again").type(Txt.label)
                        Text(verbatim: "Adds \(names). Your drafts stay.").type(Txt.small)
                    }
                    Spacer()
                    Btn("Sign in", look: .secondary, busy: SignInFlow.shared.busy) { SignInFlow.shared.start() }
                }
                .padding(.horizontal, 14).padding(.vertical, 10)
            }
        }
    }
}
