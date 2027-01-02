import CoreGraphics
import CoreImage
import Foundation
import ImageIO
import UniformTypeIdentifiers
import Vision

/// Where a picture lies in a sticker's square, in the square's own pixels: dragged and zoomed there, then drawn the same
/// (web/stickers.js does it in the browser).
struct StickerFrame: Equatable {
    /// A sticker's picture; it is shown at 160 points.
    static let side: CGFloat = 400
    /// How far it can be zoomed in, from the whole of it.
    static let most: CGFloat = 4

    var picture: CGSize
    private(set) var zoom: CGFloat = 1
    /// The middle of the picture, from the middle of the square.
    private(set) var at = CGPoint.zero

    /// A cut-out is shown whole; a photo fills the square.
    init(_ picture: CGSize, whole: Bool) {
        self.picture = picture
        if !whole { zoom = min(Self.most, max(picture.width, picture.height) / max(1, min(picture.width, picture.height))) }
    }

    var rect: CGRect {
        let by = Self.side / max(1, max(picture.width, picture.height)) * zoom
        let w = picture.width * by, h = picture.height * by
        return CGRect(x: Self.side / 2 + at.x - w / 2, y: Self.side / 2 + at.y - h / 2, width: w, height: h)
    }

    mutating func zoom(to z: CGFloat) { zoom = min(Self.most, max(1, z)); move(to: at) }

    /// Some of it always stays in the square.
    mutating func move(to p: CGPoint) {
        let r = rect
        func kept(_ v: CGFloat, _ long: CGFloat) -> CGFloat { let far = (long + Self.side) / 2 - 40; return min(far, max(-far, v)) }
        at = CGPoint(x: kept(p.x, r.width), y: kept(p.y, r.height))
    }
}

enum StickerCut {
    /// The picture, the right way up and no larger than there is use for.
    static func open(_ data: Data) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        return CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 1024,
        ] as CFDictionary)
    }

    /// What the picture is of, without its background, found on this device. Nil where nothing stands out from it.
    static func out(_ picture: CGImage) async -> CGImage? {
        await Task.detached(priority: .userInitiated) {
            let ask = VNGenerateForegroundInstanceMaskRequest()
            let on = VNImageRequestHandler(cgImage: picture)
            guard (try? on.perform([ask])) != nil, let found = ask.results?.first, !found.allInstances.isEmpty,
                  let cut = try? found.generateMaskedImage(ofInstances: found.allInstances, from: on, croppedToInstancesExtent: true) else { return nil }
            let image = CIImage(cvPixelBuffer: cut)
            return CIContext().createCGImage(image, from: image.extent)
        }.value
    }

    static func png(_ picture: CGImage, _ frame: StickerFrame) -> Data? {
        let side = Int(StickerFrame.side), r = frame.rect
        guard let g = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        g.interpolationQuality = .high
        g.draw(picture, in: CGRect(x: r.minX, y: StickerFrame.side - r.maxY, width: r.width, height: r.height))
        let data = NSMutableData()
        guard let made = g.makeImage(), let to = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(to, made, nil)
        return CGImageDestinationFinalize(to) ? data as Data : nil
    }
}
