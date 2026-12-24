import UIKit

/// The share sheet's "Beetle": what another app shares goes to a chat the carbon picks.
final class ShareViewController: UIViewController {
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        extensionContext?.completeRequest(returningItems: nil)
    }
}
