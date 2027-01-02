import SwiftUI
import AVFoundation

/// The Mac's camera (or a phone nearby, as the system offers it): a photo, or a video, taken now.
@MainActor
@Observable
final class CameraModel: NSObject, AVCapturePhotoCaptureDelegate, AVCaptureFileOutputRecordingDelegate {
    enum State: Equatable { case starting, ready, refused, none }
    private(set) var state = State.starting
    private(set) var cameras: [AVCaptureDevice] = []
    private(set) var camera: AVCaptureDevice?
    private(set) var recording: Date?
    private(set) var silent = false
    /// What was taken, to look at before it goes with the message.
    var taken: URL?
    var video = false { didSet { if oldValue != video { Task { await sound() } } } }

    @ObservationIgnored let session = AVCaptureSession()
    @ObservationIgnored private let photo = AVCapturePhotoOutput()
    @ObservationIgnored private let movie = AVCaptureMovieFileOutput()
    @ObservationIgnored private var audio: AVCaptureDeviceInput?

    func start() async {
        guard await AVCaptureDevice.requestAccess(for: .video) else { state = .refused; return }
        cameras = AVCaptureDevice.DiscoverySession(deviceTypes: [.builtInWideAngleCamera, .external, .continuityCamera, .deskViewCamera], mediaType: .video, position: .unspecified).devices
        guard let first = AVCaptureDevice.default(for: .video) ?? cameras.first else { state = .none; return }
        session.beginConfiguration()
        session.sessionPreset = .high
        if session.canAddOutput(photo) { session.addOutput(photo) }
        if session.canAddOutput(movie) { session.addOutput(movie) }
        session.commitConfiguration()
        use(first)
        await run(true)
        state = .ready
    }

    func use(_ d: AVCaptureDevice) {
        guard let input = try? AVCaptureDeviceInput(device: d) else { state = .none; return }
        session.beginConfiguration()
        for i in session.inputs where i !== audio { session.removeInput(i) }
        if session.canAddInput(input) { session.addInput(input); camera = d }
        session.commitConfiguration()
    }

    /// The microphone is asked for only when a video is about to be taken.
    private func sound() async {
        guard video, audio == nil else { return }
        guard await AVCaptureDevice.requestAccess(for: .audio), let mic = AVCaptureDevice.default(for: .audio), let input = try? AVCaptureDeviceInput(device: mic) else { silent = true; return }
        session.beginConfiguration()
        if session.canAddInput(input) { session.addInput(input); audio = input }
        session.commitConfiguration()
    }

    private func run(_ on: Bool) async {
        let s = session
        await Task.detached { if on { s.startRunning() } else { s.stopRunning() } }.value
    }

    func press() {
        if video {
            if recording != nil { movie.stopRecording(); return }
            recording = Date()
            movie.startRecording(to: ChatFiles.place(named: "video-\(Int(Date().timeIntervalSince1970)).mov"), recordingDelegate: self)
        } else {
            photo.capturePhoto(with: AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg]), delegate: self)
        }
    }

    func stop() {
        if recording != nil { movie.stopRecording() }
        Task { await run(false) }
    }

    nonisolated func photoOutput(_ o: AVCapturePhotoOutput, didFinishProcessingPhoto p: AVCapturePhoto, error: (any Error)?) {
        let data = p.fileDataRepresentation()
        Task { @MainActor in
            guard let data, let file = ChatFiles.write(data, named: "photo-\(Int(Date().timeIntervalSince1970)).jpg") else { Toast.show("That photo couldn’t be taken."); return }
            taken = file
        }
    }

    nonisolated func fileOutput(_ o: AVCaptureFileOutput, didFinishRecordingTo url: URL, from: [AVCaptureConnection], error: (any Error)?) {
        Task { @MainActor in recording = nil; taken = url }
    }
}

struct ChatCamera: View {
    /// A file taken and wanted, or nil when it was closed.
    var done: (URL?) -> Void
    @State private var c = CameraModel()

    var body: some View {
        VStack(spacing: 0) {
            ZStack {
                Color.black
                switch c.state {
                case .starting: Dots(color: .white.opacity(0.7))
                case .refused:
                    VStack(spacing: 12) {
                        Text("Beetle can’t use the camera").type(Txt.title.color(.white))
                        Text("Allow it in System Settings, Privacy & Security, Camera.").type(Txt.small.color(.white.opacity(0.7)))
                        Btn("Open System Settings", look: .secondary) { NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Camera")!) }
                    }
                case .none: Text("This Mac has no camera.").type(Txt.body.color(.white))
                case .ready:
                    if let u = c.taken {
                        if u.pathExtension == "mov" { CameraReplay(url: u) } else if let i = NSImage(contentsOf: u) { Image(nsImage: i).resizable().scaledToFit() }
                    } else { CameraPreview(session: c.session) }
                }
                if let since = c.recording {
                    TimelineView(.periodic(from: since, by: 0.5)) { t in
                        Text(When.duration(ms: Int(max(0, t.date.timeIntervalSince(since)) * 1000))).type(Txt.label.color(.white)).monospacedDigit()
                            .padding(.horizontal, 10).padding(.vertical, 4).background(Ui.dangerFill, in: Shapes.avatar)
                    }
                    .frame(maxHeight: .infinity, alignment: .top).padding(12)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity).clipped()
            HStack {
                Btn("Cancel", look: .ghost) { done(nil) }.keyboardShortcut(.cancelAction)
                Spacer()
                if c.taken == nil {
                    if c.cameras.count > 1 && c.recording == nil {
                        Menu {
                            ForEach(c.cameras, id: \.uniqueID) { d in Button(d.localizedName) { c.use(d) } }
                        } label: { PhIcon(Ph.cameraRotate, size: 18).frame(width: 32, height: 32).aloneInMenu() }
                            .menuStyle(.button).buttonStyle(RoundPress()).menuIndicator(.hidden).fixedSize().accessibilityLabel("Camera")
                    }
                } else {
                    Btn("Take again", look: .ghost) { c.taken = nil }
                    Btn("Add", look: .primary) { done(c.taken) }.keyboardShortcut(.defaultAction)
                }
            }
            .overlay {
                if c.taken == nil && c.state == .ready {
                    HStack(spacing: 14) {
                        if c.recording == nil { Segments([(false, "Photo"), (true, "Video")], $c.video) }
                        Button { c.press() } label: {
                            ZStack {
                                Circle().strokeBorder(Ui.borderStrong, lineWidth: 2)
                                if c.recording != nil { RoundedRectangle(cornerRadius: 4).fill(Ui.danger).frame(width: 14, height: 14) } else { Circle().fill(c.video ? Ui.danger : Ui.ink).padding(5) }
                            }
                            .frame(width: 38, height: 38)
                        }
                        .buttonStyle(PlainPress()).keyboardShortcut(.space, modifiers: [])
                        .accessibilityLabel(c.video ? (c.recording == nil ? "Record" : "Stop") : "Take the photo")
                    }
                }
            }
            .padding(.horizontal, 14).frame(height: 62)
            if c.silent && c.video { Text("No sound: Beetle can’t use the microphone.").type(Txt.tiny).padding(.bottom, 8) }
        }
        .sheetSize(width: 640, height: c.silent && c.video ? 506 : 482)
        .background(Ui.background)
        .task { await c.start() }
        .onDisappear { c.stop() }
    }
}

private struct CameraPreview: NSViewRepresentable {
    var session: AVCaptureSession
    func makeNSView(context: Context) -> NSView {
        let v = NSView()
        let l = AVCaptureVideoPreviewLayer(session: session)
        l.videoGravity = .resizeAspectFill
        // As in a mirror, as every camera app on a Mac shows it.
        if let c = l.connection, c.isVideoMirroringSupported { c.automaticallyAdjustsVideoMirroring = false; c.isVideoMirrored = true }
        v.layer = l
        v.wantsLayer = true
        return v
    }
    func updateNSView(_ v: NSView, context: Context) {}
}

/// The video just taken, over and over.
private struct CameraReplay: NSViewRepresentable {
    var url: URL
    func makeNSView(context: Context) -> NSView {
        let player = AVQueuePlayer()
        context.coordinator.loop = AVPlayerLooper(player: player, templateItem: AVPlayerItem(url: url))
        let v = NSView()
        let l = AVPlayerLayer(player: player)
        v.layer = l
        v.wantsLayer = true
        player.play()
        context.coordinator.player = player
        return v
    }
    func updateNSView(_ v: NSView, context: Context) {}
    static func dismantleNSView(_ v: NSView, coordinator: Holder) { coordinator.player?.pause() }
    func makeCoordinator() -> Holder { Holder() }
    final class Holder { var loop: AVPlayerLooper?; var player: AVQueuePlayer? }
}
