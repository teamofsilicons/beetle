import LiveKit

/// What iOS films while the screen is shown on a call, handed to Beetle (Features/Calls/CallShare.swift). iOS runs this
/// beside the app, with little memory: nothing else belongs here. With no call to go to, it ends by itself.
final class ScreenHandler: LKSampleHandler, @unchecked Sendable {}
