import PhotosUI
import SwiftUI

/// What is asked about stickers: to make one, or to look at a pack.
enum StickerAsk: Hashable, Identifiable {
    case new
    case pack(String)
    var id: String { if case .pack(let p) = self { return p }; return "new" }

    /// The pack a sticker somebody sent came from.
    @MainActor static func of(_ a: Attachment?) -> StickerAsk? {
        guard Beetle.repo.features.stickerPacks, let p = a?.sticker?.pack, !p.isEmpty else { return nil }
        return .pack(p)
    }
}

/// Making a sticker, and a pack's page: one leads to the other.
struct ChatStickerDesk: View {
    var ask: StickerAsk
    /// A sticker was made on its own: its pack.
    var made: (StickerPack) -> Void
    @State private var into: StickerPack?

    var body: some View {
        switch ask {
        case .new: StickerMaker(into: nil, done: made)
        case .pack(let id):
            if let pack = into { StickerMaker(into: pack) { _ in into = nil } } else { StickerPackPage(id: id) { into = $0 } }
        }
    }
}

// ---------- one sticker ----------

/// A sticker from a picture: moved and sized in its square, with its background taken out, the emoji it stands for and
/// the pack it goes in (web/stickers.js stickerDialog).
struct StickerMaker: View {
    private let api = Beetle.api
    /// The pack it is for; nil, it is asked.
    var into: StickerPack?
    var done: (StickerPack) -> Void

    @State private var whole: CGImage?
    @State private var cut: CGImage?
    @State private var clear = false
    @State private var looking = false
    @State private var frame = StickerFrame(.zero, whole: true)
    @State private var from: CGPoint?
    @State private var pinched: CGFloat?
    @State private var emoji = ""
    @State private var q = ""
    @State private var mine: [StickerPack] = []
    @State private var pack = ""
    @State private var name = ""
    @State private var busy = false
    /// One sticker, however often sending it is tried.
    @State private var once = UUID().uuidString
    @State private var choosing = false
    #if os(iOS)
    @State private var photo: PhotosPickerItem?
    #endif
    private var store: ChatEmojiStore { .shared }

    private static let side: CGFloat = 220
    private static let usual = ["😀", "😂", "😍", "👍", "❤️", "🎉", "😢", "😡", "🔥", "🙏", "👋", "😴"]
    private var now: CGImage? { clear ? cut ?? whole : whole }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            ChatSheetTitle(into.map { "New sticker in \($0.name)" } ?? "New sticker").padding(.horizontal, -20)
            square.frame(maxWidth: .infinity)
            if whole != nil {
                HStack(spacing: 10) {
                    PhIcon(Ph.minus, size: 14, tint: Ui.textMuted)
                    Slider(value: Binding(get: { frame.zoom }, set: { frame.zoom(to: $0) }), in: 1...StickerFrame.most).tint(Ui.accent).accessibilityLabel("Size")
                    PhIcon(Ph.plus, size: 14, tint: Ui.textMuted)
                    chooser { Text("Another picture").type(Txt.label.color(Ui.accent)) }.padding(.leading, 6)
                }
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Take out the background").type(Txt.label)
                        if looking { Text("Looking…").type(Txt.tiny) } else if cut == nil { Text("Nothing stands out from it.").type(Txt.tiny) }
                    }
                    Spacer()
                    Toggler("Take out the background", on: Binding(get: { clear }, set: { clear = $0; settle() })).disabled(cut == nil)
                }
            }
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text("What it stands for").type(Txt.label)
                    Spacer()
                    Text(verbatim: emoji).font(.system(size: 22)).frame(height: 24)
                }
                Field($q, "Happy, tired, yes…", icon: Ph.magnifyingGlass)
                row.padding(.horizontal, -20)
            }
            if into == nil {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Pack").type(Txt.label)
                    if !mine.isEmpty { Pills(items: mine.map { ($0.id, $0.name) } + [("", "A new pack")], on: $pack).padding(.horizontal, -14) }
                    if pack.isEmpty { Field($name, "Name of the pack") }
                }
            }
            Btn("Add sticker", busy: busy, big: true, stretch: true) { Task { await send() } }
        }
        .padding(.horizontal, 20).padding(.bottom, 8)
        .task {
            await store.load()
            guard into == nil, let all = try? await api.get("/api/stickers").list("items", StickerPack.init) else { return }
            mine = all.filter(\.mine)
            if pack.isEmpty, name.isEmpty, let first = mine.first { pack = first.id }
        }
        #if os(iOS)
        .onChange(of: photo) { _, p in
            guard let p else { return }
            photo = nil
            Task { if let d = try? await p.loadTransferable(type: Data.self) { await take(d) } else { Toast.show("That picture can’t be read.") } }
        }
        #else
        .fileImporter(isPresented: $choosing, allowedContentTypes: [.image]) { r in
            if case .success(let u) = r { Task { if let d = try? Data(contentsOf: u) { await take(d) } } }
        }
        .onDrop(of: [.image, .fileURL], isTargeted: nil) { items in
            guard let p = items.first else { return false }
            if p.canLoadObject(ofClass: URL.self) { _ = p.loadObject(ofClass: URL.self) { u, _ in let d = u.flatMap { try? Data(contentsOf: $0) }; Task { @MainActor in if let d { await take(d) } } } }
            else { p.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { d, _ in Task { @MainActor in if let d { await take(d) } } } }
            return true
        }
        #endif
    }

    @ViewBuilder private func chooser<Label: View>(@ViewBuilder _ label: () -> Label) -> some View {
        #if os(iOS)
        PhotosPicker(selection: $photo, matching: .images, preferredItemEncoding: .compatible, label: label).buttonStyle(PlainPress())
        #else
        Button { choosing = true } label: { label() }.buttonStyle(PlainPress())
        #endif
    }

    @ViewBuilder private var square: some View {
        if let now {
            let k = Self.side / StickerFrame.side, r = frame.rect
            ZStack {
                StickerSquares()
                Image(decorative: now, scale: 1).resizable().interpolation(.high)
                    .frame(width: r.width * k, height: r.height * k).position(x: r.midX * k, y: r.midY * k)
            }
            .frame(width: Self.side, height: Self.side)
            .clipShape(Shapes.container)
            .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
            .contentShape(Shapes.container)
            .highPriorityGesture(DragGesture(minimumDistance: 1).onChanged { g in
                let start = from ?? frame.at
                from = start
                frame.move(to: CGPoint(x: start.x + g.translation.width / k, y: start.y + g.translation.height / k))
            }.onEnded { _ in from = nil })
            .simultaneousGesture(MagnifyGesture().onChanged { g in
                let start = pinched ?? frame.zoom
                pinched = start
                frame.zoom(to: start * g.magnification)
            }.onEnded { _ in pinched = nil })
            .accessibilityElement().accessibilityLabel("Your sticker. Drag to move it.")
        } else {
            chooser {
                VStack(spacing: 6) {
                    PhIcon(Ph.image, size: 30, tint: Ui.textMuted)
                    Text("Choose a picture").type(Txt.label)
                    #if os(macOS)
                    Text("or drop one here").type(Txt.tiny)
                    #endif
                }
                .frame(width: Self.side, height: Self.side)
                .background { Shapes.container.strokeBorder(Ui.border, style: StrokeStyle(lineWidth: 1.5, dash: [5, 4])) }
                .contentShape(Shapes.container)
            }
        }
    }

    private var row: some View {
        let words = q.trimmingCharacters(in: .whitespacesAndNewlines)
        let all = words.isEmpty ? Self.usual : store.set?.search(words).prefix(24).map(\.emoji) ?? []
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 2) {
                ForEach(all, id: \.self) { e in
                    Button { Feel.tick(); emoji = emoji == e ? "" : e } label: {
                        Text(verbatim: e).font(.system(size: Fit.key * 0.6)).frame(width: Fit.key, height: Fit.key)
                            .background(emoji == e ? Ui.accentSubtle : .clear, in: Shapes.control).contentShape(Rectangle())
                    }
                    .buttonStyle(PlainPress())
                    .accessibilityAddTraits(emoji == e ? .isSelected : [])
                }
            }
            .padding(.horizontal, 20)
        }
        .frame(height: Fit.key)
    }

    private func settle() { if let now { frame = StickerFrame(CGSize(width: now.width, height: now.height), whole: clear) } }

    private func take(_ data: Data) async {
        guard let picture = StickerCut.open(data) else { Toast.show("That picture can’t be read."); return }
        whole = picture; cut = nil; clear = false
        once = UUID().uuidString
        settle()
        looking = true
        let found = await StickerCut.out(picture)
        // (Another was chosen meanwhile.)
        guard whole === picture else { return }
        looking = false
        cut = found
        if found != nil { clear = true; settle() }
    }

    private func send() async {
        guard let now else { Toast.show("Choose a picture first."); return }
        let id = into?.id ?? pack, title = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if id.isEmpty && title.isEmpty { Toast.show("Give the pack a name."); return }
        guard let png = StickerCut.png(now, frame) else { Toast.show("That picture can’t be read."); return }
        busy = true
        defer { busy = false }
        do {
            let path = id.isEmpty ? "/api/sticker-packs?name=\(title.enc)&" : "/api/sticker-packs/\(id.enc)/stickers?"
            let got = try await api.upload("\(path)emoji=\(emoji.enc)&once=\(once)", mime: "image/png", name: "sticker.png", data: png)
            guard let pack = got.opt("pack", StickerPack.init) else { return }
            Feel.send()
            UserDefaults.standard.set(pack.id, forKey: "sticker_pack")
            done(pack)
        } catch { Toast.show(error.saying) }
    }
}

/// What is clear in a picture shows as squares, as in a picture editor.
private struct StickerSquares: View {
    var body: some View {
        Canvas { g, size in
            let s: CGFloat = 10
            for y in 0..<Int(size.height / s + 1) { for x in 0..<Int(size.width / s + 1) where (x + y) % 2 == 0 {
                g.fill(Path(CGRect(x: CGFloat(x) * s, y: CGFloat(y) * s, width: s, height: s)), with: .color(Ui.muted))
            } }
        }
        .background(Ui.background)
    }
}

// ---------- a pack ----------

/// A pack's stickers, who made it, and what may be done with it: one of the carbon's own is renamed, added to and taken
/// apart here, anybody else's added to theirs or taken off (web/stickers.js packDialog).
struct StickerPackPage: View {
    private let api = Beetle.api
    var id: String
    /// Another sticker for it.
    var more: (StickerPack) -> Void
    @State private var pack: StickerPack?
    @State private var name = ""
    @State private var problem: String?
    @State private var busy = false
    @State private var deleting = false
    @Environment(\.dismiss) private var dismiss
    private var at: String { "/api/sticker-packs/\(id.enc)" }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            ChatSheetTitle("Sticker pack").padding(.horizontal, -20)
            if let pack { page(pack) } else if let problem { Text(verbatim: problem).type(Txt.body) } else { Dots().frame(maxWidth: .infinity).padding(.vertical, 40) }
        }
        .padding(.horizontal, 20).padding(.bottom, 8)
        .task {
            do { take(try await api.get(at)) } catch { problem = (error as? ApiError)?.status == 404 ? "This pack is gone: whoever made it deleted it." : error.saying }
        }
        .alert("Delete \(pack?.name ?? "")?", isPresented: $deleting) {
            Button("Delete pack", role: .destructive) { run { try await api.delete(at) } then: { _ in dismiss() } }
            Button("Cancel", role: .cancel) {}
        } message: { Text("Everybody who added it loses it too. Stickers already sent stay in their chats.") }
    }

    @ViewBuilder private func page(_ p: StickerPack) -> some View {
        let title = name.trimmingCharacters(in: .whitespacesAndNewlines)
        VStack(alignment: .leading, spacing: 6) {
            if p.mine {
                HStack(spacing: 8) {
                    Field($name, "Name of the pack", onSubmit: { rename(title) })
                    if !title.isEmpty && title != p.name { Btn("Rename", look: .secondary) { rename(title) } }
                }
            } else { Text(verbatim: p.name).type(Txt.title) }
            Text(verbatim: [p.stickers.count == 1 ? "1 sticker" : "\(p.stickers.count) stickers", p.mine ? "made by you" : "by \(p.by.isEmpty ? "Silicon DM" : p.by)"].joined(separator: " · ")).type(Txt.small)
            if !p.about.isEmpty { Text(verbatim: p.about).type(Txt.body) }
        }
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 76), spacing: 8)], spacing: 8) {
            if p.mine {
                Button { more(p) } label: {
                    VStack(spacing: 4) { PhIcon(Ph.plus, size: 20, tint: Ui.secondary); Text("Add").type(Txt.small) }
                        .frame(maxWidth: .infinity).frame(height: 76)
                        .background { Shapes.container.strokeBorder(Ui.border, style: StrokeStyle(lineWidth: 1.5, dash: [5, 4])) }
                        .contentShape(Shapes.container)
                }
                .buttonStyle(PlainPress()).accessibilityLabel("Add a sticker")
            }
            ForEach(p.stickers) { s in
                RemoteImage(s.url, pixels: 240, fit: true) { Text(verbatim: s.emoji.isEmpty ? "?" : s.emoji).font(.system(size: 34)) }
                    .padding(7).frame(maxWidth: .infinity).frame(height: 76)
                    .background(Ui.muted, in: Shapes.container)
                    .overlay(alignment: .bottomLeading) { Text(verbatim: s.emoji).font(.system(size: 13)).padding(5) }
                    .overlay(alignment: .topTrailing) {
                        // A pack keeps one sticker at least: the last goes with the pack.
                        if p.mine && p.stickers.count > 1 {
                            Button { run { try await api.delete("\(at)/stickers/\(s.id.enc)") } } label: {
                                PhIcon(Ph.x, size: 11, tint: Ui.onPrimary).frame(width: 22, height: 22).background(Ui.ink, in: Circle()).padding(4).contentShape(Rectangle())
                            }
                            .buttonStyle(PlainPress()).offset(x: 8, y: -8).accessibilityLabel("Take out \(s.label)")
                        }
                    }
                    .accessibilityElement(children: .contain).accessibilityLabel(s.label)
            }
        }
        if p.mine { Btn("Delete pack", look: .danger, icon: Ph.trash) { deleting = true } }
        else if p.added {
            Btn("Take off my stickers", look: .secondary, busy: busy) { run { try await api.delete("/api/stickers/\(id.enc)") } then: { _ in self.pack?.added = false } }
        } else { Btn("Add to my stickers", icon: Ph.plus, busy: busy) { run { try await api.put("/api/stickers/\(id.enc)", .of([:])) } } }
    }

    private func take(_ j: JSON) { if let p = j.opt("pack", StickerPack.init) { pack = p; name = p.name } }
    private func rename(_ to: String) { if !to.isEmpty && to != pack?.name { run { try await api.patch(at, .of(["name": to])) } } }

    private func run(_ what: @escaping () async throws -> JSON, then: ((JSON) -> Void)? = nil) {
        if busy { return }
        busy = true
        Task {
            defer { busy = false }
            do { let got = try await what(); Feel.tick(); if let then { then(got) } else { take(got) } } catch { Toast.show(error.saying) }
        }
    }
}
