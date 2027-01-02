import AVFoundation
import CallKit
import PushKit
import UIKit

/// The system's side of a call: CallKit (the incoming-call screen, the green pill, Recents, the
/// audio session) and PushKit (calls ringing while Beetle is not running). Every VoIP push that
/// must be reported is reported to CallKit before its completion handler runs; what the system's
/// screen does comes back to `Calls`.
@MainActor
final class CallKitCenter: NSObject {
    static let shared = CallKitCenter()

    private let provider: CXProvider
    private let controller = CXCallController()
    private var registry: PKPushRegistry?
    private weak var calls: Calls?

    /// Incoming calls reported to CallKit that are still ringing.
    private var ringing: Set<UUID> = []
    /// Calls this phone carries that CallKit knows about.
    private var carrying: Set<UUID> = []
    /// Start actions CallKit has performed, and connects reported before that happened.
    private var startPerformed: Set<UUID> = []
    private var pendingConnected: Set<UUID> = []
    /// CallKit refused a call (during a cellular call, say): its audio session is held by hand.
    private var byHand: Set<UUID> = []

    /// CallKit has handed the call its audio session.
    private(set) var audioActive = false
    /// PushKit's token for this install, as hex.
    private(set) var token: String?

    override init() {
        let c = CXProviderConfiguration()
        c.supportsVideo = true
        c.maximumCallGroups = 1
        c.maximumCallsPerCallGroup = 1
        c.supportedHandleTypes = [.generic]
        // Beetle's calls belong in the Phone app's Recents like any other; tapping one calls back (Calls.continued).
        c.includesCallsInRecents = true
        c.ringtoneSound = "ringtone.wav"
        c.iconTemplateImageData = Self.icon()?.pngData()
        provider = CXProvider(configuration: c)
        super.init()
        provider.setDelegate(self, queue: nil)
    }

    /// Must run during launch, so a VoIP push that launched the app is delivered.
    func install(_ calls: Calls) {
        self.calls = calls
        let r = PKPushRegistry(queue: .main)
        r.delegate = self
        r.desiredPushTypes = [.voIP]
        registry = r
        token = r.pushToken(for: .voIP).map(Self.hex)
    }

    /// A simulator's CallKit takes a call and ends it a moment later: calls there are carried
    /// without it (their audio session held by hand), unless `-beetle_callkit 1` says to try.
    private static let carries: Bool = {
        #if targetEnvironment(simulator)
        return UserDefaults.standard.bool(forKey: "beetle_callkit")
        #else
        return true
        #endif
    }()

    func isRinging(_ uuid: UUID) -> Bool { ringing.contains(uuid) }
    private func isKnown(_ uuid: UUID) -> Bool { ringing.contains(uuid) || carrying.contains(uuid) }

    private static func hex(_ d: Data) -> String { d.map { String(format: "%02x", $0) }.joined() }

    /// The beetle, as the mask CallKit draws on its call screen's button back to the app.
    private static func icon() -> UIImage? {
        Fonts.register()
        let side: CGFloat = 40
        let text = NSAttributedString(string: Ph.bugBeetle, attributes: [.font: Fonts.phosphor(32, fill: true, for: Ph.bugBeetle), .foregroundColor: UIColor.black])
        let size = text.size()
        let format = UIGraphicsImageRendererFormat()
        format.scale = 3
        format.opaque = false
        return UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).image { _ in
            text.draw(at: CGPoint(x: (side - size.width) / 2, y: (side - size.height) / 2))
        }
    }

    /// Runs before CallKit activates the session for a new call. LiveKit's own session setup is off
    /// (CallMedia.prepareAudio), so this also asks for what it would: 48 kHz and WebRTC's 20 ms IO buffer.
    private static func configureAudioSession() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP])
        try? session.setPreferredSampleRate(48_000)
        try? session.setPreferredIOBufferDuration(0.02)
        CallAudioRoute.shared.callStarting()
    }

    private func update(name: String, handle: String, video: Bool = false) -> CXCallUpdate {
        let u = CXCallUpdate()
        u.remoteHandle = CXHandle(type: .generic, value: handle.isBlank ? "Beetle" : handle)
        u.localizedCallerName = name.isBlank ? "Beetle" : name
        u.hasVideo = video
        u.supportsHolding = false
        u.supportsGrouping = false
        u.supportsUngrouping = false
        u.supportsDTMF = false
        return u
    }

    /// "Pebble · Acme", where several accounts are signed in here.
    private static func placed(_ name: String, _ who: Owner?) -> String { Accounts.shared.says(who).map { "\(name) · \($0)" } ?? name }

    private func update(for r: Ringing) -> CXCallUpdate {
        let name: String
        if r.group {
            let others = r.others.map(\.label).filter { !$0.isBlank }
            name = others.isEmpty ? "\(r.from.label) (group)" : "\(r.from.label), \(Calls.namesOf(others))"
        } else {
            name = r.from.label
        }
        return update(name: Self.placed(name, r.owner), handle: NamedChat(r.from.id, of: r.owner).name, video: r.video)
    }

    // ---------- what Calls tells the system ----------

    /// The system rings for a call (its own incoming-call screen).
    func ring(_ uuid: UUID, _ r: Ringing, completion: (() -> Void)? = nil) {
        // PushKit's completion handler may be called from any thread.
        nonisolated(unsafe) let completion = completion
        guard !isKnown(uuid) else { completion?(); return }
        ringing.insert(uuid)
        provider.reportNewIncomingCall(with: uuid, update: update(for: r)) { error in
            if let error {
                // A Focus, a blocked caller, or a duplicate: CallKit will not show this call.
                callLog("CallKit did not take the call: \(error.localizedDescription)")
                Task { @MainActor in
                    CallKitCenter.shared.ringing.remove(uuid)
                    CallKitCenter.shared.calls?.systemRefused(uuid)
                }
            }
            completion?()
        }
    }

    /// What rings on the system's screen changed: it is a video call now.
    func changed(_ uuid: UUID, _ r: Ringing) {
        if ringing.contains(uuid) { provider.reportCall(with: uuid, updated: update(for: r)) }
    }

    /// Ringing stopped without this phone answering.
    func stopRinging(_ uuid: UUID, cause: CallEndCause) {
        guard ringing.remove(uuid) != nil else { return }
        provider.reportCall(with: uuid, endedAt: Date(), reason: cause.reason)
    }

    /// A call answered on Beetle's own screen: handed to CallKit as an incoming call answered at
    /// once, so Recents logs it as one and the system carries its audio.
    func answer(_ uuid: UUID, ring r: Ringing) {
        if ringing.contains(uuid) { requestAnswer(uuid, r); return }
        guard !carrying.contains(uuid) else { return }
        guard Self.carries else { began(uuid, handle: r.from.id, name: r.from.label, of: r.owner); return }
        ringing.insert(uuid)
        provider.reportNewIncomingCall(with: uuid, update: update(for: r)) { error in
            Task { @MainActor in
                let kit = CallKitCenter.shared
                if error == nil { kit.requestAnswer(uuid, r); return }
                // A Focus filters it: the call goes on without CallKit's incoming call.
                kit.ringing.remove(uuid)
                kit.began(uuid, handle: r.from.id, name: r.from.label, of: r.owner)
            }
        }
    }

    private func requestAnswer(_ uuid: UUID, _ r: Ringing) {
        controller.request(CXTransaction(action: CXAnswerCallAction(call: uuid))) { error in
            guard let error else { return }
            callLog("CallKit refused the answer: \(error.localizedDescription)")
            Task { @MainActor in
                let kit = CallKitCenter.shared
                if kit.ringing.remove(uuid) != nil { kit.provider.reportCall(with: uuid, endedAt: Date(), reason: .answeredElsewhere) }
                kit.began(uuid, handle: r.from.id, name: r.from.label, of: r.owner)
            }
        }
    }

    /// This phone started carrying a call the system did not ring for: one placed here.
    func began(_ uuid: UUID, handle plain: String, name called: String, video: Bool = false, of whose: Owner? = nil) {
        let who = whose ?? Beetle.calls.whose
        let handle = NamedChat(plain, of: who).name, name = Self.placed(called, who)
        guard !isKnown(uuid) else { return }
        guard Self.carries else {
            byHand.insert(uuid)
            activateByHand()
            return
        }
        carrying.insert(uuid)
        names[uuid] = (name, handle)
        let action = CXStartCallAction(call: uuid, handle: CXHandle(type: .generic, value: handle.isBlank ? "Beetle" : handle))
        action.isVideo = video
        if video { videoSaid = uuid }
        action.contactIdentifier = nil
        controller.request(CXTransaction(action: action)) { error in
            guard let error else { return }
            // CallKit refused (during a cellular call, or on a simulator without it): carry on without it.
            callLog("CallKit refused the call: \(error.localizedDescription)")
            Task { @MainActor in
                let kit = CallKitCenter.shared
                kit.carrying.remove(uuid)
                kit.names[uuid] = nil
                // Unless the call ended meanwhile.
                guard kit.calls?.now?.uuid == uuid, kit.calls?.busy == true else { return }
                kit.byHand.insert(uuid)
                kit.activateByHand()
            }
        }
    }

    private var names: [UUID: (name: String, handle: String)] = [:]
    /// The call the system knows as a video call.
    private var videoSaid: UUID?

    /// A camera is on: the system's call screen and Recents say it is a video call.
    func videoStarted(_ uuid: UUID) {
        // A phone moves to its loudspeaker the first time.
        CallAudioRoute.shared.videoStarted()
        guard carrying.contains(uuid), videoSaid != uuid else { return }
        videoSaid = uuid
        let u = CXCallUpdate()
        u.hasVideo = true
        provider.reportCall(with: uuid, updated: u)
    }

    /// The call goes by another name: somebody was added to it, or left.
    func named(_ uuid: UUID, _ name: String) {
        let name = Self.placed(name, calls?.whose)
        names[uuid]?.name = name
        guard carrying.contains(uuid) else { return }
        let u = CXCallUpdate()
        u.localizedCallerName = name
        provider.reportCall(with: uuid, updated: u)
    }

    /// The call this phone carries was answered.
    func connected(_ uuid: UUID) {
        guard carrying.contains(uuid), names[uuid] != nil else { return }        // an incoming call is connected by its answer
        if startPerformed.contains(uuid) {
            guard reportedConnected.insert(uuid).inserted else { return }
            provider.reportOutgoingCall(with: uuid, connectedAt: Date())
        } else {
            pendingConnected.insert(uuid)
        }
    }

    private var reportedConnected: Set<UUID> = []

    /// The call is over. With a `cause`, something else ended it and the system is told; without,
    /// it was hung up in Beetle and the system is asked to end its side.
    func ended(_ uuid: UUID, cause: CallEndCause?) {
        if byHand.remove(uuid) != nil { deactivateByHand() }
        if let cause {
            let known = carrying.remove(uuid) != nil
            let rang = ringing.remove(uuid) != nil
            forget(uuid)
            if known || rang { provider.reportCall(with: uuid, endedAt: Date(), reason: cause.reason) }
            return
        }
        guard carrying.contains(uuid) else {
            // Still being handed over as an incoming call (answered here a moment ago).
            if ringing.remove(uuid) != nil { provider.reportCall(with: uuid, endedAt: Date(), reason: .remoteEnded) }
            return
        }
        controller.request(CXTransaction(action: CXEndCallAction(call: uuid))) { error in
            guard error != nil else { return }
            Task { @MainActor in
                let kit = CallKitCenter.shared
                kit.carrying.remove(uuid)
                kit.forget(uuid)
            }
        }
    }

    private func forget(_ uuid: UUID) {
        startPerformed.remove(uuid)
        pendingConnected.remove(uuid)
        reportedConnected.remove(uuid)
        names[uuid] = nil
    }

    /// Mutes through the system, so its call screen shows the same. False when the system does not
    /// carry this call (the caller mutes by itself then).
    func setMuted(_ uuid: UUID, _ muted: Bool) -> Bool {
        guard carrying.contains(uuid) else { return false }
        controller.request(CXTransaction(action: CXSetMutedCallAction(call: uuid, muted: muted))) { error in
            guard error != nil else { return }
            Task { @MainActor in CallKitCenter.shared.calls?.applyMute(muted) }
        }
        return true
    }

    private func activateByHand() {
        Self.configureAudioSession()
        try? AVAudioSession.sharedInstance().setActive(true)
        activated()
    }

    private func deactivateByHand() {
        deactivated()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func activated() {
        CallMedia.audioSessionActivated()
        CallAudioRoute.shared.sessionActivated()
        audioActive = true
        calls?.ringback()
    }

    private func deactivated() {
        CallMedia.audioSessionDeactivated()
        CallAudioRoute.shared.sessionDeactivated()
        audioActive = false
        CallTones.shared.stopRingback()
    }

    /// Satisfies PushKit for a push with no live call behind it: report, then end at once.
    private func reportAndEnd(_ uuid: UUID, name: String, handle: String, cause: CallEndCause, completion: @escaping () -> Void) {
        nonisolated(unsafe) let completion = completion
        provider.reportNewIncomingCall(with: uuid, update: update(name: name, handle: handle)) { _ in
            Task { @MainActor in CallKitCenter.shared.provider.reportCall(with: uuid, endedAt: Date(), reason: cause.reason) }
            completion()
        }
    }
}

// MARK: - CXProviderDelegate

extension CallKitCenter: @preconcurrency CXProviderDelegate {
    func providerDidReset(_ provider: CXProvider) {
        ringing.removeAll()
        carrying.removeAll()
        startPerformed.removeAll()
        pendingConnected.removeAll()
        reportedConnected.removeAll()
        names.removeAll()
        calls?.systemReset()
    }

    func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        let uuid = action.callUUID
        callLog("CallKit answers \(uuid)")
        ringing.remove(uuid)
        Self.configureAudioSession()
        // Fulfilled at once: the system's screen completes the answer and activates the audio
        // session (which CallKit does only after that) while Beetle accepts with Ring and joins.
        guard let calls, calls.systemAnswered(uuid) else {
            // Nothing left to answer: end it rather than leave the system's screen waiting.
            action.fail()
            provider.reportCall(with: uuid, endedAt: Date(), reason: .failed)
            return
        }
        carrying.insert(uuid)
        action.fulfill()
    }

    func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
        let uuid = action.callUUID
        callLog("CallKit starts \(uuid)")
        Self.configureAudioSession()
        action.fulfill()
        startPerformed.insert(uuid)
        provider.reportOutgoingCall(with: uuid, startedConnectingAt: Date())
        if let n = names[uuid] { provider.reportCall(with: uuid, updated: update(name: n.name, handle: n.handle, video: videoSaid == uuid)) }
        if pendingConnected.remove(uuid) != nil, reportedConnected.insert(uuid).inserted {
            provider.reportOutgoingCall(with: uuid, connectedAt: Date())
        }
    }

    func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        let uuid = action.callUUID
        callLog("CallKit ends \(uuid) (ringing: \(ringing.contains(uuid)))")
        defer { action.fulfill() }
        if ringing.remove(uuid) != nil {
            // Declined on the system's call screen.
            calls?.systemDeclined(uuid)
            return
        }
        carrying.remove(uuid)
        forget(uuid)
        calls?.systemEnded(uuid)
    }

    func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
        let muted = action.isMuted
        action.fulfill()
        if calls?.now?.uuid == action.callUUID { calls?.applyMute(muted) }
    }

    func provider(_ provider: CXProvider, perform action: CXSetHeldCallAction) {
        action.fail()
    }

    func provider(_ provider: CXProvider, timedOutPerforming action: CXAction) {
        callLog("CallKit timed out performing \(type(of: action))")
        action.fail()
    }

    func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
        callLog("audio session activated")
        activated()
    }

    func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
        callLog("audio session deactivated")
        deactivated()
    }
}

// MARK: - PKPushRegistryDelegate

extension CallKitCenter: @preconcurrency PKPushRegistryDelegate {
    func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials, for type: PKPushType) {
        guard type == .voIP else { return }
        token = Self.hex(pushCredentials.token)
        calls?.publishToken()
    }

    func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
        guard type == .voIP else { return }
        token = nil
        calls?.publishToken()
    }

    /// iOS 26.0 to 26.3: every VoIP push must be reported.
    func pushRegistry(_ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload, for type: PKPushType, completion: @escaping () -> Void) {
        guard type == .voIP else { completion(); return }
        took(payload.dictionaryPayload, mustReport: true, completion: completion)
    }

    /// iOS 26.4 and later: the system says whether this push must be reported (not while Beetle is
    /// in front, nor with a call already on).
    #if compiler(>=6.3)
    @available(iOS 26.4, *)
    func pushRegistry(_ registry: PKPushRegistry, didReceiveIncomingVoIPPushWith payload: PKPushPayload, metadata: PKVoIPPushMetadata, withCompletionHandler completion: @escaping () -> Void) {
        took(payload.dictionaryPayload, mustReport: metadata.mustReport, completion: completion)
    }
    #endif

    /// Beetle's VoIP push: `{"aps":{},"beetle":{"type":"call","for":"<account id>","ringing":{…}}}`,
    /// `ringing` being what the feed's call.ring carries (server/ringing.js).
    private func took(_ payload: [AnyHashable: Any], mustReport: Bool, completion: @escaping () -> Void) {
        let b = JSON(any: payload["beetle"])
        let named = b.so("for"), who = named.map(SessionStore.shared.named) ?? SessionStore.shared.signIns.inUse
        let r = Ringing(b["ringing"]).of(who)
        let uuid = r.ringid.isBlank ? UUID() : Calls.uuid(for: r.ringid)
        guard let calls, who != nil, b.s("type") == "call", !r.ringid.isBlank else {
            // Of an account that isn't signed in here any more, or not a call: PushKit is still owed a call.
            if mustReport { reportAndEnd(uuid, name: "Beetle", handle: "Beetle", cause: .failed, completion: completion) } else { completion() }
            return
        }
        if isKnown(uuid) || (calls.now?.uuid == uuid && calls.busy) {
            changed(uuid, r)
            if mustReport, isKnown(uuid) {
                // A duplicate PushKit still wants reported; CallKit turns the same UUID away, which is fine.
                nonisolated(unsafe) let completion = completion
                provider.reportNewIncomingCall(with: uuid, update: update(for: r)) { _ in completion() }
            } else if mustReport {
                reportAndEnd(uuid, name: r.from.label, handle: r.from.id, cause: .answeredElsewhere, completion: completion)
            } else {
                completion()
            }
            return
        }
        guard mustReport else {
            // In front, or already on a call the system knows: Beetle's own screen shows it.
            calls.ringIn(r)
            completion()
            return
        }
        guard calls.ringsHere else {
            reportAndEnd(uuid, name: r.from.label, handle: r.from.id, cause: .unanswered, completion: completion)
            return
        }
        calls.systemRings(r)
        ring(uuid, r, completion: completion)
    }
}

extension CallEndCause {
    var reason: CXCallEndedReason {
        switch self {
        case .remoteEnded: .remoteEnded
        case .answeredElsewhere: .answeredElsewhere
        case .declinedElsewhere: .declinedElsewhere
        case .unanswered: .unanswered
        case .failed: .failed
        }
    }
}
