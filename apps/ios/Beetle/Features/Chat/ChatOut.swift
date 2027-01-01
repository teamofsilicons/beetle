import SafariServices
import SwiftUI

// What leaves the chat for the rest of the phone.

/// What is copied out of Beetle.
@MainActor
enum Board {
    static func copy(_ text: String) { UIPasteboard.general.string = text }
}

extension ChatText {
    /// Opens an address inside Beetle, in the phone's own browser sheet.
    static func browser(_ url: URL) {
        guard let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" else {
            UIApplication.shared.open(url)
            return
        }
        guard let top = Open.top() else {
            UIApplication.shared.open(url)
            return
        }
        let safari = SFSafariViewController(url: url)
        safari.preferredControlTintColor = UIColor(Ui.accent)
        safari.dismissButtonStyle = .close
        top.present(safari, animated: true)
    }
}
