import PhotosUI
import UIKit

/// A silicon asked for a photo: iOS's own picker comes up over whatever is open, and what is picked
/// goes back, made small enough to send.
@MainActor
final class PhotoAsk: NSObject, PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
    private var waiting: CheckedContinuation<[Data], Never>?
    /// They have chosen: the picker is gone while the pictures are read.
    private var picked = false
    private static var now: PhotoAsk?

    static func pick(most: Int) async -> [Data] {
        // One at a time: a second one asked for meanwhile is as good as not picked.
        let scene = Windows.frontScene
        guard now == nil, var top = scene?.windows.first(where: \.isKeyWindow)?.rootViewController ?? scene?.windows.first?.rootViewController else { return [] }
        while let over = top.presentedViewController, !over.isBeingDismissed { top = over }
        var c = PHPickerConfiguration()
        c.filter = .images
        c.selectionLimit = most
        c.preferredAssetRepresentationMode = .compatible
        let ask = PhotoAsk(), picker = PHPickerViewController(configuration: c)
        now = ask
        defer { now = nil }
        picker.delegate = ask
        picker.presentationController?.delegate = ask
        return await withCheckedContinuation { k in
            ask.waiting = k
            top.present(picker, animated: true)
            // It can go with the window or the sheet under it, and iOS says nothing then: as good as not picked.
            Task { [weak picker] in
                while ask.waiting != nil, !ask.picked {
                    try? await Task.sleep(for: .seconds(1))
                    let there = picker?.viewIfLoaded?.window?.windowScene
                    if !ask.picked, there == nil || there?.activationState == .unattached { ask.done([]) }
                }
            }
        }
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picked = true
        picker.dismiss(animated: true)
        Task {
            var out: [UIImage] = []
            for r in results where r.itemProvider.canLoadObject(ofClass: UIImage.self) {
                let image: UIImage? = await withCheckedContinuation { k in r.itemProvider.loadObject(ofClass: UIImage.self) { o, _ in k.resume(returning: o as? UIImage) } }
                if let image { out.append(image) }
            }
            done(Self.fit(out))
        }
    }

    /// Swiped away.
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { done([]) }

    private func done(_ list: [Data]) {
        waiting?.resume(returning: list)
        waiting = nil
    }

    /// Beetle takes 3 MB in one request, and a picture grows by a third on its way: made smaller
    /// together until all of them go.
    nonisolated static func fit(_ images: [UIImage], most: Int = 2_000_000) -> [Data] {
        var out: [Data] = []
        for side in [1280, 1024, 800, 640, 480, 320] as [CGFloat] {
            out = images.compactMap { small($0, side: side) }
            if out.reduce(0, { $0 + $1.count }) <= most { break }
        }
        return out
    }

    /// At most `side` pixels on its longer side.
    nonisolated static func small(_ i: UIImage, side: CGFloat = 1280) -> Data? {
        let s = min(1, side / max(i.size.width, i.size.height, 1))
        let size = CGSize(width: (i.size.width * s).rounded(), height: (i.size.height * s).rounded())
        let f = UIGraphicsImageRendererFormat()
        f.scale = 1
        return UIGraphicsImageRenderer(size: size, format: f).jpegData(withCompressionQuality: 0.75) { _ in i.draw(in: CGRect(origin: .zero, size: size)) }
    }
}
