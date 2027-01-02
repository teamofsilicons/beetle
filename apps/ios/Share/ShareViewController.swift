import UIKit
import Intents
import UniformTypeIdentifiers

/// The share sheet's "Beetle": what another app shares (words, links, pictures, files) is left in
/// the app group, and Beetle opens on the chat it goes to (the one picked in the share sheet, or the
/// list to pick from). Nothing is sent from here: it lands in the chat's composer, ready to send.
final class ShareViewController: UIViewController {
    private let mark = UIImageView()
    private let line = UILabel()
    private let spinner = UIActivityIndicatorView(style: .medium)
    private var started = false

    override func viewDidLoad() {
        super.viewDidLoad()
        Fonts.register()
        view.backgroundColor = UIColor(Ui.background)
        mark.image = UIImage(named: "BeetleMark")
        mark.contentMode = .scaleAspectFit
        line.font = Txt.label.uiFont()
        line.adjustsFontForContentSizeCategory = true
        line.textColor = UIColor(Ui.secondary)
        line.textAlignment = .center
        line.numberOfLines = 0
        line.text = "Opening Beetle…"
        spinner.color = UIColor(Ui.faint)
        spinner.startAnimating()
        let stack = UIStackView(arrangedSubviews: [mark, line, spinner])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 14
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            mark.widthAnchor.constraint(equalToConstant: 72), mark.heightAnchor.constraint(equalToConstant: 72),
            stack.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: view.centerYAnchor, constant: -20),
            stack.leadingAnchor.constraint(greaterThanOrEqualTo: view.leadingAnchor, constant: 32),
            stack.trailingAnchor.constraint(lessThanOrEqualTo: view.trailingAnchor, constant: -32),
        ])
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !started else { return }
        started = true
        // Signed out: keep the share until the user signs in and chooses a destination.
        let signedIn = SessionStore.shared.current != nil
        let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
        let words = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).compactMap { $0.attributedContentText?.string.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        // Shared on a suggested conversation: the chat is known already.
        let chat = signedIn ? (extensionContext?.intent as? INSendMessageIntent)?.conversationIdentifier.map { NamedChat($0) } : nil
        Task {
            let folder = SharedBox.open()
            var items = await ShareGather.gather(providers, words: words, key: chat?.key, into: folder)
            items.account = chat?.owner?.accountId
            // Written last: from here on the app can take it, whether it is opened from here or by hand.
            SessionStore.shared.reload()
            if let who = chat?.owner, !SessionStore.shared.has(who) {
                SharedBox.discard(folder)
                say("You’re signed out of that account. Share again to choose a chat.")
                return
            }
            guard !items.isEmpty, SharedBox.save(items, in: folder) else {
                SharedBox.discard(folder)
                say("There was nothing Beetle could take.")
                return
            }
            let opened = await openBeetle()
            if opened {
                extensionContext?.completeRequest(returningItems: nil)
            } else {
                // It waits in the app group: Beetle takes it the next time it comes on screen.
                say("Open Beetle to send it.", done: true)
            }
        }
    }

    /// A line in place of the spinner, then the sheet closes by itself.
    private func say(_ text: String, done: Bool = false) {
        spinner.stopAnimating()
        line.text = text
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) { [weak self] in
            if done { self?.extensionContext?.completeRequest(returningItems: nil) } else {
                self?.extensionContext?.cancelRequest(withError: NSError(domain: "com.teamofsilicons.beetle.share", code: 1))
            }
        }
    }

    /// Brings Beetle to the front on what was shared. An extension has no `UIApplication.shared`:
    /// the one hosting this sheet is found up the responder chain and asked to open Beetle's link.
    private func openBeetle() async -> Bool {
        guard let url = URL(string: "beetle://share") else { return false }
        var responder: UIResponder? = self
        while let r = responder {
            if let app = r as? UIApplication {
                return await withCheckedContinuation { c in
                    app.open(url, options: [:]) { ok in c.resume(returning: ok) }
                }
            }
            responder = r.next
        }
        return false
    }
}
