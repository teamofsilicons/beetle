import XCTest

/// What a text means, worked out as the model it was packed from does (the numbers here are that one's own).
final class MeaningTests: XCTestCase {
    private static let meaning = Meaning(URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../apple/Meaning").standardizedFileURL)

    private func near(_ a: [Float], _ b: [Float]) -> Float { zip(a, b).map(*).reduce(0, +) }

    func testWordsAreCutAsTheModelCutsThem() throws {
        let m = try XCTUnwrap(Self.meaning)
        for (text, ids) in [
            ("who is bringing the tent", [2, 1064, 603, 15111, 573, 10941, 1]),
            ("明天见", [2, 38447, 235654, 236284, 1]),
            ("a\u{200B}b 🏳️‍🌈 ḿ 𝔘 مرحبا كيف الحال สวัสดีครับ", [2, 476, 235421, 235268, 235248, 243661, 235969, 235879, 240737, 235248, 250915, 235248, 457, 374, 365, 369, 89187, 19833, 85769, 9642, 1826, 12515, 151622, 28890, 37758, 1]),
        ] as [(String, [Int32])] { XCTAssertEqual(m.pieces(text), ids, text) }
        XCTAssertEqual(m.pieces(" \n "), [2, 1])
        XCTAssertEqual(m.pieces(String(repeating: "word ", count: 5000)).count, 384)
    }

    func testTheNumbersAreTheModels() async throws {
        let m = try XCTUnwrap(Self.meaning)
        let v = try await m.query("who is bringing the tent")
        XCTAssertEqual(v.count, 256)
        XCTAssertEqual(near(v, v), 1, accuracy: 0.001)
        for (a, b) in zip(v, [-0.1169, 0.0699, -0.177, -0.0488, -0.1546, -0.0486, -0.0204, -0.0761, -0.1399, -0.0666, -0.0352, -0.0219] as [Float]) { XCTAssertEqual(a, b, accuracy: 0.02) }
    }

    /// One answer doesn't depend on what else is asked at the same time, and the same thing is near in another language.
    func testWhatMeansTheSameIsNear() async throws {
        let m = try XCTUnwrap(Self.meaning)
        let all = try await m.passages(["The parcel comes on Friday between ten and two", "", "We won three to one", "Die Lieferung ist für Freitag zwischen 10 und 14 Uhr angekündigt", String(repeating: "long ago ", count: 400)])
        let alone = try await m.passages(["We won three to one"])
        XCTAssertEqual(near(all[2], alone[0]), 1, accuracy: 0.0001)
        let asked = try await m.query("when does the package arrive")
        XCTAssertGreaterThan(near(asked, all[0]), near(asked, all[2]) + 0.1)
        XCTAssertGreaterThan(near(asked, all[3]), near(asked, all[2]) + 0.1)
        XCTAssertFalse(all.joined().contains { !$0.isFinite })
        let none = try await m.passages([])
        XCTAssertTrue(none.isEmpty)
    }
}
