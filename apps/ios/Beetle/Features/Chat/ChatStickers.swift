import SwiftUI

/// The carbon's sticker packs on Silicon DM, one at a time. A tap sends the sticker: it goes by
/// itself, and what is written or attached stays for the next message.
struct ChatStickerSheet: View {
    var onPick: (Sticker) -> Void
    @State private var packs: [StickerPack]?
    @State private var problem: String?
    @AppStorage("sticker_pack") private var last = ""

    var body: some View {
        ChatTallSheet(detents: [.fraction(0.62), .large]) {
            if let packs, let pack = packs.first(where: { $0.id == last }) ?? packs.first {
                if packs.count > 1 {
                    Pills(items: packs.map { ($0.id, $0.name) }, on: Binding(get: { pack.id }, set: { last = $0 })).padding(.bottom, 8)
                }
                ScrollView {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 76), spacing: 6)], spacing: 6) {
                        ForEach(pack.stickers, id: \.self) { s in
                            Button { Feel.send(); onPick(s) } label: {
                                RemoteImage(s.url, pixels: 240) { Text(verbatim: s.emoji.isEmpty ? "?" : s.emoji).font(.system(size: 34)) }
                                    .frame(width: 76, height: 76).contentShape(Rectangle())
                            }
                            .buttonStyle(.plain).hoverEffect(.lift)
                            .accessibilityLabel(s.emoji.isEmpty ? "Send sticker" : "Send sticker \(s.emoji)")
                        }
                    }
                    .padding(.horizontal, 12).padding(.bottom, 20)
                }
            } else {
                VStack(spacing: 12) {
                    if let problem {
                        Text(verbatim: problem).type(Txt.small)
                        Btn("Try again", look: .secondary) { Task { await load() } }
                    } else if packs != nil { Text("No stickers yet.").type(Txt.small) } else { Dots() }
                }
                .frame(maxWidth: .infinity).padding(32)
                Spacer(minLength: 0)
            }
        }
        .task { await load() }
    }

    private func load() async {
        problem = nil
        do { packs = try await Beetle.api.get("/api/stickers").list("items", StickerPack.init).filter { !$0.stickers.isEmpty } } catch { problem = error.saying }
    }
}
