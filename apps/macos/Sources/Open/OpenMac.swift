import AppKit
import SwiftUI

// How the Mac opens what Shared/Open decides on.

extension Open {
    static let button = (icon: CGFloat(17), tint: Ui.secondary, width: CGFloat(32), height: CGFloat(32))

    /// What Beetle shows itself, in a window.
    static func show(_ link: String) { OpenWindow.show(.link(link)) }

    static func outside(_ url: URL) { NSWorkspace.shared.open(url) }

    /// A file that came down: it goes into Downloads, and is shown there.
    static func give(_ file: URL) throws {
        let folder = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first ?? file.deletingLastPathComponent()
        let kept = Download.free(folder.appendingPathComponent(file.lastPathComponent))
        try FileManager.default.moveItem(at: file, to: kept)
        NSWorkspace.shared.activateFileViewerSelecting([kept])
    }

    static func join(_ token: String) { Windows.main(); Beetle.nav.over = .join(token) }

    static func chat(_ key: String) {
        Windows.main()
        if let item = Beetle.repo.item(key) { Beetle.nav.open(item) } else { Beetle.nav.openChat(key) }
    }
}
