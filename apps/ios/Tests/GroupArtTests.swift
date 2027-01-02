import XCTest
import ImageIO
import UniformTypeIdentifiers
@testable import Beetle

/// The pictures a group can have, as they are made here (GroupPicture.swift).
final class GroupArtTests: XCTestCase {
    private func drawn(_ w: Int, _ h: Int, _ type: UTType = .png) -> Data {
        let g = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        // Blue, with a red square in the middle.
        g.setFillColor(red: 0, green: 0, blue: 1, alpha: 1); g.fill(CGRect(x: 0, y: 0, width: w, height: h))
        let s = min(w, h)
        g.setFillColor(red: 1, green: 0, blue: 0, alpha: 1); g.fill(CGRect(x: (w - s) / 2, y: (h - s) / 2, width: s, height: s))
        let out = NSMutableData(), to = CGImageDestinationCreateWithData(out, type.identifier as CFString, 1, nil)!
        CGImageDestinationAddImage(to, g.makeImage()!, nil); CGImageDestinationFinalize(to)
        return out as Data
    }
    private func read(_ d: Data) -> (w: Int, h: Int, at: (Int, Int) -> [UInt8])? {
        guard let src = CGImageSourceCreateWithData(d as CFData, nil), let i = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return nil }
        var px = [UInt8](repeating: 0, count: i.width * i.height * 4)
        let g = CGContext(data: &px, width: i.width, height: i.height, bitsPerComponent: 8, bytesPerRow: i.width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        g.draw(i, in: CGRect(x: 0, y: 0, width: i.width, height: i.height))
        let bytes = Array(UnsafeBufferPointer(start: g.data!.assumingMemoryBound(to: UInt8.self), count: px.count))
        return (i.width, i.height, { x, y in Array(bytes[((y * i.width + x) * 4)..<((y * i.width + x) * 4 + 3)]) })
    }

    func testAPhotoIsItsMiddle() throws {
        for (w, h) in [(2400, 800), (800, 2400), (300, 300)] {
            let made = try XCTUnwrap(GroupArt.photo(drawn(w, h)))
            XCTAssertEqual(made.mime, "image/jpeg")
            let p = try XCTUnwrap(read(made.data))
            XCTAssertEqual([p.w, p.h], [512, 512])
            // Only the red of the middle is left, to its very edges.
            for (x, y) in [(8, 8), (503, 8), (256, 256), (8, 503)] { let c = p.at(x, y); XCTAssertTrue(c[0] > 200 && c[2] < 90, "\(w)x\(h) at \(x),\(y): \(c)") }
        }
        XCTAssertNil(GroupArt.photo(Data("not a picture".utf8)))
    }

    func testASmallGifStaysAsItIs() throws {
        let gif = drawn(64, 32, .gif)
        let made = try XCTUnwrap(GroupArt.photo(gif))
        XCTAssertEqual(made.mime, "image/gif")
        XCTAssertEqual(made.data, gif)
    }

    func testAnEmojiStandsInTheMiddleOfItsColour() throws {
        let hex = GroupArt.colours[2].hex
        let p = try XCTUnwrap(GroupArt.emoji("🌱", on: hex).flatMap(read))
        XCTAssertEqual([p.w, p.h], [512, 512])
        let ground = [UInt8((hex >> 16) & 0xFF), UInt8((hex >> 8) & 0xFF), UInt8(hex & 0xFF)]
        XCTAssertEqual(p.at(4, 4), ground)
        var left = 512, right = 0, top = 512, bottom = 0
        for y in stride(from: 0, to: 512, by: 2) { for x in stride(from: 0, to: 512, by: 2) where zip(p.at(x, y), ground).contains(where: { abs(Int($0) - Int($1)) > 24 }) { left = min(left, x); right = max(right, x); top = min(top, y); bottom = max(bottom, y) } }
        XCTAssertEqual(Double(left + right) / 2, 256, accuracy: 12)
        XCTAssertEqual(Double(top + bottom) / 2, 256, accuracy: 12)
        XCTAssertTrue((150...330).contains(bottom - top), "\(bottom - top)")
    }

    func testTheLastEmojiTyped() {
        XCTAssertEqual(GroupArt.last(in: "ab🎉"), "🎉")
        XCTAssertEqual(GroupArt.last(in: "🎉👩🏽‍🌾"), "👩🏽‍🌾")
        XCTAssertEqual(GroupArt.last(in: "🇳🇴 x"), "🇳🇴")
        XCTAssertEqual(GroupArt.last(in: "❤️"), "❤️")
        XCTAssertNil(GroupArt.last(in: "12 # words"))
    }
}
