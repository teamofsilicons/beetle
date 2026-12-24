import XCTest
@testable import Beetle

final class CreatureTests: XCTestCase {
    func testASeedAlwaysGivesTheSameLook() {
        let a = Creature.look("3f2b6c1e-9d47-4a8e-b1f0-2c5d7e9a4b63")
        let b = Creature.look("3f2b6c1e-9d47-4a8e-b1f0-2c5d7e9a4b63")
        XCTAssertEqual(a.cells, b.cells)
        XCTAssertFalse(a.cells.isEmpty)
    }

    func testNewSeedsComeInColour() {
        for _ in 0..<50 { XCTAssertTrue(Creature.colourful(Creature.newSeed())) }
    }
}
