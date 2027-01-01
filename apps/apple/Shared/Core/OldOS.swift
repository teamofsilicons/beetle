import Foundation

/// For trying, on a new iOS, what Beetle does on an old one (iOS 17): launch a debug build with `-old_ios`.
enum OldOS {
    static let pretend: Bool = {
        #if DEBUG
        return ProcessInfo.processInfo.arguments.contains("-old_ios")
        #else
        return false
        #endif
    }()
}
