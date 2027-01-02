import SwiftUI
import UIKit

/// "Updates and apps" in Settings: this Beetle's version and whether a newer one waits (also one that was put away at the
/// top of the chats), what is new in it, and Beetle for other devices.
struct UpdatesPart: View {
    private let api = Beetle.api
    @Environment(\.openURL) private var openURL
    private let updates = AppUpdates.shared

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            SectionLabel("Beetle for \(Device.kind)")
            Card {
                ListRow(updates.release.map { "Beetle \($0.version) is ready" } ?? "Version \(Config.version) (\(Config.build))", detail: detail, icon: Ph.bugBeetle, divider: false, trailing: {
                    if let r = updates.release { Btn("Update", look: .accent) { openURL(r.url) } } else if updates.looking { Dots() }
                })
            }
            AppsOutPart(here: "ios")
        }
        .task { await updates.check(now: true) }
    }

    private var detail: String {
        let now = updates.release != nil ? "You have \(Config.version) (\(Config.build))" : updates.looking ? "Looking…" : updates.answered ? "Up to date" : "Beetle couldn’t be asked"
        return api.base == Config.live ? now : "\(now) · \(api.base.replacingOccurrences(of: "http://", with: ""))"
    }
}

/// The server advertises a release only after it is available from the configured Apple link.
/// TestFlight often has several builds under one marketing version.
struct AppUpdate: Equatable {
    let url: URL
    let version: String
    let build: Int
    var mark: String { "\(version) (\(build))" }

    init?(_ links: JSON, installed: String, build current: Int, os: String) {
        let release = links["iosRelease"]
        guard let link = URL(string: links.s("ios")), link.scheme == "https",
              ["apps.apple.com", "testflight.apple.com"].contains(link.host?.lowercased() ?? ""),
              link.user == nil, link.password == nil, link.port == nil, link.path.count > 1,
              AppVersion.numbers(release.s("versionName")) != nil, let code = Int(release.s("versionCode")), code > 0,
              AppVersion(installed, current).older(than: AppVersion(release.s("versionName"), code)),
              AppVersion.fits(os, release.so("minOS")) else { return nil }
        url = link
        version = release.s("versionName")
        build = code
    }
}

@MainActor
@Observable
private final class AppUpdates {
    @ObservationIgnored private let api = Beetle.api
    static let shared = AppUpdates()
    /// The newer one, also when it was put away: Settings has it all the same.
    private(set) var release: AppUpdate?
    /// The one worth a banner. Put away, the next version shows again.
    private(set) var offered: AppUpdate?
    private(set) var looking = false
    private(set) var answered = false
    private var checked = Date.distantPast

    func check(now: Bool = false) async {
        guard !looking, now || Date().timeIntervalSince(checked) > 3600 else { return }
        checked = Date()
        looking = true
        defer { looking = false }
        guard let links = try? await api.get("/api/get"), !Task.isCancelled else { checked = .distantPast; return }
        answered = true
        release = AppUpdate(links, installed: Config.version, build: Config.build, os: UIDevice.current.systemVersion)
        offered = release.flatMap { $0.mark == Beetle.prefs.d.string(forKey: "update_away") ? nil : $0 }
    }

    func putAway() {
        if let offered { Beetle.prefs.d.set(offered.mark, forKey: "update_away") }
        offered = nil
    }
}

struct AppUpdateBanner: View {
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    private let updates = AppUpdates.shared

    var body: some View {
        VStack(spacing: 0) {
            if let update = updates.offered {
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
                    IconBtn(Ph.x, "Put away. It stays in Settings", tint: Ui.accentStrong) { withAnimation(.snappy(duration: 0.2)) { updates.putAway() } }
                }
                .background(Ui.accentSubtle, in: Shapes.container)
                .padding(.horizontal, 14).padding(.vertical, 8)
            }
        }
        .task(id: phase) { if phase == .active { await updates.check() } }
    }
}
