import SwiftUI

/// What can be added to a message from the plus: the same on every app, in the same order, each with its icon and
/// its colour (web/tab/tab.js addItems). A phone has photos and files, and a camera for both, apart.
enum ChatAdd: String, CaseIterable, Identifiable {
    case photos, files, camera, video, briefcase, document, sheet, drawing, gif, sticker, voice

    var id: String { rawValue }

    var icon: String {
        switch self {
        case .photos: return Ph.image
        #if os(macOS)
        case .files: return Ph.image
        #else
        case .files: return Ph.file
        #endif
        case .camera: return Ph.camera
        case .video: return Ph.videoCamera
        case .briefcase: return Ph.briefcase
        case .document: return Ph.fileText
        case .sheet: return Ph.table
        case .drawing: return Ph.scribbleLoop
        case .gif: return Ph.gif
        case .sticker: return Ph.sticker
        case .voice: return Ph.microphone
        }
    }

    var tone: Ui.Tone {
        switch self {
        case .photos, .files, .drawing, .voice: return Ui.blue
        case .camera, .video: return Ui.coral
        case .briefcase: return Ui.amber
        case .document: return Ui.violet
        case .sheet: return Ui.green
        case .gif: return Ui.rose
        case .sticker: return Ui.orange
        }
    }

    /// Its name, and a few words about it where there is room for them.
    var words: (name: String, about: String) {
        switch self {
        case .photos: return ("Photos", "From this device")
        #if os(macOS)
        case .files: return ("Photo or file", "From this Mac")
        #else
        case .files: return ("File", "From this device")
        #endif
        case .camera: return ("Camera", "Take a photo or a video")
        case .video: return ("Video", "Film one now")
        case .briefcase: return ("Briefcase", "A file you keep there")
        case .document: return ("New document", "Written beside the chat")
        case .sheet: return ("New sheet", "Filled in beside the chat")
        case .drawing: return ("Drawing", "Draw it instead")
        case .gif: return ("GIF", "Search for one")
        case .sticker: return ("Sticker", "From your packs, or a new one")
        case .voice: return ("Voice note", "Say it instead")
        }
    }

    /// Those this chat, this sign-in and this Beetle have. What only some devices have (`without`) is left out by them.
    @MainActor static func offered(in m: ChatModel, without: Set<ChatAdd> = []) -> [ChatAdd] {
        let kinds = ChatKind.offered(in: m), access = Access.shared
        return allCases.filter {
            if without.contains($0) { return false }
            switch $0 {
            case .briefcase: return !m.guest && access.offers("briefcase")
            case .document: return !m.guest && access.apps.apps["write"]?.state == .allowed
            case .sheet: return !m.guest && access.apps.apps["calc"]?.state == .allowed
            case .gif: return kinds.contains(.gif)
            case .sticker: return kinds.contains(.sticker)
            case .voice: return !m.standard.hides("voice")
            default: return true
            }
        }
    }

    /// A new document or sheet: its link waits in the message, and it opens (`open`) to be written in
    /// (web/dock.js make).
    @MainActor static func make(_ what: ChatAdd, in m: ChatModel, open: @escaping (String) -> Void) {
        let app = what == .sheet ? "calc" : "write"
        Task {
            do {
                let got = try await Beetle.api.post("/api/open/suite/\(app)/v1/\(what == .sheet ? "sheets" : "docs")", .of(["title": "Untitled"]))
                guard let id = got.so("id") else { throw URLError(.badServerResponse) }
                let site = (try? await Beetle.api.get("/api/open/sites"))?["sites"].so(app) ?? "https://\(app).teamofsilicons.com"
                let link = "\(site)/\(what == .sheet ? "s" : "d")/\(id.enc)"
                m.insertLink(link)
                open(link)
            } catch { Toast.show("It could not be made. \(error.saying)") }
        }
    }
}

/// The icon of one, on its colour.
struct ChatAddIcon: View {
    var what: ChatAdd
    var side: CGFloat = 34
    var body: some View {
        PhIcon(what.icon, size: side * 0.56, tint: what.tone.ink, fill: true).frame(width: side, height: side).background(what.tone.tint, in: Squircle(side * 0.3))
    }
}
