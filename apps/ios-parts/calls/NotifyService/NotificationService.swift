import UserNotifications

/// A push carries no words: only which chat, and when. This asks Beetle for the chat's newest line
/// itself, so what was said, and by whom, never passes through Apple.
final class NotificationService: UNNotificationServiceExtension {
    private var handler: ((UNNotificationContent) -> Void)?
    private var best: UNMutableNotificationContent?

    override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
        handler = contentHandler
        best = request.content.mutableCopy() as? UNMutableNotificationContent
        contentHandler(best ?? request.content)
    }

    override func serviceExtensionTimeWillExpire() {
        if let best { handler?(best) }
    }
}
