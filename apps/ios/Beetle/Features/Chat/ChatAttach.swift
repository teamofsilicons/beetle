import SwiftUI
import PhotosUI
import AVFoundation

/// What to add to a message, from the plus: the latest photos to pick from right there, then everything
/// else there is (ChatAdd). Out of the plus itself, as wide as a phone lets it be.
struct ChatAttachSheet: View {
    var all: [ChatAdd]
    var onPhotos: ([PhotosPickerItem]) -> Void
    var onPlus: (ChatPlus) -> Void
    @State private var picked: [PhotosPickerItem] = []
    @State private var tall: CGFloat = 390
    @Environment(\.dismiss) private var dismiss

    static var camera: Bool {
        #if DEBUG
        // `-beetle_show_camera 1`: the camera's tiles in a simulator, which has none.
        if UserDefaults.standard.bool(forKey: "beetle_show_camera") { return true }
        #endif
        return UIImagePickerController.isSourceTypeAvailable(.camera)
    }

    private func plus(_ what: ChatAdd) -> ChatPlus {
        switch what {
        case .photos: return .photos
        case .files: return .file
        case .camera: return .camera
        case .video: return .video
        case .briefcase: return .briefcase
        case .document: return .document
        case .sheet: return .sheet
        case .drawing: return .draw
        case .gif: return .gif
        case .sticker: return .sticker
        case .voice: return .voice
        }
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
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 4, alignment: .top), count: 4), spacing: 4) {
                        ForEach(all) { t in
                            Button { Feel.tick(); onPlus(plus(t)); dismiss() } label: {
                                VStack(spacing: 6) {
                                    ChatAddIcon(what: t, side: 50)
                                    Text(verbatim: t.words.name).type(Txt.small.color(Ui.secondary).weight(500)).multilineTextAlignment(.center).lineLimit(2)
                                }
                                .padding(.vertical, 8)
                                .frame(maxWidth: .infinity)
                                .contentShape(Shapes.container)
                            }
                            .accessibilityHint(t.words.about)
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
