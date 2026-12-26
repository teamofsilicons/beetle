import Foundation

/// Every address on the web the iPhone and the Mac app know. No other file spells one out.
///
/// Each can be another one without a new build. What wins, in this order: `--beetle-backend-url <url>` when the app is
/// started, `SILICON_BEETLE_BACKEND_URL` in its environment, the saved setting `beetle-backend-url` (an organisation's
/// managed settings, or `defaults write com.teamofsilicons.beetle beetle-backend-url <url>` on a Mac), and what is
/// written here. Only https, or a Beetle on this computer; anything else counts as not said.
enum Endpoints {
    private static let company = "teamofsilicons.com"

    /// Beetle's server: all the app asks for, with the sign-in. Never shown to a person.
    static var backend: String { said("beetle-backend-url") ?? usualBackend }
    /// Beetle's pages: what a person opens in a browser, and the viewer and the Home the app shows inside itself.
    static var page: String { said("beetle-url") ?? pages(of: backend) }
    /// Draws the picture of whoever has set none (Models.swift).
    static var iris: String { said("iris-url") ?? "https://iris.\(company)" }

    static let live = "https://backend.beetle.\(company)"
    #if DEBUG && os(iOS)
    static let usualBackend = "http://localhost:4770"
    #else
    static let usualBackend = live
    #endif
    /// Beetle's one address before its server had its own. Nothing is asked of it: what was kept on this device then,
    /// the sign-in and unsent words, has it in its name (SignIn, Owner).
    static let before = "https://beetle.\(company)"

    // ---------- the other apps' ----------

    private static let services = ["briefcase", "write", "calc", "dm", "ring"]

    /// Which of the Silicon services has this host, or nil.
    static func service(_ host: String) -> String? {
        let h = host.lowercased()
        if servers.contains(h) { return "briefcase" }
        return services.first { h == self.host(said("\($0)-url") ?? "https://\($0).\(company)") }
    }

    /// Briefcase's server, whose links to public files are in messages; those from before it was `backend.` too.
    static func briefcaseServer(_ host: String) -> Bool { servers.contains(host.lowercased()) }
    private static var servers: [String] { [host(said("briefcase-backend-url") ?? "https://backend.briefcase.\(company)"), "api.briefcase.\(company)"] }

    /// The names before the company's in one of its hosts, or nil for anybody else's.
    static func ours(_ host: String) -> [String]? {
        let h = host.lowercased()
        return h.hasSuffix("." + company) ? h.dropLast(company.count + 1).split(separator: ".").map(String.init) : nil
    }

    // ---------- what is said ----------

    /// Where the app and its extensions agree on it: only the app is told anything when it starts.
    static let shared = "addresses"
    static func share(in d: UserDefaults) {
        var told: [String: String] = [:]
        for name in ["beetle-backend-url", "beetle-url", "iris-url"] { if let u = said(name) { told[name] = u } }
        if told.isEmpty { d.removeObject(forKey: shared) } else { d.set(told, forKey: shared) }
    }

    private static let started: [String: String] = {
        var out: [String: String] = [:]
        for (k, v) in ProcessInfo.processInfo.environment where k.hasPrefix("SILICON_") && k.hasSuffix("_URL") {
            out[k.dropFirst("SILICON_".count).lowercased().replacingOccurrences(of: "_", with: "-")] = v
        }
        let words = ProcessInfo.processInfo.arguments
        for (i, w) in words.enumerated() where w.hasPrefix("-") && w.contains("-url") {
            let parts = w.drop { $0 == "-" }.split(separator: "=", maxSplits: 1).map(String.init)
            if parts.count == 2 { out[parts[0]] = parts[1] } else if i + 1 < words.count, let name = parts.first { out[name] = words[i + 1] }
        }
        return out
    }()

    private static func said(_ name: String) -> String? {
        let d = UserDefaults.standard
        let kept = [d.dictionary(forKey: "com.apple.configuration.managed")?[name] as? String, d.string(forKey: name),
                    isExtension ? UserDefaults(suiteName: Config.group)?.dictionary(forKey: shared)?[name] as? String : nil]
        return ([started[name]] + kept).lazy.compactMap { $0.flatMap(checked) }.first
    }
    private static let isExtension = Bundle.main.bundlePath.hasSuffix(".appex")

    /// An address as it is kept: a scheme, a host and a port, and nothing after them.
    static func checked(_ said: String) -> String? {
        guard let u = URLComponents(string: said.trimmingCharacters(in: .whitespaces)), let scheme = u.scheme?.lowercased(), let host = u.host?.lowercased(), !host.isEmpty,
              u.user == nil, u.password == nil, u.query == nil, u.fragment == nil, u.path.isEmpty || u.path == "/" else { return nil }
        guard scheme == "https" || (scheme == "http" && here(host)) else { return nil }
        return "\(scheme)://\(host)" + (u.port.map { ":\($0)" } ?? "")
    }
    private static func here(_ host: String) -> Bool { ["localhost", "127.0.0.1", "[::1]", "::1"].contains(host) || host.hasSuffix(".localhost") }

    /// A server is at "backend." before its pages' name; a Beetle on this computer has them on the port after its server's
    /// (tools/dev/run.mjs).
    static func pages(of server: String) -> String {
        guard var u = URLComponents(string: server), let host = u.host else { return server }
        if host.hasPrefix("backend.") { u.host = String(host.dropFirst("backend.".count)) } else if here(host), let port = u.port { u.port = port + 1 }
        return u.string ?? server
    }

    private static func host(_ url: String) -> String { URLComponents(string: url)?.host?.lowercased() ?? "" }
}
