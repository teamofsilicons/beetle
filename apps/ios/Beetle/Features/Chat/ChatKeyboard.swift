import UIKit

extension ChatListKey {
    init?(_ code: UIKeyboardHIDUsage, _ mods: UIKeyModifierFlags) {
        switch code {
        case .keyboardUpArrow where mods.isEmpty: self = .up
        case .keyboardDownArrow where mods.isEmpty: self = .down
        case .keyboardLeftArrow where mods.isEmpty: self = .left
        case .keyboardRightArrow where mods.isEmpty: self = .right
        case .keyboardReturnOrEnter where mods.isEmpty, .keypadEnter where mods.isEmpty: self = .take
        case .keyboardTab where mods.isEmpty: self = .tab
        case .keyboardTab where mods == .shift: self = .leave
        case .keyboardEscape where mods.isEmpty: self = .close
        default: return nil
        }
    }
}
