import SwiftUI
import CoreImage.CIFilterBuiltins

/// What "Updates and apps" says beside this app's own version (each app's UpdatesPart.swift): what is new in it, the
/// other devices Beetle is on and whether a newer one waits for them, and where to have it for the rest.
struct AppsOutPart: View {
    private let api = Beetle.api
    /// This app, as Beetle names it: "macos" or "ios".
    var here: String
    @State private var apps: [AppOut] = []

    private var link: URL { URL(string: Config.baseURL + "/get") ?? URL(string: Config.live + "/get")! }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let mine = apps.first(where: { $0.id == here }), let v = mine.version, !mine.news.isEmpty {
                SectionLabel("What is new in \(v)")
                Card {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(mine.news, id: \.self) { line in
                            HStack(alignment: .firstTextBaseline, spacing: 8) {
                                Circle().fill(Ui.faint).frame(width: 4, height: 4).alignmentGuide(.firstTextBaseline) { $0[.bottom] + 3 }
                                Text(line).type(Txt.body).fixedSize(horizontal: false, vertical: true)
                            }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading).padding(14)
                }
            }
            let held = apps.flatMap { a in a.devices.map { (a, $0) } }
            if !held.isEmpty {
                SectionLabel("On your devices")
                Card {
                    ForEach(Array(held.enumerated()), id: \.offset) { i, one in
                        let (app, d) = one
                        ListRow(d.name, detail: said(app, d), icon: icon(app.id), divider: i < held.count - 1) { } trailing: {
                            if d.waits { Badge("Update there", tone: Ui.blue) }
                        }
                    }
                }
            }
            SectionLabel("Beetle for every device")
            Card {
                ForEach(apps.filter { $0.url != nil }) { a in ListRow("Beetle for \(a.name)", detail: a.about, icon: icon(a.id)) }
                HStack(spacing: 14) {
                    if Fit.pointer, let code = QRCode.of(link) {
                        Image(decorative: code, scale: 1).interpolation(.none).resizable().frame(width: 76, height: 76)
                            .padding(8).background(.white, in: Shapes.control).overlay { Shapes.control.strokeBorder(Ui.border, lineWidth: 1) }
                            .accessibilityLabel("QR code for Beetle’s apps")
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        Text("One link for all of them").type(Txt.body)
                        Text(Fit.pointer ? "Scan it with a phone, or send it to yourself. It gives each device its own app." : "Send it to yourself. It gives each device its own app.").type(Txt.small).fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    ShareLink(item: link) { Text("Send").type(Txt.label).padding(.horizontal, Fit.pointer ? 13 : 16).frame(minHeight: Fit.press) }.buttonStyle(BtnStyle(look: .secondary))
                }
                .padding(14)
            }
        }
        .task { await load() }
    }

    private func said(_ a: AppOut, _ d: AppOut.Holder) -> String {
        let has = d.version.map { "Beetle \($0)" } ?? "Beetle"
        return d.waits ? "\(has) · \(a.version ?? "a newer one") is ready" : d.version != nil && a.version != nil ? "\(has) · up to date" : has
    }

    private func icon(_ id: String) -> String {
        switch id {
        case "macos": return Ph.laptop
        case "windows": return Ph.desktop
        default: return Ph.deviceMobile
        }
    }

    private func load() async {
        // A Beetle from before this says nothing: the link is there all the same.
        guard let j = try? await api.get("/api/apps") else { return }
        withAnimation(.snappy(duration: 0.2)) { apps = j["apps"].array.compactMap(AppOut.init) }
    }
}

/// An address as a code another phone's camera reads.
enum QRCode {
    static func of(_ url: URL) -> CGImage? { of(url.absoluteString) }
    static func of(_ text: String) -> CGImage? {
        let f = CIFilter.qrCodeGenerator()
        f.message = Data(text.utf8)
        guard let out = f.outputImage else { return nil }
        return CIContext().createCGImage(out, from: out.extent)
    }
}
