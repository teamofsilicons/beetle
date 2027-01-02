import CryptoKit
import Foundation
import Security

/// Which machine this is, as Beetle is told: so one computer or phone is listed once, however often the app is installed or signed in
/// to anew. What names it is a random id of Beetle's own, never anything of Apple's or of the machine itself (a serial number, a
/// hardware id): Apple forbids that, also for what is made from it. It is in this device's Keychain alone, where it stays when the app
/// is deleted and when somebody signs out, and it never leaves it. Each account gets another mark made from it, so nobody can tell
/// that two of them are on one device.
enum Machine {
    /// nil where either isn't known: then it is left out.
    static func mark(_ account: String?, machine: @autoclosure () -> String? = own()) -> String? {
        guard let account = account?.nilIfBlank, let machine = machine()?.nilIfBlank else { return nil }
        return SHA256.hash(data: Data("beetle-machine-1|\(account)|\(machine)|".utf8)).map { String(format: "%02x", $0) }.joined()
    }

    /// Only Beetle as it is given out says it. When a device comes again under another name, Beetle ends the sign-in of the one it was
    /// before: a build for trying things that said the same would sign the person out of their real Beetle. (Every switch that gives
    /// an app settings or a sign-in of its own is in debug builds alone.)
    static func tells(debug: Bool = trying, url: String = Config.baseURL) -> Bool { !debug && url == Config.live }
    #if DEBUG
    static let trying = true
    #else
    static let trying = false
    #endif
    private static func own() -> String? { tells() ? id() : nil }

    /// The id, made the first time. Only where there is surely none: one that can't be read now (locked since the start, or closed to
    /// this app) stays the one there is, since a second would be another machine.
    static func id(find: () -> (OSStatus, Data?) = find, add: (Data) -> Bool = add) -> String? {
        let (said, got) = find()
        if said == errSecSuccess { return got.map { String(decoding: $0, as: UTF8.self) } }
        guard said == errSecItemNotFound else { return nil }
        let new = UUID().uuidString.lowercased()
        return add(Data(new.utf8)) ? new : nil
    }

    private static var at: [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: "beetle.machine", kSecAttrAccount: "id", kSecAttrSynchronizable: false]
    }
    private static func find() -> (OSStatus, Data?) {
        Vault.quietly {
            var got: CFTypeRef?
            let said = SecItemCopyMatching(at.merging([kSecReturnData: true]) { a, _ in a } as CFDictionary, &got)
            return (said, got as? Data)
        }
    }
    private static func add(_ d: Data) -> Bool {
        let more: [CFString: Any] = [kSecValueData: d, kSecAttrLabel: "Beetle on this device", kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        return Vault.quietly { SecItemAdd(at.merging(more) { a, _ in a } as CFDictionary, nil) } == errSecSuccess
    }
}
