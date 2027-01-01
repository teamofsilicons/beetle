import AVKit
import SwiftUI

// ---------- full screen: a picture, or a video ----------

struct ChatViewer: View {
    var a: Attachment
    @Environment(\.dismiss) private var dismiss
    @State private var sharing: ChatShareItem?
    @State private var drag: CGFloat = 0
    @State private var zoomed = false

    var body: some View {
        let fade = max(0.35, 1 - abs(drag) / 420)
        ZStack {
            Color.black.opacity(fade).ignoresSafeArea()
            Group {
                if a.kind == "video" { ChatVideo(a: a) } else { ChatZoomPicture(a: a, zoomed: $zoomed).dragsOut(a) }
            }
            .offset(y: drag)
            .scaleEffect(max(0.86, 1 - abs(drag) / 1800))
            .ignoresSafeArea(edges: a.kind == "video" ? [] : .all)
        }
        // Pulled down (or up), it goes back to the chat.
        .simultaneousGesture(DragGesture(minimumDistance: 24).onChanged { g in
            guard !zoomed, abs(g.translation.height) > abs(g.translation.width) else { return }
            drag = g.translation.height
        }.onEnded { g in
            guard !zoomed else { drag = 0; return }
            if abs(drag) > 120 || abs(g.predictedEndTranslation.height) > 500 && abs(drag) > 30 { dismiss() } else {
                withAnimation(.spring(response: 0.32, dampingFraction: 0.8)) { drag = 0 }
            }
        })
        .overlay(alignment: .top) {
            HStack {
                IconBtn(Ph.x, "Close", tint: .white, background: .white.opacity(0.16)) { dismiss() }
                Spacer()
                if a.kind != "gif" {
                    IconBtn(Ph.shareNetwork, "Share or save", tint: .white, background: .white.opacity(0.16)) {
                        Task { sharing = await ChatShareItem.of(a) }
                    }
                }
            }
            .padding(.horizontal, 12).padding(.top, 6)
            .opacity(drag == 0 ? 1 : 0)
        }
        .sheet(item: $sharing) { ChatShare(items: [$0.url]).presentationDetents([.medium, .large]) }
        .presentationBackground(.clear)
        .statusBarHidden()
    }
}

private struct ChatVideo: View {
    var a: Attachment
    @State private var player: AVPlayer?
    @State private var problem: String?

    var body: some View {
        ZStack {
            if let player { VideoPlayer(player: player) } else if let problem {
                Text(problem).type(Txt.small.color(.white.opacity(0.8))).multilineTextAlignment(.center).padding(32)
            } else {
                Dots(color: .white)
            }
        }
        .padding(.top, 52)
        .task {
            do {
                let file = try await ChatFiles.local(a)
                ChatPlayer.shared.stop()
                try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
                let p = AVPlayer(url: file)
                player = p
                p.play()
            } catch {
                problem = (error as? ApiError)?.saying ?? "That video can’t be played."
            }
        }
        .onDisappear { player?.pause() }
    }
}

/// A picture that can be pinched and double-tapped larger.
private struct ChatZoomPicture: View {
    var a: Attachment
    @Binding var zoomed: Bool
    @State private var image: UIImage?

    var body: some View {
        ZStack {
            if let image { ChatZoom(image: image, zoomed: $zoomed) } else {
                // What the chat showed, until the whole picture is here.
                ChatPicture(a: a, preview: a.kind == "gif", pixels: 720, fit: true)
            }
        }
        .task {
            if let file = ChatFiles.localFile(a), let d = try? Data(contentsOf: file) { image = Pictures.decode(d, pixels: 0); return }
            image = await Pictures.shared.image(chatSrc(a), pixels: 0)
        }
        .accessibilityLabel(a.name.isBlank ? "Picture" : a.name)
    }
}

private struct ChatZoom: UIViewRepresentable {
    var image: UIImage
    @Binding var zoomed: Bool

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> UIScrollView {
        let s = UIScrollView()
        s.delegate = context.coordinator
        s.maximumZoomScale = 5
        s.minimumZoomScale = 1
        s.showsVerticalScrollIndicator = false
        s.showsHorizontalScrollIndicator = false
        s.contentInsetAdjustmentBehavior = .never
        s.backgroundColor = .clear
        s.bouncesZoom = true
        // The system would blur the picture's top, as under a bar.
        if #available(iOS 26.0, *) { s.topEdgeEffect.isHidden = true; s.bottomEdgeEffect.isHidden = true }
        let v = UIImageView(image: image)
        v.contentMode = .scaleAspectFit
        v.translatesAutoresizingMaskIntoConstraints = false
        s.addSubview(v)
        NSLayoutConstraint.activate([
            v.leadingAnchor.constraint(equalTo: s.contentLayoutGuide.leadingAnchor), v.trailingAnchor.constraint(equalTo: s.contentLayoutGuide.trailingAnchor),
            v.topAnchor.constraint(equalTo: s.contentLayoutGuide.topAnchor), v.bottomAnchor.constraint(equalTo: s.contentLayoutGuide.bottomAnchor),
            v.widthAnchor.constraint(equalTo: s.frameLayoutGuide.widthAnchor), v.heightAnchor.constraint(equalTo: s.frameLayoutGuide.heightAnchor),
        ])
        context.coordinator.view = v
        let twice = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.twice(_:)))
        twice.numberOfTapsRequired = 2
        s.addGestureRecognizer(twice)
        return s
    }

    func updateUIView(_ s: UIScrollView, context: Context) {
        context.coordinator.parent = self
        if context.coordinator.view?.image !== image { context.coordinator.view?.image = image }
    }

    final class Coordinator: NSObject, UIScrollViewDelegate {
        var parent: ChatZoom
        weak var view: UIImageView?
        init(_ p: ChatZoom) { parent = p }

        func viewForZooming(in scrollView: UIScrollView) -> UIView? { view }

        func scrollViewDidZoom(_ scrollView: UIScrollView) {
            let z = scrollView.zoomScale > 1.01
            if z != parent.zoomed { parent.zoomed = z }
        }

        @objc func twice(_ g: UITapGestureRecognizer) {
            guard let s = g.view as? UIScrollView else { return }
            if s.zoomScale > 1.01 { s.setZoomScale(1, animated: true); return }
            let p = g.location(in: view)
            let w = s.bounds.width / 2.5, h = s.bounds.height / 2.5
            s.zoom(to: CGRect(x: p.x - w / 2, y: p.y - h / 2, width: w, height: h), animated: true)
        }
    }
}

/// The phone's own share sheet for a file: save it, send it on, open it elsewhere.
struct ChatShare: UIViewControllerRepresentable {
    var items: [Any]

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }

    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}
