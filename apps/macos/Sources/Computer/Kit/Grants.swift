import CryptoKit
import Foundation

/// The parts of this Mac a silicon can be allowed, each by itself. Files have none of their own: a silicon reaches
/// them with commands, where those are allowed.
enum Part: String, CaseIterable, Codable, Sendable, Identifiable {
    case terminal, control, screen, clipboard, automation, apps
    var id: String { rawValue }

    /// Only commands can be limited to folders.
    var hasFolders: Bool { self == .terminal }

    var label: String {
        switch self {
        case .terminal: return "Terminal"
        case .control: return "Control apps"
        case .screen: return "Screen"
        case .clipboard: return "Clipboard"
        case .automation: return "Automation"
        case .apps: return "Installed apps"
        }
    }

    /// What it lets a silicon do, in a line.
    var about: String {
        switch self {
        case .terminal: return "Run commands, also on your files, and keep terminals open"
        case .control: return "See and use other apps"
        case .screen: return "Take a picture of the screen"
        case .clipboard: return "Read what you copied, and copy for you"
        case .automation: return "Run your Shortcuts and AppleScript"
        case .apps: return "See which apps you have"
        }
    }

    /// The end of "Pebble would like to …".
    var wish: String {
        switch self {
        case .terminal: return "use the terminal"
        case .control: return "see and use other apps"
        case .screen: return "take pictures of the screen"
        case .clipboard: return "use the clipboard"
        case .automation: return "run Shortcuts and scripts"
        case .apps: return "see which apps you have"
        }
    }
}

/// What the person chose for one part and one silicon on this Mac.
enum Level: String, CaseIterable, Codable, Sendable {
    /// Every command and every new terminal waits for a tap.
    case ask
    /// Free inside the folders that were picked, asks elsewhere.
    case folders
    case always
    /// Refused at once, and nobody is asked.
    case deny

    /// The same words in all of Beetle's apps.
    var label: String {
        switch self {
        case .always: return "Always allow"
        case .ask: return "Ask each time"
        case .folders: return "Always in folders…"
        case .deny: return "Deny"
        }
    }
}

struct Grant: Codable, Hashable, Sendable {
    var level: Level
    var folders: [String] = []

    /// What "always in folders" does not say by its name: a command there is kept from writing elsewhere, not from reading.
    static let reach = "It can change files only in these. It can still read others."

    /// Choices as Beetle takes them. One that doesn't know `choices` yet hears the same in the fields from before.
    static func told(_ parts: [Part: Grant], choices: Bool) -> JSON {
        var out: [String: JSON] = [:], chosen: [String: JSON] = [:], levels: [String: JSON] = [:]
        for (p, g) in parts {
            if choices, g.level != .folders { chosen[p.rawValue] = .string(g.level.rawValue); continue }
            out[p.rawValue] = g.level == .deny ? "no" : "yes"
            if g.level != .deny, p != .apps { levels[p.rawValue] = JSON.of(["level": g.level.rawValue, "folders": JSON.array(g.folders.map { .string($0) })]) }
        }
        if !chosen.isEmpty { out["choices"] = .object(chosen) }
        if !levels.isEmpty { out["levels"] = .object(levels) }
        return .object(out)
    }

    /// One answer to everything a silicon asked for.
    static func answered(_ parts: [Part], _ g: Grant, choices: Bool) -> JSON {
        if choices, g.level != .folders { return JSON.of(["answer": g.level == .ask ? "each" : g.level.rawValue]) }
        if g.level == .deny { return JSON.of(["answer": "never"]) }
        return JSON.of(["answer": "allow", "caps": JSON.array(parts.map { .string($0.rawValue) }),
                        "levels": told(Dictionary(parts.map { ($0, g) }, uniquingKeysWith: { a, _ in a }), choices: false)["levels"].object.map { JSON.object($0) }])
    }
}

/// Which silicon may use what on this Mac. It is kept here and changed only by the person at this Mac:
/// what Beetle on the web says can take something away, never give it. Checked again for every job,
/// whatever the server checked before.
struct Grants: Codable, Equatable, Sendable {
    /// What was chosen; a part that is not here is not chosen yet, and the first wish for it asks for the choice.
    /// By the silicon's own id, which a silicon deleted and made anew under the same name doesn't have.
    var silicons: [String: [Part: Grant]] = [:]
    /// Names of variables whose values look secret and that a command may have all the same.
    var passes: [String] = []
    /// Everything off in one press; what was allowed is kept for when it is on again.
    var off = false
    /// Their own signed-in phone may answer too when this Mac asks.
    var phoneAsks = false

    enum Verdict: Equatable, Sendable {
        /// Now, without asking. With folders, writing outside them is refused by the system.
        case go(folders: [String]?)
        /// The person is asked first. With folders, what they allow is added to them.
        case ask(folders: [String]?)
        case refuse(String)
    }

    subscript(silicon: String, part: Part) -> Grant? {
        get { silicons[silicon]?[part] }
        set {
            silicons[silicon, default: [:]][part] = newValue
            if silicons[silicon]?.isEmpty == true { silicons[silicon] = nil }
        }
    }

    /// `folder`: where a command starts.
    func verdict(_ silicon: String, _ part: Part, folder: String? = nil) -> Verdict {
        if off { return .refuse("Everything is turned off on this Mac.") }
        guard let g = self[silicon, part] else { return .ask(folders: nil) }
        switch g.level {
        case .deny: return .refuse("\(part.label): they chose Deny on this Mac. Only they can change that, so don’t ask again.")
        case .always: return .go(folders: nil)
        case .ask: return .ask(folders: nil)
        case .folders:
            guard part.hasFolders, !g.folders.isEmpty else { return .ask(folders: nil) }
            let real = g.folders.map(Paths.real)
            if let folder, Paths.inside(Paths.real(folder), real) { return .go(folders: real) }
            return .ask(folders: real)
        }
    }

    /// Allowed in some way: always, in folders, or when asked.
    func allows(_ silicon: String, _ part: Part) -> Bool { self[silicon, part].map { $0.level != .deny } ?? false }

    /// What Beetle says of one part of one silicon.
    enum Said: Equatable, Sendable { case keep, notChosen, deny }

    /// Takes away what the server says is no longer allowed. It adds nothing, and a Deny chosen here stays:
    /// only the person at this Mac undoes it.
    mutating func narrow(to said: (_ silicon: String, _ part: Part) -> Said) {
        for (s, parts) in silicons {
            for (p, g) in parts where g.level != .deny {
                switch said(s, p) {
                case .keep: break
                case .notChosen: self[s, p] = nil
                case .deny: self[s, p] = Grant(level: .deny)
                }
            }
        }
    }

    /// The same, from an answer of the server's with the person's silicons and devices in it.
    mutating func narrow(by answer: JSON) {
        guard let list = answer["silicons"].arrayOrNil else { return }
        let known = Dictionary(list.map { ($0.so("uuid")?.nilIfBlank ?? $0.s("id"), $0) }, uniquingKeysWith: { a, _ in a })
        // An older server speaks of `access`, and only of this Mac when it knows who asks.
        let here = answer["devices"].array.contains { $0.b("this") }, choices = list.contains { $0["choices"].isObject }
        narrow { id, part in
            guard let s = known[id] else { return here || choices ? .notChosen : .keep }
            if let c = s["choices"].object {
                guard let v = c[part.rawValue] else { return .keep }
                return v.isNull ? .notChosen : v.string == "deny" ? .deny : .keep
            }
            return !here || s["access"].s(part.rawValue) == "yes" ? .keep : .notChosen
        }
    }
}

extension Grants {
    /// A file kept by an older Beetle can name a part there is no more (files, until 1.2). What else was chosen stands.
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        silicons = try c.decode([String: Chosen].self, forKey: .silicons).mapValues(\.parts).filter { !$0.value.isEmpty }
        passes = try c.decode([String].self, forKey: .passes)
        off = try c.decode(Bool.self, forKey: .off)
        phoneAsks = try c.decode(Bool.self, forKey: .phoneAsks)
    }

    /// As it is written: a part's name, its choice, the next part's name, …
    private struct Chosen: Decodable {
        var parts: [Part: Grant] = [:]
        init(from d: Decoder) throws {
            var l = try d.unkeyedContainer()
            while !l.isAtEnd {
                let name = try l.decode(String.self), g = try l.decode(Grant.self)
                if let p = Part(rawValue: name) { parts[p] = g }
            }
        }
    }
}

/// The grants as a file, under a seal made with a key only Beetle has. What a command runs can't reach
/// the file, but something it talks to might (a container, another account's shell): a file changed by
/// any other hand, or an older one put back in another Beetle's place, counts for nothing.
enum Seal {
    static func close(_ g: Grants, key: Data) -> Data? {
        let e = JSONEncoder(); e.outputFormatting = .sortedKeys
        guard let d = try? e.encode(g) else { return nil }
        return try? JSONEncoder().encode(["allowed": d.base64EncodedString(), "seal": mark(d, key)])
    }

    static func open(_ file: Data, key: Data) -> Grants? {
        guard let f = try? JSONDecoder().decode([String: String].self, from: file), let d = f["allowed"].flatMap({ Data(base64Encoded: $0) }), let seal = f["seal"].flatMap({ Data(base64Encoded: $0) }),
              HMAC<SHA256>.isValidAuthenticationCode(seal, authenticating: d, using: SymmetricKey(data: key)) else { return nil }
        return try? JSONDecoder().decode(Grants.self, from: d)
    }

    private static func mark(_ d: Data, _ key: Data) -> String { Data(HMAC<SHA256>.authenticationCode(for: d, using: SymmetricKey(data: key))).base64EncodedString() }
}

/// Paths as the disk has them: "~", "..", links and case never make one folder pass for another.
enum Paths {
    static var home: String { NSHomeDirectoryForUser(NSUserName()) ?? NSHomeDirectory() }

    static func full(_ p: String) -> String {
        var s = p.trimmingCharacters(in: .newlines)
        if s == "~" || s.hasPrefix("~/") { s = home + s.dropFirst() } else if !s.hasPrefix("/") { s = home + "/" + s }
        return plain(URL(fileURLWithPath: s).standardizedFileURL.path)
    }

    /// The system takes other spellings for the same place ("/.nofollow/Users/…", "/.resolve/1/Users/…",
    /// "/.vol/<disk>/<number>", "/System/Volumes/Data/Users/…"), and `realpath` leaves them as they are.
    static func plain(_ p: String) -> String {
        var s = p
        while true {
            let l = s.lowercased(), was = s
            if l.hasPrefix("/.nofollow/") { s = String(s.dropFirst(10)) } else if l.hasPrefix("/.resolve/") {
                s = "/" + s.dropFirst(10).drop { $0 != "/" }.drop { $0 == "/" }
            } else if l.hasPrefix("/.vol/") || l == "/system/volumes/data" || l.hasPrefix("/system/volumes/data/") {
                // As far down as something is there: a new file's folder is, the file is not.
                var at = s, rest: [String] = []
                while at.count > 1, at != "/" {
                    if let f = named(at) { s = ([f == "/" && !rest.isEmpty ? "" : f] + rest).joined(separator: "/"); break }
                    rest.insert((at as NSString).lastPathComponent, at: 0)
                    at = (at as NSString).deletingLastPathComponent
                }
            }
            if s == was { return s }
        }
    }

    /// What the disk calls what is there. (Asked without opening it, which could make macOS ask the person.)
    private static func named(_ p: String) -> String? {
        var want = attrlist()
        want.bitmapcount = u_short(ATTR_BIT_MAP_COUNT)
        want.commonattr = attrgroup_t(ATTR_CMN_FULLPATH)
        var b = [UInt8](repeating: 0, count: 12 + Int(MAXPATHLEN) * 4)
        guard getattrlist(p, &want, &b, b.count, UInt32(FSOPT_NOFOLLOW)) == 0 else { return nil }
        // Its length, then where the name is (counted from there) and how long.
        return b.withUnsafeBytes { r in String(cString: r.baseAddress!.advanced(by: 4 + Int(r.loadUnaligned(fromByteOffset: 4, as: Int32.self))).assumingMemoryBound(to: CChar.self)) }.nilIfBlank
    }

    /// Where it really is. Of something not there yet, the part that is there, with the rest after it.
    static func real(_ p: String) -> String {
        var at = full(p)
        var rest: [String] = []
        while true {
            if let r = realpath(at, nil) {
                defer { free(r) }
                let s = String(cString: r), p = plain(s)
                let whole = ([p == "/" && !rest.isEmpty ? "" : p] + rest).joined(separator: "/")
                // A link led to another spelling: what that names may be reached by a link again.
                return p == s || rest.count > 64 ? whole : real(whole)
            }
            // A link that leads nowhere yet: what it names is what would be written.
            if let to = try? FileManager.default.destinationOfSymbolicLink(atPath: at) {
                let next = to.hasPrefix("/") ? to : (at as NSString).deletingLastPathComponent + "/" + to
                if rest.count > 64 || next == at { return at }
                return real(([next] + rest).joined(separator: "/"))
            }
            if at == "/" || at.isEmpty { return "/" + rest.joined(separator: "/") }
            rest.insert((at as NSString).lastPathComponent, at: 0)
            at = (at as NSString).deletingLastPathComponent
        }
    }

    /// Both as `real` gives them. The Mac's disk doesn't tell upper from lower case.
    static func inside(_ p: String, _ folders: [String]) -> Bool {
        let s = p.lowercased().precomposedStringWithCanonicalMapping
        return folders.contains { f in
            let b = f.lowercased().precomposedStringWithCanonicalMapping
            return !b.isEmpty && b != "/" && (s == b || s.hasPrefix(b.hasSuffix("/") ? b : b + "/"))
        }
    }

    /// As shown to a person.
    static func short(_ p: String) -> String { p == home ? "~" : p.hasPrefix(home + "/") ? "~" + p.dropFirst(home.count) : p }
}
