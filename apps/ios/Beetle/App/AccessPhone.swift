import SwiftUI
import UIKit

extension Access {
    private static weak var sheet: UIViewController?

    /// It comes up over whatever is in front (a chat may itself be in a sheet).
    func asks(_ ask: Ask?) {
        guard let ask else { Self.sheet?.dismiss(animated: true); Self.sheet = nil; return }
        guard let top = Open.top() else { return }
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        let host = SheetHost {
            AccessSheet(ask: ask).onDisappear { [weak self] in if self?.asking == ask { self?.asking = nil } }
        }
        Self.sheet = host
        top.present(host, animated: true)
    }
}

/// In Settings: what signing in again would add, and nothing at all when there is nothing.
struct AccessRow: View {
    var body: some View {
        let access = Access.shared
        let missing = access.apps.askable
        if !missing.isEmpty {
            let names = missing.map { access.apps.name($0) }.formatted(.list(type: .and))
            Card {
                ListRow("Sign in again", detail: "Adds \(names). Your drafts stay.", icon: Ph.key, chevron: false, divider: false, action: { SignInFlow.shared.start() }) {
                    EmptyView()
                } trailing: {
                    if SignInFlow.shared.busy { Dots(color: Ui.faint, dot: 4) }
                }
            }
        }
    }
}
