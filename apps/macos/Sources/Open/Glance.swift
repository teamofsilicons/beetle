import Quartz
import SwiftUI

/// Pictures, videos and files of a chat in the Mac's own Quick Look: the arrow keys go through what
/// else is in the chat, and each file comes down as it is reached.
@MainActor
final class Glance: NSObject, @preconcurrency QLPreviewPanelDataSource, @preconcurrency QLPreviewPanelDelegate {
    static let shared = Glance()

    final class Item: NSObject, QLPreviewItem {
        let file: Attachment
        var url: URL?
        var asking = false
        init(_ a: Attachment) { file = a; url = ChatFiles.localFile(a) }
        var previewItemURL: URL! { url }
        var previewItemTitle: String! { file.name.isBlank ? file.kind.capitalized : file.name }
    }

    private var items: [Item] = []
    private var at = 0

    /// Looks at `a`; `among`: what the arrows go through.
    func show(_ a: Attachment, among: [Attachment]) {
        items = (among.contains(a) ? among : [a]).map(Item.init)
        at = items.firstIndex { $0.file == a } ?? 0
        guard let panel = QLPreviewPanel.shared() else { return }
        panel.makeKeyAndOrderFront(nil)
        if panel.dataSource === self { panel.reloadData(); panel.currentPreviewItemIndex = at }
        bring(at)
    }

    func take(_ panel: QLPreviewPanel) {
        panel.dataSource = self
        panel.delegate = self
        panel.currentPreviewItemIndex = at
    }

    func leave(_ panel: QLPreviewPanel) {
        panel.dataSource = nil
        panel.delegate = nil
    }

    private func bring(_ i: Int) {
        guard items.indices.contains(i) else { return }
        let item = items[i]
        guard item.url == nil, !item.asking else { return }
        item.asking = true
        Task {
            defer { item.asking = false }
            do {
                item.url = try await ChatFiles.local(item.file)
                guard let panel = QLPreviewPanel.shared(), panel.dataSource === self, (panel.currentPreviewItem as? Item) === item else { return }
                panel.refreshCurrentPreviewItem()
            } catch {
                Toast.show((error as? ApiError)?.saying ?? "That can’t be shown right now.")
            }
        }
    }

    func numberOfPreviewItems(in panel: QLPreviewPanel!) -> Int { items.count }

    func previewPanel(_ panel: QLPreviewPanel!, previewItemAt index: Int) -> (any QLPreviewItem)! {
        guard items.indices.contains(index) else { return nil }
        bring(index)
        return items[index]
    }
}
