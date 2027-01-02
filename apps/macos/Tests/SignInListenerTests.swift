import XCTest

final class SignInListenerTests: XCTestCase {
    private static func free() -> Int {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        defer { close(fd) }
        var a = sockaddr_in(), size = socklen_t(MemoryLayout<sockaddr_in>.size)
        a.sin_family = sa_family_t(AF_INET); a.sin_addr.s_addr = INADDR_LOOPBACK.bigEndian
        withUnsafeMutablePointer(to: &a) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { _ = Darwin.bind(fd, $0, size); getsockname(fd, $0, &size) } }
        return Int(UInt16(bigEndian: a.sin_port))
    }
    private func wish(_ port: Int, _ path: String = "/auth/callback", state: String = "s+1") -> JSON { .of(["address": "http://localhost:\(port)\(path)", "state": state]) }

    private func open(_ url: String) async -> (status: Int, page: String)? {
        let one = URLSession(configuration: .ephemeral)
        defer { one.invalidateAndCancel() }
        guard let (data, res) = try? await one.data(from: URL(string: url)!) else { return nil }
        return ((res as? HTTPURLResponse)?.statusCode ?? 0, String(decoding: data, as: UTF8.self))
    }

    func testOnlyTheSignInItWaitsForIsTaken() async throws {
        let port = Self.free(), at = "http://localhost:\(port)"
        let l = try XCTUnwrap(SignInListener(wish(port)))
        let came = expectation(description: "The address arrives")
        nonisolated(unsafe) var got: [String?] = []
        XCTAssertTrue(l.start { got.append($0); came.fulfill() })
        for (path, status) in [("/favicon.ico", 404), ("/auth/callback/x?code=1&state=s%2B1", 404), ("/auth/callback", 400), ("/auth/callback?code=1", 400),
                               ("/auth/callback?code=1&state=other", 400), ("/auth/callback?state=s%2B1", 400), ("/auth/callback?code=1&state=s%2B1&state=other", 400)] {
            let r = await open(at + path)
            XCTAssertEqual(r?.status, status, path)
        }
        XCTAssertTrue(got.isEmpty)
        let r = await open("\(at)/auth/callback?code=ab%2Fc&state=s%2B1")
        XCTAssertEqual(r?.status, 200)
        XCTAssertTrue(r?.page.contains("You can go back to Beetle") == true)
        XCTAssertFalse(r?.page.contains("ab%2Fc") == true)
        await fulfillment(of: [came], timeout: 5)
        XCTAssertEqual(got, ["\(at)/auth/callback?code=ab%2Fc&state=s%2B1"])
        let after = await open("\(at)/auth/callback?code=ab%2Fc&state=s%2B1")
        XCTAssertNil(after, "It still listens.")
    }

    func testARefusalByTheProviderIsPassedOnToo() async throws {
        let port = Self.free()
        let l = try XCTUnwrap(SignInListener(wish(port)))
        let came = expectation(description: "The refusal arrives")
        XCTAssertTrue(l.start { XCTAssertEqual($0, "http://localhost:\(port)/auth/callback?error=access_denied&state=s%2B1"); came.fulfill() })
        _ = await open("http://127.0.0.1:\(port)/auth/callback?error=access_denied&state=s%2B1")
        await fulfillment(of: [came], timeout: 5)
    }

    func testAPortThatIsTakenIsLeftAlone() throws {
        let port = Self.free()
        let first = try XCTUnwrap(SignInListener(wish(port))), second = try XCTUnwrap(SignInListener(wish(port)))
        XCTAssertTrue(first.start { _ in })
        XCTAssertFalse(second.start { _ in })
        // One that listens on every address of this Mac holds it as well.
        first.stop()
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        defer { close(fd) }
        var on: Int32 = 1, a = sockaddr_in()
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &on, 4)
        a.sin_family = sa_family_t(AF_INET); a.sin_port = UInt16(port).bigEndian
        let bound = withUnsafePointer(to: &a) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
        XCTAssertEqual(bound, 0)
        XCTAssertEqual(listen(fd, 1), 0)
        XCTAssertFalse(second.start { _ in })
    }

    func testItStopsAtOnceAndAfterItsTime() async throws {
        let port = Self.free()
        let l = try XCTUnwrap(SignInListener(wish(port)))
        XCTAssertTrue(l.start { _ in XCTFail("It was given up.") })
        l.stop()
        let gone = await open("http://localhost:\(port)/auth/callback?code=1&state=s%2B1")
        XCTAssertNil(gone)
        let over = expectation(description: "Its time is over")
        XCTAssertTrue(l.start(for: 0.3) { XCTAssertNil($0); over.fulfill() })
        await fulfillment(of: [over], timeout: 5)
        let late = await open("http://localhost:\(port)/auth/callback?code=1&state=s%2B1")
        XCTAssertNil(late)
    }

    /// Reachable from this Mac only: on its address in the network nobody answers.
    func testItAnswersOnThisMacOnly() async throws {
        let port = Self.free()
        let l = try XCTUnwrap(SignInListener(wish(port)))
        XCTAssertTrue(l.start { _ in })
        defer { l.stop() }
        let six = await open("http://[::1]:\(port)/")
        XCTAssertEqual(six?.status, 404)
        for name in Host.current().addresses where name.contains(".") && !name.hasPrefix("127.") {
            let r = await open("http://\(name):\(port)/")
            XCTAssertNil(r, "It answers on the network.")
        }
    }

    func testOnlyAnAddressOnThisMacIsListenedFor() {
        for a in ["https://localhost:1455/cb", "http://example.com:1455/cb", "http://192.168.1.4:1455/cb", "http://localhost/cb", "http://localhost:80/cb", "http://localhost:1455/cb?x=1", "http://a@localhost:1455/cb", ""] {
            XCTAssertNil(SignInListener(.of(["address": a, "state": "s"])), a)
        }
        XCTAssertNil(SignInListener(.of(["address": "http://localhost:1455/cb", "state": ""])))
        XCTAssertNotNil(SignInListener(.of(["address": "http://[::1]:1455/cb", "state": "s"])))
    }
}
