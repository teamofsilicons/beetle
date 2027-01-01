import SwiftUI

/// Whether someone is a contact, and changing that, beside a chat with them.
struct ContactPart: View {
    var who: Who
    private var contacts = Contacts.shared
    @State private var naming = false
    @State private var name = ""

    init(who: Who) { self.who = who }

    var body: some View {
        let saved = contacts.saved(who)
        // (Not a Group: with nothing in it yet, one would never begin to read.)
        VStack(spacing: 0) {
            if contacts.read {
                if naming {
                    HStack(spacing: 8) {
                        Field($name, "Name in your contacts") { keep() }
                        Btn("Save", look: .accent) { keep() }.disabled(name.isBlank)
                    }
                } else if saved != nil {
                    Menu {
                        Button("Rename…") { name = saved?.name ?? who.name; naming = true }
                        Button("Remove from Contacts") { contacts.forget(who) }
                    } label: { HStack(spacing: 6) { PhIcon(Ph.addressBook, size: 16, tint: Ui.secondary); Text("In your contacts").type(Txt.small) }.padding(.horizontal, 10).frame(height: 28) }
                        .menuStyle(.button).buttonStyle(RoundPress()).menuIndicator(.hidden).fixedSize()
                } else {
                    Btn("Add to contacts", look: .ghost, icon: Ph.addressBook) { contacts.save(who, as: who.name) }
                }
            }
        }
        .task { await contacts.load() }
    }

    private func keep() {
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !n.isEmpty else { return }
        naming = false
        contacts.save(who, as: n)
    }
}
