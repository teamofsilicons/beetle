import AppKit
import SwiftUI

// Pictures that move (GIFs), as the Mac holds and shows them.

/// A picture that moves (a GIF): its frames, held by the NSImage that shows the first of them.
/// (NSImage can't be subclassed with an initialiser of one's own in Swift.)
private final class MovingImage: @unchecked Sendable {
    let frames: [CGImage]
    let duration: Double
    init(frames: [CGImage], duration: Double) { self.frames = frames; self.duration = duration }
}

private nonisolated(unsafe) var movingKey: UInt8 = 0

extension NSImage {
    static func moving(_ frames: [CGImage], for seconds: Double) -> NSImage {
        let first = NSImage.of(frames[0])
        objc_setAssociatedObject(first, &movingKey, MovingImage(frames: frames, duration: seconds), .OBJC_ASSOCIATION_RETAIN)
        return first
    }
    fileprivate var moving: MovingImage? { objc_getAssociatedObject(self, &movingKey) as? MovingImage }
    var moves: Bool { moving != nil }
    var frameCount: Int { max(1, moving?.frames.count ?? 1) }
    /// The first of its frames, when it moves.
    var still: NSImage { moving.map { .of($0.frames[0]) } ?? self }

    var cg: CGImage? { cgImage(forProposedRect: nil, context: nil, hints: nil) }
}

/// Draws a moving picture on a layer of its own, which SwiftUI's Image would show still.
struct AnimatedPicture: NSViewRepresentable {
    var image: NSImage
    var fit = false

    final class Screen: NSView {
        private var shown: MovingImage?

        override init(frame: NSRect) { super.init(frame: frame); wantsLayer = true; layer = CALayer(); layer?.masksToBounds = true }
        required init?(coder: NSCoder) { nil }
        override var intrinsicContentSize: NSSize { NSSize(width: NSView.noIntrinsicMetric, height: NSView.noIntrinsicMetric) }

        fileprivate func show(_ image: MovingImage, fit: Bool) {
            layer?.contentsGravity = fit ? .resizeAspect : .resizeAspectFill
            guard shown !== image else { return }
            shown = image
            layer?.contents = image.frames[0]
            if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion { return }
            let a = CAKeyframeAnimation(keyPath: "contents")
            a.values = image.frames
            a.calculationMode = .discrete
            a.duration = max(0.05, image.duration)
            a.repeatCount = .infinity
            a.isRemovedOnCompletion = false
            layer?.add(a, forKey: "frames")
        }
    }

    func makeNSView(context: Context) -> Screen { Screen(frame: .zero) }
    func updateNSView(_ v: Screen, context: Context) { if let m = image.moving { v.show(m, fit: fit) } }
}
