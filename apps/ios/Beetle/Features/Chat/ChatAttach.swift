import SwiftUI
import PhotosUI
import AVFoundation

/// What to add to a message, from the plus: the latest photos to pick from right there, then the
/// camera, the library, files and Briefcase. Out of the plus itself, as wide as a phone lets it be.
struct ChatAttachSheet: View {
    var briefcase: Bool
    var gifs: Bool
    var stickers = false
    var onPhotos: ([PhotosPickerItem]) -> Void
    var onPlus: (ChatPlus) -> Void
    @State private var picked: [PhotosPickerItem] = []
    @State private var tall: CGFloat = 390
    @Environment(\.dismiss) private var dismiss

    private struct Tile: Identifiable { var plus: ChatPlus; var icon: String; var label: String; var id: String { label } }

    static var camera: Bool {
        #if DEBUG
        // `-beetle_show_camera 1`: the camera's tiles in a simulator, which has none.
        if UserDefaults.standard.bool(forKey: "beetle_show_camera") { return true }
        #endif
        return UIImagePickerController.isSourceTypeAvailable(.camera)
    }

    private var tiles: [Tile] {
        var out: [Tile] = []
        if Self.camera { out += [Tile(plus: .camera, icon: Ph.camera, label: "Photo"), Tile(plus: .video, icon: Ph.videoCamera, label: "Video")] }
        out += [Tile(plus: .photos, icon: Ph.images, label: "Library"), Tile(plus: .file, icon: Ph.file, label: "File")]
        if briefcase { out.append(Tile(plus: .briefcase, icon: Ph.briefcase, label: "Briefcase")) }
        if gifs { out.append(Tile(plus: .gif, icon: Ph.gif, label: "GIF")) }
        if stickers { out.append(Tile(plus: .sticker, icon: Ph.sticker, label: "Sticker")) }
        out.append(Tile(plus: .draw, icon: Ph.scribbleLoop, label: "Draw"))
        return out
    }

    var body: some View {
        // (It scrolls where it does not fit: a phone on its side, or very large text.)
        ScrollView {
            menu.padding(.bottom, 14).onGeometryChange(for: CGFloat.self) { $0.size.height } action: { tall = $0 }
        }
        .scrollBounceBehavior(.basedOnSize)
        .frame(idealWidth: 380, idealHeight: tall)
        .presentationBackground(Ui.background)
    }

    private var menu: some View {
        VStack(spacing: 0) {
            PhotosPicker(selection: $picked, maxSelectionCount: 100, selectionBehavior: .continuousAndOrdered, matching: .any(of: [.images, .videos]), preferredItemEncoding: .compatible) { EmptyView() }
                .photosPickerStyle(.compact)
                .photosPickerDisabledCapabilities([.selectionActions, .search, .collectionNavigation, .stagingArea])
                .photosPickerAccessoryVisibility(.hidden, edges: .all)
                .frame(height: 148)
                .accessibilityLabel("Latest photos and videos")
            ZStack {
                if picked.isEmpty {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: tiles.count > 4 ? 3 : max(2, tiles.count)), spacing: 6) {
                        ForEach(tiles) { t in
                            Button { Feel.tick(); onPlus(t.plus); dismiss() } label: {
                                VStack(spacing: 5) {
                                    PhIcon(t.icon, size: 25, tint: Ui.ink)
                                    Text(verbatim: t.label).type(Txt.small.color(Ui.secondary).weight(500))
                                }
                                .frame(maxWidth: .infinity).frame(minHeight: 76)
                                .background(Ui.muted, in: Shapes.container)
                                .contentShape(Shapes.container)
                            }
                            .buttonStyle(.plain)
                            .hoverEffect(.highlight)
                        }
                    }
                    .transition(.opacity)
                } else {
                    Btn(picked.count == 1 ? "Add 1" : "Add \(picked.count)", look: .accent, big: true, stretch: true) {
                        onPhotos(picked)
                        dismiss()
                    }
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .padding(.horizontal, 14).padding(.top, 12)
            .animation(.snappy(duration: 0.22), value: picked.isEmpty)
        }
    }
}

/// The phone's camera, once it may be used.
@MainActor
enum ChatCameraAccess {
    /// Asked by the system the first time; when it was refused, where to change that is said instead.
    static func ok(video: Bool) async -> Bool {
        guard await allowed(.video) else { Toast.show("Beetle can’t use the camera. Allow it in Settings."); return false }
        if video, !(await allowed(.audio)) { Toast.show("The video will have no sound: Beetle can’t use the microphone.") }
        return true
    }

    private static func allowed(_ t: AVMediaType) async -> Bool {
        switch AVCaptureDevice.authorizationStatus(for: t) {
        case .authorized: return true
        case .notDetermined: return await AVCaptureDevice.requestAccess(for: t)
        default: return false
        }
    }
}
