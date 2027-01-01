import CoreGraphics

/// How the pictures of a call are laid out.
enum CallTiles {
    /// How many side by side, so that tiles come out as even as the room allows.
    static func across(_ count: Int, _ size: CGSize) -> Int {
        guard count > 1 else { return 1 }
        // The number whose tiles come closest to a camera's own shape.
        func off(_ n: Int) -> CGFloat {
            let rows = CGFloat((count + n - 1) / n)
            let r = (size.width / CGFloat(n)) / max(1, size.height / rows) / (4 / 3)
            // A last row with gaps in it is worth a little less.
            return max(r, 1 / max(r, 0.001)) + (count % n == 0 ? 0 : 0.35)
        }
        return (1...count).min { off($0) < off($1) } ?? 1
    }

    /// How large a shared screen goes out: as much as gets through and can still be read.
    static let most = CGSize(width: 1920, height: 1080)
    /// In its own shape, never larger than `most` nor than it is; even on both sides, as a video has to be.
    static func screen(_ size: CGSize, _ scale: CGFloat) -> CGSize {
        guard size.width > 0, size.height > 0 else { return most }
        let w = size.width * scale, h = size.height * scale, k = min(1, most.width / w, most.height / h)
        func even(_ v: CGFloat) -> CGFloat { max(2, (v / 2).rounded(.down) * 2) }
        return CGSize(width: even(w * k), height: even(h * k))
    }

    /// Whether a picture covers a place whole, cut at its edges, or stands in it with room beside it.
    static func fills(_ picture: CGSize, _ place: CGSize) -> Bool {
        guard picture.width > 0, picture.height > 0, place.width > 0, place.height > 0 else { return true }
        let r = picture.width / picture.height / (place.width / place.height)
        return max(r, 1 / r) < 1.9
    }
}
