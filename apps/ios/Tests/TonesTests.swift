import XCTest
import AVFoundation
@testable import Beetle

/// The short sounds of a call: iOS tells a player it finished a little after it did, so one that is
/// replaced or stopped has to be there still.
final class TonesTests: XCTestCase {
    @MainActor
    func testAPlayerLetGoIsThereForAMomentLonger() async throws {
        let url = try XCTUnwrap(Bundle.main.url(forResource: "connected", withExtension: "wav"))
        weak var gone: AVAudioPlayer?
        try autoreleasepool {
            let p = try AVAudioPlayer(contentsOf: url)
            p.play()
            p.letGo()
            XCTAssertFalse(p.isPlaying)
            gone = p
        }
        try await Task.sleep(for: .milliseconds(700))
        XCTAssertNotNil(gone, "there when iOS says that it finished")
        try await Task.sleep(for: .seconds(2))
        XCTAssertNil(gone, "and not kept after that")
    }
}
