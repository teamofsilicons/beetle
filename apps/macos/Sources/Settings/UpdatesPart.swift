import SwiftUI

/// A stand-in, so that this branch builds alone: the file of this name by whoever does updates takes its place whole.
struct UpdatesPart: View {
    var body: some View {
        SectionLabel("Beetle for Mac")
        Card {
            ListRow("Version \(Config.version)", detail: Config.baseURL == Config.live ? nil : Config.baseURL, divider: false) { } trailing: {
                Btn("Check for updates", look: .secondary) { Beetle.updates.check(told: true) }
            }
        }
    }
}
