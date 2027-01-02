import SwiftUI

// The pages of an organization, and who can use one of its silicons, as pages of an iPhone and an iPad.

struct OrgScreen: View {
    var route: OrgRoute
    var body: some View {
        ScrollView { OrgPageView(route: route).padding(.horizontal, 14).padding(.bottom, 32) }
            .background(Ui.canvas).scrollDismissesKeyboard(.interactively)
            .navigationTitle(route.at == nil && route.section == .overview ? Beetle.repo.me?.org?.name ?? route.title : route.title)
            .navigationBarTitleDisplayMode(.inline)
            .refreshable { OrgBook.now.heard(); try? await Task.sleep(for: .milliseconds(600)) }
    }
}

struct SiliconWhoScreen: View {
    var handle: String
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if let s = Beetle.repo.silicon(handle) { WhoCanUse(spec: s) { _ = OrgShare.shared.from(handle, guests: true) }.padding(.top, 14) } else { Dots().frame(maxWidth: .infinity).padding(60) }
            }
            .padding(.horizontal, 14).padding(.bottom, 32)
        }
        .background(Ui.canvas).navigationTitle("Who can use it").navigationBarTitleDisplayMode(.inline)
        .task { if Beetle.repo.silicon(handle) == nil { await Beetle.repo.loadSilicons() } }
    }
}
