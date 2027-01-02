import SwiftUI
import UIKit

// How the iPhone and iPad open what Shared/Open decides on.

extension Open {
    /// A card's download button: as large as a finger.
    static let button = (icon: CGFloat(20), tint: Ui.ink, width: CGFloat(40), height: CGFloat(44))

    /// The page in front, whatever is presented over the app.
    static func top() -> UIViewController? {
        guard var top = Windows.keyWindow?.rootViewController else { return nil }
        while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
        return top
    }

    /// What Beetle shows itself, in the sheet.
    static func show(_ link: String) { OpenSheet.show(.link(link)) }

    static func outside(_ url: URL) { UIApplication.shared.open(url) }

    /// A group's link, over whatever is in front.
    static func join(_ token: String) {
        guard let top = top() else { return }
        weak var up: UIViewController?
        let host = SheetHost { GroupJoinSheet(token: token) { up?.dismiss(animated: true) } }
        up = host
        top.present(host, animated: true)
    }

    /// A file that came down: the share sheet has it (Save to Files, AirDrop, another app).
    static func give(_ file: URL) throws {
        guard let top = top() else { return }
        Feel.success()
        let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        if let p = share.popoverPresentationController {
            p.sourceView = top.view
            p.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 1, height: 1)
        }
        top.present(share, animated: true)
    }

    /// That chat, with every sheet over the app put away first.
    static func chat(_ key: String) {
        if let root = Windows.keyWindow?.rootViewController, root.presentedViewController != nil { root.dismiss(animated: true) }
        if let item = Beetle.repo.item(key), item.unfinished { Beetle.nav.openSilicon(key, unfinished: true) } else { Beetle.nav.openChat(key) }
        Windows.bring()
    }
}
