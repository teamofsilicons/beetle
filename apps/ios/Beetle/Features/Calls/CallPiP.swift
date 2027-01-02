import AVKit
import LiveKit
import SwiftUI

/// The other person's camera in a small window over other apps, while the call goes on behind them. iOS brings it
/// up by itself as Beetle leaves the screen, out of the place their picture has there.
@MainActor
final class CallPiP: NSObject {
    static let shared = CallPiP()

    /// It is up now.
    private(set) var shows = false
    /// It is, or would come up as Beetle leaves the screen.
    var mayShow: Bool { shows || controller?.isPictureInPicturePossible == true }

    private var controller: AVPictureInPictureController?
    private weak var place: UIView?
    private var track: (any VideoTrack)?
    private let page = AVPictureInPictureVideoCallViewController()
    private lazy var picture: VideoView = {
        let v = VideoView()
        // Nothing else may draw while the app is behind.
        v.renderMode = .sampleBuffer
        v.layoutMode = .fill
        v.mirrorMode = .off
        v.frame = page.view.bounds
        v.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        page.view.addSubview(v)
        return v
    }()

    /// Where their picture is on Beetle's own page.
    fileprivate func put(_ v: UIView) {
        guard place !== v else { return }
        place = v
        // The call moved to another of Beetle's windows on an iPad, which shows it: the small one goes.
        if shows, UIApplication.shared.applicationState == .active { controller?.stopPictureInPicture() }
        ready()
    }
    fileprivate func gone(_ v: UIView) { if place === v { place = nil; if !shows { controller = nil } } }

    /// Whose picture: a screen that is shown, else the first camera that is on. None: the window goes.
    func follow(_ calls: Calls) {
        let feed = calls.busy ? calls.seen.flatMap { calls.feed(of: $0) } ?? calls.faces.lazy.compactMap { calls.feed(of: $0) }.first { $0.track != nil } : nil
        let next = feed?.track
        guard next !== track else { return }
        track = next
        picture.layoutMode = feed?.screen == true ? .fit : .fill
        if shows { picture.track = next }
        if next == nil { controller?.stopPictureInPicture(); if !shows { controller = nil } } else { ready() }
    }

    func close() { if shows { controller?.stopPictureInPicture() } }

    private func ready() {
        guard AVPictureInPictureController.isPictureInPictureSupported(), let place, let track, !shows else { return }
        if let d = (track as Track).dimensions, d.width > 0, d.height > 0 { page.preferredContentSize = CGSize(width: Int(d.width), height: Int(d.height)) }
        guard controller?.contentSource?.activeVideoCallSourceView !== place else { return }
        let c = AVPictureInPictureController(contentSource: .init(activeVideoCallSourceView: place, contentViewController: page))
        c.canStartPictureInPictureAutomaticallyFromInline = true
        c.delegate = self
        controller = c
    }
}

extension CallPiP: @preconcurrency AVPictureInPictureControllerDelegate {
    func pictureInPictureControllerWillStartPictureInPicture(_ c: AVPictureInPictureController) { shows = true; picture.track = track }
    func pictureInPictureController(_ c: AVPictureInPictureController, failedToStartPictureInPictureWithError error: Error) {
        callLog("picture in picture did not start: \(error.localizedDescription)")
        shows = false; picture.track = nil
    }
    func pictureInPictureControllerDidStopPictureInPicture(_ c: AVPictureInPictureController) {
        shows = false; picture.track = nil
        if track == nil || place == nil { controller = nil } else { ready() }
        // Closed with its own button while Beetle is behind: the camera goes off there too.
        if UIApplication.shared.applicationState == .background { Beetle.calls.cameraLeaves() }
    }
    func pictureInPictureController(_ c: AVPictureInPictureController, restoreUserInterfaceForPictureInPictureStopWithCompletionHandler done: @escaping (Bool) -> Void) {
        if Beetle.calls.busy { Beetle.calls.expanded = true }
        done(true)
    }
}

/// Behind their picture: where picture in picture comes out of, and goes back into.
struct CallPiPPlace: UIViewRepresentable {
    func makeUIView(context: Context) -> Place { let v = Place(); v.isUserInteractionEnabled = false; return v }
    func updateUIView(_ v: Place, context: Context) {}
    static func dismantleUIView(_ v: Place, coordinator: ()) { CallPiP.shared.gone(v) }

    final class Place: UIView {
        override func didMoveToWindow() {
            super.didMoveToWindow()
            if window != nil { CallPiP.shared.put(self) }
        }
    }
}
