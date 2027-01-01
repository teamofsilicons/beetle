import XCTest

/// Commands as the app runs them: with the small app beside them that answers to macOS (Commands/main.c).
final class CommandsTests: XCTestCase {
    var dir: URL!
    var app: URL { Bundle(for: Self.self).bundleURL.deletingLastPathComponent().appendingPathComponent("BeetleCommands.app") }
    let env = ["PATH": "/usr/bin:/bin:/usr/sbin:/sbin"]

    override func setUpWithError() throws {
        let d = FileManager.default.temporaryDirectory.appendingPathComponent("beetle-commands-\(UUID().uuidString)")
        for f in ["beetle", "own"] { try FileManager.default.createDirectory(at: d.appendingPathComponent(f), withIntermediateDirectories: true) }
        dir = URL(fileURLWithPath: Paths.real(d.path))
        Proc.helper = app
    }

    override func tearDown() { Proc.helper = nil; try? FileManager.default.removeItem(at: dir) }

    private func sh(_ command: String, seconds: Int = 30) async throws -> (text: String, code: Int32) {
        let f = Fence(closed: [dir.path + "/beetle"], work: dir.path)
        let r = try await Proc.whole([Fence.runner, "-p", f.profile, "/bin/sh", "-c", command], env: env, cwd: dir.path, mark: f.mark, seconds: seconds)
        return (String(decoding: r.said, as: UTF8.self), r.code)
    }

    private func parent(_ p: pid_t) -> pid_t? {
        var i = proc_bsdshortinfo()
        let size = Int32(MemoryLayout<proc_bsdshortinfo>.size)
        return proc_pidinfo(p, PROC_PIDT_SHORTBSDINFO, 0, &i, size) == size ? pid_t(i.pbsi_ppid) : nil
    }

    private func until(_ s: Double = 10, _ what: () -> Bool) -> Bool {
        let end = Date().addingTimeInterval(s)
        while Date() < end { if what() { return true }; usleep(20_000) }
        return what()
    }

    func testACommandEndsAsItDid() async throws {
        for n in [0, 1, 3, 126, 255] as [Int32] { let r = try await sh("exit \(n)"); XCTAssertEqual(r.code, n) }
        let r = try await sh("echo out; echo err >&2; pwd; echo $PATH")
        XCTAssertEqual(r.text, "out\nerr\n\(dir.path)\n\(env["PATH"]!)\n")
        for (name, n) in [("TERM", SIGTERM), ("KILL", SIGKILL), ("HUP", SIGHUP), ("PIPE", SIGPIPE), ("INT", SIGINT)] {
            let r = try await sh("kill -\(name) $$; sleep 5")
            XCTAssertEqual(r.code, 128 + n, name)
        }
    }

    func testTheNumberIsTheCommandsOwn() throws {
        let p = try Proc(["/bin/sleep", "30"], env: env, cwd: dir.path, size: nil)
        let over = expectation(description: "over")
        p.follow(DispatchQueue(label: "t"), output: { _ in }, ended: { XCTAssertEqual($0, 128 + SIGKILL); over.fulfill() })
        XCTAssertEqual(getsid(p.pid), p.pid, "It leads a session of its own")
        XCTAssertTrue(until { Proc.name(p.pid) == "sleep" })
        let helper = try XCTUnwrap(parent(p.pid))
        XCTAssertEqual(Proc.name(helper), "BeetleCommands"); XCTAssertEqual(parent(helper), getpid()); XCTAssertEqual(getsid(helper), getsid(0))
        XCTAssertFalse(p.family.contains(helper))
        p.end()
        wait(for: [over], timeout: 10)
        XCTAssertEqual(kill(helper, 0), -1)
    }

    /// It holds nothing of the command's: what the command closes is closed.
    func testInputAndOutputAreTheCommandsAlone() throws {
        let p = try Proc(["/bin/sh", "-c", "exec <&-; echo closed; sleep 20"], env: env, cwd: dir.path, size: nil)
        let said = expectation(description: "said"), over = expectation(description: "over")
        p.follow(DispatchQueue(label: "t"), output: { _ in said.fulfill() }, ended: { _ in over.fulfill() })
        wait(for: [said], timeout: 10)
        let start = Date()
        p.write(Data(repeating: 65, count: 200_000))
        XCTAssertLessThan(Date().timeIntervalSince(start), 3, "Nobody reads any more, and that is known at once")
        p.end()
        wait(for: [over], timeout: 10)
    }

    func testATerminalWithCtrlC() throws {
        try "PROMPT='> '\n".write(to: dir.appendingPathComponent("own/.zshrc"), atomically: true, encoding: .utf8)
        let place = Work.Place.inside(dir.appendingPathComponent("beetle/computer"), closed: [dir.path + "/beetle"], work: dir.appendingPathComponent("work"))
        let w = try Work(.init(id: "t_1", asker: Asker(id: "si:test", name: "Test"), name: "one", cwd: dir.path, shell: "/bin/zsh", cols: 100, rows: 30), in: place, env: env.merging(["ZDOTDIR": dir.path + "/own"]) { a, _ in a })
        defer { w.kill() }
        XCTAssertTrue(until { !w.standing.busy && w.tape.tail().contains(">") })
        w.type(1, "tty; stty size; /bin/sleep 30", ["enter"])
        XCTAssertTrue(until { w.standing.program == "sleep" }, w.tape.tail())
        XCTAssertTrue(w.tape.tail().contains("30 100") && w.tape.tail().contains("/dev/ttys"), w.tape.tail())
        w.type(2, "", ["ctrl-c"])
        XCTAssertTrue(until { !w.standing.busy }, w.tape.tail())
        w.type(3, "read -s 'x?Password: '", ["enter"])
        XCTAssertTrue(until { w.standing.secret }, w.tape.tail())
        w.person(Data("mine\r".utf8))
        XCTAssertTrue(until { !w.standing.secret })
        w.type(4, "cd /usr", ["enter"])
        XCTAssertTrue(until { w.standing.cwd == "/usr" })
        w.type(5, "exit 7", ["enter"])
        XCTAssertTrue(until { w.standing.over })
        XCTAssertEqual(w.standing.exit, 7)
    }

    func testWhatACommandLeavesBehindEndsWithIt() async throws {
        let file = dir.path + "/left"
        // One in its session, and one that left for a session of its own.
        let r = try await sh("(trap '' HUP TERM; exec sleep 300) >/dev/null 2>&1 & echo $! > '\(file)-1'; perl -MPOSIX -e 'if (!fork) { setsid(); close STDOUT; close STDERR; open F, \">$ARGV[0]\"; print F $$; close F; sleep 300 }' '\(file)-2'; while [ ! -s '\(file)-2' ]; do sleep 0.1; done; echo done")
        XCTAssertEqual(r.code, 0); XCTAssertEqual(r.text, "done\n")
        for n in 1...2 {
            let left = try XCTUnwrap(pid_t(String(contentsOfFile: "\(file)-\(n)", encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)))
            XCTAssertTrue(until { kill(left, 0) == -1 }, "\(n) goes on")
        }
    }

    /// The helper alone is killed: its command does not go on with nobody to hear of its end.
    func testWithoutTheHelperTheCommandEnds() throws {
        let p = try Proc(["/bin/sleep", "300"], env: env, cwd: dir.path, size: nil)
        let over = expectation(description: "over")
        p.follow(DispatchQueue(label: "t"), output: { _ in }, ended: { _ in over.fulfill() })
        kill(try XCTUnwrap(parent(p.pid)), SIGKILL)
        wait(for: [over], timeout: 10)
        XCTAssertTrue(until { kill(p.pid, 0) == -1 })
    }

    /// A program stands in for Beetle: it starts the helper as Beetle does, and is killed outright.
    func testWhenBeetleIsKilledTheCommandAndItsHelperEnd() throws {
        let f = Fence(closed: [dir.path + "/beetle"], work: dir.path), file = dir.path + "/number"
        let text = """
        import fcntl, os, sys, time
        r, w = os.pipe(); r = fcntl.fcntl(r, fcntl.F_DUPFD, 10); os.dup2(w, 3)
        helper = os.fork()
        if helper == 0:
            os.set_inheritable(3, True); os.execv(sys.argv[1], sys.argv[1:2] + sys.argv[3:])
        os.close(w); w == 3 or os.close(3)
        pid = int.from_bytes(os.read(r, 4), 'little', signed=True)
        open(sys.argv[2] + '.new', 'w').write('%d %d' % (pid, helper)); os.rename(sys.argv[2] + '.new', sys.argv[2])
        time.sleep(300)
        """
        let beetle = Process()
        beetle.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
        beetle.arguments = ["-c", text, try Proc.program(of: app), file, Fence.runner, "-p", f.profile, "/bin/sh", "-c", "sleep 300 & sleep 300"]
        beetle.environment = env    // not that of the tests: with their Xcode's libraries, a python3 from another Xcode ends at once
        beetle.standardOutput = FileHandle.nullDevice
        try beetle.run()
        XCTAssertTrue(until(20) { FileManager.default.fileExists(atPath: file) })
        let said = try String(contentsOfFile: file, encoding: .utf8).split(separator: " ").compactMap { pid_t($0) }
        guard said.count == 2, said[0] > 1 else { return XCTFail("\(said)") }
        let pid = said[0], helper = said[1]
        let held = Leash.Held(pid, f.mark).text
        kill(pid, SIGCONT)
        XCTAssertTrue(until { Proc.family(of: pid, mark: f.mark).count >= 3 })
        let all = Proc.family(of: pid, mark: f.mark)

        var line: [Int32] = [-1, -1]; pipe(&line)
        let done = expectation(description: "It let go")
        Thread.detachNewThread { [read = line[0]] in Leash.hold(read); close(read); done.fulfill() }
        _ = (held + "\n").withCString { write(line[1], $0, strlen($0)) }
        kill(beetle.processIdentifier, SIGKILL)
        beetle.waitUntilExit()
        close(line[1])
        wait(for: [done], timeout: 10)
        for p in all + [helper] { XCTAssertTrue(until { kill(p, 0) == -1 }, "\(p) goes on") }
    }

    func testAMissingOrChangedHelperRunsNothing() throws {
        let made = dir.path + "/made"
        Proc.helper = dir.appendingPathComponent("None.app")
        XCTAssertThrowsError(try Proc(["/usr/bin/touch", made], env: env, cwd: dir.path, size: nil))
        // Another program under its name, signed by nobody we know.
        let other = dir.appendingPathComponent("Other.app")
        try FileManager.default.createDirectory(at: other.appendingPathComponent("Contents/MacOS"), withIntermediateDirectories: true)
        try FileManager.default.copyItem(at: app.appendingPathComponent("Contents/Info.plist"), to: other.appendingPathComponent("Contents/Info.plist"))
        try FileManager.default.copyItem(atPath: "/bin/echo", toPath: other.path + "/Contents/MacOS/BeetleCommands")
        XCTAssertThrowsError(try Proc.program(of: other, team: "LTBSK59BJ2"))
        XCTAssertFalse(FileManager.default.fileExists(atPath: made))
    }

    func testWhatCannotBeStartedSaysWhy() {
        XCTAssertThrowsError(try Proc([dir.path + "/nothing"], env: env, cwd: dir.path, size: nil)) { XCTAssertEqual($0.localizedDescription, "It could not be started: No such file or directory.") }
    }

    /// What the app has to say for itself: no window, and only what commands may need.
    func testTheHelperHasNothingElse() throws {
        let info = try XCTUnwrap(Bundle(url: app)?.infoDictionary)
        XCTAssertEqual(info["CFBundleIdentifier"] as? String, "com.teamofsilicons.beetle.commands")
        XCTAssertEqual(info["CFBundleDisplayName"] as? String, "Beetle")
        XCTAssertEqual(info["LSBackgroundOnly"] as? Bool, true)
        XCTAssertEqual(Set(info.keys.filter { $0.hasSuffix("UsageDescription") }), ["NSAppleEventsUsageDescription", "NSDesktopFolderUsageDescription", "NSDocumentsFolderUsageDescription", "NSDownloadsFolderUsageDescription", "NSNetworkVolumesUsageDescription", "NSRemovableVolumesUsageDescription"])
    }
}
