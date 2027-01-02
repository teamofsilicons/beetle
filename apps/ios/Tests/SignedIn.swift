import Foundation
@testable import Beetle

extension Accounts {
    /// Signed in with this one and no other, as a test begins.
    func alone(_ s: SignIn) {
        for other in SessionStore.shared.all where other.owner != s.owner { forget(other.owner) }
        adopt(s)
    }
}
