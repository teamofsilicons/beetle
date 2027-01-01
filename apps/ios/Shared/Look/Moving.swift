import SwiftUI
import UIKit

// Pictures that move (GIFs), as the iPhone holds and shows them.

extension UIImage {
    static func moving(_ frames: [CGImage], for seconds: Double) -> UIImage { animatedImage(with: frames.map { UIImage(cgImage: $0) }, duration: seconds) ?? .of(frames[0]) }
    var moves: Bool { images != nil }
    var frameCount: Int { max(1, images?.count ?? 1) }
    /// The first of its frames, when it moves.
    var still: UIImage { images?.first ?? self }
}

/// A picture that moves (a GIF), which SwiftUI's own Image would show still.
struct AnimatedPicture: UIViewRepresentable {
    var image: UIImage
    var fit = false

    func makeUIView(context: Context) -> UIImageView {
        let v = UIImageView()
        v.clipsToBounds = true
        v.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        v.setContentCompressionResistancePriority(.defaultLow, for: .vertical)
        v.setContentHuggingPriority(.defaultLow, for: .horizontal)
        v.setContentHuggingPriority(.defaultLow, for: .vertical)
        return v
    }

    func updateUIView(_ v: UIImageView, context: Context) {
        v.contentMode = fit ? .scaleAspectFit : .scaleAspectFill
        if v.image !== image { v.image = image }
    }
}
