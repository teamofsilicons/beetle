import SwiftUI

@main
struct BeetleApp: App {
    @StateObject private var model = BeetleModel()

    var body: some Scene {
        WindowGroup("Beetle") {
            ContentView(model: model)
                .frame(minWidth: 980, minHeight: 650)
        }
        .commands {
            CommandGroup(after: .appInfo) {
                Button("Open Beetle on the web") { model.openWeb() }
            }
        }
    }
}
