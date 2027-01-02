import SwiftUI
import AuthenticationServices
import CryptoKit

/// Signing in goes through Beetle, which signs the device in with Silicon Accounts as it does a
/// browser (so the sign-in carries Silicon DM and Ring), then hands a one-time code back to this app
/// at com.teamofsilicons.beetle://signed-in. Only this app holds the secret the code is redeemed with. An account can be added to
/// those signed in here (`add`), and one of them be wanted: Silicon Accounts can't pick it, so who comes back is compared.
@MainActor
@Observable
final class SignInFlow: NSObject, ASWebAuthenticationPresentationContextProviding {
    static let shared = SignInFlow()
    var busy = false {
        didSet {
            guard oldValue && !busy else { return }
            let w = waiting, t = then
            waiting = []; then = nil
            w.forEach { $0.resume() }
            if let t { t(problem == nil && came.map { got in wanted.map { $0 == got } ?? true } == true) }
            came = nil
        }
    }
    @ObservationIgnored private var waiting: [CheckedContinuation<Void, Never>] = []
    var problem: String?
    @ObservationIgnored private var verifier: String?
    @ObservationIgnored private var session: ASWebAuthenticationSession?
    /// What the sign-in under way is for.
    @ObservationIgnored private var adding = false
    @ObservationIgnored private var wanted: String?
    /// Who came back.
    @ObservationIgnored private var came: String?
    /// Somebody else came back than was wanted; they are signed in all the same.
    struct Other: Identifiable, Hashable { var got: String; var wanted: String; var id: String { got } }

    /// What goes on once it is over: whether the one that was wanted (or, where none was, anybody) is signed in now.
    @ObservationIgnored private var then: (@MainActor (Bool) -> Void)?

    /// `add`: beside the accounts there are. `want`: the id of the one it is for.
    func start(add: Bool = false, want: String? = nil, then: (@MainActor (Bool) -> Void)? = nil) {
        self.then = then
        adding = add
        wanted = want
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        let verifier = Data(bytes).base64url
        let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64url
        self.verifier = verifier
        problem = nil
        guard let url = URL(string: "\(Config.baseURL)/auth/app?challenge=\(challenge)&app=\(Config.scheme.enc)" + (add ? "&add=1" : "") + (want.map { "&want=\($0.enc)" } ?? "")) else { return }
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

    /// Signs in again, and is done when that is over: well, turned back from, or with a `problem`. With several accounts here it
    /// says which one it is for.
    func again(_ who: Owner? = nil) async {
        let several = Accounts.shared.several
        if !busy { start(add: several, want: several ? (who ?? Accounts.shared.now)?.accountId : nil) }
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
                let who = try await Accounts.shared.redeem(code: code, verifier: verifier, add: adding)
                came = who?.accountId
                problem = who == nil ? "Beetle didn’t sign you in. Try again." : nil
                if let who, let wanted, who.accountId != wanted { Accounts.shared.asking = .other(Other(got: who.accountId, wanted: wanted)) }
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
