import SwiftUI

/// On someone's page: whether they are a contact, under which name, and changing that.
struct ContactCard: View {
    var who: Who
    private var contacts = Contacts.shared
    @State private var naming = false
    @State private var name = ""

    init(who: Who) { self.who = who }

    var body: some View {
        let saved = contacts.saved(who)
        Group {
            if contacts.read {
                Card {
                    if let saved {
                        ListRow("In your contacts", detail: saved.name, icon: Ph.addressBook, chevron: true, action: { name = saved.name; naming = true })
                        ListRow("Remove from contacts", icon: Ph.userMinus, danger: true, divider: false, action: { Feel.tap(); contacts.forget(who) })
                    } else {
                        ListRow("Add to contacts", icon: Ph.userPlus, divider: false, action: { Feel.tap(); contacts.save(who, as: who.name) })
                    }
                }
                .padding(.top, 16)
            }
        }
        .task { await contacts.load() }
        .alert("Name in your contacts", isPresented: $naming) {
            TextField("Name", text: $name).autocorrectionDisabled()
            Button("Save") { if !name.isBlank { contacts.save(who, as: name) } }
            Button("Cancel", role: .cancel) {}
        }
    }
}
