import SwiftUI
import UniformTypeIdentifiers
#if os(iOS)
import PhotosUI
#endif

// What the pages about organizations are made of: a field for an id that can be free or taken, an organization's picture with its
// square cut, what an organization can see, and how an error is told.

/// "That didn't work", what Beetle said of it, and the way to do it again.
struct Failure: Identifiable, Hashable {
    let id = UUID()
    var code = ""
    var text: String
    init(_ e: Error) { text = e.saying; code = (e as? ApiError)?.code ?? "" }
    init(_ text: String) { self.text = text }
}

struct FailedBox: View {
    var what: Failure
    /// Whose sign-in it was asked with, where that one may have to be asked for once more.
    var who: Owner?
    var again: (() -> Void)?
    init(_ what: Failure, who: Owner? = nil, again: (() -> Void)? = nil) { self.what = what; self.who = who; self.again = again }

    var body: some View {
        if what.code == "organizations_sign_in" {
            // A sign-in from before organizations. Who doesn't want to goes on as before.
            NoteBox("To show your organizations, Silicon Accounts asks once more.") {
                Btn("Continue", look: .secondary) { SignInFlow.shared.start(add: true, want: (who ?? Accounts.shared.now)?.accountId) }
            }
        } else {
            NoteBox(Text("That didn’t work. ").fontWeight(.semibold) + Text(verbatim: what.text), tone: Ui.red) {
                if let again { Btn("Try again", look: .secondary, action: again) }
            }
            .accessibilityElement(children: .contain)
        }
    }
}

// ---------- an id, while it is typed ----------

enum OrgId {
    /// As Silicon Organizations has both an organization's id and a handle in it.
    static func fits(_ s: String) -> Bool { s.wholeMatch(of: /[a-z0-9_-]{3,30}/) != nil }
    /// What can be typed of it: small letters, and a dash where a space was meant.
    static func clean(_ s: String) -> String { String(s.lowercased().replacing(/^(c|si):/, with: "").replacing(/\s/, with: "-").filter { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") }.prefix(30)) }
    /// A name as an id: "Acme & Söhne" is "acme-sohne".
    static func slug(_ s: String) -> String {
        let plain = s.applyingTransform(.toLatin, reverse: false)?.applyingTransform(.stripDiacritics, reverse: false) ?? s
        let out = plain.lowercased().replacing(/[^a-z0-9_-]+/, with: "-").replacing(/^-+/, with: "")
        return String(String(out.prefix(30)).replacing(/-+$/, with: ""))
    }
    static func bare(_ s: String) -> String { String(s.replacing(/^(c|si):/, with: "")) }
}

/// An id being typed, and whether it can be had: asked 400 ms after the last key; an answer for older words is dropped.
@MainActor
@Observable
final class IdCheck {
    enum Say: Equatable { case nothing, short, letters, checking, free, taken(String, [String]), wrong(String), unsure }
    var text = ""
    private(set) var say = Say.nothing
    private(set) var ok = false
    /// Changed by hand: it isn't made from the name any more.
    var typed = false
    /// Asks whether it can be had: `{ available, why, ideas }`. Without it only its letters are looked at.
    @ObservationIgnored private let ask: (@MainActor (String) async throws -> JSON)?
    @ObservationIgnored private var turn: Task<Void, Never>?
    @ObservationIgnored private var was = ""

    init(_ text: String = "", ask: (@MainActor (String) async throws -> JSON)? = nil) { self.text = text; was = text; self.ask = ask; if !text.isEmpty { look() } }

    /// The field's words changed.
    func changed(byHand: Bool = true) {
        let clean = OrgId.clean(text)
        if clean != text { text = clean }
        guard clean != was else { return }
        was = clean
        if byHand { typed = true }
        look(after: 400)
    }
    func set(_ s: String, after: Int = 0) { guard s != text else { return }; text = s; was = s; look(after: after) }
    func wrong(_ words: String) { turn?.cancel(); say = .wrong(words); ok = false }

    func look(after ms: Int = 0) {
        turn?.cancel()
        let v = text
        ok = false
        if v.isEmpty { say = .nothing; return }
        if !OrgId.fits(v) { say = v.count < 3 ? .short : .letters; return }
        guard let ask else { say = .nothing; ok = true; return }
        say = .checking
        turn = Task {
            if ms > 0 { try? await Task.sleep(for: .milliseconds(ms)) }
            guard !Task.isCancelled else { return }
            do {
                let got = try await ask(v)
                guard !Task.isCancelled else { return }
                if got.b("available") { say = .free; ok = true } else { say = .taken(got.so("why") ?? "\(v) is taken.", got.strings("ideas")) }
            } catch {
                guard !Task.isCancelled, !(error is CancellationError) else { return }
                if let e = error as? ApiError, (400..<500).contains(e.status), e.status != 429 { say = .wrong(e.saying) } else { say = .unsure }
            }
        }
    }
}

struct IdField: View {
    var label: String
    @Bindable var check: IdCheck
    var hint = ""
    var after = ""
    var placeholder = ""
    @FocusState private var on: Bool

    private var bad: Bool { switch check.say { case .letters, .taken, .wrong: return true; default: return false } }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(verbatim: label).type(Txt.label)
            HStack(spacing: 0) {
                TextField("", text: $check.text, prompt: Text(verbatim: placeholder).foregroundStyle(Ui.faint))
                    .textFieldStyle(.plain).type(Txt.body).tint(Ui.accent).asTyped().autocorrectionDisabled().focused($on)
                    .fixedSize(horizontal: !after.isEmpty && !check.text.isEmpty, vertical: false)
                    .accessibilityLabel(label)
                if !after.isEmpty { Text(verbatim: after).type(Txt.body.color(Ui.textMuted)).lineLimit(1).truncationMode(.middle).accessibilityHidden(true) }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, Fit.pointer ? 10 : 12).frame(minHeight: Fit.pointer ? 34 : 44)
            .background(Ui.muted, in: Shapes.control)
            .overlay { Shapes.control.strokeBorder(bad ? Ui.danger.opacity(0.6) : on ? Ui.accent.opacity(0.55) : .clear, lineWidth: 1.5) }
            .contentShape(Rectangle()).onTapGesture { on = true }
            said
        }
        .onChange(of: check.text) { check.changed(byHand: on) }
    }

    @ViewBuilder private var said: some View {
        switch check.say {
        case .nothing: if !hint.isEmpty { line(hint) }
        case .short: line("Use 3 to 30 of a-z, 0-9, - and _.")
        case .letters: line("Use 3 to 30 of a-z, 0-9, - and _.", Ui.danger)
        case .checking: line("Checking…")
        case .free: line([ "\(check.text) is free.", hint].filter { !$0.isEmpty }.joined(separator: " "), Ui.success)
        case .wrong(let words): line(words, Ui.danger)
        case .taken(let why, let ideas):
            line(why, Ui.danger)
            if !ideas.isEmpty {
                AtWidth(spacing: 6) {
                    Text("Free:").type(Txt.small).padding(.vertical, 4)
                    ForEach(ideas, id: \.self) { i in
                        Button { check.set(i); check.typed = true } label: { Text(verbatim: i).type(Txt.small.color(Ui.accentStrong).weight(550)).padding(.horizontal, 8).padding(.vertical, 4).background(Ui.accentSubtle, in: Squircle(7)).contentShape(Rectangle()) }
                            .buttonStyle(.plain).accessibilityLabel("Use \(i)")
                    }
                }
            }
        case .unsure:
            HStack(spacing: 6) {
                line("Couldn’t check.")
                Button { check.look() } label: { Text("Try again").type(Txt.small.color(Ui.accentStrong).weight(550)) }.buttonStyle(.plain)
            }
        }
    }
    private func line(_ s: String, _ color: Color = Ui.textMuted) -> some View { Text(verbatim: s).type(Txt.small.color(color)).fixedSize(horizontal: false, vertical: true) }
}

/// Things side by side that go on in the next line where there is no more room.
struct AtWidth: Layout {
    var spacing: CGFloat = 6
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Void) -> CGSize {
        let all = place(subviews, in: proposal.width ?? .infinity)
        return CGSize(width: proposal.width.map { min($0, all.wide) } ?? all.wide, height: all.tall)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Void) {
        for (v, at) in zip(subviews, place(subviews, in: bounds.width).spots) { v.place(at: CGPoint(x: bounds.minX + at.minX, y: bounds.minY + at.minY), proposal: ProposedViewSize(at.size)) }
    }
    private func place(_ all: Subviews, in room: CGFloat) -> (spots: [CGRect], wide: CGFloat, tall: CGFloat) {
        var out: [CGRect] = [], x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0, wide: CGFloat = 0
        for v in all {
            var s = v.sizeThatFits(.unspecified)
            if s.width > room { s = v.sizeThatFits(ProposedViewSize(width: room, height: nil)) }
            if x > 0, x + s.width > room { x = 0; y += row + spacing; row = 0 }
            out.append(CGRect(origin: CGPoint(x: x, y: y), size: s))
            x += s.width + spacing; row = max(row, s.height); wide = max(wide, x - spacing)
        }
        return (out, wide, y + row)
    }
}

/// A field with its name over it.
struct Named<Content: View>: View {
    var name: String
    var hint: String?
    @ViewBuilder var content: () -> Content
    init(_ name: String, hint: String? = nil, @ViewBuilder content: @escaping () -> Content) { self.name = name; self.hint = hint; self.content = content }
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(verbatim: name).type(Txt.label)
            content().accessibilityLabel(name)
            if let hint { Text(verbatim: hint).type(Txt.small).fixedSize(horizontal: false, vertical: true) }
        }
    }
}

// ---------- an organization's picture ----------

/// The tile that shows it and changes it. `used` hears what Beetle calls the new one, and answers whether it went well.
struct LogoPicker: View {
    var id: String
    var name: String
    var logo: String?
    var size: CGFloat = 64
    /// The account that sends it in.
    var who: Owner?
    var used: @MainActor (_ id: String, _ url: String) async -> Bool
    @State private var picking = false
    @State private var cutting: Cut?
    @State private var shown: NativeImage?
    @State private var busy = false
    #if os(iOS)
    @State private var picked: PhotosPickerItem?
    #endif
    struct Cut: Identifiable { let id = UUID(); var image: CGImage }

    private var some: Bool { shown != nil || logo != nil || !name.isBlank }

    var body: some View {
        let shape = Squircle(size * 0.28)
        Button { if !busy { picking = true } } label: {
            ZStack {
                if let shown { Image(native: shown).resizable().scaledToFill() }
                else if some { OrgMark(id: id.isEmpty ? name : id, name: name, logo: logo, size: size) }
                else { Ui.muted; PhIcon(Ph.camera, size: size * 0.34, tint: Ui.textMuted) }
                if busy { Color.black.opacity(0.35); Dots(color: .white) }
            }
            .frame(width: size, height: size).clipShape(shape)
            .overlay { shape.strokeBorder(some ? Ui.ink.opacity(0.09) : Ui.borderStrong, style: StrokeStyle(lineWidth: 1, dash: some ? [] : [5, 4])) }
            .overlay(alignment: .bottomTrailing) { if some, !busy { PhIcon(Ph.camera, size: 13, tint: Ui.secondary).frame(width: 24, height: 24).background(Ui.raised, in: Circle()).overlay { Circle().strokeBorder(Ui.border) }.offset(x: 5, y: 5) } }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .tip(logo == nil && shown == nil ? "Add a photo" : "Change the photo")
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
        .beetleSheet(item: $cutting) { c in CutSquare(image: c.image) { cutting = nil } use: { out in cutting = nil; send(out) } }
    }

    private func take(_ data: Data?) {
        guard let data, let image = SquareCut.read(data) else { Feel.warn(); Toast.show("That file isn’t a picture Beetle can show."); return }
        // One that is square already isn't asked about.
        if SquareCut.square(image) { if let out = SquareCut.cut(image, zoom: 1, at: .zero) { send(out) } } else { cutting = Cut(image: image) }
    }

    private func send(_ png: Data) {
        shown = Pictures.decode(png, pixels: size * 3)
        busy = true
        let api = who.map { Api.of($0) } ?? Api.shared
        Task {
            do {
                let got = try await api.upload("/api/orgs/logo", mime: "image/png", name: "logo.png", data: png)
                if await !used(got.s("logo_id"), got.s("url")) { shown = nil }
            } catch { shown = nil; Toast.show(error.saying) }
            busy = false
        }
    }
}

enum SquareCut {
    static let side = 512
    /// Turned as the camera held it, and not larger than it has to be.
    static func read(_ data: Data) -> CGImage? {
        guard let src = CGImageSourceCreateWithData(data as CFData, nil), CGImageSourceGetCount(src) > 0 else { return nil }
        let o: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 2048]
        return CGImageSourceCreateThumbnailAtIndex(src, 0, o as CFDictionary)
    }
    static func square(_ i: CGImage) -> Bool { let s = CGFloat(min(i.width, i.height)); return abs(CGFloat(i.width - i.height)) / s < 0.02 }

    /// How far the middle of the square may be from the middle of the picture, in parts of its short side.
    static func room(_ i: CGImage, zoom: CGFloat) -> CGSize {
        let s = CGFloat(min(i.width, i.height))
        return CGSize(width: max(0, (CGFloat(i.width) / s - 1 / zoom) / 2), height: max(0, (CGFloat(i.height) / s - 1 / zoom) / 2))
    }
    static func inside(_ at: CGSize, _ room: CGSize) -> CGSize { CGSize(width: min(room.width, max(-room.width, at.width)), height: min(room.height, max(-room.height, at.height))) }

    /// The part in the frame, as it is sent.
    static func cut(_ i: CGImage, zoom: CGFloat, at: CGSize) -> Data? {
        let s = CGFloat(min(i.width, i.height)), part = s / zoom, c = inside(at, room(i, zoom: zoom))
        let from = CGRect(x: (CGFloat(i.width) - part) / 2 + c.width * s, y: (CGFloat(i.height) - part) / 2 + c.height * s, width: part, height: part)
        guard let piece = i.cropping(to: from.integral), let g = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        g.interpolationQuality = .high
        g.draw(piece, in: CGRect(x: 0, y: 0, width: side, height: side))
        let out = NSMutableData()
        guard let image = g.makeImage(), let to = CGImageDestinationCreateWithData(out, UTType.png.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(to, image, nil)
        return CGImageDestinationFinalize(to) ? out as Data : nil
    }
}

/// The square that is used of a picture: moved under the frame by dragging or with the arrow keys, made larger with the slider.
struct CutSquare: View {
    var image: CGImage
    var cancel: () -> Void
    var use: (Data) -> Void
    @State private var zoom: CGFloat = 1
    @State private var at = CGSize.zero
    @State private var from: CGSize?
    @FocusState private var focus: Bool
    private let side: CGFloat = 260

    private func move(_ x: CGFloat, _ y: CGFloat) { at = SquareCut.inside(CGSize(width: at.width + x, height: at.height + y), SquareCut.room(image, zoom: zoom)) }

    var body: some View {
        let short = CGFloat(min(image.width, image.height)), k = side * zoom
        VStack(spacing: 16) {
            Text("Choose the part to show").type(Txt.title).frame(maxWidth: .infinity, alignment: .leading)
            Image(decorative: image, scale: 1).resizable()
                .frame(width: CGFloat(image.width) / short * k, height: CGFloat(image.height) / short * k)
                .offset(x: -at.width * k, y: -at.height * k)
                .frame(width: side, height: side).clipShape(Squircle(side * 0.28)).contentShape(Rectangle())
                .overlay { Squircle(side * 0.28).strokeBorder(Ui.ink.opacity(0.12)) }
                .gesture(DragGesture(minimumDistance: 1).onChanged { g in
                    let was = from ?? at
                    from = was
                    at = SquareCut.inside(CGSize(width: was.width - g.translation.width / k, height: was.height - g.translation.height / k), SquareCut.room(image, zoom: zoom))
                }.onEnded { _ in from = nil })
                .focusable().focused($focus)
                .onKeyPress(.leftArrow) { move(-0.03, 0); return .handled }.onKeyPress(.rightArrow) { move(0.03, 0); return .handled }
                .onKeyPress(.upArrow) { move(0, -0.03); return .handled }.onKeyPress(.downArrow) { move(0, 0.03); return .handled }
                .accessibilityElement().accessibilityLabel("The picture")
                .accessibilityAction(named: "Move left") { move(-0.1, 0) }.accessibilityAction(named: "Move right") { move(0.1, 0) }
                .accessibilityAction(named: "Move up") { move(0, -0.1) }.accessibilityAction(named: "Move down") { move(0, 0.1) }
            HStack(spacing: 12) {
                PhIcon(Ph.image, size: 14, tint: Ui.textMuted)
                Slider(value: $zoom, in: 1...4).tint(Ui.accentFill).accessibilityLabel("Larger or smaller")
                    .onChange(of: zoom) { at = SquareCut.inside(at, SquareCut.room(image, zoom: zoom)) }
                PhIcon(Ph.image, size: 20, tint: Ui.textMuted)
            }
            .frame(width: side)
            HStack(spacing: 8) {
                Spacer(minLength: 0)
                Btn("Cancel", look: .secondary, action: cancel)
                Btn("Use it") { if let out = SquareCut.cut(image, zoom: zoom, at: at) { use(out) } else { cancel() } }.keyboardShortcut(.defaultAction)
            }
        }
        .padding(.horizontal, 20)
    }
}

// ---------- what an organization can see ----------

/// Always open, never behind a button: what it sees, what it might see, and what it never sees (docs/sensitive-words.md, 7).
struct WhatTheySee: View {
    var name: String
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("What \(name) can see").type(Txt.title).accessibilityAddTraits(.isHeader)
            line("When and how much, not what.", "Owners and admins see when you use Beetle here, on what kind of device, which silicons you talk to and how much, and when you’re on calls. They don’t see your messages.")
            line("With one exception.", "A silicon keeps a log of its work, and what you wrote to it can be in there. Whoever looks after that silicon can open the log, and opening it is noted.")
            line("Your individual account stays yours.", "\(name) sees nothing in it.")
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16).background(Ui.muted, in: Shapes.container)
    }
    private func line(_ title: String, _ text: String) -> some View {
        (Text(verbatim: title).fontWeight(.semibold).foregroundColor(Ui.ink) + Text(verbatim: " \(text)")).type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true)
    }
}

enum OrgWords {
    static func guestSees(_ org: String, _ silicon: String) -> String {
        "\(org) sees when you talk to \(silicon) and how much, not what. But \(silicon) keeps a log of its work, and what you write to it can be in there. Whoever looks after \(silicon) can open that log."
    }
    /// The silicons of one Home share their files: said wherever somebody decides something by it.
    static func oneHome(_ org: String) -> String { "\(org)’s silicons share one Home and can read each other’s files." }
    static let tellOnly = "So tell a silicon only what people who use the others may know too."
    static let silicon = "A silicon is an AI agent with a name, a memory and work of its own."
    static func count(_ n: Int, _ one: String, _ many: String? = nil) -> String { "\(n) \(n == 1 ? one : many ?? one + "s")" }
}
