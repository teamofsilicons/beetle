import SwiftUI
import ImageIO
import UniformTypeIdentifiers
import CoreText
#if os(iOS)
import PhotosUI
#endif

// A group's picture: a photo, an emoji on a colour, or one of Beetle's creatures. The same choices, colours and sizes
// in every Beetle app (web/group.js pictureDialog).

/// The pictures themselves, drawn here and sent as they are.
enum GroupArt {
    static let side = 512
    /// What an emoji stands on.
    static let colours: [(name: String, hex: UInt32)] = [("blue", 0xD5E4FD), ("violet", 0xE3DAFF), ("green", 0xCFF3E5), ("amber", 0xFBE8C2), ("orange", 0xFDE0C8), ("coral", 0xFCD8D5), ("rose", 0xFCD7E8), ("grey", 0xE8E8E8)]
    static let emoji = ["🏕️", "⛵", "🏠", "🎉", "🍕", "☕", "⚽", "🎸", "🎮", "📚", "💼", "🚀", "💡", "🛠️", "🌱", "🌊", "🔥", "⭐", "❤️", "🐝", "🐞", "🦊", "🐼", "🌈"]

    /// The one a group begins with: the tone it is drawn in while it has no picture (`toneOf`).
    static func colour(of cid: String) -> Int {
        let tones = ["blue", "violet", "green", "orange", "rose", "amber", "coral"]
        let n = cid.unicodeScalars.reduce(UInt64(0)) { ($0 &* 31 &+ UInt64($1.value)) & 0xFFFF_FFFF }
        let name = tones[Int(n % UInt64(tones.count))]
        return colours.firstIndex { $0.name == name } ?? 0
    }

    private static func page(_ hex: UInt32) -> CGContext? {
        guard let g = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        g.setFillColor(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
        g.fill(CGRect(x: 0, y: 0, width: side, height: side))
        g.interpolationQuality = .high
        return g
    }

    private static func written(_ g: CGContext, _ type: UTType, _ quality: CGFloat? = nil) -> Data? {
        let out = NSMutableData()
        guard let image = g.makeImage(), let to = CGImageDestinationCreateWithData(out, type.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(to, image, quality.map { [kCGImageDestinationLossyCompressionQuality: $0] as CFDictionary })
        return CGImageDestinationFinalize(to) ? out as Data : nil
    }

    /// An emoji in the middle of its colour, a little over half as tall as the picture.
    static func emoji(_ e: String, on hex: UInt32) -> Data? {
        guard let g = page(hex) else { return nil }
        let size = CGFloat(side)
        let font = CTFontCreateWithName("AppleColorEmoji" as CFString, size * 0.52, nil)
        let line = CTLineCreateWithAttributedString(NSAttributedString(string: e, attributes: [NSAttributedString.Key(kCTFontAttributeName as String): font]))
        let box = CTLineGetImageBounds(line, g)
        guard box.width > 0, box.height > 0 else { return nil }
        g.textPosition = CGPoint(x: (size - box.width) / 2 - box.minX, y: (size - box.height) / 2 - box.minY)
        CTLineDraw(line, g)
        return written(g, .png)
    }

    /// The middle of a photo as a square, small enough to send. A GIF that is small already goes as it is, so it still
    /// moves. Nil when it is no picture.
    static func photo(_ data: Data) -> (data: Data, mime: String)? {
        guard let src = CGImageSourceCreateWithData(data as CFData, nil), CGImageSourceGetCount(src) > 0 else { return nil }
        if data.count < 2_000_000, CGImageSourceGetType(src).map({ $0 as String }) == UTType.gif.identifier { return (data, "image/gif") }
        // The thumbnail is turned as the camera held it; large enough that its short side still fills the square.
        let p = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any]
        let w = (p?[kCGImagePropertyPixelWidth] as? CGFloat) ?? 1, h = (p?[kCGImagePropertyPixelHeight] as? CGFloat) ?? 1
        let most = min(8192, max(1, (CGFloat(side) * max(w, h) / max(1, min(w, h))).rounded(.up)))
        let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: most]
        guard let image = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary), let g = page(0xFFFFFF) else { return nil }
        let s = CGFloat(side) / CGFloat(min(image.width, image.height))
        let size = CGSize(width: CGFloat(image.width) * s, height: CGFloat(image.height) * s)
        g.draw(image, in: CGRect(x: (CGFloat(side) - size.width) / 2, y: (CGFloat(side) - size.height) / 2, width: size.width, height: size.height))
        return written(g, .jpeg, 0.9).map { ($0, "image/jpeg") }
    }

    /// The last emoji typed, whole (a flag, or a person with a skin colour, is several characters).
    static func last(in text: String) -> String? {
        text.last { c in
            guard let first = c.unicodeScalars.first else { return false }
            return first.properties.isEmojiPresentation || (first.properties.isEmoji && c.unicodeScalars.count > 1) || (first.properties.isEmoji && first.value > 0x238C)
        }.map(String.init)
    }
}

struct GroupPictureSheet: View {
    var g: GroupModel
    var done: () -> Void

    enum Kind: Hashable { case photo, emoji, made }
    @State private var kind = Kind.photo
    @State private var photo: (data: Data, mime: String)?
    @State private var shown: NativeImage?
    @State private var emoji = GroupArt.emoji[0]
    @State private var colour = 0
    @State private var any = ""
    @State private var seeds = (0..<8).map { _ in Creature.newSeed() }
    @State private var seed: String?
    @State private var picking = false
    @State private var over = false
    #if os(iOS)
    @State private var picked: PhotosPickerItem?
    #endif

    var body: some View {
        let busy = g.busy == "picture"
        VStack(spacing: 14) {
            Text("Group picture").type(Txt.title).frame(maxWidth: .infinity, alignment: .leading)
            preview
            Segments([(Kind.photo, "Photo"), (Kind.emoji, "Emoji"), (Kind.made, "Creature")], $kind, fill: true)
            Group {
                switch kind {
                case .photo: photos
                case .emoji: emojis
                case .made: creatures
                }
            }
            .frame(minHeight: 190, alignment: .top)
            HStack(spacing: 8) {
                if g.info?.pfp?.nilIfBlank != nil { Btn("Remove", look: .ghost) { Task { if await g.noPicture() { done() } } } }
                Spacer(minLength: 0)
                Btn("Cancel", look: .secondary, action: done)
                Btn("Save", look: .accent, busy: busy) { save() }.disabled(kind == .photo && photo == nil)
            }
            .disabled(busy)
        }
        .padding(.horizontal, 20)
        .interactiveDismissDisabled(busy)
        .onAppear { colour = GroupArt.colour(of: g.cid) }
    }

    @ViewBuilder private var preview: some View {
        let size: CGFloat = 112
        Group {
            switch kind {
            case .photo:
                if let shown { Image(native: shown).resizable().scaledToFill().frame(width: size, height: size).clipShape(Shapes.avatar) } else {
                    Avatar(Who(id: g.cid, name: g.info?.title ?? "", pfp: g.info?.pfp), size: size, group: true)
                }
            case .emoji:
                Text(verbatim: emoji).font(.system(size: size * 0.52)).frame(width: size, height: size).background(tone(colour), in: Shapes.avatar)
            case .made: CreatureFace(seed: seed ?? seeds[0]).frame(width: size, height: size).clipShape(Shapes.avatar)
            }
        }
        .overlay { Shapes.avatar.strokeBorder(Ui.ink.opacity(0.09), lineWidth: 1) }
        .accessibilityHidden(true)
    }

    private func tone(_ i: Int) -> Color { let h = GroupArt.colours[i].hex; return Color(h, h) }

    private var photos: some View {
        Button { picking = true } label: {
            VStack(spacing: 6) {
                PhIcon(Ph.image, size: 24, tint: Ui.accentStrong)
                Text(photo == nil ? "Choose a photo" : "Choose another photo").type(Txt.label)
                if Fit.pointer { Text("or drop one here").type(Txt.small) }
            }
            .frame(maxWidth: .infinity).frame(height: 130)
            .background(over ? Ui.accentSubtle : Ui.muted, in: Shapes.container)
            .overlay { Shapes.container.strokeBorder(over ? Ui.accent : Ui.borderStrong, style: StrokeStyle(lineWidth: 1, dash: [5, 4])) }
            .contentShape(Shapes.container)
        }
        .buttonStyle(PlainPress())
        .onDrop(of: [.image], isTargeted: $over) { given in
            guard let one = given.first else { return false }
            _ = one.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { d, _ in Task { @MainActor in take(d) } }
            return true
        }
        #if os(iOS)
        .photosPicker(isPresented: $picking, selection: $picked, matching: .images)
        .onChange(of: picked) {
            guard let item = picked else { return }
            picked = nil
            Task { take(try? await item.loadTransferable(type: Data.self)) }
        }
        #else
        .fileImporter(isPresented: $picking, allowedContentTypes: [.image]) { got in
            guard let u = try? got.get() else { return }
            let scoped = u.startAccessingSecurityScopedResource()
            defer { if scoped { u.stopAccessingSecurityScopedResource() } }
            take(try? Data(contentsOf: u))
        }
        #endif
    }

    private func take(_ data: Data?) {
        guard let data, let made = GroupArt.photo(data), let image = Pictures.decode(made.data, pixels: 336) else { Feel.warn(); Toast.show("That file isn’t a photo Beetle can show."); return }
        photo = made; shown = image
    }

    private var emojis: some View {
        VStack(spacing: 12) {
            HStack(spacing: 0) {
                ForEach(GroupArt.colours.indices, id: \.self) { i in
                    Button { Feel.tick(); colour = i } label: {
                        Circle().fill(tone(i)).frame(width: 28, height: 28)
                            .overlay { Circle().strokeBorder(Ui.ink.opacity(0.1), lineWidth: 1) }
                            .padding(3).overlay { if i == colour { Circle().strokeBorder(Ui.accent, lineWidth: 2) } }
                            .frame(maxWidth: .infinity).contentShape(Rectangle())
                    }
                    .buttonStyle(PlainPress()).tip(GroupArt.colours[i].name.capitalized).accessibilityAddTraits(i == colour ? .isSelected : [])
                }
            }
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 2), count: 8), spacing: 2) {
                ForEach(GroupArt.emoji, id: \.self) { e in
                    Button { Feel.tick(); emoji = e; any = "" } label: {
                        Text(verbatim: e).font(.system(size: 24)).frame(maxWidth: .infinity).frame(height: 38).background(e == emoji ? Ui.accentSubtle : .clear, in: Shapes.control).contentShape(Rectangle())
                    }
                    .buttonStyle(PlainPress()).accessibilityAddTraits(e == emoji ? .isSelected : [])
                }
            }
            Field($any, "Any emoji", icon: Ph.smiley).onChange(of: any) { _, t in if let e = GroupArt.last(in: t) { emoji = e; if t != e { any = e } } }
        }
    }

    private var creatures: some View {
        VStack(spacing: 12) {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 4), spacing: 10) {
                ForEach(seeds, id: \.self) { s in
                    let on = s == (seed ?? seeds[0])
                    Button { Feel.tick(); seed = s } label: {
                        CreatureFace(seed: s).frame(width: 60, height: 60).clipShape(Shapes.avatar)
                            .padding(3).overlay { if on { Circle().strokeBorder(Ui.accent, lineWidth: 2) } }.contentShape(Circle())
                    }
                    .buttonStyle(PlainPress()).accessibilityLabel("A creature").accessibilityAddTraits(on ? .isSelected : [])
                }
            }
            Btn("Show others", look: .secondary, icon: Ph.shuffle) { Feel.tick(); seeds = (0..<8).map { _ in Creature.newSeed() }; seed = nil }
        }
    }

    private func save() {
        Task {
            switch kind {
            case .photo: if let photo, await g.picture(photo.data, mime: photo.mime) { done() }
            case .emoji:
                guard let d = GroupArt.emoji(emoji, on: GroupArt.colours[colour].hex) else { Toast.show("That picture could not be made."); return }
                if await g.picture(d, mime: "image/png") { done() }
            case .made: if await g.picture(seed: seed ?? seeds[0]) { done() }
            }
        }
    }
}
