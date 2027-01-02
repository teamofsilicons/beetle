import XCTest
@testable import Beetle

/// A silicon asks for a new silicon: what the list, the card and the create form make of it.
@MainActor
final class SiliconAsksTests: XCTestCase {
    private func ask(_ id: String, _ state: String = "waiting", card: Bool = true, more: [String: JSON] = [:]) -> JSON {
        JSON.object(["id": .string(id), "at": "2027-01-02T03:00:00.000Z", "state": .string(state), "title": "Scout asks to make Pebble", "says": "You asked me.", "card": .bool(card),
                     "silicon": .object(["id": "si:scout", "name": "Scout", "handle": "scout", "uuid": "u-1"]),
                     "wish": .object(["id": "si:pebble", "name": "Pebble", "about": "Plans the week", "why": "You asked me.", "seed": "s-1"])].merging(more) { $1 })
    }

    func testWhatWaitsAndWhatHasACard() {
        let all = SiliconAsks()
        all.took(.object(["items": .array([ask("sr_1"), ask("sr_2", "declined", more: ["blocked": true]), ask("sr_3", card: false)]), "blocked": .array([.object(["id": "si:scout", "name": "Scout"])])]))
        XCTAssertEqual(all.waiting.map(\.id), ["sr_1", "sr_3"])
        XCTAssertEqual(all.cards(with: "si:scout").map(\.id), ["sr_1", "sr_2"])
        XCTAssertTrue(all.cards(with: "si:moss").isEmpty && all.cards(with: nil).isEmpty)
        XCTAssertEqual(all.blocked.map(\.label), ["Scout"])
        XCTAssertTrue(all.items[0].by.isSilicon && all.items[0].wish.creature == "s-1")
        // An answer that is no list (an older Beetle's) leaves what is there.
        all.took(.object(["error": "no"]))
        XCTAssertEqual(all.items.count, 3)
        all.forget()
        XCTAssertTrue(all.items.isEmpty && all.blocked.isEmpty)
    }

    func testWhatCameOfIt() {
        let made = SiliconAsk(ask("sr_1", "made", more: ["made": .object(["handle": "pebble-2", "id": "si:pebble-2", "name": "Pebble"])]))
        XCTAssertEqual(made.handle, "pebble-2"); XCTAssertFalse(made.waits || made.making)
        XCTAssertTrue(SiliconAsk(ask("sr_1", "making")).making)
        XCTAssertFalse(SiliconAsk(ask("sr_1", "making", more: ["stopped": true])).making)
    }

    func testTheLinkOfANotification() {
        let base = "https://beetle.example"
        XCTAssertEqual(SiliconAsk.linked(URL(string: "\(base)/#/requests/sr_1")!, base: base), "sr_1")
        XCTAssertNil(SiliconAsk.linked(URL(string: "\(base)/#/s/scout")!, base: base))
        XCTAssertNil(SiliconAsk.linked(URL(string: "https://elsewhere.example/#/requests/sr_1")!, base: base))
    }

    /// What was asked for goes on the form, and comes off it as it was sent when nothing is changed.
    func testTheFormFilledIn() {
        let advanced = JSON.parse(#"{"minds":{"intuit":{"model":"claude/opus","modelOptions":{"effort":"high"},"dna":["prompts/silicon.md",{"file":"prompts/instructions.md"},{"words":"Be kind."}]}},"files":{"prompts/instructions.md":"You are Pebble."},"genes":["beetle:memory"],"apps":["write","calc"]}"#)!
        let a = Advanced(advanced)
        XCTAssertEqual(a.json, advanced)
        XCTAssertEqual(a.minds["intuit"]?.dna?.map(\.kind), [.file, .file, .words])
        XCTAssertEqual(Advanced(.null), Advanced())

        CreateModel.forget()
        let mine = CreateModel.current(resume: nil)
        mine.described("Half written")
        CreateModel.fill(.object(["name": "Pebble", "handle": "pebble", "about": "Plans the week", "seed": "s-1", "advanced": advanced]), photo: nil, request: "sr_1", by: "Scout")
        let m = CreateModel.current(resume: nil)
        XCTAssertEqual([m.name, m.handle, m.about, m.seed, m.request?.id, m.request?.by], ["Pebble", "pebble", "Plans the week", "s-1", "sr_1", "Scout"])
        XCTAssertTrue(m.advancedOpen && m.adv == a)
        // A new name leaves the id that was asked for.
        m.named("Pebbles"); XCTAssertEqual(m.handle, "pebble")
        // Without it, what they were writing before is back.
        CreateModel.forget()
        XCTAssertTrue(CreateModel.current(resume: nil) === mine)
        CreateModel.forget()
    }
}
