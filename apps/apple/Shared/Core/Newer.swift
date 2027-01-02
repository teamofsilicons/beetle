import Foundation

/// A version of Beetle: as people read it ("1.3.1") and its build number. A different one is not a newer one: whoever
/// has 1.3.1 is not asked to take 1.3.0. Beetle's server (server/newer.js) and its other apps decide the same way
/// (Beetle.Core/Newer.cs, update/Newer.kt), with the same cases in their tests.
struct AppVersion: Hashable, Sendable {
    var name: String?
    var code: Int?

    init(_ name: String?, _ code: Int?) { self.name = name; self.code = code }

    /// "1.3.1" as four numbers, or nil for what is not a version ("dev").
    static func numbers(_ v: String?) -> [Int]? {
        guard let parts = v?.split(separator: ".", omittingEmptySubsequences: false), (1...4).contains(parts.count),
              parts.allSatisfy({ (1...9).contains($0.count) && $0.allSatisfy { $0.isASCII && $0.isNumber } }) else { return nil }
        return parts.compactMap { Int($0) } + Array(repeating: 0, count: 4 - parts.count)
    }

    /// The version decides, and between two of one version the build. Without a version on either side only the build can
    /// say it. What can't be told is not newer.
    func older(than out: AppVersion) -> Bool {
        if let a = Self.numbers(name), let b = Self.numbers(out.name), a != b { return a.lexicographicallyPrecedes(b) }
        guard let x = code, let y = out.code, x > 0, y > 0 else { return false }
        return x < y
    }

    /// Whether a device with this system takes an app that needs at least `least`. Not known: it does.
    static func fits(_ os: String?, _ least: String?) -> Bool {
        guard let a = numbers(os), let b = numbers(least) else { return true }
        return !a.lexicographicallyPrecedes(b)
    }

    /// This Beetle.
    static var here: AppVersion { AppVersion(Config.version, Config.build) }
}

/// One of Beetle's apps, as `GET /api/apps` says it: its newest version, what is new in it, and the carbon's devices
/// that have it. An older Beetle has no such answer.
struct AppOut: Identifiable, Hashable, Sendable {
    struct Holder: Hashable, Sendable { var name: String; var version: String?; var waits: Bool }
    var id: String
    var name: String
    var url: String?
    var version: String?
    var minOS: String?
    var news: [String]
    var devices: [Holder]

    init?(_ j: JSON) {
        guard let id = j.so("id"), let name = j.so("name") else { return nil }
        self.id = id; self.name = name; url = j.so("url"); version = j.so("version"); minOS = j.so("min_os")
        news = j["news"].array.compactMap(\.string)
        devices = j["devices"].array.map { Holder(name: $0.so("name") ?? name, version: $0.so("version"), waits: $0.b("waits")) }
    }

    /// "1.4.0 · macOS 14 or later"
    var about: String {
        let least = minOS.flatMap(AppVersion.numbers).map { n in n[1] == 0 ? "\(n[0])" : "\(n[0]).\(n[1])" }
        let system: String? = switch id {
        case "macos": least.map { "macOS \($0) or later" }
        case "ios": least.map { "iOS \($0) or later" }
        case "windows": "Windows 10 or later"
        default: nil
        }
        return [version, system].compactMap { $0 }.joined(separator: " · ")
    }
}
