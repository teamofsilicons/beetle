import CryptoKit
import Foundation
import UserNotifications

/// What a push of an organization's says, locked so that only this phone can read it: Apple carries letters without a meaning.
/// The phone makes the key and gives it to Beetle as it registers (server/sealed.js). One key for the whole phone, each account
/// gets its own words.
enum SealedWords {
    private static var at: [CFString: Any] { [kSecClass: kSecClassGenericPassword, kSecAttrService: "beetle.words", kSecAttrAccount: "key"] }

    /// 32 bytes, made the first time. In the Keychain the notification extension reads too. nil while it can't be read.
    static func key(make: Bool) -> Data? {
        var got: CFTypeRef?
        let said = SecItemCopyMatching(at.merging([kSecReturnData: true]) { a, _ in a } as CFDictionary, &got)
        if said == errSecSuccess { return got as? Data }
        guard make, said == errSecItemNotFound else { return nil }
        let new = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }
        let kept = SecItemAdd(at.merging([kSecValueData: new, kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]) { a, _ in a } as CFDictionary, nil)
        return kept == errSecSuccess ? new : nil
    }

    /// As Beetle takes it.
    static func told(_ key: Data?) -> String? {
        key?.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    /// They open only in the push they were made for.
    static func open(_ words: String, key: Data, who: String, what: String, at: String) -> (title: String, text: String)? {
        guard let all = Data(base64Encoded: words), let box = try? AES.GCM.SealedBox(combined: all),
              let plain = try? AES.GCM.open(box, using: SymmetricKey(data: key), authenticating: Data("\(who)\norg:\(what)\n\(at)".utf8)),
              let j = JSON.parse(String(decoding: plain, as: UTF8.self)), let title = j.so("title")?.nilIfBlank else { return nil }
        return (title, j.s("text"))
    }
}

extension NotifyKit {
    /// Something of an organization: who asks to come in, or that they were let in. A tap opens `open`.
    static func org(_ c: UNMutableNotificationContent, _ b: JSON, key: Data? = SealedWords.key(make: false)) -> UNNotificationContent {
        let at = b.d("at").map { String(Int64($0)) } ?? ""
        if let sealed = b.so("words"), let key, let words = SealedWords.open(sealed, key: key, who: b.s("for"), what: b.s("what"), at: at) {
            c.title = words.title
            c.body = words.text
        } else { c.title = "Beetle"; c.body = says(b.s("what")) }
        c.subtitle = AccountHere.says(SessionStore.shared.owner) ?? ""
        c.threadIdentifier = "org-\(b.s("for"))"
        c.categoryIdentifier = Category.notice
        // (Nothing sealed stays with what is shown.)
        if var kept = c.userInfo["beetle"] as? [String: Any] { kept["words"] = nil; c.userInfo["beetle"] = kept }
        give(c, voice(quiet: b.b("quiet")))
        return c
    }

    static func says(_ what: String) -> String {
        switch what {
        case "asked": return "Someone asks to come in"
        case "let_in": return "You’ve been let in"
        case "silicon_asked": return "Someone asks for a silicon"
        case "silicon_answered": return "Your request for a silicon was answered"
        case "owner_offer": return "You’re offered ownership"
        default: return "Something is new in your organization"
        }
    }
}
