import SwiftUI

/// Making a silicon, from its name and creature to deployed; with `resume` (a handle), finishing one
/// that was made and never deployed.
struct NewSiliconScreen: View {
    var resume: String?
    var body: some View { Empty(Ph.plus, "New silicon") }
}
