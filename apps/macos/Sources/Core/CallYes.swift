import Foundation

/// The yes to the call notice of whoever is signed in on this Mac.
struct CallYes {
    /// Which version each account agreed to; and the yes to the notice before, which was this Mac's and is only looked at.
    static let key = "call_notice", before = "recording_consent"

    let kept: Shelf
    /// Who is signed in, by their id. Nobody: nothing is agreed to.
    let account: String?

    var agreed: Bool { who.map { kept[Self.key]?[$0].int == CallNotice.version } ?? false }
    /// They said yes to an older notice: what is new is said first.
    var agreedBefore: Bool { kept.bool(forKey: Self.before) ?? false || who.flatMap { kept[Self.key]?[$0].int }.map { (1..<CallNotice.version).contains($0) } ?? false }

    func agree() {
        guard let who else { return }
        let all = kept[Self.key].flatMap { $0.isObject ? $0 : nil } ?? .object([:])
        kept[Self.key] = all.merging(.of([who: CallNotice.version]))
    }

    func forget() {
        guard let who, let all = kept[Self.key]?.object else { return }
        kept[Self.key] = .object(all.filter { $0.key != who })
    }

    private var who: String? { account?.nilIfBlank }
}
