import SwiftUI

// What a colour says: how much is left of a limit, and how a silicon is.

/// Fine, running low, nearly out (web/home.js levelOf).
func usageLevel(_ pct: Int?) -> Ui.Tone? {
    guard let pct else { return nil }
    if pct <= 10 { return Ui.coral }
    if pct <= 30 { return Ui.amber }
    return Ui.green
}

func stateTone(_ state: String?) -> Color? {
    switch state {
    case "running": return Ui.green.fill
    case "starting", "paused": return Ui.amber.fill
    case "crashed", "error", "failed": return Ui.danger
    default: return nil
    }
}
