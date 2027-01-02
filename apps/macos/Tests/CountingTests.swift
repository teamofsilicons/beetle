import XCTest
#if os(iOS)
@testable import Beetle
#endif

/// What is counted: names from Beetle's list alone, and of a request only its kind.
final class CountingTests: XCTestCase {
    private static let apps = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

    func testEveryNameTheAppsCountByIsOnBeetlesList() throws {
        let list = try XCTUnwrap(JSON.parse(Data(contentsOf: Self.apps.deletingLastPathComponent().appendingPathComponent("server/measure-names.json"))))
        func names(_ k: String) -> Set<String> { Set(list[k].object.map { Array($0.keys) } ?? []) }
        let known = ["screen": names("screens"), "control": names("controls"), "feature": names("features"), "setting": names("settings"), "time": names("times"), "notification": names("notifications")]
        let said = try NSRegularExpression(pattern: #"(?:Counted\.|\b)(screen|control|feature|setting|time|notification)\(([^()]*?"[a-z_.]+"[^()]*?)\)"#), word = try NSRegularExpression(pattern: #""([a-z_]+(?:\.[a-z_]+)?)""#)
        var seen = 0
        for root in ["apple/Shared", "ios/Beetle", "macos/Sources"] {
            for case let f as URL in FileManager.default.enumerator(at: Self.apps.appendingPathComponent(root), includingPropertiesForKeys: nil)! where f.pathExtension == "swift" {
                let text = try String(contentsOf: f, encoding: .utf8), own = f.lastPathComponent.hasPrefix("Counted")
                for line in text.split(separator: "\n") where own || line.contains("Counted.") {
                    let l = String(line), all = NSRange(l.startIndex..., in: l)
                    for m in said.matches(in: l, range: all) {
                        let kind = String(l[Range(m.range(at: 1), in: l)!]), inside = String(l[Range(m.range(at: 2), in: l)!])
                        // (What is compared with is no name: `target == nil ? … : …`, `key.hasPrefix("s:")`.)
                        for w in word.matches(in: inside, range: NSRange(inside.startIndex..., in: inside)) {
                            let name = String(inside[Range(w.range(at: 1), in: inside)!])
                            if ["accept", "done", "failed", "screen", "step", "control", "feature", "setting", "time", "notification"].contains(name) { continue }
                            XCTAssertTrue(known[kind]!.contains(name), "\(f.lastPathComponent): \(kind) \(name)")
                            seen += 1
                        }
                    }
                }
            }
        }
        XCTAssertGreaterThan(seen, 60)
    }

    func testARequestIsCountedByItsKindAlone() {
        func of(_ m: String, _ p: String, _ b: JSON? = nil, ok: Bool = true) -> String {
            let r = CountedRequest.of(m, p, b, ok: ok)
            return (r.features.map { f in f.1.map { "\(f.0)(\($0))" } ?? f.0 } + r.settings.map { "\($0.0)=\($0.1)" }).joined(separator: " ")
        }
        let files = JSON.of(["text": "the secret", "attachments": JSON.array([.of(["mime": "image/png", "size": 10]), .of(["mime": "video/mp4", "size": 5]), .of(["voice": true, "mime": "audio/mp4", "size": 7]), .of(["mime": "application/pdf"])])])
        XCTAssertEqual(of("POST", "/api/chats/c1/chat?account=c%3Adev", files), "text photo(15) voice_note(7) file")
        XCTAssertEqual(of("GET", "/api/chats/c1/chat"), "")
        XCTAssertEqual(of("PATCH", "/api/silicons/pebble/chat/messages/m1", .of(["text": "x"])), "edit")
        XCTAssertEqual(of("PUT", "/api/chats/c1/chat/messages/m1/reaction", .of(["emoji": "x", "remove": true])), "")
        XCTAssertEqual(of("POST", "/api/silicons", .of(["name": "Porter"])), "make_silicon")
        XCTAssertEqual(of("POST", "/api/silicon-requests/r1/create"), "make_silicon")
        XCTAssertEqual(of("POST", "/api/silicon-requests/r1/answer"), "")
        XCTAssertEqual(of("PUT", "/api/rail/c1/mute", .of(["muted": true])), "chat_notifications=none")
        XCTAssertEqual(of("PUT", "/api/rail/c1/mute", .of(["muted": true]), ok: false), "", "a choice that wasn’t kept is none")
        XCTAssertEqual(of("PUT", "/api/silicons/pebble/who", .of(["use": JSON.of(["who": "everyone"]), "open": false])), "silicon_who=organization silicon_open_to_all=off")
        XCTAssertEqual(of("PUT", "/api/phone/access/silicons/pebble", .of(["choices": JSON.of(["terminal": "deny", "apps": "ask", "odd": "ask"])])), "device_apps=ask device_terminal=never")
        XCTAssertEqual(of("PUT", "/api/notify", .object(["quiet": .null])), "quiet_hours=off")
        XCTAssertEqual(of("PUT", "/api/notify", .object(["mute": .null])), "")
    }

    func testHowItStandsDecidesWhatShows() {
        func s(_ j: String) -> CountingState? { JSON.parse(Data(j.utf8)).flatMap(CountingState.init) }
        let ask = s(#"{"card":"ask","counting":false,"on":false,"settled":null,"words":1,"text":{"settings":{"title":"Share"}}}"#)
        XCTAssertEqual(ask?.card, "ask")
        XCTAssertEqual(ask?.rows?.s("title"), "Share")
        XCTAssertNil(s(#"{"counting":false,"settled":"age","text":{"settings":{"title":"Share"}}}"#)?.rows, "too young: no rows")
        XCTAssertNil(s(#"{"counting":false,"settled":"not_here","text":{}}"#)?.rows)
        XCTAssertEqual(s(#"{"counting":false,"settled":"organization","text":{"settings":{"title":"Share"}}}"#)?.byOrg, true)
        XCTAssertNil(s(#"{"error":{}}"#), "an older Beetle: nothing about it")
    }
}
