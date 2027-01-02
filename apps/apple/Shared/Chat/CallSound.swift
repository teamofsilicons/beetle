import AVFoundation
import Observation

/// The recording of a call, or a voicemail: played as it comes, since a long one takes a while to fetch, and keeping its
/// place when it is paused. One plays at a time.
@MainActor
@Observable
final class CallSound {
    @ObservationIgnored private let api = Beetle.api
    private(set) var playing = false
    /// How far it is, in seconds.
    private(set) var at: Double = 0
    @ObservationIgnored private var player: AVPlayer?
    @ObservationIgnored private var ticks: Any?
    @ObservationIgnored private var watches: [NSKeyValueObservation] = []
    @ObservationIgnored private var ended: NSObjectProtocol?
    @ObservationIgnored private static weak var on: CallSound?

    /// Silicon Ring keeps a recording as Opus in MP4, and makes a WAV for who can't play that.
    static let opus = AVURLAsset.isPlayableExtendedMIMEType("audio/mp4; codecs=\"Opus\"")

    func toggle(_ path: String) { if playing { player?.pause() } else { play(path) } }

    /// Plays it, from `from` or where it was.
    func play(_ path: String, from: Double? = nil) {
        guard ChatRecorder.active.isEmpty else { Toast.show("Finish recording first."); return }
        if Beetle.calls.busy { Toast.show("That plays once the call is over."); return }
        ChatPlayer.shared.stop()
        if Self.on !== self { Self.on?.player?.pause(); Self.on = self }
        do { try AudioRoom.play() } catch { Toast.show("That can’t be played right now."); return }
        let p = player ?? make(path)
        if let from { go(to: from) }
        p.play()
    }

    /// To another place in it, playing or not.
    func go(to seconds: Double) {
        at = max(0, seconds)
        player?.seek(to: CMTime(seconds: at, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
    }

    func stop() {
        guard let player else { return }
        player.pause()
        if let ticks { player.removeTimeObserver(ticks) }
        if let ended { NotificationCenter.default.removeObserver(ended) }
        ticks = nil; ended = nil; watches = []
        self.player = nil
        playing = false
        at = 0
        if Self.on === self { Self.on = nil; if !Beetle.calls.busy { AudioRoom.rest() } }
    }

    private func make(_ path: String) -> AVPlayer {
        let url = api.url(path)
        var options: [String: Any] = [:]
        // The sign-in, as every other request carries it: to Beetle only.
        if let sid = api.store.current?.sid, let host = url.host,
           let cookie = HTTPCookie(properties: [.name: "beetle_sid", .value: sid, .domain: host, .path: "/"]) { options[AVURLAssetHTTPCookiesKey] = [cookie] }
        let item = AVPlayerItem(asset: AVURLAsset(url: url, options: options))
        let p = AVPlayer(playerItem: item)
        player = p
        ticks = p.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 10), queue: .main) { [weak self] t in
            MainActor.assumeIsolated { if let self, self.playing { self.at = t.seconds } }
        }
        watches = [
            p.observe(\.timeControlStatus) { [weak self] p, _ in
                let on = p.timeControlStatus != .paused
                Task { @MainActor in if let self, self.player === p, self.playing != on { self.playing = on } }
            },
            item.observe(\.status) { [weak self] i, _ in
                guard i.status == .failed else { return }
                Task { @MainActor in
                    guard let self, self.player?.currentItem === i else { return }
                    self.stop()
                    Toast.show("That can’t be played right now.")
                }
            },
        ]
        ended = NotificationCenter.default.addObserver(forName: AVPlayerItem.didPlayToEndTimeNotification, object: item, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.player?.pause(); self?.go(to: 0) }
        }
        return p
    }
}
