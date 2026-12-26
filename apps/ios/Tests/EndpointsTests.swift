import XCTest
@testable import Beetle

/// The addresses, what is said over them, and what was kept on this phone under Beetle's address before.
final class EndpointsTests: XCTestCase {
    private let d = UserDefaults.standard
    override func tearDown() { for k in ["beetle-backend-url", "beetle-url", "iris-url", "write-url"] { d.removeObject(forKey: k) } }

    func testWhatIsUsual() {
        XCTAssertEqual(Endpoints.live, "https://backend.beetle.teamofsilicons.com")
        XCTAssertEqual(Endpoints.iris, "https://iris.teamofsilicons.com")
        d.set("https://backend.beetle.example", forKey: "beetle-backend-url")
        XCTAssertEqual(Endpoints.backend, "https://backend.beetle.example")
        XCTAssertEqual(Endpoints.page, "https://beetle.example")
        d.set("https://pages.example", forKey: "beetle-url")
        XCTAssertEqual(Endpoints.page, "https://pages.example")
        XCTAssertEqual(Endpoints.pages(of: Endpoints.live), "https://beetle.teamofsilicons.com")
    }

    func testABeetleOnThisComputerHasItsPagesOnThePortAfter() {
        d.set("http://127.0.0.1:4790", forKey: "beetle-backend-url")
        XCTAssertEqual(Endpoints.page, "http://127.0.0.1:4791")
        d.set("http://localhost:9000/", forKey: "beetle-url")
        XCTAssertEqual(Endpoints.page, "http://localhost:9000")
    }

    func testOnlyAnAddressCounts() {
        for ok in ["https://a.example", "https://a.example:8443", "http://localhost:4770"] { XCTAssertEqual(Endpoints.checked(ok), ok) }
        for no in ["http://a.example", "a.example", "https://a.example/v1", "https://u:p@a.example", "https://a.example?x=1", "javascript:1", "", "http://localhost.evil.example"] { XCTAssertNil(Endpoints.checked(no), no) }
        d.set("http://evil.example", forKey: "beetle-backend-url")
        XCTAssertEqual(Endpoints.backend, Endpoints.usualBackend)
    }

    func testTheServices() {
        XCTAssertEqual(Endpoints.service("Write.teamofsilicons.com"), "write")
        for h in ["briefcase.teamofsilicons.com", "backend.briefcase.teamofsilicons.com", "api.briefcase.teamofsilicons.com"] { XCTAssertEqual(Endpoints.service(h), "briefcase") }
        for h in ["present.teamofsilicons.com", "write.teamofsilicons.com.evil.example", "teamofsilicons.com", "example.com"] { XCTAssertNil(Endpoints.service(h)) }
        d.set("https://write.example", forKey: "write-url")
        XCTAssertEqual(Endpoints.service("write.example"), "write")
        XCTAssertNil(Endpoints.service("write.teamofsilicons.com"))
        XCTAssertEqual(Endpoints.ours("backend.beetle.teamofsilicons.com"), ["backend", "beetle"])
        XCTAssertNil(Endpoints.ours("nteamofsilicons.com"))
    }

    /// Signed in, with unsent words, before Beetle's server had an address of its own.
    func testWhatWasKeptBeforeIsStillTheirs() throws {
        let old = SignIn(JSON.parse(Data(#"{"base":"https://beetle.teamofsilicons.com","sid":"s1","accountId":"c:ana"}"#.utf8))!)
        XCTAssertEqual(old?.base, Endpoints.live)
        XCTAssertEqual(old?.sid, "s1")
        XCTAssertEqual(old?.owner.keys, ["https://backend.beetle.teamofsilicons.com|c:ana", "https://beetle.teamofsilicons.com|c:ana"])
        let elsewhere = SignIn(JSON.parse(Data(#"{"base":"https://beetle.example","sid":"s2","accountId":"c:ana"}"#.utf8))!)
        XCTAssertEqual(elsewhere?.base, "https://beetle.example", "a sign-in never moves to another Beetle")
        XCTAssertEqual(elsewhere?.owner.keys.count, 1)
    }
}
