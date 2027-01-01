import SwiftUI
import UIKit

/// Settings, "Updates and apps": this Beetle's version, and an update that waits.
struct UpdatesPart: View {
    private var host: String { Beetle.api.base.replacingOccurrences(of: "https://", with: "").replacingOccurrences(of: "http://", with: "") }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            SectionLabel("About")
            Card { ListRow("Beetle for \(Device.kind)", detail: "Version \(Config.version) (\(Config.build)) · \(host)", icon: Ph.bugBeetle, divider: false) }
        }
    }
}

/// The server advertises a release only after it is available from the configured Apple link.
/// TestFlight often has several builds under one marketing version.
struct AppUpdate: Equatable {
    let url: URL
    let version: String
    let build: Int

    init?(_ links: JSON, installed: String, build current: Int, os: String) {
        func components(_ value: String) -> [Int]? {
            let parts = value.split(separator: ".", omittingEmptySubsequences: false)
            guard (1...3).contains(parts.count), parts.allSatisfy({ !$0.isEmpty && $0.allSatisfy({ $0.isASCII && $0.isNumber }) }) else { return nil }
            let numbers = parts.compactMap { Int($0) }
            guard numbers.count == parts.count else { return nil }
            return numbers + Array(repeating: 0, count: 3 - parts.count)
        }
        let release = links["iosRelease"]
        guard let link = URL(string: links.s("ios")), link.scheme == "https",
              ["apps.apple.com", "testflight.apple.com"].contains(link.host?.lowercased() ?? ""),
              link.user == nil, link.password == nil, link.port == nil, link.path.count > 1,
              let latest = components(release.s("versionName")), let here = components(installed),
              let code = Int(release.s("versionCode")), code > 0,
              here.lexicographicallyPrecedes(latest) || (here == latest && current > 0 && code > current) else { return nil }
        if let minimum = release.so("minOS") {
            guard let system = components(os), let required = components(minimum), !system.lexicographicallyPrecedes(required) else { return nil }
        }
        url = link
        version = release.s("versionName")
        build = code
    }
}

@MainActor
@Observable
private final class AppUpdates {
    static let shared = AppUpdates()
    private(set) var available: AppUpdate?
    private var dismissed: AppUpdate?
    private var checked = Date.distantPast

    func check() async {
        guard Date().timeIntervalSince(checked) > 3600 else { return }
        checked = Date()
        guard let links = try? await Beetle.api.get("/api/get"), !Task.isCancelled else { checked = .distantPast; return }
        let update = AppUpdate(links, installed: Config.version, build: Config.build, os: UIDevice.current.systemVersion)
        available = update == dismissed ? nil : update
    }

    func dismiss() {
        dismissed = available
        available = nil
    }
}

struct AppUpdateBanner: View {
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    private let updates = AppUpdates.shared

    var body: some View {
        VStack(spacing: 0) {
            if let update = updates.available {
                HStack(spacing: 6) {
                    Button { openURL(update.url) } label: {
                        HStack(spacing: 12) {
                            PhIcon(Ph.downloadSimple, size: 22, tint: Ui.accent)
                            VStack(alignment: .leading, spacing: 1) {
                                Text("Update Beetle").type(Txt.label.color(Ui.accentStrong))
                                Text("Version \(update.version) (build \(update.build)) is available")
                                    .type(Txt.small.color(Ui.accentStrong))
                            }
                            Spacer(minLength: 0)
                        }
                        .padding(.leading, 14).padding(.vertical, 12)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    IconBtn(Ph.x, "Dismiss update", tint: Ui.accentStrong) { updates.dismiss() }
                }
                .background(Ui.accentSubtle, in: Shapes.container)
                .padding(.horizontal, 14).padding(.vertical, 8)
            }
        }
        .task(id: phase) { if phase == .active { await updates.check() } }
    }
}
