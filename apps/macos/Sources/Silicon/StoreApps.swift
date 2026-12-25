import SwiftUI

/// The store's apps by the names people know (web/create.js APP_WORDS), and which ones come with a silicon.
enum SiliconApps {
    static let words: [String: (String, String)] = [
        "dm": ("Silicon DM", "Messages with people and silicons"), "ring": ("Ring", "Voice calls"), "beetle-interface": ("Beetle", "Lets it shape its own chat"),
        "briefcase": ("Briefcase", "Opens files shared in chat"), "write": ("Write", "Documents"), "present": ("Present", "Slides"), "browser": ("Browser", "Uses the web"),
        "waveform": ("Waveform", "Speaks and listens"), "hook": ("Hook", "Hears from other services"), "remind": ("Remind", "Reminders on its own clock"), "commit": ("Commit", "Todos and projects"),
        "calc": ("Calc", "Spreadsheets"), "ting": ("Ting", "Notifications"), "silicon-stream": ("Stream", "Shows its work live"), "silicon-accounts": ("Accounts", "Its identity"), "silicon-apps": ("Apps", "Installs more apps"),
    ]
    static func name(_ id: String) -> String { words[id]?.0 ?? id }
    /// Every silicon needs these.
    static let always = ["dm", "ring", "briefcase"]
    static let usual = always + ["write", "present", "browser", "waveform", "hook", "remind", "commit"]
}

struct StoreApp: Hashable, Identifiable {
    var id: String, name: String, tagline: String, icon: String?, core: Bool
    init(_ j: JSON) {
        id = j.s("id"); core = j.b("core"); icon = j.so("icon")?.nilIfBlank
        name = j.so("name")?.nilIfBlank ?? SiliconApps.name(j.s("id"))
        tagline = (j.b("core") ? j.so("why")?.nilIfBlank : nil) ?? j.so("tagline")?.nilIfBlank ?? SiliconApps.words[j.s("id")]?.1 ?? ""
    }
    init(id: String) { self.id = id; name = SiliconApps.name(id); tagline = SiliconApps.words[id]?.1 ?? "Not in the store right now"; core = false }
}

/// The store's apps with a switch each: what it has first, then everything else it could have.
struct AppsList: View {
    var has: [String]
    /// Always on, beside the store's own.
    var fixed: [String] = []
    var usual: [String] = []
    var set: (String, Bool) -> Void
    @State private var q = ""
    @State private var items: [StoreApp]?
    @State private var storeOk = true
    @State private var problem: String?
    /// What it had when the list was read: a switch does not send its row flying.
    @State private var had: [String] = []

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Field($q, "Search apps", icon: Ph.magnifyingGlass)
            if !storeOk { Text("The app store can’t be reached right now. These are the apps it already has.").type(Txt.small.color(Ui.amber.ink)) }
            if let problem { Text(verbatim: problem).type(Txt.small.color(Ui.danger)) }
            if let items {
                let free = items.filter { !isFixed($0) && !["silicon", "omni"].contains($0.id) }.sorted { had.contains($0.id) && !had.contains($1.id) }
                Card { VStack(spacing: 0) {
                    ForEach(Array(free.enumerated()), id: \.element.id) { i, a in
                        row(a, last: i == free.count - 1) { Toggler(a.name, on: Binding(get: { has.contains(a.id) }, set: { set(a.id, $0) })) }
                    }
                    if free.isEmpty { Text(q.isBlank ? "No other apps in the store." : "No app matches “\(q)”.").type(Txt.small).padding(16) }
                } }
                let on = items.filter(isFixed)
                if !on.isEmpty && q.isBlank {
                    SectionLabel("Always on")
                    Card { VStack(spacing: 0) { ForEach(Array(on.enumerated()), id: \.element.id) { i, a in row(a, last: i == on.count - 1) { PhIcon(Ph.check, size: 16, tint: Ui.textMuted) } } } }
                }
            } else if problem == nil { Dots().frame(maxWidth: .infinity).padding(40) }
        }
        .task(id: q) {
            if items != nil { try? await Task.sleep(for: .milliseconds(250)) }
            if Task.isCancelled { return }
            do {
                let w = q.trimmingCharacters(in: .whitespaces)
                let j = try await Beetle.api.get("/api/catalog/apps" + (w.isEmpty ? "" : "?q=\(w.enc)"))
                var got = j.list("items", StoreApp.init)
                if w.isEmpty { for id in has where !got.contains(where: { $0.id == id }) { got.append(StoreApp(id: id)) } }
                had = has; items = got; storeOk = j.b("store_ok"); problem = nil
            } catch { if !Task.isCancelled { problem = error.saying } }
        }
    }

    private func isFixed(_ a: StoreApp) -> Bool { a.core || fixed.contains(a.id) }

    private func row<V: View>(_ a: StoreApp, last: Bool, @ViewBuilder _ end: @escaping () -> V) -> some View {
        ListRow(a.name, detail: a.tagline, divider: !last, leading: { AppMark(app: a) }, trailing: { HStack(spacing: 8) { if usual.contains(a.id) && !isFixed(a) { Badge("Default") }; end() } })
    }
}

struct AppMark: View {
    var app: StoreApp
    var size: CGFloat = 30
    var body: some View {
        let letters = Text(verbatim: String(app.name.replacingOccurrences(of: "Silicon ", with: "").prefix(2))).type(Txt.small.color(Ui.secondary).weight(600)).frame(width: size, height: size).background(Ui.muted)
        Group { if let i = app.icon { RemoteImage(i, pixels: 96) { letters } } else { letters } }
            .frame(width: size, height: size).clipShape(Squircle(8)).accessibilityHidden(true)
    }
}
