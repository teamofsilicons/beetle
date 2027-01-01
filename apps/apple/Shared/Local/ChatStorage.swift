import SwiftUI

// The old files have no chat key inside. Take each over as its key becomes known.
enum ChatCache {
    static let dir = place()
    static func read(_ key: String, owner: Owner) async -> (History,Bool) {
        await ChatArchive.shared.migrate(key,from: dir,owner: owner)
        return await ChatArchive.shared.opening(key,owner: owner)
    }
    static func history(_ j: JSON) async -> History { History(j) }
    static func prepend(_ list: [Entry], _ held: [Entry]) async -> [Entry] { ChatPages.older(list,above: held) }

    @MainActor static func start() {
        StorageParts.add(StoragePart(id: "chats",name: "Chats",note: "Messages download again when you open a chat or in the background.",
                                     size: { await ChatArchive.shared.size() },clear: {
            await ChatArchive.shared.clear()
            try? FileManager.default.removeItem(at: dir)
            await ChatBackfill.shared.reset()
        }))
        StorageParts.add(StoragePart(id: "media",name: "Photos and media",note: "Photos, videos and files download again when you view them.",
                                     size: { await MediaDisk.shared.size() },clear: {
            if let owner = SessionStore.shared.owner {
                ChatFiles.clearCache()
                await MediaDisk.shared.clear(owner)
            }
        }))
        LocalSearch.start(ChatArchive.shared)
        Task.detached(priority: .utility) {
            await ChatArchive.shared.sweep()
            await ChatBackfill.shared.start()
            await LocalSearch.use(Meaning.shared)
            _ = dir
            // Downloads from before they were kept by account.
            let fm = FileManager.default
            try? fm.removeItem(at: Config.caches.appendingPathComponent("chat-files"))
            for file in (try? fm.contentsOfDirectory(at: Config.pictures, includingPropertiesForKeys: [.isRegularFileKey])) ?? [] {
                if (try? file.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true { try? fm.removeItem(at: file) }
            }
            while !Task.isCancelled {
                await MediaDisk.shared.sweep(days)
                try? await Task.sleep(for: .seconds(86_400))
            }
        }
    }

    static var days: Int {
        get { UserDefaults.standard.object(forKey: "mediaDays") as? Int ?? 15 }
        set { UserDefaults.standard.set(newValue,forKey: "mediaDays") }
    }

    static func signOut(_ owner: Owner) {
        Task.detached {
            await ChatBackfill.shared.stop(owner)
            await ChatArchive.shared.signedOut(owner)
            await MediaDisk.shared.clear(owner)
            try? FileManager.default.removeItem(at: dir)
        }
    }
}

struct ChatStorage: View {
    @State private var sizes = [String:Int64]()
    @State private var days = ChatCache.days
    @State private var ask = false
    @State private var busy = false
    private var parts: [StoragePart] { StorageParts.all }

    private func size(_ n: Int64?) -> String {
        guard let n else { return "…" }
        return n == 0 ? "0 KB" : ByteCountFormatter.string(fromByteCount: n,countStyle: .file)
    }

    var body: some View {
        VStack(alignment: .leading,spacing: 0) {
            SectionLabel("On this device")
            Card {
                ListRow("Total", icon: Ph.hardDrive, trailing: {
                    Text(size(sizes.count == parts.count ? sizes.values.reduce(0,+) : nil)).type(Txt.label)
                })
                ForEach(parts) { part in
                    ListRow(part.name,detail: part.note,divider: part.id != parts.last?.id,trailing: {
                        VStack(alignment: .trailing, spacing: 4) {
                            Text(size(sizes[part.id])).type(Txt.small)
                            Button("Clear") {
                                if part.id == "chats" { ask = true } else { clear(part) }
                            }
                            .buttonStyle(.plain).foregroundStyle(Ui.accent)
                            .accessibilityLabel("Clear \(part.name)")
                            .disabled(busy)
                        }
                    })
                }
            }
            SectionLabel("Photos and media")
            Card {
                ListRow("Keep media for",divider: false,trailing: {
                    Picker("Keep media for",selection: $days) {
                        ForEach([7,15,30,90,0],id: \.self) { d in Text(d == 0 ? "Always" : "\(d) days").tag(d) }
                    }.labelsHidden().pickerStyle(.menu).fixedSize()
                })
            }
            Text("Time starts from the last time you viewed each file.").type(Txt.small).padding(8)
        }
        .task { while !Task.isCancelled { await measure(); try? await Task.sleep(for: .seconds(4)) } }
        .onChange(of: days) { _, value in
            ChatCache.days = value
            Task { await MediaDisk.shared.sweep(value); await measure() }
        }
        .alert("Clear chats from this device?",isPresented: $ask) {
            Button("Cancel",role: .cancel) {}
            Button("Clear",role: .destructive) { if let part = parts.first(where: { $0.id == "chats" }) { clear(part) } }
        } message: { Text("Your messages stay in your account.") }
    }

    private func clear(_ part: StoragePart) {
        busy = true
        Task { await part.clear(); await measure(); busy = false }
    }
    private func measure() async {
        var next = [String:Int64]()
        for part in parts { next[part.id] = await part.size() }
        sizes = next
    }
}
