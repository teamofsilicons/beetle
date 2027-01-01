import SwiftUI
import AuthenticationServices
import CryptoKit

/// Signing in goes through Beetle, which signs the device in with Silicon Accounts as it does a
/// browser (so the sign-in carries Silicon DM and Ring), then hands a one-time code back to this app
/// at com.teamofsilicons.beetle://signed-in. Only this app holds the secret the code is redeemed with.
@MainActor
@Observable
final class SignInFlow: NSObject, ASWebAuthenticationPresentationContextProviding {
    static let shared = SignInFlow()
    var busy = false {
        didSet { if oldValue && !busy { let w = waiting; waiting = []; w.forEach { $0.resume() } } }
    }
    @ObservationIgnored private var waiting: [CheckedContinuation<Void, Never>] = []
    var problem: String?
    @ObservationIgnored private var verifier: String?
    @ObservationIgnored private var session: ASWebAuthenticationSession?

    func start() {
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        let verifier = Data(bytes).base64url
        let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64url
        self.verifier = verifier
        problem = nil
        guard let url = URL(string: "\(Config.baseURL)/auth/app?challenge=\(challenge)&app=\(Config.scheme.enc)") else { return }
        let done: (URL?, Error?) -> Void = { [weak self] back, error in
            Task { @MainActor in
                guard let self else { return }
                self.session = nil
                if let back { self.returned(back) } else if let e = error as? ASWebAuthenticationSessionError, e.code == .canceledLogin { self.busy = false } else {
                    self.busy = false
                    self.problem = "Silicon Accounts didn’t sign you in."
                }
            }
        }
        let s: ASWebAuthenticationSession
        if #available(iOS 17.4, macOS 14.4, *) {
            s = ASWebAuthenticationSession(url: url, callback: .customScheme(Config.scheme), completionHandler: done)
        } else {
            s = ASWebAuthenticationSession(url: url, callbackURLScheme: Config.scheme, completionHandler: done)
        }
        s.presentationContextProvider = self
        // The browser's own sign-ins stay: whoever is signed in to Silicon Accounts in Safari need not sign in again.
        s.prefersEphemeralWebBrowserSession = false
        session = s
        busy = true
        if !s.start() { busy = false; problem = "The sign-in page couldn’t be opened." }
    }

    /// Signs in again, and is done when that is over: well, turned back from, or with a `problem`.
    func again() async {
        if !busy { start() }
        if busy { await withCheckedContinuation { waiting.append($0) } }
    }

    /// Beetle sent the browser back: with a one-time code, or with what went wrong.
    func returned(_ url: URL) {
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func q(_ n: String) -> String? { items.first { $0.name == n }?.value }
        guard let code = q("code") else {
            busy = false
            problem = q("message") ?? (q("error") != nil ? "Silicon Accounts didn’t sign you in." : nil)
            return
        }
        guard let verifier else { busy = false; problem = "That sign-in was started somewhere else. Try again."; return }
        self.verifier = nil
        busy = true
        Task {
            do {
                problem = try await Beetle.repo.redeem(code: code, verifier: verifier) ? nil : "Beetle didn’t sign you in. Try again."
            } catch {
                problem = error.saying
            }
            busy = false
            if problem == nil { Feel.success() }
            Windows.comeBack()
        }
    }

    nonisolated func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        MainActor.assumeIsolated { Windows.anchor ?? ASPresentationAnchor() }
    }
}
