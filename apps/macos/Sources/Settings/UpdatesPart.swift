import SwiftUI

/// "Updates and apps" in Settings: this Beetle's version and whether a newer one waits (also one that was put away at the
/// top of the list), what is new in it, and Beetle for other devices.
struct UpdatesPart: View {
    private var up: Updates { Beetle.updates }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            SectionLabel("Beetle for Mac")
            Card {
                ListRow(up.release.map(up.title) ?? "Version \(Config.version)", detail: detail, icon: Ph.bugBeetle, divider: false) { } trailing: {
                    if up.release != nil { UpdateButton() } else { Btn("Check for updates", look: .secondary, busy: up.looking) { up.check(told: false) } }
                }
            }
            AppsOutPart(here: "macos")
        }
        .task { up.check(told: false) }
    }

    private var detail: String {
        let now = up.release.map(up.detail) ?? (up.looking ? "Looking…" : up.looked == nil ? "Beetle couldn’t be asked" : "Up to date")
        return Config.baseURL == Config.live ? now : "\(now) · \(Config.baseURL)"
    }
}
