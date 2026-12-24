import SwiftUI

struct ContentView: View {
    @ObservedObject var model: BeetleModel
    @StateObject private var capabilities = Capabilities()
    @State private var selected = "Chat"

    private let sections = ["Chat", "Silicons", "Computer access"]

    var body: some View {
        NavigationSplitView {
            List(sections, id: \.self, selection: $selected) { section in
                Label(section, systemImage: icon(for: section))
            }
            .navigationTitle("Beetle")
            .safeAreaInset(edge: .bottom) {
                VStack(alignment: .leading, spacing: 8) {
                    Circle()
                        .fill(model.connected ? .green : .secondary)
                        .frame(width: 8, height: 8)
                    Text(model.status)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    Button("Check server") { Task { await model.checkServer() } }
                        .buttonStyle(.link)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding()
            }
        } detail: {
            switch selected {
            case "Silicons": SiliconView(model: model)
            case "Computer access": CapabilityView(capabilities: capabilities)
            default: ChatView(model: model)
            }
        }
        .task { await model.checkServer() }
    }

    private func icon(for section: String) -> String {
        switch section {
        case "Silicons": "cpu"
        case "Computer access": "lock.shield"
        default: "bubble.left.and.bubble.right"
        }
    }
}

private struct ChatView: View {
    @ObservedObject var model: BeetleModel
    var body: some View {
        VStack(spacing: 0) {
            ContentUnavailableView("Your Beetle chats", systemImage: "bubble.left.and.bubble.right", description: Text("Sign in on Beetle to use chats here."))
            Divider()
            HStack {
                Text(model.serverURL.host() ?? "Beetle")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Spacer()
                Button("Open web") { model.openWeb() }
            }
            .padding(12)
        }
        .navigationTitle("Chat")
    }
}

private struct SiliconView: View {
    @ObservedObject var model: BeetleModel
    var body: some View {
        ContentUnavailableView("Your silicons", systemImage: "cpu", description: Text("Silicon management uses the same Beetle account and Home as the web app."))
            .navigationTitle("Silicons")
            .toolbar { Button("Open web") { model.openWeb() } }
    }
}

private struct CapabilityView: View {
    @ObservedObject var capabilities: Capabilities
    var body: some View {
        Form {
            Section("System access") {
                HStack {
                    Label("Accessibility", systemImage: "figure.wave")
                    Spacer()
                    Text(capabilities.accessibilityAllowed ? "Allowed" : "Not allowed")
                        .foregroundStyle(capabilities.accessibilityAllowed ? .green : .secondary)
                }
                HStack {
                    Text("Silicons ask before using this permission. Beetle never grants it silently.")
                        .foregroundStyle(.secondary)
                    Spacer()
                    Button("Open settings") { capabilities.openAccessibilitySettings() }
                }
                if !capabilities.accessibilityAllowed {
                    Button("Ask for accessibility access") { capabilities.requestAccessibility() }
                }
            }
            Section("Terminal") {
                Text("Terminal commands will run only after a silicon receives explicit access. The native client keeps this capability off by default.")
                    .foregroundStyle(.secondary)
            }
        }
        .formStyle(.grouped)
        .navigationTitle("Computer access")
    }
}
