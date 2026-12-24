import Foundation
import SwiftUI

@MainActor
final class BeetleModel: ObservableObject {
    @Published var serverURL = URL(string: ProcessInfo.processInfo.environment["BEETLE_URL"] ?? "https://beetle.teamofsilicons.com")!
    @Published var status = "Ready"
    @Published var connected = false
    @Published var lastCheck: Date?

    func checkServer() async {
        status = "Checking Beetle…"
        do {
            var request = URLRequest(url: serverURL.appending(path: "api/me"))
            request.timeoutInterval = 10
            let (_, response) = try await URLSession.shared.data(for: request)
            guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
            connected = (200..<300).contains(http.statusCode)
            status = connected ? "Connected" : "Beetle replied with HTTP \(http.statusCode)"
        } catch {
            connected = false
            status = "Could not reach Beetle"
        }
        lastCheck = Date()
    }

    func openWeb() {
        NSWorkspace.shared.open(serverURL)
    }
}
