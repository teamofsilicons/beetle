import SwiftUI

struct UsageScreen: View { var body: some View { Empty(Ph.gauge, "Usage").navigationTitle("Usage") } }
struct SettingsScreen: View { var body: some View { Empty(Ph.gearSix, "Settings").navigationTitle("Settings") } }
struct InfoScreen: View { var key: String; var body: some View { Empty(Ph.info, "Info") } }
/// What another app shared, waiting for the chat it goes to.
struct ShareToScreen: View { var body: some View { Empty(Ph.shareNetwork, "Send to…") } }
