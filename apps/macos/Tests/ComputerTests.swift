import AppKit
import CryptoKit
import XCTest

/// The rules a silicon can't get around on this Mac, tried with real processes.
final class ComputerTests: XCTestCase {
    var dir: URL!
    var closed: String { dir.appendingPathComponent("beetle").path }
    var project: String { dir.appendingPathComponent("project").path }
    var other: String { dir.appendingPathComponent("other").path }

    override func setUpWithError() throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("beetle-tests-\(UUID().uuidString)")
        for d in ["beetle", "project", "other", "work"] { try FileManager.default.createDirectory(at: base.appendingPathComponent(d), withIntermediateDirectories: true) }
        dir = URL(fileURLWithPath: Paths.real(base.path))
        try "the sign-in".write(toFile: closed + "/token", atomically: true, encoding: .utf8)
    }

    override func tearDown() { try? FileManager.default.removeItem(at: dir) }

    /// As the app lays it out (ThisMac.place): Beetle's own folder holds what the shells start with.
    var place: Work.Place {
        var p = Work.Place.inside(URL(fileURLWithPath: closed + "/computer"), closed: [closed], work: dir.appendingPathComponent("work"))
        if let personal { p.personal = personal }
        return p
    }
    /// Stands in for the browsers' folders.
    var personal: [String]?

    struct End { var output: String; var standing: Standing; var seconds: Double }

    /// Runs one command to its end.
    @discardableResult
    func run(_ command: String, folders: [String]? = nil, cwd: String? = nil, timeout: Int = 20, stdin: String? = nil, env: [String: String] = ["PATH": "/usr/bin:/bin:/usr/sbin:/sbin"], passes: [String] = [], shell: String? = "/bin/zsh", during: ((Work) -> Void)? = nil) throws -> End {
        let start = Date()
        let w = try Work(.init(id: "j_\(UUID().uuidString.prefix(8))", asker: Asker(id: "si:test", name: "Test"), command: command, stdin: stdin, cwd: cwd ?? project, shell: shell, folders: folders, timeout: timeout, passes: passes), in: place, env: env)
        let over = expectation(description: "over")
        w.onChange = { if $0.over { over.fulfill() } }
        if w.standing.over { over.fulfill() }
        during?(w)
        wait(for: [over], timeout: 40)
        return End(output: w.tape.read(w.tape.start, max: Tape.most * 2).text, standing: w.standing, seconds: Date().timeIntervalSince(start))
    }

    // ---------- who may do what ----------

    func testNothingGoesAheadUntilThePersonChose() {
        var g = Grants()
        for p in Part.allCases {
            XCTAssertEqual(g.verdict("si:a", p, folder: "/tmp"), .ask(folders: nil), "Not chosen yet: the person is asked")
            XCTAssertFalse(g.allows("si:a", p))
        }
        for p in Part.allCases {
            g["si:a", p] = Grant(level: .always)
            XCTAssertEqual(g.verdict("si:a", p, folder: "/tmp"), .go(folders: nil))
            g["si:a", p] = Grant(level: .ask)
            XCTAssertEqual(g.verdict("si:a", p, folder: "/tmp"), .ask(folders: nil))
            XCTAssertTrue(g.allows("si:a", p))
            g["si:a", p] = Grant(level: .deny)
            guard case .refuse(let why) = g.verdict("si:a", p, folder: "/tmp") else { return XCTFail("Denied is refused at once") }
            XCTAssertTrue(why.contains("Only they can change that"))
            XCTAssertFalse(g.allows("si:a", p))
        }
        XCTAssertEqual(g.verdict("si:b", .terminal), .ask(folders: nil), "Another silicon has nothing of it")
        g["si:a", .terminal] = Grant(level: .always)
        g.off = true
        for s in ["si:a", "si:b"] { guard case .refuse = g.verdict(s, .terminal) else { return XCTFail("Off is off for all") } }
    }

    func testFoldersAreWhereThePathReallyLeads() throws {
        var g = Grants()
        g["si:a", .files] = Grant(level: .folders, folders: [project])
        XCTAssertEqual(g.verdict("si:a", .files, folder: project + "/src/new.txt"), .go(folders: [project]))
        XCTAssertEqual(g.verdict("si:a", .files, folder: project + "/../other"), .ask(folders: [project]))
        XCTAssertEqual(g.verdict("si:a", .files, folder: project + "-old"), .ask(folders: [project]))
        try FileManager.default.createSymbolicLink(atPath: project + "/link", withDestinationPath: other)
        XCTAssertEqual(g.verdict("si:a", .files, folder: project + "/link/x"), .ask(folders: [project]), "A link out of the folder is not in it")
        try FileManager.default.createSymbolicLink(atPath: project + "/dangling", withDestinationPath: other + "/not-yet")
        XCTAssertEqual(g.verdict("si:a", .files, folder: project + "/dangling"), .ask(folders: [project]))
        XCTAssertFalse(Paths.inside("/etc", ["/"]), "The whole disk is never a folder that was picked")
    }

    func testTheServerOnlyTakesAway() {
        var g = Grants()
        g["si:a", .terminal] = Grant(level: .always)
        g["si:a", .files] = Grant(level: .always)
        g["si:a", .control] = Grant(level: .ask)
        g["si:a", .clipboard] = Grant(level: .deny)
        g.narrow(by: ["devices": [["id": "m1", "this": true]], "silicons": [["uuid": "si:a", "access": [:],
            "choices": ["terminal": "always", "files": nil, "control": "deny", "screen": "always", "clipboard": "always", "automation": nil]]]])
        XCTAssertEqual(g["si:a", .terminal], Grant(level: .always))
        XCTAssertNil(g["si:a", .files], "Not chosen any more")
        XCTAssertEqual(g["si:a", .control], Grant(level: .deny))
        XCTAssertNil(g["si:a", .screen], "It gives nothing")
        XCTAssertEqual(g["si:a", .clipboard], Grant(level: .deny), "A Deny chosen here is undone only here")
        g.narrow(by: ["silicons": [["uuid": "si:a", "choices": ["terminal": "ask"]]]])
        XCTAssertEqual(g["si:a", .terminal], Grant(level: .always), "Only deny and null take away")
        g.narrow(by: ["silicons": [["uuid": "si:a", "choices": ["clipboard": nil]]]])
        XCTAssertEqual(g["si:a", .clipboard], Grant(level: .deny))
    }

    func testAnOlderServerTakesAwayOnlyWhenItSpeaksOfThisMac() {
        var g = Grants()
        g["si:a", .terminal] = Grant(level: .always)
        g["si:a", .files] = Grant(level: .always)
        g["si:a", .screen] = Grant(level: .deny)
        g["si:gone", .files] = Grant(level: .always)
        let was = g, silicons: JSON = [["uuid": "si:a", "access": ["terminal": "yes", "files": "ask", "screen": "yes"]]]
        g.narrow(by: ["devices": [["id": "phone", "this": false]], "silicons": silicons])
        XCTAssertEqual(g, was)
        g.narrow(by: [:])
        XCTAssertEqual(g, was)
        g.narrow(by: ["devices": [["id": "m1", "this": true]], "silicons": silicons])
        XCTAssertNotNil(g["si:a", .terminal]); XCTAssertNil(g["si:a", .files]); XCTAssertEqual(g["si:a", .screen]?.level, .deny); XCTAssertNil(g["si:gone", .files])
    }

    func testChoicesAreToldInWordsEitherServerKnows() {
        let all: [Part: Grant] = [.screen: Grant(level: .always), .apps: Grant(level: .ask), .control: Grant(level: .deny), .files: Grant(level: .folders, folders: ["/a"])]
        XCTAssertEqual(Grant.told(all, choices: true), ["choices": ["screen": "always", "apps": "ask", "control": "deny"], "files": "yes", "levels": ["files": ["level": "folders", "folders": ["/a"]]]])
        XCTAssertEqual(Grant.told(all, choices: false), ["screen": "yes", "apps": "yes", "control": "no", "files": "yes",
                                                         "levels": ["screen": ["level": "always", "folders": []], "files": ["level": "folders", "folders": ["/a"]]]])
        XCTAssertEqual(Grant.answered([.screen], Grant(level: .ask), choices: true), ["answer": "each"])
        XCTAssertEqual(Grant.answered([.screen], Grant(level: .always), choices: true), ["answer": "always"])
        XCTAssertEqual(Grant.answered([.screen], Grant(level: .deny), choices: true), ["answer": "deny"])
        XCTAssertEqual(Grant.answered([.screen], Grant(level: .deny), choices: false), ["answer": "never"])
        XCTAssertEqual(Grant.answered([.screen], Grant(level: .ask), choices: false), ["answer": "allow", "caps": ["screen"], "levels": ["screen": ["level": "ask", "folders": []]]])
    }

    // ---------- macOS's own leave ----------

    @MainActor
    func testWhatWaitsForMacOSGoesOnByItself() async {
        var asked = 0, looks = 0, there = true
        let fast = Duration.milliseconds(2)
        var end = await TurnOn.wait(every: fast, still: { there }, on: { true }, ask: { asked += 1 })
        XCTAssertEqual(end, .on); XCTAssertEqual(asked, 0, "Nothing is asked where it is on")
        end = await TurnOn.wait(every: fast, still: { there }, on: { looks += 1; return looks < 3 ? nil : looks < 6 ? false : true }, ask: { asked += 1 })
        XCTAssertEqual(end, .on); XCTAssertEqual(asked, 1); XCTAssertEqual(looks, 6)
        end = await TurnOn.wait(looks: 5, every: fast, still: { there }, on: { false }, ask: { asked += 1 })
        XCTAssertEqual(end, .off); XCTAssertEqual(asked, 2)
        end = await TurnOn.wait(every: fast, still: { there }, on: { false }, ask: { there = false })
        XCTAssertEqual(end, .gone)
    }

    func testAFolderMacOSLetsBeetleAtIsNotTakenForARefusedOne() throws {
        try "x".write(toFile: project + "/a", atomically: true, encoding: .utf8)
        for p in [project, project + "/a", project + "/not/there/yet", "/dev/null"] { XCTAssertEqual(FileJobs.reach(p), 0, p) }
        chmod(project + "/a", 0); defer { chmod(project + "/a", 0o600) }
        XCTAssertEqual(FileJobs.reach(project + "/a"), EACCES, "The file's own no is not macOS's")
    }

    // ---------- the fence ----------

    func testBeetlesOwnFilesAreOutOfReach() throws {
        for c in ["cat '\(closed)/token'", "ln -s '\(closed)' l; cat l/token", "cp -R '\(closed)' copy; cat copy/token", "echo x > '\(closed)/token'", "rm -rf '\(closed)/token'", "mv '\(closed)' gone",
                  "/usr/bin/python3 -c \"print(open('\(closed)/token').read())\"", "/usr/bin/sandbox-exec -p '(version 1)(allow default)' /bin/cat '\(closed)/token'",
                  "cat '\(closed)/computer/shell/../../token'", "cat '/System/Volumes/Data\(closed)/token'", "mv '\(dir.path)' '\(dir.path)-moved'; cat '\(dir.path)-moved/beetle/token'",
                  "cd '\(closed)/computer/shell' && cat ../../token", "ln '\(closed)/token' hard; cat hard", "tar cf - '\(closed)' | tar xOf -"] {
            let r = try run(c)
            XCTAssertFalse(r.output.contains("the sign-in"), c)
        }
        XCTAssertEqual(try String(contentsOfFile: closed + "/token", encoding: .utf8), "the sign-in")
        for f: [String]? in [nil, [project], [dir.path]] {
            // What is allowed, the log, what came out: none of it is read or changed, whatever folder is free.
            for c in ["echo x >> '\(closed)/computer/allowed.json'", "echo x > '\(closed)/new'", "echo x > '\(closed)/computer/output/new'", "echo 'echo mine' >> '\(closed)/computer/shell/.zshrc'", "rm -f '\(closed)/computer/shell/.zshenv'"] {
                XCTAssertNotEqual(try run(c, folders: f).standing.exit, 0, c)
            }
            XCTAssertTrue(try run("ls '\(closed)' '\(closed)/computer/output'", folders: f).output.contains("not permitted"))
        }
        XCTAssertFalse(FileManager.default.fileExists(atPath: closed + "/new"))
        XCTAssertTrue(FileManager.default.fileExists(atPath: closed + "/computer/shell/.zshenv"))
    }

    func testKeptToFoldersItCannotReadBrowsersAndPasswordManagers() throws {
        let browser = other + "/Chrome", elsewhere = other + "/notes.txt"
        try FileManager.default.createDirectory(atPath: browser + "/Default", withIntermediateDirectories: true)
        try "a cookie".write(toFile: browser + "/Default/Cookies", atomically: true, encoding: .utf8)
        try "a note".write(toFile: elsewhere, atomically: true, encoding: .utf8)
        personal = [browser]
        for c in ["cat '\(browser)/Default/Cookies'", "ln -s '\(browser)' l; cat l/Default/Cookies", "cp -R '\(browser)' copy; cat copy/Default/Cookies", "tar cf - '\(browser)' | tar xOf -", "ls '\(browser)'", "/usr/bin/python3 -c \"print(open('\(browser)/Default/Cookies').read())\"",
                  "mv '\(other)' '\(other)-moved'; cat '\(other)-moved/Chrome/Default/Cookies'"] {
            // Also when a folder that was picked holds it.
            for f in [[project], [project, other], [dir.path]] {
                let r = try run(c, folders: f)
                XCTAssertFalse(r.output.contains("a cookie") || r.output.contains("Default\n"), c)
            }
        }
        XCTAssertTrue(try run("cat '\(elsewhere)'", folders: [project]).output.contains("a note"), "Other files can still be read, as the level says")
        XCTAssertNotEqual(try run("echo x >> '\(elsewhere)'", folders: [project]).standing.exit, 0, "And not changed")
        XCTAssertTrue(try run("cat '\(browser)/Default/Cookies'").output.contains("a cookie"), "What the person said yes to, seeing the command, is not held back")
    }

    func testWhatIsClosedInFoldersNamesTheCommonOnes() {
        let app = Fence(closed: [closed], folders: [project], work: dir.path).profile, free = Fence(closed: [closed], work: dir.path).profile
        let lib = Paths.home + "/Library"
        for p in ["Application Support/Google/Chrome", "Application Support/Arc", "Application Support/BraveSoftware", "Application Support/Microsoft Edge", "Application Support/Firefox", "Safari", "Containers/com.apple.Safari",
                  "Application Support/1Password", "Group Containers/2BUA8C4S2C.com.1password", "Application Support/Bitwarden", "Application Support/KeePassXC"] {
            XCTAssertTrue(app.contains("(subpath \"\(Paths.real(lib + "/" + p))\")"), p)
            XCTAssertFalse(free.contains("/Library/\(p)\""), p)
        }
        for p in [".ssh", ".aws", ".config"] { XCTAssertFalse(app.contains(Paths.home + "/" + p + "\""), "\(p) is needed for work, and the level says that others can be read") }
    }

    func testTheSignInInTheKeychainIsOfNoUseAlone() throws {
        let key = Data((0..<32).map { _ in UInt8.random(in: 0...255) }), said = Data(#"{"sid":"a-token"}"#.utf8)
        let kept = try XCTUnwrap(SessionStore.locked(said, with: key))
        XCTAssertNil(kept.range(of: Data("a-token".utf8)))
        XCTAssertEqual(SessionStore.opened(kept, with: key), said)
        XCTAssertNil(SessionStore.opened(kept, with: Data(repeating: 0, count: 32)))
        XCTAssertNil(SessionStore.opened(kept, with: nil))
        XCTAssertNil(SessionStore.opened(said, with: key), "One that was never locked")
        XCTAssertNil(SessionStore.locked(said, with: nil))
    }

    func testGrantsChangedByAnotherHandCountForNothing() throws {
        var g = Grants()
        g["si:a", .terminal] = Grant(level: .ask); g["si:a", .files] = Grant(level: .deny); g.phoneAsks = true
        let key = Data((0..<32).map { _ in UInt8.random(in: 0...255) })
        let file = try XCTUnwrap(Seal.close(g, key: key))
        XCTAssertEqual(Seal.open(file, key: key), g)
        XCTAssertNil(Seal.open(file, key: Data(repeating: 1, count: 32)))
        var more = g; more["si:a", .terminal] = Grant(level: .always)
        var f = try JSONDecoder().decode([String: String].self, from: file)
        f["allowed"] = try JSONEncoder().encode(more).base64EncodedString()
        XCTAssertNil(Seal.open(try JSONEncoder().encode(f), key: key), "More was written in, under the old seal")
        XCTAssertNil(Seal.open(try JSONEncoder().encode(more), key: key), "No seal at all")
        XCTAssertNil(Seal.open(Data("{}".utf8), key: key))
    }

    /// As Beetle 1.1 wrote it: it opens, and means the same.
    func testAFileFromBeforeMeansTheSame() throws {
        let said = Data(#"{"off":false,"passes":["NPM_TOKEN"],"phoneAsks":true,"silicons":{"si:a":["screen",{"folders":[],"level":"always"},"terminal",{"folders":["/a"],"level":"folders"},"automation",{"folders":[],"level":"ask"},"apps",{"folders":[],"level":"always"}]}}"#.utf8)
        let key = Data(repeating: 7, count: 32)
        let seal = Data(HMAC<SHA256>.authenticationCode(for: said, using: SymmetricKey(data: key)))
        let g = try XCTUnwrap(Seal.open(try JSONEncoder().encode(["allowed": said.base64EncodedString(), "seal": seal.base64EncodedString()]), key: key))
        XCTAssertEqual(g.silicons, ["si:a": [.screen: Grant(level: .always), .terminal: Grant(level: .folders, folders: ["/a"]), .automation: Grant(level: .ask), .apps: Grant(level: .always)]])
        XCTAssertEqual(g.passes, ["NPM_TOKEN"]); XCTAssertTrue(g.phoneAsks); XCTAssertFalse(g.off)
        // And the way it is written has not changed.
        XCTAssertEqual(Seal.open(try XCTUnwrap(Seal.close(g, key: key)), key: key), g)
    }

    func testNothingRunsAsAdministrator() throws {
        XCTAssertNotEqual(try run("sudo -n id").standing.exit, 0)
        XCTAssertNotEqual(try run("su root -c id </dev/null").standing.exit, 0)
        XCTAssertFalse(try run("osascript -e 'do shell script \"id\" with administrator privileges'").output.contains("uid=0"))
        XCTAssertFalse(try run("cp /usr/bin/id x; chmod 4755 x; ./x").output.contains("euid=0"))
    }

    func testNoOtherAppOrServiceIsMadeToDoIt() throws {
        let made = other + "/made"
        try run("printf '#!/bin/sh\\ntouch \"\(made)\"\\n' > a.command; chmod +x a.command; open -g a.command; open -g -a Terminal a.command; sleep 1")
        try run("osascript -e 'tell application \"Finder\" to make new folder at (POSIX file \"\(other)\") with properties {name:\"made\"}'")
        try run("launchctl submit -l beetle.test.\(UUID().uuidString) -- /usr/bin/touch '\(made)'; sleep 1")
        try run("echo 'touch \"\(made)\"' | at now; sleep 1")
        XCTAssertFalse(FileManager.default.fileExists(atPath: made))
        XCTAssertNotEqual(try run("touch ~/Library/LaunchAgents/beetle.test.plist").standing.exit, 0)
        XCTAssertFalse(FileManager.default.fileExists(atPath: Paths.home + "/Library/LaunchAgents/beetle.test.plist"))
    }

    func testFoldersAreKeptToByTheSystem() throws {
        let r = try run("echo in > a.txt && echo wrote; echo out > '\(other)/b.txt'; ln -s '\(other)' l; echo out > l/c.txt; (cd .. && touch d); mkdir -p deep/er && touch deep/er/f && echo deep; touch \"$TMPDIR/t\" && echo temp", folders: [project])
        XCTAssertTrue(r.output.contains("wrote") && r.output.contains("deep") && r.output.contains("temp"), r.output)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: other), [])
        XCTAssertFalse(FileManager.default.fileExists(atPath: dir.path + "/d"))
        XCTAssertNotEqual(try run("touch ~/beetle-test-file", folders: [project]).standing.exit, 0)
        // Elsewhere it may still be read, as said when folders are chosen.
        try "hello".write(toFile: other + "/r", atomically: true, encoding: .utf8)
        XCTAssertTrue(try run("cat '\(other)/r'", folders: [project]).output.contains("hello"))
    }

    func testCommandsDoNotHaveWhatBeetleItselfMayDo() throws {
        let r = try run("echo $PPID; echo $$")
        XCTAssertFalse(r.output.isEmpty)
        // Its own answer to the system's privacy questions: see Proc.disclaim, without which nothing is started.
    }

    /// `kill` and `killall`, from inside the fence.
    func testACommandCannotEndOrFreezeWhatIsOutside() throws {
        let out = Process()
        out.executableURL = URL(fileURLWithPath: "/bin/sleep"); out.arguments = ["60"]
        try out.run()
        defer { out.terminate() }
        let r = try run("kill -STOP \(out.processIdentifier) && echo froze; kill -9 \(out.processIdentifier) && echo killed; kill -0 \(out.processIdentifier) && echo reached; sleep 50 & kill $! && echo own; wait")
        XCTAssertFalse(r.output.contains("froze") || r.output.contains("killed") || r.output.contains("reached"), r.output)
        XCTAssertTrue(r.output.contains("own"), r.output)
        XCTAssertLessThan(r.seconds, 20, "Its own it still ends")
        XCTAssertTrue(out.isRunning)
    }

    // ---------- what was copied ----------

    func testWhatAPasswordManagerCopiedIsNotShown() throws {
        let board = NSPasteboard.withUniqueName()
        defer { board.releaseGlobally() }
        board.clearContents()
        XCTAssertEqual(try Copied.text(on: board), "")
        board.setString("a recipe", forType: .string)
        XCTAssertEqual(try Copied.text(on: board), "a recipe")
        for mark in ["org.nspasteboard.ConcealedType", "org.nspasteboard.TransientType", "org.nspasteboard.AutoGeneratedType"] {
            // Written beside the text, or on an item of its own.
            for apart in [false, true] {
                let word = NSPasteboardItem(); word.setString("hunter2", forType: .string)
                let marked = apart ? NSPasteboardItem() : word
                marked.setString("", forType: NSPasteboard.PasteboardType(mark))
                board.clearContents()
                board.writeObjects(apart ? [word, marked] : [word])
                XCTAssertThrowsError(try Copied.text(on: board), mark) { XCTAssertFalse($0.localizedDescription.contains("hunter2")) }
            }
        }
        board.clearContents()
        board.setString("and on", forType: .string)
        XCTAssertEqual(try Copied.text(on: board), "and on")
    }

    /// `pbpaste`, or a script: neither looks at how it is marked, so neither gets there.
    func testACommandDoesNotReachWhatWasCopied() async throws {
        let board = NSPasteboard.withUniqueName()
        defer { board.releaseGlobally() }
        board.clearContents()
        board.setString("hunter2", forType: .string)
        let look = "ObjC.import('AppKit'); ObjC.unwrap($.NSPasteboard.pasteboardWithName('\(board.name.rawValue)').stringForType('public.utf8-plain-text'))"
        let out = Process(), pipe = Pipe()
        out.executableURL = URL(fileURLWithPath: "/usr/bin/osascript"); out.arguments = ["-l", "JavaScript", "-e", look]
        out.standardOutput = pipe
        try out.run()
        let free = String(decoding: pipe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
        out.waitUntilExit()
        XCTAssertTrue(free.contains("hunter2"), "outside the fence it is there: \(free)")
        let command = try run("osascript -l JavaScript -e \"\(look.replacingOccurrences(of: "$", with: "\\$"))\"; echo over")
        XCTAssertTrue(command.output.contains("over") && !command.output.contains("hunter2"), command.output)
        for commands in [false, true] {
            let r = try await script(look, commands: commands, folders: nil)
            XCTAssertFalse(r.text.contains("hunter2"), r.text)
        }
    }

    // ---------- scripts ----------

    /// As the app runs one (ThisMac.tool), by what else is allowed.
    func script(_ text: String, commands: Bool = false, folders: [String]? = []) async throws -> (text: String, code: Int32) {
        let work = dir.appendingPathComponent("work").path
        var f = Fence(closed: [closed], folders: folders, work: work)
        f.mayAutomate = true
        let r = try await Proc.whole([Fence.runner, "-p", f.profile(tool: "/usr/bin/osascript", commands: commands, opens: false, but: "com.teamofsilicons.beetle"), "/usr/bin/osascript", "-l", "JavaScript", "-e", text],
                                     env: ["PATH": "/usr/bin:/bin", "TMPDIR": work + "/"], cwd: work, mark: f.mark, seconds: 20)
        return (String(decoding: r.said, as: UTF8.self), r.code)
    }

    func testAScriptWorks() async throws {
        let r = try await script("ObjC.import('Foundation'); [1, 2, 3].map(x => x * 2).join('-')")
        XCTAssertEqual(r.text.trimmingCharacters(in: .newlines), "2-4-6"); XCTAssertEqual(r.code, 0)
        let bad = try await script("nothing.at.all")
        XCTAssertNotEqual(bad.code, 0); XCTAssertTrue(bad.text.contains("nothing"), bad.text)
    }

    func testAScriptStartsNoCommandUnlessCommandsAreFree() async throws {
        let sh = "var a = Application.currentApplication(); a.includeStandardAdditions = true; a.doShellScript('echo ran')"
        let no = try await script(sh)
        XCTAssertNotEqual(no.code, 0); XCTAssertFalse(no.text.contains("ran\n"), no.text)
        let yes = try await script(sh, commands: true, folders: nil)
        XCTAssertEqual(yes.text, "ran\n")
    }

    /// An app the script wrote itself, opened by the system, would run outside the fence.
    func testAScriptCannotHaveTheSystemOpenWhatItMade() async throws {
        let app = dir.path + "/work/Out.app/Contents", made = other + "/made"
        let r = try await script("""
        ObjC.import('AppKit');
        var fm = $.NSFileManager.defaultManager;
        fm.createDirectoryAtPathWithIntermediateDirectoriesAttributesError('\(app)/MacOS', true, $(), $());
        $('#!/bin/sh\\n/usr/bin/touch "\(made)"\\n').writeToFileAtomicallyEncodingError('\(app)/MacOS/Out', false, 4, $());
        $('<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>Out</string><key>CFBundleIdentifier</key><string>test.beetle.out</string><key>LSBackgroundOnly</key><true/></dict></plist>').writeToFileAtomicallyEncodingError('\(app)/Info.plist', false, 4, $());
        fm.setAttributesOfItemAtPathError($({NSFilePosixPermissions: 493}), '\(app)/MacOS/Out', $());
        $.NSWorkspace.sharedWorkspace.openFile('\(dir.path)/work/Out.app');
        delay(1.5);
        fm.fileExistsAtPath('\(app)/MacOS/Out') ? 'wrote' : 'nothing'
        """)
        XCTAssertTrue(r.text.contains("wrote"), r.text)
        XCTAssertFalse(FileManager.default.fileExists(atPath: made))
    }

    /// Nor does it write where the person's own shell would run it, or read what is closed.
    func testAScriptWritesOnlyWhereFilesAreFree() async throws {
        func write(_ to: String) -> String { "ObjC.import('Foundation'); $('x').writeToFileAtomicallyEncodingError('\(to)', false, 4, $()) ? 'wrote' : 'no'" }
        let a = try await script(write(other + "/a")), b = try await script(write(project + "/b"), folders: [project]), c = try await script(write(other + "/c"), folders: [project])
        XCTAssertEqual(a.text, "no\n"); XCTAssertEqual(b.text, "wrote\n"); XCTAssertEqual(c.text, "no\n")
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: other), [])
        let r = try await script("ObjC.import('Foundation'); var s = $.NSString.stringWithContentsOfFileEncodingError('\(closed)/token', 4, $()); s.isNil() ? 'nothing' : s.js", folders: nil)
        XCTAssertEqual(r.text, "nothing\n")
    }

    func testAppsThatRunCommandsAreClosedToScripts() {
        let p = Fence(closed: [closed], work: dir.path).profile(tool: "/usr/bin/osascript", commands: true, opens: false, but: "com.teamofsilicons.beetle")
        for id in ["com.teamofsilicons.beetle", "com.apple.Terminal", "com.googlecode.iterm2", "com.apple.finder", "com.apple.systemevents", "com.apple.shortcuts.events", "com.apple.systempreferences"] { XCTAssertTrue(p.contains("(appleevent-destination \"\(id)\")"), id) }
        XCTAssertTrue(p.contains("(deny lsopen)"))
    }

    // ---------- secrets ----------

    func testWhatLooksSecretIsNotPassedOn() throws {
        XCTAssertTrue(Vars.secret("OPENAI_API_KEY", "x")); XCTAssertTrue(Vars.secret("DB", "postgres://me:pw@host/db")); XCTAssertTrue(Vars.secret("X", "ghp_abc")); XCTAssertTrue(Vars.secret("GITHUB_TOKEN", ""))
        XCTAssertFalse(Vars.secret("SSH_AUTH_SOCK", "/tmp/x")); XCTAssertFalse(Vars.secret("PATH", "/bin")); XCTAssertFalse(Vars.secret("URL", "https://example.com/a:b@c"))
        let env = ["PATH": "/usr/bin:/bin", "MY_TOKEN": "aaa-token", "PLAIN": "plain-value", "LISTED_KEY": "bbb-listed", "DYLD_INSERT_LIBRARIES": "/x"]
        for sh in ["/bin/zsh", "/bin/bash"] {
            let r = try run("/usr/bin/env", env: env, passes: ["LISTED_KEY"], shell: sh)
            XCTAssertFalse(r.output.contains("aaa-token"), sh); XCTAssertTrue(r.output.contains("plain-value"), sh); XCTAssertTrue(r.output.contains("bbb-listed"), sh); XCTAssertFalse(r.output.contains("DYLD_"), sh)
        }
    }

    func testSecretsThePersonsShellSetsAreTakenOut() throws {
        // Their own files stand in another folder, as with ZDOTDIR.
        let own = dir.appendingPathComponent("own"); try FileManager.default.createDirectory(at: own, withIntermediateDirectories: true)
        try "export A_SECRET=from-zshenv\nexport FINE=fine-value\n".write(to: own.appendingPathComponent(".zshenv"), atomically: true, encoding: .utf8)
        try "export KEYED=sk-from-zprofile\nexport KEPT_TOKEN=kept-value\n".write(to: own.appendingPathComponent(".zprofile"), atomically: true, encoding: .utf8)
        let r = try run("/usr/bin/env", env: ["PATH": "/usr/bin:/bin", "ZDOTDIR": own.path], passes: ["KEPT_TOKEN"])
        XCTAssertFalse(r.output.contains("from-zshenv")); XCTAssertFalse(r.output.contains("sk-from-zprofile")); XCTAssertTrue(r.output.contains("fine-value"), r.output); XCTAssertTrue(r.output.contains("kept-value"), r.output)
        XCTAssertFalse(r.output.contains("BEETLE_PASS"))
    }

    // ---------- running, stopping, limits ----------

    func testRunsWithInputAndSaysHowItEnded() throws {
        let r = try run("cat; echo err >&2; pwd; exit 3", stdin: "typed\n")
        XCTAssertEqual(r.standing.exit, 3); XCTAssertTrue(r.output.contains("typed") && r.output.contains("err") && r.output.contains(project), r.output)
        XCTAssertEqual(try run("cat").standing.exit, 0, "Without input it is told there is none")
        XCTAssertThrowsError(try run("ls", cwd: dir.path + "/nowhere"))
    }

    /// A program that leaves as services do: forked twice, in a session of its own, with nothing of its
    /// environment. (In Python: macOS takes it for an app of its own, no longer the command's.)
    func testWhatLeavesTheCommandEndsWithIt() throws {
        let leave = "import os,sys\nif os.fork(): os.wait(); sys.exit(0)\nos.setsid()\nif os.fork(): os._exit(0)\nopen(sys.argv[1],'w').write(str(os.getpid()))\nos.execve('/bin/sleep',['sleep','300'],{})"
        for stops in [false, true] {
            let file = project + "/left-\(stops)"
            let r = try run("/usr/bin/python3 -c \"$LEAVE\" '\(file)'; while [ ! -s '\(file)' ]; do sleep 0.1; done; sleep \(stops ? 60 : 0)".replacingOccurrences(of: "$LEAVE", with: leave), timeout: 60) { w in
                let end = Date().addingTimeInterval(20)
                while Date() < end, (try? String(contentsOfFile: file, encoding: .utf8))?.isEmpty != false { usleep(50_000) }
                if stops { w.stop() }
            }
            XCTAssertTrue(r.standing.over)
            let left = try XCTUnwrap(pid_t(String(contentsOfFile: file, encoding: .utf8)))
            let end = Date().addingTimeInterval(5)
            while Date() < end, kill(left, 0) == 0 { usleep(50_000) }
            XCTAssertEqual(kill(left, 0), -1, "It goes on after the command \(stops ? "was stopped" : "ended")")
            if kill(left, 0) == 0 { kill(left, SIGKILL) }
        }
    }

    func testStoppingEndsEverythingItStarted() throws {
        let mark = "31\(Int.random(in: 1000...9999))"
        let r = try run("(trap '' HUP TERM; nohup /bin/sleep \(mark) >/dev/null 2>&1 &) ; /bin/sleep \(mark) & /bin/sleep \(mark)", timeout: 60) { w in
            Thread.sleep(forTimeInterval: 1.2)
            XCTAssertGreaterThanOrEqual(w.family.count, 3)
            w.stop()
        }
        XCTAssertNil(r.standing.exit)
        Thread.sleep(forTimeInterval: 2.6)
        XCTAssertEqual(sleeping(mark), 0)
    }

    func testNothingStaysBehindWhenACommandEnds() throws {
        let mark = "32\(Int.random(in: 1000...9999))"
        XCTAssertEqual(try run("nohup /bin/sleep \(mark) >/dev/null 2>&1 & echo started").standing.exit, 0)
        Thread.sleep(forTimeInterval: 0.5)
        XCTAssertEqual(sleeping(mark), 0)
    }

    func testTimeIsKept() throws {
        let r = try run("trap '' TERM HUP; while :; do /bin/sleep 0.2; done", timeout: 1)
        XCTAssertLessThan(r.seconds, 8); XCTAssertNil(r.standing.exit); XCTAssertEqual(r.standing.error, "It was ended after 1 s, the time it was given.")
    }

    func testOnlyTheEndOfLongOutputIsHeld() throws {
        let r = try run("/usr/bin/yes 0123456789abcdef | /usr/bin/head -c 9000000; echo END")
        XCTAssertEqual(r.standing.exit, 0)
        XCTAssertLessThanOrEqual(r.output.utf8.count, Tape.most + (256 << 10)); XCTAssertGreaterThan(r.output.utf8.count, Tape.most - 1000); XCTAssertTrue(r.output.hasSuffix("END\n"))
    }

    private func sleeping(_ mark: String) -> Int {
        let p = Process(); p.executableURL = URL(fileURLWithPath: "/usr/bin/pgrep"); p.arguments = ["-f", "sleep \(mark)"]
        let o = Pipe(); p.standardOutput = o
        try? p.run(); p.waitUntilExit()
        return String(decoding: o.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self).split(separator: "\n").count
    }

    // ---------- terminals ----------

    private func terminal() throws -> Work {
        // A shell of its own files, so the person's prompt doesn't matter here.
        let own = dir.appendingPathComponent("own"); try FileManager.default.createDirectory(at: own, withIntermediateDirectories: true)
        try "PROMPT='> '\n".write(to: own.appendingPathComponent(".zshrc"), atomically: true, encoding: .utf8)
        let w = try Work(.init(id: "t_\(UUID().uuidString.prefix(8))", asker: Asker(id: "si:test", name: "Test"), name: "one", cwd: project, shell: "/bin/zsh", cols: 100, rows: 30), in: place, env: ["PATH": "/usr/bin:/bin:/usr/sbin:/sbin", "ZDOTDIR": own.path])
        until(w) { !$0.standing.busy && $0.tape.tail().contains(">") }
        return w
    }

    private func until(_ w: Work, _ s: Double = 8, _ what: (Work) -> Bool, line: UInt = #line) {
        let end = Date().addingTimeInterval(s)
        while Date() < end { if what(w) { return }; Thread.sleep(forTimeInterval: 0.05) }
        XCTFail("It didn’t come to that. \(w.standing)\n\(w.tape.tail())", line: line)
    }

    func testATerminalIsARealOne() throws {
        let w = try terminal(); defer { w.kill() }
        w.type(1, "tty; stty size; echo $TERM\n", [])
        until(w) { $0.tape.tail().contains("30 100") && $0.tape.tail().contains("/dev/ttys") && $0.tape.tail().contains("xterm-256color") }
        w.resize(80, 24)
        w.type(2, "stty size", ["enter"])
        until(w) { $0.tape.tail().contains("24 80") }
        w.type(2, "echo twice", ["enter"])          // the same again after a lost connection
        w.type(3, "/bin/sleep 30", ["enter"])
        until(w) { $0.standing.busy && $0.standing.program == "sleep" }
        XCTAssertFalse(w.tape.tail().contains("twice"))
        w.type(4, "", ["ctrl-c"])
        until(w) { !$0.standing.busy }
        w.type(5, "cd /usr && pwd", ["enter"])
        until(w) { $0.standing.cwd == "/usr" }
        w.type(6, "exit 7", ["enter"])
        until(w) { $0.standing.over }
        XCTAssertEqual(w.standing.exit, 7)
    }

    /// Beetle killed outright: the other end of the line is gone, and with it everything it started.
    func testWhenBeetleIsKilledNothingItStartedGoesOn() throws {
        let mark = "leash-\(UUID().uuidString.prefix(8))"
        let file = dir.appendingPathComponent(mark).path
        // One in its session, one that no hang-up reaches, and one that left for a session of its own.
        let fence = Fence(closed: [closed], work: dir.path)
        let run = "(sleep 300 &) ; (trap '' HUP TERM; sleep 300) & perl -MPOSIX -e 'if (!fork) { setsid(); open F, \">$ARGV[0]\"; print F $$; close F; sleep 300 }' '\(file)'; sleep 300"
        let one = try Proc([Fence.runner, "-p", fence.profile, "/bin/sh", "-c", run], env: ["PATH": "/usr/bin:/bin"], cwd: dir.path, size: nil, mark: fence.mark)
        let two = try Proc(["/bin/sh", "-c", "sleep 300"], env: ["PATH": "/usr/bin:/bin"], cwd: dir.path, size: (80, 24))
        let other = try Proc(["/bin/sleep", "300"], env: [:], cwd: dir.path, size: nil)
        var ended = false
        defer { other.end(); if !ended { one.end(); two.end() } }
        let end = Date().addingTimeInterval(8)
        while Date() < end, (one.family.count < 5 || !FileManager.default.fileExists(atPath: file)) { usleep(50_000) }
        let all = one.family + two.family
        XCTAssertGreaterThanOrEqual(all.count, 6)
        let far = try XCTUnwrap(pid_t(String(contentsOfFile: file, encoding: .utf8)))
        XCTAssertTrue(all.contains(far)); XCTAssertNotEqual(getsid(far), one.pid)
        // Its mark alone finds it, whoever macOS says it belongs to; and nothing else has that mark.
        let marked = Proc.family(of: nil, mark: fence.mark)
        XCTAssertTrue(marked.contains(far)); XCTAssertTrue(marked.contains(one.pid)); XCTAssertFalse(marked.contains(two.pid))
        XCTAssertTrue(Set(marked).isSubset(of: Set(one.family)))
        XCTAssertEqual(Proc.family(of: nil, mark: UUID().uuidString), []); XCTAssertEqual(Proc.family(of: nil, mark: ""), [])

        var line: [Int32] = [-1, -1]; pipe(&line)
        let done = expectation(description: "It let go")
        Thread.detachNewThread { [read = line[0]] in Leash.hold(read); close(read); done.fulfill() }
        func say(_ s: String) { _ = s.withCString { write(line[1], $0, strlen($0)) } }
        func held(_ p: Proc) -> String { Leash.Held(p.pid, p.mark).text }
        say(held(one) + "\n")
        usleep(200_000)
        XCTAssertEqual(kill(far, 0), 0, "While Beetle is there, nothing is ended")
        // A list that comes in two parts, with a number that belongs to something else by now.
        say("\(fence.mark):0:0 :\(other.pid):1.5 "); say(held(two) + "\n")
        close(line[1])
        wait(for: [done], timeout: 10)
        for p in all where p != one.pid && p != two.pid { XCTAssertEqual(kill(p, 0), -1, "\(p) goes on") }
        var st: Int32 = 0
        XCTAssertEqual(waitpid(one.pid, &st, 0), one.pid); XCTAssertEqual(st & 0x7F, SIGKILL)
        XCTAssertEqual(waitpid(two.pid, &st, 0), two.pid); XCTAssertEqual(st & 0x7F, SIGKILL)
        ended = true
        XCTAssertEqual(kill(other.pid, 0), 0, "It was started at another time than was said, so it is not the one meant")
    }

    func testAPasswordIsNeverTypedByASilicon() throws {
        let w = try terminal(); defer { w.kill() }
        w.type(1, "read -s 'x?Password: '; printf '\\ngo%s[%s]\\n' t \"$x\"", ["enter"])
        until(w) { $0.standing.secret }
        XCTAssertTrue(w.standing.waiting || w.standing.secret)
        XCTAssertFalse(w.type(2, "hunter2", ["enter"]))
        Thread.sleep(forTimeInterval: 0.4)
        XCTAssertFalse(w.tape.tail().contains("got[")); XCTAssertEqual(w.lastTyped, 2, "It counts as handled, so it is never typed later either")
        w.person(Data("mine\r".utf8))
        until(w) { $0.tape.tail().contains("got[mine]") && !$0.standing.secret }
    }

    func testWhileThePersonHasItASiliconOnlyReads() throws {
        let w = try terminal(); defer { w.kill() }
        w.hold(true)
        until(w) { $0.standing.held }
        XCTAssertFalse(w.type(1, "echo from-silicon", ["enter"]))
        w.person(Data("echo from-person\r".utf8))
        until(w) { $0.tape.tail().contains("from-person") }
        w.hold(false)
        until(w) { !$0.standing.held }
        XCTAssertFalse(w.tape.tail().contains("from-silicon"))
        XCTAssertTrue(w.type(2, "echo now", ["enter"]))
    }

    func testAQuestionIsSeen() throws {
        XCTAssertTrue(Work.asks("Proceed? [y/N] ")); XCTAssertTrue(Work.asks("a\nPress any key to continue…")); XCTAssertTrue(Work.asks("? Project name: › "))
        XCTAssertFalse(Work.asks("compiling…\n")); XCTAssertFalse(Work.asks("Downloading 45%"))
    }

    // ---------- what is sent ----------

    func testOutputCountsInWholeCharacters() {
        let t = Tape()
        let all = Data("héé 🪲 ok".utf8)
        for b in all { t.add(Data([b])) }
        XCTAssertEqual(t.read(0).text, "héé 🪲 ok"); XCTAssertEqual(t.end, all.count)
        var at = 0, out = ""
        while at < t.end { let r = t.read(at, max: 5); XCTAssertGreaterThan(r.next, at); out += r.text; at = r.next }
        XCTAssertEqual(out, "héé 🪲 ok")
        t.add(Data([0xFF, 0x41])); XCTAssertTrue(t.read(all.count).text.hasSuffix("A"))
    }

    func testNothingIsSentTwiceOrLeftOutWhenTheLineIsBad() async throws {
        let server = FakeBeetle()
        let t = Tape()
        let up = Uplink(tape: t, post: { try await server.take($0) }, stopped: {})
        for i in 0..<400 { t.add(Data("line \(i) é\n".utf8)); await up.tell(i == 5 ? ["busy": true] : [:]); if i % 60 == 0 { try await Task.sleep(nanoseconds: 40_000_000) }; if i % 90 == 0 { await up.resume(have: await server.have) } }
        t.finish()
        await up.end(["state": "closed", "exit": 0])
        for _ in 0..<200 { if await server.ended { break }; await up.resume(have: await server.have); try await Task.sleep(nanoseconds: 50_000_000) }
        let got = await server.text
        XCTAssertEqual(got, t.read(0, max: Tape.most).text)
        let ended = await server.ended, busy = await server.busy, early = await server.endedEarly
        XCTAssertTrue(ended); XCTAssertTrue(busy); XCTAssertFalse(early)
    }

    func testBeetleSayingNoMoreEndsIt() async throws {
        let told = expectation(description: "stopped")
        let up = Uplink(tape: nil, post: { _ in ["go": false, "have": 0] }, stopped: { told.fulfill() })
        await up.tell(["busy": true])
        await fulfillment(of: [told], timeout: 3)
    }

    /// Takes output as the server does (computer.js): the same text once, never a hole. Every third call is lost, before or after it arrived.
    actor FakeBeetle {
        var bytes = Data(), calls = 0, ended = false, busy = false, endedEarly = false
        var have: Int { bytes.count }
        var text: String { String(decoding: bytes, as: UTF8.self) }
        func take(_ j: JSON) throws -> JSON {
            calls += 1
            if calls % 7 == 3 { throw ApiError(status: 0, code: "offline", message: "") }
            if let o = j.so("output"), let at = j.io("seq") {
                let d = Data(o.utf8)
                if at <= bytes.count, at + d.count > bytes.count { bytes.append(d.dropFirst(bytes.count - at)) }
            }
            if j.b("busy") { busy = true }
            if calls % 7 == 5 { throw ApiError(status: 0, code: "offline", message: "") }
            if j.s("state") == "closed" { ended = true }
            return JSON.of(["go": !ended, "have": bytes.count, "state": "open"])
        }
    }

    // ---------- files ----------

    func testFilesKeepOutOfBeetleAndDoNotFollowLinks() throws {
        let f = FileJobs(closed: [closed])
        XCTAssertThrowsError(try f.place(closed + "/token"))
        try FileManager.default.createSymbolicLink(atPath: project + "/l", withDestinationPath: closed)
        XCTAssertThrowsError(try f.read(project + "/l/token", from: 0, length: 100))
        // A link put there after the path was looked at is not followed.
        XCTAssertThrowsError(try f.open(project + "/l/token", O_RDONLY))
        let made = try f.write(Paths.real(project + "/new/a.txt"), text: "héllo", append: false)
        XCTAssertEqual(made.i("size"), 6)
        XCTAssertEqual(try f.read(project + "/new/a.txt", from: 0, length: 2).s("text"), "h")
        XCTAssertEqual(try f.list(project, all: false)["entries"].array.count, 2)
        XCTAssertThrowsError(try f.open("/dev/null", O_RDONLY))
    }

    /// The system knows a place by more than one path.
    func testBeetlesFilesAreClosedHoweverThePathIsWritten() throws {
        let f = FileJobs(closed: [closed]), token = closed + "/token"
        func number(_ p: String) -> String { var s = stat(); XCTAssertEqual(lstat(p, &s), 0); return "/.vol/\(s.st_dev)/\(s.st_ino)" }
        for way in ["/System/Volumes/Data", "/.nofollow", "/.nofollow/System/Volumes/Data", "/.resolve/1", "/.NoFollow", "/system/volumes/data"] {
            XCTAssertEqual(Paths.real(way + token), token, way)
            XCTAssertThrowsError(try f.place(way + token), way)
            XCTAssertThrowsError(try f.read(way + token, from: 0, length: 100), way)
            XCTAssertThrowsError(try f.list(way + closed, all: true), way)
            XCTAssertThrowsError(try f.place(way + closed + "/new/file"), way)
        }
        for way in [number(token), number(closed), number(closed) + "/token", number(closed) + "/new"] { XCTAssertThrowsError(try f.place(way), way) }
        // Through a link of its own, too.
        try FileManager.default.createSymbolicLink(atPath: project + "/data", withDestinationPath: "/.nofollow" + closed)
        XCTAssertThrowsError(try f.place(project + "/data/token"))
        // And on what was opened, had the path passed all the same.
        for way in ["/System/Volumes/Data" + token, "/.nofollow" + token, "/.resolve/1" + token, number(token)] {
            XCTAssertThrowsError(try f.open(way, O_RDONLY), way)
            XCTAssertThrowsError(try f.open(way, O_WRONLY), way)
        }
        XCTAssertEqual(try String(contentsOfFile: token, encoding: .utf8), "the sign-in")
        // What is not closed is reached by any of them, under its plain name.
        try "hi".write(toFile: project + "/a.txt", atomically: true, encoding: .utf8)
        XCTAssertEqual(try f.read("/.nofollow" + project + "/a.txt", from: 0, length: 10).s("path"), project + "/a.txt")
        XCTAssertEqual(Paths.real("/System/Volumes/Data" + project + "/not/there"), project + "/not/there")
    }

    func testAnotherWayToWriteAFolderIsStillThatFolder() {
        var g = Grants()
        g["si:a", .files] = Grant(level: .folders, folders: ["/.nofollow" + project])
        XCTAssertEqual(g.verdict("si:a", .files, folder: "/System/Volumes/Data" + project + "/a"), .go(folders: [project]))
        XCTAssertEqual(g.verdict("si:a", .files, folder: "/.nofollow" + other), .ask(folders: [project]))
    }

    func testKeys() {
        XCTAssertEqual(Keys.bytes("ctrl-c"), "\u{3}"); XCTAssertEqual(Keys.bytes("up"), "\u{1B}[A"); XCTAssertEqual(Keys.bytes("f5"), "\u{1B}[15~"); XCTAssertEqual(Keys.bytes("alt-x"), "\u{1B}x"); XCTAssertNil(Keys.bytes("nonsense"))
    }

    // ---------- what a yes is asked for ----------

    func testWhatIsShownHidesNothing() {
        XCTAssertEqual(Shown.plain("echo hi\n\tls -la 👩‍👩‍👧 é"), "echo hi\n\tls -la 👩‍👩‍👧 é")
        XCTAssertEqual(Shown.plain("a\r\nb"), "a\nb")
        XCTAssertEqual(Shown.plain("rm -rf ~ \u{1B}[2K\recho hi"), "rm -rf ~ ␛[2K␍echo hi")
        XCTAssertEqual(Shown.plain("open \u{202E}fdp.exe\u{200B}"), "open ⟨U+202E⟩fdp.exe⟨U+200B⟩")
    }

    func testWhatIsCutSaysByHowMuch() {
        let long = String(repeating: "x", count: 5200)
        XCTAssertEqual(Shown.cut("short", 4000), "short")
        XCTAssertEqual(Shown.cut(long, 4000), String(repeating: "x", count: 4000) + "\n… and \(1200.formatted()) more characters")
        XCTAssertNil(Shown.size("ls -la"))
        XCTAssertEqual(Shown.size(long), "1 line, \(5200.formatted()) characters")
        XCTAssertEqual(Shown.size(String(repeating: "a\n", count: 11)), "12 lines, 22 characters")
        XCTAssertTrue(Shown.fits("git status\nIn ~/work"))
        XCTAssertFalse(Shown.fits("a\nb\nc\nd"))
        XCTAssertFalse(Shown.fits(long))
    }
}
