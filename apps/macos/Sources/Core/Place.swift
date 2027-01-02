import Foundation

/// Where this Beetle was opened from, and what to say about it (App/MovingIn.swift asks and does it). An app that stays
/// on its disk image is gone when that is, and one in Downloads is lost among the rest.
enum Place {
    enum From: String { case disk, downloads, settled }

    /// `app`: where the app lies, past the hidden place macOS runs a downloaded app from. `readOnly`: the disk it is on can't
    /// be written, as a disk image can't.
    static func from(_ app: URL, home: URL, readOnly: Bool) -> From {
        let path = app.standardizedFileURL.path
        if path.hasPrefix("/Volumes/") && readOnly { return .disk }
        // Hidden away by macOS, and it did not say where from: it was downloaded.
        if path.contains("/AppTranslocation/") { return .downloads }
        for folder in ["Downloads", "Desktop"] where path.hasPrefix(home.standardizedFileURL.path + "/\(folder)/") { return .downloads }
        return .settled
    }

    enum Say: Equatable {
        case nothing
        /// Into Applications, where there is none yet.
        case moveIn
        /// In place of an older one that is there.
        case replace(String)
        /// This one or a newer one is there already.
        case openThat
    }

    /// `there`: the Beetle in Applications, if any. `asked`: what was asked about last; each version asks once.
    static func say(_ from: From, mine: AppVersion, there: AppVersion?, asked: String?) -> Say {
        guard from != .settled, asked != mark(mine) else { return .nothing }
        guard let there else { return .moveIn }
        return there.older(than: mine) ? .replace(there.name ?? "the older one") : .openThat
    }

    static func mark(_ v: AppVersion) -> String { "\(v.name ?? "") (\(v.code ?? 0))" }

    /// Whether the disk Beetle came on lies open and is done with: its own kind (the name, never written to), and this
    /// Beetle runs from Applications. Nothing on it is read: macOS would ask the person about that.
    static func finished(disk name: String?, readOnly: Bool, path: String) -> Bool {
        readOnly && name == "Beetle" && path.hasPrefix("/Volumes/")
    }

    /// Whether the welcome is due: this Beetle never kept anything here, but for what was asked about moving it.
    static func firstTime(kept: Set<String>, signedIn: Bool) -> Bool { !signedIn && kept.subtracting(["move_asked", "disk_away"]).isEmpty }
}
