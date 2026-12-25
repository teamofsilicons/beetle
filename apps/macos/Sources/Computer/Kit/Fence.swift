import Foundation

/// What no command may do here, whoever was allowed to run it. The Mac's own sandbox keeps to it, for
/// the command and everything it starts, so nothing depends on what the words of a command look like.
///
/// Always: Beetle's sign-in, settings, chats and logs can't be read or changed, nothing runs as an
/// administrator, and nothing gets out of the fence by having another app or the system run it.
/// With folders: writing anywhere else is refused, and so is reading what browsers and password managers keep.
struct Fence: Sendable {
    /// Beetle's own places on this Mac.
    var closed: [String]
    /// What in them a command has to read all the same (the files its shell starts with). Never written.
    var opened: [String] = []
    /// Only here may be written; nil: anywhere but `closed`.
    var folders: [String]?
    /// With folders a command runs without a tap, so what no work needs to read is closed to it too:
    /// what browsers and password managers keep. (`~/.ssh` and the like stay readable: git needs them.)
    var personal: [String] = Fence.personal
    /// A place of its own for temporary files and caches, always writable.
    var work: String
    var mayAutomate = false
    /// A secret of this one command's. Its fence refuses a service of this name, which changes nothing
    /// for it, but tells it and everything that comes of it from all else on this Mac (`Proc.bears`):
    /// a fence is never left, whatever a process does to be forgotten.
    var mark = UUID().uuidString

    static let runner = "/usr/bin/sandbox-exec"

    var profile: String {
        var p = ["(version 1)", "(allow default)"]
        // `ps` and `top` are run by the system as root, which the fence would refuse: they only look.
        p.append("(allow process-exec (literal \"/bin/ps\") (literal \"/usr/bin/top\") (with no-sandbox))")
        // An administrator's rights, a job for launchd, another app told to do it: the ways out.
        p.append("(deny authorization-right-obtain)")
        p.append("(deny job-creation)")
        // Beetle, and what waits beside it, can't be ended or frozen by what they are there to end.
        p.append("(deny signal)")
        p.append("(allow signal (target same-sandbox))")
        p.append("(deny mach-lookup (global-name \(Self.quoted(Proc.markName(mark)))))")
        // What the person copied, a password perhaps, is for the clipboard part, which looks at how it is marked.
        p.append("(deny mach-lookup (global-name-prefix \"com.apple.pasteboard\") (global-name-prefix \"com.apple.pboard\"))")
        if !mayAutomate { p.append("(deny lsopen)"); p.append("(deny appleevent-send)") }
        let agents = [Paths.home + "/Library/LaunchAgents", "/Library/LaunchAgents", "/Library/LaunchDaemons"]
        // The Keychain's files are read by anything that uses it (git, codesign), and each entry asks the
        // person before another app than its own gets it. Changing or deleting entries is refused.
        let kept = agents + [Paths.home + "/Library/Keychains"]
        p.append("(deny file-write* \(Self.list(kept)))")
        p.append("(deny network-outbound \(Self.sockets(["/private/tmp/tmux-\(getuid())"])))")
        if let folders {
            p.append("(deny file-write*)")
            p.append("(allow file-write* \(Self.list(folders + [work])) (subpath \"/dev\"))")
            // A container could write anywhere for it.
            p.append("(deny network-outbound \(Self.sockets(["/private/var/run/docker.sock", Paths.home + "/.docker/run", Paths.home + "/.orbstack/run", Paths.home + "/.colima"])))")
            p.append("(deny file-write* \(Self.list(kept)))")
        }
        // Last, so nothing above opens it again.
        let closed = folders == nil ? closed : closed + personal
        p.append("(deny file-read* file-write* \(Self.list(closed)))")
        if !opened.isEmpty { p.append("(allow file-read* \(Self.list(opened)))"); p.append("(deny file-write* \(Self.list(opened)))") }
        // Nor is a folder they are in moved away, which would have them under another path.
        p.append("(deny file-write-unlink \(Self.above(closed + opened).map { "(literal \(Self.quoted($0)))" }.joined(separator: " ")))")
        return p.joined(separator: "\n")
    }

    /// Apps that run commands for whoever tells them to, open whatever they are given, or press keys for others.
    /// One of them told by a script would be the terminal, outside the fence.
    static let runners = ["com.apple.Terminal", "com.googlecode.iterm2", "dev.warp.Warp-Stable", "com.mitchellh.ghostty", "net.kovidgoyal.kitty", "org.alacritty", "com.github.wez.wezterm", "co.zeit.hyper", "org.tabby",
                          "com.apple.ScriptEditor2", "com.apple.Automator", "com.apple.dt.Xcode", "com.apple.shortcuts", "com.apple.shortcuts.events", "com.apple.finder", "com.apple.systemevents"]
    /// Where permissions and passwords are.
    static let keepers = ["com.apple.systempreferences", "com.apple.keychainaccess", "com.apple.Passwords"]

    /// The same for one tool that talks to other apps (`osascript`, `shortcuts`).
    /// - `commands`: it may start others. Only where commands are free: elsewhere the person says yes to each.
    /// - `opens`: it may have the system open an app or a file. A script could have it open what it wrote itself.
    func profile(tool: String, commands: Bool, opens: Bool, but own: String?) -> String {
        var p = [profile]
        let shut = Self.runners + Self.keepers + [own ?? ""].filter { !$0.isEmpty }
        p.append("(deny appleevent-send \(shut.map { "(appleevent-destination \(Self.quoted($0)))" }.joined(separator: " ")))")
        if !opens { p.append("(deny lsopen)") }
        if !commands { p.append("(deny process-exec)"); p.append("(allow process-exec (literal \(Self.quoted(tool))))") }
        return p.joined(separator: "\n")
    }

    static func quoted(_ s: String) -> String { "\"" + s.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") + "\"" }
    private static func list(_ paths: [String]) -> String { paths.map { "(subpath \(quoted(Paths.real($0))))" }.joined(separator: " ") }
    /// Every folder these are in, up to the top.
    static func above(_ paths: [String]) -> [String] {
        var out = Set<String>(["/"])
        for p in paths { var d = (Paths.real(p) as NSString).deletingLastPathComponent; while d.count > 1, out.insert(d).inserted { d = (d as NSString).deletingLastPathComponent } }
        return out.sorted()
    }
    private static func sockets(_ paths: [String]) -> String { paths.map { "(remote unix-socket (subpath \(quoted($0))))" }.joined(separator: " ") }

    /// What browsers keep of a person (history, cookies, saved passwords) and the common password managers.
    /// Folders only: an SSH agent's socket in one of them still answers, and asks the person itself.
    static let personal: [String] = {
        let lib = Paths.home + "/Library"
        let browsers = ["Google/Chrome", "Google/Chrome Beta", "Google/Chrome Dev", "Google/Chrome Canary", "Chromium", "Arc", "Dia", "BraveSoftware", "Microsoft Edge", "Microsoft Edge Beta", "Microsoft Edge Dev", "Microsoft Edge Canary",
                        "Firefox", "LibreWolf", "Waterfox", "zen", "TorBrowser-Data", "Vivaldi", "com.operasoftware.Opera", "com.operasoftware.OperaGX", "Orion", "DuckDuckGo", "Comet", "com.openai.atlas"]
        let managers = ["1Password", "Bitwarden", "Bitwarden CLI", "KeePassXC", "KeePassXC-Browser", "Dashlane", "LastPass", "Enpass", "NordPass", "Proton Pass", "Strongbox"]
        let sandboxed = ["com.apple.Safari", "com.apple.Passwords", "com.duckduckgo.mobile.ios", "com.1password.1password", "com.1password.safari", "com.agilebits.onepassword7", "com.bitwarden.desktop", "com.markmcguill.strongbox.mac", "in.sinew.Enpass-Desktop"]
        let groups = ["group.com.apple.Safari.SandboxBroker", "2BUA8C4S2C.com.1password", "2BUA8C4S2C.com.agilebits", "LTZ2PFU5D6.com.bitwarden.desktop"]
        return (browsers + managers).flatMap { ["\(lib)/Application Support/\($0)", "\(lib)/Caches/\($0)"] }
            + sandboxed.map { "\(lib)/Containers/\($0)" } + groups.map { "\(lib)/Group Containers/\($0)" }
            + ["Safari", "Cookies", "WebKit/com.apple.Safari", "Caches/com.apple.Safari", "HTTPStorages/com.apple.Safari"].map { "\(lib)/\($0)" }
    }()

    /// Where Beetle keeps things: what is closed to every command.
    static func beetle(bundle: String, ids: [String], more: [String]) -> [String] {
        let lib = Paths.home + "/Library"
        return more + [bundle] + ids.flatMap { id in
            ["\(lib)/Caches/\(id)", "\(lib)/HTTPStorages/\(id)", "\(lib)/HTTPStorages/\(id).binarycookies", "\(lib)/Cookies/\(id).binarycookies", "\(lib)/WebKit/\(id)",
             "\(lib)/Preferences/\(id).plist", "\(lib)/Containers/\(id)", "\(lib)/Application Scripts/\(id)", "\(lib)/Saved Application State/\(id).savedState", "\(lib)/Group Containers/\(id)"]
        }
    }
}

/// The variables a command starts with. One whose name or value looks like a key, a token or a
/// password is left out unless the person listed its name, also when their shell's own files set it.
enum Vars {
    static let words = ["TOKEN", "SECRET", "PASSWORD", "PASSWD", "PASSPHRASE", "PASSCODE", "APIKEY", "API_KEY", "ACCESS_KEY", "PRIVATE_KEY", "SIGNING_KEY", "ENCRYPTION_KEY", "CREDENTIAL", "COOKIE", "BEARER", "_AUTH"]
    static let ends = ["_KEY", "_PAT", "_PASS", "_PWD", "_CREDS", "_DSN"]
    static let values = ["sk-", "sk_live_", "sk_test_", "rk_live_", "ghp_", "gho_", "ghs_", "ghu_", "github_pat_", "glpat-", "xoxb-", "xoxp-", "xoxa-", "xapp-", "AKIA", "ASIA", "AIza", "ya29.", "npm_", "pypi-", "hf_", "dop_v1_", "eyJ", "-----BEGIN"]

    static func secret(_ name: String, _ value: String) -> Bool {
        let n = name.uppercased()
        if n == "SSH_AUTH_SOCK" || n == "PWD" || n == "OLDPWD" { return false }
        if words.contains(where: n.contains) || ends.contains(where: n.hasSuffix) { return true }
        if values.contains(where: value.hasPrefix) { return true }
        // An address with a password in it.
        return value.range(of: #"^[a-zA-Z][a-zA-Z0-9+.-]*://[^/@\s:]*:[^/@\s]+@"#, options: .regularExpression) != nil
    }

    static func clean(_ env: [String: String], passing: [String]) -> [String: String] {
        env.filter { k, v in passing.contains(k) || !(secret(k, v) || k.hasPrefix("DYLD_") || k.hasPrefix("BEETLE_") || k == "XPC_SERVICE_NAME" || k == "XPC_FLAGS" || k == "__CFBundleIdentifier") }
    }
}

/// The person's own shell, started as in Terminal, with the secrets its files set taken out again.
struct LoginShell: Sendable {
    var path: String
    var name: String { (path as NSString).lastPathComponent }

    /// The person's, or the one asked for if this Mac lists it as a shell.
    static func of(_ wanted: String? = nil) -> LoginShell {
        let mine = getpwuid(getuid()).flatMap { $0.pointee.pw_shell }.map { String(cString: $0) } ?? "/bin/zsh"
        guard let w = wanted?.trimmingCharacters(in: .whitespaces), !w.isEmpty else { return LoginShell(path: mine) }
        let known = ((try? String(contentsOfFile: "/etc/shells", encoding: .utf8)) ?? "").split(separator: "\n").map(String.init).filter { $0.hasPrefix("/") } + [mine]
        return LoginShell(path: known.first { $0 == w || ($0 as NSString).lastPathComponent == w } ?? mine)
    }

    /// Files the shell reads first: they read the person's own, then take the secrets out. In a folder
    /// commands can read and not change.
    static func write(to dir: URL) throws {
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let names = (Vars.words.map { "*\($0)*" } + Vars.ends.map { "*\($0)" }).joined(separator: "|")
        let vals = Vars.values.map { "\($0.replacingOccurrences(of: "-----BEGIN", with: "[-]----BEGIN"))*" }.joined(separator: "|")
        let zshVals = Vars.values.map { "'\($0)'*" }.joined(separator: "|")
        let own = "${__beetle_home:-$HOME}"
        // zsh reads four files from ZDOTDIR. Each hands over to the person's own of the same name.
        for f in [".zshenv", ".zprofile", ".zshrc", ".zlogin"] {
            var t = "# Beetle: the person's own \(f), then the secrets it set taken out of what commands are given.\n"
            if f == ".zshenv" { t += "typeset -g __beetle_dir=\"$ZDOTDIR\" __beetle_home=\"${BEETLE_HOME_DIR:-$HOME}\"\n" }
            t += "ZDOTDIR=\"\(own)\"\n[[ -r \"\(own)/\(f)\" ]] && source \"\(own)/\(f)\"\n"
            // Theirs may name another folder for the rest of them.
            t += "[[ -n \"$ZDOTDIR\" ]] && __beetle_home=\"$ZDOTDIR\"\n"
            if f == ".zshrc" { t += "[[ -n \"$BEETLE_HISTFILE\" ]] && HISTFILE=\"$BEETLE_HISTFILE\"\n" }
            if f == ".zshenv" {
                t += """
                __beetle_clean() {
                  local k v
                  for k in ${(k)parameters[(R)*export*]}; do
                    [[ " $BEETLE_PASS " == *" $k "* || $k == (SSH_AUTH_SOCK|PWD|OLDPWD|BEETLE_PASS) ]] && continue
                    v="${(P)k}"
                    if [[ ${k:u} == (\(names)) || $v == (\(zshVals)) || $v == [a-zA-Z]*://*:*@* ]]; then unset $k; fi
                  done
                }

                """
            }
            t += "__beetle_clean 2>/dev/null\n"
            // A login shell reads .zlogin last, also for one command: from then on it is all theirs.
            t += f == ".zlogin" ? "unset BEETLE_PASS BEETLE_HOME_DIR BEETLE_HISTFILE __beetle_dir __beetle_home\nunfunction __beetle_clean 2>/dev/null\n" : "ZDOTDIR=\"$__beetle_dir\"\n"
            try t.write(to: dir.appendingPathComponent(f), atomically: true, encoding: .utf8)
        }
        let bash = """
        # Beetle: as a login shell starts, then the secrets taken out of what commands are given.
        [ -r /etc/profile ] && . /etc/profile
        for __f in "$HOME/.bash_profile" "$HOME/.bash_login" "$HOME/.profile"; do [ -r "$__f" ] && { . "$__f"; break; }; done
        for __k in $(compgen -e); do
          case " $BEETLE_PASS " in *" $__k "*) continue;; esac
          case "$__k" in SSH_AUTH_SOCK|PWD|OLDPWD|BEETLE_PASS) continue;; esac
          __u=$(printf %s "$__k" | tr a-z A-Z)
          case "$__u" in \(names)) unset "$__k"; continue;; esac
          case "${!__k}" in \(vals)|[a-zA-Z]*://*:*@*) unset "$__k";; esac
        done
        unset __f __k __u BEETLE_PASS

        """
        try bash.write(to: dir.appendingPathComponent("bashrc"), atomically: true, encoding: .utf8)
        let fish = """
        # Beetle: the secrets taken out of what commands are given.
        for k in (set -nx)
          contains -- $k (string split ' ' -- "$BEETLE_PASS") SSH_AUTH_SOCK PWD OLDPWD BEETLE_PASS; and continue
          set -l u (string upper -- $k)
          if string match -qr '(\((Vars.words + Vars.ends.map { $0 + "$" }).joined(separator: "|")))' -- $u; or string match -qr '^(\(Vars.values.map { NSRegularExpression.escapedPattern(for: $0) }.joined(separator: "|"))|[a-zA-Z][^ ]*://[^ ]*:[^ ]*@)' -- "$$k"
            set -e $k
          end
        end
        set -e BEETLE_PASS

        """
        try fish.write(to: dir.appendingPathComponent("clean.fish"), atomically: true, encoding: .utf8)
    }

    /// What to start: a shell to type into, or one command.
    func arguments(_ command: String?, files dir: String) -> [String] {
        switch name {
        case "bash":
            return command.map { [path, "-c", ". \(Self.sh(dir + "/bashrc")); eval \(Self.sh($0))"] } ?? [path, "--init-file", dir + "/bashrc", "-i"]
        case "fish":
            return [path, "-l", "-C", "source \(Self.sh(dir + "/clean.fish"))"] + (command.map { ["-c", $0] } ?? ["-i"])
        case "zsh": return command.map { [path, "-l", "-c", $0] } ?? [path, "-l", "-i"]
        default: return command.map { [path, "-l", "-c", $0] } ?? [path, "-l", "-i"]
        }
    }

    func variables(_ base: [String: String], passing: [String], files dir: String, work: String, id: String, pty: Bool) -> [String: String] {
        var env = Vars.clean(base, passing: passing)
        env["HOME"] = Paths.home
        env["USER"] = NSUserName(); env["LOGNAME"] = NSUserName()
        env["SHELL"] = path
        env["PATH"] = env["PATH"] ?? "/usr/bin:/bin:/usr/sbin:/sbin"
        env["LANG"] = env["LANG"] ?? "\(Locale.current.identifier.split(separator: "@").first ?? "en_US").UTF-8"
        env["TMPDIR"] = work + "/tmp/"
        env["TMUX_TMPDIR"] = work + "/tmp"
        env["TERM"] = pty ? "xterm-256color" : "dumb"
        if pty { env["COLORTERM"] = "truecolor"; env["TERM_PROGRAM"] = "Beetle" }
        if name == "zsh" { env["ZDOTDIR"] = dir; env["BEETLE_HOME_DIR"] = base["ZDOTDIR"] ?? Paths.home }
        env["BEETLE_PASS"] = passing.joined(separator: " ")
        env["BEETLE_JOB"] = id
        // What a silicon typed does not end up among the person's own last commands.
        env[name == "zsh" ? "BEETLE_HISTFILE" : "HISTFILE"] = work + "/history"
        return env
    }

    /// Caches most tools keep in the home folder, moved to where a command kept to its folders may write.
    static func caches(_ work: String) -> [String: String] {
        ["XDG_CACHE_HOME": work + "/cache", "npm_config_cache": work + "/cache/npm", "YARN_CACHE_FOLDER": work + "/cache/yarn", "PIP_CACHE_DIR": work + "/cache/pip", "UV_CACHE_DIR": work + "/cache/uv",
         "GOCACHE": work + "/cache/go", "GOMODCACHE": work + "/cache/gomod", "CCACHE_DIR": work + "/cache/ccache", "CLANG_MODULE_CACHE_PATH": work + "/cache/clang", "BUNDLE_USER_CACHE": work + "/cache/bundle"]
    }

    static func sh(_ s: String) -> String { "'" + s.replacingOccurrences(of: "'", with: "'\\''") + "'" }
}
