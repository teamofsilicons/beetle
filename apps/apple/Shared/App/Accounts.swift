import SwiftUI

/// Who this device is signed in as.
struct AccountHere: Identifiable, Hashable {
    var who: Who
    /// Under their name: the id, or what kind of account it is.
    var detail: String?
    var id: String { who.uuid ?? who.id }
}

/// The accounts on this device, in the order they are shown, wherever one can be chosen: at the foot of the Mac's chat
/// list, and behind the picture at the top of the iPhone's and iPad's. All of them draw what is here, so this is the one place to
/// fill once Beetle can be signed in to several (your own, and those of your organizations).
@MainActor
enum Accounts {
    static var here: [AccountHere] { (Beetle.repo.me?.account).map { [AccountHere(who: $0.who, detail: $0.who.id.nilIfBlank)] } ?? [] }
    /// The one Beetle shows now.
    static var now: AccountHere.ID? { here.first?.id }
    /// Another one was chosen.
    static func choose(_ a: AccountHere) { guard a.id != now else { return } }
}
