import SwiftUI
#if os(macOS)
import AppKit
typealias NativeImage = NSImage
typealias NativeFont = NSFont
typealias NativeColor = NSColor
typealias NativeFontDescriptor = NSFontDescriptor
#else
import UIKit
typealias NativeImage = UIImage
typealias NativeFont = UIFont
typealias NativeColor = UIColor
typealias NativeFontDescriptor = UIFontDescriptor
#endif

// The pictures and fonts of whichever device this is, under one name, so that what draws with them is
// written once. Each app adds how it shows a moving picture (`AnimatedPicture`, `moves`, `still`).

extension Image {
    init(native: NativeImage) {
        #if os(macOS)
        self.init(nsImage: native)
        #else
        self.init(uiImage: native)
        #endif
    }
}

extension NativeImage {
    /// As large as its pixels.
    static func of(_ cg: CGImage) -> NativeImage {
        #if os(macOS)
        NSImage(cgImage: cg, size: NSSize(width: cg.width, height: cg.height))
        #else
        UIImage(cgImage: cg)
        #endif
    }

    /// A picture drawn here, from its top left corner. `scale` is how many pixels a point has; nil for the screen's own.
    static func drawn(_ size: CGSize, scale: CGFloat? = nil, opaque: Bool = false, _ draw: (CGContext) -> Void) -> NativeImage {
        #if os(macOS)
        let s = scale ?? 2
        guard let g = CGContext(data: nil, width: Int(size.width * s), height: Int(size.height * s), bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                bitmapInfo: (opaque ? CGImageAlphaInfo.noneSkipLast : .premultipliedLast).rawValue) else { return NSImage() }
        g.translateBy(x: 0, y: CGFloat(g.height))
        g.scaleBy(x: s, y: -s)
        draw(g)
        return g.makeImage().map { NSImage(cgImage: $0, size: size) } ?? NSImage()
        #else
        let f = UIGraphicsImageRendererFormat()
        if let scale { f.scale = scale }
        f.opaque = opaque
        return UIGraphicsImageRenderer(size: size, format: f).image { draw($0.cgContext) }
        #endif
    }

    func jpeg(_ quality: CGFloat) -> Data? {
        #if os(macOS)
        cgImage(forProposedRect: nil, context: nil, hints: nil).flatMap { NSBitmapImageRep(cgImage: $0).representation(using: .jpeg, properties: [.compressionFactor: quality]) }
        #else
        jpegData(compressionQuality: quality)
        #endif
    }
}

extension Color {
    /// Its red, green and blue, as it is drawn now.
    var parts: (CGFloat, CGFloat, CGFloat)? {
        #if os(macOS)
        guard let c = NSColor(self).usingColorSpace(.sRGB) else { return nil }
        return (c.redComponent, c.greenComponent, c.blueComponent)
        #else
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        return UIColor(self).getRed(&r, green: &g, blue: &b, alpha: &a) ? (r, g, b) : nil
        #endif
    }
}
